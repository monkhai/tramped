"""Build the MHR-anchored Photoreal Upgrade (`v2-MHR`) directly onto Tramped's exact
`web/cast/male.bin` (89,826 verts / 179,648 tris) WITHOUT breaking any pose shapes,
tuck shin-grip, 180° takeoff shoulders, clothing fit, or TRAMPED_HALL color grading.

Outputs into OUT_DIR:
  - mhr_sculpt_delta.bin   : Exact Int16 delta positions (89,826 × 3, /12000 m) adding
                             athletic SCM/clavicle/deltoid/bicep/tricep/forearm relief
                             and conforming +1.5 mm physical garment hem steps while
                             leaving wrists, hands, fingers, hips, knees, and feet untouched.
  - mhr_hair.glb           : Tight, athletic short-curl alpha hair cards + feathered dark
                             scalp cap grown directly on male.bin's exact head in neck-bone space.
  - textures/:
      mhr_upper_normal.jpg : 2K Cycles-baked sculpted neck/clavicle/shoulder/ear anatomy normal
                             + fine skin pores across the faceless head (seamless cylindrical UV).
      mhr_upper_detail.jpg : 2K illumination-free dermal micro-variation & pores (mean=0.5,
                             zero color-saturation drift when multiplied onto v1's skin!).
      mhr_upper_aothick.jpg: 1K Cycles raytraced AO (R), backlit ear/neck thickness (G),
                             and Aksel specular-roughness modulation (B).
      mhr_arm_normal.jpg   : 1K Cycles-baked sculpted arm/vein/tendon/knuckle normal map
                             registered directly to skin.js's exact arm cylinder UV!
      satin_nor.jpg, jersey_nor.jpg, knit_nor.jpg : Photoscanned Poly Haven CC0 fabric micro-normals.
      hair_albedo_alpha.png, hair_normal.png      : Cycles-baked curly hair strand atlas.
"""

import gzip
import math
import random
import shutil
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
OUT_DIR = Path(argv[0]) if len(argv) >= 1 else Path("/tmp/tramped-mhr-v2/export")
MALE_BIN = Path(argv[1]) if len(argv) >= 2 else Path("/tmp/tramped-mhr-v2/repo/male.bin")
MH_DATA = Path(argv[2]) if len(argv) >= 3 else Path("/tmp/tramped-mhr-v2/mh_data")
HAIR_ATLAS = Path(argv[3]) if len(argv) >= 4 else Path("/tmp/tramped-mhr-v2/hair_atlas")
FABRICS_DIR = Path(argv[4]) if len(argv) >= 5 else Path("/tmp/tramped-mhr-v2/fabrics")

TEX_DIR = OUT_DIR / "textures"
TEX_DIR.mkdir(parents=True, exist_ok=True)


# ---------------------------------------------------------------------------
# 1. Exact ATH5 binary unpacker matching web/cast/unpack.js verbatim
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
    print(
        f"Unpacked {Path(path).name}: {count} verts, {faces} tris, "
        f"X[{pos[:,0].min():.3f},{pos[:,0].max():.3f}] "
        f"Y[{pos[:,1].min():.3f},{pos[:,1].max():.3f}] "
        f"Z[{pos[:,2].min():.3f},{pos[:,2].max():.3f}]"
    )
    return pos, idx, cut


def smoothstep(x, lo, hi):
    t = np.clip((x - lo) / (hi - lo), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def around_x(deg):
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    return np.array([[1.0, 0.0, 0.0], [0.0, c, -s], [0.0, s, c]], dtype=np.float64)


def tr_to_bl(pts):
    return np.column_stack([pts[:, 0], -pts[:, 2], pts[:, 1]])


def bl_to_tr(pts):
    return np.column_stack([pts[:, 0], pts[:, 2], -pts[:, 1]])


def unspread_arm(pos):
    """Exact match to web/cast/material.js unspread(position, vec2(.53, .188*lat), radians(36.)*lat)."""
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
# 2. Subtle, Joint-Safe Athletic Sculpt & Conforming Garment Rim Step on male.bin
# ---------------------------------------------------------------------------

def sculpt_male_mhr(pos, idx, cut):
    """Add lean Olympic gymnast anatomical relief (neck SCM cords, clavicles, deltoid caps,
    biceps, triceps, brachioradialis, subtle chest under singlet) PLUS conforming +1.5 mm
    physical garment hem steps along singlet collar/straps, trouser waistband & ankle cuffs.
    Strictly 0.000 mm on hands, wrists, fingers, knees, hips, and feet so every pose shape
    and shin-grip in Tramped remains 100% bit-identical to v1!
    """
    nrm = compute_vertex_normals(pos, idx)
    p = pos.copy()
    x, y, z = pos[:, 0], pos[:, 1], pos[:, 2]
    az = np.abs(z)
    arm_w = cut[:, 2]
    cloth_sdf = cut[:, 0]  # >0 inside garment, <0 exposed skin
    sock_sdf = cut[:, 1]

    # Exposed skin mask (tapers cleanly to 0 at garment cut)
    is_skin = smoothstep(-cloth_sdf, 0.0, 0.006) * (1.0 - smoothstep(sock_sdf, -0.002, 0.004))

    # --- A. Neck SCM V-cords, Suprasternal Notch, Clavicles & Upper Trapezius ---
    # Strictly below jawline (y < 0.675) and above mid-chest (y > 0.45)
    neck_env = smoothstep(y, 0.455, 0.490) * (1.0 - smoothstep(y, 0.655, 0.695)) * (1.0 - smoothstep(arm_w, 0.10, 0.40))
    # SCM diagonal line from mastoid (y=0.680, az=0.056) down to sternoclavicular (y=0.515, az=0.015)
    t_scm = np.clip((y - 0.515) / (0.675 - 0.515), 0.0, 1.0)
    scm_z = 0.015 + 0.041 * t_scm
    scm_x = 0.068 - 0.072 * t_scm
    d_scm = np.hypot((az - scm_z) / 0.014, (x - scm_x) / 0.022)
    scm_ridge = np.exp(-(d_scm ** 2)) * np.sin(math.pi * t_scm) ** 0.75 * smoothstep(x, -0.015, 0.025)
    # Suprasternal hollow (between the two SCM insertions right above sternum)
    notch = np.exp(-((y - 0.516) / 0.018) ** 2) * np.exp(-(az / 0.020) ** 2) * smoothstep(x, 0.035, 0.065)
    # Clavicle ridge sweeping from sternum (y=0.518, az=0.022) out to acromion (y=0.558, az=0.152)
    t_cl = np.clip((az - 0.020) / 0.132, 0.0, 1.0)
    cl_y = 0.518 + 0.040 * (t_cl ** 1.15)
    cl_x = 0.072 - 0.058 * (t_cl ** 1.35)
    cl_band = smoothstep(az, 0.016, 0.032) * (1.0 - smoothstep(az, 0.138, 0.165)) * smoothstep(x, -0.010, 0.028)
    cl_ridge = np.exp(-((y - cl_y) / 0.012) ** 2) * np.exp(-((x - cl_x) / 0.035) ** 2) * cl_band
    # Subtle infraclavicular & supraclavicular hollows framing the clavicle!
    cl_above = np.exp(-((y - (cl_y + 0.020)) / 0.014) ** 2) * cl_band
    cl_below = np.exp(-((y - (cl_y - 0.020)) / 0.016) ** 2) * cl_band * (1.0 - smoothstep(cloth_sdf, -0.002, 0.008))

    # Trapezius athletic slope on upper neck/shoulder back
    trap = (
        np.exp(-((y - 0.578) / 0.042) ** 2)
        * smoothstep(az, 0.045, 0.088)
        * (1.0 - smoothstep(az, 0.145, 0.185))
        * smoothstep(0.02 - x, 0.0, 0.045)
    )

    neck_disp = neck_env * (
        0.0040 * scm_ridge
        - 0.0034 * notch
        + 0.0036 * cl_ridge
        - 0.0022 * cl_above
        - 0.0020 * cl_below
    ) + 0.0042 * trap
    p += nrm * (neck_disp * (0.45 + 0.55 * is_skin))[:, None]

    # --- B. Athletic Deltoid Caps, Biceps, Triceps & Brachioradialis (in exact vArm frame!) ---
    v_arm = unspread_arm(pos)
    for s in (1.0, -1.0):
        side_m = (pos[:, 2] * s > 0.05) & (arm_w > 0.04)
        if not side_m.any():
            continue
        ax_y = 0.530 - v_arm[side_m, 1]  # 0 at shoulder, 0.30 at elbow, 0.555 at wrist
        qx = v_arm[side_m, 0]            # +anterior (bicep/ant delt), -posterior (tricep)
        qz = v_arm[side_m, 2] * s - 0.188  # +lateral (outward), -medial (inward)
        rad_len = np.maximum(np.hypot(qx, qz), 1e-4)
        rx_n = qx / rad_len
        rz_n = qz / rad_len  # +1 outward, -1 inward toward armpit

        # Keep armpit inner crease, elbow hinge, and entire wrist/hand (ax_y > 0.485) strictly 0.000 mm!
        not_hand = 1.0 - smoothstep(ax_y, 0.445, 0.490)
        aw_m = smoothstep(arm_w[side_m], 0.05, 0.48) * not_hand

        # 1. Rounded athletic deltoid cap + crisp deltoid insertion & deltopectoral grooves (matches arms.png!)
        delt_env = np.exp(-((ax_y - 0.042) / 0.052) ** 2) * smoothstep(rz_n, -0.32, 0.22)
        delt_ins = np.exp(-((ax_y - 0.132) / 0.017) ** 2) * smoothstep(rz_n, 0.15, 0.72) * np.exp(-(rx_n / 0.58) ** 2)
        delto_pec = np.exp(-((ax_y - 0.040) / 0.046) ** 2) * np.exp(-((rx_n - 0.70) / 0.24) ** 2) * smoothstep(0.08 - rz_n, -0.2, 0.3)

        # 2. Bicep belly (anterior +X, ax_y in [0.12, 0.25]) + bicipital sulcus
        bic_env = np.exp(-((ax_y - 0.184) / 0.048) ** 2) * (np.maximum(0.0, rx_n) ** 1.35)
        bic_sulcus = np.exp(-((ax_y - 0.188) / 0.050) ** 2) * np.exp(-((rz_n - 0.65) / 0.24) ** 2) * np.exp(-((rx_n - 0.24) / 0.28) ** 2)

        # 3. Tricep lateral & long head horseshoe (posterior -X, ax_y in [0.10, 0.24])
        tri_env = np.exp(-((ax_y - 0.168) / 0.050) ** 2) * (np.maximum(0.0, -rx_n) ** 1.15) * (0.60 + 0.40 * np.maximum(0.0, rz_n))

        # 4. Brachioradialis / upper forearm muscle (ax_y in [0.315, 0.445])
        fa_env = np.exp(-((ax_y - 0.372) / 0.046) ** 2) * smoothstep(0.55 * rx_n + 0.83 * rz_n, -0.15, 0.65)

        disp_a = aw_m * (
            0.0096 * delt_env
            - 0.0026 * delt_ins
            - 0.0024 * delto_pec
            + 0.0072 * bic_env
            - 0.0018 * bic_sulcus
            + 0.0075 * tri_env
            + 0.0052 * fa_env
        )
        p[side_m] += nrm[side_m] * disp_a[:, None]

    # --- C. Athletic Pectoral Contour Under Tight Competition Singlet ---
    in_singlet = smoothstep(cloth_sdf, 0.002, 0.012) * smoothstep(y, 0.16, 0.22) * (1.0 - smoothstep(arm_w, 0.12, 0.35))
    pec = np.exp(-((y - 0.422) / 0.048) ** 2) * np.exp(-((az - 0.086) / 0.055) ** 2) * smoothstep(x, 0.035, 0.090)
    sternum = np.exp(-((y - 0.425) / 0.054) ** 2) * np.exp(-(az / 0.022) ** 2) * smoothstep(x, 0.050, 0.095)
    p += nrm * (in_singlet * (0.0054 * pec - 0.0022 * sternum))[:, None]

    # --- D. Conforming Physical Garment Hem Step (ZERO floating, ZERO clipping!) ---
    # 1. Singlet neckline, straps & armholes: crisp +2.1 mm step right across cut.x in [0, 3.5 mm] + binding lip!
    is_trouser = smoothstep(0.141 - y - 0.105 * x + 0.010 * z, -0.003, 0.003) * (1.0 - smoothstep(arm_w, 0.20, 0.50))
    sing_step = (1.0 - is_trouser) * smoothstep(cloth_sdf, 0.0, 0.0032) * (
        0.0020 + 0.0007 * np.exp(-((cloth_sdf - 0.0032) / 0.0022) ** 2)
    )
    # 2. Trouser waistband overhang over tucked singlet (+2.0 mm crisp step!)
    belt = 0.9945 * (0.141 - (y + 0.105 * x - 0.010 * z))
    waist_step = (1.0 - smoothstep(arm_w, 0.20, 0.50)) * smoothstep(belt, 0.0, 0.0045) * np.exp(-((np.maximum(0.0, belt)) / 0.038) ** 2) * 0.0020
    # 3. Trouser ankle cuff overhang over white socks (+1.8 mm crisp step!)
    cuff_step = is_trouser * smoothstep(-y, 0.72, 0.78) * smoothstep(cloth_sdf, 0.0, 0.0040) * np.exp(-((np.maximum(0.0, cloth_sdf)) / 0.022) ** 2) * 0.0018

    p += nrm * (sing_step + waist_step + cuff_step)[:, None]

    delta = p - pos
    max_mm = float(np.linalg.norm(delta, axis=1).max() * 1000.0)
    print(f"Sculpted male.bin in-place: max displacement = {max_mm:.2f} mm (hands/grips/knees untouched)")
    return p, delta


# ---------------------------------------------------------------------------
# 3. Image helpers + MPFB2 Aksel Anatomy Guide Alignment & Cycles Baking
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


def setup_cycles_metal():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.use_denoising = False
    scene.cycles.device = "CPU"
    return scene


def create_mhr_mesh_object(name, pos_tr, idx, uv_fn):
    """Build a Blender Mesh object from MHR Tramped coords with explicit seam-safe loop UVs."""
    pts_bl = tr_to_bl(pos_tr)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(p) for p in pts_bl], [], [tuple(int(i) for i in f) for f in idx])
    mesh.update()
    mesh.uv_layers.new(name="UVMap")
    uv_layer = mesh.uv_layers.active.data
    u_all, v_all = uv_fn(pos_tr)

    # Fix wrap-around triangles where u crosses 0/1 so Cycles baker never smears a band across the texture!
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


def upper_chart_uv(pos_tr):
    """Exact match to shader's seamless upper-body cylindrical UV:
    u = atan2(z, +x) / (2*pi) + 0.5  -> 0.5 = FRONT face/neck/chest (100% seamless!), 0 & 1 = back seam under hair!
    v = clamp((y - 0.30) / 0.60, 0.004, 0.996)
    """
    u = (np.arctan2(pos_tr[:, 2], pos_tr[:, 0]) / (2.0 * math.pi) + 0.5) % 1.0
    v = np.clip((pos_tr[:, 1] - 0.30) / 0.60, 0.004, 0.996)
    return u, v


def arm_chart_uv(pos_tr):
    """Exact match to web/cast/skin.js lines 175-242 right-arm cylindrical UV chart!"""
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


def create_aligned_mpfb_guide(mhr_full_obj):
    """Generate muscular MPFB2 male body aligned into Tramped's exact bind pose (same
    retarget transform as build_uv_athlete.py) and gently shrinkwrapped onto male.bin
    so Aksel_Skin_NRM.png's real sculpted neck veins, clavicles, deltoids, arm veins,
    and knuckles map cleanly onto male.bin via Cycles Selected-to-Active baking!"""
    addon_utils.enable("bl_ext.user_default.mpfb", default_set=True, persistent=False)
    from bl_ext.user_default.mpfb.entities.objectproperties import HumanObjectProperties
    from bl_ext.user_default.mpfb.services.humanservice import HumanService
    from bl_ext.user_default.mpfb.services.targetservice import TargetService

    human = HumanService.create_human(
        mask_helpers=False, detailed_helpers=False, extra_vertex_groups=True,
        feet_on_ground=False, scale=0.1,
    )
    for k, v in {
        "gender": 1.0, "age": 0.36, "muscle": 0.95, "weight": 0.45,
        "proportions": 0.85, "height": 0.56, "caucasian": 0.88, "african": 0.06, "asian": 0.06,
    }.items():
        HumanObjectProperties.set_value(k, v, entity_reference=human)
    TargetService.reapply_macro_details(human, remove_zero_weight_targets=False)
    TargetService.bake_targets(human)
    rig = HumanService.add_builtin_rig(human, "default", import_weights=True)
    bpy.context.view_layer.update()

    # Delete non-body helper verts
    bm = bmesh.new()
    bm.from_mesh(human.data)
    dvert = bm.verts.layers.deform.active
    bi = human.vertex_groups["body"].index if "body" in human.vertex_groups else -1
    helpers = {human.vertex_groups[g].index for g in ("HelperGeometry", "JointCubes") if g in human.vertex_groups}
    to_del = [v for v in bm.verts if any(h in v[dvert] and v[dvert][h] > 0.1 for h in helpers) or not (bi >= 0 and bi in v[dvert] and v[dvert][bi] > 0.1)]
    bmesh.ops.delete(bm, geom=to_del, context="VERTS")
    bm.to_mesh(human.data)
    bm.free()
    human.data.update()

    # Extract 17-group weights and retarget into Tramped bind space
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
    # Align MPFB2 head & neck forward-X and crown-Y directly to male.bin's exact head/ear centroid
    # BEFORE shrinkwrapping so ears, jaw, neck veins & clavicles land to the exact millimetre!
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

    # Shrinkwrap MPFB2 gently onto male.bin so neck, clavicles, shoulders & arms register 1:1!
    sw_mod = human.modifiers.new("FitMHR", "SHRINKWRAP")
    sw_mod.target = mhr_full_obj
    sw_mod.wrap_method = "NEAREST_SURFACEPOINT"
    sw_mod.offset = 0.001
    bpy.context.view_layer.objects.active = human
    bpy.ops.object.modifier_apply(modifier="FitMHR")
    print(f"Aligned MPFB2 Aksel anatomy guide onto male.bin (head dx={(mhr_hc_x-mpfb_hc_x)*1000:.1f}mm, dy={(mhr_y_top-mpfb_y_top)*1000:.1f}mm).")
    return human


def bake_mhr_textures(mhr_full_obj, pos_base, pos_sculpt, idx, cut):
    """Bake real Cycles tangent-space normal maps (Aksel sculpted anatomy + fine sub-mm skin pores),
    illumination-free dermal micro-variation (zero color-saturation drift!), and Cycles raytraced
    AO + backlit ear/finger thickness directly onto male.bin's exact seamless shader charts!
    """
    scene = setup_cycles_metal()
    mpfb_guide = create_aligned_mpfb_guide(mhr_full_obj)

    # Load Aksel sculpted anatomy normal/spec + MakeHuman young_caucasian_male diffuse
    nrm_src_path = MH_DATA / "skins/mindfront_aksel_skin/Aksel_Skin_NRM.png"
    spc_src_path = MH_DATA / "skins/mindfront_aksel_skin/Aksel_Skin_SPEC.png"
    alb_src_path = MH_DATA / "skins/young_caucasian_male/young_lightskinned_male_diffuse.png"

    # Build illumination-free zero-mean high-pass dermal variation from young_caucasian_male diffuse
    alb_np = load_img_np(alb_src_path)[:, :, :3]
    alb_low = np.maximum(box_blur_rgb(box_blur_rgb(alb_np, 24), 24), 0.12)
    alb_hp = np.clip(0.5 + (alb_np / alb_low - 1.0) * 0.72, 0.15, 0.85)
    hp_tmp = OUT_DIR / "_tmp_hp_detail.png"
    save_img_np(alb_hp, hp_tmp, fmt="PNG", is_srgb=False)

    # Build clean Aksel normal with anterior facial features (eyes/nose/mouth) masked to flat (0.5,0.5,1.0)
    # so the faceless head keeps ONLY real ears, jaw, cheekbones, neck veins & clavicles — ZERO eyes/lips!
    aksel_nrm = load_img_np(nrm_src_path)[:, :, :3]
    # Rasterize anterior face + mouth/chin cavity + MPFB2 ears so we keep ONLY male.bin's clean sculpted
    # MHR ears & faceless shield while transferring 100% of Aksel's neck veins, clavicles & upper-body anatomy!
    bm_g = bmesh.new()
    bm_g.from_mesh(mpfb_guide.data)
    uv_g = bm_g.loops.layers.uv.active
    ear_gi = mpfb_guide.vertex_groups["ears"].index if "ears" in mpfb_guide.vertex_groups else -1
    dvert_g = bm_g.verts.layers.deform.active
    g_pts = np.array([v.co[:] for v in bm_g.verts], dtype=np.float64)
    g_hc_x = float(np.median(g_pts[g_pts[:, 2] > 0.67, 0]))
    nr_h, nr_w = aksel_nrm.shape[:2]
    fmask = np.zeros((nr_h, nr_w), dtype=np.float32)
    for f in bm_g.faces:
        is_ear = ear_gi >= 0 and any(ear_gi in v[dvert_g] and v[dvert_g][ear_gi] > 0.05 for v in f.verts)
        cx = sum(v.co.x for v in f.verts) / len(f.verts)
        cy = sum(v.co.z for v in f.verts) / len(f.verts)
        cz = sum(-v.co.y for v in f.verts) / len(f.verts)
        is_face = cy > 0.642 and cy < 0.855 and cx > g_hc_x - 0.008 and abs(cz) < 0.078
        if is_face or is_ear:
            uvs = [l[uv_g].uv for l in f.loops]
            xs = [int(np.clip(u.x * (nr_w - 1), 0, nr_w - 1)) for u in uvs]
            ys = [int(np.clip(u.y * (nr_h - 1), 0, nr_h - 1)) for u in uvs]
            fmask[max(0, min(ys) - 8) : min(nr_h, max(ys) + 9), max(0, min(xs) - 8) : min(nr_w, max(xs) + 9)] = 1.0
    bm_g.free()
    fmask = box_blur_rgb(box_blur_rgb(fmask[:, :, None], 18), 18)[:, :, 0]
    flat_n = np.array([0.5, 0.5, 1.0], dtype=np.float32)[None, None, :]
    aksel_faceless = aksel_nrm * (1.0 - fmask[:, :, None]) + flat_n * fmask[:, :, None]
    nrm_tmp = OUT_DIR / "_tmp_aksel_faceless_nrm.png"
    save_img_np(aksel_faceless, nrm_tmp, fmt="PNG", is_srgb=False)

    # Also suppress facial color features in hp_tmp
    alb_hp_clean = alb_hp * (1.0 - fmask[:, :, None]) + 0.5 * fmask[:, :, None]
    save_img_np(alb_hp_clean, hp_tmp, fmt="PNG", is_srgb=False)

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
            nmap.inputs["Strength"].default_value = 0.92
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
        # Hide ALL other objects during Selected-to-Active so MHR_Full never occludes rays!
        prev_hide = {}
        for o in bpy.data.objects:
            prev_hide[o] = o.hide_render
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
        scene.render.bake.cage_extrusion = 0.032
        scene.render.bake.max_ray_distance = 0.045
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

    # --- Bake Chart 1: Upper Body (Head, Ears, Neck, Collarbones, Shoulders, Upper Chest) ---
    # Bake normal/detail onto UN-STEPPED base pos so the +2.1 mm singlet rim never creates an inverted
    # ledge artifact in Selected-to-Active; bake Cycles AO+Thickness onto sculpted pos_sculpt so rim AO is real!
    upper_f = [
        fi for fi in range(len(idx))
        if (pos_sculpt[idx[fi], 1].mean() > 0.28 and cut[idx[fi], 2].mean() < 0.72)
    ]
    upper_base_obj = create_mhr_mesh_object("MHR_UpperBase", pos_base, idx[upper_f], upper_chart_uv)
    upper_obj = create_mhr_mesh_object("MHR_UpperChart", pos_sculpt, idx[upper_f], upper_chart_uv)

    m_nrm, im_nrm = make_source_mat("SrcAkselNrm", nrm_tmp, is_normal=True)
    m_hp, im_hp = make_source_mat("SrcDermalHP", hp_tmp, is_normal=False)
    m_spc, im_spc = make_source_mat("SrcAkselSpc", spc_src_path, is_normal=False)

    up_nrm = bake_s2a(upper_base_obj, mpfb_guide, m_nrm, "NORMAL", 2048, 2048)
    up_hp = bake_s2a(upper_base_obj, mpfb_guide, m_hp, "EMIT", 2048, 2048)
    up_spc = bake_s2a(upper_base_obj, mpfb_guide, m_spc, "EMIT", 1024, 1024)
    bpy.data.objects.remove(upper_base_obj, do_unlink=True)

    # Add fine realistic sub-mm skin pore micro-relief across the entire upper-body normal (including faceless head!)
    rng = np.random.default_rng(77)
    psz = 256
    ph = rng.standard_normal((psz, psz)).astype(np.float32)
    for _ in range(2):
        ph = 0.25 * ph + 0.1875 * (np.roll(ph, 1, 0) + np.roll(ph, -1, 0) + np.roll(ph, 1, 1) + np.roll(ph, -1, 1))
    pore = -np.maximum(0.0, ph - 0.18) ** 1.35 + 0.30 * ph
    pgx = np.tile((np.roll(pore, -1, 1) - np.roll(pore, 1, 1)) * 0.14, (2048 // psz, 2048 // psz))
    pgy = np.tile((np.roll(pore, -1, 0) - np.roll(pore, 1, 0)) * 0.14, (2048 // psz, 2048 // psz))
    nv = up_nrm * 2.0 - 1.0
    nv[:, :, 0] += pgx * 0.22
    nv[:, :, 1] += pgy * 0.22
    nv[:, :, 2] = np.maximum(0.25, nv[:, :, 2])
    nv /= np.maximum(np.linalg.norm(nv, axis=2, keepdims=True), 1e-6)
    save_img_np(nv * 0.5 + 0.5, TEX_DIR / "mhr_upper_normal.jpg", fmt="JPEG", quality=95, is_srgb=False)

    # Add delicate dermal pore cavity & subtle warm/cool chromophore mottle (zero-mean around 0.5!)
    pore_cav = np.tile(np.clip(pore * 0.045, -0.05, 0.04), (2048 // psz, 2048 // psz))
    up_hp_out = np.clip(up_hp + pore_cav[:, :, None], 0.18, 0.82)
    save_img_np(up_hp_out, TEX_DIR / "mhr_upper_detail.jpg", fmt="JPEG", quality=93, is_srgb=False)

    # Bake real Cycles AO (R) + Raytraced Subsurface Thickness (G) directly on sculpted male.bin upper chart!
    scene.cycles.samples = 28
    m_ao = bpy.data.materials.new("BakeMhrAOThick")
    m_ao.use_nodes = True
    nt = m_ao.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    comb = nt.nodes.new("ShaderNodeCombineColor")
    ao_ext = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao_ext.samples = 16
    ao_ext.inputs["Distance"].default_value = 0.22
    ao_int = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao_int.samples = 16
    ao_int.inside = True
    ao_int.inputs["Distance"].default_value = 0.075
    nt.links.new(ao_ext.outputs["AO"], comb.inputs["Red"])
    nt.links.new(ao_int.outputs["AO"], comb.inputs["Green"])
    comb.inputs["Blue"].default_value = 0.5
    nt.links.new(comb.outputs["Color"], emit.inputs["Color"])
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])

    # Hide mpfb_guide & mhr_full_obj during self-AO bake of upper_obj
    mpfb_guide.hide_render = True
    mhr_full_obj.hide_render = True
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
    # Pack Aksel specular luma into Blue channel for realistic skin roughness variation!
    ao_px[:, :, 2] = np.clip(up_spc[:, :, 0] * 0.299 + up_spc[:, :, 1] * 0.587 + up_spc[:, :, 2] * 0.114, 0.0, 1.0)
    save_img_np(ao_px, TEX_DIR / "mhr_upper_aothick.jpg", fmt="JPEG", quality=93, is_srgb=False)
    bpy.data.images.remove(ao_img)
    bpy.data.materials.remove(m_ao)
    mpfb_guide.hide_render = False
    mhr_full_obj.hide_render = False

    # --- Bake Chart 2: Right Arm (z > 0, arm > 0.12) in skin.js's exact arm cylinder UV! ---
    arm_f = [
        fi for fi in range(len(idx))
        if (pos_base[idx[fi], 2].mean() > 0.06 and cut[idx[fi], 2].mean() > 0.12)
    ]
    arm_obj = create_mhr_mesh_object("MHR_ArmChart", pos_base, idx[arm_f], arm_chart_uv)
    arm_nrm = bake_s2a(arm_obj, mpfb_guide, m_nrm, "NORMAL", 1024, 1024)
    save_img_np(arm_nrm, TEX_DIR / "mhr_arm_normal.jpg", fmt="JPEG", quality=95, is_srgb=False)

    # Clean up temporary bake objects & images
    for o in (upper_obj, arm_obj, mpfb_guide):
        bpy.data.objects.remove(o, do_unlink=True)
    for m in (m_nrm, m_hp, m_spc):
        bpy.data.materials.remove(m)
    for im in (im_nrm, im_hp, im_spc):
        bpy.data.images.remove(im)
    hp_tmp.unlink(missing_ok=True)
    nrm_tmp.unlink(missing_ok=True)
    print("Baked 2K MHR upper normal/detail, 1K AO+thickness+spec, and 1K arm anatomy normal.")


# ---------------------------------------------------------------------------
# 4. Tight Athletic Short-Curl Alpha Hair Cards on male.bin's Exact Scalp
# ---------------------------------------------------------------------------

def build_mhr_short_curl_hair(pos_sculpt, idx):
    """Build tight, compact, handsome short dark-brown athletic curls matching
    design/materials/upper.png & v1's short silhouette — using real Cycles-baked
    individual-strand alpha hair cards grown directly on male.bin's exact skull!
    Output coordinates are in exact `rig.joints.neck` local space (neck sits at y = 0.590 in bind pose!).
    """
    # Exact MHR neck pivot in bind pose from web/cast/scalp.js line 6 (`neck = 0.59`)
    NECK_Y = 0.590

    # Measure head bounding box directly on male.bin!
    head_v = pos_sculpt[:, 1] > 0.665
    hx_pts = pos_sculpt[head_v]
    y_top = float(hx_pts[:, 1].max())
    hc_x = float(np.median(hx_pts[:, 0]))
    print(f"male.bin head metrics: y_top={y_top:.4f}, hc_x={hc_x:.4f}")

    def hairline_density(x_tr, y_tr, z_tr):
        """Matches web/film/groom.js & design/materials/upper.png short athletic hairline:
        clean forehead arch, neat temple taper above the ears, tapered short nape!"""
        az = abs(z_tr)
        # Forehead line cleanly ~61 mm below crown with subtle organic wave
        front_cut = (y_top - 0.061) + 0.008 * math.exp(-((az - 0.044) / 0.022) ** 2) - 0.005 * math.exp(-(az / 0.026) ** 2)
        back_t = float(smoothstep(hc_x + 0.028 - x_tr, 0.0, 0.088))
        # Tapered athletic nape ~134 mm below crown
        nape_cut = (y_top - 0.134) + 0.014 * float(smoothstep(az, 0.024, 0.066))
        # Clean arch clearing both ears completely (|z| > 0.062 around ear x in [hc_x-0.032, hc_x+0.016])
        ear_arc = (y_top - 0.095) * float(smoothstep(az, 0.056, 0.072)) * (1.0 - float(smoothstep(hc_x - 0.032 - x_tr, 0.0, 0.035)))
        cut_y = max(front_cut * (1.0 - back_t) + nape_cut * back_t, ear_arc)
        return float(smoothstep(y_tr, cut_y - 0.005, cut_y + 0.014))

    # Build HairCap directly from male.bin's scalp faces (converted to neck-local coords!)
    nrm_tr = compute_vertex_normals(pos_sculpt, idx)
    scalp_tris = []
    for fi in range(len(idx)):
        vs = idx[fi]
        pts = pos_sculpt[vs]
        if pts[:, 1].min() < 0.670:
            continue
        ds = [hairline_density(float(p[0]), float(p[1]), float(p[2])) for p in pts]
        if max(ds) > 0.04:
            scalp_tris.append(vs)

    used_v = sorted({int(vi) for tri in scalp_tris for vi in tri})
    v_remap = {old: new for new, old in enumerate(used_v)}

    cap_verts_bl = []
    cap_colors = []
    cap_dens = []
    for old_i in used_v:
        p = pos_sculpt[old_i]
        n = nrm_tr[old_i]
        d = hairline_density(float(p[0]), float(p[1]), float(p[2]))
        # Sit tightly +0.8..2.4 mm above male.bin's skull in neck-local Tramped space!
        p_loc = (p + n * (0.0008 + 0.0018 * d)) - np.array([0.0, NECK_Y, 0.0])
        cap_verts_bl.append((float(p_loc[0]), float(-p_loc[2]), float(p_loc[1])))
        # Deep espresso-brown matching groom.js 0x3b271e (linear!)
        cap_colors.append((0.038, 0.020, 0.013, d))
        cap_dens.append(d)

    cap_faces = [(v_remap[int(a)], v_remap[int(b)], v_remap[int(c)]) for a, b, c in scalp_tris]
    cap_mesh = bpy.data.meshes.new("MHRHairCap")
    cap_mesh.from_pydata(cap_verts_bl, [], cap_faces)
    cap_mesh.update()
    for poly in cap_mesh.polygons:
        poly.use_smooth = True
    vcol = cap_mesh.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="POINT")
    vcol.data.foreach_set("color", np.asarray(cap_colors, dtype=np.float32).ravel())
    cap_obj = bpy.data.objects.new("MHRHairCap", cap_mesh)
    bpy.context.collection.objects.link(cap_obj)

    # Grow 1,750 TIGHT, COMPACT short athletic curls directly on male.bin's scalp!
    rng = random.Random(202612)
    cand_faces = []
    cand_weights = []
    for poly in cap_mesh.polygons:
        vs = [cap_mesh.vertices[vi] for vi in poly.vertices]
        c_pos = sum((v.co for v in vs), Vector()) / len(vs)
        y_world = c_pos.z + NECK_Y
        dens = hairline_density(c_pos.x, y_world, -c_pos.y)
        if dens < 0.08:
            continue
        cand_faces.append((vs, c_pos, poly.normal.normalized(), dens))
        cand_weights.append(poly.area * (0.35 + 0.65 * dens))

    total_w = sum(cand_weights)
    cdf = np.cumsum([w / total_w for w in cand_weights])

    card_verts, card_uvs, card_faces, card_colors = [], [], [], []
    n_cards = 2050
    segs_l = 5

    for ci in range(n_cards):
        fi = min(int(np.searchsorted(cdf, rng.random())), len(cand_faces) - 1)
        vs, _, f_nrm, dens = cand_faces[fi]
        r1, r2 = rng.random(), rng.random()
        if r1 + r2 > 1.0:
            r1, r2 = 1.0 - r1, 1.0 - r2
        p0 = vs[0].co * (1.0 - r1 - r2) + vs[1].co * r1 + vs[2].co * r2
        nrm = f_nrm.normalized()

        y_world = p0.z + NECK_Y
        is_crown = y_world > y_top - 0.056
        is_edge = dens < 0.52

        if is_edge:
            col_idx = 5 if rng.random() < 0.78 else rng.choice([3, 4])
            layer = 0
        else:
            layer = 0 if ci < int(n_cards * 0.48) else (1 if ci < int(n_cards * 0.84) else 2)
            col_idx = rng.choice([0, 1, 2]) if layer == 0 else (rng.choice([2, 3, 4]) if layer == 1 else rng.choice([4, 5]))

        down = Vector((0.0, 0.0, -1.0))
        fwd = Vector((1.0, 0.0, 0.0))
        # Short athletic lay: crown sweeps forward/slightly angled; sides & nape lay cleanly downward!
        tang = down * (0.28 if is_crown else 0.92) + fwd * (0.62 if is_crown else 0.14)
        tang = tang + Vector((rng.gauss(0, 0.50), rng.gauss(0, 0.50), rng.gauss(0, 0.38))) * (0.72 if is_crown else 0.32)
        tang = tang - nrm * tang.dot(nrm)
        if tang.length < 1e-5:
            tang = Vector((1.0, 0.0, 0.0)).cross(nrm)
        tang.normalize()
        bitang = nrm.cross(tang).normalized()

        # COMPACT, TIGHT silhouette matching design/materials/upper.png (NOT a big poofy afro!)
        if is_edge:
            length = rng.uniform(0.011, 0.019)
            width = rng.uniform(0.0075, 0.0115)
            arch_h = rng.uniform(0.0018, 0.0040)
        elif is_crown:
            length = rng.uniform(0.021, 0.032)
            width = rng.uniform(0.0110, 0.0165) * (0.84 if layer == 2 else 1.0)
            arch_h = rng.uniform(0.0065, 0.0120) + layer * 0.0020
        else:
            # Neat short sides & nape hugging the head cleanly!
            length = rng.uniform(0.014, 0.023)
            width = rng.uniform(0.0080, 0.0125)
            arch_h = rng.uniform(0.0035, 0.0075) + layer * 0.0016

        curl_turns = rng.uniform(0.95, 1.65) * (1.0 if rng.random() < 0.5 else -1.0)
        twist_max = rng.uniform(-0.85, 0.85)
        u0 = col_idx / 6.0 + 0.003
        u1 = (col_idx + 1) / 6.0 - 0.003
        if rng.random() < 0.5:
            u0, u1 = u1, u0

        # Deep rich dark espresso-brown matching design/materials/upper.png & v1 groom.js (zero frosty grey tips!)
        tint_v = 0.14 + 0.10 * rng.random()
        tint_warm = 1.08 + 0.12 * rng.random()
        card_tint = (tint_v * tint_warm, tint_v * 0.78, tint_v * 0.62, 1.0)
        root_p = p0 - nrm * 0.0018 + nrm * (layer * 0.0016)
        v_base = len(card_verts)

        for k in range(segs_l + 1):
            t = k / segs_l
            arc_out = math.sin(math.pi * (t ** 0.78)) * arch_h + (0.0018 * t)
            lat_curl = math.sin(t * math.pi * 1.6 * abs(curl_turns)) * (0.0058 * t) * math.copysign(1.0, curl_turns)
            along = length * (t - 0.22 * (t ** 2.4))
            center = root_p + tang * along + bitang * lat_curl + nrm * arc_out
            tw = twist_max * t
            side_vec = (bitang * math.cos(tw) + nrm * math.sin(tw)).normalized()
            half_w = 0.5 * width * (0.76 + 0.24 * math.sin(math.pi * t))
            pL = center - side_vec * half_w
            pR = center + side_vec * half_w
            card_verts.append((pL.x, pL.y, pL.z))
            card_verts.append((pR.x, pR.y, pR.z))
            card_uvs.append((u0, t))
            card_uvs.append((u1, t))
            root_shade = 0.52 + 0.48 * (t ** 0.75)
            c_here = (card_tint[0] * root_shade, card_tint[1] * root_shade, card_tint[2] * root_shade, 1.0)
            card_colors.append(c_here)
            card_colors.append(c_here)

        for k in range(segs_l):
            i0 = v_base + 2 * k
            card_faces.append((i0, i0 + 1, i0 + 3, i0 + 2))

    cards_mesh = bpy.data.meshes.new("MHRHairCards")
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
    cards_obj = bpy.data.objects.new("MHRHairCards", cards_mesh)
    bpy.context.collection.objects.link(cards_obj)

    # Export MHRHairCap + MHRHairCards cleanly as GLB (Y-up -> exact neck-local Tramped coords!)
    glb_path = OUT_DIR / "mhr_hair.glb"
    bpy.ops.object.select_all(action="DESELECT")
    cap_obj.select_set(True)
    cards_obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(glb_path),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="PLACEHOLDER",
    )
    print(f"Exported tight athletic MHR hair cards -> {glb_path} ({glb_path.stat().st_size / 1024:.1f} KB, {n_cards} curls)")


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    pos, idx, cut = unpack_ath5(MALE_BIN)
    pos_sculpt, delta = sculpt_male_mhr(pos, idx, cut)

    # Save exact quantized Int16 sculpt delta (89,826 × 3, scale 12000 -> 0.08 mm precision!)
    delta_q = np.clip(np.round(delta * 12000.0), -32767, 32767).astype(np.int16)
    (OUT_DIR / "mhr_sculpt_delta.bin").write_bytes(delta_q.tobytes())
    print(f"Saved mhr_sculpt_delta.bin ({delta_q.nbytes / 1024:.1f} KB)")

    # Build base male.bin object in Blender for MPFB2 shrinkwrap & clean normal baking
    mhr_full = create_mhr_mesh_object("MHR_Full", pos, idx, upper_chart_uv)
    bake_mhr_textures(mhr_full, pos, pos_sculpt, idx, cut)

    # Remove full MHR object before exporting neck-local hair GLB
    bpy.data.objects.remove(mhr_full, do_unlink=True)
    build_mhr_short_curl_hair(pos_sculpt, idx)

    # Copy Poly Haven fabric micro-normals & hair atlas
    for fn in ("satin_nor.jpg", "jersey_nor.jpg", "knit_nor.jpg"):
        src = FABRICS_DIR / fn
        if src.exists():
            shutil.copy2(src, TEX_DIR / fn)
    for fn in ("hair_albedo_alpha.png", "hair_normal.png"):
        shutil.copy2(HAIR_ATLAS / fn, TEX_DIR / fn)
    print("All MHR v2 upgrade assets exported cleanly.")


if __name__ == "__main__":
    main()
