// ==UserScript==
// @name         GeoGuessr AI Painting
// @namespace    https://github.com/vinz3210/chatguessr
// @version      1.0.0
// @description  Play classic NMPZ games on an AI-painted version of the Street View. Adds an "AI Painting" option to GeoGuessr's own game settings.
// @author       vinz3210
// @match        https://www.geoguessr.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=geoguessr.com
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @connect      openrouter.ai
// @run-at       document-start
// @noframes
// @license      MIT
// @homepageURL  https://github.com/vinz3210/chatguessr/tree/master/userscripts
// @downloadURL  https://raw.githubusercontent.com/vinz3210/chatguessr/master/userscripts/geoguessr-ai-painting.user.js
// @updateURL    https://raw.githubusercontent.com/vinz3210/chatguessr/master/userscripts/geoguessr-ai-painting.user.js
// ==/UserScript==

/* global GM_xmlhttpRequest, GM_getValue, GM_setValue */

// What this script does and doesn't touch: it copies the picture GeoGuessr already shows on the
// screen, sends that picture to OpenRouter, and lays the painting over it. It never reads the
// round's coordinates, GeoGuessr's API or Google's Street View objects.

;(function () {
  'use strict'

  const DEFAULT_MODEL = 'black-forest-labs/flux-3-image-klein'
  const RESOLUTIONS = ['1K', '1.5K', '2K']

  // [id, label, prompt]. The prompt replaces {style} in the instructions.
  const DEFAULT_STYLES = [
    [
      'watercolor',
      'Watercolor',
      'a loose watercolor painting on textured paper, with soft washes and bleeding edges'
    ],
    [
      'oil',
      'Oil painting',
      'a classical oil painting on canvas, with visible brush strokes and rich colours'
    ],
    [
      'comic',
      'Comic book',
      'a comic book panel with bold black ink outlines, flat colours and halftone shading'
    ],
    [
      'ukiyo-e',
      'Ukiyo-e woodblock',
      'a Japanese ukiyo-e woodblock print with flat colour areas and fine carved outlines'
    ],
    [
      'pencil',
      'Pencil sketch',
      'a detailed graphite pencil sketch on white paper, with hatching for shadows'
    ],
    [
      'stained-glass',
      'Stained glass',
      'a stained glass window of coloured glass pieces joined by dark lead lines'
    ],
    [
      'pixel-art',
      'Pixel art',
      'a 16-bit retro video game scene in pixel art with a limited colour palette'
    ],
    [
      'crayon',
      "Child's crayon drawing",
      "a child's wax crayon drawing on paper, wobbly but recognisable"
    ],
    [
      'cross-stitch',
      'Cross-stitch',
      'a cross-stitch embroidery, the whole scene stitched from scratch in coloured thread on visible woven fabric, every area made of small X-shaped stitches, no photographic detail or smooth gradients'
    ],
    [
      'claymation',
      'Claymation',
      'a claymation film still, everything rebuilt from scratch as hand-sculpted plasticine models with soft rounded shapes and fingerprint marks, lit by soft studio light, no photographic detail'
    ],
    [
      'tapestry',
      'Medieval tapestry',
      'a medieval woven tapestry like the Bayeux Tapestry, redrawn as flat stylised figures and buildings in a few earthy wool colours, coarse woven texture, no perspective depth or photographic detail'
    ],
    [
      'blueprint',
      'Blueprint',
      'an architectural blueprint, the scene redrawn as thin white technical line drawings on deep blue paper with measurement lines and grid, no colour, shading or photographic detail'
    ],
    [
      'propaganda-poster',
      'Soviet propaganda poster',
      'a 1930s Soviet constructivist propaganda poster, redrawn as bold flat shapes in red, black and cream with dramatic upward angles and strong diagonal composition, no photographic detail or text'
    ],
    [
      'etch-a-sketch',
      'Etch A Sketch',
      "a drawing on a mechanical sketching toy's grey aluminium-powder screen in a red plastic frame, the whole scene drawn as one continuous thin dark grey line, no shading, fill or colour"
    ],
    [
      'mosaic',
      'Mosaic',
      'an ancient Roman floor mosaic, the whole scene laid from scratch in small square stone and glass tiles with visible grout lines, limited earthy colours, no photographic detail or smooth gradients'
    ],
    [
      'monet',
      'after Monet',
      'an impressionist painting in the style of Claude Monet, with dabs of light and colour'
    ],
    [
      'seurat',
      'after Seurat',
      'a pointillist painting in the style of Georges Seurat, built entirely from thousands of small, separate dots of pure colour, with no brush strokes or outlines'
    ],
    [
      'van-gogh',
      'after Van Gogh',
      'a post-impressionist painting in the style of Vincent van Gogh, with thick swirling brush strokes'
    ],
    [
      'vermeer',
      'after Vermeer',
      'a Dutch Golden Age painting in the style of Johannes Vermeer, with soft light and fine detail'
    ],
    [
      'dali',
      'after Dalí',
      'a surrealist painting in the style of Salvador Dalí, dreamlike with softly melting forms'
    ],
    [
      'hokusai',
      'after Hokusai',
      'a print in the style of Katsushika Hokusai, with Prussian blue tones and crisp lines'
    ],
    [
      'klimt',
      'after Klimt',
      'a painting in the style of Gustav Klimt, with gold leaf and decorative mosaic patterns'
    ],
    [
      'hopper',
      'after Hopper',
      'a painting in the style of Edward Hopper, with stark light, long shadows and quiet mood'
    ],
    [
      'turner',
      'after Turner',
      'a romantic painting in the style of J. M. W. Turner, with luminous hazy light and atmosphere'
    ],
    [
      'munch',
      'after Munch',
      'an expressionist painting in the style of Edvard Munch, with wavy lines and intense colour'
    ],
    [
      'bob-ross',
      'after Bob Ross',
      'a wet-on-wet landscape painting in the style of Bob Ross, with happy little trees'
    ]
  ].map(([id, label, prompt]) => ({ id, label, prompt }))

  const INSTRUCTIONS = `Repaint this Street View photo as {style}.

Commit fully to the style: simplify shapes, leave out photographic detail and fine texture (gravel, asphalt, leaves), and use the style's own colours and technique. Keep only the composition: the road, the main buildings and objects, the horizon and the sky stay where they are, and distinctive colours such as road markings and signs stay recognisable. Do not add text, signatures, frames or people.`

  // ---------------------------------------------------------------- settings

  const read = (key, fallback) => {
    const value = GM_getValue(key)
    return value === undefined || value === null ? fallback : value
  }

  const settings = {
    enabled: read('enabled', false) === true,
    apiKey: String(read('apiKey', '')),
    model: String(read('model', DEFAULT_MODEL)),
    resolution: RESOLUTIONS.includes(read('resolution')) ? read('resolution') : '1K',
    // Styles the player switched off, so styles added by an update start switched on.
    disabledStyles: read('disabledStyles', []),
    customStyles: read('customStyles', []),
    spent: Number(read('spent', 0)) || 0,
    paintings: Number(read('paintings', 0)) || 0
  }

  function save(key, value) {
    settings[key] = value
    GM_setValue(key, value)
  }

  const allStyles = () => [...DEFAULT_STYLES, ...settings.customStyles]
  const isStyleOn = (style) => !settings.disabledStyles.includes(style.id)

  /** A random ticked style that this game hasn't shown yet, as long as there are any left. */
  function pickStyle(usedIds) {
    const ticked = allStyles().filter(isStyleOn)
    const pool = ticked.length > 0 ? ticked : allStyles()
    const fresh = pool.filter((style) => !usedIds.includes(style.id))
    const last = usedIds[usedIds.length - 1]
    const other = pool.filter((style) => style.id !== last)
    const choices = fresh.length > 0 ? fresh : other.length > 0 ? other : pool
    return choices[Math.floor(Math.random() * choices.length)]
  }

  // --------------------------------------------------------------- utilities

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const log = (message) => console.info(`[ai-painting] ${message}`)
  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

  /** h('div', { class: 'x', onclick: fn }, child, 'text') */
  function h(tag, props = {}, ...children) {
    const element = document.createElement(tag)
    for (const [name, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue
      if (name.startsWith('on')) element.addEventListener(name.slice(2), value)
      else if (name in element && name !== 'list')
        element[name === 'class' ? 'className' : name] = value
      else element.setAttribute(name === 'className' ? 'class' : name, value === true ? '' : value)
    }
    element.append(...children.flat().filter((child) => child !== null && child !== undefined))
    return element
  }

  // GeoGuessr listens for hotkeys on the window; typing in our fields must not trigger them.
  const keepKeys = (element) => {
    for (const type of ['keydown', 'keyup', 'keypress']) {
      element.addEventListener(type, (event) => event.stopPropagation())
    }
    return element
  }

  // ------------------------------------------------- which games are AI games

  // `/game/<token>`, optionally behind a locale such as `/de`. Classic singleplayer games are the
  // only ones there: challenges, duels and party games have their own paths.
  const GAME_PATH = /^\/(?:[a-z]{2}(?:-[a-z]+)?\/)?game\/([^/]+)\/?$/i
  const MAX_REMEMBERED_GAMES = 30
  const START_WINDOW_MS = 60_000

  const gameToken = () => GAME_PATH.exec(location.pathname)?.[1] ?? null
  const isAiGame = (token) => read('games', []).includes(token)

  function rememberAiGame(token) {
    const games = read('games', []).filter((other) => other !== token)
    GM_setValue('games', [...games, token].slice(-MAX_REMEMBERED_GAMES))
  }

  // Set when a game is started with the option on; the next game page that opens is that game.
  let startedAt = 0

  // ------------------------------------------------------------- paintings DB

  // Paintings survive a reload in the browser's IndexedDB, so no round is paid for twice.
  const MAX_STORED_ROUNDS = 60

  const openDb = (() => {
    let promise = null
    return () =>
      (promise ??= new Promise((resolve, reject) => {
        const request = indexedDB.open('ai-painting', 1)
        request.onupgradeneeded = () =>
          request.result.createObjectStore('rounds', { keyPath: 'key' })
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      }))
  })()

  async function dbRequest(mode, action) {
    const db = await openDb()
    return new Promise((resolve, reject) => {
      const request = action(db.transaction('rounds', mode).objectStore('rounds'))
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  }

  async function loadGame(token) {
    try {
      const all = await dbRequest('readonly', (store) => store.getAll())
      return all.filter((entry) => entry.token === token)
    } catch {
      return []
    }
  }

  async function storeRound(entry) {
    try {
      await dbRequest('readwrite', (store) => store.put(entry))
      const all = await dbRequest('readonly', (store) => store.getAll())
      const old = all.sort((a, b) => b.createdAt - a.createdAt).slice(MAX_STORED_ROUNDS)
      for (const { key } of old) await dbRequest('readwrite', (store) => store.delete(key))
    } catch (err) {
      // Only costs the painting after a reload; the round goes on.
      console.warn('[ai-painting] could not store the painting:', err)
    }
  }

  // ----------------------------------------------------- capturing the screen

  const PANORAMA = '[data-qa="panorama"]'
  const SAMPLE_WIDTH = 32
  const SAMPLE_HEIGHT = 18
  const MAX_CAPTURE_WIDTH = 1920
  // Mean brightness differences (0-255) between two samples.
  const STEADY_DIFFERENCE = 1.5
  const STALE_DIFFERENCE = 4
  const SWITCH_DIFFERENCE = 20
  const STEADY_MS = 900
  // Tiles that trickle in on a slow connection: this long after the first look is sharp enough.
  const MAX_SHARPEN_MS = 5000
  const NUDGE_EVERY_MS = 450
  const STALE_TIMEOUT_MS = 12_000
  const CAPTURE_TIMEOUT_MS = 30_000
  const ASPECT_RATIOS = ['21:9', '2:1', '16:9', '3:2', '4:3', '1:1', '3:4', '2:3', '9:16']

  const context2d = (width, height, options) =>
    new OffscreenCanvas(Math.max(1, width), Math.max(1, height)).getContext('2d', options)

  function difference(a, b) {
    let total = 0
    for (let i = 0; i < a.length; i++) total += Math.abs(a[i] - b[i])
    return total / a.length
  }

  function panoramaCanvas() {
    let largest = null
    for (const canvas of document.querySelectorAll(`${PANORAMA} canvas`)) {
      if (canvas.closest('.ggai-overlay')) continue
      if (!largest || canvas.width * canvas.height > largest.width * largest.height)
        largest = canvas
    }
    return largest
  }

  /** The nearest ratio the image API takes, so the model gets a picture of the shape it returns. */
  function nearestAspectRatio(width, height) {
    const distance = (ratio) => {
      const [w, h] = ratio.split(':').map(Number)
      return Math.abs(Math.log(w / h / (width / height)))
    }
    return ASPECT_RATIOS.reduce((best, ratio) => (distance(ratio) < distance(best) ? ratio : best))
  }

  // The previous round's picture: right after "Next" the canvas can still show it.
  let previousSample = null

  /**
   * Waits until the round's Street View has finished sharpening and copies it.
   *
   * Street View's canvas can only be read in the frame it was drawn in, before the browser shows
   * it. A ResizeObserver runs at exactly that point (after all animation frame callbacks), so a
   * probe element that changes size every frame gives us a look at each one. When Street View has
   * nothing to draw, resizing its box by a pixel makes it draw again; the overlay covers that.
   */
  function captureView(isCancelled) {
    return new Promise((resolve, reject) => {
      const sampler = context2d(SAMPLE_WIDTH, SAMPLE_HEIGHT, { willReadFrequently: true })
      const probe = h('div', { class: 'ggai-probe' })
      document.body.append(probe)

      const started = performance.now()
      let frame = 0
      let latest = null
      const latestByWidth = new Map()
      let steadySince = 0
      let shownSince = 0
      let copy = null
      let staleSince = 0
      let nudgedAt = 0
      let finished = false

      const finish = (settle, value) => {
        finished = true
        observer.disconnect()
        probe.remove()
        const root = document.querySelector(PANORAMA)
        if (root) root.style.width = ''
        settle(value)
      }

      const look = () => {
        const canvas = panoramaCanvas()
        if (!canvas || !canvas.width || !canvas.height) return
        sampler.clearRect(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT)
        sampler.drawImage(canvas, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT)
        const { data } = sampler.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT)
        const sample = new Uint8Array(SAMPLE_WIDTH * SAMPLE_HEIGHT)
        let min = 255
        let max = 0
        for (let i = 0; i < sample.length; i++) {
          sample[i] = (data[i * 4] * 299 + data[i * 4 + 1] * 587 + data[i * 4 + 2] * 114) / 1000
          min = Math.min(min, sample[i])
          max = Math.max(max, sample[i])
        }
        // Nothing drawn this frame, or still loading.
        if (max - min < 12) return

        const now = performance.now()
        if (previousSample && difference(sample, previousSample) < STALE_DIFFERENCE) {
          staleSince ||= now
          // Two rounds that really look alike are accepted in the end.
          if (now - staleSince < STALE_TIMEOUT_MS) return
        }
        // Resizing the box shifts fine detail a little, so only pictures of one size are compared.
        const before = latestByWidth.get(canvas.width) ?? latest
        if (!before || difference(sample, before) > STEADY_DIFFERENCE) steadySince = now
        latestByWidth.set(canvas.width, sample)
        // A big jump is another panorama, not a sharper one.
        if (!latest || difference(sample, latest) > SWITCH_DIFFERENCE) shownSince = now
        latest = sample

        const scale = Math.min(1, MAX_CAPTURE_WIDTH / canvas.width)
        const width = Math.round(canvas.width * scale)
        const height = Math.round(canvas.height * scale)
        if (!copy || copy.canvas.width !== width || copy.canvas.height !== height) {
          copy = context2d(width, height)
        }
        copy.drawImage(canvas, 0, 0, width, height)
        if (now - steadySince < STEADY_MS && now - shownSince < MAX_SHARPEN_MS) return
        previousSample = sample
        finish(resolve, copy.canvas)
      }

      const observer = new ResizeObserver(() => {
        if (finished) return
        try {
          look()
        } catch (err) {
          finish(reject, err)
        }
      })
      observer.observe(probe)

      const tick = () => {
        if (finished) return
        if (isCancelled()) {
          // The next round must not mistake this round's picture for its own.
          previousSample = latest ?? previousSample
          return finish(resolve, null)
        }
        const now = performance.now()
        if (now - started > CAPTURE_TIMEOUT_MS) {
          return finish(reject, new Error('Could not read the Street View picture.'))
        }
        probe.style.width = `${1 + (frame++ % 2)}px`
        const root = document.querySelector(PANORAMA)
        if (root && now - nudgedAt > NUDGE_EVERY_MS) {
          nudgedAt = now
          root.style.width = root.style.width ? '' : 'calc(100% - 1px)'
        }
        requestAnimationFrame(tick)
      }
      tick()
    })
  }

  /** Cuts the picture to an aspect ratio the image API takes and encodes it. */
  async function encodeView(canvas) {
    const aspectRatio = nearestAspectRatio(canvas.width, canvas.height)
    const [w, hgt] = aspectRatio.split(':').map(Number)
    const width = Math.min(canvas.width, Math.round((canvas.height * w) / hgt))
    const height = Math.min(canvas.height, Math.round((canvas.width * hgt) / w))
    const cut = context2d(width, height)
    cut.drawImage(
      canvas,
      Math.round((canvas.width - width) / 2),
      Math.round((canvas.height - height) / 2),
      width,
      height,
      0,
      0,
      width,
      height
    )
    const blob = await cut.canvas.convertToBlob({ type: 'image/jpeg', quality: 0.88 })
    return { blob, aspectRatio }
  }

  const toDataUrl = (blob) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })

  // -------------------------------------------------------------- OpenRouter

  function describeError(status, body) {
    if (status === 401) return 'OpenRouter rejected the API key.'
    if (status === 402) return 'Your OpenRouter account is out of credits.'
    if (status === 429) return 'OpenRouter is busy right now. Try again in a moment.'
    if (body?.error?.message) return `OpenRouter: ${body.error.message}`
    return status ? `OpenRouter answered with HTTP ${status}.` : 'Could not reach OpenRouter.'
  }

  /** Goes through the userscript manager, so the page never gets to see the API key. */
  function requestPainting({ image, aspectRatio, style }) {
    return new Promise((resolve, reject) => {
      const settle = (response) => {
        let body = null
        try {
          body = JSON.parse(response.responseText)
        } catch {
          // Not JSON: described by its status below.
        }
        const picture = body?.data?.[0]
        if (response.status >= 200 && response.status < 300 && picture?.b64_json) {
          const bytes = Uint8Array.from(atob(picture.b64_json), (char) => char.charCodeAt(0))
          resolve({
            blob: new Blob([bytes], { type: picture.media_type || 'image/jpeg' }),
            cost: Number(body.usage?.cost) || 0
          })
        } else if (response.status >= 200 && response.status < 300 && !body?.error) {
          reject(new Error('OpenRouter returned no image.'))
        } else {
          reject(new Error(describeError(response.status, body)))
        }
      }
      GM_xmlhttpRequest({
        method: 'POST',
        url: 'https://openrouter.ai/api/v1/images',
        headers: {
          Authorization: `Bearer ${settings.apiKey}`,
          'Content-Type': 'application/json',
          'X-Title': 'GeoGuessr AI Painting'
        },
        data: JSON.stringify({
          model: settings.model.trim() || DEFAULT_MODEL,
          prompt: INSTRUCTIONS.replace('{style}', () => style.prompt.trim()),
          input_references: [{ type: 'image_url', image_url: { url: image } }],
          aspect_ratio: aspectRatio,
          resolution: settings.resolution,
          output_format: 'jpeg',
          response_format: 'b64_json',
          n: 1
        }),
        timeout: 120_000,
        onload: settle,
        onerror: settle,
        ontimeout: () => reject(new Error('OpenRouter took too long to answer.'))
      })
    })
  }

  // -------------------------------------------------------------- game screen

  // Rounds of the open game by number: { status, styleLabel, painting, view, error, ... }
  let rounds = new Map()
  let openToken = null
  let currentRound = null
  let gameRun = 0

  const roundOnScreen = () =>
    Number(document.querySelector('[data-qa="current-round-number"]')?.textContent) || null
  const isRoundResult = () => !!document.querySelector('[data-qa="standard-round-result"]')
  const isFinalResult = () =>
    !!document.querySelector('[data-qa="final-result-score"], [data-qa="play-again-button"]')

  async function paintRound(number) {
    const run = gameRun
    const token = openToken
    const used = [...rounds.values()].map((round) => round.styleId).filter(Boolean)
    const style = pickStyle(used)
    const round = { number, status: 'painting', styleId: style.id, styleLabel: style.label }
    const started = performance.now()
    // A retry keeps the picture that was already captured.
    round.view = rounds.get(number)?.view
    round.aspectRatio = rounds.get(number)?.aspectRatio
    rounds.set(number, round)
    render()

    try {
      if (!round.view) {
        const canvas = await captureView(
          () => run !== gameRun || roundOnScreen() !== number || isRoundResult() || isFinalResult()
        )
        if (!canvas) {
          // Guessed or left before the picture was ready: nothing to paint.
          if (rounds.get(number) === round) rounds.delete(number)
          return
        }
        const { blob, aspectRatio } = await encodeView(canvas)
        round.view = blob
        round.aspectRatio = aspectRatio
      }
      const captured = performance.now()
      const { blob, cost } = await requestPainting({
        image: await toDataUrl(round.view),
        aspectRatio: round.aspectRatio,
        style
      })
      save('spent', settings.spent + cost)
      save('paintings', settings.paintings + 1)
      round.bitmap = await createImageBitmap(blob)
      round.painting = blob
      round.status = 'done'
      round.fresh = true
      const seconds = (from, to) => ((to - from) / 1000).toFixed(1)
      log(
        `round ${number}: captured in ${seconds(started, captured)}s, ` +
          `painted in ${seconds(captured, performance.now())}s (${style.label})`
      )
      void storeRound({
        key: `${token}:${number}`,
        token,
        number,
        styleId: style.id,
        styleLabel: style.label,
        painting: blob,
        view: round.view,
        createdAt: Date.now()
      })
    } catch (err) {
      round.status = 'error'
      round.error = err instanceof Error ? err.message : String(err)
    }
    if (run === gameRun) render()
  }

  async function openGame(token) {
    const run = ++gameRun
    openToken = token
    rounds = new Map()
    currentRound = null
    previousSample = null
    for (const entry of await loadGame(token)) {
      const bitmap = await createImageBitmap(entry.painting).catch(() => null)
      if (run !== gameRun) return
      if (bitmap) rounds.set(entry.number, { ...entry, bitmap, status: 'done' })
    }
    if (run !== gameRun) return
    openGameReady = true
    sync()
  }
  let openGameReady = false

  function closeGame() {
    if (!openToken) return
    gameRun++
    // Stops a painting that is still being brushed on.
    revealId++
    openToken = null
    openGameReady = false
    currentRound = null
    for (const round of rounds.values()) round.bitmap?.close()
    rounds = new Map()
    closeViewer()
    overlay.remove()
    shelf.remove()
  }

  // The overlay sits inside GeoGuessr's panorama box, below the HUD and the guess map.
  const overlayCanvas = h('canvas', { class: 'ggai-overlay__canvas' })
  const overlayCaption = h('p', { class: 'ggai-overlay__caption' })
  const overlayPending = h(
    'p',
    { class: 'ggai-overlay__pending' },
    h('span', { class: 'ggai-spinner' }),
    'Painting…'
  )
  const overlayErrorText = h('p')
  const overlayError = h(
    'div',
    { class: 'ggai-overlay__error' },
    overlayErrorText,
    h(
      'div',
      { class: 'ggai-overlay__actions' },
      h(
        'button',
        { type: 'button', class: 'ggai-button', onclick: () => paintRound(currentRound) },
        'Try again'
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'ggai-button ggai-button--quiet',
          onclick: () => {
            const round = rounds.get(currentRound)
            if (round) round.status = 'skipped'
            render()
          }
        },
        'Play with Street View'
      )
    )
  )
  const overlay = h(
    'div',
    { class: 'ggai-overlay' },
    overlayCanvas,
    overlayCaption,
    overlayPending,
    overlayError
  )

  let revealId = 0

  /** Shows the painting; a new one is brushed on in broad strokes. */
  function drawPainting(round) {
    const { bitmap } = round
    if (overlayCanvas.dataset.round === `${openToken}:${round.number}:${round.styleId}`) return
    overlayCanvas.dataset.round = `${openToken}:${round.number}:${round.styleId}`
    const id = ++revealId
    const { width, height } = bitmap
    overlayCanvas.width = width
    overlayCanvas.height = height
    const ctx = overlayCanvas.getContext('2d')
    if (!round.fresh || reducedMotion()) {
      ctx.drawImage(bitmap, 0, 0)
      return
    }
    round.fresh = false

    const strokes = 7
    const hairs = 14
    const thickness = height / strokes
    const paint = ctx.createPattern(bitmap, 'no-repeat')
    const bristles = Array.from({ length: strokes * hairs }, () => 0.75 + Math.random() * 0.5)
    const duration = 950
    const started = performance.now()
    const step = (now) => {
      if (id !== revealId) return
      const progress = Math.max(0, Math.min(1, (now - started) / duration))
      ctx.strokeStyle = paint
      ctx.lineCap = 'round'
      for (let row = 0; row < strokes; row++) {
        // Rows overlap in time, and every other one runs back like a real brush.
        const local = Math.min(1, Math.max(0, (progress * (strokes + 3) - row) / 4))
        if (local === 0) continue
        const eased = 1 - (1 - local) ** 2
        for (let i = 0; i < hairs; i++) {
          const reach = (width + thickness * 2) * Math.min(1, eased * bristles[row * hairs + i])
          const y = thickness * (row + (i + 0.5) / hairs)
          const from = row % 2 ? width + thickness : -thickness
          ctx.lineWidth = (thickness / hairs) * 1.6
          ctx.beginPath()
          ctx.moveTo(from, y)
          ctx.lineTo(row % 2 ? from - reach : from + reach, y + thickness * 0.08)
          ctx.stroke()
        }
      }
      if (progress < 1) requestAnimationFrame(step)
      else ctx.drawImage(bitmap, 0, 0)
    }
    requestAnimationFrame(step)
  }

  // ------------------------------------------------- results: paintings shelf

  const shelf = h('div', { class: 'ggai-shelf' })
  let shelfKey = ''
  const objectUrls = new WeakMap()
  const urlOf = (blob) => {
    if (!objectUrls.has(blob)) objectUrls.set(blob, URL.createObjectURL(blob))
    return objectUrls.get(blob)
  }

  const finishedRounds = () =>
    [...rounds.values()]
      .filter((round) => round.status === 'done')
      .sort((a, b) => a.number - b.number)

  function renderShelf() {
    const final = isFinalResult()
    const shown = final
      ? finishedRounds()
      : isRoundResult()
        ? finishedRounds().filter((round) => round.number === roundOnScreen())
        : []
    if (shown.length === 0) {
      shelf.remove()
      shelfKey = ''
      return
    }
    const key = `${final}:${openToken}:${shown.map((round) => `${round.number}-${round.styleId}`)}`
    if (final) {
      const bar = document.querySelector('[data-qa="result-view-bottom"]')
      shelf.style.bottom = `${(bar?.offsetHeight || 144) + 16}px`
    } else {
      shelf.style.bottom = ''
    }
    if (key !== shelfKey) {
      shelfKey = key
      shelf.className = `ggai-shelf ${final ? 'ggai-shelf--final' : 'ggai-shelf--round'}`
      shelf.replaceChildren(
        ...shown.map((round) =>
          h(
            'button',
            {
              type: 'button',
              class: 'ggai-card',
              title: 'Compare with Street View',
              onclick: () => openViewer(round.number)
            },
            h('img', { src: urlOf(round.painting), alt: `Round ${round.number} as a painting` }),
            h('span', {}, final ? `${round.number}. ${round.styleLabel}` : round.styleLabel)
          )
        )
      )
    }
    if (shelf.parentElement !== document.body) document.body.append(shelf)
  }

  // Full-screen comparison: the painting on top of the Street View, with a divider to drag.
  let viewer = null

  function closeViewer() {
    viewer?.close()
    viewer = null
  }

  function openViewer(number) {
    closeViewer()
    const list = finishedRounds()
    let index = list.findIndex((round) => round.number === number)
    if (index < 0) return

    const photo = h('img', { alt: 'Street View', draggable: false })
    const painting = h('img', { alt: 'Painting', draggable: false, class: 'ggai-viewer__painting' })
    const slider = h('input', {
      type: 'range',
      min: '0',
      max: '100',
      step: '0.1',
      'aria-label': 'Compare painting and Street View',
      oninput: () => stage.style.setProperty('--split', `${slider.value}%`)
    })
    const stage = h(
      'div',
      { class: 'ggai-viewer__stage' },
      photo,
      painting,
      h('span', { class: 'ggai-viewer__divider' }),
      h('span', { class: 'ggai-viewer__tag ggai-viewer__tag--left' }, 'Painting'),
      h('span', { class: 'ggai-viewer__tag ggai-viewer__tag--right' }, 'Street View'),
      slider
    )
    const title = h('strong')
    const download = h('a', { class: 'ggai-button ggai-button--quiet' }, 'Download')
    const step = (by) => {
      index = (index + by + list.length) % list.length
      show()
    }
    const show = () => {
      const round = list[index]
      painting.src = urlOf(round.painting)
      photo.src = urlOf(round.view)
      title.textContent = `Round ${round.number}: ${round.styleLabel}`
      download.href = painting.src
      download.download = `geoguessr-round-${round.number}-${round.styleId}.jpg`
      slider.value = '50'
      stage.style.setProperty('--split', '50%')
    }
    const button = (label, text, onclick) =>
      h(
        'button',
        { type: 'button', class: 'ggai-button ggai-button--quiet', 'aria-label': label, onclick },
        text
      )

    const dialog = h(
      'div',
      {
        class: 'ggai-viewer',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': 'Painting and Street View',
        onclick: (event) => event.target === dialog && closeViewer()
      },
      stage,
      h(
        'div',
        { class: 'ggai-viewer__bar' },
        list.length > 1 ? button('Previous painting', '‹', () => step(-1)) : null,
        title,
        list.length > 1 ? button('Next painting', '›', () => step(1)) : null,
        download,
        button('Close', 'Close', closeViewer)
      )
    )
    // Space and Enter would start the next round behind the dialog.
    const onKey = (event) => {
      event.stopImmediatePropagation()
      if (event.type !== 'keydown') return
      if (event.key === 'Escape') closeViewer()
      else if (event.target !== slider && event.key === 'ArrowLeft') step(-1)
      else if (event.target !== slider && event.key === 'ArrowRight') step(1)
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onKey, true)
    const focusBefore = document.activeElement
    viewer = {
      close() {
        window.removeEventListener('keydown', onKey, true)
        window.removeEventListener('keyup', onKey, true)
        dialog.remove()
        focusBefore?.focus?.()
      }
    }
    show()
    document.body.append(dialog)
    dialog.querySelector('.ggai-viewer__bar button:last-child').focus()
  }

  /** Brings the game screen in line with the round's state. */
  function render() {
    if (!openToken) return
    renderShelf()

    const root = document.querySelector(PANORAMA)
    const round = rounds.get(currentRound)
    const covered = round?.status !== 'skipped'
    // The Street View stays hidden from the first frame on, before a round has even been set up.
    document.documentElement.toggleAttribute('data-ggai-covered', covered)
    if (!root || !covered) {
      overlay.remove()
      return
    }
    if (overlay.parentElement !== root) root.append(overlay)

    const status = round?.status ?? 'painting'
    overlay.dataset.status = status
    if (status === 'done') {
      overlayCaption.textContent = round.styleLabel
      drawPainting(round)
    } else {
      revealId++
      delete overlayCanvas.dataset.round
    }
    if (status === 'error') overlayErrorText.textContent = round.error
  }

  // ------------------------------------------- the option in the settings bar

  const tabLabel = (tab) => tab.textContent.trim().toUpperCase()

  /** GeoGuessr's movement tabs (Move / No move / NMPZ) and the settings row they are in. */
  function findSettingsRows() {
    const rows = []
    for (const list of document.querySelectorAll('[role="tablist"]')) {
      const nmpz = [...list.querySelectorAll('[role="tab"]')].find(
        (tab) => tabLabel(tab) === 'NMPZ'
      )
      const row =
        list.closest('[class*="_settings_"]') ?? list.parentElement?.parentElement?.parentElement
      if (nmpz && row) rows.push({ row, nmpz })
    }
    return rows
  }

  function isOffered({ row, nmpz }) {
    if (nmpz.getAttribute('aria-selected') !== 'true') return false
    // "Single" is the classic singleplayer game; the button names the selected mode.
    const mode = row.querySelector('button:not([role="tab"]):not(.ggai-pill)')
    return !/challenge|play along/i.test(mode?.textContent ?? '')
  }

  let option = null

  function createOption() {
    const state = h('span', { class: 'ggai-pill__state' })
    const pill = h(
      'button',
      {
        type: 'button',
        class: 'ggai-pill',
        'aria-haspopup': 'dialog',
        'aria-expanded': 'false',
        onclick: () => setOpen(panel.hidden)
      },
      'AI Painting',
      state
    )

    const toggle = h('button', {
      type: 'button',
      role: 'switch',
      class: 'ggai-switch',
      'aria-label': 'AI Painting',
      onclick: () => {
        if (!settings.enabled && !settings.apiKey) {
          wantsOn = true
          update()
          keyInput.focus()
          return
        }
        save('enabled', !settings.enabled)
        update()
      }
    })
    let wantsOn = false

    // Styles
    const styleCount = h('span', { class: 'ggai-hint' })
    const chips = h('div', { class: 'ggai-chips' })
    const setAll = (on) => {
      save('disabledStyles', on ? [] : allStyles().map((style) => style.id))
      update()
    }
    const link = (text, onclick) =>
      h('button', { type: 'button', class: 'ggai-link', onclick }, text)

    const styleName = h('input', { type: 'text', maxLength: 40, placeholder: 'Name, e.g. Lego' })
    const stylePrompt = h('textarea', {
      rows: 3,
      maxLength: 1000,
      placeholder: 'Repaint this photo as … e.g. a scene built from plastic toy bricks'
    })
    const styleForm = h(
      'form',
      {
        class: 'ggai-form',
        hidden: true,
        onsubmit: (event) => {
          event.preventDefault()
          const label = styleName.value.trim()
          const prompt = stylePrompt.value.trim()
          if (!label || !prompt) return
          save('customStyles', [
            ...settings.customStyles,
            { id: `own-${Date.now().toString(36)}`, label, prompt }
          ])
          styleForm.reset()
          styleForm.hidden = true
          update()
        }
      },
      styleName,
      stylePrompt,
      h('button', { type: 'submit', class: 'ggai-button' }, 'Add style')
    )

    // Quality
    const qualities = RESOLUTIONS.map((resolution) =>
      h(
        'button',
        {
          type: 'button',
          role: 'radio',
          onclick: () => {
            save('resolution', resolution)
            update()
          }
        },
        resolution
      )
    )

    // OpenRouter
    const keyInput = h('input', {
      type: 'password',
      autocomplete: 'off',
      spellcheck: false,
      placeholder: 'sk-or-…',
      'aria-label': 'OpenRouter API key'
    })
    const keyForm = h(
      'form',
      {
        class: 'ggai-row',
        onsubmit: (event) => {
          event.preventDefault()
          const key = keyInput.value.trim()
          if (!key) return
          save('apiKey', key)
          keyInput.value = ''
          if (wantsOn) save('enabled', true)
          wantsOn = false
          update()
        }
      },
      keyInput,
      h('button', { type: 'submit', class: 'ggai-button' }, 'Save')
    )
    const keySaved = h(
      'div',
      { class: 'ggai-row' },
      h('span', { class: 'ggai-hint' }, 'API key saved'),
      link('Remove', () => {
        save('apiKey', '')
        save('enabled', false)
        update()
      })
    )
    const keyHint = h(
      'p',
      { class: 'ggai-hint' },
      'Paintings are made with your own ',
      h(
        'a',
        { href: 'https://openrouter.ai/keys', target: '_blank', rel: 'noopener' },
        'OpenRouter key'
      ),
      '. It stays in your userscript manager.'
    )
    const modelInput = h('input', {
      type: 'text',
      spellcheck: false,
      placeholder: DEFAULT_MODEL,
      'aria-label': 'Image model',
      onchange: () => {
        save('model', modelInput.value.trim() || DEFAULT_MODEL)
        update()
      }
    })
    const spent = h('p', { class: 'ggai-hint' })

    const section = (title, ...children) =>
      h('div', { class: 'ggai-section' }, h('span', { class: 'ggai-title' }, title), ...children)

    const panel = keepKeys(
      h(
        'div',
        { class: 'ggai-panel', role: 'dialog', 'aria-label': 'AI Painting settings', hidden: true },
        h(
          'div',
          { class: 'ggai-head' },
          h(
            'div',
            {},
            h('span', { class: 'ggai-title ggai-title--big' }, 'AI Painting'),
            h(
              'p',
              { class: 'ggai-hint' },
              'Every round is repainted by AI. You only see the painting.'
            )
          ),
          toggle
        ),
        section('OpenRouter', keyForm, keySaved, keyHint),
        section(
          'Styles',
          h(
            'div',
            { class: 'ggai-row' },
            styleCount,
            link('All', () => setAll(true)),
            link('None', () => setAll(false)),
            link('+ Own style', () => {
              styleForm.hidden = !styleForm.hidden
              if (!styleForm.hidden) styleName.focus()
            })
          ),
          styleForm,
          chips
        ),
        section(
          'Resolution',
          h(
            'div',
            { class: 'ggai-segments', role: 'radiogroup', 'aria-label': 'Resolution' },
            qualities
          )
        ),
        section('Image model', modelInput, spent)
      )
    )

    const anchor = h('div', { class: 'ggai-anchor' }, pill, panel)

    function setOpen(open) {
      panel.hidden = !open
      pill.setAttribute('aria-expanded', String(open))
      if (!open) return
      update()
      // Stay inside the window when the bar is narrow.
      panel.style.left = '0'
      const over = panel.getBoundingClientRect().right - document.documentElement.clientWidth + 16
      if (over > 0) panel.style.left = `${-over}px`
    }

    function update() {
      pill.toggleAttribute('data-on', settings.enabled)
      state.textContent = settings.enabled ? 'On' : 'Off'
      toggle.setAttribute('aria-checked', String(settings.enabled))
      keyForm.hidden = !!settings.apiKey
      keyHint.hidden = !!settings.apiKey
      keySaved.hidden = !settings.apiKey
      const styles = allStyles()
      const on = styles.filter(isStyleOn).length
      styleCount.textContent =
        on === 0 ? 'None ticked: any style' : on === 1 ? 'Always this one' : `Random from ${on}`
      chips.replaceChildren(
        ...styles.map((style) => {
          const own = settings.customStyles.includes(style)
          const chip = h(
            'button',
            {
              type: 'button',
              class: 'ggai-chip',
              title: style.prompt,
              'aria-pressed': String(isStyleOn(style)),
              onclick: () => {
                save(
                  'disabledStyles',
                  isStyleOn(style)
                    ? [...settings.disabledStyles, style.id]
                    : settings.disabledStyles.filter((id) => id !== style.id)
                )
                update()
              }
            },
            style.label
          )
          if (!own) return chip
          const remove = h(
            'button',
            {
              type: 'button',
              class: 'ggai-chip__remove',
              'aria-label': `Remove ${style.label}`,
              onclick: () => {
                save(
                  'customStyles',
                  settings.customStyles.filter((other) => other.id !== style.id)
                )
                update()
              }
            },
            '×'
          )
          return h('span', { class: 'ggai-chip-group' }, chip, remove)
        })
      )
      for (const [i, quality] of qualities.entries()) {
        quality.setAttribute('aria-checked', String(RESOLUTIONS[i] === settings.resolution))
      }
      if (document.activeElement !== modelInput) {
        modelInput.value = settings.model === DEFAULT_MODEL ? '' : settings.model
      }
      spent.textContent = settings.paintings
        ? `${settings.paintings} paintings so far, $${settings.spent.toFixed(2)} in total.`
        : 'The default costs about $0.01 per round.'
    }

    // composedPath, because redrawing the chips takes the clicked one out of the panel.
    document.addEventListener('pointerdown', (event) => {
      if (!panel.hidden && !event.composedPath().includes(anchor)) setOpen(false)
    })
    // Capturing, because the panel keeps its key presses to itself.
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape' || panel.hidden) return
        event.stopPropagation()
        setOpen(false)
        pill.focus()
      },
      true
    )

    update()
    return { anchor, setOpen, update }
  }

  function syncOption() {
    const target = findSettingsRows().find(
      (candidate) => candidate.row.getClientRects().length > 0 && isOffered(candidate)
    )
    if (!target) {
      if (option?.anchor.isConnected) {
        option.setOpen(false)
        option.anchor.remove()
      }
      return
    }
    option ??= createOption()
    if (option.anchor.parentElement !== target.row) target.row.append(option.anchor)
  }

  /** Notes that a game is being started with the option on. */
  function onStartClick(event) {
    if (!(event.target instanceof Element) || !event.target.closest('button')) return
    if (!option?.anchor.isConnected || option.anchor.contains(event.target)) return
    const bar = option.anchor.closest('[class*="_desktopBar_"], [class*="Bar_"]')
    const isPlay = event.target.closest('[class*="_action_"], [class*="_playButtons_"]')
    if (bar?.contains(event.target) && isPlay) startedAt = settings.enabled ? Date.now() : 0
  }

  // --------------------------------------------------------- following the page

  let lastToken = null

  function sync() {
    const token = gameToken()
    if (token !== lastToken) {
      // "Play again" goes straight from one game to the next with the same settings.
      const continues = token && lastToken && isAiGame(lastToken)
      const justStarted = token && startedAt && Date.now() - startedAt < START_WINDOW_MS
      if ((continues || justStarted) && !isAiGame(token)) rememberAiGame(token)
      if (token) startedAt = 0
      lastToken = token
      closeGame()
    }

    const active = !!token && isAiGame(token) && !!settings.apiKey
    if (!active) {
      closeGame()
      document.documentElement.removeAttribute('data-ggai-covered')
      syncOption()
      return
    }
    if (openToken !== token) {
      document.documentElement.setAttribute('data-ggai-covered', '')
      void openGame(token)
      return
    }
    if (!openGameReady) return

    if (!isRoundResult() && !isFinalResult()) {
      closeViewer()
      const number = roundOnScreen()
      if (number && document.querySelector(PANORAMA)) {
        currentRound = number
        if (!rounds.has(number)) void paintRound(number)
      }
    }
    render()
  }

  let syncScheduled = false
  function scheduleSync() {
    if (syncScheduled) return
    syncScheduled = true
    // A microtask, not a frame: a new round has to be covered before it is shown.
    queueMicrotask(() => {
      syncScheduled = false
      try {
        sync()
      } catch (err) {
        console.error('[ai-painting]', err)
      }
    })
  }

  const isOurs = (node) =>
    node instanceof Element &&
    !!node.closest('.ggai-anchor, .ggai-overlay, .ggai-shelf, .ggai-viewer')

  const CSS = `
[data-ggai-covered] [data-qa="panorama"] { position: relative; isolation: isolate; background: #0c0b16; }
[data-ggai-covered] [data-qa="panorama"] > :not(.ggai-overlay) { opacity: 0 !important; pointer-events: none !important; }
.ggai-probe { position: fixed; top: 0; left: 0; width: 1px; height: 1px; visibility: hidden; pointer-events: none; }
.ggai-anchor, .ggai-overlay, .ggai-shelf, .ggai-viewer { font-family: GeoGuessr, sans-serif; color: #fff; box-sizing: border-box; }
.ggai-anchor *, .ggai-overlay *, .ggai-shelf *, .ggai-viewer * { box-sizing: border-box; }
.ggai-anchor [hidden] { display: none !important; }
.ggai-anchor button, .ggai-overlay button, .ggai-shelf button, .ggai-viewer button { font-family: inherit; cursor: pointer; }
.ggai-anchor :focus-visible, .ggai-overlay :focus-visible, .ggai-shelf :focus-visible, .ggai-viewer :focus-visible { outline: 2px solid #c1b0ff; outline-offset: 2px; }

/* The option: sized and shaded like GeoGuessr's own dropdowns next to it. */
.ggai-anchor { position: relative; }
.ggai-pill {
  display: inline-flex; align-items: center; gap: .5rem; padding: .6875rem .75rem; border: 0; border-radius: 3.75rem;
  color: #fff; font-size: .875rem; line-height: 1.22; font-weight: 700; font-style: italic; text-transform: uppercase; white-space: nowrap;
  background: linear-gradient(rgba(16, 16, 28, .5), rgba(16, 16, 28, .3) 2rem);
  box-shadow: inset 0 .625rem 1.25rem rgba(0, 0, 0, .15), 0 -1px 1px rgba(0, 0, 0, .55), 0 1px 1px rgba(255, 255, 255, .1);
  transition: transform .3s cubic-bezier(0, .55, .45, 1); animation: ggai-in .2s ease;
}
.ggai-pill:hover { transform: scale(1.05); }
.ggai-pill:active { transform: none; transition-duration: 0s; }
.ggai-pill__state { opacity: .55; }
.ggai-pill[data-on] { background: #4e2499; box-shadow: inset 0 1px 0 rgba(255, 255, 255, .2), inset 0 2px 8px rgba(151, 128, 255, .5), 0 2px 4px rgba(16, 16, 28, .4); }
.ggai-pill[data-on] .ggai-pill__state { opacity: 1; color: #a2e268; }
.ggai-panel {
  position: absolute; top: 100%; left: 0; z-index: 4; margin-top: .5rem; width: 24rem; max-width: calc(100vw - 2rem); max-height: min(38rem, calc(100vh - 5rem)); overflow-y: auto;
  display: flex; flex-direction: column; gap: 1.125rem; padding: 1rem; border-radius: .75rem; font-size: .875rem; line-height: 1.35;
  background: #1f1a47; box-shadow: inset 0 1px 0 rgba(255, 255, 255, .1), inset 0 2px 8px rgba(93, 81, 182, .5), 0 4px 8px rgba(16, 16, 28, .5);
  scrollbar-width: thin; scrollbar-color: #5d51b6 transparent; animation: ggai-in .2s ease;
}
.ggai-panel p { margin: 0; }
.ggai-head { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
.ggai-section { display: flex; flex-direction: column; gap: .5rem; }
.ggai-title { font-weight: 700; font-style: italic; }
.ggai-title--big { font-size: 1.125rem; }
.ggai-hint { color: rgba(255, 255, 255, .65); font-size: .8125rem; }
.ggai-hint a { color: #c1b0ff; }
.ggai-row { display: flex; align-items: center; gap: .75rem; }
.ggai-row > .ggai-hint:first-child { flex: 1; }
.ggai-link { padding: .125rem 0; border: 0; background: none; color: #c1b0ff; font-size: .8125rem; font-weight: 700; }
.ggai-link:hover { color: #fff; }
.ggai-switch { position: relative; flex: none; width: 2.75rem; height: 1.5rem; border: 0; border-radius: 1rem; background: rgba(16, 16, 28, .7); box-shadow: inset 0 1px 3px rgba(0, 0, 0, .5); transition: background .15s; }
.ggai-switch::after { content: ""; position: absolute; top: .1875rem; left: .1875rem; width: 1.125rem; height: 1.125rem; border-radius: 50%; background: #fff; transition: translate .15s; }
.ggai-switch[aria-checked="true"] { background: #6cb928; }
.ggai-switch[aria-checked="true"]::after { translate: 1.25rem; }
.ggai-panel input, .ggai-panel textarea {
  flex: 1; width: 100%; min-width: 0; padding: .5rem .75rem; border: 1px solid rgba(255, 255, 255, .15); border-radius: .5rem;
  background: rgba(16, 16, 28, .5); color: #fff; font: inherit; resize: vertical;
}
.ggai-panel ::placeholder { color: rgba(255, 255, 255, .5); }
.ggai-form { display: flex; flex-direction: column; gap: .5rem; }
.ggai-chips { display: flex; flex-wrap: wrap; gap: .375rem; }
.ggai-chip { padding: .3125rem .625rem; border: 1px solid rgba(255, 255, 255, .18); border-radius: 1rem; background: none; color: rgba(255, 255, 255, .65); font-size: .8125rem; line-height: 1.2; }
.ggai-chip:hover { border-color: #9780ff; color: #fff; }
.ggai-chip[aria-pressed="true"] { border-color: #7950e5; background: #4e2499; color: #fff; }
.ggai-chip-group { display: inline-flex; align-items: center; }
.ggai-chip__remove { padding: .125rem .375rem; border: 0; background: none; color: rgba(255, 255, 255, .65); font-size: 1rem; line-height: 1; }
.ggai-chip__remove:hover { color: #fff; }
.ggai-segments { display: flex; padding: .25rem; border-radius: 2rem; background: rgba(16, 16, 28, .5); }
.ggai-segments button { flex: 1; padding: .375rem; border: 0; border-radius: 2rem; background: none; color: rgba(255, 255, 255, .65); font-size: .8125rem; font-weight: 700; font-style: italic; }
.ggai-segments button[aria-checked="true"] { background: #4e2499; color: #fff; box-shadow: inset 0 1px 0 rgba(255, 255, 255, .2); }
.ggai-button { display: inline-block; padding: .5rem 1rem; border: 0; border-radius: 3.75rem; background: #6cb928; color: #fff; font-size: .875rem; line-height: 1.25; font-weight: 700; font-style: italic; text-decoration: none; white-space: nowrap; }
.ggai-button:hover { filter: brightness(1.1); }
.ggai-button--quiet { background: rgba(255, 255, 255, .14); }

/* In the round. GeoGuessr's compass, map and score are above this. */
.ggai-overlay { position: absolute; inset: 0; z-index: 3; display: flex; align-items: center; justify-content: center; overflow: hidden; background: radial-gradient(ellipse at 50% 40%, #241d50, #0c0b16 75%); }
.ggai-overlay p { margin: 0; }
.ggai-overlay__canvas { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.ggai-overlay__caption { position: absolute; top: 5.25rem; left: 1.125rem; padding: .375rem .875rem; border-radius: 2rem; background: rgba(16, 16, 28, .6); font-size: .9375rem; font-weight: 700; font-style: italic; }
.ggai-overlay__pending { display: flex; align-items: center; gap: .75rem; font-size: 1.25rem; font-weight: 700; font-style: italic; }
.ggai-overlay__error { max-width: 30rem; margin: 1rem; padding: 1.25rem 1.5rem; border-radius: .75rem; background: #1f1a47; text-align: center; font-size: 1rem; line-height: 1.4; }
.ggai-overlay__actions { display: flex; flex-wrap: wrap; justify-content: center; gap: .75rem; margin-top: 1rem; }
.ggai-overlay:not([data-status="done"]) :is(.ggai-overlay__canvas, .ggai-overlay__caption),
.ggai-overlay:not([data-status="painting"]) .ggai-overlay__pending,
.ggai-overlay:not([data-status="error"]) .ggai-overlay__error { display: none; }
.ggai-spinner { width: 1.375rem; height: 1.375rem; border: 3px solid rgba(255, 255, 255, .25); border-top-color: #9780ff; border-radius: 50%; animation: ggai-spin .8s linear infinite; }

/* Results */
.ggai-shelf { position: fixed; z-index: 20; display: flex; gap: .75rem; animation: ggai-in .3s ease; }
.ggai-shelf--round { top: 5.25rem; left: 1.125rem; }
.ggai-shelf--final { left: 50%; translate: -50%; max-width: calc(100vw - 2rem); }
.ggai-card { display: flex; flex-direction: column; min-width: 0; padding: .25rem; border: 0; border-radius: .75rem; background: #1f1a47; color: #fff; box-shadow: 0 4px 12px rgba(16, 16, 28, .5); transition: transform .15s; }
.ggai-card:hover { transform: scale(1.04); }
.ggai-card img { display: block; width: 100%; aspect-ratio: 16 / 9; border-radius: .5rem; object-fit: cover; }
.ggai-card span { padding: .375rem .375rem .25rem; overflow: hidden; font-size: .8125rem; font-weight: 700; font-style: italic; text-align: left; text-overflow: ellipsis; white-space: nowrap; }
.ggai-shelf--round .ggai-card { width: clamp(11rem, 16vw, 18rem); }
.ggai-shelf--final .ggai-card { width: clamp(4rem, min(11vw, 19vh), 13rem); }
.ggai-viewer { position: fixed; inset: 0; z-index: 10000; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1rem; padding: 1rem; background: rgba(12, 11, 22, .92); animation: ggai-in .15s ease; }
.ggai-viewer__stage { position: relative; overflow: hidden; max-width: 100%; border-radius: .75rem; user-select: none; }
.ggai-viewer__stage img { display: block; max-width: 100%; max-height: calc(100vh - 6.5rem); }
.ggai-viewer__stage .ggai-viewer__painting { position: absolute; inset: 0; width: 100%; height: 100%; max-height: none; object-fit: cover; clip-path: inset(0 calc(100% - var(--split)) 0 0); }
.ggai-viewer__divider { position: absolute; top: 0; bottom: 0; left: var(--split); width: 3px; margin-left: -1.5px; background: #fff; pointer-events: none; }
.ggai-viewer__divider::after { content: "‹ ›"; position: absolute; top: 50%; left: 50%; translate: -50% -50%; width: 2.5rem; height: 2.5rem; border-radius: 50%; background: #fff; color: #4e2499; font-size: 1.125rem; font-weight: 700; line-height: 2.25rem; text-align: center; }
.ggai-viewer__stage input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: ew-resize; }
.ggai-viewer__stage:has(input:focus-visible) { outline: 2px solid #c1b0ff; outline-offset: 2px; }
.ggai-viewer__tag { position: absolute; bottom: .75rem; padding: .25rem .625rem; border-radius: 1rem; background: rgba(16, 16, 28, .6); font-size: .8125rem; font-weight: 700; font-style: italic; }
.ggai-viewer__tag--left { left: .75rem; }
.ggai-viewer__tag--right { right: .75rem; }
.ggai-viewer__bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: .75rem; }
@keyframes ggai-in { from { opacity: 0; transform: translateY(-.25rem); } }
@keyframes ggai-spin { to { transform: rotate(1turn); } }
@media (prefers-reduced-motion: reduce) { .ggai-anchor *, .ggai-shelf, .ggai-viewer { animation: none !important; transition: none !important; } }
`

  function start() {
    document.documentElement.append(h('style', { textContent: CSS }))
    document.addEventListener('click', onStartClick, true)
    new MutationObserver((records) => {
      if (records.some((record) => !isOurs(record.target))) scheduleSync()
    }).observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['aria-selected']
    })
    // Address changes that come without a change in the page.
    setInterval(() => gameToken() !== lastToken && scheduleSync(), 250)
    scheduleSync()
  }

  if (document.documentElement) start()
  else {
    const observer = new MutationObserver(() => {
      if (!document.documentElement) return
      observer.disconnect()
      start()
    })
    observer.observe(document, { childList: true })
  }
})()
