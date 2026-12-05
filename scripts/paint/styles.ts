/** Prompt presets and model adapters for the AI-paint spike. */

const BASE =
  "Repaint this isometric aerial view of Jaipur's walled Pink City. Keep every building's exact outline, " +
  'position and height, every roof edge, and the street layout exactly as in the input image; do not add, ' +
  'move or remove buildings. Terracotta-pink lime-plaster facades with crisp white lime borders and motifs, ' +
  'carved jharokha balconies, small chhatri domes, flat roof terraces, sandstone, dusty streets, neem trees. ' +
  'Keep cream and white buildings cream and white. Soft warm morning daylight. No people, no vehicles, no text, no border.';

export interface Style {
  id: string;
  label: string;
  prompt: string;
}

export const STYLES: Style[] = [
  {
    id: 'gouache',
    label: 'Painterly gouache / watercolour',
    prompt: `${BASE} Style: hand-painted gouache and watercolour illustration, visible soft brush strokes, paper texture, gentle colour bleeding, like a painted isometric city map.`,
  },
  {
    id: 'illustration',
    label: 'Crisp illustration',
    prompt: `${BASE} Style: crisp clean vector-like isometric illustration, flat colours with subtle gradients, thin dark outlines, sharp detail, editorial map illustration.`,
  },
  {
    id: 'hdpixel',
    label: 'HD pixel art',
    prompt: `${BASE} Style: detailed high-resolution isometric pixel art, crisp hard pixel edges, limited palette, dithering, tiny hand-placed details, no anti-aliasing, like a large pixel-art city poster.`,
  },
];

export interface Model {
  id: string;
  slug: string;
  /** Estimated USD per 1024² image. */
  cost: number;
  /** Which control image it takes. */
  control: 'colour-noshadow' | 'depth';
  /** Style anchor: also pass this model's painting of `patch` as a reference image (seam test). */
  refFrom?: { slug: string; patch: string };
  input: (prompt: string, image: string, seed: number, ref?: string) => Record<string, unknown>;
}

export const MODELS: Model[] = [
  {
    id: 'fal-ai/flux-2/edit',
    slug: 'flux2',
    cost: 0.024,
    control: 'colour-noshadow',
    input: (prompt, image, seed) => ({
      prompt,
      image_urls: [image],
      image_size: { width: 1024, height: 1024 },
      seed,
      output_format: 'png',
    }),
  },
  {
    id: 'fal-ai/nano-banana/edit',
    slug: 'nanobanana',
    cost: 0.04,
    control: 'colour-noshadow',
    // Without a strong lead it returns a near-copy of the 3D render.
    input: (prompt, image, seed) => ({
      prompt: `Completely repaint the whole image as a finished hand-made artwork in the style described below; no part may keep the look of a 3D render or flat shading, but the layout must match the input exactly. ${prompt}`,
      image_urls: [image],
      aspect_ratio: '1:1',
      seed,
      output_format: 'png',
    }),
  },
  {
    id: 'fal-ai/flux-pro/kontext',
    slug: 'kontext',
    cost: 0.04,
    control: 'colour-noshadow',
    input: (prompt, image, seed) => ({
      prompt,
      image_url: image,
      aspect_ratio: '1:1',
      guidance_scale: 3.5,
      output_format: 'png',
      seed,
    }),
  },
  {
    // Round 2 seam test: tiles after t00 take flux2's t00 painting as a style reference.
    id: 'fal-ai/flux-2/edit',
    slug: 'flux2-anchor',
    cost: 0.036, // second input image adds ~1 MP of input
    control: 'colour-noshadow',
    refFrom: { slug: 'flux2', patch: 't00' },
    input: (prompt, image, seed, ref) => ({
      prompt: `Image 1 is the layout to repaint. Image 2 is a finished painting of the neighbouring area of the same city: match its colours, palette, paper texture, brushwork and lighting exactly, but take every shape and position only from image 1. ${prompt}`,
      image_urls: [image, ref],
      image_size: { width: 1024, height: 1024 },
      seed,
      output_format: 'png',
    }),
  },
];

/** Fixed seed per patch so reruns and styles are comparable; the seam-test tiles share one. */
export const SEEDS: Record<string, number> = { hawa: 1101, palace: 2202, gate: 3303, t00: 4404, t01: 4404, t10: 4404, t11: 4404 };
