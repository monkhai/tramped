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
import {record} from './motion.js'

function matrices(rig) {
  const {hip, chest, head} = rig.joints
  return [hip, chest, head, ...rig.sides.flatMap(s =>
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
    ['twist-pike', 'forward'], ['pike-straight', 'backward']]) {
    const samples = []
    let tick = 0
    class Observed extends RecordedFlight {
      step() {
        super.step()
        tick++
        if ((this.phase === 'bed' || this.count) && tick % 9 === 0) {
          const {depth} = world.render(this)
          samples.push({tick, depth, points: matrices(live)})
        }
      }
    }
    const game = new Observed(meter, clips)
    const take = record(game, id, direction)
    const {depth} = world.render(game)
    samples.push({tick, depth, points: matrices(live)})
    for (const sample of samples.reverse()) {
      const index = take.frames.length - 1 - (tick - sample.tick)
      if (index < 0) break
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
