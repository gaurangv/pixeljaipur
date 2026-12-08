import './stories.css';

/**
 * Postcard preview (p4-stories): a modal <dialog> showing the finished postcard canvas with
 * Download PNG and Close. Download goes through a blob: link (no server, no network).
 */
export class PostcardView {
  readonly dialog: HTMLDialogElement;
  private readonly frame: HTMLElement;
  private readonly download: HTMLButtonElement;
  private current: { canvas: HTMLCanvasElement; name: string } | null = null;

  constructor(parent: HTMLElement) {
    const d = (this.dialog = document.createElement('dialog'));
    d.className = 'pj-postcard';
    d.setAttribute('aria-label', 'Postcard');
    this.frame = document.createElement('div');
    this.frame.className = 'pj-postcard__frame';
    const row = document.createElement('div');
    row.className = 'pj-postcard__buttons';
    const dl = (this.download = document.createElement('button'));
    dl.type = 'button';
    dl.className = 'pj-stories__btn pj-postcard__download';
    dl.textContent = 'Download PNG';
    dl.addEventListener('click', () => this.save());
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'pj-stories__btn';
    close.textContent = 'Close';
    close.addEventListener('click', () => d.close());
    row.append(dl, close);
    d.append(this.frame, row);
    d.addEventListener('pointerdown', (e) => e.stopPropagation());
    parent.append(d);
  }

  /** Show a postcard. `modal` false = plain open (screenshots: no backdrop focus games). */
  show(canvas: HTMLCanvasElement, name: string, modal = true): void {
    this.current = { canvas, name };
    canvas.className = 'pj-postcard__img';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Postcard of the current view');
    this.frame.replaceChildren(canvas);
    if (this.dialog.open) return;
    if (modal && typeof this.dialog.showModal === 'function') this.dialog.showModal();
    else this.dialog.setAttribute('open', '');
    this.download.focus({ preventScroll: true });
  }

  private save(): void {
    const c = this.current;
    if (!c) return;
    c.canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = c.name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }, 'image/png');
  }
}
