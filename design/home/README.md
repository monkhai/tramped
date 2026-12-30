# Split poster

Tap anywhere in the blue half for **Trampoline** or the orange half for **Double Mini**. In portrait the panels stack. In landscape they sit side by side. The diagonal edges are also the boundaries of the two links. On a keyboard, use the arrow keys to choose a panel and Enter to play. Tab reaches the settings and sound buttons.

![Desktop home with both events](desktop.webp)

| Phone in portrait | Phone in landscape |
| --- | --- |
| <img src="portrait.webp" alt="Stacked Trampoline and Double Mini panels" width="234"> | <img src="landscape.webp" alt="Both events side by side" width="506"> |

## Try a round trip

1. Open **Trampoline**. Hold **Jump** or Space for two bounces. Free Play starts in High Bounce with the existing tuned defaults.
2. Choose the arrow beside the Tramped logo to leave the session. Open **Double Mini**. Tap **Run**, then **Jump** in the green band. On a keyboard, press Space separately for each action.
3. Rotate the phone during the run. The arrow stays at the top left, clear of the run-up readout. Go back to choose a new game.

Open **Settings** with the gear. Under **Gymnast**, choose **Male** or **Female**. Both illustrations and the current court show the selection immediately. Both games and the arena browser follow that choice. On a keyboard, Tab to the selected gymnast and use the left or right arrow to change it.

**Menu sounds** and **Reduce motion** take effect immediately and apply only to the menu. The desktop Double Mini game has its own sound control.

**Choose leotard** previews the selected gymnast’s [competition wardrobe](../../web/arenas/README.md). The event selects a women’s leotard or a men’s singlet when the gymnast changes. **Tramped** restores the default outfit. The arena preview shows the selected print, while the two event posters use the gymnast’s default kit.

Open **Choose arena** and swipe, click the arrows or use the left and right keys. Switch between **Trampoline** and **Double Mini** to preview each apparatus. **Use** saves the venue for both games. Back or Escape cancels the preview. The arrow beside the Tramped logo returns to the poster. When local storage is available the browser remembers the venue and switches.

Double Mini supports touch, mouse and keyboard on the same page.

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
| `/dmt/` | Double Mini |
| `/turntable.html` | Athlete viewer |

Old `/dmt/touch.html` links redirect to `/dmt/` with their settings. Old Trampoline links to `/` still open Free Play. The redirect drops the retired `start`, `feel`, `bed`, `lift`, `stats` and `controls` options and carries over other settings and the fragment.

[The site builder](../../web/home/build.mjs) uses the existing offline bundles and adds a return link to the hosted copies. The standalone games, `npm run play`, native iPhone builds and Power Tumbling keep their own entry points.

Mobile browsers (detected by device and pointer signals rather than viewport width, so narrow desktop windows stay playable) see a mobile screen instead of the browser games and are redirected from `/trampoline.html` and `/dmt/` back to `/`. By default it shows **Coming soon** and directs visitors to play on desktop. Set `TRAMPED_IOS_APP_URL` and/or `TRAMPED_ANDROID_APP_URL` (HTTPS URLs) before running `npm run build:site` to render a store download link for that platform.

## Reproduce the poster artwork

The orange panel uses [Watch pass](../../web/dmt/replay.js) from the merged [run and two-foot entry](../../web/dmt/entry.js). The [exporter](../../web/home/render-entry.js) samples the actual hurdle **520 ms after takeoff**. With the current 5 ms simulation step that is replay index 660, 18 steps or 90 ms before first bed contact. The pose comes from `stride`, and `entryAnchor` places the athlete relative to the inclined bed. Both are rendered in one transparent frame so resizing the page preserves the gap under the feet. Camera, lighting and framing are specific to the poster. There are no pose overrides.

With Chromium available through Playwright and `cwebp` on PATH, run `npm run poster:entry` to render both the tuck and Double Mini entry for the male gymnast. Run `npm run poster:entry -- female` for the female entry and tuck. Both panels use the Flight 01 mark. The normal build uses the checked-in renders.

### Arena previews

Run `node scripts/venue/stills.mjs web/home/arenas` with the same Chromium setup to regenerate the web picker artwork. To work on one venue in isolation, append its catalogue ID, for example `gym` or `birmingham-2023`. Each sport has a portrait and landscape view of the same hall and a transparent layer for each gymnast in the venue’s kit. The transparent layers use the same lighting from one venue so a print can be changed independently of the background. Rebuild the hosted site after changing these images.

## Checks

- `npm test` and `npm run test:wasm` cover the release routes, game templates and simulation.
- `npm run check:site` starts a temporary local server using the built site. It drives phone taps, swipes and desktop keys in Chromium, checks short screens and safe areas, takes a saved gymnast and venue into both games and opens the viewer and the old seat-drop link. Set `SITE_SCREENSHOTS` to a directory to save the captures or `PREVIEW_URL` to a reachable deployment origin to test that build.
- The browser check and art exporter use `playwright-core`. Set `PLAYWRIGHT_PATH` to an existing Playwright module if it is installed outside this checkout.
