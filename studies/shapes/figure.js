import {Group, PlaneGeometry} from 'three'
import {measure, sockSupport} from '../../web/anatomy.js'
import {contactSheet, springSupport} from '../../web/visuals/contact.js'
import {placeContact} from './contact-pose.js'
import {frontView} from '../../web/visuals/front.js'
import {seatView} from '../../web/visuals/seat.js'
import {bindBedMesh} from '../trampoline/bed.js'
import {TRAMPOLINE} from '../trampoline/dimensions.js'

export function measurementBed() {
  // Measure against the render triangles without baking a second fabric.
  return bindBedMesh(TRAMPOLINE, (w, h, nx, nz) => ({
    geometry: new PlaneGeometry(w, h, nx, nz).rotateX(-Math.PI / 2)
  }))
}

// The same rig-space and world-space operations as web/scene.js. Keep
// camera framing separate: orbiting must never change the gymnast or bed.
export function figure(rig, trampoline) {
  const pivot = new Group()
  pivot.add(rig.root)
  const fitSurface = contactSheet(trampoline, TRAMPOLINE.height)
  const support = springSupport(rig, trampoline)
  const {heightAt} = trampoline
  return {pivot, place(frame, place = placeContact, prepared) {
    pivot.position.set(0, 0, 0)
    pivot.rotation.set(0, 0, 0)
    rig.root.position.set(0, 0, 0)
    pivot.updateMatrixWorld(true)
    const state = {...frame, ...fitSurface(frame)}
    // A live draft already includes the seat or front adjustment.
    const source = prepared ?? (state.frontWeight ? frontView(state, heightAt, rig.female) : seatView(state, heightAt))
    const pose = frame.displayPose ?? source
    let center
    if (pose !== source) {
      rig.applyPose(source, true)
      center = measure(rig, 'center').center
    }
    const fitted = rig.applyPose(pose, false)
    rig.root.position.copy(center ?? measure(rig, 'center').center).negate()
    pivot.rotation.set(0, -(state.visualYaw ?? state.yaw), state.visualAngle ?? state.angle, 'ZYX')
    pivot.updateMatrixWorld(true)
    const {minY} = sockSupport(rig)
    const {height, plant} = place(state, rig, support, minY, heightAt, fitted.sit)
    pivot.position.set(state.x, height, 0)
    pivot.updateMatrixWorld(true)
    if (plant) rig.plantHands?.(heightAt, plant)
    return {position: pivot.position, state, fitted}
  }}
}
