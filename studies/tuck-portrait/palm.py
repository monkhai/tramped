"""One palm profile with relaxed, reaching, cupped and closed fingers."""

import numpy as np
from arms import joints, rest
from forms import TAU, bell, cos, section, sin, spline, step, unit

# Position of the metacarpal heads, length of each free ray, breadth
# of the proximal phalanx and the subtle arch across the four knuckles.
RAYS = [
    (34.8, 11.99, 32.5, 3.83, 0.16),
    (36.1, 3.53, 35.35, 4.03, 0.69),
    (34.3, -4.77, 33.07, 3.79, -0.04),
    (31.33, -12.3, 26.44, 3.36, -1.36),
]
ANGLE = np.arange(36)[None, :] * TAU / 36


def hand_frame(key):
    if key == 'pike':
        direction, outward = [0.88, -0.09, -0.48], [0, 1, 0.22]
    elif key == 'takeoff':
        direction, outward = [0, -1, -0.064], [-1, 0, 0]
    elif key == 'straight':
        direction, outward = [0.019, 1, -0.129], [0.103, 0, 1]
    elif key == 'cross':
        direction, outward = [0.011, -1, -0.022], [1, 0, 0.153]
    else:
        direction, outward = [0.013, -1, -0.033], [1, 0, 0.183]
    along = unit(np.array(direction))
    radial = unit(np.cross(along, outward))
    dorsal = np.cross(radial, along)
    return np.stack([along, radial, dorsal])


def palm(key):
    # Wrist, carpus, metacarpals, interdigital web.
    t, r, d, w, h = spline(
        [
            (-8, 0, 0, 7.5, 6.3),
            (-3.1, 0, 0, 11.97, 9.7),
            (1, 0, 0, 12.2, 9.32),
            (6, 0.41, -0.25, 13.63, 9.51),
            (12, 0.77, -0.59, 15.21, 10.22),
            (19, 0.69, -0.6, 16.6, 9.8),
            (25, 0.1, -0.36, 16.82, 9.04),
            (30, -0.34, 0.06, 16.71, 8.12),
            (33, -0.09, 0.22, 16.37, 7.16),
            (36, 0.07, 0.05, 15.38, 5.98),
            (38, 1.1, -0.65, 12.65, 4.81),
            (40, 3, -0.91, 6.6, 2.96),
        ],
        5,
    ).T
    c = np.stack([t, r, d], -1)
    rings = section(c, h[:, None] * [0, 0, 1], w[:, None] * [0, 1, 0], ANGLE, 0.79)
    x, y, z = rings.transpose(2, 0, 1)
    x -= step(x, 12, 37) * (2.91 * bell(y + 13, 7.5) + 0.9 * bell(y - 13, 4.9))
    z -= step(x, 12, 36) * (2.39 * bell(y + 14, 7.7) + 1.02 * bell(y - 13, 5))
    front = step(z, 0, -6.42)
    z += front * (2.61 * bell(y, 5.41) * bell(x - 21, 13.2) - 2.79 * bell(y - 9, 5.1) * bell(x - 12, 7.2))
    for root, row, _, _, _ in RAYS:
        y0 = row * (0.39 + 0.61 * step(x, 0, root))
        z += step(z, 2, 6.4) * (
            0.56 * bell(y - y0, 1.47) * bell(x - 18, 12) + 1.29 * bell(y - row, 3.39) * bell(x - root, 5.11)
        )
    if key == 'straight':
        z += 0.075 * x
    if key in ('cross', 'wrap'):
        x -= 2.82 * step(x, 29, 40)
        z -= 1.54 * step(x, 18, 32) * step(z, 1, -5)
    return rings


def sweep(track):
    u, r, z, h, w = spline(track, 4).T
    c = np.stack([u, r, z], 1)
    axis = unit(np.gradient(c, axis=0))
    # Fingers flex in a sagittal plane. Prevent a twist at a vertical tangent.
    up = unit(np.cross(axis, [0.0, 1.0, 0.0]))
    across = np.cross(up, axis)
    q = section(c, up * h[:, None], across * w[:, None], ANGLE, 0.95)
    return q


# In addition to the flexion around each joint, vary the longitudinal
# contour through both knuckles, the narrowing tip and the contact pad.
PROFILE = [
    (-0.36, 1.03, 1.01),
    (-0.22, 1.24, 1.13),
    (-0.1, 1.36, 1.18),
    (-0.01, 1.46, 1.15),
    (0.08, 1.32, 1.06),
    (0.19, 1.21, 0.993),
    (0.31, 1.12, 0.95),
    (0.386, 1.12, 0.95),
    (0.445, 1.163, 0.978),
    (0.515, 1.047, 0.934),
    (0.594, 0.959, 0.897),
    (0.665, 0.97, 0.9),
    (0.71, 1.018, 0.926),
    (0.758, 0.95, 0.902),
    (0.812, 0.884, 0.855),
    (0.861, 0.886, 0.851),
    (0.915, 0.833, 0.817),
    (0.959, 0.683, 0.689),
    (0.989, 0.38, 0.421),
    (1, 0.096, 0.12),
]


def extended(key, j):
    root, row, length, width, lift = RAYS[j]
    t, h, w = np.asarray(PROFILE).T
    x = root + t * length
    y = row * (1 - 0.178 * step(t, 0, -0.47)) + (1.08, 0.39, -0.15, -0.88)[j] * step(t, 0, 1)
    z = lift + 1.15 * bell(t, 0.18) + 0.47 * bell(t - 0.45, 0.1) - 1.05 * step(t, 0.01, 0.92)
    if key == 'straight':
        z += 0.075 * x - 3.03 * step(t, 0.07, 1) - 0.67 * j * step(t, 0.43, 1)
    elif key == 'pike':
        z -= 2.13 * step(t, 0, 0.51) + (4.92 + 1.06 * j) * step(t, 0.356, 1)
    else:
        y -= 0.84 * step(t, 0.19, 1) * (1.5 - j)
        z -= 0.38 * step(t, 0.11, 1)
    return joints(sweep(np.stack((x, y, z, h * width, w * width), 1)), [8, 12], 1.12)


def closed(j):
    root, row, length, width, lift = RAYS[j]
    t, h, w = np.asarray(PROFILE).T
    # Roll the first phalanx over the knuckle, then bring the other
    # two underneath it. The tips come to rest inside the palm.
    path = np.array(
        [
            (root - 12, 0.3),
            (root - 7, 0.69),
            (root - 3, 1.39),
            (root, 1.31),
            (root + 3, 0.31),
            (root + 5, -2.9),
            (root + 5.49, -6.37),
            (root + 5.24, -9.86),
            (root + 4.43, -12.96),
            (root + 3.4, -15.04),
            (root + 0.42, -16.61),
            (root - 1.84, -17.24),
            (root - 4.07, -17.12),
            (root - 6, -16.62),
            (root - 7.5, -15.26),
            (root - 9.11, -13.47),
            (root - 10.49, -11.81),
            (root - 11.21, -10.64),
            (root - 11.42, -9.95),
            (root - 11.51, -9.41),
        ]
    )
    x, z = path.T
    x -= 2.97 * bell(t - 0.31, 0.24)
    x += 0.94 * bell(t - 0.03, 0.123)
    z += 2.66 * step(t, 0.18, 0.54)
    # Set the proximal joint over the palm and fill out the inside
    # of the bent index. The fingertips tuck under the metacarpals.
    x -= 1.43 * step(t, 0.11, 0.4) + 0.81 * bell(t - 0.58, 0.18)
    z += 1.42 * step(t, 0.51, 0.92)
    h *= 1 + 0.16 * bell(t - 0.39, 0.24)
    y = 0.962 * row * (1 - 0.24 * step(t, 0, -0.47)) + (0.37, 0.1, 0.29, 0.65)[j] * step(t, 0, 1)
    x -= (35.35 - length) * 0.19 * step(t, 0, 0.43)
    z += lift * (1 - step(t, 0.24, 0.85))
    return joints(sweep(np.stack((x, y, z, h * width, w * width), 1)), [8, 12], 0.98)


def thumb(key):
    # The base rests deep in the fleshy thenar pad. The thumb rotates
    # about that base as the palm turns up and the hand closes.
    track = [
        (1, 4, -1, 3.42, 3.81),
        (5, 6.81, -1.06, 6.11, 6.83),
        (8, 8.2, -1.21, 7.23, 7.29),
        (11, 9.53, -1.7, 7.66, 7.3),
        (14, 11.11, -2.14, 7.38, 7.31),
        (17, 12.44, -2.35, 7.04, 7.06),
        (21, 14.59, -2.51, 6.42, 6.37),
        (24, 16.21, -2.91, 6.04, 5.97),
        (27, 17.55, -3.53, 5.67, 5.62),
        (30, 18.39, -4.16, 5.46, 5.44),
        (33.1, 18.92, -4.54, 5.16, 5.12),
        (35.7, 19.32, -5, 5.12, 4.92),
        (37.91, 19.58, -5.32, 5.25, 4.89),
        (40.43, 19.83, -5.74, 4.65, 4.61),
        (42.72, 19.89, -6.41, 4.54, 4.38),
        (45.08, 19.96, -6.66, 4.46, 4.11),
        (47.42, 19.89, -6.63, 3.69, 3.63),
        (49, 19.74, -6.59, 2.41, 2.31),
        (49.8, 19.72, -6.52, 0.69, 0.71),
    ]
    p = np.array(track)
    x, y, z = p[:, :3].T
    if key in ('wrap', 'cross'):
        p[4:, :3] = [
            (14, 11.12, -3.66),
            (17, 12.63, -5.46),
            (20.1, 14.57, -7.32),
            (23, 16, -9.6),
            (25.8, 16.24, -12.16),
            (28, 16.32, -15.31),
            (29.37, 15.2, -17.9),
            (30.32, 13.37, -19.95),
            (31, 11.61, -21.29),
            (31.32, 9.63, -22.89),
            (31.67, 7.66, -23.52),
            (31.74, 5.32, -23.98),
            (31.43, 3.3, -24.15),
            (31.23, 1.79, -24.03),
            (31.02, 0.93, -23.78),
        ]
        # Fold the proximal joint down against the side of the index.
        x -= 4.82 * step(x, 11, 28) - 1.13 * step(z, -16, -23)
        z += 4.14 * step(z, -5, -23) + 1.8 * bell(x - 22, 4.52)
        y -= 1.08 * bell(x - 22, 5)
    elif key == 'straight':
        z += 4.26 * step(x, 11, 47)
        y += 1.06 * step(x, 11, 42)
    elif key == 'takeoff':
        y += 1.05 * step(x, 21, 46)
        z += 0.44 * step(x, 18, 42)
    else:
        y -= 1.11 * step(x, 21, 46)
        z -= 3.41 * step(x, 18, 45)
    a, b, c, h, w = spline(p, 4).T
    line = np.stack([a, b, c], 1)
    axis = unit(np.gradient(line, axis=0))
    # Present the nail to the edge of the hand, even in a fist.
    side = unit(np.cross(axis, [0, 1, 0.21]))
    n = np.cross(side, axis)
    twist = step(np.arange(len(a)), 16, 51)[:, None]
    if key in ('wrap', 'cross'):
        n = unit(n * (1 - twist) + unit(np.cross(axis, [0, 0, 1])) * twist)
        side = np.cross(axis, n)
    rings = section(line, n * h[:, None], side * w[:, None], ANGLE, 0.96)
    return joints(rings, [12], 1.09)


def cradle(q, p, leg, j, side):
    """Wrap the finger joints and thumb in opposite directions round the calf."""
    if j == 0:
        x, y, _ = p.transpose(2, 0, 1)
        q[..., 2] -= 2.2 * step(x, 0, 33)
        q[..., 1] -= (0.22 * y + 2.94) * step(x, 8, 35) - 1.38 * bell(x - 18, 11)
        return q
    s, r, _ = p.mean(1).T
    if j == 5:
        q[..., 0] += 3.15 * step(s, 19, 49)[:, None]
    line = q.mean(1)
    a = 2.32 + 0.0164 * step(s, 24, 59) * 14.1 + 0.53 * step(s, 0, 48) - r / 26.53
    if j == 5:
        a = 2.27 - 0.238 * step(s, 12, 43) + 0.024 * step(s, 42, 50)
    a += 0.029 * side
    # The same fabric sampler works in a frame turned down the leg.
    calf = leg[..., [1, 0, 2]] * [-1, 1, 1]
    skin = rest(calf, a, line[:, 0])[:, [1, 0, 2]] * [1, -1, 1]
    out = np.stack([0 * a, -cos(a), sin(a)], 1)
    offset = q - line[:, None]
    depth = -np.min(np.sum(offset * out[:, None, :], axis=2), axis=1)
    lift = 1.02 * bell(s - 41, 8.3) - 0.78 * step(s, 44, 55)
    if j == 5:
        lift = -0.63 * step(s, 35, 41)
    dest = skin + out * (depth + lift)[:, None]
    for _ in range(4):
        dest[1:-1] = 0.5 * dest[1:-1] + 0.25 * (dest[:-2] + dest[2:])
    change = step(s, 9, 39) if j == 5 else step(s, 17, 38)
    return q + ((dest - line) * change[:, None])[:, None]


def fingers(key, wrist, side, leg):
    frame = hand_frame(key)
    palm_rings = palm(key)
    rays = [closed(j) if key in ('wrap', 'cross') else extended(key, j) for j in range(4)]
    result = []
    for j, p in enumerate([palm_rings, *rays, thumb(key)]):
        x = p[..., 0]
        q = p @ frame + wrist
        if key == 'pike':
            q = cradle(q, p, leg, j, side)
        if key == 'straight':
            q[..., 2] -= 4.03 * step(x, -6, 33) + 1.57 * bell(x - 24, 20) + 0.36 * bell(x - 62, 9)
        result.append(q)
    return result
