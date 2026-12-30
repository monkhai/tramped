# Keeping the arena and leotard collection small

There are 21 venue choices and 21 leotard choices including the originals. Each gymnast can use all 441 combinations in either sport. This matters twice, when downloading the game and when decoding art in memory.

## Desktop builds with the fitted athletes

The [desktop renderer](../../design/materials/desktop.md) uses the same two models, lighting archive and fabric in the study and both games. The hosted pages share content-hashed files. They load the chosen model and the current room. The competition halls share one 98 KB crowd image that the training gym skips. The viewer requests a reference painting when Compare opens.

The following sizes are from a local desktop build, rounded to 0.1 MB (1,000,000 bytes). For a first visit, count the uncompressed HTML plus the decoded response body sizes for requests under `/game/` at Ready. This measures packaged WebP and binary files before the renderer expands them in memory. It excludes Home, its poster images, HTTP headers and any transport compression. The offline pages include both athletes and every outfit. Each game also includes all four interiors.

| Page | Cold hosted assets | Offline file |
| --- | ---: | ---: |
| Trampoline, Pamplona 2025, woman | 6.0 MB | 15.3 MB |
| Trampoline, Birmingham 2023, woman | 6.0 MB | 15.3 MB |
| Trampoline, training gym, man | 6.3 MB | 15.3 MB |
| Double Mini, Tokyo 2019, woman | 6.2 MB | 15.3 MB |
| Pose viewer, woman | 3.9 MB | 17.6 MB |
| Pose viewer, man, Compare off | 4.1 MB | 17.6 MB |

Run `TRAMPED_PREVIEW=0 npm run web`, `npm run dmt` and `npm run build:site` before measuring. The [site tests](../home.test.js) check that both games and the viewer share body URLs. The [browser checks](../home/check.mjs) verify the initial study loads only the selected athlete's files. Run `npm run check:load -- --fallbacks` for network transfers and repeat visits, which also include HTTP overhead.

## Both games in one folder

`npm run offline` bundles the desktop wardrobe and both games into a single shared script in `web/offline/Tramped/games`. Each HTML file loads only its own entry point. The script is 15.7 MB uncompressed. The entire folder is about 11.1 MB as a ZIP. Keep its directory structure when extracting it so the games and the wardrobe can link to one another.

## iOS game data

The [native Metal player](../../mobile/README.md#graphics) packs both web athletes, all 21 venues and their wardrobes. With lossless WebP artwork the archive and index totalled 35.0 MB, including the game program. The earlier binary, script and venue catalogue at `d533c76` totalled 40.3 MB with the earlier models. These totals exclude the app executable, preview images and system libraries. The mobile tests check every decoded stream against the original bytes.

## Original collection

Local builds of `9c403d3`, `ba59c50` and the version with two gymnasts. One MiB is 1,048,576 bytes. The iOS rows cover the generated game assets, excluding the app executable, system libraries, Expo, and the Home posters.

| Asset | 12 championships | 20 championships | 20 championships, both gymnasts |
| --- | ---: | ---: | ---: |
| iOS game data, including the athlete and venue meshes | 63.83 MiB | 26.16 MiB | 35.61 MiB |
| iOS game code and catalogue, including badges and prints | 1.11 MiB | 1.78 MiB | 2.43 MiB |
| Shared preview files | 9.69 MiB | 8.11 MiB | 8.32 MiB |
| **Total of those iOS files** | **74.64 MiB** | **36.05 MiB** | **46.36 MiB** |
| Hosted Trampoline HTML, gzip | 4,348,157 B | 4,356,475 B | 6,093,348 B |
| Hosted Double Mini HTML, gzip | 4,344,146 B | 4,352,499 B | 6,092,073 B |
| Hosted touch HTML, gzip | 4,344,665 B | 4,352,962 B | 6,092,577 B |

The three HTML pages are alternatives. A player downloads the page they open. Gzip is a local comparison using Node's `gzipSync` defaults. Actual transfer sizes depend on the server and cache. The iOS total is a file comparison before distribution or App Store compression. At `ba59c50` the full unsigned Release simulator app, including frameworks and the home posters, occupied about 97.5 MiB on disk.

### What saves space

* **Venue geometry.** The [iOS packer](../../mobile/bake.mjs) stores identical byte sequences once, across rooms and within the base game. It DEFLATE-compresses a stream if it exceeds 96 bytes and saves at least 5%. Of 1,960 venue streams, 283 are unique. Their payload is 6.31 MiB, down from 11.63 MiB if each compressed stream were stored separately. The rest of the game also benefits from compressing the athlete and geometry data. Inflation costs CPU when first loading the game or switching a room, so it stays off the drawing path.
* **Previews.** Baking every combination in two sports and two orientations for both gymnasts would take 3,528 full frames. There are 84 room backgrounds and 84 transparent gymnast cutouts. The cutouts total 0.41 MiB across all outfits and both sports. [WebP supports alpha](https://developers.google.com/speed/webp), so a single gymnast can be positioned over every background at the same camera scale. The browser requests no preview images on the initial poster.
* **Prints.** The web game draws the [patterns](leotards.js) with paths and gradients on a 480 × 600 swatch and 96 × 120 thumbnails. The offline Metal build renders the same patterns at pack time. Its selected swatch uses a 512 × 640 image and its strip requests 144 × 180 thumbnails. Both games use a 256 × 320 texture on the athlete. The two Tramped cuts share a procedural print and use their existing detail maps for the crest. All prints use the same rig and reuse its animation, cloth shading and contact shadows.

## Live memory

File compression alone cannot bound graphics memory. [Three.js explains texture sizing](https://threejs.org/manual/pages/textures.html) and [how to release graphics resources](https://threejs.org/manual/pages/how-to-dispose-of-objects.html). For example, a 256 × 320 RGBA print uses 320 KiB before mipmaps, about 427 KiB with a full mip chain. WebGL and Metal each use one print texture, shared across the torso and both hips on the fitted suit. Metal swaps the texture on the game queue. Switching venue releases the outgoing venue's geometry, materials, instance buffers and maps.

The 20 competition rooms would take 171 MiB just for uncompressed numeric data if unpacked together. The active room requires 7.95–8.86 MiB for those arrays. [The native reader](../../mobile/native-rig.js) inflates directly into the requested arrays, avoiding a second full-room scratch buffer. This estimate excludes GPU copies, the athlete and the rest of the scene.

An 828 × 1792 background costs about 5.66 MiB at four bytes per pixel. The [web picker](../home/venues.js) keeps three canvases for the current and adjacent rooms, plus the Settings card. On each swipe it reuses two canvases, cancels the obsolete request and releases the old backing store. It [closes the temporary bitmap](https://developer.mozilla.org/en-US/docs/Web/API/ImageBitmap/close) immediately after drawing. WebViews without a working bitmap decoder fall back to ordinary images. The native cache targets the same three views plus the other apparatus at the current venue and keeps only the selected background outside the picker. Each 512 × 512 transparent athlete is another 1 MiB decoded.

### Repeated swaps in the single-gymnast build

One local run on macOS used headless Chromium 156.0.8078.4 with SwiftShader and a new browser per route. Each Settings tour covered all 21 venues in both sports, first in portrait at 393 × 852 and then in landscape at 852 × 393. Both games ran at 1160 × 720. Values below are MiB of resident memory (RSS), summed over the browser processes after JavaScript garbage collection. The sums include the browser and graphics process and may count shared pages more than once. They vary with cache eviction and system load.

| Scene | Start | After tour 1 | After tour 2 |
| --- | ---: | ---: | ---: |
| Settings, picker closed | 412 | 433 | 464 |
| Trampoline, training gym | 799 | 709 | 726 |
| Double Mini, paused replay | 898 | 817 | 714 |

WebGL object counts matched after the first and second tours. Trampoline had 137 buffers, 23 textures and 20 programs on both returns to the gym. Double Mini had 179 buffers, 26 textures and 20 programs. Each game kept one reusable print texture after the first swap. JavaScript heap after the second tour was 21.00 MiB for Trampoline and 23.55 MiB for Double Mini. Their reported backing storage stayed at 73.17 and 70.48 MiB respectively after both tours.

In an earlier 20-championship build using ordinary images for the backgrounds, Settings went from 417 to 1,012 MiB after two tours even with only two image sources left on the page. Revoking temporary image URLs also left about 1 GiB resident. Explicitly releasing the decoded backgrounds had the largest effect. The file-size table compares against the original 12-championship build, while this experiment compares two versions of the expanded picker.

The unsigned Release app on an iPhone 17e simulator running iOS 27 had a largest observed app-process RSS of 632 MiB. This was one-second sampling of the simulator app's process with `ps -o rss=` during the six [native UI tests](../../mobile/arena-tests/ArenaChecks.swift), including rotation, previewing both sports, relaunch and changing the leotard during play. Short peaks can fall between samples.

### Reproduce

1. Run `npm run build:site` and `npm --prefix mobile test` with dependencies installed. Compare `mobile/game.generated.{bin,json}` and the sum of the files under `mobile/modules/arena/ios/ArenaPreviews/`. For example, `node -p "require('node:zlib').gzipSync(require('node:fs').readFileSync('dist/trampoline.html')).length"` prints the compressed HTML size.
2. With [Chromium available](../../README.md#develop), run `npm run check:site` and `node scripts/check-arenas.mjs` for navigation, preview loading, controls and rendering. Regenerate changed art with `node mobile/arena-preview.mjs` before building the site.
3. Run `node scripts/profile-arenas.mjs` for two tours of the Settings previews and two full tours of all 21 venues and leotards per game. It samples the same training scene after garbage collection, checks that live WebGL counts return to the same values, and prints JavaScript heap and backing storage separately. Double Mini uses a paused replay so the athlete stays visible. Set `CHROMIUM_PATH` for a local Chromium executable and optionally `ARENA_RSS=1` on macOS or Linux to sample resident memory of the isolated browser's processes.

For device budgets, profile a Release build on a real phone, rotate the preview repeatedly, switch venues during play, then return to training. Check the high-water mark and retained allocations in Instruments using [Apple's iOS memory guidance](https://developer.apple.com/videos/play/wwdc2018/416/). Simulator results and browser heap measurements alone cannot establish a physical phone's memory limit.
