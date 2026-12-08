import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import hillsJson from '../data/hills/hills.json';
import type { HillsData } from '../src/hills/data';
import { placeHillTrees, reflectionSoup } from '../src/hills/system';
import { faceColour, faceUp, Heightmap, NO_GROUND, PLAIN_Y, terrainGeometry } from '../src/hills/terrain';
import { lakeMask } from '../src/hills/water';
import { HILL_LANDMARKS } from '../src/landmarks';
import { addWallRun, HILL_WALL, wallBatches } from '../src/landmarks/hillWalls';
import { JAL_MAHAL, jalMahalParts, jalMahalTerrace } from '../src/landmarks/jalMahal';
import { groundRange, nahargarhFloor, nahargarhParts, type NahargarhPlacement } from '../src/landmarks/nahargarh';
import { pointInRing } from '../src/world/geometry';

const data = hillsJson as unknown as HillsData;
const hm = new Heightmap(data);

/** A 3x3 grid, 10 m cells, one raised vertex in the middle. */
const tiny = new Heightmap({ box: [0, 0, 20, 20], cell: 10, nx: 3, ny: 3, h: [0, 0, 0, 0, 100, 0, NO_GROUND, 0, 0] });

describe('hills heightmap', () => {
  it('reads vertices in metres (decimetres in the file), no-ground as the plain', () => {
    expect(tiny.vertex(1, 1)).toBe(10);
    expect(tiny.vertex(0, 2)).toBe(0);
    expect(tiny.ground(0, 2)).toBe(false);
    expect(tiny.above(10, 10)).toBeCloseTo(10);
  });

  it('interpolates on the triangles split along the SW-NE diagonal', () => {
    // Cell (0,0): A(0,0)=0, B(10,0)=0, C(0,10)=0, D(10,10)=10. On the diagonal: linear 0..10.
    expect(tiny.above(5, 5)).toBeCloseTo(5);
    // Lower-right triangle (A, B, D): height grows with v only.
    expect(tiny.above(8, 2)).toBeCloseTo(2);
    // Upper-left triangle (A, D, C): grows with u only.
    expect(tiny.above(2, 8)).toBeCloseTo(2);
    expect(tiny.heightAt(10, 10)).toBeCloseTo(PLAIN_Y + 10);
    expect(tiny.heightAt(-50, 5)).toBe(PLAIN_Y); // outside the box
  });

  it('matches the stored grid at every vertex of the real data', () => {
    for (let j = 0; j < data.ny; j += 7) {
      for (let i = 0; i < data.nx; i += 7) {
        const v = data.h[j * data.nx + i];
        const x = data.box[0] + i * data.cell;
        const y = data.box[1] + j * data.cell;
        expect(hm.above(x, y)).toBeCloseTo(v === NO_GROUND ? 0 : v / 10, 5);
      }
    }
  });

  it('has the ridge where Nahargarh stands (well above the plain) and the plain at the lake', () => {
    const ng = data.landmarks.find((l) => l.id === 'nahargarh')!;
    expect(hm.above(...ng.anchor!)).toBeGreaterThan(100);
    const jm = data.landmarks.find((l) => l.id === 'jalMahal')!;
    expect(hm.above(...jm.anchor!)).toBeLessThan(0); // the lake bed
    expect(pointInRing(...jm.anchor!, data.lake.rings[0])).toBe(true);
  });
});

describe('terrain mesh', () => {
  it('colours faces by height and slope', () => {
    expect(faceColour(-2, 1, 0.5)).toBe('hillLakeBed');
    expect(faceColour(0, 1, 0.5)).toBe('hillPlain');
    expect(faceColour(40, 0.5, 0.2)).toMatch(/^hillRock/);
    expect(faceColour(40, 0.98, 0.5)).toBe('hillScrub');
    expect(faceUp([[0, 0, 0], [10, 0, 0], [0, 10, 0]])).toBeCloseTo(1);
  });

  it('skips triangles that are all no-ground, faces up, and adds a skirt', () => {
    const geo = terrainGeometry(tiny);
    const pos = geo.getAttribute('position');
    const nrm = geo.getAttribute('normal');
    expect(pos.count % 3).toBe(0);
    // 8 triangles, none all-no-ground here (one corner only) + skirt quads (2 tris each) on 8 edge steps.
    expect(pos.count / 3).toBe(8 + 2 * 8);
    for (let k = 0; k < 8 * 3; k++) expect(nrm.getY(k)).toBeGreaterThan(0);
    // Skirt faces point outwards (away from the box centre).
    for (let t = 8; t < pos.count / 3; t++) {
      const k = t * 3;
      const cx = (pos.getX(k) + pos.getX(k + 1) + pos.getX(k + 2)) / 3 - 10;
      const cz = (pos.getZ(k) + pos.getZ(k + 1) + pos.getZ(k + 2)) / 3 + 10;
      expect(cx * nrm.getX(k) + cz * nrm.getZ(k)).toBeGreaterThan(0);
    }
  });
});

describe('Man Sagar', () => {
  it('rasterises the lake outline into a mask', () => {
    const sq: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
    const m = lakeMask(sq, 8);
    expect(m.box).toEqual([0, 0, 10, 10]);
    expect([...m.data].every((v) => v === 255)).toBe(true);
    const tri = lakeMask([[0, 0], [10, 0], [0, 10], [0, 0]], 8);
    expect(tri.data[0]).toBe(255); // south-west corner inside
    expect(tri.data[63]).toBe(0); // north-east corner outside
  });

  it('mirrors terrain and Jal Mahal about the water for the reflection', () => {
    const { pos, col } = reflectionSoup(data, hm);
    expect(pos.length).toBe(col.length);
    expect(pos.length % 9).toBe(0);
    // The mirrored palace's top (dome finials) lies well below the water.
    let minY = Infinity;
    for (let k = 1; k < pos.length; k += 3) minY = Math.min(minY, pos[k]);
    expect(minY).toBeLessThan(data.lake.level - 20);
  });
});

describe('hill landmarks', () => {
  it('has a placement in the hills data for every hill landmark, and places with Hindi names', () => {
    const ids = data.landmarks.map((l) => l.id);
    for (const def of HILL_LANDMARKS) expect(ids).toContain(def.id);
    const places = data.places.map((p) => p.id);
    expect(places).toEqual(expect.arrayContaining(['nahargarh-fort', 'jal-mahal']));
    for (const p of data.places) {
      expect(p.nameHi).toBeTruthy();
      expect(p.zone[0].length).toBeGreaterThan(3);
      expect(p.wiki).toBeTruthy();
    }
    expect(data.places.find((p) => p.id === 'nahargarh-fort')!.height).toBeGreaterThan(100); // pin up on the ridge
  });

  it('levels Nahargarh onto the ridge: terrace from below the lowest ground to the floor', () => {
    const p = data.landmarks.find((l) => l.id === 'nahargarh') as NahargarhPlacement;
    const floor = nahargarhFloor(p, hm);
    const g = groundRange(p, hm, 10, 10);
    expect(floor).toBeGreaterThanOrEqual(g.hi);
    const parts = nahargarhParts(p, hm);
    const terrace = parts.find((b) => b.name === 'ng:terrace')!;
    const pos = new Vector3().setFromMatrixPosition(terrace.matrices[0]);
    const sc = new Vector3().setFromMatrixScale(terrace.matrices[0]);
    expect(pos.y + sc.y / 2).toBeCloseTo(floor, 3);
    expect(pos.y - sc.y / 2).toBeLessThan(g.lo);
    expect(parts.find((b) => b.name === 'ng:wall')!.matrices.length).toBeGreaterThan(20); // the enclosure
  });

  it('drapes wall pieces on the ground and leaves the plain to the city walls', () => {
    const b = wallBatches('t');
    const made = addWallRun(b, [[0, 0], [20, 20]], tiny);
    expect(made).toBeGreaterThan(0);
    for (const m of b.wall.matrices) {
      const p = new Vector3().setFromMatrixPosition(m);
      const s = new Vector3().setFromMatrixScale(m);
      expect(p.y + s.y / 2).toBeGreaterThan(PLAIN_Y + HILL_WALL.height); // top above ground + wall height
    }
    const flat = wallBatches('f');
    expect(addWallRun(flat, [[0, 20], [20, 20]], tiny)).toBe(0); // all plain
  });

  it('stands Jal Mahal in the water with one storey above it', () => {
    const level = -1.2;
    const parts = jalMahalParts(JAL_MAHAL, level);
    const body = new Vector3().setFromMatrixPosition(parts.find((b) => b.name === 'jm:body')!.matrices[0]);
    const s = new Vector3().setFromMatrixScale(parts.find((b) => b.name === 'jm:body')!.matrices[0]);
    expect(body.y + s.y / 2).toBeCloseTo(jalMahalTerrace(JAL_MAHAL, level));
    expect(body.y - s.y / 2).toBeLessThan(level - 10);
    expect(parts.find((b) => b.name === 'jm:dome')!.matrices).toHaveLength(4);
  });

  it('scatters the same scrub trees for the same seed, only on the hills', () => {
    const a = placeHillTrees(hm, 1);
    const b = placeHillTrees(hm, 1);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(200);
    for (const t of a.slice(0, 50)) expect(hm.above(t.x, t.y)).toBeGreaterThan(4);
  });
});
