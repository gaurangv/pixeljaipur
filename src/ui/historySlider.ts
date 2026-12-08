import { FOUNDED, MILESTONES, TODAY, yearCaption } from '../stories/history';
import './stories.css';

/**
 * History slider panel (p4-stories): the year (big), a 1727..today range with milestone ticks
 * you can click, and a one-line caption for the era. Text via textContent only.
 */
export class HistorySlider {
  readonly el: HTMLElement;
  private readonly yearEl: HTMLElement;
  private readonly slider: HTMLInputElement;
  private readonly caption: HTMLElement;

  constructor(
    parent: HTMLElement,
    private readonly onYear: (year: number) => void,
    onClose: () => void,
    /** Screenshot badge: no interactive slider row. */
    compact = false,
    /** Opened from the painted city: a link back to it. */
    backToPainted: (() => void) | null = null,
  ) {
    const el = (this.el = mk('section', 'pj-history'));
    el.setAttribute('aria-label', 'History slider');
    el.hidden = true;
    const head = mk('div', 'pj-history__head');
    const label = mk('span', 'pj-history__label');
    label.textContent = 'History';
    this.yearEl = mk('span', 'pj-history__year');
    head.append(label, this.yearEl);
    if (!compact) {
      const close = mk('button', 'pj-history__close') as HTMLButtonElement;
      close.type = 'button';
      close.textContent = '×';
      close.setAttribute('aria-label', 'Close history (back to today)');
      close.addEventListener('click', onClose);
      if (backToPainted) {
        const back = mk('button', 'pj-history__back') as HTMLButtonElement;
        back.type = 'button';
        back.textContent = 'Back to painted city';
        back.title = 'Return to the AI-painted city (today)';
        back.addEventListener('click', backToPainted);
        head.append(back);
        close.setAttribute('aria-label', 'Close history (back to the painted city)');
      }
      head.append(close);
    }
    const slider = (this.slider = document.createElement('input'));
    slider.type = 'range';
    slider.min = String(FOUNDED);
    slider.max = String(TODAY);
    slider.step = '1';
    slider.className = 'pj-history__slider';
    slider.setAttribute('aria-label', 'Year');
    slider.addEventListener('input', () => this.onYear(Number(slider.value)));
    const ticks = mk('div', 'pj-history__ticks');
    for (const m of MILESTONES) {
      const t = mk('button', 'pj-history__tick') as HTMLButtonElement;
      t.type = 'button';
      t.style.left = `${((m.year - FOUNDED) / (TODAY - FOUNDED)) * 100}%`;
      // Crowded early ticks (1734, 1749) stay unlabelled marks; the title still names them.
      const crowded = MILESTONES.some((o) => o.year < m.year && m.year - o.year < 40);
      t.textContent = crowded ? '' : String(m.year);
      if (crowded) t.classList.add('is-mark');
      t.title = `${m.year}: ${m.label}`;
      t.setAttribute('aria-label', `Jump to ${m.year}, ${m.label}`);
      t.addEventListener('click', () => this.onYear(m.year));
      ticks.append(t);
    }
    this.caption = mk('p', 'pj-history__caption');
    this.caption.setAttribute('aria-live', 'polite');
    if (compact) {
      slider.disabled = true;
      ticks.inert = true;
    }
    el.append(head, slider, ticks, this.caption);
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
    parent.append(el);
  }

  set(year: number): void {
    const y = Math.floor(year);
    this.yearEl.textContent = y >= TODAY ? 'Today' : String(y);
    if (document.activeElement !== this.slider) this.slider.value = String(y);
    this.slider.setAttribute('aria-valuetext', String(y));
    this.caption.textContent = yearCaption(year);
  }

  show(): void {
    this.el.hidden = false;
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
