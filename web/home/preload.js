import {readAthlete, viewerOptions} from './options.js'
import {paintInWorker, warmCourt} from './warm.js'

// Load only the selected gymnast’s images and lighting.
const art = __ART__
const athlete = readAthlete()
const [url, fiber] = art[athlete]
const fitted = athlete === 'female'
const light = document.createElement('link')
light.rel = 'preload'
light.as = 'fetch'
light.crossOrigin = 'anonymous'
light.href = url
document.head.append(light)

// Start decoding while the browser is parsing the game. The maps have
// no color profile and carry a single data channel, not display color.
const maps = globalThis.trampedMaps = new Map()
for (const href of [art.weave, fiber]) {
  if (typeof createImageBitmap === 'function') {
    maps.set(href, fetch(href).then(async response => {
      if (!response.ok) return
      return createImageBitmap(await response.blob(), {colorSpaceConversion:'none', premultiplyAlpha:'none'})
    }).catch(() => undefined))
  } else {
    const link = document.createElement('link')
    link.rel = 'preload'
    link.as = 'image'
    link.crossOrigin = 'anonymous'
    link.href = href
    document.head.append(link)
  }
}

const params = new URLSearchParams(location.search)
if (art.paintings) {
  const {name, compare} = viewerOptions(params, athlete, art.paintings)
  if (compare) {
    // Pass the image itself to the viewer. A cached link preload can
    // finish before the module runs and trigger a second image lookup.
    const image = globalThis.trampedPainting = new Image()
    image.src = art.paintings[name]
  }
}

if (typeof Worker !== 'undefined') {
  const pelvis = fitted ? art.pelvis : null
  const task = Promise.all([1,-1].map(side => paintInWorker(art.panels, {side,pelvis})))
    .then(([a,b]) => a && b ? {1:a, '-1':b} : undefined)
  globalThis.trampedPanels = {athlete, task}
}
const page = document.currentScript.dataset.page
if (page !== 'turntable') warmCourt(page === 'dmt', art.court)
