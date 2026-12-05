import type { ScreenView } from '../render/camera';
import { loadBuffer } from './voices';

/**
 * Optional time-of-day music bed: four looping cues crossfaded by IST hour, quiet under the
 * street sound and quieter still when zoomed in close. Lives inside the sound engine's master
 * (sound off silences it too). A cue's file is fetched only when its weight first goes above 0.
 */

export type MusicCue = 'morning' | 'day' | 'evening' | 'night';
export const MUSIC_CUES: readonly MusicCue[] = ['morning', 'day', 'evening', 'night'];

/** Hour (IST) at which each cue takes over; crossfades span 30 min either side. */
const STARTS: ReadonlyArray<readonly [number, MusicCue]> = [
  [5, 'morning'],
  [10, 'day'],
  [17, 'evening'],
  [21, 'night'],
];
const HALF_FADE = 0.5;

/** Music level before the master (the ambience mix peaks around 0.5). */
export const MUSIC_LEVEL = 0.16;
/** Below this mpp (zoomed in past the default), music dips so the street leads. */
const CLOSE_MPP = 0.25;
const CLOSE_DIP = 0.6;

/** Weight of each cue at `hoursIST` (sums to 1). */
export function musicFor(hoursIST: number): Record<MusicCue, number> {
  const h = ((hoursIST % 24) + 24) % 24;
  const w: Record<MusicCue, number> = { morning: 0, day: 0, evening: 0, night: 0 };
  let i = STARTS.length - 1;
  for (let k = 0; k < STARTS.length; k++) if (STARTS[k][0] <= h) i = k;
  const [start, cue] = STARTS[i];
  const prev = STARTS[(i + STARTS.length - 1) % STARTS.length][1];
  const next = STARTS[(i + 1) % STARTS.length];
  const since = (h - start + 24) % 24;
  const until = (next[0] - h + 24) % 24;
  if (since < HALF_FADE) {
    const k = 0.5 + since / (2 * HALF_FADE);
    w[cue] = k;
    w[prev] = 1 - k;
  } else if (until < HALF_FADE) {
    const k = 0.5 + until / (2 * HALF_FADE);
    w[cue] = k;
    w[next[1]] = 1 - k;
  } else w[cue] = 1;
  return w;
}

/** Overall music gain for the view: dips when zoomed in close. */
export const musicLevel = (view: Pick<ScreenView, 'mpp'>) => MUSIC_LEVEL * (view.mpp < CLOSE_MPP ? CLOSE_DIP : 1);

interface Track {
  gain: GainNode;
  src: AudioBufferSourceNode | null;
  loading: boolean;
  last: number;
}

export class MusicPlayer {
  private readonly out: GainNode;
  private readonly tracks = new Map<MusicCue, Track>();
  private on = false;
  private lastLevel = -1;

  constructor(
    private readonly ac: AudioContext,
    dest: AudioNode,
    private readonly files: Partial<Record<MusicCue, string>>,
  ) {
    this.out = ac.createGain();
    this.out.gain.value = 0;
    this.out.connect(dest);
  }

  get isOn(): boolean {
    return this.on;
  }

  setOn(on: boolean): void {
    this.on = on;
    this.lastLevel = -1; // force a level update on the next tick
    if (!on) this.out.gain.setTargetAtTime(0, this.ac.currentTime, 0.4);
  }

  update(view: Pick<ScreenView, 'mpp'>, hoursIST: number): void {
    if (!this.on) return;
    const t = this.ac.currentTime;
    const level = musicLevel(view);
    if (level !== this.lastLevel) {
      this.out.gain.setTargetAtTime(level, t, 1.2);
      this.lastLevel = level;
    }
    const w = musicFor(hoursIST);
    for (const cue of MUSIC_CUES) {
      const url = this.files[cue];
      if (!url) continue;
      let tr = this.tracks.get(cue);
      if (!tr) {
        if (w[cue] <= 0) continue;
        const gain = this.ac.createGain();
        gain.gain.value = 0;
        gain.connect(this.out);
        tr = { gain, src: null, loading: false, last: 0 };
        this.tracks.set(cue, tr);
      }
      if (!tr.src && !tr.loading && w[cue] > 0) this.load(tr, url);
      if (Math.abs(w[cue] - tr.last) > 0.01) {
        tr.gain.gain.setTargetAtTime(w[cue], t, 2);
        tr.last = w[cue];
      }
    }
  }

  private load(tr: Track, url: string): void {
    tr.loading = true;
    loadBuffer(this.ac, url)
      .then((buf) => {
        const src = this.ac.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.connect(tr.gain);
        src.start();
        tr.src = src;
      })
      // `loading` stays true on failure, so a missing file is not retried every frame.
      .catch((err) => console.warn('[pixeljaipur] music', url, 'failed', err));
  }

  dispose(): void {
    for (const tr of this.tracks.values()) {
      try {
        tr.src?.stop();
      } catch {
        // not started
      }
      tr.gain.disconnect();
    }
    this.tracks.clear();
    this.out.disconnect();
  }
}
