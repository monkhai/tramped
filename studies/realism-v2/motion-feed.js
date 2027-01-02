import {Quaternion, Euler} from 'three'
import {poses, Flight} from '../../web/flight.js'
import {seatPose, feetBend} from '../../web/spring-flight.js'
import {stillPose} from '../../web/visuals/stills.js'
import {fittedPose} from '../../web/visuals/positions.js'
import {makeClip, sample as sampleClip, fps as clipFps, ids as clipIds} from '../../transition/motion.js'
import {stance} from '../../pose/stance.js'

export const TICK_HZ = 200
export const DT = 1 / TICK_HZ

export const STILL_POSES = [
  'standing',
  'takeoff',
  'straight',
  'tuck',
  'pike',
  'twist',
  'seat',
  'front',
  'back'
]

export const STILL_LABELS = Object.freeze({
  standing: 'Standing',
  takeoff: 'Takeoff (180°)',
  straight: 'Straight',
  tuck: 'Tuck (150°)',
  pike: 'Pike (140°)',
  twist: 'Straight Twist',
  seat: 'Seat Drop',
  front: 'Front Drop',
  back: 'Back Drop'
})

// 7 Macro Close-Up Camera Bookmarks + Full Body (CONTRACT.md Section 1 & theory-architect.md Section 5.2)
export const CAMERA_BOOKMARKS = Object.freeze([
  {
    id: 'full',
    label: 'Full Body',
    pose: 'standing',
    angle: 24,
    pitch: 0,
    zoom: 1.0,
    offset: 0.0
  },
  {
    id: 'head-neck',
    label: 'Head · Ear · SCM · Hairline',
    pose: 'standing',
    angle: 38,
    pitch: 8,
    zoom: 3.9,
    offset: 0.39
  },
  {
    id: 'shoulder-overhead',
    label: '180° Overhead Shoulder · Axilla',
    pose: 'takeoff',
    angle: 30,
    pitch: 6,
    zoom: 3.1,
    offset: 0.16
  },
  {
    id: 'elbow-arm',
    label: 'Biceps · Triceps · Elbow Crease',
    pose: 'tuck',
    angle: 74,
    pitch: -6,
    zoom: 3.3,
    offset: 0.05
  },
  {
    id: 'shin-grip',
    label: 'Tuck/Pike Hand-on-Shin Grip',
    pose: 'tuck',
    angle: 56,
    pitch: -10,
    zoom: 3.5,
    offset: -0.14
  },
  {
    id: 'trousers-cuff',
    label: 'Waistband · Pintuck · Ankle Cuff',
    pose: 'standing',
    angle: 22,
    pitch: -8,
    zoom: 2.55,
    offset: -0.22,
    athlete: 'male'
  },
  {
    id: 'female-leg',
    label: 'Bare Quad · VMO · Patella · Calf',
    pose: 'takeoff',
    angle: 32,
    pitch: -9,
    zoom: 2.85,
    offset: -0.25,
    athlete: 'female'
  },
  {
    id: 'leotard-detail',
    label: 'Crystal Leotard · Sleeves · Neckline',
    pose: 'straight',
    angle: 24,
    pitch: 5,
    zoom: 3.05,
    offset: 0.11,
    athlete: 'female'
  }
])

// 6 Mandatory Dynamic 200 Hz Stress Sequences (CONTRACT.md Section 1 & dynamics-sim-audit.md)
export const STRESS_TAKES = Object.freeze([
  {
    id: 'sixMetreLateTuck',
    label: '6 m Late Tuck (52.7 g)',
    summary: '2.2 s 0G airborne float → 52.7 g bed bottom-out (-1.32 m) → elastic rebound & late tuck',
    duration: 3.4,
    peakG: 52.68,
    peakSpinDeg: 580,
    defaultCamera: {angle: 26, pitch: -4, zoom: 1.05, offset: -0.02}
  },
  {
    id: 'strongTripleTuck',
    label: 'Strong Triple Tuck (8,195 rad/s²)',
    summary: 'Rapid takeoff → 8,195 rad/s² knee whip → 150° deep shin-grip tuck (12.7 rad/s) → snap open',
    duration: 2.6,
    peakG: 20.01,
    peakSpinDeg: 726,
    defaultCamera: {angle: 42, pitch: -5, zoom: 1.15, offset: 0.0}
  },
  {
    id: 'fiveTwistWrap',
    label: 'Five-Twist Wrap (1,400°/s)',
    summary: 'Straight takeoff → 1,400°/s (24.43 rad/s) multi-twist wrap with pitch+yaw coupling → unwrap',
    duration: 2.5,
    peakG: 24.5,
    peakSpinDeg: 1400,
    defaultCamera: {angle: 28, pitch: 2, zoom: 1.1, offset: 0.02}
  },
  {
    id: 'pikeToTuck',
    label: 'Pike → Tuck Transition (920°/s)',
    summary: '140° pike cradle (cradle=1) → explosive mid-air pike-to-tuck (16.06 rad/s, grab=1) → open',
    duration: 2.4,
    peakG: 22.8,
    peakSpinDeg: 920,
    defaultCamera: {angle: 50, pitch: -6, zoom: 1.2, offset: -0.02}
  },
  {
    id: 'strongHeightRun',
    label: 'Strong Height Run (30.4 g)',
    summary: 'Repeated high rebounds (30.4 g) with discrete launchImpulse ticks & layout twist',
    duration: 3.6,
    peakG: 30.38,
    peakSpinDeg: 1400,
    defaultCamera: {angle: 24, pitch: -2, zoom: 1.0, offset: 0.0}
  },
  {
    id: 'seatDrop',
    label: 'Seat Drop & Rebound (21.5 g)',
    summary: 'Upright pike descent → seat contact (sit=1) → 21.5 g bed compression → rebound to standing',
    duration: 2.4,
    peakG: 21.48,
    peakSpinDeg: 95,
    defaultCamera: {angle: 36, pitch: -6, zoom: 1.15, offset: -0.04}
  }
])

const G = 9.81
const DEG = Math.PI / 180
const CLIPS = Object.fromEntries(clipIds.map(id => [id, makeClip(id, poses)]))
const SEAT_BEND = Object.freeze({...seatPose, hip: 101, knee: 12, lean: 11, elbow: 28})
const NEUTRAL_POSE = Object.freeze({...poses.straight, ankle: 5, hip: 5, knee: 8, lean: 4, shoulder: 5, spread: 4})
const WRAP_HELPER = new Flight({}, () => 1)

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x))
const smooth = x => {
  const t = clamp(x)
  return t * t * (3 - 2 * t)
}
const smoother = x => {
  const t = clamp(x)
  return t * t * t * (t * (t * 6 - 15) + 10)
}
const mix = (a, b, f) => a + (b - a) * f

const POSE_KEYS = Object.keys(poses.straight)

function clonePose(src) {
  const out = {}
  for (let i = 0; i < POSE_KEYS.length; i++) {
    const k = POSE_KEYS[i]
    out[k] = src[k] ?? 0
  }
  return out
}

function blendPose(a, b, f) {
  const t = clamp(f)
  const out = {}
  for (let i = 0; i < POSE_KEYS.length; i++) {
    const k = POSE_KEYS[i]
    const va = a[k] ?? 0
    const vb = b[k] ?? 0
    out[k] = va + (vb - va) * t
  }
  return out
}

function applyTwistWrap(basePose, pull, lead = 0, swing = 12) {
  if (pull <= 1e-6) return clonePose(basePose)
  WRAP_HELPER.basePose = basePose
  WRAP_HELPER.pose = basePose
  WRAP_HELPER.wrapArms(clamp(pull), lead, swing, basePose)
  return clonePose(WRAP_HELPER.pose)
}

function sampleRetimedClip(clipId, u) {
  const clip = CLIPS[clipId]
  return clonePose(sampleClip(clip, clamp(u) * clip.frames))
}

// Match play-stage.js ZYX rotation order: Y = -yaw, Z = pitch
const _euler = new Euler(0, 0, 0, 'ZYX')
const _quat = new Quaternion()
const _invQuat = new Quaternion()

function quatFromPitchYaw(pitch, yaw) {
  _euler.set(0, -yaw, pitch, 'ZYX')
  _quat.setFromEuler(_euler)
  return [_quat.x, _quat.y, _quat.z, _quat.w]
}

// World angular velocity from ZYX Euler (0, -yaw, pitch):
// R = R_z(pitch) * R_y(-yaw)
// omega_world = [0, 0, dPitch] + R_z(pitch) * [0, -dYaw, 0]
// omega_local = R^T * omega_world = R_y(yaw) * [0, 0, dPitch] + [0, -dYaw, 0]
function localAngVelFromRates(pitch, yaw, flipRate, twistRate) {
  const cy = Math.cos(yaw)
  const sy = Math.sin(yaw)
  // R_y(+yaw) * [0, 0, flipRate] = [sin(yaw)*flipRate, 0, cos(yaw)*flipRate]
  return [
    sy * flipRate,
    -twistRate,
    cy * flipRate
  ]
}

function slerpQuatArray(qa, qb, t) {
  let ax = qa[0], ay = qa[1], az = qa[2], aw = qa[3]
  let bx = qb[0], by = qb[1], bz = qb[2], bw = qb[3]
  let dot = ax * bx + ay * by + az * bz + aw * bw
  if (dot < 0) {
    dot = -dot
    bx = -bx; by = -by; bz = -bz; bw = -bw
  }
  let s0, s1
  if (dot > 0.9995) {
    s0 = 1 - t
    s1 = t
  } else {
    const theta = Math.acos(clamp(dot, -1, 1))
    const sinTheta = Math.sin(theta)
    s0 = Math.sin((1 - t) * theta) / sinTheta
    s1 = Math.sin(t * theta) / sinTheta
  }
  const rx = s0 * ax + s1 * bx
  const ry = s0 * ay + s1 * by
  const rz = s0 * az + s1 * bz
  const rw = s0 * aw + s1 * bw
  const inv = 1 / (Math.hypot(rx, ry, rz, rw) || 1)
  return [rx * inv, ry * inv, rz * inv, rw * inv]
}

// Measured 6m bottom-out asymmetric normal-load pulse shape (dynamics-sim-audit.md lines 35-38)
// Peaks at 52.68 g (~516.24 m/s^2) with >= 26 g for ~30 ms and >= 8 g for ~95 ms across a 245 ms episode.
function sixMetrePulseG(u) {
  // u in [0, 1] over 245 ms contact episode (bottom at u ~ 0.49, twin impulse spikes at u ~ 0.53 and 0.57)
  const baseBell = 24.5 * Math.pow(Math.sin(Math.PI * clamp(u)), 1.65)
  const s1 = 29.2 * Math.exp(-Math.pow((u - 0.53) / 0.036, 2))
  const s2 = 31.8 * Math.exp(-Math.pow((u - 0.59) / 0.038, 2))
  const dip = -11.5 * Math.exp(-Math.pow((u - 0.56) / 0.018, 2))
  const val = Math.max(0, baseBell + s1 + s2 + dip)
  // Normalize exact peak to 52.68 g
  return val * (52.68 / 55.44)
}

// Smooth bed-contact pulse for normal high bounces / seat drops
function standardPulseG(u, peakG) {
  const s = Math.sin(Math.PI * clamp(u))
  const main = Math.pow(s, 1.55)
  const reboundAccent = 0.22 * Math.exp(-Math.pow((u - 0.56) / 0.14, 2))
  return peakG * clamp((main + reboundAccent) / 1.18, 0, 1)
}

function makeSnapshot({
  takeId,
  tick,
  pose,
  stance: isStance = false,
  rootPos,
  pitch = 0,
  yaw = 0,
  rootVel = [0, 0, 0],
  flipRate = 0,
  twistRate = 0,
  contactG = 0,
  bedY = 0,
  launchImpulse = false,
  seek = false
}) {
  return {
    takeId,
    time: Number((tick * DT).toFixed(6)),
    tick,
    pose,
    stance: isStance,
    rootPos,
    rootQuat: quatFromPitchYaw(pitch, yaw),
    rootVel,
    angVel: localAngVelFromRates(pitch, yaw, flipRate, twistRate),
    contactG,
    bedY,
    launchImpulse,
    seek,
    flipRate,
    twistRate
  }
}

function buildStillSnapshot(name) {
  if (!STILL_POSES.includes(name)) throw new RangeError(`Unknown still pose: ${name}`)
  const p = clonePose(stillPose(name))
  let pitch = 0
  if (name === 'pike') pitch = (90 - fittedPose(p).hip) * DEG
  else if (name === 'front') pitch = -Math.PI / 2
  else if (name === 'back') pitch = Math.PI / 2
  return makeSnapshot({
    takeId: `still:${name}`,
    tick: 0,
    pose: p,
    stance: name === 'standing',
    rootPos: [0, 0, 0],
    pitch,
    yaw: 0,
    rootVel: [0, 0, 0],
    flipRate: 0,
    twistRate: 0,
    contactG: name === 'standing' ? 1.0 : 0.0,
    bedY: 0,
    launchImpulse: false,
    seek: true
  })
}

// ============================================================================
// 6 Deterministic 200 Hz Dynamic Stress Takes
// ============================================================================

function buildSixMetreLateTuck() {
  const takeId = 'sixMetreLateTuck'
  const totalTicks = Math.round(3.4 * TICK_HZ) + 1
  const frames = new Array(totalTicks)

  // Phase 1: 0.00 -> 2.20 s (0G ballistic arc from 6 m apex, vy0 = +10.791 m/s, hPeak ~ 5.94 m)
  // Phase 2: 2.20 -> 2.445 s (245 ms bed bottom-out, bedY down to -1.315 m, peakG = 52.68 g)
  // Phase 3: 2.445 -> 3.40 s (launchImpulse rebound into rapid late tuck -> open)
  const tAirEnd = 2.20
  const tBedEnd = 2.445
  const vyLaunch1 = 0.5 * G * tAirEnd // 10.791 m/s -> symmetric 2.20 s 0G flight!
  const bedDepth = 1.31534

  let pitch = 0
  let yaw = 0
  let y = 0
  let vy = vyLaunch1

  for (let tick = 0; tick < totalTicks; tick++) {
    const t = tick * DT
    let pose
    let contactG = 0
    let bedY = 0
    let flipRate = 0
    let twistRate = 0
    let launchImpulse = false
    let x = 0

    if (t < tAirEnd) {
      // Exact 0G ballistic trajectory
      y = vyLaunch1 * t - 0.5 * G * t * t
      vy = vyLaunch1 - G * t
      x = 0.06 * Math.sin(Math.PI * t / tAirEnd)
      contactG = 0
      bedY = 0

      if (t < 1.15) {
        // Long overhead climb with graceful arm circle to straight
        const lower = smooth((t - 0.45) / 0.65)
        pose = blendPose(poses.takeoff, poses.straight, lower)
        pose.spread = mix(-3, 0, lower) + 58 * Math.sin(Math.PI * lower)
        flipRate = 0.25 * Math.sin(Math.PI * t / 1.15)
      } else if (t < 1.65) {
        // High-altitude straight fall
        pose = clonePose(poses.straight)
        flipRate = 0.15
      } else if (t < 1.92) {
        // Late tuck extension cue on descent
        const u = (t - 1.65) / 0.13
        pose = u <= 1 ? sampleRetimedClip('straight-tuck', u) : clonePose(poses.tuck)
        flipRate = 1.79 * Math.sin(Math.PI * clamp((t - 1.65) / 0.27))
      } else {
        // Snap open into feet-first impact brace
        const u = clamp((t - 1.92) / 0.14)
        pose = sampleRetimedClip('tuck-straight', u)
        flipRate = -1.2 * Math.sin(Math.PI * u)
      }
      pitch += flipRate * DT
    } else if (t < tBedEnd) {
      // 245 ms deep 6m bed compression & 52.68 g bottom-out
      const u = (t - tAirEnd) / (tBedEnd - tAirEnd)
      const sinU = Math.sin(Math.PI * u)
      bedY = -bedDepth * Math.pow(sinU, 1.35)
      y = bedY
      // Analytic vertical velocity consistent with bed stroke
      vy = -bedDepth * 1.35 * Math.pow(Math.max(1e-5, sinU), 0.35) * Math.cos(Math.PI * u) * (Math.PI / (tBedEnd - tAirEnd))
      contactG = sixMetrePulseG(u)
      pitch *= 0.92
      flipRate = -pitch * 6

      const deepCrouch = {...feetBend, hip: 48, knee: 78, ankle: -24, lean: 16, shoulder: -46, elbow: 18}
      if (u < 0.52) {
        pose = blendPose(poses.straight, deepCrouch, smoother(u / 0.52))
      } else {
        pose = blendPose(deepCrouch, poses.takeoff, smoother((u - 0.52) / 0.48))
      }
    } else {
      // Elastic rebound & late tuck
      const tr = t - tBedEnd
      const vy2 = 10.65
      launchImpulse = Math.abs(tr) < DT * 0.5
      y = vy2 * tr - 0.5 * G * tr * tr
      vy = vy2 - G * tr
      contactG = 0
      // Free bed ringdown after athlete leaves
      bedY = -0.14 * Math.exp(-tr * 6.5) * Math.sin(tr * 26)

      if (tr < 0.14) {
        pose = clonePose(poses.takeoff)
        flipRate = 4.6
      } else if (tr < 0.25) {
        // Fast takeoff -> tuck fold
        const u = (tr - 0.14) / 0.11
        pose = sampleRetimedClip('takeoff-tuck', u)
        flipRate = mix(4.6, 10.12, smooth(u)) // ~580 deg/s
      } else if (tr < 0.72) {
        pose = clonePose(poses.tuck)
        flipRate = 10.12
      } else {
        const u = clamp((tr - 0.72) / 0.12)
        pose = sampleRetimedClip('tuck-straight', u)
        flipRate = mix(10.12, 2.02, smooth(u))
      }
      pitch += flipRate * DT
    }

    frames[tick] = makeSnapshot({
      takeId,
      tick,
      pose,
      stance: false,
      rootPos: [x, y, 0],
      pitch,
      yaw,
      rootVel: [0, vy, 0],
      flipRate,
      twistRate,
      contactG,
      bedY,
      launchImpulse,
      seek: tick === 0
    })
  }
  return frames
}

function buildStrongTripleTuck() {
  const takeId = 'strongTripleTuck'
  const totalTicks = Math.round(2.6 * TICK_HZ) + 1
  const frames = new Array(totalTicks)

  const tBedEnd = 0.28
  const tOpenStart = 1.66
  const tLandStart = 2.16
  const tLandEnd = 2.48
  const tAirDur = tLandStart - tBedEnd // 1.88 s
  const vyLaunch = 0.5 * G * tAirDur   // 9.22 m/s (matches 9.18 m/s audit!)

  let pitch = 0
  for (let tick = 0; tick < totalTicks; tick++) {
    const t = tick * DT
    let pose, y = 0, vy = 0, contactG = 0, bedY = 0, flipRate = 0, launchImpulse = false

    if (t < tBedEnd) {
      const u = t / tBedEnd
      bedY = -0.84 * Math.pow(Math.sin(Math.PI * u), 1.4)
      y = bedY
      vy = -0.84 * 1.4 * Math.pow(Math.max(1e-5, Math.sin(Math.PI * u)), 0.4) * Math.cos(Math.PI * u) * (Math.PI / tBedEnd)
      contactG = standardPulseG(u, 20.01)
      pose = u < 0.52
        ? blendPose(NEUTRAL_POSE, feetBend, smoother(u / 0.52))
        : blendPose(feetBend, poses.takeoff, smoother((u - 0.52) / 0.48))
      flipRate = u > 0.65 ? 5.075 * smooth((u - 0.65) / 0.35) : 0
      pitch = u > 0.65 ? pitch + flipRate * DT : 0
    } else if (t < tLandStart) {
      const ta = t - tBedEnd
      launchImpulse = Math.abs(ta) < DT * 0.5
      y = vyLaunch * ta - 0.5 * G * ta * ta
      vy = vyLaunch - G * ta
      contactG = 0
      bedY = -0.09 * Math.exp(-ta * 7) * Math.sin(ta * 24)

      if (ta < 0.02) {
        pose = clonePose(poses.takeoff)
        flipRate = 5.075
      } else if (ta < 0.12) {
        // 100 ms takeoff->tuck snap = authentic 8,195 rad/s^2 fitted knee whip!
        const u = (ta - 0.02) / 0.10
        pose = sampleRetimedClip('takeoff-tuck', u)
        flipRate = mix(5.075, 12.67, smooth(u)) // 726 deg/s exact triple tuck peak
      } else if (t < tOpenStart) {
        pose = clonePose(poses.tuck)
        flipRate = 12.67
      } else if (t < tOpenStart + 0.10) {
        // Rapid opening brake (-2,026 rad/s^2 -> 20% spin)
        const u = (t - tOpenStart) / 0.10
        pose = sampleRetimedClip('tuck-straight', u)
        flipRate = mix(12.67, 2.534, smooth(u))
      } else {
        pose = clonePose(poses.straight)
        // Gently align toward upright for clean feet landing
        const rem = Math.max(DT, tLandStart - t)
        const target = Math.round(pitch / (2 * Math.PI)) * 2 * Math.PI
        flipRate = clamp((target - pitch) / rem, -3.5, 3.5)
      }
      pitch += flipRate * DT
    } else if (t < tLandEnd) {
      const u = (t - tLandStart) / (tLandEnd - tLandStart)
      bedY = -0.76 * Math.pow(Math.sin(Math.PI * u), 1.45)
      y = bedY
      vy = -0.76 * 1.45 * Math.pow(Math.max(1e-5, Math.sin(Math.PI * u)), 0.45) * Math.cos(Math.PI * u) * (Math.PI / (tLandEnd - tLandStart))
      contactG = standardPulseG(u, 18.6)
      pose = u < 0.55
        ? blendPose(poses.straight, feetBend, smoother(u / 0.55))
        : blendPose(feetBend, stance, smoother((u - 0.55) / 0.45))
      const target = Math.round(pitch / (2 * Math.PI)) * 2 * Math.PI
      pitch = mix(pitch, target, 0.2)
      flipRate = 0
    } else {
      pose = clonePose(stance)
      contactG = 1.0
      bedY = 0
      y = 0
      vy = 0
      flipRate = 0
    }

    frames[tick] = makeSnapshot({
      takeId,
      tick,
      pose,
      stance: t >= tLandEnd,
      rootPos: [0, y, 0],
      pitch,
      yaw: 0,
      rootVel: [0, vy, 0],
      flipRate,
      twistRate: 0,
      contactG,
      bedY,
      launchImpulse,
      seek: tick === 0
    })
  }
  return frames
}

function buildFiveTwistWrap() {
  const takeId = 'fiveTwistWrap'
  const totalTicks = Math.round(2.5 * TICK_HZ) + 1
  const frames = new Array(totalTicks)

  const tBedEnd = 0.26
  const tLandStart = 1.98
  const tLandEnd = 2.30
  const tAirDur = tLandStart - tBedEnd // 1.72 s
  const vyLaunch = 0.5 * G * tAirDur   // 8.44 m/s
  const maxYawRate = 24.4346           // 1,400 deg/s exact TwistFlight cap!

  let pitch = 0
  let yaw = 0

  for (let tick = 0; tick < totalTicks; tick++) {
    const t = tick * DT
    let pose, y = 0, vy = 0, contactG = 0, bedY = 0, flipRate = 0, twistRate = 0, launchImpulse = false

    if (t < tBedEnd) {
      const u = t / tBedEnd
      bedY = -0.92 * Math.pow(Math.sin(Math.PI * u), 1.45)
      y = bedY
      vy = -0.92 * 1.45 * Math.pow(Math.max(1e-5, Math.sin(Math.PI * u)), 0.45) * Math.cos(Math.PI * u) * (Math.PI / tBedEnd)
      contactG = standardPulseG(u, 24.5)
      pose = u < 0.5
        ? blendPose(NEUTRAL_POSE, feetBend, smoother(u / 0.5))
        : blendPose(feetBend, poses.takeoff, smoother((u - 0.5) / 0.5))
    } else if (t < tLandStart) {
      const ta = t - tBedEnd
      launchImpulse = Math.abs(ta) < DT * 0.5
      y = vyLaunch * ta - 0.5 * G * ta * ta
      vy = vyLaunch - G * ta
      contactG = 0
      bedY = -0.10 * Math.exp(-ta * 6.5) * Math.sin(ta * 24)

      // 1.0 full layout back-flip coupled with 5 full axial twists (10 * PI rad)
      const twistStart = 0.14
      const twistEnd = 1.56
      const rampDur = 0.08
      const base = ta < 0.16
        ? blendPose(poses.takeoff, poses.straight, smooth(ta / 0.16))
        : clonePose(poses.straight)

      let pull = 0
      if (ta >= twistStart && ta <= twistEnd) {
        const elapsed = ta - twistStart
        const left = twistEnd - ta
        const rampIn = smooth(elapsed / rampDur)
        const rampOut = smooth(left / rampDur)
        const env = Math.min(rampIn, rampOut)
        // Slight realistic TwistFlight slowdown near 5th twist
        const turnsSoFar = yaw / (2 * Math.PI)
        const slowdown = 1 / (1 + 0.015 * Math.max(0, turnsSoFar - 1.5))
        twistRate = maxYawRate * env * slowdown
        pull = Math.min(smooth(elapsed / 0.11), smooth(left / 0.11))
      }
      pose = applyTwistWrap(base, pull, pull * 0.8)
      // Layout pitch coupling (one clean layout somersault across flight)
      flipRate = (2 * Math.PI) / tAirDur * (1 + 0.06 * pull)
      pitch += flipRate * DT
      yaw += twistRate * DT
    } else if (t < tLandEnd) {
      const u = (t - tLandStart) / (tLandEnd - tLandStart)
      bedY = -0.80 * Math.pow(Math.sin(Math.PI * u), 1.45)
      y = bedY
      vy = -0.80 * 1.45 * Math.pow(Math.max(1e-5, Math.sin(Math.PI * u)), 0.45) * Math.cos(Math.PI * u) * (Math.PI / (tLandEnd - tLandStart))
      contactG = standardPulseG(u, 22.0)
      pose = u < 0.52
        ? blendPose(poses.straight, feetBend, smoother(u / 0.52))
        : blendPose(feetBend, stance, smoother((u - 0.52) / 0.48))
      const targetP = Math.round(pitch / (2 * Math.PI)) * 2 * Math.PI
      const targetY = Math.round(yaw / Math.PI) * Math.PI
      pitch = mix(pitch, targetP, 0.25)
      yaw = mix(yaw, targetY, 0.25)
    } else {
      pose = clonePose(stance)
      contactG = 1.0
    }

    frames[tick] = makeSnapshot({
      takeId,
      tick,
      pose,
      stance: t >= tLandEnd,
      rootPos: [0, y, 0],
      pitch,
      yaw,
      rootVel: [0, vy, 0],
      flipRate,
      twistRate,
      contactG,
      bedY,
      launchImpulse,
      seek: tick === 0
    })
  }
  return frames
}

function buildPikeToTuck() {
  const takeId = 'pikeToTuck'
  const totalTicks = Math.round(2.4 * TICK_HZ) + 1
  const frames = new Array(totalTicks)

  const tBedEnd = 0.24
  const tPikeEnd = 0.92
  const tTuckSnapEnd = 1.02
  const tOpenStart = 1.72
  const tLandStart = 2.06
  const tLandEnd = 2.34
  const tAirDur = tLandStart - tBedEnd
  const vyLaunch = 0.5 * G * tAirDur

  let pitch = 0
  let yaw = 0

  for (let tick = 0; tick < totalTicks; tick++) {
    const t = tick * DT
    let pose, y = 0, vy = 0, contactG = 0, bedY = 0, flipRate = 0, twistRate = 0, launchImpulse = false

    if (t < tBedEnd) {
      const u = t / tBedEnd
      bedY = -0.88 * Math.pow(Math.sin(Math.PI * u), 1.4)
      y = bedY
      vy = -0.88 * 1.4 * Math.pow(Math.max(1e-5, Math.sin(Math.PI * u)), 0.4) * Math.cos(Math.PI * u) * (Math.PI / tBedEnd)
      contactG = standardPulseG(u, 22.8)
      pose = u < 0.52
        ? blendPose(NEUTRAL_POSE, feetBend, smoother(u / 0.52))
        : blendPose(feetBend, poses.takeoff, smoother((u - 0.52) / 0.48))
    } else if (t < tLandStart) {
      const ta = t - tBedEnd
      launchImpulse = Math.abs(ta) < DT * 0.5
      y = vyLaunch * ta - 0.5 * G * ta * ta
      vy = vyLaunch - G * ta
      contactG = 0
      bedY = -0.09 * Math.exp(-ta * 6.5) * Math.sin(ta * 23)

      if (ta < 0.11) {
        // Fast takeoff -> pike (cradle=1)
        const u = ta / 0.11
        pose = sampleRetimedClip('takeoff-pike', u)
        flipRate = mix(5.1, 10.6, smooth(u))
      } else if (t < tPikeEnd) {
        pose = clonePose(poses.pike)
        flipRate = 10.6
      } else if (t < tTuckSnapEnd) {
        // Explosive 100 ms mid-air pike -> tuck transition hitting 16.06 rad/s (920 deg/s)!
        const u = (t - tPikeEnd) / (tTuckSnapEnd - tPikeEnd)
        pose = sampleRetimedClip('pike-tuck', u)
        flipRate = mix(10.6, 16.06, smooth(u))
      } else if (t < tOpenStart) {
        pose = clonePose(poses.tuck)
        flipRate = 16.06
        // Subtle late-tuck half twist pulse for 3D coupling
        if (t > 1.25 && t < 1.55) {
          twistRate = 10.5 * Math.sin(Math.PI * (t - 1.25) / 0.30)
        }
      } else if (t < tOpenStart + 0.10) {
        const u = (t - tOpenStart) / 0.10
        pose = sampleRetimedClip('tuck-straight', u)
        flipRate = mix(16.06, 3.21, smooth(u))
      } else {
        pose = clonePose(poses.straight)
        const rem = Math.max(DT, tLandStart - t)
        const target = Math.round(pitch / (2 * Math.PI)) * 2 * Math.PI
        flipRate = clamp((target - pitch) / rem, -4.5, 4.5)
      }
      pitch += flipRate * DT
      yaw += twistRate * DT
    } else if (t < tLandEnd) {
      const u = (t - tLandStart) / (tLandEnd - tLandStart)
      bedY = -0.78 * Math.pow(Math.sin(Math.PI * u), 1.45)
      y = bedY
      vy = -0.78 * 1.45 * Math.pow(Math.max(1e-5, Math.sin(Math.PI * u)), 0.45) * Math.cos(Math.PI * u) * (Math.PI / (tLandEnd - tLandStart))
      contactG = standardPulseG(u, 20.4)
      pose = u < 0.55
        ? blendPose(poses.straight, feetBend, smoother(u / 0.55))
        : blendPose(feetBend, stance, smoother((u - 0.55) / 0.45))
      pitch = mix(pitch, Math.round(pitch / (2 * Math.PI)) * 2 * Math.PI, 0.25)
    } else {
      pose = clonePose(stance)
      contactG = 1.0
    }

    frames[tick] = makeSnapshot({
      takeId,
      tick,
      pose,
      stance: t >= tLandEnd,
      rootPos: [0, y, 0],
      pitch,
      yaw,
      rootVel: [0, vy, 0],
      flipRate,
      twistRate,
      contactG,
      bedY,
      launchImpulse,
      seek: tick === 0
    })
  }
  return frames
}

function buildStrongHeightRun() {
  const takeId = 'strongHeightRun'
  const totalTicks = Math.round(3.6 * TICK_HZ) + 1
  const frames = new Array(totalTicks)

  // Two high rebounds:
  // Bounce 1: bed [0.00, 0.28], air [0.28, 1.88] (1.60 s, straight arm circle + layout sway)
  // Bounce 2: bed [1.88, 2.16] (30.38 g!), air [2.16, 3.60] (1.44 s, layout full twist 24.43 rad/s)
  const b1BedEnd = 0.28, b1AirEnd = 1.88
  const b2BedEnd = 2.16, b2AirEnd = 3.60
  const vy1 = 0.5 * G * (b1AirEnd - b1BedEnd)
  const vy2 = 0.5 * G * (b2AirEnd - b2BedEnd) + 0.85 // boosted high bounce

  let yaw = 0

  for (let tick = 0; tick < totalTicks; tick++) {
    const t = tick * DT
    let pose, y = 0, vy = 0, contactG = 0, bedY = 0, pitch = 0, flipRate = 0, twistRate = 0, launchImpulse = false

    if (t < b1BedEnd) {
      const u = t / b1BedEnd
      bedY = -1.04 * Math.pow(Math.sin(Math.PI * u), 1.4)
      y = bedY
      vy = -1.04 * 1.4 * Math.pow(Math.max(1e-5, Math.sin(Math.PI * u)), 0.4) * Math.cos(Math.PI * u) * (Math.PI / b1BedEnd)
      contactG = standardPulseG(u, 27.2)
      pose = u < 0.52
        ? blendPose(stance, feetBend, smoother(u / 0.52))
        : blendPose(feetBend, poses.takeoff, smoother((u - 0.52) / 0.48))
    } else if (t < b1AirEnd) {
      const ta = t - b1BedEnd
      const dur = b1AirEnd - b1BedEnd
      launchImpulse = Math.abs(ta) < DT * 0.5
      y = vy1 * ta - 0.5 * G * ta * ta
      vy = vy1 - G * ta
      bedY = -0.11 * Math.exp(-ta * 6) * Math.sin(ta * 22)
      const lower = smooth((ta / dur - 0.46) / 0.48)
      pose = blendPose(poses.takeoff, poses.straight, lower)
      pose.spread = mix(-3, 0, lower) + 64 * Math.sin(Math.PI * lower)
      // Subtle layout sway (+/- 6 deg)
      pitch = 0.105 * Math.sin(2 * Math.PI * ta / dur)
      flipRate = 0.105 * (2 * Math.PI / dur) * Math.cos(2 * Math.PI * ta / dur)
    } else if (t < b2BedEnd) {
      const u = (t - b1AirEnd) / (b2BedEnd - b1AirEnd)
      bedY = -1.14 * Math.pow(Math.sin(Math.PI * u), 1.4)
      y = bedY
      vy = -1.14 * 1.4 * Math.pow(Math.max(1e-5, Math.sin(Math.PI * u)), 0.4) * Math.cos(Math.PI * u) * (Math.PI / (b2BedEnd - b1AirEnd))
      contactG = standardPulseG(u, 30.38) // Exact strongHeightRun peak load!
      pose = u < 0.5
        ? blendPose(poses.straight, feetBend, smoother(u / 0.5))
        : blendPose(feetBend, poses.takeoff, smoother((u - 0.5) / 0.5))
    } else {
      const ta = t - b2BedEnd
      const dur = b2AirEnd - b2BedEnd
      launchImpulse = Math.abs(ta) < DT * 0.5
      y = Math.max(0, vy2 * ta - 0.5 * G * ta * ta)
      vy = vy2 - G * ta
      bedY = -0.12 * Math.exp(-ta * 6) * Math.sin(ta * 24)
      const base = ta < 0.16
        ? blendPose(poses.takeoff, poses.straight, smooth(ta / 0.16))
        : clonePose(poses.straight)
      // High-speed layout full twist burst (24.43 rad/s peak)
      const twStart = 0.20, twEnd = 0.72
      let pull = 0
      if (ta >= twStart && ta <= twEnd) {
        const env = Math.min(smooth((ta - twStart) / 0.06), smooth((twEnd - ta) / 0.06))
        twistRate = 24.425 * env
        pull = env
      }
      yaw += twistRate * DT
      pose = applyTwistWrap(base, pull, pull * 0.6)
      pitch = 0.08 * Math.sin(Math.PI * ta / dur)
      flipRate = 0.08 * (Math.PI / dur) * Math.cos(Math.PI * ta / dur)
    }

    frames[tick] = makeSnapshot({
      takeId,
      tick,
      pose,
      stance: false,
      rootPos: [0, y, 0],
      pitch,
      yaw,
      rootVel: [0, vy, 0],
      flipRate,
      twistRate,
      contactG,
      bedY,
      launchImpulse,
      seek: tick === 0
    })
  }
  return frames
}

function buildSeatDrop() {
  const takeId = 'seatDrop'
  const totalTicks = Math.round(2.4 * TICK_HZ) + 1
  const frames = new Array(totalTicks)

  // Phase 1: [0.00, 0.70] Upright descent folding into seatPose (sit=1)
  // Phase 2: [0.70, 0.98] Seat contact & bed compression (21.48 g, bedY=-0.88 m, seatBend)
  // Phase 3: [0.98, 2.02] Rebound to straight & standing touchdown
  // Phase 4: [2.02, 2.40] Standing bed settle
  const tSeatHit = 0.70
  const tSeatOff = 0.98
  const tFeetHit = 2.02
  const tFeetEnd = 2.28
  const vyRebound = 0.5 * G * (tFeetHit - tSeatOff)

  for (let tick = 0; tick < totalTicks; tick++) {
    const t = tick * DT
    let pose, y = 0, vy = 0, contactG = 0, bedY = 0, pitch = 0, flipRate = 0, launchImpulse = false

    if (t < tSeatHit) {
      // Falling from apex (h ~ 2.4 m) into seated arrival
      const rem = tSeatHit - t
      y = 0.5 * G * rem * rem
      vy = -G * rem
      const fold = smoother(clamp((t - 0.16) / 0.36))
      pose = blendPose(poses.straight, seatPose, fold)
      pitch = -0.06 * Math.sin(Math.PI * t / tSeatHit)
      flipRate = -0.06 * (Math.PI / tSeatHit) * Math.cos(Math.PI * t / tSeatHit)
    } else if (t < tSeatOff) {
      const u = (t - tSeatHit) / (tSeatOff - tSeatHit)
      bedY = -0.88 * Math.pow(Math.sin(Math.PI * u), 1.45)
      y = bedY
      vy = -0.88 * 1.45 * Math.pow(Math.max(1e-5, Math.sin(Math.PI * u)), 0.45) * Math.cos(Math.PI * u) * (Math.PI / (tSeatOff - tSeatHit))
      contactG = standardPulseG(u, 21.48)
      pose = u < 0.54
        ? blendPose(seatPose, SEAT_BEND, smoother(u / 0.54))
        : blendPose(SEAT_BEND, seatPose, smoother((u - 0.54) / 0.46))
      // Slight backward rock into the bed cushion
      pitch = 0.12 * Math.sin(Math.PI * u)
      flipRate = 0.12 * (Math.PI / (tSeatOff - tSeatHit)) * Math.cos(Math.PI * u)
    } else if (t < tFeetHit) {
      const ta = t - tSeatOff
      launchImpulse = Math.abs(ta) < DT * 0.5
      y = vyRebound * ta - 0.5 * G * ta * ta
      vy = vyRebound - G * ta
      bedY = -0.10 * Math.exp(-ta * 6.5) * Math.sin(ta * 22)
      const extend = smoother(clamp(ta / 0.34))
      const settle = smoother(clamp((ta - 0.62) / 0.36))
      const mid = blendPose(seatPose, poses.takeoff, extend)
      pose = blendPose(mid, poses.straight, settle)
      pitch = 0.08 * Math.sin(Math.PI * ta / (tFeetHit - tSeatOff))
      flipRate = 0.08 * (Math.PI / (tFeetHit - tSeatOff)) * Math.cos(Math.PI * ta / (tFeetHit - tSeatOff))
    } else if (t < tFeetEnd) {
      const u = (t - tFeetHit) / (tFeetEnd - tFeetHit)
      bedY = -0.42 * Math.pow(Math.sin(Math.PI * u), 1.45)
      y = bedY
      vy = -0.42 * 1.45 * Math.pow(Math.max(1e-5, Math.sin(Math.PI * u)), 0.45) * Math.cos(Math.PI * u) * (Math.PI / (tFeetEnd - tFeetHit))
      contactG = standardPulseG(u, 11.4)
      pose = u < 0.5
        ? blendPose(poses.straight, feetBend, smoother(u / 0.5))
        : blendPose(feetBend, stance, smoother((u - 0.5) / 0.5))
    } else {
      pose = clonePose(stance)
      contactG = 1.0
    }

    frames[tick] = makeSnapshot({
      takeId,
      tick,
      pose,
      stance: t >= tFeetEnd,
      rootPos: [0, y, 0],
      pitch,
      yaw: 0,
      rootVel: [0, vy, 0],
      flipRate,
      twistRate: 0,
      contactG,
      bedY,
      launchImpulse,
      seek: tick === 0
    })
  }
  return frames
}

const TAKE_BUILDERS = {
  sixMetreLateTuck: buildSixMetreLateTuck,
  strongTripleTuck: buildStrongTripleTuck,
  fiveTwistWrap: buildFiveTwistWrap,
  pikeToTuck: buildPikeToTuck,
  strongHeightRun: buildStrongHeightRun,
  seatDrop: buildSeatDrop
}

export function createMotionFeed() {
  const stillCache = new Map()
  const takeCache = new Map()

  function getStill(poseName) {
    if (!stillCache.has(poseName)) {
      stillCache.set(poseName, buildStillSnapshot(poseName))
    }
    const base = stillCache.get(poseName)
    return {
      ...base,
      pose: {...base.pose},
      rootPos: [...base.rootPos],
      rootQuat: [...base.rootQuat],
      rootVel: [...base.rootVel],
      angVel: [...base.angVel]
    }
  }

  function getTake(takeId) {
    const meta = STRESS_TAKES.find(t => t.id === takeId)
    if (!meta) throw new RangeError(`Unknown stress take: ${takeId}`)
    if (!takeCache.has(takeId)) {
      const frames = TAKE_BUILDERS[takeId]()
      takeCache.set(takeId, {
        ...meta,
        tickCount: frames.length,
        dt: DT,
        hz: TICK_HZ,
        frames
      })
    }
    return takeCache.get(takeId)
  }

  function sampleTake(takeId, tick) {
    const take = getTake(takeId)
    const idx = clamp(Math.round(tick), 0, take.frames.length - 1)
    return take.frames[idx]
  }

  function sampleInterpolated(takeId, timeSec) {
    const take = getTake(takeId)
    const maxTick = take.frames.length - 1
    const exact = clamp(timeSec / DT, 0, maxTick)
    const k0 = Math.floor(exact)
    const k1 = Math.min(maxTick, k0 + 1)
    const alpha = exact - k0
    if (alpha <= 1e-6 || k0 === k1) return take.frames[k0]
    const a = take.frames[k0]
    const b = take.frames[k1]
    return {
      takeId: a.takeId,
      time: Number((exact * DT).toFixed(6)),
      tick: k0,
      pose: blendPose(a.pose, b.pose, alpha),
      stance: alpha < 0.5 ? a.stance : b.stance,
      rootPos: [
        mix(a.rootPos[0], b.rootPos[0], alpha),
        mix(a.rootPos[1], b.rootPos[1], alpha),
        mix(a.rootPos[2], b.rootPos[2], alpha)
      ],
      rootQuat: slerpQuatArray(a.rootQuat, b.rootQuat, alpha),
      rootVel: [
        mix(a.rootVel[0], b.rootVel[0], alpha),
        mix(a.rootVel[1], b.rootVel[1], alpha),
        mix(a.rootVel[2], b.rootVel[2], alpha)
      ],
      angVel: [
        mix(a.angVel[0], b.angVel[0], alpha),
        mix(a.angVel[1], b.angVel[1], alpha),
        mix(a.angVel[2], b.angVel[2], alpha)
      ],
      contactG: mix(a.contactG, b.contactG, alpha),
      bedY: mix(a.bedY, b.bedY, alpha),
      launchImpulse: a.launchImpulse || b.launchImpulse,
      seek: a.seek || b.seek,
      flipRate: mix(a.flipRate, b.flipRate, alpha),
      twistRate: mix(a.twistRate, b.twistRate, alpha)
    }
  }

  return {getStill, getTake, sampleTake, sampleInterpolated}
}
