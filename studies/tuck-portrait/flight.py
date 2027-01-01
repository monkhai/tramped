"""In-flight studies in the hip frame. Positive x is forward, y is down."""

import numpy as np
from extension import accommodate_chest, finish_trousers, pants, press_fabric
from forms import ORIGIN
from reach import reach
from trunk import trunk


def at(x, y, z):
    return np.add(ORIGIN, (x, y, z))


def flight_views(pose):
    if pose == 'pike':
        target = at(188, -35, 0)
        height, aspect = 268, 2.032
        turns = {
            'hero': (28, 0.7, target, 276, 1.845),
            'front': (90, 2, target, 267, 1.04),
            'back': (-90, 0, target, 267, 1.04),
            'reverse': (-39, 2, target, 284, 1.72),
            'grip': (25, -23, at(239, 23, -32), 155, 1.84),
            'waist': (-28, 14, at(21, -12, -28), 205, 1.21),
            'floor': (43, -60, target, 459, 1.15),
        }
    else:
        target = at(0, -43 if pose == 'takeoff' else 33, 0)
        height, aspect = (1016, 0.41) if pose == 'takeoff' else (836, 0.454)
        turns = {
            'hero': (43, 2, target, height, aspect),
            'front': (90, 0, target, height, aspect),
            'back': (-90, 0, target, height, aspect),
            'reverse': (-43, 0, target, height, aspect),
            'portrait': (40, 0.4, at(0, -246, 0), 273, 1.05),
            'nape': (-149, 3.5, at(0, -256, 0), 241, 1.12),
            'fists': (120, 16, at(63, -194, 37), 121, 1.48),
            'closed': (8, 8, at(67, -196, 25), 113, 1.46),
            'bent': (40, 1, at(37, -146, 31), 204, 1.07),
            'diagonal': (135, 1, at(38, -166, -14), 238, 1.08),
            'guard': (88, 2, at(47, -166, 0), 227, 1.17),
            'raised': (0, 0, at(3, -217, -61), 218, 0.91),
            'wrap': (55, 9, at(60, -193, 30), 157, 1.22),
            'touch': (41, 0, at(7, 30, -61), 145, 0.93),
            'high': (49, 0, at(5, -445, -10), 182, 1.21),
            'arm': (26, 0, at(0, -124, -59), 295, 0.81),
            'waist': (42, 2, at(0, 0, 0), 265, 1.07),
            'reach': (65, 4, at(0, -254, 0), 391, 0.98),
        }
    turns['profile'] = (0, 0, target, height, aspect)
    turns['side'] = (180, 0, target, height, aspect)
    turns['ankle'] = (17, 0, at(395, 0, 0) if pose == 'pike' else at(0, 365, 0), 155, 1.21)
    turns['legs'] = (42, 0, at(0, 178, 0), 540, 0.62)
    turns['seat'] = (-52, 0, at(0, 20, 0), 225, 1.19)
    return turns


def flight_figure(pose, block):
    pike = pose == 'pike'
    openings = trunk(pose, block)
    legs, t, a = pants(block, pike)
    if pike:
        accommodate_chest(legs, block)
    for side, opening in openings.items():
        arm = reach(pose, side, opening, legs[side], block)
        if pose in ('straight', 'pike'):
            press_fabric(legs[side], arm, pike, block)
    finish_trousers(legs, t, a, block, pike)
