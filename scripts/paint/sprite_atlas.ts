/**
 * Painted actors, step 3: cut the sprite cells out of the (painted) sheets and pack them into one
 * atlas for the runtime (src/paint/paintedActors.ts).
 *
 * Per sheet (src/paint/spriteSheets.ts): alpha = the render's mask (export_sprites.ts) dilated by
 * 1 px, so the painting is cut to the 3D silhouette and the ground around it goes. Per cell the
 * alpha's bounding box (+2 px) is cropped, scaled by --scale (default 0.5: 0.048 m/px for small
 * kinds, 0.09 for the bus and camel cart, still finer than the finest zoom level's 0.11 m texel)
 * and shelf-packed with transparent gutters (mipmaps stay clean).
 *
 * Sources:
 *   --source illustration (default)  data/paint/sprites/illustration/<sheet>.png  -> data/paint-sprites/ (committed, bundled)
 *   --source controls                 data/paint/sprites/controls/<sheet>-colour.png -> data/paint/sprites/placeholder/
 *                                     (git-ignored; dev only via ?painted=1&spritesrc=placeholder)
 * Sheets without a source image are left out; the runtime keeps those vehicles 3D.
 * Output: atlas.webp + atlas.json, and fidelity.json (edge F1 per cell against the sheet's own
 * depth edges, inside the mask; F1 < 0.5 flagged) next to the source paintings.
 *
 * Usage: npx tsx scripts/paint/sprite_atlas.ts [--source illustration|controls] [--sheets a,b] [--scale 0.5] [--no-fidelity]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { GRID_DEG, SHEET_PX, SHEETS, type SheetDef } from '../../src/paint/spriteSheets';
import { scoreEdges } from './fidelity';

const argv = process.argv.slice(2);
const opt = (n: string) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const source = opt('source') ?? 'illustration';
if (source !== 'illustration' && source !== 'controls') throw new Error(`--source illustration|controls, not ${source}`);
const SCALE = Number(opt('scale') ?? 0.5);
const STEP = Math.round(1 / SCALE); // crop origins on multiples of this keep anchors on whole atlas px
if (Math.abs(STEP * SCALE - 1) > 1e-9) throw new Error('--scale must be 1/n');
const PAD = 2; // sheet px around the alpha box
const GUTTER = 8; // atlas px between cells (mip levels up to 3 never mix neighbours)
const ATLAS_W = 1024;
const FLAG_F1 = 0.5;

const ctrlDir = resolve('data/paint/sprites/controls');
/** Alpha source: the keyed mask of a cell-by-cell painting (sprite_cells.ts join) when it exists, else the render mask. */
const maskPath = (id: string) => {
  const keyed = resolve('data/paint/sprites/illustration', `${id}-mask.png`);
  return source === 'illustration' && existsSync(keyed) ? keyed : resolve(ctrlDir, `${id}-mask.png`);
};
const srcPath = (id: string) => (source === 'controls' ? resolve(ctrlDir, `${id}-colour.png`) : resolve('data/paint/sprites/illustration', `${id}.png`));
const outDir = source === 'controls' ? resolve('data/paint/sprites/placeholder') : resolve('data/paint-sprites');
const reportDir = source === 'controls' ? outDir : resolve('data/paint/sprites/illustration');
const ids = opt('sheets')?.split(',');
const sheets = SHEETS.filter((s) => (!ids || ids.includes(s.id)) && existsSync(srcPath(s.id)));
const noMask = sheets.filter((s) => !existsSync(resolve(ctrlDir, `${s.id}-mask.png`)));
if (noMask.length) throw new Error(`no mask for ${noMask.map((s) => s.id).join(' ')}: run export_sprites.ts first`);
if (!sheets.length) {
  console.error(`no ${source} sheets found (${srcPath('<sheet>')})`);
  process.exit(1);
}
const skipped = SHEETS.filter((s) => (!ids || ids.includes(s.id)) && !sheets.includes(s)).map((s) => s.id);
console.log(`${source}: ${sheets.length} sheets${skipped.length ? `, ${skipped.length} without a source (${skipped.join(' ')})` : ''}`);
mkdirSync(outDir, { recursive: true });
mkdirSync(reportDir, { recursive: true });

const uri = (p: string) => `data:image/png;base64,${readFileSync(p).toString('base64')}`;
const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
const page = await browser.newPage();
await page.evaluate('window.__name = (f) => f'); // tsx keepNames helper used inside evaluate()
await page.evaluate(() => {
  const w = window as any;
  w.pjLoad = (src: string) =>
    new Promise<HTMLImageElement>((ok, err) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = err;
      i.src = src;
    });
  /** RGBA pixels of an image drawn at size x size. */
  w.pjPixels = async (src: string, size: number) => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d')!;
    g.drawImage(await w.pjLoad(src), 0, 0, size, size);
    return g.getImageData(0, 0, size, size).data;
  };
  /** Mask (white = model) dilated by 1 px (3x3) -> 0/255 per px. */
  w.pjAlpha = async (src: string, size: number) => {
    const m: Uint8ClampedArray = await w.pjPixels(src, size);
    const a = new Uint8Array(size * size);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        if (m[4 * (y * size + x)] < 128) continue;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx, yy = y + dy;
            if (xx >= 0 && yy >= 0 && xx < size && yy < size) a[yy * size + xx] = 255;
          }
      }
    return a;
  };
});

interface Placed {
  sheet: SheetDef;
  cell: SheetDef['cells'][number];
  /** crop in sheet px */
  cx: number;
  cy: number;
  cw: number;
  ch: number;
  /** atlas rect */
  x: number;
  y: number;
  w: number;
  h: number;
}

try {
  // --- 1. Alpha boxes per cell -------------------------------------------------------------------
  const placed: Placed[] = [];
  for (const s of sheets) {
    const boxes = await page.evaluate(
      async ({ mask, size, cells }) => {
        const a: Uint8Array = await (window as any).pjAlpha(mask, size);
        return cells.map((c) => {
          let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
          for (let y = c.y; y < c.y + c.h; y++)
            for (let x = c.x; x < c.x + c.w; x++)
              if (a[y * size + x]) {
                if (x < x0) x0 = x;
                if (x > x1) x1 = x;
                if (y < y0) y0 = y;
                if (y > y1) y1 = y;
              }
          return x1 < 0 ? null : { x0, y0, x1, y1 };
        });
      },
      { mask: uri(maskPath(s.id)), size: SHEET_PX, cells: s.cells },
    );
    s.cells.forEach((c, i) => {
      const b = boxes[i];
      if (!b) return console.warn(`  ${s.id} cell k=${c.k}: empty mask, skipped`);
      if (b.x0 === c.x || b.y0 === c.y || b.x1 === c.x + c.w - 1 || b.y1 === c.y + c.h - 1) console.warn(`  ${s.id} cell k=${c.k}: model touches the cell edge`);
      const cx = Math.max(c.x, Math.floor((b.x0 - PAD - c.x) / STEP) * STEP + c.x);
      const cy = Math.max(c.y, Math.floor((b.y0 - PAD - c.y) / STEP) * STEP + c.y);
      const cx1 = Math.min(c.x + c.w, Math.ceil((b.x1 + 1 + PAD - c.x) / STEP) * STEP + c.x);
      const cy1 = Math.min(c.y + c.h, Math.ceil((b.y1 + 1 + PAD - c.y) / STEP) * STEP + c.y);
      placed.push({ sheet: s, cell: c, cx, cy, cw: cx1 - cx, ch: cy1 - cy, x: 0, y: 0, w: (cx1 - cx) * SCALE, h: (cy1 - cy) * SCALE });
    });
  }

  // --- 2. Shelf packing (tallest first) ----------------------------------------------------------
  const order = [...placed].sort((a, b) => b.h - a.h || b.w - a.w);
  let x = GUTTER, y = GUTTER, shelf = 0;
  for (const p of order) {
    if (x + p.w + GUTTER > ATLAS_W) {
      x = GUTTER;
      y += shelf + GUTTER;
      shelf = 0;
    }
    p.x = x;
    p.y = y;
    x += p.w + GUTTER;
    shelf = Math.max(shelf, p.h);
  }
  const H = Math.ceil((y + shelf + GUTTER) / 8) * 8;

  // --- 3. Draw: each sheet with its alpha, cells scaled into the atlas ----------------------------
  await page.evaluate(({ w, h }) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    (window as any).pjAtlas = c;
  }, { w: ATLAS_W, h: H });
  for (const s of sheets) {
    const mine = placed.filter((p) => p.sheet === s).map(({ cx, cy, cw, ch, x, y, w, h }) => ({ cx, cy, cw, ch, x, y, w, h }));
    await page.evaluate(
      async ({ src, mask, size, parts }) => {
        const win = window as any;
        const px: Uint8ClampedArray<ArrayBuffer> = await win.pjPixels(src, size);
        const a: Uint8Array = await win.pjAlpha(mask, size);
        for (let i = 0; i < size * size; i++) px[4 * i + 3] = a[i];
        const sheet = document.createElement('canvas');
        sheet.width = sheet.height = size;
        sheet.getContext('2d')!.putImageData(new ImageData(px, size, size), 0, 0);
        const g = (win.pjAtlas as HTMLCanvasElement).getContext('2d')!;
        g.imageSmoothingEnabled = true;
        g.imageSmoothingQuality = 'high';
        for (const p of parts) g.drawImage(sheet, p.cx, p.cy, p.cw, p.ch, p.x, p.y, p.w, p.h);
      },
      { src: uri(srcPath(s.id)), mask: uri(maskPath(s.id)), size: SHEET_PX, parts: mine },
    );
  }
  const webp = await page.evaluate(() => (window as any).pjAtlas.toDataURL('image/webp', 0.92) as string);
  writeFileSync(resolve(outDir, 'atlas.webp'), Buffer.from(webp.split(',')[1], 'base64'));
  const cells = placed.map((p) => ({
    sheet: p.sheet.id,
    variant: p.sheet.variant,
    kind: p.sheet.kind,
    n: p.sheet.n,
    k: p.cell.k,
    deg: +p.cell.deg.toFixed(3),
    x: p.x,
    y: p.y,
    w: p.w,
    h: p.h,
    /** ground point inside the rect, atlas px (y down) */
    ax: (p.cell.ax - p.cx) * SCALE,
    ay: (p.cell.ay - p.cy) * SCALE,
    mpp: +(p.sheet.mpp / SCALE).toFixed(6),
  }));
  writeFileSync(
    resolve(outDir, 'atlas.json'),
    JSON.stringify({ source, rot: 0, gridDeg: GRID_DEG, scale: SCALE, size: { w: ATLAS_W, h: H }, sheets: sheets.map((s) => s.id), cells }),
  );
  console.log(`atlas ${ATLAS_W} x ${H} px, ${cells.length} cells, ${(Buffer.byteLength(webp) * 0.75 / 1024).toFixed(0)} KB -> ${outDir}`);

  // --- 4. Fidelity per cell -------------------------------------------------------------------------
  if (!argv.includes('--no-fidelity')) {
    const fid = [];
    for (const p of placed) {
      const edges = resolve(ctrlDir, `${p.sheet.id}-edges.png`);
      if (!existsSync(edges)) continue;
      const c = p.cell;
      const r = await scoreEdges(page, srcPath(p.sheet.id), edges, resolve(ctrlDir, `${p.sheet.id}-mask.png`), { x: c.x, y: c.y, w: c.w, h: c.h });
      fid.push({ sheet: p.sheet.id, k: c.k, f1: +r.f1.toFixed(3), precision: +r.precision.toFixed(3), recall: +r.recall.toFixed(3), flagged: r.f1 < FLAG_F1 });
    }
    fid.sort((a, b) => a.f1 - b.f1);
    const flagged = fid.filter((f) => f.flagged);
    const mean = fid.reduce((a, f) => a + f.f1, 0) / (fid.length || 1);
    writeFileSync(resolve(reportDir, 'fidelity.json'), JSON.stringify({ source, mean: +mean.toFixed(3), flagged: flagged.length, flagF1: FLAG_F1, cells: fid }, null, 1));
    console.log(`fidelity: mean F1 ${mean.toFixed(2)}, min ${fid[0]?.f1}, ${flagged.length} cells flagged (F1 < ${FLAG_F1})${flagged.length ? `: ${flagged.slice(0, 12).map((f) => `${f.sheet}/k${f.k}`).join(' ')}` : ''}`);
  }
} finally {
  await browser.close();
}
