import * as THREE from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {shoulder} from '../../../web/visuals/appearance.js'
import {probeShader} from '../../../web/visuals/radiance.js'
import {irradiance} from '../../../web/film/irradiance.js'
import {response} from '../../../web/film/sensor.js'

function loadTex(loader, url, {srgb = false, flipY = true, wrapS = THREE.RepeatWrapping, wrapT = THREE.ClampToEdgeWrapping} = {}) {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (tex) => {
        tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
        tex.flipY = flipY
        tex.wrapS = wrapS
        tex.wrapT = wrapT
        tex.anisotropy = 8
        tex.needsUpdate = true
        resolve(tex)
      },
      undefined,
      reject
    )
  })
}

/**
 * TRAMPED_HALL + recordedColour lush curly hair shader:
 *   - Deep espresso roots -> warm dark espresso-chestnut bent curl edges (zero gray flecks!)
 *   - Directional strand cuticle glint (Kajiya-Kay / Marschner-style narrow primary + warm chestnut secondary)
 *   - Soft wrap diffuse + roomBounce so curls keep clear separation in shade (Art Bible Section 2)
 */
function createV3HairCardMaterial(hairAlbedoAlpha, hairNormal, hallUniforms, {
  transparent = false,
  alphaTest = 0.42,
  opacity = 1.0,
  roughness = 0.68,
  keyTag = 'core'
} = {}) {
  const mat = new THREE.MeshStandardMaterial({
    map: hairAlbedoAlpha,
    normalMap: hairNormal,
    normalScale: new THREE.Vector2(0.72, 0.72),
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness,
    metalness: 0.0,
    transparent,
    depthWrite: !transparent,
    alphaTest,
    opacity
  })
  mat.customProgramCacheKey = () => `mhr-v3-hair-hall-warm-${keyTag}`
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, hallUniforms)
    shader.fragmentShader =
      '#define TRAMPED_HALL\n' +
      probeShader +
      irradiance +
      response +
      shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           vec4 mhr3HairBanks;
           vec3 mhr3StrandAxis;`
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           // Restore warm chocolate-brown 50/33/23 mids (avoid double-reddening atlas pigment!)
           diffuseColor.rgb *= vec3(1.16, 1.06, 0.94);`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           {
             vec3 dPdx = dFdx(-vViewPosition);
             vec3 dPdy = dFdy(-vViewPosition);
             vec2 dUdx = dFdx(vMapUv);
             vec2 dUdy = dFdy(vMapUv);
             vec3 tAlong = dPdx * dUdy.x - dPdy * dUdx.x;
             float tLen = dot(tAlong, tAlong);
             vec3 rawAxis = tLen > 1e-10 ? tAlong * inversesqrt(tLen) : vec3(0.0, 1.0, 0.0);
             rawAxis = rawAxis - normal * dot(rawAxis, normal);
             mhr3StrandAxis = normalize(dot(rawAxis, rawAxis) > 1e-8 ? rawAxis : vec3(0.0, 1.0, 0.0));
           }`
        )
        .replace(
          '#include <lights_fragment_begin>',
          `vec2 mhr3HPlace = cameraPosition.xy - (vViewPosition * mat3(viewMatrix)).xy;
           vec3 mhr3HRoom = roomBounce(inverseTransformDirection(normal, viewMatrix), mhr3HPlace, mhr3HairBanks);
           material.specularColor = vec3(0.015, 0.008, 0.006);
           material.specularF90 = 0.24;
           #include <lights_fragment_begin>`
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           {
             float rFloor = max(mhr3HRoom.r, 0.001);
             vec3 warmRoom = vec3(mhr3HRoom.r * 1.06, min(mhr3HRoom.g, rFloor * 0.90), min(mhr3HRoom.b, rFloor * 0.84));
             reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, material.diffuseColor * warmRoom, 0.76);
             vec3 rHair = reflect(-geometryViewDir, normal);
             vec3 envHair = hallLight(inverseTransformDirection(rHair, viewMatrix), 1.0);
             float eLuma = dot(envHair, vec3(0.30, 0.58, 0.12));
             vec3 warmEnv = mix(vec3(eLuma), envHair, 0.16);
             float fresH = pow(1.0 - saturate(dot(normal, geometryViewDir)), 2.6);
             float tDotV = dot(mhr3StrandAxis, geometryViewDir);
             float aniso = sqrt(saturate(1.0 - tDotV * tDotV));
             reflectedLight.indirectSpecular = warmEnv * (0.008 + 0.016 * fresH) * (0.45 + 0.55 * aniso) * vec3(1.0, 0.72, 0.52);
             reflectedLight.directSpecular *= vec3(0.76, 0.64, 0.50);
           }`
        )
        .replace(
          '#include <opaque_fragment>',
          `{
             // Preserve exact warm brown 50/33/23 luminance & low-chroma glints with 0.00% green AND zero maroon shift!
             float hLum = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
             outgoingLight.g = clamp(outgoingLight.g, outgoingLight.r * 0.46, outgoingLight.r * 0.62);
             outgoingLight.b = clamp(outgoingLight.b, outgoingLight.g * 0.46, outgoingLight.g * 0.64);
             float hLum2 = max(dot(outgoingLight, vec3(0.299, 0.587, 0.114)), 1e-6);
             outgoingLight *= (hLum / hLum2);
           }` + shoulder + '\n#include <opaque_fragment>\n'
        )
  }
  return mat
}

function createV3HairCapMaterial(hallUniforms) {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    roughness: 0.80,
    metalness: 0.0
  })
  mat.customProgramCacheKey = () => 'mhr-v3-haircap-aligned-hall-r9'
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, hallUniforms)
    shader.vertexShader =
      'varying vec2 vCapUv;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCapUv = uv;')
    shader.fragmentShader =
      '#define TRAMPED_HALL\n' +
      'varying vec2 vCapUv;\n' +
      probeShader +
      irradiance +
      response +
      shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           float mhr3CapHash(vec2 p) {
             return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
           }
           float mhr3CapNoise(vec2 p) {
             vec2 i = floor(p);
             vec2 f = fract(p);
             f = f * f * (3.0 - 2.0 * f);
             float a = mhr3CapHash(i);
             float b = mhr3CapHash(i + vec2(1.0, 0.0));
             float c = mhr3CapHash(i + vec2(0.0, 1.0));
             float d = mhr3CapHash(i + vec2(1.0, 1.0));
             return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
           }
           float mhr3CapAlignedFiber(vec2 uv) {
             // Single anisotropic irregular noise band aligned along hair flow (ZERO perpendicular crosshatch/dots!)
             float warp = (mhr3CapNoise(uv * vec2(3.6, 2.2)) - 0.5) * 1.4;
             float n1 = mhr3CapNoise(vec2(uv.x * 14.0 + warp, uv.y * 2.6));
             float n2 = mhr3CapNoise(vec2(uv.x * 26.0 + warp * 1.5, uv.y * 4.8));
             float aa = 1.0 - smoothstep(0.012, 0.055, max(length(dFdx(uv)), length(dFdy(uv))));
             return mix(0.5, 0.68 * n1 + 0.32 * n2, aa);
           }`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           {
             float fh = mhr3CapAlignedFiber(vCapUv);
             // Gentle low-contrast warm espresso fibers (no black holes, no fishnet!)
             float curlTex = mix(0.82, 1.14, fh);
             diffuseColor.rgb *= curlTex * vec3(1.12, 0.90, 0.74);
           }`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           {
             // Subtle aligned fiber micro-relief (8x gentler than rev 8 -> zero moire/dots!)
             float fh = mhr3CapAlignedFiber(vCapUv);
             vec3 dPdx = dFdx(-vViewPosition);
             vec3 dPdy = dFdy(-vViewPosition);
             float dHdx = dFdx(fh);
             float dHdy = dFdy(fh);
             vec3 r1 = cross(dPdy, normal);
             vec3 r2 = cross(normal, dPdx);
             float det = dot(dPdx, r1);
             vec3 surfGrad = sign(det) * (dHdx * r1 + dHdy * r2) / max(abs(det), 1e-6);
             normal = normalize(normal - surfGrad * 0.0005);
           }`
        )
        .replace(
          '#include <lights_fragment_begin>',
          `material.specularColor = vec3(0.012, 0.007, 0.005);
           material.specularF90 = 0.16;
           #include <lights_fragment_begin>`
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           {
             vec4 cb;
             vec2 hp = cameraPosition.xy - (vViewPosition * mat3(viewMatrix)).xy;
             vec3 hr = roomBounce(inverseTransformDirection(normal, viewMatrix), hp, cb);
             float rF = max(hr.r, 0.001);
             vec3 wHr = vec3(hr.r * 1.05, min(hr.g, rF * 0.90), min(hr.b, rF * 0.80));
             reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, material.diffuseColor * wHr, 0.72);
             reflectedLight.indirectSpecular *= 0.15;
             reflectedLight.directSpecular *= vec3(0.45, 0.34, 0.24);
           }`
        )
        .replace(
          '#include <opaque_fragment>',
          `{
             float cLum = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
             outgoingLight.g = clamp(outgoingLight.g, outgoingLight.r * 0.46, outgoingLight.r * 0.62);
             outgoingLight.b = clamp(outgoingLight.b, outgoingLight.g * 0.46, outgoingLight.g * 0.64);
             outgoingLight *= (cLum / max(dot(outgoingLight, vec3(0.299, 0.587, 0.114)), 1e-6));
           }` + shoulder + '\n#include <opaque_fragment>\n'
        )
  }
  return mat
}

function createHairDepthMaterial(alphaMap, alphaTest) {
  return new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: alphaMap,
    alphaTest,
    side: THREE.DoubleSide
  })
}

const MHR_V3_SKIN_PARS = /* glsl */ `
  uniform sampler2D uV3UpperNormal;
  uniform sampler2D uV3SkinChromophore;
  uniform sampler2D uV3AOThick;
  uniform sampler2D uV3ArmNormal;

  float mhr3CyclesAO;
  float mhr3Thin;
  float mhr3Sebum;
  float mhr3FaceDome;
  float mhr3ArmGroove;

  // Jimenez 2016 Multi-Bounce Colored AO: keeps dense skin crevices warm & chromatic (zero gray mud!)
  vec3 mhr3MultiBounceAO(float vis, vec3 alb) {
    vec3 a =  2.0404 * alb - 0.3324;
    vec3 b = -4.7951 * alb + 0.6417;
    vec3 c =  2.7552 * alb + 0.6903;
    return max(vec3(vis), ((vis * a + b) * vis + c) * vis);
  }

  // Exact tangent-space normal perturbation from analytical UV gradients (zero atan seam artifacts!)
  vec3 mhr3PerturbNormal(vec3 N, vec3 viewPos, vec2 dUvDx, vec2 dUvDy, vec3 nTex, float strength) {
    vec3 dp1 = dFdx(viewPos);
    vec3 dp2 = dFdy(viewPos);
    vec3 dp2perp = cross(dp2, N);
    vec3 dp1perp = cross(N, dp1);
    vec3 T = dp2perp * dUvDx.x + dp1perp * dUvDy.x;
    vec3 B = dp2perp * dUvDx.y + dp1perp * dUvDy.y;
    float invMax = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-10));
    T *= invMax;
    B *= invMax;
    vec3 mapN = vec3((nTex.xy * 2.0 - 1.0) * strength, max(0.16, nTex.z * 2.0 - 1.0));
    return normalize(T * mapN.x + B * mapN.y + N * mapN.z);
  }

  float mhr3WrapDiff(float a, float b) {
    return fract(a - b + 0.5) - 0.5;
  }
`

/**
 * Upgrade MHR-v3 exposed living skin & lush cohesive curly hair in-place on Tramped's exact
 * `TRAMPED_HALL` + `recordedColour` (`THREE.NoToneMapping`) pipeline.
 *
 * Assumes `loader.js` has already:
 *   - Mounted `rig` + `body.fit(rig, frameGetter)`
 *   - Preserved un-sculpted `aBaseRest` on `rig.castSurface.geometry`
 *   - Applied `mhr_v3_upper_delta.bin` + `mhr_v3_feet_delta.bin` and called `computeVertexNormals()`
 *   - Applied `mhr_v3_cull_mask.bin` to hide deeply covered torso/leg triangles
 *
 * Returns `{ hairGroup, textures }`.
 */
export async function applySkinHairV3({assetBase = './mhr-v3-assets', rig, body, fitted, garmentContact = null}) {
  const gltfLoader = new GLTFLoader()
  const texLoader = new THREE.TextureLoader()
  const tBase = `${assetBase}/textures`

  const [
    hairGltf,
    upperNormal,
    skinChromophore,
    aoThick,
    armNormal,
    hairAlbedoAlpha,
    hairNormal
  ] = await Promise.all([
    gltfLoader.loadAsync(`${assetBase}/mhr_v3_hair.glb`),
    loadTex(texLoader, `${tBase}/mhr_v3_upper_normal.jpg`, {srgb: false, flipY: true}),
    loadTex(texLoader, `${tBase}/mhr_v3_skin_chromophore.jpg`, {srgb: false, flipY: true}),
    loadTex(texLoader, `${tBase}/mhr_v3_aothick.jpg`, {srgb: false, flipY: true}),
    loadTex(texLoader, `${tBase}/mhr_v3_arm_normal.jpg`, {srgb: false, flipY: true}),
    loadTex(texLoader, `${tBase}/hair_albedo_alpha.png`, {
      srgb: true,
      flipY: false,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping
    }),
    loadTex(texLoader, `${tBase}/hair_normal.png`, {
      srgb: false,
      flipY: false,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping
    })
  ])

  const subject = rig.castSurface
  const geo = subject.geometry
  // Safety fallback if caller didn't pre-attach aBaseRest
  if (!geo.attributes.aBaseRest) {
    geo.setAttribute('aBaseRest', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.array), 3))
  }

  // 1. Patch `subject.material` cleanly ON TOP OF appearance.js's TRAMPED_HALL shader!
  const mat = subject.material
  const origCompile = mat.onBeforeCompile
  const origKey = mat.customProgramCacheKey?.bind(mat)
  mat.customProgramCacheKey = () => `${origKey ? origKey() : 'cast'}-mhr-v3-skin-living-throatShadowB`
  mat.onBeforeCompile = function (shader, renderer) {
    origCompile.call(this, shader, renderer)
    Object.assign(shader.uniforms, {
      uV3UpperNormal: {value: upperNormal},
      uV3SkinChromophore: {value: skinChromophore},
      uV3AOThick: {value: aoThick},
      uV3ArmNormal: {value: armNormal}
    })

    // Vertex: keep exact un-sculpted `aBaseRest` for vRest/vArm/vLeg charts while posing sculpted surface
    shader.vertexShader = shader.vertexShader
      .replace('attribute vec4 cut,shadeA,shadeB,shadeC;', 'attribute vec3 aBaseRest;\nattribute vec4 cut,shadeA,shadeB,shadeC;')
      .replace(
        `vRest=position;\n  float lateral=position.z<0.?-1.:1.;\n  vArm=unspread(position,vec2(.53,.188*lateral),radians(36.)*lateral);\n  vLeg=unspread(position,vec2(0.,.078*lateral),radians(7.)*lateral);`,
        `vRest=aBaseRest;\n  float lateral=aBaseRest.z<0.?-1.:1.;\n  vArm=unspread(aBaseRest,vec2(.53,.188*lateral),radians(36.)*lateral);\n  vLeg=unspread(aBaseRest,vec2(0.,.078*lateral),radians(7.)*lateral);`
      )

    // Fragment:
    //  (a) Strip inherited painted garments (garment=0, stocking=0, trousers=0) -> ZERO double edges!
    //  (b) Fix v1's poreless head bug (`body=1.0` across head, preserving subtle neckBand shading)
    //  (c) Rebalance v1's heavy dark forearm hair/complexion mask so deltoid/elbow/tendons lead
    //  (d) Inject 2K multi-chromophore skin + elbow/knuckle hemoglobin flush + discrete 1-2 mm asymmetric veins
    //  (e) Inject 2K upper normal & 1K arm normal with macro-filtered pores + hairline & singlet-binding contact AO
    //  (f) Broad satin 0.50-0.58 + subordinate ~0.30 sebum (5-10% weight) + warm peach vellus sheen + backlit ears!
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + MHR_V3_SKIN_PARS)
      .replace(
        "      vec4 contact=smoothstep(.0,.005,gap)*(1.-smoothstep(.005,.049,gap));\n      vec2 rows=mix(contact.xz,contact.yw,f.x);\n      float shade=mix(rows.x,rows.y,f.y);\n\n      // Two elliptical footprints in the light's horizontal/vertical\n      // plane. Opposite taps keep the centroid stationary, with no\n      // random rotation, screen noise or history to trail a moving limb.\n      vec2 aperture=mix(vec2(.39,.28),vec2(.37,.22),competition)/2.90000;\n      const mat2 turn=mat2(.6156615,.7880108,-.7880108,.6156615);\n      vec2 axis=vec2(.9800666,.1986693);\n      vec2 sides=vec2(0.);\n      for(int i=0;i<4;i++){\n        float t=(float(i)+.5)*.25;\n        vec2 d=axis*sqrt(t/(1.33-.33*t));\n        vec2 a=windowPair(depths,q,.043*aperture*d);\n        vec2 b=windowPair(depths,q,.154*aperture*vec2(-d.y,d.x));\n        // The three weights sum to one on an opaque plane. At large\n        // separations the finite limb hides less of the window.\n        sides+=smoothstep(.005,.049,a)-distantShade(a)\n          +distantShade(b)*(1.-.44*smoothstep(.19,.72,b));\n        axis=turn*axis;\n      }",
        '      vec4 contact=smoothstep(.0,.005,gap)*(1.-smoothstep(.005,.049,gap));\n      vec2 rows=mix(contact.xz,contact.yw,f.x);\n      float shade=mix(rows.x,rows.y,f.y);\n\n      float mThRec=smoothstep(0.455,0.490,vRest.y)*(1.0-smoothstep(0.555,0.595,vRest.y))\n                  *smoothstep(0.025,0.055,vRest.x)*(1.0-smoothstep(0.070,0.115,abs(vRest.z)));\n      if(mThRec>0.01){\n        // Symmetric 1.25-texel contact visibility prefilter (exact zero centroid shift, unit weight = 1.0, exact contact kernel!)\n        vec2 oC=stepUV*1.25;\n        vec4 gCard=vec4(windowGap(depths,q,q.xy+vec2(oC.x,0.)),windowGap(depths,q,q.xy-vec2(oC.x,0.)),\n                        windowGap(depths,q,q.xy+vec2(0.,oC.y)),windowGap(depths,q,q.xy-vec2(0.,oC.y)));\n        vec4 gDiag=vec4(windowGap(depths,q,q.xy+vec2(oC.x,oC.y)),windowGap(depths,q,q.xy+vec2(-oC.x,oC.y)),\n                        windowGap(depths,q,q.xy+vec2(oC.x,-oC.y)),windowGap(depths,q,q.xy+vec2(-oC.x,-oC.y)));\n        vec4 cCard=smoothstep(.0,.005,gCard)*(1.-smoothstep(.005,.049,gCard));\n        vec4 cDiag=smoothstep(.0,.005,gDiag)*(1.-smoothstep(.005,.049,gDiag));\n        float cFilt=0.20*shade+0.12*(cCard.x+cCard.y+cCard.z+cCard.w)+0.08*(cDiag.x+cDiag.y+cDiag.z+cDiag.w);\n        shade=mix(shade,cFilt,mThRec);\n      }\n\n      vec2 aperture=mix(vec2(.39,.28),vec2(.37,.22),competition)/2.90000;\n      const mat2 turn=mat2(.6156615,.7880108,-.7880108,.6156615);\n      vec2 axis=vec2(.9800666,.1986693);\n      vec2 baseAxis=axis;\n      vec2 sides=vec2(0.);\n      for(int i=0;i<4;i++){\n        float t=(float(i)+.5)*.25;\n        vec2 d=axis*sqrt(t/(1.33-.33*t));\n        vec2 a=windowPair(depths,q,.043*aperture*d);\n        vec2 b=windowPair(depths,q,.154*aperture*vec2(-d.y,d.x));\n        sides+=smoothstep(.005,.049,a)-distantShade(a)\n          +distantShade(b)*(1.-.44*smoothstep(.19,.72,b));\n        axis=turn*axis;\n      }\n      if(mThRec>0.01){\n        const mat2 rotSub=mat2(0.9238795,0.3826834,-0.3826834,0.9238795);\n        vec2 extra=sides;\n        vec2 subAxis=baseAxis;\n        for(int s=1;s<4;s++){\n          subAxis=rotSub*subAxis;\n          vec2 ax=subAxis;\n          float rShift=(float(s)-1.5)*0.055;\n          for(int i=0;i<4;i++){\n            float t=clamp((float(i)+.5)*.25+rShift,0.04,0.96);\n            vec2 d=ax*sqrt(t/(1.33-.33*t));\n            vec2 a=windowPair(depths,q,.043*aperture*d);\n            vec2 b=windowPair(depths,q,.154*aperture*vec2(-d.y,d.x));\n            extra+=smoothstep(.005,.049,a)-distantShade(a)\n              +distantShade(b)*(1.-.44*smoothstep(.19,.72,b));\n            ax=turn*ax;\n          }\n        }\n        sides=mix(sides,0.25*extra,mThRec);\n      }'
      )
      .replace(
        'float garment=border(vCut.x),stocking=border(vCut.y);',
        'float garment=0.0,stocking=0.0;'
      )
      .replace(
        'trousers=border(.141-vRest.y-.105*vRest.x+.010*vRest.z)*(1.-smoothstep(.25,.6,vCut.z));',
        'trousers=0.0;'
      )
      .replace(
        'float body=1.-smoothstep(.611,.667,vRest.y);',
        'float neckBand=1.-smoothstep(.611,.667,vRest.y);\n    float body=1.0;'
      )
      .replace(
        'base-=neck*body*vec3(.031,.020,.014);',
        'base-=neck*neckBand*vec3(.026,.017,.011);'
      )
      .replace(
        'pigment*=exp(coverage*clamp(delta,vec3(-.55),vec3(.31)));',
        'pigment*=exp(coverage*mix(0.76,0.56,forearm)*clamp(delta,vec3(-.40),vec3(.24)));'
      )
      .replace(
        'diffuseColor.rgb=pigment*vPoseVisibility;',
        `// 1. Seamless upper-body analytical cylindrical UV (atan2(z, +x), u=0.5 = front face/neck/chest!)
         vec2 mUpCyl = vec2(vRest.x, vRest.z);
         float mUpAng = atan(mUpCyl.y, abs(mUpCyl.x) < 1e-6 ? 1e-6 : mUpCyl.x);
         vec2 mUpUV = vec2(fract(mUpAng * 0.159154943 + 0.5), clamp((vRest.y - 0.30) / 0.60, 0.004, 0.996));
         vec2 mUpSlope = vec2(-mUpCyl.y, mUpCyl.x) * (0.159154943 / max(dot(mUpCyl, mUpCyl), 1e-6));
         vec2 mUpGx = vec2(dot(mUpSlope, dFdx(mUpCyl)), dFdx(mUpUV.y));
         vec2 mUpGy = vec2(dot(mUpSlope, dFdy(mUpCyl)), dFdy(mUpUV.y));
         float mUpMask = smoothstep(0.32, 0.42, vRest.y) * (1.0 - smoothstep(0.22, 0.62, vCut.z));

         // Macro pixel footprint filter (pores & fine micro-relief resolve cleanly under macro only!)
         float mFoot = max(length(dFdx(vRest)), length(dFdy(vRest)));
         float mMacro = 1.0 - smoothstep(0.0007, 0.0032, mFoot);

         // Blank anterior faceless shield mask (keeps center face smooth & velvety satin, zero oily stripe!)
         mhr3FaceDome = smoothstep(0.658, 0.695, vRest.y) * (1.0 - smoothstep(0.805, 0.842, vRest.y))
                      * smoothstep(0.032, 0.072, vRest.x) * (1.0 - smoothstep(0.044, 0.068, abs(vRest.z)));

         // Blended object-space fallback ONLY in the curved front throat / sternal collar / horizontal under-chin crease
         // (bypasses anisotropic cylindrical stretch & baked throat streaks completely while keeping approved face/jaw/ears/clavicles/arms 100% untouched!)
         vec3 mRestN = normalize(cross(dFdx(vRest), dFdy(vRest)) + vec3(1e-6));
         float mUpHoriz = smoothstep(0.44, 0.78, abs(mRestN.y));
         float mThroatCrease = smoothstep(0.39, 0.44, vRest.y) * (1.0 - smoothstep(0.61, 0.66, vRest.y))
                             * smoothstep(-0.02, 0.03, vRest.x) * (1.0 - smoothstep(0.11, 0.17, abs(vRest.z)));
         float mThroatFallback = clamp(max(mThroatCrease, mUpHoriz * (1.0 - smoothstep(0.65, 0.70, vRest.y))), 0.0, 1.0);

         vec3 mChromTex = textureGrad(uV3SkinChromophore, mUpUV, mUpGx, mUpGy).rgb - 0.5;
         vec3 mAOTTex = textureGrad(uV3AOThick, mUpUV, mUpGx, mUpGy).rgb;
         // Smooth analytical object-space regional chromophore matching the baked cool-neck & warm-clavicle tones (zero UV stripes!)
         float fbNeckCool = smoothstep(0.535, 0.578, vRest.y) * (1.0 - smoothstep(0.638, 0.666, vRest.y))
                          * (1.0 - smoothstep(0.072, 0.104, vRest.x));
         float fbClavY = 0.518 + 0.038 * clamp((abs(vRest.z) - 0.016) / 0.138, 0.0, 1.0);
         float fbClavWarm = exp(-pow2((vRest.y - fbClavY) / 0.026))
                          * smoothstep(0.008, 0.026, abs(vRest.z)) * (1.0 - smoothstep(0.145, 0.178, abs(vRest.z)))
                          * smoothstep(0.005, 0.048, vRest.x);
         vec3 mChromObj = vec3(-0.056, 0.020, 0.036) * fbNeckCool + vec3(0.064, -0.024, -0.016) * fbClavWarm;
         vec3 mChrom = mix(mChromTex, mChromObj, mThroatFallback);
         vec3 mAOT = mix(mAOTTex, vec3(0.92, mAOTTex.g, 0.36), mThroatFallback);
         mhr3CyclesAO = mix(1.0, clamp(mAOT.r, 0.40, 1.0), mUpMask);
         mhr3Thin = mUpMask * smoothstep(0.28, 0.85, mAOT.g);
         mhr3Sebum = mix(0.42, mAOT.b, mUpMask);

         // Zero-mean living chromophore variation (real regional temple/neck cool vs cheekbone/clavicle/ear warm, neutral lightness!)
         float chromGain = mUpMask * mix(1.35, 1.05, mhr3FaceDome);
         pigment *= (1.0 + mChrom * chromGain);

         // 2. Arm, Elbow, Wrist, Knuckle & Forearm living chromophores + anatomical roughness break
         float mArmSide = vRest.z < 0.0 ? -1.0 : 1.0;
         float mArmH = vArm.y;
         float mArmW = smoothstep(0.14, 0.68, vCut.z);
         float mArmCap = smoothstep(0.32, 0.50, mArmH);
         float mArmElb = 1.0 - smoothstep(0.0, 0.115, abs(mArmH - 0.230));
         vec2 mArmRad = vec2(vArm.x, mArmSide * vArm.z) - vec2(0.009 * mArmElb - 0.011 * mArmCap, 0.180 + 0.010 * mArmCap);
         float mArmAlong = (0.530 - mArmH + 0.049 * smoothstep(0.24, 0.56, mArmH)) / 0.580;
         float mAAng = atan(mArmRad.y, abs(mArmRad.x) < 1e-7 ? 1e-7 : mArmRad.x);
         float mAU = fract(mAAng * 0.159154943);

         // Short red extensor elbow area covering lateral epicondyle & olecranon cap (+4-5% R/G + slightly drier matte finish!)
         vec2 mArmDir = mArmRad / max(length(mArmRad), 1e-4);
         float elbExt = smoothstep(-0.32, 0.58, -0.50 * mArmDir.x + 0.86 * mArmDir.y);
         float elbTip = mArmW * exp(-pow2((mArmH - 0.232) / 0.036)) * elbExt;
         pigment *= mix(vec3(1.0), vec3(1.066, 0.962, 0.954), elbTip);

         // Dorsal knuckle heads warm rosy hemoglobin flush (+4-6% linear R/G across MCP & PIP joints!)
         vec3 mHandP = vec3(vArm.x, -vArm.y, mArmSide * vArm.z) * 1000.0;
         float mDorsalHand = mArmW * smoothstep(172.0, 192.0, mHandP.z) * smoothstep(82.0, 108.0, mHandP.y) * (1.0 - smoothstep(168.0, 192.0, mHandP.y));
         float mKnuckleBand = exp(-pow2((mHandP.y - 116.0) / 14.0)) + 0.72 * exp(-pow2((mHandP.y - 148.0) / 12.0));
         pigment *= mix(vec3(1.0), vec3(1.078, 0.968, 0.958), clamp(mDorsalHand * mKnuckleBand, 0.0, 1.0));

         // Subdued cooler olive-blue reflected undertone in shaded inner wrist & inner arm
         float innerArm = mArmW * smoothstep(0.05, 0.70, -mArmDir.y) * smoothstep(0.15, 0.92, mArmAlong);
         pigment *= mix(vec3(1.0), vec3(0.952, 1.012, 1.038), innerArm * 0.85);

         // One asymmetric branching forearm-to-wrist vein + delicate inner-wrist branch (restrained ~3-4% tonal + contour contrast!)
         float asymPhase = mArmSide * 0.55;
         float vMainU = fract(0.14 + 0.028 * sin(mArmAlong * 9.5 + 0.6 + asymPhase) + 0.045 * smoothstep(0.56, 0.90, mArmAlong));
         float vBrU = fract(vMainU - 0.065 * smoothstep(0.70, 0.92, mArmAlong) + 0.014 * sin(mArmAlong * 18.0 + asymPhase));
         float vInU = fract(0.82 + 0.025 * cos(mArmAlong * 11.0 - 0.5 - asymPhase) - 0.030 * smoothstep(0.62, 0.92, mArmAlong));
         float veinMain = exp(-pow2(mhr3WrapDiff(mAU, vMainU) / 0.0092)) * smoothstep(0.48, 0.56, mArmAlong) * (1.0 - smoothstep(0.90, 0.97, mArmAlong));
         float veinBr = exp(-pow2(mhr3WrapDiff(mAU, vBrU) / 0.0078)) * smoothstep(0.70, 0.76, mArmAlong) * (1.0 - smoothstep(0.90, 0.96, mArmAlong));
         float veinIn = exp(-pow2(mhr3WrapDiff(mAU, vInU) / 0.0086)) * smoothstep(0.56, 0.64, mArmAlong) * (1.0 - smoothstep(0.91, 0.97, mArmAlong));
         float veinMask = mArmW * clamp(veinMain * 0.95 + veinBr * 0.72 + veinIn * 0.82, 0.0, 1.0);
         // Restrained subdermal blue-green blood shift (clearly perceptible at 100%, never crayon blue!)
         pigment *= mix(vec3(1.0), vec3(0.895, 0.986, 1.046), veinMask);

         // Anatomical arm groove & extensor elbow roughness break (damps elbow brightness + breaks forearm tendon highlight!)
         float axY = 0.530 - mArmH;
         float deltIns = exp(-pow2((axY - 0.132) / 0.022)) * smoothstep(0.10, 0.65, mArmDir.y);
         float elbCrease = exp(-pow2((axY - 0.295) / 0.028));
         float tendBreak = smoothstep(0.66, 0.76, mArmAlong) * (1.0 - smoothstep(0.91, 0.98, mArmAlong)) * exp(-pow2(mhr3WrapDiff(mAU, 0.225) / 0.018));
         mhr3ArmGroove = mArmW * clamp(deltIns + 0.85 * elbCrease + 0.65 * elbTip + 0.55 * tendBreak + 0.45 * innerArm, 0.0, 1.0);
         rough = clamp(mix(rough, 0.54 + 0.07 * mhr3ArmGroove - 0.04 * (mhr3Sebum - 0.42), 0.74), 0.49, 0.66);

         // 3. Narrow graded contact AO right along draped-garments' real 3D rolled singlet binding!
         //    Singlet binding sits over vCut.x in [-1.5 mm, +8 mm]; bare skin outside is vCut.x in [-10 mm, 0 mm]
         float strapEdgeAO = 1.0 - 0.24 * smoothstep(-0.0105, -0.0004, vCut.x) * (1.0 - smoothstep(0.001, 0.006, vCut.x)) * smoothstep(0.20, 0.28, vRest.y);
         // Soft hairline contact shadow where feathered curls meet forehead/temples/nape
         float hairProx = smoothstep(0.778, 0.806, vRest.y) * smoothstep(-0.02, 0.04, vRest.x) * (1.0 - smoothstep(0.068, 0.085, abs(vRest.z)));
         float hairlineAO = 1.0 - 0.14 * hairProx;
         pigment *= strapEdgeAO * hairlineAO;

         // 4. Jimenez 2016 Multi-Bounce colored skin AO (chromatic warm shadows in jaw/concha/clavicle hollows!)
         float skinVis = clamp(vPoseVisibility * mix(1.0, mhr3CyclesAO, 0.48), 0.18, 1.0);
         vec3 skinAOCol = mhr3MultiBounceAO(skinVis, pigment);
         diffuseColor.rgb = pigment * skinAOCol;`
      )
      .replace(
        'normal=emboss(-vViewPosition,normal,bump);',
        `normal=emboss(-vViewPosition,normal,bump);
         {
           // 1. Apply 2K sculpted upper-body anatomy normal + visible macro-filtered micro-pores on head/ears/neck!
           //    Use smooth sculpted geometry + object-space micro-grain inside the curved throat/under-chin crease!
           float nUpSoft = 1.0 - mThroatFallback;
           float nUpW = mUpMask * mix(0.95, 0.52 + 0.42 * mMacro, mhr3FaceDome) * nUpSoft;
           if (nUpW > 0.01) {
             vec3 nUpTex = textureGrad(uV3UpperNormal, mUpUV, mUpGx, mUpGy).rgb;
             normal = mhr3PerturbNormal(normal, -vViewPosition, mUpGx, mUpGy, nUpTex, nUpW);
           }

           // 2. Apply 1K sculpted arm anatomy + subtle discrete vein normal on both arms!
           float mArmCov = mArmW * smoothstep(0.01, 0.12, mArmAlong) * (1.0 - smoothstep(0.84, 0.99, mArmAlong));
           if (mArmCov > 0.01) {
             vec2 mAUV = vec2(mAU, clamp(mArmAlong, 0.004, 0.996));
             vec2 mASlope = vec2(-mArmRad.y, mArmRad.x) * (0.159154943 / max(dot(mArmRad, mArmRad), 1e-6));
             vec2 mAGx = vec2(dot(mASlope, dFdx(mArmRad)), dFdx(mAUV.y));
             vec2 mAGy = vec2(dot(mASlope, dFdy(mArmRad)), dFdy(mAUV.y));
             vec3 nArmTex = textureGrad(uV3ArmNormal, mAUV, mAGx, mAGy).rgb;
             if (mArmSide < 0.0) nArmTex.x = 1.0 - nArmTex.x;
             normal = mhr3PerturbNormal(normal, -vViewPosition, mAGx, mAGy, nArmTex, (0.74 + 0.18 * mMacro) * mArmCov);
           }
         }`
      )
      // Preserve sculpted cranial planes, ears, clavicles & arm landmarks inside TRAMPED_HALL!
      // (v1 flattened 68% of red diffuse normal relief — reduce to realistic epidermal scatter!)
      .replace(
        'float extent=apertureRadius>0.?apertureRadius:mix(.34+.21*front,.30,competition);',
        'float extent=apertureRadius>0.?apertureRadius:mix(mix(.34+.21*front,.20+.09*front,skin),mix(.30,.20,skin),competition);'
      )
      .replace(
        'vec3 cosine=nl+(dot(smoothNormal,l)-nl)*skin*vec3(.68,.40,.27);',
        'vec3 cosine=nl+(dot(smoothNormal,l)-nl)*skin*vec3(.26,.12,.05);'
      )
      .replace(
        'light.directSpecular+=source.color*fresnel*(incident*ggx);',
        `light.directSpecular+=source.color*fresnel*(incident*ggx);
         if(skin>.05){
           // Subordinate sebum secondary lobe (~0.30 roughness, 5-10% weight on shoulders/crests, minimal on blank front!)
           float sebA=sqrt(min(1.,pow4(.30)+size2/(h2+size2)));
           float sebGGX=D_GGX(sebA,nh)*V_GGX_SmithCorrelated(sebA,incident,projectedView);
           float sebW=skin*mix(.045,.095,mhr3Sebum)*(1.0-0.55*mhr3ArmGroove)*mix(1.,.18,mhr3FaceDome);
           light.directSpecular+=source.color*F_Schlick(vec3(.024),.32,vh)*(incident*sebGGX*sebW);
         }`
      )
      .replace(
        'reflectedLight.directSpecular*=ao;',
        `reflectedLight.directSpecular*=ao;
         if (filmSkin > 0.05) {
           // Subordinate sebum IBL lobe (modulated by grooves & face dome -> zero oily plastic stripe!)
           float sebumGain = filmSkin * mix(0.045, 0.095, mhr3Sebum) * (1.0 - 0.55 * mhr3ArmGroove) * mix(1.0, 0.20, mhr3FaceDome);
           vec3 sharpEnv = hallLight(inverseTransformDirection(r, viewMatrix), 0.0);
           vec3 fSebum = EnvironmentBRDF(normal, geometryViewDir, vec3(0.024), 0.34, 0.30);
           reflectedLight.indirectSpecular += sharpEnv * fSebum * sebumGain * (ao * horizon * horizon);

           // Subtle warm peach vellus grazing sheen along athletic contours (jaw, deltoid, forearm)
           float vellus = pow(1.0 - saturate(dot(normal, geometryViewDir)), 4.2) * (0.45 + 0.55 * ao);
           reflectedLight.indirectDiffuse += room * vec3(0.95, 0.68, 0.50) * vellus * filmSkin * 0.045;

           // Modest warm red backlit ear & thin-tissue translucency (Cycles thickness map!)
           if (mhr3Thin > 0.02) {
             vec3 backDir = normalize(inverseTransformDirection(-geometryViewDir, viewMatrix));
             vec3 backLight = hallLight(backDir, 1.0);
             reflectedLight.indirectDiffuse += material.diffuseColor * vec3(1.0, 0.24, 0.07) * backLight * mhr3Thin * filmSkin * 0.22;
           }
         }`
      )
  }
  mat.needsUpdate = true

  // 2. Replace shipped plastic groom (`Film groom` / `Curls`) with 3-layer MHR-v3 lush curly hair!
  for (const oldName of ['Film groom', 'Curls', 'MHRV2ShortCurlHair', 'MHRV3LushHair']) {
    const oldObj = rig.joints.neck.getObjectByName(oldName)
    if (oldObj) {
      if (oldName === 'MHRV3LushHair') {
        rig.joints.neck.remove(oldObj)
      } else {
        oldObj.visible = false
      }
    }
  }

  const hairGroup = new THREE.Group()
  hairGroup.name = 'MHRV3LushHair'
  const parts = {}
  hairGltf.scene.traverse((c) => {
    if (c.isMesh) parts[c.name] = c
  })

  if (parts.MHRV3HairCap) {
    const capMesh = new THREE.Mesh(parts.MHRV3HairCap.geometry, createV3HairCapMaterial(body.uniforms))
    capMesh.name = 'MHRV3HairCap'
    capMesh.renderOrder = 2
    capMesh.frustumCulled = false
    hairGroup.add(capMesh)
  }

  if (parts.MHRV3HairCore) {
    const coreGeo = parts.MHRV3HairCore.geometry
    const coreMat = createV3HairCardMaterial(hairAlbedoAlpha, hairNormal, body.uniforms, {
      transparent: false,
      alphaTest: 0.42,
      roughness: 0.66,
      keyTag: 'core-opaque'
    })
    const coreMesh = new THREE.Mesh(coreGeo, coreMat)
    coreMesh.name = 'MHRV3HairCoreOpaque'
    coreMesh.castShadow = true
    coreMesh.receiveShadow = false
    coreMesh.frustumCulled = false
    coreMesh.customDepthMaterial = createHairDepthMaterial(hairAlbedoAlpha, 0.42)
    hairGroup.add(coreMesh)

    const coreSoftMat = createV3HairCardMaterial(hairAlbedoAlpha, hairNormal, body.uniforms, {
      transparent: true,
      alphaTest: 0.05,
      opacity: 0.86,
      roughness: 0.70,
      keyTag: 'core-soft'
    })
    const coreSoftMesh = new THREE.Mesh(coreGeo, coreSoftMat)
    coreSoftMesh.name = 'MHRV3HairCoreSoft'
    coreSoftMesh.renderOrder = 3
    coreSoftMesh.frustumCulled = false
    hairGroup.add(coreSoftMesh)
  }

  if (parts.MHRV3HairWisps) {
    const wispMat = createV3HairCardMaterial(hairAlbedoAlpha, hairNormal, body.uniforms, {
      transparent: true,
      alphaTest: 0.03,
      opacity: 0.88,
      roughness: 0.66,
      keyTag: 'wisps-silhouette'
    })
    const wispMesh = new THREE.Mesh(parts.MHRV3HairWisps.geometry, wispMat)
    wispMesh.name = 'MHRV3HairWisps'
    wispMesh.renderOrder = 4
    wispMesh.frustumCulled = false
    hairGroup.add(wispMesh)
  }

  if (parts.MHRV3Hairline) {
    const hlMat = createV3HairCardMaterial(hairAlbedoAlpha, hairNormal, body.uniforms, {
      transparent: true,
      alphaTest: 0.02,
      opacity: 0.56,
      roughness: 0.70,
      keyTag: 'wisps-hairline-soft'
    })
    const hlMesh = new THREE.Mesh(parts.MHRV3Hairline.geometry, hlMat)
    hlMesh.name = 'MHRV3Hairline'
    hlMesh.renderOrder = 4
    hlMesh.frustumCulled = false
    hairGroup.add(hlMesh)
  }

  rig.joints.neck.add(hairGroup)

  return {
    hairGroup,
    textures: {
      upperNormal,
      skinChromophore,
      aoThick,
      armNormal,
      hairAlbedoAlpha,
      hairNormal
    }
  }
}
