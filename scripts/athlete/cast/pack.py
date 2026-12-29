"""Bake dressed, faceless game assets derived from MHR v1.2.2 (Apache-2.0).

Only the resulting adult builds, game joint weights and pose visibility
are needed by the browser. No model parameters or facial data are loaded
at runtime. Run this script before and after the optional Cycles pass.
"""
import argparse
import gzip
import json
from pathlib import Path
import struct

import numpy as np

import blank
import hands
import panels
import shoulder
import slacks
import stockings
from retarget import bodies
from tailoring import refine


def fabric(c):
    hands.fit(c)
    # Delete all original face data before allocating cloth vertices.
    keep, extra, faces = blank.patch(c.raw, c.p, c.f)
    c.p = np.vstack((c.p[keep], extra))
    c.f = faces.astype(np.int32, copy=False)
    c.weights = np.vstack((c.weights[keep], np.zeros((len(extra), 17))))
    c.weights[len(keep):, 4] = 1.
    edges = refine(c)
    if not c.female:
        slacks.fit(c)
    panels.fit(c)
    stockings.fit(c)
    # Never emit an undressed figure, even when testing a new identity.
    y = c.p[:, 1]
    trunk = c.arm < .1
    if not c.female:
        # The two garments overlap. The waistband tilts on the figure,
        # so neither garment has an exposed edge at the yoke.
        c.cloth[trunk & (y > .065) & (y < .21)] = .05
    if c.female:
        # Check the torso, gusset and seat independently of the pattern.
        x, _, z = c.p.T
        covered = ((y > .048) |
                   ((np.abs(z) < .034) & (y > -.099)) |
                   ((x < -.04) & (np.abs(z) < .102) & (y > -.081)))
        core = trunk & covered & (y < .34)
    else:
        core = trunk & (y > -.049) & (y < .34)
    if np.any(c.cloth[core] <= 0):
        raise ValueError('Incomplete clothing cut')
    points, faces = c.p, c.f
    cuts = np.column_stack((c.cloth, c.sock, c.arm, c.leg))
    # Four weights are enough after folding twist groups onto the skeleton.
    indices, skin = hands.bind(c, keep, edges)
    if skin.sum(axis=1).min() < .98:
        raise ValueError('Lost significant joint influences')
    skin = np.rint(65535.*skin/skin.sum(axis=1, keepdims=True)).astype(int)
    skin[:, 0] += 65535 - skin.sum(axis=1)
    indices[skin == 0] = 0
    return points, faces, cuts, indices, skin


def light_planes(folder, who, points, faces, cuts):
    # Vertex visibility is attached to the exact *dressed* mesh. The
    # artist can rebake poses without reprojecting individual UV maps.
    output = np.full((12, len(points)), 160, dtype='u1')
    output[10:] = 0
    if folder is None:
        return output
    order = json.loads((Path(__file__).resolve().parents[3] /
                        'web/visuals/shading.json').read_text())['order']
    if len(order) != 9:
        raise ValueError("ATH5 reserves channel 9 and stores hand release in channels 10 and 11")
    neighbours = np.bincount(faces.ravel(), minlength=len(points))
    def visibility(file):
        a = np.fromfile(file, dtype='<f4').astype(float)
        if a.shape != (len(points),) or not np.all((a >= 0) & (a <= 1.0001)):
            raise ValueError(f'Incorrect visibility samples in {file}')
        # Smooth once along the surface rather than across adjacent fingers.
        n = np.zeros_like(a)
        for i in range(3):
            x, y, z = faces[:, i], faces[:, (i+1)%3], faces[:, (i+2)%3]
            n += np.bincount(x, a[y]+a[z], minlength=len(a))
        return .54*a + .23*n/np.maximum(neighbours, 1)
    for index, pose in enumerate(order):
        directory = folder/who/pose
        v = visibility(directory/'0-closed.f32')
        release = None
        if pose in ('standing', 'straight', 'tuck', 'pike'):
            clear = visibility(directory/'0-open.f32')
            # Keep hand shadows at a closed grip while avoiding stains on
            # exposed legs on the approach or a partial opening.
            release = np.maximum(0., clear-v) * (cuts[:, 3] > .2)
            if pose in ('standing', 'straight'):
                v += .83*release
        depth = np.where(cuts[:, 0] > 0., .85, .76)
        depth = np.where(points[:, 1] > .59, .58, depth)
        output[index] = np.clip(np.rint(160*(1.-depth*(1.-v))), 24, 160)
        if pose in ('tuck', 'pike'):
            output[10+int(pose == 'pike')] = np.minimum(160-output[index], np.rint(160*depth*release))
    return output


def delta(series, fmt):
    a = series.astype(fmt).ravel()
    a[1:] -= a[:-1]
    return a.tobytes()


def corrective_streams(xyz, faces, indices, skin, female):
    verts, fields = shoulder.solve(xyz/32767., faces, indices, skin/65535., female)
    # Store only the affected patch. The other vertices have row zero.
    move = np.rint(fields[:, :, :3]*12000.)
    tilt = np.rint(fields[:, :, 3:]*63.)
    active = np.any((move != 0) | (tilt != 0), axis=(0, 2))
    verts = verts[active]
    if len(verts) >= 65536:
        raise ValueError('Shoulder patch exceeds row range')
    rows = np.zeros(len(xyz), dtype='<u2')
    rows[verts] = np.arange(1, len(verts)+1)
    return [delta(rows, '<u2'),
            delta(move[:, active].transpose(0, 2, 1), '<i2'),
            delta(tilt[:, active].transpose(0, 2, 1), 'i1')]


def dress(c, folder, light):
    who = 'female' if c.female else 'male'
    points, faces, cuts, indices, skin = fabric(c)
    n = len(points)
    if n > 155000 or not np.isfinite(points).all() or np.abs(points).max() >= 1.:
        raise ValueError('Body outside packing bounds')
    if faces.min() < 0 or faces.max() >= n or not np.isfinite(cuts).all():
        raise ValueError('Invalid topology or cut')
    xyz = np.rint(points*32767)
    levels = light_planes(light, who, points, faces, cuts)
    # Column-major deltas for spatially coherent values and low-entropy
    # joint indices. United surface, no duplicated UV seams.
    streams = [
        struct.pack('<4sIII', b'ATH5', n, len(faces), int(c.female)),
        delta(faces, '<u4'), delta(xyz.T, '<i2'),
        delta(np.rint(np.clip(cuts[:, :2].T, -.12, .12)*250000), '<i2'),
        np.rint(255*cuts[:, 2:].T).astype('u1').tobytes(),
        indices.T.astype('u1').tobytes(), delta(skin.T[:3], '<u2'),
        delta(levels, 'u1'),
        *corrective_streams(xyz, faces, indices, skin, c.female),
    ]
    packed = gzip.compress(b''.join(streams), compresslevel=9, mtime=0)
    folder.mkdir(parents=True, exist_ok=True)
    (folder/(who+'.bin')).write_bytes(packed)
    print(who, n, 'vertices', len(faces), 'triangles', len(packed), 'bytes',
          'coverage', int(np.sum(cuts[:, 0] > 0)), 'visibility',
          np.percentile(levels[:9], [1, 25, 50, 95]))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--visibility', type=Path)
    args = parser.parse_args()
    for subject in bodies(args.source):
        dress(subject, args.out, args.visibility)
