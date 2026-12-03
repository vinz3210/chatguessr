import { getLocalStorage, setLocalStorage } from './useLocalStorage'

/**
 * Lets the streamer drag GeoGuessr's rounds-status panel (map name + round
 * counter, top right) out of the way, e.g. off the map-type toggles on the
 * results screen. The offset is stored in localStorage so it survives restarts;
 * double-click the panel to put it back.
 */

type Offset = { x: number; y: number }

const STORAGE_KEY = 'cg_rounds_status__offset'

let offset: Offset = getLocalStorage<Offset>(STORAGE_KEY, { x: 0, y: 0 })
const attached = new WeakSet<HTMLElement>()

function apply(panel: HTMLElement) {
  const value = offset.x || offset.y ? `${offset.x}px ${offset.y}px` : ''
  if (panel.style.translate !== value) panel.style.translate = value
}

/** Keep at least part of the panel on screen so it can always be grabbed again. */
function clamp(panel: HTMLElement, next: Offset): Offset {
  const rect = panel.getBoundingClientRect()
  const baseX = rect.left - offset.x
  const baseY = rect.top - offset.y
  const margin = 40
  return {
    x: Math.round(Math.min(Math.max(next.x, margin - rect.width - baseX), window.innerWidth - margin - baseX)),
    y: Math.round(Math.min(Math.max(next.y, -baseY), window.innerHeight - margin - baseY))
  }
}

function attach(panel: HTMLElement) {
  attached.add(panel)
  panel.style.cursor = 'grab'
  panel.style.userSelect = 'none'
  panel.title = 'Drag to move, double-click to reset'

  panel.addEventListener('pointerdown', (down) => {
    if (down.button !== 0) return
    down.preventDefault()
    const start = { ...offset }
    panel.setPointerCapture(down.pointerId)
    panel.style.cursor = 'grabbing'

    const move = (event: PointerEvent) => {
      offset = clamp(panel, {
        x: start.x + event.clientX - down.clientX,
        y: start.y + event.clientY - down.clientY
      })
      apply(panel)
    }
    const end = () => {
      panel.removeEventListener('pointermove', move)
      panel.removeEventListener('pointerup', end)
      panel.removeEventListener('pointercancel', end)
      panel.style.cursor = 'grab'
      setLocalStorage(STORAGE_KEY, offset)
    }
    panel.addEventListener('pointermove', move)
    panel.addEventListener('pointerup', end)
    panel.addEventListener('pointercancel', end)
  })

  panel.addEventListener('dblclick', () => {
    offset = { x: 0, y: 0 }
    apply(panel)
    setLocalStorage(STORAGE_KEY, offset)
  })
}

/** Called on every placement pass; GeoGuessr re-creates the panel between screens. */
export function updateDraggableRoundsStatus() {
  const panel = document.querySelector<HTMLElement>('[data-qa="rounds-status"]')
  if (!panel) return
  if (!attached.has(panel)) attach(panel)
  apply(panel)
}
