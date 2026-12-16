/**
 * Styles for AI Painting Mode. `prompt` finishes the sentence "Repaint this photo as …".
 * Artist styles stick to painters whose work is in the public domain.
 */
export const PAINTING_STYLES: PaintingStyle[] = [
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
    id: 'monet',
    label: 'after Monet',
    prompt: 'an impressionist painting in the style of Claude Monet, with dabs of light and colour'
  },
  {
    id: 'seurat',
    label: 'after Seurat',
    prompt:
      'a pointillist painting in the style of Georges Seurat, made entirely of small dots of pure colour'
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
    id: 'picasso',
    label: 'after Picasso',
    prompt: 'an analytic cubist painting in the style of Pablo Picasso, broken into angular facets'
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

/** The styles a round can be painted in: all, minus the ones switched off in the settings. */
export function enabledPaintingStyles(disabledIds: readonly string[]): PaintingStyle[] {
  const enabled = PAINTING_STYLES.filter((style) => !disabledIds.includes(style.id))
  // With everything switched off there is nothing to pick from, so ignore the setting.
  return enabled.length > 0 ? enabled : PAINTING_STYLES
}

/** A random style, avoiding the previous round's one when there is a choice. */
export function pickPaintingStyle(
  disabledIds: readonly string[],
  previousId?: string,
  random: () => number = Math.random
): PaintingStyle {
  const enabled = enabledPaintingStyles(disabledIds)
  const choices = enabled.length > 1 ? enabled.filter((style) => style.id !== previousId) : enabled
  return choices[Math.floor(random() * choices.length)]
}

export function paintingPrompt(style: PaintingStyle): string {
  return `Repaint this Street View photo as ${style.prompt}.

Keep the exact same scene and framing. The road and its markings, vehicles, buildings, poles and wires, signs, vegetation, terrain and sky all stay where they are, with their colours. Do not crop or zoom. Do not add text, signatures, frames, people or objects that are not in the photo.`
}
