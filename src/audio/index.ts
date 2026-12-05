import zoneFile from '../../data/sound_zones.json';
import type { System, WorldContext } from '../core/systems';
import { CUE_EVENTS, cueFor } from './cues';
import { AudioEngine, type EngineOptions } from './engine';
import type { OneShotKind } from './cues';
import { MUSIC_FILES, recordedLoops, recordedTakes } from './manifest';
import { MusicPlayer, type MusicCue } from './music';
import { parseZones, type SoundZone, type VoiceKind, type ZoneFile } from './mix';
import { browserStore, loadMusicOn, loadSoundOn, saveMusicOn, saveSoundOn, type PrefStore } from './prefs';
import { SoundUi } from './ui';
import { bufferOneShot, bufferScheduledVoice, bufferVoice, ONE_SHOTS, type OneShot, type VoiceFactory } from './voices';

/** Public asset path -> URL (the site may be served from a sub-path, e.g. GitHub Pages). */
const assetUrl = (path: string) => `${import.meta.env.BASE_URL}${path}`;

/** Gaps (s) between takes for recorded scheduled voices; the same ranges as their synth versions. */
export const TAKE_GAPS: Partial<Record<VoiceKind, readonly [number, number]>> = {
  bells: [5, 14],
  chai: [10, 25],
  dog: [12, 35],
};

/** Voice and one-shot overrides from the recordings in the manifest (synth for the rest). */
export function recordedSounds(): { voices: Partial<Record<VoiceKind, VoiceFactory>>; oneShots: Partial<Record<OneShotKind, OneShot>> } {
  const voices: Partial<Record<VoiceKind, VoiceFactory>> = {};
  const oneShots: Partial<Record<OneShotKind, OneShot>> = {};
  for (const [kind, rec] of recordedLoops()) voices[kind as VoiceKind] = bufferVoice(assetUrl(rec.files![0]));
  for (const [kind, rec] of recordedTakes()) {
    const urls = rec.files!.map(assetUrl);
    if (kind in ONE_SHOTS) oneShots[kind as OneShotKind] = bufferOneShot(urls, ONE_SHOTS[kind as OneShotKind]);
    else if (TAKE_GAPS[kind as VoiceKind]) voices[kind as VoiceKind] = bufferScheduledVoice(urls, TAKE_GAPS[kind as VoiceKind]!);
  }
  return { voices, oneShots };
}
import './audio.css';

export interface SoundDeps extends EngineOptions {
  /** Inject a fake for tests. Default: localStorage. */
  store?: PrefStore | null;
  zones?: ZoneFile;
  /** Build the button UI (default true; tests run without a DOM). */
  ui?: boolean;
  /** Override the music cue files (tests). Default: MUSIC_FILES from the manifest. */
  musicFiles?: Partial<Record<MusicCue, string>>;
}

/**
 * Phase 2 "Sound": ambient zones mixed by camera position, zoom and time of day, plus
 * one-off cues on world events. Off until the user clicks the sound button.
 * Never animates (audio runs on its own clock) and does nothing at all in shot mode.
 */
export class SoundSystem implements System {
  readonly id = 'sound';
  engine: AudioEngine | null = null;
  ui: SoundUi | null = null;
  music: MusicPlayer | null = null;
  zones: SoundZone[] = [];
  private wantOn = false;
  private wantMusic = false;
  private store: PrefStore | null = null;
  private ctx: WorldContext | null = null;
  private readonly offs: Array<() => void> = [];

  constructor(private readonly deps: SoundDeps = {}) {}

  init(ctx: WorldContext): void {
    // Screenshots: no AudioContext, no storage, no UI.
    if (ctx.shot) return;
    this.ctx = ctx;
    this.zones = parseZones(this.deps.zones ?? (zoneFile as unknown as ZoneFile));
    this.store = this.deps.store !== undefined ? this.deps.store : browserStore();
    this.wantOn = loadSoundOn(this.store);
    this.wantMusic = loadMusicOn(this.store);

    const rec = recordedSounds();
    this.engine = new AudioEngine({
      ...this.deps,
      voices: { ...rec.voices, ...this.deps.voices },
      oneShots: { ...rec.oneShots, ...this.deps.oneShots },
      seed: ctx.seed,
    });

    for (const type of CUE_EVENTS) {
      this.offs.push(ctx.events.on(type, (p) => this.engine?.play(cueFor(type, p), ctx.screenView())));
    }

    if (this.deps.ui !== false && typeof document !== 'undefined') {
      const hasMusic = Object.keys(this.musicFiles).length > 0;
      this.ui = new SoundUi(
        ctx.overlay,
        { onSound: (on) => this.onButton(on), onMusic: hasMusic ? (on) => this.setMusic(on) : undefined },
        this.wantOn,
        this.wantMusic && hasMusic,
      );
      // Remembered "on": browsers still need a gesture, so start on the first interaction.
      if (this.wantOn) this.armFirstGesture();
      const onVis = () => this.engine?.setPageVisible(document.visibilityState === 'visible');
      document.addEventListener('visibilitychange', onVis);
      this.offs.push(() => document.removeEventListener('visibilitychange', onVis));
    }
  }

  /** Turn sound on/off (call from a user gesture) and remember the choice. */
  setOn(on: boolean): void {
    if (!this.engine) return;
    this.wantOn = on;
    saveSoundOn(this.store, on);
    if (on) {
      this.engine.start(this.zones).catch((err) => console.warn('[pixeljaipur] audio could not start', err));
      this.syncMusic();
      if (this.ctx) this.engine.update(this.ctx.screenView(), this.ctx.clock.now().hoursIST);
    } else this.engine.stop();
  }

  private get musicFiles(): Partial<Record<MusicCue, string>> {
    const out: Partial<Record<MusicCue, string>> = {};
    for (const [cue, path] of Object.entries(this.deps.musicFiles ?? MUSIC_FILES)) if (path) out[cue as MusicCue] = assetUrl(path);
    return out;
  }

  /** Turn music on/off (from the Music button) and remember the choice. */
  setMusic(on: boolean): void {
    this.wantMusic = on;
    saveMusicOn(this.store, on);
    this.syncMusic();
  }

  /** Create the player once the engine is up, and match it to the user's choice. */
  private syncMusic(): void {
    const bus = this.engine?.bus;
    if (!this.music && this.wantMusic && bus && this.engine?.ac) this.music = new MusicPlayer(this.engine.ac, bus, this.musicFiles);
    this.music?.setOn(this.wantMusic);
  }

  private onButton(on: boolean): void {
    // Remembered "on" but not started yet (no gesture so far): this first click starts it.
    if (!on && this.wantOn && this.engine && !this.engine.running) {
      this.ui?.setSound(true, false);
      this.setOn(true);
      return;
    }
    this.setOn(on);
  }

  private armFirstGesture(): void {
    const go = (e: Event) => {
      off();
      // A click on the sound button itself toggles; don't double-handle it.
      if (e.target instanceof Element && e.target.closest('.pj-sound')) return;
      if (this.wantOn && this.engine && !this.engine.running) this.setOn(true);
    };
    const opts = { capture: true } as const;
    const off = () => {
      window.removeEventListener('pointerdown', go, opts);
      window.removeEventListener('keydown', go, opts);
    };
    window.addEventListener('pointerdown', go, opts);
    window.addEventListener('keydown', go, opts);
    this.offs.push(off);
  }

  update(_dt: number, now: { hoursIST: number }, ctx: WorldContext): void {
    if (!this.engine?.running) return;
    const view = ctx.screenView();
    this.engine.update(view, now.hoursIST);
    this.music?.update(view, now.hoursIST);
  }

  /** Sound never forces continuous rendering. */
  animating(): boolean {
    return false;
  }

  dispose(): void {
    for (const off of this.offs.splice(0)) off();
    this.ui?.dispose();
    this.music?.dispose();
    this.engine?.dispose();
  }
}

export function soundSystem(deps?: SoundDeps): System {
  return new SoundSystem(deps);
}
