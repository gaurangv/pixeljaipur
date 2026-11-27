import { CylinderGeometry, SphereGeometry } from 'three';
import { unitBox, unitCylinder, unitDome } from '../world/instancing';

/*
 * Shared landmark geometries. Every distinct geometry opens ONE city-wide instance pool
 * (= one draw call + its shadow pass), so landmarks reuse these instead of making their own.
 * All are 1 m unit shapes centred on the origin: scale them per instance with `at(...)`.
 * Need a new shape? Make it module-level in your own file (never inside a build call).
 */
export { unitBox, unitCylinder, unitDome };

/** Tapered finial / kalash spike: 0.06 m top radius, 0.5 m base radius, 1 m tall. */
export const unitFinial = new CylinderGeometry(0.06, 0.5, 1, 8, 1);

/** Half dome (chhatri / temple dome): a hemisphere 1 m across, base at y = -0.25, top at y = +0.25. */
export const unitHemisphere = new SphereGeometry(0.5, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, -0.25, 0);

/** Arch top: a half cylinder (axis along z, flat side down), 1 m wide, 0.5 m tall, 1 m deep, centred. */
export const unitArch = new CylinderGeometry(0.5, 0.5, 1, 8, 1, false, -Math.PI / 2, Math.PI)
  .rotateX(Math.PI / 2)
  .translate(0, -0.25, 0);
