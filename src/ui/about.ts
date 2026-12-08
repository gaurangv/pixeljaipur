import { RECORDINGS } from '../audio/manifest';
import './launch.css';

/**
 * About panel (p4-launch): what PixelJaipur is, how it's built, controls, credits and sources.
 * A modal <dialog> (focus trap + Esc for free), opened by a small "i" button in the view-controls
 * stack. All text is set with textContent; links are static, open in a new tab.
 */

export const SITE_URL = 'https://gaurangv.github.io/pixeljaipur/';
export const REPO_URL = 'https://github.com/gaurangv/pixeljaipur';

type Part = string | { text: string; href: string };

/** Credits shown in the panel (and kept in step with public/assets/LICENSES.md). */
export function credits(): { what: string; parts: Part[] }[] {
  // Generated sound effects ship with the sound-assets branch; its manifest entries carry files.
  const recorded = RECORDINGS.some((r) => {
    const x = r as { file?: string; files?: readonly string[] };
    return !!x.file || !!x.files?.length;
  });
  return [
    {
      what: 'Map data',
      parts: ['© ', { text: 'OpenStreetMap contributors', href: 'https://www.openstreetmap.org/copyright' }, ', Open Database Licence (ODbL).'],
    },
    {
      what: 'Elevation',
      parts: [{ text: 'Terrain Tiles', href: 'https://registry.opendata.aws/terrain-tiles/' }, ' (AWS Open Data); SRTM courtesy of the U.S. Geological Survey.'],
    },
    {
      what: 'Weather',
      parts: [{ text: 'Open-Meteo.com', href: 'https://open-meteo.com/' }, ' (CC BY 4.0), fetched live.'],
    },
    {
      what: 'Buildings',
      parts: [
        { text: 'Overture Maps Foundation', href: 'https://docs.overturemaps.org/attribution/' },
        ' (ODbL), including Google Open Buildings (CC BY 4.0 / ODbL) and Microsoft Global ML Building Footprints (ODbL). Where both are empty, lots are generated from the street plan.',
      ],
    },
    {
      what: 'Place cards',
      parts: [
        'Text from ',
        { text: 'Wikipedia', href: 'https://en.wikipedia.org' },
        ' (CC BY-SA 4.0), photos from Wikimedia Commons (licence linked on each card), fetched live when a card opens.',
      ],
    },
    {
      what: 'Painted map',
      parts: [
        "Our own renders repainted tile by tile with Black Forest Labs' FLUX.2 [edit] model, run on ",
        { text: 'fal.ai', href: 'https://fal.ai' },
        '. Traffic, lights and shadows stay live on top.',
      ],
    },
    {
      what: 'Sound',
      parts: recorded
        ? ['Sound effects generated with ', { text: 'ElevenLabs', href: 'https://elevenlabs.io' }, ', mixed live in your browser with the Web Audio API. Sound is off until you turn it on.']
        : ['Synthesised live in your browser with the Web Audio API. Sound is off until you turn it on.'],
    },
    {
      what: 'Fonts',
      parts: ["None downloaded: the interface uses your system's monospace font (and Nirmala UI / Noto Sans Devanagari for Hindi names)."],
    },
    {
      what: 'Code',
      parts: [
        { text: 'three.js', href: 'https://threejs.org' },
        ' (MIT), ',
        { text: 'SunCalc', href: 'https://github.com/mourner/suncalc' },
        ' (BSD-2). PixelJaipur itself is MIT licensed: ',
        { text: 'source on GitHub', href: REPO_URL },
        '.',
      ],
    },
  ];
}

const HOW: string[] = [
  'Real 3D geometry, rendered through a 2:1 dimetric orthographic camera into a tiny image and scaled up with hard pixel edges, so lighting, shadows and the day cycle stay real while everything reads as pixel art.',
  'Streets and footprints come from open map data. Shop-houses are generated from each footprint with a fixed seed, so the same street looks the same on every visit. Hawa Mahal, the City Palace, Jantar Mantar, the temples, the walls and the gates are hand-built.',
  'The sun follows the real Jaipur sky (IST). Autos, rickshaws, cows and people move on lanes built from the road network, and the whole walled city streams in as 256 m chunks around your view.',
];

const CONTROLS: string[] = [
  'Drag (one finger) to pan. Wheel, pinch, + / - or the buttons to zoom.',
  'Q / E, a two-finger twist or the arrow buttons to rotate.',
  'Click a label or a landmark for its card. Every view has a shareable link.',
];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function link(text: string, href: string): HTMLAnchorElement {
  const a = el('a', undefined, text);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  return a;
}

export class About {
  readonly button: HTMLButtonElement;
  readonly dialog: HTMLDialogElement;

  constructor(dialogParent: HTMLElement = document.body) {
    const b = (this.button = el('button', 'pj-nav__btn pj-nav__about', 'i'));
    b.type = 'button';
    b.setAttribute('aria-label', 'About PixelJaipur: credits and sources');
    b.setAttribute('aria-haspopup', 'dialog');
    b.title = 'About and credits';
    b.addEventListener('click', () => this.open());

    const d = (this.dialog = el('dialog', 'pj-about'));
    d.setAttribute('aria-labelledby', 'pj-about-title');
    const close = el('button', 'pj-about__close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close About');
    close.addEventListener('click', () => this.close());

    const title = el('h2', 'pj-about__title', 'PixelJaipur');
    title.id = 'pj-about-title';
    const hi = el('p', 'pj-about__hi', 'गुलाबी नगरी · the Pink City in pixels');
    hi.lang = 'hi';
    const intro = el(
      'p',
      'pj-about__lead',
      "A living isometric pixel diorama of Jaipur's walled Pink City, founded in 1727 by Sawai Jai Singh II. Pan around Badi Chaupar and Hawa Mahal, scrub the time of day, and watch the bazaar light up at dusk.",
    );

    const section = (h: string) => {
      const s = el('section', 'pj-about__section');
      s.append(el('h3', 'pj-about__h', h));
      return s;
    };
    const how = section('How it is built');
    for (const t of HOW) how.append(el('p', undefined, t));

    const ctl = section('Controls');
    const ul = el('ul');
    for (const t of CONTROLS) ul.append(el('li', undefined, t));
    ctl.append(ul);

    const cr = section('Credits and sources');
    const dl = el('dl', 'pj-about__credits');
    for (const c of credits()) {
      const dd = el('dd');
      for (const p of c.parts) dd.append(typeof p === 'string' ? document.createTextNode(p) : link(p.text, p.href));
      dl.append(el('dt', undefined, c.what), dd);
    }
    cr.append(dl);

    const foot = el('p', 'pj-about__foot');
    foot.append(link('Source code', REPO_URL), document.createTextNode(' · '), link('Asset licences', `${REPO_URL}/blob/master/public/assets/LICENSES.md`), document.createTextNode(' · '), link('Report an issue', `${REPO_URL}/issues`));

    d.append(close, title, hi, intro, how, ctl, cr, foot);
    // Click on the backdrop (outside the panel box) closes it.
    d.addEventListener('click', (e) => {
      if (e.target === d) {
        const r = d.getBoundingClientRect();
        const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        if (!inside) this.close();
      }
    });
    d.addEventListener('close', () => this.button.focus());
    // Keys typed in the panel (Q/E/+/-) must not move the city behind it.
    d.addEventListener('keydown', (e) => e.stopPropagation());
    dialogParent.append(d);
  }

  get isOpen(): boolean {
    return this.dialog.open;
  }

  open(): void {
    if (this.dialog.open) return;
    if (typeof this.dialog.showModal === 'function') this.dialog.showModal();
    else this.dialog.setAttribute('open', '');
    this.dialog.scrollTop = 0;
  }

  close(): void {
    if (typeof this.dialog.close === 'function') this.dialog.close();
    else this.dialog.removeAttribute('open');
  }
}
