import {setBedKernel} from './bed.js'

// The renderers supply the native entry points once, before constructing
// any rigs. Keeping the default null preserves the pure JS simulations.
export let math=null
export function useEngine(api,options){
  setBedKernel(api?.step,{...options,bindBed:api?.bindBed})
  math=api
}
