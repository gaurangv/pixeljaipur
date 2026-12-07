import { LABELS, SHORT_LABELS, type WeatherState } from '../sky/weatherModel';
import './weatherChip.css';

/** Compass point the wind comes from. */
export function compass(deg: number): string {
  const pts = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return pts[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

/** "Dust haze · 4 m/s NE" */
export function chipText(s: WeatherState): string {
  return `${LABELS[s.kind]} · ${Math.round(s.wind)} m/s ${compass(s.windDirDeg)}`;
}

/**
 * Compact weather chip in the header row of the time-of-day panel (src/ui/timeControl.ts),
 * so the panel keeps its height (the sound buttons sit at a fixed offset above it). A pixel
 * icon and one word; the tooltip has wind and source. Clicking tries the other states
 * (live -> clear -> haze -> drizzle -> rain -> fog -> live). Falls back to its own corner box
 * if the time panel isn't there.
 */
export class WeatherChip {
  readonly el: HTMLButtonElement;
  private readonly text: HTMLElement;

  constructor(overlay: HTMLElement, onClick: () => void) {
    const el = (this.el = document.createElement('button'));
    el.type = 'button';
    el.className = 'pj-weather';
    const icon = document.createElement('span');
    icon.className = 'pj-weather__icon';
    icon.setAttribute('aria-hidden', 'true');
    this.text = document.createElement('span');
    this.text.className = 'pj-weather__text';
    el.append(icon, this.text);
    el.addEventListener('click', onClick);
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    const head = overlay.querySelector('.pj-time__head');
    const day = head?.querySelector('.pj-time__day');
    if (head && day) head.insertBefore(el, day);
    else {
      el.classList.add('pj-weather--alone');
      overlay.append(el);
    }
  }

  show(s: WeatherState, live: boolean, loading = false): void {
    this.el.dataset.kind = s.kind;
    this.el.dataset.live = String(live);
    this.text.textContent = loading ? '…' : SHORT_LABELS[s.kind];
    const src = live
      ? s.source === 'fallback'
        ? 'live weather unavailable, showing clear'
        : 'live Jaipur weather from Open-Meteo.com (CC BY 4.0)'
      : 'preset';
    const what = loading ? 'Weather loading' : chipText(s);
    this.el.title = `${what} (${src}). Click to try another.`;
    this.el.setAttribute('aria-label', `${what}, ${live ? 'live' : 'preset'}. Click to change the weather.`);
  }

  dispose(): void {
    this.el.remove();
  }
}
