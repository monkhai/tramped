# MHR-v3 Build & Visual-Direction Contract (`studies/realism-v2/mhr-v3/`)

## 0. Non-Negotiable Ground Rules
1. **Persistent Visual Director**: `visual-director-astra` (`gpt-6.3-astra`, `effort: "persistent"`) owns **ALL visual, aesthetic, anatomical proportion, material, color, lighting, hair, cloth, and feet/sock decisions**. Every builder MUST read `scratch/realism-v2/mhr-v3-art-bible.md` (written by Astra), send intermediate preview renders (`scratch/realism-v2/mhr-v3-previews/*.png`) to Astra via `message_agent`, and incorporate Astra's visual directives.
2. **Faceless is Mandatory**: Zero eyes, nose, or mouth. Real sculptural cranial planes (crisp jawline, chin, subtle cheekbones/temples/brow plane, refined detailed anatomical ears, pores) only.
3. **Zero Tracked Core Game Edits**: Do NOT edit `pose/`, `web/`, `engine/`, `transition/`, or `scripts/athlete/`. All new code lives inside `scripts/realism-v2/mhr-v3/`, `studies/realism-v2/mhr-v3/`, plus approved integration updates to `studies/realism-v2/{uv-proof.js, uv-proof.html, build.mjs}` and `scripts/realism-v2/eval-uv-proof.mjs`.
4. **Exact Lighting & Color Discipline**: Render BOTH `v1` and `v3-MHR` through Tramped's exact `v1Lighting` + `TRAMPED_HALL` + `recordedColour` (`THREE.NoToneMapping`). Never double-tonemap (`ACESFilmicToneMapping` forbidden).
5. **M2 Offload Hygiene**: Run ALL Blender 4.3 and headless Chrome jobs on M2 via `python3 -B "$HOME/.agents/skills/offload-tests-and-renders/scripts/rex_job.py"`. Always prepend `export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"` for Node on M2, and set `scene.cycles.device = "CPU"` for Blender Cycles bakes (avoids macOS Metal shader-cache abort).

---

## 1. Shared M2 Paths
- **Read-Only Shared Inputs**: `/tmp/tramped-mhr-v3/shared/`
  - `repo/male.bin`, `repo/textile.webp`, `repo/{upper.png, arms.png, elbow.png, trousers.png}`
  - `fabrics/{satin_nor.jpg, satin_rough.jpg, jersey_nor.jpg, jersey_rough.jpg, knit_nor.jpg}`
  - `mh_data/skins/mindfront_aksel_skin/Aksel_Skin_{diffuse,NRM,SPEC}.png` (and other MakeHuman skins)
  - `mpfb_ext/` & `buser/`
  - `pw/node_modules/` (symlink `ln -sfn /tmp/tramped-mhr-v3/shared/pw/node_modules "$WORK/node_modules"` for Node ESM)
  - Blender binary: `/Applications/Blender.app/Contents/MacOS/Blender` (Blender 4.3.2)
- **Per-Agent Private M2 Scratch Dirs**:
  - `collision-and-feet`: `/tmp/tramped-mhr-v3/collision-feet/`
  - `draped-garments`: `/tmp/tramped-mhr-v3/draped-garments/`
  - `head-hair-skin`: `/tmp/tramped-mhr-v3/head-hair-skin/`
  - `integrator-v3`: `/tmp/tramped-mhr-v3/integrator/`
- **Shared M2 Export Directory** (write strictly your owned files):
  - `/tmp/tramped-mhr-v3/export/`
  - `/tmp/tramped-mhr-v3/export/textures/`
- **Local Worktree Preview / Plate Dirs (never committed to git)**:
  - `scratch/realism-v2/mhr-v3-art-bible.md` (`visual-director-astra`)
  - `scratch/realism-v2/mhr-v3-previews/` (builder intermediate PNGs for Astra review)
  - `scratch/realism-v2/mhr-v3-plates/` (`integrator-v3` 9-plate Chrome captures for Astra gate)

---

## 2. File Ownership & Exact Binary / GLB Schemas

### A. `collision-and-feet`
- **Tracked Files**:
  - `studies/realism-v2/mhr-v3/contact-solver.js`
  - `scripts/realism-v2/mhr-v3/export_pose_matrices.mjs` (runs Tramped's real `castRig` + `createPalette` + `contact-solver.js` in Node to dump bit-exact `pose_matrices.json`!)
  - `scripts/realism-v2/mhr-v3/build_feet_socks.py`
- **Exports into `/tmp/tramped-mhr-v3/export/`**:
  1. `pose_matrices.json`:
     ```json
     {
       "poses": {
         "standing": { "castBones": [/* 376 floats: 47 * 8 (real xyzw, dual xyzw) */], "toePoint": 0.0, "capWeights": [/* 8 floats */] },
         "takeoff":  { "castBones": [...], "toePoint": 1.0, "capWeights": [...] },
         "tuck":     { "castBones": [...], "toePoint": 1.0, "capWeights": [...] },
         "pike":     { "castBones": [...], "toePoint": 1.0, "capWeights": [...] }
       },
       "collisionMetrics": {
         "tuckHeadKneeGapMm": 15.0,
         "tuckMidlineGapMm": 12.0,
         "pikeMidlineGapMm": 12.0
       }
     }
     ```
  2. `mhr_v3_feet_delta.bin`: `Int16Array(89826 * 3)` quantized at `12000.0` per metre (non-zero ONLY for `y < -0.58`; strictly `0` above `-0.58` so it merges cleanly with `mhr_v3_upper_delta.bin`).
  3. `mhr_v3_socks.glb`: Physically separate ribbed competition socks / trampoline slippers skinned directly to `male.bin`'s 47-bone `castBones` palette!
     - Required mesh attributes (in glTF primitive / custom attributes OR vertex buffers packed in GLB):
       - `POSITION`, `NORMAL`, `TEXCOORD_0`
       - `_CAST_INDEX` (`VEC4` float/uint8 bone indices `0..46`) and `_CAST_WEIGHT` (`VEC4` float normalized weights summing to `1.0`) — OR standard glTF `JOINTS_0` + `WEIGHTS_0` referencing a 47-node dummy identity skeleton whose indices `0..46` match `male.bin`'s `castBones[0..46]` verbatim! (Standard `JOINTS_0`/`WEIGHTS_0` OR custom `_CAST_INDEX`/`_CAST_WEIGHT` — **standardize on custom float `VEC4` attributes `_CAST_INDEX` and `_CAST_WEIGHT`** in Blender so Three.js `GLTFLoader` loads them directly as `geo.attributes._cast_index` and `geo.attributes._cast_weight` with zero SkinnedMesh/armature overhead!).
       - Morph targets (Blender Shape Keys) for pointed foot (`pointed`, exact bind-space inverse-DQS corrective delta so `toePoint = 1.0` matches sleek pointed forefoot + smooth Achilles with ZERO DQS heel bunching!).
  4. `textures/sock_normal.jpg`, `textures/sock_ao.jpg`, `textures/sock_rough.jpg` (1024×1024).

### B. `draped-garments`
- **Tracked Files**:
  - `scripts/realism-v2/mhr-v3/build_draped_clothes.py`
  - `studies/realism-v2/mhr-v3/garments-v3.js`
- **Exports into `/tmp/tramped-mhr-v3/export/`**:
  1. `mhr_v3_singlet.glb`: Physically separate competition singlet with rolled collar/armhole binding & subtle twin-stitch hem!
     - Attributes: `POSITION`, `NORMAL`, `TEXCOORD_0`, `_CAST_INDEX` (`VEC4`), `_CAST_WEIGHT` (`VEC4`), plus Blender Shape Keys **`takeoff`**, **`tuck`**, **`pike`** storing **exact bind-space inverse-DQS corrective deltas** (`invDQS_P(p_draped) - p_rest`) computed directly from `pose_matrices.json`!
  2. `mhr_v3_trousers.glb`: Physically separate tailored white satin competition trousers with 3-channel elastic waistband sitting *outside* the tucked singlet, stitched front/back pintuck, side outseam, and **real folded floating ankle cuffs hovering `6–12 mm` clear of the ribbed socks with inner hem thickness**!
     - Same exact attributes (`POSITION`, `NORMAL`, `TEXCOORD_0`, `_CAST_INDEX`, `_CAST_WEIGHT`) + Blender Shape Keys **`takeoff`**, **`tuck`**, **`pike`** storing exact bind-space inverse-DQS corrective deltas from Blender 4.3 Cloth Simulation on the exact `pose_matrices.json` posed body!
  3. `mhr_v3_cull_mask.bin`: `Uint8Array(179648)` (`1` = keep base `male.bin` triangle, `0` = cull deeply buried skin triangle strictly covered by draped singlet/trousers/socks with generous `>= 18 mm` margin inside openings so ZERO slits can ever open!).
  4. `textures/{singlet_ao.jpg, singlet_nor.jpg, singlet_rough.jpg, trousers_ao.jpg, trousers_nor.jpg, trousers_rough.jpg}` (1024×1024).

### C. `head-hair-skin`
- **Tracked Files**:
  - `scripts/realism-v2/mhr-v3/bake_lush_hair_atlas.py`
  - `scripts/realism-v2/mhr-v3/build_head_skin_hair.py`
  - `studies/realism-v2/mhr-v3/skin-hair-v3.js`
- **Exports into `/tmp/tramped-mhr-v3/export/`**:
  1. `mhr_v3_upper_delta.bin`: `Int16Array(89826 * 3)` quantized at `12000.0` per metre (non-zero ONLY for `y > -0.10`: sculpted faceless cranial planes — crisp jawline/chin, zygomatic/temple/brow planes, detailed anatomical ears, SCM neck cords, suprasternal notch, clavicles, deltoids/arms; strictly `0` on wrists/hands/fingers and legs!).
  2. `mhr_v3_hair.glb`: Lush, soft, cohesive 3D S-curve curly hair locks + feathered hairline/nape baby-hair scalp transition cap in neck-bone space (ZERO twiggy spikes!).
  3. `textures/{mhr_v3_upper_normal.jpg, mhr_v3_skin_chromophore.jpg, mhr_v3_aothick.jpg, mhr_v3_arm_normal.jpg, hair_albedo_alpha.png, hair_normal.png}`.
     - Remember `upper_chart_uv` MUST use `atan2(z, +x)` so `u = 0.5` is the seamless front face/neck/chest!

### D. `integrator-v3`
- **Tracked Files**:
  - `studies/realism-v2/mhr-v3/loader.js`
  - `studies/realism-v2/mhr-v3/build-v3-assets.sh`
  - Updates to `studies/realism-v2/{uv-proof.js, uv-proof.html, build.mjs}` & `scripts/realism-v2/eval-uv-proof.mjs`
- **9 Mandatory Verification Plates (`scratch/realism-v2/mhr-v3-plates/`)**:
  1. `01-studio-full.png` (Standing full body, side-by-side `v1` vs `v3-MHR`)
  2. `02-studio-portrait.png` (Faceless head, cranial planes, ears, lush hair, neck/clavicles)
  3. `03-studio-arm-macro.png` (Arm/shoulder/singlet strap/waistband tuck macro)
  4. `04-studio-takeoff.png` (180° Takeoff overhead reach + pointed airborne feet `airY: 3.0`)
  5. `05-studio-tuck-front.png` (Deep Tuck front/3-4 hero — head/knee/shin-grip collision check)
  6. `06-studio-tuck-side.png` (Deep Tuck tight profile — calf/hamstring, thigh/belly, cuff/sock check)
  7. `07-feet-ankle-macro.png` (Close-up of pointed & standing feet, ankle malleoli, ribbed socks, floating trouser cuff air-gap!)
  8. `08-gym-standing.png` (Real Tramped gym on trampoline bed)
  9. `09-gym-inflight-tuck.png` (Real Tramped gym mid-air tuck over trampoline)

---

## 3. Shared `contact-solver.js` Pose-Weight & Rig Interface
`contact-solver.js` exports:
- `createContactSolver(rig, geometry)`:
  - `applyDisplayPose(pose, state)`: adjusts display rig joints cleanly (without mutating `pose/` source objects!) so Deep Tuck & Pike have guaranteed head-to-knee clearance (`>= 12 mm`), bilateral leg/foot midline clearance (`>= 10 mm`), and clean `airY` pointed-foot behavior.
  - `computePoseWeights(pose)` -> `{ takeoff: 0..1, tuck: 0..1, pike: 0..1, toePoint: 0..1 }` driving the garment & sock bind-space morph targets smoothly!
  - `getSquashUniforms()` -> GPU uniforms for bilateral calf↔hamstring / thigh↔abdomen soft-tissue squash and shin-grip finger indentation.
