import {createHash} from 'node:crypto'
import {readFileSync,readdirSync} from 'node:fs'

const dir=new URL('./',import.meta.url)
export function sourceStamp(){
  const hash=createHash('sha256')
  const inputs=readdirSync(dir).filter(x=>/\.(cpp|hpp|h)$/.test(x)).sort()
  for(const name of [...inputs,'build.mjs','source.mjs']){
    hash.update(name+'\0')
    hash.update(readFileSync(new URL(name,dir)))
  }
  return hash.digest()
}

// A normal web build only needs Node. Catch stale generated code before
// bundling a local C++ edit with an older or incompatible Wasm module.
export function verifyWasm(){
  const module=new WebAssembly.Module(readFileSync(new URL('tramped.wasm',dir)))
  const [stamp]=WebAssembly.Module.customSections(module,'sources')
  if(!stamp||!sourceStamp().equals(Buffer.from(stamp)))
    throw Error('Shared C++ code changed. Run npm run engine before rebuilding the games.')
  return module
}
