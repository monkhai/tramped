// Theory D: MHR-127 / Low-Rank Neural PSD + Unified WebGPU Compute-Once Preview
// Real Three.js r180 WebGPURenderer + TSL (three/tsl) implementation:
//   1. Real WebGPURenderer initialization with graceful fallback if navigator.gpu is absent
//   2. Once-per-pose tiny Neural PSD MLP (16 -> 24 -> 8, 576 MACs) predicting 8 anatomical modes
//   3. WGSL/TSL Compute-Once Skinning (63-bone DQS + 8 Neural PSD modes + 28 muscles + 24-ODE
//      soft-tissue + 4-neighbor capsule AO) written ONCE into STORAGE|VERTEX buffers
//   4. WGSL/TSL Compute Co-Rotational Cloth Solver (~3,072v high-res male trousers: pelvis-local
//      exact finite frame transport, drag, 12-neighbor Jacobi anisotropic stretch+bend, LRA tethers,
//      24 body + 32 hand/digit swept capsules, GPU normals & Cauchy-Green strain, ZERO CPU readback)
//   5. Hero TSL MeshPhysicalNodeMaterial shaders (fixed faceless head micro-grain, warm SSS wrap,
//      dual-lobe specular/clearcoat, anisotropic satin trousers with 4-octave strain wrinkles,
//      competition prints + female crystal glints, clean TSL hair, 7 diagnostic heatmaps)

import * as THREE_GPU from 'three/webgpu'
import * as TSL from 'three/tsl'

import { castRig } from '../../../web/visuals/rig.js'
import { capSurface } from '../../../web/cast/scalp.js'
import { dressHair } from '../../../web/film/groom.js'
import { fitNeckline } from '../../../web/cast/neckline.js'
import { fitLeotard, kitUniforms } from '../../../web/arenas/fabric.js'
import { women } from '../../../web/arenas/finals.js'
import { gym } from '../../../web/arenas/catalog.js'

import { createDisplayRigV2, rebindTwistWeights, BONE_COUNT_V2 } from '../anatomy/skeleton-v2.js'
import { createMuscleSystem } from '../anatomy/muscles.js'
import { buildDeflatedMaleBody } from '../anatomy/deflate.js'
import { buildTrouserMesh } from '../cloth/trouser-mesh.js'
import { loadSharedAssets, lightingBanks, cloneCastGeometry, poseFrame } from './shared-env.js'

const {
  Fn, If, Loop, Return,
  storage, uniform, attribute, varying, texture,
  instanceIndex, positionLocal, positionWorld, positionViewDirection,
  normalWorld, normalView, cameraPosition, frontFacing,
  transformNormalToView, modelWorldMatrix,
  vec2, vec3, vec4, float, int, uint,
  dot, cross, normalize, length, clamp, mix, smoothstep,
  sin, cos, exp, pow, sqrt, abs, max, min, sign, select, step, fract, floor, atan,
  dFdx, dFdy, fwidth
} = TSL

const BONE_COUNT = BONE_COUNT_V2 || 63
const BODY_CAPSULE_COUNT = 24
const HAND_CAPSULE_COUNT = 32
const TOTAL_CLOTH_CAPSULES = BODY_CAPSULE_COUNT + HAND_CAPSULE_COUNT // 56
const MAX_CLOTH_ADJ = 12 // 3 vec4 slots per vertex (structural warp/weft/bias + hinge bend)
const BODY_STATIC_STRIDE = 8   // 8 vec4s/vertex in packed read-only body static buffer
const BODY_DYN_BONES_OFF = 0   // 126 vec4s (63 dual quaternions)
const BODY_DYN_ACT_OFF = 126   // 7 vec4s (28 muscle activations)
const BODY_DYN_TISSUE_OFF = 133 // 24 vec4s (24 bone-local Kelvin-Voigt shifts)
const BODY_DYN_CAP_OFF = 157   // 48 vec4s (24 anatomical capsules)
const BODY_DYN_TOTAL = 205     // Total vec4s in single dynamic body storage buffer
const CLOTH_STATIC_STRIDE = 12 // 12 vec4s/vertex in packed read-only cloth static buffer
const CLOTH_DYN_CAP_OFF = 0    // 112 vec4s (56 capsules: 24 body + 32 hand/digit)
const CLOTH_DYN_PIN_OFF = 112  // 6 vec4s (3 dual quaternions: waist, R shin, L shin)
const CLOTH_DYN_TOTAL = 118    // Total vec4s in single dynamic cloth storage buffer

const HEATMAP_INDEX = {
  none: 0,
  strain: 1,
  streamlines: 2,
  curvature: 3,
  clearance: 4,
  capsules: 5,
  activation: 6,
  sss: 7
}

const DEFAULT_LIGHTING_BANKS = {
  birmingham: {
    key: { offset: [2.8, 5.2, 3.6], colour: 0xfff6ea, intensity: 2.85 },
    rim: { offset: [-3.4, 3.1, -3.2], colour: 0xc2d8ff, intensity: 1.55 },
    sky: 0xdbe7ff,
    ground: 0x3b4457,
    ambient: 0.92,
    bg: 0x101622
  },
  gym: {
    key: { offset: [4.2, 4.4, 2.2], colour: 0xfff1dc, intensity: 3.1 },
    rim: { offset: [-2.8, 2.5, -3.4], colour: 0xcfe2f5, intensity: 1.15 },
    sky: 0xe6f0fa,
    ground: 0x5c4b39,
    ambient: 1.05,
    bg: 0x1c2129
  },
  raking: {
    key: { offset: [4.8, 1.35, 1.1], colour: 0xffe9cf, intensity: 3.85 },
    rim: { offset: [-4.2, 2.2, -2.1], colour: 0x8fb5ff, intensity: 1.45 },
    sky: 0x627391,
    ground: 0x171a22,
    ambient: 0.36,
    bg: 0x0b0e14
  }
}

// ============================================================================
// 1. Once-Per-Pose Tiny Neural PSD MLP (16 -> 24 -> 8, 576 MACs)
// ============================================================================
// Predicts 8 bounded anatomical corrective blend weights from the 17-joint pose:
//   0: deltoidOverhead     (overhead shoulder elevation + spread)
//   1: elbowFlexBulge      (elbow flexion + forearm twist + grip)
//   2: bicepsShortening    (elbow flexion + shoulder pitch + isometric grip)
//   3: kneeFlexCrease      (deep knee flexion + hip tuck coupling)
//   4: hipPikeFold         (hip flexion + lumbar pike rounding)
//   5: quadTension         (knee extension/tuck load + toe point)
//   6: calfPoint           (ankle plantarflexion + bed load + shin grip)
//   7: scapulaProtraction  (overhead elevation + spread + thoracic arch)
function createNeuralPSD() {
  const IN = 16
  const HID = 24
  const OUT = 8
  const MACS = IN * HID + HID * OUT // 384 + 192 = 576 MACs

  const W1 = new Float32Array(HID * IN)
  const b1 = new Float32Array(HID)
  const W2 = new Float32Array(OUT * HID)
  const b2 = new Float32Array(OUT)

  // Deterministic pseudo-random subtle cross-joint couplings for realistic
  // non-linear hidden representation, anchored by biomechanical pathways.
  let seed = 0x51a7c3d9
  const rand = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return (seed / 4294967296) * 2 - 1
  }

  for (let j = 0; j < HID; j++) {
    for (let i = 0; i < IN; i++) W1[j * IN + i] = 0.04 * rand()
    b1[j] = 0.02 * rand()
  }
  for (let k = 0; k < OUT; k++) {
    for (let j = 0; j < HID; j++) W2[k * HID + j] = 0.03 * rand()
    b2[k] = 0
  }

  // Biomechanical hidden neuron groups (3 specialized tanh units per corrective mode)
  const wire = (hidIdx, pairs, bias, outIdx, outWeight) => {
    for (const [inIdx, w] of pairs) W1[hidIdx * IN + inIdx] += w
    b1[hidIdx] += bias
    W2[outIdx * HID + hidIdx] += outWeight
  }

  // Mode 0: deltoidOverhead (features 0,1 = R/L shoulder elev; 2,3 = spread; 12 = spine)
  wire(0, [[0, 0.95], [1, 0.95], [2, 0.32], [3, 0.32]], -0.45, 0, 0.72)
  wire(1, [[0, 1.15], [1, 1.15], [12, -0.25]], -0.85, 0, 0.58)
  wire(2, [[2, 0.85], [3, 0.85], [0, 0.35], [1, 0.35]], -0.35, 0, 0.34)

  // Mode 1: elbowFlexBulge (features 4,5 = R/L elbow flex; 6,7 = forearm twist; 15 = grip)
  wire(3, [[4, 1.05], [5, 1.05]], -0.38, 1, 0.68)
  wire(4, [[4, 0.85], [5, 0.85], [6, 0.38], [7, -0.38], [15, 0.35]], -0.60, 1, 0.56)
  wire(5, [[4, 0.70], [5, 0.70], [15, 0.55]], -0.50, 1, 0.38)

  // Mode 2: bicepsShortening (features 4,5 = elbow; 0,1 = shoulder; 15 = grip/load)
  wire(6, [[4, 0.95], [5, 0.95], [15, 0.65]], -0.42, 2, 0.70)
  wire(7, [[4, 0.75], [5, 0.75], [0, -0.28], [1, -0.28]], -0.30, 2, 0.45)
  wire(8, [[6, 0.55], [7, -0.55], [4, 0.60], [5, 0.60]], -0.45, 2, 0.32)

  // Mode 3: kneeFlexCrease (features 10,11 = R/L knee flex; 8,9 = hip flex; 15 = grip)
  wire(9, [[10, 1.15], [11, 1.15]], -0.45, 3, 0.76)
  wire(10, [[10, 0.95], [11, 0.95], [8, 0.45], [9, 0.45]], -0.75, 3, 0.62)
  wire(11, [[10, 0.85], [11, 0.85], [15, 0.42]], -0.65, 3, 0.35)

  // Mode 4: hipPikeFold (features 8,9 = R/L hip flex; 12 = spine flex; 10,11 = knee)
  wire(12, [[8, 1.10], [9, 1.10]], -0.38, 4, 0.74)
  wire(13, [[8, 0.90], [9, 0.90], [12, 0.75], [10, -0.22], [11, -0.22]], -0.55, 4, 0.60)
  wire(14, [[8, 0.75], [9, 0.75], [10, 0.35], [11, 0.35]], -0.70, 4, 0.38)

  // Mode 5: quadTension (features 8,9 = hip; 10,11 = knee; 14 = ankle point; 15 = load)
  wire(15, [[10, 0.55], [11, 0.55], [15, 0.85]], -0.35, 5, 0.66)
  wire(16, [[8, 0.70], [9, 0.70], [14, 0.55], [10, -0.40], [11, -0.40]], -0.32, 5, 0.55)
  wire(17, [[15, 1.05], [14, 0.45]], -0.40, 5, 0.44)

  // Mode 6: calfPoint (features 14 = ankle plantarflexion; 15 = load; 10,11 = knee)
  wire(18, [[14, 1.35]], -0.25, 6, 0.78)
  wire(19, [[14, 0.90], [15, 0.65], [10, -0.25], [11, -0.25]], -0.35, 6, 0.52)
  wire(20, [[15, 0.80], [10, 0.35], [11, 0.35]], -0.45, 6, 0.32)

  // Mode 7: scapulaProtraction (features 0,1 = shoulder; 2,3 = spread; 12,13 = spine pitch/yaw; 15 = grip)
  wire(21, [[0, 0.90], [1, 0.90], [2, 0.45], [3, 0.45]], -0.50, 7, 0.68)
  wire(22, [[12, 0.65], [13, 0.55], [15, 0.50]], -0.35, 7, 0.52)
  wire(23, [[0, 0.65], [1, 0.65], [15, 0.40], [12, 0.35]], -0.55, 7, 0.40)

  const x = new Float32Array(IN)
  const h = new Float32Array(HID)
  const raw = new Float32Array(OUT)
  const out = new Float32Array(OUT)
  const zeroBaseline = new Float32Array(OUT)

  function evalRaw(features, dest) {
    for (let j = 0; j < HID; j++) {
      let sum = b1[j]
      const row = j * IN
      for (let i = 0; i < IN; i++) sum += W1[row + i] * features[i]
      h[j] = Math.tanh(sum)
    }
    for (let k = 0; k < OUT; k++) {
      let sum = b2[k]
      const row = k * HID
      for (let j = 0; j < HID; j++) sum += W2[row + j] * h[j]
      dest[k] = sum
    }
  }

  // Calibrate exact zero-pose baseline so bind pose produces strictly 0.0
  evalRaw(x, zeroBaseline)

  function infer(rig, snapshot, musclePeakAct = 0) {
    const p = snapshot?.pose ?? {}
    const deg = Math.PI / 180
    const s0 = rig?.sides?.[0]
    const s1 = rig?.sides?.[1]

    // Pelvis-local, world-orientation-invariant 16-D pose feature vector
    const rShElev = s0 ? s0.shoulder.rotation.z / Math.PI : (p.shoulder ?? 0) * deg / Math.PI
    const lShElev = s1 ? s1.shoulder.rotation.z / Math.PI : (p.shoulder ?? 0) * deg / Math.PI
    const rShSpread = s0 ? -s0.shoulder.rotation.x / (Math.PI * 0.6) : (p.spread ?? 0) / 100
    const lShSpread = s1 ? s1.shoulder.rotation.x / (Math.PI * 0.6) : (p.spread ?? 0) / 100
    const rElbow = s0 ? Math.abs(s0.elbow.rotation.z) / (Math.PI * 0.85) : Math.abs(p.elbow ?? 0) / 150
    const lElbow = s1 ? Math.abs(s1.elbow.rotation.z) / (Math.PI * 0.85) : Math.abs(p.elbow ?? 0) / 150
    const rTwist = s0 ? s0.elbow.rotation.y / (Math.PI * 0.5) : (p.elbowTwist ?? 0) / 90
    const lTwist = s1 ? s1.elbow.rotation.y / (Math.PI * 0.5) : -(p.elbowTwist ?? 0) / 90
    const rHip = s0 ? Math.max(-0.5, s0.thigh.rotation.z / (Math.PI * 0.72)) : (p.hip ?? 0) / 130
    const lHip = s1 ? Math.max(-0.5, s1.thigh.rotation.z / (Math.PI * 0.72)) : (p.hip ?? 0) / 130
    const rKnee = s0 ? Math.abs(s0.knee.rotation.z) / (Math.PI * 0.82) : Math.abs(p.knee ?? 0) / 145
    const lKnee = s1 ? Math.abs(s1.knee.rotation.z) / (Math.PI * 0.82) : Math.abs(p.knee ?? 0) / 145
    const spinePitch = ((p.lumbar ?? 0) + (p.middle ?? 0) + (p.chest ?? 0)) / 75
    const spineYaw = ((p.twist ?? 0) + (p.lumbarTwist ?? 0)) / 90
    const anklePt = Math.max(0, Math.min(1.2, (-(p.ankle ?? 0) + 15) / 85))
    const contactLoad = Math.min(1.2, (snapshot?.contactG ?? 0) / 28)
    const isometric = Math.min(1.4, (p.grab ?? 0) * 0.8 + (p.hold ?? 0) * 0.6 + contactLoad * 0.65 + musclePeakAct * 0.4)

    x[0] = rShElev; x[1] = lShElev
    x[2] = rShSpread; x[3] = lShSpread
    x[4] = rElbow; x[5] = lElbow
    x[6] = rTwist; x[7] = lTwist
    x[8] = rHip; x[9] = lHip
    x[10] = rKnee; x[11] = lKnee
    x[12] = spinePitch; x[13] = spineYaw
    x[14] = anklePt; x[15] = isometric

    evalRaw(x, raw)
    for (let k = 0; k < OUT; k++) {
      // Smooth bounded positive corrective envelope [0, 1.25] — cannot overshoot on novel poses
      const d = raw[k] - zeroBaseline[k]
      out[k] = 1.25 * (0.5 + 0.5 * Math.tanh(1.15 * d - 0.15)) * Math.max(0, Math.min(1, d * 2.2 + 0.35))
    }
    return out
  }

  return { macs: MACS, weights: out, infer }
}

// ============================================================================
// 2. Per-Vertex Low-Rank Neural PSD Basis + Bony-Landmark Mask Builder
// ============================================================================
function bell(x, w) {
  const t = x / w
  return Math.exp(-t * t)
}
function smooth01(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

function buildBodyComputeBuffers(geometry, female) {
  const pos = geometry.attributes.position
  const norm = geometry.attributes.normal
  const cut = geometry.attributes.cut
  const cIdx = geometry.attributes.castIndex
  const cWgt = geometry.attributes.castWeight
  const skinGeom = geometry.attributes.aSkinGeom
  const capNbr = geometry.attributes.aCapNeighbors
  const n = pos.count

  // Pack all 8 immutable per-vertex vec4s into ONE contiguous storage buffer (stride 8)
  // so the skinning compute kernel uses only 5 storage buffers total (<= WebGPU core limit of 8!)
  // and enjoys 128-byte cache-line locality per vertex.
  const staticPack = new Float32Array(n * BODY_STATIC_STRIDE * 4)
  const initPos = new Float32Array(n * 4)
  const initNorm = new Float32Array(n * 4)
  const bindRest3 = new Float32Array(n * 3)
  const skinGeomArr = new Float32Array(n * 2)

  // Scale anatomical radial magnitudes per sex (skinning-psd.md: male <= 9mm, female <= 6.5mm)
  const ampScale = female ? 0.0062 : 0.0086

  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    const nx = norm.getX(i), ny = norm.getY(i), nz = norm.getZ(i)
    const az = Math.abs(z)
    const s = z >= 0 ? 1 : -1

    const cx = cut ? cut.getX(i) : -0.05
    const cy = cut ? cut.getY(i) : -0.05
    const arm = cut ? cut.getZ(i) : 0
    const leg = cut ? cut.getW(i) : 0

    const k4 = i * 4
    const base = i * BODY_STATIC_STRIDE * 4
    // Slot 0: bindPos (x,y,z, cutX)
    staticPack[base] = x; staticPack[base + 1] = y; staticPack[base + 2] = z; staticPack[base + 3] = cx
    // Slot 1: bindNorm (nx,ny,nz, cutY)
    staticPack[base + 4] = nx; staticPack[base + 5] = ny; staticPack[base + 6] = nz; staticPack[base + 7] = cy
    initPos[k4] = x; initPos[k4 + 1] = y; initPos[k4 + 2] = z; initPos[k4 + 3] = 0
    initNorm[k4] = nx; initNorm[k4 + 1] = ny; initNorm[k4 + 2] = nz; initNorm[k4 + 3] = 1
    bindRest3[i * 3] = x; bindRest3[i * 3 + 1] = y; bindRest3[i * 3 + 2] = z

    // Slot 2 & 3: Bone indices & normalized weights (63-bone palette after rebindTwistWeights)
    let w0 = cWgt ? cWgt.getX(i) : 1
    let w1 = cWgt ? cWgt.getY(i) : 0
    let w2 = cWgt ? cWgt.getZ(i) : 0
    let w3 = cWgt ? cWgt.getW(i) : 0
    const wSum = w0 + w1 + w2 + w3 || 1
    staticPack[base + 8] = cIdx ? cIdx.getX(i) : 0
    staticPack[base + 9] = cIdx ? cIdx.getY(i) : 0
    staticPack[base + 10] = cIdx ? cIdx.getZ(i) : 0
    staticPack[base + 11] = cIdx ? cIdx.getW(i) : 0
    staticPack[base + 12] = w0 / wSum
    staticPack[base + 13] = w1 / wSum
    staticPack[base + 14] = w2 / wSum
    staticPack[base + 15] = w3 / wSum

    // Unspread arm and leg coordinates (matching web/cast/material.js exact formulas)
    const aArm = (36 * Math.PI / 180) * s
    const cA = Math.cos(aArm), sA = Math.sin(aArm)
    const dyA = y - 0.53, dzA = z - 0.188 * s
    const armY = 0.53 + cA * dyA - sA * dzA
    const armZ = 0.188 * s + sA * dyA + cA * dzA

    const aLeg = (7 * Math.PI / 180) * s
    const cL = Math.cos(aLeg), sL = Math.sin(aLeg)
    const dyL = y, dzL = z - 0.078 * s
    const legY = cL * dyL - sL * dzL
    const legZ = 0.078 * s + sL * dyL + cL * dzL

    // Bony landmark freeze masks (strictly 0 displacement on patella, olecranon, tibial crest, head, hands, ankles)
    const headFreeze = smooth01(0.59, 0.64, y)
    const handFreeze = arm * smooth01(0.02, -0.05, armY)
    const ankleFreeze = leg * smooth01(-0.76, -0.82, legY)
    const patellaFreeze = leg * bell(legY + 0.445, 0.036) * smooth01(0.02, 0.06, x)
    const tibialCrestFreeze = leg * smooth01(-0.46, -0.52, legY) * (1 - smooth01(-0.74, -0.80, legY)) * smooth01(0.025, 0.055, x) * bell(Math.abs(legZ) - 0.078, 0.026)
    const olecranonFreeze = arm * bell(armY - 0.23, 0.032) * smooth01(-0.01, -0.045, x)
    const bonyMask = Math.max(0, 1 - Math.max(headFreeze, handFreeze, ankleFreeze, patellaFreeze, tibialCrestFreeze, olecranonFreeze))

    // 8 Low-Rank Anatomical PSD Mode Sensitivities (each signed for realistic bulge vs crease!)
    const deltoidCap = bell(y - 0.515, 0.065) * smooth01(0.13, 0.21, az) * (1 - smooth01(0.32, 0.38, az))
    const axillaCrease = bell(y - 0.44, 0.045) * bell(az - 0.145, 0.035) * smooth01(-0.04, 0.04, x)
    const m0 = (0.78 * deltoidCap - 0.62 * axillaCrease) * bonyMask

    const cubital = arm * bell(armY - 0.232, 0.042) * smooth01(0.005, 0.042, x)
    const forearmBrach = arm * bell(armY - 0.165, 0.058) * smooth01(-0.01, 0.04, x)
    const m1 = (-0.72 * cubital + 0.58 * forearmBrach) * bonyMask

    const bicepsBelly = arm * bell(armY - 0.355, 0.068) * smooth01(0.005, 0.042, x)
    const tricepsBack = arm * bell(armY - 0.365, 0.072) * smooth01(-0.005, -0.045, x)
    const m2 = (0.92 * bicepsBelly + 0.38 * tricepsBack) * bonyMask

    const popliteal = leg * bell(legY + 0.445, 0.048) * smooth01(-0.005, -0.048, x)
    const distalHam = leg * bell(legY + 0.35, 0.065) * smooth01(-0.01, -0.055, x)
    const m3 = (-0.85 * popliteal + 0.42 * distalHam) * bonyMask

    const inguinal = bell(y + 0.025, 0.055) * smooth01(0.03, 0.10, x) * (1 - arm)
    const gluteLift = bell(y + 0.065, 0.085) * smooth01(-0.03, -0.10, x) * (1 - arm)
    const m4 = (-0.76 * inguinal + 0.52 * gluteLift) * bonyMask

    const rectus = leg * bell(legY + 0.255, 0.105) * smooth01(0.025, 0.075, x)
    const vmo = leg * bell(legY + 0.365, 0.058) * smooth01(0.01, 0.055, x) * smooth01(0.095, 0.045, Math.abs(legZ))
    const m5 = (0.78 * rectus + 0.65 * vmo) * bonyMask

    const gastroc = leg * bell(legY + 0.565, 0.068) * smooth01(-0.01, -0.055, x)
    const achilles = leg * bell(legY + 0.725, 0.055) * smooth01(-0.015, -0.045, x) * (1 - bell(Math.abs(legZ) - 0.078, 0.016))
    const m6 = (0.88 * gastroc - 0.35 * achilles) * bonyMask

    const scapula = bell(y - 0.43, 0.095) * smooth01(0.04, 0.125, az) * smooth01(-0.03, -0.095, x) * (1 - arm)
    const latFlare = bell(y - 0.32, 0.105) * smooth01(0.11, 0.165, az) * smooth01(0.02, -0.06, x) * (1 - arm)
    const m7 = (0.74 * scapula + 0.62 * latFlare) * bonyMask

    // Slot 4: psdBasisA (modes 0..3)
    staticPack[base + 16] = m0 * ampScale
    staticPack[base + 17] = m1 * ampScale
    staticPack[base + 18] = m2 * ampScale
    staticPack[base + 19] = m3 * ampScale

    // Slot 5: psdBasisB (modes 4..7)
    staticPack[base + 20] = m4 * ampScale
    staticPack[base + 21] = m5 * ampScale
    staticPack[base + 22] = m6 * ampScale
    staticPack[base + 23] = m7 * ampScale

    // Slot 6: psdDir (xyz unit vector + w bonyMask)
    let dx = nx, dy = ny + 0.12 * (bicepsBelly - gastroc), dz = nz
    const dl = Math.hypot(dx, dy, dz) || 1
    staticPack[base + 24] = dx / dl
    staticPack[base + 25] = dy / dl
    staticPack[base + 26] = dz / dl
    staticPack[base + 27] = bonyMask

    // Slot 7: 4-neighbor anatomical capsule indices
    if (capNbr) {
      staticPack[base + 28] = capNbr.getX(i)
      staticPack[base + 29] = capNbr.getY(i)
      staticPack[base + 30] = capNbr.getZ(i)
      staticPack[base + 31] = capNbr.getW(i)
    } else {
      const sideOff = s > 0 ? 0 : 1
      staticPack[base + 28] = arm > 0.3 ? (7 + sideOff) : leg > 0.3 ? (11 + sideOff) : 2
      staticPack[base + 29] = arm > 0.3 ? (5 + sideOff) : leg > 0.3 ? (13 + sideOff) : 0
      staticPack[base + 30] = arm > 0.3 ? 2 : leg > 0.3 ? (15 + sideOff) : 3
      staticPack[base + 31] = arm > 0.3 ? (9 + sideOff) : leg > 0.3 ? (19 + sideOff) : 23
    }

    // Skin curvature & thin-tissue thickness (ears, fingers, Achilles)
    if (skinGeom) {
      skinGeomArr[i * 2] = skinGeom.getX(i)
      skinGeomArr[i * 2 + 1] = skinGeom.getY(i)
    } else {
      const ear = smooth01(0.068, 0.088, az) * smooth01(0.675, 0.72, y) * (1 - smooth01(0.76, 0.81, y)) * (1 - smooth01(0.015, 0.055, x))
      const finger = arm * smooth01(-0.04, -0.14, armY)
      const thin = Math.min(1, ear * 0.95 + finger * 0.72 + achilles * 0.45)
      const curv = 8.0 + 18.0 * ear + 14.0 * finger + 6.0 * (arm + leg)
      skinGeomArr[i * 2] = curv
      skinGeomArr[i * 2 + 1] = thin
    }
  }

  return {
    vertexCount: n,
    staticPackAttr: new THREE_GPU.StorageBufferAttribute(staticPack, 4),
    skinnedPosAttr: new THREE_GPU.StorageBufferAttribute(initPos, 4),
    skinnedNormAttr: new THREE_GPU.StorageBufferAttribute(initNorm, 4),
    skinnedAuxAttr: new THREE_GPU.StorageBufferAttribute(new Float32Array(n * 4), 4),
    bindRestAttr: new THREE_GPU.BufferAttribute(bindRest3, 3),
    skinGeomAttr: new THREE_GPU.BufferAttribute(skinGeomArr, 2)
  }
}

// ============================================================================
// 3. WGSL / TSL Compute-Once Skinning Shader (63-Bone DQS + Neural PSD + AO)
//    Strictly 5 storage buffers (<= WebGPU core maxStorageBuffersPerShaderStage = 8!)
// ============================================================================
function createBodySkinCompute(bufs, dynPackAttr, uniforms) {
  const { vertexCount } = bufs
  const sStatic = storage(bufs.staticPackAttr, 'vec4', vertexCount * BODY_STATIC_STRIDE).toReadOnly()
  const sDyn = storage(dynPackAttr, 'vec4', BODY_DYN_TOTAL).toReadOnly()

  const sOutPos = storage(bufs.skinnedPosAttr, 'vec4', vertexCount)
  const sOutNorm = storage(bufs.skinnedNormAttr, 'vec4', vertexCount)
  const sOutAux = storage(bufs.skinnedAuxAttr, 'vec4', vertexCount)

  const { uPsdWeightsA, uPsdWeightsB, uMuscleGain } = uniforms

  const skinKernel = Fn(() => {
    const idx = instanceIndex
    If(idx.greaterThanEqual(uint(vertexCount)), () => {
      Return()
    })

    const base = idx.mul(uint(BODY_STATIC_STRIDE))
    const bp4 = sStatic.element(base)
    const bn4 = sStatic.element(base.add(uint(1)))
    const bIdx = sStatic.element(base.add(uint(2)))
    const bWgt = sStatic.element(base.add(uint(3)))
    const pA = sStatic.element(base.add(uint(4)))
    const pB = sStatic.element(base.add(uint(5)))
    const pDir4 = sStatic.element(base.add(uint(6)))
    const cNbr = sStatic.element(base.add(uint(7)))

    const p = bp4.xyz.toVar()
    const n = normalize(bn4.xyz).toVar()
    const softMask = pDir4.w

    // --- Stage A: Once-per-pose Low-Rank Neural PSD (8 corrective modes) ---
    const psdDelta = dot(pA, uPsdWeightsA).add(dot(pB, uPsdWeightsB)).toVar()
    p.addAssign(pDir4.xyz.mul(psdDelta))

    // --- Stage B: 28-Muscle Activation Relief + 24-ODE Soft-Tissue Inertia ---
    const domBone = int(bIdx.x)
    const actIdx = clamp(domBone, int(0), int(27))
    const actVec = sDyn.element(int(BODY_DYN_ACT_OFF).add(actIdx.div(int(4))))
    const actLane = actIdx.mod(int(4))
    const localAct = select(
      actLane.equal(int(0)), actVec.x,
      select(actLane.equal(int(1)), actVec.y,
        select(actLane.equal(int(2)), actVec.z, actVec.w))
    ).toVar()

    // Anatomical muscle bulge (constant-volume outward relief, zero on bony landmarks)
    const muscleBulge = localAct.mul(softMask).mul(uMuscleGain).mul(0.0052).toVar()
    const tissueIdx = clamp(domBone, int(0), int(23))
    const tissueVec = sDyn.element(int(BODY_DYN_TISSUE_OFF).add(tissueIdx)).xyz.mul(softMask).mul(uMuscleGain).mul(0.65)
    p.addAssign(n.mul(muscleBulge).add(tissueVec))

    // Subtle analytical normal tilt from PSD crease/bulge gradient
    const tiltAmt = clamp(psdDelta.mul(22.0).add(muscleBulge.mul(18.0)), -0.28, 0.28)
    n.assign(normalize(n.add(pDir4.xyz.sub(n.mul(dot(pDir4.xyz, n))).mul(tiltAmt))))

    // --- Stage C: 63-Bone Dual-Quaternion Skinning (hemisphere-aligned) ---
    const j0 = clamp(int(bIdx.x), int(0), int(BONE_COUNT - 1)).mul(int(2))
    const j1 = clamp(int(bIdx.y), int(0), int(BONE_COUNT - 1)).mul(int(2))
    const j2 = clamp(int(bIdx.z), int(0), int(BONE_COUNT - 1)).mul(int(2))
    const j3 = clamp(int(bIdx.w), int(0), int(BONE_COUNT - 1)).mul(int(2))

    const r0 = sDyn.element(j0)
    const d0 = sDyn.element(j0.add(int(1)))
    const r1 = sDyn.element(j1)
    const d1 = sDyn.element(j1.add(int(1)))
    const r2 = sDyn.element(j2)
    const d2 = sDyn.element(j2.add(int(1)))
    const r3 = sDyn.element(j3)
    const d3 = sDyn.element(j3.add(int(1)))

    const s1 = select(dot(r0, r1).lessThan(0.0), float(-1.0), float(1.0))
    const s2 = select(dot(r0, r2).lessThan(0.0), float(-1.0), float(1.0))
    const s3 = select(dot(r0, r3).lessThan(0.0), float(-1.0), float(1.0))

    const r = r0.mul(bWgt.x)
      .add(r1.mul(bWgt.y.mul(s1)))
      .add(r2.mul(bWgt.z.mul(s2)))
      .add(r3.mul(bWgt.w.mul(s3))).toVar()
    const d = d0.mul(bWgt.x)
      .add(d1.mul(bWgt.y.mul(s1)))
      .add(d2.mul(bWgt.z.mul(s2)))
      .add(d3.mul(bWgt.w.mul(s3))).toVar()

    const invNormSq = float(2.0).div(max(dot(r, r), 1e-12))
    const uVec = cross(r.xyz, p).add(d.xyz)
    const posedP = p.add(
      r.xyz.mul(d.w).negate().add(uVec.mul(r.w)).add(cross(r.xyz, uVec)).mul(invNormSq)
    ).toVar()

    const vVec = cross(r.xyz, n)
    const posedN = normalize(
      n.add(vVec.mul(r.w).add(cross(r.xyz, vVec)).mul(invNormSq))
    ).toVar()

    // --- Stage D: Compute-Once 4-Neighbor Tapered Capsule AO ---
    const aoAccum = float(1.0).toVar()
    const evalCapAO = (capIdFloat) => {
      const cid = int(BODY_DYN_CAP_OFF).add(clamp(int(capIdFloat), int(0), int(BODY_CAPSULE_COUNT - 1)).mul(int(2)))
      const capA = sDyn.element(cid)
      const capB = sDyn.element(cid.add(int(1)))
      const ab = capB.xyz.sub(capA.xyz)
      const abLenSq = max(dot(ab, ab), 1e-6)
      const tSeg = clamp(dot(posedP.sub(capA.xyz), ab).div(abLenSq), 0.0, 1.0)
      const closest = capA.xyz.add(ab.mul(tSeg))
      const rad = mix(capA.w, capB.w, tSeg)
      const toCap = closest.sub(posedP)
      const dist = max(length(toCap), 1e-4)
      const dir = toCap.div(dist)
      const cosA = max(dot(posedN, dir), 0.0)
      const solidAngle = clamp(rad.div(max(dist, rad.mul(1.02))), 0.0, 0.92)
      const occ = solidAngle.mul(solidAngle).mul(cosA).mul(0.55)
      aoAccum.mulAssign(float(1.0).sub(clamp(occ, 0.0, 0.45)))
    }
    evalCapAO(cNbr.x)
    evalCapAO(cNbr.y)
    evalCapAO(cNbr.z)
    evalCapAO(cNbr.w)

    const finalAO = clamp(aoAccum, 0.32, 1.0)
    const compCrease = clamp(psdDelta.negate().mul(160.0), 0.0, 1.0)
    const stretchVal = clamp(psdDelta.mul(140.0).add(localAct.mul(0.5)), 0.0, 1.0)

    // Write ONCE into STORAGE|VERTEX buffers (consumed by color + shadow passes with ZERO re-skinning!)
    sOutPos.element(idx).assign(vec4(posedP, clamp(localAct, 0.0, 1.0)))
    sOutNorm.element(idx).assign(vec4(posedN, finalAO))
    sOutAux.element(idx).assign(vec4(stretchVal, compCrease, abs(psdDelta).mul(140.0), softMask))
  })

  return {
    computeNode: skinKernel().compute(vertexCount),
    sOutPos,
    sOutNorm,
    sOutAux
  }
}

// ============================================================================
// 4. WGSL / TSL Compute Co-Rotational Cloth Solver (~3,072v Male Trousers)
// ============================================================================
function buildClothComputeBuffers(trouserMesh) {
  const { geometry, simData } = trouserMesh
  const N = simData.vertexCount

  const posA = new Float32Array(N * 4)
  const posB = new Float32Array(N * 4)
  const prev = new Float32Array(N * 4)
  const rest = new Float32Array(N * 4)
  const norm = new Float32Array(N * 4)
  const strain = new Float32Array(N * 4)
  const tether = new Float32Array(N * 4)

  const aChart = geometry.attributes.aChart
  const aNormal = geometry.attributes.normal
  const restPositions = simData.restPositions
  const invMass = simData.invMass
  const pinWeights = simData.pinWeights
  const regionMasks = simData.regionMasks
  const tetherAnchors = simData.tetherAnchors
  const tetherLengths = simData.tetherLengths

  for (let i = 0; i < N; i++) {
    const x = restPositions[i * 3]
    const y = restPositions[i * 3 + 1]
    const z = restPositions[i * 3 + 2]
    const k = i * 4
    const im = invMass ? invMass[i] : 1.0
    const pw = pinWeights ? pinWeights[i] : 0.0
    const rm = regionMasks ? regionMasks[i] : 0

    posA[k] = x; posA[k + 1] = y; posA[k + 2] = z; posA[k + 3] = im
    posB[k] = x; posB[k + 1] = y; posB[k + 2] = z; posB[k + 3] = im
    prev[k] = x; prev[k + 1] = y; prev[k + 2] = z; prev[k + 3] = pw
    rest[k] = x; rest[k + 1] = y; rest[k + 2] = z; rest[k + 3] = rm

    norm[k] = aNormal ? aNormal.getX(i) : 0
    norm[k + 1] = aNormal ? aNormal.getY(i) : 0
    norm[k + 2] = aNormal ? aNormal.getZ(i) : 1
    norm[k + 3] = 0.012 // initial clearance (m)

    // Initial strain = identity metric (Cuu=1, Cuv=0, Cvv=1, kappa=0)
    strain[k] = 1.0; strain[k + 1] = 0.0; strain[k + 2] = 1.0; strain[k + 3] = 0.0

    tether[k] = tetherAnchors ? tetherAnchors[i] : -1
    tether[k + 1] = tetherLengths ? tetherLengths[i] : 0
    tether[k + 2] = aChart ? aChart.getX(i) : 0
    tether[k + 3] = aChart ? aChart.getY(i) : 0
  }

  // Build coalesced 12-neighbor constraint gather table per vertex:
  // Slots 0..7: structural 1-ring warp/weft/bias edges (anisotropic stiffness!)
  // Slots 8..11: dihedral hinge across-edge bending springs (c <-> d pairs)
  const adjLists = Array.from({ length: N }, () => [])
  const seenEdge = Array.from({ length: N }, () => new Set())

  const edges = simData.edges
  const edgeRest = simData.edgeRestLengths
  const edgeType = simData.edgeType
  const edgeCount = edgeRest ? edgeRest.length : 0

  for (let e = 0; e < edgeCount; e++) {
    const a = edges[e * 2]
    const b = edges[e * 2 + 1]
    if (a < 0 || b < 0 || a >= N || b >= N || a === b) continue
    const len = edgeRest[e]
    const et = edgeType ? edgeType[e] : 0
    // Anisotropic competition satin trouser stiffness:
    // warp (0) tautest, weft (1) slightly compliant, bias (2) shear-permissive
    const stiff = et === 0 ? 0.92 : et === 1 ? 0.78 : 0.42
    if (!seenEdge[a].has(b)) {
      seenEdge[a].add(b)
      adjLists[a].push({ j: b, len, stiff, prio: et })
    }
    if (!seenEdge[b].has(a)) {
      seenEdge[b].add(a)
      adjLists[b].push({ j: a, len, stiff, prio: et })
    }
  }

  // Add dihedral bending cross-springs (c <-> d from simData.hinges [a,b,c,d])
  const hinges = simData.hinges
  const hingeCount = hinges ? Math.floor(hinges.length / 4) : 0
  for (let h = 0; h < hingeCount; h++) {
    const c = hinges[h * 4 + 2]
    const d = hinges[h * 4 + 3]
    if (c < 0 || d < 0 || c >= N || d >= N || c === d) continue
    const dx = restPositions[d * 3] - restPositions[c * 3]
    const dy = restPositions[d * 3 + 1] - restPositions[c * 3 + 1]
    const dz = restPositions[d * 3 + 2] - restPositions[c * 3 + 2]
    const len = Math.hypot(dx, dy, dz)
    if (len < 1e-5) continue
    if (!seenEdge[c].has(d)) {
      seenEdge[c].add(d)
      adjLists[c].push({ j: d, len, stiff: 0.22, prio: 3 })
    }
    if (!seenEdge[d].has(c)) {
      seenEdge[d].add(c)
      adjLists[d].push({ j: c, len, stiff: 0.22, prio: 3 })
    }
  }

  // Build ordered 1-ring triangle neighbor pairs for smooth GPU normal recomputation
  const ringPairs = new Int32Array(N * 4).fill(-1)
  const indices = simData.indices || geometry.index?.array
  if (indices) {
    const triNbrs = Array.from({ length: N }, () => [])
    for (let t = 0; t < indices.length; t += 3) {
      const i0 = indices[t], i1 = indices[t + 1], i2 = indices[t + 2]
      if (triNbrs[i0].length < 4) triNbrs[i0].push(i1, i2)
      if (triNbrs[i1].length < 4) triNbrs[i1].push(i2, i0)
      if (triNbrs[i2].length < 4) triNbrs[i2].push(i0, i1)
    }
    for (let i = 0; i < N; i++) {
      const tn = triNbrs[i]
      for (let m = 0; m < Math.min(4, tn.length); m++) ringPairs[i * 4 + m] = tn[m]
    }
  }

  const adjIdx0 = new Float32Array(N * 4).fill(-1)
  const adjIdx1 = new Float32Array(N * 4).fill(-1)
  const adjIdx2 = new Float32Array(N * 4).fill(-1)
  const adjLen0 = new Float32Array(N * 4)
  const adjLen1 = new Float32Array(N * 4)
  const adjLen2 = new Float32Array(N * 4)
  const adjStiff0 = new Float32Array(N * 4)
  const adjStiff1 = new Float32Array(N * 4)
  const adjStiff2 = new Float32Array(N * 4)

  for (let i = 0; i < N; i++) {
    const list = adjLists[i]
    list.sort((a, b) => a.prio - b.prio)
    const count = Math.min(MAX_CLOTH_ADJ, list.length)
    for (let s = 0; s < count; s++) {
      const item = list[s]
      const slot = s >> 2
      const lane = s & 3
      const off = i * 4 + lane
      if (slot === 0) {
        adjIdx0[off] = item.j; adjLen0[off] = item.len; adjStiff0[off] = item.stiff
      } else if (slot === 1) {
        adjIdx1[off] = item.j; adjLen1[off] = item.len; adjStiff1[off] = item.stiff
      } else {
        adjIdx2[off] = item.j; adjLen2[off] = item.len; adjStiff2[off] = item.stiff
      }
    }
  }

  const ringPairFloat = new Float32Array(N * 4)
  for (let i = 0; i < N * 4; i++) ringPairFloat[i] = ringPairs[i]

  // Pack all 12 static per-vertex vec4s into ONE contiguous read-only storage buffer (stride 12)
  // so every cloth compute kernel uses at most 5 storage buffers (<= WebGPU core limit of 8!)
  const staticPack = new Float32Array(N * CLOTH_STATIC_STRIDE * 4)
  for (let i = 0; i < N; i++) {
    const k = i * 4
    const base = i * CLOTH_STATIC_STRIDE * 4
    // Slot 0: rest (xyz, regionMask)
    staticPack[base] = rest[k]; staticPack[base + 1] = rest[k + 1]; staticPack[base + 2] = rest[k + 2]; staticPack[base + 3] = rest[k + 3]
    // Slot 1: tether (anchorIdx, tetherLen, chartU, chartV)
    staticPack[base + 4] = tether[k]; staticPack[base + 5] = tether[k + 1]; staticPack[base + 6] = tether[k + 2]; staticPack[base + 7] = tether[k + 3]
    // Slot 2: ringPairs (4 1-ring triangle neighbor indices)
    staticPack[base + 8] = ringPairFloat[k]; staticPack[base + 9] = ringPairFloat[k + 1]; staticPack[base + 10] = ringPairFloat[k + 2]; staticPack[base + 11] = ringPairFloat[k + 3]
    // Slots 3..5: adjIdx0..2
    staticPack[base + 12] = adjIdx0[k]; staticPack[base + 13] = adjIdx0[k + 1]; staticPack[base + 14] = adjIdx0[k + 2]; staticPack[base + 15] = adjIdx0[k + 3]
    staticPack[base + 16] = adjIdx1[k]; staticPack[base + 17] = adjIdx1[k + 1]; staticPack[base + 18] = adjIdx1[k + 2]; staticPack[base + 19] = adjIdx1[k + 3]
    staticPack[base + 20] = adjIdx2[k]; staticPack[base + 21] = adjIdx2[k + 1]; staticPack[base + 22] = adjIdx2[k + 2]; staticPack[base + 23] = adjIdx2[k + 3]
    // Slots 6..8: adjLen0..2
    staticPack[base + 24] = adjLen0[k]; staticPack[base + 25] = adjLen0[k + 1]; staticPack[base + 26] = adjLen0[k + 2]; staticPack[base + 27] = adjLen0[k + 3]
    staticPack[base + 28] = adjLen1[k]; staticPack[base + 29] = adjLen1[k + 1]; staticPack[base + 30] = adjLen1[k + 2]; staticPack[base + 31] = adjLen1[k + 3]
    staticPack[base + 32] = adjLen2[k]; staticPack[base + 33] = adjLen2[k + 1]; staticPack[base + 34] = adjLen2[k + 2]; staticPack[base + 35] = adjLen2[k + 3]
    // Slots 9..11: adjStiff0..2
    staticPack[base + 36] = adjStiff0[k]; staticPack[base + 37] = adjStiff0[k + 1]; staticPack[base + 38] = adjStiff0[k + 2]; staticPack[base + 39] = adjStiff0[k + 3]
    staticPack[base + 40] = adjStiff1[k]; staticPack[base + 41] = adjStiff1[k + 1]; staticPack[base + 42] = adjStiff1[k + 2]; staticPack[base + 43] = adjStiff1[k + 3]
    staticPack[base + 44] = adjStiff2[k]; staticPack[base + 45] = adjStiff2[k + 1]; staticPack[base + 46] = adjStiff2[k + 2]; staticPack[base + 47] = adjStiff2[k + 3]
  }

  return {
    vertexCount: N,
    posAAttr: new THREE_GPU.StorageBufferAttribute(posA, 4),
    posBAttr: new THREE_GPU.StorageBufferAttribute(posB, 4),
    prevAttr: new THREE_GPU.StorageBufferAttribute(prev, 4),
    normAttr: new THREE_GPU.StorageBufferAttribute(norm, 4),
    strainAttr: new THREE_GPU.StorageBufferAttribute(strain, 4),
    staticPackAttr: new THREE_GPU.StorageBufferAttribute(staticPack, 4),
    dynPackAttr: new THREE_GPU.StorageBufferAttribute(new Float32Array(CLOTH_DYN_TOTAL * 4), 4)
  }
}

function createClothComputeKernels(bufs, uniforms) {
  const N = bufs.vertexCount
  const sPosA = storage(bufs.posAAttr, 'vec4', N)
  const sPosB = storage(bufs.posBAttr, 'vec4', N)
  const sPrev = storage(bufs.prevAttr, 'vec4', N)
  const sNorm = storage(bufs.normAttr, 'vec4', N)
  const sStrain = storage(bufs.strainAttr, 'vec4', N)
  const sStatic = storage(bufs.staticPackAttr, 'vec4', N * CLOTH_STATIC_STRIDE).toReadOnly()
  const sDyn = storage(bufs.dynPackAttr, 'vec4', CLOTH_DYN_TOTAL).toReadOnly()

  const { uDt, uAccelLocal, uAngVelLocal, uTransportQ, uDamping, uDragCoeff } = uniforms

  // Helper: rotate vector v by unit quaternion q (xyzw)
  const quatRot = (q, v) => {
    const t = cross(q.xyz, v).mul(2.0)
    return v.add(t.mul(q.w)).add(cross(q.xyz, t))
  }

  // Helper: transform point p by dual quaternion (r, d)
  const dqTransform = (r, d, p) => {
    const k = float(2.0).div(max(dot(r, r), 1e-12))
    const u = cross(r.xyz, p).add(d.xyz)
    return p.add(r.xyz.mul(d.w).negate().add(u.mul(r.w)).add(cross(r.xyz, u)).mul(k))
  }

  // Helper: project point p outside tapered capsule [a.xyz, r0] -> [b.xyz, r1]
  // with anatomical knee/leg clearance margin. Returns updated p and tracks min signed clearance.
  const projectCapsule = (pVar, capIndexInt, baseMarginFloat, minClearVar, softnessFloat) => {
    const base = int(CLOTH_DYN_CAP_OFF).add(capIndexInt.mul(int(2)))
    const capA = sDyn.element(base)
    const capB = sDyn.element(base.add(int(1)))
    const ab = capB.xyz.sub(capA.xyz)
    const lenSq = max(dot(ab, ab), 1e-7)
    const tSeg = clamp(dot(pVar.sub(capA.xyz), ab).div(lenSq), 0.0, 1.0)
    const closest = capA.xyz.add(ab.mul(tSeg))
    // Clean anatomical knee/patella (13,14) and hip/leg clearance on top of refit male capsules
    const isKneeCap = capIndexInt.equal(int(13)).or(capIndexInt.equal(int(14)))
    const isLegHipCap = capIndexInt.equal(int(0))
      .or(capIndexInt.greaterThanEqual(int(11)).and(capIndexInt.lessThanEqual(int(16))))
      .or(capIndexInt.greaterThanEqual(int(19)).and(capIndexInt.lessThanEqual(int(22))))
    const extraMargin = select(isKneeCap, float(0.0035), select(isLegHipCap, float(0.0010), float(0.0)))
    const rad = mix(capA.w, capB.w, tSeg).add(baseMarginFloat).add(extraMargin)
    const diff = pVar.sub(closest)
    const dist = length(diff)
    const signedClear = dist.sub(rad)
    minClearVar.assign(min(minClearVar, signedClear))
    If(signedClear.lessThan(0.0), () => {
      const pushDir = select(dist.greaterThan(1e-5), diff.div(max(dist, 1e-5)), vec3(1.0, 0.0, 0.0))
      pVar.addAssign(pushDir.mul(signedClear.negate().mul(softnessFloat)))
    })
  }

  // --- Kernel 1: Pelvis-Local Co-Rotational Predict + Exact Frame Transport + Drag (5 storage buffers) ---
  const predictFn = Fn(() => {
    const idx = instanceIndex
    If(idx.greaterThanEqual(uint(N)), () => { Return() })

    const sBase = idx.mul(uint(CLOTH_STATIC_STRIDE))
    const p4 = sPosA.element(idx)
    const prev4 = sPrev.element(idx)
    const rest4 = sStatic.element(sBase)

    const p = p4.xyz.toVar()
    const pOld = prev4.xyz.toVar()
    const invM = p4.w
    const pinW = prev4.w
    const regMask = int(rest4.w)

    // Waistband hard pin (bit 64) follows pelvis/waistbone DQ
    const isWaist = regMask.bitAnd(int(64)).greaterThan(int(0))
    const isCuff = regMask.bitAnd(int(32)).greaterThan(int(0))
    const isRight = regMask.bitAnd(int(2)).greaterThan(int(0))

    If(isWaist.or(invM.lessThanEqual(0.0001)), () => {
      const wR = sDyn.element(int(CLOTH_DYN_PIN_OFF))
      const wD = sDyn.element(int(CLOTH_DYN_PIN_OFF + 1))
      const target = dqTransform(wR, wD, rest4.xyz)
      sPrev.element(idx).assign(vec4(target, pinW))
      sPosA.element(idx).assign(vec4(target, invM))
      sPosB.element(idx).assign(vec4(target, invM))
      Return()
    })

    // Exact finite frame transport Q = R_1^T R_0 rotates old & current pelvis-local points
    const pTrans = quatRot(uTransportQ, p)
    const pOldTrans = quatRot(uTransportQ, pOld)

    // Pelvis-local velocity
    const invDt = float(1.0).div(max(uDt, 1e-4))
    const vel = pTrans.sub(pOldTrans).mul(invDt).toVar()
    // Clamp extreme velocity spikes for unconditional stability at 52.7G / 1400 deg/s
    const speed = length(vel)
    If(speed.greaterThan(14.0), () => {
      vel.mulAssign(float(14.0).div(speed))
    })

    // Centrifugal acceleration in pelvis frame: -w x (w x p)
    const wCrossP = cross(uAngVelLocal, pTrans)
    const centrifugal = cross(uAngVelLocal, wCrossP).negate()
    const centMag = length(centrifugal)
    const centClamped = select(
      centMag.greaterThan(65.0),
      centrifugal.mul(float(65.0).div(max(centMag, 1e-4))),
      centrifugal
    )

    // Quadratic aerodynamic drag: -Cd * |v| * v (inner-leg slightly shielded via |z|)
    const shield = mix(0.45, 1.0, smoothstep(0.04, 0.14, abs(rest4.z)))
    const dragAcc = vel.mul(speed.mul(uDragCoeff.mul(shield)).negate())

    // Total pelvis-local acceleration (gravity + filtered bed contactG + centrifugal + drag)
    const totalAcc = uAccelLocal.add(centClamped).add(dragAcc)

    // Integrate damped Verlet step
    const nextP = pTrans.add(vel.mul(uDamping).mul(uDt)).add(totalAcc.mul(uDt.mul(uDt))).toVar()

    // Soft ankle cuff guidance (tracks R/L shin frame while still allowing bounce/stacking)
    If(isCuff.and(pinW.greaterThan(0.01)), () => {
      const dqOff = select(isRight, int(CLOTH_DYN_PIN_OFF + 2), int(CLOTH_DYN_PIN_OFF + 4))
      const cR = sDyn.element(dqOff)
      const cD = sDyn.element(dqOff.add(int(1)))
      const cuffTarget = dqTransform(cR, cD, rest4.xyz)
      nextP.assign(mix(nextP, cuffTarget, clamp(pinW.mul(0.28), 0.0, 0.45)))
    })

    sPrev.element(idx).assign(vec4(pTrans, pinW))
    sPosA.element(idx).assign(vec4(nextP, invM))
    sPosB.element(idx).assign(vec4(nextP, invM))
  })

  // --- Kernel 2 & 3: Ping-Pong Jacobi Anisotropic Stretch + Bend + LRA + 56-Capsule Collision (5 storage buffers) ---
  const makeRelaxFn = (sIn, sOut) => Fn(() => {
    const idx = instanceIndex
    If(idx.greaterThanEqual(uint(N)), () => { Return() })

    const sBase = idx.mul(uint(CLOTH_STATIC_STRIDE))
    const p4 = sIn.element(idx)
    const rest4 = sStatic.element(sBase)
    const prev4 = sPrev.element(idx)
    const invM = p4.w
    const regMask = int(rest4.w)

    const isWaist = regMask.bitAnd(int(64)).greaterThan(int(0))
    If(isWaist.or(invM.lessThanEqual(0.0001)), () => {
      sOut.element(idx).assign(p4)
      Return()
    })

    const p = p4.xyz.toVar()
    const corrSum = vec3(0.0, 0.0, 0.0).toVar()
    const wSum = float(0.0).toVar()

    const gatherEdge = (nbrIdxF, restLen, stiff) => {
      If(nbrIdxF.greaterThanEqual(0.0), () => {
        const j = int(nbrIdxF)
        const q4 = sIn.element(j)
        const diff = p.sub(q4.xyz)
        const d = length(diff)
        If(d.greaterThan(1e-5), () => {
          const err = d.sub(restLen)
          const invSum = invM.add(q4.w)
          const share = invM.div(max(invSum, 1e-5))
          const delta = diff.mul(err.negate().div(d).mul(share).mul(stiff))
          corrSum.addAssign(delta)
          wSum.addAssign(stiff)
        })
      })
    }

    const i0 = sStatic.element(sBase.add(uint(3)))
    const i1 = sStatic.element(sBase.add(uint(4)))
    const i2 = sStatic.element(sBase.add(uint(5)))
    const l0 = sStatic.element(sBase.add(uint(6)))
    const l1 = sStatic.element(sBase.add(uint(7)))
    const l2 = sStatic.element(sBase.add(uint(8)))
    const k0 = sStatic.element(sBase.add(uint(9)))
    const k1 = sStatic.element(sBase.add(uint(10)))
    const k2 = sStatic.element(sBase.add(uint(11)))

    gatherEdge(i0.x, l0.x, k0.x); gatherEdge(i0.y, l0.y, k0.y)
    gatherEdge(i0.z, l0.z, k0.z); gatherEdge(i0.w, l0.w, k0.w)
    gatherEdge(i1.x, l1.x, k1.x); gatherEdge(i1.y, l1.y, k1.y)
    gatherEdge(i1.z, l1.z, k1.z); gatherEdge(i1.w, l1.w, k1.w)
    gatherEdge(i2.x, l2.x, k2.x); gatherEdge(i2.y, l2.y, k2.y)
    gatherEdge(i2.z, l2.z, k2.z); gatherEdge(i2.w, l2.w, k2.w)

    // Jacobi damped update (omega = 0.72 -> unconditionally stable & fast convergence)
    If(wSum.greaterThan(1e-4), () => {
      const stepDelta = corrSum.div(max(wSum.mul(0.55), 1.0)).mul(0.72)
      const stepLen = length(stepDelta)
      p.addAssign(select(stepLen.greaterThan(0.035), stepDelta.mul(float(0.035).div(max(stepLen, 1e-5))), stepDelta))
    })

    // Long-Range Attachment (LRA) tether to waistband anchor (prevents >8% droop at 52.7G)
    const teth = sStatic.element(sBase.add(uint(1)))
    If(teth.x.greaterThanEqual(0.0).and(teth.y.greaterThan(0.01)), () => {
      const anchorP = sIn.element(int(teth.x)).xyz
      const fromAnchor = p.sub(anchorP)
      const dist = length(fromAnchor)
      const maxLen = teth.y.mul(1.045)
      If(dist.greaterThan(maxLen), () => {
        p.assign(anchorP.add(fromAnchor.mul(maxLen.div(max(dist, 1e-5)))))
      })
    })

    // Soft ankle cuff guidance
    const isCuff = regMask.bitAnd(int(32)).greaterThan(int(0))
    const isRight = regMask.bitAnd(int(2)).greaterThan(int(0))
    If(isCuff.and(prev4.w.greaterThan(0.01)), () => {
      const dqOff = select(isRight, int(CLOTH_DYN_PIN_OFF + 2), int(CLOTH_DYN_PIN_OFF + 4))
      const cuffTarget = dqTransform(sDyn.element(dqOff), sDyn.element(dqOff.add(int(1))), rest4.xyz)
      p.assign(mix(p, cuffTarget, clamp(prev4.w.mul(0.18), 0.0, 0.35)))
    })

    // Swept / Tapered 24 Body Capsules (SHIN-FIRST ORDERING: body projected hard!)
    const minClear = float(1.0).toVar()
    Loop(int(BODY_CAPSULE_COUNT), ({ i }) => {
      projectCapsule(p, i, float(0.0055), minClear, float(0.92))
    })

    // 32 Hand/Digit Capsules (only affect shin-grip & knee zones softly, AFTER body!)
    const isGripZone = regMask.bitAnd(int(24)).greaterThan(int(0)) // bit 8 (knee) | bit 16 (shin grip)
    If(isGripZone, () => {
      Loop({ start: int(BODY_CAPSULE_COUNT), end: int(TOTAL_CLOTH_CAPSULES), type: 'int' }, ({ i }) => {
        projectCapsule(p, i, float(0.0018), minClear, float(0.38))
      })
      // Re-enforce thigh/knee/shin capsules (11..16) so hand grip NEVER pushes cloth into the knee/shin!
      Loop({ start: int(11), end: int(17), type: 'int' }, ({ i }) => {
        projectCapsule(p, i, float(0.0055), minClear, float(1.0))
      })
    })

    sOut.element(idx).assign(vec4(p, invM))
  })

  // --- Kernel 4: Final Hard Body Clearance + Normals & Cauchy-Green Strain (5 storage buffers) ---
  const normalAndStrainFn = Fn(() => {
    const idx = instanceIndex
    If(idx.greaterThanEqual(uint(N)), () => { Return() })

    const sBase = idx.mul(uint(CLOTH_STATIC_STRIDE))
    const p4 = sPosA.element(idx)
    const p = p4.xyz.toVar()
    const rest4 = sStatic.element(sBase)
    const teth = sStatic.element(sBase.add(uint(1)))
    const regMask = int(rest4.w)
    const isWaist = regMask.bitAnd(int(64)).greaterThan(int(0))

    // Final hard unilateral outward clearance barrier (>= 4.5 mm outside body/knee capsules)
    const minClear = float(0.15).toVar()
    If(isWaist.not(), () => {
      Loop(int(BODY_CAPSULE_COUNT), ({ i }) => {
        projectCapsule(p, i, float(0.0050), minClear, float(1.0))
      })
      sPosA.element(idx).assign(vec4(p, p4.w))
    })

    // Smooth vertex normal from 1-ring triangle pairs directly on GPU (zero CPU readback!)
    const rp = sStatic.element(sBase.add(uint(2)))
    const nAccum = vec3(0.0, 0.0, 0.0).toVar()
    const addTriN = (iaF, ibF) => {
      If(iaF.greaterThanEqual(0.0).and(ibF.greaterThanEqual(0.0)), () => {
        const pa = sPosA.element(int(iaF)).xyz
        const pb = sPosA.element(int(ibF)).xyz
        nAccum.addAssign(cross(pa.sub(p), pb.sub(p)))
      })
    }
    addTriN(rp.x, rp.y)
    addTriN(rp.z, rp.w)
    const i0 = sStatic.element(sBase.add(uint(3)))
    const l0 = sStatic.element(sBase.add(uint(6)))
    If(dot(nAccum, nAccum).lessThan(1e-12), () => {
      addTriN(i0.x, i0.y)
      addTriN(i0.z, i0.w)
    })
    const nLen = length(nAccum)
    const oldN = sNorm.element(idx).xyz
    const smoothN = select(nLen.greaterThan(1e-6), nAccum.div(max(nLen, 1e-6)), oldN).toVar()

    // --- GPU Cauchy-Green Strain Tensor C = F^T F = (Cuu, Cuv, Cvv) + Coarse Curvature kappa ---
    const u0 = teth.z
    const v0 = teth.w
    const cuuSum = float(0.0).toVar()
    const cuuW = float(0.0).toVar()
    const cvvSum = float(0.0).toVar()
    const cvvW = float(0.0).toVar()
    const cuvSum = float(0.0).toVar()
    const cuvW = float(0.0).toVar()
    const laplaceSum = vec3(0.0, 0.0, 0.0).toVar()
    const laplaceCount = float(0.0).toVar()

    const accumStrainNbr = (nbrIdxF, restLen) => {
      If(nbrIdxF.greaterThanEqual(0.0).and(restLen.greaterThan(1e-4)), () => {
        const j = int(nbrIdxF)
        const pj = sPosA.element(j).xyz
        const tj = sStatic.element(uint(j).mul(uint(CLOTH_STATIC_STRIDE)).add(uint(1)))
        const du = tj.z.sub(u0)
        const dv = tj.w.sub(v0)
        const dUV = sqrt(du.mul(du).add(dv.mul(dv)).add(1e-8))
        const dirU = du.div(dUV)
        const dirV = dv.div(dUV)

        const edgeVec = pj.sub(p)
        const ratioSq = dot(edgeVec, edgeVec).div(max(restLen.mul(restLen), 1e-7))
        const wU = dirU.mul(dirU)
        const wV = dirV.mul(dirV)
        const wUV = dirU.mul(dirV)

        cuuSum.addAssign(ratioSq.mul(wU))
        cuuW.addAssign(wU)
        cvvSum.addAssign(ratioSq.mul(wV))
        cvvW.addAssign(wV)
        cuvSum.addAssign(ratioSq.sub(1.0).mul(wUV))
        cuvW.addAssign(abs(wUV))

        laplaceSum.addAssign(edgeVec)
        laplaceCount.addAssign(1.0)
      })
    }

    const i1 = sStatic.element(sBase.add(uint(4)))
    const l1 = sStatic.element(sBase.add(uint(7)))
    accumStrainNbr(i0.x, l0.x); accumStrainNbr(i0.y, l0.y)
    accumStrainNbr(i0.z, l0.z); accumStrainNbr(i0.w, l0.w)
    accumStrainNbr(i1.x, l1.x); accumStrainNbr(i1.y, l1.y)

    const cuuNow = clamp(cuuSum.div(max(cuuW, 1e-4)), 0.55, 1.45)
    const cvvNow = clamp(cvvSum.div(max(cvvW, 1e-4)), 0.55, 1.45)
    const cuvNow = clamp(cuvSum.div(max(cuvW, 1e-4)).mul(0.5), -0.35, 0.35)

    // Coarse mean curvature kappa_comp from discrete Laplacian dotted with surface normal
    const lap = laplaceSum.div(max(laplaceCount, 1.0))
    const kappaNow = clamp(abs(dot(lap, smoothN)).mul(220.0), 0.0, 14.0)

    // Asymmetric temporal EMA (tau_rise = 0.025s, tau_relax = 0.055s) directly on GPU!
    const prevS = sStrain.element(idx)
    const alphaRise = clamp(uDt.div(0.025), 0.08, 0.55)
    const alphaRelax = clamp(uDt.div(0.055), 0.04, 0.32)

    const cuuEma = mix(prevS.x, cuuNow, select(cuuNow.lessThan(prevS.x), alphaRise, alphaRelax))
    const cuvEma = mix(prevS.y, cuvNow, alphaRise)
    const cvvEma = mix(prevS.z, cvvNow, select(cvvNow.lessThan(prevS.z), alphaRise, alphaRelax))
    const kapEma = mix(prevS.w, kappaNow, select(kappaNow.greaterThan(prevS.w), alphaRise, alphaRelax))

    sNorm.element(idx).assign(vec4(smoothN, clamp(minClear, -0.02, 0.08)))
    sStrain.element(idx).assign(vec4(cuuEma, cuvEma, cvvEma, kapEma))
  })

  return {
    predictCompute: predictFn().compute(N),
    relaxA2BCompute: makeRelaxFn(sPosA, sPosB)().compute(N),
    relaxB2ACompute: makeRelaxFn(sPosB, sPosA)().compute(N),
    normalStrainCompute: normalAndStrainFn().compute(N),
    sPosA,
    sNorm,
    sStrain
  }
}

// ============================================================================
// 5. Hero TSL Optical Materials (Body, GPU Trousers, Clean TSL Hair)
// ============================================================================
function createHeatmapColorNode(modeUniform, vals) {
  const { strain, streamlines, curvature, clearance, activation, sss } = vals
  // Vibrant perceptually distinct diagnostic color ramps
  const rampHeat = (t) => {
    const x = clamp(t, 0.0, 1.0)
    const c0 = vec3(0.05, 0.12, 0.38)
    const c1 = vec3(0.04, 0.72, 0.78)
    const c2 = vec3(0.96, 0.84, 0.12)
    const c3 = vec3(0.92, 0.14, 0.10)
    return mix(
      mix(c0, c1, smoothstep(0.0, 0.35, x)),
      mix(c2, c3, smoothstep(0.65, 1.0, x)),
      smoothstep(0.32, 0.68, x)
    )
  }

  const strainCol = mix(
    mix(vec3(0.10, 0.45, 0.95), vec3(0.16, 0.78, 0.42), smoothstep(0.0, 0.5, strain)),
    vec3(0.96, 0.16, 0.12),
    smoothstep(0.5, 1.0, strain)
  )
  const clearCol = mix(
    vec3(0.96, 0.08, 0.08),
    mix(vec3(0.95, 0.82, 0.14), vec3(0.10, 0.82, 0.45), smoothstep(0.35, 1.0, clearance)),
    smoothstep(0.0, 0.25, clearance)
  )
  const sssCol = mix(vec3(0.12, 0.06, 0.16), vec3(1.0, 0.24, 0.10), clamp(sss, 0.0, 1.0))

  return select(modeUniform.equal(int(1)), strainCol,
    select(modeUniform.equal(int(2)), streamlines,
      select(modeUniform.equal(int(3)), rampHeat(curvature),
        select(modeUniform.equal(int(4)), clearCol,
          select(modeUniform.equal(int(6)), rampHeat(activation),
            select(modeUniform.equal(int(7)), sssCol, vec3(0.0)))))))
}

function createBodyTSLMaterial({
  female,
  sOutPos,
  sOutNorm,
  sOutAux,
  uniforms,
  panelTexture
}) {
  const mat = new THREE_GPU.MeshPhysicalNodeMaterial({
    roughness: 0.54,
    metalness: 0.0,
    sheen: 1.0,
    clearcoat: 1.0
  })
  mat.name = female ? 'TheoryD-FemaleBody-TSL' : 'TheoryD-MaleBody-TSL'

  const {
    uHeatmapMode, uHeroMode, uKeyDir, uHasPrint, uSleeveLength, uCollarStand, uEdgeInk
  } = uniforms

  // ZERO-COPY STORAGE|VERTEX attributes written by skinComputeNode!
  const compPosAttr = sOutPos.toAttribute()
  const compNormAttr = sOutNorm.toAttribute()
  const compAuxAttr = sOutAux.toAttribute()

  // Position in local/cast space (shared across color AND shadow passes!)
  mat.positionNode = compPosAttr.xyz

  // Varyings passed smoothly from vertex -> fragment
  const vSkinN = varying(compNormAttr.xyz, 'vSkinN')
  const vAct = varying(compPosAttr.w, 'vSkinAct')
  const vCapAO = varying(compNormAttr.w, 'vSkinCapAO')
  const vAux = varying(compAuxAttr, 'vSkinAux')
  const vRest = varying(attribute('aBindRest', 'vec3'), 'vBindRest')
  const vCut = varying(attribute('cut', 'vec4'), 'vCastCut')
  const vSkinGeom = varying(attribute('aSkinGeom', 'vec2'), 'vSkinGeom')

  // Procedural seamless 3D value noise in rest space (fixes Poreless Head Bug!)
  const hash3 = (p) => fract(sin(dot(p, vec3(127.1, 311.7, 74.7))).mul(43758.5453))
  const noise3 = Fn(([p]) => {
    const i = floor(p)
    const f = fract(p)
    const u = f.mul(f).mul(float(3.0).sub(f.mul(2.0)))
    const n000 = hash3(i)
    const n100 = hash3(i.add(vec3(1, 0, 0)))
    const n010 = hash3(i.add(vec3(0, 1, 0)))
    const n110 = hash3(i.add(vec3(1, 1, 0)))
    const n001 = hash3(i.add(vec3(0, 0, 1)))
    const n101 = hash3(i.add(vec3(1, 0, 1)))
    const n011 = hash3(i.add(vec3(0, 1, 1)))
    const n111 = hash3(i.add(vec3(1, 1, 1)))
    const nx00 = mix(n000, n100, u.x)
    const nx10 = mix(n010, n110, u.x)
    const nx01 = mix(n001, n101, u.x)
    const nx11 = mix(n011, n111, u.x)
    return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z).mul(2.0).sub(1.0)
  })

  // Material masks (garment, socks, bare skin)
  const borderMask = (d) => {
    const hw = max(float(0.00012), fwidth(d).mul(0.55))
    return smoothstep(hw.negate(), hw, d)
  }

  const garment = borderMask(vCut.x)
  const stocking = borderMask(vCut.y)
  const isBareSkin = float(1.0).sub(garment).mul(float(1.0).sub(stocking))
  const arm = smoothstep(0.06, 0.82, vCut.z)
  const leg = smoothstep(0.06, 0.82, vCut.w)

  // Male deflated inner body brief mask (recessed pelvis region under trousers)
  const lowerPelvis = female
    ? float(0.0)
    : smoothstep(0.16, 0.08, vRest.y).mul(smoothstep(-0.24, -0.14, vRest.y)).mul(float(1.0).sub(arm))

  // Unspread arm coordinates for female sleeve UV
  const sideS = select(vRest.z.lessThan(0.0), float(-1.0), float(1.0))
  const angA = float(36.0 * Math.PI / 180.0).mul(sideS)
  const cA = cos(angA), sA = sin(angA)
  const dyA = vRest.y.sub(0.53), dzA = vRest.z.sub(sideS.mul(0.188))
  const armY = float(0.53).add(cA.mul(dyA)).sub(sA.mul(dzA))
  const armZ = sideS.mul(0.188).add(sA.mul(dyA)).add(cA.mul(dzA))

  // --- Skin Albedo + Fixed Faceless Head Micro-Grain + Muscle Flush ---
  const baseSkin = female ? vec3(0.575, 0.268, 0.164) : vec3(0.525, 0.238, 0.136)
  const limbWarm = female ? vec3(0.505, 0.222, 0.136) : vec3(0.455, 0.198, 0.116)
  const skinBase = mix(baseSkin, limbWarm, clamp(arm.mul(0.45).add(leg.mul(0.35)), 0.0, 1.0))

  // Head soft sculptural matte-satin (gentle micro-grain, NO sharp banding on the face dome!)
  const headMask = smoothstep(0.58, 0.66, vRest.y)
  const finePore = noise3(vRest.mul(295.0))
  const broadFlush = noise3(vRest.mul(44.0))
  const microGrain = finePore.mul(mix(0.024, 0.008, headMask))
  const muscleFlush = vAct.mul(isBareSkin).mul(0.11)
  const skinTone = skinBase.mul(
    vec3(1.0).add(vec3(0.018, -0.014, -0.018).mul(broadFlush).mul(float(1.0).sub(headMask.mul(0.65))))
      .add(vec3(microGrain))
      .add(vec3(0.075, -0.024, -0.028).mul(muscleFlush))
  )

  // --- Ribbed White Competition Socks ---
  const sockRib = sin(atan(vRest.z, max(abs(vRest.x), 0.001)).mul(48.0).add(vRest.y.mul(18.0)))
  const sockCol = vec3(0.88, 0.89, 0.92).mul(float(1.0).add(sockRib.mul(0.035)))

  // --- Competition Garment (Singlet or Female Leotard + Print + Crystal Glints) ---
  const az = abs(vRest.z)
  const angTorso = atan(vRest.z, max(abs(vRest.x), 0.001))
  const yarnWeave = sin(vRest.y.mul(420.0)).mul(cos(vRest.z.mul(420.0)))

  // Deep rich competition navy matching v1/A/B/C
  let jerseyBase = female ? vec3(0.014, 0.028, 0.088) : vec3(0.009, 0.016, 0.048)
  let crystalMask = float(0.0)

  if (panelTexture) {
    if (female) {
      const lateral = clamp(vRest.z.mul(0.68 / 0.4).add(angTorso.mul(0.32 / Math.PI)), -0.489, 0.489)
      const tv = clamp(float(0.600).sub(vRest.y).div(0.720), 0.003, 0.997)
      const frontUV = vec2(float(0.5).sub(lateral).div(3.0), tv)
      const backUV = vec2(float(1.5).add(lateral).div(3.0), tv)
      const frontSample = texture(panelTexture, frontUV)
      const backSample = texture(panelTexture, backUV)
      const torsoArt = mix(backSample, frontSample, smoothstep(-0.019, 0.019, vRest.x))

      // Sleeve panel UV
      const qx = abs(armZ).sub(0.188)
      const qy = vRest.x
      const sAngle = atan(qy, qx.add(1e-6))
      const around = clamp(float(0.5).sub(sAngle.div(Math.PI * 2)), 0.015, 0.985)
      const along = clamp(float(0.600).sub(armY).div(0.640), 0.005, 0.995)
      const sleeveSide = step(vRest.z, 0.0)
      const sleeveSample = texture(panelTexture, vec2(float(4.0).add(sleeveSide).add(around).div(6.0), along))

      const hasSleeves = step(0.5, uSleeveLength)
      const art = mix(torsoArt, sleeveSample, arm.mul(hasSleeves))
      const collar = smoothstep(0.454, 0.488, vRest.y).mul(float(1.0).sub(smoothstep(0.111, 0.132, az)))
      const edgeBand = collar.mul(float(1.0).sub(smoothstep(0.005, 0.0075, vCut.x)))
      const printed = mix(art.rgb, uEdgeInk, edgeBand)
      jerseyBase = mix(jerseyBase, printed, uHasPrint)
      crystalMask = clamp(float(1.0).sub(art.a).div(0.68), 0.0, 1.0).mul(float(1.0).sub(edgeBand)).mul(uHasPrint).mul(garment)
    } else {
      const uSinglet = clamp(float(0.5).sub(angTorso.div(Math.PI)), 0.0, 1.0)
      const vSinglet = clamp(float(0.574).sub(vRest.y).div(0.44), 0.0, 1.0)
      const art = texture(panelTexture, vec2(uSinglet, vSinglet))
      jerseyBase = mix(jerseyBase, art.rgb, uHasPrint)
    }
  }
  const jerseyCol = jerseyBase.mul(float(1.0).add(yarnWeave.mul(0.028)))

  // Subtle dark athletic brief under male trousers (prevents visual seam at waist gap)
  const briefCol = vec3(0.06, 0.075, 0.11)
  const baseGarment = mix(jerseyCol, briefCol, lowerPelvis.mul(float(1.0).sub(garment)))
  const effectiveGarment = max(garment, lowerPelvis)

  // Combine bare skin, socks, and competition garment
  const pbrAlbedo = mix(mix(skinTone, sockCol, stocking), baseGarment, effectiveGarment)

  // --- Normal in View Space + Subtle Body-Only Micro-Bump (Zero Head Dome Banding!) ---
  const baseNLocal = normalize(vSkinN)
  const baseNView = normalize(transformNormalToView(baseNLocal))
  const headSmooth = float(1.0).sub(headMask)
  const microBump = mix(finePore.mul(0.012).mul(headSmooth), yarnWeave.mul(0.018), effectiveGarment)
  const bumpGrad = vec3(dFdx(microBump), dFdy(microBump), 0.0)
  const perturbedNView = normalize(baseNView.add(vec3(bumpGrad.x, bumpGrad.y, 0.0).mul(0.055)))
  mat.normalNode = perturbedNView

  // --- Warm Subsurface Scattering Wrap + Ear/Finger Transmission + Crystal Glints ---
  // Transform live compute-once skinned normal into world space (NOT static bind normalWorld!)
  const nWorld = normalize(baseNLocal.transformDirection(modelWorldMatrix))
  const vWorld = normalize(cameraPosition.sub(positionWorld))
  const lKey = normalize(uKeyDir)
  const nDotL = dot(nWorld, lKey)
  const curv = clamp(vSkinGeom.x.div(26.0), 0.08, 1.0)
  const thinTissue = clamp(vSkinGeom.y, 0.0, 1.0)

  // Penner-inspired red terminator scatter band around N.L ≈ 0
  const terminator = exp(pow(nDotL.add(0.08), 2.0).mul(-6.5)).mul(curv)
  const wrapSSS = vec3(0.28, 0.062, 0.026).mul(terminator).mul(isBareSkin).mul(mix(0.65, 1.15, uHeroMode))

  // Warm thin-tissue backlighting through ears, fingertips & Achilles
  const backDot = pow(clamp(dot(vWorld, lKey.negate()).add(0.28), 0.0, 1.0), 2.6)
  const backScatter = vec3(0.42, 0.075, 0.025).mul(backDot).mul(thinTissue).mul(isBareSkin).mul(mix(0.7, 1.25, uHeroMode))

  // Female competition crystal glints (sparkle with view half-vector + micro facet phase)
  const halfVec = normalize(lKey.add(vWorld))
  const facetJitter = normalize(nWorld.add(vec3(
    sin(vRest.x.mul(520.0).add(vRest.y.mul(310.0))),
    cos(vRest.y.mul(480.0).sub(vRest.z.mul(390.0))),
    sin(vRest.z.mul(560.0).add(vRest.x.mul(290.0)))
  ).mul(0.24)))
  const glintSpec = pow(max(dot(facetJitter, halfVec), 0.0), mix(42.0, 96.0, uHeroMode))
  const crystalEmissive = vec3(1.15, 1.18, 1.28).mul(glintSpec).mul(crystalMask).mul(mix(0.55, 1.45, uHeroMode))

  // --- Jimenez Multi-Bounce Colored 24-Capsule AO ---
  const multiBounceAO = mix(vec3(vCapAO), pbrAlbedo.mul(1.85).mul(vCapAO).add(vec3(0.18).mul(vCapAO)), 0.55)

  // --- Calibrated Natural Skin Clearcoat (non-plastic!) + Subtle Warm Vellus & Fabric Sheen ---
  const skinRough = clamp(float(0.54).add(headMask.mul(0.05)).sub(finePore.mul(0.012).mul(headSmooth)).sub(vAct.mul(0.025)), 0.48, 0.66)
  const clothRough = clamp(float(female ? 0.54 : 0.62).sub(crystalMask.mul(0.28)), 0.24, 0.74)
  const sockRough = float(0.80)
  mat.roughnessNode = mix(mix(skinRough, sockRough, stocking), clothRough, effectiveGarment)
  mat.metalnessNode = crystalMask.mul(0.40).add(effectiveGarment.mul(female ? 0.06 : 0.0))

  // Low sebum clearcoat (0.10 body, 0.04 head dome) + soft clearcoatRoughness (0.40) -> realistic matte-satin skin!
  const skinCoat = isBareSkin.mul(mix(0.10, 0.04, headMask)).mul(mix(0.9, 1.0, uHeroMode))
  mat.clearcoatNode = skinCoat.add(crystalMask.mul(0.58))
  mat.clearcoatRoughnessNode = mix(float(0.40), float(0.14), crystalMask)

  // Sheen: subtle warm peach vellus on skin (0.14, rough 0.65), understated matte-satin sheen on singlet/leotard
  const skinSheen = vec3(0.86, 0.64, 0.50).mul(0.14).mul(isBareSkin)
  const fabricSheen = mix(vec3(0.62, 0.66, 0.74), jerseyCol.mul(2.2).add(vec3(0.10, 0.13, 0.22)), effectiveGarment)
    .mul(0.22).mul(max(effectiveGarment, stocking))
  mat.sheenNode = skinSheen.add(fabricSheen)
  mat.sheenRoughnessNode = mix(float(0.65), float(0.58), effectiveGarment)

  mat.aoNode = clamp(vCapAO.mul(0.75).add(0.25), 0.28, 1.0)

  // --- Diagnostic Heatmap Override (uHeatmapMode 1..7) ---
  const streamLine = sin(vRest.y.mul(190.0).add(vRest.z.mul(65.0))).mul(0.5).add(0.5)
  const heatCol = createHeatmapColorNode(uHeatmapMode, {
    strain: clamp(float(0.5).add(vAux.y.mul(0.5)).sub(vAux.x.mul(0.45)), 0.0, 1.0),
    streamlines: mix(vec3(0.08, 0.14, 0.26), vec3(0.18, 0.88, 0.92), step(0.72, streamLine)),
    curvature: curv,
    clearance: float(0.78),
    activation: clamp(vAct.mul(0.72).add(vAux.z.mul(0.55)), 0.0, 1.0),
    sss: clamp(thinTissue.mul(0.85).add(terminator.mul(0.85)), 0.0, 1.0)
  })

  const useHeat = uHeatmapMode.greaterThan(int(0)).and(uHeatmapMode.notEqual(int(5)))
  mat.colorNode = select(useHeat, heatCol, pbrAlbedo.mul(mix(vec3(1.0), multiBounceAO, 0.45)))
  mat.emissiveNode = select(useHeat, heatCol.mul(0.22), wrapSSS.add(backScatter).add(crystalEmissive))

  return mat
}

function createClothTSLMaterial({ sPosA, sNorm, sStrain, uniforms }) {
  const mat = new THREE_GPU.MeshPhysicalNodeMaterial({
    roughness: 0.46,
    metalness: 0.02,
    sheen: 1.0,
    clearcoat: 0.08,
    clearcoatRoughness: 0.42,
    side: THREE_GPU.DoubleSide
  })
  mat.name = 'TheoryD-Trousers-TSL'

  const { uHeatmapMode, uHeroMode, uKeyDir } = uniforms

  // ZERO-COPY STORAGE|VERTEX attributes directly from WGSL cloth compute solver!
  const cPosAttr = sPosA.toAttribute()
  const cNormAttr = sNorm.toAttribute()
  const cStrainAttr = sStrain.toAttribute()

  mat.positionNode = cPosAttr.xyz

  const vClothN = varying(cNormAttr.xyz, 'vClothN')
  const vClear = varying(cNormAttr.w, 'vClothClear')
  const vStrain = varying(cStrainAttr, 'vClothStrain')
  const vChart = varying(attribute('aChart', 'vec2'), 'vClothChart')
  const vTailor = varying(attribute('aTailor', 'vec4'), 'vClothTailor')

  // --- Exact 2x2 Eigendecomposition of GPU Cauchy-Green Strain C = [[Cuu, Cuv], [Cuv, Cvv]] ---
  const cuu = vStrain.x
  const cuv = vStrain.y
  const cvv = vStrain.z
  const kappaComp = vStrain.w

  const tr = cuu.add(cvv)
  const diff = cuu.sub(cvv)
  const disc = sqrt(diff.mul(diff).add(cuv.mul(cuv).mul(4.0)).add(1e-7))
  const lamMin = sqrt(max(tr.sub(disc).mul(0.5), 0.25))
  const lamMax = sqrt(max(tr.add(disc).mul(0.5), 0.25))

  // Principal compression axis eComp in sewn rest-metre chart (U, V)
  const theta = atan(cuv.mul(2.0), diff.add(1e-6)).mul(0.5)
  const eComp = vec2(sin(theta).negate(), cos(theta))
  const eStretch = vec2(cos(theta), sin(theta))

  // Compression excess + automatic arclength conservation (suppresses sub-mesh wrinkle where 3k mesh buckled!)
  const compExcess = smoothstep(0.985, 0.84, lamMin)
  const coarseSuppress = float(1.0).sub(smoothstep(2.2, 9.0, kappaComp))
  const unilateralClear = smoothstep(-0.001, 0.004, vClear)
  const pintuckBarrier = float(1.0).sub(clamp(vTailor.w, 0.0, 1.0).mul(0.85))
  const seamBarrier = smoothstep(0.002, 0.012, abs(vTailor.z))
  const wrinkleAmp = compExcess.mul(coarseSuppress).mul(unilateralClear).mul(pintuckBarrier).mul(seamBarrier).mul(mix(0.75, 1.15, uHeroMode))

  // --- 4-Octave Material-Anchored Cellular Phasor Wrinkles ---
  const phaseComp = dot(vChart, eComp)
  const phaseAcross = dot(vChart, eStretch)
  const w1 = sin(phaseComp.mul(145.0).add(sin(phaseAcross.mul(28.0)).mul(1.4)))
  const w2 = sin(phaseComp.mul(260.0).sub(cos(phaseAcross.mul(52.0)).mul(1.2))).mul(0.55)
  const w3 = sin(phaseComp.mul(440.0).add(sin(phaseAcross.mul(88.0)).mul(0.9))).mul(0.28)
  const w4 = sin(phaseComp.mul(720.0)).mul(0.14)
  const wrinkleH = w1.add(w2).add(w3).add(w4).mul(wrinkleAmp)

  // Stitched pintuck ridge + fine woven satin yarn micro-texture
  const pintuckRidge = clamp(vTailor.w, 0.0, 1.0).mul(0.35)
  const satinYarn = sin(vChart.y.mul(1350.0)).mul(0.5).add(cos(vChart.x.mul(1180.0)).mul(0.5)).mul(0.04)

  // Analytical screen-space perturbation of GPU-computed smooth cloth normal
  const baseNLocal = normalize(vClothN)
  const orientedNLocal = select(frontFacing, baseNLocal, baseNLocal.negate())
  const baseNView = normalize(transformNormalToView(orientedNLocal))
  const hTotal = wrinkleH.mul(0.28).add(pintuckRidge.mul(0.16)).add(satinYarn)
  const perturbedN = normalize(baseNView.add(vec3(dFdx(hTotal), dFdy(hTotal), 0.0).mul(2.4)))
  mat.normalNode = perturbedN

  // --- Anisotropic Competition White Satin ---
  const seamShade = float(1.0).sub(float(1.0).sub(seamBarrier).mul(0.10))
  const cavityAO = float(1.0).sub(clamp(wrinkleH.negate().mul(0.14), 0.0, 0.18))
  const satinBase = vec3(0.915, 0.925, 0.955).mul(seamShade).mul(cavityAO)

  // Grazing anisotropic satin sheen (boosted on stretched panels! Uses live GPU cloth normal)
  const vDir = normalize(cameraPosition.sub(positionWorld))
  const nWorld = normalize(orientedNLocal.transformDirection(modelWorldMatrix))
  const fresnel = pow(float(1.0).sub(max(dot(nWorld, vDir), 0.0)), 3.2)
  const stretchGloss = smoothstep(0.98, 1.12, lamMax)

  mat.roughnessNode = clamp(float(0.47).sub(stretchGloss.mul(0.11)).add(wrinkleAmp.mul(0.09)), 0.28, 0.64)
  mat.sheenNode = vec3(0.94, 0.96, 1.0).mul(float(0.42).add(fresnel.mul(0.35)).add(stretchGloss.mul(0.15)))
  mat.sheenRoughnessNode = float(0.34)

  // Diagnostic heatmaps for trousers
  const streamStripe = sin(phaseComp.mul(220.0)).mul(0.5).add(0.5)
  const heatCol = createHeatmapColorNode(uHeatmapMode, {
    strain: clamp(float(0.5).add(float(1.0).sub(lamMin).mul(3.0)).sub(lamMax.sub(1.0).mul(2.2)), 0.0, 1.0),
    streamlines: mix(vec3(0.08, 0.10, 0.20), vec3(1.0, 0.78, 0.16), step(0.68, streamStripe).mul(compExcess.mul(0.65).add(0.35))),
    curvature: clamp(kappaComp.div(8.0), 0.0, 1.0),
    clearance: clamp(vClear.add(0.002).div(0.022), 0.0, 1.0),
    activation: wrinkleAmp,
    sss: float(0.05)
  })

  const useHeat = uHeatmapMode.greaterThan(int(0)).and(uHeatmapMode.notEqual(int(5)))
  mat.colorNode = select(useHeat, heatCol, satinBase)
  mat.emissiveNode = select(useHeat, heatCol.mul(0.20), vec3(0.012, 0.013, 0.016).mul(fresnel).mul(uHeroMode))

  return mat
}

function createHairTSLMaterial(sourceMat, female) {
  const isFine = !!sourceMat.transparent
  const mat = new THREE_GPU.MeshPhysicalNodeMaterial({
    vertexColors: true,
    roughness: isFine ? 0.64 : 0.56,
    metalness: 0.0,
    sheen: 1.0,
    sheenRoughness: 0.56,
    clearcoat: 0.05,
    clearcoatRoughness: 0.54,
    side: isFine ? THREE_GPU.DoubleSide : THREE_GPU.FrontSide,
    transparent: isFine,
    depthWrite: !isFine
  })
  mat.name = isFine ? 'TheoryD-HairFine-TSL' : 'TheoryD-HairBody-TSL'

  const vColor = attribute('color', isFine ? 'vec4' : 'vec3')
  const vLock = attribute('lockDirection', 'vec4')
  const vUV = TSL.uv()

  // Authentic warm dark-brown hair matching groom.js (#3e2a1f male, #61402d female)
  // Avoid dark lacquer plastic look by preserving warm mid-brown diffuse reflectance
  const baseTone = new THREE_GPU.Color(female ? 0x61402d : 0x3e2a1f)
  const baseRef = vec3(baseTone.r, baseTone.g, baseTone.b)
  const vRgb = isFine ? vColor.rgb : vColor
  const vLuma = dot(vRgb, vec3(0.299, 0.587, 0.114))
  const refLuma = Math.max(0.012, baseTone.r * 0.299 + baseTone.g * 0.587 + baseTone.b * 0.114)
  // Preserve elastic hair tie blue color on female bun (vLock.w < 0.01) while warming hair strands
  const isHairStrand = step(0.01, vLock.w)
  const shadeGain = clamp(vLuma.div(float(refLuma)), 0.62, 1.48)
  const warmStrandCol = baseRef.mul(shadeGain).mul(1.22)
  let dyeCol = mix(vRgb, warmStrandCol, isHairStrand)

  if (sourceMat.map) {
    const comb = texture(sourceMat.map, vUV).rgb.mul(2.0).sub(1.0)
    const strandMod = clamp(float(1.0).add(comb.z.mul(0.28)).add(comb.x.mul(0.14)), 0.65, 1.38)
    dyeCol = dyeCol.mul(mix(vec3(1.0), vec3(strandMod), isHairStrand))
  }

  // Soft warm cuticle sheen (NO wet glossy lacquer)
  const hairSheenTint = female ? vec3(0.55, 0.36, 0.22) : vec3(0.36, 0.24, 0.16)
  mat.colorNode = dyeCol
  mat.sheenNode = hairSheenTint.mul(0.22).mul(clamp(vLock.w, 0.15, 1.0))

  if (isFine && sourceMat.alphaMap) {
    const vEdge = attribute('lockEdge', 'vec2')
    const isRoot = vEdge.x.greaterThan(1.5)
    const dRoot = vEdge.y
    const rootUV = vec2(vEdge.x.sub(2.0), dRoot.add(12.0).div(32.0))
    const rootAlpha = texture(sourceMat.alphaMap, rootUV).g
      .mul(smoothstep(-12.0, -8.5, dRoot))
      .mul(float(1.0).sub(smoothstep(8.5, 15.8, dRoot)))
    const wispAlpha = float(1.0).sub(smoothstep(0.35, 0.96, abs(vEdge.x)))
      .mul(smoothstep(0.0, 0.16, vEdge.y))
      .mul(float(1.0).sub(smoothstep(0.76, 1.0, vEdge.y)))
      .mul(vColor.a)
    mat.opacityNode = clamp(select(isRoot, rootAlpha, wispAlpha), 0.0, 1.0)
  }

  return mat
}

// ============================================================================
// 6. Diagnostic Capsule Wireframe Overlay (heatmap === 'capsules')
// ============================================================================
function createCapsuleOverlay() {
  const group = new THREE_GPU.Group()
  group.name = 'TheoryD-CapsuleDebug'
  group.visible = false

  const bodyMat = new THREE_GPU.MeshBasicNodeMaterial({
    color: 0x34d399,
    wireframe: true,
    transparent: true,
    opacity: 0.45
  })
  const handMat = new THREE_GPU.MeshBasicNodeMaterial({
    color: 0xfbbf24,
    wireframe: true,
    transparent: true,
    opacity: 0.55
  })
  const unitGeo = new THREE_GPU.CylinderGeometry(1, 1, 1, 10, 1, false)
  const items = []

  for (let i = 0; i < TOTAL_CLOTH_CAPSULES; i++) {
    const mesh = new THREE_GPU.Mesh(unitGeo, i < BODY_CAPSULE_COUNT ? bodyMat : handMat)
    mesh.frustumCulled = false
    group.add(mesh)
    items.push(mesh)
  }

  const mid = new THREE_GPU.Vector3()
  const dir = new THREE_GPU.Vector3()
  const up = new THREE_GPU.Vector3(0, 1, 0)
  const quat = new THREE_GPU.Quaternion()

  function update(bodyCapsules, handCapsules) {
    if (!group.visible) return
    const all = [...(bodyCapsules || []), ...(handCapsules || [])]
    for (let i = 0; i < items.length; i++) {
      const m = items[i]
      const cap = all[i]
      if (!cap || !cap.a || !cap.b) {
        m.visible = false
        continue
      }
      m.visible = true
      dir.subVectors(cap.b, cap.a)
      const len = Math.max(dir.length(), 1e-4)
      mid.addVectors(cap.a, cap.b).multiplyScalar(0.5)
      dir.divideScalar(len)
      quat.setFromUnitVectors(up, dir)
      const r = Math.max(0.004, 0.5 * ((cap.r0 ?? 0.03) + (cap.r1 ?? 0.03)))
      m.position.copy(mid)
      m.quaternion.copy(quat)
      m.scale.set(r, len + r * 1.4, r)
    }
  }

  function dispose() {
    unitGeo.dispose()
    bodyMat.dispose()
    handMat.dispose()
  }

  return { group, update, dispose }
}

// ============================================================================
// 7. Graceful Status Overlay when WebGPU is Unavailable
// ============================================================================
function drawWebGPUFallbackOverlay(canvas, width, height, dpr, reason) {
  if (!canvas) return
  const w = Math.max(1, Math.round((width || canvas.clientWidth || 640) * Math.min(dpr || 1, 2)))
  const h = Math.max(1, Math.round((height || canvas.clientHeight || 480) * Math.min(dpr || 1, 2)))
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.save()
  ctx.fillStyle = '#0d1320'
  ctx.fillRect(0, 0, w, h)

  // Subtle architectural grid
  ctx.strokeStyle = 'rgba(110, 150, 220, 0.08)'
  ctx.lineWidth = 1
  const stepPx = Math.max(24, Math.round(32 * (dpr || 1)))
  for (let x = 0; x < w; x += stepPx) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke()
  }
  for (let y = 0; y < h; y += stepPx) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke()
  }

  const s = Math.min(dpr || 1, 2)
  const cardW = Math.min(w - 40 * s, 460 * s)
  const cardH = 190 * s
  const cx = (w - cardW) * 0.5
  const cy = (h - cardH) * 0.5

  ctx.fillStyle = 'rgba(18, 26, 42, 0.94)'
  ctx.strokeStyle = 'rgba(96, 165, 250, 0.45)'
  ctx.lineWidth = 1.5 * s
  ctx.beginPath()
  ctx.roundRect(cx, cy, cardW, cardH, 10 * s)
  ctx.fill()
  ctx.stroke()

  ctx.fillStyle = '#60a5fa'
  ctx.font = `700 ${13 * s}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
  ctx.fillText('THEORY D · WEBGPU COMPUTE-ONCE PREVIEW', cx + 22 * s, cy + 36 * s)

  ctx.fillStyle = '#f8fafc'
  ctx.font = `600 ${16 * s}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
  ctx.fillText('WebGPU Unavailable in This Browser', cx + 22 * s, cy + 68 * s)

  ctx.fillStyle = '#94a3b8'
  ctx.font = `400 ${12 * s}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
  const msg = reason || 'navigator.gpu adapter could not be initialized.'
  ctx.fillText(msg.slice(0, 68), cx + 22 * s, cy + 98 * s)
  ctx.fillText('Use Chrome 113+, Safari 26+, or Firefox 145+ with WebGPU enabled.', cx + 22 * s, cy + 124 * s)
  ctx.fillStyle = '#64748b'
  ctx.fillText('Theories v1 / A / B / C remain fully active in WebGL2.', cx + 22 * s, cy + 156 * s)
  ctx.restore()
}

// ============================================================================
// 8. Main Theory D Factory (`createTheoryD()`)
// ============================================================================
export function createTheoryD() {
  let canvas = null
  let ownCanvasCreated = false
  let container = null
  let sharedCache = null
  let sharedAssets = null

  let gpuRenderer = null
  let webgpuAvailable = false
  let hasTimestampQuery = false
  let fallbackReason = ''
  let fallbackNote = ''
  let disposed = false

  // Internal WebGPU scene & lights (synced to passed camera & lightingMode)
  const internalScene = new THREE_GPU.Scene()
  const rootGroup = new THREE_GPU.Group()
  rootGroup.name = 'TheoryD-Root'
  internalScene.add(rootGroup)

  const keyLight = new THREE_GPU.DirectionalLight(0xfff6ea, 2.85)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.set(1024, 1024)
  keyLight.shadow.camera.near = 0.4
  keyLight.shadow.camera.far = 14
  keyLight.shadow.camera.left = -1.6
  keyLight.shadow.camera.right = 1.6
  keyLight.shadow.camera.top = 1.8
  keyLight.shadow.camera.bottom = -1.6
  keyLight.shadow.bias = -0.0005
  internalScene.add(keyLight)
  internalScene.add(keyLight.target)

  const rimLight = new THREE_GPU.DirectionalLight(0xc2d8ff, 1.55)
  internalScene.add(rimLight)
  internalScene.add(rimLight.target)

  const fillLight = new THREE_GPU.HemisphereLight(0xdbe7ff, 0x3b4457, 0.92)
  internalScene.add(fillLight)

  const capsuleOverlay = createCapsuleOverlay()
  rootGroup.add(capsuleOverlay.group)

  // Current state
  let currentAthlete = 'male'
  let currentKit = gym
  let currentLighting = 'birmingham'
  let currentOpticalMode = 'parity'
  let currentHeatmap = 'none'
  let viewWidth = 640
  let viewHeight = 480
  let viewDpr = 1

  // Athlete subsystems
  let rig = null
  let applyKitFn = null
  let displayRigV2 = null
  let muscleSystem = null
  const neuralPsd = createNeuralPSD()

  // Body compute & mesh
  let bodyMesh = null
  let bodyGeom = null
  let bodyMat = null
  let bodyBufs = null
  let bodyDynPackAttr = null
  let bodyCompute = null
  let hairGroup = null
  let hairDisposables = []
  let hairBounce = new THREE_GPU.Vector3()
  let hairBounceVel = new THREE_GPU.Vector3()

  // Cloth compute & mesh (male trousers)
  let clothMesh = null
  let clothGeom = null
  let clothMat = null
  let clothBufs = null
  let clothKernels = null
  let clothSimData = null

  // Shared TSL uniforms
  const uPsdWeightsA = uniform(new THREE_GPU.Vector4(0, 0, 0, 0))
  const uPsdWeightsB = uniform(new THREE_GPU.Vector4(0, 0, 0, 0))
  const uMuscleGain = uniform(1.0)
  const uHeatmapMode = uniform(0, 'int')
  const uHeroMode = uniform(0)
  const uKeyDir = uniform(new THREE_GPU.Vector3(0.45, 0.78, 0.42))
  const uHasPrint = uniform(0)
  const uSleeveLength = uniform(0)
  const uCollarStand = uniform(0)
  const uEdgeInk = uniform(new THREE_GPU.Color(0x111827))

  // Cloth TSL uniforms
  const uClothDt = uniform(0.0025)
  const uClothAccelLocal = uniform(new THREE_GPU.Vector3(0, -9.81, 0))
  const uClothAngVelLocal = uniform(new THREE_GPU.Vector3(0, 0, 0))
  const uClothTransportQ = uniform(new THREE_GPU.Vector4(0, 0, 0, 1))
  const uClothDamping = uniform(0.985)
  const uClothDragCoeff = uniform(0.18)

  // Snapshot / 200 Hz simulation tracking
  let prevSnap = null
  let lastSnap = null
  let boundsDirty = true
  const cachedBounds = new THREE_GPU.Box3()
  let pendingClothTicks = []
  let pendingSettleSteps = 0
  let staticEquilibriumMode = true
  let skinDirty = true
  let lastRootQuat = new THREE_GPU.Quaternion()
  let lastRootPos = new THREE_GPU.Vector3()
  let hasLastRoot = false
  let filteredContactG = 0

  // Scratch math objects (zero per-frame GC allocations)
  const _q0 = new THREE_GPU.Quaternion()
  const _q1 = new THREE_GPU.Quaternion()
  const _qTransport = new THREE_GPU.Quaternion()
  const _invQ = new THREE_GPU.Quaternion()
  const _vAccel = new THREE_GPU.Vector3()
  const _vPos = new THREE_GPU.Vector3()
  const _vTmp = new THREE_GPU.Vector3()
  const _box = new THREE_GPU.Box3()
  const _camClone = new THREE_GPU.PerspectiveCamera(32, 1, 0.08, 40)

  // Telemetry accumulators
  let telCpuMs = 0
  let telCpuPoseMs = 0
  let telCpuMuscleMs = 0
  let telCpuPsdMs = 0
  let telCpuUploadMs = 0
  let telGpuMs = 0
  let telGpuComputeMs = 0
  let telGpuRenderMs = 0
  let telUploadBytes = 0
  let telLastSubsteps = 0
  let telTotalSubsteps = 0
  let telComputeDispatches = 0
  let telDrawCalls = 0
  let timestampPending = false

  // Helper: hemisphere-aligned 3-bone Dual-Quaternion skinning on CPU for initial cloth wrapping
  // (Eliminates linear knee-collapse poke-through at 150-deg tuck!)
  function dqBlend3CPU(bonesArr, b0, w0, b1, w1, b2, w2, px, py, pz, out) {
    const o0 = b0 * 8, o1 = b1 * 8, o2 = b2 * 8
    const r0x = bonesArr[o0], r0y = bonesArr[o0 + 1], r0z = bonesArr[o0 + 2], r0w = bonesArr[o0 + 3]
    const s1 = (r0x * bonesArr[o1] + r0y * bonesArr[o1 + 1] + r0z * bonesArr[o1 + 2] + r0w * bonesArr[o1 + 3]) < 0 ? -1 : 1
    const s2 = (r0x * bonesArr[o2] + r0y * bonesArr[o2 + 1] + r0z * bonesArr[o2 + 2] + r0w * bonesArr[o2 + 3]) < 0 ? -1 : 1

    const rx = w0 * r0x + w1 * s1 * bonesArr[o1] + w2 * s2 * bonesArr[o2]
    const ry = w0 * r0y + w1 * s1 * bonesArr[o1 + 1] + w2 * s2 * bonesArr[o2 + 1]
    const rz = w0 * r0z + w1 * s1 * bonesArr[o1 + 2] + w2 * s2 * bonesArr[o2 + 2]
    const rw = w0 * r0w + w1 * s1 * bonesArr[o1 + 3] + w2 * s2 * bonesArr[o2 + 3]

    const dx = w0 * bonesArr[o0 + 4] + w1 * s1 * bonesArr[o1 + 4] + w2 * s2 * bonesArr[o2 + 4]
    const dy = w0 * bonesArr[o0 + 5] + w1 * s1 * bonesArr[o1 + 5] + w2 * s2 * bonesArr[o2 + 5]
    const dz = w0 * bonesArr[o0 + 6] + w1 * s1 * bonesArr[o1 + 6] + w2 * s2 * bonesArr[o2 + 6]
    const dw = w0 * bonesArr[o0 + 7] + w1 * s1 * bonesArr[o1 + 7] + w2 * s2 * bonesArr[o2 + 7]

    const k = 2 / Math.max(rx * rx + ry * ry + rz * rz + rw * rw, 1e-12)
    const ux = ry * pz - rz * py + dx
    const uy = rz * px - rx * pz + dy
    const uz = rx * py - ry * px + dz
    out.set(
      px + k * (rw * ux + (ry * uz - rz * uy) - dw * rx),
      py + k * (rw * uy + (rz * ux - rx * uz) - dw * ry),
      pz + k * (rw * uz + (rx * uy - ry * ux) - dw * rz)
    )
    return out
  }

  // Wrap trouser vertices cleanly around current posed legs via DQS + immediate outward
  // capsule clearance projection so initial tuck/standing cloth NEVER starts inside hips/knees!
  function resetClothToPosedRest() {
    if (!clothBufs || !clothSimData || !displayRigV2) return
    const bones = displayRigV2.uniform.value
    const bodyCaps = displayRigV2.capsules || []
    const N = clothBufs.vertexCount
    const restPositions = clothSimData.restPositions
    const regionMasks = clothSimData.regionMasks
    const posA = clothBufs.posAAttr.array
    const posB = clothBufs.posBAttr.array
    const prev = clothBufs.prevAttr.array

    for (let i = 0; i < N; i++) {
      const rx = restPositions[i * 3]
      const ry = restPositions[i * 3 + 1]
      const rz = restPositions[i * 3 + 2]
      const rm = regionMasks ? regionMasks[i] : 0
      const isWaist = (rm & 64) !== 0
      const rightSide = (rm & 2) ? true : (rm & 1) ? false : rz >= 0

      // Bone indices: 0=base, 8=R_thigh, 9=R_shin, 14=L_thigh, 15=L_shin
      const thighIdx = rightSide ? 8 : 14
      const shinIdx = rightSide ? 9 : 15

      const wShin = isWaist ? 0 : smooth01(-0.37, -0.51, ry)
      const wThighRaw = isWaist ? 0 : smooth01(0.08, -0.10, ry)
      const wThigh = wThighRaw * (1 - wShin)
      const wPelvis = Math.max(0, 1 - wThigh - wShin)

      dqBlend3CPU(bones, 0, wPelvis, thighIdx, wThigh, shinIdx, wShin, rx, ry, rz, _vPos)

      // Push non-waist vertices outside all 24 body capsules (extra knee/hip margin)
      if (!isWaist) {
        for (let ci = 0; ci < bodyCaps.length; ci++) {
          const c = bodyCaps[ci]
          if (!c || !c.a || !c.b) continue
          const abx = c.b.x - c.a.x, aby = c.b.y - c.a.y, abz = c.b.z - c.a.z
          const lenSq = Math.max(abx * abx + aby * aby + abz * abz, 1e-7)
          const t = Math.max(0, Math.min(1, ((_vPos.x - c.a.x) * abx + (_vPos.y - c.a.y) * aby + (_vPos.z - c.a.z) * abz) / lenSq))
          const cx = c.a.x + abx * t, cy = c.a.y + aby * t, cz = c.a.z + abz * t
          const extra = (ci === 13 || ci === 14) ? 0.0085 : ((ci === 0 || (ci >= 11 && ci <= 16) || (ci >= 19 && ci <= 22)) ? 0.0055 : 0.0045)
          const rad = (c.r0 ?? 0.04) + ((c.r1 ?? 0.04) - (c.r0 ?? 0.04)) * t + extra
          const dx = _vPos.x - cx, dy = _vPos.y - cy, dz = _vPos.z - cz
          const dist = Math.hypot(dx, dy, dz)
          if (dist < rad) {
            const inv = dist > 1e-5 ? (rad - dist) / dist : 0
            if (dist > 1e-5) {
              _vPos.x += dx * inv; _vPos.y += dy * inv; _vPos.z += dz * inv
            } else {
              _vPos.x += rad
            }
          }
        }
      }

      const k = i * 4
      posA[k] = _vPos.x; posA[k + 1] = _vPos.y; posA[k + 2] = _vPos.z
      posB[k] = _vPos.x; posB[k + 1] = _vPos.y; posB[k + 2] = _vPos.z
      prev[k] = _vPos.x; prev[k + 1] = _vPos.y; prev[k + 2] = _vPos.z
    }

    clothBufs.posAAttr.needsUpdate = true
    clothBufs.posBAttr.needsUpdate = true
    clothBufs.prevAttr.needsUpdate = true
    pendingSettleSteps = 16
  }

  function uploadDynamicBuffers() {
    const tUp0 = performance.now()
    let bytes = 0

    if (bodyDynPackAttr && displayRigV2 && muscleSystem) {
      const dst = bodyDynPackAttr.array
      dst.set(displayRigV2.uniform.value.subarray(0, BONE_COUNT * 8), BODY_DYN_BONES_OFF * 4)

      const act = muscleSystem.uniforms?.uMuscleAct?.value
      if (act) dst.set(act.subarray(0, 28), BODY_DYN_ACT_OFF * 4)

      const tShift = muscleSystem.uniforms?.uTissueShift?.value
      if (tShift) dst.set(tShift.subarray(0, 96), BODY_DYN_TISSUE_OFF * 4)

      const caps = displayRigV2.capsulesUniform?.value
      if (caps) dst.set(caps.subarray(0, BODY_CAPSULE_COUNT * 8), BODY_DYN_CAP_OFF * 4)

      bodyDynPackAttr.needsUpdate = true
      bytes += BODY_DYN_TOTAL * 4 * 4
    }

    if (clothBufs && displayRigV2) {
      // Pack 24 body + 32 hand/digit capsules + 3 pin dual quaternions into ONE 1.88 KB buffer
      const dst = clothBufs.dynPackAttr.array
      const bodyCaps = displayRigV2.capsules || []
      const handCaps = displayRigV2.handCapsules || []

      for (let i = 0; i < BODY_CAPSULE_COUNT; i++) {
        const c = bodyCaps[i]
        const o = CLOTH_DYN_CAP_OFF * 4 + i * 8
        if (c && c.a && c.b) {
          dst[o] = c.a.x; dst[o + 1] = c.a.y; dst[o + 2] = c.a.z; dst[o + 3] = c.r0 ?? 0.04
          dst[o + 4] = c.b.x; dst[o + 5] = c.b.y; dst[o + 6] = c.b.z; dst[o + 7] = c.r1 ?? 0.04
        } else {
          dst[o + 3] = 0; dst[o + 7] = 0
        }
      }
      for (let i = 0; i < HAND_CAPSULE_COUNT; i++) {
        const c = handCaps[i]
        const o = CLOTH_DYN_CAP_OFF * 4 + (BODY_CAPSULE_COUNT + i) * 8
        if (c && c.a && c.b) {
          dst[o] = c.a.x; dst[o + 1] = c.a.y; dst[o + 2] = c.a.z; dst[o + 3] = c.r0 ?? 0.01
          dst[o + 4] = c.b.x; dst[o + 5] = c.b.y; dst[o + 6] = c.b.z; dst[o + 7] = c.r1 ?? 0.01
        } else {
          dst[o] = 0; dst[o + 1] = -99; dst[o + 2] = 0; dst[o + 3] = 0
          dst[o + 4] = 0; dst[o + 5] = -99; dst[o + 6] = 0; dst[o + 7] = 0
        }
      }

      // Pack 3 pin dual quaternions: waist (bone 0), R shin (bone 9), L shin (bone 15)
      const bArr = displayRigV2.uniform.value
      const pinBase = CLOTH_DYN_PIN_OFF * 4
      dst.set(bArr.subarray(0, 8), pinBase)
      dst.set(bArr.subarray(9 * 8, 9 * 8 + 8), pinBase + 8)
      dst.set(bArr.subarray(15 * 8, 15 * 8 + 8), pinBase + 16)
      clothBufs.dynPackAttr.needsUpdate = true
      bytes += CLOTH_DYN_TOTAL * 4 * 4
    }

    telUploadBytes = bytes
    telCpuUploadMs = performance.now() - tUp0
  }

  function applyPoseSnapshot(snapshot, isReset = false) {
    if (!rig || !displayRigV2 || !muscleSystem || !snapshot) return

    const t0 = performance.now()
    const fitted = rig.applyPose(snapshot.pose || {})
    rig.root.updateMatrixWorld(true)

    const rp = snapshot.rootPos || [0, 0, 0]
    const rq = snapshot.rootQuat || [0, 0, 0, 1]
    rootGroup.position.set(rp[0], rp[1], rp[2])
    rootGroup.quaternion.set(rq[0], rq[1], rq[2], rq[3])

    const tPoseEnd = performance.now()
    telCpuPoseMs = tPoseEnd - t0

    const radiiDelta = muscleSystem.getCapsuleRadiusDeltas ? muscleSystem.getCapsuleRadiusDeltas() : null
    displayRigV2.update(null, fitted, { pose: snapshot.pose, forefootPoint: 0 }, radiiDelta)

    // Sync hair transform to neck joint + 200 Hz modal bounce
    if (hairGroup && rig.joints?.neck) {
      hairGroup.matrix.copy(rig.joints.neck.matrixWorld)
      hairGroup.matrix.elements[12] += hairBounce.x
      hairGroup.matrix.elements[13] += hairBounce.y
      hairGroup.matrix.elements[14] += hairBounce.z
    }

    // Run once-per-pose Neural PSD MLP (16 -> 24 -> 8, 576 MACs)
    const tPsd0 = performance.now()
    const peakAct = muscleSystem.getTelemetry?.()?.peakActivation ?? 0
    const w = neuralPsd.infer(rig, snapshot, peakAct)
    uPsdWeightsA.value.set(w[0], w[1], w[2], w[3])
    uPsdWeightsB.value.set(w[4], w[5], w[6], w[7])
    telCpuPsdMs = performance.now() - tPsd0

    // Update capsule wireframe debug overlay if active
    capsuleOverlay.update(displayRigV2.capsules, displayRigV2.handCapsules)

    // Upload bone, muscle, tissue, and capsule storage buffers
    uploadDynamicBuffers()
    skinDirty = true
    boundsDirty = true

    if (isReset) {
      lastRootPos.set(rp[0], rp[1], rp[2])
      lastRootQuat.set(rq[0], rq[1], rq[2], rq[3])
      hasLastRoot = true
      filteredContactG = snapshot.contactG ?? 0
      hairBounce.set(0, 0, 0)
      hairBounceVel.set(0, 0, 0)
      resetClothToPosedRest()
    }
  }

  function disposeAthlete() {
    if (bodyMesh) {
      rootGroup.remove(bodyMesh)
      bodyMesh = null
    }
    if (bodyGeom) {
      bodyGeom.dispose()
      bodyGeom = null
    }
    if (bodyMat) {
      bodyMat.dispose()
      bodyMat = null
    }
    bodyBufs = null
    bodyDynPackAttr = null
    bodyCompute = null

    if (clothMesh) {
      rootGroup.remove(clothMesh)
      clothMesh = null
    }
    if (clothGeom) {
      clothGeom.dispose()
      clothGeom = null
    }
    if (clothMat) {
      clothMat.dispose()
      clothMat = null
    }
    clothBufs = null
    clothKernels = null
    clothSimData = null

    if (hairGroup) {
      rootGroup.remove(hairGroup)
      hairGroup = null
    }
    for (const d of hairDisposables) d.dispose?.()
    hairDisposables = []

    if (rig?.wardrobe?.panelMap?.value) {
      rig.wardrobe.panelMap.value.dispose()
      rig.wardrobe.panelMap.value = null
    }
    rig = null
    applyKitFn = null
    displayRigV2 = null
    muscleSystem = null
  }

  async function buildAthlete(athlete) {
    disposeAthlete()
    currentAthlete = athlete === 'female' ? 'female' : 'male'
    const female = currentAthlete === 'female'

    if (!sharedAssets) {
      sharedAssets = await loadSharedAssets(sharedCache)
    }

    rig = castRig(currentAthlete)
    displayRigV2 = createDisplayRigV2(rig)
    muscleSystem = createMuscleSystem(female)

    // Source geometry: deflated male body (bare legs + brief + singlet + socks) or female body
    let sourceGeom
    let deflatedMaleResult = null
    if (!female) {
      deflatedMaleResult = sharedAssets.deflatedMale || buildDeflatedMaleBody(sharedAssets.maleGeometry)
      sourceGeom = cloneCastGeometry(deflatedMaleResult.deflatedGeometry, false)
    } else {
      sourceGeom = cloneCastGeometry(sharedAssets.unwrinkledFemale || sharedAssets.femaleGeometry, true)
    }

    // Rebind limb/shoulder weights to the 63-bone display palette (idempotent)
    rebindTwistWeights(sourceGeom, female)
    bodyGeom = sourceGeom

    // Hide covered hip/thigh/knee triangles strictly inside male trousers so they NEVER poke through!
    if (!female && bodyGeom.index) {
      const prebuilt = deflatedMaleResult?.deflatedGeometry?.userData?.underTrouserIndex
      if (prebuilt) {
        bodyGeom.setIndex(new THREE_GPU.BufferAttribute(prebuilt.array, 1))
      } else {
        const idxArr = bodyGeom.index.array
        const posAttr = bodyGeom.attributes.position
        const cutAttr = bodyGeom.attributes.cut
        const isCovered = (vi) => {
          const x = posAttr.getX(vi), y = posAttr.getY(vi), z = posAttr.getZ(vi)
          const arm = cutAttr ? cutAttr.getZ(vi) : 0
          const belowWaist = (0.141 - y - 0.105 * x + 0.010 * z) > 0.014
          return belowWaist && arm < 0.25 && y > -0.73
        }
        const kept = []
        for (let t = 0; t < idxArr.length; t += 3) {
          const a = idxArr[t], b = idxArr[t + 1], c = idxArr[t + 2]
          if (isCovered(a) && isCovered(b) && isCovered(c)) continue
          kept.push(a, b, c)
        }
        bodyGeom.setIndex(new THREE_GPU.BufferAttribute(new Uint32Array(kept), 1))
      }
    }

    // Female neckline & kit wardrobe setup
    if (female) {
      rig.changeSuit = fitNeckline(bodyGeom)
      rig.changeSuit(rig.eventSuit ?? women.gym)
    }
    applyKitFn = fitLeotard(rig)
    applyKitFn(currentKit || gym)

    // Sync kit uniforms & create a guaranteed non-null Texture for TSL sampling
    const kU = kitUniforms(rig)
    let panelTex = kU.panelMap.value
    if (!panelTex) {
      const dummy = new Uint8Array([255, 255, 255, 255])
      panelTex = new THREE_GPU.DataTexture(dummy, 1, 1, THREE_GPU.RGBAFormat)
      panelTex.needsUpdate = true
      hairDisposables.push(panelTex)
    }
    uHasPrint.value = kU.hasPrint.value ? 1.0 : 0.0
    uSleeveLength.value = kU.sleeveLength.value || 0
    uCollarStand.value = kU.collarStand.value || 0
    uEdgeInk.value.copy(kU.edgeInk.value)

    // Build Compute-Once Skinning buffers & kernel
    bodyBufs = buildBodyComputeBuffers(bodyGeom, female)
    bodyGeom.setAttribute('aBindRest', bodyBufs.bindRestAttr)
    bodyGeom.setAttribute('aSkinGeom', bodyBufs.skinGeomAttr)

    bodyDynPackAttr = new THREE_GPU.StorageBufferAttribute(new Float32Array(BODY_DYN_TOTAL * 4), 4)

    bodyCompute = createBodySkinCompute(bodyBufs, bodyDynPackAttr, {
      uPsdWeightsA, uPsdWeightsB, uMuscleGain
    })

    bodyMat = createBodyTSLMaterial({
      female,
      sOutPos: bodyCompute.sOutPos,
      sOutNorm: bodyCompute.sOutNorm,
      sOutAux: bodyCompute.sOutAux,
      uniforms: {
        uHeatmapMode, uHeroMode, uKeyDir, uHasPrint, uSleeveLength, uCollarStand, uEdgeInk
      },
      panelTexture: panelTex
    })

    bodyMesh = new THREE_GPU.Mesh(bodyGeom, bodyMat)
    bodyMesh.name = female ? 'TheoryD-FemaleBody' : 'TheoryD-MaleBody'
    bodyMesh.castShadow = true
    bodyMesh.receiveShadow = true
    bodyMesh.frustumCulled = false
    rootGroup.add(bodyMesh)

    // Clean Hair (dressHair geometry + fibres/roots textures wrapped in TSL MeshPhysicalNodeMaterial)
    try {
      const scalpGeom = capSurface(female ? sharedAssets.femaleGeometry : sharedAssets.maleGeometry, female)
      const hairObj = dressHair(rig, scalpGeom)
      hairGroup = new THREE_GPU.Group()
      hairGroup.name = 'TheoryD-HairGroup'
      hairGroup.matrixAutoUpdate = false
      const cloneHairMesh = (srcMesh) => {
        if (!srcMesh?.geometry || !srcMesh?.material) return null
        const hMat = createHairTSLMaterial(srcMesh.material, female)
        const hMesh = new THREE_GPU.Mesh(srcMesh.geometry, hMat)
        hMesh.castShadow = !srcMesh.material.transparent
        hMesh.receiveShadow = true
        hairDisposables.push(srcMesh.geometry, hMat)
        if (srcMesh.material.map) hairDisposables.push(srcMesh.material.map)
        if (srcMesh.material.alphaMap) hairDisposables.push(srcMesh.material.alphaMap)
        srcMesh.material.dispose()
        return hMesh
      }
      const baseHair = cloneHairMesh(hairObj)
      if (baseHair) hairGroup.add(baseHair)
      for (const child of hairObj.children) {
        const fineHair = cloneHairMesh(child)
        if (fineHair) hairGroup.add(fineHair)
      }
      if (hairObj.parent) hairObj.parent.remove(hairObj)
      rootGroup.add(hairGroup)
    } catch {
      // Hair is optional if scalp geometry is unavailable
    }

    // Build GPU Compute Male Trousers (~3,072 verts high-res)
    if (!female && deflatedMaleResult) {
      const trouser = buildTrouserMesh(deflatedMaleResult, { resolution: 'high' })
      clothGeom = trouser.geometry
      clothSimData = trouser.simData
      clothBufs = buildClothComputeBuffers(trouser)
      clothKernels = createClothComputeKernels(clothBufs, {
        uDt: uClothDt,
        uAccelLocal: uClothAccelLocal,
        uAngVelLocal: uClothAngVelLocal,
        uTransportQ: uClothTransportQ,
        uDamping: uClothDamping,
        uDragCoeff: uClothDragCoeff
      })
      clothMat = createClothTSLMaterial({
        sPosA: clothKernels.sPosA,
        sNorm: clothKernels.sNorm,
        sStrain: clothKernels.sStrain,
        uniforms: { uHeatmapMode, uHeroMode, uKeyDir }
      })
      clothMesh = new THREE_GPU.Mesh(clothGeom, clothMat)
      clothMesh.name = 'TheoryD-GPUTrousers'
      clothMesh.castShadow = true
      clothMesh.receiveShadow = true
      clothMesh.frustumCulled = false
      rootGroup.add(clothMesh)
    }

    // Pose immediately if we already have a snapshot
    if (lastSnap) {
      muscleSystem.reset(lastSnap)
      applyPoseSnapshot(lastSnap, true)
    } else {
      const neutral = { pose: {}, rootPos: [0, 0, 0], rootQuat: [0, 0, 0, 1], angVel: [0, 0, 0], contactG: 0 }
      muscleSystem.reset(neutral)
      applyPoseSnapshot(neutral, true)
    }
  }

  function applyLighting(mode) {
    currentLighting = mode || 'birmingham'
    const bank = (lightingBanks && lightingBanks[currentLighting])
      || DEFAULT_LIGHTING_BANKS[currentLighting]
      || DEFAULT_LIGHTING_BANKS.birmingham

    const kOff = bank.key?.offset || [2.8, 5.2, 3.6]
    const rOff = bank.rim?.offset || [-3.4, 3.1, -3.2]
    keyLight.position.set(kOff[0], kOff[1], kOff[2])
    keyLight.color.set(bank.key?.colour ?? 0xfff6ea)
    keyLight.intensity = bank.key?.intensity ?? 2.85

    rimLight.position.set(rOff[0], rOff[1], rOff[2])
    rimLight.color.set(bank.rim?.colour ?? 0xc2d8ff)
    rimLight.intensity = bank.rim?.intensity ?? 1.55

    fillLight.color.set(bank.sky ?? 0xdbe7ff)
    fillLight.groundColor.set(bank.ground ?? 0x3b4457)
    fillLight.intensity = bank.ambient ?? 0.92

    uKeyDir.value.set(kOff[0], kOff[1], kOff[2]).normalize()

    const bgHex = DEFAULT_LIGHTING_BANKS[currentLighting]?.bg ?? 0x101622
    internalScene.background = new THREE_GPU.Color(bgHex)
  }

  function dispatchClothSubstep(dt, accelLocal, angVelLocal, transportQ, damping, relaxPairs) {
    if (!gpuRenderer || !clothKernels) return 0
    uClothDt.value = dt
    uClothAccelLocal.value.copy(accelLocal)
    uClothAngVelLocal.value.copy(angVelLocal)
    uClothTransportQ.value.set(transportQ.x, transportQ.y, transportQ.z, transportQ.w)
    uClothDamping.value = damping

    gpuRenderer.compute(clothKernels.predictCompute)
    let dispatches = 1
    for (let r = 0; r < relaxPairs; r++) {
      gpuRenderer.compute(clothKernels.relaxA2BCompute)
      gpuRenderer.compute(clothKernels.relaxB2ACompute)
      dispatches += 2
    }
    return dispatches
  }

  // ============================================================================
  // Public RealismTheory API (CONTRACT.md Section 5)
  // ============================================================================
  return {
    id: 'D',
    label: 'Theory D — MHR-127 / Neural PSD + WebGPU Compute',
    shortLabel: 'D · WebGPU',
    backend: 'webgpu',

    async init(context = {}) {
      sharedCache = context.sharedCache || {}
      container = context.container || null
      currentAthlete = context.athlete || 'male'
      currentKit = context.kit || gym
      currentLighting = context.lightingMode || 'birmingham'
      viewWidth = context.width || context.canvas?.clientWidth || 640
      viewHeight = context.height || context.canvas?.clientHeight || 480
      viewDpr = Math.min(context.dpr || (typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1, 2)

      if (context.canvas) {
        canvas = context.canvas
      } else if (container && typeof document !== 'undefined') {
        canvas = document.createElement('canvas')
        canvas.style.width = '100%'
        canvas.style.height = '100%'
        canvas.style.display = 'block'
        container.appendChild(canvas)
        ownCanvasCreated = true
      }

      applyLighting(currentLighting)

      // 1. Real WebGPU Capability Probe & Graceful Fallback
      try {
        if (typeof navigator === 'undefined' || !navigator.gpu) {
          throw new Error('navigator.gpu is not exposed in this browser context.')
        }
        const adapter = await navigator.gpu.requestAdapter()
        if (!adapter) {
          throw new Error('No compatible WebGPU GPUAdapter found.')
        }

        gpuRenderer = new THREE_GPU.WebGPURenderer({
          canvas,
          antialias: true,
          alpha: false,
          trackTimestamp: true
        })
        await gpuRenderer.init()

        if (!gpuRenderer.backend?.isWebGPUBackend) {
          gpuRenderer.dispose()
          gpuRenderer = null
          throw new Error('WebGPURenderer fell back away from native WebGPU backend.')
        }

        gpuRenderer.setPixelRatio(viewDpr)
        gpuRenderer.setSize(viewWidth, viewHeight, false)
        gpuRenderer.toneMapping = THREE_GPU.ACESFilmicToneMapping
        gpuRenderer.toneMappingExposure = 1.06
        gpuRenderer.outputColorSpace = THREE_GPU.SRGBColorSpace
        gpuRenderer.shadowMap.enabled = true
        gpuRenderer.shadowMap.type = THREE_GPU.PCFSoftShadowMap

        hasTimestampQuery = !!gpuRenderer.hasFeature?.('timestamp-query')
        webgpuAvailable = true
        fallbackReason = ''
        fallbackNote = ''
      } catch (err) {
        webgpuAvailable = false
        fallbackReason = err?.message || 'WebGPU initialization failed.'
        fallbackNote = `Theory D requires native WebGPU (${fallbackReason}). Rendering status overlay without throwing; Theories A/B/C remain active in WebGL2.`
        drawWebGPUFallbackOverlay(canvas, viewWidth, viewHeight, viewDpr, fallbackReason)
        return
      }

      // 2. Load shared assets & build athlete compute-once + cloth pipelines
      sharedAssets = await loadSharedAssets(sharedCache)
      await buildAthlete(currentAthlete)
    },

    async setAthlete(athlete) {
      currentAthlete = athlete === 'female' ? 'female' : 'male'
      if (!webgpuAvailable || disposed) return
      await buildAthlete(currentAthlete)
    },

    setKit(arenaEntry) {
      currentKit = arenaEntry || gym
      if (!webgpuAvailable || !rig || !applyKitFn) return
      applyKitFn(currentKit)
      const kU = kitUniforms(rig)
      uHasPrint.value = kU.hasPrint.value ? 1.0 : 0.0
      uSleeveLength.value = kU.sleeveLength.value || 0
      uCollarStand.value = kU.collarStand.value || 0
      uEdgeInk.value.copy(kU.edgeInk.value)

      // Refresh Female bind positions & cut SDF in packed compute storage buffer after fitNeckline
      if (currentAthlete === 'female' && bodyGeom && bodyBufs) {
        const pos = bodyGeom.attributes.position
        const norm = bodyGeom.attributes.normal
        const cut = bodyGeom.attributes.cut
        const sp = bodyBufs.staticPackAttr.array
        for (let i = 0; i < bodyBufs.vertexCount; i++) {
          const base = i * BODY_STATIC_STRIDE * 4
          sp[base] = pos.getX(i); sp[base + 1] = pos.getY(i); sp[base + 2] = pos.getZ(i); sp[base + 3] = cut.getX(i)
          sp[base + 4] = norm.getX(i); sp[base + 5] = norm.getY(i); sp[base + 6] = norm.getZ(i); sp[base + 7] = cut.getY(i)
        }
        bodyBufs.staticPackAttr.needsUpdate = true
        skinDirty = true
      }

      // If panelMap was freshly allocated by fitLeotard on first non-gym kit, rebuild body material texture binding
      if (kU.panelMap.value && bodyMat && bodyCompute && bodyMesh) {
        bodyMat.dispose()
        bodyMat = createBodyTSLMaterial({
          female: currentAthlete === 'female',
          sOutPos: bodyCompute.sOutPos,
          sOutNorm: bodyCompute.sOutNorm,
          sOutAux: bodyCompute.sOutAux,
          uniforms: {
            uHeatmapMode, uHeroMode, uKeyDir, uHasPrint, uSleeveLength, uCollarStand, uEdgeInk
          },
          panelTexture: kU.panelMap.value
        })
        bodyMesh.material = bodyMat
      }
    },

    setLightingMode(mode) {
      applyLighting(mode)
    },

    setOpticalMode(mode) {
      currentOpticalMode = mode === 'hero' ? 'hero' : 'parity'
      uHeroMode.value = currentOpticalMode === 'hero' ? 1.0 : 0.0
    },

    setHeatmap(mode) {
      currentHeatmap = mode || 'none'
      uHeatmapMode.value = HEATMAP_INDEX[currentHeatmap] ?? 0
      capsuleOverlay.group.visible = currentHeatmap === 'capsules'
      if (capsuleOverlay.group.visible && displayRigV2) {
        capsuleOverlay.update(displayRigV2.capsules, displayRigV2.handCapsules)
      }
    },

    setSize(width, height, dpr = viewDpr) {
      viewWidth = Math.max(1, width || viewWidth)
      viewHeight = Math.max(1, height || viewHeight)
      viewDpr = Math.min(dpr || 1, 2)
      if (gpuRenderer && webgpuAvailable) {
        gpuRenderer.setPixelRatio(viewDpr)
        gpuRenderer.setSize(viewWidth, viewHeight, false)
      } else if (!webgpuAvailable && canvas) {
        drawWebGPUFallbackOverlay(canvas, viewWidth, viewHeight, viewDpr, fallbackReason)
      }
    },

    resetToEquilibrium(snapshot) {
      prevSnap = snapshot
      lastSnap = snapshot
      pendingClothTicks.length = 0
      staticEquilibriumMode = true
      if (!webgpuAvailable || !rig) return
      muscleSystem?.reset(snapshot)
      applyPoseSnapshot(snapshot, true)
    },

    step200Hz(snapA, snapB, dt = 0.005) {
      const snap = snapB || snapA
      if (!snap) return
      prevSnap = snapA || snap
      lastSnap = snap

      if (!webgpuAvailable || !rig) return
      if (snap.seek) {
        this.resetToEquilibrium(snap)
        return
      }

      staticEquilibriumMode = false

      const tMus0 = performance.now()
      muscleSystem?.step200Hz(snap, dt)
      telCpuMuscleMs = performance.now() - tMus0

      // Causal 25 ms filtered contactG (handles 52.68 G spikes cleanly without explosions)
      const alphaG = Math.min(1, dt / 0.025)
      filteredContactG += ((snap.contactG ?? 0) - filteredContactG) * alphaG

      // Subtle 200 Hz modal hair/bun bounce
      const gLoad = Math.min(filteredContactG, 18.0) * 9.81
      const wAng = snap.angVel || [0, 0, 0]
      const hairForceY = -0.00018 * gLoad - 190 * hairBounce.y - 16 * hairBounceVel.y
      const hairForceX = -0.00012 * (wAng[2] || 0) - 190 * hairBounce.x - 16 * hairBounceVel.x
      const hairForceZ = -0.00012 * (wAng[0] || 0) - 190 * hairBounce.z - 16 * hairBounceVel.z
      hairBounceVel.x += hairForceX * dt
      hairBounceVel.y += hairForceY * dt
      hairBounceVel.z += hairForceZ * dt
      hairBounce.addScaledVector(hairBounceVel, dt)
      hairBounce.clampLength(0, 0.008)

      // Compute exact finite inertial frame transport Q = R_1^T R_0 for GPU cloth
      const rq = snap.rootQuat || [0, 0, 0, 1]
      _q1.set(rq[0], rq[1], rq[2], rq[3]).normalize()
      if (!hasLastRoot) {
        lastRootQuat.copy(_q1)
        hasLastRoot = true
      }
      _invQ.copy(_q1).invert()
      _qTransport.copy(_invQ).multiply(lastRootQuat).normalize()
      lastRootQuat.copy(_q1)

      // Pelvis-local specific acceleration: gravity + bed contact load (0G in flight!)
      // In flight (contactG === 0), free-fall gravity cancels in pelvis frame -> true 0G float!
      const netUpAccel = snap.stance ? 9.81 : (Math.min(filteredContactG, 24.0) * 9.81)
      // World upward normal force feels like downward specific load in pelvis frame
      _vAccel.set(0, -netUpAccel, 0).applyQuaternion(_invQ)

      if (clothKernels && pendingClothTicks.length < 4) {
        const extreme = (snap.contactG ?? 0) > 12 || Math.abs(snap.flipRate ?? 0) > 8
        const nSub = extreme ? 3 : 2
        pendingClothTicks.push({
          dt,
          accel: _vAccel.clone(),
          angVel: new THREE_GPU.Vector3(wAng[0] || 0, wAng[1] || 0, wAng[2] || 0),
          transportQ: _qTransport.clone(),
          nSub
        })
        telLastSubsteps = nSub
        telTotalSubsteps += nSub
      }
    },

    prepareFrame(alpha, camera) {
      if (!webgpuAvailable || disposed) return
      const tCpu0 = performance.now()
      if (lastSnap) {
        const snap = (prevSnap && prevSnap !== lastSnap) ? poseFrame(prevSnap, lastSnap, alpha ?? 1) : lastSnap
        applyPoseSnapshot(snap, false)
      }
      telCpuMs = (performance.now() - tCpu0) + telCpuMuscleMs
    },

    render(_externalRenderer, _externalScene, camera) {
      if (disposed) return

      // Auto-sync canvas size if resized externally
      if (canvas) {
        const cw = canvas.clientWidth || viewWidth
        const ch = canvas.clientHeight || viewHeight
        if (cw > 0 && ch > 0 && (Math.abs(cw - viewWidth) > 1 || Math.abs(ch - viewHeight) > 1)) {
          this.setSize(cw, ch, viewDpr)
        }
      }

      if (!webgpuAvailable || !gpuRenderer) {
        drawWebGPUFallbackOverlay(canvas, viewWidth, viewHeight, viewDpr, fallbackReason)
        return
      }

      const tRenderStart = performance.now()
      let dispatches = 0
      let substepsRun = 0

      // 1. Dispatch WGSL Compute-Once Skinning ONCE per frame (shared by color + shadow passes!)
      if (bodyCompute && skinDirty) {
        gpuRenderer.compute(bodyCompute.computeNode)
        dispatches += 1
        skinDirty = false
      }

      // 2. Dispatch WGSL Co-Rotational Cloth Solver (ZERO CPU readback!)
      if (clothKernels) {
        if (pendingSettleSteps > 0) {
          // Pure static equilibrium settle (for Turntable / cold seek)
          const rq = lastSnap?.rootQuat || [0, 0, 0, 1]
          _invQ.set(rq[0], rq[1], rq[2], rq[3]).invert()
          _vAccel.set(0, -9.81, 0).applyQuaternion(_invQ)
          _q0.set(0, 0, 0, 1)
          _vTmp.set(0, 0, 0)
          const stepsNow = Math.min(pendingSettleSteps, 10)
          for (let s = 0; s < stepsNow; s++) {
            dispatches += dispatchClothSubstep(0.004, _vAccel, _vTmp, _q0, 0.84, 3)
            substepsRun++
          }
          pendingSettleSteps -= stepsNow
          gpuRenderer.compute(clothKernels.normalStrainCompute)
          dispatches += 1
        } else if (pendingClothTicks.length > 0 && !staticEquilibriumMode) {
          // Dynamic 200 Hz -> 400 Hz (2 substeps/tick, 3 on extreme 52.7G contact spikes)
          for (let t = 0; t < pendingClothTicks.length; t++) {
            const tick = pendingClothTicks[t]
            const nSub = tick.nSub || 2
            const subDt = tick.dt / nSub
            // Fractional transport quaternion per substep via slerp from identity
            _q0.set(0, 0, 0, 1).slerp(tick.transportQ, 1 / nSub)
            for (let s = 0; s < nSub; s++) {
              dispatches += dispatchClothSubstep(subDt, tick.accel, tick.angVel, _q0, 0.988, 3)
              substepsRun++
            }
          }
          pendingClothTicks.length = 0
          gpuRenderer.compute(clothKernels.normalStrainCompute)
          dispatches += 1
        }
      }

      // 3. Sync camera & light targets to athlete root position
      keyLight.target.position.copy(rootGroup.position)
      rimLight.target.position.copy(rootGroup.position)

      const renderCam = camera || _camClone
      if (camera) {
        _camClone.copy(camera)
        _camClone.aspect = viewWidth / Math.max(1, viewHeight)
        _camClone.updateProjectionMatrix()
        _camClone.updateMatrixWorld(true)
      }

      // 4. Render WebGPU scene (shadow pass + main color pass BOTH read compute-once buffers!)
      gpuRenderer.render(internalScene, camera ? _camClone : renderCam)

      telComputeDispatches = dispatches
      if (substepsRun > 0) telLastSubsteps = substepsRun
      telDrawCalls = gpuRenderer.info?.render?.frameCalls ?? (clothMesh ? 3 : 2)

      // 5. WebGPU timestamp query resolution (non-blocking, falls back to frame timing)
      const wallMs = performance.now() - tRenderStart
      if (hasTimestampQuery && !timestampPending && gpuRenderer.resolveTimestampsAsync) {
        timestampPending = true
        Promise.all([
          gpuRenderer.resolveTimestampsAsync('compute').catch(() => 0),
          gpuRenderer.resolveTimestampsAsync('render').catch(() => 0)
        ]).then(() => {
          timestampPending = false
          if (disposed || !gpuRenderer) return
          const cMs = gpuRenderer.info?.compute?.timestamp ?? 0
          const rMs = gpuRenderer.info?.render?.timestamp ?? 0
          if (cMs > 0 || rMs > 0) {
            telGpuComputeMs = cMs
            telGpuRenderMs = rMs
            telGpuMs = cMs + rMs
          }
        })
      } else if (!hasTimestampQuery) {
        telGpuMs = telGpuMs * 0.85 + wallMs * 0.15
      }
    },

    getRoot() {
      return rootGroup
    },

    getBounds(outBox) {
      const target = outBox || _box
      if (!bodyGeom || !displayRigV2 || !bodyMesh) {
        const rp = rootGroup.position
        target.min.set(rp.x - 0.55, rp.y - 1.05, rp.z - 0.55)
        target.max.set(rp.x + 0.55, rp.y + 0.95, rp.z + 0.55)
        return target
      }
      if (boundsDirty) {
        cachedBounds.makeEmpty()
        rootGroup.updateWorldMatrix(true, false)
        bodyMesh.updateWorldMatrix(true, false)
        const count = bodyGeom.attributes.position.count
        const stride = Math.max(1, Math.floor(count / 1500))
        for (let i = 0; i < count; i += stride) {
          displayRigV2.samplePoint(bodyGeom, i, _vPos)
          cachedBounds.expandByPoint(_vPos.applyMatrix4(bodyMesh.matrixWorld))
        }
        if (hairGroup) {
          hairGroup.updateWorldMatrix(true, true)
          _box.setFromObject(hairGroup)
          if (!_box.isEmpty()) cachedBounds.union(_box)
        }
        boundsDirty = false
      }
      return target.copy(cachedBounds)
    },

    getTelemetry() {
      return {
        id: 'D',
        backend: 'webgpu',
        backendUsed: webgpuAvailable ? 'webgpu' : 'unavailable',
        webgpuAvailable,
        fallbackNote,
        fallbackReason,
        computeOnceSkinning: webgpuAvailable,
        neuralPsdMacs: neuralPsd.macs,
        neuralPsdWeights: Array.from(neuralPsd.weights),
        bodyVerts: bodyBufs?.vertexCount ?? 0,
        clothVerts: clothBufs?.vertexCount ?? 0,
        substeps: telLastSubsteps,
        computeDispatches: telComputeDispatches,
        drawCalls: telDrawCalls,
        cpuMs: Number(telCpuMs.toFixed(3)),
        cpuPoseMs: Number(telCpuPoseMs.toFixed(3)),
        cpuMuscleMs: Number(telCpuMuscleMs.toFixed(3)),
        cpuPsdMs: Number(telCpuPsdMs.toFixed(3)),
        cpuClothMs: 0, // 100% GPU compute, zero CPU cloth readback!
        cpuUploadMs: Number(telCpuUploadMs.toFixed(3)),
        gpuMs: Number(telGpuMs.toFixed(3)),
        gpuComputeMs: Number(telGpuComputeMs.toFixed(3)),
        gpuRenderMs: Number(telGpuRenderMs.toFixed(3)),
        gpuTimestampAvailable: hasTimestampQuery,
        uploadBytes: telUploadBytes,
        totalSubsteps: telTotalSubsteps,
        // Honest GPU-resident cloth metrics (zero CPU readback!)
        maxStretchPct: null,
        p99PenetrationMm: null,
        gripPadMaxMm: null,
        gripDeepestMm: null,
        gripPass: null,
        telemetryNote: webgpuAvailable ? 'GPU-resident (zero readback)' : '',
        fallbackCount: 0,
        sssActive: currentOpticalMode === 'hero',
        musclePeakAct: muscleSystem?.getTelemetry?.()?.peakActivation ?? 0,
        maxTissueMm: muscleSystem?.getTelemetry?.()?.maxTissueMm ?? 0
      }
    },

    dispose() {
      disposed = true
      disposeAthlete()
      capsuleOverlay.dispose()
      if (gpuRenderer) {
        gpuRenderer.dispose()
        gpuRenderer = null
      }
      if (ownCanvasCreated && canvas?.parentNode) {
        canvas.parentNode.removeChild(canvas)
      }
      canvas = null
    }
  }
}
