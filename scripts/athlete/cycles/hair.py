"""Cycles 4.3 closures for the fitted hair shell and its two-sided ribbons."""


def hair(tree, colour, roughness, normal, part, female, tangent, alpha):
    """Return a shader socket. The supplied normal and strand tangent are in world space."""
    if part not in ("hair", "wisps"):
        raise ValueError(f"Unsupported hair part {part!r}")

    new, link = tree.nodes.new, tree.links.new

    def affine(source, gain, bias, clamp=False):
        node = new("ShaderNodeMath")
        node.operation = "MULTIPLY_ADD"
        node.use_clamp = clamp
        link(source, node.inputs[0])
        node.inputs[1].default_value = gain
        node.inputs[2].default_value = bias
        return node.outputs[0]

    def scale(vector, factor):
        node = new("ShaderNodeVectorMath")
        node.operation = "SCALE"
        link(vector, node.inputs[0])
        if isinstance(factor, float):
            node.inputs["Scale"].default_value = factor
        else:
            link(factor, node.inputs["Scale"])
        return node.outputs["Vector"]

    def mix(first, second, weight):
        node = new("ShaderNodeMixShader")
        if isinstance(weight, float):
            node.inputs[0].default_value = weight
        else:
            link(weight, node.inputs[0])
        link(first, node.inputs[1])
        link(second, node.inputs[2])
        return node.outputs[0]

    fine = part == "wisps"
    if fine:
        # The atlas records the outward normal even on the reverse of a strip.
        back = new("ShaderNodeNewGeometry").outputs["Backfacing"]
        normal = scale(normal, affine(back, -2., 1.))

    # Compress the painted contrast in linear light. The average swept and
    # curly locks land near (.044, .022, .012) and (.027, .014, .010).
    pigment = new("ShaderNodeGamma")
    pigment.inputs["Gamma"].default_value = .80
    link(colour, pigment.inputs["Color"])
    dye = scale(pigment.outputs["Color"], .24 if female else .40)

    coat = new("ShaderNodeBsdfPrincipled")
    coat.label = "Swept fibres" if female else "Short curls"
    inputs = coat.inputs
    link(dye, inputs["Base Color"])
    link(normal, inputs["Normal"])
    link(tangent, inputs["Tangent"])
    # The .8 atlas roughness maps to .47 on taut locks and .52 on curls.
    # Leave the cuticle reflection neutral and let Fresnel light the rim.
    link(affine(roughness, .20, .31 if female else .36), inputs["Roughness"])
    inputs["IOR"].default_value = 1.51
    inputs["Specular IOR Level"].default_value = .28 if female else .24
    anisotropy = "Anisotropic" if "Anisotropic" in inputs else "Anisotropic IOR Level"
    inputs[anisotropy].default_value = .76 if female else .58

    # A quarter turn spreads the highlight across the strand. Break long
    # bands on the shell in metre-scale object space, independent of UV cuts.
    rotation = inputs["Anisotropic Rotation"]
    if fine:
        rotation.default_value = .25
    else:
        noise = new("ShaderNodeTexNoise")
        noise.noise_dimensions = "3D"
        noise.inputs["Scale"].default_value = 90. if female else 155.
        noise.inputs["Detail"].default_value = 1.
        link(new("ShaderNodeTexCoord").outputs["Object"], noise.inputs["Vector"])
        spread = .11 if female else .30
        link(affine(noise.outputs["Fac"], spread, .25 - .5 * spread), rotation)

    result = coat.outputs["BSDF"]
    if fine:
        # Warm transmission only through individual fibres. Apply coverage
        # once after both lobes so transparent tips also cast soft shadows.
        through = new("ShaderNodeBsdfTranslucent")
        link(colour, through.inputs["Color"])
        link(normal, through.inputs["Normal"])
        result = mix(result, through.outputs["BSDF"], .12)
    elif female:
        # The cool silver elastic shares the brown bun's mesh and atlas.
        warm = new("ShaderNodeVectorMath")
        warm.operation = "DOT_PRODUCT"
        link(colour, warm.inputs[0])
        warm.inputs[1].default_value = (1., 0., -1.)
        band = new("ShaderNodeBsdfPrincipled")
        band.label = "Elastic"
        link(colour, band.inputs["Base Color"])
        link(roughness, band.inputs["Roughness"])
        link(normal, band.inputs["Normal"])
        result = mix(band.outputs["BSDF"], result, affine(warm.outputs["Value"], 18., .92, True))

    clear = new("ShaderNodeBsdfTransparent")
    return mix(clear.outputs["BSDF"], result, alpha)
