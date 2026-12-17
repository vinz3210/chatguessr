import ElectronStore from 'electron-store'

type Schema = {
  settings: Settings
  session: Session | null
  openRouterApiKey?: string
  // AI Painting Mode styles as edited in the style editor; the defaults while unset.
  paintingStyles?: PaintingStyle[]
  paintingInstructions?: string
}

export const store: ElectronStore<Schema> = new ElectronStore()
