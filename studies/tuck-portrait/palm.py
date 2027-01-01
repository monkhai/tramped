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
    # The two heels of the hand enclose a shallow hollow. The longer
    # thenar eminence runs obliquely into the base of the thumb.
    front = step(z, 0, -6.42)
    thenar = bell(y - 6.5 - 0.43 * (x - 10), 5.8) * bell(x - 13, 10.1)
    heel = bell(y + 8.9 + 0.16 * (x - 12), 4.9) * bell(x - 12, 10.2)
    hollow = bell(y - 0.23 * (x - 17), 6.1) * bell(x - 19, 11.8)
    z += front * (2.48 * hollow - 2.12 * thenar - 0.98 * heel)
    folded = key in ('cross', 'wrap')
    for j, (root, row, _, _, _) in enumerate(RAYS):
        y0 = row * (0.39 + 0.61 * step(x, 0, root))
        if folded:
            # The centre two tendons sit proud of the back of a fist.
            # Each widens across its own metacarpal head before the turn.
            crest = (1.29, 1.61, 1.06, 0.74)[j]
            tendon = (0.23, 0.48, 0.38, 0.18)[j] * bell(x - 21, 10.3) * bell(y - y0, 1.82)
            head = crest * bell(x - root + 1.6, 3.67) * bell(y - row, 2.95)
        else:
            tendon = 0.56 * bell(y - y0, 1.47) * bell(x - 18, 12)
            head = 1.29 * bell(y - row, 3.39) * bell(x - root, 5.11)
        z += step(z, 2, 6.4) * (tendon + head)
        if key == 'takeoff':
            # Four cushions between the distal palm crease and the webs.
            z -= 1.37 * front * bell(y - row, 3.46) * bell(x - root + 2, 4.75)
            x += 1.06 * step(x, 29, 38) * bell(y - row, 3.19)
    if key == 'straight':
        z += 0.075 * x
    if folded:
        x -= 2.82 * step(x, 29, 40)
        z -= 1.54 * step(x, 18, 32) * step(z, 1, -5)
        # The adductor fills the first web behind the opposed thumb.
        # Let its edge slope into the index, leaving a shallow crease.
        web = bell(x - 28.4 + 0.27 * (y - 12), 6.5) * step(y, 5.8, 12.6) * step(z, 1, -4.2)
        z -= 3.62 * web
        y += 0.7 * web
    return rings


def digit_section(c, up, across, h, w, *, nail_angle=0, folded=False):
    """Flatter nail bed, rounded shoulders and a broad finger pad."""
    row = np.arange(len(c))[:, None] / 4
    distal = step(row, 12, 14.5) * step(row, 18.1, 16.45)
    dorsal = cos(ANGLE - nail_angle)
    power = 0.95 - 0.09 * step(row, 3, 7) * step(row, 13, 9) * folded
    if folded:
        # A narrow, flatter extensor plane between the two knuckles.
        power = power - 0.15 * step(row, 2, 5) * step(row, 9, 7) * step(dorsal, -0.1, 0.7)
    power = power - distal * (0.09 + 0.14 * step(dorsal, 0, -0.85))
    rings = section(c, up * h[:, None], across * w[:, None], ANGLE, power)
    # Plane the crown where the inset plate sits, leaving the lateral folds.
    normal = up * cos(nail_angle) + across * sin(nail_angle)
    crown = distal * step(dorsal, 0.69, 1)
    return rings - normal[:, None] * (0.064 * h[:, None] * crown)[..., None]


def sweep(track, *, folded=False):
    u, r, z, h, w = spline(track, 4).T
    c = np.stack([u, r, z], 1)
    axis = unit(np.gradient(c, axis=0))
    # Fingers flex in a sagittal plane. Prevent a twist at a vertical tangent.
    up = unit(np.cross(axis, [0.0, 1.0, 0.0]))
    across = np.cross(up, axis)
    return digit_section(c, up, across, h, w, folded=folded)


# In addition to the flexion around each joint, vary the longitudinal
# contour through both knuckles, the narrowing tip and the contact pad.
PROFILE = [
    (-0.36, 1.03, 1.01),
    (-0.22, 1.24, 1.13),
    (-0.1, 1.36, 1.18),
    (-0.01, 1.46, 1.15),
    (0.08, 1.32, 1.06),
    (0.19, 1.16, 0.982),
    (0.31, 1.061, 0.925),
    (0.386, 1.073, 0.933),
    (0.445, 1.152, 0.987),
    (0.515, 1.024, 0.909),
    (0.594, 0.932, 0.862),
    (0.665, 0.94, 0.877),
    (0.71, 0.993, 0.909),
    (0.758, 0.902, 0.851),
    (0.812, 0.86, 0.83),
    (0.861, 0.865, 0.822),
    (0.915, 0.827, 0.789),
    (0.959, 0.711, 0.705),
    (0.989, 0.414, 0.457),
    (1, 0.096, 0.12),
]


def extended(key, j):
    root, row, length, width, lift = RAYS[j]
    t, h, w = np.asarray(PROFILE).T
    x = root + t * length
    y = row * (1 - 0.178 * step(t, 0, -0.47))
    z = lift + 1.15 * bell(t, 0.18) + 0.47 * bell(t - 0.45, 0.1) - 1.05 * step(t, 0.01, 0.92)
    if key != 'pike':
        # Close the fan towards the fingertips, leaving air at each hinge.
        tip = (11.39, 3.75, -3.76, -10.61)[j]
        y += (tip - row) * step(t, 0.19, 1)
        if key == 'takeoff':
            # The fingers lie flat together in the overhead reach.
            y -= 0.59 * (1.5 - j) * step(t, -0.07, 0.25) * step(t, 0.97, 0.64)
    if key == 'straight':
        z += 0.075 * x - 3.03 * step(t, 0.07, 1) - (0.06, 0.48, 1.39, 2.29)[j] * step(t, 0.43, 1)
    elif key == 'pike':
        y += (1.08, 0.39, -0.15, -0.88)[j] * step(t, 0, 1)
        z -= 2.13 * step(t, 0, 0.51) + (4.92 + 1.06 * j) * step(t, 0.356, 1)
    else:
        z -= (0.41, 0.08, 0.56, 1.24)[j] * step(t, 0.11, 1)
    return joints(sweep(np.stack((x, y, z, h * width, w * width), 1)), [8, 12], 1.12)


def closed(j, key='wrap'):
    """Roll each ray over its knuckle and seat the tip inside the palm."""
    root, row, length, width, lift = RAYS[j]
    t, h, w = np.asarray(PROFILE).T
    # Distances from the metacarpal head in the plane of flexion.
    # The first segment is nearly straight. Most of the change of
    # direction happens at the proximal and distal hinges (8 and 12).
    path = [
        (-12, 0.28),
        (-7, 0.92),
        (-3.5, 1.43),
        (-0.61, 1.26),
        (1.47, 0.16),
        (2.51, -2.55),
        (2.6, -5.82),
        (2.27, -8.94),
        (1.49, -11.63),
        (0.03, -13.6),
        (-2.13, -14.64),
        (-4.54, -14.97),
        (-6.82, -14.59),
        (-8.59, -13.55),
        (-9.87, -12.09),
        (-10.73, -10.41),
        (-11.34, -8.66),
        (-11.74, -7.17),
        (-11.91, -6.04),
        (-11.98, -5.5),
    ]
    along, depth = np.asarray(path).T
    # Run the three longer shafts straight into the proximal hinge.
    # The shorter little finger keeps its curve against the other fist.
    if j < 3:
        along[5:9] = 2.41 + 0.043 * depth[5:9]
        shaft = step(t, 0.08, 0.19) * step(t, 0.445, 0.386)
        w = w * (1 - 0.06 * shaft)
    bend = step(t, 0.05, 0.47)
    turn = step(t, 0.39, 0.93)
    # The shorter ulnar fingers fold further towards the wrist. The
    # crossing hand bears slightly more through index and middle.
    curl = (0.88, -0.29, -1.06, -0.66) if key == 'wrap' else (-1.61, -1.12, 0.69, 0.04)
    x = root + along + curl[j] * bell(t - 0.27, 0.31)
    x -= 0.19 * (35.35 - length) * bend
    z = depth + lift * (1 - turn) + (0.31, -0.52, 0.05, 1.68)[j] * bend
    y = 0.962 * row * (1 - 0.24 * step(t, 0, -0.47))
    y += (-0.73, -0.39, -0.07, 0)[j] * bend + (0.01, 0.21, 0.4, 1.12)[j] * turn
    # Narrow channels between the bent fingers give way to full pads
    # where they tuck into the palm. Keep the knuckle heads broad.
    w = w * (1 - 0.043 * bell(t - 0.38, 0.22))
    h = h * (1 - 0.074 * bell(t - 0.04, 0.18))
    track = np.stack((x, y, z, h * width, w * width), 1)
    rings = sweep(track, folded=True)
    # A short fold over the head breaks the highlight at the turn.
    return joints(rings, [(4.16, 4.33, 4.02, 3.9)[j], 8, 12], 1.06)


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
    x, y, z, height, breadth = p.T
    folded = key in ('wrap', 'cross')
    if folded:
        # Oppose the basal joint. The proximal phalanx hugs the side of
        # the index before the pad lies across the two leading fingers.
        p[4:, :3] = [
            (13.79, 11.18, -3.43),
            (16.27, 12.76, -4.82),
            (19.38, 14.08, -5.97),
            (22.52, 14.78, -7.31),
            (25.31, 15.13, -9.02),
            (27.46, 15.12, -11.34),
            (28.85, 14.48, -14.02),
            (29.45, 13.23, -16.63),
            (29.72, 11.37, -18.58),
            (29.96, 9.22, -19.79),
            (30.38, 6.97, -20.55),
            (30.56, 4.65, -20.89),
            (30.36, 2.52, -20.88),
            (30.01, 0.88, -20.62),
            (29.76, 0.08, -20.39),
        ]
        if key == 'cross':
            x -= 1.08 * step(z, -9, -21)
            y += 0.76 * step(z, -14, -21)
    elif key == 'straight':
        z += 4.77 * step(x, 11, 47)
        y -= 0.81 * step(x, 23, 47)
        x -= 1.47 * step(x, 20, 49)
    elif key == 'takeoff':
        # Bring the thumb alongside the index, flexing slightly at its tip.
        y -= 1.41 * step(x, 26, 48)
        z += 0.84 * step(x, 18, 39) - 0.98 * step(x, 39, 50)
        x -= 7.49 * step(x, 11, 50)
    else:
        y -= 1.11 * step(x, 21, 46)
        z -= 3.41 * step(x, 18, 45)
    # Slim the shaft between the two joints, preserving the fleshy heel.
    station = np.arange(len(p))
    height *= 1 - 0.092 * bell(station - 9.8, 1.7) - 0.064 * bell(station - 14.1, 2)
    breadth *= 1 - 0.085 * bell(station - 9.8, 1.8) - 0.059 * bell(station - 14.1, 2)
    a, b, c, h, w = spline(p, 4).T
    line = np.stack([a, b, c], 1)
    axis = unit(np.gradient(line, axis=0))
    # Turn the nail continuously around the index. The guide is projected
    # into each section so there is no flip as the thumb turns transversely.
    guide = np.array([0, 1, 0.38 if key == 'pike' else 0.12])
    if folded:
        roll = step(np.arange(len(a)) / 4, 6, 14)[:, None]
        guide = guide * (1 - roll) + np.array([-1, 0.17, -0.29]) * roll
    side = unit(np.cross(axis, guide))
    n = np.cross(side, axis)
    rings = digit_section(line, n, side, h, w, nail_angle=0.66)
    return joints(rings, [12], 0.94)


def pike_knuckles(rings, out, thumb):
    """Broaden the exposed joint shoulders around a flatter central tendon."""
    row = np.arange(len(rings))[:, None] / 4
    offset = rings - rings.mean(axis=1, keepdims=True)
    # The cloth normal turns around each calf. Confine the relief to
    # the free side of the grip and finish before the pad at station 14.
    exposed = step(np.sum(offset * out[:, None], axis=2), 0, 1.48)
    exposed *= step(row, 3.5, 6) * step(row, 13.6, 12.25)
    joint = (0.91 if thumb else 0.66) * bell(row - 12, 0.78)
    if not thumb:
        joint += bell(row - 8, 0.97)
    shoulders = bell(abs(sin(ANGLE)) - 0.76, 0.23) * step(cos(ANGLE), -0.16, 0.38)
    # Fill the corners between the dorsal plane and the two side walls.
    relief = 0.14 * sin(2 * ANGLE) ** 2 + 0.37 * shoulders * joint
    return rings + unit(offset) * (exposed * relief)[..., None]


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
    a = 2.32 + 0.23124 * step(s, 24, 59) + 0.53 * step(s, 0, 48) - r / 26.53
    if j == 5:
        a = 2.27 - 0.238 * step(s, 12, 43) + 0.164 * step(s, 24, 49)
    a += 0.029 * side
    # The same fabric sampler works in a frame turned down the leg.
    calf = leg[..., [1, 0, 2]] * [-1, 1, 1]
    skin = rest(calf, a, line[:, 0])[:, [1, 0, 2]] * [1, -1, 1]
    out = np.stack([0 * a, -cos(a), sin(a)], 1)
    offset = q - line[:, None]
    depth = -np.min(np.sum(offset * out[:, None, :], axis=2), axis=1)
    # The pad bears the load at station 14. Beyond it the fingertip
    # rounds away from the fabric. Following the shrinking sections
    # all the way to the cap would drive the nail edge into the shin.
    row = np.arange(len(line)) / 4
    depth += step(row, 14, 16.5) * np.maximum(0, depth[14 * 4] - depth)
    # Square the free end to the line on the calf. Only the longitudinal
    # component changes, preserving the bearing and depth of the pad.
    tangent = unit(np.gradient(skin, axis=0))
    skew = np.sum(offset * tangent[:, None], axis=2) / np.maximum(tangent[:, :1], 0.5)
    q[..., 0] -= step(row, 10, 16.5)[:, None] * skew
    lift = 1.02 * bell(s - 41, 8.3) - 0.78 * step(s, 44, 55)
    if j == 5:
        lift = -0.63 * step(s, 35, 41)
    dest = skin + out * (depth + lift)[:, None]
    for _ in range(4):
        dest[1:-1] = 0.5 * dest[1:-1] + 0.25 * (dest[:-2] + dest[2:])
    change = step(s, 9, 39) if j == 5 else step(s, 17, 38)
    fitted = q + ((dest - line) * change[:, None])[:, None]
    return pike_knuckles(fitted, out, j == 5)


def fingers(key, wrist, side, leg):
    frame = hand_frame(key)
    palm_rings = palm(key)
    rays = [closed(j, key) if key in ('wrap', 'cross') else extended(key, j) for j in range(4)]
    result = []
    for j, p in enumerate([palm_rings, *rays, thumb(key)]):
        x = p[..., 0]
        if key == 'straight':
            # Distribute the reach through both palm and fingers. The
            # wrist stays fixed and the distal nail plates keep their length.
            x += 7.16 * step(x, 1, 64)
        q = p @ frame + wrist
        if key == 'pike':
            q = cradle(q, p, leg, j, side)
        if key == 'straight':
            q[..., 2] -= 4.03 * step(x, -6, 33) + 1.57 * bell(x - 24, 20) + 0.36 * bell(x - 62, 9)
        result.append(q)
    return result
