import { getLocalStorage, setLocalStorage } from './useLocalStorage'
import { globeResultsOverlay, type GlobeResultOverlayItem } from './globeResultsOverlay'
import { findGuessMap } from './guessMap'

let globalMap: google.maps.Map | undefined = undefined
const capturedMaps = new Set<google.maps.Map>()
const mapReady = hijackMap()
setupMapStyleShortcuts()

let guessMarkers: google.maps.marker.AdvancedMarkerElement[] = []
let polylines: google.maps.Polyline[] = []
let markerDrawRevision = 0
// SVG great-circle paths need to be reprojected while the globe rotates. Keep
// unusually large lobbies responsive; every avatar is still shown.
const globePolylineLimit = 50

let satelliteLayer: google.maps.Map | undefined = undefined
let satelliteMarker: google.maps.marker.AdvancedMarkerElement | undefined = undefined
const satelliteCanvas = document.createElement('div')
satelliteCanvas.id = 'satelliteCanvas'

function setupMapStyleShortcuts() {
  window.addEventListener('keydown', (e) => {
    // Don't trigger if user is typing in an input
    if (document.activeElement instanceof HTMLInputElement ||
      document.activeElement instanceof HTMLTextAreaElement ||
      (document.activeElement as HTMLElement)?.isContentEditable) {
      return
    }

    if (!globalMap) return

    const keyMap: Record<string, string> = {
      '1': google.maps.MapTypeId.ROADMAP,
      '2': google.maps.MapTypeId.TERRAIN,
      '3': google.maps.MapTypeId.SATELLITE,
      '4': google.maps.MapTypeId.HYBRID,
      '5': 'osm',
      '6': 'opentopomap'
    }

    const mapTypeId = keyMap[e.key]
    if (mapTypeId) {
      globalMap.setMapTypeId(mapTypeId)
    }
  })
}

// The game reactions bar is hidden from override-gg-styles.css. Removing those
// nodes from the DOM instead crashes React on unmount and blanks the page.

async function loadMarkerLibrary() {
  return (await google.maps.importLibrary('marker')) as unknown as google.maps.MarkerLibrary
}

async function drawRoundResults(
  location: Location_,
  roundResults: RoundResult[],
  limit: number = 100
) {
  const globeItems: GlobeResultOverlayItem[] = []
  for (let i = roundResults.length - 1; i >= 0; i--) {
    const result = roundResults[i]
    if (i >= limit) continue

    globeItems.push({
      position: result.position,
      createMarker: () => createCustomGuessMarker(result.player.avatar, i),
      createTooltip: () =>
        createGlobeResultTooltip({
          player: result.player,
          score: result.score,
          distance: result.distance,
          streakCode: result.streakCode
        }),
      ...(i < globePolylineLimit
        ? { lineTo: location, lineColor: result.player.color }
        : {})
    })
  }
  const revision = beginResultDraw(globeItems)

  await mapReady
  const { AdvancedMarkerElement } = await loadMarkerLibrary()
  if (revision !== markerDrawRevision) return

  const map = globalMap

  const infoWindow = createInfoWindow()

  for (let i = roundResults.length - 1; i >= 0; i--) {
    const result = roundResults[i]
    const index = i
    if (index >= limit) continue

    const guessMarkerContent = createCustomGuessMarker(result.player.avatar, index)
    const guessMarker = new AdvancedMarkerElement({
      map,
      position: result.position,
      content: guessMarkerContent
    })

    guessMarkerContent.addEventListener('mouseover', () => {
      infoWindow.setContent(`
        ${result.player.flag ? `<span class="flag-icon" style="background-image: url(flag:${result.player.flag})"></span>` : ''}
        <span class="username" style="color:${result.player.color}">${result.player.username}</span><br>
        ${result.score}<br>
        ${parseDistance(result.distance)}<br/>
        ${result.streakCode ? `<span class="flag-icon" style="background-image: url(flag:${result.streakCode})"></span>` : ''} ${result.streakCode ? result.streakCode : ""}
      `)
      infoWindow.open(map, guessMarker)
    })
    guessMarkerContent.addEventListener('mouseout', () => {
      infoWindow.close()
    })

    guessMarkers.push(guessMarker)

    polylines.push(
      new google.maps.Polyline({
        path: [result.position, location],
        map,
        strokeColor: result.player.color,
        strokeWeight: 4,
        strokeOpacity: 0.6,
        geodesic: true
      })
    )
  }
}

async function drawPlayerResults(locations: Location_[], result: GameResultDisplay) {
  const globeItems: GlobeResultOverlayItem[] = []
  result.guesses.forEach((guess, index) => {
    if (!guess) return

    globeItems.push({
      position: guess,
      lineTo: locations[index],
      lineColor: result.player.color,
      createMarker: () => createCustomGuessMarker(result.player.avatar),
      createTooltip: () =>
        createGlobeResultTooltip({
          player: result.player,
          score: result.scores[index],
          distance: result.distances[index]
        })
    })
  })
  const revision = beginResultDraw(globeItems)

  await mapReady
  const { AdvancedMarkerElement } = await loadMarkerLibrary()
  if (revision !== markerDrawRevision) return

  const map = globalMap

  const infoWindow = createInfoWindow()

  result.guesses.forEach((guess, index) => {
    if (!guess) return

    const guessMarkerContent = createCustomGuessMarker(result.player.avatar)
    const guessMarker = new AdvancedMarkerElement({
      map,
      position: guess,
      content: guessMarkerContent
    })

    guessMarkerContent.addEventListener('mouseover', () => {
      infoWindow.setContent(`
				${result.player.flag ? `<span class="flag-icon" style="background-image: url(flag:${result.player.flag})"></span>` : ''}
        <span class="username" style="color:${result.player.color}">${result.player.username}</span><br>
        ${result.scores[index]}<br>
				${parseDistance(result.distances[index]!)}
			`)
      infoWindow.open(map, guessMarker)
    })
    guessMarkerContent.addEventListener('mouseout', () => {
      infoWindow.close()
    })
    guessMarkers.push(guessMarker)

    polylines.push(
      new google.maps.Polyline({
        path: [guess, locations[index]],
        map,
        strokeColor: result.player.color,
        strokeWeight: 4,
        strokeOpacity: 0.6,
        geodesic: true
      })
    )
  })
}

function focusOnGuess(location: LatLng) {
  if (globeResultsOverlay.focus(location)) return
  if (!globalMap) return
  globalMap.setCenter(location)
  globalMap.setZoom(8)
}

function beginResultDraw(items: GlobeResultOverlayItem[]) {
  clearMarkers()
  globeResultsOverlay.setItems(items)
  return markerDrawRevision
}

type GlobeResultTooltipDetails = {
  player: Player
  score: number | null | undefined
  distance: number | null | undefined
  streakCode?: string | null
}

function createGlobeResultTooltip(details: GlobeResultTooltipDetails) {
  const tooltip = document.createElement('div')
  tooltip.className = 'cg-globe-marker-tooltip'
  tooltip.setAttribute('role', 'tooltip')

  const playerLine = document.createElement('div')
  playerLine.className = 'cg-globe-marker-tooltip--player'
  if (details.player.flag) playerLine.appendChild(createFlagIcon(details.player.flag))

  const username = document.createElement('span')
  username.className = 'username'
  username.style.color = details.player.color
  username.textContent = details.player.username
  playerLine.appendChild(username)
  tooltip.appendChild(playerLine)

  if (details.score !== null && details.score !== undefined) {
    const score = document.createElement('div')
    score.textContent = `${details.score}`
    tooltip.appendChild(score)
  }

  if (details.distance !== null && details.distance !== undefined) {
    const distance = document.createElement('div')
    distance.textContent = parseDistance(details.distance)
    tooltip.appendChild(distance)
  }

  if (details.streakCode) {
    const streak = document.createElement('div')
    streak.className = 'cg-globe-marker-tooltip--streak'
    streak.append(createFlagIcon(details.streakCode), document.createTextNode(details.streakCode))
    tooltip.appendChild(streak)
  }

  return tooltip
}

function createFlagIcon(code: string) {
  const flag = document.createElement('span')
  flag.className = 'flag-icon'
  flag.style.backgroundImage = `url("flag:${code}")`
  return flag
}

function createInfoWindow() {
  return new google.maps.InfoWindow({
    pixelOffset: new google.maps.Size(0, 10)
  })
}

function createCustomGuessMarker(avatar: string | null, index?: number) {
  const markerEl = document.createElement('div')
  markerEl.className = 'custom-guess-marker'

  const avatarImg = document.createElement('img')
  avatarImg.src = avatar ?? 'asset:avatar-default.jpg'
  avatarImg.className = 'custom-guess-marker--avatar'
  markerEl.appendChild(avatarImg)

  if (index !== undefined) {
    markerEl.dataset.resultIndex = `${index}`
    const labelText = document.createElement('span')
    labelText.textContent = `${index + 1}`

    const labelSpan = document.createElement('span')
    labelSpan.className = 'custom-guess-marker--label'
    labelSpan.appendChild(labelText)

    markerEl.appendChild(labelSpan)
  }

  return markerEl
}

function clearMarkers() {
  markerDrawRevision += 1
  for (const marker of guessMarkers) {
    marker.map = null
  }
  for (const line of polylines) {
    line.setMap(null)
  }
  guessMarkers = []
  polylines = []
  globeResultsOverlay.clear()
}

async function showSatelliteMap(location: LatLng) {
  await mapReady
  const { AdvancedMarkerElement } = await loadMarkerLibrary()

  const satelliteMode = getLocalStorage('cg_satelliteMode__settings', { boundsLimit: 10 })

  if (!document.body.contains(satelliteCanvas)) {
    document.querySelector('[data-qa="panorama"] [aria-label="Map"]')?.append(satelliteCanvas)
  }
  satelliteCanvas.style.display = 'block'

  satelliteLayer ??= new google.maps.Map(satelliteCanvas, {
    fullscreenControl: false,
    mapTypeId: google.maps.MapTypeId.SATELLITE
  })

  satelliteLayer.setOptions({
    mapId: 'SATELLITE_LAYER',
    restriction: {
      latLngBounds: getBounds(location, satelliteMode.boundsLimit),
      strictBounds: true
    }
  })

  satelliteLayer.setCenter(location)
  satelliteLayer.setZoom(15)

  if (satelliteMarker) satelliteMarker.map = null

  satelliteMarker = new AdvancedMarkerElement({
    position: location,
    map: satelliteLayer
  })
}

async function hideSatelliteMap() {
  await mapReady
  satelliteCanvas.style.display = 'none'
}

function centerSatelliteView(location: LatLng) {
  if (!satelliteLayer) return
  satelliteLayer.setCenter(location)
}

function getBounds(location: LatLng, limitInKm: number) {
  const meters = (limitInKm * 1000) / 2
  const earth = 6371.071
  const pi = Math.PI
  const m = 1 / (((2 * pi) / 360) * earth) / 1000

  const north = location.lat + meters * m
  const south = location.lat - meters * m
  const west = location.lng - (meters * m) / Math.cos(location.lat * (pi / 180))
  const east = location.lng + (meters * m) / Math.cos(location.lat * (pi / 180))

  return { north, south, west, east }
}

function parseDistance(distance: number) {
  return distance >= 1 ? distance.toFixed(1) + 'km' : Math.floor(distance * 1000) + 'm'
}

async function hijackMap() {
  const MAPS_API_URL = 'https://maps.googleapis.com/maps/api/js?'
  const MAPS_SCRIPT_SELECTOR = `script[src^="${MAPS_API_URL}"]`
  await new Promise((resolve) => {
    let bodyDone = false
    let headDone = false

    function checkBodyDone() {
      if (!bodyDone && document.body) {
        scriptObserver.observe(document.body, { childList: true })
        bodyDone = true
      }
    }
    function checkHeadDone() {
      if (!headDone && document.head) {
        scriptObserver.observe(document.head, { childList: true })
        headDone = true
      }
    }

    /**
     * Check if `element` is a Google Maps script tag and resolve the outer Promise if so.
     */
    function checkMapsScript(element: Element) {
      if (element.matches(MAPS_SCRIPT_SELECTOR)) {
        const onload = () => {
          pageObserver.disconnect()
          scriptObserver.disconnect()
          resolve(undefined)
        }
        // It may already be loaded :O
        if (typeof google !== 'undefined' && google?.maps?.Map) {
          onload()
        } else {
          element.addEventListener('load', onload)
        }
      }
    }

    const scriptObserver = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const tmp of mutation.addedNodes) {
          if (tmp.nodeType === Node.ELEMENT_NODE) {
            checkMapsScript(tmp as Element)
          }
        }
      }
    })
    const pageObserver = new MutationObserver((_, observer) => {
      checkBodyDone()
      checkHeadDone()
      if (headDone && bodyDone) {
        observer.disconnect()
      }
    })

    pageObserver.observe(document.documentElement, {
      childList: true,
      subtree: true
    })

    // Do an initial check, we may be running in a fully loaded game already.
    checkBodyDone()
    checkHeadDone()
    const existingTag: HTMLElement | null = document.querySelector(MAPS_SCRIPT_SELECTOR)
    if (existingTag) checkMapsScript(existingTag)
  })

  await new Promise<void>((resolve, reject) => {
    const google = window.google
    const isGamePage = () => /^\/([a-zA-Z-]{2,5}\/)?(results|game)\//.test(location.pathname)

    async function onMapUpdate(map: google.maps.Map) {
      try {
        if (!isGamePage()) return
        globalMap = map
        resolve()
      } catch (err) {
        console.error('GeoguessrHijackMap Error:', err)
        reject(err)
      }
    }

    google.maps.Map = class extends google.maps.Map {
      constructor(mapDiv: HTMLElement, opts: google.maps.MapOptions) {
        opts.mapId = opts.mapId || 'DEMO_MAP_ID'
        super(mapDiv, opts)
        for (const map of capturedMaps) {
          if (!map.getDiv().isConnected) capturedMaps.delete(map)
        }
        capturedMaps.add(this)


        // https://c.tile.opentopomap.org/2/2/3.png
        const openTopoMapType = new google.maps.ImageMapType({
          getTileUrl: function (coord, zoom) {
            return 'https://c.tile.opentopomap.org/' + zoom + '/' + coord.x + '/' + coord.y + '.png'
          },
          tileSize: new google.maps.Size(256, 256),
          name: 'OTM',
          maxZoom: 18
        })
        this.mapTypes.set('opentopomap', openTopoMapType)

        const osmMapType = new google.maps.ImageMapType({
          getTileUrl: function (coord, zoom) {
            return 'https://tile.openstreetmap.org/' + zoom + '/' + coord.x + '/' + coord.y + '.png'
          },
          tileSize: new google.maps.Size(256, 256),
          name: 'OSM',
          maxZoom: 18
        })
        this.mapTypes.set('osm', osmMapType)

        this.addListener('idle', () => {
          if (globalMap == null) {
            onMapUpdate(this)
          }
        })
        this.addListener('maptypeid_changed', () => {
          // Save the map type ID so we can prevent GeoGuessr from resetting it
          setLocalStorage('cg_MapTypeId', this.getMapTypeId())
        })
      }


      setOptions(opts: google.maps.MapOptions) {
        // GeoGuessr's `setOptions` calls always include `backgroundColor`
        // so this is how we can distinguish between theirs and ours
        if (opts.backgroundColor) {
          opts.mapTypeId = getLocalStorage('cg_MapTypeId', opts.mapTypeId)
          opts.mapTypeControl = true
          opts.mapTypeControlOptions = {
            mapTypeIds: [
              google.maps.MapTypeId.ROADMAP,
              google.maps.MapTypeId.TERRAIN,
              google.maps.MapTypeId.SATELLITE,
              google.maps.MapTypeId.HYBRID,
              'osm',
              'opentopomap'
            ],
            style: google.maps.MapTypeControlStyle.HORIZONTAL_BAR,
            position: google.maps.ControlPosition.TOP_RIGHT
          }
        }
        super.setOptions(opts)
      }
    }
  })
}

export const rendererApi = {
  placeStreamerGuess(position: LatLng) {
    // GeoGuessr's class names are hashed now (`_canvas_1ck0r_34`); the data-qa is stable.
    const canvas = document.querySelector<HTMLElement>(
      '[data-qa="guess-map-canvas"], [class*="guess-map_canvas__"]'
    )
    if (!canvas) return false
    const guessMap = findGuessMap(canvas, capturedMaps)
    if (!guessMap) return false
    google.maps.event.trigger(guessMap, 'click', {
      latLng: new google.maps.LatLng(position.lat, position.lng)
    })
    return true
  },
  drawRoundResults,
  drawPlayerResults,
  focusOnGuess,
  clearMarkers,
  showSatelliteMap,
  hideSatelliteMap,
  centerSatelliteView
}
