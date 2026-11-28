import { BoxGeometry, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { MeshPools, poolMesh, withMeshSink } from '../src/world/meshPools';

const mat = new MeshBasicMaterial();

describe('MeshPools', () => {
  it('keeps one mesh per key however many chunks add to it, and compacts on remove', () => {
    const pools = new MeshPools();
    const a = new Mesh(new PlaneGeometry(1, 1), mat);
    a.position.set(10, 0, 0);
    pools.add('a', 'ground', a);
    pools.add('b', 'ground', new Mesh(new PlaneGeometry(1, 1), mat));
    pools.add('b', 'walls', new Mesh(new BoxGeometry(1, 1, 1), mat));
    expect(pools.group.children).toHaveLength(2);
    expect(pools.stats.vertices).toBe(6 + 6 + 36); // non-indexed
    const ground = pools.group.children[0] as Mesh;
    const pos = ground.geometry.getAttribute('position');
    expect(pos.getX(0)).toBeCloseTo(9.5); // chunk a's transform is baked in
    pools.remove('a');
    expect(ground.geometry.drawRange.count).toBe(6);
    expect(pos.getX(0)).toBeCloseTo(-0.5); // chunk b moved down into a's slot
    expect(pools.stats.vertices).toBe(42);
  });

  it('grows past its initial capacity without losing data', () => {
    const pools = new MeshPools();
    for (let i = 0; i < 2000; i++) {
      const m = new Mesh(new BoxGeometry(1, 1, 1, 2, 2, 2), mat);
      m.position.x = i;
      pools.add(`c${i}`, 'walls', m);
    }
    const g = (pools.group.children[0] as Mesh).geometry;
    expect(g.drawRange.count).toBe(pools.stats.vertices);
    expect(g.getAttribute('position').count).toBeGreaterThanOrEqual(pools.stats.vertices);
  });

  it('poolMesh only diverts meshes while a sink is active', () => {
    const got: string[] = [];
    expect(poolMesh('k', new Mesh(new PlaneGeometry(), mat))).toBe(false);
    withMeshSink((key) => got.push(key), () => expect(poolMesh('k', new Mesh(new PlaneGeometry(), mat))).toBe(true));
    expect(got).toEqual(['k']);
  });
});
