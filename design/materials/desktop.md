# Desktop competition rendering

Trampoline and Double Mini share the [lighting setup](../../web/visuals/game-light.js). Open [Birmingham](../../web/index.html?arena=birmingham-2023) or [Tokyo](../../web/dmt/index.html?arena=tokyo-2019&athlete=female&watch) after building. Both games embed their code, artwork and WebAssembly. The gallery of poses keeps its blank study head.

## Reference frames

| Competition footage | What to look for in the game |
| --- | --- |
| [British Gymnastics, Birmingham 2023](https://britishgymnastics.mediaspace.kaltura.com/media/Joseph%20Orford-SILVER-Disability%20C1%20Men-2023%20Trampoline%20British%20Championships/1_4cbb4cuc) | At 0:10, 0:14 and 0:19–0:22, the desk sits high above a draped platform and cables. The spotters and camera crew stay clear of the centre of the bed. |
| [British Gymnastics, Telford 2024 senior finals](https://britishgymnastics.mediaspace.kaltura.com/media/Senior+Finals+-+2024+JustGo+Trampoline%2C+Tumbling+%26+DMT+British+Championships/1_sknazazg) | At 1:12:17–1:12:22 the Double Mini coach holds a blue mat and the lights pick out the ceiling trusses. At 2:37:29 and 2:37:38 the shot follows a trampoline jump past the dark upper bowl. |
| [Birmingham 2023, women's individual final from the stands](https://www.youtube.com/watch?v=hdL0tyjXBiA) | Two beds, spotters at the corners, a low band of event colour, stepped seats and a row of bright lamps above a darker upper bowl. The tall presentation screen faces down the hall so it stays out of the normal flight path. |
| [Birmingham 2023, FIG double mini final](https://www.youtube.com/watch?v=DMmdTZXRMBI) | Overhead light catches curved shoulders and the small reflective elements in the sleeves. Keep the darker material visible between highlights. |
| [Tokyo 2019, FIG double mini qualification](https://www.youtube.com/watch?v=1oNx3RIeov0) | Blue carpet and a light approach strip. A team enclosure, coloured backstop and white chalk bowl give scale at the start of the runway. |

The layouts are interpretations of sampled frames from these videos. Press **C** four times from the starting Trampoline camera for a fixed wide shot with the full bed and apex visible together. The coach holds the mat off the Double Mini throughout play so the player can always see the scoring zones. No footage or athlete likeness from the events is included. The [competition catalogue](../../web/arenas/README.md) records the individual colour and apparatus references.

The nine-place judging platform is 1.2 m high. The front of the desk faces the beds, with its centre 6.38 m from the rear trampoline. See the FIG Code of Points for [Trampoline §18](https://www.gymnastics.sport/publicdir/rules/files/en_1.1%20-%20TRA%20Code%20of%20Points%202025-2028.pdf#page=19) and [Double Mini §17](https://www.gymnastics.sport/publicdir/rules/files/en_1.1%20-%20TRA%20Code%20of%20Points%202025-2028.pdf#page=46). The [broadcast manual, p. 59](https://www.worldgymnastics.sport/publicdir/rules/files/en_Host%20Broadcaster%20Obligations%20Manual%202025-2028.pdf#page=59) informed the subdued upper seating and the broad overhead light.

## Frame budget

1. [Filter the light](../../web/visuals/radiance.js) once. A WebGPU compute pass integrates 4,096 equal-area samples of each room into two specular lobes and one diffuse lobe. The [GGX prefilter](https://cdn2.unrealengine.com/Resources/files/2013SiggraphPresentationsNotes-26915738.pdf#page=6) assumes the view and reflection directions coincide. A one-texel border continues the octahedral projection across its folds. The six tiles share a linear RGBA8 texture. One readback transfers about 396 KiB before releasing the device. A smaller CPU integration handles unavailable adapters.
2. Draw with the existing Three.js WebGL2 renderer. Its custom material hooks still evaluate the moving skin, cloth, hair, contact shadows and webbing. The [highlight curve](https://github.com/KhronosGroup/ToneMapping/blob/main/PBR_Neutral/README.md) compresses bright reflections before display conversion. Light probes stay in world space when the camera turns.
3. [Render the distant hall](../../web/visuals/lens.js) at a lower resolution, reusing the image when the lens, camera, viewport and room are unchanged. The near deck, spotters, athlete, runway, landing marks and controls remain sharp. The two layers rely on the side and elevated game cameras. A free camera behind the judging platform would require a different occlusion strategy.
4. [Fit the face](../../web/visuals/portrait.js) in neck coordinates after the ten baked lighting studies have been registered. The game transfers their colours and occlusion to the [HM08 head and eyes](../../pose/assets/SOURCES.md#head). The measuring rig, input clock, simulation ticks and collision shapes are unchanged. [Tests](../../web/lighting.test.js) check the resulting support and mass properties in every study pose.

The static lighting follows the stadium example in [Precomputed Global Illumination in Frostbite](https://media.contentapi.ea.com/content/dam/eacom/frostbite/files/gdc2018-precomputedgiobalilluminationinfrostbite.pdf#page=4). Here analytical occlusion and colour gradients are baked into the floor textures at construction. The steel uses Three’s [multiple scattering approximation](https://github.com/mrdoob/three.js/blob/r180/src/renderers/shaders/ShaderChunk/lights_physical_pars_fragment.glsl.js#L403-L439). Skin uses [wrap lighting](https://developer.nvidia.com/gpugems/gpugems/part-iii-materials/chapter-16-real-time-approximations-subsurface-scattering) with different widths per channel. These are approximations to the hall, skin and reflections, so an object moving across the court does not appear in the chrome.

## Repeating the checks

Run `npm run web` and `npm run dmt` with the locked dependencies. If the archived OBJ files or face card change, run `node scripts/athlete/portrait.mjs` first to regenerate the head mesh and men's portrait.

The optional [benchmark](../../scripts/bench-render.mjs) uses Playwright Core and a local Chromium installation. Set `CHROMIUM_PATH` to the browser executable and `PLAYWRIGHT_PATH` to the Playwright Core entry module if it is installed outside the project. For a temporary local installation, use `npm install --no-save --package-lock=false playwright-core@1.66.1`.

```sh
node --test web/lighting.test.js web/arenas.test.js web/dmt/apparatus.test.js
node scripts/check-display.mjs
node scripts/bench-render.mjs
PEAK=1 TIMERS=0 DPR=2 node scripts/bench-render.mjs '/?arena=birmingham-2023' '/dmt/?arena=tokyo-2019&athlete=female&watch'
PEAK=1 DEADLINES=1 DPR=2 node scripts/bench-render.mjs '/?arena=birmingham-2023' '/dmt/?arena=tokyo-2019&athlete=female&watch'
PEAK=1 PIPELINE=1 DPR=2 node scripts/bench-render.mjs '/?arena=birmingham-2023' '/dmt/?arena=tokyo-2019&athlete=female&watch'
LANDING=1 PIPELINE=1 DPR=2 node scripts/bench-render.mjs '/dmt/?arena=tokyo-2019&athlete=female&watch'
CADENCE=1 WINDOWED=1 DPR=2 node scripts/bench-render.mjs '/?arena=birmingham-2023' '/dmt/?arena=tokyo-2019&athlete=female&watch'
```

The [display check](../../scripts/check-display.mjs) opens the two standalone games from disk. It changes the monitor density from 1× to 2× and back without resizing the window, forces WebGL context loss, then compares the restored scene with the first frame.

Each benchmark route reports elapsed time from navigation through the first completed draw, then warms up before 600 callbacks at 1/120 s intervals. The script waits for a GPU fence every 12 frames and checks that a draw took place on every callback. Set `BATCH=1` to wait for completion on every frame. GPU durations require a valid, non-disjoint timer query. `TIMERS=0` omits the query overhead. A 120 Hz display has an 8.33 ms frame interval. Completed frames per second in a headless browser measure rendering throughput. Separately check dropped frames on a physical 120 Hz display with the browser's frame trace.

`PEAK=1` measures the later bounces in Trampoline or the approach through the second bed strike in Double Mini. `LANDING=1` moves the Double Mini sample to 5.2–10.2 seconds, including the dismount and landing mat compression.

`DEADLINES=1` schedules 600 frames against a monotonic clock with a deadline every 8.33 ms. It disables GPU timers and fences every frame. `workMs` times the call to draw through observed GPU completion. `completionMs` also includes delays from the scheduler and any backlog. `missed` counts frames completed after the next deadline. This deliberately serial test checks the renderer independently of the display.

`PIPELINE=1` uses the same 120 Hz schedule with at most two frames in flight, allowing preparation of the next pose to overlap the previous GPU submission. Both modes report time to submission (`submitMs`), time to observed completion and counts above one and two intervals. A fence can signal while JavaScript is busy with the next frame, so completion times are upper bounds. Neither mode measures actual presentation.

`CADENCE=1` plays five seconds on the browser's real clock. It reports callback intervals and [Chromium presentation feedback](https://chromium.googlesource.com/chromium/src/+/HEAD/components/viz/service/display/display.cc#1411) separately. `over12_5ms` counts intervals longer than 1.5 refresh periods at 120 Hz. Use `WINDOWED=1` on a visible display to avoid measuring the virtual screen. Chromium's display feedback is an estimate and can be unavailable.

## Artwork

The men's portrait uses the [archived head sheet](../../pose/assets/face-card.png) at 1,344 × 672, with the front, jaw and curls sampled in head space. The women's portrait uses an 800 px crop starting at (230, 244), stored at 384 × 384. The 24 spectators are alpha cutouts. The officials share an 832 × 1,248 atlas, with the square sheet above the wide one. The exterior is sampled through the actual window panes. Only the packed textures ship. The original prompts below used OpenAI image generation.

<details>
<summary>Portrait, audience, officials and exterior prompts</summary>

**Portrait**

> One square, tightly framed, straight-on, orthographic high-resolution 3D scan albedo reference portrait of a fictional adult female competitive gymnast, 26 years old, with warm light-medium tan olive skin, brown eyes, softly defined straight natural brows, chestnut hair tightly pulled back into a bun behind the head, visible ears and forehead, no jewelry. Mouth closed, neutral focused expression, no smile, gazing straight forward. Realistic skin pores, subtle freckles, natural lips, athletic build. The exact frontal face is the subject filling almost all the square image, full hairline, chin, ears, top of neck, a hint of a dark navy competition leotard. Very low contrast even diffuse white photography lighting with no strong shadows or specular highlights suitable for 3D projection, flat mid grey seamless background. Eyes level at exactly the same height. Head vertical, no lens distortion. A photographic real human look, no text or logos.

**Spectators**

> Make an ultra photoreal original transparent sprite atlas of seated adult spectators for a gymnastics sports simulation. Landscape canvas 3:2. Exactly THREE separated horizontal bands of eight people EACH against true transparent alpha. Total 24 fully isolated adult people seated facing directly toward camera at eye level in identical size squarely aligned horizontal rows, white space gaps of transparency between every row. Each is a full figure seated as on an invisible sports arena seat, visible from top of head down to sneakers, no seats, no floor, no shadow, no background. Do not overlap people, fit inside their own cells, no cropping. Mix men and women 20-60 from different backgrounds with natural lifelike detailed faces and casual dark/navy, grey, maroon, tan, olive, cream, blue or muted red shirts, jeans, trousers, and sneakers. Some leaning forwards watching, applauding at chest height, folding their arms or holding their phone, one holding a programme, some hands on laps. Subtle differences in body language, heights, posture. Neutral realistic soft neutral-white arena light from above, soft shadows under chins and folds. Looks like unposed candid photography, people intently watching the competition, mostly faces front. Consistent scene scale. No words, labels, grid, borders or watermarks.

**Officials**

> A professional ultra-realistic game asset sheet of sports officials for a trampoline gymnastics competition. Transparent background alpha, square image. Exactly TWO separate straight horizontal rows, each with six adult humans. Consistent eye-level telephoto camera, arena skylight, soft overhead shadows and lifelike skin, actual live sports photography feel, natural candid expressions. TOP ROW is six different full-length standing spotters monitoring a trampoline athlete, wearing competition sports tracksuits in dark navy, cobalt with white trim, dark green, black, one red and one white jacket and dark long track pants and white or black clean gym shoes. All arms bent slightly by their sides or hands ready in front of their chests, all looking toward the action in front of them slightly above camera, a mix of men and women, different ages and builds, some facing diagonally left, others right, some front on. BOTTOM ROW is six different adult judges sitting up straight as if behind a judging desk, facing camera, wearing elegant navy suit jackets over white shirts, some with ties, some with glasses and credential lanyards. Shown from head to thigh, arms reaching forward as if working on the desk or holding a pen, some glancing down, some watching. Men and women, diverse ethnicities. No desks, no chairs or furniture, no background. Transparent gaps between all people in each direction, no overlap, no clipping. Each individual isolated and entirely visible. No lines, no panels, no text, no logos or watermarks, no shadows on the ground.

**Floor crew**

> Generate a transparent alpha texture sheet of sports crew for an original photorealistic indoor trampoline gymnastics videogame. Wide landscape, ONE horizontal row of exactly THREE separate full length standing adult figures at the same scale. Transparent space between subjects, no shadows or background. Each figure and all its equipment fits entirely within its own third. Their hair and feet fully visible. Ground-level front view, realistic neutral overhead stadium light, natural skin and believable gestures.
> LEFT THIRD: an adult heavyset bearded male gymnastics safety coach in dark slate polo shirt and dark tracksuit trousers, black and white trainers. Facing slightly left, head tilted up following an athlete. Standing firmly, both hands gripping the two rear black webbing handles of a SINGLE thin royal-blue rectangular padded vinyl safety mat. He holds the mat out in front of his hips at waist level, nearly horizontal, one metre deep, 1.3 metres wide and only 10 cm thick. The front seam and top of the mat are visible, as are his feet and legs below. No mat on floor.
> MIDDLE THIRD: adult broadcast camera operator, woman, in black crew polo and trousers, headset, wearing a credential, standing with one hand on the controls of a large, professional black TV sports camera on a fully extended THREE legged tripod. Camera points off to the left, operator is visible just behind the eyepiece to the right, adult at eye level, front left three-quarter view, a tidy black cable.
> RIGHT THIRD: adult woman official wearing a white polo, navy track pants and white sneakers with a credential on a navy lanyard, standing looking towards the right, hands casually holding a small clipboard against her chest. Realistic thin fabric folds and expressive attentive faces. NO team names or logos or signage or text or watermarks. Documentary sports photography, realistic physical proportions, complete objects from head to soles, compact poses, all isolated against genuine transparent alpha.

**Exterior**

> Create a photoreal environment texture, wide 3:2 landscape. A view of the canopy of tall broadleaf trees in early summer, seen through the air from the upper floor of a sports hall. Lower 50 percent leafy deciduous ash and poplar trees at medium distance, dark sage green leaves with some spreading branches and bright dappled sunlit leaves, a few trees stretch to 2/3 of image height. No solid trunks dominating. Behind them a few soft silhouettes of distant tall pale evergreen trees. Upper half bright pale warm blue sky with a little thin haze, a few soft feathery thin white clouds, early afternoon, slightly backlit from upper right. Delicate cool desaturated botanical colours. Background texture specifically for the exterior world outside a gymnasium. No windows, no glass, no nearby objects, no people, no structures, no buildings, no text. Eye level long lens photograph with gentle optical softness and natural tonal variation, full bleed.

</details>
