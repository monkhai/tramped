"""Anatomy of the tucked gymnast. Sections run along the posed limbs."""

import numpy as np
from arms import arms
from forms import bell, fuse, spline, step, surface
from head import head
from singlet import BACK, FRONT, STRAP, singlet
from trousers import pattern, sock, trousers


def collar():
    # Start exactly under the rolled edge, then carry the clavicles and
    # the left/right sternomastoid up to the base of the skull.
    edge = BACK[-1][:4] + [row[0] for row in STRAP] + FRONT[-1][:4][::-1]
    upper = [
        [196, 101, 0],
        [197, 102, 10],
        [199, 104, 19],
        [202, 109, 26],
        [205, 114, 29],
        [208, 121, 30],
        [212, 132, 29],
        [215, 144, 26],
        [219, 151, 22],
        [221, 155, 16],
        [223, 157, 8],
        [224, 158, 0],
    ]
    transition = [
        [156, 126, 0],
        [157, 124, 11],
        [159, 122, 20],
        [160, 120, 30],
        [169, 118, 32],
        [184, 121, 32],
        [194, 133, 31],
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
    p = np.stack([spline(row, 6, True) for row in spline(rows, 6)])
    x, y, z = p.transpose(2, 0, 1)
    lip = bell(np.arange(len(p))[:, None] - 6, 2.86)
    z -= np.sign(z) * lip * step(abs(z), 20, 30) * 1.93
    x += (1.66 * step(x, 162, 142) + 0.54 * step(x, 186, 209) * step(abs(z), 29, 16)) * lip
    scm = x - 202 + 0.235 * (y - 137)
    w = step(abs(z), 7, 26) * step(y, 105, 120) * step(y, 181, 156)
    z += np.sign(z) * w * (2.55 * bell(scm, 4.6) - 2.24 * bell(scm + 8, 5.2) + 1.8 * bell(scm + 15, 4.7))
    y -= 1.68 * bell(y - 122 + 0.32 * (x - 178), 3.5) * bell(x - 179, 22)
    return surface('Neck and clavicles', p, 'Skin', 'Head', sub=0)


def build(block):
    singlet()
    fuse('Head and neck', [head(block), collar()], 0.92 if block else 0.68, 11, 1)
    cloth = pattern(block)
    p, _, _, samples = cloth
    arm = arms(block, p[11 * samples : 17 * samples])
    trousers(block, cloth, arm)
    for side in [-1, 1]:
        sock(side, block)
