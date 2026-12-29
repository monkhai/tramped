"""Fit the relaxed hand and transfer the MHR finger weights to the grip."""

import numpy as np

from retarget import around_x, smooth, unit


# Little to index. Close the fan at the knuckles, then flex the MCP,
# PIP and DIP in degrees. The index stays a little straighter.
_FINGERS = ((-9.5, 17., 20., 8.), (-7., 15., 19., 8.),
            (1.5, 13., 18., 8.), (5.5, 11., 16., 7.))


def _turn(p, centre, axis, degrees, influence):
    # Blend the angle, keeping each round section intact through the bend.
    a = np.deg2rad(degrees*influence[:, None])
    tangent = np.cross(axis, p-centre)
    p += np.sin(a)*tangent + (1.-np.cos(a))*np.cross(axis, tangent)


def _joint(q, influence):
    # The ring of skin shared by two bones locates their hinge on this
    # identity. Suppress the long, low-weight tails in the palm.
    return np.average(q, axis=0, weights=(influence*(1.-influence))**2)


def _relax(q, bone, weights):
    def chain(first, end):
        return (weights*((bone >= first) & (bone < end))).sum(axis=1, dtype=float)

    p = q.copy()
    # Each MHR finger has three phalanges and an end marker. Work from
    # tip to palm so the next hinge is still in its original frame.
    for i, (spread, *flex) in enumerate(_FINGERS):
        start = 4*i
        for j in (2, 1, 0):
            amount = chain(start+j, start+4)
            pivot = _joint(q, amount)
            if j == 0:
                _turn(p, pivot, (0., 0., 1.), spread, amount)
            _turn(p, pivot, (1., 0., 0.), flex[j], amount)

    # The first metacarpal opposes the fingers obliquely. Bring it down
    # from the heel of the palm, carrying its web with the thumb weights.
    axis = unit(np.array([-.60, 0., 1.]))
    for start, angle in ((19, 3.), (18, 9.)):
        amount = chain(start, 21)
        _turn(p, _joint(q, amount), axis, angle, amount)
    _turn(p, (.017, .018, .011), axis, 23., chain(16, 21))

    x, down, _ = q.T
    p[:, 2] += smooth(down, .020, .080)*(.002+.003*smooth(-x, .010, .033))
    # Distribute the loss of projected length along the hand, away from
    # the cuff. The longest pad still meets the original contact plane.
    span = p[:, 1]-.014
    p[:, 1] += (down.max()-p[:, 1].max())*span/span.max()
    return (p-q)*smooth(down, .014, .036)[:, None]


def fit(c):
    """Change only hand positions after measure(), before mesh reindexing."""
    for side, hand, pinky in ((1, 7, 44), (-1, 13, 80)):
        rows = np.flatnonzero((c.weights[:, hand] > .5) & (c.a[:, 1] < -.039))
        # Mirror the two unspread wrist frames. +X is forward, +Y runs
        # down the fingers and +Z points into the palm on either side.
        axes = np.array([1., -1., -side])
        q = (c.a[rows]-(0., -.025, side*.188))*axes
        shift = _relax(q, c.idx[rows].astype(int)-pinky, c.w[rows])
        c.p[rows] += (shift*axes) @ around_x(36.*side)


def bind(c, keep, edges):
    """Retain the native three phalanges per digit in the game palette.

    The metacarpals stay on the existing wrist. Combine each terminal
    marker with its distal segment. Process only weighted rows, preserving
    both sides of every edge bisected during tailoring.
    """
    n = len(c.p)
    # Only hand rows ever need more than the main seventeen columns.
    idx = np.argsort(-c.weights, axis=1, kind='stable')[:, :4]
    skin = np.take_along_axis(c.weights, idx, axis=1)
    a, b = edges
    for pinky, palm, first in ((44, 7, 17), (80, 13, 32)):
        mapping = np.zeros(127, dtype=np.int32)
        for j, base in enumerate([0, 4, 8, 12, 17]):
            mapping[pinky+base:pinky+base+4] = 1+3*j+np.array([0, 1, 2, 2])
        rows = np.flatnonzero(c.weights[:, palm] > 0)
        native = rows[rows < len(keep)]
        slots = np.full(n, -1, dtype=np.int32)
        slots[rows] = np.arange(len(rows))
        digits = np.zeros((len(rows)+1, 16))
        source = keep[native]
        np.add.at(digits, (slots[native, None], mapping[c.idx[source]]), c.w[source])
        if len(a):
            split = slots[n-len(a):] >= 0
            digits[slots[n-len(a):][split]] = .5*(digits[slots[a[split]]]+digits[slots[b[split]]])
        weights = np.column_stack((c.weights[rows], digits[:-1, 1:]))
        weights[:, palm] = np.maximum(0., weights[:, palm]-weights[:, 17:].sum(axis=1))
        ids = np.argsort(-weights, axis=1, kind='stable')[:, :4]
        values = np.take_along_axis(weights, ids, axis=1)
        # Tiny contributions from a neighbouring finger at a web transfer
        # to the shared palm instead of stretching the adjacent fingertip.
        rest = np.maximum(0., 1.-values.sum(axis=1))
        if rest.max() > .045:
            raise ValueError('Ambiguous finger skinning')
        values[np.arange(len(rows)), np.argmax(ids == palm, axis=1)] += rest
        skin[rows] = values
        idx[rows] = np.where(ids < 17, ids, ids+first-17)
    return idx, skin
