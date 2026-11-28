import { Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import landmarks from '../data/build/walled/landmarks.json';
import { buildLandmarks, type LandmarkPlacement } from '../src/landmarks/registry';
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
