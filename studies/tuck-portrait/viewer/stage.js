import {Box3, LoadingManager, OrthographicCamera, Raycaster, Vector3, WebGLRenderer} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {DRACOLoader} from 'three/addons/loaders/DRACOLoader.js'
import {finish} from './finish.js'

export const decode = encoded => Uint8Array.from(atob(encoded), ch => ch.charCodeAt(0))

// On a wide stage, keep a full-length overview beside a linked inspection
// camera. Both rectangles refer to the same scene, in CSS pixels.
export function framing(items, view, area) {
  if (items.length !== 1 || !items[0].model.upright || area.width < 690 ||
      area.width < area.height * 1.24) return null
  const w = Math.round(area.width * 0.36)
  const h = area.height
  const {size} = items[0].model
  const tilt = Math.abs(view.tilt) * Math.PI / 180
  const radius = Math.hypot(size.x, size.z)
  const field = size.y * Math.cos(tilt) + radius * Math.sin(tilt)
  const overview = Math.max(field*1.07, radius*1.035*h/w)
  const detail = Math.max(overview*0.47, radius*1.035*h/(area.width-w))
  const rise = Math.max(0, field/2 - detail*0.45)
  return {w, h, overview, detail, rise}
}

export function createStage(canvas, assets) {
  const context = canvas.getContext('webgl2', {antialias:true, alpha:false})
  if (!context) return null
  const renderer = new WebGLRenderer({canvas, context})
  renderer.setClearColor(0xfcf3eb)
  renderer.autoClear = false
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.05, 12)
  const overview = camera.clone()
  const ray = new Raycaster()
  let lastPick
  const manager = new LoadingManager()
  manager.setURLModifier(url => url.endsWith('.wasm') ? assets.wasm : assets.wrapper)
  const draco = new DRACOLoader(manager).setWorkerLimit(2)
  const loader = new GLTFLoader().setDRACOLoader(draco)
  const surface = finish()
  const models = new Map()

  // Decode on demand. Subsequent visits reuse geometry, the same shader
  // program and one WebGL context, even when all five poses are visible.
  async function load(shape) {
    const {scene} = await loader.parseAsync(decode(shape.model).buffer, '')
    scene.traverse(part => {
      if (!part.isMesh) return
      if (part.geometry.attributes.color?.itemSize !== 4) throw new Error('Missing studio colours')
      part.material.dispose()
      part.material = surface
    })
    const bounds = new Box3().setFromObject(scene)
    const center = bounds.getCenter(new Vector3())
    const size = bounds.getSize(new Vector3())
    return {scene, center, size, upright:!['pike','tuck'].includes(shape.id)}
  }

  function prepare(shape) {
    if (!models.has(shape)) models.set(shape, load(shape))
    return models.get(shape)
  }

  // Keep a selected point on the mesh as we orbit. A click in the
  // margin selects that height on the centre line of the overview.
  function pick(model, x, y) {
    ray.setFromCamera({x,y},overview)
    // Wheel events zoom the detail without changing the overview ray.
    // A new angle, position or pose must pick again.
    if (model === lastPick?.model && ray.ray.equals(lastPick.ray)) return lastPick.point
    const hit = ray.intersectObject(model.scene)[0]
    const point = hit?.point ?? new Vector3(0,y,model.center.clone().project(overview).z).unproject(overview)
    lastPick = {model,point,ray:ray.ray.clone()}
    return point
  }

  let width, height, density
  function draw(items, view, area, split) {
    // Supersample thin curls, fingernails and the edge of the uniform on
    // 1x screens. Bound the drawing buffer on large Retina monitors.
    const coverage = Math.sqrt(4_000_000 / Math.max(1, area.width * area.height))
    const ratio = Math.min(2, coverage, Math.max(1.5, window.devicePixelRatio || 1))
    if (width !== area.width || height !== area.height || density !== ratio) {
      width = area.width
      height = area.height
      density = ratio
      renderer.setDrawingBufferSize(width, height, density)
    }
    renderer.setScissorTest(false)
    renderer.clear()
    renderer.setScissorTest(true)
    const yaw = view.yaw * Math.PI / 180
    const tilt = view.tilt * Math.PI / 180
    const eye = new Vector3(Math.sin(yaw)*Math.cos(tilt), Math.sin(tilt), Math.cos(yaw)*Math.cos(tilt))
    const group = items.length > 1
    const ports = split ? [
      {model:items[0].model, rect:{left:area.left, bottom:area.bottom, width:split.w, height}, fixed:true},
      {model:items[0].model, rect:{left:area.left+split.w, bottom:area.bottom, width:width-split.w, height}},
    ] : items
    for (const {model, rect, fixed} of ports) {
      const {scene, center, size, upright} = model
      const {width:w, height:h} = rect
      if (!w || !h) continue
      const left = rect.left - area.left
      const bottom = area.bottom - rect.bottom
      renderer.setViewport(left, bottom, w, h)
      renderer.setScissor(left, bottom, w, h)
      // Keep the camera scale constant during a turn. In the lineup the
      // three extended shapes use one scale and the same toe line.
      const line = group && upright
      const span = line ? 2.42 : size.y
      const radius = line ? 0.58 : Math.hypot(size.x, size.z)
      const field = span*Math.abs(Math.cos(tilt)) + radius*Math.abs(Math.sin(tilt))
      const extent = split ? split.detail : Math.max(field*1.07, radius*1.035*h/w)
      const full = fixed ? split.overview : extent / view.zoom
      camera.top = full/2
      camera.bottom = -camera.top
      camera.right = camera.top*w/h
      camera.left = -camera.right
      camera.updateProjectionMatrix()
      const focus = center.clone()
      if (line) focus.y = 0.099
      camera.position.copy(eye).multiplyScalar(5).add(focus)
      camera.lookAt(focus)
      if (!fixed) {
        let x = -view.x * full/h
        let y = view.y * full/h
        if (split) {
          if (view.anchor) {
            const pin = view.anchor.clone().project(overview)
            x += pin.x * split.overview * split.w / (2*h)
            y += pin.y * split.overview / 2
          } else y += split.rise
          // As the figure turns end-on, the pan range shrinks with it.
          const maxX = Math.max(0, (radius - 0.9*full*w/h)/2)
          const maxY = Math.max(0, (field - 0.9*full)/2)
          x = Math.max(-maxX,Math.min(maxX,x))
          y = Math.max(-maxY,Math.min(maxY,y))
        }
        camera.translateX(x)
        camera.translateY(y)
      }
      renderer.render(scene, camera)
      if (fixed) overview.copy(camera)
    }
  }
  return {prepare, draw, pick}
}
