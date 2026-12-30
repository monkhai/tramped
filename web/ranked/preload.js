import {leaderboardAvailable,rankedSocket} from './api.js'
import {isMobileBrowser} from '../home/mobile-gate.js'
import {previewUrl} from '../home/options.js'
import {preload} from '../home/preload.js'

if (isMobileBrowser()) {
  location.replace('/')
} else {
// The same venue still used on Home can stand in for the first frame
// while the 3D renderer loads. No second full-screen loading page.
const params = new URLSearchParams(location.search)
const event = location.pathname.startsWith('/dmt') ? 'dmt' : 'trampoline'
// Direct links without a venue always start in the gym, even if the
// home poster has a different saved selection.
const requested = params.get('arena')
const arena = Object.hasOwn(__VENUES__,requested) ? requested : 'gym'
const view = matchMedia('(orientation:portrait)').matches ? 'portrait' : 'landscape'
document.documentElement.style.setProperty('--venue-still','url('+previewUrl(arena,event,view)+')')
preload([__ART__.floor,...__ART__.rooms[__VENUES__[arena]]])

// Start the one socket alongside the download for explicit ranked links.
// Hand the renderer the first message if it arrived before the gym did.
leaderboardAvailable().then(enabled => {
  if (!enabled || params.get('ranked')!=='1') return
  const socket = rankedSocket(event)
  const pending = {socket}
  socket.onmessage = message => { pending.message = message }
  socket.onclose = close => { pending.close = close }
  const leave = () => {
    delete window.takeRankedStart
    socket.close()
  }
  // Leave time to start jumping after an unusually slow asset download.
  const timer = setTimeout(leave,15000)
  addEventListener('pagehide',leave,{once:true})
  window.takeRankedStart = () => {
    delete window.takeRankedStart
    clearTimeout(timer)
    removeEventListener('pagehide',leave)
    return pending
  }
})
}
