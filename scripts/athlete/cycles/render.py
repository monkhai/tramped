"""Photograph the actual game surfaces with Blender Cycles, or bake visibility for live play."""

from math import cos, radians, sin
from pathlib import Path
import argparse
import sys

import bpy
import numpy as np
from mathutils import Vector

source = Path(__file__).resolve().parent
sys.path[:0] = [str(source), str(source.parents[1] / 'venue')]
from bake import configure, room
from model import character, manifest
from studio import studio
from visibility import bake_visibility


def bake_models(scene, args, folders):
    for folder in folders:
        data = manifest(folder)
        for opened in ([False, True] if data['pose'] in ('standing', 'straight', 'tuck', 'pike') else [False]):
            objects = character(folder, dress=False, open_grip=opened)
            arrays = bake_visibility(scene, objects, args.samples)
            name = 'open' if opened else 'closed'
            prefix = args.out / data['who'] / data['pose']
            prefix.mkdir(exist_ok=True, parents=True)
            for obj, values in zip(objects, arrays):
                part = obj.name.split()[-1]
                if len(values) != len(obj.data.vertices):
                    raise ValueError('Lost pose vertex registration')
                values.astype('<f4').tofile(prefix / f'{part}-{name}.f32')
                mesh = obj.data
                bpy.data.objects.remove(obj, do_unlink=True)
                bpy.data.meshes.remove(mesh)
            levels = np.concatenate(arrays)
            print('Visibility', folder, name, len(levels), np.percentile(levels, [0, 10, 50, 95, 100]), flush=True)
            if not .24 < levels.mean() < .9999 or levels.max() < .8:
                raise ValueError('Unexpected light levels')


def photograph(scene, args, folders):
    angle = radians(args.angle)
    if args.kind == 'studio':
        studio(scene, angle)
    else:
        room(scene, args)
    if args.apparatus:
        from apparatus import apparatus
        from webbing import webbing
        apparatus(args.apparatus)
        webbing()
    if args.ev is not None:
        scene.view_settings.exposure = args.ev
    scene.render.resolution_x, scene.render.resolution_y = args.width, args.height
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_depth = '8'
    scene.cycles.adaptive_threshold = args.noise
    scene.cycles.use_denoising = not args.no_denoise
    scene.cycles.transparent_max_bounces = 24
    axis = Vector((cos(angle), -sin(angle), 0.))
    right = Vector((sin(angle), cos(angle), 0.))
    figures = []
    for i, folder in enumerate(folders):
        shift = right * ((i - .5*(len(folders)-1))*args.spacing)
        shift.z = args.raise_by
        figures.extend(character(folder, offset=shift, on_floor=True))
    corners = np.array([tuple(p) for obj in figures for p in obj.bound_box])
    lo, hi = np.min(corners[:, 2]), np.max(corners[:, 2])
    centre = (lo + hi)*.5 if args.focus is None else args.focus
    span = args.span if args.span else (hi-lo)*1.12
    target = Vector((0., 0., centre)) + right*args.pan
    camera = scene.camera
    camera.location = target + axis*args.distance + Vector((0., 0., args.lift))
    camera.rotation_euler = (target-camera.location).to_track_quat('-Z', 'Y').to_euler()
    width = span*args.width/args.height
    camera.data.lens = camera.data.sensor_width * args.distance / width
    camera.data.dof.use_dof = args.aperture > 0
    if args.aperture > 0:
        camera.data.dof.focus_distance = (camera.location-target).length
        camera.data.dof.aperture_fstop = args.aperture
        camera.data.dof.aperture_blades = 9
    bpy.context.view_layer.update()
    if args.blend:
        args.blend.parent.mkdir(parents=True, exist_ok=True)
        for img in bpy.data.images:
            if img.source == 'GENERATED' and img.has_data:
                img.pack()
        bpy.ops.wm.save_as_mainfile(filepath=str(args.blend.resolve()), compress=True)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(args.out.resolve())
    print('Photograph', len(figures), 'pieces, height', round(hi-lo, 4),
          'm, focus', round(centre, 4), 'm, span', round(span, 4), flush=True)
    result = bpy.ops.render.render(write_still=True)
    if 'FINISHED' not in result:
        raise RuntimeError(result)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('input', type=Path)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--models', nargs='+', choices=('male', 'female'), default=['male', 'female'])
    parser.add_argument('--apparatus', type=Path)
    parser.add_argument('--poses', nargs='+', default=['standing'])
    parser.add_argument('--visibility', action='store_true')
    parser.add_argument('--samples', type=int, default=128)
    parser.add_argument('--cpu', action='store_true')
    parser.add_argument('--kind', choices=['studio', 'gym', 'bowl', 'timber', 'drape'], default='studio')
    parser.add_argument('--angle', type=float, default=32.)
    parser.add_argument('--width', type=int, default=1550)
    parser.add_argument('--height', type=int, default=1800)
    parser.add_argument('--spacing', type=float, default=.78)
    parser.add_argument('--span', type=float)
    parser.add_argument('--distance', type=float, default=8.25)
    parser.add_argument('--lift', type=float, default=.02)
    parser.add_argument('--focus', type=float)
    parser.add_argument('--pan', type=float, default=0.)
    parser.add_argument('--raise-by', type=float, default=0.)
    parser.add_argument('--aperture', type=float, default=0.)
    parser.add_argument('--ev', type=float)
    parser.add_argument('--noise', type=float, default=.008)
    parser.add_argument('--no-denoise', action='store_true')
    parser.add_argument('--blend', type=Path)
    parser.add_argument('--sky-image', type=Path, default=Path('ballawley_park_2k.hdr'))
    args = parser.parse_args(sys.argv[sys.argv.index('--')+1:])
    args.exposure = -.39 if args.kind == 'gym' else 0.
    args.sun, args.sky, args.sun_ray = 10., 1.78, (1., .284, -.18)
    scene = configure(args)
    folders = [args.input / who / pose for pose in args.poses for who in args.models]
    print('Renderer', bpy.app.version_string, scene.render.engine, scene.cycles.device,
          'samples', args.samples, flush=True)
    if args.visibility:
        bake_models(scene, args, folders)
    else:
        photograph(scene, args, folders)


if __name__ == '__main__':
    main()
