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


def ear(side, upright):
    # The lobe, helix, antihelix and conchal bowl are a single folded sheet.
    a = np.arange(96)[None, :] * pi / 48
    r = np.linspace(0.003, 1.0, 34)[:, None]
    y = 11.65 * sin(a) * r - 0.74 * cos(a) * r + 0.2
    x = 0.38 + (7.44 - 1.68 * sin(a)) * cos(a) * r + 0.163 * y
    # The rim rolls over the upper third and fades out at the lobe.
    rim = 1 - step(y + 0.56 * x, 2, 8)
    # Keep the floor of the bowl clear of the skull. Otherwise a patch
    # of skin shadowed by the ear shows through the reduced mesh.
    bowl = bell(x - 0.66 + 0.18 * y, 3.06) * bell(y - 1.26, 4.24)
    z = (
        4.22
        - 0.87 * bell(y - 6.7, 3.6)
        + 1.87 * bell(r - 0.858, 0.114) * rim
        - 1.24 * bell(r - 0.672, 0.113) * rim
        - 2.0 * bowl
        - 2.53 * step(r, 0.915, 1)
    )
    # The antihelix forks above the bowl. The shorter branch leads
    # toward the root of the helix above the small forward-facing tragus.
    z += 1.42 * bell(x + 3.21 - 0.085 * y**2, 1.58) * bell(y - 0.52, 5.13)
    z += 1.12 * bell(x + 2.82 - 0.16 * y, 1.33) * bell(y + 4.48, 3.03)
    z += 0.91 * bell(y + 3.34 + 0.49 * x, 1.14) * bell(x, 3.53)
    z += 1.52 * bell(y + 1.52 + 0.23 * x, 1.04) * bell(x - 3.68, 3.36)
    z += 2.35 * bell(x - 4.31, 1.63) * bell(y - 1.23, 2.17)
    z += 0.85 * bell(x + 0.78, 1.47) * bell(y - 5.09, 1.5)
    z -= 0.48 * bell(x - 2.16, 1.31) * bell(y - 2.48, 1.66)
    top = np.stack([x, y, z], axis=-1)
    back = top[-1:] * np.array([1.0, 1.0, 0.0]) - [0, 0, 2.85]
    local = np.concatenate([top, back, back * [0.22, 0.22, 1.0]])
    # Turn the lobe inward and let the top of the ear stand free.
    x, y, z = local.transpose(2, 0, 1)
    z -= 0.19 * x + 0.12 * y + 0.39 * step(y, 5, 11)
    if upright:
        y *= 1.103
        y += 1.09
        x += 0.74
    attachment = np.array([233.0, 120.5, 39.25])
    ear = surface('Ear', local @ FRAME + attachment, 'Skin', 'Head', side=side)
    # Mark the exposed floor separately from the buried attachment.
    bowl_group = ear.vertex_groups.new(name='Concha')
    bowl_group.add(list(range(np.count_nonzero(r < 0.37) * a.size)), 1, 'REPLACE')
    colour = ear.data.attributes.new('Blood flow', 'FLOAT', 'POINT')
    tone = 0.34 + 0.59 * bell(local[..., 2] - 1.0, 2.6)
    colour.data.foreach_set('value', tone.astype(np.float32).ravel())


def scalp(theta, a, cropped):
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
    if cropped:
        # A high temple exposes the widest part of the frontal bone.
        # Follow its cross section all the way up to the crown.
        band = step(y, -48, -39)
        p[..., 0] += band * (x + rx * contour(cos(a)) - p[..., 0])
        p[..., 2] += band * (rz * contour(sin(a)) - p[..., 2])
    return p, unit(xyz / radii)


def hairline(a, cropped, nape):
    c = cos(a)
    # A small temple point turns back up over the helix. The tuck has
    # more fringe but leaves the same clear space around the ear.
    bottom = (
        -7.6
        - 15.4 * c
        - 7.26 * step(c, 0.38, 0.77)
        + 1.18 * step(c, 0.75, 1.0)
        + 12.7 * step(c, -0.15, -0.43)
        + (nape if cropped else 8.8) * step(c, -0.32, -0.94)
        + 12.85 * bell(c - 0.235, 0.181)
        - 3.9 * bell(c + 0.063, 0.19)
        + 0.81 * sin(9 * a - 0.38)
        + 0.68 * sin(5 * a + 0.6)
    )
    if not cropped:
        bottom += 11.8 * step(c, 0.19, 0.81)
    elif nape:
        # The upright cut exposes the temple and clears the upper ear.
        bottom -= 2.8 * step(c, -0.15, 0.39) + 1.27 * bell(c - 0.2, 0.17)
    return np.arccos(-(bottom + 8.0) / 42.6)


# Sections through three short locks, in the direction of growth, across
# the lock and away from the scalp. The last column is the local thickness.
# One turns in a flat hook, one rolls under, one opens out into a wave.
LOCKS = [
    [
        (-7, 0, -1, 0.15),
        (-5.5, -2.1, 3.6, 0.77),
        (-2.6, -3.2, 5.9, 1),
        (1.6, -2.4, 6.8, 1.04),
        (4.6, 0.1, 6.1, 0.9),
        (4.5, 3.1, 4.5, 0.76),
        (1.7, 4, 3.5, 0.59),
        (-0.3, 2.3, 3.1, 0.39),
        (0.8, 0.4, 1.2, 0.04),
    ],
    [
        (-7, -1, -0.6, 0.12),
        (-5, 0, 3.4, 0.75),
        (-2, 0.6, 6.4, 0.96),
        (1.4, 0, 7.2, 1.08),
        (4.5, -0.8, 5.9, 0.94),
        (5.2, -2, 3.1, 0.81),
        (2.9, -3.2, 1.6, 0.64),
        (0.8, -3.6, 2.6, 0.35),
        (0, -3, 4.5, 0.04),
    ],
    [
        (-8.7, -1.7, -0.5, 0.11),
        (-6.2, 1.8, 3.1, 0.72),
        (-3.2, 2.6, 5, 0.93),
        (-1.2, 0.3, 5.9, 0.99),
        (1.2, -2.4, 6.2, 1.04),
        (4.6, -2.7, 5.2, 0.89),
        (6.1, 0.1, 3.1, 0.65),
        (5.7, 2.5, 2.4, 0.36),
        (4.1, 3.1, 0.1, 0.05),
    ],
]
GUIDES = [spline(lock, 5).T for lock in LOCKS]


def growth_frame(normal, a, theta, scatter):
    """Fan out from a whorl just behind and to one side of the crown."""
    fall = np.array([0.34, 1, -0.16])
    down = unit(fall - normal * np.dot(fall, normal))
    across = np.cross(normal, down)
    turn = 0.36 + 0.46 * sin(3 * a + 3.4 * theta) + scatter
    return down * cos(turn) + across * sin(turn), across * cos(turn) - down * sin(turn)


def add_lock(paths, key, points, radii):
    paths[key].append(np.column_stack((points @ FRAME + BASE, radii)))


def fringe_amount(a):
    # A few small groups come down over the forehead between the larger
    # locks. Keep the hair directly above the ear cropped close.
    scallop = 0.5 + 0.5 * sin(15 * a + 1.9 * sin(5 * a - 0.4))
    return step(cos(a), 0.26, 0.75) * scallop**2


def behind_ear(a):
    # The short underlayer follows the steep drop behind each helix.
    c = cos(a)
    return step(c, 0.04, -0.26) * step(c, -0.66, -0.47)


def roots(paths, cropped, nape):
    """Fill the valleys with short waves. Feather the exposed hairline."""
    rng = np.random.default_rng(251)
    rnd = rng.uniform
    u = np.linspace(0, 1, 19)
    for k in range(554):
        theta = np.arccos(1 - 2 * (k + 0.5) / 554)
        a = k * 2.399963 + 1.61
        margin = hairline(a, cropped, nape) - theta
        if margin < 0.025:
            continue
        p, n = scalp(theta, a, cropped)
        t, b = growth_frame(n, a, theta, rnd(-0.84, 0.84))
        phase = rnd(0, 2 * pi) + rnd(4.5, 7.1) * u
        along = (u - 0.5) * rnd(7.2, 10.7)
        rear = behind_ear(a) * step(margin, 0.31, 0.1)
        height = (3.96 + 1.17 * rear) * sin(pi * u) ** 0.8 + 0.94 * cos(phase) - 0.56
        crest = p + along[:, None] * t + (sin(phase) * 1.92)[:, None] * b + height[:, None] * n
        r = rnd(1.00, 1.52) * sin(pi * u) ** 0.67 + 0.05
        add_lock(paths, 'Hair', crest, r)
        for sign in [-1, 1]:
            strand = crest + r[:, None] * (0.58 * n + sign * 0.82 * b)
            add_lock(paths, 'Chestnut', strand, r * 0.24)

    # Short flyaways turn back into the fine edge at the temples and
    # nape. Let a few longer tips escape, close against the forehead.
    for k in range(106):
        a = (k + rnd(-0.39, 0.39)) * 2 * pi / 106
        # Set these small locks farther into the cut and lift their
        # crests above the dark root layer without covering the ear.
        rear = behind_ear(a)
        theta = hairline(a, cropped, nape) - rnd(0.022, 0.072) - 0.047 * rear
        p, n = scalp(theta, a, cropped)
        t, b = growth_frame(n, a, theta, rnd(-0.92, 0.66))
        fringe = fringe_amount(a)
        along = (u - 0.33) * rnd(4.1, 8.4) + 5.6 * fringe * step(u, 0.14, 0.83)
        bend = rnd(0, 2 * pi) + u * rnd(3.5, 5.8)
        wave = (1.31 + 1.27 * fringe) * sin(bend)
        height = (2.76 + 1.34 * fringe + 1.96 * rear) * sin(pi * u) - 0.47
        crest = p + along[:, None] * t + wave[:, None] * b + height[:, None] * n
        gauge = rnd(0.29, 0.85)
        gauge += 0.21 * fringe + (0.78 - 0.56 * gauge) * rear
        r = gauge * sin(pi * u) ** 0.75 + 0.025
        add_lock(paths, 'Hair', crest, r)
        fan = b * cos(bend[:, None]) + n * sin(bend[:, None])
        add_lock(paths, 'Chestnut', crest + (r * 1.3)[:, None] * fan, r * 0.32)


def turn_lock(along, side, lift, fringe, rng):
    """Change the bend and roll of the tip without shifting its root."""
    u = np.linspace(0, 1, len(along))
    phase = rng.uniform(0, 2 * pi) + u * rng.uniform(5.1, 9.8)
    bend = rng.uniform(-0.82, 0.82) * step(u, 0.22, 0.91)
    sweep = sin(pi * u) * sin(phase)
    reach = along * cos(bend) - side * sin(bend) + 2.7 * fringe * step(u, 0.15, 0.72)
    drift = along * sin(bend) + side * cos(bend) + 0.91 * sweep
    roll = sin(pi * u) * (0.63 * cos(phase) + rng.uniform(-0.21, 0.21) * side)
    return reach, drift, lift + roll


def strand_frame(guide, normal):
    """Transport the section around each bend without flipping at the tip."""
    tangent = unit(np.gradient(guide, axis=0))
    across = np.empty_like(guide)
    across[0] = unit(np.cross(tangent[0], normal))
    for i in range(1, len(guide)):
        prev = across[i - 1]
        mid = tangent[i - 1] + tangent[i]
        across[i] = prev - mid * (np.dot(prev, tangent[i]) / np.dot(mid, tangent[i]))
    return across, np.cross(tangent, across)


def strands(paths, guide, radius, normal, rng, block):
    """Let a smaller section peel off the lock, then taper back into it."""
    rnd = rng.uniform
    u = np.linspace(0, 1, len(guide))
    across, up = strand_frame(guide, normal)
    twist = rnd(0, 2 * pi) + u * rnd(-3.3, 3.3)
    lift = bell(u - rnd(0.31, 0.74), rnd(0.14, 0.29))
    radial = across * cos(twist[:, None]) + up * sin(twist[:, None])
    branch = guide + radial * (radius * (0.62 + 0.82 * lift))[:, None]
    split = radius * rnd(0.48, 0.72) * (0.88 + 0.12 * lift)
    # Pinch the core where the lock divides. Preserve the peak gauge
    # used by the web reduction to select guides.
    core = radius * (1 - rnd(0.14, 0.26) * lift)
    core *= radius.max() / core.max()
    add_lock(paths, 'Hair', guide, core)
    add_lock(paths, 'Hair', branch, split)
    if block:
        return
    # Fibres cross, separate and sink back into the bundle. Concentrate
    # them on the exposed side to interrupt long, smooth highlights.
    for j in range(20):
        line, width = (branch, split) if j < 5 else (guide, core)
        phase = rnd(0, 2 * pi) + u * rnd(8, 16)
        spin = twist + j * 2.39996 + rnd(-1.8, 1.8) * u + rnd(0.11, 0.32) * sin(phase)
        radial = across * cos(spin[:, None]) + up * sin(spin[:, None])
        direction = unit(radial + rnd(0.17, 0.46) * normal)
        offset = width * (1.01 + 0.16 * cos(phase) + 0.09 * sin(1.7 * phase))
        weight = width * rnd(0.075, 0.19) * (1 + 0.21 * sin(phase))
        key = 'Fibre' if j in (3, 11, 17) else 'Hair' if j % 5 == 0 else 'Chestnut'
        add_lock(paths, key, line + direction * offset[:, None], weight)
    # A loose hair spans only part of one curl. Bury both ends in the
    # core so that no clipped ends show in profile.
    for j in range(4):
        length = rng.integers(14, 27)
        start = rng.integers(0, len(guide) - length + 1)
        span = slice(start, start + length)
        v = np.linspace(0, 1, length)
        angle = rnd(0, 2 * pi) + rnd(-2.8, 2.8) * v
        radial = across[span] * cos(angle[:, None]) + up[span] * sin(angle[:, None])
        direction = unit(radial + 0.56 * normal)
        offset = 0.74 * core[span] + sin(pi * v) * rnd(1.2, 2.95)
        weight = rnd(0.045, 0.114) * sin(pi * v) ** 0.6
        add_lock(paths, 'Chestnut' if j else 'Fibre', guide[span] + direction * offset[:, None], weight)


def curls(block, cropped, nape):
    az = np.arange(104)[None, :] * pi / 52
    t = np.linspace(0.004, 1.0, 38)[:, None]
    p, normal = scalp(t * hairline(az, cropped, nape), az, cropped)
    coverage = (2.75 if cropped else 2.52) - 4.89 * step(t, 0.934, 1)
    p += normal * coverage[..., None]
    cap = surface('Hairline', p @ FRAME + BASE, 'Roots', 'Head', caps=False)
    if cropped:
        # Leave the turned-under rows out of the scalp coverage test.
        hair = cap.vertex_groups.new(name='Crown')
        count = int(np.count_nonzero(t < 0.934)) * p.shape[1]
        hair.add(list(range(count)), 1.0, 'REPLACE')

    paths = {'Hair': [], 'Chestnut': [], 'Fibre': []}
    if not block:
        roots(paths, cropped, nape)
    # Keep the cut and parting identical at both preview qualities.
    rng = np.random.default_rng(719)
    rnd = rng.uniform
    count = 345
    for k in range(count):
        theta = np.arccos(1 - 2 * (k + 0.5) / count) + rnd(-0.042, 0.042)
        a = k * 2.399963 + rnd(-0.043, 0.043)
        margin = hairline(a, cropped, nape) - theta
        if margin < 0.018:
            continue
        p, n = scalp(theta, a, cropped)
        t, b = growth_frame(n, a, theta, rnd(-0.73, 0.73))
        # Keep the most lift above the forehead. Shorten the locks up
        # from the edge and flatten them as they pass around the ear.
        edge = step(margin, 0.01, 0.31)
        temple = bell(cos(a) + 0.05, 0.41) * step(theta, 0.84, 1.54)
        fringe = step(cos(a), 0.4, 0.92) * step(theta, 0.35, 0.95)
        scale = (0.69 + 0.31 * edge) * (1 - 0.24 * temple + 0.16 * fringe)
        scale *= 1 - 0.17 * step(theta, 1.53, 2.56)
        length, width, height, thickness = GUIDES[rng.integers(len(GUIDES))]
        along = length * rnd(0.86, 1.24) * (0.71 + 0.29 * scale)
        side = width * rng.choice([-1, 1]) * rnd(0.85, 1.39) * scale
        lift = height * rnd(0.86, 1.16) * scale
        detail = np.random.default_rng((903, k))
        along, side, lift = turn_lock(along, side, lift, (1 - edge) * fringe_amount(a), detail)
        guide = p + along[:, None] * t + side[:, None] * b + lift[:, None] * n
        radius = thickness * rnd(2.12, 2.74) * scale
        strands(paths, guide, radius, n, detail, block)
    for key, locks in paths.items():
        if locks:
            piping('Curls · ' + key, locks, key, 'Head', bevel=0 if key == 'Fibre' else 1)


def head(block, *, cropped=False, nape=0, upright=False):
    # Crown through the jaw. No eyes, nose or mouth.
    rows = [[*(BASE + x * U + y * V), *(r * U[:2]), w] for y, x, r, w in CRANIUM]
    skull, t, a = loft(rows, sides=64, power=0.911)
    skull += U * (1.75 * bell(t - 7.7, 1.18) * bell(np.abs(cos(a)) - 0.79, 0.18))[..., None]
    # The drawing keeps a blank face but breaks the outline into the
    # forehead, cheek plane and a short chin above the neck.
    z = abs(skull[..., 2])
    forward = step(cos(a), 0.4, 0.94)
    plane = 1.86 * bell(t - 6.35, 0.85) * bell(z - 22.51, 9.22)
    if not cropped:
        slope = 1.34 * bell(t - 6.42, 1.12) * bell(z, 16.8)
        chin = 0.68 * bell(t - 9.12, 1.15) * bell(z, 17.4)
        skull += U * (forward * (slope + 0.58 * plane + chin))[..., None]
    else:
        # Carry the cheek down to a narrower set of jaw angles. Keep the
        # blank plane of the face calm even in direct frontal light.
        chin_depth = bell(t - 9.6, 1.65)
        jawline = step(t, 6.21, 9.2)
        slope = 1.42 * bell(t - 6.42, 0.89) * bell(z, 16.71)
        skull += U * (forward * (0.47 * plane + slope + 0.72 * bell(t - 8.98, 1.24)))[..., None]
        skull += (
            V
            * (2.12 * chin_depth * (0.82 - 0.72 * forward) + 0.31 * jawline - 0.67 * bell(t - 10.9, 1.13))[
                ..., None
            ]
        )
        skull -= U * (step(t, 8.8, 12) * 4.38 + bell(t - 9, 1.7) * 0.57)[..., None]
        skull[..., 2] *= 1 - 0.056 * bell(t - 8.67, 1.52) - 0.055 * bell(t - 10.2, 0.91)
        skull -= V * (1.62 * step(z, 10, 36) * bell(t - 9, 1.36))[..., None]
    if upright:
        # Turn the bottom corners of the jaw in toward the chin.
        skull[..., 2] *= 1 - 0.04 * bell(t - 9.7, 1.27)
        skull -= V * (1.63 * step(z, 2, 24) * bell(t - 10.17, 1.57))[..., None]
    if upright or not cropped:
        # Sweep the cheek up towards the ear, then round the turn under
        # the chin. In pike the original face is fitted to the two shins.
        side = step(cos(a), -0.21, 0.27) * step(z, 13, 32)
        cheek = t + 0.65 * (step(z, 14, 39) - 0.5)
        arch = 0.62 * bell(cheek - 6.35, 0.98)
        hollow = 0.83 * bell(cheek - 7.43, 0.91)
        angle = 0.54 * bell(t - 8.46, 0.79)
        skull[..., 2] += np.sign(skull[..., 2]) * side * (arch - hollow + angle)
        skull -= V * (1.68 * side * bell(t - 8.84, 1.05))[..., None]
        chin = bell(t - 9.34, 1.28) * bell(z, 18.9)
        skull += U * (forward * (0.52 * chin - 0.26 * bell(cheek - 7.84, 1.08)))[..., None]
        skull -= V * (0.48 * bell(t - 9.85, 0.93) * bell(z, 16.8) * forward)[..., None]
    jaw = surface('Faceless head', skull, 'Skin', 'Head', sub=0)
    for s in [-1, 1]:
        ear(s, upright)
    curls(block, cropped, nape)
    return jaw
