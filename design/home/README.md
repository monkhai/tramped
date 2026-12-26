# Split poster

Tap the blue panel for **Trampoline**, orange for **Double Mini** or teal for **Vault**. In portrait the panels stack. In landscape they sit side by side. The diagonal edges mark the boundaries of each link. On a keyboard, use the arrow keys to choose a panel and Enter to play. Tab reaches the settings and sound buttons.

![Desktop home with all three events](desktop.webp)

| Phone in portrait | Phone in landscape |
| --- | --- |
| <img src="portrait.webp" alt="Stacked Trampoline, Double Mini and Vault panels" width="234"> | <img src="landscape.webp" alt="All three events side by side" width="506"> |

## Try a round trip

1. Open **Trampoline**. Hold **Jump** or Space for two bounces. Free Play starts in High Bounce with the existing tuned defaults.
2. Choose the arrow beside the Tramped logo to leave the session. Open **Double Mini**. Tap **Run**, then **Jump** in the green band. On a keyboard, press Space separately for each action.
3. Rotate the phone during the run. The arrow stays at the top left, clear of the run-up readout. Go back to choose a new game.
4. Open **[Vault](../../web/vault/README.md)**. Tap the play icon and **Watch example** for a Yurchenko double pike. At the end, tap **Run**. Hold **Back** and tap **Jump** on the stripe. Release Back when your feet hit the board. Hold **Pike**, tap **Lift** at the table and release Pike to open. Try **From board** to practice just the flight.

Open **Settings** with the gear. Under **Gymnast**, choose **Male** or **Female**. The illustrations and current court show the selection immediately. All three games and the arena browser follow that choice. On a keyboard, Tab to the selected gymnast and use the left or right arrow to change it.

**Menu sounds** and **Reduce motion** take effect immediately and apply only to the menu. Vault and Double Mini have their own sound controls.

**Choose leotard** applies the championship print to either gymnast. **Tramped** restores the default outfit. The arena preview shows the selected print, while the event posters use the gymnast’s default kit.

Open **Choose arena** and swipe, click the arrows or use the left and right keys. Switch between **Trampoline**, **Double Mini** and **Vault** to preview each apparatus. **Use** saves the venue for all three games. Back or Escape cancels the preview. The arrow beside the Tramped logo returns to the poster. When local storage is available the browser remembers the venue and switches.

Double Mini opens the touch link for a coarse primary pointer and the keyboard link otherwise. Both use the same game and control row.

## Run a preview

Use Node 22.18 or later. From the repository root run

```sh
npm ci
npm run build:site
npm run preview
```

Open [the local preview](http://127.0.0.1:5280/). Set `PORT` to use another port. Vercel runs the same build and serves `dist/`. The home screen loads flat artwork. A game starts its WebGL renderer only when opened.

| Path | Page |
| --- | --- |
| `/` | Split poster |
| `/trampoline.html` | Free Play |
| `/dmt/` | Double Mini with keyboard and pointer controls |
| `/dmt/touch.html` | Double Mini touch link |
| `/vault/` | Vault with touch, keyboard and pointer controls |
| `/turntable.html` | Athlete viewer |

Old links to `/` with `start`, `feel`, `bed`, `lift`, `stats`, `controls` or `demo` still open Free Play with their query and fragment intact. An ordinary tracking parameter leaves the visitor on the poster.

[The site builder](../../web/home/build.mjs) uses the existing offline bundles and adds a return link to the hosted copies. The standalone games, `npm run play`, native iPhone builds and Power Tumbling keep their own entry points.

## Reproduce the poster artwork

The orange panel uses [Watch pass](../../web/dmt/replay.js) from the merged [run and two-foot entry](../../web/dmt/entry.js). The [exporter](../../web/home/render-entry.js) samples the actual hurdle **520 ms after takeoff**. With the current 5 ms simulation step that is replay index 660, 18 steps or 90 ms before first bed contact. The pose comes from `stride`, and `entryAnchor` places the athlete relative to the inclined bed. Both are rendered in one transparent frame so resizing the page preserves the gap under the feet. Camera, lighting and framing are specific to the poster. There are no pose overrides.

With Chromium available through Playwright and `cwebp` on PATH, run `npm run poster:entry` to render both the tuck and Double Mini entry for the male gymnast. Run `npm run poster:entry -- female` for the female entry and tuck. The normal build uses the checked-in renders.

The teal panel uses the Yurchenko hand plant from [Vault](../../web/vault/replay.js) and the selected gymnast's table height. Run `npm run poster:entry -- male --vault` and `npm run poster:entry -- female --vault` to refresh both poses. Run `node mobile/arena-preview.mjs --vault` to rebuild the web-only room views. The arena browser layers the existing Double Mini tuck over those rooms so it can change leotards independently.

## Checks

- `npm test` and `npm run test:wasm` cover the release routes, game templates and simulation.
- `npm run check:site` starts a temporary local server using the built site. It drives phone taps, swipes and desktop keys in Chromium, checks short screens and safe areas, takes a saved gymnast and venue into all three games and opens the viewer and the old seat-drop link. Set `SITE_SCREENSHOTS` to a directory to save the captures or `PREVIEW_URL` to a reachable deployment origin to test that build.
- The browser check and art exporter use `playwright-core`. Set `PLAYWRIGHT_PATH` to an existing Playwright module if it is installed outside this checkout.
