# Tramped Metal

The standalone app and Expo development build share the same iOS view, controls, haptics and Metal renderer. SpringFlight and the timestamped input clock run inside JavaScriptCore on a serial worker. Both targets compile the [shared C++ math library](../engine/README.md) directly.

## Run

Run `npm ci` from the repository root, then `cd mobile`. For the smallest offline installation, install XcodeGen and run `npm run ios:release`. Open `release/TrampedMetal.xcodeproj`, select the TrampedMetal scheme and choose a simulator or a signed device. The scheme runs in Release. This target launches directly into the native poster and bundles the game and artwork without Metro, CocoaPods or the React Native runtime. Regenerate the project after changing the game, art or source file list.

For Expo development, run `npm ci` in this folder as well. Configure signing in Xcode, connect the phone and run `npm run ios`. Start Metro with `npm start` for Fast Refresh. Run `node pack.mjs` after changing game logic or the imported scene. Repacking restarts the simulation. Control layout and labels live with the Metal surface in Swift. Changes to Swift or C++ require a native rebuild.

To check the Expo simulator build, run `node pack.mjs` and `npx expo prebuild -p ios` inside `mobile/`, then open `ios/TrampedMetal.xcworkspace` and run the TrampedMetal scheme in Release. Both targets use the same bundle identifier and saved preferences. Use a physical phone for haptics and screen presentation measurements. The simulator omits the device-only Metal presentation callback.

Repack after switching branches. On feature branches, `node pack.mjs` enables a left-side [performance panel](../README.md#preview-performance) in both the standalone and Expo apps. It counts frames submitted to Metal, times the game worker and reads GPU times from completed command buffers. For actual screen presentations on a device, use `--verify-game`. Offline Double Mini uses the browser panel and shows a dash if WebKit lacks GPU timing.

Builds on `main` and production deployments omit the panel. For a clean build on a feature branch use `TRAMPED_PREVIEW=0 npm run ios:release`. Set `TRAMPED_PREVIEW=1` to enable the panel in a detached checkout.

## Graphics

`graphics-source.mjs` reads the production skeleton, core deformers and contact lighting from `94bf3ac`. The wardrobe previews and Metal clothing materials use `51d72d8` so the picker matches the garment in play. Both commits must exist in the local Git object store. The packer reads them without switching branches.

Use the Metal app to measure the iPhone rig and its Metal materials. The browser games use [different athletes](../web/cast/ORIGIN.md) and [competition lighting and equipment](../web/film/competition.md). To measure that artwork on a phone, run the web games in a browser and record the browser, venue, gymnast and canvas size. Keep browser draw rates separate from the Metal presentation rate.

Run `npm test` in `mobile/` to check packaging, controls, simulation and motion. On a Mac with the Metal toolchain installed, this also compiles the packed shader for iOS.

The browser and iOS share [camera and contact logic](../web/play-stage.js). [bake-scene.js](bake-scene.js) assembles the original assets and [play-scene.js](play-scene.js) restores the result on device. Both use the same [pose lighting](../web/visuals/pose-light.js) and [pose fitting](../web/visuals/positions.js). Only the archived sources under `.expo/art-94bf3ac…` need text substitutions in the packer. The packer shares identical streams across the two model tables. Only the equipped mesh is decoded.

The packer evaluates the reference scene on the Mac and writes `game.generated.bin` and its small index, `game.generated.json`. The binary contains the gym, fabric maps, mesh attributes, cloth patterns, calf-grip calibration, catalogue, Metal shader and compressed JavaScriptCore program. Keep both files out of Git. The app maps the archive at launch and prepares pipelines while the poster is visible. Play starts the simulation and decodes the two active texture maps concurrently. The renderer reuses unchanged poses, draws a missed landing through its last moving frame and wakes on restart or a view change.

The build also records the frame, pads, flat bed and woven texture directly from the reference trampoline. The live solver still deforms the bed and stretches the springs on the phone. The same [mesh encoder](../engine/packets.js) supplies the browser and the native bake. The phone reads the resulting arrays in the same order.

The packer shares identical streams by content. [streams.mjs](streams.mjs) chooses raw bytes or standard Brotli for each stream. [GameStreams.cpp](modules/arena/ios/GameStreams.cpp) calls Apple’s Compression framework and verifies the decoded length. The build bakes the court and walls directly from [the web gym](../web/gym.js). The native check compares every decoded stream with its original bytes. Home and Settings use the original JPEG files. The fabric maps are the original PNGs. Asset edits need no changes to the decoder.

The measuring rig uses its original bones and sole coordinates. The male display rig has 133,303 vertices and the female rig has 113,712, including the pointed socks. The Metal renderer adapts the web lighting and materials. It blends only the trampoline weave. The two legs and upper body use disjoint reusable buffers. Each half of the [fitted pelvis](../pose/assets/SOURCES.md#female-pelvis-and-upper-thighs) reads both hip rotations and writes only its own leg buffer. A pose update finishes before the scene is submitted. Whole-body rotation alone reuses the previous deformation.

Metal can keep up to three commands in flight. Only dynamic streams get multiple pages. A mesh keeps its last page until it changes, then rotates to a free one. The CPU copies the model transform into the command. Independent meshes recompute normals in parallel after the game worker finishes reading the JavaScriptCore arrays. The Metal functions specialize by material, keeping the same textures and resolution. The renderer checks the frame, pads, moving bed and spring instances against the bottom of the camera view. When an entire mesh is below the image, it skips the draw and any per-frame uploads for that mesh.

## Controls

Use the left thumb for shapes and the right thumb for flips and twists. Hold a direction and release to start a flip. Slide up from the left half of Straight to Pike or the right half to Tuck. Slide down to open. Each twist press requests a half turn. Taps on the bed queue turns for takeoff. Close taps draw the arms in. Faster flips leave less time to twist. After a miss, tap Restart.

## Leaderboard

Tap the trophy on Home to open the iOS standings. A ranked Trampoline routine starts in the gym and requires ten consecutive skills. The server checks the live inputs and calculates the result. Choose a public nickname on your first post. Later scorecards offer **Post as** with that name. Leaving the card ends the chance to post it.

App Attest silently checks the installation for ranked play. Browsing requires no device check or account. Web and iOS have separate rankings and share one pool of nicknames. Each name stays with the installation or browser that claimed it for 12 months after the last ranked start or post. Reinstalling the app loses access to the old name.

The [service guide](../server/README.md) covers the visibility flag, board switch and signed-device checks. When the leaderboard is visible, simulators and devices with posting paused can run a ten-skill practice routine locally. Practice scores have no run ID and cannot be published. For the local leaderboard UI tests, run the site preview on port 5292 and set `TRAMPED_LOCAL_BOARD=1` for both the server and the test runner. The simulator build recognizes the `--local-leaderboard` launch argument. It still requires App Attest for posting.

## Championship arenas

Open **Settings → Gymnast** to choose **Male** or **Female**. Both posters and the venue previews follow the choice saved on this iPhone. You can return home during a run, change the gymnast and tap **Play Trampoline** to resume in the same arena.

Open **Settings → Choose arena** on the split poster, or tap the arena name above the court to pause play. Swipe or use the arrows to cycle through the training gym and 20 World and European Championship venues dating back to 2011. Switch between **Trampoline** and **Double Mini** to preview each apparatus. Tap **Use** to save the arena for play or go back to keep the current one. The selected court appears on the Settings poster.

Open **Choose leotard** to browse the men's individual trampoline champions' designs. Tap **Use** to save one independently of the arena. **Tramped** restores each gymnast’s own kit. You can also change the leotard while play is paused in the arena picker.

Double Mini is available for previews and stays locked on the home screen. The next powered bounce after a shape, flip or twist input earns the venue’s badge. Tramped saves your arena and badges on the device.

The picker shares WebP room backgrounds and transparent gymnast images with the web poster. With Playwright and Chromium available, run `node arena-preview.mjs` in `mobile/` after changing venue or leotard art, or `node poster.mjs` after changing the Home or Settings illustrations. Add `--female` to either command to update only the female gymnast’s images. Use `node poster.mjs --male` for just the male Home and Settings posters. Refresh the pods when adding or removing files and rebuild the app. The home buttons and arena controls are native.

The packer renders the shared web venue art at build time and compresses repeated geometry and texture data once. Metal uploads the selected room when you switch venues and keeps the live apparatus and athlete buffers. Changing the leotard replaces one print texture. The fitted suit shares it across the torso and both hips. See [size and memory measurements](../web/arenas/size.md).

## Checks

To run the native picker checks, install the Release app on an iPhone simulator first. From `mobile/arena-tests`, run `xcodegen generate` and open `ArenaChecks.xcodeproj`. Select the same simulator and run ⌘U. The tests switch gymnasts, relaunch the app and resume a run. They also compare the court before and after a pause, switch apparatus, wrap across the last venue, rotate the phone, cancel a selection and equip independent venues and leotards for play. They change the simulator’s saved venue and leotard.

Run `npm test` in this folder. The input tests cover shape changes, twists, zoom and recovery. The packer check compares both gymnasts’ skin, torso, leg and foot inputs with the web renderer byte for byte. The solver comparison checks 793 rounded state values for each of 1,549 independent spring steps. On macOS a JavaScriptCore replay drives both gymnasts through the same 342 ticks in the reference and release programs. It compares every HUD result and samples 58 frames for mesh placement, vertex positions, spring matrices, UVs, lighting and camera parity. The test also changes zoom and redraws on the same physics step.

The landing test reads the actual Metal input buffers 45 times across the sixth landing. It checks the centre bed vertex, torso transform and movement between adjacent 5 ms simulation steps. On jump seven it projects the torso into portrait and landscape at 40 instants and checks that the screen motion follows the physical rise and fall. Three additional replays release pike before or at the third contact. They check the feet and seat outcomes and sample the following return to feet at 0.5 ms intervals.

The Metal view requests 120 fps during play on displays that support it. It uses 60 fps on standard displays, in Low Power Mode and at serious or critical thermal states. The app rechecks when the display, power or thermal state changes and on return to the foreground. iOS may choose a lower rate. The separate [Double Mini review app](dmt/README.md) enables the same iPhone opt-in. WebKit schedules its animation callbacks independently.

Launch with `--verify-game` to print startup, CPU, GPU and screen presentation measurements. The screen metric counts actual drawable presentations in groups of 300. A gap longer than one and a half refresh intervals counts as late (12.5 ms at 120 fps, 25 ms at 60 fps). The counters start fresh when the requested rate changes. A drawable reported with no presentation timestamp counts separately as dropped. Simulator reports submission times only.

Adding `--profile-motion` runs a repeatable exercise of direction holds, shape changes, twists and restarts for up to 90 seconds. A touch on a game control cancels the exercise. Relaunch without arguments for normal play. Add `--trace-frames` with `--verify-game` to log CPU frames over 10 ms with input, simulation, mesh and encoding times. The phase value is −1 for a miss, 0 for flight and 1 for bed contact. Leave diagnostics off when measuring allocations.

## Measuring throughput

Launch a signed Release build with `--verify-game --bench-render`. This test runs without a display link at 1170 × 1860 and 1.2× zoom, with the game's depth buffer, materials and final color store. It warms up for 360 frames, then times four blocks of 480 complete frames. Each block includes the final GPU wait. Sum the elapsed times and divide the frame count by that sum for aggregate fps.

- By default the replay clock advances by 1/240 second per frame. Every frame processes input and submits the scene to Metal. Reusing the pose requires the same tick, fractional time, input state and camera.
- Add `--bench-120` or `--bench-60` to replay the same motion at 1/120 or 1/60 second per frame. The renderer still runs uncapped, even on a 60 Hz phone.
- Add `--bench-long` for 20 blocks at 120 or 240 Hz, or 10 blocks at 60 Hz. Compare thermal states and the same replay cadence before drawing conclusions.
- The final `GPU group full` repeats one fully shaded pose without any game or mesh updates. Add `--bench-groups` to measure individual geometry groups. Each includes its own render pass and color store.

The GPU duration in the live log is command latency. Commands can overlap. Use the measured wall-clock fps for uncapped throughput and the separate `Screen` readings for visible frames. After the benchmark the app reloads normal gameplay. Relaunch without arguments to turn off logging.

The touch queue holds 128 events. The solver reserves 32 checkpoints for delayed releases. The clock keeps every frame in its 100 ms replay window, allocating more storage if needed. Only expired frames can be reused. Restart restores the original dynamic values. Pose transitions, late input replay, the OS and Metal may still allocate.
