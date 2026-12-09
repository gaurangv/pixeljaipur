/**
 * Painted actors: one sprite per paint call. Painting a whole sheet, FLUX.2 ignores each cell's
 * direction (box models have no visible front), so cells can be painted one at a time with the
 * direction spelled out in the prompt (paint.ts --grid sprites --single).
 *
 *   split: data/paint/sprites/controls/<sheet>-colour.png -> cells/controls/<sheet>-k<k>.png (512 px)
 *   join:  cells/illustration/<sheet>-k<k>.png -> illustration/<sheet>.png (the sheet sprite_atlas.ts
 *          cuts). A sheet is joined only when every cell is painted.
 *
 * Usage: npx tsx scripts/paint/sprite_cells.ts split|join [--sheets auto-0,..]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { CELL_PX, SHEET_PX, SHEETS } from '../../src/paint/spriteSheets';

export const CELL_IN = 512;
/** Colour distance (sum of |dRGB|) from the ground above which a painted px belongs to the sprite. Soft drop shadows fall below it. */
const KEY_THRESHOLD = 70; // px sent to the painter (the 256 px cell, scaled 2x)
const root = resolve('data/paint/sprites');
export const cellControl = (sheet: string, k: number) => resolve(root, 'cells/controls', `${sheet}-k${k}.png`);
export const cellPainted = (sheet: string, k: number) => resolve(root, 'cells/illustration', `${sheet}-k${k}.png`);

/** Where the object's front points on screen, in words, for a heading in degrees (data frame, CCW from east). */
export function facingWords(deg: number): string {
  const hx = Math.cos((deg * Math.PI) / 180), hy = Math.sin((deg * Math.PI) / 180);
  const sx = Math.SQRT1_2 * (hx + hy); // screen right
  const sy = 0.35355 * (hy - hx); // screen up
  const a = (Math.atan2(sy, sx) * 180) / Math.PI; // 0 = right, 90 = up
  const names = ['right', 'upper right', 'top', 'upper left', 'left', 'lower left', 'bottom', 'lower right'];
  return names[(Math.round(a / 45) + 8) % 8];
}

/**
 * Does a heading point away from the rot-0 camera (up the image)? Then the painter must show the
 * vehicle from behind; left to itself FLUX.2 paints the familiar front view (feedback 2026-12-08).
 */
export function facesAway(deg: number): boolean {
  const hx = Math.cos((deg * Math.PI) / 180), hy = Math.sin((deg * Math.PI) / 180);
  return hy - hx > 0.35; // screen-up component clearly positive
}

const isMain = !!process.argv[1] && resolve(process.argv[1]) === resolve('scripts/paint/sprite_cells.ts');
if (isMain) {
  const argv = process.argv.slice(2);
  const mode = argv[0];
  const i = argv.indexOf('--sheets');
  const ids = i >= 0 ? argv[i + 1].split(',') : undefined;
  const sheets = SHEETS.filter((s) => !ids || ids.includes(s.id));
  const uri = (p: string) => `data:image/png;base64,${readFileSync(p).toString('base64')}`;
  const save = (p: string, url: string) => {
    mkdirSync(resolve(p, '..'), { recursive: true });
    writeFileSync(p, Buffer.from(url.split(',')[1], 'base64'));
  };
  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  const page = await browser.newPage();
  await page.evaluate('window.__name = (f) => f');
  let n = 0;
  try {
    for (const s of sheets) {
      if (mode === 'split') {
        const src = resolve(root, 'controls', `${s.id}-colour.png`);
        if (!existsSync(src)) continue;
        for (const c of s.cells) {
          const url = await page.evaluate(
            async ({ src, c, out }) => {
              const im = new Image();
              im.src = src;
              await im.decode();
              const cv = document.createElement('canvas');
              cv.width = cv.height = out;
              const g = cv.getContext('2d')!;
              g.imageSmoothingEnabled = false;
              g.drawImage(im, c.x, c.y, c.w, c.h, 0, 0, out, out);
              return cv.toDataURL('image/png');
            },
            { src: uri(src), c, out: CELL_IN },
          );
          save(cellControl(s.id, c.k), url);
          n++;
        }
      } else if (mode === 'join') {
        if (!s.cells.every((c) => existsSync(cellPainted(s.id, c.k)))) continue;
        const parts = s.cells.map((c) => ({ x: c.x, y: c.y, src: uri(cellPainted(s.id, c.k)) }));
        const url = await page.evaluate(
          async ({ parts, sheet, cell }) => {
            const cv = document.createElement('canvas');
            cv.width = cv.height = sheet;
            const g = cv.getContext('2d')!;
            g.imageSmoothingQuality = 'high';
            for (const p of parts) {
              const im = new Image();
              im.src = p.src;
              await im.decode();
              g.drawImage(im, p.x, p.y, cell, cell);
            }
            return cv.toDataURL('image/png');
          },
          { parts, sheet: SHEET_PX, cell: CELL_PX },
        );
        save(resolve(root, 'illustration', `${s.id}.png`), url);
        // Keyed mask: the painted object vs its plain sand ground (per cell, ground = the median
        // border colour). The painted outline differs from our box silhouette, so the render mask
        // would clip it; sprite_atlas.ts prefers this mask when it exists.
        const mask = await page.evaluate(
          async ({ src, cells, size, thr }) => {
            const im = new Image();
            im.src = src;
            await im.decode();
            const cv = document.createElement('canvas');
            cv.width = cv.height = size;
            const g = cv.getContext('2d')!;
            g.drawImage(im, 0, 0);
            const img = g.getImageData(0, 0, size, size);
            const d = img.data;
            const out = new Uint8ClampedArray(d.length);
            for (const c of cells) {
              const border: number[][] = [];
              for (let t = 0; t < c.w; t++)
                for (const [x, y] of [[c.x + t, c.y + 1], [c.x + t, c.y + c.h - 2], [c.x + 1, c.y + t], [c.x + c.w - 2, c.y + t]]) {
                  const i = 4 * (y * size + x);
                  border.push([d[i], d[i + 1], d[i + 2]]);
                }
              const med = [0, 1, 2].map((ch) => border.map((b) => b[ch]).sort((p, q) => p - q)[border.length >> 1]);
              const mSum = med[0] + med[1] + med[2];
              // Ground-like: close to the ground colour, or the ground's hue at another brightness
              // (the soft drop shadow the painter adds).
              const groundLike = (i: number) => {
                const r = d[i], gg = d[i + 1], b = d[i + 2], sum = r + gg + b || 1;
                if (Math.abs(r - med[0]) + Math.abs(gg - med[1]) + Math.abs(b - med[2]) <= thr) return true;
                const chroma = Math.abs(r / sum - med[0] / mSum) + Math.abs(gg / sum - med[1] / mSum) + Math.abs(b / sum - med[2] / mSum);
                const lum = sum / mSum;
                return chroma < 0.035 && lum > 0.5 && lum < 1.15;
              };
              // Ground = ground-like px connected to the cell border (flood fill); everything else,
              // including ground-coloured spots inside the object (roof highlights), is sprite.
              const W = c.w, H = c.h, bg = new Uint8Array(W * H), stack: number[] = [];
              const push = (x: number, y: number) => {
                const k = y * W + x;
                if (bg[k]) return;
                if (!groundLike(4 * ((c.y + y) * size + c.x + x))) return;
                bg[k] = 1;
                stack.push(k);
              };
              for (let t = 0; t < W; t++) push(t, 0), push(t, H - 1);
              for (let t = 0; t < H; t++) push(0, t), push(W - 1, t);
              while (stack.length) {
                const k = stack.pop()!, x = k % W, y = (k - x) / W;
                if (x > 0) push(x - 1, y);
                if (x < W - 1) push(x + 1, y);
                if (y > 0) push(x, y - 1);
                if (y < H - 1) push(x, y + 1);
              }
              for (let y = 0; y < H; y++)
                for (let x = 0; x < W; x++) {
                  const i = 4 * ((c.y + y) * size + c.x + x);
                  out[i] = out[i + 1] = out[i + 2] = bg[y * W + x] ? 0 : 255;
                  out[i + 3] = 255;
                }
            }
            img.data.set(out);
            g.putImageData(img, 0, 0);
            return cv.toDataURL('image/png');
          },
          { src: url, cells: s.cells, size: SHEET_PX, thr: KEY_THRESHOLD },
        );
        save(resolve(root, 'illustration', `${s.id}-mask.png`), mask);
        n++;
      } else throw new Error('mode must be split or join');
    }
  } finally {
    await browser.close();
  }
  console.log(`${mode}: ${n} ${mode === 'split' ? 'cells' : 'sheets'} written`);
}
