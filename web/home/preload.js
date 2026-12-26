import {readArena, readAthlete, viewerOptions} from './options.js'

// Only request the two maps and the lighting table used by this renderer.
// Match Three's anonymous image requests and fetch()'s credentials mode.
const art = __ART__
const athlete = readAthlete()
for (const href of [art.weave, ...art[athlete]]) {
  const link = document.createElement('link')
  link.rel = 'preload'
  link.as = href.endsWith('.bin') ? 'fetch' : 'image'
  link.crossOrigin = 'anonymous'
  link.href = href
  document.head.append(link)
}

const params = new URLSearchParams(location.search)
if (art.paintings) {
  const {name, compare} = viewerOptions(params, athlete, art.paintings)
  if (compare) {
    const link = document.createElement('link')
    link.rel = 'preload'
    link.as = 'image'
    link.href = art.paintings[name]
    document.head.append(link)
  }
}

// Generate the court while the renderer and textures are in flight. Skip it
// entirely in championships. The synchronous painter remains the fallback
// for offline pages, blocked workers and interrupted connections.
const page = document.currentScript.dataset.page
const arena = params.get('arena') ?? readArena()
if (page !== 'turntable' && (!arena || arena === 'gym') && typeof Worker !== 'undefined') {
  globalThis.trampedCourt = new Promise(resolve => {
    let worker, timer
    function finish(data) {
      clearTimeout(timer)
      worker?.terminate()
      resolve(data)
    }
    try {
      worker = new Worker(art.court)
      worker.onmessage = event => finish(event.data)
      worker.onerror = () => finish()
      timer = setTimeout(finish, 4000)
      worker.postMessage(page === 'dmt')
    } catch { finish() }
  })
}
