import { Vector3 } from 'three';
import { worldToScreen, type ScreenView } from '../render/camera';
import type { Place } from './places';

/**
 * HTML map pins above each place. They are real buttons (Tab + Enter work) and add
 * no draw calls. Positions come from worldToScreen() after every rendered frame.
 */
export class Pins {
  private readonly buttons = new Map<string, HTMLButtonElement>();
  private readonly world = new Map<string, Vector3>();
  /** Ids, highest priority first: those win when labels overlap (zoomed out). */
  private readonly order: string[];
  private readonly size = new Map<string, { w: number; h: number }>();

  constructor(
    private readonly container: HTMLElement,
    places: Place[],
    onSelect: (id: string, opener: HTMLElement) => void,
  ) {
    for (const p of places) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pj-pin';
      b.dataset.place = p.id;
      b.textContent = p.name;
      b.setAttribute('aria-label', `${p.name}: open info card`);
      b.setAttribute('aria-controls', 'pj-card');
      b.addEventListener('click', () => onSelect(p.id, b));
      container.appendChild(b);
      this.buttons.set(p.id, b);
      this.world.set(p.id, new Vector3(p.anchor[0], p.height + 1.5, -p.anchor[1]));
    }
    this.order = [...places].sort((a, b) => (b.priority ?? 1) - (a.priority ?? 1)).map((p) => p.id);
  }

  update(view: ScreenView): void {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
    for (const id of this.order) {
      const b = this.buttons.get(id)!;
      const s = worldToScreen(this.world.get(id)!, view);
      let visible = s.x > -40 && s.x < w + 40 && s.y > 0 && s.y < h + 40;
      if (visible) {
        // Declutter: a label that would overlap a higher-priority one stays hidden.
        let sz = this.size.get(id);
        if (!sz) {
          b.hidden = false;
          sz = { w: b.offsetWidth, h: b.offsetHeight };
          if (sz.w) this.size.set(id, sz);
        }
        const r = { x0: s.x - sz.w / 2 - 2, y0: s.y - sz.h - 2, x1: s.x + sz.w / 2 + 2, y1: s.y + 2 };
        if (placed.some((q) => r.x0 < q.x1 && r.x1 > q.x0 && r.y0 < q.y1 && r.y1 > q.y0)) visible = false;
        else placed.push(r);
      }
      b.hidden = !visible;
      if (visible) b.style.transform = `translate(${Math.round(s.x)}px, ${Math.round(s.y)}px) translate(-50%, -100%)`;
    }
  }

  setActive(id: string | null): void {
    for (const [pid, b] of this.buttons) {
      const on = pid === id;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-expanded', String(on));
    }
  }

  button(id: string): HTMLButtonElement | undefined {
    return this.buttons.get(id);
  }
}
