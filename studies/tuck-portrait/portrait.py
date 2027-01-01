"""Build and render one Tramped flight shape. Run inside Blender 4.3+."""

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
from flight import flight_figure, flight_views
from forms import UNIT, group, world
from singlet import fit_binding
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
    ap.add_argument('--pose', choices=('tuck', 'pike', 'straight', 'twist', 'takeoff'), default='tuck')
    ap.add_argument('--clay', action='store_true')
    ap.add_argument('--metal', action='store_true')
    ap.add_argument('--save', action='store_true')
    ap.add_argument('--block', action='store_true')
    args = ap.parse_args(sys.argv[sys.argv.index('--') + 1 :] if '--' in sys.argv else [])
    args.views = [name.strip() for name in args.views.split(',')]
    args.cameras = VIEWS if args.pose == 'tuck' else flight_views(args.pose)
    if not all(name in args.cameras for name in args.views):
        ap.error('Choose one or more views from ' + ', '.join(args.cameras))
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


def full_length_lighting():
    # The key grazes the shoulder cap. A narrow return reveals the
    # crease of the near elbow and the extensor plane below it.
    area('Key · silk', (-0.56, -2.09, 2.16), 0.76, 1.05, 72.4, (1.0, 0.945, 0.901), (0, 0, 0.42))
    area('Fill · pearl', (1.68, 0.52, 0.98), 1.06, 1.54, 19.4, (0.962, 0.971, 1.0), (0, 0, 0.34))
    area('Edge · strip', (-1.26, 0.16, 1.34), 0.32, 1.61, 12.3, (0.964, 0.978, 1.0), (0, 0, 0.38))
    area('Glint · curls', (0.46, -0.28, 1.57), 0.59, 0.43, 2.77, (1.0, 0.883, 0.71), (0, 0, 0.74))
    area('Fill · back', (-1.34, 0.61, 0.14), 1.46, 2.07, 9.12, (0.965, 0.977, 1.0))
    area('Bounce · legs', (1.36, -1.06, -0.31), 1.68, 1.41, 9.13, (1.0, 0.945, 0.893), (0, 0, -0.36))
    area('Bounce · socks', (0.53, -0.72, -1.03), 0.88, 0.92, 2.32, (0.961, 0.981, 1.0), (0, 0, -0.93))
    area('Fill · instep', (0.42, -0.5, -1.48), 0.73, 0.6, 1.79, (0.95, 0.965, 1.0), (0, 0, -1.03))
    area('Edge · seam', (0.32, 0.96, -0.17), 0.29, 1.83, 1.66, (1.0, 0.92, 0.892))
    area('Rim · outside', (-0.56, -0.67, -0.15), 0.27, 1.88, 1.72, (0.912, 0.944, 1.0))
    area('Bounce · heel', (-0.61, 0.23, -1.22), 0.59, 0.65, 2.41, (0.968, 0.984, 1), (0, 0, -0.91))
    area('Edge · return', (0.97, -0.1, 0.97), 0.16, 1.27, 3.52, (1, 0.84, 0.71), (0, -0.11, 0.32))


def folded_lighting():
    area('Key · silk', (0.37, -1.72, 2.01), 0.68, 1.15, 48.7, (1.0, 0.948, 0.915))
    area('Fill · pearl', (1.48, 0.87, 0.82), 1.17, 1.14, 19.02, (0.946, 0.961, 1.0))
    area('Edge · strip', (-1.18, -0.02, 1.33), 0.32, 1.35, 16.72, (0.942, 0.958, 1.0))
    area('Bounce · hands', (1.3, -0.95, -0.19), 1.45, 1.52, 4.66, (1.0, 0.975, 0.98))
    area('Rim · forearm', (-0.73, -0.47, 0.032), 0.22, 0.87, 1.29, (0.88, 0.917, 1.0), (-0.05, -0.18, 0.045))
    area('Edge · fingers', (0.51, 0.68, 0.185), 0.195, 0.46, 1.7, (1.0, 0.83, 0.71), (0.21, 0, 0))
    area('Bounce · shoulder', (0.33, -1.1, 0.33), 0.57, 0.64, 1.62, (1.0, 0.935, 0.823), (0.04, -0.2, 0.185))
    area('Fill · back', (-1.49, 0.37, -0.05), 1.76, 1.93, 13.76, (0.95, 0.969, 1.0), (-0.17, 0, -0.14))
    area('Glint · curls', (0.42, -0.15, 0.90), 0.41, 0.24, 2.51, (1.0, 0.814, 0.664), (0.14, 0, 0.37))
    area('Bounce · socks', (0.397, -0.32, -0.695), 0.58, 0.44, 1.16, (0.99, 0.942, 0.952), (0.13, 0, -0.441))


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
    paper.inputs[1].default_value = (0.049, 0.046, 0.052, 1)
    paper.inputs[2].default_value = (0.977, 0.899, 0.834, 1)
    tree.links.new(tree.nodes.new('ShaderNodeLightPath').outputs['Is Camera Ray'], paper.inputs[0])
    tree.links.new(paper.outputs[0], bg.inputs['Color'])
    if args.pose in ('pike', 'tuck'):
        folded_lighting()
    else:
        full_length_lighting()
    camera = bpy.data.cameras.new('Orthographic')
    obj = bpy.data.objects.new(args.pose.title(), camera)
    group('Studio').objects.link(obj)
    camera.type = 'ORTHO'
    scene.camera = obj
    if args.clay:
        scene.view_layers[0].material_override = bpy.data.materials['Clay']


def compose(scene, view, width, cameras=VIEWS):
    yaw, elev, target, height, aspect = cameras[view]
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
    scene.render.filepath = '//' + dest.stem + '.png'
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
    if args.pose == 'tuck':
        build(args.block)
    else:
        flight_figure(args.pose, args.block)
    fit_binding(scene)
    scene['pose'] = args.pose
    studio(scene, args)
    if args.pose == 'pike':
        # Follow the horizontal extension without blowing out the toes.
        for lamp in scene.objects:
            if lamp.type == 'LIGHT':
                lamp.location.x += 0.47
                lamp.data.energy *= 0.94 if lamp.name.startswith('Key') else 0.84
    for i, view in enumerate(args.views):
        compose(scene, view, args.width, args.cameras)
        if i == 0 and args.save:
            save_scene(scene, args.out / (args.pose.title() + '.blend'))
        scene.render.filepath = str(args.out / (view + '.png'))
        bpy.ops.render.render(write_still=True)
    print(
        json.dumps(
            {
                'event': 'tuck.render' if args.pose == 'tuck' else 'portrait.render',
                'pose': args.pose,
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
