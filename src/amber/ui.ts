import './amber.css';

/*
 * Island overlay (p4-amber): "Back to the Pink City", a title chip, and a Skip button while
 * the jeep ride plays (Escape skips too). Plain buttons with labels; no draw calls.
 */
export class AmberUi {
  private readonly els: HTMLElement[] = [];
  private skipBtn: HTMLButtonElement | null = null;
  private title: HTMLElement;
  private readonly onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && this.skipBtn) this.h.skip();
  };

  constructor(
    private readonly parent: HTMLElement,
    private readonly h: { back(): void; skip(): void; riding: boolean },
  ) {
    const back = this.button('← Pink City', 'pj-amber-back', 'Back to the Pink City, where you left it', h.back);
    back.setAttribute('aria-label', 'Back to the Pink City');
    this.title = document.createElement('div');
    this.title.className = 'pj-amber-title';
    this.parent.append(this.title);
    this.els.push(this.title);
    if (h.riding) {
      this.setTitle('Amer Road', 'by jeep, 11 km north of the walled city');
      this.skipBtn = this.button('Skip ride ⏭', 'pj-amber-skip', 'Skip the jeep ride (Esc)', h.skip);
      window.addEventListener('keydown', this.onKey);
    } else this.setTitle('Amber Fort', 'and Maota Lake');
  }

  private setTitle(main: string, sub: string) {
    this.title.textContent = main;
    const s = document.createElement('small');
    s.textContent = sub;
    this.title.append(s);
  }

  private button(text: string, cls: string, title: string, fn: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `pj-amber-btn ${cls}`;
    b.textContent = text;
    b.title = title;
    b.addEventListener('click', fn);
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.parent.append(b);
    this.els.push(b);
    return b;
  }

  /** Ride over: drop the skip button, show the island title. */
  rideDone(): void {
    this.skipBtn?.remove();
    this.skipBtn = null;
    window.removeEventListener('keydown', this.onKey);
    this.setTitle('Amber Fort', 'and Maota Lake');
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey);
    for (const e of this.els) e.remove();
  }
}
