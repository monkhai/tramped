"""Replace the MHR v1.2.2 LOD0 facial disk in the offline cast only."""

import numpy as np


def _boundary(cut, faces):
    # Each removed triangle with one deleted corner contributes a possible
    # rim edge. Opposite pairs are internal to the cut and cancel.
    i = np.argmax(cut[faces], axis=1)
    t = np.arange(len(faces))
    edges = set(zip(faces[t, (i+1) % 3], faces[t, (i+2) % 3]))
    link = {a: b for a, b in edges if (b, a) not in edges}
    rim = [min(link)]
    for _ in range(len(link)-1):
        rim.append(link[rim[-1]])
    if len(set(rim)) != 236 or link[rim[-1]] != rim[0]:
        raise ValueError("Expected a single LOD0 facial boundary")
    return np.asarray(rim)


def _cross(a, b):
    return a[:, 0]*b[:, 1] - a[:, 1]*b[:, 0]


def _disk(border):
    # Work in the neutral frontal chart so both identities get identical
    # indices. Clip short switchbacks before joining the outermost ring.
    rim = np.arange(len(border))
    triangles = []
    while True:
        p = border[rim]
        edge = np.roll(p, -1, axis=0) - p
        steep = _cross(p, edge) < .6*np.linalg.norm(edge, axis=1)
        if not steep.any():
            break
        turn = _cross(np.roll(edge, 1, axis=0), edge)
        i = np.argmax(np.where(steep | np.roll(steep, 1), turn, -np.inf))
        if turn[i] <= 0:
            raise ValueError("Invalid facial outline")
        triangles.append((rim[i-1], rim[i], rim[(i+1) % len(rim)]))
        rim = np.delete(rim, i)

    # One point at the pole, then roughly 3 mm spacing in both directions.
    rings = 26
    points = [np.zeros((1, 2))]
    inner = np.array([len(border)])
    for r in range(1, rings+2):
        if r <= rings:
            angle = np.arange(6*r) * (2*np.pi/(6*r))
            points.append(np.column_stack((np.cos(angle), np.sin(angle))) * (r/(rings+1)))
            outer = inner[-1]+1 + np.arange(len(angle))
        else:
            outer = rim
            angle = np.unwrap(np.arctan2(p[:, 1], p[:, 0]))
        # Join each edge to the nearest inner sample at its angular midpoint.
        n = len(inner)
        mid = (angle + np.r_[angle[1:], angle[0]+2*np.pi]) * (n/(4*np.pi))
        at = np.rint(mid).astype(int)
        for i, j in enumerate(at):
            triangles.append((outer[i], outer[(i+1) % len(outer)], inner[j % n]))
            if n > 1:
                start = at[i-1] if i else at[-1]-n
                triangles.extend((outer[i], inner[(k+1) % n], inner[k % n])
                                 for k in range(start, j))
        inner = outer
    return np.vstack(points), np.asarray(triangles, dtype=np.int32)


def _surface(anchor, xyz, uv):
    # Low-order convex envelope with a narrower arc toward the chin.
    # Fit all three game coordinates together to carry the fitted head's
    # tilt, breadth and profile. No samples from inside the cut are used.
    def basis(q):
        u, v = q.T
        sag = .16*v*v + u*u*(.55 + .45*u*u + np.maximum(-v, 0.)**3)
        return np.column_stack((np.ones(len(u)), u, v, sag))

    # Compact C2 radial interpolation of the residual at the rim and its
    # exterior neighbours. Only the outer 30 mm inherit local curvature.
    def kernel(q):
        d = np.linalg.norm(q[:, None] - anchor, axis=2) / .42
        return np.maximum(1.-d, 0.)**4 * (1.+4.*d)

    a = basis(anchor)
    frame = np.linalg.lstsq(a, xyz, rcond=None)[0]
    K = kernel(anchor)
    K.flat[::len(K)+1] += 1.e-6
    delta = np.linalg.solve(K, xyz-a@frame)
    extra = basis(uv) @ frame
    for i in range(0, len(uv), 128):
        extra[i:i+128] += kernel(uv[i:i+128]) @ delta
    return extra


def _fair(raw, xyz, keep, disk, extra, triangles, cap_count):
    # Smooth through the seam in a spherical chart. The frontal projection
    # alone is nearly edge-on at the temples. Moving points along rays keeps
    # the triangles spread out there and avoids shrinking the whole head.
    y, z = raw[keep, 1:].T
    near = np.flatnonzero((y > 149.) & (y < 169.) & (z > 5.))
    p = np.vstack((xyz[keep[near]], extra))
    lookup = np.full(len(keep)+len(extra), -1, dtype=np.int32)
    lookup[np.r_[near, len(keep):len(lookup)]] = np.arange(len(p))
    t = lookup[triangles]
    t = t[(t >= 0).all(axis=1)]

    def ramp(x, a, b):
        s = np.clip((x-a)/(b-a), 0., 1.)
        return s*s*(3.-2.*s)

    # Leave the pinnae, submental contour, hair roots and central dome fixed.
    level = np.r_[y[near], 160. + 7.6*disk[:, 1]]
    lateral = np.r_[raw[keep[near], 0], 6.8*disk[:, 0]]
    jaw = 151.2 + 2.2*ramp(np.abs(lateral), 1.5, 6.3)
    fade = ramp(level, jaw, jaw+2.1) * (1.-ramp(level, 164., 166.))
    fade *= np.r_[ramp(z[near], 6.7, 8.35), ramp(np.linalg.norm(disk, axis=1), .4, .76)]
    active = np.flatnonzero(fade > 0.)

    def normals(points):
        a, b, c = points[t.T]
        return np.cross(b-a, c-a)

    original = normals(p)
    ray = p - (extra[0] - [.1, 0., 0.])
    radius = np.linalg.norm(ray, axis=1)
    ray /= radius[:, None]
    area = np.linalg.norm(normals(ray), axis=1)
    weight = np.bincount(t.ravel(), np.repeat(area, 3), minlength=len(p))

    # Fit radius and slope over a roughly 14 mm neighbourhood. Integrate
    # by solid angle so the denser original skin cannot pull a ridge into
    # the coarser disk. Only the offline bake performs these small solves.
    x, y, z = ray.T
    basis = np.column_stack((np.ones(len(p)), np.arctan2(z, x), np.arcsin(y)))
    moments = (basis*weight[:, None])[:, :, None] * np.c_[basis, radius][:, None, :]
    for start in range(0, len(active), 128):
        i = active[start:start+128]
        k = np.maximum(ray[i] @ ray.T - .9, 0.)
        k *= k*k
        eq = (k @ moments.reshape(len(p), 12)).reshape(-1, 3, 4)
        fit = np.linalg.solve(eq[:, :, :3], eq[:, :, 3:])[:, :, 0]
        delta = np.sum(basis[i]*fit, axis=1) - radius[i]
        p[i] += ray[i] * (fade[i]*delta)[:, None]

    result = normals(p)
    changed = (fade[t] > 0.).any(axis=1)
    aligned = np.einsum("ij,ij->i", result, original)
    if not (np.all(result[-cap_count:, 0] > 0.) and np.all(aligned[changed] > 0.)):
        raise ValueError("Fold in cranial patch")
    # Keep the original vertex order for skin weights and baked visibility.
    collar = active[active < len(near)]
    xyz[keep[near[collar]]] = p[collar]
    return p[len(near):]


def patch(raw, xyz, faces):
    """Smooth the border in place on xyz. Return keep, extra and welded faces."""
    uv = (raw[:, :2] - [0., 160.]) / [6.8, 7.6]
    cut = (raw[:, 2] > 7.5) & (np.einsum("ij,ij->i", uv, uv) < 1.)
    count = cut[faces].sum(axis=1)
    keep = np.flatnonzero(~cut)
    retained = faces[count == 0]
    rim = _boundary(cut, faces[count == 1])
    touch = np.zeros(len(raw), dtype=bool)
    touch[rim] = True
    anchors = np.unique(retained[touch[retained].any(axis=1)])
    disk, cap = _disk(uv[rim])
    extra = _surface(uv[anchors], xyz[anchors], disk)

    # Close the disk with the reversed seam for a local directed-edge test.
    ring = np.arange(len(rim))
    a = np.r_[cap.ravel(), np.roll(ring, -1)]
    b = np.r_[np.roll(cap, -1, axis=1).ravel(), ring]
    size = len(rim)+len(extra)
    edges = np.unique(a*size+b)
    if len(edges) != len(a) or not np.array_equal(edges, np.sort(b*size+a)):
        raise ValueError("Non-manifold cranial patch")

    index = np.empty(len(raw), dtype=np.int32)
    index[keep] = np.arange(len(keep))
    end = len(keep)+len(extra)
    if end >= 65536:
        raise ValueError("Cast exceeds 16-bit index budget")
    local = np.r_[index[rim], np.arange(len(keep), end, dtype=np.int32)]
    triangles = np.vstack((index[retained], local[cap]))
    extra = _fair(raw, xyz, keep, disk, extra, triangles, len(cap))
    return keep, extra, triangles
