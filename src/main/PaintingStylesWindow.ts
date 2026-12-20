import { join } from 'path'
import { BrowserWindow, shell } from 'electron'

const isDev = process.env.npm_lifecycle_event === 'dev'

let editor: BrowserWindow | null = null

/** Opens the AI painting style editor, or brings it to the front when it is already open. */
export default function openPaintingStylesWindow() {
  if (editor && !editor.isDestroyed()) {
    if (editor.isMinimized()) editor.restore()
    editor.focus()
    return
  }

  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: 'ChatGuessr – Painting styles',
    backgroundColor: '#14131f',
    show: false,
    webPreferences: {
      // The preload injects the editor app (style_editor.js) into the blank page.
      preload: join(__dirname, './style_editor_preload.js'),
      devTools: true,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  editor = win
  win.setMenuBarVisibility(false)

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })
  // Nothing in the editor navigates; keep it that way if a link slips through.
  win.webContents.on('will-navigate', (event) => event.preventDefault())

  win.once('ready-to-show', () => {
    win.show()
    if (isDev) win.webContents.openDevTools({ mode: 'detach' })
  })
  win.on('closed', () => {
    if (editor === win) editor = null
  })

  win.loadURL(
    `data:text/html;charset=utf-8,${encodeURIComponent(
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>ChatGuessr – Painting styles</title></head><body><div id="app"></div></body></html>'
    )}`
  )
}
