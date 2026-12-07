/**
 * AI-paint spike round 2: pixel-art post-pass. Takes FLUX.2 paintings (hdpixel and illustration)
 * and makes them real pixel art: box-downsample by `f`, quantise to the scene palette
 * (src/render/palette.ts) with a light 4x4 Bayer dither, nearest-neighbour upscale back.
 *   f = 1 -> <style>/flux2-px/   (one painted px = one texel: the app's own pixel size at level 3)
 *   f = 2 -> <style>/flux2-px2/  (chunkier, 2 texels per pixel)
 * Free and local (Playwright canvas). Usage: npx tsx scripts/paint/pixelate.ts
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { SIZE } from './patches';

const root = resolve('data/paint/spike');
const STYLES = ['hdpixel', 'illustration'];
const FACTORS: [number, string][] = [[1, 'flux2-px'], [2, 'flux2-px2']];

// Scene palette: every 0xRRGGBB in palette.ts (deduplicated).
const palette = [...new Set([...readFileSync(resolve('src/render/palette.ts'), 'utf8').matchAll(/0x([0-9a-fA-F]{6})\b/g)].map((m) => m[1].toLowerCase()))].map((h) => [
  parseInt(h.slice(0, 2), 16),
  parseInt(h.slice(2, 4), 16),
  parseInt(h.slice(4, 6), 16),
]);
console.log(`palette: ${palette.length} colours`);

const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
const page = await browser.newPage();
await page.evaluate('window.__name = (f) => f'); // tsx keepNames helper used inside evaluate()

try {
  for (const style of STYLES) {
    const src = resolve(root, style, 'flux2');
    if (!existsSync(src)) continue;
    for (const f of readdirSync(src).filter((n) => /^[\w-]+\.png$/.test(n) && n !== 'mosaic.png')) {
      for (const [factor, slug] of FACTORS) {
        const out = await page.evaluate(
          async ({ data, size, factor, pal }) => {
            const img = new Image();
            await new Promise((ok, err) => ((img.onload = ok), (img.onerror = err), (img.src = data)));
            const n = size / factor;
            const small = document.createElement('canvas');
            small.width = small.height = n;
            const g = small.getContext('2d')!;
            g.imageSmoothingQuality = 'high';
            g.drawImage(img, 0, 0, n, n); // box-ish downsample
            const id = g.getImageData(0, 0, n, n);
            const d = id.data;
            const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
            const STRENGTH = 14; // dither amplitude in RGB units
            for (let y = 0; y < n; y++)
              for (let x = 0; x < n; x++) {
                const i = 4 * (y * n + x);
                const o = (bayer[(y & 3) * 4 + (x & 3)] / 15 - 0.5) * STRENGTH;
                const r = d[i] + o, gg = d[i + 1] + o, b = d[i + 2] + o;
                let best = 0, bd = Infinity;
                for (let k = 0; k < pal.length; k++) {
                  const p = pal[k];
                  // weighted RGB distance (eye is most sensitive to green)
                  const dist = 2 * (r - p[0]) ** 2 + 4 * (gg - p[1]) ** 2 + 3 * (b - p[2]) ** 2;
                  if (dist < bd) (bd = dist), (best = k);
                }
                d[i] = pal[best][0];
                d[i + 1] = pal[best][1];
                d[i + 2] = pal[best][2];
              }
            g.putImageData(id, 0, 0);
            const big = document.createElement('canvas');
            big.width = big.height = size;
            const G = big.getContext('2d')!;
            G.imageSmoothingEnabled = false;
            G.drawImage(small, 0, 0, size, size);
            return big.toDataURL('image/png');
          },
          { data: `data:image/png;base64,${readFileSync(resolve(src, f)).toString('base64')}`, size: SIZE, factor, pal: palette },
        );
        const dir = resolve(root, style, slug);
        mkdirSync(dir, { recursive: true });
        writeFileSync(resolve(dir, f), Buffer.from(out.split(',')[1], 'base64'));
      }
      console.log('pixelated', style, f);
    }
  }
} finally {
  await browser.close();
}
