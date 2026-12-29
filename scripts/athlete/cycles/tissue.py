"""Skin closure for the fitted, metre-scale V11 meshes in Cycles 4.3."""

from math import pi


def skin(tree, colour, roughness, normal, part, female):
    """Return an unmixed BSDF. The supplied maps carry individual skin differences."""
    if part not in {"upper", "leg", "head", "ear", "body"}:
        raise ValueError(f"No skin closure for {part!r}")

    def node(kind, label, x, y):
        n = tree.nodes.new("ShaderNode" + kind)
        n.label = label
        n.location = (x, y)
        return n

    link = tree.links.new
    bsdf = node("BsdfPrincipled", "Skin", 740, 160)
    inputs = bsdf.inputs
    link(colour, inputs["Base Color"])
    link(normal, inputs["Normal"])
    link(normal, inputs["Coat Normal"])

    # Only the closed blank shell reliably gives a volume walk an exit.
    # On fitted/open parts use a local disk, keeping the same pigment at seams.
    closed = part in {"head", "body"}
    bsdf.subsurface_method = "RANDOM_WALK_SKIN" if closed else "BURLEY"
    inputs["Subsurface Weight"].default_value = 0.35
    inputs["Subsurface Radius"].default_value = (1.20, 0.50, 0.27)
    if closed:
        # Skin walk applies its own colour- and IOR-dependent radius fit.
        inputs["Subsurface Scale"].default_value = 0.001
        inputs["Subsurface IOR"].default_value = 1.40
        inputs["Subsurface Anisotropy"].default_value = 0.70
    else:
        # Mean radial travel in mm. Cycles 4.3 uses d = radius / (4 pi)
        # for Burley, whose untruncated radial distribution has mean 2.5 d.
        inputs["Subsurface Scale"].default_value = 0.001 * (4 * pi / 2.5)

    if part in {"upper", "leg", "body"}:
        # Two octaves at 13 and 6.5 mm break up broad highlights across
        # packed UV islands. Pigment, pores and relief are already in the maps.
        coords = node("TexCoord", "Metres", -730, -270)
        noise = node("TexNoise", "Skin finish", -530, -270)
        noise.noise_dimensions = "3D"
        noise.normalize = True
        noise.inputs["Scale"].default_value = 1 / 0.013
        noise.inputs["Detail"].default_value = 1.0
        noise.inputs["Roughness"].default_value = 0.45
        link(coords.outputs["Object"], noise.inputs["Vector"])
        centre = node("Math", "Centre noise", -320, -270)
        centre.operation = "SUBTRACT"
        link(noise.outputs["Fac"], centre.inputs[0])
        centre.inputs[1].default_value = 0.5
        vary = node("Math", "Local finish", -120, -130)
        vary.operation = "MULTIPLY_ADD"
        link(centre.outputs[0], vary.inputs[0])
        vary.inputs[1].default_value = 0.16
        link(roughness, vary.inputs[2])
        roughness = vary.outputs[0]

    # Keep the authored 0.52 midtone. Compress the tails to keep glints broad.
    finish = node("MapRange", "Dry skin", 100, -90)
    finish.clamp = True
    link(roughness, finish.inputs["Value"])
    finish.inputs["From Min"].default_value = 0.36
    finish.inputs["From Max"].default_value = 0.68
    finish.inputs["To Min"].default_value = 0.40
    finish.inputs["To Max"].default_value = 0.64
    link(finish.outputs["Result"], inputs["Roughness"])

    # Split ~2.7% normal-incidence reflectance between skin and a faint,
    # slightly smoother surface film. Both follow the fitted world normal.
    inputs["IOR"].default_value = 1.40
    inputs["Specular IOR Level"].default_value = 0.45
    inputs["Coat Weight"].default_value = 0.07
    inputs["Coat IOR"].default_value = 1.43
    film = node("Math", "Surface film", 360, -360)
    film.operation = "MULTIPLY_ADD"
    link(finish.outputs["Result"], film.inputs[0])
    film.inputs[1].default_value = 0.75
    film.inputs[2].default_value = 0.02
    link(film.outputs[0], inputs["Coat Roughness"])
    return bsdf.outputs["BSDF"]
