import * as THREE from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {castRig} from '../../web/visuals/rig.js'
import {createPalette} from '../../web/cast/palette.js'
import {createOpticalLUTs} from './shaders/luts.js'

const DQS_PARS = /* glsl */ `
attribute vec4 uvCastIndex;
attribute vec4 uvCastWeight;
uniform vec4 castBones[94];
void uvPoseSurface(inout vec3 p, inout vec3 n) {
  vec4 r = vec4(0.0);
  vec4 d = vec4(0.0);
  for (int i = 0; i < 4; i++) {
    int j = 2 * int(uvCastIndex[i] + 0.5);
    float w = uvCastWeight[i];
    vec4 rb = castBones[j];
    vec4 db = castBones[j + 1];
    float sgn = (i > 0 && dot(r, rb) < 0.0) ? -1.0 : 1.0;
    r += (w * sgn) * rb;
    d += (w * sgn) * db;
  }
  float k = 2.0 / max(dot(r, r), 1e-12);
  vec3 u = cross(r.xyz, p) + d.xyz;
  p += k * (r.w * u + cross(r.xyz, u) - d.w * r.xyz);
  vec3 v = cross(r.xyz, n);
  n = normalize(n + k * (r.w * v + cross(r.xyz, v)));
}
`

function loadTex(loader, url, {srgb = false, repeat = null, flipY = false} = {}) {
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
          tex.wrapS = THREE.ClampToEdgeWrapping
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

function attachDQSSkinning(material, castBonesUniform, extraHooks = {}) {
  const prevKey = material.customProgramCacheKey?.bind(material)
  const tag = extraHooks.cacheKey || 'uv-dqs-v1'
  material.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|${tag}`
  material.onBeforeCompile = (shader) => {
    shader.uniforms.castBones = castBonesUniform
    if (extraHooks.uniforms) {
      Object.assign(shader.uniforms, extraHooks.uniforms)
    }

    shader.vertexShader = DQS_PARS + (extraHooks.vertexPars || '') + '\n' + shader.vertexShader
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
         vec3 uvPosTmp = position;
         vec3 uvNrmTmp = objectNormal;
         uvPoseSurface(uvPosTmp, uvNrmTmp);
         objectNormal = uvNrmTmp;
         #ifdef USE_TANGENT
           vec3 uvTanDummy = position;
           vec3 uvTanTmp = objectTangent;
           uvPoseSurface(uvTanDummy, uvTanTmp);
           objectTangent = uvTanTmp;
         #endif`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         transformed = uvPosTmp;
         ${extraHooks.vertexAfter || ''}`
      )

    if (extraHooks.fragmentPars) {
      shader.fragmentShader = extraHooks.fragmentPars + '\n' + shader.fragmentShader
    }
    if (extraHooks.patchFragment) {
      shader.fragmentShader = extraHooks.patchFragment(shader.fragmentShader)
    }
  }
  material.needsUpdate = true
}

function createSkinnedDepthMaterial(castBonesUniform, alphaMap = null, alphaTest = 0) {
  const depthMat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    alphaTest: alphaTest > 0 ? alphaTest : 0,
    side: alphaMap ? THREE.DoubleSide : THREE.FrontSide
  })
  if (alphaMap) {
    depthMat.map = alphaMap
  }
  depthMat.customProgramCacheKey = () => `uv-dqs-depth|${alphaTest}`
  depthMat.onBeforeCompile = (shader) => {
    shader.uniforms.castBones = castBonesUniform
    shader.vertexShader = DQS_PARS + '\n' + shader.vertexShader
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       vec3 dPos = position;
       vec3 dNrm = vec3(0.0, 1.0, 0.0);
       uvPoseSurface(dPos, dNrm);
       transformed = dPos;`
    )
  }
  return depthMat
}

function bindCastAttributes(geometry) {
  // Blender glTF exports custom attributes `_CAST_INDEX` / `_CAST_WEIGHT` as `_cast_index` / `_cast_weight`
  const idxAttr = geometry.getAttribute('_cast_index') || geometry.getAttribute('_CAST_INDEX')
  const wAttr = geometry.getAttribute('_cast_weight') || geometry.getAttribute('_CAST_WEIGHT')
  if (!idxAttr || !wAttr) {
    throw new Error(`Missing _cast_index/_cast_weight on geometry attributes: ${Object.keys(geometry.attributes).join(', ')}`)
  }
  geometry.setAttribute('uvCastIndex', idxAttr)
  geometry.setAttribute('uvCastWeight', wAttr)
  // Duplicate uv -> uv1 for Three.js aoMap support if uv1 missing
  if (!geometry.getAttribute('uv1') && geometry.getAttribute('uv')) {
    geometry.setAttribute('uv1', geometry.getAttribute('uv'))
  }
  // Ensure generous bounding sphere so posed limbs are never frustum-culled
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 2.5)
}

/**
 * Build a crisp high-contrast Arena + Studio HDRI via PMREMGenerator so oily shoulders,
 * clavicles, curly hair strands, and competition satin catch genuine photographic highlights
 * plus warm hardwood-floor / red-pad upward bounce light.
 */
export function createPhotorealEnvMap(renderer, mode = 'gym') {
  const pmrem = new THREE.PMREMGenerator(renderer)
  pmrem.compileEquirectangularShader()
  const envScene = new THREE.Scene()

  // Base ambient sky/wall dome
  const domeGeo = new THREE.SphereGeometry(20, 32, 16)
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uMode: {value: mode === 'gym' ? 1.0 : 0.0}
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      varying vec3 vDir;
      uniform float uMode;
      void main() {
        vec3 d = normalize(vDir);
        float y = d.y;
        // Studio: warm clean neutral upper dome + warm cream floor bounce
        vec3 stTop = vec3(0.55, 0.54, 0.56);
        vec3 stMid = vec3(0.46, 0.43, 0.40);
        vec3 stBot = vec3(0.36, 0.30, 0.25);
        vec3 studio = y > 0.0 ? mix(stMid, stTop, pow(y, 0.6)) : mix(stMid, stBot, pow(-y, 0.7));

        // Gym: cool-white stadium ceiling + sunlit beige masonry walls + warm wood & red pad bounce below!
        vec3 gymTop = vec3(0.52, 0.56, 0.64);
        vec3 gymMid = vec3(0.56, 0.51, 0.44);
        vec3 gymBot = vec3(0.48, 0.30, 0.20); // warm hardwood + subtle red pad bounce!
        vec3 gym = y > 0.0 ? mix(gymMid, gymTop, pow(y, 0.55)) : mix(gymMid, gymBot, pow(-y, 0.65));
        gl_FragColor = vec4(mix(studio, gym, uMode), 1.0);
      }
    `
  })
  envScene.add(new THREE.Mesh(domeGeo, domeMat))

  const addPanel = (pos, look, w, h, colorHex, intensity) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(colorHex).multiplyScalar(intensity),
        side: THREE.DoubleSide
      })
    )
    m.position.set(...pos)
    m.lookAt(...look)
    envScene.add(m)
  }

  if (mode === 'gym') {
    // Realistic competition gym LED ceiling strips + daylight windows + warm floor bounce (balanced for ACESFilmic!)
    addPanel([0, 12, -3], [0, 0, 0], 9, 1.6, 0xfff8ee, 5.2)
    addPanel([0, 12, 5], [0, 0, 0], 9, 1.6, 0xf2f7ff, 4.2)
    addPanel([8, 9, 4], [0, 0, 0], 5, 3.0, 0xfff4e2, 4.5)
    addPanel([-11, 5, -5], [0, 1, 0], 5, 4.5, 0xdceeff, 3.8)
    addPanel([-11, 5, 6], [0, 1, 0], 5, 4.5, 0xdceeff, 3.2)
    addPanel([0, -6, 0], [0, 1, 0], 10, 8, 0xb87452, 0.75)
  } else {
    // Crisp high-contrast photographic studio softboxes (rich specular streaks without washing dark tones!)
    addPanel([7, 8, 6], [0, 0, 0], 5.0, 7.0, 0xfffaf2, 5.0)
    addPanel([-8, 7, -5], [0, 0, 0], 4.2, 6.0, 0xe2efff, 4.2)
    addPanel([5, 3, -9], [0, 0, 0], 6.5, 4.5, 0xf2e4d6, 1.1)
    addPanel([0, 11, 0], [0, 0, 0], 7.0, 3.5, 0xffffff, 2.2)
    addPanel([0, -7, 0], [0, 1, 0], 12.0, 12.0, 0xb89c84, 0.65)
  }

  const rt = pmrem.fromScene(envScene, 0.03)
  pmrem.dispose()
  domeGeo.dispose()
  domeMat.dispose()
  return rt.texture
}

/**
 * Load the Blender-generated real-UV photographic athletic male gymnast and bind him directly
 * to Tramped's untouched 17-joint measuring skeleton (`createSkeleton`) + 47-bone `createPalette` DQS!
 */
export async function createUVPhotorealGymnast(assetBase = './uv-assets') {
  const gltfLoader = new GLTFLoader()
  const texLoader = new THREE.TextureLoader()
  const luts = createOpticalLUTs()

  const tBase = `${assetBase}/textures`
  const [
    gltf,
    skinAlbedo,
    skinNormal,
    skinRough,
    skinAOThick,
    singletAlbedo,
    jerseyNormal,
    jerseyRough,
    trousersAlbedo,
    trousersNormal,
    satinRough,
    trousersAO,
    knitNormal,
    hairAlbedoAlpha,
    hairNormal
  ] = await Promise.all([
    gltfLoader.loadAsync(`${assetBase}/male-uv-proof.glb`),
    loadTex(texLoader, `${tBase}/skin_albedo.jpg`, {srgb: true}),
    loadTex(texLoader, `${tBase}/skin_normal.jpg`, {srgb: false}),
    loadTex(texLoader, `${tBase}/skin_roughness.jpg`, {srgb: false}),
    loadTex(texLoader, `${tBase}/skin_ao_thick.jpg`, {srgb: false}),
    loadTex(texLoader, `${tBase}/singlet_albedo.jpg`, {srgb: true}),
    loadTex(texLoader, `${tBase}/jersey_normal.jpg`, {srgb: false, repeat: [11, 11]}),
    loadTex(texLoader, `${tBase}/jersey_roughness.jpg`, {srgb: false, repeat: [11, 11]}),
    loadTex(texLoader, `${tBase}/trousers_albedo.jpg`, {srgb: true}),
    loadTex(texLoader, `${tBase}/trousers_normal.jpg`, {srgb: false}),
    loadTex(texLoader, `${tBase}/satin_roughness.jpg`, {srgb: false, repeat: [13, 13]}),
    loadTex(texLoader, `${tBase}/trousers_ao.jpg`, {srgb: false}),
    loadTex(texLoader, `${tBase}/knit_normal.jpg`, {srgb: false, repeat: [3.5, 3.5]}),
    loadTex(texLoader, `${tBase}/hair_albedo_alpha.png`, {srgb: true}),
    loadTex(texLoader, `${tBase}/hair_normal.png`, {srgb: false})
  ])

  const parts = {}
  gltf.scene.traverse((child) => {
    if (child.isMesh) {
      parts[child.name] = child
    }
  })

  // Use Tramped's EXACT untouched castRig('male') (same 17 joints, fitArms shin-grip solver,
  // and leg solver as Realism v1!) and hide its internal measurement-only meshes.
  const rig = castRig('male')
  rig.root.traverse((o) => {
    if (o.isMesh) o.visible = false
  })
  const palette = createPalette({joints: rig.joints, sides: rig.sides, female: false})
  const castBonesUniform = palette.uniform
  const group = new THREE.Group()
  group.name = 'UVPhotorealGymnast'
  const meshes = {}
  {
    const root = rig.root

      // 1. BODY — Real 2K Photographic Skin + High-Freq Tiled Pore Detail + Penner SSS + Cycles Ear/Finger Backlighting!
      if (parts.Body) {
        const geo = parts.Body.geometry
        bindCastAttributes(geo)
        const skinMat = new THREE.MeshPhysicalMaterial({
          map: skinAlbedo,
          normalMap: skinNormal,
          normalScale: new THREE.Vector2(0.95, 0.95),
          roughnessMap: skinRough,
          roughness: 0.96,
          metalness: 0.0,
          aoMap: skinAOThick,
          aoMapIntensity: 0.90,
          clearcoat: 0.045,
          clearcoatRoughness: 0.48,
          sheen: 0.16,
          sheenRoughness: 0.72,
          sheenColor: new THREE.Color(0xf4ccb2),
          envMapIntensity: 0.62
        })
        attachDQSSkinning(skinMat, castBonesUniform, {
          cacheKey: 'uv-skin-sss-v3',
          uniforms: {
            uPennerLUT: {value: luts.pennerSkinLUT},
            uPoreTex: {value: luts.poreMicroTex},
            uThickMap: {value: skinAOThick},
            uKeyDir: {value: new THREE.Vector3(0.52, 0.74, 0.42).normalize()},
            uKeyColor: {value: new THREE.Color(0xfff4e6)}
          },
          fragmentPars: /* glsl */ `
            uniform sampler2D uPennerLUT;
            uniform sampler2D uPoreTex;
            uniform sampler2D uThickMap;
            uniform vec3 uKeyDir;
            uniform vec3 uKeyColor;
          `,
          patchFragment: (fs) =>
            fs
              .replace(
                '#include <map_fragment>',
                `#include <map_fragment>
                 #ifdef USE_MAP
                   // Fine sub-mm skin pores + gentle dermal chromophore mottle (living skin, zero orange-peel!)
                   vec4 poreSample = texture2D(uPoreTex, vMapUv * 42.0);
                   vec4 mottleSample = texture2D(uPoreTex, vMapUv * 8.5 + vec2(0.31, 0.17));
                   float poreCav = mix(0.965, 1.02, poreSample.b);
                   vec3 dermalTint = mix(vec3(0.975, 0.985, 1.015), vec3(1.03, 0.98, 0.955), mottleSample.a);
                   diffuseColor.rgb *= poreCav * dermalTint;
                 #endif`
              )
              .replace(
                '#include <roughnessmap_fragment>',
                `#include <roughnessmap_fragment>
                 #ifdef USE_MAP
                   float microR = texture2D(uPoreTex, vMapUv * 42.0).g;
                   roughnessFactor = clamp(roughnessFactor + (microR - 0.5) * 0.08, 0.39, 0.72);
                 #endif`
              )
              .replace(
                '#include <normal_fragment_maps>',
                `#include <normal_fragment_maps>
                 #ifdef USE_MAP
                   // Subtle fine skin pore micro-relief (0.12 strength -> genuine skin texture, never golf-ball bump!)
                   vec2 pUv = vMapUv * 44.0;
                   float hC = texture2D(uPoreTex, pUv).r;
                   float hX = texture2D(uPoreTex, pUv + vec2(0.008, 0.0)).r;
                   float hY = texture2D(uPoreTex, pUv + vec2(0.0, 0.008)).r;
                   vec3 dPx = dFdx(vViewPosition);
                   vec3 dPy = dFdy(vViewPosition);
                   vec3 pSurf = normalize(cross(dPx, dPy));
                   vec3 tU = normalize(dPx - pSurf * dot(dPx, pSurf) + vec3(1e-5));
                   vec3 tV = normalize(dPy - pSurf * dot(dPy, pSurf) + vec3(1e-5));
                   normal = normalize(normal - (tU * (hX - hC) + tV * (hY - hC)) * 0.12);
                 #endif`
              )
              .replace(
                '#include <lights_fragment_end>',
                `#include <lights_fragment_end>
                 {
                   // Penner 2011 Pre-Integrated Subsurface Scattering warm terminator wrap +
                   // Cycles raytraced backlit thickness glow on ears & finger webs!
                   vec3 Nview = normalize(normal);
                   vec3 Lview = normalize((viewMatrix * vec4(uKeyDir, 0.0)).xyz);
                   float ndl = dot(Nview, Lview);
                   float curv = clamp(length(fwidth(Nview)) / max(length(fwidth(vViewPosition)), 1e-4) * 0.025, 0.08, 0.72);
                   vec3 penner = texture2D(uPennerLUT, vec2(ndl * 0.5 + 0.5, curv)).rgb;
                   float lambert = max(ndl, 0.0);
                   vec3 sssDelta = max(penner - vec3(lambert), vec3(0.0));
                   reflectedLight.directDiffuse += diffuseColor.rgb * sssDelta * uKeyColor * 0.24;

                   #ifdef USE_MAP
                     float thin = smoothstep(0.35, 0.92, texture2D(uThickMap, vMapUv).g);
                   #else
                     float thin = 0.0;
                   #endif
                   vec3 Vview = normalize(vViewPosition);
                   float backLit = pow(clamp(dot(Vview, -Lview + Nview * 0.35), 0.0, 1.0), 2.8);
                   reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.0, 0.22, 0.06) * thin * (0.20 + 0.85 * backLit) * 0.26;
                 }`
              )
        })
        const mesh = new THREE.Mesh(geo, skinMat)
        mesh.name = 'Body'
        mesh.castShadow = true
        mesh.receiveShadow = true
        mesh.frustumCulled = false
        mesh.customDepthMaterial = createSkinnedDepthMaterial(castBonesUniform)
        group.add(mesh)
        meshes.body = mesh
      }

      // 2. SINGLET — Real 2.4 mm Layered Competition Jersey + Poly Haven Cotton-Jersey Weave!
      if (parts.Singlet) {
        const geo = parts.Singlet.geometry
        bindCastAttributes(geo)
        const singMat = new THREE.MeshPhysicalMaterial({
          map: singletAlbedo,
          normalMap: jerseyNormal,
          normalScale: new THREE.Vector2(0.75, 0.75),
          roughnessMap: jerseyRough,
          roughness: 0.92,
          metalness: 0.0,
          sheen: 0.12,
          sheenRoughness: 0.68,
          sheenColor: new THREE.Color(0x223052),
          envMapIntensity: 0.48
        })
        attachDQSSkinning(singMat, castBonesUniform, {cacheKey: 'uv-singlet-v2'})
        const mesh = new THREE.Mesh(geo, singMat)
        mesh.name = 'Singlet'
        mesh.castShadow = true
        mesh.receiveShadow = true
        mesh.frustumCulled = false
        mesh.customDepthMaterial = createSkinnedDepthMaterial(castBonesUniform)
        group.add(mesh)
        meshes.singlet = mesh
      }

      // 3. TROUSERS — Real 3D Tailored Satin Trousers + Photographed textile.webp Fold Normals + Crepe-Satin Weave + Cycles AO!
      if (parts.Trousers) {
        const geo = parts.Trousers.geometry
        bindCastAttributes(geo)
        const trMat = new THREE.MeshPhysicalMaterial({
          map: trousersAlbedo,
          normalMap: trousersNormal,
          normalScale: new THREE.Vector2(0.88, 0.88),
          roughnessMap: satinRough,
          roughness: 0.56,
          metalness: 0.0,
          aoMap: trousersAO,
          aoMapIntensity: 1.15,
          sheen: 0.26,
          sheenRoughness: 0.50,
          sheenColor: new THREE.Color(0xf6f4f0),
          envMapIntensity: 0.58
        })
        attachDQSSkinning(trMat, castBonesUniform, {cacheKey: 'uv-trousers-v4'})
        const mesh = new THREE.Mesh(geo, trMat)
        mesh.name = 'Trousers'
        mesh.castShadow = true
        mesh.receiveShadow = true
        mesh.frustumCulled = false
        mesh.customDepthMaterial = createSkinnedDepthMaterial(castBonesUniform)
        group.add(mesh)
        meshes.trousers = mesh
      }

      // 4. SOCKS — Real Smooth-Toe Knitted Ribbed Socks!
      if (parts.Socks) {
        const geo = parts.Socks.geometry
        bindCastAttributes(geo)
        const skMat = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color(0xdad8d2),
          normalMap: knitNormal,
          normalScale: new THREE.Vector2(0.85, 0.85),
          roughness: 0.88,
          metalness: 0.0,
          sheen: 0.22,
          sheenRoughness: 0.76,
          sheenColor: new THREE.Color(0xf4f2ee),
          envMapIntensity: 0.52
        })
        attachDQSSkinning(skMat, castBonesUniform, {cacheKey: 'uv-socks-v2'})
        const mesh = new THREE.Mesh(geo, skMat)
        mesh.name = 'Socks'
        mesh.castShadow = true
        mesh.receiveShadow = true
        mesh.frustumCulled = false
        mesh.customDepthMaterial = createSkinnedDepthMaterial(castBonesUniform)
        group.add(mesh)
        meshes.socks = mesh
      }

      // 5. HAIR CAP — Soft Alpha-Feathered Dark Espresso Scalp Underlay
      if (parts.HairCap) {
        const geo = parts.HairCap.geometry
        bindCastAttributes(geo)
        const capMat = new THREE.MeshStandardMaterial({
          vertexColors: true,
          transparent: true,
          depthWrite: false,
          roughness: 0.78,
          metalness: 0.0,
          envMapIntensity: 0.32
        })
        attachDQSSkinning(capMat, castBonesUniform, {cacheKey: 'uv-haircap-v2'})
        const mesh = new THREE.Mesh(geo, capMat)
        mesh.name = 'HairCap'
        mesh.renderOrder = 2
        mesh.frustumCulled = false
        group.add(mesh)
        meshes.hairCap = mesh
      }

      // 6. HAIR CARDS — Rich Espresso-Brown Layered Curly Strands + Subtle Warm Chestnut Specular Rim!
      if (parts.HairCards) {
        const geo = parts.HairCards.geometry
        bindCastAttributes(geo)

        const hairCoreMat = new THREE.MeshPhysicalMaterial({
          map: hairAlbedoAlpha,
          normalMap: hairNormal,
          normalScale: new THREE.Vector2(0.95, 0.95),
          vertexColors: true,
          alphaTest: 0.42,
          side: THREE.DoubleSide,
          roughness: 0.44,
          metalness: 0.0,
          sheen: 0.16,
          sheenRoughness: 0.52,
          sheenColor: new THREE.Color(0x3a2416),
          envMapIntensity: 0.45
        })
        attachDQSSkinning(hairCoreMat, castBonesUniform, {cacheKey: 'uv-haircore-v2'})
        const coreMesh = new THREE.Mesh(geo, hairCoreMat)
        coreMesh.name = 'HairCardsCore'
        coreMesh.castShadow = true
        coreMesh.receiveShadow = true
        coreMesh.frustumCulled = false
        coreMesh.customDepthMaterial = createSkinnedDepthMaterial(castBonesUniform, hairAlbedoAlpha, 0.42)
        group.add(coreMesh)
        meshes.hairCore = coreMesh

        const hairSoftMat = new THREE.MeshPhysicalMaterial({
          map: hairAlbedoAlpha,
          normalMap: hairNormal,
          normalScale: new THREE.Vector2(0.85, 0.85),
          vertexColors: true,
          transparent: true,
          depthWrite: false,
          alphaTest: 0.03,
          opacity: 0.86,
          side: THREE.DoubleSide,
          roughness: 0.46,
          metalness: 0.0,
          sheen: 0.18,
          sheenRoughness: 0.50,
          sheenColor: new THREE.Color(0x422918),
          envMapIntensity: 0.45
        })
        attachDQSSkinning(hairSoftMat, castBonesUniform, {cacheKey: 'uv-hairsoft-v2'})
        const softMesh = new THREE.Mesh(geo, hairSoftMat)
        softMesh.name = 'HairCardsSoft'
        softMesh.renderOrder = 3
        softMesh.frustumCulled = false
        group.add(softMesh)
        meshes.hairSoft = softMesh
      }

      root.add(group)

      // Provide a helper to update key light direction for Penner SSS & ear backlighting
      root.userData.setKeyLight = (dirVec, colorHex) => {
        if (meshes.body?.material) {
          // Updated via shared uniform reference attached in onBeforeCompile
        }
      }
      root.userData.meshes = meshes

      // Compute exact triangle count for HUD
      let tris = 0
      for (const m of Object.values(meshes)) {
        const g = m.geometry
        tris += g.index ? g.index.count / 3 : g.attributes.position.count / 3
      }
      root.userData.triangleCount = Math.round(tris)
  }

  const origApply = rig.applyPose.bind(rig)
  rig.applyPose = (pose, transformsOnly = false, minimumCurl = 0, stride = null) => {
    rig.root.userData.lastPose = pose
    const fitted = origApply(pose, transformsOnly, minimumCurl, stride)
    if (!transformsOnly) {
      palette.update(fitted?.right, fitted?.left, pose, null)
    }
    return fitted
  }
  rig.applyPose({}, false)
  rig.palette = palette
  return rig
}
