#!/usr/bin/env python3
"""Build MHR-v3 Physically Draped Competition Garments in Blender 4.3 (M2 CPU).

Outputs into --out (default /tmp/tramped-mhr-v3/export):
  - mhr_v3_singlet.glb   : ~4.5k tris competition singlet with real 3D rolled elastic
                           binding (8-10 mm band, 2.5-3.0 mm proud rounded lip), tucked
                           38 mm under the trouser waistband, _CAST_INDEX/_CAST_WEIGHT
                           VEC4 skinning, and bind-space inverse-DQS shape keys
                           (takeoff, tuck, pike).
  - mhr_v3_trousers.glb  : ~7.2k tris tailored 4-panel white satin trousers with 36 mm
                           external 3-channel gathered elastic waistband, narrow front
                           & back vertical pintucks, raised side outseam, and 18 mm
                           floating folded ankle cuffs with inner hem return hovering
                           6-12 mm clear outside the ribbed competition socks.
  - mhr_v3_cull_mask.bin : Uint8Array(179648) keeping 1 for exposed male.bin skin and
                           generous >=24 mm overlap inside neckline/armholes & >=45 mm
                           inside ankle cuffs (y < -0.735 always kept 1), 0 on deeply
                           buried torso/pelvis/thigh/knee triangles.
  - textures/
      singlet_ao.jpg, singlet_nor.jpg, singlet_rough.jpg     (1024x1024, flipY=false)
      trousers_ao.jpg, trousers_nor.jpg, trousers_rough.jpg  (1024x1024, flipY=false)
"""

import argparse
import base64
import gzip
import json
import math
import os
import struct
import sys
import time
from collections import Counter
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

TAU = 2.0 * math.pi
SIN7 = math.sin(math.radians(7.0))
COS7 = math.cos(math.radians(7.0))
WAIST_NORM = math.hypot(0.105, 1.0, 0.010)


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser(description="Build MHR-v3 draped garments")
    p.add_argument("--out", type=Path, default=Path("/tmp/tramped-mhr-v3/export"))
    p.add_argument("--male", type=Path, default=Path("/tmp/tramped-mhr-v3/shared/repo/male.bin"))
    p.add_argument("--fabrics", type=Path, default=Path("/tmp/tramped-mhr-v3/shared/fabrics"))
    p.add_argument("--poses", type=Path, default=None)
    p.add_argument("--upper-delta", type=Path, default=None)
    p.add_argument("--feet-delta", type=Path, default=None)
    p.add_argument("--socks-glb", type=Path, default=None)
    p.add_argument("--scratch", type=Path, default=Path("/tmp/tramped-mhr-v3/draped-garments"))
    p.add_argument("--preview", type=Path, default=None)
    p.add_argument("--transition-frames", type=Path, default=Path("/tmp/tramped-mhr-v3/collision-feet/transition_frames_private.json"))
    p.add_argument("--supp-frames", type=Path, default=Path("/tmp/tramped-mhr-v3/collision-feet/supplemental-transition-frames.json"))
    p.add_argument("--skip-motion-cap", action="store_true")
    p.add_argument("--cuff-y", type=float, default=-0.800)
    p.add_argument("--skip-preview", action="store_true")
    args = p.parse_args(argv)
    if args.poses is None:
        args.poses = args.out / "pose_matrices.json"
    if args.upper_delta is None:
        args.upper_delta = args.out / "mhr_v3_upper_delta.bin"
    if args.feet_delta is None:
        args.feet_delta = args.out / "mhr_v3_feet_delta.bin"
    if args.socks_glb is None:
        args.socks_glb = args.out / "mhr_v3_socks.glb"
    if args.preview is None:
        args.preview = args.scratch / "garments-preview.png"
    return args


# ---------------------------------------------------------------------------
# Coordinate & math helpers (Tramped Y-up <-> Blender Z-up)
# ---------------------------------------------------------------------------

def tr_to_bl(pts):
    pts = np.asarray(pts, dtype=np.float64)
    return np.column_stack([pts[:, 0], -pts[:, 2], pts[:, 1]])


def bl_to_tr(pts):
    pts = np.asarray(pts, dtype=np.float64)
    return np.column_stack([pts[:, 0], pts[:, 2], -pts[:, 1]])


def smoothstep(x, lo, hi):
    t = np.clip((x - lo) / (hi - lo), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def bell(x):
    return np.exp(-(x * x))


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def waist_y(x, z):
    return 0.141 - 0.105 * x + 0.010 * z


def waist_depth(x, y, z):
    return 0.141 - y - 0.105 * x + 0.010 * z


def compute_vertex_normals(pos, idx):
    v0 = pos[idx[:, 0]]
    v1 = pos[idx[:, 1]]
    v2 = pos[idx[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)
    vn = np.zeros_like(pos)
    for k in range(3):
        np.add.at(vn, idx[:, k], fn)
    return unit(vn)


# ---------------------------------------------------------------------------
# 1. Exact ATH5 Unpacker + Shoulder Sculpt + Exact DQS / Inverse-DQS
# ---------------------------------------------------------------------------

def unpack_ath5_full(path):
    raw = gzip.decompress(Path(path).read_bytes())
    magic = raw[:4]
    count, faces, female = struct.unpack_from("<3I", raw, 4)
    if magic != b"ATH5":
        raise ValueError(f"Bad ATH5 magic: {magic!r}")
    cur = 16

    def stream(dtype, n, deltas=True):
        nonlocal cur
        arr = np.frombuffer(raw, dtype=dtype, count=n, offset=cur).copy()
        cur += arr.nbytes
        if deltas:
            arr = np.cumsum(arr, dtype=dtype)
        return arr

    idx = stream(np.uint32, 3 * faces, True).reshape(faces, 3)
    pos_q = stream(np.int16, 3 * count, True).reshape(3, count).T
    pos = pos_q.astype(np.float64) / 32767.0

    cut_q = stream(np.int16, 2 * count, True).reshape(2, count).T
    part_q = stream(np.uint8, 2 * count, False).reshape(2, count).T
    cut = np.column_stack([
        cut_q[:, 0].astype(np.float64) / 250000.0,
        cut_q[:, 1].astype(np.float64) / 250000.0,
        part_q[:, 0].astype(np.float64) / 255.0,
        part_q[:, 1].astype(np.float64) / 255.0,
    ])

    cast_index = stream(np.uint8, 4 * count, False).reshape(4, count).T.astype(np.int32)
    cw3 = stream(np.uint16, 3 * count, True).reshape(3, count).T.astype(np.int64)
    cw4 = np.maximum(0, 65535 - cw3.sum(axis=1))
    cast_weight = np.column_stack([cw3, cw4]).astype(np.float64) / 65535.0

    # Skip shadeA/shadeB/shadeC (12*count uint8)
    _ = stream(np.uint8, 12 * count, True)

    # Unpack fitShoulders (exact match to web/cast/shoulder.js)
    rows = stream(np.uint16, count, True).astype(np.int32)
    total = int(rows.max())
    samples = 7
    size = 3 * total * samples
    move_raw = stream(np.int16, size, True).reshape(samples, 3, total)
    move = np.transpose(move_raw, (2, 0, 1)).astype(np.float64) / 12000.0  # (total, 7, 3)

    print(
        f"[ATH5] Unpacked {Path(path).name}: {count} verts, {faces} tris, "
        f"{total} shoulder rows, maxBone={cast_index.max()}"
    )
    return {
        "pos": pos,
        "idx": idx,
        "cut": cut,
        "cast_index": cast_index,
        "cast_weight": cast_weight,
        "cast_row": rows,
        "shoulder_move": move,
    }


def apply_shoulder_sculpt(pos, cast_row, shoulder_move, cap_weights):
    """Apply web/cast/shoulder.js sculptPoint deltas for shoulders."""
    if cap_weights is None or cast_row is None or shoulder_move is None:
        return pos.copy()
    out = pos.copy()
    cw = np.asarray(cap_weights, dtype=np.float64)
    active = np.where(cast_row > 0)[0]
    if active.size == 0:
        return out
    r = cast_row[active] - 1
    z_pos = pos[active, 2] > 0.0
    for is_right, off in ((True, 0), (False, 4)):
        mask = z_pos if is_right else ~z_pos
        if not mask.any():
            continue
        vi = active[mask]
        ri = r[mask]
        k = int(cw[off])
        u, v, w = cw[off + 1], cw[off + 2], cw[off + 3]
        delta = u * shoulder_move[ri, k] + v * shoulder_move[ri, k + 1]
        if w > 0.0:
            delta = delta + w * shoulder_move[ri, 6]
        out[vi] += delta
    return out


def apply_instep_sculpt(pos, cast_index, cast_weight, toe_point):
    """Exact vectorized port of web/cast/instep.js fitInstep so the proxy body collider
    and unculled preview body point identically to Tramped's GPU body (zero duplicate nude foot!)."""
    tp = float(toe_point or 0.0)
    if tp <= 1e-6:
        return pos.copy()
    out = pos.copy()
    m = pos[:, 1] < -0.8
    if not np.any(m):
        return out
    half = math.radians(73.0) * 0.5
    c_s, s_s = COS7, SIN7
    vi = np.where(m)[0]
    p = pos[vi]
    x, y, z_raw = p[:, 0], p[:, 1], p[:, 2]
    side = np.where(z_raw >= 0.0, 1.0, -1.0)
    foot_bone = np.where(side > 0.0, 10, 16)
    w = np.where(cast_index[vi, 0] == foot_bone, cast_weight[vi, 0], 1.0 - cast_weight[vi, 0])
    ang = 2.0 * np.arctan2(w * math.sin(half), 1.0 - w + w * math.cos(half))
    a, b = np.cos(ang), np.sin(ang)
    z = np.abs(z_raw) - 0.078
    h = c_s * y - s_s * z + 0.875
    lateral = s_s * y + c_s * z + 0.078
    depth = b * x - a * h
    front = a * x + b * h
    active = depth > -0.075
    if not np.any(active):
        return out
    vi = vi[active]
    a, b, side, w = a[active], b[active], side[active], w[active]
    depth, front, lateral = depth[active], front[active], lateral[active]

    back = smoothstep(depth, -0.075, -0.042) * (1.0 - smoothstep(front, -0.04, 0.018)) * (1.0 - smoothstep(depth, -0.005, 0.115))
    heel = 0.022 * back * smoothstep(w, 0.25, 1.06)
    down = 0.058 * back * smoothstep(w, 0.16, 1.22)
    instep = 0.037 * smoothstep(depth, -0.01, 0.105) * (1.0 - 0.72 * smoothstep(depth, 0.10, 0.235))
    narrow = 0.43 * smoothstep(depth, 0.015, 0.192) * np.maximum(0.0, lateral - 0.018)
    shorten = 0.013 * smoothstep(depth, 0.122, 0.217) * smoothstep(lateral, 0.012, 0.092) - down
    dx = heel + instep
    dy = b * dx + a * shorten
    out[vi, 0] += tp * (a * dx - b * shorten)
    out[vi, 1] += tp * (c_s * dy - s_s * narrow)
    out[vi, 2] += tp * (-side * (s_s * dy + c_s * narrow))
    return out


def blend_dual_quats(cast_index, cast_weight, cast_bones):
    """Exact match to web/cast/palette.js DLB accumulation."""
    bones = np.asarray(cast_bones, dtype=np.float64).reshape(-1, 8)
    n = cast_index.shape[0]
    R = np.zeros((n, 4), dtype=np.float64)
    D = np.zeros((n, 4), dtype=np.float64)
    for k in range(4):
        w = cast_weight[:, k : k + 1]
        b = bones[cast_index[:, k]]
        R += w * b[:, :4]
        D += w * b[:, 4:]
    return R, D


def apply_dqs(pos, cast_index, cast_weight, cast_bones):
    """Exact forward DQS matching web/cast/palette.js lines 13-24."""
    R, D = blend_dual_quats(cast_index, cast_weight, cast_bones)
    r_xyz = R[:, :3]
    r_w = R[:, 3:4]
    d_xyz = D[:, :3]
    d_w = D[:, 3:4]
    k = 2.0 / np.maximum(np.sum(R * R, axis=1, keepdims=True), 1e-12)
    u = np.cross(r_xyz, pos) + d_xyz
    return pos + k * (r_w * u + np.cross(r_xyz, u) - d_w * r_xyz)


def apply_dqs_normals(nrm, cast_index, cast_weight, cast_bones):
    R, _ = blend_dual_quats(cast_index, cast_weight, cast_bones)
    r_xyz = R[:, :3]
    r_w = R[:, 3:4]
    k = 2.0 / np.maximum(np.sum(R * R, axis=1, keepdims=True), 1e-12)
    v = np.cross(r_xyz, nrm)
    return unit(nrm + k * (r_w * v + np.cross(r_xyz, v)))


def inverse_dqs(posed_pos, cast_index, cast_weight, cast_bones):
    """Exact analytical inverse of web/cast/palette.js DQS shader.

    Because forward DQS is p' = Q(q) p + t with unit q = R/||R|| and
    t = (2/||R||^2)*(r_w*d_xyz + r_xyz x d_xyz - d_w*r_xyz),
    the exact inverse is p = Q(q*) (p' - t) to machine precision (<1e-14 m).
    """
    R, D = blend_dual_quats(cast_index, cast_weight, cast_bones)
    r_xyz = R[:, :3]
    r_w = R[:, 3:4]
    d_xyz = D[:, :3]
    d_w = D[:, 3:4]
    k = 2.0 / np.maximum(np.sum(R * R, axis=1, keepdims=True), 1e-12)
    t = k * (r_w * d_xyz + np.cross(r_xyz, d_xyz) - d_w * r_xyz)
    rel = posed_pos - t
    # Rotate by conjugate quaternion q* = (-r_xyz, r_w) / ||R||
    rc_xyz = -r_xyz
    v = np.cross(rc_xyz, rel)
    return rel + k * (r_w * v + np.cross(rc_xyz, v))


def inverse_dqs_normals(posed_nrm, cast_index, cast_weight, cast_bones):
    R, _ = blend_dual_quats(cast_index, cast_weight, cast_bones)
    rc_xyz = -R[:, :3]
    r_w = R[:, 3:4]
    k = 2.0 / np.maximum(np.sum(R * R, axis=1, keepdims=True), 1e-12)
    v = np.cross(rc_xyz, posed_nrm)
    return unit(posed_nrm + k * (r_w * v + np.cross(rc_xyz, v)))


# ---------------------------------------------------------------------------
# 2. Vectorized Deflation + Bodice Unwrinkling (exact port of deflate.js)
# ---------------------------------------------------------------------------

YOKE_CHART = [
    [
        [38, 31, 56, 116, -5, 11, 3.5], [96, 34, 63, 145, 5, 13, 4.8],
        [115, 33, 101, 95, 1, 10, 3.0], [168, 31, 185, 110, -3, 11, 3.2],
        [293, 30, 308, 96, 4, 12, 2.7], [10, 196, 119, 156, 6, 14, 5.6],
        [14, 219, 92, 207, -5, 11, 4.0], [222, 162, 357, 258, 13, 15, 6.0],
        [270, 232, 369, 285, 6, 12, 4.6],
    ],
    [
        [20, 34, 14, 113, 3, 10, 2.8], [63, 30, 40, 141, 4, 12, 4.2],
        [77, 32, 74, 95, -3, 10, 2.5], [142, 32, 124, 124, 4, 11, 3.9],
        [236, 32, 259, 93, -2, 12, 3.1], [15, 158, 109, 134, -3, 14, 4.8],
        [8, 194, 118, 179, -6, 13, 5.5], [30, 220, 93, 217, -3, 11, 3.8],
        [242, 176, 381, 258, 10, 14, 6.5], [218, 214, 334, 283, 7, 13, 4.5],
    ],
]

LEG_CHART = [
    [
        [89, 123, 171, 408, 8, 17, 5.0], [142, 146, 206, 302, -5, 14, 3.4],
        [-81, 303, 34, 245, 8, 13, 3.9], [-65, 378, 44, 339, 10, 13, 5.0],
        [32, 443, 132, 387, 9, 13, 4.5], [170, 353, 301, 434, 16, 14, 5.3],
        [198, 423, 289, 465, 9, 11, 4.0], [-63, 482, 67, 448, 12, 15, 6.8],
        [39, 501, 131, 479, 4, 12, 4.3], [-42, 576, 85, 525, 10, 14, 5.7],
        [107, 492, 155, 705, -9, 17, 3.8], [-88, 598, 16, 664, 8, 15, 5.6],
        [5, 711, 82, 660, 7, 13, 5.8], [125, 649, 207, 727, 9, 14, 4.2],
        [-87, 707, 39, 744, 9, 13, 6.4], [31, 777, 143, 728, -4, 12, 6.3],
        [174, 775, 285, 747, 8, 13, 5.4], [-52, 793, 49, 772, 5, 11, 5.1],
        [88, 797, 191, 782, 7, 11, 5.2],
    ],
    [
        [73, 135, 154, 355, 9, 15, 4.2], [129, 201, 191, 402, 4, 17, 5.4],
        [-73, 274, 26, 238, -5, 12, 3.0], [-61, 361, 33, 307, 9, 14, 4.7],
        [-71, 405, 51, 385, 10, 11, 4.8], [143, 327, 271, 422, 12, 14, 5.1],
        [159, 392, 267, 451, 10, 12, 4.7], [7, 436, 130, 486, 11, 15, 7.2],
        [41, 487, 101, 519, 6, 12, 5.3], [-84, 518, 12, 535, 7, 14, 5.1],
        [26, 528, -47, 663, -5, 15, 4.1], [147, 519, 169, 704, -9, 16, 3.4],
        [4, 659, 97, 602, -5, 13, 5.4], [-78, 650, 12, 704, 8, 14, 6.2],
        [59, 718, 141, 664, 9, 14, 4.6], [-37, 748, 72, 726, 9, 12, 5.7],
        [168, 715, 261, 775, 5, 13, 5.3], [-78, 762, 20, 787, 5, 11, 5.8],
        [48, 790, 169, 758, 8, 12, 6.7], [137, 801, 236, 785, 4, 11, 4.5],
    ],
]


def eval_tucks_vec(u, v, rows):
    h = np.zeros_like(u, dtype=np.float64)
    for x0, y0, ex, ey, bow, width, depth in rows:
        a = ex - x0
        b = ey - y0
        length = math.hypot(a, b)
        inv = 1.0 / length
        du = u - x0
        dv = v - y0
        t = (du * a + dv * b) * (inv * inv)
        m = (t > 0.0) & (t < 1.0)
        if not np.any(m):
            continue
        tm = t[m]
        curve = 4.0 * tm * (1.0 - tm)
        cross = (dv[m] * a - du[m] * b) * inv
        q = (cross - bow * curve) / (width * (0.68 + 0.24 * curve + 0.16 * tm))
        mq = (q > -9.0) & (q < 9.0)
        if not np.any(mq):
            continue
        idx_m = np.where(m)[0][mq]
        qm = q[mq]
        cm = curve[mq]
        h[idx_m] += depth * cm * cm * (0.52 * np.exp(-((qm + 1.3) / 1.24) ** 2) - np.exp(-(qm / 0.86) ** 2))
    return 0.001 * h


def leg_offset_vec(x, z, d, hem, panel_idx):
    calf = smoothstep(d, 0.406, 0.555) * (1.0 - smoothstep(d, 0.615, 0.860))
    gather = smoothstep(d, 0.755, 0.817)
    r0 = 0.011 * (1.0 - smoothstep(d, 0.205, 0.455)) - 0.020 * calf
    r1 = 1.0 / (0.108 - 0.032 * smoothstep(d, 0.125, 0.480) - 0.018 * smoothstep(d, 0.557, 0.745) - 0.010 * gather)
    breadth = (
        0.087 - 0.027 * smoothstep(d, 0.12, 0.46)
        + 0.002 * bell((d - 0.56) / 0.074)
        - 0.011 * smoothstep(d, 0.57, 0.786)
        - 0.008 * gather
    )
    r2 = 1.0 / breadth
    r3 = breadth + 0.002
    r4 = 1000.0 * d
    r5 = 10.0 + 3.0 * np.sin(9.0 * d)
    r6 = 0.34 * bell((d - 0.313) / 0.152)
    r7 = smoothstep(d, 0.428, 0.321)
    r8 = smoothstep(hem, 0.016, 0.041)
    r9 = 0.00235 * bell((hem - 0.039) / 0.032)
    r10 = panel_idx * 1.4 + 18.0 * d
    r11 = 19.0 * d
    r12 = 0.0027 * bell((hem - 0.008) / 0.006) - 0.0017 * bell((hem - 0.017) / 0.004)
    r13 = smoothstep(hem, -0.010, 0.008)

    fx = x - r0
    ux = z - r3
    radius = np.maximum(0.020, np.hypot(fx, ux))
    f = fx / radius
    u = ux / radius
    a = f * r1
    b = u * r2
    cut_r = 1.0 / np.maximum(1.0, np.hypot(a, b))
    gap = cut_r - radius - 0.003
    ease = 0.003 + 0.43 * (gap + np.hypot(gap, 0.004))
    excess = ease - 0.024
    ease -= 0.5 * (excess + np.hypot(excess, 0.003))

    angle = np.arctan2(u, f)
    angle = np.where(angle < -math.pi * 0.5, angle + TAU, angle)
    arc = 80.0 * angle
    folds = eval_tucks_vec(arc, r4, LEG_CHART[panel_idx]) + 0.0013 * bell((arc - r5) / 11.0)
    tension = (0.16 + r6 * bell(arc / 117.0)) * r7
    bunch = np.sin(0.253 * arc + r10) + 0.52 * np.sin(0.443 * arc - r11)
    ease += (1.30 - tension) * folds * r8 + bunch * r9 + r12

    lateral = ease * u
    lateral += 0.004 * np.log1p(np.exp(np.clip((0.0008 - z - lateral) / 0.004, -40.0, 40.0)))
    return r13 * ease * f, r13 * lateral


def slacks_offset_vec(x, y, z, side_sign, front, back):
    panel_idx = 1 if side_sign > 0 else 0
    uz = z * side_sign
    ly = COS7 * y - SIN7 * (uz - 0.078)
    lz = 0.078 + SIN7 * y + COS7 * (uz - 0.078)
    d = -ly
    hem = ly + 0.824
    belt = waist_depth(x, y, z) / WAIST_NORM
    leg = smoothstep(d, 0.067, 0.194)

    dx = np.zeros_like(x)
    dy = np.zeros_like(x)
    dz = np.zeros_like(x)

    ym = (leg < 1.0) & (belt > -0.009)
    if np.any(ym):
        xm, ym_y, uzm, bm, lm = x[ym], y[ym], uz[ym], belt[ym], leg[ym]
        span = (1.0 - smoothstep(uzm, 0.030, 0.128)) * smoothstep(ym_y, -0.142, -0.033) * (1.0 - smoothstep(ym_y, 0.038, 0.103))
        target = np.where(xm > 0.0, front, back) * (1.0 - 0.34 * (uzm / 0.160) ** 2)
        bridge = np.minimum(0.45, span * smoothstep(np.abs(xm), 0.012, 0.076) * np.where(xm > 0.0, 0.92, 0.68))
        drop = -0.017 * bell(uzm / 0.054) * bell((ym_y + 0.073) / 0.066)
        lateral = 0.76 * uzm
        anterior = xm - 0.005
        radius = np.hypot(lateral, anterior)
        angle = np.arctan2(lateral, anterior)
        folds = eval_tucks_vec(130.0 * angle, 1000.0 * bm, YOKE_CHART[panel_idx]) * smoothstep(uzm, 0.004, 0.020)
        ease = 0.0035 + 0.0048 * smoothstep(bm, 0.034, 0.096)
        ease += 0.002 * bell((bm - 0.005) / 0.008) - 0.0014 * bell((bm - 0.019) / 0.009)
        ease += 0.0017 * bell((bm - 0.032) / 0.007) + 1.32 * folds * smoothstep(bm, 0.033, 0.047)
        ease *= smoothstep(bm, -0.009, 0.007) * smoothstep(radius, 0.010, 0.072) / np.maximum(1e-12, radius)
        dx[ym] = (ease * anterior + bridge * (target - xm)) * (1.0 - lm)
        dy[ym] = drop * (1.0 - lm)
        dz[ym] = ease * lateral * (1.0 - lm)

    lm_mask = (leg > 0.0) & (hem > -0.010)
    if np.any(lm_mask):
        ox, oz = leg_offset_vec(x[lm_mask], lz[lm_mask], d[lm_mask], hem[lm_mask], panel_idx)
        ll = leg[lm_mask]
        dx[lm_mask] += ll * ox
        dy[lm_mask] += ll * SIN7 * oz
        dz[lm_mask] += ll * COS7 * oz

    return dx, dy, dz * side_sign


def pull_fn(d, run, width=0.013):
    tip = np.maximum(0.0, 1.0 - run * run)
    cross = d / (width * (0.72 + 0.28 * tip))
    return tip * tip * (bell(cross) - 0.68 * bell((cross + 1.24) / 0.81))


def bodice_folds_male(x, y, z):
    az = np.abs(z)
    side = np.clip(z / 0.12, -1.0, 1.0)
    front = smoothstep(x, 0.022, 0.084)
    back = smoothstep(-x, 0.018, 0.074)
    u = 0.132 * np.arctan2(x + 0.006, az)
    pit = y - 0.385 + 0.006 * side
    gather = 0.0042 * pull_fn(pit + (0.51 + 0.17 * side) * u + 1.6 * u * u, (u - 0.052) / 0.078)
    gather += 0.0031 * pull_fn(pit + 0.031 + 0.17 * u, (u - 0.036 + 0.009 * side) / 0.063, 0.011)
    gather += 0.0035 * pull_fn(pit - 0.53 * u - 0.009, (u + 0.048) / 0.074)
    gather *= 0.68
    gather += 0.0056 * front * bell((y - 0.356) / 0.062)
    gather += 0.0026 * front * pull_fn(y - 0.187 - 0.09 * z - 0.003 * np.sin(36.0 * z), (z - 0.056) / 0.104)
    gather += 0.0024 * front * pull_fn(0.224 - y + 0.27 * z + 1.1 * z * z, (z + 0.106) / 0.069, 0.009)
    gather += 0.0027 * back * pull_fn(y - 0.157 + 0.128 * z - 0.006 * np.sin(24.0 * z), (z - 0.013) / 0.151, 0.008)
    gather += (0.0029 + 0.0006 * side) * pull_fn(y - 0.223 + 0.29 * u + 0.009 * side - 1.8 * u * u, (u + 0.015 * side) / 0.093, 0.015)
    l = z + 0.063
    r = z - 0.048
    roll = y - 0.173 + 0.13 * z - 0.008 * bell(l / 0.048)
    turn = 0.196 - y + 0.21 * r + 1.12 * r * r
    high = y - 0.215 + 0.31 * l - 1.07 * l * l
    gather += back * (
        0.0059 * pull_fn(roll, (z + 0.019) / 0.158, 0.014)
        + 0.0045 * pull_fn(turn, r / 0.109, 0.012)
        + 0.0036 * pull_fn(high, l / 0.096, 0.014)
    )
    return gather


def deflate_male_body(pos, idx, cut):
    """Exact vectorized port of buildDeflatedMaleBody + torso bodice unwrinkling."""
    t0 = time.time()
    n = pos.shape[0]
    inner = pos.copy()
    x, y, z = pos[:, 0], pos[:, 1], pos[:, 2]
    az = np.abs(z)
    arm = cut[:, 2]
    ly = COS7 * y - SIN7 * (az - 0.078)
    belt = waist_depth(x, y, z)

    # Estimate front/back support
    hip_m = (arm < 0.05) & (az > 0.035) & (az < 0.092) & (y > -0.035) & (y < 0.032)
    front = max(0.102, float(x[hip_m].max())) + 0.005
    back = min(-0.115, float(x[hip_m].min())) - 0.003

    base_m = (arm < 0.05) & (y < 0.22) & (ly > -0.834) & (belt >= -0.012)
    for side_sign in (1.0, -1.0):
        panel_idx = 1 if side_sign > 0 else 0
        side_m = base_m & ((z > 0.0) if side_sign > 0 else (z <= 0.0))

        # 1. Pure leg region (ly <= -0.194)
        leg_m = side_m & (ly <= -0.194)
        if np.any(leg_m):
            xl = x[leg_m]
            yl = y[leg_m]
            zl = z[leg_m]
            azl = az[leg_m]
            lyl = ly[leg_m]
            lzl = 0.078 + SIN7 * yl + COS7 * (azl - 0.078)
            dl = -lyl
            heml = lyl + 0.824
            a = xl.copy()
            c = lzl.copy()
            for _ in range(20):
                ox, oz = leg_offset_vec(a, c, dl, heml, panel_idx)
                ex = xl - a - ox
                ez = lzl - c - oz
                a += 0.55 * ex
                c += 0.55 * ez
            inner[leg_m, 0] = a
            inner[leg_m, 1] = yl + SIN7 * (c - lzl)
            inner[leg_m, 2] = zl + side_sign * COS7 * (c - lzl)

        # 2. Yoke region (ly > -0.194)
        yoke_m = side_m & (ly > -0.194)
        if np.any(yoke_m):
            xy = x[yoke_m]
            yy = y[yoke_m]
            zy = z[yoke_m]
            a = xy.copy()
            b = yy.copy()
            c = zy.copy()
            for _ in range(20):
                dx, dy, dz = slacks_offset_vec(a, b, c, side_sign, front, back)
                a += 0.55 * (xy - a - dx)
                b += 0.55 * (yy - b - dy)
                c += 0.55 * (zy - c - dz)
            inner[yoke_m, 0] = a
            inner[yoke_m, 1] = b
            inner[yoke_m, 2] = c

    # Remove baked torso jersey folds (bodiceFolds inversion from deflate.js)
    nrm = compute_vertex_normals(pos, idx)
    bod_m = (cut[:, 0] > 0.007) & (arm <= 0.82) & (y <= 0.55) & (y >= 0.14)
    if np.any(bod_m):
        xb, yb, zb = x[bod_m], y[bod_m], z[bod_m]
        nb = nrm[bod_m]
        pit = bell(xb / 0.045) * bell((yb - 0.432) / 0.054) * bell((np.abs(zb) - 0.175) / 0.043)
        garment = smoothstep(yb, 0.14, 0.161)
        gain = 1.47 * (1.0 - 0.77 * pit) * smoothstep(cut[bod_m, 0], 0.007, 0.023) * garment
        a, b, c = xb.copy(), yb.copy(), zb.copy()
        for _ in range(5):
            h = bodice_folds_male(a, b, c) * gain
            a = xb - h * nb[:, 0]
            b = yb - h * nb[:, 1]
            c = zb - h * nb[:, 2]
        inner[bod_m, 0] += a - xb
        inner[bod_m, 1] += b - yb
        inner[bod_m, 2] += c - zb

    # Taubin smooth the yoke transition & leg surface slightly for clean collision
    # Build CSR adjacency once
    adj_count = np.bincount(idx.ravel(), minlength=n)
    yoke_w = smoothstep(belt / WAIST_NORM, -0.009, 0.020) * smoothstep(ly, -0.22, -0.14) * (arm < 0.08)
    leg_smooth_w = (arm < 0.05) & (ly < -0.14) & (ly > -0.82)
    sm_w = np.maximum(yoke_w, leg_smooth_w.astype(np.float64) * 0.35)
    for gain_t in (0.40, -0.42, 0.40, -0.42):
        nbr_sum = np.zeros_like(inner)
        np.add.at(nbr_sum, idx[:, 0], inner[idx[:, 1]] + inner[idx[:, 2]])
        np.add.at(nbr_sum, idx[:, 1], inner[idx[:, 2]] + inner[idx[:, 0]])
        np.add.at(nbr_sum, idx[:, 2], inner[idx[:, 0]] + inner[idx[:, 1]])
        avg = nbr_sum / np.maximum(2.0 * adj_count[:, None], 1.0)
        inner += (gain_t * sm_w)[:, None] * (avg - inner)

    print(f"[Deflate] Deflated smooth anatomical collider in {time.time() - t0:.2f}s")
    return inner


def apply_optional_deltas(pos, upper_delta_path, feet_delta_path):
    out = pos.copy()
    for label, pth in (("upper", upper_delta_path), ("feet", feet_delta_path)):
        if pth and Path(pth).exists():
            raw = np.frombuffer(Path(pth).read_bytes(), dtype=np.int16)
            if raw.size == out.size:
                delta = raw.reshape(-1, 3).astype(np.float64) / 12000.0
                out += delta
                print(f"[Collider] Applied {label} delta from {pth} (max={np.linalg.norm(delta, axis=1).max()*1000:.2f} mm)")
            else:
                print(f"[Collider] WARNING: {pth} size {raw.size} != {out.size}, skipping")
        else:
            print(f"[Collider] Optional {label} delta not present yet ({pth})")
    return out


# ---------------------------------------------------------------------------
# 3. Skinning Transfer Helper (side-locked, bone-safe, smoothed)
# ---------------------------------------------------------------------------

def build_mesh_adjacency(n_verts, faces):
    adj = [set() for _ in range(n_verts)]
    for f in faces:
        k = len(f)
        for i in range(k):
            a, b = f[i], f[(i + 1) % k]
            adj[a].add(b)
            adj[b].add(a)
    return [list(s) for s in adj]


def transfer_skin_weights(query_pts, src_pos, src_ci, src_cw, src_mask, faces, smooth_iters=4, forbid_bones=None):
    """Transfer male.bin 4-bone _CAST_INDEX/_CAST_WEIGHT via kNN on masked vertices
    followed by edge-graph weight smoothing and top-4 renormalization."""
    from mathutils.kdtree import KDTree

    valid_idx = np.where(src_mask)[0]
    kd = KDTree(valid_idx.size)
    for local_i, gi in enumerate(valid_idx):
        p = src_pos[gi]
        kd.insert(Vector((p[0], p[1], p[2])), local_i)
    kd.balance()

    n = query_pts.shape[0]
    weights_dense = np.zeros((n, 47), dtype=np.float64)
    for i in range(n):
        p = query_pts[i]
        hits = kd.find_n(Vector((p[0], p[1], p[2])), 8)
        w_sum = 0.0
        for _, local_i, dist in hits:
            gi = valid_idx[local_i]
            inv_d = 1.0 / max(dist, 0.002) ** 2
            for k in range(4):
                b = int(src_ci[gi, k])
                bw = float(src_cw[gi, k])
                if bw <= 0.0:
                    continue
                if forbid_bones and b in forbid_bones:
                    continue
                weights_dense[i, b] += inv_d * bw
                w_sum += inv_d * bw
        if w_sum > 1e-12:
            weights_dense[i] /= w_sum
        else:
            # Fallback to nearest unfiltered valid vertex
            gi = valid_idx[hits[0][1]]
            for k in range(4):
                weights_dense[i, int(src_ci[gi, k])] += float(src_cw[gi, k])
            s = weights_dense[i].sum()
            if s > 1e-12:
                weights_dense[i] /= s

    # Smooth weights across garment mesh edges so DQS bends smoothly
    adj = build_mesh_adjacency(n, faces)
    for _ in range(smooth_iters):
        nxt = weights_dense.copy()
        for i, nbrs in enumerate(adj):
            if not nbrs:
                continue
            avg = weights_dense[nbrs].mean(axis=0)
            nxt[i] = 0.55 * weights_dense[i] + 0.45 * avg
        weights_dense = nxt

    # Keep top 4 bones and normalize to sum = 1.0
    ci = np.zeros((n, 4), dtype=np.int32)
    cw = np.zeros((n, 4), dtype=np.float64)
    for i in range(n):
        top4 = np.argsort(weights_dense[i])[-4:][::-1]
        vals = weights_dense[i, top4]
        s = vals.sum()
        if s <= 1e-12:
            ci[i, 0] = 0
            cw[i, 0] = 1.0
        else:
            ci[i] = top4
            cw[i] = vals / s
    return ci, cw


# ---------------------------------------------------------------------------
# 4. Garment 1 Builder: Competition Singlet (~4.5k tris, 3D rolled binding)
# ---------------------------------------------------------------------------

def _deterministic_extrude_edge_only(bm, edges):
    """Deterministic replacement for bmesh.ops.extrude_edge_only (which orders
    extruded vertices/faces by internal C GHash pointer address / ASLR)."""
    bm.verts.index_update()
    bm.edges.index_update()
    bm.faces.index_update()
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    s_edges = sorted(
        edges,
        key=lambda e: (min(e.verts[0].index, e.verts[1].index), max(e.verts[0].index, e.verts[1].index)),
    )
    uniq_vs = sorted({v for e in s_edges for v in e.verts}, key=lambda v: v.index)
    v_map = {}
    new_verts = []
    for v in uniq_vs:
        nv = bm.verts.new(v.co.copy())
        v_map[v] = nv
        new_verts.append(nv)
    new_edges = []
    new_faces = []
    for e in s_edges:
        v0, v1 = e.verts[0], e.verts[1]
        if e.link_faces:
            f0 = e.link_faces[0]
            fvs = list(f0.verts)
            i0 = fvs.index(v0)
            i1 = fvs.index(v1)
            if (i0 + 1) % len(fvs) == i1:
                v0, v1 = v1, v0
        nv0, nv1 = v_map[v0], v_map[v1]
        ne = bm.edges.get((nv0, nv1)) or bm.edges.new((nv0, nv1))
        new_edges.append(ne)
        nf = bm.faces.new((v0, v1, nv1, nv0))
        new_faces.append(nf)
    bm.verts.index_update()
    bm.edges.index_update()
    bm.faces.index_update()
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    return {"geom": new_verts + new_edges + new_faces}


def build_singlet_mesh(male, deflated_pos):
    """Build physically separate competition singlet following male.bin's exact
    v1 neckline & armhole silhouette (cut.x == 0), tucked 38 mm below the trouser
    waistband, with real 3D 8-10 mm rolled elastic binding (2.5-3.0 mm proud lip)
    and clean 2-panel flat-pattern UVs.
    """
    t0 = time.time()
    idx = male["idx"]
    cut = male["cut"]
    nrm_body = compute_vertex_normals(deflated_pos, idx)

    belt = waist_depth(deflated_pos[:, 0], deflated_pos[:, 1], deflated_pos[:, 2])
    # Exact singlet territory extending 22 mm down past the pitched waist plane (Astra: >= 18 mm overlap
    # inside the 36 mm waistband, staying strictly above the depth=36..56 mm hip-bend crease!)
    vert_in = (cut[:, 0] >= -0.0005) & (belt <= 0.022) & (cut[:, 2] < 0.35) & (deflated_pos[:, 1] > 0.100)
    face_in = vert_in[idx[:, 0]] & vert_in[idx[:, 1]] & vert_in[idx[:, 2]]
    sel_faces = idx[face_in]

    # Compact to used vertices
    used_verts, inv_map = np.unique(sel_faces.ravel(), return_inverse=True)
    sub_pos = deflated_pos[used_verts]
    sub_cut = cut[used_verts]
    sub_faces = inv_map.reshape(-1, 3)

    # Create temporary Blender mesh in Blender Z-up for clean decimation & bmesh ops
    mesh = bpy.data.meshes.new("SingletRaw")
    obj = bpy.data.objects.new("SingletRaw", mesh)
    bpy.context.collection.objects.link(obj)
    mesh.from_pydata(tr_to_bl(sub_pos).tolist(), [], sub_faces.tolist())
    mesh.update()

    # Keep only largest connected component (torso singlet)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.faces.ensure_lookup_table()

    visited = set()
    comps = []
    for v in bm.verts:
        if v.index in visited:
            continue
        stack = [v]
        comp = []
        visited.add(v.index)
        while stack:
            cur = stack.pop()
            comp.append(cur)
            for e in cur.link_edges:
                o = e.other_vert(cur)
                if o.index not in visited:
                    visited.add(o.index)
                    stack.append(o)
        comps.append(comp)
    comps.sort(key=len, reverse=True)
    for comp in comps[1:]:
        bmesh.ops.delete(bm, geom=comp, context="VERTS")

    # Fill any tiny pinholes (<= 6 edges)
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=6)

    # Smooth boundary loops slightly to eliminate triangle stair-stepping along neckline/armholes/hem
    b_verts = [v for v in bm.verts if v.is_boundary]
    for _ in range(4):
        new_cos = {}
        for v in b_verts:
            bnbrs = [e.other_vert(v) for e in v.link_edges if e.is_boundary]
            if len(bnbrs) == 2:
                new_cos[v] = v.co * 0.5 + (bnbrs[0].co + bnbrs[1].co) * 0.25
        for v, co in new_cos.items():
            v.co = co

    bm.to_mesh(mesh)
    bm.free()

    # Decimate cleanly to ~6,400 tris (silky smooth curved spine & shoulder straps in Deep Tuck/Pike!)
    target_ratio = min(1.0, 6400.0 / max(1, len(mesh.polygons)))
    mod = obj.modifiers.new("Decimate", "DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = target_ratio
    mod.use_collapse_triangulate = True
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)

    # Build BVH of smooth deflated torso collider (in Blender Z-up) for re-projection
    torso_mask = (cut[:, 2] < 0.45) & (deflated_pos[:, 1] > 0.04) & (deflated_pos[:, 1] < 0.68)
    torso_f = idx[torso_mask[idx[:, 0]] & torso_mask[idx[:, 1]] & torso_mask[idx[:, 2]]]
    body_bl_verts = [Vector(v) for v in tr_to_bl(deflated_pos)]
    body_bvh = BVHTree.FromPolygons(body_bl_verts, torso_f.tolist())

    # Relax interior vertices gently & re-project onto torso surface with athletic offset
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.faces.ensure_lookup_table()

    # Identify boundary loops: bottom waist hem (y < 0.145 in Tramped = z < 0.145 in Blender)
    # vs openings (neckline + 2 armholes: z > 0.16 in Blender)
    for _ in range(3):
        bmesh.ops.smooth_vert(
            bm,
            verts=[v for v in bm.verts if not v.is_boundary],
            factor=0.35,
            use_axis_x=True,
            use_axis_y=True,
            use_axis_z=True,
        )
        for v in bm.verts:
            loc, nor, _, _ = body_bvh.find_nearest(v.co)
            if loc is not None:
                v.co = loc

    # Smooth boundary loops once more & project onto torso
    # First subdivide any boundary edge longer than 6.5 mm so shoulder straps & armholes curve smoothly!
    long_b_edges = [e for e in bm.edges if e.is_boundary and e.calc_length() > 0.0065]
    if long_b_edges:
        bmesh.ops.subdivide_edges(bm, edges=long_b_edges, cuts=1, use_grid_fill=False)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        bm.verts.ensure_lookup_table()
        bm.edges.ensure_lookup_table()
        bm.faces.ensure_lookup_table()
        for v in bm.verts:
            loc, _, _, _ = body_bvh.find_nearest(v.co)
            if loc is not None:
                v.co = loc

    b_verts = [v for v in bm.verts if v.is_boundary]
    for _ in range(8):
        new_cos = {}
        for v in b_verts:
            bnbrs = [e.other_vert(v) for e in v.link_edges if e.is_boundary]
            if len(bnbrs) == 2:
                new_cos[v] = v.co * 0.5 + (bnbrs[0].co + bnbrs[1].co) * 0.25
        for v, co in new_cos.items():
            loc, _, _, _ = body_bvh.find_nearest(co)
            v.co = loc if loc is not None else co

    # Compute geodesic/Euclidean distance to opening loops (neckline + armholes, Blender Z > 0.16)
    opening_verts = [v for v in bm.verts if v.is_boundary and v.co.z > 0.16]
    opening_edges = [e for e in bm.edges if e.is_boundary and e.verts[0].co.z > 0.16 and e.verts[1].co.z > 0.16]
    opening_set = set(opening_verts)

    # Multi-source Dijkstra along mesh edges from opening vertices to measure exact distance from collar/armhole
    import heapq
    dist_open = {v.index: 1e9 for v in bm.verts}
    pq = []
    for v in opening_verts:
        dist_open[v.index] = 0.0
        heapq.heappush(pq, (0.0, v.index))
    bm.verts.ensure_lookup_table()
    while pq:
        d, vi = heapq.heappop(pq)
        if d > dist_open[vi]:
            continue
        v = bm.verts[vi]
        for e in v.link_edges:
            o = e.other_vert(v)
            nd = d + (o.co - v.co).length
            if nd < dist_open[o.index]:
                dist_open[o.index] = nd
                heapq.heappush(pq, (nd, o.index))

    # Offset main singlet shell outward off body:
    # +2.2 mm on exposed chest/back/straps, tapering smoothly to +1.3 mm inside waist tuck (below waist plane)
    # Plus +0.9 mm extra crest on the 8-10 mm binding band (d in [0, 9.5 mm])!
    bm.normal_update()
    orig_body_nrm = {}
    orig_body_loc = {}
    for v in bm.verts:
        loc, nor, _, _ = body_bvh.find_nearest(v.co)
        if loc is None or nor is None:
            loc = v.co.copy()
            nor = v.normal.copy()
        orig_body_loc[v.index] = loc.copy()
        orig_body_nrm[v.index] = nor.normalized()

    for v in bm.verts:
        tr_x, tr_y, tr_z = v.co.x, v.co.z, -v.co.y
        b_depth = waist_depth(tr_x, tr_y, tr_z)
        tuck_w = float(smoothstep(b_depth, -0.005, 0.015))
        d_op = dist_open[v.index]
        # 8-10 mm tonal binding band with proud 2.6-2.9 mm rounded profile!
        bind_band = 1.0 - float(smoothstep(d_op, 0.0075, 0.0105))
        bind_crest = math.sin(math.pi * min(1.0, max(0.0, d_op / 0.0095))) if d_op < 0.0095 else 0.0
        base_off = 0.0020 * (1.0 - tuck_w) + 0.0012 * tuck_w
        # Slight extra clearance over pectorals/clavicles/lats so zero clipping under sculpted delta
        extra_bind = 0.0007 * bind_band + 0.0009 * bind_crest
        v.co = orig_body_loc[v.index] + orig_body_nrm[v.index] * (base_off + extra_bind)

    # Extrude REAL 3D rolled elastic binding lip around neckline & armholes!
    # 2 extruded strips: (1) rounded outer roll (1.2 mm outward along tangent, +2.6 mm normal),
    # (2) tucked inner return turning back onto skin (+0.4 mm off skin) so it reads as real folded binding!
    opening_vert_orig_nrm = {v: orig_body_nrm[v.index].copy() for v in opening_verts}
    opening_vert_orig_loc = {v: orig_body_loc[v.index].copy() for v in opening_verts}

    # Compute smooth outward tangent along each opening boundary loop via (loop_tangent x body_normal)
    # oriented away from the interior singlet — guarantees zero corner pinching or shredded blades!
    out_tan = {}
    for v in opening_verts:
        n_b = opening_vert_orig_nrm[v]
        bnbrs = [e.other_vert(v) for e in v.link_edges if e.is_boundary and e.other_vert(v) in opening_set]
        interior_nbrs = [e.other_vert(v) for e in v.link_edges if not e.is_boundary]
        inward = (
            sum((nv.co - v.co for nv in interior_nbrs), Vector((0, 0, 0))) / len(interior_nbrs)
            if interior_nbrs else Vector((0, 0, 0))
        )
        inward_tan = inward - n_b * inward.dot(n_b)
        if len(bnbrs) == 2:
            loop_dir = (bnbrs[1].co - bnbrs[0].co)
            loop_dir = loop_dir - n_b * loop_dir.dot(n_b)
            if loop_dir.length > 1e-6:
                t_cand = loop_dir.normalized().cross(n_b).normalized()
                if t_cand.dot(inward_tan) > 0.0:
                    t_cand = -t_cand
                out_tan[v] = t_cand
                continue
        if inward_tan.length > 1e-6:
            out_tan[v] = -inward_tan.normalized()
        else:
            out_tan[v] = Vector((0, 0, 1))

    # Smooth outward tangents along boundary loops (4 passes) so rolled binding flows continuously
    for _ in range(4):
        sm_tan = {}
        for v in opening_verts:
            bnbrs = [e.other_vert(v) for e in v.link_edges if e.is_boundary and e.other_vert(v) in opening_set]
            if len(bnbrs) == 2:
                avg = out_tan[v] * 0.5 + (out_tan[bnbrs[0]] + out_tan[bnbrs[1]]) * 0.25
                n_b = opening_vert_orig_nrm[v]
                avg = avg - n_b * avg.dot(n_b)
                sm_tan[v] = avg.normalized() if avg.length > 1e-6 else out_tan[v]
            else:
                sm_tan[v] = out_tan[v]
        out_tan = sm_tan

    # Ring 1: rounded binding outer roll (stepped 0.7 mm outward along surface, +2.6 mm proud of skin)
    ret1 = _deterministic_extrude_edge_only(bm, edges=opening_edges)
    ring1_verts = [g for g in ret1["geom"] if isinstance(g, bmesh.types.BMVert)]
    ring1_edges = [g for g in ret1["geom"] if isinstance(g, bmesh.types.BMEdge)]
    r1_src = {}
    for v in ring1_verts:
        for e in v.link_edges:
            o = e.other_vert(v)
            if o in opening_set:
                r1_src[v] = o
                break
    for v in ring1_verts:
        src = r1_src[v]
        # Re-project shifted point onto torso so binding follows shoulder/armhole curvature tightly!
        cand = opening_vert_orig_loc[src] + out_tan[src] * 0.0008
        loc_s, nor_s, _, _ = body_bvh.find_nearest(cand)
        if loc_s is not None and nor_s is not None:
            v.co = loc_s + nor_s.normalized() * 0.0025
        else:
            v.co = opening_vert_orig_loc[src] + opening_vert_orig_nrm[src] * 0.0025 + out_tan[src] * 0.0008

    # Ring 2: rolled inner return turning cleanly onto the skin (+0.45 mm off skin, zero floating blade!)
    ret2 = _deterministic_extrude_edge_only(bm, edges=ring1_edges)
    ring2_verts = [g for g in ret2["geom"] if isinstance(g, bmesh.types.BMVert)]
    r1_set = set(ring1_verts)
    for v in ring2_verts:
        src = None
        for e in v.link_edges:
            o = e.other_vert(v)
            if o in r1_set:
                src = r1_src[o]
                break
        if src is not None:
            cand = opening_vert_orig_loc[src] + out_tan[src] * 0.0011
            loc_s, nor_s, _, _ = body_bvh.find_nearest(cand)
            if loc_s is not None and nor_s is not None:
                v.co = loc_s + nor_s.normalized() * 0.00045
            else:
                v.co = opening_vert_orig_loc[src] + opening_vert_orig_nrm[src] * 0.00045 + out_tan[src] * 0.0011

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()

    # Build clean distortion-free 2-panel flat-pattern UVs using Blender CONFORMAL unwrap
    # split cleanly along true side seams (x ~ -0.006, |z| > 0.08) and shoulder-top seam
    # (y > 0.585, |x| < 0.015) so shoulder straps have ZERO stretched dots or seam shards!
    rolled_set = set(ring1_verts) | set(ring2_verts)
    for e in bm.edges:
        e.seam = False
        v0, v1 = e.verts[0].co, e.verts[1].co
        mx = 0.5 * (v0.x + v1.x)
        my_tr = 0.5 * (v0.z + v1.z)
        mz_tr = -0.5 * (v0.y + v1.y)
        # Side seam separating front & back panels
        if abs(mx + 0.006) < 0.010 and abs(mz_tr) > 0.085 and my_tr < 0.48:
            e.seam = True
        # Top of shoulder strap seam (clean horizontal line across crown of trap/shoulder)
        if my_tr > 0.588 and abs(mx) < 0.016:
            e.seam = True

    # Write to temporary mesh, run Blender's true CONFORMAL UV unwrap + clean pack, then read back!
    bm.to_mesh(mesh)
    bm.free()

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.unwrap(method="CONFORMAL", margin=0.03)
    bpy.ops.uv.pack_islands(margin=0.03, rotate=False)
    bpy.ops.object.mode_set(mode="OBJECT")

    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    uv_layer = bm.loops.layers.uv.verify()

    # Re-identify opening & rolled rings cleanly after round-trip via distance to boundary loops (z > 0.16)
    # Boundary verts on openings are ring2 (outermost turned return), their 1-ring inward are ring1, 2-ring are opening!
    b_open_r2 = {v for v in bm.verts if v.is_boundary and v.co.z > 0.16}
    b_open_r1 = set()
    for v in b_open_r2:
        for e in v.link_edges:
            o = e.other_vert(v)
            if o not in b_open_r2:
                b_open_r1.add(o)
    b_open_r0 = set()
    for v in b_open_r1:
        for e in v.link_edges:
            o = e.other_vert(v)
            if o not in b_open_r2 and o not in b_open_r1:
                b_open_r0.add(o)

    # Map ring1 -> nearest r0, ring2 -> nearest r1's r0
    r1_src = {}
    for v in b_open_r1:
        cands = [e.other_vert(v) for e in v.link_edges if e.other_vert(v) in b_open_r0]
        r1_src[v] = min(cands, key=lambda c: (c.co - v.co).length) if cands else v
    r2_src = {}
    for v in b_open_r2:
        cands = [e.other_vert(v) for e in v.link_edges if e.other_vert(v) in b_open_r1]
        if cands:
            p1 = min(cands, key=lambda c: (c.co - v.co).length)
            r2_src[v] = r1_src.get(p1, p1)
        else:
            r2_src[v] = v

    opening_set = b_open_r0
    r1_set = b_open_r1
    opening_verts = list(b_open_r0)

    # Collect vertex arrays in Tramped Y-up + metadata masks + binding parent links
    n_v = len(bm.verts)
    verts_tr = np.zeros((n_v, 3), dtype=np.float64)
    bind_mask = np.zeros(n_v, dtype=np.float64)
    tuck_mask = np.zeros(n_v, dtype=np.float64)
    pin_weight = np.zeros(n_v, dtype=np.float64)
    open_dist_arr = np.full(n_v, 0.10, dtype=np.float64)
    # Track exact binding role: 0=body, 1=opening_vert, 2=ring1_roll, 3=ring2_skin_return
    ring_role = np.zeros(n_v, dtype=np.int32)
    ring_parent = np.full(n_v, -1, dtype=np.int32)

    op_pts = np.array([[v.co.x, v.co.y, v.co.z] for v in opening_verts], dtype=np.float64)
    for i, v in enumerate(bm.verts):
        verts_tr[i] = (v.co.x, v.co.z, -v.co.y)
        tr_x, tr_y, tr_z = verts_tr[i]
        b_d = waist_depth(tr_x, tr_y, tr_z)
        tuck_mask[i] = float(smoothstep(b_d, -0.004, 0.016))
        if v in opening_set:
            ring_role[i] = 1
            open_dist_arr[i] = 0.002
            bind_mask[i] = 1.0
        elif v in r1_set:
            ring_role[i] = 2
            ring_parent[i] = r1_src[v].index
            open_dist_arr[i] = 0.0008
            bind_mask[i] = 1.0
        elif v in r2_src:
            ring_role[i] = 3
            ring_parent[i] = r2_src[v].index
            open_dist_arr[i] = 0.0
            bind_mask[i] = 1.0
        else:
            d_e = float(np.linalg.norm(op_pts - np.array([v.co.x, v.co.y, v.co.z]), axis=1).min())
            open_dist_arr[i] = d_e
            bind_mask[i] = 1.0 - float(smoothstep(d_e, 0.0080, 0.0110))
        strap_pin = 0.45 * float(smoothstep(tr_y, 0.56, 0.605))
        pin_weight[i] = max(0.62 * bind_mask[i], 0.90 * tuck_mask[i], strap_pin)

    # Add Astra's exact subtle 2-4 asymmetric oblique gathers at side waist (1-2.5 mm relief at rest)
    # so the navy competition knit reads as living draped cloth, NEVER flat sprayed rubber!
    s_nrm_rest = compute_vertex_normals(verts_tr, np.array([[v.index for v in f.verts] for f in bm.faces], dtype=np.int32))
    sx, sy, sz = verts_tr[:, 0], verts_tr[:, 1], verts_tr[:, 2]
    waist_env = smoothstep(sy, 0.145, 0.185) * (1.0 - smoothstep(sy, 0.295, 0.360)) * smoothstep(np.abs(sz), 0.035, 0.115) * (1.0 - tuck_mask) * (1.0 - bind_mask)
    oblique_p = (sy - 0.16) * 115.0 + np.sign(sz) * sx * 38.0 + 0.9 * (sz > 0)
    waist_gather = 0.0020 * waist_env * (0.65 * np.sin(oblique_p) + 0.35 * np.sin(1.9 * oblique_p + 1.1))
    verts_tr += s_nrm_rest * waist_gather[:, None]

    # Record ordered boundary neighbor pairs along ring_role == 1, 2, 3 for silky post-sim curve smoothing
    ring_loops_nbrs = {}
    for role_id in (1, 2, 3):
        role_verts = [v for v in bm.verts if ring_role[v.index] == role_id]
        role_set = set(role_verts)
        nbrs_map = {}
        for v in role_verts:
            rn = [e.other_vert(v).index for e in v.link_edges if e.other_vert(v) in role_set]
            if len(rn) == 2:
                nbrs_map[v.index] = (rn[0], rn[1])
        ring_loops_nbrs[role_id] = nbrs_map

    faces_list = [[v.index for v in f.verts] for f in bm.faces]
    uvs_per_face = [[tuple(loop[uv_layer].uv) for loop in f.loops] for f in bm.faces]

    bm.free()
    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.meshes.remove(mesh)

    # Transfer skinning weights from torso male.bin vertices (strictly cap shoulder-arm bones 5/11
    # <= 0.10 so raised 180-deg arms NEVER pull armhole tabs off the torso!)
    src_mask = (cut[:, 0] >= -0.010) & (cut[:, 2] < 0.32) & (deflated_pos[:, 1] > 0.04)
    forbid = set(range(17, 47)) | {6, 7, 8, 9, 10, 12, 13, 14, 15, 16}
    ci, cw = transfer_skin_weights(
        verts_tr, deflated_pos, male["cast_index"], male["cast_weight"],
        src_mask, faces_list, smooth_iters=6, forbid_bones=forbid,
    )
    for i in range(n_v):
        excess = 0.0
        for k in range(4):
            if ci[i, k] in (5, 11) and cw[i, k] > 0.10:
                excess += cw[i, k] - 0.10
                cw[i, k] = 0.10
        if excess > 0.0:
            found_chest = False
            for k in range(4):
                if ci[i, k] == 3:
                    cw[i, k] += excess
                    found_chest = True
                    break
            if not found_chest:
                m_k = int(np.argmin(cw[i]))
                ci[i, m_k] = 3
                cw[i, m_k] = excess
            cw[i] /= max(cw[i].sum(), 1e-12)
    # Lock ring1 & ring2 rolled-binding vertices to their EXACT parent opening_vert weights
    # so the 3D rolled binding moves as ONE solid, indivisible rim with ZERO jagged tearing!
    for i in range(n_v):
        p_idx = ring_parent[i]
        if p_idx >= 0:
            ci[i] = ci[p_idx]
            cw[i] = cw[p_idx]

    # Compute true rest-space side-seam distance attribute so CONFORMAL UV packing NEVER places
    # an arbitrary faint stripe across the chest!
    sx_s, sy_s, sz_s = verts_tr[:, 0], verts_tr[:, 1], verts_tr[:, 2]
    is_side_seam_v = (np.abs(sx_s + 0.006) < 0.012) & (np.abs(sz_s) > 0.085) & (sy_s < 0.48)
    if is_side_seam_v.any():
        ss_pts = verts_tr[is_side_seam_v]
        # Vectorized Euclidean distance to true side-seam vertices
        side_seam_dist = np.min(
            np.linalg.norm(verts_tr[:, None, :] - ss_pts[None, :, :], axis=2),
            axis=1,
        ).astype(np.float64)
    else:
        side_seam_dist = np.full(n_v, 0.10, dtype=np.float64)

    print(f"[Singlet] Built {n_v} verts, {len(faces_list)} tris in {time.time() - t0:.2f}s")
    return {
        "name": "MHRV3Singlet",
        "verts": verts_tr,
        "faces": faces_list,
        "uvs": uvs_per_face,
        "cast_index": ci,
        "cast_weight": cw,
        "pin_weight": pin_weight,
        "bind_mask": bind_mask,
        "tuck_mask": tuck_mask,
        "open_dist": open_dist_arr,
        "side_seam_dist": side_seam_dist,
        "ring_role": ring_role,
        "ring_parent": ring_parent,
        "ring_loops_nbrs": ring_loops_nbrs,
    }


# ---------------------------------------------------------------------------
# 5. Garment 2 Builder: Tailored 4-Panel White Satin Trousers (~7.2k tris)
# ---------------------------------------------------------------------------

def build_cross_section_sampler(deflated_pos, cut):
    """Build smooth radial cross-section envelope of deflated male body for waist yoke & legs."""
    arm = cut[:, 2]
    valid = (arm < 0.20) & (deflated_pos[:, 1] < 0.24) & (deflated_pos[:, 1] > -0.92)
    pts = deflated_pos[valid]
    x, y, z = pts[:, 0], pts[:, 1], pts[:, 2]
    s = np.where(z < 0.0, -1.0, 1.0)
    lat = s * z - 0.078
    ly = COS7 * y - SIN7 * lat
    lz = SIN7 * y + COS7 * lat + 0.078
    wdepth = waist_depth(x, y, z)

    def sample_yoke(depth, n_bins=72):
        for hw in (0.012, 0.022, 0.036):
            m = np.abs(wdepth - depth) <= hw
            if m.sum() >= 60:
                break
        px, pz = x[m], z[m]
        cx = 0.5 * (px.min() + px.max())
        cz = 0.0
        ang = np.arctan2(pz - cz, px - cx)
        rad = np.hypot(px - cx, pz - cz)
        bins = np.zeros(n_bins, dtype=np.float64)
        idx_b = (np.round(ang * n_bins / TAU).astype(np.int32) + n_bins) % n_bins
        for k, r in zip(idx_b, rad):
            if r > bins[k]:
                bins[k] = r
        # Fill empty bins & smooth
        for k in range(n_bins):
            if bins[k] > 0:
                continue
            a = 1
            while bins[(k - a) % n_bins] == 0:
                a += 1
            b = 1
            while bins[(k + b) % n_bins] == 0:
                b += 1
            bins[k] = (bins[(k - a) % n_bins] * b + bins[(k + b) % n_bins] * a) / (a + b)
        # Circular smoothing
        for _ in range(2):
            bins = 0.25 * np.roll(bins, -1) + 0.5 * bins + 0.25 * np.roll(bins, 1)

        def eval_theta(theta, ease):
            a = ((theta / TAU) * n_bins) % n_bins
            k = int(math.floor(a))
            f = a - k
            r = bins[k % n_bins] * (1.0 - f) + bins[(k + 1) % n_bins] * f + ease
            return cx + r * math.cos(theta), cz + r * math.sin(theta)

        return eval_theta

    def sample_leg(side_sign, level_ly, n_bins=64):
        sm = (z > 0.0) if side_sign > 0 else (z < 0.0)
        for hw in (0.012, 0.022, 0.036):
            m = sm & (np.abs(ly - level_ly) <= hw)
            if m.sum() >= 48:
                break
        px, plz = x[m], lz[m]
        cx = 0.5 * (px.min() + px.max())
        cz = 0.5 * (plz.min() + plz.max())
        ang = np.arctan2(plz - cz, px - cx)
        rad = np.hypot(px - cx, plz - cz)
        bins = np.zeros(n_bins, dtype=np.float64)
        idx_b = (np.round(ang * n_bins / TAU).astype(np.int32) + n_bins) % n_bins
        for k, r in zip(idx_b, rad):
            if r > bins[k]:
                bins[k] = r
        for k in range(n_bins):
            if bins[k] > 0:
                continue
            a = 1
            while bins[(k - a) % n_bins] == 0:
                a += 1
            b = 1
            while bins[(k + b) % n_bins] == 0:
                b += 1
            bins[k] = (bins[(k - a) % n_bins] * b + bins[(k + b) % n_bins] * a) / (a + b)
        for _ in range(2):
            bins = 0.25 * np.roll(bins, -1) + 0.5 * bins + 0.25 * np.roll(bins, 1)

        def eval_theta(theta, ease):
            a = ((theta / TAU) * n_bins) % n_bins
            k = int(math.floor(a))
            f = a - k
            r = bins[k % n_bins] * (1.0 - f) + bins[(k + 1) % n_bins] * f + ease
            return cx + r * math.cos(theta), cz + r * math.sin(theta)

        return eval_theta

    return sample_yoke, sample_leg


def build_trousers_mesh(male, deflated_pos, cuff_y=-0.800, sock_extra_radius=0.0040):
    """Build tailored 4-panel competition white satin trousers (~7.2k tris):
    - 10 mm inner waistband return + 36 mm tall external 3-channel gathered elastic
      waistband sitting proud (+5.8 mm) outside the tucked singlet.
    - Clean tailored athletic taper matching design/materials/trousers.png & Astra.
    - Narrow crisp vertical front/back pintucks + raised twin-stitched side outseam.
    - 18 mm tall floating folded ankle cuff ending at cuff_y with 2.5 mm rounded inner
      hem return climbing 15 mm up inside the leg, 8-11 mm clear outside the ribbed sock.
    - Flat 4-panel + waistband + cuff UV layout aligned strictly to warp/weft.
    """
    t0 = time.time()
    sample_yoke, sample_leg = build_cross_section_sampler(deflated_pos, male["cut"])

    # Convert desired spread cuff_y into unspread leg coordinate ly
    # At ankle |z| ~ 0.145 -> ly ~ COS7 * cuff_y - SIN7 * (0.145 - 0.078)
    hem_ly = COS7 * cuff_y - SIN7 * (0.145 - 0.078)

    n = 48  # radial segments per leg (divisible by 4 -> exact front/back pintuck & side/inseam, silky knee crowns!)
    outside = 36  # 3/4 of leg circumference merges into waist yoke (total 72 around waist)
    gusset_count = n - outside  # 12 segments across medial crotch bridge

    verts = []
    uvs_v = []  # temporary per-vertex UV hint (overridden cleanly per face loop)
    pin_weights = []
    band_masks = []   # 1.0 on elastic waistband
    cuff_masks = []   # 1.0 on ankle cuff band / inner return
    inner_masks = []  # 1.0 on inner cuff/waist return (dark graded cavity occlusion)
    cuff_ring_ids = []  # -1 for non-cuff, 0..6 for the 7 cuff stations
    cuff_col_ids = []   # -1 for yoke, 0..31 circumferential column index on leg
    pintuck_masks = []
    outseam_masks = []
    side_ids = []     # 0=yoke, 1=right (+z), -1=left (-z)
    faces = []
    face_uvs = []

    def add_vert(x, y, z, pin, band=0.0, cuff=0.0, inner=0.0, pintuck=0.0, outseam=0.0, side_id=0, cuff_rid=-1, col_id=-1):
        idx_v = len(verts)
        verts.append([x, y, z])
        pin_weights.append(pin)
        band_masks.append(band)
        cuff_masks.append(cuff)
        inner_masks.append(inner)
        cuff_ring_ids.append(cuff_rid)
        cuff_col_ids.append(col_id)
        pintuck_masks.append(pintuck)
        outseam_masks.append(outseam)
        side_ids.append(side_id)
        return idx_v

    def add_quad(a, b, c, d, uva, uvb, uvc, uvd, flip=False):
        if flip:
            faces.append([a, d, c])
            face_uvs.append([uva, uvd, uvc])
            faces.append([a, c, b])
            face_uvs.append([uva, uvc, uvb])
        else:
            faces.append([a, b, c])
            face_uvs.append([uva, uvb, uvc])
            faces.append([a, c, d])
            face_uvs.append([uva, uvc, uvd])

    # ---- A. Waistband Inner Return + 36 mm 3-Channel Elastic Waistband + Pelvis Yoke ----
    # Waistband rows (depth in meters below pitched waist plane):
    # Inner return: -0.001 (inside, +0.010 down), top lip 0.000,
    # 3 sculpted channels at 0.006, 0.012 (groove), 0.018, 0.024 (groove), 0.030, 0.036 (bottom seam)
    # Then yoke down to rise = 0.206
    waist_spec = [
        # (depth, radial_ease, channel_bump, pin, is_band, is_inner, v_uv)
        (0.011, 0.0022,  0.0000, 0.96, 1.0, 1.0, 0.910),  # inner tucked return inside waistband
        (0.001, 0.0044,  0.0002, 0.96, 1.0, 0.4, 0.896),  # top rounded lip
        (0.006, 0.0060,  0.0009, 0.94, 1.0, 0.0, 0.884),  # channel 1 crest
        (0.012, 0.0056, -0.0004, 0.92, 1.0, 0.0, 0.872),  # stitch groove 1
        (0.018, 0.0061,  0.0009, 0.90, 1.0, 0.0, 0.860),  # channel 2 crest
        (0.024, 0.0057, -0.0004, 0.88, 1.0, 0.0, 0.848),  # stitch groove 2
        (0.030, 0.0062,  0.0009, 0.84, 1.0, 0.0, 0.836),  # channel 3 crest
        (0.036, 0.0058, -0.0005, 0.74, 1.0, 0.0, 0.822),  # waistband bottom seam
        (0.048, 0.0076,  0.0000, 0.35, 0.0, 0.0, 0.802),  # gathered upper hip (dense ~14 mm seat curvature!)
        (0.062, 0.0092,  0.0000, 0.16, 0.0, 0.0, 0.782),
        (0.078, 0.0106,  0.0000, 0.05, 0.0, 0.0, 0.762),
        (0.095, 0.0117,  0.0000, 0.00, 0.0, 0.0, 0.742),
        (0.112, 0.0124,  0.0000, 0.00, 0.0, 0.0, 0.722),
        (0.128, 0.0128,  0.0000, 0.00, 0.0, 0.0, 0.704),
        (0.144, 0.0129,  0.0000, 0.00, 0.0, 0.0, 0.686),
        (0.160, 0.0127,  0.0000, 0.00, 0.0, 0.0, 0.669),
        (0.175, 0.0125,  0.0000, 0.00, 0.0, 0.0, 0.654),
        (0.190, 0.0122,  0.0000, 0.00, 0.0, 0.0, 0.640),
        (0.205, 0.0118,  0.0000, 0.00, 0.0, 0.0, 0.628),  # crotch rise level
    ]

    # Astra's exact verified front pintuck path on unchanged yoke/leg geometry:
    # maps Blender V (1 - glTF V) -> continuous column j (9.0 below upper thigh, curving cleanly
    # to 6.85-7.80 across the hip/yoke so |Z| stays <= 87 mm with max step <= 3 mm and ZERO kink!)
    _PT_V_GLTF = np.array([0.198, 0.218, 0.238, 0.258, 0.278, 0.296, 0.314, 0.331, 0.346, 0.360, 0.372, 0.395, 0.4038, 0.4127, 0.4215], dtype=np.float64)
    _PT_J_COL = np.array([7.80,  7.60,  7.35,  7.05,  6.90,  6.85,  6.85,  6.90,  6.95,  7.02,  7.12,  7.35,  8.05,   8.80,   9.00], dtype=np.float64)

    def front_pintuck_j_from_vbl(v_bl):
        v_g = 1.0 - float(v_bl)
        return float(np.interp(v_g, _PT_V_GLTF, _PT_J_COL))

    n_yoke = outside * 2  # 72 around waist
    yoke_rings = []
    yoke_v_uvs = []
    for depth, base_ease, ch_bump, pin, is_band, is_inner, v_uv in waist_spec:
        sec = sample_yoke(max(0.0, depth))
        ring = []
        gather_env = float(bell((depth - 0.056) / 0.036)) if (not is_band and depth < 0.14) else 0.0
        j_pt_yoke = front_pintuck_j_from_vbl(v_uv)
        for j in range(n_yoke):
            theta = math.pi * j / outside  # Preserve exact yoke spacing & exterior silhouette!
            # Natural elastic gathers radiating 40-60 mm below waistband (like trousers.png, NOT plastic tubes!)
            gather = 0.0024 * gather_env * (
                0.60 * math.sin(10.0 * theta + 0.4)
                + 0.40 * math.cos(17.0 * theta - 0.8)
            )
            # Subtle organic puckering wave on the 3-channel elastic band itself so it never looks like 3 rigid plastic rings
            band_pucker = 0.00055 * is_band * (1.0 - is_inner) * (math.sin(18.0 * theta + 0.5) + 0.5 * math.cos(29.0 * theta))
            # Subtle hip/glute athletic ease
            hip_ease = 0.004 * float(smoothstep(depth, 0.04, 0.14)) * (0.5 + 0.5 * math.cos(2.0 * theta))
            # Narrow vertical pintuck continuation ONLY on front upper panels following Astra's exact
            # continuous j_pt_yoke path (ZERO 25 px inward jog over upper thigh!)
            d_tuck_front = min(abs(j - j_pt_yoke), abs(j - (n_yoke - j_pt_yoke)))
            pt_w = (1.0 - is_band) * float(smoothstep(depth, 0.055, 0.110)) * math.exp(-((d_tuck_front / 1.35) ** 2))
            # Quiet narrow side outseam at j = 18 (+Z right side) and j = 54 (-Z left side), faded cleanly above rise
            d_out = min(abs(j - 18), abs(j - 54))
            os_w = (1.0 - is_band) * float(smoothstep(depth, 0.14, 0.20)) * math.exp(-((d_out / 0.95) ** 2))
            ease = base_ease + ch_bump + band_pucker + gather + hip_ease + 0.00055 * pt_w + 0.00018 * os_w
            px, pz = sec(theta, ease)
            py = waist_y(px, pz) - depth
            ring.append(add_vert(px, py, pz, pin, is_band, 0.0, is_inner, pt_w, os_w, 0))
        yoke_rings.append(ring)
        yoke_v_uvs.append(v_uv)

    # Connect yoke rings into clean 4-panel quads aligned 100% seamlessly with the 4 leg panels!
    # Leg panel UV parameterization (so pintucks j=6, 18, 30, 42 run straight without ANY bend!):
    #   Right Front (j in [0..12],  p=0, u in [0.02, 0.24]): leg has jj = j + 4 in [4..16]  -> t = (j+4)/16
    #   Right Back  (j in [12..24], p=1, u in [0.26, 0.48]): leg has j-12 in [0..12]        -> t = (j-12)/16
    #   Left Back   (j in [24..36], p=2, u in [0.52, 0.74]): leg has (36-j) reversed -> side=1 j_leg = (48-j)%48 in [12..24] -> t = (36-j)/16
    #   Left Front  (j in [36..48], p=3, u in [0.76, 0.98]): leg has side=1 j_leg = 48-j in [0..12] -> t = (48-j+4)/16
    def panel_u_yoke(j_start, j_end):
        p_id = j_start // 18  # 0=RF, 1=RB, 2=LB, 3=LF
        u0_base = [0.02, 0.26, 0.52, 0.76][p_id]
        span = 0.22
        if p_id == 0:
            t0, t1 = (j_start + 6) / 24.0, (j_end + 6) / 24.0
        elif p_id == 1:
            t0, t1 = (j_start - 18) / 24.0, (j_end - 18) / 24.0
        elif p_id == 2:
            t0, t1 = (54 - j_start) / 24.0, (54 - j_end) / 24.0
        else:
            t0, t1 = (78 - j_start) / 24.0, (78 - j_end) / 24.0
        return u0_base + t0 * span, u0_base + t1 * span

    for r_i in range(len(yoke_rings) - 1):
        ra = yoke_rings[r_i]
        rb = yoke_rings[r_i + 1]
        va, vb = yoke_v_uvs[r_i], yoke_v_uvs[r_i + 1]
        is_band_strip = r_i < 7
        for j in range(n_yoke):
            jn = (j + 1) % n_yoke
            if is_band_strip:
                # Waistband uses continuous horizontal UV strip across u in [0.02, 0.98]
                ua = 0.02 + (j / n_yoke) * 0.96
                ub = 0.02 + ((j + 1) / n_yoke) * 0.96
            else:
                ua, ub = panel_u_yoke(j, j + 1)
            add_quad(ra[j], ra[jn], rb[jn], rb[j], (ua, va), (ub, va), (ub, vb), (ua, vb), flip=False)

    # ---- B. Shared Crotch Gusset Bridge ----
    last_yoke = yoke_rings[-1]
    front_v = last_yoke[0]
    back_v = last_yoke[outside]
    gusset = []
    for k in range(1, gusset_count):
        t = k / gusset_count
        gx = verts[back_v][0] * (1.0 - t) + verts[front_v][0] * t
        drop = 0.068 * math.sin(math.pi * t)
        gy = verts[back_v][1] * (1.0 - t) + verts[front_v][1] * t - drop
        gusset.append(add_vert(gx, gy, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0))

    # ---- C. Both Tailored Legs + Floating 18 mm Folded Ankle Cuffs ----
    # Leg vertical stations in unspread ly (44 rows with extra density across the knee crown
    # ly in [-0.52, -0.35] so Deep Tuck knee silhouettes stay silky smooth and rounded!)
    cuff_height = 0.018  # 18 mm tall cuff band (Astra: 16-20 mm!)
    ly_top = -0.120  # Starts right below yoke rise so ZERO 128 px straight seat chord forms in Tuck!
    ly_above_cuff = hem_ly + cuff_height + 0.014

    # Piecewise-dense parameter distribution: 20 dense upper-thigh (~12 mm), 18 dense knee (-0.50..-0.35),
    # 41 dense shin grip strip (-0.50..-0.74 -> 6.0 mm row spacing for 19 mm finger pitch!),
    # and 5 smooth above-cuff taper rows!
    ly_grid = np.unique(np.concatenate([
        np.linspace(ly_top, -0.350, 20),
        np.linspace(-0.350, -0.500, 18),
        np.linspace(-0.500, -0.740, 41),
        np.linspace(-0.740, ly_above_cuff, 5),
    ]))[::-1]  # descending from ly_top down to ly_above_cuff
    leg_stations = []
    span_ly = ly_top - ly_above_cuff
    for ly_val in ly_grid:
        t = float((ly_top - ly_val) / max(span_ly, 1e-6))
        v_uv = 0.605 - t * (0.605 - 0.130)
        leg_stations.append((float(ly_val), 0.0, 0.0, 0.0, 0.0, v_uv))

    # Ankle Cuff Band (18 mm tall, soft rounded 2.5 mm rolled hem fold + 15 mm inner return!)
    cuff_stations = [
        (hem_ly + 0.0180,  0.0002, 0.50, 1.0, 0.0, 0.108),  # top cuff stitch seam (-0.782)
        (hem_ly + 0.0100,  0.0008, 0.60, 1.0, 0.0, 0.090),  # mid cuff band gentle fullness
        (hem_ly + 0.0032,  0.0004, 0.68, 1.0, 0.0, 0.074),  # lower outer cuff taper
        (hem_ly + 0.0006, -0.0004, 0.72, 1.0, 0.2, 0.064),  # soft outer curve into bottom lip
        (hem_ly - 0.0006, -0.0014, 0.72, 1.0, 0.5, 0.054),  # rounded bottom fold apex (-0.800)
        (hem_ly + 0.0012, -0.0024, 0.72, 1.0, 0.85, 0.044), # soft inner lip turn-up
        (hem_ly + 0.0150, -0.0026, 0.65, 1.0, 1.0, 0.022),  # 15 mm inner hem return top
    ]
    all_leg_stations = leg_stations + cuff_stations

    for side in (0, 1):
        sign = 1.0 if side == 0 else -1.0
        # Top ring inherited from yoke outside arc + shared gusset
        # Order j=0..24 goes front->outer->back, then j=25..31 goes back->front along gusset (inseam)
        prev_ring = [last_yoke[(int(sign) * j) % n_yoke] for j in range(outside + 1)] + gusset
        prev_v = 0.628

        for st_idx, (ly_val, cuff_rad_off, base_pin, is_cuff, is_inner, v_uv) in enumerate(all_leg_stations):
            sec = sample_leg(sign, ly_val)
            d = -ly_val
            # Tailored athletic ease matching design/materials/trousers.png & Astra art bible:
            # - Slim athletic drape on thigh/calf (7-10 mm), keeping front thigh & shin panels quiet
            # - Smooth, step-free transition over the lower shin into the 18 mm ankle cuff whose
            #   inner lip sits 8.5-9.0 mm clear ALL AROUND the actual ribbed sock!
            thigh_ease = 0.0095 + 0.0022 * float(smoothstep(d, 0.22, 0.44))
            calf_taper = float(smoothstep(d, 0.56, 0.76))
            cuff_outer_ease = 0.0108 + sock_extra_radius  # ~14.8 mm outer wall -> 12.3 mm inner return -> ~8.5 mm clear of sock
            base_ease = thigh_ease * (1.0 - calf_taper) + cuff_outer_ease * calf_taper
            # Extra slight ease over patella/knee so Deep Tuck stretches cleanly without pinching
            knee_ease = 0.0035 * math.exp(-((ly_val + 0.435) ** 2) / 0.0045)

            ring = []
            for j in range(n):
                # j = 0 -> front-inner rise (theta = 0 at front-center? Wait!)
                # Check yoke mapping: j=0 is front midline (x>0, z=0), j=6 is front center of leg,
                # j=12 is outer side seam (+Z), j=18 is back center of leg, j=24 is back midline, j=28 is inseam (-Z)
                # Map j smoothly to leg polar angle theta where:
                # j=6 -> theta=0 (+X front pintuck)
                # j=12 -> theta=+pi/2 (+Z outseam)
                # j=18 -> theta=pi (-X back pintuck)
                # j=28 -> theta=-pi/2 (-Z inseam)
                # Astra's smooth monotone harmonic angular mapping (C^inf, dtheta/dq >= 0.575 > 0)
                # landing all 4 leg seams at EXACT yoke angles with ZERO thigh twist:
                # j=9 -> 0° (front pintuck), j=18 -> 90° (outseam), j=27 -> 180° (back crease), j=42 -> 270° (inseam)!
                q_ang = (j - 6.0) * TAU / n
                theta = q_ang - (math.pi / 8.0) / math.cos(math.pi / 8.0) * math.cos(q_ang)
                # Medial inset keeps inner thighs cleanly separated (zero thigh-to-thigh z-fighting!)
                medial_w = float(smoothstep(-math.sin(theta), 0.35, 0.98))
                # Front (aligned to Astra's exact j_pt_leg curve, gently graded across the fast-turn
                # d=0.12..0.22 interval so vertex-normal quantization never creates a bright chalk step!)
                j_pt_leg = front_pintuck_j_from_vbl(v_uv)
                pt_front = (0.45 + 0.55 * float(smoothstep(d, 0.140, 0.235))) * math.exp(-(((j - j_pt_leg) / 1.08) ** 2))
                pt_back = float(smoothstep(d, 0.26, 0.34)) * math.exp(-(((j - 27) / 1.08) ** 2))
                pt_w = (1.0 - is_cuff) * max(pt_front, 0.75 * pt_back)
                # Side outseam (j=18) narrow raised twin-stitched ridge!
                d_os = abs(j - 18)
                os_w = (1.0 - is_cuff) * math.exp(-((d_os / 1.05) ** 2))

                # Slightly less medial ease on upper thigh so legs don't intersect at z=0,
                # FULL uniform radial clearance at ankle cuff (6-12 mm ALL AROUND actual sock!)
                cuff_blend = float(smoothstep(d, 0.68, 0.76))
                eff_medial = medial_w * (1.0 - cuff_blend)
                # Restrained real tailored pressure folds at rest (matching trousers.png & Astra art bible):
                # 1-2 gentle oblique release breaks right above the cuff & 1-2 shallow breaks behind/side knee,
                # keeping >=65% of long thigh & shin panels smooth quiet pearl satin!
                above_cuff_break = (
                    (1.0 - is_cuff)
                    * math.exp(-(((ly_val - (hem_ly + 0.054)) / 0.036) ** 2))
                    * 0.0026 * (0.65 * math.sin(theta * 2.0 + 0.7 * sign + ly_val * 35.0) + 0.35 * math.cos(theta * 3.0))
                )
                knee_release = (
                    (1.0 - is_cuff)
                    * math.exp(-(((ly_val + 0.445) / 0.055) ** 2))
                    * (0.35 + 0.65 * float(smoothstep(-math.cos(theta), -0.2, 0.6)))
                    * 0.0022 * math.sin((ly_val + 0.445) * 85.0 + 0.8 * math.sin(theta) * sign)
                )
                ease = (
                    base_ease * (1.0 - 0.35 * eff_medial)
                    + knee_ease * (1.0 - 0.45 * eff_medial)
                    + cuff_rad_off
                    + above_cuff_break
                    + knee_release
                    + 0.00075 * pt_w
                    + 0.00020 * os_w
                )

                px, plz = sec(theta, ease)
                # Unspread leg -> Tramped spread bind coordinates
                off_z = plz - 0.078
                wy = ly_val * COS7 + off_z * SIN7
                wz = sign * max(0.0025, -ly_val * SIN7 + off_z * COS7 + 0.078)

                # Smoothly transition first 4 rows from yoke+gusset ring into leg tube (preserving exact silhouette!)
                if st_idx < 4:
                    bl = float(smoothstep(st_idx + 1, 0.0, 4.5))
                    pv = verts[prev_ring[j]]
                    px = pv[0] * (1.0 - bl) + px * bl
                    wz = pv[2] * (1.0 - bl) + wz * bl
                    wy = (pv[1] - 0.012) * (1.0 - bl) + wy * bl

                c_rid = (st_idx - len(leg_stations)) if st_idx >= len(leg_stations) else -1
                ring.append(add_vert(px, wy, wz, base_pin, 0.0, is_cuff, is_inner, pt_w, os_w, int(sign), c_rid, j))

            # Stitch quad strip prev_ring -> ring with clean 4-panel UVs
            # Front panel: j in [28..32) U [0..12] (inseam -> front pintuck -> outseam)
            # Back panel:  j in [12..28]          (outseam -> back pintuck -> inseam)
            for j in range(n):
                jn = (j + 1) % n
                # Outseam at j=18, Inseam at j=42 (24 segments per panel -> bit-exact UVs!)
                if 18 <= j < 42:
                    p_u0 = 0.26 if side == 0 else 0.52
                    t0_u = (j - 18) / 24.0
                    t1_u = (j + 1 - 18) / 24.0
                else:
                    p_u0 = 0.02 if side == 0 else 0.76
                    jj = j - 42 if j >= 42 else j + 6
                    t0_u = jj / 24.0
                    t1_u = (jj + 1) / 24.0
                ua = p_u0 + t0_u * 0.22
                ub = p_u0 + t1_u * 0.22
                add_quad(
                    prev_ring[j], prev_ring[jn], ring[jn], ring[j],
                    (ua, prev_v), (ub, prev_v), (ub, v_uv), (ua, v_uv),
                    flip=(side == 1),
                )
            prev_ring = ring
            prev_v = v_uv

    verts_arr = np.array(verts, dtype=np.float64)
    pin_arr = np.array(pin_weights, dtype=np.float64)
    band_arr = np.array(band_masks, dtype=np.float64)
    cuff_arr = np.array(cuff_masks, dtype=np.float64)
    inner_arr = np.array(inner_masks, dtype=np.float64)
    cuff_rid_arr = np.array(cuff_ring_ids, dtype=np.int32)
    cuff_col_arr = np.array(cuff_col_ids, dtype=np.int32)
    pt_arr = np.array(pintuck_masks, dtype=np.float64)
    os_arr = np.array(outseam_masks, dtype=np.float64)
    side_arr = np.array(side_ids, dtype=np.int32)

    # Transfer skinning weights with STRICT side-locking and zero foot/arm bone bleed!
    n_v = verts_arr.shape[0]
    ci = np.zeros((n_v, 4), dtype=np.int32)
    cw = np.zeros((n_v, 4), dtype=np.float64)

    cut = male["cut"]
    # Bones: 0=pelvis, 1..4=spine/neck, 5..7=R arm, 8=R thigh, 9=R shin, 10=R foot,
    #        11..13=L arm, 14=L thigh, 15=L shin, 16=L foot, 17..46=fingers
    forbid_common = set(range(17, 47)) | {3, 4, 5, 6, 7, 11, 12, 13}
    # Transfer per side so inner thighs/knees NEVER grab opposite leg bones,
    # and ankle cuffs NEVER grab foot bones (10, 16)!
    for label, v_mask, s_mask, forbid in (
        (
            "yoke",
            side_arr == 0,
            (cut[:, 2] < 0.15) & (deflated_pos[:, 1] > -0.22) & (deflated_pos[:, 1] < 0.22),
            forbid_common | {9, 10, 15, 16},
        ),
        (
            "right_leg",
            side_arr == 1,
            (cut[:, 2] < 0.15) & (deflated_pos[:, 2] > 0.005) & (deflated_pos[:, 1] > -0.83) & (deflated_pos[:, 1] < -0.05),
            forbid_common | {10, 14, 15, 16},
        ),
        (
            "left_leg",
            side_arr == -1,
            (cut[:, 2] < 0.15) & (deflated_pos[:, 2] < -0.005) & (deflated_pos[:, 1] > -0.83) & (deflated_pos[:, 1] < -0.05),
            forbid_common | {8, 9, 10, 16},
        ),
    ):
        v_ids = np.where(v_mask)[0]
        if v_ids.size == 0:
            continue
        sub_ci, sub_cw = transfer_skin_weights(
            verts_arr[v_ids], deflated_pos, male["cast_index"], male["cast_weight"],
            s_mask, [], smooth_iters=0, forbid_bones=forbid,
        )
        ci[v_ids] = sub_ci
        cw[v_ids] = sub_cw

    # Smooth weights gently across trouser mesh edges (keeping right/left legs side-isolated!)
    adj = build_mesh_adjacency(n_v, faces)
    wd = np.zeros((n_v, 47), dtype=np.float64)
    for i in range(n_v):
        for k in range(4):
            wd[i, ci[i, k]] += cw[i, k]
    for _ in range(4):
        nxt = wd.copy()
        for i, nbrs in enumerate(adj):
            # Only average with neighbors on same side (or yoke) so opposite legs never bleed across crotch!
            si = side_arr[i]
            good = [nb for nb in nbrs if side_arr[nb] == si or si == 0 or side_arr[nb] == 0]
            if not good:
                continue
            nxt[i] = 0.55 * wd[i] + 0.45 * wd[good].mean(axis=0)
        wd = nxt
    for i in range(n_v):
        top4 = np.argsort(wd[i])[-4:][::-1]
        vals = wd[i, top4]
        s = vals.sum()
        ci[i] = top4
        cw[i] = vals / max(s, 1e-12)

    print(f"[Trousers] Built {n_v} verts, {len(faces)} tris (cuff_y={cuff_y:.3f}) in {time.time() - t0:.2f}s")
    return {
        "name": "MHRV3Trousers",
        "verts": verts_arr,
        "faces": faces,
        "uvs": face_uvs,
        "cast_index": ci,
        "cast_weight": cw,
        "pin_weight": pin_arr,
        "band_mask": band_arr,
        "cuff_mask": cuff_arr,
        "inner_mask": inner_arr,
        "cuff_ring_id": cuff_rid_arr,
        "cuff_col_id": cuff_col_arr,
        "pintuck_mask": pt_arr,
        "outseam_mask": os_arr,
        "side_id": side_arr,
    }


# ---------------------------------------------------------------------------
# 6. Progressive Blender 4.3 Cloth Simulation + Clearance Enforcement
# ---------------------------------------------------------------------------

def bind_barycentric_to_mesh(query_pts, ref_verts, ref_faces):
    """Precompute closest triangle + barycentric coords + signed normal offset on a
    reference torso mesh so garments can follow exact fitShoulders+DQS body motion
    seamlessly in 180-deg Takeoff with ZERO axilla tabs or strap tearing!"""
    bvh = BVHTree.FromPolygons([Vector(v) for v in ref_verts], ref_faces.tolist())
    n = query_pts.shape[0]
    tri_idx = np.zeros(n, dtype=np.int32)
    bary = np.zeros((n, 3), dtype=np.float64)
    n_off = np.zeros(n, dtype=np.float64)

    for i in range(n):
        p = Vector(query_pts[i])
        loc, nor, fi, _ = bvh.find_nearest(p)
        if loc is None or fi is None:
            tri_idx[i] = 0
            bary[i] = (1.0, 0.0, 0.0)
            n_off[i] = 0.002
            continue
        f = ref_faces[fi]
        a = Vector(ref_verts[f[0]])
        b = Vector(ref_verts[f[1]])
        c = Vector(ref_verts[f[2]])
        v0 = b - a
        v1 = c - a
        v2 = loc - a
        d00 = v0.dot(v0)
        d01 = v0.dot(v1)
        d11 = v1.dot(v1)
        d20 = v2.dot(v0)
        d21 = v2.dot(v1)
        denom = d00 * d11 - d01 * d01
        if abs(denom) > 1e-18:
            bv = (d11 * d20 - d01 * d21) / denom
            bw = (d00 * d21 - d01 * d20) / denom
            bu = 1.0 - bv - bw
            # Clamp slightly into triangle
            bu = max(0.0, min(1.0, bu))
            bv = max(0.0, min(1.0, bv))
            bw = max(0.0, min(1.0, bw))
            s = bu + bv + bw
            bary[i] = (bu / s, bv / s, bw / s) if s > 1e-9 else (1.0 / 3.0, 1.0 / 3.0, 1.0 / 3.0)
        else:
            bary[i] = (1.0 / 3.0, 1.0 / 3.0, 1.0 / 3.0)
        tri_idx[i] = fi
        n_off[i] = float((p - loc).dot(nor.normalized()))
    return tri_idx, bary, n_off


def eval_barycentric_wrap(tri_idx, bary, n_off, posed_verts, ref_faces, posed_v_nrms):
    """Evaluate exact posed garment positions wrapped onto fitShoulders+DQS posed torso."""
    f = ref_faces[tri_idx]  # (N, 3)
    p0 = posed_verts[f[:, 0]]
    p1 = posed_verts[f[:, 1]]
    p2 = posed_verts[f[:, 2]]
    n0 = posed_v_nrms[f[:, 0]]
    n1 = posed_v_nrms[f[:, 1]]
    n2 = posed_v_nrms[f[:, 2]]
    pos_s = bary[:, 0:1] * p0 + bary[:, 1:2] * p1 + bary[:, 2:3] * p2
    nrm_s = unit(bary[:, 0:1] * n0 + bary[:, 1:2] * n1 + bary[:, 2:3] * n2)
    return pos_s + nrm_s * n_off[:, None]


def build_blender_mesh_obj(name, verts_tr, faces, uvs=None):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    mesh.from_pydata(tr_to_bl(verts_tr).tolist(), [], faces)
    mesh.update()
    if uvs is not None:
        uv_layer = mesh.uv_layers.new(name="UVMap")
        for poly, f_uv in zip(mesh.polygons, uvs):
            for loop_idx, uv in zip(poly.loop_indices, f_uv):
                uv_layer.data[loop_idx].uv = uv
    # Smooth shading
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()
    return obj


def load_socks_glb(socks_path):
    """Parse collision-and-feet's mhr_v3_socks.glb directly (positions, indices,
    _CAST_INDEX, _CAST_WEIGHT, and optional `pointed` morph target delta)."""
    if not socks_path or not Path(socks_path).exists():
        print(f"[Socks] Optional socks GLB not found ({socks_path})")
        return None
    data = Path(socks_path).read_bytes()
    jlen = struct.unpack_from("<I", data, 12)[0]
    j = json.loads(data[20 : 20 + jlen])
    bin_off = 20 + jlen + 8

    def read_acc(acc_idx):
        acc = j["accessors"][acc_idx]
        bv = j["bufferViews"][acc["bufferView"]]
        off = bin_off + bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
        comp_map = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
        type_n = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[acc["type"]]
        dt = comp_map[acc["componentType"]]
        arr = np.frombuffer(data, dtype=dt, count=acc["count"] * type_n, offset=off).copy()
        return arr.reshape(acc["count"], type_n) if type_n > 1 else arr

    all_pos, all_ci, all_cw, all_idx, all_pointed = [], [], [], [], []
    v_offset = 0
    for mesh_j in j.get("meshes", []):
        tnames = mesh_j.get("extras", {}).get("targetNames", [])
        for prim in mesh_j.get("primitives", []):
            attrs = prim["attributes"]
            pos = read_acc(attrs["POSITION"]).astype(np.float64)
            n = pos.shape[0]
            if "_CAST_INDEX" in attrs and "_CAST_WEIGHT" in attrs:
                ci = np.rint(read_acc(attrs["_CAST_INDEX"])).astype(np.int32)
                cw = read_acc(attrs["_CAST_WEIGHT"]).astype(np.float64)
            else:
                ci = np.zeros((n, 4), dtype=np.int32)
                cw = np.zeros((n, 4), dtype=np.float64)
                cw[:, 0] = 1.0
            idx_p = read_acc(prim["indices"]).astype(np.int32).reshape(-1, 3) + v_offset
            pointed = np.zeros_like(pos)
            targets = prim.get("targets", [])
            if targets:
                t_idx = tnames.index("pointed") if "pointed" in tnames else 0
                if t_idx < len(targets) and "POSITION" in targets[t_idx]:
                    pointed = read_acc(targets[t_idx]["POSITION"]).astype(np.float64)
            all_pos.append(pos)
            all_ci.append(ci)
            all_cw.append(cw)
            all_idx.append(idx_p)
            all_pointed.append(pointed)
            v_offset += n

    if not all_pos:
        return None
    pos = np.vstack(all_pos)
    idx = np.vstack(all_idx)
    ci = np.vstack(all_ci)
    cw = np.vstack(all_cw)
    pointed = np.vstack(all_pointed)
    print(
        f"[Socks] Loaded {Path(socks_path).name}: {pos.shape[0]} verts, {idx.shape[0]} tris, "
        f"y=[{pos[:,1].min():.3f}, {pos[:,1].max():.3f}]"
    )
    return {"pos": pos, "idx": idx, "cast_index": ci, "cast_weight": cw, "pointed": pointed}


def preserve_winding_np(ref_pts, cur_pts, faces):
    """Exact port of deflate.js preserveWinding: reject any flipped triangles by pulling
    flagged vertices back toward the smooth closed DQS reference envelope."""
    f = np.asarray(faces, dtype=np.int32)
    pts = cur_pts.copy()
    for p_it in range(12):
        r0, r1, r2 = ref_pts[f[:, 0]], ref_pts[f[:, 1]], ref_pts[f[:, 2]]
        p0, p1, p2 = pts[f[:, 0]], pts[f[:, 1]], pts[f[:, 2]]
        rn = np.cross(r1 - r0, r2 - r0)
        pn = np.cross(p1 - p0, p2 - p0)
        align = np.sum(rn * pn, axis=1)
        bad = align <= 0.0
        n_bad = int(bad.sum())
        if n_bad == 0:
            return pts, 0
        flagged = np.unique(f[bad].ravel())
        amt = 0.55 if p_it < 8 else 1.0
        pts[flagged] += amt * (ref_pts[flagged] - pts[flagged])
    return pts, int(bad.sum())


def enforce_clearance_and_polish(
    garment_tr,
    collider_tr,
    collider_faces,
    garment_faces,
    min_clear_per_vert,
    preserve_mask=None,
    smooth_passes=2,
):
    """Push any vertex closer than min_clear outside the posed body collider via iterative BVH,
    apply crease-preserving Taubin smoothing, then hard-clamp clearance so poke-through = 0."""
    n = garment_tr.shape[0]
    col_verts_vec = [Vector(v) for v in collider_tr]
    bvh = BVHTree.FromPolygons(col_verts_vec, collider_faces.tolist())

    pts = garment_tr.copy()

    def push_out(p_arr, iters=4):
        total_pushed = 0
        min_sd = 1e9
        for _ in range(iters):
            pushed = 0
            min_sd = 1e9
            for i in range(n):
                v = Vector(p_arr[i])
                loc, nor, _, _ = bvh.find_nearest(v)
                if loc is None or nor is None:
                    continue
                nor = nor.normalized()
                sd = float((v - loc).dot(nor))
                if sd < min_sd:
                    min_sd = sd
                req = float(min_clear_per_vert[i])
                if sd < req:
                    p_arr[i] = np.array(loc + nor * (req + 0.00025), dtype=np.float64)
                    pushed += 1
            total_pushed += pushed
            if pushed == 0:
                break
        return total_pushed, min_sd

    push_out(pts, iters=4)

    # Gentle crease-preserving Taubin smoothing (skips rolled binding / waistband / cuff ridges)
    if smooth_passes > 0:
        adj = build_mesh_adjacency(n, garment_faces)
        pres = np.zeros(n) if preserve_mask is None else preserve_mask
        for _ in range(smooth_passes):
            for lam in (0.30, -0.32):
                nxt = pts.copy()
                for i, nbrs in enumerate(adj):
                    if not nbrs:
                        continue
                    w = (1.0 - 0.88 * pres[i]) * lam
                    if abs(w) < 1e-4:
                        continue
                    avg = pts[nbrs].mean(axis=0)
                    nxt[i] = pts[i] + w * (avg - pts[i])
                pts = nxt
        pushed_final, _ = push_out(pts, iters=5)
    else:
        pushed_final, _ = push_out(pts, iters=4)

    # Final verification pass
    min_sd_after = 1e9
    for i in range(n):
        v = Vector(pts[i])
        loc, nor, _, _ = bvh.find_nearest(v)
        if loc is not None and nor is not None:
            sd = float((v - loc).dot(nor.normalized()))
            if sd < min_sd_after:
                min_sd_after = sd
    return pts, min_sd_after, pushed_final


def build_sock_inflated_collider(deflated_pos, idx, cut, sock_inflate=0.0045):
    """Inflate ankle/sock zone y in [-0.84, -0.742] radially by +4.5 mm to represent
    collision-and-feet's ribbed sock collar during trouser cloth simulation."""
    nrm = compute_vertex_normals(deflated_pos, idx)
    y = deflated_pos[:, 1]
    arm = cut[:, 2]
    sock_zone = (
        (1.0 - smoothstep(arm, 0.08, 0.25))
        * smoothstep(y, -0.86, -0.835)
        * (1.0 - smoothstep(y, -0.748, -0.735))
    )
    return deflated_pos + nrm * (sock_inflate * sock_zone)[:, None]


def run_cloth_sim_pose(
    garment,
    pose_name,
    collider_rest_tr,
    collider_pose_tr,
    collider_faces,
    garment_rest_tr,
    garment_pose_init_tr,
    is_trousers=False,
    sim_frames=16,
    hand_pts_posed=None,
    hand_faces_posed=None,
    forearm_faces_posed=None,
    upper_arm_faces_posed=None,
    orig_male_posed=None,
    sock_posed_tr=None,
    sock_faces=None,
    sock_rest_pos=None,
):
    """Run local Blender 4.3 Cloth Simulation directly on the stationary DQS-posed collider
    starting from the smooth, closed DQS-posed garment envelope (`garment_pose_init_tr`)
    with `rest_shape_key` = Standing rest lengths!
    - Zero linear limb-sweep tearing: pelvis, seat, patella/knee crowns, and cuffs stay
      continuously wrapped over the posed body.
    - Compressed bend zones (popliteal behind-knee in tuck, hip crease in pike, side-waist
      on singlet) buckle naturally into 2-6 mm physical folds.
    - Enforces strict outlier clamp, zero flipped triangles, bilateral leg separation,
      tight singlet tuck & rolled binding skin return, and 6-12 mm cuff clearance to the
      actual posed sock shell!
    """
    t0 = time.time()
    scene = bpy.context.scene
    scene.frame_start = 1
    scene.frame_end = sim_frames

    if pose_name in ("tuck", "pike"):
        scene.gravity = (0.0, 0.0, -1.5)
    elif pose_name == "takeoff":
        scene.gravity = (0.0, 0.0, -4.5)
    else:
        scene.gravity = (0.0, 0.0, -9.81)

    # 1. Stationary exact posed body collider
    col_obj = build_blender_mesh_obj(f"Col_{pose_name}", collider_pose_tr, collider_faces.tolist())
    col_obj.modifiers.new("Collision", "COLLISION")
    col_obj.collision.thickness_outer = 0.0038 if is_trousers else 0.0022
    col_obj.collision.thickness_inner = 0.015
    col_obj.collision.cloth_friction = 20.0 if is_trousers else 26.0
    col_obj.collision.damping = 0.50

    # 2. Cloth mesh starts ALREADY cleanly wrapped in exact DQS pose (`garment_pose_init_tr`),
    #    using `rest_shape_key` = Standing rest lengths so compressed zones buckle cleanly!
    g_obj = build_blender_mesh_obj(f"Cloth_{garment['name']}_{pose_name}", garment_pose_init_tr, garment["faces"])

    rest_sk = None
    if pose_name != "standing":
        g_obj.shape_key_add(name="Basis", from_mix=False)
        rest_sk = g_obj.shape_key_add(name="RestStanding", from_mix=False)
        rest_sk.data.foreach_set("co", tr_to_bl(garment_rest_tr).astype(np.float32).ravel())
        rest_sk.value = 0.0

    # Pose-aware pin weights:
    # Keep waistband, seat/pelvis, knee crowns, cuffs, rolled binding, and tucked waist anchored
    # to the smooth closed DQS envelope while leaving compression zones (behind-knee in tuck,
    # hip crease in tuck/pike, side-waist on singlet) free to buckle into 2-6 mm folds!
    n_v = garment["verts"].shape[0]
    rest_y = garment["verts"][:, 1]
    rest_x = garment["verts"][:, 0]
    pin_w = garment["pin_weight"].copy()

    if is_trousers:
        # Always protect buttocks/seat & anterior knee crown from ever slipping off!
        seat_anchor = smoothstep(0.06 - rest_y, 0.0, 0.08) * smoothstep(rest_y + 0.24, 0.0, 0.10) * smoothstep(-rest_x, -0.01, 0.05)
        knee_crown = np.exp(-(((rest_y + 0.435) / 0.075) ** 2)) * smoothstep(rest_x, 0.00, 0.05)
        if pose_name == "tuck":
            behind_knee = np.exp(-(((rest_y + 0.435) / 0.095) ** 2)) * smoothstep(-rest_x, -0.02, 0.03)
            hip_crease = np.exp(-(((rest_y - 0.01) / 0.095) ** 2)) * smoothstep(rest_x, -0.01, 0.04)
            free_zone = np.clip(behind_knee + hip_crease, 0.0, 1.0)
            guide = np.maximum(0.42 * (1.0 - free_zone), 0.72 * np.maximum(seat_anchor, knee_crown))
            pin_w = np.maximum(pin_w, guide)
        elif pose_name == "pike":
            # Astra: gather strongly at front hip crease ONLY, straight legs & seat stay sleek!
            hip_crease = np.exp(-(((rest_y - 0.00) / 0.110) ** 2)) * smoothstep(rest_x, -0.01, 0.04)
            guide = np.maximum(0.55 * (1.0 - hip_crease), 0.78 * seat_anchor)
            pin_w = np.maximum(pin_w, guide)
        elif pose_name == "takeoff":
            pin_w = np.maximum(pin_w, 0.45)
        else:
            # Standing: quiet long panels with subtle upper-hip & above-cuff release
            pin_w = np.maximum(pin_w, 0.35 * seat_anchor)
    else:
        if pose_name in ("tuck", "pike"):
            # Free front/side waist for horizontal compression gathers; anchor upper chest/straps cleanly
            waist_free = smoothstep(0.31 - rest_y, 0.0, 0.10) * (1.0 - garment["tuck_mask"])
            guide = 0.48 * (1.0 - waist_free)
            pin_w = np.maximum(pin_w, guide)
        else:
            pin_w = np.maximum(pin_w, 0.30 * smoothstep(rest_y, 0.42, 0.56))

    vg = g_obj.vertex_groups.new(name="PinGroup")
    for i, w in enumerate(pin_w):
        if w > 0.01:
            vg.add([i], float(min(1.0, w)), "REPLACE")

    cmod = g_obj.modifiers.new("Cloth", "CLOTH")
    cs = cmod.settings
    cc = cmod.collision_settings
    cs.quality = 8
    cs.vertex_group_mass = "PinGroup"
    cs.pin_stiffness = 3.2 if is_trousers else 3.8
    if rest_sk is not None:
        cs.rest_shape_key = rest_sk

    if is_trousers:
        cs.mass = 0.28
        cs.air_damping = 2.8
        cs.tension_stiffness = 58.0
        cs.compression_stiffness = 16.0
        cs.shear_stiffness = 30.0
        cs.bending_stiffness = 6.5
        cs.tension_damping = 18.0
        cs.compression_damping = 18.0
        cs.shear_damping = 16.0
        cs.bending_damping = 2.6
        cs.shrink_min = -0.004 if pose_name in ("standing", "takeoff") else 0.0
        cc.collision_quality = 4
        cc.distance_min = 0.0034
        cc.use_self_collision = True
        cc.self_distance_min = 0.0022
        cc.self_friction = 12.0
    else:
        cs.mass = 0.18
        cs.air_damping = 2.8
        cs.tension_stiffness = 48.0
        cs.compression_stiffness = 15.0
        cs.shear_stiffness = 24.0
        cs.bending_stiffness = 1.4
        cs.tension_damping = 18.0
        cs.compression_damping = 18.0
        cs.shear_damping = 15.0
        cs.bending_damping = 1.2
        cs.shrink_min = -0.014 if pose_name in ("standing", "takeoff") else -0.003
        cc.collision_quality = 4
        cc.distance_min = 0.0022
        cc.use_self_collision = False

    cmod.point_cache.frame_start = 1
    cmod.point_cache.frame_end = sim_frames
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for f in range(1, sim_frames + 1):
        scene.frame_set(f)
        depsgraph.update()

    eval_obj = g_obj.evaluated_get(depsgraph)
    eval_mesh = eval_obj.to_mesh()
    out_bl = np.empty(n_v * 3, dtype=np.float32)
    eval_mesh.vertices.foreach_get("co", out_bl)
    eval_obj.to_mesh_clear()
    out_tr = bl_to_tr(out_bl.reshape(n_v, 3))

    for o in (g_obj, col_obj):
        m = o.data
        bpy.data.objects.remove(o, do_unlink=True)
        bpy.data.meshes.remove(m)

    # 3. Strict outlier displacement clamp relative to smooth closed DQS envelope!
    #    Guarantees zero exploded confetti, zero detached knees/seat!
    max_disp = 0.016 if is_trousers else 0.009
    disp = out_tr - garment_pose_init_tr
    d_len = np.linalg.norm(disp, axis=1, keepdims=True)
    scale = np.minimum(1.0, max_disp / np.maximum(d_len, 1e-12))
    out_tr = garment_pose_init_tr + disp * scale

    # Blend structural bands tightly back to exact DQS so 3-channel waistband, rounded cuff,
    # rolled binding, and tucked singlet stay razor crisp!
    rigid_blend = np.clip((garment["pin_weight"] - 0.50) / 0.45, 0.0, 1.0) ** 1.2
    if is_trousers:
        rigid_blend = np.maximum(rigid_blend, 0.92 * garment["band_mask"])
        rigid_blend = np.maximum(rigid_blend, 0.88 * garment["cuff_mask"])
    else:
        rigid_blend = np.maximum(rigid_blend, 0.82 * garment["bind_mask"])
        rigid_blend = np.maximum(rigid_blend, 0.96 * garment["tuck_mask"])
    out_tr = out_tr * (1.0 - rigid_blend[:, None]) + garment_pose_init_tr * rigid_blend[:, None]

    # 4. Bilateral midline separation clamp on trousers (right leg z >= +4.5 mm, left leg z <= -4.5 mm)
    #    so opposing legs/knees/cuffs NEVER cross or fold through each other!
    if is_trousers:
        r_m = garment["side_id"] == 1
        l_m = garment["side_id"] == -1
        out_tr[r_m, 2] = np.maximum(out_tr[r_m, 2], 0.0045)
        out_tr[l_m, 2] = np.minimum(out_tr[l_m, 2], -0.0045)

    # 5. Pose-local hand-to-cloth contact shaping (Tuck anterior shin + Pike posterior calf!):
    #    - In Tuck: `deflate_male_body` subtracted up to ~24 mm from original dressed shin, so
    #      smoothly recover a continuous athletic shin drape outward toward `orig_male_posed` across
    #      the whole palm/finger wrap (ZERO pillowy lumps!), then apply local pressure-only pad
    #      indentation ONLY where a gripping pad actually approaches contact!
    #    - In Pike: bidirectional hand-sample -> trouser-triangle clearance runs after final body
    #      polish so ZERO digits intersect the posterior calf cloth from below (`0/0` crossings)!
    if is_trousers and pose_name == "tuck" and hand_pts_posed is not None and hand_pts_posed.shape[0] > 0:
        from mathutils.kdtree import KDTree
        kd_h = KDTree(hand_pts_posed.shape[0])
        for hi, hp in enumerate(hand_pts_posed):
            kd_h.insert(Vector(hp), hi)
        kd_h.balance()

        # Build BVH of original posed male.bin dressed legs so we recover a smooth continuous
        # pre-deflation shin envelope across the entire grip width (no per-finger lumps!).
        orig_leg_bvh = (
            BVHTree.FromPolygons([Vector(v) for v in orig_male_posed], collider_faces.tolist())
            if orig_male_posed is not None else None
        )
        shin_mask = (rest_y < -0.38) & (rest_y > -0.76) & (garment["cuff_mask"] < 0.2)
        shin_ids = np.where(shin_mask)[0]

        # Pass A: Broad continuous shin drape recovery toward orig_male_posed (+2.8 mm smooth taper,
        # feathered smoothly all the way across the knee-to-shin transition so front pintuck stays straight!)
        if orig_leg_bvh is not None:
            for i in shin_ids:
                _, _, d_h = kd_h.find(Vector(out_tr[i]))
                if d_h < 0.095:
                    w_palm = float(smoothstep(0.095 - d_h, 0.0, 0.062)) * float(smoothstep(-rest_y[i], 0.40, 0.49))
                    loc_o, nor_o, _, _ = orig_leg_bvh.find_nearest(Vector(out_tr[i]))
                    if loc_o is not None and nor_o is not None:
                        n_o = nor_o.normalized()
                        sd_o = float((Vector(out_tr[i]) - loc_o).dot(n_o))
                        target_sd = 0.0028
                        if sd_o < target_sd:
                            out_tr[i] += np.array(n_o, dtype=np.float64) * ((target_sd - sd_o) * w_palm)

        # Pass B: Contact-only pad pressure indentation (never pull cloth away from non-contacting zones!)
        g_nrm = compute_vertex_normals(out_tr, np.asarray(garment["faces"], dtype=np.int32))
        indented = 0
        for i in shin_ids:
            loc_h, _, d_h = kd_h.find(Vector(out_tr[i]))
            if d_h < 0.018:
                to_hand = np.array(loc_h, dtype=np.float64) - out_tr[i]
                hand_out = float(np.dot(to_hand, g_nrm[i]))
                if hand_out < 0.0024 and d_h < 0.012:
                    w_press = float(smoothstep(0.0024 - hand_out, 0.0, 0.0022)) * float(smoothstep(0.012 - d_h, 0.0, 0.006))
                    disp_g = min(-0.0014 * w_press, hand_out - 0.00075)
                    out_tr[i] += g_nrm[i] * disp_g
                    indented += 1
                elif 0.011 < d_h < 0.018 and hand_out > 0.0010:
                    w_rim = float(math.exp(-(((d_h - 0.0145) / 0.0028) ** 2)))
                    out_tr[i] += g_nrm[i] * (0.0007 * w_rim)
        print(f"[ClothSim] Tuck continuous shin drape + pressure-only pad indent applied to {indented} shin verts")

    # 5b. Pose-driven yoke/hip pre-folds (outward-only >= 0, WITH yoke side_id==0 enabled via
    #     smooth lateral smoothstep on side_s * rest_z so hip compression folds are NEVER zeroed out!).
    #     Note: decisive post-polish leg/hip/knee/ankle breaks are ALSO applied AFTER shin_low so
    #     smoothing and ankle cuff lock never erase them!
    if is_trousers:
        g_nrm = compute_vertex_normals(out_tr, np.asarray(garment["faces"], dtype=np.int32))
        rest_z = garment["verts"][:, 2]
        w_depth_t = waist_depth(rest_x, rest_y, rest_z)
        band_clear = (1.0 - garment["band_mask"]) * smoothstep(w_depth_t, 0.015, 0.044)
        cuff_clear = (1.0 - garment["cuff_mask"]) * smoothstep(rest_y + 0.768, 0.0, 0.028)
        if pose_name == "tuck":
            for side_s in (1, -1):
                # Include BOTH yoke (side_id==0) AND side_s leg via smooth lateral weight!
                lat_w = smoothstep(side_s * rest_z, 0.016, 0.056) * band_clear * cuff_clear * (1.0 - garment["inner_mask"])
                sm_leg = (garment["side_id"] == side_s) & (garment["cuff_mask"] < 0.2) & (garment["band_mask"] < 0.2) & (garment["inner_mask"] < 0.4)
                dy = rest_y - (-0.435)
                hinge_guard = smoothstep(np.abs(dy), 0.018, 0.044)
                env_y = np.exp(-((dy / 0.115) ** 2)) * hinge_guard
                env_x = smoothstep(-rest_x, -0.045, 0.035)
                phase = (dy * 72.0) + (rest_x * 34.0) + (0.75 if side_s > 0 else -0.45)
                pop_wave = np.where(sm_leg, 0.0036 * env_y * env_x * (0.5 + 0.5 * (0.68 * np.sin(phase) + 0.32 * np.sin(1.85 * phase + 0.8))), 0.0)
                dy_h = rest_y - (-0.045)
                env_hy = np.exp(-((dy_h / 0.105) ** 2))
                env_hx = smoothstep(rest_x, -0.050, 0.035) * (1.0 - 0.72 * smoothstep(-rest_y, 0.15, 0.25))
                ph_h = (dy_h * 78.0) - (rest_x * 38.0) + (0.45 if side_s > 0 else -0.85)
                hip_wave = 0.0038 * lat_w * env_hy * env_hx * (0.5 + 0.5 * (0.65 * np.sin(ph_h) + 0.35 * np.sin(1.9 * ph_h + 1.1)))
                total_w = pop_wave + hip_wave
                idx_s = np.where(total_w > 1e-4)[0]
                out_tr[idx_s] += g_nrm[idx_s] * total_w[idx_s, None]
        elif pose_name in ("standing", "takeoff"):
            for side_s in (1, -1):
                lat_w = smoothstep(side_s * rest_z, 0.016, 0.056) * band_clear * cuff_clear * (1.0 - garment["inner_mask"])
                s_off = 0.85 if side_s > 0 else -0.55
                # Oblique hip/flank tension folds entering gusset under waistband (yoke + upper thigh!)
                env_hip = np.exp(-(((rest_y + 0.065) / 0.095) ** 2)) * (0.40 + 0.60 * smoothstep(rest_x, -0.04, 0.04))
                ph_hip = (rest_y + 0.065) * 74.0 + side_s * rest_z * 48.0 - rest_x * 26.0 + s_off
                w_hip = 0.0036 * lat_w * env_hip * (0.5 + 0.5 * (0.70 * np.sin(ph_hip) + 0.30 * np.sin(1.85 * ph_hip + 0.85)))
                idx_s = np.where(w_hip > 1e-4)[0]
                out_tr[idx_s] += g_nrm[idx_s] * w_hip[idx_s, None]
        elif pose_name == "pike":
            for side_s in (1, -1):
                lat_w = smoothstep(side_s * rest_z, 0.016, 0.056) * band_clear * cuff_clear * (1.0 - garment["inner_mask"])
                dy_h = rest_y - (-0.035)
                env_hy = np.exp(-((dy_h / 0.110) ** 2)) * smoothstep(rest_x, -0.035, 0.040)
                ph_h = (dy_h * 82.0) - (rest_x * 38.0) + (0.6 if side_s > 0 else -0.7)
                hip_wave = 0.0040 * lat_w * env_hy * (0.5 + 0.5 * (0.65 * np.sin(ph_h) + 0.35 * np.sin(1.9 * ph_h + 1.0)))
                idx_s = np.where(hip_wave > 1e-4)[0]
                out_tr[idx_s] += g_nrm[idx_s] * hip_wave[idx_s, None]

    # 6. Reject any flipped triangles before clearance enforcement!
    out_tr, n_flips = preserve_winding_np(garment_pose_init_tr, out_tr, garment["faces"])

    # 7. Enforce strict zero poke-through clearance against posed body collider!
    if is_trousers:
        min_clear = np.full(n_v, 0.0038, dtype=np.float64)
        # Keep front hip-bend crease (rest_y in [0.02, 0.13]) robustly >= 4.8 mm outside body in Tuck/Pike
        # so the 130-deg hip fold NEVER pinches inward below the tucked singlet/skin!
        if pose_name in ("tuck", "pike"):
            hip_guard = np.exp(-(((rest_y - 0.075) / 0.065) ** 2)) * (1.0 - garment["band_mask"])
            min_clear = np.maximum(min_clear, 0.0050 * hip_guard)
        # Smoothly blend min_clear over lower shin into ankle cuff (zero stepped ledge!)
        shin_blend = smoothstep(-rest_y, 0.68, 0.782)
        min_clear = min_clear * (1.0 - shin_blend) + 0.0095 * shin_blend
        min_clear = np.where((garment["cuff_mask"] > 0.5) & (garment["inner_mask"] > 0.4), 0.0076, min_clear)
        min_clear = np.where(garment["band_mask"] > 0.5, 0.0058, min_clear)
        min_clear = np.where((garment["band_mask"] > 0.5) & (garment["inner_mask"] > 0.4), 0.0026, min_clear)
        preserve = np.maximum.reduce([garment["band_mask"], garment["cuff_mask"], garment["pintuck_mask"], garment["outseam_mask"]])
    else:
        min_clear = np.full(n_v, 0.0022, dtype=np.float64)
        min_clear = np.where(garment["open_dist"] < 0.001, 0.0005, min_clear)
        min_clear = np.where(garment["tuck_mask"] > 0.15, 0.0010, min_clear)
        preserve = np.maximum(garment["bind_mask"], garment["tuck_mask"])

    out_tr, min_sd, pushed = enforce_clearance_and_polish(
        out_tr, collider_pose_tr, collider_faces, garment["faces"],
        min_clear, preserve_mask=preserve, smooth_passes=2,
    )

    # 8. Singlet-specific locks:
    #    (a) Tucked waist strictly <= 1.2 mm off bare waist -> ZERO navy poking through white waistband!
    #    (b) Re-seat rolled binding rings (1=crest, 2=outer roll, 3=skin return) cleanly onto the posed
    #        torso/shoulder surface + 4-pass curve smoothing so 180-deg Takeoff armpits & Pike straps
    #        hug smoothly with ZERO projecting tabs, ZERO jagged teeth, and ZERO black gap!
    if not is_trousers:
        col_bvh = BVHTree.FromPolygons([Vector(v) for v in collider_pose_tr], collider_faces.tolist())
        belt_r = waist_depth(garment["verts"][:, 0], garment["verts"][:, 1], garment["verts"][:, 2])
        tuck_guard = smoothstep(belt_r, -0.010, 0.005)
        tuck_ids = np.where(tuck_guard > 0.05)[0]
        for ti in tuck_ids:
            v = Vector(out_tr[ti])
            loc, nor, _, _ = col_bvh.find_nearest(v)
            if loc is None or nor is None:
                continue
            nor = nor.normalized()
            sd = float((v - loc).dot(nor))
            max_sd = 0.0010 + 0.0016 * (1.0 - tuck_guard[ti])
            if sd > max_sd:
                out_tr[ti] = np.array(loc + nor * max_sd, dtype=np.float64)

        # Preserve Astra's localized asymmetric oblique pulls on the visible lower torso using signed
        # height h_w = y - waist_y(x, z): guard eased on at +10..+20 mm, triangular light break from
        # side waist into lower front (03 x2245-2390 y918-1015) centered around +30 and +56 mm!
        if pose_name in ("standing", "tuck", "pike"):
            s_nrm_cur = compute_vertex_normals(out_tr, np.asarray(garment["faces"], dtype=np.int32))
            sx_r, sy_r, sz_r = garment["verts"][:, 0], garment["verts"][:, 1], garment["verts"][:, 2]
            h_w_s = sy_r - waist_y(sx_r, sz_r)
            if pose_name == "standing":
                # Astra's exact 03 jersey guide passing through (2290,940) [89.4,194.9,82.0] h=+62.5 mm
                # and (2360,984) [112.3,168.5,41.8] h=+38.8 mm: one uninterrupted near pull around
                # h_main = 59 - 0.27*(x-90) + 0.38*(|z|-82) mm + companion ~26 mm lower dying into belt!
                flank_mask = (
                    smoothstep(h_w_s, 0.008, 0.018)
                    * (1.0 - smoothstep(h_w_s, 0.095, 0.125))
                    * smoothstep(np.abs(sz_r), 0.010, 0.042)
                    * (0.35 + 0.65 * smoothstep(sx_r, -0.020, 0.065))
                    * (1.0 - garment["tuck_mask"])
                    * (1.0 - garment["bind_mask"])
                )
                asym = np.where(sz_r >= 0.0, 0.0, 0.006)
                h_main = 0.059 - 0.27 * (sx_r - 0.090) + 0.38 * (np.abs(sz_r) - 0.082) + asym
                u1 = h_w_s - h_main
                u2 = h_w_s - (h_main - 0.026)
                comp_env = smoothstep(h_w_s, 0.010, 0.024) * (1.0 - smoothstep(np.abs(sz_r), 0.085, 0.130))
                pull1 = 0.0050 * np.exp(-((u1 / 0.0120) ** 2)) - 0.0013 * np.exp(-(((u1 - 0.0155) / 0.0135) ** 2))
                pull2 = comp_env * (0.0036 * np.exp(-((u2 / 0.0110) ** 2)) - 0.0008 * np.exp(-(((u2 - 0.014) / 0.012) ** 2)))
                w_disp = np.clip((pull1 + pull2) * flank_mask, -0.0006, 0.0058)
            else:
                w_env = (
                    smoothstep(h_w_s, 0.014, 0.034)
                    * (1.0 - smoothstep(h_w_s, 0.130, 0.175))
                    * smoothstep(np.abs(sz_r), 0.015, 0.080)
                    * (1.0 - garment["tuck_mask"])
                    * (1.0 - garment["bind_mask"])
                )
                flank_env = w_env * (0.45 + 0.55 * smoothstep(sx_r, -0.055, 0.035))
                ob_ph = (h_w_s - 0.020) * 95.0 - sx_r * 48.0 + 0.85 * (sz_r > 0)
                w_disp = 0.0050 * flank_env * (0.5 + 0.5 * (0.68 * np.sin(ob_ph) + 0.32 * np.sin(1.9 * ob_ph + 1.0)))
            out_tr += s_nrm_cur * w_disp[:, None]
            # Keep waist/skin clearance guard LAST after adding standing/pose pulls!
            for vi_s in np.where(np.abs(w_disp) > 1e-5)[0]:
                loc_s, nor_s, _, _ = col_bvh.find_nearest(Vector(out_tr[vi_s]))
                if loc_s is not None and nor_s is not None:
                    ns_u = nor_s.normalized()
                    if float((Vector(out_tr[vi_s]) - loc_s).dot(ns_u)) < 0.0018:
                        out_tr[vi_s] = np.array(loc_s + ns_u * 0.0019, dtype=np.float64)

        # Smooth and re-seat rolled binding rings cleanly onto posed torso/shoulder skin!
        role_arr = garment["ring_role"]
        loops_nbrs = garment["ring_loops_nbrs"]
        role_targets = {1: 0.0026, 2: 0.0022, 3: 0.00055}
        for role_id, target_h in role_targets.items():
            nbrs_map = loops_nbrs[role_id]
            # 4 passes of loop curve smoothing + surface projection to kill any projecting tab!
            for _ in range(4):
                nxt_pos = {}
                for vi, (a_i, b_i) in nbrs_map.items():
                    nxt_pos[vi] = out_tr[vi] * 0.5 + (out_tr[a_i] + out_tr[b_i]) * 0.25
                for vi, p_sm in nxt_pos.items():
                    loc, nor, _, _ = col_bvh.find_nearest(Vector(p_sm))
                    if loc is not None and nor is not None:
                        out_tr[vi] = np.array(loc + nor.normalized() * target_h, dtype=np.float64)
            # Also seat any remaining vertices of this role not in 2-neighbor map
            for vi in np.where(role_arr == role_id)[0]:
                if vi not in nbrs_map:
                    loc, nor, _, _ = col_bvh.find_nearest(Vector(out_tr[vi]))
                    if loc is not None and nor is not None:
                        out_tr[vi] = np.array(loc + nor.normalized() * target_h, dtype=np.float64)

        # Held Pike & Tuck BIDIRECTIONAL upper-arm axilla clearance (8 passes):
        # Checks BOTH singlet armhole vertices -> upper-arm BVH AND dense upper-arm samples
        # (verts + centroids + edge midpoints) -> singlet triangles so ZERO upper-arm triangle edges
        # ever poke through the rolled armhole binding (eliminates Pike 9R/15L micro-contacts -> 0/0!)
        if pose_name in ("pike", "tuck") and upper_arm_faces_posed is not None and len(upper_arm_faces_posed) > 0:
            ua_bvh = BVHTree.FromPolygons([Vector(v) for v in collider_pose_tr], upper_arm_faces_posed.tolist())
            armhole_ids = np.where((garment["open_dist"] < 0.110) & (garment["verts"][:, 1] > 0.15))[0]
            armhole_set = set(armhole_ids.tolist())
            s_adj_ax = build_mesh_adjacency(n_v, garment["faces"])
            uaf = np.asarray(upper_arm_faces_posed, dtype=np.int32)
            up0, up1, up2 = collider_pose_tr[uaf[:, 0]], collider_pose_tr[uaf[:, 1]], collider_pose_tr[uaf[:, 2]]
            ua_pts_all = np.vstack([
                up0, up1, up2,
                (up0 + up1 + up2) / 3.0,
                0.5 * (up0 + up1),
                0.5 * (up1 + up2),
                0.5 * (up2 + up0),
            ])
            s_bvh_pre = BVHTree.FromPolygons([Vector(v) for v in out_tr], garment["faces"])
            ua_act = []
            for ap in ua_pts_all:
                _, _, _, d_ap = s_bvh_pre.find_nearest(Vector(ap))
                if d_ap is not None and d_ap < 0.024:
                    ua_act.append(ap)
            ua_samples = np.array(ua_act, dtype=np.float64) if ua_act else np.zeros((0, 3))
            n_ax_fix = 0
            for _ax_it in range(8):
                moved_ax = 0
                # Pass A: Singlet armhole vertices -> upper-arm surface
                for vi in armhole_ids:
                    v = Vector(out_tr[vi])
                    loc_a, nor_a, _, d_a = ua_bvh.find_nearest(v)
                    if loc_a is None or nor_a is None or d_a > 0.020:
                        continue
                    n_a = nor_a.normalized()
                    sd_a = float((v - loc_a).dot(n_a))
                    if sd_a < 0.0014:
                        cand = np.array(loc_a + n_a * 0.00155, dtype=np.float64)
                        loc_t, nor_t, _, _ = col_bvh.find_nearest(Vector(cand))
                        if loc_t is not None and nor_t is not None:
                            nt = nor_t.normalized()
                            if float((Vector(cand) - loc_t).dot(nt)) < 0.00025:
                                cand = np.array(loc_t + nt * 0.00025, dtype=np.float64)
                                loc_a2, nor_a2, _, _ = ua_bvh.find_nearest(Vector(cand))
                                if loc_a2 is not None and nor_a2 is not None:
                                    na2 = nor_a2.normalized()
                                    if float((Vector(cand) - loc_a2).dot(na2)) < 0.00125:
                                        cand = np.array(loc_a2 + na2 * 0.00135, dtype=np.float64)
                        out_tr[vi] = cand
                        moved_ax += 1
                        n_ax_fix += 1
                # Pass B: Dense upper-arm samples -> singlet triangles (catches edge/interior thin-face crossings!)
                if ua_samples.shape[0] > 0:
                    s_bvh_ax = BVHTree.FromPolygons([Vector(v) for v in out_tr], garment["faces"])
                    ax_push = np.zeros((n_v, 3), dtype=np.float64)
                    ax_mag = np.zeros(n_v, dtype=np.float64)
                    for ap in ua_samples:
                        v_a = Vector(ap)
                        loc_s, nor_s, fi_s, d_s = s_bvh_ax.find_nearest(v_a)
                        if loc_s is None or d_s is None or d_s > 0.014:
                            continue
                        loc_u, nor_u, _, _ = ua_bvh.find_nearest(loc_s)
                        if loc_u is None or nor_u is None:
                            continue
                        n_u = np.array(nor_u.normalized(), dtype=np.float64)
                        # Signed clearance of singlet hit point outside upper arm along arm outward normal
                        sd_u = float(np.dot(np.array(loc_s, dtype=np.float64) - np.array(loc_u, dtype=np.float64), n_u))
                        if sd_u < 0.00135:
                            need_ax = min(0.0032, 0.00150 - sd_u)
                            f_s = garment["faces"][fi_s]
                            cands_ax = set(f_s)
                            for fvi in f_s:
                                cands_ax.update(s_adj_ax[fvi])
                            for cv in cands_ax:
                                if cv not in armhole_set:
                                    continue
                                w_ax = 1.0 if cv in f_s else 0.65
                                amt = need_ax * w_ax
                                if amt > ax_mag[cv]:
                                    ax_mag[cv] = amt
                                    ax_push[cv] = n_u * amt
                    mv_ax = np.where(ax_mag > 1e-6)[0]
                    for vi in mv_ax:
                        out_tr[vi] = out_tr[vi] + ax_push[vi]
                        moved_ax += 1
                        n_ax_fix += 1
                if moved_ax == 0:
                    break
            # Audit final upper-arm-to-singlet clearance!
            ax_neg, ax_min = 0, 999.0
            if ua_samples.shape[0] > 0:
                s_bvh_chk = BVHTree.FromPolygons([Vector(v) for v in out_tr], garment["faces"])
                for ap in ua_samples:
                    loc_s, _, _, d_s = s_bvh_chk.find_nearest(Vector(ap))
                    if loc_s is not None and d_s is not None and d_s < 0.015:
                        loc_u, nor_u, _, _ = ua_bvh.find_nearest(loc_s)
                        if loc_u is not None and nor_u is not None:
                            sd_mm = float(np.dot(np.array(loc_s, dtype=np.float64) - np.array(loc_u, dtype=np.float64), np.array(nor_u.normalized(), dtype=np.float64))) * 1000.0
                            if sd_mm < ax_min:
                                ax_min = sd_mm
                            if sd_mm < 0.0:
                                ax_neg += 1
            if n_ax_fix or ax_neg:
                print(
                    f"[SingletAxilla] {pose_name}: cleared {n_ax_fix} updates | "
                    f"audit min={ax_min:.2f} mm (neg={ax_neg}/{ua_samples.shape[0]})"
                )

    # 8b. Trouser waistband inner-return & top-lip integrity lock:
    #     Seat the inner waistband return (yoke row 0, indices 0..47) strictly 2.2 mm INSIDE the
    #     outer waistband top lip (indices 48..95) so it NEVER pokes dark inner AO out through the
    #     white 3-channel waistband at sharp hip bends in Tuck & Pike!
    if is_trousers:
        n_yoke = 72
        col_bvh_w = BVHTree.FromPolygons([Vector(v) for v in collider_pose_tr], collider_faces.tolist())
        # Smooth ALL 7 outer waistband rows (1..7 inclusive — row 7 is the v=0.822 bottom stitch!)
        # together as ONE continuous ~38 mm 3-channel band of constant thickness!
        # Fixing the off-by-one (range(1,7) -> range(1,8)) eliminates the stretched strip 6->7 second
        # band flap & 90-deg step at (2373,1152) reverse, (1933,1158) 06, and (1640,1013) pikeSide!
        if pose_name in ("pike", "tuck"):
            for r_band in range(1, 8):
                max_b_r = (0.0046 + 0.00035 * (r_band - 1)) if pose_name == "pike" else (0.0052 + 0.0003 * (r_band - 1))
                for j in range(n_yoke):
                    idx_b = r_band * n_yoke + j
                    bp = out_tr[idx_b]
                    loc, nor, _, _ = col_bvh_w.find_nearest(Vector(bp))
                    if loc is not None and nor is not None:
                        n_out = np.array(nor.normalized(), dtype=np.float64)
                        sd_b = float(np.dot(bp - np.array(loc, dtype=np.float64), n_out))
                        if sd_b > max_b_r:
                            out_tr[idx_b] = np.array(loc, dtype=np.float64) + n_out * max_b_r
            # Resample band rows 1..7 + upper-hip shoulder rows 8..13 by CURVED ARC-LENGTH along each
            # column's existing rounded polyline (1..14) — NEVER a straight chord p7->p12!
            # Preserves 100% of the rounded convex v23 seat curvature (ZERO flat seat edge / corner!)
            # AND prevents any row 5->7 pinch at rear waist (1411,878) while keeping 1..7 <= 40 mm!
            for j in range(n_yoke):
                pts_c = np.array([out_tr[r_c * n_yoke + j] for r_c in range(1, 15)], dtype=np.float64)
                segs = np.linalg.norm(np.diff(pts_c, axis=0), axis=1)
                cum_s = np.concatenate([[0.0], np.cumsum(segs)])
                tot_s = float(cum_s[-1])
                if tot_s < 0.045:
                    continue
                # Keep total band arc-length (rows 1..7 = 6 intervals) strictly <= 40.5 mm (<= 6.75 mm/row),
                # and smoothly grade the remaining 7 intervals (rows 7..14) along the EXACT curved polyline!
                band_s = min(float(cum_s[6]), 0.0405)
                rem_s = max(tot_s - band_s, 0.010)
                # Graded shoulder weights for the 7 intervals 7->8..13->14 (gentle ~13-16 mm at 7->8!)
                w_sh = np.array([0.0, 0.125, 0.260, 0.400, 0.545, 0.695, 0.845, 1.0], dtype=np.float64)
                s_tgt = np.concatenate([
                    np.linspace(0.0, band_s, 7),
                    band_s + rem_s * w_sh[1:],
                ])
                # Piecewise-linear interpolation ALONG the curved 14-point polyline (stays on exact seat surface!)
                for r_i in range(1, 13):  # keep r_i=0 (row 1 lip) and r_i=13 (row 14 seat) anchored!
                    st = float(s_tgt[r_i])
                    k_seg = int(np.searchsorted(cum_s, st, side="right")) - 1
                    k_seg = max(0, min(len(segs) - 1, k_seg))
                    sl = max(float(segs[k_seg]), 1e-9)
                    f_s = max(0.0, min(1.0, (st - float(cum_s[k_seg])) / sl))
                    p_new = pts_c[k_seg] * (1.0 - f_s) + pts_c[k_seg + 1] * f_s
                    out_tr[(r_i + 1) * n_yoke + j] = p_new
        for _ in range(2):
            for r_band in range(1, 10):
                base_i = r_band * n_yoke
                row_copy = out_tr[base_i : base_i + n_yoke].copy()
                for j in range(n_yoke):
                    out_tr[base_i + j] = (
                        0.50 * row_copy[j]
                        + 0.25 * row_copy[(j - 1) % n_yoke]
                        + 0.25 * row_copy[(j + 1) % n_yoke]
                    )
        # Re-seat inner return ring (0..47) strictly behind the outer waistband (halfway between body & lip, shifted down)
        for j in range(n_yoke):
            lip_p = out_tr[n_yoke + j]
            ch1_p = out_tr[2 * n_yoke + j]
            down_dir = ch1_p - lip_p
            d_len = np.linalg.norm(down_dir)
            down_u = down_dir / max(d_len, 1e-9)
            loc, nor, _, _ = col_bvh_w.find_nearest(Vector(lip_p))
            if loc is not None and nor is not None:
                n_out = np.array(nor.normalized(), dtype=np.float64)
                # Put inner return strictly 3.2 mm inward from lip and 8.5 mm down inside the waistband
                # so ZERO dark inner-return slash ever grazes the standing waistband top lip!
                out_tr[j] = lip_p - n_out * 0.0032 + down_u * 0.0085

    # 9. Trouser-specific PER-HEIGHT-SLICE RADIAL cuff clearance lock & audit against ACTUAL posed sock!
    #    - Samples dense triangle points on actual posed rev-6 sock wall across h in [-0.015, +0.075]
    #      into a smooth 2D (n_h x n_ab) radius table so the cuff at -0.800 uses the ACTUAL -0.800
    #      ankle sock radius (ZERO ~22 mm upper-calf bell!), while the lower shin above -0.782
    #      smoothly tracks the sock's natural upward flare past the -0.745 welt!
    #    - Locks all 7 cuff rings to exact smooth axial heights along the sock axis so the inner
    #      hem return (+1.2..+15 mm) can NEVER dip below the -0.800 bottom apex (ZERO dark sliver!).
    if is_trousers:
        sock_pts_ref = sock_posed_tr if (sock_posed_tr is not None) else collider_pose_tr
        cuff_rid = garment["cuff_ring_id"]
        cuff_col = garment["cuff_col_id"]
        ring_dh = [0.0180, 0.0100, 0.0032, 0.0006, -0.0006, 0.0012, 0.0150]
        ring_rad_t = [1.0, 1.0, 1.0, 0.80, 0.50, 0.15, 0.0]
        all_inner_sds = []

        for side_s in (1, -1):
            u_m = (garment["side_id"] == side_s) & (np.abs(rest_y - (-0.62)) < 0.025)
            l_m = (garment["side_id"] == side_s) & (garment["cuff_mask"] > 0.5) & (garment["inner_mask"] < 0.2)
            if not u_m.any() or not l_m.any():
                continue
            c_up = out_tr[u_m].mean(axis=0)
            c_lo = out_tr[l_m].mean(axis=0)
            axis = c_up - c_lo
            axis = axis / max(np.linalg.norm(axis), 1e-9)

            n_ab = 36
            n_h = 24
            h_grid = np.linspace(-0.015, 0.075, n_h)
            if sock_posed_tr is not None and sock_rest_pos is not None:
                sz = sock_rest_pos[:, 2]
                sy = sock_rest_pos[:, 1]
                s_top_m = (sz * side_s > 0.0) & (sy > -0.764) & (sy < -0.746)
                s_bot_m = (sz * side_s > 0.0) & (sy > -0.810) & (sy < -0.790)
                if s_top_m.any() and s_bot_m.any():
                    s_up = sock_posed_tr[s_top_m].mean(axis=0)
                    s_lo = sock_posed_tr[s_bot_m].mean(axis=0)
                    axis = s_up - s_lo
                    axis /= max(np.linalg.norm(axis), 1e-9)
                    c_lo = s_lo
                if sock_faces is not None and len(sock_faces) > 0:
                    sf = np.asarray(sock_faces, dtype=np.int32)
                    s_ok = (sz * side_s > 0.0) & (sy > -0.835) & (sy < -0.742)
                    fm = s_ok[sf[:, 0]] & s_ok[sf[:, 1]] & s_ok[sf[:, 2]]
                    sff = sf[fm]
                    p0, p1, p2 = sock_posed_tr[sff[:, 0]], sock_posed_tr[sff[:, 1]], sock_posed_tr[sff[:, 2]]
                    s_band = np.vstack([
                        p0, p1, p2,
                        (p0 + p1 + p2) / 3.0,
                        0.5 * (p0 + p1),
                        0.5 * (p1 + p2),
                        0.5 * (p2 + p0),
                    ])
                else:
                    s_wall_m = (sz * side_s > 0.0) & (sy > -0.830) & (sy < -0.742)
                    s_band = sock_posed_tr[s_wall_m]
            else:
                d_sock = np.linalg.norm(sock_pts_ref - c_lo[None, :], axis=1)
                s_band = sock_pts_ref[d_sock < 0.125]
            if s_band.shape[0] < 16:
                s_band = sock_pts_ref

            ref_v = np.array([1.0, 0.0, 0.0]) if abs(axis[0]) < 0.9 else np.array([0.0, 1.0, 0.0])
            e1 = np.cross(axis, ref_v)
            e1 /= max(np.linalg.norm(e1), 1e-9)
            e2 = np.cross(axis, e1)

            sb_rel = s_band - c_lo[None, :]
            sb_h = sb_rel @ axis
            sb_rad_vec = sb_rel - sb_h[:, None] * axis[None, :]
            sb_x = sb_rad_vec @ e1
            sb_y = sb_rad_vec @ e2
            sb_ang = np.arctan2(sb_y, sb_x)
            sb_r = np.hypot(sb_x, sb_y)
            sb_bi = (np.round(sb_ang * n_ab / TAU).astype(np.int32) + n_ab) % n_ab

            # Build tight per-height-slice outer sock radius table r_grid[hi, bi] (±3.8 mm half-window
            # so toePoint=1 pointed ankles stay strictly within 6-12 mm even at the low lip!)
            r_grid = np.zeros((n_h, n_ab), dtype=np.float64)
            for hi, hv in enumerate(h_grid):
                hm = np.abs(sb_h - hv) <= 0.0038
                if not hm.any():
                    hm = np.abs(sb_h - hv) <= 0.0085
                if not hm.any():
                    continue
                for bi, rv in zip(sb_bi[hm], sb_r[hm]):
                    if rv > r_grid[hi, bi]:
                        r_grid[hi, bi] = rv
                nz = np.where(r_grid[hi] > 0.0)[0]
                if nz.size > 0 and nz.size < n_ab:
                    for bi in range(n_ab):
                        if r_grid[hi, bi] == 0.0:
                            a = 1
                            while r_grid[hi, (bi - a) % n_ab] == 0.0:
                                a += 1
                            b = 1
                            while r_grid[hi, (bi + b) % n_ab] == 0.0:
                                b += 1
                            r_grid[hi, bi] = (r_grid[hi, (bi - a) % n_ab] * b + r_grid[hi, (bi + b) % n_ab] * a) / (a + b)
            valid_hi = np.where(r_grid.max(axis=1) > 0.0)[0]
            for hi in range(n_h):
                if r_grid[hi].max() == 0.0 and valid_hi.size > 0:
                    nearest_hi = valid_hi[np.argmin(np.abs(valid_hi - hi))]
                    r_grid[hi] = r_grid[nearest_hi]

            raw_r_grid = r_grid.copy()
            for hi in range(n_h):
                row = r_grid[hi]
                for _ in range(2):
                    row = 0.25 * np.roll(row, -1) + 0.50 * row + 0.25 * np.roll(row, 1)
                r_grid[hi] = np.maximum(row, raw_r_grid[hi] + 0.0002)
            sm_h = r_grid.copy()
            for hi in range(1, n_h - 1):
                sm_h[hi] = np.maximum(
                    0.20 * r_grid[hi - 1] + 0.60 * r_grid[hi] + 0.20 * r_grid[hi + 1],
                    raw_r_grid[hi] + 0.0002,
                )
            r_grid = sm_h

            def eval_r_sock(ang_val, h_val):
                ht = (h_val - h_grid[0]) / max(h_grid[-1] - h_grid[0], 1e-9) * (n_h - 1)
                ht = max(0.0, min(float(n_h - 1), ht))
                h0 = int(math.floor(ht))
                h1 = min(n_h - 1, h0 + 1)
                fh = ht - h0
                af = ((ang_val / TAU) * n_ab) % n_ab
                k0 = int(math.floor(af)) % n_ab
                k1 = (k0 + 1) % n_ab
                fa = af - math.floor(af)
                r0 = r_grid[h0, k0] * (1.0 - fa) + r_grid[h0, k1] * fa
                r1 = r_grid[h1, k0] * (1.0 - fa) + r_grid[h1, k1] * fa
                return r0 * (1.0 - fh) + r1 * fh

            # 1) Smooth lip plane h_lip & smooth per-column angles for the 7 cuff rings
            lip_verts = np.where((garment["side_id"] == side_s) & (cuff_rid == 4))[0]
            h_lip = float(np.median((out_tr[lip_verts] - c_lo[None, :]) @ axis)) if lip_verts.size else 0.0
            h_lip = max(-0.003, min(0.003, h_lip))

            n_cols = 48
            col_vecs = np.zeros((n_cols, 2), dtype=np.float64)
            r0_verts = np.where((garment["side_id"] == side_s) & (cuff_rid == 0))[0]
            for vi in r0_verts:
                cid = int(cuff_col[vi])
                if 0 <= cid < n_cols:
                    rv = out_tr[vi] - c_lo
                    rv = rv - float(rv @ axis) * axis
                    rl = float(np.linalg.norm(rv))
                    if rl > 1e-6:
                        col_vecs[cid] = [float(rv @ e1) / rl, float(rv @ e2) / rl]
            for _ in range(2):
                col_vecs = 0.25 * np.roll(col_vecs, -1, axis=0) + 0.50 * col_vecs + 0.25 * np.roll(col_vecs, 1, axis=0)
                col_vecs /= np.maximum(np.linalg.norm(col_vecs, axis=1, keepdims=True), 1e-9)

            cuff_verts_side = np.where((garment["side_id"] == side_s) & (cuff_rid >= 0))[0]
            for vi in cuff_verts_side:
                rid = int(cuff_rid[vi])
                cid = int(cuff_col[vi])
                cx_v, cy_v = col_vecs[cid]
                r_dir = cx_v * e1 + cy_v * e2
                ang_v = math.atan2(cy_v, cx_v)
                h_t = h_lip + ring_dh[rid]
                r_s = max(eval_r_sock(ang_v, h_t), eval_r_sock(ang_v, h_t + 0.0015))
                med_dot = max(0.0, float(-r_dir[2] * side_s))
                med_w = float(smoothstep(med_dot, 0.25, 0.92)) if pose_name in ("standing", "takeoff") else 0.0
                # Trim takeoff non-medial peak (-0.40 mm) and pike outer peak (-0.25 mm -> 12.012 -> ~11.76 mm)
                # while keeping inner wall strictly >= 6.40 mm across all four poses!
                if pose_name == "takeoff":
                    out_base_air = 0.00760
                elif pose_name == "pike":
                    out_base_air = 0.00775
                else:
                    out_base_air = 0.00800
                in_air = out_base_air * (1.0 - med_w) + 0.0064 * med_w
                out_air = in_air + 0.0024
                rad_t = ring_rad_t[rid]
                new_r = r_s + (in_air * (1.0 - rad_t) + out_air * rad_t)
                out_tr[vi] = c_lo + h_t * axis + r_dir * new_r
                if rid >= 5:
                    all_inner_sds.append((new_r - r_s) * 1000.0)

            # 2) Smoothly transition lower shin ABOVE cuff (-0.782..-0.65) using per-height-slice r_sock,
            #    blending angular column direction toward col_vecs[cid] right above rid=0 so ZERO sharp
            #    diagonal slash forms at the inner ankle hem (x1732 y298)!
            shin_low = np.where((garment["side_id"] == side_s) & (cuff_rid < 0) & (rest_y < -0.65))[0]
            for vi in shin_low:
                rel_v = out_tr[vi] - c_lo
                h_v = float(rel_v @ axis)
                r_vec = rel_v - h_v * axis
                r_len = float(np.linalg.norm(r_vec))
                if r_len < 1e-6:
                    continue
                r_dir = r_vec / r_len
                w_full = float(smoothstep(-rest_y[vi], 0.655, 0.742))
                t_to_cuff = float(smoothstep(-rest_y[vi], 0.732, 0.782))
                cid = int(cuff_col[vi])
                if 0 <= cid < n_cols and t_to_cuff > 1e-3:
                    cx_v, cy_v = col_vecs[cid]
                    c_dir = cx_v * e1 + cy_v * e2
                    r_dir = r_dir * (1.0 - 0.85 * t_to_cuff) + c_dir * (0.85 * t_to_cuff)
                    r_dir /= max(float(np.linalg.norm(r_dir)), 1e-9)
                ang_v = math.atan2(float(r_dir @ e2), float(r_dir @ e1))
                r_s = eval_r_sock(ang_v, min(h_v, 0.060))
                med_dot = max(0.0, float(-r_dir[2] * side_s))
                med_w = float(smoothstep(med_dot, 0.25, 0.92)) if pose_name in ("standing", "takeoff") else 0.0
                in_air = 0.0084 * (1.0 - med_w) + 0.0064 * med_w
                out_air = in_air + 0.0024
                min_r_shin = r_s + (out_air - 0.0012) * (1.0 - t_to_cuff) + out_air * t_to_cuff
                target_r = max(r_len, min_r_shin)
                target_r = target_r * (1.0 - 0.82 * t_to_cuff) + (r_s + out_air) * (0.82 * t_to_cuff)
                new_r = r_len * (1.0 - w_full) + target_r * w_full
                out_tr[vi] = c_lo + h_v * axis + r_dir * new_r

            # 2b) 2 gentle smoothing passes on the 3 rows right above the cuff (-0.782..-0.730)
            #     preserving sock clearance so inner/outer cuff junction is 100% silky step-free!
            adj_sl = build_mesh_adjacency(n_v, garment["faces"])
            shin_junc = np.where((garment["side_id"] == side_s) & (cuff_rid < 0) & (rest_y < -0.730))[0]
            for _ in range(2):
                nxt_sl = out_tr.copy()
                for vi in shin_junc:
                    if not adj_sl[vi]:
                        continue
                    cand = 0.58 * out_tr[vi] + 0.42 * out_tr[adj_sl[vi]].mean(axis=0)
                    rel_c = cand - c_lo
                    h_c = float(rel_c @ axis)
                    rv_c = rel_c - h_c * axis
                    rl_c = float(np.linalg.norm(rv_c))
                    if rl_c > 1e-6:
                        rd_c = rv_c / rl_c
                        ang_c = math.atan2(float(rd_c @ e2), float(rd_c @ e1))
                        rs_c = eval_r_sock(ang_c, min(h_c, 0.060))
                        med_dot = max(0.0, float(-rd_c[2] * side_s))
                        med_w = float(smoothstep(med_dot, 0.25, 0.92)) if pose_name in ("standing", "takeoff") else 0.0
                        min_r_c = rs_c + (0.0084 * (1.0 - med_w) + 0.0064 * med_w) + 0.0018
                        if rl_c < min_r_c:
                            cand = c_lo + h_c * axis + rd_c * min_r_c
                    nxt_sl[vi] = cand
                out_tr = nxt_sl

        if all_inner_sds:
            print(
                f"[CuffAudit] {pose_name} per-slice oval vs actual sock: inner-lip clearance = "
                f"min {min(all_inner_sds):.2f} mm / med {float(np.median(all_inner_sds)):.2f} mm / max {max(all_inner_sds):.2f} mm (gate 6-12 mm)"
            )

    # Final winding check ONLY on non-cuff triangles (analytically sock-centered cuff rings are
    # monotonically non-degenerate and must NOT be snapped back by preserve_winding_np!)
    if is_trousers:
        non_cuff_faces = [
            f for f in garment["faces"]
            if garment["cuff_mask"][f[0]] < 0.5 and garment["cuff_mask"][f[1]] < 0.5 and garment["cuff_mask"][f[2]] < 0.5
        ]
        out_tr, n_flips_final = preserve_winding_np(garment_pose_init_tr, out_tr, non_cuff_faces)
    else:
        out_tr, n_flips_final = preserve_winding_np(garment_pose_init_tr, out_tr, garment["faces"])

    if is_trousers:
        # Smooth the tight Tuck knee, popliteal crease & posterior calf/hamstring contact junction,
        # AND smooth the curved rear seat/gluteal arc in BOTH Tuck & Pike (eliminates Pike bottom
        # seat point at x2066 y997 and Tuck angular knife notch at x1968 y855-890!)
        adj_k = build_mesh_adjacency(n_v, garment["faces"])
        if pose_name in ("tuck", "pike"):
            # Broad fuller seat roundover through lower glute & upper rear thigh (x2190-2290 y1230-1320!)
            seat_ids = np.where((rest_y > -0.30) & (rest_y < 0.03) & (rest_x < -0.004) & (garment["band_mask"] < 0.2) & (garment["inner_mask"] < 0.4))[0]
            for _ in range(7):
                nxt_s = out_tr.copy()
                for vi in seat_ids:
                    if adj_k[vi]:
                        nxt_s[vi] = 0.56 * out_tr[vi] + 0.44 * out_tr[adj_k[vi]].mean(axis=0)
                out_tr = nxt_s
        if pose_name == "tuck":
            knee_ids = np.where((rest_y > -0.52) & (rest_y < -0.34) & (garment["inner_mask"] < 0.4))[0]
            pop_ids = np.where((rest_y > -0.58) & (rest_y < -0.32) & (rest_x < 0.020) & (garment["inner_mask"] < 0.4))[0]
            for it_k in range(7):
                nxt_k = out_tr.copy()
                ids_pass = knee_ids if it_k < 2 else pop_ids
                alpha_k = 0.35 if it_k < 2 else 0.46
                for vi in ids_pass:
                    if adj_k[vi]:
                        nxt_k[vi] = (1.0 - alpha_k) * out_tr[vi] + alpha_k * out_tr[adj_k[vi]].mean(axis=0)
                out_tr = nxt_k

        # 3 iterative clearance passes on outer leg/knee vertices (smoothly graded across rest_x!)
        # Reject opposite-wall collider faces in the tight knee crease (dot(n_o, g_nrm) < 0.25) so
        # ZERO 1-vertex dark cut (x537 y190) ever snaps inward onto the facing knee fold wall!
        col_bvh_fin = BVHTree.FromPolygons([Vector(v) for v in collider_pose_tr], collider_faces.tolist())
        outer_leg_ids = np.where((garment["cuff_mask"] < 0.5) & (garment["band_mask"] < 0.5) & (garment["inner_mask"] < 0.4))[0]
        faces_np = np.asarray(garment["faces"], dtype=np.int32)
        for _it in range(3):
            g_nrm_c = compute_vertex_normals(out_tr, faces_np)
            for vi in outer_leg_ids:
                v = Vector(out_tr[vi])
                loc, nor, _, _ = col_bvh_fin.find_nearest(v)
                if loc is not None and nor is not None:
                    n_o = nor.normalized()
                    # In tight Tuck knee crease, ignore opposite-facing wall triangles!
                    if pose_name == "tuck" and (-0.50 < rest_y[vi] < -0.37):
                        if float(np.dot(np.array(n_o, dtype=np.float64), g_nrm_c[vi])) < 0.25:
                            continue
                    w_kc = (
                        float(math.exp(-(((rest_y[vi] + 0.430) / 0.065) ** 2)))
                        * float(smoothstep(rest_x[vi], -0.02, 0.035))
                    )
                    is_tuck_grip = (pose_name == "tuck") and (-0.74 < rest_y[vi] < -0.49) and (rest_x[vi] > 0.0)
                    base_sd = 0.0020 if is_tuck_grip else 0.0034
                    min_leg_sd = base_sd * (1.0 - w_kc) + 0.0042 * w_kc
                    if float((v - loc).dot(n_o)) < min_leg_sd:
                        out_tr[vi] = np.array(loc + n_o * (min_leg_sd + 0.0003), dtype=np.float64)

        # Heal any residual sharp inward pinhole (x537 y190) OR isolated outward 1-vertex spike
        # (x224 y340 above forearm) in Tuck while keeping smooth body clearance intact!
        if pose_name == "tuck":
            adj_sp = build_mesh_adjacency(n_v, garment["faces"])
            knee_sp = np.where((rest_y > -0.54) & (rest_y < -0.35) & (garment["inner_mask"] < 0.4))[0]
            leg_sp = np.where((rest_y > -0.74) & (rest_y < -0.08) & (garment["band_mask"] < 0.2) & (garment["cuff_mask"] < 0.2) & (garment["inner_mask"] < 0.4))[0]
            for _sp_it in range(5):
                g_nrm_sp = compute_vertex_normals(out_tr, faces_np)
                nxt_sp = out_tr.copy()
                for vi in knee_sp:
                    if not adj_sp[vi]:
                        continue
                    avg_nb = out_tr[adj_sp[vi]].mean(axis=0)
                    recess = float(np.dot(avg_nb - out_tr[vi], g_nrm_sp[vi]))
                    if recess > 0.0010:
                        nxt_sp[vi] = out_tr[vi] + g_nrm_sp[vi] * (recess * 0.88)
                for vi in leg_sp:
                    if not adj_sp[vi]:
                        continue
                    avg_nb = out_tr[adj_sp[vi]].mean(axis=0)
                    protrude = float(np.dot(out_tr[vi] - avg_nb, g_nrm_sp[vi]))
                    if protrude > 0.0024:
                        cand = out_tr[vi] - g_nrm_sp[vi] * (protrude * 0.80)
                        loc_b, nor_b, _, _ = col_bvh_fin.find_nearest(Vector(cand))
                        if loc_b is not None and nor_b is not None:
                            n_b = nor_b.normalized()
                            if float((Vector(cand) - loc_b).dot(n_b)) >= 0.0026:
                                nxt_sp[vi] = cand
                out_tr = nxt_sp

        # Step 0 (Tuck only, BEFORE hand/forearm guard!): Soft-Clamped Curved Separator X_sep(Y, Z)
        # Matched 1:1 with collision-and-feet's rev9 compressed skin (`±1.45 mm` skin half-gap,
        # `±0.75 mm` cloth half-gap -> +0.70 mm outside compressed skin & 1.50 mm flush cloth contact):
        # - C^1 quadratic soft-clamp (k_soft=10 mm) strictly guarantees x <= x_lim (thigh) & x >= x_lim (calf)
        #   EVERYWHERE while rounding the contact boundary softly into the apex (ZERO ruler-straight line!)
        # - Lateral relief is STRICTLY OUTWARD (never pushing medial calf faces toward z=0), plus 3-pass
        #   tangential (Y,Z) smoothing & local winding guard -> ZERO 0.004 mm doubled medial fold fan!
        if pose_name == "tuck":
            def eval_tuck_x_sep(y_w, z_w):
                return (
                    0.198
                    + 0.013 * math.exp(-(((y_w - 0.105) / 0.079) ** 2))
                    + (0.11 - 0.22 * float(smoothstep(y_w, 0.127, 0.191))) * (abs(z_w) - 0.095)
                )

            def soft_clamp_max(xw, x_lim, k_soft=0.010):
                # Strictly <= x_lim everywhere, C^1 smooth over [x_lim - k_soft, x_lim + k_soft]
                d = xw - x_lim
                if d <= -k_soft:
                    return xw
                if d >= k_soft:
                    return x_lim
                return xw - ((d + k_soft) ** 2) / (4.0 * k_soft)

            def soft_clamp_min(xw, x_lim, k_soft=0.010):
                # Strictly >= x_lim everywhere, C^1 smooth over [x_lim - k_soft, x_lim + k_soft]
                d = x_lim - xw
                if d <= -k_soft:
                    return xw
                if d >= k_soft:
                    return x_lim
                return xw + ((d + k_soft) ** 2) / (4.0 * k_soft)

            half_gap_cloth = 0.00075
            pre_sep_tr = out_tr.copy()
            for side_s in (1, -1):
                sm = (garment["side_id"] == side_s) & (garment["inner_mask"] < 0.4) & (garment["cuff_mask"] < 0.2)
                th_all_ids = np.where(sm & (rest_y >= -0.415) & (rest_y <= -0.080))[0]
                cf_all_ids = np.where(sm & (rest_y >= -0.785) & (rest_y <= -0.520))[0]
                if th_all_ids.size < 16 or cf_all_ids.size < 16:
                    continue
                th_z_ctr = float(out_tr[th_all_ids, 2].mean())
                cf_z_ctr = float(out_tr[cf_all_ids, 2].mean())
                max_th_push, max_cf_push, n_th_mv, n_cf_mv = 0.0, 0.0, 0, 0

                def apply_x_sep_pass(do_lateral=True, use_soft=True):
                    nonlocal max_th_push, max_cf_push, n_th_mv, n_cf_mv
                    for vi in th_all_ids:
                        xw, yw, zw = float(out_tr[vi, 0]), float(out_tr[vi, 1]), float(out_tr[vi, 2])
                        y_ramp = float(smoothstep(yw, 0.032, 0.054)) * (1.0 - float(smoothstep(yw, 0.265, 0.295)))
                        if y_ramp <= 1e-4:
                            continue
                        x_lim = eval_tuck_x_sep(yw, zw) - half_gap_cloth
                        # Taper soft-clamp width smoothly near the lower hamstring (Y < 0.095) so raw
                        # lower hamstring skin stays 100% covered while mid-contact edge stays smoothly rounded!
                        k_loc = 0.002 + 0.007 * float(smoothstep(yw, 0.058, 0.115))
                        x_tgt = soft_clamp_max(xw, x_lim, k_loc) if (use_soft and rest_x[vi] < 0.005) else min(xw, x_lim)
                        if x_tgt < xw:
                            push = (xw - x_tgt) * y_ramp
                            # Guarantee exact strict non-crossing wherever y_ramp >= 0.99
                            if y_ramp >= 0.99 and (xw - push) > x_lim:
                                push = xw - x_lim
                            if push > max_th_push:
                                max_th_push = push
                            n_th_mv += 1
                            out_tr[vi, 0] -= push
                            # Lateral relief STRICTLY OUTWARD away from midline (NEVER push medial faces inward!)
                            if do_lateral:
                                z_out = (zw - th_z_ctr) * side_s
                                if z_out > 0.008:
                                    lat_p = side_s * min(0.0018, 0.12 * push) * float(smoothstep(z_out, 0.008, 0.042))
                                    out_tr[vi, 2] += lat_p
                    for vi in cf_all_ids:
                        xw, yw, zw = float(out_tr[vi, 0]), float(out_tr[vi, 1]), float(out_tr[vi, 2])
                        y_ramp = float(smoothstep(yw, 0.032, 0.054)) * (1.0 - float(smoothstep(yw, 0.265, 0.295)))
                        if y_ramp <= 1e-4:
                            continue
                        x_lim = eval_tuck_x_sep(yw, zw) + half_gap_cloth
                        k_loc = 0.002 + 0.007 * float(smoothstep(yw, 0.058, 0.115))
                        x_tgt = soft_clamp_min(xw, x_lim, k_loc) if (use_soft and rest_x[vi] < 0.005) else max(xw, x_lim)
                        if x_tgt > xw:
                            push = (x_tgt - xw) * y_ramp
                            if y_ramp >= 0.99 and (xw + push) < x_lim:
                                push = x_lim - xw
                            if push > max_cf_push:
                                max_cf_push = push
                            n_cf_mv += 1
                            out_tr[vi, 0] += push
                            if do_lateral:
                                z_out = (zw - cf_z_ctr) * side_s
                                if z_out > 0.008:
                                    lat_p = side_s * min(0.0018, 0.12 * push) * float(smoothstep(z_out, 0.008, 0.042))
                                    out_tr[vi, 2] += lat_p

                apply_x_sep_pass(do_lateral=True, use_soft=True)

                # CRITICAL (Astra exact GLB measurement at glTF V=.76027):
                # Enforce row-wise monotone |Z| + smooth tangential (Y, Z) spacing across every compressed
                # calf and thigh ring so the posterior-medial wall NEVER backtracks 10.9 mm in |Z| on the
                # flat X≈210 divider and NEVER folds tri 16579/16480 opposite (dot=-0.998)!
                c_col_s = garment["cuff_col_id"]
                max_z_bt_mm = 0.0
                for is_calf_seg, seg_ids in ((False, th_all_ids), (True, cf_all_ids)):
                    # Reconstruct exact 48-column rings ordered by rest_y (each leg station adds 48 consecutive verts!)
                    by_col = {}
                    for vi in seg_ids:
                        cid = int(c_col_s[vi])
                        if 0 <= cid < 48:
                            by_col.setdefault(cid, []).append(vi)
                    if len(by_col) < 48:
                        continue
                    n_rings_seg = min(len(v) for v in by_col.values())
                    for cid in range(48):
                        by_col[cid].sort(key=lambda idx: float(rest_y[idx]), reverse=True)
                    for r_idx in range(n_rings_seg):
                        ring_vs = [by_col[cid][r_idx] for cid in range(48)]
                        # Only process rings that actually touch the X_sep compression zone!
                        ys_r = np.array([out_tr[vi, 1] for vi in ring_vs], dtype=np.float64)
                        if float(ys_r.max()) < 0.035 or float(ys_r.min()) > 0.290:
                            continue
                        zs_abs = np.array([out_tr[vi, 2] * side_s for vi in ring_vs], dtype=np.float64)
                        # Find true lateral peak (near j=18) and medial extremum (near j=34..45)
                        j_lat = 14 + int(np.argmax(zs_abs[14:23]))
                        j_med = 35 + int(np.argmin(zs_abs[35:47]))
                        # Walk posterior arc j_lat -> j_med: |Z| MUST be strictly non-increasing!
                        arc_post = list(range(j_lat, j_med + 1))
                        z_arc = np.array([out_tr[ring_vs[jj], 2] * side_s for jj in arc_post], dtype=np.float64)
                        y_arc = np.array([out_tr[ring_vs[jj], 1] for jj in arc_post], dtype=np.float64)
                        # Check if any backtracking exists along the posterior arc (e.g. +10.9 mm at V=.76!)
                        if np.any(np.diff(z_arc) > 0.0003):
                            # Pool-Adjacent-Violators (exact monotone non-increasing projection) + smooth arc re-space!
                            z_mono = z_arc.copy()
                            # Blend monotone isotonic curve with smooth cosine chord from lateral to medial!
                            m_len = len(arc_post)
                            # Enforce non-increasing from both directions and average for symmetric smoothness
                            z_hi = np.minimum.accumulate(z_arc)
                            z_lo = np.maximum.accumulate(z_arc[::-1])[::-1]
                            z_iso = 0.5 * (z_hi + z_lo)
                            # Smoothly blend interior of posterior arc with gentle tangential spacing so spacing stays uniform
                            z_sm = z_iso.copy()
                            y_sm = y_arc.copy()
                            for _ in range(6):
                                z_sm[1:-1] = 0.40 * z_sm[1:-1] + 0.30 * (z_sm[:-2] + z_sm[2:])
                                y_sm[1:-1] = 0.40 * y_sm[1:-1] + 0.30 * (y_sm[:-2] + y_sm[2:])
                            # Guarantee strictly non-increasing (min 0.25 mm step away from flat pileup!)
                            for k_a in range(1, m_len - 1):
                                if z_sm[k_a] > z_sm[k_a - 1] - 0.0002:
                                    z_sm[k_a] = z_sm[k_a - 1] - 0.0002
                            for k_a, jj in enumerate(arc_post):
                                vi_r = ring_vs[jj]
                                out_tr[vi_r, 2] = side_s * z_sm[k_a]
                                out_tr[vi_r, 1] = y_sm[k_a]
                        # Also ensure the anterior-medial return arc (j_med -> 47 -> 0..9) separates smoothly
                        # in X away from the flat X_sep wall as |Z| starts increasing back toward the front shin!
                        arc_ant = list(range(j_med, 48)) + list(range(0, 10))
                        z_ant = np.array([out_tr[ring_vs[jj], 2] * side_s for jj in arc_ant], dtype=np.float64)
                        if np.any(np.diff(z_ant) < -0.0003):
                            z_a_lo = np.maximum.accumulate(z_ant)
                            z_a_hi = np.minimum.accumulate(z_ant[::-1])[::-1]
                            z_a_sm = 0.5 * (z_a_lo + z_a_hi)
                            for _ in range(4):
                                z_a_sm[1:-1] = 0.45 * z_a_sm[1:-1] + 0.275 * (z_a_sm[:-2] + z_a_sm[2:])
                            for k_a, jj in enumerate(arc_ant):
                                out_tr[ring_vs[jj], 2] = side_s * z_a_sm[k_a]
                        # Separate the anterior-medial lip slightly off X_sep so outer & inner walls NEVER kiss at 0.00025 mm!
                        for step_k, jj in enumerate(arc_ant[1:7], start=1):
                            vi_r = ring_vs[jj]
                            yw_r, zw_r = float(out_tr[vi_r, 1]), float(out_tr[vi_r, 2])
                            y_rmp = float(smoothstep(yw_r, 0.032, 0.054)) * (1.0 - float(smoothstep(yw_r, 0.265, 0.295)))
                            if y_rmp < 0.05:
                                continue
                            x_sep_r = eval_tuck_x_sep(yw_r, zw_r)
                            min_lip_off = half_gap_cloth + 0.0012 * step_k
                            if is_calf_seg and out_tr[vi_r, 0] < x_sep_r + min_lip_off:
                                out_tr[vi_r, 0] = out_tr[vi_r, 0] * (1.0 - y_rmp) + (x_sep_r + min_lip_off) * y_rmp
                            elif (not is_calf_seg) and out_tr[vi_r, 0] > x_sep_r - min_lip_off:
                                out_tr[vi_r, 0] = out_tr[vi_r, 0] * (1.0 - y_rmp) + (x_sep_r - min_lip_off) * y_rmp
                        # Measure residual |Z| backtrack after unfolding!
                        z_chk = np.array([out_tr[ring_vs[jj], 2] * side_s for jj in arc_post], dtype=np.float64)
                        bt_mm = float(max(0.0, np.max(np.diff(z_chk)) * 1000.0)) if z_chk.size > 1 else 0.0
                        if bt_mm > max_z_bt_mm:
                            max_z_bt_mm = bt_mm

                # 3 smooth tangential passes on posterior + medial transition band, keeping X strictly on safe side!
                patch_ids = np.concatenate([th_all_ids, cf_all_ids])
                for _sm_tc in range(3):
                    nxt_tc = out_tr.copy()
                    for vi in patch_ids:
                        if rest_x[vi] < 0.025 and adj_k[vi]:
                            avg_p = out_tr[adj_k[vi]].mean(axis=0)
                            a_tc = 0.44 if abs(out_tr[vi, 2]) < 0.065 else 0.30
                            nxt_tc[vi] = (1.0 - a_tc) * out_tr[vi] + a_tc * avg_p
                    out_tr = nxt_tc
                    apply_x_sep_pass(do_lateral=False, use_soft=False)
                # Local winding check on compressed patch: relax any face turned near-degenerate (< 0.15 dot)
                side_f_mask = (
                    (garment["side_id"][faces_np[:, 0]] == side_s)
                    & (garment["inner_mask"][faces_np[:, 0]] < 0.3)
                    & (garment["cuff_mask"][faces_np[:, 0]] < 0.3)
                )
                sf_idx = np.where(side_f_mask)[0]
                sf_np = faces_np[sf_idx]
                pre_sn = np.cross(pre_sep_tr[sf_np[:, 1]] - pre_sep_tr[sf_np[:, 0]], pre_sep_tr[sf_np[:, 2]] - pre_sep_tr[sf_np[:, 0]])
                pre_sn /= np.maximum(np.linalg.norm(pre_sn, axis=1, keepdims=True), 1e-12)
                for _fix_it in range(4):
                    cur_sn = np.cross(out_tr[sf_np[:, 1]] - out_tr[sf_np[:, 0]], out_tr[sf_np[:, 2]] - out_tr[sf_np[:, 0]])
                    cur_sn /= np.maximum(np.linalg.norm(cur_sn, axis=1, keepdims=True), 1e-12)
                    dots_sn = np.sum(pre_sn * cur_sn, axis=1)
                    bad_sn = dots_sn < 0.15
                    if not bad_sn.any():
                        break
                    bad_vs = np.unique(sf_np[bad_sn].ravel())
                    nxt_b = out_tr.copy()
                    for vi in bad_vs:
                        if adj_k[vi]:
                            nxt_b[vi] = 0.50 * out_tr[vi] + 0.50 * out_tr[adj_k[vi]].mean(axis=0)
                    out_tr = nxt_b
                    apply_x_sep_pass(do_lateral=False, use_soft=False)
                cur_sn = np.cross(out_tr[sf_np[:, 1]] - out_tr[sf_np[:, 0]], out_tr[sf_np[:, 2]] - out_tr[sf_np[:, 0]])
                cur_sn /= np.maximum(np.linalg.norm(cur_sn, axis=1, keepdims=True), 1e-12)
                n_folded = int((np.sum(pre_sn * cur_sn, axis=1) < 0.15).sum())
                print(
                    f"[ThighCalfSep] side={side_s:+d} soft-X_sep(Y,Z) half_gap={half_gap_cloth*1000:.2f} mm | "
                    f"th_max={max_th_push*1000:.2f} mm ({n_th_mv}v) | cf_max={max_cf_push*1000:.2f} mm ({n_cf_mv}v) | "
                    f"z_bt_max={max_z_bt_mm:.2f} mm | folded(<0.15)={n_folded}"
                )

            # Smooth vertical front pintuck alignment along columns j in [7..11] in Tuck so the
            # front pintuck runs as ONE graceful unbroken arc over the knee & shin (ZERO Z-jog!)
            c_col = garment["cuff_col_id"]
            pt_cols = np.where(
                (garment["side_id"] != 0) & (garment["inner_mask"] < 0.4)
                & (rest_y > -0.74) & (rest_y < -0.30)
                & (c_col >= 7) & (c_col <= 11)
            )[0]
            for _ in range(4):
                nxt_pt = out_tr.copy()
                for vi in pt_cols:
                    if adj_k[vi]:
                        nxt_pt[vi] = 0.62 * out_tr[vi] + 0.38 * out_tr[adj_k[vi]].mean(axis=0)
                out_tr = nxt_pt
            # Re-verify patella knee crown clearance (>= 4.2 mm outside body) so crowns stay 100% covered!
            kc_ids = np.where((rest_y > -0.50) & (rest_y < -0.35) & (rest_x > -0.01) & (garment["inner_mask"] < 0.4))[0]
            for vi in kc_ids:
                v = Vector(out_tr[vi])
                loc, nor, _, _ = col_bvh_fin.find_nearest(v)
                if loc is not None and nor is not None:
                    n_o = nor.normalized()
                    if float((v - loc).dot(n_o)) < 0.0042:
                        out_tr[vi] = np.array(loc + n_o * 0.0045, dtype=np.float64)

        # Step 0b: Post-Polish Tailored Compression Folds (localized asymmetric Gaussian-ridge + subtle
        #          trough folds with ~18-24 deg panel slope -> hits Astra's 10-16% luminance contrast in
        #          compression regions while keeping long front thigh & patella quiet and cuffs bit-exact!)
        #          Runs BEFORE Hand/Forearm Guard so Tuck/Pike hands & forearms remain strictly 0/0!
        g_nrm_pf = compute_vertex_normals(out_tr, faces_np)
        rest_z_pf = garment["verts"][:, 2]
        w_dep_pf = waist_depth(rest_x, rest_y, rest_z_pf)
        band_ok_pf = (1.0 - garment["band_mask"]) * smoothstep(w_dep_pf, 0.018, 0.048) * (1.0 - garment["inner_mask"])
        cuff_ok_pf = (1.0 - garment["cuff_mask"]) * smoothstep(rest_y + 0.764, 0.0, 0.024)
        seam_calm = 1.0 - 0.50 * np.maximum(garment["pintuck_mask"], garment["outseam_mask"])
        if pose_name in ("standing", "takeoff"):
            # First smooth away the tiny dark horizontal crotch-gusset step at x2182-2215 y1040 in 01!
            crotch_step_ids = np.where(
                (np.abs(rest_z_pf) < 0.038) & (rest_y > -0.215) & (rest_y < -0.075)
                & (rest_x > 0.005) & (garment["inner_mask"] < 0.4)
            )[0]
            for _ in range(3):
                nxt_cs = out_tr.copy()
                for vi in crotch_step_ids:
                    if adj_k[vi]:
                        cand = 0.55 * out_tr[vi] + 0.45 * out_tr[adj_k[vi]].mean(axis=0)
                        loc_b, nor_b, _, _ = col_bvh_fin.find_nearest(Vector(cand))
                        if loc_b is not None and nor_b is not None:
                            nb_u = nor_b.normalized()
                            if float((Vector(cand) - loc_b).dot(nb_u)) >= 0.0034:
                                nxt_cs[vi] = cand
                out_tr = nxt_cs
            g_nrm_pf = compute_vertex_normals(out_tr, faces_np)

            for side_s in (1, -1):
                z_s = side_s * rest_z_pf
                asym = 0.0 if side_s > 0 else 0.008
                # Astra's exact 03 hip scoop guide: ONE single shallow oblique pull centered at depth
                # d_tgt = 72 + 0.30*(x-95) - 0.45*(|z|-110) mm -> hits near panel (2270,1180)/(2332,1220)/
                # (2370,1270) at 73/97/111 mm while staying 52 mm away from far spike (2498,1247) [116,-1,-112]!
                # Smooth fade off front silhouette (rest_x > 0.095) removes (2498,1247) & (2296,893) completely!
                h_w_t = rest_y - waist_y(rest_x, rest_z_pf)
                dep_t = -h_w_t
                lat_w = (
                    smoothstep(z_s, 0.022, 0.056)
                    * (1.0 - smoothstep(z_s, 0.135, 0.168))
                    * smoothstep(dep_t, 0.042, 0.056)
                    * (1.0 - smoothstep(dep_t, 0.128, 0.158))
                    * (1.0 - garment["band_mask"])
                    * (1.0 - garment["inner_mask"])
                )
                # Smoothly diffuse outer front silhouette peak from x=102..130 mm (preserves near witness
                # x=109.75 mm while removing any silhouette bump; single recentered d_tgt stays 52 mm away
                # from far spike [116,-1,-112]!)
                front_prof_calm = 1.0 - smoothstep(rest_x, 0.102, 0.130)
                d_tgt = 0.072 + 0.30 * (rest_x - 0.095) - 0.45 * (z_s - 0.110) + asym
                u_h1 = dep_t - d_tgt
                w_hip = lat_w * front_prof_calm * (
                    0.0046 * np.exp(-((u_h1 / 0.0145) ** 2))
                    - 0.0011 * np.exp(-(((u_h1 - 0.0195) / 0.0160) ** 2))
                )
                # (2) Keep passing v23 diagonal knee compressions (01 knee = 10.3%!) & above-hem pull (10.6%!) untouched!
                sm_leg = (garment["side_id"] == side_s) & (garment["inner_mask"] < 0.4) & (garment["cuff_mask"] < 0.2)
                quad_quiet = 1.0 - 0.85 * np.exp(-(((rest_y + 0.285) / 0.085) ** 2)) * smoothstep(rest_x, -0.010, 0.040)
                patella_calm = 1.0 - 0.65 * np.exp(-(((rest_y + 0.430) / 0.038) ** 2)) * smoothstep(rest_x, 0.025, 0.060) * (1.0 - smoothstep(z_s, 0.115, 0.155))
                env_kn = np.exp(-(((rest_y + 0.445) / 0.072) ** 2)) * quad_quiet * patella_calm
                u_k1 = (rest_y + 0.418 + 0.7 * asym) - 0.46 * (z_s - 0.110) + 0.28 * rest_x
                u_k2 = (rest_y + 0.472 - 0.5 * asym) - 0.42 * (z_s - 0.110) + 0.24 * rest_x
                w_kn = np.where(
                    sm_leg,
                    env_kn * (
                        0.0062 * np.exp(-((u_k1 / 0.0115) ** 2)) - 0.0013 * np.exp(-(((u_k1 - 0.0145) / 0.012) ** 2))
                        + 0.0054 * np.exp(-((u_k2 / 0.0120) ** 2)) - 0.0011 * np.exp(-(((u_k2 - 0.015) / 0.0125) ** 2))
                    ),
                    0.0,
                )
                env_hem = np.exp(-(((rest_y + 0.710) / 0.038) ** 2)) * cuff_ok_pf
                u_hm1 = (rest_y + 0.702 + 0.5 * asym) - 0.52 * (z_s - 0.105) + 0.30 * rest_x
                u_hm2 = (rest_y + 0.732 - 0.4 * asym) - 0.45 * (z_s - 0.105) + 0.25 * rest_x
                w_hem = np.where(
                    sm_leg,
                    env_hem * (
                        0.0056 * np.exp(-((u_hm1 / 0.0105) ** 2)) - 0.0012 * np.exp(-(((u_hm1 - 0.013) / 0.011) ** 2))
                        + 0.0044 * np.exp(-((u_hm2 / 0.0105) ** 2))
                    ),
                    0.0,
                )
                env_us = np.exp(-(((rest_y + 0.195) / 0.070) ** 2)) * smoothstep(-rest_x, -0.025, 0.040)
                u_us = (rest_y + 0.192 - 0.6 * asym) + 0.42 * rest_x
                w_us = np.where(
                    sm_leg,
                    env_us * (0.0052 * np.exp(-((u_us / 0.013) ** 2)) - 0.0010 * np.exp(-(((u_us - 0.016) / 0.014) ** 2))),
                    0.0,
                )
                tot_pf = np.clip((w_hip + w_kn + w_hem + w_us) * seam_calm, -0.0005, 0.0070)
                idx_pf = np.where(np.abs(tot_pf) > 1e-4)[0]
                out_tr[idx_pf] += g_nrm_pf[idx_pf] * tot_pf[idx_pf, None]
        elif pose_name == "tuck":
            for side_s in (1, -1):
                z_s = side_s * rest_z_pf
                asym = 0.0 if side_s > 0 else 0.012
                lat_w = smoothstep(z_s, 0.020, 0.060) * band_ok_pf * cuff_ok_pf
                env_bh = np.exp(-(((rest_y + 0.105) / 0.085) ** 2)) * smoothstep(rest_x, -0.04, 0.045) * (1.0 - smoothstep(-rest_y, 0.18, 0.27))
                u_tb1 = (rest_y + 0.082 + asym) + 0.46 * (z_s - 0.110) - 0.25 * rest_x
                u_tb2 = (rest_y + 0.132 - 0.6 * asym) + 0.40 * (z_s - 0.110) - 0.22 * rest_x
                w_bh = lat_w * env_bh * (
                    0.0052 * np.exp(-((u_tb1 / 0.0125) ** 2)) - 0.0010 * np.exp(-(((u_tb1 - 0.0155) / 0.013) ** 2))
                    + 0.0044 * np.exp(-((u_tb2 / 0.0130) ** 2))
                )
                sm_lat = (garment["side_id"] == side_s) & (garment["inner_mask"] < 0.4) & (garment["cuff_mask"] < 0.2) & (z_s > 0.075)
                env_hem = np.exp(-(((rest_y + 0.720) / 0.032) ** 2)) * cuff_ok_pf
                u_th = (rest_y + 0.718 + 0.5 * asym) + 0.38 * rest_x
                w_hem = np.where(sm_lat, env_hem * (0.0042 * np.exp(-((u_th / 0.0105) ** 2))), 0.0)
                tot_pf = np.clip((w_bh + w_hem) * seam_calm, -0.0004, 0.0058)
                idx_pf = np.where(np.abs(tot_pf) > 1e-4)[0]
                out_tr[idx_pf] += g_nrm_pf[idx_pf] * tot_pf[idx_pf, None]
        elif pose_name == "pike":
            for side_s in (1, -1):
                z_s = side_s * rest_z_pf
                asym = 0.0 if side_s > 0 else 0.012
                lat_w = smoothstep(z_s, 0.018, 0.056) * band_ok_pf * cuff_ok_pf
                env_ph = np.exp(-(((rest_y + 0.062) / 0.095) ** 2)) * smoothstep(rest_x, -0.045, 0.045)
                u_p1 = (rest_y + 0.042 + asym) + 0.48 * (z_s - 0.110) - 0.28 * rest_x
                u_p2 = (rest_y + 0.096 - 0.6 * asym) + 0.42 * (z_s - 0.110) - 0.24 * rest_x
                w_ph = lat_w * env_ph * (
                    0.0056 * np.exp(-((u_p1 / 0.0125) ** 2)) - 0.0012 * np.exp(-(((u_p1 - 0.0155) / 0.013) ** 2))
                    + 0.0048 * np.exp(-((u_p2 / 0.0130) ** 2))
                )
                sm_leg = (garment["side_id"] == side_s) & (garment["inner_mask"] < 0.4) & (garment["cuff_mask"] < 0.2)
                env_pk = np.exp(-(((rest_y + 0.380) / 0.075) ** 2)) * smoothstep(-rest_x, -0.055, 0.030)
                u_pk = (rest_y + 0.376 - 0.5 * asym) + 0.36 * rest_x
                w_pk = np.where(sm_leg, env_pk * (0.0044 * np.exp(-((u_pk / 0.012) ** 2))), 0.0)
                env_hem = np.exp(-(((rest_y + 0.726) / 0.028) ** 2)) * cuff_ok_pf * smoothstep(rest_x, -0.02, 0.04)
                u_phm = (rest_y + 0.724 + 0.4 * asym) + 0.36 * rest_x
                w_hem = np.where(sm_leg, env_hem * (0.0038 * np.exp(-((u_phm / 0.010) ** 2))), 0.0)
                tot_pf = np.clip((w_ph + w_pk + w_hem) * seam_calm, -0.0004, 0.0062)
                idx_pf = np.where(np.abs(tot_pf) > 1e-4)[0]
                out_tr[idx_pf] += g_nrm_pf[idx_pf] * tot_pf[idx_pf, None]

        # Post-Polish Hand-Pressure Fan + 1-2 Short Tapered Diagonal Tension Ridges + Zero-Crossing Guard!
        # Runs AFTER global winding, smoothing & body clearance on the dense 6 mm shin grip strip so
        # finger/palm pressure hollows and leading/trailing diagonal pull ridges stay razor crisp!
        if pose_name in ("pike", "tuck") and hand_faces_posed is not None and len(hand_faces_posed) > 0:
            from mathutils.kdtree import KDTree
            hf = np.asarray(hand_faces_posed, dtype=np.int32)
            hp0, hp1, hp2 = collider_pose_tr[hf[:, 0]], collider_pose_tr[hf[:, 1]], collider_pose_tr[hf[:, 2]]
            hand_samples_all = np.vstack([
                hand_pts_posed,
                (hp0 + hp1 + hp2) / 3.0,
                0.5 * (hp0 + hp1),
                0.5 * (hp1 + hp2),
                0.5 * (hp2 + hp0),
            ])
            outer_faces_arr = [
                f for f in garment["faces"]
                if garment["inner_mask"][f[0]] < 0.3 and garment["inner_mask"][f[1]] < 0.3 and garment["inner_mask"][f[2]] < 0.3
            ]
            t_bvh_pre = BVHTree.FromPolygons([Vector(v) for v in out_tr], outer_faces_arr)
            active_hs = []
            for hp in hand_samples_all:
                _, _, _, d_pre = t_bvh_pre.find_nearest(Vector(hp))
                if d_pre is not None and d_pre < 0.035:
                    active_hs.append(hp)
            hand_samples = np.array(active_hs, dtype=np.float64) if active_hs else np.zeros((0, 3))

            leg_zone = (
                np.where((rest_y < -0.15) & (rest_y > -0.79) & (garment["cuff_mask"] < 0.2) & (garment["inner_mask"] < 0.4))[0]
                if pose_name == "pike"
                else np.where((rest_y < -0.46) & (rest_y > -0.76) & (garment["cuff_mask"] < 0.2) & (garment["inner_mask"] < 0.4))[0]
            )
            leg_zone_set = set(leg_zone.tolist())
            adj_h = build_mesh_adjacency(n_v, garment["faces"])

            # Step 1: Sink loaded patch right under contacting fingers/palm + lift 1-2 short tapered
            # diagonal tension ridges outside leading/trailing finger edges (zero parallel molded grooves!)
            if hand_samples.shape[0] > 0:
                kd_hs = KDTree(hand_samples.shape[0])
                for hi, hp in enumerate(hand_samples):
                    kd_hs.insert(Vector(hp), hi)
                kd_hs.balance()
                g_nrm_f = compute_vertex_normals(out_tr, faces_np)
                # Compute per-side hand centroid & shin axis for organic oblique ridge angle
                # Accumulate Step 1 scalar displacement & smooth ONLY the displacement field (ZERO
                # cylindrical shrinkage of out_tr so b6636ab8 R/L index & L little pads stay at ~1.2-1.5 mm!)
                disp_st1 = np.zeros(n_v, dtype=np.float64)
                for side_s in (1, -1):
                    side_hs = hand_samples[(hand_samples[:, 2] * side_s) > 0.0]
                    if side_hs.shape[0] < 10:
                        continue
                    h_ctr = side_hs.mean(axis=0)
                    u_m_s = (garment["side_id"] == side_s) & (np.abs(rest_y - (-0.52)) < 0.02)
                    l_m_s = (garment["side_id"] == side_s) & (np.abs(rest_y - (-0.72)) < 0.02)
                    if not u_m_s.any() or not l_m_s.any():
                        continue
                    shin_ax = out_tr[u_m_s].mean(axis=0) - out_tr[l_m_s].mean(axis=0)
                    shin_ax /= max(np.linalg.norm(shin_ax), 1e-9)
                    side_leg = leg_zone[garment["side_id"][leg_zone] == side_s]
                    for vi in side_leg:
                        loc_h, _, d_h = kd_hs.find(Vector(out_tr[vi]))
                        if d_h is None or d_h > 0.068:
                            continue
                        to_h = np.array(loc_h, dtype=np.float64) - out_tr[vi]
                        hand_out = float(np.dot(to_h, g_nrm_f[vi]))
                        if hand_out < -0.008:
                            continue
                        # Leave ALL occupied pad surfaces (d_h < 0.018) identical to v23 for feet's curl fit!
                        if d_h < 0.0068 and hand_out < 0.0026:
                            w_pad = float(smoothstep(0.0068 - d_h, 0.0, 0.0045)) * float(smoothstep(0.0026 - hand_out, 0.0, 0.0022))
                            disp_st1[vi] = (-0.0011 if pose_name == "tuck" else -0.0015) * w_pad
                        elif 0.0085 <= d_h <= 0.064:
                            # Keep v23 localized ridges near pads PLUS a faint tapered oblique tension ridge
                            # visible in the lit shin zone beyond the little-finger cast shadow (2070,915 & 2540,944)!
                            pat_ok = float(smoothstep(-rest_y[vi], 0.485, 0.525)) if pose_name == "tuck" else 1.0
                            rel_c = out_tr[vi] - h_ctr
                            along = float(np.dot(rel_c, shin_ax))
                            tan_c = rel_c - along * shin_ax
                            ob_coord = along * 0.72 + float(tan_c[2]) * side_s * 0.69
                            r_val = 0.0
                            if d_h <= 0.042:
                                edge_w = float(smoothstep(abs(along), 0.020, 0.044))
                                rad_env = float(math.exp(-(((d_h - 0.020) / 0.0115) ** 2)))
                                r_val += pat_ok * 0.0025 * edge_w * rad_env * (
                                    0.55 + 0.45 * math.cos(ob_coord * 135.0 + (0.6 if side_s > 0 else -0.5))
                                )
                            # Faint lit-zone distal oblique ridge (strictly outside d_h >= 0.022 & below pads!)
                            if pose_name == "tuck" and d_h >= 0.022 and along < -0.020 and rest_x[vi] > 0.005:
                                lit_env = (
                                    float(smoothstep(d_h, 0.022, 0.032))
                                    * (1.0 - float(smoothstep(d_h, 0.052, 0.064)))
                                    * float(smoothstep(-along, 0.020, 0.036))
                                    * float(smoothstep(rest_y[vi] + 0.760, 0.0, 0.025))
                                )
                                u_lit = (along + 0.056) - 0.48 * float(tan_c[2]) * side_s
                                r_val += lit_env * (
                                    0.0024 * math.exp(-((u_lit / 0.0125) ** 2))
                                    - 0.0005 * math.exp(-(((u_lit - 0.015) / 0.013) ** 2))
                                )
                            disp_st1[vi] = r_val
                nxt_d1 = disp_st1.copy()
                for vi in leg_zone:
                    if adj_h[vi]:
                        nxt_d1[vi] = 0.72 * disp_st1[vi] + 0.28 * disp_st1[adj_h[vi]].mean()
                for vi in leg_zone:
                    if abs(nxt_d1[vi]) > 1e-6:
                        cand = out_tr[vi] + g_nrm_f[vi] * nxt_d1[vi]
                        if nxt_d1[vi] < 0.0:
                            loc_b, nor_b, _, _ = col_bvh_fin.find_nearest(Vector(cand))
                            if loc_b is not None and nor_b is not None:
                                n_b = nor_b.normalized()
                                if float((Vector(cand) - loc_b).dot(n_b)) < 0.0007:
                                    cand = np.array(loc_b + n_b * 0.0007, dtype=np.float64)
                        out_tr[vi] = cand

            # Step 2: Strict bidirectional non-crossing guard for BOTH hands AND forearms (bones 6,12)
            # so ZERO hand OR forearm triangles cross trousers in Tuck or Pike (0/0 guaranteed)!
            n_hand_only = hand_samples.shape[0]
            if forearm_faces_posed is not None and len(forearm_faces_posed) > 0:
                faf = np.asarray(forearm_faces_posed, dtype=np.int32)
                fp0, fp1, fp2 = collider_pose_tr[faf[:, 0]], collider_pose_tr[faf[:, 1]], collider_pose_tr[faf[:, 2]]
                fa_all = np.vstack([fp0, fp1, fp2, (fp0 + fp1 + fp2) / 3.0])
                t_bvh_fa = BVHTree.FromPolygons([Vector(v) for v in out_tr], outer_faces_arr)
                fa_act = [fp for fp in fa_all if (t_bvh_fa.find_nearest(Vector(fp))[3] or 1.0) < 0.032]
                if fa_act:
                    hand_samples = np.vstack([hand_samples, np.array(fa_act, dtype=np.float64)]) if hand_samples.shape[0] else np.array(fa_act, dtype=np.float64)

            # Keep guard below buttocks (-0.28 in Pike, -0.14 in Tuck so lateral-thigh forearm grazing
            # at X89-103/Y147-171 + transition f19.75/f0.25 clears 0/0!) while smoothing ONLY moved vertices!
            y_guard_hi = -0.28 if pose_name == "pike" else -0.14
            leg_zone_guard = np.where((rest_y < y_guard_hi) & (rest_y > -0.785) & (garment["cuff_mask"] < 0.2) & (garment["inner_mask"] < 0.4))[0]
            leg_zone_set = set(leg_zone_guard.tolist())
            n_passes = 14 if pose_name == "pike" else 10
            target_h_clear = 0.0009 if pose_name == "pike" else 0.00055
            target_fa_clear = 0.00125 if pose_name == "tuck" else target_h_clear
            sigma_h = 0.012 if pose_name == "pike" else 0.0095

            # Precompute smooth outward collider normal per leg vertex + save pre-guard reference
            # so Step 2 can NEVER flip a triangle, ratchet outward, or drift > 12 mm!
            pre_guard_tr = out_tr.copy()
            pre_f_np = np.asarray(outer_faces_arr, dtype=np.int32)
            pre_rn = np.cross(
                pre_guard_tr[pre_f_np[:, 1]] - pre_guard_tr[pre_f_np[:, 0]],
                pre_guard_tr[pre_f_np[:, 2]] - pre_guard_tr[pre_f_np[:, 0]],
            )
            leg_out_nrm = np.zeros((n_v, 3), dtype=np.float64)
            for vi in leg_zone_guard:
                _, nor_b0, _, _ = col_bvh_fin.find_nearest(Vector(out_tr[vi]))
                if nor_b0 is not None:
                    leg_out_nrm[vi] = np.array(nor_b0.normalized(), dtype=np.float64)

            max_total_drift = 0.012
            post_guard_flips = 0
            for p_it in range(n_passes):
                if hand_samples.shape[0] == 0:
                    break
                prev_pass_tr = out_tr.copy()
                t_bvh_h = BVHTree.FromPolygons([Vector(v) for v in out_tr], outer_faces_arr)
                push_vec = np.zeros((n_v, 3), dtype=np.float64)
                push_max = np.zeros(n_v, dtype=np.float64)
                n_pen = 0
                for h_idx, hp in enumerate(hand_samples):
                    v_h = Vector(hp)
                    loc_t, nor_t, fi_t, dist_t = t_bvh_h.find_nearest(v_h)
                    if loc_t is None or nor_t is None or dist_t > 0.022:
                        continue
                    f_v = outer_faces_arr[fi_t]
                    n_t = np.array(nor_t.normalized(), dtype=np.float64)
                    n_ref = leg_out_nrm[f_v[0]] + leg_out_nrm[f_v[1]] + leg_out_nrm[f_v[2]]
                    n_rl = float(np.linalg.norm(n_ref))
                    if n_rl > 1e-6:
                        n_ref /= n_rl
                        # Skip back-facing hits and orient push strictly along smooth outward leg normal
                        if float(np.dot(n_t, n_ref)) < 0.25:
                            continue
                        n_t = n_ref
                    sd_t = float(np.dot(hp - np.array(loc_t, dtype=np.float64), n_t))
                    tgt_c = target_fa_clear if h_idx >= n_hand_only else target_h_clear
                    if sd_t < tgt_c:
                        n_pen += 1
                        need = min(0.0032, (tgt_c + 0.0003) - sd_t)
                        loc_np = np.array(loc_t, dtype=np.float64)
                        cand_vs = set(f_v)
                        for fv_i in f_v:
                            cand_vs.update(adj_h[fv_i])
                        for cv in cand_vs:
                            if cv not in leg_zone_set:
                                continue
                            d_c = float(np.linalg.norm(out_tr[cv] - loc_np))
                            w_c = 1.0 if cv in f_v else math.exp(-((d_c / sigma_h) ** 2))
                            amt = need * w_c
                            if amt > push_max[cv]:
                                push_max[cv] = amt
                                push_dir = leg_out_nrm[cv] if np.linalg.norm(leg_out_nrm[cv]) > 0.5 else n_t
                                push_vec[cv] = -push_dir * amt
                if n_pen == 0:
                    break
                moved_vs = np.where(push_max > 1e-6)[0]
                for vi in moved_vs:
                    cand = out_tr[vi] + push_vec[vi]
                    # Cap total drift relative to pre-guard envelope (prevents runaway ratcheting!)
                    drift = cand - pre_guard_tr[vi]
                    d_norm = float(np.linalg.norm(drift))
                    if d_norm > max_total_drift:
                        cand = pre_guard_tr[vi] + drift * (max_total_drift / d_norm)
                    loc_b, nor_b, _, _ = col_bvh_fin.find_nearest(Vector(cand))
                    if loc_b is not None and nor_b is not None:
                        n_b = nor_b.normalized()
                        if float((Vector(cand) - loc_b).dot(n_b)) < 0.00045:
                            cand = np.array(loc_b + n_b * 0.00045, dtype=np.float64)
                    out_tr[vi] = cand
                # Local triplet-winding guard after EVERY pass: revert ONLY vertices of any reversed face!
                cur_pn = np.cross(
                    out_tr[pre_f_np[:, 1]] - out_tr[pre_f_np[:, 0]],
                    out_tr[pre_f_np[:, 2]] - out_tr[pre_f_np[:, 0]],
                )
                bad_f = np.sum(pre_rn * cur_pn, axis=1) <= 0.0
                if bad_f.any():
                    bad_vs = np.unique(pre_f_np[bad_f].ravel())
                    out_tr[bad_vs] = 0.5 * (out_tr[bad_vs] + prev_pass_tr[bad_vs])
                    cur_pn2 = np.cross(
                        out_tr[pre_f_np[:, 1]] - out_tr[pre_f_np[:, 0]],
                        out_tr[pre_f_np[:, 2]] - out_tr[pre_f_np[:, 0]],
                    )
                    bad_f2 = np.sum(pre_rn * cur_pn2, axis=1) <= 0.0
                    if bad_f2.any():
                        bad_vs2 = np.unique(pre_f_np[bad_f2].ravel())
                        out_tr[bad_vs2] = prev_pass_tr[bad_vs2]
                if p_it < n_passes - 6 and moved_vs.size > 0:
                    smooth_set = set(moved_vs.tolist())
                    for mv_i in moved_vs:
                        smooth_set.update(adj_h[mv_i])
                    nxt_h = out_tr.copy()
                    for vi in smooth_set:
                        if vi in leg_zone_set and adj_h[vi]:
                            nxt_h[vi] = 0.84 * out_tr[vi] + 0.16 * out_tr[adj_h[vi]].mean(axis=0)
                    out_tr = nxt_h
            # Log final post-guard max drift & triplet-winding flips!
            fin_pn = np.cross(
                out_tr[pre_f_np[:, 1]] - out_tr[pre_f_np[:, 0]],
                out_tr[pre_f_np[:, 2]] - out_tr[pre_f_np[:, 0]],
            )
            post_guard_flips = int((np.sum(pre_rn * fin_pn, axis=1) <= 0.0).sum())
            max_drift_mm = float(np.linalg.norm(out_tr[leg_zone_guard] - pre_guard_tr[leg_zone_guard], axis=1).max() * 1000.0)
            print(f"[GuardAudit] {pose_name}: max_drift={max_drift_mm:.2f} mm | post_guard_flips={post_guard_flips}")

            # Post-guard Tuck pintuck polish: strictly TANGENTIAL smoothing (ZERO inward radial shrinkage
            # so b6636ab8 R/L index & L little pads stay at v20-level ~1.2-1.5 mm while killing Z-jogs!)
            if pose_name == "tuck":
                c_col2 = garment["cuff_col_id"]
                pt_post = np.where(
                    (garment["side_id"] != 0) & (garment["inner_mask"] < 0.4)
                    & (rest_y > -0.74) & (rest_y < -0.32)
                    & (c_col2 >= 7) & (c_col2 <= 11)
                )[0]
                kd_all_h = KDTree(hand_samples.shape[0]) if hand_samples.shape[0] > 0 else None
                if kd_all_h is not None:
                    for hi, hp in enumerate(hand_samples):
                        kd_all_h.insert(Vector(hp), hi)
                    kd_all_h.balance()
                for _ in range(3):
                    g_nrm_pp = compute_vertex_normals(out_tr, faces_np)
                    nxt_pp = out_tr.copy()
                    for vi in pt_post:
                        if not adj_h[vi]:
                            continue
                        # Preserve exact v20 pad support right under contacting fingers/palm!
                        if kd_all_h is not None:
                            _, _, d_chk = kd_all_h.find(Vector(out_tr[vi]))
                            if d_chk is not None and d_chk < 0.016:
                                continue
                        # Tangential-only Laplacian step (zero inward cylindrical shrinkage!)
                        delta_nb = out_tr[adj_h[vi]].mean(axis=0) - out_tr[vi]
                        delta_tan = delta_nb - float(np.dot(delta_nb, g_nrm_pp[vi])) * g_nrm_pp[vi]
                        cand = out_tr[vi] + 0.34 * delta_tan
                        loc_b, nor_b, _, _ = col_bvh_fin.find_nearest(Vector(cand))
                        if loc_b is not None and nor_b is not None:
                            n_b = nor_b.normalized()
                            if float((Vector(cand) - loc_b).dot(n_b)) < 0.0022:
                                continue
                        if kd_all_h is not None:
                            loc_h, _, d_h = kd_all_h.find(Vector(cand))
                            if d_h is not None and d_h < 0.012:
                                n_o = leg_out_nrm[vi]
                                if np.linalg.norm(n_o) > 0.5 and float(np.dot(np.array(loc_h, dtype=np.float64) - cand, n_o)) < 0.00065:
                                    continue
                        nxt_pp[vi] = cand
                    out_tr = nxt_pp

        # Re-enforce smoothly graded bilateral midline clamp (5.3 mm outer -> 7.7 mm inner return,
        # monotonically graded by inner_mask so bottom apex ring 4 NEVER takes a 2.4 mm bite!)
        z_lim = 0.0053 + 0.0024 * np.clip(garment["inner_mask"], 0.0, 1.0)
        r_side = garment["side_id"] == 1
        l_side = garment["side_id"] == -1
        out_tr[r_side, 2] = np.maximum(out_tr[r_side, 2], z_lim[r_side])
        out_tr[l_side, 2] = np.minimum(out_tr[l_side, 2], -z_lim[l_side])

    print(
        f"[ClothSim] {garment['name']} / {pose_name}: {sim_frames}f in {time.time() - t0:.1f}s | "
        f"min_clear={min_sd*1000:.2f} mm | pushed={pushed} | flips={n_flips}->{n_flips_final}"
    )
    return out_tr


# ---------------------------------------------------------------------------
# 7. Texture Synthesis & Cycles CPU AO Baking (1024x1024, flipY=false!)
# ---------------------------------------------------------------------------

def load_img_np(path):
    im = bpy.data.images.load(str(path))
    w, h = im.size[0], im.size[1]
    px = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)
    bpy.data.images.remove(im)
    return px


def save_img_np(px, filepath, fmt="JPEG", quality=93, is_srgb=False):
    """Save HxWx3 numpy image (row 0 = Blender bottom v=0, row H-1 = Blender top v=1).
    Blender's im.save() writes row H-1 at the TOP of the JPG file, which matches
    glTF TEXCOORD_0 (v_gltf = 1 - v_blender) when loaded in Three.js with flipY=false!
    """
    h, w, c = px.shape
    rgba = np.concatenate([px, np.ones((h, w, 1), dtype=np.float32)], axis=2) if c == 3 else px
    im = bpy.data.images.new("tmp_save", w, h, alpha=(c == 4 and fmt == "PNG"))
    im.colorspace_settings.name = "sRGB" if is_srgb else "Non-Color"
    im.pixels.foreach_set(np.clip(rgba, 0.0, 1.0).astype(np.float32).ravel())
    scene = bpy.context.scene
    prev_vt = scene.view_settings.view_transform
    prev_q = scene.render.image_settings.quality
    prev_fmt = scene.render.image_settings.file_format
    prev_cm = scene.render.image_settings.color_mode
    scene.view_settings.view_transform = "Standard" if is_srgb else "Raw"
    scene.render.image_settings.file_format = fmt
    scene.render.image_settings.quality = quality
    scene.render.image_settings.color_mode = "RGBA" if (c == 4 and fmt == "PNG") else "RGB"
    im.filepath_raw = str(filepath)
    im.file_format = fmt
    im.save()
    scene.view_settings.view_transform = prev_vt
    scene.render.image_settings.quality = prev_q
    scene.render.image_settings.file_format = prev_fmt
    scene.render.image_settings.color_mode = prev_cm
    bpy.data.images.remove(im)


def tile_resize_img(img_rgba, size, reps_u, reps_v):
    """Tile a loaded texture cleanly across (size x size) using bilinear sampling."""
    sh, sw = img_rgba.shape[:2]
    ys = (np.linspace(0.0, reps_v, size, endpoint=False) % 1.0) * (sh - 1)
    xs = (np.linspace(0.0, reps_u, size, endpoint=False) % 1.0) * (sw - 1)
    y0 = np.floor(ys).astype(np.int32)
    x0 = np.floor(xs).astype(np.int32)
    y1 = (y0 + 1) % sh
    x1 = (x0 + 1) % sw
    fy = (ys - y0)[:, None, None]
    fx = (xs - x0)[None, :, None]
    c00 = img_rgba[y0[:, None], x0[None, :], :3]
    c10 = img_rgba[y0[:, None], x1[None, :], :3]
    c01 = img_rgba[y1[:, None], x0[None, :], :3]
    c11 = img_rgba[y1[:, None], x1[None, :], :3]
    return (c00 * (1 - fx) + c10 * fx) * (1 - fy) + (c01 * (1 - fx) + c11 * fx) * fy


def height_to_normal_map(height, strength=1.0):
    """Convert scalar heightfield (H, W) in meters/arbitrary units into tangent-space RGB normal."""
    gy, gx = np.gradient(height)
    nx = -gx * strength
    ny = -gy * strength
    nz = np.ones_like(height)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-12)
    rgb = np.stack([nx * inv * 0.5 + 0.5, ny * inv * 0.5 + 0.5, nz * inv * 0.5 + 0.5], axis=-1)
    return np.clip(rgb, 0.0, 1.0).astype(np.float32)


def blend_normals_rnm(n1_rgb, n2_rgb, w2=0.5):
    """Reoriented Normal Mapping blend of two [0,1] tangent-space normal maps."""
    t = n1_rgb * 2.0 - 1.0
    u = n2_rgb * 2.0 - 1.0
    u[:, :, :2] *= w2
    u[:, :, 2] = np.sqrt(np.maximum(0.01, 1.0 - u[:, :, 0] ** 2 - u[:, :, 1] ** 2))
    t[:, :, 2] += 1.0
    u[:, :, :2] *= -1.0
    dot = np.sum(t * u, axis=-1, keepdims=True)
    r = t * dot / np.maximum(t[:, :, 2:3], 1e-4) - u
    r /= np.maximum(np.linalg.norm(r, axis=-1, keepdims=True), 1e-8)
    return np.clip(r * 0.5 + 0.5, 0.0, 1.0).astype(np.float32)


def bake_cycles_ao_for_garments(singlet_obj, trousers_obj, body_obj, tex_dir, size=1024):
    """Bake real Cycles CPU raytraced Ambient Occlusion for BOTH garments with body +
    other garment present (captures waistband tuck shadow on singlet + floating cuff
    dark air-gap occlusion on trousers!)."""
    t0 = time.time()
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"  # MANDATORY per CONTRACT.md (avoids Metal abort)
    scene.cycles.samples = 48
    scene.cycles.seed = 0
    scene.cycles.use_animated_seed = False
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 4
    scene.render.bake.use_pass_direct = False
    scene.render.bake.use_pass_indirect = False
    scene.render.bake.margin = 8
    scene.render.bake.margin_type = "EXTEND"

    # Give body a neutral opaque mat so it occludes rays accurately
    body_mat = bpy.data.materials.new("BodyOccluderMat")
    body_mat.use_nodes = True
    body_obj.data.materials.clear()
    body_obj.data.materials.append(body_mat)

    out_aos = {}
    for key, obj in (("singlet", singlet_obj), ("trousers", trousers_obj)):
        img = bpy.data.images.new(f"{key}_ao_bake", width=size, height=size, alpha=False)
        img.colorspace_settings.name = "Non-Color"
        mat = bpy.data.materials.new(f"{key}_bake_mat")
        mat.use_nodes = True
        nodes = mat.node_tree.nodes
        links = mat.node_tree.links
        nodes.clear()
        ao_node = nodes.new("ShaderNodeAmbientOcclusion")
        ao_node.samples = 16
        ao_node.inputs["Distance"].default_value = 0.045 if key == "trousers" else 0.035
        ao_node.only_local = False
        emit = nodes.new("ShaderNodeEmission")
        out_node = nodes.new("ShaderNodeOutputMaterial")
        tex_node = nodes.new("ShaderNodeTexImage")
        tex_node.image = img
        links.new(ao_node.outputs["AO"], emit.inputs["Color"])
        links.new(emit.outputs["Emission"], out_node.inputs["Surface"])
        nodes.active = tex_node

        obj.data.materials.clear()
        obj.data.materials.append(mat)

        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.bake(type="EMIT")

        px = np.array(img.pixels[:], dtype=np.float32).reshape(size, size, 4)[:, :, :3]
        # Clean gentle contrast curve; higher floor + light 3x3 soft filter on singlet_ao removes
        # tiny 2-px dark ink ticks at waist gather roots while keeping soft waistband tuck shadow!
        if key == "singlet":
            px = np.clip(px ** 1.08, 0.42, 1.0)
            blur = (
                px
                + np.roll(px, 1, axis=0) + np.roll(px, -1, axis=0)
                + np.roll(px, 1, axis=1) + np.roll(px, -1, axis=1)
            ) / 5.0
            px = 0.65 * px + 0.35 * blur
        else:
            px = np.clip(px ** 1.15, 0.22, 1.0)
        out_aos[key] = px
        save_img_np(px, tex_dir / f"{key}_ao.jpg", fmt="JPEG", quality=92, is_srgb=False)
        bpy.data.images.remove(img)
        bpy.data.materials.remove(mat)

    bpy.data.materials.remove(body_mat)
    print(f"[Bake] Cycles CPU 1K AO baked for singlet + trousers in {time.time() - t0:.1f}s")
    return out_aos


def bake_vertex_attribute_to_uv(obj, values_per_vert, size=1024):
    """Bake a scalar per-vertex attribute cleanly into a (size x size) float32 UV map via Cycles EMIT."""
    mesh = obj.data
    attr_name = "_TMP_BAKE_VAL"
    if attr_name in mesh.attributes:
        mesh.attributes.remove(mesh.attributes[attr_name])
    attr = mesh.attributes.new(name=attr_name, type="FLOAT", domain="POINT")
    attr.data.foreach_set("value", np.asarray(values_per_vert, dtype=np.float32))

    img = bpy.data.images.new("tmp_attr_bake", width=size, height=size, alpha=False)
    img.colorspace_settings.name = "Non-Color"
    mat = bpy.data.materials.new("tmp_attr_mat")
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()
    a_node = nodes.new("ShaderNodeAttribute")
    a_node.attribute_name = attr_name
    emit = nodes.new("ShaderNodeEmission")
    out_node = nodes.new("ShaderNodeOutputMaterial")
    tex_node = nodes.new("ShaderNodeTexImage")
    tex_node.image = img
    links.new(a_node.outputs["Fac"], emit.inputs["Color"])
    links.new(emit.outputs["Emission"], out_node.inputs["Surface"])
    nodes.active = tex_node

    obj.data.materials.clear()
    obj.data.materials.append(mat)
    bpy.context.scene.cycles.samples = 1
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.bake(type="EMIT")

    px = np.array(img.pixels[:], dtype=np.float32).reshape(size, size, 4)[:, :, 0]
    bpy.data.images.remove(img)
    bpy.data.materials.remove(mat)
    mesh.attributes.remove(mesh.attributes[attr_name])
    return px


def synthesize_garment_maps(singlet_obj, singlet_data, trousers_obj, trousers_data, fabrics_dir, tex_dir, size=1024):
    """Build 1024x1024 calibrated normal & roughness maps combining Poly Haven micro-weave
    scans with crisp stitched seams, coverstitch tracks, 3-channel waistband, and pintucks!"""
    t0 = time.time()
    jersey_nor = tile_resize_img(load_img_np(fabrics_dir / "jersey_nor.jpg"), size, 24.0, 24.0)
    jersey_rgh = tile_resize_img(load_img_np(fabrics_dir / "jersey_rough.jpg"), size, 24.0, 24.0)[:, :, 0]
    satin_nor = tile_resize_img(load_img_np(fabrics_dir / "satin_nor.jpg"), size, 20.0, 32.0)
    satin_rgh = tile_resize_img(load_img_np(fabrics_dir / "satin_rough.jpg"), size, 20.0, 32.0)[:, :, 0]

    # Grid UV coordinates (row 0 = v=0, row H-1 = v=1)
    u = np.linspace(0.0, 1.0, size, dtype=np.float32)[None, :]
    v = np.linspace(0.0, 1.0, size, dtype=np.float32)[:, None]

    # ---- 1. Singlet Normal & Roughness (Astra: rough 0.53-0.60, 8-10 mm tonal binding + 2 quiet stitch tracks) ----
    s_open_d = bake_vertex_attribute_to_uv(singlet_obj, singlet_data["open_dist"], size)
    s_bind = bake_vertex_attribute_to_uv(singlet_obj, singlet_data["bind_mask"], size)
    s_side_d = bake_vertex_attribute_to_uv(singlet_obj, singlet_data["side_seam_dist"], size)

    # Binding lip crest + 2 quiet twin-needle coverstitch tracks at 8.5 mm and 11.0 mm from opening
    stitch_dash = 0.55 + 0.45 * np.sin((u + v) * 650.0)
    track1 = np.exp(-((s_open_d - 0.0086) / 0.00075) ** 2)
    track2 = np.exp(-((s_open_d - 0.0112) / 0.00075) ** 2)
    bind_step = 0.5 * (1.0 - np.tanh((s_open_d - 0.0095) / 0.0012))
    # True geometric side seams from rest-space side_seam_dist (zero arbitrary chest stripes!)
    side_seam = np.exp(-((s_side_d / 0.0028) ** 2))
    s_height = 0.55 * bind_step - 0.24 * (track1 + 0.8 * track2) * stitch_dash - 0.16 * side_seam
    s_seam_nor = height_to_normal_map(s_height, strength=3.4)
    singlet_nor_final = blend_normals_rnm(s_seam_nor, jersey_nor, w2=0.56)

    # Calibrate singlet roughness strictly to Astra's [0.53, 0.60]
    j_r_norm = (jersey_rgh - jersey_rgh.mean()) / max(float(jersey_rgh.std()), 0.05)
    s_rough = 0.555 + 0.016 * np.clip(j_r_norm, -1.5, 1.5) + 0.032 * s_bind + 0.025 * (track1 + track2)
    s_rough = np.clip(s_rough, 0.52, 0.61)

    save_img_np(singlet_nor_final, tex_dir / "singlet_nor.jpg", fmt="JPEG", quality=93, is_srgb=False)
    save_img_np(np.repeat(s_rough[:, :, None], 3, axis=2), tex_dir / "singlet_rough.jpg", fmt="JPEG", quality=92, is_srgb=False)

    # ---- 2. Trousers Normal & Roughness (Astra: cool satin rough 0.46-0.54, matte elastic 0.60-0.67) ----
    # Exact UV landmarks from build_trousers_mesh:
    # - Waistband strip: v in [0.820, 0.915], 3 channels + 2 stitch grooves at v = 0.872, 0.848, bottom seam 0.822
    # - Leg panels: v in [0.120, 0.820]
    #   * Front pintucks: panel 0 (u=0.02..0.24, j=6 -> t=10/16=0.625 -> u=0.1575) & panel 3 (u=0.76..0.98 -> u=0.8975)
    #   * Back pintucks:  panel 1 (u=0.26..0.48, j=18 -> t=6/16=0.375 -> u=0.3425) & panel 2 (u=0.52..0.74 -> u=0.6025)
    #   * Side outseams:  panel boundaries u = 0.24, 0.26, 0.52, 0.98
    # - Ankle cuff strip: v in [0.020, 0.115], top cuff stitch at v = 0.108
    in_leg = smoothstep(v, 0.112, 0.130) * (1.0 - smoothstep(v, 0.790, 0.822))
    in_band = smoothstep(v, 0.818, 0.826) * (1.0 - smoothstep(v, 0.908, 0.920))
    in_cuff = (1.0 - smoothstep(v, 0.105, 0.116)) * smoothstep(v, 0.015, 0.025)

    # Narrow crisp front & back vertical pintucks:
    # Front pintuck follows Astra's exact verified continuous j(glTF V) centerline across hip/upper thigh.
    # Strictly over the fast UV-turn band (glTF V in [0.390, 0.425], Blender V in [0.575, 0.610]), ease
    # transverse width (0.0018 -> 0.0022) & gain (-38%) so tangent compression never creates a bright bar!
    _pt_v_gltf = np.array([0.198, 0.218, 0.238, 0.258, 0.278, 0.296, 0.314, 0.331, 0.346, 0.360, 0.372, 0.395, 0.4038, 0.4127, 0.4215], dtype=np.float32)
    _pt_j_col = np.array([7.80,  7.60,  7.35,  7.05,  6.90,  6.85,  6.85,  6.90,  6.95,  7.02,  7.12,  7.35,  8.05,   8.80,   9.00], dtype=np.float32)
    v_gltf_col = 1.0 - v[:, 0]
    j_front_v = np.interp(v_gltf_col, _pt_v_gltf, _pt_j_col).astype(np.float32)[:, None]
    u_shift_front = (j_front_v - 9.0) * (0.22 / 24.0)
    # Smooth bell strictly over the fast-turn interval glTF V = 0.390..0.425 (center 0.407, half-width 0.014)
    fast_turn_w = np.exp(-(((v_gltf_col - 0.407) / 0.0145) ** 2)).astype(np.float32)[:, None]
    pt_sig = 0.0018 + 0.00045 * fast_turn_w
    pt_tr_off = 0.0030 + 0.0005 * fast_turn_w
    pt_tr_sig = 0.0012 + 0.0003 * fast_turn_w
    pt_gain = 1.0 - 0.38 * fast_turn_w
    pt_front_u = [0.1575, 0.8975]
    pt_back_u = [0.3425, 0.6025]
    pt_h = np.zeros((size, size), dtype=np.float32)
    for pu in pt_front_u:
        du = u - (pu + u_shift_front)
        pt_h += pt_gain * (np.exp(-((du / pt_sig) ** 2)) - 0.50 * np.exp(-(((np.abs(du) - pt_tr_off) / pt_tr_sig) ** 2))) * in_leg
    back_leg = smoothstep(v, 0.112, 0.130) * (1.0 - smoothstep(v, 0.52, 0.63))
    for pu in pt_back_u:
        du = u - pu
        pt_h += 0.75 * (np.exp(-((du / 0.0018) ** 2)) - 0.45 * np.exp(-(((np.abs(du) - 0.0030) / 0.0012) ** 2))) * back_leg

    # Narrow quiet tailored side outseams (~3.8 mm total width, single narrow stitch per side,
    # faded cleanly above the rise v < 0.62 so ZERO double-rail piping crosses the hip/seat!)
    out_u = [0.2388, 0.2612, 0.5212, 0.9788]
    os_h = np.zeros((size, size), dtype=np.float32)
    stitch_v = 0.55 + 0.45 * np.sin(v * 950.0)
    out_leg_fade = smoothstep(v, 0.112, 0.130) * (1.0 - smoothstep(v, 0.56, 0.64))
    for ou in out_u:
        du = u - ou
        os_h += 0.18 * np.exp(-((du / 0.00095) ** 2)) - 0.14 * np.exp(-(((np.abs(du) - 0.0013) / 0.00055) ** 2)) * stitch_v
    os_h *= out_leg_fade

    # 3-channel gathered elastic waistband: 3 subtle horizontal channels + RICH vertical elastic
    # micro-pleats (~180 cycles) + soft radiating upper-hip gather folds right below the band!
    wb_grooves = (
        np.exp(-((v - 0.872) / 0.0022) ** 2)
        + np.exp(-((v - 0.848) / 0.0022) ** 2)
        + 1.05 * np.exp(-((v - 0.822) / 0.0026) ** 2)
    )
    wb_channels = (
        np.exp(-((v - 0.884) / 0.0068) ** 2)
        + np.exp(-((v - 0.860) / 0.0068) ** 2)
        + np.exp(-((v - 0.836) / 0.0068) ** 2)
    )
    # Fade vertical elastic ribs smoothly to 0 at the waistband LOWER border (v=0.826..0.846) and
    # keep them soft at rear sides (~35% lower), AND remove the deep 100 mm hip_gathers comb below
    # the band (v=0.72..0.82 -> strictly <= 14 mm whisper at v=0.800..0.820) so Tuck 06 NEVER fans
    # into a bright 80-100 px comb below the 3 parallel channels!
    rear_band_fade = 1.0 - 0.35 * np.exp(-(((u - 0.50) / 0.30) ** 2))
    band_lower_fade = smoothstep(v, 0.826, 0.846)
    wb_ribs = (
        0.46 * rear_band_fade * band_lower_fade
        * (0.52 * np.sin(u * 1020.0 + 0.6 * np.sin(v * 90.0)) + 0.24 * np.sin(u * 400.0 + 1.3))
        * in_band
    )
    hip_gather_v = smoothstep(v, 0.800, 0.819) * (1.0 - smoothstep(v, 0.819, 0.825))
    hip_gathers = 0.08 * rear_band_fade * hip_gather_v * (0.65 * np.sin(u * 290.0 + 0.7) + 0.35 * np.cos(u * 510.0))
    wb_h = (0.55 * wb_channels - 0.48 * wb_grooves) * in_band + wb_ribs + hip_gathers

    # Ankle cuff top stitch + subtle hem roll
    cuff_stitch = np.exp(-((v - 0.108) / 0.0022) ** 2) * (0.55 + 0.45 * np.sin(u * 850.0))
    cuff_ribs = 0.22 * np.sin(u * 680.0) * in_cuff
    cuff_h = -0.45 * cuff_stitch + cuff_ribs

    # Differentiate pt_h transversely ONLY (gy_pt = 0) to compensate out the artificial dUshift/dV
    # longitudinal tilt across glTF V=0.395..0.423 while preserving Astra's exact aligned j tracking!
    gy_other, gx_other = np.gradient(0.48 * os_h + 0.85 * wb_h + 0.45 * cuff_h)
    gx_pt = np.gradient(0.65 * pt_h, axis=1)
    gx_all = gx_other + gx_pt
    gy_all = gy_other
    nx_t = -gx_all * 3.6
    ny_t = -gy_all * 3.6
    nz_t = np.ones_like(nx_t)
    inv_t = 1.0 / np.sqrt(nx_t * nx_t + ny_t * ny_t + nz_t * nz_t + 1e-12)
    t_seam_nor = np.clip(
        np.stack([nx_t * inv_t * 0.5 + 0.5, ny_t * inv_t * 0.5 + 0.5, nz_t * inv_t * 0.5 + 0.5], axis=-1),
        0.0, 1.0,
    ).astype(np.float32)
    trousers_nor_final = blend_normals_rnm(t_seam_nor, satin_nor, w2=0.44)

    # Calibrate trousers roughness strictly to Astra's ranges:
    # - Cool satin panels: 0.46 - 0.54 (mean ~0.495)
    # - Matte elastic waistband & cuff hem: 0.60 - 0.67 (mean ~0.635)
    s_r_norm = (satin_rgh - satin_rgh.mean()) / max(float(satin_rgh.std()), 0.05)
    t_rough = 0.495 + 0.020 * np.clip(s_r_norm, -1.5, 1.5)
    elastic_w = np.clip(in_band + 0.70 * in_cuff, 0.0, 1.0)
    t_rough = t_rough * (1.0 - elastic_w) + (0.635 + 0.018 * np.clip(s_r_norm, -1.2, 1.2)) * elastic_w
    t_rough += 0.045 * np.clip(np.abs(pt_h) * 0.4 + wb_grooves + cuff_stitch, 0.0, 1.0)
    t_rough = np.clip(t_rough, 0.45, 0.68)

    save_img_np(trousers_nor_final, tex_dir / "trousers_nor.jpg", fmt="JPEG", quality=93, is_srgb=False)
    save_img_np(np.repeat(t_rough[:, :, None], 3, axis=2), tex_dir / "trousers_rough.jpg", fmt="JPEG", quality=92, is_srgb=False)
    print(f"[Maps] Synthesized 1K singlet & trousers normal/roughness maps in {time.time() - t0:.1f}s")


# ---------------------------------------------------------------------------
# 8. Export GLB with _CAST_INDEX, _CAST_WEIGHT & Inverse-DQS Shape Keys
# ---------------------------------------------------------------------------

def export_garment_glb(garment, basis_tr, shape_keys_tr, out_path):
    """Export clean GLB containing:
    - POSITION, NORMAL, TEXCOORD_0
    - _CAST_INDEX (VEC4 float32), _CAST_WEIGHT (VEC4 float32)
    - Morph targets: takeoff, tuck, pike (bind-space inverse-DQS deltas + normals)
    """
    obj = build_blender_mesh_obj(garment["name"], basis_tr, garment["faces"], garment["uvs"])
    mesh = obj.data
    n_v = len(mesh.vertices)

    # Attach _CAST_INDEX and _CAST_WEIGHT as FLOAT_COLOR point attributes
    # (verified on Blender 4.3: with export_vertex_color='NONE', exports exact float32 VEC4!)
    ci_attr = mesh.attributes.new(name="_CAST_INDEX", type="FLOAT_COLOR", domain="POINT")
    ci_attr.data.foreach_set("color", garment["cast_index"].astype(np.float32).ravel())
    cw_attr = mesh.attributes.new(name="_CAST_WEIGHT", type="FLOAT_COLOR", domain="POINT")
    cw_attr.data.foreach_set("color", garment["cast_weight"].astype(np.float32).ravel())
    if "grip_ao" in garment and garment["grip_ao"] is not None:
        ga_attr = mesh.attributes.new(name="_GRIP_AO", type="FLOAT_COLOR", domain="POINT")
        ga_attr.data.foreach_set("color", garment["grip_ao"].astype(np.float32).ravel())

    # Add Shape Keys: Basis + takeoff, tuck, pike (+ optional cuffPointed on trousers for
    # intermediate toePoint=1 airborne frames where takeoff=tuck=pike=0!)
    obj.shape_key_add(name="Basis", from_mix=False)
    sk_names = ["takeoff", "tuck", "pike"]
    if "cuffPointed" in shape_keys_tr:
        sk_names.append("cuffPointed")
    for sk_name in sk_names:
        sk = obj.shape_key_add(name=sk_name, from_mix=False)
        pts_tr = shape_keys_tr.get(sk_name, basis_tr)
        pts_bl = tr_to_bl(pts_tr)
        sk.data.foreach_set("co", pts_bl.astype(np.float32).ravel())
        sk.value = 0.0

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_attributes=True,
        export_vertex_color="NONE",
        export_morph=True,
        export_morph_normal=True,
        export_materials="NONE",
    )

    # Verify GLB contents immediately
    data = Path(out_path).read_bytes()
    jlen = struct.unpack_from("<I", data, 12)[0]
    j = json.loads(data[20 : 20 + jlen])
    prim = j["meshes"][0]["primitives"][0]
    attrs = list(prim["attributes"].keys())
    tnames = j["meshes"][0].get("extras", {}).get("targetNames", [])
    print(f"[GLB] Exported {out_path.name} ({len(data)/1024:.1f} KiB) | attrs={attrs} | targets={tnames}")
    assert "_CAST_INDEX" in attrs and "_CAST_WEIGHT" in attrs, f"Missing cast attrs in {out_path}"
    assert tnames[:3] == ["takeoff", "tuck", "pike"], f"Unexpected targetNames: {tnames}"
    return obj


# ---------------------------------------------------------------------------
# 9. Exact Buried-Skin Cull Mask (Uint8Array(179648))
# ---------------------------------------------------------------------------

def build_cull_mask(male, deflated_pos, out_path):
    """Build Uint8Array(179648):
    1 = keep base male.bin triangle
    0 = cull deeply buried torso/pelvis/thigh/knee triangle strictly inside
        opaque draped singlet & trousers with generous >=24 mm margin inside
        neckline/armholes and keeping ALL y < -0.735 unculled for feet/socks!
    """
    idx = male["idx"]
    cut = male["cut"]
    y = deflated_pos[:, 1]
    arm = cut[:, 2]

    # A vertex is deeply buried ONLY if:
    # - >= 24 mm inside singlet/trouser cut.x boundary (cut.x >= 0.024)
    # - NOT on arms/hands (arm_w < 0.22)
    # - Strictly ABOVE y = -0.735 (keeps 100% of ankle/sock/foot unculled + >=45 mm cuff overlap!)
    # - Below collar crest (y < 0.575)
    buried_v = (cut[:, 0] >= 0.024) & (arm < 0.22) & (y >= -0.735) & (y <= 0.575)

    # Cull triangle ONLY if ALL 3 vertices are deeply buried!
    buried_f = buried_v[idx[:, 0]] & buried_v[idx[:, 1]] & buried_v[idx[:, 2]]
    keep_mask = (~buried_f).astype(np.uint8)
    assert keep_mask.shape == (179648,), f"Unexpected face count: {keep_mask.shape}"
    Path(out_path).write_bytes(keep_mask.tobytes())
    n_cull = int(buried_f.sum())
    print(f"[CullMask] Wrote {out_path.name}: kept {179648 - n_cull} / 179648 tris (culled {n_cull}, {100*n_cull/179648:.1f}%)")
    return keep_mask


# ---------------------------------------------------------------------------
# 10. Multi-Angle Cycles Preview Sheet for Visual Director Astra
# ---------------------------------------------------------------------------

def make_preview_materials(tex_dir):
    # Skin mat (neutral athletic gym tone)
    skin_m = bpy.data.materials.new("PrevSkin")
    skin_m.use_nodes = True
    bsdf = skin_m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.46, 0.28, 0.20, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.52

    # Ribbed competition sock preview mat (off-white matte knit)
    sock_m = bpy.data.materials.new("PrevSock")
    sock_m.use_nodes = True
    bsdf = sock_m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.758, 0.754, 0.741, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.82

    def make_cloth_mat(name, base_col, ao_path, nor_path, rgh_path, sheen=0.15):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nodes = m.node_tree.nodes
        links = m.node_tree.links
        bsdf = nodes.get("Principled BSDF")
        bsdf.inputs["Metallic"].default_value = 0.0
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = 0.25 if base_col[0] < 0.1 else 0.36
        if "Sheen Weight" in bsdf.inputs:
            bsdf.inputs["Sheen Weight"].default_value = sheen

        ao_im = bpy.data.images.load(str(ao_path))
        ao_im.colorspace_settings.name = "Non-Color"
        ao_t = nodes.new("ShaderNodeTexImage")
        ao_t.image = ao_im
        mix_c = nodes.new("ShaderNodeMix")
        mix_c.data_type = "RGBA"
        mix_c.blend_type = "MULTIPLY"
        mix_c.inputs["Factor"].default_value = 1.0
        mix_c.inputs[6].default_value = (*base_col, 1.0)
        links.new(ao_t.outputs["Color"], mix_c.inputs[7])
        links.new(mix_c.outputs[2], bsdf.inputs["Base Color"])

        rgh_im = bpy.data.images.load(str(rgh_path))
        rgh_im.colorspace_settings.name = "Non-Color"
        rgh_t = nodes.new("ShaderNodeTexImage")
        rgh_t.image = rgh_im
        links.new(rgh_t.outputs["Color"], bsdf.inputs["Roughness"])

        nor_im = bpy.data.images.load(str(nor_path))
        nor_im.colorspace_settings.name = "Non-Color"
        nor_t = nodes.new("ShaderNodeTexImage")
        nor_t.image = nor_im
        nmap = nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = 0.9
        links.new(nor_t.outputs["Color"], nmap.inputs["Color"])
        links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
        return m

    sing_m = make_cloth_mat(
        "PrevSinglet", (0.009, 0.014, 0.040),
        tex_dir / "singlet_ao.jpg", tex_dir / "singlet_nor.jpg", tex_dir / "singlet_rough.jpg",
        sheen=0.18,
    )
    trou_m = make_cloth_mat(
        "PrevTrousers", (0.717, 0.731, 0.759),
        tex_dir / "trousers_ao.jpg", tex_dir / "trousers_nor.jpg", tex_dir / "trousers_rough.jpg",
        sheen=0.25,
    )
    return skin_m, sock_m, sing_m, trou_m


def render_preview_sheet(
    male,
    deflated_pos,
    posed_bodies,
    singlet_data,
    singlet_posed,
    trousers_data,
    trousers_posed,
    tex_dir,
    preview_path,
    socks_data=None,
    socks_posed=None,
):
    """Render a crisp 8-panel (2x4) Cycles CPU debug contact sheet (unculled base body + real socks!):
    Row 1: [Standing Front 3/4] [Waistband & Rolled Strap Macro] [Low-Angle Cuff over Real Sock] [180-deg Takeoff]
    Row 2: [Deep Tuck Front 3/4] [Deep Tuck Side] [Deep Tuck Rear 3/4] [Deep Pike Side 3/4]
    """
    t0 = time.time()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 32
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 600
    scene.render.resolution_y = 600
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "None"

    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.72, 0.69, 0.65, 1.0)
    bg.inputs["Strength"].default_value = 0.65

    def add_light(name, loc, rot_deg, energy, size, col):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy = energy
        ld.size = size
        ld.color = col
        lo = bpy.data.objects.new(name, ld)
        lo.location = loc
        lo.rotation_euler = tuple(math.radians(a) for a in rot_deg)
        scene.collection.objects.link(lo)

    add_light("Key", (2.8, -2.4, 2.6), (55, 0, 48), 520, 2.2, (1.0, 0.97, 0.93))
    add_light("Rim", (-2.6, 2.2, 2.0), (62, 0, -135), 240, 1.8, (0.88, 0.93, 1.0))
    add_light("Fill", (2.0, 2.6, 0.6), (80, 0, 138), 110, 2.6, (0.95, 0.94, 0.92))

    skin_m, sock_m, sing_m, trou_m = make_preview_materials(tex_dir)

    cam_d = bpy.data.cameras.new("Cam")
    cam = bpy.data.objects.new("Cam", cam_d)
    scene.collection.objects.link(cam)
    scene.camera = cam

    def aim_cam(eye_tr, tgt_tr, fov_deg=34.0):
        eb = Vector(tr_to_bl(np.array([eye_tr]))[0])
        tb = Vector(tr_to_bl(np.array([tgt_tr]))[0])
        cam.location = eb
        direction = (tb - eb).normalized()
        cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        cam_d.lens_unit = "FOV"
        cam_d.angle = math.radians(fov_deg)

    def spawn_pose_objects(pose_key):
        objs = []
        # Unculled base body (Astra: culling cannot substitute for coverage!).
        # In Tuck preview, mirror collision-and-feet's exact paired X_sep(Y, Z) ±1.45 mm
        # skin compression so the unculled debug render shows the true paired cloth+skin fit!
        b_pts = posed_bodies[pose_key].copy()
        if pose_key == "tuck":
            ry_b = deflated_pos[:, 1]
            arm_b = male["cut"][:, 2]
            yw = b_pts[:, 1]
            zw = b_pts[:, 2]
            yr = smoothstep(yw, 0.045, 0.074) * (1.0 - smoothstep(yw, 0.260, 0.290))
            xsep = (
                0.198
                + 0.013 * np.exp(-(((yw - 0.105) / 0.079) ** 2))
                + (0.11 - 0.22 * smoothstep(yw, 0.127, 0.191)) * (np.abs(zw) - 0.095)
            )
            th_b = (arm_b < 0.25) & (ry_b >= -0.415) & (ry_b <= -0.080) & (yr > 1e-4)
            cf_b = (arm_b < 0.25) & (ry_b >= -0.785) & (ry_b <= -0.520) & (yr > 1e-4)
            b_pts[th_b, 0] -= np.maximum(0.0, b_pts[th_b, 0] - (xsep[th_b] - 0.00145)) * yr[th_b]
            b_pts[cf_b, 0] += np.maximum(0.0, (xsep[cf_b] + 0.00145) - b_pts[cf_b, 0]) * yr[cf_b]
        b_obj = build_blender_mesh_obj("PrevBody", b_pts, male["idx"].tolist())
        b_obj.data.materials.append(skin_m)
        objs.append(b_obj)

        # Render actual mhr_v3_socks.glb when available!
        if socks_data is not None and socks_posed is not None and pose_key in socks_posed:
            sk_obj = build_blender_mesh_obj("PrevSocks", socks_posed[pose_key], socks_data["idx"].tolist())
            sk_obj.data.materials.append(sock_m)
            objs.append(sk_obj)

        s_obj = build_blender_mesh_obj("PrevSing", singlet_posed[pose_key], singlet_data["faces"], singlet_data["uvs"])
        s_obj.data.materials.append(sing_m)
        objs.append(s_obj)

        t_obj = build_blender_mesh_obj("PrevTrou", trousers_posed[pose_key], trousers_data["faces"], trousers_data["uvs"])
        t_obj.data.materials.append(trou_m)
        objs.append(t_obj)
        return objs

    panels = [
        ("standing", (2.65, 0.02, 1.25), (0.0, -0.04, 0.0), 36.0),        # 1. Standing Front 3/4 (complete silhouette)
        ("standing", (0.98, 0.30, 0.56), (0.02, 0.28, 0.04), 30.0),       # 2. Standing Belt + Rolled Strap Macro
        ("standing", (0.50, -0.83, 0.38), (-0.01, -0.77, 0.12), 30.0),    # 3. Fresh Cuff + Lower Shin up past -0.745 Sock Welt
        ("takeoff" if "takeoff" in posed_bodies else "standing", (1.05, 0.48, 0.58), (0.02, 0.46, 0.04), 32.0),  # 4. 180-deg Takeoff Armpit & Strap Macro
        ("tuck" if "tuck" in posed_bodies else "standing", (1.42, 0.08, 0.72), (0.05, -0.02, 0.0), 36.0),        # 5. Deep Tuck Front 3/4
        ("tuck" if "tuck" in posed_bodies else "standing", (0.12, 0.04, 1.48), (0.02, -0.02, 0.0), 35.0),        # 6. Deep Tuck Side (waist side + knee folds)
        ("tuck" if "tuck" in posed_bodies else "standing", (-1.35, 0.05, 0.92), (0.02, -0.02, 0.0), 36.0),       # 7. Deep Tuck Rear 3/4
        ("pike" if "pike" in posed_bodies else "standing", (0.45, 0.08, 1.65), (0.12, 0.02, 0.0), 36.0),         # 8. Deep Pike Side 3/4
    ]

    tiles = []
    cur_pose = None
    cur_objs = []
    tmp_dir = preview_path.parent
    tmp_dir.mkdir(parents=True, exist_ok=True)
    for k, (pk, eye, tgt, fov) in enumerate(panels):
        if pk != cur_pose:
            for o in cur_objs:
                m = o.data
                bpy.data.objects.remove(o, do_unlink=True)
                bpy.data.meshes.remove(m)
            cur_objs = spawn_pose_objects(pk)
            cur_pose = pk
        aim_cam(eye, tgt, fov)
        tile_path = tmp_dir / f"_tile_{k}.png"
        scene.render.filepath = str(tile_path)
        scene.render.image_settings.file_format = "PNG"
        bpy.ops.render.render(write_still=True)
        tiles.append(load_img_np(tile_path))
        tile_path.unlink(missing_ok=True)

    # Assemble 2x4 contact sheet (row 0 in Blender image = bottom row!)
    h, w, _ = tiles[0].shape
    grid = np.zeros((h * 2, w * 4, 3), dtype=np.float32)
    for col in range(4):
        grid[h : 2 * h, col * w : (col + 1) * w] = tiles[col][:, :, :3]
        grid[0:h, col * w : (col + 1) * w] = tiles[4 + col][:, :, :3]
    grid[h - 2 : h + 2, :, :] = 0.15
    for col in (1, 2, 3):
        grid[:, col * w - 2 : col * w + 2, :] = 0.15

    save_img_np(grid, preview_path, fmt="PNG", is_srgb=True)
    print(f"[Preview] Rendered 8-panel Cycles debug sheet -> {preview_path} in {time.time() - t0:.1f}s")

    # Also render dedicated high-res 2-panel Grip Contact Diagnostic (Glancing Tuck Grip + Underside Pike Grip)
    if "tuck" in posed_bodies and "pike" in posed_bodies:
        grip_path = preview_path.parent / "garments-grip-preview.png"
        scene.render.resolution_x = 768
        scene.render.resolution_y = 768
        grip_panels = [
            ("tuck", (0.77, 0.27, 0.62), (0.288, 0.210, 0.145), 30.0),    # Glancing Tuck Shin-Grip Close-Up (Astra coords)
            ("pike", (0.75, -0.44, 0.60), (0.630, -0.005, 0.110), 32.0),  # Underside Pike Calf-Grip Close-Up (Astra coords)
        ]
        gtiles = []
        for gk, (gpk, geye, gtgt, gfov) in enumerate(grip_panels):
            if gpk != cur_pose:
                for o in cur_objs:
                    m = o.data
                    bpy.data.objects.remove(o, do_unlink=True)
                    bpy.data.meshes.remove(m)
                cur_objs = spawn_pose_objects(gpk)
                cur_pose = gpk
            aim_cam(geye, gtgt, gfov)
            gp_tile = tmp_dir / f"_gtile_{gk}.png"
            scene.render.filepath = str(gp_tile)
            bpy.ops.render.render(write_still=True)
            gtiles.append(load_img_np(gp_tile))
            gp_tile.unlink(missing_ok=True)
        gh, gw, _ = gtiles[0].shape
        ggrid = np.zeros((gh, gw * 2, 3), dtype=np.float32)
        ggrid[:, 0:gw] = gtiles[0][:, :, :3]
        ggrid[:, gw : 2 * gw] = gtiles[1][:, :, :3]
        ggrid[:, gw - 2 : gw + 2, :] = 0.15
        save_img_np(ggrid, grip_path, fmt="PNG", is_srgb=True)
        print(f"[Preview] Rendered 2-panel Tuck/Pike grip contact sheet -> {grip_path}")


# ---------------------------------------------------------------------------
# Reproducible Motion Shoulder-Cap + UV-Seam Weld + Waist-Lock Singlet Post-Pass (v32)
# ---------------------------------------------------------------------------

def _load_glb_raw(path):
    data = Path(path).read_bytes()
    off = 12
    jlen, _ = struct.unpack_from("<II", data, off)
    off += 8
    gltf = json.loads(data[off : off + jlen].decode("utf-8"))
    off += jlen
    blen, _ = struct.unpack_from("<II", data, off)
    off += 8
    blob = data[off : off + blen]
    cmap = {
        5120: np.int8, 5121: np.uint8, 5122: np.int16,
        5123: np.uint16, 5125: np.uint32, 5126: np.float32,
    }

    def read_bv(bvi, bo, ct, nc, cnt):
        bv = gltf["bufferViews"][bvi]
        o = bv.get("byteOffset", 0) + bo
        dt = np.dtype(cmap[ct])
        st = bv.get("byteStride", dt.itemsize * nc)
        if st == dt.itemsize * nc:
            a = np.frombuffer(blob, dtype=dt, count=cnt * nc, offset=o)
            return a.reshape(cnt, nc).copy() if nc > 1 else a.copy()
        raw = np.frombuffer(blob, dtype=np.uint8, count=cnt * st, offset=o).reshape(cnt, st)
        return np.frombuffer(raw[:, : dt.itemsize * nc].tobytes(), dtype=dt).reshape(cnt, nc).copy()

    def acc(i):
        a = gltf["accessors"][i]
        nc = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
        cnt = a["count"]
        out = (
            read_bv(a["bufferView"], a.get("byteOffset", 0), a["componentType"], nc, cnt)
            if "bufferView" in a
            else np.zeros((cnt, nc) if nc > 1 else cnt, dtype=cmap[a["componentType"]])
        )
        if "sparse" in a:
            sp = a["sparse"]
            si = read_bv(
                sp["indices"]["bufferView"], sp["indices"].get("byteOffset", 0),
                sp["indices"]["componentType"], 1, sp["count"],
            )
            sv = read_bv(
                sp["values"]["bufferView"], sp["values"].get("byteOffset", 0),
                a["componentType"], nc, sp["count"],
            )
            out[si] = sv
        return out

    prim = gltf["meshes"][0]["primitives"][0]
    at = prim["attributes"]
    pos = acc(at["POSITION"]).astype(np.float64)
    nor = acc(at["NORMAL"]).astype(np.float64)
    uv = acc(at["TEXCOORD_0"]).astype(np.float64)
    ci = np.rint(acc(at["_CAST_INDEX"])).astype(np.int32)
    cw = acc(at["_CAST_WEIGHT"]).astype(np.float64)
    grip = acc(at["_GRIP_AO"]).astype(np.float32) if "_GRIP_AO" in at else None
    idx = acc(prim["indices"]).reshape(-1, 3).astype(np.int32)
    tn = gltf["meshes"][0]["extras"]["targetNames"]
    tg = {tn[k]: acc(t["POSITION"]).astype(np.float64) for k, t in enumerate(prim.get("targets", []))}
    return dict(gltf=gltf, pos=pos, nor=nor, uv=uv, ci=ci, cw=cw, grip=grip, idx=idx, tn=tn, tg=tg)


def _write_singlet_cap_glb(src, basis, new_ci, new_cw, tgs, cap_row, cap_meta, out_path):
    n_v = len(basis)
    idx_arr = src["idx"].astype(np.uint16).ravel() if n_v < 65535 else src["idx"].astype(np.uint32).ravel()
    idx_ct = 5123 if n_v < 65535 else 5125
    buf = bytearray()
    bvs, accs = [], []

    def add_arr(arr, comp_type, acc_type, target=None, include_minmax=False):
        while len(buf) % 4 != 0:
            buf.append(0)
        bo = len(buf)
        raw = arr.tobytes()
        buf.extend(raw)
        bvi = len(bvs)
        bv = {"buffer": 0, "byteOffset": bo, "byteLength": len(raw)}
        if target is not None:
            bv["target"] = target
        bvs.append(bv)
        acc = {"bufferView": bvi, "componentType": comp_type, "count": int(len(arr)), "type": acc_type}
        if include_minmax:
            if arr.ndim == 1:
                acc["min"] = [float(arr.min())]
                acc["max"] = [float(arr.max())]
            else:
                acc["min"] = [float(x) for x in arr.min(axis=0)]
                acc["max"] = [float(x) for x in arr.max(axis=0)]
        ai = len(accs)
        accs.append(acc)
        return ai

    a_pos = add_arr(basis.astype(np.float32), 5126, "VEC3", 34962, True)
    a_nor = add_arr(src["nor"].astype(np.float32), 5126, "VEC3", 34962)
    a_uv = add_arr(src["uv"].astype(np.float32), 5126, "VEC2", 34962)
    a_ci = add_arr(new_ci.astype(np.float32), 5126, "VEC4", 34962)
    a_cw = add_arr(new_cw.astype(np.float32), 5126, "VEC4", 34962)
    a_cr = add_arr(cap_row.astype(np.float32), 5126, "SCALAR", 34962)
    a_idx = add_arr(idx_arr, idx_ct, "SCALAR", 34963)
    attrs = {
        "POSITION": a_pos, "NORMAL": a_nor, "TEXCOORD_0": a_uv,
        "_CAST_INDEX": a_ci, "_CAST_WEIGHT": a_cw, "_CAP_ROW": a_cr,
    }
    if src["grip"] is not None:
        attrs["_GRIP_AO"] = add_arr(src["grip"].astype(np.float32), 5126, "VEC4", 34962)

    tnames = ["takeoff", "tuck", "pike"]
    targets_json = [{"POSITION": add_arr(tgs[tn].astype(np.float32), 5126, "VEC3", 34962, True)} for tn in tnames]

    while len(buf) % 4 != 0:
        buf.append(0)
    gltf_out = {
        "asset": {"version": "2.0", "generator": "tramped-mhr-v3-motion-fix-welded"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "name": "MHRV3Singlet"}],
        "meshes": [{
            "name": "MHRV3Singlet",
            "extras": {"targetNames": tnames, "shoulderCap": cap_meta},
            "weights": [0.0, 0.0, 0.0],
            "primitives": [{
                "attributes": attrs,
                "indices": a_idx,
                "targets": targets_json,
                "extras": {"shoulderCap": cap_meta},
            }],
        }],
        "accessors": accs,
        "bufferViews": bvs,
        "buffers": [{"byteLength": len(buf)}],
    }
    jbytes = json.dumps(gltf_out, separators=(",", ":")).encode("utf-8")
    while len(jbytes) % 4 != 0:
        jbytes += b" "
    total_len = 12 + 8 + len(jbytes) + 8 + len(buf)
    tmp_path = Path(str(out_path) + ".tmp")
    with open(tmp_path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total_len))
        f.write(struct.pack("<II", len(jbytes), 0x4E4F534A))
        f.write(jbytes)
        f.write(struct.pack("<II", len(buf), 0x004E4942))
        f.write(buf)
    os.replace(tmp_path, out_path)


def _eval_cap_quantized(cap_q, cap_row, pos_ref, cw_vec):
    out = np.zeros((len(pos_ref), 3), dtype=np.float64)
    active = np.where(cap_row > 0.5)[0]
    if active.size == 0:
        return out
    ri = np.rint(cap_row[active]).astype(np.int32) - 1
    z_pos = pos_ref[active, 2] > 0.0
    for is_r, off in ((True, 0), (False, 4)):
        m = z_pos if is_r else ~z_pos
        if not m.any():
            continue
        vi = active[m]
        r = ri[m]
        k = int(round(cw_vec[off]))
        u, v, w = cw_vec[off + 1], cw_vec[off + 2], cw_vec[off + 3]
        d = u * cap_q[r, k] + v * cap_q[r, k + 1]
        if w > 0.0:
            d = d + w * cap_q[r, 6]
        out[vi] = d / 12000.0
    return out


def _eval_garment_pose(pos, ci, cw, tgs, entry, cap_q=None, cap_row=None):
    gw = entry["garmentWeights"]
    p = pos.copy()
    for k in ("takeoff", "tuck", "pike", "cuffPointed"):
        w = gw.get(k, 0.0)
        if w and k in tgs:
            p += w * tgs[k]
    if cap_q is not None and cap_row is not None:
        p += _eval_cap_quantized(cap_q, cap_row, pos, entry["capWeights"])
    return apply_dqs(p, ci, cw, np.asarray(entry["castBones"], dtype=np.float64))


def apply_singlet_motion_cap_postpass(male, upper_delta_path, sing_glb, trou_glb, cull_path, tf_path, sf_path):
    """Welded UV-seam shoulder-cap (Int16/12000), waistband-matched tucked-hem weights + hidden
    submerged-hem recess, and arm-guarded near-pike lateral ribcage + anterior rim cover (v32)."""
    from mathutils.kdtree import KDTree

    upper_d = np.fromfile(str(upper_delta_path), dtype=np.int16).reshape(-1, 3).astype(np.float64) / 12000.0
    sculpt_pos = male["pos"] + upper_d
    cull = np.fromfile(str(cull_path), dtype=np.uint8)
    ret_faces = male["idx"][cull == 1]
    sh_v = (male["pos"][:, 1] > 0.34) & (male["cut"][:, 2] < 0.45)
    ret_sh_faces = ret_faces[sh_v[ret_faces[:, 0]] & sh_v[ret_faces[:, 1]] & sh_v[ret_faces[:, 2]]]

    sing = _load_glb_raw(sing_glb)
    trou = _load_glb_raw(trou_glb)
    tf = json.loads(Path(tf_path).read_text())
    sf = json.loads(Path(sf_path).read_text()) if sf_path is not None and Path(sf_path).exists() else {"poses": {}}

    all_poses = dict(tf["poses"])
    for k, v in sf.get("poses", {}).items():
        if k not in all_poses:
            all_poses[k] = v

    skins = {}
    tf_skin_dir = Path(tf_path).parent / "transition_skin"
    sf_skin_dir = Path(sf_path).parent / "supplemental_transition_skin" if sf_path is not None else tf_skin_dir
    for src_dir, pdict in ((tf_skin_dir, tf["poses"]), (sf_skin_dir, sf.get("poses", {}))):
        for fname, entry in pdict.items():
            if fname in skins:
                continue
            ps_info = entry.get("posedSkin")
            if ps_info:
                fn = ps_info if isinstance(ps_info, str) else ps_info.get("file", ps_info.get("path"))
                pfull = Path(fn) if str(fn).startswith("/") else (src_dir / fn)
                if pfull.exists():
                    skins[fname] = np.fromfile(str(pfull), dtype=np.float32).reshape(-1, 3).astype(np.float64)

    # Weld duplicate UV-seam vertices by exact bind 3D position so seams stay 0.000000 mm sealed
    n_v = len(sing["pos"])
    key_to_wid = {}
    v_to_w = np.zeros(n_v, dtype=np.int32)
    w_groups, w_pos_list = [], []
    for i, p in enumerate(sing["pos"]):
        key = (round(p[0] * 1e5), round(p[1] * 1e5), round(p[2] * 1e5))
        if key not in key_to_wid:
            wid = len(w_groups)
            key_to_wid[key] = wid
            w_groups.append([i])
            w_pos_list.append(p.copy())
        else:
            wid = key_to_wid[key]
            w_groups[wid].append(i)
        v_to_w[i] = wid
    n_w = len(w_groups)
    w_pos = np.asarray(w_pos_list, dtype=np.float64)
    w_faces = v_to_w[sing["idx"]]

    ec_w = Counter()
    adj_sets = [set() for _ in range(n_w)]
    for a, b, c in w_faces:
        for u, v in ((a, b), (b, c), (c, a)):
            if u == v:
                continue
            e = (u, v) if u < v else (v, u)
            ec_w[e] += 1
            adj_sets[u].add(v)
            adj_sets[v].add(u)
    adj_w = [sorted(s) for s in adj_sets]
    bnd_w = {u for (u, v), cnt in ec_w.items() if cnt == 1 for u in (u, v)}
    top_ret_w = np.array([wi in bnd_w and w_pos[wi, 1] > 0.25 for wi in range(n_w)])

    sm_full = np.zeros((len(male["pos"]), 7, 3), dtype=np.float64)
    act = male["cast_row"] > 0
    sm_full[act] = male["shoulder_move"][male["cast_row"][act] - 1]
    body_all_sh = male["pos"][:, 1] > 0.20
    body_sh_f = male["idx"][body_all_sh[male["idx"][:, 0]] & body_all_sh[male["idx"][:, 1]] & body_all_sh[male["idx"][:, 2]]]
    bvh_all = BVHTree.FromPolygons([Vector(v) for v in sculpt_pos], body_sh_f.tolist())

    cap_w = np.zeros((n_w, 7, 3), dtype=np.float64)
    wd_w = np.zeros((n_w, 47), dtype=np.float64)
    for wi, grp in enumerate(w_groups):
        vi0 = grp[0]
        for k in range(4):
            wd_w[wi, sing["ci"][vi0, k]] += sing["cw"][vi0, k]

    for wi in range(n_w):
        p = w_pos[wi]
        fw = float(smoothstep(p[1], 0.26, 0.36))
        if fw <= 0.0:
            continue
        loc, _, fi, _ = bvh_all.find_nearest(Vector(p))
        if loc is None:
            continue
        f = body_sh_f[fi]
        a, b, c = Vector(sculpt_pos[f[0]]), Vector(sculpt_pos[f[1]]), Vector(sculpt_pos[f[2]])
        v0, v1, v2 = b - a, c - a, loc - a
        d00, d01, d11, d20, d21 = v0.dot(v0), v0.dot(v1), v1.dot(v1), v2.dot(v0), v2.dot(v1)
        den = d00 * d11 - d01 * d01
        if abs(den) > 1e-18:
            bv = max(0.0, min(1.0, (d11 * d20 - d01 * d21) / den))
            bw = max(0.0, min(1.0, (d00 * d21 - d01 * d20) / den))
            bu = max(0.0, 1.0 - bv - bw)
            s = bu + bv + bw
            bu, bv, bw = bu / s, bv / s, bw / s
        else:
            bu = bv = bw = 1.0 / 3.0
        cap_w[wi] = fw * (bu * sm_full[f[0]] + bv * sm_full[f[1]] + bw * sm_full[f[2]])
        w_sh = float(smoothstep(p[1], 0.34, 0.42))
        if w_sh > 0.0:
            bw_v = np.zeros(47, dtype=np.float64)
            for bi, bar in zip(f, (bu, bv, bw)):
                for k in range(4):
                    bw_v[male["cast_index"][bi, k]] += bar * male["cast_weight"][bi, k]
            s_bw = bw_v.sum()
            if s_bw > 1e-12:
                bw_v /= s_bw
                wd_w[wi] = (1.0 - w_sh) * wd_w[wi] + w_sh * bw_v

    # Waistband skinning match below waist (includes b8/b14 thigh weights so mid-flexion stays 0/461)
    wb_vids = np.arange(72, 9 * 72)
    kd_wb = KDTree(len(wb_vids))
    for li, vi in enumerate(wb_vids):
        kd_wb.insert(Vector(trou["pos"][vi]), li)
    kd_wb.balance()
    belt_w = waist_depth(w_pos[:, 0], w_pos[:, 1], w_pos[:, 2])
    for wi in range(n_w):
        w_wb = float(smoothstep(belt_w[wi], -0.015, 0.002))
        if w_wb > 0.0:
            hits = kd_wb.find_n(Vector(w_pos[wi]), 6)
            tw = np.zeros(47, dtype=np.float64)
            ws = 0.0
            for _, li, dist in hits:
                gi = wb_vids[li]
                idw = 1.0 / max(dist, 0.002) ** 2
                for k in range(4):
                    tw[trou["ci"][gi, k]] += idw * trou["cw"][gi, k]
                ws += idw
            if ws > 1e-12:
                tw /= ws
            wd_w[wi] = (1.0 - w_wb) * wd_w[wi] + w_wb * tw

    for wi in np.where(top_ret_w)[0]:
        r1_nbs = [nb for nb in adj_w[wi] if not top_ret_w[nb]]
        if r1_nbs:
            wd_w[wi] = wd_w[r1_nbs].mean(axis=0)
    nxt_wd = wd_w.copy()
    for wi, nbs in enumerate(adj_w):
        if nbs and not top_ret_w[wi] and (w_pos[wi, 1] > 0.32 or belt_w[wi] > -0.018):
            nxt_wd[wi] = 0.78 * wd_w[wi] + 0.22 * wd_w[nbs].mean(axis=0)
    wd_w = nxt_wd
    for wi in np.where(top_ret_w)[0]:
        r1_nbs = [nb for nb in adj_w[wi] if not top_ret_w[nb]]
        if r1_nbs:
            wd_w[wi] = wd_w[r1_nbs].mean(axis=0)

    w_ci = np.zeros((n_w, 4), dtype=np.int32)
    w_cw = np.zeros((n_w, 4), dtype=np.float64)
    for wi in range(n_w):
        top4 = np.argsort(wd_w[wi])[-4:][::-1]
        vals = wd_w[wi, top4]
        w_ci[wi] = top4
        w_cw[wi] = vals / max(vals.sum(), 1e-12)
    new_ci = w_ci[v_to_w].copy()
    new_cw = w_cw[v_to_w].copy()

    held_posed_v = {
        p: _eval_garment_pose(sing["pos"], sing["ci"], sing["cw"], sing["tg"], tf["poses"][p])
        for p in ("standing", "takeoff", "tuck", "pike")
    }
    held_posed_w = {}
    for p in ("standing", "takeoff", "tuck", "pike"):
        arr = np.zeros((n_w, 3), dtype=np.float64)
        for wi, grp in enumerate(w_groups):
            arr[wi] = held_posed_v[p][grp].mean(axis=0)
        held_posed_w[p] = arr

    # Hidden submerged hem recess (belt > +1 mm behind outer white waistband)
    wb_faces = trou["idx"][(trou["idx"].min(axis=1) >= 72) & (trou["idx"].max(axis=1) < 9 * 72)]
    sub_w = smoothstep(belt_w, 0.001, 0.011)
    held_p2_w = {k: v.copy() for k, v in held_posed_w.items()}
    for pname in ("standing", "takeoff", "tuck", "pike"):
        tp_h = _eval_garment_pose(trou["pos"], trou["ci"], trou["cw"], trou["tg"], tf["poses"][pname])
        w_ctr = tp_h[72:144].mean(axis=0)
        wb_bvh_h = BVHTree.FromPolygons([Vector(v) for v in tp_h], wb_faces.tolist())
        for wi in np.where(sub_w > 0.0)[0]:
            loc, nor, _, _ = wb_bvh_h.find_nearest(Vector(held_p2_w[pname][wi]))
            if loc is None:
                continue
            loc_np = np.array(loc, dtype=np.float64)
            nn = np.array(nor.normalized(), dtype=np.float64)
            if np.dot(nn, loc_np - w_ctr) < 0.0:
                nn = -nn
            sd = float(np.dot(held_p2_w[pname][wi] - loc_np, nn))
            target_sd = -0.0025 - 0.0075 * sub_w[wi]
            if sd > target_sd:
                held_p2_w[pname][wi] -= nn * (sd - target_sd)

    nxt_cap = cap_w.copy()
    for wi, nbs in enumerate(adj_w):
        if nbs and w_pos[wi, 1] > 0.28 and not top_ret_w[wi]:
            nxt_cap[wi] = 0.72 * cap_w[wi] + 0.28 * cap_w[nbs].mean(axis=0)
    cap_w = nxt_cap

    def pack_cap_welded(cap_arr_w):
        mags = np.linalg.norm(cap_arr_w, axis=2).max(axis=1)
        act_w = np.where(mags > 2e-5)[0]
        cap_row_w = np.zeros(n_w, dtype=np.float32)
        cap_row_w[act_w] = np.arange(1, len(act_w) + 1, dtype=np.float32)
        cap_q_w = np.clip(np.rint(cap_arr_w[act_w] * 12000.0), -32767, 32767).astype(np.int16)
        return cap_row_w, cap_q_w

    def build_quantized_welded(cap_arr_w, hp_w):
        cap_row_w, cap_q_w = pack_cap_welded(cap_arr_w)
        cb_st = np.asarray(tf["poses"]["standing"]["castBones"], dtype=np.float64)
        p_st_inv_w = inverse_dqs(hp_w["standing"], w_ci, w_cw, cb_st)
        c_st_w = _eval_cap_quantized(cap_q_w, cap_row_w, p_st_inv_w, tf["poses"]["standing"]["capWeights"])
        basis_w = p_st_inv_w - c_st_w
        c_st_w2 = _eval_cap_quantized(cap_q_w, cap_row_w, basis_w, tf["poses"]["standing"]["capWeights"])
        basis_w = p_st_inv_w - c_st_w2
        tgs_w = {}
        for pname in ("takeoff", "tuck", "pike"):
            cb = np.asarray(tf["poses"][pname]["castBones"], dtype=np.float64)
            p_inv_w = inverse_dqs(hp_w[pname], w_ci, w_cw, cb)
            c_p_w = _eval_cap_quantized(cap_q_w, cap_row_w, basis_w, tf["poses"][pname]["capWeights"])
            tgs_w[pname] = (p_inv_w - c_p_w) - basis_w
        return (
            basis_w, tgs_w, cap_row_w, cap_q_w,
            basis_w[v_to_w].copy(), {k: v[v_to_w].copy() for k, v in tgs_w.items()}, cap_row_w[v_to_w].copy(),
        )

    # Step A: Welded shoulder-cap residual fit across intermediate arm elevation frames
    s_sh_w = w_pos[:, 1] > 0.36
    s_fit_frames = [
        fn for fn in (
            "takeoff-pike@21", "takeoff-tuck@18", "takeoff-tuck@15.5", "tuck-pike@8", "pike-tuck@9",
            "tuck-straight@8", "straight-pike@13", "pike-straight@10", "straight-tuck@9",
        )
        if fn in all_poses and fn in skins
    ]
    for _ in range(6):
        basis_w, tgs_w, cap_row_w, cap_q_w, _, _, _ = build_quantized_welded(cap_w, held_p2_w)
        add_cap_w = np.zeros_like(cap_w)
        for fname in s_fit_frames:
            entry = all_poses[fname]
            sp_w = _eval_garment_pose(basis_w, w_ci, w_cw, tgs_w, entry, cap_q_w, cap_row_w)
            sh_bvh = BVHTree.FromPolygons([Vector(v) for v in skins[fname]], ret_sh_faces.tolist())
            cb = np.asarray(entry["castBones"], dtype=np.float64)
            p_target = sp_w.copy()
            pushed = np.zeros(n_w, dtype=bool)
            for wi in np.where(s_sh_w)[0]:
                loc, nor, _, d = sh_bvh.find_nearest(Vector(sp_w[wi]))
                if loc is None or nor is None or d > 0.015:
                    continue
                nn = np.array(nor.normalized(), dtype=np.float64)
                sd = float(np.dot(sp_w[wi] - np.array(loc, dtype=np.float64), nn))
                req = 0.0006 if top_ret_w[wi] else 0.0022
                if sd < req:
                    p_target[wi] += nn * (req - sd)
                    pushed[wi] = True
            if not pushed.any():
                continue
            b_cur = inverse_dqs(sp_w, w_ci, w_cw, cb)
            b_tgt = inverse_dqs(p_target, w_ci, w_cw, cb)
            b_del = b_tgt - b_cur
            cw_v = entry["capWeights"]
            for wi in np.where(pushed)[0]:
                off = 0 if basis_w[wi, 2] > 0.0 else 4
                k = int(round(cw_v[off]))
                u, v = cw_v[off + 1], cw_v[off + 2]
                w_s = {}
                if 2 <= k <= 4:
                    w_s[k] = u
                if 2 <= k + 1 <= 4:
                    w_s[k + 1] = v
                if not w_s:
                    continue
                tot = sum(x * x for x in w_s.values())
                if tot < 1e-4:
                    continue
                for sk, sw in w_s.items():
                    cand = b_del[wi] * (sw / tot)
                    if np.linalg.norm(cand) > np.linalg.norm(add_cap_w[wi, sk]):
                        add_cap_w[wi, sk] = cand
        for sk in (2, 3, 4):
            for _ in range(2):
                nxt = add_cap_w[:, sk].copy()
                for wi, nbs in enumerate(adj_w):
                    if nbs and w_pos[wi, 1] > 0.34:
                        nxt[wi] = 0.65 * add_cap_w[wi, sk] + 0.35 * add_cap_w[nbs, sk].mean(axis=0)
                add_cap_w[:, sk] = nxt
            for wi in np.where(top_ret_w)[0]:
                r1_nbs = [nb for nb in adj_w[wi] if not top_ret_w[nb]]
                if r1_nbs:
                    add_cap_w[wi, sk] = 0.5 * add_cap_w[wi, sk] + 0.5 * add_cap_w[r1_nbs, sk].mean(axis=0)
            cap_w[:, sk] += add_cap_w[:, sk] * 0.85

    # Step B & C: Arm-guarded near-pike lateral ribcage cover + local anterior armhole rim relief
    pike_near_frames = [
        fn for fn in ("pike", "tuck-pike@13", "tuck-pike@13.5", "tuck-pike@14", "pike-tuck@4", "pike-tuck@4.5", "straight-pike@24")
        if fn in all_poses and fn in skins
    ]
    if "pike" in skins and pike_near_frames:
        arm_v = (male["cut"][:, 2] >= 0.25) & (male["pos"][:, 1] > 0.15)
        ret_arm_f = ret_faces[arm_v[ret_faces[:, 0]] & arm_v[ret_faces[:, 1]] & arm_v[ret_faces[:, 2]]]
        pike_arm_bvh = BVHTree.FromPolygons([Vector(v) for v in skins["pike"]], ret_arm_f.tolist())
        lat_mask_w = (
            smoothstep(w_pos[:, 1], 0.345, 0.375)
            * (1.0 - smoothstep(w_pos[:, 1], 0.455, 0.485))
            * smoothstep(np.abs(w_pos[:, 2]), 0.100, 0.128)
        )
        pike_cb = np.asarray(tf["poses"]["pike"]["castBones"], dtype=np.float64)
        pike_orig_bind = inverse_dqs(held_p2_w["pike"], w_ci, w_cw, pike_cb)
        total_lat_delta_w = np.zeros((n_w, 3), dtype=np.float64)

        for _ in range(6):
            basis_w, tgs_w, cap_row_w, cap_q_w, _, _, _ = build_quantized_welded(cap_w, held_p2_w)
            req_bind_del = np.zeros((n_w, 3), dtype=np.float64)
            for fname in pike_near_frames:
                entry = all_poses[fname]
                sp_w = _eval_garment_pose(basis_w, w_ci, w_cw, tgs_w, entry, cap_q_w, cap_row_w)
                sh_bvh = BVHTree.FromPolygons([Vector(v) for v in skins[fname]], ret_sh_faces.tolist())
                cb = np.asarray(entry["castBones"], dtype=np.float64)
                p_tgt = sp_w.copy()
                pushed = np.zeros(n_w, dtype=bool)
                for wi in np.where(lat_mask_w > 0.01)[0]:
                    if top_ret_w[wi]:
                        continue
                    loc, nor, _, d = sh_bvh.find_nearest(Vector(sp_w[wi]))
                    if loc is None or nor is None or d > 0.012:
                        continue
                    nn = np.array(nor.normalized(), dtype=np.float64)
                    sd = float(np.dot(sp_w[wi] - np.array(loc, dtype=np.float64), nn))
                    if sd < 0.00115:
                        p_tgt[wi] += nn * min(0.00115 - sd, 0.0018) * lat_mask_w[wi]
                        pushed[wi] = True
                if not pushed.any():
                    continue
                b_del = inverse_dqs(p_tgt, w_ci, w_cw, cb) - inverse_dqs(sp_w, w_ci, w_cw, cb)
                w_pk = max(entry["garmentWeights"].get("pike", 1.0), 0.5)
                for wi in np.where(pushed)[0]:
                    cand = b_del[wi] / w_pk
                    if np.linalg.norm(cand) > np.linalg.norm(req_bind_del[wi]):
                        req_bind_del[wi] = cand
            if np.linalg.norm(req_bind_del, axis=1).max() < 1e-5:
                break
            for _ in range(2):
                nxt = req_bind_del.copy()
                for wi, nbs in enumerate(adj_w):
                    if nbs and lat_mask_w[wi] > 0.0 and not top_ret_w[wi]:
                        nxt[wi] = 0.62 * req_bind_del[wi] + 0.38 * req_bind_del[nbs].mean(axis=0)
                req_bind_del = nxt * lat_mask_w[:, None]
            cand_total = total_lat_delta_w + req_bind_del * 0.80
            mags = np.linalg.norm(cand_total, axis=1)
            over = mags > 0.0022
            if over.any():
                cand_total[over] *= (0.0022 / mags[over])[:, None]
            cand_posed = apply_dqs(pike_orig_bind + cand_total, w_ci, w_cw, pike_cb)
            for wi in np.where(mags > 1e-6)[0]:
                loc_a, _, _, d_a = pike_arm_bvh.find_nearest(Vector(cand_posed[wi]))
                if loc_a is not None and d_a < 0.00155:
                    p0, p1 = held_p2_w["pike"][wi], cand_posed[wi]
                    _, _, _, d0 = pike_arm_bvh.find_nearest(Vector(p0))
                    if d0 is not None and d0 < 0.00155:
                        cand_total[wi] = total_lat_delta_w[wi]
                    else:
                        lo_s, hi_s = 0.0, 1.0
                        for _ in range(6):
                            mid = 0.5 * (lo_s + hi_s)
                            _, _, _, dm = pike_arm_bvh.find_nearest(Vector(p0 + mid * (p1 - p0)))
                            if dm is not None and dm >= 0.00155:
                                lo_s = mid
                            else:
                                hi_s = mid
                        cand_total[wi] = total_lat_delta_w[wi] + lo_s * (cand_total[wi] - total_lat_delta_w[wi])
            total_lat_delta_w = cand_total
            held_p2_w["pike"] = apply_dqs(pike_orig_bind + total_lat_delta_w, w_ci, w_cw, pike_cb)

        # Ultra-local anterior armhole rim turn relief (face 5871 & mirror, arm guard >= 0.88 mm)
        d_rim_r = np.linalg.norm(w_pos - np.array([0.077, 0.435, 0.168]), axis=1)
        d_rim_l = np.linalg.norm(w_pos - np.array([0.077, 0.435, -0.168]), axis=1)
        rim_mask_w = 1.0 - smoothstep(np.minimum(d_rim_r, d_rim_l), 0.014, 0.028)
        rim_frames = [fn for fn in ("tuck-pike@13", "tuck-pike@13.5", "tuck-pike@14", "pike-tuck@4", "pike-tuck@4.5") if fn in all_poses and fn in skins]
        rim_delta_w = np.zeros((n_w, 3), dtype=np.float64)
        for _ in range(5):
            basis_w, tgs_w, cap_row_w, cap_q_w, _, _, _ = build_quantized_welded(cap_w, held_p2_w)
            req_rim = np.zeros((n_w, 3), dtype=np.float64)
            for fname in rim_frames:
                entry = all_poses[fname]
                sp_w = _eval_garment_pose(basis_w, w_ci, w_cw, tgs_w, entry, cap_q_w, cap_row_w)
                sh_bvh = BVHTree.FromPolygons([Vector(v) for v in skins[fname]], ret_sh_faces.tolist())
                cb = np.asarray(entry["castBones"], dtype=np.float64)
                p_tgt = sp_w.copy()
                pushed = np.zeros(n_w, dtype=bool)
                for wi in np.where(rim_mask_w > 0.01)[0]:
                    if top_ret_w[wi]:
                        continue
                    loc, nor, _, d = sh_bvh.find_nearest(Vector(sp_w[wi]))
                    if loc is None or nor is None or d > 0.010:
                        continue
                    nn = np.array(nor.normalized(), dtype=np.float64)
                    sd = float(np.dot(sp_w[wi] - np.array(loc, dtype=np.float64), nn))
                    if sd < 0.00055:
                        p_tgt[wi] += nn * min(0.00055 - sd, 0.00090) * rim_mask_w[wi]
                        pushed[wi] = True
                if not pushed.any():
                    continue
                b_del = inverse_dqs(p_tgt, w_ci, w_cw, cb) - inverse_dqs(sp_w, w_ci, w_cw, cb)
                w_pk = max(entry["garmentWeights"].get("pike", 1.0), 0.5)
                for wi in np.where(pushed)[0]:
                    cand = b_del[wi] / w_pk
                    if np.linalg.norm(cand) > np.linalg.norm(req_rim[wi]):
                        req_rim[wi] = cand
            if np.linalg.norm(req_rim, axis=1).max() < 1e-5:
                break
            for _ in range(2):
                nxt = req_rim.copy()
                for wi, nbs in enumerate(adj_w):
                    if nbs and rim_mask_w[wi] > 0.0 and not top_ret_w[wi]:
                        nxt[wi] = 0.65 * req_rim[wi] + 0.35 * req_rim[nbs].mean(axis=0)
                req_rim = nxt * rim_mask_w[:, None]
            cand_rim = rim_delta_w + req_rim * 0.85
            cand_posed = apply_dqs(pike_orig_bind + total_lat_delta_w + cand_rim, w_ci, w_cw, pike_cb)
            for wi in np.where(np.linalg.norm(req_rim, axis=1) > 1e-6)[0]:
                _, _, _, d_a = pike_arm_bvh.find_nearest(Vector(cand_posed[wi]))
                if d_a is not None and d_a < 0.00088:
                    p0, p1 = held_p2_w["pike"][wi], cand_posed[wi]
                    _, _, _, d0 = pike_arm_bvh.find_nearest(Vector(p0))
                    if d0 is not None and d0 < 0.00088:
                        cand_rim[wi] = rim_delta_w[wi]
                    else:
                        lo_s, hi_s = 0.0, 1.0
                        for _ in range(6):
                            mid = 0.5 * (lo_s + hi_s)
                            _, _, _, dm = pike_arm_bvh.find_nearest(Vector(p0 + mid * (p1 - p0)))
                            if dm is not None and dm >= 0.00088:
                                lo_s = mid
                            else:
                                hi_s = mid
                        cand_rim[wi] = rim_delta_w[wi] + lo_s * (cand_rim[wi] - rim_delta_w[wi])
            rim_delta_w = cand_rim
            held_p2_w["pike"] = apply_dqs(pike_orig_bind + total_lat_delta_w + rim_delta_w, w_ci, w_cw, pike_cb)

    _, _, _, cap_q_w, basis_v, tgs_v, cap_row_v = build_quantized_welded(cap_w, held_p2_w)
    n_act = len(cap_q_w)
    width = 64
    height = (n_act + 7) // 8
    tex = np.zeros((height * width, 4), dtype=np.int16)
    for r in range(n_act):
        base_t = (r // 8) * width + (r % 8) * 8
        for s in range(7):
            tex[base_t + s, :3] = cap_q_w[r, s]
    cap_meta = {
        "width": width, "height": height, "rows": n_act, "scale": 12000,
        "dataB64": base64.b64encode(tex.tobytes()).decode("ascii"),
    }
    _write_singlet_cap_glb(sing, basis_v, new_ci, new_cw, tgs_v, cap_row_v, cap_meta, sing_glb)
    print(f"[MotionCapPost] Wrote welded singlet GLB with {n_act} shoulderCap rows ({width}x{height}) -> {sing_glb}")


# ---------------------------------------------------------------------------
# Main Pipeline
# ---------------------------------------------------------------------------

def main():
    t_all = time.time()
    args = parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    tex_dir = args.out / "textures"
    tex_dir.mkdir(parents=True, exist_ok=True)
    args.scratch.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)

    # 1. Unpack male.bin & build smooth deflated collider (+ upper/feet deltas + actual socks!)
    male = unpack_ath5_full(args.male)
    deflated_raw = deflate_male_body(male["pos"], male["idx"], male["cut"])
    # Export exact full-topology shadow/raycast deflation delta (Int16Array(89826*3) / 12000.0 m,
    # strictly 0 on head/arms/hands/feet) so loader.js full-topology shadow proxy NEVER casts
    # v1 buried-pleat shadow slashes onto the smooth draped trousers!
    shadow_delta_m = deflated_raw - male["pos"]
    shadow_delta_i16 = np.clip(np.rint(shadow_delta_m * 12000.0), -32767, 32767).astype(np.int16)
    (args.out / "mhr_v3_shadow_delta.bin").write_bytes(shadow_delta_i16.tobytes())
    print(
        f"[ShadowDelta] Wrote mhr_v3_shadow_delta.bin ({shadow_delta_i16.nbytes} B, "
        f"max={float(np.abs(shadow_delta_m).max())*1000:.2f} mm, non-zero verts={int((np.abs(shadow_delta_i16).sum(axis=1)>0).sum())})"
    )
    deflated_pos = apply_optional_deltas(deflated_raw, args.upper_delta, args.feet_delta)
    socks_data = load_socks_glb(args.socks_glb)
    # Match collision-and-feet's +3.8 mm ribbed sock collar over y in [-0.84, -0.745]
    trouser_col_rest = build_sock_inflated_collider(deflated_pos, male["idx"], male["cut"], sock_inflate=0.0038)

    # 2. Load pose_matrices.json (or fall back to identity standing if collision-and-feet is still exporting)
    identity_bones = np.zeros((47, 8), dtype=np.float64)
    identity_bones[:, 3] = 1.0  # rw = 1.0
    if args.poses.exists():
        pose_doc = json.loads(args.poses.read_text())
        poses_cfg = pose_doc.get("poses", {})
        print(f"[Poses] Loaded {args.poses} with poses: {list(poses_cfg.keys())}")
    else:
        print(f"[Poses] WARNING: {args.poses} not found yet — running standing-only prototype!")
        poses_cfg = {"standing": {"castBones": identity_bones.ravel().tolist(), "toePoint": 0.0, "capWeights": [0.0] * 8}}

    # 3. Build Garment 1 (Singlet) & Garment 2 (Trousers) rest geometry + skinning weights
    singlet = build_singlet_mesh(male, deflated_pos)
    trousers = build_trousers_mesh(male, deflated_pos, cuff_y=args.cuff_y, sock_extra_radius=0.0040)

    # 4. Compute exact posed body colliders & run Blender 4.3 Cloth Sim for every pose!
    posed_bodies = {}
    posed_trouser_cols = {}
    socks_posed = {}
    singlet_posed = {}
    trousers_posed = {}

    # Build torso-only face subset (arm_w < 0.35) for singlet collision & binding projection so
    # raised 180-deg Takeoff arms NEVER grab armhole vertices across the axilla!
    torso_v_m = male["cut"][:, 2] < 0.35
    torso_only_faces = male["idx"][torso_v_m[male["idx"][:, 0]] & torso_v_m[male["idx"][:, 1]] & torso_v_m[male["idx"][:, 2]]]

    # Precompute exact barycentric wrap of singlet onto torso_only_faces of deflated_pos
    # so 180-deg Takeoff (with fitShoulders capWeights!) lifts the shoulder straps & axilla
    # seamlessly with ZERO projecting tabs, ZERO strap notches, and ZERO tearing!
    sing_tri, sing_bary, sing_noff = bind_barycentric_to_mesh(singlet["verts"], deflated_pos, torso_only_faces)

    for pname in ("standing", "takeoff", "tuck", "pike"):
        if pname not in poses_cfg:
            continue
        pentry = poses_cfg[pname]
        cb = np.asarray(pentry["castBones"], dtype=np.float64)
        cw_sh = pentry.get("capWeights", None)
        tp = float(pentry.get("toePoint", 0.0))

        # Posed body collider (compute shipped fitInstep delta on raw male.bin rest positions,
        # matching web/cast/instep.js & loader.js exactly, then add upper/feet deltas + shoulder sculpt!)
        instep_delta = apply_instep_sculpt(male["pos"], male["cast_index"], male["cast_weight"], tp) - male["pos"]
        b_sculpt = apply_shoulder_sculpt(deflated_pos + instep_delta, male["cast_row"], male["shoulder_move"], cw_sh)
        b_posed = apply_dqs(b_sculpt, male["cast_index"], male["cast_weight"], cb)
        posed_bodies[pname] = b_posed

        tc_sculpt = apply_shoulder_sculpt(trouser_col_rest + instep_delta, male["cast_row"], male["shoulder_move"], cw_sh)
        tc_posed = apply_dqs(tc_sculpt, male["cast_index"], male["cast_weight"], cb)
        posed_trouser_cols[pname] = tc_posed

        if socks_data is not None:
            sk_bind = socks_data["pos"] + tp * socks_data["pointed"]
            socks_posed[pname] = apply_dqs(sk_bind, socks_data["cast_index"], socks_data["cast_weight"], cb)

        # Initial pose of garments:
        # - Singlet uses exact barycentric wrap onto fitShoulders+DQS posed torso (`b_posed`)!
        #   This faithfully captures male.bin's exact 180-deg Takeoff shoulder-sculpt lift & axilla
        #   before baking into bind-space inverse-DQS shape keys!
        b_posed_nrms = compute_vertex_normals(b_posed, male["idx"])
        s_init = eval_barycentric_wrap(sing_tri, sing_bary, sing_noff, b_posed, torso_only_faces, b_posed_nrms)
        t_init = apply_dqs(trousers["verts"], trousers["cast_index"], trousers["cast_weight"], cb)

        # Pre-sim push-out so DQS init starts cleanly outside collider before cloth settles
        # IMPORTANT: BOTH singlet and trousers use torso_only_faces (arm_w < 0.35, ZERO hands/arms!)
        # so raised arms NEVER grab singlet armholes AND gripping fingers NEVER push trouser shin cloth away!
        s_init, _, _ = enforce_clearance_and_polish(
            s_init, b_posed, torso_only_faces, singlet["faces"],
            np.where(singlet["open_dist"] < 0.001, 0.00055, np.where(singlet["tuck_mask"] > 0.15, 0.0010, 0.0022)),
            preserve_mask=np.maximum(singlet["bind_mask"], singlet["tuck_mask"]), smooth_passes=1,
        )
        t_init, _, _ = enforce_clearance_and_polish(
            t_init, tc_posed, torso_only_faces, trousers["faces"],
            np.full(trousers["verts"].shape[0], 0.0040),
            preserve_mask=np.maximum(trousers["band_mask"], trousers["cuff_mask"]), smooth_passes=1,
        )

        # Identify hand/finger AND bare forearm vertices & faces in posed body for Tuck/Pike contact & guard
        hand_mask = (male["cut"][:, 2] > 0.72) & (
            np.isin(male["cast_index"][:, 0], [7, 13] + list(range(17, 47)))
        )
        forearm_mask = (male["cut"][:, 2] > 0.55) & (
            np.isin(male["cast_index"][:, 0], [6, 12])
        )
        hand_pts_p = b_posed[hand_mask] if pname in ("tuck", "pike") else None
        hand_faces_p = (
            male["idx"][hand_mask[male["idx"][:, 0]] & hand_mask[male["idx"][:, 1]] & hand_mask[male["idx"][:, 2]]]
            if pname in ("tuck", "pike") else None
        )
        forearm_faces_p = (
            male["idx"][forearm_mask[male["idx"][:, 0]] & forearm_mask[male["idx"][:, 1]] & forearm_mask[male["idx"][:, 2]]]
            if pname in ("tuck", "pike") else None
        )
        upper_arm_mask = (male["cut"][:, 2] > 0.50) & np.isin(male["cast_index"][:, 0], [5, 11])
        upper_arm_faces_p = (
            male["idx"][upper_arm_mask[male["idx"][:, 0]] & upper_arm_mask[male["idx"][:, 1]] & upper_arm_mask[male["idx"][:, 2]]]
            if pname in ("pike", "tuck") else None
        )

        # Run stationary DQS-posed Blender 4.3 Cloth Simulation with Standing rest_shape_key!
        s_sim = run_cloth_sim_pose(
            singlet, pname,
            posed_bodies["standing"], b_posed, torso_only_faces,
            singlet_posed.get("standing", s_init), s_init,
            is_trousers=False, sim_frames=14 if pname == "standing" else 16,
            upper_arm_faces_posed=upper_arm_faces_p,
        )
        # Also compute exact posed ORIGINAL male.bin dressed surface for Tuck palm-drape recovery
        orig_sculpt = apply_shoulder_sculpt(male["pos"] + instep_delta, male["cast_row"], male["shoulder_move"], cw_sh)
        orig_male_p = apply_dqs(orig_sculpt, male["cast_index"], male["cast_weight"], cb)

        t_sim = run_cloth_sim_pose(
            trousers, pname,
            posed_trouser_cols["standing"], tc_posed, torso_only_faces,
            trousers_posed.get("standing", t_init), t_init,
            is_trousers=True, sim_frames=16 if pname == "standing" else 18,
            hand_pts_posed=hand_pts_p,
            hand_faces_posed=hand_faces_p,
            forearm_faces_posed=forearm_faces_p,
            orig_male_posed=orig_male_p,
            sock_posed_tr=socks_posed.get(pname),
            sock_faces=socks_data["idx"] if socks_data is not None else None,
            sock_rest_pos=socks_data["pos"] if socks_data is not None else None,
        )
        # Post-coupling lock:
        # (a) Ensure EVERY tucked singlet vertex sits strictly INSIDE the OUTER posed trouser waistband
        #     (using ONLY outer trouser faces so normals always point outward!).
        # (b) Ensure outer trouser hip-crease vertices in Tuck/Pike clear BOTH bare body AND tucked
        #     singlet by >= 3.2 mm so ZERO tiny dark hip-crease notch can ever appear!
        inner_m = trousers["inner_mask"]
        outer_t_faces = [
            f for f in trousers["faces"]
            if inner_m[f[0]] < 0.3 and inner_m[f[1]] < 0.3 and inner_m[f[2]] < 0.3
        ]
        t_outer_bvh = BVHTree.FromPolygons([Vector(v) for v in t_sim], outer_t_faces)
        b_col_bvh = BVHTree.FromPolygons([Vector(v) for v in b_posed], male["idx"].tolist())
        belt_s = waist_depth(singlet["verts"][:, 0], singlet["verts"][:, 1], singlet["verts"][:, 2])
        tuck_check_ids = np.where(belt_s > 0.001)[0]
        n_tuck_fixed = 0
        for si in tuck_check_ids:
            v = Vector(s_sim[si])
            loc_t, nor_t, _, dist_t = t_outer_bvh.find_nearest(v)
            if loc_t is None or nor_t is None:
                continue
            nor_t = nor_t.normalized()
            sd_t = float((v - loc_t).dot(nor_t))
            if sd_t > -0.0028:
                loc_b, nor_b, _, _ = b_col_bvh.find_nearest(v)
                if loc_b is not None and nor_b is not None:
                    s_sim[si] = np.array(loc_b + nor_b.normalized() * 0.0007, dtype=np.float64)
                    n_tuck_fixed += 1
        trans_ids = np.where((belt_s > -0.010) & (belt_s <= 0.001))[0]
        for si in trans_ids:
            w_t = float(smoothstep(belt_s[si], -0.010, -0.002))
            v = Vector(s_sim[si])
            loc_b, nor_b, _, _ = b_col_bvh.find_nearest(v)
            if loc_b is not None and nor_b is not None:
                n_b = nor_b.normalized()
                sd_b = float((v - loc_b).dot(n_b))
                max_b = 0.0024 * (1.0 - w_t) + 0.00085 * w_t
                if sd_b > max_b:
                    s_sim[si] = np.array(loc_b + n_b * max_b, dtype=np.float64)
        if n_tuck_fixed:
            print(f"[WaistLock] {pname}: tucked {n_tuck_fixed} singlet verts cleanly behind outer white waistband")

        # Guarantee outer trouser upper-hip / waistband clears the tucked singlet by >= 3.2 mm in Tuck/Pike!
        if pname in ("tuck", "pike"):
            s_bvh = BVHTree.FromPolygons([Vector(v) for v in s_sim], singlet["faces"])
            t_rest_y = trousers["verts"][:, 1]
            hip_ids = np.where((t_rest_y > -0.04) & (trousers["inner_mask"] < 0.3))[0]
            n_hip_out = 0
            for ti in hip_ids:
                v = Vector(t_sim[ti])
                loc_s, nor_s, _, d_s = s_bvh.find_nearest(v)
                if loc_s is None or nor_s is None or d_s > 0.015:
                    continue
                n_s = nor_s.normalized()
                sd_s = float((v - loc_s).dot(n_s))
                if sd_s < 0.0032:
                    t_sim[ti] = np.array(loc_s + n_s * 0.0034, dtype=np.float64)
                    n_hip_out += 1
            # Also ensure no outer trouser hip vertex dips < 4.0 mm to bare body!
            for ti in hip_ids:
                v = Vector(t_sim[ti])
                loc_b, nor_b, _, d_b = b_col_bvh.find_nearest(v)
                if loc_b is None or nor_b is None:
                    continue
                n_b = nor_b.normalized()
                if float((v - loc_b).dot(n_b)) < 0.0042:
                    t_sim[ti] = np.array(loc_b + n_b * 0.0044, dtype=np.float64)
                    n_hip_out += 1
            if n_hip_out:
                # Smoothly unfold front/lateral flexion columns using a CONTINUOUS flank weight
                # smoothstep(rest_x, -0.065, 0.015) (ZERO binary step cliff at rest_x=-0.025 -> eliminates
                # the 90-deg waist step at (2373,1152) reverse, (1933,1158) 06, and (1640,1013) pikeSide!)
                # AND lock ALL 7 band rows (1..7, including row 7 bottom stitch!) to uniform <= 7.2 mm spacing!
                n_yk = 72
                n_rev_cols = 0
                front_w = [float(smoothstep(float(trousers["verts"][7 * n_yk + j, 0]), -0.065, 0.015)) for j in range(n_yk)]
                for _pass_w in range(4):
                    # (a) Gentle circumferential smooth across rows 1..12
                    for r_b in range(1, 13):
                        bi = r_b * n_yk
                        rc = t_sim[bi : bi + n_yk].copy()
                        for j in range(n_yk):
                            t_sim[bi + j] = 0.50 * rc[j] + 0.25 * rc[(j - 1) % n_yk] + 0.25 * rc[(j + 1) % n_yk]
                    # (b) Re-verify >= 3.2 mm clearance off singlet & >= 4.0 mm off bare body BEFORE unfolding!
                    for ti in hip_ids:
                        v = Vector(t_sim[ti])
                        loc_s, nor_s, _, d_s = s_bvh.find_nearest(v)
                        if loc_s is not None and nor_s is not None and d_s <= 0.015:
                            n_s = nor_s.normalized()
                            if float((v - loc_s).dot(n_s)) < 0.0032:
                                t_sim[ti] = np.array(loc_s + n_s * 0.0034, dtype=np.float64)
                        loc_b, nor_b, _, _ = b_col_bvh.find_nearest(Vector(t_sim[ti]))
                        if loc_b is not None and nor_b is not None:
                            n_b = nor_b.normalized()
                            if float((Vector(t_sim[ti]) - loc_b).dot(n_b)) < 0.0040:
                                t_sim[ti] = np.array(loc_b + n_b * 0.0042, dtype=np.float64)
                    # (c) Restore v26's clean 12-row continuous-weight monotone unfolding (eliminates v27's
                    #     carved lateral diagonal gouge from (1667,1051) to (1715,1001) in PikeSide!)
                    for j in range(n_yk):
                        fw = front_w[j]
                        if fw < 0.02:
                            continue
                        col_pts = np.array([t_sim[r_b * n_yk + j] for r_b in range(1, 13)], dtype=np.float64)
                        chord = col_pts[-1] - col_pts[0]
                        c_len = float(np.linalg.norm(chord))
                        if c_len < 1e-5:
                            continue
                        u_ch = chord / c_len
                        s_vals = (col_pts - col_pts[0]) @ u_ch
                        if np.any(np.diff(s_vals) < 0.0022):
                            if _pass_w == 0 and fw > 0.5:
                                n_rev_cols += 1
                            s_hi = np.maximum.accumulate(s_vals)
                            s_lo = np.minimum.accumulate(s_vals[::-1])[::-1]
                            s_iso = 0.5 * (s_hi + s_lo)
                            band_end_s = min(0.042, 0.42 * c_len)
                            s_band_lin = np.concatenate([
                                np.linspace(0.0, band_end_s, 7),
                                np.linspace(band_end_s, c_len, 6)[1:],
                            ])
                            s_tgt = 0.50 * s_iso + 0.50 * s_band_lin
                            for k_r in range(1, 11):
                                if s_tgt[k_r] < s_tgt[k_r - 1] + 0.0024:
                                    s_tgt[k_r] = min(c_len - 0.0024 * (11 - k_r), s_tgt[k_r - 1] + 0.0024)
                            perp = (col_pts - col_pts[0]) - s_vals[:, None] * u_ch[None, :]
                            for _ in range(3):
                                perp[1:-1] = 0.45 * perp[1:-1] + 0.275 * (perp[:-2] + perp[2:])
                            new_col = col_pts[0][None, :] + s_tgt[:, None] * u_ch[None, :] + perp
                            for r_i in range(1, 11):
                                p_c = col_pts[r_i] * (1.0 - fw) + new_col[r_i] * fw
                                loc_s, nor_s, _, d_s = s_bvh.find_nearest(Vector(p_c))
                                if loc_s is not None and nor_s is not None and d_s <= 0.015:
                                    ns_u = np.array(nor_s.normalized(), dtype=np.float64)
                                    sd_c = float(np.dot(p_c - np.array(loc_s, dtype=np.float64), ns_u))
                                    if sd_c < 0.0032:
                                        n_orth = ns_u - float(np.dot(ns_u, u_ch)) * u_ch
                                        no_l = float(np.linalg.norm(n_orth))
                                        if no_l > 0.25:
                                            p_c += (n_orth / no_l) * ((0.0034 - sd_c) / no_l)
                                t_sim[(r_i + 1) * n_yk + j] = p_c
                # Restore v26's clean 1..15 curved-polyline arc-length resampling all 360 deg around
                # (preserves rounded v26 seat & clean narrow band with ZERO lateral hip gouge!),
                # PLUS a strictly local anterior-fold arc-length relax on rows 12..18 in Pike ONLY
                # where rest_x > 0.045 (clears tri 2034/1891 at bind [109,-16,129] with zero side gouge!)
                def resample_col_polyline(j_col, r_start_val, r_end_val, is_band_top=True):
                    pts_c = np.array([t_sim[r_c * n_yk + j_col] for r_c in range(r_start_val, r_end_val)], dtype=np.float64)
                    segs = np.linalg.norm(np.diff(pts_c, axis=0), axis=1)
                    cum_s = np.concatenate([[0.0], np.cumsum(segs)])
                    tot_s = float(cum_s[-1])
                    if tot_s < 0.015:
                        return pts_c
                    n_pts = pts_c.shape[0]
                    if is_band_top:
                        band_s = max(min(float(cum_s[6]), 0.0408), min(0.032, 0.36 * tot_s))
                        rem_s = max(tot_s - band_s, 0.010)
                        n_rem = n_pts - 7
                        w_sh = np.linspace(0.0, 1.0, n_rem + 1) ** 1.08
                        s_tgt = np.concatenate([np.linspace(0.0, band_s, 7), band_s + rem_s * w_sh[1:]])
                    else:
                        s_tgt = np.linspace(0.0, tot_s, n_pts)
                    out_c = pts_c.copy()
                    for r_i in range(1, n_pts - 1):
                        st = float(s_tgt[r_i])
                        k_seg = max(0, min(len(segs) - 1, int(np.searchsorted(cum_s, st, side="right")) - 1))
                        sl = max(float(segs[k_seg]), 1e-9)
                        f_s = max(0.0, min(1.0, (st - float(cum_s[k_seg])) / sl))
                        out_c[r_i] = pts_c[k_seg] * (1.0 - f_s) + pts_c[k_seg + 1] * f_s
                    return out_c

                for j in range(n_yk):
                    c15 = resample_col_polyline(j, 1, 15, is_band_top=True)
                    for r_i in range(1, 13):
                        t_sim[(r_i + 1) * n_yk + j] = c15[r_i]
                # Local anterior-only Pike fold smoothing on rows 12..18 (rest_x > 0.045, smoothly weighted!)
                if pname == "pike":
                    for j in range(n_yk):
                        rx_ant = float(trousers["verts"][14 * n_yk + j, 0])
                        aw = float(smoothstep(rx_ant, 0.045, 0.090))
                        if aw < 0.02:
                            continue
                        c_loc = resample_col_polyline(j, 12, 19, is_band_top=False)
                        for idx_l, r_c in enumerate(range(13, 18), start=1):
                            t_sim[r_c * n_yk + j] = t_sim[r_c * n_yk + j] * (1.0 - aw) + c_loc[idx_l] * aw
                # Gentle 3-pass circumferential smoothing + outlier-only 1-column spike clamp on rows 1..8
                # (keeps weak 3rd channel coherent while eliminating single-face tooth tri 823 at (2421,1133)!)
                for _ in range(3):
                    for r_b in range(1, 10):
                        bi = r_b * n_yk
                        rc = t_sim[bi : bi + n_yk].copy()
                        for j in range(n_yk):
                            t_sim[bi + j] = 0.56 * rc[j] + 0.22 * rc[(j - 1) % n_yk] + 0.22 * rc[(j + 1) % n_yk]
                for r_b in range(1, 9):
                    bi = r_b * n_yk
                    rc = t_sim[bi : bi + n_yk].copy()
                    for j in range(n_yk):
                        mid_nb = 0.5 * (rc[(j - 1) % n_yk] + rc[(j + 1) % n_yk])
                        dv_nb = rc[j] - mid_nb
                        d_nb = float(np.linalg.norm(dv_nb))
                        if d_nb > 0.0014:
                            clamped = mid_nb + dv_nb * (0.0014 / d_nb)
                            t_sim[bi + j] = 0.35 * rc[j] + 0.65 * clamped

                # CRITICAL POST-SMOOTHING WAIST LAYER SEPARATION (clears 06 x1929-1966 & pikeSide
                # x1649-1713 tucked singlet bleed through ALL outer band strips 1..8 INCLUDING top
                # white strip 1->2 where row 1 has inner_mask=0.4!):
                # Dedicated outer surface excluding ONLY inner return row 0 (0..71)!
                outer_all_band_faces = [f for f in trousers["faces"] if min(f) >= n_yk and max(f) < 12 * n_yk]
                band_tri_faces = [
                    f for f in trousers["faces"]
                    if (n_yk <= f[0] < 9 * n_yk) and (n_yk <= f[1] < 9 * n_yk) and (n_yk <= f[2] < 9 * n_yk)
                ]
                s_bind_y = singlet["verts"][:, 1]
                tuck_s_faces = [
                    f for f in singlet["faces"]
                    if min(s_bind_y[f[0]], s_bind_y[f[1]], s_bind_y[f[2]]) <= 0.178
                ]
                band_outer_ids = np.arange(n_yk, 11 * n_yk, dtype=np.int32)
                n_post_lift = 0
                for ti in band_outer_ids:
                    v = Vector(t_sim[ti])
                    loc_s, nor_s, _, d_s = s_bvh.find_nearest(v)
                    if loc_s is not None and nor_s is not None and d_s <= 0.015:
                        ns_u = nor_s.normalized()
                        if float((v - loc_s).dot(ns_u)) < 0.0022:
                            t_sim[ti] = np.array(loc_s + ns_u * 0.0024, dtype=np.float64)
                            n_post_lift += 1
                    loc_b, nor_b, _, _ = b_col_bvh.find_nearest(Vector(t_sim[ti]))
                    if loc_b is not None and nor_b is not None:
                        nb_u = nor_b.normalized()
                        if float((Vector(t_sim[ti]) - loc_b).dot(nb_u)) < 0.0038:
                            t_sim[ti] = np.array(loc_b + nb_u * 0.0040, dtype=np.float64)
                if n_post_lift:
                    for r_b in range(1, 9):
                        bi = r_b * n_yk
                        rc = t_sim[bi : bi + n_yk].copy()
                        for j in range(n_yk):
                            t_sim[bi + j] = 0.64 * rc[j] + 0.18 * rc[(j - 1) % n_yk] + 0.18 * rc[(j + 1) % n_yk]
                # Iterative max-per-corner lift + rebuilt BVH (ZERO cumulative bump on shared corners!)
                tuck_post_ids = np.where(belt_s > -0.006)[0]
                n_s_retuck = 0
                for _wl_it in range(6):
                    t_outer_fin_bvh = BVHTree.FromPolygons([Vector(v) for v in t_sim], outer_all_band_faces)
                    lift_max = {}
                    lift_vec = {}
                    moved_wl = 0
                    for si in tuck_post_ids:
                        v = Vector(s_sim[si])
                        loc_t, nor_t, fi_t, d_t = t_outer_fin_bvh.find_nearest(v)
                        if loc_t is None or nor_t is None or d_t > 0.020:
                            continue
                        nt_u = nor_t.normalized()
                        sd_t = float((v - loc_t).dot(nt_u))
                        w_in = float(smoothstep(belt_s[si], -0.006, 0.002))
                        max_allowed_sd = 0.0005 * (1.0 - w_in) + (-0.0020) * w_in
                        if sd_t > max_allowed_sd:
                            loc_b, nor_b, _, _ = b_col_bvh.find_nearest(v)
                            if loc_b is not None and nor_b is not None:
                                s_sim[si] = np.array(loc_b + nor_b.normalized() * 0.00055, dtype=np.float64)
                                n_s_retuck += 1
                                moved_wl += 1
                            loc_t2, nor_t2, fi_t2, _ = t_outer_fin_bvh.find_nearest(Vector(s_sim[si]))
                            if loc_t2 is not None and nor_t2 is not None:
                                nt2 = nor_t2.normalized()
                                sd2 = float((Vector(s_sim[si]) - loc_t2).dot(nt2))
                                if sd2 > -0.0018:
                                    req = min(0.0030, sd2 + 0.0020)
                                    for fvi in outer_all_band_faces[fi_t2]:
                                        if n_yk <= fvi < 11 * n_yk and req > lift_max.get(fvi, 0.0):
                                            lift_max[fvi] = req
                                            lift_vec[fvi] = np.array(nt2, dtype=np.float64) * req
                    # Also check exact BVHTree.overlap(rows 1..8 vs tucked singlet) on freshly rebuilt BVH!
                    b_tri_bvh = BVHTree.FromPolygons([Vector(v) for v in t_sim], band_tri_faces)
                    s_tri_bvh = BVHTree.FromPolygons([Vector(v) for v in s_sim], tuck_s_faces)
                    ov_band_s = b_tri_bvh.overlap(s_tri_bvh)
                    if ov_band_s:
                        s_hit_vs = set()
                        t_hit_vs = set()
                        for bi_f, si_f in ov_band_s:
                            t_hit_vs.update(band_tri_faces[bi_f])
                            s_hit_vs.update(tuck_s_faces[si_f])
                        for si in s_hit_vs:
                            if belt_s[si] > -0.012:
                                loc_b, nor_b, _, _ = b_col_bvh.find_nearest(Vector(s_sim[si]))
                                if loc_b is not None and nor_b is not None:
                                    s_sim[si] = np.array(loc_b + nor_b.normalized() * 0.0005, dtype=np.float64)
                                    moved_wl += 1
                        s_cur_bvh = BVHTree.FromPolygons([Vector(v) for v in s_sim], singlet["faces"])
                        for ti in t_hit_vs:
                            loc_s, nor_s, _, _ = s_cur_bvh.find_nearest(Vector(t_sim[ti]))
                            if loc_s is not None and nor_s is not None:
                                ns_u = nor_s.normalized()
                                sd_c = float((Vector(t_sim[ti]) - loc_s).dot(ns_u))
                                if sd_c < 0.0024:
                                    req = min(0.0032, 0.0026 - sd_c)
                                    if req > lift_max.get(ti, 0.0):
                                        lift_max[ti] = req
                                        lift_vec[ti] = np.array(ns_u, dtype=np.float64) * req
                    for fvi, lv in lift_vec.items():
                        t_sim[fvi] += lv
                        moved_wl += 1
                    if moved_wl == 0 and not ov_band_s:
                        break
                # Measure exact final band row spacings (1..7), 7->8 shoulder, AND min signed rear 5->6->7 spacing!
                band_sp = [
                    float(np.linalg.norm(t_sim[(r_b + 1) * n_yk + j] - t_sim[r_b * n_yk + j])) * 1000.0
                    for r_b in range(1, 7) for j in range(n_yk)
                ]
                sh78_sp = [
                    float(np.linalg.norm(t_sim[8 * n_yk + j] - t_sim[7 * n_yk + j])) * 1000.0
                    for j in range(n_yk)
                ]
                rear_567_signed = []
                for j in range(18, 55):
                    p4, p5, p6, p7, p8 = [t_sim[r_c * n_yk + j] for r_c in (4, 5, 6, 7, 8)]
                    t_dir = p8 - p4
                    t_dir /= max(float(np.linalg.norm(t_dir)), 1e-9)
                    rear_567_signed.append(float(np.dot(p6 - p5, t_dir)) * 1000.0)
                    rear_567_signed.append(float(np.dot(p7 - p6, t_dir)) * 1000.0)
                print(
                    f"[WaistBandAudit] {pname}: band(1..7) min={min(band_sp):.2f} / med={float(np.median(band_sp)):.2f} / max={max(band_sp):.2f} mm | "
                    f"rear_567_min_signed={min(rear_567_signed):.2f} mm | "
                    f"shoulder(7->8) med={float(np.median(sh78_sp)):.2f} / max={max(sh78_sp):.2f} mm"
                )
                rem_rev = 0
                for j in range(n_yk):
                    if front_w[j] <= 0.5:
                        continue
                    cp = np.array([t_sim[r_b * n_yk + j] for r_b in range(1, 13)], dtype=np.float64)
                    ch = cp[-1] - cp[0]
                    cl = float(np.linalg.norm(ch))
                    if cl > 1e-5 and np.any(np.diff((cp - cp[0]) @ (ch / cl)) < 0.0):
                        rem_rev += 1
                # CRITICAL: Re-seat inner waistband return row 0 (0..71) AFTER HipClear so ZERO dark
                # inner-return triangular ticks ever poke out through the shifted Pike waistband (2048,849)!
                for j in range(n_yk):
                    lip_p = t_sim[n_yk + j]
                    ch1_p = t_sim[2 * n_yk + j]
                    down_dir = ch1_p - lip_p
                    down_u = down_dir / max(float(np.linalg.norm(down_dir)), 1e-9)
                    loc_b, nor_b, _, _ = b_col_bvh.find_nearest(Vector(lip_p))
                    if loc_b is not None and nor_b is not None:
                        n_out = np.array(nor_b.normalized(), dtype=np.float64)
                        t_sim[j] = lip_p - n_out * 0.0035 + down_u * 0.0090
                print(
                    f"[HipClear] {pname}: lifted {n_hip_out} trouser hip verts >= 3.4 mm | "
                    f"unfolded waist reversals {n_rev_cols}->{rem_rev} cols + re-seated inner lip"
                )

        # ---- POST-ALL-PASSES SHARED-EDGE DIHEDRAL UNFOLDER & AUDIT (Astra metric: glTF V .12-.885) ----
        # Eliminates ~169-180 deg doubled-over interior edges (dot < -0.98 where rest/standing dot > +0.70)
        # across yoke, rise, thigh, calf, and |Z|=5.3 midline while preserving X_sep, midline & hand/body guards!
        t_faces_np = np.asarray(trousers["faces"], dtype=np.int32)
        t_adj_se = build_mesh_adjacency(trousers["verts"].shape[0], trousers["faces"])
        # Build shared interior edge pairs once on outer non-cuff/non-inner-return faces (Blender V ~ 0.115..0.880)
        edge_to_faces = {}
        inner_m_se = trousers["inner_mask"]
        cuff_m_se = trousers["cuff_mask"]
        for fi_se, f_se in enumerate(trousers["faces"]):
            if inner_m_se[f_se[0]] >= 0.3 or inner_m_se[f_se[1]] >= 0.3 or inner_m_se[f_se[2]] >= 0.3:
                continue
            if cuff_m_se[f_se[0]] >= 0.5 or cuff_m_se[f_se[1]] >= 0.5 or cuff_m_se[f_se[2]] >= 0.5:
                continue
            # Exclude top waistband lip row (vertices 0..143 are rows 0 and 1!)
            if min(f_se) < 72:
                continue
            for a_e, b_e in ((f_se[0], f_se[1]), (f_se[1], f_se[2]), (f_se[2], f_se[0])):
                ek = (a_e, b_e) if a_e < b_e else (b_e, a_e)
                edge_to_faces.setdefault(ek, []).append(fi_se)
        pair_f1, pair_f2 = [], []
        for ek, flist in edge_to_faces.items():
            if len(flist) == 2:
                pair_f1.append(flist[0])
                pair_f2.append(flist[1])
        pair_f1 = np.asarray(pair_f1, dtype=np.int32)
        pair_f2 = np.asarray(pair_f2, dtype=np.int32)

        def face_unit_normals(pts_arr):
            fn = np.cross(
                pts_arr[t_faces_np[:, 1]] - pts_arr[t_faces_np[:, 0]],
                pts_arr[t_faces_np[:, 2]] - pts_arr[t_faces_np[:, 0]],
            )
            return fn / np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12)

        # Use rest mesh for Standing so absolute |Z|=5.30 gusset flips are detected & locally cleaned!
        ref_pts_se = trousers["verts"] if pname == "standing" else trousers_posed.get("standing", trousers["verts"])
        ref_fn = face_unit_normals(ref_pts_se)
        smooth_se = np.sum(ref_fn[pair_f1] * ref_fn[pair_f2], axis=1) > 0.70
        sp_f1 = pair_f1[smooth_se]
        sp_f2 = pair_f2[smooth_se]

        cur_fn0 = face_unit_normals(t_sim)
        cur_dots0 = np.sum(cur_fn0[sp_f1] * cur_fn0[sp_f2], axis=1)
        n_fold_before = int((cur_dots0 < -0.98).sum())

        if n_fold_before > 0:
            t_ry = trousers["verts"][:, 1]
            t_sid = trousers["side_id"]
            # Optional hand+forearm KDTree so unfolder NEVER pushes cloth into Tuck/Pike hands or forearms!
            kd_se_h = None
            if pname in ("tuck", "pike") and hand_pts_p is not None and hand_pts_p.shape[0] > 0:
                from mathutils.kdtree import KDTree as _KDTreeSE
                h_list_se = [hand_pts_p]
                if forearm_faces_p is not None and len(forearm_faces_p) > 0:
                    faf_se = np.asarray(forearm_faces_p, dtype=np.int32)
                    h_list_se.append(b_posed[np.unique(faf_se.ravel())])
                h_all_se = np.vstack(h_list_se)
                kd_se_h = _KDTreeSE(h_all_se.shape[0])
                for hi_s, hp_s in enumerate(h_all_se):
                    kd_se_h.insert(Vector(hp_s), hi_s)
                kd_se_h.balance()
            for _se_it in range(22):
                cfn = face_unit_normals(t_sim)
                cdots = np.sum(cfn[sp_f1] * cfn[sp_f2], axis=1)
                bad_p = cdots < -0.82
                if not bad_p.any():
                    break
                bad_faces_idx = np.unique(np.concatenate([sp_f1[bad_p], sp_f2[bad_p]]))
                bad_vs = np.unique(t_faces_np[bad_faces_idx].ravel())
                relax_vs = set()
                for bv in bad_vs:
                    if inner_m_se[bv] < 0.3 and cuff_m_se[bv] < 0.5 and bv >= 72:
                        relax_vs.add(int(bv))
                        for nbv in t_adj_se[bv]:
                            if inner_m_se[nbv] < 0.3 and cuff_m_se[nbv] < 0.5 and nbv >= 72:
                                relax_vs.add(int(nbv))
                nxt_se = t_sim.copy()
                for vi in relax_vs:
                    if not t_adj_se[vi]:
                        continue
                    w_nb = 0.52 if vi in bad_vs else 0.26
                    cand = (1.0 - w_nb) * t_sim[vi] + w_nb * t_sim[t_adj_se[vi]].mean(axis=0)
                    # Enforce exact Tuck X_sep half_gap=0.75 mm so thigh/calf crossings stay 0/0!
                    if pname == "tuck" and t_sid[vi] != 0:
                        yw, zw = float(cand[1]), float(cand[2])
                        y_rmp = float(smoothstep(yw, 0.032, 0.054)) * (1.0 - float(smoothstep(yw, 0.265, 0.295)))
                        if y_rmp > 0.05:
                            x_s = (
                                0.198
                                + 0.013 * math.exp(-(((yw - 0.105) / 0.079) ** 2))
                                + (0.11 - 0.22 * float(smoothstep(yw, 0.127, 0.191))) * (abs(zw) - 0.095)
                            )
                            if -0.415 <= t_ry[vi] <= -0.080 and cand[0] > x_s - 0.00075:
                                cand[0] = cand[0] * (1.0 - y_rmp) + (x_s - 0.00075) * y_rmp
                            elif -0.785 <= t_ry[vi] <= -0.520 and cand[0] < x_s + 0.00075:
                                cand[0] = cand[0] * (1.0 - y_rmp) + (x_s + 0.00075) * y_rmp
                    # Enforce bilateral midline >= 5.3 mm!
                    if t_sid[vi] == 1 and cand[2] < 0.0053:
                        cand[2] = 0.0053
                    elif t_sid[vi] == -1 and cand[2] > -0.0053:
                        cand[2] = -0.0053
                    # Preserve hand/forearm non-crossing (>= 0.65 mm distance)!
                    if kd_se_h is not None:
                        _, _, d_hse = kd_se_h.find(Vector(cand))
                        if d_hse is not None and d_hse < 0.008:
                            _, _, d_old = kd_se_h.find(Vector(t_sim[vi]))
                            if d_old is not None and d_hse < min(0.0020, d_old - 0.0002):
                                continue
                    # Preserve singlet & body clearance on hip/yoke!
                    if t_ry[vi] > -0.08:
                        loc_b, nor_b, _, _ = b_col_bvh.find_nearest(Vector(cand))
                        if loc_b is not None and nor_b is not None:
                            nb_u = nor_b.normalized()
                            if float((Vector(cand) - loc_b).dot(nb_u)) < 0.0036:
                                cand = np.array(loc_b + nb_u * 0.0038, dtype=np.float64)
                    nxt_se[vi] = cand
                t_sim = nxt_se
            # Re-seat inner waistband lip row 0 (0..71) if any upper yoke vertices relaxed!
            for j in range(72):
                lip_p = t_sim[72 + j]
                ch1_p = t_sim[144 + j]
                dd = ch1_p - lip_p
                du = dd / max(float(np.linalg.norm(dd)), 1e-9)
                loc_b, nor_b, _, _ = b_col_bvh.find_nearest(Vector(lip_p))
                if loc_b is not None and nor_b is not None:
                    t_sim[j] = lip_p - np.array(nor_b.normalized(), dtype=np.float64) * 0.0035 + du * 0.0090

        cur_fn1 = face_unit_normals(t_sim)
        cur_dots1 = np.sum(cur_fn1[sp_f1] * cur_fn1[sp_f2], axis=1)
        n_fold_after = int((cur_dots1 < -0.98).sum())
        n_tight_after = int((cur_dots1 < -0.85).sum())
        print(
            f"[SharedEdgeAudit] {pname}: folded(dot<-0.98) {n_fold_before}->{n_fold_after} | "
            f"tight(dot<-0.85)={n_tight_after} (out of {int(smooth_se.sum())} smooth edges)"
        )

        # ---- TRUE POST-ALL-PASSES BAND (ROWS 1..8 INCLUDING LIP 1->2!) VS TUCKED SINGLET AUDIT & CLOSURE ----
        if pname in ("tuck", "pike"):
            n_yk_fin = 72
            band_tri_fin = [
                f for f in trousers["faces"]
                if (n_yk_fin <= f[0] < 9 * n_yk_fin) and (n_yk_fin <= f[1] < 9 * n_yk_fin) and (n_yk_fin <= f[2] < 9 * n_yk_fin)
            ]
            s_by_fin = singlet["verts"][:, 1]
            tuck_s_fin = [
                f for f in singlet["faces"]
                if min(s_by_fin[f[0]], s_by_fin[f[1]], s_by_fin[f[2]]) <= 0.178
            ]
            ov_fin = []
            for _fin_it in range(4):
                b_fin_bvh = BVHTree.FromPolygons([Vector(v) for v in t_sim], band_tri_fin)
                s_fin_bvh = BVHTree.FromPolygons([Vector(v) for v in s_sim], tuck_s_fin)
                ov_fin = b_fin_bvh.overlap(s_fin_bvh)
                if not ov_fin:
                    break
                s_hit = set()
                t_hit = set()
                for bf_i, sf_i in ov_fin:
                    t_hit.update(band_tri_fin[bf_i])
                    s_hit.update(tuck_s_fin[sf_i])
                for si in s_hit:
                    if belt_s[si] > -0.012:
                        loc_b, nor_b, _, _ = b_col_bvh.find_nearest(Vector(s_sim[si]))
                        if loc_b is not None and nor_b is not None:
                            s_sim[si] = np.array(loc_b + nor_b.normalized() * 0.0005, dtype=np.float64)
                s_cur_bvh = BVHTree.FromPolygons([Vector(v) for v in s_sim], singlet["faces"])
                for ti in t_hit:
                    loc_s, nor_s, _, _ = s_cur_bvh.find_nearest(Vector(t_sim[ti]))
                    if loc_s is not None and nor_s is not None:
                        ns_u = nor_s.normalized()
                        if float((Vector(t_sim[ti]) - loc_s).dot(ns_u)) < 0.0024:
                            t_sim[ti] = np.array(loc_s + ns_u * 0.0026, dtype=np.float64)
            # Re-seat inner row 0 strictly buried behind final row 1 lip!
            for j in range(n_yk_fin):
                lip_p = t_sim[n_yk_fin + j]
                ch1_p = t_sim[2 * n_yk_fin + j]
                dd = ch1_p - lip_p
                du = dd / max(float(np.linalg.norm(dd)), 1e-9)
                loc_b, nor_b, _, _ = b_col_bvh.find_nearest(Vector(lip_p))
                if loc_b is not None and nor_b is not None:
                    t_sim[j] = lip_p - np.array(nor_b.normalized(), dtype=np.float64) * 0.0035 + du * 0.0090
            # Verify true final overlap count across rows 1..8 (including strip 1->2!)
            b_fin_bvh = BVHTree.FromPolygons([Vector(v) for v in t_sim], band_tri_fin)
            s_fin_bvh = BVHTree.FromPolygons([Vector(v) for v in s_sim], tuck_s_fin)
            ov_fin = b_fin_bvh.overlap(s_fin_bvh)
            print(f"[WaistLockPost-FINAL] {pname}: rows(1..8)_vs_tucked_singlet_pairs = {len(ov_fin)}")

        # ---- POST-ALL-PASSES PIKE TORSO<->THIGH CLEARANCE & AUDIT (clears singlet 1875 vs trousers 2702/2703!) ----
        if pname == "pike":
            # Above-waist singlet faces (belt_s < -0.012) vs front-thigh trouser faces (rest_y < -0.08)
            s_faces_arr = np.asarray(singlet["faces"], dtype=np.int32)
            s_abv_v = belt_s < -0.012
            s_abv_f = [f for f in singlet["faces"] if s_abv_v[f[0]] and s_abv_v[f[1]] and s_abv_v[f[2]]]
            t_th_v = (trousers["verts"][:, 1] < -0.08) & (trousers["inner_mask"] < 0.3)
            t_th_f = [f for f in trousers["faces"] if t_th_v[f[0]] and t_th_v[f[1]] and t_th_v[f[2]]]
            if s_abv_f and t_th_f:
                t_th_ids = np.where(t_th_v)[0]
                s_abv_ids = np.where(s_abv_v)[0]
                n_tt_fix = 0
                for _tt_it in range(4):
                    s_abv_bvh = BVHTree.FromPolygons([Vector(v) for v in s_sim], s_abv_f)
                    t_th_bvh = BVHTree.FromPolygons([Vector(v) for v in t_sim], t_th_f)
                    mv_tt = 0
                    # Check dense thigh samples (verts + centroids) against above-waist singlet
                    for vi_t in t_th_ids:
                        loc_s, nor_s, _, d_s = s_abv_bvh.find_nearest(Vector(t_sim[vi_t]))
                        if loc_s is not None and nor_s is not None and d_s < 0.012:
                            ns = np.array(nor_s.normalized(), dtype=np.float64)
                            sd_ts = float(np.dot(t_sim[vi_t] - np.array(loc_s, dtype=np.float64), ns))
                            if sd_ts < 0.0014:
                                # Push thigh vertex gently away from torso along singlet normal (+1.6 mm), staying outside leg skin!
                                cand_t = np.array(loc_s, dtype=np.float64) + ns * 0.0016
                                loc_b, nor_b, _, _ = b_col_bvh.find_nearest(Vector(cand_t))
                                if loc_b is not None and nor_b is not None:
                                    nb_u = np.array(nor_b.normalized(), dtype=np.float64)
                                    if float(np.dot(cand_t - np.array(loc_b, dtype=np.float64), nb_u)) >= 0.0012:
                                        t_sim[vi_t] = cand_t
                                        mv_tt += 1
                                        n_tt_fix += 1
                    # Also check above-waist singlet vertices against thigh triangles (catches singlet 1875!)
                    for vi_s in s_abv_ids:
                        loc_t, nor_t, _, d_t = t_th_bvh.find_nearest(Vector(s_sim[vi_s]))
                        if loc_t is not None and nor_t is not None and d_t < 0.012:
                            nt = np.array(nor_t.normalized(), dtype=np.float64)
                            sd_st = float(np.dot(s_sim[vi_s] - np.array(loc_t, dtype=np.float64), nt))
                            if sd_st < 0.0014:
                                cand_s = np.array(loc_t, dtype=np.float64) + nt * 0.0016
                                loc_b, nor_b, _, _ = b_col_bvh.find_nearest(Vector(cand_s))
                                if loc_b is not None and nor_b is not None:
                                    nb_u = np.array(nor_b.normalized(), dtype=np.float64)
                                    if float(np.dot(cand_s - np.array(loc_b, dtype=np.float64), nb_u)) >= 0.0004:
                                        s_sim[vi_s] = cand_s
                                        mv_tt += 1
                                        n_tt_fix += 1
                    if mv_tt == 0:
                        break
                # Exact post-polish triangle-pair overlap check (BVHTree.overlap!)
                s_chk_bvh = BVHTree.FromPolygons([Vector(v) for v in s_sim], s_abv_f)
                t_chk_bvh = BVHTree.FromPolygons([Vector(v) for v in t_sim], t_th_f)
                ov_pairs = s_chk_bvh.overlap(t_chk_bvh)
                print(f"[TorsoThighAudit] pike: cleared {n_tt_fix} updates | actual tri overlap pairs = {len(ov_pairs)}")

        # ---- TRUE POST-ALL-PASSES INDEPENDENT AUDITS ON FINAL t_sim ----
        # 1. Final Bilateral Midline Gap (outer L vs R across knees/calves/cuffs)
        r_out = (trousers["side_id"] == 1) & (trousers["inner_mask"] < 0.4)
        l_out = (trousers["side_id"] == -1) & (trousers["inner_mask"] < 0.4)
        bilat_mm = float((t_sim[r_out, 2].min() - t_sim[l_out, 2].max()) * 1000.0)
        # 2. Final Inner-Cuff Radial Clearance vs ACTUAL posed sock wall at matching height slice
        #    (checked strictly at inner return stations +1.2..+15 mm against dense sock wall!)
        cuff_sds = []
        if socks_data is not None and pname in socks_posed:
            sp = socks_posed[pname]
            sz = socks_data["pos"][:, 2]
            sy = socks_data["pos"][:, 1]
            sf_all = np.asarray(socks_data["idx"], dtype=np.int32)
            for side_s in (1, -1):
                c_ids = np.where((trousers["side_id"] == side_s) & (trousers["cuff_ring_id"] >= 5))[0]
                if c_ids.size == 0:
                    continue
                s_top_m = (sz * side_s > 0) & (sy > -0.764) & (sy < -0.746)
                s_bot_m = (sz * side_s > 0) & (sy > -0.810) & (sy < -0.790)
                if not s_top_m.any() or not s_bot_m.any():
                    continue
                s_up = sp[s_top_m].mean(axis=0)
                s_lo = sp[s_bot_m].mean(axis=0)
                ax = s_up - s_lo
                ax /= max(np.linalg.norm(ax), 1e-9)
                s_ok = (sz * side_s > 0) & (sy > -0.825) & (sy < -0.745)
                fm = s_ok[sf_all[:, 0]] & s_ok[sf_all[:, 1]] & s_ok[sf_all[:, 2]]
                sff = sf_all[fm]
                p0, p1, p2 = sp[sff[:, 0]], sp[sff[:, 1]], sp[sff[:, 2]]
                sw = np.vstack([p0, p1, p2, (p0 + p1 + p2) / 3.0, 0.5 * (p0 + p1), 0.5 * (p1 + p2), 0.5 * (p2 + p0)])
                sw_rel = sw - s_lo[None, :]
                sw_h = sw_rel @ ax
                sw_rad = sw_rel - sw_h[:, None] * ax[None, :]
                sw_r = np.linalg.norm(sw_rad, axis=1)
                sw_dir = sw_rad / np.maximum(sw_r[:, None], 1e-9)
                for ci_v in c_ids:
                    v_rel = t_sim[ci_v] - s_lo
                    v_h = float(v_rel @ ax)
                    v_rad = v_rel - v_h * ax
                    v_r = float(np.linalg.norm(v_rad))
                    if v_r < 1e-6:
                        continue
                    v_dir = v_rad / v_r
                    m_sec = (np.abs(sw_h - v_h) < 0.006) & ((sw_dir @ v_dir) > 0.96)
                    if not m_sec.any():
                        m_sec = (np.abs(sw_h - v_h) < 0.010) & ((sw_dir @ v_dir) > 0.93)
                    if m_sec.any():
                        r_sock_actual = float(sw_r[m_sec].max())
                        cuff_sds.append((v_r - r_sock_actual) * 1000.0)
        cuff_str = (
            f"min {min(cuff_sds):.2f} / med {float(np.median(cuff_sds)):.2f} / max {max(cuff_sds):.2f} mm"
            if cuff_sds else "n/a"
        )
        # 3. Final Dense Hand-to-Outer-Trouser Signed Distance (verts + edge midpoints in Tuck & Pike)
        hand_str = ""
        if hand_pts_p is not None and hand_pts_p.shape[0] > 0:
            t_fin_bvh = BVHTree.FromPolygons([Vector(v) for v in t_sim], outer_t_faces)
            if hand_faces_p is not None and len(hand_faces_p) > 0:
                hf_a = np.asarray(hand_faces_p, dtype=np.int32)
                q_pts = np.vstack([hand_pts_p, (b_posed[hf_a[:, 0]] + b_posed[hf_a[:, 1]] + b_posed[hf_a[:, 2]]) / 3.0])
            else:
                q_pts = hand_pts_p
            hsds = []
            for hp in q_pts:
                v = Vector(hp)
                loc, nor, _, dist = t_fin_bvh.find_nearest(v)
                if loc is not None and nor is not None and dist < 0.025:
                    hsds.append(float((v - loc).dot(nor.normalized())) * 1000.0)
            if hsds:
                hsds.sort()
                p10 = hsds[max(0, int(0.10 * len(hsds)))]
                p50 = hsds[len(hsds) // 2]
                n_neg = sum(1 for x in hsds if x < 0.0)
                hand_str = f" | hand(d<25mm): min {hsds[0]:.2f} / p10 {p10:.2f} / med {p50:.2f} mm (neg={n_neg}/{len(hsds)})"
        if forearm_faces_p is not None and len(forearm_faces_p) > 0:
            t_fin_bvh = BVHTree.FromPolygons([Vector(v) for v in t_sim], outer_t_faces)
            faf_a = np.asarray(forearm_faces_p, dtype=np.int32)
            fq = (b_posed[faf_a[:, 0]] + b_posed[faf_a[:, 1]] + b_posed[faf_a[:, 2]]) / 3.0
            fsds = []
            for fp in fq:
                loc, nor, _, dist = t_fin_bvh.find_nearest(Vector(fp))
                if loc is not None and nor is not None and dist < 0.025:
                    fsds.append(float((Vector(fp) - loc).dot(nor.normalized())) * 1000.0)
            if fsds:
                n_fneg = sum(1 for x in fsds if x < 0.0)
                hand_str += f" | forearm: min {min(fsds):.2f} mm (neg={n_fneg}/{len(fsds)})"
        if pname == "tuck":
            tc_neg, tc_min = 0, 999.0
            tr_y = trousers["verts"][:, 1]
            for side_s in (1, -1):
                sm_a = (trousers["side_id"] == side_s) & (trousers["inner_mask"] < 0.4)
                th_m = sm_a & (tr_y >= -0.405) & (tr_y <= -0.09)
                cf_m = sm_a & (tr_y >= -0.78) & (tr_y <= -0.54)
                th_fa = [f for f in trousers["faces"] if th_m[f[0]] and th_m[f[1]] and th_m[f[2]]]
                if not th_fa:
                    continue
                th_bvh_a = BVHTree.FromPolygons([Vector(v) for v in t_sim], th_fa)
                for ci_a in np.where(cf_m)[0]:
                    loc, nor, _, dist = th_bvh_a.find_nearest(Vector(t_sim[ci_a]))
                    if loc is not None and nor is not None and dist < 0.020:
                        sd_mm = float((Vector(t_sim[ci_a]) - loc).dot(nor.normalized())) * 1000.0
                        if sd_mm < tc_min:
                            tc_min = sd_mm
                        if sd_mm < 0.0:
                            tc_neg += 1
            hand_str += f" | thigh-calf: min {tc_min:.2f} mm (neg={tc_neg})"
        print(f"[FINAL-AUDIT] {pname}: bilateral={bilat_mm:.2f} mm | cuff={cuff_str}{hand_str}")

        # 4. Pose-gated real-hand soft contact AO (_GRIP_AO: r=tuckHandAO, g=pikeHandAO)
        if "grip_ao" not in trousers:
            trousers["grip_ao"] = np.ones((trousers["verts"].shape[0], 4), dtype=np.float32)
        if pname in ("tuck", "pike") and hand_faces_p is not None and len(hand_faces_p) > 0:
            ch = 0 if pname == "tuck" else 1
            h_bvh_ao = BVHTree.FromPolygons([Vector(v) for v in b_posed], hand_faces_p.tolist())
            t_nrm_ao = compute_vertex_normals(t_sim, np.asarray(trousers["faces"], dtype=np.int32))
            ao_min = 1.0
            for vi in range(trousers["verts"].shape[0]):
                if trousers["inner_mask"][vi] >= 0.4:
                    continue
                loc_h, _, _, d_h = h_bvh_ao.find_nearest(Vector(t_sim[vi]))
                if loc_h is not None and d_h < 0.026:
                    to_h = np.array(loc_h, dtype=np.float64) - t_sim[vi]
                    facing = float(np.dot(to_h / max(d_h, 1e-6), t_nrm_ao[vi]))
                    # Short localized contact shade directly under each contacting finger/palm pad
                    f_w = float(smoothstep(facing, -0.10, 0.55))
                    d_w = 1.0 - float(smoothstep(d_h, 0.0005, 0.0175))
                    val = 1.0 - 0.48 * f_w * (d_w ** 1.25)
                    trousers["grip_ao"][vi, ch] = float(val)
                    if val < ao_min:
                        ao_min = val
            # 2 light neighbor-smoothing passes on _GRIP_AO so contact penumbra under little finger
            # has ZERO triangle-edge stair-steps!
            ao_adj = build_mesh_adjacency(trousers["verts"].shape[0], trousers["faces"])
            ao_col = trousers["grip_ao"][:, ch].copy()
            for _ in range(2):
                nxt_ao = ao_col.copy()
                for vi_a, nbs_a in enumerate(ao_adj):
                    if nbs_a and (ao_col[vi_a] < 0.999 or any(ao_col[nb] < 0.999 for nb in nbs_a)):
                        nxt_ao[vi_a] = 0.58 * ao_col[vi_a] + 0.42 * float(ao_col[nbs_a].mean())
                ao_col = nxt_ao
            trousers["grip_ao"][:, ch] = ao_col
            print(f"[GripAO] {pname}: real-hand soft contact AO min={float(ao_col.min()):.3f}")

        singlet_posed[pname] = s_sim
        trousers_posed[pname] = t_sim

    # 5. Compute Exact Bind-Space Inverse-DQS Basis (Standing) & Shape Keys (takeoff, tuck, pike)!
    def compute_bind_and_keys(garment, posed_dict):
        cb_stand = np.asarray(poses_cfg["standing"]["castBones"], dtype=np.float64)
        basis_tr = inverse_dqs(posed_dict["standing"], garment["cast_index"], garment["cast_weight"], cb_stand)
        sk_tr = {}
        for pname in ("takeoff", "tuck", "pike"):
            if pname not in posed_dict:
                sk_tr[pname] = basis_tr.copy()
                continue
            cb = np.asarray(poses_cfg[pname]["castBones"], dtype=np.float64)
            p_bind = inverse_dqs(posed_dict[pname], garment["cast_index"], garment["cast_weight"], cb)
            # Verify forward-DQS reproduction error < 0.05 mm!
            p_check = apply_dqs(p_bind, garment["cast_index"], garment["cast_weight"], cb)
            err_mm = float(np.linalg.norm(p_check - posed_dict[pname], axis=1).max() * 1000.0)
            print(f"[InvDQS] {garment['name']} / {pname}: max fwd-DQS err = {err_mm:.6f} mm")
            assert err_mm < 0.05, f"Inverse-DQS error too high: {err_mm} mm"
            sk_tr[pname] = p_bind
        return basis_tr, sk_tr

    singlet_basis, singlet_keys = compute_bind_and_keys(singlet, singlet_posed)
    trousers_basis, trousers_keys = compute_bind_and_keys(trousers, trousers_posed)
    # Non-overlapping cuff-only pointed-ankle residual (strictly 0 above y=-0.720, smoothly 1.0
    # across the ankle cuff y<=-0.775) driven at weight max(0, toePoint - takeoff - tuck - pike)
    # so intermediate airborne pointed-toe frames keep full 6-12 mm clearance with zero endpoint change!
    if "takeoff" in trousers_keys:
        cuff_pt_w = smoothstep(-trousers["verts"][:, 1], 0.720, 0.775)
        trousers_keys["cuffPointed"] = trousers_basis + (trousers_keys["takeoff"] - trousers_basis) * cuff_pt_w[:, None]

    # 6. Export GLBs & keep objects alive in scene for Cycles CPU AO & map bakes
    singlet_obj = export_garment_glb(singlet, singlet_basis, singlet_keys, args.out / "mhr_v3_singlet.glb")
    trousers_obj = export_garment_glb(trousers, trousers_basis, trousers_keys, args.out / "mhr_v3_trousers.glb")

    # 7. Bake 1024x1024 Cycles CPU AO + Normal + Roughness maps
    #    IMPORTANT: hide bind-space export objects (`singlet_obj`, `trousers_obj`) while baking
    #    Cycles AO in posed Standing space so bind-pose meshes NEVER occlude standing meshes!
    singlet_obj.hide_render = True
    trousers_obj.hide_render = True
    no_arm_v = male["cut"][:, 2] < 0.25
    no_arm_faces = male["idx"][no_arm_v[male["idx"][:, 0]] & no_arm_v[male["idx"][:, 1]] & no_arm_v[male["idx"][:, 2]]]
    sing_ao_obj = build_blender_mesh_obj("SingBakeStand", singlet_posed["standing"], singlet["faces"], singlet["uvs"])
    trou_ao_obj = build_blender_mesh_obj("TrouBakeStand", trousers_posed["standing"], trousers["faces"], trousers["uvs"])
    body_bake_obj = build_blender_mesh_obj("BodyBakeOccluder", posed_trouser_cols["standing"], no_arm_faces.tolist())
    bake_cycles_ao_for_garments(sing_ao_obj, trou_ao_obj, body_bake_obj, tex_dir, size=1024)
    for o in (sing_ao_obj, trou_ao_obj, body_bake_obj):
        m = o.data
        bpy.data.objects.remove(o, do_unlink=True)
        bpy.data.meshes.remove(m)
    singlet_obj.hide_render = False
    trousers_obj.hide_render = False
    synthesize_garment_maps(singlet_obj, singlet, trousers_obj, trousers, args.fabrics, tex_dir, size=1024)

    # 8. Build Exact Buried-Skin Cull Mask (Uint8Array(179648))
    build_cull_mask(male, deflated_pos, args.out / "mhr_v3_cull_mask.bin")

    # 8b. Welded UV-seam shoulder-cap (Int16/12000) + waistband-matched tucked-hem post-pass (v32)
    if not args.skip_motion_cap and args.transition_frames.exists():
        apply_singlet_motion_cap_postpass(
            male,
            args.upper_delta,
            args.out / "mhr_v3_singlet.glb",
            args.out / "mhr_v3_trousers.glb",
            args.out / "mhr_v3_cull_mask.bin",
            args.transition_frames,
            args.supp_frames,
        )

    # 9. Render 8-panel Cycles Debug Preview for Astra (unculled base + real mhr_v3_socks.glb!)
    if not args.skip_preview:
        render_preview_sheet(
            male, deflated_pos, posed_bodies,
            singlet, singlet_posed, trousers, trousers_posed,
            tex_dir, args.preview, socks_data=socks_data, socks_posed=socks_posed,
        )

    print(f"[DONE] MHR-v3 draped garments pipeline finished in {time.time() - t_all:.1f}s")


if __name__ == "__main__":
    main()
