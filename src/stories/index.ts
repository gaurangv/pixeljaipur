import { Matrix4 } from 'three';
import toursData from '../../data/tours.json';
import { formatIST } from '../core/clock';
import type { System, WorldContext } from '../core/systems';
import { atHourIST } from '../sky/sunModel';
import { HistorySlider } from '../ui/historySlider';
import { PostcardView } from '../ui/postcardView';
import { StoriesBar } from '../ui/storiesBar';
import { TourPlayer } from '../ui/tourPlayer';
import { clampYear, historyState, historySwitchUrl, LANDMARK_YEARS, parseYear, TODAY, washProgress, washRadius } from './history';
import { historyUniforms, patchHistoryMaterials } from './historyShader';
import { drawPostcard, nearestPlace, postcardCaption, postcardDate, postcardFileName, postcardLayout, postcardSize } from './postcard';
import { AUTOPLAY_S, moveMs, parseHHMM, scrubHours, stepStop, tourFromParams, type Tour, type ToursFile } from './tours';

/**
 * Stories (p4-stories): tours, the history slider and postcards, as one System that main.ts
 * adds before systems.init. main.ts only supplies camera access through StoryHost.
 *
 * URL params (all deterministic with shot=1):
 *   tour=<id>&stop=<n>   open a tour at stop n (1-based): camera cut, time set, card shown
 *   year=<1727..2026>    history slider year (decimals: 1876.5 = pink wash half way out)
 *   postcard=1           render the postcard preview over the view (screenshots of it)
 */
export interface StoryHost {
  /** Move the camera target (data metres); level/rot change at once; ms 0 = cut. */
  goTo(v: { x: number; y: number; level?: number; rot?: number }, ms: number): void;
  /** Current camera target (data metres) and level. */
  view(): { x: number; y: number; level: number };
  /** Render one frame now, synchronously (the postcard reads the canvas right after). */
  renderNow(): void;
  canvas: HTMLCanvasElement;
  /** Id of the open info card, if any. */
  openCardId(): string | null;
  reducedMotion: boolean;
  /** Painted mode: no history recolour (the painting has its own colours). */
  painted: boolean;
  /** Build the Stories toolbar (live app, or shot=1&ui=1). */
  ui: boolean;
}

export interface StoriesSystem extends System {
  /** shot=1: called after the final frame (draws `?postcard=1`). */
  shotReady(): Promise<void>;
}

const TOURS = (toursData as ToursFile).tours;
const UP = new Matrix4();

export function createStories(host: StoryHost): StoriesSystem {
  let ctx: WorldContext;
  let player: TourPlayer | null = null;
  let history: HistorySlider | null = null;
  let bar: StoriesBar | null = null;
  let postcardView: PostcardView | null = null;

  // --- Tour state ---
  let tour: Tour | null = null;
  let index = 0;
  let playing = false;
  /** Seconds left on the current stop while autoplaying (counts once the move is done). */
  let dwell = 0;
  /** Time scrub between stops (hours IST). */
  let scrub: { from: number; to: number; t: number; dur: number } | null = null;

  // --- History state ---
  let year = TODAY;
  let historyOn = false;
  /** History was opened from the painted city: closing it goes back there. */
  let fromPainted = false;
  let wash = 1;
  let washTarget = 1;
  const rise = new Map<string, number>();

  function setHours(h: number): void {
    ctx.clock.setMode('fixed');
    ctx.clock.set(atHourIST(ctx.clock.now().date, h));
    ctx.invalidate();
  }

  function writeUrl(): void {
    if (ctx.shot) return;
    try {
      const u = new URL(location.href);
      if (tour) {
        u.searchParams.set('tour', tour.id);
        u.searchParams.set('stop', String(index + 1));
      } else {
        u.searchParams.delete('tour');
        u.searchParams.delete('stop');
      }
      history_replace(u);
    } catch {
      /* URL API missing: deep link just isn't updated */
    }
  }

  function goStop(i: number, cut: boolean): void {
    if (!tour) return;
    index = i;
    const s = tour.stops[i];
    const v = host.view();
    const quick = cut || ctx.shot || host.reducedMotion;
    const ms = moveMs(Math.hypot(s.x - v.x, s.y - v.y), quick);
    host.goTo({ x: s.x, y: s.y, level: s.level, rot: s.rot }, ms);
    const to = parseHHMM(s.time);
    if (to !== null) {
      if (ms <= 0) {
        scrub = null;
        setHours(to);
      } else {
        scrub = { from: ctx.clock.now().hoursIST, to, t: 0, dur: Math.max(1.2, ms / 1000) };
      }
    }
    dwell = AUTOPLAY_S + ms / 1000;
    player?.show(tour, i, playing);
    writeUrl();
  }

  function startTour(id: string, i = 0, cut = false): void {
    const t = TOURS.find((x) => x.id === id);
    if (!t) return;
    if (historyOn) closeHistory(false);
    tour = t;
    playing = false;
    goStop(i, cut);
  }

  function exitTour(): void {
    tour = null;
    playing = false;
    scrub = null;
    player?.hide();
    writeUrl();
  }

  function step(dir: 1 | -1): void {
    if (!tour) return;
    const j = stepStop(tour, index, dir);
    if (j === null) {
      if (dir === 1) exitTour();
      return;
    }
    goStop(j, false);
  }

  // --- History ---
  function applyYear(y: number, animate: boolean): void {
    year = clampYear(y);
    if (!historyOn) {
      historyOn = true;
      patchHistoryMaterials(ctx.scene);
    }
    washTarget = washProgress(year);
    if (!animate || ctx.shot || host.reducedMotion) wash = washTarget;
    historyUniforms.uPjWashR.value = washRadius(wash);
    // Landmarks rise out of their plots before their completion year (city pools only).
    const st = historyState(year, Object.keys(LANDMARK_YEARS));
    let moved = false;
    for (const [id, k] of Object.entries(st.rise)) {
      if ((rise.get(id) ?? 1) === k) continue;
      rise.set(id, k);
      ctx.cityPools?.transformOwner(`lm:${id}`, k >= 1 ? null : UP.makeScale(1, Math.max(k, 1e-4), 1));
      moved = true;
    }
    if (moved) ctx.refreshShadows();
    history?.set(year);
    ctx.invalidate();
  }

  function openHistory(): void {
    if (tour) exitTour();
    history?.show();
    bar?.setHistoryOn(true);
    applyYear(year, false);
  }

  function backToPainted(): void {
    location.assign(historySwitchUrl(location.href, 'painted'));
  }

  /** `leave`: the user closed history (from the painted city that means going back there). */
  function closeHistory(leave = true): void {
    if (leave && fromPainted) return backToPainted();
    history?.hide();
    bar?.setHistoryOn(false);
    if (historyOn) applyYear(TODAY, false);
  }

  // --- Postcards ---
  function makePostcard(): HTMLCanvasElement {
    host.renderNow();
    const src = host.canvas;
    const { w, h } = postcardSize(src.width, src.height);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    if (!g) return c;
    const v = host.view();
    const now = ctx.clock.now();
    const place = nearestPlace(ctx.places, v.x, v.y, host.openCardId() ?? (tour ? tour.stops[index].place : null));
    const histYear = historyOn && year < TODAY ? year : null;
    drawPostcard(g, postcardLayout(w, h), src, {
      place: place?.name ?? 'Jaipur',
      placeHi: place?.nameHi ?? null,
      date: postcardDate(formatIST(now.date), histYear),
      caption: postcardCaption(now.hoursIST, histYear),
    });
    c.dataset.name = postcardFileName(place?.id ?? null);
    return c;
  }

  function showPostcard(modal: boolean): void {
    if (!postcardView) postcardView = new PostcardView(document.body);
    const c = makePostcard();
    postcardView.show(c, c.dataset.name ?? postcardFileName(null), modal);
  }

  return {
    id: 'stories',

    init(c) {
      ctx = c;
      const p = ctx.params;
      const deep = tourFromParams(p, TOURS);
      // History from the painted city lives in the pixel city (the painting shows today): a painted
      // ?year= link switches over, and `from=painted` brings the user back when history closes.
      if (host.painted && !ctx.shot && parseYear(p.get('year')) !== null) {
        const u = new URL(historySwitchUrl(location.href, 'pixel'));
        u.searchParams.set('year', String(p.get('year')));
        location.replace(u.toString());
        return;
      }
      fromPainted = !host.painted && p.get('from') === 'painted';
      const openOnLoad = !host.painted && p.get('history') === '1';
      const yr = host.painted ? null : (parseYear(p.get('year')) ?? (openOnLoad ? TODAY : null));
      if (host.ui || deep) {
        player = new TourPlayer(document.body, {
          back: () => step(-1),
          next: () => step(1),
          togglePlay: () => {
            playing = !playing;
            if (playing && dwell <= 0) dwell = AUTOPLAY_S;
            player?.setPlaying(playing);
          },
          exit: exitTour,
        });
      }
      if (!host.painted && (host.ui || yr !== null)) {
        history = new HistorySlider(document.body, (y) => applyYear(y, true), closeHistory, !host.ui, fromPainted ? backToPainted : null);
      }
      if (host.ui) {
        bar = new StoriesBar(document.body, TOURS, {
          startTour: (id) => startTour(id),
          toggleHistory: () =>
            host.painted ? location.assign(historySwitchUrl(location.href, 'pixel')) : history?.visible ? closeHistory() : openHistory(),
          postcard: () => showPostcard(true),
          canHistory: !host.painted,
        });
        window.addEventListener('keydown', (e) => {
          if (!tour || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
          if (e.key === 'ArrowRight') step(1);
          else if (e.key === 'ArrowLeft') step(-1);
          else if (e.key === 'Escape') exitTour();
          else return;
          e.preventDefault();
        });
      }
      if (yr !== null) {
        history?.show();
        bar?.setHistoryOn(true);
        applyYear(yr, false);
      }
      if (deep) startTour(deep.tour.id, deep.index, true);
    },

    update(dt) {
      if (scrub) {
        scrub.t += dt;
        const k = Math.min(1, scrub.t / scrub.dur);
        setHours(scrubHours(scrub.from, scrub.to, k));
        if (k >= 1) scrub = null;
      }
      if (wash !== washTarget && dt > 0) {
        // The pink wash spreads from the palace over ~2.5 s when the slider crosses 1876.
        const d = dt / 2.5;
        wash = washTarget > wash ? Math.min(washTarget, wash + d) : Math.max(washTarget, wash - d);
        historyUniforms.uPjWashR.value = washRadius(wash);
      }
      if (tour && playing && !scrub && dt > 0) {
        dwell -= dt;
        if (dwell <= 0) {
          if (index >= tour.stops.length - 1) {
            playing = false;
            player?.setPlaying(false);
          } else step(1);
        }
      }
    },

    animating() {
      return !!scrub || wash !== washTarget;
    },

    onChunk(_id, type) {
      // Streamed chunks bring their own (shared) materials: make sure they carry the patch.
      if (historyOn && type === 'load') patchHistoryMaterials(ctx.scene);
    },

    async shotReady() {
      if (ctx?.params.get('postcard') === '1') showPostcard(false);
    },
  };
}

function history_replace(u: URL): void {
  window.history.replaceState(window.history.state, '', u.pathname + u.search + location.hash);
}
