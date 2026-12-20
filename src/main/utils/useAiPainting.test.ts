import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' }, ipcMain: {}, shell: {} }))
vi.mock('./store', () => ({ store: { get: vi.fn() } }))
vi.mock('./useSettings', () => ({ settings: {} }))

const { paintingFileName } = await import('./useAiPainting')

describe('paintingFileName', () => {
  it('names the file by local time, style and location', () => {
    const painting = {
      image: new Uint8Array(),
      mediaType: 'image/png',
      styleId: 'vermeer',
      styleLabel: 'after Vermeer',
      model: 'test-model'
    }
    const name = paintingFileName(
      painting,
      { lat: 48.858370123, lng: -2.294481 },
      new Date(2026, 11, 6, 9, 3, 5)
    )
    expect(name).toBe('2026-12-06_09-03-05_vermeer_48.85837,-2.29448.png')
  })
})
