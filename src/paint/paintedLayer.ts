import {
  CanvasTexture,
  Color,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  Vector2,
  type Camera,
} from 'three';
import { palette } from '../render/palette';
import { pickLevel, visibleCells, type CellPlacement, type PaintManifest, type PaintView } from './paintMath';

/*
 * Painted city base layer (`?painted=1`, rot 0 only).
 *
 * The AI-painted pyramid (scripts/paint/pyramid.ts, git-ignored under data/paint/city/) is
 * composited on a 2D canvas exactly the size of the low-res render target, cell by cell, at the
 * texel-snapped view. That canvas is ONE texture:
 *   - an underlay quad draws it first in the low-res pass (1 draw call), so it pans and snaps
 *     exactly like the 3D;
 *   - the static city samples it at its own fragment (staticAsShadow.ts), so painted buildings
 *     still write depth (actors go behind them) and take live sun shadows.
 * Where the pyramid has no pixels the canvas stays transparent and the normal 3D shows.
 */

type Urls = Record<string, string>;

// Dev also picks up the controls pyramid (our own renders: an exact alignment check with
// ?paintsrc=controls); builds only ship the painting.
const manifests = (
  import.meta.env.DEV
    ? import.meta.glob('../../data/paint/city/*/pyramid/manifest.json', { import: 'default', eager: true })
    : import.meta.glob('../../data/paint/city/illustration/pyramid/manifest.json', { import: 'default', eager: true })
) as Record<string, PaintManifest>;
const cellUrls = (
  import.meta.env.DEV
    ? import.meta.glob('../../data/paint/city/*/pyramid/*/*.webp', { query: '?url&no-inline', import: 'default', eager: true })
    : import.meta.glob('../../data/paint/city/illustration/pyramid/*/*.webp', { query: '?url&no-inline', import: 'default', eager: true })
) as Urls;

/** Pyramid sources found at build time, best first. */
export function paintSources(): string[] {
  const found = Object.keys(manifests).map((p) => p.split('/').at(-3)!);
  return found.sort((a, b) => (a === 'illustration' ? -1 : b === 'illustration' ? 1 : a.localeCompare(b)));
}

/** True when a painted pyramid was bundled (the toggle and ?painted=1 need one). */
export const hasPainting = () => paintSources().length > 0;

/** Decoded cells kept around (512² RGBA = 1 MB each). */
const CACHE = 64;

interface Entry {
  img: HTMLImageElement | null;
  promise: Promise<void>;
  failed: boolean;
}

/** Shared uniforms: the static city (staticAsShadow.ts) samples the same canvas texture. */
export interface PaintUniforms {
  [name: string]: { value: unknown };
  tPjPaint: { value: CanvasTexture };
  uPjSize: { value: Vector2 };
  uPjTint: { value: Color };
  uPjShadow: { value: Color };
}

export class PaintedLayer {
  readonly source: string;
  readonly uniforms: PaintUniforms;
  /** Underlay for PixelPass: drawn first in the low-res pass. */
  readonly underlay: { scene: Scene; camera: Camera };

  private readonly manifest: PaintManifest;
  private readonly urls = new Map<string, string>();
  private readonly cache = new Map<string, Entry>();
  private readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private lastKey = '';
  private dirty = true;

  /** `onLoad` is called when a cell finishes loading (ask for a frame). */
  constructor(
    source: string,
    private readonly onLoad: () => void,
  ) {
    this.source = source;
    const prefix = `../../data/paint/city/${source}/pyramid/`;
    this.manifest = manifests[`${prefix}manifest.json`];
    for (const [path, url] of Object.entries(cellUrls)) {
      if (path.startsWith(prefix)) this.urls.set(path.slice(prefix.length, -5), url); // "z/cx_cy"
    }
    this.canvas.width = this.canvas.height = 1;
    this.g = this.canvas.getContext('2d')!;
    const tex = new CanvasTexture(this.canvas);
    tex.colorSpace = SRGBColorSpace;
    tex.minFilter = tex.magFilter = NearestFilter;
    tex.generateMipmaps = false;
    this.uniforms = {
      tPjPaint: { value: tex },
      uPjSize: { value: new Vector2(1, 1) },
      uPjTint: { value: new Color(1, 1, 1) },
      uPjShadow: { value: new Color(palette.paintShadow) },
    };
    const mat = new ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tPjPaint;
        uniform vec2 uPjSize;
        uniform vec3 uPjTint;
        void main() {
          vec4 p = texture2D(tPjPaint, gl_FragCoord.xy / uPjSize);
          if (p.a < 0.5) discard;
          gl_FragColor = vec4(p.rgb * uPjTint, 1.0); // alpha 1: PixelPass's backdrop test sees a pixel
        }
      `,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new Mesh(new PlaneGeometry(2, 2), mat);
    quad.frustumCulled = false;
    const scene = new Scene();
    scene.add(quad);
    this.underlay = { scene, camera: new OrthographicCamera(-1, 1, 1, -1, 0, 1) };
  }

  /** Day-cycle grade (palette hex, multiplied onto the painting; white = untouched). */
  setTint(hex: number): void {
    this.uniforms.uPjTint.value.setHex(hex); // sRGB hex -> linear, like every palette colour
  }

  private entry(key: string): Entry | null {
    const hit = this.cache.get(key);
    if (hit) {
      this.cache.delete(key); // LRU: move to the back
      this.cache.set(key, hit);
      return hit;
    }
    const url = this.urls.get(key);
    if (!url) return null;
    const img = new Image();
    const e: Entry = { img: null, failed: false, promise: Promise.resolve() };
    e.promise = new Promise<void>((ok) => {
      img.onload = () => {
        e.img = img;
        this.dirty = true;
        this.onLoad();
        ok();
      };
      img.onerror = () => {
        e.failed = true;
        ok();
      };
    });
    img.src = url;
    this.cache.set(key, e);
    while (this.cache.size > CACHE) this.cache.delete(this.cache.keys().next().value!);
    return e;
  }

  private cellsFor(v: PaintView): CellPlacement[] {
    const z = pickLevel(this.manifest.levels, v.mpp);
    return visibleCells(this.manifest, v, z).filter((c) => this.urls.has(`${c.z}/${c.cx}_${c.cy}`));
  }

  /** Resolves once every cell the view needs is decoded (screenshot mode waits on this). */
  async ready(v: PaintView): Promise<void> {
    await Promise.all(this.cellsFor(v).map((c) => this.entry(`${c.z}/${c.cx}_${c.cy}`)?.promise));
  }

  /** Recomposite the canvas for this view (no-op when nothing changed). Call before rendering. */
  update(v: PaintView): void {
    const key = `${v.cx},${v.cy},${v.mpp},${v.w},${v.h}`;
    if (key === this.lastKey && !this.dirty) return;
    this.lastKey = key;
    this.dirty = false;
    if (this.canvas.width !== v.w || this.canvas.height !== v.h) {
      this.canvas.width = v.w;
      this.canvas.height = v.h;
      this.uniforms.tPjPaint.value.dispose(); // a new size needs a new GL texture (re-created on use)
    }
    this.uniforms.uPjSize.value.set(v.w, v.h);
    const g = this.g;
    g.clearRect(0, 0, v.w, v.h);
    const levels = this.manifest.levels.length;
    for (const c of this.cellsFor(v)) {
      const e = this.entry(`${c.z}/${c.cx}_${c.cy}`);
      g.imageSmoothingEnabled = c.size < this.manifest.cell - 0.5; // smooth only when shrinking
      g.imageSmoothingQuality = 'high';
      if (e?.img) {
        g.drawImage(e.img, c.x, c.y, c.size, c.size);
        continue;
      }
      // Not loaded yet: draw the matching quarter of a loaded coarser cell meanwhile.
      for (let up = 1; c.z + up < levels; up++) {
        const k = 2 ** up;
        const parent = this.cache.get(`${c.z + up}/${Math.floor(c.cx / k)}_${Math.floor(c.cy / k)}`);
        if (!parent?.img) continue;
        const s = this.manifest.cell / k;
        g.imageSmoothingEnabled = false;
        g.drawImage(parent.img, (c.cx % k) * s, (c.cy % k) * s, s, s, c.x, c.y, c.size, c.size);
        break;
      }
    }
    this.uniforms.tPjPaint.value.needsUpdate = true;
  }
}

/** The painted layer for `?painted=1` (`?paintsrc=` picks a source), or null with a console note. */
export function createPaintedLayer(params: URLSearchParams, onLoad: () => void): PaintedLayer | null {
  const sources = paintSources();
  if (!sources.length) {
    console.info('[pixeljaipur] painted=1: no painted pyramid in data/paint/city/*/pyramid/, showing the 3D city');
    return null;
  }
  const want = params.get('paintsrc');
  return new PaintedLayer(want && sources.includes(want) ? want : sources[0], onLoad);
}
