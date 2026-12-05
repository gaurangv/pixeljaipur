/**
 * Prompts for generated audio. One SFX entry per RECORDINGS.name in src/audio/manifest.ts, plus the
 * time-of-day music cues. Kept out of src/ so the prompt text never ships in the app bundle.
 * Loops are one file (<name>.mp3); one-shots are `takes` files (<name>-1.mp3 ...).
 */

export interface SfxPrompt {
  name: string;
  prompt: string;
  /** Seconds per file (API max 30). */
  duration: number;
  loop: boolean;
  /** Files to generate (1 for loops). */
  takes: number;
  /** prompt_influence 0..1 (higher = more literal). */
  influence?: number;
}

const NOMUSIC = 'no music, no melody, no singing';

export const SFX: SfxPrompt[] = [
  {
    name: 'bazaar-crowd-evening',
    prompt: `Busy old-city bazaar in Jaipur, India at dusk: many people talking in Hindi and Rajasthani, shopkeepers calling out, footsteps, bicycle bells, distant scooters, ${NOMUSIC}, continuous seamless ambience`,
    duration: 30,
    loop: true,
    takes: 1,
  },
  {
    name: 'traffic-hum-india',
    prompt: `Steady Indian city street traffic ambience from a little distance: auto-rickshaw two-stroke engines, scooters and motorbikes passing, a few faint far-away horns, ${NOMUSIC}, continuous seamless background`,
    duration: 30,
    loop: true,
    takes: 1,
  },
  {
    name: 'auto-rickshaw-horn',
    prompt: 'Indian auto-rickshaw horn, short nasal rubber-bulb style beep, close, street background very quiet',
    duration: 2,
    loop: false,
    takes: 4,
    influence: 0.6,
  },
  {
    name: 'temple-bells-aarti',
    prompt: `Hindu temple evening aarti: small brass hand bell (ghanti) rung rapidly and steadily, a conch faintly at the start, light reverb of a stone temple, ${NOMUSIC}, no chanting`,
    duration: 8,
    loop: false,
    takes: 2,
  },
  {
    name: 'pigeons-cooing',
    prompt: `Many rock pigeons cooing softly on stone ledges of an old sandstone building, occasional wing flaps, gentle distant city murmur, ${NOMUSIC}, continuous seamless ambience`,
    duration: 30,
    loop: true,
    takes: 1,
  },
  {
    name: 'pigeons-takeoff',
    prompt: 'A flock of pigeons suddenly taking off together, loud flurry of wing flaps fading away, outdoors',
    duration: 3,
    loop: false,
    takes: 3,
    influence: 0.5,
  },
  {
    name: 'temple-bell-single',
    prompt: 'One strike of a large heavy brass temple bell (ghanta) hanging in a stone temple, clean strike and long shimmering decay, outdoors, nothing else',
    duration: 5,
    loop: false,
    takes: 3,
    influence: 0.6,
  },
  {
    name: 'chai-seller-call',
    prompt: 'An Indian street chai seller calling out "chai, garam chai" in a sing-song voice, a little distant, outdoor market background very quiet',
    duration: 3,
    loop: false,
    takes: 4,
  },
  {
    name: 'morning-birds-india',
    prompt: `Early morning birdsong in an Indian city: house sparrows chirping, mynas, a koel calling in the distance, parakeets now and then, quiet street, ${NOMUSIC}, continuous seamless ambience`,
    duration: 30,
    loop: true,
    takes: 1,
  },
  {
    name: 'crickets-night',
    prompt: `Warm dry night in Rajasthan: crickets chirping steadily, very faint distant city hum, ${NOMUSIC}, continuous seamless ambience`,
    duration: 30,
    loop: true,
    takes: 1,
  },
  {
    name: 'dog-barking-distant',
    prompt: 'A street dog barking a few times far away across rooftops at night, echoing slightly, quiet night background',
    duration: 3,
    loop: false,
    takes: 3,
  },
];

export interface MusicPrompt {
  name: string;
  prompt: string;
  lengthMs: number;
}

const MUSIC_BASE =
  'Original calm instrumental Indian classical-inspired ambient piece for a city map, soft and unobtrusive, slow tempo, no vocals, no percussion build-ups, gentle and loopable, ends where it began';

export const MUSIC: MusicPrompt[] = [
  { name: 'music-morning', prompt: `${MUSIC_BASE}. Early morning: santoor arpeggios over a tanpura drone, fresh and quiet, like a morning raga.`, lengthMs: 90_000 },
  { name: 'music-day', prompt: `${MUSIC_BASE}. Daytime: light sitar melody with soft hand-played tabla, warm and unhurried.`, lengthMs: 90_000 },
  { name: 'music-evening', prompt: `${MUSIC_BASE}. Evening: expressive sarangi over a tanpura drone with a gentle swing, golden-hour mood.`, lengthMs: 90_000 },
  { name: 'music-night', prompt: `${MUSIC_BASE}. Night: slow bansuri (bamboo flute) phrases over a low drone, spacious and sleepy.`, lengthMs: 90_000 },
];
