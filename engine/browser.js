import bytes from './tramped.wasm'
import {createKernel} from './wasm.js'
import {useEngine} from './runtime.js'

// Embedded by esbuild, including for file:// play. Pick the backend once
// before startup. Never restart a live simulation after a numerical error.
if(typeof WebAssembly!=='undefined'){
  try{
    useEngine(createKernel(bytes))
  }catch(error){
    // For example a content security policy may forbid compiling Wasm.
    if(!(error instanceof WebAssembly.CompileError))throw error
    console.warn('Tramped is using JavaScript for this session.',error)
  }
}
