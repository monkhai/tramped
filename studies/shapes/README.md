# Shape Studio

Run `npm ci` and `npm run shapes` from the repository root, then open [Takeoff → Tuck](http://127.0.0.1:5276/shapes.html#takeoff-tuck/forward). The library has four trampoline takeoffs and twelve midair transitions. On a narrow screen, tap the transition title to switch pairs. Use [Takeoff → Pike](http://127.0.0.1:5276/shapes.html?athlete=female#takeoff-pike/backward) to see the other gymnast.

## From the trampoline

Press **Space** to replay from the bottom of the bounce. During **Push-off**, drag the ends of **Arm lift** and **Knee extension** to decide which moves first. Press **T** or select the green **Liftoff** marker to inspect the last frame of foot contact. **Hold** sets the number of airborne frames spent reaching overhead before the shape change. The airborne timing bars and easing curve cover the rest of the clip. Changing the total duration scales both phases. Editing the push-off or hold length keeps that total fixed.

**Directions** (**D**) synchronizes the two drafts. Forward stays on the left and Backward on the right. Select a direction in the header or above the gymnast to edit it at the current frame. The forward preset lifts the arms and starts the upper body earlier. The backward preset extends the knees and brings the legs through earlier. Press **F** to isolate the shape change without rotation.

## Try an edit

1. Press **Space** to loop the transition. Change **Duration** to stretch the motion or change the playback speed to inspect it in slow motion. The speed selector only affects the preview.
2. In **Timing**, drag the ends of the Arms bar to delay the reach or finish it sooner. Pick an easing preset or drag the two curve handles. The Twist bar controls when the gymnast rotates. Set the twist angle to 0° to study the arm wrap alone.
3. Press **C** to compare against the starting motion for the selected direction. In either comparison, the timeline spans the longer clip. The shorter clip holds its last pose. The shaded end of the strip shows when the selected draft is holding.
4. Scrub the filmstrip or step with the arrow keys. In **Pose**, drag a joint on the gymnast or enter an angle. The edit pins just the affected angles. Select a highlighted joint name to release one. **Add key** captures the entire pose. Drag its diamond to retime it. Shift and the arrow keys jump between keys.
5. Copy a pose to another frame or transition with the buttons in **Pose** or Cmd/Ctrl+C and Cmd/Ctrl+V. **R** swaps the start and end of a midair transition. Takeoff is a starting point only. Each pair and flip direction has independent edits, undo and redo. Reset affects just the current draft and is undoable. Press **?** for shortcuts.

## Share a proposal

Drafts save in local storage as you work. A dot marks a changed transition in the current direction. A private window, a different host or a different port has a separate library. If storage is blocked, export before closing the tab.

**Copy link** includes the editable draft, frame, gymnast, camera, preview speed, flip and comparison settings. In Directions it includes both drafts. The data lives in the URL fragment. Anyone with the link can read it. Localhost links need a studio running at the same address. To share across machines, use the hosted `/shapes.html` page or **Export** the JSON. Opening a link or importing a file previews it first. **Use draft** replaces just the selected pair and direction and can be undone.

## Motion and files

The nine paths without twists start from the project's [saved clips](../../transition/saved-clips.mjs) or [authored paths](../../transition/motion.js). The seven twist paths use the [game's arm wrap](../../web/flight.js). Takeoff starts with the Free Play knee bend and arm rise. The trampoline deforms under the gymnast's feet. The optional half somersault begins at liftoff and speeds up as the rig's moment of inertia drops. Bed travel and rotation are previews for studying timing. The studio never writes to the game or Pose Studio.

Exports contain the selected editable `draft`, a sampled 60 fps `clips` entry and a `yaw` array in degrees. For takeoffs the pre-liftoff poses are in `drive`. The clip and yaw start at liftoff, the game's frame zero, and include the final frame. Import any of the nine non-twist exports into `npm run transitions` to review the airborne motion before saving a project override. That editor shares one airborne clip per pair between directions. Push-off timing, twist turns and separate direction drafts stay in Shape Studio.

## Build and check

- `npm run build:shapes` creates the self-contained `dist/shapes.html`. Open it offline or use `npm run build:site` and `npm run preview` for the unlisted [site route](http://127.0.0.1:5280/shapes.html).
- `node --test studies/shapes/*.test.mjs` checks interpolation, endpoints, timing, editing, persistence and interchange.
- For the optional browser check, install Playwright with `npm install --no-save playwright-core` and `npx playwright-core install chromium`. Run `npm run build:shapes` followed by `npm run check:shapes`. Set `SHAPE_SCREENSHOTS` to a directory to save captures. `PLAYWRIGHT_PATH` and `CHROMIUM_PATH` can point to an existing Playwright module and browser executable.

The UI uses local [shadcn/ui components](ui/index.jsx) adapted from the New York registry with Radix primitives, Lucide icons and studio-specific CSS. The separate build keeps those dependencies out of gameplay.
