import * as THREE from 'three'
import {probeShader} from '../../../web/visuals/radiance.js'
import {irradiance} from '../../../web/film/irradiance.js'
import {response} from '../../../web/film/sensor.js'
import {shoulder} from '../../../web/visuals/appearance.js'
import {windowShadow} from '../../../web/visuals/window-shadow.js'

// Exact DQS skinning + live bind-space fitShoulders cap bridge matching
// web/cast/palette.js & web/cast/shoulder.js verbatim (47 bones x 2 vec4s = 94 vec4s).
// Applied AFTER #include <morphtarget_vertex> so bind-space inverse-DQS cloth-sim
// shape keys (takeoff, tuck, pike) and continuous capWeights combine cleanly before DQS!
const GARMENT_DQS_VERT_PARS = /* glsl */ `
  attribute vec4 _cast_index;
  attribute vec4 _cast_weight;
  attribute vec4 _grip_ao;
  attribute float _cap_row;
  uniform vec4 castBones[94];
  uniform vec4 capWeights[2];
  uniform highp isampler2D uSingletCap;
  uniform float uHasSingletCap;
  uniform float uSingletCapScale;
  uniform vec4 uPoseWeights;
  varying vec2 vGarmentUv;
  varying vec2 vGripAO;
  varying float vRestSideZ;

  vec3 evalSingletCap(vec3 restPos) {
    if (uHasSingletCap < 0.5 || _cap_row < 0.5) return vec3(0.0);
    int idx = int(floor(_cap_row + 0.5)) - 1;
    ivec2 capUv = ivec2((idx & 7) * 8, idx >> 3);
    vec4 k = capWeights[restPos.z > 0.0 ? 0 : 1];
    int s0 = clamp(int(floor(k.x + 0.5)), 0, 4);
    vec3 d = k.y * vec3(texelFetch(uSingletCap, capUv + ivec2(s0, 0), 0).xyz)
           + k.z * vec3(texelFetch(uSingletCap, capUv + ivec2(s0 + 1, 0), 0).xyz);
    if (k.w > 0.0) d += k.w * vec3(texelFetch(uSingletCap, capUv + ivec2(6, 0), 0).xyz);
    return d * uSingletCapScale;
  }

  void garmentAccumDQ(out vec4 r, out vec4 d) {
    r = vec4(0.0);
    d = vec4(0.0);
    for (int i = 0; i < 4; i++) {
      int j = 2 * int(floor(_cast_index[i] + 0.5));
      float w = _cast_weight[i];
      r += w * castBones[j];
      d += w * castBones[j + 1];
    }
  }

  void poseGarmentNormal(inout vec3 n) {
    vec4 r, d;
    garmentAccumDQ(r, d);
    float k = 2.0 / max(dot(r, r), 1e-12);
    vec3 v = cross(r.xyz, n);
    n = normalize(n + k * (r.w * v + cross(r.xyz, v)));
  }

  void poseGarmentPosition(inout vec3 p) {
    vec4 r, d;
    garmentAccumDQ(r, d);
    float k = 2.0 / max(dot(r, r), 1e-12);
    vec3 u = cross(r.xyz, p) + d.xyz;
    p += k * (r.w * u + cross(r.xyz, u) - d.w * r.xyz);
  }
`

const GARMENT_DEPTH_VERT_PARS = /* glsl */ `
  attribute vec4 _cast_index;
  attribute vec4 _cast_weight;
  attribute float _cap_row;
  uniform vec4 castBones[94];
  uniform vec4 capWeights[2];
  uniform highp isampler2D uSingletCap;
  uniform float uHasSingletCap;
  uniform float uSingletCapScale;

  vec3 evalSingletCap(vec3 restPos) {
    if (uHasSingletCap < 0.5 || _cap_row < 0.5) return vec3(0.0);
    int idx = int(floor(_cap_row + 0.5)) - 1;
    ivec2 capUv = ivec2((idx & 7) * 8, idx >> 3);
    vec4 k = capWeights[restPos.z > 0.0 ? 0 : 1];
    int s0 = clamp(int(floor(k.x + 0.5)), 0, 4);
    vec3 d = k.y * vec3(texelFetch(uSingletCap, capUv + ivec2(s0, 0), 0).xyz)
           + k.z * vec3(texelFetch(uSingletCap, capUv + ivec2(s0 + 1, 0), 0).xyz);
    if (k.w > 0.0) d += k.w * vec3(texelFetch(uSingletCap, capUv + ivec2(6, 0), 0).xyz);
    return d * uSingletCapScale;
  }

  void poseGarmentPosition(inout vec3 p) {
    vec4 r = vec4(0.0), d = vec4(0.0);
    for (int i = 0; i < 4; i++) {
      int j = 2 * int(floor(_cast_index[i] + 0.5));
      float w = _cast_weight[i];
      r += w * castBones[j];
      d += w * castBones[j + 1];
    }
    float k = 2.0 / max(dot(r, r), 1e-12);
    vec3 u = cross(r.xyz, p) + d.xyz;
    p += k * (r.w * u + cross(r.xyz, u) - d.w * r.xyz);
  }
`

// Exact TRAMPED_HALL direct + room-bounce + anisotropic warp cloth lighting
// matching web/film/skin-light.js & Astra's MHR-v3 Art Bible (no double tonemapping!).
const GARMENT_HALL_DIRECT = /* glsl */ `
  #ifdef TRAMPED_HALL
  uniform sampler2D uGarmentAO;
  uniform vec4 uPoseWeights;
  uniform vec4 contactGripAO;
  uniform float uIsTrousers;
  varying vec2 vGarmentUv;
  varying vec2 vGripAO;
  varying float vRestSideZ;
  vec3 garmentWarpAxis;
  float garmentWarpStrength;
  float garmentAOVal;

  vec3 garmentWarpDirection(vec3 n, vec3 p, float coord) {
    vec3 x = cross(dFdy(p), n);
    vec3 z = cross(n, dFdx(p));
    vec3 d = x * dFdx(coord) + z * dFdy(coord);
    float h = dot(d, d);
    return h > 1.e-28 ? d * inversesqrt(h) : vec3(0.0, 1.0, 0.0);
  }

  float garmentFilteredRib(float phase) {
    float span = fwidth(phase);
    if (span >= 3.2) return 0.0;
    return (1.0 - smoothstep(1.2, 3.2, span)) * cos(phase);
  }

  float garmentMicroNap(vec2 uv, float freq) {
    vec2 p = uv * freq;
    vec2 span = fwidth(p);
    float vis = 1.0 - smoothstep(0.45, 1.35, max(span.x, span.y));
    if (vis <= 0.0) return 0.0;
    vec2 fl = floor(p), fr = fract(p);
    fr = fr * fr * (3.0 - 2.0 * fr);
    float a = fract(sin(dot(fl, vec2(127.1, 311.7))) * 43758.5453);
    float b = fract(sin(dot(fl + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
    float c = fract(sin(dot(fl + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
    float d = fract(sin(dot(fl + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
    float n = mix(mix(a, b, fr.x), mix(c, d, fr.x), fr.y);
    return vis * (2.0 * n - 1.0);
  }

  void garmentDirect(IncidentLight source, vec3 n, vec3 v, PhysicalMaterial surface,
                     vec4 lamps, inout ReflectedLight light) {
    vec3 l = source.direction;
    float side = dot(l, viewMatrix[2].xyz);
    vec2 gain = side > 0.0 ? lamps.xz : lamps.yw;
    vec3 up = viewMatrix[1].xyz;
    l = l * gain.x + up * ((gain.y - gain.x) * dot(l, up));
    float flux = length(l);
    source.color *= flux;
    l /= max(flux, 1e-6);

    float nl = dot(n, l);
    float front = smoothstep(-0.2, 0.7, side);
    float extent = mix(0.34 + 0.21 * front, 0.30, competition);
    float edge = max(extent - abs(nl), 0.0);
    float diffuse = (max(nl, 0.0) + 0.25 * edge * edge / extent) / (1.0 + extent * extent / 3.0);
    light.directDiffuse += source.color * diffuse * BRDF_Lambert(surface.diffuseColor)
      * (1.0 - surface.specularColor);

    vec3 h = l + v;
    float h2 = dot(h, h), size2 = extent * extent;
    vec3 halfDir = h * inversesqrt(max(h2, size2));
    float nh = saturate(dot(n, halfDir));
    float vh = saturate(0.5 * sqrt(h2 + 0.5 * size2));
    float alpha = sqrt(min(1.0, pow4(surface.roughness) + size2 / (h2 + size2)));
    float nv = saturate(dot(n, v)), incident = saturate(nl);
    float projectedView = sqrt(mix(nv * nv, 1.0, 0.5 * size2));
    float ggx = D_GGX(alpha, nh) * V_GGX_SmithCorrelated(alpha, incident, projectedView);

    // Anisotropic lengthwise warp sheen (cool pearl satin ~0.34 on trouser panels, quiet matte on elastic)
    vec3 transverse = cross(n, garmentWarpAxis);
    float u = dot(garmentWarpAxis, halfDir), w = dot(transverse, halfDir);
    ggx *= 1.0 + garmentWarpStrength * (w * w - u * u) / max(0.001, alpha * alpha + w * w + u * u);

    vec3 fresnel = F_Schlick(surface.specularColor, surface.specularF90, vh);
    light.directSpecular += source.color * fresnel * (incident * ggx);
  }

  #undef RE_Direct
  #define RE_Direct(L,P,N,V,C,M,R) garmentDirect(L,N,V,M,garmentBanks,R)
  #endif
`

const GARMENT_HALL_PREPARE = /* glsl */ `
  #ifdef TRAMPED_HALL
    vec4 garmentBanks;
    vec2 garmentPlace = cameraPosition.xy - (vViewPosition * mat3(viewMatrix)).xy;
    vec3 garmentRoom = roomBounce(inverseTransformDirection(normal, viewMatrix), garmentPlace, garmentBanks);

    // Sample Cycles raytraced garment AO (waistband tuck shadow, rolled binding crease, inner cuff air-gap)
    // Note: texture2D stays in raw glTF UV space (flipY=false), while patternV = 1.0 - vGarmentUv.y
    // maps back to Blender pattern V coordinates (cuff 0.02..0.115, leg 0.12..0.82, waistband 0.82..0.915).
    garmentAOVal = clamp(texture2D(uGarmentAO, vGarmentUv).r, 0.18, 1.0);
    float patternV = 1.0 - vGarmentUv.y;
    // Keep inner ankle cuff return naturally shadowed in the narrow cuff cavity
    if (uIsTrousers > 0.5) {
      float innerCuff = 1.0 - smoothstep(0.042, 0.068, patternV);
      garmentAOVal *= mix(1.0, 0.52, innerCuff);
      // Pose-gated real-hand soft contact AO driven by wrist proximity (contactGripAO = vec4(tuckR, tuckL, pikeR, pikeL))
      float isRightSide = smoothstep(-0.008, 0.008, vRestSideZ);
      float tuckGripW = uPoseWeights.y * mix(contactGripAO.y, contactGripAO.x, isRightSide);
      float pikeGripW = uPoseWeights.z * mix(contactGripAO.w, contactGripAO.z, isRightSide);
      garmentAOVal *= mix(1.0, clamp(vGripAO.x, 0.48, 1.0), clamp(tuckGripW, 0.0, 1.0));
      garmentAOVal *= mix(1.0, clamp(vGripAO.y, 0.48, 1.0), clamp(pikeGripW, 0.0, 1.0));
      // Anisotropic satin warp strength: 0.36 on sleek panels, 0.05 on matte elastic waistband/cuff
      float isBand = smoothstep(0.815, 0.828, patternV);
      float isCuff = 1.0 - smoothstep(0.105, 0.122, patternV);
      float elasticMask = clamp(isBand + isCuff, 0.0, 1.0);
      garmentWarpStrength = mix(0.36, 0.05, elasticMask);
    } else {
      // Soft matte competition tricot knit with subtle lengthwise rib sheen
      garmentWarpStrength = 0.22;
    }
    garmentWarpAxis = garmentWarpDirection(normal, -vViewPosition, vGarmentUv.y);

    // Match v1 cloth dielectric specular calibration (zero plastic chrome!)
    material.specularColor *= mix(0.56, 0.62, uIsTrousers);
    material.specularF90 = max(0.14, 1.0 - material.roughness);

    // Zero-mean filtered directional knit/satin micro-contrast (preserves exact mean dye RGB
    // while recovering authentic textile spatial contrast & breaking flat uniform pixel runs!)
    if (uIsTrousers > 0.5) {
      // Quiet ~1.4 rad weft phase modulation (zero woodgrain chevrons on bent knees!)
      float satinWeft = garmentFilteredRib(patternV * 1450.0 + 1.4 * sin(vGarmentUv.x * 75.0));
      float satinNap = garmentMicroNap(vGarmentUv, 340.0);
      float isBandEl = smoothstep(0.815, 0.828, patternV);
      float elasticRib = isBandEl * garmentFilteredRib(vGarmentUv.x * 1020.0);
      float modT = 1.0 + 0.014 * satinWeft + 0.022 * satinNap + 0.013 * elasticRib;
      diffuseColor.rgb *= modT;
      material.diffuseColor *= modT;
    } else {
      float knitWales = garmentFilteredRib(vGarmentUv.x * 1380.0 + 0.12 * vGarmentUv.y * 1380.0);
      float knitNap = garmentMicroNap(vGarmentUv, 310.0);
      float knitCoarse = garmentMicroNap(vGarmentUv, 95.0);
      float modS = 1.0 + 0.068 * knitWales + 0.085 * knitNap + 0.055 * knitCoarse;
      diffuseColor.rgb *= modS;
      material.diffuseColor *= modS;
      material.roughness = clamp(material.roughness + 0.032 * knitNap, 0.48, 0.65);
    }
  #endif
  #include <lights_fragment_begin>
`

const GARMENT_HALL_INDIRECT = /* glsl */ `
  #include <lights_fragment_end>
  #ifdef TRAMPED_HALL
  {
    vec3 room = garmentRoom;
    float ao = garmentAOVal;

    // Preserve contact/cavity AO strongly in indirect light and partially in direct light
    vec3 bounce = mix(reflectedLight.indirectDiffuse, material.diffuseColor * room, 0.66) * ao;
    reflectedLight.directDiffuse *= mix(1.0, ao, 0.52);

    vec3 r = reflect(-geometryViewDir, normal);
    float horizon = saturate(1.0 + dot(r, nonPerturbedNormal));
    vec3 broad = hallLight(inverseTransformDirection(r, viewMatrix), 1.0);
    vec3 field = mix(broad, room, smoothstep(0.42, 0.90, material.roughness));
    float probeRoughness = max(0.45, material.roughness);
    vec3 fresnel = EnvironmentBRDF(
      normal, geometryViewDir, material.specularColor,
      min(0.54, material.specularF90), probeRoughness
    );

    // Subtle grazing fabric nap / tricot rim so midnight navy holds readable seams in shade
    float grazing = pow(1.0 - saturate(dot(normal, geometryViewDir)), 3.2);
    vec3 sheenLift = uIsTrousers > 0.5
      ? vec3(0.014, 0.015, 0.018) * grazing * ao
      : vec3(0.004, 0.006, 0.014) * grazing * ao;

    reflectedLight.indirectDiffuse = bounce * (1.0 - fresnel) + sheenLift * room;
    reflectedLight.indirectSpecular = field * fresnel * (ao * horizon * horizon);
    reflectedLight.directSpecular *= ao;
  }
  #endif
`

function extractFirstMesh(gltf, label) {
  let found = null
  const root = gltf?.scene || gltf
  if (root?.isMesh) return root
  root?.traverse?.((obj) => {
    if (!found && obj.isMesh) found = obj
  })
  if (!found) throw new Error(`garments-v3: no Mesh found in ${label} GLTF`)
  return found
}

function normalizeCastAttributes(geo, label) {
  if (!geo.attributes._cast_index && geo.attributes._CAST_INDEX) {
    geo.setAttribute('_cast_index', geo.attributes._CAST_INDEX)
  }
  if (!geo.attributes._cast_weight && geo.attributes._CAST_WEIGHT) {
    geo.setAttribute('_cast_weight', geo.attributes._CAST_WEIGHT)
  }
  if (!geo.attributes._cast_index || !geo.attributes._cast_weight) {
    throw new Error(`garments-v3: missing _cast_index/_cast_weight on ${label}`)
  }
  if (!geo.attributes._grip_ao && geo.attributes._GRIP_AO) {
    geo.setAttribute('_grip_ao', geo.attributes._GRIP_AO)
  }
  if (!geo.attributes._grip_ao) {
    const count = geo.attributes.position.count
    const ones = new Float32Array(count * 4).fill(1)
    geo.setAttribute('_grip_ao', new THREE.BufferAttribute(ones, 4))
  }
  if (!geo.attributes._cap_row && geo.attributes._CAP_ROW) {
    geo.setAttribute('_cap_row', geo.attributes._CAP_ROW)
  }
  if (!geo.attributes._cap_row) {
    const count = geo.attributes.position.count
    geo.setAttribute('_cap_row', new THREE.BufferAttribute(new Float32Array(count), 1))
  }
  // Remove any accidental vertex color attributes so MeshStandardMaterial stays pure linear albedo
  if (geo.attributes.color) geo.deleteAttribute('color')
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.45)
}

function createDummyCapTexture() {
  const tex = new THREE.DataTexture(new Int16Array(4), 1, 1, THREE.RGBAIntegerFormat, THREE.ShortType)
  tex.minFilter = THREE.NearestFilter
  tex.magFilter = THREE.NearestFilter
  tex.generateMipmaps = false
  tex.flipY = false
  tex.needsUpdate = true
  return tex
}

function buildSingletCapTexture(gltfMesh, geo) {
  const meta = gltfMesh?.userData?.shoulderCap ?? geo?.userData?.shoulderCap
  if (!meta?.dataB64 || !meta.width || !meta.height) return null
  const bin = atob(meta.dataB64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  const int16 = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 1)
  const tex = new THREE.DataTexture(int16, meta.width, meta.height, THREE.RGBAIntegerFormat, THREE.ShortType)
  tex.minFilter = THREE.NearestFilter
  tex.magFilter = THREE.NearestFilter
  tex.generateMipmaps = false
  tex.flipY = false
  tex.needsUpdate = true
  return {tex, scale: 1.0 / (meta.scale || 12000)}
}

function createGarmentDepthMaterial(castBonesUniform, capWeightsUniform, capTex, hasCap, capScale) {
  const depth = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    side: THREE.DoubleSide
  })
  depth.allowOverride = false
  depth.customProgramCacheKey = () => `mhr-v3-garment-dqs-depth-cap-${hasCap ? '1' : '0'}-v2`
  depth.onBeforeCompile = (shader) => {
    shader.uniforms.castBones = castBonesUniform
    shader.uniforms.capWeights = capWeightsUniform
    shader.uniforms.uSingletCap = {value: capTex}
    shader.uniforms.uHasSingletCap = {value: hasCap ? 1.0 : 0.0}
    shader.uniforms.uSingletCapScale = {value: capScale}
    shader.vertexShader =
      GARMENT_DEPTH_VERT_PARS +
      shader.vertexShader.replace(
        '#include <morphtarget_vertex>',
        '#include <morphtarget_vertex>\n  transformed += evalSingletCap(position);\n  poseGarmentPosition(transformed);'
      )
  }
  return depth
}

function createGarmentMaterial({
  name,
  isTrousers,
  linearColor,
  aoTex,
  normalTex,
  roughnessTex,
  normalScale,
  castBonesUniform,
  capWeightsUniform,
  capTex,
  hasCap,
  capScale,
  poseWeightsUniform,
  hallUniforms,
  contactUniforms
}) {
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color().setRGB(linearColor[0], linearColor[1], linearColor[2], THREE.LinearSRGBColorSpace),
    roughness: 1.0, // Driven directly by calibrated roughnessMap (singlet 0.53-0.60, trousers 0.46-0.54 / elastic 0.60-0.67)
    roughnessMap: roughnessTex,
    normalMap: normalTex,
    normalScale: new THREE.Vector2(normalScale, normalScale),
    metalness: 0.0,
    side: THREE.DoubleSide
  })
  mat.name = name
  mat.customProgramCacheKey = () => `mhr-v3-garment-hall-${isTrousers ? 'trousers' : 'singlet'}-v4`
  const defaultGripAO = {value: new THREE.Vector4(0, 0, 0, 0)}
  mat.onBeforeCompile = (shader) => {
    Object.assign(
      shader.uniforms,
      hallUniforms || {},
      contactUniforms || {},
      {
        castBones: castBonesUniform,
        capWeights: capWeightsUniform,
        uSingletCap: {value: capTex},
        uHasSingletCap: {value: hasCap ? 1.0 : 0.0},
        uSingletCapScale: {value: capScale},
        uPoseWeights: poseWeightsUniform,
        uGarmentAO: {value: aoTex},
        uIsTrousers: {value: isTrousers ? 1.0 : 0.0},
        contactGripAO: contactUniforms?.contactGripAO ?? defaultGripAO
      }
    )

    shader.vertexShader =
      '#define TRAMPED_HALL\n' +
      GARMENT_DQS_VERT_PARS +
      shader.vertexShader
        .replace(
          '#include <morphnormal_vertex>',
          '#include <morphnormal_vertex>\n  poseGarmentNormal(objectNormal);'
        )
        .replace(
          '#include <morphtarget_vertex>',
          '#include <morphtarget_vertex>\n  transformed += evalSingletCap(position);\n  poseGarmentPosition(transformed);\n  vGarmentUv = uv;\n  vGripAO = _grip_ao.xy;\n  vRestSideZ = position.z;'
        )

    shader.fragmentShader =
      '#define TRAMPED_HALL\n' +
      probeShader +
      irradiance +
      response +
      shader.fragmentShader
        .replace('#include <shadowmap_pars_fragment>', windowShadow)
        .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + GARMENT_HALL_DIRECT)
        .replace('#include <lights_fragment_begin>', GARMENT_HALL_PREPARE)
        .replace('#include <lights_fragment_end>', GARMENT_HALL_INDIRECT)
        .replace('#include <opaque_fragment>', shoulder + '\n#include <opaque_fragment>\n')
  }
  return mat
}

/**
 * Create MHR-v3 physically draped competition singlet and tailored white satin trousers
 * skinned via exact 47-bone castBones DQS + live fitShoulders cap bridge + bind-space
 * inverse-DQS cloth-sim morph targets, lit identically through Tramped's TRAMPED_HALL
 * + recordedColour (NoToneMapping) pipeline.
 *
 * @param {object} opts
 * @param {object} opts.singletGltf     Preloaded GLTF for mhr_v3_singlet.glb
 * @param {object} opts.trousersGltf    Preloaded GLTF for mhr_v3_trousers.glb
 * @param {object} opts.textures        { singletAO, singletNormal, singletRoughness, trousersAO, trousersNormal, trousersRoughness } (flipY=false)
 * @param {object} opts.palette         rig.castSurface.userData.cast ({ uniform, capWeights, toePoint })
 * @param {object} opts.hallUniforms    appearance.uniforms ({ lightAtlas, probeSize, competition, roomOrigin })
 * @param {object} [opts.contactUniforms] solver.getSquashUniforms()
 */
export function createDrapedGarmentsV3({
  singletGltf,
  trousersGltf,
  textures = {},
  palette,
  hallUniforms,
  contactUniforms
}) {
  const castBonesUniform = palette?.uniform ?? palette
  if (!castBonesUniform || !castBonesUniform.value) {
    throw new Error('garments-v3: missing palette.uniform (castBones[94])')
  }
  const capWeightsUniform = palette?.capWeights ?? {value: new Float32Array(8)}

  const singletSrc = extractFirstMesh(singletGltf, 'singlet')
  const trousersSrc = extractFirstMesh(trousersGltf, 'trousers')

  const singletGeo = singletSrc.geometry
  const trousersGeo = trousersSrc.geometry
  normalizeCastAttributes(singletGeo, 'singlet')
  normalizeCastAttributes(trousersGeo, 'trousers')

  const fallbackAO = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat)
  fallbackAO.needsUpdate = true
  const dummyCapTex = createDummyCapTexture()
  const singletCap = buildSingletCapTexture(singletSrc, singletGeo)
  const singletCapTex = singletCap?.tex ?? dummyCapTex
  const hasSingletCap = !!singletCap
  const singletCapScale = singletCap?.scale ?? (1.0 / 12000)

  const singletAO = textures.singletAO ?? textures.singlet_ao ?? fallbackAO
  const singletNormal = textures.singletNormal ?? textures.singletNor ?? textures.singlet_nor
  const singletRoughness = textures.singletRoughness ?? textures.singletRough ?? textures.singlet_rough
  const trousersAO = textures.trousersAO ?? textures.trousers_ao ?? fallbackAO
  const trousersNormal = textures.trousersNormal ?? textures.trousersNor ?? textures.trousers_nor
  const trousersRoughness = textures.trousersRoughness ?? textures.trousersRough ?? textures.trousers_rough

  const poseWeightsUniform = {value: new THREE.Vector4(0, 0, 0, 0)}

  // Astra Art Bible linear bases:
  // - Singlet:  solid midnight navy (0.009, 0.014, 0.040), rough 0.53-0.60
  // - Trousers: cool pearl satin    (0.717, 0.731, 0.759), rough 0.46-0.54 (elastic 0.60-0.67)
  const singletMat = createGarmentMaterial({
    name: 'MHR-v3 Draped Singlet',
    isTrousers: false,
    linearColor: [0.009, 0.014, 0.040],
    aoTex: singletAO,
    normalTex: singletNormal,
    roughnessTex: singletRoughness,
    normalScale: 1.0,
    castBonesUniform,
    capWeightsUniform,
    capTex: singletCapTex,
    hasCap: hasSingletCap,
    capScale: singletCapScale,
    poseWeightsUniform,
    hallUniforms,
    contactUniforms
  })

  const trousersMat = createGarmentMaterial({
    name: 'MHR-v3 Draped Satin Trousers',
    isTrousers: true,
    linearColor: [0.717, 0.731, 0.759],
    aoTex: trousersAO,
    normalTex: trousersNormal,
    roughnessTex: trousersRoughness,
    normalScale: 1.05,
    castBonesUniform,
    capWeightsUniform,
    capTex: dummyCapTex,
    hasCap: false,
    capScale: 1.0 / 12000,
    poseWeightsUniform,
    hallUniforms,
    contactUniforms
  })

  const singletDepth = createGarmentDepthMaterial(
    castBonesUniform, capWeightsUniform, singletCapTex, hasSingletCap, singletCapScale
  )
  const trousersDepth = createGarmentDepthMaterial(
    castBonesUniform, capWeightsUniform, dummyCapTex, false, 1.0 / 12000
  )

  const singletMesh = new THREE.Mesh(singletGeo, singletMat)
  singletMesh.name = 'MHRV3Singlet'
  singletMesh.castShadow = true
  singletMesh.receiveShadow = true
  singletMesh.frustumCulled = false
  singletMesh.customDepthMaterial = singletDepth
  if (singletSrc.morphTargetDictionary) {
    singletMesh.morphTargetDictionary = {...singletSrc.morphTargetDictionary}
    singletMesh.morphTargetInfluences = new Array(Object.keys(singletMesh.morphTargetDictionary).length).fill(0)
  }

  const trousersMesh = new THREE.Mesh(trousersGeo, trousersMat)
  trousersMesh.name = 'MHRV3Trousers'
  trousersMesh.castShadow = true
  trousersMesh.receiveShadow = true
  trousersMesh.frustumCulled = false
  trousersMesh.customDepthMaterial = trousersDepth
  if (trousersSrc.morphTargetDictionary) {
    trousersMesh.morphTargetDictionary = {...trousersSrc.morphTargetDictionary}
    trousersMesh.morphTargetInfluences = new Array(Object.keys(trousersMesh.morphTargetDictionary).length).fill(0)
  }

  const group = new THREE.Group()
  group.name = 'MHRV3DrapedGarments'
  group.add(singletMesh, trousersMesh)

  const clamp01 = (v) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0))

  function applyMeshWeights(mesh, takeoff, tuck, pike, cuffPointed) {
    const dict = mesh.morphTargetDictionary
    const inf = mesh.morphTargetInfluences
    if (!dict || !inf) return
    if (dict.takeoff !== undefined) inf[dict.takeoff] = takeoff
    if (dict.tuck !== undefined) inf[dict.tuck] = tuck
    if (dict.pike !== undefined) inf[dict.pike] = pike
    if (dict.cuffPointed !== undefined) inf[dict.cuffPointed] = cuffPointed
  }

  function setPoseWeights(weights = {}) {
    const takeoff = clamp01(weights.takeoff ?? weights[0] ?? 0)
    const tuck = clamp01(weights.tuck ?? weights[1] ?? 0)
    const pike = clamp01(weights.pike ?? weights[2] ?? 0)
    const toePoint = clamp01(weights.toePoint ?? palette?.toePoint?.value ?? 0)
    const cuffPointed = clamp01(toePoint - takeoff - tuck - pike)
    poseWeightsUniform.value.set(takeoff, tuck, pike, cuffPointed)
    applyMeshWeights(singletMesh, takeoff, tuck, pike, 0)
    applyMeshWeights(trousersMesh, takeoff, tuck, pike, cuffPointed)
  }

  function dispose() {
    fallbackAO.dispose()
    dummyCapTex.dispose()
    singletCap?.tex?.dispose()
    singletMat.dispose()
    trousersMat.dispose()
    singletDepth.dispose()
    trousersDepth.dispose()
  }

  return {
    group,
    root: group,
    singletMesh,
    trousersMesh,
    setPoseWeights,
    applyPose: setPoseWeights,
    dispose
  }
}
