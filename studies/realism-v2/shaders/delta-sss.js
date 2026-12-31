import * as T from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { response } from '../../../web/film/sensor.js'

const RED_MFP_M = 0.00367        // Burley red mean free path (3.67 mm)
const MIN_MFP_PX = 0.75          // Auto-bypass threshold (Wide camera -> 0 ms)
const MAX_CROP_DIM = 512         // Tight cropped non-MSAA HalfFloat budget (<= 512x512)
const CROP_PAD_PX = 14           // Filter kernel + conservative silhouette padding

const FULLSCREEN_VERT = /* glsl */`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

// 7-tap separable Christensen-Burley normalized diffusion kernel (fitted to R=3.67, G=1.37, B=0.68 mm)
// Taps at offsets r = { -3.0, -1.55, -0.60, 0.0, +0.60, +1.55, +3.0 } * uWorldStepM
const BURLEY_BLUR_FRAG = /* glsl */`
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uSource;
  uniform sampler2D uRaw;
  uniform vec2 uDir;           // (1/cropW, 0) for H pass; (0, 1/cropH) for V pass
  uniform float uProjScalePx;  // world-to-crop-texel factor: 0.5 * cropDim * projScale / cropSpanFrac
  uniform float uIsVertical;   // 0.0 = H pass (output blurred + depth), 1.0 = V pass (output signed Delta + mask)

  const float OFFSETS[7] = float[7](-3.0, -1.55, -0.60, 0.0, 0.60, 1.55, 3.0);
  const vec3 WEIGHTS[7] = vec3[7](
    vec3(0.064, 0.011, 0.002),
    vec3(0.148, 0.068, 0.022),
    vec3(0.208, 0.206, 0.142),
    vec3(0.160, 0.430, 0.668),
    vec3(0.208, 0.206, 0.142),
    vec3(0.148, 0.068, 0.022),
    vec3(0.064, 0.011, 0.002)
  );

  void main() {
    vec4 center = texture2D(uSource, vUv);
    float z0 = center.a;
    if (z0 <= 0.0005) {
      gl_FragColor = vec4(0.0);
      return;
    }

    // Project 3.2 mm world diffusion step into crop UV space at depth z0
    float pxStep = clamp((0.0032 * uProjScalePx) / max(z0, 0.08), 0.35, 14.0);
    vec2 stepUv = uDir * pxStep;
    float invSigmaZ = 1.0 / 0.0075; // 7.5 mm bilateral depth edge-stop

    vec3 num = vec3(0.0);
    vec3 den = vec3(1e-5);

    for (int i = 0; i < 7; i++) {
      vec2 suv = clamp(vUv + stepUv * OFFSETS[i], vec2(0.001), vec2(0.999));
      vec4 tap = texture2D(uSource, suv);
      float zTap = tap.a;
      // Strict skin-only gate (zTap == 0 -> cloth/hair/background rejected with zero bleed!)
      float isSkin = step(0.0005, zTap);
      float depthW = exp(-abs(zTap - z0) * invSigmaZ);
      vec3 w = WEIGHTS[i] * (isSkin * depthW);
      num += tap.rgb * w;
      den += w;
    }

    vec3 blurred = num / den;
    if (uIsVertical < 0.5) {
      gl_FragColor = vec4(blurred, z0);
    } else {
      vec4 rawPx = texture2D(uRaw, vUv);
      // Conservative 1-texel inward guard so bilinear upsampling never halos across silhouettes
      float gL = step(0.0005, texture2D(uRaw, vUv - vec2(uDir.y, uDir.x)).a);
      float gR = step(0.0005, texture2D(uRaw, vUv + vec2(uDir.y, uDir.x)).a);
      float gU = step(0.0005, texture2D(uRaw, vUv + uDir).a);
      float gD = step(0.0005, texture2D(uRaw, vUv - uDir).a);
      float inwardMask = step(0.0005, rawPx.a) * (0.25 * (gL + gR + gU + gD));
      vec3 delta = (blurred - rawPx.rgb) * inwardMask;
      gl_FragColor = vec4(delta, inwardMask);
    }
  }
`

const COMPOSITE_FRAG = /* glsl */`
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uSceneTex;
  uniform sampler2D uDeltaTex;
  uniform vec4 uCropUV;       // (u0, v0, u1, v1) in viewport UV [0, 1]
  uniform vec2 uViewportPx;   // (vpW, vpH)
  uniform float uShowBox;     // 1.0 = draw crisp adaptive crop diagnostic border
  uniform float uSSSActive;   // 1.0 = active close-up (emerald), 0.0 = wide bypass (amber)
  uniform float uApplyShoulder;
  ${response}

  void main() {
    vec4 mainPx = texture2D(uSceneTex, vUv);
    vec3 col = mainPx.rgb;

    bool inCrop = all(greaterThanEqual(vUv, uCropUV.xy)) && all(lessThanEqual(vUv, uCropUV.zw));
    // Skin pixels in Theory C main render hold linear HDR with alpha = (1 - wSkin)
    float wSkin = clamp(1.0 - mainPx.a, 0.0, 1.0);
    if (inCrop && wSkin > 0.01) {
      vec2 span = max(uCropUV.zw - uCropUV.xy, vec2(1e-5));
      vec2 cropUv = (vUv - uCropUV.xy) / span;
      vec4 deltaPx = texture2D(uDeltaTex, clamp(cropUv, vec2(0.0), vec2(1.0)));
      vec3 linearSkin = max(vec3(0.0), mainPx.rgb + deltaPx.rgb * deltaPx.a);
      vec3 tonedSkin = uApplyShoulder > 0.5 ? recordedColour(linearSkin) : linearSkin;
      col = mix(mainPx.rgb, tonedSkin, wSkin);
    }

    if (uShowBox > 0.5) {
      vec2 px = vUv * uViewportPx;
      // Inset by 2.5 px from viewport edges so the box border stays 100% visible even when athlete touches edge
      vec2 bMin = clamp(uCropUV.xy * uViewportPx, vec2(2.5), uViewportPx - vec2(2.5));
      vec2 bMax = clamp(uCropUV.zw * uViewportPx, vec2(2.5), uViewportPx - vec2(2.5));
      bool insideOuter = all(greaterThanEqual(px, bMin - 2.5)) && all(lessThanEqual(px, bMax + 2.5));
      bool insideInner = all(greaterThan(px, bMin + 1.5)) && all(lessThan(px, bMax - 1.5));
      vec3 boxColor = uSSSActive > 0.5 ? vec3(0.10, 0.98, 0.45) : vec3(0.98, 0.72, 0.14);
      if (insideOuter && !insideInner) {
        col = boxColor;
      } else if (insideInner) {
        // Subtle 5% tint inside active crop region for unmistakable visual confirmation
        col = mix(col, boxColor, 0.05);
      }
    }

    gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
    #include <colorspace_fragment>
  }
`

function pickMSAASamples(renderer) {
  if (!renderer.extensions.has('EXT_color_buffer_float')) return 0
  const gl = renderer.getContext()
  try {
    const counts = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)
    if (counts?.includes(4)) return 4
    if (counts?.includes(2)) return 2
  } catch {
    return 0
  }
  return 0
}

/**
 * Adaptive Cropped Skin-Only Separable Burley Delta-SSS post-pass for Theory C (Hero mode).
 * Auto-bypasses (0 ms, sssActive = false) when projected red MFP < 0.75 px (Wide view).
 * Strictly preserves and restores active renderer viewport, scissor, and render target.
 */
export function createCroppedDeltaSSS(renderer) {
  const canHalfFloat =
    renderer.capabilities.isWebGL2 &&
    (renderer.extensions.has('EXT_color_buffer_half_float') || renderer.extensions.has('EXT_color_buffer_float'))
  const msaaSamples = canHalfFloat ? pickMSAASamples(renderer) : 0

  let sceneRT = null
  let rawRT = null
  let tempHRT = null
  let deltaRT = null

  const blurUniforms = {
    uSource: { value: null },
    uRaw: { value: null },
    uDir: { value: new T.Vector2(1, 0) },
    uProjScalePx: { value: 100.0 },
    uIsVertical: { value: 0.0 },
  }
  const blurQuad = new FullScreenQuad(
    new T.ShaderMaterial({
      name: 'V2BurleyDeltaBlur',
      uniforms: blurUniforms,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BURLEY_BLUR_FRAG,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      blending: T.NoBlending,
    })
  )

  const compUniforms = {
    uSceneTex: { value: null },
    uDeltaTex: { value: null },
    uCropUV: { value: new T.Vector4(0, 0, 1, 1) },
    uViewportPx: { value: new T.Vector2(1, 1) },
    uShowBox: { value: 0.0 },
    uSSSActive: { value: 1.0 },
    uApplyShoulder: { value: 1.0 },
  }
  const compQuad = new FullScreenQuad(
    new T.ShaderMaterial({
      name: 'V2DeltaSSSComposite',
      uniforms: compUniforms,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: COMPOSITE_FRAG,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      blending: T.NoBlending,
    })
  )

  const depthOnlyMat = new T.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: true,
    depthTest: true,
    side: T.DoubleSide,
  })

  // Scratch objects (zero per-frame allocations)
  const box = new T.Box3()
  const corner = new T.Vector3()
  const center = new T.Vector3()
  const viewPos = new T.Vector3()
  const savedViewport = new T.Vector4()
  const savedScissor = new T.Vector4()
  const savedClearColor = new T.Color()

  let sssActive = false
  let lastMs = 0
  let cropRect = { x: 0, y: 0, w: 0, h: 0, u0: 0, v0: 0, u1: 0, v1: 0, mfpPx: 0 }

  function ensureTargets(vpW, vpH, cropW, cropH) {
    if (!sceneRT) {
      sceneRT = new T.WebGLRenderTarget(vpW, vpH, {
        type: T.HalfFloatType,
        format: T.RGBAFormat,
        minFilter: T.LinearFilter,
        magFilter: T.LinearFilter,
        depthBuffer: true,
        samples: msaaSamples,
        resolveDepthBuffer: false,
      })
      sceneRT.texture.name = 'V2DeltaSSSScene'
    } else if (sceneRT.width !== vpW || sceneRT.height !== vpH) {
      sceneRT.setSize(vpW, vpH)
    }

    if (!rawRT) {
      const opts = {
        type: T.HalfFloatType,
        format: T.RGBAFormat,
        minFilter: T.LinearFilter,
        magFilter: T.LinearFilter,
        generateMipmaps: false,
      }
      rawRT = new T.WebGLRenderTarget(cropW, cropH, { ...opts, depthBuffer: true })
      tempHRT = new T.WebGLRenderTarget(cropW, cropH, { ...opts, depthBuffer: false })
      deltaRT = new T.WebGLRenderTarget(cropW, cropH, { ...opts, depthBuffer: false })
      rawRT.texture.name = 'V2DeltaSSSRaw'
      tempHRT.texture.name = 'V2DeltaSSSTempH'
      deltaRT.texture.name = 'V2DeltaSSSDelta'
    } else if (rawRT.width !== cropW || rawRT.height !== cropH) {
      rawRT.setSize(cropW, cropH)
      tempHRT.setSize(cropW, cropH)
      deltaRT.setSize(cropW, cropH)
    }
  }

  function projectCrop(camera, athleteGroup, skinList, vpW, vpH) {
    athleteGroup.updateWorldMatrix(true, true)
    box.makeEmpty()
    // Prefer caller-supplied posed bounds hook, then live palette.samplePoint, then Object3D AABB.
    let usedPosed = false
    if (typeof athleteGroup.userData?.getPosedBounds === 'function') {
      athleteGroup.userData.getPosedBounds(box)
      usedPosed = !box.isEmpty()
    }
    if (!usedPosed) {
      for (const m of skinList) {
        const pointAt = m?.userData?.cast?.point
        const posAttr = m?.geometry?.attributes?.position
        if (pointAt && posAttr && posAttr.count > 0) {
          m.updateWorldMatrix(true, false)
          const stride = Math.max(1, Math.floor(posAttr.count / 180))
          for (let i = 0; i < posAttr.count; i += stride) {
            pointAt(m.geometry, i, corner)
            corner.applyMatrix4(m.matrixWorld)
            box.expandByPoint(corner)
          }
          usedPosed = true
        }
      }
    }
    if (!usedPosed) {
      box.setFromObject(athleteGroup)
    }
    if (box.isEmpty()) return null

    // Expand slightly to cover displaced soft tissue / hair / filter kernel
    box.expandByScalar(0.08)
    box.getCenter(center)
    viewPos.copy(center).applyMatrix4(camera.matrixWorldInverse)
    const zCenter = Math.max(-viewPos.z, camera.near + 0.05)

    // Projected red mean free path in physical viewport pixels
    const projY = Math.abs(camera.projectionMatrix.elements[5])
    const mfpPx = (0.5 * vpH * projY * RED_MFP_M) / zCenter

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    let anyFront = false
    const { min, max } = box
    for (let ix = 0; ix < 2; ix++) {
      for (let iy = 0; iy < 2; iy++) {
        for (let iz = 0; iz < 2; iz++) {
          corner.set(ix ? max.x : min.x, iy ? max.y : min.y, iz ? max.z : min.z)
          viewPos.copy(corner).applyMatrix4(camera.matrixWorldInverse)
          if (-viewPos.z > camera.near * 0.5) anyFront = true
          corner.project(camera)
          if (corner.x < minX) minX = corner.x
          if (corner.x > maxX) maxX = corner.x
          if (corner.y < minY) minY = corner.y
          if (corner.y > maxY) maxY = corner.y
        }
      }
    }
    if (!anyFront || maxX < -1 || minX > 1 || maxY < -1 || minY > 1) return null

    const padU = CROP_PAD_PX / Math.max(vpW, 1)
    const padV = CROP_PAD_PX / Math.max(vpH, 1)
    const u0 = Math.max(0, Math.min(1, 0.5 * minX + 0.5 - padU))
    const u1 = Math.max(0, Math.min(1, 0.5 * maxX + 0.5 + padU))
    const v0 = Math.max(0, Math.min(1, 0.5 * minY + 0.5 - padV))
    const v1 = Math.max(0, Math.min(1, 0.5 * maxY + 0.5 + padV))
    if (u1 - u0 < 0.01 || v1 - v0 < 0.01) return null

    const cropW = Math.max(32, Math.min(MAX_CROP_DIM, Math.ceil((u1 - u0) * vpW * 0.5)))
    const cropH = Math.max(32, Math.min(MAX_CROP_DIM, Math.ceil((v1 - v0) * vpH * 0.5)))
    return {
      u0, v0, u1, v1,
      x: Math.floor(u0 * vpW),
      y: Math.floor(v0 * vpH),
      w: cropW,
      h: cropH,
      mfpPx,
      projX: Math.abs(camera.projectionMatrix.elements[0]),
      projY,
    }
  }

  function render(scene, camera, athleteGroup, skinMeshes = [], showBox = false) {
    const t0 = performance.now()
    const dpr = renderer.getPixelRatio()
    renderer.getViewport(savedViewport)
    const vpW = Math.max(1, Math.round(savedViewport.z * dpr))
    const vpH = Math.max(1, Math.round(savedViewport.w * dpr))

    const skinList = Array.isArray(skinMeshes) ? skinMeshes : skinMeshes ? [skinMeshes] : []
    const skinUniforms = []
    for (const m of skinList) {
      const u = m?.material?.userData?.v2Uniforms
      if (u && 'uSkinOnlyPass' in u) skinUniforms.push(u)
    }

    // Always project & draw the crisp adaptive crop box whenever showBox is true (heatmap === 'sss');
    // only run the 3-pass Burley blur when shaded (hm === 0) and red MFP >= MIN_MFP_PX.
    const hm = Math.round(skinUniforms[0]?.uHeatmapMode?.value ?? 0)
    const boxOverlayMode = Boolean(showBox) && hm !== 0
    const allowCrop = canHalfFloat && athleteGroup && skinUniforms.length > 0 && (hm === 0 || boxOverlayMode)
    const proj = allowCrop ? projectCrop(camera, athleteGroup, skinList, vpW, vpH) : null

    if (!proj || (!showBox && proj.mfpPx < MIN_MFP_PX)) {
      sssActive = false
      lastMs = 0
      cropRect = proj
        ? { x: proj.x, y: proj.y, w: proj.w, h: proj.h, u0: proj.u0, v0: proj.v0, u1: proj.u1, v1: proj.v1, mfpPx: proj.mfpPx }
        : { x: 0, y: 0, w: 0, h: 0, u0: 0, v0: 0, u1: 0, v1: 0, mfpPx: 0 }
      renderer.render(scene, camera)
      return
    }

    const wouldBlur = proj.mfpPx >= MIN_MFP_PX
    const doBlur = !boxOverlayMode && wouldBlur
    sssActive = wouldBlur
    cropRect = {
      x: proj.x, y: proj.y, w: proj.w, h: proj.h,
      u0: proj.u0, v0: proj.v0, u1: proj.u1, v1: proj.v1,
      mfpPx: proj.mfpPx,
    }
    ensureTargets(vpW, vpH, proj.w, proj.h)

    // Save complete renderer & camera state so shared-renderer UI viewports/scissors stay pristine
    const savedTarget = renderer.getRenderTarget()
    const savedCubeFace = renderer.getActiveCubeFace()
    const savedMipLevel = renderer.getActiveMipmapLevel()
    renderer.getScissor(savedScissor)
    const savedScissorTest = renderer.getScissorTest()
    const savedAutoClear = renderer.autoClear
    const savedAutoClearColor = renderer.autoClearColor
    const savedAutoClearDepth = renderer.autoClearDepth
    const savedShadowAuto = renderer.shadowMap.autoUpdate
    const savedShadowEnabled = renderer.shadowMap.enabled
    const savedClearAlpha = renderer.getClearAlpha()
    renderer.getClearColor(savedClearColor)
    const savedView = camera.view ? { ...camera.view } : null

    // Track visibility / material swaps for restoration in finally
    const hiddenTop = []
    const depthSwaps = []
    const hiddenInAthlete = []

    try {
      // --- PASS 0: Render main scene into linear HalfFloat sceneRT ---
      for (const u of skinUniforms) {
        u.uDeltaSSSMode.value = doBlur ? 1.0 : 0.0
        u.uSkinOnlyPass.value = 0.0
      }
      renderer.setScissorTest(false)
      renderer.setRenderTarget(sceneRT)
      renderer.setViewport(0, 0, vpW / dpr, vpH / dpr)
      renderer.setClearAlpha(1.0)
      renderer.render(scene, camera)

      for (const u of skinUniforms) u.uDeltaSSSMode.value = 0.0

      if (doBlur) {
        // --- PASS 1: Cropped Skin-Only Diffuse Extract into rawRT (<= 512x512) ---
        for (const child of scene.children) {
          if (child === athleteGroup || child.isLight) continue
          if (child.visible) {
            child.visible = false
            hiddenTop.push(child)
          }
        }
        const savedBg = scene.background
        scene.background = null

        camera.setViewOffset(
          vpW,
          vpH,
          proj.u0 * vpW,
          (1.0 - proj.v1) * vpH,
          (proj.u1 - proj.u0) * vpW,
          (proj.v1 - proj.v0) * vpH
        )

        const skinSet = new Set(skinList)
        athleteGroup.traverse(obj => {
          if (!obj.isMesh || !obj.visible) return
          if (skinSet.has(obj)) return
          if (obj.material?.transparent) {
            obj.visible = false
            hiddenInAthlete.push(obj)
          } else {
            depthSwaps.push([obj, obj.material])
            obj.material = depthOnlyMat
          }
        })

        renderer.shadowMap.autoUpdate = false
        renderer.setRenderTarget(rawRT)
        renderer.setViewport(0, 0, proj.w / dpr, proj.h / dpr)
        renderer.setClearColor(0x000000, 0.0)
        renderer.autoClear = true
        renderer.clear(true, true, false)
        renderer.autoClear = false

        for (const m of skinList) m.visible = false
        if (depthSwaps.length > 0) {
          renderer.render(scene, camera)
        }

        for (const [obj] of depthSwaps) obj.visible = false
        for (const m of skinList) m.visible = true
        for (const u of skinUniforms) u.uSkinOnlyPass.value = 1.0
        renderer.render(scene, camera)

        scene.background = savedBg
        for (const u of skinUniforms) u.uSkinOnlyPass.value = 0.0
        for (const [obj, mat] of depthSwaps) {
          obj.material = mat
          obj.visible = true
        }
        depthSwaps.length = 0
        for (const obj of hiddenInAthlete) obj.visible = true
        hiddenInAthlete.length = 0
        for (const obj of hiddenTop) obj.visible = true
        hiddenTop.length = 0

        if (savedView) {
          camera.view = savedView
          camera.updateProjectionMatrix()
        } else {
          camera.clearViewOffset()
        }

        // --- PASS 2: 7-Tap Horizontal Bilateral Burley Blur (rawRT -> tempHRT) ---
        renderer.shadowMap.enabled = false
        renderer.autoClear = false
        blurUniforms.uSource.value = rawRT.texture
        blurUniforms.uRaw.value = rawRT.texture
        blurUniforms.uDir.value.set(1.0 / proj.w, 0.0)
        blurUniforms.uProjScalePx.value = (0.5 * proj.w * proj.projX) / Math.max(proj.u1 - proj.u0, 0.01)
        blurUniforms.uIsVertical.value = 0.0
        renderer.setRenderTarget(tempHRT)
        renderer.setViewport(0, 0, proj.w / dpr, proj.h / dpr)
        blurQuad.render(renderer)

        // --- PASS 3: 7-Tap Vertical Bilateral Burley Blur + Signed Delta (tempHRT -> deltaRT) ---
        blurUniforms.uSource.value = tempHRT.texture
        blurUniforms.uRaw.value = rawRT.texture
        blurUniforms.uDir.value.set(0.0, 1.0 / proj.h)
        blurUniforms.uProjScalePx.value = (0.5 * proj.h * proj.projY) / Math.max(proj.v1 - proj.v0, 0.01)
        blurUniforms.uIsVertical.value = 1.0
        renderer.setRenderTarget(deltaRT)
        renderer.setViewport(0, 0, proj.w / dpr, proj.h / dpr)
        blurQuad.render(renderer)
      }

      // --- PASS 4: Composite Signed Delta onto Active Render Target & Viewport ---
      compUniforms.uSceneTex.value = sceneRT.texture
      compUniforms.uDeltaTex.value = deltaRT.texture
      compUniforms.uCropUV.value.set(proj.u0, proj.v0, proj.u1, proj.v1)
      compUniforms.uViewportPx.value.set(vpW, vpH)
      compUniforms.uShowBox.value = showBox ? 1.0 : 0.0
      compUniforms.uSSSActive.value = wouldBlur ? 1.0 : 0.0
      compUniforms.uApplyShoulder.value = skinUniforms[0]?.uApplyShoulder?.value ?? 1.0

      renderer.setRenderTarget(savedTarget, savedCubeFace, savedMipLevel)
      renderer.setViewport(savedViewport)
      renderer.setScissor(savedScissor)
      renderer.setScissorTest(savedScissorTest)
      compQuad.render(renderer)
    } finally {
      for (const u of skinUniforms) {
        u.uDeltaSSSMode.value = 0.0
        u.uSkinOnlyPass.value = 0.0
      }
      for (const [obj, mat] of depthSwaps) {
        obj.material = mat
        obj.visible = true
      }
      for (const obj of hiddenInAthlete) obj.visible = true
      for (const obj of hiddenTop) obj.visible = true
      for (const m of skinList) m.visible = true

      if (savedView) {
        camera.view = savedView
        camera.updateProjectionMatrix()
      } else {
        camera.clearViewOffset()
      }

      renderer.setRenderTarget(savedTarget, savedCubeFace, savedMipLevel)
      renderer.setViewport(savedViewport)
      renderer.setScissor(savedScissor)
      renderer.setScissorTest(savedScissorTest)
      renderer.setClearColor(savedClearColor, savedClearAlpha)
      renderer.autoClear = savedAutoClear
      renderer.autoClearColor = savedAutoClearColor
      renderer.autoClearDepth = savedAutoClearDepth
      renderer.shadowMap.autoUpdate = savedShadowAuto
      renderer.shadowMap.enabled = savedShadowEnabled
    }

    lastMs = performance.now() - t0
  }

  function dispose() {
    sceneRT?.dispose()
    rawRT?.dispose()
    tempHRT?.dispose()
    deltaRT?.dispose()
    blurQuad.material.dispose()
    blurQuad.dispose()
    compQuad.material.dispose()
    compQuad.dispose()
    depthOnlyMat.dispose()
    sceneRT = rawRT = tempHRT = deltaRT = null
  }

  return {
    render,
    get sssActive() {
      return sssActive
    },
    get lastMs() {
      return lastMs
    },
    get cropRect() {
      return cropRect
    },
    dispose,
  }
}
