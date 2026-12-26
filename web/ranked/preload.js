import {request} from './api.js'
import {readAthlete} from '../home/options.js'

// Fetch the three assets this gymnast will need alongside the renderer.
for (const href of [__ART__.weave,...__ART__[readAthlete()]]) {
  const link = document.createElement('link')
  link.rel = 'preload'
  link.as = href.endsWith('.png') ? 'image' : 'fetch'
  link.crossOrigin = 'anonymous'
  link.href = href
  document.head.append(link)
}

// While those bytes arrive, reserve only the explicitly requested attempt.
// The live clock still starts in the gym, after the server says ready.
if (new URLSearchParams(location.search).get('ranked')==='1') {
  const event = location.pathname.startsWith('/dmt') ? 'dmt' : 'trampoline'
  const started = performance.now()
  const pending = request('begin',{event}).then(grant=>({grant}),error=>({error}))
  const cancel = ({id}) => request('cancel',{id}).catch(() => {})
  const leave = () => {
    delete window.takeRankedStart
    pending.then(({grant}) => grant && cancel(grant))
  }
  addEventListener('pagehide',leave,{once:true})
  window.takeRankedStart = async () => {
    delete window.takeRankedStart
    removeEventListener('pagehide',leave)
    const {grant,error} = await pending
    if (error) throw error
    if (performance.now()-started<20000) return grant
    // A very slow download can consume the 25-second reservation.
    await cancel(grant)
    return request('begin',{event})
  }
}
