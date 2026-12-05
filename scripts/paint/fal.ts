/**
 * Minimal fal.ai client for the paint spike. Reads FAL_KEY from .env (git-ignored) or the environment.
 * Never logs the key. Sync HTTP: POST https://fal.run/<model-id>, response images[0].url.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';

function loadKey(): string {
  if (process.env.FAL_KEY) return process.env.FAL_KEY.trim();
  const p = resolve('.env');
  if (existsSync(p)) {
    for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = /^\s*FAL_KEY\s*=\s*(.*)\s*$/.exec(line);
      if (m) return m[1].replace(/^['"]|['"]$/g, '').trim();
    }
  }
  throw new Error('FAL_KEY not found: add a line FAL_KEY=... to .env at the repo root');
}

let key: string | null = null;
const auth = () => `Key ${(key ??= loadKey())}`;

export class FalError extends Error {
  constructor(public status: number, msg: string) {
    super(msg);
  }
}

async function post(url: string, body: unknown): Promise<any> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: auth(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new FalError(res.status, `fal ${res.status}: ${text.slice(0, 600)}`);
  return JSON.parse(text);
}

/** Run a model synchronously; returns the parsed JSON response. */
export const run = (modelId: string, input: Record<string, unknown>) => post(`https://fal.run/${modelId}`, input);

export async function download(url: string): Promise<Buffer> {
  if (url.startsWith('data:')) return Buffer.from(url.split(',')[1], 'base64');
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download ${res.status} ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

// --- image inputs: data URI by default, fal storage upload as fallback -------------------------

const uploadsPath = resolve('data/paint/spike/uploads.json');
const uploads: Record<string, string> = existsSync(uploadsPath) ? JSON.parse(readFileSync(uploadsPath, 'utf8')) : {};

export function dataUri(path: string): string {
  return `data:image/png;base64,${readFileSync(path).toString('base64')}`;
}

/** Upload a local file to fal storage (cached per path). */
export async function upload(path: string): Promise<string> {
  if (uploads[path]) return uploads[path];
  const init = await post('https://rest.alpha.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3', {
    content_type: 'image/png',
    file_name: basename(path),
  });
  const put = await fetch(init.upload_url, { method: 'PUT', headers: { 'Content-Type': 'image/png' }, body: readFileSync(path) });
  if (!put.ok) throw new Error(`upload PUT ${put.status}`);
  uploads[path] = init.file_url;
  writeFileSync(uploadsPath, JSON.stringify(uploads, null, 2));
  return init.file_url;
}

export type ImageMode = 'data' | 'upload';
export const imageRef = (path: string, mode: ImageMode) => (mode === 'data' ? Promise.resolve(dataUri(path)) : upload(path));
