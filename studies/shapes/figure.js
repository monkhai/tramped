import {Group} from 'three'
import {measure, sockSupport} from '../../web/anatomy.js'
import {contactSheet, springPlacement, springSupport} from '../../web/visuals/contact.js'
import {frontView} from '../../web/visuals/front.js'
import {seatView} from '../../web/visuals/seat.js'
import {TRAMPOLINE} from '../trampoline/dimensions.js'

// The same rig-space and world-space operations as web/scene.js. Keep
// camera framing separate: orbiting must never change the gymnast or bed.
export function figure(rig, trampoline) {
  const pivot = new Group()
  pivot.add(rig.root)
  const fitSurface = contactSheet(trampoline, TRAMPOLINE.height)
  const support = springSupport(rig, trampoline)
  const {heightAt} = trampoline
  return {pivot, place(frame) {
    pivot.position.set(0, 0, 0)
    pivot.rotation.set(0, 0, 0)
    rig.root.position.set(0, 0, 0)
    pivot.updateMatrixWorld(true)
    const state = {...frame, ...fitSurface(frame)}
    const source = state.frontWeight ? frontView(state, heightAt, rig.female) : seatView(state, heightAt)
    const pose = frame.displayPose ?? source
    let center
    if (pose !== source) {
      rig.applyPose(source, true)
      center = measure(rig, 'center').center
    }
    const fitted = rig.applyPose(pose, false)
    rig.root.position.copy(center ?? measure(rig, 'center').center).negate()
    pivot.rotation.set(0, -state.yaw, state.visualAngle ?? state.angle, 'ZYX')
    pivot.updateMatrixWorld(true)
    // Preserve the recorded sheet. A draft shifts the body around the
    // fixed ankle as the spine opens and the knees take the load.
    if (frame.approachX !== undefined) state.x = frame.approachX
    if (frame.plantX !== undefined) state.x = frame.plantX - rig.joints.ankle.matrixWorld.elements[12]
    const {minY} = sockSupport(rig)
    const contact = support(state, minY)
    const {height, plant} = frame.approachY === undefined
      ? springPlacement(state, rig.joints, heightAt, fitted.sit, contact)
      : {height: Math.max(contact.height, frame.approachY), plant: 0}
    pivot.position.set(state.x, height, 0)
    pivot.updateMatrixWorld(true)
    if (plant) rig.plantHands?.(heightAt, plant)
    return {position: pivot.position, state, fitted}
  }}
}
