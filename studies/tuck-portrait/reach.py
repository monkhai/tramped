"""Shoulder, upper arm and forearm, measured from the hip in the held poses."""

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
    pi,
    section,
    sin,
    spline,
    step,
    surface,
    unit,
    world,
)
from palm import fingers, hand_frame
from relief import cross_arm, raised_arm, straight_arm, wrap_arm
from relief import pike_arm as folded_planes
from sculpt import Clay, knuckles, relax

# One positive-lateral working frame for each side. Only the wrapped
# position brings a hand across the midline. The centre of the sleeve,
# elbow and wrist set the axes along which the muscle sections are drawn.
LANDMARKS = {
    'straight': [(-4, -203, 76), (-10.21, -85, 79.77), (7, 24, 78.64)],
    'takeoff': [(4, -222, 67), (5, -341, 61), (5, -443, 54)],
    'pike': [(163, -79, 79), (113, 37.8, 76.3), (222, 43.3, 48.45)],
    'wrap': [(4, -193, 76), (51.9, -99.1, 71.39), (75.3, -212.1, 56.9)],
    'cross': [(23, -187, 74), (65.8, -104, 34), (76.8, -212.7, -20.65)],
}

# Start at the inside of the arm and travel across the front, over
# the deltoid and back round to the axillary fold. Each ring turns
# further away from the plane of the garment into the plane of the arm.
# fmt: off
FOLDED = [
    [(125,-42,65),(163,-47,67),(194,-81,70),(178,-111,72),(143,-123,73),
     (109,-118,73),(90,-83,71),(99,-53,68)],
    [(130,-50,64),(164,-51,74),(187,-80,85),(175,-104,88),(150,-116,94),
     (115,-106,87),(104,-82,80),(109,-56,73)],
    [(138,-44,62),(164,-47,72),(183,-64,85),(170,-79,98),(153,-86,104),
     (129,-82,99),(118,-69,82),(119,-51,71)],
]
# fmt: on


# The two straight elbows are continuous cross-sections from the edge
# of the singlet to the carpus. Their flexors pass the point of the
# elbow and blend straight into the long extensor plane of the wrist.
# fmt: off
AT_SIDE = [
    [(1,-154,64),(27,-165,65),(37,-189,61),(25,-219,60),(-2,-234,61),
        (-25,-221,62),(-36,-192,64),(-26,-166,65)],
    [(1,-160,65),(24,-166,71),(36,-188,74),(24,-218,76),(-4,-229,75),
        (-27,-218,78),(-39,-189,75),(-25,-166,70)],
    [(0,-154,63.2),(23,-160,71),(32,-181,80),(21,-201,91),(-4,-208,94),
        (-25,-205,93),(-39,-184,84),(-24,-158,70)],
    [(-1,-151,63.3),(20,-152,69),(26,-166,79),(17,-176,93),(-6,-182,97.1),
        (-25,-179,96),(-37,-166,83),(-21,-153,68)],
]
OVERHEAD = [
    [(2,-175.4,64.3),(25,-177,61),(38,-199,56),(24,-231,53.1),(1,-244,48.12),
        (-21,-232,54.2),(-35,-203,55),(-26,-178,62)],
    [(2,-184,67),(22,-186,70),(34,-207,66),(24,-231,59),(2,-247,48.18),
        (-20.4,-234.7,56.9),(-31,-208,64),(-21,-184,70)],
    [(2,-195,71),(19,-202,71),(29,-214,66),(21,-234,55),(2,-250,48.36),
        (-20,-237,54),(-26,-216,67),(-19,-199,73)],
    [(3,-217,75.7),(20,-222,75),(27,-229,65),(24,-243,51),(4,-251,48),
        (-18,-244,51),(-25,-228,67),(-16,-222,76)],
    [(4,-242,84),(21,-242,78),(27,-248,66),(21,-253,51),(4,-261,45),
        (-16,-253,50),(-22,-250,68),(-14,-244,78)],
]

# Height above the hip, front and back extents, medial and lateral borders.
SIDE_SECTIONS = [
    (140,22.6,-32.8,61.7,97.1),(128,22.6,-32.1,60.7,97.2),
    (117,21.8,-28.5,60.5,96.3),(104,18.0,-25,60.5,95.7),
    (97,15.96,-23.7,60.2,95.8),(91,15.57,-23.6,60.12,96.2),
    (85,15.39,-23.64,59.97,96.6),(79,16.26,-23.2,59.83,97.1),
    (71,17.7,-22.9,60.3,98.1),(59,19.1,-22.3,61.8,100.7),
    (47,19.8,-20.2,62.7,101.3),(34,19.1,-17.8,63.6,100.6),
    (20,18.8,-14.6,65.1,98.5),(6,18.3,-11.2,66.1,95.2),
    (-7,18.1,-7.9,67.1,92.1),(-16,18.9,-6.3,67.8,89.5),
    (-22,19.4,-5.76,67.88,88.9),(-26,19.27,-5.41,67.3,88.52),
    (-33,17,-2,68.1,86.6),(-39,11,3,72.1,78.5),
]
UP_SECTIONS = [
    (274,27,-22.5,43.6,85.2),(283,26,-21.3,42.6,83),
    (295,26.2,-19.4,42.7,80.4),(307,25.2,-16.2,43.1,79.5),
    (319,21.2,-13.9,43.7,79),(329,19.8,-12.7,44.6,78.6),
    (337,20.2,-14.6,45,77.8),(343,20.1,-16.4,45.1,77.6),
    (350,20.9,-15.7,43.1,78.2),(362,22.3,-15.1,41.5,78.1),
    (374,22.5,-14.1,40.6,76.3),(389,20.9,-11.4,40.6,73.5),
    (404,18.7,-8.9,41.2,69.5),(419,16.1,-7,41.5,67),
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
    [(24,-152,63.2),(50,-156,63.4),(62,-175,70),(51,-201,89),(23,-209,99),
        (0,-196,91),(-5,-173,76),(5,-154,67)],
    [(28,-148,62),(51,-149,58),(71,-152,60),(62,-171,81),(34,-177,95),
        (11,-168,92),(4,-155,78),(11,-148,68)],
]

# Height, forward, lateral, depth, width, medial rotation.
WRAP_ARM = [
    (144,16,79.7,27.4,18.6,0),(135,20,78.9,27.1,18.9,2),
    (124,25,78.1,26.4,19.1,3),(115,29.1,77.2,23.2,18.5,4),
    (106,33,76.9,21.1,17.6,5),(98,37,76.1,19.5,16.8,6),
    (91,39.7,75.6,18.7,16.5,7),(84,41,75.1,16.4,15.4,9),
    (78,42,74.4,13.1,12.4,10),(74,43,73.8,8.8,8.6,10),(72.3,44,73.2,3.1,3,10),
]
CROSS_ARM = [
    (143,47.3,67.7,35.1,22.2,25),(134,53.1,60.6,36.4,22.6,31),
    (124,59,53.2,34.6,21.88,37),(116,63.5,46.8,30.12,20.72,42),
    (108,67,40.2,26.74,19.1,49),(101,70,35.7,22.9,17.4,55),
    (95,72.1,30.2,20.4,17.61,58),(89,73.3,28.2,16.4,15.8,61),
    (83.4,73.1,27.8,12.8,12.9,63),(80.2,73.1,27.8,8.2,7.7,64),(78.6,73.1,27.9,3.3,3.4,64)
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
            # Slight carrying angle. The elbow stays behind the wrist.
            x -= 6.21 * bell(h - 84, 63.7) * step(h, 157, 128) * step(h, -20, 32)
            z += 1.77 * bell(h - 93, 58)
        # The anterior notch is higher than the olecranon. Run the
        # outside edge of the elbow diagonally into the brachioradialis.
        elbow = 341 - h if up else h - 85
        v += vertical * bell(elbow, 18) * (4.3 * forward - 1.91 * outward)
        rows.append(np.stack([x, -v, z], 1))
    p = spline(rows, 5)
    for _ in range(6):
        p[12:-3] += 0.3 * (p[13:-2] + p[11:-4] - 2 * p[12:-3])
    if up:
        h = -p[..., 1]
        p[..., 2] -= (
            (1.26 * bell(h - 278, 15) + 1.57 * bell(h - 293, 21)) * step(p[..., 2], 62, 43) * step(h, 257, 272)
        )
    else:
        # Take volume off the relaxed deltoid without pulling it out of the binding.
        h = -p[..., 1]
        taper = step(p[..., 2], 66, 91)
        p[..., 2] -= (2.35 * bell(h - 178, 28) + 0.9 * bell(h - 152, 12)) * taper
        p[..., 0] -= (p[..., 0] + 5) * 0.066 * bell(h - 186, 33) * step(p[..., 2], 65, 78)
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
        # The biceps contracts high on the inside of the bent limb.
        # The triceps is stretched around the long axis of the elbow.
        front += 1.83 * step(forward, 0.03, 0.91) * bell(h - 130, 19)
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
        y -= 15.3 * flex + 8.1 * close
    else:
        x += 10.6 * close
        z -= 3.67 * close
        y -= 8.78 * close + 2.6 * step(h, 97, 70) * step(x, 36, 65)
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
        (56, 25.6, 22.7),
        (67, 25.6, 22.1),
        (79, 23.1, 21.1),
        (90, 20.4, 18.8),
        (101, 17.5, 16.5),
        (111, 17.6, 16.8),
        (119, 16.8, 16.9),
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
        g = 1 + 0.149 * bell(distance - 71, 20) * step(sin(a), 0, 0.7)
        p = c + front * (g * depth * sin(a))[:, None] - lateral * (width * cos(a))[:, None]
        rows.append(p)
    q = spline(rows, 5)
    # Fair the turn of the shoulder where the diagonal cap meets the limb.
    for _ in range(11):
        q[12:-3] += 0.32 * (q[13:-2] + q[11:-4] - 2 * q[12:-3])
    v = np.arange(len(q))[:, None] / 5
    # The deltoid inserts between the forward face of the biceps and
    # the two masses that terminate in the triceps tendon.
    s = arc(a - pi)[None, :]

    def pad(level, extent, direction, radius):
        return bell(v - level, extent) * bell(arc(s - direction), radius)

    d = 1.88 * pad(5.48 + 0.38 * sin(s), 1.71, 0, 0.91) - 0.82 * pad(6.83 + 0.75 * sin(s), 1.28, 0, 0.49)
    d += 1.51 * pad(4.25, 1.37, -0.86, 0.57) + 1.83 * pad(4.34, 1.57, 0.93, 0.61)
    d -= 1.23 * pad(5.66, 1.19, -0.89 + 0.27 * (v - 5), 0.18)
    d += 1.66 * pad(7.25, 1.48, -1.31, 0.64) - 1.29 * pad(7.54, 1.64, -0.63, 0.18)
    d += 1.9 * pad(7.61, 1.37, 0.58, 0.5) + 1.27 * pad(8.52, 1.6, 1.51, 0.53)
    d -= 1.06 * pad(8.36, 1.26, 0.97 + 0.26 * (v - 8), 0.22)
    d += 1.52 * pad(10.41, 0.8, 0.36, 0.39) - 1.23 * pad(10.12, 0.72, 1.17, 0.4)
    d *= step(v, 2.91, 4.42) * step(q[..., 2], 50, 71)
    outward = front * sin(a)[:, None] - lateral * cos(a)[:, None]
    q += outward * d[..., None]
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
        (-10, 10.9, 11.6, 0),
        (-5, 15.8, 15.9, 0),
        (2, 17.7, 17.2, 0.15),
        (11, 19.3, 18.5, 0.76),
        (23, 20.57, 19.4, 1.46),
        (35, 19.34, 18.7, 1.48),
        (49, 16.8, 16.3, 1.32),
        (62, 14.3, 14.03, 0.57),
        (75, 12.85, 11.98, 0.0),
        (87, 12.2, 10.89, -0.15),
        (95, 12.5, 10.41, 0.0),
        (101, 12.1, 10.0, 0.0),
        (106, 11.05, 9.01, 0),
        (110, 7.6, 6.91, 0),
    ]
    v, w, h, d = spline(ctrl, 5).T
    a = np.arange(64)[None, :] * TAU / 64
    center = elbow + (wrist - elbow) * v[:, None] / 101 + outward * d[:, None]
    if key == 'pike':
        center[:, 1] += 1.87 * bell(v - 44, 28) + 1.66 * bell(v - 78, 14)
        center[:, 2] += 3.41 * bell(v - 44, 28)
    elif key == 'cross':
        # The crossing forearm clears the chest.
        h += 1.1 * bell(v - 42, 24)
        w += 0.78 * bell(v - 32, 19)
        center[:, 0] += 7.24 * bell(v - 42, 30)
        center[:, 2] += 0.24 * bell(v - 28, 19)
    else:
        # The opposite ulna traces a straighter line to the elbow.
        h -= 1.37 * bell(v - 30, 21)
        w += 0.89 * bell(v + 3, 10) - 1.51 * bell(v - 27, 23)
        center[:, 0] += 4.5 * bell(v - 47, 31) + 1.74 * bell(v + 1, 19)
        center[:, 2] += 0.89 * bell(v - 26, 21)
    turn = hand_frame(key)[0]
    approach = wrist + turn * ((v - 101) * np.linalg.norm(wrist - elbow) / 101)[:, None]
    center += (approach - center) * step(v, 78, 106)[:, None]
    w -= step(v, 95, 107) * 1.14
    h -= step(v, 95, 107) * 1.28
    # Rotate the oval about the radius towards the open palm.
    roll = {'straight': 0, 'pike': -1.36, 'takeoff': 1.56, 'wrap': -1.21, 'cross': -1.51}[key]
    angle = step(v, 28, 103) * roll
    u = outward * cos(angle)[:, None] + across * sin(angle)[:, None]
    b = across * cos(angle)[:, None] - outward * sin(angle)[:, None]
    tangent = unit(np.gradient(center, axis=0))
    b = unit(np.cross(tangent, u))
    u = unit(np.cross(b, tangent))
    p = section(center, h[:, None] * u, w[:, None] * b, a)
    t = v[:, None]

    def pad(level, extent, direction, radius):
        return bell(t - level, extent) * bell(arc(a - direction), radius)

    bulge = 2.1 * pad(26, 18, 0.91 - 0.019 * (t - 26), 0.58) - 1.13 * pad(37, 23, 0.37 - 0.016 * (t - 26), 0.21)
    bulge += 1.23 * pad(28, 21, -0.55, 0.68) - 0.94 * pad(30, 23, -1.01, 0.23)
    bulge += 1.12 * pad(62, 27, 0.28, 0.35) + 1.11 * pad(90, 5.21, -0.72, 0.39)
    bulge += 1.23 * pad(91, 5.42, 0.95, 0.43)
    bulge += 0.45 * pad(61, 23, -0.55 + 0.008 * (t - 65), 0.079)
    bulge += 0.32 * pad(84, 15, -0.3 - 0.012 * (t - 75), 0.09)
    p += unit(p - center[:, None]) * bulge[..., None]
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


def extended_planes(c, key, p):
    x, y, z = p.T
    h = -y
    outside = step(z, 62, 79)
    # A dome over the head of the humerus ends on a diagonal near
    # the middle of the arm. Its back edge overlaps the triceps.
    if key == 'straight':
        a = np.arctan2(x + 2.0, z - 77)
        boundary = h - 158.7 - 7.2 * np.sqrt(a * a + 0.124) - 1.92 * a
        mask = step(z, 68, 80) * step(h, 120, 158) * step(h, 232, 212)
        d = 0.84 * bell(h - 190, 18) * bell(a - 0.17, 1.15)
        d -= 1.01 * bell(boundary, 9.3) * bell(a - 0.09, 1.41)
        d += 0.79 * bell(boundary - 9.3, 12.8) * bell(a, 1.35)
        d -= 0.68 * bell(h - 166, 24) * bell(a - 1.12 - 0.011 * (h - 171), 0.22)
        d += 1.39 * bell(h - 145, 19) * bell(a + 0.85, 0.52)
        d += 1.53 * bell(h - 126, 18) * bell(a + 1.24, 0.54)
        c.d += d * mask
        c.flush += mask * (0.18 * bell(boundary, 6.2) + 0.13 * bell(a + 1, 0.39))
    else:
        # A hollow between the anterior axillary fold and the lat,
        # then the first ridge of the serratus under the raised arm.
        mask = outside * step(h, 163, 188) * step(h, 269, 245)
        notch = h - 229 + 0.21 * x + 0.028 * x * x
        d = -5.7 * bell(notch, 13.7) * bell(x - 2.3, 14.6)
        d += 1.91 * bell(x - 15.2 - 0.16 * (h - 225), 7.1) * bell(h - 224, 27)
        d += 1.72 * bell(x + 13.5 + 0.19 * (h - 214), 7.4) * bell(h - 218, 18.2)
        d -= 1.61 * bell(x - 3.1, 24) * bell(h - 198, 22)
        d += 1.57 * bell(x - 12 + 0.074 * (h - 196), 5.1) * bell(h - 201, 17)
        d += 1.75 * bell(x + 10 + 0.19 * (h - 210), 6.5) * bell(h - 207, 22)
        crease = bell(notch + 1.1, 1.73) * bell(x - 0.66, 8.6)
        crease += 0.68 * bell(notch + 5.14 - 0.16 * x, 1.67) * bell(x - 6.4, 8.6)
        c.d += mask * (d - 0.85 * crease)
        c.flush += mask * (0.31 * crease + 0.46 * bell(notch, 13.3) * bell(x, 13.6))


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

    # Treat the two heads of the triceps separately. Both taper into
    # the flatter, brighter patch of tendon above the elbow.
    def mark(u, w, v, r):
        return bell(s - u, w) * bell(arc(a - v), r)

    protected = step(p[:, 2], 57, 71) * step(lateral, -8, 7)
    protected *= step(np.hypot(lateral, f), 46, 28) * step(s, 107, 88)
    d = 1.41 * mark(66, 22, -0.68, 0.71) + 1.25 * mark(73, 24, 1.37, 0.69)
    d += 1.46 * mark(84, 13, -1.56, 0.51) - 0.94 * mark(93, 18, -1.14, 0.31)
    d += 1.16 * mark(72 + 14 * a, 17.4, 0.16, 0.47)
    d -= 1.34 * mark(72, 16, 0.61 - 0.013 * (s - 72), 0.186)
    d -= 1.04 * mark(82 + 17 * (a + 0.39), 3.13, -0.54, 0.48)
    d += 1.51 * mark(79 + 17 * (a + 0.39), 8.95, -0.44, 0.55)
    d -= 1.14 * mark(62 - 13.71 * a, 7.33, 0.38, 0.39)
    d -= 1.17 * mark(26, 20, 0.87 - 0.018 * (s - 22), 0.144)
    d += 1.08 * mark(22, 19, 0.36, 0.43) + 0.98 * mark(20, 24, -0.85, 0.46)
    d += 0.44 * mark(63, 25, 0.82 - 0.009 * (s - 64) + 0.056 * sin(s * 0.187), 0.032)
    shade = 0.21 * mark(55, 8, 0.39, 0.39) + 0.24 * mark(79, 16, -0.41, 0.58)
    extended = key in ('straight', 'takeoff')
    c.d += (0.57 if extended else 0.85) * d * protected
    c.flush += shade * protected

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
    # Thin extensor tendons travel over the outside of the wrist.
    mask = step(radial, 34, 21) * step(t, -2, 16) * step(t, 109, 87) * step(side, -12, 3)
    curve = 0.013 * (t - 32)

    def stroke(center, length, line, width):
        return bell(t - center, length) * bell(arc(angle - line), width)

    cut = stroke(29, 22, 0.51 - curve, 0.17)
    d = 1.21 * stroke(23, 18, 0.85 - curve, 0.38) - 1.21 * cut
    d += 0.81 * stroke(41, 23, 0.07 - curve, 0.36)
    d -= 0.91 * stroke(47, 26, -0.51 - 0.43 * curve, 0.12)
    d += 0.54 * stroke(48, 24, -0.66 - 0.43 * curve, 0.23)
    d += 0.39 * stroke(59, 32, -0.16 + 0.18 * sin(t * 0.061) + 0.61 * curve, 0.057)
    d += 0.37 * stroke(67, 26, 0.59 - 0.78 * curve + 0.09 * sin(t * 0.103 + 2), 0.069)
    d += 0.34 * stroke(82, 11, 0.13 - 1.1 * curve, 0.067)
    c.d += (0.77 if extended else 0.83) * mask * d
    c.flush += mask * 0.18 * cut
    # Lateral epicondyle, tip of the ulna and flexion line.
    where = (p - elbow) @ upper
    ridge = (p - elbow) @ front
    fade = step(bend, 34, 25)
    plane = step(side, -1, 14) * fade
    c.d += plane * (
        1.53 * bell(where + 5, 6.6) * bell(ridge + 7, 6) - 1.09 * bell(where - 1.83, 5.6) * bell(ridge + 3, 5.6)
    )
    c.d += 1.45 * bell(where - 1, 6.34) * bell(side, 11) * step(ridge, -5, -16) * fade
    c.flush += 0.55 * bell(where - 1, 12) * step(ridge, 2, -14) * fade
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
        c.d -= 0.34 * crease * soft
        c.flush += 0.51 * crease * soft
    if key not in ('wrap', 'cross'):
        for r in [12, 3.5, -4.8, -12.3]:
            path = y - r * (0.28 + 0.72 * step(x, -8, 34))
            c.d += 0.38 * bell(x - 17, 14) * bell(path, 1.17) * dorsal
            c.flush += 0.29 * bell(x - 33, 6.8) * bell(path, 3.91) * dorsal
        c.d += 0.29 * bell(x - 4, 29) * bell(y + 4.8 - 1.4 * sin(x * 0.18) + 0.21 * x, 0.76) * dorsal
        knuckles(c, [digit + ORIGIN for digit in hand[1:]], np.flatnonzero((x > 21) & (cuff < 95)))
    else:
        c.flush += 0.49 * bell(x - 35.6, 7.9) * step(cuff, 61, 40)
        for r in [11.8, 3.41, -4.51, -11.8]:
            path = y - r * (0.42 + 0.58 * step(x, -14, 33))
            c.d += 0.51 * bell(x - 19, 13) * bell(path, 1.23) * dorsal
            joint = bell(x - 33, 5.26) * bell(y - r, 2.77) * dorsal
            c.d += 1.12 * joint
            c.flush += 0.16 * joint
    if key in ('pike', 'wrap', 'cross'):
        # Preserve the crease at the inside of the folded elbow while
        # building relief on the exposed planes of both muscle groups.
        fold = step(where, -6, -16) * step(t, 9, 19) * step(abs(side), 23, 17) * step(bend, 69, 48)
        c.d *= 1 - fold
        previous = c.d.copy()
        {'cross': cross_arm, 'wrap': wrap_arm, 'pike': folded_planes}[key](c, p)
        c.d = previous + (0.77 if key == 'pike' else 0.78) * (c.d - previous)
    if extended:
        extended_planes(c, key, p)
        (straight_arm if key == 'straight' else raised_arm)(c, p)
    displacement = c.normals * c.d[:, None]
    if key in ('wrap', 'cross', 'pike'):
        # Where the volar planes touch, pushing each along its own
        # normal can invert the fold. Diffuse the brush vectors over
        # the elbow so both sides of the crease move together.
        blend = step(bend, 72, 42) if key != 'pike' else step(bend, 47, 24) * step(p[:, 2], 88, 69)
        relax(
            c.mesh,
            displacement,
            blend,
            blend * step(bend, 61, 41),
            passes=(38, 55) if key == 'pike' else (18, 25),
        )
    q = c.p + displacement
    if key in ('cross', 'wrap'):
        # Lift the knuckles along one dorsal direction. A normal offset
        # would fold the skin back on itself between closed fingers.
        mound = 2.24 * bell(x - 29, 13.8) * bell(y, 14.7) * step(z, -5, 5) * step(cuff, 53, 39)
        q += mound[:, None] * frame[2]
    c.mesh.vertices.foreach_set('co', world(q).astype(np.float32).ravel())
    tone = c.mesh.attributes.new('Blood flow', 'FLOAT', 'POINT')
    tone.data.foreach_set('value', np.clip(c.flush, 0, 1).astype(np.float32))
    c.mesh.update()
