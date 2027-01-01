"""Shared competition trousers for the straight-legged flight positions."""

import bpy
import numpy as np
from forms import (
    ORIGIN,
    UNIT,
    arc,
    bell,
    cos,
    drawing,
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
from trousers import fold, sock

# The waist runs from the centre front to the spine. The other half of
# the first ring follows the centre seam back around the seat. Every
# station beyond the groin uses the same leg pattern in both directions.
# fmt: off
BELT = [
    (38,-47,0), (36,-47,20), (29,-48,39), (16,-50,52), (-1,-52,56),
    (-17,-54,53), (-30,-55,41), (-37,-55,22), (-39,-55,0),
]
FOLDED = [
    (50,-36.5,0), (48.3,-36.8,19), (42,-38,39), (29,-42,52), (13,-45,58),
    (-5,-48,55), (-19,-51,42), (-26,-52,21), (-28,-52,0),
]

SEAT = [
    [*BELT, (-42,-30,0), (-47,-1,0), (-40,23,0), (-22,37,0), (2,40,0),
     (27,35,0), (40,16,0), (41,-17,0)],
    [(41,-26,10), (39,-26,24), (32,-28,45), (18,-29,57), (-2,-30,62),
     (-23,-31,59), (-38,-34,46), (-45,-34,25), (-46,-32,12),
     (-50,-17,10), (-54,3,11), (-48,24,10), (-23,40,8), (2,44,5),
     (27,37,4), (40,22,5), (41,-3,7)],
    [(42,1,20), (41,-1,32), (34,-3,49), (18,-4,63), (-2,-4,68),
     (-23,-6,66), (-42,-7,53), (-52,-6,34), (-55,-4,22),
     (-56,8,17), (-51,23,15), (-39,37,9), (-22,46,4), (1,48,3),
     (26,42,5), (39,32,9), (42,14,14)],
    [(42,27,27), (40,26,39), (32,24,56), (18,24,67), (-3,24,70),
     (-23,23,67), (-41,22,57), (-50,24,42), (-51,28,30),
     (-48,36,22), (-40,44,14), (-30,51,6), (-18,57,2), (0,59,0.6),
     (21,53,3), (34,44,10), (41,34,18)],
]

PIKE_SEAT = [
    [*FOLDED,(-42,-33,0),(-52,-10,0),(-52,16,0),(-36,39,0),(-10,48,0),
      (18,42,0),(39,22,0),(47,-9,0)],
    [(60,-38,10), (58,-39,24), (49,-39,42), (35,-40,58), (16,-41,66),
     (-9,-42,63), (-25,-42,51), (-35,-41,27), (-36,-40,11),
     (-46,-26,10), (-55,-7,12), (-54,16,12), (-38,39,11), (-10,51,9),
     (20,43,7), (43,24,6), (54,-8,8)],
    [(67,-38,19),(63,-38,35),(53,-38,52),(35,-38,64),(14,-34,71),
     (-11,-33,69),(-29,-31,60),(-43,-27,42),(-48,-22,27),
     (-54,-11,20),(-57,2,18),(-52,22,14),(-35,43,13),(-6,52,13),
     (25,44,10),(50,26,7),(63,-6,11)],
    [(75,-38,26),(71,-38,42),(59,-36,57),(40,-30,67),(19,-20,72),
     (-5,-17,74),(-26,-11,68),(-43,-5,54),(-50,2,38),
     (-52,13,28),(-48,25,22),(-40,36,18),(-26,46,17),(-1,46,13.5),
     (26,38,7.5),(54,21,4),(71,-5,11)],
]

# Stations in the local frame of the leg. The patella sits just above
# the 445 mm joint and the cuff ends at the 875 mm ankle.
STATIONS = [
    (62,-2,32,42,37),(81,0,31,39.2,35.6),(103,1.8,30.5,35.3,32.5),
    (127,2.6,27.2,32.6,28.2),(146,2.9,25.7,29,26.85),
    (160,2.3,24.1,26.7,25.6),(176,0.7,23.4,26,24.4),(189,-0.7,22.4,25.2,23.9),
    (202,-3.2,21.8,24.3,23.7),(219,-7.8,22.1,27.7,24.6),
    (235,-9.1,22.4,27.3,24.6),(252,-8.8,21.1,25.5,22.8),
    (273,-6,19.2,23.4,20.8),(294,-4.5,17.9,21.6,19.14),(313,-3,16.9,19.3,17.5),
    (329,-0.6,16.6,18.7,17),(338,-0.3,16.5,18.3,16.65),(346,-0.4,16.4,17.4,16.4),
    (350,-0.4,16.3,16.7,16.3),
]
# fmt: on


def leg_frame(p, pike):
    if not pike:
        return p
    return p[..., [1, 0, 2]] * [1, -1, 1]


# The belt sits lower on the hips when standing. Use the same drop in
# both garment patterns. Ease back to the original knee and ankle heights.
WAIST_DROP = 12.5


def belt_frame(pike):
    ctrl = np.array(FOLDED if pike else BELT, float)
    half = np.vstack([ctrl, mirror(ctrl[-2:0:-1], -1)])
    edge = spline(half, 10, True)
    if pike:
        front = step(edge[:, 0], 19, 49)
        up = unit(np.stack([0.41 + 0.61 * front, -1 + 0.64 * front, np.zeros(len(edge))], 1))
    else:
        edge[:, 1] += WAIST_DROP
        up = np.array([0.0, -1.0, 0])
    t = unit(np.roll(edge, -1, 0) - np.roll(edge, 1, 0))
    out = unit(np.cross(t, up))
    return edge, up, out


def elastic(pike):
    edge, up, out = belt_frame(pike)
    a = np.arange(len(edge)) * 2 * pi / len(edge)
    rows = []
    for y, r in [
        (9.2, -4.2),
        (10.4, -1.2),
        (10.45, 0.18),
        (10, 0.7),
        (9.45, 0.94),
        (9.01, 0.49),
        (8.4, 0.76),
        (7.42, 0.91),
        (6.08, 0.94),
        (5.43, 0.55),
        (4.91, 0.39),
        (4.41, 0.64),
        (3.99, 0.85),
        (2.84, 0.99),
        (1.2, 0.8),
        (0.63, 0.44),
        (0.12, 1.15),
        (-0.42, 0.87),
        (-1.42, -1.75),
    ]:
        ripple = (0.28 * sin(32 * a + 0.19 * y) + 0.23 * sin(57 * a + 0.54)) * step(y, 0, 2.25) * step(y, 10, 8)
        rows.append(edge + up * y + out * (r + ripple)[:, None])
    band = surface('Waistband', np.array(rows) + ORIGIN, 'Pearl', 'Kit', 1, caps=False)
    for label, index in [('Inner lip', 1), ('Outer lip', 3)]:
        band.vertex_groups.new(name=label).add(
            list(range(index * len(edge), (index + 1) * len(edge))), 1, 'REPLACE'
        )


def sections(pike):
    a = np.arange(17) * 2 * pi / 17
    # Widen the side of the ring in the upper thigh to match the hip.
    ctrl = list(np.array(PIKE_SEAT if pike else SEAT, float))
    if pike:
        # Finish the turn under the folded torso before the knee.
        ctrl.extend(
            [
                [
                    (82, -37, 30),
                    (76, -35, 44),
                    (66, -32, 57),
                    (51, -26, 66),
                    (34, -17, 70),
                    (17, -7, 73),
                    (-3, 4, 73),
                    (-20, 13, 69),
                    (-31, 21, 58),
                    (-37, 31, 43),
                    (-34, 41, 29),
                    (-23, 49, 20),
                    (-7, 51, 21),
                    (15, 46, 16),
                    (38, 36, 9),
                    (59, 19, 3),
                    (76, -9, 13),
                ],
                [
                    (87, -37, 32),
                    (84, -33, 46),
                    (79, -28, 58),
                    (71, -18, 65),
                    (62, -5, 69),
                    (53, 8, 70),
                    (43, 19, 68),
                    (33, 29, 63),
                    (24, 37, 55),
                    (20, 43, 45),
                    (21, 48, 36),
                    (26, 49, 27),
                    (33, 46.5, 20),
                    (46, 41, 15),
                    (55, 32, 8),
                    (67, 16, 2),
                    (80, -10, 10),
                ],
            ]
        )
    # The rings gradually rotate around the leg, keeping the outseam on
    # the lateral face as the inseam descends from the crotch.
    for j, (y, x, z, depth, width) in enumerate(STATIONS):
        if pike and y < 81:
            continue
        phase = a - 0.129 * max(0, 1 - j / 4)
        if pike:
            phase = a - 0.04 * max(0, 1 - j / 5)
        u = x + depth * cos(phase)
        side = z + width * sin(phase)
        station = y + 0 * phase
        if j < 4:
            station += step(j, 4, 0) * (3.2 * step(cos(phase), -0.3, 1) + 3.3 * step(sin(phase), 0.4, -1))
        if pike:
            station += step(j, 4, 1) * 4.2 * cos(phase) + 10.5 * step(j, 4, 1)
            u -= step(j, 6, 1) * 1.65
        ctrl.append(leg_frame(np.stack([u, station, side], -1), pike))
    data = np.array(ctrl)
    end = 7 if pike else 5
    for _ in range(3):
        data[1:end] += 0.18 * (data[2 : end + 1] + data[: end - 1] - 2 * data[1:end])
    return data


def waist_gathers(t, a, side, pike):
    """Small pinches held by the elastic, measured along the half belt."""
    s = a * (17 * 20 / (2 * pi))
    free = step(abs(s - 80), 14, 38)
    drop = t * (11 if pike else 22 - 4 * free)
    # Follow the pattern into the hip. Each pinch dies out at a different
    # depth, leaving a much quieter area across the belly and the seat.
    across = s + side * (0.9 * sin(s * 0.23) + 0.11 * drop)
    gather = np.zeros_like(across)
    for start, drift, length, width, depth in [
        (10, -3, 13, 1.6, 1.0),
        (20, 4, 20, 2.1, 1.35),
        (27, 1, 11, 1.5, 0.8),
        (39, -7, 25, 2.4, 1.65),
        (48, -3, 17, 1.7, 1.15),
        (57, 5, 13, 1.9, 0.86),
        (72, 7, 24, 2.2, 1.28),
        (89, -4, 15, 1.8, 0.94),
        (101, 6, 17, 1.8, 1.18),
        (109, 4, 11, 1.6, 0.8),
        (121, 8, 21, 2.1, 1.36),
        (134, -3, 14, 1.8, 1.04),
        (146, 3, 18, 2.0, 1.19),
        (153, 1, 10, 1.5, 0.77),
    ]:
        gather += fold(across, drop, (start, -2), (start + drift, length), width, depth, peak=0.33)
    if pike:
        gather *= step(s, 54, 83)
    else:
        # Keep the side panel flat against the wrist. The longer pinches
        # fall from the front of the band and fan out over the seat.
        gather *= 1.08 + 0.56 * free
    return gather * step(drop, 0, 3.5) * step(s, 160, 155)


def seat_drape(z, y, side):
    """Ease over the hip, then pick up the back of the thigh at the fold."""
    # Share the rise exactly at the centre seam. Lower down, the tight
    # arc under the seat opens into longer, softer folds on the outside.
    v = y + side * step(z, 0, 12) * (1.4 * bell(z - 34, 23) + 1.16 * sin(0.07 * y))
    mass = 7.15 * bell(v - 1.5, 22.8) * bell(z - 25, 24.6)
    seam = 1.64 * bell(z, 1.92) * bell(y - 3, 25)
    under = 3.83 * bell(v - 33 + 0.014 * (z - 13) ** 2, 5.2) * bell(z - 17, 20.5)
    under += 3.36 * bell(v - 43, 16) * bell(z - 24, 28)
    relief = mass - under - seam
    for row in [
        ((0, 3), (18, -10), 1.83, 0.84, -0.86, 0.32),
        ((0, 15), (24, -1), 2.06, 1.05, -1.32, 0.34),
        ((2, 34), (36, 15), 2.68, 2.12, -3.72, 0.36),
        ((7, 47), (44, 13), 2.62, 2.56, -3.63, 0.49),
        ((22, 70), (52, 19), 3.38, 2.74, -4.67, 0.53),
    ]:
        relief += fold(z, v, *row)
    return relief * step(y, -35, -12) * step(z, 61, 46)


def knee_folds(u, v, side):
    # In the flat pattern the patella is at -44, the outseam at zero
    # and the hollow of the knee at +44. Keep the cap under tension.
    across = u + side * (1.8 * bell(v - 154, 28) - 1.35 * bell(v - 193, 19))
    along = v + side * (4.6 * bell(u + 14, 22) - 3.1 * bell(u - 38, 25) + 2.8 * bell(u + 60, 16))
    d = np.zeros_like(u)
    for row in [
        # Load the diagonal on the front of the thigh before it crosses
        # the side seam. Its shorter return wraps underneath the first.
        ((-31, 83), (24, 187), 4.53, 2.48, 4.76, 0.49),
        ((-31, 135), (13, 191), 3.07, 2.08, 2.09, 0.58),
        # Unequal lengths keep the two back panels from stacking in rings.
        ((2, 108), (52, 178), 4.25, 2.36, -5.83, 0.65),
        ((12, 146), (44, 198), 2.67, 1.86, -3.19, 0.55),
        ((76, 130), (41, 181), 3.82, 1.87, 2.73, 0.61),
        ((69, 161), (54, 201), 2.58, 1.42, 1.93),
        # Release the cloth on the medial side below the knee.
        ((-80, 151), (-43, 204), 3.66, 1.95 + 0.17 * side, 3.41, 0.52),
        ((-32, 163), (-8, 212), 3.82, 1.51 - 0.11 * side, 1.85, 0.55),
        # Short breaks at the inner knee fan out beneath the patella.
        ((-73, 170), (-24, 193), 3.13, 1.88, 4.17 - side, 0.45),
        ((-70, 193), (-47, 215), 2.38, 1.61, 2.75, 0.48),
        ((-41, 180), (-2, 224), 3.64, 1.23, -2.1, 0.56),
    ]:
        d += fold(across, along, *row)
    return d


def ankle_folds(u, v, side):
    # The centre crease is held by the instep. Folds either side of it
    # draw toward the inner ankle, then stack above the elastic.
    across = u + 43.98
    along = v + side * (1.94 + 2.37 * sin(across / 13.6))
    d = np.zeros_like(u)
    for a, b, width, depth, arc_height in [
        ((-34, 222), (6, 335), 4.28, 2.34, -5.64),
        ((-32, 293), (-3, 338), 3.19, 1.42, -3.7),
        ((9, 223), (30, 320), 4.68, 1.63, 5.2),
        ((43, 254), (4, 325), 4.11, 2.58, -5.6),
        ((-29, 302), (9, 336), 3.21, 2.29, -3.3),
        ((3, 296), (47, 335), 3.15, 2.32, 3.38),
        ((-25, 324), (16, 342), 2.6, 1.9, 0.84),
        ((-4, 330), (47, 341), 2.29, 2.07, 2.23),
        ((-29, 343), (2, 339), 2.27, 1.47, 0.57),
        ((8, 340), (46, 343), 1.94, 1.45, -1.09),
    ]:
        d += fold(across, along, a, b, width, depth, arc_height)
    # Long bias on the back panel breaks into a single tuck at the heel.
    d += fold(u, along, (6, 232), (33, 322), 5.2, 1.48, 3.3)
    d += fold(u, along, (50, 253), (18, 335), 3.86, 1.73, 4.8, 0.61)
    d += fold(u, along, (2, 305), (43, 340), 3.23, 2.67, -4.6)
    d += fold(u, along, (-4, 334), (35, 344), 2.05, 1.76, 2.43)
    d += fold(u, along, (65, 311), (33, 342), 2.72, 1.82, 2.65, 0.62)
    return d


def pike_folds(u, v):
    """Keep the underside of the calf quiet where the hands support it."""
    tension = 1 - 0.76 * step(v, 174, 217) * step(v, 336, 293)
    d = np.zeros_like(u)
    for row in [
        ((-34, 46), (-23, 116), 4.81, 1.08, 3.3),
        ((-7, 57), (-27, 150), 4.1, 1.57, -1.16),
        ((-19, 77), (-2, 131), 3.55, 0.92, 3.61),
        ((28, 67), (54, 162), 5.1, 1.34, 3.12),
        ((-60, 141), (6, 178), 3.15, 1.79, 5),
        ((-36, 145), (17, 178), 2.18, 1.67, 3),
        ((-14, 152), (28, 184), 2.41, 1.95, 3),
        ((3, 171), (55, 146), 3.66, 2.9, -4),
        ((8, 179), (53, 152), 2.24, 2.09, 4),
        ((-50, 164), (-13, 181), 2.42, 1.72, -2),
        ((-64, 179), (-9, 188), 2.31, 1.66, -6),
        ((-30, 193), (19, 181), 3.51, 1.91, -4),
        ((-16, 191), (10, 282), 3.73, 2.07, -3.87, 0.58),
        ((15, 214), (7, 298), 5.51, 1.2, -4),
        ((-2, 237), (-26, 318), 3.91, 1.74, 4),
        ((-42, 261), (2, 331), 5.66, 2.22, 6),
        ((18, 258), (2, 333), 3.92, 2.19, -3),
        ((-65, 311), (-8, 339), 3.82, 2.9, -2),
        ((-48, 296), (-5, 334), 2.6, 1.96, 3.8),
        ((-21, 305), (46, 335), 2.73, 2.04, -5),
        ((-33, 322), (9, 344), 1.78, 2.24, -2.3),
        ((-13, 325), (36, 303), 2.89, 2.4, -3.9),
        ((-39, 328), (21, 342), 2.46, 1.59, 2.7),
        ((-52, 317), (-10, 341), 2.19, 2.43, 1.82),
        ((-23, 330), (29, 343), 1.88, 1.72, 1.3),
        ((-24, 338), (38, 340), 1.84, 1.57, 3.1),
        ((13, 321), (53, 339), 3.04, 2.58, 2.1),
        ((21, 327), (50, 341), 1.83, 1.84, -3.2),
    ]:
        d += tension * fold(u, v, *row)
    for row in [
        ((12, 189), (1, 236), 3.44, 1.49, 4),
        ((15, 205), (4, 276), 3.66, 1.01, 4.7),
        ((-24, 215), (7, 285), 3.41, 1.19, -1.7),
        ((19, 256), (-19, 334), 3.23, 1.68, 2.2),
    ]:
        d += fold(u, v, *row)
    return d


def outseam_angle(t, pike):
    """Use the same pattern line for the channel and its fitted thread."""
    # Work in the unstrained pattern. Neither the waist drop nor the
    # displacement under the fingers should move the stitch off its bed.
    stations = np.array([row[0] for row in STATIONS])
    along = np.interp(t - (5 if pike else 4), np.arange(len(stations)), stations)
    angle = pi / 2 + 0.11 * step(along, 130, 45) - 0.071 * cos(along / 55)
    if pike:
        # Across the extended calf the side seam spans the bulge, then
        # comes back to the middle of the binding at the instep.
        angle -= 0.33 * bell(along - 235, 46) + 0.074 * bell(along - 293, 28)
        angle += 0.063 * step(along, 313, 339)
        angle += 0.27 * bell(t - 3.85, 1.18)
    return angle + step(t, 3, 0) * (4 * 2 * pi / 17 - angle)


def drape(p, t, a, side, pike):
    x, y, z = p.transpose(2, 0, 1)
    along = x if pike else y
    front = -y if pike else x
    phase = a - 0.11 * step(along, 130, 45)
    u = arc(phase - pi / 2) * 28 + side * 0.85
    v = along + 0.75 * side * sin(phase + 0.018 * along)

    # Tension over the quadriceps, kneecap, and two heads of the calf.
    def pad(where, w, angle, span):
        return bell(along - where, w) * bell(arc(phase - angle), span)

    d = 2.66 * pad(104, 39, 0.48, 0.54) + 2.35 * pad(143, 20, -0.62, 0.56)
    d -= 1.52 * pad(123, 35, 0.78 + 0.005 * (along - 120), 0.23)
    d += 2.64 * pad(219, 29, 2.7, 0.54) - 2.1 * pad(240, 41, 2.08, 0.35) + 1.43 * pad(251, 39, 0.88, 0.34)
    d += 0.63 * pad(269, 37, 0.52 + 0.004 * (along - 260), 0.26)
    if pike:
        d += 2.03 * pad(172, 11, 0.08, 0.59) - 1.3 * pad(183, 4.7, -0.09, 0.55)
        d += pike_folds(u, v)
    else:
        # The knee pulls a broad, uninterrupted plane down the front.
        # The medial head drops lower than the lateral sweep of the thigh.
        d += 1.78 * pad(171, 15, 0.04, 0.57) + 0.83 * pad(192, 23, 0.21, 0.34)
        d += 0.82 * pad(151, 18, -0.83, 0.49) + 0.96 * pad(127, 29, 1.16, 0.48)
        d -= 0.62 * pad(163, 17, 0.85, 0.35) + 1.17 * pad(176, 14, 3.04, 0.64)
        d += 1.06 * pad(238, 26, -2.64, 0.44) + 1.12 * pad(246, 39, 0.12, 0.43)
        # The bias from the fork fades before the kneecap. On the outside
        # keep the broader plane under the palm and draw it down to the hem.
        d += fold(u, v, (-65, 39), (-49, 148 + 7 * side), 4.64, 1.74, 2.9 - 0.61 * side, 0.52)
        d += fold(u, v, (-26, 52), (-14, 163 + 6 * side), 3.52, 1.37, -4.1, 0.61)
        d += fold(u, v, (-3, 109), (32, 189), 2.83, 1.43, -4.53, 0.47)
        d += fold(u, v, (-6, 59), (-26, 143), 4.3, 1.47, -1.9)
        d += fold(u, v, (21, 68), (38, 150), 5.1, 1.49, 4.7)
        d += knee_folds(u, v, side) + ankle_folds(u, v, side)
    seam = arc(a - outseam_angle(t, pike))
    d += 0.58 * bell(seam, 0.053) - 0.42 * bell(abs(seam) - 0.085, 0.057)
    # A narrow set pressed into the front and back of each leg.
    # Allow it to wander with the knee and disappear under the cuff.
    if not pike:
        line = arc(phase + 0.036 * sin(v / 25 + 0.42 * side) - 0.083 * step(v, 152, 114))
        crease = np.minimum(abs(line), pi - abs(line))
        d += (
            (1.24 * bell(crease, 0.055) - 0.49 * bell(crease - 0.083, 0.063))
            * step(v, 339, 303)
            * (1 - 0.31 * bell(v - 178, 24))
        )
        roll = v - 338.4 - 1.75 * sin(phase + side * 0.45)
        d += 1.19 * bell(roll, 4.17) - 0.58 * bell(roll - 5.3, 2.54)
    d *= step(v, 35, 90) * step(v, 347, 339)
    front += d * cos(phase)
    z += d * sin(phase)
    if pike:
        y[:] = -front + 5.42 * bell(x - 178, 37) * step(y, -6, 21)
        y -= 5.91 * step(y, 4, -16) * bell(x - 243, 53)
        # The compressed thigh meets the underside of the ribs just
        # beyond the waistband and then tapers into the knee.
        y -= 4.95 * bell(x - 79, 24) * step(x, 55, 69) * step(y, -8, -27) * step(z, 46, 35)
    # Pinches are anchored to the waistband in pattern space. The first
    # half-ring runs from the centre front around to the small of the back.
    gathers = waist_gathers(t, a, side, pike)
    waist_angle = a * 17 / 16
    x += gathers * cos(waist_angle)
    z += gathers * sin(waist_angle)
    if pike:
        # A continuous seam seats the stretched back panel. Let the cloth
        # turn underneath the pelvis before losing the paired pressed lines.
        rear = step(x, -9, -32) * step(y, -51, -40) * step(y, 46, 27)
        line = z - 25 - 0.055 * (y + 23)
        welt = 0.82 * bell(line, 1.39) - 0.36 * bell(abs(line) - 2.05, 1.44)
        welt += 0.51 * bell(z - 2.52, 1.58) - 1.23 * bell(z, 1.73)
        x -= rear * welt
        y += rear * welt * step(y, -4, 39) * 0.78
        # The waistband catches the long bias across the hip. Let it
        # break into short gathers where the side seam turns upwards.
        load = step(t, 0, 0.92) * step(t, 7.1, 4)
        u = x + side * 1.63 * bell(y + 17, 24)
        hip = fold(u, y, (-22, 22), (38, -41), 3.0, 2.4, -6.22, 0.57)
        hip += fold(u, y, (-12, -5), (32, -43), 1.68, 1.83, -4.16, 0.66)
        hip += fold(u, y, (13, 2), (39, -41), 1.53, 1.98, 4.53, 0.54)
        hip += fold(u, y, (28, -32), (121, -9), 3.47, 2.33, 8.37)
        hip += fold(u, y, (-24, 32), (105, 6), 5.03, 2.96, -4.36)
        hip += fold(u, y, (-25, 36), (91, 19), 3.35, 1.89, -3.72)
        z += load * step(z, 38, 59) * hip
    else:
        near = step(t, 0, 0.9) * step(t, 5.9, 3.15)
        u = z + 1.65 * side * bell(y - 10, 27)
        pleat = fold(u, y, (2, 45), (40, -39), 3.74, 1.95, 3.58, 0.44)
        pleat += fold(u, y, (5, 48 - 6 * side), (46 + 3 * side, 2), 3.08, 0.96, -3.23, 0.43)
        pleat += fold(u, y, (9, 33), (20, -42), 2.46, 1.59, -3.71, 0.7)
        pleat += fold(u, y, (31, 6), (52, -41), 2.8, 1.67, 1.88, 0.69)
        pleat *= near * (1 - 0.13 * side)
        front_set = z - 30 - 0.031 * y + 0.42 * sin(v * 0.062)
        ironed = 0.86 * bell(front_set, 1.48) - 0.47 * bell(abs(front_set) - 2.32, 1.71)
        pressed = pleat + ironed * near * step(y, 98, 54)
        pressed -= 1.19 * bell(z, 1.66) * step(y, -43, -21) * step(y, 46, 22)
        pressed -= 2.86 * bell(y - 18, 53) * step(y, -44, -19) * step(z, 48, 32)
        x += pressed * step(x, 5, 31)
        x -= seat_drape(z, y, side) * step(x, -9, -37)
    # Press the medial faces together. At the shared seam the first row
    # is already welded and must stay in its exact plane.
    z -= 6.66 * bell(along - 65, 27) * step(z, 28, 6) * step(t, 0.13, 2.42)
    if not pike:
        z -= 4.1 * bell(y - 48, 21) * step(z, 24, 6) * step(t, 0, 0.83)
        # A tailored leg has a long outside line. Keep the loaded inside
        # close to the opposite leg and take the width out of the hips.
        z -= 4.77 * step(z, 27, 62) * bell(y - 49, 65) * step(y, -42, 2)
        z -= 1.91 * step(z, 24, 4) * step(y, 57, 89) * step(y, 341, 316)
        x += step(y, -40, 0) * bell(y - 35, 82) * 6.28
        x += step(x, -14, -32) * bell(y - 49, 41) * 2.64
        x += step(x, 7, 30) * bell(y + 6, 44) * step(y, -46, -22) * 1.88
        # Keep the line behind the locked knee, then take the excess
        # depth out of the calf without shifting the shin or ankle.
        hollow = 3.55 * bell(y - 198, 44)
        calf = 4.48 * bell(y - 226, 39) * step(y, 177, 208) * step(y, 318, 282)
        x += step(x, -7, -25) * (calf - hollow)
        z -= 1.26 * step(z, 16, 47) * bell(y - 88, 33)
        # A little ease over the lateral calf. Keep the ankle trim fixed.
        z += 2.12 * step(z, 24, 45) * bell(y - 237, 59) * step(y, 327, 289)
    z[:] = 0.07 + 0.5 * (z + np.sqrt(z * z + 0.32))
    z[0, len(z[0]) * 8 // 17 :] = 0
    z[0, 0] = 0


def pants(block, pike):
    m = 6 if block else 12
    k = 6 if block else 12
    cage = sections(pike)
    one = np.stack([spline(row, m, True) for row in spline(cage, k)])
    t = np.arange(len(one))[:, None] / k
    a = np.arange(one.shape[1])[None, :] * 2 * pi / one.shape[1]
    halves = {}
    for side in [1, -1]:
        p = one.copy()
        drape(p, t, a, side, pike)
        if not pike:
            p[..., 1] += WAIST_DROP * step(p[..., 1], 214, 68)
        halves[side] = p
    return halves, t, a


def accommodate_chest(legs, block):
    """Flatten the top of each thigh under the compressed chest in the pike."""
    vest = bpy.data.objects['Competition singlet']
    tree = BVHTree.FromObject(vest, bpy.context.evaluated_depsgraph_get())
    for side, p in legs.items():
        x, y, z = p.transpose(2, 0, 1)
        coords = world(mirror(p, side) + ORIGIN)
        limits = np.zeros_like(y)
        eligible = (x > 53) & (x < 179) & (z < 46) & (y < -20)
        for i, j in zip(*np.nonzero(eligible), strict=True):
            test = Vector(coords[i, j])
            test.z -= 0.041
            _, normal, _, distance = tree.ray_cast(test, Vector((0, 0, 1)), 0.045)
            if distance is not None and normal.z < -0.32:
                limits[i, j] = max(0, (0.041 - distance) / UNIT + (0.52 if block else 0.26))
        # The first rings share the waistband. The two pieces meet and
        # overlap inside the elastic, but nowhere forward of the seam.
        y += pressure(limits, block) * step(x, 55, 70)


def pressure(limit, block):
    # Diffuse the pull around the contact area without undoing contact.
    pull = limit
    for _ in range(24 if block else 56):
        nearby = 0.25 * (
            np.roll(pull, 1, 0) + np.roll(pull, -1, 0) + np.roll(pull, 1, 1) + np.roll(pull, -1, 1)
        )
        pull = np.maximum(limit, (0.84 if block else 0.949) * nearby)
    return pull


def press_fabric(p, arm, pike, block):
    """Solve a smooth unilateral displacement under the forearm and fingertips."""
    tree = BVHTree.FromObject(arm, bpy.context.evaluated_depsgraph_get())
    x, y, z = p.transpose(2, 0, 1)
    if pike:
        valid = (x > 87) & (x < 319) & (z > 1.5) & (y > -19)
        # Inside the elbow the arm rests against the outer thigh. At
        # the hand the fabric yields towards the axis of the calf.
        angle = step(x, 180, 221)
        toward = unit(np.stack([x * 0, 7.25 - y, 21.7 - z], 2))
        inward = unit(toward * angle[..., None] + np.array([0, 0, -1]) * (1 - angle[..., None]))
    else:
        valid = (z > 46) & (y < 126) & (y > -28)
        inward = np.broadcast_to([0, 0, -1], p.shape)
    points = world(p + ORIGIN)
    limit = np.zeros_like(x)
    for i, j in zip(*np.nonzero(valid), strict=True):
        point = Vector(points[i, j])
        closest, normal, _, _ = tree.find_nearest(point, 0.016)
        if closest is None:
            continue
        distance = (point - closest).dot(normal) / UNIT
        margin = 0.49 if block else (0.224 if pike else 0.31)
        if distance >= margin:
            continue
        u, v, w = inward[i, j]
        incidence = normal.dot(Vector([u, w, -v]))
        if incidence > 0.3:
            limit[i, j] = (margin - distance) / incidence
    p += inward * pressure(limit, block)[..., None]


def finish_trousers(legs, t, a, block, pike):
    n, m = t.size, a.size
    # Weld only the centre seam. All the way down each inside leg,
    # retain two distinct cloth surfaces.
    count = n * m
    bridge = np.arange(count, 2 * count).reshape(n, m)
    bridge[0, 8 * m // 17 :] = np.arange(8 * m // 17, m)
    bridge[0, 0] = 0
    f = strips(n, m, caps=False)
    both = f + [bridge.ravel()[row].tolist()[::-1] for row in f]
    points = np.vstack([legs[1].reshape(-1, 3), mirror(legs[-1].reshape(-1, 3), -1)])
    used = np.unique(both)
    remap = np.full(len(points), -1)
    remap[used] = np.arange(len(used))
    cloth = mesh('Competition trousers', points[used] + ORIGIN, remap[both].tolist(), 'Pearl', 'Kit', 1)
    seams = BVHTree.FromObject(cloth, bpy.context.evaluated_depsgraph_get())
    elastic(pike)

    def stitch(name, xyz, gauge, side):
        # Project onto the final subdivided surface. Even a short chord
        # can stand away from the garment where a gathered fold turns.
        visible = gauge > 0.02
        pts = world(mirror(xyz[visible] + ORIGIN, side))
        fitted = drawing([seams.find_nearest(Vector(pos))[0] for pos in pts])
        piping(name, [np.column_stack((fitted, gauge[visible]))], 'Welt', 'Kit', bevel=1)

    # Continue from the back of the belt along the welded edge, tapering
    # away under the seat before the two inside legs separate.
    centre = legs[1][0, 8 * m // 17 : 14 * m // 17 + 1]
    distance = np.linspace(0, 6, len(centre))
    stitch('Centre seam', centre, 0.22 * step(distance, 0, 0.21) * step(distance, 5.95, 4.6), 1)
    path = outseam_angle(t[:, 0], pike) * m / (2 * pi)
    j = path.astype(int)
    for side, leg in legs.items():
        xyz = leg[np.arange(n), j] + (path - j)[:, None] * (leg[np.arange(n), j + 1] - leg[np.arange(n), j])
        guide = spline(np.column_stack((xyz, t)), 4)
        gauge = 0.191 * step(guide[:, 3], 0.05, 0.53)
        stitch('Outseam', guide[:, :3], gauge, side)
        end = leg[-1]
        s = np.mean(end, axis=0)
        down = np.array([1, 0, 0] if pike else [0, 1, 0])
        shape = np.stack(
            [
                s + (end - s) * r + down * q
                for q, r in [
                    (-4.72, 0.94),
                    (-4.49, 1.034),
                    (-4.1, 1.081),
                    (-3.78, 1.035),
                    (-3.1, 1.05),
                    (1, 1.036),
                    (1.53, 1.06),
                    (1.99, 1.02),
                    (2.06, 0.86),
                    (1, 0.72),
                ]
            ]
        )
        if not pike:
            shape[..., 1] += 0.082 * end[:, 2] + 0.033 * end[:, 0] - 1.3
        shape[..., 2] = np.maximum(shape[..., 2], 0.048)
        surface('Ankle binding', shape + ORIGIN, 'Welt', 'Kit', 1, side=side, caps=False)
        sock(side, block, extended=pike)
