import { BoxGeometry, BufferGeometry, ConeGeometry, CylinderGeometry, Color, InstancedMesh, Matrix4, Quaternion, Vector3, type Material } from 'three';
import { toon, toonInstanced } from '../render/materials';
import { palette, type PaletteKey } from '../render/palette';

/** Shared unit cube for box-shaped modules (scale it per instance). */
export const unitBox = new BoxGeometry(1, 1, 1);
/** Shared 8-sided cone, 1 m wide and tall, centred: chhatri and jharokha domes. */
export const unitDome = new ConeGeometry(0.5, 1, 8, 1);
/** Shared 8-sided cylinder, 1 m wide and tall, centred: water tanks, columns, towers. */
export const unitCylinder = new CylinderGeometry(0.5, 0.5, 1, 8);

/** Collects transforms for one module (geometry + palette colour) and builds a single InstancedMesh. */
export class Batch {
  readonly matrices: Matrix4[] = [];
  constructor(
    readonly name: string,
    readonly geometry: BufferGeometry,
    readonly colour: PaletteKey,
    /** Small details (windows, sills, doors) skip the shadow pass: invisible there, and halves their cost. */
    readonly castShadow = true,
    /** Own material (shared, module-level) instead of the toon one, e.g. unlit night glows. Colour = per instance. */
    readonly material?: Material,
  ) {}

  add(m: Matrix4): void {
    this.matrices.push(m);
  }

  build(): InstancedMesh | null {
    if (!this.matrices.length) return null;
    const mesh = new InstancedMesh(this.geometry, this.material ?? toon(this.colour), this.matrices.length);
    this.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.castShadow = this.castShadow;
    mesh.receiveShadow = true;
    mesh.name = this.name;
    return mesh;
  }
}

/**
 * Draw-call saver: merge batches that share a geometry and shadow setting into ONE
 * InstancedMesh, with each instance keeping its palette colour (per-instance colour).
 * e.g. awnings in 5 colours + signboards + carts (all unit boxes) -> 1 draw call.
 */
export function buildPooled(batches: Batch[], name = 'pooled'): InstancedMesh[] {
  if (sink) {
    sink(batches);
    return [];
  }
  const groups = new Map<string, Batch[]>();
  for (const b of batches) {
    if (!b.matrices.length) continue;
    const key = batchKey(b);
    const list = groups.get(key) ?? [];
    list.push(b);
    groups.set(key, list);
  }
  const out: InstancedMesh[] = [];
  const c = new Color();
  for (const list of groups.values()) {
    if (list.length === 1) {
      out.push(list[0].build()!);
      continue;
    }
    const count = list.reduce((n, b) => n + b.matrices.length, 0);
    const mesh = new InstancedMesh(list[0].geometry, list[0].material ?? toonInstanced(), count);
    let i = 0;
    for (const b of list) {
      c.setHex(palette[b.colour]);
      for (const m of b.matrices) {
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, c);
        i++;
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.castShadow = list[0].castShadow;
    mesh.receiveShadow = true;
    mesh.name = `${name}:${list.map((b) => b.name).join('+')}`;
    out.push(mesh);
  }
  return out;
}

/** Batches that share this key can share one InstancedMesh (geometry, shadow flag, material). */
export const batchKey = (b: Batch) => `${b.geometry.uuid}:${b.castShadow}:${b.material?.uuid ?? 'toon'}`;

let sink: ((batches: Batch[]) => void) | null = null;

/**
 * Run `build` with every buildPooled() call redirected into `into` (the chunk streamer's
 * global InstancePools), so builders written for one scene work unchanged per chunk.
 */
export function withPoolSink<T>(into: (batches: Batch[]) => void, build: () => T): T {
  const prev = sink;
  sink = into;
  try {
    return build();
  } finally {
    sink = prev;
  }
}

/** Axis-aligned transform: centre (x, y, z), size (sx, sy, sz). */
export function at(x: number, y: number, z: number, sx: number, sy: number, sz: number): Matrix4 {
  return new Matrix4().compose(new Vector3(x, y, z), new Quaternion(), new Vector3(sx, sy, sz));
}
