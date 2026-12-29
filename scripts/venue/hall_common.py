"""Small construction primitives for the Cycles venue bakes. Distances in metres."""
from math import cos, sin, tau
from functools import lru_cache

import bpy
from mathutils import Vector


def srgb(code):
    if not isinstance(code, str):
        return (*code[:3], 1.0)
    code = code.lstrip('#')
    def linear(x):
        x /= 255
        return (x / 12.92) if x < .04045 else ((x+.055)/1.055)**2.4
    return tuple(linear(int(code[i:i+2], 16)) for i in (0, 2, 4))+(1.0,)


def mat(name, hex, rough=.5, metal=0., *, emission=0.):
    m = bpy.data.materials.new(name)
    rgb = srgb(hex)
    m.diffuse_color = rgb
    m.use_nodes = True
    inputs = m.node_tree.nodes['Principled BSDF'].inputs
    inputs['Base Color'].default_value = rgb
    inputs['Roughness'].default_value = rough
    inputs['Metallic'].default_value = metal
    if emission:
        inputs['Emission Color'].default_value = rgb
        inputs['Emission Strength'].default_value = emission
    return m


@lru_cache(maxsize=4096)
def block_mesh(size, material):
    x, y, z = (s*.5 for s in size)
    vertices = [(-x,-y,-z), (x,-y,-z), (x,y,-z), (-x,y,-z),
                (-x,-y,z), (x,-y,z), (x,y,z), (-x,y,z)]
    faces = [(3,2,1,0), (4,5,6,7), (0,1,5,4), (1,2,6,5), (2,3,7,6), (3,0,4,7)]
    mesh = bpy.data.meshes.new('Section')
    mesh.from_pydata(vertices, [], faces)
    if material:
        mesh.materials.append(material)
    return mesh


def box(name, center, size, material, bevel=0., rotation=(0,0,0)):
    obj = bpy.data.objects.new(name, block_mesh(tuple(size), material))
    bpy.context.collection.objects.link(obj)
    obj.location = center
    obj.rotation_euler = rotation
    if bevel > 0:
        edge = obj.modifiers.new('Edge radius', 'BEVEL')
        edge.width = min(bevel, .495*min(size))
        edge.segments = 2 if bevel < .012 else 4
        edge.harden_normals = True
    return obj


@lru_cache(maxsize=512)
def round_mesh(sides, material):
    vertices = [(cos(tau*i/sides), sin(tau*i/sides), z)
                for z in (-.5,.5) for i in range(sides)]
    faces = [(i, (i+1)%sides, (i+1)%sides+sides, i+sides) for i in range(sides)]
    faces.extend([tuple(reversed(range(sides))), tuple(range(sides, 2*sides))])
    mesh = bpy.data.meshes.new('Length')
    mesh.from_pydata(vertices, [], faces)
    for i in range(sides):
        mesh.polygons[i].use_smooth = True
    if material:
        mesh.materials.append(material)
    return mesh


def rod(name, start, end, radius, material, sides=12):
    axis = Vector(end)-Vector(start)
    obj = bpy.data.objects.new(name, round_mesh(sides, material))
    bpy.context.collection.objects.link(obj)
    obj.location = (Vector(start)+Vector(end))*.5
    obj.scale = (radius, radius, axis.length)
    obj.rotation_euler = axis.to_track_quat('Z','Y').to_euler()
    return obj
