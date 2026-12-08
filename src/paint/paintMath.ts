/**
 * Painted city (runtime): pure maths that maps the deep-zoom pyramid (scripts/paint/pyramid.ts)
 * onto the low-res render target. Unit-tested in tests/paintedLayer.test.ts.
 *
 * Screen space is rot 0: x right, y up, in metres (`target.dot(right)`, `target.dot(up)`), the
 * same frame camera.ts snaps to texels. The pyramid manifest gives the screen px (y DOWN, at
 * level-0 mpp) of mosaic px (0,0); level z has mpp = mpp0 * 2^z and CELL x CELL px cells.
 */

export interface PaintManifest {
  source: string;
  rot: number;
  cell: number;
  originScreenPx: { x: number; y: number };
  levels: { z: number; mpp: number; cells: number }[];
}

/** The view the render target shows: texel-snapped centre and its size in texels (incl. margin). */
export interface PaintView {
  /** Snapped centre in screen texels at `mpp` (whole numbers): target.dot(right|up) / mpp. */
  cx: number;
  cy: number;
  mpp: number;
  /** Render target size in texels. */
  w: number;
  h: number;
}

/** Where one pyramid cell lands on the render target (canvas px, y down). */
export interface CellPlacement {
  z: number;
  cx: number;
  cy: number;
  x: number;
  y: number;
  size: number;
}

/** Slack so 1.33 m views still use the 1.32 m level (level mpps are rounded). */
const MPP_SLACK = 1.02;

/**
 * Pyramid level for a view: the coarsest level whose mpp is still at or below the view's (so the
 * painting is never magnified when a finer one exists). Views finer than every level use the finest
 * (z = -1 when the 2x upscaled level from hires.ts exists, else level 0). levels[0] is always z = 0.
 */
export function pickLevel(levels: PaintManifest['levels'], viewMpp: number): number {
  let best: PaintManifest['levels'][number] | undefined;
  for (const l of levels) if (l.mpp <= viewMpp * MPP_SLACK && (!best || l.z > best.z)) best = l;
  if (best) return best.z;
  return levels.reduce((a, l) => (l.mpp < a.mpp ? l : a), levels[0]).z;
}

/**
 * Cells of level z that touch the view, with their canvas rect. At (almost) 1:1 scale the rect
 * is rounded to whole texels, so the painting stays crisp (levels >= 1 sit half a level-0 px off
 * the view grid; the shift is under one texel).
 */
export function visibleCells(m: PaintManifest, v: PaintView, z: number): CellPlacement[] {
  const m0 = m.levels[0].mpp;
  const cellPx0 = m.cell * 2 ** z; // one cell in level-0 px
  const size = (cellPx0 * m0) / v.mpp;
  const crisp = Math.abs(size / m.cell - 1) < 0.02;
  // View edges in screen metres: left (x) and top (y up).
  const left = (v.cx - v.w / 2) * v.mpp;
  const top = (v.cy + v.h / 2) * v.mpp;
  // Level-0 screen px (y down) covered by the view.
  const px0 = left / m0 - m.originScreenPx.x;
  const py0 = -top / m0 - m.originScreenPx.y;
  const px1 = px0 + (v.w * v.mpp) / m0;
  const py1 = py0 + (v.h * v.mpp) / m0;
  const out: CellPlacement[] = [];
  for (let cy = Math.max(0, Math.floor(py0 / cellPx0)); cy * cellPx0 < py1; cy++) {
    for (let cx = Math.max(0, Math.floor(px0 / cellPx0)); cx * cellPx0 < px1; cx++) {
      let x = ((m.originScreenPx.x + cx * cellPx0) * m0 - left) / v.mpp;
      let y = (top + (m.originScreenPx.y + cy * cellPx0) * m0) / v.mpp;
      if (crisp) {
        x = Math.round(x);
        y = Math.round(y);
      }
      out.push({ z, cx, cy, x, y, size: crisp ? m.cell : size });
    }
  }
  return out;
}
