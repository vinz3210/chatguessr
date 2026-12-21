<template>
  <div :class="['cg-frame-container', { hidden: gameState === 'none', 'peephole-active': peepholeVisible }]">
    <div
      v-if="peepholeVisible"
      class="cg-peephole-mask"
      :style="{
        '--peephole-x': `${peepholeX}%`,
        '--peephole-y': `${peepholeY}%`,
        '--peephole-radius': `${peepholeRadius}vmin`
      }"
    />
    <transition name="scoreboard_modal">
      <div v-show="widgetVisibility.scoreboardAndGgInterfaceVisible" style="position: absolute; z-index: 24;">
        <Scoreboard
          ref="scoreboard"
          :game-state
          :is-multi-guess
          :is-b-r-mode
          :mode-help
          :scoring-mode
          :progressive-zoom-enabled
          :progressive-zoom-round
          :on-round-result-row-click
          :on-game-result-row-click
        />
      </div>
    </transition>
    <div id="debugElement" style="background: hotpink; position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); padding: 1.5rem; display:none;">
      <b>Debug stuff!</b>
      <div id="map" style="height: 400px; width: 100%;"></div>
    <div id="pano" style="height: 400px; width: 100%;"></div>


    </div>
    <Timer
      :game-state
      :class="{ hidden: gameState !== 'in-round' || !widgetVisibility.timerVisible }"
    />
  </div>

  <div :class="['cg-menu', { 'peephole-active': peepholeVisible, 'outside-game': gameState === 'none' }]">
    <button
      :class="['cg-button', twitchConnectionState.state]"
      title="Settings"
      @click="settingsVisible = true"
    >
      <IconGear />
    </button>

    <button
      v-if="isVisible('leaderboard')"
      class="cg-button"
      title="Show/Hide Leaderboard"
      :style="{ order: orderOf('leaderboard') }"
      @click="leaderboardVisible = true"
    >
      <IconLeaderboard />
    </button>

    <button
      v-if="isVisible('scoreboard')"
      class="cg-button"
      title="Show/Hide Scoreboard"
      :style="{ order: orderOf('scoreboard') }"
      :hidden="gameState === 'none'"
      @click="widgetVisibility.scoreboardAndGgInterfaceVisible = !widgetVisibility.scoreboardAndGgInterfaceVisible"
    >
      <IconScoreboardVisible v-if="widgetVisibility.scoreboardAndGgInterfaceVisible" />
      <IconScoreboardHidden v-else />
    </button>

    <button
      v-if="isVisible('timer')"
      class="cg-button"
      title="Show/Hide Timer"
      :style="{ order: orderOf('timer') }"
      :hidden="gameState === 'none'"
      @click="widgetVisibility.timerVisible = !widgetVisibility.timerVisible"
    >
      <IconTimerVisible v-if="widgetVisibility.timerVisible" />
      <IconTimerHidden v-else />
    </button>

    <button
      v-if="isVisible('randomplonk')"
      class="cg-button"
      title="Randomplonk for Streamer"
      :style="{ order: orderOf('randomplonk') }"
      :hidden="gameState === 'none'"
      @click="onStreamerRandomplonk"
    >
      <IconDice />
    </button>

    <button
      v-if="isVisible('center')"
      class="cg-button"
      title="Center view"
      :style="{ order: orderOf('center') }"
      :hidden="!satelliteMode.value.enabled || gameState !== 'in-round'"
      @click="onClickCenterSatelliteView"
    >
      <IconStartFlag />
    </button>

    <button
      v-if="isVisible('spin')"
      class="cg-button"
      title="Spin 360° Left"
      :style="{ order: orderOf('spin') }"
      :hidden="gameState !== 'in-round'"
      @click="onSpinLeft360"
    >
      <IconRotateRight />
    </button>

    <button
      v-if="isVisible('unblink')"
      class="cg-button"
      title="unblink"
      :style="{ order: orderOf('unblink') }"
      :hidden="!blinkMode.value.enabled || gameState !== 'in-round'"
      @click="onClickUnblink"
    >
      <IconEyeShut />
    </button>
  </div>

  <AiDescriptionOverlay
    :game-state
    :settings-visible
    :get-street-view="() => MWStreetViewInstance"
  />

  <AiPaintingOverlay
    :game-state
    :settings-visible
    :get-street-view="() => MWStreetViewInstance"
  />

  <Suspense>
    <Modal :is-visible="settingsVisible" @close="settingsVisible = false">
      <Settings
        :socket-connection-state
        :twitch-connection-state
        @peephole-settings-change="onPeepholeSettingsChange"
        @progressive-zoom-settings-change="onProgressiveZoomSettingsChange"
      />
    </Modal>
  </Suspense>

  <Suspense>
    <Modal :is-visible="leaderboardVisible" @close="leaderboardVisible = false">
      <Leaderboard />
    </Modal>
  </Suspense>
</template>

<script lang="ts" setup>
import { shallowRef, reactive, onMounted, onBeforeUnmount, watch, computed } from 'vue'
import { useStyleTag } from '@vueuse/core'
import { getLocalStorage, setLocalStorage } from '@/useLocalStorage'

import Settings from './Settings.vue'
import Modal from './ui/Modal.vue'
import Scoreboard from './Scoreboard.vue'
import Leaderboard from './Leaderboard/Leaderboard.vue'
import Timer from './Timer.vue'
import AiDescriptionOverlay from './AiDescriptionOverlay.vue'
import AiPaintingOverlay from './AiPaintingOverlay.vue'

import IconDice from '@/assets/icons/dice.svg'
import IconRotateRight from '@/assets/icons/rotate-right.svg'
import IconGear from '@/assets/icons/gear.svg'
import IconLeaderboard from '@/assets/icons/leaderboard.svg'
import IconTimerVisible from '@/assets/icons/timer_visible.svg'
import IconTimerHidden from '@/assets/icons/timer_hidden.svg'
import IconScoreboardVisible from '@/assets/icons/scoreboard_visible.svg'
import IconScoreboardHidden from '@/assets/icons/scoreboard_hidden.svg'
import IconStartFlag from '@/assets/icons/start_flag.svg'
import IconEyeShut from '@/assets/icons/eye_shut.svg'
import { rendererApi } from '../rendererApi'
import { useMenuButtons } from '../useMenuButtons'
import { progressiveZoomLevel } from '../progressiveZoomVisual'
import { installFaceNorthShortcut } from '../faceNorthShortcut'
import type PostProcessingController from '../mods/extenssr/post_processing_controller'
const { chatguessrApi } = window

// probably not necessary
// defineOptions({
//   inheritAttrs: false
// })

const { isVisible, orderOf } = useMenuButtons()

const scoreboard = shallowRef<InstanceType<typeof Scoreboard> | null>(null)
const settingsVisible = shallowRef(false)
const leaderboardVisible = shallowRef(false)

const gameState = shallowRef<GameState>('none')
const isMultiGuess = shallowRef<boolean>(false)
const isBRMode = shallowRef<boolean>(false)
const modeHelp = shallowRef<string[]>([])
const scoringMode = shallowRef<ScoringMode>('off')
const guessMarkersLimit = shallowRef<number | null>(null)
const currentLocation = shallowRef<LatLng | null>(null)
const gameResultLocations = shallowRef<Location_[] | null>(null)
const peepholeEnabled = shallowRef(false)
const peepholeSize = shallowRef<Settings['peepholeSize']>('small')
const peepholeX = shallowRef(50)
const peepholeY = shallowRef(50)
const peepholeVisible = computed(() => peepholeEnabled.value && gameState.value === 'in-round')
const peepholeRadius = computed(() => ({ tiny: 4, small: 7, medium: 11, large: 16 })[peepholeSize.value])
const progressiveZoomEnabled = shallowRef(false)
const progressiveZoomRound = shallowRef<{ startedAt: number; durationMs: number } | null>(null)
let progressiveZoomFrame: number | null = null
let progressiveZoomPending = false
let progressiveZoomListener: { remove: () => void } | null = null
let progressiveZoomRequest = 0
let controlledPanorama: typeof MWStreetViewInstance | null = null
let previousZoomOptions: { zoomControl: boolean; scrollwheel: boolean; disableDoubleClickZoom: boolean } | null = null
let earlyRevealArmed = false
let earlyRevealStartedAt: number | null = null
let earlyRevealNormalZoom = 1
let earlyRevealFallback: ReturnType<typeof setTimeout> | null = null

function stopProgressiveZoom() {
  progressiveZoomRequest++
  if (progressiveZoomFrame !== null) cancelAnimationFrame(progressiveZoomFrame)
  progressiveZoomFrame = null
  progressiveZoomPending = false
  progressiveZoomRound.value = null
  progressiveZoomListener?.remove()
  progressiveZoomListener = null
  if (controlledPanorama && previousZoomOptions) controlledPanorama.setOptions(previousZoomOptions)
  controlledPanorama = null
  previousZoomOptions = null
  earlyRevealArmed = false
  earlyRevealStartedAt = null
  if (earlyRevealFallback !== null) clearTimeout(earlyRevealFallback)
  earlyRevealFallback = null
}

function beginEarlyReveal(panorama: google.maps.StreetViewPanorama) {
  if (!earlyRevealArmed || !progressiveZoomEnabled.value) return
  earlyRevealArmed = false
  earlyRevealNormalZoom = panorama.getZoom() ?? 1
  earlyRevealStartedAt = Date.now()
  const timerSettings = getLocalStorage('cg_timer__settings', { timeLimit: 90 })
  const durationMs = Math.max(5, Number(timerSettings.timeLimit) || 90) * 1000
  const tick = () => {
    if (earlyRevealStartedAt === null || !progressiveZoomEnabled.value) return
    const currentPanorama = MWStreetViewInstance ?? panorama
    const elapsedMs = Date.now() - earlyRevealStartedAt
    const zoom = progressiveZoomLevel(earlyRevealNormalZoom, elapsedMs, durationMs)
    if (Math.abs(currentPanorama.getZoom() - zoom) > 0.001) currentPanorama.setZoom(zoom)
    if (elapsedMs < durationMs) progressiveZoomFrame = requestAnimationFrame(tick)
    else progressiveZoomFrame = null
  }
  tick()
}

function armEarlyReveal() {
  if (gameState.value === 'in-round' && progressiveZoomRound.value) return
  stopProgressiveZoom()
  progressiveZoomEnabled.value = true
  earlyRevealArmed = true
  // GeoGuessr can reuse a panorama between rounds without calling setPano.
  earlyRevealFallback = setTimeout(() => {
    if (MWStreetViewInstance) beginEarlyReveal(MWStreetViewInstance)
  }, 2500)
}

onBeforeUnmount(chatguessrApi.onProgressiveZoomLoading(armEarlyReveal))

function onProgressiveZoomSettingsChange(enabled: boolean) {
  progressiveZoomEnabled.value = enabled
  if (!enabled) stopProgressiveZoom()
  else if (gameState.value === 'in-round' && currentLocation.value) startProgressiveZoom(currentLocation.value)
}

function startProgressiveZoom(location: Location_ | LatLng | null) {
  const visualStartedAt = earlyRevealStartedAt
  const visualNormalZoom = earlyRevealNormalZoom
  stopProgressiveZoom()
  if (!progressiveZoomEnabled.value || !location) return
  const request = progressiveZoomRequest
  progressiveZoomPending = true
  const normalZoom = 'zoom' in location && typeof location.zoom === 'number' ? location.zoom : visualNormalZoom
  const initialZoom = Math.max(4, normalZoom)
  const roundEventAt = Date.now()
  const timerSettings = getLocalStorage('cg_timer__settings', { timeLimit: 90 })
  const timeLimit = Number(timerSettings.timeLimit)
  const durationMs = Math.max(5, timeLimit || 90) * 1000
  const localRound = { startedAt: visualStartedAt ?? roundEventAt, durationMs }
  progressiveZoomRound.value = localRound

  const beginReveal = async (timeLimit: number) => {
    let round: { startedAt: number; durationMs: number } | null
    try {
      round = await chatguessrApi.startProgressiveZoomRound(timeLimit, visualStartedAt ?? undefined)
    } catch (error) {
      console.error('Could not start progressive zoom', error)
      return
    } finally {
      if (request === progressiveZoomRequest) progressiveZoomPending = false
    }
    if (!round || request !== progressiveZoomRequest || !progressiveZoomEnabled.value || gameState.value !== 'in-round') return
    progressiveZoomRound.value = round
  }

  const animateReveal = () => {
    let attachedPanorama: typeof MWStreetViewInstance | null = null
    let expectedZoom = initialZoom
    const updateZoom = () => {
      if (gameState.value !== 'in-round' || !progressiveZoomEnabled.value) {
        stopProgressiveZoom()
        return
      }
      const panorama = MWStreetViewInstance
      if (!panorama) {
        progressiveZoomFrame = requestAnimationFrame(updateZoom)
        return
      }
      if (panorama !== attachedPanorama) {
        progressiveZoomListener?.remove()
        if (controlledPanorama && previousZoomOptions) controlledPanorama.setOptions(previousZoomOptions)
        previousZoomOptions = {
          zoomControl: panorama.get('zoomControl'),
          scrollwheel: panorama.get('scrollwheel'),
          disableDoubleClickZoom: panorama.get('disableDoubleClickZoom')
        }
        controlledPanorama = panorama
        panorama.setOptions({ zoomControl: false, scrollwheel: false, disableDoubleClickZoom: true })
        attachedPanorama = panorama
      }
      const round = progressiveZoomRound.value ?? localRound
      const elapsedMs = Date.now() - round.startedAt
      const progress = Math.max(0, Math.min(1, elapsedMs / round.durationMs))
      expectedZoom = progressiveZoomLevel(normalZoom, elapsedMs, round.durationMs)
      const zoom = panorama.getZoom()
      if (typeof zoom !== 'number' || Math.abs(zoom - expectedZoom) > 0.001) panorama.setZoom(expectedZoom)
      if (progress === 1) {
        progressiveZoomFrame = null
        progressiveZoomListener = panorama.addListener('zoom_changed', () => {
          if (Math.abs(panorama.getZoom() - normalZoom) > 0.02) panorama.setZoom(normalZoom)
        })
      } else {
        progressiveZoomFrame = requestAnimationFrame(updateZoom)
      }
    }
    updateZoom()
  }
  // The visual reveal starts without waiting for panorama status or scoring IPC.
  animateReveal()
  void beginReveal(timeLimit)
}

function onPeepholeSettingsChange(enabled: boolean, size: Settings['peepholeSize']) {
  if (enabled && (!peepholeEnabled.value || size !== peepholeSize.value)) centerPeephole()
  peepholeEnabled.value = enabled
  peepholeSize.value = size
}

function centerPeephole() {
  peepholeX.value = 50
  peepholeY.value = 50
}

onMounted(async () => {
  const settings = await chatguessrApi.getSettings()
  onPeepholeSettingsChange(settings.peepholeModeEnabled, settings.peepholeSize)
  onProgressiveZoomSettingsChange(settings.progressiveZoomModeEnabled)
  if (settings.progressiveZoomModeEnabled && window.location.pathname.includes('/game/') && gameState.value !== 'in-round') armEarlyReveal()
})
watch(gameState, (state) => {
  if (state !== 'in-round') stopProgressiveZoom()
})
onBeforeUnmount(stopProgressiveZoom)

var MWStreetViewInstance
installStreetViewCapture()
onBeforeUnmount(installFaceNorthShortcut(() => MWStreetViewInstance))

function installStreetViewCapture() {
  let observer: MutationObserver | null = null
  let poll: ReturnType<typeof setInterval> | null = null
  const watchedScripts = new WeakSet<HTMLScriptElement>()
  const watchedPanoramas = new WeakSet<google.maps.StreetViewPanorama>()
  const ignoredPanoramas = new WeakSet<google.maps.StreetViewPanorama>()
  const rememberPanorama = (panorama: google.maps.StreetViewPanorama) => {
    if (ignoredPanoramas.has(panorama)) return
    MWStreetViewInstance = panorama
    if (!watchedPanoramas.has(panorama)) {
      watchedPanoramas.add(panorama)
      panorama.addListener('pano_changed', () => beginEarlyReveal(panorama))
      panorama.addListener('status_changed', () => {
        if (panorama.getStatus() === google.maps.StreetViewStatus.OK) beginEarlyReveal(panorama)
      })
    }
    beginEarlyReveal(panorama)
  }

  const install = () => {
    if (typeof google === 'undefined' || !google.maps?.StreetViewPanorama) return false
    const Original = google.maps.StreetViewPanorama as typeof google.maps.StreetViewPanorama & { __cgCaptured?: boolean }
    if (Original.__cgCaptured) return true

    const setPano = Original.prototype.setPano
    Original.prototype.setPano = function (pano: string) {
      const result = setPano.call(this, pano)
      rememberPanorama(this)
      return result
    }
    const setPosition = Original.prototype.setPosition
    Original.prototype.setPosition = function (position: google.maps.LatLng | google.maps.LatLngLiteral | null) {
      const result = setPosition.call(this, position)
      rememberPanorama(this)
      return result
    }
    const setZoom = Original.prototype.setZoom
    Original.prototype.setZoom = function (zoom: number) {
      const result = setZoom.call(this, zoom)
      rememberPanorama(this)
      return result
    }
    class CapturedStreetViewPanorama extends Original {
      constructor(...args: ConstructorParameters<typeof google.maps.StreetViewPanorama>) {
        super(...args)
        if (args[0] instanceof HTMLElement && args[0].closest('#debugElement, [data-cg-ignore-panorama]')) {
          ignoredPanoramas.add(this)
          return
        }
        rememberPanorama(this)
      }
    }
    ;(CapturedStreetViewPanorama as typeof Original).__cgCaptured = true
    google.maps.StreetViewPanorama = CapturedStreetViewPanorama
    observer?.disconnect()
    if (poll !== null) clearInterval(poll)
    return true
  }

  if (install()) return

  const watchScript = (script: HTMLScriptElement) => {
    if (watchedScripts.has(script) || !script.src.startsWith('https://maps.googleapis.com/')) return
    watchedScripts.add(script)
    const oldOnload = script.onload
    script.onload = function (event) {
      install()
      return oldOnload?.call(this, event)
    }
    script.addEventListener('load', install)
  }
  document.querySelectorAll('script[src^="https://maps.googleapis.com/"]').forEach((script) => watchScript(script as HTMLScriptElement))
  observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node instanceof HTMLScriptElement) watchScript(node)
      }
    }
  })
  observer.observe(document.documentElement, { childList: true, subtree: true })
  poll = setInterval(install, 50)
  onBeforeUnmount(() => {
    observer?.disconnect()
    if (poll !== null) clearInterval(poll)
  })
}
let spinInterval: NodeJS.Timeout | null = null

// Make sure game mode is not set to 'challenge'
setLocalStorage('quickplay-playtype', 'single')

// Make sure game mode is not set to 'challenge'
setLocalStorage('quickplay-playtype', 'single')

const widgetVisibility = reactive(
  getLocalStorage('cg_widget__visibility', {
    scoreboardVisible: true,
    scoreboardAndGgInterfaceVisible: true,
    timerVisible: true
  })
)
watch(widgetVisibility, () => {
  setLocalStorage('cg_widget__visibility', widgetVisibility)
  if(!widgetVisibility.scoreboardAndGgInterfaceVisible) {
    gameStatusRemover.load()
  }
  else {
    gameStatusRemover.unload()
  }
})

// removing game status element and map
const gameStatusRemover = useStyleTag('[class^="game_status"], [class^="game_guessMap"] { display: none; }', {
  id: 'cg-game-status-remover',
  manual: true
})



const satelliteMode = {
  get value(): { enabled: boolean } {
    return getLocalStorage('cg_satelliteMode__settings', { enabled: false })
  }
}

const blinkMode = {
  get value(): { enabled: boolean } {
    return getLocalStorage('cg_blinkMode__settings', { enabled: false })
  }
}

// Remove the game's own markers while on a results screen (where we draw our own)
const markerRemover = useStyleTag(
  '[data-qa="result-view-top"] [data-qa="guess-marker"], [class^="coordinate-result-map_line__"] { display: none; }',
  {
    id: 'cg-marker-remover',
    manual: true
  }
)
const removeMarkers = computed(
  () => gameState.value === 'round-results' || gameState.value === 'game-results'
)
watch(
  removeMarkers,
  (load) => {
    if (load) {
      markerRemover.load()
    } else {
      markerRemover.unload()
    }
  },
  { immediate: true }
)

// Remove the game's controls when in satellite mode.
const gameControlsRemover = useStyleTag(
  '[class^="styles_columnTwo__"], [class^="styles_controlGroup__"], [data-qa="compass"], [class^="panorama-compass_"] { display: none !important; }',
  {
    id: 'cg-game-controls-remover',
    manual: true
  }
)
// `satelliteMode` is not actually reactive, but the actual change we're interested in is in `gameState` anyways.
const removeGameControls = computed(() => gameState.value !== 'none' && satelliteMode.value.enabled)
watch(
  removeGameControls,
  (load) => {
    if (load) {
      gameControlsRemover.load()
    } else {
      gameControlsRemover.unload()
    }
  },
  { immediate: true }
)



async function showRandomMultiMessageInScoreboard(){
  await chatguessrApi.getSettings().then((settings) => {
    if(settings.showRandomMultisOnlyAtEndOfRound)
      document.querySelector('.scoreboard')?.querySelectorAll("span").forEach((el) => {
        if (el.innerText.includes("Random Multi")) {
          el.style.display = "block"
        }
      })
  })
}

onBeforeUnmount(
  chatguessrApi.onGameStarted(async(_isMultiGuess, _isBRMode, _modeHelp, restoredGuesses, location, _scoringMode) => {
    

    isMultiGuess.value = _isMultiGuess
    isBRMode.value = _isBRMode
    console.log("Frame: onGameStarted", { isMultiGuess: _isMultiGuess, isBRMode: _isBRMode })
    console.log("Frame: scoreboard ref", scoreboard.value)
    console.log("isBRMode", isBRMode.value)
    
    modeHelp.value = _modeHelp
    scoringMode.value = _scoringMode ?? 'off'
    gameState.value = 'in-round'
    centerPeephole()
    window.ppController?.reshuffleTileReveal()
    


    currentLocation.value = location
    startProgressiveZoom(location)
    if (satelliteMode.value.enabled) {
      rendererApi.showSatelliteMap(location)
    } else {
      rendererApi.hideSatelliteMap()
    }
    
    scoreboard.value!.onStartRound()
    if (restoredGuesses.length > 0) {
      if (isMultiGuess.value) {
        scoreboard.value!.restoreMultiGuesses(restoredGuesses as Player[])
      } else {
        scoreboard.value!.restoreGuesses(restoredGuesses as RoundResult[])
      }
    }
    rotationFunction()

    sendPano()
  })
)

onBeforeUnmount(
  chatguessrApi.onRoundStarted(async(_modeHelp, _scoringMode) => {
    modeHelp.value = _modeHelp
    scoringMode.value = _scoringMode ?? 'off'
    // 'round-started' comes from "did-frame-finish-load", which also fires on the round results
    // screen once the game already knows the next round (e.g. when the map type changes, or when
    // AI Painting Mode loads the next round's Street View in the background). Switching to
    // 'in-round' there would start the next round's timer and hide the round's results. The next
    // round starts with 'next-round' instead.
    if (gameState.value === 'round-results') return
    gameState.value = 'in-round'
    centerPeephole()
    window.ppController?.reshuffleTileReveal()
    }
  )
)

// send pano to backend
function sendPano() {
  window.setTimeout(() => {
    let pano = MWStreetViewInstance.getPano()
    chatguessrApi.sendPano(pano)
  }, 500)
}
function getClosestHeadingPano(currentHeading: number, streetViewInstance): string | boolean{
  let links = streetViewInstance.getLinks()
  let linksByDistance: { heading: number, distance: number, panoId: string }[] = []
  links.map(link=>{
    let heading = link.heading
    let distance = Math.abs(heading - currentHeading)
    linksByDistance.push({heading: heading, distance: distance, panoId: link.pano})
  })
  let closestDistance = Math.min(...linksByDistance.map(link=>link.distance))
  if(closestDistance > 60){
    return false
  }
  let closestLink = linksByDistance.find(link=>link.distance === closestDistance)
  if(!closestLink) return false
  return closestLink.panoId
}
async function rotationFunction(){
      const settings = await chatguessrApi.getSettings()

    // Nobody sees the spin in the AI modes, and it would blur the panorama capture.
    if (settings.autorotateAtStart && !settings.aiDescriptionMode && !settings.aiPaintingMode) {
      setTimeout(() => {
        console.log("!!!!!!!!!!!!!!!")
        onSpinLeft360()
      }, 1000)
    }
}

onBeforeUnmount(
  chatguessrApi.onStartRound(async(_isMultiGuess, location) => {
        // console.log all settings
    gameState.value = 'in-round'
    currentLocation.value = location
    startProgressiveZoom(location)
    centerPeephole()
    window.ppController?.reshuffleTileReveal()
    rendererApi.clearMarkers()
    scoreboard.value!.onStartRound()
    try{
      sendPano()
    }catch(e){
      console.error(e)
    }
    rotationFunction()
  })
)
onBeforeUnmount(
  chatguessrApi.onRefreshRound(async(location) => {

    // this condition prevents gameState to switch to 'in-round' if 'onRefreshRound' is triggered (happens sometimes) on round results screen
    // this is because of "did-frame-finish-load" based logic, ideally we would want something else
    if (gameState.value !== 'round-results') gameState.value = 'in-round'
    //console.log(settings, "settings")
    currentLocation.value = location
    if (gameState.value === 'in-round' && !progressiveZoomPending && progressiveZoomFrame === null && !progressiveZoomListener) startProgressiveZoom(location)
    if (satelliteMode.value.enabled) {
      rendererApi.showSatelliteMap(location)
    }
    
  })
)
declare global {
  interface Window {
    initialize: () => void;
    ppController?: PostProcessingController | null
  }
}
onBeforeUnmount(
  chatguessrApi.onMoveForward(() => {
    // get latlng of pano in front of us
    let pov = MWStreetViewInstance.getPov()
    console.log("initial heading", pov.heading)
    let pano = getClosestHeadingPano(pov.heading, MWStreetViewInstance)
    if(!pano) return
    console.log("closest heading", pano)
    MWStreetViewInstance.setPano(pano)
    console.log(MWStreetViewInstance, "MWStreetViewInstance")

return 0



    function initialize() {
  let fenway = { lat: 48.196102579488475, lng: 16.21028423309326};
  const mapElement = document.getElementById("map") as HTMLElement;
  const map = new google.maps.Map(mapElement, {
    center: fenway,
    zoom: 14
  });
  const panoElement = document.getElementById("pano") as HTMLElement;






const request = {
  location: fenway,
  preference: google.maps.StreetViewPreference.NEAREST, // Set the preference
  radius: 5000 // Search within a 50-meter radius
};

const streetViewService = new google.maps.StreetViewService();
let closestPanoId;
let lat;
let lng;
streetViewService.getPanorama(request, (panoramaData, status) => {
  console.log("panoramaData", panoramaData)
  console.log("status", status)
  if (status === google.maps.StreetViewStatus.OK) {
    console.log("panoramaData", panoramaData)
    if(!panoramaData) return
    if(!panoramaData.location) return
    closestPanoId = panoramaData.location.pano;
    if(!panoramaData.location.latLng) return
    lat = panoramaData.location.latLng.lat();
    lng = panoramaData.location.latLng.lng();
    console.log('Closest Street View panorama ID:', closestPanoId);
    fenway = { lat: lat, lng: lng};
console.log("fenway", fenway)


const panorama = new google.maps.StreetViewPanorama(
    panoElement,
    {
      position: fenway,
      pov: {
        heading: 34,
        pitch: 10
      },
      
    }
  );
  map.setStreetView(panorama);

  } else {
    console.error('Street View data is not available for this location.');
  }
});





}

window.initialize = initialize
window.initialize()
console.log("after init")

    })
)


onBeforeUnmount(
  
chatguessrApi.onMoveBackward(()=>{
  let pov = MWStreetViewInstance.getPov()
  let heading = (pov.heading + 180) % 360
  let pano = getClosestHeadingPano(heading, MWStreetViewInstance)
  if(!pano) return
  MWStreetViewInstance.setPano(pano)
  })
)

onBeforeUnmount(
  chatguessrApi.onPanLeft((degrees) => {
    let pov = MWStreetViewInstance.getPov()
    let heading = pov.heading
    let pitch = pov.pitch
    let newHeading = heading - degrees
    MWStreetViewInstance.setPov({heading: newHeading, pitch: pitch})
  })
)
onBeforeUnmount(
  chatguessrApi.onPanRight((degrees) => {
    let pov = MWStreetViewInstance.getPov()
    let heading = pov.heading
    let pitch = pov.pitch
    let newHeading = heading + degrees
    MWStreetViewInstance.setPov({heading: newHeading, pitch: pitch})
  })
)
onBeforeUnmount(
  chatguessrApi.onPanUp((degrees) => {
    let pov = MWStreetViewInstance.getPov()
    let heading = pov.heading
    let pitch = pov.pitch
    let newPitch = pitch + degrees
    
    if(newPitch > 89) newPitch = 89
    MWStreetViewInstance.setPov({heading: heading, pitch: newPitch})
  })
)
onBeforeUnmount(
  chatguessrApi.onPanDown((degrees) => {
    let pov = MWStreetViewInstance.getPov()
    let heading = pov.heading
    let pitch = pov.pitch
    let newPitch = pitch - degrees
    if(newPitch < -89) newPitch = -89
    MWStreetViewInstance.setPov({heading: heading, pitch: newPitch})
  })
)
onBeforeUnmount(
  chatguessrApi.onZoomIn((value) => {
    if (progressiveZoomEnabled.value && gameState.value === 'in-round') return
    let zoom = MWStreetViewInstance.getZoom()
    let newZoom = zoom + value
    MWStreetViewInstance.setZoom(newZoom)
  })
)
onBeforeUnmount(
  chatguessrApi.onZoomOut((value) => {
    if (progressiveZoomEnabled.value && gameState.value === 'in-round') return
    let zoom = MWStreetViewInstance.getZoom()
    let newZoom = zoom - value
    MWStreetViewInstance.setZoom(newZoom)
  })
)
onBeforeUnmount(
  chatguessrApi.onResetView((location, canMove, canRotate, canZoom) => {
    if (gameState.value !== 'in-round' || !MWStreetViewInstance) return

    if (canMove) {
      if (location.panoId) MWStreetViewInstance.setPano(location.panoId)
      else MWStreetViewInstance.setPosition({ lat: location.lat, lng: location.lng })
    }
    if (canRotate) MWStreetViewInstance.setPov({ heading: location.heading, pitch: location.pitch })
    if (canZoom && !progressiveZoomEnabled.value) MWStreetViewInstance.setZoom(location.zoom)
  })
)
onBeforeUnmount(
  chatguessrApi.onMovePeephole((direction) => {
    if (!peepholeVisible.value) return
    if (direction === 'center') {
      centerPeephole()
      return
    }

    const radiusPx = (peepholeRadius.value / 100) * Math.min(window.innerWidth, window.innerHeight)
    const minX = (radiusPx / window.innerWidth) * 100
    const minY = (radiusPx / window.innerHeight) * 100
    const clamp = (value: number, minimum: number) => Math.max(minimum, Math.min(100 - minimum, value))

    if (direction === 'left') peepholeX.value = clamp(peepholeX.value - 10, minX)
    if (direction === 'right') peepholeX.value = clamp(peepholeX.value + 10, minX)
    if (direction === 'up') peepholeY.value = clamp(peepholeY.value - 10, minY)
    if (direction === 'down') peepholeY.value = clamp(peepholeY.value + 10, minY)
  })
)

onBeforeUnmount(
  chatguessrApi.onRetrieveMyLastLoc(async (location, username, locationNumber) => {
    console.log("locationnumber", locationNumber)
    function computeDistanceBetween(coords1, coords2) {
      return google.maps.geometry.spherical.computeDistanceBetween(
        coords1,
        coords2,
      );
    }
    function makeMapsUrlPanoId(panoId: string): string {
      return `https://www.google.com/maps/@?api=1&map_action=pano&pano=${panoId}`
    }

    let searchRadius = 250000
    let radius = searchRadius
    let oldRadius = searchRadius
    let pano = {
      radius: 0,
      url: ''
    }
    //let closestPanoId;
    const streetViewService = new google.maps.StreetViewService();
    while (true) {
      try {
      let panorama = await streetViewService.getPanorama({
        location: {lat: location.lat, lng: location.lng},
        preference: google.maps.StreetViewPreference.NEAREST, // Set the preference
        source: google.maps.StreetViewSource.OUTDOOR, // Get outdoor panoramas
        radius: radius // Search within a 5000-meter radius
      });
      if(!panorama) return
      if(!panorama.data) return
      if(!panorama.data.location) return
      radius = computeDistanceBetween({lat: location.lat, lng: location.lng}, panorama.data.location.latLng);
      pano.radius = radius;
      pano.url = makeMapsUrlPanoId(panorama.data.location.pano);
 
      if (oldRadius && radius >= oldRadius) break;
      oldRadius = radius;
    } catch (e) {
      console.error(e)
      break;
    }
  }
  chatguessrApi.returnMyLastLoc(pano.url, username, locationNumber)        











  })
)

onBeforeUnmount(
  chatguessrApi.onGameQuit(() => {
    gameState.value = 'none'
    rendererApi.clearMarkers()
  })
)

onBeforeUnmount(
  chatguessrApi.onReceiveGuess((guess) => {
    scoreboard.value!.renderGuess(guess)
  })
)

onBeforeUnmount(
  chatguessrApi.onReceiveMultiGuesses((guess) => {
    try {
    guess["index"] = 0
    guess["totalScore"] = 0
    scoreboard.value!.renderMultiGuess(guess)
    } catch (e) {
      console.error(e)
    }
  })
)

onBeforeUnmount(
  chatguessrApi.onShowRoundResults(async (round, location, roundResults, _guessMarkersLimit) => {

    // Stop spinning when round ends
    if (spinInterval) {
      clearInterval(spinInterval);
      spinInterval = null;
    }
        // console.log all settings
    showRandomMultiMessageInScoreboard()
    gameState.value = 'round-results'
    guessMarkersLimit.value = _guessMarkersLimit

    rendererApi.drawRoundResults(location, roundResults, _guessMarkersLimit)
    scoreboard.value!.showRoundResults(round, roundResults)
  })
)

onBeforeUnmount(
  chatguessrApi.onShowGameResults((locations, gameResults) => {
    gameState.value = 'game-results'
    gameResultLocations.value = locations

    rendererApi.drawPlayerResults(locations, gameResults[0])
    scoreboard.value!.showGameResults(gameResults)
  })
)

onBeforeUnmount(
  chatguessrApi.onGuessesOpenChanged((open) => {
    scoreboard.value!.setSwitchState(open)
  })
)

function onRoundResultRowClick(index: number, position: LatLng) {
  if (guessMarkersLimit.value && index <= guessMarkersLimit.value) {
    rendererApi.focusOnGuess(position)
  }
}
function onGameResultRowClick(row: GameResultDisplay) {
  if (gameResultLocations.value) {
    rendererApi.drawPlayerResults(gameResultLocations.value, row)
  }
}

function onClickCenterSatelliteView() {
  if (currentLocation.value) rendererApi.centerSatelliteView(currentLocation.value)
}
function onClickUnblink() {
  if (blinkMode.value.enabled) {
    const mapRoot = document.querySelector('[data-qa=panorama]') as HTMLElement
    if (mapRoot) {
      // Toggle brightness between 0% and 100%
      const current = mapRoot.style.filter;
      if (current === 'brightness(0%)') {
        mapRoot.style.filter = 'brightness(100%)';
      } else {
        mapRoot.style.filter = 'brightness(0%)';
      }
    }
  }
}

async function onSpinLeft360() {
  console.log("onSpinLeft360 called")
  // If already spinning, stop the current spin
  if (spinInterval) {
    clearInterval(spinInterval);
    spinInterval = null;
    return;
  }

  const settings = reactive<Settings>(await chatguessrApi.getSettings())
  // get the heading from the backend

  let location_backend = await chatguessrApi.getCurrentLocation()
  console.log("location_backend", location_backend)

  console.log("onSpinLeft360")
  // Perform a smooth 360° spin to the left over 2 seconds (2000ms)
  const pov = MWStreetViewInstance.getPov();
  let povstr = JSON.stringify(pov)
  console.log("pov", povstr)
  var startHeading = pov.heading;
  var pitch = pov.pitch;

  var invertRotation = false;

  if(startHeading === location_backend?.heading) {
    pitch = location_backend.pitch;
  }
  if (pitch > 90 || pitch < -90) {
    invertRotation = true;
  }
  const duration = settings.rotationDuration*1000; // ms
  var steps = 1440;
  if(settings.rotationDuration > 15){
    steps = steps * 2
  }
  let currentStep = 0;
  const stepSize = 360 / steps;
  const interval = duration / steps;

  spinInterval = setInterval(() => {
    if (invertRotation) {
      currentStep--;
    } else {
      currentStep++;
    }
    var newHeading = (startHeading + (stepSize * currentStep) + 360) % 360;
    MWStreetViewInstance.setPov({ heading: newHeading, pitch });
    if (Math.abs(currentStep) >= steps) {
      if (spinInterval) {
        clearInterval(spinInterval);
        spinInterval = null;
      }
    }
  }, interval);
  
}

async function onStreamerRandomplonk() {
  let latlng = await chatguessrApi.getRandomPlonkLatLng()
  let {lat,lng} = {lat: latlng.lat, lng: latlng.lng}
    
 

 
    // Okay well played Geoguessr u got me there for a minute, but below should work.
    // Below is the only intentionally complicated part of the code - it won't be simplified or explained for good reason.
    // let element = document.getElementsByClassName("guess-map_canvas__JAHHT")[0]
    // GeoGuessr's class names are hashed now (`_canvas_1ck0r_34`); the data-qa is stable.
    let element = document.querySelector('[data-qa="guess-map-canvas"], [class^="guess-map_canvas__"]')
    if (!element) return

    let keys = Object.keys(element)
    let key = keys.find(key => key.startsWith("__reactFiber$"))
    if (!key) return
    // Walk up the React tree to the component that holds the Google map.
    let fiber = element[key]
    while (fiber && !fiber.memoizedProps?.map?.__e3_?.click) fiber = fiber.return
    if (!fiber) return
    let x = fiber.memoizedProps.map.__e3_.click
    let objectKeys = Object.keys(x)
    let y = objectKeys[objectKeys.length - 1]
 
    const z = {
        latLng:{
            lat: () => lat,
            lng: () => lng,
        }
    }
 
    const xy = x[y]
    const a = Object.keys(x[y])
 
    for(let i = 0; i < a.length ;i++){
        let q = a[i]
        if (typeof xy[q] === "function"){
            xy[q](z)
        }
    }
    window.setTimeout(() => {
        // click button element with data-qa="perform-guess"
        const buttonElement = document.querySelector('[data-qa="perform-guess"]')
        buttonElement?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    }, 200)
}

/** Load and update twitch connection state. */
const twitchConnectionState = useTwitchConnectionState()
function useTwitchConnectionState() {
  const conn = shallowRef<TwitchConnectionState>({ state: 'disconnected' })

  onMounted(async () => {
    const state = await chatguessrApi.getTwitchConnectionState()
    conn.value = state
  })

  onBeforeUnmount(
    chatguessrApi.onTwitchConnectionStateChange((state) => {
      conn.value = state
    })
  )

  onBeforeUnmount(
    chatguessrApi.onTwitchError((err) => {
      conn.value = { state: 'error', error: err }
    })
  )

  return conn
}

/** Load and update socket connection state. */
const socketConnectionState = useSocketConnectionState()
function useSocketConnectionState() {
  const conn = shallowRef<SocketConnectionState>({ state: 'disconnected' })

  onMounted(async () => {
    const state = await chatguessrApi.getSocketConnectionState()
    conn.value = state
  })

  onBeforeUnmount(
    chatguessrApi.onSocketConnected(() => {
      conn.value.state = 'connected'
    })
  )
  onBeforeUnmount(
    chatguessrApi.onSocketDisconnected(() => {
      conn.value.state = 'disconnected'
    })
  )

  return conn
}
</script>

<style scoped>
[hidden] {
  display: none !important;
}

.cg-frame-container {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  overflow: hidden;
  pointer-events: none;
}

.cg-frame-container.peephole-active {
  z-index: 20;
}

.cg-peephole-mask {
  position: absolute;
  inset: 0;
  z-index: 10;
  pointer-events: none;
  background: radial-gradient(
    circle var(--peephole-radius) at var(--peephole-x) var(--peephole-y),
    transparent calc(var(--peephole-radius) - 1px),
    #000 var(--peephole-radius)
  );
}

.cg-menu {
  position: fixed;
  display: flex;
  flex-direction: column;
  gap: 5px;
  top: 120px;
  right: 7px;
  z-index: 1;
}

.cg-menu.peephole-active {
  z-index: 21;
}

/* GeoGuessr's redesigned menu pages layer their own chrome above z-index 1,
   which buried the settings gear. Nothing of ours overlaps it outside a game,
   so lift it just below the modals (z-index 99). */
.cg-menu.outside-game {
  z-index: 98;
}

.cg-button {
  display: flex;
  width: 2.7rem;
  height: 2.7rem;
  padding: 0.5rem;
  background: rgba(0, 0, 0, 0.4);
  border: 1px solid rgba(255, 255, 255, 0.4);
  border-radius: 50px;
  cursor: pointer;
  transition: 0.2s;
}

.cg-button:hover {
  background: rgba(0, 0, 0, 0.5);
}
.cg-button:active {
  transform: scale(0.9);
}

.cg-button.disconnected {
  background: red;
}

.cg-button.connecting {
  background: blue;
}

/* Vue draggable-resizable */
.drv,
.vdr-container {
  border: none;
  z-index: 2;
}


</style>
