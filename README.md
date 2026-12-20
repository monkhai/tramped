# Tramped

A 3D trampoline practice game in the browser. Build height, set a rotation, change shape in the air and link your next skill on landing. The game has one gym, one gymnast and continuous free play.

## Play High Bounce

Download the repository, open [the standalone game](web/index.html) in a WebGL 2 browser, then choose **Menu → Physics → Try High bounce with max stats**. The bundled HTML includes the game assets and works offline.

To start the same mode directly on a local server, run the following command from the repository root.

```sh
python3 -m http.server 5280 --bind 127.0.0.1 --directory web
```

[Open High Bounce with max stats](http://127.0.0.1:5280/?start=1&feel=spring&bed=return&stats=max)

| Key | Action |
| --- | --- |
| Space | Hold through contact to build height |
| ← or → | Hold to charge a flip, release on the bed or as you rise |
| S, D, F | Hold tuck, pike or layout. Release to open |
| ↑ | Add half a twist. A tuck moves into puck, a pike opens to straight |
| C | Cycle cameras |
| R | Recenter after a miss |
| Esc | Pause, reassign keys or tune the physics |

**Height run** demonstrates a series of linked jumps. **Menu → Triple tuck** shows a charged back flip with a timed opening. The demo pauses your own session and returns to it afterwards.

## Double Mini

Run `npm run dmt` after installing dependencies, then open `web/dmt/index.html` in a WebGL 2 browser. Hold Space for the run-up and release in the green stripe to hurdle. [Double Mini practice](web/dmt/README.md) covers the two pass types, power on the flat bed and replay controls.

## Power Tumbling

Run `npm run tumbling` after installing dependencies, then open `web/tumbling/index.html` in a WebGL 2 browser. Connect eight skills on the sprung track. Press **T** after a pass to try the other control mode from the same hurdle. [Power Tumbling practice](web/tumbling/README.md) explains the controls, snapdown timing and replay.

## Develop

Use Node 22.18 or newer. The project uses Three.js and esbuild. The [asset notes](pose/assets/SOURCES.md) credit the MakeHuman base mesh and describe the fitting process.

```sh
npm ci
npm test
npm run build
```

The browser game lives in `web/`. Its entry point is `practice.js`, and `build.mjs` bundles the game and assets into `index.html`.

Run `npm run studio` for the pose editor, `npm run transitions` for the frame editor, and `npm run web` to rebuild Free Play after saving changes. The [trampoline viewer](studies/trampoline/index.html) shows the spring assemblies and moving bed in isolation. Two offline comparison tests require a local recording archive and skip automatically on a clean checkout.

## Restore the original High Bounce build

Tag `high-bounce-v1` preserves the playable game, its source, the signed-off poses and the athlete from before the visual pass. Open it alongside your current work without changing your working files.

```sh
git worktree add --detach ../tramped-high-bounce high-bounce-v1
```

Open `../tramped-high-bounce/studies/physics/index.html` and choose High Bounce as above.
