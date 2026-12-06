import './paintedToggle.css';

/**
 * Painted-city toggle: a small overlay button that reloads the page with or without `painted=1`
 * (the painted mode swaps materials and locks the rotation at load, so a reload is the clean
 * switch). Only created when a painted pyramid was bundled.
 */
export class PaintedToggle {
  readonly el: HTMLButtonElement;

  constructor(parent: HTMLElement, on: boolean) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pj-painted-toggle';
    b.textContent = on ? 'Pixel city' : 'Painted city';
    b.title = on ? 'Back to the live 3D pixel city (all rotations)' : 'AI-painted base map (north-west view only), live traffic on top';
    b.setAttribute('aria-pressed', String(on));
    b.addEventListener('click', () => {
      const url = new URL(location.href);
      if (on) url.searchParams.delete('painted');
      else url.searchParams.set('painted', '1');
      location.assign(url.toString());
    });
    parent.appendChild(b);
    this.el = b;
  }
}
