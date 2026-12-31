# Realism v2 (LYR-241) — Competing End-to-End Theories, Systems Reconciliation & Phase 2 Demo Architecture

**Agent**: `theory-architect` (Systems Integrator, Devil's Advocate & Demo Evaluation Architect)  
**Inputs Reconciled**: All 10 peer specialists (`rig-forensics`, `skinning-psd`, `muscle-math`, `cloth-physics`, `wrinkle-strain`, `skin-shading`, `cloth-shading`, `browser-perf`, `asset-strategy`, `dynamics-sim-audit`) + direct audit of `web/turntable.html`, `web/visuals/*`, `web/cast/*`, `web/film/*`, `studies/shapes/*`, and `scripts/bench-render.mjs`.  
**Scope**: Phase 1 architectural convergence on **4 genuinely distinct, competing end-to-end Realism v2 theories** + a **concrete, runnable Phase 2 interactive browser comparison harness** and evaluation protocol for LYR-241.

---

## 1. Executive Synthesis: Seven Ground-Truth Discoveries That Reshape Realism v2

Cross-checking all 10 specialist audits uncovered seven hard empirical realities in this repository that invalidate naive CG assumptions and establish the exact engineering boundaries for every candidate theory:

1. **Actual Dressed Mesh Scale & 4-Pass Multiplier (`skinning-psd`, `rig-forensics`, `browser-perf`)**:
   - The brief cited raw MHR LOD0 (`73,639 v / 147,274 t`), but direct ATH5 binary decoding reveals the shipped dressed meshes are **`89,826 v / 179,648 t` (male, 2.50 MB gz)** and **`79,642 v / 159,280 t` (female, 2.14 MB gz)** due to `tailoring.py` garment edge subdivision.
   - During gameplay, the skinned athlete vertex program runs up to **4 times per frame** (main color + `body-depth.js` key shadow + `sunlight.js` window shadow + `reflection.js` court mirror). Any heavy per-vertex deformation (e.g., DDM v0 covariance+SVD or dense per-vertex MLP) multiplies by 3–4× unless computed once into a GPU buffer or kept strictly sparse (`≤ 20%` tagged vertices).

2. **Real Trampoline Physics Are 4–5× More Extreme Than Estimated (`dynamics-sim-audit`, `cloth-physics`, `rig-forensics`)**:
   - Live WASM and JS replay probes on the actual `200 Hz` (`5 ms`) physics engine measured:
     - **Peak normal bed acceleration**: **`52.68 g`** (`516.24 m/s²` normal, `+506.44 m/s²` net; `37.84 g` best 20 ms average; `30 ms ≥ 26 g`; `95 ms ≥ 8 g`; `245 ms` stroke) on the 6 m late-tuck extension (`30.38 g` on `strongHeightRun`; `28.27 g` / `43.79 g` on DMT spotter at 200/600 Hz) — **far above the `8–12 g` estimate**.
     - **Peak angular velocity & whip**: **`24.43 rad/s` (`1,400°/s`)** yaw twist cap (`5`-twist wrap), **`14.63–16.06 rad/s` (`838–920°/s`)** pike→tuck pitch (`-2,339.8 / +2,568.8 rad/s²` opening/braking), and **`8,195 rad/s²`** peak fitted knee channel acceleration (`~334 g` tangential whip at a `0.40 m` cuff)!
     - **Discrete velocity jumps & 0G duration**: `~2.24 m/s` one-tick discrete launch velocity corrections (must NEVER be finite-differenced as physical `450 m/s²` wind pulses!) and true zero-contact `0G` windows up to **`2.255 s` (Trampoline) / `1.805 s` (DMT)**.
   - **Architectural Law**: At `400 Hz` (`h = 2.5 ms`), a `52.68 g` inertial-only step displaces fabric by `a·h² = 3.23 mm` — **exceeding the entire `2.0 mm` finger-grip clearance!** Therefore, every dynamic solver MUST use: (a) a **fixed `200 Hz` visual driver (`400 Hz` contact substeps)** interpolated-only at `120 Hz` (never variable `rAF` `dt`), (b) **exact finite inertial frame transport** ($Q = R_1^\top R_0$, eliminating explicit Coriolis energy growth), (c) **swept CCD + hard shin-first contact ordering**, and (d) **causal `25 ms`-filtered impulse loads + `tanh` anatomical saturation** for soft tissue.

3. **Multi-Layer Garment Separation Works TODAY Without Blender or MHR `.npz` (`asset-strategy`)**:
   - **`female.bin`** already stores **100% bare anatomical skin** on the entire legs (`24,225 v`) and arms (`13,772 v`) before runtime `neckline.js` adds sleeved kits.
   - **Empirical proof on `male.bin`**: Damped fixed-point inversion of the exact checked-in `scripts/athlete/cast/slacks.py` equations converges on the leg tubes (`19,706 v`) to **`p50 = 0.001 mm`, `p95 = 0.267 mm` residual** (ankle shrinks from `110.7×89.4 mm` to `82.1×65.1 mm`, matching bare female ankle within `1.2 mm`), and re-applying ease without static `_tucks` produces a **wrinkle-free tailored trouser surface with `0` flipped triangles out of `75,839`**.
   - Pelvis yoke (`-ly < 0.194`) caps `bridge` inversion at `0.45` (+2 Taubin passes) to emit a clean, modest compression-brief inner hull (`4–6 mm` recessed), and `1,025` ankle vertices ALREADY overlap `cut.x > 0 && cut.y > 0` across a `46.6 mm` cuff band so lifting trousers reveal solid white ribbed socks!
   - **Result**: **Theories A, B, and C (and a WebGPU architecture preview of D) are 100% buildable in Phase 2 directly from checked-in repo assets with zero new AI art, zero Blender, and zero MHR `.npz` downloads.**

4. **Strict 120 Hz (`8.33 ms`) Desktop Budget & Three Non-Negotiable GPU Cliffs (`browser-perf`)**:
   - Historical M2 baseline (LYR-198 Tokyo Side/Wide at capped `2,073,600` physical px, DPR=2): **`2.8–3.2 ms` GPU** (with occasional 120 Hz deadline misses already). Subtracting `0.5–1.0 ms` compositor/queue reserve leaves **`~4.13–5.03 ms`** usable headroom (CPU + GPU combined when serial).
   - **Realism v2 target delta**: **`≤ 1.5 ms` added CPU** and **`≤ 1.5–2.5 ms` added GPU** (acceptance: p95 completion `≤ 7.5 ms`, `≤ 1%` confirmed/displayed missed 120 Hz slots).
   - **Three fatal cliffs eliminated by cross-team reconciliation**:
     1. *No Hybrid WebGPU→CPU→WebGL2 live cloth*: `mapAsync` cross-queue readback adds `1–3` frames (`8.3–25 ms`) of staleness = `80–238 mm` limb position error at `1,000°/s`. Stay **Unified WebGL2** OR **Unified WebGPU**.
     2. *No Full-Screen 4× MSAA MRT for SSSS*: Adding a second full-viewport `4× MSAA RGBA16F` color attachment adds **`+82.94 MB`** + separate resolve across the whole arena! `skin-shading` + `browser-perf` replaced it with **Adaptive Cropped Skin-Only Delta-SSS** (`≤ 512²` non-MSAA `Raw/TempH/Delta`, `~5.5 MB`, **auto-bypassed in Wide → `0.00 ms`**, `0.45–0.80 ms` Close only).
     3. *No Dense Per-Vertex Neural PSD*: Even a tiny `16→32→3` MLP on `89,826` verts is **`54.6M` MACs/frame** (`164M+` across 3 passes). Neural/RBF PSD MUST run **once per pose/region on CPU or GPU (`~0.6M` MACs)** to predict low-rank coefficients for a sparse RGBA16F delta atlas.

5. **Exact Zero-Touch Rig Boundary vs. Two-Phase Evolution Threshold (`rig-forensics`)**:
   - Two read-only boundaries exist: (1) raw `contactsOnly` `bodyMeter` (physics/scoring) and (2) fitted `castRig` + hidden proxy socks (stage COM placement). Freezing BOTH and evaluating all Realism v2 helpers, muscles, cloth, and hair downstream of `person.updateMatrixWorld(true)` inside `feet.apply → build.apply/palette → tension/seatImprint → shadows/draw` guarantees **bit-identical shape transitions, scoring, and replays** by mathematical induction!
   - **Crucial insight**: Even **MHR's native 127-joint skin weights** are a **display-side asset** that can be driven downstream of the 17 joints! A true **Two-Phase physics rig evolution** is ONLY needed if independent scapula reach, hip socket translation (proven impossible on straight locked pike without breaking fixed leg lengths: $d \notin [|a-b|, a+b]$), or active toe propulsion must alter authoritative mass/COM/momentum or scored shape reachability.
   - **Grip contact invariant**: Any dynamic trouser mesh MUST preserve frozen `grip.js` finger transforms and pass `grip.test.js`-style triangle checks against the final cloth mesh (**all 5 distal pads `< 2.0 mm`**, deepest embedded point **`> -0.6 mm`**).

6. **Shared Photoreal Optical Floor ("Apples-to-Apples Parity Rule") (`skin-shading`, `cloth-shading`)**:
   - Realism v1's "CGI/mannequin" read stems heavily from six fixable shader bugs — most dramatically the **Poreless Head Bug** (`web/cast/skin.js:204,212,214`, where `body = 1. - smoothstep(.611, .667, vRest.y)` literally zeros out pores, flush, and bump above the jawline!), single-lobe clamped GGX blocking `lightAtlas` Lobe 0, baked scalar `vPoseVisibility` triple-darkening crevices into charred grey, and `dFdx` 2×2 quad-faceted curvature.
   - **Design Discipline**: All 4 competing theories MUST share a common **Tier-1 Photoreal Optical Floor** (fixed faceless head micro-grain, Dual-Lobe GGX `F0=0.028` + Lobe-0 IBL, Penner `256²` Curvature + `128×64` Shadow-Penumbra SSS LUT, Analytical Ear/Finger Thickness Transmission, Region-Indexed 24-Capsule Bent-Normal AO + Jimenez `MultiBounceAO`, magnesium chalk, shared 4-fabric anisotropic GGX + Conty-Kulla Charlie sheen, and Marschner R/TT/TRT hair) so theories compete honestly on **deformation, muscles, cloth physics, and contact mechanics**, while higher theories unlock **mechanically enabled Hero Optics** (solver-driven `C = FᵀF` yarn frames, cropped Delta-SSS, discrete crystal glints, 3-tap anisotropic IBL / LTC).

7. **Garment Asymmetry Law (`wrinkle-strain`, `cloth-physics`, `asset-strategy`)**:
   - **Women's 4-way stretch metallic/Lycra leotards** (`8–15%` pre-stretched) achieve **~95% of film realism** with pure-GPU Cauchy-Green strain wrinkling (`C = FᵀF`) + muscle bridging + crisp bindings/crystals — minimal gain from full XPBD billowing.
   - **Men's loose competition trousers** (`10–35 mm` ease) hit a **hard visual ceiling** on any fused/clothless approach: zero air-gap detachment, zero `0G` float, zero `52.7G` inertial droop/cuff stacking, and no non-local `20–40 cm` diagonal tension lines. Only a **separated physical trouser shell + sub-mesh strain wrinkles** crosses into true film realism.

---

## 2. Devil's Advocate Reconciliation Ledger (Cross-Team Conflicts Caught & Resolved)

| # | Conflict / Fragile Assumption | Caught By | Mathematical / Architectural Resolution Adopted Across All Theories |
|---|---|---|---|
| **1** | `BRIEF.md` assumed `8–12 g` bed loads & `600–1000°/s` spins; early muscle/cloth/wrinkle drafts tuned springs/substeps to `12 g`. | `dynamics-sim-audit` + `cloth-physics` + `theory-architect` | Re-anchored all physics to measured WASM peaks (**`52.68 g`**, **`24.43 rad/s` = `1400°/s`**, **`8,195 rad/s²` knee whip**). Cloth runs fixed `200 Hz` / `400 Hz` substeps with swept CCD + exact transport; soft-tissue ODE uses causal `25 ms` filtered impulse load + `tanh` clamp (`4–9 mm`). |
| **2** | Raw `d²y/dt²` of trampoline root or bed nodes creates fake `-1,345 m/s²` / `1,911 g` spikes on discrete launch/rebound adjustments. | `dynamics-sim-audit` + `cloth-physics` + `rig-forensics` | **Never finite-difference raw root/bed nodes.** Drive visuals from explicit solver contact impulse `J_bed/(70·dt)` and tag discrete launch/seek events separately; apply launch impulses once in exact frame transport. |
| **3** | Naive vertex-shader `DQS` differentiation yields `FᵀF ≡ I` (zero strain), while `dFdx/dFdy` UV gradients break across cylindrical seams & zoom levels. | `wrinkle-strain` + `cloth-shading` | Fused path computes `J_U` from seamless 3D rest coordinates (`vRest`/`vArm`/`vLeg`) in uniform control flow with **dual absolute + Frobenius condition-number validity guard**; shell path scatters rotation-invariant per-triangle `C_T = F_Tᵀ F_T` panel-internally (`aStrain: vec4`). |
| **4** | `body-depth.js` renders `BackSide` into the shadow map, breaking naive Jimenez shadow-map thickness (`|d_rec - d_shad| ≈ 0` on back faces!). | `skin-shading` | Replaced shadow-map thickness with load-time precomputed/analytical per-vertex thickness `aSkinGeom.y` (ears, fingers, webs, Achilles) + capsule macro-visibility gate (**0 extra shadow passes**). |
| **5** | Full-screen `4× MSAA RGBA16F` MRT for SSSS adds `+82.94 MB` + resolve across the whole arena; and `shutter.js` `athleteBounds` empties to `(1,1,0,0)` on paused frames! | `browser-perf` + `skin-shading` | Replaced MRT with **Adaptive Cropped Skin-Only Delta-SSS** (`≤ 512²` non-MSAA, `~5.5 MB`) driven by padded current-frame projected skeletal landmark bounds; auto-bypasses (`0 ms`) in Wide shots (`pixelMFP < 0.75 px`), and cleanly orders transparent `GROOM_FINE` hairline wisps. |
| **6** | `muscle-math` bulges + `skinning-psd` shoulder ARAP + `cloth-physics` trouser colliders could double-inflate shoulders/legs or crush finger grip clearance. | `skinning-psd` + `muscle-math` + `cloth-physics` | Strict display order: `17 joints → Twist/CoR/DQS + passive PSD/crease → Delta-from-bind Muscles (tapered to 0 at ±25 mm creases & weighted by 1-psd_override in shRows) + 24-ODE inertia → Final clearance`. Shared **24-capsule CPU UBO** (`768 B`) drives Muscle + Cloth Colliders + Skin Capsule AO simultaneously with **0 mm** tibial crest bulge and `-2.5 to -3.5 mm` soft-tissue shin indent under grip. |
| **7** | `male.bin` `cut.x` was overwritten to `+0.05` across the `4,378v` waistband (`pack.py:44`), and `textile.webp` bakes `2.4 cm` static folds that fight dynamic cloth. | `asset-strategy` + `rig-forensics` + `wrinkle-strain` | Trousers split strictly on pitched waist plane `0.141 - y - 0.105x + 0.010z = 0` (`arm < 0.25`); `textile.webp` frequency-split (keep `< 4.8 mm` yarn band, attenuate static fold height to `0` on simulated cloth and by `1 - smoothstep(1.02, 1.12, λ_max)` on fused mesh). |
| **8** | `18` capsules evaluated per fragment at Close (`456k–726k` px) costs `8.2–13.1M` evals/frame, blowing the 120 Hz shading budget. | `browser-perf` + `skin-shading` | Switched to **Region-Indexed Vertex Capsule AO + Bent Normals** (`uvec4 capNeighbors`, 2–4 non-self neighbors → `~270k` evals/frame, color pass only!) + `1–2` per-fragment contact capsules ONLY in hands/armpits/chin/hem zones. |
| **9** | Scrubbing `studies/shapes/` or orbiting `turntable.html` causes non-deterministic cloth jitter or explosive velocity spikes across frame jumps. | `dynamics-sim-audit` + `cloth-physics` | **Turntable**: solve to fixed static equilibrium and orbit camera only. **Replay/Shapes**: canonical `200 Hz` checkpoint cache + deterministic replay from nearest checkpoint (with stateless equilibrium fallback on cold seek); never differentiate across discontinuities. |

---

## 3. Four Competing End-to-End "Realism v2" Theories

These four theories represent genuinely different architectural philosophies spanning the entire Realism v2 design space — from zero-sim pure-GPU speed (Theory A), to pragmatic CPU/WASM multi-layer cloth + muscle physics (Theory B), to GPU-compute continuum soft-tissue + implicit contact + hero optical scattering (Theory C), to an offline MHR-127 `ATH6` rebuild + Low-Rank Neural PSD + Unified WebGPU / optional Two-Phase physics rig upgrade (Theory D).

```text
                       VISUAL & PHYSICAL REALISM CEILING
                                      ▲
                                      │           [Theory D1/D2: MHR-127 ATH6 +
                                      │            Low-Rank Neural PSD + Unified WebGPU
                                      │            (+ optional Phase-2B Physics Rig)]
                                      │                         ★
                                      │         [Theory C: Biomechanical Continuum +
                                      │          Implicit Contact-Folding + GPU Cloth +
                                      │          Adaptive Delta-SSS / Hero Optics]
                                      │                   ●
                 [Theory B: Split-Shell Co-Rotational XPBD Cloth +
                  24-Region Muscle/Tissue Hybrid + 4-Octave Strain Wrinkles]
                               ◆  <── Pragmatic 120 Hz Hero Sweet Spot (Today's Assets)
                                      │
  [Theory A: Pure-GPU Anatomy + Twist/CoR/PSD +
   Strain-Tensor Wrinkles + Photoreal Optics]
            ▲  <── Safest 120 Hz Floor (Zero Cloth Sim)
                                      │
  [v1 Baseline] ●                     │
  ────────────────────────────────────┼────────────────────────────────────────►
   Low Complexity / WebGL2 Today      │       High Complexity / WebGPU / Offline Pack
```

---

### Theory A: "Zero-Sim GPU Anatomy & Strain" *(The Ultralight 120 Hz WebGL2 Bet)*

#### Thesis & Philosophical Bet
> **"Eliminate every v1 mannequin/skinning/shading/static-wrinkle defect strictly inside WebGL2 vertex & fragment shaders — zero CPU cloth solver, zero dynamic vertex buffer uploads, zero mesh splitting, zero rig risk."**  
> *Why this theory might win*: If desktop gameplay is mostly viewed from Wide/Follow cameras and the user prizes rock-solid, zero-jitter `120 Hz` frame pacing, instant scrubbing, zero poke-through risk under `52.7G` / `1400°/s`, and maximum realism-per-millisecond — Theory A achieves **~95% of film realism on women's leotards & bare legs, ~88% on male singlets & arms, and 100% faceless-head photorealism** at **`< 1.0 ms` total added GPU cost** and **`< 0.25 ms` CPU**.

#### Full Stack Specification
| Subsystem | Concrete Specification |
|---|---|
| **Rig / Display Joints** | **Untouched 17-joint physics/measuring rig.** Downstream **93-bone procedural display palette** (`skinning-psd`): 47 existing (17 body + 30 fingers) + 8× 3-span limb shaft twist helpers (eliminating forearm/wrist/thigh candy-wrapper shear from `1.37 → 0.22`) + chest-driven scapula/clavicle auto-rhythm + patella/olecranon landmarks + cubic-Hermite spine redistribution + gluteal/iliac fold helper. |
| **Skinning / PSD** | **Le & Hodgins (2016) Optimized CoR** (precomputed directly from `male.bin`/`female.bin` via triangle quadrature in Node/Worker, `1.08 MB` float3) **or DQS + passive radial anti-bulge**, layered with **Sparse Rank-4 RBF-PSD** (`≤ 20%` tagged verts: rebased shoulder keys + newly fitted elbow/knee/hip ARAP keys in `1.15 MB` RGBA16F atlas). |
| **Muscles & Tissue** | **Tier B-Lite Biomechanical Field (`muscle-math` P1+P2+P3A)**: 28 Hill-activated analytic muscles (anisotropic bone-blocked constant-volume bulge + isometric co-contraction furrow/tendon sharpening + Eulerian proximal/distal skin sliding + analytical surface-gradient normals & $\Delta\kappa_{\text{bulge}}$) + optional **`< 0.03 ms` CPU 24-region bone-local Kelvin-Voigt ODEs** uploaded as `24 vec4` uniforms (saturated for `52.7G`, stateless snap on scrub!). Zero per-vertex simulation state. |
| **Cloth & Garments** | **Zero cloth solver (Fused MHR mesh).** Existing `male.bin` / `female.bin` topology with load-time `panels.py` static-fold stripping (and optional `slacks.py` `_tucks` attenuation via damped inversion) so garments remain single-mesh, single-draw-call, zero poke-through. |
| **Wrinkles & Micro-Detail** | **Path B Pure-GPU Cauchy-Green Strain Wrinkles (`wrinkle-strain`)**: Uniform-control-flow screen-space Jacobians `J_U`, `J_p` on seamless `vRest`/`vArm`/`vLeg` with dual absolute+condition-number guard → closed-form 2×2 eigendecomposition → **Material-Anchored Cellular Phasor Noise** (`Λ ∈ [8, 60] mm`) + Cerda-Mahadevan garment wavelengths + `F C⁻¹ ∇h` normal push-forward + `V_cavity` + analytic tuck/pike palm-grip fan perturbation + `2–4 mm` unilateral normal micro-buckling on trousers + dynamic attenuation of `textile.webp` static folds under stretch. |
| **Skin / Cloth / Hair Shading** | **Shared Tier-1 Photoreal Optical Floor** (`skin-shading` + `cloth-shading`): Fix Poreless Head Bug (`skin.js:204`), smooth cotangent vertex curvature `aSkinGeom.x` + $\Delta\kappa_{\text{bulge}}$, `256²` Penner Curvature + `128×64` Shadow-Penumbra SSS LUT, load-time ear/finger thickness back-scattering, Dual-Lobe GGX (`F0=0.028`, Lobe-0 IBL), Charlie vellus sheen, magnesium chalk, Region-Indexed 24-Capsule Bent-Normal AO + `MultiBounceAO`, shared 4-fabric anisotropic GGX + Charlie sheen (de-lit `complexion.mjs --pbr` maps + `1024×1280` male singlet canvas), Marschner/Kajiya-Kay R/TT/TRT on `groom.js` (+ optional 8–16 mode `200 Hz` hair/bun micro-inertia!). |
| **Compute Backend** | **100% Pure WebGL 2 (`Three.js r180`)** — zero WASM cloth, zero FBO solver, zero WebGPU port required. Works on every desktop browser (Chrome, Safari, Firefox) and offline standalone builds. |
| **Asset Strategy** | **100% Buildable TODAY** from checked-in `male.bin`, `female.bin`, `design/materials/*.png` (`--pbr` re-bake), `textile.webp` (high-passed), and `web/arenas/` vector kits. **Zero Blender, zero MHR `.npz`, zero new AI art.** |

- **Rig Compatibility Verdict**: **100% Zero-Touch Phase-1** (measuring rig, shape transitions, `driver.test.js`, `grip.test.js` untouched).
- **Predicted 120 Hz Budget (M2, `2.07 MP` DPR=2 cap, reconciled with `browser-perf`)**:
  - **Added CPU**: `+0.08–0.25 ms` (93-bone palette + RBF weights + 28 muscle activations + 24-capsule UBO + 24-ODE tissue).
  - **Added GPU**: `+0.50–0.95 ms` (`+0.35–0.55 ms` sparse PSD/CoR/muscles across passes + `+0.20–0.40 ms` strain phasor + Tier-1 skin/cloth/hair optics).
  - **Total Estimated GPU**: **`3.30–4.15 ms`** (massive **`4.18–5.03 ms` safety margin** inside the `8.33 ms` 120 Hz slot!).
  - **Memory / Download Delta**: `+2–4 MB` VRAM (`0.59 MB` SSS LUTs + `1.15 MB` PSD atlas + `1.08 MB` CoR + `1.4 MB` static attrs), **`~0–0.4 MB`** compressed download delta.
- **Biggest Risks & Failure Modes**:
  1. **Hard Visual Ceiling on Male Trousers**: Trousers stay shrink-wrapped to leg silhouette — **zero `10–35 mm` air gap, zero `0G` airborne float, zero `52.7G` bed-compression droop/cuff-stacking, zero centrifugal flare at `1,400°/s`, and no non-local `20–40 cm` diagonal pull-lines**. Fails the user's "real fabric physics" goal in slow-mo and side-profile male clips.
  2. **Deep Tuck/Pike Self-Intersection**: CoR + RBF-PSD improves joint shapes dramatically, but without contact projection, extreme `150°` thigh-on-calf / `140°` torso-on-thigh contact can still show minor interpenetration.
  3. **Piecewise-Constant Screen Derivatives**: Path B `dFdx`/`dFdy` strain is constant per `~6 mm` triangle; noticeable only at extreme macro zoom unless smoothed via a tiny vertex-strain pass.

---

### Theory B: "Split-Shell Co-Rotational XPBD Cloth + Biomechanical Muscle Hybrid" *(The Pragmatic 120 Hz Film-Realism Bet — Recommended Hero Candidate)*

#### Thesis & Philosophical Bet
> **"Put genuine real-time cloth simulation strictly where silhouette detachment and fabric inertia transform realism (men's loose trousers + subtle elastic residual shells), pair it with analytical 4-octave strain wrinkling and biomechanical muscles/inertia, and execute it inside production WebGL2 + WASM-SIMD at 120 Hz using assets peeled directly from `male.bin`/`female.bin` TODAY."**  
> *Why this theory might win*: It directly answers every single word of the user's prompt — *"real fabric physics if possible, and real muscles. something that is realistic"* — while preserving **100% of the 17-joint rig**, **100% of the existing WebGL2 arena/trampoline/sensor pipeline**, **zero Blender / zero MHR `.npz`**, and a realistic **120 Hz desktop WebGL2 frame budget**!

#### Full Stack Specification
| Subsystem | Concrete Specification |
|---|---|
| **Rig / Display Joints** | **Untouched 17-joint physics/measuring rig.** Same **93-bone procedural display palette** as Theory A (`skinning-psd` twist + scapula/clavicle + patella/olecranon + Hermite spine + glute fold), exporting pre-inverse-bind world/pelvis frames `G_i` at both substep endpoints $(t_0, t_1)$ for swept colliders. |
| **Skinning / PSD** | **CoR (or DQS + anti-bulge) + Sparse Rank-4 RBF-PSD** (`≤ 20%` tagged verts: shoulders + elbows + knees + hips) on the inner/bare body shell. |
| **Muscles & Tissue** | **Full Tier-B Biomechanical Hybrid (`muscle-math` P1+P2+P3A)**: 28 Hill-activated analytic muscles + Eulerian skin sliding + analytical normal/$\Delta\kappa_{\text{bulge}}$ + **24-region bone-local activation-modulated Kelvin-Voigt ODEs** (causal `25 ms`-filtered `J_bed/(70·dt)` + clamped centrifugal load, `tanh`-clamped `4–9 mm`, `< 0.03 ms` CPU). **Zero-readback coupling**: bare-leg muscle capsules directly drive cloth swept collider radii ($\Delta r \in [-7, +14]\text{ mm}$, `0 mm` bony tibial crest, `-2.5 to -3.5 mm` soft-tissue shin indent under active grip) AND tight-garment fabric bridging (`55–75%` furrow low-pass on leotard/singlet). |
| **Cloth & Garments** | **True Multi-Layer Split Garments (`asset-strategy` + `cloth-physics`)**:<br>• **Inner Male Body**: Reconstructed at load (`< 20 ms` JS) via verified damped fixed-point inversion of `slacks.py` (`p50=0.001 mm`, `p95=0.267 mm`) + modest brief yoke (`bridge ≤ 0.45`) + restored `1,025v` `1.45 mm` sock cuff (`46.6 mm` overlap band); interior unexposed thigh/pelvis tris recessed/culled to guarantee zero transient poke-through.<br>• **Male Trousers (Full Sim)**: **Procedural 4-panel 2D sewing-pattern mesh** (`2,048` verts portable 120 Hz default; `3,072` verts close-up toggle; `17–24 mm` equilateral tris, flat rest-metre `(U, V)` + `seamDist` on outseam/inseam/pintuck/waist/cuff) solved in **pelvis-local coordinates with exact finite inertial transport** ($Q = R_1^\top R_0$), **fixed `200 Hz` source / `400 Hz` contact substeps** (`3–4` substeps/120 Hz frame, 1 GS sweep/substep, `6N` warp/weft/bias + hinge bending + LRA tethers), **aerodynamic quadratic drag** (`ρ=1.2`, inner-leg shielded), **swept CCD + hard shin-first ordering** against 24 tapered body capsules + **swept palm + 15 digit capsules/hand** with Coulomb grip stick and feasible-corridor fallback (`grip.test` `< 2 mm` / `> -0.6 mm`), plus deterministic canonical checkpoint replay on scrub.<br>• **Male Singlet (`650–900 v`) & Female Leotard (`900–1,500 v` toggle vs strain-only fused MHR)**: 2–4 step skinned residual thin-shell (tight elastic pretension + subtle lumbar air-gap) with 100% `neckline.js` + 21-kit `womens-art.js` compatibility. Socks stay skin-bound + cuff lip. |
| **Wrinkles & Micro-Detail** | **Path A 4-Octave Multi-Scale Strain Wrinkling (`wrinkle-strain`)**: Solver scatters rotation-invariant panel-interior `C_T = F_Tᵀ F_T` + asymmetric sim-clock EMA (`τ_rise=25 ms`, `τ_relax=55 ms`) + coarse normal curvature `kappa_comp` + clearance `d_clear` + pressure `p_contact` (`24 B/v` = `48–72 KB/frame`). Shader synthesizes sub-Nyquist band `Λ ∈ [8, 80] mm` via **Material-Anchored Cellular Phasor Noise** with **automatic arclength conservation** (zero double-folding where coarse mesh already buckled!), **`kappa_comp` curvature guard**, **unilateral outward-only buckling** (`-0.7 d_clear` clamp), stitched pintuck wrinkle barrier, and high-passed `textile.webp` (`0` static fold ghosts). |
| **Skin / Cloth / Hair Shading** | **Shared Tier-1/2 Photoreal Optics + Mechanically Unlocked Cloth/Groom Features**: Solver-driven actual yarn frames $(f_u, f_v)$ + strain-modulated satin/Lycra anisotropy/sheen + dynamic cloth-hem proximity AO on skin (`aContact`) + **Close Discrete Crystal Glints** (`1536×1024` RGBA8 stone-ID sidecar generated from `womens-art.js`, `0` network bytes, footprint-filtered slope Gaussian) + **8–16 mode `200 Hz` modal hair/bun secondary dynamics** (`1–4 mm` curls / `3–6°` bun bounce, clipped against scalp, sharing vertex path in color/shadow/solar passes). |
| **Compute Backend** | **WebGL 2 (`Three.js r180`) + Freestanding Single-Threaded WASM-SIMD (`-msimd128`)** cloth solver (separate from physics WASM, fixed linear memory, `DynamicDrawUsage` persistent VBOs, scalar WASM + typed-array JS fallback). Zero WebGPU arena port needed! |
| **Asset Strategy** | **100% Buildable TODAY** from checked-in `male.bin`, `female.bin`, `design/materials/*.png`, `textile.webp`, and `web/arenas/`. **Zero Blender, zero MHR `.npz`, zero new AI art.** (`< 20 ms` JS init, `0 MB` extra raster downloads). |

- **Rig Compatibility Verdict**: **100% Zero-Touch Phase-1** (measuring rig & shape transitions untouched; downstream `visibleBounds`, `seatImprint`, `body-depth`, `reflection`, and `grip.test` triangle sampling updated to consume the posed cloth buffer).
- **Predicted 120 Hz Budget (M2, `2.07 MP` DPR=2 cap, reconciled with `browser-perf`)**:
  - **Added CPU**: **`+0.85–1.50 ms`** (WASM-SIMD `2,048v` trousers + `650v` singlet/residual + 24 swept capsules + 30 digit proxies + strain scatter + `26–78 KB` VBO `bufferSubData`). *(JS prototype `~1.2–2.2 ms`; `3,072v` close-up mode gated on M2 profiling.)*
  - **Added GPU**: **`+0.65–1.25 ms`** (body PSD/CoR/muscles + 2–3k cloth color/shadow/reflection + 4-octave phasor wrinkles + Tier-2 skin/cloth/hair optics).
  - **Total Estimated GPU**: **`3.45–4.45 ms`**; illustrative serial frame total `~3.2 (v1 GPU) + 1.25 (v1 CPU) + 1.2 (v2 CPU) + 1.0 (v2 GPU) + 0.8 (reserve) = 7.45 ms` (**fits `8.33 ms` 120 Hz slot** when cloth stays at the `2,048v` portable cell!).
  - **Memory / Download Delta**: `+4–8 MB` VRAM (`+6 MiB` optional active-kit Close crystal ID sidecar), `+0.6–1.5 MB` hosted Ready delta (WASM + modes + LUTs).
- **Biggest Risks & Failure Modes**:
  1. **CPU Main-Thread Ceiling**: If trouser resolution grows past `~2.5k–3k` verts or dense grip+bed contacts spike iteration counts, single-threaded CPU solve can cross `1.5 ms` and cause 120 Hz deadline misses (mitigated by strict 8-candidate broadphase cap + `600–800 Hz` hotspot-only rescue + `30–60 Hz` degraded tier fallback).
  2. **Extreme-Load Contact Robustness (`52.68 g` + `8,195 rad/s²` knee whip)**: Requires careful tuning of hard shin-first ordering, soft-tissue shin indent (`-2.5 to -3.5 mm`), and non-penetration fallback so trousers never clip through `grip.js` fingers or explode on 6 m late-tuck rebounds.
  3. **Scrubbing Complexity**: Requires lightweight canonical checkpoint snapshots in `studies/shapes/` (every ~20–40 ticks) so scrubbing backwards/forwards produces identical cloth folds.

---

### Theory C: "Biomechanical Continuum, Implicit Contact-Folding & Hero Optical Shell" *(The Maximum Physical & Close-Up Anatomical Fidelity Bet)*

#### Thesis & Philosophical Bet
> **"Eliminate every geometric and optical compromise visible in close-up/turntable inspection: add true self-contact flesh folding (`150°` tuck / `140°` pike), two-layer elastic skin sliding over articulated muscle volumes, GPU-resident higher-resolution anisotropic cloth (`3k–6k` verts), and screen-space subsurface scattering + hero anisotropic/LTC cloth optics — while STILL keeping the 17-joint physics rig 100% untouched."**  
> *Why this theory might win*: If side-by-side close-up visual quality in Phase 2 reveals that Theory B's `2k` CPU cloth + forward-only skin still shows slight knee/thigh self-intersection in deep tuck, slightly polygonal trouser creases, or harsh hair-on-forehead shadow edges — Theory C is the **maximum physical & optical realism ceiling achievable without touching the physics rig or downloading MHR `.npz`**.

#### Full Stack Specification
| Subsystem | Concrete Specification |
|---|---|
| **Rig / Display Joints** | **Untouched 17-joint physics/measuring rig.** Same **93-bone procedural display palette** (`skinning-psd`). |
| **Skinning / PSD** | **Contact-First Implicit / Analytic Proxy Skinning (`skinning-psd`)**: Geometric twist + CoR (with **DDM v2** available as a toggleable ablation) followed by **two bounded Newton + half-space contact-plane projection passes** over `10–20%` tagged contact bands (side-paired thigh–calf in `150°` tuck, biceps–forearm in deep elbow bend, anterior torso–thigh in `140°` pike), explicitly creating real fleshy contact creases and eliminating limb-on-limb clipping! |
| **Muscles & Tissue** | **Tier-C Two-Layer Anatomical Cage + Elastic Skin-Sliding Sheet (`muscle-math` P4 + P3A/B)**: Inner articulated bone + `32–44` volume-preserving muscle primitives (`smin` smooth-union iso-surface) + **2–4 GPU compute/TF tangential relaxation passes** over active bare skin so skin slides genuinely over deltoids/biceps/patella/triceps and creases organically at joints; combined with `24`-region Kelvin-Voigt ODEs (or coarse `1,500`-node / `4,000`-tet Neo-Hookean XPBD soft-tissue lattice in WebGPU for propagating bed-impact surface waves & localized hand/seat compression). |
| **Cloth & Garments** | **GPU-Resident High-Resolution Anisotropic Continuum Cloth (`cloth-physics` + `browser-perf`)**: **`3,072–6,000` vertex** procedural sewing-pattern trousers (or **`25,776v` iso-cut un-wrinkled `male.bin` trouser shell** driven by a `3k–4k` GPU cage via barycentric embedding!) solving true **2D StVK / Cauchy-Green areal strain ($E_u, E_v, G$)** + **exact dihedral hinge bending** (`~9N` constraints) + `900–1,500v` singlet & leotard thin shells. Executed via **two selectable GPU backends** (zero CPU readback!):<br>• **Path C-GL (Production-Compatible WebGL2)**: `RGBA32F` FBO Jacobi ping-pong (`13–17` tiny passes, `64×64` / `128×96` textures) + Transform Feedback VBO bake consumed directly by color/depth/reflection (`2–4 KB` CPU upload/frame!).<br>• **Path C-GPU (Unified `Three.js r180` WebGPU Compute)**: WGSL storage-buffer compute (`12–25` dispatches, zero-copy `STORAGE|VERTEX` reuse + **compute-once full-body skinning** shared across color/shadow/reflection, eliminating the 4× vertex-shader multiplier!). |
| **Wrinkles & Micro-Detail** | **4-Octave Multi-Scale Strain Wrinkling** fed directly on-GPU from the GPU cloth solver's `aStrain` storage/FBO buffer (`0 KB/frame` CPU→GPU strain upload!), plus unilateral `d_clear` buckling and `kappa_comp` anti-double-folding. |
| **Skin / Cloth / Hair Shading** | **Full Tier-3 Hero Optical Stack (`skin-shading` + `cloth-shading`)**:<br>• **Adaptive Cropped Skin-Only Delta-SSS** (Jimenez 2015 / Burley 7-tap H+V on `≤ 512²` non-MSAA `Raw/TempH/Delta`, `~5.5 MB`, **auto-bypassed `0 ms` in Wide**, active in Close/Turntable/Zoomed Replay for true 2D spatial diffusion across hair-lock shadows, muscle valleys, and ear helices; clean `GROOM_FINE` post-SSS/root-masked ordering).<br>• **Hero Cloth Optics**: Choice of **3-tap Anisotropic Reflection Probe** OR **Zeltner-Burley-Chiang (2022) LTC Sheen** integrated against arena bank polygons + **Aperture/Shutter-Integrated Discrete Crystal Glints** (`Σ_t = T_e² ṁ ṁᵀ/12` so `1,000°/s` spins never skip/strobe stone flashes!) + **Close 3-Lobe Marschner Hair** (separate R/TT/TRT exponentials + optical-depth intra-lock self-shadowing + 200 Hz modal bun/curls). |
| **Compute Backend** | **WebGL 2 FBO/TF (for production WebGL2 compatibility)** OR **Unified `Three.js r180` `WebGPURenderer` + WGSL/TSL** (demonstrated venue-independently in Phase 2 first; production arena/sensor port gated on measured win). |
| **Asset Strategy** | **100% Buildable TODAY** from `male.bin`/`female.bin` (`slacks.py` inversion + procedural or iso-cut trousers + `design/materials/*.png` PBR maps). **Zero Blender, zero MHR `.npz`, zero new AI art.** |

- **Rig Compatibility Verdict**: **100% Zero-Touch Phase-1** (physics/measuring rig untouched).
- **Predicted 120 Hz Budget (M2, `2.07 MP` DPR=2 cap, reconciled with `browser-perf`)**:
  - **Path C-GL (WebGL2 FBO/TF, `3,072v` cloth + contact skinning + Tier-3 Close)**:
    - Added CPU: **`+0.25–0.75 ms`** (low CPU! Frees main thread).
    - Added GPU: **`+1.3–2.6 ms` Wide** (`0 ms` Delta-SSS) / **`+2.0–3.6 ms` Close** (`+0.45–0.80 ms` Delta-SSS + `+0.3–0.5 ms` hero cloth/hair + `+0.5–1.0 ms` implicit/skin-slide).
    - **120 Hz Verdict**: Viable at **120 Hz in Wide** (`~4.5–5.8 ms` total GPU); **borderline 120 Hz / 60–90 Hz Hero Close** (or `120 Hz` when Hero toggles are selectively staged).
  - **Path C-GPU (Unified WebGPU Compute, `3,072–6,000v` cloth + compute-once skinning)**:
    - Added CPU: **`+0.25–0.80 ms`**.
    - Added GPU: **`+1.1–2.4 ms` Wide** / **`+1.8–3.2 ms` Close** *(excluding unmeasured arena/sensor WebGPU port delta!)*.
  - **Memory / Download Delta**: `+10–22 MB` VRAM (FBO/storage buffers + `5.5 MB` Delta-SSS + `6 MiB` glint sidecar + optional `5.75 MB` double-buffered compute-once P/N output), `+0.8–2.0 MB` hosted Ready delta.
- **Biggest Risks & Failure Modes**:
  1. **WebGL2 FBO State-Thrash Risk on M2**: `13–17` tiny FBO passes + Jacobi convergence (slower than Gauss-Seidel!) can incur unexpected driver/tile overhead on ANGLE/Metal compared to WASM-SIMD CPU GS.
  2. **Production WebGPU Port Blast Radius**: Porting the full existing game (`material.js`, `groom.js`, `webbing.js`, `bed-shadow.js`, `sunlight.js`, `reflection.js`, `lens.js`, `sensor.js`) from WebGL2 `onBeforeCompile` GLSL to `r180` TSL/NodeMaterial is a large engineering investment (Safari/Firefox OS coverage also lags WebGL2).
  3. **Implicit Contact Mask Seams**: Sharp contact mask transitions or competing contact pairs in `150°` tuck can create artificial fold creases if not feathered carefully; tangential skin-sliding passes require deterministic warmup on scrub.

---

### Theory D: "Next-Gen MHR-127 `ATH6` Production Rebuild + Low-Rank Neural PSD & Unified WebGPU" *(The Full Ceiling / Explicit Two-Phase Upgrade Bet)*

#### Thesis & Philosophical Bet
> **"Unlock the final 10–15% anatomical and performance ceiling that checked-in `male.bin`/`female.bin` cannot reach: rebuild the character asset from upstream Apache-2.0 MHR v1.2.2 (`ATH6` multi-layer pack, pure Python — zero Blender!) to restore native 127-joint clavicle/scapula/twist weights, a clean ~40k-vert pre-clothing body (halving 4-pass vertex cost!), native UVs, and offline multi-joint FEM/ARAP pose correctives predicted by a once-per-pose Low-Rank Neural/RBF PSD on Unified WebGPU Compute — plus an explicitly scoped optional Phase-2B Physics Rig Evolution."**  
> *Why this theory might win*: Every checked-in binary workaround (`slacks.py` yoke modesty cap, synthetic limb twist splitting over collapsed weights, cylindrical UV seam workarounds, and `89.8k`-vert cloth-bloated body geometry) disappears in one clean `ATH6` rebuild that is actually **smaller on disk (`1.9–2.4 MB`) AND faster per vertex pass than v1**, while unlocking true studio-grade MHR-127 anatomy + Neural/RBF PSD!

#### Full Stack Specification (Explicitly Split into Sub-Track D1 vs. Sub-Track D2)
| Subsystem | Concrete Specification |
|---|---|
| **Rig / Display Joints** | • **Sub-Track D1 (Zero-Touch Physics / MHR-127 Display Asset)**: Keeps `pose/skeleton.js` 17-joint physics/scoring **100% untouched**! Upstream `rig.npz` / `lod0.npz` preserves native MHR clavicle (`#38/#74`), limb twist chains (`#38+27..35`, `#2+7..15`), and spine/pelvis weights (`~61` active display bones driven procedurally from the 17 joints, still 4 weights/vert!).<br>• **Sub-Track D2 (Optional Phase-2B Physics Rig Evolution)**: *Only if Phase 2 proves visual-only limits are unacceptable* — upgrades `pose/skeleton.js` + `web/anatomy.js` + `transition/` to add true anatomical scapulothoracic reach, pelvis/lumbar articulation, and active forefoot/toe joints to the authoritative measuring & physics rig. |
| **Skinning / PSD** | **Native MHR-127 Display Weights + CoR/DQS + Once-Per-Pose Low-Rank Neural/RBF PSD (`skinning-psd` + `browser-perf`)**: Offline Python/SciPy ARAP/FEM multi-joint solves (shoulders, `150°` tuck hips/knees, `140°` pike, elbows, wrists) on the clean pre-clothing MHR body → area-weighted PCA rank-4/rank-8 basis packed in an RGBA16F atlas (`0.5–0.9 MB`), driven at runtime by a tiny **once-per-pose/region MLP (`16→24→4` = `480` MACs/region, `~1 KB` FP16 weights, `< 0.05 ms` CPU/GPU)** — strictly NEVER a dense per-vertex MLP! Optional live contact-projection safety pass on top. |
| **Muscles & Tissue** | **Offline FEM-Trained Anatomical Morph Modes** (baked into the Low-Rank Neural/RBF PSD!) **+ 24-Region Activation-Modulated Kelvin-Voigt Soft-Tissue Inertia** (or WebGPU coarse tet-lattice for bed impact). Zero double-counting between PSD and analytic muscles. |
| **Cloth & Garments** | **Unified WebGPU Compute Co-Rotational Cloth (`3,072–6,000 v` trousers + `1,000–1,500 v` singlet/leotard)** simulated against the true pre-clothing nude/brief `~40k`-vert MHR body + exact 24+30 swept capsules, using **Compute-Once Skinning** (`STORAGE|VERTEX`) so color, body-depth, window-sunlight, and reflection passes read already-skinned/deformed buffers once! |
| **Wrinkles & Micro-Detail** | **4-Octave GPU-Resident Strain Wrinkles** (`aStrain` zero-copy from WebGPU cloth compute) + **Native MHR UV Unwrap** (eliminating cylindrical chart seam fallbacks and enabling seamless pore/weave/muscle normal atlases re-projected from `design/materials/*.png`). |
| **Skin / Cloth / Hair Shading** | **Full Tier-3 Hero Optical Stack** (Cropped Skin-Only Delta-SSS, Dual-Lobe GGX + Lobe-0 IBL, 24-Capsule Bent-Normal AO + `MultiBounceAO`, 4-Fabric Anisotropic GGX + LTC/Charlie Sheen, Aperture-Integrated Discrete Crystal Glints, Marschner Close R/TT/TRT Hair + 200 Hz modal dynamics) authored cleanly in **Three.js r180 TSL/NodeMaterial**. |
| **Compute Backend** | **Unified `Three.js r180` `WebGPURenderer` + WGSL Compute** (with automatic fallback to Theory B WebGL2+WASM on older Safari/Linux/offline `file://` builds). |
| **Asset Strategy** | **Offline Pure-Python `ATH6` Pack (Zero Blender, Zero New AI Art)**: Downloads public Apache-2.0 MHR v1.2.2 (`rig.npz` + `lod0.npz`, hashes verified in `web/cast/ORIGIN.md`) and extends `scripts/athlete/cast/` (NumPy/SciPy only) to emit: (1) `~35k–45k` clean faceless brief-covered body with native 61-bone weights & UVs (`1.1–1.4 MB`), (2) separated flat-pattern garments (`120–200 KB`), (3) multi-joint PSD delta atlas (`0.5–0.9 MB`). **Total: `~1.9–2.4 MB` (≤ current `male.bin`!)**. |

- **Rig Compatibility Verdict**:
  - **D1**: **Zero-Touch Physics** (only display asset pack `ATH6` + WebGPU renderer port; `pose/skeleton.js` & shape transitions untouched!).
  - **D2**: **Explicit Two-Phase Rig Migration** — requires versioning `33`-channel/60 fps clip semantics (`transition/`), re-deriving `bodyMeter` mass/COM/inertia tables (`web/anatomy.js`), re-validating spring & DMT landings/roll/seat contacts, shape classification, replay/ranked rules, and golden test traces!
- **Predicted 120 Hz Budget (M2, `2.07 MP` DPR=2 cap, reconciled with `browser-perf`)**:
  - **Added CPU**: **`+0.25–0.70 ms`** (once-per-pose neural/RBF inference + command encoding).
  - **Added GPU**: **`+0.60–1.80 ms` Wide / `+1.30–2.60 ms` Close** *(net! Halving body geometry from `89.8k` → `40k` verts AND running Compute-Once Skinning across the 4 passes recovers `~0.6–1.0 ms` vs v1, paying for a large fraction of the GPU cloth + Delta-SSS! Excludes one-time arena WebGPU port delta.)*
  - **Memory / Download Delta**: `+8–16 MB` VRAM; **`-0.5 to +0.2 MB`** net download size vs v1 (`ATH6` is ≤ `ATH5`!).
- **Phase 2 Demo-ability Honesty Check**:
  - Because MHR `.npz` is **NOT present locally today**, Phase 2 **cannot** ship native MHR-127 weights without fetching the public GitHub release. Instead, **Phase 2 builds a working "Theory D Preview"** in a venue-independent WebGPU studio demonstrating **Unified WebGPU Compute-Once Skinning + `4k–6k` WGSL Compute Cloth + Once-Per-Pose Low-Rank Neural/RBF PSD (trained on synthetic ARAP multi-joint targets over deflated `male.bin`/`female.bin`) + Hero Optics**, while clearly marking the `ATH6` MHR-127 re-pack (and optional D2 physics migration) as an explicit Phase 3 unlock!
- **Biggest Risks & Failure Modes**:
  1. **Highest Engineering & Migration Cost**: Requires both a full `WebGPURenderer` TSL port of all arenas/beds/sensors/reflections AND an offline `ATH6` Python pipeline (plus massive physics/replay migration if D2 is chosen).
  2. **Neural PSD Extrapolation Risk**: Without real offline FEM/ARAP target data, a neural regressor adds zero anatomy and can overshoot on novel multi-twist/tuck combinations unless bounded to plausible PCA envelopes with neutral fallback.
  3. **Browser Coverage Gap**: WebGPU requires WebGL2 fallback (`Theory B` or `A`) for older macOS/Safari (<26), restricted Linux drivers, and offline `file://` standalone HTML pages.

---

## 4. Head-to-Head Master Comparison Matrix

| Dimension | **v1 Baseline** *(Shipped)* | **Theory A** *(Zero-Sim GPU Anatomy & Strain)* | **Theory B** *(Split-Shell XPBD + Muscle Hybrid)* ⭐ | **Theory C** *(Continuum + Implicit Contact + Hero)* | **Theory D** *(MHR-127 ATH6 + Neural PSD + WebGPU)* |
|---|---|---|---|---|---|
| **Philosophical Bet** | Static dressed MHR + basic wrap | Maximum realism-per-ms, zero cloth sim | **Real cloth where it matters + 120 Hz WebGL2 today** | Maximum close-up anatomy & optical realism on 17 joints | Long-term ceiling: clean `ATH6` + WebGPU compute-once (+ opt. D2 rig) |
| **Physics / 17-Joint Rig** | Baseline | **100% Zero-Touch** | **100% Zero-Touch** | **100% Zero-Touch** | **D1: Zero-Touch** / **D2: Two-Phase Migration** |
| **Phase 2 Ready TODAY?** *(No Blender / No `.npz` / No AI Art)* | Live | **YES (100%)** | **YES (100%)** | **YES (100%)** *(C-GPU venue-independent first)* | **Partial** *(WebGPU/Neural preview today; MHR-127 `ATH6` needs public `.npz` download)* |
| **Male Loose Trousers** *(0G / 52.7G / 1400°/s)* | ★★☆☆☆ *(static fused)* | ★★★☆☆ *(great wrinkles, shrink-wrapped)* | **★★★★★** *(`2–3k` XPBD + 4-oct wrinkles + air gap)* | **★★★★★** *(`3–6k` StVK+hinge GPU cloth)* | **★★★★★** *(`3–6k` WGSL cloth over native bare body)* |
| **Female Leotard & Bare Legs** | ★★★☆☆ | **★★★★☆** *(strain Lycra + muscles + bare legs)* | **★★★★★** *(+ residual shell + close glints)* | **★★★★★** *(+ implicit tuck crease + Delta-SSS)* | **★★★★★** *(+ native UVs + MHR-127 shoulders)* |
| **Muscles, Tendons & Soft-Tissue Mass** | ★☆☆☆☆ *(none on cast)* | **★★★★☆** *(28 analytic + sliding + 24-ODE)* | **★★★★☆** *(+ live collider coupling)* | **★★★★★** *(two-layer elastic skin sliding / tet)* | **★★★★★** *(offline FEM-trained PSD + inertia)* |
| **150° Tuck / 140° Pike Contact & Grip** | ★★☆☆☆ *(rigid pinch)* | ★★★☆☆ *(CoR + RBF-PSD, no contact wall)* | **★★★★☆** *(swept cloth+15-digit grip `<2 mm`)* | **★★★★★** *(+ implicit flesh-on-flesh contact folding)* | **★★★★★** *(native MHR-127 + FEM PSD + contact)* |
| **Faceless Head & Skin Optics** | ★★☆☆☆ *(poreless bug)* | **★★★★☆** *(Tier-1: Penner SSS + Dual GGX + Cap AO)* | **★★★★☆** *(Tier-2: + muscle/hem coupling)* | **★★★★★** *(Tier-3: + Cropped Delta-SSS)* | **★★★★★** *(Tier-3 + native UV pore atlas)* |
| **Added CPU (M2, 120 Hz)** | Baseline | **`+0.08–0.25 ms`** | `+0.85–1.50 ms` *(WASM-SIMD 2k)* | `+0.25–0.75 ms` *(FBO/WGPU)* | `+0.25–0.70 ms` *(once-per-pose MLP)* |
| **Added GPU (M2, `2.07 MP`)** | Baseline (`2.8–3.2 ms`) | **`+0.50–0.95 ms`** | `+0.65–1.25 ms` | `+1.3–2.6 ms` Wide / `+2.0–3.6 ms` Close | `+0.6–1.8 ms` Wide / `+1.3–2.6 ms` Close *(net after 40k + compute-once)* |
| **120 Hz Confidence (M2)** | Baseline (occasional miss) | **Very High (Safest)** | **High (at `2,048v` WASM)** | **Medium** *(120 Hz Wide; 60–90 Hz Hero Close)* | **High (D1 WebGPU)** *(post arena port)* |
| **VRAM Delta / Download Delta** | Baseline (`6.0–6.3 MB`) | `+2–4 MB` / `~0–0.4 MB` | `+4–8 MB` / `+0.6–1.5 MB` | `+10–22 MB` / `+0.8–2.0 MB` | `+8–16 MB` / **`-0.5 to +0.2 MB`** |
| **Production Shipping Effort** | Shipped | **Low (1–2 wks)** | **Medium (3–5 wks)** | **High (6–10 wks; FBO tuning or WGPU port)** | **Very High (D1: 8–12 wks; D2: +full physics/replay migration)** |

---

## 5. Concrete Phase 2 Interactive Browser Demo & Evaluation Harness Spec

To let the user inspect, orbit, scrub, slow down, and benchmark **v1 Baseline vs. Theory A vs. Theory B vs. Theory C (and Theory D WebGPU preview)** side-by-side in one cohesive desktop browser experience — and generate authoritative visual proof + 120 Hz telemetry for **LYR-241** — Phase 2 should build an isolated study harness (`studies/realism-v2/`) reusing Tramped's existing turntable, Shape Studio, and Playwright benchmark infrastructure.

### 5.1 Shared Architectural Spine (Build Once, Plug All Theories In)

Instead of four copy-pasted viewers, build **one shared evaluation harness** (`studies/realism-v2/index.html`) where every theory implements a strict TypeScript/JS module contract:

```js
// Shared Phase 2 Pluggable Theory Interface (100% downstream of untouched 17-joint rig)
interface RealismTheory {
  id: 'v1' | 'A' | 'B' | 'C-gl' | 'C-wgpu' | 'D-preview';
  label: string;
  backend: 'webgl2' | 'webgpu';
  init(rig, unpackedAssets, sharedLighting, options): Promise<void>;
  setOpticalMode(mode: 'parity' | 'hero'): void; // Apples-to-apples vs Theory-native hero optics!
  resetToEquilibrium(poseSnapshot): void;        // Pure static settle for Turntable / cold seek
  step200Hz(snapshotA, snapshotB, dt /* 0.005 */, flags /* {seek, launchImpulse, contactImpulse} */): void;
  prepareFrame(alpha /* 0..1 */, camera): void;  // Interpolate 200Hz -> 120Hz, upload UBOs/VBOs
  getTelemetry(): {
    cpuPoseMs, cpuMuscleMs, cpuClothMs, cpuUploadMs,
    clothVerts, substeps, maxStretchPct, p99PenetrationMm,
    gripPadMaxMm, gripDeepestMm, gripPass: boolean,
    sssActive: boolean, drawCalls: number
  };
  setHeatmap(mode: 'none' | 'strain' | 'streamlines' | 'curvature' | 'clearance' | 'capsules' | 'activation' | 'grip'): void;
  dispose(): void;
}
```

**Built-in Scientific Fairness Controls**:
1. **Optical Parity Switch (`Parity` vs. `Hero`)**: Defaults to **`Parity`** (all theories A/B/C/D use the identical Tier-1/2 skin, 4-fabric cloth, and hair closure so you judge **cloth physics, muscles, and joint skinning** without confounding lighting differences!), with a one-click **`Hero`** switch unlocking each theory's exclusive optical upgrades (Cropped Delta-SSS, Discrete Stone Glints, 3-Tap Anisotropic IBL / LTC).
2. **Identical Input Feed**: All active panes subscribe to the **exact same `PoseSnapshot` stream** (from `web/visuals/stills.js` or `studies/shapes/motion.js` + live physics replays), identical Birmingham Event / Training Gym / Solar Window lighting (`web/film/banks.js` + `lighting.bin`), identical camera matrices, and identical `sensor.js` linear tone mapping (`recordedColour`).

### 5.2 Two Synchronized Inspection Workspaces

#### Workspace 1: Enhanced Turntable & Close-Up Anatomical Inspector *(extending `web/turntable.html` & `web/visuals/viewer.js`)*
- **Controls**:
  - **Gymnast**: Male / Female (instant swap preserving camera, pose, and comparison layout).
  - **Kit**: Training Kit + all 20 Women's Finals Kits (`web/arenas/womens-art.js`, including sleeveless, long-sleeve, stand-collar, foil/velvet/mesh + crystals) & Male Singlets (`leotards.js`).
  - **Lighting**: Birmingham Championship Bowl (default), Daylight Training Gym (with direct solar window beam), Studio High-Contrast Raking Light (reveals subtle muscle/wrinkle/skin micro-normal flaws instantly!).
  - **9 Authoritative Poses** (`web/visuals/stills.js`): `Standing`, `Takeoff`, `Straight (180° overhead)`, `Tuck (150° deep grip)`, `Pike (140° deep grip)`, `Straight Twist`, `Seat Drop`, `Front Drop`, `Back Drop`.
  - **Pure Static Equilibrium Rule**: When switching poses, stateful cloth solvers run a fixed deterministic settle (e.g., 120 ticks under 1G gravity) and **freeze** while the user orbits (`0°–359°`, pitch `±58°`, zoom `1×–4.5×`) — zero camera-orbit cloth jitter!
- **7 One-Click Macro Close-Up Camera Bookmarks** (critical for LYR-241 visual proof):
  1. **Faceless Head / Ear / SCM Neck / Hairline** (tests Poreless Head fix, ear backlighting, chin shadow red bleed, SCM cord tension, scalp root feather, Cropped Delta-SSS vs Penner LUT).
  2. **180° Overhead Shoulder / Deltoid / Axilla / Clavicle** (tests scapula/clavicle rhythm, pec/lat stretch, CoR/PSD armpit preservation, singlet/leotard strap tension).
  3. **Deep Tuck Arm / Biceps / Triceps / Elbow Crease** (tests forearm twist shear, Eulerian biceps proximal glide, bony olecranon, Lycra `8–16 mm` inner-elbow micro-buckling).
  4. **Tuck & Pike Hand-on-Shin / Trouser Grip** (tests `grip.js` 5-finger clearance `< 2 mm` / `> -0.6 mm`, trouser compression & radiating palm fan-folds, chalk dust, finger-on-shin shadow bleed).
  5. **Male Trousers Waistband / Pintuck / Ankle Cuff** (tests `slacks.py` de-pleating, elastic gathers, stitched pintuck wrinkle barrier, `46.6 mm` ankle-cuff sock overlap when lifted, satin anisotropy).
  6. **Female Bare Leg / Quad / VMO / Patella / Calf / Achilles** (tests VMO teardrop, trochlear patella glide, bony tibial crest, gastroc diamond + Achilles tendon, Dual-Lobe GGX sheen).
  7. **Female Crystal Leotard / Raglan / Sleeves** (tests `C = FᵀF` taut gloss vs lumbar/elbow compression folds, discrete stone glints tilting with wrinkles, rolled binding edge AO).

#### Workspace 2: Live Dynamic Motion Stress Testbed *(extending `studies/shapes/` & `dynamics-sim-audit` Canonical Takes)*
- **Fixed `200 Hz` Replay Clock** with playback speeds `0.05×`, `0.1×`, `0.25×`, `0.5×`, `1.0×`, single-tick stepping (`±5 ms`), loop region, and **deterministic checkpoint timeline scrubber** (plus a **"Verify Scrub-Order Invariance"** button that jumps forward/backward to the same tick and computes pixel/vertex diff!).
- **6 Mandatory Stress Sequences** (directly wired to Tramped's real physics clips & fixtures):
  1. **`sixMetreLateTuck`** (`high-bounce.test.js`): **`52.68 g` peak normal bed load**, `95 ms ≥ 8 g`, `2.255 s` true `0G` airborne float, `11.17–13.23 m/s` speeds. *(The ultimate cloth inertia, soft-tissue saturation, and swept-CCD stress test!)*
  2. **`strongHeightRun`**: `30.38 g` hard ordinary rebound + layout yaw + `2.24 m/s` discrete launch velocity step. *(Verifies zero double-impulse pop on launch!)*
  3. **`strongTripleTuck` + `takeoff → tuck`**: `12.67 rad/s` flip + **`8,195 rad/s²` fitted knee whip** + rapid deep-tuck hand-on-shin grip entry & release. *(The ultimate finger-grip collision & ankle-cuff whip test!)*
  4. **`fiveTwistWrap` + `pike → tuck`**: **`24.43 rad/s` (`1,400°/s`)** yaw twist + `14.63–16.06 rad/s` pitch + `±2,569 rad/s²` opening/braking. *(Tests exact finite transport $Q = R_1^\top R_0$, centrifugal cloth/tissue flare, and crystal glint temporal anti-strobing!)*
  5. **`dmtQuadAndSpotter`**: `15.48 rad/s` quad + `28.3–43.8 g` spotter impact + Double Mini approach/dismount + wide-to-close zoom transition *(tests Cropped Delta-SSS seamless auto-bypass threshold!)*.
  6. **`seatDrop` + `entry/visible` + `exit/backward`** (`studies/shapes/`): Deep hip fold, bed contact imprint (`seatImprint`), heel-lift toe-point transition, and contact-first thigh/torso compression.
- **Synthetic Torture Toggle**: Optional `22 rad/s` authored pitch + `24.43 rad/s` concurrent orthogonal yaw stress loop for solver stability regression.

### 5.3 Side-by-Side Comparison UX, Live Telemetry & Diagnostic Overlays
- **Layout Modes**:
  - **2-Up Side-by-Side** (e.g., `v1 Baseline` vs `Theory B`, or `Theory A` vs `Theory B`) with synchronized orbit/zoom/playhead.
  - **Split-Screen Wipe Slider** (drag vertical divider across two live rendered theories on identical pixels!).
  - **4-Up Quad Comparison** (`v1 | Theory A | Theory B | Theory C` — or `A | B | C | D-WebGPU` — running synchronized at lowered per-pane resolution or stepped lockstep for visual review).
- **Live Performance & Quality HUD** *(upgrading `web/preview-stats.js`)*:
  - Per-pane readout: `FPS`, `CPU total ms` (breakdown: `rig/muscle | cloth | upload | draw`), `GPU ms` (`EXT_disjoint_timer_query_webgl2` / WebGPU `timestamp-query`, disjoint-filtered), `Physical Buffer W×H + MSAA`, `VRAM est MB`, and a color-coded **120 Hz Budget Bar** (`green ≤ 6.5 ms`, `amber 6.5–8.33 ms`, `red > 8.33 ms`).
  - Live **Physics & Contract Health Badges**: `Max Stretch %` (gate `≤ 10%`), `p99 Penetration mm` (gate `≤ 1.0 mm`), `Grip 5-Pad Clearance` (`< 2.0 mm` & `> -0.6 mm` pass/fail), `NaN/Fallback Count` (must be `0`).
- **7 Toggleable Diagnostic Overlays**:
  1. `λ_min` Principal Strain Compression Heatmap (verifies zero double-folding on simulated cloth)
  2. `e_comp` Wrinkle Orientation Streamlines & Yarn Warp Axis
  3. `kappa_comp` Coarse Curvature & `V_cavity` Occlusion
  4. `d_clear` Cloth-to-Body Clearance & Penetration Highlight (red = any `< 0 mm` poke-through!)
  5. 24-Capsule + 30-Digit Swept Collider Wireframe & `grip.js` Pad Distance Probes
  6. Muscle Activation `a_m` + Bony-Pin Mask + 24-ODE Soft-Tissue Displacement Vectors
  7. Cropped Delta-SSS Scissor Box & Pixel Radius Readout (`auto-bypass` indicator)

### 5.4 Automated Capture & 120 Hz Benchmark Protocol for LYR-241

When Phase 2 is built, run one deterministic Playwright + Node suite (`scripts/realism-v2/eval.mjs`, reusing `scripts/bench-render.mjs` + `offload-tests-and-renders` M2 placement) to produce all decision artifacts for **LYR-241**:

1. **Automated Visual Comparison Plates (PNG, 2048px wide)**:
   - **Plate 1 — Full-Body Turntable Matrix (`v1 | A | B | C | D-preview`)**: Male & Female × Standing, `180°` Overhead Straight, `150°` Tuck, `140°` Pike (`0°`, `45°`, `90°`, `180°` bearings).
   - **Plate 2 — 7 Macro Close-Up Inspection Crops (`v1 | A | B | C`)**: Head/Ear/Neck, Overhead Shoulder/Axilla, Elbow Crease, Hand-on-Shin Grip, Trouser Waist/Cuff, Bare Female Leg/VMO/Patella, Crystal Leotard.
   - **Plate 3 — Optical Parity vs. Hero Optics Diff**: `B (Parity)` vs `C (Parity)` (isolating mechanics/contact!) vs `C (Hero: Delta-SSS + Glints + Aniso IBL)`.
2. **Automated Slow-Motion Video Comparisons (MP4/WebM, `0.25×` & `1.0×` synchronized side-by-side)**:
   - **Clip 1 (`sixMetreLateTuck`)**: 0G float → `52.68 g` bed compression → elastic rebound (shows trouser billowing, ankle-cuff stacking, and activation-stiffened soft-tissue bounce!).
   - **Clip 2 (`strongTripleTuck` + `takeoff → tuck`)**: `8,195 rad/s²` knee whip + deep-tuck hand grip close-up (proves zero finger clipping and crisp radiating grip folds!).
   - **Clip 3 (`fiveTwistWrap`)**: `1,400°/s` multi-twist (proves exact transport stability, centrifugal flare, and zero crystal glint strobing!).
3. **Automated 120 Hz Performance & Invariant Report (JSON + Markdown Table)**:
   - Run `scripts/bench-render.mjs` on M2 across Birmingham Wide/Side, Tokyo DMT Close/Landing, and Turntable Close (`DPR=2` `2.07 MP` cap):
     - `PEAK=1 TIMERS=0 DEADLINES=1` (serial worst-case)
     - `PEAK=1 PIPELINE=1` (2-in-flight realistic completion + confirmed/indeterminate misses)
     - `WINDOWED=1 CADENCE=1` on a physical 120 Hz display (true `Display::FrameDisplayed` distinct Hz & `over12_5ms` gaps)
   - Run automated invariant suite: `driver.test.js` (0.000 mm measuring-rig drift), `grip.test.js` generalized to final cloth triangles (`5 pads < 2.0 mm`, `deepest > -0.6 mm`), and scrub-order invariance diff (`0.0` vertex delta on forward vs backward seek!).

---

## 6. Recommended Phase 2 Build Strategy (Compounding Implementation Plan)

A major architectural advantage of our four-theory design is that **the theories nest cleanly on top of shared foundations** — almost zero throwaway code!

1. **Step 1 — Shared Zero-Touch Foundation (~30% of Phase 2 effort, benefits ALL theories)**:
   - Build the `studies/realism-v2/` harness (Turntable + `200 Hz` Shape/Physics Testbed + 2-Up/Wipe/4-Up + Telemetry HUD).
   - Build the **Shared Tier-1/2 Photoreal Optical Floor** (fix Poreless Head Bug, Penner `256²` + Shadow `128×64` LUTs, Dual-Lobe GGX + Lobe-0 IBL, 24-Capsule Bent-Normal AO + `MultiBounceAO`, 4-Fabric Charlie/Anisotropic GGX, Marschner Hair, de-lit `complexion.mjs --pbr` maps).
   - Build the **93-Bone Procedural Display Skeleton** (twist + scapula/clavicle + patella/olecranon + Hermite spine) + **28-Muscle / 24-ODE Biomechanical Kernel** + **Shared 24-Capsule CPU Collider UBO**.
2. **Step 2 — Instantiate Theory A ("Zero-Sim GPU Anatomy & Strain")**:
   - Add CoR precompute + Sparse Rank-4 RBF-PSD + Path B Screen-Jacobian Cellular Phasor Wrinkles (`~1–2 days` on top of Step 1). Immediately delivers our safest 120 Hz baseline!
3. **Step 3 — Instantiate Theory B ("Split-Shell XPBD + Muscle Hybrid") ⭐**:
   - Add `asset-strategy`'s verified `slacks.py` damped fixed-point inverter + procedural 4-panel `2,048v`/`3,072v` flat-pattern trouser builder + pelvis-local exact-transport XPBD solver (typed-array JS first → freestanding `-msimd128` WASM) + Path A `aStrain` Phasor Wrinkles + Close crystal glint sidecar + 200 Hz modal hair.
4. **Step 4 — Instantiate Theory C ("Continuum + Implicit Contact + Hero Optics")**:
   - Add `skinning-psd`'s 2-pass contact-first implicit projection (thigh-calf / biceps-forearm / torso-thigh) + **Adaptive Cropped Skin-Only Delta-SSS** + Hero 3-tap Anisotropic Probe / LTC + WebGL2 FBO/TF Jacobi cloth comparison (and optional two-layer elastic skin-sliding toggle).
5. **Step 5 — Instantiate Theory D Preview ("Unified WebGPU Compute-Once + Low-Rank Neural/RBF PSD")**:
   - Run a venue-independent Three.js r180 `WebGPURenderer` demo pane executing WGSL Compute-Once Skinning + `4k–6k` WGSL StVK+hinge cloth + once-per-pose `16→24→4` Neural/RBF PSD over the deflated meshes, alongside a written cost/benefit projection for the Phase 3 offline `ATH6` MHR-127 re-pack (and optional D2 rig evolution).
6. **Step 6 — Capture & Present to User in LYR-241**:
   - Run the automated Playwright plates, `0.25×` slow-motion videos, and M2 120 Hz benchmark suite; post the complete visual + telemetry comparison to LYR-241 so the user can pick the winning architecture (or hybrid blend — e.g., **Theory B's 120 Hz WebGL2+WASM cloth + Theory C's Contact-First Tuck Projection + Adaptive Cropped Delta-SSS in Close**, with **Theory D1's offline `ATH6` MHR-127 pack** as an optional Phase 3 polish!).
