# Athlete model sources

The athlete uses the [MakeHuman Community MPFB HM08 base mesh](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/src/mpfb/data/3dobjs/base.obj). The OBJ header credits Data Collection AB, Joel Palmius and Jonas Hauquier (2020).

[MPFB license, §C](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/LICENSE.md#c-the-license-for-the-bundled-assets) explicitly dedicates the base mesh and morph targets under [CC0 1.0 Universal](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/LICENSE.ASSETS.md). [CC0 deed](https://creativecommons.org/publicdomain/zero/1.0/). No program code from MPFB was used.

## Head

The live [study head](../face.js) uses cross sections from the fitted HM08 head to form a smooth, blank face. The [curls](../hair.js) follow the scalp. The archived [portrait](../portrait.js), [head sheet](face-card.png), head.obj and eyes.obj are excluded from the studio build.

### Rebuilding the archived head and eyes

Apply the following zero-indexed young adult male morph offsets to each base vertex, linearly weighted. The upstream target labels below are filenames.

- 65% [caucasian-male-young.target.gz](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/src/mpfb/data/targets/macrodetails/caucasian-male-young.target.gz)
- 20% [african-male-young.target.gz](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/src/mpfb/data/targets/macrodetails/african-male-young.target.gz)
- 15% [asian-male-young.target.gz](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/src/mpfb/data/targets/macrodetails/asian-male-young.target.gz)

Retain body faces that reach a Y coordinate of at least 6.85 decimeters, reindex vertices and UVs and export as head.obj. The lower neck is open for blending with a separate torso. Eye helpers share that space in eyes.obj. The anatomy faces +Z, with Y up. Both OBJ files use decimeters.

## Torso, arms and hands

[body.json](body.json) uses the same HM08 body and identity as the face. The [fitting script](../../scripts/fit-athlete.py) applies the athletic build, pectoral, back, upper arm, deltoid and forearm targets, then adapts the existing arm and finger geometry to the character card. The joint locations and influence weights come from MakeHuman’s game engine rig. The body is cut off inside the waistband. Geometry hidden by the trousers and socks is omitted.

[body.js](../body.js) subdivides the fitted quads and uses dual quaternions to skin the upper body. The weights move it with the same joints as the earlier pose editor. [trousers.js](../trousers.js) contains the custom lower-body garments and sock geometry. [leotard.js](../leotard.js) uses the torso surface and stores editable pattern and color parameters separately. [textile.js](../textile.js) takes surface detail from fixed regions of the [character card](../../design/concepts/character-card.png). These coordinates stay attached to the character as the camera moves.

These reference images were created for Tramped with the built-in imagegen tool. The [reference prompts](../../design/concepts/prompts.md) include each input image. The MakeHuman asset license applies to the upstream MakeHuman assets.

### Rebuilding the fitted mesh

The fitted mesh is checked in and works offline. The upstream files are needed only to change the source fit. Download the raw files below into one directory, keeping just each filename, and run `python3 scripts/fit-athlete.py /path/to/that/directory` followed by `npm run build`. The fitting script uses Python’s standard library. Each source is pinned to the same MPFB revision as the head.

- [3dobjs/base.obj](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/src/mpfb/data/3dobjs/base.obj)
- [rigs/standard/rig.game_engine.json](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/src/mpfb/data/rigs/standard/rig.game_engine.json)
- [rigs/standard/weights.game_engine.json](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/src/mpfb/data/rigs/standard/weights.game_engine.json)
- [targets/macrodetails/african-male-young.target.gz](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/src/mpfb/data/targets/macrodetails/african-male-young.target.gz)
- [targets/macrodetails/asian-male-young.target.gz](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/src/mpfb/data/targets/macrodetails/asian-male-young.target.gz)
- [targets/macrodetails/caucasian-male-young.target.gz](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/src/mpfb/data/targets/macrodetails/caucasian-male-young.target.gz)
- [targets/macrodetails/universal-male-young-maxmuscle-averageweight.target.gz](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/src/mpfb/data/targets/macrodetails/universal-male-young-maxmuscle-averageweight.target.gz)
- [targets/arms/l-lowerarm-muscle-incr.target.gz](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/src/mpfb/data/targets/arms/l-lowerarm-muscle-incr.target.gz)
- [targets/arms/l-upperarm-muscle-incr.target.gz](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/src/mpfb/data/targets/arms/l-upperarm-muscle-incr.target.gz)
- [targets/arms/l-upperarm-shoulder-muscle-incr.target.gz](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/src/mpfb/data/targets/arms/l-upperarm-shoulder-muscle-incr.target.gz)
- [targets/arms/r-lowerarm-muscle-incr.target.gz](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/src/mpfb/data/targets/arms/r-lowerarm-muscle-incr.target.gz)
- [targets/arms/r-upperarm-muscle-incr.target.gz](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/src/mpfb/data/targets/arms/r-upperarm-muscle-incr.target.gz)
- [targets/arms/r-upperarm-shoulder-muscle-incr.target.gz](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/src/mpfb/data/targets/arms/r-upperarm-shoulder-muscle-incr.target.gz)
- [targets/torso/torso-muscle-dorsi-incr.target.gz](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/src/mpfb/data/targets/torso/torso-muscle-dorsi-incr.target.gz)
- [targets/torso/torso-muscle-pectoral-incr.target.gz](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/src/mpfb/data/targets/torso/torso-muscle-pectoral-incr.target.gz)

## Female pelvis and upper thighs

[pelvis.json](pelvis.json) uses the waist and thigh loops of the same HM08 body. The [fitting script](../../scripts/fit-pelvis.py) locates the hip socket in the game engine rig, keeps the thigh weights and subdivides 297 quads twice. Each half shares its lower boundary with the first 80 vertices of the matching leg. The [runtime fit](../../web/visuals/pelvis.js) blends the centre across both hip rotations so the suit stays closed during a stride.

To regenerate the fit, save `base.obj`, `rig.game_engine.json` and `weights.game_engine.json` from the pinned links above alongside these four adult morph targets. Keep the original filenames.

- 65% [caucasian-female-young.target.gz](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/src/mpfb/data/targets/macrodetails/caucasian-female-young.target.gz)
- 20% [african-female-young.target.gz](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/src/mpfb/data/targets/macrodetails/african-female-young.target.gz)
- 15% [asian-female-young.target.gz](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/src/mpfb/data/targets/macrodetails/asian-female-young.target.gz)
- 92% [universal-female-young-maxmuscle-averageweight.target.gz](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/src/mpfb/data/targets/macrodetails/universal-female-young-maxmuscle-averageweight.target.gz)

Run `python3 scripts/fit-pelvis.py /path/to/that/directory` and then `npm run bake` to update the fitted mesh, light studies and texture registration. Normal builds use the checked-in files offline.
