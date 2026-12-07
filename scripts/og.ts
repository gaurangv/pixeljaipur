/**
 * Open Graph / Twitter card image: 1200x630 screenshot of Hawa Mahal at morning golden hour,
 * with the title printed on it, written to public/og.png.
 *   npm run og                         -> public/og.png
 *   npm run og -- --q "x=30&y=140"     -> extra query (view tweaks)
 * Uses a Vite dev server and headless Chrome with SwiftShader (like scripts/shots.ts), shot mode
 * (deterministic). If ffmpeg is on PATH, the PNG is re-encoded with an exact palette when that
 * is smaller (pixel art has few colours, so this is lossless or near it); otherwise it stays as is.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, type Browser } from '@playwright/test';
import { createServer } from 'vite';

const args = process.argv.slice(2);
const extra = args.includes('--q') ? args[args.indexOf('--q') + 1] : '';
const out = resolve('public/og.png');
const W = 1200;
const H = 630;
/** Golden hour on the Hawa Mahal facade (it faces east: morning sun). */
const VIEW = 'shot=1&t=2026-01-14T07:55&mpp=0.25&zoom=3&rot=0&x=12&y=150';

const launchArgs = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
async function launch(): Promise<Browser> {
  try {
    return await chromium.launch({ channel: 'chrome', args: launchArgs });
  } catch {
    return await chromium.launch({ args: launchArgs });
  }
}

const server = await createServer({ server: { port: 5176, strictPort: false }, logLevel: 'error' });
await server.listen();
const base = server.resolvedUrls?.local[0] ?? 'http://localhost:5176/';
const browser = await launch();
const tmp = mkdtempSync(join(tmpdir(), 'pj-og-'));
try {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  page.on('console', (m) => m.type() === 'error' && console.error('[page]', m.text()));
  await page.goto(`${base}?${VIEW}${extra ? '&' + extra : ''}`);
  await page.waitForFunction(() => window.__pjReady === true, null, { timeout: 60_000 });
  // Title plate in the app's pixel-UI style (palette colours from the page's CSS variables).
  await page.evaluate(() => {
    for (const el of document.querySelectorAll<HTMLElement>('#pj-overlay, #credits, .pj-card')) el.style.display = 'none';
    const plate = document.createElement('div');
    plate.style.cssText = [
      'position:fixed', 'left:36px', 'top:36px', 'padding:16px 24px 18px',
      'background:var(--pj-lime-white)', 'border:4px solid var(--pj-outline)', 'box-shadow:8px 8px 0 var(--pj-outline)',
      "font-family:ui-monospace,'Cascadia Mono',Consolas,'Courier New',monospace", 'color:var(--pj-outline)',
    ].join(';');
    const t = document.createElement('div');
    t.textContent = 'PixelJaipur';
    t.style.cssText = 'font-size:56px;font-weight:700;line-height:1;color:var(--pj-terracotta-deep)';
    const s = document.createElement('div');
    s.textContent = "Jaipur's walled Pink City, alive in pixels";
    s.style.cssText = 'margin-top:8px;font-size:22px;font-weight:700';
    plate.append(t, s);
    const credit = document.createElement('div');
    credit.textContent = '© OpenStreetMap contributors, Overture Maps';
    credit.style.cssText = 'position:fixed;right:10px;bottom:6px;font:12px system-ui,sans-serif;color:var(--pj-lime-white);text-shadow:0 1px 2px var(--pj-outline)';
    document.body.append(plate, credit);
  });
  const raw = join(tmp, 'raw.png');
  await page.screenshot({ path: raw });
  copyFileSync(raw, out);
  // Optional: exact-palette re-encode (smaller for pixel art). Skipped if ffmpeg is missing.
  try {
    const pal = join(tmp, 'pal.png');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', raw, '-vf', 'split[a][b];[a]palettegen=max_colors=256:stats_mode=full:reserve_transparent=0[p];[b][p]paletteuse=dither=none', '-pred', 'mixed', pal]);
    if (statSync(pal).size < statSync(raw).size * 0.8) copyFileSync(pal, out);
  } catch {
    console.log('ffmpeg not found or failed: kept the plain PNG');
  }
  console.log(`saved ${out} (${(statSync(out).size / 1024).toFixed(0)} KB)`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
  await browser.close();
  await server.close();
}
