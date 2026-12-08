import { Color, Group } from 'three';
import type { System, WorldContext } from '../core/systems';
import { jalMahalParts } from '../landmarks/jalMahal';
import { placementMatrix } from '../landmarks/registry';
import { unitHemisphere } from '../landmarks/shapes';
import { cameraBasis } from '../render/camera';
import type { PaletteKey } from '../render/palette';
import { blendHex, effectiveAltitude, presetWeights, PRESETS, type Preset, type PresetKey, sunPosition } from '../sky/sunModel';
import { at, Batch } from '../world/instancing';
import { mulberry32, range } from '../world/rng';
import { hillsData, type HillsData } from './data';
import { buildTerrain, Heightmap, hillsHeightmap, PLAIN_Y, terrainGeometry } from './terrain';
import { buildReflection, buildWater, mirrorBatches, mirrorGeometry, waterUniforms } from './water';

/*
 * Beyond the walls (p4-hills): the terrain mesh, scrub trees, Man Sagar's water and its
 * reflection, plugged in as a System so main.ts only has to merge the hills' landmark
 * placements, places and view bounds. The landmarks themselves (Nahargarh, its walls, Jal Mahal)
 * go through the landmark registry like the city's. City mode only.
 *
 * Draw calls: terrain (+ shadow), water, reflection; trees share the hemisphere pool.
 */

const WATER: Record<PresetKey, PaletteKey> = { noon: 'waterNoon', golden: 'waterGolden', dusk: 'waterDusk', night: 'waterNight' };
const REFLECT: Record<PresetKey, PaletteKey> = { noon: 'reflectNoon', golden: 'reflectGolden', dusk: 'reflectDusk', night: 'reflectNight' };

/** Terrain within this distance of the lake's bounding box goes into the reflection. */
const REFLECT_REACH = 900;

export interface TreeSpot {
  x: number;
  y: number;
  /** three.js y of the ground. */
  g: number;
  r: number;
  dark: boolean;
}

/**
 * Seeded scrub trees on the hills: about one in `every` grid cells that are clearly hill
 * (above the plain, not steep rock), jittered inside the cell.
 */
export function placeHillTrees(hm: Heightmap, seed = 1, every = 3): TreeSpot[] {
  const { box, cell, nx, ny } = hm.g;
  const rng = mulberry32(0x5eed0000 ^ seed);
  const out: TreeSpot[] = [];
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const roll = rng();
      const x = box[0] + (i + range(rng, 0.15, 0.85)) * cell;
      const y = box[1] + (j + range(rng, 0.15, 0.85)) * cell;
      const r = range(rng, 2.2, 4.0);
      const dark = rng() < 0.5;
      if (roll > 1 / every) continue;
      const a = hm.above(x, y);
      if (a < 5 || a > 175) continue;
      // Skip steep faces: compare with the ground 10 m away.
      const s = Math.max(Math.abs(hm.above(x + 10, y) - a), Math.abs(hm.above(x, y + 10) - a)) / 10;
      if (s > 0.55) continue;
      out.push({ x, y, g: PLAIN_Y + a, r, dark });
    }
  }
  return out;
}

export function treeBatches(trees: TreeSpot[]): Batch[] {
  const light = new Batch('hills:tree', unitHemisphere, 'hillTree');
  const dark = new Batch('hills:treeDark', unitHemisphere, 'hillTreeDark');
  for (const t of trees) {
    const h = t.r * 1.5;
    // The hemisphere's base is 0.25 below its centre (per unit height): sit it on the ground.
    (t.dark ? dark : light).add(at(t.x, t.g - 0.4 + h * 0.25, -t.y, 2 * t.r, h, 2 * t.r));
  }
  return [light, dark];
}

/** Mirrored positions / colours for the lake reflection: nearby terrain and Jal Mahal. */
export function reflectionSoup(data: HillsData, hm: Heightmap): { pos: number[]; col: number[] } {
  const pos: number[] = [];
  const col: number[] = [];
  const ring = data.lake.rings[0];
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs) - REFLECT_REACH, Math.max(...xs) + REFLECT_REACH, Math.min(...ys) - REFLECT_REACH, Math.max(...ys) + REFLECT_REACH];
  const geo = terrainGeometry(hm, {
    skirt: false,
    cells: (i, j) => {
      const x = data.box[0] + (i + 0.5) * data.cell;
      const y = data.box[1] + (j + 0.5) * data.cell;
      return x >= x0 && x <= x1 && y >= y0 && y <= y1;
    },
  });
  mirrorGeometry(geo, data.lake.level, pos, col);
  geo.dispose();
  const jm = data.landmarks.find((l) => l.id === 'jalMahal');
  if (jm) mirrorBatches(jalMahalParts(), placementMatrix(jm), data.lake.level, pos, col);
  return { pos, col };
}

export function createHills(): System {
  let group: Group | null = null;
  let water: { color: Color } | null = null;
  let lastRot = -1;
  let lastMpp = -1;
  return {
    id: 'hills',

    init(ctx: WorldContext) {
      const data = hillsData;
      const hm = hillsHeightmap;
      if (!data || !hm || !ctx.cityPools) return;
      group = new Group();
      group.name = 'hills';
      group.add(buildTerrain(hm));
      const w = buildWater(data.lake);
      water = w.material as unknown as { color: Color };
      group.add(w);
      const soup = reflectionSoup(data, hm);
      group.add(buildReflection(data.lake, soup.pos, soup.col));
      ctx.scene.add(group);
      const trees = treeBatches(placeHillTrees(hm, ctx.seed));
      ctx.cityPools.add('hills:trees', trees);
    },

    update(_dt, now, ctx) {
      if (!group || !water) return;
      const w = presetWeights(effectiveAltitude(sunPosition(now.date)));
      water.color.setHex(blendHex(w, (p) => WATER[presetOf(p)]));
      waterUniforms.uTint.value.setHex(blendHex(w, (p) => REFLECT[presetOf(p)]));
      const v = ctx.screenView();
      if (v.rot !== lastRot || v.mpp !== lastMpp) {
        lastRot = v.rot;
        lastMpp = v.mpp;
        const { forward, up } = cameraBasis(v.rot);
        waterUniforms.uFwd.value.copy(forward);
        waterUniforms.uUp.value.set(up.x, up.y, up.z, v.mpp);
      }
    },

    animating: () => false,
  };
}

/** Which preset a Preset object is (blendHex hands us the preset, we need its key). */
const presetOf = (p: Preset): PresetKey => (Object.keys(PRESETS) as PresetKey[]).find((k) => PRESETS[k] === p)!;

