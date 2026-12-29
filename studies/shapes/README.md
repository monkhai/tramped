# Shape Studio

Run `npm ci` and `npm run shapes` from the repository root. Open Takeoff → Tuck in [Forward](http://127.0.0.1:5276/shapes.html#takeoff-tuck/forward) or [Backward](http://127.0.0.1:5276/shapes.html#takeoff-tuck/backward).

## Review a position

Choose a direction and a transition on the left. On a phone, choose the direction above the scene and tap the title to change transitions. Drag the gymnast to orbit the camera. Pinch or scroll to zoom. Double-click the scene to reset the view.

**Forward** and **Backward** each have 16 takes. Switching pauses playback and brings back the last transition you viewed in that direction. Each take keeps its own frame, speed, loop setting and camera until the page reloads. For example, leave Forward on Takeoff → Tuck at liftoff, then watch Backward on Twist → Pike. Press **D** to return to liftoff. A shared link opens the specified position directly. Old comparison links open their Forward frame.

- **Space** plays or pauses. The initial view is paused during the transition. First play runs from the beginning. Playback defaults to Free Play speed. Slower playback shows the same recorded frames.
- **← / →** step one game tick (5 ms of simulated time). Drag anywhere on the filmstrip to scrub. **Home / End** select the first or last frame. **T** jumps to the game's liftoff tick.
- **D** switches directions. **L** toggles looping. The bracket keys change transitions within the current direction. **C** cycles the camera. **H** hides or restores the controls. On a phone, tap the scene to play or pause while the controls are hidden. **?** lists shortcuts.
- **Copy frame link** identifies the transition, direction, frame, gymnast, speed and camera. A short address such as `#pike-tuck/backward/12` works too. When discussing a change, the transition name, direction and frame number are enough. Local links need the same server. A link points to the motion in the build that opens it.

## How Free Play supplies the frames

[The recorder](motion.js) starts a fresh [Free Play controller](../../web/practice-mode.js) with the same measuring rig, saved clips, physics and display path as [the web game](../../web/practice.js). A take is one repeatable set of player inputs. Different charges, input times or entry bounces in the game can produce other motions.

1. Hold Space and the flip arrow from the initial drop. Release the arrow at the first confirmed rebound. Right starts a forward flip and Left a backward flip.
2. For Straight, Pike or Tuck, hold the corresponding layout or shape key before liftoff. For a midair change, switch keys once the first position is on screen.
3. Twist uses two airborne half-turn taps 75 ms apart on the simulation clock. The midpoint of the actual full twist is the shared wrapped position. On exit, Free Play decides when the next shape can begin.

A takeoff starts at the lowest recorded body position on the bed. A midair clip starts in the requested source shape. Every filmstrip and playback sample comes from a [display tick](../../web/visuals/spring-frame.js). The viewer follows the athlete with a separate camera and a dark backdrop. Timing, body angles, twist, rotation and bed travel come from the game. Existing browser drafts and old editor links cannot override them.

The viewer is read-only. The address `recordings(saved)(id, direction).frames[index]` identifies the exact sample in code. The source poses live in [design/poses](../../design/poses), authored paths in [transition](../../transition), and contact and twist presentation in [web/visuals](../../web/visuals). A change to a shared source may affect several paths. Check the neighboring takes as well as the requested frame when refining one.

## Build and check

- `npm run build:shapes` creates the self-contained `dist/shapes.html`. Open it offline or use `npm run build:site` and `npm run preview` for the unlisted [site route](http://127.0.0.1:5280/shapes.html).
- `node --test studies/shapes/*.test.mjs` compares all 32 recordings with independent keyboard replays. Add `--import ./engine/enable.mjs` before `--test` to use the browser's WebAssembly backend.
- For browser checks, install Playwright with `npm install --no-save playwright-core` and `npx playwright-core install chromium`. Run `npm run build:shapes` followed by `npm run check:shapes`. This also draws the live game and compares 17 joint transforms and bed depth with the studio for both gymnasts. `PLAYWRIGHT_PATH` and `CHROMIUM_PATH` can point to an existing module and browser. Set `SHAPE_SCREENSHOTS` to a directory for screenshots.

The UI uses local [shadcn/ui components](ui/index.jsx) adapted from the New York registry with Radix primitives and Lucide icons. The separate build keeps those dependencies out of gameplay.
