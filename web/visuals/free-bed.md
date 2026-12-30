# Trampoline rebound after release

On the sixth powered jump the old centre rose about 22 cm and was still moving through a large arc half a second later. In the recordings the red cross makes a short, fast excursion. Its next crest is already smaller. Watch the cross against the near pad to separate vibration from camera motion.

## Paris 2024

I tracked the ten takeoffs in each of five saved men's final broadcasts. Each window starts at the approximate low point in the local contact index. The first takeoff launches skill one. The last launches skill ten.

| Recording | First low point | Median frequency over 10 takeoffs |
| --- | ---: | ---: |
| [Ivan Litvinovich](https://www.youtube.com/watch?v=aZ-M2Eti9yc&t=11s) | 11.70 s | 7.6 Hz |
| [Wang Zisai](https://www.youtube.com/watch?v=XuKhnkaImfE&t=11s) | 11.13 s | 7.3 Hz |
| [Yan Langyu](https://www.youtube.com/watch?v=ILpKLG2KOb4&t=20s) | 20.78 s | 7.4 Hz |
| [Zak Perzamanos](https://www.youtube.com/watch?v=1co6F76kp5w&t=14s) | 14.35 s | 7.2 Hz |
| [Pierre Gouzou](https://www.youtube.com/watch?v=LBF2ApsV-UQ&t=11s) | 11.90 s | 7.3 Hz |

For each 1280 × 720 recording, average brightness 7–23 pixels either side of the centre line. Track the horizontal stroke of the cross as a dark line above the near pad. Subtract its row from the pad's top row. Use frames 15–49 after the low point at 60 fps, omitting weak or obscured lines. Subtract the window mean and find the strongest sine/cosine projection from 5 to 11 Hz in 0.1 Hz steps. The median over all 50 windows was 7.3 Hz. Repeated frames, small signals and zoom limit precision.

## Slow replays

The six training clips have a clearer cross. The earlier silhouette matches between the fast and slow passes give about 6.6–6.7 replay frames per fast frame. At 30 fps that puts successive crests 130–135 ms apart, assuming the fast pass runs in real time.

| Training clip | First crest, zero-based | Second crest |
| --- | ---: | ---: |
| [Triffis tuck](https://www.instagram.com/p/Cvr1EHGg5NB/) | 370 | 396 |
| [Triffis pike](https://www.instagram.com/p/CqVWtOULEiy/) | 375 | 402 |
| [Half half Triffis tuck](https://www.instagram.com/p/CttpGkWRPPX/) | 368 | 394 |
| [Half half Triffis pike](https://www.instagram.com/p/Cj21lJHLLUs/) | 372 | 398 |
| [Rudi out Triffis tuck](https://www.instagram.com/p/CakPeo-lxXx/) | 368 | 395 |
| [Rudi out Triffis pike](https://www.instagram.com/p/CnPL9zhorfG/) | 373 | 400 |

The first crest sits roughly 7–9 pixels above the late-flight median (frames 465–509). The second sits about 5–6 pixels above it. A small upward ripple interrupts the trough halfway between. Using the spacing of the central markings as a rough scale gives a first excursion of a few centimetres. Perspective and the pad hiding part of the bed make absolute height less reliable than timing.

## Loaded bed before release

The far binding in those six replays curves gradually from each corner towards the athlete. To compare shapes, measure the drop halfway along a visible stretch and divide by the drop over the whole stretch. This keeps the measurement clear of the athlete and the near pad.

In each 720 × 1280 replay, sample 47, 34 and 20 frames before the first crest above. Trace the top of the white fabric along the left edge from x = 90 to 240 and along the right from x = 600 to 420. At each endpoint and midpoint, take the median of seven adjacent columns. Use the first three consecutive grey values above 128 starting between rows 1057 and 1118. Discard the one obscured span.

| Phase | Visible spans | Median halfway drop |
| --- | ---: | ---: |
| Compression | 12 | 41% |
| Near the bottom | 11 | 38% |
| Return | 12 | 43% |

The overall median was 41%. Those stretches cover roughly the outer 60% of each half of the bed. The [curve test](../film/tension.test.js) allows for perspective, different landing positions and mesh spacing. The [renderer](../film/tension.js) rounds the loaded tapes towards the fixed rail eyes and leaves the measured contact triangles under the soles in place.

## In the game

[The model](free-bed.js) combines a broad 7.5 Hz vibration with a smaller 15 Hz ripple that changes sign towards the ends. The 65/35 split, phase, spatial profile and 7 mm per m/s of upward speed are approximations. Exponential damping at 3.4 per second retains about 64% per cycle. The last millimetres fade to zero by 1.2 seconds.

[The display clock](spring-frame.js) records where and when the rising collision hull crosses the resting plane. The private interpolated sheet blends back to the loaded grid as the next landing depresses the bed. Body drops retain support through release. The collision grid still supplies all impulses, flight and scoring. No recording is bundled.

Run `node --test web/free-bed.test.js` and repeat with `node --import ./engine/enable.mjs --test web/free-bed.test.js` for WebAssembly.
