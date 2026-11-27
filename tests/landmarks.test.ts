import { InstancedMesh, Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import landmarks from '../data/build/walled/landmarks.json';
import { LANDMARKS } from '../src/landmarks';
import { buildLandmarks, placementMatrix, type LandmarkDef } from '../src/landmarks/registry';
import { at, Batch, unitBox } from '../src/world/instancing';

const probe = (id: string): LandmarkDef => ({
  id,
  build: () => {
    const b = new Batch(`${id}:probe`, unitBox, 'sandstone');
    b.add(at(0, 0, 1, 1, 1, 1)); // one metre out of the facade
    return { batches: [b] };
  },
});

const posOf = (m: Matrix4) => new Vector3().setFromMatrixPosition(m);

describe('landmark registry', () => {
  it('turns local +z towards facingDeg and moves to the anchor (world = x, 0, -y)', () => {
    const east = posOf(new Matrix4().makeTranslation(0, 0, 1).premultiply(placementMatrix({ anchor: [10, 20], facingDeg: 0 })));
    expect(east.x).toBeCloseTo(11);
    expect(east.z).toBeCloseTo(-20);
    const north = posOf(new Matrix4().makeTranslation(0, 0, 1).premultiply(placementMatrix({ anchor: [10, 20], facingDeg: 90 })));
    expect(north.x).toBeCloseTo(10);
    expect(north.z).toBeCloseTo(-21);
  });

  it('uses the world frame when a placement has no anchor', () => {
    expect(placementMatrix({}).equals(new Matrix4())).toBe(true);
  });

  it('builds placed defs, skips defs or placements without a partner', () => {
    const g = buildLandmarks([{ id: 'a', anchor: [5, 5], facingDeg: 0 }, { id: 'orphan' }], [probe('a'), probe('noData')]);
    const meshes = g.children as InstancedMesh[];
    expect(meshes).toHaveLength(1);
    const m = new Matrix4();
    meshes[0].getMatrixAt(0, m);
    expect(posOf(m).x).toBeCloseTo(6);
    expect(posOf(m).z).toBeCloseTo(-5);
  });

  it('sends instanced parts to the sink under lm:<id>', () => {
    const owners: string[] = [];
    const g = buildLandmarks([{ id: 'a', anchor: [0, 0] }], [probe('a')], (owner) => owners.push(owner));
    expect(owners).toEqual(['lm:a']);
    expect(g.children).toHaveLength(0);
  });

  it('city data has a placement for every registered landmark, with ids unique', () => {
    const ids = landmarks.landmarks.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const def of LANDMARKS) expect(ids).toContain(def.id);
  });
});
