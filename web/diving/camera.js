import {smooth} from '../dmt/course.js'
import {walkTime, hurdleTime} from './hurdle.js'

export const views = ['Follow','Side','Wide']

// Follow the approach into the hurdle and crouch, then ease into
// flight and settle on the surface. No camera history is needed on a seek.
export function focus(camera, g, view) {
  const {height, spring} = g.start
  const wide = view === 'Wide', side = view === 'Side'
  const flight = g.phase === 'air' ? smooth(g.t/.48) : Number(g.phase === 'water')
  const chase = g.phase === 'air' ? smooth(g.t/.24) : flight
  const span = wide ? Math.max(height+6.6, 8/camera.aspect) :
    Math.max(side ? 4.9 : 4.6+flight*.45, 3.9/camera.aspect)
  const anchor = height + (spring ? 1.13 : .93)
  // Ease out over the last 1.6 m of descent and the first 1.6 m underwater.
  const surface = g.airY > 2.1 ? g.airY : .5 + Math.max(0, g.airY+1.1)**2/6.4
  const center = anchor + (surface-anchor)*chase
  const high = smooth((center-1.4)/7)
  const approach = !spring ? 1 : g.phase === 'ready' ? 0 : g.phase === 'walk' ?
    smooth(g.t/(walkTime+hurdleTime)) : g.phase === 'hurdle' ?
    smooth((walkTime+g.t)/(walkTime+hurdleTime)) : 1
  const board = spring ? -2.25+2.41*approach : .46
  const x = wide ? 1.3-2.45*(1-approach) : board*(1-flight) + g.x*flight
  const y = wide ? (height+3.7)*.5 : center - flight*.4*high
  const yaw = side || wide ? 0 : .29-.18*flight
  const pitch = side ? .075 : wide ? .14 : .26+.41*high
  const distance = (wide ? 1.94 : 1.52)*span
  camera.fov = 2*Math.atan(span*.5/distance)*180/Math.PI
  camera.position.set(x+Math.sin(yaw)*Math.cos(pitch)*distance,
    y+Math.sin(pitch)*distance, Math.cos(yaw)*Math.cos(pitch)*distance)
  camera.lookAt(x,y,0)
  camera.updateProjectionMatrix()
  return distance
}
