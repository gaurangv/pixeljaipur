/**
 * AI-paint spike, step 2: paint control images with fal.ai models.
 * Usage: npx tsx scripts/paint/paint.ts [--models flux2,kontext] [--styles gouache] [--patches hawa] [--yes]
 * Without --yes it only prints the job list and estimated cost (no network). Results are cached at
 * data/paint/spike/<style>/<model-slug>/<patch>.png (+ .json with prompt, seed, timing, cost).
 */
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { ALL_PATCHES } from './patches';
import { MODELS, SEEDS, STYLES } from './styles';
import { download, FalError, imageRef, run, type ImageMode } from './fal';

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1]?.split(',') : undefined;
};
const pick = <T extends { id: string; slug?: string }>(all: T[], names?: string[]) =>
  names ? all.filter((x) => names.includes(x.id) || (x.slug && names.includes(x.slug))) : all;

const models = pick(MODELS, opt('models'));
const styles = pick(STYLES, opt('styles'));
const patches = pick(ALL_PATCHES, opt('patches'));
const go = args.includes('--yes');

const root = resolve('data/paint/spike');
const jobs = styles.flatMap((s) =>
  models.flatMap((m) =>
    patches.map((p) => ({ s, m, p, out: resolve(root, s.id, m.slug, `${p.id}.png`) })),
  ),
);
// Style-anchor models: the anchor tile itself is the reference model's painting (copied, free).
for (const j of jobs)
  if (j.m.refFrom && j.p.id === j.m.refFrom.patch && !existsSync(j.out)) {
    const src = resolve(root, j.s.id, j.m.refFrom.slug, `${j.p.id}.png`);
    if (existsSync(src)) {
      mkdirSync(dirname(j.out), { recursive: true });
      copyFileSync(src, j.out);
    }
  }
const todo = jobs.filter((j) => !existsSync(j.out));
const est = todo.reduce((a, j) => a + j.m.cost, 0);
console.log(`${jobs.length} jobs, ${jobs.length - todo.length} cached, ${todo.length} to run, est. $${est.toFixed(2)}`);
for (const j of todo) console.log(`  ${j.s.id} / ${j.m.slug} / ${j.p.id}  ($${j.m.cost})`);
if (!go || !todo.length) {
  if (todo.length) console.log('dry run: add --yes to spend');
  process.exit(0);
}

let mode: ImageMode = 'data';
let spent = 0;
let failed = 0;

async function one(j: (typeof todo)[number]) {
  const control = resolve(root, 'controls', `${j.p.id}-${j.m.control}.png`);
  const seed = SEEDS[j.p.id] ?? 1;
  const t0 = Date.now();
  let ref: string | undefined;
  if (j.m.refFrom) {
    const refPath = resolve(root, j.s.id, j.m.refFrom.slug, `${j.m.refFrom.patch}.png`);
    if (!existsSync(refPath)) throw new Error(`paint ${j.m.refFrom.slug} ${j.m.refFrom.patch} first (style anchor)`);
    ref = await imageRef(refPath, mode);
  }
  const call = async () => j.m.input(j.s.prompt, await imageRef(control, mode), seed, ref);
  let res;
  try {
    res = await run(j.m.id, await call());
  } catch (e) {
    // Data URIs not accepted? Switch to fal storage uploads for the rest of the run.
    if (e instanceof FalError && mode === 'data' && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 403) {
      console.warn(`  ${j.m.slug}: ${e.message.slice(0, 200)}; retrying with storage upload`);
      mode = 'upload';
      res = await run(j.m.id, await call());
    } else throw e;
  }
  const url = res?.images?.[0]?.url;
  if (!url) throw new Error(`no image in response: ${JSON.stringify(res).slice(0, 300)}`);
  mkdirSync(dirname(j.out), { recursive: true });
  writeFileSync(j.out, await download(url));
  const ms = Date.now() - t0;
  spent += j.m.cost;
  writeFileSync(
    j.out.replace(/\.png$/, '.json'),
    JSON.stringify(
      { model: j.m.id, style: j.s.id, patch: j.p.id, seed, prompt: j.s.prompt, ms, cost: j.m.cost, imageMode: mode, width: res.images[0].width, height: res.images[0].height, nsfw: res.has_nsfw_concepts },
      null,
      2,
    ),
  );
  console.log(`  done ${j.s.id} / ${j.m.slug} / ${j.p.id} in ${(ms / 1000).toFixed(1)} s`);
}

const queue = [...todo];
await Promise.all(
  Array.from({ length: 3 }, async () => {
    for (let j = queue.shift(); j; j = queue.shift()) {
      try {
        await one(j);
      } catch (e) {
        failed++;
        console.error(`  FAILED ${j.s.id} / ${j.m.slug} / ${j.p.id}: ${(e as Error).message}`);
        if (e instanceof FalError && (e.status === 401 || e.status === 403)) queue.length = 0; // bad key: stop
      }
    }
  }),
);
console.log(`spent ~$${spent.toFixed(2)}, ${failed} failed`);
process.exit(failed ? 1 : 0);
