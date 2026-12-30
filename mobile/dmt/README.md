# Double Mini on iPhone

This review app runs the Double Mini pass offline inside an iOS WebKit view. It shares saved transitions, the input clock and physics with the browser game. The [phone bundle](../../web/home/pages.mjs) uses the earlier gymnast and its own lighting. To check the new competition artwork on an iPhone, open the [web game](../../web/dmt/README.md) on that device. A small native host handles orientation and tap feedback. The app has its own bundle ID and does not replace Tramped on iPhone.

## Try it

Use Node 22.18 or later from the repository root.

```sh
npm ci
npm run dmt:ios
```

Open `mobile/dmt/build/DoubleMini.html` in a WebGL 2 browser for a quick review. For the app, install Xcode and XcodeGen, then run the following commands.

```sh
cd mobile/dmt
xcodegen generate
open DoubleMini.xcodeproj
```

Choose the **DoubleMini** scheme and an iPhone simulator. Run with ⌘R. For a physical device, select your development team in Signing & Capabilities. Rebuild the HTML after editing the game. The Xcode target copies it as a bundled resource.

## First pass

1. Tap **Run** and lift your thumb. The athlete keeps running.
2. Tap the same button, now **Jump**, as the gymnast crosses the green stripe on the runway. That takes about 3.3 seconds at the 0.85× game speed.
3. The bed rebounds automatically. For a straight pass, leave the controls alone after Jump.

**Watch pass** starts with a double front pike half-out and a straight dismount. You can also choose a [two-skill example](../../web/dmt/README.md#half-outs-from-the-incline) or **Flat bed · ¼×**. The Front and Back buttons swap labels after a half-out so each label matches the gymnast’s new facing. Pause the example or a replay, drag to any 5 ms tick and try ½× or ¼×. The Follow camera tracks the gymnast throughout the pass and replay.

For the **triple into quad**, hold Front during the run. Jump on the stripe, hold Pike and release Front as the incline loads. Just after two somersaults, tap ½ Twist with your right thumb and lift your left thumb off Pike. Hold Back on the same side as the original Front button. Release Back as the flat bed loads, hold Tuck and open during the fourth somersault.

The percentage on the direction button shows your charge. Both beds keep the full amount through compression and early rebound. It fades on a later release. Only your own presses and the result trigger haptics.

| Left thumb | Right thumb |
| --- | --- |
| Tap Run, then Jump. | Hold Front or Back during the approach or hurdle. Release as the feet load the slope. |
| Hold Tuck, Pike or Layout. Slide between shapes. | Tap ½ Twist once per half turn. |
| Release the shape to open. | Charge and release another flip if you want a rotating dismount. |

The desktop [Double Mini game](../../web/dmt/README.md) uses the same two taps for Run and Jump. In both players the action is triggered on press. Only the second press ends the logical run hold, so the recorded inputs and hurdle solver keep their original timing.

## Share an attempt

Tap **Save run** after a landing or miss, or use the download icon in your own replay. Choose **Save to Files** on the iPhone share sheet. A browser without file sharing downloads the file directly. Save before **Try again**, then attach the [run file](../../web/dmt/README.md#share-an-attempt) and describe the skills you intended to connect.

## Championship arenas

Tap the arena button in the header to choose a venue, change the leotard or open **Badges**. Use any champion's design with any arena. Tap **Run**, then **Jump** to earn a championship badge. Your venue, leotard and badge collection survive a relaunch offline. The Double Mini review app and Tramped Metal each have their own collection.

## Review checks

- Run `npm test` and `npm run test:wasm` from the root for input, pose and replay checks.
- Run `npm run dmt` and `npm run dmt:ios` first, then `node mobile/dmt/check-browser.mjs` with Playwright Core and its Chromium installed. Set `PLAYWRIGHT_PATH` to the module entry file if it is outside this checkout. Set `DMT_SCREENSHOTS` to a directory to save the actual phone and desktop frames.
- Use ⌘U in Xcode to check the two taps, retry, arena and badge persistence, landscape replay and saving a missed attempt with XCUITest.

This is a control and layout prototype. The WebGL canvas has a separate pixel budget on phones. Verify frame pacing, thermals and haptic strength on hardware before choosing between this host and a native Metal renderer.
