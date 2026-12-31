import { Matrix4, Quaternion, Triangle, Vector3 } from 'three'

const DT = .005
const GRAVITY = 9.8
const BODY_COUNT = 24
const HAND_COUNT = 32
const THICKNESS = .00045
const GRIP_THICKNESS = .00030
const PI2 = Math.PI * 2
const ZERO = [0, 0, 0]
const IDENTITY = [0, 0, 0, 1]
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x))
const lerp = (a, b, s) => a + (b - a) * s
const sq = x => x * x

function packCapsules(input, output, max) {
  if (!input) return 0
  if (ArrayBuffer.isView(input)) {
    const count = Math.min(max, Math.floor(input.length / 8))
    for (let i = 0; i < 8 * count; i++) output[i] = input[i]
    return count
  }
  const count = Math.min(max, input.length)
  for (let i = 0; i < count; i++) {
    const { a, b, r0, r1 } = input[i], j = i * 8
    output[j] = a.x ?? a[0]; output[j + 1] = a.y ?? a[1]; output[j + 2] = a.z ?? a[2]; output[j + 3] = r0
    output[j + 4] = b.x ?? b[0]; output[j + 5] = b.y ?? b[1]; output[j + 6] = b.z ?? b[2]; output[j + 7] = r1
  }
  return count
}

function sampleRoot(a, b, t, q0, q1, q, position, velocity) {
  const p0 = a.rootPos ?? ZERO, p1 = b.rootPos ?? ZERO
  const v0 = a.rootVel ?? ZERO, v1 = b.rootVel ?? ZERO
  q.slerpQuaternions(q0, q1, t)
  const t2 = t * t, t3 = t2 * t
  const jp = 3 * t2 - 2 * t3, jv = (6 * t - 6 * t2) / DT
  const aV = t3 - 2 * t2 + t, bV = t3 - t2
  for (let k = 0; k < 3; k++) {
    // Relative Hermite form avoids putting metre-scale particles in the
    // large world coordinate system. At a launch use the pre-impulse tangent
    // throughout the open interval and switch the relative velocity at t=1.
    const end = b.launchImpulse ? v0[k] : v1[k]
    const delta = p1[k] - p0[k]
    position[k] = jp * delta + DT * (aV * v0[k] + bV * end)
    velocity[k] = t === 1 ? v1[k] :
      jv * delta + (1 - 4 * t + 3 * t2) * v0[k] + (3 * t2 - 2 * t) * end
  }
  if (a.stance && b.stance) velocity.fill(0)
}

// Exact distance to a linearly tapered swept sphere. The closest centerline
// parameter differs from the constant-radius segment projection.
function capsuleDistance(x, y, z, bank0, bank1, k, t, witness) {
  const ax = lerp(bank0[k], bank1[k], t), ay = lerp(bank0[k + 1], bank1[k + 1], t)
  const az = lerp(bank0[k + 2], bank1[k + 2], t), r0 = lerp(bank0[k + 3], bank1[k + 3], t)
  const dx = lerp(bank0[k + 4], bank1[k + 4], t) - ax, dy = lerp(bank0[k + 5], bank1[k + 5], t) - ay
  const dz = lerp(bank0[k + 6], bank1[k + 6], t) - az, dr = lerp(bank0[k + 7], bank1[k + 7], t) - r0
  const px = x - ax, py = y - ay, pz = z - az, len2 = dx * dx + dy * dy + dz * dz
  const dot = px * dx + py * dy + pz * dz
  let s = +(dr > 0)
  if (len2 > dr * dr + 1e-12) {
    const rho2 = Math.max(0, px * px + py * py + pz * pz - dot * dot / len2)
    s = clamp((dot + dr * Math.sqrt(rho2 * len2 / (len2 - dr * dr))) / len2, 0, 1)
  }
  const nx = px - s * dx, ny = py - s * dy, nz = pz - s * dz
  const len = Math.sqrt(nx * nx + ny * ny + nz * nz)
  if (witness) {
    const inv = len > 1e-9 ? 1 / len : 0
    witness[0] = len > 1e-9 ? nx * inv : 1; witness[1] = ny * inv; witness[2] = nz * inv
    witness[3] = s
  }
  return len - (r0 + s * dr)
}

export function createXPBDClothSolver(trouserMesh, options = {}) {
  const { geometry, simData: d } = trouserMesh
  const { vertexCount: count, restPositions: rest, invMass: mass, indices: faces, edges, hinges,
    DmInv, restAreas, regionMasks: regions, pinWeights: pins } = d
  const x = rest.slice(), tickX = rest.slice(), local0 = rest.slice()
  const predicted = rest.slice(), inertialV = new Float32Array(rest.length)
  const velocity = new Float32Array(rest.length)
  const target = rest.slice(), normal = new Float32Array(rest.length)
  const skinPosition = rest.slice(), skinNormal = rest.slice()
  const posePalette = new Float32Array(8 * 63)
  const strain = new Float32Array(count * 4), strain0 = new Float32Array(count * 4), sums = new Float32Array(count * 4)
  const chart = geometry.attributes.aChart.array
  const contact = new Float32Array(count * 2), contact0 = new Float32Array(count * 2)
  const limitedVertices = new Uint8Array(count)
  const histogram = new Uint32Array(256)
  const capacity = BODY_COUNT + HAND_COUNT
  const bodyA = new Float32Array(BODY_COUNT * 8), bodyB = bodyA.slice()
  const handA = new Float32Array(HAND_COUNT * 8), handB = handA.slice()
  const cap0 = new Float32Array(capacity * 8), cap1 = cap0.slice()
  const bounds = new Float32Array(capacity * 6)
  const activeCapsules = new Int32Array(capacity)
  const grid0 = new Int32Array(24 ** 3), grid1 = new Int32Array(grid0.length)
  const gripPads = new Float32Array(10)
  const qA = new Quaternion(), qB = new Quaternion(), q0 = new Quaternion(), q1 = new Quaternion(), q = new Quaternion()
  const qInv = new Quaternion()
  const root0 = new Float64Array(3), root1 = root0.slice(), rootV0 = root0.slice(), rootV1 = root0.slice()
  const shift = new Vector3(), velocityShift = new Vector3(), air = new Vector3(), g = new Vector3()
  const cuffQ = new Quaternion(), calf = new Vector3(), offset = new Vector3()
  const cuffA = [new Vector3(), new Vector3()], cuffB = [new Vector3(), new Vector3()]
  const cuffBase = [new Vector3(), new Vector3()], cuffRotation = [new Quaternion(), new Quaternion()]
  const pelvisOrigin = new Vector3(), pelvisRotation = new Quaternion()
  const pelvisBasis = new Matrix4(), pelvisX = new Vector3(), pelvisY = new Vector3(), pelvisZ = new Vector3()
  const bindPelvisCenter = new Vector3(-.025, .042, 0)
  const gluteTilt = Math.atan2(.007, .066)
  const undoGluteTilt = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), gluteTilt)
  const bindCalf = [new Vector3(0, -Math.cos(7 * Math.PI / 180), Math.sin(7 * Math.PI / 180)),
    new Vector3(0, -Math.cos(7 * Math.PI / 180), -Math.sin(7 * Math.PI / 180))]
  const bindAnkleY = -.875 * Math.cos(7 * Math.PI / 180) - .037 * Math.sin(7 * Math.PI / 180)
  const bindAnkleZ = .078 + .875 * Math.sin(7 * Math.PI / 180) - .037 * Math.cos(7 * Math.PI / 180)
  const bindAnkle = [new Vector3(0, bindAnkleY, bindAnkleZ), new Vector3(0, bindAnkleY, -bindAnkleZ)]
  const footAxis = new Vector3(.174, -.012, 0).normalize()
  const footQ = new Quaternion()
  const carrierSample = new Vector3()
  const witness = new Float64Array(4), hit = witness.slice()
  const triA = new Vector3(), triB = new Vector3(), triC = new Vector3()
  const gripTriangle = new Triangle(triA, triB, triC), gripCenter = new Vector3()
  const gripPoint = new Vector3(), gripBarycentric = new Vector3()
  const gripFaces = new Int32Array(faces.length)
  let gripFaceCount = 0
  for (let j = 0; j < faces.length; j += 3) {
    if ((regions[faces[j]] | regions[faces[j + 1]] | regions[faces[j + 2]]) & 16) {
      gripFaces[gripFaceCount++] = j
    }
  }
  const gripBounds = new Float32Array(6 * gripFaceCount)
  const gripLinks = new Int32Array(HAND_COUNT * gripFaceCount)
  const gripLinkCount = new Int32Array(HAND_COUNT)
  const continuum = options.continuum === true
  const eu = options.Eu ?? 7500, ev = options.Ev ?? 5200, shear = options.G ?? 1600
  const bend = options.bending ?? .00028
  const drag = options.drag ?? 1
  const gravity = options.gravity ?? GRAVITY
  const usePins = options.pins !== false && !options.free
  const doStructure = options.structure !== false && !options.free
  const telemetry = { clothMs: 0, uploadBytes: 0, clothVerts: count, substeps: 2, maxStretchPct: 0,
    p99PenetrationMm: 0, gripPadMaxMm: 0, gripDeepestMm: 0, gripPass: true, fallbackCount: 0, nonFiniteRecoveries: 0 }
  let bodyCount = 0, handCount = 0, activeCount = 0, grip = false, lowMask = 0, highMask = 0, capsuleTravel = 0
  let skinned = false, standing = false, gripWorstFace = -1, gripNearestFace = -1, gripNearestGap = 0
  const cell = x => clamp(Math.floor(x * 8) + 12, 0, 23)

  function query(ax, ay, az, bx, by, bz) {
    const x0 = cell(Math.min(ax, bx)), x1 = cell(Math.max(ax, bx))
    const y0 = cell(Math.min(ay, by)), y1 = cell(Math.max(ay, by))
    const z0 = cell(Math.min(az, bz)), z1 = cell(Math.max(az, bz))
    lowMask = highMask = 0
    for (let a = x0; a <= x1; a++) for (let b = y0; b <= y1; b++) for (let c = z0; c <= z1; c++) {
      const i = (a * 24 + b) * 24 + c
      lowMask |= grid0[i]; highMask |= grid1[i]
    }
  }

  function interpolateCapsules(t0, t1) {
    grid0.fill(0); grid1.fill(0)
    activeCount = 0
    capsuleTravel = 0
    for (let bank = 0; bank < 2; bank++) {
      const a = bank ? handA : bodyA, b = bank ? handB : bodyB
      const start = bank ? BODY_COUNT : 0, end = start + (bank ? handCount : bodyCount)
      for (let i = start; i < end; i++) {
        // The sampled skin is the authoritative lower-body surface. Keep
        // capsules for unbound obstacles, including the chest in deep folds.
        if (!bank && skinned && (standing || i < 2 || (i >= 11 && i <= 22))) continue
        const k = i * 8, j = (i - start) * 8, w = 6 * i
        for (let c = 0; c < 8; c++) {
          cap0[k + c] = lerp(a[j + c], b[j + c], t0)
          cap1[k + c] = lerp(a[j + c], b[j + c], t1)
        }
        if (cap0[k + 3] <= 0 && cap0[k + 7] <= 0 && cap1[k + 3] <= 0 && cap1[k + 7] <= 0) continue
        activeCapsules[activeCount++] = i
        capsuleTravel = Math.max(capsuleTravel,
          Math.sqrt(sq(cap0[k] - cap1[k]) + sq(cap0[k + 1] - cap1[k + 1]) + sq(cap0[k + 2] - cap1[k + 2])) + Math.abs(cap0[k + 3] - cap1[k + 3]),
          Math.sqrt(sq(cap0[k + 4] - cap1[k + 4]) + sq(cap0[k + 5] - cap1[k + 5]) + sq(cap0[k + 6] - cap1[k + 6])) + Math.abs(cap0[k + 7] - cap1[k + 7]))
        const radius = Math.max(cap0[k + 3], cap0[k + 7], cap1[k + 3], cap1[k + 7]) + .041
        for (let c = 0; c < 3; c++) {
          bounds[w + c] = Math.min(cap0[k + c], cap0[k + c + 4], cap1[k + c], cap1[k + c + 4]) - radius
          bounds[w + c + 3] = Math.max(cap0[k + c], cap0[k + c + 4], cap1[k + c], cap1[k + c + 4]) + radius
        }
        const grid = bank ? grid1 : grid0, bit = 1 << (i - start)
        const x0 = cell(bounds[w]), y0 = cell(bounds[w + 1]), z0 = cell(bounds[w + 2])
        const x1 = cell(bounds[w + 3]), y1 = cell(bounds[w + 4]), z1 = cell(bounds[w + 5])
        for (let a = x0; a <= x1; a++) for (let b = y0; b <= y1; b++) for (let c = z0; c <= z1; c++) {
          grid[(a * 24 + b) * 24 + c] |= bit
        }
      }
    }
  }

  function skinCarriers(paletteA, paletteB, t) {
    let palette = paletteB
    if (paletteA !== paletteB && t < 1) {
      for (let i = 0; i < posePalette.length; i += 8) {
        const oriented = paletteA[i] * paletteB[i] + paletteA[i + 1] * paletteB[i + 1] +
          paletteA[i + 2] * paletteB[i + 2] + paletteA[i + 3] * paletteB[i + 3]
        const sign = oriented < 0 ? -1 : 1
        for (let j = i; j < i + 8; j++) posePalette[j] = lerp(paletteA[j], sign * paletteB[j], t)
        const s = 1 / Math.sqrt(sq(posePalette[i]) + sq(posePalette[i + 1]) + sq(posePalette[i + 2]) + sq(posePalette[i + 3]))
        for (let j = i; j < i + 8; j++) posePalette[j] *= s
      }
      palette = posePalette
    }
    const { skinIndices, skinWeights, restSkinPos, restSkinNormal, bindOffset } = d
    for (let j = 0, k = 0; j < rest.length; j += 3, k += 4) {
      const id = skinIndices[k] * 8
      const rx = palette[id], ry = palette[id + 1], rz = palette[id + 2], rw = palette[id + 3]
      let a = 0, b = 0, c = 0, w = 0, da = 0, db = 0, dc = 0, dw = 0
      for (let i = k; i < k + 4; i++) {
        let f = skinWeights[i]
        if (!f) continue
        const p = 8 * skinIndices[i], ax = palette[p], ay = palette[p + 1], az = palette[p + 2], aw = palette[p + 3]
        if (rx * ax + ry * ay + rz * az + rw * aw < 0) f = -f
        a += ax * f; b += ay * f; c += az * f; w += aw * f
        da += palette[p + 4] * f; db += palette[p + 5] * f; dc += palette[p + 6] * f; dw += palette[p + 7] * f
      }
      const scale = 2 / Math.max(1e-12, a * a + b * b + c * c + w * w)
      const px = restSkinPos[j], py = restSkinPos[j + 1], pz = restSkinPos[j + 2]
      const u = b * pz - c * py + da, v = c * px - a * pz + db, r = a * py - b * px + dc
      const qx = px + scale * (w * u + b * r - c * v - dw * a)
      const qy = py + scale * (w * v + c * u - a * r - dw * b)
      const qz = pz + scale * (w * r + a * v - b * u - dw * c)
      skinPosition[j] = qx; skinPosition[j + 1] = qy; skinPosition[j + 2] = qz
      const nx = restSkinNormal[j], ny = restSkinNormal[j + 1], nz = restSkinNormal[j + 2]
      const rn = b * nz - c * ny, sn = c * nx - a * nz, tn = a * ny - b * nx
      skinNormal[j] = nx + scale * (w * rn + b * tn - c * sn)
      skinNormal[j + 1] = ny + scale * (w * sn + c * rn - a * tn)
      skinNormal[j + 2] = nz + scale * (w * tn + a * sn - b * rn)
      const dx = bindOffset[j], dy = bindOffset[j + 1], dz = bindOffset[j + 2]
      const rd = b * dz - c * dy, sd = c * dx - a * dz, td = a * dy - b * dx
      target[j] = qx + dx + scale * (w * rd + b * td - c * sd)
      target[j + 1] = qy + dy + scale * (w * sd + c * rd - a * td)
      target[j + 2] = qz + dz + scale * (w * td + a * sd - b * rd)
    }
  }

  function carrierBarrier(i, j, grippingHand = false) {
    const nx = skinNormal[j], ny = skinNormal[j + 1], nz = skinNormal[j + 2]
    const qx = skinPosition[j], qy = skinPosition[j + 1], qz = skinPosition[j + 2]
    const minClear = grip && d.gripMask[i] ? (grippingHand ? .0005 : .0012) : .004
    const tx = target[j], ty = target[j + 1], tz = target[j + 2]
    const lift = Math.max(0, minClear - ((tx - qx) * nx + (ty - qy) * ny + (tz - qz) * nz))
    const cx = tx + lift * nx, cy = ty + lift * ny, cz = tz + lift * nz
    let dx = x[j] - cx, dy = x[j + 1] - cy, dz = x[j + 2] - cz
    const gap = (x[j] - qx) * nx + (x[j + 1] - qy) * ny + (x[j + 2] - qz) * nz
    const push = Math.max(0, minClear - gap)
    dx += push * nx; dy += push * ny; dz += push * nz
    const length2 = dx * dx + dy * dy + dz * dz, radius = d.maxSlack[i]
    // Center and contact-projected point both satisfy the half-space.
    // Pulling along their segment keeps the tether and barrier feasible.
    const s = length2 > radius * radius ? radius / Math.sqrt(length2) : 1
    x[j] = cx + s * dx; x[j + 1] = cy + s * dy; x[j + 2] = cz + s * dz
    contact[2 * i] = (x[j] - qx) * nx + (x[j + 1] - qy) * ny + (x[j + 2] - qz) * nz
    if (push > 0) contact[2 * i + 1] = Math.max(contact[2 * i + 1], Math.min(1, push * 300))
  }

  function carrierTargets(snapshot) {
    target.set(rest)
    if (!usePins) return
    if (d.tightShell) {
      if (!options.sampleCarrier) return
      for (let i = 0, j = 0; i < count; i++, j += 3) {
        options.sampleCarrier(d.sourceVertexIds[i], snapshot, carrierSample)
        target[j] = carrierSample.x; target[j + 1] = carrierSample.y; target[j + 2] = carrierSample.z
      }
      return
    }
    pelvisOrigin.copy(bindPelvisCenter)
    pelvisRotation.identity()
    if (bodyCount > 20 && cap1[3] > 0 && cap1[19 * 8 + 3] > 0) {
      pelvisOrigin.set((cap1[0] + cap1[4]) * .5, (cap1[1] + cap1[5]) * .5, (cap1[2] + cap1[6]) * .5)
      pelvisZ.set(cap1[4] - cap1[0], cap1[5] - cap1[1], cap1[6] - cap1[2]).normalize()
      const k = 19 * 8
      pelvisY.set(cap1[k + 4] - cap1[k], cap1[k + 5] - cap1[k + 1], cap1[k + 6] - cap1[k + 2])
      pelvisY.addScaledVector(pelvisZ, -pelvisY.dot(pelvisZ)).normalize()
      pelvisX.crossVectors(pelvisY, pelvisZ).normalize()
      if (pelvisX.lengthSq() > .9) {
        pelvisBasis.makeBasis(pelvisX, pelvisY, pelvisZ)
        pelvisRotation.setFromRotationMatrix(pelvisBasis).multiply(undoGluteTilt)
      }
      for (let i = 0, j = 0; i < count; i++, j += 3) {
        if (!(regions[i] & 4)) continue
        offset.fromArray(rest, j).sub(bindPelvisCenter).applyQuaternion(pelvisRotation).add(pelvisOrigin)
        target[j] = offset.x; target[j + 1] = offset.y; target[j + 2] = offset.z
      }
    }
    if (bodyCount < 17) return
    for (let side = 0; side < 2; side++) {
      const k = (15 + side) * 8
      cuffA[side].set(cap1[k], cap1[k + 1], cap1[k + 2])
      cuffB[side].set(cap1[k + 4], cap1[k + 5], cap1[k + 6])
      calf.subVectors(cuffB[side], cuffA[side])
      if (calf.lengthSq() < .001) {
        cuffBase[side].copy(bindAnkle[side])
        cuffRotation[side].identity()
        continue
      }
      cuffQ.setFromUnitVectors(bindCalf[side], calf.normalize())
      const ankle = (17 + side) * 8
      if (bodyCount > 17 + side && cap1[ankle + 3] > 0) {
        cuffBase[side].set(cap1[ankle], cap1[ankle + 1], cap1[ankle + 2])
        offset.set(cap1[ankle + 4], cap1[ankle + 5], cap1[ankle + 6]).sub(cuffBase[side])
        footQ.setFromUnitVectors(footAxis, offset.normalize())
        cuffBase[side].add(offset.set(.016, .026, 0).applyQuaternion(footQ))
      } else cuffBase[side].copy(cuffB[side]).addScaledVector(calf, .045)
      cuffRotation[side].copy(cuffQ)
    }
    for (let i = 0, j = 0; i < count; i++, j += 3) {
      if (!(regions[i] & 32)) continue
      const side = regions[i] & 2 ? 0 : 1
      offset.fromArray(rest, j).sub(bindAnkle[side]).applyQuaternion(cuffRotation[side]).add(cuffBase[side])
      target[j] = offset.x; target[j + 1] = offset.y; target[j + 2] = offset.z
    }
  }

  function initializeCarriers() {
    // Warm-start a posed equilibrium from a continuous pelvis → thigh → shin
    // carrier. This avoids settling a straight bind leg through a tucked body.
    if (d.tightShell) {
      if (options.sampleCarrier) x.set(target)
      return
    }
    x.set(target)
    if (bodyCount < 17) return
    const cs = Math.cos(7 * Math.PI / 180), sn = Math.sin(7 * Math.PI / 180)
    const hip = new Vector3(), knee = new Vector3(), ankle = new Vector3(), bindHip = new Vector3()
    const bindKnee = new Vector3(), carrier = new Vector3(), bind = new Vector3()
    const upperQ = new Quaternion(), lowerQ = new Quaternion()
    for (let side = 0; side < 2; side++) {
      const sign = side ? -1 : 1, upper = (11 + side) * 8, shin = (15 + side) * 8
      if (cap1[upper + 3] <= 0 || cap1[shin + 3] <= 0) continue
      hip.set(cap1[upper], cap1[upper + 1], cap1[upper + 2])
      knee.set(cap1[shin], cap1[shin + 1], cap1[shin + 2])
      const upperAxis = offset.set(cap1[upper + 4], cap1[upper + 5], cap1[upper + 6]).sub(hip).normalize()
      hip.addScaledVector(upperAxis, -.060)
      knee.addScaledVector(calf.set(cap1[shin + 4], cap1[shin + 5], cap1[shin + 6]).sub(knee).normalize(), -.106)
      ankle.copy(cuffBase[side])
      bindHip.set(0, 0, sign * .078)
      bindKnee.set(0, -.445 * cs - .021 * sn, sign * (.078 + .445 * sn - .021 * cs))
      calf.subVectors(knee, hip)
      if (calf.lengthSq() < .001) continue
      upperQ.setFromUnitVectors(offset.subVectors(bindKnee, bindHip).normalize(), calf.normalize())
      lowerQ.copy(cuffRotation[side])
      for (let i = 0, j = 0; i < count; i++, j += 3) {
        if (!(regions[i] & (side ? 1 : 2))) continue
        const y = rest[j + 1], s = clamp(-y / .445, 0, 1)
        carrier.lerpVectors(hip, knee, s)
        bind.lerpVectors(bindHip, bindKnee, s)
        const w = clamp((-y - .38) / .13, 0, 1)
        offset.fromArray(rest, j).sub(bind).applyQuaternion(upperQ).add(carrier)
        if (w > 0) {
          const t = clamp((-y - .445) / .43, 0, 1)
          carrier.lerpVectors(knee, ankle, t)
          bind.lerpVectors(bindKnee, bindAnkle[side], t)
          calf.fromArray(rest, j).sub(bind).applyQuaternion(lowerQ).add(carrier)
          offset.lerp(calf, w)
        }
        const join = clamp((-y - .04) / .15, 0, 1)
        x[j] = lerp(rest[j], offset.x, join)
        x[j + 1] = lerp(y, offset.y, join)
        x[j + 2] = lerp(rest[j + 2], offset.z, join)
      }
    }
  }

  function normals() {
    normal.fill(0)
    for (let i = 0; i < faces.length; i += 3) {
      const a = faces[i] * 3, b = faces[i + 1] * 3, c = faces[i + 2] * 3
      const ux = x[b] - x[a], uy = x[b + 1] - x[a + 1], uz = x[b + 2] - x[a + 2]
      const vx = x[c] - x[a], vy = x[c + 1] - x[a + 1], vz = x[c + 2] - x[a + 2]
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
      normal[a] += nx; normal[b] += nx; normal[c] += nx
      normal[a + 1] += ny; normal[b + 1] += ny; normal[c + 1] += ny
      normal[a + 2] += nz; normal[b + 2] += nz; normal[c + 2] += nz
    }
    for (let j = 0; j < normal.length; j += 3) {
      const nx = normal[j], ny = normal[j + 1], nz = normal[j + 2]
      const length = Math.sqrt(nx * nx + ny * ny + nz * nz)
      if (length < 1e-10) continue
      normal[j] = nx / length; normal[j + 1] = ny / length; normal[j + 2] = nz / length
    }
  }

  function predict(h, ballistic, still) {
    local0.set(x)
    // q contains R1^T R0. Float64 evaluates both translations before rotating.
    qInv.copy(q1).invert()
    q.multiplyQuaternions(qInv, q0)
    shift.set(root0[0] + h * rootV0[0] - root1[0], root0[1] + h * rootV0[1] - root1[1],
      root0[2] + h * rootV0[2] - root1[2]).applyQuaternion(qInv)
    velocityShift.set(rootV0[0] - rootV1[0], rootV0[1] - rootV1[1], rootV0[2] - rootV1[2]).applyQuaternion(qInv)
    qInv.copy(q0).invert()
    g.set(0, -gravity, 0).applyQuaternion(qInv)
    air.set(rootV0[0], rootV0[1], rootV0[2]).applyQuaternion(qInv)
    const h2 = h * h * (ballistic ? .5 : 1)
    const qx = q.x, qy = q.y, qz = q.z, qw = q.w
    for (let i = 0, j = 0; i < count; i++, j += 3) {
      let vx = velocity[j], vy = velocity[j + 1], vz = velocity[j + 2]
      const ovx = vx, ovy = vy, ovz = vz
      if (drag > 0) {
        const nx = normal[j], ny = normal[j + 1], nz = normal[j + 2]
        const ux = vx + air.x, uy = vy + air.y, uz = vz + air.z
        const pn = ux * nx + uy * ny + uz * nz
        const tx = ux - pn * nx, ty = uy - pn * ny, tz = uz - pn * nz
        const k = .5 * 1.2 / .24 * drag * (1 - .72 * d.airShield[i]) * h
        const dn = -pn + pn / (1 + .38 * k * Math.abs(pn))
        const dt = 1 / (1 + .035 * k * Math.sqrt(tx * tx + ty * ty + tz * tz)) - 1
        vx += dn * nx + dt * tx; vy += dn * ny + dt * ty; vz += dn * nz + dt * tz
      }
      const sx = x[j] + h * (ovx + vx) * .5 + h2 * g.x
      const sy = x[j + 1] + h * (ovy + vy) * .5 + h2 * g.y
      const sz = x[j + 2] + h * (ovz + vz) * .5 + h2 * g.z
      const tx = 2 * (qy * sz - qz * sy), ty = 2 * (qz * sx - qx * sz), tz = 2 * (qx * sy - qy * sx)
      predicted[j] = x[j] = shift.x + sx + qw * tx + qy * tz - qz * ty
      predicted[j + 1] = x[j + 1] = shift.y + sy + qw * ty + qz * tx - qx * tz
      predicted[j + 2] = x[j + 2] = shift.z + sz + qw * tz + qx * ty - qy * tx
      vx += h * g.x; vy += h * g.y; vz += h * g.z
      const cvx = 2 * (qy * vz - qz * vy), cvy = 2 * (qz * vx - qx * vz), cvz = 2 * (qx * vy - qy * vx)
      const damping = still ? .94 : 1
      inertialV[j] = damping * (velocityShift.x + vx + qw * cvx + qy * cvz - qz * cvy)
      inertialV[j + 1] = damping * (velocityShift.y + vy + qw * cvy + qz * cvx - qx * cvz)
      inertialV[j + 2] = damping * (velocityShift.z + vz + qw * cvz + qx * cvy - qy * cvx)
    }
  }

  function distances(h2) {
    for (let n = 0, e = 0; e < edges.length; n++, e += 2) {
      const i = edges[e], j = edges[e + 1], a = 3 * i, b = 3 * j
      const dx = x[b] - x[a], dy = x[b + 1] - x[a + 1], dz = x[b + 2] - x[a + 2]
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz)
      if (len < 1e-8) continue
      const gap = len - d.edgeRestLengths[n]
      const alpha = d.edgeCompliance[n] * (gap < 0 ? 5 : 1) / h2
      const dl = gap / ((mass[i] + mass[j] + alpha) * len)
      const ka = mass[i] * dl, kb = mass[j] * dl
      x[a] += ka * dx; x[a + 1] += ka * dy; x[a + 2] += ka * dz
      x[b] -= kb * dx; x[b + 1] -= kb * dy; x[b + 2] -= kb * dz
    }
  }

  function limitExtension() {
    // A second, unilateral stretch limit reins in the isolated edges whose
    // distance solve was overruled by a hard contact. Compression remains free.
    let limited = false
    limitedVertices.fill(0)
    for (let e = 0, j = 0; j < edges.length; e++, j += 2) {
      const a = edges[j], b = edges[j + 1], ai = 3 * a, bi = 3 * b
      const dx = x[bi] - x[ai], dy = x[bi + 1] - x[ai + 1], dz = x[bi + 2] - x[ai + 2]
      const len2 = dx * dx + dy * dy + dz * dz, max = 1.20 * d.edgeRestLengths[e]
      if (len2 <= max * max) continue
      const wa = mass[a] * (1 - pins[a]), wb = mass[b] * (1 - pins[b])
      const k = (1 - max / Math.sqrt(len2)) * .86 / (wa + wb + 1e-8)
      x[ai] += dx * k * wa; x[ai + 1] += dy * k * wa; x[ai + 2] += dz * k * wa
      x[bi] -= dx * k * wb; x[bi + 1] -= dy * k * wb; x[bi + 2] -= dz * k * wb
      limitedVertices[a] = limitedVertices[b] = 1
      limited = true
    }
    if (!limited || !activeCount) return
    for (let i = 0, j = 0; i < count; i++, j += 3) {
      if (!limitedVertices[i]) continue
      query(x[j], x[j + 1], x[j + 2], x[j], x[j + 1], x[j + 2])
      const margin = grip && (regions[i] & 16) ? GRIP_THICKNESS : THICKNESS
      const bodyMask = lowMask
      let hands = highMask
      bodyForVertex(i, j, bodyMask, margin, false, 0)
      while (hands) {
        const id = 31 - Math.clz32(hands & -hands)
        hands &= hands - 1
        projectCapsule(i, j, BODY_COUNT + id, margin, true, 0, grip ? bodyMask : 0)
      }
      if (highMask) bodyForVertex(i, j, bodyMask, margin, false, 0)
    }
  }

  function deformation(a, b, c, k, out) {
    const dx = x[b] - x[a], dy = x[b + 1] - x[a + 1], dz = x[b + 2] - x[a + 2]
    const ex = x[c] - x[a], ey = x[c + 1] - x[a + 1], ez = x[c + 2] - x[a + 2]
    const gu = DmInv[k], gv = DmInv[k + 1], hu = DmInv[k + 2], hv = DmInv[k + 3]
    out[0] = dx * gu + ex * hu; out[1] = dy * gu + ey * hu; out[2] = dz * gu + ez * hu
    out[3] = dx * gv + ex * hv; out[4] = dy * gv + ey * hv; out[5] = dz * gv + ez * hv
  }
  const F = new Float64Array(6)
  const stretchDirection = new Float64Array(9)
  function limitMaterialStretch() {
    for (let j = 0, k = 0; j < faces.length; j += 3, k += 4) {
      const a = faces[j], b = faces[j + 1], c = faces[j + 2]
      const ai = 3 * a, bi = 3 * b, ci = 3 * c
      deformation(ai, bi, ci, k, F)
      const uu = sq(F[0]) + sq(F[1]) + sq(F[2]), vv = sq(F[3]) + sq(F[4]) + sq(F[5])
      const uv = F[0] * F[3] + F[1] * F[4] + F[2] * F[5]
      const limit = 1.095
      // Gershgorin's bound avoids an eigensolve on unstrained elements.
      if (Math.max(uu, vv) + Math.abs(uv) <= limit * limit) continue
      const eigen = .5 * (uu + vv + Math.sqrt(sq(uu - vv) + 4 * uv * uv))
      if (eigen <= limit * limit) continue
      const sigma = Math.sqrt(eigen)
      let u = uv, v = eigen - uu
      if (Math.abs(u) + Math.abs(v) < 1e-9) { u = 1; v = 0 }
      const n = 1 / Math.sqrt(u * u + v * v)
      u *= n; v *= n
      const dx = (u * F[0] + v * F[3]) / sigma, dy = (u * F[1] + v * F[4]) / sigma, dz = (u * F[2] + v * F[5]) / sigma
      const gb = u * DmInv[k] + v * DmInv[k + 1], gc = u * DmInv[k + 2] + v * DmInv[k + 3], ga = -gb - gc
      let effectiveMass = 0
      for (let p = 0; p < 3; p++) {
        const i = faces[j + p], m = 3 * i
        const g = p === 0 ? ga : p === 1 ? gb : gc
        const nx = skinNormal[m], ny = skinNormal[m + 1], nz = skinNormal[m + 2]
        const inward = g * (dx * nx + dy * ny + dz * nz)
        const min = grip && d.gripMask[i] ? .0005 : .004
        const active = inward > 0 ? clamp(1 - (contact[2 * i] - min) / .009, 0, 1) : 0
        const w = mass[i] * (1 - pins[i]), offset = 3 * p
        const damp = inward * active
        stretchDirection[offset] = w * (g * dx - damp * nx)
        stretchDirection[offset + 1] = w * (g * dy - damp * ny)
        stretchDirection[offset + 2] = w * (g * dz - damp * nz)
        effectiveMass += w * (g * g - damp * inward)
      }
      const step = -Math.min(.95, sigma - limit) / Math.max(100, effectiveMass)
      for (let p = 0; p < 3; p++) {
        const i = faces[j + p], m = 3 * i, offset = 3 * p
        x[m] += step * stretchDirection[offset]
        x[m + 1] += step * stretchDirection[offset + 1]
        x[m + 2] += step * stretchDirection[offset + 2]
        carrierBarrier(i, m, grip && contact[2 * i + 1] > 0)
      }
    }
  }

  const materialMass = continuum ? new Float32Array(faces.length) : null
  if (continuum) {
    for (let j = 0, k = 0; j < faces.length; j += 3, k += 4) {
      const wa = mass[faces[j]], wb = mass[faces[j + 1]], wc = mass[faces[j + 2]]
      const bu = DmInv[k], bv = DmInv[k + 1], cu = DmInv[k + 2], cv = DmInv[k + 3]
      const au = -bu - cu, av = -bv - cv
      materialMass[j] = wa * au * au + wb * bu * bu + wc * cu * cu
      materialMass[j + 1] = wa * av * av + wb * bv * bv + wc * cv * cv
      materialMass[j + 2] = wa * au * av + wb * bu * bv + wc * cu * cv
    }
  }

  function membrane(h2) {
    for (let t = 0, j = 0, k = 0; j < faces.length; t++, j += 3, k += 4) {
      const a = faces[j] * 3, b = faces[j + 1] * 3, c = faces[j + 2] * 3
      const bu = DmInv[k], cu = DmInv[k + 2], bv = DmInv[k + 1], cv = DmInv[k + 3]
      const au = -bu - cu, av = -bv - cv
      deformation(a, b, c, k, F)
      const ux = F[0], uy = F[1], uz = F[2], vx = F[3], vy = F[4], vz = F[5]
      const uu = ux * ux + uy * uy + uz * uz, vv = vx * vx + vy * vy + vz * vz
      const uv = ux * vx + uy * vy + uz * vz
      const wuu = materialMass[j], wvv = materialMass[j + 1], wuv = materialMass[j + 2]
      const alpha = 1 / (restAreas[t] * h2)
      // Factor the 3×3 XPBD Gram system for warp, weft and shear from a
      // single deformation gradient. Positive compliance regularizes the
      // solve even when a triangle momentarily folds flat.
      const m00 = wuu * uu + alpha / eu, m01 = wuv * uv, m02 = wuu * uv + wuv * uu
      const m11 = wvv * vv + alpha / ev, m12 = wuv * vv + wvv * uv
      const m22 = wuu * vv + wvv * uu + 2 * wuv * uv + alpha / shear
      const l10 = m01 / m00, l20 = m02 / m00
      const p11 = m11 - l10 * m01, p12 = m12 - l20 * m01, l21 = p12 / p11
      const p22 = m22 - l20 * m02 - l21 * p12
      const fu = .5 * (1 - uu), fv = .5 * (1 - vv) - l10 * fu, fs = -uv - l20 * fu - l21 * fv
      const ds = fs / p22, dv = fv / p11 - l21 * ds, du = fu / m00 - l10 * dv - l20 * ds
      const wa = mass[faces[j]], wb = mass[faces[j + 1]], wc = mass[faces[j + 2]]
      const ax = wa * (au * du + av * ds), ay = wa * (av * dv + au * ds)
      const bx = wb * (bu * du + bv * ds), by = wb * (bv * dv + bu * ds)
      const cx = wc * (cu * du + cv * ds), cy = wc * (cv * dv + cu * ds)
      x[a] += ux * ax + vx * ay; x[a + 1] += uy * ax + vy * ay; x[a + 2] += uz * ax + vz * ay
      x[b] += ux * bx + vx * by; x[b + 1] += uy * bx + vy * by; x[b + 2] += uz * bx + vz * by
      x[c] += ux * cx + vx * cy; x[c + 1] += uy * cx + vy * cy; x[c + 2] += uz * cx + vz * cy
    }
  }

  function dihedrals(h2) {
    const tail = geometry.attributes.aTailor.array
    for (let i = 0, j = 0; j < hinges.length; i++, j += 4) {
      const a = hinges[j], b = hinges[j + 1], c = hinges[j + 2], o = hinges[j + 3]
      const ia = 3 * a, ib = 3 * b, ic = 3 * c, io = 3 * o
      const ex = x[ib] - x[ia], ey = x[ib + 1] - x[ia + 1], ez = x[ib + 2] - x[ia + 2]
      const ux = x[ic] - x[ia], uy = x[ic + 1] - x[ia + 1], uz = x[ic + 2] - x[ia + 2]
      const vx = x[io] - x[ia], vy = x[io + 1] - x[ia + 1], vz = x[io + 2] - x[ia + 2]
      const nx = ey * uz - ez * uy, ny = ez * ux - ex * uz, nz = ex * uy - ey * ux
      const mx = vy * ez - vz * ey, my = vz * ex - vx * ez, mz = vx * ey - vy * ex
      const e2 = ex * ex + ey * ey + ez * ez, n2 = nx * nx + ny * ny + nz * nz, m2 = mx * mx + my * my + mz * mz
      if (e2 < 1e-10 || n2 < 1e-13 || m2 < 1e-13) continue
      const len = Math.sqrt(e2)
      const sin = ((ny * mz - nz * my) * ex + (nz * mx - nx * mz) * ey + (nx * my - ny * mx) * ez) / len
      const cos = nx * mx + ny * my + nz * mz
      let theta = Math.atan2(sin, cos) - d.hingeRestAngles[i]
      if (theta > Math.PI) theta -= PI2
      if (theta < -Math.PI) theta += PI2
      const tc = (ex * ux + ey * uy + ez * uz) / e2, to = (ex * vx + ey * vy + ez * vz) / e2
      const kc = -len / n2, ko = -len / m2
      const cx = nx * kc, cy = ny * kc, cz = nz * kc, ox = mx * ko, oy = my * ko, oz = mz * ko
      const bx = -tc * cx - to * ox, by = -tc * cy - to * oy, bz = -tc * cz - to * oz
      const ax = -cx - ox - bx, ay = -cy - oy - by, az = -cz - oz - bz
      const stiff = bend * len / d.hingeDualWidths[i] * (1 + 2 * Math.min(tail[4 * a + 3], tail[4 * b + 3]))
      const dl = -theta / (1 / (stiff * h2) + mass[a] * (ax * ax + ay * ay + az * az) +
        mass[b] * (bx * bx + by * by + bz * bz) + mass[c] * (cx * cx + cy * cy + cz * cz) +
        mass[o] * (ox * ox + oy * oy + oz * oz))
      x[ia] += mass[a] * dl * ax; x[ia + 1] += mass[a] * dl * ay; x[ia + 2] += mass[a] * dl * az
      x[ib] += mass[b] * dl * bx; x[ib + 1] += mass[b] * dl * by; x[ib + 2] += mass[b] * dl * bz
      x[ic] += mass[c] * dl * cx; x[ic + 1] += mass[c] * dl * cy; x[ic + 2] += mass[c] * dl * cz
      x[io] += mass[o] * dl * ox; x[io + 1] += mass[o] * dl * oy; x[io + 2] += mass[o] * dl * oz
    }
  }

  function anchors(h) {
    if (!usePins) return
    for (let i = 0, j = 0; i < count; i++, j += 3) {
      const w = pins[i]
      if (w > 0) {
        const k = w >= .94 ? 1 : 1 - Math.exp(-h * 420 * w * w)
        x[j] += k * (target[j] - x[j]); x[j + 1] += k * (target[j + 1] - x[j + 1])
        x[j + 2] += k * (target[j + 2] - x[j + 2])
      }
      const anchor = d.tetherAnchors[i]
      if (anchor < 0 || anchor === i) continue
      const a = anchor * 3, dx = x[j] - x[a], dy = x[j + 1] - x[a + 1], dz = x[j + 2] - x[a + 2]
      const length2 = dx * dx + dy * dy + dz * dz, limit = d.tetherLengths[i]
      if (length2 <= limit * limit) continue
      const k = .95 * (1 - limit / Math.sqrt(length2))
      x[j] -= k * dx; x[j + 1] -= k * dy; x[j + 2] -= k * dz
    }
  }

  function withinBounds(ax, ay, az, bx, by, bz, ca, inset = 0) {
    return !(Math.max(ax, bx) < bounds[ca] + inset || Math.max(ay, by) < bounds[ca + 1] + inset ||
      Math.max(az, bz) < bounds[ca + 2] + inset || Math.min(ax, bx) > bounds[ca + 3] - inset ||
      Math.min(ay, by) > bounds[ca + 4] - inset || Math.min(az, bz) > bounds[ca + 5] - inset)
  }

  function projectCapsule(i, j, id, margin, sweep, friction, innerMask = 0) {
    const k = id * 8
    const ax = local0[j], ay = local0[j + 1], az = local0[j + 2]
    const bx = x[j], by = x[j + 1], bz = x[j + 2]
    if (!withinBounds(sweep ? ax : bx, sweep ? ay : by, sweep ? az : bz, bx, by, bz, 6 * id, .040)) return
    const gap = capsuleDistance(bx, by, bz, cap0, cap1, k, 1, witness)
    let nx = witness[0], ny = witness[1], nz = witness[2], s = witness[3]
    let correction = Math.max(0, margin - gap)
    if (sweep) {
      const dx = bx - ax, dy = by - ay, dz = bz - az
      const rvx = dx - cap1[k] + cap0[k], rvy = dy - cap1[k + 1] + cap0[k + 1], rvz = dz - cap1[k + 2] + cap0[k + 2]
      const svx = dx - cap1[k + 4] + cap0[k + 4], svy = dy - cap1[k + 5] + cap0[k + 5], svz = dz - cap1[k + 6] + cap0[k + 6]
      const speed = Math.max(Math.sqrt(rvx * rvx + rvy * rvy + rvz * rvz), Math.sqrt(svx * svx + svy * svy + svz * svz)) +
        Math.max(Math.abs(cap1[k + 3] - cap0[k + 3]), Math.abs(cap1[k + 7] - cap0[k + 7]))
      if (gap < margin + speed && speed > .00015) {
        let t = 0, clear = capsuleDistance(ax, ay, az, cap0, cap1, k, 0, hit) - margin
        // A start-time support plane also certifies the complete linear sweep
        // when both endpoint spheres stay behind it at the other endpoint.
        const sep0 = hit[0] * (bx - cap1[k]) + hit[1] * (by - cap1[k + 1]) + hit[2] * (bz - cap1[k + 2]) - cap1[k + 3]
        const sep1 = hit[0] * (bx - cap1[k + 4]) + hit[1] * (by - cap1[k + 5]) + hit[2] * (bz - cap1[k + 6]) - cap1[k + 7]
        if (clear >= -.00015 && Math.min(sep0, sep1) < margin) {
          let impact = clear <= .00008
          const iterations = skinned ? 4 : 12
          for (let iter = 0; !impact && iter < iterations; iter++) {
            t += clear / speed
            if (t >= 1) break
            clear = capsuleDistance(ax + t * dx, ay + t * dy, az + t * dz, cap0, cap1, k, t, hit) - margin
            impact = clear <= .00008
            if (!skinned && iter === iterations - 1 && !impact) {
              impact = true
              telemetry.fallbackCount++
            }
          }
          if (impact) {
            const u = hit[3]
            const ex = lerp(cap1[k], cap1[k + 4], u), ey = lerp(cap1[k + 1], cap1[k + 5], u)
            const ez = lerp(cap1[k + 2], cap1[k + 6], u), r = lerp(cap1[k + 3], cap1[k + 7], u)
            const plane = r + margin - (hit[0] * (bx - ex) + hit[1] * (by - ey) + hit[2] * (bz - ez))
            if (plane > 0) {
              correction = plane
              nx = hit[0]; ny = hit[1]; nz = hit[2]; s = u
            }
          }
        }
      }
    }
    if (correction <= 0) return
    if (skinned && id < BODY_COUNT) correction = Math.min(correction, .0015)
    let cx = nx * correction, cy = ny * correction, cz = nz * correction
    if (innerMask) {
      while (innerMask) {
        const skin = 31 - Math.clz32(innerMask & -innerMask)
        innerMask &= innerMask - 1
        const clearance = capsuleDistance(bx, by, bz, cap0, cap1, skin * 8, 1, hit)
        const along = hit[0] * cx + hit[1] * cy + hit[2] * cz
        const blocked = -Math.max(0, clearance - margin) - along
        if (blocked > 0) {
          cx += blocked * hit[0]; cy += blocked * hit[1]; cz += blocked * hit[2]
        }
      }
      correction = Math.max(0, cx * nx + cy * ny + cz * nz)
    }
    x[j] += cx; x[j + 1] += cy; x[j + 2] += cz
    if (friction) {
      const dx = bx - ax - lerp(cap1[k] - cap0[k], cap1[k + 4] - cap0[k + 4], s)
      const dy = by - ay - lerp(cap1[k + 1] - cap0[k + 1], cap1[k + 5] - cap0[k + 5], s)
      const dz = bz - az - lerp(cap1[k + 2] - cap0[k + 2], cap1[k + 6] - cap0[k + 6], s)
      const dn = dx * nx + dy * ny + dz * nz
      const tx = dx - dn * nx, ty = dy - dn * ny, tz = dz - dn * nz
      const length = Math.sqrt(tx * tx + ty * ty + tz * tz)
      const f = length > 1e-8 ? Math.min(1, friction * correction / length) : 0
      x[j] -= f * tx; x[j + 1] -= f * ty; x[j + 2] -= f * tz
    }
    contact[2 * i + 1] = Math.max(contact[2 * i + 1], clamp(correction * 300, 0, 1))
  }

  function bodyForVertex(i, j, mask, margin, sweep, friction) {
    const shins = mask & ((1 << 15) | (1 << 16))
    if (shins & (1 << 15)) projectCapsule(i, j, 15, margin, sweep, friction)
    if (shins & (1 << 16)) projectCapsule(i, j, 16, margin, sweep, friction)
    mask &= ~shins
    while (mask) {
      const id = 31 - Math.clz32(mask & -mask)
      mask &= mask - 1
      projectCapsule(i, j, id, margin, sweep, friction)
    }
  }

  function collision() {
    for (let i = 0, j = 0; i < count; i++, j += 3) {
      contact[2 * i + 1] = 0
      if (skinned) carrierBarrier(i, j)
    }
    if (activeCount === 0) return
    for (let i = 0, j = 0; i < count; i++, j += 3) {
      const gripPatch = grip && (regions[i] & 16)
      const margin = gripPatch ? GRIP_THICKNESS : THICKNESS
      query(local0[j], local0[j + 1], local0[j + 2], x[j], x[j + 1], x[j + 2])
      let bodyMask = lowMask, handMask = highMask
      bodyForVertex(i, j, bodyMask, margin, true, gripPatch ? .24 : .12)
      if (bodyMask && !skinned) {
        query(local0[j], local0[j + 1], local0[j + 2], x[j], x[j + 1], x[j + 2])
        bodyMask |= lowMask; handMask |= highMask
      }
      if (!handMask) {
        if (skinned && bodyMask) carrierBarrier(i, j)
        continue
      }
      const bx = x[j], by = x[j + 1], bz = x[j + 2]
      while (handMask) {
        const id = 31 - Math.clz32(handMask & -handMask)
        handMask &= handMask - 1
        projectCapsule(i, j, BODY_COUNT + id, margin, true, gripPatch ? .64 : .08, gripPatch ? bodyMask : 0)
      }
      const moved = x[j] !== bx || x[j + 1] !== by || x[j + 2] !== bz
      // Keep the body-side solution even where a fitted hand proxy overlaps
      // the shin proxy and the original corridor is physically infeasible.
      if (moved && bodyMask) bodyForVertex(i, j, bodyMask, margin, false, 0)
      if (gripPatch && bodyMask) bodyForVertex(i, j, bodyMask, margin, false, 0)
      if (skinned) carrierBarrier(i, j, gripPatch && moved)
    }
  }

  function closestTriangleDistance(px, py, pz) {
    // Closest point of a triangle (Ericson's Voronoi regions).
    const abx = triB.x - triA.x, aby = triB.y - triA.y, abz = triB.z - triA.z
    const acx = triC.x - triA.x, acy = triC.y - triA.y, acz = triC.z - triA.z
    const ax = px - triA.x, ay = py - triA.y, az = pz - triA.z
    const d1 = abx * ax + aby * ay + abz * az, d2 = acx * ax + acy * ay + acz * az
    if (d1 <= 0 && d2 <= 0) return Math.sqrt(ax * ax + ay * ay + az * az)
    const bx = px - triB.x, by = py - triB.y, bz = pz - triB.z
    const d3 = abx * bx + aby * by + abz * bz, d4 = acx * bx + acy * by + acz * bz
    if (d3 >= 0 && d4 <= d3) return Math.sqrt(bx * bx + by * by + bz * bz)
    const vc = d1 * d4 - d3 * d2
    if (vc <= 0 && d1 >= 0 && d3 <= 0) {
      const t = d1 / (d1 - d3)
      return Math.sqrt(sq(ax - t * abx) + sq(ay - t * aby) + sq(az - t * abz))
    }
    const cx = px - triC.x, cy = py - triC.y, cz = pz - triC.z
    const d5 = abx * cx + aby * cy + abz * cz, d6 = acx * cx + acy * cy + acz * cz
    if (d6 >= 0 && d5 <= d6) return Math.sqrt(cx * cx + cy * cy + cz * cz)
    const vb = d5 * d2 - d1 * d6
    if (vb <= 0 && d2 >= 0 && d6 <= 0) {
      const t = d2 / (d2 - d6)
      return Math.sqrt(sq(ax - t * acx) + sq(ay - t * acy) + sq(az - t * acz))
    }
    const va = d3 * d6 - d5 * d4
    if (va <= 0 && d4 >= d3 && d5 >= d6) {
      const t = (d4 - d3) / (d4 - d3 + d5 - d6)
      return Math.sqrt(sq(bx - t * (triC.x - triB.x)) + sq(by - t * (triC.y - triB.y)) + sq(bz - t * (triC.z - triB.z)))
    }
    const denom = 1 / (va + vb + vc), v = vb * denom, w = vc * denom
    return Math.sqrt(sq(ax - abx * v - acx * w) + sq(ay - aby * v - acy * w) + sq(az - abz * v - acz * w))
  }

  function updateGripBounds() {
    gripLinkCount.fill(0)
    for (let i = 0, k = 0; i < gripFaceCount; i++, k += 6) {
      const j = gripFaces[i], a = 3 * faces[j], b = 3 * faces[j + 1], c = 3 * faces[j + 2]
      for (let n = 0; n < 3; n++) {
        gripBounds[k + n] = Math.min(x[a + n], x[b + n], x[c + n])
        gripBounds[k + n + 3] = Math.max(x[a + n], x[b + n], x[c + n])
      }
      query(gripBounds[k], gripBounds[k + 1], gripBounds[k + 2],
        gripBounds[k + 3], gripBounds[k + 4], gripBounds[k + 5])
      let mask = highMask
      while (mask) {
        const finger = 31 - Math.clz32(mask & -mask)
        mask &= mask - 1
        gripLinks[finger * gripFaceCount + gripLinkCount[finger]++] = i
      }
    }
  }

  function gripCapsuleDistance(id, s, measurePad, maxGap, searchAll = false) {
    const ci = id * 8
    const px = lerp(cap1[ci], cap1[ci + 4], s), py = lerp(cap1[ci + 1], cap1[ci + 5], s), pz = lerp(cap1[ci + 2], cap1[ci + 6], s)
    const radius = lerp(cap1[ci + 3], cap1[ci + 7], s)
    let penetration = 0, nearest = maxGap
    gripWorstFace = -1
    gripNearestFace = -1
    let range = radius + (measurePad ? nearest : 0)
    const finger = id - BODY_COUNT, start = finger * gripFaceCount
    const count = searchAll ? gripFaceCount : gripLinkCount[finger]
    for (let i = 0; i < count; i++) {
      const index = searchAll ? i : gripLinks[start + i], k = 6 * index
      if (px + range < gripBounds[k] || px - range > gripBounds[k + 3] ||
          py + range < gripBounds[k + 1] || py - range > gripBounds[k + 4] ||
          pz + range < gripBounds[k + 2] || pz - range > gripBounds[k + 5]) continue
      const j = gripFaces[index]
      triA.fromArray(x, 3 * faces[j]); triB.fromArray(x, 3 * faces[j + 1]); triC.fromArray(x, 3 * faces[j + 2])
      const gap = closestTriangleDistance(px, py, pz) - radius
      if (gap < penetration) {
        penetration = gap
        gripWorstFace = j
      }
      if (measurePad && Math.abs(gap) < nearest) {
        nearest = Math.abs(gap)
        gripNearestGap = gap
        gripNearestFace = j
        range = radius + nearest
      }
    }
    witness[0] = penetration
    return nearest
  }

  function solveGripFaces() {
    updateGripBounds()
    for (let cap = 0; cap < activeCount; cap++) {
      const id = activeCapsules[cap], ci = id * 8
      if (id < BODY_COUNT) continue
      const segment = (id - BODY_COUNT) & 15
      const distal = segment > 0 && segment % 3 === 0
      let face = -1, depth = .00055, at = 0
      let padFace = -1, padGap = .012, padAt = 0
      for (let s = 0; s < 3; s++) {
        const nearest = gripCapsuleDistance(id, .5 * s, distal && s > 0, padGap)
        if (nearest < padGap && gripNearestGap > .0008) {
          padGap = nearest; padFace = gripNearestFace; padAt = .5 * s
        }
        if (-witness[0] <= depth) continue
        face = gripWorstFace; depth = -witness[0]; at = .5 * s
      }
      if (face < 0 && padFace >= 0) {
        // Let a gripping pad pick up nearby slack only from the outward
        // side. The skin half-space still takes priority on every vertex.
        face = padFace; at = padAt; depth = -Math.min(.0012, .20 * (padGap - .0008))
      }
      if (face < 0) continue
      const a = faces[face], b = faces[face + 1], c = faces[face + 2]
      triA.fromArray(x, 3 * a); triB.fromArray(x, 3 * b); triC.fromArray(x, 3 * c)
      gripCenter.set(lerp(cap1[ci], cap1[ci + 4], at), lerp(cap1[ci + 1], cap1[ci + 5], at), lerp(cap1[ci + 2], cap1[ci + 6], at))
      gripTriangle.closestPointToPoint(gripCenter, gripPoint)
      if (!gripTriangle.getBarycoord(gripPoint, gripBarycentric)) continue
      gripPoint.sub(gripCenter)
      const { x: u, y: v, z: w } = gripBarycentric
      gripPoint.normalize()
      if (depth < 0) {
        const nx = u * skinNormal[3 * a] + v * skinNormal[3 * b] + w * skinNormal[3 * c]
        const ny = u * skinNormal[3 * a + 1] + v * skinNormal[3 * b + 1] + w * skinNormal[3 * c + 1]
        const nz = u * skinNormal[3 * a + 2] + v * skinNormal[3 * b + 2] + w * skinNormal[3 * c + 2]
        if (nx * gripPoint.x + ny * gripPoint.y + nz * gripPoint.z > -.25) continue
      }
      const gain = Math.min(.003, depth) / Math.max(.1, u * u + v * v + w * w)
      gripPoint.multiplyScalar(gain)
      for (let k = 0; k < 3; k++) {
        const i = faces[face + k], j = 3 * i
        const weight = gripBarycentric.getComponent(k)
        x[j] += weight * gripPoint.x; x[j + 1] += weight * gripPoint.y; x[j + 2] += weight * gripPoint.z
        carrierBarrier(i, j, true)
      }
    }
  }

  function clearance(measurePads) {
    histogram.fill(0)
    let deepest = 0
    if (skinned) {
      for (let i = 0; i < contact.length; i += 2) {
        histogram[Math.min(255, Math.ceil(Math.max(0, -contact[i] * 10000)))]++
      }
    } else for (let i = 0, j = 0; i < count; i++, j += 3) {
      const px = x[j], py = x[j + 1], pz = x[j + 2]
      let gap = .04
      query(px, py, pz, px, py, pz)
      let mask = lowMask
      while (mask) {
        const id = 31 - Math.clz32(mask & -mask)
        mask &= mask - 1
        if (!withinBounds(px, py, pz, px, py, pz, 6 * id)) continue
        const d = capsuleDistance(px, py, pz, cap0, cap1, id * 8, 1, null)
        gap = Math.min(gap, d)
      }
      if (grip && (regions[i] & 16)) {
        mask = highMask
        while (mask) {
          const id = 31 - Math.clz32(mask & -mask) + BODY_COUNT
          mask &= mask - 1
          if (!withinBounds(px, py, pz, px, py, pz, 6 * id)) continue
          deepest = Math.min(deepest, capsuleDistance(px, py, pz, cap0, cap1, id * 8, 1, null))
        }
      }
      const pen = Math.max(0, -gap * 1000)
      histogram[Math.min(255, Math.ceil(pen * 10))]++
      contact[2 * i] = Math.max(0, gap)
    }
    const at = Math.ceil(count * .99)
    let sorted = 0, k = 0
    while (k < 255 && (sorted += histogram[k]) < at) k++
    telemetry.p99PenetrationMm = k * .1
    telemetry.gripDeepestMm = deepest * 1000
    telemetry.gripPadMaxMm = 0
    telemetry.gripPass = !grip
    if (!grip || !measurePads) return
    updateGripBounds()
    gripPads.fill(Infinity)
    let pads = 0
    for (let n = 0; n < activeCount; n++) {
      const id = activeCapsules[n]
      if (id < BODY_COUNT) continue
      const side = (id - BODY_COUNT) >> 4, segment = (id - BODY_COUNT) & 15
      const distal = segment > 0 && segment % 3 === 0
      let nearest = .041
      for (let s = 0; s < 3; s++) {
        const gap = gripCapsuleDistance(id, s * .5, distal && s > 0, nearest)
        deepest = Math.min(deepest, witness[0])
        nearest = Math.min(nearest, gap)
      }
      if (distal) {
        if (nearest === .041) {
          nearest = gripCapsuleDistance(id, .5, true, Infinity, true)
          nearest = gripCapsuleDistance(id, 1, true, nearest, true)
        }
        gripPads[side * 5 + segment / 3 - 1] = nearest
        pads++
      }
    }
    let padMax = 0, measured = 0
    for (let i = 0; i < 10; i++) {
      if (!Number.isFinite(gripPads[i])) continue
      padMax = Math.max(padMax, gripPads[i])
      measured++
    }
    telemetry.gripPadMaxMm = padMax * 1000
    telemetry.gripDeepestMm = deepest * 1000
    telemetry.gripPass = pads === 10 && measured === pads && padMax < .002 && deepest >= -.0006
    if (deepest < -.0006) telemetry.fallbackCount++
  }

  function strainPacket(elapsed, instant) {
    sums.fill(0)
    let maxStretch = 0
    for (let j = 0, t = 0; j < faces.length; j += 3, t++) {
      const a = faces[j], b = faces[j + 1], c = faces[j + 2], k = 4 * t
      deformation(3 * a, 3 * b, 3 * c, k, F)
      const cuu = F[0] * F[0] + F[1] * F[1] + F[2] * F[2]
      const cvv = F[3] * F[3] + F[4] * F[4] + F[5] * F[5]
      const cuv = F[0] * F[3] + F[1] * F[4] + F[2] * F[5]
      const peak = .5 * (cuu + cvv + Math.sqrt(sq(cuu - cvv) + 4 * cuv * cuv))
      maxStretch = Math.max(maxStretch, peak)
      const area = restAreas[t], panel = d.trianglePanels[t]
      for (let o = j; o < j + 3; o++) {
        const i = faces[o], s = 4 * i
        if (d.panelIds[i] !== panel) continue
        sums[s] += cuu * area; sums[s + 1] += cuv * area; sums[s + 2] += cvv * area; sums[s + 3] += area
      }
    }
    telemetry.maxStretchPct = Math.max(0, (Math.sqrt(maxStretch) - 1) * 100)
    const rise = instant ? 1 : 1 - Math.exp(-elapsed / .025), relax = instant ? 1 : 1 - Math.exp(-elapsed / .055)
    for (let i = 0, s = 0; i < count; i++, s += 4) {
      const area = sums[s + 3]
      if (area <= 0) continue
      const u = sums[s] / area, w = sums[s + 1] / area, v = sums[s + 2] / area
      const raw = u + v - Math.sqrt(sq(u - v) + 4 * w * w)
      const previous = strain[s] + strain[s + 2] - Math.sqrt(sq(strain[s] - strain[s + 2]) + 4 * strain[s + 1] * strain[s + 1])
      const alpha = raw < previous ? rise : relax
      strain[s] += alpha * (u - strain[s]); strain[s + 1] += alpha * (w - strain[s + 1])
      strain[s + 2] += alpha * (v - strain[s + 2])
      const theta = .5 * Math.atan2(2 * strain[s + 1], strain[s] - strain[s + 2])
      sums[s] = -Math.sin(theta); sums[s + 1] = Math.cos(theta); sums[s + 2] = 0; sums[s + 3] = 0
    }
    for (let j = 0; j < edges.length; j += 2) {
      const a = edges[j], b = edges[j + 1]
      if (d.panelIds[a] !== d.panelIds[b]) continue
      const du = chart[2 * a] - chart[2 * b], dv = chart[2 * a + 1] - chart[2 * b + 1]
      const c2 = du * du + dv * dv
      if (c2 < 1e-10) continue
      const ia = a * 3, ib = b * 3, sa = a * 4, sb = b * 4
      const dx = x[ib] - x[ia], dy = x[ib + 1] - x[ia + 1], dz = x[ib + 2] - x[ia + 2]
      const length2 = dx * dx + dy * dy + dz * dz
      if (length2 < 1e-8) continue
      const wa = sq(du * sums[sa] + dv * sums[sa + 1]) / c2
      const wb = sq(du * sums[sb] + dv * sums[sb + 1]) / c2
      sums[sa + 2] -= wa * 2 * (dx * normal[ia] + dy * normal[ia + 1] + dz * normal[ia + 2]) / length2
      sums[sb + 2] += wb * 2 * (dx * normal[ib] + dy * normal[ib + 1] + dz * normal[ib + 2]) / length2
      sums[sa + 3] += wa; sums[sb + 3] += wb
    }
    for (let s = 0; s < strain.length; s += 4) {
      strain[s + 3] = sums[s + 3] > 1e-8 ? clamp(sums[s + 2] / sums[s + 3], -80, 80) : 0
    }
  }

  function substep(h, ballistic, settling, finishTick) {
    predict(h, ballistic, settling)
    if (doStructure) {
      const h2 = h * h
      if (continuum) membrane(h2)
      else distances(h2)
      dihedrals(h2)
    }
    anchors(h)
    collision()
    if (doStructure && !continuum && !skinned) limitExtension()
    if (doStructure && skinned && finishTick) limitMaterialStretch()
    if (skinned && grip && finishTick) solveGripFaces()
    for (let i = 0, j = 0; j < x.length; i++, j += 3) {
      if (!Number.isFinite(x[j] + x[j + 1] + x[j + 2])) {
        x[j] = local0[j]; x[j + 1] = local0[j + 1]; x[j + 2] = local0[j + 2]
        velocity[j] = 0; velocity[j + 1] = 0; velocity[j + 2] = 0
        telemetry.fallbackCount++
        telemetry.nonFiniteRecoveries++
        continue
      }
      const dx = x[j] - predicted[j], dy = x[j + 1] - predicted[j + 1], dz = x[j + 2] - predicted[j + 2]
      let inverseH = 1 / h
      if (contact[2 * i + 1] > .5) {
        // Recovery from a mutually intersecting collider pair can project
        // further than either carrier travelled. Keep that repair positional
        // instead of reflecting the entire correction back into the garment.
        const repair = 3 * h + 1.35 * capsuleTravel
        const distance2 = dx * dx + dy * dy + dz * dz
        if (distance2 > repair * repair) inverseH *= repair / Math.sqrt(distance2)
      }
      velocity[j] = inertialV[j] + dx * inverseH
      velocity[j + 1] = inertialV[j + 1] + dy * inverseH
      velocity[j + 2] = inertialV[j + 2] + dz * inverseH
    }
  }

  function inputs(a, b, ha, hb, handsActive) {
    const ac = packCapsules(a, bodyA, BODY_COUNT), bc = packCapsules(b ?? a, bodyB, BODY_COUNT)
    bodyCount = Math.min(ac, bc)
    handCount = handsActive ? Math.min(packCapsules(ha, handA, HAND_COUNT), packCapsules(hb ?? ha, handB, HAND_COUNT)) : 0
  }

  const handsActive = ({ pose }) =>
    (pose?.grab ?? 0) + (pose?.cradle ?? 0) + (pose?.hold ?? 0) + (pose?.sit ?? 0) >= .05

  function samePalette(a, b) {
    if (a === b) return true
    for (let i = 0; i < posePalette.length; i++) if (a[i] !== b[i]) return false
    return true
  }

  function gripActive(snapshot) {
    return handCount > 0 && ((snapshot.pose?.grab ?? 0) > .2 || (snapshot.pose?.cradle ?? 0) > .2)
  }

  function resetToEquilibrium(snapshot, capsules, handCapsules, settleSteps = 36, paletteV2) {
    const now = performance.now()
    telemetry.fallbackCount = 0
    telemetry.nonFiniteRecoveries = 0
    skinned = usePins && !!d.skinIndices && paletteV2?.length === posePalette.length
    standing = !!snapshot.stance && !handsActive(snapshot)
    inputs(capsules, capsules, handCapsules, handCapsules, handsActive(snapshot))
    grip = gripActive(snapshot)
    q0.fromArray(snapshot.rootQuat ?? IDENTITY).normalize(); q1.copy(q0)
    root0.fill(0); root1.fill(0); rootV0.fill(0); rootV1.fill(0)
    x.set(rest); velocity.fill(0); contact.fill(0)
    strain.fill(0)
    for (let i = 0; i < count; i++) strain[4 * i] = strain[4 * i + 2] = 1
    interpolateCapsules(0, 0)
    if (skinned) {
      skinCarriers(paletteV2, paletteV2, 1)
      x.set(target)
    } else {
      carrierTargets(snapshot)
      initializeCarriers()
    }
    if (skinned || activeCount) {
      local0.set(x)
      collision()
    }
    normals()
    for (let i = 0; i < settleSteps; i++) substep(DT / 2, false, true, (i & 1) === 1 || i === settleSteps - 1)
    velocity.fill(0)
    normals(); strainPacket(DT, true); clearance(true)
    tickX.set(x); strain0.set(strain); contact0.set(contact)
    telemetry.substeps = 2
    telemetry.clothMs = performance.now() - now
    syncToGeometry(1)
  }

  function step200Hz(snapA, snapB, capsulesA, capsulesB, handsA, handsB, paletteA, paletteB = paletteA) {
    if (snapB.seek) {
      resetToEquilibrium(snapB, capsulesB ?? capsulesA, handsB ?? handsA, options.seekSettleSteps ?? 36, paletteB)
      return
    }
    const now = performance.now()
    skinned = usePins && !!d.skinIndices && paletteA?.length === posePalette.length && paletteB?.length === posePalette.length
    standing = !!(snapA.stance && snapB.stance) && !handsActive(snapB)
    inputs(capsulesA, capsulesB, handsA, handsB, handsActive(snapA) || handsActive(snapB))
    grip = gripActive(snapB)
    const load = Math.max(snapA.contactG ?? 0, snapB.contactG ?? 0)
    const substeps = 2
    const ballistic = !snapA.stance && !snapB.stance && load === 0
    const staticSkin = skinned && samePalette(paletteA, paletteB)
    const h = DT / substeps
    qA.fromArray(snapA.rootQuat ?? IDENTITY).normalize(); qB.fromArray(snapB.rootQuat ?? IDENTITY).normalize()
    tickX.set(x); strain0.set(strain); contact0.set(contact)
    sampleRoot(snapA, snapB, 0, qA, qB, q0, root0, rootV0)
    for (let i = 0; i < substeps; i++) {
      const t0 = i / substeps, t1 = (i + 1) / substeps
      sampleRoot(snapA, snapB, t1, qA, qB, q1, root1, rootV1)
      interpolateCapsules(t0, t1)
      if (skinned) {
        if (!staticSkin || i === 0) skinCarriers(paletteA, paletteB, staticSkin ? 1 : t1)
      } else carrierTargets(snapB)
      substep(h, ballistic, false, i + 1 === substeps)
      q0.copy(q1); root0.set(root1); rootV0.set(rootV1)
    }
    normals()
    clearance(true)
    strainPacket(DT, false)
    telemetry.substeps = substeps
    telemetry.clothMs = performance.now() - now
  }

  function syncToGeometry(alpha = 1) {
    const a = clamp(alpha, 0, 1)
    const attrs = geometry.attributes, pos = attrs.position.array, norm = attrs.normal.array
    const s = attrs.aStrain.array, c = attrs.aContact.array
    for (let j = 0; j < x.length; j++) pos[j] = lerp(tickX[j], x[j], a)
    // The final contact projection is the only envelope certified against
    // endpoint colliders. During grip, avoid displaying an interpolated
    // intermediate mesh through an opposing palm or shin.
    if (grip) pos.set(x)
    norm.set(normal)
    for (let j = 0; j < strain.length; j++) s[j] = lerp(strain0[j], strain[j], a)
    for (let j = 0; j < contact.length; j++) c[j] = lerp(contact0[j], contact[j], a)
    attrs.position.needsUpdate = true; attrs.normal.needsUpdate = true
    attrs.aStrain.needsUpdate = true; attrs.aContact.needsUpdate = true
    telemetry.uploadBytes = pos.byteLength + norm.byteLength + s.byteLength + c.byteLength
  }

  function saveCheckpoint() {
    return {
      version: 1, positions: x.slice(), priorPositions: tickX.slice(), velocity: velocity.slice(),
      normals: normal.slice(), strain: strain.slice(), priorStrain: strain0.slice(),
      contact: contact.slice(), priorContact: contact0.slice(), grip,
      telemetry: { ...telemetry, clothMs: 0 }
    }
  }

  function loadCheckpoint(cp) {
    if (cp.version !== 1 || cp.positions.length !== x.length) throw new RangeError('Incompatible cloth checkpoint')
    x.set(cp.positions); tickX.set(cp.priorPositions); velocity.set(cp.velocity); normal.set(cp.normals)
    strain.set(cp.strain); strain0.set(cp.priorStrain); contact.set(cp.contact); contact0.set(cp.priorContact)
    grip = cp.grip
    Object.assign(telemetry, cp.telemetry)
    syncToGeometry(1)
  }

  normals()
  for (let i = 0; i < count; i++) {
    strain[4 * i] = strain[4 * i + 2] = strain0[4 * i] = strain0[4 * i + 2] = 1
    contact[2 * i] = contact0[2 * i] = .04
  }
  return { resetToEquilibrium, step200Hz, syncToGeometry, saveCheckpoint, loadCheckpoint,
    getTelemetry: () => telemetry }
}
