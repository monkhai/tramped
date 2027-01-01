"""One curved waist shared by the singlet, elastic and trouser pattern.

One half of the seam runs from the sacrum, over the iliac crest and
down the folded front. The upright axis follows the lean of the trunk.
"""

import numpy as np
from forms import mirror, spline, step, unit

SEAM = np.array(
    [
        (116.7, 356, 0),
        (116.8, 350.8, 31.5),
        (120.5, 337.85, 55.6),
        (133.4, 323.55, 64.48),
        (151.9, 308.9, 62.3),
        (162, 300, 41),
        (164, 302, 0),
    ]
)


def around(half):
    return np.vstack((half, mirror(half[-2:0:-1], -1)))


def frame(steps):
    path = spline(around(SEAM), steps, True)
    x, _, z = path.T
    # The waistband tilts forwards around the back but goes under the
    # abdomen as it approaches the leg crease.
    tilt = step(x, 116, 162)
    up = unit(np.column_stack((-0.456 + 0.887 * tilt, -np.ones_like(x), -0.04 * z / 58)))
    tangent = np.roll(path, -1, 0) - np.roll(path, 1, 0)
    out = unit(np.cross(up, tangent))
    return path, up, out


def hem():
    path, up, out = frame(2)
    rows = []
    for height, ease in [(-6.0, -3.4), (0, -1.62), (6, -0.93), (9.9, -0.46), (13.3, 0.49), (18.8, 0.14)]:
        row = path + up * height + out * ease
        rows.append(row[:13].tolist())
    return rows
