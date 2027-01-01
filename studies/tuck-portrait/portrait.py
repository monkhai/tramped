"""Build and render the single Tramped tuck. Run inside Blender 4.3+."""

import argparse
import json
import math
import sys
import time
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from figure import build
from forms import UNIT, group, world
from surfaces import palette

# Paintings on the sheet are individually composed, with nominal bearings.
# Keep one scale for the full-length inspection views.
VIEWS = {
    'hero': (45, 0.6, (202, 273, 0), 470, 0.725),
    'profile': (0, 0, (205, 273, 0), 470, 0.725),
    'front': (90, 0, (188, 273, 0), 470, 0.725),
    'back': (-90, 0, (188, 273, 0), 470, 0.725),
    'reverse': (-37, 2, (184, 273, 0), 470, 0.725),
    'cloth': (44, 0.1, (205, 343, -12), 233, 1.08),
    'waist': (-46, 12, (143, 304, -14), 235, 1.1),
    'hands': (69, 10, (277, 278, -8), 127, 1.79),
    'torso': (-72, 6, (150, 244, -5), 315, 0.93),
    'knuckles': (24, 12, (253, 281, -51), 147, 1.66),
    'grip': (62, 9, (266, 277, -41), 159, 1.5),
    'head': (42, 0.5, (218, 125, -9), 161, 1.1),
    'armhole': (105, 0.6, (175, 222, 87), 207, 0.698),
    'triceps': (-20, 1, (158, 222, -87), 207, 0.698),
    'shoulder': (27, 8, (188, 201, -64), 251, 1.0),
}


def options():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', type=Path, required=True)
    ap.add_argument('--width', type=int, default=1120)
    ap.add_argument('--samples', type=int, default=40)
    ap.add_argument('--views', default='hero')
    ap.add_argument('--clay', action='store_true')
    ap.add_argument('--metal', action='store_true')
    ap.add_argument('--save', action='store_true')
    ap.add_argument('--block', action='store_true')
    args = ap.parse_args(sys.argv[sys.argv.index('--') + 1 :] if '--' in sys.argv else [])
    args.views = [name.strip() for name in args.views.split(',')]
    if not all(name in VIEWS for name in args.views):
        ap.error('Choose one or more views from ' + ', '.join(VIEWS))
    if args.width < 16 or args.samples < 1:
        ap.error('Choose a positive sample count and an image at least 16 pixels across.')
    return args


def area(label, xyz, w, h, watts, color, target=(0, 0, 0.11)):
    lamp = bpy.data.lights.new(label, 'AREA')
    lamp.shape = 'RECTANGLE'
    lamp.size, lamp.size_y = w, h
    lamp.energy, lamp.color = watts, color
    obj = bpy.data.objects.new(label, lamp)
    group('Studio').objects.link(obj)
    obj.location = xyz
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat('-Z', 'Y').to_euler()


def studio(scene, args):
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = args.samples
    scene.render.use_persistent_data = True
    scene.cycles.max_bounces = 5
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 2
    scene.cycles.use_denoising = True
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.013
    scene.cycles.seed = 16
    if args.metal:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        prefs.compute_device_type = 'METAL'
        prefs.refresh_devices()
        for device in prefs.devices:
            device.use = device.type == 'METAL'
        if not any(d.use for d in prefs.devices):
            raise RuntimeError('No Metal device available. Omit --metal for CPU rendering.')
        scene.cycles.device = 'GPU'
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.view_settings.view_transform = 'Standard'
    scene.render.film_transparent = False
    # Separate the warm paper background from the light that reaches the figure.
    scene.world = bpy.data.worlds.new('Paper and bounce')
    scene.world.use_nodes = True
    tree = scene.world.node_tree
    bg = tree.nodes.get('Background')
    paper = tree.nodes.new('ShaderNodeMixRGB')
    paper.inputs[1].default_value = (0.067, 0.063, 0.073, 1)
    paper.inputs[2].default_value = (0.977, 0.899, 0.834, 1)
    tree.links.new(tree.nodes.new('ShaderNodeLightPath').outputs['Is Camera Ray'], paper.inputs[0])
    tree.links.new(paper.outputs[0], bg.inputs['Color'])
    area('Key · silk', (1.23, -1.47, 1.82), 1.14, 1.37, 52.1, (1.0, 0.948, 0.915))
    area('Fill · pearl', (1.43, 0.94, 0.97), 1.36, 1.28, 20.17, (0.946, 0.961, 1.0))
    area('Edge · strip', (-1.21, -0.22, 1.32), 0.46, 1.43, 17.2, (0.942, 0.958, 1.0))
    area('Bounce · hands', (1.3, -0.95, -0.19), 1.45, 1.52, 4.66, (1.0, 0.975, 0.98))
    area('Rim · forearm', (-0.73, -0.47, 0.032), 0.22, 0.87, 0.83, (0.88, 0.917, 1.0), (-0.05, -0.18, 0.045))
    area('Edge · fingers', (0.51, 0.68, 0.185), 0.195, 0.46, 1.7, (1.0, 0.83, 0.71), (0.21, 0, 0))
    area('Bounce · shoulder', (0.33, -1.1, 0.33), 0.57, 0.64, 1.62, (1.0, 0.935, 0.823), (0.04, -0.2, 0.185))
    area('Fill · back', (-1.49, 0.37, -0.05), 1.76, 1.93, 17.9, (0.95, 0.969, 1.0), (-0.17, 0, -0.14))
    area('Glint · curls', (0.42, -0.15, 0.90), 0.41, 0.24, 2.94, (1.0, 0.814, 0.664), (0.14, 0, 0.37))
    area('Bounce · socks', (0.397, -0.32, -0.695), 0.58, 0.44, 1.16, (0.99, 0.942, 0.952), (0.13, 0, -0.441))
    camera = bpy.data.cameras.new('Orthographic')
    obj = bpy.data.objects.new('Tuck', camera)
    group('Studio').objects.link(obj)
    camera.type = 'ORTHO'
    scene.camera = obj
    if args.clay:
        scene.view_layers[0].material_override = bpy.data.materials['Clay']


def compose(scene, view, width):
    yaw, elev, target, height, aspect = VIEWS[view]
    scene.render.resolution_x = width
    scene.render.resolution_y = round(width / aspect)
    a, b = map(math.radians, (yaw, elev))
    v = Vector((math.sin(a) * math.cos(b), -math.cos(a) * math.cos(b), math.sin(b)))
    c = scene.camera
    c.data.ortho_scale = UNIT * height * max(1, aspect)
    c.location = Vector(world(target)) + v * 4.5
    c.rotation_euler = (-v).to_track_quat('-Z', 'Y').to_euler()


def save_scene(scene, dest):
    """Open in the same composition even on a machine without Metal."""
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = None
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                view = area.spaces.active
                view.overlay.show_overlays = False
                view.shading.color_type = 'MATERIAL'
                view.shading.show_cavity = True
                view.shading.light = 'STUDIO'
                view.region_3d.view_perspective = 'CAMERA'
                view.region_3d.view_camera_zoom = 6.0
                view.region_3d.view_distance = 1.83
    scene.camera.data.passepartout_alpha = 0.96
    scene.render.filepath = '//Tuck.png'
    device = scene.cycles.device
    scene.cycles.device = 'CPU'
    bpy.ops.wm.save_as_mainfile(filepath=str(dest), compress=True)
    scene.cycles.device = device


def main():
    if not bpy.app.background:
        raise RuntimeError('Build this portrait in a fresh Blender background process.')
    args = options()
    args.out = args.out.resolve()
    args.out.mkdir(exist_ok=True, parents=True)
    start = time.monotonic()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    palette()
    build(args.block)
    studio(scene, args)
    for i, view in enumerate(args.views):
        compose(scene, view, args.width)
        if i == 0 and args.save:
            save_scene(scene, args.out / 'Tuck.blend')
        scene.render.filepath = str(args.out / (view + '.png'))
        bpy.ops.render.render(write_still=True)
    print(
        json.dumps(
            {
                'event': 'tuck.render',
                'level': 'INFO',
                'outcome': 'ok',
                'duration_ms': round(1000 * (time.monotonic() - start)),
                'blender': bpy.app.version_string,
                'objects': len(scene.objects),
                'views': args.views,
                'width': args.width,
                'samples': args.samples,
                'device': scene.cycles.device,
                'block': args.block,
                'clay': args.clay,
            }
        ),
        flush=True,
    )


if __name__ == '__main__':
    main()
