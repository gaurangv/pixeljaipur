import { Matrix4, Vector3, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import landmarks from '../data/build/walled/landmarks.json';
import { cityPalace, cityPalaceParts, convexCorners, edgesOf, PALACE, palaceToData, polyArea, rectsOf } from '../src/landmarks/cityPalace';
import { buildLandmarks, type LandmarkPlacement } from '../src/landmarks/registry';
import { unitArch, unitBox, unitCylinder, unitDome, unitFinial, unitHemisphere } from '../src/landmarks/shapes';

const placement = landmarks.landmarks.find((l) => l.id === 'cityPalace') as unknown as LandmarkPlacement;

const area = (r: number[]) => (r[1] - r[0]) * (r[3] - r[2]);

describe('City Palace layout', () => {
  it('splits every rectilinear footprint into rectangles of the same area', () => {
    const polys = [...PALACE.wings.map((w) => w.poly), PALACE.mubarak.poly];
    for (const poly of polys) {
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        expect(a[0] === b[0] || a[1] === b[1]).toBe(true); // axis-aligned edges only
      }
      const rs = rectsOf(poly);
      expect(rs.reduce((n, r) => n + area(r), 0)).toBeCloseTo(Math.abs(polyArea(poly)), 6);
    }
  });

  it('puts outward normals outside the polygon for either winding', () => {
    for (const poly of [PALACE.wings[0].poly, [...PALACE.wings[0].poly].reverse()]) {
      const rs = rectsOf(poly);
      for (const e of edgesOf(poly)) {
        const mid = [e.a[0] + e.t[0] * (e.len / 2) + e.n[0] * 0.1, e.a[1] + e.t[1] * (e.len / 2) + e.n[1] * 0.1];
        const inside = rs.some((r) => mid[0] > r[0] && mid[0] < r[1] && mid[1] > r[2] && mid[1] < r[3]);
        expect(inside).toBe(false);
      }
    }
  });

  it('lands the OSM footprints where OSM has them (palace frame -> data coords)', () => {
    // Chandra Mahal SW corner (way/521002319) and Diwan-i-Khas centre (way/455721904), data metres.
    const sw = palaceToData(PALACE.chandra.rect[0], PALACE.chandra.rect[2]);
    expect(Math.hypot(sw[0] + 347.2, sw[1] - 475.8)).toBeLessThan(1.5);
    const r = PALACE.diwanIKhas.rect;
    const c = palaceToData((r[0] + r[1]) / 2, (r[2] + r[3]) / 2);
    expect(Math.hypot(c[0] + 286, c[1] - 428)).toBeLessThan(2);
  });

  it('finds outside corners only, inset into the footprint', () => {
    const L: [number, number][] = [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]];
    for (const poly of [L, [...L].reverse()]) {
      const cs = convexCorners(poly, 1);
      expect(cs).toHaveLength(5);
      expect(cs).toContainEqual([9, 1]);
      expect(cs).not.toContainEqual([5, 5]);
    }
  });

  it('gives Chandra Mahal seven storeys that never widen upwards', () => {
    const t = PALACE.chandra.tiers;
    expect(t).toHaveLength(7);
    for (let i = 1; i < t.length; i++) {
      expect(t[i][0]).toBeLessThanOrEqual(t[i - 1][0]);
      expect(t[i][1]).toBeLessThanOrEqual(t[i - 1][1]);
    }
  });

  it('uses only the shared unit geometries, and stays cheap', () => {
    const shared = new Set<BufferGeometry>([unitBox, unitArch, unitDome, unitFinial, unitHemisphere, unitCylinder]);
    const parts = cityPalaceParts();
    for (const b of parts) expect(shared.has(b.geometry)).toBe(true);
    const keys = new Set(parts.filter((b) => b.matrices.length).map((b) => `${b.geometry.uuid}:${b.castShadow}`));
    expect(keys.size).toBeLessThanOrEqual(8);
    const n = parts.reduce((s, b) => s + b.matrices.length, 0);
    expect(n).toBeLessThan(20000);
    expect(cityPalaceParts().reduce((s, b) => s + b.matrices.length, 0)).toBe(n); // deterministic
  });

  it('puts the flag at the top of Chandra Mahal, at the real spot in the world', () => {
    const g = buildLandmarks([placement], [cityPalace]);
    let top = new Vector3(0, -1, 0);
    const m = new Matrix4();
    for (const mesh of g.children as import('three').InstancedMesh[]) {
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m);
        const p = new Vector3().setFromMatrixPosition(m);
        if (p.y > top.y) top = p;
      }
    }
    expect(top.y).toBeGreaterThan(30);
    // Chandra Mahal centre (way/521002319) is about data (-322, 481), world (x, -y).
    expect(Math.hypot(top.x + 322, -top.z - 481)).toBeLessThan(6);
  });
});
