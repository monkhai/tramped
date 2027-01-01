// Browser-only regression check. Draw live Free Play and compare the world
// transforms of both gymnasts with the same ticks scrubbed out of order.
import {Group} from 'three'
import {bodyMeter, poses} from '../../web/flight.js'
import {RecordedFlight} from '../../web/run-log.js'
import {stage} from '../../web/scene.js'
import {performanceAthlete} from '../../web/visuals/athlete.js'
import {gameLighting} from '../../web/visuals/game-light.js'
import {fitLeotard} from '../../web/arenas/fabric.js'
import {gym} from '../../web/arenas/catalog.js'
import {session} from '../../transition/session.js'
import {createTrampoline} from '../trampoline/model.js'
import {figure} from './figure.js'
import {record, studies} from './motion.js'

function matrices(rig) {
  const {hip, chest, upperChest, head} = rig.joints
  return [hip, chest, upperChest, head, ...rig.sides.flatMap(s =>
    [s.shoulder, s.elbow, s.wrist, s.hand, s.knee, s.ankle, s.toe])]
    .flatMap(joint => joint.matrixWorld.elements)
}

export async function compareScene(athlete) {
  let live
  const canvas = document.createElement('canvas')
  // Use the game's own rendering path, omitting just the arena backdrop.
  const look = await gameLighting(athlete, {cutout: true})
  const world = await stage(canvas, false, {mount: () => new Group(), dress(rig) {
    live = rig
    fitLeotard(rig)(gym)
  }}, athlete, look)
  const rig = await performanceAthlete(athlete)
  const bed = createTrampoline()
  const actor = figure(rig, bed)
  const {clips} = session(poses, __CLIPS__)
  const meter = bodyMeter()
  let checked = 0
  for (const [id, direction] of [['takeoff-tuck', 'forward'], ['takeoff-twist', 'backward'],
    ['twist-pike', 'forward'], ['pike-straight', 'backward'], ...studies.map(key => key.split('/'))]) {
    const take = record(new RecordedFlight(meter, clips), id, direction)
    const last = take.frames.length - 1
    const samples = []
    let tick = 0
    class Observed extends RecordedFlight {
      step() {
        super.step()
        const index = ++tick - take.firstTick
        if (index < 0 || index > last) return
        if (tick % 9 === 0 || [0, take.contact, take.lift, last].includes(index)) {
          const {depth} = world.render(this)
          samples.push({index, depth, points: matrices(live)})
        }
      }
    }
    record(new Observed(meter, clips), id, direction)
    if (samples.at(-1)?.index !== last) throw Error('Missing final frame for ' + id + '/' + direction)
    for (const sample of samples.reverse()) {
      const {index} = sample
      const {position} = actor.place(take.frames[index])
      const points = matrices(rig)
      if (points.some((n, i) => !Number.isFinite(n) || Math.abs(n - sample.points[i]) > 1e-10) ||
          Math.abs(sample.depth + bed.heightAt(position.x, 0)) > 1e-10) {
        throw Error('Game scene mismatch at ' + id + '/' + direction + '/' + index)
      }
      checked++
    }
  }
  bed.dispose()
  return checked
}
