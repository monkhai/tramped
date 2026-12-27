import {readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

// Keep the web game's two distinct skeletons. We omit only procedural mesh
// construction, retaining the original joint transforms and shape functions.
export function installRuntime(b,graphics){
  // The live scene uses Three's transforms, geometry and math. Only Metal
  // draws it, so JavaScriptCore doesn't need the WebGL shader library.
  const core=fileURLToPath(import.meta.resolve('three/src/Three.Core.js'))
  b.onResolve({filter:/^three$/},()=>({path:core}))
  b.onResolve({filter:/^arena-rig$/},()=>({path:resolve('native-rig.js')}))
  b.onResolve({filter:/^arena-transform$/},()=>({path:'transform',namespace:'precomputed'}))
  b.onLoad({filter:/.*/,namespace:'precomputed'},()=>{
    const body=readFileSync(join(graphics,'pose/body.js'),'utf8')
    const fn=body.match(/function transform\(joint\) \{[\s\S]*?\n\}/)[0]
    // applyPose has already updated the entire skeleton before deform().
    const current=fn.replace('joint.getWorldPosition(move2)','move2.setFromMatrixPosition(joint.matrixWorld)')
    if(fn===current)throw Error('Unexpected joint transform')
    return {contents:"import * as T from 'three'\nexport "+current,resolveDir:process.cwd()}
  })
  b.onLoad({filter:/pose\/athlete\.js$/},({path})=>{
    if(!path.startsWith(graphics))return {contents:"export {createAthlete} from 'arena-rig'"}
    // The saved display skeleton predates the shared skeleton module.
    const code=readFileSync(path,'utf8')
    const skeleton=code.slice(code.indexOf('export function createAthlete'),code.indexOf('  // Record the garment'))
      .replace('createAthlete()', 'createAthlete(finish)')
      .replace(/    bend\.push\(addLeg[^\n]+/,'')
      .replace(/  const \{deform,dress\}=addBody[^\n]+/,'  const {deform,dress}=nativeRig(root,base,joints,sides,finish)')
    if(!skeleton.includes('nativeRig')||skeleton.includes('addLeg'))throw Error('Skeleton adapter no longer matches '+path)
    return {contents:"import * as THREE from 'three'\nimport {nativeRig} from 'arena-rig'\n"+
      'const rad=Math.PI/180,smooth=THREE.MathUtils.smoothstep\n'+
      code.match(/function node\(parent,[\s\S]*?\n\}/)[0]+'\n'+skeleton+
      '\n  return {root,joints,applyPose,sides,dress}\n}'}
  })
  b.onLoad({filter:/web\/gym\.js$/},()=>({contents:"export {createGym} from 'arena-rig'"}))
}
