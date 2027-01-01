"""Build MHR-v3 Head, Sculpted Ears, Multi-Chromophore Skin & Lush Curly Hair (`head-hair-skin`).

Strict ownership & contract compliance (`studies/realism-v2/mhr-v3/CONTRACT.md` & Astra Art Bible):
  1. `mhr_v3_upper_delta.bin` (`Int16Array(89826 * 3)` / `12000.0` m):
       - Non-zero STRICTLY for `y > -0.10` (hard-zero `y <= -0.10`), strictly 0 on wrists/hands/fingers/legs.
       - ZERO fake garment hem steps (pure anatomy underneath `draped-garments`'s real 3D cloth).
       - 100% faceless masculine cranial planes (lateral cheek turn under zygoma, 2-4 mm temple recede,
         eased chin tip with broad 22-28 mm blend & crisp under-jaw shelf, jaw/cheek ratio ~0.82).
       - Deeply sculpted anatomical ears (rolled helix rim, feathered scapha, distinct antihelix Y-fork
         with superior/inferior crura & triangular fossa, softly feathered recessed concha, prominent tragus,
         antitragus & soft lobule).
       - Tapered SCM into sternal notch, shallow S-curve clavicles, traps, deltoid V-insertion,
         offset biceps/triceps, elbow olecranon/epicondyles & forearm tendons.
  2. `mhr_v3_hair.glb` (in exact `rig.joints.neck` local coords, `NECK_Y = 0.590`):
       - `MHRV3HairCap`  : Sculpted wavy dark-espresso root volume bed (eliminates gray scalp holes;
                           dissolves smoothly into skin over an irregular 5-10 mm margin).
       - `MHRV3HairCore` : ~960 smooth continuous 18-segment swept C/S-curve pillow-ribbon curl locks
                           in a coherent whorl/side/nape growth field (9-17 mm wide, 20-31 mm crown
                           lift tapering to 6-13 mm sides & 5-9 mm nape, tips curving/tucking smoothly
                           BACK INWARD, cleanly clearing ear helix & concha with natural shallow arch!).
       - `MHRV3HairWisps`: Irregular 5-10 mm temple/sideburn/forehead/nape feathered baby-hair curls
                           (Col 7) + soft outer silhouette curl wisps (Cols 5-6).
  3. Textures in `<OUT_DIR>/textures/`:
       - `mhr_v3_upper_normal.jpg`      (2048x2048, 100% ghost-free head, high-passed Aksel neck/chest grain + micro-pores)
       - `mhr_v3_skin_chromophore.jpg`  (2048x2048, 100% ghost-free head, physiological hue zones + zero-mean Aksel neck)
       - `mhr_v3_aothick.jpg`           (1024x1024, R=Cycles cavity AO, G=ear/thin thickness, B=smooth sebum)
       - `mhr_v3_arm_normal.jpg`        (1024x1024, high-passed Aksel arm grain + ray-miss infill + discrete 1-2 mm veins)
  4. Astra Visual Gate Previews:
       - `<PREVIEW_PNG>` (2048x1536 4-panel gym-matched exposure, FULL uncropped crown: Front 3/4, Profile, Nape, Outer Arm/Elbow)
       - `<PREVIEW_PNG.parent>/head-clay-check.png` (1536x768 3-panel neutral clay check to verify zero mesh/UV errors!)
"""

import gzip
import math
import random
import struct
import sys
from pathlib import Path

import addon_utils
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
pos_argv = [a for a in argv if not a.startswith("--")]
OUT_DIR = Path(pos_argv[0]) if len(pos_argv) >= 1 else Path("/tmp/tramped-mhr-v3/export")
MALE_BIN = Path(pos_argv[1]) if len(pos_argv) >= 2 else Path("/tmp/tramped-mhr-v3/shared/repo/male.bin")
MH_DATA = Path(pos_argv[2]) if len(pos_argv) >= 3 else Path("/tmp/tramped-mhr-v3/shared/mh_data")
HAIR_ATLAS = Path(pos_argv[3]) if len(pos_argv) >= 4 else (OUT_DIR / "textures")
PREVIEW_PNG = Path(pos_argv[4]) if len(pos_argv) >= 5 else Path("/tmp/tramped-mhr-v3/head-hair-skin/head-hair-preview.png")

TEX_DIR = OUT_DIR / "textures"
TEX_DIR.mkdir(parents=True, exist_ok=True)
PREVIEW_PNG.parent.mkdir(parents=True, exist_ok=True)

NECK_Y = 0.590
NUM_HAIR_COLS = 8


# ---------------------------------------------------------------------------
# 1. Math & ATH5 Unpacker (exact match to web/cast/unpack.js)
# ---------------------------------------------------------------------------

def unpack_ath5(path):
    raw = gzip.decompress(Path(path).read_bytes())
    magic = raw[:4]
    count, faces, female = struct.unpack_from("<3I", raw, 4)
    if magic != b"ATH5":
        raise ValueError(f"Bad ATH5 magic: {magic!r}")
    cur = 16

    def stream(dtype, n, deltas=True):
        nonlocal cur
        arr = np.frombuffer(raw, dtype=dtype, count=n, offset=cur).copy()
        cur += arr.nbytes
        if deltas:
            arr = np.cumsum(arr, dtype=dtype)
        return arr

    idx = stream(np.uint32, 3 * faces, deltas=True).reshape(faces, 3)
    pos_q = stream(np.int16, 3 * count, deltas=True).reshape(3, count).T
    pos = pos_q.astype(np.float64) / 32767.0
    cut_q = stream(np.int16, 2 * count, deltas=True).reshape(2, count).T
    part_q = stream(np.uint8, 2 * count, deltas=False).reshape(2, count).T
    cut = np.column_stack([
        cut_q[:, 0].astype(np.float64) / 250000.0,
        cut_q[:, 1].astype(np.float64) / 250000.0,
        part_q[:, 0].astype(np.float64) / 255.0,
        part_q[:, 1].astype(np.float64) / 255.0,
    ])
    print(f"Unpacked {Path(path).name}: {count} verts, {faces} tris")
    return pos, idx, cut


def smoothstep(x, lo, hi):
    t = np.clip((x - lo) / np.maximum(hi - lo, 1e-12), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def sstep_f(x, lo, hi):
    t = max(0.0, min(1.0, (x - lo) / max(hi - lo, 1e-12)))
    return t * t * (3.0 - 2.0 * t)


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def around_x(deg):
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    return np.array([[1.0, 0.0, 0.0], [0.0, c, -s], [0.0, s, c]], dtype=np.float64)


def tr_to_bl(pts):
    return np.column_stack([pts[:, 0], -pts[:, 2], pts[:, 1]])


def unspread_arm(pos):
    lat = np.where(pos[:, 2] < 0.0, -1.0, 1.0)
    ang = np.radians(36.0) * lat
    c, s = np.cos(ang), np.sin(ang)
    dy = pos[:, 1] - 0.53
    dz = pos[:, 2] - 0.188 * lat
    uy = 0.53 + c * dy - s * dz
    uz = 0.188 * lat + s * dy + c * dz
    return np.column_stack([pos[:, 0], uy, uz])


def compute_vertex_normals(pos, idx):
    v0 = pos[idx[:, 0]]
    v1 = pos[idx[:, 1]]
    v2 = pos[idx[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)
    vn = np.zeros_like(pos)
    for k in range(3):
        np.add.at(vn, idx[:, k], fn)
    return unit(vn)


# ---------------------------------------------------------------------------
# 2. Faceless Cranial Planes, Sculpted Anatomical Ears & Upper-Body Sculpt
# ---------------------------------------------------------------------------

def smooth_local_region(pos, idx, weight_mask, iters=3, lam=0.45):
    """Apply gentle weighted Laplacian smoothing strictly inside a localized mask
    (eliminates native male.bin ear bowl crease / outer-strap ridge without touching anything else)."""
    p = pos.copy()
    w = np.clip(weight_mask, 0.0, 1.0)
    active = w > 1e-4
    if not active.any():
        return p
    # Build edge neighbor sum arrays once
    e0 = np.concatenate([idx[:, 0], idx[:, 1], idx[:, 2]])
    e1 = np.concatenate([idx[:, 1], idx[:, 2], idx[:, 0]])
    deg = np.zeros(len(pos), dtype=np.float64)
    np.add.at(deg, e0, 1.0)
    np.add.at(deg, e1, 1.0)
    deg = np.maximum(deg, 1.0)
    for _ in range(iters):
        acc = np.zeros_like(p)
        np.add.at(acc, e0, p[e1])
        np.add.at(acc, e1, p[e0])
        avg = acc / deg[:, None]
        p = p + (avg - p) * (lam * w[:, None])
    return p


def sculpt_ear_pinna(pos, idx, nrm):
    """Smooth, crease-free anatomical ear cartilage sculpt (Astra narrow fix #1):
      - First relaxes male.bin's native circular scored ear bowl step via weighted local smoothing
      - Purely smooth spatial masks (NO sharp normal-sign step!) -> ZERO circular cut!
      - Preserves open outer helix rim & soft lobe
      - Adds low curving Y-shaped antihelix ridge from lower-back concha splitting near upper rim
      - Adds clean small anterior tragus & smoothly feathered shallow concha hollow
    """
    x, y, z = pos[:, 0], pos[:, 1], pos[:, 2]
    az = np.abs(z)
    sz = np.where(z >= 0.0, 1.0, -1.0)

    ang = math.radians(13.0)
    ca, sa = math.cos(ang), math.sin(ang)
    dx = x - 0.002
    dy = y - 0.731
    eu = ca * dx - sa * dy
    ev = sa * dx + ca * dy

    # 1. Relax native circular scored line strictly inside the inner ear bowl (preserve outer helix rim & lobe!)
    bowl_smooth_mask = (
        smoothstep(az, 0.0725, 0.0790)
        * np.exp(-((eu - 0.0020) / 0.0115) ** 2)
        * np.exp(-((ev + 0.0010) / 0.0155) ** 2)
    )
    p_relaxed = smooth_local_region(pos, idx, bowl_smooth_mask, iters=6, lam=0.52)

    # Purely spatial ear lateral mask (no steep nz_out cliff -> mathematically prevents circular scored step!)
    ear_ell = np.hypot(eu / 0.0250, ev / 0.0360)
    ear_mask = smoothstep(az, 0.0715, 0.0785) * (1.0 - smoothstep(ear_ell, 0.84, 1.24))
    # Gentle front/side weighting so back of pinna stays untouched and smooth
    lat_soft = smoothstep(nrm[:, 2] * sz, -0.35, 0.65)

    hu = (eu + 0.0015) / 0.0175
    hv = (ev - 0.0025) / 0.0272
    hr = np.hypot(hu, hv)
    h_ang = np.arctan2(hv, hu)

    # 2. Preserve open rolled outer helix rim (broad soft roll, ZERO steep inner cliff!)
    helix_arc = 1.0 - smoothstep(h_ang, -1.85, -1.25) * (1.0 - smoothstep(h_ang, -0.05, 0.45))
    helix_rim = np.exp(-((hr - 0.98) / 0.24) ** 2) * helix_arc * lat_soft

    # 3. Low curving Y-shaped antihelix ridge from lower-back concha, splitting near upper rim!
    #    Main stem curves along posterior-interior (eu ~ -0.008..-0.003, ev ~ -0.013..+0.009)
    t_ah = np.clip((ev + 0.013) / 0.023, 0.0, 1.0)
    ah_u = -0.0025 - 0.0068 * np.sin(math.pi * (0.15 + 0.85 * t_ah))
    antihelix_stem = (
        np.exp(-((eu - ah_u) / 0.0046) ** 2)
        * smoothstep(ev, -0.016, -0.010)
        * (1.0 - smoothstep(ev, 0.006, 0.013))
        * lat_soft
    )
    #    Superior crus: curving up-back toward upper helix rim
    t_sc = np.clip((ev - 0.007) / 0.016, 0.0, 1.0)
    sc_u = -0.0072 + 0.0032 * t_sc
    sup_crus = (
        np.exp(-((eu - sc_u) / 0.0044) ** 2)
        * smoothstep(ev, 0.005, 0.010)
        * (1.0 - smoothstep(ev, 0.019, 0.025))
        * lat_soft
    )
    #    Inferior crus: curving gently forward-upward beneath triangular fossa
    t_ic = np.clip((eu + 0.0075) / 0.0145, 0.0, 1.0)
    ic_v = 0.0078 + 0.0048 * (t_ic ** 0.85)
    inf_crus = (
        np.exp(-((ev - ic_v) / 0.0038) ** 2)
        * smoothstep(eu, -0.0095, -0.0045)
        * (1.0 - smoothstep(eu, 0.0040, 0.0095))
        * lat_soft
    )
    #    Shallow feathered triangular fossa between the Y crura
    tri_fossa = (
        np.exp(-((eu - 0.0005) / 0.0058) ** 2)
        * np.exp(-((ev - 0.0168) / 0.0052) ** 2)
        * lat_soft
    )

    # 4. Smoothly feathered shallow concha hollow (broad sigma, zero circular groove!)
    concha_soft = (
        np.exp(-((eu - 0.0035) / 0.0098) ** 2)
        * np.exp(-((ev + 0.0022) / 0.0115) ** 2)
        * lat_soft
    )

    # 5. Small crisp anterior tragus & soft lobule
    tragus = (
        np.exp(-((eu - 0.0155) / 0.0046) ** 2)
        * np.exp(-((ev + 0.0025) / 0.0058) ** 2)
        * smoothstep(az, 0.0705, 0.0770)
    )
    antitragus = (
        np.exp(-((eu - 0.0005) / 0.0048) ** 2)
        * np.exp(-((ev + 0.0132) / 0.0044) ** 2)
        * lat_soft
    )
    lobule = (
        np.exp(-((eu - 0.0042) / 0.0095) ** 2)
        * np.exp(-((ev + 0.0238) / 0.0074) ** 2)
        * lat_soft
    )

    dz_ear = ear_mask * (
        +0.0018 * helix_rim
        + 0.0022 * antihelix_stem
        + 0.0017 * sup_crus
        + 0.0019 * inf_crus
        - 0.0011 * tri_fossa
        - 0.0016 * concha_soft
        + 0.0026 * tragus
        + 0.0014 * antitragus
        + 0.0009 * lobule
    )

    disp = p_relaxed - pos
    disp[:, 2] += sz * dz_ear
    disp[:, 0] -= ear_mask * (0.0008 * tragus)
    return disp


def sculpt_upper_mhr_v3(pos, idx, cut):
    """Sculpt MHR-v3 upper body per Astra Art Bible & diagnostic review:
      - Jaw/cheek width ratio strictly in 0.79-0.85 (~0.82)
      - Chin tip eased back ~2-3 mm with broad 22-28 mm blend (NO squashed chin hook!)
        while preserving crisp horizontal under-jaw / submental shelf!
      - Clean lateral cheek turn under zygoma + 2-4 mm temple setback
      - Detailed feathered ear cartilage (helix, antihelix Y-fork, concha, tragus, lobule)
      - Tapered SCM into sternal notch, shallow S clavicles, traps, deltoid V-insertion,
        offset biceps/triceps, elbow olecranon/epicondyles & forearm tendons.
    """
    nrm = compute_vertex_normals(pos, idx)
    p = pos.copy()
    x, y, z = pos[:, 0], pos[:, 1], pos[:, 2]
    az = np.abs(z)
    sz = np.where(z >= 0.0, 1.0, -1.0)
    arm_w = cut[:, 2]
    leg_w = cut[:, 3]

    not_ear = 1.0 - (
        smoothstep(az, 0.068, 0.075)
        * smoothstep(y, 0.692, 0.706)
        * (1.0 - smoothstep(y, 0.758, 0.774))
        * smoothstep(x, -0.028, -0.015)
        * (1.0 - smoothstep(x, 0.022, 0.036))
    )

    # =========================================================================
    # A. FACELESS CRANIAL PLANES (ZERO eye sockets, nose, lips, or brow ridges!)
    # =========================================================================
    head_disp = np.zeros_like(pos)

    # 1. Gently flatten y=0.69..0.72 egg bulge across broad anterior shield
    egg_bulge = (
        np.exp(-((y - 0.705) / 0.028) ** 2)
        * smoothstep(x, 0.085, 0.116)
        * (1.0 - smoothstep(az, 0.038, 0.060))
    )
    head_disp[:, 0] -= 0.0022 * egg_bulge

    # 2. Temporal fossa recede (2.5-3.5 mm lateral setback above zygoma)
    temple_recede = (
        smoothstep(y, 0.754, 0.774)
        * (1.0 - smoothstep(y, 0.804, 0.830))
        * smoothstep(x, 0.032, 0.060)
        * (1.0 - smoothstep(x, 0.092, 0.112))
        * smoothstep(az, 0.048, 0.066)
        * not_ear
    )
    head_disp[:, 2] -= sz * (0.0033 * temple_recede)

    # 3. Zygomatic lateral plane crest (+2.3 mm cheek width -> ~77 mm half-width) + broad 22-32 mm sub-zygomatic cheek turn
    zyg_crest = (
        np.exp(-((y - 0.743) / 0.015) ** 2)
        * smoothstep(x, 0.034, 0.064)
        * (1.0 - smoothstep(x, 0.096, 0.114))
        * smoothstep(az, 0.048, 0.065)
        * not_ear
    )
    head_disp[:, 2] += sz * (0.0023 * zyg_crest)
    head_disp[:, 0] += 0.0008 * zyg_crest

    sub_zyg = (
        np.exp(-((y - 0.704) / 0.024) ** 2)
        * smoothstep(x, 0.042, 0.070)
        * (1.0 - smoothstep(x, 0.096, 0.114))
        * smoothstep(az, 0.040, 0.058)
        * not_ear
    )
    head_disp[:, 2] -= sz * (0.0034 * sub_zyg)
    head_disp[:, 0] -= 0.0010 * sub_zyg

    # 4. Defined masculine Jaw Angle (Gonion) & Mandibular Body Line
    #    Keep jaw half-width ~63.0 mm vs cheek half-width ~77.0 mm -> ratio = 0.818 (exact 0.79-0.85 target!)
    t_jaw = np.clip((x - 0.022) / (0.106 - 0.022), 0.0, 1.0)
    jaw_y = 0.674 - 0.026 * (t_jaw ** 1.12)
    jaw_z_target = 0.061 - 0.037 * (t_jaw ** 1.18)

    gonion = (
        np.exp(-((x - 0.028) / 0.018) ** 2)
        * np.exp(-((y - 0.674) / 0.014) ** 2)
        * smoothstep(az, 0.046, 0.059)
        * not_ear
    )
    head_disp[:, 2] += sz * (0.0005 * gonion)  # crisp plane edge without widening past 0.84 ratio!
    head_disp[:, 1] -= 0.0018 * gonion

    jaw_band = (
        smoothstep(x, 0.020, 0.038)
        * (1.0 - smoothstep(x, 0.096, 0.114))
        * np.exp(-((y - jaw_y) / 0.0125) ** 2)
        * smoothstep(az, jaw_z_target - 0.018, jaw_z_target - 0.003)
    )
    head_disp[:, 2] += sz * (0.0007 * jaw_band)
    head_disp[:, 1] -= 0.0012 * jaw_band

    # 5. Softly Squared Athletic Chin Shelf (~44-50 mm wide), EASED BACK ~2.5 mm at tip over broad 22-26 mm blend!
    #    (Astra fix: kills "squashed hook" profile while preserving squared lower third & under-jaw shelf!)
    chin_width_square = (
        np.exp(-((y - 0.654) / 0.018) ** 2)
        * np.exp(-((az - 0.0215) / 0.0140) ** 2)
        * smoothstep(x, 0.082, 0.110)
    )
    head_disp[:, 2] += sz * (0.0018 * chin_width_square)

    # Ease chin tip softly back (-2.6 mm) blended smoothly over 24 mm vertically so profile curve is natural & noble
    chin_tip_ease = (
        np.exp(-((y - 0.648) / 0.024) ** 2)
        * (1.0 - smoothstep(az, 0.028, 0.052))
        * smoothstep(x, 0.084, 0.114)
    )
    head_disp[:, 0] -= 0.0026 * chin_tip_ease

    # 6. Broad, Clean Under-Chin / Submental Shelf (broad 20-25 mm vertical blend, NO pinched crease!)
    submental_y = np.exp(-((y - (jaw_y - 0.019)) / 0.0165) ** 2)
    submental_mask = (
        submental_y
        * smoothstep(x, 0.036, 0.068)
        * (1.0 - smoothstep(x, 0.098, 0.116))
        * (1.0 - smoothstep(az, jaw_z_target - 0.004, jaw_z_target + 0.014))
    )
    head_disp[:, 1] += 0.0042 * submental_mask
    head_disp[:, 0] -= 0.0038 * submental_mask

    throat_tuck = (
        np.exp(-((y - 0.618) / 0.022) ** 2)
        * smoothstep(x, 0.046, 0.072)
        * (1.0 - smoothstep(az, 0.036, 0.058))
    )
    head_disp[:, 0] -= 0.0024 * throat_tuck

    p += head_disp

    # =========================================================================
    # B. SCULPTED ANATOMICAL EARS (ZERO circular cut!)
    # =========================================================================
    p += sculpt_ear_pinna(pos, idx, nrm)

    # Smooth out male.bin's native raised outer-strap shoulder bump so clavicle flows cleanly to deltoid!
    strap_bump_mask = (
        smoothstep(y, 0.505, 0.530) * (1.0 - smoothstep(y, 0.585, 0.610))
        * smoothstep(az, 0.090, 0.120) * (1.0 - smoothstep(az, 0.175, 0.205))
        * np.exp(-((cut[:, 0]) / 0.012) ** 2)
    )
    p = smooth_local_region(p, idx, strap_bump_mask, iters=5, lam=0.48)

    # =========================================================================
    # C. REINFORCED TAPERED SCM INTO STERNAL NOTCH, SHALLOW S CLAVICLES & TRAPS
    #    (Astra fix #3: unmistakable 2-4 mm net SCM relief, soft S-clavicles, shallow notch!)
    # =========================================================================
    neck_env = smoothstep(y, 0.455, 0.490) * (1.0 - smoothstep(y, 0.655, 0.692)) * (1.0 - smoothstep(arm_w, 0.12, 0.40))
    t_scm = np.clip((y - 0.512) / (0.674 - 0.512), 0.0, 1.0)
    scm_z = 0.0130 + 0.0430 * (t_scm ** 0.90)
    scm_x = 0.075 - 0.078 * t_scm
    scm_w_z = 0.0085 + 0.0075 * t_scm  # tapered cleanly toward sternoclavicular tendon!
    d_scm = np.hypot((az - scm_z) / scm_w_z, (x - scm_x) / 0.022)
    scm_ridge = np.exp(-(d_scm ** 2)) * (np.sin(math.pi * t_scm) ** 0.58) * smoothstep(x, -0.018, 0.024)
    scm_back = np.exp(-np.hypot((az - (scm_z + 0.017)) / 0.014, (x - (scm_x - 0.018)) / 0.022) ** 2) * np.sin(math.pi * t_scm)
    notch = np.exp(-((y - 0.515) / 0.018) ** 2) * np.exp(-(az / 0.020) ** 2) * smoothstep(x, 0.035, 0.068)

    t_cl = np.clip((az - 0.016) / 0.138, 0.0, 1.0)
    cl_y = 0.518 + 0.038 * (t_cl ** 1.10) + 0.003 * np.sin(math.pi * t_cl)
    cl_x = 0.076 - 0.056 * (t_cl ** 1.15) + 0.008 * np.sin(2.0 * math.pi * t_cl)
    cl_band = smoothstep(az, 0.012, 0.026) * (1.0 - smoothstep(az, 0.136, 0.162)) * smoothstep(x, -0.012, 0.026)
    cl_ridge = np.exp(-((y - cl_y) / 0.0115) ** 2) * np.exp(-((x - cl_x) / 0.034) ** 2) * cl_band
    cl_above = np.exp(-((y - (cl_y + 0.020)) / 0.0145) ** 2) * cl_band
    cl_below = np.exp(-((y - (cl_y - 0.020)) / 0.0160) ** 2) * cl_band

    trap = (
        np.exp(-((y - 0.576) / 0.040) ** 2)
        * smoothstep(az, 0.042, 0.086)
        * (1.0 - smoothstep(az, 0.140, 0.175))
        * smoothstep(0.022 - x, 0.0, 0.046)
    )

    neck_disp = neck_env * (
        0.0058 * scm_ridge
        - 0.0026 * scm_back
        - 0.0050 * notch
        + 0.0066 * cl_ridge
        - 0.0036 * cl_above
        - 0.0028 * cl_below
    ) + 0.0038 * trap
    p += nrm * neck_disp[:, None]

    # =========================================================================
    # D. ATHLETIC DELTOIDS, ARMS, ELBOW LANDMARKS & FOREARM TENDONS
    # =========================================================================
    v_arm = unspread_arm(pos)
    for s in (1.0, -1.0):
        side_m = (pos[:, 2] * s > 0.05) & (arm_w > 0.04)
        if not side_m.any():
            continue
        ax_y = 0.530 - v_arm[side_m, 1]
        qx = v_arm[side_m, 0]
        qz = v_arm[side_m, 2] * s - 0.188
        rad_len = np.maximum(np.hypot(qx, qz), 1e-4)
        rx_n = qx / rad_len
        rz_n = qz / rad_len

        not_hand = 1.0 - smoothstep(ax_y, 0.430, 0.465)
        aw_m = smoothstep(arm_w[side_m], 0.05, 0.46) * not_hand

        delt_lat = np.exp(-((ax_y - 0.046) / 0.050) ** 2) * smoothstep(rz_n, -0.25, 0.35)
        delt_ant = np.exp(-((ax_y - 0.052) / 0.042) ** 2) * np.exp(-((rx_n - 0.68) / 0.34) ** 2) * smoothstep(rz_n, -0.15, 0.40)
        delt_post = np.exp(-((ax_y - 0.048) / 0.042) ** 2) * np.exp(-((rx_n + 0.68) / 0.34) ** 2) * smoothstep(rz_n, -0.15, 0.40)
        delt_ins = np.exp(-((ax_y - 0.132) / 0.0155) ** 2) * smoothstep(rz_n, 0.18, 0.72) * np.exp(-(rx_n / 0.54) ** 2)
        delto_pec = np.exp(-((ax_y - 0.042) / 0.044) ** 2) * np.exp(-((rx_n - 0.74) / 0.22) ** 2) * smoothstep(0.12 - rz_n, -0.18, 0.28)
        delt_seam = np.exp(-((ax_y - 0.054) / 0.036) ** 2) * np.exp(-((rx_n - 0.38) / 0.18) ** 2) * smoothstep(rz_n, 0.35, 0.85)

        bic_env = np.exp(-((ax_y - 0.186) / 0.048) ** 2) * (np.maximum(0.0, rx_n) ** 1.30)
        brach_sulcus = (
            np.exp(-((ax_y - 0.188) / 0.046) ** 2)
            * np.exp(-((rz_n - 0.68) / 0.20) ** 2)
            * np.exp(-((rx_n - 0.22) / 0.26) ** 2)
        )
        tri_lat = np.exp(-((ax_y - 0.154) / 0.044) ** 2) * np.exp(-((rx_n + 0.55) / 0.34) ** 2) * smoothstep(rz_n, 0.10, 0.70)
        tri_long = np.exp(-((ax_y - 0.172) / 0.048) ** 2) * np.exp(-((rx_n + 0.82) / 0.30) ** 2) * smoothstep(0.35 - rz_n, -0.10, 0.50)
        tri_tendon_flat = np.exp(-((ax_y - 0.238) / 0.026) ** 2) * (np.maximum(0.0, -rx_n) ** 1.5)

        olecranon = np.exp(-((ax_y - 0.298) / 0.015) ** 2) * (np.maximum(0.0, -rx_n) ** 2.2) * np.exp(-(rz_n / 0.48) ** 2)
        lat_epi = np.exp(-((ax_y - 0.286) / 0.014) ** 2) * np.exp(-((rz_n - 0.88) / 0.28) ** 2) * np.exp(-(rx_n / 0.52) ** 2)
        antecubital = np.exp(-((ax_y - 0.292) / 0.018) ** 2) * (np.maximum(0.0, rx_n) ** 2.0) * np.exp(-(rz_n / 0.46) ** 2)

        brachio = np.exp(-((ax_y - 0.352) / 0.044) ** 2) * smoothstep(0.58 * rx_n + 0.81 * rz_n, -0.10, 0.68)
        extensor = np.exp(-((ax_y - 0.368) / 0.044) ** 2) * smoothstep(-0.35 * rx_n + 0.94 * rz_n, 0.05, 0.72)
        tendon_ridge = (
            smoothstep(ax_y, 0.385, 0.415) * (1.0 - smoothstep(ax_y, 0.435, 0.462))
            * np.exp(-((rz_n + 0.08) / 0.16) ** 2) * smoothstep(rx_n, 0.55, 0.92)
        )
        tendon_groove = (
            smoothstep(ax_y, 0.385, 0.415) * (1.0 - smoothstep(ax_y, 0.435, 0.462))
            * np.exp(-((rz_n - 0.22) / 0.14) ** 2) * smoothstep(rx_n, 0.50, 0.90)
        )

        disp_a = aw_m * (
            0.0074 * delt_lat + 0.0032 * delt_ant + 0.0028 * delt_post
            - 0.0052 * delt_ins - 0.0036 * delto_pec - 0.0018 * delt_seam
            + 0.0070 * bic_env - 0.0034 * brach_sulcus
            + 0.0062 * tri_lat + 0.0054 * tri_long - 0.0026 * tri_tendon_flat
            + 0.0050 * olecranon + 0.0034 * lat_epi - 0.0038 * antecubital
            + 0.0068 * brachio + 0.0042 * extensor + 0.0034 * tendon_ridge - 0.0028 * tendon_groove
        )
        p[side_m] += nrm[side_m] * disp_a[:, None]

    # =========================================================================
    # E. MODEST PECTORAL CONTOUR (PURE ANATOMY, ZERO FAKE HEM STEPS)
    # =========================================================================
    torso_m = smoothstep(y, 0.16, 0.24) * (1.0 - smoothstep(y, 0.50, 0.54)) * (1.0 - smoothstep(arm_w, 0.12, 0.34))
    pec = np.exp(-((y - 0.422) / 0.048) ** 2) * np.exp(-((az - 0.086) / 0.055) ** 2) * smoothstep(x, 0.035, 0.090)
    sternum = np.exp(-((y - 0.425) / 0.054) ** 2) * np.exp(-(az / 0.022) ** 2) * smoothstep(x, 0.050, 0.095)
    p += nrm * (torso_m * (0.0042 * pec - 0.0018 * sternum))[:, None]

    # =========================================================================
    # F. STRICT CONTRACT BOUNDARY ENFORCEMENT
    # =========================================================================
    delta = p - pos
    y_gate = smoothstep(y, -0.095, -0.035) * (1.0 - smoothstep(leg_w, 0.02, 0.12))
    delta *= y_gate[:, None]
    delta[y <= -0.10] = 0.0
    p = pos + delta

    cheek_m = (y > 0.735) & (y < 0.752) & (x > 0.035) & (az < 0.082)
    jaw_m = (y > 0.666) & (y < 0.682) & (x > 0.015) & (x < 0.055)
    cheek_w = float(np.abs(p[cheek_m, 2]).max()) if cheek_m.any() else 0.077
    jaw_w = float(np.abs(p[jaw_m, 2]).max()) if jaw_m.any() else 0.063
    max_mm = float(np.linalg.norm(delta, axis=1).max() * 1000.0)
    print(
        f"Sculpted MHR-v3 upper body: max_delta={max_mm:.2f}mm, "
        f"cheek_half_w={cheek_w*1000:.1f}mm, jaw_half_w={jaw_w*1000:.1f}mm, "
        f"jaw/cheek={jaw_w/max(cheek_w,1e-5):.3f} (target 0.79-0.85)"
    )
    return p, delta


# ---------------------------------------------------------------------------
# 3. Image Helpers, UV Charts & Ghost-Free Cycles CPU Texture Baking
# ---------------------------------------------------------------------------

def load_img_np(path):
    im = bpy.data.images.load(str(path))
    w, h = im.size[0], im.size[1]
    px = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)
    bpy.data.images.remove(im)
    return px


def save_img_np(px, filepath, fmt="JPEG", quality=94, is_srgb=True):
    h, w, c = px.shape
    rgba = np.concatenate([px, np.ones((h, w, 1), dtype=np.float32)], axis=2) if c == 3 else px
    im = bpy.data.images.new("tmp_save", w, h, alpha=(c == 4 and fmt == "PNG"))
    im.colorspace_settings.name = "sRGB" if is_srgb else "Non-Color"
    im.pixels.foreach_set(np.clip(rgba, 0.0, 1.0).astype(np.float32).ravel())
    scene = bpy.context.scene
    prev_vt = scene.view_settings.view_transform
    prev_q = scene.render.image_settings.quality
    prev_fmt = scene.render.image_settings.file_format
    prev_cm = scene.render.image_settings.color_mode
    scene.view_settings.view_transform = "Standard" if is_srgb else "Raw"
    scene.render.image_settings.file_format = fmt
    scene.render.image_settings.quality = quality
    scene.render.image_settings.color_mode = "RGBA" if (c == 4 and fmt == "PNG") else "RGB"
    im.filepath_raw = str(filepath)
    im.file_format = fmt
    im.save()
    scene.view_settings.view_transform = prev_vt
    scene.render.image_settings.quality = prev_q
    scene.render.image_settings.file_format = prev_fmt
    scene.render.image_settings.color_mode = prev_cm
    bpy.data.images.remove(im)


def box_blur_rgb(arr, r=15):
    h, w, c = arr.shape
    p0 = np.pad(arr, ((r, r), (0, 0), (0, 0)), mode="edge")
    cs0 = np.cumsum(np.concatenate([np.zeros((1, w, c), dtype=np.float32), p0], axis=0), axis=0)
    tmp = (cs0[2 * r + 1 :] - cs0[:h]) / (2 * r + 1)
    p1 = np.pad(tmp, ((0, 0), (r, r), (0, 0)), mode="edge")
    cs1 = np.cumsum(np.concatenate([np.zeros((h, 1, c), dtype=np.float32), p1], axis=1), axis=1)
    return (cs1[:, 2 * r + 1 :] - cs1[:, :w]) / (2 * r + 1)


def setup_cycles_cpu():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.use_denoising = False
    return scene


def upper_chart_uv(pos_tr):
    u = (np.arctan2(pos_tr[:, 2], pos_tr[:, 0]) / (2.0 * math.pi) + 0.5) % 1.0
    v = np.clip((pos_tr[:, 1] - 0.30) / 0.60, 0.004, 0.996)
    return u, v


def arm_chart_uv(pos_tr):
    va = unspread_arm(pos_tr)
    h = va[:, 1]
    cap = smoothstep(h, 0.32, 0.50)
    elbow = 1.0 - smoothstep(np.abs(h - 0.230), 0.0, 0.115)
    ax_x = 0.009 * elbow - 0.011 * cap
    ax_z = 0.180 + 0.010 * cap
    side = np.where(pos_tr[:, 2] < 0.0, -1.0, 1.0)
    rad_x = va[:, 0] - ax_x
    rad_z = side * va[:, 2] - ax_z
    along = (0.530 - h + 0.049 * smoothstep(h, 0.24, 0.56)) / 0.580
    ang = np.arctan2(rad_z, np.where(np.abs(rad_x) < 1e-7, 1e-7, rad_x))
    u = (ang / (2.0 * math.pi)) % 1.0
    v = np.clip(along, 0.004, 0.996)
    return u, v


def create_mhr_mesh_object(name, pos_tr, idx, uv_fn):
    pts_bl = tr_to_bl(pos_tr)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(p) for p in pts_bl], [], [tuple(int(i) for i in f) for f in idx])
    mesh.update()
    mesh.uv_layers.new(name="UVMap")
    uv_layer = mesh.uv_layers.active.data
    u_all, v_all = uv_fn(pos_tr)
    for poly in mesh.polygons:
        poly.use_smooth = True
        lis = list(poly.loop_indices)
        vis = [mesh.loops[li].vertex_index for li in lis]
        us = [float(u_all[vi]) for vi in vis]
        vs = [float(v_all[vi]) for vi in vis]
        if max(us) - min(us) > 0.5:
            us = [u + 1.0 if u < 0.5 else u for u in us]
        for li, u, v in zip(lis, us, vs):
            uv_layer[li].uv = (u, v)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def create_aligned_mpfb_guide(mhr_full_obj):
    addon_utils.enable("bl_ext.user_default.mpfb", default_set=True, persistent=False)
    from bl_ext.user_default.mpfb.entities.objectproperties import HumanObjectProperties
    from bl_ext.user_default.mpfb.services.humanservice import HumanService
    from bl_ext.user_default.mpfb.services.targetservice import TargetService

    human = HumanService.create_human(
        mask_helpers=False, detailed_helpers=False, extra_vertex_groups=True,
        feet_on_ground=False, scale=0.1,
    )
    for k, v in {
        "gender": 1.0, "age": 0.34, "muscle": 0.95, "weight": 0.44,
        "proportions": 0.85, "height": 0.56, "caucasian": 0.88, "african": 0.06, "asian": 0.06,
    }.items():
        HumanObjectProperties.set_value(k, v, entity_reference=human)
    TargetService.reapply_macro_details(human, remove_zero_weight_targets=False)
    TargetService.bake_targets(human)
    rig = HumanService.add_builtin_rig(human, "default", import_weights=True)
    bpy.context.view_layer.update()

    bm = bmesh.new()
    bm.from_mesh(human.data)
    dvert = bm.verts.layers.deform.active
    bi = human.vertex_groups["body"].index if "body" in human.vertex_groups else -1
    helpers = {human.vertex_groups[g].index for g in ("HelperGeometry", "JointCubes") if g in human.vertex_groups}
    to_del = [
        v for v in bm.verts
        if any(h in v[dvert] and v[dvert][h] > 0.1 for h in helpers)
        or not (bi >= 0 and bi in v[dvert] and v[dvert][bi] > 0.1)
    ]
    bmesh.ops.delete(bm, geom=to_del, context="VERTS")
    bm.to_mesh(human.data)
    bm.free()
    human.data.update()

    vcount = len(human.data.vertices)
    W = np.zeros((vcount, 17), dtype=np.float64)
    for v in human.data.vertices:
        for g in v.groups:
            n = human.vertex_groups[g.group].name.lower()
            is_r, is_l = n.endswith(".r"), n.endswith(".l")
            sb = 5 if is_r else (11 if is_l else -1)
            b = None
            if n in ("root", "pelvis.l", "pelvis.r", "spine05"):
                b = 0
            elif n == "spine04":
                b = 1
            elif n == "spine03":
                b = 2
            elif n in ("spine02", "spine01", "breast.l", "breast.r", "clavicle.l", "clavicle.r"):
                b = 3
            elif n.startswith(("neck", "head", "jaw", "tongue", "eye", "orbicularis", "levator",
                               "risorius", "oculi", "oris", "temporalis", "special", "lip",
                               "brow", "cheek", "nose", "chin", "ear", "forehead", "occlusion")):
                b = 4
            elif sb >= 0:
                if n.startswith(("shoulder", "upperarm")):
                    b = sb
                elif n.startswith("lowerarm"):
                    b = sb + 1
                elif n.startswith(("wrist", "metacarpal", "finger")):
                    b = sb + 2
                elif n.startswith("upperleg"):
                    b = sb + 3
                elif n.startswith("lowerleg"):
                    b = sb + 4
                elif n.startswith(("foot", "toe")):
                    b = sb + 5
            if b is not None and g.weight > 0.0:
                W[v.index, b] += g.weight
    s_w = W.sum(axis=1, keepdims=True)
    W[s_w[:, 0] < 1e-6, 0] = 1.0
    W /= np.maximum(W.sum(axis=1, keepdims=True), 1e-8)

    mw, rw = human.matrix_world, rig.matrix_world
    def bhead(bn):
        q = rw @ rig.data.bones[bn].head_local
        return np.array([q.x, q.y, q.z], dtype=np.float64)
    def btail(bn):
        q = rw @ rig.data.bones[bn].tail_local
        return np.array([q.x, q.y, q.z], dtype=np.float64)

    pel_bl = 0.5 * (bhead("upperleg01.R") + bhead("upperleg01.L"))
    pel_bl[0] = 0.0
    def to_tr(pts):
        d = pts - pel_bl
        return np.column_stack([-d[:, 1], d[:, 2], -d[:, 0]])
    def jpt(p):
        return to_tr(p[None, :])[0]

    v_bl = np.array([(mw @ v.co)[:] for v in human.data.vertices], dtype=np.float64)
    v = to_tr(v_bl)
    sh_r, sh_l, neck_s = jpt(bhead("upperarm01.R")), jpt(bhead("upperarm01.L")), jpt(bhead("neck01"))
    sh_y = 0.5 * (sh_r[1] + sh_l[1])
    sh_z = 0.5 * (abs(sh_r[2]) + abs(sh_l[2]))
    y_sc = 0.530 / max(sh_y, 0.35)
    z_sc = 0.188 / max(sh_z, 0.12)
    torso = v.copy()
    hm = smoothstep(v[:, 1], neck_s[1] - 0.02, neck_s[1] + 0.04)
    torso[:, 1] = np.where(v[:, 1] <= neck_s[1], v[:, 1] * y_sc, neck_s[1] * y_sc + (v[:, 1] - neck_s[1]) * (0.5 * (y_sc + 1.0)))
    torso[:, 2] = v[:, 2] * (1.0 + (z_sc - 1.0) * smoothstep(v[:, 1], 0.25, sh_y) * (1.0 - hm))

    def bone_frame(axis, fwd):
        up = -unit(np.asarray(axis, dtype=np.float64))
        lat = unit(np.cross(fwd, up))
        return np.column_stack([np.cross(up, lat), up, lat])

    def map_seg(a, b, c, d, fs, fd, pts):
        u, vv = b - a, d - c
        q = (pts - a) @ bone_frame(u, fs)
        lu, lv = np.linalg.norm(u), np.linalg.norm(vv)
        t = np.clip(-q[:, 1] / max(lu, 1e-6), 0.0, 1.0)
        q[:, 1] -= t * (lv - lu)
        return q @ bone_frame(vv, fd).T + c

    res = W[:, :5].sum(axis=1, keepdims=True) * torso
    fwd_x = np.array([1.0, 0.0, 0.0])
    for side, suf, af, lf in [(1, "R", 5, 8), (-1, "L", 11, 14)]:
        sh, el, wr = jpt(bhead(f"upperarm01.{suf}")), jpt(bhead(f"lowerarm01.{suf}")), jpt(bhead(f"wrist.{suf}"))
        mt = jpt(btail(f"finger3-3.{suf}"))
        ac = jpt(bhead(f"finger2-1.{suf}")) - jpt(bhead(f"finger5-1.{suf}"))
        if ac[0] < 0:
            ac = -ac
        sw = around_x(-side * 36.0)
        sh_d = np.array([0.0, 0.530, 0.188 * side])
        el_d = sh_d - 0.300 * sw[:, 1]
        wr_d = sh_d - 0.555 * sw[:, 1]
        pa = W[:, af : af + 3]
        am = pa.sum(axis=1) > 1e-6
        va = v[am]
        up_p = map_seg(sh, el, sh_d, el_d, fwd_x, sw[:, 0], va)
        lo_p = map_seg(el, wr, el_d, wr_d, fwd_x, sw[:, 0], va)
        qh = (va - wr) @ bone_frame(mt - wr, ac)
        ha_p = qh @ sw.T + wr_d
        for k, sp in enumerate((up_p, lo_p, ha_p)):
            res[am] += sp * pa[am, k : k + 1]

        hp, kn, an = jpt(bhead(f"upperleg01.{suf}")), jpt(bhead(f"lowerleg01.{suf}")), jpt(bhead(f"foot.{suf}"))
        spr = around_x(-side * 7.0)
        hp_d = np.array([0.0, 0.0, 0.078 * side])
        kn_d = hp_d + spr @ np.array([0.0, -0.445, -0.021 * side])
        an_d = kn_d + spr @ np.array([0.0, -0.430, -0.016 * side])
        pl = W[:, lf : lf + 3]
        lm = pl.sum(axis=1) > 1e-6
        vl = v[lm]
        for k, sp in enumerate((map_seg(hp, kn, hp_d, kn_d, fwd_x, fwd_x, vl),
                                map_seg(kn, an, kn_d, an_d, fwd_x, fwd_x, vl),
                                ((vl - an) @ spr.T) + an_d)):
            res[lm] += sp * pl[lm, k : k + 1]

    human.parent = None
    for m in list(human.modifiers):
        human.modifiers.remove(m)
    bpy.data.objects.remove(rig, do_unlink=True)
    human.matrix_world = Matrix.Identity(4)
    v_dst = tr_to_bl(res)

    mhr_pts = np.array([v.co[:] for v in mhr_full_obj.data.vertices], dtype=np.float64)
    mhr_head = mhr_pts[mhr_pts[:, 2] > 0.665]
    mhr_hc_x, mhr_y_top = float(np.median(mhr_head[:, 0])), float(mhr_head[:, 2].max())
    mpfb_head = v_dst[v_dst[:, 2] > 0.665]
    mpfb_hc_x, mpfb_y_top = float(np.median(mpfb_head[:, 0])), float(mpfb_head[:, 2].max())
    head_blend = smoothstep(v_dst[:, 2], 0.50, 0.66)
    v_dst[:, 0] += head_blend * (mhr_hc_x - mpfb_hc_x)
    v_dst[:, 2] += head_blend * (mhr_y_top - mpfb_y_top)
    for i, p in enumerate(v_dst):
        human.data.vertices[i].co = Vector((float(p[0]), float(p[1]), float(p[2])))
    human.data.update()
    for poly in human.data.polygons:
        poly.use_smooth = True

    sw_mod = human.modifiers.new("FitMHR", "SHRINKWRAP")
    sw_mod.target = mhr_full_obj
    sw_mod.wrap_method = "NEAREST_SURFACEPOINT"
    sw_mod.offset = 0.001
    bpy.context.view_layer.objects.active = human
    bpy.ops.object.modifier_apply(modifier="FitMHR")
    return human


def bake_position_map_tr(target_obj, res_w, res_h):
    scene = bpy.context.scene
    prev_samples = scene.cycles.samples
    scene.cycles.samples = 1
    prev_hide = {o: o.hide_render for o in bpy.data.objects}
    for o in bpy.data.objects:
        o.hide_render = (o != target_obj)

    m = bpy.data.materials.new("BakePosTR")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    geom = nt.nodes.new("ShaderNodeNewGeometry")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    comb = nt.nodes.new("ShaderNodeCombineXYZ")
    add_x = nt.nodes.new("ShaderNodeMath"); add_x.operation = "ADD"; add_x.inputs[1].default_value = 0.5
    mul_y = nt.nodes.new("ShaderNodeMath"); mul_y.operation = "MULTIPLY"; mul_y.inputs[1].default_value = -1.0
    add_z = nt.nodes.new("ShaderNodeMath"); add_z.operation = "ADD"; add_z.inputs[1].default_value = 0.5
    nt.links.new(geom.outputs["Position"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["X"], add_x.inputs[0])
    nt.links.new(sep.outputs["Y"], mul_y.inputs[0])
    nt.links.new(mul_y.outputs["Value"], add_z.inputs[0])
    nt.links.new(add_x.outputs["Value"], comb.inputs["X"])
    nt.links.new(sep.outputs["Z"], comb.inputs["Y"])
    nt.links.new(add_z.outputs["Value"], comb.inputs["Z"])
    nt.links.new(comb.outputs["Vector"], emit.inputs["Color"])
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])

    bake_img = bpy.data.images.new("BakePosOut", res_w, res_h, alpha=False, float_buffer=True)
    bake_img.colorspace_settings.name = "Non-Color"
    tn = nt.nodes.new("ShaderNodeTexImage")
    tn.image = bake_img
    nt.nodes.active = tn

    target_obj.data.materials.clear()
    target_obj.data.materials.append(m)
    bpy.ops.object.select_all(action="DESELECT")
    target_obj.select_set(True)
    bpy.context.view_layer.objects.active = target_obj
    scene.render.bake.use_selected_to_active = False
    scene.render.bake.margin = 16
    bpy.ops.object.bake(type="EMIT")

    px = np.array(bake_img.pixels[:], dtype=np.float32).reshape(res_h, res_w, 4)[:, :, :3]
    px_tr = np.empty_like(px)
    px_tr[:, :, 0] = px[:, :, 0] - 0.5
    px_tr[:, :, 1] = px[:, :, 1]
    px_tr[:, :, 2] = px[:, :, 2] - 0.5

    target_obj.data.materials.clear()
    bpy.data.images.remove(bake_img)
    bpy.data.materials.remove(m)
    scene.cycles.samples = prev_samples
    for o, h in prev_hide.items():
        o.hide_render = h
    return px_tr


def highpass_clean_normal(nrm_rgb, blur_r=14, gain=0.82):
    """Strip ALL low-frequency macro geometric mismatch (stretched throat lines, chest stripes,
    ray-miss triangles!) from a Selected-to-Active normal bake while preserving crisp fine
    photographic skin pores & micro-grain!"""
    nv = nrm_rgb * 2.0 - 1.0
    # Detect & suppress extreme ray-miss spikes where Z < 0.45 or xy magnitude > 0.80
    bad = (nv[:, :, 2] < 0.45) | (np.hypot(nv[:, :, 0], nv[:, :, 1]) > 0.82)
    nv_safe = np.where(bad[:, :, None], np.array([0.0, 0.0, 1.0], dtype=np.float32), nv)
    # High-pass XY tangent slope so ONLY fine sub-cm dermal grain survives (zero macro mesh mismatch!)
    low_xy = box_blur_rgb(box_blur_rgb(nv_safe[:, :, :2], blur_r), blur_r)
    hp_xy = np.clip((nv_safe[:, :, :2] - low_xy) * gain, -0.45, 0.45)
    out_n = np.empty_like(nv_safe)
    out_n[:, :, :2] = hp_xy
    out_n[:, :, 2] = np.sqrt(np.maximum(0.25, 1.0 - hp_xy[:, :, 0] ** 2 - hp_xy[:, :, 1] ** 2))
    out_n /= np.maximum(np.linalg.norm(out_n, axis=2, keepdims=True), 1e-6)
    return out_n * 0.5 + 0.5


def add_arm_veins_normal(arm_nrm):
    """Add subtle, discrete 1-2 mm anatomical forearm & bicep subdermal vein relief + fine skin pores."""
    h, w = arm_nrm.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / float(w)
    v = yy / float(h)

    def wrap_du(u_val, u0):
        return (u_val - u0 + 0.5) % 1.0 - 0.5

    vein_h = np.zeros((h, w), dtype=np.float32)
    # Primary asymmetric branching anterior-lateral forearm-to-wrist vein (1.8-2.2 mm crisp subtle relief!)
    u_main = 0.14 + 0.028 * np.sin(v * 9.5 + 0.6) + 0.045 * smoothstep(v, 0.56, 0.90)
    vein_h += 0.85 * smoothstep(v, 0.48, 0.56) * (1.0 - smoothstep(v, 0.90, 0.97)) * np.exp(-((wrap_du(u, u_main) / 0.0085) ** 2))
    # Short wrist Y-branch splitting around v=0.72 toward radial wrist
    u_br = u_main - 0.065 * smoothstep(v, 0.70, 0.92) + 0.014 * np.sin(v * 18.0)
    vein_h += 0.62 * smoothstep(v, 0.70, 0.76) * (1.0 - smoothstep(v, 0.90, 0.96)) * np.exp(-((wrap_du(u, u_br) / 0.0072) ** 2))
    # Inner/medial wrist vein (visible on far inner arm)
    u_in = 0.82 + 0.025 * np.cos(v * 11.0 - 0.5) - 0.030 * smoothstep(v, 0.62, 0.92)
    vein_h += 0.70 * smoothstep(v, 0.56, 0.64) * (1.0 - smoothstep(v, 0.91, 0.97)) * np.exp(-((wrap_du(u, u_in) / 0.0078) ** 2))

    # Subtle distal forearm tendon light-break ridges (v in [0.66, 0.95])
    tend_env = smoothstep(v, 0.65, 0.74) * (1.0 - smoothstep(v, 0.91, 0.98))
    tend_h = tend_env * (
        0.55 * np.exp(-((wrap_du(u, 0.18) / 0.020) ** 2))
        + 0.45 * np.exp(-((wrap_du(u, 0.27) / 0.018) ** 2))
        - 0.35 * np.exp(-((wrap_du(u, 0.225) / 0.014) ** 2))
    )

    # Add subtle broken pores into arm_normal too so arm macro shows living dermal grain!
    rng_a = np.random.default_rng(90210)
    apsz = 256
    aph = rng_a.standard_normal((apsz, apsz)).astype(np.float32)
    for _ in range(2):
        aph = 0.25 * aph + 0.1875 * (np.roll(aph, 1, 0) + np.roll(aph, -1, 0) + np.roll(aph, 1, 1) + np.roll(aph, -1, 1))
    apore = -np.maximum(0.0, aph - 0.26) ** 1.45 + 0.18 * aph
    apgx = np.tile((np.roll(apore, -1, 1) - np.roll(apore, 1, 1)) * 0.15, (h // apsz, w // apsz))
    apgy = np.tile((np.roll(apore, -1, 0) - np.roll(apore, 1, 0)) * 0.15, (h // apsz, w // apsz))

    total_h = vein_h + 0.55 * tend_h
    gx = (np.roll(total_h, -1, axis=1) - np.roll(total_h, 1, axis=1)) * 4.2
    gy = (np.roll(total_h, -1, axis=0) - np.roll(total_h, 1, axis=0)) * 4.2
    nv = arm_nrm * 2.0 - 1.0
    nv[:, :, 0] -= gx * 0.30 - apgx * 0.24
    nv[:, :, 1] -= gy * 0.30 - apgy * 0.24
    nv[:, :, 2] = np.maximum(0.30, nv[:, :, 2])
    nv /= np.maximum(np.linalg.norm(nv, axis=2, keepdims=True), 1e-6)
    return nv * 0.5 + 0.5


def bake_mhr_v3_textures(mhr_sculpt_full, pos_sculpt, idx, cut):
    """Bake 100% GHOST-FREE 2K upper normal, 2K multi-chromophore skin, 1K AO+thickness+sebum,
    and 1K high-pass-cleaned arm+vein normal in CPU Cycles."""
    scene = setup_cycles_cpu()
    mpfb_guide = create_aligned_mpfb_guide(mhr_sculpt_full)

    nrm_src_path = MH_DATA / "skins/mindfront_aksel_skin/Aksel_Skin_NRM.png"
    spc_src_path = MH_DATA / "skins/mindfront_aksel_skin/Aksel_Skin_SPEC.png"
    aksel_dif_path = MH_DATA / "skins/mindfront_aksel_skin/Aksel_Skin_diffuse.png"

    aksel_dif = load_img_np(aksel_dif_path)[:, :, :3]
    aksel_spc = load_img_np(spc_src_path)[:, :, :3]
    dif_low = np.maximum(box_blur_rgb(box_blur_rgb(aksel_dif, 24), 24), 0.14)
    dif_hp = np.clip(0.5 + (aksel_dif / dif_low - 1.0) * 0.55, 0.25, 0.75)

    spc_luma = aksel_spc[:, :, 0] * 0.299 + aksel_spc[:, :, 1] * 0.587 + aksel_spc[:, :, 2] * 0.114
    spc_smooth = box_blur_rgb(box_blur_rgb(spc_luma[:, :, None], 20), 20)[:, :, 0]
    spc_clean = np.clip(0.45 + (spc_smooth - float(np.median(spc_smooth))) * 0.55, 0.25, 0.68)
    spc_rgb = np.repeat(spc_clean[:, :, None], 3, axis=2)

    tmp_dir = PREVIEW_PNG.parent
    hp_tmp = tmp_dir / "_tmp_aksel_hp.png"
    spc_tmp = tmp_dir / "_tmp_aksel_spc.png"
    save_img_np(dif_hp, hp_tmp, fmt="PNG", is_srgb=False)
    save_img_np(spc_rgb, spc_tmp, fmt="PNG", is_srgb=False)

    def make_source_mat(name, img_path, is_normal=False):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nt = m.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        tex = nt.nodes.new("ShaderNodeTexImage")
        im = bpy.data.images.load(str(img_path))
        im.colorspace_settings.name = "Non-Color"
        tex.image = im
        if is_normal:
            bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
            nmap = nt.nodes.new("ShaderNodeNormalMap")
            nmap.inputs["Strength"].default_value = 0.80
            nt.links.new(tex.outputs["Color"], nmap.inputs["Color"])
            nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
            nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
        else:
            emit = nt.nodes.new("ShaderNodeEmission")
            nt.links.new(tex.outputs["Color"], emit.inputs["Color"])
            nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
        return m, im

    def bake_s2a(target_obj, src_obj, src_mat, bake_type, res_w, res_h):
        scene.cycles.samples = 8 if bake_type == "NORMAL" else 4
        prev_hide = {o: o.hide_render for o in bpy.data.objects}
        for o in bpy.data.objects:
            o.hide_render = o not in (src_obj, target_obj)
        src_obj.data.materials.clear()
        src_obj.data.materials.append(src_mat)

        tmat = bpy.data.materials.new("TargetBakeMat")
        tmat.use_nodes = True
        nt = tmat.node_tree
        bake_img = bpy.data.images.new("BakeOut", res_w, res_h, alpha=False)
        bake_img.colorspace_settings.name = "Non-Color"
        tn = nt.nodes.new("ShaderNodeTexImage")
        tn.image = bake_img
        nt.nodes.active = tn
        target_obj.data.materials.clear()
        target_obj.data.materials.append(tmat)

        bpy.ops.object.select_all(action="DESELECT")
        src_obj.select_set(True)
        target_obj.select_set(True)
        bpy.context.view_layer.objects.active = target_obj
        scene.render.bake.use_selected_to_active = True
        scene.render.bake.cage_extrusion = 0.045
        scene.render.bake.max_ray_distance = 0.068
        scene.render.bake.margin = 16
        bpy.ops.object.bake(type=bake_type)
        scene.render.bake.use_selected_to_active = False

        px = np.array(bake_img.pixels[:], dtype=np.float32).reshape(res_h, res_w, 4)[:, :, :3]
        target_obj.data.materials.clear()
        bpy.data.images.remove(bake_img)
        bpy.data.materials.remove(tmat)
        for o, h in prev_hide.items():
            o.hide_render = h
        return px

    upper_f = [
        fi for fi in range(len(idx))
        if (pos_sculpt[idx[fi], 1].mean() > 0.28 and cut[idx[fi], 2].mean() < 0.72)
    ]
    upper_obj = create_mhr_mesh_object("MHR_UpperV3", pos_sculpt, idx[upper_f], upper_chart_uv)

    m_nrm, im_nrm = make_source_mat("SrcAkselNrm", nrm_src_path, is_normal=True)
    m_hp, im_hp = make_source_mat("SrcAkselHP", hp_tmp, is_normal=False)
    m_spc, im_spc = make_source_mat("SrcAkselSpc", spc_tmp, is_normal=False)

    up_nrm_raw = bake_s2a(upper_obj, mpfb_guide, m_nrm, "NORMAL", 2048, 2048)
    up_hp_raw = bake_s2a(upper_obj, mpfb_guide, m_hp, "EMIT", 2048, 2048)
    up_spc_raw = bake_s2a(upper_obj, mpfb_guide, m_spc, "EMIT", 1024, 1024)

    # Exact Tramped 3D coords per pixel on upper_obj 2048x2048 UV chart
    pos_map = bake_position_map_tr(upper_obj, 2048, 2048)
    px_x, px_y, px_z = pos_map[:, :, 0], pos_map[:, :, 1], pos_map[:, :, 2]
    px_az = np.abs(px_z)

    # 100% ZERO MPFB2 TRANSFER ABOVE LOWER NECK (y > 0.610)!
    # Mathematically guarantees ZERO mouth stain, ZERO temple scratches, ZERO torn behind-ear shading!
    below_head = 1.0 - smoothstep(px_y, 0.560, 0.612)

    # High-pass clean Aksel normal (eliminates ALL stretched throat lines & striped chest mismatch!)
    up_nrm_clean = highpass_clean_normal(up_nrm_raw, blur_r=14, gain=0.65)
    nv = up_nrm_clean * 2.0 - 1.0
    nv[:, :, 0] *= below_head
    nv[:, :, 1] *= below_head

    # Local ear cartilage normal & AO reinforcement in upper_chart_uv so antihelix Y-fork & tragus read crisply under Hall lighting!
    ang_e = math.radians(13.0)
    ca_e, sa_e = math.cos(ang_e), math.sin(ang_e)
    edx = px_x - 0.002
    edy = px_y - 0.731
    eeu = ca_e * edx - sa_e * edy
    eev = sa_e * edx + ca_e * edy
    ear_uv_m = smoothstep(px_az, 0.070, 0.077) * (1.0 - smoothstep(np.hypot(eeu / 0.025, eev / 0.036), 0.85, 1.22))

    # Build crisp local ear cartilage height field (antihelix Y-fork + tragus + concha + helix rim)
    t_ah_e = np.clip((eev + 0.013) / 0.023, 0.0, 1.0)
    ah_u_e = -0.0025 - 0.0068 * np.sin(math.pi * (0.15 + 0.85 * t_ah_e))
    e_ah_stem = np.exp(-((eeu - ah_u_e) / 0.0038) ** 2) * smoothstep(eev, -0.015, -0.009) * (1.0 - smoothstep(eev, 0.006, 0.012))
    t_sc_e = np.clip((eev - 0.007) / 0.016, 0.0, 1.0)
    e_sup = np.exp(-((eeu - (-0.0072 + 0.0032 * t_sc_e)) / 0.0035) ** 2) * smoothstep(eev, 0.005, 0.010) * (1.0 - smoothstep(eev, 0.019, 0.024))
    t_ic_e = np.clip((eeu + 0.0075) / 0.0145, 0.0, 1.0)
    e_inf = np.exp(-((eev - (0.0078 + 0.0048 * (t_ic_e ** 0.85))) / 0.0030) ** 2) * smoothstep(eeu, -0.009, -0.004) * (1.0 - smoothstep(eeu, 0.004, 0.009))
    e_tragus = np.exp(-((eeu - 0.0152) / 0.0040) ** 2) * np.exp(-((eev + 0.0025) / 0.0052) ** 2)
    e_concha = np.exp(-((eeu - 0.0040) / 0.0082) ** 2) * np.exp(-((eev + 0.0022) / 0.0100) ** 2)
    e_fossa = np.exp(-((eeu - 0.0005) / 0.0048) ** 2) * np.exp(-((eev - 0.0165) / 0.0045) ** 2)
    ear_h = ear_uv_m * (0.95 * e_ah_stem + 0.78 * e_sup + 0.82 * e_inf + 1.05 * e_tragus - 0.90 * e_concha - 0.55 * e_fossa)
    eh_gx = (np.roll(ear_h, -1, axis=1) - np.roll(ear_h, 1, axis=1)) * 6.5
    eh_gy = (np.roll(ear_h, -1, axis=0) - np.roll(ear_h, 1, axis=0)) * 6.5
    nv[:, :, 0] -= eh_gx * 0.48
    nv[:, :, 1] -= eh_gy * 0.48

    # Fine, broken macro-only dermal pores (proper visible macro relief, distance-filtered in skin-hair-v3.js!)
    rng = np.random.default_rng(314159)
    psz = 256
    ph = rng.standard_normal((psz, psz)).astype(np.float32)
    for _ in range(2):
        ph = 0.25 * ph + 0.1875 * (np.roll(ph, 1, 0) + np.roll(ph, -1, 0) + np.roll(ph, 1, 1) + np.roll(ph, -1, 1))
    pore = -np.maximum(0.0, ph - 0.24) ** 1.42 + 0.20 * ph
    pgx = np.tile((np.roll(pore, -1, 1) - np.roll(pore, 1, 1)) * 0.16, (2048 // psz, 2048 // psz))
    pgy = np.tile((np.roll(pore, -1, 0) - np.roll(pore, 1, 0)) * 0.16, (2048 // psz, 2048 // psz))
    nv[:, :, 0] += pgx * 0.34
    nv[:, :, 1] += pgy * 0.34
    nv[:, :, 2] = np.sqrt(np.maximum(0.30, 1.0 - np.clip(nv[:, :, 0] ** 2 + nv[:, :, 1] ** 2, 0.0, 0.65)))
    nv /= np.maximum(np.linalg.norm(nv, axis=2, keepdims=True), 1e-6)
    save_img_np(nv * 0.5 + 0.5, TEX_DIR / "mhr_v3_upper_normal.jpg", fmt="JPEG", quality=95, is_srgb=False)

    # --- Multi-Chromophore 2K Skin Map (100% GHOST-FREE head + calibrated regional hue shifts!) ---
    # Ear already verified at +6 R-G in Chrome (keep unchanged!); boost temple/neck cool vs cheekbone/clavicle warm!
    chrom = 0.50 + (up_hp_raw - 0.50) * below_head[:, :, None] * 0.65

    mottle_sz = 64
    mr = rng.standard_normal((mottle_sz, mottle_sz, 3)).astype(np.float32)
    mr = box_blur_rgb(box_blur_rgb(mr, 4), 4)
    mr -= mr.mean(axis=(0, 1), keepdims=True)
    mottle = np.kron(mr, np.ones((2048 // mottle_sz, 2048 // mottle_sz, 1), dtype=np.float32))
    chrom += mottle * np.array([0.024, 0.014, 0.014], dtype=np.float32)[None, None, :]

    # 1. Ear edges & pinna warm rosy hemoglobin flush (Astra verified +6 R-G -> KEEP UNCHANGED!)
    ear_z = smoothstep(px_az, 0.068, 0.078) * smoothstep(px_y, 0.692, 0.712) * (1.0 - smoothstep(px_y, 0.760, 0.782))
    chrom[:, :, 0] += 0.052 * ear_z
    chrom[:, :, 1] -= 0.014 * ear_z
    chrom[:, :, 2] -= 0.012 * ear_z

    # 2. Broad lateral cheekbone warm hemoglobin lift (zero luminance shift, breaks uniform terracotta!)
    cheek_z = (
        np.exp(-((px_y - 0.736) / 0.032) ** 2)
        * np.exp(-((px_az - 0.050) / 0.028) ** 2)
        * smoothstep(px_x, 0.048, 0.092)
        * (1.0 - ear_z)
    )
    chrom[:, :, 0] += 0.058 * cheek_z
    chrom[:, :, 1] -= 0.022 * cheek_z
    chrom[:, :, 2] -= 0.016 * cheek_z

    # 3. Real visible cooler olive-blue undertone in TEMPLE RECESS & SUBMENTAL/LATERAL NECK HOLLOWS
    #    (Breaks temple/chin/neck R-G=55..57 sameness while keeping neutral luminance!)
    temple_z = (
        smoothstep(px_y, 0.750, 0.772) * (1.0 - smoothstep(px_y, 0.808, 0.835))
        * smoothstep(px_az, 0.044, 0.062) * smoothstep(px_x, 0.028, 0.060)
        * (1.0 - smoothstep(px_x, 0.094, 0.114)) * (1.0 - ear_z)
    )
    neck_hollow = (
        smoothstep(px_y, 0.535, 0.578) * (1.0 - smoothstep(px_y, 0.638, 0.666))
        * (1.0 - smoothstep(px_x, 0.072, 0.104))
    )
    cool_z = np.clip(temple_z + 0.90 * neck_hollow, 0.0, 1.0)
    chrom[:, :, 0] -= 0.064 * cool_z
    chrom[:, :, 1] += 0.022 * cool_z
    chrom[:, :, 2] += 0.042 * cool_z

    # 4. Broad localized warm flush across CLAVICLE crests & sternoclavicular ends (+3-5% R/G!)
    clav_z = (
        np.exp(-((px_y - (0.518 + 0.038 * np.clip((px_az - 0.016) / 0.138, 0.0, 1.0))) / 0.026) ** 2)
        * smoothstep(px_az, 0.008, 0.026) * (1.0 - smoothstep(px_az, 0.145, 0.178))
        * smoothstep(px_x, 0.005, 0.048)
    )
    chrom[:, :, 0] += 0.068 * clav_z
    chrom[:, :, 1] -= 0.026 * clav_z
    chrom[:, :, 2] -= 0.018 * clav_z

    # Subtle pore cavity shading (visible under macro!)
    pore_cav = np.tile(np.clip(pore * 0.028, -0.032, 0.024), (2048 // psz, 2048 // psz))
    chrom = np.clip(chrom + pore_cav[:, :, None], 0.18, 0.82)
    save_img_np(chrom, TEX_DIR / "mhr_v3_skin_chromophore.jpg", fmt="JPEG", quality=94, is_srgb=False)

    # --- Cycles Raytraced Cavity AO (R) + Ear/Thin Thickness (G) + Smooth Sebum (B) ---
    scene.cycles.samples = 32
    m_ao = bpy.data.materials.new("BakeMhrV3AOThick")
    m_ao.use_nodes = True
    nt = m_ao.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    comb = nt.nodes.new("ShaderNodeCombineColor")
    ao_ext = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao_ext.samples = 16
    ao_ext.inputs["Distance"].default_value = 0.20
    ao_int = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao_int.samples = 16
    ao_int.inside = True
    ao_int.inputs["Distance"].default_value = 0.068
    nt.links.new(ao_ext.outputs["AO"], comb.inputs["Red"])
    nt.links.new(ao_int.outputs["AO"], comb.inputs["Green"])
    comb.inputs["Blue"].default_value = 0.5
    nt.links.new(comb.outputs["Color"], emit.inputs["Color"])
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])

    mpfb_guide.hide_render = True
    mhr_sculpt_full.hide_render = True
    ao_img = bpy.data.images.new("UpperAOThick", 1024, 1024, alpha=False)
    ao_img.colorspace_settings.name = "Non-Color"
    tn = nt.nodes.new("ShaderNodeTexImage")
    tn.image = ao_img
    nt.nodes.active = tn
    upper_obj.data.materials.clear()
    upper_obj.data.materials.append(m_ao)
    bpy.ops.object.select_all(action="DESELECT")
    upper_obj.select_set(True)
    bpy.context.view_layer.objects.active = upper_obj
    scene.render.bake.margin = 12
    bpy.ops.object.bake(type="EMIT")
    ao_px = np.array(ao_img.pixels[:], dtype=np.float32).reshape(1024, 1024, 4)[:, :, :3]

    pos_1k = pos_map[::2, ::2]
    p1x, p1y, p1az = pos_1k[:, :, 0], pos_1k[:, :, 1], np.abs(pos_1k[:, :, 2])
    below_1k = 1.0 - smoothstep(p1y, 0.560, 0.612)
    spc_base = box_blur_rgb(up_spc_raw, 12)[:, :, 0]
    neck_suppress = smoothstep(p1y, 0.54, 0.58) * (1.0 - smoothstep(p1y, 0.64, 0.67)) * (1.0 - smoothstep(p1az, 0.055, 0.085))
    crest_boost = (
        np.exp(-((p1y - 0.742) / 0.024) ** 2) * smoothstep(p1x, 0.055, 0.095) * 0.14
        + np.exp(-((p1y - 0.535) / 0.024) ** 2) * smoothstep(p1x, 0.025, 0.065) * 0.12
    )
    sebum_b = np.clip(0.38 + (spc_base - 0.45) * 0.35 * below_1k + crest_boost - 0.22 * neck_suppress, 0.15, 0.70)
    # Reinforce local ear cavity AO in Red channel (deepened concha & triangular fossa, bright antihelix/tragus crests!)
    ear_ao_hollow = ear_uv_m[::2, ::2] * np.clip(0.30 * e_concha[::2, ::2] + 0.20 * e_fossa[::2, ::2] - 0.12 * (e_ah_stem[::2, ::2] + e_tragus[::2, ::2]), -0.10, 0.36)
    ao_px[:, :, 0] = np.clip(ao_px[:, :, 0] - ear_ao_hollow, 0.30, 1.0)
    ao_px[:, :, 2] = sebum_b
    save_img_np(ao_px, TEX_DIR / "mhr_v3_aothick.jpg", fmt="JPEG", quality=94, is_srgb=False)

    bpy.data.images.remove(ao_img)
    bpy.data.materials.remove(m_ao)
    mpfb_guide.hide_render = False
    mhr_sculpt_full.hide_render = False

    # --- Chart 2: Right Arm Normal (high-pass cleaned -> ZERO elbow triangle patch! + discrete 1-2 mm veins!) ---
    arm_f = [
        fi for fi in range(len(idx))
        if (pos_sculpt[idx[fi], 2].mean() > 0.06 and cut[idx[fi], 2].mean() > 0.12)
    ]
    arm_obj = create_mhr_mesh_object("MHR_ArmV3", pos_sculpt, idx[arm_f], arm_chart_uv)
    arm_nrm_raw = bake_s2a(arm_obj, mpfb_guide, m_nrm, "NORMAL", 1024, 1024)
    arm_nrm = highpass_clean_normal(arm_nrm_raw, blur_r=12, gain=0.72)
    arm_nrm = add_arm_veins_normal(arm_nrm)
    save_img_np(arm_nrm, TEX_DIR / "mhr_v3_arm_normal.jpg", fmt="JPEG", quality=95, is_srgb=False)

    for o in (upper_obj, arm_obj, mpfb_guide):
        bpy.data.objects.remove(o, do_unlink=True)
    for m in (m_nrm, m_hp, m_spc):
        bpy.data.materials.remove(m)
    for im in (im_nrm, im_hp, im_spc):
        bpy.data.images.remove(im)
    for p_tmp in (hp_tmp, spc_tmp):
        p_tmp.unlink(missing_ok=True)
    print("Baked 100% ghost-free 2K upper normal, 2K chromophore, 1K AO+thickness+sebum, and 1K clean arm+vein normal.")


# ---------------------------------------------------------------------------
# 4. Cohesive Short Curls (`mhr_v3_hair.glb` in neck-bone space)
#    - Sculpted wavy espresso root bed (`MHRV3HairCap`) -> ZERO gray scalp holes!
#    - Smooth 18-segment continuous swept C/S curl clumps (`MHRV3HairCore`) in coherent flow!
#    - Natural shallow ear arch + soft rounded sideburn + staggered feathered nape (`MHRV3HairWisps`)!
# ---------------------------------------------------------------------------

def build_lush_curly_hair_v3(pos_sculpt, idx):
    head_v = pos_sculpt[:, 1] > 0.665
    hx_pts = pos_sculpt[head_v]
    y_top = float(hx_pts[:, 1].max())
    hc_x = float(np.median(hx_pts[:, 0]))
    print(f"Sculpted skull metrics: y_top={y_top:.4f}, hc_x={hc_x:.4f}")

    def ear_exclusion(x_tr, y_tr, z_tr):
        """Strictly clears the ear pinna cartilage + concha + anterior/upper helix rim (~4 mm clearance)
        so ZERO triangular hair tab hangs onto the anterior ear helix!"""
        az = abs(z_tr)
        in_x = sstep_f(x_tr, -0.028, -0.019) * (1.0 - sstep_f(x_tr, 0.026, 0.036))
        in_y = sstep_f(y_tr, 0.690, 0.700) * (1.0 - sstep_f(y_tr, 0.764, 0.774))
        in_z = sstep_f(az, 0.058, 0.070)
        return in_x * in_y * in_z

    def hairline_cut_y(x_tr, z_tr):
        """Natural athletic hairline matching upper.png:
        - Clean forehead arch with organic multi-harmonic wave
        - Subtle tapered pre-auricular sideburn (NO heavy vertical tab above ear!)
        - Natural SHALLOW arch curving cleanly above the upper ear helix
        - Soft irregular tapered nape (NO straight horizontal nape step!)
        """
        az = abs(z_tr)
        ang = math.atan2(z_tr, x_tr - hc_x)
        # Organic irregular multi-harmonic contour (±2.8 mm variation, breaks any straight cap line!)
        wave = (
            0.0028 * math.sin(6.0 * ang + 0.5)
            + 0.0020 * math.cos(11.0 * ang - 0.9)
            + 0.0012 * math.sin(19.0 * ang + 1.4)
        )

        # Forehead line (~58 mm below crown, natural masculine temple curve)
        front_cut = (y_top - 0.058) + 0.008 * math.exp(-((az - 0.046) / 0.022) ** 2) - 0.004 * math.exp(-(az / 0.028) ** 2)

        # Smooth front-to-back transition
        back_t = sstep_f(hc_x + 0.022 - x_tr, 0.0, 0.088)
        # Tapered irregular athletic nape (~148 mm below crown center back, curving softly up behind ears)
        nape_cut = (y_top - 0.148) + 0.030 * (sstep_f(az, 0.016, 0.062) ** 1.10)

        # Natural SHALLOW ear arch: sits cleanly above upper helix at y ~ 0.770 (zero tab hanging over ear!)
        ear_x_band = sstep_f(x_tr, -0.028, -0.015) * (1.0 - sstep_f(x_tr, 0.024, 0.036))
        ear_arch = (y_top - 0.086) * sstep_f(az, 0.052, 0.066) * ear_x_band  # y ~ 0.770 over ear!

        # Very gentle pre-auricular taper strictly in front of ear (NO heavy hanging tab at x~0.02!)
        sideburn_dip = -0.0032 * math.exp(-((x_tr - 0.038) / 0.012) ** 2) * sstep_f(az, 0.054, 0.068)

        base_cut = front_cut * (1.0 - back_t) + nape_cut * back_t + sideburn_dip
        return max(base_cut, ear_arch) + wave

    def hairline_density(x_tr, y_tr, z_tr):
        cy = hairline_cut_y(x_tr, z_tr)
        # Soft 9 mm irregular fade
        d = sstep_f(y_tr, cy - 0.005, cy + 0.012)
        d *= (1.0 - ear_exclusion(x_tr, y_tr, z_tr))
        return d

    # --- Layer 1: Sculpted Wavy Dark-Espresso Root Volume Bed (`MHRV3HairCap`) ---
    # Lifts softly into organic curl-lobe waves (+4..14 mm crown, +2..6 mm sides/nape) in the dense interior,
    # and sinks smoothly below skin at the irregular border -> ZERO gray scalp holes, ZERO hard cap edge!
    nrm_tr = compute_vertex_normals(pos_sculpt, idx)
    scalp_tris = []
    for fi in range(len(idx)):
        vs = idx[fi]
        pts = pos_sculpt[vs]
        if pts[:, 1].min() < 0.675:
            continue
        ds = [hairline_density(float(p[0]), float(p[1]), float(p[2])) for p in pts]
        if max(ds) > 0.02:
            scalp_tris.append(vs)

    used_v = sorted({int(vi) for tri in scalp_tris for vi in tri})
    v_remap = {old: new for new, old in enumerate(used_v)}

    cap_verts_bl = []
    cap_colors = []
    for old_i in used_v:
        p = pos_sculpt[old_i]
        n = nrm_tr[old_i]
        x_w, y_w, z_w = float(p[0]), float(p[1]), float(p[2])
        d = hairline_density(x_w, y_w, z_w)
        crown_t = sstep_f(y_w, y_top - 0.095, y_top - 0.022)
        # Organic wavy volume relief under curls (eliminates flat bald skull look between locks!)
        curl_wave = (
            0.5 * math.sin(95.0 * x_w + 55.0 * z_w) * math.cos(85.0 * y_w - 40.0 * z_w)
            + 0.35 * math.cos(140.0 * z_w - 70.0 * x_w + 60.0 * y_w)
        )
        # Keep semi-transparent border (d < 0.72) AND side/behind-ear silhouette FLUSH against skull (<=0.5 mm)
        # so translucent cap NEVER lifts past the head contour into beige sky!
        # Only swell into wavy root volume where cap is fully opaque inside the crown/upper interior!
        interior = sstep_f(d, 0.72, 0.98)
        ear_rim_hug = 1.0 - 0.85 * sstep_f(abs(z_w), 0.054, 0.068) * (1.0 - sstep_f(y_w, 0.768, 0.798))
        base_loft = (0.0024 + 0.0082 * crown_t) * interior * ear_rim_hug
        wave_loft = (0.0012 + 0.0020 * crown_t) * curl_wave * interior * ear_rim_hug
        lift = -0.0004 * (1.0 - d) + 0.0004 * d + base_loft + wave_loft
        p_loc = (p + n * lift) - np.array([0.0, NECK_Y, 0.0])
        cap_verts_bl.append((float(p_loc[0]), float(-p_loc[2]), float(p_loc[1])))
        # Deep warm espresso root color with curl-cavity depth modulation & crisp opaque interior
        shade = 0.70 + 0.30 * curl_wave
        cap_alpha = sstep_f(d, 0.06, 0.76)
        cap_colors.append((0.026 * shade, 0.013 * shade, 0.007 * shade, cap_alpha))

    cap_faces = [(v_remap[int(a)], v_remap[int(b)], v_remap[int(c)]) for a, b, c in scalp_tris]
    cap_mesh = bpy.data.meshes.new("MHRV3HairCap")
    cap_mesh.from_pydata(cap_verts_bl, [], cap_faces)
    cap_mesh.update()
    # Add continuous curl-texture UV layer on MHRV3HairCap so peek-through spots read as textured curls, NEVER flat panels!
    cap_mesh.uv_layers.new(name="UVMap")
    cap_uv = cap_mesh.uv_layers.active.data
    for poly in cap_mesh.polygons:
        poly.use_smooth = True
        for li in poly.loop_indices:
            vco = cap_mesh.vertices[cap_mesh.loops[li].vertex_index].co
            ang_c = math.atan2(-vco.y, vco.x - hc_x)
            u_c = (ang_c / (2.0 * math.pi) + 0.5) * 6.0
            v_c = (vco.z + NECK_Y - 0.70) * 14.0
            cap_uv[li].uv = (u_c, v_c)
    vcol = cap_mesh.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="POINT")
    vcol.data.foreach_set("color", np.asarray(cap_colors, dtype=np.float32).ravel())
    cap_obj = bpy.data.objects.new("MHRV3HairCap", cap_mesh)
    bpy.context.collection.objects.link(cap_obj)

    # Build fast BVHTree on both the wavy textured curl bed (`cap_mesh`) AND the sculpted skull
    # so EVERY curl segment projects geodesically onto the curved head -> ZERO tangent fly-off prongs,
    # ZERO sky hoops, ZERO side blades, ZERO overhanging fringe teeth!
    cap_bvh = BVHTree.FromPolygons([tuple(v.co) for v in cap_mesh.vertices], cap_faces)

    # Also build skull-only BVH in neck-local Blender coords for skin-hugging downward nape/hairline wisps!
    skull_tris = [vs for vs in idx if pos_sculpt[vs, 1].min() > 0.650]
    skull_used = sorted({int(vi) for tri in skull_tris for vi in tri})
    skull_remap = {old: new for new, old in enumerate(skull_used)}
    skull_v_bl = [
        (float(pos_sculpt[vi, 0]), float(-pos_sculpt[vi, 2]), float(pos_sculpt[vi, 1] - NECK_Y))
        for vi in skull_used
    ]
    skull_f_bl = [(skull_remap[int(a)], skull_remap[int(b)], skull_remap[int(c)]) for a, b, c in skull_tris]
    skull_bvh = BVHTree.FromPolygons(skull_v_bl, skull_f_bl)

    # Build sampling tables on the wavy root bed so curls grow directly out of the sculpted hair volume!
    interior_faces, interior_w = [], []
    border_faces, border_w = [], []
    nape_border_faces, nape_border_w = [], []
    for poly in cap_mesh.polygons:
        vs = [cap_mesh.vertices[vi] for vi in poly.vertices]
        c_pos = sum((v.co for v in vs), Vector()) / len(vs)
        x_w, y_w, z_w = c_pos.x, c_pos.z + NECK_Y, -c_pos.y
        dens = hairline_density(x_w, y_w, z_w)
        if dens > 0.30:
            interior_faces.append((vs, poly.normal.normalized(), dens))
            # Slightly favor back occiput so zero flat root patches remain in rear view without adding locks!
            back_boost = 1.45 if (x_w < hc_x - 0.005 and 0.710 < y_w < 0.840) else 1.0
            interior_w.append(poly.area * (0.45 + 0.55 * dens) * back_boost)
        if 0.28 < dens < 0.74:
            border_faces.append((vs, poly.normal.normalized(), dens))
            border_w.append(poly.area)
            if x_w < hc_x - 0.008:
                nape_border_faces.append((vs, poly.normal.normalized(), dens))
                nape_border_w.append(poly.area)

    int_cdf = np.cumsum([w / sum(interior_w) for w in interior_w])
    brd_cdf = np.cumsum([w / sum(border_w) for w in border_w])
    nape_cdf = np.cumsum([w / sum(nape_border_w) for w in nape_border_w]) if nape_border_w else None

    rng = random.Random(20261231)

    def sample_stratified(faces_tbl, cdf_arr, placed_pts, n_cand=14):
        """Mitchell's best-candidate blue-noise sampler: distributes the EXISTING lock budget evenly
        across the entire crown & back occiput with ZERO 50-100 px Poisson empty gaps!"""
        best = None
        best_d2 = -1.0
        for _ in range(n_cand if placed_pts else 1):
            fi = min(int(np.searchsorted(cdf_arr, rng.random())), len(faces_tbl) - 1)
            vs, f_nrm, dens = faces_tbl[fi]
            r1, r2 = rng.random(), rng.random()
            if r1 + r2 > 1.0:
                r1, r2 = 1.0 - r1, 1.0 - r2
            p0 = vs[0].co * (1.0 - r1 - r2) + vs[1].co * r1 + vs[2].co * r2
            if not placed_pts:
                best = (p0, f_nrm.normalized(), dens)
                break
            d2_min = min((p0 - q).length_squared for q in placed_pts)
            if d2_min > best_d2:
                best_d2 = d2_min
                best = (p0, f_nrm.normalized(), dens)
        placed_pts.append(best[0].copy())
        return best

    def push_clear_of_ear(pt_bl):
        x_w, y_w, z_w = pt_bl.x, pt_bl.z + NECK_Y, -pt_bl.y
        az = abs(z_w)
        if az > 0.056 and -0.028 < x_w < 0.032 and 0.690 < y_w < 0.770:
            if x_w < -0.015:
                return Vector((min(x_w, -0.029), pt_bl.y, pt_bl.z))
            return Vector((pt_bl.x, pt_bl.y, max(pt_bl.z, 0.771 - NECK_Y)))
        return pt_bl

    def coherent_growth_tangent(p_bl, nrm, jitter=0.24):
        x_w, y_w, z_w = p_bl.x, p_bl.z + NECK_Y, -p_bl.y
        crown_t = sstep_f(y_w, y_top - 0.088, y_top - 0.020)
        front_t = sstep_f(x_w, hc_x + 0.038, hc_x + 0.080) * (1.0 - sstep_f(y_w, y_top - 0.030, y_top - 0.010))
        whorl = Vector((x_w + 0.015, -(z_w - 0.012), 0.0))
        if whorl.length > 1e-4:
            whorl.normalize()
        crown_dir = Vector((0.72, 0.34, 0.0)) + Vector((-whorl.y, whorl.x, 0.0)) * 0.42
        side_back = Vector((-0.26 * sstep_f(abs(z_w), 0.035, 0.072), 0.12 * (-1.0 if z_w >= 0 else 1.0), -0.94))
        fringe_dir = Vector((-0.24, 0.90 * (1.0 if z_w >= 0 else -1.0), -0.14))

        base_t = side_back * (1.0 - crown_t) + crown_dir * crown_t
        base_t = base_t * (1.0 - 0.80 * front_t) + fringe_dir * (0.80 * front_t)
        base_t += Vector((rng.gauss(0, jitter), rng.gauss(0, jitter), rng.gauss(0, jitter * 0.7)))
        base_t = base_t - nrm * base_t.dot(nrm)
        if base_t.length < 1e-5:
            base_t = Vector((1.0, 0.0, 0.0)).cross(nrm)
        return base_t.normalized()

    def ear_buffer(x_tr, y_tr, z_tr):
        """Slightly expanded ear clearance zone so curls taper cleanly BEFORE reaching the ear
        instead of piling up vertices into a dark tab above or fang behind the ear!"""
        az = abs(z_tr)
        in_x = sstep_f(x_tr, -0.036, -0.024) * (1.0 - sstep_f(x_tr, 0.028, 0.040))
        in_y = sstep_f(y_tr, 0.686, 0.698) * (1.0 - sstep_f(y_tr, 0.770, 0.782))
        in_z = sstep_f(az, 0.052, 0.066)
        return in_x * in_y * in_z

    # Exact `02` portrait camera projection helper (Tramped world coords, neck at (0, 0.590, 0))
    # Used strictly to prune rogue curls hanging outside the above-ear skull silhouette (x1880-1911 y632-709)
    # without cutting ANY scalp coverage!
    cam02_eye = Vector((0.91, 0.733, 0.43))
    cam02_tgt = Vector((0.01, 0.683, 0.0))
    cam02_fwd = (cam02_tgt - cam02_eye).normalized()
    cam02_right = cam02_fwd.cross(Vector((0.0, 1.0, 0.0))).normalized()
    cam02_up = cam02_right.cross(cam02_fwd).normalized()
    cam02_fy = (1572.0 * 0.5) / math.tan(math.radians(28.0) * 0.5)
    cam02_cx, cam02_cy = 2161.0, 934.0

    def proj_cam02_bl(p_bl):
        p_tr = Vector((p_bl.x, p_bl.z + NECK_Y, -p_bl.y))
        d = p_tr - cam02_eye
        z = d.dot(cam02_fwd)
        if z <= 0.01:
            return 9999.0, 9999.0
        return cam02_cx + (d.dot(cam02_right) / z) * cam02_fy, cam02_cy - (d.dot(cam02_up) / z) * cam02_fy

    skull02_min_px = {}
    for sp in pos_sculpt[pos_sculpt[:, 1] > 0.70]:
        d = Vector((float(sp[0]), float(sp[1]), float(sp[2]))) - cam02_eye
        z = d.dot(cam02_fwd)
        if z > 0.01:
            px = cam02_cx + (d.dot(cam02_right) / z) * cam02_fy
            py = cam02_cy - (d.dot(cam02_up) / z) * cam02_fy
            if 615.0 <= py <= 725.0:
                b = int(py // 5) * 5
                skull02_min_px[b] = min(skull02_min_px.get(b, 9999.0), px)

    def hits_above_ear_sky_bracket(centers_list):
        """Returns True ONLY if a lock projects >5 px outside the sculpted skull silhouette
        in the exact above-ear sky-bracket window (py in [626, 714])."""
        for c_pt in centers_list:
            px, py = proj_cam02_bl(c_pt)
            if 626.0 <= py <= 714.0:
                b = int(py // 5) * 5
                sk_px = skull02_min_px.get(b, 1911.0)
                if px < sk_px - 5.0:
                    return True
        return False

    pruned_bracket_locks = [0]

    def append_smooth_swept_curl(verts, uvs, faces, colors, p0, nrm, tang, bitang,
                                 length, width, arch_h, tuck_in, curl_amp, curl_turns, curl_phase,
                                 col_idx, root_rgb, mid_rgb, tip_rgb, segs_l=14, dome_h=0.0014,
                                 root_sink=0.0028, use_skull_bvh=False, is_hairline_wisp=False,
                                 skip_stall_drop=False, bracket_margin_px=5.0):
        """Append a GEODESICALLY PROJECTED smooth swept C/S curl lock with:
        - BVH cap-boundary & ear-buffer stall detection with retroactive 3-segment taper (ZERO blunt
          forehead tips, ZERO detached temple leaves, ZERO above-ear clumps or behind-ear fangs!)
        - Strict overhead clearance clamp against cap_bvh (ZERO open sky arches or protruding ribbons!)
        - Dedicated skin-hugging downhill taper for 1.2-2.4 mm hairline wisps!"""
        u0 = col_idx / float(NUM_HAIR_COLS) + 0.003
        u1 = (col_idx + 1) / float(NUM_HAIR_COLS) - 0.003
        if rng.random() < 0.5:
            u0, u1 = u1, u0
        u_mid = 0.5 * (u0 + u1)

        centers = []
        local_nrms = []
        local_fades = []
        cur_p = p0.copy()
        cur_t = tang.copy()
        cur_n = nrm.copy()
        ds = length / float(segs_l)

        stalled = False
        stall_fade = 1.0
        stalled_k = segs_l

        for k in range(segs_l + 1):
            t = k / float(segs_l)
            sin_t = math.sin(math.pi * t)
            if k > 0:
                steer_angle = (curl_amp / max(length, 0.01)) * 3.6 * math.cos(math.pi * (0.20 + curl_turns * t) + curl_phase)
                cur_b = cur_n.cross(cur_t)
                if cur_b.length < 1e-5:
                    cur_b = bitang
                else:
                    cur_b.normalize()
                step_dir = (cur_t + cur_b * steer_angle).normalized()
                raw_next = cur_p + step_dir * ds

                if not use_skull_bvh and not stalled:
                    loc, fn, _, _ = cap_bvh.find_nearest(raw_next)
                    if loc is None:
                        stalled = True
                        stalled_k = k
                    else:
                        advance = (loc - cur_p).length
                        lx, ly, lz = loc.x, loc.z + NECK_Y, -loc.y
                        loc_dens = hairline_density(lx, ly, lz)
                        if advance < 0.45 * ds or loc_dens < 0.28 or ear_buffer(lx, ly, lz) > 0.08:
                            stalled = True
                            stalled_k = k
                        else:
                            new_n = fn.normalized()
                            if new_n.dot(cur_n) < 0.0:
                                new_n = -new_n
                            cur_n = (cur_n * 0.45 + new_n * 0.55).normalized()
                            step_vec = loc - cur_p
                            step_proj = step_vec - cur_n * step_vec.dot(cur_n)
                            if step_proj.length > 1e-5:
                                cur_t = (cur_t * 0.55 + step_proj.normalized() * 0.45).normalized()
                            cur_p = loc

                if use_skull_bvh or stalled:
                    sloc, sfn, _, _ = skull_bvh.find_nearest(raw_next if use_skull_bvh else (cur_p + step_dir * (ds * 0.25)))
                    if sloc is not None:
                        sx, sy, sz = sloc.x, sloc.z + NECK_Y, -sloc.y
                        # Strictly reject any hairline wisp that enters the expanded ear buffer!
                        if is_hairline_wisp and ear_buffer(sx, sy, sz) > 0.05:
                            return False
                        new_n = sfn.normalized()
                        if new_n.dot(cur_n) < 0.0:
                            new_n = -new_n
                        cur_n = (cur_n * 0.45 + new_n * 0.55).normalized()
                        step_vec = sloc - cur_p
                        step_proj = step_vec - cur_n * step_vec.dot(cur_n)
                        if step_proj.length > 1e-5:
                            cur_t = (cur_t * 0.55 + step_proj.normalized() * 0.45).normalized()
                        cur_p = sloc if use_skull_bvh else cur_p.lerp(sloc, 0.50)
                    if stalled:
                        stall_fade = max(0.0, stall_fade - 0.55)

            if is_hairline_wisp:
                tip_sink = 0.0008 * (sstep_f(t, 0.65, 1.0) ** 1.35)
                h_off = 0.00025 + arch_h * (sin_t ** 0.85) - tip_sink
            else:
                root_bury = root_sink * ((1.0 - sstep_f(t, 0.0, 0.24)) ** 1.5)
                tip_bury = (tuck_in + 0.0028) * (sstep_f(t, 0.64, 1.0) ** 1.45)
                h_off = (arch_h * (sin_t ** 1.08) - root_bury - tip_bury) * stall_fade - 0.0032 * (1.0 - stall_fade)

            c_pt = cur_p + cur_n * h_off
            if not is_hairline_wisp:
                cloc, _, _, _ = cap_bvh.find_nearest(c_pt)
                if cloc is not None:
                    dv = c_pt - cloc
                    d_len = dv.length
                    cx_w, cy_w, cz_w = cloc.x, cloc.z + NECK_Y, -cloc.y
                    c_dens = hairline_density(cx_w, cy_w, cz_w)
                    max_lift = 0.0020 + 0.0024 * sstep_f(c_dens, 0.34, 0.82)
                    if d_len > max_lift and dv.dot(cur_n) > 0.0:
                        c_pt = cloc + dv * (max_lift / d_len)

            centers.append(c_pt)
            local_nrms.append(cur_n.copy())
            local_fades.append(stall_fade)

        # Drop any non-hairline lock that hit the hairline border or ear buffer before reaching 50% length!
        if not use_skull_bvh and stalled:
            if not skip_stall_drop and stalled_k < max(5, segs_l // 2):
                return False
            # Retroactively taper & tuck the 3 segments BEFORE stall_k so no blunt corner reaches skin!
            for j in range(max(1, stalled_k - 3), len(local_fades)):
                rf = max(0.0, (stalled_k - j) / 3.5)
                local_fades[j] = min(local_fades[j], rf)
                if rf < 0.99:
                    centers[j] = centers[j] - local_nrms[j] * (0.0028 * (1.0 - rf))

        # Prune ONLY rogue locks overhanging the above-ear sky bracket in `02` (leaves scalp coverage untouched!)
        if not is_hairline_wisp:
            hit_br = False
            for c_pt in centers:
                px_b, py_b = proj_cam02_bl(c_pt)
                if 626.0 <= py_b <= 714.0:
                    sk_px = skull02_min_px.get(int(py_b // 5) * 5, 1911.0)
                    if px_b < sk_px - bracket_margin_px:
                        hit_br = True
                        break
            if hit_br:
                pruned_bracket_locks[0] += 1
                return False

        v_base = len(verts)
        for k in range(segs_l + 1):
            t = k / float(segs_l)
            c_pt = centers[k]
            ln = local_nrms[k]
            lf = local_fades[k]
            if k == 0:
                seg_t = (centers[1] - centers[0])
            elif k == segs_l:
                seg_t = (centers[segs_l] - centers[segs_l - 1])
            else:
                seg_t = (centers[k + 1] - centers[k - 1])
            if seg_t.length > 1e-6:
                seg_t.normalize()
            else:
                seg_t = tang

            # Ribbon width ALWAYS lies flat/tangent to local skull normal -> ZERO perpendicular knife blades!
            side_v = ln.cross(seg_t)
            if side_v.length < 1e-5:
                side_v = bitang
            else:
                side_v.normalize()
            out_v = seg_t.cross(side_v).normalized()
            if out_v.dot(ln) < 0.0:
                out_v = -out_v

            sin_t = math.sin(math.pi * t)
            if is_hairline_wisp:
                # Fine feathered downhill taper: widest near anchored root, tapering to needle filament on skin!
                w_prof = (0.12 + 0.88 * (sin_t ** 0.72)) * (1.0 - 0.82 * sstep_f(t, 0.52, 1.0))
            else:
                # Taper cleanly through both ends + extra final-28% narrowing so ZERO square/V ends protrude!
                w_prof = (0.02 + 0.98 * (sin_t ** 1.02)) * (1.0 - 0.44 * sstep_f(t, 0.70, 1.0)) * (0.15 + 0.85 * lf)
            half_w = 0.5 * width * w_prof
            dome = dome_h * (0.14 + 0.86 * sin_t) * lf

            pL = c_pt - side_v * half_w
            pC = c_pt + out_v * dome
            pR = c_pt + side_v * half_w

            verts.extend([(pL.x, pL.y, pL.z), (pC.x, pC.y, pC.z), (pR.x, pR.y, pR.z)])
            uvs.extend([(u0, t), (u_mid, t), (u1, t)])

            crest = sin_t ** 1.1
            if t < 0.5:
                w0 = t * 2.0
                c_here = (
                    root_rgb[0] * (1.0 - w0) + mid_rgb[0] * w0,
                    root_rgb[1] * (1.0 - w0) + mid_rgb[1] * w0,
                    root_rgb[2] * (1.0 - w0) + mid_rgb[2] * w0,
                )
            else:
                w1 = (t - 0.5) * 2.0
                c_here = (
                    mid_rgb[0] * (1.0 - w1) + tip_rgb[0] * w1,
                    mid_rgb[1] * (1.0 - w1) + tip_rgb[1] * w1,
                    mid_rgb[2] * (1.0 - w1) + tip_rgb[2] * w1,
                )
            c_edge = (c_here[0] * (0.78 + 0.10 * crest), c_here[1] * (0.78 + 0.10 * crest), c_here[2] * (0.78 + 0.10 * crest), 1.0)
            c_mid = (c_here[0] * (1.04 + 0.08 * crest), c_here[1] * (1.02 + 0.06 * crest), c_here[2] * (0.98 + 0.04 * crest), 1.0)
            colors.extend([c_edge, c_mid, c_edge])

        for k in range(segs_l):
            i0 = v_base + 3 * k
            faces.append((i0, i0 + 1, i0 + 4, i0 + 3))
            faces.append((i0 + 1, i0 + 2, i0 + 5, i0 + 4))
        return True

    # --- Layer 2: Stratified Geodesic Cohesive Curls + Longer Continuous S-Wave Groups ---
    # Stratified blue-noise placement eliminates rear 50-100 px flat root patches with ZERO density increase!
    core_v, core_uv, core_f, core_c = [], [], [], []
    placed_under, placed_outer, placed_swave = [], [], []

    # 2A. Stratified under-curl geodesic base (250 broad soft locks covering crown, sides & ENTIRE back occiput!)
    n_under = 250
    for _ in range(n_under):
        p0, nrm, dens = sample_stratified(interior_faces, int_cdf, placed_under, n_cand=14)
        y_w = p0.z + NECK_Y
        crown_t = sstep_f(y_w, y_top - 0.090, y_top - 0.022)
        nape_t = sstep_f(hc_x - 0.015 - p0.x, 0.0, 0.055) * (1.0 - crown_t)
        edge_taper = 0.45 + 0.55 * sstep_f(dens, 0.30, 0.85)

        tang = coherent_growth_tangent(p0, nrm, jitter=0.22)
        bitang = nrm.cross(tang).normalized()

        width = rng.uniform(0.0105, 0.0148) * (0.84 + 0.16 * crown_t) * (0.72 + 0.28 * edge_taper)
        length = rng.uniform(0.028, 0.042) * (0.76 + 0.24 * crown_t)
        arch_h = (rng.uniform(0.0018, 0.0034) * (1.0 - 0.30 * nape_t) + crown_t * rng.uniform(0.0010, 0.0022)) * edge_taper
        tuck_in = 0.0030
        curl_amp = rng.uniform(0.0046, 0.0088) * (1.0 if rng.random() < 0.5 else -1.0)
        v_s = rng.uniform(0.68, 0.90)
        append_smooth_swept_curl(
            core_v, core_uv, core_f, core_c,
            p0, nrm, tang, bitang,
            length, width, arch_h, tuck_in, curl_amp, rng.uniform(0.90, 1.35), rng.uniform(0, 6.28),
            col_idx=rng.choice([0, 1, 2]),
            root_rgb=(0.52 * v_s, 0.48 * v_s, 0.44 * v_s),
            mid_rgb=(0.88 * v_s, 0.84 * v_s, 0.80 * v_s),
            tip_rgb=(0.64 * v_s, 0.60 * v_s, 0.56 * v_s),
            segs_l=12, dome_h=0.0012, root_sink=0.0028,
        )

    # 2B. Stratified Outer Geodesic Interlocking Curls (330 locks, tighter silhouette arch!)
    n_outer = 330
    for _ in range(n_outer):
        p0, nrm, dens = sample_stratified(interior_faces, int_cdf, placed_outer, n_cand=14)
        x_w, y_w, z_w = p0.x, p0.z + NECK_Y, -p0.y
        crown_t = sstep_f(y_w, y_top - 0.088, y_top - 0.020)
        front_edge = sstep_f(x_w, hc_x + 0.036, hc_x + 0.080) * (1.0 - sstep_f(y_w, y_top - 0.034, y_top - 0.012))
        nape_t = sstep_f(hc_x - 0.015 - x_w, 0.0, 0.055) * (1.0 - crown_t)
        edge_taper = 0.42 + 0.58 * sstep_f(dens, 0.30, 0.85)

        tang = coherent_growth_tangent(p0, nrm, jitter=0.22 if crown_t > 0.4 else 0.18)
        bitang = nrm.cross(tang).normalized()

        width = rng.uniform(0.0058, 0.0098) * (0.84 + 0.16 * crown_t) * (1.0 - 0.18 * nape_t) * (0.68 + 0.32 * edge_taper)
        length = rng.uniform(0.024, 0.038) * (0.74 + 0.26 * crown_t) * (1.0 - 0.26 * front_edge) * (0.72 + 0.28 * edge_taper)
        side_arch = rng.uniform(0.0016, 0.0032) * (1.0 - 0.30 * nape_t)
        crown_arch = rng.uniform(0.0026, 0.0044)
        arch_h = (side_arch * (1.0 - crown_t) + crown_arch * crown_t) * (1.0 - 0.50 * front_edge) * edge_taper
        tuck_in = 0.0034
        curl_amp = rng.uniform(0.0044, 0.0082) * (1.0 if rng.random() < 0.5 else -1.0) * (0.65 + 0.35 * edge_taper) * (1.0 - 0.28 * front_edge)

        v_s = rng.uniform(0.80, 1.08)
        append_smooth_swept_curl(
            core_v, core_uv, core_f, core_c,
            p0, nrm, tang, bitang,
            length, width, arch_h, tuck_in, curl_amp, rng.uniform(0.95, 1.40), rng.uniform(0, 6.28),
            col_idx=rng.choice([0, 1, 2, 3, 4]),
            root_rgb=(0.54 * v_s, 0.50 * v_s, 0.46 * v_s),
            mid_rgb=(1.04 * v_s, 0.98 * v_s, 0.92 * v_s),
            tip_rgb=(0.72 * v_s, 0.68 * v_s, 0.64 * v_s),
            segs_l=14, dome_h=0.0012 * (0.75 + 0.25 * crown_t), root_sink=0.0030,
        )

    # 2C. Stratified Longer Continuous Geodesic S-Wave Groups Across Crown, Temples & Back Occiput (290 locks!)
    s_group_faces, s_group_w = [], []
    for vs, f_nrm, dens in interior_faces:
        c_pos = sum((v.co for v in vs), Vector()) / len(vs)
        x_w, y_w, z_w = c_pos.x, c_pos.z + NECK_Y, -c_pos.y
        if dens > 0.36:
            is_back_occ = x_w < hc_x - 0.002 and 0.715 < y_w < 0.842
            is_crown_top = y_w > y_top - 0.085
            w_mul = 2.6 if is_back_occ else (1.5 if is_crown_top else 1.0)
            s_group_faces.append((vs, f_nrm, dens))
            s_group_w.append(w_mul)
    s_cdf = np.cumsum([w / sum(s_group_w) for w in s_group_w])
    for _ in range(290):
        p0, nrm, dens = sample_stratified(s_group_faces, s_cdf, placed_swave, n_cand=16)
        x_w, y_w = p0.x, p0.z + NECK_Y
        crown_t = sstep_f(y_w, y_top - 0.085, y_top - 0.025)
        front_edge = sstep_f(x_w, hc_x + 0.042, hc_x + 0.082) * (1.0 - sstep_f(y_w, y_top - 0.032, y_top - 0.010))
        edge_taper = 0.48 + 0.52 * sstep_f(dens, 0.36, 0.85)
        tang = coherent_growth_tangent(p0, nrm, jitter=0.18)
        bitang = nrm.cross(tang).normalized()
        # Flowing 42-60 mm geodesic S-waves hugging curved skull/occiput with clamped lift (ZERO rim wings!)
        width = rng.uniform(0.0068, 0.0106) * (0.85 + 0.15 * crown_t) * (0.72 + 0.28 * edge_taper)
        length = rng.uniform(0.042, 0.060) * (0.80 + 0.20 * crown_t) * (1.0 - 0.30 * front_edge)
        arch_h = (rng.uniform(0.0020, 0.0036) * (1.0 - crown_t) + rng.uniform(0.0028, 0.0046) * crown_t) * (1.0 - 0.48 * front_edge) * edge_taper
        tuck_in = 0.0036
        curl_amp = rng.uniform(0.0068, 0.0118) * (1.0 if rng.random() < 0.5 else -1.0)
        v_s = rng.uniform(0.84, 1.12)
        append_smooth_swept_curl(
            core_v, core_uv, core_f, core_c,
            p0, nrm, tang, bitang,
            length, width, arch_h, tuck_in, curl_amp, rng.uniform(1.45, 2.00), rng.uniform(0, 6.28),
            col_idx=rng.choice([0, 1, 2, 3, 4]),
            root_rgb=(0.54 * v_s, 0.50 * v_s, 0.46 * v_s),
            mid_rgb=(1.08 * v_s, 1.00 * v_s, 0.94 * v_s),
            tip_rgb=(0.74 * v_s, 0.70 * v_s, 0.64 * v_s),
            segs_l=18, dome_h=0.0013, root_sink=0.0032,
        )

    # 2D. Targeted Rear-Occiput Bridge Pass (30 locks ONLY over mid-upper rear occiput panel gaps!)
    rear_faces, rear_w = [], []
    for vs, f_nrm, dens in interior_faces:
        c_pos = sum((v.co for v in vs), Vector()) / len(vs)
        x_w, y_w, z_w = c_pos.x, c_pos.z + NECK_Y, -c_pos.y
        if dens > 0.42 and x_w < hc_x - 0.010 and 0.740 < y_w < 0.838 and abs(z_w) < 0.072:
            rear_faces.append((vs, f_nrm, dens))
            rear_w.append(1.0)
    if rear_faces:
        rear_cdf = np.cumsum([w / sum(rear_w) for w in rear_w])
        placed_rear = placed_swave + placed_outer
        for _ in range(30):
            p0, nrm, dens = sample_stratified(rear_faces, rear_cdf, placed_rear, n_cand=22)
            tang = coherent_growth_tangent(p0, nrm, jitter=0.22)
            bitang = nrm.cross(tang).normalized()
            width = rng.uniform(0.0085, 0.0125)
            length = rng.uniform(0.036, 0.052)
            arch_h = rng.uniform(0.0018, 0.0032)
            curl_amp = rng.uniform(0.0055, 0.0095) * (1.0 if rng.random() < 0.5 else -1.0)
            v_s = rng.uniform(0.80, 1.06)
            append_smooth_swept_curl(
                core_v, core_uv, core_f, core_c,
                p0, nrm, tang, bitang,
                length, width, arch_h, 0.0034, curl_amp, rng.uniform(1.20, 1.75), rng.uniform(0, 6.28),
                col_idx=rng.choice([0, 1, 2, 3]),
                root_rgb=(0.54 * v_s, 0.50 * v_s, 0.46 * v_s),
                mid_rgb=(1.02 * v_s, 0.96 * v_s, 0.90 * v_s),
                tip_rgb=(0.72 * v_s, 0.68 * v_s, 0.64 * v_s),
                segs_l=14, dome_h=0.0012, root_sink=0.0030,
            )

    # 2E. Exact Back-Projected Pocket Bridge Locks (Astra's 10 verified Tramped coordinates!)
    #     Places 2 staggered curved locks per target whose visible middles cross each pocket cleanly,
    #     roots anchored a half-lock upstream on cap_bvh with staggered width/flow and clear loft!
    astra_targets_mm = [
        # Rear smooth strip y ~ 806
        (-72.8, 807.0, 25.8),
        (-66.0, 806.0, 40.0),
        (-59.0, 806.0, 52.0),
        (-46.0, 805.0, 63.0),
        (-45.0, 796.0, 65.0),
        # Rear lower-right hole
        (-39.0, 765.0, 69.0),
        (-44.5, 758.0, 65.0),
        # Rear lower-center pocket
        (-66.0, 744.0, 38.0),
        # Front smooth pockets (x2000 y521 & x2295 y465)
        (55.0, 807.0, 73.0),
        (110.0, 821.0, 5.0),
    ]
    bridged_ok = 0
    for ti, (tx_mm, ty_mm, tz_mm) in enumerate(astra_targets_mm):
        t_bl = Vector((tx_mm * 0.001, -tz_mm * 0.001, ty_mm * 0.001 - NECK_Y))
        t_loc, t_nrm, _, _ = cap_bvh.find_nearest(t_bl)
        if t_loc is None:
            continue
        t_nrm = t_nrm.normalized()
        for copy_i in range(2):
            base_tang = coherent_growth_tangent(t_loc, t_nrm, jitter=0.32)
            # Rotate second overlapping lock slightly (~±28 deg) for staggered woven flow across the pocket!
            side_b = t_nrm.cross(base_tang).normalized()
            ang_off = (0.38 if copy_i == 0 else -0.42) + rng.uniform(-0.14, 0.14)
            tang = (base_tang * math.cos(ang_off) + side_b * math.sin(ang_off)).normalized()
            length = rng.uniform(0.036, 0.048)
            width = rng.uniform(0.0095, 0.0135)
            # Walk half a lock upstream geodesically along cap_bvh so the visible middle (t~0.5) crosses t_loc!
            up_p = t_loc.copy()
            up_n = t_nrm.copy()
            up_t = -tang
            half_steps = 6
            step_u = (0.46 * length) / float(half_steps)
            for _ in range(half_steps):
                uloc, ufn, _, _ = cap_bvh.find_nearest(up_p + up_t * step_u)
                if uloc is None:
                    break
                un = ufn.normalized()
                if un.dot(up_n) < 0.0:
                    un = -un
                sv = uloc - up_p
                sv = sv - un * sv.dot(un)
                if sv.length > 1e-5:
                    up_t = sv.normalized()
                up_p = uloc
                up_n = un
            # Forward tangent from upstream root aimed straight back through t_loc!
            fwd_v = (t_loc - up_p)
            fwd_v = fwd_v - up_n * fwd_v.dot(up_n)
            if fwd_v.length > 1e-5:
                fwd_t = fwd_v.normalized()
            else:
                fwd_t = tang
            fwd_b = up_n.cross(fwd_t).normalized()
            is_near_sil = ti in (5, 6)
            if is_near_sil:
                # Hug cap tightly behind the ear so the rear hole fills cleanly WITHOUT overhanging `02`'s sky bracket!
                width = rng.uniform(0.0085, 0.0110)
                length = rng.uniform(0.026, 0.034)
                arch_h = rng.uniform(0.0008, 0.0014)
                dome_h_b = 0.0005
                root_sink_b = 0.0012
                tuck_b = 0.0014
                # Sweep inward/downward toward lower-center nape so vertices stay flush against cap/skull!
                aim_dir = Vector((-0.65, 0.35, -0.68))
                fwd_t = (aim_dir - up_n * aim_dir.dot(up_n)).normalized()
                fwd_b = up_n.cross(fwd_t).normalized()
                up_p = t_loc - fwd_t * (0.42 * length)
                uloc, ufn, _, _ = cap_bvh.find_nearest(up_p)
                if uloc is not None:
                    up_p, up_n = uloc, ufn.normalized()
                    fwd_t = (t_loc - up_p)
                    fwd_t = (fwd_t - up_n * fwd_t.dot(up_n)).normalized()
                    fwd_b = up_n.cross(fwd_t).normalized()
            else:
                arch_h = rng.uniform(0.0028, 0.0040)
                dome_h_b = 0.0014
                root_sink_b = 0.0022
                tuck_b = 0.0028
            curl_amp = rng.uniform(0.0038 if is_near_sil else 0.0050, 0.0060 if is_near_sil else 0.0082) * (1.0 if copy_i == 0 else -1.0)
            v_s = rng.uniform(0.84, 1.08)
            ok = append_smooth_swept_curl(
                core_v, core_uv, core_f, core_c,
                up_p, up_n, fwd_t, fwd_b,
                length, width, arch_h, tuck_b, curl_amp, rng.uniform(1.05, 1.45), rng.uniform(0, 6.28),
                col_idx=rng.choice([0, 1, 2, 3, 4]),
                root_rgb=(0.54 * v_s, 0.50 * v_s, 0.46 * v_s),
                mid_rgb=(1.04 * v_s, 0.98 * v_s, 0.92 * v_s),
                tip_rgb=(0.74 * v_s, 0.70 * v_s, 0.64 * v_s),
                segs_l=14, dome_h=dome_h_b, root_sink=root_sink_b, skip_stall_drop=True,
                bracket_margin_px=11.0 if is_near_sil else 5.0,
            )
            if ok:
                bridged_ok += 1
    print(f"Targeted pocket bridges placed: {bridged_ok}/20; pruned above-ear bracket locks: {pruned_bracket_locks[0]}")

    # --- Layer 3A/3B: Ultra-Fine Low-Alpha Skin-Visible Hairline Wisps (`MHRV3Hairline`) ---
    # Width strictly 1.1-2.3 mm, anchored INSIDE dense hair mass and sweeping gently DOWNHILL
    # into the silhouette -> ZERO V-blades, ZERO detached temple leaves, ZERO above-ear tabs, ZERO neck loops/fangs!
    hl_v, hl_uv, hl_f, hl_c = [], [], [], []

    # 3A. Forehead & Temple Soft Tapered Hairline Wisps (130 locks, 1.1-2.0 mm wide, col 7 feathered only!)
    n_baby = 130
    for _ in range(n_baby):
        fi = min(int(np.searchsorted(brd_cdf, rng.random())), len(border_faces) - 1)
        vs, f_nrm, dens = border_faces[fi]
        if dens < 0.36:
            continue
        r1, r2 = rng.random(), rng.random()
        if r1 + r2 > 1.0:
            r1, r2 = 1.0 - r1, 1.0 - r2
        p0 = vs[0].co * (1.0 - r1 - r2) + vs[1].co * r1 + vs[2].co * r2
        nrm = f_nrm.normalized()
        x_w, y_w, z_w = p0.x, p0.z + NECK_Y, -p0.y
        if ear_buffer(x_w, y_w, z_w) > 0.04 or x_w < hc_x - 0.008:
            continue
        sloc, sfn, _, _ = skull_bvh.find_nearest(p0)
        if sloc is None:
            continue
        sn = sfn.normalized()
        if sn.dot(nrm) < 0.0:
            sn = -sn
        side_sign = 1.0 if z_w >= 0.0 else -1.0
        is_temple = sstep_f(abs(z_w), 0.044, 0.062)
        forehead_dir = Vector((-0.18, -0.90 * side_sign, -0.26))
        temple_dir = Vector((-0.82, -0.14 * side_sign, -0.48))
        sweep = forehead_dir * (1.0 - is_temple) + temple_dir * is_temple
        sweep += Vector((rng.gauss(0, 0.12), rng.gauss(0, 0.12), rng.gauss(0, 0.08)))
        tang = sweep - sn * sweep.dot(sn)
        if tang.length < 1e-5:
            continue
        tang.normalize()
        bitang = sn.cross(tang).normalized()
        # Anchor root 4-6 mm BACK inside dense hair so ONLY 3-5 mm of soft filament peeks out (never detached!)
        p_start = sloc - tang * rng.uniform(0.0040, 0.0062)
        sloc2, sfn2, _, _ = skull_bvh.find_nearest(p_start)
        if sloc2 is not None:
            p_start = sloc2
            sn = sfn2.normalized()
            if sn.dot(nrm) < 0.0:
                sn = -sn
        width = rng.uniform(0.0011, 0.0020)
        length = rng.uniform(0.0075, 0.0115)
        v_s = rng.uniform(0.76, 0.96)
        append_smooth_swept_curl(
            hl_v, hl_uv, hl_f, hl_c,
            p_start, sn, tang, bitang,
            length, width, rng.uniform(0.00025, 0.00060), 0.0006,
            rng.uniform(0.0003, 0.0009) * (1.0 if rng.random() < 0.5 else -1.0),
            rng.uniform(0.30, 0.58), rng.uniform(0, 6.28),
            col_idx=7,
            root_rgb=(0.62 * v_s, 0.58 * v_s, 0.54 * v_s),
            mid_rgb=(0.82 * v_s, 0.76 * v_s, 0.70 * v_s),
            tip_rgb=(0.62 * v_s, 0.58 * v_s, 0.54 * v_s),
            segs_l=8, dome_h=0.0002, root_sink=0.0002, use_skull_bvh=True, is_hairline_wisp=True,
        )

    # 3B. Nape Soft Straight/Tapered Downhill Hairline Wisps (150 locks, 1.2-2.2 mm wide -> ZERO loops or behind-ear fangs!)
    if nape_cdf is not None:
        for _ in range(150):
            fi = min(int(np.searchsorted(nape_cdf, rng.random())), len(nape_border_faces) - 1)
            vs, f_nrm, dens = nape_border_faces[fi]
            if dens < 0.34:
                continue
            r1, r2 = rng.random(), rng.random()
            if r1 + r2 > 1.0:
                r1, r2 = 1.0 - r1, 1.0 - r2
            p0 = vs[0].co * (1.0 - r1 - r2) + vs[1].co * r1 + vs[2].co * r2
            nrm = f_nrm.normalized()
            x_w, y_w, z_w = p0.x, p0.z + NECK_Y, -p0.y
            # Stay strictly clear of the behind-ear tuck-reverse crease!
            if ear_buffer(x_w, y_w, z_w) > 0.04 or (abs(z_w) > 0.044 and x_w > -0.036):
                continue
            sloc, sfn, _, _ = skull_bvh.find_nearest(p0)
            if sloc is None:
                continue
            sn = sfn.normalized()
            if sn.dot(nrm) < 0.0:
                sn = -sn
            down_neck = Vector((0.0, 0.14 * (-1.0 if z_w >= 0 else 1.0) + rng.gauss(0, 0.14), -0.96))
            tang = down_neck - sn * down_neck.dot(sn)
            if tang.length < 1e-5:
                tang = Vector((0.0, 0.0, -1.0))
            tang.normalize()
            bitang = sn.cross(tang).normalized()
            p_start = sloc - tang * rng.uniform(0.0055, 0.0090)
            sloc2, sfn2, _, _ = skull_bvh.find_nearest(p_start)
            if sloc2 is not None:
                p_start = sloc2
                sn = sfn2.normalized()
                if sn.dot(nrm) < 0.0:
                    sn = -sn
            width = rng.uniform(0.0012, 0.0022)
            length = rng.uniform(0.009, 0.014)
            v_s = rng.uniform(0.76, 0.98)
            append_smooth_swept_curl(
                hl_v, hl_uv, hl_f, hl_c,
                p_start, sn, tang, bitang,
                length, width, rng.uniform(0.0002, 0.00055), 0.0006,
                rng.uniform(0.0002, 0.0007) * (1.0 if rng.random() < 0.5 else -1.0),
                rng.uniform(0.28, 0.52), rng.uniform(0, 6.28),
                col_idx=7,
                root_rgb=(0.60 * v_s, 0.56 * v_s, 0.52 * v_s),
                mid_rgb=(0.82 * v_s, 0.76 * v_s, 0.70 * v_s),
                tip_rgb=(0.64 * v_s, 0.60 * v_s, 0.56 * v_s),
                segs_l=8, dome_h=0.0002, root_sink=0.0002, use_skull_bvh=True, is_hairline_wisp=True,
            )

    # --- Layer 3C: Fine Tapered Geodesic Silhouette Fibers (`MHRV3HairWisps`, 180 locks, NO overhead arches!) ---
    wisp_v, wisp_uv, wisp_f, wisp_c = [], [], [], []
    placed_wisps = []
    n_wisps = 180
    for _ in range(n_wisps):
        p0, nrm, dens = sample_stratified(interior_faces, int_cdf, placed_wisps, n_cand=10)
        y_w = p0.z + NECK_Y
        crown_t = sstep_f(y_w, y_top - 0.088, y_top - 0.022)
        edge_taper = 0.45 + 0.55 * sstep_f(dens, 0.30, 0.85)
        tang = coherent_growth_tangent(p0, nrm, jitter=0.26)
        bitang = nrm.cross(tang).normalized()
        width = rng.uniform(0.0028, 0.0052) * (0.72 + 0.28 * edge_taper)
        length = rng.uniform(0.020, 0.034) * (0.75 + 0.25 * crown_t) * (0.75 + 0.25 * edge_taper)
        # Tightly clamped arch height (max ~3.8 mm on crown -> ZERO rogue overhead sky arches!)
        arch_h = (rng.uniform(0.0014, 0.0028) * (1.0 - crown_t) + rng.uniform(0.0022, 0.0038) * crown_t) * edge_taper
        v_s = rng.uniform(0.86, 1.14)
        append_smooth_swept_curl(
            wisp_v, wisp_uv, wisp_f, wisp_c,
            p0, nrm, tang, bitang,
            length, width, arch_h, 0.0034, rng.uniform(0.0040, 0.0076) * (1.0 if rng.random() < 0.5 else -1.0),
            rng.uniform(0.90, 1.35), rng.uniform(0, 6.28),
            col_idx=rng.choice([5, 6]),
            root_rgb=(0.56 * v_s, 0.52 * v_s, 0.48 * v_s),
            mid_rgb=(1.08 * v_s, 1.00 * v_s, 0.94 * v_s),
            tip_rgb=(0.76 * v_s, 0.72 * v_s, 0.66 * v_s),
            segs_l=12, dome_h=0.0008, root_sink=0.0028,
        )

    # --- Rev 11 Frozen-R10 Localized Post-Passes (Independent RNG: ZERO regeneration of solved R10 crown!) ---
    rng_r11 = random.Random(20270101)

    # Post-Pass 1: Prune ONLY the exact rogue silhouette locks in `oppositeEar`
    # (blunt tab x1869-1887 y508-540, small loop x1881-1885 y575-586, downward ear strand x2415-2424 y670-708)
    opp_eye = Vector((0.91, 0.733, -0.43))
    opp_tgt = Vector((0.01, 0.683, 0.0))
    opp_fwd = (opp_tgt - opp_eye).normalized()
    opp_right = opp_fwd.cross(Vector((0.0, 1.0, 0.0))).normalized()
    opp_up = opp_right.cross(opp_fwd).normalized()
    opp_fy = (1572.0 * 0.5) / math.tan(math.radians(28.0) * 0.5)
    opp_cx, opp_cy = 2161.0, 934.0

    def proj_opp_bl(p_bl):
        p_tr = Vector((p_bl[0], p_bl[2] + NECK_Y, -p_bl[1]))
        d = p_tr - opp_eye
        z = d.dot(opp_fwd)
        if z <= 0.01:
            return 9999.0, 9999.0
        return opp_cx + (d.dot(opp_right) / z) * opp_fy, opp_cy - (d.dot(opp_up) / z) * opp_fy

    def prune_oppear_faces(verts_list, faces_list):
        nv = len(verts_list)
        adj = [[] for _ in range(nv)]
        for f in faces_list:
            for a in f:
                for b in f:
                    if a != b:
                        adj[a].append(b)
        seen = [False] * nv
        bad_verts = set()
        pruned_n = 0
        for i in range(nv):
            if seen[i]:
                continue
            comp = []
            stk = [i]
            seen[i] = True
            while stk:
                u = stk.pop()
                comp.append(u)
                for nb in adj[u]:
                    if not seen[nb]:
                        seen[nb] = True
                        stk.append(nb)
            is_bad = False
            for vi in comp:
                px, py = proj_opp_bl(verts_list[vi])
                if (
                    (1862.0 <= px <= 1883.5 and 506.0 <= py <= 541.0)
                    or (1874.0 <= px <= 1883.5 and 573.0 <= py <= 588.0)
                    or (2415.5 <= px <= 2434.0 and 668.0 <= py <= 710.0)
                ):
                    is_bad = True
                    break
            if is_bad:
                bad_verts.update(comp)
                pruned_n += 1
        kept_faces = [f for f in faces_list if not any(vi in bad_verts for vi in f)]
        return kept_faces, pruned_n

    core_f, pr_core = prune_oppear_faces(core_v, core_f)
    wisp_f, pr_wisp = prune_oppear_faces(wisp_v, wisp_f)
    hl_f, pr_hl = prune_oppear_faces(hl_v, hl_f)
    print(f"Rev11 oppositeEar rogue locks pruned: core={pr_core}, wisps={pr_wisp}, hairline={pr_hl}")

    # Post-Pass 2: Short, curled, tangential bridges (1-2 mm visible loft) over Astra's 9 nape coordinates,
    # keeping `02` far silhouette strictly clean (clamping any vertex left of skull02_min_px - 3.0 inward!)
    cam02_right_bl = Vector((cam02_right.x, -cam02_right.z, cam02_right.y)).normalized()

    def clamp_pt_inside_cam02_sil(pt_bl, margin_px=3.0):
        px, py = proj_cam02_bl(pt_bl)
        if 624.0 <= py <= 716.0:
            sk_px = skull02_min_px.get(int(py // 5) * 5, 1911.0)
            target_px = sk_px - margin_px
            if px < target_px:
                p_tr = Vector((pt_bl.x, pt_bl.z + NECK_Y, -pt_bl.y))
                depth = max(0.25, (p_tr - cam02_eye).dot(cam02_fwd))
                shift_m = ((target_px - px) / cam02_fy) * depth + 0.0004
                return pt_bl + cam02_right_bl * shift_m
        return pt_bl

    nape_r11_targets_mm = [
        # Lower behind-ear dark bed (x2248-2329 y575-672)
        (-49.8, 769.4, 60.9),
        (-43.7, 770.3, 65.8),
        (-38.2, 776.1, 70.0),
        (-35.1, 767.5, 71.7),
        (-32.9, 786.0, 72.9),
        (-44.3, 764.2, 65.1),
        (-49.7, 780.1, 61.7),
        # Upper-right nape dark pocket (x2318-2341 y430-469)
        (-23.8, 818.8, 70.0),
        (-24.6, 823.9, 67.9),
    ]
    nape_r11_added = 0
    for ti, (tx_mm, ty_mm, tz_mm) in enumerate(nape_r11_targets_mm):
        t_bl = Vector((tx_mm * 0.001, -tz_mm * 0.001, ty_mm * 0.001 - NECK_Y))
        t_loc, t_nrm, _, _ = cap_bvh.find_nearest(t_bl)
        if t_loc is None:
            continue
        t_nrm = t_nrm.normalized()
        is_behind_ear = ti < 7
        for ci in range(2):
            # Tangential flow sweeping gently downward/back across the nape pocket
            raw_dir = Vector((-0.52 + rng_r11.gauss(0, 0.22), 0.30 * (-1.0 if ci == 0 else 1.0) + rng_r11.gauss(0, 0.20), -0.78 + rng_r11.gauss(0, 0.16)))
            tang = raw_dir - t_nrm * raw_dir.dot(t_nrm)
            if tang.length < 1e-5:
                tang = Vector((0.0, 0.0, -1.0))
            tang.normalize()
            length = rng_r11.uniform(0.022, 0.030) if is_behind_ear else rng_r11.uniform(0.028, 0.038)
            width = rng_r11.uniform(0.0082, 0.0112)
            # Walk half a lock upstream along cap_bvh so the visible middle (t=0.5) crosses t_loc!
            up_p = t_loc.copy()
            up_n = t_nrm.copy()
            up_t = -tang
            for _ in range(5):
                uloc, ufn, _, _ = cap_bvh.find_nearest(up_p + up_t * (0.48 * length / 5.0))
                if uloc is None:
                    break
                un = ufn.normalized()
                if un.dot(up_n) < 0.0:
                    un = -un
                sv = uloc - up_p
                sv = sv - un * sv.dot(un)
                if sv.length > 1e-5:
                    up_t = sv.normalized()
                up_p, up_n = uloc, un
            fwd_t = t_loc - up_p
            fwd_t = fwd_t - up_n * fwd_t.dot(up_n)
            fwd_t = fwd_t.normalized() if fwd_t.length > 1e-5 else tang
            fwd_b = up_n.cross(fwd_t).normalized()

            # Build short curled tangential bridge directly with 1.3-2.0 mm middle loft + cam02 silhouette clamp!
            segs_b = 12
            ds_b = length / float(segs_b)
            arch_b = rng_r11.uniform(0.0014, 0.0021) if is_behind_ear else rng_r11.uniform(0.0018, 0.0028)
            curl_amp_b = rng_r11.uniform(0.0034, 0.0056) * (1.0 if ci == 0 else -1.0)
            curl_turns_b = rng_r11.uniform(1.05, 1.45)
            curl_phase_b = rng_r11.uniform(0.0, 6.28)
            col_b = rng_r11.choice([0, 1, 2, 3, 4])
            u0_b = col_b / float(NUM_HAIR_COLS) + 0.003
            u1_b = (col_b + 1) / float(NUM_HAIR_COLS) - 0.003
            if rng_r11.random() < 0.5:
                u0_b, u1_b = u1_b, u0_b
            u_mid_b = 0.5 * (u0_b + u1_b)

            ctrs_b, nrms_b = [], []
            cp, ct, cn = up_p.copy(), fwd_t.copy(), up_n.copy()
            for k in range(segs_b + 1):
                t = k / float(segs_b)
                sin_t = math.sin(math.pi * t)
                if k > 0:
                    steer = (curl_amp_b / max(length, 0.01)) * 3.4 * math.cos(math.pi * (0.20 + curl_turns_b * t) + curl_phase_b)
                    cb = cn.cross(ct)
                    cb = cb.normalized() if cb.length > 1e-5 else fwd_b
                    raw_n = cp + (ct + cb * steer).normalized() * ds_b
                    loc, fn, _, _ = cap_bvh.find_nearest(raw_n)
                    if loc is not None:
                        nn = fn.normalized()
                        if nn.dot(cn) < 0.0:
                            nn = -nn
                        cn = (cn * 0.45 + nn * 0.55).normalized()
                        sv = loc - cp
                        sp = sv - cn * sv.dot(cn)
                        if sp.length > 1e-5:
                            ct = (ct * 0.55 + sp.normalized() * 0.45).normalized()
                        cp = loc
                r_bury = 0.0010 * ((1.0 - sstep_f(t, 0.0, 0.22)) ** 1.4)
                t_bury = 0.0014 * (sstep_f(t, 0.72, 1.0) ** 1.4)
                h_off = arch_b * (sin_t ** 1.0) - r_bury - t_bury
                pt = cp + cn * h_off
                if is_behind_ear:
                    pt = clamp_pt_inside_cam02_sil(pt, margin_px=2.5)
                ctrs_b.append(pt)
                nrms_b.append(cn.copy())

            vb = len(core_v)
            v_s = rng_r11.uniform(0.86, 1.08)
            r_rgb = (0.56 * v_s, 0.52 * v_s, 0.48 * v_s)
            m_rgb = (1.04 * v_s, 0.98 * v_s, 0.92 * v_s)
            t_rgb = (0.74 * v_s, 0.70 * v_s, 0.64 * v_s)
            for k in range(segs_b + 1):
                t = k / float(segs_b)
                sin_t = math.sin(math.pi * t)
                c_pt = ctrs_b[k]
                ln = nrms_b[k]
                seg_t = (ctrs_b[min(k + 1, segs_b)] - ctrs_b[max(k - 1, 0)])
                seg_t = seg_t.normalized() if seg_t.length > 1e-6 else fwd_t
                sv = ln.cross(seg_t)
                sv = sv.normalized() if sv.length > 1e-5 else fwd_b
                ov = seg_t.cross(sv).normalized()
                if ov.dot(ln) < 0.0:
                    ov = -ov
                w_prof = (0.04 + 0.96 * (sin_t ** 0.95)) * (1.0 - 0.40 * sstep_f(t, 0.72, 1.0))
                hw = 0.5 * width * w_prof
                dm = 0.0008 * (0.16 + 0.84 * sin_t)
                pL = clamp_pt_inside_cam02_sil(c_pt - sv * hw, margin_px=2.5) if is_behind_ear else (c_pt - sv * hw)
                pC = clamp_pt_inside_cam02_sil(c_pt + ov * dm, margin_px=2.5) if is_behind_ear else (c_pt + ov * dm)
                pR = clamp_pt_inside_cam02_sil(c_pt + sv * hw, margin_px=2.5) if is_behind_ear else (c_pt + sv * hw)
                core_v.extend([(pL.x, pL.y, pL.z), (pC.x, pC.y, pC.z), (pR.x, pR.y, pR.z)])
                core_uv.extend([(u0_b, t), (u_mid_b, t), (u1_b, t)])
                crest = sin_t ** 1.1
                if t < 0.5:
                    w0 = t * 2.0
                    ch = (r_rgb[0] * (1.0 - w0) + m_rgb[0] * w0, r_rgb[1] * (1.0 - w0) + m_rgb[1] * w0, r_rgb[2] * (1.0 - w0) + m_rgb[2] * w0)
                else:
                    w1 = (t - 0.5) * 2.0
                    ch = (m_rgb[0] * (1.0 - w1) + t_rgb[0] * w1, m_rgb[1] * (1.0 - w1) + t_rgb[1] * w1, m_rgb[2] * (1.0 - w1) + t_rgb[2] * w1)
                c_e = (ch[0] * (0.78 + 0.10 * crest), ch[1] * (0.78 + 0.10 * crest), ch[2] * (0.78 + 0.10 * crest), 1.0)
                c_m = (ch[0] * (1.04 + 0.08 * crest), ch[1] * (1.02 + 0.06 * crest), ch[2] * (0.98 + 0.04 * crest), 1.0)
                core_c.extend([c_e, c_m, c_e])
            for k in range(segs_b):
                i0 = vb + 3 * k
                core_f.append((i0, i0 + 1, i0 + 4, i0 + 3))
                core_f.append((i0 + 1, i0 + 2, i0 + 5, i0 + 4))
            nape_r11_added += 1

    print(f"Rev12 nape bridges added: {nape_r11_added}/18 (forehead feather batch removed per Astra)")

    def make_hair_obj(name, verts, uvs, faces, colors):
        m = bpy.data.meshes.new(name)
        m.from_pydata(verts, [], faces)
        m.update()
        m.uv_layers.new(name="UVMap")
        uv_l = m.uv_layers.active.data
        for poly in m.polygons:
            poly.use_smooth = True
            for li in poly.loop_indices:
                uv_l[li].uv = uvs[m.loops[li].vertex_index]
        vc = m.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="POINT")
        vc.data.foreach_set("color", np.asarray(colors, dtype=np.float32).ravel())
        o = bpy.data.objects.new(name, m)
        bpy.context.collection.objects.link(o)
        return o

    core_obj = make_hair_obj("MHRV3HairCore", core_v, core_uv, core_f, core_c)
    wisp_obj = make_hair_obj("MHRV3HairWisps", wisp_v, wisp_uv, wisp_f, wisp_c)
    hairline_obj = make_hair_obj("MHRV3Hairline", hl_v, hl_uv, hl_f, hl_c)

    glb_path = OUT_DIR / "mhr_v3_hair.glb"
    bpy.ops.object.select_all(action="DESELECT")
    for o in (cap_obj, core_obj, wisp_obj, hairline_obj):
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(glb_path),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="PLACEHOLDER",
    )
    print(
        f"Exported MHR-v3 cohesive curls -> {glb_path} ({glb_path.stat().st_size / 1024:.1f} KB; "
        f"core_tris={len(core_f)*2}, wisp_tris={len(wisp_f)*2}, hairline_tris={len(hl_f)*2})"
    )
    return cap_obj, core_obj, wisp_obj


# ---------------------------------------------------------------------------
# 5. Gym-Matched 4-Panel Preview + 3-Panel Neutral Clay Check for Astra
# ---------------------------------------------------------------------------

def render_astra_previews(pos_sculpt, idx, cut, cap_obj, core_obj, wisp_obj):
    scene = setup_cycles_cpu()
    scene.cycles.samples = 48
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 2
    scene.cycles.transparent_max_bounces = 16
    scene.render.film_transparent = False
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0

    # Calm gymnastics-hall neutral background (matches midtone gym luminance, zero overexposure!)
    world = bpy.data.worlds.new("AstraPreviewWorld")
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.16, 0.17, 0.19, 1.0)
    bg.inputs["Strength"].default_value = 0.72
    scene.world = world

    for ho in (cap_obj, core_obj, wisp_obj):
        ho.location = (0.0, 0.0, NECK_Y)

    vis_f = [fi for fi in range(len(idx)) if pos_sculpt[idx[fi], 1].mean() > -0.15]
    body_obj = create_mhr_mesh_object("PreviewBody", pos_sculpt, idx[vis_f], upper_chart_uv)

    arm_uv_layer = body_obj.data.uv_layers.new(name="ArmUV")
    au, av = arm_chart_uv(pos_sculpt)
    for poly in body_obj.data.polygons:
        lis = list(poly.loop_indices)
        vis = [body_obj.data.loops[li].vertex_index for li in lis]
        us = [float(au[vi]) for vi in vis]
        vs = [float(av[vi]) for vi in vis]
        if max(us) - min(us) > 0.5:
            us = [u + 1.0 if u < 0.5 else u for u in us]
        for li, u, v in zip(lis, us, vs):
            arm_uv_layer.data[li].uv = (u, v)

    v_arm = unspread_arm(pos_sculpt)
    vmasks = np.zeros((len(pos_sculpt), 4), dtype=np.float32)
    vmasks[:, 0] = smoothstep(cut[:, 2], 0.14, 0.65)
    vmasks[:, 2] = smoothstep(cut[:, 2], 0.20, 0.70) * np.exp(-((v_arm[:, 1] - 0.230) / 0.044) ** 2)
    vmasks[:, 3] = 1.0
    mcol = body_obj.data.color_attributes.new(name="BodyMasks", type="FLOAT_COLOR", domain="POINT")
    mcol.data.foreach_set("color", vmasks.ravel())

    # --- Calm Gym-Matched Studio Lighting (NO blown highlights!) ---
    def add_area_light(name, loc, target, energy, size, color):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy = energy
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        bpy.context.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        return lo

    add_area_light("KeyFront34",  (1.55, -1.20, 1.48), (0.0, 0.0, 0.64), 48.0, 1.25, (1.00, 0.96, 0.92))
    add_area_light("OverheadBank", (0.20,  0.10, 2.20), (0.0, 0.0, 0.66), 34.0, 2.00, (0.98, 0.99, 1.00))
    add_area_light("CoolFill",    (0.85,  1.45, 0.92), (0.0, 0.0, 0.64), 19.0, 1.60, (0.84, 0.91, 1.00))
    add_area_light("RimBack",    (-1.40, -0.75, 1.25), (0.0, 0.0, 0.72), 26.0, 1.05, (1.00, 0.95, 0.88))

    # --- Build Textured Living Skin Material ---
    skin_mat = bpy.data.materials.new("PreviewSkinMat")
    skin_mat.use_nodes = True
    nt = skin_mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.54
    bsdf.inputs["IOR"].default_value = 1.40
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.35
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.08
        bsdf.inputs["Coat Roughness"].default_value = 0.30
    if "Subsurface Weight" in bsdf.inputs:
        bsdf.inputs["Subsurface Weight"].default_value = 0.16
        bsdf.inputs["Subsurface Scale"].default_value = 0.008

    uv_up = nt.nodes.new("ShaderNodeUVMap"); uv_up.uv_map = "UVMap"
    uv_ar = nt.nodes.new("ShaderNodeUVMap"); uv_ar.uv_map = "ArmUV"
    attr_m = nt.nodes.new("ShaderNodeAttribute"); attr_m.attribute_name = "BodyMasks"
    sep_m = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(attr_m.outputs["Color"], sep_m.inputs["Color"])

    def load_tex_node(path, uv_node):
        tn = nt.nodes.new("ShaderNodeTexImage")
        im = bpy.data.images.load(str(path))
        im.colorspace_settings.name = "Non-Color"
        tn.image = im
        nt.links.new(uv_node.outputs["UV"], tn.inputs["Vector"])
        return tn

    t_chrom = load_tex_node(TEX_DIR / "mhr_v3_skin_chromophore.jpg", uv_up)
    t_unrm = load_tex_node(TEX_DIR / "mhr_v3_upper_normal.jpg", uv_up)
    t_aot = load_tex_node(TEX_DIR / "mhr_v3_aothick.jpg", uv_up)
    t_anrm = load_tex_node(TEX_DIR / "mhr_v3_arm_normal.jpg", uv_ar)

    sub_c = nt.nodes.new("ShaderNodeVectorMath"); sub_c.operation = "SUBTRACT"; sub_c.inputs[1].default_value = (0.5, 0.5, 0.5)
    mul_c = nt.nodes.new("ShaderNodeVectorMath"); mul_c.operation = "SCALE"; mul_c.inputs["Scale"].default_value = 1.25
    add_c = nt.nodes.new("ShaderNodeVectorMath"); add_c.operation = "ADD"; add_c.inputs[1].default_value = (1.0, 1.0, 1.0)
    nt.links.new(t_chrom.outputs["Color"], sub_c.inputs[0])
    nt.links.new(sub_c.outputs["Vector"], mul_c.inputs[0])
    nt.links.new(mul_c.outputs["Vector"], add_c.inputs[0])

    def make_mix_rgba(blend_type="MIX", fac_val=1.0):
        m = nt.nodes.new("ShaderNodeMix")
        m.data_type = "RGBA"
        m.blend_type = blend_type
        m.inputs[0].default_value = fac_val
        return m

    mix_elb = make_mix_rgba("MIX")
    mix_elb.inputs[6].default_value = (0.534, 0.236, 0.126, 1.0)
    mix_elb.inputs[7].default_value = (0.564, 0.226, 0.122, 1.0)
    nt.links.new(sep_m.outputs["Blue"], mix_elb.inputs[0])

    inv_arm = nt.nodes.new("ShaderNodeMath"); inv_arm.operation = "SUBTRACT"; inv_arm.inputs[0].default_value = 1.0
    nt.links.new(sep_m.outputs["Red"], inv_arm.inputs[1])
    mix_cm = make_mix_rgba("MULTIPLY")
    nt.links.new(inv_arm.outputs["Value"], mix_cm.inputs[0])
    nt.links.new(mix_elb.outputs[2], mix_cm.inputs[6])
    nt.links.new(add_c.outputs["Vector"], mix_cm.inputs[7])

    sep_ao = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(t_aot.outputs["Color"], sep_ao.inputs["Color"])
    ao_mix = nt.nodes.new("ShaderNodeMapRange")
    ao_mix.inputs["From Min"].default_value = 0.0; ao_mix.inputs["From Max"].default_value = 1.0
    ao_mix.inputs["To Min"].default_value = 0.62; ao_mix.inputs["To Max"].default_value = 1.0
    nt.links.new(sep_ao.outputs["Red"], ao_mix.inputs["Value"])
    mul_ao = make_mix_rgba("MULTIPLY")
    nt.links.new(inv_arm.outputs["Value"], mul_ao.inputs[0])
    nt.links.new(mix_cm.outputs[2], mul_ao.inputs[6])
    nt.links.new(ao_mix.outputs["Result"], mul_ao.inputs[7])
    nt.links.new(mul_ao.outputs[2], bsdf.inputs["Base Color"])

    mix_nrm = make_mix_rgba("MIX")
    nt.links.new(sep_m.outputs["Red"], mix_nrm.inputs[0])
    nt.links.new(t_unrm.outputs["Color"], mix_nrm.inputs[6])
    nt.links.new(t_anrm.outputs["Color"], mix_nrm.inputs[7])
    nmap = nt.nodes.new("ShaderNodeNormalMap"); nmap.inputs["Strength"].default_value = 0.80
    nt.links.new(mix_nrm.outputs[2], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    r_map = nt.nodes.new("ShaderNodeMapRange")
    r_map.inputs["From Min"].default_value = 0.15; r_map.inputs["From Max"].default_value = 0.70
    r_map.inputs["To Min"].default_value = 0.58; r_map.inputs["To Max"].default_value = 0.50
    nt.links.new(sep_ao.outputs["Blue"], r_map.inputs["Value"])
    nt.links.new(r_map.outputs["Result"], bsdf.inputs["Roughness"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    # --- Soft Espresso-Chestnut Hair Materials (ZERO white glints!) ---
    cap_mat = bpy.data.materials.new("PreviewHairCapMat")
    cap_mat.use_nodes = True
    cnt = cap_mat.node_tree; cnt.nodes.clear()
    c_out = cnt.nodes.new("ShaderNodeOutputMaterial")
    c_bsdf = cnt.nodes.new("ShaderNodeBsdfPrincipled")
    c_bsdf.inputs["Roughness"].default_value = 0.86
    if "Specular IOR Level" in c_bsdf.inputs:
        c_bsdf.inputs["Specular IOR Level"].default_value = 0.08
    c_attr = cnt.nodes.new("ShaderNodeAttribute"); c_attr.attribute_name = "Col"
    cnt.links.new(c_attr.outputs["Color"], c_bsdf.inputs["Base Color"])
    cnt.links.new(c_attr.outputs["Alpha"], c_bsdf.inputs["Alpha"])
    cnt.links.new(c_bsdf.outputs["BSDF"], c_out.inputs["Surface"])
    cap_obj.data.materials.clear()
    cap_obj.data.materials.append(cap_mat)

    def make_card_mat(name, rough_val=0.68):
        hm = bpy.data.materials.new(name)
        hm.use_nodes = True
        hnt = hm.node_tree; hnt.nodes.clear()
        h_out = hnt.nodes.new("ShaderNodeOutputMaterial")
        h_bsdf = hnt.nodes.new("ShaderNodeBsdfPrincipled")
        h_bsdf.inputs["Roughness"].default_value = rough_val
        if "Specular IOR Level" in h_bsdf.inputs:
            h_bsdf.inputs["Specular IOR Level"].default_value = 0.16
        if "Specular Tint" in h_bsdf.inputs:
            h_bsdf.inputs["Specular Tint"].default_value = (0.65, 0.42, 0.25, 1.0)
        h_alb = hnt.nodes.new("ShaderNodeTexImage")
        im_ha = bpy.data.images.load(str(HAIR_ATLAS / "hair_albedo_alpha.png"))
        im_ha.colorspace_settings.name = "sRGB"
        h_alb.image = im_ha
        h_nrm = hnt.nodes.new("ShaderNodeTexImage")
        im_hn = bpy.data.images.load(str(HAIR_ATLAS / "hair_normal.png"))
        im_hn.colorspace_settings.name = "Non-Color"
        h_nrm.image = im_hn
        h_vc = hnt.nodes.new("ShaderNodeAttribute"); h_vc.attribute_name = "Col"
        h_mul = hnt.nodes.new("ShaderNodeMix"); h_mul.data_type = "RGBA"; h_mul.blend_type = "MULTIPLY"
        h_mul.inputs[0].default_value = 1.0
        hnt.links.new(h_alb.outputs["Color"], h_mul.inputs[6])
        hnt.links.new(h_vc.outputs["Color"], h_mul.inputs[7])
        hnt.links.new(h_mul.outputs[2], h_bsdf.inputs["Base Color"])
        hnt.links.new(h_alb.outputs["Alpha"], h_bsdf.inputs["Alpha"])
        h_nm = hnt.nodes.new("ShaderNodeNormalMap"); h_nm.inputs["Strength"].default_value = 0.65
        hnt.links.new(h_nrm.outputs["Color"], h_nm.inputs["Color"])
        hnt.links.new(h_nm.outputs["Normal"], h_bsdf.inputs["Normal"])
        hnt.links.new(h_bsdf.outputs["BSDF"], h_out.inputs["Surface"])
        return hm

    core_obj.data.materials.clear()
    core_obj.data.materials.append(make_card_mat("PreviewHairCore", 0.68))
    wisp_obj.data.materials.clear()
    wisp_obj.data.materials.append(make_card_mat("PreviewHairWisps", 0.72))
    body_obj.data.materials.clear()
    body_obj.data.materials.append(skin_mat)

    cam_d = bpy.data.cameras.new("PreviewCam")
    cam_o = bpy.data.objects.new("PreviewCam", cam_d)
    bpy.context.collection.objects.link(cam_o)
    scene.camera = cam_o

    # FULL UNCROPPED CROWN in all head panels + OUTER 3/4 shoulder/arm/elbow/forearm macro!
    pw, ph = 1024, 768
    scene.render.resolution_x = pw
    scene.render.resolution_y = ph
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"

    # FULL UNCROPPED CROWN (8-10% headroom!), TRUE FRONT, FULL PROFILE (entire forehead & chin!), NAPE & ARM/ELBOW!
    views = [
        ("front",   (0.96, -0.10, 0.72), (0.01,  0.00, 0.70), 66.0),  # TL: True Front (uncropped crown, SCM/clavicles, both ears)
        ("profile", (0.03, -0.96, 0.74), (0.02, -0.02, 0.72), 68.0),  # TR: Full True Profile (uncropped crown, entire forehead & chin, ear!)
        ("nape",   (-0.92, -0.28, 0.76), (-0.01, 0.00, 0.72), 68.0),  # BL: Back/Nape 3/4 (uncropped crown, behind-ear & nape wisps)
        ("arm",     (0.46, -0.96, 0.35), (0.00, -0.29, 0.30), 60.0),  # BR: Outer 3/4 Shoulder/Deltoid/Elbow/Forearm!
    ]

    panels = []
    tmp_dir = PREVIEW_PNG.parent
    for vname, loc, tgt, lens in views:
        cam_d.lens = lens
        cam_o.location = loc
        cam_o.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        p_path = tmp_dir / f"_panel_{vname}.png"
        scene.render.filepath = str(p_path)
        bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(str(p_path))
        arr = np.array(im.pixels[:], dtype=np.float32).reshape(ph, pw, 4)[:, :, :3]
        bpy.data.images.remove(im)
        p_path.unlink(missing_ok=True)
        panels.append(arr)
        print(f"Rendered preview panel: {vname}")

    quad = np.zeros((ph * 2, pw * 2, 3), dtype=np.float32)
    quad[ph : 2 * ph, 0:pw] = panels[0]
    quad[ph : 2 * ph, pw : 2 * pw] = panels[1]
    quad[0:ph, 0:pw] = panels[2]
    quad[0:ph, pw : 2 * pw] = panels[3]
    quad[ph - 1 : ph + 1, :, :] = 0.12
    quad[:, pw - 1 : pw + 1, :] = 0.12
    save_img_np(quad, PREVIEW_PNG, fmt="PNG", is_srgb=True)
    print(f"Saved 4-panel Astra preview -> {PREVIEW_PNG}")

    # --- Companion 3-Panel Neutral Clay Check (`head-clay-check.png`) to verify ZERO mesh/UV errors! ---
    clay_mat = bpy.data.materials.new("NeutralClayMat")
    clay_mat.use_nodes = True
    c_bsdf = clay_mat.node_tree.nodes.get("Principled BSDF")
    c_bsdf.inputs["Base Color"].default_value = (0.42, 0.40, 0.38, 1.0)
    c_bsdf.inputs["Roughness"].default_value = 0.56
    body_obj.data.materials.clear()
    body_obj.data.materials.append(clay_mat)
    for ho in (cap_obj, core_obj, wisp_obj):
        ho.hide_render = True

    cw, ch = 512, 768
    scene.render.resolution_x = cw
    scene.render.resolution_y = ch
    scene.cycles.samples = 32
    clay_views = [
        ("c_front",   (0.92, -0.14, 0.69), (0.01,  0.00, 0.67), 66.0),  # True Front + SCM/clavicles
        ("c_profile", (0.03, -0.84, 0.73), (0.02, -0.02, 0.71), 74.0),  # Full Ear/Jaw/Forehead/Chin Profile
        ("c_ear",     (0.02, -0.46, 0.73), (0.00, -0.08, 0.73), 85.0),  # Macro Ear Cartilage Check!
        ("c_arm",     (0.46, -0.96, 0.35), (0.00, -0.29, 0.30), 60.0),  # Shoulder/Elbow/Forearm Check!
    ]
    c_panels = []
    for vname, loc, tgt, lens in clay_views:
        cam_d.lens = lens
        cam_o.location = loc
        cam_o.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        p_path = tmp_dir / f"_panel_{vname}.png"
        scene.render.filepath = str(p_path)
        bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(str(p_path))
        arr = np.array(im.pixels[:], dtype=np.float32).reshape(ch, cw, 4)[:, :, :3]
        bpy.data.images.remove(im)
        p_path.unlink(missing_ok=True)
        c_panels.append(arr)
    clay_strip = np.concatenate(c_panels, axis=1)
    for k in range(1, len(c_panels)):
        clay_strip[:, k * cw - 1 : k * cw + 1, :] = 0.12
    clay_path = PREVIEW_PNG.parent / "head-clay-check.png"
    save_img_np(clay_strip, clay_path, fmt="PNG", is_srgb=True)
    print(f"Saved 4-panel neutral clay check -> {clay_path}")


def main():
    hair_only = "--hair-only" in argv
    bpy.ops.wm.read_factory_settings(use_empty=True)
    pos, idx, cut = unpack_ath5(MALE_BIN)

    pos_sculpt, delta = sculpt_upper_mhr_v3(pos, idx, cut)
    if not hair_only:
        delta_q = np.clip(np.round(delta * 12000.0), -32767, 32767).astype(np.int16)
        (OUT_DIR / "mhr_v3_upper_delta.bin").write_bytes(delta_q.tobytes())
        print(f"Saved mhr_v3_upper_delta.bin ({delta_q.nbytes / 1024:.1f} KB)")

        mhr_sculpt_full = create_mhr_mesh_object("MHR_SculptFull", pos_sculpt, idx, upper_chart_uv)
        bake_mhr_v3_textures(mhr_sculpt_full, pos_sculpt, idx, cut)
        bpy.data.objects.remove(mhr_sculpt_full, do_unlink=True)

    cap_obj, core_obj, wisp_obj = build_lush_curly_hair_v3(pos_sculpt, idx)
    if not hair_only:
        render_astra_previews(pos_sculpt, idx, cut, cap_obj, core_obj, wisp_obj)
    print("MHR-v3 head-hair-skin build complete!")


if __name__ == "__main__":
    main()
