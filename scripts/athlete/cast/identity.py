"""MHR v1.2.2 body identity in standard deviations, before bone fitting."""

import numpy as np


# LOD0 fit to transverse torso sections and bone-normal arm and thigh sections.
# The two athletes share the gameplay skeleton. No scale or pose coefficients.
_MALE = (
    -1.01785, -2.25346, -1.63999,  1.32575, -0.61271,
     0.09647,  0.78050,  0.90841, -0.46247,  0.78837,
     0.14463, -0.40111,  0.00258, -0.44306,  0.03104,
    -0.68544,  0.21547, -0.36636,  0.17055, -0.39143,
)

_FEMALE = (
    -1.28673, -0.50817,  0.05106,  2.60868, -1.95214,
    -0.07120,  1.91049, -0.36283, -0.29988,  0.69965,
    -0.22569,  0.14366, -0.17830, -0.80355,  0.05673,
    -0.46465,  0.69890, -0.53816,  0.43781, -0.27513,
)


def identity(female):
    """Return a fresh 20-element body vector in the published MHR basis."""
    return np.array(_FEMALE if female else _MALE, dtype=np.float32)
