import { ipcMain } from 'electron'
import { once } from 'events'
import { io } from 'socket.io-client'
import Game from './Game'
import TwitchBackend from './utils/useTwitchJS'
import { settings, saveSettings } from './utils/useSettings'
import useAiDescription from './utils/useAiDescription'
import MapVoting from './utils/MapVoting'
import { getCountryCode } from './utils/countryLookup'

import {
  isGameURL,
  makeGameSummaryLink,
  makeMapsUrl,
  fetchMap,
  parseCoordinates,
  getRandomCoordsInLand,
  getRandomCoordsNotInLand,
  getStreamerAvatar,
  parseUserDate,
  getRandomCoordsInLandByCountryCode,
  checkCountryCodeValidity,
} from './utils/gameHelper'
import { getEmoji, randomCountryFlag, selectFlag } from './lib/flags/flags'
import streakCodes from './lib/streakCodes.json'
import streakCodeCountdown from './lib/streakCodeCountdown.json'

const SOCKET_SERVER_URL =
  import.meta.env.VITE_SOCKET_SERVER_URL ?? 'https://chatguessr-server.herokuapp.com'

export default class GameHandler {
  #db: Database

  #win: Electron.BrowserWindow

  #session: Session | undefined

  #backend: TwitchBackend | undefined

  #socket: Socket | undefined

  #game: Game
  #mapVotingState: MapVotingState | null = null
  #mapVoting = new MapVoting(
    async (message) => {
      await this.#backend?.sendMessage(message, { system: true })
    },
    (state) => {
      this.#mapVotingState = state
      if (!this.#win.isDestroyed()) this.#win.webContents.send('map-voting-state', state)
    },
    () => ({ maps: settings.autoCgMapList, mode: settings.autoCgMapListMode })
  )
  #autoCgVotingGame: string | undefined

  #startAutoCgVoting() {
    if (!settings.autoCgEnabled || !settings.autoCgMapVoting || !this.#game.isInGame || this.#game.isFinished || this.#game.round < 3) return
    const token = this.#game.seed?.token
    if (!token || token === this.#autoCgVotingGame) return
    this.#autoCgVotingGame = token
    void this.#mapVoting.start().catch(console.error)
  }

  #streamerDidRandomPlonk: boolean

  #requestAuthentication: () => Promise<void>

  #battleRoyaleCounter: { [key: string]: number } = {}

  #disappointedUsers: UserData[] = []

  #pay2WinUsers: UserData[] = []

  #russianHitmans: UserData[] = []

  #moveCommandTimeKeeper: { [key: string]: number } = {}

  #lastRoundSeed: string | undefined

  #nextRoundInFlight = false

  constructor(
    db: Database,
    win: Electron.BrowserWindow,
    options: { requestAuthentication: () => Promise<void> }
  ) {
    this.#db = db
    this.#win = win
    this.#backend = undefined
    this.#socket = undefined
    this.#game = new Game(db, settings)
    this.#requestAuthentication = options.requestAuthentication
    this.#battleRoyaleCounter = {}
    this.#streamerDidRandomPlonk = false
    this.#disappointedUsers = []
    this.#pay2WinUsers = []
    this.#russianHitmans = []
    this.init()
  }

  openGuesses() {
    this.#game.openGuesses()
    this.#win.webContents.send('switch-on')
    if(settings.showGuessesAreOpen)
      this.#backend?.sendMessage(settings.messageGuessesAreOpen, { system: true })

    if(settings.isStartOfRoundCommandActive){
      this.#backend?.sendMessage(
        settings.startOfRoundCommand,
        { system: false }
      )
    }
  }

  closeGuesses() {
    this.#game.closeGuesses()
    this.#win.webContents.send('switch-off')
    if(settings.showGuessesAreClosed)
    this.#backend?.sendMessage(settings.messageGuessesAreClosed, { system: true })
  }

  // #showGameResults() reads the DB and uploads a game summary, so it awaits for a
  // while. Without the in-flight guard two calls landing close together post the
  // results and upload the summary twice.
  async nextRound() {
    if (this.#nextRoundInFlight) return
    this.#nextRoundInFlight = true

    try {
      this.#battleRoyaleCounter = {}

      if (this.#game.isFinished) {
        this.#game.finishGame()
        const winner = await this.#showGameResults()
        this.#game.setGameWinner(winner)
      } else {
        this.#win.webContents.send('next-round', this.#game.isMultiGuess, this.#game.getLocation())
        if (settings.showRoundStarted)
          this.#backend?.sendMessage(
            settings.messageRoundStarted.replace('<round>', this.#game.round.toString()),
            { system: true }
          )
        this.openGuesses()
        this.#startAutoCgVoting()
      }
    } finally {
      this.#nextRoundInFlight = false
    }
  }

  returnToMapPage() {
    const mapUrl = this.#game.seed?.map
    this.#win.loadURL(`https://www.geoguessr.com/maps/${mapUrl}`)
  }

  #showRoundResults(location: Location_, roundResults: RoundResult[]) {
    const round = this.#game.isFinished ? this.#game.round : this.#game.round - 1



    if(settings.countdownMode === "countdown" || settings.countdownMode === "countup"){
      roundResults = roundResults.map((result) => {
        let countryLength = streakCodeCountdown.find(x=>result.streakCode && x.code === streakCodes[result.streakCode]?.toLowerCase())?.names.replaceAll(" ","").replaceAll("-","").length
        let countryLengthString = countryLength ? countryLength.toString() : "X"
        result.player.username = `(${countryLengthString}) ${result.player.username}`
        return result
      })
    }
    this.#win.webContents.send(
      'show-round-results',
      round,
      location,
      roundResults,
      settings.guessMarkersLimit
    )
    if(settings.showRoundFinished)
    this.#backend?.sendMessage(
      settings.messageRoundFinished.replace('<emoji>', getEmoji(roundResults[0].player.flag)).replace('<username>', roundResults[0].player.username).replace("<round>", round.toString()),
      { system: true }
    )
    if(settings.showBestRandomplonkRound){
      let randomResults = roundResults.filter(result=>result.isRandomPlonk)
      if(randomResults.length){
        let bestRandomPlonk = randomResults[0]
        if (bestRandomPlonk) {
          let distance = bestRandomPlonk.distance
          let unit = 'km'
          let distanceNumber = "0"
          if (distance < 1) {
            distanceNumber = (distance * 1000).toFixed(2)
            unit = 'm'
          }
          else {
            distanceNumber = distance.toFixed(2)
          }
          let msg = `Best Random Plonk: ${bestRandomPlonk.score} points (${distanceNumber} ${unit}) by ${bestRandomPlonk.player.username}. `
          this.#backend?.sendMessage(msg, { system: true })
        }
      }
    }
    if(this.#game.isGiftingPointsRound && this.#game.roundPointGift > 0 && this.#game.pointGiftCommand !== "")
    this.#backend?.sendMessage(
      `${this.#game.pointGiftCommand} ${
        roundResults[0].player.username
      } ${this.#game.roundPointGift}`,
      { system: false }
    )

    this.#battleRoyaleCounter = {}
    this.#streamerDidRandomPlonk = false
  }

  dartsSort(a,b){
    let diff_a = Math.abs(a.totalScore - settings.dartsTargetScore)
    let diff_b = Math.abs(b.totalScore - settings.dartsTargetScore)
    return diff_a - diff_b
  }

  async getCountryNameLenght(streakCode:string): Promise<number | boolean> {

    let country = streakCodes[streakCode].toLowerCase()
    if (country === undefined) {
      return false
    }
    let countryName = streakCodeCountdown.find(x=>x.code === country)?.names
    if (countryName === undefined) {
      return false
    }
    return countryName.length

  }

  convertLatLngToCountdownName(lat: number, lng: number): string | boolean {
    const countryIso = getCountryCode(lat, lng)
    try{
      if(!countryIso){
        return false
      }
      let countryName = streakCodeCountdown.find(x=>x.code == streakCodes[countryIso]?.toLowerCase())
      if (countryName === undefined) {
        return false
      }
      return countryName.names}
    catch{
      console.log("Error in convertLatLngToCountdownName")
      console.log(countryIso)
      return false
    }
  }

  async #showGameResults() {

    var gameResults = this.#game.getGameResults()
    if(settings.countdownMode !== "normal"){

      if(settings.countdownMode === "abc"){
        let allowed_start_characters = settings.ABCModeLetters.toLowerCase().split("")
        // check if allowed_start_characters only contains characters and remove other chars
        allowed_start_characters = allowed_start_characters.filter(x=>x.match(/[a-z]/))


        gameResults.forEach(gameResult=>{
          let countdownCountries: (string | boolean)[] = []
          gameResult.guesses.every((guess)=>{

            let lat = guess?.lat
            let lng = guess?.lng
            if(lat === undefined || lng === undefined){
              lat = 0
              lng = 0
            }
            let countryName = this.convertLatLngToCountdownName(lat, lng)
            countdownCountries.push(countryName)
            return true;
          })

          gameResult.disqualifiedMessage = countdownCountries.map(x=>x === false ? "Invalid" : x).join(" => ")
          if(countdownCountries.includes(false)){
            gameResult.isDisqualified = true
          }
          if(countdownCountries.length > 0){
            countdownCountries.every((countryName)=>{
              if(countryName === false){
                gameResult.isDisqualified = true
                return false
              }
              else{
                try{

                if(!allowed_start_characters.includes((countryName as string).toLowerCase()[0])){
                  gameResult.isDisqualified = true
                  return false
                }
                return true
                }
                catch{
                  console.log("Error in ABC mode")
                  console.log(countryName)
                  console.log("gameResult.guesses:")
                  console.log(gameResult.guesses)
                  gameResult.isDisqualified = true
                  return false
                }
              }
            })

          }
        })
        let qualifiedResults = gameResults.filter((result) => !result.isDisqualified).map(gameResult=>{
          gameResult.player.username = "✅" + gameResult.player.username
          return gameResult
        })
        let disqualifiedResults = gameResults.filter((result) => result.isDisqualified).map(gameResult=>{
          gameResult.player.username = "❌" + gameResult.player.username
          return gameResult
        })
        gameResults = qualifiedResults.concat(disqualifiedResults)
      }

      if(settings.countdownMode === "alphabeticalAZ" || settings.countdownMode === "alphabeticalZA"){
        gameResults.forEach(gameResult=>{
          let countdownCountries: (string | boolean)[] = []
          gameResult.guesses.every((guess)=>{
            let lat = guess?.lat
            let lng = guess?.lng
            if(lat === undefined || lng === undefined){
              lat = 0
              lng = 0
            }
            let countryName = this.convertLatLngToCountdownName(lat, lng)
            countdownCountries.push(countryName)
            return true;
          })

          gameResult.disqualifiedMessage = countdownCountries.map(x=>x === false ? "Invalid" : x).join(" => ")
          if(countdownCountries.includes(false)){
            gameResult.isDisqualified = true
          }
          if(settings.countdownMode === "alphabeticalAZ"){
            // check if the coundownCountries is in ascending order
            let isSorted = countdownCountries.map(x=>x?(x as string).toLowerCase():false).every((val, i, arr) => !i || val > arr[i - 1]);
            if(!isSorted){
              gameResult.isDisqualified = true
            }
          }
          if(settings.countdownMode === "alphabeticalZA"){
            // check if the coundownCountries is in descending order
            let isSorted = countdownCountries.map(x=>x?(x as string).toLowerCase():false).every((val, i, arr) => !i || val < arr[i - 1]);
            if(!isSorted){
              gameResult.isDisqualified = true
            }
          }
        })
        let qualifiedResults = gameResults.filter((result) => !result.isDisqualified).map(gameResult=>{
          gameResult.player.username = "✅" + gameResult.player.username
          return gameResult
        })
        let disqualifiedResults = gameResults.filter((result) => result.isDisqualified).map(gameResult=>{
          gameResult.player.username = "❌" + gameResult.player.username
          return gameResult
        })
        gameResults = qualifiedResults.concat(disqualifiedResults)

      }

      if(settings.countdownMode === "countdown" || settings.countdownMode === "countup"){
        gameResults.forEach(gameResult=>{
          let countdownDisqualified = false
          let countdownLength: number[] = []
          let countdownCountries: (string | boolean)[] = []
          gameResult.guesses.every((guess)=>{
            let lat = guess?.lat
            let lng = guess?.lng
            if(lat === undefined || lng === undefined){
              lat = 0
              lng = 0
            }
            let countryName = this.convertLatLngToCountdownName(lat, lng)

            countdownCountries.push(countryName)
            return true;
          })

          gameResult.guesses.every((guess)=>{
            if(countdownDisqualified)
              return false;
            let lat = guess?.lat
            let lng = guess?.lng
            if(lat === undefined || lng === undefined){
              lat = 0
              lng = 0
            }
            let countryName = this.convertLatLngToCountdownName(lat, lng)
            if(countryName === false){
              countdownDisqualified = true
              return false;
            }
            else{
              //this wont happen because the convertLatLngToCountdownName function will always return a false or string
              countryName = countryName as string
            }
            let countryNameLenght = countryName.replaceAll(" ", "").length

            countdownLength.push(countryNameLenght)
            return true;
          })
          gameResult.disqualifiedMessage = countdownCountries.map(x=>{
            if(x === false || x === true){
              return "Invalid"
            }
            else{
              return `${x.replaceAll(" ", "")} (${x.replaceAll(" ", "").length})`
            }
          }).join(" => ")
          if(countdownDisqualified){
            gameResult.isDisqualified = true
          }
          if(settings.countdownMode === "countdown"){
            // check if the coundownLength is in descending order
            let isSorted = countdownLength.every((val, i, arr) => !i || val < arr[i - 1]);
            if(!isSorted){
              gameResult.isDisqualified = true
            }
          }
          if(settings.countdownMode === "countup"){
            // check if the coundownLength is in ascending order
            let isSorted = countdownLength.every((val, i, arr) => !i || val > arr[i - 1]);
            if(!isSorted){
              gameResult.isDisqualified = true
            }
          }
        })
        let qualifiedResults = gameResults.filter((result) => !result.isDisqualified).map(gameResult=>{
          gameResult.player.username = "✅" + gameResult.player.username
          return gameResult
        })
        let disqualifiedResults = gameResults.filter((result) => result.isDisqualified).map(gameResult=>{
          gameResult.player.username = "❌" + gameResult.player.username
          return gameResult
        })
        gameResults = qualifiedResults.concat(disqualifiedResults)
      }
    }



    if(settings.isDartsMode){
      if(settings.isDartsModeBust){
        let results_with_5_guesses_and_not_busted = gameResults.filter(
          (result) => result.guesses.filter(Boolean).length === 5 && result.totalScore <= settings.dartsTargetScore
        )
        let results_with_5_guesses_and_busted = gameResults.filter(
          (result) => result.guesses.filter(Boolean).length === 5 && result.totalScore > settings.dartsTargetScore
        )
        let results_without_5_guesses = gameResults.filter(
          (result) => result.guesses.filter(Boolean).length !== 5
        )
        results_with_5_guesses_and_not_busted.sort((a, b) => this.dartsSort(a,b))
        results_with_5_guesses_and_busted.sort((a, b) => this.dartsSort(a,b))
        results_without_5_guesses.sort((a, b) => this.dartsSort(a,b))
        gameResults = results_with_5_guesses_and_not_busted.concat(results_with_5_guesses_and_busted, results_without_5_guesses)

      }else{
        let results_with_5_guesses = gameResults.filter((result) => result.guesses.filter(Boolean).length === 5)
        let results_without_5_guesses = gameResults.filter((result) => result.guesses.filter(Boolean).length !== 5)
        results_with_5_guesses.sort((a, b) => this.dartsSort(a,b))
        results_without_5_guesses.sort((a, b) => this.dartsSort(a,b))
        gameResults = results_with_5_guesses.concat(results_without_5_guesses)

      }

    }
    const locations = this.#game.getLocations()

    this.#win.webContents.send('show-game-results', locations, gameResults)

    let link: string | undefined

    try {
      link = await makeGameSummaryLink({
        accessToken: this.#session!.access_token,
        bot: this.#session!.user.user_metadata.name,
        streamer: settings.channelName,
        map: this.#game.mapName,
        mode: this.#game.mode,
        locations,
        gameResults
      })
    } catch (err) {
      console.error('could not upload summary', err)
    }
    if(settings.showGameFinished)
      await this.#backend?.sendMessage(
        settings.messageGameFinished.replace('<emoji>', getEmoji(gameResults[0].player.flag)).replace('<username>', gameResults[0].player.username).replace('<link>',link != undefined ? `${link}` : ''),
        { system: true }
      )

    if(this.#game.isGiftingPointsGame && this.#game.gamePointGift > 0  && this.#game.pointGiftCommand !== "")

    this.#backend?.sendMessage(
      `${this.#game.pointGiftCommand} ${
        gameResults[0].player.username
      } ${this.#game.gamePointGift}`,
      { system: false }
    )
    console.log("gameResults[0].player: ", gameResults[0].player)
    return gameResults[0].player.userId
  }

  init() {
    // Browser Listening
    this.#win.webContents.on('did-navigate-in-page', (_event, url) => {
      if (isGameURL(url)) {
        if (settings.progressiveZoomModeEnabled) this.#win.webContents.send('progressive-zoom-loading')
        // TODO(reanna) warn about the thing not being connected
        if (!this.#backend) return

        let roundAnnounced = false
        const announceRound = () => {
          roundAnnounced = true
          const restoredGuesses = this.#game.isMultiGuess
            ? this.#game.getRoundParticipants()
            : this.#game.getRoundResults()

          this.#win.webContents.send(
            'game-started',
            this.#game.isMultiGuess,
            settings.isBRMode,
            this.#game.getModeHelpStartOfRound(),
            restoredGuesses,
            this.#game.getLocation(),
            settings.scoringMode
          )
        }

        this.#game
          .start(url, settings.isMultiGuess, this.#battleRoyaleCounter, announceRound)
          .then(() => {
            if (!roundAnnounced) announceRound()
            const restoredGuesses = this.#game.isMultiGuess
              ? this.#game.getRoundParticipants()
              : this.#game.getRoundResults()

            if (restoredGuesses.length > 0) {
              this.#backend?.sendMessage(`🌎 Round ${this.#game.round} has resumed`, {
                system: true
              })
            } else if (this.#game.round === 1 ) {
              if(settings.showNewSeedStarted)
                this.#backend?.sendMessage(
                  settings.messageNewSeedStarted.replace('<map>', this.#game.mapName), {
                  system: true
                })
              if(settings.autoShowMode)
                this.#backend?.sendMessage(
                  this.generateModeString(),
                  { system: true }
                )
            } else {
              if (settings.showRoundStarted)
              this.#backend?.sendMessage(`🌎 Round ${this.#game.round} has started`, {
                system: true
              })
            }

            this.openGuesses()
            this.#startAutoCgVoting()
          })
          .catch((err) => {
            console.error(err)
          })
      } else {
        this.#mapVoting.cancel()
        this.#autoCgVotingGame = undefined
        this.#game.outGame()
        this.#win.webContents.send('game-quitted')
      }
    })

    this.#win.webContents.on('did-frame-finish-load', () => {
      if (!this.#game.isInGame){
        return
        }
        else{
          let current_seed = this.#game.getRoundId()
          console.log("current_seed: ", current_seed)
          if(current_seed && current_seed !== this.#lastRoundSeed){
            this.#lastRoundSeed = current_seed
              
            console.log("############ in game")
            this.#win.webContents.send(
              'round-started',
              this.#game.getModeHelpStartOfRound(),
              settings.scoringMode
            )
          }
        } 

      // 'did-frame-finish-load' fires per frame, not per page load, so this runs
      // many times while the round-results screen is up (changing the map type is
      // enough to trigger it). Bind through stable handlers and remove before
      // adding: a fresh anonymous listener each time would stack on the same
      // button, and one click would then fire every copy at once — disabling the
      // button mid-dispatch does not stop the remaining listeners.
      this.#win.webContents.executeJavaScript(`
          window.__cgNextRoundHandler = window.__cgNextRoundHandler || function () {
              window.nextRoundBtn.setAttribute('disabled', 'disabled');
              chatguessrApi.startNextRound();
          };
          window.__cgPlayAgainHandler = window.__cgPlayAgainHandler || function () {
              window.playAgainBtn.setAttribute('disabled', 'disabled');
              chatguessrApi.returnToMapPage();
          };

          window.nextRoundBtn = document.querySelector('[data-qa="close-round-result"]');
          window.playAgainBtn = document.querySelector('[data-qa="play-again-button"]');

          if (window.nextRoundBtn) {
              nextRoundBtn.removeEventListener("click", window.__cgNextRoundHandler);
              nextRoundBtn.addEventListener("click", window.__cgNextRoundHandler);
          }

          if (window.playAgainBtn) {
              playAgainBtn.removeEventListener("click", window.__cgPlayAgainHandler);
              playAgainBtn.addEventListener("click", window.__cgPlayAgainHandler);
          }
      `)

      if (this.#game.isFinished) return

      this.#win.webContents.send('refreshed-in-game', this.#game.getLocation())
      // Checks and update seed when the this.game has refreshed
      // update the current location if it was skipped
      // if the streamer has guessed returns scores
          /// handle rewards

    var callbackFunctions = {
      disappointed:{
        callbacks: {},
      },
      pay2Win:{
        callbacks: {},
      }
    }
    if (this.#disappointedUsers.length > 0) {
      this.#disappointedUsers.forEach(user=>{
        const coordinatesLat = -50.607101021878165
        const coordinatesLng = 165.97286224365234
        if(user.username)
          callbackFunctions.disappointed.callbacks[user['user-id']] = ()=>{this.#game.handleUserGuess(user, {lat: coordinatesLat, lng: coordinatesLng}, false, true, 0, true)}
      
      })
      this.#disappointedUsers = []
    }

    if (this.#pay2WinUsers.length > 0) {
      this.#pay2WinUsers.forEach(user=>{
        // get current round
        let currentLocation = this.#game.getLocation()

        const coordinatesLat = currentLocation.lat
        const coordinatesLng = currentLocation.lng
        if(user.username)
          callbackFunctions.pay2Win.callbacks[user['user-id']] = ()=>{this.#game.handleUserGuess(user, {lat: coordinatesLat, lng: coordinatesLng}, false, true, 0, true)}
      
      })
      this.#pay2WinUsers = []
    }

      this.#game.refreshSeed(callbackFunctions, this.#battleRoyaleCounter).then((roundResults) => {
        if (roundResults && roundResults.location) {
          this.#showRoundResults(roundResults.location, roundResults.roundResults)
        }
      })
      callbackFunctions = {
        disappointed:{
          callbacks: {},
        },
        pay2Win:{
          callbacks: {},
        }
      }
    })

    ipcMain.on('next-round-click', () => {
      this.nextRound()
    })

    ipcMain.on('return-to-map-page', () => {
      this.returnToMapPage()
    })

    ipcMain.on('open-guesses', () => {
      this.openGuesses()
    })

    ipcMain.on('close-guesses', () => {
      if (this.#game.guessesOpen) this.closeGuesses()
    })

    ipcMain.handle('get-settings', () => {
      return settings
    })
    ipcMain.handle('start-progressive-zoom-round', (_event, timeLimit: number, panoramaReadyAt?: number) => {
      return this.#game.startProgressiveZoomRound(timeLimit, panoramaReadyAt)
    })

    useAiDescription(() =>
      this.#game.isInGame && this.#game.seed ? this.#game.getLocation() : undefined
    )

    ipcMain.on('save-settings', (_event, settings_: Settings) => {
      saveSettings(settings_)
      this.#win.webContents.send('settings-changed', settings)
      if (!settings.autoCgEnabled || !settings.autoCgMapVoting) {
        this.#mapVoting.cancel()
        this.#autoCgVotingGame = undefined
      } else {
        this.#startAutoCgVoting()
      }
    })

    ipcMain.handle('autocg:next-map', async () => {
      if (!settings.autoCgEnabled || !this.#game.isFinished) return null
      const map = settings.autoCgMapVoting ? await this.#mapVoting.takeNextMap() : null
      if (!settings.autoCgEnabled) return null
      return map ?? (this.#game.seed?.map ? { id: this.#game.seed.map } : null)
    })
    ipcMain.handle('map-voting:get-state', () => this.#mapVotingState)
    this.#win.once('closed', () => this.#mapVoting.cancel())

    ipcMain.on('reconnect', () => {
      this.#requestAuthentication()
    })

    ipcMain.handle('get-global-stats', async (_event, sinceTime: StatisticsInterval) => {
      const date = await parseUserDate(sinceTime)
      return this.#db.getGlobalStats(date.timeStamp)
    })

    ipcMain.handle('clear-global-stats', async (_event, sinceTime: StatisticsInterval) => {
      const date = await parseUserDate(sinceTime)
      try {
        await this.#db.deleteGlobalStats(date.timeStamp)
        return true
      } catch (e) {
        console.error(e)
        return false
      }
    })

    ipcMain.handle('get-banned-users', () => {
      return this.#db.getBannedUsers()
    })

    ipcMain.handle('get-current-location', () => {
      return this.#game.getLocation()
    })  
    ipcMain.on('add-banned-user', (_event, username: string) => {
      this.#db.addBannedUser(username)
    })
    ipcMain.on('send-pano', (_event, pano: string) => {
      // get id of ongoing round
      let roundId = this.#game.getRoundId()
      this.#db.updatePano(pano, roundId)
    })

    ipcMain.on('delete-banned-user', (_event, username: string) => {
      this.#db.deleteBannedUser(username)
    })
    ipcMain.on('return-my-last-loc', (_event, url: string, username: string, locationNumber: number) => {
      console.log("inside backend getting the url: ", url)
      console.log("this.#backend: ", this.#backend)
      
      let numberSpecifier = "last"
      if(locationNumber ==  1) numberSpecifier = "second to last"
      if(locationNumber ==  2) numberSpecifier = "third to last"
      if(locationNumber ==  3) numberSpecifier = "fourth to last"
      if(locationNumber ==  4) numberSpecifier = "fifth to last"

      if(!url || url === ""){
        this.#backend?.sendMessage(username+': There is no official coverage within 250km of your '+numberSpecifier+' guess.', { system: true })  
      }
      else{
        this.#backend?.sendMessage(username+': The closest official coverage to your '+numberSpecifier+' guess is: '+url, { system: true })
      }
        
    })
    ipcMain.handle('get-streamer-random-plonk-lat-lng', () => {
      this.#streamerDidRandomPlonk = true
      this.#game.setStreamerDidRandomPlonk(this.#streamerDidRandomPlonk)
      return getRandomCoordsInLand(this.#game.seed!.bounds);
    })
  }

  getTwitchConnectionState(): TwitchConnectionState {
    if (!this.#backend) {
      return { state: 'disconnected' }
    } else if (this.#backend.isConnected()) {
      return {
        state: 'connected',
        botUsername: this.#backend.botUsername,
        channelName: this.#backend.channelName
      }
    }
    return { state: 'connecting' }
  }

  getSocketConnectionState(): SocketConnectionState {
    if (!this.#socket) {
      return { state: 'disconnected' }
    } else if (this.#socket.connected) {
      return { state: 'connected' }
    }
    return { state: 'connecting' }
  }

  async authenticate(session: Session) {
    this.#session = session
    await this.#initBackend(session)
    await this.#initSocket(session)
  }

  async #initBackend(session: Session) {
    this.#backend?.close()
    this.#backend = undefined
    if (!settings.channelName) {
      return
    }
    if (session.user.app_metadata.provider === 'twitch' && session.provider_token) {
      this.#backend = new TwitchBackend({
        botUsername: session.user.user_metadata.name,
        channelName: settings.channelName,
        whisperToken: session.provider_token
      })
    } else {
      throw new Error('unsupported provider')
    }

    const { avatar } = await getStreamerAvatar(settings.channelName)
    if (avatar) {
      settings.avatar = avatar
      saveSettings(settings)
    }

    const emitConnectionState = () => {
      const state = this.getTwitchConnectionState()
      this.#win.webContents.send('twitch-connection-state', state)
    }

    this.#backend.on('connected', () => {
      emitConnectionState()
      this.#backend?.sendMessage('is now connected', { system: true })
    })
    this.#backend.on('disconnected', (requestedClose) => {
      emitConnectionState()
      if (!requestedClose) {
        // Try to reconnect.
        this.#requestAuthentication()
      }
    })

    this.#backend.on('guess', (userstate: UserData, message: string) => {
      this.#handleGuess(userstate, message).catch((err) => {
        console.error(err)
      })
    })

    this.#backend.on('message', (userstate: UserData, message: string) => {
      this.#handleMessage(userstate, message).catch((err) => {
        console.error(err)
      })
    })

    emitConnectionState()
    try {
      await this.#backend.connect()
    } catch (err) {
      this.#win.webContents.send('twitch-error', err)
      console.error('Backend connection error:', err)
    }
  }

  async #initSocket(session: Session) {
    if (this.#socket?.connected) {
      this.#socket.disconnect()
    }

    const botUsername: string = session.user.user_metadata.name

    this.#socket = io(SOCKET_SERVER_URL, {
      transportOptions: {
        polling: {
          extraHeaders: {
            access_token: session.access_token,
            channelname: settings.channelName,
            bot: botUsername
          }
        }
      }
    })

    this.#socket.on('connect', () => {
      this.#socket?.emit('join', botUsername)
      this.#win.webContents.send('socket-connected')
    })

    this.#socket.on('disconnect', () => {
      this.#win.webContents.send('socket-disconnected')
    })

    this.#socket.on('guess', (userData: UserData, guess: string) => {
      this.#handleGuess(userData, guess).catch((err) => {
        console.error(err)
      })
    })

    await once(this.#socket, 'connect')
  }

  isUserAllowedToReguessBattleRoyale(userstate: UserData): boolean {
    if (!settings.isBRMode) 
      return false
    const userId = userstate['user-id']
    if (!userId) return false

    if (this.#battleRoyaleCounter[userId] === undefined) {
      this.#battleRoyaleCounter[userId] = 0
    }

    if (this.#battleRoyaleCounter[userId] >= settings.battleRoyaleReguessLimit) {
      return false
    }

    this.#battleRoyaleCounter[userId]++
    return true
  }
  revertBattleRoyaleCounter(userstate: UserData): void {
    if (!settings.isBRMode) 
      return
    const userId = userstate['user-id']
    if (!userId) return

    if (this.#battleRoyaleCounter[userId] === undefined) {
      this.#battleRoyaleCounter[userId] = 0
    }

    if (this.#battleRoyaleCounter[userId] > 0) {
      this.#battleRoyaleCounter[userId]--
    }
  }

  async #handleGuess(userstate: UserData, message: string, isRandomPlonk: boolean = false) {
    if(settings.isRandomPlonkOnlyMode && !isRandomPlonk) return
    console.log("inside handleGuess")
    console.log("userstate: ", userstate)
    console.log("message: ", message)
    if (!message.startsWith('!g') || !this.#game.guessesOpen) return
    // Ignore guesses made by the broadcaster with the CG map: prevents seemingly duplicate guesses
    //if (userstate.username?.toLowerCase() === settings.channelName.toLowerCase()) return
    // Check if user is banned
    if (this.isUserBanned(userstate.username!)) return

    const location = parseCoordinates(message.replace(/^!g\s+/, ''))
    if (!location) return

    try {
      let userIsAllowedToReguessBattleRoyale = this.isUserAllowedToReguessBattleRoyale(userstate)
      let brCounter = 1
      if(userstate['user-id'])
        brCounter = this.#battleRoyaleCounter[userstate['user-id']]
      const guess = await this.#game.handleUserGuess(userstate, location, isRandomPlonk, userIsAllowedToReguessBattleRoyale, brCounter)

      let reguessAllowed = true;
      if (!this.#game.isMultiGuess && !userIsAllowedToReguessBattleRoyale) {
        reguessAllowed = false;
      }
      if (!reguessAllowed) {
        
        this.#win.webContents.send('render-guess', guess)
        if (settings.showHasGuessed) {
          await this.#backend?.sendMessage(
            settings.messageHasGuessed.replace('<emoji>', getEmoji(guess.player.flag)).replace('<username>', guess.player.username)
          )
        }
      } else {
        this.#win.webContents.send('render-multiguess', guess)

        if (!guess.modified) {
          if (settings.showHasGuessed) {
            await this.#backend?.sendMessage(
              settings.messageHasGuessed.replace('<emoji>', getEmoji(guess.player.flag)).replace('<username>', guess.player.username)
            )
          }
        } else {
          if (settings.showGuessChanged) {
            await this.#backend?.sendMessage(
              settings.messageGuessChanged.replace('<emoji>', getEmoji(guess.player.flag)).replace('<username>', guess.player.username)
            )
          }
        }
      }
    } catch (err: any) {
      console.log("error: ", err)
      if (err.code === 'alreadyGuessed') {
        if (settings.showHasAlreadyGuessed) {
          await this.#backend?.sendMessage(
            settings.messageHasAlreadyGuessed.replace('<username>', userstate['display-name'])
          )
        }
      } else if (err.code === 'submittedPreviousGuess') {
        this.revertBattleRoyaleCounter(userstate)
        if (settings.showSubmittedPreviousGuess) {
          await this.#backend?.sendMessage(
            settings.messageSubmittedPreviousGuess.replace('<username>', userstate['display-name'])
          )
        }
      } else {
        console.error(err)
      }
    }
    if (userstate.username?.toLowerCase() === settings.channelName.toLowerCase()){
      this.#game.getRoundResults()

      return;
    }
  }
  generateModeString(): string{
    let returnString = ``
    if (settings.isClosestInWrongCountryModeActivated)
      returnString += `wrongCountryOnly: on | `
    if (settings.exclusiveMode)
      returnString += `Exclusive Mode: on | `
    if (settings.progressiveZoomModeEnabled)
      returnString += `Progressive zoom: on (${settings.progressiveZoomAffectedPoints}/5000 points affected by time) | `
    if (settings.isBRMode)
      returnString += `Allowed Guesses in total: ${settings.battleRoyaleReguessLimit}${(settings.battleRoyaleSubtractedPoints!=0)?", "+(settings.battleRoyaleSubtractedPoints*-1)+" per Plonk":"" } | `
    if (settings.waterPlonkMode === "mandatory")
      returnString += `oceanPlonk: mandatory | `
    if (settings.waterPlonkMode === "illegal")
      returnString += `oceanPlonk: illegal | `
    if (settings.invertScoring)
      returnString += `Antipode: on | `
    if (settings.roundMultis == "random")
      returnString += `Random Multiplier: on | `
    if (settings.roundMultis == "multiMerchant")
      returnString += `Multi Merchant: on | `
    if (settings.allowMinus)
      returnString += `Minus Points allowed: on | `
    if (settings.isGameOfChickenModeActivated){
      returnString += `gameOfChicken: on | `
      if (settings.chickenMode5kGivesPoints){
        returnString += `Chicken can 5k: on | `
      }
      if (settings.chickenModeSurvivesWith5k){
        returnString += `5k avoids chicken: on | `
      }
    }

    if (settings.countdownMode !== "normal"){
      if(settings.countdownMode === "countdown")
        returnString += `Countdown | `
      if(settings.countdownMode === "countup")
        returnString += `Countup | `
      if(settings.countdownMode === "alphabeticalAZ")
        returnString += `Alphabetical A=>Z | `
      if(settings.countdownMode === "alphabeticalZA")
        returnString += `Alphabetical Z=>A | `
      if(settings.countdownMode === "abc")
        returnString += `ABC-Mode: ${settings.ABCModeLetters.split("").join("").toUpperCase()} | `
    }

    if (settings.isDartsMode)
      returnString += `dartsMode: ${settings.dartsTargetScore} ${settings.isDartsModeBust?"bust":""} | `
    if (settings.scoringMode === "latitude")
      returnString += `Scoring: latitude only | `
    if (settings.scoringMode === "longitude")
      returnString += `Scoring: longitude only | `
    if (settings.scoringMode === "latlng")
      returnString += `Scoring: lat/lng | `
    if (settings.aiDescriptionMode)
      returnString += `AI Description: on | `
    if (returnString === "")
      returnString = "No special modes activated"
    if (settings.modifierMinusPointsIfWrongCountry && settings.modifierMinusPointsIfWrongCountry !== 0)
      returnString += `Wrong Country: ${settings.modifierMinusPointsIfWrongCountry*-1} Points| `
    return returnString[returnString.length-2] === "|" ? returnString.slice(0, -2) : returnString
  }

  #cgCooldown: boolean = false
  #mapCooldown: boolean = false
  async #handleMessage(userstate: UserData, message: string) {
    if (settings.autoCgEnabled && settings.autoCgMapVoting) {
      this.#mapVoting.vote(userstate['user-id'], message)
    }
  /////// custom rewards
  

  if(userstate["custom-reward-id"]){
    const disappointmentIslandRewardId = 'fdb8170b-f862-4e80-8f4f-6355c8075578'
    const pay2WinRewardId = 'b1385a52-6523-4405-b4a6-d15f2673626a'
    const russianRouletteRewardId = '231b8fd6-185e-4297-9565-f92803f0733b'
    if(userstate["custom-reward-id"] === disappointmentIslandRewardId){
      // remove non ascii characters
      let cleanedUsername = message.replace(/[^\x00-\x7F]/g, "")
      // get rid of @ sign from username
      cleanedUsername = cleanedUsername.replace("@", "")
      let disappointedUser = this.#db.getUserByUsername(cleanedUsername)
      if(disappointedUser){
        let formated_disappointedUser = {
          username: disappointedUser.username,
          'user-id': disappointedUser.id,
          'display-name': disappointedUser.username,
          avatar: disappointedUser.avatar? disappointedUser.avatar : "",
        }
        this.#disappointedUsers.push(formated_disappointedUser)
      }
    }

    if(userstate["custom-reward-id"] === pay2WinRewardId){
      let pay2WinUser = this.#db.getUserByUsername(userstate["display-name"])
      if(pay2WinUser){
        let formated_pay2WinUser = {
          username: pay2WinUser.username,
          'user-id': pay2WinUser.id,
          'display-name': pay2WinUser.username,
          avatar: pay2WinUser.avatar? pay2WinUser.avatar : "",
        }
        this.#pay2WinUsers.push(formated_pay2WinUser)
      }
    }

    if(userstate["custom-reward-id"] === russianRouletteRewardId){
      let russianHitman = this.#db.getUserByUsername(userstate["display-name"])
      if(russianHitman){
        let formated_russianHitman = {
          username: russianHitman.username,
          'user-id': russianHitman.id,
          'display-name': russianHitman.username,
          avatar: russianHitman.avatar? russianHitman.avatar : "",
        }
        this.#russianHitmans.push(formated_russianHitman)
      }
    }



    console.log("custom reward id: ", userstate["custom-reward-id"])
  }
    

  //////////

    if (!message.startsWith('!')) return
    if (!userstate['user-id'] || !userstate['display-name']) return

    const userId = userstate.badges?.broadcaster === '1' ? 'BROADCASTER' : userstate['user-id']
    message = message.trim().toLowerCase()

    if (message === settings.cgCmd) {
      if (this.#cgCooldown && userId !== 'BROADCASTER') return

      await this.#backend?.sendMessage(
        settings.cgMsg.replace('<your cg link>', `chatguessr.com/map/${this.#backend?.botUsername}`)
      )

      this.#cgCooldown = true
      setTimeout(() => {
        this.#cgCooldown = false
      }, settings.cgCmdCooldown * 1000)
      return
    }

    if (message.startsWith('!flag ')) {
      const countryReq = message.slice(message.indexOf(' ') + 1).trim()
      const dbUser = this.#db.getOrCreateUser(
        userId,
        userstate['display-name'],
        userstate.avatar,
        userstate.color
      )
      if (!dbUser) return

      let newFlag: string | null | undefined
      if (countryReq === 'none') {
        newFlag = null
        await this.#backend?.sendMessage(`${dbUser.username} flag removed`)
      } else if (countryReq === 'random') {
        newFlag = randomCountryFlag()
        await this.#backend?.sendMessage(`${dbUser.username} got ${getEmoji(newFlag)}`)
      } else {
        newFlag = selectFlag(countryReq)
        if (!newFlag) {
          await this.#backend?.sendMessage(`${dbUser.username} no flag found`)
          return
        }
      }
      this.#db.setUserFlag(dbUser.id, newFlag)
      return
    }

    if (message === settings.flagsCmd) {
      await this.#backend?.sendMessage('Available flags: chatguessr.com/flags')
      return
    }

    // check if first word of message equals to settings.lastlocCmd
    if (message.split(' ')[0] === settings.lastlocCmd) {
      // check if second word is an integer
      const secondWord = message.split(' ')[1]
      let locationNumber = 1
      //check if second word is an int
      if (secondWord && !isNaN(parseInt(secondWord))) {
        locationNumber = parseInt(secondWord)
      }
      locationNumber = locationNumber - 1

      const last5Locations = this.#db.getLastlocs()
      if (!last5Locations.length) {
        await this.#backend?.sendMessage('No locations saved yet.')
        return
      }
      if (locationNumber < 0) {
        await this.#backend?.sendMessage('Location number out of range. Must be 1 or more.')
        return
      }
      if (locationNumber >= last5Locations.length) {
        await this.#backend?.sendMessage('Location number out of range. Must be 5 or less.')
        return
      }

      const lastLocation = last5Locations[locationNumber]

      let returnNumber = ''
      if (locationNumber === 0) returnNumber = 'The last location'
      else if (locationNumber === 1) returnNumber = 'The 2nd to last location'
      else if (locationNumber === 2) returnNumber = 'The 3rd to last location'
      else returnNumber = `The ${locationNumber + 1}th to last location`

      const url = await makeMapsUrl(lastLocation.location)
      await this.#backend?.sendMessage(
        `${returnNumber} was on the map "${lastLocation.map_name}" in ${getEmoji(lastLocation.streakCode)} ${lastLocation.streakCode}: ${url}`
      )
      return
    }


    //if (message.split(' ')[0] === settings.mylastlocCmd) {
    if (message.split(' ')[0].startsWith("!mylastloc")) {
      // check if second word is an integer
      const secondWord = message.split(' ')[1]
      let locationNumber = 1
      //check if second word is an int
      if (secondWord && !isNaN(parseInt(secondWord))) {
        locationNumber = parseInt(secondWord)
      }
      locationNumber = locationNumber - 1
      const last5Locations = this.#db.getUserLastLoc(userId, this.#game.getRoundId())
      if (!last5Locations.length) {
        await this.#backend?.sendMessage('No locations saved yet.')
        return
      }
      if (locationNumber < 0) {
        await this.#backend?.sendMessage('Location number out of range. Must be 1-5.')
        return
      }
      if (locationNumber >= last5Locations.length) {
        await this.#backend?.sendMessage('Location number out of range. Must be 5 or less.')
        return
      }
      const lastLocation = last5Locations[locationNumber]
      let username = userstate['display-name']
      this.#win.webContents.send('retrieve-my-last-loc', lastLocation.location, username, locationNumber)

      return
      const streetViewService = new google.maps.StreetViewService();
      const request = {
        location: { lat: lastLocation.location.lat, lng: lastLocation.location.lng },
        preference: google.maps.StreetViewPreference.NEAREST, // Set the preference
        radius: 5000 // Search within a 5000-meter radius
      };
      streetViewService.getPanorama(request, (data, status) => {
        if (status === 'OK') {
          console.log('Street View data:', data);

        }
      })
    }

    if(message === settings.modeCmd){
      if (!this.#game.isInGame || !this.#game.seed || !this.#game.seed.map) {
        return
      }

      await this.#backend?.sendMessage(
        this.generateModeString()
      )
    }

    if (message === settings.mapCmd) {
      // We'll only have a map ID if we're
      if (!this.#game.isInGame || !this.#game.seed || !this.#game.seed.map) {
        return
      }
      // Allow the broadcaster to circumvent the cooldown
      if (this.#mapCooldown && userId !== 'BROADCASTER') return
      this.#mapCooldown = true

      const map = await fetchMap(this.#game.seed.map)
      if (map) {
        console.log("map: ", map)
        let coordinateCount = 0
        if (map && map.mapSize && typeof map.mapSize.coordinateCount === 'number') {
          coordinateCount = map.mapSize.coordinateCount
        }
        await this.#backend?.sendMessage(
          `🌎 Now playing '${map.name}' ${map.creator? `by ${map.creator.nick},`:""} https://geoguessr.com/maps/${map.id} played ${map.numFinishedGames} times with ${map.likes} likes and ${coordinateCount} locations ${map.description ? `: ${map.description}` : ''}`
        )
      }

      setTimeout(() => {
        this.#mapCooldown = false
      }, settings.mapCmdCooldown * 1000)
      return
    }

    if (message.split(' ')[0] === settings.getUserStatsCmd) {
      const date = message.split(' ')[1]
      const dateInfo = await parseUserDate(date)
      if (dateInfo.timeStamp < 0) {
        await this.#backend?.sendMessage(`${userstate['display-name']}: ${dateInfo.description}.`)
        return
      }
      const hasGuessedOnOngoingRound = this.#db.userGuessedOnOngoingRound(userId)
      if (hasGuessedOnOngoingRound) {
        await this.#backend?.sendMessage(
          `${userstate['display-name']}: ${settings.getUserStatsCmd} cannot be used after guessing during an ongoing round.`
        )
        return
      }
      const userInfo = this.#db.getUserStats(userId, dateInfo.timeStamp)
      if (!userInfo) {
        if (dateInfo.timeStamp === 0) {
          await this.#backend?.sendMessage(`${userstate['display-name']} you've never guessed yet.`)
        } else {
          await this.#backend?.sendMessage(
            `${userstate['display-name']} no guesses for this time period.`
          )
        }
      } else {
        let msg = `${getEmoji(userInfo.flag)} ${userInfo.username}: `
        if (dateInfo.description) {
          msg += `Stats for ${dateInfo.description}: `
        }
        msg += `
					Current streak: ${userInfo.streak}.
					Best streak: ${userInfo.bestStreak}.
					Correct countries: ${userInfo.correctGuesses}/${userInfo.nbGuesses}${
            userInfo.nbGuesses > 0
              ? ` (${((userInfo.correctGuesses / userInfo.nbGuesses) * 100).toFixed(2)}%).`
              : '.'
          }
					Avg. score: ${Math.round(userInfo.meanScore)}.
					Victories: ${userInfo.victories}.
					5ks: ${userInfo.perfects}.
          ${!userInfo.bestRandomPlonk ? '' : `Best Random Plonk: ${userInfo.bestRandomPlonk}.`}
				`
        await this.#backend?.sendMessage(msg)
      }
      return
    }

    if (message.split(' ')[0] === settings.getBestStatsCmd) {
      const date = message.split(' ')[1]
      const dateInfo = await parseUserDate(date)
      if (dateInfo.timeStamp < 0) {
        await this.#backend?.sendMessage(`${userstate['display-name']}: ${dateInfo.description}.`)
        return
      }
      let endTimestamp = 0
      if (date?.match(/^\d{8}$/)) {
        endTimestamp = dateInfo.timeStamp + 86400
      }
      const { streak, victories, perfects, bestRandomPlonk } = this.#db.getBestStats(dateInfo.timeStamp, !settings.includeBroadcasterDataInBest, endTimestamp)
      if (!streak && !victories && !perfects && !bestRandomPlonk) {
        await this.#backend?.sendMessage('No stats available.')
      } else {
        let msg = ''
        if (streak) {
          msg += `Streak: ${streak.streak} (${streak.username}). `
        }
        if (victories) {
          msg += `Victories: ${victories.victories} (${victories.username}). `
        }
        if (perfects) {
          msg += `5ks: ${perfects.perfects} (${perfects.username}). `
        }
        if (bestRandomPlonk) {
          let distance = bestRandomPlonk.distance
          let unit = 'km'
          let distanceNumber = "0"
          if (distance < 1) {
            distanceNumber = (distance * 1000).toFixed(2)
            unit = 'm'
          }
          else {
            distanceNumber = distance.toFixed(2)
          }
          msg += `Best Random Plonk: ${bestRandomPlonk.bestRandomPlonk} (${distanceNumber} ${unit}) by ${bestRandomPlonk.username}. `
        }
        if (!dateInfo.description) {
          await this.#backend?.sendMessage(`Channels best: ${msg}`)
        } else {
          await this.#backend?.sendMessage(`Best ${dateInfo.description}: ${msg}`)
        }
      }
      return
    }



    if (message === settings.clearUserStatsCmd) {
      const dbUser = this.#db.getUser(userId)
      if (dbUser) {
        this.#db.resetUserStats(dbUser.id)
        await this.#backend?.sendMessage(
          `${getEmoji(dbUser.flag)} ${dbUser.username} 🗑️ stats cleared !`
        )
      } else {
        await this.#backend?.sendMessage(`${userstate['display-name']} you've never guessed yet.`)
      }
      return
    }

    if (message.startsWith("!wandompwonk")) {
      if (!this.#game.isInGame) return

      this.#backend?.sendMessage(`@${userstate.username} uwu`).catch((err) => {
        console.error(err)
      })

      var { lat, lng } = await getRandomCoordsInLand(this.#game.seed!.bounds);
      if (this.#game.waterPlonkMode === "mandatory") {
        const newCoords = await getRandomCoordsNotInLand(this.#game.seed!.bounds);
        lat = newCoords.lat;
        lng = newCoords.lng;
      }

      const randomGuess = `!g ${lat}, ${lng}`
      this.#handleGuess(userstate, randomGuess, true).catch((err) => {
        console.error(err)
      })
      return
    }
    if (message.startsWith(settings.randomPlonkWaterCmd) || message.startsWith("!taquitoplonk")) {
      if (!this.#game.isInGame) return

      var { lat, lng } = await getRandomCoordsNotInLand(this.#game.seed!.bounds);
      if (this.#game.waterPlonkMode === "illegal" && message !== "!taquitoplonk") {
        const newCoords = await getRandomCoordsInLand(this.#game.seed!.bounds);
        lat = newCoords.lat;
        lng = newCoords.lng;
      }

      const randomGuess = `!g ${lat}, ${lng}`
      this.#handleGuess(userstate, randomGuess, true).catch((err) => {
        console.error(err)
      })
      return
    }
    if(message.startsWith("!countrycode") && settings.countryRandomPlonkAllowed){
      this.#backend?.sendMessage("Country codes: https://pastebin.com/raw/xyrvw4R7")
    }
        // KEEP THIS AT THE END, BECAUSE OTHERWISE IT MIGHT CONFLICT WITH OTHER COMMANDS LIKE RANDOMPLONKWATER
    // if first chars of message are equal to settings of randomplonkcmd check if it is randomplonkcmd
    if(message.startsWith(settings.randomPlonkCmd) || message.substring(0,3) == "!rp" || message.substring(0,3) == "!рп"){
      

      if (!this.#game.isInGame) return

    if(message.indexOf(" ") >= 0){
      let value = message.split(" ")[1]
      console.log(`user: ${userstate.username} requested random plonk in country: ${value}`)
      let isCountryCode = checkCountryCodeValidity(value)
      if(isCountryCode && settings.countryRandomPlonkAllowed){
        console.log("country code is valid")
        const newCoords = await getRandomCoordsInLandByCountryCode(value)
        if(newCoords.lat == 0 && newCoords.lng == 0){
          console.log("no country found")
          this.#backend?.sendMessage("No country found with that code")
        }
        const randomGuess = `!g ${newCoords.lat}, ${newCoords.lng}`
        this.#handleGuess(userstate, randomGuess, false).catch((err) => {
          console.error(err)
        })
        return
      }
    }


      var { lat, lng } = await getRandomCoordsInLand(this.#game.seed!.bounds);
      if (this.#game.waterPlonkMode === "mandatory") {
        const newCoords = await getRandomCoordsNotInLand(this.#game.seed!.bounds);
        lat = newCoords.lat;
        lng = newCoords.lng;
      }

      const randomGuess = `!g ${lat}, ${lng}`
      this.#handleGuess(userstate, randomGuess, true).catch((err) => {
        console.error(err)
      })
      return
    }

    if (message.startsWith("!currentscore")) {
      if (!this.#game.isInGame) return
      const currentRoundId = this.#game.getRoundId()
      if (!currentRoundId){
        await this.#backend?.sendMessage(
          `No current round`
        )
        return
      }
      const userId = userstate.badges?.broadcaster === '1' ? 'BROADCASTER' : userstate['user-id']
      const currentScore = this.#db.getCurrentGameScore(userId, currentRoundId)
      if(currentScore === null){
        await this.#backend?.sendMessage(
          `Current score ${userstate.username}: 0`
        )
        return
      }
      await this.#backend?.sendMessage(
        `Current score ${userstate.username}: ${currentScore}`
      )
      return
    }
    
    if (message === '!peephole' || message === '!ph') {
      const status = settings.peepholeModeEnabled ? 'on' : 'off (enable in Mode settings → Experimental)'
      await this.#backend?.sendMessage(
        `Peephole ${status}: !ph up/down/left/right moves the circle 10% of the screen; !ph u/d/l/r are shortcuts; !ph center (or !ph c) recenters it. Size: Tiny, Small, Medium, or Large in Mode settings → Experimental.`
      )
      return
    }

    if (settings.peepholeModeEnabled && this.#game.isInGame && message.startsWith('!ph ')) {
      const direction = message.split(/\s+/)[1]
      const aliases: Record<string, string> = {
        u: 'up',
        d: 'down',
        l: 'left',
        r: 'right',
        c: 'center'
      }
      const move = aliases[direction] ?? direction
      if (['up', 'down', 'left', 'right', 'center'].includes(move)) {
        this.#win.webContents.send('move-peephole', move)
      }
      return
    }

    if (message === '!tmpz') {
      const status = settings.isTMPZModeEnabled ? 'on' : 'off (enable in Mode settings → Experimental)'
      await this.#backend?.sendMessage(
        `TMPZ ${status}: !mf forward, !mb back; !pl/!pr left/right, !pu/!pd up/down (45° default; e.g. !pu 20); !zi/!zo zoom in/out (1 default; disabled during progressive zoom); !rs reset to round start. Full commands also work. 5s cooldown per user; round rules apply.`
      )
      return
    }

    // move commands
    if(this.#game && this.#game.seed && settings.isTMPZModeEnabled){
      const command = message.split(' ')[0]
      const aliases: Record<string, string> = {
        '!mf': '!moveforward',
        '!mb': '!movebackward',
        '!pl': '!panleft',
        '!pr': '!panright',
        '!pu': '!panup',
        '!pd': '!pandown',
        '!zi': '!zoomin',
        '!zo': '!zoomout',
        '!rs': '!reset'
      }
      const tmpzCommand = aliases[command] ?? command
      const isAllowedTMPZCommand =
        (!this.#game.seed.forbidMoving && /^!move(?:forward|backwards?)$/.test(tmpzCommand)) ||
        (!this.#game.seed.forbidRotating && /^!pan(?:left|right|up|down)$/.test(tmpzCommand)) ||
        (!this.#game.seed.forbidZooming && !settings.progressiveZoomModeEnabled && /^!zoom(?:in|out)$/.test(tmpzCommand)) ||
        tmpzCommand === '!reset'

      if(isAllowedTMPZCommand && userstate?.username){
        const now = Date.now()
        const lastCommand = this.#moveCommandTimeKeeper[userstate.username]
        if(lastCommand && now - lastCommand < 5000) return
        this.#moveCommandTimeKeeper[userstate.username] = now
      }

      if(tmpzCommand === '!reset'){
        this.#win.webContents.send(
          'reset-view',
          this.#game.getLocation(),
          !this.#game.seed.forbidMoving,
          !this.#game.seed.forbidRotating,
          !this.#game.seed.forbidZooming && !settings.progressiveZoomModeEnabled
        )
      }

      if(!this.#game.seed.forbidMoving){
        if(tmpzCommand === '!moveforward'){
          console.log("moveForward command")
          this.#win.webContents.send('move-forward', true)
        }
        if(tmpzCommand === '!movebackwards' || tmpzCommand === '!movebackward'){
          this.#win.webContents.send('move-backward', true)
        }
      }
      if(!this.#game.seed.forbidRotating){
        if(tmpzCommand === '!panleft'){
          let degrees = 45
          if(message.indexOf(" ") > 0){
            let value = message.split(" ")[1]
            if(!isNaN(Number(value))){
              degrees = parseInt(value)
            }
          }
          this.#win.webContents.send('pan-left', degrees)
        }
        if(tmpzCommand === '!panright'){
          let degrees = 45
          if(message.indexOf(" ") > 0){
            let value = message.split(" ")[1]
            if(!isNaN(Number(value))){
              degrees = parseInt(value)
            }
          }
          this.#win.webContents.send('pan-right', degrees)
          
        }
        if(tmpzCommand === '!panup'){
          let degrees = 45
          if(message.indexOf(" ") > 0){
            let value = message.split(" ")[1]
            if(!isNaN(Number(value))){
              degrees = parseInt(value)
            }
          }
          this.#win.webContents.send('pan-up', degrees)
          
        }
        if(tmpzCommand === '!pandown'){
          let degrees = 45
          if(message.indexOf(" ") > 0){
            let value = message.split(" ")[1]
            if(!isNaN(Number(value))){
              degrees = parseInt(value)
            }
          }
          this.#win.webContents.send('pan-down', degrees)
          
        }
      }
      if(!this.#game.seed.forbidZooming && !settings.progressiveZoomModeEnabled){

        if(tmpzCommand === '!zoomin'){
          let zoomValue = 1
          if(message.indexOf(" ") > 0){
            let value = message.split(" ")[1]
            if(!isNaN(Number(value))){
              zoomValue = parseInt(value)
            }
          }
          this.#win.webContents.send('zoom-in', zoomValue)
        }
        if(tmpzCommand === '!zoomout'){
          let zoomValue = 1
          if(message.indexOf(" ") > 0){
            let value = message.split(" ")[1]
            if(!isNaN(Number(value))){
              zoomValue = parseInt(value)
            }
          }
          this.#win.webContents.send('zoom-out', zoomValue)
        }
      }
    }



    // streamer commands
    //if (process.env.NODE_ENV !== 'development' || userstate.badges?.broadcaster !== '1') return
    return

    if (message.startsWith('!spamguess')) {
      const max = parseInt(message.split(' ')[1] ?? '50', 10)

      let i = 0
      const interval = setInterval(async () => {
        const userId = `123450${i}`
        // const flag = randomCountryFlag()
        // this.#db.setUserFlag(userId, flag)
        const { lat, lng } = await getRandomCoordsInLand(this.#game.seed!.bounds)
        await this.#handleGuess(
          {
            'user-id': userId,
            username: `fake_${i}`,
            'display-name': `fake_${i}`,
            color: `#${Math.random().toString(16).slice(2, 8).padStart(6, '0')}`
          },
          `!g ${lat},${lng}`
        )
        i++
        if (i === max) {
          clearInterval(interval)
        }
      }, 200)
    }
  }

  isUserBanned(username: string) {
    const bannedUsers = this.#db.getBannedUsers()
    const isBanned = bannedUsers.some((user) => user.username.toLowerCase() === username.toLowerCase())
    return isBanned
  }
}
