# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "shapely>=2", "pyproj>=3.6"]
# ///
"""Merge OSM + Overture buildings, add generated frontage lots, mark street fronts, place landmarks.

    uv run scripts/build_slice.py [--slice slice1]

Reads   data/build/<slice>.osm.geojson        (from fetch_osm.py, local metres)
        data/raw/<slice>.overture.geojson     (from fetch_overture.py, WGS84)
        data/boundary/<slice>.geojson
Writes  data/build/<slice>.geojson            (what the app loads)
        data/build/<slice>.landmarks.json
        data/build/<slice>.lanes.json         (lane graph + pedestrian walks, for src/actors)

Building properties written:
  id, source (osm | overture:google | overture:microsoft | overture:esri | generated),
  front   indices of exterior-ring edges that face a street (ring is CCW, edge i = p[i] -> p[i+1])
  bazaar  true if a front faces a main bazaar road (primary/secondary/tertiary)
  bazaarId, bazaarFront  hand-built bazaar street (data/bazaars.curated.json) and the front edges on it
  levels  OSM/Overture floor count when known
  worship religion tag ("yes" if untagged) of OSM places of worship (src/world/blockTypes.ts makes them shrine fronts)
"""

from __future__ import annotations

import argparse
import json
import math
import random
import sys
import time
import re
from pathlib import Path

import numpy as np
import shapely
from pyproj import Transformer
from shapely.geometry import LineString, MultiLineString, MultiPolygon, Point, Polygon, mapping, shape
from shapely.geometry.polygon import orient
from shapely.ops import nearest_points, split, unary_union
import shapely.prepared

sys.path.insert(0, str(Path(__file__).resolve().parent))
from sliceconf import boundary_feature, load_boundary  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
ORIGIN_LAT, ORIGIN_LON = 26.9225798, 75.8267125  # Badi Chaupar, same as fetch_osm.py

MAIN_ROADS = {"trunk", "primary", "secondary", "tertiary"}
FRONT_DIST = 6.0  # an edge counts as a street front if its midpoint is this close to a road
OVERLAP_MAX = 0.3  # drop an Overture building if this share of it is already covered by OSM/roads
MIN_AREA = 6.0
PLACE_FRONTAGE = 14.0  # m; a bazaar's clickable zone = its road plus the shop fronts on both sides
INSET = 0.05  # m, shrink every footprint so shared walls don't z-fight
SIMPLIFY = 0.4  # m, tolerance for simplifying Overture footprints
ISLAND_MAX = 3000.0  # m^2; road-enclosed holes smaller than this are islands

# Frontage fill: lots generated where neither OSM nor Overture has a building.
FILL_SETBACK = 1.5  # footpath between the road edge and the shop front
FILL_DEPTH = 12.0
LOT_MIN, LOT_MAX = 6.0, 10.0

# Hawa Mahal: OSM node 542886858 (a point only; no footprint exists in OSM or Overture).
HAWA_MAHAL = {"lon": 75.8268652, "lat": 26.923932}
HAWA_WIDTH = 50.0  # facade length along the street (m). Tune against docs/refs/.
HAWA_DEPTH = 24.0  # reserved depth behind the facade (m)
HAWA_SETBACK = 3.0  # footpath + plinth between kerb and facade (m)


class NearIndex:
    """Spatial index answering .distance(point) against many geometries (replaces one giant union,
    whose distance queries get slower with every road in the city)."""

    def __init__(self, geoms, reach: float = 40.0):
        self.g = [g for g in geoms if g is not None and not g.is_empty]
        self.t = shapely.STRtree(self.g) if self.g else None
        self.reach = reach

    def distance(self, p) -> float:
        if self.t is None:
            return float("inf")
        r = self.reach
        idx = self.t.query(shapely.box(p.x - r, p.y - r, p.x + r, p.y + r))
        return min((self.g[i].distance(p) for i in idx), default=float("inf"))

    def near(self, geom, pad: float = 0.0) -> list:
        if self.t is None:
            return []
        minx, miny, maxx, maxy = geom.bounds
        return [self.g[i] for i in self.t.query(shapely.box(minx - pad, miny - pad, maxx + pad, maxy + pad))]


class GridIndex:
    """Grows as polygons are accepted (STRtree can't): cells of `cell` metres."""

    def __init__(self, cell: float = 40.0):
        self.cell = cell
        self.cells: dict[tuple[int, int], list] = {}

    def add(self, g) -> None:
        minx, miny, maxx, maxy = g.bounds
        c = self.cell
        for i in range(int(minx // c), int(maxx // c) + 1):
            for j in range(int(miny // c), int(maxy // c) + 1):
                self.cells.setdefault((i, j), []).append(g)

    def near(self, geom, pad: float = 0.0) -> list:
        minx, miny, maxx, maxy = geom.bounds
        c = self.cell
        out, seen = [], set()
        for i in range(int((minx - pad) // c), int((maxx + pad) // c) + 1):
            for j in range(int((miny - pad) // c), int((maxy + pad) // c) + 1):
                for g in self.cells.get((i, j), ()):
                    if id(g) not in seen:
                        seen.add(id(g))
                        out.append(g)
        return out


CHUNK = 256.0  # m, runtime streaming grid (src/world/chunks.ts must match)


def chunk_of(x: float, y: float) -> tuple[int, int]:
    return int(math.floor(x / CHUNK)), int(math.floor(y / CHUNK))


def to_polys(geom) -> list[Polygon]:
    if geom.is_empty:
        return []
    geom = shapely.make_valid(geom)
    if isinstance(geom, Polygon):
        return [geom]
    if hasattr(geom, "geoms"):
        return [p for g in geom.geoms for p in to_polys(g)]
    return []


def rnd(geom, nd: int = 2):
    return shapely.transform(geom, lambda c: np.round(c, nd))


WORSHIP_BUILDINGS = {"temple", "mosque", "church", "shrine", "religious", "gurdwara", "chapel", "cathedral"}


def worship_tags(raw_osm: dict) -> dict[str, str]:
    """OSM id ("way/123") -> religion ("hindu", "muslim", ... or "yes") for buildings that are places of worship."""
    out = {}
    for el in raw_osm.get("elements", []):
        t = el.get("tags") or {}
        if t.get("amenity") == "place_of_worship" or t.get("building") in WORSHIP_BUILDINGS:
            out[f"{el['type']}/{el['id']}"] = t.get("religion", "yes")
    return out


def front_edges(poly: Polygon, roads, major) -> tuple[list[int], bool]:
    """Edges whose midpoint is near a road and whose outward normal points at it."""
    ring = list(poly.exterior.coords)
    fronts, bazaar = [], False
    for i in range(len(ring) - 1):
        (x1, y1), (x2, y2) = ring[i], ring[i + 1]
        length = math.hypot(x2 - x1, y2 - y1)
        if length < 2.0:
            continue
        mx, my = (x1 + x2) / 2, (y1 + y2) / 2
        nx, ny = (y2 - y1) / length, -(x2 - x1) / length  # outward normal for a CCW ring
        mid = Point(mx, my)
        if roads.distance(mid) > FRONT_DIST:
            continue
        out_pt, in_pt = Point(mx + 3 * nx, my + 3 * ny), Point(mx - 3 * nx, my - 3 * ny)
        if roads.distance(out_pt) >= roads.distance(in_pt):
            continue
        fronts.append(i)
        if major is not None and major.distance(mid) <= FRONT_DIST:
            bazaar = True
    return fronts, bazaar


BAZAAR_REACH = 9.0  # m beyond the carriageway edge: shop fronts set back behind footpaths still count
BAZAAR_ALIGN = 0.8  # |cos| between a front edge and the street, and between its normal and the way to it


def tag_bazaars(bld_feats: list, centerlines: list) -> dict[str, int]:
    """Hand-built bazaar streets (data/bazaars.curated.json): give every building whose
    street-front edge faces one of them `bazaarId` and `bazaarFront` (those edge indices).
    An edge belongs to the nearest bazaar whose centerline it faces, parallel and within
    half the road width + BAZAAR_REACH. src/world/bazaars.ts draws those fronts."""
    path = ROOT / "data/bazaars.curated.json"
    if not path.exists():
        return {}
    spec = json.loads(path.read_text(encoding="utf-8"))["bazaars"]
    lines: list[tuple[str, LineString, float]] = []
    for b in spec:
        names, ways = set(b.get("names", [])), set(b.get("ways", []))
        for f in centerlines:
            p = f["properties"]
            if p.get("name") in names or p["id"] in ways:
                for ln in to_polys_lines(shape(f["geometry"])):
                    lines.append((b["id"], ln, float(p.get("width", 10)) / 2))
    if not lines:
        return {}
    tree = shapely.STRtree([ln for _, ln, _ in lines])
    counts: dict[str, int] = {}
    for f in bld_feats:
        pr = f["properties"]
        if not pr.get("front"):
            continue
        ring = f["geometry"]["coordinates"][0]
        best_by_edge: dict[int, tuple[float, str]] = {}
        for i in pr["front"]:
            (x1, y1), (x2, y2) = ring[i], ring[i + 1]
            length = math.hypot(x2 - x1, y2 - y1)
            ux, uy = (x2 - x1) / length, (y2 - y1) / length
            nx, ny = uy, -ux
            mid = Point((x1 + x2) / 2, (y1 + y2) / 2)
            for j in tree.query(mid.buffer(25.0)):
                bid, ln, hw = lines[j]
                d = ln.distance(mid)
                if d > hw + BAZAAR_REACH or d < 1e-6:
                    continue
                q = ln.interpolate(ln.project(mid))
                vx, vy = (q.x - mid.x) / d, (q.y - mid.y) / d
                if vx * nx + vy * ny < BAZAAR_ALIGN:
                    continue  # the street is not in front of this edge
                if i not in best_by_edge or d < best_by_edge[i][0]:
                    best_by_edge[i] = (d, bid)
        if not best_by_edge:
            continue
        # The building's bazaar = the one with the most frontage; only its edges are drawn as such.
        length_by: dict[str, float] = {}
        for i, (_, bid) in best_by_edge.items():
            (x1, y1), (x2, y2) = ring[i], ring[i + 1]
            length_by[bid] = length_by.get(bid, 0.0) + math.hypot(x2 - x1, y2 - y1)
        bid = max(sorted(length_by), key=lambda k: length_by[k])
        pr["bazaarId"] = bid
        pr["bazaarFront"] = sorted(i for i, (_, b) in best_by_edge.items() if b == bid)
        counts[bid] = counts.get(bid, 0) + 1
    return counts


def cut_lots(strip: Polygon, line: LineString, reach: float, rng: random.Random) -> list[Polygon]:
    """Cut a frontage strip into lots with cuts perpendicular to the road every 6-10 m."""
    cutters, d = [], rng.uniform(0, LOT_MAX)
    while d < line.length:
        p = line.interpolate(d)
        q = line.interpolate(min(d + 0.5, line.length))
        if p.distance(q) < 1e-6:
            q, p = p, line.interpolate(max(d - 0.5, 0))
        dx, dy = q.x - p.x, q.y - p.y
        n = math.hypot(dx, dy) or 1.0
        px, py = -dy / n * reach, dx / n * reach
        c = line.interpolate(d)
        cutters.append(LineString([(c.x - px, c.y - py), (c.x + px, c.y + py)]))
        d += rng.uniform(LOT_MIN, LOT_MAX)
    pieces = to_polys(split(strip, MultiLineString(cutters))) if cutters else [strip]
    lots = []
    for piece in pieces:
        if piece.area < 25:
            continue
        rect = piece.minimum_rotated_rectangle
        if rect.area and piece.area / rect.area < 0.6:
            continue  # skip slivers and odd shapes
        lots.append(piece)
    return lots


def hawa_mahal(centerlines, to_local) -> tuple[dict, Polygon]:
    node = Point(*to_local(np.array([[HAWA_MAHAL["lon"], HAWA_MAHAL["lat"]]]))[0])
    best = min(
        (f for f in centerlines if f["properties"]["class"] in MAIN_ROADS),
        key=lambda f: shape(f["geometry"]).distance(node),
    )
    line = shape(best["geometry"])
    on_road = nearest_points(line, node)[0]
    s = line.project(on_road)
    a, b = line.interpolate(max(s - 2, 0)), line.interpolate(min(s + 2, line.length))
    dx, dy = b.x - a.x, b.y - a.y
    n = math.hypot(dx, dy)
    tx, ty = dx / n, dy / n  # along the street
    nx, ny = -ty, tx  # left normal
    if nx > 0:  # the palace is on the WEST side of the street; point the normal west
        nx, ny, tx, ty = -nx, -ny, -tx, -ty
    half_road = best["properties"]["width"] / 2
    off = half_road + HAWA_SETBACK
    ax, ay = on_road.x + nx * off, on_road.y + ny * off  # facade centre at street level
    w, d = HAWA_WIDTH / 2, HAWA_DEPTH
    reserved = Polygon([
        (ax - tx * w, ay - ty * w), (ax + tx * w, ay + ty * w),
        (ax + tx * w + nx * d, ay + ty * w + ny * d), (ax - tx * w + nx * d, ay - ty * w + ny * d),
    ])
    facing = math.degrees(math.atan2(-ny, -nx))  # direction the facade looks (towards the street), from +x, CCW
    info = {
        "id": "hawaMahal",
        "name": "Hawa Mahal",
        "source": "osm node/542886858 (position only)",
        "anchor": [round(ax, 2), round(ay, 2)],
        "facingDeg": round(facing, 2),
        "width": HAWA_WIDTH,
        "depth": HAWA_DEPTH,
        "street": best["properties"].get("name", best["properties"]["id"]),
        "reserved": mapping(rnd(reserved))["coordinates"],
    }
    return info, reserved


LANDMARK_DROP = 0.5  # an OSM building this much inside a landmark plot is dropped (else clipped)


def _rect(cx, cy, w, d, ang) -> Polygon:
    a = math.radians(ang)
    ux, uy, vx, vy = math.cos(a), math.sin(a), -math.sin(a), math.cos(a)
    return Polygon([(cx + sx * w / 2 * ux + sy * d / 2 * vx, cy + sx * w / 2 * uy + sy * d / 2 * vy)
                    for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))])


def city_gates(sl: str, raw_osm: dict, centerlines, clip, to_local) -> list[dict]:
    """The gates named in the boundary anchors, snapped to an OSM city_gate within 80 m and then
    to the nearest road through them. facingDeg points along the road, out of the city."""
    anchors = boundary_feature(sl).get("properties", {}).get("anchors", {})
    osm_gates = []
    for el in raw_osm.get("elements", []):
        t = el.get("tags") or {}
        if t.get("historic") != "city_gate" and t.get("barrier") != "city_gate":
            continue
        pts = [(el["lon"], el["lat"])] if el["type"] == "node" else [(q["lon"], q["lat"]) for q in el.get("geometry") or [] if q]
        if pts:
            loc = to_local(np.array(pts))
            osm_gates.append((f"{el['type']}/{el['id']}", Point(loc[:, 0].mean(), loc[:, 1].mean())))
    roads = [f for f in centerlines if f["properties"]["class"] not in FOOT_CLASSES]
    centre = clip.centroid
    gates = []
    for name, (lon, lat) in sorted(anchors.items(), key=lambda kv: kv[0]):
        p = Point(*to_local(np.array([[lon, lat]]))[0])
        src = "boundary anchor"
        near = [(g.distance(p), gid, g) for gid, g in osm_gates if g.distance(p) < 80]
        if near:
            _, gid, p = min(near, key=lambda t: t[0])
            src = f"osm {gid}"
        best = min(roads, key=lambda f: shape(f["geometry"]).distance(p))
        line = shape(best["geometry"])
        if line.distance(p) > 40:
            print(f"  gate {name}: no road within 40 m, skipped")
            continue
        on = nearest_points(line, p)[0]
        s0 = line.project(on)
        a, b = line.interpolate(max(s0 - 3, 0)), line.interpolate(min(s0 + 3, line.length))
        dx, dy = b.x - a.x, b.y - a.y
        if dx * (on.x - centre.x) + dy * (on.y - centre.y) < 0:  # point out of the city
            dx, dy = -dx, -dy
        gates.append({
            "id": re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-"), "name": name, "source": src,
            "at": [round(on.x, 2), round(on.y, 2)], "facingDeg": round(math.degrees(math.atan2(dy, dx)), 1),
            "road": best["properties"].get("name", best["properties"]["id"]), "roadWidth": best["properties"]["width"],
        })
    return gates


def load_landmarks(sl: str, feats, centerlines, raw_osm: dict, clip, roads, major, to_local) -> list[tuple[dict, Polygon, Polygon]]:
    """data/landmarks.curated.json -> [(placement info, plot, lane/walk avoid area)] inside this slice.
    The plot clears buildings; the avoid area is the plot minus the roads that stay open."""
    cur = json.loads((ROOT / "data/landmarks.curated.json").read_text(encoding="utf-8"))
    by_id = {f["properties"]["id"]: f for f in feats if f["properties"]["kind"] == "building"}
    roads_open = roads.buffer(1.0)
    major_open = major.buffer(1.0)
    out = []
    for c in cur["landmarks"]:
        r = c["reserve"]
        data = None
        if r == "auto":
            info, plot = hawa_mahal(centerlines, to_local)
            info["place"] = c.get("place")
            out.append((info, plot, plot))  # as before: the Hawa Mahal plot sits behind the kerb
            continue
        if "poly" in r:
            plot = Polygon(r["poly"])
        elif "rect" in r:
            plot = _rect(*r["rect"])
        elif "osm" in r:
            f = by_id.get(r["osm"])
            if f is None:
                print(f"  landmark {c['id']}: {r['osm']} not in this slice, skipped")
                continue
            plot = shape(f["geometry"]).buffer(r.get("pad", 0.0), join_style="mitre")
        elif r.get("walls"):
            lines = []
            for el in raw_osm.get("elements", []):
                t = el.get("tags") or {}
                if el["type"] == "way" and (t.get("barrier") == "city_wall" or t.get("historic") == "citywalls"):
                    pts = [(q["lon"], q["lat"]) for q in el.get("geometry") or [] if q]
                    if len(pts) >= 2:
                        lines.append((f"way/{el['id']}", LineString(to_local(np.array(pts)))))
            # Curated stretches OSM doesn't map yet (local metres, approximate; scripts/trace_wall.py).
            lines += [(c_ln["id"], LineString(c_ln["pts"])) for c_ln in r.get("lines", [])]
            lines = [(i, ln.intersection(clip)) for i, ln in sorted(lines, key=lambda t: t[0])]
            lines = [(i, piece) for i, ln in lines for piece in to_polys_lines(ln) if piece.length > 1]
            gates = city_gates(sl, raw_osm, centerlines, clip, to_local)
            for g in gates:  # curated fixes: position (local metres), passage width, arch count
                o = r.get("gates", {}).get(g["id"])
                if o:
                    g.update(o)
                    g["source"] += " + curated"
            across, along = r.get("gate", [12.0, 8.0])
            gate_plots = [_rect(*g["at"], 2 * along, g["roadWidth"] + 2 * across, g["facingDeg"]) for g in gates]
            plot = unary_union([ln.buffer(r.get("buffer", 4.0), cap_style="flat") for _, ln in lines] + gate_plots)
            data = {
                "lines": [{"id": i, "pts": [[round(x, 2), round(y, 2)] for x, y in ln.coords]} for i, ln in lines],
                "gates": gates,
            }
        else:
            raise ValueError(f"landmark {c['id']}: unknown reserve {r!r}")
        plot = plot.intersection(clip)
        if plot.is_empty or plot.area < 1:
            print(f"  landmark {c['id']}: outside this slice, skipped")
            continue
        avoid = plot.difference(major_open if c.get("closeRoads") else roads_open)
        if c.get("anchor"):
            anchor = c["anchor"]
        else:
            q = plot.centroid if plot.contains(plot.centroid) else plot.representative_point()
            anchor = [round(q.x, 2), round(q.y, 2)] if data is None else None
        info = {"id": c["id"], "name": c["name"], "place": c.get("place")}
        if anchor is not None:
            info["anchor"] = anchor
            info["facingDeg"] = c.get("facingDeg", -90)
        info["reserved"] = [[[round(x, 2), round(y, 2)] for x, y in q.exterior.coords] for q in to_polys(plot)]
        if data is not None:
            info["data"] = data
        out.append((info, plot, avoid))
        print(f"  landmark {c['id']}: plot {plot.area:.0f} m^2" + (f", {len(data['lines'])} wall lines, gates {[g['id'] for g in data['gates']]}" if data else ""))
    return out



def build_places(sl: str, feats_out: list, lms: list, to_local) -> list[dict]:
    """Info-card places: curated + discovered, each with a zone polygon, pin anchor and height."""
    cur_path = ROOT / "data/places.curated.json"
    raw_path = ROOT / "data/raw" / f"{sl}.places.json"
    if not cur_path.exists():
        return []
    curated = json.loads(cur_path.read_text(encoding="utf-8"))
    raw = json.loads(raw_path.read_text(encoding="utf-8")) if raw_path.exists() else {"curated": {}, "discovered": []}

    def zone_for(spec: str):
        kind, _, arg = spec.partition(":")
        if kind == "landmark":
            for info, plot, _ in lms:
                if info["id"] == arg:
                    a = info.get("anchor")
                    return plot, (Point(*a) if a and plot.buffer(1).contains(Point(*a)) else plot.representative_point())
            return None, None
        if kind == "osm":
            for f in feats_out:
                if f["properties"].get("id") == arg:
                    g = shape(f["geometry"])
                    return g, g.representative_point()
            return None, None
        if kind == "roads":
            parts = [shape(f["geometry"]) for f in feats_out
                     if f["properties"]["kind"] == "road" and f["properties"].get("name") == arg]
            if not parts:
                return None, None
            road = unary_union(parts)
            anchor = nearest_points(road, road.centroid)[0]
            return road.buffer(PLACE_FRONTAGE), anchor  # include the shop fronts on both sides
        if kind == "square":
            # A named square/roundabout: the convex hull of its named road pieces (covers the island too).
            parts = [shape(f["geometry"]) for f in feats_out
                     if f["properties"]["kind"] in ("road", "open") and f["properties"].get("name") == arg]
            if not parts:
                return None, None
            filled = unary_union(parts).convex_hull.buffer(2)
            return filled, filled.centroid
        if kind == "circle":
            x, y, r = (float(v) for v in arg.split(","))
            return Point(x, y).buffer(r, quad_segs=8), Point(x, y)
        return None, None

    places = []
    disc_by_title = {d["title"]: d for d in raw.get("discovered", [])}
    curated_titles = {c["wiki"] for c in curated["places"] if c.get("wiki")}
    curated_titles |= {v["title"] for v in raw["curated"].values() if v.get("title")}
    for c in curated["places"]:
        zone, anchor = zone_for(c["zone"])
        if zone is None:
            print(f"  place {c['id']}: zone {c['zone']!r} not found in this slice, skipped")
            continue
        res = raw["curated"].get(c["wiki"], {}) if c.get("wiki") else {}
        places.append({
            "id": c["id"], "name": c["name"], "nameHi": c.get("nameHi"),
            "wiki": None if not c.get("wiki") or res.get("missing") else res.get("title", c["wiki"]),
            "qid": res.get("qid") or disc_by_title.get(c.get("wiki"), {}).get("qid"), "blurb": c["blurb"], "review": bool(c.get("review")),
            "priority": c.get("priority", 1), "height": c.get("height", 10), "zone": zone, "anchor": anchor,
        })
    for d in raw.get("discovered", []):
        if d["title"] in curated_titles:
            continue  # a curated place (e.g. a hand-built landmark) already covers this article
        pt = Point(*to_local(np.array([[d["lon"], d["lat"]]]))[0])
        slug = re.sub(r"[^a-z0-9]+", "-", d["title"].lower()).strip("-")
        places.append({
            "id": slug, "name": d["title"], "nameHi": d.get("nameHi"), "wiki": d["title"], "qid": d.get("qid"),
            "blurb": f"{d['title']} — see Wikipedia.", "review": False, "priority": 2, "height": 10,
            "zone": pt.buffer(15, quad_segs=8), "anchor": pt,
        })

    # Higher-priority zones win where they overlap (e.g. the Badi Chaupar circle over the bazaar roads).
    taken = Polygon()
    for p in sorted(places, key=lambda p: -p["priority"]):
        p["zone"] = p["zone"].difference(taken)
        taken = taken.union(p["zone"])

    fwd = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
    inv = Transformer.from_crs("EPSG:32643", "EPSG:4326", always_xy=True)
    ox, oy = fwd.transform(ORIGIN_LON, ORIGIN_LAT)

    out = []
    for p in places:
        lon, lat = inv.transform(p["anchor"].x + ox, p["anchor"].y + oy)
        p["lonlat"] = [round(lon, 6), round(lat, 6)]
        polys = to_polys(p["zone"].simplify(0.5))
        out.append({**{k: v for k, v in p.items() if k not in ("zone", "anchor")},
                    "anchor": [round(p["anchor"].x, 2), round(p["anchor"].y, 2)],
                    "zone": [[[round(x, 2), round(y, 2)] for x, y in q.exterior.coords] for q in polys]})
    return out


# --- lane graph (p2-traffic) --------------------------------------------------------------
# A directed lane graph for LEFT-hand traffic, from the OSM centrelines. Written to
# data/build/<slice>.lanes.json and loaded by src/actors/lanes.ts. Lanes are offset to the
# left of the centreline (two-way roads) or split into a left and right lane (wide one-ways),
# trimmed back at junctions and joined there by short Bezier connectors.
LANE_SNAP = 1.5  # m; a dangling road end this close to another road is joined to it
LANE_MIN_EDGE = 1.5  # m; edges shorter than this collapse into a single node
LANE_MIN_NETWORK = 40.0  # m; drop disconnected road fragments shorter than this in total
LANE_BOUNDARY = 2.0  # m; a road end this close to the slice edge is a source / sink
RING_NAME = "Badi Chaupar"
WALK_OFF = 0.9  # m; pedestrians walk this far out from a shop front
WALK_HAWA = 2.6  # m; ... and this far out from the Hawa Mahal facade line (in front of the plinth step)
FOOT_CLASSES = {"pedestrian", "footway", "path", "steps"}
LANE_CLASS = {**{c: 0 for c in MAIN_ROADS}, "unclassified": 1, "residential": 1, "living_street": 2, "service": 2}


def _offset_left(cs: list[tuple[float, float]], d: float) -> list[tuple[float, float]]:
    """Offset a polyline by d to its LEFT (mitred, miter clamped to 2d)."""
    if abs(d) < 1e-9:
        return list(cs)
    out = []
    for i in range(len(cs)):
        ns = []
        for a, b in ((i - 1, i), (i, i + 1)):
            if 0 <= a and b < len(cs):
                dx, dy = cs[b][0] - cs[a][0], cs[b][1] - cs[a][1]
                n = math.hypot(dx, dy) or 1.0
                ns.append((-dy / n, dx / n))
        nx, ny = sum(n[0] for n in ns) / len(ns), sum(n[1] for n in ns) / len(ns)
        k = math.hypot(nx, ny) or 1.0
        nx, ny = nx / k, ny / k
        cos_half = max(0.5, nx * ns[0][0] + ny * ns[0][1])
        out.append((cs[i][0] + nx * d / cos_half, cs[i][1] + ny * d / cos_half))
    return out


def _substring(cs: list[tuple[float, float]], a: float, b: float) -> list[tuple[float, float]]:
    line = LineString(cs)
    from shapely.ops import substring

    sub = substring(line, a, b)
    return list(sub.coords) if isinstance(sub, LineString) else [tuple(sub.coords[0])] * 2


def _bezier(p0, d0, p2, d2, uturn=False) -> list[tuple[float, float]]:
    dist = math.hypot(p2[0] - p0[0], p2[1] - p0[1])
    k = (1.3 if uturn else 0.4) * max(dist, 0.5)
    c1 = (p0[0] + d0[0] * k, p0[1] + d0[1] * k)
    c2 = (p2[0] - d2[0] * k, p2[1] - d2[1] * k)
    n = max(2, min(10, math.ceil((dist * (2 if uturn else 1)) / 1.5)))
    pts = []
    for i in range(n + 1):
        t = i / n
        u = 1 - t
        pts.append((u**3 * p0[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t**3 * p2[0],
                    u**3 * p0[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t**3 * p2[1]))
    return pts


def _unit(ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    n = math.hypot(dx, dy) or 1.0
    return dx / n, dy / n


def build_lanes(centerlines, raw_osm: dict, clip, roads, buildings: list, to_local, landmark) -> dict:
    """`buildings`: building polygons (plus reserved landmark plots). Queried through STRtrees,
    never unioned: a union of the whole city's ~30k footprints exhausts memory."""
    tl = time.time()
    tags = {f"way/{el['id']}": el.get("tags", {}) for el in raw_osm.get("elements", []) if el["type"] == "way"}

    def oneway_of(wid: str) -> int:
        t = tags.get(wid, {})
        ow = t.get("oneway")
        if ow is None and t.get("junction") in ("roundabout", "circular"):
            ow = "yes"
        return 1 if ow in ("yes", "1", "true") else -1 if ow == "-1" else 0

    # 1. road parts as vertex lists (2 dp, the same rounding as the OSM step, so shared nodes match)
    parts: list[dict] = []
    for f in sorted(centerlines, key=lambda f: f["properties"]["id"]):
        g = shape(f["geometry"])
        lines = [g] if isinstance(g, LineString) else [x for x in getattr(g, "geoms", []) if isinstance(x, LineString)]
        p = f["properties"]
        for ln in lines:
            cs: list[tuple[float, float]] = []
            for x, y in ln.coords:
                q = (round(x, 2), round(y, 2))
                if not cs or q != cs[-1]:
                    cs.append(q)
            if len(cs) >= 2:
                parts.append({"cs": cs, "id": p["id"], "cls": p["class"], "w": float(p["width"]),
                              "name": p.get("name"), "ow": oneway_of(p["id"])})

    # 2. snap dangling ends onto nearby roads (insert a vertex there)
    def counts():
        c: dict = {}
        for pt in parts:
            for q in set(pt["cs"]):
                c[q] = c.get(q, 0) + 1
        return c

    cnt = counts()
    part_tree = shapely.STRtree([LineString(pt["cs"]) for pt in parts])  # ends move < LANE_SNAP, so pad the query
    for pi, pt in enumerate(parts):
        for end in (0, -1):
            q = pt["cs"][end]
            if cnt[q] > 1 or clip.exterior.distance(Point(q)) < LANE_BOUNDARY:
                continue
            best = None
            pad = 3 * LANE_SNAP
            for oi in sorted(part_tree.query(shapely.box(q[0] - pad, q[1] - pad, q[0] + pad, q[1] + pad)).tolist()):
                other = parts[oi]
                if oi == pi:
                    continue
                ol = LineString(other["cs"])
                d = ol.distance(Point(q))
                if d < LANE_SNAP and (best is None or d < best[0]):
                    best = (d, oi, ol.project(Point(q)))
            if best is None:
                continue
            _, oi, s = best
            ocs = parts[oi]["cs"]
            near = min(ocs, key=lambda v: math.hypot(v[0] - q[0], v[1] - q[1]))
            if math.hypot(near[0] - q[0], near[1] - q[1]) < LANE_SNAP:
                target = near
            else:
                ip = LineString(ocs).interpolate(s)
                target = (round(ip.x, 2), round(ip.y, 2))
                acc = 0.0
                for k in range(len(ocs) - 1):
                    seg = math.hypot(ocs[k + 1][0] - ocs[k][0], ocs[k + 1][1] - ocs[k][1])
                    if acc + seg >= s:
                        ocs.insert(k + 1, target)
                        break
                    acc += seg
            pt["cs"][end] = target
            cnt = counts()

    print(f"    lanes: snapped ends ({time.time() - tl:.1f}s)", flush=True)

    # 3. split at nodes (shared vertices and ends) into undirected edges
    node_of: dict = {}
    nodes: list[list[float]] = []

    def node(q):
        if q not in node_of:
            node_of[q] = len(nodes)
            nodes.append([q[0], q[1]])
        return node_of[q]

    edges: list[dict] = []
    for pt in parts:
        cs = pt["cs"]
        cur = [cs[0]]
        for q in cs[1:]:
            cur.append(q)
            if cnt[q] > 1 or q == cs[-1]:
                if len(cur) >= 2:
                    edges.append({**{k: v for k, v in pt.items() if k != "cs"}, "cs": cur, "a": node(cur[0]), "b": node(cur[-1])})
                cur = [q]

    # 4. collapse very short edges (merge their end nodes)
    parent = list(range(len(nodes)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for e in edges:
        if LineString(e["cs"]).length < LANE_MIN_EDGE:
            parent[find(e["b"])] = find(e["a"])
    kept = []
    for e in edges:
        a, b = find(e["a"]), find(e["b"])
        if a == b:
            continue
        cs = list(e["cs"])
        cs[0], cs[-1] = tuple(nodes[a]), tuple(nodes[b])
        kept.append({**e, "a": a, "b": b, "cs": cs})
    edges = kept

    # 5. never drive through a building: drop edges whose lanes would cross one (mapped roads
    #    sometimes run under OSM / Overture footprints), then drop small disconnected fragments
    solid = [g for g in (b.buffer(-0.1) for b in buildings) if not g.is_empty]
    solid_tree = shapely.STRtree(solid)

    def solid_area(body) -> float:
        # footprints don't overlap, so the summed overlaps equal the overlap with their union
        return sum(body.intersection(solid[i]).area for i in solid_tree.query(body))

    blocked_edges = 0
    kept = []
    for e in edges:
        offs = [0.22 * e["w"], -0.22 * e["w"]] if e["ow"] else [e["w"] / 4, -e["w"] / 4]
        # a vehicle body (about 0.6 m either side of its lane) must not enter a footprint
        if any(solid_area(LineString(_offset_left(e["cs"], o)).buffer(0.6)) > 0.3 for o in offs):
            blocked_edges += 1
            continue
        kept.append(e)
    edges = kept
    comp = list(range(len(nodes)))

    def cfind(i):
        while comp[i] != i:
            comp[i] = comp[comp[i]]
            i = comp[i]
        return i

    for e in edges:
        comp[cfind(e["a"])] = cfind(e["b"])
    total: dict = {}
    for e in edges:
        total[cfind(e["a"])] = total.get(cfind(e["a"]), 0.0) + LineString(e["cs"]).length
    dropped = [e for e in edges if total[cfind(e["a"])] < LANE_MIN_NETWORK]
    edges = [e for e in edges if total[cfind(e["a"])] >= LANE_MIN_NETWORK]

    print(f"    lanes: {len(edges)} edges, {blocked_edges} blocked ({time.time() - tl:.1f}s)", flush=True)

    # 6. the roundabout: one-way edges on the Badi Chaupar circle
    ring_pts = [q for e in edges if e["name"] == RING_NAME for q in e["cs"]]
    rc = (sum(q[0] for q in ring_pts) / len(ring_pts), sum(q[1] for q in ring_pts) / len(ring_pts)) if ring_pts else (0.0, 0.0)
    rr = sum(math.hypot(q[0] - rc[0], q[1] - rc[1]) for q in ring_pts) / max(1, len(ring_pts))
    for e in edges:
        e["ring"] = bool(ring_pts) and e["ow"] != 0 and all(abs(math.hypot(q[0] - rc[0], q[1] - rc[1]) - rr) < 8 for q in e["cs"])

    degree: dict = {}
    for ei, e in enumerate(edges):
        degree.setdefault(e["a"], []).append(ei)
        degree.setdefault(e["b"], []).append(ei)
    boundary = {n for n in degree if clip.exterior.distance(Point(nodes[n])) < LANE_BOUNDARY}

    def away(ei, n):
        """Unit direction of edge ei leaving node n."""
        cs = edges[ei]["cs"]
        if edges[ei]["a"] == n:
            return _unit(*cs[0], *cs[1])
        return _unit(*cs[-1], *cs[-2])

    def trim(ei, n):
        e = edges[ei]
        length = LineString(e["cs"]).length
        inc = degree[n]
        if len(inc) == 1:
            return 0.0 if n in boundary else min(e["w"] / 4 + 1.0, 0.4 * length)
        u = away(ei, n)
        t = 1.0
        for fi in inc:
            if fi == ei:
                continue
            v = away(fi, n)
            dot = u[0] * v[0] + u[1] * v[1]
            sin = abs(u[0] * v[1] - u[1] * v[0])
            t = max(t, edges[fi]["w"] / 2 * (1.0 if dot >= 0 else sin) + 0.75)
        return min(t, 0.42 * length)

    # 7. lanes on the directed edges
    inside = clip.buffer(-1.5).intersection(roads.buffer(0.2))
    lanes: list[dict] = []
    by_dir: dict = {}  # (edge, forward) -> [lane ids], index 0 = left lane
    for ei, e in enumerate(edges):
        dirs = [True] if e["ow"] == 1 else [False] if e["ow"] == -1 else [True, False]
        for fwd in dirs:
            cs = e["cs"] if fwd else e["cs"][::-1]
            a, b = (e["a"], e["b"]) if fwd else (e["b"], e["a"])
            w = e["w"]
            offs = ([0.22 * w, -0.22 * w] if w >= 10 else [0.0]) if e["ow"] else [w / 4]
            ids = []
            for off in offs:
                oc = _offset_left(cs, off)
                length = LineString(oc).length
                t0, t1 = trim(ei, a), trim(ei, b)
                if length - t0 - t1 < 0.5:
                    t0 = t1 = max(0.0, (length - 0.5) / 2)
                pts = _substring(oc, t0, length - t1)
                if a in boundary or b in boundary:
                    # end the lane inside the diorama (offset lanes at an oblique slice edge poke out)
                    inner = to_polys_lines(LineString(pts).intersection(inside))
                    if inner:
                        pts = list(max(inner, key=lambda g: g.length).coords)
                ids.append(len(lanes))
                lanes.append({"pts": pts, "a": a, "b": b, "edge": ei, "fwd": fwd, "cls": LANE_CLASS.get(e["cls"], 2),
                              "w": w, "ring": e["ring"], "conn": False, "next": []})
            by_dir[(ei, fwd)] = ids

    # 8. connectors at every node
    n_road = len(lanes)
    for n, inc in degree.items():
        if n in boundary:
            continue  # sources and sinks
        ins = [(ei, fwd) for ei in inc for fwd in (True, False) if (ei, fwd) in by_dir and (edges[ei]["b"] if fwd else edges[ei]["a"]) == n]
        outs = [(ei, fwd) for ei in inc for fwd in (True, False) if (ei, fwd) in by_dir and (edges[ei]["a"] if fwd else edges[ei]["b"]) == n]
        dead_end = len(inc) == 1
        for ein in ins:
            for eout in outs:
                uturn = ein[0] == eout[0]
                if uturn and not dead_end:
                    continue
                Ls, Ms = by_dir[ein], by_dir[eout]
                for i, li in enumerate(Ls):
                    for j, mi in enumerate(Ms):
                        if not (len(Ls) == 1 or len(Ms) == 1 or i == j):
                            continue
                        L, M = lanes[li], lanes[mi]
                        p0, p2 = L["pts"][-1], M["pts"][0]
                        d0 = _unit(*L["pts"][-2], *p0)
                        d2 = _unit(*p2, *M["pts"][1])
                        turn = math.degrees(math.atan2(d0[0] * d2[1] - d0[1] * d2[0], d0[0] * d2[0] + d0[1] * d2[1]))
                        if abs(turn) > 150 and not uturn:
                            continue
                        cid = len(lanes)
                        lanes.append({"pts": _bezier(p0, d0, p2, d2, uturn), "a": n, "b": n, "edge": -1, "cls": M["cls"],
                                      "w": min(L["w"], M["w"]), "ring": L["ring"] and M["ring"], "conn": True,
                                      "yield": (not L["ring"]) and M["ring"], "next": [mi], "u": uturn})
                        L["next"].append(cid)

    # 9. pedestrian walks: in front of street-facing building edges, along footways, and the Hawa Mahal front
    print(f"    lanes: {len(lanes)} lanes ({time.time() - tl:.1f}s)", flush=True)
    bgrid = [b.buffer(0.45) for b in buildings]  # walkers sway up to 0.3 m off the line
    bgrid_tree = shapely.STRtree(bgrid)
    walk_clip = shapely.prepared.prep(clip.buffer(-1.0))
    walk_clip_g = clip.buffer(-1.0)
    walks: list[list[tuple[float, float]]] = []
    busy: list[int] = []  # 1 = a bazaar shop front (or the Hawa Mahal): busier with shoppers

    def keep_walk(cs, bazaar=False):
        line = LineString(cs)
        near = bgrid_tree.query(line)
        if len(near):
            line = line.difference(unary_union([bgrid[i] for i in near]))
        if not walk_clip.contains(line):
            line = line.intersection(walk_clip_g)
        for piece in to_polys_lines(line):
            if piece.length >= 2.0:
                walks.append(list(piece.coords))
                busy.append(1 if bazaar else 0)

    th = math.radians(landmark["facingDeg"])
    fx, fy = math.cos(th), math.sin(th)
    ax, ay = landmark["anchor"][0] + fx * WALK_HAWA, landmark["anchor"][1] + fy * WALK_HAWA
    half = landmark["width"] / 2 - 1.0
    keep_walk([(ax + fy * half, ay - fx * half), (ax - fy * half, ay + fx * half)], True)
    return {"edges": edges, "lanes": lanes, "nodes": nodes, "boundary": boundary, "ring": (rc, rr), "walks": walks, "busy": busy,
            "dropped": dropped, "blocked": blocked_edges, "n_road": n_road, "keep_walk": keep_walk}


def to_polys_lines(geom) -> list[LineString]:
    if geom.is_empty:
        return []
    if isinstance(geom, LineString):
        return [geom]
    if hasattr(geom, "geoms"):
        return [p for g in geom.geoms for p in to_polys_lines(g)]
    return []


def _delta_dm(pts) -> list[int]:
    """Polyline as integers: first point in decimetres, then decimetre steps (small numbers gzip well)."""
    out, px, py = [], 0, 0
    for x, y in pts:
        qx, qy = round(x * 10), round(y * 10)
        out += [qx - px, qy - py]
        px, py = qx, qy
    return out


def finish_lanes(sl: str, lg: dict, out_feats: list, raw_osm: dict, to_local, clip, roads, compact: bool = False) -> None:
    """Add walks from building fronts / footways, check lanes against roads and buildings, write JSON.

    compact (city slices): format v2 = road lanes only, delta-encoded; junction connectors are
    listed as targets and rebuilt in the app (src/actors/lanes.ts expandLanes, same Bezier).
    Walks are not written here: they go into the chunk files (write_chunks)."""
    keep_walk = lg["keep_walk"]
    for f in out_feats:
        pr = f["properties"]
        if pr["kind"] != "building" or not pr.get("front"):
            continue
        ring = f["geometry"]["coordinates"][0]
        for i in pr["front"]:
            (x1, y1), (x2, y2) = ring[i], ring[i + 1]
            length = math.hypot(x2 - x1, y2 - y1)
            if length < 2.5:
                continue
            ux, uy = (x2 - x1) / length, (y2 - y1) / length
            nx, ny = uy, -ux  # outward for CCW
            a = (x1 + ux * 0.3 + nx * WALK_OFF, y1 + uy * 0.3 + ny * WALK_OFF)
            b = (x2 - ux * 0.3 + nx * WALK_OFF, y2 - uy * 0.3 + ny * WALK_OFF)
            keep_walk([a, b], bool(pr.get("bazaar")))
    for el in sorted(raw_osm.get("elements", []), key=lambda e: e["id"]):
        if el["type"] != "way" or el.get("tags", {}).get("highway") not in FOOT_CLASSES:
            continue
        coords = [(p["lon"], p["lat"]) for p in el.get("geometry", []) if p]
        if len(coords) < 2 or el["tags"].get("area") == "yes":
            continue
        keep_walk([tuple(c) for c in to_local(np.array(coords))])

    # sanity: how much of every lane lies on the road surface / inside a building
    bld = [g for g in (shape(f["geometry"]).buffer(-0.2) for f in out_feats if f["properties"]["kind"] == "building") if not g.is_empty]
    road_area = roads.buffer(0.3)
    shapely.prepare(road_area)
    samples = []
    for L in lg["lanes"]:
        line = LineString(L["pts"])
        samples.extend(line.interpolate(k) for k in range(int(line.length) + 1))
    pts = np.array(samples, dtype=object)
    total = len(pts)
    xy = shapely.get_coordinates(pts) if total else np.zeros((0, 2))
    off_road = int(total - shapely.contains_xy(road_area, xy[:, 0], xy[:, 1]).sum()) if total else 0
    in_bld = len(np.unique(shapely.STRtree(bld).query(pts, predicate="within")[0])) if total and bld else 0

    nodes, lanes = lg["nodes"], lg["lanes"]
    used = sorted({n for L in lanes for n in (L["a"], L["b"])})
    remap = {n: i for i, n in enumerate(used)}
    r1 = lambda v: round(v, 1)
    if compact:
        n_road = lg["n_road"]
        road = []
        for L in lanes[:n_road]:
            conns = [lanes[c] for c in L["next"]]
            e = {"p": _delta_dm(L["pts"]), "a": remap[L["a"]], "b": remap[L["b"]], "c": L["cls"], "w": L["w"],
                 "n": [C["next"][0] for C in conns]}
            u = [i for i, C in enumerate(conns) if C.get("u")]
            if u:
                e["u"] = u
            if L["ring"]:
                e["r"] = 1
            road.append(e)
        out = {
            "v": 2, "slice": sl,
            "note": "Lane graph v2 (build_slice.py): road lanes only. p = delta decimetres (first point absolute), "
                    "n = road lanes reachable through a junction (connector curves are rebuilt in the app), "
                    "u = indices into n that are U-turns, r = Badi Chaupar ring. Walks live in the chunk files.",
            "ring": {"c": [r1(lg["ring"][0][0]), r1(lg["ring"][0][1])], "r": r1(lg["ring"][1])},
            "nodes": [[r1(nodes[n][0]), r1(nodes[n][1]), 1 if n in lg["boundary"] else 0] for n in used],
            "lanes": road,
        }
        path = ROOT / "data/build" / sl / "lanes.json"
        path.write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
        print(f"Lanes (compact): {n_road} road lanes, {len(lanes) - n_road} connectors rebuilt in the app; "
              f"{len(lg['walks'])} walks to chunks; {off_road}/{total} lane samples off the road surface, "
              f"{in_bld} inside buildings; {path.stat().st_size // 1024} KB")
        return
    out = {
        "slice": sl,
        "note": "Lane graph for left-hand traffic (build_slice.py). Lane: p=flat [x,y,...] polyline (local metres), "
                "n=next lane ids, a/b=from/to node, c=class (0 main, 1 residential, 2 service/lane), w=road width, "
                "j=junction connector, r=on the Badi Chaupar ring, y=give way (enters the ring). Node: [x, y, 1 if slice edge]. "
                "walks: pedestrian polylines; busy: 1 for walks along bazaar shop fronts.",
        "ring": {"c": [r1(lg["ring"][0][0]), r1(lg["ring"][0][1])], "r": r1(lg["ring"][1])},
        "nodes": [[r1(nodes[n][0]), r1(nodes[n][1]), 1 if n in lg["boundary"] else 0] for n in used],
        "lanes": [
            {"p": [r1(v) for q in L["pts"] for v in q], "n": L["next"], "a": remap[L["a"]], "b": remap[L["b"]],
             "c": L["cls"], "w": L["w"],
             **({"j": 1} if L["conn"] else {}), **({"r": 1} if L["ring"] else {}), **({"y": 1} if L.get("yield") else {})}
            for L in lanes
        ],
        "walks": [[r1(v) for q in w for v in q] for w in lg["walks"]],
        "busy": lg["busy"],
    }
    path = (ROOT / "data/build" / sl / "lanes.json") if (ROOT / "data/build" / sl).is_dir() else (ROOT / "data/build" / f"{sl}.lanes.json")
    path.write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
    print(f"Lanes: {lg['n_road']} road lanes + {len(lanes) - lg['n_road']} connectors on {len(lg['edges'])} edges "
          f"(dropped {len(lg["dropped"])} fragment edges, {lg["blocked"]} through buildings); {len(out['walks'])} walks; "
          f"{off_road}/{total} lane samples off the road surface, {in_bld} inside buildings; "
          f"ring centre {out['ring']['c']} r={out['ring']['r']}; {path.stat().st_size // 1024} KB")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--slice", default="slice1")
    args = ap.parse_args()
    sl = args.slice
    sys.stdout.reconfigure(line_buffering=True)  # progress shows up as it happens
    # Big slices are written as streamed chunks (data/build/<slice>/...); small ones as one file.
    chunked = boundary_feature(sl).get("properties", {}).get("chunked", False)

    osm = json.loads((ROOT / "data/build" / f"{sl}.osm.geojson").read_text(encoding="utf-8"))
    ov = json.loads((ROOT / "data/raw" / f"{sl}.overture.geojson").read_text(encoding="utf-8"))

    utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
    ox, oy = utm.transform(ORIGIN_LON, ORIGIN_LAT)

    def to_local(c: np.ndarray) -> np.ndarray:
        ux, uy = utm.transform(c[:, 0], c[:, 1])
        return np.column_stack([np.asarray(ux) - ox, np.asarray(uy) - oy])

    clip = shapely.transform(load_boundary(sl), to_local)

    feats = osm["features"]
    by_kind = lambda *k: [f for f in feats if f["properties"]["kind"] in k]
    centerlines = by_kind("centerline")
    road_parts = [shape(f["geometry"]) for f in by_kind("road")]
    t0 = time.time()
    roads = unary_union(road_parts)
    major_parts = [shape(f["geometry"]) for f in by_kind("road") if f["properties"].get("class") in MAIN_ROADS]
    open_parts = [shape(f["geometry"]) for f in by_kind("open", "green", "water")]
    foot_parts = [shape(f["geometry"]) for f in by_kind("footway")]
    # Small holes enclosed by road polygons are roundabouts / traffic islands (e.g. the
    # Badi Chaupar circle), never building plots.
    island_parts = [Polygon(h) for r in to_polys(roads) for h in r.interiors if Polygon(h).area < ISLAND_MAX]
    road_ix = NearIndex(road_parts)
    major_ix = NearIndex(major_parts)
    print(f"  roads: {len(road_parts)} pieces, {len(island_parts)} islands ({time.time() - t0:.1f}s)")

    raw_osm = json.loads((ROOT / "data/raw" / f"{sl}.osm.json").read_text(encoding="utf-8"))
    lms = load_landmarks(sl, feats, centerlines, raw_osm, clip, roads, unary_union(major_parts), to_local)
    landmark = next(info for info, _, _ in lms if info["id"] == "hawaMahal")  # lanes / walks use it
    plots = [plot for _, plot, _ in lms]
    plot_tree = shapely.STRtree(plots)

    # --- buildings: OSM first (minus the landmark plots) ---------------------------
    worship = worship_tags(raw_osm)
    buildings: list[tuple[Polygon, dict]] = []
    cleared = clipped = 0
    for f in by_kind("building"):
        for i, p in enumerate(to_polys(shape(f["geometry"]))):
            props = {k: v for k, v in f["properties"].items() if k in ("id", "source", "name", "levels")}
            if props["id"] in worship:
                props["worship"] = worship[props["id"]]
            if i:
                props["id"] += f"#{i}"
            hits = [plots[j] for j in plot_tree.query(p) if plots[j].intersects(p)]
            if hits:
                inside = unary_union(hits)
                if p.intersection(inside).area > LANDMARK_DROP * p.area:
                    cleared += 1
                    continue
                parts = [q for q in to_polys(p.difference(inside)) if q.area >= MIN_AREA]
                if not parts:
                    cleared += 1
                    continue
                p = max(parts, key=lambda q: q.area)
                clipped += 1
            buildings.append((p, props))
    print(f"  landmark plots: {cleared} OSM buildings cleared, {clipped} clipped")

    # --- then Overture where OSM has nothing (spatial index, no growing union) --
    t0 = time.time()
    static_block = NearIndex([p for p, _ in buildings] + road_parts + island_parts + plots)
    accepted = GridIndex()
    clip_prep = shapely.prepared.prep(clip)
    added = skipped = 0
    for n, f in enumerate(ov["features"]):
        pr = f["properties"]
        src = ((pr.get("sources") or [{}])[0] or {}).get("dataset", "")
        if src == "OpenStreetMap":
            continue  # already have OSM directly (and fresher)
        tag = {"Google Open Buildings": "google", "Microsoft ML Buildings": "microsoft", "Esri Community Maps": "esri"}.get(src, "other")
        # Machine-traced outlines are jagged; simplify so walls read as clean planes.
        geom = shapely.transform(shape(f["geometry"]), to_local).simplify(SIMPLIFY, preserve_topology=True)
        if not clip_prep.contains(geom):
            if not clip_prep.intersects(geom):
                continue
            geom = geom.intersection(clip)
        for i, p in enumerate(to_polys(geom)):
            if p.area < MIN_AREA:
                continue
            cands = static_block.near(p) + accepted.near(p)
            local = unary_union(cands) if cands else None
            if local is not None and p.intersection(local).area > OVERLAP_MAX * p.area:
                skipped += 1
                continue
            if local is not None:
                parts = to_polys(p.difference(local))
                p = max(parts, key=lambda q: q.area) if parts else None
            if p is None or p.area < MIN_AREA:
                continue
            # Overture keeps its GERS id on the feature, not in properties.
            oid = f.get("id") or pr.get("id") or f"idx{n}"
            props = {"id": f"overture/{oid}" + (f"#{i}" if i else ""), "source": f"overture:{tag}"}
            if pr.get("num_floors"):
                props["levels"] = float(pr["num_floors"])
            buildings.append((p, props))
            accepted.add(p)
            added += 1
    print(f"  overture: +{added} buildings, {skipped} overlapping skipped ({time.time() - t0:.1f}s)")
    del ov  # the raw city file is large; free it before the heavier steps

    # --- frontage fill along main bazaars --------------------------------------
    t0 = time.time()
    rng = random.Random(f"{sl}-frontage")
    fill_static = NearIndex([p for p, _ in buildings] + road_parts + island_parts + plots + open_parts
                            + [g.buffer(0.5) for g in foot_parts])
    lots_ix = GridIndex()
    generated = 0
    for f in sorted(centerlines, key=lambda f: f["properties"]["id"]):
        if f["properties"]["class"] not in MAIN_ROADS:
            continue
        line = shape(f["geometry"])
        if not isinstance(line, LineString) or line.length < LOT_MIN:
            continue
        hw = f["properties"]["width"] / 2
        inner, outer = hw + FILL_SETBACK, hw + FILL_SETBACK + FILL_DEPTH
        strip = line.buffer(outer, cap_style="flat").difference(line.buffer(inner, cap_style="flat"))
        cands = fill_static.near(strip, 1.0) + lots_ix.near(strip, 1.0)
        if cands:
            strip = strip.difference(unary_union(cands).buffer(0.5))
        strip = strip.intersection(clip)
        for part in to_polys(strip):
            for lot in cut_lots(part, line, outer + 5, rng):
                buildings.append((lot, {"id": f"gen/{generated}", "source": "generated"}))
                lots_ix.add(lot.buffer(0.3))
                generated += 1
    print(f"  frontage: {generated} generated lots ({time.time() - t0:.1f}s)")

    # --- fronts, orientation ----------------------------------------------------
    t0 = time.time()
    ground_feats = [f for f in feats if f["properties"]["kind"] not in ("building", "centerline")]
    bld_feats = []
    for poly, props in buildings:
        # Inset slightly so neighbours never share a coplanar wall (z-fighting stripes).
        inset = to_polys(poly.buffer(-INSET, join_style="mitre"))
        if not inset:
            continue
        poly = orient(rnd(max(inset, key=lambda q: q.area)), 1.0)  # CCW exterior
        if not poly.is_valid or poly.area < MIN_AREA:
            continue
        fronts, bazaar = front_edges(poly, road_ix, major_ix)
        props = {"kind": "building", **props, "front": fronts}
        if bazaar:
            props["bazaar"] = True
        bld_feats.append({"type": "Feature", "geometry": mapping(poly), "properties": props})
    print(f"  fronts: {len(bld_feats)} buildings ({time.time() - t0:.1f}s)")
    print(f"  bazaar streets: {tag_bazaars(bld_feats, centerlines)} buildings tagged")

    # Kerbs: the outline of the merged road network (not each overlapping road piece).
    kerb = roads.boundary.intersection(clip.buffer(-0.5))
    kerb_feats = []
    if not kerb.is_empty:
        kerb_feats.append({"type": "Feature", "geometry": mapping(rnd(kerb.simplify(0.2))), "properties": {"kind": "kerb", "id": "kerbs"}})

    out_feats = ground_feats + bld_feats + kerb_feats
    order = ["open", "green", "water", "footway", "road", "building", "kerb"]
    out_feats.sort(key=lambda f: (order.index(f["properties"]["kind"]), f["properties"]["id"]))
    src_count: dict[str, int] = {}
    for f in bld_feats:
        s0 = f["properties"]["source"].split(":")[0]
        src_count[s0] = src_count.get(s0, 0) + 1
    fronted = sum(1 for f in bld_feats if f["properties"].get("front"))

    meta = {
        "slice": sl,
        "crs": "local metres from EPSG:32643, origin Badi Chaupar",
        "origin": [ORIGIN_LON, ORIGIN_LAT],
        "attribution": "(c) OpenStreetMap contributors (ODbL); Overture Maps Foundation (ODbL), incl. Google Open Buildings and Microsoft ML Buildings",
        # The diorama base: slice boundary in local metres, CCW, closed.
        "boundary": [[round(x, 2), round(y, 2)] for x, y in orient(clip, 1.0).exterior.coords],
    }
    places = build_places(sl, out_feats, lms, to_local)
    print(f"Places: {[p['id'] + ('' if p['wiki'] else ' (blurb only)') for p in places]}")

    if not chunked:
        (ROOT / "data/build" / f"{sl}.geojson").write_text(
            json.dumps({"type": "FeatureCollection", "properties": meta, "features": out_feats}, separators=(",", ":")), encoding="utf-8")
        (ROOT / "data/build" / f"{sl}.places.json").write_text(json.dumps({"places": places}, ensure_ascii=False, indent=1), encoding="utf-8")
        (ROOT / "data/build" / f"{sl}.landmarks.json").write_text(json.dumps({"landmarks": [i for i, _, _ in lms]}, indent=2), encoding="utf-8")

    # Lane graph + pedestrian walks for the traffic system (p2-traffic).
    t0 = time.time()
    if chunked:
        (ROOT / "data/build" / sl).mkdir(parents=True, exist_ok=True)
    bld_polys = [shape(f["geometry"]) for f in bld_feats] + [q for _, _, avoid in lms for q in to_polys(avoid)]
    lg = build_lanes(centerlines, raw_osm, clip, roads, bld_polys, to_local, landmark)
    finish_lanes(sl, lg, out_feats, raw_osm, to_local, clip, roads, compact=chunked)
    print(f"  lanes ({time.time() - t0:.1f}s)")
    if chunked:
        write_chunks(sl, meta, ground_feats, bld_feats, kerb, clip, places, [i for i, _, _ in lms], osm_names(centerlines),
                     walks=(lg["walks"], lg["busy"]))
    print(f"Buildings by source {src_count} (overture added {added}, skipped as overlapping {skipped}); "
          f"{fronted} with street fronts")
    print(f"Hawa Mahal anchor {landmark['anchor']} facing {landmark['facingDeg']} deg on '{landmark['street']}'")


def osm_names(centerlines) -> list[dict]:
    """Named streets for the search box: one representative point per name."""
    by: dict[str, list] = {}
    for f in centerlines:
        n = f["properties"].get("name")
        if n:
            by.setdefault(n, []).append(shape(f["geometry"]))
    out = []
    for n, gs in sorted(by.items()):
        u = unary_union(gs)
        pt = u.interpolate(u.length / 2) if hasattr(u, "interpolate") else u.representative_point()
        out.append({"name": n, "at": [round(pt.x, 1), round(pt.y, 1)]})
    return out


MINI_CELL = 12.0  # m per minimap cell


def write_minimap(out_dir, clip, bld_feats, ground_feats) -> None:
    """A tiny raster of the city for the minimap: per 12 m cell 0 = outside, 1 = open ground,
    2 = road, 3 = building; run-length encoded as "<count><char>" pairs (a few KB)."""
    minx, miny, maxx, maxy = clip.bounds
    w = int(math.ceil((maxx - minx) / MINI_CELL))
    h = int(math.ceil((maxy - miny) / MINI_CELL))
    xs = minx + (np.arange(w) + 0.5) * MINI_CELL
    ys = maxy - (np.arange(h) + 0.5) * MINI_CELL  # row 0 = north
    gx, gy = np.meshgrid(xs, ys)
    pts = shapely.points(gx.ravel(), gy.ravel())
    grid = np.zeros(w * h, dtype=np.uint8)
    grid[shapely.contains_xy(shapely.prepared.prep(clip).context, gx.ravel(), gy.ravel())] = 1
    for kind, val in (("road", 2), ("building", 3)):
        geoms = [shape(f["geometry"]) for f in (bld_feats if kind == "building" else ground_feats) if f["properties"]["kind"] == kind]
        if not geoms:
            continue
        tree = shapely.STRtree(geoms)
        hit = tree.query(pts, predicate="intersects")
        grid[np.unique(hit[0])] = val
    chars = "".join("ORBX"[v] for v in grid)  # O outside, R... see below
    out, i = [], 0
    while i < len(chars):
        j = i
        while j < len(chars) and chars[j] == chars[i]:
            j += 1
        out.append(f"{j - i}{chars[i]}")
        i = j
    (out_dir / "minimap.json").write_text(json.dumps({
        "x0": round(minx, 1), "y1": round(maxy, 1), "cell": MINI_CELL, "w": w, "h": h,
        "legend": {"O": "outside", "R": "open ground", "B": "road", "X": "building"},
        "rle": "".join(out)}, separators=(",", ":")), encoding="utf-8")
    print(f"  minimap: {w}x{h} cells, {sum(len(o) for o in out) / 1000:.0f} KB")


def write_chunks(sl, meta, ground_feats, bld_feats, kerb, clip, places, landmarks, names, walks=([], [])) -> None:
    """City-scale output: data/build/<slice>/index.json + chunks/<cx>_<cy>.json (256 m grid).
    Ground is clipped to chunk squares; buildings are assigned WHOLE by centroid (never split).
    Pedestrian walks go to the chunk holding their midpoint (properties.walks / .busy), so
    people stream with the city instead of loading all at once."""
    out_dir = ROOT / "data/build" / sl
    cdir = out_dir / "chunks"
    if cdir.exists():
        for old in cdir.glob("*.json"):
            old.unlink()
    cdir.mkdir(parents=True, exist_ok=True)
    chunks: dict[tuple[int, int], list] = {}
    for f in bld_feats:
        c = shape(f["geometry"]).centroid
        chunks.setdefault(chunk_of(c.x, c.y), []).append(f)
    walk_by: dict[tuple[int, int], tuple[list, list]] = {}
    for w, b in zip(*walks):
        mx, my = (w[0][0] + w[-1][0]) / 2, (w[0][1] + w[-1][1]) / 2
        ws, bs = walk_by.setdefault(chunk_of(mx, my), ([], []))
        ws.append([round(v, 1) for q in w for v in q])
        bs.append(b)
    ground_geoms = [(f, shape(f["geometry"])) for f in ground_feats]
    gtree = shapely.STRtree([g for _, g in ground_geoms])
    minx, miny, maxx, maxy = clip.bounds
    keys = {chunk_of(x, y) for x in np.arange(minx, maxx + CHUNK, CHUNK) for y in np.arange(miny, maxy + CHUNK, CHUNK)}
    index = []
    total = 0
    for cx, cy in sorted(keys):
        box = shapely.box(cx * CHUNK, cy * CHUNK, (cx + 1) * CHUNK, (cy + 1) * CHUNK)
        if not box.intersects(clip):
            continue
        feats = []
        for i in gtree.query(box):
            f, g = ground_geoms[i]
            part = g.intersection(box)
            polys = [q for q in to_polys(part) if q.area > 0.05]
            if not polys:
                continue
            geom = polys[0] if len(polys) == 1 else MultiPolygon(polys)
            feats.append({"type": "Feature", "geometry": mapping(rnd(geom)), "properties": f["properties"]})
        feats.extend(chunks.get((cx, cy), []))
        k = kerb.intersection(box) if not kerb.is_empty else None
        if k is not None and not k.is_empty:
            feats.append({"type": "Feature", "geometry": mapping(rnd(k)), "properties": {"kind": "kerb", "id": f"kerbs/{cx}_{cy}"}})
        cw, cb = walk_by.get((cx, cy), ([], []))
        if not feats and not cw:
            continue
        cid = f"{cx}_{cy}"
        props = {"chunk": cid, "walks": cw, "busy": cb} if cw else {"chunk": cid}
        text = json.dumps({"type": "FeatureCollection", "properties": props, "features": feats}, separators=(",", ":"))
        (cdir / f"{cid}.json").write_text(text, encoding="utf-8")
        total += len(text)
        index.append({"id": cid, "cx": cx, "cy": cy, "buildings": len(chunks.get((cx, cy), [])), "bytes": len(text)})
    (out_dir / "index.json").write_text(json.dumps({**meta, "chunkSize": CHUNK, "chunks": index, "names": names}, separators=(",", ":")), encoding="utf-8")
    write_minimap(out_dir, clip, bld_feats, ground_feats)
    (out_dir / "places.json").write_text(json.dumps({"places": places}, ensure_ascii=False, indent=1), encoding="utf-8")
    (out_dir / "landmarks.json").write_text(json.dumps({"landmarks": landmarks}, indent=1), encoding="utf-8")
    print(f"  chunks: {len(index)} files, {total / 1e6:.1f} MB raw, {sum(c['buildings'] for c in index)} buildings")


if __name__ == "__main__":
    main()
