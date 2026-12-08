import type { Tour } from '../stories/tours';
import './stories.css';

/**
 * Stories toolbar (p4-stories), bottom centre: "Tours" (a small menu of tours), "History"
 * (toggles the year slider) and "Postcard" (export the view). Hidden in plain screenshots.
 */
export interface StoriesBarHandlers {
  startTour(id: string): void;
  toggleHistory(): void;
  postcard(): void;
  /** False in painted mode: the history recolour needs the 3D materials. */
  canHistory: boolean;
}

export class StoriesBar {
  readonly el: HTMLElement;
  private readonly menu: HTMLElement;
  private readonly toursBtn: HTMLButtonElement;
  readonly historyBtn: HTMLButtonElement | null;

  constructor(parent: HTMLElement, tours: Tour[], h: StoriesBarHandlers) {
    const el = (this.el = document.createElement('div'));
    el.className = 'pj-stories';
    el.setAttribute('role', 'toolbar');
    el.setAttribute('aria-label', 'Stories');
    const btn = (text: string, title: string, fn: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pj-stories__btn';
      b.textContent = text;
      b.title = title;
      b.addEventListener('click', fn);
      el.append(b);
      return b;
    };
    const menu = (this.menu = document.createElement('div'));
    menu.className = 'pj-stories__menu';
    menu.setAttribute('role', 'menu');
    menu.hidden = true;
    for (const t of tours) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'pj-stories__item';
      item.setAttribute('role', 'menuitem');
      const title = document.createElement('strong');
      title.textContent = t.title;
      const blurb = document.createElement('span');
      blurb.textContent = t.blurb;
      item.append(title, blurb);
      item.addEventListener('click', () => {
        this.closeMenu();
        h.startTour(t.id);
      });
      menu.append(item);
    }
    this.toursBtn = btn('Tours', 'Guided tours', () => (menu.hidden ? this.openMenu() : this.closeMenu()));
    this.toursBtn.setAttribute('aria-haspopup', 'menu');
    this.toursBtn.setAttribute('aria-expanded', 'false');
    // In the painted city History switches to the pixel city (the painting shows today only).
    this.historyBtn = btn('History', h.canHistory ? 'History slider: 1727 to today' : 'History slider: 1727 to today (switches to the pixel city; the painting shows today)', h.toggleHistory);
    btn('Postcard', 'Save this view as a postcard (PNG)', h.postcard);
    el.append(menu);
    menu.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        this.closeMenu();
        this.toursBtn.focus();
      }
    });
    document.addEventListener('pointerdown', (e) => {
      if (!menu.hidden && !el.contains(e.target as Node)) this.closeMenu();
    });
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
    parent.append(el);
  }

  private openMenu(): void {
    this.menu.hidden = false;
    this.toursBtn.setAttribute('aria-expanded', 'true');
    (this.menu.querySelector('button') as HTMLButtonElement | null)?.focus();
  }

  private closeMenu(): void {
    this.menu.hidden = true;
    this.toursBtn.setAttribute('aria-expanded', 'false');
  }

  setHistoryOn(on: boolean): void {
    this.historyBtn?.setAttribute('aria-pressed', String(on));
  }
}
