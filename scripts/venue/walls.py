"""Training hall envelope and wall-mounted fittings, in metres.

Local X follows a wall as seen from the court. Local Y starts at the inside
face of the masonry and points outdoors. Window lights are actual voids.
"""

from math import cos, pi, sin, tau

import bpy

from hall_common import mat


_DEPTH = .36
_EAVES = 12.8
_WINDOW = 4.20
_BAND = (5.2, 8.4)
_LOWER = (4.78, 8.29)


def _finish(name, colour, rough, grain, variation, relief, *, block=False):
    """World-scale grain continues across instances without repeating per bay."""
    surface = mat("Walls | " + name, colour, rough)
    nodes = surface.node_tree.nodes
    link = surface.node_tree.links.new
    bsdf = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    base = tuple(surface.diffuse_color)

    def node(kind, x, y):
        n = nodes.new("ShaderNode" + kind)
        n.location = (x, y)
        return n

    def noise(scale, y):
        stretch = node("VectorMath", -1250, y)
        stretch.operation = "MULTIPLY"
        link(position, stretch.inputs[0])
        stretch.inputs[1].default_value = scale
        tex = node("TexNoise", -1040, y)
        link(stretch.outputs[0], tex.inputs["Vector"])
        tex.inputs["Scale"].default_value = 1
        tex.inputs["Detail"].default_value = 2
        return tex.outputs["Fac"]

    position = node("NewGeometry", -1490, -320).outputs["Position"]
    grain_noise = noise(grain, -480)
    tint = node("MixRGB", -260, 230)
    tint.blend_type = "MULTIPLY"
    tint.inputs[0].default_value = variation
    tint.inputs[1].default_value = base
    link(grain_noise, tint.inputs[2])
    link(tint.outputs[0], bsdf.inputs["Base Color"])
    bump = node("Bump", -260, -150)
    bump.inputs["Strength"].default_value = .28
    bump.inputs["Distance"].default_value = relief
    link(grain_noise, bump.inputs["Height"])
    link(bump.outputs["Normal"], bsdf.inputs["Normal"])

    if block:
        # Local X/Z keeps the painted courses horizontal around all four walls.
        local = node("TexCoord", -1710, 550)
        split = node("SeparateXYZ", -1510, 550)
        link(local.outputs["Object"], split.inputs[0])
        uv = node("CombineXYZ", -1310, 560)
        link(split.outputs["X"], uv.inputs["X"])
        link(split.outputs["Z"], uv.inputs["Y"])
        bond = node("TexBrick", -1050, 590)
        link(uv.outputs[0], bond.inputs["Vector"])
        bond.offset = .5
        bond.offset_frequency = 2
        for key, value in (("Scale", 1.), ("Brick Width", .50), ("Row Height", .20),
                           ("Mortar Size", .004), ("Mortar Smooth", .78)):
            bond.inputs[key].default_value = value
        for key, factor in (("Color1", .935), ("Color2", 1.), ("Mortar", .70)):
            bond.inputs[key].default_value = tuple(c * factor for c in base[:3]) + (1.,)
        joint = node("Bump", -570, -210)
        joint.invert = True
        joint.inputs["Strength"].default_value = .32
        joint.inputs["Distance"].default_value = .0016
        link(bond.outputs["Fac"], joint.inputs["Height"])
        link(joint.outputs["Normal"], bump.inputs["Normal"])

        # Uneven wash and a slightly greyer, frequently cleaned lower course.
        age = node("MapRange", -790, 660)
        age.clamp = True
        link(split.outputs["Z"], age.inputs[0])
        age.inputs["From Min"].default_value = .12
        age.inputs["From Max"].default_value = 1.85
        age.inputs["To Min"].default_value = .24
        age.inputs["To Max"].default_value = .075
        wash = node("MixRGB", -550, 340)
        wash.blend_type = "MULTIPLY"
        link(age.outputs[0], wash.inputs[0])
        link(bond.outputs["Color"], wash.inputs[1])
        link(noise((1.3, 1.3, 2.1), 35), wash.inputs[2])
        link(wash.outputs[0], tint.inputs[1])
    return surface


def _materials():
    return {
        "block": _finish("Painted block", "#CFD5D4", .84, (106, 106, 106),
                         .055, .00085, block=True),
        "ash": _finish("Limed ash", "#D4C3AA", .63, (67, 67, 1.5), .19, .00033),
        "ash2": _finish("Limed ash, darker boards", "#CEB499", .62,
                        (65, 65, 1.6), .17, .00033),
        "felt": mat("Walls | Acoustic backing", "#807667", .95),
        "lining": mat("Walls | Painted reveals", "#CBCEC9", .42, .18),
        "frame": mat("Walls | Satin aluminium", "#A2ABA9", .37, .53),
        "seal": mat("Walls | Glazing rubber", "#343B3B", .69),
        "skirt": mat("Walls | Rubber cove", "#676D6B", .65),
        "steel": mat("Walls | Brushed stainless", "#A8AEAD", .36, .73),
        "door": mat("Walls | Dusty blue enamel", "#738487", .43, .10),
        "door2": mat("Walls | Mist grey enamel", "#A4ADA8", .46, .10),
        "maple": mat("Walls | Oiled ladder rails", "#C79661", .46),
        "rung": mat("Walls | Worn beech", "#D2AE79", .39),
        "blue": _finish("Coated fabric", "#2C5076", .45, (27, 27, 9), .13, .0017),
        "navy": _finish("Coated fabric, older", "#28486C", .47, (35, 35, 8), .14, .0015),
        "welt": mat("Walls | Welded vinyl seam", "#213F5D", .39),
    }


class _Part:
    """Batch the profiles of each repeatable fitting into one mesh."""

    def __init__(self):
        self.points = []
        self.faces = []
        self.slots = {}
        self.finish = []

    def ring(self, points):
        start = len(self.points)
        self.points.extend(points)
        return tuple(range(start, len(self.points)))

    def face(self, indices, material, smooth=False):
        self.faces.append(indices)
        self.finish.append((self.slots.setdefault(material, len(self.slots)), smooth))

    def join(self, a, b, material, smooth=False, closed=True):
        for i in range(len(a) if closed else len(a) - 1):
            j = (i + 1) % len(a)
            self.face((a[i], a[j], b[j], b[i]), material, smooth)

    def prism(self, material, profile, delta, smooth=False):
        # Counterclockwise profile when viewed from the end of the extrusion.
        dx, dy, dz = delta
        a = self.ring(profile)
        b = self.ring((x + dx, y + dy, z + dz) for x, y, z in profile)
        self.face(a[::-1], material)
        self.join(a, b, material, smooth)
        self.face(b, material)

    def box(self, material, l, r, y0, y1, low, high):
        self.prism(material, [(l, y0, low), (r, y0, low), (r, y1, low), (l, y1, low)],
                   (0, 0, high - low))

    def rail(self, material, l, r, y, z, radius, flatten=1.):
        profile = [(l, y + radius * cos(tau * i / 10),
                    z + radius * flatten * sin(tau * i / 10)) for i in range(10)]
        self.prism(material, profile, (r - l, 0, 0), True)

    def mesh(self, name, materials):
        data = bpy.data.meshes.new("Walls | " + name)
        data.from_pydata(self.points, [], self.faces)
        for key in self.slots:
            data.materials.append(materials[key])
        for poly, (index, smooth) in zip(data.polygons, self.finish):
            poly.material_index = index
            poly.use_smooth = smooth
        data.update()
        return data


def _shell(gabled, centres, sill, head, doors, lower):
    """Build only the solid runs in each lift of the wall, leaving deep jambs."""
    g = _Part()
    span = 14.5 if gabled else 32 + _DEPTH
    holes = [(x, _WINDOW, sill, head) for x in centres]
    holes.extend((x, w, 0, h) for x, w, h in doors)
    holes.extend((x, _WINDOW, *_LOWER) for x in lower)
    levels = sorted({0, _EAVES, *(z for _, _, a, b in holes for z in (a, b))})
    for lo, hi in zip(levels, levels[1:]):
        left = -span
        for x, w, a, b in sorted(holes):
            if a <= lo and hi <= b:
                g.box("block", left, x - w / 2, 0, _DEPTH, lo, hi)
                left = x + w / 2
        g.box("block", left, span, 0, _DEPTH, lo, hi)
    if gabled:
        g.prism("block", [(-span, _DEPTH, _EAVES), (span, _DEPTH, _EAVES),
                          (0, _DEPTH, 15.5)], (0, -_DEPTH, 0))
    else:
        # The profiled steel roof touches 12.8 at the troughs only. Close
        # the 56 mm high pans with a continuous folded eaves flashing.
        g.box("lining", -32, 32, -.012, .094, _EAVES - .046, _EAVES + .066)

    limit = 14.48 if gabled else 32.
    left = -limit
    for x, w, _ in sorted(doors) + [(limit, 0, 0)]:
        right = x - w / 2
        g.box("skirt", left, right, -.016, 0, .003, .105)
        g.box("skirt", left, right, -.020, -.016, .006, .028)
        left = x + w / 2
    return g


def _acoustic(width):
    g = _Part()
    half = width / 2
    height = _BAND[1] - _BAND[0]
    g.box("felt", -half, half, -.038, 0, .018, height - .018)
    for z in (0, height - .018):
        g.box("ash2", -half, half, -.060, -.002, z, z + .018)
    # Folded front and two eased edges per board. The rail and backing cover
    # the ends and backs. Even the capping clears the post backs by 10 mm.
    count = round(width / .147)
    pitch = width / count
    for i in range(count):
        l = -half + i * pitch + .004
        r = l + pitch - .008
        y = -.054 + .0008 * sin(13.6 * i)
        section = [(l, -.038), (l + .0018, y), (r - .0018, y), (r, -.038)]
        a = g.ring((x, d, .018) for x, d in section)
        b = g.ring((x, d, height - .018) for x, d in section)
        g.join(a, b, "ash2" if sin(51.7 * i) > .48 else "ash", closed=False)
    return g


def _window(height):
    g = _Part()
    half = _WINDOW / 2

    def frame(key, l, r, z0, z1, y0, y1, band):
        for x in (l, r - band):
            g.box(key, x, x + band, y0, y1, z0, z1)
        for z in (z0, z1 - band):
            g.box(key, l + band, r - band, y0, y1, z, z + band)

    # Folded interior sill with a short downstand and a shadow behind the frame.
    frame("lining", -half, half, 0, height, -.006, _DEPTH, .018)
    g.box("lining", -half, half, -.049, -.006, -.026, .018)
    frame("seal", -half + .018, half - .018, .018, height - .018, .165, .260, .008)
    frame("frame", -half + .026, half - .026, .026, height - .026, .145, .280, .064)
    clear = half - .090
    frame("seal", -clear, clear, .090, height - .090, .194, .215, .009)

    # Three lights across. The transom above the fixed lights carries a
    # small opening sash in the middle. Nothing spans a light, even outdoors.
    offset = _WINDOW / 6
    for x in (-offset, offset):
        g.box("seal", x - .037, x + .037, .195, .216, .099, height - .099)
        section = [(x - .029, .270, .090), (x - .029, .143, .090),
                   (x - .025, .139, .090), (x + .025, .139, .090),
                   (x + .029, .143, .090), (x + .029, .270, .090)]
        g.prism("frame", section, (0, 0, height - .180))
    if height > 2.:
        z = height - .87
        for l, r in ((-clear, -offset - .029), (-offset + .029, offset - .029),
                     (offset + .029, clear)):
            g.box("frame", l, r, .145, .265, z - .030, z + .030)
            g.box("seal", l + .009, r - .009, .194, .215, z - .039, z + .039)
        edge = offset - .036
        frame("frame", -edge, edge, z + .034, height - .094, .125, .186, .037)
        for x in (-.47, .47):
            g.box("steel", x - .052, x + .052, .110, .145, z + .011, z + .054)
    return g


def _door(width, height):
    g = _Part()
    half = width / 2
    paired = width > 1.5
    # A full stop behind the leaves keeps the perimeter and undercut dark.
    g.box("seal", -half, half, .086, .135, 0, height)
    for x in (-half, half - .057):
        g.box("frame", x, x + .057, -.024, .170, 0, height)
    g.box("frame", -half + .057, half - .057, -.024, .170, height - .057, height)
    g.box("steel", -half + .057, half - .057, -.012, .123, 0, .009)
    leaves = [(-half + .064, half - .064)]
    if paired:
        leaves = [(-half + .064, .071), (.080, half - .064)]
    for i, (l, r) in enumerate(leaves):
        g.box("door" if paired else "door2", l, r, .014, .068, .016, height - .064)
        g.box("steel", l + .013, r - .013, .011, .014, .026, .241)
        hinge = r if i else l
        for z in (.26, 1.12, height - .28):
            g.box("steel", hinge - .009, hinge + .009, -.016, .016, z, z + .096)
    # Recessed latch, return lever, and overhead closer on the active leaf.
    l, r = leaves[0]
    x = r - .095
    g.box("steel", x - .024, x + .024, .006, .014, .919, 1.077)
    g.box("steel", x - .012, x + .012, -.045, .006, 1.027, 1.053)
    g.rail("steel", x - .123, x + .010, -.044, 1.040, .011)
    g.box("steel", x - .123, x - .104, -.044, -.019, 1.029, 1.051)
    g.box("frame", l + .084, l + .331, -.052, .014, height - .145, height - .080)
    g.box("steel", l + .122, l + .137, -.042, -.025, height - .081, height - .034)
    g.box("steel", l + .122, l + .47, -.041, -.023, height - .044, height - .032)
    return g


def _bars():
    """One bay of beech wall bars. The top rung stands proud of the others."""
    g = _Part()
    profile = [(-.052, .104), (-.052, 2.622), (-.266, 2.622), (-.294, 2.604),
               (-.305, 2.569), (-.296, 2.520), (-.248, 2.492), (-.163, 2.345),
               (-.163, .125), (-.148, .104)]
    for x in (-.422, .422):
        g.prism("maple", [(x - .019, y, z) for y, z in profile], (.038, 0, 0))
        for z in (.31, 2.295):
            g.box("frame", x - .032, x + .032, -.057, 0, z - .053, z + .053)
            g.box("steel", x - .012, x + .012, -.168, -.163, z - .009, z + .009)
    for i in range(13):
        g.rail("rung", -.404, .404, -.111, .267 + .169 * i, .016, 1.16)
    g.rail("rung", -.404, .404, -.240, 2.561, .017, 1.12)
    return g


def _pads(count):
    """Shallow upholstered panels with a pulled-in edge and heat-welded welt."""
    g = _Part()
    half = count * .55
    g.box("skirt", -half + .042, half - .042, -.027, 0, .145, 1.635)
    for i in range(count):
        middle = -half + .55 + 1.10 * i
        vinyl = "navy" if i == count - 2 else "blue"

        def contour(depth, inset):
            points = []
            for j, (sx, sz) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
                x = middle + sx * (.545 - inset - .015)
                z = .875 + sz * (.825 - inset - .015)
                for k in range(3):
                    a = j * pi / 2 + k * pi / 4
                    points.append((x + .015 * cos(a), -depth, z + .015 * sin(a)))
            return g.ring(points)

        a = contour(.025, .006)
        g.face(a[::-1], vinyl)
        for depth, inset, key in ((.088, .002, vinyl), (.092, 0, "welt"),
                                  (.096, .002, "welt"), (.105, .009, vinyl),
                                  (.111 + .0015 * sin(5 * i), .032, vinyl)):
            b = contour(depth, inset)
            g.join(a, b, key, smooth=True)
            a = b
        g.face(a, vinyl)
    return g


def build_walls():
    """Add the four elevations to the calling collection, sharing fitting data."""
    materials = _materials()
    meshes = {}

    def wall(name, origin, angle, centres, sill, head, *, gabled=False,
             doors=(), pads=(), bars=(), lower=()):
        def put(label, u, z, make, *args):
            key = (make, args)
            if key not in meshes:
                meshes[key] = make(*args).mesh(label, materials)
            obj = bpy.data.objects.new(name + " | " + label, meshes[key])
            obj.location = (origin[0] + u * cos(angle), origin[1] + u * sin(angle), z)
            obj.rotation_euler = (0, 0, angle)
            bpy.context.collection.objects.link(obj)

        put("Masonry", 0, 0, _shell, gabled, centres, sill, head, doors, lower)
        for u in lower:
            put("Gallery window", u, _LOWER[0], _window, round(_LOWER[1] - _LOWER[0], 3))
        for u in centres:
            put("Clerestory", u, sill, _window, round(head - sill, 3))
        for u, w, h in doors:
            put("Door and closer", u, 0, _door, w, h)
        for u, count in pads:
            put("Wall padding", u, 0, _pads, count)
        for u, count in bars:
            for i in range(count):
                put("Wall bars", u + .9 * (i - (count - 1) / 2), 0, _bars)

        # Continue the slats behind the posts and stop just shy of the returns.
        run = 10 if gabled else 27.5
        end = 4.44 if gabled else 4.50
        for i in range(round(2 * run / 5)):
            centre = -run + 2.5 + 5 * i
            if centre not in lower:
                put("Acoustic lining", centre, _BAND[0], _acoustic, 5.)
        for side in (-1, 1):
            put("Acoustic return", side * (run + end / 2), _BAND[0], _acoustic, end)

    wall("Rear", (0, 13), 0, range(-25, 26, 5), 9., 12.,
         doors=((-14.40, 1.12, 2.20), (10.96, 2., 2.40)),
         pads=((-10., 4), (5.42, 3), (15., 4)), bars=((-5.28, 3),))
    wall("Front", (0, -16), pi, range(-20, 21, 5), 10.2, 12.,
         pads=((-15., 4), (-10., 4), (19.66, 3)), bars=((9.54, 2),))
    # Three bays continue below the acoustic lining. Low winter light
    # reaches the wall bars and crosses the court behind the apparatus.
    wall("West", (-32, -1.5), pi / 2, (-7.5, -2.5, 2.5, 7.5), 8.6, 12.6,
         gabled=True, pads=((-6.3, 4), (-1.9, 4)), lower=(-2.5, 2.5, 7.5))
    wall("East", (32, -1.5), -pi / 2, (-2.5, 2.5), 10.2, 12.,
         gabled=True, pads=((5.3, 3),), bars=((-6.52, 3),))
