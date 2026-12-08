# /// script
# requires-python = ">=3.11"
# dependencies = ["requests", "numpy", "pillow", "scipy", "shapely>=2", "pyproj>=3.6"]
# ///
"""Beyond the walls (Phase 4, p4-hills): the Aravalli ridge with Nahargarh Fort, and Man Sagar
Lake with Jal Mahal, north of the walled city.

    uv run scripts/fetch_hills.py              # uses cached downloads if present
    uv run scripts/fetch_hills.py --refresh    # re-download DEM tiles and OSM

Downloads (cached, never hand-edit):
  data/raw/hills.dem/<z>_<x>_<y>.png   Terrain Tiles (terrarium PNG, AWS Open Data; SRTM-derived,
                                       public domain) -- git-ignored, reproducible
  data/raw/hills.osm.json              Overpass extract for the hills box (fort walls, lake, forts)
Writes:
  data/hills/hills.json                low-poly heightmap (decimetres above the city datum, the
                                       city footprint flattened), lake ring + level, fort wall
                                       lines with heights, landmark placements and info-card
                                       places for src/hills/ and src/landmarks/{nahargarh,jalMahal}.ts

Local metres: +x east, +y north, origin Badi Chaupar (same as fetch_osm.py).
Map data (c) OpenStreetMap contributors, ODbL.
"""

from __future__ import annotations

import argparse
import io
import json
import math
import sys
import time
from pathlib import Path

import numpy as np
import requests
import shapely
from PIL import Image
from pyproj import Transformer
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, shape
from shapely.ops import polygonize, unary_union

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fetch_osm import MIRRORS, ORIGIN_LAT, ORIGIN_LON, USER_AGENT, fetch  # noqa: E402
from sliceconf import load_boundary  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
RAW_DEM = ROOT / "data/raw/hills.dem"
RAW_OSM = ROOT / "data/raw/hills.osm.json"
OUT_DIR = ROOT / "data/hills"

# The hills box in local metres (x0, y0, x1, y1): the ridge from west of Nahargarh to the hills
# east of Man Sagar, from the walled city's north edge to beyond Jal Mahal.
BOX = (-2800.0, 800.0, 3200.0, 4880.0)
CELL = 40.0  # heightmap spacing (m): low-poly on purpose
DEM_ZOOM = 13  # ~17 m/px at Jaipur
TERRARIUM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"

# The plain is a smooth lower envelope of the DEM (min filter of this radius, then blurred);
# ground up to PLAIN_CUT above it counts as plain (DEM noise, buildings in SRTM).
PLAIN_RADIUS = 720.0
PLAIN_CUT = 8.0
# Inside the walled city the ground stays flat within CITY_FLAT m of its buildings and roads,
# ramping up to the full hill height over CITY_RAMP m, unless the hill is already HILL_KEEP high.
CITY_FLAT = 12.0
CITY_RAMP = 50.0
HILL_KEEP = (22.0, 45.0)
EDGE_EASE = 240.0  # m; hills ease down to the plain near the edge of the box
LAKE_LEVEL = -1.2  # water surface, m (the plain is at y = -0.6, under the city slab's top)
LAKE_BED = -4.0
PLACE_PAD = 6.0
# Approximate crest walls (OSM maps only the stretches down to the city): waypoints along the
# ridge north of the fort, read off the DEM crest; crest_path() snaps them to the high ground.
CREST_WALLS = [
    [(-1040.0, 1800.0), (-900.0, 1960.0), (-780.0, 2180.0), (-840.0, 2420.0), (-790.0, 2650.0), (-760.0, 2820.0)],
    [(-760.0, 2820.0), (-420.0, 2950.0), (-160.0, 3020.0), (0.0, 3250.0), (300.0, 3600.0), (440.0, 3850.0), (560.0, 4250.0), (560.0, 4640.0)],
]

# Landmark sites (WGS84, from Wikipedia / OSM): refined from OSM when the features are found.
NAHARGARH = {"lon": 75.81557, "lat": 26.93748}  # Madhavendra Bhawan, the palace block
JAL_MAHAL = {"lon": 75.84617, "lat": 26.95348}

_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
_wgs = Transformer.from_crs("EPSG:32643", "EPSG:4326", always_xy=True)
OX, OY = _utm.transform(ORIGIN_LON, ORIGIN_LAT)


def to_local(c: np.ndarray) -> np.ndarray:
    ux, uy = _utm.transform(c[:, 0], c[:, 1])
    return np.column_stack([np.asarray(ux) - OX, np.asarray(uy) - OY])


def to_wgs(x: np.ndarray, y: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    lon, lat = _wgs.transform(np.asarray(x) + OX, np.asarray(y) + OY)
    return np.asarray(lon), np.asarray(lat)


# --- DEM ------------------------------------------------------------------------------------

def tile_xy(lon: float, lat: float, z: int) -> tuple[float, float]:
    n = 2 ** z
    x = (lon + 180) / 360 * n
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    return x, y


def dem_mosaic(refresh: bool) -> tuple[np.ndarray, int, int]:
    """Elevation mosaic (metres) over the box, plus the tile x/y of its top-left tile."""
    xs = np.array([BOX[0], BOX[2], BOX[0], BOX[2]])
    ys = np.array([BOX[1], BOX[1], BOX[3], BOX[3]])
    lon, lat = to_wgs(xs, ys)
    tx = [tile_xy(a, b, DEM_ZOOM) for a, b in zip(lon, lat)]
    x0, x1 = int(min(t[0] for t in tx)), int(max(t[0] for t in tx))
    y0, y1 = int(min(t[1] for t in tx)), int(max(t[1] for t in tx))
    RAW_DEM.mkdir(parents=True, exist_ok=True)
    rows = []
    for ty in range(y0, y1 + 1):
        row = []
        for tx_ in range(x0, x1 + 1):
            p = RAW_DEM / f"{DEM_ZOOM}_{tx_}_{ty}.png"
            if refresh or not p.exists():
                url = TERRARIUM.format(z=DEM_ZOOM, x=tx_, y=ty)
                print(f"  DEM {url}")
                r = requests.get(url, headers={"User-Agent": USER_AGENT}, timeout=60)
                r.raise_for_status()
                p.write_bytes(r.content)
                time.sleep(0.3)
            a = np.asarray(Image.open(io.BytesIO(p.read_bytes())).convert("RGB"), dtype=np.float64)
            row.append(a[:, :, 0] * 256 + a[:, :, 1] + a[:, :, 2] / 256 - 32768)
        rows.append(np.hstack(row))
    return np.vstack(rows), x0, y0


def sample_dem(mos: np.ndarray, tx0: int, ty0: int, x: np.ndarray, y: np.ndarray) -> np.ndarray:
    """Bilinear DEM elevation at local points."""
    lon, lat = to_wgs(x, y)
    n = 2 ** DEM_ZOOM
    px = ((lon + 180) / 360 * n - tx0) * 256 - 0.5
    py = ((1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2 * n - ty0) * 256 - 0.5
    i0 = np.clip(np.floor(px).astype(int), 0, mos.shape[1] - 2)
    j0 = np.clip(np.floor(py).astype(int), 0, mos.shape[0] - 2)
    fx = np.clip(px - i0, 0, 1)
    fy = np.clip(py - j0, 0, 1)
    a = mos[j0, i0] * (1 - fx) + mos[j0, i0 + 1] * fx
    b = mos[j0 + 1, i0] * (1 - fx) + mos[j0 + 1, i0 + 1] * fx
    return a * (1 - fy) + b * fy


# --- OSM ------------------------------------------------------------------------------------

def osm_query() -> str:
    xs = np.array([BOX[0], BOX[2]])
    ys = np.array([BOX[1], BOX[3]])
    lon, lat = to_wgs(xs, ys)
    f = f"({lat[0]:.6f},{lon[0]:.6f},{lat[1]:.6f},{lon[1]:.6f})"
    return f"""[out:json][timeout:120];
(
  nwr["historic"~"fort|castle|citywalls|palace"]{f};
  way["barrier"~"wall|city_wall|fence"]["historic"]{f};
  way["barrier"="city_wall"]{f};
  way["barrier"="wall"]["wall"~"castle_wall|city_wall|fortification"]{f};
  way["historic"="fortification"]{f};
  way["natural"="water"]{f};
  relation["natural"="water"]{f};
  way["water"]{f};
  nwr["name"~"Jal Mahal|Nahargarh|Madhavendra|Man Sagar|Mansagar",i]{f};
  way["natural"="ridge"]{f};
);
out geom;"""


def load_osm(refresh: bool) -> dict:
    if RAW_OSM.exists() and not refresh:
        print(f"Using cached {RAW_OSM.relative_to(ROOT)}")
        return json.loads(RAW_OSM.read_text(encoding="utf-8"))
    print("Fetching hills OSM from Overpass ...")
    raw = fetch(osm_query())
    RAW_OSM.write_text(json.dumps(raw, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Saved {RAW_OSM.relative_to(ROOT)} ({len(raw['elements'])} elements)")
    return raw


def way_line(el: dict) -> LineString | None:
    pts = [(p["lon"], p["lat"]) for p in el.get("geometry", []) if p]
    if len(pts) < 2:
        return None
    return shapely.transform(LineString(pts), to_local)


def relation_poly(el: dict):
    outers, inners = [], []
    for m in el.get("members", []):
        if m.get("type") != "way" or not m.get("geometry"):
            continue
        line = LineString([(p["lon"], p["lat"]) for p in m["geometry"]])
        (inners if m.get("role") == "inner" else outers).append(line)
    outer = unary_union(list(polygonize(outers)))
    if outer.is_empty:
        return None
    inner = unary_union(list(polygonize(inners))) if inners else Polygon()
    g = outer.difference(inner) if not inner.is_empty else outer
    return shapely.transform(g, to_local)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--refresh", action="store_true")
    ap.add_argument("--inspect", action="store_true", help="print the OSM features found and stop")
    args = ap.parse_args()

    mos, tx0, ty0 = dem_mosaic(args.refresh)
    raw = load_osm(args.refresh)
    if args.inspect:
        for el in raw["elements"]:
            t = el.get("tags", {})
            g = el.get("geometry") or []
            c = g[0] if g else {"lat": el.get("lat"), "lon": el.get("lon")}
            if c and c.get("lat") is not None:
                xy = to_local(np.array([[c["lon"], c["lat"]]]))[0]
            else:
                xy = (float("nan"), float("nan"))
            print(el["type"], el["id"], f"({xy[0]:.0f},{xy[1]:.0f})", len(g), {k: v for k, v in t.items() if not k.startswith("name:") or k == "name:en"})
        nx = int((BOX[2] - BOX[0]) / CELL) + 1
        ny = int((BOX[3] - BOX[1]) / CELL) + 1
        gx, gy = np.meshgrid(BOX[0] + np.arange(nx) * CELL, BOX[1] + np.arange(ny) * CELL)
        e = sample_dem(mos, tx0, ty0, gx.ravel(), gy.ravel()).reshape(ny, nx)
        print("DEM min/max/p10/p50", e.min(), e.max(), np.percentile(e, 10), np.percentile(e, 50))
        for yy in range(int(BOX[1]), int(BOX[3]) + 1, 400):
            row = sample_dem(mos, tx0, ty0, np.arange(BOX[0], BOX[2] + 1, 400.0), np.full(18, float(yy)))
            print(f"y={yy:5d}", " ".join(f"{v:4.0f}" for v in row))
        print("Badi Chaupar", sample_dem(mos, tx0, ty0, np.array([0.0]), np.array([0.0])))
        return
    build(mos, tx0, ty0, raw)


def smoothstep(a: float, b: float, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def tri_height(h: np.ndarray, x: float, y: float) -> float:
    """Height (m above datum) on the triangulated grid, same split as src/hills/terrain.ts
    (each cell split along its (i, j) -> (i+1, j+1) diagonal)."""
    fx = (x - BOX[0]) / CELL
    fy = (y - BOX[1]) / CELL
    ny, nx = h.shape
    i = int(min(max(math.floor(fx), 0), nx - 2))
    j = int(min(max(math.floor(fy), 0), ny - 2))
    u = min(max(fx - i, 0.0), 1.0)
    v = min(max(fy - j, 0.0), 1.0)
    a, b, c, d = h[j, i], h[j, i + 1], h[j + 1, i], h[j + 1, i + 1]
    if u >= v:  # lower-right triangle (a, b, d)
        return float(a + (b - a) * u + (d - b) * v)
    return float(a + (d - c) * u + (c - a) * v)  # upper-left (a, d, c)


def osm_by_id(raw: dict, typ: str, oid: int) -> dict | None:
    return next((e for e in raw["elements"] if e["type"] == typ and e["id"] == oid), None)


def crest_path(h: np.ndarray, waypoints: list[tuple[float, float]], step: float = 30.0, reach: float = 60.0) -> list[list[float]]:
    """A wall along a ridge crest: the waypoint polyline densified to `step` m, each point moved
    across the line (up to `reach` m) to the highest ground, then lightly smoothed."""
    line = LineString(waypoints)
    n = max(2, int(line.length / step) + 1)
    pts = []
    for k in range(n):
        p = line.interpolate(k / (n - 1), normalized=True)
        q = line.interpolate(min(1.0, k / (n - 1) + 0.01), normalized=True)
        r = line.interpolate(max(0.0, k / (n - 1) - 0.01), normalized=True)
        tx, ty = q.x - r.x, q.y - r.y
        L = math.hypot(tx, ty) or 1.0
        nxv, nyv = -ty / L, tx / L
        if k in (0, n - 1):
            pts.append((p.x, p.y))
            continue
        best = max(np.linspace(-reach, reach, 13), key=lambda o: tri_height(h, p.x + o * nxv, p.y + o * nyv) - 0.02 * abs(o))
        pts.append((p.x + best * nxv, p.y + best * nyv))
    sm = [pts[0]] + [((a[0] + 2 * b[0] + c[0]) / 4, (a[1] + 2 * b[1] + c[1]) / 4) for a, b, c in zip(pts, pts[1:], pts[2:])] + [pts[-1]]
    return [[round(x, 1), round(y, 1)] for x, y in sm]


def rect_of(poly: Polygon) -> dict:
    """Centre, long-side angle (deg CCW from east), length and width of the min rotated rectangle."""
    r = poly.minimum_rotated_rectangle
    cs = list(r.exterior.coords)[:4]
    e = [(cs[(k + 1) % 4][0] - cs[k][0], cs[(k + 1) % 4][1] - cs[k][1]) for k in range(2)]
    la, lb = math.hypot(*e[0]), math.hypot(*e[1])
    long_e = e[0] if la >= lb else e[1]
    ang = math.degrees(math.atan2(long_e[1], long_e[0]))
    ang = (ang + 90) % 180 - 90  # -90..90
    c = r.centroid
    return {"centre": [round(c.x, 2), round(c.y, 2)], "angle": round(ang, 1), "length": round(max(la, lb), 1), "width": round(min(la, lb), 1)}


def build(mos, tx0, ty0, raw) -> None:
    from scipy.ndimage import gaussian_filter, minimum_filter

    nx = int(round((BOX[2] - BOX[0]) / CELL)) + 1
    ny = int(round((BOX[3] - BOX[1]) / CELL)) + 1
    gx, gy = np.meshgrid(BOX[0] + np.arange(nx) * CELL, BOX[1] + np.arange(ny) * CELL)
    elev = sample_dem(mos, tx0, ty0, gx.ravel(), gy.ravel()).reshape(ny, nx)

    # 1. The plain: a smooth lower envelope (hills up to ~1.5 km across stand out of it).
    r = int(PLAIN_RADIUS / CELL)
    plain = gaussian_filter(minimum_filter(elev, size=2 * r + 1, mode="nearest"), sigma=r * 0.8, mode="nearest")
    hgt = np.maximum(0.0, elev - plain - PLAIN_CUT)

    # 2. The walled city stays flat where it is built up (its buildings and roads sit at y = 0);
    #    the hills win again where they really rise (the fort, the ridge above Brahmpuri).
    index = json.loads((ROOT / "data/build/walled/index.json").read_text(encoding="utf-8"))
    city = Polygon(index["boundary"])
    built = []
    for f in sorted((ROOT / "data/build/walled/chunks").glob("*.json")):
        for feat in json.loads(f.read_text(encoding="utf-8"))["features"]:
            if feat["properties"].get("kind") in ("building", "road"):
                built.append(shape(feat["geometry"]))
    tree = shapely.STRtree(built)
    pts = shapely.points(gx.ravel(), gy.ravel())
    near_idx, dist = tree.query_nearest(pts, max_distance=CITY_FLAT + CITY_RAMP, return_distance=True, all_matches=False)
    d = np.full(pts.shape, np.inf)
    d[near_idx[0]] = dist
    d = d.reshape(ny, nx)
    inside = shapely.contains_xy(city, gx, gy)
    flat = np.where(inside, smoothstep(CITY_FLAT, CITY_FLAT + CITY_RAMP, d), 1.0)
    keep = smoothstep(HILL_KEEP[0], HILL_KEEP[1], hgt)
    hgt = hgt * np.maximum(flat, keep)
    # Outside the city: ease the box edges down to the plain so the skirt is a clean cut.
    edge = np.minimum.reduce([gx - BOX[0], BOX[2] - gx, gy - BOX[1], BOX[3] - gy])
    hgt = hgt * smoothstep(0, EDGE_EASE, edge)

    # 3. Lake: Man Sagar from OSM, its bed dug below the water.
    lake_el = next((e for e in raw["elements"] if e.get("tags", {}).get("name") == "Man Sagar"), None)
    if lake_el is None:
        raise SystemExit("Man Sagar not found in the OSM extract")
    lake = relation_poly(lake_el) if lake_el["type"] == "relation" else Polygon(way_line(lake_el).coords)
    lake = max(lake.geoms, key=lambda g: g.area) if isinstance(lake, MultiPolygon) else lake
    lake = Polygon(lake.exterior).simplify(4.0)  # fill the holes (Jal Mahal's island): the palace stands in the water
    in_lake = shapely.contains_xy(lake.buffer(-CELL * 0.25), gx, gy)
    hgt = np.where(in_lake, 0.0, hgt)
    near_lake = shapely.contains_xy(lake.buffer(CELL * 1.2), gx, gy)
    hgt = np.where(near_lake & ~in_lake, np.minimum(hgt, 2.0), hgt)  # a low shore all round

    # 4. Encode: decimetres; -1 = no ground (inside the city slab and flat); lake = LAKE_BED.
    dm = np.round(hgt * 10).astype(int)
    dm = np.where(inside & (dm <= 2) & ~near_lake, -1, dm)
    dm = np.where(in_lake, int(round(LAKE_BED * 10)), dm)
    hm = np.where(dm < 0, np.where(in_lake, LAKE_BED, 0.0), dm / 10.0)  # metres, for sampling below

    # 5. Fort walls: OSM city-wall ways on the hills (the flat city walls landmark covers the plain),
    #    plus approximate crest walls traced along the ridge from the fort (OSM doesn't map them).
    walls = []
    for el in raw["elements"]:
        if el["type"] != "way" or el.get("tags", {}).get("barrier") != "city_wall":
            continue
        line = way_line(el)
        if line is None:
            continue
        walls.append({"id": f"way/{el['id']}", "pts": [[round(x, 1), round(y, 1)] for x, y in line.coords]})

    fort_el = osm_by_id(raw, "relation", 2181610) or next((e for e in raw["elements"] if e.get("tags", {}).get("historic") == "fort"), None)
    fort_poly = relation_poly(fort_el) if fort_el else None
    if fort_poly is not None and isinstance(fort_poly, MultiPolygon):
        fort_poly = max(fort_poly.geoms, key=lambda g: g.area)
    nl = to_local(np.array([[NAHARGARH["lon"], NAHARGARH["lat"]]]))[0]
    fort_c = (fort_poly.centroid.x, fort_poly.centroid.y) if fort_poly is not None and fort_poly.area < 40000 else (nl[0], nl[1])
    fort_rect = rect_of(fort_poly) if fort_poly is not None and fort_poly.area < 40000 else {"centre": [round(nl[0], 2), round(nl[1], 2)], "angle": 0.0, "length": 70.0, "width": 60.0}
    print(f"  Nahargarh: OSM footprint {fort_poly.area if fort_poly is not None else 0:.0f} m^2, rect {fort_rect}, ground {tri_height(hm, *fort_c):.1f} m")
    for k, wps in enumerate(CREST_WALLS):
        trace = crest_path(hm, wps)
        walls.append({"id": f"crest/{k}", "pts": trace, "approx": True})
        print(f"  crest wall {k}: {len(trace)} pts, {LineString(trace).length:.0f} m")

    jal_el = osm_by_id(raw, "way", 134990320) or next((e for e in raw["elements"] if e.get("tags", {}).get("name") == "Jal Mahal" and e["type"] == "way"), None)
    jal_poly = Polygon(way_line(jal_el).coords) if jal_el else None
    jl = to_local(np.array([[JAL_MAHAL["lon"], JAL_MAHAL["lat"]]]))[0]
    jal_rect = rect_of(jal_poly) if jal_poly is not None else {"centre": [round(jl[0], 2), round(jl[1], 2)], "angle": 0.0, "length": 50.0, "width": 34.0}
    print(f"  Jal Mahal: OSM footprint {jal_poly.area if jal_poly is not None else 0:.0f} m^2, rect {jal_rect}; lake {lake.area / 1e6:.2f} km^2, bounds {[round(v) for v in lake.bounds]}")

    landmarks = [
        {"id": "nahargarh", "name": "Nahargarh Fort", "place": "nahargarh-fort", "anchor": fort_rect["centre"],
         "facingDeg": round(fort_rect["angle"] - 90, 1), "data": {"length": fort_rect["length"], "width": fort_rect["width"]}},
        {"id": "jalMahal", "name": "Jal Mahal", "place": "jal-mahal", "anchor": jal_rect["centre"],
         "facingDeg": round(jal_rect["angle"] - 90, 1), "data": {"length": jal_rect["length"], "width": jal_rect["width"]}},
        # World frame (no anchor), like the city walls landmark.
        {"id": "hillWalls", "name": "Nahargarh walls", "data": {"lines": walls}},
    ]

    # 6. Info-card places for the hills: curated entries with zone "hills:<landmark id>".
    curated = json.loads((ROOT / "data/places.curated.json").read_text(encoding="utf-8"))
    lm_by = {l["id"]: l for l in landmarks}
    zones = {"nahargarh": fort_poly if fort_poly is not None and fort_poly.area < 40000 else Point(*fort_c).buffer(40),
             "jalMahal": jal_poly if jal_poly is not None else Point(*jal_rect["centre"]).buffer(25)}
    qids = {"jalMahal": (jal_el or {}).get("tags", {}).get("wikidata")}
    places = []
    for c in curated["places"]:
        kind, _, arg = c["zone"].partition(":")
        if kind != "hills" or arg not in lm_by:
            continue
        lm = lm_by[arg]
        zone = zones[arg].buffer(PLACE_PAD, join_style="mitre").simplify(1.0)
        ground = tri_height(hm, *lm["anchor"]) if arg != "jalMahal" else 0.0
        lon, lat = to_wgs(np.array([lm["anchor"][0]]), np.array([lm["anchor"][1]]))
        places.append({
            "id": c["id"], "name": c["name"], "nameHi": c.get("nameHi"), "wiki": c.get("wiki"), "qid": qids.get(arg),
            "blurb": c["blurb"], "review": bool(c.get("review")), "priority": c.get("priority", 3),
            "height": round(ground + c.get("height", 12), 1), "lonlat": [round(float(lon[0]), 6), round(float(lat[0]), 6)],
            "lift": round(ground, 1), "anchor": lm["anchor"], "zone": [[[round(x, 2), round(y, 2)] for x, y in zone.exterior.coords]],
        })

    out = {
        "attribution": [
            "Map data (c) OpenStreetMap contributors, ODbL",
            "Elevation: Terrain Tiles (Mapzen / AWS Open Data, terrarium), SRTM courtesy of the U.S. Geological Survey",
        ],
        "box": list(BOX), "cell": CELL, "nx": nx, "ny": ny,
        "_h": "decimetres above the plain, row-major from the south-west corner (rows go north, x goes east); -1 = no ground (the walled city's own slab); lake bed = lake.bed*10",
        "h": dm.ravel().tolist(),
        "lake": {"rings": [[[round(x, 1), round(y, 1)] for x, y in lake.exterior.coords]], "level": LAKE_LEVEL, "bed": LAKE_BED,
                 "name": "Man Sagar", "id": f"{lake_el['type']}/{lake_el['id']}"},
        "landmarks": landmarks,
        "places": places,
    }
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    p = OUT_DIR / "hills.json"
    p.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {p.relative_to(ROOT)}: {nx}x{ny} grid, max {hgt.max():.0f} m, {len(walls)} wall lines, {len(places)} places, {p.stat().st_size // 1024} KB")


if __name__ == "__main__":
    sys.exit(main())
