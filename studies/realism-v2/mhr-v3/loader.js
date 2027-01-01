import * as THREE from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {skinPalette} from '../../../web/cast/palette.js'
import {shoulderShader} from '../../../web/cast/shoulder.js'
import {irradiance} from '../../../web/film/irradiance.js'
import {response} from '../../../web/film/sensor.js'
import {appearance, shoulder} from '../../../web/visuals/appearance.js'
import {probeShader} from '../../../web/visuals/radiance.js'
import {castRig} from '../../../web/visuals/rig.js'
import {contactSquashShader, createContactSolver} from './contact-solver.js'
import {createDrapedGarmentsV3} from './garments-v3.js'
import {applySkinHairV3} from './skin-hair-v3.js'

const DELTA_SCALE = 12000

async function readBuffer(assetBase, file, bytes) {
  const url = `${assetBase}/${file}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Failed to load ${url} (${res.status})`)
  const buffer = await res.arrayBuffer()
  if (buffer.byteLength !== bytes) {
    throw new Error(`${file} has ${buffer.byteLength} bytes, expected ${bytes} for male.bin`)
  }
  return buffer
}

function sculptBody(geometry, upperDelta, feetDelta) {
  const position = geometry.getAttribute('position')
  geometry.setAttribute('aBaseRest', position.clone())
  for (let i = 0; i < position.array.length; i++) {
    position.array[i] += (upperDelta[i] + feetDelta[i]) / DELTA_SCALE
  }
  position.needsUpdate = true
  geometry.computeVertexNormals()
  geometry.computeBoundingBox()
}

function applyBodyMask(subject, mask) {
  const full = subject.geometry
  const indices = full.index.array
  const visible = new THREE.BufferGeometry()
  for (const [name, attribute] of Object.entries(full.attributes)) {
    visible.setAttribute(name, attribute)
  }

  const kept = mask.reduce((count, value) => {
    if (value !== 0 && value !== 1) throw new Error('Invalid body cull mask flag')
    return count + value
  }, 0)
  const visibleIndices = new indices.constructor(kept * 3)
  let offset = 0
  for (let triangle = 0; triangle < mask.length; triangle++) {
    if (mask[triangle] === 0) continue
    const index = triangle * 3
    visibleIndices[offset++] = indices[index]
    visibleIndices[offset++] = indices[index + 1]
    visibleIndices[offset++] = indices[index + 2]
  }

  visible.setIndex(new THREE.BufferAttribute(visibleIndices, 1))
  visible.userData = full.userData
  visible.boundingBox = full.boundingBox
  visible.boundingSphere = full.boundingSphere

  // Garments and socks cast their own depth. The hidden, pre-draped
  // body can protrude through them and project the old trouser silhouette
  // onto the new cloth, so only the exposed skin contributes body depth.
  subject.geometry = visible

  // Keep the complete body topology for raycasts and the common bounds.
  const raycastSurface = new THREE.Mesh(full, subject.material)
  subject.raycast = (raycaster, hits) => {
    raycastSurface.matrixWorld.copy(subject.matrixWorld)
    const start = hits.length
    raycastSurface.raycast(raycaster, hits)
    for (let i = start; i < hits.length; i++) hits[i].object = subject
  }
}

// Separate socks have their own corrective morph. Use the shipped DQS
// transform without sampling the shoulder/instep rows of the body mesh.
const sockSkinning = skinPalette
  .slice(shoulderShader.length)
  .replace('  sculptFit(p,n);', '')

function configureSock(mesh, palette, hallUniforms, textures) {
  const geometry = mesh.geometry
  for (const [attribute, gltfName] of [['castIndex', '_cast_index'], ['castWeight', '_cast_weight']]) {
    const value = geometry.getAttribute(gltfName)
    if (value?.itemSize !== 4 || value.count !== geometry.getAttribute('position').count) {
      throw new Error(`Invalid or missing ${gltfName} in ${mesh.name}`)
    }
    geometry.setAttribute(attribute, value)
  }
  const pointed = mesh.morphTargetDictionary?.pointed
  if (pointed === undefined) throw new Error(`Missing pointed sock morph in ${mesh.name}`)

  const [normalMap, aoMap, roughnessMap] = textures
  const material = mesh.material
  material.normalMap = normalMap
  material.aoMap = aoMap
  material.roughness = 1
  material.roughnessMap = roughnessMap
  material.toneMapped = false
  const packedPigment = material.userData.mhrSockDiffuseInAoGreen === true
  material.customProgramCacheKey = () => `mhr-v3-sock-hall-${Number(packedPigment)}`
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, hallUniforms, {castBones: palette.uniform})
    shader.vertexShader = '#define TRAMPED_HALL\n' + sockSkinning + shader.vertexShader
      .replace('#include <begin_vertex>', '')
      .replace('#include <morphtarget_vertex>', '')
      .replace('#include <defaultnormal_vertex>', `
        #include <begin_vertex>
        #include <morphtarget_vertex>
        poseSurface(transformed, objectNormal);
        #include <defaultnormal_vertex>
      `)
    shader.fragmentShader = '#define TRAMPED_HALL\n' + probeShader + irradiance + response +
      shader.fragmentShader
        .replace('#include <lights_fragment_end>', `
          #include <lights_fragment_end>
          vec4 sockBanks;
          vec2 sockPlace = cameraPosition.xy - (vViewPosition * mat3(viewMatrix)).xy;
          vec3 sockRoom = roomBounce(inverseTransformDirection(normal, viewMatrix), sockPlace, sockBanks);
          reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, material.diffuseColor * sockRoom, .64);
        `)
        .replace('#include <opaque_fragment>', shoulder + '#include <opaque_fragment>')
    if (packedPigment) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
        #include <map_fragment>
        #ifdef USE_AOMAP
          diffuseColor.rgb *= mix(1.0, texture2D(aoMap, vAoMapUv).g, 0.8);
        #endif
      `)
    }
  }

  const depth = new THREE.MeshDepthMaterial({depthPacking: THREE.RGBADepthPacking})
  depth.customProgramCacheKey = () => 'mhr-v3-sock-depth'
  depth.onBeforeCompile = (shader) => {
    shader.uniforms.castBones = palette.uniform
    shader.vertexShader = sockSkinning + shader.vertexShader.replace('#include <morphtarget_vertex>', `
      #include <morphtarget_vertex>
      vec3 sockNormal = vec3(0., 1., 0.);
      poseSurface(transformed, sockNormal);
    `)
  }
  mesh.customDepthMaterial = depth
  mesh.castShadow = mesh.receiveShadow = true
  mesh.frustumCulled = false
  return {
    apply() { mesh.morphTargetInfluences[pointed] = palette.toePoint.value },
    weight() { return mesh.morphTargetInfluences[pointed] }
  }
}

async function loadTexture(loader, assetBase, name) {
  const texture = await loader.loadAsync(`${assetBase}/textures/${name}.jpg`)
  texture.flipY = false
  texture.anisotropy = 8
  texture.needsUpdate = true
  return texture
}

export async function createMHRV3Gymnast(assetBase, getFrame) {
  const gltf = new GLTFLoader()
  const image = new THREE.TextureLoader()
  const rig = castRig('male')
  const body = await appearance('male')
  const fitted = body.fit(rig, getFrame)
  const subject = rig.castSurface
  subject.material.toneMapped = false
  const geometry = subject.geometry
  const palette = subject.userData.cast
  const deltaBytes = geometry.getAttribute('position').array.length * Int16Array.BYTES_PER_ELEMENT
  const [
    upperDelta, feetDelta, cullMask, socks, singletGltf, trousersGltf,
    sockNormal, sockAO, sockRoughness, singletAO, singletNormal, singletRoughness,
    trousersAO, trousersNormal, trousersRoughness
  ] = await Promise.all([
    readBuffer(assetBase, 'mhr_v3_upper_delta.bin', deltaBytes),
    readBuffer(assetBase, 'mhr_v3_feet_delta.bin', deltaBytes),
    readBuffer(assetBase, 'mhr_v3_cull_mask.bin', geometry.index.count / 3),
    gltf.loadAsync(`${assetBase}/mhr_v3_socks.glb`),
    gltf.loadAsync(`${assetBase}/mhr_v3_singlet.glb`),
    gltf.loadAsync(`${assetBase}/mhr_v3_trousers.glb`),
    ...['sock_normal', 'sock_ao', 'sock_rough', 'singlet_ao', 'singlet_nor', 'singlet_rough',
      'trousers_ao', 'trousers_nor', 'trousers_rough'].map(name => loadTexture(image, assetBase, name))
  ])

  sculptBody(geometry, new Int16Array(upperDelta), new Int16Array(feetDelta))
  const contact = createContactSolver(rig, geometry)
  const contactUniforms = contact.getSquashUniforms()
  const posedPressure = /\bvoid\s+applyThighCalfContact\s*\(/.test(contactSquashShader)
  const pressureUniforms = ['contactRightToHeldTuck', 'contactLeftToHeldTuck']
  const pressureMatrices = pressureUniforms.map(name => contactUniforms[name]?.value)
  if (posedPressure ? pressureMatrices.some(value => !value?.isMatrix4) : pressureMatrices.some(Boolean)) {
    throw new Error('MHR-v3 thigh–calf contact requires the post-DQS hook and both held-tuck matrices')
  }
  applyBodyMask(subject, new Uint8Array(cullMask))
  const garments = createDrapedGarmentsV3({
    singletGltf, trousersGltf, palette, hallUniforms: body.uniforms,
    contactUniforms,
    textures: {singletAO, singletNormal, singletRoughness, trousersAO, trousersNormal, trousersRoughness}
  })
  rig.root.add(garments.group, socks.scene)

  // Sample the compiled cloth uniforms in the proof report. This checks
  // that the live solver uniforms are wired through instead of the fallback.
  const trouserMaterial = garments.trousersMesh.material
  const compileTrousers = trouserMaterial.onBeforeCompile
  let clothUniforms
  trouserMaterial.onBeforeCompile = function (shader, renderer) {
    compileTrousers.call(this, shader, renderer)
    clothUniforms = shader.uniforms
  }
  const singlet = garments.singletMesh
  const capRows = singlet.geometry.getAttribute('_cap_row')
  const capPasses = {}
  if (capRows) {
    for (const [name, material] of [['color', singlet.material], ['depth', singlet.customDepthMaterial]]) {
      const compile = material.onBeforeCompile
      material.onBeforeCompile = function (shader, renderer) {
        compile.call(this, shader, renderer)
        const cap = shader.vertexShader.indexOf('transformed += evalSingletCap(position);')
        const dqs = shader.vertexShader.indexOf('poseGarmentPosition(transformed);')
        capPasses[name] = {uniforms: shader.uniforms, appliesBeforeDQS: cap >= 0 && cap < dqs}
      }
    }
  }

  const updateSocks = []
  const sockMeshes = []
  socks.scene.traverse(mesh => {
    if (!mesh.isMesh) return
    sockMeshes.push(mesh)
    updateSocks.push(configureSock(mesh, palette, body.uniforms, [sockNormal, sockAO, sockRoughness]))
  })
  if (!updateSocks.length) throw new Error('The MHR-v3 socks GLB has no mesh')
  await applySkinHairV3({assetBase, rig, body, fitted})
  rig.root.traverseVisible(mesh => {
    if (mesh.isMesh) mesh.material.toneMapped = false
  })

  const material = subject.material
  const compile = material.onBeforeCompile
  const programKey = material.customProgramCacheKey()
  let pressureInjected = false
  material.customProgramCacheKey = () => programKey + (posedPressure ? '-contact-pressure' : '-contact')
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer)
    Object.assign(shader.uniforms, contactUniforms)
    const castFit = '  sculptFit(p,n);'
    if (!shader.vertexShader.includes(castFit)) throw new Error('Missing cast bind-space fit')
    const bindPoint = posedPressure ? '  vec3 contactBindPoint = p;\n' : ''
    shader.vertexShader = contactSquashShader + shader.vertexShader.replace(
      castFit,
      bindPoint + castFit + '\n  applyContactSquash(p,n);'
    )
    if (posedPressure) {
      // Identify the patch in bind space and compress it in posed space.
      const posedNormal = '  n=normalize(n+k*(r.w*v+cross(r.xyz,v)));'
      if (!shader.vertexShader.includes(posedNormal)) throw new Error('Missing cast DQS normal transform')
      shader.vertexShader = shader.vertexShader.replace(
        posedNormal,
        posedNormal + '\n  applyThighCalfContact(contactBindPoint,castIndex.x,p,n);'
      )
      pressureInjected = true
    }
  }
  material.needsUpdate = true

  return {
    rig,
    body,
    sockPointed: () => updateSocks.map(sock => sock.weight()),
    skinPressure() {
      const {contactTuck, contactPike} = contactUniforms
      return {
        postDqs: pressureInjected,
        tuckWeight: contactTuck.value,
        pikeWeight: contactPike.value,
        ...(pressureInjected ? {
          rightToHeldTuck: pressureMatrices[0].toArray(),
          leftToHeldTuck: pressureMatrices[1].toArray()
        } : {})
      }
    },
    garmentUniforms() {
      if (!clothUniforms) return null
      return {
        poseWeights: clothUniforms.uPoseWeights?.value.toArray(),
        contactGripAO: clothUniforms.contactGripAO?.value.toArray(),
        gripAOFromSolver: !!contactUniforms.contactGripAO &&
          clothUniforms.contactGripAO === contactUniforms.contactGripAO,
        ...(capRows ? {
          shoulderCap: {
            rows: capRows.count,
            passes: Object.fromEntries(Object.entries(capPasses).map(([name, {uniforms, appliesBeforeDQS}]) => [
              name, {
                enabled: uniforms.uHasSingletCap?.value,
                appliesBeforeDQS,
                liveWeights: uniforms.capWeights === palette.capWeights,
                weights: Array.from(uniforms.capWeights?.value ?? []),
                scale: uniforms.uSingletCapScale?.value
              }
            ])),
            sharedTexture: !!capPasses.color?.uniforms.uSingletCap?.value &&
              capPasses.color.uniforms.uSingletCap.value === capPasses.depth?.uniforms.uSingletCap?.value
          }
        } : {})
      }
    },
    standingSoleHeights() {
      // At stance the pointed morph is zero, so the CPU palette can
      // sample exactly the same sock positions as the color pass.
      const point = new THREE.Vector3()
      rig.root.updateWorldMatrix(true, true)
      const inverseRoot = rig.root.matrixWorld.clone().invert()
      const lowest = [Infinity, Infinity]
      for (const mesh of sockMeshes) {
        const toRig = new THREE.Matrix4().multiplyMatrices(inverseRoot, mesh.matrixWorld)
        for (let i = 0; i < mesh.geometry.getAttribute('position').count; i++) {
          palette.point(mesh.geometry, i, point).applyMatrix4(toRig)
          const side = Number(point.z < 0)
          lowest[side] = Math.min(lowest[side], point.y)
        }
      }
      return lowest
    },
    applyDisplayPose: contact.applyDisplayPose,
    fitted: {
      apply() {
        const {state} = getFrame()
        fitted.apply()
        contact.applyDisplayPalette?.(palette)
        garments.setPoseWeights(contact.computePoseWeights(state.pose, state))
        for (const sock of updateSocks) sock.apply()
      }
    }
  }
}
