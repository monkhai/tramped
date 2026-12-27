"""Fit the two adult bodies to the game's existing skeleton, entirely offline.

The neutral skin is the MHR v1.2.2 full-resolution model (Apache 2.0).
The new skeleton has no face or finger controls. All coordinates passed
to the clothing patterns and the desktop geometry are game metres.
"""
from types import SimpleNamespace
from pathlib import Path

import numpy as np

from identity import identity


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1.e-14)


def normals(p, f):
    """Area-weighted normal of the complete garment and skin surface."""
    a, b, c = p[f.T]
    face = np.cross(b-a, c-a)
    return unit(np.column_stack([
        sum(np.bincount(row, field, minlength=len(p)) for row in f.T)
        for field in face.T
    ]))


def smooth(x, low, high):
    t = np.clip((x-low)/(high-low), 0., 1.)
    return t*t*(3.-2.*t)


def around_x(degrees):
    a = np.deg2rad(degrees)
    c, s = np.cos(a), np.sin(a)
    return np.array([[1., 0., 0.], [0., c, -s], [0., s, c]])


def around_y(degrees):
    a = np.deg2rad(degrees)
    c, s = np.cos(a), np.sin(a)
    return np.array([[c, 0., s], [0., 1., 0.], [-s, 0., c]])


def frame(axis, forward):
    up = -unit(np.asarray(axis, dtype=float))
    lateral = unit(np.cross(forward, up))
    return np.column_stack([np.cross(up, lateral), up, lateral])


def segment(a, b, c, d, forward, facing, p):
    # A linear change of scale along the shaft preserves the radius of
    # both joints. Ease the scale out before extrapolating past the bone.
    u, v = b-a, d-c
    direction = frame(u, forward)
    q = (p-a) @ direction
    extra = np.clip(-q[:, 1]/np.linalg.norm(u), 0., 1.)
    q[:, 1] -= extra*(np.linalg.norm(v)-np.linalg.norm(u))
    return q @ frame(v, facing).T + c


def map_axes(array, origin):
    return (array-origin)[:, [2, 1, 0]] * np.array([.01, .01, -.01])


def anchor_positions(rig):
    """Inverse of the published bind transforms (xyzw, centimetres)."""
    m = rig['inverse_bind_pose'].astype(float)
    v = -m[:, :3] / m[:, 7:]
    u = -m[:, 3:6]
    t = 2.*np.cross(u, v)
    return v + m[:, 6:7]*t + np.cross(u, t)


def regions(idx, w):
    # base, the three vertebral controls, neck, then shoulder through
    # ankle on the right and the same six controls on the left. MHR's
    # twist weights carry the biceps and calf even at the bind pose.
    palette = np.zeros(127, dtype=int)
    palette[34:38] = [0, 1, 2, 3]
    palette[110:] = 4
    for a, l, k in [(38, 18, 5), (74, 2, 11)]:
        palette[a] = 3
        palette[a+1:a+3] = [k, k+1]
        palette[a+3:a+27] = k+2
        palette[a+27:a+31] = k+1
        palette[a+31:a+36] = k
        palette[l:l+2] = [k+3, k+4]
        palette[l+2:l+7] = k+5
        palette[l+7:l+11] = k+4
        palette[l+11:l+16] = k+3
    result = np.zeros((len(w), 17))
    np.add.at(result, (np.arange(len(w))[:, None], palette[idx]), w)
    return result / result.sum(axis=1, keepdims=True)


def arm_bind(v, j, sign):
    """Place each arm in the 36 degree spread used at binding.

    Use the actual elbow plane and the across-knuckle axis. Distribute
    forearm roll from elbow to wrist without squeezing the radius.
    """
    a = 38 if sign > 0 else 74
    s, e, w = j[[a+1, a+2, a+4]]
    hand, across = j[a+17]-w, j[a+18]-j[a+6]
    u, f = e-s, w-e
    shoulder = np.array([0., .53, .188*sign])
    swing = around_x(-sign*36.)
    y = swing[:, 1]
    x = swing[:, 0]
    elbow, wrist = shoulder-.30*y, shoulder-.555*y
    upper = segment(s, e, shoulder, elbow, f, x, v)
    fore = frame(f, -u)
    palm = frame(hand, across)
    roll = fore.T @ palm[:, 0]
    angle = np.arctan2(roll[2], roll[0])
    q = (v-e) @ fore
    t = np.clip(-q[:, 1]/np.linalg.norm(f), 0., 1.)
    q[:, 1] -= t*(.255-np.linalg.norm(f))
    theta = angle*smooth(t, .08, 1.)
    co, si = np.cos(theta), np.sin(theta)
    q[:, 0], q[:, 2] = co*q[:, 0]+si*q[:, 2], co*q[:, 2]-si*q[:, 0]
    lower = q @ swing.T + elbow
    fingers = ((v-w) @ palm) @ swing.T + wrist
    return upper, lower, fingers


def leg_bind(v, j, sign):
    i = 18 if sign > 0 else 2
    hip, knee, ankle = j[i:i+3]
    root = np.array([0., 0., .078*sign])
    spread = around_x(-sign*7.)
    patella = root + spread @ np.array([0., -.445, -.021*sign])
    joint = patella + spread @ np.array([0., -.43, -.016*sign])
    x = np.array([1., 0., 0.])
    upper = segment(hip, knee, root, patella, x, x, v)
    lower = segment(knee, ankle, patella, joint, x, x, v)
    # The source stance is turned out. Bend about the game's ankle.
    foot = ((v-ankle) @ around_y(6.09*sign).T) @ spread.T + joint
    return upper, lower, foot


def measure(raw, joints, points, f, idx, w, female):
    origin = joints[2]*np.array([0., 1., 1.])
    v, j = map_axes(points, origin), map_axes(joints, origin)
    weights = regions(idx, w)
    torso = v.copy()
    # Keep the natural spinal curve between the hips and the neck.
    # The shoulders, jaw and nape must rise with the taller skeleton.
    torso[:, 1] += .016*smooth(v[:, 1], .08, .53) + .02*smooth(v[:, 1], .49, .64)
    torso[:, 0] -= .014*smooth(v[:, 1], .46, .64)
    result = weights[:, :5].sum(axis=1, keepdims=True)*torso
    for side, first in [(1, 5), (-1, 11)]:
        for offset, compute in [(0, arm_bind), (3, leg_bind)]:
            part = weights[:, first+offset:first+offset+3]
            mask = part.sum(axis=1) > 0.
            segment_points = compute(v[mask], j, side)
            result[mask] += sum(p*part[mask, i, None] for i, p in enumerate(segment_points))

    # These two measuring frames never move with animation. They are
    # used by the cutting patterns, not as alternative surface meshes.
    a, l = result.copy(), result.copy()
    for sign in [1, -1]:
        section = result[:, 2]*sign > 0.
        for coords, origin, angle in [(a, (0., .53, sign*.188), 36.), (l, (0., 0., sign*.078), 7.)]:
            coords[section] = (result[section]-origin) @ around_x(angle*sign).T + origin
    arm = weights[:, [5, 6, 7, 11, 12, 13]].sum(axis=1)
    leg = weights[:, [8, 9, 10, 14, 15, 16]].sum(axis=1)
    return SimpleNamespace(female=female, raw=raw, idx=idx, w=w, p=result, f=f,
                           weights=weights, arm=arm, leg=leg, a=a, l=l,
                           normals=normals(result, f),
                           cloth=np.full(len(v), -.2), sock=np.full(len(v), -.2))


def bodies(source):
    source = Path(source)
    with np.load(source / 'rig.npz', allow_pickle=False) as rig:
        joints = anchor_positions(rig)
    with np.load(source / 'lod0.npz', allow_pickle=False) as data:
        raw, f = data['base_shape'].astype(float), data['faces']
        if raw.shape != (73639, 3) or f.shape != (147274, 3):
            raise ValueError('Expected MHR v1.2.2 LOD0')
        w, idx = data['skin_weights'], data['skin_indices']
        modes = data['shape_vectors'][:20].copy()
        for female in (False, True):
            points = raw + np.einsum('i,ijk->jk', identity(female), modes)
            yield measure(raw, joints, points, f, idx, w, female)
