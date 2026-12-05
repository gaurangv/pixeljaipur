/**
 * Minimal ElevenLabs client for generating PixelJaipur audio. Reads ELEVENLABS_API_KEY from .env
 * (git-ignored) or the environment. Never logs the key.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const API = 'https://api.elevenlabs.io';

function loadKey(): string {
  if (process.env.ELEVENLABS_API_KEY) return process.env.ELEVENLABS_API_KEY.trim();
  const p = resolve('.env');
  if (existsSync(p)) {
    for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = /^\s*ELEVENLABS_API_KEY\s*=\s*(.*)\s*$/.exec(line);
      if (m) return m[1].replace(/^['"]|['"]$/g, '').trim();
    }
  }
  throw new Error('ELEVENLABS_API_KEY not found: add a line ELEVENLABS_API_KEY=... to .env at the repo root');
}

let key: string | null = null;

export class ElevenError extends Error {
  constructor(public status: number, msg: string) {
    super(msg);
  }
}

async function postAudio(path: string, body: unknown): Promise<Buffer> {
  const res = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: { 'xi-api-key': (key ??= loadKey()), 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new ElevenError(res.status, `elevenlabs ${res.status}: ${(await res.text()).slice(0, 600)}`);
  return Buffer.from(await res.arrayBuffer());
}

export interface SfxRequest {
  text: string;
  duration: number;
  loop: boolean;
  influence?: number;
  model?: string;
}

export const SFX_MODEL = 'eleven_text_to_sound_v3';

export const sfx = (r: SfxRequest) =>
  postAudio('/v1/sound-generation?output_format=mp3_44100_128', {
    text: r.text,
    duration_seconds: r.duration,
    prompt_influence: r.influence ?? 0.4,
    loop: r.loop,
    model_id: r.model ?? SFX_MODEL,
  });

export interface MusicRequest {
  prompt: string;
  lengthMs: number;
}

/** Music API; schema verified before the first paid call (see plan). */
export const music = (r: MusicRequest) =>
  postAudio('/v1/music?output_format=mp3_44100_128', {
    prompt: r.prompt,
    music_length_ms: r.lengthMs,
    force_instrumental: true,
  });
