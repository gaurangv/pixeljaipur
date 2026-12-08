import { Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Vector3 } from 'three';
import { toonVertex } from '../render/materials';
import { palette, type PaletteKey } from '../render/palette';
import { buildPooled } from '../world/instancing';
import { mulberry32, range } from '../world/rng';
import { buildFort, FORT_BOX, star } from './fort';
import { Kit, unitBlob, unitBox, unitFinial } from './kit';
import { RidePath } from './ride';
import { buildStripGeometry, buildStripProps, JAL, STRIP, tree } from './strip';
import { buildTerrainGeometry, buildWaterGeometry, ISLAND, islandGrid, JAIGARH, KESAR, lakeD, onIsland, roadDistance, surfaceHeight, waterRects, WATER_Y } from './terrain';

/*
 * Assembles the Amber island scene (p4-amber): ground, Maota Lake, Kesar Kyari, the fort,
 * ramparts along the ridge, Jaigarh on the summit, scrub and trees, the hanging rock under the
 * island, and the Amer Road strip with its jeep. Draw calls: ground, strip, water, ripples,
 * glow, jeep, plus one pooled InstancedMesh per shared geometry (and shadow passes).
 */

export interface AmberIsland {
  group: Group;
  water: MeshBasicMaterial;
  ripples: MeshBasicMaterial;
  /** Fort windows lit at night (toggle `visible`). */
  glow: InstancedMesh;
  path: RidePath;
  /** Pan limits, data coords. */
  bounds: { x0: number; y0: number; x1: number; y1: number };
}

/** Ridge ramparts (data coords): along the ridge, and down both flanks to the lake and the fort. */
export const RAMPARTS: [number, number][][] = [
  [[-86, 93], [-66, 101], [-40, 98], [-10, 104], [22, 100], [52, 103], [82, 92], [106, 72], [118, 48]],
  [[106, 72], [116, 36], [112, 4], [104, -26], [96, -50]],
  [[-114, 71], [-120, 42], [-104, 22], [-86, 24], [-70, 22]],
];

const WALL_H = 6;

/** A rampart line: stepped wall pieces riding the ground, crenels both sides, round bastions at the corners. */
function rampart(k: Kit, pts: [number, number][], colour: PaletteKey = 'amberRampart') {
  for (let v = 0; v < pts.length - 1; v++) {
    const [ax, ay] = pts[v];
    const [bx, by] = pts[v + 1];
    const len = Math.hypot(bx - ax, by - ay);
    const n = Math.max(1, Math.ceil(len / 6));
    const nx = -(by - ay) / len;
    const ny = (bx - ax) / len;
    for (let i = 0; i < n; i++) {
      const x0 = ax + ((bx - ax) * i) / n;
      const y0 = ay + ((by - ay) * i) / n;
      const x1 = ax + ((bx - ax) * (i + 1)) / n;
      const y1 = ay + ((by - ay) * (i + 1)) / n;
      const g0 = surfaceHeight(x0, y0);
      const g1 = surfaceHeight(x1, y1);
      const top = (g0 + g1) / 2 + WALL_H;
      const ext = 0.3; // overlap neighbours so steps don't open gaps
      const ex = ((x1 - x0) / (len / n)) * ext;
      const ey = ((y1 - y0) / (len / n)) * ext;
      k.seg(colour, x0 - ex, y0 - ey, x1 + ex, y1 + ey, 3, Math.min(g0, g1) - 2, top);
      k.seg('amberRampartShade', x0 - ex, y0 - ey, x1 + ex, y1 + ey, 3.3, Math.min(g0, g1) - 2, Math.min(g0, g1) + 0.8, false);
      k.seg('amberRampartTop', x0 - ex, y0 - ey, x1 + ex, y1 + ey, 3.2, top, top + 0.25, false);
      for (const s of [1.4, -1.4]) k.crenels('amberRampartTop', x0 + nx * s, y0 + ny * s, x1 + nx * s, y1 + ny * s, top + 0.25, 1.5, 0.7, 0.9, 0.4);
    }
  }
  for (const [x, y] of pts) {
    const g = surfaceHeight(x, y);
    const top = g + WALL_H + 1.4;
    k.cyl(colour, x, y, 4, g - 2.5, top);
    k.cyl('amberRampartTop', x, y, 4.2, top, top + 0.3, false);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      k.put(unitBox, 'amberRampartTop', x + Math.cos(a) * 3.6, y + Math.sin(a) * 3.6, top + 0.75, 0.9, 0.5, 0.9, a + Math.PI / 2, false);
    }
  }
}

/** Jaigarh on the summit: a hint of its walls, bastions, a palace block and the Diya Burj tower. */
function jaigarh(k: Kit) {
  const { cx, cy } = JAIGARH;
  const w = 28;
  const d = 22;
  const corners: [number, number][] = [
    [cx - w / 2, cy - d / 2],
    [cx + w / 2, cy - d / 2],
    [cx + w / 2, cy + d / 2],
    [cx - w / 2, cy + d / 2],
  ];
  const ring = [...corners, corners[0]];
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[i + 1];
    const g = Math.min(surfaceHeight(ax, ay), surfaceHeight(bx, by));
    const top = Math.max(surfaceHeight(ax, ay), surfaceHeight(bx, by)) + 8;
    k.seg('amberJaigarh', ax, ay, bx, by, 3.2, g - 3, top);
    k.seg('amberRampartTop', ax, ay, bx, by, 3.4, top, top + 0.3, false);
    k.crenels('amberRampartTop', ax, ay, bx, by, top + 0.3, 1.6, 0.8, 1.0, 3.0);
  }
  for (const [x, y] of corners) {
    const g = surfaceHeight(x, y);
    k.cyl('amberJaigarh', x, y, 4.5, g - 3, g + 11);
    k.cyl('amberRampartTop', x, y, 4.7, g + 11, g + 11.4, false);
  }
  const g = surfaceHeight(cx, cy);
  k.boxC('amberJaigarh', cx - 3, cy + 2, 14, 10, g - 2, g + 13);
  k.boxC('amberRampartTop', cx - 3, cy + 2, 14.6, 10.6, g + 13, g + 13.4);
  for (let i = 0; i < 4; i++) k.arch('amberOpening', 'S', cy + 2 - 5, cx - 8 + i * 3.4, g + 8, 1.0, 1.8, 0.1);
  // Diya Burj: the tall watch tower with a lamp pavilion on top.
  k.boxC('amberJaigarh', cx + 7, cy + 4, 5, 5, g - 2, g + 20);
  k.chhatri(cx + 7, cy + 4, 4.4, g + 20, 'amberCream', 'amberRampartTop');
  k.chhatri(cx - 8, cy + 5, 3.2, g + 13.4, 'amberCream', 'amberRampartTop');
}

/** Kesar Kyari: a two-tier square garden in the lake with star beds, and a causeway to the shore. */
function kesarKyari(k: Kit) {
  const { cx, cy, size, top } = KESAR;
  const half = size / 2;
  k.boxC('amberStoneShade', cx, cy, size, size, -2.4, top);
  k.boxC('amberStoneLight', cx, cy, size + 0.4, size + 0.4, top - 0.3, top, false);
  k.boxC('amberGrass', cx, cy, size - 1.2, size - 1.2, top, top + 0.1, false);
  const z2 = top + 1.2;
  k.boxC('amberStoneShade', cx, cy, 14, 14, top, z2);
  k.boxC('amberStoneLight', cx, cy, 14.3, 14.3, z2 - 0.25, z2, false);
  k.boxC('amberGrass', cx, cy, 13, 13, z2, z2 + 0.08, false);
  // Lower tier: a ring of eight stars; upper tier: four and a centre one.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const r = half - 3.6;
    const x = cx + Math.cos(a) * r * (Math.abs(Math.cos(a)) > 0.5 ? 1 : 0.92);
    const y = cy + Math.sin(a) * r;
    star(k, x, y, 3.4, top + 0.1, 'amberHedge', 'amberSaffron');
  }
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) star(k, cx + sx * 3.4, cy + sy * 3.4, 3.2, z2 + 0.08, 'amberHedge', 'amberSaffron');
  star(k, cx, cy, 2.6, z2 + 0.08, 'amberHedge', 'clothRani');
  // Causeway north to the shore below the fort.
  k.box('amberStoneShade', cx - 1.6, cx + 1.6, cy + half, -28, -2, 1.0);
  k.box('amberStoneLight', cx - 1.7, cx + 1.7, cy + half, -28, 1.0, 1.15, false);
}

/** Inverted rock cones under the island: the floating base tapering to a point. */
function hangingRock(k: Kit) {
  const flip = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI);
  const rocks: [number, number, number, number, PaletteKey][] = [
    [0, 5, 85, 95, 'amberRockUnder'],
    [-75, 25, 55, 60, 'amberEarthDark'],
    [72, -25, 58, 66, 'amberEarthDark'],
    [30, 65, 50, 50, 'amberRockUnder'],
    [-45, -65, 48, 46, 'amberRockUnder'],
    [95, 55, 38, 38, 'amberRockUnder'],
  ];
  for (const [x, y, r, h, c] of rocks) {
    const m = new Matrix4().compose(new Vector3(x, -ISLAND.depth + 0.5 - h / 2, -y), flip, new Vector3(2 * r, h, 2 * r));
    k.batch(unitFinial, c, false).add(m);
  }
}

/** Scrub and trees over the slopes (never on the fort, lake, road or ramparts). */
function vegetation(k: Kit, seed: number) {
  const rng = mulberry32(seed * 31 + 5);
  const nearWall = (x: number, y: number) =>
    RAMPARTS.some((line) =>
      line.some((p, i) => {
        if (i === 0) return false;
        const [ax, ay] = line[i - 1];
        const [bx, by] = p;
        const dx = bx - ax;
        const dy = by - ay;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
        return Math.hypot(x - ax - dx * t, y - ay - dy * t) < 7;
      }),
    );
  for (let i = 0; i < 1500; i++) {
    const x = range(rng, -ISLAND.rx, ISLAND.rx);
    const y = range(rng, -ISLAND.ry, ISLAND.ry);
    const r = rng();
    if (!onIsland(x * 1.04, y * 1.04)) continue;
    if (x > FORT_BOX.x0 && x < FORT_BOX.x1 && y > FORT_BOX.y0 && y < FORT_BOX.y1) continue;
    if (Math.abs(x - JAIGARH.cx) < 20 && Math.abs(y - JAIGARH.cy) < 17) continue;
    if (lakeD(x, y) < 1.15 || roadDistance(x, y) < 7 || nearWall(x, y)) continue;
    if (Math.abs(x - KESAR.cx) < 3 && y > -50 && y < -26) continue;
    const g = surfaceHeight(x, y);
    if (g < WATER_Y + 0.4) continue;
    // Denser and bigger near the water; sparse dry scrub high up.
    const shore = lakeD(x, y) < 2.4;
    if (shore ? r < 0.5 : r < 0.12) tree(k, x, y, g, shore ? range(rng, 1.8, 3) : range(rng, 1.1, 1.8), rng);
    else if (r < 0.45) k.put(unitBlob, rng() < 0.5 ? 'treeDark' : 'amberHillScrub', x, y, g + 0.3, range(rng, 1.4, 2.6), range(rng, 1.4, 2.6), range(rng, 0.9, 1.4), rng() * 6);
  }
}

const waterMat = new MeshBasicMaterial({ color: palette.amberWaterNoon });
waterMat.name = 'amber:water';
const rippleMat = new MeshBasicMaterial({ color: palette.amberRippleNoon });
rippleMat.name = 'amber:ripples';
const glowMat = new MeshBasicMaterial({ color: palette.amberGlow });
glowMat.name = 'amber:glow';

export function buildIsland(seed = 1): AmberIsland {
  const group = new Group();
  group.name = 'amber';
  const grid = islandGrid();

  const ground = new Mesh(buildTerrainGeometry(grid), toonVertex());
  ground.name = 'amber:ground';
  ground.castShadow = true;
  ground.receiveShadow = true;
  group.add(ground);

  const path = new RidePath();
  const strip = new Mesh(buildStripGeometry(path), toonVertex());
  strip.name = 'amber:strip';
  strip.castShadow = true;
  strip.receiveShadow = true;
  group.add(strip);

  // Water: the island lake cells plus Man Sagar round Jal Mahal.
  const rects = waterRects(grid).map((r) => ({ r, y: WATER_Y }));
  rects.push({ r: [JAL.x0 + 2.6, JAL.y0 + 2.6, JAL.x1 - 2.6, JAL.y1 - 2.6], y: JAL.water });
  const water = new Mesh(buildWaterGeometry(rects), waterMat);
  water.name = 'amber:water';
  water.receiveShadow = false;
  group.add(water);

  // Ripples: short light strokes on the water.
  const rng = mulberry32(seed * 101 + 7);
  const ripple: Matrix4[] = [];
  for (let i = 0; i < 400 && ripple.length < 90; i++) {
    const x = range(rng, -52, 96);
    const y = range(rng, -97, -31);
    if (lakeD(x, y) > 0.8 || (Math.abs(x - KESAR.cx) < 15 && Math.abs(y - KESAR.cy) < 15)) continue;
    ripple.push(new Matrix4().compose(new Vector3(x, WATER_Y + 0.03, -y), new Quaternion(), new Vector3(range(rng, 1.5, 4), 0.04, 0.3)));
  }
  for (let i = 0; i < 12; i++) {
    const x = range(rng, JAL.x0 + 5, JAL.x1 - 5);
    const y = range(rng, JAL.y0 + 5, JAL.y1 - 5);
    if (Math.abs(x) < 10 && Math.abs(y + 585) < 10) continue;
    ripple.push(new Matrix4().compose(new Vector3(x, JAL.water + 0.03, -y), new Quaternion(), new Vector3(range(rng, 1.5, 3), 0.04, 0.3)));
  }
  const ripples = new InstancedMesh(unitBox, rippleMat, ripple.length);
  ripple.forEach((m, i) => ripples.setMatrixAt(i, m));
  ripples.computeBoundingSphere();
  ripples.name = 'amber:ripples';
  group.add(ripples);

  const k = new Kit();
  const glowBoxes = buildFort(k);
  kesarKyari(k);
  for (const line of RAMPARTS) rampart(k, line);
  jaigarh(k);
  hangingRock(k);
  vegetation(k, seed);
  buildStripProps(k, path, seed);
  // Parking pad where the jeeps stop below the ramp.
  const end = path.sample(1);
  k.boxC('amberVerge', end.x - 2, end.y + 2, 16, 12, 0.9, STRIP.top + 0.02, false);
  for (const m of buildPooled(k.batches, 'amber')) group.add(m);

  const glow = new InstancedMesh(unitBox, glowMat, glowBoxes.length / 6);
  for (let i = 0; i < glowBoxes.length / 6; i++) {
    const [x, y, z, w, d, h] = glowBoxes.slice(i * 6, i * 6 + 6);
    glow.setMatrixAt(i, new Matrix4().compose(new Vector3(x, z, -y), new Quaternion(), new Vector3(w, h, d)));
  }
  glow.computeBoundingSphere();
  glow.name = 'amber:glow';
  glow.visible = false;
  group.add(glow);

  return {
    group,
    water: waterMat,
    ripples: rippleMat,
    glow,
    path,
    bounds: { x0: -ISLAND.rx, x1: ISLAND.rx, y0: path.pts[0][1], y1: ISLAND.ry },
  };
}
