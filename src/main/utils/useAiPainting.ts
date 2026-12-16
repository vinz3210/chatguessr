import { ipcMain } from 'electron'
import { store } from './store'
import { settings } from './useSettings'
import { describeRequestError, paintPanorama } from './openRouter'
import { PAINTING_STYLES, pickPaintingStyle } from './paintingStyles'

// Each painting is a few hundred KB.
const MAX_CACHED_ROUNDS = 20
const RESOLUTIONS: PaintingResolution[] = ['1K', '1.5K', '2K']

/**
 * IPC for AI Painting Mode. The renderer captures the panorama; the OpenRouter API key (shared
 * with AI Description Mode) never leaves the main process.
 */
export default function useAiPainting(getLocation: () => Location_ | undefined) {
  // Keyed by round location, so a page reload mid-round shows the same painting without paying
  // for another one.
  const rounds = new Map<string, AiPainting>()
  // In flight per location, so a reload during the request doesn't start a second one.
  const pending = new Map<string, Promise<AiPaintingResult>>()
  let previousStyleId: string | undefined

  const locationKey = (location: LatLng) => `${location.lat},${location.lng}`

  const remember = (key: string, painting: AiPainting) => {
    rounds.delete(key)
    rounds.set(key, painting)
    if (rounds.size > MAX_CACHED_ROUNDS) rounds.delete(rounds.keys().next().value!)
  }

  const missingSetup = () => {
    if (!store.get('openRouterApiKey')) {
      return 'No OpenRouter API key set. Add one in Settings → Mode settings → Experimental → AI.'
    }
    if (!settings.aiPaintingModel.trim()) {
      return 'No image model set. Pick one in Settings → Mode settings → Experimental → AI.'
    }
    return null
  }

  async function paint(key: string | null, request: AiPaintingRequest): Promise<AiPaintingResult> {
    const style = pickPaintingStyle(settings.aiPaintingDisabledStyles, previousStyleId)
    previousStyleId = style.id
    const resolution = RESOLUTIONS.includes(settings.aiPaintingResolution)
      ? settings.aiPaintingResolution
      : '1K'
    try {
      const painting = await paintPanorama(
        store.get('openRouterApiKey')!,
        settings.aiPaintingModel.trim(),
        request.image,
        style,
        resolution
      )
      if (key) remember(key, painting)
      return { ok: true, painting }
    } catch (err) {
      // Log the message only: an axios error carries the Authorization header.
      const error = describeRequestError(err)
      console.error('[ai-painting] request failed:', error)
      return { ok: false, error }
    }
  }

  ipcMain.handle('ai-painting:list-styles', () => PAINTING_STYLES)

  ipcMain.handle('ai-painting:get-cached', () => {
    const location = getLocation()
    return location ? (rounds.get(locationKey(location)) ?? null) : null
  })

  ipcMain.handle(
    'ai-painting:paint',
    async (_event, request: AiPaintingRequest, force = false): Promise<AiPaintingResult> => {
      const problem = missingSetup()
      if (problem) return { ok: false, error: problem }

      // Read before awaiting: the round may be over by the time the model answers.
      const location = getLocation()
      const key = location ? locationKey(location) : null
      if (key && !force) {
        const cached = rounds.get(key)
        if (cached) return { ok: true, painting: cached }
        const running = pending.get(key)
        if (running) return running
      }

      const job = paint(key, request)
      if (key) pending.set(key, job)
      try {
        return await job
      } finally {
        if (key && pending.get(key) === job) pending.delete(key)
      }
    }
  )
}
