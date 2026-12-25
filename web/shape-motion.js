import {fps,sample} from '../transition/motion.js'

const clamp = n => Math.min(1,Math.max(0,n))
const ease = n => n*n*(3-2*n)

// A takeoff clip begins at liftoff. Its extended reach must be paid for only
// once. A later request can skip the lead-in, but always keeps the actual
// fold and contact keys. A short custom clip keeps at least 60% of its time.
export function startShape(clip, pose, fromTakeoff, airborneSeconds, wrap, targetWrap=0) {
  const offset = fromTakeoff ? Math.min(airborneSeconds*fps, 12, clip.frames*.4) : 0
  const entry = sample(clip,offset)
  const matched = Object.keys(entry).every(k => pose[k] === entry[k])
  return {clip, pose, wrap, targetWrap, entry:matched ? null : entry, time:offset/fps, offset}
}

export function advanceShape(curve,dt) {
  curve.time += dt
  const {clip,pose,wrap,targetWrap,entry,offset} = curve
  const frame = curve.time*fps
  const done = frame >= clip.frames-1e-9
  const weight = done ? 1 : ease(clamp((frame-offset)/(clip.frames-offset)))
  const p = sample(clip,done ? clip.frames : frame)
  if (entry && !done) {
    const end = clip.keys[clip.frames]
    for (const k in p) {
      if (entry[k] === pose[k] && !clip.id?.endsWith('-straight')) continue
      // Transfer the authored fraction of joint travel to the actual start.
      // An almost finished tuck opens at the same rate as a finished one.
      // Progress is applied once. A second crossfade would slow the opening.
      const span = end[k]-entry[k]
      const progress = Math.abs(span)>1e-7 ? clamp((p[k]-entry[k])/span) : weight
      p[k] = pose[k] + (end[k]-pose[k])*progress
    }
  }
  return {pose:p,wrap:wrap+(targetWrap-wrap)*weight,done}
}
