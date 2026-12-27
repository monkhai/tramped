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

For iOS, follow the [Metal build instructions](../mobile/README.md). CocoaPods compiles [engine.cpp](engine.cpp) through a small include in the Arena module. Its JavaScriptCore bridge operates on the same buffers directly. The Metal renderer uses the pinned athlete artwork and the current trampoline and gym.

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
- [support.hpp](support.hpp) stores bounds for groups of 32 sock vertices. A group is skipped only if none of its points can contribute to the original 2 mm contact patch.
- [packets.js](packets.js) prepares mesh data at bake time for iOS and at rig creation for the browser. [surface.js](surface.js) ties the moving bed and spring transforms to their own apparatus.
- [wasm.js](wasm.js) separates reusable physics scratch space from long-lived mesh data. On iOS the native implementation can process both legs and the upper body in parallel.
- [math.hpp](math.hpp) preserves browser math for operations such as `Math.hypot`. Keep the order of contact rows, the rounding boundary, the two renderers' original normal calculations and their existing shoulder conventions. Small changes to rounding can accumulate over multiple rebounds.

## Check changes

| Command from the repository root | What it checks |
| --- | --- |
| `npm test` | Existing games and studios, exact JS and Wasm comparisons for beds, contacts, poses, transitions and surface geometry |
| `npm run test:wasm` | Game and apparatus tests with the browser engine selected at startup |
| `npm run check:release` | Both browser paths against [the pre-extraction release](https://github.com/monkhai/tramped/commit/d342b22206fda02f4eb14158e6411698fec8fc89), including delayed releases from 25 to 480 Hz |
| `BASELINE_ROOT=/path/to/checkout npm run check:release` | Compare both paths with a separate recent checkout using its own Free Play controller. This includes exact gameplay states, named skills, turns and bed values, plus the interpolated display pose within two machine epsilons of relative error. Run `npm ci` in both checkouts first. |
| `npm run check:frames` | The sixth landing before and after, the return from a seat drop, screen motion through jump seven, 10 spring and 14 Double Mini approach and entry frames against the JS fallback, 10 archived Release frames with the current trampoline and gym, 8 archived Double Mini frames with the current apparatus, and 9 archived Tumbling frames |
| `npm run check:contact` | Movement of the fitted 3D gymnast through eight landing sequences and flight sampling at 13 display cadences |
| `npm run check:contact -- --sweep` | Also sample contact every 1 ms, test both sides of each tick, and compare 64 pike timings and 600 flip holds with the archived controller or the checkout at `BASELINE_ROOT` |
| `npm run proof:contact` | Machine-checked bounds on landing and side camera motion. See [setup, results and assumptions](../proofs/README.md) |
| `npm --prefix mobile test` | iOS packing, controls, spring values and JavaScriptCore rendering on macOS |
| `npm run bench:engine` | Node simulation timings with only the spring implementation changed |
| `npm run bench:browser` | Median CPU time of seven Chromium trials after two warm-ups, alternating release and current runs |

The release comparisons use local Git history and `tar`. They create a temporary copy without changing branches. The frame check and browser benchmark use the optional Playwright installation below. Build the current HTML pages before checking frames. The benchmark excludes startup and GPU drawing. It reports CPU work, so use device measurements to assess presentation rate and haptics.

```sh
npm install --no-save playwright-core
npx playwright-core install chromium
npm run build
npm run check:frames
npm run bench:browser
```
