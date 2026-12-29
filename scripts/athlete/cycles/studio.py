"""Fixed photographic set for the Cycles body studies. All lengths in metres."""
from math import cos, pi, sin

import bpy
from mathutils import Matrix, Vector


def _paint():
    material = bpy.data.materials.new("Studio | Warm grey paint")
    material.use_nodes = True
    nodes = material.node_tree.nodes
    link = material.node_tree.links.new
    surface = nodes["Principled BSDF"]
    surface.inputs["Roughness"].default_value = .84
    surface.inputs["Specular IOR Level"].default_value = .20

    # Object coordinates keep the matte finish continuous around the cove.
    # A little roller texture at grazing angles, with no actual displacement.
    coords = nodes.new("ShaderNodeTexCoord")
    grain = nodes.new("ShaderNodeTexNoise")
    grain.inputs["Scale"].default_value = 9.
    grain.inputs["Detail"].default_value = 4.
    link(coords.outputs["Object"], grain.inputs["Vector"])
    tint = nodes.new("ShaderNodeMixRGB")
    tint.inputs[1].default_value = (.207, .184, .178, 1.)
    tint.inputs[2].default_value = (.245, .220, .213, 1.)
    link(grain.outputs["Fac"], tint.inputs[0])
    link(tint.outputs[0], surface.inputs["Base Color"])
    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = .30
    bump.inputs["Distance"].default_value = .00025
    link(grain.outputs["Fac"], bump.inputs["Height"])
    link(bump.outputs["Normal"], surface.inputs["Normal"])
    return material


def _sweep(collection, angle):
    # Camera at +X. Tangent rows isolate the level contact plane at Z=0
    # from the interpolated normals of the quarter circle and rear wall.
    profile = [(10., 0.), (-2.20, 0.)]
    for i in range(65):
        a = i * pi / 128
        profile.append((-2.25 - 2. * sin(a), 2. * (1. - cos(a))))
    profile.extend([(-4.25, 2.05), (-4.25, 7.)])
    vertices = [(x, y, z) for x, z in profile for y in (-7., 7.)]
    faces = [(i, i+1, i+3, i+2) for i in range(0, len(vertices)-2, 2)]
    mesh = bpy.data.meshes.new("Studio | Cyclorama")
    mesh.from_pydata(vertices, [], faces)
    for face in mesh.polygons:
        face.use_smooth = True
    mesh.materials.append(_paint())
    sweep = bpy.data.objects.new(mesh.name, mesh)
    sweep.rotation_euler.z = -angle
    collection.objects.link(sweep)


def studio(scene, angle):
    """Build once in the camera's initial azimuth, independently of the athlete."""
    collection = bpy.data.collections.new("Studio | Body photography")
    scene.collection.children.link(collection)
    _sweep(collection, angle)
    turn = Matrix.Rotation(-angle, 3, 'Z')

    def softbox(name, centre, aim, size, watts, colour):
        lamp = bpy.data.lights.new("Studio | " + name, 'AREA')
        lamp.shape = 'RECTANGLE'
        lamp.size, lamp.size_y = size
        lamp.energy = watts
        lamp.color = colour
        obj = bpy.data.objects.new(lamp.name, lamp)
        obj.location = turn @ Vector(centre)
        direction = turn @ Vector(aim) - obj.location
        obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
        collection.objects.link(obj)

    # Feather both front boxes towards the far athlete in a 3.9 m lineup.
    # The high strip picks up fabric and shoulders. The last box faces the
    # sweep, so the background can be metered separately from the body.
    softbox("Key right", (3.8, 3.15, 3.7), (0., -.9, .95),
            (3.45, 3.), 500., (1., .965, .93))
    softbox("Fill left", (4.15, -3.3, 2.4), (0., .9, .95),
            (3.30, 3.25), 150., (.93, .965, 1.))
    softbox("Shoulder strip", (-1.55, 0., 4.25), (.25, 0., 1.),
            (4.8, 1.2), 110., (.96, .98, 1.))
    softbox("Sweep wash", (-1.9, 0., 3.45), (-4.25, 0., .6),
            (6., 1.1), 135., (1., 1., 1.))

    world = bpy.data.worlds.new("Studio | Ambient")
    scene.world = world
    world.use_nodes = True
    background = world.node_tree.nodes["Background"]
    background.inputs["Color"].default_value = (.96, .98, 1., 1.)
    background.inputs["Strength"].default_value = .055

    # Estimate for a vertical 18% diffuse card at (0, 0, 1.05) facing
    # the camera: ~0.23 scene-linear after exposure, before bounce and AgX.
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.view_settings.exposure = -.25
