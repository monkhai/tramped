import {readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'

// Keep the web game's two distinct skeletons. We omit only procedural mesh
// construction, retaining the original joint transforms and shape functions.
export function installRuntime(b,graphics,transform){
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
  b.onLoad({filter:/web\/visuals\/rig\.js$/},({path})=>transform(path,[
    [/import pike[\s\S]*?import \{fittedPose,fitArms\}/,'import {fittedPose,fitArms}'],
    [/import \{fitUpper\}[\s\S]*?export function displayRig/,'export function displayRig'],
    [/  const rig=createAthlete\(\{[\s\S]*?  fitHead\(rig.joints.neck\)/,'  const rig=createAthlete({state,arms:fitArms})'],
    [/  \/\/ Establish the pike[\s\S]*?  rig.applyPose\(\{\}\)/,'  // Calf targets were fitted to the saved pike during the bake.']
  ]))
  b.onLoad({filter:/web\/visuals\/athlete\.js$/},()=>({contents:
    "import {displayRig} from './rig.js'\nimport {shadeAthlete} from './shading.js'\n"+
    "import {read} from 'arena-rig'\nexport function lighting(){}\n"+
    "export function performanceAthlete(){const rig=displayRig();globalThis.artMaps=[read('map0'),read('map1')];shadeAthlete(rig);return rig}"}))
  // Keep the approved model, share its moving bed and spring adapters.
  b.onResolve({filter:/^\.\/(bed|springs)\.js$/},({path,importer})=>
    importer===join(graphics,'studies/trampoline/model.js')?
      {path:resolve('../studies/trampoline',path)}:undefined)
}
