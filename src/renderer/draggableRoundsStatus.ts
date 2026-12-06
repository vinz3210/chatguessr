import { createDraggable } from './draggable'

/**
 * Lets the streamer drag GeoGuessr's rounds-status panel (map name + round
 * counter, top right) out of the way, e.g. off the map-type toggles on the
 * results screen.
 */
const roundsStatus = createDraggable('cg_rounds_status__offset')

/** Called on every placement pass; GeoGuessr re-creates the panel between screens. */
export function updateDraggableRoundsStatus() {
  const panel = document.querySelector<HTMLElement>('[data-qa="rounds-status"]')
  if (panel) roundsStatus.attach(panel)
}
