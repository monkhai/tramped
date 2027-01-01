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
    insertion = rows - 0.94 * bell(arc(ax - 1.52), 0.87)
    blend = step(rows, 1.37, 3.08) * step(insertion, 9.04, 4.25) * step(z, 66, 87)
    distance = np.linalg.norm(d, axis=-1)
    extra = 1.0 + 0.042 * bell(arc(ax - 1.05), 0.76) * bell(rows - 5.4, 2.15)
    p += (p - origin) * ((extra / np.maximum(distance, 0.05) - 1) * blend)[..., None]
    # Retain the padded rear of the shoulder where it emerges from the
    # binding. It disappears behind the triceps as the arm folds forward.
    pad = step(p[..., 0], 151, 126) * step(z, 68, 79) * bell(p[..., 1] - 193, 19) * step(rows, 1.6, 3)
    p[..., 0] -= 2.51 * pad
    z += 1.17 * pad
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
    # Sweep the deltoid obliquely down to its insertion. The back edge
    # clears the triceps higher than the fibres on the front of the arm.
    cap = step(z, 74, 99) * bell(y - 188, 30)
    z += 1.74 * cap + 0.59 * step(z, 77, 94) * bell(y - 174, 15)
    insertion = x - 166 - 0.43 * (y - 209)
    z += 4.29 * bell(y - 217, 24) * bell(insertion, 13.7) * step(z, 83, 99)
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
    z += lateral * 1.88 * bell(y - 260, 34) * bell(x - 168, 27)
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
    x += biceps * (1.45 * bell(y - 216, 21.8) - 1.3 * bell(y - 247, 19))
    z += lateral * bell(x - 166, 30.5) * 1.74 * bell(y - 214, 22)
    # The radius slopes up to the wrist. Let the ulna finish in a
    # distinct point below the elbow without a hard ridge across it.
    y += bell(x - 158, 12) * bell(y - 302, 11) * 1.1
    y -= 3.1 * bell(x - 252, 28) * step(y, 248, 274)
    y -= 0.83 * bell(x - 257, 18) * step(y, 278, 296)
    # The elbow comes in against the ribs. Leave the grip fixed as
    # the forearm rolls over the thigh and the deltoid turns out.
    upper = step(y, 193, 244) * step(x, 241, 185)
    z += 1.57 * bell(y - 183, 23.1) * step(z, 78, 103)
    x -= 2.05 * bell(y - 178, 22.3) * step(z, 79, 108) * step(x, 195, 166)
    z -= upper * (1.76 + 0.69 * step(z, 76, 100))
    x += 1.52 * upper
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
    x += 1.59 * bell(x - 195, 17.5) * bell(y - 193, 24) * step(z, 75, 91)
    z += 0.83 * outer_arm * bell(y - 184, 22)
    # Fan the triceps below the armhole, then taper it toward the
    # tendon at the back of the elbow. Keep the palm stationary.
    x += 2.77 * step(x, 178, 143) * step(z, 78, 89) * bell(y - 254, 32)
    x += 2.16 * bell(y - 237, 23) * step(z, 79, 96)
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
    d += 2.9 * lobe(7, 2.1, 0.12 + 0.08 * (t - 7), 0.65)
    d += 3.2 * lobe(7.36, 2.54, 2.28 + 0.09 * (t - 7), 0.69)
    d += 1.96 * lobe(8.1, 2.2, 1.35 - 0.13 * (t - 8), 0.61)
    d += 1.43 * lobe(9, 1.6, 2.9, 0.48)
    # The long extensors run past the elbow and spiral towards the
    # back of the hand. Let the change of plane separate the bellies.
    d += 1.41 * lobe(11.3, 1.06, 2.85, 0.59)
    d += 2.56 * lobe(12.94, 2.34, 0.55 + 0.11 * (t - 14), 0.6)
    d += 2.07 * lobe(13.8, 2.69, 1.42 + 0.18 * (t - 14), 0.51)
    d += 1.31 * lobe(14.6, 2.17, 2.38 + 0.21 * (t - 14), 0.54)
    d += 0.72 * lobe(18.12, 0.81, 2.24, 0.52)
    d += 0.64 * lobe(18.2, 0.74, 0.2, 0.56)
    # Long extensor tendons fan across the back of the hand.
    for j in range(4):
        v = 1.54 + (0.46 + 0.08 * (t - 21)) * (j - 1.5)
        d += 0.38 * lobe(20.6, 2.5, v, 0.13)
    # Both creases cross the angle seam at the inside of the elbow.
    # Keep the longitudinal coordinate continuous on that side.
    d -= 0.57 * lobe(10.81 + 1.21 * arc(a), 0.13, 0.03, 0.57)
    d -= 0.55 * lobe(10.46 + 1.05 * arc(a), 0.10, 0.22, 0.43)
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
    bone = bell(t - 11.61, 0.92) * step(-cos(a), 0.15, 0.91)
    p[..., 0] -= 1.31 * bone
    p[..., 1] += 0.59 * bone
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


def phalanx(calf, rays, side, *, digit=None):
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
    if digit is None:
        return section(line, outward * h[:, None], across * w[:, None], ring, 0.94)
    # The ends have a broad, compliant contact patch on the inside,
    # and a shallower arch where the nail sits on the other side.
    row = np.arange(len(line))[:, None] / 4
    distal = step(row, 11, 14.6) * step(row, 18, 16.4)
    depth = cos(ring)
    power = 0.97 - distal * (0.14 + 0.21 * step(depth, 0.1, -0.88))
    # Compress the flanks of each bent finger against its neighbours.
    # Leave the inside of the grip and the rounded ends undisturbed.
    power -= 0.11 * step(row, 4, 7) * step(row, 13, 10) * step(depth, -0.76, 0.05)
    rings = section(line, outward * h[:, None], across * w[:, None], ring, power)
    # Plane the shafts between the bony heads before the voxel polish.
    # Narrow their exposed shoulders, keeping the loaded underside fixed.
    if digit == 'thumb':
        shaft = 0.82 * bell(row - 8.12, 1.18) + 0.53 * bell(row - 11.88, 0.93)
        head = bell(row - 9.91, 0.97)
        roll = -0.56
    else:
        shaft = bell(row - 5.63, 1.54) + 0.79 * bell(row - 10.14, 1.04) + 0.5 * bell(row - 13.3, 0.88)
        head = 1.45 * bell(row - 3.43, 0.93) + bell(row - 7.84, 1.04) + 0.69 * bell(row - 11.84, 0.8)
        roll = -0.09
    rings -= across[:, None] * (0.55 * shaft * sin(ring) * step(depth, -0.25, 0.52))[..., None]
    rings += outward[:, None] * ((0.39 * head - 0.81 * shaft) * step(depth, 0, 1))[..., None]
    # Flatten the nail seat in the plane of the rotated distal phalanx.
    seat = step(row, 12.6, 14.2) * step(row, 17.6, 16.1) * step(cos(ring - roll), 0.59, 1)
    return rings - (outward * cos(roll) + across * sin(roll))[:, None] * (0.26 * seat)[..., None]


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
            (43, 268.4, 7.68, 8.47, 10.54),
            (33, 266.69, 6.64, 7.17, 9.34),
            (22, 263.83 - 0.61 * side, 5.14, 5.58, 7.82),
            (15, 263.25 - 0.66 * side, 4.09, 4.62, 7.36),
            (9, 264.26 - 0.5 * side, 3.02, 3.41, 6.94),
            (4, 266.17 - 0.29 * side, 1.36, 1.45, 6.27),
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
        (44.26, 11.6, -16.71, -45.42, 269.66, 270.13, 268.17, 266.43, 1.012),
        (35.94, 2.62, -26.12, -51.58, 279.36, 280.08, 277.88, 276.43, 1.052),
        (39.45, 8.86, -20.04, -46.27, 289.33, 290.22, 288.26, 285.56, 0.994),
        (49.6, 19.85, -10.45, -36.72, 297.92, 299.32, 297.37, 293.78, 0.914),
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
        # Gather the index against the middle finger across the front of
        # the shin. The pressure eases off before the pads turn inwards.
        squeeze = step(a, 36, 13) * step(a, -22, -5)
        y += (0.39, -0.08, -0.11, -0.18)[j] * squeeze
        coverage = 1.054 - 0.082 * bell(a - 9, 14.4) + 0.036 * squeeze
        h += 0.14 * bell(a + 30, 11)
        lift += (0.55, 0.81, 0.43, 0.3)[j] * bell(a - pip, 7.6)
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
    rings = phalanx(calf, rows, side, digit='finger')
    return joints(rings, [8, 12], (1.11, 1.26, 1.05, 0.88)[j])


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
        (45.6, 260.65, 7.12, 7.67, 10.21),
        (38, 258.27, 6.68, 6.96, 9.23),
        (30, 255.76, 6.02, 6.02, 8.41),
        (24.3, 254.55, 5.93, 5.8, 8.31),
        (19, 254.16, 6.05, 5.92, 8.25),
        (14.8, 254.56, 5.67, 5.63, 7.41),
        (9.3, 255.61, 5.02, 4.98, 5.97),
        (4.3, 256.58, 5.18, 5.06, 4.82),
        (-1.1, 256.72, 5.13, 4.83, 4.42),
        (-5.1, 256.61, 4.94, 4.69, 4.28),
        (-8.1, 256.46, 4.32, 4.28, 4.51),
        (-10.6, 256.3, 2.91, 3.07, 4.74),
        (-12.23, 256.06, 0.87, 0.94, 4.81),
    ]
    for i, (a, y, h, w, r) in enumerate(rays):
        # One hand reaches a little further around its shin. Let the
        # other turn down sooner, with both pads settling onto the cloth.
        curl = step(a, 51, -4)
        reach = step(a, 57, 17) * (1 if side > 0 else 0)
        rays[i] = (
            a + (0.38 - 1.92 * side) * curl,
            y + (0.64 + 0.39 * side) * curl + 0.74 * reach,
            h,
            w,
            r - 0.86 * bell(a - 23, 15) * reach,
        )
    rings = phalanx(calf, rays, side, digit='thumb')
    # Flex the tip towards the index about the loaded pad. Measure the
    # depth in each section so the nail follows the curl all the way to
    # its free edge while the skin bearing on the shin remains fixed.
    row = np.arange(len(rings))[:, None] / 4
    offset = rings - rings.mean(axis=1, keepdims=True)
    depth = np.sum(offset * unit(offset[:, :1]), axis=-1)
    bend = (1.46 - 0.24 * side) * step(row, 11.6, 18) - 0.42 * bell(row - 10.5, 2.15)
    rings[..., 1] += bend * step(depth, -3.2, 0.7)
    return joints(rings, [10], 1.13)


def nail(rings, thumb, side, *, extended=False):
    """A shallow inset nail following the rounded end of each finger."""
    u = np.linspace(-1.0, 1.0, 22)[:, None]
    v = np.linspace(-1.0, 1.0, 16)[None, :]
    # The two hand sculpts roll their thumbnails in opposite directions.
    # Follow the crown of the actual bent ray, including the pike's wrap.
    if extended:
        roll = 0.66 if thumb else 0.0
    else:
        roll = -0.56 if thumb else -0.09
    crown = rings[:, round(roll * rings.shape[1] / (2 * pi))]
    length = np.r_[0, np.cumsum(np.linalg.norm(np.diff(crown, axis=0), axis=1))]
    # Measure back from the fingertip in pad radii. Round the cuticle
    # towards the tip where it meets the lateral folds.
    quarter = rings.shape[1] // 4
    radius = 0.5 * np.linalg.norm(rings[14 * 4, quarter] - rings[14 * 4, -quarter])
    back = radius * (1.48 - 0.86 * u + (0.16 * u - 0.06) * v**2)
    row = np.interp(length[-1] - back, length, np.arange(len(length)))
    if thumb and not extended:
        roll -= 0.09 * u
    width = 0.70 if extended and thumb else 0.79
    a = width * v * (1 + 0.07 * u) + roll
    col = a * rings.shape[1] / (2 * pi)
    i = np.floor(row).astype(int)
    j = np.floor(col).astype(int) % rings.shape[1]
    f, g = (row - i)[..., None], (col % 1)[..., None]

    def point(k):
        return rings[k, j] * (1 - g) + rings[k, (j + 1) % rings.shape[1]] * g

    centre = (1 - f) * rings[i].mean(axis=-2) + f * rings[i + 1].mean(axis=-2)
    p = (1 - f) * point(i) + f * point(i + 1)
    out = unit(p - centre)
    height = 0.078 if extended else 0.096
    relief = height - 0.3 * (u**4 + v**4 + 0.3 * (u * v) ** 2) + 0.032 * bell(u - 0.61, 0.16)
    edge = 0.56 * step(u + 0.12 * v**2, 0.47, 0.77) + 0.12 * bell(u + 0.63, 0.18) * bell(v, 0.57)
    patch = p + out * relief[..., None]
    obj = surface('Thumbnail' if thumb else 'Nail', patch, 'Nail', 'Arms', sub=1, closed=False, caps=False)
    tone = obj.data.attributes.new('Nail tip', 'FLOAT', 'POINT')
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
