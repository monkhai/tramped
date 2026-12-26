import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {rulesVersion} from '../web/ranked/version.js'

// HTTP admission and the live verifier must agree on a build. Only a
// local checkout needs the WASM digest to identify it.
export const build = process.env.VERCEL_GIT_COMMIT_SHA ||
  'local-' + rulesVersion + '-' + createHash('sha256')
    .update(readFileSync(new URL('../engine/tramped.wasm',import.meta.url))).digest('hex').slice(0,16)
