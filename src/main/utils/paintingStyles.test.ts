import { describe, expect, it } from 'vitest'
import { PAINTING_STYLES, enabledPaintingStyles, pickPaintingStyle } from './paintingStyles'

describe('painting styles', () => {
  it('have unique ids', () => {
    const ids = PAINTING_STYLES.map((style) => style.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('leave out switched-off styles', () => {
    const enabled = enabledPaintingStyles(['watercolor', 'comic'])
    expect(enabled.map((style) => style.id)).not.toContain('watercolor')
    expect(enabled).toHaveLength(PAINTING_STYLES.length - 2)
  })

  it('fall back to every style when all are switched off', () => {
    expect(enabledPaintingStyles(PAINTING_STYLES.map((style) => style.id))).toEqual(
      PAINTING_STYLES
    )
  })

  it("don't repeat the previous round's style when there is a choice", () => {
    const others = PAINTING_STYLES.filter((style) => !['monet', 'vermeer'].includes(style.id))
    const disabled = others.map((style) => style.id)
    for (const random of [0, 0.5, 0.99]) {
      expect(pickPaintingStyle(disabled, 'monet', () => random).id).toBe('vermeer')
    }
    // With a single style left, it is picked every round.
    expect(pickPaintingStyle([...disabled, 'vermeer'], 'monet').id).toBe('monet')
  })
})
