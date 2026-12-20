// Adjust only the joints leading to the grabbed handle. For instance, grabbing
// a foot by the ankle moves the whole leg, while grabbing the toe points it.
const chains = {
  lumbar: ['lean'], middle: ['lumbar'], chest: ['middle'], shoulder: ['chest'],
  neck: ['lumbar', 'chest'], head: ['neck'],
  elbow: ['shoulder'], wrist: ['shoulder', 'elbow'], hand: ['wrist'],
  knee: ['hip'], ankle: ['hip', 'knee'], toe: ['ankle']
}

// A front view shows the limbs moving apart, whereas forward bends go
// directly into the screen. The rig mirrors these angles on the far side.
const frontalChains = {
  elbow: ['spread'], wrist: ['spread', 'elbowSide'], hand: ['wristSide'],
  knee: ['hipSide'], ankle: ['hipSide', 'kneeSide'], toe: ['ankleSide']
}

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
const dot = (a, b) => a.x * b.x + a.y * b.y

// Solve in screen pixels using the actual camera and rig. Each new pointer
// position starts from the previous solution so a limb follows a continuous arc.
export function createDrag({ key, pose, project, limits, frontal = false }) {
  const lateral = frontal && frontalChains[key]?.filter(k => Number.isFinite(pose[k]) && limits[k])
  const [a, b] = lateral?.length ? lateral : chains[key] || []
  let last = { ...pose }

  return (x, y) => {
    if (!a || !Number.isFinite(x) || !Number.isFinite(y)) return { ...last }

    let probes = 0
    function evaluate(p) {
      probes++
      const point = project(p)[key]
      const residual = { x: x - point.x, y: y - point.y }
      return { p, residual, error: dot(residual, residual) }
    }

    let best = evaluate(last)
    // A pass costs up to seven projections, including recovery probes.
    for (let i = 0; i < 7 && probes <= 29 && best.error > 0.01; i++) {
      const { p, residual, error } = best
      const bound = (name, step) => clamp(p[name] + step, ...limits[name])
      function tryStep(da, db) {
        const next = { ...p, [a]: bound(a, da) }
        if (b) next[b] = bound(b, db)
        const trial = evaluate(next)
        if (trial.error < best.error) best = trial
      }

      // Measure how a small rotation about each joint moves the cursor target.
      function slope(name) {
        if (!name) return { x: 0, y: 0 }
        const step = p[name] + 0.25 <= limits[name][1] ? 0.25 : -0.25
        const after = evaluate({ ...p, [name]: p[name] + step }).residual
        return { x: (residual.x - after.x) / step, y: (residual.y - after.y) / step }
      }
      const u = slope(a), v = slope(b)
      const damping = 0.0001 * Math.max(dot(u, u), dot(v, v), 1)
      const aa = dot(u, u) + damping, bb = dot(v, v) + damping, ab = dot(u, v)
      const ar = dot(u, residual), br = dot(v, residual)
      const det = aa * bb - ab * ab

      // Damped least squares, with a second pass on the free angle if its
      // neighbor hit a joint limit. Large jumps are split into smaller steps.
      const step = (name, d) => bound(name, clamp(d, -55, 55)) - p[name]
      let db = b ? step(b, (aa * br - ab * ar) / det) : 0
      const da = step(a, (ar - ab * db) / aa)
      if (b) db = step(b, (br - ab * da) / bb)
      tryStep(da, db)

      // Dragging a straight arm or leg out horizontally usually asks for a
      // point just beyond reach. Try the natural, straight-limb arc too.
      if (lateral && b && best.error > 0.01 && Math.abs(p[b]) < 30) {
        tryStep(step(a, (ar + ab * p[b]) / aa), -p[b])
      }
      if (best.error >= error) tryStep(da / 2, db / 2)
      if (best.error <= 0.01) break
      if (b && (det < aa * bb * 0.015 || best.error >= error)) {
        // A straight limb cannot move inward to first order. Probe a bend in
        // either direction while compensating at the parent joint.
        // An almost straight two-link limb shortens by roughly L * angle²/4.
        // Convert the local pixels-per-degree slope to an estimated length.
        const length = Math.sqrt(bb) * 180 / Math.PI
        const bend = clamp(2 * Math.sqrt(Math.sqrt(error) / length) * 180 / Math.PI, 4, 55)
        for (const d of [bend, -bend]) {
          const q = step(b, d)
          if (q === db) continue
          tryStep(step(a, (ar - ab * q) / aa), q)
        }
      } else if (!b && best.error > error * 0.99) {
        // A joint viewed along its radius can have zero screen-space slope.
        const probe = error < 64 ? 4 : 20
        tryStep(probe, 0)
        tryStep(-probe, 0)
      }
      if (error - best.error < 0.00001) break
    }
    last = best.p
    return { ...last }
  }
}
