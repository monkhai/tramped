"""Shoulder, upper arm and forearm, measured from the hip in the held poses."""

from itertools import pairwise

import numpy as np
from arms import label_pads, nail
from forms import (
    ORIGIN,
    TAU,
    arc,
    bell,
    cos,
    fuse,
    mirror,
    section,
    sin,
    spline,
    step,
    surface,
    unit,
    world,
)
from palm import RAYS, fingers, hand_frame
from relief import cross_arm, raised_arm, straight_arm, wrap_arm
from relief import pike_arm as folded_planes
from sculpt import Clay, knuckles, relax

# One positive-lateral working frame for each side. Only the wrapped
# position brings a hand across the midline. The centre of the sleeve,
# elbow and wrist set the axes along which the muscle sections are drawn.
LANDMARKS = {
    'straight': [(-4, -203, 76), (-10.21, -85, 79.77), (7, 24, 78.64)],
    'takeoff': [(4, -222, 67), (5, -341, 61), (5, -443, 54)],
    'pike': [(163, -79, 79), (117.8, 36.5, 76.3), (232.2, 40.8, 46.95)],
    'wrap': [(4, -193, 76), (51.9, -99.1, 71.39), (75.3, -212.1, 56.9)],
    'cross': [(23, -187, 74), (65.8, -104, 34), (76.8, -212.7, -20.65)],
}

# Start at the inside of the arm and travel across the front, over
# the deltoid and back round to the axillary fold. Each ring turns
# further away from the plane of the garment into the plane of the arm.
# fmt: off
FOLDED = [
    [(126,-42,65),(161,-47,67),(190,-81,70),(175,-111,72),(143,-123,73),
     (112,-118,73),(94,-83,71),(103,-53,68)],
    [(131,-50,64),(162,-51,74),(183,-80,85),(173,-104,87),(150,-116,93),
     (118,-106,86),(108,-82,80),(112,-56,73)],
    [(138,-44,62),(163,-47,72),(180,-64,85),(168,-79,96),(153,-86,101),
     (130,-82,97),(121,-69,82),(121,-51,71)],
]
# fmt: on


# The two straight elbows are continuous cross-sections from the edge
# of the singlet to the carpus. Their flexors pass the point of the
# elbow and blend straight into the long extensor plane of the wrist.
# fmt: off
AT_SIDE = [
    [(1,-154,64),(27,-165,65),(37,-189,61),(25,-219,60),(-2,-234,61),
        (-25,-221,62),(-36,-192,64),(-26,-166,65)],
    [(1,-160,65),(24,-166,71),(35,-188,74),(24,-218,76),(-4,-229,75),
        (-27,-218,78),(-37,-189,75),(-25,-166,70)],
    [(0,-154,63.2),(22,-160,71),(30,-181,80),(20,-201,91.6),(-4,-208,96.9),
        (-24,-203,92.1),(-35.1,-183,83.2),(-24,-158,70)],
    [(-1,-151,63.3),(19,-152,69),(24,-166,79),(16,-176,93.4),(-6,-181,101.3),
        (-24,-176,94.6),(-33.3,-165,83.5),(-21,-153,68)],
]
OVERHEAD = [
    [(2,-167.4,64.3),(25,-171,61),(38,-199,56),(24,-231,53.1),(1,-244,48.12),
        (-21,-232,54.2),(-35,-203,55),(-26,-172,62)],
    [(2,-180,67),(22,-182.5,70),(34,-207,66),(24,-231,59),(2,-247,48.18),
        (-20.4,-234.7,56.9),(-31,-208,64),(-21,-180.5,70)],
    [(2,-195,71),(19,-202,71),(29,-214,66),(21,-234,55),(2,-250,48.36),
        (-20,-237,54),(-26,-216,67),(-19,-199,73)],
    [(3,-217,76),(20,-222,75),(27,-229,65),(23,-243,51),(4,-251,48),
        (-17,-244,51),(-24,-228,67),(-16,-222,76)],
    [(4,-242,82),(20,-242,77),(26,-248,66),(20,-253,51),(4,-261,45),
        (-15,-253,50),(-22,-250,68),(-14,-244,77)],
]

# Height above the hip, front and back extents, medial and lateral borders.
# The borders include the carrying angle. Stagger the high points of
# the triceps and biceps, then run the ulna almost straight to the wrist.
SIDE_SECTIONS = [
    (157,21.3,-32.1,62.7,98.1),(143,19.8,-32.0,62.5,95.6),(129,18.9,-32.5,62.1,96.4),
    (117,16.9,-30.6,62.1,95.5),(105,11.3,-28.1,62.5,93.8),
    (95,7.4,-26.6,62.6,92.3),(86,6.8,-27.6,62.2,93.1),
    (78,8.8,-26.5,62,94.6),(69,11.8,-26.5,62.1,97.1),
    (59,14.1,-25.3,62.7,98.9),(47,15.0,-22.4,63.6,98.6),
    (34,15.5,-19,64.7,97.9),(20,16.3,-15.4,65.7,96.4),
    (6,17.3,-11.6,66.5,94),(-7,18.1,-8,67.1,91.4),(-16,18.9,-6.3,67.8,89.5),
    (-22,19.4,-5.76,67.88,88.9),(-26,19.27,-5.41,67.3,88.52),
    (-33,17,-2,68.1,86.6),(-39,11,3,72.1,78.5),
]
UP_SECTIONS = [
    (274,24.8,-20.6,41.6,83.4),(284,24.6,-19,40.8,82.3),
    (295,24.1,-17.2,41,80.8),(307,22.6,-15.2,42.5,79.1),
    (319,20,-13.5,44.1,77.7),(330,18.9,-13.2,45,76.9),
    (339,19.2,-14.2,45.2,76.8),(347,20,-14.9,44.2,77.1),
    (357,21.1,-14.7,42.6,77.2),(369,21.8,-13.7,41.4,76.3),
    (381,21.2,-12,41.1,74.3),(393,19.7,-10,41.2,71.5),
    (406,17.7,-8.1,41.5,68.6),(419,16.1,-6.6,41.6,67),
    (432,15.3,-5.4,41.8,66.5),(440,14.6,-4.9,41.3,66.7),
    (445,14.4,-4.5,41.9,66.1),(450,12.6,-2,44.2,63.2),
    (454,9.8,1,48,59.4),
]
# fmt: on


# As the fists come up, the cross arm rolls over the curved chest wall.
# Each station rotates around the ribs. Its widest diameter follows the
# biceps, while the narrow direction points away from the chest.
# fmt: off
WRAP = [
    [(1,-155,62),(28,-161,65),(37,-188,65),(25,-215,64),(1,-228,64),
        (-22,-216,65),(-33,-189,65),(-23,-163,64)],
    [(3,-159,62),(26,-163,71),(37,-187,73),(29,-208,77),(3,-223,78),
        (-19,-208,79),(-29,-186,73),(-20,-164,71)],
    [(8,-153,61.5),(29,-158,65),(42,-176,77),(34,-196,93),(8,-202,99),
        (-15,-195,94),(-24,-177,81),(-15,-157,69)],
    [(12,-149,61),(33,-148,64),(42,-158,78),(35,-168,92),(10,-174,98),
        (-11,-169,94),(-16,-159,79),(-8,-150,67)],
]
CROSS = [
    [(17,-151,57.9),(42,-157,59),(53,-183,54),(42,-209,54),(16,-227,55),
        (-7,-209,57),(-18,-184,55),(-7,-156,57)],
    [(19,-155,62.2),(43,-162,64),(55,-182,64),(44,-211,71),(17,-223,72),
        (-6,-201,69),(-14,-177,65),(-5,-157,61)],
    [(24,-152,63.2),(50,-156,63.4),(60,-175,70),(49,-201,87),(23,-209,96),
        (-2,-196,90.3),(-5,-173,76),(5,-154,67)],
    [(28,-148,62),(51,-149,58),(67,-152,60),(59,-171,80),(34,-177,93),
        (12,-168,87.1),(4,-155,78),(11,-148,68)],
]

# Height, forward, lateral, depth, width, medial rotation.
WRAP_ARM = [
    (144,16,79.7,25.6,18.6,0),(135,20,78.9,25,18.5,2),
    (124,25,78.1,23.9,18.1,3),(115,29.1,77.2,22,17.4,4),
    (106,33,76.9,20.1,16.7,5),(98,37,76.1,18.7,16,6),
    (91,39.7,75.6,17.4,15.2,7),(84,41,75.1,15.1,13.8,9),
    (78,42,74.4,11.4,10.9,10),(74,43,73.8,7.3,7.1,10),(72.3,44,73.2,3.1,3,10),
]
CROSS_ARM = [
    (143,47.3,67.7,31,21.2,25),(134,53.1,60.6,32,21,31),
    (124,59,53.2,31,20.3,37),(116,63.5,46.8,28.2,19.3,42),
    (108,67,40.2,24.9,18.1,49),(101,70,35.7,21.8,16.9,55),
    (95,72.1,30.2,18.9,15.8,58),(89,73.3,28.2,15.1,14.3,61),
    (83.4,73.1,27.8,11.2,10.8,63),(80.2,73.1,27.8,7.2,7,64),(78.6,73.1,27.9,3.3,3.4,64)
]
# fmt: on


def track(pose, side):
    key = ('wrap' if side > 0 else 'cross') if pose == 'twist' else pose
    return key, np.asarray(LANDMARKS[key], float)


def at_angle(ctrl, a):
    samples = spline(ctrl, 24, True)
    u = a * len(samples) / TAU
    j = np.floor(u).astype(int)
    return samples[j % len(samples)] + (u - j)[:, None] * (
        samples[(j + 1) % len(samples)] - samples[j % len(samples)]
    )


def shoulder(rim, key):
    # Parameterise the actual, subdivided edge. The two sides of the
    # singlet have opposite winding and arbitrary first vertices.
    x, y, z = rim.T
    if key == 'pike':
        center = (140, -83)
        ctrl = FOLDED
        aspect = 1.08
    else:
        center = {'straight': (1, -191), 'wrap': (3, -188), 'cross': (17, -182), 'takeoff': (1, -199)}[key]
        ctrl = {'takeoff': OVERHEAD, 'straight': AT_SIDE, 'wrap': WRAP, 'cross': CROSS}[key]
        aspect = 0.79
    a = np.arctan2(x - center[0], (y - center[1]) * aspect)
    inward = unit(np.stack((center[0] - x, center[1] - y, np.zeros_like(z)), 1))
    lip = rim + inward * 0.98 - [0, 0, 0.38]
    rows = [lip + inward * 3.16 - [0, 0, 5.6], lip, lip + inward * 0.47 + [0, 0, 1.91]]
    for cage in ctrl:
        layer = at_angle(cage, a)
        if key == 'takeoff':
            # Follow the raised strap at the medial side, then let
            # the latissimus broaden into the back of the upper arm.
            h = -layer[:, 1]
            inner = step(layer[:, 2], 78, 60)
            layer[:, 1] -= 14.48 * step(h, 181, 232) * inner * step(h, 299, 242)
            layer[:, 2] -= (2.19 * step(h, 181, 235) + 1.7 * bell(h - 253, 10)) * inner
        rows.append(layer)
    return rows, a


def basis(direction):
    forward = unit(np.array([direction[1], -direction[0], 0.0])) * np.sign(direction[1])
    return forward, unit(np.cross(forward, direction))


def long_arm(rim, key):
    rows, a = shoulder(rim, key)
    up = key == 'takeoff'
    vertical = -1 if up else 1
    outward = -vertical * cos(a)
    forward = sin(a)
    for h, front, back, inside, outside in UP_SECTIONS if up else SIDE_SECTIONS:
        x = (front + back) / 2 + (front - back) / 2 * forward
        z = (inside + outside) / 2 + (outside - inside) / 2 * outward
        v = h + np.zeros_like(z)
        if not up:
            v += step(h, 125, 142) * (3.78 * outward - 1.95 * forward)
        # The anterior notch is higher than the olecranon. Run the
        # outside edge of the elbow diagonally into the brachioradialis.
        elbow = 341 - h if up else h - 85
        v += vertical * bell(elbow, 22) * (3.5 * forward - 1.6 * outward)
        rows.append(np.stack([x, -v, z], 1))
    p = spline(rows, 5)
    for _ in range(6):
        p[12:-3] += 0.3 * (p[13:-2] + p[11:-4] - 2 * p[12:-3])
    return p


def folding_arm(rim, key):
    crossing = key == 'cross'
    rows, a = shoulder(rim, key)
    for h, x, z, depth, width, turn in CROSS_ARM if crossing else WRAP_ARM:
        theta = np.radians(turn)
        along = -cos(a)
        forward = sin(a)
        front = depth * forward
        outer = width * along
        v = h + (4.84 * along - 3.1 * forward) * step(h, 114, 146)
        rows.append(
            np.stack(
                [
                    x + cos(theta) * front + sin(theta) * outer,
                    -v,
                    z - sin(theta) * front + cos(theta) * outer,
                ],
                1,
            )
        )
    q = spline(rows, 5)
    # In a tight twist the inside of the upper arm rolls across the
    # ribs and rises into the forearm. Keep the origin under the
    # armhole and bring the point of each elbow closer to the body.
    x, y, z = q.transpose(2, 0, 1)
    h = -y
    close = step(h, 158, 92)
    if crossing:
        away = 1 - step(h, 136, 151) * step(x, 66, 45)
        inside = step(x, 34, 73) * step(h, 187, 153)
        flex = inside * bell(h - 149.7, 21.4) * away
        sleeve = bell(h - 132, 24) * step(x, 12, 32) * step(x, 73, 48) * step(h, 154, 140)
        x += 1.8 * close + 1.4 * flex + 6.63 * sleeve - 7.21 * step(h, 131, 93) * step(x, 38, 67)
        z += 4.5 * close - 16.4 * flex - 1.19 * bell(h - 158, 13.3) * step(z, 75, 91)
        y -= 12.8 * flex + 8.1 * close
    else:
        x += 10.6 * close
        z -= 3.67 * close
        y -= 8.78 * close + 2.6 * step(h, 97, 70) * step(x, 36, 65)
    # Flatten the back of the bend where it rests against the ulna.
    # The olecranon projects a little farther than the inside of the elbow.
    y -= step(h, 111, 78) * (2.1 + 1.89 * step(x, 43, 73))
    for _ in range(12):
        q[12:-3] += 0.34 * (q[13:-2] + q[11:-4] - 2 * q[12:-3])
    return q


def pike_arm(rim, points):
    start, elbow, _ = points
    axis = unit(elbow - start)
    front, lateral = basis(axis)
    rows, a = shoulder(rim, 'pike')
    length = np.linalg.norm(elbow - start)
    stations = [
        (56, 25.9, 22.1),
        (67, 26.2, 21.6),
        (79, 24.4, 20.5),
        (90, 21.3, 18.8),
        (101, 18.3, 17.1),
        (111, 16.9, 16.4),
        (119, 16, 15.9),
        (126, 14.4, 14.2),
        (132, 9.6, 9.1),
        (135, 3.1, 3.4),
    ]
    for distance, depth, width in stations:
        d = distance / 119
        center = elbow + axis * (d - 1) * length
        center += np.array([1.76, 0, 0.3]) * bell(distance - 66, 31)
        # The elbow becomes narrower in profile. Keep the point of
        # the ulna on the back of that turn, away from the flexors.
        c = center + front * (1.04 * bell(distance - 76, 27) - 2.94 * bell(distance - 119, 14))
        p = c + front * (depth * sin(a))[:, None] - lateral * (width * cos(a))[:, None]
        rows.append(p)
    q = spline(rows, 5)
    # Fair the turn of the shoulder where the diagonal cap meets the limb.
    for _ in range(11):
        q[12:-3] += 0.32 * (q[13:-2] + q[11:-4] - 2 * q[12:-3])
    return q


def radius_ulna(key, points):
    _, elbow, wrist = points
    axis = unit(wrist - elbow)
    proj = np.array([0.0, 0.0, 1.0]) if key != 'pike' else np.array([0.0, 0.35, 1.0])
    outward = unit(proj - axis * (axis @ proj))
    across = unit(np.cross(axis, outward))
    # The brachioradialis crests near the elbow, leaving a long lean
    # tendon alongside the wrist. Radii are in the forearm frame.
    ctrl = [
        (-13, 3, 3, 0),
        (-10, 10.2, 10.4, 0),
        (-5, 14.3, 14.6, 0),
        (2, 16.4, 16.2, 0.22),
        (12, 18.2, 17.7, 0.75),
        (24, 19.25, 18.5, 1.3),
        (36, 18.75, 17.9, 1.48),
        (49, 16.95, 16.1, 1.21),
        (62, 14.9, 13.94, 0.63),
        (75, 13.23, 12.03, 0.12),
        (87, 12.42, 10.91, -0.04),
        (95, 12.5, 10.41, 0.0),
        (101, 12.1, 10.0, 0.0),
        (106, 11.05, 9.01, 0),
        (110, 7.6, 6.91, 0),
    ]
    v, w, h, d = spline(ctrl, 5).T
    a = np.arange(64)[None, :] * TAU / 64
    center = elbow + (wrist - elbow) * v[:, None] / 101 + outward * d[:, None]
    if key == 'pike':
        center[:, 1] += 1.37 * bell(v - 44, 28) + 1.66 * bell(v - 78, 14)
        center[:, 2] += 3.41 * bell(v - 44, 28)
    elif key == 'cross':
        # The crossing forearm clears the chest.
        center[:, 0] += 7.24 * bell(v - 42, 30)
    else:
        # The opposite ulna traces a straighter line to the elbow.
        h -= 0.8 * bell(v - 30, 27)
        w -= 0.94 * bell(v - 27, 27)
        center[:, 0] += 4.5 * bell(v - 47, 31) + 1.74 * bell(v + 1, 19)
        center[:, 2] += 0.89 * bell(v - 26, 21)
    turn = hand_frame(key)[0]
    approach = wrist + turn * ((v - 101) * np.linalg.norm(wrist - elbow) / 101)[:, None]
    center += (approach - center) * step(v, 78, 106)[:, None]
    w -= step(v, 95, 107) * 1.14
    h -= step(v, 95, 107) * 1.28
    # Rotate the oval about the radius towards the open palm.
    roll = {'pike': -1.36, 'wrap': -1.21, 'cross': -1.51}[key]
    angle = step(v, 28, 103) * roll
    u = outward * cos(angle)[:, None] + across * sin(angle)[:, None]
    tangent = unit(np.gradient(center, axis=0))
    b = unit(np.cross(tangent, u))
    u = unit(np.cross(b, tangent))
    p = section(center, h[:, None] * u, w[:, None] * b, a)
    # The paired wrist prominences turn with the hand. All muscle
    # relief is applied once on the joined surface, in the elbow frame.
    styloid = 0.82 * bell(v[:, None] - 90, 7) * bell(arc(a + 0.72), 0.48)
    styloid += 0.92 * bell(v[:, None] - 91, 6.5) * bell(arc(a - 0.95), 0.52)
    p += unit(p - center[:, None]) * styloid[..., None]
    if key == 'cross':
        # The soft inside of the forearm flattens against the chest as
        # the olecranon draws back. Preserve the outer radius and wrist.
        x, y, _ = p.transpose(2, 0, 1)
        x += 3.77 * step(x, 78, 54) * step(-y, 77, 110) * step(-y, 203, 161)
    return p


def reach(pose, side, opening, leg, block):
    key, points = track(pose, side)
    rim = mirror(opening, side)
    if key in ('straight', 'takeoff'):
        volumes = [long_arm(rim, key)]
    else:
        upper = pike_arm(rim, points) if key == 'pike' else folding_arm(rim, key)
        volumes = [upper, radius_ulna(key, points)]
        if key in ('cross', 'wrap'):
            # Both sides of the flexed joint move together. Wind the
            # elbow in front of the ribs, keeping the wrist and the
            # whole sleeve opening fixed.
            for volume in (*volumes, points):
                close = step(-volume[..., 1], 151, 101)
                volume[..., 2] -= (6.8 if key == 'cross' else 7.7) * close
                volume[..., 0] += (3.3 if key == 'cross' else 4.2) * close
    hand = fingers(key, points[-1], side, leg)
    volumes.extend(hand)
    parts = [surface('Limb', rings + ORIGIN, 'Skin', 'Arms', 0) for rings in volumes]
    arm = fuse('Arm and hand', parts, 0.87 if block else 0.443, 10)
    if not block:
        sculpt(arm, key, points, hand)
    if key == 'pike':
        label_pads(arm, [digit + ORIGIN for digit in hand[1:]])
    if not block:
        for j, digit in enumerate(hand[1:]):
            if key not in ('wrap', 'cross') or j == 4:
                nail(digit + ORIGIN, j == 4, side, extended=True)
    arm.scale.y = side
    return arm


def sculpt(arm, key, points, hand):
    start, elbow, wrist = points
    upper = unit(elbow - start)
    lower = unit(wrist - elbow)
    front, out = basis(upper)
    if out[2] < 0:
        out = -out
    c = Clay(arm, 1)
    p = c.p - ORIGIN
    bend = np.linalg.norm(p - elbow, axis=1)
    cuff = np.linalg.norm(p - wrist, axis=1)
    along = (p - start) @ upper
    extent = step(p[:, 2], 56, 70)
    cap = extent * step(along, -28, 0) * step(along, 93, 57)
    junction = bell(bend, 23.91)
    blend = 0.89 * bell(cuff, 19.8 if key == 'straight' else 16.4)
    relax(c.mesh, c.p, np.maximum.reduce([cap, junction, blend]), np.maximum(junction, cap), passes=(42, 96))
    c.mesh.vertices.foreach_set('co', world(c.p).astype(np.float32).ravel())
    c.mesh.update()
    c = Clay(arm, 1)
    p = c.p - ORIGIN
    lateral = (p - start) @ out
    f = (p - start) @ front
    s = (p - start) @ upper
    a = np.arctan2(f, lateral)

    # The lateral head rolls inwards above the olecranon. Its oblique
    # end exposes a flat patch of tendon between the two muscle bellies.
    def mark(u, w, v, r):
        return bell(s - u, w) * bell(arc(a - v), r)

    exposed = step(p[:, 2], 58, 73) * step(lateral, -8, 7)
    exposed *= step(np.hypot(lateral, f), 46, 28) * step(s, 107, 88)
    d = 1.53 * mark(64, 23, -0.79 + 0.009 * (s - 65), 0.52)
    d += 1.04 * mark(78, 19, -1.44, 0.49)
    d -= 0.61 * mark(87, 16, -1.04, 0.33)
    # In straight the lateral head and tendon are continuous from
    # shoulder to elbow and are cut together in straight_arm().
    if key != 'straight':
        d += 1.17 * mark(78, 20, 0.09 + 0.008 * (s - 78), 0.36)
    d += 1.29 * mark(70, 22, 1.25, 0.56)
    d -= (0.46 if key == 'straight' else 0.81) * mark(73, 23, 0.59 - 0.009 * (s - 72), 0.21)
    if key != 'pike':
        d += 0.34 * mark(65, 23, 0.83 - 0.011 * (s - 64) + 0.045 * sin(s * 0.19), 0.064)
    c.d += d * exposed
    c.flush += 0.15 * mark(73, 23, 0.59, 0.37) * exposed

    axis = unit(np.cross(upper, lower))
    if abs(upper @ lower) > 0.94:
        axis = out
    if axis[2] < 0:
        axis = -axis
    outside = unit(np.cross(lower, axis))
    t = (p - elbow) @ lower
    side = (p - elbow) @ axis
    sagittal = (p - elbow) @ outside
    angle = np.arctan2(sagittal, side)
    radial = np.hypot(side, sagittal)
    # One spiral follows the radius. The flexors peak slightly below
    # the elbow and lose volume early, leaving a long tendon to the wrist.
    mask = step(radial, 32, 21) * step(t, -12, 9) * step(t, 99, 78) * step(side, -12, 3)
    curve = 0.011 * (t - 32)

    def stroke(center, length, line, width):
        return bell(t - center, length) * bell(arc(angle - line), width)

    d = 1.51 * stroke(24, 29, 0.84 - curve, 0.42)
    d += 1.16 * stroke(34, 28, -0.56 - 0.52 * curve, 0.36)
    d += 0.71 * stroke(40, 24, -0.04 - 0.62 * curve, 0.24)
    d -= 0.74 * stroke(38, 31, 0.36 - curve, 0.2)
    # Extensor tendons converge, but terminate at different levels.
    d += 0.76 * stroke(74, 25, -0.83 + 0.54 * curve, 0.19)
    d += 0.56 * stroke(69, 23, -0.18 - 0.27 * curve, 0.15)
    if key != 'pike':
        d += 0.39 * stroke(61, 27, 0.66 - 0.81 * curve + 0.08 * sin(t * 0.1), 0.082)
        d += 0.29 * stroke(49, 17, 0.09 + 1.08 * curve, 0.072)
    c.d += mask * d
    c.flush += mask * 0.13 * stroke(38, 31, 0.36 - curve, 0.2)

    # Let the epicondyle emerge from the shallow plane of the tendon.
    where = (p - elbow) @ upper
    ridge = (p - elbow) @ front
    fade = step(bend, 35, 24)
    epicondyle = bell(where + 5, 7.6) * bell(ridge + 6, 6.7) * step(side, 0, 14) * fade
    tip = bell(where - 1, 7.4) * bell(side, 9.8) * step(ridge, -5, -16) * fade
    c.d += 1.35 * epicondyle + 1.42 * tip
    c.flush += 0.21 * epicondyle + 0.38 * bell(where - 1, 12) * step(ridge, 2, -14) * fade
    if key in ('straight', 'takeoff'):
        crease = bell(where + 8 - 0.29 * side + 0.011 * side**2, 1.87)
        crease *= step(ridge, 8, 16) * bell(side, 10.1) * fade
        c.d -= 0.21 * crease
        c.flush += 0.22 * crease
    frame = hand_frame(key)
    x, y, z = frame @ (p - wrist).T
    dorsal = step(c.normals @ frame[2], 0.1, 0.8) * step(z, 1, 6) * step(x, -23, 2) * step(x, 39, 32)
    if key == 'takeoff':
        soft = step(c.normals @ frame[2], -0.05, -0.71) * step(z, 1, -5) * step(cuff, 57, 39)
        crease = bell(x - 0.008 * y**2 - 0.74, 0.61) * 0.68 + bell(x - 0.14 * y + 1.58, 0.61) * 0.43
        crease += bell(x - 20.3 - 0.19 * y + 0.012 * y**2, 0.55) * step(y, -14, -3)
        crease += bell(x - 26.7 - 0.23 * y + 0.012 * y**2, 0.69) * step(y, 13, -2)
        crease += bell(y - 0.033 * (x - 9) ** 2 - 0.38, 0.64) * bell(x - 15, 11)
        c.d -= 0.17 * crease * soft
        c.flush += 0.25 * crease * soft
    if key not in ('wrap', 'cross'):
        for r in [12, 3.5, -4.8, -12.3]:
            path = y - r * (0.28 + 0.72 * step(x, -8, 34))
            c.d += 0.38 * bell(x - 17, 14) * bell(path, 1.17) * dorsal
            c.flush += 0.29 * bell(x - 33, 6.8) * bell(path, 3.91) * dorsal
        c.d += 0.29 * bell(x - 4, 29) * bell(y + 4.8 - 1.4 * sin(x * 0.18) + 0.21 * x, 0.76) * dorsal
        knuckles(c, [digit + ORIGIN for digit in hand[1:]], np.flatnonzero((x > 21) & (cuff < 95)))
    else:
        c.flush += 0.38 * bell(x - 35.6, 7.9) * step(cuff, 61, 40)
        knuckles(c, [digit + ORIGIN for digit in hand[1:]], np.flatnonzero((x > 16) & (cuff < 55)), closed=True)
        # Follow each folded ray. The high point shifts across the fist
        # from the long middle metacarpal to the shorter little finger.
        for j, (root, row, _, breadth, _) in enumerate(RAYS):
            path = y - row * (0.42 + 0.55 * step(x, -14, root))
            tendon = (0.52, 0.64, 0.44, 0.32)[j] * bell(x - 18, 13) * bell(path, 1.32)
            joint = bell(x - root + 2.08, 5.04) * bell(path, breadth * 0.74)
            c.d += (tendon + (0.87, 1.06, 0.82, 0.51)[j] * joint) * dorsal
            crease = bell(x - root + 1.08 - 0.21 * path + 0.034 * path**2, 0.64) * bell(path, 3.36)
            c.flush += (0.31 * joint + 0.42 * crease) * dorsal
            c.d -= 0.18 * crease * dorsal
    if key in ('pike', 'wrap', 'cross'):
        # Preserve the crease at the inside of the folded elbow while
        # building relief on the exposed planes of both muscle groups.
        fold = step(where, -6, -16) * step(t, 9, 19) * step(abs(side), 23, 17) * step(bend, 69, 48)
        fold *= step(c.normals @ axis, 0.91, 0.46)
        c.d *= 1 - fold
        {'cross': cross_arm, 'wrap': wrap_arm, 'pike': folded_planes}[key](c, p)
    else:
        (straight_arm if key == 'straight' else raised_arm)(c, p)
    displacement = c.normals * c.d[:, None]
    if key in ('wrap', 'cross', 'pike'):
        # Where the volar planes touch, pushing each along its own
        # normal can invert the fold. Diffuse the brush vectors over
        # the elbow so both sides of the crease move together.
        if key == 'pike':
            # The biceps presses into the forearm near the outside of
            # the bend as well as on its inner wall.
            blend = step(bend, 47, 24) * step(p[:, 2], 98, 79)
        else:
            blend = step(bend, 72, 42)
        relax(
            c.mesh,
            displacement,
            blend,
            blend * step(bend, 61, 41),
            passes=(38, 55) if key == 'pike' else (15, 23),
        )
    q = c.p + displacement
    if key in ('cross', 'wrap'):
        # Lift the knuckles along one dorsal direction. A normal offset
        # would fold the skin back on itself between closed fingers.
        mound = 0.82 * bell(x - 28.5, 14.1) * bell(y, 14.7)
        for a, b in pairwise(RAYS):
            valley = y - (a[1] + b[1]) * 0.48 * (0.46 + 0.54 * step(x, 3, 31))
            mound -= 0.77 * bell(valley, 1.91) * bell(x - (a[0] + b[0]) * 0.48, 7.39)
        mound *= step(z, -3, 5) * step(cuff, 53, 39)
        q += mound[:, None] * frame[2]
    c.mesh.vertices.foreach_set('co', world(q).astype(np.float32).ravel())
    tone = c.mesh.attributes.new('Blood flow', 'FLOAT', 'POINT')
    tone.data.foreach_set('value', np.clip(c.flush, 0, 1).astype(np.float32))
    c.mesh.update()
