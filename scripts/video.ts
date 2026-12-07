/**
 * 30-second dusk video: a slow pan over Badi Chaupar while the sun sets and the lamps come on.
 *   npm run video                              -> tests/video/dusk.mp4 (frames in tests/video/frames/)
 *   npm run video -- --seconds 10 --fps 24     -> shorter / other frame rate
 *   npm run video -- --swiftshader             -> software WebGL (slow, ~2 s per frame)
 *   npm run video -- --keep                    -> keep the PNG frames after encoding
 * The page runs in film mode (?film=1, src/main.ts): no render loop and no UI; every frame calls
 * window.__pjFilm.step(1/fps, x, y), which advances the clock, traffic and people by exactly one
 * frame and moves the camera. So the video is the same on every run and every machine, whatever
 * the capture speed. Encoded with ffmpeg (H.264, yuv420p) if it is on PATH; otherwise the PNG
 * frames stay in tests/video/frames/ with the command to encode them later.
 * tests/video/ is git-ignored.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type Browser } from '@playwright/test';
import { createServer } from 'vite';

const args = process.argv.slice(2);
const opt = (k: string, d: number) => (args.includes(k) ? Number(args[args.indexOf(k) + 1]) : d);
const SECONDS = opt('--seconds', 30);
const FPS = opt('--fps', 30);
const W = opt('--w', 1280);
const H = opt('--h', 720);
/** World time runs 60x: 30 s of video = 30 minutes of dusk. Warm-up starts 10 game minutes earlier. */
const SPEED = 60;
const WARMUP_S = 10;
const START = '2026-01-14T17:47'; // sunset in Jaipur on 14 Jan is ~17:57 IST; frames start ~17:57
/** Camera path over Badi Chaupar (local metres, origin = the square): south-west -> north-east. */
const FROM: [number, number] = [-34, -18];
const TO: [number, number] = [30, 48];

const outDir = resolve('tests/video');
const framesDir = resolve(outDir, 'frames');
const outFile = resolve(outDir, 'dusk.mp4');
rmSync(framesDir, { recursive: true, force: true });
mkdirSync(framesDir, { recursive: true });

const gpuArgs = ['--enable-gpu', '--ignore-gpu-blocklist', process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=default'];
const swArgs = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const launchArgs = args.includes('--swiftshader') ? swArgs : gpuArgs;
async function launch(): Promise<Browser> {
  try {
    return await chromium.launch({ channel: 'chrome', args: launchArgs });
  } catch {
    return await chromium.launch({ args: launchArgs });
  }
}

const smooth = (k: number) => k * k * (3 - 2 * k); // ease in/out so the pan starts and stops gently
const at = (k: number): [number, number] => {
  const e = smooth(k);
  return [FROM[0] + (TO[0] - FROM[0]) * e, FROM[1] + (TO[1] - FROM[1]) * e];
};

const server = await createServer({ server: { port: 5177, strictPort: false }, logLevel: 'error' });
await server.listen();
const base = server.resolvedUrls?.local[0] ?? 'http://localhost:5177/';
const browser = await launch();
try {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  page.on('console', (m) => m.type() === 'error' && console.error('[page]', m.text()));
  await page.goto(`${base}?film=1&t=${START}&speed=${SPEED}&level=3&rot=0&x=${FROM[0]}&y=${FROM[1]}&seed=1`);
  await page.waitForFunction(() => window.__pjReady === true && !!window.__pjFilm, null, { timeout: 120_000 });
  const dt = 1 / FPS;
  // Warm-up: let traffic and people spread out (and the clock reach sunset) before recording.
  for (let i = 0; i < WARMUP_S * FPS; i++) await page.evaluate(([d, x, y]) => window.__pjFilm!.step(d, x, y), [dt, FROM[0], FROM[1]] as const);
  const n = Math.round(SECONDS * FPS);
  const t0 = performance.now();
  for (let i = 0; i < n; i++) {
    const [x, y] = at(i / (n - 1));
    await page.evaluate(([d, x, y]) => window.__pjFilm!.step(d, x, y), [dt, x, y] as const);
    await page.screenshot({ path: resolve(framesDir, `${String(i).padStart(5, '0')}.png`) });
    if (i % FPS === 0) process.stdout.write(`\rframe ${i}/${n} (${((performance.now() - t0) / (i + 1)).toFixed(0)} ms/frame)   `);
  }
  console.log(`\n${n} frames in ${framesDir}`);
} finally {
  await browser.close();
  await server.close();
}

const ffmpegArgs = ['-v', 'error', '-y', '-framerate', String(FPS), '-i', resolve(framesDir, '%05d.png'), '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outFile];
let encoded = false;
try {
  execFileSync('ffmpeg', ffmpegArgs, { stdio: 'inherit' });
  encoded = existsSync(outFile);
} catch {
  console.log('ffmpeg not found (or failed). Encode the frames later with:');
  console.log(`  ffmpeg ${ffmpegArgs.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ')}`);
}
if (encoded) {
  const mb = statSync(outFile).size / 1e6;
  console.log(`saved ${outFile} (${mb.toFixed(1)} MB, ${SECONDS} s at ${FPS} fps)${mb > 10 ? ' - over 10 MB: do not commit' : ''}`);
  if (!args.includes('--keep')) rmSync(framesDir, { recursive: true, force: true });
  else console.log(`frames kept: ${readdirSync(framesDir).length} PNGs in ${framesDir}`);
}
