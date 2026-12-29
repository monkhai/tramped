"""Give the cloth enough resolution for seams without subdividing the whole rig."""

import numpy as np

from retarget import around_x, normals, smooth


def condition(c):
    """Ease the sternum into the lower ribs and place the waist under the chest."""
    x, y, z = c.p.T
    body = (1.-smooth(c.arm, .04, .35))*(1.-smooth(c.leg, 0., .09))
    front = smooth(x, -.016, .082)
    waist = smooth(y, .042, .205)*smooth(y, .410, .288)
    if c.female:
        shape = .012*np.exp(-((y-.418)/.066)**2)
        x += body*(front*shape-.016*waist)
    else:
        fill = .014*np.exp(-((y-.387)/.043)**2)
        x += body*(front*fill-waist*(.012+.011*front))
        # Keep the flanks flatter than the gathered shirt.
        z *= 1.-.026*body*smooth(y, .093, .17)*smooth(y, .278, .212)


def remesh(f, p, lengths):
    """Bisect a shared edge only once. Green faces join regions of unequal density."""
    i = f.ravel()
    j = np.roll(f, -1, axis=1).ravel()
    selected = np.sum((p[i]-p[j])**2, axis=1) > np.minimum(lengths[i], lengths[j])**2
    n = len(p)
    key = np.minimum(i, j).astype('i8')*n+np.maximum(i, j)
    unique, mapping = np.unique(key[selected], return_inverse=True)
    edge = np.full(len(i), -1, dtype=np.int32)
    edge[selected] = n+mapping
    edge = edge.reshape(-1, 3)
    count = np.sum(edge >= 0, axis=1)
    out = [f[count == 0]]

    def triangle(*args):
        out.append(np.column_stack(args))

    # Winding is the same as the source face in each case.
    a, b, d = f[count == 3].T
    e, g, h = edge[count == 3].T
    triangle(a, e, h)
    triangle(b, g, e)
    triangle(d, h, g)
    triangle(e, g, h)
    for k in range(3):
        a, b, d = np.roll(f, -k, axis=1).T
        e, g, h = np.roll(edge, -k, axis=1).T
        one = (count == 1) & (e >= 0)
        triangle(a[one], e[one], d[one])
        triangle(e[one], b[one], d[one])
        two = (count == 2) & (h < 0)
        triangle(e[two], b[two], g[two])
        # Compare the two diagonals of the remaining quadrilateral.
        da, db, dd = p[a[two]], p[b[two]], p[d[two]]
        diag = np.sum((2*da-db-dd)**2, axis=1) <= np.sum((2*dd-da-db)**2, axis=1)
        u, v, w, t = a[two], e[two], g[two], d[two]
        triangle(u[diag], v[diag], w[diag])
        triangle(u[diag], w[diag], t[diag])
        triangle(u[~diag], v[~diag], t[~diag])
        triangle(v[~diag], w[~diag], t[~diag])
    return np.vstack(out), unique//n, unique%n


def refine(c):
    def groups():
        c.arm = c.weights[:, [5, 6, 7, 11, 12, 13]].sum(axis=1)
        c.leg = c.weights[:, [8, 9, 10, 14, 15, 16]].sum(axis=1)
    groups()
    condition(c)
    x, y, z = c.p.T
    # Allocate vertices to the folded waist, crotch, straps and cuffs.
    # The hip origin is in metres. Keep palms, hair and feet unchanged.
    sleeve = (c.arm > .25) & (np.abs(z) < .523)
    upper = (c.arm < .6) & (c.leg < .85)
    length = np.full(len(x), np.inf)
    length[upper & (y > -.11) & (y < .62)] = .011
    length[upper & (y > .125) & (y < .26)] = .008
    if c.female:
        length[sleeve] = .010
        # Refine the curved bindings and their return onto the two hips.
        from panels import leg_opening
        length[(c.arm < .1) & (np.abs(leg_opening(c.p)) < .052)] = .0055
    else:
        length[(c.leg > .125) & (y > -.84)] = .011
        length[(c.leg > .125) & (y > -.84) & ((y < -.64) | (np.abs(y+.43) < .09))] = .008
        length[upper & (y > .36) & (y < .592)] = .008

    n = normals(c.p, c.f)
    faces, a, b = remesh(c.f, c.p, length)
    chord = c.p[b]-c.p[a]
    # Cubic Hermite midpoint from the two original tangent planes.
    def offset(i):
        return n[i]*np.sum(chord*n[i], axis=1)[:, None]
    mid = .5*(c.p[a]+c.p[b])+.085*(offset(b)-offset(a))
    c.p = np.vstack((c.p, mid))
    c.f = faces
    c.weights = np.vstack((c.weights, .5*(c.weights[a]+c.weights[b])))
    groups()
    c.a, c.l = c.p.copy(), c.p.copy()
    for s in (-1, 1):
        mask = c.p[:, 2]*s > 0.
        for local, joint, angle in [(c.a, [0., .53, s*.188], 36.), (c.l, [0., 0., s*.078], 7.)]:
            local[mask] = (c.p[mask]-joint) @ around_x(angle*s).T + joint
    c.normals = normals(c.p, c.f)
    c.sock, c.cloth = np.full((2, len(c.p)), -.2)
    return a, b
