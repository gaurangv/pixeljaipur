# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "shapely>=2", "pyproj>=3.6"]
# ///
"""Propose the city-wall stretches that OSM doesn't map yet, from the roads that run along them.

    uv run scripts/trace_wall.py            # print the proposal and a report per section
    uv run scripts/trace_wall.py --write    # also store it in data/landmarks.curated.json (walls.reserve.lines)

ODbL-only method, no aerial imagery (see docs/decisions/p3-wall-trace.md). Each section runs
from an anchor to an anchor: a gate centre from data/build/walled/landmarks.json, or a vertex of
an OSM barrier=city_wall stub, so the new lines join the mapped wall and pass through the gates.
In between, a section is a list of parts, each extending the line:
  {"road": [way ids], "side": "left"|"right", "offset": m, "to": anchor}
      follow a chain of OSM roads that run beside the wall (bazaars along its inner face,
      Mirza Ismail Road along its outer face, the old lane along the east wall), at `offset`
      metres to one side (looking along the section);
  {"clip": m, "to": [x, y]}
      where no road follows the wall inside the slice, follow the slice outline (traced through
      the gates, data/boundary/walled.geojson) inset by `m` metres, the short way round;
  {"pts": [[x, y], ...]}
      hand-tuned points (local metres).
The result is simplified (1.5 m). The report lists, per section, the length, the length outside
the slice clip, the roads the line crosses and the OSM buildings its plot (4 m buffer, as in
build_slice.py) would touch or drop. All of it is approximate; the lines carry `approx: true`.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

import numpy as np
import shapely
from pyproj import Transformer
from shapely.geometry import LineString, Point, shape
from shapely.ops import substring

sys.path.insert(0, str(Path(__file__).resolve().parent))
from sliceconf import load_boundary  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
ORIGIN_LAT, ORIGIN_LON = 26.9225798, 75.8267125  # Badi Chaupar, same as build_slice.py
SLICE = "walled"
BUFFER = 4.0  # m, the wall plot half-width in build_slice.py (walls.reserve.buffer)
SIMPLIFY = 1.5  # m
TRIM = 10.0  # m, road-offset points closer than this to a part's ends are dropped (per part: "trim": [start, end])

SECTIONS: list[dict] = [
    {
        # Nehru Bazaar runs along the inner face of the south wall; Ajmeri Gate and New Gate
        # stand ~17 m south of its centreline. The bazaar's south shop row (5-20 m) backs onto
        # the wall, so the wall runs just behind it.
        "id": "curated/south-ajmeri-newgate", "a": "gate:ajmeri-gate",
        "parts": [{"road": ["way/28828001"], "side": "right", "offset": 21.0, "to": "gate:new-gate-man-gate"}],
    },
    {
        # Bapu Bazaar, same as above, to the top of the OSM west wing of the Sanganeri Gate court.
        "id": "curated/south-newgate-sanganeri", "a": "gate:new-gate-man-gate",
        "parts": [{"road": ["way/382876590"], "side": "right", "offset": 21.0, "to": "wall:way/627340469:0"}],
    },
    {
        # From the bastion at the foot of the OSM east wing of the Sanganeri Gate court, the wall
        # stands on the north kerb of Mirza Ismail Road (northern carriageway, 16 m) as far as
        # Ghat Gate, which sits on that road.
        "id": "curated/south-sanganeri-ghat", "a": "wall:way/627340468:13",
        "parts": [{"road": ["way/200664187", "way/200664190"], "side": "left", "offset": 13.0, "to": "gate:ghat-gate"}],
    },
    {
        # Ghat Gate -> Suraj Pol. Past the gate the wall keeps north of Agra Road, then runs east
        # along the slice's south edge (the old ring lanes way/28919722 + way/28919647 put the
        # real south-east corner ~130 m further out, outside the slice) and up its east edge to
        # the long straight lane way/28919647, which it follows on the outer (east) side to the
        # Galta Road and Suraj Pol.
        "id": "curated/east-ghat-surajpol", "a": "gate:ghat-gate",
        "parts": [
            {"pts": [[680, -1012], [745, -1036]]},
            {"clip": 6.0, "to": [1657, -780]},
            # the lane meets Galta Road 50 m west of the gate: leave it 60 m before
            {"road": ["way/28919647"], "side": "right", "offset": 9.0, "to": "gate:suraj-pol", "trim": [10.0, 60.0]},
        ],
    },
    {
        # Suraj Pol -> Zorawar Singh Gate. No road in OSM runs along this stretch inside the
        # slice, so the wall follows the slice outline (traced through both gates) inset 6 m,
        # where the city data ends anyway (streets crossing it lead out of the slice).
        # Least certain section.
        "id": "curated/east-surajpol-zorawar", "a": "gate:suraj-pol",
        "parts": [
            {"pts": [[1791, -200]]},  # due north of the gate, on the inset outline
            {"clip": 6.0, "to": [745, 1333]},
            {"pts": [[700, 1345]]},
        ],
        "b": "gate:zorawar-singh-gate",
    },
    # --- p3-wall2: the last three gaps (docs/decisions/p3-wall2.md) ---
    {
        # End of the OSM north arc (way/1180485044, heading SSE) -> Zorawar Singh Gate. No road
        # runs along it and the street grid crosses it unbroken (the wall is gone or breached
        # here), so the line keeps the stub's bearing straight down to the gate and enters it
        # from the WNW, across Amer Road. Least certain of the three.
        "id": "curated/north-arc-zorawar", "a": "wall:way/1180485044:12",
        "parts": [{"pts": [[609, 1368]]}],  # 40 m WNW of the gate, along its wall
        "b": "gate:zorawar-singh-gate",
    },
    {
        # OSM leaves a 60 m hole between the end of way/43251556 and Gangapol (the wall east of
        # the gate, way/43251557, starts 19 m from it). Close it straight to the gate.
        "id": "curated/north-gangapol-west", "a": "wall:way/43251556:10",
        "parts": [], "b": "gate:gangapol",
    },
    {
        # End of the OSM hill wall (way/43250089, heading W at (-1643, 1074)) -> the corner of
        # the OSM north wing of Chandpol (way/1483840494, vertex 10). Road dead ends from both
        # sides line up on x = -1704..-1717 between y 600 and 970 (way/932746518, 482153760,
        # 375492508, 1043326532, 374929925), so the wall turns south there and runs almost due
        # north-south to the gate.
        "id": "curated/west-hill-chandpol", "a": "wall:way/43250089:14",
        "parts": [{"pts": [[-1699, 1066], [-1717, 968], [-1709, 845], [-1711, 685], [-1704, 600]]}],
        "b": "wall:way/1483840494:10",
    },
    {
        # The south wing of Chandpol (way/1483840495, vertex 0) -> Ajmeri Gate. Topkhane Ka Rasta
        # leaves the gate at a right angle to Chandpol Bazaar along the inner face of the west
        # wall; the wall runs 15 m behind it until the road leaves the slice, then along the
        # slice outline (inset 8 m) to the south-west corner, where the dead ends of the corner
        # lanes meet. Along the south-west the lane way/28829438 runs 20 m behind Indira Bazaar
        # (as the wall runs behind Nehru Bazaar further east) and ends 7 m from Ajmeri Gate, so
        # the wall keeps 6 m south of it (the offset that clears the fewest OSM buildings). The real west wall and corner may lie outside the slice
        # (Topkhane and the parallel way/28829365 run on south-south-west beyond the clip).
        "id": "curated/west-chandpol-ajmeri", "a": "wall:way/1483840495:0",
        "parts": [
            {"road": ["way/28829302"], "side": "right", "offset": 15.0, "to": [-1765, 161]},
            {"clip": 8.0, "to": [-1729, -395]},
            {"road": ["way/28829438"], "side": "right", "offset": 6.0, "to": "gate:ajmeri-gate", "trim": [5.0, 10.0]},
        ],
    },
]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--write", action="store_true", help="store the lines in data/landmarks.curated.json")
    ap.add_argument("--json", help="also write the lines to this file (for plotting)")
    args = ap.parse_args()

    utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
    ox, oy = utm.transform(ORIGIN_LON, ORIGIN_LAT)

    def to_local(c: np.ndarray) -> np.ndarray:
        ux, uy = utm.transform(c[:, 0], c[:, 1])
        return np.column_stack([np.asarray(ux) - ox, np.asarray(uy) - oy])

    clip = shapely.transform(load_boundary(SLICE), to_local)
    raw = json.loads((ROOT / "data/raw" / f"{SLICE}.osm.json").read_text(encoding="utf-8"))
    roads, walls = {}, {}
    for el in raw["elements"]:
        if el["type"] != "way":
            continue
        pts = [(q["lon"], q["lat"]) for q in el.get("geometry") or [] if q]
        if len(pts) < 2:
            continue
        t = el.get("tags") or {}
        if "highway" in t:
            roads[f"way/{el['id']}"] = to_local(np.array(pts))
        if t.get("barrier") == "city_wall":
            walls[f"way/{el['id']}"] = to_local(np.array(pts))
    lm = json.loads((ROOT / "data/build" / SLICE / "landmarks.json").read_text(encoding="utf-8"))
    gates = {g["id"]: g["at"] for g in next(x for x in lm["landmarks"] if x["id"] == "walls")["data"]["gates"]}

    osm = json.loads((ROOT / "data/build" / f"{SLICE}.osm.geojson").read_text(encoding="utf-8"))
    centre = [shape(f["geometry"]) for f in osm["features"] if f["properties"]["kind"] == "centerline"
              and f["properties"]["class"] not in ("pedestrian", "footway", "path", "steps")]
    bld = [shape(f["geometry"]) for f in osm["features"] if f["properties"]["kind"] == "building"]
    road_tree, bld_tree = shapely.STRtree(centre), shapely.STRtree(bld)

    def anchor(s) -> np.ndarray:
        if not isinstance(s, str):
            return np.array(s, float)
        kind, ref = s.split(":", 1)
        if kind == "gate":
            return np.array(gates[ref], float)
        wid, i = ref.rsplit(":", 1)  # wall:<way id>:<vertex index>
        return np.array(walls[wid][int(i)], float)

    def along_road(p0: np.ndarray, p1: np.ndarray, part: dict) -> list[np.ndarray]:
        """Points of the road chain, offset to one side, ordered from p0 to p1, clear of both ends."""
        guide = np.vstack([roads[w] for w in part["road"]])
        d = p1 - p0
        L = float(np.hypot(*d))
        guide = guide[np.argsort((guide - p0) @ d / L)]
        keep = [0] + [i for i in range(1, len(guide)) if np.hypot(*(guide[i] - guide[i - 1])) > 0.5]
        g = LineString(guide[keep])
        off = g.offset_curve(part["offset"] if part["side"] == "left" else -part["offset"], join_style="mitre", mitre_limit=2.0)
        if off.geom_type != "LineString":
            off = max(off.geoms, key=lambda q: q.length)
        body = [np.array(p) for p in off.coords]
        t0, t1 = part.get("trim", [TRIM, TRIM])
        return [p for p in body if t0 < (p - p0) @ d / L < L - t1 and np.hypot(*(p - p0)) > t0 and np.hypot(*(p - p1)) > t1]

    def along_clip(p0: np.ndarray, p1: np.ndarray, inset: float) -> list[np.ndarray]:
        """The slice outline inset by `inset`, from nearest p0 to nearest p1, the short way round."""
        ring = LineString(clip.buffer(-inset, join_style="mitre").exterior.coords)
        s0, s1, n = ring.project(Point(p0)), ring.project(Point(p1)), ring.length
        fwd = (s1 - s0) % n
        if fwd <= n / 2:
            arcs = [(s0, min(s0 + fwd, n))] + ([(0, s0 + fwd - n)] if s0 + fwd > n else [])
            pts = [c for a, b in arcs for c in substring(ring, a, b).coords]
        else:
            back = n - fwd
            arcs = [(s0, max(s0 - back, 0))] + ([(n, s0 - back + n)] if s0 - back < 0 else [])
            pts = [c for a, b in arcs for c in substring(ring, b, a).coords[::-1]]
        return [np.array(c) for c in pts]

    out = []
    for sec in SECTIONS:
        line = [anchor(sec["a"])]
        for part in sec["parts"]:
            if "pts" in part:
                line += [np.array(p, float) for p in part["pts"]]
            elif "clip" in part:
                line += along_clip(line[-1], anchor(part["to"]), part["clip"])
            else:
                end = anchor(part["to"])
                line += along_road(line[-1], end, part) + [end]
        if "b" in sec:
            line.append(anchor(sec["b"]))
        geom = LineString(line).simplify(SIMPLIFY)
        pts = [[round(x, 2), round(y, 2)] for x, y in geom.coords]
        geom = LineString(pts)
        plot = geom.buffer(BUFFER, cap_style="flat")
        crossed = [i for i in road_tree.query(geom) if centre[i].crosses(geom)]
        touched = [i for i in bld_tree.query(plot) if bld[i].intersects(plot)]
        dropped = sum(1 for i in touched if bld[i].intersection(plot).area > 0.5 * bld[i].area)
        outside = geom.difference(clip.buffer(-2)).length
        print(f"{sec['id']}: {geom.length:.0f} m, {len(pts)} pts, {outside:.0f} m outside the clip, "
              f"crosses {len(crossed)} roads, touches {len(touched)} OSM buildings ({dropped} would be dropped)")
        out.append({"id": sec["id"], "pts": pts, "approx": True})
    total = sum(LineString(o["pts"]).length for o in out)
    print(f"total {total / 1000:.2f} km in {len(out)} lines")

    if args.json:
        Path(args.json).write_text(json.dumps(out), encoding="utf-8")
    if args.write:
        # Edit the text in place so the rest of the hand-formatted file stays as it is.
        p = ROOT / "data/landmarks.curated.json"
        text = p.read_bytes().decode("utf-8")
        block = '"lines": [\n' + ",\n".join(" " * 10 + json.dumps(o) for o in out) + "\n        ]"
        if re.search(r'\n        "lines": \[', text):
            text = re.sub(r'"lines": \[\n.*?\n        \]', lambda _: block, text, count=1, flags=re.S)
        else:
            at = '\n      },\n      "notes": "Wall lines'
            assert text.count(at) == 1, "walls entry not found in data/landmarks.curated.json"
            text = text.replace(at, ",\n        " + block + at)
        json.loads(text)
        p.write_bytes(text.encode("utf-8"))
        print(f"wrote {len(out)} lines to {p.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
