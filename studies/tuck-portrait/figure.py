"""Anatomy of the tucked gymnast. Sections run along the posed limbs."""

import numpy as np
from arms import arm_sculpt
from forms import bell, fuse, spline, step, surface
from head import head
from singlet import BACK, FRONT, STRAP, singlet
from trousers import pattern, sock, trousers


def collar():
    # Start exactly under the rolled edge, then carry the clavicles and
    # the left/right sternomastoid up to the base of the skull.
    edge = BACK[-1][:4] + [row[0] for row in STRAP] + FRONT[-1][:4][::-1]
    upper = [
        [200, 104, 0],
        [200, 104, 9],
        [200, 106, 17],
        [201, 111, 23],
        [206, 118, 25.4],
        [208, 125, 26.5],
        [212, 132, 29],
        [215, 144, 26],
        [219, 151, 22],
        [221, 155, 16],
        [223, 157, 8],
        [224, 158, 0],
    ]
    transition = [
        [160, 123, 0],
        [161, 123.5, 10],
        [163, 124.8, 19],
        [167, 126.7, 25.4],
        [174, 128.3, 29.1],
        [185, 130.3, 30.6],
        [193, 135.1, 31.34],
        [201, 148, 29],
        [207, 160, 26],
        [208, 170, 18],
        [209, 175, 9],
        [209, 176, 0],
    ]
    low = np.array(edge, float)
    inset = (low - [178, 155, 0]) * [0.92, 1, 0.91] + [178, 161, 0]
    e = np.array(upper)
    top = (e - [208, 126, 0]) * [0.9, 0.82, 0.87] + [225, 124, 0]
    rows = np.array([inset, low, transition, e, top])
    rows = np.concatenate([rows, rows[:, -2:0:-1] * [1, 1, -1]], axis=1)
    # Keep the trapezius flowing upwards as it narrows towards the skull.
    # Bending the path avoids a transverse ledge immediately inside the collar.
    p = np.stack([spline(row, 8, True) for row in spline(rows, 8)])
    rings = np.arange(len(p))[:, None] / 8
    trap = step(p[..., 0], 194, 163) * step(abs(p[..., 2]), 10, 28)
    p[..., 1] -= 1.92 * bell(rings - 1.64, 0.62) * trap
    p[..., 2] += np.sign(p[..., 2]) * trap * bell(rings - 1.51, 0.48) * 0.65
    x, y, z = p.transpose(2, 0, 1)
    # Seat the base of the neck under the binding. The sternomastoid
    # emerges above the rolled edge, leaving the contact line continuous.
    lip = bell(rings - 1, 0.46)
    z -= np.sign(z) * lip * step(abs(z), 20, 30) * (0.9 + 0.47 * step(x, 166, 190))
    x += (1.66 * step(x, 162, 142) + 0.54 * step(x, 186, 209) * step(abs(z), 29, 16)) * lip
    scm = x - 202 + 0.235 * (y - 137)
    w = step(abs(z), 7, 26) * step(y, 105, 120) * step(y, 181, 156) * step(rings, 0.86, 1.7)
    z += np.sign(z) * w * (1.84 * bell(scm, 5.4) - 1.29 * bell(scm + 8, 5.2) + 1.07 * bell(scm + 15, 4.9))
    y -= 0.87 * bell(y - 122 + 0.32 * (x - 178), 4.9) * bell(x - 179, 22)
    # Under the hair the nape narrows. The trapezius spreads gradually
    # towards the straps on either side of the cervical groove.
    neck = step(x, 131, 142) * step(x, 202, 183) * step(y, 156, 134)
    ridge = abs(z) - 11.7 + 0.091 * (x - 156)
    y += neck * (0.69 * bell(z, 4.14) - 1.1 * bell(ridge, 6.71) + 0.25 * bell(z - 4, 1.8))
    # Slope into the back of the collar on either side of the neck.
    # Keep the base registered to the binding.
    flank = neck * bell(rings - 2.09, 0.62) * step(abs(z), 13, 31)
    y += 3.88 * flank
    x -= 6.42 * flank
    z += 1.08 * np.sign(z) * flank
    x += neck * (0.61 * bell(z, 4.7) - 0.87 * bell(ridge, 6.3))
    y -= 1.1 * bell(z, 2.51) * bell(x - 149, 4.5)
    for _ in range(8):
        q = (np.roll(p, 1, 0) + np.roll(p, -1, 0) + np.roll(p, 1, 1) + np.roll(p, -1, 1)) * 0.25
        p += (0.66 * step(rings, 0.54, 1.3) * step(rings, 4, 2.8))[..., None] * (q - p)
    return surface('Neck and clavicles', p, 'Skin', 'Head', sub=0)


def build(block):
    singlet()
    fuse('Head and neck', [head(block), collar()], 0.92 if block else 0.68, 11, 1)
    cloth = pattern(block)
    legs, t, _, _ = cloth
    shin = slice(*np.searchsorted(t[:, 0], [11, 17]))
    pair = {side: arm_sculpt(block, leg[shin], side) for side, leg in legs.items()}
    trousers(block, cloth, pair)
    for side in [-1, 1]:
        sock(side, block)
