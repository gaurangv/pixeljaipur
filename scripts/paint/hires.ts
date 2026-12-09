/**
 * Painted city: a 2x sharper pyramid level (z = -1, 0.0825 m/px) so zoom levels 4-6 aren't a
 * magnified 0.165 m painting. Each stitched level-0 cell (pyramid.ts output, seams already blended)
 * is upscaled 2x by ESRGAN on fal (pure super-resolution: no prompt, nothing invented), its alpha is
 * taken from the original cell, and the 1024 px result is split into four 512 px z = -1 cells.
 * Upscales are cached by the level-0 cell's content hash (data/paint/city/hires/), so rerunning
 * after a pyramid rebuild only pays for changed cells. Run AFTER pyramid.ts (it rebuilds the folder).
 *
 * Usage: npx tsx scripts/paint/hires.ts [--only cx_cy,..] [--limit N] [--yes]   (dry run without --yes)
 *        npx tsx scripts/paint/hires.ts --split   (free: rebuild the z = -1 cells from the cache only)
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { download, FalError, run, upload } from './fal';

const MODEL = 'fal-ai/esrgan';
/** Billed at $0.00111 per compute second; ~2 s per 512 px cell, so a cautious estimate. */
const EST = 0.003;
const argv = process.argv.slice(2);
const go = argv.includes('--yes');
const li = argv.indexOf('--limit');
const limit = li >= 0 ? Number(argv[li + 1]) : 0;

const pyr = resolve('data/paint-pyramid/illustration');
const cacheDir = resolve('data/paint/city/hires');
mkdirSync(cacheDir, { recursive: true });
const manifestPath = resolve(pyr, 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const z0 = readdirSync(resolve(pyr, '0')).filter((f) => f.endsWith('.webp'));
const hash = (f: string) => createHash('md5').update(readFileSync(resolve(pyr, '0', f))).digest('hex').slice(0, 12);
const cached = (f: string) => resolve(cacheDir, `${f.slice(0, -5)}-${hash(f)}.png`);
const oi = argv.indexOf('--only');
const only = oi >= 0 ? argv[oi + 1].split(',').map((c) => `${c}.webp`) : undefined;
const missing = z0.filter((f) => !existsSync(cached(f)));
let todo = missing.filter((f) => !only || only.includes(f));
if (limit > 0) todo = todo.slice(0, limit);
console.log(`${z0.length} level-0 cells, ${z0.length - missing.length} upscaled already, ${todo.length} to run, est. $${(todo.length * EST).toFixed(2)}`);

if (go && todo.length) {
  let spent = 0, failed = 0;
  const queue = [...todo];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let f = queue.shift(); f; f = queue.shift()) {
        try {
          const uri = `data:image/webp;base64,${readFileSync(resolve(pyr, '0', f)).toString('base64')}`;
          let res;
          try {
            res = await run(MODEL, { image_url: uri, scale: 2, model: 'RealESRGAN_x2plus', output_format: 'png' });
          } catch (e) {
            if (!(e instanceof FalError) || e.status === 401 || e.status === 403) throw e;
            // data URI refused: send a fal storage URL instead (via a temporary png copy)
            const tmp = resolve(cacheDir, `_upload-${f}.webp`);
            writeFileSync(tmp, readFileSync(resolve(pyr, '0', f)));
            res = await run(MODEL, { image_url: await upload(tmp), scale: 2, model: 'RealESRGAN_x2plus', output_format: 'png' });
          }
          const url = res?.image?.url;
          if (!url) throw new Error(`no image: ${JSON.stringify(res).slice(0, 200)}`);
          writeFileSync(cached(f), await download(url));
          spent += EST;
        } catch (e) {
          failed++;
          console.error(`  FAILED ${f}: ${(e as Error).message.slice(0, 200)}`);
          if (e instanceof FalError && (e.status === 401 || e.status === 403)) queue.length = 0;
        }
      }
    }),
  );
  const sp = resolve('data/paint/city/spend.json');
  const tot = existsSync(sp) ? JSON.parse(readFileSync(sp, 'utf8')) : { usd: 0, images: 0 };
  writeFileSync(sp, JSON.stringify({ usd: +(tot.usd + spent).toFixed(3), images: tot.images + todo.length - failed, updated: new Date().toISOString() }, null, 2));
  console.log(`upscaled ${todo.length - failed}, ~$${spent.toFixed(2)} (estimate), ${failed} failed`);
}

// Split every cached upscale into z = -1 cells (free; also after a pyramid rebuild).
// Cells without an AI upscale (e.g. a failed call) get a plain 2x enlargement, so z = -1 has no holes.
// A dry run (no --yes) only reports; --split re-splits the cache without spending anything.
const ready = z0;
if (!ready.length || (!go && !argv.includes('--split'))) process.exit(0);
const outDir = resolve(pyr, '-1');
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
// A fresh page every PAGE_CELLS cells: hundreds of 1024 px canvases and data URLs in one page
// exhaust the renderer ("Target crashed").
const PAGE_CELLS = 50;
let page = await browser.newPage();
await page.evaluate('window.__name = (f) => f');
let cells = 0;
let done = 0;
try {
  for (const f of ready) {
    if (done > 0 && done % PAGE_CELLS === 0) {
      await page.close();
      page = await browser.newPage();
      await page.evaluate('window.__name = (f) => f');
    }
    done++;
    const [cx, cy] = f.slice(0, -5).split('_').map(Number);
    const parts: string[] = await page.evaluate(
      async ({ big, orig }) => {
        const load = async (src: string) => {
          const im = new Image();
          im.src = src;
          await im.decode();
          return im;
        };
        const [b, o] = await Promise.all([load(big), load(orig)]);
        const S = 1024, H = 512;
        const cv = document.createElement('canvas');
        cv.width = cv.height = S;
        const g = cv.getContext('2d')!;
        g.imageSmoothingQuality = 'high';
        g.drawImage(o, 0, 0, S, S); // alpha from the original cell, scaled 2x
        const alpha = g.getImageData(0, 0, S, S).data;
        g.clearRect(0, 0, S, S);
        g.drawImage(b, 0, 0, S, S);
        const img = g.getImageData(0, 0, S, S);
        for (let i = 3; i < img.data.length; i += 4) img.data[i] = alpha[i];
        g.putImageData(img, 0, 0);
        const out: string[] = [];
        for (const [qx, qy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const q = document.createElement('canvas');
          q.width = q.height = H;
          const qg = q.getContext('2d')!;
          qg.drawImage(cv, qx * H, qy * H, H, H, 0, 0, H, H);
          const a = qg.getImageData(0, 0, H, H).data;
          let any = false;
          for (let i = 3; i < a.length; i += 4) if (a[i]) { any = true; break; }
          out.push(any ? q.toDataURL('image/webp', 0.9) : '');
        }
        return out;
      },
      { big: existsSync(cached(f)) ? `data:image/png;base64,${readFileSync(cached(f)).toString('base64')}` : `data:image/webp;base64,${readFileSync(resolve(pyr, '0', f)).toString('base64')}`, orig: `data:image/webp;base64,${readFileSync(resolve(pyr, '0', f)).toString('base64')}` },
    );
    parts.forEach((url, q) => {
      if (!url) return;
      writeFileSync(resolve(outDir, `${2 * cx + (q & 1)}_${2 * cy + (q >> 1)}.webp`), Buffer.from(url.split(',')[1], 'base64'));
      cells++;
    });
  }
} finally {
  await browser.close();
}
manifest.levels = manifest.levels.filter((l: { z: number }) => l.z !== -1);
manifest.levels.push({ z: -1, mpp: manifest.levels[0].mpp / 2, cells });
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log(`z = -1: ${cells} cells at ${(manifest.levels[0].mpp / 2).toFixed(4)} m/px`);
