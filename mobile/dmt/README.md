# Double Mini on iPhone

This review app runs the Double Mini pass offline inside an iOS WebKit view. It uses the browser game's athlete, renderer, saved transitions, input clock and physics. A small native host handles orientation and tap feedback. The app has its own bundle ID and does not replace Tramped on iPhone.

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
2. About 3.8 seconds in, tap the same button, now **Jump**, as the cursor enters the green band. An early tap or a missed window still counts.
3. For a straight pass, tap **Lift** in the first flight to power the flat bed. Leave the other buttons alone and aim for Zone A.

**Watch pass** shows a double front pike with a half twist and a straight dismount. Pause the example or a replay, drag to any 5 ms tick and try ½× or ¼×. The camera button cycles Follow, Side and High.

| Left thumb | Right thumb |
| --- | --- |
| Tap Run, then Jump. | Hold Front or Back during the approach or hurdle. Release as the feet load the slope. |
| Hold Tuck, Pike or Layout. Slide between shapes. | Tap ½ Twist once per half turn. |
| Release the shape to open. Tap Lift before the next bed contact. | Charge and release another flip if you want a rotating dismount. |

The desktop [Double Mini game](../../web/dmt/README.md) uses the same Run, Jump and Lift sequence. In both players the action is triggered on press. Only the second press ends the logical run hold, so the recorded inputs and hurdle solver keep their original timing.

## Championship arenas

Tap the arena button in the header to choose a venue, change the leotard or open **Badges**. Use any champion's design with any arena. Tap **Run**, then **Jump** to earn a championship badge. Your venue, leotard and badge collection survive a relaunch offline. The Double Mini review app and Tramped Metal each have their own collection.

## Review checks

- Run `npm test` and `npm run test:wasm` from the root for input, pose and replay checks.
- Run `npm run dmt` and `npm run dmt:ios` first, then `node mobile/dmt/check-browser.mjs` with Playwright Core and its Chromium installed. Set `PLAYWRIGHT_PATH` to the module entry file if it is outside this checkout. Set `DMT_SCREENSHOTS` to a directory to save the actual phone and desktop frames.
- Use ⌘U in Xcode to check the two taps, retry and landscape replay with XCUITest.

This is a control and layout prototype. The WebGL canvas has a separate pixel budget on phones. Verify frame pacing, thermals and haptic strength on hardware before choosing between this host and a native Metal renderer.
