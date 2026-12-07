import './launch.css';

/**
 * On-screen view buttons (p4-launch): rotate left/right, zoom in/out, and a slot for the About
 * button. Bottom-right on desktop (above the minimap), right edge on phones. Every button has an
 * aria-label and is at least 44 px on touch screens (launch.css). Keyboard users still have
 * Q / E / + / -; the buttons repeat those for touch and mouse.
 */
export interface ViewControlHandlers {
  zoom(steps: number): void;
  rotate(steps: number): void;
  /** False in painted mode (the painting exists at rot 0 only): rotate buttons are hidden. */
  canRotate: boolean;
}

export class ViewControls {
  readonly el: HTMLDivElement;

  constructor(parent: HTMLElement, h: ViewControlHandlers) {
    const el = (this.el = document.createElement('div'));
    el.className = 'pj-nav';
    el.setAttribute('role', 'toolbar');
    el.setAttribute('aria-label', 'View controls');
    el.setAttribute('aria-orientation', 'vertical');
    const mk = (glyph: string, label: string, key: string, fn: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pj-nav__btn';
      b.textContent = glyph;
      b.setAttribute('aria-label', label);
      b.title = `${label} (${key})`;
      b.addEventListener('click', fn);
      el.append(b);
      return b;
    };
    mk('+', 'Zoom in', '+', () => h.zoom(1));
    mk('−', 'Zoom out', '-', () => h.zoom(-1));
    if (h.canRotate) {
      mk('↺', 'Rotate view left', 'Q', () => h.rotate(1));
      mk('↻', 'Rotate view right', 'E', () => h.rotate(-1));
    }
    // Clicks and drags on the panel must not reach the canvas underneath.
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
    parent.append(el);
  }

  /** Append another button (the About button) to the same stack. */
  add(b: HTMLElement): void {
    this.el.append(b);
  }
}
