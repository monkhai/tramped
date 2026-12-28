# Shape Studio

Run `npm ci` and `npm run shapes` from the repository root, then open [Straight → Pike](http://127.0.0.1:5276/shapes.html#straight-pike/forward). On a narrow screen, tap the transition title to switch pairs. Use [Twist → Tuck](http://127.0.0.1:5276/shapes.html?athlete=female#twist-tuck/backward) to see the other gymnast.

## Try an edit

1. Press **Space** to loop the transition. Change **Duration** to stretch the motion or change the playback speed to inspect it in slow motion. The speed selector only affects the preview.
2. In **Timing**, drag the ends of the Arms bar to delay the reach or finish it sooner. Pick an easing preset or drag the two curve handles. The Twist bar controls when the gymnast rotates. Set the twist angle to 0° to study the arm wrap alone.
3. Press **C** to compare against the starting motion. The shorter clip holds its last pose. **F** adds a half somersault in the selected direction for context. This is a visual preview with a fixed rotation rate.
4. Scrub the filmstrip or step with the arrow keys. In **Pose**, drag a joint on the gymnast or enter an angle. The edit pins just the affected angles. Select a highlighted joint name to release one. **Add key** captures the entire pose. Drag its diamond to retime it. Shift and the arrow keys jump between keys.
5. Copy a pose to another frame or transition with the buttons in **Pose** or Cmd/Ctrl+C and Cmd/Ctrl+V. **R** opens the opposite transition. Each pair and flip direction has independent edits, undo and redo. Reset affects just the current draft and is undoable. Press **?** for shortcuts.

## Share a proposal

Drafts save in local storage as you work. A dot marks a changed transition in the current direction. A private window, a different host or a different port has a separate library. If storage is blocked, export before closing the tab.

**Copy link** includes the editable draft, frame, gymnast, camera, preview speed, flip and comparison settings. The draft lives in the URL fragment. Anyone with the link can read it. Localhost links need a studio running at the same address. To share across machines, use the hosted `/shapes.html` page or **Export** the JSON. Opening a link or importing a file previews it first. **Use draft** replaces just that pair and direction and can be undone.

## Motion and files

The six ordinary paths start from the project's [saved clips](../../transition/saved-clips.mjs) or [authored paths](../../transition/motion.js). The six twist paths use the [game's arm wrap](../../web/flight.js) and leave time to release the wrap before a fold or to open before wrapping. The forward starting draft leads slightly with the upper body and the backward draft with the legs. **Original** is the unedited starting draft for that direction. Timing windows and easing remap the motion before joint keys are applied. The studio never writes to the game or Pose Studio.

Exports contain one editable `draft`, its sampled 60 fps `clips` entry and a `yaw` array in degrees, all including frame zero and the final frame. For a non-twist transition, import the export in `npm run transitions` to review the sampled motion before saving a project override. That editor has one clip per pair, shared between directions. Twist turns and separate direction drafts are specific to Shape Studio.

## Build and check

- `npm run build:shapes` creates the self-contained `dist/shapes.html`. Open it offline or use `npm run build:site` and `npm run preview` for the unlisted [site route](http://127.0.0.1:5280/shapes.html).
- `node --test studies/shapes/*.test.mjs` checks interpolation, endpoints, timing, editing, persistence and interchange.
- For the optional browser check, install Playwright with `npm install --no-save playwright-core` and `npx playwright-core install chromium`. Run `npm run build:shapes` followed by `npm run check:shapes`. Set `SHAPE_SCREENSHOTS` to a directory to save captures. `PLAYWRIGHT_PATH` and `CHROMIUM_PATH` can point to an existing Playwright module and browser executable.

The UI uses local [shadcn/ui components](ui/index.jsx) adapted from the New York registry with Radix primitives, Lucide icons and studio-specific CSS. The separate build keeps those dependencies out of gameplay.
