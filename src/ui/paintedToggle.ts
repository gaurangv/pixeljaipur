import './paintedToggle.css';

/**
 * Pixel | Painted switch: a two-button segmented control, the active mode highlighted. Picking the
 * other mode reloads the page with or without `painted=1` (the painted mode swaps materials and
 * locks the rotation at load, so a reload is the clean switch). Only created when a painted
 * pyramid was bundled.
 */
export class PaintedToggle {
  readonly el: HTMLDivElement;

  constructor(parent: HTMLElement, on: boolean) {
    const g = document.createElement('div');
    g.className = 'pj-painted-toggle';
    g.setAttribute('role', 'group');
    g.setAttribute('aria-label', 'Map style');
    const modes: { painted: boolean; label: string; title: string }[] = [
      { painted: false, label: 'Pixel', title: 'Live 3D pixel city (all rotations)' },
      { painted: true, label: 'Painted', title: 'AI-painted base map (north-west view only), live traffic on top' },
    ];
    for (const m of modes) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = m.label;
      b.title = m.title;
      const active = m.painted === on;
      b.setAttribute('aria-pressed', String(active));
      if (!active) {
        b.addEventListener('click', () => {
          const url = new URL(location.href);
          if (m.painted) url.searchParams.set('painted', '1');
          else url.searchParams.delete('painted');
          location.assign(url.toString());
        });
      }
      g.appendChild(b);
    }
    parent.appendChild(g);
    this.el = g;
  }
}
