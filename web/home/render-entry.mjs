// Optional art build. Deployment uses the checked-in WebP, without Chromium or cwebp.
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {renderer} from '../../scripts/athlete/offscreen.mjs'
import {savedClips} from '../../transition/saved-clips.mjs'

const clips = await savedClips()
const frame = await renderer('home/render-entry.js', render => render('entry', clips))
const file = fileURLToPath(new URL('assets/entry.webp', import.meta.url))
execFileSync('cwebp', ['-quiet', '-q', '93', '-m', '6', '-sharp_yuv', '-o', file, '--', '-'],
  {input:Buffer.from(frame, 'base64')})
