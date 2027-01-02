import assert from 'node:assert/strict'
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {Vector3} from 'three'
import {castRig} from '../../../web/visuals/rig.js'
import {createPalette} from '../../../web/cast/palette.js'
import {unpackAthlete} from '../../../web/cast/unpack.js'
import {poses, standing} from '../../../web/flight.js'
import {createContactSolver, stanceLegOffsetM} from '../../../studies/realism-v2/mhr-v3/contact-solver.js'

const output = process.argv[2] ?? fileURLToPath(new URL('../../../scratch/realism-v2/pose_matrices.json', import.meta.url))
const bytes = readFileSync(new URL('../../../web/cast/male.bin', import.meta.url))
const geometry = unpackAthlete(bytes, false)
const rig = castRig('male')
const palette = createPalette(rig)
const solver = createContactSolver(rig, geometry)
const {position, castIndex, cut} = geometry.attributes
const baselineRig = castRig('male')
const baselinePalette = createPalette(baselineRig)
const result = {poses: {}, collisionMetrics: {}, baselineMetrics: {}, stanceLegOffsetM, sockFitDuals: {}}

function minDistance(a, b) {
  let squared = Infinity
  for (const p of a) for (const q of b) {
    const x2 = (p.x - q.x) ** 2
    if (x2 >= squared) continue
    const xy2 = x2 + (p.y - q.y) ** 2
    if (xy2 >= squared) continue
    squared = Math.min(squared, xy2 + (p.z - q.z) ** 2)
  }
  return Math.sqrt(squared)
}

const mm = metres => Math.round(metres * 1e5) / 100
function measure(palette) {
  const head = [], knees = [], thigh = [], shin = [], chest = []
  const hand = [[], []], gripSurface = [[], []], feet = [[], []]
  const medial = [Infinity, Infinity]
  let crosses = 0
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i), bone = castIndex.getX(i)
    const right = bone >= 8 && bone <= 10
    const left = bone >= 14 && bone <= 16
    const point = () => palette.point(geometry, i, new Vector3())
    if (bone === 4 && y > 0.555) head.push(point())
    if (bone <= 3 && y > 0.16 && y < 0.49) chest.push(point())
    if (bone >= 17 && (bone - 17) % 3 === 2) hand[Number(bone >= 32)].push(point())
    if (!right && !left) continue
    // Omit the shared crotch bridge, where left and right are a single
    // continuous surface. Keep every vertex distal to that attachment.
    if (y >= -0.10) continue
    const s = right ? 1 : -1, side = Number(left)
    const p = point()
    const signed = p.z * s
    medial[side] = Math.min(medial[side], signed)
    if (signed < 0) crosses++
    if (y > -0.39) thigh.push(p)
    if (Math.abs(y + 0.45) < 0.115) knees.push(p)
    if (y < -0.55 && y > -0.78) shin.push(p)
    if (cut.getW(i) > 0.92 && y < -0.29) gripSurface[side].push(p)
    if (y < -0.79) feet[side].push(p)
  }
  return {
    headKneeGapMm: mm(minDistance(head, knees)),
    midlineGapMm: mm(medial[0] + medial[1]),
    midlineCrossings: crosses,
    bilateralFootGapMm: mm(minDistance(...feet)),
    thighChestGapMm: mm(minDistance(thigh, chest)),
    calfHamstringGapMm: mm(minDistance(thigh, shin)),
    fingertipShinGapMm: hand.map((samples, i) => mm(minDistance(samples, gripSurface[i])))
  }
}

for (const [name, pose] of Object.entries({standing, takeoff: poses.takeoff, tuck: poses.tuck, pike: poses.pike})) {
  const state = name === 'standing' ? {phase: 'ready', stance: true} : {phase: 'air', airY: 3.0}
  const snapshot = JSON.stringify(pose)
  baselinePalette.update(null, null, baselineRig.applyPose(pose), state)
  result.baselineMetrics[name] = measure(baselinePalette)
  if (name === 'standing' || name === 'takeoff') {
    // Preserve the fitting frame exactly. Reconstructing the reference
    // by subtracting the display shift from rounded DQ floats perturbs
    // the ray hits used to build the tightly fitted shell.
    result.sockFitDuals[name] = [8, 9, 10, 14, 15, 16].map(i =>
      Array.from(baselinePalette.uniform.value.slice(i * 8 + 4, i * 8 + 8))
    )
  }
  palette.update(null, null, solver.applyDisplayPose(pose, state), state)
  solver.applyDisplayPalette(palette)
  result.poses[name] = {
    castBones: Array.from(palette.uniform.value),
    toePoint: palette.toePoint.value,
    capWeights: Array.from(palette.capWeights.value)
  }
  const metrics = measure(palette)
  result.collisionMetrics[name] = metrics
  assert.equal(JSON.stringify(pose), snapshot)
  assert.equal(palette.uniform.value.length, 47 * 8)
  assert.ok(palette.uniform.value.every(Number.isFinite))
  assert.equal(palette.capWeights.value.length, 8)
  assert.equal(palette.toePoint.value, Number(name !== 'standing'))
  if (name === 'tuck' || name === 'pike') {
    assert.ok(metrics.midlineGapMm >= 10 && !metrics.midlineCrossings, JSON.stringify(metrics))
    assert.ok(metrics.bilateralFootGapMm >= 10, JSON.stringify(metrics))
  }
  if (name === 'tuck') assert.ok(metrics.headKneeGapMm >= 12, JSON.stringify(metrics))
  if (name === 'pike') assert.ok(metrics.thighChestGapMm >= 10, JSON.stringify(metrics))
}

Object.assign(result.collisionMetrics, {
  tuckHeadKneeGapMm: result.collisionMetrics.tuck.headKneeGapMm,
  tuckMidlineGapMm: result.collisionMetrics.tuck.midlineGapMm,
  pikeMidlineGapMm: result.collisionMetrics.pike.midlineGapMm
})
mkdirSync(dirname(output), {recursive: true})
writeFileSync(output, JSON.stringify(result, null, 2) + '\n')
console.log(JSON.stringify(result.collisionMetrics, null, 2))
