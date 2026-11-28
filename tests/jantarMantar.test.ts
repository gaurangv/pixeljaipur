import { Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import landmarks from '../data/build/walled/landmarks.json';
import { LANDMARKS } from '../src/landmarks';
import { eclipticPoleAt, jantarMantarParts, JM, layoutSamrat } from '../src/landmarks/jantarMantar';
import { placementMatrix, type LandmarkPlacement } from '../src/landmarks/registry';

const list = (Array.isArray(landmarks) ? landmarks : (landmarks as { landmarks: LandmarkPlacement[] }).landmarks) as LandmarkPlacement[];
const placement = list.find((p) => p.id === 'jantarMantar')!;

/** World matrix of every instance of a batch (local frame -> placement). */
function worldMatrices(name: string): Matrix4[] {
  const b = jantarMantarParts(placement).find((x) => x.name === name)!;
  const m = placementMatrix(placement);
  return b.matrices.map((x) => x.clone().premultiply(m));
}

describe('Jantar Mantar', () => {
  it('is registered and has a placement', () => {
    expect(LANDMARKS.some((d) => d.id === 'jantarMantar')).toBe(true);
    expect(placement?.anchor).toBeDefined();
  });

  it('points the Vrihat Samrat gnomon edge at the celestial pole (true north, latitude elevation)', () => {
    // The first two wedges are the Vrihat parapets; their slope runs (0, +1, -1) in unit coords.
    const [w] = worldMatrices('jm:gnomon');
    const slope = new Vector3(0, 1, -1).transformDirection(w);
    // world: +x east, +y up, -z north
    expect(slope.x).toBeCloseTo(0, 6);
    expect(slope.z).toBeLessThan(0);
    const elev = Math.atan2(slope.y, -slope.z) * (180 / Math.PI);
    expect(elev).toBeCloseTo(JM.latDeg, 4);
  });

  it('puts the Vrihat gnomon at the OSM instrument and 22.6 m tall', () => {
    const [w] = worldMatrices('jm:gnomon');
    const pos = new Vector3().setFromMatrixPosition(w);
    expect(Math.abs(pos.x - JM.vrihat.at[0])).toBeLessThan(3); // parapet sits ~2 m off the centre line
    expect(-pos.z).toBeCloseTo(JM.vrihat.at[1], 4);
    const { H } = layoutSamrat(JM.vrihat, JM.latDeg);
    expect(H).toBeGreaterThan(22);
    expect(H).toBeLessThan(23);
  });

  it('hangs the quadrants in the equatorial plane, above the ground', () => {
    for (const s of [JM.vrihat, JM.laghu, JM.rashi]) {
      for (const alt of [3.5, JM.latDeg, 50.4]) {
        const l = layoutSamrat(s, alt);
        const a = (alt * Math.PI) / 180;
        // lowest point of the arc (noon) stays above the platform
        expect(l.hc - s.R * Math.cos(a)).toBeGreaterThan(s.platformH);
        // the centre lies on the gnomon edge
        expect(l.hc).toBeLessThanOrEqual(l.foot + l.H + 1e-9);
        expect(Math.abs(l.zc)).toBeLessThanOrEqual(s.L / 2 + 1e-9);
      }
    }
  });

  it('aims the Rashivalaya gnomons at the ecliptic pole', () => {
    const cap = eclipticPoleAt(270); // pole at upper culmination: due north, 90 - (66.56 - lat)
    expect(cap.azDeg).toBeCloseTo(0, 4);
    expect(cap.altDeg).toBeCloseTo(90 - (90 - JM.obliquityDeg - JM.latDeg), 4);
    const can = eclipticPoleAt(90); // lower culmination: due north, nearly on the horizon
    expect(can.azDeg).toBeCloseTo(0, 4);
    expect(can.altDeg).toBeCloseTo(JM.latDeg - JM.obliquityDeg, 4);
    // Aries on the meridian (LST 0h): the pole (RA 18h) is 6h past it, swung west of north; Libra: east.
    const ari = eclipticPoleAt(0);
    const lib = eclipticPoleAt(180);
    expect(ari.azDeg).toBeGreaterThan(270);
    expect(lib.azDeg).toBeGreaterThan(0);
    expect(lib.azDeg).toBeLessThan(90);
    expect(ari.azDeg).toBeCloseTo(360 - lib.azDeg, 6);
    expect(ari.altDeg).toBeCloseTo(lib.altDeg, 6);
    expect(JM.rashis).toHaveLength(12);
  });

  it('keeps every instrument inside the reserved plot', () => {
    const ring = placement.reserved![0];
    const inside = ([x, y]: readonly number[]) => {
      let c = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i];
        const [xj, yj] = ring[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
      }
      return c;
    };
    const pts = [
      JM.vrihat.at, JM.laghu.at, ...JM.rashis.map((r) => r.at), ...JM.jaiPrakash.at, ...JM.kapali.at, ...JM.chakra.at,
      ...JM.ram.at, JM.digamsa.at, JM.kranti.at, JM.dhruva.at, JM.nadivalaya.at, JM.bhitti.at, JM.observer.at,
    ];
    for (const p of pts) expect(inside(p), `${p}`).toBe(true);
  });

  it('builds only valid, right-handed instance transforms and stays cheap', () => {
    const batches = jantarMantarParts(placement);
    let n = 0;
    for (const b of batches) {
      for (const m of b.matrices) {
        expect(m.elements.every(Number.isFinite)).toBe(true);
        expect(m.determinant()).toBeGreaterThan(0);
        n++;
      }
    }
    expect(n).toBeLessThan(2500);
    // Only shared geometries: building twice gives the same geometry objects.
    const again = jantarMantarParts(placement);
    batches.forEach((b, i) => expect(again[i].geometry).toBe(b.geometry));
  });
});
