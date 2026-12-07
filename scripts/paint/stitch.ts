/**
 * AI-paint spike round 2: stitch the 2x2 seam-test tiles (t00 t01 / t10 t11) into one mosaic with
 * linear feathering across the OVERLAP bands, and score how well neighbours agree there.
 * Seam score = mean absolute RGB difference (0..255) between the two paintings over every overlap
 * band (includes brush texture). Tone score = the same on 16 px block averages (colour and light
 * shifts only: what reads as a visible seam). Our own render scores 0 on both. Sources: controls (colour-noshadow) and every
 * <style>/<model>/ folder that has all four tiles.
 * Output: <dir>/mosaic.png per source, data/paint/spike/seams.json. Usage: npx tsx scripts/paint/stitch.ts
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { OVERLAP, SIZE, STEP, TILES } from './patches';

const root = resolve('data/paint/spike');
const uri = (p: string) => `data:image/png;base64,${readFileSync(p).toString('base64')}`;

interface Source {
  style: string;
  model: string;
  tiles: string[]; // t00 t01 t10 t11 order
  out: string;
}
const sources: Source[] = [];
const ctrlTiles = TILES.map((t) => resolve(root, 'controls', `${t.id}-colour-noshadow.png`));
if (ctrlTiles.every(existsSync)) sources.push({ style: 'control', model: 'render', tiles: ctrlTiles, out: resolve(root, 'controls', 'mosaic.png') });
for (const style of readdirSync(root)) {
  const sd = resolve(root, style);
  if (['controls', 'compare'].includes(style) || !statSync(sd).isDirectory()) continue;
  for (const model of readdirSync(sd)) {
    const md = resolve(sd, model);
    if (!statSync(md).isDirectory()) continue;
    const tiles = TILES.map((t) => resolve(md, `${t.id}.png`));
    if (tiles.every(existsSync)) sources.push({ style, model, tiles, out: resolve(md, 'mosaic.png') });
  }
}

const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
const page = await browser.newPage();
await page.evaluate('window.__name = (f) => f'); // tsx keepNames helper used inside evaluate()

const results: { style: string; model: string; seam: number; pairs: number[]; tone: number; tonePairs: number[] }[] = [];
try {
  for (const s of sources) {
    const r = await page.evaluate(
      async ({ srcs, size, step, overlap }) => {
        const load = (src: string) =>
          new Promise<HTMLImageElement>((ok, err) => {
            const i = new Image();
            i.onload = () => ok(i);
            i.onerror = err;
            i.src = src;
          });
        const px = await Promise.all(
          srcs.map(async (src) => {
            const c = document.createElement('canvas');
            c.width = c.height = size;
            const g = c.getContext('2d')!;
            g.drawImage(await load(src), 0, 0, size, size);
            return g.getImageData(0, 0, size, size).data;
          }),
        );
        const at = (t: number, x: number, y: number, ch: number) => px[t][4 * (y * size + x) + ch];
        // Seam score per neighbour pair: [a, b, horizontal?]
        const pairs: [number, number, boolean][] = [[0, 1, true], [2, 3, true], [0, 2, false], [1, 3, false]];
        const scores = pairs.map(([a, b, h]) => {
          let sum = 0, n = 0;
          for (let y = 0; y < (h ? size : overlap); y++)
            for (let x = 0; x < (h ? overlap : size); x++) {
              const ax = h ? x + step : x, ay = h ? y : y + step;
              for (let ch = 0; ch < 3; ch++) sum += Math.abs(at(a, ax, ay, ch) - at(b, x, y, ch));
              n += 3;
            }
          return sum / n;
        });
        // Tone score: the same, but on 16 px block averages (ignores brush texture, keeps colour/light shifts).
        const B = 16;
        const tones = pairs.map(([a, b, h]) => {
          let sum = 0, n = 0;
          const w = h ? overlap : size, hh = h ? size : overlap;
          for (let by = 0; by < hh; by += B)
            for (let bx = 0; bx < w; bx += B) {
              for (let ch = 0; ch < 3; ch++) {
                let sa = 0, sb = 0;
                for (let y = by; y < by + B; y++)
                  for (let x = bx; x < bx + B; x++) {
                    sa += at(a, h ? x + step : x, h ? y : y + step, ch);
                    sb += at(b, x, y, ch);
                  }
                sum += Math.abs(sa - sb) / (B * B);
                n++;
              }
            }
          return sum / n;
        });
        // Feathered mosaic.
        const W = size + step;
        const acc = new Float32Array(W * W * 3), wsum = new Float32Array(W * W);
        const ramp = (v: number, first: boolean) => (first ? (v < step ? 1 : 1 - (v - step) / overlap) : v < overlap ? v / overlap : 1);
        for (let t = 0; t < 4; t++) {
          const row = t >> 1, col = t & 1;
          for (let y = 0; y < size; y++) {
            const wy = ramp(y, row === 0);
            for (let x = 0; x < size; x++) {
              const w = wy * ramp(x, col === 0) + 1e-6;
              const X = x + col * step, Y = y + row * step, i = Y * W + X;
              for (let ch = 0; ch < 3; ch++) acc[3 * i + ch] += w * at(t, x, y, ch);
              wsum[i] += w;
            }
          }
        }
        const c = document.createElement('canvas');
        c.width = c.height = W;
        const g = c.getContext('2d')!;
        const img = g.createImageData(W, W);
        for (let i = 0; i < W * W; i++) {
          for (let ch = 0; ch < 3; ch++) img.data[4 * i + ch] = acc[3 * i + ch] / wsum[i];
          img.data[4 * i + 3] = 255;
        }
        g.putImageData(img, 0, 0);
        return { scores, tones, png: c.toDataURL('image/png') };
      },
      { srcs: s.tiles.map(uri), size: SIZE, step: STEP, overlap: OVERLAP },
    );
    writeFileSync(s.out, Buffer.from(r.png.split(',')[1], 'base64'));
    const avg = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    const seam = avg(r.scores), tone = avg(r.tones);
    results.push({ style: s.style, model: s.model, seam, pairs: r.scores, tone, tonePairs: r.tones });
    console.log(`${s.style.padEnd(12)} ${s.model.padEnd(13)} seam ${seam.toFixed(1)}  tone ${tone.toFixed(1)}  (tone per overlap ${r.tones.map((v) => v.toFixed(1)).join(' ')})`);
  }
} finally {
  await browser.close();
}
writeFileSync(resolve(root, 'seams.json'), JSON.stringify(results, null, 2));
