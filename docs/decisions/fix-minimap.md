# fix-minimap

- Minimap view footprint at the far zoom levels (-3, -4): the view (up to ~8 km across) is far
  bigger than the 3.7 km minimap, so its rotated diamond edges sliced across the minimap corners.
  `viewSegments` (src/ui/minimap.ts, pure, tested) now decides what to draw: nothing but a thin
  marigold frame when the view contains the whole city (convex hull of the non-outside raster
  cells); otherwise the footprint clipped to the map rect (Sutherland-Hodgman), without the pieces
  that run along the frame, and without edges that only cross the empty corners outside the city
  (kept if that would leave nothing, e.g. a small view off in a corner). Near zoom levels look as
  before. main.ts unchanged.
