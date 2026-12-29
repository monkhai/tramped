"""Soft scatter from the brightest visible sources in the empty hall."""
from math import pi

import numpy as np


def scatter(light):
    """Diffuse over the sphere before cutting the four perspectives.

    The three widths in radians approximate the narrow image of a light
    through the lens, the surrounding skirt and a faint wider veil. Use
    the discrete heat kernel so even very small emitters have no negative
    ringing. Longitude wraps and its pixel pitch contracts near the poles.
    """
    h, w = light.shape[:2]
    pitch = pi/h
    step = np.sin(pi*(np.arange(h)+.5)/h)
    kx = 2*np.sin(pi*np.fft.rfftfreq(w))[None, :]/step[:, None]
    # Continue over the poles along the opposite meridian. The extension
    # only needs to cover the largest vertical filter.
    pad = int(np.ceil(5*.028/pitch))
    v = h+2*pad
    ky = 2*np.sin(pi*np.fft.rfftfreq(v))[:, None]
    result = np.zeros_like(light)
    for angle, weight in ((.0026, .022), (.008, .020), (.028, .011)):
        scale = -.5*(angle/pitch)**2
        horizontal = np.exp(scale*kx*kx)
        vertical = np.exp(scale*ky*ky)
        for c in range(3):
            a = np.fft.rfft(light[:, :, c], axis=1)
            across = np.fft.irfft(a*horizontal, n=w, axis=1)
            extended = np.pad(across, ((pad, pad), (0, 0)), mode='symmetric')
            for edge in (extended[:pad], extended[-pad:]):
                edge[:] = np.roll(edge, w//2, axis=1)
            b = np.fft.rfft(extended, axis=0)
            out = np.fft.irfft(b*vertical, n=v, axis=0)[pad:-pad]
            result[:, :, c] += weight*out
    return result


def bake_glare(scene, eye, folder, render, read_rgb):
    """Final, emission-only camera pass. Keep geometry for visibility."""
    import bpy

    camera = scene.camera
    camera.location = eye
    camera.rotation_euler = (pi/2, 0, 0)
    camera.data.type = 'PANO'
    camera.data.panorama_type = 'EQUIRECTANGULAR'
    camera.data.shift_x = camera.data.shift_y = 0
    scene.render.use_persistent_data = False
    scene.cycles.samples = 8
    scene.cycles.max_bounces = 0
    scene.cycles.use_denoising = False
    # Retain emissive lenses, exit signs and the real view through windows.
    # Do not scatter the light already reflected from the room a second time.
    for m in bpy.data.materials:
        if not m.use_nodes:
            continue
        nodes = m.node_tree.nodes
        output = m.node_tree.get_output_node('CYCLES')
        if not output:
            continue
        bsdf = nodes.get('Principled BSDF')
        source = nodes.new('ShaderNodeEmission')
        source.inputs['Strength'].default_value = 0
        if bsdf:
            source.inputs['Color'].default_value = bsdf.inputs['Emission Color'].default_value
            source.inputs['Strength'].default_value = bsdf.inputs['Emission Strength'].default_value
        m.node_tree.links.new(source.outputs[0], output.inputs['Surface'])
    path = folder/'emit.exr'
    render(scene, path, 4096, 2048, linear=True)
    # An even reduction keeps each sample centred. Suppress the dim world
    # between the lamps. The broad daylight opening needs far less gain.
    energy = read_rgb(path).reshape(1024, 2, 2048, 2, 3).mean(axis=(1, 3))
    energy *= 2**scene.view_settings.exposure
    peak = energy.max(axis=2, keepdims=True)
    energy *= np.clip((peak-.08)/.35, 0., 1.)
    if not np.isfinite(energy).all() or energy.max() < 1:
        raise ValueError('Empty light source panorama')
    field = scatter(energy)
    print('Light scatter:', field.max(), field.mean(), flush=True)
    np.rint(np.clip(field, 0, 1)*65535).astype('<u2').tofile(folder/'glare.bin')
