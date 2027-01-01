"""Tapered clay strokes on the voxel-polished arms.

All marks displace vertices of the finished surface in object space. Coordinates
on a drawing plane describe the stroke, just like a fixed-view sculpting brush.
The camera and the shading graph never participate in the deformation.
"""

from itertools import pairwise

import numpy as np
from forms import bell, cos, drawing, pi, sin, spline, step, unit, world


def read(mesh, field):
    a = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get(field, a)
    return a.reshape((-1, 3)).astype(float)


class Clay:
    def __init__(self, obj, side):
        self.mesh = obj.data
        self.sign = np.array([1, -1, side])
        self.p = drawing(read(self.mesh, 'co'), side)
        self.normals = read(self.mesh, 'normal')[:, [0, 2, 1]] * self.sign
        self.d = np.zeros(len(self.p))
        self.flush = np.zeros(len(self.p))

    def view(self, angle, cx=575, pivot=200, roll=0):
        a = angle * pi / 180
        x, y, z = self.p.T
        self.u = cx + (x - pivot) * cos(a) - z * sin(a)
        self.v = y + roll * (x - pivot)
        self.strength = step(self.normals @ [sin(a), 0, cos(a)], 0.06, 0.71)

    def clay(self, depth, x, y, width, height, tone=0):
        mask = self.strength * bell(self.u - x, width) * bell(self.v - y, height)
        self.d += depth * mask
        self.flush += tone * mask

    def stroke(self, amount, width, path, tint=0, falloff=0.22):
        p = spline(path, 4)
        u, v = self.u, self.v
        reach = width * 2.6
        select = (
            (u > p[:, 0].min() - reach)
            & (u < p[:, 0].max() + reach)
            & (v > p[:, 1].min() - reach)
            & (v < p[:, 1].max() + reach)
            & (self.strength > 0)
        )
        (i,) = np.nonzero(select)
        u, v = u[i], v[i]
        value = np.zeros(len(i))
        for k, ((x, y), (x1, y1)) in enumerate(pairwise(p)):
            dx, dy = x1 - x, y1 - y
            t = np.clip(((u - x) * dx + (v - y) * dy) / (dx * dx + dy * dy + 1e-8), 0, 1)
            dist = (u - x - t * dx) ** 2 + (v - y - t * dy) ** 2
            s = (k + t) / (len(p) - 1)
            tail = step(s, 0, falloff) * step(s, 1, 1 - falloff)
            r = width * (0.58 + 0.42 * tail)
            value = np.maximum(value, tail * np.exp(-dist / (r * r)))
        value *= self.strength[i]
        self.d[i] += amount * value
        self.flush[i] += tint * value

    def apply(self):
        # Keep the strokes off the opposing walls inside the axilla and
        # the crease of the flexed elbow. Preserve their remeshed clearance.
        x, y, z = self.p.T
        axilla = step(z, 88, 77) * step(y, 163, 187) * step(y, 239, 217)
        elbow = bell(x - 188, 18.13) * bell(y - 270, 8.67)
        self.d *= (1 - axilla) * (1 - 0.89 * elbow) * (1 - 0.81 * step(x, 307, 318))
        displaced = self.p + self.normals * self.d[:, None]
        xyz = world(displaced * [1, 1, self.sign[2]])
        self.mesh.vertices.foreach_set('co', xyz.astype(np.float32).ravel())
        attr = self.mesh.attributes.new('Blood flow', 'FLOAT', 'POINT')
        attr.data.foreach_set('value', np.clip(self.flush, 0, 1).astype(np.float32))
        self.mesh.update()


def relax(mesh, xyz, weight, polish, passes=(76, 175)):
    """Diffuse the voxel join locally, keeping the perimeter fixed."""
    selected = weight > 0.001
    links = np.empty(len(mesh.edges) * 2, np.int32)
    mesh.edges.foreach_get('vertices', links)
    first, second = links.reshape(-1, 2).T
    keep = selected[first] | selected[second]
    indices, local = np.unique(np.stack((first[keep], second[keep])), return_inverse=True)
    first, second = local.reshape((2, -1))
    end = np.r_[first, second]
    start = np.r_[second, first]
    amount = 0.91 * weight[indices, None]
    extra = 0.91 * polish[indices, None]
    degree = np.bincount(end)[:, None]
    p = xyz[indices]
    for iterations, blend in zip(passes, (amount, extra), strict=True):
        for _ in range(iterations):
            q = np.stack([np.bincount(end, row) for row in p[start].T], axis=1)
            p += blend * (q / degree - p)
    xyz[indices] = p


def settle_joins(arm):
    """Smooth the wrist, knuckles, elbow and shoulder after remeshing.
    Keep the finger pads and binding clear of the smoothing pass."""
    mesh = arm.data
    xyz = drawing(read(mesh, 'co'))
    x, y, z = xyz.T
    a = np.degrees(np.arctan2(z - 27.9 + 0.064 * (y - 276), x - 279 + 0.17 * (y - 276)))
    radius = np.hypot(z - 27.9 + 0.064 * (y - 276), x - 279 + 0.17 * (y - 276))
    weight = step(x, 231, 256) * step(a, 7, 40) * step(a, 132, 108) * step(radius, 32, 42)
    weight *= step(y, 245, 261)
    front = step(x, 187, 196) * bell(y - 201, 12.07) * bell(z - 75, 8.19)
    # Blend the outer elbow into the brachioradialis. Exclude the
    # inner elbow so that the crease stays closed and retains its depth.
    side = step(z, 88, 106)
    flex = step(x, 127, 153) * step(x, 225, 204) * bell(y - 282, 23) * side
    # Blend the underside of the wrist into the hand without affecting
    # the compression surface or the extensor tendons on the far side.
    wrist = bell(x - 252, 21.68) * bell(y - 291, 12.4) * step(z, 69, 80)
    # Smooth the insertion while preserving the crease against the chest.
    shoulder = step(z, 78, 96) * bell(y - 208 - 0.17 * (x - 171), 19.5)
    # Open the exposed rear fold where the shoulder turns back on itself.
    # Stop above the bottom of the armhole and inside its back edge.
    fold = step(x, 118, 125) * step(y, 168, 186) * step(y, 214, 199)
    fold *= bell(x - 130 - 0.18 * (y - 193), 9.4) * bell(z - 76, 11)
    # Smooth the remesh ridges along the top of the deltoid, clear of the strap.
    cap = 0.16 * step(z, 62, 75) * bell(y - 145, 16) * step(x, 218, 200)
    shoulder = np.maximum.reduce([shoulder, fold, cap])
    weight = np.maximum.reduce([weight, front, flex, wrist, shoulder])
    relax(mesh, xyz, weight, np.maximum.reduce([front, wrist, shoulder]))
    # Shape the arm after smoothing to preserve the grip and inner elbow.
    round_arm(x, y, z)
    mesh.vertices.foreach_set('co', world(xyz).astype(np.float32).ravel())
    mesh.update()


def round_arm(x, y, z):
    """Set the arm silhouette after joining, away from cloth and pad contacts."""
    rear = step(z, 74, 91) * bell(x - 124, 15) * bell(y - 188, 16)
    x += 1.32 * rear
    z -= 0.76 * rear
    # Leave the inside of the upper arm fixed against the jersey. The
    # outer fibres descend obliquely into the narrower flexed arm.
    outside = step(z, 80, 99)
    belly = step(y, 184, 219) * step(y, 277, 246) * step(x, 216, 195)
    # In flexion the biceps clears the front of the shoulder before
    # rounding forward again. The triceps peaks a little higher.
    taper = 0.116 + 0.053 * bell(y - 215, 12) - 0.051 * bell(y - 238, 14)
    x -= taper * (x - 165) * belly * step(z, 78, 92)
    crown = bell(y - 179 - 0.16 * (x - 171), 28)
    z -= outside * (3.96 * belly + 2.75 * crown)
    # Ease the outside corner of the elbow into the long ulnar border.
    # The inner contour continues to bear on the thigh.
    corner = outside * bell(x - 146, 16) * bell(y - 307, 13)
    x -= 0.46 * corner
    y += 0.82 * corner
    reach = step(x, 151, 187) * step(x, 252, 215) * step(y, 245, 272)
    y -= reach * outside * (y - 286) * 0.08
    z -= reach * step(z, 82, 111) * 3.36
    shape_triceps(x, y, z)
    underarm(x, y, z)


def shape_triceps(x, y, z):
    """Sweep the long and lateral heads into a single flatter tendon."""
    # Back edge of the long head, just below the posterior axillary fold.
    rear = step(x, 181, 146) * step(z, 70, 88)
    reach = step(y, 212, 238) * step(y, 313, 291)
    x -= rear * reach * (7.93 * bell(y - 277, 37) + 3.05 * bell(y - 230, 20))
    # The lateral head ends on a slant. Flattening its underside too
    # abruptly leaves a crosswise shadow above the point of the elbow.
    flank = step(z, 84, 107) * step(x, 207, 179) * step(y, 163, 193)
    ridge = x - 152 - 0.24 * (y - 235)
    end = y - 254 - 0.39 * ridge + 0.005 * ridge**2
    z += flank * bell(ridge, 13.8) * 3.47 * bell(y - 225, 31) * step(end, 26, -16)
    # Carry the long head round the back of the humerus and let it fade
    # into the tendon, keeping the far side of the armhole undisturbed.
    across = 0.65 * (x - 139) + 0.76 * (z - 100) - 0.23 * (y - 235)
    head = step(x, 175, 150) * step(z, 81, 99) * step(y, 210, 230)
    head *= 1.67 * bell(across + 5, 13) * bell(y - 239, 24)
    x -= 0.76 * head
    z += 0.65 * head
    tendon = bell(x - 149 - 0.24 * (y - 263), 9.5) * bell(y - 270, 28)
    z += flank * (1.12 * tendon - 0.93 * bell(x - 163, 24) * bell(y - 267, 21))


def underarm(x, y, z):
    """Flatten the inner upper arm against the chest and turn the front fold inward."""
    # Seat the rear shoulder just inside the rim as it turns under the arm.
    rear = bell(y - 207, 14) * bell(x - 114, 15) * bell(z - 73, 11)
    x += 0.61 * rear
    z -= 0.73 * rear
    flank = step(y, 197, 220) * step(y, 261, 226) * step(z, 90, 54)
    z += flank * (14.7 * bell(x - 164, 27.6) + 3.1 * bell(x - 184, 19) + 2.21 * bell(x - 144, 9.4))
    # Fold the inside of the deltoid into the biceps, leaving the rolled
    # edge of the singlet visible on the chest side of the crease.
    front = step(x, 175, 201) * step(y, 174, 211) * step(y, 234, 211)
    line = z - 73.75 - 0.042 * (y - 208) + 0.0046 * (y - 206) ** 2
    x += front * (1.47 * bell(line - 12, 10) - 3.46 * bell(line, 6.1))


def upper_arm(c):
    """Turn the shoulder into the arm with three broad, staggered planes."""
    c.view(47.5)
    c.u += 4.01 * step(c.v, 182, 241) + 1.54 * bell(c.v - 185, 19)
    bump, stroke = c.clay, c.stroke
    # The anterior deltoid reaches further down than the posterior head.
    # Let the long diagonal between them fade into the brachialis.
    bump(1.65, 497, 183, 23, 27, 0.08)
    stroke(0.76, 5.8, [(474, 165), (486, 155), (499, 152), (510, 156), (517, 165)])
    stroke(1.51, 7.9, [(481, 164), (472, 179), (475, 199), (490, 219)])
    stroke(1.67, 9.1, [(509, 159), (514, 179), (508, 201), (495, 218)])
    stroke(-0.62, 3.8, [(498, 171), (504, 181), (505, 194), (501, 208), (494, 218)], 0.09)
    stroke(-0.68, 4.28, [(519, 183), (518, 201), (511, 211), (496, 224)], 0.12)
    # Stagger the bellies so the front edge of the flexed biceps tapers
    # smoothly into the little hollow above the crease.
    bump(2.75, 500, 235, 14, 22, 0.08)
    stroke(1.56, 6.2, [(516, 209), (517, 228), (512, 247), (502, 262)])
    stroke(-0.83, 3.42, [(510, 208), (511, 225), (509, 242), (502, 260)], 0.16)
    stroke(1.23, 7.3, [(485, 203), (481, 231), (483, 255), (491, 277)])
    stroke(0.51, 1.32, [(507, 203), (502, 219), (504, 233), (500, 244), (501, 256)])
    # Use the same side coordinates as shape_triceps. The lateral head
    # curls across the tendon, with the brachialis visible in front of it.
    c.view(0, 0, 0)
    c.strength *= step(c.p[:, 2], 82, 97)
    stroke(1.85, 11.2, [(146, 161), (149, 184), (158, 201), (172, 222)])
    stroke(-1.16, 5.8, [(132, 179), (142, 198), (157, 209), (172, 218)], 0.09)
    stroke(1.84, 8.3, [(144, 193), (148, 219), (154, 235), (157, 251), (158, 267)])
    stroke(-1.18, 4.82, [(173, 210), (164, 225), (166, 241), (169, 259)], 0.14)
    stroke(1.81, 7.65, [(194, 206), (185, 228), (178, 249), (169, 266)])


def elbow(c):
    """Carry the brachioradialis from above the elbow towards the thumb."""
    c.view(47.5)
    c.u += 4.01 * step(c.u, 579, 488)
    bump, stroke = c.clay, c.stroke
    bump(1.89, 478, 293, 6.7, 7.3, 0.34)
    bump(-0.81, 486, 289, 5.7, 4.6, 0.13)
    bump(0.91, 502, 277, 18, 13, 0.07)
    stroke(0.98, 6.5, [(478, 244), (475, 266), (478, 282), (486, 294)])
    stroke(-0.76, 1.36, [(489, 267), (496, 263), (503, 262), (509, 263), (517, 266)], 0.53)
    stroke(2.34, 6.1, [(478, 250), (482, 270), (498, 276), (519, 279), (551, 284)])
    stroke(0.91, 5.86, [(486, 298), (499, 293), (517, 287), (535, 285), (561, 281)])
    stroke(0.24, 1.26, [(498, 274), (507, 281), (515, 283), (528, 284), (539, 281), (555, 279)])
    stroke(0.27, 1.01, [(523, 298), (530, 291), (536, 289), (542, 285), (545, 278)])
    stroke(-0.59, 4.32, [(478, 287), (495, 297), (514, 299), (533, 295), (554, 288)], 0.14)
    stroke(0.97, 7.36, [(475, 283), (488, 301), (506, 305), (525, 303), (559, 294)])
    # A single side view carries the extensor plane round the bend.
    # Keep its ridges broad where foreshortening brings them together.
    c.view(0, 0, 0)
    bump(1.45, 153, 277, 6.72, 7.15, 0.17)
    bump(1.05, 148, 292, 7.33, 6.28, 0.21)
    bump(-0.68, 159, 283, 5.17, 4.33, 0.13)
    stroke(1.11, 6.7, [(150, 248), (151, 267), (155, 285), (165, 297), (182, 301)])
    stroke(-0.61, 5.4, [(165, 249), (161, 267), (165, 281), (174, 289)])
    stroke(0.94, 5.9, [(155, 279), (168, 292), (185, 296), (208, 294), (243, 284)])
    stroke(2.02, 6.92, [(166, 251), (171, 267), (183, 276), (205, 278), (228, 277), (253, 274)])
    stroke(-0.55, 3.76, [(153, 277), (171, 285), (195, 289), (215, 286), (242, 280)], 0.14)
    # Exclude the fingertips which also project into the rear view.
    c.view(-65, 158, 158)
    x, y, _ = c.p.T
    c.strength *= step(x, 210, 180) * step(y, 275, 255) + step(x, 172, 156) * step(y, 255, 275)
    stroke(0.93, 11.7, [(219, 196), (226, 218), (234, 232), (238, 250), (235, 276)])
    stroke(0.79, 8.6, [(240, 247), (234, 265), (234, 284), (239, 302)])


def dorsal(c):
    c.view(47.5)
    c.v += step(c.u, 543, 583) * 2.44
    bump, stroke = c.clay, c.stroke
    bump(1.6, 604, 292, 18, 11, 0.21)
    bump(2.23, 602, 264, 9.78, 7, 0.21)
    bump(-1.41, 605, 274, 9.5, 5)
    for i, (x, y) in enumerate([(616, 269), (620, 280), (618, 291), (613, 299)]):
        bump(1.58, x, y, 7.2, 4.87, 0.39)
        stroke(
            0.72 + 0.14 * (i == 1),
            2.25,
            [(560, 278 + i * 2.13), (583, 276 + i * 4.05), (x - 12, y - 0.78), (x + 1.92, y)],
            0.06,
        )
    # The dorsal venous arch and its tributaries sit above the tendons.
    for depth, width, line in [
        (0.33, 1.08, [(537, 267), (547, 274), (563, 277), (579, 284), (594, 292), (605, 291), (623, 281)]),
        (0.29, 1.44, [(554, 272), (573, 279), (592, 280), (610, 278), (620, 273)]),
        (0.32, 1.14, [(596, 291), (611, 294), (620, 292), (629, 293)]),
        (0.33, 0.74, [(579, 287), (589, 296), (611, 302)]),
        (0.51, 0.83, [(605, 289), (612, 284), (614, 277)]),
        (0.27, 1.23, [(581, 278), (595, 274), (602, 268)]),
        (0.21, 1.11, [(548, 291), (562, 286), (575, 286), (584, 288)]),
    ]:
        stroke(depth, width, line)
    stroke(-0.62, 2.01, [(585, 278), (597, 270), (609, 269), (622, 271)])
    stroke(0.49, 1.67, [(573, 277), (591, 273), (598, 263), (608, 256), (617, 254)])
    stroke(-0.31, 1.24, [(588, 279), (595, 272), (603, 270), (609, 270)])
    stroke(-0.39, 2.58, [(585, 289), (597, 293), (608, 292), (624, 284)])
    stroke(0.72, 1.61, [(584, 288), (597, 292), (607, 290), (624, 281)])
    stroke(0.71, 1.09, [(591, 291), (601, 296), (608, 298), (616, 299)])
    stroke(0.63, 1.91, [(582, 275), (600, 277), (614, 278), (632, 279)])
    stroke(-0.52, 1.1, [(600, 254), (605, 258), (609, 261), (614, 262)], 0.24)


def knuckles(c, digits, hand=None, *, tuck=False, closed=False):
    """Model the skin over the hinges after voxel remeshing.

    Each finger follows a different arc. Use its original sections to
    locate the joint on the joined hand and restrict the marks to the
    outside of the bend, leaving the pressure patch on the shin alone.
    """
    if hand is None:
        hand = np.flatnonzero(c.p[:, 0] > 263)
    # Match the hinge in arms.thumb for tuck and palm.thumb for the other poses.
    thumb_hinge = 10 if tuck else 12
    for index, rings in enumerate(digits):
        centres = rings.mean(axis=1)
        thumb = index == 4
        hinges = ((thumb_hinge, 0.88),) if thumb else ((8, 1.0), (12, 0.67))
        for hinge, scale in hinges:
            k = hinge * 4
            outward = unit(rings[k, 0] - centres[k])
            along = unit(centres[k + 3] - centres[k - 3])
            across = unit(np.cross(outward, along))
            offset = c.p[hand] - centres[k]
            u, v, depth = np.array([along, across, outward]) @ offset.T
            exterior = step(depth, 0.86, 3.48) * step(c.normals[hand] @ outward, 0.04, 0.7)
            if closed:
                # Folded fingers sit against one another. Limit the
                # crease to the exposed surface of its own phalanx.
                exterior *= step(depth, 6.1, 4.7)
            joint = exterior * bell(v, 4.52) * scale
            # Skin changes direction over the condyles. Creases are deepest
            # at the sides, flattening over the middle of the extensor.
            arch = u + 0.04 * v**2 + 0.06 * (index - 1) * v
            folds = bell(arch - 0.6, 0.48) + 0.64 * bell(arch + 0.87, 0.42)
            folds *= 0.66 + 0.34 * step(abs(v), 0.4, 2.8)
            c.flush[hand] += joint * (0.33 * bell(u, 4.19) + 0.58 * folds)
            c.d[hand] += joint * (0.26 * bell(u, 2.96) - 0.37 * folds) * (0.41 if closed else 1)
            if tuck:
                # Leave a paler central slip between the two loaded shoulders.
                flank = bell(abs(v) - 2.38, 1.37)
                c.flush[hand] += joint * (0.39 * flank * bell(u, 3.51) + 0.19 * bell(arch + 2.11, 0.88))
                c.d[hand] += joint * (0.37 * flank * bell(u + 0.2, 2.13) - 0.23 * bell(arch - 2.04, 0.86))


def grip(c, digits):
    """Locate the webs and nail folds on the joined tuck hand."""
    hand = np.flatnonzero(c.p[:, 0] > 282)

    def plane(strip, column=0):
        centres = strip.mean(axis=1)
        outward = unit(strip[3, column] - centres[3])
        along = unit(centres[-1] - centres[0])
        across = unit(np.cross(outward, along))
        u, v, depth = np.array([along, across, outward]) @ (c.p[hand] - centres[3]).T
        skin = step(depth, 0.7, 3.25) * step(c.normals[hand] @ outward, 0.05, 0.64)
        return u, v, skin

    # The thumb reaches the first web three stations later than the index.
    # Cut a short valley between adjacent heads, tapering into the palm.
    webs = [digits[4][27:34]] + [ray[15:22] for ray in digits[:4]]
    for i, (first, second) in enumerate(pairwise(webs)):
        u, v, skin = plane(0.5 * (first + second))
        # Fade the two lower webs farther into the palm as the fingers close.
        reach = 6.87 + 2.25 * step(u, 0, -6) if i >= 2 else 6.87
        valley = skin * bell(u, reach) * bell(v, 1.14 + 0.57 * step(u, 4, -5))
        c.d[hand] -= 0.89 * valley
        c.flush[hand] += (0.30 if i >= 2 else 0.47) * valley

    # The fleshy sides redden against the cloth around a pale nail plate.
    for index, ray in enumerate(digits):
        thumb = index == 4
        k = 58 if thumb else 60
        u, v, skin = plane(ray[k - 3 : k + 4], -3 if thumb else 0)
        radius = 0.5 * np.linalg.norm(ray[k, 8] - ray[k, -8])
        sides = bell(abs(v) - 0.71 * radius, 0.33 * radius) * bell(u, radius)
        root = bell(u + 0.83 * radius, 0.38 * radius) * bell(v, 0.78 * radius)
        c.flush[hand] += skin * (0.43 * sides + 0.31 * root)


def anatomy(arm, digits):
    settle_joins(arm)
    c = Clay(arm, 1)
    upper_arm(c)
    elbow(c)
    c.flush *= 0.69
    muscle = c.d.copy()
    dorsal(c)
    c.d = muscle + 0.81 * (c.d - muscle)
    knuckles(c, digits, tuck=True)
    grip(c, digits)
    c.apply()
