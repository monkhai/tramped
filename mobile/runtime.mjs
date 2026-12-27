import {readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

// Keep the web game's two distinct skeletons. We omit only procedural mesh
// construction, retaining the original joint transforms and shape functions.
export function installRuntime(b,graphics,transform){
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
  // Metal reads the final vertex streams and woven bed pixels. Avoid
  // extruding the frame and painting WebGL bump maps on every selection.
  b.onLoad({filter:/trampoline\/supports\.js$/},()=>({contents:"export {createSupports} from 'arena-rig'"}))
  b.onLoad({filter:/trampoline\/pads\.js$/},({path})=>transform(path,[
    [/export function createPads\(\)\{[\s\S]*?\n\}/,"export {createPads} from 'arena-rig'"]
  ]))
  b.onLoad({filter:/trampoline\/bed\.js$/},({path})=>transform(path,[
    ['export function createBed(dimensions)',"import {bedMesh} from 'arena-rig'\nexport function createBed(dimensions)"],
    [/  const geometry=new T.PlaneGeometry[^\n]+\n  const bed=new T.Mesh\(geometry,createFabric\(\)\)/,
      '  const bed=bedMesh(2*hx,2*hz,nx,nz)\n  const {geometry}=bed']
  ]))
  b.onLoad({filter:/web\/visuals\/rig\.js$/},({path})=>transform(path,[
    [/import pike[\s\S]*?import \{fittedPose,fitArms\}/,'import {fittedPose,fitArms}'],
    [/import \{fitUpper\}[\s\S]*?export function displayRig/,'export function displayRig'],
    [/  const binding=math[\s\S]*?  fitHead\(rig.joints.neck,female\)/,'  const rig=createAthlete({state,arms:fitArms})\n  rig.female=female'],
    [/  \/\/ Establish the pike[\s\S]*?  rig.applyPose\(\{\}\)/,'  // Calf targets were fitted to the saved pike during the bake.']
  ]))
  b.onLoad({filter:/web\/visuals\/athlete\.js$/},()=>({contents:
    "import {displayRig} from './rig.js'\nimport {shadeAthlete} from './shading.js'\n"+
    "export function lighting(){}\n"+
    "export function performanceAthlete(athlete){const rig=displayRig(athlete);shadeAthlete(rig);return rig}"}))
}
