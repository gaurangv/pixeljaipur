import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import landmarks from '../data/build/walled/landmarks.json';
import lanesFile from '../data/build/walled/lanes.json';
import { GATE, gateLayout, type GateSpec } from '../src/landmarks/gates';
import { unitArch, unitBox, unitCylinder, unitFinial, unitHemisphere } from '../src/landmarks/shapes';
import { cutWallLines, gateZone, layoutWalls, wallParts, type WallsPlacement } from '../src/landmarks/walls';

const placement = landmarks.landmarks.find((l) => l.id === 'walls') as unknown as WallsPlacement;

describe('city walls', () => {
  it('has wall lines and the eight gates in the city data', () => {
    expect(placement.data.lines.length).toBeGreaterThan(10);
    expect(placement.data.gates.map((g) => g.id).sort()).toEqual(
      ['ajmeri-gate', 'chandpol', 'gangapol', 'ghat-gate', 'new-gate-man-gate', 'sanganeri-gate', 'suraj-pol', 'zorawar-singh-gate'],
    );
  });

  it('cuts a gate footprint out of a wall line', () => {
    const zone = { c: [0, 0] as [number, number], u: [0, 1] as [number, number], along: 8, across: 10 };
    const runs = cutWallLines([{ id: 'w', pts: [[-20, 0], [0, 0], [20, 0]] }], [zone]);
    expect(runs).toHaveLength(2);
    expect(runs[0][0][0]).toBeCloseTo(-20);
    expect(runs[0][runs[0].length - 1][0]).toBeCloseTo(-10);
    expect(runs[1][0][0]).toBeCloseTo(10);
    expect(runs[1][runs[1].length - 1][0]).toBeCloseTo(20);
  });

  it('keeps connected segments in one run (for mitred corners)', () => {
    const runs = cutWallLines([{ id: 'w', pts: [[0, 0], [10, 0], [10, 10], [0, 10]] }], []);
    expect(runs).toEqual([[[0, 0], [10, 0], [10, 10], [0, 10]]]);
  });

  it('puts the merlons on the outer side of a ring', () => {
    const ring: [number, number][] = [[-50, -50], [50, -50], [50, 50], [-50, 50], [-50, -50]];
    const L = layoutWalls({ data: { lines: [{ id: 'r', pts: ring }], gates: [] } });
    for (const s of L.segs) {
      const dx = (s.b[0] - s.a[0]) / s.len, dy = (s.b[1] - s.a[1]) / s.len;
      const mid = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2];
      const outer = [mid[0] - dy * s.out, mid[1] + dx * s.out]; // one metre to the outer side
      expect(Math.hypot(outer[0], outer[1])).toBeGreaterThan(Math.hypot(mid[0], mid[1]));
    }
  });

  it('leaves no OSM wall inside a gate (only the gate wings)', () => {
    const L = layoutWalls(placement);
    const osmSegs = L.segs.slice(0, L.segs.length - L.wings);
    for (const g of L.gates) {
      const z = gateZone(g);
      for (const s of osmSegs) {
        const m = [(s.a[0] + s.b[0]) / 2 - z.c[0], (s.a[1] + s.b[1]) / 2 - z.c[1]];
        const along = Math.abs(m[0] * z.u[0] + m[1] * z.u[1]);
        const across = Math.abs(-m[0] * z.u[1] + m[1] * z.u[0]);
        expect(along <= z.along - 1e-6 && across <= z.across - 1e-6, `${g.id}`).toBe(false);
      }
    }
  });

  it('lets every traffic lane through an arch, never through a pier or tower', () => {
    const lanes = (lanesFile.lanes as { p: number[] }[]).map((l) => {
      const pts: [number, number][] = [];
      let x = 0, y = 0;
      for (let i = 0; i < l.p.length; i += 2) {
        x += l.p[i];
        y += l.p[i + 1];
        pts.push([x / 10, y / 10]);
      }
      return pts;
    });
    const vehicleHalf = 1.0;
    for (const spec of placement.data.gates as GateSpec[]) {
      const L = gateLayout(spec);
      const f = (L.facingDeg * Math.PI) / 180;
      const u = [Math.cos(f), Math.sin(f)], v = [-u[1], u[0]];
      for (const pts of lanes) {
        for (let i = 0; i + 1 < pts.length; i++) {
          const [a, b] = [pts[i], pts[i + 1]];
          const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5));
          for (let k = 0; k <= n; k++) {
            const x = a[0] + ((b[0] - a[0]) * k) / n - L.at[0], y = a[1] + ((b[1] - a[1]) * k) / n - L.at[1];
            const s = x * u[0] + y * u[1], t = x * v[0] + y * v[1];
            if (Math.abs(s) > GATE.depth / 2 || Math.abs(t) > L.half) continue;
            const inArch = L.archX.some((cx) => Math.abs(t - cx) <= L.archW / 2 - vehicleHalf + 0.6);
            expect(inArch, `${spec.id}: lane at across ${t.toFixed(1)}`).toBe(true);
          }
        }
      }
    }
  });

  it('builds only from the shared unit shapes, with finite transforms, deterministically', () => {
    const shared = new Set([unitBox, unitCylinder, unitArch, unitHemisphere, unitFinial].map((g) => g.uuid));
    const a = wallParts(placement);
    const b = wallParts(placement);
    let n = 0;
    a.forEach((batch, i) => {
      expect(shared.has(batch.geometry.uuid), batch.name).toBe(true);
      batch.matrices.forEach((m, j) => {
        expect(m.elements.every(Number.isFinite), batch.name).toBe(true);
        expect(m.equals(b[i].matrices[j])).toBe(true);
        n++;
      });
    });
    expect(n).toBeGreaterThan(2000);
    // At most this many distinct (geometry, shadow) pools: keeps the draw-call budget honest.
    expect(new Set(a.filter((x) => x.matrices.length).map((x) => `${x.geometry.uuid}:${x.castShadow}`)).size).toBeLessThanOrEqual(6);
  });

  it('stands the wall on the ground and the gates above the wall', () => {
    const parts = wallParts(placement);
    const ys = parts.flatMap((p) => p.matrices.map((m) => new Vector3().setFromMatrixPosition(m).y));
    expect(Math.min(...ys)).toBeGreaterThan(0);
    const gate = gateLayout(placement.data.gates[0] as GateSpec);
    expect(gate.bodyH).toBeGreaterThan(6);
  });
});
