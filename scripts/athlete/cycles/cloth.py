"""Cycles 4.3 garment closure for the fitted body atlases."""


_INPUTS = ("Diffuse Roughness", "Specular IOR Level", "Sheen Weight",
           "Sheen Roughness", "Anisotropic")
_SINGLET = (.29, .24, .10, .58, .20)
_SUIT = (.26, .235, .095, .51, .31)
_SATIN = (.19, .42, .05, .48, .50)
_SOCK = (.48, .20, .23, .76, .06)
_ELASTIC = {"Specular IOR Level": .29, "Anisotropic": .16}


def cloth(tree, colour, roughness, normal, part, female, tangent=None):
    """Return a BSDF socket. Normal and optional lengthwise tangent are world-space."""
    if part == "sock":
        finish = _SOCK
    elif part == "upper":
        finish = _SUIT if female else _SINGLET
    elif part == "leg":
        finish = _SUIT if female else _SATIN
    else:
        raise ValueError(f"Unsupported garment part {part!r}")

    new, link = tree.nodes.new, tree.links.new
    bsdf = new("ShaderNodeBsdfPrincipled")
    bsdf.label = "Fitted cloth"
    inputs = bsdf.inputs
    inputs["IOR"].default_value = 1.46
    link(colour, inputs["Base Color"])
    link(normal, inputs["Normal"])

    # The atlas already includes the weave, seams and pressed folds. Limit
    # only the sharpest crystal highlights, preserving the white kit values.
    if part == "upper":
        floor = new("ShaderNodeMath")
        floor.location = (-240, 100)
        floor.operation = "MAXIMUM"
        floor.inputs[1].default_value = .32
        link(roughness, floor.inputs[0])
        roughness = floor.outputs[0]
    link(roughness, inputs["Roughness"])

    # Shorter paths through the dyed fibres give a lighter colour at grazing
    # angles. Keep most of the surface reflection neutral, even on dark kits.
    yarn = new("ShaderNodeGamma")
    yarn.location = (-460, -110)
    yarn.inputs["Gamma"].default_value = .5
    link(colour, yarn.inputs["Color"])
    link(yarn.outputs["Color"], inputs["Sheen Tint"])
    tint = new("ShaderNodeMixRGB")
    tint.location = (-240, -110)
    tint.blend_type = "MIX"
    tint.inputs[0].default_value = .30
    tint.inputs[1].default_value = (1., 1., 1., 1.)
    link(yarn.outputs["Color"], tint.inputs[2])
    link(tint.outputs[0], inputs["Specular Tint"])

    # Packed triangle UVs cannot supply a common yarn direction. The satin
    # warp and singlet scatter across the yarn, the suit and socks along it.
    if tangent is not None:
        link(tangent, inputs["Tangent"])
        if not female and part != "sock":
            inputs["Anisotropic Rotation"].default_value = .25

    for index, (name, value, cotton) in enumerate(zip(_INPUTS, finish, _SOCK)):
        if name == "Anisotropic" and tangent is None:
            continue
        if part == "leg" and female:
            # surface.js exports the hip at .68 and twill.js the cuff at
            # .869. Match the separate sock through the feathered edge.
            low, high, target = .70, .85, cotton
        elif part == "leg" and name in _ELASTIC:
            # The trouser atlas raises roughness over the elastic and
            # compressed folds. Soften the directional reflection there.
            low, high, target = .535, .625, _ELASTIC[name]
        else:
            inputs[name].default_value = value
            continue

        band = new("ShaderNodeMapRange")
        band.location = (-240, -360 - 270 * index)
        band.label = "Band " + name
        band.clamp = True
        link(roughness, band.inputs["Value"])
        band.inputs["From Min"].default_value = low
        band.inputs["From Max"].default_value = high
        band.inputs["To Min"].default_value = value
        band.inputs["To Max"].default_value = target
        link(band.outputs["Result"], inputs[name])

    return bsdf.outputs["BSDF"]
