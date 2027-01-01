import {MathUtils, Matrix4, Quaternion, Vector3, Vector4} from 'three'
import {pointAmount} from '../../../web/cast/instep.js'

const {smoothstep} = MathUtils
const rad = Math.PI / 180
export const stanceLegOffsetM = 0.0075

// Shin frames measured on the held tuck used for the drape.
const heldTuckShins = [
  new Matrix4().fromArray([
    0.9990357942, 0.0335116286, 0.0283628752, 0,
    -0.0341257214, 0.9991873061, 0.0214513971, 0,
    -0.0276209536, -0.0223986172, 0.9993674924, 0,
    0.2665503345, 0.3569541877, 0.0872081478, 1,
  ]),
  new Matrix4().fromArray([
    0.9990357942, 0.0335116286, -0.0283628752, 0,
    -0.0341257214, 0.9991873061, -0.0214513971, 0,
    0.0276209536, 0.0223986172, 0.9993674924, 0,
    0.2665503345, 0.3569541877, -0.0872081478, 1,
  ]),
]
const heldGrip = [
  [-0.001167154113, -0.177908213993, 0.126609040161],
  [-0.115164882336, -0.116282229164, 0.077982518841],
]

// Finger rotations fitted against the local tuck shin drape.
const tuckFingerCorrections = [
  [17, [0.0571091104651, -0.0089806322191, 0.0066973745052, 0.9983050850925], [0.0049938765942, 0.0315450425777, -0.0002838673812, -2.586e-10]],
  [18, [0.10484334155395703, -0.015204818507531803, 0.01714771962560374, 0.9942246441009168], [0.008309644803110505, 0.05833446634737376, 0.0005731105091686742, 0.000005963875987604825]],
  [19, [0.10484332951541953, -0.012436073161757488, 0.0192503542194061, 0.9942246447372263], [0.006699760211722847, 0.057861364563497567, 0.0005827018019252013, 0.000005965250827400653]],
  [42, [-0.09522485636540684, 0.0023357557009957564, 0.0468999640137015, 0.9943476074044764], [0.00010467270140143876, 0.053260396792035106, -0.002585541585141543, 0.0000068629124898786364]],
  [43, [-0.09522485097309263, -0.005925110823978952, 0.046582857624790364, 0.9943476043086664], [-0.0046508141315951615, 0.05281424278645878, -0.0029360167914942517, 0.000006863805364246828]],
  [26, [0.0212235774226, -0.000447121792, 0.0033968285516, 0.9997688839923], [0.0002488783455, 0.0118255890868, 1.5793929e-06, -1.263e-10]],
  [27, [0.0649466880458, -0.0048517107233, 0.0102866325693, 0.9978239192389], [0.0025573980193, 0.0365822853409, 0.0013545873034, -2.552486e-06]],
  [28, [0.1062501214588, -0.0056168061892, 0.023966681318, 0.99403468821], [0.0022210413557, 0.059697784482, 0.0038385661986, 7.3669924e-06]],
  [32, [-0.0168465196097, 0.0029344588293, 0.0055175067542, 0.999838557392], [0.0016638547824, 0.0094106096654, 7.52650806e-05, -3.225e-10]],
  [33, [-0.048611564115083994, 0.008574916638291186, 0.01976898271074598, 0.9985852862732926], [0.004616097142371101, 0.027536473907121217, -0.0005328286629468501, -0.0000011915264629376934]],
  [34, [-0.048611598053510285, 0.005812593005362965, 0.020749790251656852, 0.9985852855423769], [0.003049233222180361, 0.0273714668472543, -0.0004664218320582208, -0.0000011979965083763408]],
  [41, [-0.0122765800797, -0.0002806162467, 0.0073993631753, 0.9998972228488], [-0.0001613327701, 0.006720301695, -1.28256001e-05, -3.256e-09]],
]

function planted(state) {
  return state?.fall || state?.stance || state?.planted ||
    (state?.phase && state.phase !== 'air' && state.phase !== 'ready')
}

export function computePoseWeights(pose = {}, state) {
  const {hip = 0, knee = 0, lumbar = 0, shoulder = 0, ragdoll = 0} = pose
  const fit = planted(state) ? 0 : 1 - MathUtils.clamp(ragdoll, 0, 1)
  const tuck = fit * smoothstep(hip, 67, 123) * smoothstep(knee, 84, 144)
  const pike = fit * smoothstep(hip, 57, 100) * smoothstep(lumbar, 12, 42) *
    (1 - smoothstep(knee, 14, 54))
  const toePoint = MathUtils.clamp(Math.max(state?.forefootPoint ?? 0, pointAmount(pose, state)), 0, 1)
  const takeoff = fit * toePoint * smoothstep(shoulder, 130, 179) *
    (1 - smoothstep(hip, 7, 45))
  return {takeoff, tuck, pike, toePoint}
}

// The contact patches are in bind space, so the bulge and the finger
// impressions follow the same skin transforms as the underlying limb.
export const contactSquashShader = `
uniform float contactTuck, contactPike;
uniform mat4 contactRightToHeldTuck, contactLeftToHeldTuck;
void applyContactSquash(inout vec3 p, inout vec3 n) {
  const float calfFlatten = 0.006;
  const float thighFlatten = 0.005;
  float calfU = (p.y + 0.585) / 0.095;
  float thighU = (p.y + 0.225) / 0.104;
  float calf = exp(-calfU * calfU) * contactTuck;
  float thigh = exp(-thighU * thighU) * contactTuck;
  // Shrink the facing depths; reciprocal lateral stretch preserves the
  // cross-section of each loaded patch to first order.
  float compress = calf * calfFlatten * (1.0 - smoothstep(-0.093, -0.017, p.x)) +
    thigh * thighFlatten * smoothstep(-0.009, 0.076, p.x);
  float side = sign(p.z);
  float lateral = abs(p.z) - 0.083;
  float stretch = 1.0 / (1.0 - compress / 0.096);
  p.x += calf * calfFlatten * (1.0 - smoothstep(-0.093, -0.017, p.x))
       - thigh * thighFlatten * smoothstep(-0.009, 0.076, p.x);
  p.z += side * lateral * (stretch - 1.0) * smoothstep(0.01, 0.042, abs(p.z));
  n = normalize(vec3(n.x * stretch, n.y, n.z / stretch));

  // Distinct shallow finger-pad impressions on the contacted surfaces.
  float pad = 0.0;
  for (int i = 0; i < 4; i++) {
    float u = float(i);
    float tuckPad = (p.y + 0.516 + 0.019 * u) / 0.011;
    float pikePad = (p.y + 0.596 + 0.019 * u) / 0.012;
    float outside = (abs(p.z) - 0.129) / 0.025;
    pad += exp(-(tuckPad * tuckPad + outside * outside)) *
      smoothstep(0.009, 0.060, p.x) * contactTuck;
    pad += exp(-(pikePad * pikePad + outside * outside)) *
      (1.0 - smoothstep(-0.068, -0.019, p.x)) * contactPike;
  }
  p -= n * (0.003 * min(1.0, pad));
}

// Separate the two posterior surfaces at their common cross-sections.
// Run after DQS, in the shin-aligned frame of the matching cloth fit.
void applyThighCalfContact(vec3 bindPoint, float primaryBone, inout vec3 p, inout vec3 n) {
  bool right = primaryBone >= 8.0 && primaryBone <= 10.0;
  bool left = primaryBone >= 14.0 && primaryBone <= 16.0;
  if ((!right && !left) || contactTuck <= 0.67) return;

  float thigh = smoothstep(-0.414, -0.367, bindPoint.y) *
    (1.0 - smoothstep(-0.179, -0.130, bindPoint.y));
  float calf = smoothstep(-0.782, -0.748, bindPoint.y) *
    (1.0 - smoothstep(-0.535, -0.500, bindPoint.y));
  float rear = 1.0 - smoothstep(-0.041, -0.018, bindPoint.x);
  float pressurePatch = max(thigh, calf) * rear * smoothstep(0.67, 1.0, contactTuck);
  if (pressurePatch <= 0.0) return;

  mat4 toHeld = right ? contactRightToHeldTuck : contactLeftToHeldTuck;
  vec3 q = (toHeld * vec4(p, 1.0)).xyz;
  float longitudinal = smoothstep(0.045, 0.074, q.y) *
    (1.0 - smoothstep(0.260, 0.290, q.y));
  if (longitudinal <= 0.0) return;
  float curve = (q.y - 0.105) / 0.079;
  float lateralTaper = 0.11 - 0.22 * smoothstep(0.127, 0.191, q.y);
  float divider = 0.198 + 0.013 * exp(-curve * curve) +
    lateralTaper * (abs(q.z) - 0.095);
  float side = thigh > calf ? 1.0 : -1.0;
  float reach = (q.x - divider) * side + 0.00145;
  if (reach <= -0.002) return;
  float edge = clamp(reach + 0.002, 0.0, 0.004);
  float depth = min(0.022, max(reach - 0.002, 0.0) + edge * edge / 0.008);
  float shift = pressurePatch * longitudinal * depth;
  float bulge = min(0.0032, 0.19 * shift) * smoothstep(0.075, 0.145, abs(bindPoint.z));

  // A shin-frame transform is rigid. Its rows bring local directions
  // back to root space without affecting position along the leg.
  vec3 across = vec3(toHeld[0].x, toHeld[1].x, toHeld[2].x);
  vec3 flank = vec3(toHeld[0].z, toHeld[1].z, toHeld[2].z);
  vec3 facing = normalize((across - sign(q.z) * lateralTaper * flank) * side);
  p += -side * shift * across + sign(q.z) * bulge * flank;
  n = normalize(mix(n, facing, smoothstep(0.0, 0.002, shift) *
    max(0.0, dot(n, facing))));
}
`

// Keep the approach corrections smooth and zero on the held poses.
function motionContact(pose, state) {
  const {hip = 0, knee = 0, lumbar = 0, ragdoll = 0} = pose
  const fit = planted(state) ? 0 : 1 - MathUtils.clamp(ragdoll, 0, 1)
  const tuckDistance = Math.hypot(knee - 144, .55 * (hip - 126.2), .45 * (lumbar - 30.6))
  const pikeDistance = Math.hypot(.45 * knee, hip - 101.9, .8 * (lumbar - 42))
  return {
    tuckPadRelease: .0016 * (1 - Math.exp(-tuckDistance / .16)) * (1 - smoothstep(tuckDistance, .9, 2.8)) * fit,
    tuckLiftProfile: .014 - .020 * Math.exp(-(((tuckDistance - 31) / 12) ** 2)),
    tuckRoute: fit * (1 - Math.exp(-tuckDistance / 4)) * smoothstep(knee, 55, 134) * smoothstep(hip, 66, 103),
    pikeRoute: fit * (1 - Math.exp(-pikeDistance / 6)) * smoothstep(hip, 55, 96) *
      smoothstep(lumbar, 14, 35) * (1 - smoothstep(knee, 8, 82)),
  }
}

function retargetGrip({s, shoulder, elbow, wrist, knee}, shinGrip, weight, elbowRoll, tuckRoute, pikeRoute, tuckLiftProfile, tuckPadRelease) {
  const chestInverse = new Matrix4().copy(shoulder.parent.matrixWorld).invert()
  const target = chestInverse.clone().multiply(knee.matrixWorld).multiply(shinGrip)
  const upper = chestInverse.clone().multiply(elbow.matrixWorld)
  const hand = chestInverse.multiply(wrist.matrixWorld)
  const position = matrix => new Vector3().setFromMatrixPosition(matrix)
  const rotation = matrix => new Quaternion().setFromRotationMatrix(matrix)
  const origin = shoulder.position
  const mid = position(upper)
  const end = position(hand)
  const aim = end.clone().lerp(position(target), weight)
  const handTurn = new Quaternion()
  if (tuckRoute || pikeRoute) {
    const route = new Vector3(.018 * tuckRoute + tuckPadRelease, tuckLiftProfile * tuckRoute,
      s * (.072 * tuckRoute + .047 * pikeRoute))
    const shinToChest = new Matrix4().copy(shoulder.parent.matrixWorld).invert().multiply(knee.matrixWorld)
    const shinRotation = rotation(shinToChest)
    aim.add(route.applyQuaternion(shinRotation))
    const wristAxis = new Vector3(0, 0, 1).applyQuaternion(shinRotation)
    handTurn.setFromAxisAngle(wristAxis, -rad * 19 * pikeRoute)
  }
  aim.sub(origin)
  const length = aim.length()
  if (length < 1e-6) return

  const a = elbow.position.length(), b = wrist.position.length()
  const reach = MathUtils.clamp(length, Math.abs(a - b) + 0.001, a + b - 0.001)
  const direction = aim.multiplyScalar(1 / length)
  const upperAxis = mid.clone().sub(origin).normalize()
  const elbowPlane = upperAxis.clone().addScaledVector(direction, -upperAxis.dot(direction))
  if (elbowPlane.lengthSq() < 1e-8) return
  if (elbowRoll) elbowPlane.applyAxisAngle(direction, elbowRoll)

  const along = (a * a - b * b + reach * reach) / (2 * reach)
  const across = Math.sqrt(Math.max(0, a * a - along * along))
  const newUpper = direction.clone().multiplyScalar(along).addScaledVector(elbowPlane.normalize(), across)
  const newLower = direction.multiplyScalar(reach).sub(newUpper).normalize()
  const arm = new Quaternion().setFromUnitVectors(upperAxis, newUpper.normalize()).multiply(shoulder.quaternion)
  const forearm = new Quaternion().setFromUnitVectors(end.sub(mid).normalize(), newLower).multiply(rotation(upper))
  shoulder.quaternion.copy(arm)
  elbow.quaternion.copy(arm.invert().multiply(forearm))
  wrist.quaternion.copy(forearm.invert().multiply(rotation(hand).slerp(rotation(target), weight).premultiply(handTurn)))
}

export function createContactSolver(rig, geometry, {pikeElbowRoll = -14 * Math.PI / 180} = {}) {
  if (!geometry?.attributes?.castWeight) throw new TypeError('Contact solver requires the packed cast geometry')
  const hipOffsets = rig.sides.map(({thigh}) => thigh.position.z)
  const shinGrips = rig.sides.map(() => new Matrix4())
  const uniforms = {
    contactTuck: {value: 0}, contactPike: {value: 0}, contactGripAO: {value: new Vector4()},
    contactRightToHeldTuck: {value: new Matrix4()}, contactLeftToHeldTuck: {value: new Matrix4()},
  }
  const wristInShin = new Vector3()
  const kneeInverse = new Matrix4()
  const toRoot = new Matrix4(), rootToShin = new Matrix4()
  const toHeld = [uniforms.contactRightToHeldTuck.value, uniforms.contactLeftToHeldTuck.value]
  const baseReal = new Quaternion(), baseDual = new Quaternion()
  const deltaReal = new Quaternion(), deltaDual = new Quaternion()
  const outDual = new Quaternion(), otherDual = new Quaternion()
  let fingerWeight = 0

  function updateThighCalfFrame() {
    toRoot.copy(rig.root.matrixWorld).invert()
    rig.sides.forEach(({knee}, side) => {
      rootToShin.multiplyMatrices(toRoot, knee.matrixWorld).invert()
      toHeld[side].multiplyMatrices(heldTuckShins[side], rootToShin)
    })
  }

  function updateGripAO() {
    const weights = uniforms.contactGripAO.value
    rig.sides.forEach(({s, knee, wrist}, side) => {
      kneeInverse.copy(knee.matrixWorld).invert()
      wristInShin.setFromMatrixPosition(wrist.matrixWorld).applyMatrix4(kneeInverse)
      heldGrip.forEach(([x, y, z], shape) => {
        const offset = Math.hypot(wristInShin.x - x, wristInShin.y - y, wristInShin.z - s * z)
        weights.setComponent(2 * shape + side, 1 - smoothstep(offset, 0.005, 0.032))
      })
    })
  }

  // Compose the fitted finger rotations after the shipped skin palette.
  function applyDisplayPalette(palette) {
    const weight = fingerWeight
    if (!weight) return
    const data = palette.uniform.value
    for (const [bone, r, d] of tuckFingerCorrections) {
      const at = 8 * bone
      baseReal.fromArray(data, at)
      baseDual.fromArray(data, at + 4)
      const w = 1 + (r[3] - 1) * weight
      const scale = 1 / Math.hypot(r[0] * weight, r[1] * weight, r[2] * weight, w)
      deltaReal.set(r[0] * weight * scale, r[1] * weight * scale, r[2] * weight * scale, w * scale)
      deltaDual.set(...d.map(value => value * weight * scale))
      const parallel = deltaReal.dot(deltaDual)
      deltaDual.set(deltaDual.x - parallel * deltaReal.x, deltaDual.y - parallel * deltaReal.y,
        deltaDual.z - parallel * deltaReal.z, deltaDual.w - parallel * deltaReal.w)
      outDual.multiplyQuaternions(baseReal, deltaDual)
      otherDual.multiplyQuaternions(baseDual, deltaReal)
      baseReal.multiply(deltaReal).toArray(data, at)
      outDual.set(outDual.x + otherDual.x, outDual.y + otherDual.y, outDual.z + otherDual.z,
        outDual.w + otherDual.w).toArray(data, at + 4)
    }
  }

  function applyDisplayPose(pose = {}, state) {
    const {hip = 0, knee = 0, shoulder = 0, ragdoll = 0} = pose
    // Keep the lowered arms clear of the trouser hips in airborne straight.
    // Ease out as the hips and knees fold or the arms rise toward takeoff.
    const extension = 1 - smoothstep(Math.max(Math.abs(hip), Math.abs(knee)), 7, 47)
    const loweredArms = 1 - smoothstep(shoulder, 8, 30)
    const spread = state?.phase === 'air' && !planted(state)
      ? 3 * extension * loweredArms * (1 - MathUtils.clamp(ragdoll, 0, 1)) : 0
    const {tuck, pike} = computePoseWeights(pose, state)
    const stanceSpacing = stanceLegOffsetM * (1 - MathUtils.clamp(tuck + pike, 0, 1)) *
      (1 - MathUtils.clamp(pose.ragdoll ?? 0, 0, 1))
    rig.sides.forEach(({s, thigh}, i) => {
      thigh.position.z = hipOffsets[i] + s * stanceSpacing
    })
    const fitted = rig.applyPose(spread ? {...pose, spread: (pose.spread ?? 0) + spread} : pose)
    uniforms.contactTuck.value = tuck
    uniforms.contactPike.value = pike
    fingerWeight = tuck
    const {tuckRoute, pikeRoute, tuckLiftProfile, tuckPadRelease} = motionContact(pose, state)
    if (!tuck && !pike && !tuckRoute && !pikeRoute) {
      updateGripAO()
      return fitted
    }

    const {chest, neck} = rig.joints
    neck.rotation.z += rad * (3 * tuck)
    chest.rotation.z += rad * (2 * tuck)
    const grip = Math.max(fitted.grab ?? 0, fitted.cradle ?? 0)
    rig.sides.forEach(({s, thigh, knee, wrist}, i) => {
      shinGrips[i].copy(knee.matrixWorld).invert().multiply(wrist.matrixWorld)
      thigh.position.z += s * (0.010 * tuck + 0.016 * pike)
      thigh.rotation.x -= s * rad * (2.6 * tuck)
      thigh.rotation.z -= rad * (2 * tuck + 5.5 * pike)
      knee.rotation.z += rad * (14 * tuck + 2.5 * tuckRoute)
      knee.rotation.x -= s * rad * (0.8 * tuck)
    })

    rig.root.updateWorldMatrix(true, true)
    if (grip || tuckRoute || pikeRoute) rig.sides.forEach((side, i) => {
      const tuckElbow = side.s > 0 ? -1.75 : -1.50
      const elbowRoll = side.s * (pike * pikeElbowRoll + rad * tuck * tuckElbow) *
        smoothstep(grip, 0, .75)
      retargetGrip(side, shinGrips[i], grip, elbowRoll, tuckRoute, pikeRoute, tuckLiftProfile, tuckPadRelease)
    })
    rig.root.updateWorldMatrix(true, true)
    updateGripAO()
    if (tuck > .67) updateThighCalfFrame()
    if (tuckRoute || pikeRoute) {
      const contact = uniforms.contactGripAO.value
      const grab = 1 - tuckRoute * (1 - Math.min(contact.x, contact.y))
      const cradle = 1 - .6 * pikeRoute * (1 - Math.min(contact.z, contact.w))
      fitted.grab *= grab
      fitted.cradle *= cradle
      fingerWeight *= grab
    }
    return fitted
  }

  return {applyDisplayPose, applyDisplayPalette, computePoseWeights, getSquashUniforms: () => uniforms}
}
