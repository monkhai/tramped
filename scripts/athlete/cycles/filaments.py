"""Static Cycles fibres on the fitted game ribbons. Mesh coordinates are metres."""

import json
from pathlib import Path
from time import perf_counter

import bpy
import numpy as np


def _unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1.e-12)


def _radii(rng, t, count, fine=False):
    # Shaft radii, not diameters. Leave a fine, nonzero tip on each curve.
    radius = rng.uniform(18., 31., (count, 1)) if fine else rng.uniform(27., 44., (count, 1))
    x = np.clip((t - .68) / .32, 0., 1.)
    return radius * 1.e-6 * (1. - .93 * x*x*(3. - 2.*x))


def _locks(xyz, edge, rng):
    """Group ribbons by sample count. Each row has lanes -1 ... +1 at one t."""
    lane, along = edge.T
    left, right = np.flatnonzero(lane == -1), np.flatnonzero(lane == 1)
    if not len(left) and not len(right):
        return
    if (len(left) != len(right) or np.any(left >= right)
            or not np.array_equal(along[left], along[right])):
        raise ValueError("Unpaired game hair ribbon edges")
    starts = np.flatnonzero(along[left] == 0.)
    ends = np.flatnonzero(along[left] == 1.) + 1
    if (not len(starts) or len(starts) != len(ends) or starts[0] != 0
            or ends[-1] != len(left) or not np.array_equal(ends[:-1], starts[1:])):
        raise ValueError("Incomplete game hair guides")

    sizes = ends - starts
    for size in np.unique(sizes):
        rows = starts[sizes == size, None] + np.arange(size)
        a, b = xyz[left[rows]], xyz[right[rows]]
        centre, side = (a + b) * .5, (b - a) * .5
        width = np.linalg.norm(b - a, axis=-1).max(axis=1)
        out = _unit(np.cross(np.gradient(centre, axis=1), side))

        # Stratify children across each real ribbon. Both ends stay buried
        # at the original guide positions, even on a tightly curved lock.
        count = np.clip(np.rint(width * 6100), 3, 20).astype(int)
        guide = np.repeat(np.arange(len(count)), count)
        n = len(guide)
        slot = np.arange(n) - np.repeat(np.cumsum(count) - count, count)
        fraction = ((slot + rng.random(n)) / count[guide] * 2. - 1.)[:, None]
        t = along[left[rows]][guide]
        phase, frequency, curl, lift = rng.random((4, n, 1))
        envelope = 4. * t * (1. - t)
        ripple = np.sin(2.*np.pi * (phase + (1.1 + 1.6*frequency)*t))
        drift = .79*fraction + .15*ripple + .06*np.sin(2.*np.pi*(curl + t))
        height = np.minimum(.00038, .24*width[guide, None]) * (.15 + .85*lift)
        offset = side[guide] * drift[..., None] + out[guide] * height[..., None]
        yield centre[guide] + offset * envelope[..., None], _radii(rng, t, n)


def _fringe(xyz, edge, rng):
    """Short hairs on the registered transition strip, separate from the locks."""
    strip = edge[:, 0] > 1.5
    if not strip.any():
        return
    lanes, distances = edge[strip].T
    cols = np.count_nonzero(distances == distances[0])
    if cols < 3 or len(lanes) % cols:
        raise ValueError("Invalid hairline grid")
    grid = xyz[strip].reshape(-1, cols, 3)
    levels = distances[::cols]
    if (len(levels) < 2 or np.any(np.diff(levels) <= 0)
            or not np.all(distances.reshape(-1, cols) == levels[:, None])):
        raise ValueError("Invalid hairline distances")

    # Small families share a bend. Stagger the emergence from the skin
    # and run back into the dense backing, never past the game hairline.
    length = np.linalg.norm(np.diff(grid[0], axis=0), axis=1).sum()
    if not length > 0.:
        raise ValueError("Collapsed hairline grid")
    groups = int(np.clip(round(length / .003), 1, 320))
    group = np.repeat(np.arange(groups), rng.integers(4, 9, groups))
    n = len(group)
    t = np.linspace(0., 1., 9)[None, :]
    start = (group[:, None] + rng.random((groups, 1))[group]) / groups
    lean, bow, stagger = rng.uniform(-1., 1., (3, groups, 1))[:, group]
    shift = rng.uniform(-.0007, .0007, (n, 1))
    u = start + (shift + .003*lean*t + .0016*bow*np.sin(np.pi*t)) / length
    root = np.clip(2.1*stagger + rng.normal(.2, 1.65, (n, 1)), -.58*abs(levels[0]), .34*levels[-1])
    d = root + (levels[-1] - root)*t
    x = (u % 1.) * (cols - 1)
    y = np.interp(d, levels, np.arange(len(levels)))
    j = np.minimum(x.astype(int), cols - 2)
    i = np.minimum(y.astype(int), len(levels) - 2)
    x, y = (x - j)[..., None], (y - i)[..., None]

    # Same diagonal and barycentric weights as groom.js surfaceAt.
    a, b = grid[i, j], grid[i, j + 1]
    c, e = grid[i + 1, j], grid[i + 1, j + 1]
    twist = a + e - b - c
    p = a + x*(b - a) + y*(c - a) + np.maximum(x + y - 1., 0.)*twist
    normal = _unit(np.cross(c - a + x*twist, b - a + y*twist))
    lift = rng.uniform(.98, 1.46, (n, 1)) * np.sin(np.pi*t) - .94
    yield p + normal * (lift * .001)[..., None], _radii(rng, t, n, fine=True)


def _coat(xyz, normals, grids, female, rng):
    """Follow the game locks, using the same two triangles per cell.

    A lock is a swept strip on the bun or a closed coil on the shorter
    cut. A few longer strands separate at the outer side of a bend.
    Nothing grows through the elastic or onto the blank head.
    """
    for first, cols, rows in grids:
        count = (cols+1)*(rows+1)
        if first < 0 or cols < 2 or rows < 3 or first + count > len(xyz):
            raise ValueError("Invalid hair patch bounds")
        n = 205 if female else 152
        phase, drift, bow, frizz, height, loose = rng.random((6, n, 1))
        start = ((np.arange(n)[:, None]+rng.random((n, 1)))/n-.5)
        # On a closed curl the outer side runs between lanes .25 and .75.
        root = .5 + (.93 if female else .52)*start
        length = rows*2+1
        t = np.linspace(0., 1., length)[None, :]
        t = (1.-t)*(.003+.035*phase)+t*(.966+.033*drift)
        envelope = np.sin(np.pi*t)
        w = np.sin(2.*np.pi*(phase+(1.+frizz*1.5)*t))
        change = (.125*(bow-.5)+.021*w)*envelope
        x = cols*np.clip(root+change, .01, .99)
        y = rows*t
        i = np.floor(y).astype(int)
        j = np.floor(x).astype(int)
        if i.max() >= rows or i.min() < 0 or j.max() >= cols or j.min() < 0:
            raise ValueError("Strand left its guide")
        k = first+i*(cols+1)+j
        u, v = (x-j)[..., None], (y-i)[..., None]

        def surface(data):
            a, b = data[k], data[k+1]
            c, d = data[k+cols+1], data[k+cols+2]
            return a+(b-a)*u+(c-a)*v+np.maximum(u+v-1., 0.)*(a+d-b-c)

        p = surface(xyz)
        normal = _unit(surface(normals))
        arch = .00032 + (.00086 if female else .00162)*height
        arch += np.maximum(0., loose-.92)*(.045 if female else .060)
        displacement = (arch+.00027*w)*envelope - .00023
        yield p+normal*displacement[..., None], _radii(rng, t, n)


def _material(name, female):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    tree = mat.node_tree
    tree.nodes.clear()
    hair = tree.nodes.new("ShaderNodeBsdfHairPrincipled")
    hair.model = 'HUANG'
    hair.parametrization = 'MELANIN'
    hair.inputs["Melanin"].default_value = .69 if female else .78
    hair.inputs["Melanin Redness"].default_value = .28 if female else .16
    hair.inputs["Roughness"].default_value = .31 if female else .37
    hair.inputs["Random Color"].default_value = .13
    hair.inputs["Random Roughness"].default_value = .16
    output = tree.nodes.new("ShaderNodeOutputMaterial")
    output.location.x = 330
    tree.links.new(hair.outputs[0], output.inputs["Surface"])
    return mat


def build_strands(folder, obj, part):
    """Call after dress_mesh. The .edge file contains the original float32 lockEdge pairs."""
    started = perf_counter()
    folder = Path(folder)
    xyz = np.empty((len(obj.data.vertices), 3), dtype="f")
    obj.data.vertices.foreach_get("co", xyz.ravel())
    female = json.loads((folder / "figure.json").read_text())["who"] == "female"
    rng = np.random.default_rng(39513 if female else 4129)
    if part.get("locks"):
        normals = np.empty_like(xyz)
        obj.data.vertices.foreach_get("normal", normals.ravel())
        batches = list(_coat(xyz, normals, part["locks"], female, rng))
    else:
        path = folder / f"{part['id']}.edge"
        if not path.exists():
            # Older exports still have their complete ribbon material.
            print(f"Missing {path}, retaining ribbon hair only", flush=True)
            return None
        edge = np.fromfile(path, dtype="<f4").reshape(-1, 2)
        if len(edge) != len(obj.data.vertices) or not np.isfinite(edge).all():
            raise ValueError(f"Hair guide data does not match the fitted mesh: {path}")
        batches = [*_locks(xyz, edge, rng), *_fringe(xyz, edge, rng)]
    if not batches:
        return None

    # Bulk allocation keeps all strands in one object, outside the indexed
    # meshes used for camera framing and the game's visibility bake.
    sizes = np.concatenate([np.full(len(p), p.shape[1], dtype="i") for p, _ in batches])
    positions = np.concatenate([p.reshape(-1, 3) for p, _ in batches]).astype("f")
    radii = np.concatenate([r.ravel() for _, r in batches]).astype("f")
    name = obj.name + " · strands"
    curves = bpy.data.hair_curves.new(name)
    curves.add_curves(sizes.tolist())
    curves.position_data.foreach_set("vector", positions.ravel())
    radius = curves.attributes.get("radius") or curves.attributes.new("radius", "FLOAT", "POINT")
    radius.data.foreach_set("value", radii)
    curves.materials.append(_material(name, female))
    strands = bpy.data.objects.new(name, curves)
    obj.users_collection[0].objects.link(strands)
    strands.matrix_world = obj.matrix_world.copy()
    print(f"{name} | {len(sizes)} fibres, {len(positions)} keys, {perf_counter()-started:.3f} s", flush=True)
    return strands
