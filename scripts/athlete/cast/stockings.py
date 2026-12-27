"""Fit low cotton socks on the continuous MHR surface, in game metres."""

import numpy as np

from retarget import around_x, smooth


def _bridge_toes(c, ids, q):
    # The toes already share a closed surface. Relax the knit across
    # the individual digits, retaining the asymmetric outline of the foot.
    local = np.full(len(c.p), -1, dtype=np.int32)
    front = np.flatnonzero(q[:, 0] > .080)
    local[ids[front]] = front
    faces = local[c.f[local[c.f[:, 0]] >= 0]]
    faces = faces[(faces >= 0).all(axis=1)]
    # Each directed edge occurs once in the oriented triangle mesh.
    a, b = faces.ravel(), faces[:, [1, 2, 0]].ravel()
    count = np.maximum(1, np.bincount(a, minlength=len(q)))
    blend = .64*smooth(q[:, 0], .105, .157)
    for _ in range(3):
        for coord in q.T:
            mean = np.bincount(a, coord[b], minlength=len(q)) / count
            coord += blend*(mean-coord)


def _last(q):
    """Register the heel, ball and pointed toe to the existing contact rig."""
    x, y, z = q.T
    reach = x.max()
    x += (0.2116/reach-1.)*x*smooth(x, .008, .094)*(1.-smooth(y, -.023, .022))

    # Set the pad depths independently. Keep the medial arch and the
    # rounded return under the calcaneus instead of flattening a section.
    d = -y
    heel = d[x < .010].max()
    ball = d[(x > .105) & (x < .177)].max()
    level = heel + (ball-heel)*smooth(x, .010, .105)
    d += (.0742-level)*smooth(d, -.018, level-.012)
    d -= .007*smooth(-x, .027, .054)*smooth(d, .028, .068)

    # Support planes of the existing sock, from heel contact through
    # the 73 degree toe point. The ball is flat but the last 20 mm roll
    # off over a succession of shorter pads. Match them in ankle space.
    tilt = np.deg2rad([-30., -18., -9., -4., 10., 18., 23., 36., 45., 55., 73.])
    reach = np.array([78.29, 77.57, 75.33, 73.52, 103.82, 127.21,
                      141.17, 172.61, 189.73, 204.27, 217.046]) / 1000.
    # At the front of the toe the knit wraps past vertical. Compress
    # along the local contact normal so the last few rings stay round.
    floor = np.full_like(x, .072)
    sine, cosine = np.sin(tilt), np.cos(tilt)
    d += .0025*smooth(x, .168, .187)*smooth(d, .048, .067)
    for a, b, h in zip(sine, cosine, reach):
        excursion = a*x + b*d - h
        push = np.maximum(0., excursion)
        push += np.maximum(.00065-np.abs(excursion), 0.)**2/.0026
        x -= a*push
        d -= b*push
    y[:] = -np.minimum(d, floor) + np.maximum(.0015-np.abs(d-floor), 0.)**2/.006

    # The ankle axes are 82 mm apart when the legs close. Ease the
    # medial edges into the gap without cutting a plane through the toes.
    z += .002*np.logaddexp(0., (-.0404-z)/.002)*(1.-smooth(y, .0, .040))


def fit(c) -> None:
    ids = np.flatnonzero((c.leg > .5) & (c.l[:, 1] < -.735))
    side = np.sign(c.p[ids, 2])
    spread = around_x(-7.)
    # Mirror both feet into one ankle frame. Positive Z is lateral.
    base = c.l[ids].copy()
    base[:, 1] += .875
    base[:, 2] = side*base[:, 2] - .041
    x, y, z = base.T
    normal = c.normals[ids].copy()
    normal[:, 2] *= side

    # A slight rise over the shin, with a rolled lip and a compressed
    # return. The plane gives the material a signed distance in metres.
    axis = np.array([.090, -1., -.035])
    scale = np.linalg.norm(axis)
    edge = (.090 + base @ axis) / scale
    thickness = .00145*smooth(edge, -.003, .003)
    thickness += .0026*np.exp(-((edge-.005)/.0055)**2)
    thickness -= .00065*np.exp(-((edge+.005)/.0045)**2)
    thickness -= .00055*np.exp(-((edge-.015)/.005)**2)

    # One oblique compression fold where the instep meets the ankle.
    flex = y - .43*(x-.050) + .19*z + .003
    thickness += smooth(x, .009, .042) * (
        .00145*np.exp(-((flex-.009)/.008)**2) - .00105*np.exp(-(flex/.006)**2))
    q = base + (normal @ spread)*thickness[:, None]
    _bridge_toes(c, ids, q)
    for sign in (-1, 1):
        mask = side == sign
        foot = q[mask]
        _last(foot)
        q[mask] = foot

    # Keep full sock coverage beneath the trouser hem, but leave the
    # already fitted trouser surface and its material boundary alone.
    delta = (q-base)*(1.-smooth(c.cloth[ids], -.014, 0.))[:, None]
    c.sock[ids] = (.090 + (base+delta) @ axis) / scale
    shift = delta @ spread.T
    shift[:, 2] *= side
    c.p[ids] += shift
