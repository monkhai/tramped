import {readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'

// Keep the web game's two distinct skeletons. We omit only procedural mesh
// construction, retaining the original joint transforms and shape functions.
export function installRuntime(b,graphics,transform){
  b.onResolve({filter:/^arena-bed$/},()=>({path:resolve('native-bed.js')}))
  b.onLoad({filter:/web\/spring-flight\.js$/},({path})=>transform(path,[
    ['export class SpringFlight',"import {startBed} from 'arena-bed'\nexport class SpringFlight"],
    ['this.dynamics=new SpringBed(this.settings.progressive','this.dynamics=startBed(this.dynamics,this.settings.progressive']
  ]))
  // The inertia pass consumes only the scalar. Sole contact still samples
  // both socks on every query for the actual support point.
  b.onLoad({filter:/web\/flight\.js$/},({path})=>transform(path,[
    ['return measure(rig).inertia',"return measure(rig,'inertia')"]
  ]))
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
  b.onLoad({filter:/studies\/trampoline\/springs\.js$/},({path})=>transform(path,[
    ['  function stretch(heightAt){',`  const springs=new Float64Array(144+anchors.length*12)
  springs[0]=7;springs[1]=anchors.length
  for(let i=0;i<anchors.length;i++)springs.set(anchors[i],144+4*i)
  const matrices=new Float32Array(springs.buffer,(144+anchors.length*4)*8,16*anchors.length)
  function stretch(heightAt){
    const grid=globalThis.bedGrid,fall=globalThis.bedFall
    if(grid?.length===140||fall){
      springs[142]=fall?1:0
      if(fall)for(let i=2;i<=6;i++)springs[i]=fall[i]
      else springs.set(grid,2)
      globalThis.arenaMesh(springs)
      coils.instanceMatrix.array.set(matrices)
      coils.instanceMatrix.needsUpdate=true
      coils.boundingSphere=null
      return
    }`]
  ]))
  b.onLoad({filter:/studies\/trampoline\/bed\.js$/},({path})=>transform(path,[
    ['export function createBed(dimensions){',"import {prepareBed} from 'arena-rig'\nexport function createBed(dimensions){"],
    [/  const xs=new Float64Array[^\n]+/,'  const bend=prepareBed(position)'],
    [/    for\(let i=0;i<=nx;i\+\+\)span\(hx[\s\S]*?    position.needsUpdate=normal.needsUpdate=true/,'    bend(null,d,x,z,hx,hz,nx,nz)'],
    [/    for\(let k=0;k<position.count;k\+\+\)[\s\S]*?    position.needsUpdate=normal.needsUpdate=true/,'    bend(grid)']
  ]))
}
