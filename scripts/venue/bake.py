"""Path-trace the static space behind the two live gymnastics disciplines.

Run from Blender in background mode. See design/materials/desktop.md.
All input/output paths are relative to the working directory.
"""
from pathlib import Path
from math import pi
from hashlib import sha256
import argparse
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from hall_common import mat, box


def area(name, center, aim, watts, width, depth, color):
    data = bpy.data.lights.new(name, 'AREA')
    data.energy = watts
    data.shape = 'RECTANGLE'
    data.size, data.size_y = width, depth
    data.color = color
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.location = center
    obj.rotation_euler = (Vector(aim)-obj.location).to_track_quat('-Z', 'Y').to_euler()


def studio_lights(scene, kind, park, sun, sky, direction):
    world = bpy.data.worlds.new('Lighting')
    scene.world = world
    world.use_nodes = True
    nodes = world.node_tree.nodes
    link = world.node_tree.links.new
    bg = nodes.get('Background')
    if kind != 'gym':
        bg.inputs[0].default_value = (.012, .016, .032, 1)
        # Banks of sports optics facing the deck, with very little
        # illumination behind the rail. Roof lights are in competition.py.
        for x in range(-30, 31, 10):
            for y in (-6, 6):
                area('Deck', (x,y,16.5), (x,0,1), 1050, 8, 1.3, (.87,.915,1))
        return
    hdr = bpy.data.images.load(str(park.resolve()))
    # The sunny sky has a tightly concentrated solar disc. Keep the broad
    # field and assign direct sun to its own sampled source for lower noise.
    color = np.empty(len(hdr.pixels), np.float32)
    hdr.pixels.foreach_get(color)
    rgb = color.reshape(-1,4)[:,:3]
    rgb /= np.maximum(1., rgb.max(axis=1,keepdims=True)/8.)
    hdr.pixels.foreach_set(color)
    hdr.update()
    hdr.pack()
    environment = nodes.new('ShaderNodeTexEnvironment')
    environment.image = hdr
    mapping = nodes.new('ShaderNodeMapping')
    mapping.inputs['Rotation'].default_value[2] = -.9
    link(nodes.new('ShaderNodeTexCoord').outputs['Generated'], mapping.inputs['Vector'])
    link(mapping.outputs['Vector'], environment.inputs['Vector'])
    link(environment.outputs['Color'], bg.inputs['Color'])
    bg.inputs['Strength'].default_value = sky
    key = bpy.data.lights.new('Winter sun', 'SUN')
    key.energy = sun
    key.angle = .011
    key.color = (1., .868, .698)
    light = bpy.data.objects.new('Winter sun', key)
    light.rotation_euler = Vector(direction).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.collection.objects.link(light)
    for x in range(-25,26,10):
        for y in (-11.3,1.9,8.3):
            area('Training lights', (x,y,10.8), (x,y,0), 158, 5, 1.25, (.68,.82,1.))


def configure(args):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.render.threads_mode = 'FIXED'
    scene.render.threads = 8
    if not args.cpu:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        prefs.compute_device_type = 'METAL'
        prefs.refresh_devices()
        for device in prefs.devices:
            device.use = device.type == 'METAL'
        if not any(x.use for x in prefs.devices):
            raise RuntimeError('Metal unavailable. Use --cpu to render on CPU.')
        scene.cycles.device = 'GPU'
    c = scene.cycles
    c.seed = 19243
    c.use_adaptive_sampling = True
    c.adaptive_threshold = .013
    c.use_denoising = True
    c.samples = args.samples
    c.max_bounces = 6
    c.diffuse_bounces = 4
    c.glossy_bounces = 3
    c.transparent_max_bounces = 6
    c.sample_clamp_indirect = 6
    scene.view_settings.view_transform = 'AgX'
    # The gym is lit by the sky. A second contrast boost in the darker
    # competition halls crushes the space below the balcony to black.
    scene.view_settings.look = 'AgX - Medium High Contrast' if args.kind == 'gym' else 'None'
    scene.view_settings.exposure = args.exposure
    scene.render.image_settings.color_mode = 'RGB'
    scene.render.resolution_percentage = 100
    scene.render.dither_intensity = .75
    cam = bpy.data.cameras.new('Bake')
    cam.sensor_fit = 'HORIZONTAL'
    cam.sensor_width = 36
    cam.clip_start = .01
    cam.clip_end = 300
    camera = bpy.data.objects.new('Bake', cam)
    bpy.context.collection.objects.link(camera)
    scene.camera = camera
    return scene


def room(scene, args):
    if args.kind == 'gym':
        from walls import build_walls
        from roof import build_roof
        from storage import build_storage
        from fittings import build_fittings
        build_roof()
        build_walls()
        build_fittings()
        build_storage()
        deck = mat('Maple diffuse ground', '#c8af8d', .65)
    else:
        from competition import build_arena
        build_arena(args.kind)
        deck = mat('Carpet', '#536d86', .91)
    # Diffuse ground capture. A varnish lobe is evaluated separately at
    # playback from the camera's actual position and the radiance field.
    deck.node_tree.nodes['Principled BSDF'].inputs['Specular IOR Level'].default_value = 0.
    court = box('Court', (0,0,-.05), (105,78,.10), deck)
    studio_lights(scene, args.kind, args.sky_image, args.sun, args.sky, args.sun_ray)
    bpy.context.view_layer.update()
    print('Built', args.kind, len(scene.objects), 'objects', flush=True)
    return court


def project(cam, eye, centre, right, up, width, orthogonal=False):
    # Independent off-axis frusta share a single optical centre.
    r, u = Vector(right), Vector(up)
    back = r.cross(u)
    cam.matrix_world = Matrix.Translation(eye) @ Matrix((r,u,back)).transposed().to_4x4()
    v = Vector(centre) - Vector(eye)
    if orthogonal:
        cam.data.type = 'ORTHO'
        cam.data.ortho_scale = width
    else:
        assert v.dot(back) < 0.
        cam.data.type = 'PERSP'
        cam.data.lens = -cam.data.sensor_width*v.dot(back)/width
    cam.data.shift_x = v.dot(r)/width
    cam.data.shift_y = v.dot(u)/width


def render(scene, path, width, height, *, linear=False):
    scene.render.resolution_x, scene.render.resolution_y = width, height
    settings = scene.render.image_settings
    if linear:
        settings.file_format = 'OPEN_EXR'
        settings.color_depth = '32'
        settings.exr_codec = 'ZIP'
    else:
        settings.file_format = 'PNG'
        settings.color_depth = '8'
    scene.render.filepath = str(path.resolve())
    print('Tracing', path, width, height, flush=True)
    bpy.ops.render.render(write_still=True)
    print('Finished', path, sha256(path.read_bytes()).hexdigest(), flush=True)


def probe(scene, out, scale, exposure):
    cam = scene.camera
    cam.location = (0,0,2.65)
    cam.rotation_euler = (pi/2,0,0)
    cam.data.type = 'PANO'
    cam.data.panorama_type = 'EQUIRECTANGULAR'
    cam.data.shift_x = cam.data.shift_y = 0
    # Integrate small sources over the texel before packing to RGBE.
    mult = max(1, int(4*scale))
    path = out/'incident.exr'
    render(scene,path,128*mult,64*mult,linear=True)
    field = np.maximum(0,read_rgb(path))*2**exposure
    image = field.reshape((64,mult,128,mult,3)).mean(axis=(1,3))
    peak = image.max(axis=2)
    print('Probe levels:', image.mean(axis=(0,1)), np.percentile(peak,[5,50,95,99,100]))
    power = np.ceil(np.log2(np.maximum(peak, 1e-12)*256/255.))
    rgba = np.empty((64,128,4),dtype=np.uint8)
    rgba[:,:,:3] = np.round(image*np.exp2(8-power)[:,:,None]).clip(0,255)
    rgba[:,:,3] = np.where(peak>0,power+128,0)
    rgba.tofile(out/'light.bin')


def read_rgb(path):
    im = bpy.data.images.load(str(path.resolve()))
    data = np.empty(len(im.pixels),dtype=np.float32)
    im.pixels.foreach_get(data)
    result = data.reshape(im.size[1],im.size[0],4)[::-1,:,:3]
    bpy.data.images.remove(im)
    return result


def obstruction(scene, source, out, scale):
    """Divide out the empty court lighting. The receiver remains live."""
    cam = scene.camera
    project(cam, (0,-.5,6), (0,-.5,0), (1,0,0), (0,1,0), 10., True)
    width = round(128*scale)*10
    height = width*4//5
    bare, occupied = out/'empty.exr', out/'frame.exr'
    render(scene, bare, width, height, linear=True)
    stream = np.fromfile(source, dtype='<f4')
    finishes = [mat('Frame', '#aab4bd', .4, .91), mat('Safety covers', '#15478f', .50)]
    added = []
    while stream.size:
        kind, count = map(int,stream[:2])
        xyz = stream[2:2+count*3].reshape(-1,3)
        stream = stream[2+count*3:]
        mesh = bpy.data.meshes.new('Occluder')
        mesh.from_pydata(xyz.tolist(), [], np.arange(count).reshape(-1,3).tolist())
        mesh.materials.append(finishes[kind])
        obj = bpy.data.objects.new('Occluder', mesh)
        scene.collection.objects.link(obj)
        obj.visible_camera = False
        added.append(obj)
    render(scene, occupied, width, height, linear=True)
    for obj in added:
        bpy.data.objects.remove(obj, do_unlink=True)
    ratio = read_rgb(occupied) / np.maximum(.0001, read_rgb(bare))
    # Fade small denoising differences to exactly 1 at the patch edge.
    v,u = np.mgrid[0:height,0:width]
    fade = np.minimum(np.minimum(u,width-u-1),np.minimum(v,height-v-1))
    fade = np.clip(fade/(.061*width),0.,1.)[:,:,None]
    np.uint8(np.rint(255*(1.-fade+fade*np.clip(ratio,0.,1.)))).tofile(out/'contact.rgb')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('kind',choices=('gym','bowl','timber','drape'))
    parser.add_argument('--out',type=Path,required=True)
    parser.add_argument('--sky-image',type=Path,default=Path('ballawley_park_2k.hdr'))
    parser.add_argument('--samples',type=int,default=24)
    parser.add_argument('--scale',type=float,default=1.)
    parser.add_argument('--cpu',action='store_true')
    parser.add_argument('--sky',type=float,default=1.78)
    parser.add_argument('--sun',type=float,default=10.)
    # The west windows cross the upper flight and a few approach strides.
    # Keep this ray aligned with web/film/sunlight.js (x, -z, y).
    parser.add_argument('--sun-ray',type=float,nargs=3,default=(1.,.284,-.18))
    parser.add_argument('--exposure',type=float)
    parser.add_argument('--frame',type=Path)
    parser.add_argument('--passes',nargs='+',default=['front','left','right','vault','court','probe','contact','props','seats','bounce','glare'])
    args = parser.parse_args(sys.argv[sys.argv.index('--')+1:])
    gym = args.kind=='gym'
    if args.exposure is None:
        args.exposure = -.39 if gym else 0.
    if args.frame is None:
        args.frame = Path('frame.f32' if gym else 'event.f32')
    out = args.out
    out.mkdir(exist_ok=True,parents=True)
    scene = configure(args)
    if args.passes == ['officials']:
        from officials import portraits
        portraits(scene, out, render)
        return
    if args.passes == ['portraits']:
        from gallery import portraits
        portraits(scene, out, render)
        return
    court = room(scene,args)
    # Store only the space outside the optical box. Camera, gymnast, bed,
    # track and scoring marks all live on the inside at native resolution.
    x, back, near, h = (32,13,-16,11.5) if gym else (29.375,17.4375,-20,12.5)
    eye = (1.8,-11.,3.85)
    mid = (near+back)*.5
    faces = {
        'front': ((0,back,h/2),(1,0,0),(0,0,1),x*2,h),
        'left': ((-x,mid,h/2),(0,1,0),(0,0,1),back-near,h),
        'right': ((x,mid,h/2),(0,-1,0),(0,0,1),back-near,h),
        'vault': ((0,mid,h),(1,0,0),(0,-1,0),x*2,back-near),
        'court': ((0,mid,0),(1,0,0),(0,1,0),x*2,back-near),
    }
    # Cycles can retain the previous camera render's scene and return
    # empty vertex colours for a subsequent bake. Bake geometry in a
    # fresh scene before enabling the cache for the camera passes.
    vertex_passes = ('props', 'seats')
    for name in sorted(args.passes, key=lambda p: (p=='glare', p not in vertex_passes)):
        # The isolated light pass changes the materials and must be last.
        if name=='glare':
            from glare import bake_glare
            bake_glare(scene,eye,out,render,read_rgb)
            continue
        scene.render.use_persistent_data = name not in vertex_passes
        camera = scene.camera
        props = [o for o in scene.objects if o.name.startswith('Storage |')]
        if name=='props':
            if gym:
                from props import bake_props
                bake_props(scene,props,out)
            continue
        if name=='seats':
            if not gym:
                from seating import bake_seating
                bake_seating(scene,out)
            continue
        if name=='bounce':
            from irradiance import bake_field
            bake_field(scene,out,render,read_rgb)
            continue
        if name=='contact':
            obstruction(scene,args.frame,out,args.scale)
            continue
        if name=='probe':
            probe(scene,out,args.scale,args.exposure)
            continue
        if name=='view':
            camera.data.type = 'PERSP'
            camera.location = eye
            camera.rotation_euler = (Vector((0,0,3.1))-camera.location).to_track_quat('-Z','Y').to_euler()
            camera.data.lens = 29
            camera.data.shift_x = camera.data.shift_y = 0
            render(scene,out/'view.png',int(1920*args.scale),int(1080*args.scale))
            continue
        centre, right, up, w, height = faces[name]
        floor = name=='court'
        hidden = []
        for obj in scene.objects:
            if not floor and not obj.name.startswith(('Storage |','Seating |')):
                continue
            if obj.type in ('MESH','CURVE','FONT') and obj!=court and obj.visible_camera:
                obj.visible_camera = False
                hidden.append(obj)
        project(camera,(0,mid,18) if floor else eye,centre,right,up,w,floor)
        pitch = (32 if floor else 64) * args.scale
        render(scene,out/(name+'.png'),round(w*pitch),round(height*pitch))
        for obj in hidden:
            obj.visible_camera = True


if __name__=='__main__':
    main()
