import { Mesh, type BufferGeometry } from 'three';
import { toonVertex } from '../render/materials';
import type { PaletteKey } from '../render/palette';
import { Soup } from './terrain';

/*
 * The open Amber jeep (p4-amber): boxes merged into ONE vertex-coloured geometry, so the
 * moving jeep costs one draw call (plus its shadow). Local frame: +x forward, y up, +z to the
 * jeep's right; metres. Built once at module level.
 */

function box(s: Soup, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, c: PaletteKey) {
  const p = (x: number, y: number, z: number) => [x, y, z];
  // +y top, -y bottom, +x front, -x back, +z right, -z left (all CCW from outside).
  s.quad(p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0), p(x0, y1, z0), c);
  s.quad(p(x0, y0, z0), p(x1, y0, z0), p(x1, y0, z1), p(x0, y0, z1), c);
  s.quad(p(x1, y0, z1), p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1), c);
  s.quad(p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0), c);
  s.quad(p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1), c);
  s.quad(p(x1, y0, z0), p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0), c);
}

function jeepGeometry(): BufferGeometry {
  const s = new Soup();
  // Wheels and spare.
  for (const x of [-1.15, 1.15]) for (const z of [-0.95, 0.65]) box(s, x - 0.38, x + 0.38, 0, 0.76, z, z + 0.3, 'tyre');
  box(s, -2.05, -1.85, 0.6, 1.3, -0.35, 0.35, 'tyre');
  // Body, bonnet, wings, grille, headlights.
  box(s, -1.85, 1.75, 0.42, 1.08, -0.82, 0.82, 'amberJeep');
  box(s, 0.55, 1.8, 1.08, 1.22, -0.72, 0.72, 'amberJeep');
  box(s, 1.75, 1.85, 0.5, 1.1, -0.6, 0.6, 'tyre');
  for (const z of [-0.6, 0.45]) box(s, 1.82, 1.9, 0.82, 1.0, z, z + 0.15, 'headlight');
  box(s, 1.8, 1.92, 0.36, 0.5, -0.86, 0.86, 'tyre'); // bumper
  // Windscreen frame, seats, roll cage and the canvas hood over the back.
  box(s, 0.5, 0.6, 1.08, 1.75, -0.8, 0.8, 'tyre');
  box(s, 0.52, 0.58, 1.22, 1.68, -0.72, 0.72, 'amberMirror');
  box(s, -1.5, 0.1, 1.08, 1.38, -0.75, 0.75, 'clothMaroon');
  for (const x of [-1.75, -0.1]) for (const z of [-0.8, 0.72]) box(s, x, x + 0.08, 1.08, 2.0, z, z + 0.08, 'tyre');
  box(s, -1.85, 0.0, 1.98, 2.08, -0.86, 0.86, 'amberJeepTop');
  box(s, -1.85, -1.75, 1.45, 2.0, -0.86, 0.86, 'amberJeepTop');
  // Driver (right-hand drive) in a saffron safa, a visitor behind.
  box(s, -0.15, 0.2, 1.38, 1.85, 0.12, 0.62, 'clothWhite');
  box(s, -0.08, 0.16, 1.85, 2.0, 0.24, 0.5, 'skin');
  box(s, -0.1, 0.18, 1.96, 2.06, 0.2, 0.54, 'clothSaffron');
  box(s, -1.2, -0.85, 1.38, 1.8, -0.55, -0.1, 'clothRani');
  box(s, -1.12, -0.9, 1.8, 1.96, -0.44, -0.2, 'skin');
  return s.geometry();
}

const geo = jeepGeometry();
/** Jeep drawn larger than life so it reads at the ride zoom (documented in docs/decisions/p4-amber.md). */
export const JEEP_SCALE = 1.6;

/** A jeep mesh (one draw call). Position it at the road surface; rotation.y = heading. */
export function createJeep(): Mesh {
  const m = new Mesh(geo, toonVertex());
  m.name = 'amber:jeep';
  // Hero scale: a true-size jeep is a dozen texels at the ride zoom; 1.6x reads as a jeep.
  m.scale.setScalar(JEEP_SCALE);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
