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


def seat_drape(z, y, side):
    """Ease over the hip, then pick up the back of the thigh at the fold."""
    v = y + side * (1.72 * bell(z - 34, 23) + 1.18 * sin(0.07 * y))
    mass = 6.8 * bell(v + 4.83, 16.7) * bell(z - 27, 22.8)
    seam = 1.38 * bell(z, 1.96) * bell(y - 5, 23)
    under = 5.7 * bell(v - 32 + 0.013 * (z - 17) ** 2, 6.7) * bell(z - 21, 24)
    under += 4.12 * bell(v - 39, 17.8) * bell(z - 25, 29.3)
    relief = mass - under - seam
    for a, b, width, height, arc_height in [
        ((-5, 36), (26, 3), 2.96, 1.18, 0.61),
        ((-5, 33), (45, 14), 3.43, 2.88, -5.77),
        ((6, 47), (47, 9), 3.06, 2.65, -2.86),
        ((21, 56), (54, 14), 4.77, 2.91, -2.58),
        ((26, 67), (48, 37), 2.7, 1.21, 1.99),
        ((3, 20), (22, 2), 2.41, 1.12, -1.12),
        ((40, 162), (63, 112), 4.2, 2.63, -4.51),
        ((8, 156), (56, 131), 3.71, 2.25, -6.14),
        ((14, 181), (50, 137), 2.98, 2.58, -6.8),
        ((-3, 139), (34, 172), 4.07, 2.44, 4.81),
    ]:
        relief += fold(z, v, a, b, width, height, arc_height)
    return relief * step(y, -35, -12) * step(z, 59, 43)


def knee_folds(u, v, side):
    # At full extension the patella pulls the front panel taut. Ease the
    # excess cloth back on a diagonal from the quadriceps to the hamstring.
    across = u + 1.78 * side * bell(v - 192, 22)
    along = v + side * (3.44 * bell(u + 16, 22) - 3.22 * bell(u + 51, 15))
    d = np.zeros_like(u)
    for a, b, width, depth, arc_height in [
        ((-38, 87), (12, 172), 5.82, 1.52, 3.68),
        ((-31, 106), (22, 187), 4.95, 2.41, 8.63),
        ((-34, 139), (17, 192), 3.55, 2.19, 5.51),
        ((-19, 174), (22, 195), 3.21, 1.39, 2.54),
        ((-40, 147), (-19, 181), 3.24, 0.75, 1.5),
        ((-81, 168), (-35, 204), 5.74, 1.31 + 0.23 * side, 7.17 + 1.38 * side),
        ((-77, 182), (-39, 218), 5.1, 0.92 - 0.36 * side, 8.13),
        ((-80, 137), (-51, 185), 4.63, 1.09, 5.3),
        ((-32, 178), (-11, 208), 3.64, 1.12, -1.49),
    ]:
        d += fold(across, along, a, b, width, depth, arc_height)
    return d


def ankle_folds(u, v, side):
    # The centre crease is held by the instep. Folds either side of it
    # draw toward the inner ankle, then stack above the elastic.
    across = u + 43.98
    along = v + side * (1.94 + 2.37 * sin(across / 13.6))
    d = np.zeros_like(u)
    for a, b, width, depth, arc_height in [
        ((-27, 253), (18, 331), 4.51, 1.8, -4.98),
        ((-37, 269), (-2, 334), 3.65, 1.56, -6.82),
        ((8, 221), (30, 320), 5.71, 1.67, 5.8),
        ((21, 242), (45, 313), 4.58, 1.84, 3.51),
        ((-11, 284), (29, 338), 4.82, 1.87, -4.53),
        ((-29, 307), (4, 333), 3.34, 1.79, -2.93),
        ((3, 309), (51, 335), 3.77, 2.17, 2.28),
        ((-21, 320), (13, 342), 2.6, 1.47, 0.36),
        ((-4, 329), (50, 342), 2.54, 2.38, 2.23),
        ((-34, 343), (12, 339), 2.41, 1.73, 0.57),
        ((11, 341), (35, 344), 1.76, 1.12, -1.09),
    ]:
        d += fold(across, along, a, b, width, depth, arc_height)
    return d


def drape(p, t, a, side, pike):
    x, y, z = p.transpose(2, 0, 1)
    along = x if pike else y
    front = -y if pike else x
    phase = a - 0.11 * step(along, 130, 45)
    across = arc(phase - pi / 2) * 28
    u = across + side * 0.85
    v = along + 0.75 * side * sin(phase + 0.018 * along)

    # Tension over the quadriceps, kneecap, and two heads of the calf.
    def pad(where, w, angle, span):
        return bell(along - where, w) * bell(arc(phase - angle), span)

    d = 2.66 * pad(104, 39, 0.48, 0.54) + 2.35 * pad(143, 20, -0.62, 0.56)
    d -= 1.52 * pad(123, 35, 0.78 + 0.005 * (along - 120), 0.23)
    d += 2.03 * pad(172, 11, 0.08, 0.59) - 1.3 * pad(183, 4.7, -0.09, 0.55)
    d += 2.64 * pad(219, 29, 2.7, 0.54) - 2.1 * pad(240, 41, 2.08, 0.35) + 1.43 * pad(251, 39, 0.88, 0.34)
    d += 0.63 * pad(269, 37, 0.52 + 0.004 * (along - 260), 0.26)
    # Shallow, overlapping release folds behind the knee. Shorter folds
    # make the gathered fabric above the elastic at the ankle.
    if pike:
        tension = 1 - 0.76 * step(v, 174, 217) * step(v, 336, 293)
    else:
        # Most of the slack belongs on the back panel when the legs are
        # together. Let the main diagonal cross the outseam without an X.
        v = v + side * (1.92 * sin(0.038 * v + phase) + 0.45 * sin(0.152 * v + phase * 1.9))
        front_panel = step(u, 31, -11)
        tension = 1 - step(v, 92, 138) * front_panel * 0.98
        tension *= 1 - 0.68 * bell(v - 177, 37) * step(u, 55, 9)
        tension *= 1 - 0.43 * step(v, 246, 294) * step(u, 47, 14)
        d += knee_folds(u, v, side) + 0.92 * ankle_folds(u, v, side)
    for a0, b0, w, h, bow in [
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
        d += tension * fold(u, v, a0, b0, w, h, bow)
    if pike:
        for a0, b0, w, h, bow in [
            ((12, 189), (1, 236), 3.44, 1.49, 4),
            ((15, 205), (4, 276), 3.66, 1.01, 4.7),
            ((-24, 215), (7, 285), 3.41, 1.19, -1.7),
            ((19, 256), (-19, 334), 3.23, 1.68, 2.2),
        ]:
            d += fold(u, v, a0, b0, w, h, bow)
    # Run the piping along a shallow pressed channel in the cloth.
    seam = arc(phase - pi / 2 + 0.071 * cos(v / 55))
    d += 0.67 * bell(seam, 0.057) - 0.53 * bell(abs(seam) - 0.086, 0.057)
    # A narrow set pressed into the front and back of each leg.
    # Allow it to wander with the knee and disappear under the cuff.
    if not pike:
        line = arc(phase + 0.024 * sin(v / 17 + 0.37 * side) - 0.083 * step(v, 152, 114))
        crease = np.minimum(abs(line), pi - abs(line))
        d += (
            (1.41 * bell(crease, 0.065) - 0.45 * bell(crease - 0.093, 0.079))
            * step(v, 340, 303)
            * (1 - 0.41 * bell(v - 178, 28))
        )
        d += 1.37 * bell(v - 338.4, 4.44) - 0.69 * bell(v - 344.1, 2.79)
    d *= step(v, 35, 90) * step(v, 347, 339)
    front += d * cos(phase)
    z += d * sin(phase)
    if pike:
        y[:] = -front + 5.42 * bell(x - 178, 37) * step(y, -6, 21)
        y -= 5.91 * step(y, 4, -16) * bell(x - 243, 53)
        # The compressed thigh meets the underside of the ribs just
        # beyond the waistband and then tapers into the knee.
        y -= 4.95 * bell(x - 79, 24) * step(x, 55, 69) * step(y, -8, -27) * step(z, 46, 35)
    near = step(t, 0, 0.9) * step(t, 5.9, 3.15)
    # The folds fan out from the crotch and the small of the back.
    u = x if pike else z
    strength = 0.9 + 0.075 * side
    if pike:
        hip = [
            ((-27, -5), (21, -51), 2.7, 2.06, -6),
            ((-18, 17), (21, -38), 2.03, 1.84, -6.6),
            ((0, 22), (50, -35), 4.4, 2.51, 5.91),
            ((-17, -1), (16, -53), 2.5, 3.31, -4),
            ((-14, 8), (35, -46), 3.85, 2.5, -4),
            ((0, 1), (31, -43), 2.21, 2.68, 6),
            ((9, 2), (54, -47), 2.49, 3.3, -3.6),
            ((22, 5), (79, -46), 3.7, 2.58, -3.7),
            ((50, -25), (93, -49), 2.12, 1.92, 3),
        ]
    else:
        hip = [
            ((1, 41), (55, -50), 3.67, 3.32, 4),
            ((12, 53), (48, -52), 2.9, 2, -4),
            ((2, 24), (23, -50), 2.8, 1.96, -4),
            ((10, -11), (51, -48), 2.61, 1.92, -1),
            ((39, -24), (49, -58), 1.84, 1.68, 2),
            ((9, -9), (19, -57), 1.91, 1.61, 2.4),
        ]
    pleat = near * strength * sum(fold(u, y, *row) for row in hip)
    if pike:
        load = step(t, 0, 1.24) * step(t, 7.1, 4)
        z += pleat * step(z, 28, 57) * 1.39
        z += (
            load
            * step(z, 42, 61)
            * (
                fold(x, y, (18, -34), (104, -10), 3.47, 2.22, 7.71)
                + fold(x, y, (-24, 32), (105, 6), 5.53, 2.34, -2.88)
                + fold(x, y, (29, -41), (62, -19), 2.41, 2.08, -2.11)
            )
        )
    else:
        # Soft gathers pull away from the lower edge of the elastic.
        gathered = near * step(t, 0, 0.61) * step(y, 25, -11)
        ripples = 0.62 * sin(0.61 * z - 0.12 * y) + 0.59 * sin(0.98 * z + 0.16 * y + side)
        pleat += gathered * ripples * step(z, 4, 16) * 0.65
        front_set = z - 30 - 0.031 * y + 0.42 * sin(v * 0.062)
        ironed = 0.68 * bell(front_set, 1.34) - 0.41 * bell(abs(front_set) - 2.32, 1.71)
        pressed = pleat * 0.64 + ironed * near * step(y, 98, 54)
        pressed -= 1.19 * bell(z, 1.66) * step(y, -43, -21) * step(y, 46, 22)
        x += pressed * step(x, 5, 31)
        x -= (seat_drape(z, y, side) + 0.44 * gathered * ripples) * step(x, -9, -37)
        z += pleat * step(z, 41, 65) * 0.55
    # Press the medial faces together. At the shared seam the first row
    # is already welded and must stay in its exact plane.
    z -= 6.66 * bell(along - 65, 27) * step(z, 28, 6) * step(t, 0.13, 2.42)
    if not pike:
        z -= 4.1 * bell(y - 48, 21) * step(z, 24, 6) * step(t, 0, 0.83)
    if not pike:
        # A tailored leg has a long outside line. Keep the loaded inside
        # close to the opposite leg and take the width out of the hips.
        z -= 4.77 * step(z, 27, 62) * bell(y - 49, 65) * step(y, -42, 2)
        z -= 1.91 * step(z, 24, 4) * step(y, 57, 89) * step(y, 341, 316)
        x += step(y, -40, 0) * bell(y - 35, 82) * 6.28
        x += step(x, -14, -32) * bell(y - 49, 41) * 2.64
        x += step(x, 7, 30) * bell(y + 6, 44) * step(y, -46, -22) * 1.88
        x -= step(x, -7, -25) * bell(y - 198, 44) * 3.55
        z -= 1.26 * step(z, 16, 47) * bell(y - 88, 33)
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
        valid = (x > 87) & (x < 304) & (z > 1.5) & (y > -19)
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
    for side, leg in legs.items():
        # Follow the long curve of the outseam, including the change in
        # direction where the trousers fold around the hips.
        along = leg[..., 0 if pike else 1].mean(axis=1)
        path = (pi / 2 + 0.11 * step(along, 130, 45) - 0.071 * cos(along / 55)) * m / (2 * pi)
        path += step(t[:, 0], 4, 0) * (4 * m / 17 - path)
        j = path.astype(int)
        xyz = leg[np.arange(n), j] + (path - j)[:, None] * (leg[np.arange(n), j + 1] - leg[np.arange(n), j])
        # Place the stitch on the final subdivided surface, where the
        # outseam can change direction sharply inside a gathered fold.
        guide = spline(np.column_stack((xyz, t)), 4)
        gauge = 0.191 * step(guide[:, 3], 0.05, 0.53)
        visible = gauge > 0.02
        pts = world(mirror(guide[visible, :3] + ORIGIN, side))
        fitted = drawing([seams.find_nearest(Vector(pos))[0] for pos in pts])
        piping('Outseam', [np.column_stack((fitted, gauge[visible]))], 'Welt', 'Kit', bevel=1)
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
