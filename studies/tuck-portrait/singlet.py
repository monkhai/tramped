"""A symmetrical subdivision cage for a sleeveless competition singlet."""

from itertools import pairwise

import bpy
import numpy as np
from forms import ORIGIN, UNIT, bell, mesh, piping, step

# These rows run from the middle of the back to the underarm, then round
# to the sternum. The orange side inset runs up to the edge of the armhole.
BODICE = [
    [
        (137, 365, 0),
        (137, 362, 18),
        (141, 355, 30),
        (149, 346, 40),
        (159, 338, 47),
        (170, 327, 50),
        (178, 319, 51),
        (186, 314, 49),
        (194, 310, 43),
        (198, 307, 40),
        (201, 303, 33),
        (205, 301, 17),
        (206, 300, 0),
    ],
    [
        (114, 348, 0),
        (114, 345, 20),
        (120, 338, 39),
        (129, 333, 49),
        (140, 326, 56),
        (151, 318, 61),
        (162, 310, 62),
        (174, 303, 60),
        (184, 298, 54),
        (196, 293, 49),
        (201, 287, 38),
        (205, 285, 21),
        (206, 284, 0),
    ],
    [
        (94, 322, 0),
        (94, 320, 27),
        (97, 317, 47),
        (106, 314, 59),
        (122, 308, 68),
        (137, 301, 70),
        (153, 295, 72),
        (168, 290, 68),
        (181, 285, 62),
        (192, 281, 53),
        (199, 277, 39),
        (204, 274, 21),
        (205, 273, 0),
    ],
    [
        (85, 290, 0),
        (85, 289, 27),
        (88, 286, 48),
        (95, 285, 67),
        (112, 281, 76),
        (132, 278, 77),
        (146, 276, 77),
        (164, 276, 74),
        (182, 273, 65),
        (193, 271, 54),
        (201, 267, 39),
        (204, 264, 21),
        (205, 263, 0),
    ],
    [
        (85, 255, 0),
        (85, 254, 28),
        (87, 254, 50),
        (96, 252, 67),
        (112, 249, 77),
        (134, 248, 80),
        (145, 247, 81),
        (164, 247, 77),
        (183, 246, 68),
        (197, 245, 56),
        (205, 243, 40),
        (208, 241, 21),
        (209, 241, 0),
    ],
    [
        (87, 230, 0),
        (87, 230, 28),
        (90, 229, 50),
        (99, 229, 67),
        (115, 229, 76),
        (136, 229, 81),
        (146, 230, 81),
        (167, 230, 78),
        (186, 229, 71),
        (200, 228, 59),
        (209, 227, 41),
        (213, 226, 21),
        (214, 226, 0),
    ],
]

# Above the armholes there are separate front and back panels. The last
# four vertices in each final row join the corresponding shoulder strap.
BACK = [
    [(91, 206, 0), (91, 206, 27), (92, 207, 46), (96, 207, 59), (101, 208, 66), (112, 211, 74), (121, 219, 78)],
    [(98, 183, 0), (98, 184, 21), (98, 184, 36), (99, 185, 46), (100, 187, 55), (102, 191, 64), (108, 200, 70)],
    [
        (109, 161, 0),
        (109, 162, 17),
        (109, 163, 29),
        (110, 165, 37),
        (109, 168, 45),
        (109, 172, 54),
        (110, 177, 60),
    ],
    [
        (120, 148, 0),
        (121, 148, 14),
        (122, 148, 25),
        (121, 149, 33),
        (119, 151, 42),
        (117, 154, 50),
        (117, 159, 57),
    ],
    [
        (132, 148, 0),
        (134, 147, 13),
        (135, 144, 24),
        (136, 139, 33),
        (135, 136, 42),
        (131, 139, 50),
        (128, 142, 56),
    ],
]
FRONT = [
    [
        (215, 218, 0),
        (214, 218, 16),
        (212, 218, 31),
        (209, 218, 45),
        (202, 218, 58),
        (190, 219, 68),
        (173, 224, 76),
    ],
    [
        (216, 209, 0),
        (216, 209, 15),
        (214, 208, 29),
        (212, 207, 42),
        (209, 207, 52),
        (204, 212, 59),
        (194, 218, 68),
    ],
    [
        (216, 201, 0),
        (216, 200, 15),
        (215, 198, 28),
        (213, 196, 40),
        (211, 195, 50),
        (210, 197, 58),
        (206, 205, 66),
    ],
    [
        (215, 195, 0),
        (215, 193, 14),
        (215, 189, 25),
        (213, 186, 36),
        (211, 182, 45),
        (210, 181, 55),
        (210, 183, 64),
    ],
    [
        (213, 192, 0),
        (213, 190, 14),
        (213, 183, 25),
        (211, 174, 34),
        (209, 170, 43),
        (205, 166, 51),
        (203, 164, 59),
    ],
]
STRAP = [
    [(156, 128, 37), (151, 129, 45), (147, 131, 52), (144, 133, 59)],
    [(174, 130, 39), (170, 131, 46), (166, 133, 53), (163, 135, 60)],
    [(189, 140, 39), (186, 141, 47), (184, 142, 54), (182, 144, 60)],
    [(201, 157, 37), (200, 155, 45), (197, 153, 52), (194, 152, 59)],
]


def binding(vest):
    # Trace the evaluated edge loops before adding thickness. These are
    # closed welts of constant physical diameter, including at the armpits.
    vest.modifiers[0].levels = 1
    deps = bpy.context.evaluated_depsgraph_get()
    evaluated = vest.evaluated_get(deps)
    data = evaluated.to_mesh()
    pair = {}
    for face in data.polygons:
        v = [int(i) for i in face.vertices]
        for a, b in zip(v, v[1:] + v[:1], strict=True):
            if (b, a) in pair:
                del pair[b, a]
            else:
                pair[a, b] = True
    edges = dict(pair.keys())
    loops = []
    while edges:
        start = next(iter(edges))
        cur = start
        ring = []
        while True:
            vertex = data.vertices[cur]
            x, z, y = np.array(vertex.co + vertex.normal * (1.22 * UNIT)) / UNIT
            ring.append((x + ORIGIN[0], ORIGIN[1] - y, z, 1.19))
            cur = edges.pop(cur)
            if cur == start:
                break
        if min(p[1] for p in ring) < 160:
            loops.append(ring)
    evaluated.to_mesh_clear()
    if len(loops) != 3:
        raise ValueError('Expected a neckline and two arm openings')
    piping('Bound edges', loops, 'Tangerine', 'Kit', cyclic=True)


def panels(obj):
    """Lay the contrast panels directly on the subdivision cage. The
    interpolated crossing forms a smooth cut following the curled trunk."""
    attr = obj.data.attributes.new('Panel', 'FLOAT', 'POINT')
    for i, vertex in enumerate(obj.data.vertices):
        x, w, h = np.array(vertex.co) / UNIT
        x, y = x + ORIGIN[0], ORIGIN[1] - h
        z = abs(w)
        # Strap and binding taper around the front of the shoulder. The
        # far strap flows into a diagonal sash low across the rib cage.
        if x > 175:
            edge = 171.0 + 0.31 * (z - 36) + 0.021 * (z - 36) ** 2
            mask = min((edge - y) * 0.087, (z - 34.8) * 0.135)
            # Continue the near shoulder panel around the front edge of
            # the armhole and taper under the arm where the binding turns.
            if w < 0 and y > 155:
                border = 47.0 + 0.278 * (y - 176) + 0.0039 * max(0, y - 197) ** 2
                mask = max(mask, min((z - border) * 0.123, (223 - y) * 0.12))
            if w > 0 and y > 170:
                mask = max(mask, min(0.105 * (z - (55.2 - 0.46 * (y - 187))), 0.15 * (y - 177)))
            if y > 222:
                mask = max(mask, min((y - 245 + 0.207 * w) * 0.086, (279 - y - 0.19 * w) * 0.082))
        else:
            mask = min((148.1 - y + 0.76 * (z - 44)) * 0.127, (z - 34.0) * 0.142)
        # Side inserts flare from the base of the underarm to the waist.
        if x < 170 and y > 199 and z > 43:
            mid = 140.6 - 18 * step(y, 216, 281) + 0.0059 * max(0, y - 285.0) ** 2
            mask = max(mask, min((12.05 - abs(x - mid)) * 0.085, (y - 216) * 0.138))
        attr.data[i].value = np.clip(mask, -1.0, 1.0)


def tension(vest):
    """Press the side panel into the bent flank, leaving the armholes fixed."""
    data = vest.data
    size = len(data.vertices)

    def read(field):
        v = np.empty(3 * size, np.float32)
        data.vertices.foreach_get(field, v)
        return v.reshape((-1, 3)).astype(float)

    p = read('co')
    x, w, h = p.T / UNIT
    x, y, z = x + ORIGIN[0], ORIGIN[1] - h, abs(w)
    side = step(z, 39, 68) * step(x, 91, 109) * step(x, 179, 159) * step(y, 328, 311)
    d = np.zeros(size)
    for at, slope, width, depth in [
        (252, 0.32, 3.1, 1.53),
        (271, 0.55, 2.5, 2.24),
        (281, 0.41, 3.0, 2.2),
        (287, 0.53, 2.26, 1.3),
        (302, 0.56, 3.11, 2.04),
        (312, 0.31, 2.7, 1.5),
    ]:
        r = (y - at + slope * (x - 130) + 0.004 * (x - 130) ** 2) / width
        d += depth * side * (0.84 * bell(r - 0.98, 1.16) - bell(r, 0.87)) * bell(x - 144, 29.0)
    # Slight lines of tension at the shoulder blades and sternum.
    back = step(x, 130, 100) * step(y, 155, 198) * step(y, 321, 279)
    d += back * (1.87 * bell(z - 42.0, 16.1) - 1.02 * bell(z, 8.7))
    chest = step(x, 194, 208) * step(y, 202, 226) * step(y, 272, 237)
    d += chest * (1.33 * bell(y - 230 - 0.41 * z, 3.8) - 1.14 * bell(y - 236 - 0.35 * z, 3.1))
    p += d[:, None] * UNIT * read('normal')
    data.vertices.foreach_set('co', p.astype(np.float32).ravel())
    data.update()


def singlet():
    points, faces = [], []
    edges = {}

    def vertex(p, side):
        x, y, z = p
        key = (x, y, z * side)
        if key not in edges:
            edges[key] = len(points)
            points.append(key)
        return edges[key]

    def panel(rows):
        for a, b in pairwise(rows):
            faces.extend([a[i], a[i + 1], b[i + 1], b[i]] for i in range(len(a) - 1))

    for sign in [-1, 1]:

        def section(stations, sign=sign):
            return [[vertex(p, sign) for p in row] for row in stations]

        low = section(BODICE)
        rear = [low[-1][:7], *section(BACK)]
        front = [low[-1][6:][::-1], *section(FRONT)]
        bridge = [rear[-1][3:], *section(STRAP), front[-1][3:]]
        for rows in [low, rear, front, bridge]:
            panel(rows)
    vest = mesh('Competition singlet', points, faces, 'Shell', 'Kit', sub=3)
    # Unlike a closed volume, the neckline can make the winding of an
    # open garment ambiguous. Its centre back should face rearwards.
    if vest.data.polygons[0].normal.x > 0:
        vest.data.flip_normals()
    # Refine the pattern so the printed stripe has enough vertices
    # to describe its turn without kinking at the armpit.
    bpy.context.view_layer.objects.active = vest
    vest.modifiers[0].levels = 2
    bpy.ops.object.modifier_apply(modifier=vest.modifiers[0].name)
    panels(vest)
    sub = vest.modifiers.new('Fabric surface', 'SUBSURF')
    sub.levels, sub.render_levels = 1, 1
    binding(vest)
    bpy.ops.object.modifier_apply(modifier=sub.name)
    tension(vest)
    sub = vest.modifiers.new('Tailoring', 'SUBSURF')
    sub.levels, sub.render_levels = 1, 1
    edge = vest.modifiers.new('Folded fabric', 'SOLIDIFY')
    edge.thickness = UNIT * 0.95
    edge.offset = -1
    edge.use_even_offset = True
    return vest
