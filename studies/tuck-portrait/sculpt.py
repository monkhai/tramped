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
    # Smooth the remesh ridges along the top of the deltoid, clear of the strap.
    cap = 0.16 * step(z, 62, 75) * bell(y - 145, 16) * step(x, 218, 200)
    shoulder = np.maximum(shoulder, cap)
    weight = np.maximum.reduce([weight, front, flex, wrist, shoulder])
    relax(mesh, xyz, weight, np.maximum.reduce([front, wrist, shoulder]))
    # Shape the arm after smoothing to preserve the grip and inner elbow.
    round_arm(x, y, z)
    mesh.vertices.foreach_set('co', world(xyz).astype(np.float32).ravel())
    mesh.update()


def round_arm(x, y, z):
    """Carry the shoulder over the biceps and round the flexed elbow."""
    rear = step(z, 73, 90) * bell(x - 124, 14.8) * bell(y - 188, 13.4)
    x += 1.83 * rear
    z -= 1.18 * rear
    biceps = step(z, 72, 89) * bell(x - 196, 15.6) * bell(y - 230, 18.6)
    x += 2.72 * biceps
    z += 1.16 * biceps
    # Ease in, then out of the deltoid insertion and leave the broader
    # plane over the middle of the triceps.
    lateral = step(z, 79, 103)
    z += lateral * (1.41 * bell(y - 181, 24.8) - 0.37 * bell(y - 207 - 0.26 * (x - 171), 14.7))
    z += lateral * 0.95 * bell(y - 228, 18.6) * bell(x - 168, 22.8)
    # Preserve the point of the olecranon behind the two softer masses
    # of muscle either side of it.
    outside = step(z, 78, 97)
    corner = outside * bell(x - 146, 15.5) * bell(y - 307, 11.0)
    x += 3.24 * corner
    y -= 2.94 * corner
    z -= outside * 2.4 * bell(x - 162, 24.48) * bell(y - 262, 17.9)
    z += outside * 1.05 * bell(x - 157, 14.8) * bell(y - 289, 10.24)
    shape_triceps(x, y, z)
    underarm(x, y, z)
    trim_flexion(x, y, z)


def trim_flexion(x, y, z):
    """Take some fullness off the flexed arm without moving its contact patches."""
    # Keep the upper arm planted at the binding and the triceps tendon
    # fixed at the elbow. The belly narrows toward the humerus.
    belly = step(y, 183, 220) * step(y, 273, 244) * step(x, 217, 193)
    outside = step(z, 74, 93)
    x -= 0.099 * (x - 165) * belly * outside
    cap = step(y, 149, 178) * step(y, 230, 199) * step(x, 221, 197)
    z -= step(z, 82, 112) * (5.2 * belly + 3.88 * cap)
    # The forearm tapers into the unchanged wrist. Preserve the inner
    # line against the trousers and the point of the elbow.
    reach = step(x, 156, 187) * step(x, 248, 215) * step(y, 245, 272)
    y -= reach * outside * (y - 286) * 0.074
    z -= reach * step(z, 82, 111) * 3.36


def shape_triceps(x, y, z):
    """Carry the long and lateral heads into the common tendon."""
    # The long head runs diagonally from the rear fold of the shoulder.
    # Carry the back edge almost straight into the narrower olecranon.
    rear = step(x, 181, 146) * step(z, 70, 88)
    reach = step(y, 212, 238) * step(y, 313, 291)
    x -= rear * reach * (8.75 * bell(y - 277, 35) + 3.33 * bell(y - 238, 19))
    # The lateral head sits below the deltoid, ending in an oblique
    # arc above the long, flatter stretch of tendon down to the elbow.
    flank = step(z, 84, 107) * step(x, 207, 179) * step(y, 163, 193)
    ridge = x - 152.5 - 0.23 * (y - 237)
    end = y - 249 - 0.37 * ridge + 0.017 * ridge**2
    z -= flank * 1.16 * bell(y - 213 - 0.21 * (x - 165), 12.8)
    z += (
        flank
        * bell(ridge, 16.9)
        * (3.84 * bell(y - 235, 25.4) * step(end, 12, -7) - 0.81 * bell(end - 3.8, 6.2))
    )
    # Roll the lower end of the long head into the tendon on the posterior
    # plane, lifting the surface diagonally across the back of the arm.
    across = 0.65 * (x - 139) + 0.76 * (z - 100) - 0.23 * (y - 235)
    rear_flank = step(x, 175, 150) * step(z, 81, 99) * step(y, 210, 230) * step(y, 279, 252)
    head = rear_flank * (
        1.97 * bell(across + 5, 11) * bell(y - 239, 20)
        - 0.82 * bell(across - 5 - 0.12 * (y - 235), 4.1) * bell(y - 234, 22)
    )
    x -= 0.76 * head
    z += 0.65 * head
    # Leave a flatter strip above the point of the elbow.
    z += flank * bell(x - 165 - 0.54 * (y - 231), 7.5) * bell(y - 238, 17.4) * 1.17
    tendon = step(y, 244, 261) * step(y, 305, 277)
    z += flank * tendon * (2.59 * bell(x - 148 - 0.25 * (y - 263), 9.8) - 0.53 * bell(x - 162, 5.4))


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
    x += front * (1.9 * bell(line - 12, 8.8) - 4.04 * bell(line, 5.57))


def upper_arm(c):
    c.view(47.5)
    c.u += 4.01 * step(c.v, 182, 241) + 1.54 * bell(c.v - 185, 19)
    bump, stroke = c.clay, c.stroke
    bump(4.36, 499, 186, 24.1, 25.24, 0.11)
    bump(1.13, 493, 211, 14.22, 21, 0.16)
    bump(2.49, 490, 237, 16.45, 22.42, 0.08)
    stroke(2.11, 3.15, [(474, 163), (486, 154), (499, 151), (510, 155), (516, 162)])
    stroke(-0.97, 3.08, [(473, 177), (487, 161), (499, 155), (510, 158), (516, 167)])
    bump(2.35, 476, 192, 13, 23)
    bump(3.11, 502, 239, 18, 25, 0.073)
    bump(-1.31, 519, 257, 7, 11)
    bump(2.19, 480, 239, 11, 28)
    stroke(-2.61, 2.96, [(478, 162), (469, 178), (466, 191), (467, 201), (463, 218)], 0.29)
    stroke(1.56, 4.16, [(478, 167), (466, 174), (461, 189), (462, 207)])
    stroke(2.71, 5.9, [(478, 169), (473, 183), (473, 200), (469, 221)])
    stroke(-0.49, 4.13, [(520, 184), (521, 194), (518, 205), (512, 212), (504, 217)], 0.03)
    stroke(1.48, 3.97, [(513, 190), (514, 203), (507, 210), (499, 215)])
    stroke(0.63, 2.77, [(514, 222), (514, 238), (509, 253), (507, 263)])
    stroke(-0.58, 4.63, [(514, 196), (520, 204), (519, 211), (512, 216), (502, 215)])
    stroke(1.31, 5.3, [(484, 161), (499, 156), (513, 162), (520, 175)])
    stroke(-0.67, 2.12, [(483, 157), (495, 156), (510, 157), (518, 166)])
    stroke(-0.41, 2.82, [(491, 174), (486, 194), (492, 208), (502, 216)])
    stroke(1.52, 5.1, [(505, 163), (512, 182), (508, 196), (498, 209)])
    stroke(-1.06, 2.36, [(505, 222), (513, 237), (508, 249), (508, 264)])
    stroke(1.84, 4.43, [(518, 219), (517, 234), (514, 253), (509, 263)])
    stroke(-1.07, 3.26, [(479, 226), (481, 247), (477, 262), (481, 274)])
    stroke(1.34, 5.3, [(483, 236), (484, 259), (487, 268), (492, 275)])
    stroke(-0.49, 1.93, [(504, 264), (513, 242), (515, 230), (511, 213)])
    stroke(0.55, 1.37, [(475, 239), (477, 251), (476, 266), (477, 281)])
    # Long, shallow separation between the short head of biceps and
    # the brachialis, running into the fold at the inner elbow.
    stroke(-1.5, 1.96, [(512, 202), (518, 216), (520, 237), (515, 250), (511, 260)], 0.18)
    stroke(1.75, 4.4, [(513, 201), (520, 216), (523, 238), (520, 248), (514, 259)])
    stroke(-0.91, 1.46, [(507, 149), (515, 160), (520, 176), (517, 194)])
    stroke(1.12, 1.68, [(475, 220), (476, 238), (475, 250), (479, 270), (477, 289)])
    # Lateral head of triceps, visible over the back of the arm.
    c.view(-14, 164, 164)
    c.u += 8.21 * step(c.v, 185, 245)
    stroke(1.63, 8.04, [(177, 194), (162, 219), (158, 241), (170, 269)])
    stroke(-0.76, 3.51, [(145, 190), (146, 214), (157, 238), (166, 244)])
    stroke(-0.69, 3.64, [(185, 213), (177, 229), (173, 245), (176, 261)])
    stroke(0.47, 2.11, [(195, 190), (191, 211), (192, 225), (186, 246), (183, 253)])


def elbow(c):
    c.view(47.5)
    # Register the strokes to the bend in the forearm.
    c.u += 4.01 * step(c.u, 579, 488)
    bump, stroke = c.clay, c.stroke
    bump(3.6, 478, 295, 8, 11, 0.49)
    bump(-1.16, 490, 285, 9.0, 4.9, 0.23)
    bump(2.79, 504, 277, 17, 13, 0.13)
    stroke(1.73, 4.74, [(476, 244), (474, 267), (477, 282), (484, 292)])
    stroke(-0.81, 2.42, [(481, 260), (480, 276), (482, 283), (492, 287)])
    stroke(-2.65, 1.17, [(490, 266), (495, 263), (501, 262), (506, 263), (516, 265)], 0.96)
    stroke(-0.39, 0.64, [(488, 267), (497, 261), (501, 260), (507, 262)], 0.25)
    stroke(1.44, 4.35, [(479, 271), (485, 282), (496, 281), (511, 278), (535, 285)])
    stroke(-1.52, 2.86, [(477, 281), (484, 284), (493, 285), (504, 282), (522, 282)])
    stroke(3.33, 5.85, [(487, 296), (498, 292), (511, 291), (529, 293), (552, 287)])
    stroke(-2.15, 5.67, [(475, 286), (487, 297), (516, 303), (534, 299), (553, 291)])
    stroke(2.88, 7.53, [(477, 286), (484, 301), (499, 304), (522, 304), (559, 294)])
    stroke(-0.41, 3.86, [(496, 307), (507, 309), (522, 309), (557, 299), (567, 291)])
    stroke(0.34, 1.89, [(479, 280), (493, 277), (507, 278), (523, 281)])
    stroke(0.57, 1.45, [(489, 283), (506, 282), (521, 283), (537, 288)])
    stroke(-0.22, 1.33, [(501, 282), (516, 284), (527, 285), (538, 289)])
    # Skin gathers across the radius as the palm turns to the knee.
    for x, weight, top, end in [(524, 0.14, 270, 292), (532, 0.09, 268, 289)]:
        stroke(-weight, 0.66, [(x - 7, top), (x, 277), (x + 6, 284), (x + 10, end)], 0.08)
    stroke(-0.33, 0.74, [(549, 272), (554, 279), (561, 286), (572, 291)], 0.25)
    # Brachioradialis leaves the outer elbow on the thumb side of the wrist.
    c.view(20, 190, 190)
    stroke(1.51, 4.42, [(126, 262), (144, 275), (156, 279), (173, 281), (203, 277)])
    stroke(-1.19, 2.73, [(109, 252), (113, 272), (127, 281), (151, 285), (163, 284), (184, 281)])
    stroke(2.29, 3.8, [(125, 280), (133, 284), (163, 287), (195, 284), (214, 279)])
    stroke(-1.46, 3.97, [(117, 283), (128, 297), (149, 300), (169, 298), (204, 290)])
    stroke(1.77, 4.46, [(111, 283), (117, 297), (143, 304), (174, 301), (208, 295)])
    c.view(0, 0, 0)
    # Insertion of brachialis behind the long forearm extensor.
    bump(1.78, 160, 252, 10.2, 22.4)
    bump(-1.05, 154, 276, 6.24, 6.71)
    stroke(1.38, 6.13, [(165, 244), (161, 257), (163, 279), (169, 287), (189, 285)])
    stroke(2.24, 4.71, [(151, 274), (159, 286), (176, 296), (208, 295), (234, 287)])
    stroke(-1.23, 3.77, [(149, 249), (153, 273), (156, 284), (170, 292)])
    stroke(-1.39, 2.51, [(164, 282), (177, 284), (189, 282), (211, 280)])
    stroke(1.52, 3.74, [(167, 276), (174, 278), (207, 274), (221, 276)])
    c.view(-65, 158, 158)
    # The fingertips also project here from the rear. Limit these
    # strokes to the posterior upper arm above the flexion crease.
    x, y, _ = c.p.T
    c.strength *= step(x, 210, 180) * step(y, 275, 255) + step(x, 172, 156) * step(y, 255, 275)
    stroke(2.21, 10.84, [(219, 196), (226, 218), (234, 232), (238, 250), (235, 276)])
    stroke(-0.78, 4.48, [(220, 204), (226, 228), (225, 243), (229, 257)])
    stroke(1.48, 7.55, [(252, 237), (250, 261), (246, 278), (250, 292)])
    stroke(1.81, 6.96, [(240, 247), (234, 265), (234, 284), (239, 302)])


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
            0.7, 2.25, [(564, 280 + i * 1.82), (584, 279 + i * 3.44), (x - 12, y - 0.51), (x + 1.92, y)], 0.06
        )
        stroke(-0.56, 1.65, [(601, y + 5), (616, y + 4.7), (629, y + 5.4), (639, y + 4.1)], 0.32)
    # The dorsal venous arch and its tributaries sit above the tendons.
    for depth, width, line in [
        (0.91, 1.13, [(530, 266), (545, 272), (563, 279), (579, 286), (594, 292), (605, 291), (623, 281)]),
        (0.53, 1.08, [(554, 272), (573, 279), (592, 280), (610, 278), (620, 273)]),
        (0.52, 0.98, [(596, 291), (611, 294), (620, 292), (629, 293)]),
        (0.33, 0.74, [(579, 287), (589, 296), (611, 302)]),
        (0.51, 0.83, [(605, 289), (612, 284), (614, 277)]),
        (0.47, 0.72, [(581, 278), (595, 274), (602, 268)]),
        (0.19, 0.91, [(553, 294), (562, 289), (576, 284)]),
    ]:
        stroke(depth, width, line)
    stroke(-1.46, 1.4, [(585, 278), (597, 270), (609, 269), (622, 271)])
    stroke(0.83, 1.23, [(573, 277), (591, 273), (598, 263), (608, 256), (617, 254)])
    stroke(-0.55, 0.76, [(588, 279), (595, 272), (603, 270), (609, 270)])
    stroke(-0.39, 2.58, [(585, 289), (597, 293), (608, 292), (624, 284)])
    stroke(0.72, 1.61, [(584, 288), (597, 292), (607, 290), (624, 281)])
    stroke(0.71, 1.09, [(591, 291), (601, 296), (608, 298), (616, 299)])
    stroke(0.63, 1.91, [(582, 275), (600, 277), (614, 278), (632, 279)])
    stroke(-0.52, 1.1, [(600, 254), (605, 258), (609, 261), (614, 262)], 0.24)


def knuckles(c, digits, hand=None):
    """Model the skin over the hinges after voxel remeshing.

    Each finger follows a different arc. Use its original sections to
    locate the joint on the joined hand and restrict the marks to the
    outside of the bend, leaving the pressure patch on the shin alone.
    """
    if hand is None:
        hand = np.flatnonzero(c.p[:, 0] > 263)
    for index, rings in enumerate(digits):
        centres = rings.mean(axis=1)
        thumb = index == 4
        hinges = ((10, 0.88),) if thumb else ((8, 1.0), (12, 0.67))
        for hinge, scale in hinges:
            k = hinge * 4
            outward = unit(rings[k, 0] - centres[k])
            along = unit(centres[k + 3] - centres[k - 3])
            across = unit(np.cross(outward, along))
            offset = c.p[hand] - centres[k]
            u, v, depth = np.array([along, across, outward]) @ offset.T
            exterior = step(depth, 0.86, 3.48) * step(c.normals[hand] @ outward, 0.04, 0.7)
            joint = exterior * bell(v, 4.52) * scale
            # Skin changes direction over the condyles. Creases are deepest
            # at the sides, flattening over the middle of the extensor.
            arch = u + 0.04 * v**2 + 0.06 * (index - 1) * v
            folds = bell(arch - 0.6, 0.48) + 0.64 * bell(arch + 0.87, 0.42)
            folds *= 0.66 + 0.34 * step(abs(v), 0.4, 2.8)
            c.flush[hand] += joint * (0.33 * bell(u, 4.19) + 0.58 * folds)
            c.d[hand] += joint * (0.26 * bell(u, 2.96) - 0.37 * folds)


def anatomy(arm, digits):
    settle_joins(arm)
    c = Clay(arm, 1)
    upper_arm(c)
    c.d *= 1.176
    elbow(c)
    # Weight the large muscle groups separately from the small
    # creases at the flexed elbow and palm.
    x, y, z = c.p.T
    relief = step(y, 243, 276) * step(x, 251, 216) * step(z, 75, 98)
    c.d *= 0.418 + 0.125 * relief
    c.flush *= 0.69
    early = c.d.copy()
    dorsal(c)
    c.d = early + 0.584 * (c.d - early)
    c.view(47.5)
    c.stroke(-0.61, 0.89, [(491, 265), (499, 261), (505, 260.8), (514, 264)], 0.65)
    c.stroke(0.27, 0.88, [(517, 269), (530, 273), (541, 284), (547, 296)], 0.04)
    c.stroke(0.33, 0.85, [(536, 291), (526, 283), (516, 278), (506, 278)])
    c.stroke(-0.1, 0.61, [(520, 266), (527, 272), (539, 284), (543, 295)], 0.12)
    c.stroke(0.36, 2.38, [(477, 282), (486, 286), (499, 283), (517, 282), (533, 286)])
    c.stroke(-0.39, 2.1, [(485, 285), (491, 286), (508, 282), (524, 282)])
    c.stroke(0.31, 0.95, [(567, 283), (579, 277), (592, 272), (600, 264), (612, 259)])
    c.stroke(0.19, 0.74, [(553, 282), (543, 279), (536, 271), (523, 267)])
    c.stroke(-0.26, 0.78, [(571, 282), (582, 287), (595, 292), (610, 293), (617, 289)], 0.14)
    c.stroke(0.25, 0.77, [(572, 279), (582, 284), (595, 289), (605, 290), (617, 285)])
    # Soften the crowded ridges across the outer elbow. The extensor
    # runs down the forearm in one continuous plane towards the wrist.
    outer = step(z, 84, 100) * bell(x - 170, 27.5) * bell(y - 284, 14.3)
    c.d *= 1 - 0.58 * outer
    knuckles(c, digits)
    c.apply()
