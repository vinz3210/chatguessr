import fs from 'fs'
import { join } from 'path'
import { contextBridge, ipcRenderer } from 'electron'
import whenDomReady from 'when-dom-ready'
import editorCSS from '../renderer/styleEditor/styleEditor.css?raw'

declare global {
  interface Window {
    styleEditorApi: typeof styleEditorApi
  }
}

export const styleEditorApi = {
  getStyles(): Promise<PaintingStyleSet> {
    return ipcRenderer.invoke('painting-styles:get')
  },

  saveStyles(set: PaintingStyleSet): Promise<PaintingStyleSet> {
    return ipcRenderer.invoke('painting-styles:save', set)
  },

  /** Has a text model turn a rough idea into a style name and prompt. */
  refineStyle(idea: { label: string; prompt: string }): Promise<RefinedStyleResult> {
    return ipcRenderer.invoke('painting-styles:refine', idea)
  },

  getDefaultInstructions(): Promise<string> {
    return ipcRenderer.invoke('painting-styles:default-instructions')
  },

  resetStyles(): Promise<PaintingStyleSet> {
    return ipcRenderer.invoke('painting-styles:reset')
  },

  getExamples(): Promise<PaintingExample[]> {
    return ipcRenderer.invoke('painting-examples:list')
  },

  /** `image` must be a JPEG data URL. */
  setExample(index: number, image: string): Promise<PaintingExample[]> {
    return ipcRenderer.invoke('painting-examples:set', index, image)
  },

  captureDefaultExamples(): Promise<{ examples: PaintingExample[]; errors: string[] }> {
    return ipcRenderer.invoke('painting-examples:capture-defaults')
  },

  /** Paints one example in `style`; the result is saved for later. */
  testExample(
    index: number,
    style: Pick<PaintingStyle, 'id' | 'prompt'>,
    instructions: string
  ): Promise<PaintingTestResult> {
    return ipcRenderer.invoke('painting-examples:test', index, style, instructions)
  },

  /** Saved test paintings of a style, one entry per example. */
  getSavedTests(styleId: string): Promise<(SavedPaintingTest | null)[]> {
    return ipcRenderer.invoke('painting-tests:get', styleId)
  },

  stylesWithSavedTests(): Promise<string[]> {
    return ipcRenderer.invoke('painting-tests:styles')
  },

  getSettings(): Promise<Settings> {
    return ipcRenderer.invoke('get-settings')
  }
}

// The editor is a Vue app built like the overlay (style_editor.js) and injected into a blank page.
const editorJS = fs.readFileSync(join(__dirname, 'style_editor.js'), 'utf8')

whenDomReady().then(() => {
  const css = document.createElement('style')
  css.textContent = editorCSS
  document.head.appendChild(css)

  const script = document.createElement('script')
  script.type = 'module'
  script.innerHTML = `${editorJS}\n//# sourceURL=chatguessr-style-editor.js\n`
  document.body.appendChild(script)
})

contextBridge.exposeInMainWorld('styleEditorApi', styleEditorApi)
