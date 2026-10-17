import { reactive, watch } from 'vue'
import { getLocalStorage, setLocalStorage } from './useLocalStorage'

export const MENU_BUTTONS = [
  { id: 'leaderboard', label: 'Leaderboard' },
  { id: 'scoreboard', label: 'Show/Hide scoreboard' },
  { id: 'timer', label: 'Show/Hide timer' },
  { id: 'randomplonk', label: 'Randomplonk for streamer' },
  { id: 'center', label: 'Center view (satellite mode)' },
  { id: 'spin', label: 'Spin 360°' },
  { id: 'unblink', label: 'Unblink (blink mode)' }
] as const

export type MenuButtonId = (typeof MENU_BUTTONS)[number]['id']

type MenuButtonState = { id: MenuButtonId; visible: boolean }

const STORAGE_KEY = 'cg_menu_buttons'

// Keep the stored order, drop unknown ids, and append buttons added in newer versions.
function loadButtons(): MenuButtonState[] {
  const stored = getLocalStorage<unknown>(STORAGE_KEY, [])
  const result: MenuButtonState[] = []
  if (Array.isArray(stored)) {
    for (const item of stored) {
      const known = MENU_BUTTONS.some((b) => b.id === item?.id)
      if (known && !result.some((b) => b.id === item.id)) {
        result.push({ id: item.id, visible: item.visible !== false })
      }
    }
  }
  for (const { id } of MENU_BUTTONS) {
    if (!result.some((b) => b.id === id)) result.push({ id, visible: true })
  }
  return result
}

const buttons = reactive(loadButtons())

watch(buttons, () => setLocalStorage(STORAGE_KEY, buttons))

function move(index: number, direction: -1 | 1) {
  const target = index + direction
  if (target < 0 || target >= buttons.length) return
  const [item] = buttons.splice(index, 1)
  buttons.splice(target, 0, item)
}

function isVisible(id: MenuButtonId) {
  return buttons.find((b) => b.id === id)?.visible ?? true
}

function orderOf(id: MenuButtonId) {
  // +1 keeps the settings gear (no explicit order) first
  return buttons.findIndex((b) => b.id === id) + 1
}

export function useMenuButtons() {
  return { buttons, move, isVisible, orderOf }
}
