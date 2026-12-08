import { AdditiveBlending, Color, InstancedMesh, MeshBasicMaterial, type Material } from 'three';
import { toonInstanced } from '../render/materials';
import { palette, type PaletteKey } from '../render/palette';
import { unitBox } from '../world/instancing';
import type { Crowd } from './crowd';
import type { Flock } from './pigeons';
import type { TrafficSim, VehicleKind } from './sim';
import { KITE_COLOURS, personLookFor, personVariant, pigeonVariant, variantFor, type KitePose, type PigeonPose, type SpriteKind } from '../paint/spriteSheets';

/*
 * Rendering for the actors: three InstancedMeshes of unit boxes (vehicles + cows, people,
 * pigeons), per-instance palette colours set once, matrices written straight into the
 * instance buffer every frame (no allocation). 3 draw calls in all.
 */

/** One box of a model: along (forward +), lat (left +), bottom height, then size: length, height, width. */
export type Part = [along: number, lat: number, y0: number, len: number, h: number, w: number, colour: PaletteKey | 'paint' | 'cloth'];

/** Paint colours per kind (src/paint/spriteSheets.ts PAINT_COUNT mirrors the lengths). */
export const PAINT: Record<VehicleKind, PaletteKey[]> = {
  auto: ['autoGreen'],
  eRickshaw: ['eRickshawBlue', 'eRickshawTeal', 'autoGreen'],
  cycleRickshaw: ['rickshawMaroon'],
  scooter: ['awningRed', 'awningBlue', 'limeWhite', 'tankBlack', 'clothGrey'],
  bus: ['busOrange'],
  camelCart: ['cartWood'],
  cow: ['limeWhite', 'limeWhite', 'cowBrown'],
};

export const CLOTH: PaletteKey[] = [
  'clothSaffron', 'clothRani', 'clothIndigo', 'clothWhite', 'clothCream', 'clothMaroon',
  'clothGreen', 'clothTurquoise', 'clothMustard', 'clothRed', 'clothKhaki', 'clothGrey',
];

export const MODELS: Record<VehicleKind, Part[]> = {
  // the green-and-yellow Jaipur auto (same proportions as the parked ones in world/dressing.ts)
  auto: [
    [0, 0, 0.35, 2.6, 0.95, 1.3, 'paint'],
    [0, 0, 1.55, 2.3, 0.14, 1.4, 'autoYellow'],
    [-0.2, 0, 1.3, 1.6, 0.25, 1.35, 'autoYellow'],
    [0.9, 0, 0, 0.5, 0.45, 1.35, 'tyre'],
    [-0.9, 0, 0, 0.5, 0.45, 1.35, 'tyre'],
  ],
  eRickshaw: [
    [0, 0, 0.3, 2.8, 0.6, 1.2, 'paint'],
    [-0.3, 0, 0.9, 1.0, 0.55, 1.0, 'cloth'], // passengers
    [0.8, 0, 0.9, 0.35, 0.65, 0.45, 'cloth'], // driver
    [0, 0, 1.7, 2.7, 0.12, 1.3, 'eRickshawRoof'],
    [1.25, 0, 0.9, 0.12, 0.8, 1.1, 'tankBlack'], // windscreen frame
    [0.9, 0, 0, 0.5, 0.42, 1.25, 'tyre'],
    [-0.9, 0, 0, 0.5, 0.42, 1.25, 'tyre'],
  ],
  cycleRickshaw: [
    [0.85, 0, 0, 0.65, 0.6, 0.15, 'tyre'],
    [0.6, 0, 0.6, 0.35, 0.85, 0.4, 'cloth'], // the rickshaw-wallah
    [-0.4, 0, 0.45, 0.9, 0.5, 1.1, 'paint'],
    [-0.55, 0, 0.95, 0.75, 0.75, 1.1, 'rickshawHood'],
    [-0.4, 0, 0, 0.6, 0.55, 1.15, 'tyre'],
  ],
  scooter: [
    [0, 0, 0.22, 1.6, 0.5, 0.45, 'paint'],
    [-0.1, 0, 0.72, 0.45, 0.7, 0.42, 'cloth'], // rider
    [-0.1, 0, 1.42, 0.26, 0.26, 0.26, 'hair'],
    [0.75, 0, 0, 0.4, 0.35, 0.18, 'tyre'],
    [-0.65, 0, 0, 0.4, 0.35, 0.18, 'tyre'],
  ],
  bus: [
    [0, 0, 0.4, 10, 1.3, 2.5, 'paint'],
    [0, 0, 1.7, 9.7, 0.75, 2.52, 'busWindow'],
    [0, 0, 2.45, 10, 0.45, 2.5, 'busCream'],
    [3.3, 0, 0, 1.0, 0.6, 2.4, 'tyre'],
    [-3.3, 0, 0, 1.0, 0.6, 2.4, 'tyre'],
  ],
  camelCart: [
    [1.9, 0, 1.1, 1.7, 0.8, 0.65, 'camel'], // body
    [1.75, 0, 1.9, 0.6, 0.4, 0.5, 'camel'], // hump
    [2.85, 0, 1.6, 0.35, 1.0, 0.32, 'camel'], // neck
    [3.15, 0, 2.4, 0.65, 0.32, 0.32, 'camel'], // head
    [1.9, 0, 0, 1.3, 1.1, 0.5, 'camelShade'], // legs
    [-1.0, 0, 0.7, 3.2, 0.25, 1.6, 'paint'], // the flat cart
    [-1.1, 0, 0.95, 2.4, 0.6, 1.4, 'sacks'],
    [-0.9, 0, 0, 0.9, 0.9, 1.75, 'tyre'],
  ],
  cow: [
    [0, 0, 0.62, 1.7, 0.75, 0.6, 'paint'],
    [1.0, 0, 0.8, 0.5, 0.45, 0.4, 'paint'],
    [0.25, 0, 1.32, 0.5, 0.25, 0.5, 'limeWhiteShade'],
    [0.6, 0, 0, 0.15, 0.64, 0.5, 'limeWhiteShade'],
    [-0.6, 0, 0, 0.15, 0.64, 0.5, 'limeWhiteShade'],
  ],
};
const MAX_PARTS = Math.max(...Object.values(MODELS).map((m) => m.length));

/** Outfits: [legs, torso, head-top] — saris, kurta-pyjama, shirts and trousers, turbans. */
export const OUTFITS: [PaletteKey, PaletteKey, PaletteKey][] = (() => {
  const out: [PaletteKey, PaletteKey, PaletteKey][] = [];
  const bright: PaletteKey[] = ['clothSaffron', 'clothRani', 'clothTurquoise', 'clothMustard', 'clothRed', 'clothGreen', 'clothMaroon', 'clothIndigo'];
  for (const c of bright) out.push([c, c, c]); // sari / salwar with the odhni over the head: one colour head to toe
  for (const c of ['clothWhite', 'clothCream'] as PaletteKey[]) out.push([c, c, 'hair']); // kurta-pyjama
  for (const c of CLOTH) out.push(['clothIndigo', c, 'hair'], ['clothKhaki', c, 'hair'], ['clothGrey', c, 'hair']);
  for (const t of ['clothSaffron', 'clothRed', 'clothRani', 'clothMustard'] as PaletteKey[]) out.push(['clothWhite', 'clothWhite', t]); // safa turbans
  return out;
})();

/** A pedestrian: legs / lower garment, torso, head (hair or turban), in an outfit's colours. */
export function personModel(o: readonly [PaletteKey, PaletteKey, PaletteKey]): Part[] {
  return [
    [0, 0, 0, 0.28, 0.85, 0.4, o[0]],
    [0, 0, 0.85, 0.3, 0.6, 0.46, o[1]],
    [0, 0, 1.45, 0.26, 0.28, 0.26, o[2]],
  ];
}

/** Pigeon sprite models (painted mode): wings folded like a perched bird, or both raised mid-beat; a head in front. */
export const PIGEON_MODELS: Record<PigeonPose, Part[]> = {
  s: [
    [0, 0, 0, 0.5, 0.3, 0.3, 'pigeon'],
    [-0.06, 0, 0.18, 0.3, 0.07, 0.26, 'pigeonDark'],
    [0.27, 0, 0.24, 0.14, 0.14, 0.14, 'pigeon'], // head: gives the painter a front
  ],
  f: [
    [0, 0, 0, 0.5, 0.3, 0.3, 'pigeon'],
    [0.27, 0, 0.24, 0.14, 0.14, 0.14, 'pigeon'],
    [-0.02, 0.19, 0.2, 0.24, 0.22, 0.1, 'pigeonDark'],
    [-0.02, -0.19, 0.2, 0.24, 0.22, 0.1, 'pigeonDark'],
  ],
};

/**
 * Kite shape, screen metres in the kite's own plane (x right, y up from its centre). Exaggerated
 * like the vehicle lamps: a real patang is ~0.5 m across, which is under 2 texels at 0.33 m/px.
 * src/actors/kites.ts draws the same diamond as a camera-facing quad; the sprite model below
 * builds it from boxes for the painter.
 */
export const KITE = {
  /** half the diagonal (the diamond is a square on its corner) */
  half: 2.0,
  /** paper tail below the bottom corner */
  tail: 1.0,
  /** banking pose: roll, radians */
  bank: 0.4,
} as const;
const COS30 = Math.cos(Math.PI / 6);
/** Height of the kite's centre above its sprite ground point (model metres; the tail end is near 0). */
export const KITE_CENTRE_H = (KITE.half + KITE.tail) / COS30;
/** Tail colour: white paper tails, red on a white kite. */
export const kiteTail = (colour: number): PaletteKey => (KITE_COLOURS[colour] === 'kiteWhite' ? 'kiteRed' : 'kiteWhite');

const kiteCache = new Map<string, Part[]>();
/**
 * Kite sprite model (`?sprites=kite-*`): the diamond as rows of thin boxes facing the camera
 * (the sheet draws it at KITE_FACING_DEG, so `along` points at the camera and `lat` is screen
 * right), a bamboo spine, and a zig-zag paper tail. Heights are divided by cos 30° so the boxes
 * show the same screen size as the runtime quad. `bank` rolls the diamond (and spine) by KITE.bank.
 */
export function kiteModel(colour: number, pose: KitePose): Part[] {
  const key = `${colour}${pose}`;
  const hit = kiteCache.get(key);
  if (hit) return hit;
  const paper = KITE_COLOURS[colour % KITE_COLOURS.length];
  const th = pose === 'bank' ? KITE.bank : 0;
  const c = Math.cos(th), sn = Math.sin(th);
  const a = KITE.half;
  const out: Part[] = [];
  const ROWS = 22;
  const dy = (2 * a) / ROWS; // screen rows; the rolled diamond's height is shorter, rows outside it stay empty
  const yLo = -a;
  for (let r = 0; r < ROWS; r++) {
    const y = yLo + (r + 0.5) * dy;
    // x interval where the rolled diamond |u| + |v| <= a covers this row (u, v: the kite's own axes)
    let x0 = Infinity, x1 = -Infinity;
    for (let x = -a; x <= a + 1e-9; x += 0.01) {
      const u = x * c + y * sn, v = -x * sn + y * c;
      if (Math.abs(u) + Math.abs(v) <= a) (x0 = Math.min(x0, x)), (x1 = Math.max(x1, x));
    }
    if (x1 - x0 < 0.04) continue;
    const z = (KITE.tail + a + y - dy / 2) / COS30;
    out.push([0, (x0 + x1) / 2, z, 0.04, dy / COS30, x1 - x0, paper]);
    // spine along the kite's own vertical axis: x = -y tan(th)
    const sx = th ? (-y * sn) / c : 0;
    if (Math.abs(sx) <= x1 - 0.05 && sx >= x0 + 0.05 && Math.abs(y) < a * c - 0.05) out.push([0.03, sx, z, 0.03, dy / COS30, 0.07, 'kiteSpar']);
  }
  // tail: three paper bits zig-zagging down from the bottom corner (rolled), hanging straight down
  const bx = a * sn, by = -a * c; // bottom corner, screen
  const tail = kiteTail(colour);
  for (let i = 0; i < 3; i++) {
    const h = KITE.tail / 3;
    const y = by - (i + 1) * h;
    out.push([0.01, bx + (i % 2 ? 0.09 : -0.09), (KITE.tail + a + y) / COS30, 0.03, (h * 0.85) / COS30, 0.2 - i * 0.03, tail]);
  }
  kiteCache.set(key, out);
  return out;
}

/** The box model a sprite sheet draws (people in their outfit, pigeons in their pose, kites in colour and pose). */
export function spriteModel(s: { kind: SpriteKind; look?: number; pose?: PigeonPose; paint?: number; kitePose?: KitePose }): Part[] {
  if (s.kind === 'person') return personModel(OUTFITS[s.look ?? 0]);
  if (s.kind === 'pigeon') return PIGEON_MODELS[s.pose ?? 's'];
  if (s.kind === 'kite') return kiteModel(s.paint ?? 0, s.kitePose ?? 'flat');
  return MODELS[s.kind];
}

/** Writes yaw-rotated, scaled boxes straight into an InstancedMesh's matrix buffer. */
export class Boxes {
  readonly mesh: InstancedMesh;
  private readonly m: Float32Array;
  private readonly c = new Color();

  constructor(name: string, readonly capacity: number, material: Material = toonInstanced()) {
    this.mesh = new InstancedMesh(unitBox, material, capacity);
    this.mesh.name = name;
    this.mesh.castShadow = false; // the shadow map is static; moving things would smear it
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.m = this.mesh.instanceMatrix.array as Float32Array;
    for (let i = 0; i < capacity; i++) {
      this.hide(i);
      this.colour(i, 'tyre');
    }
  }

  colour(i: number, key: PaletteKey): void {
    this.mesh.setColorAt(i, this.c.setHex(palette[key]));
  }

  hide(i: number): void {
    this.m.fill(0, i * 16, i * 16 + 16);
  }

  /** Box centred at data (x, y), bottom at height y0, heading (hx, hy) unit, size len x h x w. */
  set(i: number, x: number, y: number, y0: number, hx: number, hy: number, len: number, h: number, w: number): void {
    const m = this.m;
    const o = i * 16;
    m[o] = hx * len;
    m[o + 1] = 0;
    m[o + 2] = -hy * len;
    m[o + 3] = 0;
    m[o + 4] = 0;
    m[o + 5] = h;
    m[o + 6] = 0;
    m[o + 7] = 0;
    m[o + 8] = hy * w;
    m[o + 9] = 0;
    m[o + 10] = hx * w;
    m[o + 11] = 0;
    m[o + 12] = x;
    m[o + 13] = y0 + h / 2;
    m[o + 14] = -y;
    m[o + 15] = 1;
  }

  commit(): void {
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  commitColours(): void {
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

const PERSON_PARTS = 3;

/** Lamps per vehicle: [along (forward = +1 front, -1 back), lat, height, colour]. Autos and scooters have one headlamp. */
const LAMPS: Partial<Record<VehicleKind, [number, number, number, PaletteKey][]>> = {
  auto: [[1, 0, 0.75, 'headlight'], [-1, 0.45, 0.6, 'tailLight'], [-1, -0.45, 0.6, 'tailLight']],
  eRickshaw: [[1, 0, 0.8, 'headlight'], [-1, 0, 0.6, 'tailLight']],
  scooter: [[1, 0, 0.8, 'headlight'], [-1, 0, 0.65, 'tailLight']],
  bus: [[1, 0.8, 0.7, 'headlight'], [1, -0.8, 0.7, 'headlight'], [-1, 0.9, 0.9, 'tailLight'], [-1, -0.9, 0.9, 'tailLight']],
  cycleRickshaw: [[1, 0, 0.7, 'headlight']],
};
const MAX_LAMPS = 4;
/** Vehicles whose headlamp throws a visible pool on the road. */
const BEAMS: Partial<Record<VehicleKind, number>> = { auto: 4.5, eRickshaw: 4, scooter: 4, bus: 7 };

function unlit(): MeshBasicMaterial {
  return new MeshBasicMaterial({ color: new Color(1, 1, 1) });
}

/** Light on the road: added to what's underneath, so it brightens the asphalt instead of covering it. */
function glow(): MeshBasicMaterial {
  return new MeshBasicMaterial({ color: new Color(1, 1, 1), blending: AdditiveBlending, transparent: true, depthWrite: false });
}

/**
 * Painted mode (src/paint/paintedActors.ts): vehicles, people and pigeons whose variant has a
 * painted sprite are drawn as sprites instead of boxes. `put` is called once per visible actor
 * between begin() and end(); z is the ground point's height (pigeons on ledges and in the air).
 */
export interface SpriteSink {
  has(variant: string): boolean;
  begin(): void;
  put(variant: string, x: number, y: number, hx: number, hy: number, z?: number): void;
  end(): void;
}

/** A model at fixed headings (data x, y, unit heading), for sprite sheets (`?sprites=`). */
export function modelBoxes(model: Part[], paint: PaletteKey, cloth: PaletteKey, at: { x: number; y: number; hx: number; hy: number }[], name = 'sprites'): InstancedMesh {
  const B = new Boxes(name, Math.max(1, at.length * model.length));
  at.forEach((a, i) =>
    model.forEach((p, k) => {
      B.colour(i * model.length + k, p[6] === 'paint' ? paint : p[6] === 'cloth' ? cloth : p[6]);
      B.set(i * model.length + k, a.x + a.hx * p[0] - a.hy * p[1], a.y + a.hy * p[0] + a.hx * p[1], p[2], a.hx, a.hy, p[3], p[4], p[5]);
    }),
  );
  B.commit();
  B.commitColours();
  return B.mesh;
}

export class ActorMeshes {
  readonly vehicles: Boxes;
  readonly people: Boxes;
  readonly birds: Boxes;
  /** Unlit headlamps / tail lights and translucent beams; shown only at night. */
  readonly lamps: Boxes;
  readonly beams: Boxes;
  private lightsOn = false;
  /** Sprite variant per vehicle (same draws as its 3D colours), and whether a sprite is shown for it. */
  private readonly variant: string[] = [];
  private spriteOn: boolean[] = [];
  private sprites: SpriteSink | null = null;
  /** People: sprite variant per walker (nearest of the 8 painted outfits) and whether it is shown. */
  private readonly personVar: string[] = [];
  private personOn: boolean[] = [];
  /** Pigeons: which poses have sprites (none: boxes). */
  private birdPose: Record<PigeonPose, boolean> = { s: false, f: false };

  constructor(readonly sim: TrafficSim, readonly crowd: Crowd, readonly flock: Flock | null) {
    this.lamps = new Boxes('actors:lamps', sim.vehicles.length * MAX_LAMPS, unlit());
    this.lamps.mesh.receiveShadow = false;
    this.beams = new Boxes('actors:beams', sim.vehicles.length, glow());
    this.beams.mesh.receiveShadow = false;
    this.beams.mesh.renderOrder = 1;
    for (const v of sim.vehicles) {
      (LAMPS[v.kind] ?? []).forEach((l, k) => this.lamps.colour(v.id * MAX_LAMPS + k, l[3]));
      this.beams.colour(v.id, 'headBeam');
    }
    this.lamps.commitColours();
    this.beams.commitColours();
    this.vehicles = new Boxes('actors:vehicles', sim.vehicles.length * MAX_PARTS);
    this.people = new Boxes('actors:people', crowd.walkers.length * PERSON_PARTS);
    this.birds = new Boxes('actors:pigeons', Math.max(1, (flock?.birds.length ?? 0) * 2));
    // Colours are fixed per slot: vehicles keep their kind and paint for life.
    const r = sim.rng;
    for (const v of sim.vehicles) {
      const pi = Math.floor(r() * PAINT[v.kind].length);
      const ci = Math.floor(r() * CLOTH.length);
      const paint = PAINT[v.kind][pi];
      const cloth = CLOTH[ci];
      this.variant[v.id] = variantFor(v.kind, pi, ci).id;
      MODELS[v.kind].forEach((p, k) => {
        const c = p[6] === 'paint' ? paint : p[6] === 'cloth' ? cloth : p[6];
        this.vehicles.colour(v.id * MAX_PARTS + k, c);
      });
    }
    for (const p of crowd.walkers) {
      const o = OUTFITS[p.look % OUTFITS.length];
      this.people.colour(p.id * PERSON_PARTS, o[0]);
      this.people.colour(p.id * PERSON_PARTS + 1, o[1]);
      this.people.colour(p.id * PERSON_PARTS + 2, o[2]);
      this.personVar[p.id] = personVariant(personLookFor(OUTFITS, p.look));
    }
    for (let i = 0; i < (flock?.birds.length ?? 0); i++) {
      this.birds.colour(2 * i, 'pigeon');
      this.birds.colour(2 * i + 1, 'pigeonDark');
    }
    this.vehicles.commitColours();
    this.people.commitColours();
    this.birds.commitColours();
  }

  get meshes(): InstancedMesh[] {
    return [this.vehicles.mesh, this.people.mesh, this.birds.mesh, this.lamps.mesh, this.beams.mesh];
  }

  /** Headlights on/off (night). Hidden meshes cost no draw calls. */
  setLights(on: boolean): void {
    this.lightsOn = on;
    this.lamps.mesh.visible = on;
    this.beams.mesh.visible = on;
  }

  /** Painted mode: draw vehicles whose variant the sink has as sprites (null: all boxes again). */
  setSprites(sink: SpriteSink | null): void {
    this.sprites = sink;
    this.spriteOn = this.sim.vehicles.map((v) => !!sink && sink.has(this.variant[v.id]));
    this.personOn = this.crowd.walkers.map((p) => !!sink && sink.has(this.personVar[p.id]));
    this.birdPose = { s: !!sink && sink.has(pigeonVariant('s')), f: !!sink && sink.has(pigeonVariant('f')) };
  }

  update(): void {
    const V = this.vehicles;
    const S = this.sprites;
    S?.begin();
    for (const v of this.sim.vehicles) {
      const base = v.id * MAX_PARTS;
      const model = MODELS[v.kind];
      const sprite = !!S && this.spriteOn[v.id];
      if (!v.active || sprite) {
        for (let k = 0; k < model.length; k++) V.hide(base + k);
        if (sprite && v.active) S!.put(this.variant[v.id], v.x, v.y, v.hx, v.hy);
        continue;
      }
      const { hx, hy } = v;
      for (let k = 0; k < model.length; k++) {
        const p = model[k];
        V.set(base + k, v.x + hx * p[0] - hy * p[1], v.y + hy * p[0] + hx * p[1], p[2], hx, hy, p[3], p[4], p[5]);
      }
    }
    V.commit();

    if (this.lightsOn) {
      const L = this.lamps;
      const Bm = this.beams;
      for (const v of this.sim.vehicles) {
        const lamps = LAMPS[v.kind] ?? [];
        const base = v.id * MAX_LAMPS;
        const half = v.spec.len / 2;
        for (let k = 0; k < MAX_LAMPS; k++) {
          if (!v.active || k >= lamps.length) {
            L.hide(base + k);
            continue;
          }
          const [dir, lat, y0] = lamps[k];
          const along = dir * (half + 0.04);
          // Exaggerated (pixel art): a 12 cm lamp would be under one texel at 0.33 m/px.
          L.set(base + k, v.x + v.hx * along - v.hy * lat, v.y + v.hy * along + v.hx * lat, y0, v.hx, v.hy, 0.35, 0.35, 0.5);
        }
        const reach = BEAMS[v.kind];
        if (!v.active || !reach) {
          Bm.hide(v.id);
          continue;
        }
        const c = half + reach / 2;
        Bm.set(v.id, v.x + v.hx * c, v.y + v.hy * c, 0.12, v.hx, v.hy, reach, 0.02, Math.max(1.4, v.spec.width * 1.5));
      }
      L.commit();
      Bm.commit();
    }

    const P = this.people;
    for (const p of this.crowd.walkers) {
      const b = p.id * PERSON_PARTS;
      const sprite = !!S && this.personOn[p.id];
      if (!p.active || sprite) {
        P.hide(b);
        P.hide(b + 1);
        P.hide(b + 2);
        if (sprite && p.active) S!.put(this.personVar[p.id], p.x, p.y, p.hx, p.hy);
        continue;
      }
      P.set(b, p.x, p.y, 0, p.hx, p.hy, 0.28, 0.85, 0.4); // legs / lower garment
      P.set(b + 1, p.x, p.y, 0.85, p.hx, p.hy, 0.3, 0.6, 0.46); // torso
      P.set(b + 2, p.x, p.y, 1.45, p.hx, p.hy, 0.26, 0.28, 0.26); // head (hair or turban)
    }
    P.commit();

    if (this.flock) {
      const B = this.birds;
      const sp = !!S && (this.birdPose.s || this.birdPose.f);
      this.flock.birds.forEach((b, i) => {
        const flying = b.mode === 1 && b.t >= 0;
        const up = flying && Math.sin(b.flap * 22) > 0;
        if (sp) {
          B.hide(2 * i);
          B.hide(2 * i + 1);
          const pose: PigeonPose = this.birdPose[up ? 'f' : 's'] ? (up ? 'f' : 's') : up ? 's' : 'f';
          S!.put(pigeonVariant(pose), b.x, b.y, b.hx, b.hy, b.z);
          return;
        }
        B.set(2 * i, b.x, b.y, b.z, b.hx, b.hy, 0.5, 0.3, 0.3);
        if (flying) {
          B.set(2 * i + 1, b.x, b.y, b.z + (up ? 0.2 : 0.05), b.hx, b.hy, 0.22, 0.06, up ? 0.5 : 0.85);
        } else {
          B.set(2 * i + 1, b.x - b.hx * 0.06, b.y - b.hy * 0.06, b.z + 0.18, b.hx, b.hy, 0.3, 0.07, 0.26); // folded wings
        }
      });
      B.commit();
    }
    S?.end();
  }
}
