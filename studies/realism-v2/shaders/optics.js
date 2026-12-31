import * as T from 'three'
import { kitUniforms } from '../../../web/arenas/fabric.js'
import { whites } from '../../../web/cast/weave.js'
import { drape } from '../../../web/cast/drape.js'
import { skin as baseSkin } from '../../../web/cast/skin.js'
import { windowShadow } from '../../../web/visuals/window-shadow.js'
import { reliefNormals } from '../../../web/visuals/skin.js'
import { probeShader } from '../../../web/visuals/radiance.js'
import { irradiance } from '../../../web/film/irradiance.js'
import { response } from '../../../web/film/sensor.js'
import { dressHair } from '../../../web/film/groom.js'
import { weights, openLight } from '../../../web/visuals/shading.js'
import profile from '../../../web/visuals/shading.json' with { type: 'json' }
import { v2VertexDeformPars, v2Varyings } from '../anatomy/deform-gl.js'
import { createOpticalLUTs, PENNER_MAX_CURVATURE } from './luts.js'

const HEATMAP_IDS = {
  none: 0,
  off: 0,
  strain: 1,
  streamlines: 2,
  curvature: 3,
  clearance: 4,
  capsules: 5,
  activation: 6,
  sss: 7,
}

export function resolveHeatmapId(mode) {
  if (typeof mode === 'number') return Math.max(0, Math.min(7, Math.round(mode)))
  return HEATMAP_IDS[String(mode ?? 'none').toLowerCase()] ?? 0
}

// Lazy shared singletons for fallback 1x1 textures & default optical LUTs so
// WebGL2 samplers are always complete even in minimal/headless test rigs.
let sharedFallback = null
function getFallbacks() {
  if (sharedFallback) return sharedFallback
  const make1x1 = (r, g, b, a, name) => {
    const tex = new T.DataTexture(new Uint8Array([r, g, b, a]), 1, 1, T.RGBAFormat)
    tex.name = name
    tex.magFilter = tex.minFilter = T.LinearFilter
    tex.colorSpace = T.NoColorSpace
    tex.needsUpdate = true
    return tex
  }
  sharedFallback = {
    neutral128: make1x1(128, 128, 128, 255, 'V2FallbackNeutral128'),
    white: make1x1(255, 255, 255, 255, 'V2FallbackWhite'),
    luts: null,
  }
  return sharedFallback
}

function getOrCreateLUTs(sharedEnv) {
  if (sharedEnv?.luts) return sharedEnv.luts
  const fb = getFallbacks()
  if (!fb.luts) fb.luts = createOpticalLUTs()
  return fb.luts
}

function asUniform(v, fallback) {
  if (v && typeof v === 'object' && 'value' in v) return v
  return { value: v ?? fallback }
}

function resolveEnvUniforms(sharedEnv) {
  const fb = getFallbacks()
  const luts = getOrCreateLUTs(sharedEnv)
  const useHall = Boolean(sharedEnv?.lightAtlas)
  return {
    useHall,
    applyShoulder: sharedEnv?.applyShoulder ?? true,
    uniforms: {
      lightAtlas: asUniform(sharedEnv?.lightAtlas, fb.neutral128),
      probeSize: asUniform(sharedEnv?.probeSize, 64),
      competition: asUniform(sharedEnv?.competition, 1),
      roomOrigin: asUniform(sharedEnv?.roomOrigin, new T.Vector2(1, 1.15)),
      complexion: asUniform(sharedEnv?.complexion, fb.neutral128),
      legDetail: asUniform(sharedEnv?.legDetail, fb.neutral128),
      textile: asUniform(sharedEnv?.textile, fb.neutral128),
      uPennerSkinLUT: { value: luts.pennerSkinLUT },
      uShadowScatterLUT: { value: luts.shadowScatterLUT },
      uPoreMicroTex: { value: luts.poreMicroTex },
    },
  }
}

// ---------------------------------------------------------------------------
// Shared GLSL: Diagnostic Heatmaps, Capsule AO, BRDF Primitives, Phasor Noise
// ---------------------------------------------------------------------------

const GLSL_HEATMAP_HELPERS = /* glsl */`
  vec3 v2TurboColor(float t) {
    t = clamp(t, 0.0, 1.0);
    const vec4 r = vec4(0.13572138, 4.61539260, -42.66032258, 132.13108234);
    const vec4 g = vec4(0.09140261, 2.19418839, 4.84296658, -14.18503333);
    const vec4 b = vec4(0.10667330, 12.64194608, -60.58204836, 110.36276771);
    const vec2 r2 = vec2(-152.94239396, 59.28637943);
    const vec2 g2 = vec2(4.27729857, 2.82956604);
    const vec2 b2 = vec2(-89.90310912, 27.34824973);
    vec4 v4 = vec4(1.0, t, t * t, t * t * t);
    vec2 v2 = v4.zw * v4.z;
    return saturate(vec3(dot(v4, r) + dot(v2, r2), dot(v4, g) + dot(v2, g2), dot(v4, b) + dot(v2, b2)));
  }

  vec3 v2EvalHeatmap(
    float mode, float lambdaMin, float lambdaMax, vec2 eComp, vec2 chartUV,
    float curvature, float vCavity, float dClear, float pContact,
    float capAO, float muscleAct, float tendonFurrow, float sssMask, float thinTissue
  ) {
    int m = int(mode + 0.5);
    if (m == 1) {
      // Strain lambda_min: blue compressed (<0.85), green neutral (1.0), red stretched (>1.18)
      float t = clamp((lambdaMin - 0.80) / 0.40, 0.0, 1.0);
      vec3 c = v2TurboColor(t);
      float compHighlight = smoothstep(0.98, 0.86, lambdaMin);
      return mix(c, vec3(0.08, 0.35, 1.0), 0.35 * compHighlight);
    }
    if (m == 2) {
      // Compression streamlines perpendicular to eComp (along wrinkle ridges)
      float phase = dot(chartUV, eComp) * 260.0;
      float stripe = 0.5 + 0.5 * cos(phase);
      float comp = smoothstep(1.01, 0.86, lambdaMin);
      vec3 dirCol = vec3(0.5 + 0.5 * eComp.x, 0.5 + 0.5 * eComp.y, 0.65);
      return mix(vec3(0.10, 0.12, 0.16), dirCol * (0.35 + 0.65 * stripe), 0.25 + 0.75 * comp);
    }
    if (m == 3) {
      // Curvature / V_cavity: blue concave trough -> grey flat -> warm orange-red convex
      float cav = clamp(1.0 - vCavity, 0.0, 1.0);
      float kNorm = clamp(curvature / 35.0, -1.0, 1.0);
      vec3 posCol = mix(vec3(0.28, 0.30, 0.34), vec3(1.0, 0.38, 0.08), max(0.0, kNorm));
      vec3 negCol = mix(vec3(0.28, 0.30, 0.34), vec3(0.08, 0.46, 1.0), max(0.0, -kNorm));
      vec3 base = kNorm >= 0.0 ? posCol : negCol;
      return mix(base, vec3(0.05, 0.18, 0.85), 0.65 * cav);
    }
    if (m == 4) {
      // Clearance / Contact: green free (>=20mm), yellow close (5mm), red contact
      float clr = clamp(dClear / 0.025, 0.0, 1.0);
      vec3 c = mix(vec3(0.95, 0.18, 0.08), vec3(0.12, 0.82, 0.36), clr);
      return mix(c, vec3(1.0, 0.05, 0.45), saturate(pContact));
    }
    if (m == 5) {
      // Capsule AO: deep indigo occluded -> warm ivory open
      return v2TurboColor(clamp(capAO, 0.0, 1.0));
    }
    if (m == 6) {
      // Muscle activation + tendon/furrow relief
      vec3 actCol = v2TurboColor(clamp(muscleAct, 0.0, 1.0));
      vec3 tendonCol = mix(vec3(0.1, 0.4, 0.9), vec3(1.0, 0.92, 0.35), smoothstep(-0.5, 0.5, tendonFurrow));
      return mix(actCol, tendonCol, 0.35 * abs(tendonFurrow));
    }
    if (m == 7) {
      // SSS mask + thin-tissue back-scattering map
      vec3 skinCol = mix(vec3(0.18, 0.78, 0.42), vec3(1.0, 0.30, 0.55), saturate(thinTissue));
      return mix(vec3(0.05, 0.06, 0.09), skinCol, saturate(sssMask));
    }
    return vec3(0.0);
  }
`

const GLSL_CAPSULE_EVAL = /* glsl */`
  // Evaluate solid-angle occlusion & bent-normal deflection from capsule idx in uAnatCapsules[48]
  // (all positions and normals in hip-centred cast mesh object space).
  void v2AccumCapsule(vec3 p, vec3 n, int idx, inout float vis, inout vec3 bentDir) {
    if (idx < 0 || idx >= 24) return;
    vec4 cA = uAnatCapsules[2 * idx];
    vec4 cB = uAnatCapsules[2 * idx + 1];
    float rSum = cA.w + cB.w;
    if (rSum < 1e-4) return;
    vec3 ab = cB.xyz - cA.xyz;
    float ab2 = max(dot(ab, ab), 1e-8);
    float t = clamp(dot(p - cA.xyz, ab) / ab2, 0.0, 1.0);
    vec3 closest = cA.xyz + ab * t;
    float r = mix(cA.w, cB.w, t);
    vec3 diff = closest - p;
    float d = sqrt(max(dot(diff, diff), 1e-8));
    vec3 uDir = diff / d;
    float sinT = clamp(r / max(d, r * 0.68), 0.0, 1.0);
    float solid = sinT * sinT;
    float facing = clamp(dot(n, uDir) + 0.08, 0.0, 1.0);
    // Avoid self-occlusion on torso/sternum vertices near their own capsule surface
    float outGuard = smoothstep(r * 0.82, r * 1.24, d);
    float occ = clamp(solid * facing * outGuard * 0.84, 0.0, 0.84);
    vis *= (1.0 - occ);
    bentDir -= occ * uDir;
  }
`

const GLSL_BRDF_CORE = /* glsl */`
  // Jimenez et al. (SIGGRAPH 2016) Multi-Bounce Colored AO
  vec3 v2MultiBounceAO(float vis, vec3 albedo) {
    float x = saturate(vis);
    vec3 a = 2.0404 * albedo - 0.3324;
    vec3 b = -4.7951 * albedo + 0.6417;
    vec3 c = 2.7552 * albedo + 0.6903;
    return max(vec3(x), ((a * x + b) * x + c) * x);
  }

  // Lagarde & de Rousiers (Frostbite 2014) Specular Occlusion
  float v2SpecOcclusion(float nv, float ao, float rough) {
    return saturate(pow(max(nv + ao, 1e-4), exp2(-16.0 * rough - 1.0)) - 1.0 + ao);
  }

  // Anisotropic Height-Correlated Smith GGX
  float v2D_GGX_Aniso(float at, float ab, float nh, float th, float bh) {
    float a2 = max(at * ab, 1e-5);
    vec3 v = vec3(ab * th, at * bh, a2 * nh);
    float v2 = max(dot(v, v), 1e-8);
    float w2 = a2 / v2;
    return a2 * w2 * w2 * (1.0 / 3.14159265);
  }

  float v2V_GGX_Aniso(float at, float ab, float nl, float nv, float tl, float bl, float tv, float bv) {
    float lamV = nl * length(vec3(at * tv, ab * bv, nv));
    float lamL = nv * length(vec3(at * tl, ab * bl, nl));
    return 0.5 / max(lamV + lamL, 1e-5);
  }

  // Estevez & Kulla (SIGGRAPH 2017) Charlie Micro-Fiber Sheen
  float v2D_Charlie(float rough, float nh) {
    float alpha = max(rough * rough, 0.04);
    float invA = 1.0 / alpha;
    float sin2h = max(1.0 - nh * nh, 0.0078125);
    return (2.0 + invA) * pow(sin2h, 0.5 * invA) / (2.0 * 3.14159265);
  }

  float v2V_Ashikhmin(float nl, float nv) {
    return 1.0 / max(4.0 * (nl + nv - nl * nv), 0.08);
  }

  // Directional albedo approximation for Charlie sheen (Conty & Kulla 2017 fit)
  float v2SheenAlbedo(float mu, float rough) {
    float r = clamp(rough, 0.08, 1.0);
    float x = 1.0 - saturate(mu);
    float grazing = pow(x, 2.2 + 2.0 * (1.0 - r));
    return saturate(mix(0.08, 0.45, r) * (0.25 + 0.75 * grazing) + 0.52 * grazing * (1.0 - 0.35 * r));
  }

  // Studio fallback irradiance & probe when TRAMPED_HALL / lightAtlas is absent
  #ifndef TRAMPED_HALL
    vec3 v2StudioBounce(vec3 wn, out vec4 banks) {
      banks = vec4(1.0);
      float up = 0.5 + 0.5 * wn.y;
      return mix(vec3(0.18, 0.19, 0.22), vec3(0.42, 0.44, 0.48), up);
    }
    vec3 v2StudioProbe(vec3 wr, float lobe) {
      float up = 0.5 + 0.5 * wr.y;
      float band = exp(-pow(wr.y - 0.65, 2.0) / mix(0.06, 0.28, saturate(lobe)));
      return mix(vec3(0.14, 0.16, 0.20), vec3(0.55, 0.58, 0.64), up) + vec3(0.75, 0.78, 0.85) * band * (1.0 - 0.45 * lobe);
    }
  #endif
`

// ---------------------------------------------------------------------------
// Shared GLSL: Cauchy-Green Strain + Material-Anchored Cellular Phasor Noise
// ---------------------------------------------------------------------------

const GLSL_PHASOR_WRINKLE = /* glsl */`
  struct V2WrinkleOut {
    float height;     // metres (safe unilateral)
    vec2  gradUV;     // dh/dU, dh/dV in rest-metre chart
    float vCavity;    // [0.35, 1.0] indirect cavity occlusion
    float lambdaMin;
    float lambdaMax;
    float detJ;
    vec2  eComp;
    float ampEff;
  };

  vec2 v2Hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }

  // Fast 2x2 (4-cell) sign-invariant Material-Anchored Cellular Phasor Noise.
  // Uses compact quartic window (zero exp()!) and even cosine kernels with per-cell sign s_c in {-1,+1},
  // so eComp <-> -eComp is 100% branch-cut-free and ~4x faster than 3x3 Gaussian.
  void v2PhasorOctave(vec2 uv, vec2 eComp, float k0, float sCell, float seedOffset, out float val, out vec2 grad) {
    vec2 gPos = uv / sCell;
    vec2 baseCell = floor(gPos - 0.5);
    float invR2 = 1.0 / (0.82 * sCell * 0.82 * sCell);

    float sum = 0.0;
    vec2 dSum = vec2(0.0);
    float w2Sum = 1e-4;
    vec2 dw2Sum = vec2(0.0);

    for (int j = 0; j <= 1; j++) {
      for (int i = 0; i <= 1; i++) {
        vec2 cell = baseCell + vec2(float(i), float(j));
        vec2 rnd = v2Hash22(cell + seedOffset);
        vec2 center = (cell + 0.24 + 0.52 * rnd) * sCell;
        vec2 du = uv - center;
        float q = max(0.0, 1.0 - dot(du, du) * invR2);
        if (q <= 0.0) continue;
        float env = q * q;
        vec2 dEnv = (-4.0 * invR2 * q) * du;
        float signC = rnd.x < 0.5 ? -1.0 : 1.0;
        float phase = k0 * dot(eComp, du);
        float c = cos(phase);
        float s = sin(phase);
        sum += signC * env * c;
        dSum += signC * (dEnv * c - env * s * k0 * eComp);
        w2Sum += env * env;
        dw2Sum += 2.0 * env * dEnv;
      }
    }

    float invNorm = inversesqrt(w2Sum);
    val = clamp(sum * invNorm, -1.0, 1.0);
    grad = (dSum * invNorm) - (0.5 * sum * invNorm * invNorm * invNorm) * dw2Sum;
  }

  V2WrinkleOut v2EvalStrainWrinkles(
    vec2 chartUV,
    vec4 Cpack,         // (Cuu, Cuv, Cvv, kappa_comp)
    vec2 eBias,         // fallback compression direction when isotropic
    float lambdaPre,    // elastic pre-stretch (1.00 trousers, 1.04 singlet, 1.09 leotard)
    float poissonNu,    // Poisson ratio (0.25..0.42)
    float deadzone,     // compression deadzone (~0.015)
    float lambdaBase,   // Cerda-Mahadevan base wavelength in metres (0.013..0.034)
    float alphaT,       // transverse tension stiffening
    float ampMax,       // peak amplitude cap in metres
    float gammaAsym,    // valley sharpness asymmetry (0.22..0.34)
    float dClear,       // substrate clearance in metres
    float pContact,     // flat contact pressure [0, 1]
    float barrierDamp,  // [0, 1] 1 = free, 0 = blocked by stitched pintuck/seam
    float chartFootprint // max pixel footprint in rest metres for anti-aliasing
  ) {
    V2WrinkleOut o;
    float Cuu = clamp(Cpack.x, 0.15, 2.5);
    float Cvv = clamp(Cpack.z, 0.15, 2.5);
    float maxShear = 0.95 * sqrt(Cuu * Cvv);
    float Cuv = clamp(Cpack.y, -maxShear, maxShear);
    float kappaComp = Cpack.w;

    float m = 0.5 * (Cuu + Cvv);
    float d = 0.5 * (Cuu - Cvv);
    float r = sqrt(d * d + Cuv * Cuv);
    o.lambdaMax = sqrt(max(1e-4, m + r));
    o.lambdaMin = sqrt(max(1e-4, m - r));
    o.detJ = sqrt(max(1e-4, Cuu * Cvv - Cuv * Cuv));

    vec2 rawE = d <= 0.0 ? vec2(r - d, -Cuv) : vec2(-Cuv, r + d);
    float eLen = length(rawE);
    vec2 eEig = eLen > 1e-5 ? (rawE / eLen) : eBias;
    float anisoConf = smoothstep(0.002, 0.025, r);
    if (dot(eEig, eBias) < 0.0) eEig = -eEig;
    o.eComp = normalize(mix(eBias, eEig, anisoConf));

    // Cerda-Mahadevan wavelength scaling
    float pSub = 1.0 - smoothstep(0.0, 0.012, dClear);
    float denom = pow(1.0 + alphaT * max(0.0, o.lambdaMax - 1.0) + 1.8 * pSub, 0.25);
    float lam0 = clamp(lambdaBase / denom, 0.007, 0.062);
    float k0 = 6.2831853 / lam0;

    // Arclength conservation with elastic pre-stretch & Poisson contraction.
    // A garment pre-stretched by lambdaPre (>= 1.0) at rest stays taut until
    // mesh compression drops below 1 / lambdaPre (minus transverse Poisson).
    float invPre = 1.0 / max(lambdaPre, 1.0);
    float lamTarget = invPre - poissonNu * max(0.0, o.lambdaMax - 1.0);
    float lamEff = max(0.5, lamTarget - deadzone);
    float excess2 = max(0.0, lamEff * lamEff - o.lambdaMin * o.lambdaMin);
    float ampRaw = (lam0 / 4.4428829) * sqrt(excess2);

    // Anti-double-folding (coarse curvature guard), flat contact pad damping, pintuck barrier
    float gKappa = 1.0 - 0.75 * smoothstep(10.0, 35.0, abs(kappaComp));
    float gContact = 1.0 - 0.85 * saturate(pContact);
    float nyquist = 1.0 - smoothstep(0.22 * lam0, 0.58 * lam0, chartFootprint);
    float ampEff = min(ampRaw, ampMax) * gKappa * gContact * barrierDamp * nyquist;
    o.ampEff = ampEff;

    if (ampEff < 1e-6) {
      o.height = 0.0;
      o.gradUV = vec2(0.0);
      float vMacro = smoothstep(2.0, 35.0, -kappaComp);
      o.vCavity = 1.0 - clamp(0.35 * vMacro, 0.0, 0.65);
      return o;
    }

    // Fast 2x2 Material-Anchored Cellular Phasor Noise (2nd octave tightly gated to close-ups!)
    float c1, c2;
    vec2 g1, g2;
    v2PhasorOctave(chartUV, o.eComp, k0, 1.55 * lam0, 11.7, c1, g1);
    float nyq2 = (chartFootprint < 0.0012) ? (1.0 - smoothstep(0.0004, 0.0012, chartFootprint)) : 0.0;
    if (nyq2 > 0.01) {
      v2PhasorOctave(chartUV, o.eComp, k0 * 1.85, 0.82 * lam0, 37.3, c2, g2);
    } else {
      c2 = 0.0;
      g2 = vec2(0.0);
    }
    float cMix = clamp((c1 + 0.34 * nyq2 * c2) / (1.0 + 0.34 * nyq2), -1.0, 1.0);
    vec2 gMix = (g1 + 0.34 * nyq2 * g2) / (1.0 + 0.34 * nyq2);

    // Physical asymmetric fold profile: pinched narrow valleys, broad rounded crests
    float invG = 1.0 / (1.0 + gammaAsym);
    float prof = (cMix + gammaAsym * (1.0 - 2.0 * cMix * cMix)) * invG;
    float dProf = (1.0 - 4.0 * gammaAsym * cMix) * invG;

    float hWrinkle = ampEff * prof;
    // Unilateral substrate buckling near skin (cannot buckle inward into body!)
    float wFree = smoothstep(0.001, 0.010, dClear);
    float hOutward = ampEff * 0.5 * (1.0 + prof);
    float hClamped = max(hWrinkle, -0.7 * dClear);
    o.height = mix(hOutward, hClamped, wFree);
    float gradScale = mix(0.5, 1.0, wFree);
    o.gradUV = (ampEff * dProf * gradScale) * gMix;

    float vValley = smoothstep(0.15, -0.95, prof);
    float vMacro = smoothstep(2.0, 35.0, -kappaComp);
    float ampRef = max(0.0006, 0.45 * ampMax);
    o.vCavity = 1.0 - clamp(0.55 * vValley * smoothstep(0.0, ampRef, ampEff) + 0.35 * vMacro, 0.0, 0.65);
    return o;
  }
`

// ---------------------------------------------------------------------------
// 1. createBodyMaterialV2
// ---------------------------------------------------------------------------

const BODY_V2_VERTEX_EXTRA = /* glsl */`
  attribute vec4 cut, shadeA, shadeB, shadeC;
  uniform vec4 shapeA, shapeB, shapeC;
  varying vec3 vRest, vArm, vLeg, vPosedObj, vPosedNormalObj;
  varying vec4 vCut;
  varying float vPoseVisibility, vGripShadow;

  vec3 v2Unspread(vec3 p, vec2 origin, float angle) {
    vec2 d = p.yz - origin;
    float c = cos(angle), s = sin(angle);
    return vec3(p.x, origin + mat2(c, s, -s, c) * d);
  }
`

const BODY_V2_DEFORM_CHUNK = /* glsl */`
  #include <beginnormal_vertex>
  vec3 posed = position;
  vec4 skinDriveV = vec4(0.0);
  float dKappaV = 0.0;
  poseSurfaceV2(posed, objectNormal, skinDriveV, dKappaV);
  vRest = position;
  vPosedObj = posed;
  vPosedNormalObj = normalize(objectNormal);
  float lateralV = position.z < 0.0 ? -1.0 : 1.0;
  vArm = v2Unspread(position, vec2(0.53, 0.188 * lateralV), radians(36.0) * lateralV);
  vLeg = v2Unspread(position, vec2(0.0, 0.078 * lateralV), radians(7.0) * lateralV);
  vCut = cut;
  vGripShadow = 1.59375 * dot(shadeC.zw, max(vec2(0.0), shapeA.xy - shadeC.zw));
  vPoseVisibility = 1.59375 * (dot(shadeA, shapeA) + dot(shadeB, shapeB) + dot(shadeC, shapeC));

  vSkinDrive = skinDriveV;
  vSkinGeom = vec2(max(0.0, aSkinGeom.x + dKappaV), aSkinGeom.y);

  // Region-Indexed 24-Capsule Bent-Normal AO (evaluated per vertex in hip-centred cast space)
  float capVis = 1.0;
  vec3 bentObj = vPosedNormalObj;
  v2AccumCapsule(posed, vPosedNormalObj, int(aCapNeighbors.x + 0.5), capVis, bentObj);
  v2AccumCapsule(posed, vPosedNormalObj, int(aCapNeighbors.y + 0.5), capVis, bentObj);
  v2AccumCapsule(posed, vPosedNormalObj, int(aCapNeighbors.z + 0.5), capVis, bentObj);
  v2AccumCapsule(posed, vPosedNormalObj, int(aCapNeighbors.w + 0.5), capVis, bentObj);

  // Explicit chin-on-neck dynamic head capsule shadow (capsule index 4 = head)
  float chinVis = 1.0;
  if (position.y > 0.49 && position.y < 0.67 && abs(position.z) < 0.12) {
    vec3 chinBent = vPosedNormalObj;
    v2AccumCapsule(posed, vPosedNormalObj, 4, chinVis, chinBent);
    capVis = min(capVis, chinVis);
    bentObj = mix(bentObj, chinBent, 0.5);
  }
  vCapAO = vec3(clamp(capVis, 0.14, 1.0), clamp(chinVis, 0.18, 1.0), 1.0);
  vec3 bentView = normalMatrix * normalize(bentObj + vPosedNormalObj * 0.08);
  vBentNormal = normalize(bentView);
`

// Declared BEFORE #include <common> so all downstream chunks & functions see them.
const BODY_V2_FRAGMENT_DECLS = /* glsl */`
  varying vec3 vRest, vArm, vLeg, vPosedObj, vPosedNormalObj;
  varying vec4 vCut;
  varying float vPoseVisibility, vGripShadow;

  #ifndef TRAMPED_HALL
    uniform float competition;
  #endif
  uniform bool hasPrint;
  uniform float sleeveLength, collarStand;
  uniform vec3 edgeInk;
  uniform sampler2D panelMap, complexion;
  uniform sampler2D uPennerSkinLUT, uShadowScatterLUT, uPoreMicroTex;
  uniform vec4 uAnatCapsules[48];
  uniform float uOpticalTier;     // 0.0 = parity, 1.0 = hero
  uniform float uHideTrousers;    // 0.0 = show fused trousers, 1.0 = bare/brief legs for Theory B/C
  uniform float uUsePathBStrain;  // 0.0 = off, 1.0 = GPU Cauchy-Green phasor wrinkles
  uniform float uHeatmapMode;     // 0..7
  uniform float uSkinOnlyPass;    // 0 = normal, 1 = skin-only diffuse + linearViewZ alpha for Delta-SSS
  uniform float uDeltaSSSMode;    // 0 = normal, 1 = hold skin linear & mark alpha=(1-wSkin) for Delta-SSS composite
  uniform float uApplyShoulder;   // 1 = recordedColour shoulder on material, 0 = linear HDR output

  float v2LastShadow = 1.0;
`

const BODY_V2_SHADOW_CAPTURE = /* glsl */`
  #ifdef USE_SHADOWMAP
    float v2CaptureShadow(sampler2D depths, vec2 size, float amount, float bias, float radius, vec4 p) {
      v2LastShadow = windowShadow(depths, size, amount, bias, radius, p);
      return 1.0;
    }
    #undef getShadow
    #define getShadow v2CaptureShadow
  #endif
`

// Pure surface helpers (do NOT depend on lights_physical_pars_fragment)
const BODY_V2_SURFACE_LOGIC = /* glsl */`
  // Organic hairline contour matching web/film/groom.js:47-57 for scalp root-shadow feather
  float v2HairlineMask(vec3 restPos) {
    if (restPos.y < 0.62) return 0.0;
    vec3 hc = restPos - vec3(0.012, 0.728, 0.0);
    float r = max(length(hc), 1e-4);
    vec3 q = hc / r;
    float a = atan(q.z, abs(q.x) < 1e-5 ? 1e-5 : q.x);
    float f = cos(a);
    float side = sin(a);
    #ifdef FEMALE_CAST
      float back = mix(34.7, 60.3, smoothstep(-0.8, -0.05, f));
      float brow = 9.15 * smoothstep(0.22, 0.96, f);
      float temple = 3.75 * exp(-pow((f - 0.224 - 0.018 * side) / 0.13, 2.0));
    #else
      float back = mix(36.2, 60.3, smoothstep(-0.8, -0.05, f));
      float brow = 11.3 * smoothstep(0.24, 0.84, f);
      float temple = 4.62 * exp(-pow((f - 0.224 - 0.018 * side) / 0.13, 2.0));
    #endif
    float ringFrac = (back + brow - temple) / 96.0;
    float startAngle = 3.47 * (1.0 - ringFrac);
    float polarAngle = acos(clamp(q.y, -1.0, 1.0));
    float dScalp = (startAngle - polarAngle) * 0.095;
    return smoothstep(-0.010, 0.014, dScalp);
  }

  // Seamless triplanar sampling of 128x128 tileable skin pore/micro-grain texture (explicit LOD -> branch-safe!)
  vec4 v2SamplePores(vec3 restPos, vec3 restNorm, float scale, float footprint) {
    vec3 w = pow(abs(restNorm) + vec3(0.001), vec3(4.0));
    w /= max(w.x + w.y + w.z, 1e-5);
    float lod = max(0.0, log2(max(footprint * scale * 128.0, 1.0)));
    vec4 tx = textureLod(uPoreMicroTex, restPos.yz * scale, lod);
    vec4 ty = textureLod(uPoreMicroTex, restPos.xz * scale, lod);
    vec4 tz = textureLod(uPoreMicroTex, restPos.xy * scale, lod);
    return tx * w.x + ty * w.y + tz * w.z;
  }

  // Jersey/leotard surface builder matching web/cast/material.js (with clean crystal separation)
  void v2JerseyAt(inout vec3 pigment, inout float rough, inout float bump, out float stonesOut, out float bindOut, out float seamDampOut) {
    float az = abs(vRest.z), h = vRest.y;
    float a = atan(vRest.z, max(0.001, abs(vRest.x)));
    float d = 1000.0 * vCut.x;
    float span = 0.574 - h;
    float arm = smoothstep(0.04, 0.80, vCut.z);
    vec3 p = mix(vRest, vArm, arm) * 1000.0;
    float rib = castWhiteYarn(5.25 * p.z + 0.53 * p.y - 0.35 * p.x);
    float seed = castWhiteNap(p * vec3(0.41, 0.49, 0.40));
    float binding, stitch, join, line;
    stonesOut = 0.0;
    seamDampOut = 1.0;

    #ifdef FEMALE_CAST
      float lateral = clamp(0.68 * vRest.z / 0.4 + 0.32 * a / 3.141593, -0.489, 0.489);
      float t = clamp((0.600 - h) / 0.720, 0.003, 0.997);
      float rise = 0.585 - h;
      float raglan = (0.105 + 0.29 * rise + 0.32 * rise * rise - az) * 950.0;
      float sleeve = 0.0;
      float collar = smoothstep(0.454, 0.488, h) * (1.0 - smoothstep(0.111, 0.132, az));
      pigment = vec3(0.014, 0.026, 0.084);
      float stones = 0.0;
      if (hasPrint) {
        vec4 front = texture2D(panelMap, vec2((0.5 - lateral) / 3.0, t));
        vec4 back = texture2D(panelMap, vec2((1.5 + lateral) / 3.0, t));
        vec4 art = mix(back, front, smoothstep(-0.019, 0.019, vRest.x));
        if (sleeveLength > 0.0) {
          vec2 q = vec2(abs(vArm.z) - 0.188, vArm.x);
          float angle = atan(q.y, q.x + 1e-7);
          vec2 grad = vec2(-q.y, q.x) / (max(dot(q, q), 0.0001) * (-37.699112));
          float around = clamp(0.5 - angle / 6.283185, 0.015, 0.985);
          float along = clamp((0.600 - vArm.y) / 0.640, 0.005, 0.995);
          vec2 st = vec2((4.0 + step(vRest.z, 0.0) + around) / 6.0, along);
          vec4 wrap = textureGrad(panelMap, st,
            vec2(dot(grad, dFdx(q)), dFdx(along)), vec2(dot(grad, dFdy(q)), dFdy(along)));
          sleeve = mix(arm, 1.0 - smoothstep(-3.0, 3.0, raglan), smoothstep(0.378, 0.426, h));
          art = mix(art, wrap, sleeve);
        }
        float band = collar * (1.0 - smoothstep(5.0, 7.2, d));
        pigment = mix(art.rgb, edgeInk, band);
        stones = clamp((1.0 - art.a) / 0.68, 0.0, 1.0) * (1.0 - band);
        if (collarStand > 0.0) {
          float facing = collar * (1.0 - smoothstep(collarStand + 1.0, collarStand + 4.0, d));
          float gold = 1.0 - smoothstep(2.2, 3.1, d);
          float trim = castWhiteLine(d - collarStand, 3.6);
          vec3 silk = mix(vec3(0.295, 0.39, 0.636), edgeInk, 0.44 + 0.21 * rib + 0.28 * trim);
          pigment = mix(pigment, mix(silk, vec3(0.64, 0.43, 0.18), gold), facing);
          vec2 delta = vec2(1000.0 * az - 13.0, 1000.0 * (h - 0.579) - 0.11 * 1000.0 * az);
          float loop = length(delta * vec2(0.30, 1.0));
          float toggle = length(vec2(az, h - 0.579)) * 1000.0;
          float braid = max(castWhiteLine(loop - 3.55, 2.85), 1.0 - smoothstep(4.4, 5.55, toggle));
          braid *= smoothstep(0.002, 0.033, vRest.x);
          pigment = mix(pigment, vec3(0.018, 0.066, 0.25), braid);
          stones = max(stones, braid);
        }
      }
      float hem = mix(mix(13.0, 9.0, arm), max(9.0, collarStand + 4.0), collar);
      binding = 1.0 - smoothstep(hem - 1.0, hem + 1.0, d);
      float seam = step(0.5, sleeveLength) * smoothstep(0.378, 0.426, h) * (1.0 - smoothstep(0.562, 0.592, h));
      float inner = p.x + 9.0 + 0.046 * (p.y - 230.0) + 0.10 * (abs(p.z) - 188.0);
      join = castWhiteLine(raglan, 1.55) * seam +
        castWhiteLine(inner, 1.19) * arm * sleeve * (1.0 - smoothstep(168.0, 191.0, abs(p.z)));
      line = castWhiteLine(raglan - 2.3, 1.65) * seam;
      stitch = castWhiteLine(d - hem, 1.22) + 0.61 * castWhiteLine(d - hem + 3.2, 0.95);
      rough = 0.478 + 0.026 * binding + 0.041 * sleeve;
      stonesOut = stones;
      seamDampOut = (1.0 - 0.72 * exp(-pow(raglan / 4.0, 2.0)) * seam) * (1.0 - 0.65 * binding);
    #else
      vec2 uv = vec2(0.5 - a / 3.141593, span / 0.44);
      pigment = vec3(0.009, 0.014, 0.040);
      if (hasPrint) pigment = texture2D(panelMap, clamp(uv, 0.0, 1.0)).rgb;
      binding = 1.0 - smoothstep(7.6, 10.4, d);
      float side = smoothstep(0.096, 0.136, az) * (1.0 - smoothstep(0.33, 0.365, h));
      float seam = p.x + 6.0 + 0.031 * (p.y - 230.0);
      join = castWhiteLine(seam, 1.48) * side;
      line = castWhiteLine(seam - 1.9, 1.5) * side;
      stitch = castWhiteLine(d - 13.0, 1.25) + 0.48 * castWhiteLine(d - 9.6, 0.81);
      rough = 0.562 + 0.041 * binding;
      seamDampOut = (1.0 - 0.65 * exp(-pow(seam / 4.5, 2.0)) * side) * (1.0 - 0.60 * binding);
    #endif

    float lip = castWhiteLine(d - 5.5, 2.13);
    pigment *= 1.0 + 0.053 * seed + 0.037 * rib - 0.09 * binding - 0.156 * stitch - 0.14 * join + 0.055 * line + 0.062 * lip;
    rough += 0.047 * seed + 0.035 * join;
    float knitBump = 0.001 * smoothstep(0.0, 1.8, d) * (0.027 * seed + 0.014 * rib + 0.262 * lip - 0.137 * stitch - 0.143 * join + 0.194 * line);
    bump = knitBump * (1.0 - 0.82 * stonesOut);
    bindOut = binding;
  }

  float v2Border(float x) {
    float hw = max(0.00008, 0.51 * fwidth(x));
    return smoothstep(-hw, hw, x);
  }
`

// Injected right after #include <lights_physical_pars_fragment> where D_GGX, V_GGX_SmithCorrelated,
// F_Schlick, BRDF_Lambert, EnvironmentBRDF, IncidentLight, PhysicalMaterial, ReflectedLight exist.
const BODY_V2_LIGHT_PARS = /* glsl */`
  // Discrete Anti-Aliased Crystal Glints (Hero mode) + smooth ensemble fallback (Parity / Wide)
  vec3 v2EvalCrystalResponse(
    vec3 L, vec3 V, vec3 N, vec3 T, vec3 B, vec2 chartUV,
    float footprint, float aperture, float heroMode
  ) {
    float nl = dot(N, L);
    float nv = dot(N, V);
    if (nl <= 0.001 || nv <= 0.001) return vec3(0.0);
    vec3 H = L + V;
    float h2 = max(dot(H, H), 1e-6);
    H *= inversesqrt(h2);
    float hn = dot(N, H);
    if (hn <= 0.08) return vec3(0.0);
    float vh = saturate(dot(V, H));
    float F = 0.088 + (1.0 - 0.088) * pow(1.0 - vh, 5.0);

    float aEns = sqrt(0.18 * 0.18 + aperture * aperture / (h2 + aperture * aperture));
    float dEns = D_GGX(aEns, hn);
    float vEns = V_GGX_SmithCorrelated(aEns, nl, nv);
    float ensemble = dEns * vEns;

    float stonePitch = 0.0032; // 3.2 mm crystal grid
    float eta = heroMode * (1.0 - smoothstep(0.0005, 0.0018, footprint));
    float discrete = 0.0;
    if (eta > 0.01) {
      vec2 cell = floor(chartUV / stonePitch);
      vec2 m = vec2(dot(T, H), dot(B, H)) / hn;
      vec2 dmx = dFdx(m), dmy = dFdy(m);
      float sigPix2 = (dot(dmx, dmx) + dot(dmy, dmy)) / 12.0;
      float sigLight2 = 0.25 * aperture * aperture / max(h2, 0.04);
      float sig2 = 0.032 * 0.032 + sigLight2 + min(sigPix2, 0.08);
      float invSig2 = 1.0 / max(sig2, 1e-4);
      float normG = 1.0 / (6.2831853 * sig2);

      float facetSum = 0.0;
      for (int i = 0; i < 3; i++) {
        vec2 hRnd = v2Hash22(cell + vec2(float(i) * 19.37, float(i) * 7.13));
        float ang = hRnd.x * 6.2831853;
        float rad = i == 0 ? 0.08 * hRnd.y : (0.22 + 0.26 * hRnd.y);
        vec2 mi = vec2(cos(ang), sin(ang)) * rad;
        vec2 dm = m - mi;
        float w = i == 0 ? 0.40 : 0.30;
        facetSum += w * normG * exp(-0.5 * dot(dm, dm) * invSig2);
      }
      float hn4 = max(hn * hn * hn * hn, 0.02);
      float dStone = min(facetSum / hn4, 24.0);
      discrete = dStone * vEns;
    }

    float lobe = mix(ensemble, mix(ensemble, discrete, 0.85), eta);
    vec3 prism = mix(vec3(1.0), vec3(1.04, 1.0, 0.96), 0.35 * eta);
    return prism * (F * lobe * nl);
  }

  struct V2BodyState {
    float wSkin;
    float wGarment;
    float wSock;
    float wTrouser;
    float wBinding;
    float crystalArea;
    float headDome;
    float scalpMask;
    float chalkMask;
    float sebumR0;
    float sebumW0;
    float epidR1;
    float vellusWeight;
    float clothAt;
    float clothAb;
    float clothF0;
    float clothSheenWeight;
    float clothSheenRough;
    vec3  clothSheenTint;
    float vCavity;
    float ambientVis;
    float hemAO;
    float skinCurvature;
    float thinTissue;
    float lambdaMin;
    float lambdaMax;
    vec2  eComp;
    vec2  chartUV;
    float chartFootprint;
    vec3  skinAlbedo;
    vec3  clothAlbedo;
    vec3  N_geom;
    vec3  N_skin;
    vec3  N_cloth;
    vec3  N_bent;
    vec3  T_cloth;
    vec3  B_cloth;
    vec4  hallBanks;
    vec3  roomSH;
  };

  V2BodyState v2Body;

  void v2BodyDirect(
    const in IncidentLight source,
    const in vec3 geomPos,
    const in vec3 geomNormal,
    const in vec3 V,
    const in vec3 clearcoatN,
    const in PhysicalMaterial mat,
    inout ReflectedLight light
  ) {
    float shadowScalar = v2LastShadow;
    v2LastShadow = 1.0;

    vec3 L = source.direction;
    vec3 flux = source.color;
    float side = dot(L, viewMatrix[2].xyz);
    #ifdef TRAMPED_HALL
      vec2 gain = side > 0.0 ? v2Body.hallBanks.xz : v2Body.hallBanks.yw;
      vec3 up = viewMatrix[1].xyz;
      L = L * gain.x + up * ((gain.y - gain.x) * dot(L, up));
      float fLen = max(length(L), 1e-4);
      flux *= fLen;
      L /= fLen;
    #endif

    float front = smoothstep(-0.2, 0.7, side);
    float extent = mix(0.34 + 0.21 * front, 0.28, competition);

    // 1. SKIN CLOSURE (Penner 256^2 + Shadow-Penumbra 128x64 + Transmission + Dual-Lobe GGX + Charlie Vellus)
    vec3 skinDiff = vec3(0.0);
    vec3 skinSpec = vec3(0.0);
    if (v2Body.wSkin > 0.001) {
      vec3 Ng = v2Body.N_geom;
      vec3 Ns = v2Body.N_skin;
      float nlSmooth = dot(Ng, L);
      float nlSharp = dot(Ns, L);

      // Chromatic normal blending (Penner/Jimenez: R scatters further than B)
      vec3 nlChroma = vec3(
        mix(nlSharp, nlSmooth, 0.72),
        mix(nlSharp, nlSmooth, 0.42),
        mix(nlSharp, nlSmooth, 0.22)
      );
      float kNorm = clamp((v2Body.skinCurvature + 12.0 * extent) / ${PENNER_MAX_CURVATURE.toFixed(1)}, 0.0, 1.0);
      float sssR = texture2D(uPennerSkinLUT, vec2(0.5 * nlChroma.r + 0.5, kNorm)).r;
      float sssG = texture2D(uPennerSkinLUT, vec2(0.5 * nlChroma.g + 0.5, kNorm)).g;
      float sssB = texture2D(uPennerSkinLUT, vec2(0.5 * nlChroma.b + 0.5, kNorm)).b;
      vec3 pennerDiff = vec3(sssR, sssG, sssB);

      // Shadow-Penumbra Scattering LUT (warm red-orange terminator scatter)
      float penSharp = mix(0.35, 0.78, competition);
      vec3 shadCol = texture2D(uShadowScatterLUT, vec2(saturate(shadowScalar), penSharp)).rgb;

      // Thin-tissue backlit transmission (ears, fingers, webs, Achilles)
      vec3 backTrans = vec3(0.0);
      if (v2Body.thinTissue > 0.01) {
        float tM = mix(0.028, 0.0028, v2Body.thinTissue);
        vec3 transAtten = vec3(1.0, 0.34, 0.14) * exp(-vec3(tM) / vec3(0.0085, 0.0028, 0.0014));
        vec3 backDir = normalize(-L - 0.35 * Ng);
        float wrapBack = 0.35 * saturate(-nlSmooth) + 0.65 * pow(saturate(dot(V, backDir)), 4.0);
        backTrans = flux * v2Body.skinAlbedo * transAtten * wrapBack * (0.45 + 0.55 * v2Body.ambientVis);
      }

      // Dual-Lobe GGX (F0 = 0.028, sharp sebum/sweat lobe + broad epidermal lobe)
      vec3 H = L + V;
      float h2 = dot(H, H);
      float size2 = extent * extent;
      vec3 halfDir = H * inversesqrt(max(h2, size2));
      float nh = saturate(dot(Ns, halfDir));
      float vh = saturate(0.5 * sqrt(h2 + 0.5 * size2));
      float nv = saturate(dot(Ns, V));
      float inc = saturate(nlSharp);
      float projV = sqrt(mix(nv * nv, 1.0, 0.5 * size2));

      vec3 dNx = dFdx(Ng), dNy = dFdy(Ng);
      float normVar = (dot(dNx, dNx) + dot(dNy, dNy)) / 12.0;
      float srcVar = size2 / (h2 + size2);

      float a0 = sqrt(min(1.0, pow4(v2Body.sebumR0) + normVar + srcVar));
      float a1 = sqrt(min(1.0, pow4(v2Body.epidR1) + normVar + srcVar));
      float lobe0 = D_GGX(a0, nh) * V_GGX_SmithCorrelated(a0, inc, projV);
      float lobe1 = D_GGX(a1, nh) * V_GGX_SmithCorrelated(a1, inc, projV);

      float f0Val = mix(0.028, 0.010, v2Body.chalkMask);
      vec3 f0 = vec3(f0Val);
      float f90 = mix(0.65, 0.25, v2Body.chalkMask);
      vec3 F = F_Schlick(f0, f90, vh);
      vec3 dualSpec = F * (inc * ((1.0 - v2Body.sebumW0) * lobe1 + v2Body.sebumW0 * lobe0));

      // Charlie Vellus-Hair Grazing Sheen with reciprocal energy conservation
      vec3 vellusTint = v2Body.vellusWeight * vec3(0.14, 0.11, 0.095);
      float dSh = v2D_Charlie(0.62, nh);
      float vSh = v2V_Ashikhmin(inc, nv);
      vec3 sheenSpec = vellusTint * (dSh * vSh * inc);
      float maxSh = max(vellusTint.r, max(vellusTint.g, vellusTint.b));
      float tDirect = 1.0 - maxSh * max(v2SheenAlbedo(nv, 0.62), v2SheenAlbedo(inc, 0.62));

      skinDiff = (flux * shadCol * pennerDiff * BRDF_Lambert(v2Body.skinAlbedo) * (1.0 - f0) + backTrans) * tDirect;
      skinSpec = flux * shadowScalar * (dualSpec * tDirect + sheenSpec);
    }

    // 2. CLOTH CLOSURE (4-Fabric Anisotropic GGX + Charlie Sheen + Discrete Crystal Glints)
    vec3 clothDiff = vec3(0.0);
    vec3 clothSpec = vec3(0.0);
    float wCloth = 1.0 - v2Body.wSkin;
    if (wCloth > 0.001) {
      vec3 Nc = v2Body.N_cloth;
      vec3 Tc = v2Body.T_cloth;
      vec3 Bc = v2Body.B_cloth;
      float nl = saturate(dot(Nc, L));
      float nv = saturate(dot(Nc, V));

      vec3 H = L + V;
      float h2 = dot(H, H);
      float size2 = extent * extent;
      vec3 halfDir = H * inversesqrt(max(h2, size2));
      float nh = saturate(dot(Nc, halfDir));
      float vh = saturate(0.5 * sqrt(h2 + 0.5 * size2));
      float th = dot(Tc, halfDir), bh = dot(Bc, halfDir);
      float tl = dot(Tc, L), bl = dot(Bc, L);
      float tv = dot(Tc, V), bv = dot(Bc, V);

      vec3 dNx = dFdx(v2Body.N_geom), dNy = dFdy(v2Body.N_geom);
      float normVar = (dot(dNx, dNx) + dot(dNy, dNy)) / 12.0;
      float srcVar = 0.35 * size2 / (h2 + size2);
      float at = sqrt(min(1.0, v2Body.clothAt * v2Body.clothAt + normVar + srcVar));
      float ab = sqrt(min(1.0, v2Body.clothAb * v2Body.clothAb + normVar + srcVar));

      float D_aniso = v2D_GGX_Aniso(at, ab, nh, th, bh);
      float V_aniso = v2V_GGX_Aniso(at, ab, max(nl, 0.001), max(nv, 0.001), tl, bl, tv, bv);
      vec3 F_c = F_Schlick(vec3(v2Body.clothF0), max(0.25, 1.0 - 0.5 * (at + ab)), vh);
      vec3 specCloth = F_c * (nl * D_aniso * V_aniso);

      vec3 shCol = v2Body.clothSheenTint * v2Body.clothSheenWeight;
      float dSh = v2D_Charlie(v2Body.clothSheenRough, nh);
      float vSh = v2V_Ashikhmin(nl, nv);
      vec3 sheenCloth = shCol * (dSh * vSh * nl);
      float maxSh = max(shCol.r, max(shCol.g, shCol.b));
      float tDirect = 1.0 - maxSh * max(v2SheenAlbedo(nv, v2Body.clothSheenRough), v2SheenAlbedo(nl, v2Body.clothSheenRough));

      vec3 baseDiff = BRDF_Lambert(v2Body.clothAlbedo) * (1.0 - v2Body.clothF0) * nl * tDirect;
      vec3 baseSpec = specCloth * tDirect + sheenCloth;

      float cryst = v2Body.crystalArea;
      if (cryst > 0.02) {
        vec3 stoneSpec = v2EvalCrystalResponse(
          L, V, Nc, Tc, Bc, v2Body.chartUV, v2Body.chartFootprint, extent, uOpticalTier
        );
        vec3 stoneDiff = BRDF_Lambert(v2Body.clothAlbedo * 0.25 + vec3(0.06)) * nl;
        baseDiff = mix(baseDiff, stoneDiff, cryst);
        baseSpec = mix(baseSpec, stoneSpec, cryst);
      }

      float horiz = smoothstep(-0.12, 0.08, dot(v2Body.N_geom, L));
      clothDiff = flux * shadowScalar * baseDiff * horiz;
      clothSpec = flux * shadowScalar * baseSpec * horiz;
    }

    light.directDiffuse += v2Body.wSkin * skinDiff + wCloth * clothDiff;
    light.directSpecular += v2Body.wSkin * skinSpec + wCloth * clothSpec;
  }

  #undef RE_Direct
  #define RE_Direct(L,P,N,V,C,M,R) v2BodyDirect(L,P,N,V,C,M,R)
`

const BODY_V2_DRESS_CHUNK = /* glsl */`
  float garment = v2Border(vCut.x);
  float stocking = v2Border(vCut.y);
  float trousers = 0.0;
  float isBrief = 0.0;
  #ifndef FEMALE_CAST
    float belowWaist = v2Border(0.141 - vRest.y - 0.105 * vRest.x + 0.010 * vRest.z) * (1.0 - smoothstep(0.25, 0.60, vCut.z));
    if (uHideTrousers > 0.5) {
      // Theory B/C deflated male body: singlet + modest compression brief yoke + bare legs + ribbed socks (zero ghost trousers!)
      float briefYoke = v2Border(0.165 + vLeg.y - 0.26 * abs(vRest.z)) * belowWaist;
      isBrief = briefYoke;
      garment = max(garment * (1.0 - belowWaist), briefYoke);
      trousers = 0.0;
    } else {
      trousers = belowWaist;
    }
  #endif

  float wGarment = garment;
  float wSock = (1.0 - garment) * stocking;
  float wSkin = (1.0 - garment) * (1.0 - stocking);

  // Seamless bind-space metric derivatives (evaluated BEFORE any branches!)
  vec3 dxRest = dFdx(vRest), dyRest = dFdy(vRest);
  float footprint = sqrt(max(dot(dxRest, dxRest), dot(dyRest, dyRest)));
  float resolved = 1.0 - smoothstep(0.0012, 0.0046, footprint);

  // Orthonormal rest-chart basis (u0 = vertical/axial warp, v0 = circumferential weft)
  // Differentiate seamless vRest directly so vCut.z/vCut.w blend zones never inject fake shear!
  vec3 dp0x = dxRest, dp0y = dyRest;
  vec3 dpWx = dFdx(-vViewPosition), dpWy = dFdy(-vViewPosition);
  vec3 nObjEst = normalize(cross(dp0x, dp0y) + vec3(0.0, 0.0, 1e-6));

  // 100% branch-cut-free rest-metre chart (U, V) — ZERO atan() seams on torso, sleeves, or legs!
  float sideSign = vRest.z < 0.0 ? -1.0 : 1.0;
  float armBlend = smoothstep(0.05, 0.80, vCut.z);
  float legBlend = smoothstep(0.05, 0.80, vCut.w);
  vec2 torsoChart = vec2(vRest.y, 0.78 * vRest.z + 0.62 * vRest.x);
  vec2 armChart = vec2(vArm.y, 0.78 * vArm.x + 0.62 * (abs(vArm.z) - 0.188));
  vec2 legChart = vec2(-vLeg.y, 0.78 * vLeg.x + 0.62 * (sideSign * vLeg.z - 0.078));
  vec2 chartUV = mix(mix(torsoChart, armChart, armBlend), legChart, legBlend);

  // Path B: Pure-GPU Cauchy-Green Deformation Tensor (only evaluated for garments or strain heatmaps!)
  vec3 fU = vec3(0.0), fV = vec3(0.0);
  float validF = 0.0;
  vec4 Cpack = vec4(1.0, 0.0, 1.0, 0.0);
  bool needStrain = (wGarment > 0.01 && uUsePathBStrain > 0.5 && isBrief < 0.5)
    || (uHeatmapMode > 0.5 && uHeatmapMode < 2.5);
  if (needStrain) {
    vec3 upAxis = vec3(0.0, 1.0, 0.0);
    vec3 u0 = upAxis - nObjEst * dot(upAxis, nObjEst);
    float u0Len = length(u0);
    u0 = u0Len > 0.05 ? (u0 / u0Len) : vec3(1.0, 0.0, 0.0);
    vec3 v0 = normalize(cross(nObjEst, u0));

    mat2 JU = mat2(dot(u0, dp0x), dot(v0, dp0x), dot(u0, dp0y), dot(v0, dp0y));
    float detJU = JU[0][0] * JU[1][1] - JU[1][0] * JU[0][1];
    float frob2 = dot(JU[0], JU[0]) + dot(JU[1], JU[1]) + 1e-12;
    float sigAbs = smoothstep(1e-10, 1e-8, abs(detJU));
    float sigCond = smoothstep(0.02, 0.12, abs(detJU) / frob2);
    validF = sigAbs * sigCond * uUsePathBStrain;

    float invDetJU = 1.0 / (abs(detJU) > 1e-11 ? detJU : 1e-11);
    mat2 invJU = mat2(JU[1][1], -JU[0][1], -JU[1][0], JU[0][0]) * invDetJU;
    vec3 fU_raw = dpWx * invJU[0][0] + dpWy * invJU[0][1];
    vec3 fV_raw = dpWx * invJU[1][0] + dpWy * invJU[1][1];
    fU = fU_raw - nonPerturbedNormal * dot(nonPerturbedNormal, fU_raw);
    fV = fV_raw - nonPerturbedNormal * dot(nonPerturbedNormal, fV_raw);

    float Cuu_raw = clamp(dot(fU, fU), 0.15, 2.5);
    float Cvv_raw = clamp(dot(fV, fV), 0.15, 2.5);
    float Cuv_raw = clamp(dot(fU, fV), -0.95 * sqrt(Cuu_raw * Cvv_raw), 0.95 * sqrt(Cuu_raw * Cvv_raw));
    Cpack = vec4(mix(1.0, Cuu_raw, validF), mix(0.0, Cuv_raw, validF), mix(1.0, Cvv_raw, validF), 0.0);

    #ifndef FEMALE_CAST
      float waistDist = -(0.141 - vRest.y - 0.105 * vRest.x + 0.010 * vRest.z);
      float waistAbove = smoothstep(0.0, 0.095, waistDist) * (1.0 - smoothstep(0.08, 0.16, waistDist)) * (1.0 - armBlend);
      Cpack.x -= 0.045 * waistAbove * (1.0 - trousers) * (1.0 - isBrief) * uUsePathBStrain;
    #endif
  }

  // -----------------------------------------------------------------------
  // SKIN MATERIAL EVALUATION (Strictly gated to skin pixels!)
  // -----------------------------------------------------------------------
  vec3 skinPigment = vec3(0.50, 0.23, 0.14);
  float skinRough = 0.52;
  float skinBump = 0.0;
  float facialDome = 0.0;
  float earZone = 0.0;
  float scalpMask = 0.0;
  float scalpShadow = 1.0;
  float poreAmp = 0.0;
  float poreCavity = 1.0;
  float sebumR0 = 0.24;
  float sebumW0 = 0.17;
  float epidR1 = 0.52;
  float chalkMask = 0.0;
  float vellusWeight = 0.0;
  float furrowVis = 1.0;

  if (wSkin > 0.005) {
    complexionAt(skinPigment, skinRough, skinBump);

    float headRegion = smoothstep(0.60, 0.68, vRest.y);
    facialDome = headRegion * smoothstep(0.005, 0.065, vRest.x) * (1.0 - smoothstep(0.055, 0.082, abs(vRest.z)));
    earZone = smoothstep(0.070, 0.088, abs(vRest.z)) * (1.0 - smoothstep(0.008, 0.055, vRest.x))
      * smoothstep(0.672, 0.715, vRest.y) * (1.0 - smoothstep(0.762, 0.812, vRest.y));

    // Gate 3 triplanar pore fetches strictly to resolved close-up skin!
    float poreHeight = 0.0;
    float poreRough = 0.0;
    float dermalMottle = 0.0;
    if (resolved > 0.01) {
      vec4 poreTex = v2SamplePores(vRest, nObjEst, 58.0, footprint);
      poreHeight = (poreTex.r - 0.5) * 2.0;
      poreRough = (poreTex.g - 0.5) * 2.0;
      poreCavity = poreTex.b;
      dermalMottle = (poreTex.a - 0.5) * 2.0;
    }

    poreAmp = resolved * mix(1.0, 0.55, facialDome);
    skinBump += poreAmp * 0.000058 * poreHeight;
    skinRough += poreAmp * 0.036 * poreRough;

    float boneEminence = smoothstep(0.03, 0.08, vRest.x) * smoothstep(0.73, 0.81, vRest.y) * (1.0 - smoothstep(0.04, 0.075, abs(vRest.z)));
    float clavRidge = exp(-pow((vRest.y - 0.535 - 0.16 * abs(vRest.z)) / 0.018, 2.0)) * smoothstep(0.015, 0.055, vRest.x);
    float boneCool = saturate(0.55 * boneEminence + 0.65 * clavRidge);
    float vascularWarm = saturate(0.75 * earZone + 0.35 * headRegion * smoothstep(0.035, 0.075, abs(vRest.z)) * (1.0 - facialDome));
    skinPigment *= 1.0 + dermalMottle * vec3(0.016, -0.012, -0.018);
    skinPigment *= mix(vec3(1.0), vec3(1.025, 1.035, 1.045), 0.38 * boneCool);
    skinPigment *= mix(vec3(1.0), vec3(1.055, 0.965, 0.935), 0.55 * vascularWarm);

    scalpMask = v2HairlineMask(vRest);
    scalpShadow = 1.0 - 0.32 * scalpMask;

    float deltoidZone = exp(-pow((vRest.y - 0.475) / 0.085, 2.0)) * smoothstep(0.11, 0.21, abs(vRest.z));
    float shinRidge = smoothstep(0.18, 0.75, vCut.w) * smoothstep(0.01, 0.05, vLeg.x);
    float forearmRidge = smoothstep(0.15, 0.80, vCut.z) * (1.0 - smoothstep(0.10, 0.32, vArm.y));
    float oilyZone = saturate(0.85 * deltoidZone + 0.65 * clavRidge + 0.55 * shinRidge + 0.45 * forearmRidge);

    sebumR0 = mix(0.24, 0.195, oilyZone);
    sebumW0 = mix(0.17, 0.245, oilyZone);
    epidR1 = clamp(skinRough, 0.47, 0.63);
    sebumR0 = mix(sebumR0, 0.285, facialDome);
    sebumW0 = mix(sebumW0, 0.125, facialDome);
    epidR1 = mix(epidR1, 0.565, facialDome);

    float musAct = saturate(vSkinDrive.x);
    float skinStretch = saturate(vSkinDrive.y);
    float skinCompress = saturate(vSkinDrive.z);
    float tendonFurrow = vSkinDrive.w;

    sebumR0 = clamp(sebumR0 - 0.055 * skinStretch - 0.025 * musAct, 0.16, 0.32);
    sebumW0 = clamp(sebumW0 + 0.055 * musAct - 0.06 * skinCompress, 0.08, 0.30);
    epidR1 = clamp(epidR1 + 0.075 * skinCompress - 0.03 * skinStretch, 0.44, 0.72);
    skinPigment *= mix(vec3(1.0), vec3(1.032, 0.972, 0.950), 0.70 * musAct);
    skinPigment *= mix(vec3(1.0), vec3(1.055, 1.075, 1.060), 0.45 * skinStretch * boneCool);
    skinPigment *= mix(vec3(1.0), vec3(1.010, 0.905, 0.860), 0.45 * skinCompress);
    skinBump += resolved * 0.00055 * clamp(tendonFurrow, -1.0, 1.0);
    float veinTone = smoothstep(0.25, 0.95, tendonFurrow) * resolved * smoothstep(0.15, 0.75, vCut.z);
    skinPigment *= mix(vec3(1.0), vec3(0.92, 0.96, 1.02), 0.22 * veinTone);
    furrowVis = 1.0 - 0.34 * max(0.0, -tendonFurrow) * (0.35 + 0.65 * musAct);

    // Subtle Magnesium Gymnastics Chalk Dust (palms & inner wrists only — never white gloves!)
    vec3 handPt = vec3(vArm.x, -vArm.y, sideSign * vArm.z);
    float handW = smoothstep(0.08, 0.86, vCut.z) * smoothstep(-0.045, 0.065, handPt.y);
    float palmSide = (1.0 - smoothstep(0.145, 0.172, handPt.z)) * smoothstep(0.025, 0.085, handPt.y) * (1.0 - smoothstep(0.145, 0.185, handPt.y));
    float wristChalk = smoothstep(0.08, 0.86, vCut.z) * exp(-pow((handPt.y + 0.005) / 0.035, 2.0)) * (1.0 - smoothstep(0.145, 0.172, handPt.z));
    float shinChalk = smoothstep(0.15, 0.80, vCut.w) * exp(-pow((-vLeg.y - 0.62) / 0.09, 2.0)) * smoothstep(0.015, 0.055, vLeg.x);
    float chalkClump = smoothstep(-0.15, 0.75, poreHeight * -0.5 + dermalMottle * 0.8 + 0.25);
    chalkMask = clamp((0.19 * handW * palmSide + 0.08 * wristChalk + 0.05 * shinChalk) * (0.35 + 0.65 * chalkClump), 0.0, 0.22);
    skinPigment = mix(skinPigment, vec3(0.76, 0.74, 0.71), chalkMask);
    sebumW0 *= (1.0 - 0.85 * chalkMask);
    epidR1 = mix(epidR1, 0.84, chalkMask);

    vellusWeight = (0.75 + 0.35 * smoothstep(0.15, 0.75, vCut.z) + 0.25 * headRegion) * (1.0 - palmSide) * (1.0 - chalkMask);
  }

  // -----------------------------------------------------------------------
  // GARMENT & SOCK MATERIAL EVALUATION (Strictly gated per material!)
  // -----------------------------------------------------------------------
  vec3 cotton = vec3(0.75, 0.75, 0.74), ink = vec3(0.014, 0.022, 0.060);
  float fuzz = 0.78, pile = 0.0, yarn = 0.50, weft = 0.0;
  float stonesArea = 0.0, bindingMask = 0.0, seamDamp = 1.0;

  V2WrinkleOut wrk;
  wrk.height = 0.0;
  wrk.gradUV = vec2(0.0);
  wrk.vCavity = 1.0;
  wrk.lambdaMin = 1.0;
  wrk.lambdaMax = 1.0;
  wrk.detJ = 1.0;
  wrk.eComp = vec2(1.0, 0.0);
  wrk.ampEff = 0.0;

  if (wSock > 0.005) {
    socksAt(cotton, fuzz, pile);
  }

  if (wGarment > 0.005) {
    v2JerseyAt(ink, yarn, weft, stonesArea, bindingMask, seamDamp);

    #ifndef FEMALE_CAST
      if (trousers > 0.005) {
        vec3 satin = vec3(0.0);
        float depthT = 0.0, glossT = 0.50;
        trousersAt(satin, glossT, depthT);
        ink = mix(ink, satin, trousers);
        yarn = mix(yarn, glossT, trousers);
        weft = mix(weft, depthT, trousers);
      }
    #endif

    // Strictly gate Path B Phasor Wrinkles to garments (never skin, socks, or brief yoke!)
    if (uUsePathBStrain > 0.5 && isBrief < 0.5) {
      float garLambdaPre = 1.04;
      float garPoisson = 0.35;
      float garLamBase = 0.024;
      float garAlphaT = 4.5;
      float garAmpMax = 0.0011;
      float garGamma = 0.20;
      #ifdef FEMALE_CAST
        garLambdaPre = 1.09;
        garPoisson = 0.42;
        garLamBase = mix(0.019, 0.014, armBlend);
        garAlphaT = 6.5;
        garAmpMax = 0.0010;
        garGamma = 0.26;
      #else
        garLambdaPre = mix(1.04, 1.00, trousers);
        garPoisson = mix(0.35, 0.25, trousers);
        garLamBase = mix(0.024, 0.036, trousers);
        garAlphaT = mix(4.5, 4.0, trousers);
        garAmpMax = mix(0.0011, 0.0018, trousers);
        garGamma = mix(0.20, 0.18, trousers);
      #endif

      wrk = v2EvalStrainWrinkles(
        chartUV, Cpack, vec2(1.0, 0.0),
        garLambdaPre, garPoisson, 0.026, garLamBase, garAlphaT, garAmpMax, garGamma,
        0.005, 0.0, seamDamp * (1.0 - isBrief), footprint
      );
    }

    // Dynamic attenuation of static textile.webp fold impression under stretch (skip on brief yoke)
    if (isBrief < 0.5) {
      vec3 foldPaint = ink;
      float foldRough = yarn;
      float foldHeight = weft;
      registerFold(foldPaint, foldRough, foldHeight, trousers);
      float staticFoldKeep = (1.0 - smoothstep(1.02, 1.14, wrk.lambdaMax)) * (1.0 - 0.55 * uUsePathBStrain);
      ink = mix(ink, foldPaint, 0.72 + 0.28 * staticFoldKeep);
      yarn = mix(yarn, foldRough, 0.72 + 0.28 * staticFoldKeep);
      weft = mix(weft, foldHeight, staticFoldKeep);
    }
  } else if (uHeatmapMode > 0.5 && uHeatmapMode < 2.5) {
    // Lightweight strain eigenvalues for diagnostic heatmap visualization only (no phasor loops!)
    float mC = 0.5 * (Cpack.x + Cpack.z);
    float dC = 0.5 * (Cpack.x - Cpack.z);
    float rC = sqrt(dC * dC + Cpack.y * Cpack.y);
    wrk.lambdaMax = sqrt(max(1e-4, mC + rC));
    wrk.lambdaMin = sqrt(max(1e-4, mC - rC));
    vec2 rawE = dC <= 0.0 ? vec2(rC - dC, -Cpack.y) : vec2(-Cpack.y, rC + dC);
    wrk.eComp = length(rawE) > 1e-5 ? normalize(rawE) : vec2(1.0, 0.0);
  }

  // 4-Fabric Anisotropic GGX + Charlie Sheen Calibration (luminance-scaled so dark navy stays rich & deep!)
  float stretchU = smoothstep(0.015, 0.17, sqrt(max(Cpack.x, 0.15)) - 1.0);
  float stretchV = smoothstep(0.015, 0.17, sqrt(max(Cpack.z, 0.15)) - 1.0);
  float inkLuma = dot(ink, vec3(0.299, 0.587, 0.114));
  float cAt, cAb, cF0, cShW, cShR;
  vec3 cShTint;
  #ifdef FEMALE_CAST
    float leoDarkScale = mix(0.28, 1.0, smoothstep(0.03, 0.35, inkLuma));
    cAt = 0.20 * (1.0 - 0.22 * stretchU + 0.08 * stretchV);
    cAb = 0.34 * (1.0 - 0.18 * stretchV + 0.05 * stretchU);
    cF0 = mix(0.038, 0.054, smoothstep(0.02, 0.16, wrk.lambdaMax - 1.0));
    cShW = 0.12 * leoDarkScale * (1.0 - 0.25 * stretchU);
    cShR = 0.54;
    cShTint = mix(ink * 2.2 + vec3(0.04, 0.05, 0.08), vec3(0.88, 0.91, 1.0), smoothstep(0.08, 0.50, inkLuma));
  #else
    float singDarkScale = mix(0.30, 1.0, smoothstep(0.03, 0.35, inkLuma));
    float sAt = mix(0.28, 0.23, bindingMask) * (1.0 - 0.08 * stretchU);
    float sAb = mix(0.43, 0.32, bindingMask) * (1.0 - 0.06 * stretchV);
    float tAt = 0.15;
    float tAb = 0.34;
    cAt = mix(sAt, tAt, trousers);
    cAb = mix(sAb, tAb, trousers);
    cF0 = mix(0.026, 0.046, trousers);
    cShW = mix(0.035 * singDarkScale, 0.11, trousers);
    cShR = mix(0.70, 0.52, trousers);
    vec3 singTint = ink * 1.6 + vec3(0.04, 0.05, 0.07);
    cShTint = mix(singTint, vec3(0.95, 0.96, 1.0), trousers);
  #endif

  // Cotton ribbed competition socks
  float sockMix = wSock / max(wGarment + wSock, 1e-4);
  vec3 clothAlbedo = mix(ink, cotton, sockMix);
  cAt = mix(cAt, 0.36, sockMix);
  cAb = mix(cAb, 0.53, sockMix);
  cF0 = mix(cF0, 0.038, sockMix);
  cShW = mix(cShW, 0.24, sockMix);
  cShR = mix(cShR, 0.64, sockMix);
  cShTint = mix(cShTint, vec3(0.96, 0.95, 0.93), sockMix);

  float sockChalk = sockMix * (1.0 - smoothstep(-0.92, -0.87, vLeg.y)) * 0.12;
  clothAlbedo = mix(clothAlbedo, vec3(0.85, 0.84, 0.82), sockChalk);
  cShW *= (1.0 - sockChalk);

  // -----------------------------------------------------------------------
  // NORMALS: Skin emboss + Cloth F C^-1 grad(h) push-forward (NEVER on socks!)
  // -----------------------------------------------------------------------
  vec3 N_geom = nonPerturbedNormal;
  vec3 N_skin = emboss(-vViewPosition, N_geom, skinBump);

  vec3 N_wrinkle = N_geom;
  if (wGarment > 0.005 && wrk.ampEff > 1e-6 && isBrief < 0.5) {
    float detC = max(Cpack.x * Cpack.z - Cpack.y * Cpack.y, 0.35);
    vec3 gradS = (fU * (Cpack.z * wrk.gradUV.x - Cpack.y * wrk.gradUV.y)
                + fV * (-Cpack.y * wrk.gradUV.x + Cpack.x * wrk.gradUV.y)) / detC;
    float g2 = dot(gradS, gradS);
    N_wrinkle = normalize(N_geom - gradS * inversesqrt(1.0 + 12.0 * g2));
  }
  // Never apply trouser/garment wrinkles to ribbed socks
  N_wrinkle = normalize(mix(N_wrinkle, N_geom, sockMix));
  float clothMicroBump = mix(weft, pile, sockMix);
  vec3 N_cloth = emboss(-vViewPosition, N_wrinkle, clothMicroBump);

  vec3 fU_proj = fU - N_cloth * dot(N_cloth, fU);
  float fU2 = dot(fU_proj, fU_proj);
  vec3 fallbackUp = vec3(viewMatrix[1].xyz);
  vec3 fbT = fallbackUp - N_cloth * dot(N_cloth, fallbackUp);
  fbT = normalize(dot(fbT, fbT) > 1e-4 ? fbT : cross(N_cloth, vec3(1.0, 0.0, 0.0)));
  vec3 T_cloth = (fU2 > 1e-6 && validF > 0.1) ? (fU_proj * inversesqrt(fU2)) : fbT;
  vec3 B_cloth = normalize(cross(N_cloth, T_cloth));

  // Analytical Cloth-to-Skin Hem Contact AO (0..14 mm band right outside garment/sock edge)
  float dHemM = max(-vCut.x, 0.0);
  float dSockHemM = max(-vCut.y, 0.0);
  float hemBand = exp(-pow(dHemM / 0.0085, 2.0)) * smoothstep(-0.018, 0.0, vCut.x);
  float sockHemBand = exp(-pow(dSockHemM / 0.0085, 2.0)) * smoothstep(-0.018, 0.0, vCut.y);
  float hemAO = 1.0 - 0.30 * max(hemBand * (1.0 - uHideTrousers * smoothstep(0.14, 0.10, vRest.y)), sockHemBand);

  // Localized per-fragment chin-on-neck refinement (1 capsule, skin only)
  float fragCapAO = vCapAO.x;
  vec3 bentN = normalize(vBentNormal);
  if (wSkin > 0.01 && vRest.y > 0.51 && vRest.y < 0.65 && abs(vRest.z) < 0.11) {
    float cVis = 1.0;
    vec3 objN = normalize(vPosedNormalObj);
    vec3 cBent = objN;
    v2AccumCapsule(vPosedObj, objN, 4, cVis, cBent);
    fragCapAO = min(fragCapAO, cVis);
  }
  float microCavity = mix(1.0, poreCavity, 0.55 * poreAmp) * furrowVis * scalpShadow * hemAO;
  float gripVis = 1.0 - 0.42 * smoothstep(0.12, 0.68, vGripShadow);
  float ambientVis = clamp(min(fragCapAO, gripVis) * microCavity, 0.14, 1.0);

  v2Body.wSkin = wSkin;
  v2Body.wGarment = wGarment;
  v2Body.wSock = wSock;
  v2Body.wTrouser = trousers;
  v2Body.wBinding = bindingMask;
  v2Body.crystalArea = stonesArea * wGarment;
  v2Body.headDome = facialDome;
  v2Body.scalpMask = scalpMask;
  v2Body.chalkMask = chalkMask;
  v2Body.sebumR0 = sebumR0;
  v2Body.sebumW0 = sebumW0;
  v2Body.epidR1 = epidR1;
  v2Body.vellusWeight = vellusWeight;
  v2Body.clothAt = cAt;
  v2Body.clothAb = cAb;
  v2Body.clothF0 = cF0;
  v2Body.clothSheenWeight = cShW;
  v2Body.clothSheenRough = cShR;
  v2Body.clothSheenTint = cShTint;
  v2Body.vCavity = mix(wrk.vCavity, 1.0, sockMix * 0.5);
  v2Body.ambientVis = ambientVis;
  v2Body.hemAO = hemAO;
  v2Body.skinCurvature = vSkinGeom.x;
  v2Body.thinTissue = max(vSkinGeom.y, 0.85 * earZone);
  v2Body.lambdaMin = wrk.lambdaMin;
  v2Body.lambdaMax = wrk.lambdaMax;
  v2Body.eComp = wrk.eComp;
  v2Body.chartUV = chartUV;
  v2Body.chartFootprint = footprint;
  v2Body.skinAlbedo = skinPigment;
  v2Body.clothAlbedo = clothAlbedo;
  v2Body.N_geom = N_geom;
  v2Body.N_skin = N_skin;
  v2Body.N_cloth = N_cloth;
  v2Body.N_bent = bentN;
  v2Body.T_cloth = T_cloth;
  v2Body.B_cloth = B_cloth;

  diffuseColor.rgb = mix(clothAlbedo, skinPigment, wSkin);
  roughnessFactor = clamp(mix(0.5 * (cAt + cAb), epidR1, wSkin), 0.18, 0.92);
  normal = normalize(mix(N_cloth, N_skin, wSkin));
`

const BODY_V2_PREPARE_LIGHTS = /* glsl */`
  vec3 bentWorld = inverseTransformDirection(v2Body.N_bent, viewMatrix);
  #ifdef TRAMPED_HALL
    vec2 v2Place = cameraPosition.xy - (vViewPosition * mat3(viewMatrix)).xy;
    v2Body.roomSH = roomBounce(bentWorld, v2Place, v2Body.hallBanks);
  #else
    v2Body.roomSH = v2StudioBounce(bentWorld, v2Body.hallBanks);
  #endif
  #include <lights_fragment_begin>
`

const BODY_V2_INDIRECT_LIGHTS = /* glsl */`
  #include <lights_fragment_end>
  {
    vec3 V = geometryViewDir;
    vec3 room = v2Body.roomSH;

    // 1. SKIN INDIRECT (Bent-Normal SH + Jimenez MultiBounceAO + Dual-Lobe IBL with Lobe 0!)
    vec3 skinIndDiff = vec3(0.0);
    vec3 skinIndSpec = vec3(0.0);
    if (v2Body.wSkin > 0.001) {
      vec3 Ns = v2Body.N_skin;
      float nv = saturate(dot(Ns, V));
      vec3 rView = reflect(-V, Ns);
      float horizon = saturate(1.0 + dot(rView, v2Body.N_geom));
      vec3 rWorld = inverseTransformDirection(rView, viewMatrix);

      #ifdef TRAMPED_HALL
        vec3 lobe0Env = hallLight(rWorld, 0.0);
        vec3 lobe1Env = hallLight(rWorld, 1.0);
      #else
        vec3 lobe0Env = v2StudioProbe(rWorld, 0.0);
        vec3 lobe1Env = v2StudioProbe(rWorld, 1.0);
      #endif

      float f0Val = mix(0.028, 0.010, v2Body.chalkMask);
      vec3 f0 = vec3(f0Val);
      float f90 = mix(0.65, 0.25, v2Body.chalkMask);
      vec3 env0 = mix(lobe0Env, lobe1Env, smoothstep(0.16, 0.44, v2Body.sebumR0));
      vec3 env1 = mix(lobe1Env, room, smoothstep(0.45, 0.90, v2Body.epidR1));
      vec3 brdf0 = EnvironmentBRDF(Ns, V, f0, f90, v2Body.sebumR0);
      vec3 brdf1 = EnvironmentBRDF(Ns, V, f0, f90, v2Body.epidR1);
      vec3 avgF = mix(brdf1, brdf0, v2Body.sebumW0);

      float specAO0 = v2SpecOcclusion(nv, v2Body.ambientVis, v2Body.sebumR0);
      float specAO1 = v2SpecOcclusion(nv, v2Body.ambientVis, v2Body.epidR1);
      vec3 dualIBL = v2Body.sebumW0 * env0 * brdf0 * specAO0 + (1.0 - v2Body.sebumW0) * env1 * brdf1 * specAO1;

      vec3 vellusTint = v2Body.vellusWeight * vec3(0.14, 0.11, 0.095);
      float eSh = v2SheenAlbedo(nv, 0.62);
      float tIBL = 1.0 - max(vellusTint.r, max(vellusTint.g, vellusTint.b)) * eSh;
      vec3 vellusIBL = vellusTint * eSh * lobe1Env * v2Body.ambientVis;

      vec3 mbAO = v2MultiBounceAO(v2Body.ambientVis, v2Body.skinAlbedo);
      vec3 hallDiff = mix(reflectedLight.indirectDiffuse, v2Body.skinAlbedo * room, 0.78);
      skinIndDiff = hallDiff * mbAO * (1.0 - avgF) * tIBL;
      skinIndSpec = (dualIBL * tIBL + vellusIBL) * (horizon * horizon);
    }

    // 2. CLOTH INDIRECT (Bent-Normal SH + Cavity/Capsule MultiBounceAO + Anisotropic IBL + Sheen IBL)
    vec3 clothIndDiff = vec3(0.0);
    vec3 clothIndSpec = vec3(0.0);
    float wCloth = 1.0 - v2Body.wSkin;
    if (wCloth > 0.001) {
      vec3 Nc = v2Body.N_cloth;
      float nv = saturate(dot(Nc, V));
      float anisoDiff = clamp((v2Body.clothAb - v2Body.clothAt) / max(v2Body.clothAb + v2Body.clothAt, 0.05), -0.6, 0.6);
      vec3 anisoB = normalize(mix(Nc, cross(cross(v2Body.T_cloth, V), v2Body.T_cloth) + Nc * 0.1, 0.35 * abs(anisoDiff)));
      vec3 rView = reflect(-V, anisoB);
      float horizon = saturate(1.0 + dot(rView, v2Body.N_geom));
      vec3 rWorld = inverseTransformDirection(rView, viewMatrix);

      #ifdef TRAMPED_HALL
        vec3 lobe0Env = hallLight(rWorld, 0.0);
        vec3 lobe1Env = hallLight(rWorld, 1.0);
      #else
        vec3 lobe0Env = v2StudioProbe(rWorld, 0.0);
        vec3 lobe1Env = v2StudioProbe(rWorld, 1.0);
      #endif

      float rEff = clamp(0.5 * (v2Body.clothAt + v2Body.clothAb), 0.14, 0.88);
      vec3 specEnv = mix(lobe0Env, mix(lobe1Env, room, smoothstep(0.42, 0.88, rEff)), smoothstep(0.14, 0.38, rEff));
      vec3 f0c = vec3(mix(v2Body.clothF0, 0.09, v2Body.crystalArea));
      vec3 brdfC = EnvironmentBRDF(Nc, V, f0c, max(0.25, 1.0 - rEff), mix(rEff, 0.18, v2Body.crystalArea));

      vec3 shCol = v2Body.clothSheenTint * v2Body.clothSheenWeight;
      float eSh = v2SheenAlbedo(nv, v2Body.clothSheenRough);
      float tIBL = 1.0 - max(shCol.r, max(shCol.g, shCol.b)) * eSh;
      float clothLuma = dot(v2Body.clothAlbedo, vec3(0.299, 0.587, 0.114));
      float darkSpecKeep = mix(0.45, 1.0, smoothstep(0.02, 0.25, clothLuma));
      vec3 sheenIBL = shCol * eSh * lobe1Env * (1.0 - v2Body.crystalArea) * 0.55;

      float clothAO = clamp(v2Body.ambientVis * v2Body.vCavity, 0.14, 1.0);
      vec3 mbAO = v2MultiBounceAO(clothAO, v2Body.clothAlbedo);
      float specAO = v2SpecOcclusion(nv, clothAO, rEff);

      float darkAmb = mix(0.74, 1.0, smoothstep(0.02, 0.25, clothLuma));
      vec3 hallDiff = mix(reflectedLight.indirectDiffuse, v2Body.clothAlbedo * room, 0.72) * darkAmb;
      clothIndDiff = hallDiff * mbAO * (1.0 - brdfC) * tIBL;
      clothIndSpec = (specEnv * brdfC * specAO * darkSpecKeep * tIBL + sheenIBL * clothAO) * (horizon * horizon);
    }

    reflectedLight.indirectDiffuse = v2Body.wSkin * skinIndDiff + wCloth * clothIndDiff;
    reflectedLight.indirectSpecular = v2Body.wSkin * skinIndSpec + wCloth * clothIndSpec;
  }
`

const BODY_V2_OUTPUT_CHUNK = /* glsl */`
  if (uSkinOnlyPass > 0.5) {
    // Cropped Skin-Only Diffuse Extract for Theory C Delta-SSS:
    // RGB = skin diffuse radiance ONLY (no specular/sheen!), A = linear view depth (0 outside skin).
    // Garment pixels write alpha=0 while keeping depthWrite active to Z-occlude skin behind clothes.
    if (v2Body.wSkin < 0.08) {
      gl_FragColor = vec4(0.0, 0.0, 0.0, 0.0);
      return;
    }
    vec3 skinDiffuseOnly = max(vec3(0.0), reflectedLight.directDiffuse + reflectedLight.indirectDiffuse);
    gl_FragColor = vec4(skinDiffuseOnly * v2Body.wSkin, max(0.001, vViewPosition.z));
    return;
  }
  if (uHeatmapMode > 0.5) {
    outgoingLight = v2EvalHeatmap(
      uHeatmapMode,
      v2Body.lambdaMin, v2Body.lambdaMax, v2Body.eComp, v2Body.chartUV,
      v2Body.skinCurvature, v2Body.vCavity,
      v2Body.hemAO * 0.025, 1.0 - v2Body.hemAO,
      v2Body.ambientVis, vSkinDrive.x, vSkinDrive.w,
      v2Body.wSkin, v2Body.thinTissue
    );
  } else if (uDeltaSSSMode > 0.5) {
    // Hold skin in linear HDR for signed Delta-SSS composition; tonemap non-skin garment normally.
    vec3 lin = max(outgoingLight, vec3(0.0));
    vec3 toned = uApplyShoulder > 0.5 ? recordedColour(lin) : lin;
    outgoingLight = mix(toned, lin, v2Body.wSkin);
    diffuseColor.a = 1.0 - v2Body.wSkin;
  } else if (uApplyShoulder > 0.5) {
    outgoingLight = recordedColour(max(outgoingLight, vec3(0.0)));
  }
  #include <opaque_fragment>
  if (uDeltaSSSMode > 0.5 && uHeatmapMode < 0.5) {
    gl_FragColor.a = 1.0 - v2Body.wSkin;
  }
`

/**
 * Creates the Realism v2 body material (skin + fused leotard/singlet/socks/optional trousers)
 * integrating deform-gl.js, Penner/Shadow LUTs, Dual-Lobe GGX, Charlie sheen,
 * 24-Capsule Bent-Normal AO, Path B Phasor Wrinkles, Crystal Glints, and 7 heatmaps.
 */
export function createBodyMaterialV2(rig, paletteV2, geometry, sharedEnv = {}, options = {}) {
  const {
    tier = 'parity',
    useMuscles = true,
    useContactFolding = false,
    useSkinSliding = false,
    usePsd = true,
    usePathBStrain = true,
    hideTrousers = false,
    heatmapMode = 'none',
    muscles = null,
    capsulesUniform = null,
  } = options

  const env = resolveEnvUniforms(sharedEnv)
  const kit = kitUniforms(rig)

  const mixes = new Float32Array(profile.order.length)
  const shapeA = { value: new T.Vector4() }
  const shapeB = { value: new T.Vector4() }
  const shapeC = { value: new T.Vector4() }

  const muscleUniforms = muscles?.uniforms ?? sharedEnv?.muscles?.uniforms ?? {
    uMuscleAct: { value: new Float32Array(28) },
    uTissueShift: { value: new Float32Array(24 * 4) },
    uMuscleGain: { value: useMuscles ? 1.0 : 0.0 },
  }

  const uAnatCapsules = capsulesUniform ?? paletteV2?.capsulesUniform ?? sharedEnv?.capsulesUniform ?? {
    value: new Float32Array(48 * 4),
  }

  const uniforms = {
    ...env.uniforms,
    ...kit,
    shapeA,
    shapeB,
    shapeC,
    uBonesV2: paletteV2.uniform,
    capWeights: paletteV2.capWeights,
    toePoint: paletteV2.toePoint,
    castSculpt: { value: geometry.userData.shoulders },
    uAnatCapsules,
    uAnatFemale: { value: rig.female ? 1.0 : 0.0 },
    uMuscleAct: muscleUniforms.uMuscleAct,
    uTissueShift: muscleUniforms.uTissueShift,
    uMuscleGain: muscleUniforms.uMuscleGain,
    uOpticalTier: { value: tier === 'hero' ? 1.0 : 0.0 },
    uHideTrousers: { value: hideTrousers ? 1.0 : 0.0 },
    uUsePathBStrain: { value: usePathBStrain ? 1.0 : 0.0 },
    uHeatmapMode: { value: resolveHeatmapId(heatmapMode) },
    uSkinOnlyPass: { value: 0.0 },
    uDeltaSSSMode: { value: 0.0 },
    uApplyShoulder: { value: env.applyShoulder ? 1.0 : 0.0 },
  }

  const material = new T.MeshStandardMaterial({ roughness: 0.5, metalness: 0.0 })
  material.name = rig.female ? 'Realism v2 Body (Female)' : 'Realism v2 Body (Male)'
  material.userData.v2Uniforms = uniforms
  material.userData.v2SkinMaterial = true

  const deformPars = v2VertexDeformPars({ useMuscles, useContactFolding, useSkinSliding, usePsd })

  const cacheKey = [
    'v2-body',
    rig.female ? 'f' : 'm',
    env.useHall ? 'hall' : 'studio',
    useMuscles ? 'mus' : 'nomus',
    useContactFolding ? 'cf' : 'nocf',
    useSkinSliding ? 'ss' : 'noss',
    usePsd ? 'psd' : 'nopsd',
  ].join('-')
  material.customProgramCacheKey = () => cacheKey

  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms)
    const defines = (rig.female ? '#define FEMALE_CAST\n' : '') + (env.useHall ? '#define TRAMPED_HALL\n' : '')

    shader.vertexShader =
      defines +
      BODY_V2_VERTEX_EXTRA +
      deformPars +
      v2Varyings +
      GLSL_CAPSULE_EVAL +
      shader.vertexShader
        .replace('#include <beginnormal_vertex>', BODY_V2_DEFORM_CHUNK)
        .replace('#include <begin_vertex>', 'vec3 transformed = posed;')

    shader.fragmentShader =
      defines +
      (env.useHall ? probeShader + irradiance : '') +
      response +
      v2Varyings +
      BODY_V2_FRAGMENT_DECLS +
      shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\n' +
            reliefNormals +
            baseSkin +
            whites +
            drape +
            GLSL_HEATMAP_HELPERS +
            GLSL_CAPSULE_EVAL +
            GLSL_BRDF_CORE +
            GLSL_PHASOR_WRINKLE +
            BODY_V2_SURFACE_LOGIC
        )
        .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + BODY_V2_LIGHT_PARS)
        .replace('#include <shadowmap_pars_fragment>', windowShadow + BODY_V2_SHADOW_CAPTURE)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + BODY_V2_DRESS_CHUNK)
        .replace('#include <lights_fragment_begin>', BODY_V2_PREPARE_LIGHTS)
        .replace('#include <lights_fragment_end>', BODY_V2_INDIRECT_LIGHTS)
        .replace('#include <opaque_fragment>', BODY_V2_OUTPUT_CHUNK)
  }

  function updateLight(p) {
    weights(p ?? {}, mixes)
    shapeA.value.fromArray(mixes)
    shapeB.value.fromArray(mixes, 4)
    shapeC.value.set(
      mixes[8],
      0,
      openLight(mixes[0], p?.grab ?? 0),
      openLight(mixes[1], p?.cradle ?? 0)
    )
  }

  function setOpticalMode(mode) {
    uniforms.uOpticalTier.value = mode === 'hero' ? 1.0 : 0.0
  }

  function setHeatmap(mode) {
    uniforms.uHeatmapMode.value = resolveHeatmapId(mode)
  }

  function dispose() {
    material.dispose()
  }

  return {
    material,
    uniforms,
    setOpticalMode,
    setHeatmap,
    updateLight,
    dispose,
  }
}

// ---------------------------------------------------------------------------
// 2. createClothMaterialV2 (Theory B & C Separated Physical Trousers / Shells)
// ---------------------------------------------------------------------------

const CLOTH_V2_VERTEX_PARS = /* glsl */`
  attribute vec2 aChart;
  attribute vec3 aRest;
  attribute vec4 aTailor;   // x=cutSDF_m, y=panelId (0..3), z=seamDist_m, w=pintuckMask (0..1)
  attribute vec4 aStrain;   // Cuu, Cuv, Cvv, kappa_comp (m^-1)
  attribute vec2 aContact;  // d_clear_m, p_contact_01
  uniform vec4 uAnatCapsules[48];

  varying vec2 vChart;
  varying vec3 vRest;
  varying vec4 vTailor;
  varying vec4 vStrain;
  varying vec2 vContact;
  varying float vClothCapAO;
  varying vec3 vClothBentN;
`

const CLOTH_V2_VERTEX_MAIN = /* glsl */`
  #include <begin_vertex>
  vChart = aChart;
  vRest = aRest;
  vTailor = aTailor;
  vStrain = aStrain;
  vContact = aContact;

  // Evaluate 24-capsule soft occlusion on cloth from pelvis + legs + glutes (9 key capsules)
  float cVis = 1.0;
  vec3 cBent = objectNormal;
  v2AccumCapsule(position, objectNormal, 0, cVis, cBent);
  v2AccumCapsule(position, objectNormal, 11, cVis, cBent);
  v2AccumCapsule(position, objectNormal, 12, cVis, cBent);
  v2AccumCapsule(position, objectNormal, 13, cVis, cBent);
  v2AccumCapsule(position, objectNormal, 14, cVis, cBent);
  v2AccumCapsule(position, objectNormal, 15, cVis, cBent);
  v2AccumCapsule(position, objectNormal, 16, cVis, cBent);
  v2AccumCapsule(position, objectNormal, 19, cVis, cBent);
  v2AccumCapsule(position, objectNormal, 20, cVis, cBent);
  vClothCapAO = clamp(cVis, 0.22, 1.0);
  vClothBentN = normalize(normalMatrix * normalize(cBent + objectNormal * 0.12));
`

// Declared BEFORE #include <common>
const CLOTH_V2_FRAGMENT_DECLS = /* glsl */`
  varying vec2 vChart;
  varying vec3 vRest;
  varying vec4 vTailor;
  varying vec4 vStrain;
  varying vec2 vContact;
  varying float vClothCapAO;
  varying vec3 vClothBentN;

  #ifndef TRAMPED_HALL
    uniform float competition;
  #endif
  uniform sampler2D textile;
  uniform float uOpticalTier;
  uniform float uHeatmapMode;
  uniform float uApplyShoulder;
  uniform float uGarmentType; // 0 = trousers, 1 = singlet, 2 = leotard
  uniform vec3  uBaseColor;

  float v2ClothShadow = 1.0;
`

const CLOTH_V2_SHADOW_CAPTURE = /* glsl */`
  #ifdef USE_SHADOWMAP
    float v2CaptureClothShadow(sampler2D depths, vec2 size, float amount, float bias, float radius, vec4 p) {
      v2ClothShadow = windowShadow(depths, size, amount, bias, radius, p);
      return 1.0;
    }
    #undef getShadow
    #define getShadow v2CaptureClothShadow
  #endif
`

// Injected right after #include <lights_physical_pars_fragment>
const CLOTH_V2_LIGHT_PARS = /* glsl */`
  struct V2ClothState {
    vec3  albedo;
    float at;
    float ab;
    float f0;
    float sheenW;
    float sheenR;
    vec3  sheenTint;
    float vCavity;
    float ambientVis;
    float lambdaMin;
    float lambdaMax;
    vec2  eComp;
    vec3  N_geom;
    vec3  N_shaded;
    vec3  N_bent;
    vec3  T_warp;
    vec3  B_weft;
    vec4  hallBanks;
    vec3  roomSH;
  };

  V2ClothState v2Cloth;

  void v2ClothDirect(
    const in IncidentLight source,
    const in vec3 geomPos,
    const in vec3 geomNormal,
    const in vec3 V,
    const in vec3 clearcoatN,
    const in PhysicalMaterial mat,
    inout ReflectedLight light
  ) {
    float shadowScalar = v2ClothShadow;
    v2ClothShadow = 1.0;

    vec3 L = source.direction;
    vec3 flux = source.color;
    float side = dot(L, viewMatrix[2].xyz);
    #ifdef TRAMPED_HALL
      vec2 gain = side > 0.0 ? v2Cloth.hallBanks.xz : v2Cloth.hallBanks.yw;
      vec3 up = viewMatrix[1].xyz;
      L = L * gain.x + up * ((gain.y - gain.x) * dot(L, up));
      float fLen = max(length(L), 1e-4);
      flux *= fLen;
      L /= fLen;
    #endif

    float front = smoothstep(-0.2, 0.7, side);
    float extent = mix(0.34 + 0.21 * front, 0.28, competition);

    vec3 Nc = v2Cloth.N_shaded;
    vec3 Tc = v2Cloth.T_warp;
    vec3 Bc = v2Cloth.B_weft;
    float nl = saturate(dot(Nc, L));
    float nv = saturate(dot(Nc, V));

    vec3 H = L + V;
    float h2 = dot(H, H);
    float size2 = extent * extent;
    vec3 halfDir = H * inversesqrt(max(h2, size2));
    float nh = saturate(dot(Nc, halfDir));
    float vh = saturate(0.5 * sqrt(h2 + 0.5 * size2));
    float th = dot(Tc, halfDir), bh = dot(Bc, halfDir);
    float tl = dot(Tc, L), bl = dot(Bc, L);
    float tv = dot(Tc, V), bv = dot(Bc, V);

    vec3 dNx = dFdx(v2Cloth.N_geom), dNy = dFdy(v2Cloth.N_geom);
    float normVar = (dot(dNx, dNx) + dot(dNy, dNy)) / 12.0;
    float srcVar = 0.35 * size2 / (h2 + size2);
    float at = sqrt(min(1.0, v2Cloth.at * v2Cloth.at + normVar + srcVar));
    float ab = sqrt(min(1.0, v2Cloth.ab * v2Cloth.ab + normVar + srcVar));

    float D_a = v2D_GGX_Aniso(at, ab, nh, th, bh);
    float V_a = v2V_GGX_Aniso(at, ab, max(nl, 0.001), max(nv, 0.001), tl, bl, tv, bv);
    vec3 F = F_Schlick(vec3(v2Cloth.f0), max(0.28, 1.0 - 0.5 * (at + ab)), vh);
    vec3 spec = F * (nl * D_a * V_a);

    if (uOpticalTier > 0.5 && uGarmentType < 0.5) {
      float D_w = v2D_GGX_Aniso(ab, at, nh, bh, th);
      float V_w = v2V_GGX_Aniso(ab, at, max(nl, 0.001), max(nv, 0.001), bl, tl, bv, tv);
      spec = mix(spec, F * (nl * D_w * V_w), 0.16);
    }

    vec3 shCol = v2Cloth.sheenTint * v2Cloth.sheenW;
    float dSh = v2D_Charlie(v2Cloth.sheenR, nh);
    float vSh = v2V_Ashikhmin(nl, nv);
    vec3 sheen = shCol * (dSh * vSh * nl);
    float maxSh = max(shCol.r, max(shCol.g, shCol.b));
    float tDirect = 1.0 - maxSh * max(v2SheenAlbedo(nv, v2Cloth.sheenR), v2SheenAlbedo(nl, v2Cloth.sheenR));

    float horiz = smoothstep(-0.12, 0.08, dot(v2Cloth.N_geom, L));
    vec3 litFlux = flux * shadowScalar * horiz;
    light.directDiffuse += litFlux * (BRDF_Lambert(v2Cloth.albedo) * (1.0 - v2Cloth.f0) * nl * tDirect);
    light.directSpecular += litFlux * (spec * tDirect + sheen);
  }

  #undef RE_Direct
  #define RE_Direct(L,P,N,V,C,M,R) v2ClothDirect(L,P,N,V,C,M,R)
`

const CLOTH_V2_WEAVE_HELPERS = /* glsl */`
  // Self-contained anti-aliased quartic thread/yarn/nap filters for separated cloth shells
  // (mirrors web/cast/weave.js without referencing body-only vLeg/vCut varyings).
  float v2ClothLine(float d, float radius) {
    vec2 span = vec2(dFdx(d), dFdy(d));
    float inv = inversesqrt(radius * radius + (7.0 / 12.0) * dot(span, span));
    float t = d * inv;
    float q = max(0.0, 1.0 - t * t);
    return radius * inv * q * q;
  }

  float v2ClothYarn(float phase) {
    float span = fwidth(phase);
    if (span >= 3.0) return 0.0;
    return (1.0 - smoothstep(1.2, 3.0, span)) * cos(phase);
  }

  vec4 v2ClothCells(float n) {
    vec4 v = fract(n + vec4(0.0, 0.1031, 0.11369, 0.21679));
    return fract(87.31 * v * (v + 1.0));
  }

  float v2ClothNap(vec3 p) {
    vec3 span = fwidth(p);
    float visible = 1.0 - smoothstep(0.43, 1.23, max(span.x, max(span.y, span.z)));
    if (visible <= 0.0) return 0.0;
    float n = dot(floor(p), vec3(0.1031, 0.11369, 0.13787));
    vec3 t = fract(p);
    t = t * t * (3.0 - 2.0 * t);
    vec4 h = mix(v2ClothCells(n), v2ClothCells(n + 0.13787), t.z);
    vec2 row = mix(h.xz, h.yw, t.x);
    return visible * (2.0 * mix(row.x, row.y, t.y) - 1.0);
  }
`

const CLOTH_V2_SURFACE_CHUNK = /* glsl */`
  vec2 dUx = dFdx(vChart), dUy = dFdy(vChart);
  vec3 dpWx = dFdx(-vViewPosition), dpWy = dFdy(-vViewPosition);
  float detJU = dUx.x * dUy.y - dUy.x * dUx.y;
  float frob2 = dot(dUx, dUx) + dot(dUy, dUy) + 1e-12;
  float validFrame = smoothstep(1e-10, 1e-8, abs(detJU)) * smoothstep(0.015, 0.10, abs(detJU) / frob2);
  float invDet = 1.0 / (abs(detJU) > 1e-11 ? detJU : 1e-11);
  vec3 fU_raw = (dpWx * dUy.y - dpWy * dUx.y) * invDet;
  vec3 fV_raw = (-dpWx * dUy.x + dpWy * dUx.x) * invDet;

  vec3 N_geom = nonPerturbedNormal;
  if (!gl_FrontFacing) N_geom = -N_geom;
  vec3 fU = fU_raw - N_geom * dot(N_geom, fU_raw);
  vec3 fV = fV_raw - N_geom * dot(N_geom, fV_raw);
  float chartFootprint = sqrt(max(dot(dUx, dUx), dot(dUy, dUy)));

  // Tailoring features from aTailor = (cutSDF_m, panelId, seamDist_m, pintuckMask)
  float dEdgeMM = 1000.0 * max(vTailor.x, 0.0);
  float seamMM = 1000.0 * max(vTailor.z, 0.0);
  float pintuck = saturate(vTailor.w);

  float downM = -vRest.y;
  float ankleZone = smoothstep(0.55, 0.74, downM);
  float waistZone = 1.0 - smoothstep(0.02, 0.18, downM);
  float bandWidth = mix(36.0, 18.0, ankleZone);
  float edgeFromBand = dEdgeMM - bandWidth;
  float aaBand = max(1.6, 0.56 * fwidth(edgeFromBand));
  float inBand = (1.0 - smoothstep(-aaBand, aaBand, edgeFromBand)) * max(waistZone, ankleZone);

  // Elastic waistband 3 horizontal topstitch channels + hoop-stretch-modulated micro-gathers!
  float channel = v2ClothLine(dEdgeMM - 4.6, 0.84) + v2ClothLine(dEdgeMM - 0.52 * bandWidth, 0.76)
    + v2ClothLine(edgeFromBand + 3.8, 0.79);
  float bandTurn = v2ClothLine(edgeFromBand, 1.65);
  float bandLip = v2ClothLine(edgeFromBand + 1.8, 1.25);
  float hoopStretch = sqrt(max(vStrain.z, 0.15));
  float gatherMod = 1.0 - smoothstep(0.98, 1.14, hoopStretch);
  float gatherWave = inBand * (0.45 + 0.55 * gatherMod) * v2ClothYarn(vChart.y * mix(420.0, 260.0, ankleZone) + 0.03 * dEdgeMM);

  // Stitched front/back pintuck crease + physical bending barrier
  float pintuckRidge = smoothstep(0.0, 18.0, edgeFromBand) * pintuck;
  float seamJoin = (1.0 - inBand) * v2ClothLine(seamMM, 1.40);
  float seamWelt = (1.0 - inBand) * v2ClothLine(seamMM - 2.05, 2.00);
  float seamStitch = (1.0 - inBand) * v2ClothLine(seamMM - 3.1, 0.65) * (0.78 + 0.22 * v2ClothYarn(2180.0 * vChart.x));

  float pintuckBarrier = 1.0 - 0.82 * pintuckRidge;
  float seamBarrier = 1.0 - 0.68 * exp(-pow(seamMM / 4.5, 2.0));
  float bandBarrier = 1.0 - 0.75 * inBand;
  float barrierDamp = pintuckBarrier * seamBarrier * bandBarrier;

  float aboveCuff = ankleZone * smoothstep(16.0, 26.0, dEdgeMM) * (1.0 - smoothstep(85.0, 130.0, dEdgeMM));
  float lamBase = mix(0.034, 0.018, max(aboveCuff, 0.6 * smoothstep(0.36, 0.52, downM) * (1.0 - smoothstep(0.54, 0.66, downM))));
  float ampCap = mix(0.0042, 0.0024, step(0.5, uGarmentType));
  float lamPre = mix(1.00, 1.05, step(0.5, uGarmentType));
  float nuPois = mix(0.25, 0.36, step(0.5, uGarmentType));
  float gammaA = mix(0.22, 0.28, step(0.5, uGarmentType));

  // 4-Octave Material-Anchored Cellular Phasor Wrinkles driven by solver aStrain & aContact!
  V2WrinkleOut wrk = v2EvalStrainWrinkles(
    vChart, vStrain, vec2(1.0, 0.0),
    lamPre, nuPois, 0.014, lamBase, 4.0, ampCap, gammaA,
    vContact.x, vContact.y, barrierDamp, chartFootprint
  );

  // High-passed textile.webp micro-yarn ONLY (zero static standing-fold ghosts!)
  vec2 texUV = vec2((fract(vChart.y * 2.2) * 0.94 + 0.03 + 6.0) / 8.0, clamp(fract(vChart.x * 1.15), 0.02, 0.98));
  vec3 rawTex = (texture2D(textile, texUV).rgb * 255.0 - 128.0) / 127.0;
  float hpThread = dot(rawTex, vec3(1.0, -1.44, 0.44)) * 0.4964;
  float hpRidge = rawTex.b - rawTex.g - 1.149 * hpThread;

  float grain = v2ClothNap(vRest * 1000.0 * vec3(0.36, 0.19, 0.39));
  float pick = v2ClothYarn(2770.0 * vChart.x + 610.0 * vChart.y);

  float shadeTailor = 1.0 + 0.032 * grain + 0.013 * pick + 0.028 * gatherWave + 0.050 * pintuckRidge
    - 0.115 * seamJoin - 0.080 * seamStitch - 0.082 * channel * inBand - 0.115 * bandTurn * inBand
    - 0.018 * inBand + 0.24 * hpThread;
  vec3 albedo = uBaseColor * max(0.55, shadeTailor);

  // Push-forward wrinkle gradient via exact Moore-Penrose F C^-1 grad(h)
  float Cuu = clamp(vStrain.x, 0.15, 2.5);
  float Cvv = clamp(vStrain.z, 0.15, 2.5);
  float maxSh = 0.95 * sqrt(Cuu * Cvv);
  float Cuv = clamp(vStrain.y, -maxSh, maxSh);
  float detC = max(Cuu * Cvv - Cuv * Cuv, 0.04);
  vec3 gradS = (fU * (Cvv * wrk.gradUV.x - Cuv * wrk.gradUV.y)
              + fV * (-Cuv * wrk.gradUV.x + Cuu * wrk.gradUV.y)) / detC;
  float g2 = dot(gradS, gradS);
  vec3 N_wrinkle = normalize(N_geom - gradS * inversesqrt(1.0 + 4.0 * g2));

  float tailorBump = 0.001 * (
    0.026 * grain + 0.011 * pick + 0.055 * gatherWave + 0.26 * pintuckRidge
    + 0.21 * seamWelt - 0.13 * seamJoin - 0.055 * seamStitch
    + inBand * (-0.084 * channel + 0.175 * bandLip - 0.152 * bandTurn)
    + 0.09 * hpThread
  );
  vec3 N_shaded = emboss(-vViewPosition, N_wrinkle, tailorBump);

  // Orthonormal live warp/weft yarn frame aligned to deformed fU
  vec3 fU_proj = fU - N_shaded * dot(N_shaded, fU);
  float fU2 = dot(fU_proj, fU_proj);
  vec3 upV = vec3(viewMatrix[1].xyz);
  vec3 fbT = upV - N_shaded * dot(N_shaded, upV);
  fbT = normalize(dot(fbT, fbT) > 1e-4 ? fbT : cross(N_shaded, vec3(1.0, 0.0, 0.0)));
  vec3 T_warp = (fU2 > 1e-6 && validFrame > 0.1) ? (fU_proj * inversesqrt(fU2)) : fbT;
  vec3 B_weft = normalize(cross(N_shaded, T_warp));

  float atBase = mix(0.145, 0.30, inBand) + 0.025 * grain + 0.04 * hpRidge;
  float abBase = mix(0.335, 0.42, inBand) + 0.025 * grain + 0.04 * hpRidge;
  if (uGarmentType > 0.5) {
    atBase = mix(0.27, 0.20, step(1.5, uGarmentType));
    abBase = mix(0.42, 0.34, step(1.5, uGarmentType));
  }

  float clearAO = mix(0.84, 1.0, smoothstep(0.0, 0.015, vContact.x));
  float ambientVis = clamp(vClothCapAO * wrk.vCavity * clearAO, 0.18, 1.0);

  v2Cloth.albedo = albedo;
  v2Cloth.at = clamp(atBase, 0.10, 0.65);
  v2Cloth.ab = clamp(abBase, 0.18, 0.78);
  v2Cloth.f0 = mix(0.046, 0.042, step(0.5, uGarmentType));
  v2Cloth.sheenW = mix(0.115, 0.14, step(1.5, uGarmentType)) * (1.0 - 0.35 * inBand);
  v2Cloth.sheenR = mix(0.52, 0.62, step(0.5, uGarmentType));
  v2Cloth.sheenTint = vec3(0.95, 0.96, 1.0);
  v2Cloth.vCavity = wrk.vCavity;
  v2Cloth.ambientVis = ambientVis;
  v2Cloth.lambdaMin = wrk.lambdaMin;
  v2Cloth.lambdaMax = wrk.lambdaMax;
  v2Cloth.eComp = wrk.eComp;
  v2Cloth.N_geom = N_geom;
  v2Cloth.N_shaded = N_shaded;
  v2Cloth.N_bent = normalize(gl_FrontFacing ? vClothBentN : -vClothBentN);
  v2Cloth.T_warp = T_warp;
  v2Cloth.B_weft = B_weft;

  diffuseColor.rgb = albedo;
  roughnessFactor = clamp(0.5 * (v2Cloth.at + v2Cloth.ab), 0.18, 0.88);
  normal = N_shaded;
`

const CLOTH_V2_PREPARE_LIGHTS = /* glsl */`
  vec3 cBentWorld = inverseTransformDirection(v2Cloth.N_bent, viewMatrix);
  #ifdef TRAMPED_HALL
    vec2 cPlace = cameraPosition.xy - (vViewPosition * mat3(viewMatrix)).xy;
    v2Cloth.roomSH = roomBounce(cBentWorld, cPlace, v2Cloth.hallBanks);
  #else
    v2Cloth.roomSH = v2StudioBounce(cBentWorld, v2Cloth.hallBanks);
  #endif
  #include <lights_fragment_begin>
`

const CLOTH_V2_INDIRECT_LIGHTS = /* glsl */`
  #include <lights_fragment_end>
  {
    vec3 V = geometryViewDir;
    vec3 Nc = v2Cloth.N_shaded;
    float nv = saturate(dot(Nc, V));
    vec3 room = v2Cloth.roomSH;

    float anisoDiff = clamp((v2Cloth.ab - v2Cloth.at) / max(v2Cloth.ab + v2Cloth.at, 0.05), -0.6, 0.6);
    vec3 anisoB = normalize(mix(Nc, cross(cross(v2Cloth.T_warp, V), v2Cloth.T_warp) + Nc * 0.1, 0.35 * abs(anisoDiff)));
    vec3 rView = reflect(-V, anisoB);
    float horizon = saturate(1.0 + dot(rView, v2Cloth.N_geom));
    vec3 rWorld = inverseTransformDirection(rView, viewMatrix);

    #ifdef TRAMPED_HALL
      vec3 lobe0Env = hallLight(rWorld, 0.0);
      vec3 lobe1Env = hallLight(rWorld, 1.0);
    #else
      vec3 lobe0Env = v2StudioProbe(rWorld, 0.0);
      vec3 lobe1Env = v2StudioProbe(rWorld, 1.0);
    #endif

    float rEff = clamp(0.5 * (v2Cloth.at + v2Cloth.ab), 0.14, 0.85);
    vec3 specEnv = mix(lobe0Env, mix(lobe1Env, room, smoothstep(0.42, 0.88, rEff)), smoothstep(0.14, 0.38, rEff));
    vec3 brdfC = EnvironmentBRDF(Nc, V, vec3(v2Cloth.f0), max(0.28, 1.0 - rEff), rEff);

    vec3 shCol = v2Cloth.sheenTint * v2Cloth.sheenW;
    float eSh = v2SheenAlbedo(nv, v2Cloth.sheenR);
    float tIBL = 1.0 - max(shCol.r, max(shCol.g, shCol.b)) * eSh;
    vec3 sheenIBL = shCol * eSh * lobe1Env;

    vec3 mbAO = v2MultiBounceAO(v2Cloth.ambientVis, v2Cloth.albedo);
    float specAO = v2SpecOcclusion(nv, v2Cloth.ambientVis, rEff);

    vec3 hallDiff = mix(reflectedLight.indirectDiffuse, v2Cloth.albedo * room, 0.72);
    reflectedLight.indirectDiffuse = hallDiff * mbAO * (1.0 - brdfC) * tIBL;
    reflectedLight.indirectSpecular = (specEnv * brdfC * specAO * tIBL + sheenIBL * v2Cloth.ambientVis) * (horizon * horizon);
  }
`

const CLOTH_V2_OUTPUT_CHUNK = /* glsl */`
  if (uHeatmapMode > 0.5) {
    outgoingLight = v2EvalHeatmap(
      uHeatmapMode,
      v2Cloth.lambdaMin, v2Cloth.lambdaMax, v2Cloth.eComp, vChart,
      vStrain.w, v2Cloth.vCavity,
      vContact.x, vContact.y,
      vClothCapAO, saturate((1.0 - v2Cloth.lambdaMin) * 5.0), 0.0,
      0.0, 0.0
    );
  } else if (uApplyShoulder > 0.5) {
    outgoingLight = recordedColour(max(outgoingLight, vec3(0.0)));
  }
  #include <opaque_fragment>
`

/**
 * Creates the Realism v2 separated physical cloth material (Theory B & C trousers/shells).
 * Consumes aChart, aRest, aTailor, aStrain(Cuu, Cuv, Cvv, kappa_comp), and aContact(d_clear, p_contact).
 */
export function createClothMaterialV2(sharedEnv = {}, options = {}) {
  const {
    tier = 'parity',
    garment = 'trousers',
    capsulesUniform = null,
    heatmapMode = 'none',
    color = null,
  } = options

  const env = resolveEnvUniforms(sharedEnv)
  const garmentType = garment === 'singlet' ? 1.0 : garment === 'leotard' ? 2.0 : 0.0
  const baseColor = color
    ? new T.Color(color)
    : garment === 'singlet'
      ? new T.Color(0.015, 0.025, 0.07)
      : garment === 'leotard'
        ? new T.Color(0.025, 0.04, 0.12)
        : new T.Color(0.717, 0.731, 0.759)

  const uAnatCapsules = capsulesUniform ?? sharedEnv?.capsulesUniform ?? {
    value: new Float32Array(48 * 4),
  }

  const uniforms = {
    ...env.uniforms,
    uAnatCapsules,
    uOpticalTier: { value: tier === 'hero' ? 1.0 : 0.0 },
    uHeatmapMode: { value: resolveHeatmapId(heatmapMode) },
    uApplyShoulder: { value: env.applyShoulder ? 1.0 : 0.0 },
    uGarmentType: { value: garmentType },
    uBaseColor: { value: baseColor },
  }

  const material = new T.MeshStandardMaterial({
    roughness: 0.45,
    metalness: 0.0,
    side: T.DoubleSide,
  })
  material.name = `Realism v2 Cloth (${garment})`
  material.userData.v2Uniforms = uniforms

  const cacheKey = `v2-cloth-${garment}-${env.useHall ? 'hall' : 'studio'}`
  material.customProgramCacheKey = () => cacheKey

  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms)
    const defines = env.useHall ? '#define TRAMPED_HALL\n' : ''

    shader.vertexShader =
      defines +
      CLOTH_V2_VERTEX_PARS +
      GLSL_CAPSULE_EVAL +
      shader.vertexShader.replace('#include <begin_vertex>', CLOTH_V2_VERTEX_MAIN)

    shader.fragmentShader =
      defines +
      (env.useHall ? probeShader + irradiance : '') +
      response +
      CLOTH_V2_FRAGMENT_DECLS +
      shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\n' +
            reliefNormals +
            CLOTH_V2_WEAVE_HELPERS +
            GLSL_HEATMAP_HELPERS +
            GLSL_BRDF_CORE +
            GLSL_PHASOR_WRINKLE
        )
        .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + CLOTH_V2_LIGHT_PARS)
        .replace('#include <shadowmap_pars_fragment>', windowShadow + CLOTH_V2_SHADOW_CAPTURE)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + CLOTH_V2_SURFACE_CHUNK)
        .replace('#include <lights_fragment_begin>', CLOTH_V2_PREPARE_LIGHTS)
        .replace('#include <lights_fragment_end>', CLOTH_V2_INDIRECT_LIGHTS)
        .replace('#include <opaque_fragment>', CLOTH_V2_OUTPUT_CHUNK)
  }

  function setOpticalMode(mode) {
    uniforms.uOpticalTier.value = mode === 'hero' ? 1.0 : 0.0
  }

  function setHeatmap(mode) {
    uniforms.uHeatmapMode.value = resolveHeatmapId(mode)
  }

  function dispose() {
    material.dispose()
  }

  return {
    material,
    uniforms,
    setOpticalMode,
    setHeatmap,
    dispose,
  }
}

// ---------------------------------------------------------------------------
// 3. upgradeHairV2 (Marschner R + TT + TRT + Root AO + 200 Hz Modal Dynamics)
// ---------------------------------------------------------------------------

const HAIR_V2_VERTEX_PARS = /* glsl */`
  uniform vec4 uHairShift;       // xyz = head-local modal displacement (m), w = bun twist (rad)
  uniform float uHairModalGain;
  varying float vHairRootAO;
`

const HAIR_V2_VERTEX_DISPLACE = /* glsl */`
  #include <begin_vertex>
  {
    #ifdef GROOM_SWEPT
      vec3 bunCenter = vec3(-0.095, 0.215, 0.0);
      vec3 relBun = transformed - bunCenter;
      float bunDist = length(relBun);
      float bunMask = smoothstep(0.025, 0.085, -transformed.x) * smoothstep(0.14, 0.22, transformed.y);
      float env = clamp(bunMask * smoothstep(0.015, 0.075, bunDist), 0.0, 1.0);
      float env2 = env * env;
      float tw = uHairShift.w * env2 * uHairModalGain;
      float ct = cos(tw), st = sin(tw);
      vec2 rotYZ = mat2(ct, -st, st, ct) * relBun.yz;
      transformed.yz = bunCenter.yz + rotYZ;
      transformed += uHairShift.xyz * (env2 * uHairModalGain);
      vHairRootAO = clamp(0.74 + 0.26 * smoothstep(0.01, 0.055, bunDist), 0.65, 1.0);
    #else
      float lift = smoothstep(0.11, 0.23, transformed.y);
      float forelock = smoothstep(0.04, 0.095, transformed.x) * smoothstep(0.14, 0.20, transformed.y);
      float env = clamp(0.55 * lift + 0.45 * forelock, 0.0, 1.0) * smoothstep(0.05, 0.75, lockDirection.w);
      float env2 = env * env;
      float phase = sin(transformed.z * 38.0 + transformed.x * 24.0);
      transformed += uHairShift.xyz * (env2 * (0.75 + 0.25 * phase) * uHairModalGain);
      vHairRootAO = clamp(0.72 + 0.28 * smoothstep(0.08, 0.21, transformed.y), 0.65, 1.0);
    #endif
  }
`

const HAIR_V2_FRAGMENT_PARS = /* glsl */`
  uniform float uOpticalTier;
  uniform float uApplyShoulder;
  varying float vHairRootAO;
`

const HAIR_V2_MARSCHNER = /* glsl */`
  void v2LightLock(
    const in IncidentLight lamp,
    const in vec3 position,
    const in vec3 N,
    const in vec3 V,
    const in vec3 coat,
    const in PhysicalMaterial mat,
    inout ReflectedLight light
  ) {
    if (vLock.w < 0.01) {
      RE_Direct_Physical(lamp, position, N, V, coat, mat, light);
      return;
    }

    vec3 L = lamp.direction;
    vec3 flux = lamp.color;
    #ifdef TRAMPED_HALL
      vec2 gain = dot(L, viewMatrix[2].xyz) > 0.0 ? hairBanks.xz : hairBanks.yw;
      vec3 up = viewMatrix[1].xyz;
      L = L * gain.x + up * ((gain.y - gain.x) * dot(L, up));
      float power = max(0.01, length(L));
      flux *= power;
      L /= power;
    #endif

    vec3 T = strandAxis;
    float sinTi = clamp(dot(L, T), -0.995, 0.995);
    float sinTo = clamp(dot(V, T), -0.995, 0.995);
    float cosTi = sqrt(max(1e-4, 1.0 - sinTi * sinTi));

    float thetaI = asin(sinTi);
    float thetaO = asin(sinTo);
    float thetaH = 0.5 * (thetaI + thetaO);

    vec3 Lp = L - T * sinTi;
    vec3 Vp = V - T * sinTo;
    float lp2 = dot(Lp, Lp), vp2 = dot(Vp, Vp);
    float cosPhi = (lp2 > 1e-5 && vp2 > 1e-5) ? clamp(dot(Lp, Vp) * inversesqrt(lp2 * vp2), -1.0, 1.0) : 1.0;

    // Cuticle tilt alpha_c ~ 2.6 deg (0.045 rad): R shifted -2a, TT +a, TRT +4a
    float alphaC = 0.045 + 0.018 * fibre.y;
    float wScale = mix(1.45, 0.95, lockDetail);
    float betaR = 0.115 * wScale;
    float betaTT = 0.195 * wScale;
    float betaTRT = 0.275 * wScale;

    float mR = exp(-pow((thetaH + 2.0 * alphaC) / betaR, 2.0)) / (betaR * 2.5066);
    float mTT = exp(-pow((thetaH - alphaC) / betaTT, 2.0)) / (betaTT * 2.5066);
    float mTRT = exp(-pow((thetaH - 4.0 * alphaC) / betaTRT, 2.0)) / (betaTRT * 2.5066);

    float nR = 0.25 * (1.0 + 0.85 * saturate(cosPhi));
    float nTT = pow(saturate(-cosPhi), 3.0) * 1.45;
    float cosCaustic = cos(acos(clamp(cosPhi, -1.0, 1.0)) - 0.58);
    float nTRT = 0.28 + 0.72 * pow(saturate(cosCaustic), 4.0);

    float vh = saturate(sqrt(0.5 + 0.5 * dot(L, V)));
    float F = 0.0465 + (1.0 - 0.0465) * pow(1.0 - vh, 5.0);
    vec3 baseCol = clamp(mat.diffuseColor, vec3(0.015), vec3(0.95));
    vec3 Tchord = pow(baseCol, vec3(0.62, 0.72, 0.85));

    float tau0 = mix(0.42, 0.08, saturate(vLock.w));
    float selfVis = exp(-tau0 / max(0.35, abs(dot(N, L))));
    float macroFront = smoothstep(-0.18, 0.35, dot(N, L));
    float macroBack = smoothstep(0.15, -0.35, dot(N, L)) * pow(1.0 - saturate(dot(N, V)), 1.6);

    vec3 specR = vec3(1.0, 0.985, 0.96) * (0.22 * F * mR * nR) * macroFront;
    vec3 specTRT = (Tchord * Tchord) * (0.34 * (1.0 - F) * (1.0 - F) * F * mTRT * nTRT) * macroFront;
    vec3 specTT = Tchord * (0.26 * (1.0 - F) * (1.0 - F) * mTT * nTT) * (0.35 * macroFront + 0.95 * macroBack);

    float wrap = saturate(0.16 + 0.84 * dot(N, L));
    vec3 multiDiff = flux * selfVis * wrap * (0.62 + 0.38 * cosTi) * BRDF_Lambert(mat.diffuseColor);

    float specScale = lockVisibility * selfVis * cosTi * (0.72 + 0.28 * lockDetail) * mix(0.92, 1.08, uOpticalTier);
    light.directDiffuse += multiDiff * vHairRootAO;
    light.directSpecular += flux * specScale * (specR + specTRT + specTT) * (0.65 + 0.35 * vHairRootAO);
  }

  #undef RE_Direct
  #define RE_Direct v2LightLock
`

const HAIR_V2_INDIRECT_FIX = /* glsl */`
  {
    vec3 V = geometryViewDir;
    vec3 ray = reflect(-V, normal);
    vec3 rayWorld = inverseTransformDirection(ray, viewMatrix);
    float broad = 1.0 - 0.72 * pow2(dot(strandAxis, V));
    #ifdef TRAMPED_HALL
      reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, material.diffuseColor * hairRoom, 0.72) * vHairRootAO;
      vec3 field = mix(hallLight(rayWorld, 0.0), hallLight(rayWorld, 1.0), 0.65);
      reflectedLight.indirectSpecular += 0.011 * lockVisibility * broad * field * vHairRootAO;
    #else
      vec4 dummyB;
      vec3 sRoom = v2StudioBounce(inverseTransformDirection(normal, viewMatrix), dummyB);
      reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, material.diffuseColor * sRoom, 0.55) * vHairRootAO;
      vec3 field = v2StudioProbe(rayWorld, 0.65);
      reflectedLight.indirectSpecular += 0.010 * lockVisibility * broad * field * vHairRootAO;
    #endif
  }
`

const HAIR_V2_OUTPUT = /* glsl */`
  if (uApplyShoulder > 0.5) {
    outgoingLight = recordedColour(max(outgoingLight, vec3(0.0)));
  }
  #include <opaque_fragment>
`

/**
 * Upgrades shipped web/film/groom.js hair meshes on a rig with Marschner R + TT + TRT
 * dual-specular scattering, scalp-root AO, and 200 Hz head-local modal bun/curl dynamics.
 */
export function upgradeHairV2(rig, sharedEnv = {}, options = {}) {
  const { tier = 'parity', scalp = null, modalGain = 1.0 } = options
  const env = resolveEnvUniforms(sharedEnv)

  const neck = rig.joints.neck
  let hairRoot = neck.getObjectByName('Film groom')
  if (!hairRoot) {
    hairRoot = dressHair(rig, scalp)
  }

  const uHairShift = { value: new T.Vector4(0, 0, 0, 0) }
  const uHairModalGain = { value: modalGain }
  const uOpticalTier = { value: tier === 'hero' ? 1.0 : 0.0 }
  const uApplyShoulder = { value: env.applyShoulder ? 1.0 : 0.0 }

  const sharedHairUniforms = {
    ...env.uniforms,
    uHairShift,
    uHairModalGain,
    uOpticalTier,
    uApplyShoulder,
  }

  const patchedMaterials = []
  hairRoot.traverse(obj => {
    if (!obj.isMesh || !obj.material?.isMeshStandardMaterial) return
    const mat = obj.material
    if (mat.userData.v2HairPatched) return
    mat.userData.v2HairPatched = true
    mat.userData.v2Uniforms = sharedHairUniforms
    patchedMaterials.push(mat)

    const origCompile = mat.onBeforeCompile
    const origKey = mat.customProgramCacheKey ? mat.customProgramCacheKey() : 'groom'
    mat.customProgramCacheKey = () => `${origKey}-v2-marschner-${env.useHall ? 'hall' : 'studio'}`

    mat.onBeforeCompile = function (shader, renderer) {
      origCompile.call(this, shader, renderer)
      Object.assign(shader.uniforms, sharedHairUniforms)

      const defines = env.useHall ? '#define TRAMPED_HALL\n' : ''
      shader.vertexShader =
        defines +
        HAIR_V2_VERTEX_PARS +
        shader.vertexShader.replace('#include <begin_vertex>', HAIR_V2_VERTEX_DISPLACE)

      let frag =
        defines +
        (env.useHall ? probeShader + irradiance : '') +
        response +
        HAIR_V2_FRAGMENT_PARS +
        shader.fragmentShader

      if (!env.useHall) {
        frag = frag.replace('#include <common>', '#include <common>\n' + GLSL_BRDF_CORE)
      }
      frag = frag.replace('#define RE_Direct lightLock', HAIR_V2_MARSCHNER)
      // Replace groom.js's old indirect block cleanly (strip old TRAMPED_HALL bounce if present)
      const oldGroomBounce = /#ifdef TRAMPED_HALL\s*reflectedLight\.indirectDiffuse=mix\(reflectedLight\.indirectDiffuse,material\.diffuseColor\*hairRoom,\.69\);[\s\S]*?#endif/
      if (oldGroomBounce.test(frag)) {
        frag = frag.replace(oldGroomBounce, HAIR_V2_INDIRECT_FIX)
      } else {
        frag = frag.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + HAIR_V2_INDIRECT_FIX)
      }
      frag = frag.replace('#include <opaque_fragment>', HAIR_V2_OUTPUT)
      shader.fragmentShader = frag
    }
    mat.needsUpdate = true
  })

  // 200 Hz Implicit Modal Spring-Damper (head-local bun/curl bounce & twist)
  const omega = rig.female ? 2.0 * Math.PI * 16.0 : 2.0 * Math.PI * 19.5
  const zeta = 0.82
  const kStiff = omega * omega
  const cDamp = 2.0 * zeta * omega
  const maxDisp = rig.female ? 0.0038 : 0.0028
  const maxTwist = rig.female ? 0.085 : 0.035

  const qPrev = new Float32Array(4)
  const qCurr = new Float32Array(4)
  const vCurr = new Float32Array(4)
  const filtAcc = new Float32Array(4)

  function reset() {
    qPrev.fill(0)
    qCurr.fill(0)
    vCurr.fill(0)
    filtAcc.fill(0)
    uHairShift.value.set(0, 0, 0, 0)
  }

  function step200Hz(snapshot, dt = 0.005) {
    if (!snapshot || snapshot.seek || snapshot.launchImpulse) {
      reset()
      return
    }
    qPrev.set(qCurr)

    const gLoad = Math.min(Math.max(snapshot.contactG ?? 0, 0), 30.0)
    const av = snapshot.angVel ?? [0, 0, 0]
    const wx = Math.max(-25, Math.min(25, av[0] ?? 0))
    const wy = Math.max(-25, Math.min(25, av[1] ?? 0))
    const wz = Math.max(-25, Math.min(25, av[2] ?? 0))

    const lever = 0.08
    const axRaw = 0.25 * (wz * wz + wy * wy) * lever * (rig.female ? -1.0 : 0.5)
    const ayRaw = -0.32 * gLoad * 9.81 - 0.15 * wx * wx * lever
    const azRaw = 0.22 * (wy * wz) * lever
    const twistRaw = -0.35 * wy

    const alphaF = 1.0 - Math.exp(-dt / 0.015)
    filtAcc[0] += alphaF * (axRaw - filtAcc[0])
    filtAcc[1] += alphaF * (ayRaw - filtAcc[1])
    filtAcc[2] += alphaF * (azRaw - filtAcc[2])
    filtAcc[3] += alphaF * (twistRaw - filtAcc[3])

    const invDenom = 1.0 / (1.0 + cDamp * dt + kStiff * dt * dt)
    for (let i = 0; i < 4; i++) {
      const lim = i === 3 ? maxTwist : maxDisp
      const vNext = (vCurr[i] + dt * (filtAcc[i] - kStiff * qCurr[i])) * invDenom
      let qNext = qCurr[i] + dt * vNext
      if (qNext > lim) {
        qNext = lim
        vCurr[i] = Math.min(0, vNext)
      } else if (qNext < -lim) {
        qNext = -lim
        vCurr[i] = Math.max(0, vNext)
      } else {
        vCurr[i] = vNext
      }
      qCurr[i] = qNext
    }
  }

  function syncToUniforms(alpha = 1.0) {
    const a = Math.max(0, Math.min(1, alpha))
    uHairShift.value.set(
      qPrev[0] + (qCurr[0] - qPrev[0]) * a,
      qPrev[1] + (qCurr[1] - qPrev[1]) * a,
      qPrev[2] + (qCurr[2] - qPrev[2]) * a,
      qPrev[3] + (qCurr[3] - qPrev[3]) * a
    )
  }

  function setOpticalMode(mode) {
    uOpticalTier.value = mode === 'hero' ? 1.0 : 0.0
  }

  function dispose() {
    for (const mat of patchedMaterials) {
      mat.dispose()
    }
  }

  return {
    root: hairRoot,
    uniforms: sharedHairUniforms,
    reset,
    step200Hz,
    syncToUniforms,
    setOpticalMode,
    dispose,
  }
}
