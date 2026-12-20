/**
 * The default styles for AI Painting Mode; the streamer can edit, add and remove styles in the
 * style editor. `prompt` replaces {style} in the instructions. Artist styles stick to painters
 * whose work is in the public domain.
 */
const DEFAULT_STYLES: Omit<PaintingStyle, 'enabled'>[] = [
  {
    id: 'watercolor',
    label: 'Watercolor',
    prompt: 'a loose watercolor painting on textured paper, with soft washes and bleeding edges'
  },
  {
    id: 'oil',
    label: 'Oil painting',
    prompt: 'a classical oil painting on canvas, with visible brush strokes and rich colours'
  },
  {
    id: 'comic',
    label: 'Comic book',
    prompt: 'a comic book panel with bold black ink outlines, flat colours and halftone shading'
  },
  {
    id: 'ukiyo-e',
    label: 'Ukiyo-e woodblock',
    prompt: 'a Japanese ukiyo-e woodblock print with flat colour areas and fine carved outlines'
  },
  {
    id: 'pencil',
    label: 'Pencil sketch',
    prompt: 'a detailed graphite pencil sketch on white paper, with hatching for shadows'
  },
  {
    id: 'stained-glass',
    label: 'Stained glass',
    prompt: 'a stained glass window of coloured glass pieces joined by dark lead lines'
  },
  {
    id: 'pixel-art',
    label: 'Pixel art',
    prompt: 'a 16-bit retro video game scene in pixel art with a limited colour palette'
  },
  {
    id: 'crayon',
    label: "Child's crayon drawing",
    prompt: "a child's wax crayon drawing on paper, wobbly but recognisable"
  },
  {
    id: 'cross-stitch',
    label: 'Cross-stitch',
    prompt:
      'a cross-stitch embroidery, the whole scene stitched from scratch in coloured thread on visible woven fabric, every area made of small X-shaped stitches, no photographic detail or smooth gradients'
  },
  {
    id: 'claymation',
    label: 'Claymation',
    prompt:
      'a claymation film still, everything rebuilt from scratch as hand-sculpted plasticine models with soft rounded shapes and fingerprint marks, lit by soft studio light, no photographic detail'
  },
  {
    id: 'tapestry',
    label: 'Medieval tapestry',
    prompt:
      'a medieval woven tapestry like the Bayeux Tapestry, redrawn as flat stylised figures and buildings in a few earthy wool colours, coarse woven texture, no perspective depth or photographic detail'
  },
  {
    id: 'blueprint',
    label: 'Blueprint',
    prompt:
      'an architectural blueprint, the scene redrawn as thin white technical line drawings on deep blue paper with measurement lines and grid, no colour, shading or photographic detail'
  },
  {
    id: 'propaganda-poster',
    label: 'Soviet propaganda poster',
    prompt:
      'a 1930s Soviet constructivist propaganda poster, redrawn as bold flat shapes in red, black and cream with dramatic upward angles and strong diagonal composition, no photographic detail or text'
  },
  {
    id: 'etch-a-sketch',
    label: 'Etch A Sketch',
    prompt:
      "a drawing on a mechanical sketching toy's grey aluminium-powder screen in a red plastic frame, the whole scene drawn as one continuous thin dark grey line, no shading, fill or colour"
  },
  {
    id: 'mosaic',
    label: 'Mosaic',
    prompt:
      'an ancient Roman floor mosaic, the whole scene laid from scratch in small square stone and glass tiles with visible grout lines, limited earthy colours, no photographic detail or smooth gradients'
  },
  {
    id: 'monet',
    label: 'after Monet',
    prompt: 'an impressionist painting in the style of Claude Monet, with dabs of light and colour'
  },
  {
    id: 'seurat',
    label: 'after Seurat',
    prompt:
      'a pointillist painting in the style of Georges Seurat, built entirely from thousands of small, separate dots of pure colour, with no brush strokes or outlines'
  },
  {
    id: 'van-gogh',
    label: 'after Van Gogh',
    prompt:
      'a post-impressionist painting in the style of Vincent van Gogh, with thick swirling brush strokes'
  },
  {
    id: 'vermeer',
    label: 'after Vermeer',
    prompt:
      'a Dutch Golden Age painting in the style of Johannes Vermeer, with soft light and fine detail'
  },
  {
    id: 'dali',
    label: 'after Dalí',
    prompt:
      'a surrealist painting in the style of Salvador Dalí, dreamlike with softly melting forms'
  },
  {
    id: 'hokusai',
    label: 'after Hokusai',
    prompt: 'a print in the style of Katsushika Hokusai, with Prussian blue tones and crisp lines'
  },
  {
    id: 'klimt',
    label: 'after Klimt',
    prompt: 'a painting in the style of Gustav Klimt, with gold leaf and decorative mosaic patterns'
  },
  {
    id: 'hopper',
    label: 'after Hopper',
    prompt:
      'a painting in the style of Edward Hopper, with stark light, long shadows and quiet mood'
  },
  {
    id: 'turner',
    label: 'after Turner',
    prompt:
      'a romantic painting in the style of J. M. W. Turner, with luminous hazy light and atmosphere'
  },
  {
    id: 'munch',
    label: 'after Munch',
    prompt:
      'an expressionist painting in the style of Edvard Munch, with wavy lines and intense colour'
  },
  {
    id: 'bob-ross',
    label: 'after Bob Ross',
    prompt: 'a wet-on-wet landscape painting in the style of Bob Ross, with happy little trees'
  }
]

export const DEFAULT_PAINTING_STYLES: PaintingStyle[] = DEFAULT_STYLES.map((style) => ({
  ...style,
  enabled: true
}))

/** Sent with every painting; {style} is replaced with the style's prompt. */
export const DEFAULT_PAINTING_INSTRUCTIONS = `Repaint this Street View photo as {style}.

Commit fully to the style: simplify shapes, leave out photographic detail and fine texture (gravel, asphalt, leaves), and use the style's own colours and technique. Keep only the composition: the road, the main buildings and objects, the horizon and the sky stay where they are, and distinctive colours such as road markings and signs stay recognisable. Do not add text, signatures, frames or people.`

/** The styles a round can be painted in: the ticked ones, or all when none is ticked. */
export function enabledPaintingStyles(styles: readonly PaintingStyle[]): PaintingStyle[] {
  const usable = styles.filter((style) => style.prompt.trim())
  const enabled = usable.filter((style) => style.enabled)
  if (enabled.length > 0) return enabled
  return usable.length > 0 ? usable : DEFAULT_PAINTING_STYLES
}

/** A random style, avoiding the previous round's one when there is a choice. */
export function pickPaintingStyle(
  styles: readonly PaintingStyle[],
  previousId?: string,
  random: () => number = Math.random
): PaintingStyle {
  const enabled = enabledPaintingStyles(styles)
  const choices = enabled.length > 1 ? enabled.filter((style) => style.id !== previousId) : enabled
  return choices[Math.floor(random() * choices.length)]
}

export function paintingPrompt(
  style: Pick<PaintingStyle, 'prompt'>,
  instructions: string = DEFAULT_PAINTING_INSTRUCTIONS
): string {
  const template = instructions.trim() || DEFAULT_PAINTING_INSTRUCTIONS
  const stylePrompt = style.prompt.trim()
  // Without the placeholder the style still has to reach the model.
  return template.includes('{style}')
    ? template.replaceAll('{style}', stylePrompt)
    : `Repaint this photo as ${stylePrompt}.\n\n${template}`
}

/** Drops malformed entries from a saved or edited style list. */
export function sanitizePaintingStyles(value: unknown): PaintingStyle[] | null {
  if (!Array.isArray(value)) return null
  const seen = new Set<string>()
  const styles: PaintingStyle[] = []
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue
    const { id, label, prompt, enabled } = entry as Record<string, unknown>
    if (typeof id !== 'string' || !id || seen.has(id)) continue
    seen.add(id)
    styles.push({
      id,
      label: typeof label === 'string' ? label.slice(0, 80) : '',
      prompt: typeof prompt === 'string' ? prompt.slice(0, 2000) : '',
      enabled: enabled !== false
    })
  }
  return styles
}

/**
 * Adds default styles that came with an update to a saved style list. `knownIds` are the
 * defaults the streamer has already been offered, so a default they deleted stays deleted; when
 * it isn't known yet, every missing default counts as new.
 */
export function withNewDefaultStyles(
  saved: PaintingStyle[],
  knownIds: readonly string[] | undefined,
  defaults: readonly PaintingStyle[] = DEFAULT_PAINTING_STYLES
): PaintingStyle[] {
  const savedIds = new Set(saved.map((style) => style.id))
  const added = defaults.filter(
    (style) => !savedIds.has(style.id) && !(knownIds ?? []).includes(style.id)
  )
  return added.length > 0 ? [...saved, ...added.map((style) => ({ ...style }))] : saved
}
