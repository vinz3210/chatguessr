const PANORAMA_SELECTOR = '[data-qa="panorama"]'
// Results screen and loading spinner: the panorama underneath is not the round's (yet).
const NOT_IN_ROUND_SELECTOR =
  '[class^="result-layout_root__"], [class^="fullscreen-spinner_root__"]'

const POLL_INTERVAL_MS = 500
// High-resolution tiles keep streaming in for a while after the first frame.
const SETTLE_MS = 2500
// A panorama that never lines up with the round's coordinates is trusted after this long.
const POSITION_GRACE_MS = 8000
const BLANK_TIMEOUT_MS = 30000
const SAME_PLACE_KM = 1

const DEFAULT_MAX_IMAGE_WIDTH = 1280

const SAMPLE_WIDTH = 32
const SAMPLE_HEIGHT = 18
// Below this the canvas still shows the previous round's picture.
const STALE_DIFFERENCE = 6
// Above this between two polls, Street View has switched to another panorama.
const SWITCH_DIFFERENCE = 20
// Two rounds that really look the same are accepted after this long.
const STALE_TIMEOUT_MS = 20000

// What the last capture showed, so the next round can't capture it again: when a round starts,
// the canvas can keep the previous round's last frame for a while, and Street View isn't always
// hooked to tell the panoramas apart.
let previousCapture: { key: string; sample: Uint8Array } | null = null
const JPEG_QUALITY = 0.85

export type PanoramaCapture = AiDescriptionRequest

type CaptureOptions = {
  /** The Street View the round is played in, if it could be hooked. */
  streetView: () => google.maps.StreetViewPanorama | undefined
  location: Location_
  isCancelled: () => boolean
  /** Wider canvases are scaled down to this. */
  maxWidth?: number
}

export function findPanoramaRoot(): HTMLElement | null {
  return document.querySelector<HTMLElement>(PANORAMA_SELECTOR)
}

/**
 * The canvas Street View draws into. With the extenssr post-processing hooked in, this holds the
 * filtered output (pixelate, toon, …), i.e. exactly what the player would have seen.
 */
function findPanoramaCanvas(): HTMLCanvasElement | null {
  const root = findPanoramaRoot()
  if (!root) return null
  const sceneCanvas = root.querySelector<HTMLCanvasElement>('canvas.widget-scene-canvas')
  if (sceneCanvas) return sceneCanvas

  let largest: HTMLCanvasElement | null = null
  for (const canvas of root.querySelectorAll('canvas')) {
    if (!largest || canvas.width * canvas.height > largest.width * largest.height) largest = canvas
  }
  return largest
}

/** A tiny greyscale copy of the canvas, to compare frames; null when it can't be read. */
function sampleCanvas(canvas: HTMLCanvasElement): Uint8Array | null {
  if (canvas.width === 0 || canvas.height === 0) return null
  try {
    // OffscreenCanvas, because extenssr hooks document.createElement('canvas').
    const sample = new OffscreenCanvas(SAMPLE_WIDTH, SAMPLE_HEIGHT)
    const ctx = sample.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(canvas, 0, 0, sample.width, sample.height)
    const { data } = ctx.getImageData(0, 0, sample.width, sample.height)
    const luminance = new Uint8Array(sample.width * sample.height)
    for (let i = 0; i < luminance.length; i++) {
      luminance[i] = (data[i * 4] * 299 + data[i * 4 + 1] * 587 + data[i * 4 + 2] * 114) / 1000
    }
    return luminance
  } catch {
    return null
  }
}

/** A panorama that is still loading, or a canvas we can't read, is one flat colour. */
function isBlank(sample: Uint8Array | null): sample is null {
  if (!sample) return true
  let min = 255
  let max = 0
  for (const value of sample) {
    if (value < min) min = value
    if (value > max) max = value
  }
  return max - min < 12
}

/** Mean difference in brightness between two samples, 0–255. */
export function sampleDifference(a: Uint8Array, b: Uint8Array): number {
  let total = 0
  for (let i = 0; i < a.length; i++) total += Math.abs(a[i] - b[i])
  return total / a.length
}

async function encodeCanvas(canvas: HTMLCanvasElement, maxWidth: number): Promise<string> {
  const scale = Math.min(1, maxWidth / canvas.width)
  const image = new OffscreenCanvas(
    Math.round(canvas.width * scale),
    Math.round(canvas.height * scale)
  )
  image.getContext('2d')!.drawImage(canvas, 0, 0, image.width, image.height)
  const blob = await image.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY })

  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

function distanceKm(a: LatLng, b: LatLng) {
  const toRad = Math.PI / 180
  const dLat = (b.lat - a.lat) * toRad
  const dLng = (b.lng - a.lng) * toRad
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.sin(dLng / 2) ** 2
  return 2 * 6371 * Math.asin(Math.sqrt(h))
}

function isNear(position: google.maps.LatLng | null | undefined, location: LatLng) {
  if (!position) return false
  return distanceKm({ lat: position.lat(), lng: position.lng() }, location) < SAME_PLACE_KM
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Waits until the round's panorama is on screen and has finished sharpening, then grabs it.
 * Resolves `null` when cancelled; throws when the canvas can't be read.
 */
export async function captureRoundPanorama({
  streetView,
  location,
  isCancelled,
  maxWidth = DEFAULT_MAX_IMAGE_WIDTH
}: CaptureOptions): Promise<PanoramaCapture | null> {
  const key = `${location.lat},${location.lng}`
  let shownSince: number | null = null
  let shownPano: string | undefined
  let shownSample: Uint8Array | null = null
  let blankSince: number | null = null
  let staleSince: number | null = null

  for (;;) {
    await sleep(POLL_INTERVAL_MS)
    if (isCancelled()) return null

    const now = Date.now()
    const canvas = document.querySelector(NOT_IN_ROUND_SELECTOR) ? null : findPanoramaCanvas()
    if (!canvas) {
      shownSince = blankSince = null
      continue
    }
    const sample = sampleCanvas(canvas)
    if (isBlank(sample)) {
      shownSince = null
      blankSince ??= now
      if (now - blankSince > BLANK_TIMEOUT_MS)
        throw new Error('Could not read the Street View image.')
      continue
    }
    blankSince = null

    // Still the picture the previous round was captured from.
    const previous = previousCapture
    if (
      previous &&
      previous.key !== key &&
      sampleDifference(sample, previous.sample) < STALE_DIFFERENCE
    ) {
      staleSince ??= now
      if (now - staleSince < STALE_TIMEOUT_MS) {
        shownSince = null
        continue
      }
    } else {
      staleSince = null
    }

    // Restart the clock whenever Street View switches panoramas, by its id or, when Street View
    // isn't hooked, by a visibly different picture.
    const sv = streetView()
    const pano = sv?.getPano()
    const switched = shownSample && sampleDifference(sample, shownSample) > SWITCH_DIFFERENCE
    if (shownSince === null || pano !== shownPano || switched) {
      shownSince = now
      shownPano = pano
    }
    shownSample = sample
    const shownFor = now - shownSince

    // Right after "next round" the previous panorama can still be up; only trust one that is at
    // the round's location, or that has stayed on screen long enough that it must be this round's.
    const atLocation = isNear(sv?.getPosition(), location)
    if (shownFor < SETTLE_MS || (!atLocation && shownFor < POSITION_GRACE_MS)) continue

    const pov = sv?.getPov()
    previousCapture = { key, sample }
    return {
      image: await encodeCanvas(canvas, maxWidth),
      heading: pov?.heading ?? location.heading,
      pitch: pov?.pitch ?? location.pitch
    }
  }
}

// Size of the hidden Street View used for examples: a 1440p stream frame, in CSS pixels.
const EXAMPLE_WIDTH = 2560
const EXAMPLE_HEIGHT = 1440
const EXAMPLE_TIMEOUT_MS = 45000
// Between two polls of a finished panorama, only noise.
const STEADY_DIFFERENCE = 1.5

/** Where to point a hidden Street View: a pano ID, a position, or both. */
export type StreetViewSpot = {
  panoId: string | null
  lat?: number
  lng?: number
  heading: number
  pitch: number
  zoom?: number
}

/**
 * GeoGuessr seeds hex-encode pano IDs ("2D43..." for "-C..."), which Street View doesn't
 * understand. Decodes those and passes anything else through (see decodePanoId in gameHelper).
 */
export function decodePanoId(panoId: string | null | undefined): string | null {
  if (!panoId) return null
  if (panoId.length % 2 !== 0 || !/^[0-9A-F]+$/.test(panoId)) return panoId
  let decoded = ''
  for (let i = 0; i < panoId.length; i += 2) {
    decoded += String.fromCharCode(parseInt(panoId.slice(i, i + 2), 16))
  }
  return /^[\w-]+$/.test(decoded) ? decoded : panoId
}

const STATUS_TIMEOUT_MS = 20000

function waitForStatus(panorama: google.maps.StreetViewPanorama): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (found: boolean) => {
      clearTimeout(timer)
      listener.remove()
      resolve(found)
    }
    const timer = setTimeout(() => done(false), STATUS_TIMEOUT_MS)
    const listener = panorama.addListener('status_changed', () =>
      done(panorama.getStatus() === google.maps.StreetViewStatus.OK)
    )
  })
}

/**
 * Loads a Street View spot in a hidden panorama, waits for it to sharpen, and grabs it as a JPEG
 * data URL. Needs Google's Street View, which GeoGuessr loads on its game and map pages.
 */
export async function captureStreetViewSpot(spot: StreetViewSpot): Promise<string> {
  if (typeof google === 'undefined' || !google.maps?.StreetViewPanorama) {
    throw new Error('Street View is not loaded. Open a GeoGuessr game or map page and try again.')
  }
  const scale = window.devicePixelRatio || 1
  const host = document.createElement('div')
  // Keeps the game from treating this as the round's panorama (see Frame.vue).
  host.dataset.cgIgnorePanorama = ''
  host.style.cssText = [
    'position: fixed',
    'left: 0',
    'top: 0',
    `width: ${Math.round(EXAMPLE_WIDTH / scale)}px`,
    `height: ${Math.round(EXAMPLE_HEIGHT / scale)}px`,
    'opacity: 0',
    'pointer-events: none',
    'z-index: -1'
  ].join(';')
  document.body.append(host)

  try {
    const pano = decodePanoId(spot.panoId)
    const position =
      spot.lat !== undefined && spot.lng !== undefined ? { lat: spot.lat, lng: spot.lng } : null
    const panorama = new google.maps.StreetViewPanorama(host, {
      ...(pano ? { pano } : position ? { position } : {}),
      pov: { heading: spot.heading, pitch: spot.pitch },
      zoom: spot.zoom ?? 0,
      disableDefaultUI: true,
      showRoadLabels: false,
      linksControl: false,
      clickToGo: false,
      motionTracking: false,
      motionTrackingControl: false
    })
    let found = await waitForStatus(panorama)
    // A pano ID can go stale; the nearest panorama to the spot is the next best thing.
    if (!found && pano && position) {
      const retry = waitForStatus(panorama)
      panorama.setPosition(position)
      found = await retry
    }
    if (!found) throw new Error('Street View has no image for this spot.')

    const started = Date.now()
    let steadySince: number | null = null
    let previous: Uint8Array | null = null
    for (;;) {
      await sleep(POLL_INTERVAL_MS)
      if (Date.now() - started > EXAMPLE_TIMEOUT_MS) {
        throw new Error('Could not read the Street View image.')
      }
      let canvas: HTMLCanvasElement | null = null
      for (const candidate of host.querySelectorAll('canvas')) {
        if (!canvas || candidate.width * candidate.height > canvas.width * canvas.height) {
          canvas = candidate
        }
      }
      const sample = canvas ? sampleCanvas(canvas) : null
      if (!canvas || isBlank(sample)) {
        steadySince = previous = null
        continue
      }
      // Tiles keep sharpening for a while; wait until the picture stops changing.
      if (!previous || sampleDifference(sample, previous) > STEADY_DIFFERENCE) steadySince = null
      previous = sample
      steadySince ??= Date.now()
      if (Date.now() - steadySince >= SETTLE_MS) return await encodeCanvas(canvas, EXAMPLE_WIDTH)
    }
  } finally {
    host.remove()
  }
}
