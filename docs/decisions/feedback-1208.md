# Feedback 2026-12-08 (branch feedback-1208)

## Reversed vehicles
- **Cause 1, lane data (fixed):** lane points are decimetre-rounded. 15 segments of 0.1-0.2 m pointed backwards, and any vehicle crossing one flipped for a frame. `LaneGraph.dir` now measures each segment over a chord of at least 0.6 m. The city now has 0 reversing segments (was 15 of 50,027). On top of that, the sim eases the heading (half way per 50 ms substep), so a kink never snaps a vehicle round.
- **Cause 2, painted cells (worked around):** checked by eye with a heading arrow on every atlas cell. FLUX.2 painted the front where the back should be, almost always for headings driving away from the rot-0 camera (north / north-west). `src/paint/spriteFixes.ts` lists these cells, and `headingTable` skips them, so a vehicle at that heading shows the nearest correct cell (at most ~45 degrees off, never reversed).

### Repaint list (paid, single run after a fal.ai top-up)
| Variant | Headings k (deg) |
| --- | --- |
| auto-0 | 4-7 (99, 121.5, 144, 166.5) |
| eRickshaw-0a, 0b, 1a, 1b, 2a, 2b | 4-7 |
| scooter-0, scooter-3, scooter-4 | 4, 5 |
| scooter-1, scooter-2 | 4 |
| bus-0 | 7-16 (87.75 ... 189) |
| cow-0, cow-2 | 6 (144) |

That's 24 + 8 + 10 + 2 = 44 cells, about $0.6 at the sprite rate. Add "seen from behind, rear of the vehicle towards the viewer" to the prompt for these headings. After the repaint, delete the entries from `REVERSED_CELLS`.

Clean: cycleRickshaw-0a/0b, camelCart-0.

## Painted spill beyond the boundary
- The clip unions the boundary at heights 0, 15, 30 and 45 m, so tall painted buildings at the back edge aren't cut off. The full-screen underlay also drew that raised band wherever no 3D geometry covered it. The result was a strip of painted backdrop (the cell staircase) up to ~39 m above the north-west and north-east edges, against the sky.
- Fix: beyond the ground-level outline, the canvas alpha drops to 0.65. The static city still samples it (> 0.5); the underlay discards it (< 0.8). Painted tops still show over 3D geometry, never over the sky. Inside the city the underlay is unchanged, so it still fills chunks that haven't streamed in yet.

## More pigeons and birds
- New system `roosts` (`src/actors/roosts.ts`, 1 draw call). 5% of the >= 2-storey roofs (>= 30 m², not kiosks) hold a flock of 4-10 pigeons on their **street-front parapet**. Fronts are never hidden by a taller neighbour sharing the wall; the first try (any edge) put most flocks out of sight. A roof whose centre lies inside another building's footprint (OSM parts inside a haveli court) is skipped.
- The nearest 28 flocks to the view are simulated. Each is the Hawa Mahal `Flock` logic, now generalised to any perch list (`FlockSite`). Flocks take off now and then (mean 150 s by day, 4x livelier at dusk, never at night), circle their roof and land. A click within 25 m scares one. Take-offs within 120 m of the view emit `pigeonsBurst`, so the existing flutter sound plays.
- Black kites (cheels) soar high (35-70 m) in slow circles around the view: 4 by day, 9 at dusk, none at night.
- True to scale, a pigeon is one texel at the default zoom and vanishes, so birds draw at least 3 texels long and cheels 7 texels across (the kites already do this). They're hidden when a texel is coarser than 1 m.
- Painted mode draws them as boxes until the pigeon sprites are painted. After that, route them through `sharedSprites()` like the kites.

## Paint, 2026-12-09 ($0.91)
- **Vehicle repaint (48 cells, $0.29):** single cells with a new prompt line for headings driving away ("we see it from behind, its rear end faces the viewer, the windscreen and headlights are hidden", `facesAway()` in `scripts/paint/sprite_cells.ts`). Auto, every e-rickshaw, scooter, and bus k8-k16 now show the rear. Two e-rickshaw rear views came back with a yellowish roof (direction right, colour drifted). Both cows' k6 came back as a box and stays skipped. Originals: `data/paint/sprites/backup-reversed-20261209/`.
- **People and pigeons (80 cells, $0.48):** all 8 outfits and both pigeon poses are now painted, so walkers, kite flyers and every pigeon (Hawa Mahal and the rooftop roosts, via `birdSprites()`) draw as painted sprites. The people were left out of the rear-view prompt: their walking-away headings (k1-k3) show the front and are skipped (`REVERSED_CELLS`). A repaint of those 24 cells with the rear prompt is about $0.14.
- **City 2x (48 cells, $0.14):** the last cells with only a plain 2x enlargement are now ESRGAN upscales. `hires.ts` no longer re-splits on a dry run, and it recycles the browser page every 50 cells (the single page crashed).
- **Bug found on the way:** kite flyers drawn as painted sprites skipped their kite's colour, so every kite was red. Fixed in `kites.ts`.
