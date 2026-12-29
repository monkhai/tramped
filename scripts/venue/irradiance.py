"""Diffuse incident light along the runway and through the flight column."""
from math import pi

import numpy as np


def kernels(width, height):
    """Cosine convolution through band two, in game axes (+Y up).

    The integral is divided by pi for Lambertian albedo. For a uniform
    sphere average the Legendre multipliers become 1, 2 and 5/4. Expand
    P2(n.w) in quadratic functions of n to avoid a runtime rotation.
    """
    angle = ((np.arange(width)+.5)/width-.5)*(2*pi)
    polar = (np.arange(height)+.5)[:, None]*(pi/height)
    x = np.sin(polar)*np.sin(angle)
    y = np.cos(polar)+np.zeros_like(x)
    z = -np.sin(polar)*np.cos(angle)
    weights = np.sin(polar)
    basis = np.stack((np.ones_like(x), 2*x, 2*y, 2*z, 3.75*x*y, 3.75*y*z,
                      .3125*(3*z*z-1), 3.75*z*x, .9375*(x*x-y*y)))
    return (basis*weights/(width*weights.sum())).reshape(9, -1)


def bake_field(scene, out, render, read_rgb):
    # Both disciplines move in a vertical plane. No probes are needed
    # off the centre line. Row 1, column 7 is the specular probe origin.
    camera = scene.camera
    camera.rotation_euler = (pi/2, 0, 0)
    camera.data.type = 'PANO'
    camera.data.panorama_type = 'EQUIRECTANGULAR'
    camera.data.shift_x = camera.data.shift_y = 0
    basis = kernels(256, 128)
    field = np.empty((5, 9, 11, 4), dtype='<f2')
    field[:, :, :, 3] = 1
    path = out/'sample.exr'
    for row in range(5):
        for col in range(11):
            camera.location = (-21+3*col, 0, .65+2*row)
            render(scene, path, 256, 128, linear=True)
            rgb = np.maximum(read_rgb(path), 0)*2**scene.view_settings.exposure
            field[row, :, col, :3] = basis @ rgb.reshape(-1, 3)
    if not np.isfinite(field).all() or field[:, 0, :, :3].min() <= 0:
        raise ValueError('Incomplete irradiance grid')
    field.tofile(out/'bounce.f16')
    print('Diffuse field', field[:, 0, 7, :3], flush=True)
    path.unlink()
