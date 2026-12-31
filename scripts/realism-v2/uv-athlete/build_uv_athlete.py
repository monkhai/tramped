"""Build a real UV-mapped, photographic-skin, layered-garment, hair-card athletic
male gymnast in Blender 4.3 (MPFB2 CC0 + Poly Haven CC0 fabrics) aligned and
skinned onto Tramped's exact untouched 17-joint + 30-finger `createPalette` rig.

Outputs into OUT_DIR:
  - male-uv-proof.glb         : Clean multi-part glTF with exact `_CAST_INDEX` & `_CAST_WEIGHT`
  - textures/*.jpg|png        : Faceless-inpainted 2K photographic skin maps (albedo, normal,
                                roughness, Cycles AO+thickness), hair-card atlas, singlet print,
                                and Poly Haven CC0 fabric maps (crepe_satin, cotton_jersey, knit)
  - skin_uv_check.png         : Visual check of cleaned faceless UV skin sheet
  - cycles_check.png          : 2-view Cycles Metal sanity render (full body + portrait)
"""

import math
import os
import random
import shutil
import sys
from pathlib import Path

import addon_utils
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
OUT_DIR = Path(argv[0]) if len(argv) >= 1 else Path("/tmp/tramped-uv-proof/export")
MH_DATA = Path(argv[1]) if len(argv) >= 2 else Path("/tmp/tramped-uv-proof/mh_data")
HAIR_ATLAS = Path(argv[2]) if len(argv) >= 3 else Path("/tmp/tramped-uv-proof/hair_atlas")
FABRICS_DIR = Path(argv[3]) if len(argv) >= 4 else Path("/tmp/tramped-uv-proof/fabrics")
REPO_REFS = Path(argv[4]) if len(argv) >= 5 else Path("/tmp/tramped-uv-proof/repo_refs")

TEX_DIR = OUT_DIR / "textures"
TEX_DIR.mkdir(parents=True, exist_ok=True)


# ---------------------------------------------------------------------------
# 1. Math helpers matching scripts/athlete/cast/retarget.py (exact Tramped rig)
# ---------------------------------------------------------------------------

def unit(v):
    n = np.linalg.norm(v, axis=-1, keepdims=True)
    return v / np.maximum(n, 1e-12)


def smoothstep(x, lo, hi):
    t = np.clip((x - lo) / (hi - lo), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def around_x(deg):
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    return np.array([[1.0, 0.0, 0.0], [0.0, c, -s], [0.0, s, c]], dtype=np.float64)


def bone_frame(axis, forward):
    up = -unit(np.asarray(axis, dtype=np.float64))
    lat = unit(np.cross(forward, up))
    return np.column_stack([np.cross(up, lat), up, lat])


def map_segment(a, b, c, d, fwd_src, fwd_dst, p):
    u, v = b - a, d - c
    f_src = bone_frame(u, fwd_src)
    q = (p - a) @ f_src
    lu, lv = np.linalg.norm(u), np.linalg.norm(v)
    t = np.clip(-q[:, 1] / max(lu, 1e-6), 0.0, 1.0)
    q[:, 1] -= t * (lv - lu)
    return q @ bone_frame(v, fwd_dst).T + c


# ---------------------------------------------------------------------------
# 2. Generate MPFB2 athletic male + 163-bone rig + map weights to Tramped 47
# ---------------------------------------------------------------------------

def create_mpfb_athlete():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    addon_utils.enable("bl_ext.user_default.mpfb", default_set=True, persistent=False)
    from bl_ext.user_default.mpfb.entities.objectproperties import HumanObjectProperties
    from bl_ext.user_default.mpfb.services.humanservice import HumanService
    from bl_ext.user_default.mpfb.services.targetservice import TargetService

    human = HumanService.create_human(
        mask_helpers=False,
        detailed_helpers=False,
        extra_vertex_groups=True,
        feet_on_ground=False,
        scale=0.1,
    )
    # Muscular Olympic trampoline gymnast proportions
    macro = {
        "gender": 1.0,
        "age": 0.36,
        "muscle": 1.0,
        "weight": 0.46,
        "proportions": 0.88,
        "height": 0.56,
        "caucasian": 0.88,
        "african": 0.06,
        "asian": 0.06,
    }
    for k, v in macro.items():
        HumanObjectProperties.set_value(k, v, entity_reference=human)
    TargetService.reapply_macro_details(human, remove_zero_weight_targets=False)
    TargetService.bake_targets(human)
    rig = HumanService.add_builtin_rig(human, "default", import_weights=True)
    bpy.context.view_layer.update()
    return human, rig


def map_mpfb_bone_to_tramped(name):
    n = name.lower()
    is_r = n.endswith(".r")
    is_l = n.endswith(".l")
    side_base = 5 if is_r else (11 if is_l else -1)
    grip_base = 17 if is_r else (32 if is_l else -1)

    if n in ("root", "pelvis.l", "pelvis.r", "spine05"):
        return 0
    if n == "spine04":
        return 1
    if n == "spine03":
        return 2
    if n in ("spine02", "spine01", "breast.l", "breast.r", "clavicle.l", "clavicle.r"):
        return 3
    if n.startswith(("neck", "head", "jaw", "tongue", "eye", "orbicularis", "levator",
                     "risorius", "oculi", "oris", "temporalis", "special", "lip",
                     "brow", "cheek", "nose", "chin", "ear", "forehead", "occlusion")):
        return 4

    if side_base >= 0:
        if n.startswith(("shoulder", "upperarm")):
            return side_base + 0
        if n.startswith("lowerarm"):
            return side_base + 1
        if n.startswith(("wrist", "metacarpal")):
            return side_base + 2
        if n.startswith("upperleg"):
            return side_base + 3
        if n.startswith("lowerleg"):
            return side_base + 4
        if n.startswith(("foot", "toe")):
            return side_base + 5
        finger_map = {
            "finger5-": 0,   # little (pinky) -> grip.js 0..2
            "finger4-": 3,   # ring           -> grip.js 3..5
            "finger3-": 6,   # middle         -> grip.js 6..8
            "finger2-": 9,   # index          -> grip.js 9..11
            "finger1-": 12,  # thumb          -> grip.js 12..14
        }
        for pref, foff in finger_map.items():
            if n.startswith(pref):
                seg = 0 if "-1" in n else (1 if "-2" in n else 2)
                return grip_base + foff + seg
    return 0


def delete_helper_geometry(human):
    bm = bmesh.new()
    bm.from_mesh(human.data)
    bm.verts.ensure_lookup_table()
    dvert_layer = bm.verts.layers.deform.active

    body_idx = human.vertex_groups["body"].index if "body" in human.vertex_groups else -1
    helper_idxs = {
        human.vertex_groups[g].index
        for g in ("HelperGeometry", "JointCubes")
        if g in human.vertex_groups
    }
    to_del = []
    for v in bm.verts:
        dv = v[dvert_layer]
        is_body = body_idx >= 0 and body_idx in dv and dv[body_idx] > 0.1
        is_helper = any(hi in dv and dv[hi] > 0.1 for hi in helper_idxs)
        if is_helper or not is_body:
            to_del.append(v)
    bmesh.ops.delete(bm, geom=to_del, context="VERTS")
    bm.to_mesh(human.data)
    bm.free()
    human.data.update()
    print(f"Cleaned body mesh: {len(human.data.vertices)} verts, {len(human.data.polygons)} polys")


def extract_tramped_weights(human, n_bones=47):
    vcount = len(human.data.vertices)
    W = np.zeros((vcount, n_bones), dtype=np.float64)
    g2b = {}
    for g in human.vertex_groups:
        if g.name in ("HelperGeometry", "JointCubes", "Left", "Mid", "Right", "body",
                      "nippleTip", "nipple", "lips", "fingernails", "toenails",
                      "ears", "scalp", "genitals"):
            continue
        g2b[g.index] = map_mpfb_bone_to_tramped(g.name)
    for v in human.data.vertices:
        for g in v.groups:
            b = g2b.get(g.group)
            if b is not None and g.weight > 0.0:
                W[v.index, b] += g.weight
    s = W.sum(axis=1, keepdims=True)
    W[s[:, 0] < 1e-6, 0] = 1.0
    W /= np.maximum(W.sum(axis=1, keepdims=True), 1e-8)
    return W


def collapse_to_17(W47):
    W17 = W47[:, :17].copy()
    W17[:, 7] += W47[:, 17:32].sum(axis=1)
    W17[:, 13] += W47[:, 32:47].sum(axis=1)
    return W17 / np.maximum(W17.sum(axis=1, keepdims=True), 1e-8)


def mpfb_to_tramped_coords(pts_bl, pelvis_bl):
    d = pts_bl - pelvis_bl
    return np.column_stack([-d[:, 1], d[:, 2], -d[:, 0]])


def tramped_to_blender_world(pts_tr):
    return np.column_stack([pts_tr[:, 0], -pts_tr[:, 2], pts_tr[:, 1]])


def retarget_body_to_tramped(human, rig, W47):
    mw = human.matrix_world
    rw = rig.matrix_world

    def bhead(bname):
        p = rw @ rig.data.bones[bname].head_local
        return np.array([p.x, p.y, p.z], dtype=np.float64)

    def btail(bname):
        p = rw @ rig.data.bones[bname].tail_local
        return np.array([p.x, p.y, p.z], dtype=np.float64)

    hip_r_bl = bhead("upperleg01.R")
    hip_l_bl = bhead("upperleg01.L")
    pelvis_bl = 0.5 * (hip_r_bl + hip_l_bl)
    pelvis_bl[0] = 0.0

    v_bl = np.array([(mw @ v.co)[:] for v in human.data.vertices], dtype=np.float64)
    v = mpfb_to_tramped_coords(v_bl, pelvis_bl)

    def jpt(p_bl):
        return mpfb_to_tramped_coords(p_bl[None, :], pelvis_bl)[0]

    sh_r_src = jpt(bhead("upperarm01.R"))
    sh_l_src = jpt(bhead("upperarm01.L"))
    neck_src = jpt(bhead("neck01"))
    sh_y_src = 0.5 * (sh_r_src[1] + sh_l_src[1])
    sh_z_src = 0.5 * (abs(sh_r_src[2]) + abs(sh_l_src[2]))

    y_scale = 0.530 / max(sh_y_src, 0.35)
    z_scale = 0.188 / max(sh_z_src, 0.12)
    torso = v.copy()
    torso_y_mask = smoothstep(v[:, 1], 0.02, sh_y_src)
    head_mask = smoothstep(v[:, 1], neck_src[1] - 0.02, neck_src[1] + 0.04)
    y_scaled = v[:, 1] * y_scale
    neck_y_new = neck_src[1] * y_scale
    torso[:, 1] = np.where(
        v[:, 1] <= neck_src[1],
        y_scaled,
        neck_y_new + (v[:, 1] - neck_src[1]) * (0.5 * (y_scale + 1.0)),
    )
    lat_scale = 1.0 + (z_scale - 1.0) * smoothstep(v[:, 1], 0.25, sh_y_src) * (1.0 - head_mask)
    torso[:, 2] = v[:, 2] * lat_scale
    torso[:, 0] = v[:, 0] * (1.0 + 0.05 * torso_y_mask * (1.0 - head_mask))

    W17 = collapse_to_17(W47)
    res = W17[:, :5].sum(axis=1, keepdims=True) * torso

    for s, suffix, arm_first, leg_first in [(1, "R", 5, 8), (-1, "L", 11, 14)]:
        sh = jpt(bhead(f"upperarm01.{suffix}"))
        el = jpt(bhead(f"lowerarm01.{suffix}"))
        wr = jpt(bhead(f"wrist.{suffix}"))
        mid_tip = jpt(btail(f"finger3-3.{suffix}"))
        idx_mcp = jpt(bhead(f"finger2-1.{suffix}"))
        pnk_mcp = jpt(bhead(f"finger5-1.{suffix}"))
        hand_vec = mid_tip - wr
        across = idx_mcp - pnk_mcp
        if across[0] < 0.0:
            across = -across

        f_arm = wr - el
        sh_dst = np.array([0.0, 0.530, 0.188 * s], dtype=np.float64)
        swing = around_x(-s * 36.0)
        y_dst = swing[:, 1]
        x_dst = swing[:, 0]
        el_dst = sh_dst - 0.300 * y_dst
        wr_dst = sh_dst - 0.555 * y_dst

        part_a = W17[:, arm_first : arm_first + 3]
        amask = part_a.sum(axis=1) > 1e-6
        va = v[amask]

        fwd_x = np.array([1.0, 0.0, 0.0], dtype=np.float64)
        upper = map_segment(sh, el, sh_dst, el_dst, fwd_x, x_dst, va)

        fore_f = bone_frame(f_arm, fwd_x)
        palm_f = bone_frame(hand_vec, across)
        roll_v = fore_f.T @ palm_f[:, 0]
        roll_ang = math.atan2(roll_v[2], roll_v[0])
        q = (va - el) @ fore_f
        fl = np.linalg.norm(f_arm)
        t_f = np.clip(-q[:, 1] / max(fl, 1e-6), 0.0, 1.0)
        q[:, 1] -= t_f * (0.255 - fl)
        theta = roll_ang * smoothstep(t_f, 0.08, 1.0)
        co, si = np.cos(theta), np.sin(theta)
        qx = co * q[:, 0] + si * q[:, 2]
        qz = co * q[:, 2] - si * q[:, 0]
        q[:, 0], q[:, 2] = qx, qz
        lower = q @ swing.T + el_dst

        # Hand/fingers aligned cleanly to wrist & palm frame + relaxed athletic pre-cup
        # matching male.bin's bind grip so standing hands look natural AND grip.js wraps shins in Tuck!
        hl = np.linalg.norm(hand_vec)
        qh = (va - wr) @ palm_f
        qh *= (0.179 / max(hl, 0.12)) * 0.45 + 0.55
        finger_t = smoothstep(-qh[:, 1], 0.068, 0.155)
        is_four_fingers = smoothstep(0.032 - qh[:, 0], 0.0, 0.022)
        qh[:, 0] *= 1.0 - 0.36 * finger_t * is_four_fingers
        qh[:, 2] *= 1.0 - 0.22 * finger_t * is_four_fingers

        # Gentle 3-joint inward finger pre-cup around palm-local s*+X (inward = -s*Z)
        # matching male.bin's relaxed cupped hand (grip.js adds incremental curls on top of bind!).
        grip_base = 17 if s == 1 else 32
        f4_w = W47[amask, grip_base : grip_base + 12].sum(axis=1)
        f_mask = smoothstep(f4_w, 0.15, 0.65)
        for y_pivot, bend_deg in [(-0.088, 28.0), (-0.118, 30.0), (-0.144, 18.0)]:
            beyond = smoothstep(-(qh[:, 1] - y_pivot), 0.0, 0.014) * f_mask
            ang_b = np.radians(bend_deg) * beyond
            co_b, si_b = np.cos(ang_b), np.sin(ang_b)
            dy = qh[:, 1] - y_pivot
            dz_s = s * qh[:, 2]
            qh[:, 1] = y_pivot + dy * co_b - dz_s * si_b
            qh[:, 2] = s * (dy * si_b + dz_s * co_b)

        # Slight inward thumb opposition so thumb sits naturally alongside the palm
        th_w = W47[amask, grip_base + 12 : grip_base + 15].sum(axis=1)
        th_m = smoothstep(th_w, 0.15, 0.65) * smoothstep(-qh[:, 1], 0.030, 0.095)
        qh[:, 2] -= s * 0.014 * th_m
        qh[:, 0] -= 0.008 * th_m

        hand_p = qh @ swing.T + wr_dst

        for k, seg_p in enumerate((upper, lower, hand_p)):
            res[amask] += seg_p * part_a[amask, k : k + 1]

        hp = jpt(bhead(f"upperleg01.{suffix}"))
        kn = jpt(bhead(f"lowerleg01.{suffix}"))
        an = jpt(bhead(f"foot.{suffix}"))

        hp_dst = np.array([0.0, 0.0, 0.078 * s], dtype=np.float64)
        spr = around_x(-s * 7.0)
        kn_dst = hp_dst + spr @ np.array([0.0, -0.445, -0.021 * s], dtype=np.float64)
        an_dst = kn_dst + spr @ np.array([0.0, -0.430, -0.016 * s], dtype=np.float64)

        part_l = W17[:, leg_first : leg_first + 3]
        lmask = part_l.sum(axis=1) > 1e-6
        vl = v[lmask]
        thigh_p = map_segment(hp, kn, hp_dst, kn_dst, fwd_x, fwd_x, vl)
        shin_p = map_segment(kn, an, kn_dst, an_dst, fwd_x, fwd_x, vl)
        foot_p = ((vl - an) @ spr.T) + an_dst

        for k, seg_p in enumerate((thigh_p, shin_p, foot_p)):
            res[lmask] += seg_p * part_l[lmask, k : k + 1]

    # Sculpt Olympic male gymnast upper-body musculature (broad deltoids, sculpted biceps/triceps,
    # muscular forearms matching design/materials/upper.png & arms.png!)
    res = sculpt_gymnast_musculature(res, W17)
    print(
        f"Retargeted to Tramped metres: X[{res[:,0].min():.3f},{res[:,0].max():.3f}] "
        f"Y[{res[:,1].min():.3f},{res[:,1].max():.3f}] Z[{res[:,2].min():.3f},{res[:,2].max():.3f}]"
    )
    return res, neck_y_new


def sculpt_gymnast_musculature(pts, W17):
    """Add crisp Olympic gymnast athletic volume to deltoids, biceps, triceps, brachioradialis
    and upper back/chest while preserving bone pivots, wrists, hands, and joints."""
    p = pts.copy()
    for s, arm_first in [(1, 5), (-1, 11)]:
        sh = np.array([0.0, 0.530, 0.188 * s])
        swing = around_x(-s * 36.0)
        ax = -swing[:, 1]  # points down the arm from shoulder -> elbow -> wrist
        fwd = swing[:, 0]  # +X forward
        lat = swing[:, 2] * s  # points outward (+lateral away from body)
        el = sh + 0.300 * ax
        wr = sh + 0.555 * ax

        # Arm local coords for vertices influenced by this arm
        aw = W17[:, arm_first] + W17[:, arm_first + 1]
        mask = aw > 0.08
        if not mask.any():
            continue
        q = p[mask] - sh
        along = q @ ax          # 0 at shoulder, 0.30 at elbow, 0.555 at wrist
        qf = q @ fwd            # +front (bicep/anterior delt), -back (tricep/post delt)
        ql = q @ lat            # +outward (lateral delt/brachioradialis), -inward
        rad_v = q - along[:, None] * ax[None, :]
        rad_n = unit(rad_v)

        # 1. Deltoid cap (along in [-0.03, 0.135], strongest laterally + slightly anterior/posterior)
        delt_t = np.exp(-((along - 0.038) / 0.058) ** 2)
        delt_dir = np.clip(0.35 + 0.65 * (rad_n @ lat), 0.15, 1.0)
        delt_amp = 0.0115 * delt_t * delt_dir

        # 2. Bicep peak (along in [0.11, 0.25], anterior +X)
        bic_t = np.exp(-((along - 0.178) / 0.052) ** 2)
        bic_dir = np.maximum(0.0, rad_n @ fwd) ** 1.25
        bic_amp = 0.0085 * bic_t * bic_dir

        # 3. Tricep lateral/long horseshoe (along in [0.10, 0.24], posterior -X)
        tri_t = np.exp(-((along - 0.165) / 0.054) ** 2)
        tri_dir = np.maximum(0.0, -(rad_n @ fwd)) ** 1.15 * (0.65 + 0.35 * np.maximum(0.0, rad_n @ lat))
        tri_amp = 0.0080 * tri_t * tri_dir

        # 4. Brachioradialis / upper forearm muscle belly (along in [0.31, 0.46], tapering cleanly to bony wrist!)
        fa_t = np.exp(-((along - 0.375) / 0.058) ** 2)
        fa_dir = np.clip(0.45 + 0.55 * np.maximum(0.0, rad_n @ (0.55 * fwd + 0.83 * lat)), 0.2, 1.0)
        fa_amp = 0.0068 * fa_t * fa_dir

        # Taper cleanly near bony elbow joint (0.295) & wrist (0.53+)
        w_arm = smoothstep(aw[mask], 0.08, 0.45)
        total = (delt_amp + bic_amp + tri_amp + fa_amp) * w_arm
        p[mask] += rad_n * total[:, None]

    # Subtle trapezius & pectoral fullness
    tr_y = p[:, 1]
    tr_z = np.abs(p[:, 2])
    pec_env = np.exp(-((tr_y - 0.445) / 0.055) ** 2) * np.exp(-((tr_z - 0.082) / 0.062) ** 2) * smoothstep(p[:, 0], 0.04, 0.10)
    p[:, 0] += 0.0065 * pec_env
    return p


# ---------------------------------------------------------------------------
# 3. Cut & Cap Clean Watertight Faceless Head (ZERO eye holes, ZERO lips!)
# ---------------------------------------------------------------------------

def cut_and_cap_faceless_head(human, neck_y):
    """Replace the anterior eyes/nose/mouth region (including MakeHuman's open eye holes
    and mouth slit!) with a smooth, manifold, convex C2 sculptural face shield — keeping
    real ears, jawline, brow ridge, cheekbones, hairline, and continuous skin UVs!
    """
    bm = bmesh.new()
    bm.from_mesh(human.data)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    uv_layer = bm.loops.layers.uv.active
    dvert_layer = bm.verts.layers.deform.active

    # Remember Blender mesh coordinates right now: x=x_tr (fwd), y=-z_tr (-right), z=y_tr (up)
    pts_bl = np.array([v.co[:] for v in bm.verts], dtype=np.float64)
    head_v = pts_bl[:, 2] > neck_y + 0.055
    hc_x = float(np.median(pts_bl[head_v, 0]))
    y_top = float(pts_bl[head_v, 2].max())
    y_chin = neck_y + 0.030  # below lips, right above sharp chin edge!

    # Identify ear vertices via `ears` vertex group (never touch ears!)
    ear_gi = human.vertex_groups["ears"].index if "ears" in human.vertex_groups else -1
    lip_gi = human.vertex_groups["lips"].index if "lips" in human.vertex_groups else -1

    # Facial cut oval in Tramped coords:
    # Covers brow/eyes/nose/mouth cleanly (y in [y_chin+0.020, y_top-0.068], |z| < 0.060, x > hc_x + 0.015)
    face_cy = 0.5 * (y_chin + 0.022 + y_top - 0.068)
    face_ry = 0.5 * ((y_top - 0.068) - (y_chin + 0.022))
    face_rz = 0.058

    def in_face_cut(v):
        dv = v[dvert_layer]
        if ear_gi >= 0 and ear_gi in dv and dv[ear_gi] > 0.05:
            return False
        if lip_gi >= 0 and lip_gi in dv and dv[lip_gi] > 0.05:
            return True
        x_tr, y_tr, z_tr = v.co.x, v.co.z, -v.co.y
        if y_tr < y_chin + 0.012 or y_tr > y_top - 0.055:
            return False
        if x_tr < hc_x + 0.008:
            return False
        u = z_tr / face_rz
        vv = (y_tr - face_cy) / max(face_ry, 0.04)
        # Taper oval slightly narrower toward chin so strong jawline stays untouched!
        chin_n = 1.0 + 0.30 * max(0.0, -vv) ** 1.5
        return (u * chin_n) ** 2 + vv ** 2 < 1.0

    cut_verts = {v for v in bm.verts if in_face_cut(v)}
    # Also include any internal mouth/eye-socket cavity verts adjacent to boundary holes inside the head!
    # Grow 1 ring on any vertex that touches an existing open mesh boundary (eye/mouth openings!) inside anterior head
    for _ in range(3):
        extra = set()
        for v in bm.verts:
            if v in cut_verts:
                continue
            if ear_gi >= 0 and ear_gi in v[dvert_layer] and v[dvert_layer][ear_gi] > 0.05:
                continue
            x_tr, y_tr, z_tr = v.co.x, v.co.z, -v.co.y
            if y_tr > y_chin + 0.005 and y_tr < y_top - 0.050 and x_tr > hc_x - 0.015 and abs(z_tr) < 0.065:
                if v.is_boundary or any(e.other_vert(v) in cut_verts and e.other_vert(v).is_boundary for e in v.link_edges):
                    extra.add(v)
        cut_verts |= extra

    # Delete all faces touching cut_verts -> leaves ONE clean single-loop oval hole on the face!
    del_faces = [f for f in bm.faces if any(v in cut_verts for v in f.verts)]
    bmesh.ops.delete(bm, geom=del_faces, context="FACES")
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.edges.ensure_lookup_table()
    bm.verts.ensure_lookup_table()

    # Find the largest boundary loop in the head region (our single clean facial oval rim!)
    head_bedges = [
        e for e in bm.edges
        if e.is_boundary
        and e.verts[0].co.z > neck_y + 0.01
        and e.verts[1].co.z > neck_y + 0.01
    ]
    # Group boundary edges into connected loops
    adj_b = {}
    for e in head_bedges:
        a, b = e.verts[0], e.verts[1]
        adj_b.setdefault(a, []).append(e)
        adj_b.setdefault(b, []).append(e)

    visited = set()
    loops = []
    for e0 in head_bedges:
        if e0 in visited:
            continue
        loop_edges = []
        loop_verts = []
        cur_e = e0
        cur_v = e0.verts[0]
        while cur_e not in visited:
            visited.add(cur_e)
            loop_edges.append(cur_e)
            loop_verts.append(cur_v)
            nxt_v = cur_e.other_vert(cur_v)
            cands = [ee for ee in adj_b.get(nxt_v, []) if ee not in visited]
            if not cands:
                break
            cur_e = cands[0]
            cur_v = nxt_v
        loops.append((loop_verts, loop_edges))

    loops.sort(key=lambda item: len(item[0]), reverse=True)
    if not loops:
        raise RuntimeError("No facial boundary loop found!")

    rim_verts, rim_edges = loops[0]
    print(f"Facial cut rim: {len(rim_verts)} boundary verts ({len(loops)} head loops found)")

    # Fit a smooth C2 sculptural convex surface x = f(y_tr, z_tr) to the rim + 1-ring exterior anchors!
    rim_set = set(rim_verts)
    anchor_verts = set(rim_verts)
    for v in rim_verts:
        for e in v.link_edges:
            anchor_verts.add(e.other_vert(v))
    anc_pts = np.array([[v.co.x, v.co.z, -v.co.y] for v in anchor_verts], dtype=np.float64)
    ay = (anc_pts[:, 1] - face_cy) / max(face_ry, 0.04)
    az = anc_pts[:, 2] / face_rz

    def face_basis(yy, zz):
        return np.column_stack([
            np.ones_like(yy),
            yy,
            yy * yy,
            zz * zz,
            yy * zz * zz,
            (zz * zz) ** 2,
            np.maximum(-yy, 0.0) ** 2,
        ])

    A = face_basis(ay, az)
    coef = np.linalg.lstsq(A, anc_pts[:, 0], rcond=None)[0]

    # Collect rim UVs so the newly capped face disk gets seamless continuous UVs right across the face!
    rim_uvs = {}
    for v in rim_verts:
        us, vs = [], []
        for l in v.link_loops:
            uv = l[uv_layer].uv
            us.append(uv.x)
            vs.append(uv.y)
        rim_uvs[v] = Vector((sum(us) / max(len(us), 1), sum(vs) / max(len(vs), 1)))

    # Order rim verts consistently counter-clockwise when viewed from front (+X)
    rim_center_y = sum(v.co.z for v in rim_verts) / len(rim_verts)
    rim_center_z = sum(-v.co.y for v in rim_verts) / len(rim_verts)
    rim_uv_center = sum((rim_uvs[v] for v in rim_verts), Vector((0.0, 0.0))) / len(rim_verts)

    # Check winding of rim_verts in (z_tr, y_tr) plane
    area2 = 0.0
    n_rim = len(rim_verts)
    for i in range(n_rim):
        v0 = rim_verts[i]
        v1 = rim_verts[(i + 1) % n_rim]
        area2 += (-v0.co.y) * v1.co.z - (-v1.co.y) * v0.co.z
    if area2 < 0.0:
        rim_verts = list(reversed(rim_verts))

    # Build 12 concentric smooth rings from rim inward to a clean center pole (100% manifold quads + center fan!)
    n_rings = 10
    ring_lists = [rim_verts]
    new_verts = []

    for r in range(1, n_rings):
        t = 1.0 - r / n_rings  # 1 at rim -> 0 at pole
        ring = []
        for v_rim in rim_verts:
            # Interpolate (y_tr, z_tr) radially toward center
            y_tr = rim_center_y + t * (v_rim.co.z - rim_center_y)
            z_tr = rim_center_z + t * (-v_rim.co.y - rim_center_z)
            # Evaluate fitted convex facial shield + subtle sculptural forehead/cheek dome (+8 mm at center!)
            yy = (y_tr - face_cy) / max(face_ry, 0.04)
            zz = z_tr / face_rz
            x_fit = float(face_basis(np.array([yy]), np.array([zz])) @ coef)
            # Blend smoothly from exact rim X at t=1 to smooth sculptural dome toward center!
            dome = 0.0085 * ((1.0 - t * t) ** 1.35) * (0.85 + 0.15 * math.exp(-((yy - 0.1) / 0.7) ** 2))
            x_rim_blend = v_rim.co.x - float(
                face_basis(np.array([(v_rim.co.z - face_cy) / max(face_ry, 0.04)]), np.array([(-v_rim.co.y) / face_rz])) @ coef
            )
            x_tr = x_fit + dome + x_rim_blend * (t ** 2.2)

            nv = bm.verts.new(Vector((x_tr, -z_tr, y_tr)))
            # Copy bone 4 (head/neck) weight onto new vertex
            nv[dvert_layer][4] = 1.0
            rim_uvs[nv] = rim_uv_center + t * (rim_uvs[v_rim] - rim_uv_center)
            ring.append(nv)
            new_verts.append(nv)
        ring_lists.append(ring)

    # Center pole vertex
    yy0 = (rim_center_y - face_cy) / max(face_ry, 0.04)
    zz0 = rim_center_z / face_rz
    x0 = float(face_basis(np.array([yy0]), np.array([zz0])) @ coef) + 0.0085
    pole = bm.verts.new(Vector((x0, -rim_center_z, rim_center_y)))
    pole[dvert_layer][4] = 1.0
    rim_uvs[pole] = rim_uv_center
    new_verts.append(pole)

    # Connect concentric quad rings + center triangle fan
    new_faces = []
    for r in range(len(ring_lists) - 1):
        r0, r1 = ring_lists[r], ring_lists[r + 1]
        for i in range(n_rim):
            i1 = (i + 1) % n_rim
            try:
                f = bm.faces.new((r0[i], r0[i1], r1[i1], r1[i]))
                new_faces.append(f)
            except ValueError:
                pass
    inner = ring_lists[-1]
    for i in range(n_rim):
        i1 = (i + 1) % n_rim
        try:
            f = bm.faces.new((inner[i], inner[i1], pole))
            new_faces.append(f)
        except ValueError:
            pass

    # Assign seamless UVs on all newly created cap loops!
    for f in new_faces:
        f.smooth = True
        for l in f.loops:
            l[uv_layer].uv = rim_uvs[l.vert]

    # Run 16 passes of smooth Laplacian fairing on the cap interior, then project EVERY interior vertex
    # strictly onto the exact analytical smooth C2 dome surface x = f(y, z) + dome(r2) (ZERO center-pole pinch!)
    smooth_set = set(new_verts)
    for _ in range(16):
        updates = {}
        for v in smooth_set:
            nbs = [e.other_vert(v) for e in v.link_edges]
            if not nbs:
                continue
            avg = sum((nb.co for nb in nbs), Vector()) / len(nbs)
            updates[v] = v.co.lerp(avg, 0.65)
        for v, pos in updates.items():
            v.co = pos
    for v in smooth_set:
        y_tr, z_tr = v.co.z, -v.co.y
        yy = (y_tr - face_cy) / max(face_ry, 0.04)
        zz = z_tr / face_rz
        r2_v = min(1.0, (zz * (1.0 + 0.30 * max(0.0, -yy) ** 1.5)) ** 2 + yy ** 2)
        x_fit = float(face_basis(np.array([yy]), np.array([zz])) @ coef)
        dome = 0.0085 * (max(0.0, 1.0 - r2_v) ** 1.35) * (0.85 + 0.15 * math.exp(-((yy - 0.1) / 0.7) ** 2))
        v.co.x = x_fit + dome
    # Smooth rim + 1-ring exterior brow/cheek collar + 1-ring interior (excluding ears!)
    # so the faceless shield melts 100% seamlessly into forehead, temples, cheeks, and jaw!
    blend_verts = set(rim_verts)
    for v in rim_verts:
        for e in v.link_edges:
            ov = e.other_vert(v)
            if ear_gi >= 0 and ear_gi in ov[dvert_layer] and ov[dvert_layer][ear_gi] > 0.05:
                continue
            blend_verts.add(ov)
    for _ in range(10):
        updates = {}
        for v in blend_verts:
            nbs = [e.other_vert(v) for e in v.link_edges]
            if nbs:
                w_sm = 0.42 if v in rim_set else 0.26
                updates[v] = v.co.lerp(sum((nb.co for nb in nbs), Vector()) / len(nbs), w_sm)
        for v, pos in updates.items():
            v.co = pos

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    # Build vertex mask of the faceless cap + 2-ring border for 100% spotless UV inpainting!
    mask_verts = set(new_verts) | set(rim_verts)
    for _ in range(2):
        nxt = set(mask_verts)
        for v in mask_verts:
            for e in v.link_edges:
                ov = e.other_vert(v)
                if ear_gi >= 0 and ear_gi in ov[dvert_layer] and ov[dvert_layer][ear_gi] > 0.05:
                    continue
                nxt.add(ov)
        mask_verts = nxt

    bm.verts.ensure_lookup_table()
    face_mask = np.zeros(len(bm.verts), dtype=np.float64)
    for i, v in enumerate(bm.verts):
        if v in new_verts:
            face_mask[i] = 1.0
        elif v in rim_set:
            face_mask[i] = 0.85
        elif v in mask_verts:
            face_mask[i] = 0.45

    bm.to_mesh(human.data)
    bm.free()
    human.data.update()
    print(f"Capped watertight faceless head: +{len(new_verts)} verts, {len(new_faces)} faces, 0 eye/mouth holes!")
    return face_mask


# ---------------------------------------------------------------------------
# 4. Build cleaned 2K photographic faceless skin maps + Cycles AO & Thickness
# ---------------------------------------------------------------------------

def load_img_np(path):
    im = bpy.data.images.load(str(path))
    w, h = im.size[0], im.size[1]
    px = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)
    bpy.data.images.remove(im)
    return px


def save_img_np(px, filepath, fmt="JPEG", quality=93, is_srgb=True):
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


def rasterize_face_uv_mask(human, face_mask, res=2048):
    uv_layer = human.data.uv_layers.active.data
    mask_img = np.zeros((res, res), dtype=np.float32)

    for poly in human.data.polygons:
        vs = list(poly.vertices)
        ws = [float(face_mask[vi]) for vi in vs]
        if max(ws) < 0.05:
            continue
        w_avg = max(ws)
        uvs = [uv_layer[li].uv for li in poly.loop_indices]
        xs = [int(np.clip(uv.x * (res - 1), 0, res - 1)) for uv in uvs]
        ys = [int(np.clip(uv.y * (res - 1), 0, res - 1)) for uv in uvs]
        x0, x1 = max(0, min(xs) - 3), min(res - 1, max(xs) + 3)
        y0, y1 = max(0, min(ys) - 3), min(res - 1, max(ys) + 3)
        mask_img[y0 : y1 + 1, x0 : x1 + 1] = np.maximum(
            mask_img[y0 : y1 + 1, x0 : x1 + 1], w_avg
        )

    dil = mask_img.copy()
    for _ in range(3):
        dil = np.clip(box_blur_rgb(dil[:, :, None], 14)[:, :, 0] * 2.3, 0.0, 1.0)
    feathered = box_blur_rgb(box_blur_rgb(dil[:, :, None], 16), 16)[:, :, 0]
    return np.clip(feathered, 0.0, 1.0)


def prepare_skin_textures(human, face_mask, W47_base=None):
    res = 2048
    alb_path = MH_DATA / "skins/toigo_light_skin_male_bronze/young_lightskinned_male_diffuse_Bronze.png"
    alb_alt = MH_DATA / "skins/young_caucasian_male/young_lightskinned_male_diffuse.png"
    nrm_path = MH_DATA / "skins/mindfront_aksel_skin/Aksel_Skin_NRM.png"
    spc_path = MH_DATA / "skins/mindfront_aksel_skin/Aksel_Skin_SPEC.png"

    # Natural living male athlete skin: primarily young_caucasian_male (authentic neutral warm flesh,
    # NOT orange spray-tan!) with just 22% toigo_bronze warmth!
    alb = 0.22 * load_img_np(alb_path)[:, :, :3] + 0.78 * load_img_np(alb_alt)[:, :, :3]
    nrm = load_img_np(nrm_path)[:, :, :3]
    spc = load_img_np(spc_path)[:, :, :3]

    fmask = rasterize_face_uv_mask(human, face_mask, res=res)
    fmask3 = fmask[:, :, None]

    ring = (fmask > 0.02) & (fmask < 0.22)
    ring_mean = alb[ring].mean(axis=0) if ring.sum() > 200 else np.array([0.74, 0.56, 0.44], dtype=np.float32)

    alb_pre = np.where(fmask3 > 0.10, ring_mean[None, None, :], alb)
    alb_low = box_blur_rgb(box_blur_rgb(alb_pre, 34), 34)

    # Real photographic skin grain extracted from torso skin patch on the same image
    patch = alb[1120:1376, 480:736, :]
    patch_hp = patch - box_blur_rgb(patch, 14)
    tile_m = np.concatenate([patch_hp, patch_hp[:, ::-1, :]], axis=1)
    tile_m = np.concatenate([tile_m, tile_m[::-1, :, :]], axis=0)
    grain_full = np.tile(tile_m, (res // 512, res // 512, 1))

    alb_clean = (1.0 - fmask3) * alb + fmask3 * np.clip(alb_low + grain_full * 0.85, 0.0, 1.0)
    # Match natural neutral-warm Caucasian male athlete skin chromaticity (calibrated to design/materials/elbow.png
    # under ACESFilmic — grounded living skin tone, ZERO saturated orange peach cast!)
    alb_clean = np.clip((alb_clean ** 1.24) * np.array([0.92, 0.86, 0.82], dtype=np.float32), 0.0, 1.0)

    # Blend real photographic male forearm hair, pores & subtle freckles from checked-in design/materials/elbow.png
    # directly onto the UV arms (illumination-free high-pass ratio so lighting stays 100% live PBR!)
    elbow_path = REPO_REFS / "elbow.png"
    if elbow_path.exists() and W47_base is not None:
        elb = load_img_np(elbow_path)[:, :, :3]
        eh, ew = elb.shape[:2]
        # Forearm hairy skin patch (strip 2, outer hairy forearm: y in [18%..44%] bottom-up -> rows [0.18*eh:0.44*eh])
        # Note Blender load_img_np row 0 = bottom of PNG (wrist), row eh-1 = top (shoulder)!
        fa_raw = elb[int(eh * 0.14) : int(eh * 0.40), int(ew * 0.345) : int(ew * 0.415), :]
        # Upper-arm freckled/pored skin patch (strip 2, deltoid/bicep: rows [0.58*eh:0.84*eh])
        ua_raw = elb[int(eh * 0.58) : int(eh * 0.84), int(ew * 0.335) : int(ew * 0.425), :]

        def make_hp_tile(crop, blur_r=11, tile_sz=256):
            # Illumination-free multiplicative detail ratio (mean = 1.0, preserves real hair/freckles/pores!)
            low = np.maximum(box_blur_rgb(crop, blur_r), 0.08)
            ratio = np.clip(crop / low, 0.55, 1.35)
            # Mirror-tile cleanly into (tile_sz, tile_sz)
            ch, cw = ratio.shape[:2]
            ys_i = np.linspace(0, ch - 1, tile_sz // 2).astype(np.int32)
            xs_i = np.linspace(0, cw - 1, tile_sz // 2).astype(np.int32)
            sub = ratio[np.ix_(ys_i, xs_i)]
            m = np.concatenate([sub, sub[:, ::-1, :]], axis=1)
            m = np.concatenate([m, m[::-1, :, :]], axis=0)
            return np.tile(m, (res // tile_sz, res // tile_sz, 1))

        fa_tile = make_hp_tile(fa_raw, blur_r=9, tile_sz=256)
        ua_tile = make_hp_tile(ua_raw, blur_r=11, tile_sz=256)

        # Build smooth UV masks for forearm (bones 6, 12) and upper arm (bones 5, 11)
        nv_h = len(human.data.vertices)
        fa_w = np.zeros(nv_h, dtype=np.float64)
        ua_w = np.zeros(nv_h, dtype=np.float64)
        for v in human.data.vertices:
            w_fa = sum(g.weight for g in v.groups if g.group in (6, 12))
            w_ua = sum(g.weight for g in v.groups if g.group in (5, 11))
            fa_w[v.index] = float(smoothstep(w_fa, 0.25, 0.85))
            ua_w[v.index] = float(smoothstep(w_ua, 0.25, 0.85))
        fa_uv = rasterize_face_uv_mask(human, fa_w, res=res)[:, :, None]
        ua_uv = rasterize_face_uv_mask(human, ua_w, res=res)[:, :, None]

        # Apply subtle real hair/freckle ratio on forearms (85%) and delicate pores/freckles on upper arms (60%)
        alb_clean = np.clip(
            alb_clean
            * (1.0 + (fa_tile - 1.0) * fa_uv * 0.88)
            * (1.0 + (ua_tile - 1.0) * ua_uv * (1.0 - fa_uv * 0.7) * 0.62),
            0.0,
            1.0,
        )
        print("Blended real photographic forearm hair & arm freckle micro-detail from elbow.png.")

    # Fine micro-skin pores + Aksel anatomical muscle/tendon/hand/vein normal map (subtle pores, zero orange-peel!)
    rng = np.random.default_rng(42)
    p_sz = 256
    h_coarse = rng.standard_normal((p_sz, p_sz)).astype(np.float32)
    for _ in range(2):
        h_coarse = 0.25 * h_coarse + 0.1875 * (
            np.roll(h_coarse, 1, 0) + np.roll(h_coarse, -1, 0)
            + np.roll(h_coarse, 1, 1) + np.roll(h_coarse, -1, 1)
        )
    pore_h = -np.maximum(0.0, h_coarse - 0.15) ** 1.35 + 0.35 * h_coarse
    gx = (np.roll(pore_h, -1, axis=1) - np.roll(pore_h, 1, axis=1)) * 0.16
    gy = (np.roll(pore_h, -1, axis=0) - np.roll(pore_h, 1, axis=0)) * 0.16
    gx_full = np.tile(gx, (res // p_sz, res // p_sz))
    gy_full = np.tile(gy, (res // p_sz, res // p_sz))

    n_vec = nrm * 2.0 - 1.0
    n_vec[:, :, 0] = n_vec[:, :, 0] * (1.0 - fmask) + gx_full * (0.20 + 0.18 * (1.0 - fmask))
    n_vec[:, :, 1] = n_vec[:, :, 1] * (1.0 - fmask) + gy_full * (0.20 + 0.18 * (1.0 - fmask))
    n_vec[:, :, 2] = np.maximum(0.32, n_vec[:, :, 2] * (1.0 - fmask) + 1.0 * fmask)
    n_len = np.maximum(np.linalg.norm(n_vec, axis=2, keepdims=True), 1e-6)
    nrm_clean = np.clip((n_vec / n_len) * 0.5 + 0.5, 0.0, 1.0)

    spc_luma = spc[:, :, 0] * 0.299 + spc[:, :, 1] * 0.587 + spc[:, :, 2] * 0.114
    spc_centered = (spc_luma - 0.50) * 1.45
    pore_rough = np.tile(np.clip(-pore_h * 0.038, -0.03, 0.04), (res // p_sz, res // p_sz))
    rough = np.clip(0.53 - spc_centered * 0.14 + pore_rough, 0.42, 0.68)
    rough = rough * (1.0 - fmask) + (0.57 + pore_rough * 0.35) * fmask
    rough_rgb = np.repeat(rough[:, :, None], 3, axis=2)

    save_img_np(alb_clean, TEX_DIR / "skin_albedo.jpg", fmt="JPEG", quality=93, is_srgb=True)
    save_img_np(nrm_clean, TEX_DIR / "skin_normal.jpg", fmt="JPEG", quality=96, is_srgb=False)
    save_img_np(rough_rgb, TEX_DIR / "skin_roughness.jpg", fmt="JPEG", quality=92, is_srgb=False)
    save_img_np(alb_clean[500:1550, 1150:2048, :], OUT_DIR / "skin_uv_check.png", fmt="PNG", is_srgb=True)
    print("Prepared spotless 2K faceless photographic skin maps.")


def bake_cycles_ao_and_thickness(body_obj, out_path, res=1024):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 32
    scene.cycles.use_denoising = False
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "METAL"
        prefs.get_devices()
        for dev in prefs.devices:
            dev.use = True
        scene.cycles.device = "GPU"
    except Exception:
        scene.cycles.device = "CPU"

    mat = bpy.data.materials.new("BakeAOThick")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    comb = nt.nodes.new("ShaderNodeCombineColor")
    ao_ext = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao_ext.samples = 16
    ao_ext.inputs["Distance"].default_value = 0.28
    ao_int = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao_int.samples = 16
    ao_int.inside = True
    ao_int.inputs["Distance"].default_value = 0.09
    nt.links.new(ao_ext.outputs["AO"], comb.inputs["Red"])
    nt.links.new(ao_int.outputs["AO"], comb.inputs["Green"])
    comb.inputs["Blue"].default_value = 1.0
    nt.links.new(comb.outputs["Color"], emit.inputs["Color"])
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])

    bake_img = bpy.data.images.new("BakeAOThickImg", res, res, alpha=False)
    bake_img.colorspace_settings.name = "Non-Color"
    tex_node = nt.nodes.new("ShaderNodeTexImage")
    tex_node.image = bake_img
    nt.nodes.active = tex_node

    body_obj.data.materials.clear()
    body_obj.data.materials.append(mat)
    bpy.ops.object.select_all(action="DESELECT")
    body_obj.select_set(True)
    bpy.context.view_layer.objects.active = body_obj
    scene.render.bake.margin = 12
    bpy.ops.object.bake(type="EMIT")

    px = np.array(bake_img.pixels[:], dtype=np.float32).reshape(res, res, 4)[:, :, :3]
    save_img_np(px, out_path, fmt="JPEG", quality=92, is_srgb=False)
    body_obj.data.materials.clear()
    bpy.data.images.remove(bake_img)
    bpy.data.materials.remove(mat)
    print(f"Baked Cycles AO & SSS thickness map -> {out_path}")


# ---------------------------------------------------------------------------
# 5. Skin weight transfer & real physically separate sewn garments
# ---------------------------------------------------------------------------

def assign_cast_attrs(mesh, W47):
    idx4 = np.argsort(-W47, axis=1)[:, :4]
    w4 = np.take_along_axis(W47, idx4, axis=1)
    w4 = (w4 / np.maximum(w4.sum(axis=1, keepdims=True), 1e-8)).astype(np.float32)
    idx4_f = idx4.astype(np.float32)
    for name, data in [("_CAST_INDEX", idx4_f), ("_CAST_WEIGHT", w4)]:
        if name in mesh.attributes:
            mesh.attributes.remove(mesh.attributes[name])
        attr = mesh.attributes.new(name=name, type="FLOAT_COLOR", domain="POINT")
        attr.data.foreach_set("color", data.ravel())


def transfer_weights_nearest(src_pts, src_W47, dst_pts, k=4):
    kd = KDTree(len(src_pts))
    for i, p in enumerate(src_pts):
        kd.insert(Vector((float(p[0]), float(p[1]), float(p[2]))), i)
    kd.balance()
    out_W = np.zeros((len(dst_pts), src_W47.shape[1]), dtype=np.float64)
    for i, p in enumerate(dst_pts):
        hits = kd.find_n(Vector((float(p[0]), float(p[1]), float(p[2]))), k)
        wsum = 0.0
        for _, idx, dist in hits:
            w = 1.0 / (dist + 1e-4) ** 2
            out_W[i] += w * src_W47[idx]
            wsum += w
        out_W[i] /= max(wsum, 1e-8)
    return out_W


def build_singlet(body_obj, body_W47):
    """Physically separate competition singlet with rounded U-scoop neck, athletic straps,
    2.2 mm physical thickness, waist-tuck folds, and seam-free front/back planar UV print!"""
    bm = bmesh.new()
    bm.from_mesh(body_obj.data)
    bm.verts.ensure_lookup_table()
    arm_w = body_W47[:, 5] + body_W47[:, 6] + body_W47[:, 11] + body_W47[:, 12]

    keep_faces = []
    for f in bm.faces:
        cx = sum(v.co.x for v in f.verts) / len(f.verts)
        cy = sum(v.co.z for v in f.verts) / len(f.verts)
        cz = sum(-v.co.y for v in f.verts) / len(f.verts)
        aw = sum(arm_w[v.index] for v in f.verts) / len(f.verts)

        if cy < 0.055 or cy > 0.615:
            continue
        if cy > 0.575 and abs(cz) < 0.068:
            continue
        # Smooth rounded athletic U-scoop neckline leaving sturdy ~5.5 cm shoulder straps (|cz| in [0.080, 0.145])!
        if cx > -0.01:
            t_u = min(1.0, abs(cz) / 0.082)
            neck_y = 0.458 + 0.132 * (t_u ** 2.6)
            if cy > neck_y and abs(cz) < 0.084:
                continue
        else:
            t_u = min(1.0, abs(cz) / 0.086)
            neck_y = 0.498 + 0.098 * (t_u ** 2.4)
            if cy > neck_y and abs(cz) < 0.088:
                continue

        # Clean curved athletic armholes preserving full ~5.5 cm shoulder straps!
        if cy > 0.370:
            # At armpit (y=0.38) allow wide chest up to 0.175; over clavicle/shoulder keep strap out to 0.148!
            t_sh = min(1.0, (cy - 0.370) / 0.21)
            max_z = 0.176 - 0.028 * math.sin(t_sh * math.pi * 0.62)
            if abs(cz) > max_z or aw > 0.46:
                continue
        else:
            if aw > 0.25 or abs(cz) > 0.22:
                continue
        keep_faces.append(f)

    keep_set = set(keep_faces)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f not in keep_set], context="FACES")
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.normal_update()

    # Smooth ALL boundary edges cleanly along the tangent, re-projected onto the body skin BVH
    # so shoulder straps stay wide (~5.5 cm) AND razor-smooth with zero zig-zag steps!
    body_bvh = BVHTree.FromObject(body_obj, bpy.context.evaluated_depsgraph_get())
    border_verts = [v for v in bm.verts if v.is_boundary]
    for _ in range(8):
        updates = {}
        for v in border_verts:
            b_nbs = [e.other_vert(v) for e in v.link_edges if e.is_boundary]
            if len(b_nbs) == 2:
                cand = v.co * 0.5 + (b_nbs[0].co + b_nbs[1].co) * 0.25
                loc, nrm, _, _ = body_bvh.find_nearest(cand)
                if loc is not None:
                    updates[v] = loc
        for v, pos in updates.items():
            v.co = pos
    # Also relax 1-ring interior neighbors of border verts so quads stay clean & un-stretched
    ring1 = set()
    bset = set(border_verts)
    for v in border_verts:
        for e in v.link_edges:
            ov = e.other_vert(v)
            if ov not in bset:
                ring1.add(ov)
    for _ in range(4):
        updates = {}
        for v in ring1:
            nbs = [e.other_vert(v) for e in v.link_edges]
            if nbs:
                cand = v.co.lerp(sum((nb.co for nb in nbs), Vector()) / len(nbs), 0.45)
                loc, _, _, _ = body_bvh.find_nearest(cand)
                if loc is not None:
                    updates[v] = loc
        for v, pos in updates.items():
            v.co = pos
    bm.normal_update()

    # Save pre-offset surface coords so k=1 weight transfer matches the exact underlying skin vertex!
    pre_offset_pts = [v.co.copy() for v in bm.verts]

    # Physical offset (+3.2 mm, extra +2.6 mm across upper chest & shoulder straps) + subtle waist-tuck blousing
    for v in bm.verts:
        cx, cy, cz = v.co.x, v.co.z, -v.co.y
        waist_env = math.exp(-((cy - 0.160) / 0.042) ** 2)
        ang = math.atan2(cz, cx)
        blouse = waist_env * (
            0.0032
            + 0.0018 * math.sin(cy * 165.0 + 1.3 * math.sin(ang * 3.0))
            + 0.0010 * math.cos(ang * 7.0 + cy * 80.0)
        )
        sh_lift = 0.0026 * float(smoothstep(cy, 0.36, 0.50))
        rim_lift = 0.0012 if (v.is_boundary and cy > 0.25) else 0.0
        v.co += v.normal * (0.0032 + blouse + sh_lift + rim_lift)

    mesh = bpy.data.meshes.new("Singlet")
    bm.to_mesh(mesh)
    bm.free()

    # Seam-free Front/Back Split Planar UV:
    # Left half of UV [0.02..0.48] = Front chest (+X), Right half [0.52..0.98] = Back (-X)!
    # ZERO UV wrap seam down the center of the chest!
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    uv_layer = mesh.uv_layers.active.data
    for poly in mesh.polygons:
        poly.use_smooth = True
        fcx = sum(mesh.vertices[mesh.loops[li].vertex_index].co.x for li in poly.loop_indices) / len(poly.loop_indices)
        is_front_face = fcx >= 0.0
        for li in poly.loop_indices:
            v = mesh.vertices[mesh.loops[li].vertex_index]
            cx, cy, cz = v.co.x, v.co.z, -v.co.y
            # Map lateral cz in [-0.21, +0.21] -> [0.02, 0.48] (front) or [0.52, 0.98] (back)
            u_norm = np.clip((cz + 0.21) / 0.42, 0.0, 1.0)
            u = (0.02 + 0.46 * u_norm) if is_front_face else (0.52 + 0.46 * (1.0 - u_norm))
            vv = np.clip((cy - 0.04) / 0.57, 0.0, 1.0)
            uv_layer[li].uv = (float(u), float(vv))

    obj = bpy.data.objects.new("Singlet", mesh)
    bpy.context.collection.objects.link(obj)

    # Transfer exact k=1 nearest body skin weights using PRE-OFFSET skin coords BEFORE Solidify,
    # so inner & outer singlet walls deform in 100% lockstep with the skin beneath them in 180° takeoff!
    s_pre = np.array([p[:] for p in pre_offset_pts], dtype=np.float64)
    b_pts_bl = np.array([v.co[:] for v in body_obj.data.vertices], dtype=np.float64)
    s_W_pre = transfer_weights_nearest(b_pts_bl, body_W47, s_pre, k=1)
    vgs_s = [obj.vertex_groups.new(name=f"b{b:02d}") for b in range(47)]
    for vi in range(len(s_pre)):
        top4 = np.argsort(-s_W_pre[vi])[:4]
        for b in top4:
            w = float(s_W_pre[vi, b])
            if w > 1e-4:
                vgs_s[b].add([vi], w, "REPLACE")

    sol = obj.modifiers.new("Thick", "SOLIDIFY")
    sol.thickness = 0.0024
    sol.offset = 1.0
    sol.use_rim = True
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier="Thick")

    nv_s = len(obj.data.vertices)
    s_W = np.zeros((nv_s, 47), dtype=np.float64)
    for v in obj.data.vertices:
        for g in v.groups:
            if g.group < 47:
                s_W[v.index, g.group] = g.weight
    s_sum = s_W.sum(axis=1, keepdims=True)
    s_W[s_sum[:, 0] < 1e-6, 3] = 1.0
    s_W /= np.maximum(s_W.sum(axis=1, keepdims=True), 1e-8)
    assign_cast_attrs(obj.data, s_W)

    bake_singlet_texture_planar(TEX_DIR / "singlet_albedo.jpg", res=1024)
    print(f"Built seam-free layered Singlet: {len(obj.data.vertices)} verts, {len(obj.data.polygons)} faces")
    return obj


def bake_singlet_texture_planar(out_path, res=1024):
    """Crisp Tramped competition navy + burnt-orange design on Front/Back split planar UV
    (matches design/materials/upper.png with ZERO center seam!)."""
    u = np.linspace(0.0, 1.0, res, dtype=np.float32)[None, :]
    v = np.linspace(0.0, 1.0, res, dtype=np.float32)[:, None]

    # Rich competition midnight navy & vivid burnt orange (calibrated for ACESFilmic — distinct navy, never crushed black!)
    navy = np.array([0.036, 0.074, 0.190], dtype=np.float32)
    orange = np.array([0.82, 0.27, 0.032], dtype=np.float32)

    is_front = u < 0.50
    # Signed lateral coordinate in [-1, +1] for front and back panels separately
    z_f = (u - 0.25) / 0.23
    z_b = (0.75 - u) / 0.23
    z = np.where(is_front, z_f, z_b)

    # Front diagonal burnt-orange sash sweeping from lower-right waist to upper-left chest
    sash = is_front & (np.abs(v - (0.36 - 0.27 * z)) < 0.095) & (v > 0.04) & (v < 0.72)
    # Curved orange side flanks on both front and back outer edges
    flank = (np.abs(z) > (0.74 - 0.10 * (1.0 - v))) & (v > 0.04) & (v < 0.76)
    # Orange shoulder straps at top
    straps = (v > 0.80) & (np.abs(z) > 0.26)

    mask_f = (sash | flank | straps).astype(np.float32)
    mask_f = box_blur_rgb(mask_f[:, :, None], 2)[:, :, 0]

    # Real Poly Haven cotton_jersey micro-knit weave variation
    jersey_diff = load_img_np(FABRICS_DIR / "cotton_jersey/Diffuse.jpg")[:, :, :3]
    jl = jersey_diff[:, :, 0] * 0.299 + jersey_diff[:, :, 1] * 0.587 + jersey_diff[:, :, 2] * 0.114
    jh = jl[:1024, :1024]
    j_hp = (jh - jh.mean()) / max(jh.std(), 1e-4)
    j_tile = np.tile(j_hp[::4, ::4], (4, 4))[:res, :res]

    col = navy[None, None, :] * (1.0 - mask_f[:, :, None]) + orange[None, None, :] * mask_f[:, :, None]
    col = np.clip(col * (1.0 + 0.048 * j_tile[:, :, None]), 0.0, 1.0)
    save_img_np(col, out_path, fmt="JPEG", quality=93, is_srgb=True)


def build_tailored_trousers(body_obj, body_W47):
    """Build 100% manifold, cleanly tailored competition white satin trousers matching
    design/materials/trousers.png using per-leg polar vertex envelopes (ZERO cross-leg
    raycast interference, ZERO inner-thigh hanging flap!):
      - 3-channel gathered elastic waistband (38 mm) + crisp radiating waist gathers
      - Raised stitched front & back pintuck seams
      - Organic thigh, knee-back, and ankle-pool satin drapery folds
      - Real folded 18 mm ankle hem cuffs hovering over ribbed white socks
      - Cycles AO bake for authentic cloth depth!
    """
    b_pts_bl = np.array([v.co[:] for v in body_obj.data.vertices], dtype=np.float64)
    # Body vertices in Tramped coords: x_tr = bl.x, y_tr = bl.z, z_tr = -bl.y
    bx = b_pts_bl[:, 0]
    by = b_pts_bl[:, 2]
    bz = -b_pts_bl[:, 1]
    # Exclude arms/hands from pelvis/leg measurement (arms sit at |z| > 0.23 and y > -0.25)
    body_only = ~((np.abs(bz) > 0.225) & (by > -0.25))

    def measure_ring_radii(cx, cy, cz, angles, side_filter=0, y_band=0.024):
        """Measure outer skin cross-section radius at each angle strictly from body vertices
        in [cy - y_band, cy + y_band], optionally filtered to one leg (side_filter = +1 or -1)
        so inner-thigh rays NEVER hit the opposite leg!"""
        m = body_only & (np.abs(by - cy) < y_band)
        if side_filter == 1:
            m = m & (bz >= 0.001)
        elif side_filter == -1:
            m = m & (bz <= -0.001)
        if m.sum() < 12:
            m = body_only & (np.abs(by - cy) < y_band * 2.2)
            if side_filter == 1:
                m = m & (bz >= 0.0)
            elif side_filter == -1:
                m = m & (bz <= 0.0)
        dx = bx[m] - cx
        dz = bz[m] - cz
        ang_v = np.arctan2(dz, dx)
        rad_v = np.hypot(dx, dz)

        n = len(angles)
        radii = np.full(n, 0.055, dtype=np.float64)
        half_bin = (2.0 * math.pi / n) * 1.15
        for i, a in enumerate(angles):
            da = np.abs(np.arctan2(np.sin(ang_v - a), np.cos(ang_v - a)))
            hit = da < half_bin
            if hit.any():
                radii[i] = float(np.percentile(rad_v[hit], 94))
            else:
                # Nearest angular neighbor fallback
                j = int(np.argmin(da))
                radii[i] = float(rad_v[j])
        # Smooth cross-section radii gently
        for _ in range(3):
            radii = 0.5 * radii + 0.25 * (np.roll(radii, 1) + np.roll(radii, -1))
        return radii

    y_top = 0.130
    y_wb_bot = 0.092
    y_crotch = -0.096
    y_cuff_top = -0.818
    y_bot = -0.838

    ys_wb = np.linspace(y_top, y_wb_bot, 7)
    ys_yoke = np.linspace(y_wb_bot, y_crotch, 16)[1:]
    ys_leg = np.linspace(y_crotch, y_cuff_top, 44)[1:]
    ys_cuff = np.linspace(y_cuff_top, y_bot, 5)[1:]
    ys = np.concatenate([ys_wb, ys_yoke, ys_leg, ys_cuff])
    i_crotch = int(np.argmin(np.abs(ys - y_crotch)))
    n_y = len(ys)

    def leg_center(y_val, s):
        hp = np.array([0.0, 0.0, 0.078 * s])
        sp = around_x(-s * 7.0)
        kn = hp + sp @ np.array([0.0, -0.445, -0.021 * s])
        an = kn + sp @ np.array([0.0, -0.430, -0.016 * s])
        if y_val >= kn[1]:
            t = max(0.0, (0.0 - y_val) / max(0.0 - kn[1], 1e-4))
            return hp * (1.0 - t) + kn * t
        t = (kn[1] - y_val) / max(kn[1] - an[1], 1e-4)
        return kn * (1.0 - t) + an * t

    # Build pelvis yoke (single closed ring of N_pel = 56) + two completely clean manifold leg tubes!
    # Above crotch: N_pel = 2 * M_out = 56 verts around waist/hips.
    # At crotch: 1 clean stitched rise seam (M_in - 1 = 11 interior verts) bridges front-midline to back-midline.
    M_out = 28
    M_in = 12
    n_pel = 2 * M_out
    n_leg = M_out + M_in

    verts_tr = []
    faces = []
    pelvis_rings = []

    thetas_pel = np.linspace(0.0, 2.0 * math.pi, n_pel, endpoint=False)
    for ri in range(i_crotch + 1):
        y = float(ys[ri])
        radii = measure_ring_radii(0.0, y, 0.0, thetas_pel, side_filter=0, y_band=0.024)
        is_wb = y >= y_wb_bot - 1e-4
        wb_t = np.clip((y_top - y) / (y_top - y_wb_bot), 0.0, 1.0)
        gather_env = math.exp(-((max(0.0, y_wb_bot - y)) / 0.065) ** 2) * (0.0 if is_wb else 1.0)
        # Athletic tailored ease: snug waistband (+8.5 mm over tucked singlet!), +11-16 mm tailored drape over seat/hips
        hip_ease = 0.0085 if is_wb else (0.0095 + 0.0095 * float(smoothstep(y_wb_bot - y, 0.0, 0.14)))

        ring_idx = []
        for ti, th in enumerate(thetas_pel):
            dx, dz = math.cos(th), math.sin(th)
            r = radii[ti] + hip_ease
            if is_wb:
                ch = math.sin(wb_t * 3.0 * math.pi)
                r += 0.0024 * abs(ch) - 0.0014 * (1.0 - abs(ch))
                r += 0.0008 * math.sin(th * 26.0)
            else:
                # Subtle organic waistband gathers right below elastic (real fold crispness comes from textile.webp!)
                g_wave = 0.0016 * math.sin(th * 16.0 + 0.6 * math.sin(th * 3.0))
                r += gather_env * g_wave

            z_est = dz * r
            if not is_wb:
                # Subtle 3D pintuck ridge (crisp stitch groove comes from textile.webp!)
                pt_dist = min(abs(abs(z_est) - 0.082), 0.05)
                r += 0.0018 * math.exp(-(pt_dist / 0.0048) ** 2) * float(smoothstep(y_wb_bot - y, 0.0, 0.025))

            verts_tr.append((dx * r, y, dz * r))
            ring_idx.append(len(verts_tr) - 1)
        pelvis_rings.append(ring_idx)

    for ri in range(len(pelvis_rings) - 1):
        r0, r1 = pelvis_rings[ri], pelvis_rings[ri + 1]
        for ti in range(n_pel):
            t1 = (ti + 1) % n_pel
            faces.append((r0[ti], r1[ti], r1[t1], r0[t1]))

    # Clean stitched crotch seam at z=0 connecting front-midline to back-midline
    last_pel = pelvis_rings[-1]
    p_front = np.array(verts_tr[last_pel[0]])
    p_back = np.array(verts_tr[last_pel[M_out]])
    crotch_line = [last_pel[0]]
    for k in range(1, M_in):
        t = k / M_in
        pt = p_front * (1.0 - t) + p_back * t
        pt[1] = y_crotch - 0.005 * math.sin(math.pi * t)
        pt[2] = 0.0
        verts_tr.append((float(pt[0]), float(pt[1]), 0.0))
        crotch_line.append(len(verts_tr) - 1)
    crotch_line.append(last_pel[M_out])

    # Build Right (s=+1) and Left (s=-1) legs cleanly using per-leg polar measurement!
    for s in (1, -1):
        if s == 1:
            # Right leg CCW from top: front -> outer right (+Z) -> back -> crotch seam (back -> front)
            top_ring = [last_pel[i] for i in range(M_out + 1)] + list(reversed(crotch_line[1:-1]))
        else:
            # Left leg CCW from top: front -> crotch seam (front -> back) -> back -> outer left (-Z) -> front
            top_ring = [last_pel[0]] + crotch_line[1:-1] + [last_pel[i % n_pel] for i in range(M_out, 2 * M_out)]
        assert len(top_ring) == n_leg
        leg_rings = [top_ring]

        c0 = leg_center(y_crotch, s)
        ring_angles = np.array(
            [math.atan2(verts_tr[vi][2] - c0[2], verts_tr[vi][0] - c0[0]) for vi in top_ring],
            dtype=np.float64,
        )
        # Compute actual top_ring radii so rings blend seamlessly from crotch down into tailored legs!
        top_radii = np.array(
            [math.hypot(verts_tr[vi][0] - c0[0], verts_tr[vi][2] - c0[2]) for vi in top_ring],
            dtype=np.float64,
        )

        for ri in range(i_crotch + 1, n_y):
            y = float(ys[ri])
            ctr = leg_center(y, s)
            radii = measure_ring_radii(ctr[0], y, ctr[2], ring_angles, side_filter=s, y_band=0.024)

            t_leg = (y_crotch - y) / max(y_crotch - y_bot, 1e-4)
            # Tailored athletic trouser ease: +15 mm thigh -> +11 mm tapered calf -> +10 mm cuff over sock
            ease = 0.0155 * (1.0 - 0.32 * t_leg) + 0.0040 * math.exp(-((t_leg - 0.50) / 0.16) ** 2)
            r_target = radii + ease

            # Blend smoothly out of top_ring over the first 4 rings (~6 cm below crotch) for zero seam step!
            blend_top = float(1.0 - smoothstep(t_leg, 0.0, 0.075))
            r_here = top_radii * blend_top + r_target * (1.0 - blend_top)
            is_cuff = y <= y_cuff_top + 1e-4

            ring_idx = []
            for ti, ang in enumerate(ring_angles):
                dx, dz = math.cos(ang), math.sin(ang)
                r = float(r_here[ti])

                # Subtle 3D pintuck ridge + smooth tailored athletic drape (ZERO artificial periodic rings!
                # Real photographed satin folds come from web/cast/textile.webp panels 6 & 7!)
                front_d = abs(math.atan2(math.sin(ang), math.cos(ang)))
                back_d = abs(math.atan2(math.sin(ang - math.pi), math.cos(ang - math.pi)))
                r += 0.0018 * (math.exp(-(front_d / 0.065) ** 2) + math.exp(-(back_d / 0.065) ** 2))

                # Gentle natural silhouette drape swell at behind-knee & ankle cuff pool only (non-periodic!)
                knee_env = math.exp(-((t_leg - 0.49) / 0.13) ** 2)
                back_env = 0.20 + 0.80 * max(0.0, -dx)
                ankle_env = math.exp(-((t_leg - 0.91) / 0.06) ** 2)
                r += knee_env * back_env * 0.0028 * math.sin((t_leg - 0.49) * 18.0)
                r += ankle_env * 0.0025

                if is_cuff:
                    cuff_t = (y_cuff_top - y) / max(y_cuff_top - y_bot, 1e-4)
                    r += -0.0016 * math.exp(-(cuff_t / 0.20) ** 2) + 0.0018 * float(smoothstep(cuff_t, 0.15, 0.55))

                px = ctr[0] + dx * r
                pz = ctr[2] + dz * r
                # Keep inner thighs cleanly separated (zero inter-leg overlap!)
                min_z = 0.003 + 0.007 * float(smoothstep(t_leg, 0.0, 0.08))
                if s == 1 and pz < min_z:
                    pz = min_z
                elif s == -1 and pz > -min_z:
                    pz = -min_z

                verts_tr.append((px, y, pz))
                ring_idx.append(len(verts_tr) - 1)
            leg_rings.append(ring_idx)

        for ri in range(len(leg_rings) - 1):
            r0, r1 = leg_rings[ri], leg_rings[ri + 1]
            for ti in range(n_leg):
                t1 = (ti + 1) % n_leg
                faces.append((r0[ti], r1[ti], r1[t1], r0[t1]))

    v_bl = tramped_to_blender_world(np.asarray(verts_tr, dtype=np.float64))
    mesh = bpy.data.meshes.new("Trousers")
    mesh.from_pydata([tuple(p) for p in v_bl], [], faces)
    mesh.update()

    # Light 2-pass tangential smoothing strictly on interior rings (keeps waistband & pintucks sharp!)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    # Clean Front/Back Split Planar UV matching web/cast/drape.js exact per-leg unwrap!
    # Left half [0.0..0.5] = Front panel (textile.webp panel 6), Right half [0.5..1.0] = Back panel (panel 7).
    mesh.uv_layers.new(name="UVMap")
    uv_layer = mesh.uv_layers.active.data
    for poly in mesh.polygons:
        poly.use_smooth = True
        fcx = sum(mesh.vertices[mesh.loops[li].vertex_index].co.x for li in poly.loop_indices) / len(poly.loop_indices)
        is_front_f = fcx >= 0.0
        for li in poly.loop_indices:
            v = mesh.vertices[mesh.loops[li].vertex_index]
            cx, cy, cz = v.co.x, v.co.z, -v.co.y
            # Match drape.js leg unwrap: above crotch map waist width; below crotch unwrap each leg cleanly into half-panel!
            t_c = float(smoothstep(-cy, 0.015, 0.165))
            side = -1.0 if cz < 0.0 else 1.0
            z_abs = cz * side
            ctr_z = 0.086 - 0.024 * float(smoothstep(-cy, 0.19, 0.46)) - 0.010 * float(smoothstep(-cy, 0.61, 0.82))
            leg_x = cx + 0.018 * math.exp(-(((cy + 0.57) / 0.125) ** 2))
            leg_y = z_abs - ctr_z
            across = 0.25 + 0.25 * float(np.clip(leg_y / max(0.028, math.hypot(leg_x, leg_y)), -1.0, 1.0))
            pel_u = 0.5 * cz / max(0.045, math.hypot(cx, cz))
            u_chart = (1.0 - t_c) * pel_u + t_c * (side * across)
            # Front panel: chart.x = 0.5 - u_chart in [0..1] -> [0.0..0.5]
            # Back panel:  chart.x = 0.5 + u_chart in [0..1] -> [0.5..1.0]
            cx_panel = float(np.clip(0.5 - u_chart, 0.01, 0.99)) if is_front_f else float(np.clip(0.5 + u_chart, 0.01, 0.99))
            u = (0.5 * cx_panel) if is_front_f else (0.5 + 0.5 * cx_panel)
            vv = float(np.clip((y_top - cy) / (y_top - y_bot), 0.005, 0.995))
            uv_layer[li].uv = (u, vv)

    obj = bpy.data.objects.new("Trousers", mesh)
    bpy.context.collection.objects.link(obj)

    # Bake real Cycles AO + crisp 2K tailored satin fold normal & micro-shade maps!
    bake_trouser_ao(obj, TEX_DIR / "trousers_ao.jpg", res=1024)
    bake_trouser_tailoring_maps(
        TEX_DIR / "trousers_normal.jpg",
        TEX_DIR / "trousers_albedo.jpg",
        res=2048,
    )

    sol = obj.modifiers.new("Thick", "SOLIDIFY")
    sol.thickness = 0.0022
    sol.offset = 1.0
    sol.use_rim = True
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier="Thick")

    t_pts_bl = np.array([v.co[:] for v in obj.data.vertices], dtype=np.float64)
    t_W = np.zeros((len(t_pts_bl), 47), dtype=np.float64)
    y_tr_b, z_tr_b = b_pts_bl[:, 2], -b_pts_bl[:, 1]
    y_tr_t, z_tr_t = t_pts_bl[:, 2], -t_pts_bl[:, 1]

    mask_pel_t = y_tr_t >= y_crotch - 0.015
    mask_r_t = (~mask_pel_t) & (z_tr_t >= 0.0)
    mask_l_t = (~mask_pel_t) & (z_tr_t < 0.0)
    mask_r_b = (y_tr_b < y_crotch + 0.06) & (z_tr_b >= -0.005)
    mask_l_b = (y_tr_b < y_crotch + 0.06) & (z_tr_b <= 0.005)

    if mask_pel_t.any():
        t_W[mask_pel_t] = transfer_weights_nearest(b_pts_bl, body_W47, t_pts_bl[mask_pel_t], k=6)
    if mask_r_t.any():
        t_W[mask_r_t] = transfer_weights_nearest(b_pts_bl[mask_r_b], body_W47[mask_r_b], t_pts_bl[mask_r_t], k=6)
    if mask_l_t.any():
        t_W[mask_l_t] = transfer_weights_nearest(b_pts_bl[mask_l_b], body_W47[mask_l_b], t_pts_bl[mask_l_t], k=6)

    adj = [[] for _ in range(len(t_pts_bl))]
    for poly in obj.data.polygons:
        vs = list(poly.vertices)
        for i in range(len(vs)):
            a_i, b_i = vs[i], vs[(i + 1) % len(vs)]
            adj[a_i].append(b_i)
            adj[b_i].append(a_i)
    for _ in range(4):
        W_next = t_W.copy()
        for vi, nbs in enumerate(adj):
            if nbs:
                W_next[vi] = 0.55 * t_W[vi] + 0.45 * t_W[nbs].mean(axis=0)
        t_W = W_next / np.maximum(W_next.sum(axis=1, keepdims=True), 1e-8)

    assign_cast_attrs(obj.data, t_W)
    print(f"Built clean manifold Trousers: {len(obj.data.vertices)} verts, {len(obj.data.polygons)} faces")
    return obj


def bake_trouser_ao(trousers_obj, out_path, res=1024):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 24
    mat = bpy.data.materials.new("BakeTrouserAO")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 16
    ao.inputs["Distance"].default_value = 0.16
    nt.links.new(ao.outputs["AO"], emit.inputs["Color"])
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])

    bake_img = bpy.data.images.new("BakeTrAO", res, res, alpha=False)
    bake_img.colorspace_settings.name = "Non-Color"
    tn = nt.nodes.new("ShaderNodeTexImage")
    tn.image = bake_img
    nt.nodes.active = tn

    trousers_obj.data.materials.clear()
    trousers_obj.data.materials.append(mat)
    bpy.ops.object.select_all(action="DESELECT")
    trousers_obj.select_set(True)
    bpy.context.view_layer.objects.active = trousers_obj
    scene.render.bake.margin = 10
    bpy.ops.object.bake(type="EMIT")

    px = np.array(bake_img.pixels[:], dtype=np.float32).reshape(res, res, 4)[:, :, :3]
    save_img_np(px, out_path, fmt="JPEG", quality=92, is_srgb=False)
    trousers_obj.data.materials.clear()
    bpy.data.images.remove(bake_img)
    bpy.data.materials.remove(mat)


def bake_trouser_tailoring_maps(normal_path, albedo_path, res=2048):
    """Build crisp photographic 2048×2048 competition satin trouser normal & albedo-microshade
    maps directly from Tramped's real photographed web/cast/textile.webp panels 6 (Front) & 7 (Back),
    fused with Poly Haven CC0 crepe_satin micro-weave normals!
    ZERO synthetic periodic quilting — 100% real photographed satin drapery on our 3D trouser mesh!
    """
    textile_path = REPO_REFS / "textile.webp"
    if not textile_path.exists():
        raise FileNotFoundError(f"Expected real photographic textile.webp at {textile_path}")

    tex = load_img_np(textile_path)[:, :, :3]
    th, tw = tex.shape[:2]
    # Note: Blender load_img_np has row 0 = bottom (cuff, v_gl=0) and row th-1 = top (waistband, v_gl=1)!
    # In our Trousers mesh UV, vv=0 is waistband (row 0) and vv=1 is cuff (row res-1),
    # so flip vertical axis ([::-1]) so row 0 of our output image = waistband (top of textile.webp)!
    p_start = int(round(tw * 6.0 / 8.0))
    panels67 = tex[::-1, p_start:tw, :]  # Front panel (left half) + Back panel (right half), waist at row 0!

    # Smooth bilinear-like upsample of panels67 (512×1024 -> res × res)
    ph, pw = panels67.shape[:2]
    ys_f = np.linspace(0.0, ph - 1.0, res, dtype=np.float32)
    xs_f = np.linspace(0.0, pw - 1.0, res, dtype=np.float32)
    y0 = np.floor(ys_f).astype(np.int32)
    x0 = np.floor(xs_f).astype(np.int32)
    y1 = np.minimum(y0 + 1, ph - 1)
    x1 = np.minimum(x0 + 1, pw - 1)
    fy = (ys_f - y0)[:, None, None]
    fx = (xs_f - x0)[None, :, None]
    c00 = panels67[np.ix_(y0, x0)]
    c10 = panels67[np.ix_(y1, x0)]
    c01 = panels67[np.ix_(y0, x1)]
    c11 = panels67[np.ix_(y1, x1)]
    sampled = (c00 * (1.0 - fx) + c01 * fx) * (1.0 - fy) + (c10 * (1.0 - fx) + c11 * fx) * fy

    # Exact drape.js channel decode (web/cast/drape.js lines 9, 55-59):
    plate = (sampled * 255.0 - 128.0) / 127.0
    thread = (plate[:, :, 0] * 1.0 - plate[:, :, 1] * 1.44 + plate[:, :, 2] * 0.44) * 0.4964
    h_fold = (plate[:, :, 1] + 0.509 * thread) * 0.0034  # crisp satin height relief in metres

    # Light 1-px denoise before gradient so JPEG/WebP block edges never create stepped normals
    h_smooth = box_blur_rgb(h_fold[:, :, None], 1)[:, :, 0]
    px_m_u = 0.96 / res
    px_m_v = 0.968 / res
    dh_du = (np.roll(h_smooth, -1, axis=1) - np.roll(h_smooth, 1, axis=1)) / (2.0 * px_m_u)
    dh_dv = (np.roll(h_smooth, -1, axis=0) - np.roll(h_smooth, 1, axis=0)) / (2.0 * px_m_v)
    # Zero gradients across the front/back panel split (x = res//2)
    dh_du[:, res // 2 - 4 : res // 2 + 4] = 0.0

    fold_nx = np.clip(-dh_du * 1.15, -0.86, 0.86)
    fold_ny = np.clip(-dh_dv * 1.15, -0.86, 0.86)
    fold_nz = np.sqrt(np.maximum(0.10, 1.0 - np.minimum(0.90, fold_nx * fold_nx + fold_ny * fold_ny)))

    # Fuse with tiled Poly Haven CC0 crepe_satin weave normal (14×14 repeats)
    satin_src = load_img_np(FABRICS_DIR / "crepe_satin/nor_gl.jpg")[:, :, :3] * 2.0 - 1.0
    sw = 256
    s_small = satin_src[:: satin_src.shape[0] // sw, :: satin_src.shape[1] // sw, :]
    s_tile = np.tile(s_small, (res // sw, res // sw, 1))[:res, :res, :]

    nx = fold_nx + s_tile[:, :, 0] * 0.22
    ny = fold_ny + s_tile[:, :, 1] * 0.22
    nz = np.maximum(0.18, fold_nz * np.maximum(0.25, s_tile[:, :, 2]))
    nlen = np.maximum(np.sqrt(nx * nx + ny * ny + nz * nz), 1e-6)
    nrm_out = np.stack([nx / nlen, ny / nlen, nz / nlen], axis=2) * 0.5 + 0.5
    save_img_np(nrm_out, normal_path, fmt="JPEG", quality=95, is_srgb=False)

    # Photographed satin fold shading from drape.js (`paint *= max(0.63, 1 + 1.10 * 0.59 * thread)`)
    shade = np.clip(1.0 + 0.62 * thread, 0.68, 1.08)
    base_col = np.array([0.855, 0.850, 0.842], dtype=np.float32)[None, None, :]
    cool_val = np.where(shade[:, :, None] < 0.96, np.array([0.975, 0.985, 1.015], dtype=np.float32)[None, None, :], 1.0)
    alb_out = np.clip(base_col * shade[:, :, None] * cool_val, 0.0, 1.0)
    save_img_np(alb_out, albedo_path, fmt="JPEG", quality=94, is_srgb=True)
    print(f"Baked 2K photographic satin trousers normal & albedo from textile.webp -> {normal_path.name}")


def build_socks(body_obj, body_W47):
    """Build real competition knitted gymnastics socks with 100% smooth rounded forefoot
    (bridges all 5 toes with a per-foot convex-hull voxel envelope — ZERO toe-glove bumps!)."""
    b_pts_bl = np.array([v.co[:] for v in body_obj.data.vertices], dtype=np.float64)
    sock_objs = []

    for s, tag in [(1, "R"), (-1, "L")]:
        # 1. Extract this foot's body mesh (y_tr < -0.745, right: -bl.y >= 0, left: -bl.y < 0)
        bm = bmesh.new()
        bm.from_mesh(body_obj.data)
        bm.verts.ensure_lookup_table()
        keep_f = []
        for f in bm.faces:
            cy = sum(v.co.z for v in f.verts) / len(f.verts)
            cz = sum(-v.co.y for v in f.verts) / len(f.verts)
            if cy < -0.742 and ((s == 1 and cz >= -0.005) or (s == -1 and cz <= 0.005)):
                keep_f.append(f)
        keep_set = set(keep_f)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f not in keep_set], context="FACES")
        loose = [v for v in bm.verts if not v.link_faces]
        if loose:
            bmesh.ops.delete(bm, geom=loose, context="VERTS")

        # 2. Compute 3D convex hull of the entire forefoot + toes (x_tr > 0.012, y_tr < -0.840)
        #    and merge it into the same mesh BEFORE voxel remeshing -> completely bridges all 5 toe clefts!
        ff_pts = [v.co.copy() for v in bm.verts if v.co.x > 0.010 and v.co.z < -0.840]
        if len(ff_pts) >= 12:
            bm_h = bmesh.new()
            for p in ff_pts:
                bm_h.verts.new(p)
            bmesh.ops.convex_hull(bm_h, input=bm_h.verts)
            # Push forefoot hull slightly outward (+2.0 mm) so knit sock neatly clears all toes
            bmesh.ops.recalc_face_normals(bm_h, faces=bm_h.faces)
            bm_h.normal_update()
            for v in bm_h.verts:
                v.co += v.normal * 0.0022
            # Copy hull faces into main foot bmesh
            vmap = {}
            for v in bm_h.verts:
                vmap[v] = bm.verts.new(v.co)
            for f in bm_h.faces:
                try:
                    bm.faces.new([vmap[v] for v in f.verts])
                except ValueError:
                    pass
            bm_h.free()

        # Close the top ankle opening so voxel remesh sees a watertight solid volume!
        bm.edges.ensure_lookup_table()
        top_bedges = [e for e in bm.edges if e.is_boundary]
        if top_bedges:
            bmesh.ops.holes_fill(bm, edges=top_bedges, sides=0)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

        tmp_m = bpy.data.meshes.new(f"Sock_{tag}")
        bm.to_mesh(tmp_m)
        bm.free()
        tmp_o = bpy.data.objects.new(f"Sock_{tag}", tmp_m)
        bpy.context.collection.objects.link(tmp_o)
        bpy.context.view_layer.objects.active = tmp_o

        # 3. Watertight Voxel Remesh (3.6 mm) + Smooth -> 100% smooth knit sock envelope with ZERO toe clefts!
        rem = tmp_o.modifiers.new("Rem", "REMESH")
        rem.mode = "VOXEL"
        rem.voxel_size = 0.0036
        rem.use_smooth_shade = True
        bpy.ops.object.modifier_apply(modifier="Rem")

        sm = tmp_o.modifiers.new("Sm", "SMOOTH")
        sm.factor = 0.55
        sm.iterations = 8
        bpy.ops.object.modifier_apply(modifier="Sm")

        # 4. Trim top cap cleanly at ankle cuff y = -0.758, add knit offset + subtle ankle creases!
        bm2 = bmesh.new()
        bm2.from_mesh(tmp_o.data)
        bm2.normal_update()
        cap_f = [f for f in bm2.faces if (sum(v.co.z for v in f.verts) / len(f.verts)) > -0.758]
        bmesh.ops.delete(bm2, geom=cap_f, context="FACES")
        loose2 = [v for v in bm2.verts if not v.link_faces]
        if loose2:
            bmesh.ops.delete(bm2, geom=loose2, context="VERTS")
        bm2.normal_update()
        for v in bm2.verts:
            cx, cy, cz = v.co.x, v.co.z, -v.co.y
            ankle_env = float(smoothstep(cy, -0.875, -0.800))
            crease = ankle_env * 0.0012 * math.sin(cy * 210.0 + cx * 22.0)
            v.co += v.normal * (0.0022 + crease)
        bm2.to_mesh(tmp_o.data)
        bm2.free()
        tmp_o.data.update()

        dec = tmp_o.modifiers.new("Dec", "DECIMATE")
        dec.ratio = 0.45
        bpy.ops.object.modifier_apply(modifier="Dec")

        sol = tmp_o.modifiers.new("Thick", "SOLIDIFY")
        sol.thickness = 0.0018
        sol.offset = 1.0
        sol.use_rim = True
        bpy.ops.object.modifier_apply(modifier="Thick")
        sock_objs.append(tmp_o)

    # Join Left & Right socks into one clean Socks object!
    bpy.ops.object.select_all(action="DESELECT")
    for o in sock_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = sock_objs[0]
    bpy.ops.object.join()
    obj = sock_objs[0]
    obj.name = "Socks"
    mesh = obj.data
    mesh.name = "Socks"

    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    uv_layer = mesh.uv_layers.active.data
    for poly in mesh.polygons:
        poly.use_smooth = True
        for li in poly.loop_indices:
            v = mesh.vertices[mesh.loops[li].vertex_index]
            cx, cy, cz = v.co.x, v.co.z, -v.co.y
            side_c = 0.095 if cz >= 0.0 else -0.095
            u = (math.atan2(cz - side_c, cx) / (2.0 * math.pi)) % 1.0
            uv_layer[li].uv = (u * 2.5, (cy + 0.95) * 4.5)

    s_pts = np.array([v.co[:] for v in obj.data.vertices], dtype=np.float64)
    s_W = transfer_weights_nearest(b_pts_bl, body_W47, s_pts, k=4)
    assign_cast_attrs(obj.data, s_W)
    print(f"Built real smooth-toe knitted Socks: {len(obj.data.vertices)} verts, {len(obj.data.polygons)} faces")
    return obj


# ---------------------------------------------------------------------------
# 6. Layered Curly Alpha Hair Cards + Feathered Scalp Cap
# ---------------------------------------------------------------------------

def build_hair_cards(body_obj, neck_y):
    b_pts_bl = np.array([v.co[:] for v in body_obj.data.vertices], dtype=np.float64)
    head_mask = b_pts_bl[:, 2] > neck_y + 0.06
    hc_x = float(np.median(b_pts_bl[head_mask, 0]))
    y_top = float(b_pts_bl[head_mask, 2].max())

    def hairline_density(x_tr, y_tr, z_tr):
        az = abs(z_tr)
        front_cut = (y_top - 0.066) + 0.010 * math.exp(-((az - 0.048) / 0.024) ** 2) - 0.008 * math.exp(-(az / 0.028) ** 2)
        back_t = float(smoothstep(hc_x + 0.035 - x_tr, 0.0, 0.095))
        nape_cut = (y_top - 0.145) + 0.015 * float(smoothstep(az, 0.025, 0.068))
        ear_arc = (y_top - 0.100) * float(smoothstep(az, 0.056, 0.072)) * (1.0 - float(smoothstep(hc_x - 0.03 - x_tr, 0.0, 0.04)))
        cut_y = max(front_cut * (1.0 - back_t) + nape_cut * back_t, ear_arc)
        return float(smoothstep(y_tr, cut_y - 0.006, cut_y + 0.016))

    bm = bmesh.new()
    bm.from_mesh(body_obj.data)
    bm.verts.ensure_lookup_table()
    keep_f = [f for f in bm.faces if max(hairline_density(v.co.x, v.co.z, -v.co.y) for v in f.verts) > 0.04]
    keep_set = set(keep_f)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f not in keep_set], context="FACES")
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.normal_update()

    cap_alpha = []
    for v in bm.verts:
        d = hairline_density(v.co.x, v.co.z, -v.co.y)
        v.co += v.normal * (0.0010 + 0.0018 * d)
        cap_alpha.append(d)

    cap_mesh = bpy.data.meshes.new("HairCap")
    bm.to_mesh(cap_mesh)
    bm.free()
    for poly in cap_mesh.polygons:
        poly.use_smooth = True
    vcol = cap_mesh.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="POINT")
    vc_arr = np.zeros((len(cap_mesh.vertices), 4), dtype=np.float32)
    for i, a in enumerate(cap_alpha):
        vc_arr[i] = (0.038, 0.022, 0.014, a)
    vcol.data.foreach_set("color", vc_arr.ravel())

    cap_obj = bpy.data.objects.new("HairCap", cap_mesh)
    bpy.context.collection.objects.link(cap_obj)
    W_head_cap = np.zeros((len(cap_mesh.vertices), 47), dtype=np.float64)
    W_head_cap[:, 4] = 1.0
    assign_cast_attrs(cap_obj.data, W_head_cap)

    rng = random.Random(202609)
    cand_faces = []
    cand_weights = []
    for poly in cap_mesh.polygons:
        vs = [cap_mesh.vertices[vi] for vi in poly.vertices]
        c_pos = sum((v.co for v in vs), Vector()) / len(vs)
        dens = hairline_density(c_pos.x, c_pos.z, -c_pos.y)
        if dens < 0.06:
            continue
        cand_faces.append((vs, c_pos, poly.normal.normalized(), dens))
        cand_weights.append(poly.area * (0.35 + 0.65 * dens))

    total_w = sum(cand_weights)
    cdf = np.cumsum([w / total_w for w in cand_weights])

    card_verts, card_uvs, card_faces, card_colors = [], [], [], []
    n_cards = 1520
    segs_l = 6

    for ci in range(n_cards):
        fi = min(int(np.searchsorted(cdf, rng.random())), len(cand_faces) - 1)
        vs, _, f_nrm, dens = cand_faces[fi]
        r1, r2 = rng.random(), rng.random()
        if r1 + r2 > 1.0:
            r1, r2 = 1.0 - r1, 1.0 - r2
        p0 = vs[0].co * (1.0 - r1 - r2) + vs[1].co * r1 + vs[2].co * r2
        nrm = f_nrm.normalized()

        y_tr = p0.z
        is_crown = y_tr > y_top - 0.065
        is_edge = dens < 0.48

        if is_edge:
            col_idx = 5 if rng.random() < 0.78 else rng.choice([3, 4])
            layer = 0
        else:
            layer = 0 if ci < int(n_cards * 0.42) else (1 if ci < int(n_cards * 0.78) else 2)
            col_idx = rng.choice([0, 1, 2]) if layer == 0 else (rng.choice([3, 4, 2]) if layer == 1 else rng.choice([4, 5]))

        down = Vector((0.0, 0.0, -1.0))
        fwd = Vector((1.0, 0.0, 0.0))
        tang = down * (0.32 if is_crown else 0.90) + fwd * (0.58 if is_crown else 0.10)
        tang = tang + Vector((rng.gauss(0, 0.58), rng.gauss(0, 0.58), rng.gauss(0, 0.48))) * (0.85 if is_crown else 0.42)
        tang = tang - nrm * tang.dot(nrm)
        if tang.length < 1e-5:
            tang = Vector((1.0, 0.0, 0.0)).cross(nrm)
        tang.normalize()
        bitang = nrm.cross(tang).normalized()

        if is_edge:
            length = rng.uniform(0.016, 0.029)
            width = rng.uniform(0.009, 0.014)
            arch_h = rng.uniform(0.003, 0.008)
        elif is_crown:
            length = rng.uniform(0.036, 0.056)
            width = rng.uniform(0.013, 0.021) * (0.80 if layer == 2 else 1.0)
            arch_h = rng.uniform(0.014, 0.026) + layer * 0.004
        else:
            length = rng.uniform(0.024, 0.042)
            width = rng.uniform(0.011, 0.017)
            arch_h = rng.uniform(0.008, 0.016) + layer * 0.003

        curl_turns = rng.uniform(0.85, 1.55) * (1.0 if rng.random() < 0.5 else -1.0)
        twist_max = rng.uniform(-0.95, 0.95)
        u0 = col_idx / 6.0 + 0.003
        u1 = (col_idx + 1) / 6.0 - 0.003
        if rng.random() < 0.5:
            u0, u1 = u1, u0

        # Deep rich dark espresso-brown matching upper.png (never dusty/washed-out!)
        tint_v = 0.24 + 0.18 * rng.random()
        tint_warm = 1.04 + 0.16 * rng.random()
        card_tint = (tint_v * tint_warm, tint_v * 0.88, tint_v * 0.78, 1.0)
        root_p = p0 - nrm * 0.0015 + nrm * (layer * 0.0026)
        v_base = len(card_verts)

        for k in range(segs_l + 1):
            t = k / segs_l
            arc_out = math.sin(math.pi * (t ** 0.78)) * arch_h + (0.0035 * t)
            lat_curl = math.sin(t * math.pi * 1.55 * abs(curl_turns)) * (0.0095 * t) * math.copysign(1.0, curl_turns)
            along = length * (t - 0.18 * (t ** 2.5))
            center = root_p + tang * along + bitang * lat_curl + nrm * arc_out
            tw = twist_max * t
            side_vec = (bitang * math.cos(tw) + nrm * math.sin(tw)).normalized()
            half_w = 0.5 * width * (0.78 + 0.22 * math.sin(math.pi * t))
            pL = center - side_vec * half_w
            pR = center + side_vec * half_w
            card_verts.append((pL.x, pL.y, pL.z))
            card_verts.append((pR.x, pR.y, pR.z))
            card_uvs.append((u0, t))
            card_uvs.append((u1, t))
            root_shade = 0.58 + 0.42 * (t ** 0.7)
            c_here = (card_tint[0] * root_shade, card_tint[1] * root_shade, card_tint[2] * root_shade, 1.0)
            card_colors.append(c_here)
            card_colors.append(c_here)

        for k in range(segs_l):
            i0 = v_base + 2 * k
            card_faces.append((i0, i0 + 1, i0 + 3, i0 + 2))

    cards_mesh = bpy.data.meshes.new("HairCards")
    cards_mesh.from_pydata(card_verts, [], card_faces)
    cards_mesh.update()
    cards_mesh.uv_layers.new(name="UVMap")
    c_uv = cards_mesh.uv_layers.active.data
    for poly in cards_mesh.polygons:
        poly.use_smooth = True
        for li in poly.loop_indices:
            c_uv[li].uv = card_uvs[cards_mesh.loops[li].vertex_index]
    c_col = cards_mesh.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="POINT")
    c_col.data.foreach_set("color", np.asarray(card_colors, dtype=np.float32).ravel())

    cards_obj = bpy.data.objects.new("HairCards", cards_mesh)
    bpy.context.collection.objects.link(cards_obj)
    W_head_cards = np.zeros((len(cards_mesh.vertices), 47), dtype=np.float64)
    W_head_cards[:, 4] = 1.0
    assign_cast_attrs(cards_obj.data, W_head_cards)
    print(f"Built real HairCap ({len(cap_mesh.vertices)}v) + HairCards ({n_cards} curly ribbons, {len(cards_mesh.polygons)} quads)")
    return cap_obj, cards_obj


def cull_buried_body_skin(body_obj):
    bm = bmesh.new()
    bm.from_mesh(body_obj.data)
    bm.verts.ensure_lookup_table()
    # Cull ONLY deeply buried under-trouser legs, bare feet covered by Socks, and deep waist/mid-chest
    # strictly inside the Singlet (never touch shoulder/strap/neckline skin so zero gaps can ever open!).
    del_f = []
    for f in bm.faces:
        cy = sum(v.co.z for v in f.verts) / len(f.verts)
        cz = sum(-v.co.y for v in f.verts) / len(f.verts)
        az = abs(cz)
        if az > 0.24 and cy > -0.25:
            continue
        if -0.755 < cy < -0.135:
            del_f.append(f)
        elif cy < -0.840:
            del_f.append(f)
        elif 0.135 < cy < 0.345 and az < 0.165:
            del_f.append(f)
        elif 0.345 <= cy < 0.415 and az < 0.105:
            del_f.append(f)
    bmesh.ops.delete(bm, geom=del_f, context="FACES")
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.to_mesh(body_obj.data)
    bm.free()
    body_obj.data.update()
    print(f"Culled buried torso/legs/feet: Body now {len(body_obj.data.vertices)} verts, {len(body_obj.data.polygons)} faces")


def copy_fabric_textures():
    specs = [("crepe_satin", "satin"), ("cotton_jersey", "jersey"), ("ribbed_corduroy", "knit")]
    for src_name, dst_pref in specs:
        for ch, out_ch in [("nor_gl", "normal"), ("Rough", "roughness"), ("AO", "ao")]:
            src = FABRICS_DIR / src_name / f"{ch}.jpg"
            if not src.exists():
                continue
            im = bpy.data.images.load(str(src))
            im.scale(1024, 1024)
            px = np.array(im.pixels[:], dtype=np.float32).reshape(1024, 1024, 4)[:, :, :3]
            bpy.data.images.remove(im)
            save_img_np(px, TEX_DIR / f"{dst_pref}_{out_ch}.jpg", fmt="JPEG", quality=90, is_srgb=False)
    for fn in ("hair_albedo_alpha.png", "hair_normal.png", "hair_ao_rough.png"):
        shutil.copy2(HAIR_ATLAS / fn, TEX_DIR / fn)


def setup_blender_preview_materials(body_obj, singlet_obj, trousers_obj, socks_obj, cap_obj, cards_obj):
    def load_tex(nt, path, non_color=False, x=-600, y=0):
        tn = nt.nodes.new("ShaderNodeTexImage")
        tn.location = (x, y)
        im = bpy.data.images.load(str(path), check_existing=True)
        if non_color:
            im.colorspace_settings.name = "Non-Color"
        tn.image = im
        return tn

    # Body Skin
    m_skin = bpy.data.materials.new("Skin_UV_PBR")
    m_skin.use_nodes = True
    nt = m_skin.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    t_alb = load_tex(nt, TEX_DIR / "skin_albedo.jpg", False, -600, 300)
    t_nrm = load_tex(nt, TEX_DIR / "skin_normal.jpg", True, -600, -100)
    t_rgh = load_tex(nt, TEX_DIR / "skin_roughness.jpg", True, -600, 100)
    nrm_node = nt.nodes.new("ShaderNodeNormalMap")
    nrm_node.inputs["Strength"].default_value = 0.85
    nt.links.new(t_alb.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(t_rgh.outputs["Color"], bsdf.inputs["Roughness"])
    nt.links.new(t_nrm.outputs["Color"], nrm_node.inputs["Color"])
    nt.links.new(nrm_node.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Subsurface Weight"].default_value = 0.28
    bsdf.inputs["Subsurface Scale"].default_value = 0.008
    bsdf.inputs["Subsurface Radius"].default_value = (1.0, 0.35, 0.18)
    bsdf.inputs["Coat Weight"].default_value = 0.07
    bsdf.inputs["Coat Roughness"].default_value = 0.32
    body_obj.data.materials.clear()
    body_obj.data.materials.append(m_skin)

    # Singlet
    m_sing = bpy.data.materials.new("Singlet_Jersey_PBR")
    m_sing.use_nodes = True
    nt = m_sing.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    t_sa = load_tex(nt, TEX_DIR / "singlet_albedo.jpg", False, -600, 300)
    t_sn = load_tex(nt, TEX_DIR / "jersey_normal.jpg", True, -600, -100)
    t_sr = load_tex(nt, TEX_DIR / "jersey_roughness.jpg", True, -600, 100)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (12.0, 12.0, 1.0)
    nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], t_sn.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], t_sr.inputs["Vector"])
    nrm_s = nt.nodes.new("ShaderNodeNormalMap")
    nrm_s.inputs["Strength"].default_value = 0.45
    nt.links.new(t_sa.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(t_sr.outputs["Color"], bsdf.inputs["Roughness"])
    nt.links.new(t_sn.outputs["Color"], nrm_s.inputs["Color"])
    nt.links.new(nrm_s.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Sheen Weight"].default_value = 0.18
    singlet_obj.data.materials.clear()
    singlet_obj.data.materials.append(m_sing)

    # Trousers
    m_tr = bpy.data.materials.new("Trousers_Satin_PBR")
    m_tr.use_nodes = True
    nt = m_tr.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    t_tao = load_tex(nt, TEX_DIR / "trousers_ao.jpg", True, -600, 300)
    t_tn = load_tex(nt, TEX_DIR / "satin_normal.jpg", True, -600, -100)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (14.0, 14.0, 1.0)
    nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], t_tn.inputs["Vector"])
    mix_c = nt.nodes.new("ShaderNodeMix")
    mix_c.data_type = "RGBA"
    mix_c.blend_type = "MULTIPLY"
    mix_c.inputs["Factor"].default_value = 0.72
    mix_c.inputs[6].default_value = (0.83, 0.82, 0.80, 1.0)
    nt.links.new(t_tao.outputs["Color"], mix_c.inputs[7])
    nt.links.new(mix_c.outputs[2], bsdf.inputs["Base Color"])
    nrm_t = nt.nodes.new("ShaderNodeNormalMap")
    nrm_t.inputs["Strength"].default_value = 0.35
    nt.links.new(t_tn.outputs["Color"], nrm_t.inputs["Color"])
    nt.links.new(nrm_t.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.44
    bsdf.inputs["Sheen Weight"].default_value = 0.28
    trousers_obj.data.materials.clear()
    trousers_obj.data.materials.append(m_tr)

    # Socks
    m_sk = bpy.data.materials.new("Socks_Knit_PBR")
    m_sk.use_nodes = True
    nt = m_sk.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.86, 0.85, 0.83, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.78
    bsdf.inputs["Sheen Weight"].default_value = 0.32
    t_kn = load_tex(nt, TEX_DIR / "knit_normal.jpg", True, -600, -100)
    nrm_k = nt.nodes.new("ShaderNodeNormalMap")
    nrm_k.inputs["Strength"].default_value = 0.55
    nt.links.new(t_kn.outputs["Color"], nrm_k.inputs["Color"])
    nt.links.new(nrm_k.outputs["Normal"], bsdf.inputs["Normal"])
    socks_obj.data.materials.clear()
    socks_obj.data.materials.append(m_sk)

    # Scalp Cap
    m_cap = bpy.data.materials.new("HairCap_Mat")
    m_cap.use_nodes = True
    nt = m_cap.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    vc = nt.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Col"
    nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(vc.outputs["Alpha"], bsdf.inputs["Alpha"])
    bsdf.inputs["Roughness"].default_value = 0.65
    cap_obj.data.materials.clear()
    cap_obj.data.materials.append(m_cap)

    # Hair Cards
    m_hc = bpy.data.materials.new("HairCards_PBR")
    m_hc.use_nodes = True
    nt = m_hc.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    t_ha = load_tex(nt, TEX_DIR / "hair_albedo_alpha.png", False, -600, 300)
    t_hn = load_tex(nt, TEX_DIR / "hair_normal.png", True, -600, -100)
    vc = nt.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Col"
    mix_h = nt.nodes.new("ShaderNodeMix")
    mix_h.data_type = "RGBA"
    mix_h.blend_type = "MULTIPLY"
    mix_h.inputs["Factor"].default_value = 1.0
    nt.links.new(t_ha.outputs["Color"], mix_h.inputs[6])
    nt.links.new(vc.outputs["Color"], mix_h.inputs[7])
    nt.links.new(mix_h.outputs[2], bsdf.inputs["Base Color"])
    nt.links.new(t_ha.outputs["Alpha"], bsdf.inputs["Alpha"])
    nrm_h = nt.nodes.new("ShaderNodeNormalMap")
    nrm_h.inputs["Strength"].default_value = 0.75
    nt.links.new(t_hn.outputs["Color"], nrm_h.inputs["Color"])
    nt.links.new(nrm_h.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.38
    cards_obj.data.materials.clear()
    cards_obj.data.materials.append(m_hc)


def render_cycles_sanity(out_path):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 48
    scene.cycles.use_denoising = True
    scene.render.film_transparent = False
    scene.view_settings.view_transform = "AgX"

    world = bpy.data.worlds.new("Studio")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (0.72, 0.67, 0.62, 1.0)
    bg.inputs["Strength"].default_value = 0.42

    def add_area(name, loc, rot, energy, size, color):
        ld = bpy.data.lights.new(name, "AREA")
        ld.energy = energy
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        lo.location = loc
        lo.rotation_euler = rot
        bpy.context.collection.objects.link(lo)

    add_area("Key", (2.2, -1.6, 1.8), (math.radians(58), 0.0, math.radians(126)), 420, 1.3, (1.0, 0.97, 0.93))
    add_area("Rim", (-1.8, 1.4, 1.5), (math.radians(68), 0.0, math.radians(-52)), 280, 1.0, (0.90, 0.95, 1.0))
    add_area("Fill", (1.6, 2.0, 0.5), (math.radians(82), 0.0, math.radians(-140)), 90, 2.2, (0.96, 0.93, 0.90))

    cam_d = bpy.data.cameras.new("Cam")
    cam_d.lens = 72
    cam_o = bpy.data.objects.new("Cam", cam_d)
    bpy.context.collection.objects.link(cam_o)
    scene.camera = cam_o

    def look_at(obj, eye, target):
        obj.location = Vector(eye)
        obj.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()

    # Shot 1: full body 3/4 (framed head-to-toe!)
    p1 = str(OUT_DIR / "_tmp_full.png")
    look_at(cam_o, (3.15, -1.40, 0.10), (0.0, 0.0, -0.02))
    scene.render.resolution_x = 640
    scene.render.resolution_y = 960
    scene.render.filepath = p1
    bpy.ops.render.render(write_still=True)

    # Shot 2: close-up head + curly hair + faceless profile + shoulders/singlet!
    p2 = str(OUT_DIR / "_tmp_upper.png")
    look_at(cam_o, (1.35, -0.62, 0.68), (0.0, 0.0, 0.56))
    scene.render.resolution_x = 640
    scene.render.resolution_y = 960
    scene.render.filepath = p2
    bpy.ops.render.render(write_still=True)

    combo = np.concatenate([load_img_np(p1)[:, :, :3], load_img_np(p2)[:, :, :3]], axis=1)
    save_img_np(combo, out_path, fmt="PNG", is_srgb=True)
    os.remove(p1)
    os.remove(p2)
    print(f"Saved Cycles sanity render -> {out_path}")


def main():
    human, rig = create_mpfb_athlete()
    delete_helper_geometry(human)

    W47_base = extract_tramped_weights(human, n_bones=47)
    pts_tr, neck_y = retarget_body_to_tramped(human, rig, W47_base)

    # Unparent from MPFB2 rig, apply retargeted Tramped coords, attach 47 bone groups BEFORE cutting face!
    human.parent = None
    for m in list(human.modifiers):
        human.modifiers.remove(m)
    bpy.data.objects.remove(rig, do_unlink=True)

    v_bl = tramped_to_blender_world(pts_tr)
    human.matrix_world = Matrix.Identity(4)
    for i, p in enumerate(v_bl):
        human.data.vertices[i].co = Vector((float(p[0]), float(p[1]), float(p[2])))
    human.data.update()

    # Keep `ears` and `lips` vertex groups temporarily for faceless head cutter, AND add 47 bone groups at indices 0..46!
    ear_verts = []
    lip_verts = []
    if "ears" in human.vertex_groups:
        ei = human.vertex_groups["ears"].index
        ear_verts = [v.index for v in human.data.vertices if any(g.group == ei and g.weight > 0.05 for g in v.groups)]
    if "lips" in human.vertex_groups:
        li = human.vertex_groups["lips"].index
        lip_verts = [v.index for v in human.data.vertices if any(g.group == li and g.weight > 0.05 for g in v.groups)]

    human.vertex_groups.clear()
    vgs = [human.vertex_groups.new(name=f"b{b:02d}") for b in range(47)]
    for vi in range(len(human.data.vertices)):
        top4 = np.argsort(-W47_base[vi])[:4]
        for b in top4:
            w = float(W47_base[vi, b])
            if w > 1e-4:
                vgs[b].add([vi], w, "REPLACE")
    vg_ears = human.vertex_groups.new(name="ears")
    if ear_verts:
        vg_ears.add(ear_verts, 1.0, "REPLACE")
    vg_lips = human.vertex_groups.new(name="lips")
    if lip_verts:
        vg_lips.add(lip_verts, 1.0, "REPLACE")

    # Cut open eye sockets / nose / mouth & cap with smooth convex faceless shield!
    face_mask = cut_and_cap_faceless_head(human, neck_y)

    # Remove utility groups so only b00..b46 remain before Subdiv 1
    human.vertex_groups.remove(human.vertex_groups["ears"])
    human.vertex_groups.remove(human.vertex_groups["lips"])

    # Prepare spotless 2K faceless photographic skin maps (+ real forearm hair/freckle detail from elbow.png)!
    prepare_skin_textures(human, face_mask, W47_base)

    for poly in human.data.polygons:
        poly.use_smooth = True

    sub = human.modifiers.new("Subdiv", "SUBSURF")
    sub.levels = 1
    sub.render_levels = 1
    bpy.context.view_layer.objects.active = human
    bpy.ops.object.modifier_apply(modifier="Subdiv")

    nv = len(human.data.vertices)
    W47_sub = np.zeros((nv, 47), dtype=np.float64)
    for v in human.data.vertices:
        for g in v.groups:
            if g.group < 47:
                W47_sub[v.index, g.group] = g.weight
    s = W47_sub.sum(axis=1, keepdims=True)
    W47_sub[s[:, 0] < 1e-6, 0] = 1.0
    W47_sub /= np.maximum(W47_sub.sum(axis=1, keepdims=True), 1e-8)

    bake_cycles_ao_and_thickness(human, TEX_DIR / "skin_ao_thick.jpg", res=1024)

    singlet_obj = build_singlet(human, W47_sub)
    trousers_obj = build_tailored_trousers(human, W47_sub)
    socks_obj = build_socks(human, W47_sub)
    cap_obj, cards_obj = build_hair_cards(human, neck_y)

    cull_buried_body_skin(human)
    nv2 = len(human.data.vertices)
    W47_final = np.zeros((nv2, 47), dtype=np.float64)
    for v in human.data.vertices:
        for g in v.groups:
            if g.group < 47:
                W47_final[v.index, g.group] = g.weight
    s2 = W47_final.sum(axis=1, keepdims=True)
    W47_final[s2[:, 0] < 1e-6, 0] = 1.0
    W47_final /= np.maximum(W47_final.sum(axis=1, keepdims=True), 1e-8)
    assign_cast_attrs(human.data, W47_final)
    human.name = "Body"

    copy_fabric_textures()
    setup_blender_preview_materials(human, singlet_obj, trousers_obj, socks_obj, cap_obj, cards_obj)

    glb_path = OUT_DIR / "male-uv-proof.glb"
    bpy.ops.object.select_all(action="DESELECT")
    for o in (human, singlet_obj, trousers_obj, socks_obj, cap_obj, cards_obj):
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(glb_path),
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=True,
        export_attributes=True,
        export_materials="PLACEHOLDER",
    )
    print(f"Exported browser GLB -> {glb_path} ({glb_path.stat().st_size / 1024:.1f} KB)")

    render_cycles_sanity(OUT_DIR / "cycles_check.png")


if __name__ == "__main__":
    main()
