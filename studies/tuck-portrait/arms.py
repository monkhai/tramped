"""Deltoid through finger pads. The arms are authored in the closed position."""

import numpy as np
from forms import (
    arc,
    bell,
    cos,
    fuse,
    loft,
    pi,
    section,
    sin,
    spline,
    step,
    surface,
    unit,
)
from sculpt import anatomy
from singlet import BACK, BODICE, FRONT, STRAP


def shoulder(tube):
    """Model shoulder and upper arm as one continuous loop of sections.

    Start under the binding, turn over the deltoid and change the ring
    direction down the upper arm. A tightly folded axilla is on the inside.
    """
    opening = (
        [BODICE[-1][6]]
        + [row[-1] for row in BACK]
        + [row[-1] for row in STRAP]
        + [row[-1] for row in FRONT[::-1]]
    )
    rim = np.array([opening[i] for i in [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 14, 13]], float)
    rim = np.vstack((rim, 0.5 * (rim[-1] + rim[0])))
    inside = (rim - [158, 181, 66]) * [0.8, 0.82, 0.85] + [157, 181, 57]
    # Extend the back well inside the armhole without catching the
    # front of the chest. That side of the shoulder meets a steeper plane.
    rear = (step(rim[:, 0], 204.0, 156.0) * step(rim[:, 1], 134, 170))[:, None]
    anchor = (rim - [157, 181, 66]) * [1.066, 1.045, 0.85] + [157, 181, 57]
    inside += (anchor - inside) * rear
    lip = rim.copy()
    lip[:, 2] -= 2.8
    lip -= 0.062 * (lip - [157, 181, 62])
    lip += 0.082 * (lip - [157, 181, 62]) * rear
    lip[:, 0] -= 2.68 * bell(lip[:, 0] - 125, 13) * bell(lip[:, 1] - 149, 15)
    crown = [
        (206, 202, 72),
        (208, 185, 72),
        (201, 165, 71),
        (193, 154, 71),
        (179, 147, 71),
        (162, 140, 71),
        (145, 140, 70),
        (131, 147, 69),
        (121, 161, 69),
        (117, 179, 73),
        (116, 198, 76),
        (126, 211, 78),
        (147, 219, 75),
        (168, 216, 71),
        (192, 208, 68),
        (201, 205, 70),
    ]
    cap = [
        (203, 198, 76),
        (205, 184, 84),
        (199, 168, 87),
        (186, 156, 89),
        (169, 151, 89),
        (151, 150, 87),
        (137, 156, 84),
        (128, 168, 80),
        (124, 179, 80),
        (125, 191, 80),
        (128, 202, 80),
        (136, 211, 76),
        (151, 214, 67),
        (174, 212, 64),
        (186, 207, 61),
        (198, 203, 69),
    ]
    belly = [
        (201, 197, 77),
        (204, 192, 89),
        (195, 185, 101),
        (182, 178, 108),
        (164, 173, 110),
        (149, 175, 106),
        (139, 179, 99),
        (132, 184, 88),
        (130, 190, 78),
        (132, 197, 70),
        (139, 200, 65),
        (149, 201, 61),
        (159, 202, 57),
        (176, 200, 55),
        (188, 199, 59),
        (197, 197, 67),
    ]
    low = [
        (199, 204, 76),
        (198, 202, 89),
        (191, 199, 102),
        (180, 198, 109),
        (165, 196, 111),
        (152, 193, 108),
        (142, 193, 100),
        (136, 196, 88),
        (132, 199, 77),
        (135, 200, 68),
        (142, 201, 60),
        (154, 201, 54),
        (165, 202, 52),
        (178, 201, 53),
        (190, 201, 58),
        (197, 201, 67),
    ]
    patches = [spline(row, 5, True) for row in [inside, lip, crown, cap, belly, low]]
    v = spline([*patches, tube[30], tube[36], tube[42]], 6)[:-7]
    # Carry the corner of the shoulder round a smooth ovoid at the
    # humeral head. The low edge tapers towards the deltoid insertion.
    p = np.concatenate((v, tube[36:]))
    rows = np.arange(len(p))[:, None] / 6
    ax = np.arange(80)[None, :] * (pi / 40)
    z = p[..., 2]
    origin = np.array([167, 185, 74])
    radii = np.array([39.15, 42.0, 33.8])
    d = (p - origin) / radii
    blend = step(rows, 1.37, 2.75) * step(rows, 8.75, 5.48) * step(z, 66, 87)
    distance = np.linalg.norm(d, axis=-1)
    extra = 1.0 + 0.085 * bell(arc(ax - 1.05), 0.65) * bell(rows - 5.4, 2.0)
    extra -= 0.009 * bell(arc(ax - 1.8 + 0.18 * (rows - 5)), 0.115) * bell(rows - 5.4, 1.45)
    p += (p - origin) * ((extra / np.maximum(distance, 0.05) - 1) * blend)[..., None]
    for _ in range(9):
        q = np.roll(p, 1, 0) + np.roll(p, -1, 0) + np.roll(p, 1, 1) + np.roll(p, -1, 1)
        p += (0.25 * q - p) * (0.76 * step(rows, 1, 2) * step(rows, 11, 7))[..., None]
    p[..., 0] += 1.71 * bell(rows - 5.61, 2.43)
    p[..., 2] -= 0.53 * bell(rows - 5.69, 2.3)
    p[..., 0] -= 2.7 * bell(rows - 7.1, 1.78) * step(cos(ax), -0.36, 0.76)
    p[..., 1] += 2.79 * bell(rows - 3.55, 1.79) * step(sin(ax), 0.34, 0.83)
    # Roll the back of the shoulder inside the singlet, beneath its welt.
    x, y, z = p.transpose(2, 0, 1)
    roll = step(x, 140, 123) * step(z, 62, 55) * bell(y - 163, 21)
    x += 2.65 * roll
    z -= 1.42 * roll
    x += 1.69 * bell(x - 202, 13) * bell(y - 204, 7) * bell(z - 65, 8.3)
    return p


def forelimb():
    # The sagittal section rolls through the crook of the elbow. Offsetting
    # the transverse vector towards the end turns the hand around the calf.
    stations = [
        (156, 138, 61, 8, 0, 9, 0, 0),
        (161, 145, 68, 28, 0, 24, 0, 0),
        (167, 157, 72, 35, 2, 29, 0, 0),
        (168, 175, 74, 39, 3, 32, 0, 0),
        (168, 192, 75, 37, 3, 32, 0, 0),
        (168, 207, 76, 32, 2, 29, 0, 0),
        (167, 219, 77, 29, 2, 28, 0, 0),
        (169, 235, 79, 31, 2, 28, 0, 0),
        (172, 250, 81, 28, 0, 26, 0, 0),
        (175, 264, 84, 24, -3, 23, 0, 0),
        (176, 277, 87, 22, -10, 21, 0, 0),
        (177, 286, 89, 18, -18, 19, 0, 0),
        (182, 291, 91, 11, -23, 21, 1, 0),
        (192, 293, 91, 1, -25, 24, 3, 0),
        (205, 293, 90, -4, -25, 23, 5, 0),
        (221, 292, 87, -4, -23, 20, 6, 0),
        (238, 289, 81, -4, -19, 17, 5, 0),
        (253, 286, 75, -3, -16, 14, 4, 0),
        (264, 285, 71, -2, -15, 13, 3, 0),
        (276, 283, 69, 0, -17, 11, 3, 0),
        (288, 282, 66, 2, -20, 10, 4, 0),
        (299, 282, 61, 3, -22, 9, 6, 0),
        (305, 282, 54, 3, -21, 7, 8, 0),
        (308, 283, 47, 3, -20, 4, 7, 0),
        (309, 283, 44, 3, -15, 1, 2, 0),
    ]
    p, t, a = loft(stations, 6, 80)

    # Broad forms first, then the insertions and tendon furrows. The
    # deltoid tapers to a point between triceps and lateral brachialis.
    def lobe(k, width, angle, spread):
        return bell(t - k, width) * bell(arc(a - angle), spread)

    d = 4.0 * lobe(3.7, 1.82, 0.92, 0.93) + 3 * lobe(3.6, 2.3, 2, 0.73)
    d -= 1.65 * lobe(5.4 + 0.53 * cos(2 * a - 3), 0.57, 0.62, 0.85)
    d -= 1.2 * lobe(4.75, 1.24, 0.6 - 0.19 * (t - 4), 0.12)
    d += 4.8 * lobe(7.1, 1.95, 0.12 + 0.06 * (t - 7), 0.68)
    d += 4.1 * lobe(7.45, 2.05, 2.28 + 0.09 * (t - 7), 0.60)
    d -= 2.2 * lobe(7.3, 1.7, 0.93 - 0.09 * (t - 7), 0.16)
    d += 2.5 * lobe(8.04, 1.95, 1.23, 0.36)
    d += 1.6 * lobe(9, 1.35, 2.9, 0.4)
    d += 1.4 * lobe(10.4, 0.63, 1.92, 0.43)
    d -= 1.4 * lobe(10.7, 1.35, 1.24, 0.41)
    d += 1.8 * lobe(11.4, 0.8, 2.9, 0.56)
    d += 2.2 * lobe(12.1, 1.6, 0.89, 0.48)
    d += 1.75 * lobe(13.6, 1.7, 0.44 + 0.13 * (t - 14), 0.57)
    d -= 0.98 * lobe(13.3, 2.5, 1.04 + 0.095 * (t - 14), 0.17)
    d += 2.05 * lobe(13.8, 2.45, 1.42 + 0.21 * (t - 14), 0.46)
    d -= 0.78 * lobe(13.6, 2.92, 2.04 + 0.16 * (t - 14), 0.17)
    d += 1.4 * lobe(14.6, 1.91, 2.38 + 0.21 * (t - 14), 0.44)
    d += 1.2 * lobe(18.12, 0.54, 2.24, 0.52)
    d += 1.1 * lobe(18.2, 0.38, 0.2, 0.56)
    # Long extensor tendons fan across the back of the hand.
    for j in range(4):
        v = 1.54 + (0.46 + 0.08 * (t - 21)) * (j - 1.5)
        d += 0.53 * lobe(20.6, 2.5, v, 0.095)
    d -= 1.13 * lobe(10.81 + 1.21 * a, 0.13, 0.03, 0.57)
    d -= 0.55 * lobe(10.46 + 1.05 * a, 0.10, 0.22, 0.43)
    d += 2.4 * lobe(11.94, 0.68, 1.5, 0.59)
    d += 1.7 * lobe(11.3, 0.61, 2.7, 0.38)
    d += 3.13 * lobe(7.6, 1.63, 1.54, 0.48)
    d -= 1.46 * lobe(8.85, 1.05, 0.92 - 0.25 * (t - 8), 0.25)
    d -= 1.55 * lobe(8.5, 1.61, 1.84 + 0.18 * (t - 8), 0.25)
    normal = unit(np.cross(np.gradient(p, axis=0), np.roll(p, -1, 1) - np.roll(p, 1, 1)))
    d *= 0.702 - 0.48 * step(t, 8.3, 11.5) * step(t, 18.0, 15.75)
    p += d[..., None] * normal
    # Sweep along the radius onto the thumb pad and gather at the knuckles.
    p[..., 1] -= 0.35 * bell(t - 21, 1.48) * bell(arc(a - 2.5), 1.12)
    p[..., 2] += 2.47 * bell(t - 21.32, 0.9) * bell(arc(a - 2.5), 0.78)
    p[..., 2] += 2.96 * bell(t - 20.54, 1.32) * bell(arc(a - 1.65), 0.97)
    # Turn the radius around the thigh. Flatten the soft tissue on
    # the underside of the forearm where it bears on the folded leg.
    roll = bell(t - 14.46, 2.54)
    p[..., 0] += 1.65 * roll + 2.1 * bell(t - 11.0, 2.13)
    p[..., 2] += (4.33 + 3.2 * step(-sin(a), 0, 1)) * roll
    p[..., 1] -= 3.47 * bell(t - 12.74, 2.05) - 1.95 * bell(t - 16.7, 1.6)
    p[..., 1] += 0.71 * roll * step(-cos(a), 0.25, 1)
    p[..., 1] += (2.23 * bell(t - 15.64, 1.34) + 1.04 * bell(t - 11.7, 0.7)) * step(-cos(a), -0.19, 0.92)
    bone = bell(t - 11.61, 0.72) * step(-cos(a), 0.15, 0.91)
    p[..., 0] -= 2.91 * bone
    p[..., 1] += 0.73 * bone
    p[..., 0] -= 1.56 * bell(t - 8.24, 1.54)
    p[..., 0] += 3.47 * bell(t - 8.37, 1.64) * step(cos(a), -0.17, 0.77)
    p[..., 2] += 1.9 * bell(t - 15.85, 1.55) * sin(a)
    return shoulder(p)


def rest(calf, a, y):
    """Locate a pad's contact on the final fabric, interpolating rings
    at its bearing and finding the two rows bracketing its height.
    """
    column = a * calf.shape[1] / (2 * pi)
    j = np.floor(column).astype(int) % calf.shape[1]
    f = (column % 1)[None, :, None]
    fabric = calf[:, j] * (1 - f) + calf[:, (j + 1) % calf.shape[1]] * f
    k = np.arange(len(y))
    steps = np.argmax(fabric[:, :, 1] > y[None, :], axis=0)
    if np.any(steps == 0):
        raise ValueError('Hand is outside the calf section')
    p, q = fabric[steps - 1, k], fabric[steps, k]
    return p + ((y - p[:, 1]) / (q[:, 1] - p[:, 1]))[:, None] * (q - p)


def phalanx(calf, rays):
    b, y, h, w, inset = spline(rays, 4).T
    a = b * pi / 180
    # Find the outward normal from neighbouring points. The soft pads
    # flatten on the cloth while the joints sit slightly proud of it.
    skin = rest(calf, a, y)
    down = rest(calf, a, y + 1.7) - rest(calf, a, y - 1.7)
    away = rest(calf, a + 0.068, y) - rest(calf, a - 0.068, y)
    normal = unit(np.cross(down, away))
    radial = unit(np.stack([cos(a), 0.17 * cos(a), sin(a)], axis=1))
    outward = unit(radial + 0.22 * (normal - radial))
    # The inside of the hand should follow the shin. Smooth out the
    # smallest undulations before building the knuckles on the outside.
    line = skin + outward * inset[:, None]
    for _ in range(3):
        line[1:-1] = 0.22 * line[:-2] + 0.56 * line[1:-1] + 0.22 * line[2:]
    axis = unit(np.gradient(line, axis=0))
    outward = unit(np.cross(axis, [0.0, 1.0, 0.0]))
    across = unit(np.cross(outward, axis))
    ring = np.arange(32)[None, :] * pi / 16
    return section(line, outward * h[:, None], across * w[:, None], ring, 0.94)


def digits(calf):
    def grip(rays):
        return phalanx(calf, rays)

    # Thenar eminence and the web between the thumb and index finger.
    yield grip(
        [
            (109, 282, 4, 8, 8),
            (97, 279, 8, 12, 10),
            (80, 277, 11, 17, 11.5),
            (67, 274, 10, 17, 11.7),
            (55, 273, 9, 15.4, 12.4),
            (43, 269, 8, 10.1, 11.4),
            (30, 268, 5, 5, 9),
            (26, 267, 2, 3, 8),
        ]
    )
    yield grip(
        [
            (89, 286, 7, 12, 10),
            (68, 284, 10, 18.9, 10.8),
            (58, 284, 10, 20, 11.4),
            (43, 284, 9, 20, 11.2),
            (32, 284, 8.1, 19.8, 10.6),
            (23, 283, 7.1, 18, 9.1),
            (14, 282, 5.5, 16, 7.8),
            (9, 282, 4, 11, 7.4),
            (5, 280, 3, 8, 6),
        ]
    )
    for j, y in enumerate([269.53, 280.04, 290.24, 299.91]):
        k = [1.016, 1.018, 0.985, 0.884][j]
        end = [-51.13, -51.63, -49.28, -42.61][j]
        drop = [-2.51, -3.28, -4.44, -6.23][j]
        base = [-3.15, -0.86, 0.68, 1.0][j]
        rays = [
            (76, y + base * 0.17, 5, 6.5, 10),
            (60, y + base, 7.3, 7.5, 11.5),
            (48, y + base, 7.2, 6.74, 11.6),
            (39, y + base * 0.95, 6.65, 6.5, 11.2),
            (29, y + base * 0.75, 6.41, 6.05, 9.9),
            (16, y + base * 0.3, 5.94, 5.17, 8.57),
            (9, y, 6.57, 5.52, 8.26),
            (5, y - 0.08, 6.49, 5.48, 8.0),
            (2, y - 0.13, 5.86, 5.22, 7.72),
            (-1, y - 0.32, 6.02, 5.24, 7.82),
            (-11, y + 0.25 * drop, 5.33, 4.82, 6.61),
            (-20, y + 0.44 * drop, 5.52, 5.12, 6.38),
            (-23, y + 0.5 * drop, 5.14, 5, 6.01),
            (-26, y + 0.61 * drop, 4.65, 4.86, 5.9),
            (end + 7, y + 0.81 * drop, 4.78, 4.8, 5.74),
            (end + 3, y + drop, 4.1, 4.38, 5.35),
            (end, y + drop, 2.23, 2.96, 5.02),
            (end - 1, y + drop, 0.55, 0.86, 4.67),
        ]
        # Stagger both rows of knuckles. The interphalangeal joints lift
        # while the soft pads flatten into the fabric between them.
        bent = []
        for angle, v, h, w, d in rays:
            v += [1.47, 0.86, 0.32, -0.31][j] * bell(angle - 21, 10) - 0.27 * bell(angle + 2, 12)
            knuckle = 6 + [4, 0, -2, -5][j]
            d += bell(angle - 27, 12) * [2.52, 1.76, 1.14, 0.68][j]
            d += 1.27 * bell(angle - knuckle, 7.2) - 1.43 * bell(angle + 10, 10)
            d -= 1.76 * step(angle, 3, -17) * step(angle, end - 2, end + 7)
            a = angle + [2.15, 0, -1.38, -3.14][j] * bell(angle - 4, 21)
            bent.append((a, v, h * k, w * k * (1.062 - 0.018 * bell(angle + 12, 9)), d))
        finger = grip(bent)
        r = np.arange(len(finger))[:, None] / 4
        theta = np.arange(finger.shape[1])[None, :] * 2 * pi / finger.shape[1]
        crease = np.zeros_like(finger[..., 0])
        for row in [7.75, 11.76]:
            along = r - row + 0.45 * cos(theta) - 0.16 * sin(theta)
            crease -= 0.33 * bell(along, 0.23) + 0.17 * bell(along - 0.48, 0.18)
            crease += 0.13 * bell(along - 0.32, 0.21)
        out = unit(finger - finger.mean(axis=1, keepdims=True))
        yield finger + out * (crease * step(cos(theta), -0.13, 0.71))[..., None]
    yield grip(
        [
            (104, 279, 6, 8, 9),
            (88, 275, 8, 10.5, 10),
            (77, 269, 9, 10.7, 11.5),
            (68, 264, 8.65, 9.7, 11.6),
            (57, 260, 8.6, 8.8, 12.55),
            (48, 257.4, 8.63, 8.45, 13.16),
            (42, 255.73, 7.54, 8.01, 11.12),
            (36, 254.66, 7.21, 7.2, 10.28),
            (32, 253.61, 6.61, 6.6, 9.23),
            (27, 252.46, 7.23, 6.64, 9.61),
            (22, 251.93, 7.12, 6.48, 9.17),
            (19, 252.11, 6.38, 6.23, 7.59),
            (16, 252.57, 6.16, 6.05, 7.1),
            (12, 253.36, 6.01, 5.97, 6.49),
            (8, 253.82, 5.62, 5.4, 5.79),
            (4, 253.53, 5.33, 5.11, 5.0),
            (1, 253.86, 4.6, 4.29, 4.46),
            (-2, 253.96, 2.96, 3.19, 4.36),
            (-3, 253.65, 0.95, 1.15, 4.32),
        ]
    )


def nail(rings, thumb):
    """A shallow inset nail following the rounded end of each finger."""
    u = np.linspace(-1.0, 1.0, 22)[:, None]
    v = np.linspace(-1.0, 1.0, 16)[None, :]
    half_width = np.maximum(0.03, 1.0 - u**4) ** 0.32
    start, end = (12.46, 16.43) if thumb else (13.37, 15.58)
    row = 4 * (0.5 * (start + end) + u * 0.5 * (end - start))
    a = (v * half_width * (0.756 if thumb else 0.77)) - (0.27 if thumb else 0.086)
    col = a * rings.shape[1] / (2 * pi)
    i = np.floor(row).astype(int)
    j = np.floor(col).astype(int) % rings.shape[1]
    f, g = (row - i)[..., None], (col % 1)[..., None]

    def point(k):
        return rings[k, j] * (1 - g) + rings[k, (j + 1) % rings.shape[1]] * g

    centre = (1 - f) * rings[i].mean(axis=-2) + f * rings[i + 1].mean(axis=-2)
    p = (1 - f) * point(i) + f * point(i + 1)
    out = unit(p - centre)
    relief = 0.19 - 0.48 * (u**10 + v**10) + 0.085 * bell(u - 0.74, 0.08)
    patch = p + out * relief[..., None]
    obj = surface('Thumbnail' if thumb else 'Nail', patch, 'Nail', 'Arms', sub=1, closed=False, caps=False)
    tone = obj.data.attributes.new('Nail tip', 'FLOAT', 'POINT')
    edge = 0.6 * step(u + 0.14 * v**2, 0.59, 0.79)
    tone.data.foreach_set('value', edge.astype(np.float32).ravel())
    thickness = obj.modifiers.new('Nail bed', 'SOLIDIFY')
    thickness.thickness = 0.00066
    thickness.offset = -1
    if np.dot(obj.data.polygons[len(obj.data.polygons) // 2].normal, out[11, 8][[0, 2, 1]] * [1, 1, -1]) < 0:
        obj.data.flip_normals()
    mirror(obj)


def mirror(obj):
    near = obj.copy()
    near.scale.y = -1
    obj.users_collection[0].objects.link(near)


def arms(block, calf):
    side = 1
    parts = [surface('Arm', forelimb(), 'Skin', 'Arms', 0, side)]
    hand = list(digits(calf))
    parts.extend(surface('Finger', digit, 'Skin', 'Arms', 0, side) for digit in hand)
    arm = fuse('Arm and hand', parts, 0.78 if block else 0.385, 10)
    if not block:
        anatomy(arm)
        polish = arm.modifiers.new('Finish the clay', 'SMOOTH')
        polish.factor = 0.57
        polish.iterations = 4
        for i, digit in enumerate(hand[2:]):
            nail(digit, i == 4)
    mirror(arm)
    return arm
