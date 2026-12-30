import {readArena} from './options.js'

// Overlap painting with the rest of the download, including parsing the
// inline bundle on a file:// launch. A blocked worker leaves JS in charge.
export function warmCourt(lane, url, source) {
  const arena = new URLSearchParams(location.search).get('arena') ?? readArena()
  if ((arena && arena !== 'gym') || typeof Worker === 'undefined') return
  globalThis.trampedCourt = paintInWorker(url, lane, source)
}

export function paintInWorker(url, parameter, source) {
  return new Promise(resolve => {
    let worker, timer, blob
    function finish(data) {
      clearTimeout(timer)
      worker?.terminate()
      if (blob) URL.revokeObjectURL(blob)
      resolve(data)
    }
    try {
      if (source) blob = URL.createObjectURL(new Blob([source], {type:'text/javascript'}))
      worker = new Worker(blob ?? url)
      worker.onmessage = event => finish(event.data)
      worker.onerror = () => finish()
      timer = setTimeout(finish, 4000)
      worker.postMessage(parameter)
    } catch { finish() }
  })
}
