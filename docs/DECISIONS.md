# Decisions

| Date | Decision |
| --- | --- |
| 2026-11-18 | Jaipur chosen; start with the Hawa Mahal and Badi Chaupar slice |
| 2026-11-18 | Hand-built three.js pixel diorama, not AI-drawn tiles |
| 2026-11-26 | Repo root is the Isometriccity folder; plan lives in docs/PLAN.md |
| 2026-11-26 | 2:1 dimetric projection (30° elevation), not true isometric |
| 2026-11-26 | Pixel scale (mpp) fixed per build; zoom = integer upscale only |
| 2026-11-26 | Local metres = UTM 43N (EPSG:32643) with origin at Badi Chaupar (26.92258 N, 75.82671 E); +x east, +y north |
| 2026-11-26 | Roads are buffered into polygons in the data script, so the app only draws polygons |
| 2026-11-26 | Pixel scale locked at 0.5 m per render-target pixel (default `mpp`); 0.33 and 1 kept only as URL options |
| 2026-11-26 | Code licence MIT; v0.1 hosted free on GitHub Pages |
| 2026-11-26 | Buildings: OSM (117) first, then Overture where OSM is empty (703, mostly Google Open Buildings), then generated frontage lots along main bazaars (186). Overture had 974 in the bbox and no heights. |
| 2026-11-26 | Hawa Mahal has no footprint in OSM or Overture; it is placed from OSM node 542886858 on the west kerb of Amer Road, facing ESE (~-14°; the Jaipur grid is rotated ~15°). Reserved 50 x 24 m; tune with refs |
| 2026-11-26 | Info cards: text fetched live from Wikipedia on open (CC BY-SA, credited); Hindi names under titles; hand-written blurbs as fallback and for places without articles (bazaars, Jama Masjid) |
| 2026-11-26 | Local origin (OSM "Badi Chaupar" locality node) is ~30 m SW of the roundabout centre; place zones use real geometry, not the origin |
| 2026-11-26 | Look: stay a live 3D game-like diorama (not AI-painted tiles like Pixel Trichy); pixel scale changed to 0.33 m; slice sits on a diorama base |
| 2026-11-27 | Detail zoom: zoom levels change mpp (1.0..0.11 m) at constant on-screen texel size, replacing integer upscaling (user found zoomed-in view too pixelated); cursor-anchored wheel zoom; +/- keys |
| 2026-11-27 | Phase 3: whole walled city as a "walled" slice: boundary traced through the gates (OSM wall only partly mapped; east side approximate), +60 m buffer; data fetched in ~800 m Overpass tiles; ~45k Overture buildings in bbox |
| 2026-11-27 | City raw downloads (OSM tiles, Overture 25 MB) are git-ignored and reproducible; built chunks under data/build/walled/ are committed (the app needs them) |
| 2026-11-27 | Streaming: 256 m chunks around the view, buildings assigned whole by centroid; city-wide instance pools keep draw calls constant; traffic/crowd simulate only around the view |
- 2026-11-27: Whole-city build: the lane step no longer unions all ~35k footprints (it ran the machine out of memory); building checks go through STRtrees. Full walled build now ~1.5 min. Size budget (2 MB gzip) applies to the initial download (code + city index + lanes, 1.0 MB); the 2.8 MB gzip of chunks streams on demand. Travel Chandpol -> Sanganeri on the laptop GPU: worst chunk wait 192 ms, 34 ms median chunk build, ~57 fps.
- 2026-11-27: Traffic data split: the road graph stays one city-wide file (cars cross chunk edges) but in a compact v2 format (road lanes only, delta decimetres; the 11.9k junction connectors are rebuilt in the app): 756 -> 153 KB gzip. Pedestrian walks (22k, independent polylines) moved into the chunk files and stream with the view. Initial download 1.00 -> 0.40 MB gzip.
- 2026-11-27: Phase 3 step 2 seam: landmarks are registry entries (`src/landmarks/registry.ts` + `index.ts`). Builders work in a local frame and the registry places them. Their instanced parts go into the city instance pools (owner `lm:<id>`), so landmarks add draw calls only for new geometries. Hawa Mahal is entry 1. The chhatri dome and water-tank cylinder are now shared unit shapes (one pool each for buildings and landmarks).
- 2026-11-27: Landmark plots live in `data/landmarks.curated.json`, drawn by hand in local metres from the OSM palace buildings, Wikipedia coordinates and a top-down plot. OSM has no outlines for Jantar Mantar, Govind Dev Ji or Isarlat, and the fetch was not widened. Every plot clears OSM buildings (dropped if more than 50 % inside, else clipped) as well as Overture and generated lots. Roads stay open except minor ones inside `closeRoads` plots. Walls: the OSM `barrier=city_wall` lines (partly mapped) plus the 8 boundary-anchor gates, snapped to OSM gates and to the road through them.
- 2026-11-27: Info cards for City Palace, Jantar Mantar, Govind Dev Ji, Tripolia Gate and Isarlat are now curated, and the landmark plot is the card zone. Discovered Wikipedia articles with a curated title are skipped. Isarlat has no English Wikipedia article (blurb only). Tripolia Gate is blurb only until its Wikipedia match (Q85847851) is confirmed to be Jaipur's.
- 2026-11-27: Zoom-out like the reference maps (option A of `docs/research/zoom-references.md`): the texel size on screen is per level. Close up it stays 3 CSS px; level 0 is 2 px; the new levels -1..-4 are 1 CSS px, out to the whole walled city. Negative hash levels keep old links valid. Far chunk detail at <= -2. Ground, walls and night lights moved to city-wide pools, so draw calls are flat (25-50 at every level, was 72-88). On the laptop GPU every level runs ~57 fps median.
