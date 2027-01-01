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
        ((21, 299), (-12, 345), 1.93, 1.58 + 0.29 * side, -4.3, 0.36),
        ((28, 300), (11, 329 + 4 * side), 1.46, 1.11, -1.82, 0.49),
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
    # Tension at the hip runs out rapidly on the broad face of the thigh.
    gathers = [
        ((182, 299), (119, 371), 1.89, 2.27, -7.3, 0.52),
        ((179, 300), (140, 392), 1.69, 2.9, -9.22, 0.57),
        ((183, 302), (156, 390), 2.24, 3.82, -8.5, 0.46),
        ((181, 301), (175, 390), 1.87, 2.57, -9, 0.56),
        ((187, 304), (195, 375), 2.32, 3.55, -5, 0.39),
        ((185, 304), (218, 380), 2.42, 3.47, -3.92, 0.41),
        ((182, 302), (236, 365), 2.24, 1.85, -3, 0.43),
        ((158, 312), (122, 370), 2.37, 2.46, -5, 0.37),
        ((144, 316), (119, 349), 1.37, 1.86, -2, 0.46),
        ((131, 320), (183, 346), 1.38, 0.79, -6.1, 0.30),
    ]
    d = sum(fold(x, y, *row) for row in gathers) * outer * step(t, 6.3, 4.5) * step(t, 0.1, 0.87)
    d += fold(x, y, (187, 299), (216, 376), 1.59, 1.2, -3.61, 0.56) * outer * step(t, 6, 4) * step(t, 0.3, 1.4)
    # Short pleats radiate from the elastic. They fade across the seat
    # and bend towards the long tension lines on the outside of the leg.
    # The long diagonal creases turn towards the outseam before they
    # reach the back. Below the elastic the gathers are short and finer.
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
    d += 1.7 * rear * step(edge, -0.14, 2.3) * pleats
    d += 1.54 * rear * bell(z - 30, 21) * bell(y - 378, 19)
    # Seat seam tension flattens the high point at the sacrum, then
    # draws the cloth into a shallow valley below the turned pelvis.
    seat = step(y, 353, 396) * step(x, 210, 177)
    d -= seat * (0.81 * bell(z, 3.52) + 2.07 * bell(z, 13.61))
    d += seat * 1.48 * bell(z - 27, 18.5)
    d -= 0.28 * bell(z, 1.33) * bell(y - 379, 32) * step(x, 177, 130)
    # Shape a fan of compression folds leading into the crook. A
    # displacement along the lateral axis leaves the very close opposing
    # surfaces of the shin and thigh free to slide past one another.
    pleat = [
        ((255.1, 266.7), (247, 218), 1.77, 1.43, -1.23, 0.61),
        ((252.7, 264), (259.6, 207), 1.51, 1.77, -1.67, 0.59),
        ((254.1, 266.1), (269.2, 196), 1.53, 2.78, -2.87, 0.56),
        ((253.4, 264.9), (274.74, 198), 1.54, 3.36, -1.83, 0.61),
        ((254.7, 260.5), (286.8, 202.3), 1.39, 2.98, 1.4, 0.55),
        ((254.1, 259.6), (293.7, 207.6), 1.62, 2.66, 0.75, 0.48),
        ((255.9, 253.3), (292.8, 228.3), 1.28, 0.99, 1.83, 0.58),
        ((254.5, 265.5), (305.4, 225.8), 2.01, 1.98, 3.11, 0.44),
        ((260.2, 248.9), (277.1, 258.2), 1.1, 0.69, 1.46, 0.31),
        ((249.6, 218.9), (251.6, 250.3), 1.08, 0.82, -2.44, 0.46),
    ]
    # The outseam resists bending across the knee. Ease wrinkles into
    # the tape, then let them fan out below it as the cloth compresses.
    seam_dist = arc(a - side_seam(t)) * np.interp(t, [0, 5, 10, 15, 20], [57, 43, 32, 28, 20])
    fan = sum(fold(x, y, *row) for row in pleat)
    fan *= 0.86 - 0.60 * bell(seam_dist, 5.5)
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
        ((46, 363), (-5, 309), 3.12, 3.99, 5.56, 0.52),
        ((49, 371), (2, 318), 4.3, 4.52, 6.2, 0.46),
        ((56, 372), (8, 338), 2.55, 2.31, 5.57, 0.58),
        ((43, 369), (12, 349), 1.93, 2.71, 4.13, 0.52),
        ((41, 356), (15, 374), 2.32, 4.16, -2.61, 0.43),
        ((29, 377), (45, 361), 1.97, 2.92, 2.25, 0.50),
        ((39, 370), (15, 386), 2.24, 3.95, 1.26, 0.48),
        ((27, 386), (-17, 369), 3.14, 3.13, -3.95, 0.42),
        ((26, 380), (-16, 364), 3.17, 1.75, 1.97, 0.45),
        ((14, 381), (-32, 376), 1.74, 2.68, -1.62, 0.48),
        ((-30, 371), (-6, 386), 2.2, 3.1, 1.72, 0.44),
        ((-49, 377), (-21, 366), 2.2, 2.8, 4.4, 0.61),
        ((-19, 360), (-52, 344), 2.7, 2.99, -4.7, 0.55),
        ((-7, 370), (-40, 359), 2.18, 2.81, 1.16, 0.62),
        ((-10, 339), (-53, 358), 4.58, 3.13, 3.11, 0.65),
    ]
    grain = w + side * (0.87 + 1.87 * cos(0.07 * y))
    level = y + side * 1.91 * bell(w - 14, 19)
    d += 0.73 * sum(fold(grain, level, *row) for row in breaks) * step(t, 15, 16) * step(t, 19.28, 19.05)
    d += loaded_shin(t, a, y, side)
    # The side seam changes direction over the patella and runs down to
    # the outside of the ankle. A narrow channel each side catches light.
    d += (0.22 * bell(seam_dist, 1.22) - 0.32 * bell(abs(seam_dist) - 1.41, 0.88)) * step(t, 0.12, 0.62)
    d += (0.11 * bell(seam_dist - 2.39, 0.9) - 0.14 * bell(seam_dist - 3.52, 0.93)) * step(t, 0.2, 1.6)
    d += 0.41 * bell(arc(a - 0.12), 0.085) * step(t, 9, 11) * step(t, 19.3, 18.5)
    d -= 0.66 * bell(t - 18.04 + 0.23 * sin(a), 0.143) * bell(arc(a - 1.86), 0.57)
    d += fold(w, y, (12, 362), (53, 374), 2.36, 2.45, 2.15, 0.69) * step(t, 17, 18)
    # A tilted hem turns over the heel.
    p[..., 1] += 2.59 * cos(a) * step(t, 17.8, 19.81)
    d *= 1.0 - step(a, 1.78, 2.14) * step(t, 4.8, 7) * step(t, 14.5, 12)
    n = unit(np.cross(np.gradient(p, t[:, 0], axis=0), np.roll(p, -1, 1) - np.roll(p, 1, 1)))
    p += d[..., None] * n
    return p


def side_seam(t):
    return (
        1.63
        - 0.31 * step(t, 3.4, 0.2)
        - 0.46 * step(t, 4.8, 2.9)
        - 0.65 * bell(t - 1.12, 2.2)
        - 0.39 * bell(t - 3.04, 0.86)
        - 0.29 * bell(t - 10.38, 2.83)
        + 0.07 * bell(t - 12.7, 1.65)
        - 0.47 * step(t, 11.6, 16.5)
        + 0.06 * sin(t * 0.87)
    )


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
    visible = gauge > 0.02
    guide = world(mirror(path[visible, :3], side))
    fitted = np.array([cloth.find_nearest(Vector(point))[0] for point in guide])
    line = drawing(fitted)
    piping('Outseam', [np.column_stack((line, gauge[visible]))], 'Welt', 'Kit', bevel=1)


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
    if not block:
        surface_tree = BVHTree.FromObject(pants, bpy.context.evaluated_depsgraph_get())
    band(legs[1], samples)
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


def band(p, k):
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
    # A single, fine welt runs down the back and under the folded seat.
    line = p[0, 4 * k : 9 * k + 1].copy()
    distance = np.arange(len(line)) / k
    line[:, 0] -= 0.062 * step(distance, 3, 1.5)
    line[:, 1] += 0.16 * step(distance, 1, 3)
    gauge = 0.265 * step(distance, 0.0, 0.12) * step(distance, 5, 4)
    piping('Centre seam', [np.column_stack((line, gauge))], 'Welt', 'Kit', bevel=1)


def sock(side, block, *, extended=None):
    # Heel, instep, ball and a tapered toe box stretched over the pointed foot.
    p, t, a = loft(
        [
            (261, 378, 18, 16, 2, 16),
            (258, 387, 18, 21, 5, 17),
            (253, 395, 18, 29, 6, 19),
            (250, 404, 18, 30, 5, 19),
            (252, 412, 18, 27, 3, 18),
            (256, 421, 17.5, 21.95, 1, 17.8),
            (259, 431, 16.75, 19.6, 0, 17.15),
            (259.6, 444, 15.63, 17.62, 0, 16.4),
            (258, 453, 15.5, 15.94, 0, 16.25),
            (256.2, 463, 14.32, 13.67, 0, 14.32),
            (255, 470, 12.56, 11.47, 0, 12.52),
            (253.6, 475, 10.44, 9.58, 0, 10.23),
            (252.38, 480, 8.91, 6.46, 0, 7.4),
            (252, 482.8, 7.12, 1.79, 0, 2.82),
        ],
        6 if block else 10,
        80 if block else 224,
    )
    # Keep active extension through the instep and the ends of the toes.
    p[..., 0] += step(t, 1.45, 5.92) * (3.71 + side * 0.79)
    p[..., 1] += side * step(t, 3.7, 10.6) * 0.73
    n = unit(np.cross(np.gradient(p, axis=0), np.roll(p, -1, 1) - np.roll(p, 1, 1)))
    # Long ribs break around the reinforced heel. At the tips the knit
    # bridges the gaps between the toes and retains only shallow valleys.
    leg = step(t, 1, 1.8) * step(t, 10, 7.3)
    d = 0.076 * cos(a * 46 + 0.62 * sin(t * 0.85)) * leg
    d += 0.65 * bell(t - 7.91, 0.92) * bell(arc(a - 1.4), 0.64)
    d -= 0.74 * bell(t - 5.3, 0.86) * bell(arc(a - 2.08), 0.51)
    d += 1.05 * bell(t - 3.5, 0.88) * bell(arc(a - 3.0), 0.91)
    diagonal = t - 4.67 - 1.55 * cos(a)
    d += (0.39 * bell(diagonal, 0.096) - 0.315 * bell(diagonal + 0.16, 0.11)) * bell(arc(a - 1.98), 1.07)
    d += 0.22 * bell(t - 7.41 + 0.47 * cos(a), 0.12) * bell(arc(a - 2.04), 1.1)
    d += 0.23 * bell(t - 7.84 + 0.45 * cos(a), 0.18) * bell(arc(a - 2.45), 0.8)
    d -= 0.28 * bell(t - 7.59 + 0.4 * cos(a), 0.15) * bell(arc(a - 2.28), 1.4)
    # Toe pads pull the knit into a sequence of shallow scallops.
    line = t - 11.45 - 0.34 * cos(a) + 0.19 * sin(a)
    d += 0.17 * bell(line, 0.115) - 0.22 * bell(line + 0.12, 0.11)
    for j in range(4):
        toe = -0.46 + 0.46 * j + 0.113 * (t - 8.7)
        d -= (0.81 - 0.063 * j) * bell(arc(a - toe), 0.183) * bell(t - 11.8 + 0.59 * j, 1.72)
        d += 0.43 * bell(arc(a - toe - 0.18), 0.252) * bell(t - 11.3 + 0.56 * j, 1.61)
    for j in range(4):
        line = t - 8.82 - 0.97 * j - side * 0.13 * sin(a) - 0.62 * cos(a - 2.34) - 0.41 * sin(1.65 * a - 0.3)
        # Over a pointed foot the knit pulls taut across the outer toes.
        slack = 0.36 + 0.08 * j if extended is False else 1
        d -= slack * 1.09 * bell(line, 0.194) * bell(arc(a - 2.02), 0.835)
        d += slack * 0.71 * bell(line - 0.341, 0.273) * bell(arc(a - 2.08), 0.764)
    d -= 0.13 * bell(t - 5.4 - 0.67 * cos(a), 0.14) * bell(arc(a + 0.08), 0.87)
    d -= 0.16 * bell(t - 4.95 - 0.66 * cos(a), 0.16) * bell(arc(a - 0.14), 0.86)
    p += d[..., None] * n
    z = p[..., 2]
    z -= 0.65 * step(t, 2.0, 5.65) + 0.38 * step(t, 9, 12)
    z[:] = 0.039 + 0.5 * (z + np.sqrt(z * z + 0.14))
    if extended is not None:
        # The same ribbing and toe box turn with the extended leg.
        p = (p - [253, 395, 0]) * [0.86, 0.91, 0.973] + [0, 350, 0]
        # Turn the opening down into the trouser cuff. The heel comes
        # out below that band as the foot rolls over the ball.
        heel = step(t, 2.07, 4.86)
        p[..., 0] += 6.9 * step(t, 5, 13) - 2.32 * bell(t - 4.6, 1.26)
        shaft = 0.713 + 0.287 * step(t, 1.06, 2.02)
        p[..., 0] = heel * p[..., 0] + (1 - heel) * (shaft * 15.18 * cos(a) - 0.34)
        p[..., 1] += 3.75 * step(t, 3.46, 13)
        p[..., 1] = heel * p[..., 1] + (1 - heel) * (341 + 5.24 * t)
        p[..., 2] = heel * p[..., 2] + (1 - heel) * (16.08 + shaft * 15.47 * sin(a))
        # Let the ankle continue into the instep. Keep a single
        # projecting heel and stretch the sock across the metatarsals.
        station = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]
        factor = np.interp(
            t, station, [1, 1, 1, 0.94, 0.895, 0.905, 0.881, 0.861, 0.866, 0.847, 0.835, 0.777, 0.694, 0.52]
        )
        p[..., 2] *= factor
        p[..., 0] *= np.interp(
            t, station, [1, 1, 1, 1, 1.03, 1.03, 0.99, 1, 0.93, 0.92, 0.89, 0.81, 0.76, 0.65]
        )
        p[..., 0] += np.interp(
            t, station, [0, 0, 0, -1.4, -3.75, -3.56, -3.32, -3.25, -1.88, -1.11, -0.91, -0.15, 0.2, 0.59]
        )
        p[..., 1] += step(t, 6, 13) * 8.33
        if extended:
            p = p[..., [1, 0, 2]] * [1, -1, 1]
        else:
            # Rounded heel and a long medial arch. The toes are held
            # together, with a gradual turn from the ball to the big toe.
            p[..., 0] -= 2.23 * bell(t - 4.16, 1.61) * step(cos(a), 0.13, -0.83)
            p[..., 0] -= 1.86 * bell(t - 7.5, 1.54) * step(cos(a), -0.26, -1.0)
            p[..., 2] += 2.6 * bell(t - 7.35, 2.05) * step(sin(a), -0.06, 0.96)
            p[..., 2] += 0.57 * step(t, 9.88, 12.91)
            p[..., 0] -= 1.85 * bell(t - 7.3, 2.02) * step(cos(a), 0.1, 0.91)
            p[..., 0] += 3.98 * step(t, 8.76, 13.21) + 1.54 * bell(t - 10.5, 1.84) * step(cos(a), 0.1, 0.91)
            p[..., 1] -= 1.69 * bell(t - 10.96, 1.7) * step(sin(a), 0, 0.91)
        p += ORIGIN
    surface('Ribbed sock', p, 'Sock', 'Kit', sub=0, side=side)
