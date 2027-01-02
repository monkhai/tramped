"""Build the MHR-v3 anatomical foot delta, DQS socks, bakes and review plate.

Run with Blender 4.3 in background mode. Optional paths after -- are the
MHR-v3 root, working directory, and output directory, in that order.
"""
import gzip
import json
import math
import struct
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ROOT = Path(args[0]) if args else Path("/tmp/tramped-mhr-v3")
WORK = Path(args[1]) if len(args) > 1 else ROOT / "collision-feet"
OUT = Path(args[2]) if len(args) > 2 else ROOT / "export"
TEX = OUT / "textures"
for directory in (WORK, TEX):
    directory.mkdir(parents=True, exist_ok=True)

TAU = 2 * math.pi
MAP_SIZE = 1024
CUFF_TOP = -0.745  # Raw Tramped bind frame, shared with trousers.
RING_SIZE = 36
SOCK_WHITE = (0.758, 0.754, 0.741)


def unpack(path):
    raw = gzip.decompress(path.read_bytes())
    assert struct.unpack_from("<4s3I", raw) == (b"ATH5", 89826, 179648, 0)
    cursor = 16

    def stream(dtype, count, delta=True):
        nonlocal cursor
        data = np.frombuffer(raw, dtype=dtype, count=count, offset=cursor)
        cursor += data.nbytes
        return data.cumsum(dtype=dtype) if delta else data

    count = 89826
    triangles = stream("<u4", 3 * 179648).reshape(-1, 3)
    points = stream("<i2", 3 * count).reshape(3, -1).T / 32767.
    stream("<i2", 2 * count)
    panels = stream("u1", 2 * count, False).reshape(2, -1).T / 255.
    bones = stream("u1", 4 * count, False).reshape(4, -1).T
    loads = stream("<u2", 3 * count).reshape(3, -1).T.astype(float) / 65535.
    return points, triangles, panels, bones, np.column_stack((loads, 1 - loads.sum(axis=1)))


def smooth(x, low, high):
    t = np.clip((x - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def gaussian(x, mean, radius):
    return np.exp(-((x - mean) / radius) ** 2)


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-10)


def skin_transforms(palette, bones, weights):
    dq = (palette[bones] * weights[..., None]).sum(axis=1)
    dq /= np.maximum(np.linalg.norm(dq[:, :4], axis=1, keepdims=True), 1e-10)
    r, d = dq[:, :4], dq[:, 4:]
    t = 2 * (r[:, 3:] * d[:, :3] - d[:, 3:] * r[:, :3] + np.cross(r[:, :3], d[:, :3]))
    return r, t


def rotate(q, vectors):
    cross = np.cross(q[:, :3], vectors)
    return vectors + 2 * (q[:, 3:] * cross + np.cross(q[:, :3], cross))


def skin(palette, bones, weights, points, inverse=False):
    q, t = skin_transforms(palette, bones, weights)
    if inverse:
        q[:, :3] *= -1
        return rotate(q, points - t)
    return rotate(q, points) + t


def anatomical_delta(unspread, bind):
    x, y, z = unspread.T
    sign = np.sign(z)
    lateral = abs(z)
    surface = smooth(-bind[:, 1], .580, .750)
    foot = smooth(-y, .817, .890)
    forward = smooth(x, .01, .10)
    heel = (1 - smooth(x, -.052, .005)) * smooth(-y, .883, .929)
    bottom = smooth(-y, .912, .945)
    inside = 1 - smooth(lateral, .018, .062)
    toe = smooth(x, .151, .207)
    waist = gaussian(x, .055, .043) * foot

    # Preserve the loaded heel, lateral ball and longest medial toe as
    # support points. Move the outer toe line proximally in a shallow arc.
    heel_pad = gaussian(x, -.037, .025) * smooth(-y, .920, .947)
    back_round = smooth(-x, .043, .070) * gaussian(y, -.930, .027)
    dx = .0055 * heel + .007 * back_round - .0055 * toe
    dx -= .018 * toe * smooth(lateral, .029, .087)
    dy = .020 * waist * bottom * inside
    dy -= heel_pad * np.maximum(0, y + .947) * .83
    dy -= .0030 * gaussian(x, .036, .049) * gaussian(y, -.871, .026) * foot
    dz = (lateral - .054) * (-.072 * foot - .075 * waist - .18 * heel)
    dz += .0025 * foot + .0015 * forward * foot
    # The close medial wall clears its opposite at the ankle, too.
    dz += .0055 * (1 - smooth(lateral, .013, .032)) * smooth(-y, .720, .754)

    # The outer malleolus sits below and behind the medial malleolus.
    outer = gaussian(x, -.020, .020) * gaussian(y, -.866, .018)
    inner = gaussian(x, .002, .021) * gaussian(y, -.848, .017)
    dz += .0038 * outer * smooth(lateral, .066, .086)
    dz -= .0034 * inner * (1 - smooth(lateral, .030, .046))
    achilles = (1 - smooth(x, -.052, -.029)) * gaussian(y, -.851, .040)
    tendon = gaussian(lateral, .054, .009)
    dx += achilles * (.0040 * (1 - tendon) - .0023 * tendon)
    return np.column_stack((dx, dy, sign * dz)) * surface[:, None]


def instep_delta(bind, bones, weights):
    # Same measured ankle corrective as web/cast/instep.js. It keeps
    # the skin inside the pointed shell in the normal renderer.
    x, y, z = bind.T
    sides = np.sign(z)
    w = np.where(bones[:, 0] == np.where(sides > 0, 10, 16), weights[:, 0], 1 - weights[:, 0])
    half = math.radians(73 / 2)
    theta = 2 * np.arctan2(w * math.sin(half), 1 - w + w * math.cos(half))
    a, b = np.cos(theta), np.sin(theta)
    c, s = math.cos(math.radians(7)), math.sin(math.radians(7))
    side_offset = abs(z) - .078
    h = c * y - s * side_offset + .875
    lateral = s * y + c * side_offset + .078
    depth, front = b * x - a * h, a * x + b * h
    back = smooth(depth, -.075, -.042) * (1 - smooth(front, -.04, .018)) * (1 - smooth(depth, -.005, .115))
    dx = .022 * back * smooth(w, .25, 1.06) + .037 * smooth(depth, -.01, .105) * (1 - .72 * smooth(depth, .10, .235))
    narrow = .43 * smooth(depth, .015, .192) * np.maximum(0, lateral - .018)
    shorten = .013 * smooth(depth, .122, .217) * smooth(lateral, .012, .092) - .058 * back * smooth(w, .16, 1.22)
    dy = b * dx + a * shorten
    result = np.column_stack((a * dx - b * shorten, c * dy - s * narrow, -sides * (s * dy + c * narrow)))
    result[(y >= -.8) | (depth <= -.075)] = 0
    return np.rint(result * 12000) / 12000


def barycentric(point, triangle):
    a, b, c = triangle
    d = np.column_stack((b - a, c - a))
    u, v = np.linalg.lstsq(d, point - a, rcond=None)[0]
    weights = np.maximum(0, [1 - u - v, u, v])
    return weights / weights.sum()


# Centreline starts on the unspread cuff plane. Rotate the section
# continuously from ankle to instep, then hold it upright over the toes.
SECTIONS = np.array([
    [-.005, -.745, .055], [-.005, -.748, .055], [-.005, -.752, .055],
    [-.005, -.759, .055], [-.005, -.783, .052], [-.005, -.808, .050],
    [-.004, -.830, .048], [-.003, -.848, .048], [-.001, -.865, .048],
    [.005, -.881, .050], [.010, -.889, .051], [.017, -.896, .051],
    [.025, -.902, .052], [.034, -.906, .052],
    [.052, -.913, .053], [.072, -.917, .055], [.092, -.920, .056],
    [.111, -.923, .056], [.130, -.926, .057], [.148, -.928, .057],
    [.163, -.929, .053], [.177, -.930, .046], [.187, -.931, .041],
    [.195, -.932, .034], [.199, -.933, .031],
])


def foot_shell(side, unspread, posed, source_bones, source_weights, triangles, standing):
    foot_triangles = triangles[np.all((unspread[triangles, 1] < -.70) & (side * unspread[triangles, 2] > -.005), axis=1)]
    tree = BVHTree.FromPolygons(unspread.tolist(), foot_triangles.tolist(), all_triangles=True)
    foot_ids = np.unique(foot_triangles)
    foot_points = unspread[foot_ids]
    pos, target, indices, weights, uvs = [], [], [], [], []
    centers = SECTIONS.copy()
    centers[:, 2] *= side
    shin_palette = standing[9 if side > 0 else 15]
    shin_rotation = shin_palette[:4][None, :].copy()
    shin_axis = rotate(shin_rotation, np.array([[0, 1, 0]]))[0]
    shin_lateral = rotate(shin_rotation, np.array([[0, 0, 1]]))[0]
    for row in range(6):
        centers[row, 1] = CUFF_TOP + SECTIONS[row, 1] - SECTIONS[0, 1]
        q = skin(standing, np.array([[9 if side > 0 else 15]]), np.ones((1, 1)), centers[row:row + 1], inverse=True)[0]
        q[1] = centers[row, 1]
        centers[row] = skin(standing, np.array([[9 if side > 0 else 15]]), np.ones((1, 1)), q[None, :])[0]
    for row in range(len(centers) - 6, len(centers)):
        x = centers[row, 0]
        section = foot_points[abs(foot_points[:, 0] - x) < .004]
        centers[row, 1:] = (section[:, 1:].min(axis=0) + section[:, 1:].max(axis=0)) / 2
    angles = np.linspace(0, TAU, RING_SIZE + 1)
    rings = len(centers)
    count = len(angles)
    distances = np.r_[0, np.cumsum(np.linalg.norm(np.diff(centers, axis=0), axis=1))]
    v_coords = .97 - .91 * distances / (distances[-1] + .007)

    def shell_vertex(hit, direction, face, thickness, uv):
        tri = foot_triangles[face]
        factor = barycentric(hit, unspread[tri])
        destination = factor @ posed[tri]
        base_tri = unspread[tri]
        moved_tri = posed[tri]
        # Transfer the shell thickness in the local rotation of the skin
        # triangle, independently from the interpolated skin weights.
        before_normal = unit(np.cross(base_tri[1] - base_tri[0], base_tri[2] - base_tri[0]))
        after_normal = unit(np.cross(moved_tri[1] - moved_tri[0], moved_tri[2] - moved_tri[0]))
        turning = Vector(before_normal).rotation_difference(Vector(after_normal))
        posed_direction = np.array(turning @ Vector(direction))
        all_weights = np.bincount(
            source_bones[tri].ravel(), (source_weights[tri] * factor[:, None]).ravel(), minlength=47
        )
        strongest = np.argsort(-all_weights, kind="stable")[:4]
        influence = all_weights[strongest]
        pos.append(hit + direction * thickness)
        target.append(destination + posed_direction * thickness)
        indices.append(strongest)
        weights.append(influence / influence.sum())
        uvs.append(uv)

    for row, center in enumerate(centers):
        # The first six rings stay horizontal through the cuff and ankle.
        tangent = centers[min(row + 1, rings - 1)] - centers[max(0, row - 1)]
        sagittal = unit(np.array([-tangent[1], tangent[0], 0.]))
        if row >= rings - 6:
            sagittal = np.array([0., 1., 0.])
        for j, angle in enumerate(angles):
            direction = sagittal * math.cos(angle) + [0, 0, math.sin(angle)]
            if row < 6:
                direction = np.array([math.cos(angle), 0, 0]) + shin_lateral * math.sin(angle)
            hit, normal, face, _ = tree.ray_cast(center, direction, .17)
            if face is None:
                # Near the oblique toe tip, a station can lie just above
                # the toe surface. Start the ray below the local midline.
                shifted = center + [0, -.003, 0]
                hit, normal, face, _ = tree.ray_cast(shifted, direction, .17)
            if face is None:
                raise ValueError(f"Sock profile missed the foot at row {row}, angle {j}, side {side}")
            normal = np.array(normal)
            shell_direction = unit(.58 * direction + .42 * normal * np.sign(np.dot(normal, direction)))
            if row < 6:
                shell_direction = unit(shell_direction - shin_axis * np.dot(shell_direction, shin_axis))
            cuff = 1 - smooth(row, 2, 6)
            welt = [.0028, .0037, .0039, .0028][row] if row < 4 else .0023
            rib = .00033 * math.cos(18 * angle) * cuff
            arch = .00029 * gaussian(row, 15.4, 2.1) * math.cos(12 * angle)
            toe_link = .00039 * gaussian(row, 21.75 + 0.65 * math.sin(angle) * side, .70)
            shell_vertex(np.array(hit), shell_direction, face, welt + rib + arch + toe_link, (j / RING_SIZE, v_coords[row]))

    # The open turned rim sits inside the top welt and rolls into its
    # return. The toe cap follows the point of the longest medial toe.
    tip = unspread[foot_ids[np.argmax(unspread[foot_ids, 0])]]
    for j in range(count):
        k = (rings - 1) * count + j
        end = tip * .8 + np.array(pos[k]) * .2
        end[0] += .0017
        point, normal, face, _ = tree.find_nearest(end)
        outward = unit(end - np.array(point))
        shell_vertex(np.array(point), outward, face, max(.002, np.linalg.norm(end - np.array(point))), (j / RING_SIZE, .025))
    tip_point, _, tip_face, _ = tree.find_nearest(tip)
    shell_vertex(np.array(tip_point), np.array([1., 0., 0.]), tip_face, .0023, (.5, .010))

    toe_tip_id = len(pos) - 1
    inner_start = len(pos)
    for depth, radius, v in ((.0006, .0015, .983), (.004, .0006, .994)):
        for j, angle in enumerate(angles):
            direction = np.array([math.cos(angle), 0, 0]) + shin_lateral * math.sin(angle)
            hit, _, face, _ = tree.ray_cast(centers[0] - shin_axis * depth, direction, .17)
            shell_vertex(np.array(hit), direction, face, radius, (j / RING_SIZE, v))

    faces = []
    chart = np.asarray(uvs)
    rings_pos = np.asarray(pos)[:rings * count].reshape(rings, count, 3)
    chords = np.linalg.norm(np.diff(rings_pos, axis=1), axis=2)
    arc = np.pad(np.cumsum(chords, axis=1), ((0, 0), (1, 0)))
    arc /= arc[:, -1:]
    for row in range(rings):
        chart[row * count:(row + 1) * count, 0] = .64 * chart[row * count:(row + 1) * count, 0] + .36 * arc[row]
    uvs = chart.tolist()
    for row in range(rings):
        for col in range(RING_SIZE):
            a = row * count + col
            b = a + count
            faces.extend(((a, b, a + 1), (a + 1, b, b + 1)))
    for col in range(RING_SIZE):
        a = rings * count + col
        faces.append((a, toe_tip_id, a + 1))
        for outer, inner in ((0, inner_start), (inner_start, inner_start + count)):
            a, b = outer + col, inner + col
            faces.extend(((a, a + 1, b), (a + 1, b + 1, b)))

    # Ensure outward winding regardless of the source body's winding.
    vectors = np.array(pos)
    a, b, c = vectors[np.asarray(faces[0])]
    if np.dot(np.cross(b - a, c - a), a - centers[0]) < 0:
        faces = [f[::-1] for f in faces]
    return [np.asarray(data) for data in (pos, target, indices, weights, uvs, faces)]


def subdivide_silhouette(standing, pointed, bones, weights, uv, faces, skin_points):
    stride = RING_SIZE + 1
    cap = len(SECTIONS) * stride
    pole = cap + stride
    broad = (len(SECTIONS) - 3) * stride
    old_fan = [tuple(face) for face in faces if pole in face]
    fan_direction = (cap, pole, cap + 1) == old_fan[0]

    # The very small last two stations can fold under full point. Start
    # the terminal dome at the last broad, vertically coherent section.
    triangles = [tuple(f) for f in faces if max(f) < broad + stride or max(f) > pole]
    def smooth_heel_turn(pt, airborne):
        x, y, z = pt
        if airborne:
            # Actual +8° studio outline traverses this plantar turn
            # between y=-.930 and -.957. Ease both sides of the turn.
            depth = np.clip((-.929 - y) / .031, 0, 1)
            curve = -.0563 + .0245 * depth ** 1.68
            patch = gaussian(y, -.941, .021) * gaussian(abs(z), .070, .031)
            pt[0] += float(patch * np.clip(curve - x, -.0042, .0036)) * smooth(-x, .021, .044)
        else:
            pt = soften_standing_heel(pt[None, :], skin_points)[0]
        return pt

    # Adjust the old corner before interpolating its two incident
    # edges. Leaving that vertex in place preserves the kink.
    standing = standing.copy()
    pointed = pointed.copy()
    for row in range(8, 14):
        for j in range(12, 25):
            index = row * stride + j
            standing[index] = smooth_heel_turn(standing[index], False)
            pointed[index] = smooth_heel_turn(pointed[index], True)
    positions, targets, indices, loads, texcoords = [list(arr) for arr in (standing, pointed, bones, weights, uv)]
    stand_normals, air_normals = vertex_normals(standing, faces), vertex_normals(pointed, faces)

    def add_vertex(rest, air, joint_ids, source_weights, chart):
        index = len(positions)
        joint_load = np.bincount(joint_ids, source_weights, minlength=47)
        strongest = np.argsort(-joint_load, kind="stable")[:4]
        positions.append(rest)
        targets.append(air)
        indices.append(strongest)
        loads.append(joint_load[strongest] / joint_load[strongest].sum())
        texcoords.append(chart)
        return index

    def curve_samples(shape, normals, a, b, t):
        p0, p1 = shape[a], shape[b]
        chord = p1 - p0
        first, second = normals[a], normals[b]
        tangent0 = chord - np.dot(chord, first) * first
        tangent1 = chord - np.dot(chord, second) * second
        h = t * t * (3 - 2 * t)
        curve = (1 - h) * p0 + h * p1 + t * (1 - t) ** 2 * tangent0 - t * t * (1 - t) * tangent1
        linear = (1 - t) * p0 + t * p1
        normal = unit((1 - t) * first + t * second)
        return linear + normal * np.clip(np.dot(curve - linear, normal), 0, .0038)


    # Refine both sides of the calcaneal turn and its long diagonal.
    # Subsegments follow geometric tangents instead of the old edge.
    edges = []
    for row in range(8, 14):
        for col in range(12, 25):
            a, b = row * stride + col, (row + 1) * stride + col
            edges.append((a, b, 2 if 10 <= row <= 12 and 15 <= col <= 21 else 1))
            if 9 <= row <= 12 and 14 <= col <= 21:
                edges.append((a + 1, b, 3 if row == 12 and col in (15, 16, 17) else 1))
    for a, b, sections in edges:
        adjacent = [i for i, triangle in enumerate(triangles) if a in triangle and b in triangle]
        if not adjacent:
            continue
        chain = [a]
        for t in np.linspace(0, 1, sections + 2)[1:-1]:
            rest = smooth_heel_turn(curve_samples(standing, stand_normals, a, b, t), False)
            air = smooth_heel_turn(curve_samples(pointed, air_normals, a, b, t), True)
            chain.append(add_vertex(rest, air, np.r_[bones[a], bones[b]],
                                    np.r_[(1 - t) * weights[a], t * weights[b]], (1 - t) * uv[a] + t * uv[b]))
        chain.append(b)
        for i in adjacent:
            triangle = triangles[i]
            for edge in range(3):
                first, second, other = triangle[edge], triangle[(edge + 1) % 3], triangle[(edge + 2) % 3]
                if {first, second} != {a, b}:
                    continue
                sequence = chain if first == a else chain[::-1]
                fan = [(j, k, other) for j, k in zip(sequence[:-1], sequence[1:])]
                triangles[i] = fan[0]
                triangles.extend(fan[1:])
                break

    rim = np.arange(broad, broad + stride)
    center_rest = standing[rim[:-1]].mean(axis=0)
    center_air = pointed[rim[:-1]].mean(axis=0)
    apex_rest = center_rest.copy()
    apex_rest[0] = standing[broad:pole + 1, 0].max()
    apex_rest[2] = .78 * center_rest[2] + .22 * standing[pole, 2]
    apex_air = center_air.copy()
    apex_air[1] = pointed[broad:pole + 1, 1].min()
    apex_air[2] = .70 * center_air[2] + .30 * pointed[pole, 2]
    positions[pole], targets[pole] = apex_rest, apex_air
    rings = [rim]

    def dome_sample(shape, center, apex, i, phase, axial):
        reach = math.sin(phase)
        radial = (shape[i] - center) * math.cos(phase)
        if axial == 1:
            radial[2] *= .845
            radial[0] *= .97
        point = center + radial + reach * (apex - center)
        side_axes = [k for k in range(3) if k != axial]
        radial_dir = np.zeros(3)
        radial_dir[side_axes] = unit(radial[side_axes])
        point += .0015 * math.sin(2 * phase) * radial_dir
        if axial == 1:
            point[0] += .0011 * math.sin(2 * phase)
        point[axial] = (1 - reach) * shape[i, axial] + reach * apex[axial]
        if axial == 1:
            side = np.sign(apex[2])
            toe_medial = (1 - smooth(side * point[2], .019, .038)) * gaussian(point[1] - apex[1], .006, .009)
            point[2] -= side * .00235 * toe_medial
            point[0] -= .00075 * toe_medial * (1 - smooth(point[0], .009, .028))
            plantar = (1 - smooth(point[0], .001, .015)) * gaussian(point[1] - apex[1], .015, .011)
            point[0] -= .0025 * plantar
        return point

    for section in (.19, .37, .55, .72, .87):
        phase = section * math.pi / 2
        reach = math.sin(phase)
        ring = []
        for i in rim:
            rest = dome_sample(standing, center_rest, apex_rest, i, phase, 0)
            air = dome_sample(pointed, center_air, apex_air, i, phase, 1)
            chart = (uv[i, 0], (1 - reach) * uv[i, 1] + reach * uv[pole, 1])
            ring.append(add_vertex(rest, air, np.r_[bones[i], bones[pole]],
                                   np.r_[(1 - reach) * weights[i], reach * weights[pole]], chart))
        rings.append(ring)
    cap_faces = []
    for outer, inner in zip(rings[:-1], rings[1:]):
        for col in range(RING_SIZE):
            a, b = outer[col:col + 2]
            c, d = inner[col:col + 2]
            cap_faces.extend(((a, c, b), (b, c, d)))
    for col in range(RING_SIZE):
        cap_faces.append((rings[-1][col], pole, rings[-1][col + 1]))
    triangles.extend(cap_faces if fan_direction else [face[::-1] for face in cap_faces])
    used, elements = np.unique(triangles, return_inverse=True)
    shell_air = np.asarray(targets)[used]
    x, y, z = shell_air.T
    heel_turn = gaussian(y, -.947, .012) * gaussian(abs(z), .082, .021) * smooth(-x, .026, .046)
    x += .00110 * np.tanh((y + .947) / .0105) * heel_turn
    bump = gaussian(y, -.935, .013) * smooth(abs(z), .080, .101) * smooth(-x, .027, .047)
    z -= np.sign(z) * .0008 * bump
    shell_faces = elements.reshape(-1, 3)
    shell_air = fair_calcaneus(relax_pointed_heel(shell_air, shell_faces), shell_faces)
    return [np.asarray(positions)[used], shell_air, np.asarray(indices)[used], np.asarray(loads)[used],
            np.asarray(texcoords)[used], shell_faces]


def relax_pointed_heel(points, faces):
    x, y, z = points.T
    heel = gaussian(y, -.939, .018) * (1 - smooth(x, -.039, -.022))
    heel *= smooth(abs(z), .034, .054) * smooth(-y, .897, .916)
    edges = np.concatenate((faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]))
    edges = np.unique(np.concatenate((edges, edges[:, ::-1])), axis=0)
    a, b = edges.T
    length = np.linalg.norm(points[a] - points[b], axis=1)
    weight = 1 / np.maximum(length, .0018)
    total = np.bincount(a, weights=weight, minlength=len(points))
    normals = vertex_normals(points, faces)
    result = points.copy()
    for _ in range(4):
        flow = np.zeros_like(points)
        np.add.at(flow, a, (result[b] - result[a]) * weight[:, None])
        flow /= np.maximum(total[:, None], 1e-6)
        relief = heel * np.clip(.31 * (flow * normals).sum(axis=1), -.00034, .00034)
        result += normals * relief[:, None]
    return result


def fair_calcaneus(points, faces):
    # Fit the posterior heel as one locally curved surface rather than
    # allowing the irregular fan edges to set the calcaneus outline.
    result = points.copy()
    x, y, z = points.T
    normals = vertex_normals(points, faces)
    posterior = smooth(-normals[:, 0], .12, .56)
    area = gaussian(y, -.946, .022) * (1 - smooth(x, -.037, -.024)) * posterior
    area *= smooth(-y, .906, .920) * (1 - smooth(-y, .972, .985))
    source = (x < -.018) & (y < -.902) & (y > -.991) & (normals[:, 0] < -.08)
    for i in np.flatnonzero(area > .03):
        dy = (y - y[i]) / .017
        dz = (z - z[i]) / .013
        distance = dy * dy + dz * dz
        neighbors = source & (distance < 3.4)
        if np.count_nonzero(neighbors) < 11:
            continue
        a, b = dy[neighbors], dz[neighbors]
        basis = np.column_stack((np.ones(len(a)), a, b, a * a, a * b, b * b))
        weight = np.exp(-distance[neighbors] * .73)
        field = np.linalg.lstsq(basis * weight[:, None], x[neighbors] * weight, rcond=None)[0]
        offset = np.clip(field[0] - x[i], -.0019, .0019)
        result[i, 0] += area[i] * offset
    return result


def vertex_normals(pos, faces, angle_weighted=True):
    a, b, c = pos[faces].transpose(1, 0, 2)
    face_normals = np.cross(b - a, c - a)
    if angle_weighted:
        face_normals = unit(face_normals)
    normal = np.zeros_like(pos)
    triangles = (a, b, c)
    for i in range(3):
        edge1 = triangles[(i + 1) % 3] - triangles[i]
        edge2 = triangles[(i + 2) % 3] - triangles[i]
        if angle_weighted:
            angle = np.arctan2(np.linalg.norm(np.cross(edge1, edge2), axis=1), (edge1 * edge2).sum(axis=1))
            np.add.at(normal, faces[:, i], face_normals * angle[:, None])
        else:
            np.add.at(normal, faces[:, i], face_normals)
    # Every UV split at the rim and the cap shares its shading normal.
    # Round only to weld numerically coincident copies of a vertex.
    _, mids, counts = np.unique(np.rint(pos * 1e8).astype(np.int64), axis=0,
                                return_inverse=True, return_counts=True)
    if counts.max() > 1:
        shared = np.zeros((len(counts), 3))
        np.add.at(shared, mids, normal)
        normal = shared[mids]
    return unit(normal)


def relax_shell(vertices, count):
    # Soften the transition around the calcaneus in each posed frame.
    # The top welt, return, toe link and lateral high points retain
    # their definition. Correct any uncovered skin in the next pass.
    result = vertices.copy()
    rings = result[:len(SECTIONS) * count].reshape(len(SECTIONS), count, 3)
    for _ in range(3):
        rows = rings[:, :-1].copy()
        angular = (np.roll(rows, 1, axis=1) + np.roll(rows, -1, axis=1)) / 2
        axial = (rows[:-2] + rows[2:]) / 2
        for i in range(4, len(SECTIONS) - 3):
            heel = float(gaussian(i, 10.8, 3.8))
            rings[i, :-1] += .16 * (angular[i] - rows[i]) + .44 * heel * (axial[i - 1] - rows[i])
        rings[:, -1] = rings[:, 0]
    return result


def round_pointed_profile(points, side):
    # Sculpt in the takeoff frame before inverting the blended DQ.
    # Fill the sharp plantar undercut over the length of the arch, and
    # round the little-toe edge without moving the medial hallux.
    result = points.copy()
    x, y, z = result.T
    heel_arch = gaussian(y, -.971, .026) * (1 - smooth(x, -.024, .011))
    x -= .0140 * heel_arch
    tip_y = y.min()
    distal = 1 - smooth(y - tip_y, .008, .050)
    tip_z = side * z[np.argmin(y)]
    little_toe = smooth(side * z, tip_z + .003, tip_z + .016)
    toe_end = (1 - smooth(y - tip_y, .028, .052)) * smooth(y - tip_y, .001, .013)
    z += side * .0120 * toe_end * little_toe
    x -= .0015 * distal * (1 - smooth(x, -.006, .021))
    return result


def soften_standing_heel(points, skin_points):
    polished = points.copy()
    x, y, z = polished.T
    floor = skin_points[:, 1].min() - .0041
    radius = .023
    back = -.057
    heel_y = (floor + radius - y) / radius
    curve = back + radius * (1 - np.sqrt(np.maximum(0., 1 - heel_y * heel_y)))
    centerline = gaussian(abs(z), .053, .023)
    heel = smooth(-x, .024, .046) * centerline * smooth(heel_y, -.10, .16)
    heel *= (1 - smooth(heel_y, .91, 1.06))
    x += heel * np.clip(curve - x, -.005, 0)
    return polished


def polish_pointed_edges(points, side):
    polished = points.copy()
    stride = RING_SIZE + 1
    cap = (len(SECTIONS) + 1) * stride
    cap_ring = polished[cap - stride:cap - 1]
    tip = polished[cap]
    # The fan ends in the center of the corrective toe cap. Carry the
    # neighboring rim into that curve to avoid a separate distal spike.
    rim_center = cap_ring.mean(axis=0)
    tip += .36 * (rim_center - tip)
    around = (np.roll(cap_ring, 1, axis=0) + np.roll(cap_ring, -1, axis=0)) * .5
    cap_ring += .29 * (around - cap_ring)
    polished[cap - 1] = cap_ring[0]

    rings = polished[:len(SECTIONS) * stride].reshape(-1, stride, 3)
    for ring in rings[5:16]:
        row = ring[:-1]
        adjacent = (np.roll(row, 1, axis=0) + np.roll(row, -1, axis=0)) * .5
        ankle = gaussian(row[:, 1], -.867, .055) * smooth(side * row[:, 2], .057, .091)
        row += .38 * ankle[:, None] * (adjacent - row)
        ring[-1] = row[0]
    return polished


def trim_pointed_toe(points, skin_points):
    # The loft is wider over the little toes, but its plantar and
    # dorsal profiles still follow the distal skin closely.
    result = points.copy()
    tip_y = points[:, 1].min()
    for vertex in result:
        depth = vertex[1] - tip_y
        if not .004 < depth < .035:
            continue
        cross_section = skin_points[abs(skin_points[:, 1] - vertex[1]) < .0024, 0]
        if len(cross_section) < 6:
            continue
        fitted = np.clip(vertex[0], cross_section.min() - .0013, cross_section.max() + .0013)
        vertex[0] += (fitted - vertex[0]) * (1 - smooth(depth, .023, .035)) * smooth(depth, .004, .008)
    return result


def fit_outer_envelope(vertices, faces, skin_points, clearance=.00054, iterations=10, step_cap=.0025):
    # A loft whose ring vertices clear the body can still bridge across
    # the heel or arch between rings. Expand only those triangles where
    # the actual underlying surface reaches the shell.
    fitted = vertices.copy()
    stride = RING_SIZE + 1
    cap = stride * (len(SECTIONS) + 1)
    for _ in range(iterations):
        tree = BVHTree.FromPolygons(fitted.tolist(), faces.tolist(), all_triangles=True)
        direction = vertex_normals(fitted, faces, angle_weighted=False)
        raises = np.zeros(len(fitted))
        for point in skin_points:
            hit, normal, face, _ = tree.find_nearest(point)
            signed = (Vector(point) - hit).dot(normal)
            if signed > .0001 - clearance:
                vertices_on_face = faces[face]
                compensation = np.maximum(.52, direction[vertices_on_face] @ np.asarray(normal))
                raises[vertices_on_face] = np.maximum(raises[vertices_on_face], (signed + clearance) / compensation)
        raises[:3 * stride] = 0
        raises[cap + 1:cap + 1 + 2 * stride] = 0
        if raises.max() < .00006:
            break
        for start in range(0, cap, stride):
            end = start + RING_SIZE
            raises[start] = raises[end] = max(raises[start], raises[end])
        fitted += direction * np.minimum(step_cap, raises[:, None])
    return fitted


def contains_surface_point(envelope, point):
    # A signed nearest-face test can point inward at a tight, nonconvex
    # part of the toe. Confirm flagged samples by independent ray parity.
    directions = ((1, .11, .23), (-.08, .07, .99), (-.9, .2, -.4), (.1, -1, .1))
    inside = 0
    for components in directions:
        direction = Vector(components).normalized()
        origin = Vector(point)
        hits = 0
        for _ in range(24):
            hit, _, triangle, _ = envelope.ray_cast(origin, direction, .60)
            if triangle is None:
                break
            hits += 1
            origin = hit + direction * .00001
        inside += hits % 2
    return inside >= 3


def fit_hidden_sock_skin(source, rest, body_bones, body_weights, ankle_correction, triangles, meshes, palette):
    # Preserve the approved exterior. Give concealed skin under the
    # toe dome and rolled ankle cuff a small clearance reserve.
    toe = (source[:, 0] > .138) & (source[:, 1] < -.848)
    ankle = (source[:, 1] >= -.826) & (source[:, 1] < -.753)
    protected = toe | ankle
    toe_triangles = triangles[np.any(toe[triangles], axis=1) & np.all(source[triangles, 1] < -.82, axis=1)]
    ankle_triangles = triangles[np.any(ankle[triangles], axis=1) &
                                np.all((source[triangles, 1] < -.753) & (source[triangles, 1] >= -.831), axis=1)]
    collision_shapes = []
    for name, dq in palette.items():
        for side, (bind, morph, bones, weights, _, faces) in zip((1, -1), meshes):
            outer = skin(dq, bones, weights, bind if name == "standing" else morph)
            envelope = BVHTree.FromPolygons(outer.tolist(), faces.tolist(), all_triangles=True)
            for label, region in (("toe", toe_triangles), ("under-welt shin", ankle_triangles)):
                side_triangles = region[np.all(side * source[region, 2] > 0, axis=1)]
                collision_shapes.append((name, side, label, dq, side_triangles, envelope, outer, faces))

    fitted = rest.copy()
    standing = skin(palette["standing"], body_bones, body_weights, rest)
    toe_factor = smooth(standing[:, 0], .139, .197) * toe
    toe_median = .055 - .019 * smooth(standing[:, 0], .147, .204)
    reserve = np.column_stack((
        -.0010 * toe_factor,
        -.064 * toe_factor * (standing[:, 1] + .932),
        -.089 * toe_factor * (abs(standing[:, 2]) - toe_median) * np.sign(standing[:, 2]),
    ))
    collar = smooth(-source[:, 1], .753, .767) * (1 - smooth(-source[:, 1], .794, .826)) * ankle
    reserve[:, 0] -= .025 * collar * (standing[:, 0] + .007)
    reserve[:, 2] -= .034 * collar * (abs(standing[:, 2]) - .050) * np.sign(standing[:, 2])
    fitted += skin(palette["standing"], body_bones, body_weights, standing + reserve, inverse=True) - rest

    for iteration in range(8):
        edits = np.zeros_like(fitted)
        strength = np.zeros(len(fitted))
        count = 0
        for name, side, label, dq, skin_faces, envelope, outer, faces in collision_shapes:
            instep = 0 if name == "standing" else ankle_correction
            body = skin(dq, body_bones, body_weights, fitted + instep)
            body_surface = BVHTree.FromPolygons(body.tolist(), skin_faces.tolist(), all_triangles=True)
            overlaps = envelope.overlap(body_surface)
            count += len(overlaps)
            for shell_face, body_face in overlaps:
                face = outer[faces[shell_face]]
                normal = unit(np.cross(face[1] - face[0], face[2] - face[0]))
                if not contains_surface_point(envelope, face.mean(axis=0) - .0006 * normal):
                    normal *= -1
                for i in skin_faces[body_face]:
                    if not protected[i]:
                        continue
                    signed = np.dot(body[i] - face[0], normal)
                    amount = np.clip(signed + .00068, .00018, .00120)
                    if amount <= strength[i]:
                        continue
                    wanted = body[i:i + 1] - amount * normal
                    q = skin(dq, body_bones[i:i + 1], body_weights[i:i + 1], wanted, inverse=True)[0]
                    edits[i] = q - (fitted[i] + (0 if name == "standing" else ankle_correction[i]))
                    strength[i] = amount
        print(f"Hidden sock skin correction pass {iteration + 1}: {count} intersecting triangle pairs", flush=True)
        if count == 0:
            break
        fitted += edits

    revised = np.rint((fitted - source) * 12000).astype("<i2")
    refined = source + revised.astype(float) / 12000
    for name, side, label, dq, skin_faces, envelope, _, _ in collision_shapes:
        point = skin(dq, body_bones, body_weights, refined + (0 if name == "standing" else ankle_correction))
        body_surface = BVHTree.FromPolygons(point.tolist(), skin_faces.tolist(), all_triangles=True)
        intersections = envelope.overlap(body_surface)
        print(f"{name} {side:+d} {label}: {len(intersections)} quantized skin / shell triangle crossings", flush=True)
        assert not intersections, (name, side, label, len(intersections))
    return revised, refined


def load_plant(vertices, skin_points):
    # Set the compressed sock under the heel and metatarsal heads to
    # the same support plane without flattening the medial arch.
    result = vertices.copy()
    x, y, _ = result.T
    plane = skin_points[:, 1].min() - .0041
    for low, high in ((-.064, -.020), (.103, .156)):
        patch = (x >= low) & (x <= high)
        minimum = y[patch].min()
        blend = (1 - smooth(y, minimum, minimum + .007)) * (
            smooth(x, low - .016, low) * (1 - smooth(x, high, high + .018))
        )
        y += (plane - minimum) * blend
    y[:] = np.maximum(y, plane)
    return result


def as_blender(points):
    return points[:, [0, 2, 1]] * [1, -1, 1]


def mesh_object(name, points, faces, uvs=None, normals=None):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(as_blender(points).tolist(), [], faces.tolist())
    mesh.update()
    for poly in mesh.polygons:
        poly.use_smooth = True
    if normals is not None:
        mesh.normals_split_custom_set_from_vertices(as_blender(normals).tolist())
    if uvs is not None:
        layer = mesh.uv_layers.new(name="Cotton")
        loop_idxs = np.empty(len(mesh.loops), dtype=np.int32)
        mesh.loops.foreach_get("vertex_index", loop_idxs)
        layer.data.foreach_set("uv", uvs[loop_idxs].astype(np.float32).ravel())
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def smooth_heel_normals(points, faces, palette, bones, weights, pointed):
    normals = vertex_normals(points, faces)
    rotation, offset = skin_transforms(palette, bones, weights)
    posed = rotate(rotation, points) + offset
    n = rotate(rotation, normals)
    x, y, z = posed.T

    # Reduce the shading jumps between the heel fan and the adjoining
    # curved surface. Keep the shaft, toe and entire silhouette intact.
    centre, blend = (-.941, .88) if pointed else (-.932, .71)
    patch = gaussian(y, centre, .026) * smooth(-x, .018, .038)
    patch *= smooth(-y, .897, .920) * (1 - smooth(-y, .960, .988))
    neighbors = (y < -.888) & (y > -.996) & (x < -.007)
    result = normals.copy()
    rotation[:, :3] *= -1
    for i in np.flatnonzero(patch > .035):
        distance = np.sum(((posed - posed[i]) / .020) ** 2, axis=1)
        close = neighbors & (distance < 4.0)
        alignment = smooth(n[close] @ n[i], -.24, .20)
        influence = np.exp(-.8 * distance[close]) * alignment
        local = unit((n[close] * influence[:, None]).sum(axis=0))
        influence = blend * patch[i]
        desired = unit((1 - influence) * n[i] + influence * local)
        result[i] = rotate(rotation[i:i + 1], desired[None, :])[0]
    return result



def write_glb(path, meshes, palettes):
    # The glTF Blender exporter does not expose generic FLOAT VEC4 mesh
    # attributes. Pack the original values into standard GLB accessors.
    data = bytearray()
    views, accessors, primitives = [], [], []

    def add(array, dtype, fmt, component, target=None, bounds=False):
        while len(data) % 4:
            data.append(0)
        encoded = np.ascontiguousarray(array, dtype=dtype).tobytes()
        view = dict(buffer=0, byteOffset=len(data), byteLength=len(encoded))
        if target:
            view["target"] = target
        views.append(view)
        data.extend(encoded)
        accessor = dict(bufferView=len(views) - 1, componentType=component, count=len(array), type=fmt)
        if bounds:
            accessor["min"] = array.min(axis=0).astype(float).tolist()
            accessor["max"] = array.max(axis=0).astype(float).tolist()
        accessors.append(accessor)
        return len(accessors) - 1

    for bind, pointed, bones, weights, uv, faces in meshes:
        gltf_uv = uv.copy()
        gltf_uv[:, 1] = 1 - gltf_uv[:, 1]
        normal = smooth_heel_normals(bind, faces, palettes["standing"], bones, weights, pointed=False)
        pointed_normal = smooth_heel_normals(pointed, faces, palettes["takeoff"], bones, weights, pointed=True)
        attrs = {
            "POSITION": add(bind, "<f4", "VEC3", 5126, 34962, True),
            "NORMAL": add(normal, "<f4", "VEC3", 5126, 34962),
            "TEXCOORD_0": add(gltf_uv, "<f4", "VEC2", 5126, 34962),
            "_CAST_INDEX": add(bones, "<f4", "VEC4", 5126, 34962),
            "_CAST_WEIGHT": add(weights, "<f4", "VEC4", 5126, 34962),
        }
        morph = {
            "POSITION": add(pointed - bind, "<f4", "VEC3", 5126, bounds=True),
            "NORMAL": add(pointed_normal - normal, "<f4", "VEC3", 5126),
        }
        primitives.append(dict(attributes=attrs, indices=add(faces.ravel(), "<u2", "SCALAR", 5123, 34963),
                               material=0, targets=[morph]))
    gltf = {
        "asset": {"version": "2.0", "generator": "Tramped MHR-v3 competition socks"},
        "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0, "name": "Competition socks"}],
        "meshes": [{"primitives": primitives, "weights": [0.0], "extras": {"targetNames": ["pointed"]}}],
        "materials": [{
            "name": "Warm white competition cotton",
            "extras": {"mhrSockDiffuseInAoGreen": True},
            "pbrMetallicRoughness": {"baseColorFactor": [*SOCK_WHITE, 1], "metallicFactor": 0, "roughnessFactor": .82},
        }],
        "bufferViews": views, "accessors": accessors, "buffers": [{"byteLength": len(data)}],
    }
    encoded = json.dumps(gltf, separators=(",", ":")).encode()
    encoded += b" " * (-len(encoded) % 4)
    data += b"\0" * (-len(data) % 4)
    with path.open("wb") as glb:
        glb.write(struct.pack("<4sII", b"glTF", 2, 28 + len(encoded) + len(data)))
        glb.write(struct.pack("<I4s", len(encoded), b"JSON"))
        glb.write(encoded)
        glb.write(struct.pack("<I4s", len(data), b"BIN\0"))
        glb.write(data)


def new_map(name):
    image = bpy.data.images.new(name, width=MAP_SIZE, height=MAP_SIZE, alpha=False)
    image.colorspace_settings.name = "Non-Color"
    return image


def pixels(image):
    rgba = np.empty(len(image.pixels), dtype=np.float32)
    image.pixels.foreach_get(rgba)
    return rgba.reshape(image.size[1], image.size[0], 4)


def save_map(image, name, rgb=None):
    if rgb is not None:
        channel = np.ones((MAP_SIZE, MAP_SIZE, 4), dtype=np.float32)
        channel[..., :3] = rgb
        image.pixels.foreach_set(channel.ravel())
    image.filepath_raw = str(TEX / name)
    image.file_format = "JPEG"
    image.save()


def cotton_material():
    material = bpy.data.materials.new("Competition cotton")
    material.diffuse_color = (*SOCK_WHITE, 1)
    material.use_nodes = True
    nodes = material.node_tree.nodes
    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*SOCK_WHITE, 1)
    bsdf.inputs["Roughness"].default_value = .82
    bsdf.inputs["Sheen Weight"].default_value = .22
    return material


def textile_fields(u, v):
    theta = TAU * u
    stretch = smooth(v, .26, .55)
    rib = .17 + .47 * smooth(v, .70, .91) + .23 * gaussian(v, .475, .042)
    knit = (
        .61 * np.cos(TAU * 64 * u + .48 * np.sin(TAU * 41 * v)) +
        .39 * np.cos(TAU * 64 * u + .72 + .48 * np.sin(TAU * 41 * v))
    ) * rib
    stitch = gaussian(v, .17 + .025 * np.sin(theta), .004)
    heel_dart = gaussian(v, .635 + .048 * np.cos(theta), .006) * smooth(-np.cos(theta), .41, .90)
    heel_patch = gaussian(v, .633, .094) * smooth(-np.cos(theta), .22, .84)
    sole = smooth(-np.cos(theta), .55, .9) * (1 - smooth(v, .56, .67))
    grip = np.maximum(0, np.cos(TAU * 58 * u) * np.cos(TAU * 125 * v)) ** 4
    height = (.41 + .27 * stretch) * knit + .25 * stitch + .31 * heel_dart + .12 * grip * sole
    rough = .828 - .025 * heel_patch - .018 * (1 - smooth(v, .095, .19)) + .012 * knit + .020 * sole
    return height, rough, stitch, heel_dart


def make_knit_bake_source(points, faces, uv, relief=True):
    # Tessellate the actual fitted triangles. A separate Cycles source
    # resolves the welt's knit relief and seam depths without increasing
    # the runtime mesh beyond its local silhouette sampling.
    steps = 9
    pattern = []
    corner = {}
    for i in range(steps + 1):
        for j in range(steps + 1 - i):
            corner[i, j] = len(pattern)
            pattern.append(((steps - i - j) / steps, i / steps, j / steps))
    small_faces = []
    for i in range(steps):
        for j in range(steps - i):
            small_faces.append((corner[i, j], corner[i + 1, j], corner[i, j + 1]))
            if i + j < steps - 1:
                small_faces.append((corner[i + 1, j], corner[i + 1, j + 1], corner[i, j + 1]))
    pattern = np.asarray(pattern)
    dense_pos = (pattern @ points[faces]).reshape(-1, 3)
    dense_uv = (pattern @ uv[faces]).reshape(-1, 2)
    dense_normals = unit((pattern @ vertex_normals(points, faces)[faces]).reshape(-1, 3))
    u, v = dense_uv.T
    theta = TAU * u
    wale = .5 + .5 * np.cos(TAU * 64 * u + .28 * np.sin(TAU * 34 * v))
    cuff = smooth(v, .57, .80) * (1 - smooth(v, .970, .982))
    band = gaussian(v, .455, .047)
    knit = (.00036 * cuff + .00019 * band) * (wale ** 1.6 - .36)
    toe_link = .00034 * gaussian(v, .169 + .025 * np.sin(theta), .006)
    dart = .00051 * gaussian(v, .635 + .048 * np.cos(theta), .008) * smooth(-np.cos(theta), .39, .90)
    if relief:
        dense_pos += dense_normals * (knit + toe_link + dart)[:, None]
    indices = (np.asarray(small_faces)[None, :, :] + len(pattern) * np.arange(len(faces))[:, None, None]).reshape(-1, 3)
    return mesh_object("High-resolution knit and seam relief", dense_pos, indices)


def bake_maps(scene, obj, material, points, faces, uv):
    obj.data.materials.clear()
    obj.data.materials.append(material)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bake_node = material.node_tree.nodes.new("ShaderNodeTexImage")
    material.node_tree.nodes.active = bake_node
    scene.cycles.samples = 10
    scene.render.bake.margin = 14

    scene.render.bake.use_selected_to_active = True
    scene.render.bake.cage_extrusion = .0018
    scene.render.bake.max_ray_distance = .0040
    flat = make_knit_bake_source(points, faces, uv, relief=False)
    flat.select_set(True)
    bpy.context.view_layer.objects.active = obj
    baseline_image = new_map("Unembossed sock tangent normal")
    bake_node.image = baseline_image
    bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT")
    baseline = pixels(baseline_image)[..., :3] * 2 - 1
    bpy.data.objects.remove(flat, do_unlink=True)
    bpy.data.images.remove(baseline_image)

    high = make_knit_bake_source(points, faces, uv)
    high.select_set(True)
    bpy.context.view_layer.objects.active = obj
    ao = new_map("Cotton AO")
    bake_node.image = ao
    bpy.ops.object.bake(type="AO")

    normal_image = new_map("Cotton tangent normal")
    bake_node.image = normal_image
    bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT")
    scene.render.bake.use_selected_to_active = False
    bpy.data.objects.remove(high, do_unlink=True)
    baked = pixels(normal_image)[..., :3] * 2 - 1
    axis = (np.arange(MAP_SIZE, dtype=np.float32) + .5) / MAP_SIZE
    u, v = np.meshgrid(axis, axis)
    height, roughness, toe_link, heel_dart = textile_fields(u, v)
    # Keep the true near-field AO, attenuate the broad rolled-shell
    # bounce, then add the small occlusion of the physical seams.
    occlusion = .94 + .06 * pixels(ao)[..., :3]
    under_lip = gaussian(v, .802, .010) * (.7 + .3 * np.cos(TAU * u))
    seam_shadow = np.clip(.032 * toe_link + .032 * heel_dart + .047 * under_lip, 0, .09)
    occlusion = occlusion[..., 0] * (1 - seam_shadow)
    reinforcement = .017 * gaussian(v, .112, .058) + .014 * gaussian(v, .63, .075) * smooth(-np.cos(TAU * u), .39, .86)
    grain_roll = .54 * np.sin(TAU * (7 * u + 11 * v)) + .31 * np.sin(TAU * (13 * u - 17 * v))
    fibre = np.sin(TAU * (113 * u + 27 * v) + grain_roll) * np.sin(TAU * (89 * v - 4 * u))
    fibre += .34 * np.sin(TAU * (151 * u - 61 * v) + .3 * grain_roll)
    forefoot_nap = 1 - smooth(v, .30, .58)
    cotton_nap = (.0062 + .0228 * forefoot_nap) * fibre
    seam_tone = .993 - .010 * forefoot_nap + cotton_nap - reinforcement - .095 * toe_link - .112 * heel_dart
    save_map(ao, "sock_ao.jpg", np.dstack((occlusion, seam_tone, occlusion)))
    dv, du = np.gradient(height)
    physical = unit(np.dstack((-du * .93, -dv * 1.12, np.ones_like(du))))
    knit_reference = bpy.data.images.load(str(ROOT / "shared/fabrics/knit_nor.jpg"), check_existing=True)
    knit_reference.colorspace_settings.name = "Non-Color"
    knit = pixels(knit_reference)
    yy = ((v * 8 % 1) * knit.shape[0]).astype(int)
    xx = ((u * 6 % 1) * knit.shape[1]).astype(int)
    grain = knit[yy, xx, :3] * 2 - 1
    # Preserve the baked normal at a geometric edge, layer the fine
    # angled wale field and the reference's small yarn perturbations.
    valid = (baked[..., 2] > .1) & (baseline[..., 2] > .1)
    residual = np.where(valid[..., None], baked - baseline, 0)
    neutral = np.array([0., 0., 1.])
    achilles = gaussian(v, .66, .14) * smooth(-np.cos(TAU * u), .32, .92)
    residual_strength = (.35 - .12 * achilles)[..., None]
    mixed = unit(neutral + residual_strength * np.clip(residual, -.24, .24) +
                 .54 * (physical - neutral) + .12 * (grain - neutral))
    save_map(normal_image, "sock_normal.jpg", .5 + .5 * mixed)
    rough = new_map("Cotton roughness")
    save_map(rough, "sock_rough.jpg", np.repeat(roughness[..., None], 3, axis=2))
    material.node_tree.nodes.remove(bake_node)
    nodes, links = material.node_tree.nodes, material.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    normal_tex = nodes.new("ShaderNodeTexImage")
    normal_tex.image = normal_image
    normal = nodes.new("ShaderNodeNormalMap")
    normal.inputs["Strength"].default_value = .52
    links.new(normal_tex.outputs["Color"], normal.inputs["Color"])
    links.new(normal.outputs["Normal"], bsdf.inputs["Normal"])
    rough_tex = nodes.new("ShaderNodeTexImage")
    rough_tex.image = rough
    links.new(rough_tex.outputs["Color"], bsdf.inputs["Roughness"])
    finish = nodes.new("ShaderNodeTexImage")
    finish.image = ao
    channels = nodes.new("ShaderNodeSeparateColor")
    links.new(finish.outputs["Color"], channels.inputs["Color"])
    stitch_tone = nodes.new("ShaderNodeMixRGB")
    stitch_tone.blend_type = "MULTIPLY"
    stitch_tone.inputs[0].default_value = .8
    stitch_tone.inputs[1].default_value = (*SOCK_WHITE, 1)
    links.new(channels.outputs["Green"], stitch_tone.inputs[2])
    links.new(stitch_tone.outputs["Color"], bsdf.inputs["Base Color"])


def area_light(name, position, aim, energy, size, color):
    data = bpy.data.lights.new(name, "AREA")
    data.energy, data.shape, data.size, data.color = energy, "DISK", size, color
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.location = as_blender(np.asarray([position]))[0]
    target = Vector(as_blender(np.asarray([aim]))[0])
    obj.rotation_euler = (target - obj.location).to_track_quat("-Z", "Y").to_euler()
    return obj


def render_preview(scene, shell_data, body_data, faces, panels, material, palettes):
    scene.cycles.samples = 14
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 490
    scene.render.resolution_y = 378
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False
    scene.world.use_nodes = True
    background = scene.world.node_tree.nodes.get("Background")
    background.inputs["Color"].default_value = (.11, .128, .159, 1)
    background.inputs["Strength"].default_value = .59
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.exposure = -1.20
    area_light("Window", (2, 2.2, 3.4), (0, -.35, 0), 530, 2.5, (1., .94, .86))
    area_light("Fill", (1.1, .3, -2.6), (0, -.35, 0), 285, 2.1, (.86, .93, 1.))
    area_light("Rim", (-2.0, 1.4, .3), (0, -.35, 0), 400, 1.8, (1., .96, .91))
    camera = bpy.data.objects.new("Contact review", bpy.data.cameras.new("Contact review"))
    bpy.context.collection.objects.link(camera)
    camera.data.type = "ORTHO"
    scene.camera = camera

    def placeholder_material(name, color, roughness):
        mat = bpy.data.materials.new(name)
        mat.diffuse_color = (*color, 1)
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        bsdf.inputs["Base Color"].default_value = (*color, 1)
        bsdf.inputs["Roughness"].default_value = roughness
        return mat

    clean_skin = placeholder_material("Skin in contact review", (.534, .236, .126), .54)
    white = placeholder_material("Cast trousers proxy", (.717, .731, .759), .52)
    blue = placeholder_material("Cast singlet proxy", (.009, .014, .040), .57)
    # Keep skins visible through the cut edges and leave the actual
    # separate sock shell over the full original foot topology.
    face_ids = faces[:, 0]
    points = body_data["standing"]
    matid = np.where((panels[face_ids, 0] < .1) & (points[face_ids, 1] < .33), 2, 0)
    matid[(panels[face_ids, 1] > .4) & (points[face_ids, 1] > -.745)] = 1
    matid[(points[face_ids, 1] < .04) & (points[face_ids, 1] > -.745) &
          (np.abs(points[face_ids, 2]) < .202)] = 1
    floor_mat = placeholder_material("Bed plane reference", (.105, .125, .158), .84)
    neutral = placeholder_material("Neutral gray geometry check", (.36, .36, .36), .79)
    ground_z = -.9513
    bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, ground_z))
    ground = bpy.context.object
    ground.data.materials.append(floor_mat)
    shots = [
        ("standing", "standing-medial", (.26, .13, -1), 0, False),
        ("takeoff", "pointed-oblique", (.14, .09, 1), None, False),
        ("takeoff", "achilles-heel", (-1., .06, 0), None, False),
        ("standing", "standing-arch", (.12, .035, -1), 0, False),
        ("takeoff", "pointed-dorsum", (1., .16, -.21), None, False),
        ("tuck", "tuck-front", (1., .13, .39), None, True),
        ("tuck", "tuck-profile", (.06, .08, 1.), None, True),
        ("pike", "pike-front", (1., .30, .40), None, True),
        ("pike", "pike-profile", (.06, .08, 1.), None, True),
        ("standing", "standing-pair", (1., .14, .06), None, False),
        ("takeoff", "gray-pointed-oblique", (.374, -.117, .969), None, False),
        ("takeoff", "gray-achilles-heel", (-1., .06, 0), None, False),
        ("takeoff", "gray-pointed-dorsum", (1., .16, -.21), None, False),
        ("standing", "gray-standing-arch", (.12, .035, -1), 0, False),
        ("standing", "gray-standing-pair", (1., .14, .06), None, False),
    ]
    if "--edge-draft" in args:
        shots = [shots[i] for i in (10, 11, 12, 13, 14)]
    tiles = []
    for pose, label, view, one_foot, full in shots:
        draw = []
        ground.hide_render = pose != "standing"
        body = body_data[pose]
        if full:
            cloth_proxy = mesh_object(label + " cast", body, faces)
            for mat in (clean_skin, white, blue):
                cloth_proxy.data.materials.append(mat)
            cloth_proxy.data.polygons.foreach_set("material_index", matid.astype(np.int32))
            draw.append(cloth_proxy)
            framed = [body]
        else:
            ankle = (points[:, 1] < -.651) & (points[:, 1] > -.748) & ((points[:, 2] > 0) if one_foot == 0 else np.ones(len(points), dtype=bool))
            ankle_faces = faces[np.all(ankle[faces], axis=1)]
            selected, inverse = np.unique(ankle_faces, return_inverse=True)
            draw.append(mesh_object(label + " skin", body[selected], inverse.reshape(-1, 3)))
            draw[-1].data.materials.append(clean_skin)
            framed = [body[selected]]

        for side, (bind, morph, indices, weights, uv, tris) in enumerate(shell_data):
            if one_foot is not None and side != one_foot:
                continue
            positions = skin(palettes[pose], indices, weights, bind if pose == "standing" else morph)
            pointing = pose != "standing"
            reference = palettes["takeoff" if pointing else "standing"]
            normals = smooth_heel_normals(morph if pointing else bind, tris, reference, indices, weights, pointing)
            rotation, _ = skin_transforms(palettes[pose], indices, weights)
            sock = mesh_object(label + " knit", positions, tris, uv, rotate(rotation, normals))
            sock.data.materials.append(neutral if label.startswith("gray-") else material)
            draw.append(sock)
            framed.append(positions)

        vertices = as_blender(np.concatenate(framed))
        forward = Vector(as_blender(np.asarray([view]))[0]).normalized()
        rotation = (-forward).to_track_quat("-Z", "Y")
        axes = np.asarray(rotation.to_matrix())
        projected = vertices @ axes
        midpoint = (projected.min(axis=0) + projected.max(axis=0)) / 2
        center = Vector(midpoint @ axes.T)
        span = projected.max(axis=0) - projected.min(axis=0)
        camera.data.ortho_scale = 1.16 * max(span[0], span[1] * 490 / 378)
        camera.location = center + 4 * forward
        camera.rotation_euler = rotation.to_euler()
        output = WORK / (label + ".png")
        scene.render.filepath = str(output)
        bpy.ops.render.render(write_still=True)
        image = bpy.data.images.load(str(output), check_existing=False)
        tiles.append(pixels(image))
        bpy.data.images.remove(image)
        for obj in draw:
            bpy.data.objects.remove(obj, do_unlink=True)

    rows = [np.concatenate(tiles[i:i + 5], axis=1) for i in reversed(range(0, len(tiles), 5))]
    sheet = np.concatenate(rows, axis=0)
    height, width = sheet.shape[:2]
    plate = bpy.data.images.new("Feet and contact preview", width=width, height=height, alpha=True)
    plate.pixels.foreach_set(sheet.ravel())
    plate.filepath_raw = str(WORK / "feet-preview.png")
    plate.file_format = "PNG"
    plate.save()


def main():
    source, triangles, panels, body_bones, body_weights = unpack(ROOT / "shared/repo/male.bin")
    pose_file = json.loads((ROOT / "export/pose_matrices.json").read_text())
    display_palette = {name: np.asarray(pose["castBones"]).reshape(47, 8)
                       for name, pose in pose_file["poses"].items()}
    palette = {name: dq.copy() for name, dq in display_palette.items()}
    # Anatomy and UVs are authored in the unsplayed shape. The final
    # pose adds a display-only lateral stance displacement to both shells.
    for name, duals in pose_file.get("sockFitDuals", {}).items():
        palette[name][[8, 9, 10, 14, 15, 16], 4:] = duals
    unspread = skin(palette["standing"], body_bones, body_weights, source)
    sculpt = anatomical_delta(unspread, source)
    rest = skin(palette["standing"], body_bones, body_weights, unspread + sculpt, inverse=True)
    delta = np.rint((rest - source) * 12000).astype("<i2")
    delta[source[:, 1] >= -.580] = 0
    rest = source + delta.astype(float) / 12000
    unspread = skin(palette["standing"], body_bones, body_weights, rest)
    ankle_correction = instep_delta(source, body_bones, body_weights)
    pointed = skin(palette["takeoff"], body_bones, body_weights, rest + ankle_correction)
    body = {name: skin(dq, body_bones, body_weights,
                       rest if name == "standing" else rest + ankle_correction)
            for name, dq in palette.items()}
    meshes = []
    for side in (1, -1):
        sock_standing, sock_pointed, bones, weights, uv, faces = foot_shell(
            side, unspread, pointed, body_bones, body_weights, triangles, palette["standing"]
        )
        sock_source = (source[:, 1] < -.792) & (side * source[:, 2] > 0)
        sock_standing = fit_outer_envelope(relax_shell(sock_standing, RING_SIZE + 1), faces, unspread[sock_source])
        sock_standing = load_plant(soften_standing_heel(sock_standing, unspread[sock_source]), unspread[sock_source])
        sock_pointed = round_pointed_profile(sock_pointed, side)
        sock_pointed = fit_outer_envelope(relax_shell(sock_pointed, RING_SIZE + 1), faces, pointed[sock_source])
        weights = weights.astype(np.float32)
        bind = skin(palette["standing"], bones, weights, sock_standing, inverse=True)
        morph = skin(palette["takeoff"], bones, weights, sock_pointed, inverse=True)
        # The airborne key is authored in takeoff. Project remaining
        # shell contacts in other poses back into that same key.
        for pose in ("tuck", "pike", "takeoff"):
            posed_sock = skin(palette[pose], bones, weights, morph)
            cleared = fit_outer_envelope(posed_sock, faces, body[pose][sock_source])
            if pose == "takeoff":
                cleared = polish_pointed_edges(cleared, side)
                cleared = trim_pointed_toe(cleared, body[pose][sock_source])
                cleared = fit_outer_envelope(cleared, faces, body[pose][sock_source])
                # All the neutral skin is clear of this plane. Constrain
                # the fitted medial wall so it cannot balloon inward.
                cleared[:, 2] = side * np.maximum(side * cleared[:, 2], .0050)
            morph = skin(palette[pose], bones, weights, cleared, inverse=True)
        sock_pointed = skin(palette["takeoff"], bones, weights, morph)
        sock_standing, sock_pointed, bones, weights, uv, faces = subdivide_silhouette(
            sock_standing, sock_pointed, bones, weights, uv, faces, unspread[sock_source]
        )
        weights = weights.astype(np.float32)
        bind = skin(palette["standing"], bones, weights, sock_standing, inverse=True)
        morph = skin(palette["takeoff"], bones, weights, sock_pointed, inverse=True)
        recovered = skin(palette["takeoff"], bones, weights, morph.astype(np.float32))
        distal = recovered[(recovered[:, 1] > recovered[:, 1].min() + .008) &
                           (recovered[:, 1] < recovered[:, 1].min() + .022)]
        width, depth = np.ptp(distal[:, 2]) * 1000, np.ptp(distal[:, 0]) * 1000
        tip_y = recovered[:, 1].min()
        by_slice = []
        for section in (.010, .015, .020):
            local = recovered[abs(recovered[:, 1] - tip_y - section) < .003]
            inner = pointed[sock_source & (abs(pointed[:, 1] - tip_y - section) < .003)]
            dimensions = [np.round(np.ptp(mesh, axis=0)[[2, 0]] * 1000, 1).tolist() if len(mesh) else []
                          for mesh in (local, inner)]
            by_slice.append(dimensions)
        print(f"Side {side:+d} distal slices at 10, 15, 20 mm (shell and skin width/depth): {by_slice}", flush=True)
        print(f"Side {side:+d} pointed distal envelope, width {width:.1f} mm depth {depth:.1f} mm", flush=True)
        assert np.max(np.linalg.norm(recovered - sock_pointed, axis=1)) < 1e-6
        assert np.allclose(weights.sum(axis=1), 1, atol=1e-7)
        side_points = unspread[(side * unspread[:, 2] > 0) & (source[:, 1] < -.80)]
        body_heel = side_points[side_points[:, 0] < -.020, 1].min()
        body_ball = side_points[(side_points[:, 0] > .103) & (side_points[:, 0] < .151), 1].min()
        shell_heel = sock_standing[sock_standing[:, 0] < -.020, 1].min()
        shell_ball = sock_standing[(sock_standing[:, 0] > .103) & (sock_standing[:, 0] < .151), 1].min()
        print(f"Side {side:+d} heel-to-ball support: skin {abs(body_heel - body_ball) * 1000:.2f} mm, "
              f"shell {abs(shell_heel - shell_ball) * 1000:.2f} mm", flush=True)
        assert abs(shell_heel - shell_ball) < .002, (side, shell_heel, shell_ball)
        cuff_y = bind[:RING_SIZE + 1, 1]
        assert max(abs(cuff_y - CUFF_TOP)) < .001, cuff_y
        meshes.append((bind, morph, bones, weights, uv, faces))
        print(f"Side {side:+d}: raw cuff y [{cuff_y.min():.5f}, {cuff_y.max():.5f}], "
              f"{len(faces)} faces, pointed inverse-DQS round trip < 1 µm", flush=True)

    delta, rest = fit_hidden_sock_skin(source, rest, body_bones, body_weights, ankle_correction,
                                  triangles, meshes, display_palette)
    assert not np.any(delta[source[:, 1] >= -.580])
    displayed_body = {name: skin(dq, body_bones, body_weights,
                                 rest if name == "standing" else rest + ankle_correction)
                      for name, dq in display_palette.items()}
    for pose, posed_body in displayed_body.items():
        outer = []
        exposed = []
        for side, (bind, morph, bones, weights, uv, faces) in zip((1, -1), meshes):
            verts = skin(display_palette[pose], bones, weights, bind if pose == "standing" else morph)
            outer.append(verts)
            envelope = BVHTree.FromPolygons(verts.tolist(), faces.tolist(), all_triangles=True)
            samples = posed_body[(source[:, 1] < -.805) & (side * source[:, 2] > 0)]
            outside = []
            worst = (0, None, None)
            for point in samples:
                hit, normal, face, _ = envelope.find_nearest(point)
                signed = (Vector(point) - hit).dot(normal)
                if signed > .0009 and not contains_surface_point(envelope, point):
                    outside.append(signed * 1000)
                    if signed > worst[0]:
                        worst = (signed, point, faces[face] // (RING_SIZE + 1))
            if outside:
                print(f"{pose} {side:+d} largest protrusion: {worst}", flush=True)
            exposed.append((len(outside), round(max(outside, default=0), 2)))
        gap = (outer[0][:, 2].min() - outer[1][:, 2].max()) * 1000
        print(f"{pose}: sock plane gap {gap:.2f} mm; exposed skin vertices >0.9 mm: "
              f"{exposed} (count, maximum mm)", flush=True)
        if "--edge-draft" not in args:
            assert not any(count for count, _ in exposed), (pose, exposed)
        assert gap >= 10, (pose, gap)
    delta.tofile(OUT / "mhr_v3_feet_delta.bin")
    write_glb(OUT / "mhr_v3_socks.glb", meshes, display_palette)
    if "--geometry-only" in args:
        return

    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 4
    scene.cycles.max_bounces = 5
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 2
    scene.render.image_settings.quality = 95
    material = cotton_material()

    bind, morph, bones, weights, uv, faces = meshes[0]
    unspread_sock = skin(palette["standing"], bones, weights, bind)
    bake_shell = mesh_object("Competition sock UV reference", unspread_sock, faces, uv, vertex_normals(unspread_sock, faces))
    basis = bake_shell.shape_key_add(name="Basis")
    key = bake_shell.shape_key_add(name="pointed")
    for i, shift in enumerate(as_blender(morph - bind)):
        key.data[i].co = basis.data[i].co + Vector(shift)
    if "--draft" not in args:
        bake_maps(scene, bake_shell, material, unspread_sock, faces, uv)
    else:
        maps = ROOT / "export" / "textures"
        nodes, links = material.node_tree.nodes, material.node_tree.links
        normal_map = nodes.new("ShaderNodeTexImage")
        normal_map.image = bpy.data.images.load(str(maps / "sock_normal.jpg"))
        normal_map.image.colorspace_settings.name = "Non-Color"
        normal = nodes.new("ShaderNodeNormalMap")
        normal.inputs["Strength"].default_value = .75
        links.new(normal_map.outputs["Color"], normal.inputs["Color"])
        links.new(normal.outputs["Normal"], nodes.get("Principled BSDF").inputs["Normal"])
    bpy.data.objects.remove(bake_shell, do_unlink=True)

    render_preview(scene, meshes, displayed_body, triangles, panels, material, display_palette)


if __name__ == "__main__":
    main()
