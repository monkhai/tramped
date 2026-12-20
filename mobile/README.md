# Tramped Metal

This iPhone target runs separately from Tramped Touch. Expo supplies the shell, control layout and Fast Refresh. An Expo native view handles multitouch, haptics and Metal. The original SpringFlight and input clock run inside JavaScriptCore on a serial worker. No WebView is involved.

## Run

From the repository root run `npm ci`, then `cd mobile && npm ci`. Run `npm run ios` with an Xcode signing team and a connected iPhone. The local debug hook includes a fallback JS bundle when Metro is unavailable. For the optimized development configuration, use the TrampedMetal scheme with Debug and Xcode build settings `GCC_OPTIMIZATION_LEVEL=2 SWIFT_OPTIMIZATION_LEVEL=-O`.

Start Metro with `npm start` on the same network as the phone. Layout and label changes in App.js refresh over Metro. Run `node pack.mjs` after changing game logic or the imported 3D scene. Repacking the game restarts its simulation. Swift, C++ and Metal changes need an app rebuild.

## Controls

Use the left thumb for shapes and the right thumb for flips and twists. Hold a direction and release to commit a flip. Slide from the left half of Straight up to Pike or from the right half up to Tuck. Slide down to open. One thumb can change shape independently while the other holds a direction. Each twist press requests a half turn.

## Checks

Run `npm test` inside mobile. The headless test drives the packed input queue. The parity harness feeds the native solver independent snapshots from the reference game and compares all 793 rounded body state components per step. This is a per-step check on the host, not an end-to-end device replay.

The solver uses stack storage and a reusable state buffer. The touch queue holds 128 events and the replay pool holds 32 checkpoints for the 100 ms history window. Native labels, impact feedback, and mesh buffers are reused. Scene setup, JavaScript pose transitions, late-release replay, the OS and Metal can still allocate. Use the launch argument `--verify-game` for periodic Metal completion and HUD diagnostics. Leave it off when measuring allocations.

The phone uses reduced visual tessellation, simplified kit coloring and Metal lighting. Physical sock support uses the full mesh. Recheck parity after changes to spring constants, contact logic, or solver layout.
