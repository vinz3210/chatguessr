<template>
  <Teleport v-if="enabled && panoramaRoot" :to="panoramaRoot">
    <div class="cg-ai-painting" aria-live="polite">
      <!-- A canvas rather than an <img>: drawing a bitmap isn't subject to the page's CSP. -->
      <canvas v-show="status === 'done'" ref="canvas" class="cg-ai-painting__canvas" />

      <p v-if="status === 'done' && styleLabel" class="cg-ai-painting__caption">
        🎨 {{ styleLabel }}
      </p>

      <div v-if="status === 'error'" class="cg-ai-painting__card cg-ai-painting__error">
        <p>{{ error }}</p>
        <button class="btn bg-primary" @click="paintRound(true)">Try again</button>
      </div>
      <p v-else-if="status !== 'done'" class="cg-ai-painting__card cg-ai-painting__pending">
        {{ pendingMessages[status] }}
      </p>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, shallowRef, watch } from 'vue'
import { useStyleTag } from '@vueuse/core'
import { captureRoundPanorama, captureStreetViewSpot, findPanoramaRoot } from '../panoramaCapture'

const { chatguessrApi } = window

const props = defineProps<{
  gameState: GameState
  settingsVisible: boolean
  getStreetView: () => google.maps.StreetViewPanorama | undefined
}>()

// The full frame of a 1440p stream; the model gets as much detail as the viewers had.
const CAPTURE_MAX_WIDTH = 2560

type Status = 'waiting' | 'capturing' | 'painting' | 'done' | 'error'

const pendingMessages: Record<Status, string> = {
  waiting: 'Waiting for the round to start…',
  capturing: 'Setting up the easel…',
  painting: 'Painting…',
  done: '',
  error: ''
}

const enabled = shallowRef(false)
const status = shallowRef<Status>('waiting')
const styleLabel = shallowRef('')
const error = shallowRef('')
const canvas = shallowRef<HTMLCanvasElement | null>(null)

async function loadSettings() {
  const settings = await chatguessrApi.getSettings()
  enabled.value = settings.aiPaintingMode
}
loadSettings()
watch(
  () => props.settingsVisible,
  (visible) => {
    if (!visible) loadSettings()
  }
)

// Hide the panorama with CSS from the first frame, as AI Description Mode does.
const panoramaHider = useStyleTag(
  `
  [data-qa="panorama"] { isolation: isolate; }
  [data-qa="panorama"] > :not(.cg-ai-painting) { opacity: 0 !important; pointer-events: none !important; }
  [data-qa="compass"], [class^="panorama-compass_"] { display: none !important; }
  `,
  { id: 'cg-ai-painting-hider', manual: true }
)

// GeoGuessr recreates the panorama element between games, so keep following it.
const panoramaRoot = shallowRef<HTMLElement | null>(null)
function trackPanoramaRoot() {
  const root = findPanoramaRoot()
  if (root === panoramaRoot.value) return
  if (root && getComputedStyle(root).position === 'static') root.style.position = 'relative'
  panoramaRoot.value = root
}
const rootObserver = new MutationObserver(trackPanoramaRoot)
onBeforeUnmount(() => rootObserver.disconnect())

const log = (message: string) => console.info(`[ai-painting] ${message}`)

let runId = 0
let paintedKey: string | null = null
// Paintings of upcoming rounds, started on the results screen; settled once main has cached them.
const prefetches = new Map<string, Promise<void>>()
// The painting stays decoded so it can be drawn again when GeoGuessr recreates the panorama.
let bitmap: ImageBitmap | null = null

function setBitmap(next: ImageBitmap | null) {
  bitmap?.close()
  bitmap = next
}

function cancelRun() {
  runId++
  paintedKey = null
  status.value = 'waiting'
  styleLabel.value = ''
  setBitmap(null)
}
onBeforeUnmount(() => setBitmap(null))

function draw() {
  const target = canvas.value
  if (!target || !bitmap) return
  target.width = bitmap.width
  target.height = bitmap.height
  target.getContext('2d')?.drawImage(bitmap, 0, 0)
}
watch(canvas, draw)

async function show(painting: AiPainting, run: number) {
  const decoded = await createImageBitmap(new Blob([painting.image], { type: painting.mediaType }))
  if (run !== runId) {
    decoded.close()
    return
  }
  setBitmap(decoded)
  styleLabel.value = painting.styleLabel
  status.value = 'done'
  await nextTick()
  draw()
}

function fail(message: string) {
  error.value = message
  status.value = 'error'
}

async function paintRound(force = false) {
  if (!enabled.value) return
  const location = await chatguessrApi.getCurrentLocation().catch(() => null)
  if (!location || !enabled.value || props.gameState !== 'in-round') return

  // Round events fire repeatedly (e.g. on every frame load); only start once per location.
  const key = `${location.lat},${location.lng}`
  if (!force && key === paintedKey) return
  paintedKey = key
  const run = ++runId
  const isCancelled = () => run !== runId

  status.value = 'capturing'
  styleLabel.value = ''
  error.value = ''
  setBitmap(null)

  try {
    const round = { lat: location.lat, lng: location.lng }
    const prefetch = force ? undefined : prefetches.get(key)
    if (prefetch) {
      // Painted on the results screen and possibly still on its way.
      status.value = 'painting'
      const waitStarted = performance.now()
      await prefetch
      if (isCancelled()) return
      const waited = (performance.now() - waitStarted) / 1000
      log(`round started; waited ${waited.toFixed(1)}s for the prepared painting`)
    }
    const cached = force ? null : await chatguessrApi.getCachedAiPainting(round)
    if (isCancelled()) return
    if (cached) return await show(cached, run)
    log(prefetch ? 'prepared painting failed; painting the round now' : 'painting the round now')
    const freshStarted = performance.now()

    const capture = await captureRoundPanorama({
      streetView: props.getStreetView,
      location,
      isCancelled,
      maxWidth: CAPTURE_MAX_WIDTH
    })
    if (!capture || isCancelled()) return

    // A round can end while its panorama is still loading. Then the capture may show the next
    // round, so start over for whatever round is on now.
    const now = await chatguessrApi.getCurrentLocation().catch(() => null)
    if (isCancelled()) return
    if (!now || `${now.lat},${now.lng}` !== key) {
      paintedKey = null
      return paintRound()
    }

    status.value = 'painting'
    const result = await chatguessrApi.paintPanorama(
      { image: capture.image, location: round },
      force
    )
    if (isCancelled()) return
    if (result.ok) {
      log(`round painted after ${((performance.now() - freshStarted) / 1000).toFixed(1)}s`)
      await show(result.painting, run)
    } else {
      fail(result.error)
    }
  } catch (err) {
    if (!isCancelled()) fail(err instanceof Error ? err.message : String(err))
  }
}

watch(
  enabled,
  (on) => {
    if (on) {
      panoramaHider.load()
      trackPanoramaRoot()
      rootObserver.observe(document.body, { childList: true, subtree: true })
    } else {
      panoramaHider.unload()
      rootObserver.disconnect()
      panoramaRoot.value = null
      cancelRun()
    }
  },
  { immediate: true }
)

watch(
  () => enabled.value && props.gameState === 'in-round',
  (active) => {
    if (active) paintRound()
  }
)
/**
 * On the results screen the game already knows the next round, so paint it now in a hidden
 * Street View; the round then starts with its painting ready instead of waiting for it.
 */
async function prepareNextRound() {
  const next = await chatguessrApi.getCurrentLocation().catch(() => null)
  if (!next || !enabled.value) return
  const key = `${next.lat},${next.lng}`
  // After the last round the game's location stays on the round just played.
  if (key === paintedKey) return log('no next round to prepare')
  if (prefetches.has(key)) return
  const round = { lat: next.lat, lng: next.lng }

  const started = performance.now()
  const elapsed = () => `${((performance.now() - started) / 1000).toFixed(1)}s`
  log('preparing the next round')
  const job = (async () => {
    if (await chatguessrApi.getCachedAiPainting(round)) return
    const image = await captureStreetViewSpot(next)
    log(`next round captured after ${elapsed()}`)
    const result = await chatguessrApi.paintPanorama({ image, location: round })
    if (!result.ok) throw new Error(result.error)
    log(`next round painted after ${elapsed()} (${result.painting.styleLabel})`)
  })().catch((err) => {
    // The round paints itself as usual when it starts.
    console.warn(`[ai-painting] could not prepare the next round (after ${elapsed()}):`, err)
    prefetches.delete(key)
  })
  prefetches.set(key, job)
  // Only upcoming rounds are worth keeping.
  for (const old of prefetches.keys())
    if (prefetches.size > 3 && old !== key) prefetches.delete(old)
}

watch(
  () => props.gameState,
  (state) => {
    if (state === 'none') {
      cancelRun()
      prefetches.clear()
    } else if (state === 'round-results' && enabled.value) {
      prepareNextRound()
    }
  }
)

// The style editor's example pictures are captured here, where Street View is loaded.
onBeforeUnmount(
  chatguessrApi.onCaptureExample(async (id, spot) => {
    try {
      chatguessrApi.sendExampleCapture(id, { ok: true, image: await captureStreetViewSpot(spot) })
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err)
      chatguessrApi.sendExampleCapture(id, { ok: false, error })
    }
  })
)

// The game state doesn't always change between rounds, so listen for round events directly too.
onBeforeUnmount(chatguessrApi.onStartRound(() => paintRound()))
onBeforeUnmount(chatguessrApi.onRefreshRound(() => paintRound()))
</script>

<style scoped>
.cg-ai-painting {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #ffffff;
  background: radial-gradient(ellipse at 50% 35%, #2a2236 0%, #0c0b16 70%);
  pointer-events: auto;
}

.cg-ai-painting__canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

/* Top left: the guess map sits in the bottom right corner. */
.cg-ai-painting__caption {
  position: absolute;
  top: 5rem;
  left: 1.5rem;
  margin: 0;
  padding: 0.45rem 0.9rem;
  font-size: 1.1rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  background: rgba(0, 0, 0, 0.55);
  border-radius: 8px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
}

.cg-ai-painting__card {
  position: relative;
  max-width: min(40rem, 90%);
  margin: 0;
  padding: 1.25rem 1.75rem;
  background: rgba(0, 0, 0, 0.45);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 12px;
}

.cg-ai-painting__pending {
  font-size: 1.2rem;
  color: rgba(255, 255, 255, 0.8);
  animation: cg-ai-painting-pulse 1.6s ease-in-out infinite;
}

.cg-ai-painting__error p {
  margin: 0 0 1rem;
  font-size: 1.1rem;
  color: var(--danger);
}

@keyframes cg-ai-painting-pulse {
  50% {
    opacity: 0.45;
  }
}
</style>
