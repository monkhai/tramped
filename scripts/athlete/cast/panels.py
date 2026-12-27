"""Cut and tension the two competition jerseys on the continuous MHR surface."""

import numpy as np

from retarget import smooth


def _bell(x, width):
    return np.exp(-(x/width)**2)


def _pull(d, run, width=.013):
    """One pressed lip and its shallow hollow. Both end at |run| = 1."""
    tip = np.maximum(0., 1.-run*run)
    cross = d / (width*(.72+.28*tip))
    return tip**2 * (_bell(cross, 1.) - .68*_bell(cross+1.24, .81))


def _cut(c, field, region):
    """Measure from the actual cut segments, even over the shoulder saddle.

    The pattern sets the zero crossing. Its gradient in the flat pattern
    would give a varying width of tape on a steeply sloping surface.
    """
    side = field >= 0.
    a, b, d = side[c.f.T]
    tri = c.f[(a != b) | (b != d)]
    i, j = tri.ravel(), tri[:, [1, 2, 0]].ravel()
    cross = side[i] != side[j]
    i, j = i[cross], j[cross]
    t = field[i]/(field[i]-field[j])
    line = c.p[i] + t[:, None]*(c.p[j]-c.p[i])
    start, end = line[::2], line[1::2]
    delta = end-start
    length2 = np.maximum(1.e-16, np.sum(delta*delta, axis=1))

    # Only compare against segments within 50 mm of a small spatial cell.
    distance = np.full(len(field), .050)
    near = np.flatnonzero(region & (np.abs(field) < .080))
    cells, cell = np.unique(np.floor(c.p[near]/.080), axis=0, return_inverse=True)
    cell = cell.ravel()
    low, high = np.minimum(start, end)-.050, np.maximum(start, end)+.050
    for k, origin in enumerate(.080*cells):
        use = np.all((low <= origin+.080) & (high >= origin), axis=1)
        if not use.any():
            continue
        rows = near[cell == k]
        q = c.p[rows, None]-start[use]
        axis = delta[use]
        along = np.einsum('ijk,jk->ij', q, axis)/length2[use]
        q -= np.clip(along, 0., 1.)[:, :, None]*axis
        distance[rows] = np.minimum(.050, np.sqrt(np.einsum('ijk,ijk->ij', q, q).min(axis=1)))
    c.cloth[region] = np.copysign(distance[region], field[region])
    rows = np.flatnonzero(region & (c.cloth > -.012))
    return rows, c.cloth[rows]


def _bridge(c, rows):
    """Span small skin hollows with tension between neighbouring vertices.

    Relax only the outward component, allowing a millimetre of compression
    at a high point. The two sides of the armpit are never neighbours.
    """
    local = np.full(len(c.p), -1, dtype=np.int32)
    local[rows] = np.arange(len(rows))
    tri = local[c.f]
    tri = tri[(tri >= 0).all(axis=1)]
    i, j = tri.ravel(), tri[:, [1, 2, 0]].ravel()
    p, normal = c.p[rows], c.normals[rows]
    edge = p[j]-p[i]
    w = 1./np.maximum(.005**2, np.sum(edge*edge, axis=1))
    w /= np.bincount(i, w)[i]

    def mean(a):
        return np.bincount(i, w*a, minlength=len(rows))

    gap = mean(np.einsum('ij,ij->i', edge, normal[i]))
    lift = np.zeros(len(rows))
    for _ in range(9):
        lift = np.clip(gap+mean(lift[j]), -.0011, .006)
    direction = .32*normal + .68*np.column_stack([mean(v[j]) for v in normal.T])
    return lift, direction


def _bodice(p, female):
    x, y, z = p.T
    az = np.abs(z)
    side = np.clip(z/.12, -1., 1.)
    front, back = smooth(x, .022, .084), smooth(-x, .018, .074)
    # Distance around the rib cage from the side seam, positive in front.
    u = .132*np.arctan2(x+.006, az)
    pit = y-.385+.006*side
    gather = .0042*_pull(pit+(.51+.17*side)*u+1.6*u*u, (u-.052)/.078)
    gather += .0031*_pull(pit+.031+.17*u, (u-.036+.009*side)/.063, .011)
    gather += .0035*_pull(pit-.53*u-.009, (u+.048)/.074)
    gather *= 1. if female else .68
    if not female:
        # Ease through the hollow below the ribs. The jersey spans the
        # gap, then collects above the tucked edge of the singlet.
        gather += .0056*front*_bell(y-.356, .062)
        gather += .0026*front*_pull(y-.187-.09*z-.003*np.sin(36.*z), (z-.056)/.104, .013)
        gather += .0024*front*_pull(.224-y+.27*z+1.1*z*z, (z+.106)/.069, .009)
        gather += .0027*back*_pull(y-.157+.128*z-.006*np.sin(24.*z), (z-.013)/.151, .008)

    # A short pull into either side seam. The front stays taut.
    flank = y-.223+.29*u+.009*side-1.8*u*u
    gather += (.0029+.0006*side)*_pull(flank, (u+.015*side)/.093, .015)
    gather += .0011*_bell(x+.006+.031*(y-.23), .008)*smooth(az, .074, .116)*smooth(y, .399, .348)

    # The singlet packs down behind the elastic. The suit has a longer
    # return which breaks high over one hip and tapers across the back.
    left, right = z+.063, z-.048
    if female:
        roll = y-.168-.068*z-1.25*z*z+.007*np.sin(38.*z+.41)
        turn = .029-roll-.14*z+.72*z*z
        high = y-.224+.46*left-1.28*left*left
    else:
        roll = y-.173+.13*z-.008*_bell(left, .048)
        turn = .196-y+.21*right+1.12*right*right
        high = y-.215+.31*left-1.07*left*left
    gather += back*(.0059*_pull(roll, (z+.019)/.158, .014)
                    + .0045*_pull(turn, right/.109, .012)
                    + .0036*_pull(high, left/.096, .014))

    # Carry the cloth from one high point to the next across the sternum
    # and spine. Span in X so the two sides of a hollow cannot cross.
    span = front*_bell(z, .053)*((.008 if female else .004)*_bell(y-.402, .085)
                                 + .003*_bell(y-.178, .053))
    span += .0032*front*_bell(az-.064, .070)*_bell(y-.327, .049)
    span -= .0042*back*_bell(z, .044)*_bell(y-.342, .156)
    return gather, span


def _dress(c, rows, d, gathers, span, binding):
    x, y, z = c.p[rows].T
    lift, normal = _bridge(c, rows)
    # Fold the tape back inside the garment. The fine second row of
    # stitching sits in the pressed channel just beyond the roll.
    lip = .0025*_bell(d-.0046, .0049) - .0012*_bell(d-binding, .0042)
    lip -= .00055*_bell(d+.002, .0029)
    thickness = .0023 + lift + 1.47*gathers*smooth(d, .007, .023)
    thickness = lip + smooth(d, -.0025, .0035)*np.maximum(-.001, thickness)
    pit = _bell(x, .045)*_bell(y-.432, .054)*_bell(np.abs(z)-.175, .043)
    shift = normal*((1.-.77*pit)*thickness)[:, None]
    shift[:, 0] += span*smooth(d, .009, .036)
    if c.female:
        # Keep the medial faces separate at the folded gusset.
        shift[:, 2] *= 1.-smooth(y, .037, -.044)*smooth(np.abs(z), .037, .004)
    else:
        shift *= smooth(y, .14, .161)[:, None]
    c.p[rows] += shift


def _singlet(c):
    x, y, z = c.p.T
    az, front = np.abs(z), smooth(x, -.042, .064)
    # Round scoop, shallower at the back. Widen it above the shoulder
    # so the continuation of the pattern clears the neck completely.
    depth = .048+.041*front
    neck = np.hypot(az, np.maximum(.586-y, 0.)*.091/depth)-.091
    neck -= .055*smooth(y, .592, .638)
    # Join the sides of the broad straps to the curved underarm floor.
    # Carry the front over the outside of the pectoral. The extra width
    # runs out above the clavicle, leaving the shoulder cap free.
    strap = .136+.017*smooth(y, .397, .548)-az
    strap += (.005+.011*_bell(y-.458, .073))*front
    floor = (.388-y+5.45*(x+.007)**2)/np.hypot(1., 10.9*(x+.007))
    hole = np.maximum(strap, floor) + np.maximum(.043-np.abs(strap-floor), 0.)**2/.172
    cut = np.minimum(np.minimum(hole, neck), .205-az)
    region = (y >= .14) | (c.arm > .5)
    rows, d = _cut(c, cut, region)
    gather, span = _bodice(c.p[rows], False)
    _dress(c, rows, d, gather, span, .013)


def _gusset(p):
    """Stretch the centre panel between the tops of the two thighs."""
    x, y, z = p.T
    az = np.abs(z)
    support = (az > .036) & (az < .074) & (y > -.061) & (y < .011)
    front = np.max(x[support], initial=.086)
    back = np.min(x[support], initial=-.095)
    target = np.where(x > 0., front, back)*(1.-.21*(az/.15)**2)
    span = smooth(az, .077, .009)*smooth(np.abs(x), .016, .067)
    span *= smooth(y, -.130, -.057)*smooth(y, .086, .026)
    return span*np.clip(.73*(target-x), -.017, .011)


def leg_opening(p):
    """Front arc at the hip crease, full seat behind, joined at the side.

    In the 7° bind stance the gusset crosses the midline at -96 mm.
    Keep its entire underside opaque. The back curve follows the gluteal
    fold longer than the front before rising to the same side binding.
    """
    x, y, z = p.T
    width = np.abs(z)
    front = -.116+.156*smooth(width, .012, .164)
    seat = -.119+.160*np.minimum(width/.164, 1.)**3.75
    edge = seat+(front-seat)*smooth(x, -.059, .079)
    # Return across the underside without forming a short inner leg.
    edge += .014*smooth(width, .077, .018)
    return y-edge


def _leotard(c):
    x, y, z = c.p.T
    # Cut the lower body once. At the shoulders the finals include
    # sleeveless, three-quarter and full sleeves. Leave the bare contours
    # to the interchangeable top pattern in web/cast/neckline.js.
    neck = .568 + .052*smooth(np.abs(z), .017, .108)-y
    hem = leg_opening(c.p)
    cut = np.minimum(neck, np.where(c.arm > .5, -.10, hem))
    rows, d = _cut(c, cut, np.ones(len(x), dtype=bool))
    x, y, z = c.p[rows].T
    az, arm = np.abs(z), smooth(c.arm[rows], .025, .82)
    gather, span = _bodice(c.p[rows], True)
    # Ease diagonal tension out from the leg openings over the hips.
    side = np.clip(z/.11, -1., 1.)
    # Bias folds die out before reaching centre front. Vary the take-up
    # at each side seam and turn the lower crease into a short dart.
    hip = y+.103-(1.18+.064*side)*az+3.45*(az-.056)**2
    gather += smooth(x, .012, .073)*(
        (.00188-.00049*side)*_pull(hip, (az-.089+.013*side)/.068, .014)
        + (.00118+.00068*side)*_pull(hip+.025+(.17+.25*side)*(az-.10),
                                   (az-.109+.009*side)/.050, .010))
    gather += smooth(-x, .024, .076)*.0033*_pull(y-.091-.13*z-.56*z*z, (z+.036)/.133)
    span += _gusset(c.p[rows])
    pull = y-.184-.242*z-.006*side+.21*z*z
    gather += smooth(x, .019, .078)*(.0023*_pull(pull, (z+.086)/.086, .014)
                    + .0028*_pull(.024-pull-.087*z, (z+.105)/.067, .009))
    # Taper the shared torso relief below the lowest armhole. Do not
    # leave an embossed collar, wrist rings or elbow creases on bare skin.
    torso = (1.-arm)*smooth(y, .535, .410)
    upper = rows[y > .30]
    original = c.p[upper].copy()
    _dress(c, rows, d, gather*torso, span*torso, .013)
    amount = smooth(original[:, 1], .465, .346)*smooth(c.arm[upper], .45, .04)
    c.p[upper] = original + (c.p[upper]-original)*amount[:, None]


def fit(c) -> None:
    """Fit one garment in bind space. The trousers and socks own their cuts."""
    if c.female:
        _leotard(c)
    else:
        _singlet(c)
