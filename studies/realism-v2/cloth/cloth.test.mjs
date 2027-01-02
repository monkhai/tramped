import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { BufferAttribute, DynamicDrawUsage, Quaternion, Triangle, Vector3 } from 'three'
import { castRig } from '../../../web/visuals/rig.js'
import { stillPose } from '../../../web/visuals/stills.js'
import { unpackAthlete } from '../../../web/cast/unpack.js'
import { buildDeflatedMaleBody } from '../anatomy/deflate.js'
import { createDisplayRigV2 } from '../anatomy/skeleton-v2.js'
import { createMotionFeed } from '../motion-feed.js'
import { buildTightShellMesh, buildTrouserMesh } from './trouser-mesh.js'
import { createXPBDClothSolver } from './xpbd-solver.js'
import { createContinuumClothSolverC } from './gpu-cloth-c.js'

const read = name => readFileSync(new URL('../../../web/cast/' + name + '.bin', import.meta.url))
const male = unpackAthlete(read('male'), false)
const deflated = buildDeflatedMaleBody(male)
const quarterTurn = Math.PI / 180 * 7
const standing = { stance: true, rootPos: [0, 0, 0], rootQuat: [0, 0, 0, 1], rootVel: [0, 0, 0], pose: {} }

function verifyTopology(mesh) {
  const { geometry, simData: d } = mesh
  const { vertexCount: count, indices } = d
  assert.deepEqual(Array.from(geometry.index.array), Array.from(indices))
  const graph = Array.from({ length: count }, () => [])
  const edge = new Map()
  for (let i = 0; i < indices.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = indices[i + j], b = indices[i + (j + 1) % 3]
      graph[a].push(b); graph[b].push(a)
      const key = Math.min(a, b) * count + Math.max(a, b)
      const e = edge.get(key) ?? { a, b, count: 0, direction: 0 }
      e.count++; e.direction += a < b ? 1 : -1
      edge.set(key, e)
    }
  }
  const boundary = new Map()
  for (const e of edge.values()) {
    if (e.count === 2) assert.equal(e.direction, 0, 'adjacent face winding')
    else {
      assert.equal(e.count, 1, 'nonmanifold edge')
      if (!boundary.has(e.a)) boundary.set(e.a, [])
      if (!boundary.has(e.b)) boundary.set(e.b, [])
      boundary.get(e.a).push(e.b); boundary.get(e.b).push(e.a)
    }
  }
  const visited = new Set([0]), walk = [0]
  for (const i of walk) {
    for (const j of graph[i]) if (!visited.has(j)) { visited.add(j); walk.push(j) }
  }
  assert.equal(visited.size, count, 'single connected cloth surface')
  let loops = 0
  const visitedBoundary = new Set()
  for (const [i, neighbors] of boundary) {
    assert.equal(neighbors.length, 2)
    if (visitedBoundary.has(i)) continue
    const cycle = [i]
    visitedBoundary.add(i)
    for (const a of cycle) {
      for (const b of boundary.get(a)) if (!visitedBoundary.has(b)) { cycle.push(b); visitedBoundary.add(b) }
    }
    const { position, aTailor } = geometry.attributes
    for (const v of cycle) {
      const x = position.getX(v), y = position.getY(v), z = position.getZ(v)
      if (y > 0) assert.ok(Math.abs(.141 - y - .105 * x + .010 * z) < 1e-6)
      else {
        const unspreadY = y * Math.cos(quarterTurn) - (Math.abs(z) - .078) * Math.sin(quarterTurn)
        assert.ok(Math.abs(unspreadY + .824) < 1e-6)
      }
      assert.equal(aTailor.getX(v), 0)
    }
    loops++
  }
  assert.equal(loops, 3, 'waist and two ankle openings')
  assert.equal(count - edge.size + indices.length / 3, -1, 'pair-of-pants Euler characteristic')
  assert.equal(d.hinges.length / 4, edge.size - boundary.size)
  assert.equal(new Set(d.trianglePanels).size, 4)
  assert.ok(d.restAreas.every(a => a > 0))
  assert.ok(d.DmInv.every(Number.isFinite))
  assert.ok(d.invMass.every(m => m > 0))
  assert.ok(d.tetherAnchors.every(i => i >= 0 && i < count))
  assert.ok(d.edgeType.includes(0) && d.edgeType.includes(1) && d.edgeType.includes(2))
  assert.ok(d.skinIndices.some(i => i > 46))
  assert.ok(d.skinIndices.every(i => i < 63))
  for (let i = 0; i < count; i++) {
    const k = 4 * i
    assert.ok(Math.abs(d.skinWeights[k] + d.skinWeights[k + 1] + d.skinWeights[k + 2] + d.skinWeights[k + 3] - 1) < 1e-7)
    for (let j = 3 * i; j < 3 * i + 3; j++) {
      assert.ok(Math.abs(d.restSkinPos[j] + d.bindOffset[j] - d.restPositions[j]) < 1e-7)
    }
  }
  for (const [name, size] of Object.entries({ position: 3, normal: 3, aChart: 2, aRest: 3, aTailor: 4, aStrain: 4, aContact: 2 })) {
    const attr = geometry.attributes[name]
    assert.equal(attr.count, count)
    assert.equal(attr.itemSize, size)
    assert.ok(attr.array instanceof Float32Array)
    if (['position', 'normal', 'aStrain', 'aContact'].includes(name)) assert.equal(attr.usage, DynamicDrawUsage)
  }
}

test('deflated male cast loft is a welded four-panel garment at both resolutions', () => {
  for (const resolution of ['portable', 'high']) {
    const mesh = buildTrouserMesh(deflated, { resolution })
    const expected = resolution === 'portable' ? 2048 : 3072
    assert.ok(Math.abs(mesh.simData.vertexCount - expected) <= 70)
    verifyTopology(mesh)
  }
})

test('tight residual shells compact the singlet and leotard and retain their cast bindings', () => {
  for (const [source, female, garment] of [[male, false, 'singlet'], [unpackAthlete(read('female'), true), true, 'leotard']]) {
    const { geometry, simData } = buildTightShellMesh(source, female, garment)
    assert.ok(simData.vertexCount >= 650 && simData.vertexCount <= 1200, String(simData.vertexCount))
    assert.equal(geometry.attributes.castWeight.count, simData.vertexCount)
    for (const vertex of simData.sourceVertexIds) assert.ok(vertex < source.attributes.position.count)
  }
})

const axis = new Vector3(.25, 1, -.15).normalize()
const rotation = t => new Quaternion().setFromAxisAngle(axis, 24.43 * t)
const flight = tick => {
  const t = tick * .005
  return { tick, rootPos: [100000, 100000 - 4.9 * t * t, -100000], rootQuat: rotation(t).toArray(),
    rootVel: [0, -9.8 * t, 0], contactG: 0 }
}

test('exact finite transport preserves a force-free world particle in a spinning free-fall frame', () => {
  // With the cloth constraints, pins, and air disabled, the entire mesh and
  // the pelvis follow the same ballistic translation; their world offset
  // remains fixed despite the rotating basis.
  const mesh = buildTrouserMesh(deflated)
  const solver = createXPBDClothSolver(mesh, { free: true, drag: 0 })
  let a = flight(0)
  solver.resetToEquilibrium(a, null, null, 0)
  for (let i = 1; i <= 220; i++) {
    const b = flight(i)
    solver.step200Hz(a, b)
    a = b
  }
  const cp = solver.saveCheckpoint()
  const { restPositions: rest } = mesh.simData
  const finalRotation = rotation(a.tick * .005), v = new Vector3()
  let error = 0
  for (let j = 0; j < rest.length; j += 3) {
    v.fromArray(cp.positions, j).applyQuaternion(finalRotation)
    error = Math.max(error, Math.hypot(v.x - rest[j], v.y - rest[j + 1], v.z - rest[j + 2]))
  }
  assert.ok(error < 8e-6, 'world-frame position error ' + error)
  assert.ok(cp.velocity.every(v => Math.abs(v) < 1e-6), 'no spurious inertial energy')
})

const rig = castRig('male')
const display = createDisplayRigV2(rig)
function poseFixture(input) {
  const snapshot = typeof input === 'string' ? { ...standing, pose: stillPose(input) } : input
  const fit = rig.applyPose(snapshot.pose)
  display.update(null, fit, snapshot)
  const clone = caps => caps.map(({ id, a, b, r0, r1 }) => ({ id, a: a.clone(), b: b.clone(), r0, r1 }))
  return { snapshot: { ...snapshot, pose: fit }, body: clone(display.capsules), hand: clone(display.handCapsules),
    palette: display.uniform.value.slice() }
}

test('portable XPBD and StVK stay finite at 52.68 g and 24.43 rad/s', t => {
  const { snapshot, body, hand, palette } = poseFixture('standing')
  const load = 52.68, accel = (load - 1) * 9.8
  const take = tick => {
    const t = .005 * tick
    return { tick, rootPos: [0, -11 * t + .5 * accel * t * t, 0], rootQuat: rotation(t).toArray(),
      rootVel: [0, -11 + accel * t, 0], contactG: load }
  }
  for (const resolution of ['portable', 'high']) {
    const mesh = buildTrouserMesh(deflated, { resolution })
    const renderer = {
      readRenderTargetPixels() { assert.fail('continuum cloth synchronously read back a framebuffer') },
      getContext() { assert.fail('CPU continuum requested a GPU context') }
    }
    const solver = resolution === 'portable' ? createXPBDClothSolver(mesh) : createContinuumClothSolverC(mesh, renderer)
    solver.resetToEquilibrium(snapshot, body, hand, 10, palette)
    let peak = 0
    for (let i = 1; i <= 24; i++) {
      solver.step200Hz(take(i - 1), take(i), body, body, hand, hand, palette, palette)
      peak = Math.max(peak, solver.getTelemetry().maxStretchPct)
    }
    solver.syncToGeometry(1)
    for (const name of ['position', 'normal', 'aStrain', 'aContact']) {
      assert.ok(mesh.geometry.attributes[name].array.every(Number.isFinite), resolution + ' ' + name)
    }
    const telemetry = solver.getTelemetry()
    assert.equal(telemetry.substeps, 2)
    assert.ok(Number.isFinite(telemetry.maxStretchPct))
    assert.equal(telemetry.nonFiniteRecoveries, 0)
    assert.equal(telemetry.p99PenetrationMm, 0)
    assert.ok(solver.saveCheckpoint().velocity.every(Number.isFinite))
    t.diagnostic(resolution + ' stress peak ' + peak.toFixed(2) + '%')
    if (resolution === 'high') {
      assert.equal(telemetry.backendUsed, 'stvk-hinge-soa')
      solver.dispose()
    }
  }
})

function shinPatch(mesh) {
  const { regionMasks, indices, restAreas } = mesh.simData
  const { position, normal } = mesh.geometry.attributes
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2]
    if (!(regionMasks[a] & regionMasks[b] & regionMasks[c] & 16) || restAreas[i / 3] < .00016) continue
    if (normal.getX(a) < .5) continue
    const p = new Vector3().fromBufferAttribute(position, a)
    const q = new Vector3().fromBufferAttribute(position, b)
    const r = new Vector3().fromBufferAttribute(position, c)
    const n = q.clone().sub(p).cross(r.clone().sub(p)).normalize()
    return { a, center: p.clone().add(q).add(r).divideScalar(3), p, n }
  }
  assert.fail('Shin patch not found')
}

const sphere = (p, r) => ({ a: p, b: p, r0: r, r1: r })

test('swept capsule keeps its original cloth side even with disjoint endpoints', () => {
  const mesh = buildTrouserMesh(deflated)
  const { a, p, n } = shinPatch(mesh)
  const before = [sphere(p.clone().addScaledVector(n, .022), .006)]
  const after = [sphere(p.clone().addScaledVector(n, -.022), .006)]
  const solver = createXPBDClothSolver(mesh, { free: true, gravity: 0, drag: 0 })
  solver.resetToEquilibrium(standing, before, null, 0)
  solver.step200Hz(standing, standing, before, after)
  const endpoint = new Vector3().fromArray(solver.saveCheckpoint().positions, a * 3)
  assert.ok(endpoint.sub(p).dot(n) < -.021, 'continuous contact missed the moving capsule')
})

test('grip telemetry measures all ten pads and keeps the feasible thin corridor', () => {
  const mesh = buildTrouserMesh(deflated)
  const { center, n } = shinPatch(mesh)
  const hand = Array.from({ length: 32 }, () => sphere(center.clone().addScaledVector(n, .0048), .004))
  const body = [sphere(center.clone().addScaledVector(n, -.0207), .020)]
  const snapshot = { ...standing, pose: { grab: 1 } }
  const solver = createXPBDClothSolver(mesh, { free: true, gravity: 0, drag: 0 })
  solver.resetToEquilibrium(snapshot, body, hand, 0)
  solver.step200Hz(snapshot, snapshot, body, body, hand, hand)
  const telemetry = solver.getTelemetry()
  assert.equal(telemetry.substeps, 2)
  assert.ok(Math.abs(telemetry.gripPadMaxMm - .8) < .03)
  assert.ok(telemetry.gripDeepestMm >= -.6)
  assert.equal(telemetry.gripPass, true)
})

test('an infeasible grip resolves toward the shin-side barrier and reports the residual', () => {
  const mesh = buildTrouserMesh(deflated)
  const { a, p, n } = shinPatch(mesh)
  const bodyCenter = p.clone().addScaledVector(n, -.02045)
  const hand = Array.from({ length: 32 }, () => sphere(p.clone().addScaledVector(n, .016), .024))
  const body = [sphere(bodyCenter, .020)]
  const snapshot = { ...standing, pose: { grab: 1 } }
  const solver = createXPBDClothSolver(mesh, { free: true, gravity: 0, drag: 0 })
  solver.resetToEquilibrium(snapshot, body, hand, 0)
  solver.step200Hz(snapshot, snapshot, body, body, hand, hand)
  const vertex = new Vector3().fromArray(solver.saveCheckpoint().positions, 3 * a)
  assert.ok(vertex.distanceTo(bodyCenter) >= .02029)
  const telemetry = solver.getTelemetry()
  assert.ok(telemetry.gripDeepestMm < -.6, 'inner-priority residual ' + telemetry.gripDeepestMm)
  assert.equal(telemetry.gripPass, false)
  assert.ok(telemetry.fallbackCount > 0)
})

test('fitted grips and the triple-tuck approach preserve the skin barrier and report grip residuals', t => {
  const approach = createMotionFeed().sampleTake('strongTripleTuck', 76)
  for (const [name, input] of [['tuck', 'tuck'], ['pike', 'pike'], ['triple-tuck approach', approach]]) {
    const { snapshot, body, hand, palette } = poseFixture(input)
    const mesh = buildTrouserMesh(deflated)
    const solver = createXPBDClothSolver(mesh)
    solver.resetToEquilibrium(snapshot, body, hand, 36, palette)
    const { gripPadMaxMm: pad, gripDeepestMm: deepest, gripPass } = solver.getTelemetry()
    assert.ok(Number.isFinite(pad) && Number.isFinite(deepest))
    assert.equal(gripPass, pad < 2 && deepest >= -.6)
    const { simData: d, geometry } = mesh
    const garment = solver.saveCheckpoint().positions
    const references = {
      castIndex: geometry.attributes.skinIndices, castWeight: geometry.attributes.skinWeights,
      position: geometry.attributes.restSkinPos
    }
    const normalTips = new BufferAttribute(d.restSkinPos.map((value, i) => value + d.restSkinNormal[i]), 3)
    const skin = new Vector3(), normal = new Vector3(), deviation = new Vector3()
    const posedBind = new Vector3(), centers = new Float32Array(3 * d.vertexCount)
    const reference = { attributes: references }
    for (let i = 0; i < d.vertexCount; i++) {
      references.position = geometry.attributes.restSkinPos
      display.samplePoint(reference, i, skin)
      references.position = normalTips
      display.samplePoint(reference, i, normal).sub(skin)
      const gap = deviation.fromArray(garment, 3 * i).sub(skin).dot(normal)
      assert.ok(gap >= (d.gripMask[i] ? .00049 : .00399), name + ' skin gap at ' + i + ' = ' + gap)
      references.position = geometry.attributes.aRest
      display.samplePoint(reference, i, posedBind)
      const minClear = d.gripMask[i] ? .0012 : .004
      const ease = deviation.subVectors(posedBind, skin).dot(normal)
      posedBind.addScaledVector(normal, Math.max(0, minClear - ease)).toArray(centers, 3 * i)
      const slack = deviation.fromArray(garment, 3 * i).distanceTo(posedBind)
      assert.ok(slack <= d.maxSlack[i] + .00071, name + ' skin tether at ' + i + ' = ' + slack)
    }
    if (name === 'tuck') {
      let peakMinimum = 0
      for (let e = 0; e < d.edges.length; e += 2) {
        const a = d.edges[e], b = d.edges[e + 1]
        const length = posedBind.fromArray(centers, 3 * a).distanceTo(skin.fromArray(centers, 3 * b))
        const lowerBound = length - d.maxSlack[a] - d.maxSlack[b] - .0014
        peakMinimum = Math.max(peakMinimum, lowerBound / d.edgeRestLengths[e / 2] - 1)
      }
      t.diagnostic('tuck tether lower bound on maximum edge stretch ' + (peakMinimum * 100).toFixed(2) + '%')
    }
    if (input === approach) {
      const ringPad = hand[28], triangle = new Triangle(), point = new Vector3(), closest = new Vector3()
      // A point on an actual cloth face differs from the same barycentric
      // point on its carrier triangle by at most the largest vertex slack.
      // The capsule sample spacing also bounds the full span between samples.
      const radius = Math.max(ringPad.r0, ringPad.r1)
      const allowance = .25 * ringPad.a.distanceTo(ringPad.b) + .0007
      let lowerBound = Infinity
      for (let j = 0; j < d.indices.length; j += 3) {
        const a = d.indices[j], b = d.indices[j + 1], c = d.indices[j + 2]
        if (!(d.gripMask[a] || d.gripMask[b] || d.gripMask[c])) continue
        triangle.a.fromArray(centers, 3 * a); triangle.b.fromArray(centers, 3 * b); triangle.c.fromArray(centers, 3 * c)
        const limit = radius + Math.max(d.maxSlack[a], d.maxSlack[b], d.maxSlack[c]) + allowance
        for (const s of [0, .5, 1]) {
          point.lerpVectors(ringPad.a, ringPad.b, s)
          const distance = triangle.closestPointToPoint(point, closest).distanceTo(point)
          lowerBound = Math.min(lowerBound, distance - limit)
        }
      }
      assert.ok(pad + .01 >= 1000 * lowerBound, 'reported pad gap must respect the registered tether reach')
      t.diagnostic('triple-tuck approach ring-pad gap lower bound ' + (lowerBound * 1000).toFixed(2) + ' mm')
    }
    t.diagnostic(name + ' pads ' + pad.toFixed(2) + ' mm, deepest ' + deepest.toFixed(2) + ' mm')
  }
})

test('checkpoint replay is byte-identical through different scrub orders', () => {
  const { snapshot, body, hand, palette } = poseFixture('standing')
  for (const continuum of [false, true]) {
    const mesh = buildTrouserMesh(deflated)
    const solver = continuum ? createContinuumClothSolverC(mesh, null) : createXPBDClothSolver(mesh)
    solver.resetToEquilibrium(snapshot, body, hand, 12, palette)
    const base = solver.saveCheckpoint()
    const advance = (a, b) => {
      for (let i = a; i < b; i++) solver.step200Hz(flight(i), flight(i + 1), body, body, hand, hand, palette, palette)
    }
    advance(0, 5)
    const middle = solver.saveCheckpoint()
    advance(5, 11)
    const canonical = solver.saveCheckpoint()
    solver.loadCheckpoint(base)
    advance(0, 3)
    solver.loadCheckpoint(middle)
    advance(5, 11)
    const replay = solver.saveCheckpoint()
    assert.deepEqual(replay, canonical)
    solver.syncToGeometry(.37)
    const buffer = mesh.geometry.attributes.aStrain.array.slice()
    solver.loadCheckpoint(canonical)
    solver.syncToGeometry(.37)
    assert.deepEqual(mesh.geometry.attributes.aStrain.array, buffer)
  }
})
