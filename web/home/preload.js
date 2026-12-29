import {readAthlete, viewerOptions} from './options.js'

// Game and viewer use the same body, textiles and light field. Fetch only
// the selected fit. The viewer has no room and only needs art in split view.
const art = __ART__
const athlete = readAthlete()
export function preload(files) {
  for (const href of files) {
    const link = document.createElement('link')
    link.rel = 'preload'
    link.as = href.endsWith('.bin') ? 'fetch' : 'image'
    link.crossOrigin = 'anonymous'
    link.href = href
    document.head.append(link)
  }
}
preload([...art.shared, ...art[athlete]])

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
