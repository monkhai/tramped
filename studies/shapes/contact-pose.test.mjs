import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {savedClips} from '../../transition/saved-clips.mjs'
import {measure} from '../../web/anatomy.js'
import {soleSupport} from '../../web/visuals/contact.js'
import {castRig} from '../../web/visuals/rig.js'
import {createTrampoline} from '../trampoline/model.js'
import {contactDraft} from './contact-pose.js'
import {figure} from './figure.js'
import {frameLink, readPosition} from './links.js'
import {recordings} from './motion.js'
import {workspaces} from './workspace.js'

const read = recordings(await savedClips())
const game = read('entry', 'blind')
const visible = read('entry', 'visible')

test('the reach follows the incoming swing and the chest opens later, without changing Free Play', () => {
  const before = structuredClone(game)
  const draft = contactDraft(game, 'v3', 'male')
  assert.equal(draft.contact, 43)
  assert.equal(draft.frames.length, 76)
  for (const [i, frame] of draft.frames.entries()) {
    assert.equal(frame.visualAngle, game.frames[i].visualAngle)
    assert.deepEqual(frame.surface, game.frames[i].surface)
    if (i <= 11) assert.deepEqual(frame.pose, game.frames[i].pose)
  }
  const pose = i => draft.frames[i].pose
  assert.ok(pose(14).shoulder > game.frames[14].pose.shoulder)
  assert.equal(pose(20).chest, 0)
  assert.ok(pose(21).chest < 0)
  assert.ok(pose(28).shoulder < 110 && pose(28).chest < 0)
  assert.ok(pose(33).ankle > pose(43).ankle)
  assert.ok(pose(43).shoulder < pose(60).shoulder && pose(60).shoulder < draft.frames.at(-1).pose.shoulder)
  const {lumbar, middle, chest} = pose(draft.contact)
  assert.ok(lumbar < 0 && lumbar >= -2, 'only slight lower back extension')
  assert.ok(chest < middle && middle < lumbar && middle + chest < -20, 'extension through the upper back')
  assert.deepEqual(game, before)
  assert.throws(() => contactDraft(read('entry', 'visible'), 'v3', 'male'), RangeError)
})

// A zero minimum gap alone could mean the gymnast is on tiptoe. Check
// both ends of each fitted sock against the moving sheet independently.
function checkFoot(ankle, bed, midfoot) {
  let sock
  ankle.traverse(o => { if (o.isMesh && o.material.name === 'Rib knit socks') sock = o })
  const point = new Vector3(), position = sock.geometry.attributes.position
  let heel = Infinity, ball = Infinity, rear = Infinity, front = -Infinity
  for (let i = 0; i < position.count; i++) {
    const {x, y, z} = point.fromBufferAttribute(position, i).applyMatrix4(sock.matrixWorld)
    rear = Math.min(rear, x)
    front = Math.max(front, x)
    if (x < midfoot - .04) heel = Math.min(heel, y - bed.heightAt(x, z))
    if (x > midfoot + .04) ball = Math.min(ball, y - bed.heightAt(x, z))
  }
  assert.ok(Math.abs(heel) < .0002 && Math.abs(ball) < .0002, 'heel and ball must both touch')
  assert.ok(Math.abs(midfoot - (rear + front) / 2) < .001, 'foot stays centered on the plant')
}

for (const athlete of ['male', 'female']) {
  test(athlete + ' lands flat on the marked tick and stacks over fixed feet at the bottom', () => {
    const bed = createTrampoline(), rig = castRig(athlete)
    const actor = figure(rig, bed), support = soleSupport(rig, bed.bed)
    const {hip, shoulder, elbow, ankle, hand, head} = rig.joints
    const x = joint => joint.matrixWorld.elements[12]
    const y = joint => joint.matrixWorld.elements[13]
    const contact = []
    for (const version of ['v2', 'v3']) {
      const take = contactDraft(game, version, athlete)
      let lastY = Infinity, lastShoulder = -Infinity, planted, lastArm = -Infinity
      for (const [i, frame] of take.frames.entries()) {
        const {position} = actor.place(frame)
        const gap = -support(0, -Infinity)
        assert.ok(position.y < lastY)
        if (i) assert.ok(lastY - position.y < .045, 'no snap at contact')
        lastY = position.y
        // Shoulder flexion alone misses the lean of the whole torso.
        // In profile the upper arm should keep opening across impact.
        if (version === 'v3' && i >= 20) {
          const angle = 180 - Math.atan2(x(elbow) - x(shoulder), y(elbow) - y(shoulder)) * 180 / Math.PI
          assert.ok(angle > lastArm && angle <= 180, 'continuous reach at frame ' + i)
          if (i === take.contact) assert.ok(Math.abs(angle - 162) < .01)
          lastArm = angle
        }
        if (i < take.contact) {
          assert.ok(gap > .001)
          continue
        }
        if (i === take.contact) {
          planted = x(ankle)
          contact.push({planted, balance: measure(rig, 'center').center.x - x(hip), back: x(hip) - x(shoulder)})
          assert.ok(x(shoulder) < x(hip) - .12)
        }
        assert.ok(Math.abs(gap) < 1e-6)
        for (const side of rig.sides) {
          assert.ok(Math.abs(x(side.ankle) - planted) < 1e-6)
          checkFoot(side.ankle, bed, x(hip))
        }
        assert.ok(x(shoulder) > lastShoulder && x(shoulder) <= x(hip) + 1e-6)
        assert.ok(y(hand) > y(head))
        lastShoulder = x(shoulder)
      }
      assert.ok(Math.abs(x(hip) - x(shoulder)) < 1e-6)
      assert.ok(Math.abs(x(hip) - x(hand)) < .01)
      if (version === 'v3') assert.ok(lastArm >= 178.9)
    }
    assert.equal(contact[0].planted, contact[1].planted)
    assert.ok(contact[1].balance < -.04, 'weight stays behind midfoot on arrival')
    assert.ok(contact[1].back < .15, 'the upper body stays close to the foot line')
    bed.dispose()
  })
}

for (const athlete of ['male', 'female']) {
  test(athlete + ' reaches forward into a visible entry and opens over planted feet', () => {
    const original = structuredClone(visible)
    const take = contactDraft(visible, 'v1', athlete)
    const bed = createTrampoline(), rig = castRig(athlete)
    const actor = figure(rig, bed), support = soleSupport(rig, bed.bed)
    const {hip, shoulder, ankle, hand, elbow} = rig.joints
    const x = joint => joint.matrixWorld.elements[12]
    const y = joint => joint.matrixWorld.elements[13]
    assert.deepEqual(take.frames[0].pose, original.frames[0].pose)
    assert.equal(take.contact, 43)
    assert.equal(take.frames.length, 78)
    const midfoot = take.frames[take.contact].x
    let priorTilt = Infinity, priorHip = 0
    let plant, priorKnee, priorArm, priorSpeed, priorOpening, lastAir, armsOpen
    for (const [i, frame] of take.frames.entries()) {
      actor.place(frame)
      assert.equal(frame.visualAngle, original.frames[i].visualAngle)
      assert.deepEqual(frame.surface, original.frames[i].surface)
      const gap = -support(0, -Infinity)
      const arm = Math.atan2(x(elbow) - x(shoulder), y(shoulder) - y(elbow)) * 180 / Math.PI
      if (i >= 35) {
        const speed = arm - priorArm
        assert.ok(speed > 0 && speed < 6, 'gradual arm rise at ' + i)
        if (priorSpeed !== undefined) assert.ok(Math.abs(speed - priorSpeed) < .7, 'no arm speed jump at ' + i)
        priorSpeed = speed
      }
      priorArm = arm
      // The recorded angle can keep changing even when the pose cancels
      // the turn. Track the rendered body line separately from hip flexion.
      const tilt = Math.atan2(x(shoulder) - x(ankle), y(shoulder) - y(ankle)) * 180 / Math.PI
      assert.ok(tilt < priorTilt, 'continuous backward rotation at ' + i)
      if (i >= 35 && i <= 52) {
        const turn = priorTilt - tilt
        assert.ok(turn > .4 && turn < 1, 'carry the turn through landing at ' + i)
      }
      priorTilt = tilt
      const flexion = rig.sides[0].thigh.rotation.z * 180 / Math.PI
      if (i === 35) assert.ok(flexion > priorHip && Math.abs(flexion - 49) < .01)
      if (i > 35) assert.ok(flexion < priorHip, 'open immediately after the deepest fold at ' + i)
      const opening = priorHip - flexion
      priorHip = flexion
      if (i < take.contact) {
        assert.ok(gap > .001, 'airborne at ' + i)
        lastAir = x(ankle)
        continue
      }
      // Compare the last airborne step with the first 15 ms on the bed.
      if (i <= take.contact + 3) {
        assert.ok(opening > .25 && opening < 1, 'slow, continuous opening at ' + i)
        if (priorOpening !== undefined) assert.ok(Math.abs(opening - priorOpening) < .25, 'no hitch at ' + i)
        priorOpening = opening
      }
      if (i === take.contact) {
        plant = x(ankle)
        assert.ok(Math.abs(plant - lastAir) < .01, 'no horizontal snap at contact')
        assert.equal(frame.pose.knee, 22)
        const reach = x(shoulder) - x(hip)
        assert.ok(reach > .33 && reach < .37, 'chest stays forward')
        assert.ok(y(hand) < y(shoulder) && x(hand) > x(shoulder))
        assert.ok(Math.abs(arm - 64) < .01)
      } else {
        assert.ok(frame.pose.knee < priorKnee && frame.pose.knee >= 0, 'knees open throughout compression at ' + i)
        assert.ok(x(shoulder) >= x(hip) - 1e-6, 'torso does not lean back')
      }
      const setback = midfoot - x(hip)
      assert.ok(setback > -.001 && setback < .035, 'hips stay over the feet')
      if (i === take.contact || i === take.frames.length - 1) assert.ok(Math.abs(setback) < .001)
      if (i === 52) assert.ok(setback > .02, 'rotate over planted ankles during compression')
      if (armsOpen === undefined && frame.pose.shoulder === 180) {
        armsOpen = i
        assert.ok(flexion > 7 && flexion < 9, 'the arms finish with the hips still bent')
        assert.ok(frame.pose.knee > 1, 'the knees are still extending')
      }
      if (armsOpen !== undefined) {
        assert.equal(frame.pose.shoulder, 180)
        assert.equal(frame.pose.elbow, 0)
        assert.ok(Math.abs(shoulder.rotation.z - Math.PI) < 1e-6, 'shoulder stays open as the trunk rises')
      } else if (i > take.contact) {
        assert.ok(frame.pose.shoulder > take.frames[i - 1].pose.shoulder && frame.pose.shoulder < 180)
      }
      assert.ok(Math.abs(gap) < 1e-6)
      for (const side of rig.sides) {
        assert.ok(Math.abs(x(side.ankle) - plant) < 1e-6)
        checkFoot(side.ankle, bed, midfoot)
      }
      priorKnee = frame.pose.knee
    }
    assert.equal(armsOpen, 65)
    assert.equal(priorKnee, 0)
    assert.ok(Math.abs(x(shoulder) - x(hip)) < 1e-6 && Math.abs(x(hand) - x(hip)) < .01)
    assert.ok(priorArm >= 178.9 && y(hand) > y(shoulder))
    assert.deepEqual(visible, original)
    bed.dispose()
  })
}

test('entry links select only their own drafts, including after first contact', () => {
  const library = workspaces(read)
  const camera = {azimuth: .25, polar: 1.1, zoom: 1.2}
  for (const [direction, draft] of [['blind', 'v2'], ['blind', 'v3'], ['visible', 'v1']]) {
    const take = library.open(readPosition('#entry/' + direction + '/' + draft))
    assert.equal(take.draft, draft)
    assert.equal(take.frame, read('entry', direction).contact)
    assert.equal(take.rate, .1)
    const position = {...take, draft, frame: 65, rate: .25, camera, fresh: false}
    const link = frameLink('https://local.test/shapes.html', {...position, athlete: 'female'})
    assert.deepEqual(library.open(readPosition(new URL(link).hash)), position)
  }
  assert.equal(library.open(readPosition('#entry/blind/v3/999')).frame, 75)
  assert.equal(library.open(readPosition('#entry/visible/v1/999')).frame, 77)
  assert.equal(readPosition('#entry/visible/43').draft, undefined)
  assert.equal(readPosition('#entry/blind/43').draft, undefined)
  for (const key of ['entry/visible/v2', 'entry/visible/v3', 'exit/forward/v3', 'takeoff-pike/backward/v2', 'entry/blind/v1',
    'entry/blind/__proto__', 'entry/blind/v3/13/1/0,1,1/extra']) {
    assert.equal(readPosition('#' + key).invalid, true)
  }
})
