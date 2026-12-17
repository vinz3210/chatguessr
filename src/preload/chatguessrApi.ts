import { ipcRenderer } from 'electron'

declare global {
  interface Window {
    chatguessrApi: typeof chatguessrApi
  }
}

export const chatguessrApi = {
  setGuessesOpen(open: boolean) {
    if (open) {
      ipcRenderer.send('open-guesses')
    } else {
      ipcRenderer.send('close-guesses')
    }
  },

  getCurrentLocation(): Promise<Location_> {
    return ipcRenderer.invoke('get-current-location')
  },
  startNextRound() {
    ipcRenderer.send('next-round-click')
  },

  returnToMapPage() {
    ipcRenderer.send('return-to-map-page')
  },

  getSettings(): Promise<Settings> {
    return ipcRenderer.invoke('get-settings')
  },

  saveSettings(settings: Settings) {
    ipcRenderer.send('save-settings', settings)
  },
  startProgressiveZoomRound(timeLimit: number, panoramaReadyAt?: number): Promise<{ startedAt: number; durationMs: number } | null> {
    return ipcRenderer.invoke('start-progressive-zoom-round', timeLimit, panoramaReadyAt)
  },
  onProgressiveZoomLoading(callback: () => void) {
    return ipcRendererOn('progressive-zoom-loading', callback)
  },

  getGlobalStats(sinceTime: StatisticsInterval): Promise<Statistics> {
    return ipcRenderer.invoke('get-global-stats', sinceTime)
  },

  clearGlobalStats(sinceTime: StatisticsInterval): Promise<boolean> {
    return ipcRenderer.invoke('clear-global-stats', sinceTime)
  },

  getBannedUsers(): Promise<{ username: string }[]> {
    return ipcRenderer.invoke('get-banned-users')
  },

  addBannedUser(username: string) {
    ipcRenderer.send('add-banned-user', username)
  },

  deleteBannedUser(username: string) {
    ipcRenderer.send('delete-banned-user', username)
  },
  returnMyLastLoc(url: string, username: string, locationNumber: number): void {
    console.log("locationnumber inside returnMyLastLoc", locationNumber)
    ipcRenderer.send('return-my-last-loc', url, username, locationNumber)

  },

  appDataPathExists(subdir?: string): Promise<string | false> {
    return ipcRenderer.invoke('app-data-path-exists', subdir)
  },

  importAudioFile(): Promise<unknown> {
    return ipcRenderer.invoke('import-audio-file')
  },

  getUserscripts(): Promise<UserscriptInfo[]> {
    return ipcRenderer.invoke('userscripts:list')
  },

  installUserscriptFromFile(): Promise<UserscriptInstallResult> {
    return ipcRenderer.invoke('userscripts:install-from-file')
  },

  installUserscriptFromUrl(url: string): Promise<UserscriptInstallResult> {
    return ipcRenderer.invoke('userscripts:install-from-url', url)
  },

  setUserscriptEnabled(id: string, enabled: boolean): Promise<boolean> {
    return ipcRenderer.invoke('userscripts:set-enabled', id, enabled)
  },

  removeUserscript(id: string): Promise<boolean> {
    return ipcRenderer.invoke('userscripts:remove', id)
  },

  updateUserscript(id: string): Promise<UserscriptUpdateResult> {
    return ipcRenderer.invoke('userscripts:update', id)
  },

  getUserscriptSource(id: string): Promise<string | null> {
    return ipcRenderer.invoke('userscripts:get-source', id)
  },

  openUserscriptsFolder(): Promise<string> {
    return ipcRenderer.invoke('userscripts:open-folder')
  },

  getAiApiKeyStatus(): Promise<AiApiKeyStatus> {
    return ipcRenderer.invoke('ai-description:get-api-key-status')
  },

  setAiApiKey(apiKey: string): Promise<AiApiKeyStatus> {
    return ipcRenderer.invoke('ai-description:set-api-key', apiKey)
  },

  getAiVisionModels(): Promise<AiModelOption[]> {
    return ipcRenderer.invoke('ai-description:list-models')
  },

  getCachedAiDescription(): Promise<AiDescription | null> {
    return ipcRenderer.invoke('ai-description:get-cached')
  },

  describePanorama(request: AiDescriptionRequest): Promise<AiDescriptionResult> {
    return ipcRenderer.invoke('ai-description:describe', request)
  },

  /** The follow-up conversation of the current round. */
  getAiChat(): Promise<AiChatMessage[]> {
    return ipcRenderer.invoke('ai-description:get-chat')
  },

  askAboutPanorama(question: string): Promise<AiChatResult> {
    return ipcRenderer.invoke('ai-description:ask', question)
  },

  getPaintingStyles(): Promise<PaintingStyleSet> {
    return ipcRenderer.invoke('painting-styles:get')
  },

  openPaintingStyleEditor(): Promise<void> {
    return ipcRenderer.invoke('painting-styles:open-editor')
  },

  /** The style editor asks this window to capture its example spots in Street View. */
  onCaptureExample(callback: (id: string, location: PaintingExampleLocation) => void) {
    return ipcRendererOn('painting-examples:capture', callback)
  },

  sendExampleCapture(id: string, result: PaintingExampleCapture) {
    ipcRenderer.send('painting-examples:captured', id, result)
  },

  /** Opens the folder paintings are saved to. */
  openPaintingsFolder(): Promise<string> {
    return ipcRenderer.invoke('ai-painting:open-folder')
  },

  getCachedAiPainting(location: LatLng): Promise<AiPainting | null> {
    return ipcRenderer.invoke('ai-painting:get-cached', location)
  },

  /** `force` paints again even when this round already has a painting (e.g. after an error). */
  paintPanorama(request: AiPaintingRequest, force = false): Promise<AiPaintingResult> {
    return ipcRenderer.invoke('ai-painting:paint', request, force)
  },

  getTtsStatus(): Promise<TtsStatus> {
    return ipcRenderer.invoke('tts:get-status')
  },

  downloadTtsModel(): Promise<TtsResult> {
    return ipcRenderer.invoke('tts:download-model')
  },

  /** `null` once the download has ended, successfully or not. */
  onTtsDownloadProgress(
    callback: (progress: { received: number; total: number } | null) => void
  ) {
    return ipcRendererOn('tts:download-progress', callback)
  },

  saveTtsVoice(samples: Float32Array, sampleRate: number): Promise<TtsStatus> {
    return ipcRenderer.invoke('tts:save-voice', samples, sampleRate)
  },

  deleteTtsVoice(): Promise<TtsStatus> {
    return ipcRenderer.invoke('tts:delete-voice')
  },

  /** Audio arrives through `onTtsChunk` tagged with `id`, then `onTtsDone` or `onTtsError`. */
  speak(id: string, text: string): Promise<TtsResult> {
    return ipcRenderer.invoke('tts:speak', id, text)
  },

  stopSpeaking(id: string) {
    ipcRenderer.send('tts:stop', id)
  },

  onTtsChunk(callback: (id: string, chunk: TtsChunk) => void) {
    return ipcRendererOn('tts:chunk', callback)
  },

  getSpeechModels(): Promise<SpeechModelOption[]> {
    return ipcRenderer.invoke('tts:list-speech-models')
  },

  onTtsDone(callback: (id: string) => void) {
    return ipcRendererOn('tts:done', callback)
  },

  onTtsError(callback: (id: string, message: string) => void) {
    return ipcRendererOn('tts:error', callback)
  },

  onGameStarted(
    callback: (
      isMultiGuess: boolean,
      isBRMode: boolean,
      modeHelp: string[],
      restoredGuesses: RoundResult[] | Player[],
      location: Location_,
      scoringMode: ScoringMode
    ) => void
  ) {
    return ipcRendererOn('game-started', callback)
  },
  onRoundStarted(
    callback: (
      modeHelp: string[],
      scoringMode: ScoringMode
    ) => void
  ) {
    return ipcRendererOn('round-started', callback)
  },
  onGameQuit(callback: () => void) {
    return ipcRendererOn('game-quitted', callback)
  },

  onReceiveGuess(callback: (guess: Guess) => void) {
    return ipcRendererOn('render-guess', callback)
  },

  onReceiveMultiGuesses(callback: (guess: Guess) => void) {
    return ipcRendererOn('render-multiguess', callback)
  },
  onMoveForward(callback: (value) => void) {
    return ipcRendererOn('move-forward', callback)
  },
  onMoveBackward(callback: (value) => void) {
    return ipcRendererOn('move-backward', callback)
  },
  onPanLeft(callback: (value) => void) {
    return ipcRendererOn('pan-left', callback)
  },
  onPanRight(callback: (value) => void) {
    return ipcRendererOn('pan-right', callback)
  },
  onPanUp(callback: (value) => void) {
    return ipcRendererOn('pan-up', callback)
  },
  onPanDown(callback: (value) => void) {
    return ipcRendererOn('pan-down', callback)
  },
  onZoomIn(callback: (value) => void) {
    return ipcRendererOn('zoom-in', callback)
  },
  onZoomOut(callback: (value) => void) {
    return ipcRendererOn('zoom-out', callback)
  },
  onResetView(
    callback: (location: Location_, canMove: boolean, canRotate: boolean, canZoom: boolean) => void
  ) {
    return ipcRendererOn('reset-view', callback)
  },
  onMovePeephole(callback: (direction: 'up' | 'down' | 'left' | 'right' | 'center') => void) {
    return ipcRendererOn('move-peephole', callback)
  },
  onRetrieveMyLastLoc(callback: (location: Location_, username:string, locationNumber: number) => void) {
    return ipcRendererOn('retrieve-my-last-loc', callback)
  },
  onShowRoundResults(
    callback: (
      round: number,
      location: Location_,
      roundResults: RoundResult[],
      markerLimit: number
    ) => void
  ) {
    return ipcRendererOn('show-round-results', callback)
  },

  onShowGameResults(callback: (locations: Location_[], gameResults: GameResult[]) => void) {
    return ipcRendererOn('show-game-results', callback)
  },

  onStartRound(callback: (isMultiGuess: boolean, location: Location_) => void) {
    return ipcRendererOn('next-round', callback)
  },

  onRefreshRound(callback: (location: Location_) => void) {
    return ipcRendererOn('refreshed-in-game', callback)
  },
  sendPano(pano: string): void {
    console.log("about to send pano", pano)
    ipcRenderer.send('send-pano', pano)
  },

  onGuessesOpenChanged(callback: (open: boolean) => void) {
    const remove = [
      ipcRendererOn('switch-on', () => callback(true)),
      ipcRendererOn('switch-off', () => callback(false))
    ]
    return () => {
      for (const unlisten of remove) {
        unlisten()
      }
    }
  },

  reconnect(): void {
    ipcRenderer.send('reconnect')
  },

  replaceSession(): void {
    ipcRenderer.invoke('replace-session')
  },

  getTwitchConnectionState(): Promise<TwitchConnectionState> {
    return ipcRenderer.invoke('get-twitch-connection-state')
  }, 
  getRandomPlonkLatLng(): Promise<LatLng> {
    return ipcRenderer.invoke('get-streamer-random-plonk-lat-lng')
  },


  onTwitchConnectionStateChange(callback: (state: TwitchConnectionState) => void) {
    return ipcRendererOn('twitch-connection-state', callback)
  },

  onTwitchError(callback: (err: unknown) => void) {
    return ipcRendererOn('twitch-error', callback)
  },

  getSocketConnectionState(): Promise<SocketConnectionState> {
    return ipcRenderer.invoke('get-socket-connection-state')
  },

  onSocketConnected(callback: () => void) {
    return ipcRendererOn('socket-connected', callback)
  },

  onSocketDisconnected(callback: () => void) {
    return ipcRendererOn('socket-disconnected', callback)
  },

  getCurrentVersion(): Promise<string> {
    return ipcRenderer.invoke('get-current-version')
  }
}

function ipcRendererOn(event: string, callback: (...args: any[]) => void) {
  const listener = (_event: unknown, ...args: unknown[]) => {
    callback(...args)
  }

  ipcRenderer.on(event, listener)
  return () => ipcRenderer.off(event, listener)
}
