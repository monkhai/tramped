"""Tapered clay strokes on the voxel-polished arms.

All marks displace vertices of the finished surface in object space. Coordinates
on a drawing plane describe the stroke, just like a fixed-view sculpting brush.
The camera and the shading graph never participate in the deformation.
"""

from itertools import pairwise

import numpy as np
from forms import ORIGIN, UNIT, bell, cos, pi, sin, spline, step, world


def read(mesh, field):
    a = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get(field, a)
    return a.reshape((-1, 3)).astype(float)


class Clay:
    def __init__(self, obj, side):
        self.mesh = obj.data
        self.sign = np.array([1, -1, side])
        self.p = (read(self.mesh, 'co')[:, [0, 2, 1]] / UNIT) * self.sign + ORIGIN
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
        elbow = bell(x - 194, 12.8) * bell(y - 270, 8)
        self.d *= (1 - axilla) * (1 - 0.89 * elbow) * (1 - 0.81 * step(x, 307, 318))
        displaced = self.p + self.normals * self.d[:, None]
        xyz = world(displaced * [1, 1, self.sign[2]])
        self.mesh.vertices.foreach_set('co', xyz.astype(np.float32).ravel())
        attr = self.mesh.attributes.new('Blood flow', 'FLOAT', 'POINT')
        attr.data.foreach_set('value', np.clip(self.flush, 0, 1).astype(np.float32))
        self.mesh.update()


def upper_arm(c):
    c.view(47.5)
    bump, stroke = c.clay, c.stroke
    bump(4.56, 501, 187, 24, 26, 0.12)
    bump(-0.49, 510, 213, 17, 6)
    bump(2.35, 476, 192, 13, 23)
    bump(3.11, 502, 239, 18, 25, 0.073)
    bump(-1.31, 519, 257, 7, 11)
    bump(1.85, 480, 239, 10, 25)
    stroke(-2.61, 2.96, [(478, 162), (469, 178), (466, 191), (467, 201), (463, 218)], 0.29)
    stroke(1.56, 4.16, [(478, 167), (466, 174), (461, 189), (462, 207)])
    stroke(2.71, 5.9, [(478, 169), (473, 183), (473, 200), (469, 221)])
    stroke(-0.97, 3.68, [(520, 184), (521, 194), (518, 205), (512, 212), (504, 217)], 0.08)
    stroke(1.48, 3.97, [(513, 190), (514, 203), (507, 210), (499, 215)])
    stroke(0.63, 2.77, [(514, 222), (514, 238), (509, 253), (507, 263)])
    stroke(-0.74, 3.96, [(514, 196), (520, 204), (519, 211), (512, 216), (502, 215)])
    stroke(1.31, 5.3, [(484, 161), (499, 156), (513, 162), (520, 175)])
    stroke(-0.67, 2.12, [(483, 157), (495, 156), (510, 157), (518, 166)])
    stroke(-0.41, 2.82, [(491, 174), (486, 194), (492, 208), (502, 216)])
    stroke(1.52, 5.1, [(505, 163), (512, 182), (508, 196), (498, 209)])
    stroke(-1.06, 2.36, [(505, 222), (513, 237), (508, 249), (508, 264)])
    stroke(1.84, 4.43, [(518, 219), (517, 234), (514, 253), (509, 263)])
    stroke(-1.51, 2.37, [(479, 226), (481, 247), (477, 262), (481, 274)])
    stroke(1.34, 5.3, [(483, 236), (484, 259), (487, 268), (492, 275)])
    stroke(-0.49, 1.93, [(504, 264), (513, 242), (515, 230), (511, 213)])
    stroke(0.88, 1.11, [(475, 239), (477, 251), (476, 266), (477, 281)])
    # Lateral head of triceps, visible over the back of the arm.
    c.view(-14, 164, 164)
    stroke(2.54, 6.5, [(167, 200), (160, 221), (158, 241), (168, 262)])
    stroke(-1.31, 2.6, [(145, 190), (146, 214), (157, 238), (166, 244)])
    stroke(-1.23, 2.2, [(185, 213), (177, 229), (173, 245), (176, 261)])
    stroke(0.65, 1.58, [(195, 190), (191, 211), (192, 225), (186, 246), (183, 253)])


def elbow(c):
    c.view(47.5)
    bump, stroke = c.clay, c.stroke
    bump(3.6, 478, 295, 8, 11, 0.49)
    bump(-1.16, 490, 285, 9.0, 4.9, 0.23)
    bump(2.79, 504, 277, 17, 13, 0.13)
    stroke(1.73, 4.74, [(476, 244), (474, 267), (477, 282), (484, 292)])
    stroke(-0.81, 2.42, [(481, 260), (480, 276), (482, 283), (492, 287)])
    stroke(-2.56, 1.18, [(485, 268), (493, 264), (499, 263), (506, 264), (516, 266)], 0.96)
    stroke(-0.39, 0.64, [(488, 267), (497, 261), (501, 260), (507, 262)], 0.25)
    stroke(1.44, 4.35, [(479, 271), (485, 282), (496, 281), (511, 278), (535, 285)])
    stroke(-1.52, 2.86, [(477, 281), (484, 284), (493, 285), (504, 282), (522, 282)])
    stroke(3.33, 5.85, [(487, 296), (498, 292), (511, 291), (529, 293), (552, 287)])
    stroke(-3.37, 4.91, [(475, 286), (487, 297), (516, 303), (534, 299), (553, 291)])
    stroke(3.21, 6.37, [(477, 286), (484, 301), (499, 304), (522, 304), (559, 294)])
    stroke(-0.83, 2.61, [(496, 307), (507, 309), (522, 309), (557, 299), (567, 291)])
    stroke(0.34, 1.89, [(479, 280), (493, 277), (507, 278), (523, 281)])
    stroke(0.57, 1.45, [(489, 283), (506, 282), (521, 283), (537, 288)])
    stroke(-0.22, 1.33, [(501, 282), (516, 284), (527, 285), (538, 289)])
    # Skin gathers across the radius as the palm turns to the knee.
    for x, weight, top, end in [(525, 0.24, 270, 292), (530, 0.2, 268, 289), (533, 0.15, 272, 291)]:
        stroke(-weight, 0.56, [(x - 7, top), (x, 277), (x + 6, 284), (x + 10, end)], 0.18)
    stroke(-0.33, 0.74, [(549, 272), (554, 279), (561, 286), (572, 291)], 0.25)


def dorsal(c):
    c.view(47.5)
    bump, stroke = c.clay, c.stroke
    bump(2.0, 604, 292, 18, 11, 0.21)
    bump(1.61, 595, 264, 11, 8, 0.19)
    bump(-1.34, 610, 276, 9, 5)
    for i, (x, y) in enumerate([(623, 269), (626, 280), (624, 291), (620, 300)]):
        bump(1.68, x, y, 6.1, 5.38, 0.36)
        stroke(0.8, 2.1, [(565, 283), (584, 285 + i * 1.3), (x - 12, y - 0.5), (x + 2, y)], 0.05)
        stroke(-0.64, 1.05, [(607, y + 6), (622, y + 5), (629, y + 5.4), (639, y + 4.1)], 0.32)
    # The dorsal venous arch and its tributaries sit above the tendons.
    for depth, width, line in [
        (1.56, 1.24, [(530, 266), (545, 272), (561, 280), (579, 285), (597, 291), (611, 289), (625, 283)]),
        (0.59, 1.02, [(554, 272), (573, 279), (592, 280), (610, 278), (620, 273)]),
        (0.52, 0.98, [(596, 291), (611, 294), (620, 292), (629, 293)]),
        (0.33, 0.74, [(579, 287), (589, 296), (611, 302)]),
        (0.51, 0.83, [(605, 289), (612, 284), (614, 277)]),
        (0.47, 0.72, [(581, 278), (595, 274), (602, 268)]),
        (0.34, 0.8, [(550, 294), (565, 290), (576, 285)]),
    ]:
        stroke(depth, width, line)
    stroke(-1.22, 1.86, [(585, 278), (597, 270), (607, 269), (622, 271)])
    stroke(-0.52, 1.1, [(600, 254), (605, 258), (609, 261), (614, 262)], 0.24)
    for j in range(4):
        y = 268 + j * 10.65
        x = 633 - j * 0.94
        stroke(-0.53, 0.64, [(x - 1, y - 4.2), (x, y + 0.4), (x - 1.2, y + 4.35)], 0.41)


def anatomy(arm):
    c = Clay(arm, 1)
    upper_arm(c)
    c.d *= 1.24
    elbow(c)
    c.d *= 0.399
    c.flush *= 0.69
    early = c.d.copy()
    dorsal(c)
    c.d = early + 0.488 * (c.d - early)
    c.view(47.5)
    c.stroke(0.27, 0.88, [(517, 269), (530, 273), (541, 284), (547, 296)], 0.04)
    c.stroke(0.33, 0.85, [(536, 291), (526, 283), (516, 278), (506, 278)])
    c.stroke(-0.19, 0.61, [(520, 266), (527, 272), (539, 284), (543, 295)], 0.22)
    c.stroke(0.16, 0.66, [(521, 270), (527, 275), (534, 283), (539, 293)])
    c.stroke(0.36, 2.38, [(477, 282), (486, 286), (499, 283), (517, 282), (533, 286)])
    c.stroke(-0.39, 2.1, [(485, 285), (491, 286), (508, 282), (524, 282)])
    c.stroke(0.31, 0.95, [(567, 283), (579, 277), (592, 272), (600, 264), (612, 259)])
    c.stroke(0.19, 0.74, [(553, 282), (543, 279), (536, 271), (523, 267)])
    c.stroke(-0.31, 1.21, [(551, 288), (532, 295), (511, 298), (499, 296)])
    c.stroke(0.17, 1.09, [(573, 296), (561, 295), (546, 302), (526, 306)])
    c.stroke(-0.36, 0.64, [(571, 282), (582, 287), (595, 292), (610, 293), (617, 289)], 0.14)
    c.stroke(0.31, 0.67, [(572, 279), (582, 284), (595, 289), (605, 290), (617, 285)])
    c.apply()
