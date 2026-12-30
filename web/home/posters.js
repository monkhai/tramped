import {posterUrl, readAthlete} from './options.js'

// Start the two large images before the stylesheet blocks the menu script.
const athlete = readAthlete()
for (const pose of ['tuck','entry']) {
  const link = document.createElement('link')
  link.rel = 'preload'
  link.as = 'image'
  link.href = posterUrl(pose, athlete)
  document.head.append(link)
}
