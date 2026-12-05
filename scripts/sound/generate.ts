/**
 * Generate PixelJaipur audio with ElevenLabs into public/assets/audio/.
 * Usage: npx tsx scripts/sound/generate.ts [--only a,b] [--redo a,b] [--takes N] [--music] [--model id] [--yes]
 *   --only   limit to these names (SFX names from prompts.ts, or music-* with --music)
 *   --redo   regenerate these even if the files exist
 *   --takes  cap takes per one-shot (e.g. 1 for a smoke test)
 *   --music  music cues instead of sound effects
 * Without --yes it prints the jobs and estimated credits and makes no call.
 * Provenance (prompt, model, date) goes to public/assets/audio/generated.json.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ElevenError, music, sfx, SFX_MODEL } from './eleven';
import { MUSIC, SFX } from './prompts';

const args = process.argv.slice(2);
const list = (n: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? (args[i + 1] ?? '').split(',').filter(Boolean) : undefined;
};
const one = (n: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const only = list('only');
const redo = new Set(list('redo') ?? []);
const maxTakes = one('takes') ? Number(one('takes')) : Infinity;
const model = one('model') ?? SFX_MODEL;
const go = args.includes('--yes');
const doMusic = args.includes('--music');

const outDir = resolve('public/assets/audio');
mkdirSync(outDir, { recursive: true });
const provPath = resolve(outDir, 'generated.json');
const prov: Record<string, unknown> = existsSync(provPath) ? JSON.parse(readFileSync(provPath, 'utf8')) : {};

interface Job {
  file: string;
  name: string;
  credits: number | null;
  run: () => Promise<Buffer>;
  meta: Record<string, unknown>;
}
const jobs: Job[] = [];
const pick = (name: string) => !only || only.includes(name) || redo.has(name);

if (doMusic) {
  for (const m of MUSIC) {
    if (!pick(m.name)) continue;
    jobs.push({
      file: `${m.name}.mp3`,
      name: m.name,
      credits: null,
      run: () => music({ prompt: m.prompt, lengthMs: m.lengthMs }),
      meta: { kind: 'music', prompt: m.prompt, lengthMs: m.lengthMs },
    });
  }
} else {
  for (const s of SFX) {
    if (!pick(s.name)) continue;
    const n = Math.min(s.takes, maxTakes);
    for (let k = 1; k <= n; k++) {
      const file = s.loop ? `${s.name}.mp3` : `${s.name}-${k}.mp3`;
      jobs.push({
        file,
        name: s.name,
        credits: Math.ceil(s.duration * 40),
        run: () => sfx({ text: s.prompt, duration: s.duration, loop: s.loop, influence: s.influence, model }),
        meta: { kind: 'sfx', prompt: s.prompt, duration: s.duration, loop: s.loop, model, influence: s.influence ?? 0.4 },
      });
    }
  }
}

const todo = jobs.filter((j) => redo.has(j.name) || !existsSync(resolve(outDir, j.file)));
const credits = todo.reduce((a, j) => a + (j.credits ?? 0), 0);
const unknown = todo.some((j) => j.credits === null);
console.log(`${jobs.length} files, ${jobs.length - todo.length} exist, ${todo.length} to generate, est. ${credits} credits${unknown ? ' + music (cost per plan)' : ''}`);
for (const j of todo) console.log(`  ${j.file}  ${j.credits ?? '?'} cr`);
if (!go || !todo.length) {
  if (todo.length) console.log('dry run: add --yes to spend');
  process.exit(0);
}

let failed = 0;
const queue = [...todo];
await Promise.all(
  Array.from({ length: 2 }, async () => {
    for (let j = queue.shift(); j; j = queue.shift()) {
      const t0 = Date.now();
      try {
        const buf = await j.run();
        writeFileSync(resolve(outDir, j.file), buf);
        prov[j.file] = { ...j.meta, generated: new Date().toISOString().slice(0, 10), bytes: buf.length };
        writeFileSync(provPath, JSON.stringify(prov, null, 2) + '\n');
        console.log(`  done ${j.file} (${(buf.length / 1024).toFixed(0)} KB, ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
      } catch (e) {
        failed++;
        console.error(`  FAILED ${j.file}: ${(e as Error).message}`);
        if (e instanceof ElevenError && (e.status === 401 || e.status === 403 || e.message.includes('authentication_error'))) queue.length = 0; // bad key: stop
      }
    }
  }),
);
console.log(`${todo.length - failed} generated, ${failed} failed`);
process.exit(failed ? 1 : 0);
