/**
 * AI-paint spike, step 3: geometry fidelity. For every painted image, Sobel edges on luminance
 * (threshold chosen so the edge density matches the control's), then precision / recall / F1 against
 * the control's depth-jump edges (<patch>-edges.png) with a 2 px tolerance. Runs in a Playwright page
 * canvas (no image library in the project). Also scores the colour controls themselves as a baseline.
 * Output: data/paint/spike/fidelity.json. Usage: npx tsx scripts/paint/fidelity.ts
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { chromium, type Page } from '@playwright/test';
import { ALL_PATCHES, SIZE } from './patches';

const root = resolve('data/paint/spike');
const ctrl = (p: string, kind: string) => resolve(root, 'controls', `${p}-${kind}.png`);
const uri = (path: string) => `data:image/png;base64,${readFileSync(path).toString('base64')}`;

/** Every painted PNG: <style>/<model>/<patch>.png */
const painted: { style: string; model: string; patch: string; path: string }[] = [];
for (const style of existsSync(root) ? readdirSync(root) : []) {
  const sd = resolve(root, style);
  if (style === 'controls' || style === 'compare' || !statSync(sd).isDirectory()) continue;
  for (const model of readdirSync(sd)) {
    const md = resolve(sd, model);
    if (!statSync(md).isDirectory()) continue;
    for (const f of readdirSync(md)) if (f.endsWith('.png')) painted.push({ style, model, patch: f.slice(0, -4), path: resolve(md, f) });
  }
}
const baseline = ALL_PATCHES.filter((p) => existsSync(ctrl(p.id, 'colour-noshadow'))).map((p) => ({
  style: 'control',
  model: 'render',
  patch: p.id,
  path: ctrl(p.id, 'colour-noshadow'),
}));

/**
 * Edge P/R/F1 of one image against a control's depth-jump edges (both SIZE x SIZE PNGs). With a
 * coverage mask (white = scene, black = empty backdrop) only pixels inside the mask count. With
 * `rect` (px, y down) only pixels inside it count (one sprite cell of a sheet).
 */
export async function scoreEdges(page: Page, imgPath: string, edgesPath: string, maskPath?: string, rect?: { x: number; y: number; w: number; h: number }) {
  return page.evaluate(
    async ({ img, edges, mask, size, rect }) => {
      const load = (src: string) =>
        new Promise<HTMLImageElement>((ok, err) => {
          const i = new Image();
          i.onload = () => ok(i);
          i.onerror = err;
          i.src = src;
        });
      const pixels = async (src: string) => {
        const c = document.createElement('canvas');
        c.width = c.height = size;
        const g = c.getContext('2d')!;
        g.drawImage(await load(src), 0, 0, size, size);
        return g.getImageData(0, 0, size, size).data;
      };
      const n = size * size;
      // Control edges: dark pixels.
      const mk = mask ? await pixels(mask) : null;
      const inRect = (i: number) => {
        if (!rect) return true;
        const x = i % size, y = (i - x) / size;
        return x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h;
      };
      const inside = (i: number) => (!mk || mk[4 * i] >= 128) && inRect(i);
      const ce = await pixels(edges);
      const ctrlE = new Uint8Array(n);
      let ctrlCount = 0;
      for (let i = 0; i < n; i++) if (ce[4 * i] < 128 && inside(i)) (ctrlE[i] = 1), ctrlCount++;
      // Painted: Sobel magnitude on luminance.
      const pp = await pixels(img);
      const lum = new Float32Array(n);
      for (let i = 0; i < n; i++) lum[i] = 0.299 * pp[4 * i] + 0.587 * pp[4 * i + 1] + 0.114 * pp[4 * i + 2];
      const mag = new Float32Array(n);
      for (let y = 1; y < size - 1; y++)
        for (let x = 1; x < size - 1; x++) {
          const i = y * size + x;
          const gx = lum[i - size + 1] + 2 * lum[i + 1] + lum[i + size + 1] - lum[i - size - 1] - 2 * lum[i - 1] - lum[i + size - 1];
          const gy = lum[i + size - 1] + 2 * lum[i + size] + lum[i + size + 1] - lum[i - size - 1] - 2 * lum[i - size] - lum[i - size + 1];
          mag[i] = inside(i) ? Math.hypot(gx, gy) : 0;
        }
      // Threshold so painted edge density = control edge density.
      const sorted = Float32Array.from(mag).sort();
      const thr = sorted[Math.max(0, n - ctrlCount - 1)];
      const paintE = new Uint8Array(n);
      let paintCount = 0;
      for (let i = 0; i < n; i++) if (mag[i] > thr) (paintE[i] = 1), paintCount++;
      const dilate = (src: Uint8Array, r: number) => {
        const tmp = new Uint8Array(n), out = new Uint8Array(n);
        for (let y = 0; y < size; y++)
          for (let x = 0; x < size; x++)
            if (src[y * size + x]) for (let d = -r; d <= r; d++) { const xx = x + d; if (xx >= 0 && xx < size) tmp[y * size + xx] = 1; }
        for (let y = 0; y < size; y++)
          for (let x = 0; x < size; x++)
            if (tmp[y * size + x]) for (let d = -r; d <= r; d++) { const yy = y + d; if (yy >= 0 && yy < size) out[yy * size + x] = 1; }
        return out;
      };
      const ctrlD = dilate(ctrlE, 2), paintD = dilate(paintE, 2);
      let tpP = 0, tpR = 0;
      for (let i = 0; i < n; i++) {
        if (paintE[i] && ctrlD[i]) tpP++;
        if (ctrlE[i] && paintD[i]) tpR++;
      }
      const precision = paintCount ? tpP / paintCount : 0;
      const recall = ctrlCount ? tpR / ctrlCount : 0;
      const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
      return { precision, recall, f1 };
    },
    { img: uri(imgPath), edges: uri(edgesPath), mask: maskPath ? uri(maskPath) : null, size: SIZE, rect: rect ?? null },
  );
}

const isMain = !!process.argv[1] && resolve(process.argv[1]) === resolve('scripts/paint/fidelity.ts');
if (isMain) {
const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
const page = await browser.newPage();
await page.evaluate('window.__name = (f) => f'); // tsx keepNames helper used inside evaluate()
const results = [];
try {
  for (const r of [...baseline, ...painted]) {
    const edges = ctrl(r.patch, 'edges');
    if (!existsSync(edges)) continue;
    const s = await scoreEdges(page, r.path, edges);
    results.push({ style: r.style, model: r.model, patch: r.patch, file: relative(root, r.path).replace(/\\/g, '/'), ...s });
    console.log(`${r.style.padEnd(12)} ${r.model.padEnd(11)} ${r.patch.padEnd(7)} P ${s.precision.toFixed(2)}  R ${s.recall.toFixed(2)}  F1 ${s.f1.toFixed(2)}`);
  }
} finally {
  await browser.close();
}
writeFileSync(resolve(root, 'fidelity.json'), JSON.stringify(results, null, 2));
}
