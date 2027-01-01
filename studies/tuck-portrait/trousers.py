"""The two trouser legs share a seat seam and meet at one waistband."""

import bpy
import numpy as np
from forms import (
    ORIGIN,
    UNIT,
    arc,
    bell,
    cos,
    drawing,
    loft,
    mesh,
    mirror,
    pi,
    piping,
    sin,
    spline,
    step,
    strips,
    surface,
    unit,
    world,
)
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from waist import SEAM, frame

# Each half starts at the waist, follows the centre back to the crotch and
# closes underneath the folded thigh. Intermediate rings fan out around the seat.
SEAT = [
    [
        *SEAM[4::-1],
        (122.5, 371, 0),
        (135.1, 390.2, 0),
        (155.1, 404.3, 0),
        (176.5, 410.03, 0),
        (192.15, 400, 0),
        (198, 385, 0),
        (193, 365, 0),
        (185, 344, 0),
        (174, 324, 0),
        *SEAM[6:4:-1],
    ],
    [
        (157.3, 310, 65.4),
        (145.24, 326, 69.1),
        (132.3, 342, 68.04),
        (125.2, 351, 58.66),
        (122.3, 361, 43.67),
        (126.8, 376, 31.37),
        (142.24, 397, 24),
        (162.7, 409, 18),
        (186, 413.9, 15),
        (206, 405, 13),
        (213, 385, 11),
        (205, 362, 9),
        (193, 339, 6),
        (181, 318, 10),
        (169, 300, 19),
        (159, 297, 43),
    ],
    [
        (162.65, 304, 60),
        (156.65, 322, 71.68),
        (151.91, 340, 77.86),
        (149.9, 360, 74.5),
        (148.7, 377, 63),
        (150.4, 392, 54),
        (161.42, 406.36, 44),
        (182.61, 414.39, 35.9),
        (205, 410, 30),
        (220, 399, 23),
        (222, 378, 16),
        (210, 357, 6),
        (197, 334, 2.6),
        (184, 313, 6),
        (172, 297, 15),
        (163, 292, 37),
    ],
    [
        (165, 294, 47),
        (168, 313, 66),
        (170, 330, 76),
        (174, 348, 82),
        (174.63, 365, 80),
        (180.2, 384, 74),
        (189, 396, 64),
        (210, 401, 53),
        (227, 396, 37),
        (236, 379, 24),
        (230.4, 364, 12),
        (213, 350, 3),
        (200, 329, 0.2),
        (187, 310, 2),
        (175, 295, 12),
        (167, 288, 29),
    ],
]

# The first two pairs of each row are the inner and outer sagittal edges.
# The sections change orientation as the fabric turns around the knee.
LEG = [
    (170, 281, 237.5, 366, 39, 43),
    (194, 253, 244.25, 325, 39, 40),
    (218, 226, 248.16, 291, 36, 37),
    (238, 207, 251.1, 278, 34, 34),
    (259, 193, 253.41, 270, 33, 33),
    (278, 189, 254.1, 265, 32, 32),
    (296, 193, 255.3, 264, 32, 31),
    (309, 207, 256.2, 265.7, 31, 30),
    (313, 225, 254.3, 271, 31, 30),
    (313, 248, 252, 278, 30, 29),
    (310, 274, 249, 290, 28, 28.7),
    (304, 303, 246, 310, 26, 26.7),
    (295, 330, 244, 332, 24, 24.1),
    (289, 353, 240, 352, 22, 22.1),
    (286, 369, 238, 368, 21, 21),
    (285, 382, 237, 378, 20, 20),
    (282, 397, 238, 390, 19, 19),
]


def fold(x, y, start, end, width, depth, bow=0, peak=0.42):
    """A curved, tapering valley with a soft ridge on its loaded side."""
    dx, dy = np.subtract(end, start)
    length = np.hypot(dx, dy)
    u = ((x - start[0]) * dx + (y - start[1]) * dy) / length**2
    v = ((x - start[0]) * dy - (y - start[1]) * dx) / length
    w = v - 4 * bow * u * (1 - u)
    r = w / (width * (0.67 + 0.5 * bell(u - peak, 0.37)))
    return (
        depth
        * (step(u, 0, peak) * step(u, 1, peak))
        * (0.52 * bell(r - 1.42, 1.16) - bell(r, 0.94) + 0.17 * bell(r + 1.45, 1.32))
    )


def loaded_shin(t, a, y, side):
    """Drape the grain towards the grasp, with the pull strongest at the
    outer seam. The shorter creases stop just above and below the hand."""
    u = 29.0 * arc(a - 0.48)
    v = y + 1.5 * side
    shin = step(t, 11.38, 12.84) * step(t, 18.6, 17.18)
    width = step(u, -47, -24) * step(u, 43, 29)
    # Wide pressure under the palm and short transverse folds against
    # the curve of the shin, before the final fingertip collision pass.
    relief = -1.28 * step(v, 244, 265) * step(v, 310, 295) * width
    relief += 0.59 * bell(v - 303 + 0.13 * u, 5.8) * bell(u - 17, 23)
    relief += 0.43 * bell(v - 247 - 0.22 * u, 5.4) * bell(u - 9, 18)
    for row in [
        ((-1, 257), (24, 220 + side * 3), 1.14, 1.17, -2.55, 0.47),
        ((13, 257), (33, 228), 1.53, 0.95, -2.75, 0.34),
        ((-9, 258), (12, 234), 1.19, 0.64, 1.71, 0.29),
        ((-22, 254), (2, 241), 1.11, 0.68, -1.3, 0.42),
        ((-4, 298), (23, 316 + 3 * side), 1.37, 0.92, -1.46, 0.42),
        ((-14, 294), (14, 310), 1.51, 0.73, 1.63, 0.36),
        ((21, 296), (-14, 352), 2.06, 2.03 + 0.29 * side, -4.77, 0.41),
        ((28, 300), (11, 333 + 4 * side), 1.46, 1.31, -1.82, 0.49),
        ((-15, 299), (-19, 335), 1.25, 0.51, 2.49, 0.39),
    ]:
        relief += fold(u, v, *row)
    return relief * shin * width


def finish(p, t, a, side):
    x, y, z = p.transpose(2, 0, 1)
    # Flatten the compressed outer gusset. The fabric spans the crook of
    # the knee between the thigh and the calf, with space beneath it.
    knee = step(t, 4.8, 8.0) * step(t, 14.4, 11.0) * step(a, 1.21, 2.11) * step(a, 3.22, 2.51)
    z += 26.7 * knee * (np.maximum(sin(a), 0.02) ** 0.39 - np.maximum(sin(a), 0.02))
    y += 3.5 * knee * bell(arc(a - 2.42), 0.56)
    # In a tight tuck the thigh presses against the calf. Round out the
    # fold toward its lateral edge and leave clearance in the middle.
    crook = 1.93 * bell(y - 268, 18) * bell(z - 42, 7.5)
    seat = (1.15 * bell(y - 332, 13) + 1.22 * bell(y - 369, 8.5)) * step(z, 25, 34)
    x += (crook + seat) * step(t, 9.43, 8.19) * bell(arc(a - pi), 0.79)
    # Both sides turn together in the popliteal fold. Overlap the
    # silhouettes of thigh and shin while keeping their surfaces apart.
    x += 1.91 * bell(y - 266, 11) * bell(x - 255, 13) * bell(z - 46, 6.7)
    x += (1.73 * bell(z - 36.5, 7.68) - 0.76 * bell(z - 20.3, 3.19)) * bell(y - 376, 15) * bell(x - 237, 13.2)
    outer = step(sin(a), -0.035, 0.70)
    # The hip crease loads the outer thigh. The two deeper folds run
    # under the forearm. The shorter ones release well above the seat.
    gathers = [
        ((144, 315), (121, 349), 1.44, 1.25, -2.2, 0.42),
        ((161, 311), (124, 371), 2.27, 1.91, -4.9, 0.36),
        ((174, 305), (137, 375), 1.51, 2.13, -6.2, 0.54),
        ((180, 297), (155, 389), 2.11, 3.24, -7.6, 0.42),
        ((180, 314), (174, 363), 1.54, 1.26, -4.6, 0.36),
        ((185, 300), (193 + 3 * side, 389), 1.86, 3.61, -5.91, 0.49),
        ((190, 307), (215, 380 + 4 * side), 2.02, 2.59, -3.21, 0.49),
        ((198, 308), (210, 354), 1.53, 1.87, -3.36, 0.42),
        ((193, 311), (230, 342), 1.87, 0.98, -2.9, 0.44),
    ]
    d = sum(fold(x, y, *row) for row in gathers) * outer * step(t, 6.3, 4.5) * step(t, 0.1, 0.87)
    # Below the elastic the gathers become shorter and finer.
    d *= 1.0 - 0.58 * step(x, 158, 129) * step(y, 326, 355)
    rear = step(x, 155, 128) * step(y, 309, 344) * step(y, 412, 386)
    edge = y - 356 + 0.0057 * z * z
    # Lay each little crease along the grain instead of stamping a
    # periodic wave across the different lengths of the two panels.
    spread = z - 0.011 * z * edge
    pleats = np.zeros_like(x)
    for at, width, weight, length in [
        (4.4, 1.02, 0.55, 12),
        (9.6, 0.92, 0.82, 13),
        (13.8, 1.01, 0.51, 9),
        (19.2, 1.05, 1.02, 18),
        (24.1, 1.24, 1.23, 16),
        (29.8, 1.12, 0.93, 12),
        (33.7, 0.97, 0.8, 15),
        (37.2, 1.14, 1.17, 18),
        (43, 1.21, 0.81, 13),
    ]:
        u = (spread - at) / width
        pleats += weight * (0.41 * bell(u - 1.5, 1.24) - bell(u, 0.93)) * step(edge, length, 1.9)
    d += 2.07 * rear * step(edge, -0.14, 2.3) * pleats
    d += 1.54 * rear * bell(z - 30, 21) * bell(y - 378, 19)
    # Seat seam tension flattens the high point at the sacrum, then
    # draws the cloth into a shallow valley below the turned pelvis.
    seat = step(y, 353, 396) * step(x, 210, 177)
    d -= seat * (0.81 * bell(z, 3.52) + 2.07 * bell(z, 13.61))
    d += seat * 1.48 * bell(z - 27, 18.5)
    d -= 0.28 * bell(z, 1.33) * bell(y - 379, 32) * step(x, 177, 130)
    # Two deep pleats turn into the bend of the knee, with a shorter
    # break on the calf. Stop the folds at the tape so the patella stays
    # taut. Displace laterally to keep thigh and calf free to slide.
    pleat = [
        ((251.8, 258), (265 + 3 * side, 203), 1.57, 2.59, -3.86, 0.51),
        ((254.5, 255), (286, 204 + 4 * side), 1.46, 2.73, 2.08, 0.46),
        ((257, 250), (301, 229), 1.63, 1.51 - 0.29 * side, 3.65, 0.47),
        ((259, 238), (302, 214), 1.22, 0.85, 2.2, 0.36),
        ((250.2, 254), (239, 206), 1.57, 0.93, -1.4, 0.56),
    ]
    seam_dist = arc(a - side_seam(t)) * np.interp(t, [0, 5, 10, 15, 20], [57, 43, 32, 28, 20])
    fan = sum(fold(x, y, *row) for row in pleat)
    fan *= 0.74 * step(seam_dist, 0, 8)
    lateral = step(t, 4.1, 5.3) * step(t, 13.5, 12.2) * step(z, 45, 60)
    # The outer face bridges the space between thigh and calf. The
    # fabric goes taut there, leaving one narrow pressed line.
    bridge = x - 256 + 0.24 * (y - 252)
    z += lateral * (
        fan + 2.5 * bell(bridge, 8.2) * bell(y - 249, 14.3) - 0.96 * bell(bridge, 2.14) * bell(y - 250, 11.1)
    )
    # Fabric breaks at the ankle and pools on the stiffer turned cuff.
    w = 22 * arc(a - 0.46)
    breaks = [
        ((46, 365), (-6, 307), 3.62, 2.96, 4.9, 0.55),
        ((46, 372), (5, 331), 2.59, 2.42, 5.1, 0.38),
        ((43, 357), (13, 375), 2.65, 3.44, -2.6, 0.47),
        ((39, 368), (11, 386), 2.13, 3.64, 1.26, 0.45),
        ((26, 381), (-20, 364), 3.22, 2.31, -2.4, 0.39),
        ((14, 381), (-32, 376), 1.94, 2.43, -1.62, 0.52),
        ((-44, 379), (-19, 364), 2.49, 2.32, 3.1, 0.59),
        ((-9, 369), (-42, 357), 2.24, 2.36, 1.6, 0.51),
        ((-13, 336), (-51, 358), 4.21, 2.18, 3.7, 0.54),
    ]
    grain = w + side * (0.87 + 1.87 * cos(0.07 * y))
    level = y + side * (2.71 * bell(w - 14, 19) - 1.93 * bell(w + 20, 21))
    # The vertical seam carries the tension through the diagonal folds.
    slack = (0.87 - 0.37 * bell(seam_dist, 3.8)) * step(t, 15, 16) * step(t, 19.28, 19.05)
    d += slack * sum(fold(grain, level, *row) for row in breaks)
    d += loaded_shin(t, a, y, side)
    # The side seam changes direction over the patella and runs down to
    # the outside of the ankle. A narrow channel each side catches light.
    welt = 0.55 * bell(seam_dist, 1.33) - 0.48 * bell(abs(seam_dist) - 1.75, 1.04)
    d += welt * step(t, 0.12, 0.62) * step(t, 19.38, 19.02)
    d += 0.31 * bell(arc(a - 0.12), 0.095) * step(t, 9, 11) * step(t, 19.3, 18.5)
    # A tilted hem turns over the heel.
    p[..., 1] += 2.59 * cos(a) * step(t, 17.8, 19.81)
    d *= 1.0 - step(a, 1.78, 2.14) * step(t, 4.8, 7) * step(t, 14.5, 12)
    n = unit(np.cross(np.gradient(p, t[:, 0], axis=0), np.roll(p, -1, 1) - np.roll(p, 1, 1)))
    p += d[..., None] * n
    return p


def side_seam(t):
    """Trace the seam through one angle per SEAT and LEG control ring."""
    seat = [0.36, 0.30, 0.395, 0.54]
    thigh = [1.20, 1.51, 1.50, 1.427]
    knee = [1.36, 1.32, 1.31, 1.345, 1.415, 1.417]
    shin = [1.363, 1.29, 1.246, 1.248, 1.251, 1.256, 1.26]
    # The first two spans of the seat have three times the normal
    # sampling density. Follow those same fractional rings for the welt.
    angles = seat + thigh + knee + shin
    path = spline(angles, 42)
    return np.interp(t, np.linspace(0, len(angles) - 1, len(path)), path)


def fitted_welt(name, line, gauge, cloth):
    """Seat the thread on the finished surface and trim the fine ends."""
    visible = gauge > 0.02
    line = line[visible]
    if cloth is not None:
        fitted = [cloth.find_nearest(Vector(point))[0] for point in world(line)]
        line = drawing(fitted)
    piping(name, [np.column_stack((line, gauge[visible]))], 'Welt', 'Kit', bevel=1)


def stitch(p, t, side, cloth):
    at = side_seam(t[:, 0]) * p.shape[1] / (2 * pi)
    j = np.floor(at).astype(int)
    k = np.arange(len(j))
    f = (at - j)[:, None]
    line = (1 - f) * p[k, j] + f * p[k, j + 1]
    # The stitched line must follow the actual subdivided surface. A
    # chord between two pattern rings can span a fold in the seat.
    path = spline(np.column_stack((line, t)), 3)
    at = path[:, 3]
    gauge = 0.182 * step(at, 0.08, 0.45) * step(at, 19.1, 18.75)
    fitted_welt('Outseam', mirror(path[:, :3], side), gauge, cloth)


def compression(p, arm):
    """Drape the inside of the grip over the final arm surface.

    Move the trousers inward along the section radius under the hand and
    laterally under the forearm. Each contact imposes a minimum displacement.
    Relax the rest of the fabric onto that envelope with a screened Laplacian.
    """
    arm_tree = BVHTree.FromObject(arm, bpy.context.evaluated_depsgraph_get())
    x, y, z = p.transpose(2, 0, 1)
    palm = step(x, 252, 276)
    forward = x - 279 + 0.16 * (y - 278)
    calf = unit(np.stack([forward, 0.147 * forward, z - 27.7 + 0.057 * (y - 277)], axis=-1))
    direction = -unit(palm[..., None] * calf + (1 - palm)[..., None] * [0, 0, 1])
    sample = (x > 143) & (y > 221) & (y < 334) & (z > 1)
    limit = np.zeros_like(x)
    for i, j in zip(*np.nonzero(sample), strict=True):
        point = Vector(world(p[i, j]))
        nearest, normal, _, _ = arm_tree.find_nearest(point, 0.034)
        if nearest is None:
            continue
        gap = (point - nearest).dot(normal) / UNIT
        if gap >= 0.21:
            continue
        dx, dy, dz = direction[i, j]
        incidence = normal.dot(Vector((dx, dz, -dy)))
        if incidence > 0.36:
            limit[i, j] = (0.21 - gap) / incidence
    pull = limit.copy()
    tension = 0.944 - 0.085 * palm
    for _ in range(62):
        q = 0.25 * (np.roll(pull, 1, 0) + np.roll(pull, -1, 0) + np.roll(pull, 1, 1) + np.roll(pull, -1, 1))
        pull = np.maximum(limit, tension * q)
        pull[[0, -1]] = 0
    p += direction * pull[..., None]


def pattern(block):
    samples = 6 if block else 14
    sides = 16 * samples
    stations = [[0.5 * (x + u), 0.5 * (y + v), w, 0.5 * (x - u), 0.5 * (y - v), r] for x, y, u, v, w, r in LEG]
    knee, _, a = loft(stations, 1, sides)
    seat = np.array([spline(row, samples, True) for row in SEAT])
    control = np.concatenate([seat, knee])
    p = spline(control, samples)
    t = np.arange(len(p))[:, None] / samples
    if not block:
        # The fabric fans out from a single seam over the seat. Sample the
        # first two spans more densely to keep the little gathers distinct.
        high = spline(control[:4], 3 * samples)[: 6 * samples]
        p = np.concatenate((high, p[2 * samples :]))
        t = np.concatenate((np.arange(len(high))[:, None] / (3 * samples), t[2 * samples :]))
    legs = {1: p, -1: p.copy()}
    if not block:
        for side, leg in legs.items():
            finish(leg, t, a, side)
    return legs, t, a, samples


def trousers(block, cloth, arms):
    legs, t, a, samples = cloth
    rear = np.arange(4 * samples, 14 * samples + 1)
    # Each hand loads its own leg. Only the stitched centre seam is
    # shared between the two panels after solving the local pressure.
    for side, leg in legs.items():
        if not block:
            compression(leg, arms[side])
        z = leg[..., 2]
        z[:] = 0.09 + 0.5 * (z + np.sqrt(z * z + 2.3))
        z[0, rear] = 0
    n, m = legs[1].shape[:2]
    faces = strips(n, m, caps=False)
    other = np.arange(n * m).reshape(n, m) + n * m
    other[0, rear] = rear
    faces += other.ravel()[np.array(faces)[:, ::-1]].tolist()
    both = np.concatenate((legs[1], mirror(legs[-1], -1))).reshape(-1, 3)
    used, index = np.unique(np.array(faces).ravel(), return_inverse=True)
    pants = mesh('Competition trousers', both[used], index.reshape(-1, 4).tolist(), 'Pearl', 'Kit', 1)
    surface_tree = None if block else BVHTree.FromObject(pants, bpy.context.evaluated_depsgraph_get())
    band(legs[1], samples, cloth=surface_tree)
    for side, leg in legs.items():
        if not block:
            stitch(leg, t, side, surface_tree)
        cuff(leg, t, a, side)


def cuff(p, t, a, side):
    centre = p.mean(axis=1, keepdims=True)
    normal = unit(p - centre)
    level = t[:, 0]
    rows = []
    for at, amount in [
        (18.99, -1.1),
        (18.98, 0.15),
        (19.015, 0.88),
        (19.071, 1.39),
        (19.123, 0.78),
        (19.17, 0.42),
        (19.24, 1.24),
        (19.33, 1.19),
        (19.49, 0.44),
        (19.72, 0.54),
        (19.81, 0.8),
        (19.87, 1.12),
        (19.92, 0.62),
        (19.96, 0.36),
        (20, 0.58),
        (20, -1.82),
    ]:
        i = np.searchsorted(level, at) - 1
        f = (at - level[i]) / (level[i + 1] - level[i])
        point = (1 - f) * p[i] + f * p[i + 1]
        n = (1 - f) * normal[i] + f * normal[i + 1]
        ripple = 0.09 * cos(55 * a[0]) + 0.31 * cos(4 * a[0] + (at - 19) * 4.0)
        rim = point + n * (amount + ripple)[:, None]
        rim[:, 1] += 0.63 * sin(2 * a[0] + 0.45) * step(at, 19.11, 19.74)
        rim[:, 2] = np.maximum(0.06, rim[:, 2])
        rows.append(rim)
    surface('Ankle binding', np.array(rows), 'Pearl', 'Kit', sub=1, side=side, caps=False)


def band(p, k, *, cloth=None):
    # Follow the tilt of the tucked trunk, curling the elastic under at
    # the upper and lower edges. The ribbing pulls into the trouser seam.
    path, up, out = frame(4 * k)
    angle = 2 * pi * np.arange(len(path)) / len(path)
    rib = 0.101 * sin(129 * angle + 0.59 * sin(33 * angle)) + 0.052 * cos(71 * angle) + 0.082 * sin(31 * angle)
    x, _, z = path.T
    centre = (0.48 * bell(z, 0.84) - 0.18 * bell(abs(z) - 1.4, 0.55)) * step(x, 141, 122)
    rows = []
    for height, relief in [
        (8.9, -3.7),
        (10.0, -1.23),
        (10.1, 0.41),
        (9.7, 0.96),
        (9.2, 1.17),
        (8.91, 0.51),
        (8.45, 0.79),
        (7.62, 1.12),
        (4.0, 0.98),
        (1.8, 1.25),
        (1.12, 0.79),
        (0.58, 1.74),
        (-0.08, 1.23),
        (-0.51, 0.82),
        (-1.56, -1.48),
    ]:
        welt = centre * step(relief, -1, 0.4)
        grain = rib * step(height, 0, 2) * step(height, 10, 7.8)
        rows.append(path + height * up + (relief + welt + grain)[:, None] * out)
    loop = np.array(rows)
    elastic = mesh('Waistband', loop, strips(*loop.shape[:2], caps=False), 'Pearl', 'Kit', 1)
    size = len(path)
    for label, row in [('Inner lip', 1), ('Outer lip', 3)]:
        group = elastic.vertex_groups.new(name=label)
        group.add(list(range(row * size, (row + 1) * size)), 1.0, 'REPLACE')
    # Follow the welded edge down the back and around the folded seat.
    line = spline(p[0, 4 * k : 9 * k + 1], 3)
    distance = np.linspace(0, 5, len(line))
    gauge = 0.265 * step(distance, 0.0, 0.12) * step(distance, 5, 4)
    fitted_welt('Centre seam', line, gauge, cloth)


# Matched stations from the opening to the big toe. The first three fit
# the two different cuffs. In tuck the heel rolls up toward
# the seat. In extension the heel clears the cuff before the arch rises.
# Each row gives the centre, the tilted instep radius and the half-width.
TUCK_FOOT = [
    (261, 378, 18, 16, 2, 16),
    (258, 387, 18, 21, 5, 17),
    (253, 395, 18, 29, 6, 19),
    (251, 402, 18, 29.5, 5, 18.9),
    (252.4, 409, 17.8, 27.5, 3.8, 18.4),
    (256.4, 417, 17.2, 23.7, 2.4, 17.8),
    (260.3, 426, 16.4, 20.6, 1.2, 17.1),
    (262.2, 436, 15.9, 18.3, 0.4, 16.6),
    (262, 446, 16.1, 16.5, 0, 16.9),
    (260.9, 456, 16.1, 14.3, 0, 16.8),
    (259.6, 465, 14.3, 12.2, 0, 14.9),
    (258.7, 472, 11.4, 9.6, 0, 11.9),
    (258.2, 477.6, 8.2, 7, 0, 8.4),
    (258, 481.3, 6.2, 4.2, 0, 5.3),
    (258, 482.9, 5.8, 1.1, 0, 1.5),
]

EXTENDED_FOOT = [
    (-0.34, 341, 16.08, 10.82, 0, 11.03),
    (-0.34, 346.2, 16.08, 11, 0, 11.23),
    (-0.34, 351.5, 16.08, 15.18, 0, 15.47),
    (-2.25, 358, 15.85, 18.75, 0.6, 15.92),
    (-2.75, 365, 15.6, 20.3, 1.4, 16.2),
    (-0.4, 372.5, 15.2, 19.35, 1.5, 15.8),
    (4.08, 382, 14.58, 16.17, 0.8, 14.76),
    (6.93, 393, 14.10, 13.62, 0.3, 14.03),
    (7.98, 405, 14.48, 12.49, 0, 15.17),
    (7.61, 414.5, 13.88, 11.58, 0, 14.61),
    (7.9, 424, 12.15, 9.37, 0, 12.87),
    (8.45, 432.5, 9.7, 7.55, 0, 10.2),
    (8.7, 438.1, 6.9, 5.85, 0, 7.1),
    (8.8, 441.3, 5.2, 3.7, 0, 4.45),
    (8.85, 442.7, 4.8, 1, 0, 1.35),
]


def sock_relief(t, a):
    """Stretch the knit over the instep and turn it under the ball."""
    # The reinforced heel cup interrupts the ribs below the binding.
    turn = t - 5.26 + 1.12 * cos(a)
    heel = step(cos(a), 0.45, -0.65)
    ribs = step(t, 2.31, 3.04) * step(t, 10.05, 8.28) * (1 - heel * step(turn, 0.14, -0.14))
    d = 0.069 * cos(44 * a + 0.57 * sin(0.86 * t)) * ribs
    d += heel * (0.34 * bell(turn, 0.118) - 0.24 * bell(turn + 0.17, 0.13))
    # A higher arch on the inside, with the fifth metatarsal just
    # discernible through the stretched cloth on the outside.
    d -= 1.16 * bell(t - 6.63, 1.32) * bell(arc(a + 2.55), 0.56)
    d += 0.59 * bell(t - 8.78, 1.23) * bell(arc(a - 1.91), 0.66)
    d += 0.68 * bell(t - 7.09, 1.95) * bell(arc(a + 0.36), 0.38)
    d -= 0.48 * bell(t - 6.02, 1.22) * bell(arc(a - 1.74), 0.47)
    # Two short slack folds beneath the arch. The upper surface stays taut.
    arch = t - 6.48 + 0.47 * cos(a) + 0.17 * sin(a)
    d += (0.39 * bell(arch, 0.18) - 0.32 * bell(arch + 0.21, 0.16)) * bell(arc(a - 2.74), 0.92)
    d -= 0.28 * bell(arch - 0.42 - 0.18 * sin(a), 0.16) * bell(arc(a - 2.33), 0.66)
    # The toe seam curves toward the little toe. The knit bridges
    # the toe pads, leaving a longer break beside the big toe.
    cap = t - 10.83 + 0.56 * sin(a) - 0.24 * cos(a)
    d += 0.28 * bell(cap, 0.156) - 0.24 * bell(cap + 0.19, 0.15)
    for angle, at, depth in [(-0.32, 11.48, 0.64), (0.24, 10.94, 0.41), (0.71, 10.12, 0.32)]:
        across = arc(a - angle - 0.135 * (t - at))
        d -= depth * bell(across, 0.155) * bell(t - at, 1.31)
    # Slack turns diagonally under the outside of the ball, dying out
    # before the toe seam and the loaded inner edge.
    crease = t - 9.36 - 0.93 * cos(a - 2.96)
    d += (0.51 * bell(crease, 0.34) - 0.79 * bell(crease + 0.43, 0.29)) * bell(arc(a - 1.93), 0.87)
    return d * step(t, 2.11, 2.81) * step(t, 13.1, 12.14)


def sock(side, block, *, extended=None):
    stations = TUCK_FOOT if extended is None else EXTENDED_FOOT
    p, t, a = loft(stations, 6 if block else 10, 80 if block else 224)
    # Shorter lateral toes give a sloping toe box, with a rounded medial
    # tip. Keep both openings fixed as the two feet extend together.
    lateral = step(sin(a), -0.12, 0.95) * step(t, 8, 9.65) * step(t, 14, 12.4)
    p[..., 1] -= 2.45 * bell(t - 10.5, 1.75) * lateral
    p[..., 2] -= 1.35 * bell(t - 10.15, 1.58) * lateral
    p[..., 1] += 0.48 * side * step(t, 4, 11)
    p[..., 0] += 0.52 * side * step(t, 3.5, 8)
    n = unit(np.cross(np.gradient(p, axis=0), np.roll(p, -1, 1) - np.roll(p, 1, 1)))
    p += sock_relief(t, a)[..., None] * n
    z = p[..., 2]
    z[:] = 0.039 + 0.5 * (z + np.sqrt(z * z + 0.14))
    if extended is not None:
        if extended:
            p = p[..., [1, 0, 2]] * [1, -1, 1]
        p += ORIGIN
    surface('Ribbed sock', p, 'Sock', 'Kit', sub=0, side=side)
