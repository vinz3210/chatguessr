import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PAINTING_INSTRUCTIONS,
  DEFAULT_PAINTING_STYLES,
  enabledPaintingStyles,
  paintingPrompt,
  pickPaintingStyle,
  sanitizePaintingStyles,
  withNewDefaultStyles
} from './paintingStyles'

const style = (id: string, enabled = true, prompt = `${id} style`): PaintingStyle => ({
  id,
  label: id,
  prompt,
  enabled
})

describe('default painting styles', () => {
  it('have unique ids and are all ticked', () => {
    const ids = DEFAULT_PAINTING_STYLES.map((entry) => entry.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(DEFAULT_PAINTING_STYLES.every((entry) => entry.enabled)).toBe(true)
  })
})

describe('enabledPaintingStyles', () => {
  it('keeps the ticked styles that have a prompt', () => {
    const styles = [style('a'), style('b', false), style('c', true, '  ')]
    expect(enabledPaintingStyles(styles).map((entry) => entry.id)).toEqual(['a'])
  })

  it('uses every style when none is ticked, and the defaults when there are none', () => {
    expect(enabledPaintingStyles([style('a', false), style('b', false)])).toHaveLength(2)
    expect(enabledPaintingStyles([])).toBe(DEFAULT_PAINTING_STYLES)
  })
})

describe('pickPaintingStyle', () => {
  it("doesn't repeat the previous round's style when there is a choice", () => {
    const styles = [style('monet'), style('vermeer'), style('dali', false)]
    for (const random of [0, 0.5, 0.99]) {
      expect(pickPaintingStyle(styles, 'monet', () => random).id).toBe('vermeer')
    }
    expect(pickPaintingStyle([style('monet')], 'monet').id).toBe('monet')
  })
})

describe('paintingPrompt', () => {
  it('puts the style into the instructions', () => {
    expect(paintingPrompt({ prompt: ' a fresco ' }, 'Paint {style}, please.')).toBe(
      'Paint a fresco, please.'
    )
    expect(paintingPrompt({ prompt: 'a fresco' })).toContain(
      'Repaint this Street View photo as a fresco.'
    )
  })

  it('still sends the style when the instructions lost the placeholder', () => {
    expect(paintingPrompt({ prompt: 'a fresco' }, 'Keep the road.')).toBe(
      'Repaint this photo as a fresco.\n\nKeep the road.'
    )
    expect(paintingPrompt({ prompt: 'a fresco' }, '  ')).toBe(
      paintingPrompt({ prompt: 'a fresco' }, DEFAULT_PAINTING_INSTRUCTIONS)
    )
  })
})

describe('sanitizePaintingStyles', () => {
  it('drops broken and duplicate entries', () => {
    expect(sanitizePaintingStyles('nope')).toBeNull()
    expect(
      sanitizePaintingStyles([
        style('a'),
        { id: 'a', label: 'again', prompt: 'x' },
        { label: 'no id' },
        null,
        { id: 'b', label: 3, prompt: 'p' }
      ])
    ).toEqual([style('a'), { id: 'b', label: '', prompt: 'p', enabled: true }])
  })
})

describe('withNewDefaultStyles', () => {
  const defaults = [style('monet'), style('mosaic')]

  it('adds defaults that are new to the saved list', () => {
    const saved = [style('monet'), style('custom-1')]
    expect(withNewDefaultStyles(saved, ['monet'], defaults).map((s) => s.id)).toEqual([
      'monet',
      'custom-1',
      'mosaic'
    ])
  })

  it('keeps deleted defaults deleted and leaves an up-to-date list alone', () => {
    const saved = [style('custom-1')]
    expect(withNewDefaultStyles(saved, ['monet', 'mosaic'], defaults)).toBe(saved)
    expect(withNewDefaultStyles(saved, undefined, defaults)).toHaveLength(3)
  })
})
