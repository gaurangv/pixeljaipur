# p3-wall-trace decisions

Stream S6: trace the city wall that OSM doesn't map. Code: `scripts/trace_wall.py` (new), the walls step of `scripts/build_slice.py`, curated `lines` in `data/landmarks.curated.json`, tests in `tests/walls.test.ts`. `src/landmarks/walls.ts` doesn't change: the curated lines reach it as ordinary `data.lines`.

## The gaps (checked in `data/raw/walled.osm.json`)

OSM has 15 `barrier=city_wall` ways: the west wall north of Chandpol up the hill, the north arc to Gangapol and on to about (329, 2180), two short pieces at Chandpol and the three outlines of the Sanganeri Gate court. No `historic=citywalls`, and no city gate is mapped east of Sanganeri. Missing:

| Stretch | Length | Done here |
| --- | --- | --- |
| Ajmeri Gate to Sanganeri Gate (south) | ~0.8 km | yes |
| Sanganeri Gate to Ghat Gate (south) | ~0.8 km | yes |
| Ghat Gate to Suraj Pol (south-east and east) | ~1.6 km | yes |
| Suraj Pol to Zorawar Singh Gate (north-east) | ~2.2 km | yes |
| Zorawar Singh Gate to the end of way/1180485044 at (329, 2180) | ~0.9 km | no, out of scope |
| Chandpol to Ajmeri Gate (south-west) | ~1.3 km | no, out of scope |
| End of way/43250089 at (-1643, 1074) to Chandpol | ~0.65 km | no, out of scope |

5.4 km added in 5 lines, all `approx: true`.

## Method (ODbL only: OSM roads, OSM wall stubs, our gate placements; no aerial imagery)

- **Data shape:** `walls.reserve.lines = [{ id, pts: [[x, y], ...], approx: true }]` in local metres (same frame as `data/build`). `build_slice.py` adds them to the OSM wall lines before clipping and buffering. So the plot clears buildings along them, gates cut them and wing walls join them, exactly as for OSM walls.
- **Anchors:** every line starts and ends at a gate centre (`data/build/walled/landmarks.json`, after the curated gate fixes) or at a vertex of an OSM wall stub. Through-gates are met from both sides, so the build cuts the wall at the gate and the wing walls close the gap. `trace_wall.py` builds each section from parts: a chain of OSM roads offset to one side, the slice outline inset by a few metres, or hand-tuned points. It writes the lines into the curated file in place (`--write`) and reports for each section its length, the roads it crosses and the OSM buildings its plot touches.
- **South, Ajmeri Gate to New Gate to Sanganeri Gate:** Nehru Bazaar and Bapu Bazaar run along the inner face. Both gates stand about 17 m south of the bazaar centreline, and the south shop row (5-20 m) backs onto the wall, so the line is the bazaar offset 21 m south. Mirza Ismail Road, 100 m further south, is outside the wall. The line ends at the top of the OSM west wing of the Sanganeri Gate court (way/627340469, vertex 0).
- **South, Sanganeri Gate to Ghat Gate:** this line starts at the bastion at the foot of the OSM east wing (way/627340468, vertex 13). It then runs along the north kerb of Mirza Ismail Road (northern carriageway way/200664190, 16 m wide), offset 13 m, to Ghat Gate, which sits on that road. The gate faces down Ghat Darwaja Bazaar Road, so its wall runs WNW-ESE, which fits a wall along MI Road and not the inner lane further north.
- **South-east and east, Ghat Gate to Suraj Pol:** past Ghat Gate the line keeps about 13 m north of Agra Road. It then follows the slice's south edge (inset 6 m) to the slice's south-east corner, and the east edge up to the long straight lane way/28919647. It follows that lane on the outer (east) side, 9 m off, and turns to Suraj Pol 60 m before the lane meets Galta Road (the lane ends 50 m west of the gate). The old ring lanes way/28919722 + way/28919647 meet at about (1615, -1122). That suggests the real south-east corner is about 130 m outside the current slice outline, where the data is clipped away. See follow-up below.
- **North-east, Suraj Pol to Zorawar Singh Gate:** no OSM road follows this stretch inside the slice. The line goes due north of Suraj Pol to the slice outline, follows it inset 6 m (the outline was traced through both gates) and enters Zorawar Singh Gate from the east. It sits where the city data ends, so the streets it crosses (36) lead out of the slice anyway. This is the least certain section.

## Checks

- Plot effect (whole wall incl. OSM): 29 OSM buildings cleared, 38 clipped. The south lines clip the backs of the bazaar shop rows and drop about 3 OSM buildings. The east lines touch no OSM buildings, only Overture/generated ones in an 8 m strip.
- The lines cross minor streets (south 14, Ghat to Suraj Pol 10, north-east 36). Their lanes still pass through the wall, because the walls plot keeps every road open (`closeRoads` is off). Most of the crossings are at the edge of the slice, where the streets end anyway.
- Close-ups checked at Ghat Gate and Suraj Pol (every rotation), Sanganeri Gate, New Gate, the south-east corner, the north-east edge and Zorawar Singh Gate.

## Follow-ups (not done here)

- Grow the slice outline (`data/boundary/walled.geojson`) at the south-east and east to take in the ring lanes way/28919722 / way/28919647 and the corner at about (1615, -1122). Then re-run `trace_wall.py` with those lanes as guides instead of the clip edge. This needs `fetch_osm.py` and `fetch_overture.py` for the bigger slice.
- Trace the three remaining gaps above (Chandpol to Ajmeri Gate has inner roads to follow).
- Lanes that cross a curated wall away from a gate could be cut in `build_slice.py`. That would be a walls-only rule, since `closeRoads` would also close Gangapol's residential gate road.
