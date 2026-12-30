# Desktop competition rendering

Trampoline and Double Mini share the [lighting setup](../../web/visuals/game-light.js). Open [Birmingham](../../web/index.html?arena=birmingham-2023) or [Tokyo](../../web/dmt/index.html?arena=tokyo-2019&athlete=female&watch) after building. Both games embed their code, artwork and WebAssembly. Both athletes use the same blank heads as the pose studies.

## Reference frames

| Competition footage | What to look for in the game |
| --- | --- |
| [British Gymnastics, Birmingham 2023](https://britishgymnastics.mediaspace.kaltura.com/media/Joseph%20Orford-SILVER-Disability%20C1%20Men-2023%20Trampoline%20British%20Championships/1_4cbb4cuc) | At 0:19–0:22, compare how the arms lead the drop, the trouser fabric bunches at the hips and the white bed falls below the pad lip. |
| [British Gymnastics, Telford 2024 senior finals](https://britishgymnastics.mediaspace.kaltura.com/media/Senior+Finals+-+2024+JustGo+Trampoline%2C+Tumbling+%26+DMT+British+Championships/1_sknazazg) | At 1:12:17–1:12:22 the Double Mini landing cover catches narrow highlights around its seams. At 2:37:29 and 2:37:38 the shot follows a trampoline jump past the dark upper bowl. |
| [Birmingham 2023, women's individual final from the stands](https://www.youtube.com/watch?v=hdL0tyjXBiA) | A low band of event colour, stepped seats and a row of bright lamps above a darker upper bowl. The tall presentation screen faces down the hall so it stays out of the normal flight path. |
| [Birmingham 2023, FIG double mini final](https://www.youtube.com/watch?v=DMmdTZXRMBI) | Overhead light catches curved shoulders and the small reflective elements in the sleeves. Keep the darker material visible between highlights. |
| [Tokyo 2019, FIG double mini qualification](https://www.youtube.com/watch?v=1oNx3RIeov0) | Blue carpet and a light approach strip. A team enclosure, coloured backstop and white chalk bowl give scale at the start of the runway. |

The [floor references](../../web/film/competition.md) match each edition with a plan, photograph or video frame. The active bed and runway keep their playing coordinates. The neighbouring beds, lanes, seated judges and arena structure are fixed scenery. The arena overview frames both pairs of trampolines and clears any lanes in front. Both playable Trampoline views stay square to the live bed. The [broadcaster’s manual, p. 59](https://www.worldgymnastics.sport/publicdir/rules/files/en_Host%20Broadcaster%20Obligations%20Manual%202025-2028.pdf#page=59) informed the subdued upper seating and broad overhead lighting.

Upper balconies, lit suites and high spectators come from three baked interiors. The lower [spectators](../../web/film/audience.js) replace folded chairs in the seat meshes. Each meet chooses portraits from a shared sheet. A separate sheet of original staff cutouts shares the existing event signs texture at runtime. The hosted training gym requests neither sheet. No competition footage is shipped in the game.

## From the hall to a moving picture

1. [Bake the room](../../scripts/venue/README.md) in Cycles. The daylight hall has timber columns and high windows. The competition rooms have a tiered bowl, curtains or a timber roof. Project the baked surfaces onto the room in metres. Keep projecting equipment, foreground seats and railings as meshes with their own lighting so the Double Mini approach passes them at the right speed. Derive shadows from a second render with the actual frame and safety platforms blocking the light.
2. [Filter the incident light](../../web/visuals/radiance.js) at startup. WebGPU integrates each 128 × 64 linear panorama with latitude weights. For each of the four rooms, two [specular lobes](https://cdn2.unrealengine.com/Resources/files/2013SiggraphPresentationsNotes-26915738.pdf#page=6) and a diffuse lobe share an octahedral RGBA16F atlas with reflected borders. The CPU fallback computes the same integrals at half the output resolution. A [second set of measurements](../../scripts/venue/irradiance.py) captures light at 55 points in each hall. Nine RGB coefficients per point describe how diffuse light varies with surface direction along the runway and from the floor through the jump.
3. [Fit each athlete](../../scripts/athlete/cast/retarget.py) in metres onto the original joint locations. Transfer the wrist and finger weights, replace the face with a [smooth welded patch](../../scripts/athlete/cast/blank.py), and cut the garments on that surface. During play, the [GPU](../../web/cast/palette.js) applies four weighted dual quaternions per vertex. The skin and clothing use [distinct lighting responses](../../web/film/skin-light.js) with [diffuse wrap](https://developer.nvidia.com/gpugems/gpugems/part-iii-materials/chapter-16-real-time-approximations-subsurface-scattering) and directional reflections. The measuring rig, scoring poses and collision shapes stay the same.
4. Draw the [tapes](../../web/film/webbing.js), suspension, pads and supports around the live bed. Filter the weave with screen derivatives. The hooks and cloth pull inward together as the bed sinks. The [display copy](../../web/film/tension.js) leaves the original contact patch in place. Project the athlete’s shadow onto the moving surface, then cast both the web and the athlete onto the floor. Reflect a simplified version of the apparatus, the athlete and the stored equipment in the polished court. Metal uses [multiple scattering](https://github.com/mrdoob/three.js/blob/r180/src/renderers/shaders/ShaderChunk/lights_physical_pars_fragment.glsl.js#L403-L439) and the filtered room. A moving object does not appear in chrome.
5. Both games start square to the long side of the apparatus. The [Trampoline camera](../../web/film/practice-camera.js) starts in Wide. Press **C** to switch to Close. Both distances start with a level lens and track the center of mass at the frame edges. In the camera panel, tune the framing and margins, choose continuous tracking, or mix vertical movement with tilt using **Height follow** and **Tilt follow**. The [Double Mini camera](../../web/dmt/camera.js) tracks alongside the runway. Press **C** there to cycle through the four angles. The zoom buttons, **−** and **+** keys and scroll wheel adjust magnification from 0.7× to 2×. Click the value to restore 1×. When local storage is available, Wide, Close and Double Mini each remember their zoom. The [sensor](../../web/film/sensor.js) softens very fine detail, integrates short exposures using [projected motion](../../web/film/shutter.js) and rolls off bright highlights before display conversion. Double-click the canvas or press the backtick key to hide the controls during play. Escape brings them back. Three.js draws the live scene with WebGL2 and custom materials. The WebGPU device can be released as soon as filtering finishes.

## Checking the body

The [pointed sock fit](../../web/cast/instep.js) rounds the heel and tapers the outer toes on the visible mesh. The shoulder texture has two spare texels per row for these position and normal corrections. The fit fades out before contact. Neither the measuring rig nor the solver uses it.

**Reduce GPU use** in either pause menu caps the drawing buffer at 921,600 pixels and schedules up to 60 animation draws per second. The default uses up to 2,073,600 pixels at the browser’s refresh rate. Both settings advance the simulation and process input on the same clock.

The [athlete study](../../web/turntable.html) and both games use the same [surface and lighting setup](../../web/visuals/appearance.js). In the study, switch gymnasts and kits without changing the camera. Use standing to check the fit of the armholes, natural waist and cuffs. Use straight to inspect the shoulder and ribs with the arms overhead. Tuck and pike expose the contact between hands and shins. The study keeps the Birmingham light fixed so a change of kit only changes the material.

The [body shadow pass](../../web/film/body-depth.js) projects the final hand, leg and sock contours with the same vertex shader and pose uniforms as the colour pass. The [window light](../../web/film/sunlight.js) uses the same surfaces, including the opaque hair, when a gymnast crosses the direct beam. Both passes leave joint positions and collision surfaces alone.

[Cycles](../../scripts/athlete/cycles/README.md) evaluates visibility on the dressed surface in all nine study poses. Additional samples isolate the light blocked by the hands. The [grip tests](../../web/cast/grip.test.js) check all five fingertips on both sides against the actual shin triangles. The [driver tests](../../web/cast/driver.test.js) compare the joints, physical measurements and hidden sock patches against the original rig. Held views and posters [measure the visible mesh](../../web/cast/framing.js) with the same pose palette used to draw it.

## Repeating the checks

Run `npm run web` and `npm run dmt` with the locked dependencies. The game loads the checked-in meshes, materials and light fields. Changes to the original artwork or anatomy require the [asset steps below](#artwork).

The optional [benchmark](../../scripts/bench-render.mjs) uses Playwright Core and a local Chromium installation. Set `CHROMIUM_PATH` to the browser executable and `PLAYWRIGHT_PATH` to the Playwright Core entry module if it is installed outside the project. For a temporary local installation, use `npm install --no-save --package-lock=false playwright-core@1.66.1`.

```sh
node --test web/lighting.test.js web/film/*.test.js web/cast/*.test.js web/arenas.test.js web/dmt/apparatus.test.js
node scripts/venue/check-light.mjs
node scripts/venue/check-model.mjs
npm run offline
node scripts/venue/check-offline.mjs
node scripts/check-display.mjs
node scripts/bench-render.mjs
PEAK=1 TIMERS=0 DPR=2 node scripts/bench-render.mjs '/?arena=birmingham-2023' '/dmt/?arena=tokyo-2019&athlete=female&watch'
PEAK=1 DEADLINES=1 DPR=2 node scripts/bench-render.mjs '/?arena=birmingham-2023' '/dmt/?arena=tokyo-2019&athlete=female&watch'
PEAK=1 PIPELINE=1 DPR=2 node scripts/bench-render.mjs '/?arena=birmingham-2023' '/dmt/?arena=tokyo-2019&athlete=female&watch'
LANDING=1 PIPELINE=1 DPR=2 node scripts/bench-render.mjs '/dmt/?arena=tokyo-2019&athlete=female&watch'
CADENCE=1 WINDOWED=1 DPR=2 node scripts/bench-render.mjs '/?arena=birmingham-2023' '/dmt/?arena=tokyo-2019&athlete=female&watch'
```

Double Mini prepares the example once at startup. Samples from the [first contact, foot release, flat bed and landing](../../web/film/course-start.js) exercise the drawing buffers before the first live pass. Opening a replay from zero holds its first picture for four display callbacks, including the first draw. This keeps initial shader compilation and layout time out of the stride. The clock for live controls is independent. The benchmark records the first draw before the hold ends and times the requested passage from the start of playback.

The [portable build check](../../scripts/venue/check-offline.mjs) disables the browser network, rotates the 3D preview, checks every outfit on both gymnasts and opens both games. It also checks the in-game credit, browser Back and the Tramped logo. Pass the path to an extracted `Tramped` folder to verify a specific archive.

The [display check](../../scripts/check-display.mjs) opens the two standalone games from disk. It changes the monitor density from 1× to 2× and back without resizing the window, forces WebGL context loss, then compares the restored scene with the first frame. It also inserts a 500 ms interval into replay startup and checks the next tick, stepping, seeking and exiting during the hold.

Each benchmark route reports elapsed time from navigation through the first completed draw, then warms up before 600 callbacks at 1/120 s intervals. The script waits for a GPU fence every 12 frames and checks that a draw took place on every callback. Set `BATCH=1` to wait for completion on every frame. GPU durations require a valid, non-disjoint timer query. `TIMERS=0` omits the query overhead. A 120 Hz display has an 8.33 ms frame interval. Completed frames per second in a headless browser measure rendering throughput. Separately check dropped frames on a physical 120 Hz display with the browser's frame trace.

`PEAK=1` measures the later bounces in Trampoline or the approach through the second bed strike in Double Mini. `LANDING=1` includes the dismount and landing mat compression. The 0.85× Double Mini example uses 1.5–6.5 seconds for the approach and 3.8–8.8 seconds for landing.

`DEADLINES=1` schedules 600 frames against a monotonic clock with a deadline every 8.33 ms. It disables GPU timers and fences every frame. `workMs` times the call to draw through observed GPU completion. `completionMs` also includes delays from the scheduler and any backlog. `missed` counts frames completed after the next deadline. This deliberately serial test checks the renderer independently of the display.

`PIPELINE=1` uses the same 120 Hz schedule with at most two frames in flight, allowing preparation of the next pose to overlap the previous GPU submission. Both modes report time to submission (`submitMs`), time to observed completion and counts above one and two intervals. A fence can signal while JavaScript is busy with the next frame, so completion times are upper bounds. `confirmedMissed` counts fences observed unsignalled after the deadline. `indeterminateMissed` counts those whose polling interval straddles it. The two counts add up to `missed`. Neither mode measures actual presentation.

`CADENCE=1` plays five seconds on the browser's real clock. It reports callback intervals and [Chromium presentation feedback](https://chromium.googlesource.com/chromium/src/+/HEAD/components/viz/service/display/display.cc#1411) separately. `over12_5ms` counts intervals longer than 1.5 refresh periods at 120 Hz. Use `WINDOWED=1` on a visible display to avoid measuring the virtual screen. On macOS the [layer coordinator](https://chromium.googlesource.com/chromium/src/+/HEAD/ui/accelerated_widget_mac/ca_layer_tree_coordinator.mm) can give consecutive frames the same presentation time. `hz` counts all events. `coincident` counts gaps shorter than two microseconds and `distinctHz` excludes those duplicates. A 120 Hz callback rate can hide a stream of paired frames followed by 16.67 ms gaps. These values are browser estimates. A missing display trace leaves `displayMs` empty.

## Artwork

The athletes are fictional adults, based on [Momentum Human Rig v1.2.2](../../web/cast/ORIGIN.md). The [Apache license](../../web/cast/LICENSE.txt) and attribution are included in the pages that use the models. The studio references below were created with OpenAI image generation. The source sheets stay outside the game. The player sees the articulated mesh under the hall lights at every angle.

| Reference | Use |
| --- | --- |
| Body proportions from three views | [Two fitted identities](../../scripts/athlete/cast/identity.py) use the body shape components of the LOD0 model. [Local refinement](../../scripts/athlete/cast/tailoring.py) adds vertices where folded cloth needs them. |
| [Women’s arms](womens-arm.png), [women’s legs](knee.png) and [men’s arms](elbow.png) | A full turn in four views. Each joint registers to the same row in all four images. Skin pigment, surface relief and roughness follow the original pose coordinates as the limb bends. |
| Two garment studies | The [panels](../../scripts/athlete/cast/panels.py), [trousers](../../scripts/athlete/cast/slacks.py) and [socks](../../scripts/athlete/cast/stockings.py) have shaped seams and edges. A [filtered atlas](../../scripts/athlete/cast/textile.mjs) supplies smaller variations in colour, roughness and relief. |

The [women’s event table](../../web/arenas/README.md#womens-competition-leotards) links each outfit to a senior women’s individual final or its medal photograph. The clothing cut and artwork change together. In a sleeveless cut the exposed upper arm and forearm use the women’s arm chart, with a separate crop carried across the wrist. The women’s leg chart stays registered to the knee. The men’s arm chart is loaded only for the men’s model.

Regenerate the limb charts from the repository root with the locked Node dependencies and the WebP command-line encoder `cwebp` on your path.

```sh
node scripts/athlete/complexion.mjs
```

The [baker](../../scripts/athlete/complexion.mjs) removes the broad studio light gradient, aligns four views around each joint and packs two independently filtered fields in each texture. Skin pigment occupies the upper half. The lower half carries estimates of surface height and roughness from each diffuse image. Four views of the same joint have a repeating falloff around the arm or leg. The baker suppresses the first four angular harmonics of that falloff over a wide vertical band, preserving small variations in the skin. This lets the real light direction control which side looks bright.

The [venue bake instructions](../../scripts/venue/README.md) record the separate sources for daylight and wood grain.
