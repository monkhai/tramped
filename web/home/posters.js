import {detectCurrentMobileBrowser} from './mobile-gate.js'
import {posterUrl, readAthlete} from './options.js'

const mobile = detectCurrentMobileBrowser()
const athlete = readAthlete()
const preloadImage = pose => {
  const link = document.createElement('link')
  link.rel = 'preload'
  link.as = 'image'
  link.href = posterUrl(pose, athlete)
  document.head.append(link)
}

if (mobile.mobile) {
  document.documentElement.dataset.mobileGate = mobile.platform
  preloadImage('tuck')
} else {
  // The original site served Free Play at /. Keep old Trampoline links opening the game.
  const params = new URLSearchParams(location.search)
  // Return from the gym onto the board's navy background on first paint.
  if (['trampoline','dmt'].includes(params.get('board'))) document.documentElement.dataset.boardEntry = ''
  const oldOptions = ['start', 'feel', 'controls', 'stats', 'bed', 'lift']
  if (params.has('demo') || oldOptions.some(key => params.has(key))) {
    for (const key of oldOptions) params.delete(key)
    const query = params.toString()
    location.replace('/trampoline.html' + (query ? '?' + query : '') + location.hash)
  } else {
    // Start the two large images before the stylesheet blocks the menu script.
    for (const pose of ['tuck','entry']) preloadImage(pose)
  }
}
