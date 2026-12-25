// Optional art build. Deployment uses the checked-in WebP, without Chromium or cwebp.
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {renderer} from '../../scripts/athlete/offscreen.mjs'
import {savedClips} from '../../transition/saved-clips.mjs'

const clips = await savedClips()
const athlete = process.argv[2] === 'female' ? 'female' : 'male'
await renderer('home/render-entry.js', async render => {
  function save(name, frame) {
    const file = fileURLToPath(new URL('assets/' + name + '.webp', import.meta.url))
    execFileSync('cwebp', ['-quiet', '-q', '93', '-m', '6', '-sharp_yuv', '-o', file, '--', '-'],
      {input:Buffer.from(frame, 'base64')})
  }
  const suffix = athlete === 'female' ? '-female' : ''
  if (process.argv.includes('--vault')) return save('vault' + suffix, await render('vault', athlete))
  save('tuck' + suffix, await render('tuck', athlete))
  save('entry' + suffix, await render('entry', clips, athlete))
})
