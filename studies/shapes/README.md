# Shape Studio

Run `npm ci` and `npm run shapes` from the repository root. Open Takeoff → Tuck in [Forward](http://127.0.0.1:5276/shapes.html#takeoff-tuck/forward) or [Backward](http://127.0.0.1:5276/shapes.html#takeoff-tuck/backward).

## Review bed contact

Pick a study above the transition list. On a phone, tap the title. Press **D** to swap entries or exits. Each study keeps its own position and opens at **0.1×**. Select a label above the filmstrip to jump to that frame. The clock reads **0 ms** at full compression.

| Study | First frame | First contact | Last frame |
| --- | --- | --- | --- |
| [Blind entry](http://127.0.0.1:5276/shapes.html#entry/blind) | Prep start | 43 | 76 · Full compression |
| [Visible entry](http://127.0.0.1:5276/shapes.html#entry/visible) | Prep start | 43 | 78 · Full compression |
| [Forward exit](http://127.0.0.1:5276/shapes.html#exit/forward) | Full compression | — | 38 · Liftoff |
| [Backward exit](http://127.0.0.1:5276/shapes.html#exit/backward) | Full compression | — | 42 · Liftoff |

Entries open at first contact. First play starts 215 ms earlier, using the Double Mini open approach window to choose the cut. Free Play has no separate prep event. Select **Free Play** to see the recorded descent and compression.

### Blind entry drafts

Open [Draft 3 from the start](http://127.0.0.1:5276/shapes.html#entry/blind/v3/0/0.1) and press **Space**. Use **T** for [first contact](http://127.0.0.1:5276/shapes.html#entry/blind/v3/43) and **End** for [maximum compression](http://127.0.0.1:5276/shapes.html#entry/blind/v3/76). Press **P** to compare Draft 2 at the same frame. The side view cuts away the near rail to show both feet. Zoom in to follow the body. **Copy frame link** includes the selected draft.

[The studio drafts](contact-pose.js) keep the recorded turn, webbing and clock. Draft 3 also supplies the reference poses for the contact preview. In Draft 3 the arms start rising first. The upper back begins to extend on frame 21, 110 ms before contact. The upper arms are 18° forward of vertical at contact. Over the next 165 ms the shoulders come over the hips and the arms finish reaching overhead.

The timing and angles are provisional. The approach adjusts the initial vertical speed to meet the bed with both soles flat. From contact onward, bed displacement drives the pose around the planted ankles. The recording and the game are unchanged.

### Visible entry draft

Open [Draft 1](http://127.0.0.1:5276/shapes.html#entry/visible/v1) to pause at first contact. Press **Space** to play the approach through compression. **P** switches between the draft and Free Play at the same frame. The blind and visible studies remember their own selections.

The gymnast folds to 49° at the hips on [frame 35](http://127.0.0.1:5276/shapes.html#entry/visible/v1/35), 40 ms before contact. The hips start opening as the backward somersault continues. At [frame 43](http://127.0.0.1:5276/shapes.html#entry/visible/v1/43) the feet land flat, the torso leans about 40° forward, knee flexion peaks at 22° and the arms reach 26° below horizontal.

Rotation continues around the planted ankles as the bed sinks. The hips travel about 3 cm behind midfoot before settling back over the center of the feet. The knees straighten continuously. The next takeoff direction has no effect on this entry.

The arms build speed through early compression and ease into line with the torso. At [frame 65](http://127.0.0.1:5276/shapes.html#entry/visible/v1/65), 110 ms after contact, the shoulders reach 180° with straight elbows and about 8° of hip flexion left. The arms stay open for the remaining 65 ms to [maximum compression](http://127.0.0.1:5276/shapes.html#entry/visible/v1/78).

These are animation targets for an open single. For the timing, compare the linked landings of [Ivan Litvinovich](https://www.youtube.com/watch?v=MqtDLsPz0FI&t=27s), [Wang Zisai](https://www.youtube.com/watch?v=FuXheyUl8-k&t=34s) and [Yan Langyu](https://www.youtube.com/watch?v=dyvhCZYW1JY&t=51s) in the Paris final. The different camera angles and the trampoline surround limit precise measurements. Jack Kelly describes [the rise of the trunk and arms during compression](https://brentwood-trampoline.org/about-trampolining/jack-kellys-back-to-basics-articles/jack-kelly-on-landing-1/) and [where the next takeoff begins](https://brentwood-trampoline.org/about-trampolining/jack-kellys-back-to-basics-articles/jack-kelly-on-landing-2/).

### Exit drafts

Open [Backward exit](http://127.0.0.1:5276/shapes.html#exit/backward/v1/0/0.1) and press **Space**. The first frame is the end of the visible entry. The heels lift as the bed rises. The feet roll onto the toes and finish pointing at [liftoff](http://127.0.0.1:5276/shapes.html#exit/backward/v1/42/0.1). The arms stay by the ears. The set has 2.5° of extension in the upper back and none in the lumbar joints. Most of the backward movement comes from turning the whole body over the feet.

Use **D** to compare the [forward exit](http://127.0.0.1:5276/shapes.html#exit/forward/v1/0/0.1) from the bottom of the blind entry. The arms sweep forward and down through [frame 38](http://127.0.0.1:5276/shapes.html#exit/forward/v1/38/0.1). Use **P** for the original motion at the same frame and **T** for liftoff.

The angles are animation choices. The reference cues come from [Cathy Page on keeping the set balanced over the feet](https://brentwood-trampoline.org/about-trampolining/trampoline-back-somersaults/) and [Jack Kelly on arm timing and travel](https://brentwood-trampoline.org/about-trampolining/jack-kellys-back-to-basics-articles/jack-kelly-on-arm-setting-2/).

### Free Play inputs

Each example connects two jumps. Hold Space, press the flip arrow at 155 ms and release it at 565 ms. Leave shape and twist keys up. Charge the same arrow on the first descent and release it on rebound. The front single gives a blind entry and the back single a visible entry. An odd number of half twists would swap those classifications. The next flip direction is independent of the entry.

Each exit starts on the lowest frame of its matching recording. The two recordings keep their own incoming angle and bed travel. Free Play applies the same push technique in both directions and starts the next rotation at release. The contact and liftoff markers follow the visible gap between socks and webbing. The game confirms changes of phase over several ticks.

## Play the contact preview

Run `npm run build:site` and `npm run preview`. Open [the practice floor](http://127.0.0.1:5280/contact.html) to play, or start with [front → back → back](http://127.0.0.1:5280/contact.html?demo=contact), [under-rotated back](http://127.0.0.1:5280/contact.html?demo=under) or [over-rotated back](http://127.0.0.1:5280/contact.html?demo=over). These runs use ordinary key presses. **End demo** returns to your own session. Use **1×** to slow a demo to half speed. Switch between **Original** and **New contacts** during playback to compare the motion on the same bounce.

- The contact preview uses the approved entries and the backward exit. The forward exit draft stays in the studio. Airborne shape transitions still use the game's existing clips.
- [The entry matcher](live-entry.js) uses the last turn, remaining airtime and current chest angle. A gymnast who has already opened can skip the folded keys. A partially open pike continues from its current pose.
- [The renderer](free-play.js) follows the actual bed to maximum compression and liftoff. The accepted arrow and the facing at touchdown determine the exit. A late input has less time to build a set. The pose blends into the airborne clip while the controller keeps the flight path and spin. In a committed back, the last 2.8° of the toe point ease out over the first 14 ms of flight. The shorter studio recording shows the full point on its last frame.
- Both comparison modes use the same experimental damping for horizontal travel on feet. It can change off-center landings. Preview run files record this setting for replay. The contact page has no ranked play or badge awards. The ordinary game uses its existing travel rules.

## Review a position

Choose a direction and a transition on the left. On a phone, choose the direction above the scene and tap the title to change transitions. Drag the gymnast to orbit the camera. Pinch or scroll to zoom. Double-click the scene to reset the view.

**Forward** and **Backward** each have 16 takes. Switching pauses playback and brings back the last transition you viewed in that direction. Each take keeps its own frame, speed, loop setting and camera until the page reloads. For example, leave Forward on Takeoff → Tuck at liftoff, then watch Backward on Twist → Pike. Press **D** to return to liftoff. A shared link opens the specified position directly. Old comparison links open their Forward frame.

- **Space** plays or pauses. The initial view is paused during the transition. First play runs from the beginning. Playback defaults to Free Play speed. Slower playback shows the same recorded frames.
- **← / →** step one game tick (5 ms of simulated time). Drag anywhere on the filmstrip to scrub. **Home / End** select the first or last frame. **T** jumps to first contact on entries and liftoff on exits and takeoffs.
- **D** switches directions. **L** toggles looping. The bracket keys change transitions within the current direction. **C** cycles the camera. **H** hides or restores the controls. On a phone, tap the scene to play or pause while the controls are hidden. **?** lists shortcuts.
- **Copy frame link** identifies the transition, direction, frame, gymnast, speed and camera. A short address such as `#pike-tuck/backward/12` works too. When discussing a change, the transition name, direction and frame number are enough. Local links need the same server. A link points to the motion in the build that opens it.

## How Free Play supplies the frames

[The recorder](motion.js) starts a fresh [Free Play controller](../../web/practice-mode.js) with the same measuring rig, saved clips, physics and display path as [the web game](../../web/practice.js). A take is one repeatable set of player inputs. Different charges, input times or entry bounces in the game can produce other motions.

1. Hold Space and the flip arrow from the initial drop. Release the arrow at the first confirmed rebound. Right starts a forward flip and Left a backward flip.
2. For Straight, Pike or Tuck, hold the corresponding layout or shape key before liftoff. For a midair change, switch keys once the first position is on screen.
3. Twist uses two airborne half-turn taps 75 ms apart on the simulation clock. The midpoint of the actual full twist is the shared wrapped position. On exit, Free Play decides when the next shape can begin.

A takeoff starts at the lowest recorded body position on the bed. A midair clip starts in the requested source shape. Every Free Play filmstrip and playback sample comes from a [display tick](../../web/visuals/spring-frame.js). The viewer follows the athlete with a separate camera and a dark backdrop. Timing, body angles, twist, rotation and bed travel come from the game. Existing browser drafts and old editor links cannot override them.

The viewer is read-only. The address `recordings(saved)(id, direction).frames[index]` identifies the exact sample in code. The source poses live in [design/poses](../../design/poses), authored paths in [transition](../../transition), and contact and twist presentation in [web/visuals](../../web/visuals). A change to a shared source may affect several paths. Check the neighboring takes as well as the requested frame when refining one.

## Build and check

- `npm run build:shapes` creates the self-contained `dist/shapes.html`. Open it offline or use `npm run build:site` and `npm run preview` for the unlisted [site route](http://127.0.0.1:5280/shapes.html).
- `npm run build:contact` rebuilds just `dist/contact.html`. Open that file directly for offline play. Run `npm run check:shapes -- --desktop --play` after building both pages for desktop checks including the live comparison and three demos.
- `node --test studies/shapes/*.test.mjs` compares the four bed studies and all 32 transitions with independent keyboard replays. Add `--import ./engine/enable.mjs` before `--test` to use the browser's WebAssembly backend.
- For browser checks, install Playwright with `npm install --no-save playwright-core` and `npx playwright-core install chromium`. Run `npm run build:shapes` followed by `npm run check:shapes`. This also draws the live game and compares 17 joint transforms and bed depth with the studio for both gymnasts. `PLAYWRIGHT_PATH` and `CHROMIUM_PATH` can point to an existing module and browser. Set `SHAPE_SCREENSHOTS` to a directory for screenshots.

The UI uses local [shadcn/ui components](ui/index.jsx) adapted from the New York registry with Radix primitives and Lucide icons. The separate build keeps those dependencies out of gameplay.
