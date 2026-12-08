import { Matrix4, Quaternion, Vector3, type InstancedMesh } from 'three';
import { Batch, buildPooled, unitBox } from './instancing';
import type { Pt } from './geometry';
import { FLOOR_H, GROUND_FLOOR_H, onFace, type ShopHouseSpec } from './shopHouse';

/*
 * Haveli parts (Generator v2): the courtyard floor with a tulsi planter, a colonnade on
 * every courtyard wall with window rows and chhajjas above, and a gateway on the street
 * front. The courtyard void itself is a hole in the wall extrusion (spec.rings), so the
 * roofs, parapets and roof clutter already keep out of it.
 *
 * Everything is unit boxes, so it joins existing pools: zero extra draw calls.
 */

const COURT_BAY = 2.6; // metres per courtyard arch
const _q = new Quaternion();
const _up = new Vector3(0, 1, 0);

function len(a: Pt, b: Pt): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

/** The longest street front, or null. */
export function mainFront(s: ShopHouseSpec): { a: Pt; b: Pt } | null {
  let best: { a: Pt; b: Pt } | null = null;
  for (const f of s.fronts) if (!best || len(f.a, f.b) > len(best.a, best.b)) best = { a: f.a, b: f.b };
  return best;
}

export function buildHaveliParts(specs: ShopHouseSpec[]): InstancedMesh[] {
  const floor = new Batch('haveli:floor', unitBox, 'genCourtyard', false);
  const planter = new Batch('haveli:planter', unitBox, 'sandstoneShade');
  const tulsi = new Batch('haveli:tulsi', unitBox, 'treeMid');
  const arch = new Batch('haveli:arch', unitBox, 'terracottaDeep', false);
  const pillar = new Batch('haveli:pillar', unitBox, 'genCourtyardPillar');
  const ledge = new Batch('haveli:ledge', unitBox, 'sandstone');
  const window = new Batch('haveli:window', unitBox, 'terracottaDeep', false);
  const sill = new Batch('haveli:sill', unitBox, 'limeWhiteShade', false);
  const gate = new Batch('haveli:gate', unitBox, 'genGate', false);
  const frame = new Batch('haveli:frame', unitBox, 'limeWhite', false);
  const canopy = new Batch('haveli:canopy', unitBox, 'sandstoneShade');
  const step = new Batch('haveli:step', unitBox, 'sandstone', false);

  for (const s of specs) {
    if (s.type !== 'haveli' || !s.courtyard) continue;
    const c = s.courtyard;

    // Paved floor (the ground layer has no 'building' kind, so this is what shows through).
    const e0 = [c[0], c[1]] as const;
    const e1 = [c[1], c[2]] as const;
    const w = len(...e0);
    const d = len(...e1);
    const cx = (c[0][0] + c[2][0]) / 2;
    const cy = (c[0][1] + c[2][1]) / 2;
    _q.setFromAxisAngle(_up, Math.atan2(e1[1][1] - e1[0][1], e1[1][0] - e1[0][0]));
    floor.add(new Matrix4().compose(new Vector3(cx, 0.06, -cy), _q.clone(), new Vector3(d + 0.3, 0.12, w + 0.3)));
    planter.add(new Matrix4().compose(new Vector3(cx, 0.55, -cy), _q.clone(), new Vector3(1.0, 0.9, 1.0)));
    tulsi.add(new Matrix4().compose(new Vector3(cx, 1.25, -cy), _q.clone(), new Vector3(0.7, 0.5, 0.7)));

    // Colonnade, chhajjas and window rows on each courtyard wall (onFace faces into the court: CW ring).
    for (let i = 0; i < c.length - 1; i++) {
      const a = c[i];
      const b = c[i + 1];
      const l = len(a, b);
      if (l < 2) continue;
      const bays = Math.max(1, Math.round(l / COURT_BAY));
      const bw = l / bays;
      for (let k = 0; k < bays; k++) {
        const m = (k + 0.5) * bw;
        arch.add(onFace(a, b, m, 0.12, bw * 0.66, GROUND_FLOOR_H * 0.72, 0.06));
      }
      for (let k = 0; k <= bays; k++) pillar.add(onFace(a, b, k * bw, 0.12, 0.4, GROUND_FLOOR_H - 0.3, 0.38));
      for (let fl = 1; fl < s.levels; fl++) {
        const y = GROUND_FLOOR_H + FLOOR_H * (fl - 1);
        ledge.add(onFace(a, b, l / 2, y - 0.25, l, 0.2, 0.55));
        for (let k = 0; k < bays; k++) {
          const m = (k + 0.5) * bw;
          window.add(onFace(a, b, m, y + 0.8, Math.min(1.0, bw * 0.45), 1.5, 0.05));
          sill.add(onFace(a, b, m, y + 0.68, Math.min(1.2, bw * 0.55), 0.12, 0.16));
        }
      }
    }

    // Gateway (pol) in the middle of the street front: dark arch in a lime-white frame, canopy, step.
    const f = mainFront(s);
    if (f) {
      const l = len(f.a, f.b);
      if (l >= 5) {
        const m = l / 2;
        const gh = Math.min(3.4, GROUND_FLOOR_H - 0.3);
        frame.add(onFace(f.a, f.b, m, 0, 3.4, gh + 0.5, 0.12));
        gate.add(onFace(f.a, f.b, m, 0, 2.4, gh, 0.18));
        canopy.add(onFace(f.a, f.b, m, gh + 0.5, 4.0, 0.22, 0.95));
        step.add(onFace(f.a, f.b, m, 0, 3.0, 0.22, 0.9));
      }
    }
  }
  return buildPooled([floor, planter, tulsi, arch, pillar, ledge, window, sill, gate, frame, canopy, step], 'haveli');
}
