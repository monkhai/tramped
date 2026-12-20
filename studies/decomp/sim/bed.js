// bed.js — the spring-node trampoline bed (Trampoline / Node / Spring / NodeJoint), docs/bed.md.
// Confirmed from code [C] unless marked; Newton-side behaviour (integration, contacts) is in rigid.js.
//
// Knob: springScale (config.springScale, default 1 = as decoded). Every spring force F from the
// @0x4012b0 law is multiplied by it. The decoded bed is ≈2× too stiff vs. the traces and ≈0.53 fits
// contact time and depth on all three beds (docs/bed.md §9). This is NOT a game constant; it is an
// explicit fudge so experiments can run with a realistic bed. Keep the default at 1 in tests.
import { Body, add, sub, scale, dot, cross, len, qrot, norm } from './rigid.js';

export const NODE_TYPE = 30001;   // OgreNewt::Body +0x14 tag of bed nodes (@0x404a3d)
export const FRAME_TYPE = 3000;   // frame TreeCollision body (not simulated here)
const ANCHOR_DIST = 0.5;          // literal 0x486bf8: out-spring anchor distance
const DIAG = 0.3;                 // literal 0x486cb8: diagonal attach fraction
const NODE_GRAVITY = -9.8;        // literal 0x486c64 (force callback @0x4030a0)
const NODE_ANG_DAMP = 0.9;        // literal 0x486c88 NewtonBodySetAngularDamping(0.9,0.9,0.9) (@0x403956)

/**
 * Spring::applyForce @0x4012b0 — implicit spring-damper, evaluated once per physics step.
 *   F = (k·x + c·ẋ + k·dt·ẋ) / (1 + c·dt + k·dt²)
 * The first end whose force callback runs computes and caches F; if x < 0 that end gets nothing
 * (early return) while the other end still applies −n·F/m (slack quirk). Force is DIVIDED by the
 * node mass before NewtonBodyAddForce (@0x4015b5). Velocities use the UNROTATED local offsets.
 */
export class Spring {
  constructor(A, offA, B, offB, k, c, stretch, anchor) {
    Object.assign(this, { A, offA, B, offB, k, c, anchor });
    const pa = add(A.pos, qrot(A.q, offA));
    const pb = B ? add(B.pos, qrot(B.q, offB)) : anchor;
    this.L0 = len(sub(pb, pa)) * stretch;   // FUN_004019c0: rest length = build distance · stretch
    this.frame = -1;
    this.F = 0; this.n = [0, 0, 0]; this.x = 0; this.pa = pa; this.pb = pb;
  }
  /** the spring math, exposed for unit tests */
  static force(k, c, x, xdot, dt) { return (k * x + c * xdot + k * dt * xdot) / (1 + c * dt + k * dt * dt); }

  apply(node, counter, dt, springScale) {
    let computing = false;
    if (this.frame !== counter) {
      computing = true;
      this.frame = counter;
      const A = this.A, B = this.B;
      const pa = add(A.pos, qrot(A.q, this.offA));
      const pb = B ? add(B.pos, qrot(B.q, this.offB)) : this.anchor;
      const va = add(cross(A.omega, this.offA), A.vel);                       // quirk: offA not rotated
      const vb = B ? add(cross(B.omega, this.offB), B.vel) : [0, 0, 0];
      const n = norm(sub(pb, pa));
      const x = dot(n, pb) - dot(n, pa) - this.L0;
      const xdot = dot(n, vb) - dot(n, va);
      this.F = springScale * Spring.force(this.k, this.c, x, xdot, dt);
      Object.assign(this, { n, x, pa, pb });
    }
    if (this.x < 0 && computing) return;                                      // slack quirk
    if (node === this.A) node.addForceAtPoint(scale(this.n, this.F / node.mass), this.pa);
    else node.addForceAtPoint(scale(this.n, -this.F / node.mass), this.pb);
  }
}

/**
 * NodeJoint (@0x4016f0, SubmitConstraints @0x401aa0): tilt limit only. pin = q·(0,−1,0) vs world down.
 * If θ > limit: AddAngularRow(θ − limit, â) and AddAngularRow(0, â × d1). No linear rows. [C]
 * Solved as velocity projections (NEWTON-SUBSTITUTE N5).
 */
export class NodeJoint {
  constructor(node, limitDeg) { this.node = node; this.limit = limitDeg * Math.PI / 180; this.active = false; }
  submit(h) {
    const d0 = qrot(this.node.q, [0, -1, 0]), d1 = [0, -1, 0];
    const a = cross(d0, d1), s = len(a);
    const theta = Math.asin(Math.min(1, s));
    this.active = theta > this.limit && s > 1e-9;
    if (!this.active) return;
    this.axis = scale(a, 1 / s);
    this.axis2 = norm(cross(this.axis, d1));
    this.target = (theta - this.limit) / h;
  }
  solve() {
    if (!this.active) return;
    const b = this.node;
    for (const [ax, tgt] of [[this.axis, this.target], [this.axis2, 0]]) {
      const k = dot(ax, b.invInertiaWorld(ax));
      const dw = tgt - dot(ax, b.omega);
      b.omega = add(b.omega, b.invInertiaWorld(scale(ax, dw / k)));
    }
  }
}

/** Trampoline::load @0x403d40 geometry + topology. T = parsed XML (config.loadTrampoline). */
export class Bed {
  constructor(T, { springScale = 1, slackFirst = 'A', nodeLinearDamping = 0.1, origin = [0, 0, 0] } = {}) {
    this.T = T; this.springScale = springScale; this.slackFirst = slackFirst;
    this.nX = Math.trunc(T.numX / 2); this.nZ = Math.trunc(T.numZ / 2);   // nodes = NumSprings/2 (@0x40473d)
    this.dx = (T.sx - 2 * T.outL) / this.nX; this.dz = (T.sz - 2 * T.outL) / this.nZ;  // outL = margin only
    this.bx = T.sf * this.dx; this.by = T.th * this.dx; this.bz = T.sf * this.dz;     // thickness × cellX
    this.counter = 0;          // DAT_004a3004, wraps 10000 → 1 (@0x401cd0)
    this.origin = origin;
    this.centre = add(origin, [0, T.height, 0]);   // getBedCentre @0x4017f0
    const m = T.mass, [bx, by, bz] = [this.bx, this.by, this.bz];
    const inertia = [m * (by * by + bz * bz) / 12, m * (bx * bx + bz * bz) / 12, m * (bx * bx + by * by) / 12];
    this.nodes = [];
    for (let j = 0; j < this.nZ; j++) for (let i = 0; i < this.nX; i++) {
      const node = new Body({
        type: NODE_TYPE, mass: m, inertia,
        pos: add(origin, [(i - (this.nX - 1) / 2) * this.dx, T.height, (j - (this.nZ - 1) / 2) * this.dz]),
        linearDamping: nodeLinearDamping, angularDamping: [NODE_ANG_DAMP, NODE_ANG_DAMP, NODE_ANG_DAMP],
      });
      node.i = i; node.j = j; node.index = j * this.nX + i; node.springs = []; node.bed = this;
      node.forceCallback = (b, h) => this.nodeForceCallback(b, h);
      this.nodes.push(node);
    }
    this.springs = [];
    this.joints = this.nodes.map((n) => new NodeJoint(n, T.limit));
    this.#buildSprings();
  }

  N(i, j) { return this.nodes[j * this.nX + i]; }

  #add(A, offA, B, offB, k, c, stretch, anchor) {
    const s = new Spring(A, offA, B, offB, k, c, stretch, anchor);
    s.kind = B ? 'in' : 'out';
    A.springs.push(s); if (B) B.springs.push(s);     // pushed to A, B and Trampoline+0x50
    this.springs.push(s);
  }

  #buildSprings() {
    const T = this.T, so = T.so, { bx, bz, nX, nZ } = this;
    // out springs, z edges (@0x404b88). Quirk: loop steps j += nZ−1 with bound j < nX.
    for (let i = 0; i < nX; i++) for (let s = -1; s <= 1; s += 2) for (let j = 0; j < nX; j += nZ - 1) {
      if (j >= nZ) break;
      const d = j !== 0 ? 1 : -1, A = this.N(i, j);
      const off = [s * so * bx / 2, 0, d * bz / 2];
      const pA = add(A.pos, off);
      this.#add(A, off, null, null, T.outC, T.outD, T.outS, add(pA, [0, 0, ANCHOR_DIST * d]));
    }
    // out springs, x edges (@0x404e78)
    for (let j = 0; j < nZ; j++) for (let s = -1; s <= 1; s += 2) for (let i = 0; i < nX; i += nX - 1) {
      const d = i !== 0 ? 1 : -1, A = this.N(i, j);
      const off = [d * bx / 2, 0, s * so * bz / 2];
      const pA = add(A.pos, off);
      this.#add(A, off, null, null, T.outC, T.outD, T.outS, add(pA, [ANCHOR_DIST * d, 0, 0]));
    }
    // in springs (@0x405165): +x, +x+z diagonal, +z, −x+z (asymmetric offsets as in the binary)
    for (let j = 0; j < nZ; j++) for (let i = 0; i < nX; i++) {
      const A = this.N(i, j);
      if (i < nX - 1) this.#add(A, [so * bx / 2, 0, 0], this.N(i + 1, j), [-so * bx / 2, 0, 0], T.inC, T.inD, T.inS);
      if (i < nX - 1 && j < nZ - 1) this.#add(A, [DIAG * bx, 0, DIAG * bz], this.N(i + 1, j + 1), [-DIAG * bx, 0, -DIAG * bz], T.inC, T.inD, T.inS);
      if (j < nZ - 1) this.#add(A, [0, 0, so * bz / 2], this.N(i, j + 1), [0, 0, -so * bz / 2], T.inC, T.inD, T.inS);
      if (i > 0 && j < nZ - 1) this.#add(A, [-DIAG * bx, 0, so * bz / 2], this.N(i - 1, j + 1), [DIAG * bx, 0, -so * bz / 2], T.inC, T.inD, T.inS);
    }
  }

  /** @0x4030a0: springs then gravity (gravity NOT divided by mass, springs are) */
  nodeForceCallback(node, h) {
    for (const s of node.springs) s.apply(node, this.counter, h, this.springScale);
    node.addForce([0, NODE_GRAVITY * node.mass, 0]);
  }

  /** Trampoline::beginPhysicsStep @0x401cd0 */
  beginPhysicsStep() { this.counter = this.counter >= 10000 ? 1 : this.counter + 1; }

  /** add nodes + joints to a RigidWorld; body order decides which spring end computes first */
  addTo(world) {
    const order = this.slackFirst === 'B' ? [...this.nodes].reverse() : this.nodes;
    for (const n of order) world.addBody(n);
    for (const j of this.joints) world.joints.push(j);
    this.world = world;
  }

  /** contact candidates against an ellipsoid E={c,q,r}: node boxes, half extents */
  boxes() { return this.nodes.map((n) => ({ node: n, pos: n.pos, q: n.q, half: [this.bx / 2, this.by / 2, this.bz / 2] })); }

  snapshot() { return this.nodes.map((n) => [n.pos.slice(), n.q.slice(), n.vel.slice(), n.omega.slice()]); }
  restore(s) { s.forEach(([p, q, v, w], k) => { const n = this.nodes[k]; n.pos = p.slice(); n.q = q.slice(); n.vel = v.slice(); n.omega = w.slice(); }); }

  /** mean y of the nodes nearest the centre (diagnostics) */
  centreY() {
    const c = this.nodes.filter((n) => Math.abs(n.pos[0] - this.centre[0]) < this.dx && Math.abs(n.pos[2] - this.centre[2]) < this.dz);
    return c.reduce((a, n) => a + n.pos[1], 0) / c.length;
  }
}
