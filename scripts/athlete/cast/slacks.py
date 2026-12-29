"""Cut the men's competition whites on the continuous MHR bind surface."""

import numpy as np

from retarget import around_x, smooth


# Millimetres along and down the cloth. Each tuck has two ends, a signed
# bow, a width and a depth. The two panels take up slack in different places.
# On the yoke, measure down from the elastic and around from centre front.
_YOKE = (
    ((38, 31, 56, 116, -5, 11, 3.5), (96, 34, 63, 145, 5, 13, 4.8),
     (115, 33, 101, 95, 1, 10, 3), (168, 31, 185, 110, -3, 11, 3.2),
     (293, 30, 308, 96, 4, 12, 2.7),
     (10, 196, 119, 156, 6, 14, 5.6), (14, 219, 92, 207, -5, 11, 4),
     (222, 162, 357, 258, 13, 15, 6), (270, 232, 369, 285, 6, 12, 4.6)),
    ((20, 34, 14, 113, 3, 10, 2.8), (63, 30, 40, 141, 4, 12, 4.2),
     (77, 32, 74, 95, -3, 10, 2.5), (142, 32, 124, 124, 4, 11, 3.9),
     (236, 32, 259, 93, -2, 12, 3.1),
     (15, 158, 109, 134, -3, 14, 4.8), (8, 194, 118, 179, -6, 13, 5.5),
     (30, 220, 93, 217, -3, 11, 3.8),
     (242, 176, 381, 258, 10, 14, 6.5), (218, 214, 334, 283, 7, 13, 4.5)),
)

# On the legs, zero is the hip in height and the front in angle. The side
# seam is at 126, the back at 251. Long bias pulls lead to short pinches
# under the knee, then an almost clear calf and a broken stack at the cuff.
_LEG = (
    ((89, 123, 171, 408, 8, 17, 5), (142, 146, 206, 302, -5, 14, 3.4),
     (-81, 303, 34, 245, 8, 13, 3.9), (-65, 378, 44, 339, 10, 13, 5),
     (32, 443, 132, 387, 9, 13, 4.5), (170, 353, 301, 434, 16, 14, 5.3),
     (198, 423, 289, 465, 9, 11, 4),
     (-63, 482, 67, 448, 12, 15, 6.8), (39, 501, 131, 479, 4, 12, 4.3),
     (-42, 576, 85, 525, 10, 14, 5.7), (107, 492, 155, 705, -9, 17, 3.8),
     (-88, 598, 16, 664, 8, 15, 5.6), (5, 711, 82, 660, 7, 13, 5.8),
     (125, 649, 207, 727, 9, 14, 4.2), (-87, 707, 39, 744, 9, 13, 6.4),
     (31, 777, 143, 728, -4, 12, 6.3), (174, 775, 285, 747, 8, 13, 5.4),
     (-52, 793, 49, 772, 5, 11, 5.1), (88, 797, 191, 782, 7, 11, 5.2)),
    ((73, 135, 154, 355, 9, 15, 4.2), (129, 201, 191, 402, 4, 17, 5.4),
     (-73, 274, 26, 238, -5, 12, 3), (-61, 361, 33, 307, 9, 14, 4.7),
     (-71, 405, 51, 385, 10, 11, 4.8), (143, 327, 271, 422, 12, 14, 5.1),
     (159, 392, 267, 451, 10, 12, 4.7),
     (7, 436, 130, 486, 11, 15, 7.2), (41, 487, 101, 519, 6, 12, 5.3),
     (-84, 518, 12, 535, 7, 14, 5.1), (26, 528, -47, 663, -5, 15, 4.1),
     (147, 519, 169, 704, -9, 16, 3.4), (4, 659, 97, 602, -5, 13, 5.4),
     (-78, 650, 12, 704, 8, 14, 6.2), (59, 718, 141, 664, 9, 14, 4.6),
     (-37, 748, 72, 726, 9, 12, 5.7), (168, 715, 261, 775, 5, 13, 5.3),
     (-78, 762, 20, 787, 5, 11, 5.8), (48, 790, 169, 758, 8, 12, 6.7),
     (137, 801, 236, 785, 4, 11, 4.5)),
)


def _bell(t):
    return np.exp(-t*t)


def _tucks(u, v, pattern):
    """A narrow hollow closing against one shallow, slack shoulder."""
    h = np.zeros_like(u)
    for x, y, end_x, end_y, bow, width, depth in pattern:
        a, b = end_x-x, end_y-y
        length = np.hypot(a, b)
        t = ((u-x)*a + (v-y)*b) / (length*length)
        span = (t > 0.) & (t < 1.)
        t = t[span]
        curve = 4.*t*(1.-t)
        cross = ((v[span]-y)*a - (u[span]-x)*b) / length
        q = (cross-bow*curve) / (width*(.68+.24*curve+.16*t))
        h[span] += depth*curve**2*(.52*_bell((q+1.3)/1.24)-_bell(q/.86))
    return .001*h


def _yoke(p, belt, panel, front, back):
    x, y, z = p.T
    # The tensioned front spans the centre, held at the high points of
    # the hips. Soften the rear divide but leave the shape of the seat.
    span = (1.-smooth(z, .030, .128))*smooth(y, -.142, -.033)*(1.-smooth(y, .038, .103))
    target = np.where(x > 0., front, back)*(1.-.34*(z/.160)**2)
    bridge = span*smooth(np.abs(x), .012, .076)*np.where(x > 0., .92, .68)
    drop = -.017*_bell(z/.054)*_bell((y+.073)/.066)

    # A 36 mm elastic with two soft returns. The vertical gathers begin
    # at the bottom row of stitching, leaving the top free of pleats.
    angle = np.arctan2(.76*z, x-.005)
    folds = _tucks(130.*angle, 1000.*belt, _YOKE[panel])
    folds *= smooth(z, .004, .020)
    ease = .0035 + .0048*smooth(belt, .034, .096)
    ease += .002*_bell((belt-.005)/.008) - .0014*_bell((belt-.019)/.009)
    ease += .0017*_bell((belt-.032)/.007) + 1.32*folds*smooth(belt, .033, .047)
    ease *= smooth(belt, -.009, .007)*smooth(np.hypot(.76*z, x-.005), .010, .072)
    return np.column_stack((ease*np.cos(angle) + bridge*(target-x),
                            drop, ease*np.sin(angle)))


def _leg(l, hem, panel):
    x, y, z = l.T
    d = -y
    # A falling panel clears the knee and the narrow lower shin. Use the
    # actual leg wherever it fills the cut. Ease the excess into the hem.
    calf = smooth(d, .406, .555)*(1.-smooth(d, .615, .860))
    centre = .011*(1.-smooth(d, .205, .455)) - .020*calf
    depth = .108 - .032*smooth(d, .125, .480) - .018*smooth(d, .557, .745)
    breadth = .087 - .027*smooth(d, .12, .46) + .002*_bell((d-.56)/.074)
    breadth -= .011*smooth(d, .57, .786)
    gather = smooth(d, .755, .817)
    depth -= .010*gather
    breadth -= .008*gather
    f, u = x-centre, z-(breadth+.002)
    radius = np.maximum(.020, np.hypot(f, u))
    f, u = f/radius, u/radius
    cut = 1./np.maximum(1., np.hypot(f/depth, u/breadth))
    gap = cut-radius-.003
    ease = .003 + .43*(gap+np.hypot(gap, .004))
    ease -= .5*(ease-.024+np.hypot(ease-.024, .003))

    # Open the chart at the inseam. A fine press on the front runs out
    # above the cuff. The rear calf is smooth between the tension lines.
    arc = 80.*((np.arctan2(u, f)+np.pi/2.) % (2.*np.pi)-np.pi/2.)
    folds = _tucks(arc, 1000.*d, _LEG[panel])
    folds += .0013*_bell((arc-10.-3.*np.sin(9.*d))/11.)
    # A taut front between the waistband and kneecap. Most of the slack
    # collects at the sides and just above the elastic.
    # Match the original shin at the full hand grip, including the
    # little finger directly below the knee in a compact tuck.
    tension = (.16+.34*_bell((d-.313)/.152)*_bell(arc/117.))*smooth(d, .428, .321)
    ease += (1.30-tension)*folds*smooth(hem, .016, .041) + .0027*_bell((hem-.008)/.006)
    # The extra length above the elastic gathers into short vertical
    # ridges, each with a slightly different exit from the cuff.
    bunch = np.sin(.253*arc+panel*1.4+18.*d)+.52*np.sin(.443*arc-19.*d)
    ease += .00235*bunch*_bell((hem-.039)/.032)
    ease -= .0017*_bell((hem-.017)/.004)
    # Ease the medial panels into contact in the closed-leg frame. Keep
    # the mapping smooth even where the original thigh fills the cut.
    lateral = ease*u
    lateral += .004*np.logaddexp(0., (.0008-z-lateral)/.004)
    delta = np.column_stack((ease*f, np.zeros_like(y), lateral))
    return (delta*smooth(hem, -.010, .008)[:, None]) @ around_x(-7.).T


def fit(c) -> None:
    if c.female:
        return
    # Use plane distances in metres on both sides of each material edge.
    # Exclude the arms by binding even where the hands fall below the belt.
    waist = np.array([-.105, -1., .010])
    scale = np.linalg.norm(waist)
    x, y, z = c.p.T
    body = (c.arm < .05) & (y < .22) & (c.l[:, 1] > -.910)
    high = body & (np.abs(z) > .035) & (np.abs(z) < .092) & (y > -.035) & (y < .032)
    front = np.max(x[high], initial=.102) + .005
    back = np.min(x[high], initial=-.115) - .003
    right = z > 0.
    for panel, sign in enumerate((-1, 1)):
        ids = np.flatnonzero(body & (right == (sign > 0)))
        p, l = c.p[ids], c.l[ids]
        belt = (.141 + p @ waist)/scale
        hem = l[:, 1] + .824
        p[:, 2] *= sign
        l[:, 2] *= sign
        leg = smooth(-l[:, 1], .067, .194)
        delta = np.zeros_like(p)
        upper = (leg < 1.) & (belt > -.009)
        lower = (leg > 0.) & (hem > -.010)
        delta[upper] = _yoke(p[upper], belt[upper], panel, front, back)*(1.-leg[upper, None])
        delta[lower] += _leg(l[lower], hem[lower], panel)*leg[lower, None]
        delta[:, 2] *= sign
        c.p[ids] += delta
        c.cloth[ids] = np.minimum(belt + delta @ waist/scale, hem)
