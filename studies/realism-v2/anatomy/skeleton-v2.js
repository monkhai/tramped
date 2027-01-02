import {Quaternion, Vector3} from 'three'
import {bindGrip} from '../../../web/cast/grip.js'
import {pointAmount} from '../../../web/cast/instep.js'
import {sculptPoint, shoulderSample} from '../../../web/cast/shoulder.js'

export const BONE_COUNT_V2 = 63
export const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x))
export function smooth(x, lo, hi) {
  const t = clamp((x - lo) / (hi - lo))
  return t * t * (3 - 2 * t)
}

const rad = Math.PI / 180
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1)
const zero = new Vector3()
const armSin = Math.sin(36 * rad), armCos = Math.cos(36 * rad)
const legSin = Math.sin(7 * rad), legCos = Math.cos(7 * rad)
const arms = [[5, 6, 7], [11, 12, 13]]
const legs = [[8, 9, 10], [14, 15, 16]]

// Each row is [bone, endpoint A, endpoint B, male radii, female radii].
// The paired rows use one mirrored local fit. IDs are also tissue slots.
export function capsuleLayout(female) {
  const rows = []
  function add(bone, a, b, m, f) {
    const [r0, r1] = female ? f : m
    rows.push({bone, a: new Vector3(...a), b: new Vector3(...b), r0, r1})
  }
  function pair(bones, a, b, m, f, maleA = a, maleB = b) {
    const start = female ? a : maleA, end = female ? b : maleB
    for (let i = 0; i < 2; i++) {
      const s = 1 - 2 * i
      add(bones[i], [start[0], start[1], start[2] * s], [end[0], end[1], end[2] * s], m, f)
    }
  }
  add(0, [-.025,.042,-.061], [-.025,.042,.061], [.091,.091], [.083,.083])
  add(1, [-.011,.000,0], [-.008,.088,0], [.104,.103], [.086,.093])
  add(3, [-.013,-.014,-.067], [-.013,-.014,.067], [.116,.116], [.100,.100])
  add(4, [-.016,-.031,0], [-.003,.071,0], [.061,.064], [.048,.053])
  add(4, [.011,.128,0], [.016,.185,0], [.089,.088], [.086,.086])
  pair([5,11], [-.004,.013,-.021], [-.003,-.076,.001], [.052,.061], [.047,.054])
  pair([5,11], [-.002,-.086,.002], [.000,-.247,0], [.057,.043], [.049,.036])
  pair([6,12], [.008,-.048,.000], [.000,-.224,0], [.042,.027], [.037,.025])
  // Fit the men's inner-body sections. Meet at the knee joint and
  // offset the calf axis toward the back of the calf belly.
  pair([8,14], [.002,-.060,.009], [.000,-.205,.005], [.105,.094], [.081,.071],
    [.010,-.064,-.004], [.004,-.208,-.004])
  pair([8,14], [.000,-.224,.004], [.007,-.394,-.016], [.092,.079], [.070,.049],
    [.003,-.222,-.007], [-.014,-.445,-.016])
  pair([9,15], [-.015,-.106,-.003], [-.009,-.339,-.012], [.077,.056], [.052,.033],
    [-.036,-.043,.002], [-.018,-.341,-.014])
  pair([10,16], [-.016,-.026,0], [.158,-.038,0], [.044,.038], [.041,.034])
  pair([0,0], [-.064,-.028,.066], [-.057,.038,.108], [.092,.075], [.067,.056],
    [-.056,-.039,.060], [-.053,.031,.099])
  pair([8,14], [.040,-.017,.009], [.044,-.108,.008], [.049,.056], [.048,.054])
  add(3, [.041,-.036,0], [.048,.041,0], [.077,.068], [.079,.072])
  return rows
}

function helperWeight(id, x, y, z) {
  if (id >= 17) return [0, 0]
  const s = id >= 11 ? -1 : id >= 5 ? 1 : z >= 0 ? 1 : -1
  const part = id >= 11 ? id - 6 : id
  const side = s > 0 ? 0 : 1
  const lateral = Math.abs(z)
  const ay = .53 + armCos * (y - .53) - armSin * (s * z - .188)
  const ly = legCos * y - legSin * (s * z - .078)
  const lz = .078 + legSin * y + legCos * (s * z - .078)
  if (part === 5) {
    if (ay > .465) return [47 + side, .48 * smooth(ay,.465,.523)]
    // The baked deltoid insertion extends 238 mm from the .53 m
    // socket. Give the twist a zero-slope onset past that boundary.
    return [49 + side, .86 * smooth(ay,.231,.252) * smooth(ay,.292,.256)]
  }
  if (part === 6) {
    const tip = smooth(-x,.018,.044) * smooth(Math.abs(ay-.227),.031,.011)
    if (tip > 0) return [59 + side, tip]
    return [51 + side, .9 * smooth(ay,.201,.149) * smooth(ay,-.018,.045)]
  }
  if (part === 8 || part === 9) {
    const patella = smooth(x,.018,.047) * smooth(Math.abs(ly+.434),.047,.017)
      * smooth(Math.abs(lz-.057),.044,.024)
    if (patella > .08) return [57 + side, patella]
    if (part === 8) {
      const glute = smooth(-x,.036,.077) * smooth(ly,-.18,-.079)
      if (glute > .08) return [62, glute * .74]
      return [53 + side, .9 * smooth(-ly,.028,.112) * smooth(-ly,.431,.313)]
    }
    return [55 + side, .88 * smooth(-ly,.456,.535) * smooth(-ly,.844,.721)]
  }
  if (id === 3 && y > .413 && lateral > .075)
    return [47 + side, .64 * smooth(y,.413,.512) * smooth(lateral,.075,.166)]
  if (id <= 2)
    return [61, .65 * smooth(y,.12,.21) * smooth(y,.379,.282)]
  return [0, 0]
}

export function rebindTwistWeights(geometry, female) {
  const {position, castIndex, castWeight, castRow} = geometry.attributes
  if (geometry.userData.reboundTwistV2) return geometry
  const ids = castIndex.array, weights = castWeight.array, p = position.array
  const candidates = new Uint8Array(8), portions = new Float64Array(8)
  const selected = new Uint8Array(4), remainder = new Float64Array(4)
  for (let i = 0, j = 0; i < ids.length; i += 4, j += 3) {
    // Shoulder ARAP samples were solved against these exact four weights.
    if (castRow?.array[i >> 2] > 0) continue
    let count = 0
    for (let k = 0; k < 4; k++) {
      const id = ids[i+k], w = weights[i+k]
      if (!w) continue
      const [helper, blend] = helperWeight(id, p[j], p[j+1], p[j+2])
      candidates[count] = id
      portions[count++] = w * (1 - blend)
      if (blend) {
        let match = 0
        while (match < count && candidates[match] !== helper) match++
        if (match === count) {
          candidates[count] = helper
          portions[count++] = w * blend
        } else portions[match] += w * blend
      }
    }
    let total = 0
    for (let k = 0; k < 4; k++) {
      let best = -1
      for (let m = 0; m < count; m++)
        if (portions[m] > 0 && (best < 0 || portions[m] > portions[best])) best = m
      selected[k] = best < 0 ? 0 : candidates[best]
      remainder[k] = best < 0 ? 0 : portions[best]
      total += remainder[k]
      if (best >= 0) portions[best] = 0
    }
    let left = 65535
    for (let k = 0; k < 4; k++) {
      ids[i+k] = selected[k]
      const exact = total ? remainder[k] * 65535 / total : k === 0 ? 65535 : 0
      weights[i+k] = Math.floor(exact)
      remainder[k] = exact - weights[i+k]
      left -= weights[i+k]
    }
    while (left-- > 0) {
      let best = 0
      for (let k = 1; k < 4; k++) if (remainder[k] > remainder[best]) best = k
      weights[i+best]++
      remainder[best] = -1
    }
  }
  geometry.userData.reboundTwistV2 = true
  castIndex.needsUpdate = castWeight.needsUpdate = true
  return geometry
}

function capsule(id) {
  return {id, a: new Vector3(), b: new Vector3(), r0: 0, r1: 0}
}

export function createDisplayRigV2(rig) {
  const {joints: {hip, lumbar, middle, chest, neck}, sides, female} = rig
  const bones = []
  function bind(joint, parent, angle = 0, offset = joint.position) {
    const pos = offset.clone(), quat = new Quaternion().setFromAxisAngle(X, angle * rad)
    if (parent) {
      pos.applyQuaternion(parent.restQuat).add(parent.restPos)
      quat.premultiply(parent.restQuat)
    }
    const bone = {joint, parent, restPos: pos, restQuat: quat, pos: pos.clone(), quat: quat.clone()}
    bones.push(bone)
    return bone
  }
  const base = bind(lumbar.parent, null, 0, zero)
  const torso = bind(chest, bind(middle, bind(lumbar, base)))
  bind(neck, torso, 0, new Vector3(0,.22,0))
  sides.forEach(({s, shoulder, elbow, wrist, thigh, knee, ankle}) => {
    const upper = bind(shoulder, torso, -36*s, new Vector3(0,.16,.188*s))
    bind(wrist, bind(elbow, upper))
    bind(ankle, bind(knee, bind(thigh, base, -7*s)))
  })
  const grips = sides.map(({s}, i) => bindGrip(bind, bones[arms[i][2]], s, female))

  function helper(pos, quat) {
    bones.push({restPos: pos.clone(), restQuat: quat.clone(), pos: pos.clone(), quat: quat.clone()})
  }
  const t = new Vector3(), tangent = new Vector3(), axis = new Vector3()
  const twist = new Quaternion(), rel = new Quaternion(), q = new Quaternion()
  const prevQ = new Quaternion(), bend = new Quaternion()

  function spinePoint(rest, p, rotation) {
    const b = bones[1], c = bones[2], a = bones[0], d = bones[3]
    const key = rest ? 'restPos' : 'pos', orient = rest ? 'restQuat' : 'quat'
    // Cubic Hermite at u=.5 in the lumbar/middle interval.
    p.copy(b[key]).lerp(c[key], .5)
    p.addScaledVector(t.subVectors(c[key], a[key]), .0625)
    p.addScaledVector(t.subVectors(d[key], b[key]), -.0625)
    tangent.subVectors(c[key], b[key]).multiplyScalar(1.5)
      .addScaledVector(t.subVectors(c[key], a[key]), -.125)
      .addScaledVector(t.subVectors(d[key], b[key]), -.125).normalize()
    rotation.copy(b[orient]).slerp(c[orient], .5)
    axis.copy(Y).applyQuaternion(rotation)
    rotation.premultiply(bend.setFromUnitVectors(axis, tangent))
  }

  for (const [upper] of arms) helper(bones[upper].restPos, torso.restQuat)
  const shafts = [
    [5,6,.55,.54], [11,12,.55,.54],
    [6,7,.55,.56], [12,13,.55,.56],
    [8,9,.53,.53], [14,15,.53,.53],
    [9,10,.52,.3], [15,16,.52,.3],
  ]
  for (const [a,b,u] of shafts) helper(t.copy(bones[a].restPos).lerp(bones[b].restPos,u), bones[a].restQuat)
  for (const [,knee] of legs) helper(bones[knee].restPos, bones[knee].parent.restQuat)
  for (const [,elbow] of arms) helper(bones[elbow].restPos, bones[elbow].restQuat)
  const spineP = new Vector3(), spineQ = new Quaternion()
  spinePoint(true, spineP, spineQ)
  helper(spineP, spineQ)
  helper(zero, new Quaternion())
  for (const bone of bones) bone.inverse = bone.restQuat.clone().conjugate()

  const frames = bones.map(() => ({pos: new Vector3(), quat: new Quaternion()}))
  const palette = new Float32Array(8 * BONE_COUNT_V2)
  const capWeights = {value: new Float32Array(8)}
  const toePoint = {value: 0}
  const caps = capsuleLayout(female)
  const capsules = caps.map((_, i) => capsule(i))
  const packed = new Float32Array(24 * 8)
  const handCapsules = Array.from({length:32}, (_, i) => capsule(i))
  const pelvis = new Quaternion(), pivot = new Vector3(), dual = new Quaternion()
  const move = new Vector3(), palmOffset = new Vector3(0,-.076,0)
  const tip = new Vector3()
  const fingerPad = [.0080,.0085,.0092,.0088,.0106]
  const fingerTip = [.019,.020,.022,.021,.022]

  function shaft(frame, a, b, along, gain, slot) {
    frame.pos.copy(a.pos).lerp(b.pos, along)
    // Neutral child offset carries the axis. Remove the child swing and
    // transfer only its axial roll into the middle of the shaft.
    tangent.copy(b.restPos).sub(a.restPos).applyQuaternion(a.inverse).normalize()
    rel.copy(a.quat).conjugate().multiply(b.quat)
    rel.multiply(prevQ.copy(b.restQuat).conjugate().multiply(a.restQuat))
    const axial = rel.x*tangent.x + rel.y*tangent.y + rel.z*tangent.z
    const angle = Math.atan2(axial, Math.abs(rel.w)) * (rel.w < 0 ? -2 : 2)
    frame.quat.copy(a.quat).multiply(twist.setFromAxisAngle(tangent, gain * angle))
    if (slot === 0 || slot === 1 || slot === 4 || slot === 5) {
      // Longitudinal roll starts at the girdle, reaching the original
      // humeral/femoral angle again toward the joint ring.
      const parent = a.parent
      prevQ.copy(parent.restQuat).conjugate().multiply(a.restQuat)
      prevQ.premultiply(parent.quat)
      rel.copy(prevQ).conjugate().multiply(a.quat)
      const roll = rel.x*tangent.x + rel.y*tangent.y + rel.z*tangent.z
      const correction = Math.atan2(roll, Math.abs(rel.w)) * (rel.w < 0 ? -2 : 2)
      frame.quat.multiply(twist.setFromAxisAngle(tangent, -.38 * correction))
    }
  }

  function update(feet, pose, state, muscleRadiiDelta) {
    toePoint.value = Math.max(state?.forefootPoint ?? 0, pointAmount(pose,state))
    pelvis.multiplyQuaternions(hip.quaternion, base.joint.quaternion)
    pivot.copy(base.joint.position).applyQuaternion(hip.quaternion).add(hip.position)
    sides.forEach((_, i) => {
      shoulderSample(sides[i], capWeights.value, i * 4)
      grips[i](pose)
    })
    for (let i = 1; i < 47; i++) {
      const bone = bones[i], {parent, joint, cup} = bone
      bone.pos.copy(joint.position).applyQuaternion(parent.quat).add(parent.pos)
      bone.quat.multiplyQuaternions(parent.quat, joint.quaternion)
      if (cup) bone.quat.multiply(cup)
    }
    for (let i = 0; i < 2; i++) {
      const [a,b,c] = legs[i].map(id => bones[id])
      if (state?.forefootPoint) c.quat.multiply(q.setFromAxisAngle(Z,-3*rad*state.forefootPoint))
      const roll = feet?.[i] ?? feet?.[i === 0 ? 'right' : 'left']
      if (roll?.[0] && roll?.[1]) {
        a.pos.applyMatrix4(roll[0])
        a.quat.premultiply(q.setFromRotationMatrix(roll[0]))
        b.pos.applyMatrix4(roll[1])
        b.quat.premultiply(q.setFromRotationMatrix(roll[1]))
        c.pos.applyMatrix4(roll[1])
      }
    }
    for (let i = 0; i < 2; i++) {
      const s = 1 - 2 * i, upper = bones[arms[i][0]], elbow = bones[arms[i][1]]
      const thigh = bones[legs[i][0]], knee = bones[legs[i][1]]
      const girdle = bones[47+i], plate = bones[57+i], tipFrame = bones[59+i]
      axis.copy(Y).negate().applyQuaternion(torso.quat)
      tangent.subVectors(elbow.pos,upper.pos).normalize()
      const raise = smooth(Math.acos(clamp(axis.dot(tangent),-1,1)),.67,2.99)
      girdle.pos.copy(upper.pos)
      girdle.quat.copy(torso.quat).multiply(q.setFromAxisAngle(X,-s * .28 * raise))
      girdle.quat.multiply(q.setFromAxisAngle(Y,s * .13 * raise))
      const flex = clamp(-knee.joint.rotation.z,0,2.67)
      plate.pos.copy(knee.pos)
      plate.quat.copy(thigh.quat).multiply(q.setFromAxisAngle(Z,-.53*flex))
      plate.pos.add(t.set(0,-.016*smooth(flex,.25,2.5),0).applyQuaternion(thigh.quat))
      tipFrame.pos.copy(elbow.pos)
      tipFrame.quat.copy(elbow.quat)
    }
    for (let i=0; i<shafts.length; i++) {
      const [a,b,u,gain] = shafts[i]
      shaft(bones[49+i],bones[a],bones[b],u,gain,i)
    }
    spinePoint(false, bones[61].pos, bones[61].quat)
    // Preserve the posterior fold against the pelvis while allowing the
    // lower hamstring to follow its original thigh weights.
    const fold = clamp(((sides[0].thigh.rotation.z+sides[1].thigh.rotation.z)*.5),0,2.5)
    bones[62].quat.setFromAxisAngle(Z,.10*fold)
    bones[62].pos.set(-.005*smooth(fold,.4,2.2),-.007*smooth(fold,.4,2.2),0)

    for (let i=0; i<bones.length; i++) {
      const {pos, quat, inverse, restPos} = bones[i], frame = frames[i]
      frame.pos.copy(pos).applyQuaternion(pelvis).add(pivot)
      frame.quat.multiplyQuaternions(pelvis,quat).normalize()
      q.multiplyQuaternions(frame.quat,inverse).normalize().toArray(palette,8*i)
      move.copy(restPos).applyQuaternion(q).negate().add(frame.pos)
      dual.set(.5*move.x,.5*move.y,.5*move.z,0).multiply(q).toArray(palette,8*i+4)
    }
    for (let i=0; i<caps.length; i++) {
      const fit = caps[i], c = capsules[i], frame = frames[fit.bone]
      c.a.copy(fit.a).applyQuaternion(frame.quat).add(frame.pos)
      c.b.copy(fit.b).applyQuaternion(frame.quat).add(frame.pos)
      const delta = clamp(muscleRadiiDelta?.[i] ?? 0,-.005,.012)
      c.r0 = fit.r0 + delta
      c.r1 = fit.r1 + delta
      if (!female && (i === 13 || i === 14)) {
        const side = i-13
        const flex = smooth(-sides[side].knee.rotation.z, .75, 2.58)
        // Follow the patellar roll at full flexion. A muscle delta may
        // widen the soft thigh, but cannot shrink the knee clearance.
        c.b.add(move.set(.010*flex,.010*flex,(2*side-1)*.002*flex)
          .applyQuaternion(frame.quat))
        c.r1 = fit.r1 + .014*flex + Math.max(0,delta)
      }
      const j = 8*i
      c.a.toArray(packed,j)
      packed[j+3] = c.r0
      c.b.toArray(packed,j+4)
      packed[j+7] = c.r1
    }
    for (let i=0; i<2; i++) {
      const palm = handCapsules[16*i], frame = frames[arms[i][2]]
      palm.a.copy(frame.pos)
      palm.b.copy(palmOffset).applyQuaternion(frame.quat).add(frame.pos)
      palm.r0 = female ? .025 : .027
      palm.r1 = female ? .022 : .024
      for (let j=0; j<15; j++) {
        const id = 17+15*i+j, digit = handCapsules[16*i+1+j]
        const link = j % 3, finger = Math.floor(j/3)
        digit.a.copy(frames[id].pos)
        if (link !== 2) digit.b.copy(frames[id+1].pos)
        else {
          // Extend the terminal phalanx along its own post-cup frame.
          tip.copy(bones[id].joint.position).normalize().multiplyScalar(fingerTip[finger])
          digit.b.copy(tip).applyQuaternion(frames[id].quat).add(digit.a)
        }
        const pad = fingerPad[finger] * (female ? .93 : 1)
        digit.r0 = pad * (1 - .10*link)
        digit.r1 = pad * (1 - .10*(link+1))
      }
    }
  }

  function samplePoint(geometry, idx, out) {
    const {position, castIndex, castWeight} = geometry.attributes
    let strongest = 0
    for (let k=1; k<4; k++) if (castWeight.getComponent(idx,k) > castWeight.getComponent(idx,strongest)) strongest = k
    const ref = 8*castIndex.getComponent(idx,strongest)
    let a=0,b=0,c=0,s=0,e=0,f=0,h=0,g=0
    for (let k=0; k<4; k++) {
      const j = 8*castIndex.getComponent(idx,k)
      const dot = palette[j]*palette[ref]+palette[j+1]*palette[ref+1]+palette[j+2]*palette[ref+2]+palette[j+3]*palette[ref+3]
      const w = castWeight.getComponent(idx,k) * (dot < 0 ? -1 : 1)
      a+=w*palette[j]; b+=w*palette[j+1]; c+=w*palette[j+2]; s+=w*palette[j+3]
      e+=w*palette[j+4]; f+=w*palette[j+5]; h+=w*palette[j+6]; g+=w*palette[j+7]
    }
    out.fromBufferAttribute(position,idx)
    sculptPoint(geometry,idx,capWeights.value,out,toePoint.value)
    const {x,y,z} = out, k = 2/Math.max(a*a+b*b+c*c+s*s,1e-12)
    const u=b*z-c*y+e, v=c*x-a*z+f, w=a*y-b*x+h
    return out.set(x+k*(s*u+b*w-c*v-g*a),y+k*(s*v+c*u-a*w-g*b),z+k*(s*w+a*v-b*u-g*c))
  }

  update()
  return {uniform:{value:palette}, capWeights, toePoint, capsulesUniform:{value:packed},
    capsules, handCapsules, boneFrames:frames, update, samplePoint}
}
