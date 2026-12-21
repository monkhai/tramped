import {fileURLToPath} from 'node:url'
import {verifyWasm} from './source.mjs'

verifyWasm()
export const engineBundle={
  inject:[fileURLToPath(new URL('./browser.js',import.meta.url))],
  loader:{'.png':'dataurl','.bin':'binary','.wasm':'binary'}
}
