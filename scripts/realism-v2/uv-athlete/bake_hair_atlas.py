"""Bake a realistic dark-brown curly athletic hair-card strand atlas in Blender Cycles.

Produces 6 vertical hair-lock strips across a 1024x1024 atlas:
  - Columns 0..2: dense curly core locks (strong root-to-tip taper, tight S/C curls)
  - Columns 3..4: medium loose wavy clumps (breaks up silhouette)
  - Column  5   : delicate wispy flyaways / baby hairs (hairline, temples, ears, nape)

Outputs:
  - hair_albedo_alpha.png : sRGB RGBA (individual dark-brown/chestnut strands + crisp alpha)
  - hair_normal.png       : Linear RGB tangent-space strand normals
  - hair_ao_rough.png     : Linear RGB (R = strand depth/AO, G = roughness, B = root-to-tip ramp)
"""

import math
import os
import random
import sys

import bpy
import numpy as np
from mathutils import Vector

OUT_DIR = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "/tmp/tramped-uv-proof/hair_atlas"
os.makedirs(OUT_DIR, exist_ok=True)
RES = 1024


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def configure_cycles(samples=32):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 1
    scene.cycles.transparent_max_bounces = 12
    scene.render.film_transparent = True
    scene.render.resolution_x = RES
    scene.render.resolution_y = RES
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    # Enable Metal GPU if available
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "METAL"
        prefs.get_devices()
        for dev in prefs.devices:
            dev.use = True
        scene.cycles.device = "GPU"
    except Exception:
        scene.cycles.device = "CPU"


def make_ortho_camera():
    cam_data = bpy.data.cameras.new("OrthoCam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 1.0
    cam_data.clip_start = 0.01
    cam_data.clip_end = 10.0
    cam_obj = bpy.data.objects.new("OrthoCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    # Atlas domain: X in [0, 1], Y in [0, 1], camera looks down -Z from Z = 1.0
    cam_obj.location = (0.5, 0.5, 1.0)
    cam_obj.rotation_euler = (0.0, 0.0, 0.0)
    bpy.context.scene.camera = cam_obj
    return cam_obj


def build_strand_geometry():
    """Build 6 vertical columns of curved 3D ribbon/tube hair strands in [0,1]x[0,1]."""
    rng = random.Random(202604)

    # 6 columns across X in [0, 1], each column width = 1/6
    col_specs = [
        # (n_strands, base_width, curl_freq, curl_amp, spread, radius_px, feather_root, is_wisp)
        (170, 0.132, 2.3, 0.019, 0.056, 0.0019, 0.10, False),  # 0: dense tight curl
        (165, 0.132, 2.7, 0.022, 0.055, 0.0018, 0.10, False),  # 1: dense S-curl
        (160, 0.130, 1.9, 0.017, 0.054, 0.0019, 0.11, False),  # 2: dense C-lock
        (115, 0.128, 2.1, 0.021, 0.050, 0.0016, 0.14, False),  # 3: medium curl clump
        (105, 0.126, 2.5, 0.024, 0.048, 0.0015, 0.15, False),  # 4: medium loose clump
        (55,  0.120, 1.8, 0.020, 0.045, 0.0012, 0.18, True),   # 5: delicate flyaway/baby wisps
    ]

    mesh = bpy.data.meshes.new("HairStrands")
    verts = []
    faces = []
    # Per-vertex color attributes:
    #   ColAlbedo: natural dark brown/chestnut strand albedo
    #   ColNorm  : tangent-space normal encoded as (nx*0.5+0.5, ny*0.5+0.5, nz*0.5+0.5)
    #   ColData  : (ao/depth, roughness, root_to_tip_v)
    col_albedo = []
    col_norm = []
    col_data = []

    segs = 28
    sides = 4  # 4-sided tube with smooth cylindrical normals -> super fast & clean

    for col_idx, (n_strands, col_w, freq_base, amp_base, spread, rad_base, feather_root, is_wisp) in enumerate(col_specs):
        cx = (col_idx + 0.5) / 6.0
        col_min = col_idx / 6.0 + 0.004
        col_max = (col_idx + 1) / 6.0 - 0.004

        # Shared clump curl phase so strands form believable locks instead of static noise
        clump_phase = rng.uniform(0.0, 2.0 * math.pi)
        clump_freq = freq_base * rng.uniform(0.92, 1.08)

        for s_idx in range(n_strands):
            # Depth layer Z in [-0.04, 0.04]
            layer_z = rng.uniform(-0.035, 0.035)
            depth_01 = (layer_z + 0.035) / 0.070  # 0 = back/occluded, 1 = front/bright

            # Lateral offset within column (denser near center, feathered at edges)
            u_norm = rng.gauss(0.0, 0.44)
            u_norm = max(-1.0, min(1.0, u_norm))
            base_x = cx + u_norm * spread

            # Vertical span: root near y=0.01..0.09, tip near y=0.82..0.99
            y0 = rng.uniform(0.005, 0.08 if not is_wisp else 0.16)
            y1 = rng.uniform(0.78 if not is_wisp else 0.58, 0.992)
            if abs(u_norm) > 0.65:
                y1 -= rng.uniform(0.04, 0.14)  # staggered lock edges

            # Clump coherence + individual flyaway stray
            is_stray = rng.random() < (0.28 if is_wisp else 0.12)
            phase = clump_phase + rng.uniform(-0.45, 0.45) + (rng.uniform(-1.5, 1.5) if is_stray else 0.0)
            freq = clump_freq * rng.uniform(0.88, 1.15)
            amp = amp_base * rng.uniform(0.65, 1.35) * (1.25 if is_stray else 1.0)
            z_amp = amp * 0.45
            rad = rad_base * rng.uniform(0.72, 1.28) * (0.85 if is_stray else 1.0)

            # Natural dark espresso-brown athlete hair with subtle chestnut melanin variation
            melanin = rng.uniform(0.0, 1.0)
            # Linear RGB dark brown -> warm chestnut highlights
            base_r = 0.030 + 0.048 * (melanin ** 1.3)
            base_g = 0.018 + 0.029 * (melanin ** 1.4)
            base_b = 0.011 + 0.017 * (melanin ** 1.5)
            strand_rough = 0.34 + 0.16 * rng.random()

            # Build centerline
            pts = []
            for k in range(segs + 1):
                t = k / segs
                y = y0 + (y1 - y0) * t
                # Gently converge toward lock tip for pointed athletic curl clumps
                taper_spread = 1.0 - 0.52 * (t ** 1.6) * (0.25 if is_stray else 1.0)
                curl_env = math.sin(math.pi * min(1.0, t * 1.05))
                x = cx + (base_x - cx) * taper_spread + amp * curl_env * math.sin(2.0 * math.pi * freq * t + phase)
                x = max(col_min, min(col_max, x))
                z = layer_z + z_amp * curl_env * math.cos(2.0 * math.pi * freq * t + phase)
                pts.append(Vector((x, y, z)))

            # Build smooth 4-sided cross-section rings along centerline
            v_start = len(verts)
            for k in range(segs + 1):
                t = k / segs
                p = pts[k]
                if k == 0:
                    tang = (pts[1] - pts[0]).normalized()
                elif k == segs:
                    tang = (pts[segs] - pts[segs - 1]).normalized()
                else:
                    tang = (pts[k + 1] - pts[k - 1]).normalized()

                # Frame in atlas plane (front = +Z)
                side = Vector((tang.y, -tang.x, 0.0))
                if side.length < 1e-6:
                    side = Vector((1.0, 0.0, 0.0))
                else:
                    side.normalize()
                front = tang.cross(side).normalized()
                if front.z < 0.0:
                    front = -front

                # Taper radius at root and tip
                r_root = min(1.0, t / max(feather_root, 0.05))
                r_tip = max(0.06, 1.0 - max(0.0, (t - 0.62) / 0.38) ** 1.5)
                r_here = rad * (0.45 + 0.55 * r_root) * r_tip

                # Root darkening + depth AO + slight lighter sun-kissed tips
                root_ao = 0.55 + 0.45 * min(1.0, t * 2.4)
                depth_ao = 0.38 + 0.62 * depth_01
                ao_val = max(0.15, min(1.0, root_ao * depth_ao))
                tip_warm = 1.0 + 0.28 * (t ** 1.8)
                al_r = min(1.0, base_r * tip_warm * (0.72 + 0.28 * depth_01))
                al_g = min(1.0, base_g * tip_warm * (0.72 + 0.28 * depth_01))
                al_b = min(1.0, base_b * tip_warm * (0.72 + 0.28 * depth_01))

                for m in range(sides):
                    ang = (m / sides) * 2.0 * math.pi
                    ca, sa = math.cos(ang), math.sin(ang)
                    # Cylindrical normal in world/atlas space (X right, Y up, Z out-of-card)
                    n_cyl = (side * ca + front * sa).normalized()
                    # Slight tilt along tangent so specular runs lengthwise
                    pos = p + (side * ca + front * sa) * r_here
                    verts.append((pos.x, pos.y, pos.z))
                    col_albedo.append((al_r, al_g, al_b, 1.0))
                    col_norm.append((n_cyl.x * 0.5 + 0.5, n_cyl.y * 0.5 + 0.5, max(0.0, n_cyl.z) * 0.5 + 0.5, 1.0))
                    col_data.append((ao_val, strand_rough, t, 1.0))

            for k in range(segs):
                r0 = v_start + k * sides
                r1 = v_start + (k + 1) * sides
                for m in range(sides):
                    m1 = (m + 1) % sides
                    faces.append((r0 + m, r0 + m1, r1 + m1, r1 + m))

    mesh.from_pydata(verts, [], faces)
    mesh.update()
    for poly in mesh.polygons:
        poly.use_smooth = True

    def add_vcol(name, values):
        attr = mesh.color_attributes.new(name=name, type="FLOAT_COLOR", domain="POINT")
        flat = np.asarray(values, dtype=np.float32).ravel()
        attr.data.foreach_set("color", flat)

    add_vcol("ColAlbedo", col_albedo)
    add_vcol("ColNorm", col_norm)
    add_vcol("ColData", col_data)

    obj = bpy.data.objects.new("HairStrands", mesh)
    bpy.context.collection.objects.link(obj)
    print(f"Built hair atlas geometry: {len(verts)} verts, {len(faces)} quads")
    return obj


def make_emit_material(attr_name):
    mat = bpy.data.materials.new(f"Mat_{attr_name}")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    attr = nt.nodes.new("ShaderNodeAttribute")
    attr.attribute_name = attr_name
    nt.links.new(attr.outputs["Color"], emit.inputs["Color"])
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
    return mat


def render_pass(obj, attr_name, filepath, is_srgb=False, bg_color=(0.0, 0.0, 0.0, 0.0)):
    obj.data.materials.clear()
    obj.data.materials.append(make_emit_material(attr_name))
    scene = bpy.context.scene
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"
    scene.display_settings.display_device = "sRGB"
    scene.view_settings.view_transform = "Standard"
    scene.sequencer_colorspace_settings.name = "sRGB" if is_srgb else "Non-Color"
    # Render into temp PNG then composite clean background for non-alpha maps
    scene.render.filepath = filepath
    bpy.ops.render.render(write_still=True)

    # Load rendered RGBA and bleed color into transparent margins (prevents dark halos on mipmaps!)
    im = bpy.data.images.load(filepath)
    px = np.array(im.pixels[:], dtype=np.float32).reshape(RES, RES, 4)
    if not is_srgb:
        # Undo sRGB gamma encoding from Standard view transform so linear data stays exact
        rgb = px[:, :, :3]
        rgb = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
        px[:, :, :3] = rgb

    alpha = px[:, :, 3:4]
    rgb = px[:, :, :3]
    # Un-premultiply & dilate from opaque interior pixels so mipmaps/edges never halo!
    thresh = 0.08 if is_srgb else 0.72
    valid = alpha > thresh
    filled = np.where(valid, np.clip(rgb / np.maximum(alpha, 1e-4), 0.0, 1.0), 0.0)
    if attr_name == "ColNorm":
        # Re-normalize tangent normals strictly to unit length with +Z hemisphere
        n = filled * 2.0 - 1.0
        n[:, :, 2] = np.maximum(n[:, :, 2], 0.15)
        nl = np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-6)
        filled = np.where(valid, (n / nl) * 0.5 + 0.5, 0.0)
    mask = valid[:, :, 0].copy()
    for _ in range(8):
        shifted_sum = np.zeros_like(filled)
        shifted_cnt = np.zeros((RES, RES, 1), dtype=np.float32)
        for dy, dx in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
            s_m = np.roll(np.roll(mask, dy, axis=0), dx, axis=1)[:, :, None]
            s_c = np.roll(np.roll(filled, dy, axis=0), dx, axis=1)
            shifted_sum += np.where(s_m, s_c, 0.0)
            shifted_cnt += s_m.astype(np.float32)
        can_fill = (~mask) & (shifted_cnt[:, :, 0] > 0)
        filled = np.where(can_fill[:, :, None], shifted_sum / np.maximum(shifted_cnt, 1.0), filled)
        mask = mask | can_fill

    if bg_color[3] > 0.5:
        # Opaque data map (normal / ao-rough): blend unfilled regions with neutral bg
        bg = np.array(bg_color[:3], dtype=np.float32)[None, None, :]
        out_rgb = np.where(mask[:, :, None], filled, bg)
        if not is_srgb:
            # Write raw linear bytes (PNG reader in Three.js with NoColorSpace reads raw bytes)
            out_rgba = np.concatenate([np.clip(out_rgb, 0.0, 1.0), np.ones_like(alpha)], axis=2)
        else:
            out_rgba = np.concatenate([np.clip(out_rgb, 0.0, 1.0), np.ones_like(alpha)], axis=2)
    else:
        # Albedo + Alpha map: keep crisp alpha, use dilated RGB so mipmaps never darken!
        out_rgba = np.concatenate([np.clip(filled, 0.0, 1.0), np.clip(alpha, 0.0, 1.0)], axis=2)

    out_im = bpy.data.images.new(f"out_{attr_name}", RES, RES, alpha=(bg_color[3] < 0.5))
    out_im.colorspace_settings.name = "sRGB" if is_srgb else "Non-Color"
    if not is_srgb:
        # Save exact linear values without double-gamma by setting view_transform = Raw
        scene.view_settings.view_transform = "Raw"
    out_im.pixels.foreach_set(out_rgba.ravel())
    out_im.filepath_raw = filepath
    out_im.file_format = "PNG"
    out_im.save()
    scene.view_settings.view_transform = "Standard"
    bpy.data.images.remove(im)
    bpy.data.images.remove(out_im)
    print(f"Saved {filepath} (coverage={float((alpha > 0.1).mean())*100:.1f}%)")


def main():
    clear_scene()
    configure_cycles(samples=24)
    make_ortho_camera()
    obj = build_strand_geometry()
    render_pass(obj, "ColAlbedo", os.path.join(OUT_DIR, "hair_albedo_alpha.png"), is_srgb=True, bg_color=(0, 0, 0, 0))
    render_pass(obj, "ColNorm", os.path.join(OUT_DIR, "hair_normal.png"), is_srgb=False, bg_color=(0.5, 0.5, 1.0, 1.0))
    render_pass(obj, "ColData", os.path.join(OUT_DIR, "hair_ao_rough.png"), is_srgb=False, bg_color=(0.8, 0.42, 0.5, 1.0))
    print("Hair atlas bake complete!")


if __name__ == "__main__":
    main()
