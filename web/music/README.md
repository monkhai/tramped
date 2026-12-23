# Free Play music

Open **Menu → Music** in [web Trampoline](../index.html), then choose **Height run**. The first five jumps build height. The last three add twists. Try slowing the demo down or pausing between landings. The music keeps its own tempo and pauses with you.

| What the game confirms | What you hear |
| --- | --- |
| First drop | Electric piano |
| Jump of at least 2 m | Bass joins |
| Jump of at least 3 m, then 4 m | Drums enter softly, then reach full level |
| Scoring trick, then a linked trick | Melody enters, then comes forward |
| Plain bounce | Melody drops out. Height still controls the rhythm section. |
| Miss, reset, session end or settling below 35 cm without jumping | Short fade to silence |

The [player](player.js) reads the last confirmed peak and the existing score chain. Crossing 3 m twice on the same jump has no effect. A pending landing can still fail, so the game waits for the verdict before bringing in the melody.

## How the score works

The [composer](score.js) builds a four-bar progression in A major. It converts MIDI pitches into frequencies, synthesizes a bank of short notes and drum hits, then places them on a beat grid. A seed varies the chord accents, octave jumps and answers to a short pentatonic melody. Change the chord voicings or the call and response to try a new arrangement. Use a fixed seed in `compose(148)` to compare edits.

Each beat spans 12,800 samples at 24 kHz, or 112.5 beats per minute. The keys, bass, drums and melody loop after 8, 4, 6 and 20 bars. All four start at the same instant. Their loop boundaries line up again after 120 bars (4 minutes 16 seconds). Late notes wrap into the start of their own buffer, including their echoes.

## Cost and checks

With music off, the game creates no audio context or worker. When enabled, a [worker](worker.js) renders the four mono loops once, transfers the samples and exits. The standalone build embeds its code, so no audio downloads or external services are needed. The four playback buffers use 7,782,400 bytes (7.42 MiB). Setup also needs temporary space for the instrument bank and the copy into Web Audio.

The browser plays four looping sources. On a change, the player schedules a gain ramp near the next eighth note using the audio clock. There is no timer for beats or notes. The one-shot timer after a miss or reset suspends the context once the fade finishes. Pausing, opening the arena picker or leaving the tab suspends it immediately. Switching music off closes it. Playback and the device output still use power.

Run `node --test web/music.test.js` for loop boundaries, signal levels, seeded variations and the real Height run. Run `npm run web` and then `node scripts/check-music.mjs` with Playwright Core and Chromium installed for an offline playback check. Pass `firefox` or `webkit` to exercise another installed engine. Set `PLAYWRIGHT_PATH` to the module entry file if needed.
