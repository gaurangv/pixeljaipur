import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { cameraBasis } from '../src/render/camera';
import { LEVELS } from '../src/render/zoomLevels';
import { pickLevel, visibleCells, type PaintManifest } from '../src/paint/paintMath';
import { cityGrid, MPP, SIZE, STEP } from '../scripts/paint/grid';

const grid = cityGrid();
const manifest: PaintManifest = {
  source: 'test',
  rot: 0,
  cell: 512,
  // What scripts/paint/pyramid.ts writes: mosaic px (0,0) = top-left of tile r0c0.
  originScreenPx: { x: grid.originPx.x - SIZE / 2, y: grid.originPx.y - SIZE / 2 },
  levels: [0, 1, 2, 3, 4, 5, 6].map((z) => ({ z, mpp: MPP * 2 ** z, cells: 1 })),
};

describe('painted layer maths', () => {
  it('picks the coarsest pyramid level not coarser than the view', () => {
    const pick = (mpp: number) => pickLevel(manifest.levels, mpp);
    expect(pick(0.11)).toBe(0);
    expect(pick(0.165)).toBe(0);
    expect(pick(0.25)).toBe(0);
    expect(pick(0.33)).toBe(1);
    expect(pick(0.5)).toBe(1);
    expect(pick(0.66)).toBe(2);
    expect(pick(1.33)).toBe(3); // level mpps are rounded (1.32 vs 1.33)
    expect(pick(2.66)).toBe(4);
    expect(pick(4.0)).toBe(4);
    // Only views finer than the painting itself (level 6) magnify it.
    for (const l of LEVELS) if (l.mpp >= MPP) expect(manifest.levels[pick(l.mpp)].mpp).toBeLessThanOrEqual(l.mpp * 1.02);
  });

  it('uses the 2x upscaled level (z = -1) for views finer than level 0, when it exists', () => {
    const levels = [...manifest.levels, { z: -1, mpp: MPP / 2, cells: 1 }];
    expect(pickLevel(levels, 0.11)).toBe(-1);
    expect(pickLevel(levels, 0.05)).toBe(-1); // finer than every level: the finest
    expect(pickLevel(levels, 0.165)).toBe(0);
    expect(pickLevel(levels, 0.33)).toBe(1);
  });

  it('places level-0 cells 1:1 on whole texels where the grid tile was rendered', () => {
    // A view of exactly one grid tile, as export_controls.ts rendered it (centre = tile target).
    const { right, up } = cameraBasis(0);
    for (const t of grid.tiles.slice(0, 40)) {
      const p = new Vector3(t.x, 0, -t.y);
      const v = { cx: Math.round(p.dot(right) / MPP), cy: Math.round(p.dot(up) / MPP), mpp: MPP, w: SIZE, h: SIZE };
      expect(v.cx).toBe(t.px);
      expect(-v.cy).toBe(t.py);
      const cells = visibleCells(manifest, v, 0);
      // Canvas (0,0) is mosaic px (col*STEP, row*STEP): every cell sits at its mosaic offset.
      for (const c of cells) {
        expect(c.size).toBe(512);
        expect(c.x).toBe(c.cx * 512 - t.col * STEP);
        expect(c.y).toBe(c.cy * 512 - t.row * STEP);
      }
      // The cells cover the whole view and no more than one cell beyond it.
      const xs = cells.map((c) => c.x), ys = cells.map((c) => c.y);
      expect(Math.min(...xs)).toBeLessThanOrEqual(0);
      expect(Math.max(...xs) + 512).toBeGreaterThanOrEqual(SIZE);
      expect(Math.min(...ys)).toBeLessThanOrEqual(0);
      expect(Math.max(...ys) + 512).toBeGreaterThanOrEqual(SIZE);
      expect(Math.min(...xs)).toBeGreaterThan(-512);
      expect(Math.min(...ys)).toBeGreaterThan(-512);
    }
  });

  it('scales coarser levels and keeps 1:1 levels crisp', () => {
    const v = { cx: 1000, cy: -500, mpp: 0.33, w: 400, h: 300 };
    for (const c of visibleCells(manifest, v, 1)) {
      expect(c.size).toBe(512);
      expect(Number.isInteger(c.x) && Number.isInteger(c.y)).toBe(true);
    }
    const far = visibleCells(manifest, { ...v, mpp: 4.0 }, 4);
    expect(far[0].size).toBeCloseTo((512 * 2.64) / 4.0, 6);
  });
});
