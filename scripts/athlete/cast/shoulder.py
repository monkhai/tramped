"""Pose-space correctives for the dressed shoulder.

A single blend between shirt and humerus winds the armpit almost half a
turn at full elevation. Fit a small set of static shapes on the actual
dressed triangles. The game samples the displacement and normal in the
bind frame. No solver, history or new skeleton controls run during play.
"""

from typing import NamedTuple

import numpy as np
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import splu
from scipy.spatial.transform import Rotation

from retarget import around_x, normals, smooth


class Section(NamedTuple):
    angle: float
    spread: float
    twist: float
    unwind: float
    # Local softer deltoid and scapular targets in millimetres.
    front: float
    inward: float
    lift: float
    back: float
    radius: float
    passes: int = 4


# Forward rotations, then the wide arm. The order is shared with
# web/cast/shoulder.js. The anchors are in the fitted game frame.
SECTIONS = (
    Section(-48, 6, 0, -6, 0, 6, 5, 3, 48),
    Section(0, 5, -4, 0, 0, 0, 0, 0, 45),
    Section(56, 6, 0, 7, 0, 6, 8, 6, 58, 3),
    Section(112, 5.6, -2, 34, 7, 12, 17, 18, 80),
    Section(148, 2.7, -11.27, 65, -4, 16, 23, 25, 78),
    Section(180, -3.36, -16, 107, -9, 26, 33, 35, 80),
    Section(121, 44, -4, 47, 0, 12, 8, 16, 82, 5),
)

# In the narrower sleeveless fit, carry the strap over the crest with
# less inward pull at the socket. All driver angles match the same key.
OVERHEAD_LEOTARD = SECTIONS[5]._replace(unwind=141, front=-16, inward=18, back=28,
                                       radius=78)

SOCKET = np.array([0., .53, .188])


def frame(section):
    """Match the two clavicle arcs and signed ZXY rotations of the driver."""
    pitch = section.angle
    high = .064*smooth(pitch, 65, 175) + .063*smooth(pitch, 93, 179)
    origin = around_x(-np.degrees(high)) @ np.array([0., .16, .188])
    origin[1] += .37
    turn = Rotation.from_euler('ZXY', [pitch, -section.spread, -section.twist],
                               degrees=True)
    return origin, turn


def original(points, weight, socket, turn):
    """Dual-quaternion chest/shoulder blend, before adding the corrective."""
    arm = turn * Rotation.from_euler('X', 36, degrees=True)
    q = arm.as_quat()
    translation = socket - arm.apply(SOCKET)
    dual = .5*(np.cross(translation, q[:3])+translation*q[3])
    real = weight[:, None]*q
    real[:, 3] += 1.-weight
    rotation = Rotation.from_quat(real)
    v = real[:, :3]
    factor = 2.*weight/np.sum(real*real, axis=1)
    offset = real[:, 3:4]*dual+np.cross(v, dual)+.5*v*np.dot(translation, q[:3])
    return rotation.apply(points) + factor[:, None]*offset, rotation


def anchors(p, weight, socket, turn, section):
    # Distribute twist along the muscle. Leave the shaft beyond the
    # deltoid insertion in the arm's actual reference frame.
    along = -((p-SOCKET) @ around_x(-36))[:, 1]
    unwind = section.unwind*(1.-smooth(along, .017, .247))
    target = (turn * Rotation.from_euler('Y', unwind, degrees=True)
              * Rotation.from_euler('X', 36, degrees=True))
    fade = (0., 1.) if section.angle <= 0 else (
        (.14, .84) if section.angle == 180 else (.094, .864))
    u = smooth(weight, *fade)
    mix = target.as_quat()*u[:, None]
    mix[:, 3] += 1.-u
    rotation = Rotation.from_quat(mix)
    x = rotation.apply(p-SOCKET)+SOCKET+u[:, None]*(socket-SOCKET)
    x[:, 0] += .001*section.front*u*(1.-smooth(along, .056, .21))
    x[:, 1] += .001*section.lift*u*(1.-smooth(along, .045, .19))
    x[:, 2] -= .001*section.inward*u*(1.-smooth(along, .030, .20))
    x[:, 1] += (.001*section.back*(1.-u)*smooth(p[:, 2], .05, .142)
                * smooth(p[:, 1], .322, .56))
    return x, rotation.as_matrix()


def matrix_times(m, v):
    return np.einsum('nij,nj->ni', m, v)


def relax(p, faces, amount, section, goal, axes):
    """Local/global as-rigid-as-possible fit with soft position constraints.

    Use positive cotangent weights. The small upper limit keeps very thin
    binding triangles from pinning an entire neighbouring panel.
    """
    i, j, k = (faces[:, order].ravel() for order in ((0, 1, 2), (1, 2, 0), (2, 0, 1)))
    a, b = p[i]-p[k], p[j]-p[k]
    twice = np.linalg.norm(np.cross(a, b), axis=1)
    area = np.bincount(i, twice, minlength=len(p))/6.
    edge = .5*np.clip((a*b).sum(axis=1)/np.maximum(twice, 1.e-13), .08, 6.)
    adj = coo_matrix((edge, (i, j)), shape=(len(p), len(p))).tocsr()
    adj = adj + adj.T
    pin = area*((1000./section.radius)**2 + 1.e4*(1.-amount)**2/np.maximum(1.e-5, amount))
    laplace = diags(pin+np.asarray(adj.sum(axis=1)).ravel()) - adj
    solve = splu(laplace.tocsc()).solve
    diff = p[i]-p[j]

    def project(rotations):
        targets = .5*edge[:, None]*matrix_times(rotations[i]+rotations[j], diff)
        rhs = goal*pin[:, None]
        np.add.at(rhs, i, targets)
        np.add.at(rhs, j, -targets)
        return solve(rhs)

    y = project(axes)
    align = .56 if section.angle == 180 else .53
    for _ in range(section.passes):
        tensor = (y[i]-y[j])[:, :, None]*diff[:, None, :]*edge[:, None, None]
        local = np.zeros((len(p), 3, 3))
        np.add.at(local, i, tensor)
        np.add.at(local, j, tensor)
        u, _, vt = np.linalg.svd(local+axes*area[:, None, None]*align)
        u[:, :, 2] *= np.sign(np.linalg.det(u)*np.linalg.det(vt))[:, None]
        y = project(u @ vt)
    return y, adj


def finish(p, y, amount, section, adj):
    """Restore broad volumes and soften only the inner arm crease."""
    if section.angle <= 0:
        return
    if section.angle == 180:
        full = smooth(y[:, 1], .536, .625)*(1.-smooth(y[:, 1], .672, .747))*amount
        y[:, 0] += full*(.18*y[:, 0]+.009)
        y[:, 2] -= full*(.005+.04*(y[:, 2]-.165))
        y[:, 1] += (.017*smooth(y[:, 1], .44, .598)*(1.-smooth(y[:, 1], .6, .669))
                    * smooth(y[:, 2], .053, .115)*(1.-smooth(y[:, 2], .125, .19))*amount)
        high = smooth(y[:, 1], .542, .601)*(1.-smooth(y[:, 1], .658, .743))
        rise = amount*smooth(y[:, 1], .605, .684)*(1.-smooth(y[:, 1], .680, .772))
        y[:, 0] += rise*(.145*y[:, 0]-.013)
        y[:, 2] += rise*.0025
        move = .62*amount*high*smooth(y[:, 2], .087, .113)*(1.-smooth(y[:, 2], .183, .218))
        count = 7
    else:
        inner = (smooth(p[:, 0], -.036, .022)*smooth(p[:, 1], .345, .41)
                 * (1.-smooth(p[:, 1], .47, .524)))
        move = .58*amount*inner*smooth(p[:, 2], .122, .169)*(1.-smooth(p[:, 2], .193, .228))
        count = 4 if section.spread > 40 else 8
    adj.data.fill(1.)
    total = np.asarray(adj.sum(axis=1))
    for _ in range(count):
        y += move[:, None]*(adj @ y/total-y)


def deltoid(y, amount, weight, adj):
    """Ease the raised shoulder into the upper arm, preserving its volume.

    Fit only the outer surface of this shoulder key. The top of the chest
    and the elbow remain fixed. Coordinates are metres in the reflected
    posed frame, before conversion to the shared bind-space table.
    """
    h = y[:, 1]
    shaft = smooth(h, .546, .621)*(1.-smooth(h, .680, .770))*amount*smooth(weight, .28, .76)
    x = -.010+.017*smooth(h, .579, .745)
    z = .161-.012*smooth(h, .557, .811)
    width = .057-.010*smooth(h, .548, .744)
    depth = .061-.017*smooth(h, .587, .746)
    dx, dz = y[:, 0]-x, y[:, 2]-z
    r = np.hypot(dx/depth, dz/width)
    delta = (1./np.maximum(.65, r)-1.)*shaft*.83
    y[:, 0] += delta*dx
    y[:, 2] += delta*dz
    move = .58*amount*smooth(h, .458, .548)*(1.-smooth(h, .655, .733))*smooth(y[:, 2], .074, .12)
    total = np.asarray(adj.sum(axis=1))
    for _ in range(6):
        y += move[:, None]*(adj @ y/total-y)


def solve(points, faces, indices, skin, female):
    # Reflect the left side for the solve. Keep every original asymmetry,
    # and include a fixed one-ring boundary so the patch has no open seam.
    p = points.copy()
    side = np.sign(p[:, 2])
    p[:, 2] = np.abs(p[:, 2])
    h, z = p[:, 1], p[:, 2]
    along = .587785*(z-.188)-.809017*(h-.53)
    amount = (smooth(h, .279, .411)*smooth(z, .048, .133)
              * (1.-smooth(h, .583, .646))*(1.-smooth(along, .123, .238)))
    amount[(skin*np.isin(indices, [4, 6, 12])).sum(axis=1) > .32] = 0.
    local = faces[(amount[faces] > 0).any(axis=1)].copy()
    verts = np.unique(local)
    left = side[local[:, 0]] < 0
    local[left] = local[left, ::-1]
    local = np.searchsorted(verts, local)
    p, amount = p[verts], amount[verts]
    weight = (skin*np.isin(indices, [5, 11])).sum(axis=1)[verts]
    normals0 = normals(p, local)
    fields = []
    for section in SECTIONS:
        if female and section.angle == 180:
            section = OVERHEAD_LEOTARD
        socket, turn = frame(section)
        baseline, reference = original(p, weight, socket, turn)
        goal, axes = anchors(p, weight, socket, turn, section)
        y, adj = relax(p, local, amount, section, goal, axes)
        y = baseline + amount[:, None]*(y-baseline)
        finish(p, y, amount, section, adj)
        if section is OVERHEAD_LEOTARD:
            deltoid(y, amount, weight, adj)
        shift = reference.inv().apply(y-baseline)
        normal = (reference.inv().apply(normals(y, local))-normals0)*amount[:, None]
        shift[:, 2] *= side[verts]
        normal[:, 2] *= side[verts]
        fields.append(np.column_stack((shift, normal)))
    fields = np.asarray(fields)
    if not np.isfinite(fields).all() or np.max(np.abs(fields[:, :, :3])) > .21:
        raise ValueError('Invalid fitted shoulder surface')
    return verts, fields
