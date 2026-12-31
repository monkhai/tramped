import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Vector3} from 'three'
import {savedClips} from '../../transition/saved-clips.mjs'
import {createPalette} from '../../web/cast/palette.js'
import {unpackAthlete} from '../../web/cast/unpack.js'
import {castRig} from '../../web/visuals/rig.js'
import {createTrampoline} from '../trampoline/model.js'
import {contactTake} from './contact-pose.js'
import {figure} from './figure.js'
import {recordings} from './motion.js'

const read = recordings(await savedClips())
const x = joint => joint.matrixWorld.elements[12]
const y = joint => joint.matrixWorld.elements[13]

for (const athlete of ['male', 'female']) {
  for (const [direction, entry] of [['forward', 'blind'], ['backward', 'visible']]) {
    test(athlete + ' ' + direction + ' exit rises and turns from the approved plant through liftoff', t => {
      const take = contactTake(read('exit', direction), athlete)
      const bottom = contactTake(read('entry', entry), athlete).frames.at(-1)
      const bed = createTrampoline(), rig = castRig(athlete)
      const actor = figure(rig, bed), palette = createPalette(rig)
      const sock = unpackAthlete(readFileSync(new URL('../../web/cast/' + athlete + '.bin', import.meta.url)), rig.female)
      t.after(() => { sock.dispose(); bed.dispose() })
      const {cut, position} = sock.attributes
      const vertices = []
      for (let i = 0; i < position.count; i++) {
        if (cut.getY(i) > 0 && position.getZ(i) > 0) vertices.push(i)
      }
      const start = take.frames[0], {ankle, knee, hip, shoulder} = rig.joints
      assert.deepEqual(start.pose, bottom.pose)
      assert.equal(start.planted, bottom.planted)
      assert.equal(start.plantX, bottom.plantX)
      const bottomY = actor.place(bottom).position.y
      assert.equal(take.lift, take.frames.length - 1)
      assert.ok(take.lift > 0)

      const facing = Math.sign(Math.cos(start.yaw))
      const turn = direction === 'forward' ? facing : -facing
      const point = new Vector3(), shin = new Vector3()
      let lastY = -Infinity, lastTilt = -Infinity, lastKnee = Infinity, lastArch = 0
      for (const [i, frame] of take.frames.entries()) {
        const {position: center, fitted, state} = actor.place(frame)
        const supported = i < take.lift
        assert.equal(state.planted, supported, 'support at frame ' + i)
        if (!i) assert.equal(center.y, bottomY)
        assert.ok(center.y > lastY, 'center of mass rises at frame ' + i)
        const tilt = turn * Math.atan2(x(shoulder) - x(ankle), y(shoulder) - y(ankle))
        assert.ok(tilt > lastTilt, 'body line keeps turning at frame ' + i)
        if (direction === 'backward') {
          const leg = Math.atan2(x(hip) - x(ankle), y(hip) - y(ankle))
          const chest = Math.atan2(x(shoulder) - x(hip), y(shoulder) - y(hip))
          const bend = Math.abs(chest - leg) * 180 / Math.PI
          const arch = rig.joints.upperChest.rotation.z * 180 / Math.PI
          assert.ok(bend < 12, 'chest and legs rise together at frame ' + i)
          if (i === 0) assert.ok(Math.abs(arch) < 1e-9)
          else assert.ok(arch > lastArch, 'upper ribs open continuously from decompression at ' + i)
          lastArch = arch
          assert.equal(fitted.lumbar, 0)
          if (!supported) {
            assert.ok(Math.abs(arch - 12) < 1e-8 && bend > 11)
            assert.ok(tilt > .20 && tilt < .22, 'slight backward lean at liftoff')
            assert.ok(tilt - lastTilt > .009, 'toe roll carries the turn through liftoff')
          }
        }
        assert.ok(fitted.knee >= 0 && fitted.knee <= lastKnee, 'knees do not re-bend at frame ' + i)
        lastY = center.y
        lastTilt = tilt
        lastKnee = fitted.knee

        palette.update(null, null, fitted, state)
        shin.set(x(knee) - x(ankle), y(knee) - y(ankle), 0).normalize()
        let gap = Infinity, toes = Infinity, heel = Infinity
        let depth = -Infinity, tip = Infinity, rear = Infinity
        for (const vertex of vertices) {
          palette.point(sock, vertex, point).applyMatrix4(rig.root.matrixWorld)
          const clearance = point.y - bed.heightAt(point.x, point.z)
          gap = Math.min(gap, clearance)
          if (position.getX(vertex) > .12) toes = Math.min(toes, clearance)
          if (position.getX(vertex) < .02) heel = Math.min(heel, clearance)
          if (supported) continue

          const dx = point.x - x(ankle), dy = point.y - y(ankle)
          const height = dx * shin.x + dy * shin.y
          const front = facing * (dx * shin.y - dy * shin.x)
          if (-height > depth) {
            depth = -height
            tip = Math.abs(front)
          }
          if (height >= 0 && height <= .05) rear = Math.min(rear, front)
        }
        if (supported) {
          assert.ok(Math.abs(gap) < .001 && Math.abs(toes) < .001, 'sock and toes touch at frame ' + i)
          if (!i) assert.ok(Math.abs(heel) < .001, 'heel also touches at full compression')
        } else {
          assert.equal(fitted.knee, 0)
          assert.ok(gap > 0, 'toes leave the bed at liftoff')
          assert.ok(depth > .215 && tip < .01, 'toe tip extends along the tibia in profile')
          assert.ok(Number.isFinite(rear) && rear >= -.05, 'heel rounds into the cuff')
        }
      }
    })
  }
}
