// rigid.js — minimal rigid-body integrator standing in for Newton Game Dynamics 1.5x (closed source).
//
// EVERY assumption about Newton lives in this file and is tagged NEWTON-SUBSTITUTE. What is confirmed
// from the game code (and therefore NOT a Newton assumption) is only *what the game asks Newton to do*:
// bodies, masses, inertias (box formula @0x408b00), force callbacks, AddForce/AddTorque, AddBodyImpulse,
// SetVelocity/SetOmega, user-joint rows, contact callbacks, NewtonUpdate(h) with h = 0.005.
//
// NEWTON-SUBSTITUTE list (each is a knob in config.SIM_DEFAULTS where it has a number):
//  N1 integration: semi-implicit Euler. v += F/m·h, ω += I⁻¹τ·h, then constraints/contacts at velocity
//     level, then damping, then x += v·h, q += ½ω⊗q·h. Gyroscopic terms ignored.
//  N2 damping: viscous v *= (1 − c·h) for the body's own damping coefficient, plus an optional extra
//     per-step attenuation (1 − implicitDamping) on every body. Traces: 85 recordings decay at −0.0205 /s
//     (= 1e-4 per step), the 3 shipped-config recordings at −0.0003 /s (≈ viscous 1e-4 only). 'perStep'
//     mode (v *= 1 − c) is the other reading of NewtonBodySetLinearDamping; with the nodes' default 0.1
//     it gives ×0.9 per step and a passive rebound of 0.70 instead of the traces' 0.85, so it is rejected.
//  N3 contacts: sequential impulses (contactIterations), per contact one normal row with restitution
//     (elasticity 0.4 when approaching faster than restitutionThreshold) and a softness bias that removes
//     softness·penetration per step, plus two Coulomb friction rows (μ = contactFriction).
//  N4 collision: athlete ellipsoid vs node box *top face only*: the contact normal is the node's +Y axis,
//     the contact point is where the line along that normal through the ellipsoid's lowest point (clamped
//     to the face) enters the ellipsoid. No box sides/edges, no frame mesh. One contact per node.
//  N5 joint rows are solved as velocity projections, stiffness 1 (error removed in one step), interleaved
//     with the contact iterations.
//  N6 a contact "exists" (and fires the material callback, TrampContact) when penetration > −contactMargin.
//  N7 ground: no ground body; an athlete below y = groundY sets the "hitOther" contact flag.

// ---------------------------------------------------------------------------------------------
// vector / quaternion helpers (quaternions are [w, x, y, z] like the traces)
// ---------------------------------------------------------------------------------------------
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export function qrot(q, v) {
  const [w, x, y, z] = q;
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}
export const qconj = (q) => [q[0], -q[1], -q[2], -q[3]];
export const qmul = (a, b) => [
  a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
  a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
  a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
  a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
];
export const qnorm = (q) => { const l = Math.hypot(...q) || 1; return q.map((x) => x / l); };
export const qaxis = (axis, ang) => { const s = Math.sin(ang / 2); return [Math.cos(ang / 2), axis[0] * s, axis[1] * s, axis[2] * s]; };
export function qintegrate(q, w, h) {
  const dq = qmul([0, w[0], w[1], w[2]], q);
  return qnorm([q[0] + 0.5 * h * dq[0], q[1] + 0.5 * h * dq[1], q[2] + 0.5 * h * dq[2], q[3] + 0.5 * h * dq[3]]);
}

// ---------------------------------------------------------------------------------------------
// Body
// ---------------------------------------------------------------------------------------------
let nextId = 0;
export class Body {
  /** @param o {mass, inertia:[Ix,Iy,Iz] (body frame), pos, q, type, linearDamping, angularDamping:[3]} */
  constructor(o) {
    this.id = nextId++;
    this.type = o.type ?? 0;
    this.mass = o.mass;
    this.inertia = o.inertia.slice();
    this.pos = (o.pos ?? [0, 0, 0]).slice();
    this.q = (o.q ?? [1, 0, 0, 0]).slice();
    this.vel = [0, 0, 0];
    this.omega = [0, 0, 0];
    this.force = [0, 0, 0];
    this.torque = [0, 0, 0];
    this.linearDamping = o.linearDamping ?? 0.1;        // Newton default [I]
    this.angularDamping = (o.angularDamping ?? [0.1, 0.1, 0.1]).slice();
    this.forceCallback = o.forceCallback ?? null;
    // DOF locks used by the effective-mass computation of contacts (planar athlete, CJTramp).
    this.lock = { linZ: false, angX: false, angY: false, angZ: false };
    this.userData = o.userData ?? null;
  }
  setMassMatrix(mass, inertia) { this.mass = mass; this.inertia = inertia.slice(); }
  addForce(f) { this.force = add(this.force, f); }
  addTorque(t) { this.torque = add(this.torque, t); }
  /** OgreNewt Body::addGlobalForce(force, point): force + torque (point − pos) × force */
  addForceAtPoint(f, p) { this.addForce(f); this.addTorque(cross(sub(p, this.pos), f)); }
  /** world-space I⁻¹·v */
  invInertiaWorld(v) {
    const l = qrot(qconj(this.q), v);
    return qrot(this.q, [l[0] / this.inertia[0], l[1] / this.inertia[1], l[2] / this.inertia[2]]);
  }
  velocityAt(p) { return add(this.vel, cross(this.omega, sub(p, this.pos))); }
  /** response Δv (world) of an impulse J applied at point p, honouring DOF locks */
  impulseResponse(J, p) {
    const r = sub(p, this.pos);
    let dv = scale(J, 1 / this.mass);
    if (this.lock.linZ) dv[2] = 0;
    let dw = this.invInertiaWorld(cross(r, J));
    if (this.lock.angX) dw[0] = 0;
    if (this.lock.angY) dw[1] = 0;
    if (this.lock.angZ) dw[2] = 0;
    return { dv, dw };
  }
  applyImpulse(J, p) {
    const { dv, dw } = this.impulseResponse(J, p);
    this.vel = add(this.vel, dv);
    this.omega = add(this.omega, dw);
  }
}

// effective-mass denominator for a unit impulse along n at point p on body b (sign +1) and c (sign −1)
function kTerm(body, p, n) {
  if (!body) return 0;
  const { dv, dw } = body.impulseResponse(n, p);
  return dot(n, add(dv, cross(dw, sub(p, body.pos))));
}

// ---------------------------------------------------------------------------------------------
// Ellipsoid vs box-top contact (NEWTON-SUBSTITUTE N4)
// ---------------------------------------------------------------------------------------------
/**
 * @param E {c, q, r} ellipsoid centre, orientation, semi-axes
 * @param B {pos, q, half:[hx,hy,hz]} box
 * @returns null or {point, normal, pen}
 */
export function ellipsoidBoxTop(E, B, margin) {
  const up = qrot(B.q, [0, 1, 0]);
  // lowest point of the ellipsoid along −up (support point): c − R·(r²⊙u)/|r⊙u|, u = Rᵀ·up
  const u = qrot(qconj(E.q), up);
  const ru = [E.r[0] * u[0], E.r[1] * u[1], E.r[2] * u[2]];
  const lr = len(ru);
  if (lr === 0) return null;
  const sLocal = [-E.r[0] * ru[0] / lr, -E.r[1] * ru[1] / lr, -E.r[2] * ru[2] / lr];
  const support = add(E.c, qrot(E.q, sLocal));
  // project onto the box-top plane in box coordinates and clamp to the face
  const rel = qrot(qconj(B.q), sub(support, B.pos));
  const fx = Math.min(Math.max(rel[0], -B.half[0]), B.half[0]);
  const fz = Math.min(Math.max(rel[2], -B.half[2]), B.half[2]);
  const faceTop = B.half[1];
  // line through (fx, ·, fz) along up: find where it enters the ellipsoid (lower root)
  const P0 = add(B.pos, qrot(B.q, [fx, faceTop, fz]));       // point on the top face
  const o = qrot(qconj(E.q), sub(P0, E.c));
  const d = u;
  const inv2 = [1 / (E.r[0] * E.r[0]), 1 / (E.r[1] * E.r[1]), 1 / (E.r[2] * E.r[2])];
  const a = d[0] * d[0] * inv2[0] + d[1] * d[1] * inv2[1] + d[2] * d[2] * inv2[2];
  const b = 2 * (o[0] * d[0] * inv2[0] + o[1] * d[1] * inv2[1] + o[2] * d[2] * inv2[2]);
  const cc = o[0] * o[0] * inv2[0] + o[1] * o[1] * inv2[1] + o[2] * o[2] * inv2[2] - 1;
  const disc = b * b - 4 * a * cc;
  if (disc < 0) return null;
  const s = (-b - Math.sqrt(disc)) / (2 * a);  // entry along +up from the face: s < 0 means penetration
  const pen = -s;
  if (pen < -margin) return null;
  const point = add(P0, scale(up, s));
  return { point, normal: up, pen };
}

// ---------------------------------------------------------------------------------------------
// World
// ---------------------------------------------------------------------------------------------
export class RigidWorld {
  constructor(opts = {}) {
    this.o = {
      contactRestitution: 0.4, contactSoftness: 0.1, contactFriction: 0.5, contactMargin: 0.005,
      contactIterations: 12, restitutionThreshold: 0.5, dampingModel: 'viscous', implicitDamping: 0,
      ...opts,
    };
    this.bodies = [];
    this.joints = [];          // objects with submit(h) (once per step) and solve(h) (each iteration)
    this.contactGenerators = []; // functions(world) -> [{a, b, point, normal, pen, onContact}]
    this.contacts = [];
    this.timeStep = 0.005;     // NewtonGetTimeStep
  }
  addBody(b) { this.bodies.push(b); return b; }
  removeBody(b) { this.bodies = this.bodies.filter((x) => x !== b); }

  /** NewtonUpdate(world, h) */
  update(h) {
    this.timeStep = h;
    const o = this.o;
    // 1. force callbacks (Newton calls them in body order; the bed's spring cache relies on it)
    for (const b of this.bodies) { b.force = [0, 0, 0]; b.torque = [0, 0, 0]; if (b.forceCallback) b.forceCallback(b, h); }
    // 2. integrate external forces into velocities (N1)
    for (const b of this.bodies) {
      b.vel = add(b.vel, scale(b.force, h / b.mass));
      b.omega = add(b.omega, scale(b.invInertiaWorld(b.torque), h));
    }
    // 3. contacts (collision at the start-of-step positions) + joint rows
    const contacts = [];
    for (const gen of this.contactGenerators) for (const c of gen(this)) contacts.push(c);
    for (const c of contacts) {
      const vn0 = dot(c.normal, sub(c.a.velocityAt(c.point), c.b ? c.b.velocityAt(c.point) : [0, 0, 0]));
      c.bounce = vn0 < -o.restitutionThreshold ? -o.contactRestitution * vn0 : 0;
      c.bias = Math.max(0, c.pen) * o.contactSoftness / h;
      c.lambdaN = 0;
      const t1 = norm(Math.abs(c.normal[0]) < 0.9 ? cross(c.normal, [1, 0, 0]) : cross(c.normal, [0, 0, 1]));
      c.tangents = [t1, cross(c.normal, t1)];
      c.lambdaT = [0, 0];
      if (c.onContact) c.onContact(c);
    }
    this.contacts = contacts;
    for (const j of this.joints) j.submit?.(h);
    for (let it = 0; it < o.contactIterations; it++) {
      for (const c of contacts) this.#solveContact(c);
      for (const j of this.joints) j.solve?.(h);
    }
    for (const j of this.joints) j.finish?.(h);
    // 4. damping (N2)
    for (const b of this.bodies) {
      const fl = o.dampingModel === 'perStep' ? 1 - b.linearDamping : 1 - b.linearDamping * h;
      b.vel = scale(b.vel, Math.max(0, fl) * (1 - o.implicitDamping));
      b.omega = b.omega.map((w, k) => {
        const fa = o.dampingModel === 'perStep' ? 1 - b.angularDamping[k] : 1 - b.angularDamping[k] * h;
        return w * Math.max(0, fa) * (1 - o.implicitDamping);
      });
    }
    // 5. integrate positions
    for (const b of this.bodies) {
      b.pos = add(b.pos, scale(b.vel, h));
      b.q = qintegrate(b.q, b.omega, h);
    }
  }

  #solveContact(c) {
    const { a, b, point: p, normal: n } = c;
    const rel = () => sub(a.velocityAt(p), b ? b.velocityAt(p) : [0, 0, 0]);
    const apply = (dir, lam) => { a.applyImpulse(scale(dir, lam), p); if (b) b.applyImpulse(scale(dir, -lam), p); };
    // normal row
    const kN = kTerm(a, p, n) + kTerm(b, p, n);
    if (kN <= 0) return;
    const vn = dot(n, rel());
    const target = Math.max(c.bounce, c.bias);
    let dl = (target - vn) / kN;
    const old = c.lambdaN; c.lambdaN = Math.max(0, old + dl); dl = c.lambdaN - old;
    if (dl !== 0) apply(n, dl);
    // friction rows
    const mu = this.o.contactFriction;
    for (let k = 0; k < 2; k++) {
      const t = c.tangents[k];
      const kT = kTerm(a, p, t) + kTerm(b, p, t);
      if (kT <= 0) continue;
      let dt = -dot(t, rel()) / kT;
      const lim = mu * c.lambdaN;
      const oldT = c.lambdaT[k]; c.lambdaT[k] = Math.min(lim, Math.max(-lim, oldT + dt)); dt = c.lambdaT[k] - oldT;
      if (dt !== 0) apply(t, dt);
    }
  }
}
