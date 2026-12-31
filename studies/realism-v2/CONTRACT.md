# Realism v2 Phase 2 — Locked Module & Shader Integration Contract

All 6 builders MUST conform strictly to these file paths, export names, data layouts, and shader interfaces. If any builder needs a contract change, coordinate directly with affected peers via `message_agent` and update this file ONLY after agreement.

## 0. Hard Invariants
- **ZERO edits to tracked game files** (`pose/`, `web/`, `engine/`, `transition/`, `scripts/athlete/`). All Phase 2 code lives under `studies/realism-v2/` (and `scripts/realism-v2/` later for evaluation).
- **100% Zero-Touch Measuring Rig**: `castRig(athlete)` / `pose/skeleton.js` is read-only.
- **Zero WebGL2 / WebGPU / Runtime Console Errors**: Every shader must compile cleanly in WebGL2 (GLSL ES 3.00 / Three.js r180 `MeshStandardMaterial` `onBeforeCompile` or `ShaderMaterial`) and `three/webgpu` + `three/tsl` for Theory D.

---

## 1. Shared `PoseSnapshot` (exported by `studies/realism-v2/motion-feed.js`)
```js
/**
 * @typedef {Object} PoseSnapshot
 * @property {string} takeId         - e.g. 'still:standing', 'sixMetreLateTuck', 'strongTripleTuck', 'fiveTwistWrap', 'strongHeightRun', 'seatDrop', 'pikeToTuck'
 * @property {number} time           - simulation seconds (200 Hz quantized)
 * @property {number} tick           - integer 200 Hz tick index
 * @property {Object} pose           - game pose dict compatible with rig.applyPose(pose) & fittedPose(pose)
 * @property {boolean} stance        - true for standing
 * @property {number[]} rootPos      - [x, y, z] metres in world space
 * @property {number[]} rootQuat     - [x, y, z, w] world orientation (pitch + yaw)
 * @property {number[]} rootVel      - [vx, vy, vz] m/s world velocity
 * @property {number[]} angVel       - [wx, wy, wz] rad/s in pelvis-local frame
 * @property {number} contactG       - specific upward bed contact load in G's (0 in flight, up to 52.7 at 6m bottom-out)
 * @property {number} bedY           - trampoline bed height at athlete X (metres)
 * @property {boolean} launchImpulse - true on discrete launch velocity step (do NOT finite-diff!)
 * @property {boolean} seek          - true on discontinuous pose switch / seek
 * @property {number} flipRate       - rad/s sagittal pitch speed
 * @property {number} twistRate      - rad/s axial twist speed
 */
```
Exports from `studies/realism-v2/motion-feed.js`:
- `STILL_POSES`: `['standing','takeoff','straight','tuck','pike','twist','seat','front','back']`
- `STRESS_TAKES`: `Array<{ id, label, summary, duration, peakG, peakSpinDeg, defaultCamera }>`
- `CAMERA_BOOKMARKS`: `Array<{ id, label, pose, angle, pitch, zoom, offset, athlete? }>` (the 7 macro close-ups + full-body)
- `createMotionFeed()`: returns `{ getStill(poseName), getTake(takeId), sampleTake(takeId, tick), sampleInterpolated(takeId, timeSec) }`

---

## 2. `studies/realism-v2/anatomy/` (owned by `builder-anatomy`)

### `anatomy/deflate.js`
Exports:
- `unpackCastGeometry(bytes, female)`: wraps `web/cast/unpack.js` + computes extra static attributes on the unpacked `BufferGeometry`:
  - `aSkinGeom` (`vec2`: `x = smoothedMeanCurvature` in $\text{m}^{-1}$, `y = thinTissueThickness` in `[0, 1]` where `1` = thin ear/finger/web/Achilles, `0` = thick trunk)
  - `aCapNeighbors` (`vec4` float-encoded uint8 indices of the 4 nearest non-self anatomical capsules from the 24-capsule list, so WebGL2 vertex shader needs no integer-attribute headaches!)
- `buildDeflatedMaleBody(maleGeometry)`:
  - Runs damped fixed-point inversion of `slacks.py` on leg bands (`-ly >= 0.194`) + capped `bridge <= 0.45` modest brief yoke (`-ly < 0.194`) + smooth Taubin pass + restores `1.45 mm` sock cuff over the `1,025` ankle overlap verts (`cut.x > 0 && cut.y > 0`).
  - Also builds `bodyMask` / clean `cut.x` cleared on lower body (`0.141 - y - 0.105*x + 0.010*z > 0 && arm < 0.25`) so the deflated male body renders **bare/brief-covered legs + ribbed socks + singlet** underneath separate physical trousers with ZERO double-trouser rendering!
  - Returns `{ deflatedGeometry, smoothTrouserSurface, waistPlaneMask, stats: { p50Mm, p95Mm, flippedTris, legVerts, overlapSockVerts } }`
- `buildUnwrinkledGeometry(geometry, female)`:
  - Returns a cloned geometry with static baked `slacks.py` `_tucks` / `panels.py` fold ghosts softened (used by Theory A/B/C so dynamic strain wrinkles don't fight static baked creases).

### `anatomy/skeleton-v2.js`
Exports:
- `BONE_COUNT_V2 = 75` (47 existing cast bones + 28 procedural secondary anatomy bones: 3 twist bones × 4 upper/lower limbs = 24? Wait: let's lock an exact fixed number! Let's use **63 bones = 126 `vec4` uniforms** in `uBonesV2[126]` — safely well within WebGL2's minimum `MAX_VERTEX_UNIFORM_VECTORS = 256` alongside Three.js's built-in uniforms!!):
  - Indices `0..46`: exact 47 existing bones from `web/cast/palette.js` (0=base, 1=lumbar, 2=middle, 3=chest, 4=neck, 5..10 right arm/leg, 11..16 left arm/leg, 17..46 30 finger bones).
  - Indices `47..62` (16 secondary anatomical helpers):
    - `47, 48`: R/L clavicle + scapula elevation/protraction rhythm
    - `49, 50`: R/L upper-arm proximal/mid twist (swing-twist split)
    - `51, 52`: R/L forearm mid/distal pronation-supination twist
    - `53, 54`: R/L thigh proximal/mid twist
    - `55, 56`: R/L shin/calf mid twist
    - `57, 58`: R/L patella bony landmark tracking
    - `59, 60`: R/L olecranon (elbow tip) bony landmark tracking
    - `61, 62`: lumbar-thoracic Hermite spine blend + gluteal/iliac fold preservation
- `rebindTwistWeights(geometry, female)`:
  - Re-splits existing `castIndex`/`castWeight` along limb shafts & shoulder/pelvis regions into the 63-bone palette directly in JS at unpack time (`< 15 ms`), preserving exact 4 weights/vert (`sum = 1`).
- `createDisplayRigV2(rig)`:
  - Returns `{ uniform: { value: Float32Array(8 * 63) }, capWeights, toePoint, capsulesUniform: { value: Float32Array(4 * 48) }, capsules: Array<Capsule>, handCapsules: Array<Capsule>, boneFrames: Array<{pos, quat}>, update(feet, pose, state, muscleRadiiDelta), samplePoint(geometry, idx, out) }`
  - `capsules`: **24 tapered circular capsules** (`[a.x, a.y, a.z, r0]` + `[b.x, b.y, b.z, r1]`, packed into `uAnatCapsules[48]` = 48 `vec4`s = 768 bytes!) in **pelvis-local/cast space**, covering: pelvis, lumbar, ribcage, neck, head, R/L shoulder cap, R/L upper arm, R/L forearm, R/L thigh upper, R/L thigh lower/patella, R/L calf/shin, R/L ankle/foot, R/L glute/hip-flexor.
  - `handCapsules`: **32 palm + 15-digit swept capsules** (16 per hand, exact post-cup `grip.js` positions!) for trouser shin-grip collision & `grip.test` probes!

### `anatomy/muscles.js`
Exports:
- `MUSCLE_UNIFORM_COUNT = 24` (packed activations & soft-tissue inertia states)
- `createMuscleSystem(female)`:
  - Tracks 28 anatomical muscle activations (deltoid 3-head, biceps, brachialis, triceps, forearm flex/ext, pec, lat, abs/oblique, traps, SCM left/right neck cords, quad/VMO, hamstring, gastroc/soleus/Achilles) driven by joint angles + angular velocities + isometric bed/grip co-contraction.
  - Runs 24 bone-local activation-modulated Kelvin-Voigt ODEs at fixed `200 Hz` (`dt = 0.005`), driven by causal `25 ms`-filtered `contactG` + clamped centrifugal load, with quadratic collagen hardening (`gamma = 4.0`) and `tanh` hard saturation (`4–8 mm`, strictly `0 mm` on bony landmarks!).
  - Returns:
    - `reset(snapshot)` (static equilibrium, zero velocity)
    - `step200Hz(snapshot, dt)` (advances ODEs + activations)
    - `uniforms`: `{ uMuscleAct: { value: Float32Array(28) }, uTissueShift: { value: Float32Array(24 * 4) }, uMuscleGain: { value: 1.0 } }`
    - `getCapsuleRadiusDeltas()`: `Float32Array(24)` (in metres, `[-0.005, +0.012]`, `0` on tibial crest) fed into `skeleton-v2.update()` so cloth colliders & capsule AO expand/contract live with flexing muscles!
    - `getTelemetry()`: `{ peakActivation, maxTissueMm, maxLoadG }`

### `anatomy/deform-gl.js`
Exports:
- `v2VertexDeformPars(options)` (`{ useContactFolding?: boolean, useSkinSliding?: boolean, useMuscles?: boolean, usePsd?: boolean }`): GLSL vertex declarations & functions:
  - `poseSurfaceV2(inout vec3 p, inout vec3 n, out vec4 skinDrive, out float dKappa)`:
    1. Applies `sculptFit` (existing shoulder + instep) + multi-joint analytical/RBF elbow/knee/hip PSD correctives (eliminating DQS bulge & sharpening deep bends!)
    2. Applies 28-muscle anisotropic constant-volume displacement + Eulerian sliding + 24-ODE tissue shift (tapered to `0` at bony landmarks & `±25 mm` creases, scaled by `uMuscleGain`), computing analytical normal tilt & `dKappa` + `skinDrive = vec4(muscleAct, stretchStrain, compressionCrease, signedTendonFurrow)`!
    3. Skins with 63-bone `uBonesV2[126]` DQS + radial anti-bulge correction!
    4. If `useContactFolding` (Theory C): applies 2-pass bounded half-space contact-plane projection for `150°` tuck thigh-calf, deep elbow biceps-forearm, and `140°` pike torso-thigh so limbs flatten into realistic fleshy contact creases instead of clipping!
    5. If `useSkinSliding` (Theory C): adds tangential elastic skin-sliding shift over deltoid/patella/olecranon/ribs!
- `v2Varyings`: `varying vec4 vSkinDrive; varying vec2 vSkinGeom; varying vec3 vCapAO; varying vec3 vBentNormal;`

---

## 3. `studies/realism-v2/cloth/` (owned by `builder-cloth`)

### `cloth/trouser-mesh.js`
Exports:
- `buildTrouserMesh(deflatedMaleResult, { resolution = 'portable' | 'high' })`:
  - `'portable'` → `~2,048` verts (`~3,900` tris); `'high'` → `~3,072` verts (`~5,900` tris).
  - Lofts a connected 4-panel pair of competition trousers (left/right legs + front/back yoke + crotch gusset + `36 mm` elastic waistband + `18 mm` ankle cuffs) directly over the deflated `male.bin` cross-sections in bind pose (`7°` leg spread).
  - Returns `{ geometry, simData }`:
    - `geometry` (`THREE.BufferGeometry`) with:
      - `position` (`Float32Array`, `DynamicDrawUsage`), `normal` (`Float32Array`, `DynamicDrawUsage`)
      - `aChart` (`vec2`: flat sewn rest metres `(U, V)`), `aRest` (`vec3`: bind-pose position for `textile.webp`/`weave.js` compatibility)
      - `aTailor` (`vec4`: `x = cutSDF_m`, `y = panelId`, `z = seamDist_m`, `w = pintuckMask`)
      - `aStrain` (`vec4`, `DynamicDrawUsage`: `(Cuu_ema, Cuv_ema, Cvv_ema, kappa_comp)`)
      - `aContact` (`vec2`, `DynamicDrawUsage`: `(d_clear_m, p_contact_01)`)
    - `simData`: SoA arrays for edges (warp/weft/bias rest lengths + compliance), dihedral hinges (4 vertex indices + rest angle + dual width), triangles (`DmInv` 2×2 + rest area + panelId), LRA anchors, pin weights (waistband + soft cuff anchors), vertex inverse masses, region masks (left/right leg, yoke, knee, shin-grip zone, cuff).
- `buildTightShellMesh(sourceGeometry, female, garmentType /* 'singlet' | 'leotard' */)`:
  - Extracts a lightweight `650–1,200` vert residual thin-shell for optional Theory B/C singlet/leotard comparison.

### `cloth/xpbd-solver.js`
Exports:
- `createXPBDClothSolver(trouserMesh, options)`:
  - Pelvis-local Co-Rotational XPBD solver with **exact finite inertial frame transport** ($Q = R_1^\top R_0$), fixed `200 Hz` ticks (`2` substeps = `400 Hz` default, `3–4` on extreme contact spikes), anisotropic warp/weft/bias distance + dihedral bending + LRA tethers + quadratic aerodynamic drag (inner-leg shielded) + swept CCD against `skeletonV2.capsules` (24 tapered body capsules) & `skeletonV2.handCapsules` (32 palm+digit capsules, hard shin-first ordering, Coulomb grip stick, feasible-corridor fallback).
  - Computes per-triangle `C = F^T F`, scatters area-weighted panel-interior `aStrain` with asymmetric EMA (`tau_rise = 0.025s`, `tau_relax = 0.055s`) + `kappa_comp`, updates `position`, `normal`, `aStrain`, `aContact` buffers in-place!
  - Implements deterministic `resetToEquilibrium(snapshot, capsules, handCapsules, settleSteps = 90)` and canonical checkpoint save/restore (`saveCheckpoint()`, `loadCheckpoint(cp)`) for exact scrub invariance!
  - Returns `{ resetToEquilibrium, step200Hz(snapA, snapB, capsulesA, capsulesB, handsA, handsB), syncToGeometry(alpha), saveCheckpoint, loadCheckpoint, getTelemetry() }` where `getTelemetry()` includes `{ clothMs, uploadBytes, clothVerts, substeps, maxStretchPct, p99PenetrationMm, gripPadMaxMm, gripDeepestMm, gripPass, fallbackCount }`.

### `cloth/gpu-cloth-c.js`
Exports:
- `createContinuumClothSolverC(trouserMesh, renderer, options)`:
  - Higher-res (`3,072v`) **2D StVK Areal Strain ($E_u, E_v, G$) + Exact Dihedral Hinge Bending** continuum cloth solver for Theory C!
  - Supports **WebGL2 Ping-Pong `RGBA32F` FBO Jacobi GPU pass** (testing real GPU-resident cloth simulation in WebGL2!) with automatic transparent fallback to high-precision typed-array StVK+hinge CPU path if `EXT_color_buffer_float` is absent, exposing the exact same API as `xpbd-solver.js` (`resetToEquilibrium`, `step200Hz`, `syncToGeometry`, `getTelemetry`, `dispose`) plus `{ backendUsed: 'webgl2-fbo' | 'cpu-stvk' }`.

---

## 4. `studies/realism-v2/shaders/` (owned by `builder-optics`)

### `shaders/luts.js`
Exports:
- `createOpticalLUTs()`:
  - `pennerSkinLUT`: `256×256` `RGBA16F` DataTexture (Burley normalized diffusion pre-integrated over $N\cdot L \in [-1,1]$ and curvature $1/r \in [0, 35]\text{ m}^{-1}$)
  - `shadowScatterLUT`: `128×64` `RGBA8` DataTexture (penumbra red-shift curve)
  - `poreMicroTex`: `128×128` seamless tileable pore/micro-grain height + roughness texture (fixes Poreless Head + torso micro-detail)
  - `dispose()`

### `shaders/optics.js`
Exports:
- `createBodyMaterialV2(rig, paletteV2, geometry, sharedEnv, options)`:
  - `options`: `{ tier: 'parity' | 'hero', useMuscles, useContactFolding, useSkinSliding, usePathBStrain, hideTrousers, heatmapMode }`
  - Patches `MeshStandardMaterial` with `deform-gl.js` + Tier-1/2/3 photoreal skin, leotard/singlet/sock, and dynamic wrinkle shaders:
    - Fixes Poreless Head Bug (`body=0` cutoff removed; sculptural matte-satin dome + warm ear transmission + dynamic chin-neck capsule shadow + hairline feather!)
    - Penner `256²` + Shadow-Penumbra SSS LUT + `aSkinGeom` curvature/thickness
    - Dual-Lobe GGX (`F0 = 0.028`, sharp sebum lobe sampling `lightAtlas` Lobe 0 + broad epidermal lobe) + Charlie vellus sheen + magnesium chalk + `vSkinDrive` muscle flush/roughness/tendon coupling
    - Region-Indexed 24-Capsule Bent-Normal AO + Jimenez `MultiBounceAO` (replaces static triple-darkened `vPoseVisibility`!)
    - Path B pure-GPU Cauchy-Green **Material-Anchored Cellular Phasor Wrinkles** (when `usePathBStrain`)
    - 4-Fabric Anisotropic GGX + Charlie/LTC Sheen + Discrete Anti-Aliased Crystal Glints on women's leotards
    - Supports all 7 diagnostic heatmaps via `uHeatmapMode` uniform (`0..7`)!
  - Returns `{ material, uniforms, setOpticalMode(mode), setHeatmap(mode), updateLight(pose) }`
- `createClothMaterialV2(sharedEnv, options)`:
  - Dedicated physical garment material for Theory B & C separated trousers (`STRAIN_SHELL_CURVATURE` mode):
    - Consumes `aChart`, `aTailor`, dynamic `aStrain(Cuu, Cuv, Cvv, kappa_comp)`, dynamic `aContact(d_clear, p_contact)`!
    - 4-octave **Material-Anchored Cellular Phasor Wrinkles** with Cerda-Mahadevan scaling, automatic arclength conservation (zero double-folding!), `kappa_comp` attenuation, unilateral `d_clear` buckling, stitched pintuck barrier, high-passed `textile.webp` yarn, Anisotropic Satin GGX aligned to deformed warp/weft yarn frame, Charlie/LTC grazing sheen, 24-Capsule AO, and heatmap modes!
  - Returns `{ material, uniforms, setOpticalMode(mode), setHeatmap(mode) }`
- `upgradeHairV2(rig, sharedEnv, options)`:
  - Upgrades `web/film/groom.js` hair meshes with Marschner-inspired dual-specular R + TT + TRT shader + subtle `200 Hz` modal bun/curl secondary dynamics driven by `contactG` and `angVel`!

### `shaders/delta-sss.js`
Exports:
- `createCroppedDeltaSSS(renderer)`:
  - Adaptive Cropped Skin-Only Separable Burley Delta-SSS post-pass for Theory C (`Hero` mode):
    - Projects tight padded screen-space crop box around the athlete (`<= 512×512` non-MSAA `HalfFloat` `Raw/TempH/Delta`, ~5 MB VRAM)
    - Automatically bypasses (`0 ms`, `sssActive = false`) when red MFP `< 0.75 px` (Wide camera!)
    - Renders skin-only diffuse pass + linear depth -> 2× 7-tap bilateral Burley H/V blur -> composites signed `Delta` cleanly over main scene (zero cloth/hair bleed, specular razor-sharp!)
    - Also renders optional cropped-box diagnostic overlay when `heatmap === 'sss'`!
  - Returns `{ render(scene, camera, athleteGroup, skinMeshes, showBox), sssActive, lastMs, cropRect, dispose }`

---

## 5. `studies/realism-v2/theories/` (owned by `builder-theories-abc` & `builder-theory-d`)

Every theory module exports a factory `createTheoryX()` returning a `RealismTheory` object:
```js
{
  id: 'v1' | 'A' | 'B' | 'C' | 'D',
  label: string,
  shortLabel: string,
  backend: 'webgl2' | 'webgpu',
  async init(context /* { renderer, scene, athlete, kit, lightingMode, sharedCache } */),
  async setAthlete(athlete /* 'male' | 'female' */),
  setKit(arenaEntry),
  setLightingMode(mode /* 'birmingham' | 'gym' | 'raking' */),
  setOpticalMode(mode /* 'parity' | 'hero' */),
  setHeatmap(mode /* 'none'|'strain'|'streamlines'|'curvature'|'clearance'|'capsules'|'activation'|'sss' */),
  resetToEquilibrium(snapshot),
  step200Hz(snapA, snapB, dt),
  prepareFrame(alpha, camera),
  render(renderer, scene, camera),  // default: renderer.render(scene, camera); Theory C adds Delta-SSS; Theory D uses WebGPURenderer!
  getRoot(),
  getBounds(outBox),
  getTelemetry(),
  dispose()
}
```
