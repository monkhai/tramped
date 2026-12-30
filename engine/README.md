# Tramped math

The three browser games and the iPhone app use one C++17 library. A spring step updates the bed and athlete together. The game still decides when to release a flip, which shape to hold, how much power to apply and how to score the landing. Those decisions and the 5 ms simulation clock stay in the existing game controllers.

| Calculation | Trampoline | Double Mini | Power Tumbling | iPhone |
| --- | --- | --- | --- | --- |
| Springs, tilt limits, contact impulses and rebound | 60 nodes | 40 nodes and frame pad | Uses the track | 60 nodes |
| Center of mass, flip inertia and rolling foot contact | Yes | Yes | Yes | Yes |
| Skin, muscles, hands, clothing and pointed feet | Yes | Yes | Yes | Yes |
| Vertex normals | WebGL | WebGL | WebGL | Metal |
| Moving webbing and coil transforms | Yes | Own apparatus | Uses the track | Yes |

## Build a game

Run `npm ci` and `npm run build` at the repository root. The checked-in `tramped.wasm` is embedded in each game and works when opening the HTML from disk. The ordinary web build needs no compiler. It checks the source stamp before bundling. Browsers that lack WebAssembly or block compilation can use the JavaScript implementation. Custom bed configurations outside the supported spring layouts also keep the JavaScript solver.

For iOS, follow the [Metal build instructions](../mobile/README.md). CocoaPods compiles [engine.cpp](engine.cpp) through a small include in the Arena module. Its JavaScriptCore bridge operates on the same buffers directly. The [Metal renderer](../mobile/README.md#graphics) builds its athletes, apparatus and venues from the current web assets.

## Change or reuse the library

After changing the C++ implementation, headers or build flags, run the following from the repository root. Commit the rebuilt module with its sources.

```sh
npm run engine
npm run build
npm test
npm run test:wasm
npm run check:release
```

The WebAssembly build uses Clang with a wasm32 target and LLVM's `wasm-ld`. The build script also checks for the linker in a rustup toolchain. Set `WASM_CXX` or `WASM_LD` to select other compiler and linker executables. No browser fetch, package server or Emscripten runtime is required.

To use the native library on its own, compile [engine.cpp](engine.cpp) once with C++17 and include [tramped.h](tramped.h) from C or C++. CMake supplies a static target named `tramped_math` and disables floating-point contraction. Link the final executable with a C++ linker.

```sh
cmake -S engine -B /tmp/tramped-math -DCMAKE_BUILD_TYPE=Release
cmake --build /tmp/tramped-math --config Release
```

For example, a single horizontal segment of length 2 m and radius 0.2 m centered at the origin has a moment of inertia per kilogram of 4/12 + 0.01 about the flip axis.

```c
#include "tramped.h"

double sample_inertia(void) {
    double body[] = {
        0, 0, 0,            // reference origin
        0, 0, 0, 0,         // center and inertia, filled by arenaMass
        1, 0.5, 0.2,        // mass fraction, center fraction, radius
        -1, 0, 0, 1, 0, 0   // two endpoints
    };
    arenaMass(body, 16);
    return body[6];
}
```

All calls are synchronous and use caller-owned memory. Use the encoders for variable-size buffers. The C functions expect the game's own well-formed inputs. The header documents the units and lengths.

- [bed.js](bed.js) encodes a bed once and updates only changing state. A new bed captures its solver. A replay restores a separate bed with the original solver and momentum.
- [support.hpp](support.hpp) uses the previous contact point to bound the new minimum. Two levels of boxes cover 16 and 256 sock vertices. A group is skipped only if none of its points can contribute to the original 2 mm contact patch.
- [packets.js](packets.js) prepares mesh data at bake time for iOS and at rig creation for the browser. [surface.js](surface.js) ties the moving bed and spring transforms to their own apparatus.
- [wasm.js](wasm.js) gives each live bed, mesh and foot profile a persistent buffer. A simulation step uses its spring connections in place. One-off calls can still pass their own typed arrays. On iOS the native implementation can process both legs and the upper body in parallel.
- [normals.hpp](normals.hpp) recognizes grids and subdivided quads when the rig binds each immutable index buffer. Positions can change on every frame. Use `arenaNormals` for one-off updates or changing topology. Both paths preserve the order of face contributions.
- [packets.js](packets.js) groups skin points by their ordered joint influences. Rest positions and cloth coefficients keep their original Float32 bits. The rig widens them for calculations and retains double precision for blend weights.
- [math.hpp](math.hpp) uses the browser’s own `Math.hypot` so that rounding at contact stays in sync with JavaScript. [springs.hpp](springs.hpp) rejects tilts safely inside the limit and calculates each active joint's angular response once per step. Keep the order of contact rows and the signed rounding boundary. Small changes can accumulate over multiple rebounds.

## Mesh layout changes

[packets.js](packets.js) writes the arrays consumed by [visuals.hpp](visuals.hpp). Both the browser and the iOS packer call the same writer. A new input field needs matching offsets in the reader. The outer offsets count 64-bit slots, and each slot can also hold two Float32 values. Keep the existing order of weights and neighbor lists so that rounding stays consistent across poses.

| Writer | Reader | Contents |
| --- | --- | --- |
| `legPacket` and `updateLeg` | `leg` | Ring profiles, fold coefficients and hip motion |
| `skinPacket` | `fitSkin` | Joint groups, bind positions and blend weights |
| `bodyPackets` and `torsoInputs` | `torso` and `relax` | Secondary motion, hand contacts and smoothing |

After changing a layout, run `npm run engine`, then `node --test engine/rig.test.js`. This compares the scalar JS reference with Wasm for both gymnasts, including vertex attributes, contacts and mass. Run `npm --prefix mobile test` on macOS to repack the same inputs and check them through the native bridge. Rebuild the standalone pages before publishing. Routine changes to materials, camera controls and arena artwork use the existing layouts.

## Check changes

| Command from the repository root | What it checks |
| --- | --- |
| `npm test` | Existing games and studios, exact JS and Wasm comparisons for beds, contacts, poses, transitions and surface geometry |
| `npm run test:wasm` | Game and apparatus tests with the browser engine selected at startup |
| `npm run check:release` | Both browser paths against [the pre-extraction release](https://github.com/monkhai/tramped/commit/d342b22206fda02f4eb14158e6411698fec8fc89), including delayed releases from 25 to 480 Hz, and both games against the [approved flight models](https://github.com/monkhai/tramped/commit/d0f25a5d8a63b786e2b378d4efd15c2ae519100a) |
| `BASELINE_ROOT=/path/to/checkout npm run check:release` | Compare both engines with a recent checkout using that checkout’s own controllers. Check game states, skills, bed values, turns and interpolated display poses exactly. Run `npm ci` in both checkouts first. |
| `npm run check:frames` | Check the sixth landing, seat return and side camera. Compare Double Mini’s first 978 replay states with the approved flight, all three sports’ pixels with the [upgraded graphics](https://github.com/monkhai/tramped/commit/d533c76a420a247c3868179091ffe1f142e57f54), and both gymnasts with the JS fallback in the two spring games. |
| `npm run check:contact` | Movement of the fitted 3D gymnast through eight landing sequences and flight sampling at 13 display cadences |
| `npm run check:contact -- --sweep` | Also sample contact every 1 ms, test both sides of each tick, and compare 64 pike timings and 600 flip holds with the archived controller |
| `npm run proof:contact` | Machine-checked bounds on landing and side camera motion. See [setup, results and assumptions](../proofs/README.md) |
| `npm --prefix mobile test` | iOS packing, controls, spring values and JavaScriptCore rendering on macOS |
| `npm run bench:engine` | Node simulation timings with only the spring implementation changed |
| `npm run bench:browser` | Median CPU time of seven Chromium trials after two warm-ups, alternating release and current runs |
| `BASELINE_ROOT=/path/to/checkout npm run bench:browser` | Run each checkout with its own Wasm module. Measure the desktop pose and foot contacts, the fitted study meshes and the moving bed and springs. |

The release comparisons use local Git history and `tar`. They create a temporary copy without changing branches. The frame check and browser benchmark use the optional Playwright installation below. Build the current HTML pages before checking frames. The benchmark excludes startup and GPU drawing. It reports CPU work, so use device measurements to assess presentation rate and haptics.

```sh
npm install --no-save playwright-core
npx playwright-core install chromium
npm run build
npm run tumbling
npm run check:frames
npm run bench:browser
```
