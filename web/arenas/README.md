# Championship arenas

Trampoline and Double Mini share one [catalogue](catalog.js). Each preset is a playable interpretation of a particular competition. Event directives and supplier lists guide the apparatus choices. Photographs guide the colours, seating, room structure and presentation. Some photographs show warm-up or rehearsal conditions. The hall dimensions, crowd, flags, graphics and exact colours are artistic estimates. The games generate all textures locally and use their own artwork and Tramped labels.

## What changes with the arena

- **Trampoline** adds a second bed, end platforms, wedge pads, a throw-in mat and segmented floor mats. The live bed keeps its springs and deflection. The finer white weave and red markings move with the mesh. See the [Ultimate trampoline](https://www.eurotramp.com/en/products/ultimate/) and [safety platforms](https://www.eurotramp.com/en/products/safety-platforms-and-safety-mats-universal/details/).
- **Double Mini** uses the event's runway, frame pad and safety mat colours. Its woven incline, penalty bands, green jump cue and scored landing areas stay in place.

The field uses a common layout to keep the athlete in view. Only the active apparatus is simulated. Changing venue preserves the camera choice, replay position, session, physics and scoring.

## World Championships

| Competition | Equipment reference | Visual reference |
| --- | --- | --- |
| [Pamplona 2025](../index.html?arena=pamplona-2025) | [Eurotramp, Gymnova](https://www.gymnastics.sport/asset.php?id=fidb_18856) | [Black drapes, looping red and blue ribbons, pale surrounds](https://www.jujuyalmomento.com/gran-experiencia-mundialista-del-gimnasta-constantino-pedro-casali-n195213) |
| [Birmingham 2023](../index.html?arena=birmingham-2023) | [Eurotramp, Gymnova](https://live.gymnastics.sport/event_detail.php?idevent=16244) | [Square stage lights, blue floor, white mats with red edging](https://www.idman.biz/en/news/gymnastics/7819) |
| [Sofia 2022](../index.html?arena=sofia-2022) | [Eurotramp, Skakun](https://www.gymnastics.sport/site/events/detail.php?id=16462) | [Red seating above blue graphics, light grey carpet](https://www.trampolinepics.com/2022_sofia/) |
| [Baku 2021](../index.html?arena=baku-2021) | [Eurotramp, Skakun Original](https://www.gymnastics.sport/asset.php?id=fidb_10862) | [Dark carpet, orange on violet, multicoloured seats and a yellow landing zone](https://x.com/AzeGymnastics/status/1459826088939511813) |
| [Tokyo 2019](../index.html?arena=tokyo-2019) | [Eurotramp, Spiethway III](https://www.gymnastics.sport/asset.php?id=fidb_7846) | [Timber tiers, white boards, cobalt carpet and white mats](https://www.trampolinepics.com/2019_tokyo/) |
| [St. Petersburg 2018](../index.html?arena=st-petersburg-2018) | [Eurotramp, Acrosport](https://www.gymnastics.sport/asset.php?id=fidb_6420) | [Open bridge and skyline, pale grey carpet and blue surrounds](https://www.thundercountrytrampoline.com/photos.html) |

## European Championships

| Competition | Equipment reference | Visual reference |
| --- | --- | --- |
| [Portimão 2026](../index.html?arena=portimao-2026) | [Eurotramp, Gymnova](https://www.gymnastics.sport/asset.php?id=fidb_21645) | [Coral boards, Portuguese colours, timber walls and blue pads](https://sportnews.az/en/gymnastics/european-championship-azerbaijani-couples-in-the-final-idmanbiz-from-portugal) |
| [Guimarães 2024](../index.html?arena=guimaraes-2024) | [Eurotramp, Gymnova](https://backend.europeangymnastics.com/sites/default/files/paragraph/document/TRA_2024_Cont-Champs_Guimaraes_directives-en_09.02.2024.pdf) | [High windows, timber panelling, navy graphics and a pale blue runway](https://trampolin.dk/johannes-juul-somod-em-2024-elite-tumbling) |
| [Rimini 2022](../index.html?arena=rimini-2022) | [Eurotramp, Skakun](https://www.gymnastics.sport/site/events/detail.php?id=16901) | [Timber trusses, lilac carpet and a lime-to-violet backdrop](https://www.europeangymnastics.com/news/rimini-crowns-new-team-champions) |
| [Sochi 2021](../index.html?arena=sochi-2021) | [Eurotramp, Acrosport, Spieth](https://backend.europeangymnastics.com/sites/default/files/paragraph/document/TRA_2021_Cont-Champs_Sochi_directives_e%2025.01.2021.pdf) | [Mountain panorama, pink and violet swaths, orange seats and blue matting](https://www.vesti.bg/bulgaria/bylgariia-zavoiuva-chetvyrto-miasto-v-evropa-po-skokove-na-batut-6124945) |
| [Baku 2018](../index.html?arena=baku-2018) | [Eurotramp, Skakun](https://www.gymnastics.sport/asset.php?id=fidb_5791) | [Bright seats above a low blue fascia and grey-blue carpet](https://az.trend.az/azerbaijan/society/2887446.html) |
| [Valladolid 2016](../index.html?arena=valladolid-2016) | [Eurotramp, Skakun Original](https://www.gymfed.cz/data/akce/000/342/Work%20Plan%20ECh%20TRA_FINAL-rev.1.pdf) | [Gold steps, purple seating, flags and white boards with burgundy trim](https://www.valladolid.es/en/temas/hacemos/fundacion-municipal-deportes-fmd) |

## Badges

Each championship has one collectible badge. Press and hold Jump for a powered bounce in Trampoline or press Jump on a Double Mini run to earn it. Start the jump in the arena you want to collect. Passive rebounds, demos, replays, the training gym and simply switching arenas do not count. Both games share the collection via local storage on the same origin. If storage is blocked, the collection lasts until you leave the page.

## Checking a build

Run `npm run build:site` to generate the standalone pages and stage them in `dist/` for Vercel. The training gym is the default. The `arena` query accepts a city and year from the table, for example `/dmt/?arena=baku-2021`. The picker updates the current URL and links to the same arena in the other game.

On the hosted site, **Settings → Choose arena** previews the same stills bundled with the iOS app. The poster remembers a venue chosen here or in either game. An explicit `arena` link takes priority. Double Mini picks the touch or keyboard layout from the browser’s primary pointer.

Run `node --test web/arenas.test.js` for catalogue, URL, badge storage, bed and resource disposal checks. With [the optional Chromium renderer](../../README.md#develop) installed, run `node scripts/check-arenas.mjs` after the build. It starts a temporary loopback server and tests the games in WebGL. Set `CHROMIUM_PATH` to use an existing Chromium executable.
