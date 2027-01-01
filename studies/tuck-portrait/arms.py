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
    world,
)
from sculpt import anatomy, read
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
    lip[:, 2] -= 2.07
    lip -= 0.059 * (lip - [157, 181, 62])
    lip += 0.063 * (lip - [157, 181, 62]) * rear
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
    origin = np.array([169, 186, 74])
    radii = np.array([38.23, 43.6, 31.15])
    d = (p - origin) / radii
    # Blend across the arm diagonally. The posterior fibres join the upper
    # arm higher up, the outer fibres run well below the shoulder socket.
    insertion = rows - 0.17 * bell(arc(ax - 1.6), 0.8)
    blend = step(rows, 1.37, 3.08) * step(insertion, 9.04, 4.25) * step(z, 66, 87)
    distance = np.linalg.norm(d, axis=-1)
    extra = 1.0 + 0.057 * bell(arc(ax - 1.05), 0.65) * bell(rows - 5.4, 2.0)
    extra -= 0.009 * bell(arc(ax - 1.8 + 0.18 * (rows - 5)), 0.115) * bell(rows - 5.4, 1.45)
    p += (p - origin) * ((extra / np.maximum(distance, 0.05) - 1) * blend)[..., None]
    # Retain the padded rear of the shoulder where it emerges from the
    # binding. It disappears behind the triceps as the arm folds forward.
    pad = step(p[..., 0], 151, 126) * step(z, 68, 79) * bell(p[..., 1] - 193, 19) * step(rows, 1.6, 3)
    p[..., 0] -= 4.08 * pad
    z += 1.67 * pad
    for _ in range(11):
        q = np.roll(p, 1, 0) + np.roll(p, -1, 0) + np.roll(p, 1, 1) + np.roll(p, -1, 1)
        p += (0.25 * q - p) * (0.76 * step(rows, 1, 2) * step(rows, 11, 7))[..., None]
    p[..., 0] += 1.71 * bell(rows - 5.61, 2.43)
    p[..., 2] -= 0.53 * bell(rows - 5.69, 2.3)
    p[..., 0] -= 2.7 * bell(rows - 7.1, 1.78) * step(cos(ax), -0.36, 0.76)
    p[..., 1] += 2.79 * bell(rows - 3.55, 1.79) * step(sin(ax), 0.34, 0.83)
    x, y, z = p.transpose(2, 0, 1)
    seat_shoulder(x, y, z)
    shape_flexed_arm(x, y, z)
    return p


def seat_shoulder(x, y, z):
    """Roll the back of the shoulder inside the singlet, beneath its welt."""
    roll = step(x, 140, 123) * step(z, 62, 55) * bell(y - 163, 21)
    x += 2.65 * roll
    z -= 1.42 * roll
    x += 1.69 * bell(x - 202, 13) * bell(y - 204, 7) * bell(z - 65, 8.3)
    # Ease the posterior portion down into the triceps. Follow the
    # muscle into its pointed insertion on the outside of the upper arm.
    cap = step(z, 74, 99) * bell(y - 188, 30)
    # Widen at the acromion and ease out again at the deltoid insertion.
    z += 1.76 * cap + 0.59 * step(z, 77, 94) * bell(y - 174, 15)
    z += cap * (0.75 - 0.82 * bell(x - 149 - 0.22 * (y - 191), 6.2))
    z += 3.48 * bell(y - 213, 20.2) * bell(x - 164, 17.7) * step(z, 83, 99)
    z -= step(z, 69, 87) * bell(y - 239, 17) * 0.89
    # Leave room for the rolled jersey edge. The tucked-in side is
    # hidden under the arm, the other side must run over the skin.
    x += 1.09 * bell(x - 109, 14) * bell(y - 196, 24) * step(z, 87, 75)
    x += 0.69 * bell(x - 126, 15) * bell(y - 143, 16) * step(z, 78, 59)
    x -= 1.18 * bell(x - 206, 11) * bell(y - 202, 8.1) * bell(z - 66, 8)
    # Take up the slack under the top of the shoulder strap.
    strap = step(y, 182, 149) * step(z, 48, 56) * step(z, 82, 65) * bell(x - 167, 40)
    y -= 1.64 * strap
    x += 0.71 * bell(x - 203, 12.1) * bell(y - 182, 15.26) * bell(z - 73, 11.02)
    # Deltopectoral groove and the upper margin of the biceps.
    x -= 1.03 * bell(x - 204, 9.4) * bell(y - 201, 8.45) * bell(z - 71, 5.31)
    x += 2.2 * bell(x - 201, 11.7) * bell(y - 196, 14.3) * bell(z - 84, 12)
    # Fill the hollow where the last shoulder ring turns into the
    # upper arm. Leave the longer crease on the biceps side visible.
    x += 1.79 * bell(x - 202, 8.1) * bell(y - 201.8, 7.11) * bell(z - 76.2, 5.12)
    # Back the lowest part of the front welt, where the edge curves
    # abruptly under the shoulder. Keep the far end inside the axilla.
    x += 1.88 * bell(x - 199, 7.7) * bell(y - 209.6, 4.29) * bell(z - 66.5, 7.7)


def shape_flexed_arm(x, y, z):
    """Carry the long head of triceps down to the bony outer elbow."""
    # Keep a narrow flat area over the olecranon.
    lateral = step(z, 74, 106)
    z += lateral * (2.19 * bell(y - 253, 30) + 2.84 * bell(y - 278, 24.1)) * bell(x - 168, 27)
    z -= lateral * 2.02 * bell(x - 217, 19) * bell(y - 291, 13)
    z += 1.64 * step(z, 88, 111) * bell(x - 193, 28) * bell(y - 303, 9.56)
    x -= 1.11 * bell(x - 149, 17) * bell(y - 283, 13.2) * step(z, 75, 95)
    y -= 1.71 * bell(y - 314, 10.5) * bell(x - 221, 21.7)
    y += 1.85 * bell(y - 307, 8.72) * bell(x - 250, 19.45)
    y += 1.32 * bell(y - 269, 7.7) * bell(x - 242, 22)
    y += 1.11 * bell(y - 297, 9.07) * bell(x - 261, 14.4)
    # Keep the biceps and triceps long. Their widest points sit at
    # different heights, and the outer head runs down past the elbow.
    rear_arm = step(x, 164, 136) * step(x, 107, 130) * step(z, 68, 80)
    x += rear_arm * (-3.02 * bell(y - 210, 20.3) + 1.73 * bell(y - 238, 18.0))
    # The underside of the posterior fold should stay just behind the
    # armhole as it rolls over the long head of the triceps.
    x -= 1.37 * bell(x - 129, 10.6) * bell(y - 220, 8.7) * bell(z - 78, 8.4)
    biceps = step(x, 172, 196) * step(x, 215, 202) * step(z, 65, 81)
    x += biceps * (3.72 * bell(y - 218, 21.8) - 1.51 * bell(y - 249, 17.8))
    z += (
        lateral
        * bell(x - 162, 33.7)
        * (3.58 * bell(y - 210, 20.1) - 0.68 * bell(y - 247, 25.4) - 0.54 * bell(y - 281, 21))
    )
    # The radius slopes up to the wrist. Let the ulna finish in a
    # distinct point below the elbow without a hard ridge across it.
    z += step(z, 78, 101) * bell(x - 189, 13) * bell(y - 287, 11.1) * 0.9
    x -= 1.08 * bell(x - 144, 11) * bell(y - 274, 21)
    y += bell(x - 158, 8.03) * bell(y - 302, 8) * 1.96
    x -= 0.84 * bell(x - 151, 10.17) * bell(y - 293, 6.94)
    y -= 3.1 * bell(x - 252, 28) * step(y, 248, 274)
    y -= 0.83 * bell(x - 257, 18) * step(y, 278, 296)
    # The elbow comes in against the ribs. Leave the grip fixed as
    # the forearm rolls over the thigh and the deltoid turns out.
    upper = step(y, 193, 244) * step(x, 241, 185)
    z += 1.57 * bell(y - 183, 23.1) * step(z, 78, 103)
    x -= 2.05 * bell(y - 178, 22.3) * step(z, 79, 108) * step(x, 195, 166)
    z -= upper * (1.76 + 0.69 * step(z, 76, 100))
    x += 1.52 * upper
    x += 1.76 * step(x, 172, 192) * bell(y - 235, 16.6) * step(z, 69, 85)
    z += 1.45 * step(z, 90, 112) * bell(x - 178, 24) * bell(y - 244, 17.2)
    y -= 2.83 * step(y, 249, 297) * step(x, 245, 176)
    # In flexion, the long head of triceps fans out from the elbow
    # towards the back of the shoulder. The inner contour clears the
    # rib cage while the elbow still bears against the trouser leg.
    sweep = step(x, 211, 164) * step(y, 220, 268) * step(y, 315, 277)
    z += 7.51 * sweep
    x += 8.8 * sweep
    # The ridge of the acromion catches the light above the rounded
    # cap. On its lower edge the biceps passes under the deltoid.
    outer_arm = step(z, 78, 102)
    x += 2.95 * bell(x - 195, 16.7) * bell(y - 197, 24) * step(z, 75, 91)
    z += 1.3 * outer_arm * bell(y - 189, 18.2)
    z -= 0.67 * outer_arm * bell(y - 213 - 0.22 * (x - 174), 8.6)
    x -= 0.46 * bell(y - 189, 21) * step(x, 162, 130) * step(z, 78, 91)
    x += 1.66 * step(z, 81, 98) * bell(y - 246, 17.8)
    z -= 1.05 * step(z, 90, 114) * bell(y - 252, 11.7)
    # Fan the triceps below the armhole, then taper it toward the
    # tendon at the back of the elbow. Keep the palm stationary.
    pad = step(z, 64, 79) * step(x, 157, 122) * bell(y - 195, 23.91)
    x -= 0.72 * pad
    z += 0.67 * pad
    z += 1.91 * outer_arm * bell(x - 158, 17.88) * bell(y - 229, 17.5)
    x += 2.37 * step(x, 168, 195) * step(z, 73, 87) * bell(y - 233, 18)
    x += 2.77 * step(x, 178, 143) * step(z, 78, 89) * bell(y - 254, 32)
    x += 2.89 * bell(y - 234, 19.9) * step(z, 73, 96)
    z -= 1.42 * bell(y - 229, 18.4) * step(z, 68, 102)
    # Carry the skin up against the curved inner lip of the binding
    # from the front of the strap to the fold beneath the triceps.
    x += 0.41 * bell(x - 203, 9) * bell(y - 165, 11.4) * bell(z - 60, 8)
    x += 0.47 * bell(x - 209, 8) * bell(y - 197, 8) * bell(z - 64, 6)
    z += 0.39 * bell(x - 131, 8) * bell(y - 222, 8) * bell(z - 79, 6.4)


def forelimb(side):
    # The sagittal section rolls through the crook of the elbow. Offsetting
    # the transverse vector towards the end turns the hand around the calf.
    stations = [
        (156, 138, 61, 8, 0, 9, 0, 0),
        (161, 145, 68, 28, 0, 24, 0, 0),
        (167, 157, 72, 35, 2, 29, 0, 0),
        (168, 175, 74, 39, 3, 32, 0, 0),
        (168, 192, 75, 37, 3, 32, 0, 0),
        (168, 207, 76, 34.3, 2, 31.8, 0, 0),
        (166.88, 219, 79, 32.63, 2, 30.98, 0, 0),
        (163.61, 235, 83, 32.5, 2, 29.85, 0, 0),
        (162.81, 250, 86, 30.5, 0, 28.87, 0, 0),
        (165.5, 264, 88.8, 24.5, -3.3, 25.25, 0, 0),
        (165.8, 277, 90.65, 22, -10, 23.4, 0, 0),
        (166.4, 285, 92.3, 19.6, -17.8, 22.1, 0, 0),
        (171.2, 289, 93, 12.47, -22.84, 22.2, 0.7, 0),
        (182, 291.6, 92.2, 1.1, -24.9, 22.3, 2, 0.8),
        (197, 291.9, 90.9, -3.5, -25.6, 22.9, 4, 0.3),
        (217, 290.4, 88.5, -3.5, -23.74, 21.32, 6, 0),
        (237, 287.73, 82, -3.4, -19.85, 18.5, 5.4, 0),
        (251, 284.8, 76.5, -2, -16.8, 15.71, 4, 0),
        (263.4, 283.55, 71.3, -1.4, -15.44, 14.7, 3, 0),
        (276, 283.35, 68.5, 0, -16.41, 12.3, 3.1, 0),
        (288, 282.6, 65.48, 1, -17.91, 9.45, 4, 0),
        (296.71, 282.07, 60.1, 2.7, -18.47, 7.09, 5.26, 0),
        (303, 281.63, 54.02, 3.14, -15.62, 4.51, 5.13, 0),
        (307.44, 281.53, 51, 1.87, -10, 1.13, 2.2, 0),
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
    d += 3.77 * lobe(7.45, 2.36, 2.28 + 0.09 * (t - 7), 0.69)
    d -= 1.17 * lobe(7.3, 1.46, 0.93 - 0.09 * (t - 7), 0.20)
    d += 1.93 * lobe(8.04, 1.95, 1.23, 0.44)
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
    # Both creases cross the angle seam at the inside of the elbow.
    # Keep the longitudinal coordinate continuous on that side.
    d -= 0.57 * lobe(10.81 + 1.21 * arc(a), 0.13, 0.03, 0.57)
    d -= 0.55 * lobe(10.46 + 1.05 * arc(a), 0.10, 0.22, 0.43)
    d += 1.4 * lobe(11.94, 0.92, 1.5, 0.59)
    d += 1.7 * lobe(11.3, 0.61, 2.7, 0.38)
    d += 1.97 * lobe(7.6, 1.63, 1.54, 0.48)
    d -= 1.46 * lobe(8.85, 1.05, 0.92 - 0.25 * (t - 8), 0.25)
    d -= 0.84 * lobe(8.5, 1.61, 1.84 + 0.18 * (t - 8), 0.25)
    normal = unit(np.cross(np.gradient(p, axis=0), np.roll(p, -1, 1) - np.roll(p, 1, 1)))
    d *= 0.702 - 0.34 * step(t, 8.3, 11.5) * step(t, 18.0, 15.75)
    p += d[..., None] * normal
    # Sweep along the radius onto the thumb pad and gather at the knuckles.
    p[..., 1] -= 0.35 * bell(t - 21, 1.48) * bell(arc(a - 2.5), 1.12)
    p[..., 2] += 0.97 * bell(t - 21.32, 0.9) * bell(arc(a - 2.5), 0.78)
    p[..., 2] += 1.34 * bell(t - 20.54, 1.32) * bell(arc(a - 1.65), 0.97)
    # Turn the radius around the thigh. Flatten the soft tissue on
    # the underside of the forearm where it bears on the folded leg.
    roll = bell(t - 14.46, 2.54)
    p[..., 0] += 1.65 * roll + 2.1 * bell(t - 11.0, 2.13)
    p[..., 2] += (4.33 + 3.2 * step(-sin(a), 0, 1)) * roll
    p[..., 1] -= 3.47 * bell(t - 12.74, 2.05) - 1.95 * bell(t - 16.7, 1.6)
    p[..., 1] += 0.71 * roll * step(-cos(a), 0.25, 1)
    p[..., 1] += (0.72 * bell(t - 15.96, 1.34) + 0.3 * bell(t - 11.7, 0.7)) * step(-cos(a), -0.19, 0.92)
    bone = bell(t - 11.61, 0.72) * step(-cos(a), 0.15, 0.91)
    p[..., 0] -= 1.93 * bone
    p[..., 1] += 0.73 * bone
    p[..., 0] -= 1.56 * bell(t - 8.24, 1.54)
    p[..., 0] += 3.47 * bell(t - 8.37, 1.64) * step(cos(a), -0.17, 0.77)
    p[..., 2] += 1.9 * bell(t - 15.85, 1.55) * sin(a)
    # The right wrist sits just below the left. Carry the change all
    # the way back to the elbow so there is no step at the wrist.
    p[..., 1] -= (2.28 + side * 0.85) * step(t, 13.2, 20.1)
    p[..., 0] += side * 0.61 * step(t, 13.2, 20.8)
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


def phalanx(calf, rays, side, pad=False):
    b, y, h, w, inset = spline(rays, 4).T
    # Roll the far wrist around the shin, with more rotation as we approach
    # the fingertips. Each hand finds its own pressure points on the cloth.
    y -= side * (1.36 + 0.72 * step(b, 50, -24))
    y -= 2.72 - side * 0.6
    b -= (0.85 + side * 0.82) * step(b, 106, 47)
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
    if not pad:
        return section(line, outward * h[:, None], across * w[:, None], ring, 0.94)
    # The ends have a broad, compliant contact patch on the inside,
    # and a shallower arch where the nail sits on the other side.
    row = np.arange(len(line))[:, None] / 4
    distal = step(row, 11, 14.6) * step(row, 18, 16.4)
    depth = cos(ring)
    power = 0.97 - distal * (0.14 + 0.21 * step(depth, 0.1, -0.88))
    return section(line, outward * h[:, None], across * w[:, None], ring, power)


def digits(calf, side):
    # The web between the thumb and index finger slopes into the palm.
    # Start inside the wrist, then fan out towards the first knuckle.
    yield phalanx(
        calf,
        [
            (106, 280, 3, 6, 10),
            (93, 277, 7, 9, 11),
            (82, 276.1, 8.61, 10.9, 10.52),
            (65, 272.6, 8.81, 10.2, 10.36),
            (55, 270.8, 8.75, 10.8, 10.43),
            (43, 268.7, 7.48, 7.83, 10.54),
            (33, 267.33, 6.33, 6.31, 9.34),
            (21, 264.2 - 1.2 * side, 4.59, 4.91, 7.82),
            (14, 264.46 - 1.22 * side, 3.73, 4.11, 7.36),
            (9, 265.09 - 1.08 * side, 2.86, 2.9, 6.94),
            (5, 266.17 - 0.57 * side, 1.36, 1.45, 6.27),
        ],
        side,
    )
    # Surface of the palm under the knuckles. Taper the two corners
    # where the thenar and hypothenar pads meet the folded fingers.
    yield phalanx(
        calf,
        [
            (90, 282.3, 5.9, 10, 10.4),
            (72, 281.97, 8.83, 16.52, 10.21),
            (54, 282.4, 9.27, 18.62, 10.27),
            (39, 282.8, 8.47, 17.89, 9.87),
            (29, 282.6, 7.33, 16.43, 8.22),
            (22, 282.34, 6.13, 15.36, 7.44),
            (13, 282, 5.1, 12.6, 6.67),
            (9, 282, 2.6, 7.3, 6.32),
            (6, 281.2, 1, 3, 6.16),
        ],
        side,
    )
    for j in range(4):
        yield finger(calf, j, side)
    yield thumb(calf, side)


def finger(calf, j, side):
    """Sweep each ray around the shin. The knuckles fall on an arc.
    Independent lengths let the finger pads fan out as the hand closes.
    """
    # Index through little finger. Angles on the shin locate the base
    # knuckles, both interphalangeal joints, and the end of the pad.
    mcp, pip, dip, end, root, high, mid, tip, size = [
        (44.26, 11.1, -17.29, -49.53, 269.66, 269.94, 268.55, 267.12, 1.028),
        (35.94, 2.62, -26.12, -51.58, 279.36, 279.91, 277.97, 276.43, 1.052),
        (39.45, 8.86, -20.04, -47.19, 289.33, 290.24, 287.95, 285.96, 0.994),
        (49.6, 19.85, -11.63, -38.42, 297.92, 299.62, 297.39, 294.39, 0.914),
    ][j]
    pip += side * (2.62, 1.97, -0.29, -1.2)[j]
    dip += side * (1.85, 0.79, -0.76, -1.15)[j]
    end += side * (1.43, 0.67, -0.93, -2.3)[j]
    tip += side * (0.48, -0.14, -0.41, -0.32)[j]
    # angle, height, depth across the pad, breadth, standoff
    path = [
        (83, root + 0.55, 4.21, 5.33, 10.91),
        (mcp + 22, root + 0.38, 5.79, 6.26, 11.77),
        (mcp + 11, root, 6.48, 6.5, 12.11),
        (mcp + 3, root + 0.09, 7.08, 6.14, 12.46),
        (mcp - 2, root + 0.29, 6.89, 5.51, 11.86),
        (mcp - 11, 0.63 * root + 0.37 * high, 6.01, 5.08, 10.07),
        (pip + 8, 0.27 * root + 0.73 * high, 5.39, 4.96, 8.21),
        (pip + 3.87, high - 0.22, 5.55, 5.0, 7.89),
        (pip, high, 5.69, 5.13, 7.47),
        (pip - 3.5, high - 0.05, 5.35, 5.0, 6.84),
        ((pip + dip) / 2, 0.54 * high + 0.46 * mid, 4.77, 4.56, 4.85),
        (dip + 5.1, mid + 0.62, 4.86, 4.6, 4.78),
        (dip, mid, 5.02, 4.63, 4.97),
        (dip - 4.43, mid - 0.48, 4.61, 4.52, 4.32),
        (end + 13, mid * 0.33 + tip * 0.67, 4.27, 4.25, 3.82),
        (end + 8, tip + 0.17, 4.34, 4.1, 3.72),
        (end + 5.1, tip + 0.04, 4.01, 3.91, 3.82),
        (end + 2.62, tip, 3.35, 3.32, 3.93),
        (end + 0.74, tip + 0.06, 1.89, 1.97, 4.05),
        (end, tip + 0.1, 0.5, 0.59, 4.02),
    ]
    rows = []
    for a, y, h, w, r in path:
        s = 1 + (size - 1) * step(a, 66, 31)
        lift = bell(a - mcp, 15) * (0.63, 0.54, 0.47, 0.34)[j]
        # Roll the line of knuckles around the shin. The middle finger
        # carries the grip and the shorter fingers turn in below it.
        lift += (0.04, 0.74, 0.38, -0.51)[j] * bell(a - 42, 16)
        # Compress the sides of the middle phalanges against their
        # neighbours. Leave the rounded pad and nail bed broad.
        coverage = 1.054 - 0.082 * bell(a - 9, 14.4) + 0.004 * bell(a + 17, 10)
        h += 0.14 * bell(a + 30, 11)
        lift += 0.31 * bell(a - pip, 7.1)
        # The metacarpals converge into a much narrower wrist.
        fan = step(a, 45, 82)
        y += (281.6 - root) * 0.32 * fan
        # Roll the fifth metacarpal toward the palm. The outside
        # edge of a closed grip curves inward below the ring finger.
        if j == 3:
            tuck = bell(a - 48, 19.31)
            y -= 1.11 * tuck
            lift -= 0.91 * tuck
            w -= 0.4 * tuck
        rows.append((a, y, h * s, w * s * coverage, r * s + lift))
    rings = phalanx(calf, rows, side, pad=True)
    return joints(rings, [8, 12], 1.61)


def joints(p, pivots, mark):
    # Skin compression on both sides of each hinge. Keep the crease
    # markings shallow and off the palm side of the contact pads.
    row = np.arange(len(p))[:, None] / 4
    a = np.arange(p.shape[1])[None, :] * 2 * pi / p.shape[1]
    d = np.zeros(p.shape[:2])
    for i, pivot in enumerate(pivots):
        v = row - pivot + 0.37 * cos(a) - 0.15 * sin(a)
        d += (
            mark
            * (1 - 0.23 * i)
            * (
                -0.38 * bell(v - 0.11, 0.279)
                + 0.115 * bell(v - 0.46, 0.174)
                - 0.19 * bell(v - 0.72, 0.19)
                - 0.16 * bell(v + 0.57, 0.209)
            )
        )
    outward = unit(p - p.mean(axis=1, keepdims=True))
    return p + outward * (d * step(cos(a), -0.19, 0.6))[..., None]


def thumb(calf, side):
    # Oppose the thumb. A broad basal joint passes into a narrower
    # proximal segment, then the joint bends back onto a flat pad.
    rays = [
        (106, 281, 3, 6, 10.3),
        (91, 277.2, 6.43, 9.22, 10.19),
        (79, 273.4, 6.73, 9.4, 10.8),
        (70.3, 271.11, 7.53, 9.25, 10.1),
        (62, 266.84, 7.57, 8.89, 10.37),
        (54, 263.43, 7.11, 8.02, 10.2),
        (45.6, 260.43, 6.96, 7.35, 10.21),
        (38, 258.54, 6.52, 6.62, 9.23),
        (30, 255.62, 5.78, 5.71, 8.09),
        (24.3, 254.58, 5.74, 5.49, 8.21),
        (19, 253.86, 6.05, 6.03, 8.53),
        (14.8, 254.46, 5.61, 5.67, 7.61),
        (9.3, 255.61, 5.02, 4.98, 5.97),
        (4.3, 256.58, 5.18, 5.06, 4.82),
        (-1.1, 256.72, 5.13, 4.83, 4.42),
        (-5.1, 256.61, 4.94, 4.69, 4.28),
        (-8.1, 256.46, 4.32, 4.28, 4.51),
        (-10.6, 256.3, 2.91, 3.07, 4.74),
        (-12.23, 256.06, 0.87, 0.94, 4.81),
    ]
    for i, (a, y, h, w, r) in enumerate(rays):
        curl = side * step(a, 58, 0)
        reach = step(a, 57, 17) * (1 if side > 0 else 0)
        rays[i] = (
            a + curl * 2.97 - 5.23 * reach,
            y + 0.26 * curl - 0.95 * step(a, 39, 12) + 1.18 * reach,
            h,
            w,
            r - 1.28 * bell(a - 23, 15) * reach,
        )
    rings = phalanx(calf, rays, side, pad=True)
    return joints(rings, [10], 1.25)


def nail(rings, thumb, side, *, extended=False):
    """A shallow inset nail following the rounded end of each finger."""
    u = np.linspace(-1.0, 1.0, 22)[:, None]
    v = np.linspace(-1.0, 1.0, 16)[None, :]
    half_width = np.maximum(0.03, 1.0 - u**4) ** 0.32
    start, end = (12.23, 16.51) if thumb else (13.94, 17.39)
    row = 4 * (0.5 * (start + end) + u * 0.5 * (end - start))
    a = (v * half_width * (0.83 if thumb else 0.77)) - (0.61 + 0.12 * u if thumb else 0.115)
    if extended and thumb:
        a = 0.63 * v * half_width + 0.66
    col = a * rings.shape[1] / (2 * pi)
    i = np.floor(row).astype(int)
    j = np.floor(col).astype(int) % rings.shape[1]
    f, g = (row - i)[..., None], (col % 1)[..., None]

    def point(k):
        return rings[k, j] * (1 - g) + rings[k, (j + 1) % rings.shape[1]] * g

    centre = (1 - f) * rings[i].mean(axis=-2) + f * rings[i + 1].mean(axis=-2)
    p = (1 - f) * point(i) + f * point(i + 1)
    out = unit(p - centre)
    relief = 0.078 - 0.32 * (u**8 + v**8) + 0.031 * bell(u - 0.64, 0.12)
    patch = p + out * relief[..., None]
    obj = surface('Thumbnail' if thumb else 'Nail', patch, 'Nail', 'Arms', sub=1, closed=False, caps=False)
    tone = obj.data.attributes.new('Nail tip', 'FLOAT', 'POINT')
    edge = 0.39 * step(u + 0.13 * v**2, 0.56, 0.92)
    tone.data.foreach_set('value', edge.astype(np.float32).ravel())
    thickness = obj.modifiers.new('Nail bed', 'SOLIDIFY')
    thickness.thickness = 0.00029 if extended else 0.00066
    thickness.offset = -1
    if np.dot(obj.data.polygons[len(obj.data.polygons) // 2].normal, out[11, 8][[0, 2, 1]] * [1, 1, -1]) < 0:
        obj.data.flip_normals()
    obj.scale.y = side


def label_pads(arm, digits):
    """Keep the point of purchase of each fingertip in the editable scene.

    Sample the underside of the distal phalanx, then identify the same
    patch of skin after all the parts have been joined and remeshed.
    """
    xyz = read(arm.data, 'co')
    for name, rings in zip(('Index', 'Middle', 'Ring', 'Little', 'Thumb'), digits, strict=True):
        center = world(rings[14 * 4, rings.shape[1] // 2])
        indices = np.flatnonzero(np.linalg.norm(xyz - center, axis=1) < 0.008)
        group = arm.vertex_groups.new(name=f'{name} pad')
        group.add(indices.tolist(), 1.0, 'REPLACE')


def arm_sculpt(block, calf, side):
    # Work in one outward-facing local frame. Contact is solved here,
    # before the object transform places this arm on the correct side.
    parts = [surface('Arm', forelimb(side), 'Skin', 'Arms', 0)]
    hand = list(digits(calf, side))
    parts.extend(surface('Finger', digit, 'Skin', 'Arms', 0) for digit in hand)
    arm = fuse('Arm and hand', parts, 0.78 if block else 0.385, 10)
    if not block:
        anatomy(arm, hand[2:])
        label_pads(arm, hand[2:])
        polish = arm.modifiers.new('Finish the clay', 'SMOOTH')
        polish.factor = 0.57
        polish.iterations = 4
        for i, digit in enumerate(hand[2:]):
            nail(digit, i == 4, side)
    arm.scale.y = side
    return arm
