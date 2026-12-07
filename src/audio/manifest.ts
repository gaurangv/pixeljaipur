import type { OneShotKind } from './cues';
import type { VoiceKind } from './mix';

/**
 * Recordings that replace the synth placeholders in voices.ts. Until `files` is set, the synth
 * plays. Files live in public/assets/audio/ (generated with ElevenLabs by scripts/sound/generate.ts,
 * prompts in scripts/sound/prompts.ts; or sourced from freesound.org, CC0 / CC-BY only). Each
 * file gets a line in public/assets/LICENSES.md.
 *   loop: true   one looping bed, played by bufferVoice() for the zone voice
 *   loop: false  several takes: one-shots (horn, flutter, aarti) via bufferOneShot(), scheduled
 *                zone voices (bells, chai, dog) via bufferScheduledVoice()
 */
export type Licence = 'CC0-1.0' | 'CC-BY-4.0' | 'CC-BY-3.0' | 'ElevenLabs-commercial';

export interface RecordingSpec {
  /** Short, unique name (also the suggested file stem). */
  name: string;
  /** Which voice it replaces: an ambient zone voice or a one-shot. */
  voice: VoiceKind | OneShotKind;
  /** Where it plays (zone ids in data/sound_zones.json, or the event name). */
  zone: string;
  /** Suggested freesound.org search. */
  query: string;
  /** Licences we accept for this sound (CC-BY needs an attribution line). */
  licence: readonly Licence[];
  /** Loop seamlessly (ambient beds) or play once (one-shots / scheduled notes). */
  loop: boolean;
  /** Priority to source: 1 = first. */
  priority: 1 | 2 | 3;
  notes?: string;
  /** Filled in once sourced: paths under public/ (loops: one file; one-shots: one per take). */
  files?: readonly string[];
  author?: string;
  sourceUrl?: string;
}

export const RECORDINGS: readonly RecordingSpec[] = [
  {
    name: 'bazaar-crowd-evening',
    voice: 'crowd',
    zone: 'crowd-*',
    query: 'indian market crowd ambience evening',
    licence: ['ElevenLabs-commercial'],
    loop: true,
    priority: 1,
    notes: 'Hindi/Rajasthani voices, no music; 60 s+ loop. Jaipur or Delhi bazaar ideal.',
    files: ['assets/audio/bazaar-crowd-evening.mp3'],
    author: 'ElevenLabs Sound Effects (generated 2026-12-05, prompt in generated.json)',
  },
  {
    name: 'traffic-hum-india',
    voice: 'traffic',
    zone: 'traffic-*',
    query: 'india street traffic ambience distant horns',
    licence: ['ElevenLabs-commercial'],
    loop: true,
    priority: 1,
    notes: 'Mixed autos and scooters; prefer a bed with few close horns (horns are one-shots).',
    files: ['assets/audio/traffic-hum-india.mp3'],
    author: 'ElevenLabs Sound Effects (generated 2026-12-05, prompt in generated.json)',
  },
  {
    name: 'auto-rickshaw-horn',
    voice: 'horn',
    zone: 'event:horn',
    query: 'auto rickshaw horn',
    licence: ['ElevenLabs-commercial'],
    loop: false,
    priority: 1,
    notes: 'Several takes (single and double beeps) so repeats vary.',
    files: ['assets/audio/auto-rickshaw-horn-1.mp3', 'assets/audio/auto-rickshaw-horn-2.mp3', 'assets/audio/auto-rickshaw-horn-3.mp3', 'assets/audio/auto-rickshaw-horn-4.mp3'],
    author: 'ElevenLabs Sound Effects (generated 2026-12-05, prompt in generated.json)',
  },
  {
    name: 'temple-bells-aarti',
    voice: 'aarti',
    zone: 'event:aarti',
    query: 'hindu temple aarti bell',
    licence: ['ElevenLabs-commercial'],
    loop: false,
    priority: 1,
    notes: 'Hand bell (ghanti) ringing; 5-10 s; no chanting if possible.',
    files: ['assets/audio/temple-bells-aarti-1.mp3', 'assets/audio/temple-bells-aarti-2.mp3'],
    author: 'ElevenLabs Sound Effects (generated 2026-12-05, prompt in generated.json)',
  },
  {
    name: 'pigeons-cooing',
    voice: 'pigeons',
    zone: 'pigeons-hawa-mahal',
    query: 'rock pigeons cooing',
    licence: ['ElevenLabs-commercial'],
    loop: true,
    priority: 1,
    files: ['assets/audio/pigeons-cooing.mp3'],
    author: 'ElevenLabs Sound Effects (generated 2026-12-05, prompt in generated.json)',
  },
  {
    name: 'pigeons-takeoff',
    voice: 'flutter',
    zone: 'event:pigeonsBurst',
    query: 'pigeons flock take off wings',
    licence: ['ElevenLabs-commercial'],
    loop: false,
    priority: 2,
    files: ['assets/audio/pigeons-takeoff-1.mp3', 'assets/audio/pigeons-takeoff-2.mp3', 'assets/audio/pigeons-takeoff-3.mp3'],
    author: 'ElevenLabs Sound Effects (generated 2026-12-05, prompt in generated.json)',
  },
  {
    name: 'temple-bell-single',
    voice: 'bells',
    zone: 'bells-bazaar-temple',
    query: 'temple bell single strike india',
    licence: ['ElevenLabs-commercial'],
    loop: false,
    priority: 2,
    notes: 'Large hanging bell (ghanta), clean decay.',
    files: ['assets/audio/temple-bell-single-1.mp3', 'assets/audio/temple-bell-single-2.mp3', 'assets/audio/temple-bell-single-3.mp3'],
    author: 'ElevenLabs Sound Effects (generated 2026-12-05, prompt in generated.json)',
  },
  {
    name: 'chai-seller-call',
    voice: 'chai',
    zone: 'chai-*',
    query: 'chai wala call india',
    licence: ['ElevenLabs-commercial'],
    loop: false,
    priority: 2,
    notes: 'Or record one: "chai, garam chai". Several takes.',
    files: ['assets/audio/chai-seller-call-1.mp3', 'assets/audio/chai-seller-call-2.mp3', 'assets/audio/chai-seller-call-3.mp3', 'assets/audio/chai-seller-call-4.mp3'],
    author: 'ElevenLabs Sound Effects (generated 2026-12-05, prompt in generated.json)',
  },
  {
    name: 'morning-birds-india',
    voice: 'birds',
    zone: 'birds-*',
    query: 'india morning birds mynas sparrows',
    licence: ['ElevenLabs-commercial'],
    loop: true,
    priority: 3,
    files: ['assets/audio/morning-birds-india.mp3'],
    author: 'ElevenLabs Sound Effects (generated 2026-12-05, prompt in generated.json)',
  },
  {
    name: 'crickets-night',
    voice: 'crickets',
    zone: 'crickets-everywhere',
    query: 'crickets night ambience',
    licence: ['ElevenLabs-commercial'],
    loop: true,
    priority: 3,
    files: ['assets/audio/crickets-night.mp3'],
    author: 'ElevenLabs Sound Effects (generated 2026-12-05, prompt in generated.json)',
  },
  {
    name: 'dog-barking-distant',
    voice: 'dog',
    zone: 'dog-distant',
    query: 'dog barking distant night',
    licence: ['ElevenLabs-commercial'],
    loop: false,
    priority: 3,
    files: ['assets/audio/dog-barking-distant-1.mp3', 'assets/audio/dog-barking-distant-2.mp3', 'assets/audio/dog-barking-distant-3.mp3'],
    author: 'ElevenLabs Sound Effects (generated 2026-12-05, prompt in generated.json)',
  },
];

/** Ambient voices with a sourced looping file (used instead of the synth). */
export function recordedLoops(list: readonly RecordingSpec[] = RECORDINGS): Map<string, RecordingSpec> {
  const m = new Map<string, RecordingSpec>();
  for (const r of list) if (r.files?.length && r.loop) m.set(r.voice, r);
  return m;
}

/** One-shots and scheduled voices with sourced takes (used instead of the synth). */
export function recordedTakes(list: readonly RecordingSpec[] = RECORDINGS): Map<string, RecordingSpec> {
  const m = new Map<string, RecordingSpec>();
  for (const r of list) if (r.files?.length && !r.loop) m.set(r.voice, r);
  return m;
}

/** Time-of-day music cues (src/audio/music.ts). Empty until generated: the Music button stays hidden. */
export const MUSIC_FILES: Partial<Record<'morning' | 'day' | 'evening' | 'night', string>> = {
  morning: 'assets/audio/music-morning.mp3',
  day: 'assets/audio/music-day.mp3',
  evening: 'assets/audio/music-evening.mp3',
  night: 'assets/audio/music-night.mp3',
};
