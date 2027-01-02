import * as THREE from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {castRig} from '../../web/visuals/rig.js'
import {appearance, shoulder} from '../../web/visuals/appearance.js'
import {fitLeotard} from '../../web/arenas/fabric.js'
import {gym as gymArena} from '../../web/arenas/catalog.js'
import {probeShader} from '../../web/visuals/radiance.js'
import {irradiance} from '../../web/film/irradiance.js'
import {response} from '../../web/film/sensor.js'

function loadTex(loader, url, {srgb = false, repeat = null, flipY = true} = {}) {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (tex) => {
        tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
        tex.flipY = flipY
        tex.anisotropy = 8
        if (repeat) {
          tex.wrapS = THREE.RepeatWrapping
          tex.wrapT = THREE.RepeatWrapping
          tex.repeat.set(repeat[0], repeat[1])
        } else {
          tex.wrapS = THREE.RepeatWrapping
          tex.wrapT = THREE.ClampToEdgeWrapping
        }
        tex.needsUpdate = true
        resolve(tex)
      },
      undefined,
      reject
    )
  })
}

async function loadArrayBuffer(url) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`)
  return res.arrayBuffer()
}

/**
 * Create a TRAMPED_HALL + recordedColour hair-card material so our tight athletic
 * Cycles-baked alpha hair cards match the exact gym lighting, roomBounce, and filmic
 * tone curve of shipped v1 (zero washed-out grey highlights, zero Playmobil cap!).
 */
function createHallHairCardMaterial(hairAlbedoAlpha, hairNormal, hallUniforms, {transparent = false, alphaTest = 0.40} = {}) {
  const mat = new THREE.MeshStandardMaterial({
    map: hairAlbedoAlpha,
    normalMap: hairNormal,
    normalScale: new THREE.Vector2(0.75, 0.75),
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: transparent ? 0.68 : 0.64,
    metalness: 0.0,
    transparent,
    depthWrite: !transparent,
    alphaTest,
    opacity: transparent ? 0.86 : 1.0
  })
  mat.customProgramCacheKey = () => `mhr-v2-hair-hall-v2-${transparent ? 'soft' : 'core'}`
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
           vec4 mhrHairBanks;`
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           // Deep rich espresso-brown hair pigment (removes grey-white card highlight dust!)
           diffuseColor.rgb *= vec3(0.62, 0.48, 0.38);`
        )
        .replace(
          '#include <lights_fragment_begin>',
          `vec2 mhrHPlace = cameraPosition.xy - (vViewPosition * mat3(viewMatrix)).xy;
           vec3 mhrHRoom = roomBounce(inverseTransformDirection(normal, viewMatrix), mhrHPlace, mhrHairBanks);
           #include <lights_fragment_begin>
           // Warm dark-chestnut hair dielectric reflectance (never cool white plastic specular!)
           material.specularColor = vec3(0.020, 0.014, 0.010);`
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           {
             // Match Tramped's gym indirect bounce & warm subtle chestnut cuticle glint
             reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, material.diffuseColor * mhrHRoom, 0.70);
             vec3 rHair = reflect(-geometryViewDir, normal);
             vec3 envHair = hallLight(inverseTransformDirection(rHair, viewMatrix), 1.0);
             float fresH = pow(1.0 - saturate(dot(normal, geometryViewDir)), 3.0);
             reflectedLight.indirectSpecular += envHair * (0.010 + 0.026 * fresH) * vec3(0.85, 0.56, 0.34);
           }`
        )
        .replace('#include <opaque_fragment>', shoulder + '\n#include <opaque_fragment>\n')
  }
  return mat
}

function createHallHairCapMaterial(hallUniforms) {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    roughness: 0.82,
    metalness: 0.0
  })
  mat.customProgramCacheKey = () => 'mhr-v2-haircap-hall'
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, hallUniforms)
    shader.fragmentShader =
      '#define TRAMPED_HALL\n' +
      probeShader +
      irradiance +
      response +
      shader.fragmentShader
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           {
             vec4 cb;
             vec2 hp = cameraPosition.xy - (vViewPosition * mat3(viewMatrix)).xy;
             vec3 hr = roomBounce(inverseTransformDirection(normal, viewMatrix), hp, cb);
             reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, material.diffuseColor * hr, 0.68);
           }`
        )
        .replace('#include <opaque_fragment>', shoulder + '\n#include <opaque_fragment>\n')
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

const MHR_V2_FRAG_PARS = /* glsl */ `
  uniform sampler2D uUpperNormal;
  uniform sampler2D uUpperDetail;
  uniform sampler2D uUpperAOThick;
  uniform sampler2D uArmNormal;
  uniform sampler2D uJerseyNor;
  uniform sampler2D uSatinNor;
  uniform sampler2D uKnitNor;

  float mhrCyclesAO;
  float mhrThin;
  float mhrSebum;
  float mhrFaceDome;

  // Jimenez 2016 Multi-Bounce Colored AO: keeps skin crevices warm & living instead of grey-brown mud!
  vec3 mhrMultiBounceAO(float vis, vec3 alb) {
    vec3 a =  2.0404 * alb - 0.3324;
    vec3 b = -4.7951 * alb + 0.6417;
    vec3 c =  2.7552 * alb + 0.6903;
    return max(vec3(vis), ((vis * a + b) * vis + c) * vis);
  }

  // Exact tangent-space normal perturbation from analytical UV gradients (zero atan seam artifacts!)
  vec3 mhrPerturbNormal(vec3 N, vec3 viewPos, vec2 dUvDx, vec2 dUvDy, vec3 nTex, float strength) {
    vec3 dp1 = dFdx(viewPos);
    vec3 dp2 = dFdy(viewPos);
    vec3 dp2perp = cross(dp2, N);
    vec3 dp1perp = cross(N, dp1);
    vec3 T = dp2perp * dUvDx.x + dp1perp * dUvDy.x;
    vec3 B = dp2perp * dUvDx.y + dp1perp * dUvDy.y;
    float invMax = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-10));
    T *= invMax;
    B *= invMax;
    vec3 mapN = vec3((nTex.xy * 2.0 - 1.0) * strength, max(0.15, nTex.z * 2.0 - 1.0));
    return normalize(T * mapN.x + B * mapN.y + N * mapN.z);
  }
`

/**
 * Upgrade Tramped's EXACT shipped male MHR gymnast (`male.bin`, `castRig('male')`,
 * `createPalette`, `fitShoulders`, `grip.js`, `TRAMPED_HALL`, `recordedColour`) in-place:
 *   - 100% identical pose shapes (Deep Tuck, Pike, 180° Takeoff, Standing, Seat Drop)
 *   - 100% identical deep midnight-navy singlet, white satin trousers & gym color saturation
 *   - Subtle athletic anatomical sculpt + conforming +1.5 mm physical garment hem steps
 *   - Real 2K Cycles-baked sculpted neck/clavicle/ear/arm normals + zero-mean dermal pores across faceless head
 *   - Tight athletic short-curl Cycles alpha hair cards replacing v1's molded Playmobil cap
 *   - Jimenez Multi-Bounce colored skin AO + restrained dual-lobe sebum specular + backlit ear translucency
 */
export async function createMHRV2Gymnast(assetBase = './mhr-v2-assets', frameGetter) {
  const gltfLoader = new GLTFLoader()
  const texLoader = new THREE.TextureLoader()
  const tBase = `${assetBase}/textures`

  const [
    v2Body,
    sculptBuf,
    hairGltf,
    upperNormal,
    upperDetail,
    upperAOThick,
    armNormal,
    jerseyNor,
    satinNor,
    knitNor,
    hairAlbedoAlpha,
    hairNormal
  ] = await Promise.all([
    appearance('male'),
    loadArrayBuffer(`${assetBase}/mhr_sculpt_delta.bin`),
    gltfLoader.loadAsync(`${assetBase}/mhr_hair.glb`),
    loadTex(texLoader, `${tBase}/mhr_upper_normal.jpg`, {srgb: false, flipY: true}),
    loadTex(texLoader, `${tBase}/mhr_upper_detail.jpg`, {srgb: false, flipY: true}),
    loadTex(texLoader, `${tBase}/mhr_upper_aothick.jpg`, {srgb: false, flipY: true}),
    loadTex(texLoader, `${tBase}/mhr_arm_normal.jpg`, {srgb: false, flipY: true}),
    loadTex(texLoader, `${tBase}/jersey_nor.jpg`, {srgb: false, repeat: [1, 1], flipY: true}),
    loadTex(texLoader, `${tBase}/satin_nor.jpg`, {srgb: false, repeat: [1, 1], flipY: true}),
    loadTex(texLoader, `${tBase}/knit_nor.jpg`, {srgb: false, repeat: [1, 1], flipY: true}),
    loadTex(texLoader, `${tBase}/hair_albedo_alpha.png`, {srgb: true, flipY: false}),
    loadTex(texLoader, `${tBase}/hair_normal.png`, {srgb: false, flipY: false})
  ])
  jerseyNor.wrapS = jerseyNor.wrapT = THREE.RepeatWrapping
  satinNor.wrapS = satinNor.wrapT = THREE.RepeatWrapping
  knitNor.wrapS = knitNor.wrapT = THREE.RepeatWrapping
  hairAlbedoAlpha.wrapS = hairAlbedoAlpha.wrapT = THREE.ClampToEdgeWrapping
  hairNormal.wrapS = hairNormal.wrapT = THREE.ClampToEdgeWrapping

  // Mount EXACT untouched shipped male rig + appearance + gymArena kit!
  const rig = castRig('male')
  const dress = fitLeotard(rig)
  const fitted = v2Body.fit(rig, frameGetter)
  dress(gymArena)

  // 1. Preserve exact un-sculpted `aBaseRest` for v1's cut/complexion/drape charts,
  //    then apply subtle athletic musculature & conforming +1.5 mm garment hem steps onto `position`!
  const subject = rig.castSurface
  const geo = subject.geometry
  const posAttr = geo.attributes.position
  const origPos = new Float32Array(posAttr.array)
  geo.setAttribute('aBaseRest', new THREE.BufferAttribute(origPos, 3))

  const deltaQ = new Int16Array(sculptBuf)
  if (deltaQ.length === posAttr.array.length) {
    const arr = posAttr.array
    for (let i = 0; i < arr.length; i++) {
      arr[i] += deltaQ[i] / 12000.0
    }
    posAttr.needsUpdate = true
    geo.computeVertexNormals()
  }

  // 2. Patch `subject.material` cleanly ON TOP OF appearance.js's TRAMPED_HALL shader!
  const mat = subject.material
  const origCompile = mat.onBeforeCompile
  const origKey = mat.customProgramCacheKey?.bind(mat)
  mat.customProgramCacheKey = () => `${origKey ? origKey() : 'cast'}-mhr-v2-photoreal-c`
  mat.onBeforeCompile = function (shader, renderer) {
    origCompile.call(this, shader, renderer)
    Object.assign(shader.uniforms, {
      uUpperNormal: {value: upperNormal},
      uUpperDetail: {value: upperDetail},
      uUpperAOThick: {value: upperAOThick},
      uArmNormal: {value: armNormal},
      uJerseyNor: {value: jerseyNor},
      uSatinNor: {value: satinNor},
      uKnitNor: {value: knitNor}
    })

    // Vertex: keep exact un-sculpted `aBaseRest` for vRest/vArm/vLeg while posing the sculpted surface!
    shader.vertexShader = shader.vertexShader
      .replace('attribute vec4 cut,shadeA,shadeB,shadeC;', 'attribute vec3 aBaseRest;\nattribute vec4 cut,shadeA,shadeB,shadeC;')
      .replace(
        `vRest=position;\n  float lateral=position.z<0.?-1.:1.;\n  vArm=unspread(position,vec2(.53,.188*lateral),radians(36.)*lateral);\n  vLeg=unspread(position,vec2(0.,.078*lateral),radians(7.)*lateral);`,
        `vRest=aBaseRest;\n  float lateral=aBaseRest.z<0.?-1.:1.;\n  vArm=unspread(aBaseRest,vec2(.53,.188*lateral),radians(36.)*lateral);\n  vLeg=unspread(aBaseRest,vec2(0.,.078*lateral),radians(7.)*lateral);`
      )

    // Fragment:
    //  (a) Fix v1's Poreless Head Bug (`body=1.-smoothstep(.611,.667,vRest.y)` -> full detail across head!)
    //  (b) Inject 2K Cycles-baked upper-body anatomy normal + zero-mean dermal detail + AO/thickness
    //  (c) Inject 1K arm anatomy normal + Poly Haven micro-weave normals + conforming strap contact shadow
    //  (d) Upgrade skin AO to Jimenez Multi-Bounce + restrained sebum lobe-0 specular + backlit ear glow!
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + MHR_V2_FRAG_PARS)
      .replace(
        'float body=1.-smoothstep(.611,.667,vRest.y);',
        'float neckBand=1.-smoothstep(.611,.667,vRest.y);\n    float body=1.0;'
      )
      .replace(
        'base-=neck*body*vec3(.031,.020,.014);',
        'base-=neck*neckBand*vec3(.028,.018,.012);'
      )
      .replace(
        'diffuseColor.rgb=pigment*vPoseVisibility;',
        `// Seamless analytical upper-body cylindrical UV matching build_mhr_v2.py upper_chart_uv
         // u=0.5 = FRONT face/neck/chest (100% continuous!), u=0/1 = back seam under hair!
         vec2 mUpCyl = vec2(vRest.x, vRest.z);
         float mUpAng = atan(mUpCyl.y, abs(mUpCyl.x) < 1e-6 ? 1e-6 : mUpCyl.x);
         vec2 mUpUV = vec2(fract(mUpAng * 0.159154943 + 0.5), clamp((vRest.y - 0.30) / 0.60, 0.004, 0.996));
         vec2 mUpSlope = vec2(-mUpCyl.y, mUpCyl.x) * (0.159154943 / max(dot(mUpCyl, mUpCyl), 1e-6));
         vec2 mUpGx = vec2(dot(mUpSlope, dFdx(mUpCyl)), dFdx(mUpUV.y));
         vec2 mUpGy = vec2(dot(mUpSlope, dFdy(mUpCyl)), dFdy(mUpUV.y));
         float mUpMask = smoothstep(0.32, 0.42, vRest.y) * (1.0 - smoothstep(0.22, 0.62, vCut.z));

         // Blank anterior facial dome mask (keeps faceless shield velvety matte-satin, zero oily shine!)
         mhrFaceDome = smoothstep(0.665, 0.705, vRest.y) * (1.0 - smoothstep(0.805, 0.845, vRest.y))
                     * smoothstep(0.015, 0.055, vRest.x) * (1.0 - smoothstep(0.052, 0.072, abs(vRest.z)));

         vec3 mUpDetail = textureGrad(uUpperDetail, mUpUV, mUpGx, mUpGy).rgb - 0.5;
         vec3 mUpAOT = textureGrad(uUpperAOThick, mUpUV, mUpGx, mUpGy).rgb;
         mhrCyclesAO = mix(1.0, clamp(mUpAOT.r, 0.42, 1.0), mUpMask);
         mhrThin = mUpMask * smoothstep(0.26, 0.86, mUpAOT.g);
         mhrSebum = mix(0.55, mUpAOT.b, mUpMask);

         // Illumination-free zero-mean dermal pores & micro-variation across head/neck/collarbones (0 color drift!)
         float detailAmt = castSkin * mUpMask * mix(0.48, 0.30, mhrFaceDome);
         pigment *= (1.0 + mUpDetail * detailAmt);

         // Conforming physical garment contact shadows on skin STRICTLY within 7 mm outside the singlet edge
         // (vCut.x is negative on bare skin and 0 at the singlet edge -> smoothstep(-0.007, -0.0003, vCut.x) = 1 at edge, 0 away!)
         float strapEdgeAO = 1.0 - 0.30 * castSkin * smoothstep(-0.0075, -0.0003, vCut.x) * smoothstep(0.20, 0.28, vRest.y);
         float beltDist = 0.9945 * (0.141 - (vRest.y + 0.105 * vRest.x - 0.010 * vRest.z));
         float waistCreaseAO = 1.0 - 0.22 * garment * (1.0 - trousers) * smoothstep(-0.008, -0.0003, beltDist);
         pigment *= strapEdgeAO * waistCreaseAO;

         // Jimenez Multi-Bounce colored skin AO (keeps neck/chin/collarbone/armpit shadows warm & living without darkening!)
         float skinVis = clamp(vPoseVisibility * mix(1.0, mhrCyclesAO, 0.45), 0.18, 1.0);
         vec3 skinAOCol = mhrMultiBounceAO(skinVis, pigment);
         diffuseColor.rgb = mix(pigment * vPoseVisibility, pigment * skinAOCol, castSkin);`
      )
      .replace(
        'normal=emboss(-vViewPosition,normal,bump);',
        `normal=emboss(-vViewPosition,normal,bump);
         {
           // 1. Apply 2K Cycles-baked sculpted neck/clavicle/ear/shoulder anatomy normal + pores on head!
           float nUpW = castSkin * mUpMask * mix(1.05, 0.45, mhrFaceDome);
           if (nUpW > 0.01) {
             vec3 nUpTex = textureGrad(uUpperNormal, mUpUV, mUpGx, mUpGy).rgb;
             normal = mhrPerturbNormal(normal, -vViewPosition, mUpGx, mUpGy, nUpTex, nUpW);
           }

           // 2. Apply 1K Cycles-baked sculpted deltoid/bicep/vein/tendon normal on both arms (skin.js exact arm UV!)
           float mArmSide = vRest.z < 0.0 ? -1.0 : 1.0;
           float mArmH = vArm.y;
           float mArmCap = smoothstep(0.32, 0.50, mArmH);
           float mArmElb = 1.0 - smoothstep(0.0, 0.115, abs(mArmH - 0.230));
           vec2 mArmRad = vec2(vArm.x, mArmSide * vArm.z) - vec2(0.009 * mArmElb - 0.011 * mArmCap, 0.180 + 0.010 * mArmCap);
           float mArmAlong = (0.530 - mArmH + 0.049 * smoothstep(mArmH, 0.24, 0.56)) / 0.580;
           float mArmCov = castSkin * smoothstep(0.14, 0.72, vCut.z) * smoothstep(0.01, 0.12, mArmAlong) * (1.0 - smoothstep(0.84, 0.99, mArmAlong));
           if (mArmCov > 0.01) {
             float mAAng = atan(mArmRad.y, abs(mArmRad.x) < 1e-7 ? 1e-7 : mArmRad.x);
             vec2 mAUV = vec2(fract(mAAng * 0.159154943), clamp(mArmAlong, 0.004, 0.996));
             vec2 mASlope = vec2(-mArmRad.y, mArmRad.x) * (0.159154943 / max(dot(mArmRad, mArmRad), 1e-6));
             vec2 mAGx = vec2(dot(mASlope, dFdx(mArmRad)), dFdx(mAUV.y));
             vec2 mAGy = vec2(dot(mASlope, dFdy(mArmRad)), dFdy(mAUV.y));
             vec3 nArmTex = textureGrad(uArmNormal, mAUV, mAGx, mAGy).rgb;
             if (mArmSide < 0.0) nArmTex.x = 1.0 - nArmTex.x;
             normal = mhrPerturbNormal(normal, -vViewPosition, mAGx, mAGy, nArmTex, 0.92 * mArmCov);
           }

           // 3. Subtle photoscanned Poly Haven micro-weave normal on Singlet, Trousers & Socks (zero color shift!)
           if (garment > 0.05 || stocking > 0.05) {
             vec2 fUV = vec2(vRest.z * 9.5 + vRest.x * 4.5, vRest.y * 9.5);
             vec2 fGx = dFdx(fUV), fGy = dFdy(fUV);
             vec3 fNor = trousers > 0.5
               ? textureGrad(uSatinNor, fUV * 1.4, fGx * 1.4, fGy * 1.4).rgb
               : (stocking > 0.5
                   ? textureGrad(uKnitNor, fUV * 0.85, fGx * 0.85, fGy * 0.85).rgb
                   : textureGrad(uJerseyNor, fUV * 1.6, fGx * 1.6, fGy * 1.6).rgb);
             float fStr = trousers > 0.5 ? 0.16 : (stocking > 0.5 ? 0.24 : 0.22);
             normal = mhrPerturbNormal(normal, -vViewPosition, fGx, fGy, fNor, fStr * max(garment, stocking));
           }
         }`
      )
      // Preserve sculpted normal-map relief & add crisp dual-lobe sebum specular inside TRAMPED_HALL!
      // (v1 threw away 68% of red diffuse normal relief & blurred over 0.55 rad, flattening muscle/clavicle depth!)
      .replace(
        'float extent=apertureRadius>0.?apertureRadius:mix(.34+.21*front,.30,competition);',
        'float extent=apertureRadius>0.?apertureRadius:mix(mix(.34+.21*front,.18+.08*front,skin),mix(.30,.18,skin),competition);'
      )
      .replace(
        'vec3 cosine=nl+(dot(smoothNormal,l)-nl)*skin*vec3(.68,.40,.27);',
        'vec3 cosine=nl+(dot(smoothNormal,l)-nl)*skin*vec3(.24,.11,.05);'
      )
      .replace(
        'light.directSpecular+=source.color*fresnel*(incident*ggx);',
        `light.directSpecular+=source.color*fresnel*(incident*ggx);
         if(skin>.05){
           // Soft, natural living-skin sebum sheen (matches arms.png — velvety athletic skin, zero sweaty oil!)
           float sebA=sqrt(min(1.,pow4(.32)+size2/(h2+size2)));
           float sebGGX=D_GGX(sebA,nh)*V_GGX_SmithCorrelated(sebA,incident,projectedView);
           float sebW=skin*mix(.055,.11,mhrSebum)*mix(1.,.22,mhrFaceDome);
           light.directSpecular+=source.color*F_Schlick(vec3(.026),.34,vh)*(incident*sebGGX*sebW);
         }`
      )
      .replace(
        'reflectedLight.directSpecular*=ao;',
        `reflectedLight.directSpecular*=ao;
         // Subtle Dual-Lobe Sebum IBL (lightAtlas Lobe 0) + Backlit Ear Translucency!
         if (filmSkin > 0.05) {
           float sebumGain = filmSkin * mix(0.06, 0.13, mhrSebum) * mix(1.0, 0.25, mhrFaceDome);
           vec3 sharpEnv = hallLight(inverseTransformDirection(r, viewMatrix), 0.0);
           vec3 fSebum = EnvironmentBRDF(normal, geometryViewDir, vec3(0.026), 0.38, 0.30);
           reflectedLight.indirectSpecular += sharpEnv * fSebum * sebumGain * (ao * horizon * horizon);

           // Warm subtle backlit ear & thin-tissue translucency (Cycles thickness map!)
           if (mhrThin > 0.02) {
             vec3 backDir = normalize(inverseTransformDirection(-geometryViewDir, viewMatrix));
             vec3 backLight = hallLight(backDir, 1.0);
             reflectedLight.indirectDiffuse += material.diffuseColor * vec3(1.0, 0.26, 0.08) * backLight * mhrThin * filmSkin * 0.24;
           }
         }`
      )
  }
  mat.needsUpdate = true

  // 3. Replace ONLY v1's plastic Playmobil hair (`Film groom`) with our tight athletic
  //    short-curl Cycles alpha hair cards mounted directly on `rig.joints.neck`!
  const oldHair = rig.joints.neck.getObjectByName('Film groom')
  if (oldHair) oldHair.visible = false

  const hairGroup = new THREE.Group()
  hairGroup.name = 'MHRV2ShortCurlHair'
  const hairParts = {}
  hairGltf.scene.traverse((c) => {
    if (c.isMesh) hairParts[c.name] = c
  })

  if (hairParts.MHRHairCap) {
    const capMesh = new THREE.Mesh(hairParts.MHRHairCap.geometry, createHallHairCapMaterial(v2Body.uniforms))
    capMesh.name = 'MHRHairCap'
    capMesh.renderOrder = 2
    capMesh.frustumCulled = false
    hairGroup.add(capMesh)
  }
  if (hairParts.MHRHairCards) {
    const geoH = hairParts.MHRHairCards.geometry
    const coreMat = createHallHairCardMaterial(hairAlbedoAlpha, hairNormal, v2Body.uniforms, {
      transparent: false,
      alphaTest: 0.40
    })
    const coreMesh = new THREE.Mesh(geoH, coreMat)
    coreMesh.name = 'MHRHairCardsCore'
    coreMesh.castShadow = true
    coreMesh.receiveShadow = true
    coreMesh.frustumCulled = false
    coreMesh.customDepthMaterial = createHairDepthMaterial(hairAlbedoAlpha, 0.40)
    hairGroup.add(coreMesh)

    const softMat = createHallHairCardMaterial(hairAlbedoAlpha, hairNormal, v2Body.uniforms, {
      transparent: true,
      alphaTest: 0.04
    })
    const softMesh = new THREE.Mesh(geoH, softMat)
    softMesh.name = 'MHRHairCardsSoft'
    softMesh.renderOrder = 3
    softMesh.frustumCulled = false
    hairGroup.add(softMesh)
  }

  rig.joints.neck.add(hairGroup)
  return {rig, body: v2Body, fitted}
}
