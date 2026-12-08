import './amber.css';
import { amberUrl } from './params';

/*
 * City side of the Amber island (p4-amber): a "Ride to Amber" button. It opens `?scene=amber`
 * with the current #z/x/y/rot hash riding along, so "Back" on the island returns here.
 * Reduced motion: no ride, an instant cut to the island.
 */
export function rideButton(parent: HTMLElement, currentHash: () => string, instant: boolean): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'pj-amber-btn pj-amber-ride';
  b.textContent = 'Ride to Amber ⛰';
  b.title = 'Take the jeep up Amer Road to Amber Fort and Maota Lake';
  b.setAttribute('aria-label', 'Ride to Amber Fort');
  b.addEventListener('pointerdown', (e) => e.stopPropagation());
  b.addEventListener('click', () => location.assign(amberUrl(location.href, currentHash(), instant)));
  parent.append(b);
  return b;
}
