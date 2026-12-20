import { randomUUID } from 'node:crypto'
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, BrowserWindow, ipcMain, shell } from 'electron'
import openPaintingStylesWindow from '../PaintingStylesWindow'
import { store } from './store'
import { settings } from './useSettings'
import { describeRequestError, paintPanorama, refineStylePrompt } from './openRouter'
import { DEFAULT_PAINTING_EXAMPLES } from './paintingExamples'
import { deleteTestsForExample, readTests, saveTest, stylesWithTests } from './paintingTests'
import {
  DEFAULT_PAINTING_INSTRUCTIONS,
  DEFAULT_PAINTING_STYLES,
  pickPaintingStyle,
  sanitizePaintingStyles,
  withNewDefaultStyles
} from './paintingStyles'

// Each painting is a few hundred KB.
const MAX_CACHED_ROUNDS = 20
const RESOLUTIONS: PaintingResolution[] = ['1K', '1.5K', '2K']

// Capturing an example loads a whole panorama in the GeoGuessr window.
const EXAMPLE_CAPTURE_TIMEOUT_MS = 60_000
const MAX_INSTRUCTIONS_CHARS = 4000

export const paintingsDir = () => join(app.getPath('pictures'), 'ChatGuessr Paintings')
const examplesDir = () => join(app.getPath('userData'), 'painting-examples')
const examplePath = (index: number) => join(examplesDir(), `example-${index + 1}.jpg`)
// Marks an example whose picture the streamer chose, so the shipped test paintings (made from the
// default spots) don't show for it.
const customMarkerPath = (index: number) => join(examplesDir(), `example-${index + 1}.custom`)
const testsDir = () => join(app.getPath('userData'), 'painting-tests')
// Test paintings of the default styles on the default spots, shipped with the app
// (assets/painting-tests, copied to resources/ when packaged).
const shippedDir = (name: string) =>
  app.isPackaged ? join(process.resourcesPath, name) : join(app.getAppPath(), 'assets', name)
const bundledTestsDir = () => shippedDir('painting-tests')
// The default spots' pictures, shipped so the shipped tests have something to compare against.
const bundledExamplePath = (index: number) =>
  join(shippedDir('painting-examples'), `example-${index + 1}.jpg`)

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false
  )

/** Per example: whether it shows the default spot, for which shipped test paintings apply. */
async function examplesShowingDefaults(): Promise<boolean[]> {
  return Promise.all(
    DEFAULT_PAINTING_EXAMPLES.map(async (_example, index) =>
      (await exists(examplePath(index)))
        ? !(await exists(customMarkerPath(index)))
        : exists(bundledExamplePath(index))
    )
  )
}

function loadStyleSet(): PaintingStyleSet {
  const saved = sanitizePaintingStyles(store.get('paintingStyles'))
  let styles = DEFAULT_PAINTING_STYLES
  if (saved) {
    // Defaults added by an update join a saved list once; deleting one keeps it deleted.
    styles = withNewDefaultStyles(saved, store.get('paintingKnownDefaultStyles'))
    if (styles !== saved) store.set('paintingStyles', styles)
    store.set(
      'paintingKnownDefaultStyles',
      DEFAULT_PAINTING_STYLES.map((style) => style.id)
    )
  }
  const instructions = store.get('paintingInstructions')
  return {
    styles,
    instructions: typeof instructions === 'string' ? instructions : DEFAULT_PAINTING_INSTRUCTIONS
  }
}

const JPEG_DATA_URL = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/

async function readExamples(): Promise<PaintingExample[]> {
  return Promise.all(
    DEFAULT_PAINTING_EXAMPLES.map(async (example, index) => {
      // The streamer's own picture, else the shipped one of the default spot.
      const bytes = await readFile(examplePath(index)).catch(() =>
        readFile(bundledExamplePath(index)).catch(() => null)
      )
      const image = bytes ? `data:image/jpeg;base64,${bytes.toString('base64')}` : null
      return { label: example.label, image }
    })
  )
}

async function writeExample(index: number, image: unknown, custom: boolean) {
  const match = typeof image === 'string' ? JPEG_DATA_URL.exec(image) : null
  if (!match || !Number.isInteger(index) || !DEFAULT_PAINTING_EXAMPLES[index]) {
    throw new Error('That image could not be used.')
  }
  await mkdir(examplesDir(), { recursive: true })
  await writeFile(examplePath(index), Buffer.from(match[1], 'base64'))
  if (custom) await writeFile(customMarkerPath(index), '')
  else await rm(customMarkerPath(index), { force: true })
  // Saved tests were painted from the old picture.
  await deleteTestsForExample(testsDir(), index)
}

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp'
}

/** e.g. `2026-12-16_21-23-05_vermeer_48.85837,2.29448.jpg`, in local time. */
export function paintingFileName(painting: AiPainting, location: LatLng, date = new Date()) {
  const pad = (value: number) => String(value).padStart(2, '0')
  const stamp =
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_` +
    `${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`
  const place = `${location.lat.toFixed(5)},${location.lng.toFixed(5)}`
  const extension = EXTENSIONS[painting.mediaType] ?? 'jpg'
  return `${stamp}_${painting.styleId}_${place}.${extension}`
}

async function savePainting(painting: AiPainting, location: LatLng) {
  try {
    const dir = paintingsDir()
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, paintingFileName(painting, location)), painting.image)
  } catch (err) {
    // Saving is a bonus; the round goes on without it.
    console.error('[ai-painting] could not save painting:', err)
  }
}

/**
 * IPC for AI Painting Mode. The renderer captures the panorama; the OpenRouter API key (shared
 * with AI Description Mode) never leaves the main process.
 */
export default function useAiPainting(getMainWindow: () => BrowserWindow | null) {
  // Keyed by round location, so a page reload mid-round shows the same painting without paying
  // for another one.
  const rounds = new Map<string, AiPainting>()
  // In flight per location, so a reload during the request doesn't start a second one.
  const pending = new Map<string, Promise<AiPaintingResult>>()
  let previousStyleId: string | undefined

  const requestKey = (location: unknown) => {
    const { lat, lng } = (location ?? {}) as Partial<LatLng>
    return Number.isFinite(lat) && Number.isFinite(lng) ? `${lat},${lng}` : null
  }

  const remember = (key: string, painting: AiPainting) => {
    rounds.delete(key)
    rounds.set(key, painting)
    if (rounds.size > MAX_CACHED_ROUNDS) rounds.delete(rounds.keys().next().value!)
  }

  const resolution = () =>
    RESOLUTIONS.includes(settings.aiPaintingResolution) ? settings.aiPaintingResolution : '1K'

  const missingSetup = () => {
    if (!store.get('openRouterApiKey')) {
      return 'No OpenRouter API key set. Add one in Settings → Mode settings → Experimental → AI.'
    }
    if (!settings.aiPaintingModel.trim()) {
      return 'No image model set. Pick one in Settings → Mode settings → Experimental → AI.'
    }
    return null
  }

  async function paint(key: string, request: AiPaintingRequest): Promise<AiPaintingResult> {
    const { styles, instructions } = loadStyleSet()
    const style = pickPaintingStyle(styles, previousStyleId)
    previousStyleId = style.id
    try {
      const painting = await paintPanorama(
        store.get('openRouterApiKey')!,
        settings.aiPaintingModel.trim(),
        request.image,
        style,
        resolution(),
        instructions
      )
      remember(key, painting)
      if (settings.aiPaintingSaveToDisk) void savePainting(painting, request.location)
      return { ok: true, painting }
    } catch (err) {
      // Log the message only: an axios error carries the Authorization header.
      const error = describeRequestError(err)
      console.error('[ai-painting] request failed:', error)
      return { ok: false, error }
    }
  }

  // Style editor.
  ipcMain.handle('painting-styles:open-editor', () => openPaintingStylesWindow())

  ipcMain.handle('painting-styles:get', () => loadStyleSet())

  ipcMain.handle('painting-styles:save', (_event, set: PaintingStyleSet): PaintingStyleSet => {
    const styles = sanitizePaintingStyles(set?.styles)
    if (styles) store.set('paintingStyles', styles)
    if (typeof set?.instructions === 'string') {
      store.set('paintingInstructions', set.instructions.slice(0, MAX_INSTRUCTIONS_CHARS))
    }
    return loadStyleSet()
  })

  ipcMain.handle(
    'painting-styles:refine',
    async (_event, idea: { label: string; prompt: string }): Promise<RefinedStyleResult> => {
      const apiKey = store.get('openRouterApiKey')
      if (!apiKey) return { ok: false, error: 'No OpenRouter API key set.' }
      const label = String(idea?.label ?? '').slice(0, 80)
      const prompt = String(idea?.prompt ?? '').slice(0, 2000)
      if (!label.trim() && !prompt.trim()) {
        return { ok: false, error: 'Type a name or an idea first.' }
      }
      // A text model is enough here; the AI description model is already set up.
      const model = settings.aiDescriptionModel.trim() || 'google/gemini-3.8-flash'
      try {
        return { ok: true, style: await refineStylePrompt(apiKey, model, { label, prompt }) }
      } catch (err) {
        const error = describeRequestError(err)
        console.error('[ai-painting] refining a style failed:', error)
        return { ok: false, error }
      }
    }
  )

  ipcMain.handle('painting-styles:default-instructions', () => DEFAULT_PAINTING_INSTRUCTIONS)

  ipcMain.handle('painting-styles:reset', (): PaintingStyleSet => {
    store.delete('paintingStyles')
    store.delete('paintingInstructions')
    store.delete('paintingKnownDefaultStyles')
    return loadStyleSet()
  })

  ipcMain.handle('painting-examples:list', () => readExamples())

  ipcMain.handle('painting-examples:set', async (_event, index: number, image: string) => {
    await writeExample(index, image, true)
    return readExamples()
  })

  // Examples are captured in the GeoGuessr window, where Google's Street View is loaded.
  const captures = new Map<string, (result: PaintingExampleCapture) => void>()
  ipcMain.on('painting-examples:captured', (_event, id: string, result: PaintingExampleCapture) => {
    captures.get(id)?.(result)
  })
  const captureInMainWindow = (location: PaintingExampleLocation) =>
    new Promise<PaintingExampleCapture>((resolve) => {
      const win = getMainWindow()
      if (!win || win.isDestroyed()) {
        resolve({ ok: false, error: 'The ChatGuessr window is closed.' })
        return
      }
      const id = randomUUID()
      const timer = setTimeout(
        () => finish({ ok: false, error: 'Street View took too long to load.' }),
        EXAMPLE_CAPTURE_TIMEOUT_MS
      )
      const finish = (result: PaintingExampleCapture) => {
        clearTimeout(timer)
        captures.delete(id)
        resolve(result)
      }
      captures.set(id, finish)
      win.webContents.send('painting-examples:capture', id, location)
    })

  ipcMain.handle('painting-examples:capture-defaults', async () => {
    const errors: string[] = []
    // One at a time: each loads a full panorama in the game window.
    for (const [index, location] of DEFAULT_PAINTING_EXAMPLES.entries()) {
      const result = await captureInMainWindow(location)
      if (result.ok) {
        await writeExample(index, result.image, false)
      } else {
        errors.push(`${location.label}: ${result.error}`)
      }
    }
    return { examples: await readExamples(), errors }
  })

  ipcMain.handle(
    'painting-examples:test',
    async (
      _event,
      index: number,
      style: Pick<PaintingStyle, 'id' | 'prompt'>,
      instructions: string
    ): Promise<PaintingTestResult> => {
      const problem = missingSetup()
      if (problem) return { ok: false, error: problem }
      if (!style?.prompt?.trim()) return { ok: false, error: 'The style has no prompt.' }
      const example = (await readExamples())[index]
      if (!example?.image) return { ok: false, error: 'No picture for this example yet.' }

      const started = Date.now()
      try {
        const painting = await paintPanorama(
          store.get('openRouterApiKey')!,
          settings.aiPaintingModel.trim(),
          example.image,
          { id: 'test', label: 'Test', prompt: style.prompt, enabled: true },
          resolution(),
          typeof instructions === 'string' ? instructions : undefined
        )
        const meta = {
          prompt: style.prompt,
          instructions: typeof instructions === 'string' ? instructions : '',
          seconds: (Date.now() - started) / 1000,
          cost: painting.cost,
          mediaType: painting.mediaType,
          createdAt: new Date().toISOString()
        }
        // Kept so the result can be looked at again later without paying for it.
        await saveTest(testsDir(), String(style.id), index, painting.image, meta).catch((err) =>
          console.error('[ai-painting] could not save test:', err)
        )
        const image = `data:${painting.mediaType};base64,${Buffer.from(painting.image).toString('base64')}`
        return { ok: true, test: { ...meta, image, bundled: false } }
      } catch (err) {
        const error = describeRequestError(err)
        console.error('[ai-painting] test failed:', error)
        return { ok: false, error }
      }
    }
  )

  ipcMain.handle('painting-tests:get', async (_event, styleId: string) =>
    readTests(testsDir(), bundledTestsDir(), String(styleId), await examplesShowingDefaults())
  )

  ipcMain.handle('painting-tests:styles', () => stylesWithTests([testsDir(), bundledTestsDir()]))

  ipcMain.handle('ai-painting:open-folder', async () => {
    await mkdir(paintingsDir(), { recursive: true })
    return shell.openPath(paintingsDir())
  })

  ipcMain.handle('ai-painting:get-cached', (_event, location: unknown) => {
    const key = requestKey(location)
    return key ? (rounds.get(key) ?? null) : null
  })

  ipcMain.handle(
    'ai-painting:paint',
    async (_event, request: AiPaintingRequest, force = false): Promise<AiPaintingResult> => {
      const problem = missingSetup()
      if (problem) return { ok: false, error: problem }

      // Cache under the round the image was captured in, as the renderer saw it. The game's
      // current location can already be the next round's by the time this request arrives.
      const key = requestKey(request.location)
      if (!key) return { ok: false, error: 'The round has no location yet. Try again.' }
      if (!force) {
        const cached = rounds.get(key)
        if (cached) return { ok: true, painting: cached }
        const running = pending.get(key)
        if (running) return running
      }

      const job = paint(key, request)
      pending.set(key, job)
      try {
        return await job
      } finally {
        if (pending.get(key) === job) pending.delete(key)
      }
    }
  )
}
