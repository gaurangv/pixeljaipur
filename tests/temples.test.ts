import { Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import landmarks from '../data/build/walled/landmarks.json';
import { buildLandmarks, type LandmarkPlacement } from '../src/landmarks/registry';
import { GOVIND, bays, govindDevJi } from '../src/landmarks/govindDevJi';
import { TRIPOLIA, tripolia } from '../src/landmarks/tripolia';
import { ISARLAT, ISARLAT_SITE, isarlat, isarlatHeight, isarlatParts, shaftWidth } from '../src/landmarks/isarlat';

const placements = landmarks.landmarks as unknown as LandmarkPlacement[];
const placementOf = (id: string) => placements.find((p) => p.id === id)!;

/** World-space centres (three.js: x east, y up, -z north) of every instance of a built landmark. */
function worldCentres(def: Parameters<typeof buildLandmarks>[1][number]): Vector3[] {
  const out: Vector3[] = [];
  buildLandmarks([placementOf(def.id)], [def], (_owner, batches) => {
    for (const b of batches) for (const m of b.matrices) out.push(new Vector3().setFromMatrixPosition(m));
  });
  return out;
}

/** Even-odd point-in-ring test (data coords). */
function inside(ring: number[][], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** Distance from a point to a ring's edges. */
function edgeDist(ring: number[][], x: number, y: number): number {
  let d = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j];
    const [bx, by] = ring[i];
    const l2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l2));
    d = Math.min(d, Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)));
  }
  return d;
}

/** Share of a landmark's instance centres inside its reserved plot (facade ornaments may overhang by `slack` m). */
function shareInPlot(def: Parameters<typeof buildLandmarks>[1][number], slack = 1.5): number {
  const ring = placementOf(def.id).reserved![0];
  const c = worldCentres(def);
  return c.filter((v) => inside(ring, v.x, -v.z) || edgeDist(ring, v.x, -v.z) < slack).length / c.length;
}

describe('Isarlat', () => {
  it('is a seven-storey tower that tapers upwards, about 45 m tall', () => {
    expect(ISARLAT.storeys).toBe(7);
    for (let i = 1; i < ISARLAT.storeys; i++) expect(shaftWidth(i)).toBeLessThan(shaftWidth(i - 1));
    expect(isarlatHeight()).toBeGreaterThan(40);
    expect(isarlatHeight()).toBeLessThan(52);
    const top = Math.max(...isarlatParts().flatMap((b) => b.matrices.map((m) => new Vector3().setFromMatrixPosition(m).y)));
    expect(top).toBeLessThan(isarlatHeight());
  });

  it('stands on its real site (OSM tower), whatever the seam placement says', () => {
    const c = worldCentres(isarlat);
    const cx = c.reduce((s, v) => s + v.x, 0) / c.length;
    const cy = c.reduce((s, v) => s - v.z, 0) / c.length;
    expect(Math.hypot(cx - ISARLAT_SITE.xy[0], cy - ISARLAT_SITE.xy[1])).toBeLessThan(1.5);
  });

  it('builds the same matrices every time (deterministic, nothing shared between calls)', () => {
    const a = isarlatParts().flatMap((b) => b.matrices);
    const b = isarlatParts().flatMap((b) => b.matrices);
    expect(a.length).toBe(b.length);
    a.forEach((m: Matrix4, i) => expect(m.equals(b[i])).toBe(true));
  });
});

describe('Tripolia Gate', () => {
  it('has three passages, the middle one tallest', () => {
    expect(TRIPOLIA.midArch[1]).toBeGreaterThan(TRIPOLIA.sideArch[1]);
    expect(TRIPOLIA.midArch[0]).toBeGreaterThan(TRIPOLIA.sideArch[0]);
  });

  it('sits in the OSM city_gate footprint', () => {
    expect(shareInPlot(tripolia)).toBeGreaterThan(0.95);
  });
});

describe('Govind Dev Ji', () => {
  it('puts the sanctum at the north end, the hall in front of it and the porch south of the hall', () => {
    expect(GOVIND.sanctum.z1).toBeLessThanOrEqual(GOVIND.hall.z0);
    expect(GOVIND.hall.z1).toBeLessThanOrEqual(GOVIND.porch.z0);
    expect(GOVIND.porch.z1).toBeLessThan(GOVIND.garden.z0);
    // the satsang hall spans about 36 m (119 ft) north to south
    expect(GOVIND.hall.z1 - GOVIND.hall.z0).toBeGreaterThan(26);
    expect(GOVIND.hall.z1 - GOVIND.hall.z0).toBeLessThan(40);
  });

  it('spaces arch bays evenly inside the wall', () => {
    const xs = bays(0, 30, 4);
    expect(xs.length).toBe(7);
    expect(xs[0]).toBeGreaterThan(1.5);
    expect(xs[xs.length - 1]).toBeLessThan(28.5);
  });

  it('sits in its plot, garden included', () => {
    expect(shareInPlot(govindDevJi)).toBeGreaterThan(0.98);
  });
});
