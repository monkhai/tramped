"""Bake a lush, silky, fine-stranded 2K curly hair-card atlas in Blender Cycles (CPU).

8 specialized soft curly lock columns across a 2048x2048 atlas (256x2048 px per lock):
  - Columns 0..2 : Cohesive fine-stranded S/C-curve curl locks (silky staggered ends,
                   softly feathered root & tip alpha so cards NEVER look like solid cut ribbons!)
  - Columns 3..4 : Airier multi-strand coiled wave locks with gentle translucent strand separation
  - Columns 5..6 : Delicate curved silhouette curl wisps & soft flyaway loops
  - Column  7    : Dedicated feathered baby-hair / temple / hairline / nape fade strip

Outputs into OUT_TEX_DIR (default: /tmp/tramped-mhr-v3/export/textures):
  - hair_albedo_alpha.png : 2048x2048 sRGB RGBA
  - hair_normal.png       : 2048x2048 Linear RGB tangent-space strand + soft clump pillow normals
"""

import math
import os
import random
import sys

import bpy
import numpy as np
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
OUT_DIR = argv[0] if len(argv) >= 1 else "/tmp/tramped-mhr-v3/export/textures"
os.makedirs(OUT_DIR, exist_ok=True)
RES = 2048
NUM_COLS = 8


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def configure_cycles_cpu(samples=24):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 2
    scene.cycles.diffuse_bounces = 1
    scene.cycles.glossy_bounces = 0
    scene.cycles.transparent_max_bounces = 12
    scene.render.film_transparent = True
    scene.render.resolution_x = RES
    scene.render.resolution_y = RES
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"


def make_ortho_camera():
    cam_data = bpy.data.cameras.new("OrthoCam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 1.0
    cam_data.clip_start = 0.01
    cam_data.clip_end = 10.0
    cam_obj = bpy.data.objects.new("OrthoCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    cam_obj.location = (0.5, 0.5, 1.0)
    cam_obj.rotation_euler = (0.0, 0.0, 0.0)
    bpy.context.scene.camera = cam_obj
    return cam_obj


def smoothstep_scalar(x, lo, hi):
    t = max(0.0, min(1.0, (x - lo) / max(hi - lo, 1e-8)))
    return t * t * (3.0 - 2.0 * t)


def build_lush_strand_geometry():
    """Build 8 vertical columns of silky, fine-stranded, organically feathered curly hair locks."""
    rng = random.Random(20261231)

    # Finer strand radii + broader staggered root/tip feathering so hair cards read as real hair fibers,
    # NEVER flat solid pasta ribbons or squared card edges!
    col_specs = [
        # (kind, n_strands, half_spread, freq, amp, rad_base, n_sub, y0_range, y1_range, shape)
        ("core_s",   300, 0.044, 1.75, 0.0165, 0.00090, 6, (0.025, 0.220), (0.60, 0.985), "s"),
        ("core_c",   290, 0.045, 1.20, 0.0185, 0.00092, 6, (0.025, 0.225), (0.58, 0.985), "c"),
        ("core_dbl", 280, 0.043, 2.05, 0.0150, 0.00088, 6, (0.028, 0.230), (0.58, 0.982), "s"),
        ("mid_s",    215, 0.043, 1.65, 0.0185, 0.00082, 5, (0.035, 0.260), (0.54, 0.980), "s"),
        ("mid_c",    205, 0.042, 1.35, 0.0195, 0.00080, 5, (0.035, 0.265), (0.52, 0.978), "c"),
        ("wisp_s",   135, 0.041, 1.85, 0.0220, 0.00070, 4, (0.045, 0.290), (0.48, 0.972), "s"),
        ("wisp_c",   120, 0.039, 1.60, 0.0230, 0.00066, 4, (0.050, 0.310), (0.46, 0.968), "c"),
        ("hairline", 220, 0.049, 1.45, 0.0165, 0.00066, 8, (0.020, 0.560), (0.42, 0.975), "baby"),
    ]

    mesh = bpy.data.meshes.new("LushHairStrands")
    verts = []
    faces = []
    col_albedo = []
    col_norm = []

    segs = 32
    sides = 4
    col_width = 1.0 / NUM_COLS

    for col_idx, (kind, n_strands, half_spread, freq_base, amp_base, rad_base, n_sub, y0_rng, y1_rng, shape) in enumerate(col_specs):
        cx = (col_idx + 0.5) * col_width
        col_min = col_idx * col_width + 0.003
        col_max = (col_idx + 1) * col_width - 0.003

        clump_phase = rng.uniform(0.0, 2.0 * math.pi)
        clump_sign = 1.0 if (col_idx % 2 == 0) else -1.0

        sub_centers = [rng.uniform(-0.76, 0.76) for _ in range(n_sub)]
        sub_phases = [clump_phase + rng.uniform(-0.38, 0.38) for _ in range(n_sub)]
        sub_z = [rng.uniform(-0.022, 0.022) for _ in range(n_sub)]

        for s_idx in range(n_strands):
            sb = s_idx % n_sub
            is_baby = shape == "baby"
            is_wisp = kind.startswith("wisp")

            if is_baby:
                u_norm = rng.uniform(-0.96, 0.96)
            else:
                u_norm = sub_centers[sb] + rng.gauss(0.0, 0.25)
                u_norm = max(-1.0, min(1.0, u_norm))

            layer_z = max(-0.036, min(0.036, sub_z[sb] + rng.uniform(-0.016, 0.016)))
            depth_01 = (layer_z + 0.036) / 0.072

            # Broad, organic staggered root & tip lengths so edges feather silkily instead of hard bars!
            edge_pen = abs(u_norm) ** 1.4
            if is_baby:
                y0 = (rng.random() ** 0.70) * 0.56 + 0.015
                y1 = min(0.990, y0 + rng.uniform(0.28, 0.68))
                if rng.random() < 0.48:
                    y1 = rng.uniform(0.84, 0.990)
            else:
                y0 = rng.uniform(y0_rng[0], y0_rng[1]) + 0.095 * edge_pen
                y1 = rng.uniform(y1_rng[0], y1_rng[1]) - 0.140 * edge_pen
                if y1 < y0 + 0.28:
                    y1 = min(0.98, y0 + 0.32)

            is_stray = rng.random() < (0.28 if is_wisp else (0.22 if is_baby else 0.14))
            phase = sub_phases[sb] + rng.uniform(-0.28, 0.28) + (rng.uniform(-0.95, 0.95) if is_stray else 0.0)
            freq = freq_base * rng.uniform(0.90, 1.10)
            amp = amp_base * rng.uniform(0.75, 1.25) * (1.22 if is_stray else 1.0)
            z_amp = amp * 0.52
            rad = rad_base * rng.uniform(0.72, 1.24) * (0.76 if is_stray else 1.0)

            # Deep warm espresso roots -> rich dark chocolate-chestnut body (strictly warm R>G>B, ZERO green/gray!)
            mel = rng.random()
            chestnut = (mel ** 1.35) * (0.35 + 0.65 * depth_01)
            base_r = 0.028 + 0.068 * chestnut
            base_g = 0.013 + 0.032 * chestnut
            base_b = 0.007 + 0.015 * chestnut

            pts = []
            u_along_list = []
            for k in range(segs + 1):
                t = k / segs
                y = y0 + (y1 - y0) * t

                if is_baby:
                    sweep = clump_sign * amp * (0.68 * math.sin(math.pi * freq * t + phase) + 0.32 * (t ** 1.3))
                    x = cx + u_norm * half_spread * (1.0 - 0.12 * t) + sweep
                    z = layer_z + 0.004 * math.sin(math.pi * t)
                else:
                    # Softly rounded tapered lock envelope (tapers cleanly at both ends without sharp cones)
                    root_env = 0.65 + 0.38 * smoothstep_scalar(t, 0.0, 0.28)
                    tip_env = 1.0 - 0.52 * (smoothstep_scalar(t, 0.55, 1.0) ** 1.35)
                    if is_stray:
                        tip_env = 1.0 - 0.22 * smoothstep_scalar(t, 0.65, 1.0)
                    spread_here = half_spread * root_env * tip_env

                    if shape == "c":
                        wave = clump_sign * amp * (
                            math.sin(math.pi * (0.18 + 1.15 * t)) * 0.94
                            + 0.28 * math.sin(2.0 * math.pi * freq * t + phase)
                        )
                    else:
                        curl_env = 0.24 + 0.76 * math.sin(math.pi * min(1.0, t * 0.95))
                        wave = clump_sign * amp * curl_env * math.sin(2.0 * math.pi * freq * t + phase)

                    tip_hook = clump_sign * 0.0065 * (smoothstep_scalar(t, 0.68, 1.0) ** 1.5) * (-1.0 if shape == "c" else 1.0)
                    x = cx + u_norm * spread_here + wave + tip_hook
                    z = layer_z + z_amp * math.cos(2.0 * math.pi * freq * t + phase) * math.sin(math.pi * t)

                x = max(col_min, min(col_max, x))
                pts.append(Vector((x, y, z)))
                u_along_list.append(max(-1.0, min(1.0, (x - cx) / max(half_spread, 1e-4))))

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

                side = Vector((tang.y, -tang.x, 0.0))
                if side.length < 1e-6:
                    side = Vector((1.0, 0.0, 0.0))
                else:
                    side.normalize()
                front = tang.cross(side).normalized()
                if front.z < 0.0:
                    front = -front

                # Silky tapered strand tips at both root & tip
                r_root = smoothstep_scalar(t, 0.0, 0.22)
                r_tip = 1.0 - 0.90 * (smoothstep_scalar(t, 0.66, 1.0) ** 1.30)
                r_here = rad * (0.18 + 0.82 * r_root) * max(0.08, r_tip)

                root_ao = 0.40 + 0.60 * smoothstep_scalar(t, 0.0, 0.38)
                depth_ao = 0.45 + 0.55 * depth_01
                bend_highlight = 1.0 + 0.34 * math.sin(math.pi * t) * depth_01
                al_r = min(1.0, base_r * root_ao * depth_ao * bend_highlight * (1.0 + 0.14 * t))
                al_g = min(1.0, base_g * root_ao * depth_ao * bend_highlight * (1.0 + 0.08 * t))
                al_b = min(1.0, base_b * root_ao * depth_ao * bend_highlight * (1.0 + 0.02 * t))

                u_lat = u_along_list[k]
                pillow_x = u_lat * 0.55
                pillow_y = (t - 0.5) * 0.16
                pillow_z = math.sqrt(max(0.20, 1.0 - pillow_x * pillow_x - pillow_y * pillow_y))
                n_pillow = Vector((pillow_x, pillow_y, pillow_z)).normalized()

                for m in range(sides):
                    ang = (m / sides) * 2.0 * math.pi
                    ca, sa = math.cos(ang), math.sin(ang)
                    n_cyl = (side * ca + front * sa).normalized()
                    n_blend = (n_cyl * 0.68 + n_pillow * 0.32).normalized()
                    pos = p + (side * ca + front * sa) * r_here
                    verts.append((pos.x, pos.y, pos.z))
                    col_albedo.append((al_r, al_g, al_b, 1.0))
                    col_norm.append((
                        n_blend.x * 0.5 + 0.5,
                        n_blend.y * 0.5 + 0.5,
                        max(0.08, n_blend.z) * 0.5 + 0.5,
                        1.0,
                    ))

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
        attr.data.foreach_set("color", np.asarray(values, dtype=np.float32).ravel())

    add_vcol("ColAlbedo", col_albedo)
    add_vcol("ColNorm", col_norm)

    obj = bpy.data.objects.new("LushHairStrands", mesh)
    bpy.context.collection.objects.link(obj)
    print(f"Built 2K silky curly hair atlas geometry: {len(verts)} verts, {len(faces)} quads across {NUM_COLS} locks")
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


def dilate_rgb(filled, mask, iters=14):
    m = mask.copy()
    f = filled.copy()
    for _ in range(iters):
        shifted_sum = np.zeros_like(f)
        shifted_cnt = np.zeros((f.shape[0], f.shape[1], 1), dtype=np.float32)
        for dy, dx in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
            s_m = np.roll(np.roll(m, dy, axis=0), dx, axis=1)[:, :, None]
            s_c = np.roll(np.roll(f, dy, axis=0), dx, axis=1)
            shifted_sum += np.where(s_m, s_c, 0.0)
            shifted_cnt += s_m.astype(np.float32)
        can_fill = (~m) & (shifted_cnt[:, :, 0] > 0)
        f = np.where(can_fill[:, :, None], shifted_sum / np.maximum(shifted_cnt, 1.0), f)
        m = m | can_fill
    return f, m


def render_pass(obj, attr_name, filepath, is_srgb=False, bg_color=(0.0, 0.0, 0.0, 0.0)):
    obj.data.materials.clear()
    obj.data.materials.append(make_emit_material(attr_name))
    scene = bpy.context.scene
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"
    scene.display_settings.display_device = "sRGB"
    scene.view_settings.view_transform = "Standard"
    scene.render.filepath = filepath
    bpy.ops.render.render(write_still=True)

    im = bpy.data.images.load(filepath)
    px = np.array(im.pixels[:], dtype=np.float32).reshape(RES, RES, 4)

    if not is_srgb:
        rgb = px[:, :, :3]
        rgb = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
        px[:, :, :3] = rgb

    alpha = px[:, :, 3:4]
    rgb = px[:, :, :3]
    # IMPORTANT: Blender PNG save writes STRAIGHT (un-premultiplied) RGB!
    # NEVER divide rgb / alpha (that caused 3.5x bright gold edge halos!).
    # Extract clean interior RGB strictly where alpha > 0.45 and dilate outward into soft edges & margins!
    thresh = 0.45 if is_srgb else 0.55
    valid = alpha > thresh
    filled = np.where(valid, np.clip(rgb, 0.0, 1.0), 0.0)

    if attr_name == "ColNorm":
        n = filled * 2.0 - 1.0
        n[:, :, 2] = np.maximum(n[:, :, 2], 0.18)
        nl = np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-6)
        filled = np.where(valid, (n / nl) * 0.5 + 0.5, 0.0)

    filled, mask = dilate_rgb(filled, valid[:, :, 0], iters=24)

    if bg_color[3] > 0.5:
        bg = np.array(bg_color[:3], dtype=np.float32)[None, None, :]
        out_rgb = np.where(mask[:, :, None], filled, bg)
        out_rgba = np.concatenate([np.clip(out_rgb, 0.0, 1.0), np.ones_like(alpha)], axis=2)
    else:
        # Fill any far-margin transparent pixels with deep warm espresso (zero black/gold mip fringe!)
        espr_bg = np.array([0.16, 0.095, 0.055], dtype=np.float32)[None, None, :]
        out_rgb = np.where(mask[:, :, None], filled, espr_bg)
        # Generous silky filament feathering at both root & tip -> zero square leaf ends!
        yy = np.linspace(0.0, 1.0, RES, dtype=np.float32)[:, None, None]
        v_fade = np.clip(yy / 0.18, 0.0, 1.0) * np.clip((1.0 - yy) / 0.28, 0.0, 1.0)
        xx = np.linspace(0.0, 1.0, RES, dtype=np.float32)[None, :, None]
        is_c7 = (xx > (7.0 / NUM_COLS)).astype(np.float32)
        c7_fade = np.clip(yy / 0.34, 0.0, 1.0) * np.clip((1.0 - yy) / 0.16, 0.0, 1.0)
        final_a = alpha * (v_fade * (1.0 - is_c7) + c7_fade * is_c7)
        out_rgba = np.concatenate([np.clip(out_rgb, 0.0, 1.0), np.clip(final_a, 0.0, 1.0)], axis=2)

    out_im = bpy.data.images.new(f"out_{attr_name}", RES, RES, alpha=(bg_color[3] < 0.5))
    out_im.colorspace_settings.name = "sRGB" if is_srgb else "Non-Color"
    if not is_srgb:
        scene.view_settings.view_transform = "Raw"
    out_im.pixels.foreach_set(out_rgba.ravel())
    out_im.filepath_raw = filepath
    out_im.file_format = "PNG"
    out_im.save()
    scene.view_settings.view_transform = "Standard"
    bpy.data.images.remove(im)
    bpy.data.images.remove(out_im)
    print(f"Saved {filepath} ({RES}x{RES}, coverage={float((alpha > 0.1).mean()) * 100:.1f}%)")


def main():
    clear_scene()
    configure_cycles_cpu(samples=24)
    make_ortho_camera()
    obj = build_lush_strand_geometry()
    render_pass(obj, "ColAlbedo", os.path.join(OUT_DIR, "hair_albedo_alpha.png"), is_srgb=True, bg_color=(0, 0, 0, 0))
    render_pass(obj, "ColNorm", os.path.join(OUT_DIR, "hair_normal.png"), is_srgb=False, bg_color=(0.5, 0.5, 1.0, 1.0))
    print("2K Lush Silky Curly Hair Atlas bake complete!")


if __name__ == "__main__":
    main()
