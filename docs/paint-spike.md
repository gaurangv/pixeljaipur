# AI-painted Jaipur: spike handoff

Status 2026-11-28, branch `paint-spike` (not merged, not pushed). Plan agreed with the user: a hybrid map. The AI-painted city is the base layer, and our live three.js traffic, people, night lights and sun shadows are drawn on top in the same projection. Painted mode uses one rotation (rot 0); the pixel mode stays as a toggle. The plan also lives at `~/.claude/plans/mutable-chasing-peacock-of-c8057b1a-....md`.

## User decisions
- **Style:** try 3 on the same patches and show a comparison before choosing: (1) painterly gouache/watercolour, like Isometric NYC; (2) crisp illustration, like isometric-mumbai; (3) HD pixel art, eBoy-like.
- **Compute:** the hosted API is **fal.ai** only. The user puts `FAL_KEY=...` in `.env` (git-ignored). Never print or commit the key.
- **Combine:** hybrid overlay. Paint in soft daylight; time of day comes from a live colour grade plus overlays.
- **Rotations:** one (rot 0).
- **Spend:** ask before each paid batch, with an estimate. The spike is about $2–3.

## Done (commit 5d36c64)
- **`?paint=1` shot mode** (`src/main.ts`):
  - Only the daycycle system runs (no traffic, people or pigeons).
  - No pins, UI, credits or outline.
  - `&shadows=0` drops cast shadows.
  - `window.__pjPaint.view(0|1|2)` switches between colour, packed depth and edges.
- **`PixelPass.setView()`** (`src/render/pixelPass.ts`): mode 1 packs depth into RGB (24 bit); mode 2 draws black depth-jump lines on white.
- **`scripts/paint/export_controls.ts`** with `scripts/paint/patches.ts` covers 3 patches (hawa, palace, gate), each 1024² at 0.33 m/px. Per patch it writes `-colour`, `-colour-noshadow`, `-depth` and `-edges` PNGs into `data/paint/spike/controls/` (git-ignored). Run: `npx tsx scripts/paint/export_controls.ts`. The output has been checked and looks good.

## Spike results (2026-12-05, ~$0.68 spent)
- `scripts/paint/{fal,styles,paint,fidelity,compare}.ts` are done. fal sync HTTP accepts data-URI image inputs, so no upload step is needed.
- **FLUX.2 edit (`fal-ai/flux-2/edit`, ~$0.024/image) is the clear winner.**
  - It restyles convincingly and keeps the geometry.
  - Edge F1 is 0.64–0.84, higher than our own render's baseline (0.52–0.72), because it paints outlines along the real silhouettes.
  - The base prompt needs "keep cream and white buildings cream and white", or the palace wing turns pink.
- **Nano Banana edit:** returns a near-copy of the render, even with a strong restyle lead. Dropped.
- **Kontext Pro:** ignores the layout and invents a new town (F1 0.39). Dropped after the smoke test.
- **Styles on FLUX.2:** gouache and crisp illustration both read well. "HD pixel" comes out as a crisp miniature-model look, not real pixel art; it would need a pixelate/quantise post-pass if chosen.
- Comparison page (private artifact): https://claude.ai/artifact/7oviA5qmspfmXcFcntBto7. Waiting on the user to pick a style.

## Round 2 results (2026-12-05, $0.40; spike total ~$1.08)
FLUX.2 only. The same comparison page now has a "seams" tab, an in-app-size viewer and pixel-pass columns.

**Seam test:** 2×2 tiles of 1024 px around Hawa Mahal, overlapping by 256 px (`TILES` in `patches.ts`; `stitch.ts`).
- The tile maths is pixel-exact: our render's mosaic has a seam score of 0.0.
- **Plain tiles, same seed, painted independently, agree well.** The tone difference (16 px block averages) is about 12/255 for every style. With the 256 px linear feather, the gouache mosaic shows no visible seam. The raw per-pixel difference (~20) is mostly brush texture.
- **The style anchor is a failure.** Passing tile 1's painting as a second image (`flux2-anchor`) made FLUX.2 copy its *content*: the City Palace and Jantar Mantar appear twice. Tone 34, F1 down to 0.52. Don't use reference images of other areas.

**Pixel pass** (`pixelate.ts`: palette from `palette.ts` + 4×4 Bayer, at 1× and 2×):
- Edge F1 is kept (0.64–0.85).
- At in-app size it reads as pixel art, but the dither is too noisy. The scene palette also lacks the pale sand tones, so the ground darkens.
- If HD pixel is chosen: lower the dither strength (~6) and add a few ground/sand colours, or quantise to a palette taken from the painting itself.

**In-app size:** at zoom level 3, one painted pixel at 0.33 m/px = one texel = 3 CSS px. Gouache then looks soft and fine detail turns to mush.
- **Recommendation:** paint at 2× resolution (0.165 m/px, same 1024 px tiles), so levels 3–4 get one painted pixel per 1.5 CSS px.
- Levels ≤ 2 can use the downsampled tiles (a mip pyramid), and levels 5–6 fall back to the 3D render or keep the 2× tiles.

**Cost estimate for the whole walled city** (~7 km² plus margin, rot 0):
- One 1024 px tile at a 768 px step covers ~253 × 506 m of ground, so 0.128 km².
- At 0.33 m/px: ~80 tiles ≈ $2.
- At 0.165 m/px: ~320 tiles ≈ $8.

1. **`scripts/paint/paint.ts`**: calls fal over sync HTTP. Read `FAL_KEY` from `.env` and cache results in `data/paint/spike/<style>/<model>/<patch>.png`. Candidate models, verified 2026-11-28:
   - `POST https://fal.run/<model-id>` with headers `Authorization: Key $FAL_KEY` and JSON body = the model input. The response is `images[0].url`. Data URIs are said to work for image inputs; test this first.
   - `fal-ai/flux-pro/kontext` ($0.04/image): `prompt`, `image_url`, `seed`, `guidance_scale` (3.5), `output_format: "png"`, `aspect_ratio: "1:1"`.
   - `fal-ai/flux-general` ($0.075/MP): FLUX dev with `controlnet_unions: [{path, controls: [{control_image_url, control_mode: "depth"|"canny", conditioning_scale}]}]`, `image_size: {width: 1024, height: 1024}`, `num_inference_steps`, `seed`. It needs a ControlNet-union weights URL for `path` (for example the Shakker-Labs FLUX.1-dev-ControlNet-Union-Pro weights on Hugging Face); check this.
   - Cheaper and newer models to try: `fal-ai/flux-2/edit` ($0.012/MP), `blackforestlabs/flux-3/edit-image` ($0.048), `fal-ai/nano-banana/edit` ($0.04). Check their schemas at `https://fal.ai/models/<id>/llms.txt`.
2. **`scripts/paint/styles.ts`**: the 3 prompt presets (Pink City palette, lime-white borders, jharokhas, warm light; keep every building's shape and position).
3. **`scripts/paint/fidelity.ts`**: edge overlap between each painted image and `-edges.png`, done in a Playwright page canvas because the project has no image library.
4. **Comparison page**: a private Artifact with controls and styles × models side by side, a slider against the control, and an alignment overlay. The user then picks the style and model.
5. After that, as in the plan: the tiling pipeline, then runtime painted mode (tile layer, depth-only occluders, shadow multiply, grade, lights), then polish. Add a DECISIONS.md line (this reverses "hand-built, not AI tiles").

## Open items from the landmark round (master)
- **Missing wall:** about 6 km of the south and east wall isn't in OSM and would need tracing by hand.
- **Gates:** no labels or info cards yet.
- **Diwan-i-Aam:** still a generic building.
- **Minimap:** a stray view box at level -4.

## Tiling pipeline (2026-12-05)
- **Style picked: crisp illustration** (`illustration` preset), on FLUX.2 edit with one seed (4404) for every tile.
- **Grid** (`scripts/paint/grid.ts`): rot 0, 1024 px tiles at 0.165 m/px, 768 px apart (256 px overlap), laid out in screen space with whole-texel centres. Tiles kept where they touch the wall ring from `data/build/walled/index.json` padded by 60 m (+50 m height at the top). **368 tiles**, mosaic 21760 × 13312 px, ~$8.83. Tests: `tests/paintGrid.test.ts`.
- **Commands** (all output git-ignored under `data/paint/city/`):
  - `npx tsx scripts/paint/export_controls.ts --grid city [--pilot|--tiles ..] --gpu`: colour-noshadow + edges per tile, resumable. All 368 exported; GPU renders stitch with seam 0.0.
  - `npx tsx scripts/paint/paint.ts --grid city [--pilot|--tiles ..] [--limit N] [--redo ids] [--seed-override id=seed] [--yes]`: dry run unless `--yes`; running total in `spend.json`.
  - `npx tsx scripts/paint/pyramid.ts [--source illustration|controls] [--pilot|--tiles ..]`: feathered 512 px WebP cells, levels halving from 0.165 m/px, `pyramid/manifest.json`, `seams.json` (worst first), `fidelity.json` (F1 < 0.55 flagged), `mosaic.png` for small selections.
- **Pilot** (3×3 around Badi Chaupar, r7..9 c11..13, $0.22): geometry kept (mean F1 0.62), no hard seams, but tone 18.5 vs ~12 in the spike. Two colour mistakes: r8c12 paints the cream palace wing pink; r8c13/r9c13 bleach a pink block white. Low F1 on r7c12/r7c13 is added palace facade detail, not misplacement. Review page: https://claude.ai/artifact/PdWokwv51NbQjexJoQsriq
- **Next:** repaint r8c12, r8c13, r9c13 with new seeds and a "keep colours, even exposure" prompt line (~$0.07), then the remaining 359 tiles (~$8.62) in batches. Raw paintings are the paid asset: back up `data/paint/city/` outside the repo.

## Full-city run (2026-12-06)
- **Painted:** 317 of 368 grid tiles, crisp illustration on FLUX.2 edit, seed 5505, `CITY_PROMPT_SUFFIX`. City spend ~$9.06 (batches, pilot repaint, failed edge test $0.10, 35 flagged repaints $0.84, water redo $0.10).
- **Backdrop:** edge tiles invent scenery in the empty backdrop. Fixes: a coverage mask per tile (`-mask.png`, from the packed-depth view) so painted backdrop is transparent; tiles under 15 % city coverage are not painted (`scripts/paint/coverage.ts`, 51 tiles); a white-backdrop input was tried and was worse (the model painted a free-standing diorama).
- **Large flat areas** (the Talkatora tank) also invite invention: the tank tiles got `--prompt-extra` "calm green water, no buildings". Edge F1 is meaningless there (no edges), so they were judged by eye.
- **Final scores:** tone ~16, mean edge F1 ~0.66 inside the mask. Weakest: top and bottom edge rows.
- **Output:** `data/paint-pyramid/illustration/` (committed, ~63 MB, 1090 cells). Raw paintings and controls stay git-ignored in `data/paint/city/` (back them up).
- **Sprites (vehicles, cows):** the pipeline is built (`export_sprites.ts`, `paint.ts --grid sprites`, `sprite_atlas.ts`, `src/paint/paintedActors.ts`), but the style test failed: on a sheet of 16 box-model autos the model invented a city and recoloured the autos. No atlas is committed, so traffic stays 3D. Next phase: paint per vehicle, tightly cropped, or better source models.
