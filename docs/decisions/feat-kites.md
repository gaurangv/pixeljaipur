# feat-kites decisions

Rooftop kite flyers: people on flat roofs flying paper kites (patang), every winter afternoon and all day on Makar Sankranti. Code: `src/actors/kites.ts` (System `kites`, registered in its own block of `src/core/register.ts`), the kite sprite model and `KITE` shape in `src/actors/render.ts`, the `kite` sprite kind in `src/paint/spriteSheets.ts`, shared sprite slots in `src/paint/paintedActors.ts`, the kite names and prompt in `scripts/paint/paint.ts`, palette section "Kites (feat-kites)". Tests: `tests/kites.test.ts`, `tests/spriteSheets.test.ts`.

## Who flies
- **Roofs.** Flat roofs (all generated roofs are flat terraces) with at least 2 storeys and 40 m² of terrace (outer ring minus courtyards). Temples (`type 'temple'` or a `faith`), kiosks and buildings with an OSM `name` are skipped. Landmark plots have no buildings already.
- **Seeded hash.** Each roof has a hash in 0..1 from the seed and its id. A roof flies when its hash is under the current density, so the same roofs always go up first and more join as the density rises. Selection is pure and deterministic (`selectFlyers`).
- **Big roofs** (bazaar rows, havelis) get one chance per 150 m², up to 6, each at its own stretch of the long axis, at least 5 m apart.
- **Standing spot.** Near the roof centre, then stepping along the long axis: at least 1.2 m inside the parapet, clear of the stair room (2.6 m), tanks (1.3 m) and dishes (1.2 m), using `describeRoof` with the world seed so it matches what's drawn. Roofs with no clear spot are skipped (about 15% of picks).
- **Kids.** 35% of flyers have a kid (0.72 scale) next to them holding the spool (a small `kiteSpool` box). The kid has no kite of their own.
- **Streaming.** Flyers are picked per chunk on load (full detail only; far chunks have no roofs drawn) and dropped on unload. At most 250 kites at once: the nearest roofs to the view, re-picked when the view moves 64 m.

## When
- **Ordinary days:** 08:00-18:30 IST. 30% of the peak in the morning, 35% from midday, rising to the peak from 14:00 to 16:00, fading out from 17:45 to 18:30. Peak share 5% of candidate roofs.
- **Makar Sankranti (13-15 January):** from sunrise to sunset (sun altitude above 0, ramped over 3°), 55% of the festival peak in the morning, building to 100% by 15:30. Peak share 25% on the 14th, 60% of that on the 13th, 75% on the 15th. The shot default (`2026-01-14T07:50`) is Sankranti morning, so default screenshots now show kites.
- **Rain** above 0.3 (drizzle or rain): all kites down, flyers inside. Read from the `weather` event; in init the forced `?weather=` preset is recomputed the same way, because the weather system emits it before this system exists.
- **Night:** none (the ordinary window ends at 18:30; the festival ends at sunset).
- **Why 5% / 25% and not the planned 3% / 15%.** At 3% the default Badi Chaupar view (an open square, few roofs) showed no kites on an ordinary afternoon; at 15% the festival view showed two. After the placement losses, 25% gives a full sky at level 0-1 and a handful of kites in a level-3 view. The cap keeps the cost fixed.

## Look
- **Flyers:** 4 instanced boxes: the street walkers' legs, torso and head in a seeded outfit from `OUTFITS`, plus a raised arm towards the kite (2 m hand height). They face downwind.
- **Kites:** one shared module-level geometry: a diamond (a square on its corner) in two shades on alternate quadrants inside a dark rim, with a dark spine. Shades are vertex colours times the instance colour (6 palette colours). Instanced, camera-facing: each frame the matrix is built from the camera basis, rolled in its plane.
  - **Size.** Half-diagonal 2 m at levels 3 and finer (12 texels across at level 3; a real patang is about 0.5 m, under 2 texels). Zoomed out, pixel kites grow to keep a 6-texel half-diagonal, so they still read as kites and not specks.
  - **Lighting.** Toon, lit like a flat roof: the normals are local (0, cos 30°, sin 30°), which the camera-facing matrix maps to world up. Lit from the camera side they would go dark whenever the sun is behind the view.
- **Flight:** 22-40 m downwind and 20-45 m above the roof (a little further and higher in stronger wind). Crosswind sway of 3-7 m over 7-13 s, a lazy loop of 1-2.5 m, a sharp dive of up to 10 m every 25-60 s, and roll from the crosswind speed (limited to ±0.45 rad).
  - **Wind:** the `weather` event's direction (blowing from, clockwise from north). Without one, a light westerly (from 270°, 3 m/s): kites fly east.
- **Strings and tails:** one `LineSegments` with vertex colours. Each string runs from the hand to the kite's bottom corner in 3 segments, sagging 6% of its length at the middle (`kiteString`). Each pixel kite has a 3-segment paper tail (white; red on a white kite) hanging below, flicking with time.
- **Draw calls:** +3 while any kite is up (flyers, kites, strings), 0 otherwise (the group is hidden). No per-chunk geometry.
- **Motion and time.** The kite clock starts at the world clock (seconds of the day) and adds real time while animating, so a fast-running world clock doesn't whirl the kites. Shot mode: positions come from the clock only, and `animating()` stays false. Reduced motion: static kites.

## Painted mode
- **One sprite mesh.** `PaintedActors` now has slot ranges: traffic's own (as before) plus 600 shared slots after them (`sharedSprites()`). Each range has its own begin/put/end; unused slots below the drawn count are blanked to zero size. Kites and flyers use the shared range, so there is still one sprite draw call. Traffic is registered before kites, so the sink exists when kites initialise.
- **Flyers** use the painted person sprite of their outfit (`personLookFor`), at roof height (`put(..., z)`), when the atlas has it; otherwise boxes. Kids use the same adult-sized sprite.
- **Kite sprite kind:** 6 colours × 2 poses (`flat`, `bank` rolled 0.4 rad, top leaning left), ids `kite-<colour><f|b>`. Camera-facing, so 1 "heading" per variant: one cell per sheet, top left, drawn at `KITE_FACING_DEG` = 315° (towards the rot-0 camera). That is 12 sheets, 12 cells and 12 paint calls with `--single`.
  - **Box model** (`kiteModel`): the diamond as 22 rows of thin boxes facing the camera, a spar of thin boxes along the kite's axis, and a 3-piece zig-zag tail. Heights are divided by cos 30° so they show the same screen size as the runtime quad. The ground point is near the tail end; the kite's centre sits `KITE_CENTRE_H` above it. 0.026 m/sheet px.
  - **Runtime:** the `bank` sprite when roll > 0.25 (one lean direction only; there's no mirrored cell), else `flat`. A painted kite hides its quad and its pixel tail; the string still goes to its bottom corner.
- **Prompt:** "paper kite (patang), diamond shaped, <colour>, with a small tail" (plus "tilted to one side as it banks" for `bank`). The single-cell prompt for kites says "facing the viewer, on a plain flat sand-coloured background" instead of the direction words.
- **Placeholder check** (`?painted=1&spritesrc=placeholder`): the control kites and person sprites sit on the roofs and in the sky where the pixel ones do, and strings meet them.

## Known gaps
- Kites don't fight (no cut strings), and there's no sound.
- The pixel kites stay 6+ texels at levels 0 to -1, which reads more like map markers than real-size kites. That's on purpose.
- Flyers can stand behind a stair room or a taller neighbour and be hidden, leaving only the string to show where they are.
- Pre-existing, not from this branch: `weather=rain` at level 1 renders as flat grey fog with outlines only (the same with kites turned off).
