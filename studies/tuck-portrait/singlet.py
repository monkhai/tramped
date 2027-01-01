"""A symmetrical subdivision cage for a sleeveless competition singlet."""

from itertools import pairwise

import bpy
import numpy as np
from forms import ORIGIN, UNIT, bell, drawing, mesh, piping, spline, step, world
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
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
        # Continue each hem column towards the ribs. The waistband
        # climbs sharply here, leaving little room for the lining if
        # the next row slides across the hip instead of up the torso.
        (134.7, 293.5, 63.6),
        (149.5, 286.7, 63.3),
        (164.5, 281.1, 59.9),
        (174, 277.1, 51.7),
        (179.2, 275.2, 37.9),
        (181.8, 274.8, 20.4),
        (182.9, 275, 0),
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


def fit_binding(scene):
    """Roll the binding over both the fabric edge and the posed skin.

    The shoulder is remeshed after the pattern is cut. Use the final
    surface to set the width of the return around tight curves.
    """
    deps = bpy.context.evaluated_depsgraph_get()
    trim = scene.objects['Bound edges']
    arms = (scene.objects['Arm and hand'], scene.objects['Arm and hand.001'])
    pieces = {np.sign(obj.matrix_world[1][1]): obj for obj in arms}
    pieces[0] = scene.objects['Head and neck']
    for path in trim.data.splines:
        points = np.array([pt.co.xyz[:] for pt in path.points])
        side = 1 if points[:, 1].min() > 0 else -1 if points[:, 1].max() < 0 else 0
        skin = pieces[side]
        transform = skin.matrix_world.inverted() @ trim.matrix_world
        back = transform.inverted()
        tree = BVHTree.FromObject(skin, deps)
        near = np.array([back @ tree.find_nearest(transform @ Vector(p))[0] for p in points])
        del tree
        step_to_skin = near - points
        distance = np.linalg.norm(step_to_skin, axis=1)
        # Leave the pattern alone where the original roll already fits.
        pull = np.clip((distance - 0.00162) / np.maximum(distance, 1e-6), 0, 0.46)
        shift = step_to_skin * pull[:, None]
        # Blend the offset along the closed loop to avoid tracing individual
        # facets of the remeshed shoulder. Keep the patterned edge smooth.
        for _ in range(3):
            shift = (np.roll(shift, 1, 0) + 2 * shift + np.roll(shift, -1, 0)) / 4
        centres = points + shift
        contact = np.linalg.norm(near - centres, axis=1)
        # Seat the cord by 0.38 mm and cap its radius at 2.72 mm. A
        # genuinely detached garment should fail the fit check.
        width = np.maximum(0.81 * UNIT, contact + 0.00038)
        for _ in range(3):
            width = np.maximum(width, 0.5 * (np.roll(width, -1) + np.roll(width, 1)))
        for pt, p, r in zip(path.points, centres, width, strict=True):
            pt.co.xyz = p
            pt.radius = min(r, 0.00272) / UNIT


def panel_cut(x, y, lateral):
    """Signed distance across each colour break, positive on orange."""

    def borders(stations):
        row, left, right = spline(stations, 12).T
        return np.interp(y, row, left), np.interp(y, row, right)

    # Cut the two straps on the same bias. The orange narrows over the
    # upper chest and runs out into the binding behind the deltoid.
    rear, front = borders(
        [
            (128, 21, 21),
            (145, 33, 25),
            (161, 51, 32),
            (173, 64, 45.5),
            (183, 73, 54.5),
            (196, 81, 59),
            (208, 87, 62.5),
            (219, 91, 68),
            (235, 98, 86),
        ]
    )
    strap = abs(lateral) - (rear + step(x, 150, 179) * (front - rear))

    # The back edge sweeps onto the lats, then returns over the hip.
    # Carry the insert below the tilted waistband so the cut ends inside it.
    back, chest = borders(
        [
            (192, 151, 140),
            (212, 126, 150),
            (231, 113, 141),
            (256, 103, 129),
            (278, 101, 123),
            (301, 106, 127),
            (319, 114, 135),
            (340, 124, 148),
        ]
    )
    insert = np.minimum(x - back, chest - x)

    # Unwrap the front of the torso to draw the diagonal as a single
    # ribbon from the left strap across the sternum to the right hip.
    axis = 148 - 12 * step(y, 243, 315)
    angle = np.arctan2(lateral, x - axis)
    low, high = borders(
        [
            (145, 1.36, 1.02),
            (164, 0.98, 1.22),
            (179, 0.67, 1.37),
            (196, 0.54, 1.39),
            (218, 0.35, 1.27),
            (235, 0.09, 0.97),
            (251, -0.37, 0.62),
            (269, -0.82, 0.12),
            (285, -1.08, -0.38),
            (303, -1.25, -0.75),
            (323, -1.43, -0.92),
        ]
    )
    sash = 49 * np.minimum(angle - low, high - angle)
    # Round the inside corner where the diagonal joins the strap.
    panel = np.maximum(strap, insert)
    fillet = np.maximum(0, 9 - abs(panel - sash))
    return np.maximum(panel, sash) + fillet**2 / 36


def edge_distance(data):
    """Distance to the actual sewn openings and hem in drawing units."""
    loops = np.empty(len(data.loops), np.int32)
    data.loops.foreach_get('edge_index', loops)
    edges = np.empty((len(data.edges), 2), np.int32)
    data.edges.foreach_get('vertices', edges.ravel())
    rim = edges[np.bincount(loops, minlength=len(edges)) == 1]
    # Include the spans between knots so a narrow seam does not scallop
    # where the control grid stretches across the crown of the shoulder.
    samples = (0, 0.25, 0.5, 0.75, 1)
    tree = KDTree(len(rim) * len(samples))
    for i, (a, b) in enumerate(rim):
        start, end = data.vertices[int(a)].co, data.vertices[int(b)].co
        for t in samples:
            tree.insert(start.lerp(end, t), i)
    tree.balance()
    return np.array([tree.find(v.co)[2] for v in data.vertices]) / UNIT


def shoulder_seam(edge, seam):
    """Pressed return along the binding and a narrow join across the strap."""
    pressed = 0.14 * bell(edge - 5.9, 2.1) - 0.21 * bell(edge - 3.8, 1.28)
    join = 0.23 * bell(seam + 2.1, 2.45) - 0.32 * bell(seam, 1.56)
    return pressed + join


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
    x, y, w = drawing(p).T
    z = abs(w)
    # Cut before displacing the fabric so each border follows its folds.
    cut = panel_cut(x, y, w)
    attr = data.attributes.new('Panel', 'FLOAT', 'POINT')
    attr.data.foreach_set('value', np.clip(cut * 0.1, -1, 1).astype(np.float32))

    # Place the shoulder join on a bias across the top of the trapezius.
    edge = edge_distance(data)
    seam = x - 163 + 0.46 * (z - 45)
    d = shoulder_seam(edge, seam) * step(y, 218, 168)
    d -= 0.16 * bell(cut, 1.74) * step(z, 27, 45)

    # Short folds fan out from the compressed side of the waist. Their
    # ends flatten early on the stretched back and stagger on either hip.
    side = step(z, 39, 64) * step(x, 92, 111) * step(x, 157, 139) * step(y, 328, 311)
    offset = x - 130
    for at, slope, width, depth, reach, shift in [
        (250, 0.19, 3.8, 1.12, 24, -1.7),
        (266, 0.37, 3.1, 1.68, 39, 1.9),
        (275, 0.26, 2.5, 1.39, 25, 0.8),
        (288, 0.51, 3.4, 1.69, 31, -1.4),
        (302, 0.58, 2.6, 1.89, 34, 1.1),
        (311, 0.34, 2.3, 1.26, 23, 0.5),
    ]:
        r = (y - at + slope * offset + 0.005 * offset**2 + shift * w / 65) / width
        fold = 0.73 * bell(r - 1.15, 1.34) - bell(r, 0.91)
        d += side * depth * fold * bell(x - 133, reach)

    # The blades spread in flexion. A few shallow pulls leave each
    # armhole and die away before the taut fabric over the spine.
    back = step(x, 137, 99) * step(y - 0.37 * z, 131, 153) * step(y, 347, 298)
    bound = step(z, 68, 55) + step(z, 55, 68) * step(y, 231, 254)
    d += 0.55 * back * bound * back_relief(y, w)
    for at, slope, radius, depth, shift in [
        (210, 0.51, 4.8, 0.54, 3.7),
        (230, 0.68, 3.3, 0.49, 0.9),
        (266, 0.36, 5.4, 0.64, -4.3),
        (300, 0.62, 3.9, 0.72, 2.2),
        (310, 0.77, 3.2, 0.39, 1.4),
    ]:
        r = (y - at + slope * (z - 37) + 0.004 * (z - 37) ** 2 + shift * w / 55) / radius
        pull = bell(r + 1.16, 1.47) - bell(r, 0.98)
        d += back * bound * depth * pull * bell(z - 52, 19)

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
    d *= step(edge, 1.8, 3.8)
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
    # Fit the armholes before tracing the binding on the finer surface.
    bpy.context.view_layer.objects.active = vest
    vest.modifiers[0].levels = 2
    bpy.ops.object.modifier_apply(modifier=vest.modifiers[0].name)
    fit_armholes(vest)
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
