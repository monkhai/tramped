// Run with "node scripts/check-outline.mjs" or add --json for machine-readable rows.
// The check operates on mesh edges without rendering the scene or touching the card.
import {shot,angles} from '../pose/turnaround.js'
import { Vector3 } from 'three'
import { createAthlete } from '../pose/athlete.js'
import { stance } from '../pose/stance.js'

// Hand-checked edge samples in design/concepts/character-card.png, 1774 x 887.
// [name, scanline, front L/R, right profile L/R, optional inner subject L/R].
// Boundaries are first foreground and first background pixels. Samples where
// the hands obscure part of the front view include the torso/legs separately.
const landmarks = [
  ['Shoulder',182,109,279,703,783],
  ['Shoulder',191,99,290,700,789],
  ['Shoulder',205,88,299,695,800],
  ['Deltoid',219,83,304,692,808],
  ['Deltoid',235,82,305,690,815],
  ['Deltoid',253,83,304,691,818],
  ['Upper arm',280,77,310,697,816],
  ['Upper arm',301,77,308,703,815,128,260],
  ['Elbow',316,76,310,708,814,132,257],
  ['Elbow',331,71,315,712,814,133,255],
  ['Forearm',345,69,317,714,812,132,256],
  ['Forearm',359,65,320,714,812,131,257],
  ['Forearm',369,64,321,713,811,129,258],
  ['Forearm',380,64,321,709,811,128,260],
  ['Forearm',404,64,320,697,811,121,266],
  ['Wrist',430,65,320,693,812,116,271],
  ['Wrist',446,63,321,695,812,114,274],
  ['Palm',462,66,318,700,809,112,275],
  ['Palm',480,67,317,707,808,110,277],
  ['Fingers',490,68,317,706,808,110,278],
  ['Fingers',513,78,307,704,806,110,278],
  ['Fingers',526,89,297,704,804,110,277],
  ['Fingers',531,94,293,704,803,110,277],
  ['Thigh',543,111,277,705,800],
  ['Thigh',570,112,275,708,795],
  ['Thigh',601,116,271,708,788],
  ['Knee',626,115,273,705,782],
  ['Knee',641,113,272,701,776],
  ['Calf',668,110,277,697,768],
  ['Calf',685,108,279,695,765],
  ['Calf',712,109,278,696,762],
  ['Shin',742,110,277,699,760],
  ['Shin',780,115,272,704,758],
  ['Cuff',802,119,270,704,760],
  ['Cuff',814,118,269,707,766],
  ['Sock',832,115,274,706,792],
  ['Sock',839,109,280,705,812],
  ['Sock',845,102,288,705,825],
  ['Foot',849,98,292,705,827],
  ['Foot',855,98,291,713,826]
]

const rig = createAthlete()
rig.applyPose(stance)
rig.root.updateMatrixWorld(true)

// Match the full-body framing and orthographic camera in pose/model.js and
// pose/scene.js. Both cameras pitch toward their target at y = -0.032 m.
const {scale:unit,pitch}=shot
function profile(front) {
  const rows = Array.from({length:887}, () => [Infinity,-Infinity,Infinity,-Infinity])
  const v = new Vector3()
  rig.root.traverse(mesh => {
    if (!mesh.isMesh) return
    const {position,bindPoint} = mesh.geometry.attributes
    const index = mesh.geometry.index.array
    const x = new Float64Array(position.count), y = new Float64Array(position.count)
    for (let i=0;i<position.count;i++) {
      v.fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld)
      x[i] = front ? angles[0][2] - unit*v.z : angles[2][2] + unit*v.x
      y[i] = shot.center - unit*((v.y-shot.targetY)*Math.cos(pitch) - (front?v.x:v.z)*Math.sin(pitch))
    }
    function edge(a,b) {
      if(y[a]>y[b]) [a,b]=[b,a]
      const from = Math.ceil(y[a]-.5), to = Math.ceil(y[b]-.5)
      const center = !bindPoint || (bindPoint.getW(a)<.5 && bindPoint.getW(b)<.5)
      for (let row=from;row<to;row++) {
        const sample = x[a]+(x[b]-x[a])*(row+.5-y[a])/(y[b]-y[a])
        const extent = rows[row]
        extent[0] = Math.min(extent[0],sample)
        extent[1] = Math.max(extent[1],sample)
        if (center) {
          extent[2] = Math.min(extent[2],sample)
          extent[3] = Math.max(extent[3],sample)
        }
      }
    }
    // Intersect each triangle with the horizontal pixel centres. Using
    // vertex extents alone loses the outer edge on sparse curved sections.
    for (let i=0;i<index.length;i+=3) {
      const a=index[i], b=index[i+1], c=index[i+2]
      edge(a,b)
      edge(b,c)
      edge(c,a)
    }
  })
  return rows
}

const front=profile(true), side=profile(false)
const samples=landmarks.map(([part,y,...target])=>{
  const [left,right,innerL,innerR] = front[y]
  const [back,forward] = side[y]
  const actual = [left,right,back,forward,innerL,innerR].slice(0,target.length)
  if (!actual.every(Number.isFinite)) throw Error('Missing measurement at y='+y)
  const delta = actual.map((x,i)=>+(x-target[i]).toFixed(1))
  return {part,y,target,actual:actual.map(x=>+x.toFixed(1)),delta}
})
if (process.argv.includes('--json')) {
  console.log(JSON.stringify(samples))
} else {
  console.log('Offsets in card pixels, model minus drawing. Positive is toward screen right.')
  console.log('Landmark     y    Front L/R    Profile L/R   Waist or hip L/R')
  for (const {part,y,delta} of samples) {
    console.log(part.padEnd(11), y, delta.map(d=>d.toFixed(1).padStart(6)).join(' '))
  }
  for(const [label,i] of [['front',0],['profile',2],['waist/hips',4]]) {
    const abs = samples.flatMap(r=>r.delta.slice(i,i+2)).map(Math.abs)
    console.log(label,abs.length,'edge samples, mean absolute error',
      (abs.reduce((a,b)=>a+b)/abs.length).toFixed(2),'px, max',Math.max(...abs),'px')
  }
}
