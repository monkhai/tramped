import {leaderboardAvailable,rankedSocket} from './api.js'
import {readArena,readAthlete} from '../home/options.js'

// The same venue still used on Home can stand in for the first frame
// while the 3D renderer loads. No second full-screen loading page.
const params = new URLSearchParams(location.search)
const event = location.pathname.startsWith('/dmt') ? 'dmt' : 'trampoline'
const requested = params.get('arena') ?? readArena()
const arena = __VENUES__.includes(requested) ? requested : 'gym'
const view = matchMedia('(orientation:portrait)').matches ? 'portrait' : 'landscape'
document.documentElement.style.setProperty('--venue-still',`url(/arenas/${arena}-${event}-${view}.webp)`)

// Fetch the three assets this gymnast will need alongside the renderer.
for (const href of [__ART__.weave,...__ART__[readAthlete()]]) {
  const link = document.createElement('link')
  link.rel = 'preload'
  link.as = href.endsWith('.png') ? 'image' : 'fetch'
  link.crossOrigin = 'anonymous'
  link.href = href
  document.head.append(link)
}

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
