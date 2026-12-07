import { LABELS, type WeatherKind, type WeatherState } from '../sky/weatherModel';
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
 * Weather line inside the time-of-day panel (src/ui/timeControl.ts): a pixel icon, the state
 * and the wind. Clicking it tries the other states (live -> clear -> haze -> drizzle -> rain ->
 * fog -> live). Falls back to its own corner box if the time panel isn't there.
 */
export class WeatherChip {
  readonly el: HTMLButtonElement;
  private readonly icon: HTMLElement;
  private readonly text: HTMLElement;
  private readonly tag: HTMLElement;

  constructor(overlay: HTMLElement, onClick: () => void) {
    const el = (this.el = document.createElement('button'));
    el.type = 'button';
    el.className = 'pj-weather';
    this.icon = document.createElement('span');
    this.icon.className = 'pj-weather__icon';
    this.icon.setAttribute('aria-hidden', 'true');
    this.text = document.createElement('span');
    this.text.className = 'pj-weather__text';
    this.tag = document.createElement('span');
    this.tag.className = 'pj-weather__tag';
    el.append(this.icon, this.text, this.tag);
    el.addEventListener('click', onClick);
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    const panel = overlay.querySelector('.pj-time');
    if (panel) panel.append(el);
    else {
      el.classList.add('pj-weather--alone');
      overlay.append(el);
    }
  }

  show(s: WeatherState, live: boolean, loading = false): void {
    const kind: WeatherKind = s.kind;
    this.el.dataset.kind = kind;
    this.text.textContent = loading ? 'Weather…' : chipText(s);
    this.tag.textContent = live ? (s.source === 'fallback' ? 'offline' : 'live') : 'try';
    const src = live
      ? s.source === 'fallback'
        ? 'Live weather unavailable; showing clear.'
        : 'Live Jaipur weather from Open-Meteo.com (CC BY 4.0).'
      : 'Preset weather.';
    this.el.title = `${src} Click to try another.`;
    this.el.setAttribute('aria-label', `Weather: ${loading ? 'loading' : chipText(s)}${live ? ', live' : ''}. Click to change.`);
  }

  dispose(): void {
    this.el.remove();
  }
}
