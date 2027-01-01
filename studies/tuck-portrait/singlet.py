"""A symmetrical subdivision cage for a sleeveless competition singlet."""

from itertools import pairwise

import bpy
import numpy as np
from forms import ORIGIN, UNIT, bell, drawing, mesh, piping, step, world
from waist import hem

# These rows run from the middle of the back to the underarm, then round
# to the sternum. The orange side inset runs up to the edge of the armhole.
BODICE = [
    *hem(),
    [
        (96.24, 317, 0),
        (97.41, 316, 19.6),
        (99.23, 313, 41.8),
        (102, 309, 54.7),
        (108.66, 305, 60.4),
        (120.3, 301, 62.41),
        (137, 296, 63.1),
        (152, 291, 58),
        (165, 286, 52.5),
        (174, 281, 46),
        (180, 279, 33),
        (182, 279, 17),
        (183, 279, 0),
    ],
    [
        (89, 286, 0),
        (89.2, 285, 27.3),
        (91.23, 283, 48.2),
        (96.42, 280, 59.25),
        (103.9, 278, 64.85),
        (119.4, 275, 65.48),
        (139, 272, 63.26),
        (158, 268, 62.7),
        (176, 265, 57),
        (188, 262, 47),
        (193, 259, 34.5),
        (196, 257, 18),
        (198, 257, 0),
    ],
    [
        (86, 254, 0),
        (86, 253, 31.9),
        (87.8, 252, 54.25),
        (92.9, 251, 66.39),
        (106.82, 250, 73.1),
        (126.1, 249, 72.26),
        (145, 248, 72),
        (165, 246, 70),
        (181, 245, 65),
        (197, 244, 54),
        (205, 243, 40),
        (208, 241, 21),
        (209, 241, 0),
    ],
    [
        (87, 230, 0),
        (87.3, 230, 31.1),
        (89.1, 229, 56.91),
        (93.98, 229, 73.45),
        (110.33, 229, 80.07),
        (133.2, 229, 81.6),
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
    [
        (91, 206, 0),
        (91, 206, 27),
        (91.95, 207, 51.6),
        (94.2, 207, 64.21),
        (98.7, 208, 71.57),
        (110.68, 211, 75.2),
        (121, 219, 78),
    ],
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
        (136, 139, 34),
        (135, 137, 42),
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
        (206, 212, 58.2),
        (196.14, 218, 67.08),
    ],
    [
        (216, 201, 0),
        (216, 200, 15),
        (215, 198, 28),
        (213, 196, 40),
        (211, 195, 50),
        (211.5, 197, 57.4),
        (208.2, 205.76, 64.4),
    ],
    [
        (215, 195, 0),
        (215, 193, 14),
        (215, 189, 25),
        (213, 186, 36),
        (211, 182, 45),
        (210, 181, 55),
        (211.5, 183, 63),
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


def fit_armholes(vest):
    """Tuck the side panels against the ribs before tracing the binding."""
    data = vest.data
    points = np.empty((len(data.vertices), 3), np.float32)
    data.vertices.foreach_get('co', points.ravel())
    pattern = drawing(points)
    x, y, z = pattern.T
    # The fabric compresses between chest and arm, then relaxes over the ribs.
    compression = step(y, 206, 221) * step(y, 264, 229) * step(abs(z), 28, 65)
    inset = 13.65 * bell(x - 156, 26.8) + 4.63 * bell(x - 184.8, 14.7)
    inset *= step(x + 0.72 * (y - 222), 121.4, 145.3)
    inset += 1.32 * bell(x - 138.6, 6.35)
    # Lower the back of the opening around the posterior fold.
    back = bell(x - 133.4, 13.3) * bell(y - 224, 16.6) * step(abs(z), 39, 64)
    y += 5.9 * back
    z -= np.sign(z) * compression * inset
    data.vertices.foreach_set('co', world(pattern).astype(np.float32).ravel())
    data.update()


def binding(vest, *, cutoff=160):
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
            x, z, y = np.array(vertex.co + vertex.normal * (0.42 * UNIT)) / UNIT
            ring.append((x + ORIGIN[0], ORIGIN[1] - y, z, 0.81))
            cur = edges.pop(cur)
            if cur == start:
                break
        if min(p[1] for p in ring) < cutoff:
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
            edge = 170.45 + 0.361 * (z - 36) + 0.021 * (z - 36) ** 2
            mask = min((edge - y) * 0.087, (z - 37.33) * 0.135)
            # Continue the near shoulder panel around the front edge of
            # the armhole and taper under the arm where the binding turns.
            if w < 0 and y > 155:
                border = 49.46 + 0.269 * (y - 170) + 0.0039 * max(0, y - 197) ** 2
                mask = max(mask, min((z - border) * 0.123, (223 - y) * 0.12))
            if w > 0 and y > 170:
                mask = max(mask, min(0.105 * (z - (48.6 - 0.59 * (y - 187))), 0.15 * (y - 173)))
            if y > 222:
                mask = max(mask, min((y - 245 + 0.207 * w) * 0.086, (279 - y - 0.19 * w) * 0.082))
        else:
            mask = min((152.8 - y + 0.92 * (z - 44)) * 0.127, (z - 34.0) * 0.142)
        # Carry the sash smoothly under the far arm. Its edge is visible
        # in the narrow gap between the upper arm and the ribs.
        if w > 0 and y > 200:
            border = 170 + 0.007 * (y - 246) ** 2
            mask = max(mask, min(0.1 * (x - border), 0.12 * (y - 211), 0.12 * (z - 40)))
        # Side inserts flare from the base of the underarm to the waist.
        if x < 170 and y > 199:
            # The back edge wraps over the lats, then returns to the
            # hip. The other edge follows the direction of the obliques.
            rear = 102.05 + 0.00486 * (y - 270) ** 2 + 2.49 * step(y, 254, 213)
            front = 147.8 - 19.75 * step(y, 206, 279) + 0.0069 * max(0, y - 286.0) ** 2
            mask = max(
                mask,
                min(
                    (x - rear) * 0.085,
                    (front - x) * 0.085,
                    (y - 208 - 0.55 * (135 - x)) * 0.093,
                    (z - 37.2) * 0.17,
                ),
            )
        attr.data[i].value = np.clip(mask, -1.0, 1.0)


def back_relief(y, lateral):
    """An athletic back in flexion. The scapulae wrap onto the sides of
    the ribs, spreading the garment between the two medial borders."""
    w = abs(lateral)
    # Spinal furrow. Skin and cloth span the valley under the trapezius.
    mid = 0.72 * np.sin((y - 167) / 34.0)
    spine = bell(lateral - mid, 6.3 + 5.8 * bell(y - 200, 49))
    d = -1.71 * spine * bell(y - 231, 91)
    cord = w - 11.8 - 4 * bell(y - 222, 65)
    d += 1.73 * bell(cord, 7.9) * bell(y - 263, 66)
    # Trapezius, rear edge of the shoulder blade and teres.
    d += 2.57 * bell(w - 11.6 - 0.29 * (208 - y), 14) * bell(y - 171, 34)
    d -= 1.41 * bell(w - 24.5 - 0.115 * (y - 190), 4.85) * bell(y - 198, 24)
    d += 4.76 * bell(w - 42.7 + 0.14 * (y - 203), 16.2) * bell(y - 206, 30.8)
    d -= 0.71 * bell(y - 191 + 0.45 * (w - 43), 4.6) * bell(w - 41, 15)
    d += 1.47 * bell(y - 212 - 0.36 * (w - 47), 7.9) * bell(w - 52, 15)
    # Latissimus tapers into the lumbodorsal fascia.
    rib = w - 45.5 + 0.39 * (y - 246)
    d += 2.32 * bell(y - 249, 37) * bell(rib, 16.4)
    d -= 1.1 * bell(y - 251, 37) * bell(rib + 16, 7.4)
    d += 0.76 * bell(y - 272, 22) * bell(rib - 20, 11.7)
    d += 0.57 * np.sin(0.09 * lateral + y * 0.05) * bell(y - 211, 32)
    return d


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
    # Keep these strokes inside the collar, armhole and trouser seams.
    back = step(x, 137, 99) * step(y - 0.37 * z, 131, 153) * step(y, 347, 298)
    bound = step(z, 68, 55) + step(z, 55, 68) * step(y, 231, 254)
    d += 0.44 * back * bound * back_relief(y, w)
    # Very shallow diagonals pull away from the armhole under tension.
    for at, slope, radius, strength in [
        (205, -0.57, 4.32, 0.76),
        (227, -0.66, 3.05, 0.45),
        (258, -0.51, 5.65, 0.78),
        (302, -0.71, 4.45, 0.69),
        (307, -0.79, 3.16, 0.38),
        (335, -0.55, 3.5, 0.84),
    ]:
        u = (y - at - slope * (z - 29) + 0.0044 * (z - 29) ** 2) / radius
        d += 0.86 * back * bound * strength * (bell(u + 1.11, 1.18) - bell(u, 0.97)) * bell(z - 39, 24)
    # The rear hem stays stretched. At the flanks the fabric gathers
    # a little before disappearing under the elastic.
    top = y + 0.52 * (x - 111) + 0.0061 * z**2
    hem = step(x, 99, 115) * step(x, 158, 139) * step(top, 347, 337)
    d += hem * (0.9 * bell(top - 333, 4.1) - 0.96 * bell(top - 336, 2.71)) * step(z, 19, 45)
    chest = step(x, 194, 208) * step(y, 202, 226) * step(y, 272, 237)
    d += chest * (1.33 * bell(y - 230 - 0.41 * z, 3.8) - 1.14 * bell(y - 236 - 0.35 * z, 3.1))
    # The lower edge is held by the elastic, even in front where the
    # torso is folded over the legs.
    d *= step(y + 0.006 * z**2 + 0.72 * np.maximum(x - 113, 0), 351, 339)
    p += d[:, None] * UNIT * read('normal')
    data.vertices.foreach_set('co', p.astype(np.float32).ravel())
    data.update()


def garment_cage(bodice, back, chest, straps):
    """Join the two side panels across their centre lines and shoulder straps."""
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

        low = section(bodice)
        rear = [low[-1][:7], *section(back)]
        front = [low[-1][6:][::-1], *section(chest)]
        bridge = [rear[-1][3:], *section(straps), front[-1][3:]]
        for rows in [low, rear, front, bridge]:
            panel(rows)
    return points, faces


def singlet():
    points, faces = garment_cage(BODICE, BACK, FRONT, STRAP)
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
    fit_armholes(vest)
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
