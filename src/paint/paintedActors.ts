import {
  InstancedBufferAttribute,
  InstancedMesh,
  LinearFilter,
  LinearMipmapNearestFilter,
  NoColorSpace,
  PlaneGeometry,
  ShaderMaterial,
  TextureLoader,
  Vector2,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { PIGEON_MODELS, kiteModel, spriteModel, type SpriteSink } from '../actors/render';
import { headingIndex, nearestAvailable, type SpriteKind } from './spriteSheets';
import { REVERSED_CELLS } from './spriteFixes';
import type { PaintUniforms } from './paintedLayer';

/*
 * Painted actors (?painted=1): moving vehicles, cows, people and the Hawa Mahal pigeons drawn as
 * AI-painted sprites from one atlas (scripts/paint/sprite_atlas.ts) instead of box models. The night
 * lamps stay 3D. Pigeons put their ground point at their height (perch or flight).
 *
 * One InstancedMesh of a shared unit quad (1 draw call). Per instance: the ground point, the atlas
 * rect of the cell for the vehicle's variant and nearest painted heading, its size in metres and
 * the anchor (ground point) inside the rect. The vertex shader works in view space: the quad faces
 * the (orthographic) camera, its anchor on the ground point, snapped to a whole texel corner like
 * the painting, 1 atlas texel = the cell's metres per px.
 *
 * Depth: the whole sprite sits on one camera-facing plane, pulled from the ground point towards
 * the camera to the nearest point of the vehicle's footprint (its box at the current heading). Through the ground point itself, the
 * road in front of the vehicle (lower on screen) would hide its front half; pulled, the sprite is
 * still behind anything that stands in front of the whole vehicle (painted buildings write depth).
 *
 * Colour: the atlas is premultiplied on upload so mipmaps don't fringe; the shader un-premultiplies,
 * decodes sRGB and multiplies the painted layer's day-cycle grade (uPjTint), like the painted city.
 */

export interface AtlasCell {
  sheet: string;
  variant: string;
  kind: SpriteKind;
  /** headings of the kind and this cell's heading index */
  n: number;
  k: number;
  deg: number;
  /** rect in atlas px (y down) */
  x: number;
  y: number;
  w: number;
  h: number;
  /** ground point in the rect, atlas px (y down) */
  ax: number;
  ay: number;
  /** metres per atlas px */
  mpp: number;
}

export interface AtlasJson {
  source: string;
  size: { w: number; h: number };
  cells: AtlasCell[];
}

/** Floats per atlas cell in PaintedActors.cellData. */
const CELL_F = 10;

/** Shared unit quad (x, y in -0.5..0.5). */
const quad = new PlaneGeometry(1, 1);

/** Half length / half width of a kind's model footprint around its ground point (metres). */
export function footprintHalf(kind: SpriteKind): [number, number] {
  let a = 0;
  let b = 0;
  const parts = kind === 'pigeon' ? [...PIGEON_MODELS.s, ...PIGEON_MODELS.f] : kind === 'kite' ? [...kiteModel(0, 'flat'), ...kiteModel(0, 'bank')] : spriteModel({ kind });
  for (const [along, lat, , len, , w] of parts) {
    a = Math.max(a, Math.abs(along) + len / 2);
    b = Math.max(b, Math.abs(lat) + w / 2);
  }
  return [a, b];
}
const COS_EL = Math.cos(Math.PI / 6);
/** Ground direction towards the rot-0 camera, data frame (south-east). */
const TO_CAM = [Math.SQRT1_2, -Math.SQRT1_2];

/**
 * Depth pull (metres along the view) from the ground point to the nearest point of a footprint
 * box of half size (a, b) heading (hx, hy): its extent towards the camera, foreshortened.
 */
export function depthPull(a: number, b: number, hx: number, hy: number): number {
  const c = hx * TO_CAM[0] + hy * TO_CAM[1];
  const s = hx * TO_CAM[1] - hy * TO_CAM[0];
  return (a * Math.abs(c) + b * Math.abs(s)) * COS_EL;
}

/**
 * Per variant: cell index for every heading index (nearest painted heading). Cells listed in `skip`
 * (painted facing the wrong way, `REVERSED_CELLS`) count as missing unless the variant has nothing else.
 */
export function headingTable(
  cells: Pick<AtlasCell, 'variant' | 'n' | 'k'>[],
  skip: Readonly<Record<string, readonly number[]>> = {},
): Map<string, { n: number; cell: Int32Array }> {
  const out = new Map<string, { n: number; cell: Int32Array }>();
  const byVariant = new Map<string, number[]>();
  cells.forEach((c, i) => byVariant.set(c.variant, [...(byVariant.get(c.variant) ?? []), i]));
  for (const [variant, idx] of byVariant) {
    const n = cells[idx[0]].n;
    const at = new Int32Array(n).fill(-1);
    for (const i of idx) at[cells[i].k] = i;
    const bad = new Set(skip[variant] ?? []);
    let avail = Array.from(at, (v, k) => v >= 0 && !bad.has(k));
    if (!avail.some(Boolean)) avail = Array.from(at, (v) => v >= 0);
    const cell = new Int32Array(n);
    for (let k = 0; k < n; k++) cell[k] = at[nearestAvailable(n, k, avail)];
    out.set(variant, { n, cell });
  }
  return out;
}

/**
 * Instance slots after traffic's own, for other systems that draw painted sprites in the same
 * mesh (rooftop kite flyers and their kites, src/actors/kites.ts), via sharedSprites().
 */
export const SHARED_SPRITE_SLOTS = 600;
/** Slots after the shared ones for the rooftop pigeon roosts (src/actors/roosts.ts), via birdSprites(). */
export const BIRD_SPRITE_SLOTS = 300;

/** A range of instance slots with its own begin / put / end (traffic's, or the shared one). */
class SpriteRange implements SpriteSink {
  count = 0;
  /** slots used at the last end(): the ones beyond the new count are blanked */
  private used = 0;
  constructor(private readonly owner: PaintedActors, readonly offset: number, readonly capacity: number) {}
  has(variant: string): boolean {
    return this.owner.has(variant);
  }
  begin(): void {
    this.count = 0;
  }
  put(variant: string, x: number, y: number, hx: number, hy: number, z = 0): void {
    if (this.count < this.capacity && this.owner.write(this.offset + this.count, variant, x, y, hx, hy, z)) this.count++;
  }
  end(): void {
    for (let i = this.count; i < this.used; i++) this.owner.blank(this.offset + i);
    this.used = this.count;
    this.owner.flush();
  }
}

export class PaintedActors implements SpriteSink {
  readonly mesh: InstancedMesh;
  private readonly table: Map<string, { n: number; cell: Int32Array }>;
  private readonly pos: Float32Array;
  private readonly uv: Float32Array;
  private readonly size: Float32Array;
  private readonly attrs: InstancedBufferAttribute[];
  /** per cell: uv rect (0..1, y down), size m, anchor fraction, footprint half length / width */
  private readonly cellData: Float32Array;
  /** traffic's slots (the SpriteSink methods of this class) and the shared ones after them */
  private readonly main: SpriteRange;
  readonly shared: SpriteRange | null;
  readonly birds: SpriteRange | null;

  constructor(atlas: AtlasJson, texture: Texture, u: PaintUniforms, readonly capacity: number, sharedSlots = 0, birdSlots = 0) {
    this.table = headingTable(atlas.cells, REVERSED_CELLS);
    this.cellData = new Float32Array(atlas.cells.length * CELL_F);
    atlas.cells.forEach((c, i) => {
      const [a, b] = footprintHalf(c.kind);
      this.cellData.set([c.x / atlas.size.w, c.y / atlas.size.h, c.w / atlas.size.w, c.h / atlas.size.h, c.w * c.mpp, c.h * c.mpp, c.ax / c.w, c.ay / c.h, a, b], i * CELL_F);
    });
    this.main = new SpriteRange(this, 0, capacity);
    this.shared = sharedSlots > 0 ? new SpriteRange(this, capacity, sharedSlots) : null;
    this.birds = birdSlots > 0 ? new SpriteRange(this, capacity + sharedSlots, birdSlots) : null;
    const n = Math.max(1, capacity + sharedSlots + birdSlots);
    this.pos = new Float32Array(n * 4);
    this.uv = new Float32Array(n * 4);
    this.size = new Float32Array(n * 4);
    this.attrs = [new InstancedBufferAttribute(this.pos, 4), new InstancedBufferAttribute(this.uv, 4), new InstancedBufferAttribute(this.size, 4)];
    // The module quad carries the instance attributes (one PaintedActors per page: traffic's).
    const geo = quad;
    geo.setAttribute('aPos', this.attrs[0]);
    geo.setAttribute('aUv', this.attrs[1]);
    geo.setAttribute('aSize', this.attrs[2]);
    const uRt = new Vector2(1, 1);
    const mat = new ShaderMaterial({
      uniforms: { tAtlas: { value: texture }, uRt: { value: uRt }, uPjTint: u.uPjTint },
      vertexShader: /* glsl */ `
        attribute vec4 aPos;  // ground point (three.js world), depth pull (m)
        attribute vec4 aUv;   // atlas rect: u0, v0 (top), du, dv (0..1, y down)
        attribute vec4 aSize; // size (m), anchor fraction in the rect (x right, y down)
        uniform vec2 uRt;
        varying vec2 vUv;
        void main() {
          vec2 c = position.xy + 0.5; // 0..1, y up
          vec4 anchor = viewMatrix * vec4(aPos.xyz, 1.0);
          anchor.z += aPos.w; // towards the camera: the nearest point of the footprint
          vec4 clip = projectionMatrix * anchor;
          // Snap the ground point to a texel corner of the low-res target (like the painting).
          vec2 px = (clip.xy * 0.5 + 0.5) * uRt;
          clip.xy += (floor(px + 0.5) - px) * 2.0 / uRt;
          vec2 off = vec2(c.x - aSize.z, c.y - (1.0 - aSize.w)) * aSize.xy;
          gl_Position = clip + projectionMatrix * vec4(off, 0.0, 0.0);
          vUv = vec2(aUv.x + c.x * aUv.z, aUv.y + (1.0 - c.y) * aUv.w);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tAtlas;
        uniform vec3 uPjTint;
        varying vec2 vUv;
        vec3 pjSrgbToLinear(vec3 c) {
          return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
        }
        void main() {
          vec4 t = texture2D(tAtlas, vUv, -0.5); // the mip just finer than the view texel, bilinear: sharp like the painting
          if (t.a < 0.5) discard;
          gl_FragColor = vec4(pjSrgbToLinear(t.rgb / t.a) * uPjTint, 1.0);
        }
      `,
    });
    this.mesh = new InstancedMesh(geo, mat, n);
    this.mesh.name = 'actors:sprites';
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.onBeforeRender = (r: WebGLRenderer) => {
      const t = r.getRenderTarget();
      if (t) uRt.set(t.width, t.height);
    };
  }

  has(variant: string): boolean {
    return this.table.has(variant);
  }

  begin(): void {
    this.main.begin();
  }

  put(variant: string, x: number, y: number, hx: number, hy: number, z = 0): void {
    this.main.put(variant, x, y, hx, hy, z);
  }

  end(): void {
    this.main.end();
  }

  /** Instance `slot` = the variant's cell at the nearest heading; false if the atlas lacks the variant. */
  write(slot: number, variant: string, x: number, y: number, hx: number, hy: number, z: number): boolean {
    const t = this.table.get(variant);
    if (!t) return false;
    const ci = t.cell[headingIndex(t.n, hx, hy)];
    const d = this.cellData;
    const o = ci * CELL_F;
    const i = slot * 4;
    this.pos[i] = x;
    this.pos[i + 1] = z;
    this.pos[i + 2] = -y;
    this.pos[i + 3] = depthPull(d[o + 8], d[o + 9], hx, hy);
    this.uv[i] = d[o];
    this.uv[i + 1] = d[o + 1];
    this.uv[i + 2] = d[o + 2];
    this.uv[i + 3] = d[o + 3];
    this.size[i] = d[o + 4];
    this.size[i + 1] = d[o + 5];
    this.size[i + 2] = d[o + 6];
    this.size[i + 3] = d[o + 7];
    return true;
  }

  /** A zero-size quad (an unused slot below the drawn count). */
  blank(slot: number): void {
    this.size[slot * 4] = 0;
    this.size[slot * 4 + 1] = 0;
  }

  /** Draw traffic's slots, plus the shared and bird ranges when anything is in them (blanked gaps in between). */
  flush(): void {
    let count = this.main.count;
    for (const r of [this.shared, this.birds]) if (r && r.count > 0) count = r.offset + r.count;
    this.mesh.count = count;
    for (const a of this.attrs) a.needsUpdate = true;
  }
}

let sharedSink: SpriteSink | null = null;
let birdSink: SpriteSink | null = null;
/** Painted mode: the rooftop roosts' sprite slots, or null when sprites are off. */
export const birdSprites = (): SpriteSink | null => birdSink;
/**
 * Painted mode: the shared sprite slots of the page's PaintedActors (traffic loads it first), or
 * null when sprites are off. Other systems draw their painted sprites through it (0 draw calls).
 */
export const sharedSprites = (): SpriteSink | null => sharedSink;

// The painted atlas is bundled (committed under data/paint-sprites/); the placeholder isn't.
const bundledJson = Object.values(import.meta.glob('../../data/paint-sprites/atlas.json', { import: 'default', eager: true }))[0] as AtlasJson | undefined;
const bundledUrl = Object.values(import.meta.glob('../../data/paint-sprites/atlas.webp', { query: '?url&no-inline', import: 'default', eager: true }))[0] as
  | string
  | undefined;

/**
 * Sprites for painted mode, or null (everything stays 3D). Source: the committed painted atlas;
 * dev only, `?spritesrc=placeholder` loads the unpainted control atlas from data/paint/sprites/placeholder/
 * (sprite_atlas.ts --source controls); `?spritesrc=none` turns sprites off.
 */
export async function loadPaintedActors(params: URLSearchParams, u: PaintUniforms, capacity: number): Promise<PaintedActors | null> {
  const src = params.get('spritesrc');
  if (src === 'none') return null;
  let json: AtlasJson | null | undefined = bundledJson;
  let url = bundledUrl;
  if (import.meta.env.DEV && src === 'placeholder') {
    const dir = '/data/paint/sprites/placeholder';
    json = await fetch(`${dir}/atlas.json`)
      .then((r) => (r.ok ? (r.json() as Promise<AtlasJson>) : null))
      .catch(() => null);
    url = `${dir}/atlas.webp`;
  }
  if (!json || !url || !json.cells?.length) return null;
  const tex = await new TextureLoader().loadAsync(url).catch(() => null);
  if (!tex) {
    console.warn('[pixeljaipur] painted sprites: atlas failed to load, vehicles stay 3D');
    return null;
  }
  tex.colorSpace = NoColorSpace; // decoded in the shader, after un-premultiplying
  tex.premultiplyAlpha = true;
  tex.flipY = false;
  tex.generateMipmaps = true;
  tex.minFilter = LinearMipmapNearestFilter;
  tex.magFilter = LinearFilter;
  tex.needsUpdate = true;
  const pa = new PaintedActors(json, tex, u, capacity, SHARED_SPRITE_SLOTS, BIRD_SPRITE_SLOTS);
  sharedSink = pa.shared;
  birdSink = pa.birds;
  return pa;
}
