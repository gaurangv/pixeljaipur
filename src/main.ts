import { Group, Mesh, type Object3D, PCFShadowMap, PlaneGeometry, Scene, Vector3, WebGLRenderer } from 'three';
import landmarks from '../data/build/slice1.landmarks.json';
import placesData from '../data/build/slice1.places.json';
import sliceUrl from '../data/build/slice1.geojson?url';
import { Clock, parseIST, SHOT_DEFAULT, todayAtIST } from './core/clock';
import { EventBus } from './core/events';
import { registerSystems } from './core/register';
import { Systems, type WorldContext } from './core/systems';
import type { HawaMahalPlacement } from './landmarks/hawaMahal';
import { HILL_LANDMARKS, LANDMARKS } from './landmarks';
import { hillsData } from './hills/data';
import { buildLandmarks, type LandmarkPlacement } from './landmarks/registry';
import { cameraBasis, createCamera, normalizeRot, screenToRay, updateCamera, type ScreenView } from './render/camera';
import { setDitherCell, toon, toonDither } from './render/materials';
import { clampLevel, cssPerTexel as cssPerTexelFor, DEFAULT_LEVEL, FAR_LEVEL, levelFromHashZoom, mppForLevel, upscaleFor } from './render/zoomLevels';
import { PixelPass } from './render/pixelPass';
import { createPaintedLayer, hasPainting } from './paint/paintedLayer';
import type { PaintView } from './paint/paintMath';
import { paintStatics } from './paint/staticAsShadow';
import { PaintedToggle } from './ui/paintedToggle';
import { About } from './ui/about';
import { fingerAngle, prefersReducedMotion, twistSteps } from './ui/a11y';
import { ViewControls } from './ui/controls';
import { sheetById, sheetPxToScreen, OUTFIT_CLOTH, type SheetDef } from './paint/spriteSheets';
import { CLOTH, modelBoxes, PAINT, spriteModel } from './actors/render';
import { addLighting, setShadowExtent } from './sky/light';
import { InfoCard } from './ui/infoCard';
import { Pins } from './ui/pins';
import { Search, type SearchEntry } from './ui/search';
import { Minimap, type MinimapData } from './ui/minimap';
import type { Place } from './ui/places';
import { applyTheme } from './ui/theme';
import { formatHash, hashWriter, parseHash } from './ui/urlState';
// --- p4-amber: Amber island scene (?scene=amber); the island itself is lazy-loaded ---
import { AMBER_VIEW, parseScene } from './amber/params';
import { AMBER_PLACES } from './amber/places';
import { rideButton } from './amber/rideButton';
import { bounds, buildBase } from './world/base';
import { buildDressing } from './world/dressing';
import type { Pt } from './world/geometry';
import { buildFootprints, loadSlice } from './world/footprints';
import { ChunkManager, viewGroundRect, type ChunkDetail, type CityIndex } from './world/chunks';
import { withPoolSink } from './world/instancing';
import { InstancePools } from './world/pools';
import { MeshPools, withMeshSink } from './world/meshPools';
import { pickPlace } from './world/picking';
import { buildRoofs } from './world/roofs';
import { buildTrees, placeTrees } from './world/trees';
import { buildShopHouses, type ShopHouseSpec } from './world/shopHouse';
import { createStories, type StoriesSystem } from './stories'; // p4-stories
import type { FootprintCollection } from './world/footprints';

/**
 * View state comes from (highest first): query params, the #z/x/y/rot hash, then the default
 * view on Hawa Mahal. Query params keep screenshots deterministic:
 *   level   detail zoom level 0..6 (mpp 1.0 .. 0.11)           default 3 (0.33 m/texel)
 *   mpp     FIXED mode: metres per texel (used with zoom by scripts/shots.ts)
 *   zoom    FIXED mode: integer upscale (device px per texel)
 *   rot     snap rotation 0..3                                  default 0
 *   x, y    camera target in local metres (east, north)         default: in front of Hawa Mahal
 *   seed    world seed for procedural generation                default 1
 *   outline 0 = disable the 1 px depth outline
 *   card    open this place's info card (e.g. hawa-mahal); also #z/x/y/rot/<place>
 *   t       freeze world time, IST, e.g. 2026-01-14T18:45     default: today 08:00 (screenshots: 2026-01-14T07:50)
 *   shot    1 = render once, then set window.__pjReady          (for scripts/shots.ts)
 *   paint   1 = AI-paint control image (scripts/paint): no traffic/people/pins/UI/outline;
 *           shadows=0 also drops cast shadows; window.__pjPaint.view() switches colour/depth/edges
 *   painted 1 = AI-painted city as the base layer (src/paint), rot locked to 0; live actors,
 *           lights and sun shadows on top. paintsrc=controls (dev) shows our own control renders
 *           through the same path (alignment check). Disables itself when no pyramid was bundled.
 *           Moving vehicles, cows, people and pigeons become painted sprites when an atlas exists
 *           (src/paint/paintedActors.ts; dev: spritesrc=placeholder uses the unpainted control atlas).
 *   ui      1 = with shot=1: also build the launch UI (view buttons, About), for screenshots of it
 *   film    1 = video frames (scripts/video.ts): canvas only, live systems (traffic moves), no
 *           render loop; window.__pjFilm.step(dt, x, y) advances world + camera and renders.
 *           speed=<game s per real s> runs the clock (e.g. through dusk)
 *   scene   amber = the Amber Fort / Maota Lake island (src/amber), lazy-loaded; ride=play arrives by
 *           jeep, ride=0..1 freezes the ride (screenshots). The city #hash is left alone for "Back".
 *   sprites <sheet id> (with shot=1): one sprite sheet for scripts/paint/export_sprites.ts: plain
 *           ground, one model per heading at its cell centre (src/paint/spriteSheets.ts), rot 0
 */
const params = new URLSearchParams(location.search);
const num = (key: string) => {
  const v = Number(params.get(key));
  return params.has(key) && Number.isFinite(v) ? v : undefined;
};
/** p4-amber: `?scene=amber` builds the island instead of the city (src/amber/scene.ts). */
const sceneParams = parseScene(params);
const amberScene = sceneParams.scene === 'amber';

/*
 * Detail zoom (src/render/zoomLevels.ts): the wheel/pinch steps through levels that change
 * metres-per-texel, while each texel keeps a constant size on screen. `?mpp=`/`?zoom=` switch to
 * the old FIXED mode (integer upscale of a fixed mpp), which screenshots and tests rely on.
 */
const MAX_ZOOM = 16;
const fixedMode = (params.has('mpp') || params.has('zoom')) && !params.has('level');
const crisp = (() => {
  try {
    return localStorage.getItem('pj-crisp') === '1';
  } catch {
    return false;
  }
})();
const upscaleNow = (level: number) => upscaleFor(cssPerTexelFor(level, window.innerWidth, crisp), window.devicePixelRatio || 1);
const defaultZoom = DEFAULT_LEVEL; // hash `z` is now the level

// --- Whole-city mode (Phase 3): data/build/walled/ streamed in 256 m chunks. `?slice=slice1` = old single slice.
const cityIndex = (Object.values(import.meta.glob('../data/build/walled/index.json', { import: 'default', eager: true }))[0] ?? null) as CityIndex | null;
const cityPlaces = Object.values(import.meta.glob('../data/build/walled/places.json', { import: 'default', eager: true }))[0] as { places: unknown[] } | undefined;
const cityLandmarks = Object.values(import.meta.glob('../data/build/walled/landmarks.json', { import: 'default', eager: true }))[0] as typeof landmarks | undefined;
const chunkUrls: Record<string, string> = {};
for (const [path, url] of Object.entries(import.meta.glob('../data/build/walled/chunks/*.json', { query: '?url', import: 'default', eager: true }) as Record<string, string>)) {
  chunkUrls[path.slice(path.lastIndexOf('/') + 1, -5)] = url;
}
const cityMode = !!cityIndex && params.get('slice') !== 'slice1';
const minimapData = Object.values(import.meta.glob('../data/build/walled/minimap.json', { import: 'default', eager: true }))[0] as MinimapData | undefined;
let minimap: Minimap | null = null;

const landmarkPlacements = ((cityMode && cityLandmarks) || landmarks).landmarks as unknown as LandmarkPlacement[];
/** Beyond the walls (p4-hills, city mode): Nahargarh, its walls and Jal Mahal, outside the walled slice. */
const hills = cityMode && !amberScene ? hillsData : null; // the Amber island scene has its own ground
/** Landmark plots (outer rings): trees and other filler stay out. */
const reservedRings = landmarkPlacements.flatMap((l) => l.reserved ?? []);
const hawa = landmarkPlacements.find((l) => l.id === 'hawaMahal') as HawaMahalPlacement | undefined;
const defaultView = (() => {
  if (!hawa) return { zoom: defaultZoom, x: 0, y: 80, rot: 0 };
  // Stand in the street, 12 m in front of the facade; rot 0 looks north-west at it.
  const th = (hawa.facingDeg * Math.PI) / 180;
  return { zoom: defaultZoom, x: hawa.anchor[0] + 12 * Math.cos(th), y: hawa.anchor[1] + 12 * Math.sin(th), rot: 0 };
})();
// The island ignores (and never rewrites) the city hash, so "Back" returns to the city view.
const fromHash = amberScene ? {} : (parseHash(location.hash) ?? {});
const view = { ...(amberScene ? AMBER_VIEW : defaultView), ...fromHash };

const initialLevel = clampLevel(num('level') ?? (fromHash.zoom !== undefined ? levelFromHashZoom(fromHash.zoom) : amberScene ? AMBER_VIEW.zoom : DEFAULT_LEVEL));
const state = {
  level: initialLevel,
  mpp: fixedMode ? (num('mpp') ?? 0.33) : mppForLevel(initialLevel),
  zoom: fixedMode ? Math.min(MAX_ZOOM, Math.max(1, Math.round(num('zoom') ?? upscaleNow(initialLevel)))) : upscaleNow(initialLevel),
  rot: normalizeRot(num('rot') ?? view.rot),
  // three.js world: +x east, -z north
  target: new Vector3(num('x') ?? view.x, 0, -(num('y') ?? view.y)),
};
const shotMode = params.get('shot') === '1';
/** `?film=1`: deterministic video frames (scripts/video.ts). Not shot mode: actors move. */
const filmMode = params.get('film') === '1' && !shotMode;
/** prefers-reduced-motion: camera jumps instead of easing, no pigeon bursts on click. */
const reducedMotion = prefersReducedMotion();
/** `?sprites=<sheet>`: a sprite sheet control image (paint mode with an empty scene). */
const spriteSheet: SheetDef | null = shotMode ? (sheetById(params.get('sprites') ?? '') ?? null) : null;
const paintMode = params.get('paint') === '1' || !!spriteSheet;
if (spriteSheet) {
  // The camera target (0, 0) sits on the sheet centre, a texel corner; one texel = the sheet's mpp.
  Object.assign(state, { mpp: spriteSheet.mpp, zoom: 1, rot: 0 });
  state.target.set(0, 0, 0);
}
// Painted city (rot 0 only). Created before the first frame; a missing pyramid disables it.
const painted = params.get('painted') === '1' && !paintMode && !amberScene ? createPaintedLayer(params, () => (dirty = true), cityMode && cityIndex ? (cityIndex.boundary as [number, number][]) : null) : null;
if (painted) state.rot = 0;
/**
 * Painted mode renders at screen resolution: same ground per CSS px as the level, but 1 texel per
 * device px (2 on high-DPI screens) instead of the chunky 3 CSS px texel, so the painting (0.165 m/px)
 * isn't halved and then blown up. Fixed-mode shots (?mpp=&zoom=) keep their own values.
 */
function applyPaintedRes() {
  if (!painted || fixedMode) return;
  const up = state.zoom;
  const z = (window.devicePixelRatio || 1) > 1.5 ? 2 : 1;
  state.mpp = (mppForLevel(state.level) * z) / up;
  state.zoom = z;
}
applyPaintedRes();
// The painting draws its own outlines; the depth outline would double them (outline=1 forces it).
const outline = painted ? params.get('outline') === '1' : params.get('outline') !== '0' && !paintMode;
const seed = Math.round(num('seed') ?? 1);
const places = amberScene
  ? AMBER_PLACES
  : ([...((cityMode && cityPlaces) || placesData).places, ...(hills?.places ?? [])] as unknown as Place[]);
const placeById = new Map(places.map((p) => [p.id, p]));
const initialPlace = params.get('card') ?? fromHash.place ?? null;

// --- World time + Phase 2 systems (src/core). Time starts frozen at morning golden hour;
// the day-cycle system's UI can switch it to running/live. `?t=` and shot mode stay frozen.
const tParam = params.get('t');
const clock = new Clock((tParam && parseIST(tParam)) || (shotMode ? parseIST(SHOT_DEFAULT)! : todayAtIST(8)), 'fixed');
if (filmMode && (num('speed') ?? 0) > 0) {
  clock.speed = num('speed')!;
  clock.setMode('running');
}
const events = new EventBus();
const systems = new Systems(registerSystems().filter((s) => (!paintMode && !amberScene) || s.id === 'daycycle'));
let ctx: WorldContext | null = null;
let cityPools: InstancePools | undefined;

declare global {
  interface Window {
    __pjReady?: boolean;
    /** City mode: streamed chunk status (scripts/travel.ts reads it). */
    __pjCity?: () => { loaded: number; busy: boolean; buildMs: number[] };
    /** Render stats for the last frame (scripts/shots.ts reads these). */
    __pjStats?: { calls: number; triangles: number; ms: number; geometries: number };
    /** paint=1: switch the control-image view (0 colour, 1 packed depth, 2 edges) and re-render. */
    __pjPaint?: { view: (mode: 0 | 1 | 2) => void };
    /** film=1: advance the world by dt seconds, move the camera to (x, y) data metres, render. */
    __pjFilm?: { step: (dt: number, x?: number, y?: number) => Promise<void> };
  }
}

const canvas = document.querySelector<HTMLCanvasElement>('#scene')!;
const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: true, preserveDrawingBuffer: shotMode || filmMode });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFShadowMap;
renderer.info.autoReset = false;
const pixel = new PixelPass(renderer);
if (painted) {
  pixel.evenSize = true;
  pixel.underlay = painted.underlay;
}
const camera = createCamera();
// Ground one texel further up-screen is mpp / tan(30°) ≈ 1.73·mpp deeper; edges must jump more than that.
// Sprite sheets have no ground in the edge view, so smaller jumps (roof over body) count too.
const applyOutline = () => pixel.setOutline(outline, spriteSheet ? 0.15 : Math.max(0.6, 3 * state.mpp));
applyOutline();

const scene = new Scene();
// No scene background: empty texels stay transparent and the pixel pass paints the backdrop gradient.
renderer.setClearColor(0x000000, 0);
const soil = toonDither('soil', ['ground', 'groundDark', 'groundLight'], state.mpp);

/** Keep the camera over the diorama (set once the slice boundary is known). */
let panBounds: { x0: number; y0: number; x1: number; y1: number } | null = null;
function clampTarget(v: Vector3) {
  if (!panBounds) return;
  const pad = 20;
  v.x = Math.min(panBounds.x1 + pad, Math.max(panBounds.x0 - pad, v.x));
  const north = Math.min(panBounds.y1 + pad, Math.max(panBounds.y0 - pad, -v.z));
  v.z = -north;
}
const sun = addLighting(scene);
if (paintMode && (params.get('shadows') === '0' || spriteSheet)) sun.castShadow = false;
// The sun sits on a rig that follows the camera in 64 m steps, so the (static, refreshed-on-step)
// shadow map always covers the view wherever you are in the city.
const sunRig = new Group();
sunRig.name = 'sunRig';
scene.add(sunRig);
sunRig.add(sun);
sunRig.add(sun.target);
/** Shadow box half-size (m) and the rig step; both grow with the view when zoomed out. */
let shadowExtent = 360;
let shadowStep = 64;
function fitShadows(): void {
  const r = viewGroundRect(screenView());
  const ext = Math.max(360, Math.ceil(Math.hypot(r.x1 - r.x0, r.y1 - r.y0) / 2 / 64) * 64 + 64);
  if (ext === shadowExtent) return;
  shadowExtent = ext;
  shadowStep = Math.max(64, Math.round(ext / 6 / 64) * 64);
  setShadowExtent(sun, ext);
  sun.shadow.needsUpdate = true;
  renderer.shadowMap.needsUpdate = true;
}
function followShadows(): boolean {
  const cx = Math.round(state.target.x / shadowStep) * shadowStep;
  const cz = Math.round(state.target.z / shadowStep) * shadowStep;
  if (cx === sunRig.position.x && cz === sunRig.position.z) return false;
  sunRig.position.set(cx, 0, cz);
  sunRig.updateMatrixWorld(true);
  sun.shadow.needsUpdate = true;
  renderer.shadowMap.needsUpdate = true;
  return true;
}
let chunks: ChunkManager | null = null;

/** Static city roots (ground, chunks, pools, landmarks): painted mode swaps their materials. */
const staticRoots = new Set<Object3D>();
let staticsDirty = true;
function addStatic<T extends Object3D>(o: T): T {
  scene.add(o);
  staticRoots.add(o);
  staticsDirty = true;
  return o;
}
/** Painted mode: the view the painting is composited for (same rounding as snapToTexel). */
function paintView(): PaintView {
  const { right, up } = cameraBasis(state.rot);
  const rt = pixel.renderSize;
  return { cx: Math.round(state.target.dot(right) / state.mpp), cy: Math.round(state.target.dot(up) / state.mpp), mpp: state.mpp, w: rt.x, h: rt.y };
}
// The scene is static in Phase 1: render the shadow map once, not every frame.
renderer.shadowMap.autoUpdate = false;

// --- Overlay UI: pins + info card (HTML over the canvas; no draw calls) ---
applyTheme();
const overlay = document.createElement('div');
overlay.id = 'pj-overlay';
if (paintMode || filmMode) {
  // Control images / video frames: the canvas only (no pins, cards, credits, time control).
  const st = document.createElement('style');
  st.textContent = 'body > :not(#scene){display:none !important}';
  document.head.appendChild(st);
}
document.body.appendChild(overlay);
const card = new InfoCard(document.body, {
  live: !shotMode, // screenshots stay deterministic: blurb only, no network
  onClose: () => {
    pins.setActive(null);
    saveView();
  },
});
const pins = new Pins(overlay, places, (id, opener) => openPlace(id, opener));

const writeHash = hashWriter();
const saveView = () => {
  if (shotMode || amberScene) return;
  writeHash({ zoom: fixedMode ? state.zoom : state.level, x: state.target.x, y: -state.target.z, rot: state.rot, place: card.openId ?? undefined });
};

/** Ground points under the four screen corners (data coords), for the minimap footprint. */
function viewCorners(): [number, number][] {
  const w = window.innerWidth;
  const h = window.innerHeight;
  return ([[0, 0], [w, 0], [w, h], [0, h]] as const).map(([sx, sy]) => {
    const r = screenToRay(sx, sy, screenView());
    const k = -r.origin.y / r.dir.y;
    return [r.origin.x + r.dir.x * k, -(r.origin.z + r.dir.z * k)] as [number, number];
  });
}

function screenView(): ScreenView {
  return { target: state.target, rot: state.rot, mpp: state.mpp, size: pixel.size, zoom: state.zoom, dpr: window.devicePixelRatio || 1 };
}

/** Smoothly move the camera target (stays texel-snapped every frame, so it stays crisp). */
let ease: { from: Vector3; to: Vector3; t0: number; ms: number } | null = null;
function flyTo(x: number, y: number, ms = 400) {
  const to = new Vector3(x, 0, -y);
  clampTarget(to);
  if (shotMode || ms <= 0 || reducedMotion) {
    state.target.copy(to);
    invalidate();
    return;
  }
  ease = { from: state.target.clone(), to, t0: performance.now(), ms };
}

/** p4-stories: tour camera move. Level and rotation change at once, the target eases (ms 0 = cut). */
function goTo(v: { x: number; y: number; level?: number; rot?: number }, ms: number) {
  if (v.rot !== undefined && !painted) state.rot = normalizeRot(v.rot);
  if (v.level !== undefined && !fixedMode && clampLevel(v.level) !== state.level) {
    setLevel(v.level);
    resize();
  }
  ease = null;
  flyTo(v.x, v.y, ms);
  invalidate();
}

function openPlace(id: string, opener: HTMLElement | null = null, move = true) {
  const p = placeById.get(id);
  if (!p) return;
  card.open(p, opener ?? pins.button(id) ?? null);
  pins.setActive(id);
  if (move) {
    // Places up on the ridge (p4-hills: `lift` = their ground height) centre on the ground point
    // behind them along the view ray, so the place itself lands mid-screen.
    const lift = (p as Place & { lift?: number }).lift ?? 0;
    const f = cameraBasis(state.rot).forward;
    const k = lift / -f.y;
    flyTo(p.anchor[0] + f.x * k, p.anchor[1] - f.z * k);
  }
  saveView();
}

function resize() {
  pixel.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1, state.zoom);
  fitShadows();
}

function frame() {
  const t0 = performance.now();
  renderer.info.reset();
  if (chunks) chunks.setView(screenView());
  followShadows();
  const rt = pixel.renderSize;
  const snap = updateCamera(camera, state.target, state.rot, state.mpp, rt.x, rt.y);
  if (painted) {
    if (staticsDirty) {
      // Pools re-create their meshes when they grow, so re-check after every chunk load.
      for (const r of staticRoots) paintStatics(r, painted.uniforms);
      staticsDirty = false;
    }
    painted.update(paintView());
  }
  pixel.render(scene, camera, snap.remainderPx);
  pins.update(screenView());
  if (minimap) minimap.update(viewCorners(), places.map((p) => p.anchor));
  window.__pjStats = {
    calls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    geometries: renderer.info.memory.geometries,
    ms: performance.now() - t0,
  };
}

let dirty = true;
let lastT = 0;
function loop(t = 0) {
  const dt = lastT ? Math.min(0.1, (t - lastT) / 1000) : 0;
  lastT = t;
  if (ctx) {
    clock.tick(dt);
    systems.update(dt, clock.now(), ctx);
    if (clock.running || systems.animating()) dirty = true;
  }
  if (ease) {
    const k = Math.min(1, (performance.now() - ease.t0) / ease.ms);
    const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2; // easeInOutQuad
    state.target.lerpVectors(ease.from, ease.to, e);
    if (k >= 1) {
      ease = null;
      saveView();
    }
    dirty = true;
  }
  // Build streamed chunks within ~8 ms per frame (at least one), so a whole-city refill doesn't crawl.
  if (chunks && chunks.tick(Infinity, 8)) dirty = true;
  if (dirty) {
    frame();
    dirty = false;
  }
  requestAnimationFrame(loop);
}
const invalidate = () => {
  dirty = true;
  saveView();
};

/** Ground point (data coords) under a CSS position on the canvas, or null. */
function groundAt(cssX: number, cssY: number): Vector3 | null {
  const ray = screenToRay(cssX, cssY, screenView());
  if (ray.dir.y >= 0) return null;
  return ray.origin.clone().addScaledVector(ray.dir, -ray.origin.y / ray.dir.y);
}

/**
 * Zoom by `steps`. Detail mode moves through levels (mpp changes, texel size on screen doesn't);
 * fixed mode changes the integer upscale. The world point under (anchorX, anchorY) stays put.
 */
function zoomBy(steps: number, anchorX = window.innerWidth / 2, anchorY = window.innerHeight / 2) {
  const before = groundAt(anchorX, anchorY);
  if (fixedMode) {
    const next = Math.min(MAX_ZOOM, Math.max(1, Math.round(state.zoom + steps)));
    if (next === state.zoom) return;
    state.zoom = next;
  } else {
    const next = clampLevel(state.level + steps);
    if (next === state.level) return;
    setLevel(next);
  }
  resize();
  const after = groundAt(anchorX, anchorY);
  if (before && after) {
    state.target.add(before.sub(after));
    state.target.y = 0;
    clampTarget(state.target);
  }
  invalidate();
}

function setLevel(level: number) {
  state.level = clampLevel(level);
  state.mpp = mppForLevel(state.level);
  state.zoom = upscaleNow(state.level);
  applyPaintedRes();
  applyOutline();
  setDitherCell(state.mpp);
  chunks?.setDetail(chunkDetail());
}

/** Far out, chunks drop details smaller than a texel (fixed screenshot mode goes by mpp). */
function chunkDetail(): ChunkDetail {
  const far = fixedMode ? state.mpp >= mppForLevel(FAR_LEVEL) : state.level <= FAR_LEVEL;
  return far ? 'far' : 'full';
}

function setZoom(z: number) {
  zoomBy(Math.round(z) - (fixedMode ? state.zoom : state.level));
}

// --- Controls: drag to pan, wheel / pinch for integer zoom, Q/E to rotate ---
const pointers = new Map<number, { x: number; y: number }>();
let pinchStart: { dist: number; zoom: number; angle: number; rot: number } | null = null;
const pinchDist = () => {
  const [a, b] = [...pointers.values()];
  return Math.hypot(a.x - b.x, a.y - b.y);
};
const pinchAngle = () => {
  const [a, b] = [...pointers.values()];
  return fingerAngle(a, b);
};

let tap: { x: number; y: number; id: number } | null = null; // click vs drag detection
canvas.addEventListener('pointerdown', (e) => {
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  tap = pointers.size === 1 ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null;
  ease = null;
  canvas.setPointerCapture(e.pointerId);
  if (pointers.size === 2) pinchStart = { dist: pinchDist(), zoom: fixedMode ? state.zoom : state.level, angle: pinchAngle(), rot: state.rot };
});
const endPointer = (e: PointerEvent) => {
  if (e.type === 'pointerup' && tap && tap.id === e.pointerId && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 4) {
    const rect = canvas.getBoundingClientRect();
    const id = pickPlace(screenToRay(e.clientX - rect.left, e.clientY - rect.top, screenView()), places);
    if (id) openPlace(id, null, false);
    else card.close();
    // Let systems react to clicks on the city (e.g. pigeons take off).
    const ray = screenToRay(e.clientX - rect.left, e.clientY - rect.top, screenView());
    if (ray.dir.y < 0 && !reducedMotion) {
      const k = -ray.origin.y / ray.dir.y;
      events.emit('groundClick', { x: ray.origin.x + ray.dir.x * k, y: -(ray.origin.z + ray.dir.z * k) });
    }
  }
  tap = null;
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinchStart = null;
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('pointermove', (e) => {
  const prev = pointers.get(e.pointerId);
  if (!prev) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinchStart && pointers.size === 2) {
    // Zoom in whole steps: every 35% change in finger distance is one step.
    const steps = Math.round(Math.log(pinchDist() / pinchStart.dist) / Math.log(1.35));
    setZoom(pinchStart.zoom + steps);
    // Two-finger twist: one 90° snap rotation per 40° of turn (not in painted mode).
    const rot = normalizeRot(pinchStart.rot + twistSteps(pinchStart.angle, pinchAngle()));
    if (!painted && rot !== state.rot) {
      state.rot = rot;
      invalidate();
    }
    return;
  }
  if (pointers.size !== 1) return;
  const dpr = window.devicePixelRatio || 1;
  const metresPerCss = (dpr / state.zoom) * state.mpp;
  const { right, up } = cameraBasis(state.rot);
  const dx = (e.clientX - prev.x) * metresPerCss;
  const dy = (e.clientY - prev.y) * metresPerCss;
  // Move along the ground: screen-up maps to ground distance / sin(elevation) = 2x.
  const groundUp = new Vector3(up.x, 0, up.z).normalize();
  state.target.addScaledVector(right, -dx).addScaledVector(groundUp, dy * 2);
  state.target.y = 0;
  clampTarget(state.target);
  invalidate();
});
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    zoomBy(e.deltaY < 0 ? 1 : -1, e.clientX - rect.left, e.clientY - rect.top);
  },
  { passive: false },
);
function rotateBy(steps: number) {
  if (painted) return; // the painting exists at rot 0 only
  state.rot = normalizeRot(state.rot + steps);
  invalidate();
}
window.addEventListener('keydown', (e) => {
  // Typing in the search box must not move the city.
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
  if (e.key === '+' || e.key === '=') return zoomBy(1);
  if (e.key === '-' || e.key === '_') return zoomBy(-1);
  if (e.key === 'q' || e.key === 'Q') rotateBy(1);
  else if (e.key === 'e' || e.key === 'E') rotateBy(-1);
});
window.addEventListener('resize', () => {
  if (!fixedMode) state.zoom = upscaleNow(state.level);
  applyPaintedRes();
  resize();
  dirty = true;
});
window.addEventListener('hashchange', () => {
  const v = parseHash(location.hash);
  if (!v || amberScene) return;
  if (v.zoom !== undefined) {
    if (fixedMode) state.zoom = Math.min(MAX_ZOOM, Math.max(1, v.zoom));
    else setLevel(levelFromHashZoom(v.zoom));
  }
  if (v.rot !== undefined && !painted) state.rot = normalizeRot(v.rot);
  if (v.x !== undefined && v.y !== undefined) {
    state.target.set(v.x, 0, -v.y);
    clampTarget(state.target);
  }
  if (v.place && v.place !== card.openId) openPlace(v.place, null, false);
  resize();
  dirty = true;
});

/** Whole-city mode: diorama base + streamed chunks (instanced details go into shared pools). */
/** Chunk build times (ms), for npm run travel. */
const buildMs: number[] = [];

async function startCity(index: CityIndex) {
  addStatic(buildBase(index.boundary, soil));
  panBounds = bounds(index.boundary);
  if (hills) {
    // Pan out to the ridge and the lake (the hills box, less a margin at its edges).
    const [x0, y0, x1, y1] = hills.box;
    panBounds = { x0: Math.min(panBounds.x0, x0 + 300), y0: Math.min(panBounds.y0, y0), x1: Math.max(panBounds.x1, x1 - 300), y1: Math.max(panBounds.y1, y1 - 300) };
  }
  clampTarget(state.target);
  const pools = new InstancePools();
  addStatic(pools.group);
  cityPools = pools;
  const meshPools = new MeshPools();
  addStatic(meshPools.group);
  /** Pool owner per chunk AND detail, so a chunk rebuilt at the other detail never clashes. */
  const owner = (id: string, detail: ChunkDetail = 'full') => `${id}:${detail}`;
  const buildChunk = (id: string, data: FootprintCollection, detail: ChunkDetail) => {
    const o = owner(id, detail);
    return withPoolSink(
      (batches) => pools.add(o, batches),
      () => withMeshSink((key, mesh) => meshPools.add(o, key, mesh), () => {
        const g = new Group();
        g.name = `chunk:${id}:${detail}`;
        const far = detail === 'far';
        // Far out: ground, plain walls and trees only (details would be smaller than a texel).
        g.add(buildFootprints(data, { skip: far ? ['building', 'kerb'] : ['building'], mpp: state.mpp }));
        const houses = buildShopHouses(data, seed, { far });
        g.add(houses.group);
        if (!far) g.add(buildRoofs(houses.specs, seed));
        g.add(buildTrees(placeTrees(data, seed), seed));
        if (!far) g.add(buildDressing(houses.specs, data, seed));
        addStatic(g);
        return { group: g, specs: houses.specs, data, detail };
      }),
    );
  };
  chunks = new ChunkManager({
    index,
    urlFor: (id) => chunkUrls[id],
    build: (id, data, detail) => {
      data.properties = { ...(data.properties ?? {}), boundary: index.boundary, reserved: reservedRings };
      const t0 = performance.now();
      try {
        return buildChunk(id, data, detail);
      } finally {
        buildMs.push(performance.now() - t0);
      }
    },
    dispose: (id, built) => {
      scene.remove(built.group);
      staticRoots.delete(built.group);
      built.group.traverse((o) => (o as Mesh).geometry?.dispose());
      pools.remove(owner(id, built.detail));
      meshPools.remove(owner(id, built.detail));
    },
    onLoad: (id, built) => {
      systems.chunk(id, 'load', built);
      staticsDirty = true;
      sun.shadow.needsUpdate = true;
      renderer.shadowMap.needsUpdate = true;
    },
    onUnload: (id, built) => systems.chunk(id, 'unload', built),
  });
  chunks.setDetail(chunkDetail());
  if (shotMode || filmMode) await chunks.loadAll(screenView());
  else chunks.setView(screenView());
  // Hand-built landmarks: few and always loaded; instanced parts share the city pools.
  addStatic(buildLandmarks(landmarkPlacements, LANDMARKS, (owner, batches) => pools.add(owner, batches)));
  if (hills) addStatic(buildLandmarks(hills.landmarks, HILL_LANDMARKS, (owner, batches) => pools.add(owner, batches)));
}

/** p4-amber: the Amber island (lazy chunk). It lends main's camera, controls and day cycle. */
async function startAmberScene() {
  const { startAmber } = await import('./amber/scene');
  const system = startAmber(
    {
      target: state.target,
      overlay,
      shot: shotMode,
      reducedMotion,
      seed,
      addStatic,
      setBounds: (b) => {
        panBounds = b;
        clampTarget(state.target);
      },
      setLevel: (l) => {
        if (!fixedMode && l !== state.level) {
          setLevel(l);
          resize();
        }
        dirty = true;
      },
      flyTo,
      invalidate: () => (dirty = true),
    },
    sceneParams,
  );
  systems.add(system);
}

/** `?sprites=<sheet>`: plain ground and one model per heading, each ground point on its cell centre. */
let spriteGround: Mesh | null = null;
/** Rot-0 screen metres (x right, y up) to the ground point (data metres) that projects there. */
function toGround(sx: number, sy: number): [number, number] {
  const { right, up } = cameraBasis(0);
  const upGround = new Vector3(up.x, 0, up.z);
  const v = new Vector3().addScaledVector(right, sx).addScaledVector(upGround, sy / upGround.dot(up));
  return [v.x, -v.z];
}
function startSprites(sheet: SheetDef) {
  const ground = new Mesh(new PlaneGeometry(400, 400), toon('ground'));
  ground.rotation.x = -Math.PI / 2;
  ground.name = 'sprites:ground';
  scene.add(ground);
  spriteGround = ground;
  const at = sheet.cells.map((c) => {
    const [x, y] = toGround(...sheetPxToScreen(sheet, c.ax, c.ay));
    const th = (c.deg * Math.PI) / 180;
    return { x, y, hx: Math.cos(th), hy: Math.sin(th) };
  });
  const cloth = sheet.outfit ? OUTFIT_CLOTH[sheet.outfit] : CLOTH[0];
  const paint = sheet.kind === 'person' || sheet.kind === 'pigeon' || sheet.kind === 'kite' ? 'tyre' : PAINT[sheet.kind][sheet.paint]; // people, pigeons, kites: colours in the model
  scene.add(modelBoxes(spriteModel(sheet), paint, cloth, at, `sprites:${sheet.kind}`));
}

async function start() {
  resize();
  if (spriteSheet) {
    startSprites(spriteSheet);
    ctx = { scene, renderer, sun, slice: { type: 'FeatureCollection', features: [] }, specs: [], places: [], clock, events, screenView,
      invalidate: () => (dirty = true), refreshShadows: () => (dirty = true), setBackdrop: (top, bottom) => pixel.setBackdrop(top, bottom),
      overlay, params, seed, shot: true };
    await systems.init(ctx);
    systems.update(0, clock.now(), ctx);
    frame();
    // Colour with the ground; packed depth (-> mask) and edges without it.
    window.__pjPaint = {
      view: (mode) => {
        spriteGround!.visible = mode === 0;
        pixel.setView(mode);
        frame();
      },
    };
    window.__pjReady = true;
    return;
  }
  let slice: FootprintCollection = { type: 'FeatureCollection', features: [] };
  let specs: ShopHouseSpec[] = [];
  try {
    if (amberScene) {
      await startAmberScene();
      throw 'city'; // skip the city paths below
    }
    if (cityMode && cityIndex) {
      await startCity(cityIndex);
      throw 'city'; // skip the single-slice path below
    }
    slice = await loadSlice(sliceUrl);
    const boundary = (slice as unknown as { properties?: { boundary?: Pt[] } }).properties?.boundary;
    if (boundary) {
      addStatic(buildBase(boundary, soil));
      panBounds = bounds(boundary);
      clampTarget(state.target);
    }
    addStatic(buildFootprints(slice, { skip: ['building'], mpp: state.mpp }));
    const houses = buildShopHouses(slice, seed);
    specs = houses.specs;
    addStatic(houses.group);
    addStatic(buildRoofs(houses.specs, seed));
    addStatic(buildTrees(placeTrees({ ...slice, properties: { ...(slice.properties ?? {}), reserved: reservedRings } }, seed), seed));
    addStatic(buildDressing(houses.specs, slice, seed));
    addStatic(buildLandmarks(landmarkPlacements, LANDMARKS));
  } catch (err) {
    if (err !== 'city') console.error('[pixeljaipur] slice failed to load', err);
  }
  window.__pjCity = cityMode ? () => ({ loaded: chunks?.loadedIds.length ?? 0, busy: chunks?.busy ?? false, buildMs }) : undefined;
  if (!shotMode && !amberScene) {
    const entries: SearchEntry[] = [
      ...places.map((p) => ({ label: p.name, hint: p.nameHi ?? undefined, x: p.anchor[0], y: p.anchor[1], placeId: p.id })),
      ...((cityMode && cityIndex?.names) || []).map((n) => ({ label: n.name, hint: 'Street', x: n.at[0], y: n.at[1] })),
    ];
    new Search(document.body, entries, (e) => (e.placeId ? openPlace(e.placeId) : flyTo(e.x, e.y, 600)));
    if (cityMode && minimapData) minimap = new Minimap(document.body, minimapData, (x, y) => flyTo(x, y, 500));
  }
  if (initialPlace && placeById.has(initialPlace)) {
    // A shared link: open the card; only centre on the place if the link didn't set a view.
    openPlace(initialPlace, null, fromHash.zoom === undefined && !params.has('x'));
  }
  ctx = {
    scene,
    renderer,
    sun,
    slice,
    specs,
    places,
    clock,
    events,
    screenView,
    invalidate: () => (dirty = true),
    refreshShadows: () => {
      sun.shadow.needsUpdate = true;
      renderer.shadowMap.needsUpdate = true;
      dirty = true;
    },
    setBackdrop: (top, bottom) => pixel.setBackdrop(top, bottom),
    setPaintTint: painted ? (hex) => painted.setTint(hex) : undefined,
    paint: painted?.uniforms,
    overlay,
    params,
    seed,
    shot: shotMode,
    cityPools,
  };
  // --- p4-stories: tours, history slider, postcards (src/stories) ---
  let stories: StoriesSystem | null = null;
  if (!paintMode && !filmMode) {
    stories = createStories({
      goTo,
      view: () => ({ x: state.target.x, y: -state.target.z, level: state.level }),
      renderNow: () => frame(),
      canvas,
      openCardId: () => card.openId,
      reducedMotion,
      painted: !!painted,
      ui: !shotMode || params.get('ui') === '1',
    });
    systems.add(stories);
  }
  await systems.init(ctx);
  // Chunks built before the systems existed (screenshot mode loads them up front): replay.
  chunks?.forEachLoaded((id, built) => systems.chunk(id, 'load', built));
  staticsDirty = true;
  systems.update(0, clock.now(), ctx);
  if (painted && shotMode) await painted.ready(paintView());
  if (!shotMode && !paintMode && !amberScene && hasPainting()) new PaintedToggle(overlay, !!painted);
  // Launch UI (p4-launch): zoom/rotate buttons + About panel. `?shot=1&ui=1` builds it for screenshots.
  if ((!shotMode || params.get('ui') === '1') && !paintMode && !filmMode) {
    const nav = new ViewControls(overlay, { zoom: (s) => zoomBy(s), rotate: rotateBy, canRotate: !painted });
    const about = new About(document.body);
    nav.add(about.button);
    if (params.get('about') === '1') about.open();
    // p4-amber: "Ride to Amber" (the city hash rides along for the way back).
    if (!amberScene) rideButton(overlay, () => formatHash({ zoom: fixedMode ? state.zoom : state.level, x: state.target.x, y: -state.target.z, rot: state.rot }), reducedMotion);
  }
  sun.shadow.needsUpdate = true;
  renderer.shadowMap.needsUpdate = true;
  if (shotMode) {
    if (chunks) await chunks.loadAll(screenView()); // p4-stories: a tour deep link may have moved the camera
    frame();
    await stories?.shotReady(); // p4-stories: ?postcard=1
    if (paintMode) {
      window.__pjPaint = {
        view: (mode) => {
          pixel.setView(mode);
          frame();
        },
      };
    }
    window.__pjReady = true;
  } else if (filmMode) {
    window.__pjFilm = {
      step: async (dt, x, y) => {
        if (x !== undefined && y !== undefined) state.target.set(x, 0, -y);
        clock.tick(dt);
        systems.update(dt, clock.now(), ctx!);
        if (chunks) await chunks.loadAll(screenView());
        frame();
      },
    };
    frame();
    window.__pjReady = true;
  } else {
    loop();
  }
}

start();
