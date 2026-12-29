# Momentum Human Rig v1.2.2

**Modified for Tramped.** Both gymnasts derive from the 73,639-vertex MHR
LOD0 mesh. We selected and shaped two adult builds, retargeted the mesh to
the existing game rig and replaced the skin binding. We removed the facial
features and eyes, added full competition clothing and custom hair, assigned
surface colours, sampled the light field and compressed the resulting data.
Neither gymnast uses a portrait texture.

## Upstream credit

Copyright (c) Meta Platforms, Inc. and affiliates.
Aaron Ferguson et al., [MHR: Momentum Human Rig](https://arxiv.org/abs/2511.15586)
(2025). See the [upstream author list](https://github.com/facebookresearch/MHR/blob/v1.2.2/README.md#citation)
and [asset license confirmation](https://github.com/facebookresearch/MHR/issues/62#issuecomment-4669907228).

## Source files

[Meta's v1.2.2 release](https://github.com/facebookresearch/MHR/releases/tag/v1.2.2)
of 26 November 2026 provides the shared rig and the LOD0 mesh.
These are GitHub's [published SHA-256 digests](https://github.com/facebookresearch/MHR/releases/expanded_assets/v1.2.2)
of the upstream files, before extraction or modification.

- [mhr-assets-v1-common.zip](https://github.com/facebookresearch/MHR/releases/download/v1.2.2/mhr-assets-v1-common.zip) contains `rig.npz` and `LICENSE.txt`.
  `e8fa874ccdaa12a87ee830d5aac84581c68bde6dceb919836d75c39671c05724`
- [mhr-assets-v1-lod0.zip](https://github.com/facebookresearch/MHR/releases/download/v1.2.2/mhr-assets-v1-lod0.zip) contains `lod0.npz` and `LICENSE.txt`.
  `9fb40c41bb2a629c670c2133bde36341546ee37a08ed0128ea2cbe3eb8fb9183`
- [mhr-assets-v1.json](https://github.com/facebookresearch/MHR/releases/download/v1.2.2/mhr-assets-v1.json) is the release manifest.
  `b937a5e5b5b0ba3775fd82b844b06fe317bdd9e8238a29b6cab05bd35cdfa22a`
- [assets.zip](https://github.com/facebookresearch/MHR/releases/download/v1.2.2/assets.zip) is the original archive Meta converted into the NPZ bundles.
  `e4f4f205cd87c0fa106577ba1de4fc763e4eb197c924461d2ef7e6944e9d6b94`

## Redistribution

The upstream assets are licensed under [Apache-2.0](LICENSE.txt). Include
the full license with each distribution, including standalone builds.
Each modified file must carry a prominent notice that it was changed.
Preserve applicable copyright, patent, trademark and attribution notices in
distributed source. Include readable copies of applicable upstream `NOTICE`
attributions if supplied. Meta's [release check](https://github.com/facebookresearch/MHR/blob/v1.2.2/scripts/check_release_assets.py#L101-L111)
confirms that these NPZ bundles carry the original license and no separate
`NOTICE` file.
