# p3-generator (Generator v2 + rule-based heights)

- **Where the rules live.** `src/world/blockTypes.ts` (pure, `tests/generatorV2.test.ts`) decides a
  footprint's block type (`kiosk | house | haveli | temple`) and its storeys. `describeShopHouse`
  calls it and records `type`, `courtyard` and `faith` on the spec; the extra parts are built by
  new files `src/world/haveli.ts` and `src/world/shrine.ts`, called from the end of
  `buildShopHouses` (near detail only). The bazaar facade code in `shopHouse.ts` is untouched
  (p3-bazaars owns it). Every new rule draws from its own seeded stream (`v2:<id>`,
  `levels:<id>`, `shrine:<id>`); the one v1 storey draw is still consumed, so bays, jharokhas,
  shades and chhatris of existing buildings did not reshuffle.
- **Havelis.** No existing hole, area >= 300 m², depth (short side of the minimum-area bounding
  rectangle) >= 14 m, fill (area / that rectangle) >= 0.7, then 80 % by seed. The courtyard is a
  rectangle aligned with the footprint, centred, with a ring of rooms 4.5-8 m deep (30 % of the
  depth), at most 1.8:1, and must sit 2.5 m clear of the outline (sampled, shrunk up to 3 times,
  else no haveli). It is added to `spec.rings` as a clockwise hole: the wall extrusion cuts it,
  `onRoof()` keeps tanks / stair rooms / dishes out of it, parapets now run round every ring, and
  `onFace()` on its edges faces into the court. Inside: paved floor, tulsi planter, lime-washed
  colonnade with dark arches, a chhajja and a window row per upper floor. Street front: a gateway
  (dark arch in a lime-white frame, canopy, step) in the middle of the longest front; havelis off
  the bazaars lose the shop arcade. City: 304 havelis of ~34.9k buildings.
- **Temple-front shrines.** OSM buildings with `amenity=place_of_worship` or a religious
  `building=*` value are always temples: `build_slice.py` `worship_tags()` copies the religion
  ("yes" if none) into a new `worship` property (only 4 in the current download: the Overpass query
  fetches building ways, not worship nodes). Elsewhere 1.2 % by seed of street-front, non-bazaar
  buildings of 30-220 m² (88 in the city). A shrine front is lime-washed (`genTempleWash`), has no
  shop arcade, a sindoor-framed doorway with a marigold toran and a step, and on the roof just
  behind the front a garbhagriha box with a Nagara shikhara, amalaka, kalash and saffron flag
  (75 %) or a pair of chhatris (25 %); OSM `religion=muslim` gets a drum, dome and two minarets.
  Roof parts scale up to 2.5x with the footprint on mapped (large) places of worship.
- **Roofs.** Almost every multi-storey roof gets a black tank (1-3, +1 on havelis; was 0-3).
  Satellite dishes on 45 % of multi-storey roofs (a second on 30 % of roofs over 120 m²), kept
  clear of the stair room, on a short mast with a feed arm, all facing a little east of south
  (azimuth ~170°, the Indian GSAT/INSAT arc seen from Jaipur) and tilted 54° off vertical (steeper
  than the real ~30° so the bowl reads at pixel scale). Kiosks: none.
- **Height rule** (storeys, first match wins): mapped `levels` (OSM `building:levels` / Overture
  `num_floors`, clamped 1-6) > under 20 m² = 1 (kiosk) > temple 1 (under 60 m²) or 2 > haveli 3/4
  (50/50) > bazaar frontage (front on a primary/secondary/tertiary road) 2/3/4 at 20/60/20 % >
  lanes and backland 2/3 at 55/45 %, under 40 m² always 2. Was: bazaar always 3, others
  2/3/4 at 35/50/15 %. City mix now 1: 5.8k, 2: 18.3k, 3: 9.8k, 4: 0.95k (only 13 mapped levels
  in the data, Overture has no floor counts here). `tests/shopHouse.test.ts` bazaar test updated.
- **Draw calls.** New geometry: one (`unitShikhara`, a flat-shaded 4-sided lathe); the dish
  geometry was replaced, not added. Everything else is unit boxes / cylinders / domes or the
  landmarks' hemisphere and finial, which already have pools, so at most +1 draw call (+1 with
  its shadow pass) when a shrine is in view.
- **Data.** `scripts/build_slice.py` now writes `worship` on OSM buildings. Regenerate
  `data/build/` after merging (`uv run scripts/build_slice.py --slice walled`); the app runs
  without it (rule-picked shrines only).
- **Checks.** Draw calls max 60 (level -1; was 58), near views +2. `npm run travel -- --gpu`:
  longest chunk wait 226 ms (was 229), chunk build median 46 ms / max 96 (was 38 / 98), frame p95
  17.0 ms (same). Initial download 0.47 MB gzip.
