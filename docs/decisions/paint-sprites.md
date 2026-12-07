# paint-sprites decisions

Stream B: in `?painted=1`, moving vehicles and cows are drawn as AI-painted sprites. People, pigeons, night lamps and beams stay 3D. Code: `src/paint/{spriteSheets,paintedActors}.ts`, `scripts/paint/{export_sprites,sprite_atlas}.ts`, the `--grid sprites` mode in `scripts/paint/paint.ts`, the `?sprites=` route and `ctx.paint` in `src/main.ts`, `src/core/systems.ts`, hooks in `src/actors/{render,traffic}.ts`. Tests: `tests/spriteSheets.test.ts`.

## Sheets
- **20 sheets, 18 variants.** One sheet is one kind and one variant: a paint, plus a fixed rider outfit for kinds with riders.
  - The two outfits are `a` = clothSaffron and `b` = clothIndigo.
  - **Two outfits per paint** where riders show: eRickshaw (3 paints × 2 = 6 sheets) and cycleRickshaw (2 sheets).
  - **Scooters:** riders are about 10 px, so each of the 5 paints gets one outfit, alternating a/b (5 sheets).
  - **No riders modelled:** auto (1), cow (2 coats; the two white entries share `cow-0`), bus and camelCart.
  - **Why not 2 outfits for everything:** that would be 25 sheets. Variety at in-game size comes from paint, not from rider cloth.
- **Variant per vehicle:** it comes from the same two random draws that colour its 3D model (`variantFor(kind, paintIdx, clothIdx)`), so a vehicle keeps its paint. The sim's random-number stream is untouched, and normal mode stays byte-identical.
- **Headings.**
  - 16 for small kinds and cows. 32 for bus and camelCart, as two sheets: `-h0` holds the even headings and `-h1` the odd ones, so either half alone already covers every 22.5°.
  - Headings are offset by 9°, so the street grid of the walled city falls exactly on a heading. Main-road lane bearings peak at 76.5° and 166.5°, i.e. a -13.5° grid.
  - Headings at 45° to the grid, such as heading straight at the camera (315°), are up to 11.25° off. That shows as a sliver of side on vehicles that are end-on in 3D.
- **Layout and scale.**
  - Each sheet is 4 × 4 cells of 256 px on 1024². The object's ground point sits on the cell centre, which is a texel corner.
  - Metres per px: 0.024 for small kinds and 0.045 for large ones. The fit test checks every model at every heading stays inside its cell with at least 8 px to spare.
  - mpp is per sheet (one shared mpp would make scooters about 35 px). The atlas stores each cell's own m/px.
- **Lighting:** the sheets use the city controls' time of day (the shot default, morning), not noon, so the sprites match the painted city's light. Plain `ground`-coloured ground, no cast shadows.

## Pipeline
- **Shot route:** `?shot=1&sprites=<sheet>` runs in paint mode with an empty scene (daycycle only, no UI). `__pjPaint.view(1|2)` hides the ground, so the packed-depth view becomes the mask and the edges include roof-over-body lines (edge threshold 0.15 m).
- **Painting:** `paint.ts --grid sprites` uses the illustration prompt + `CITY_PROMPT_SUFFIX` + the sprite line. "No people, no vehicles" is removed from the base prompt, because riders and cows are the subject here.
- **Atlas.**
  - Cells are cut with the render mask dilated by 1 px, cropped to the alpha box plus 2 px, and scaled by 0.5: 0.048 m/px for small kinds and 0.09 for large ones. Even the finest zoom level (0.11 m) never needs more detail than that.
  - Cells are shelf-packed into 1024 px wide with 8 px transparent gutters.
  - Placeholder from the controls: 1024 × 1232, 320 cells, 287 KB.
- **Placeholder stays out of git.** `--source controls` writes to `data/paint/sprites/placeholder/` (git-ignored) and loads only in dev with `?spritesrc=placeholder`. `--source illustration` writes to the committed `data/paint-sprites/`, which the app bundles. `?spritesrc=none` turns sprites off for comparison shots.
- **Partial atlases work.** Sheets with no painting are left out, and those vehicles stay 3D. A missing half of the bus falls back to the nearest painted heading.
- **Fidelity:** edge F1 is scored per cell, inside the mask, against the sheet's own depth edges, and cells under 0.5 are flagged.
  - Control baseline: mean F1 0.76. By kind: bus 0.42, auto 0.62, camelCart 0.67, eRickshaw 0.79, scooter 0.81, cow 0.85, cycleRickshaw 0.91.
  - All 29 baseline flags are bus or auto cells. Their flat roofs and window bands show depth steps with little colour change.
  - So judge painted bus and auto cells against this baseline, not against 0.5 alone.

## Runtime
- **Draw calls:** one `InstancedMesh` over the shared module quad, which also carries the instance attributes (one PaintedActors per page). That's +1 draw call. Box parts of sprite vehicles are hidden (zero-scale matrices, same mesh).
- **Placement:** the quad faces the orthographic camera in view space. Its anchor is snapped to a texel corner of the low-res target, and 1 atlas px equals that cell's m/px.
- **Depth:** one camera-facing plane, pulled from the ground point towards the camera to the nearest edge of the footprint box at the current heading (`depthPull`).
  - Through the ground point itself, the road would hide the front half of the sprite.
  - With a fixed bounding-radius pull, the near-side lamps would vanish behind the sprite.
  - Painted buildings write depth, so sprites pass behind them.
- **Filtering:** the atlas is premultiplied on upload. Mipmaps use `LinearMipmapNearest` with a -0.5 bias: the mip just finer than the view texel, bilinear. The shader un-premultiplies, decodes sRGB itself, and multiplies by `uPjTint`. The tint is the painted layer's own uniform object, passed as `ctx.paint`, so the day grade matches the painted city.
- **Known artefacts:**
  - Sprites don't take live sun shadows; boxes in a tree's shadow go darker, sprites don't.
  - The depth error is up to half the footprint: a person standing right beside a vehicle can sort behind it.

## Proposed DECISIONS.md line
- 2026-12-06 Painted mode draws moving vehicles and cows as FLUX.2-painted sprites (20 sheets of our own box models at 16/32 headings aligned to the -13.5° street grid, one atlas, +1 draw call). People, pigeons and night lights stay 3D, and vehicles without a painted sheet stay boxes.

## People and pigeons (stream W0b, paint-people)
- **Same pipeline, two more kinds.** `SpriteKind = VehicleKind | 'person' | 'pigeon'`. They use the same sheets, the cell-by-cell painting (`paint.ts --grid sprites --single`), `sprite_cells.ts` split/join, the atlas and the sink, so there is still one atlas and one draw call.
- **8 headings, 8 cells.** Both kinds get 8 headings, 45° apart. The offset is 31.5°, so the street grid still falls on a heading. Their sheets hold 8 cells in the top two rows of the 1024² sheet. The other half is rendered as plain ground but never cut or painted (80 paint calls in all, not 160).
  - People are close to symmetric, and pigeons are tiny on screen (about 4 px at level 5), so 16 headings would double the paint bill for nothing visible.
- **People: 8 outfits.** These are picked from `OUTFITS`: a red sari, a turquoise sari, a white kurta-pyjama, a red safa with a white kurta, and four shirt-and-trouser looks (white/blue, saffron/khaki, blue/grey, red/blue).
  - Shirts are 36 of the 50 outfits. A first pick with only 2 shirts put most of the crowd in one mustard-shirt look.
  - Of the 50 outfits, 5/3 map to the saris, 5 to the kurta (it also takes the single-colour shirt-on-trouser combos), 4 to the safa, and 5/10/11/7 to the shirts.
  - Each sheet is `person-<i>` with `look` = its OUTFITS index. `PERSON_LOOKS` holds the painter's words for each one ("Rajasthani person walking, in a red sari").
  - **Mapping.** A walker's `p.look` (any of the 50 outfits) maps to the nearest painted look *of the same dress*: sari, kurta, turban or shirt (`outfitCategory`). Nearest means the smallest RGB distance over legs, torso and head; ties go to the lower index.
  - So a rani-pink sari is painted as the red sari, and a green shirt stays a shirt. It is computed once per walker and is deterministic.
- **Pigeons: 2 poses.** `pigeon-s` has its wings folded and `pigeon-f` has them raised.
  - These sprite-only box models (`PIGEON_MODELS`) add a small head in front. The 3D bird is a bare box with no visible front, and the painter needs one to match the direction words.
  - Box dims are 0.68 × 0.48 × 0.45 m (head and raised wings included).
  - **Runtime.** A bird uses `f` while flying with its wings up (`sin(flap·22) > 0`, the same beat as the 3D wings), and `s` when perched or between beats. If only one pose is in the atlas, that pose is used for both.
  - **Height.** `SpriteSink.put` takes an optional z: the sprite's ground point is the bird's feet at its height (ledge or flight). The depth pull works as before.
- **Box fallback per actor.** People whose look has no sprite in the atlas stay boxes. Pigeons stay boxes only when neither pose is in the atlas. Capacity is vehicles + walkers + birds.
- **Scale.** At FILL 0.75, a person is 0.0092 m/sheet px (0.018 in the atlas) and a pigeon 0.0043 (0.0087). That is far finer than any zoom level, but it gives the painter about 380 px of person per 512 px cell.
  - The placeholder atlas is now 1024 × 2728 (400 cells), about 350 px taller than with vehicles only. If size matters once they're painted, give the atlas a per-kind scale.
- **Control fidelity.** Person cells score low edge F1 (down to 0.11; plain columns have few depth edges), like bus and auto. Judge painted people by eye.
