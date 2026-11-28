import { BufferAttribute, BufferGeometry, Group, Mesh, type Material } from 'three';

/*
 * City-wide merged-mesh pools: ONE Mesh per material key (each ground kind, the walls) for
 * the whole city, however many chunks are loaded. Each chunk owns a vertex range; unloading
 * a chunk compacts the pool. The InstancePools (pools.ts) do the same for instanced parts.
 * Together they keep draw calls flat when zoomed out over the whole walled city.
 */

const ATTRS = ['position', 'normal', 'color'] as const;
type AttrName = (typeof ATTRS)[number];

interface Range {
  start: number;
  count: number;
}

class MeshPool {
  mesh: Mesh;
  used = 0;
  readonly owners = new Map<string, Range>();

  constructor(
    readonly key: string,
    readonly attrs: AttrName[],
    material: Material,
    castShadow: boolean,
    receiveShadow: boolean,
    capacity: number,
    root: Group,
  ) {
    this.mesh = new Mesh(this.make(capacity), material);
    this.mesh.name = `meshPool:${key}`;
    this.mesh.castShadow = castShadow;
    this.mesh.receiveShadow = receiveShadow;
    this.mesh.frustumCulled = false; // spans the loaded area; the camera always sees part of it
    root.add(this.mesh);
  }

  private make(capacity: number): BufferGeometry {
    const g = new BufferGeometry();
    for (const a of this.attrs) g.setAttribute(a, new BufferAttribute(new Float32Array(capacity * 3), 3));
    g.setDrawRange(0, 0);
    return g;
  }

  get capacity(): number {
    return (this.mesh.geometry.getAttribute('position') as BufferAttribute).count;
  }

  private grow(need: number): void {
    let cap = this.capacity;
    if (need <= cap) return;
    while (cap < need) cap *= 2;
    const next = this.make(cap);
    for (const a of this.attrs) {
      (next.getAttribute(a).array as Float32Array).set((this.mesh.geometry.getAttribute(a).array as Float32Array).subarray(0, this.used * 3));
    }
    this.mesh.geometry.dispose();
    this.mesh.geometry = next;
    next.setDrawRange(0, this.used);
  }

  add(owner: string, g: BufferGeometry): void {
    const n = g.getAttribute('position').count;
    if (!n) return;
    this.grow(this.used + n);
    const start = this.used;
    for (const a of this.attrs) {
      const dst = this.mesh.geometry.getAttribute(a) as BufferAttribute;
      const src = g.getAttribute(a);
      if (src) (dst.array as Float32Array).set(src.array as Float32Array, start * 3);
      else (dst.array as Float32Array).fill(1, start * 3, (start + n) * 3); // missing colour = white
      dst.addUpdateRange(start * 3, n * 3);
      dst.needsUpdate = true;
    }
    this.used += n;
    this.owners.set(owner, { start, count: n });
    this.mesh.geometry.setDrawRange(0, this.used);
  }

  remove(owner: string): void {
    const r = this.owners.get(owner);
    if (!r) return;
    this.owners.delete(owner);
    const end = r.start + r.count;
    for (const a of this.attrs) {
      const attr = this.mesh.geometry.getAttribute(a) as BufferAttribute;
      const arr = attr.array as Float32Array;
      arr.copyWithin(r.start * 3, end * 3, this.used * 3);
      attr.addUpdateRange(r.start * 3, (this.used - end) * 3);
      attr.needsUpdate = true;
    }
    for (const o of this.owners.values()) if (o.start > r.start) o.start -= r.count;
    this.used -= r.count;
    this.mesh.geometry.setDrawRange(0, this.used);
  }
}

export class MeshPools {
  readonly group = new Group();
  private readonly pools = new Map<string, MeshPool>();

  constructor() {
    this.group.name = 'meshPools';
  }

  /**
   * Add a chunk's mesh to the pool for `key`. The mesh's own transform is baked in; the first
   * mesh for a key decides the pool's material and shadow flags.
   */
  add(owner: string, key: string, mesh: Mesh): void {
    mesh.updateMatrix();
    const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    g.applyMatrix4(mesh.matrix);
    let pool = this.pools.get(key);
    if (!pool) {
      const attrs = ATTRS.filter((a) => a !== 'color' || !!g.getAttribute('color'));
      pool = new MeshPool(key, attrs, mesh.material as Material, mesh.castShadow, mesh.receiveShadow, 1 << 16, this.group);
      this.pools.set(key, pool);
    }
    pool.add(owner, g);
    g.dispose();
  }

  remove(owner: string): void {
    for (const p of this.pools.values()) p.remove(owner);
  }

  get stats(): { pools: number; vertices: number } {
    let vertices = 0;
    for (const p of this.pools.values()) vertices += p.used;
    return { pools: this.pools.size, vertices };
  }
}

type MeshSink = (key: string, mesh: Mesh) => void;
let meshSink: MeshSink | null = null;

/** Run `build` with poolMesh() redirected into `into` (the chunk streamer's MeshPools). */
export function withMeshSink<T>(into: MeshSink, build: () => T): T {
  const prev = meshSink;
  meshSink = into;
  try {
    return build();
  } finally {
    meshSink = prev;
  }
}

/**
 * Builders call this for each merged static mesh. With a sink active (city chunks) the mesh
 * goes to the city-wide pool and is disposed (returns true); otherwise the caller adds it.
 */
export function poolMesh(key: string, mesh: Mesh): boolean {
  if (!meshSink) return false;
  meshSink(key, mesh);
  mesh.geometry.dispose();
  return true;
}
