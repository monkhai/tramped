"""Bowed, deliberately featureless head with a short, curled groom."""

import numpy as np
from forms import bell, cos, loft, pi, piping, sin, spline, step, surface, unit

# Local head frame. Forward tips toward the breastbone.
U = np.array((0.52, 0.8542, 0))
V = np.array((-0.8542, 0.52, 0))
W = np.array((0.0, 0.0, 1.0))
FRAME = np.array([U, V, W])
BASE = np.array((238.74, 116.3, 0.0))

# Height, forward position, length and breadth of each cranial section.
CRANIUM = [
    (-48, 2, 4, 4),
    (-45, 1, 19, 18),
    (-39, 3, 31, 27),
    (-30, 3.5, 40, 33),
    (-17, 4, 46, 38),
    (0, 4.7, 47, 39.5),
    (12, 5, 45, 40),
    (24, 7, 41.45, 37.98),
    (35, 10, 36.3, 33.68),
    (43.8, 19.81, 25.4, 26.8),
    (48.4, 28.37, 16.82, 20.7),
    (50.65, 33.24, 9.47, 12.31),
    (51.5, 35.79, 1.9, 3.85),
]
PROFILE = spline(CRANIUM, 8).T


def ear(side):
    # The lobe, helix, antihelix and conchal bowl are a single folded sheet.
    a = np.arange(96)[None, :] * pi / 48
    r = np.linspace(0.003, 1.0, 28)[:, None]
    x = 0.4 + (7.67 - 1.34 * sin(a)) * cos(a) * r - 0.14 * sin(2 * a) * r
    y = 11.34 * sin(a) * r - 1.2 * cos(a) * r + 0.2
    x += 0.122 * y
    z = (
        4.45
        + 1.12 * bell(x + 2, 2.4)
        - 1.38 * bell(y - 6, 4.7)
        - 3.6 * bell(x - 0.9, 2.75) * bell(y - 0.8, 4.35)
        + 1.88 * bell(r - 0.866, 0.115) * (1.0 - 0.8 * step(y, 3, 8))
        - 1.44 * bell(r - 0.68, 0.113) * step(-y, -8, 1)
        + 1.4 * bell(x - 4.0, 1.72) * bell(y - 0.4, 2.0)
        - 2.41 * step(r, 0.946, 1)
    )
    z -= 1.8 * bell(x - 1.2, 2.2) * bell(y - 1.7, 3.0)
    z += 1.15 * bell(r - 0.545, 0.1) * bell(y + 3.4, 3.7)
    z += 2.35 * bell(x - 4.2, 1.8) * bell(y - 0.87, 1.56)
    z -= 0.83 * bell(x + 0.7, 1.9) * bell(y + 2.0, 0.65)
    z += 0.98 * bell(x + 2.8 + 0.41 * y, 1.33) * bell(y + 3.2, 3.8)
    top = np.stack([x, y, z], axis=-1)
    back = top[-1:] * np.array([1.0, 1.0, 0.0]) - [0, 0, 2.85]
    local = np.concatenate([top, back, back * [0.22, 0.22, 1.0]])
    attachment = np.array([233.0, 120.5, 39.25])
    ear = surface('Ear', local @ FRAME + attachment, 'Skin', 'Head', side=side)
    colour = ear.data.attributes.new('Blood flow', 'FLOAT', 'POINT')
    tone = 0.34 + 0.59 * bell(local[..., 2] - 1.0, 2.6)
    colour.data.foreach_set('value', tone.astype(np.float32).ravel())


def scalp(theta, a):
    xyz = np.stack(np.broadcast_arrays(sin(theta) * cos(a), -cos(theta), sin(theta) * sin(a)), axis=-1)
    radii = np.array([48.5, 42.6, 40.5])
    p = xyz * radii + [5.96, -7.2, 0]
    y = p[..., 1]
    # On the sides and at the nape the roots follow the head sections.
    # This also prevents a row of floating locks when seen from behind.
    x, rx, rz = (np.interp(y, PROFILE[0], q) for q in PROFILE[1:])

    def contour(t):
        return np.sign(t) * abs(t) ** 0.911

    w = step(y, -34, -12.0)
    p[..., 0] += w * (x + rx * contour(cos(a)) - p[..., 0])
    p[..., 2] += w * (rz * contour(sin(a)) - p[..., 2])
    return p, unit(xyz / radii)


def hairline(a):
    c = cos(a)
    # Taper at the ear and then drop to the nape. Break the centre part.
    bottom = (
        7.4
        - 18.8 * c
        - 7.4 * bell(c + 0.158, 0.176)
        + 4.1 * bell(c - 0.12, 0.19)
        + 0.95 * sin(7 * a + 0.4)
        + 1.04 * sin(3 * a - 1.52)
    )
    return np.arccos(-(bottom + 8.0) / 42.6)


def roots(paths):
    """Short, irregular curls fill in the lower layer between the long locks."""
    rng = np.random.default_rng(251)
    u = np.linspace(0, 1, 23)
    for k in range(583):
        theta = np.arccos(1 - 2 * (k + 0.5) / 583)
        a = k * 2.399963 + 1.61
        if theta > hairline(a) - 0.082:
            continue
        p, n = scalp(theta, a)
        t = unit(np.cross(n, [0.0, 1.0, 0.0]))
        b = unit(np.cross(n, t))
        phase = rng.uniform(0, 2 * pi) + rng.uniform(5.0, 9.0) * u
        tu = (u - 0.5) * rng.uniform(7.0, 9.0)
        v = np.sin(phase) * 2.45
        lift = 2.67 + 1.49 * np.cos(phase) - 3.65 * (2 * u - 1) ** 4
        crest = p + tu[:, None] * t + v[:, None] * b + lift[:, None] * n
        r = rng.uniform(1.23, 1.81) * sin(pi * u) ** 0.6 + 0.13
        paths['Hair'].append(np.column_stack((crest @ FRAME + BASE, r)))
        for j in range(2):
            twist = phase * 0.39 + j * pi
            out = cos(twist[:, None]) * b + sin(twist[:, None]) * n
            strand = crest + out * r[:, None] * 1.07
            paths['Chestnut'].append(np.column_stack((strand @ FRAME + BASE, r * 0.26)))


def curls(block):
    az = np.arange(104)[None, :] * pi / 52
    t = np.linspace(0.004, 1.0, 38)[:, None]
    p, normal = scalp(t * hairline(az), az)
    p += normal * (2.52 - 4.6 * step(t, 0.934, 1))[..., None]
    surface('Hairline', p @ FRAME + BASE, 'Roots', 'Head', caps=False)
    # Clumps have independent axes and pitch. Several finer filaments
    # follow each main curl and a handful turn free near the ends.
    rng = np.random.default_rng(719)
    loose = np.random.default_rng(903).uniform
    rnd = rng.uniform
    paths = {'Hair': [], 'Chestnut': [], 'Fibre': []}
    if not block:
        roots(paths)
    count = 321
    for k in range(count):
        theta = np.arccos(1 - 2 * (k + 0.5) / count) + rnd(-0.057, 0.057)
        a = k * 2.399963 + rnd(-0.06, 0.06)
        boundary = hairline(a)
        if theta > boundary + 0.024:
            continue
        pos, normal = scalp(theta, a)
        along = unit(np.cross(normal, [0.0, 1.0, 0.0]))
        cross = unit(np.cross(normal, along))
        roll = a * 0.33 + 0.57 * sin(a * 3 + theta * 6.25) + rnd(-1.01, 1.23)
        left = along * cos(roll) + cross * sin(roll)
        across = cross * cos(roll) - along * sin(roll)
        height = (0.87 + 0.23 * rnd()) * (1.0 - 0.14 * step(theta, 1.45, 2.55))
        height *= 0.69 + 0.31 * step(boundary - theta, -0.02, 0.25)
        height *= 1.0 - 0.29 * bell(cos(a) + 0.07, 0.29) * step(theta, 1.69, 1.99)
        s = np.linspace(0, 1, 38)
        omega = rnd(0, 2 * pi) + rng.choice([-1, 1]) * s * rnd(7.61, 11.4)
        rad = height * rnd(2.63, 3.79) * (0.9 + 0.12 * sin(s * 5.4))
        axis = unit(rnd(0.22, 0.79) * normal + left)
        up = unit(np.cross(axis, across))
        if np.dot(normal, up) < 0:
            up = -up
        r = cos(omega[:, None]) * across + sin(omega[:, None]) * up
        growth = normal * (height * (3.75 + 0.95 * sin(s * pi)) - 5.43 * (2 * s - 1) ** 4)[:, None]
        guide = pos + growth + rad[:, None] * r + axis * (height * 13.8 * (s - 0.5))[:, None]
        # The outer filaments follow the guide tangent. Place them on the
        # perimeter, with a little corkscrew and a few broken flyaways.
        tangent = unit(np.gradient(guide, axis=0))
        ortho = unit(np.cross(tangent, r))
        cross = unit(np.cross(ortho, tangent))
        taper = height * (0.14 + 0.88 * sin(pi * s) ** 0.54)
        paths['Hair'].append(np.column_stack((guide @ FRAME + BASE, 2.51 * taper)))
        for j in range(2 if block else 15):
            turn = j * 2.39996 + s * rnd(1.04, 2.26) + 0.14 * sin(2.3 * omega) + rnd(-0.22, 0.22)
            outward = cross * cos(turn[:, None]) + ortho * sin(turn[:, None])
            offset = rnd(2.25, 2.51) if j < 12 else rnd(2.73, 3.41)
            weight = rnd(0.353, 0.672) if j < 12 else rnd(0.091, 0.177)
            line = guide + outward * (offset * taper)[:, None]
            line += rnd(0.049, 0.23) * sin(4 * omega)[:, None] * axis
            if j >= 12:
                line += (1.22 * sin(s * pi) * sin(omega * 0.4))[:, None] * left
            key = 'Hair' if j % 4 == 0 else 'Chestnut' if j % 3 else 'Fibre'
            paths[key].append(np.column_stack((line @ FRAME + BASE, weight * taper)))
        # Break long, parallel highlights with fine strands that only lift
        # clear of the main curl over a short stretch of its length.
        if not block:
            for j in range(7):
                bend = loose(0, 2 * pi) + s * loose(1.1, 3.7) + 0.17 * sin(omega * 2)
                direction = cross * cos(bend[:, None]) + ortho * sin(bend[:, None])
                lift = loose(0.59, 1.85) * bell(s - loose(0.25, 0.72), loose(0.12, 0.34))
                filament = guide + direction * ((2.95 + lift + 0.19 * sin(3.4 * omega)) * taper)[:, None]
                line = np.column_stack((filament @ FRAME + BASE, loose(0.034, 0.097) * taper))
                paths['Hair' if j % 3 else 'Fibre'].append(line)
    for key, locks in paths.items():
        if locks:
            piping('Curls · ' + key, locks, key, 'Head', bevel=0 if key == 'Fibre' else 1)


def head(block):
    # Crown through the jaw. No eyes, nose or mouth.
    rows = [[*(BASE + x * U + y * V), *(r * U[:2]), w] for y, x, r, w in CRANIUM]
    skull, t, a = loft(rows, sides=64, power=0.911)
    skull += U * (1.75 * bell(t - 7.7, 1.18) * bell(np.abs(cos(a)) - 0.79, 0.18))[..., None]
    # The drawing keeps a blank face but breaks the outline into the
    # forehead, cheek plane and a short chin above the neck.
    z = abs(skull[..., 2])
    forward = step(cos(a), 0.4, 0.94)
    ridge = 3.42 * bell(t - 6.56, 0.44) * bell(z, 6.26)
    plane = 1.86 * bell(t - 6.35, 0.85) * bell(z - 22.51, 9.22)
    chin = 1.62 * bell(t - 9.31, 0.87) * bell(z, 13.6)
    skull += U * (forward * (ridge + plane + chin - 1.04 * bell(t - 5.75, 0.49)))[..., None]
    jaw = surface('Faceless head', skull, 'Skin', 'Head', sub=0)
    for s in [-1, 1]:
        ear(s)
    curls(block)
    return jaw
