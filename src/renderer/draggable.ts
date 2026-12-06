import { getLocalStorage, setLocalStorage } from './useLocalStorage'

type Offset = { x: number; y: number }

/**
 * Lets the streamer drag an overlay element anywhere. The offset is applied
 * with the CSS `translate` property (so it doesn't fight an element's own
 * `transform`) and stored in localStorage under `storageKey`, so it survives
 * restarts. Double-click the element to put it back.
 *
 * `attach` is idempotent: call it again whenever the element may have been
 * re-created (GeoGuessr rebuilds its panels between screens, Vue re-mounts
 * `v-if` content).
 */
export function createDraggable(storageKey: string) {
  let offset: Offset = getLocalStorage<Offset>(storageKey, { x: 0, y: 0 })
  const attached = new WeakSet<HTMLElement>()

  function apply(element: HTMLElement) {
    const value = offset.x || offset.y ? `${offset.x}px ${offset.y}px` : ''
    if (element.style.translate !== value) element.style.translate = value
  }

  /** Keep at least part of the element on screen so it can always be grabbed again. */
  function clamp(element: HTMLElement, next: Offset): Offset {
    const rect = element.getBoundingClientRect()
    const baseX = rect.left - offset.x
    const baseY = rect.top - offset.y
    const margin = 40
    return {
      x: Math.round(
        Math.min(Math.max(next.x, margin - rect.width - baseX), window.innerWidth - margin - baseX)
      ),
      y: Math.round(Math.min(Math.max(next.y, -baseY), window.innerHeight - margin - baseY))
    }
  }

  function setUp(element: HTMLElement) {
    attached.add(element)
    element.style.cursor = 'grab'
    element.style.userSelect = 'none'
    element.style.pointerEvents = 'auto'
    element.title = 'Drag to move, double-click to reset'

    element.addEventListener('pointerdown', (down) => {
      if (down.button !== 0) return
      down.preventDefault()
      const start = { ...offset }
      element.setPointerCapture(down.pointerId)
      element.style.cursor = 'grabbing'

      const move = (event: PointerEvent) => {
        offset = clamp(element, {
          x: start.x + event.clientX - down.clientX,
          y: start.y + event.clientY - down.clientY
        })
        apply(element)
      }
      const end = () => {
        element.removeEventListener('pointermove', move)
        element.removeEventListener('pointerup', end)
        element.removeEventListener('pointercancel', end)
        element.style.cursor = 'grab'
        setLocalStorage(storageKey, offset)
      }
      element.addEventListener('pointermove', move)
      element.addEventListener('pointerup', end)
      element.addEventListener('pointercancel', end)
    })

    element.addEventListener('dblclick', () => {
      offset = { x: 0, y: 0 }
      apply(element)
      setLocalStorage(storageKey, offset)
    })
  }

  return {
    attach(element: HTMLElement) {
      if (!attached.has(element)) setUp(element)
      apply(element)
    }
  }
}
