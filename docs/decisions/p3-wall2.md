# p3-wall2 decisions

Stream W3: trace the city-wall gaps still open after p3-wall-trace, so the wall runs gate to gate all the way round. Same method and code as `docs/decisions/p3-wall-trace.md`: new `SECTIONS` in `scripts/trace_wall.py`, written to `walls.reserve.lines` in `data/landmarks.curated.json` with `--write`, all `approx: true`. ODbL only (OSM roads and road ends, OSM wall stubs, our gate placements). No aerial imagery.

## The gaps (checked in `data/raw/walled.osm.json` and `data/build/walled/landmarks.json`)

| Stretch | Line | Length |
| --- | --- | --- |
| End of way/1180485044 at (329, 2180) to Zorawar Singh Gate | `curated/north-arc-zorawar` | 0.90 km |
| End of way/43251556 at (-245, 2244) to Gangapol (OSM hole found by the new circuit test) | `curated/north-gangapol-west` | 0.08 km |
| End of way/43250089 at (-1643, 1074) to the Chandpol north wing (way/1483840494) | `curated/west-hill-chandpol` | 0.67 km |
| Chandpol south wing (way/1483840495) to Ajmeri Gate | `curated/west-chandpol-ajmeri` | 1.56 km |

3.21 km added in 4 lines. Curated total 8.60 km in 9 lines.

## Method per stretch

- **North of Chandpol (good confidence):** OSM roads that stop dead line up on x = -1704..-1717 from y 600 to 970. They come from both sides: way/932746518 and 482153760 from the west, the stub off 374933182 and way/1043326532 from the east, plus the 375492508 junction. A barrier stands there. So the wall leaves the stub end heading west (as the stub does), turns south at about (-1699, 1066) and runs almost due north-south to the corner of the OSM north wing of Chandpol. Hand-tuned points along those road ends. The straight chord from the stub end to the gate would cut 40 m further east, through the inner streets.
- **Chandpol to Ajmeri Gate (medium):** Chandpol's two OSM wings are a barbican that projects west, so the wall joins at their inner corners. Topkhane Ka Rasta leaves the gate at a right angle to Chandpol Bazaar, along the inner face of the west wall. The wall runs 15 m behind (west of) it until the road leaves the slice at y ≈ 160. From there it follows the slice outline, inset 8 m, down to the south-west corner, where the dead ends of the corner lanes meet. Along the south-west, lane way/28829438 runs 20 m behind Indira Bazaar, just as the wall runs about 21 m behind Nehru Bazaar further east. It ends 7 m from Ajmeri Gate. So the wall keeps 6 m south of that lane: of offsets 4 to 32 m, 6 m clears the fewest OSM buildings (4 dropped, against 6 to 15 for the others). Topkhane and the parallel outer lane way/28829365 keep running south-south-west beyond the clip, so the real west wall and corner probably lie outside the slice, as at the south-east.
- **North arc to Zorawar Singh Gate (low):** no road runs along this stretch, and the street grid crosses it unbroken (no line of road ends), so the wall is gone or heavily breached here. The line keeps the bearing of the OSM stub (SSE) straight down to the gate. It enters the gate from the WNW, across Amer Road, as the gate's facing needs. It crosses 14 minor streets and touches no OSM buildings.
- **West of Gangapol:** a straight 80 m line closes the OSM hole between way/43251556 and the gate.

## What is still open (by the slice outline, not the data)

- The hill walls north-west of Gangapol (way/43250088, 43251555) leave the slice for about 0.5 km and 1.3 km, and the north arc for 50 m at (87, 2508) to (134, 2488). The rendered wall stops at the slice edge there. These aren't traced, because a line along the clip edge would be a made-up wall 50 to 100 m away from the real one. Grow `data/boundary/walled.geojson` over the ridge if they should show (needs a re-fetch of OSM and Overture).
- The west wall and the south-west corner probably lie 50 to 100 m outside the slice. This is the same follow-up as the south-east corner in p3-wall-trace.

## Checks

- `tests/walls.test.ts`: at least 9 curated lines, 8.4 to 9.0 km in total, every line ends at a gate or an OSM stub, gates met from both sides (Ajmeri now 2, Zorawar Singh 2, Gangapol 1, Chandpol through its OSM wings). A new circuit test joins OSM pieces, curated lines and gate plots, and checks that all eight gates and every curated line form one connected wall.
- Close-ups at both ends and the middle of each new stretch at rot 0..3, plus a level -3 overview.
