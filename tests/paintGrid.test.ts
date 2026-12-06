import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { snapToTexel } from '../src/render/camera';
import { buildGrid, cityGrid, MPP, pilotTiles, STEP, toGround, toScreen } from '../scripts/paint/grid';

describe('painted city grid', () => {
  it('toGround inverts toScreen', () => {
    const [sx, sy] = toScreen(123.4, -567.8);
    const [x, y] = toGround(sx, sy);
    expect(x).toBeCloseTo(123.4, 6);
    expect(y).toBeCloseTo(-567.8, 6);
  });

  it('neighbouring tiles sit exactly STEP px apart on screen', () => {
    const g = cityGrid();
    const byId = new Map(g.tiles.map((t) => [t.id, t]));
    let pairs = 0;
    for (const t of g.tiles) {
      const right = byId.get(`r${t.row}c${t.col + 1}`);
      const down = byId.get(`r${t.row + 1}c${t.col}`);
      const [ax, ay] = toScreen(t.x, t.y);
      if (right) {
        const [bx, by] = toScreen(right.x, right.y);
        expect((bx - ax) / MPP).toBeCloseTo(STEP, 2);
        expect((by - ay) / MPP).toBeCloseTo(0, 2);
        pairs++;
      }
      if (down) {
        const [bx, by] = toScreen(down.x, down.y);
        expect((bx - ax) / MPP).toBeCloseTo(0, 2);
        expect((ay - by) / MPP).toBeCloseTo(STEP, 2);
        pairs++;
      }
    }
    expect(pairs).toBeGreaterThan(500);
  });

  it('tile targets are already on the texel grid (the app snap leaves them put)', () => {
    for (const t of cityGrid().tiles.slice(0, 40)) {
      const { remainderPx } = snapToTexel(new Vector3(t.x, 0, -t.y), 0, MPP);
      expect(Math.abs(remainderPx.x)).toBeLessThan(0.01);
      expect(Math.abs(remainderPx.y)).toBeLessThan(0.01);
    }
  });

  it('covers the walled city with a few hundred tiles', () => {
    const n = cityGrid().tiles.length;
    expect(n).toBeGreaterThan(250);
    expect(n).toBeLessThan(450);
  });

  it('keeps only tiles near the boundary', () => {
    const square: [number, number][] = [[-50, -50], [50, -50], [50, 50], [-50, 50]];
    const g = buildGrid(square);
    expect(g.tiles.length).toBeGreaterThan(0);
    expect(g.tiles.length).toBeLessThanOrEqual(g.rows * g.cols);
  });

  it('pilot is a 3x3 block', () => {
    const p = pilotTiles();
    expect(p).toHaveLength(9);
    expect(new Set(p.map((t) => t.row)).size).toBe(3);
    expect(new Set(p.map((t) => t.col)).size).toBe(3);
  });
});
