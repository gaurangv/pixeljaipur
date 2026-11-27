import { Group, Matrix4, Quaternion, Vector3, type Object3D } from 'three';
import { buildPooled, type Batch } from '../world/instancing';

/*
 * Hand-built landmarks (Phase 3 step 2). One `LandmarkDef` per landmark, listed in
 * src/landmarks/index.ts; its placement comes from data/build/<slice>/landmarks.json
 * (written by scripts/build_slice.py from data/landmarks.curated.json).
 *
 * A builder returns batches in its LOCAL frame: x along the facade, y up, +z out of the
 * facade towards `facingDeg`. The registry moves them to the anchor. A placement without
 * an anchor uses the world frame directly (three.js: x east, y up, -z north), e.g. walls.
 *
 * In city mode the batches go into the city-wide InstancePools (owner `lm:<id>`), so box
 * parts share the buildings' pool and cost no extra draw calls.
 */

export interface LandmarkPlacement {
  id: string;
  name?: string;
  /** Facade centre at street level, data coords (x east, y north), metres. */
  anchor?: [number, number];
  /** Direction the facade faces, degrees CCW from +x (east), data coords. */
  facingDeg?: number;
  /** Plot cleared of generic buildings, data coords (list of rings). */
  reserved?: number[][][];
  /** Info-card place id (data/places.curated.json). */
  place?: string;
  /** Landmark-specific data from the build script (e.g. wall lines, gates). */
  data?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface LandmarkParts {
  batches: Batch[];
  /** Anything that can't be instanced (rare; costs its own draw calls). Local frame too. */
  objects?: Object3D[];
}

export interface LandmarkDef<P extends LandmarkPlacement = LandmarkPlacement> {
  id: string;
  build(p: P): LandmarkParts;
}

/** Local frame -> world matrix for a placement (identity without an anchor). */
export function placementMatrix(p: Pick<LandmarkPlacement, 'anchor' | 'facingDeg'>): Matrix4 {
  if (!p.anchor) return new Matrix4();
  // Local +z must point along `facingDeg` (data coords); world = (x, 0, -y).
  const th = ((p.facingDeg ?? -90) * Math.PI) / 180;
  const phi = Math.atan2(Math.cos(th), -Math.sin(th));
  return new Matrix4().compose(
    new Vector3(p.anchor[0], 0, -p.anchor[1]),
    new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), phi),
    new Vector3(1, 1, 1),
  );
}

export type LandmarkSink = (owner: string, batches: Batch[]) => void;

/**
 * Build every def that has a placement (and every placement that has a def; the rest are
 * skipped, so code and data can land in either order). With `sink` the instanced parts go
 * to the city pools; without, they become InstancedMeshes in the returned group.
 */
export function buildLandmarks(placements: LandmarkPlacement[], defs: LandmarkDef[], sink?: LandmarkSink): Group {
  const group = new Group();
  group.name = 'landmarks';
  const byId = new Map(placements.map((p) => [p.id, p]));
  for (const def of defs) {
    const p = byId.get(def.id);
    if (!p) continue;
    const parts = def.build(p);
    const m = placementMatrix(p);
    for (const b of parts.batches) for (const x of b.matrices) x.premultiply(m);
    if (sink) sink(`lm:${def.id}`, parts.batches);
    else for (const mesh of buildPooled(parts.batches, def.id)) group.add(mesh);
    for (const o of parts.objects ?? []) {
      o.applyMatrix4(m);
      group.add(o);
    }
  }
  return group;
}
