// Node test preloader for the exact backend used by standalone HTML.
import {readFileSync} from 'node:fs'
import {useEngine} from './runtime.js'
import {createKernel} from './wasm.js'
import {verifyWasm} from './source.mjs'

verifyWasm()
useEngine(createKernel(readFileSync(new URL('./tramped.wasm',import.meta.url))))
