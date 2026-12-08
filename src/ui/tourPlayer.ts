import { stopLabel, type Tour } from '../stories/tours';
import './stories.css';

/**
 * Tour narration card (p4-stories): tour title, "Stop n of m", the stop title and its 2-3
 * sentences, plus Back / Play-Pause / Next / Exit. All text via textContent. Non-modal: the
 * city stays usable; ← / → / Esc are handled by the stories system.
 */
export interface TourPlayerHandlers {
  back(): void;
  next(): void;
  togglePlay(): void;
  exit(): void;
}

export class TourPlayer {
  readonly el: HTMLElement;
  private readonly tourEl: HTMLElement;
  private readonly countEl: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly body: HTMLElement;
  private readonly backBtn: HTMLButtonElement;
  private readonly nextBtn: HTMLButtonElement;
  private readonly playBtn: HTMLButtonElement;
  private readonly progress: HTMLElement;

  constructor(parent: HTMLElement, h: TourPlayerHandlers) {
    const el = (this.el = mk('section', 'pj-tour'));
    el.setAttribute('aria-label', 'Tour');
    el.hidden = true;
    const head = mk('div', 'pj-tour__head');
    this.tourEl = mk('span', 'pj-tour__name');
    this.countEl = mk('span', 'pj-tour__count');
    head.append(this.tourEl, this.countEl);
    this.progress = mk('div', 'pj-tour__progress');
    const live = mk('div', 'pj-tour__live');
    live.setAttribute('aria-live', 'polite');
    this.titleEl = mk('h2', 'pj-tour__title');
    this.body = mk('div', 'pj-tour__body');
    live.append(this.titleEl, this.body);
    const row = mk('div', 'pj-tour__buttons');
    const btn = (text: string, label: string, fn: () => void, cls = '') => {
      const b = mk('button', `pj-stories__btn ${cls}`) as HTMLButtonElement;
      b.type = 'button';
      b.textContent = text;
      b.setAttribute('aria-label', label);
      b.title = label;
      b.addEventListener('click', fn);
      row.append(b);
      return b;
    };
    this.backBtn = btn('◀ Back', 'Previous stop (←)', h.back);
    this.playBtn = btn('Play', 'Autoplay the tour', h.togglePlay, 'pj-tour__play');
    this.nextBtn = btn('Next ▶', 'Next stop (→)', h.next);
    btn('Exit', 'Exit the tour (Esc)', h.exit, 'pj-tour__exit');
    el.append(head, this.progress, live, row);
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
    parent.append(el);
  }

  show(tour: Tour, i: number, playing: boolean): void {
    const s = tour.stops[i];
    this.tourEl.textContent = tour.title;
    this.countEl.textContent = stopLabel(tour, i);
    this.titleEl.textContent = s.title;
    this.body.replaceChildren(
      ...s.text.map((t) => {
        const p = mk('p', 'pj-tour__text');
        p.textContent = t;
        return p;
      }),
    );
    this.progress.replaceChildren(
      ...tour.stops.map((_, k) => {
        const d = mk('span', k === i ? 'is-on' : k < i ? 'is-done' : '');
        return d;
      }),
    );
    this.backBtn.disabled = i === 0;
    this.nextBtn.textContent = i === tour.stops.length - 1 ? 'Finish' : 'Next ▶';
    this.setPlaying(playing);
    this.el.hidden = false;
  }

  setPlaying(playing: boolean): void {
    this.playBtn.textContent = playing ? 'Pause' : 'Play';
    this.playBtn.setAttribute('aria-pressed', String(playing));
  }

  hide(): void {
    this.el.hidden = true;
  }

  get visible(): boolean {
    return !this.el.hidden;
  }
}

function mk(tag: string, cls?: string): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return e;
}
