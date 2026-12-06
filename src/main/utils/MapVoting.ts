export type AutoCgMap = { name: string; URL: string; weight: number; NMPZ?: boolean }
type Candidate = AutoCgMap & { emote: string }
const emotes = ['Kappa', 'PogChamp', 'CoolCat']
const VOTING_MS = 150000

const fallbackMaps: AutoCgMap[] = [
  { name: 'A Community World', URL: '62a44b22040f04bd36e8a914', weight: 100, NMPZ: true },
  { name: 'A Chatguessr World', URL: '659feab6c661e2774c442516', weight: 50 },
  { name: 'A Rural Chatguessr World', URL: '662ba4ccc707d4140e8139e2', weight: 20 },
  { name: 'An Urban Chatguessr World', URL: '662e8567981ce4c287038347', weight: 20 }
]

export function parseAutoCgMaps(value: unknown): AutoCgMap[] {
  if (!Array.isArray(value)) return []
  const ids = new Set<string>()
  return value.filter((entry): entry is AutoCgMap => {
    if (!entry || typeof entry !== 'object') return false
    const map = entry as Partial<AutoCgMap>
    if (typeof map.name !== 'string' || !map.name.trim() || typeof map.URL !== 'string') return false
    if (!/^[a-f\d]{24}$/.test(map.URL) || ids.has(map.URL)) return false
    if (typeof map.weight !== 'number' || !Number.isFinite(map.weight) || map.weight <= 0)
      return false
    ids.add(map.URL)
    return true
  })
}

export type MapListMode = 'merge' | 'app'
export type AppMapList = { maps: unknown; mode: MapListMode }

/**
 * The pool chat votes from. `remote` is the server list (null when it couldn't be
 * loaded), which falls back to the bundled maps. In 'app' mode only the app list
 * is used; in 'merge' mode both lists are combined as a set by map id, and the
 * app's entry wins when a map is in both. An empty app list never empties the
 * pool: voting then uses the server or bundled list.
 */
export function buildMapPool(appMaps: unknown, remote: AutoCgMap[] | null, mode: MapListMode) {
  const app = parseAutoCgMaps(appMaps)
  const base = remote?.length ? remote : fallbackMaps
  if (mode === 'app' && app.length) return app
  const seen = new Set(app.map((map) => map.URL))
  return [...app, ...base.filter((map) => !seen.has(map.URL))]
}

export function sampleAutoCgMaps(maps: AutoCgMap[], random = Math.random): Candidate[] {
  const pool = parseAutoCgMaps(maps).map((map) => ({ ...map }))
  const sample: Candidate[] = []
  while (pool.length && sample.length < emotes.length) {
    let target = random() * pool.reduce((total, map) => total + map.weight, 0)
    let index = pool.findIndex((map) => (target -= map.weight) < 0)
    if (index < 0) index = pool.length - 1
    sample.push({ ...pool.splice(index, 1)[0], emote: emotes[sample.length] })
  }
  return sample
}

// Invisible characters chat clients add (Chatterino/7TV append U+E0000 to repeated
// messages so Twitch doesn't drop them as duplicates), plus zero-width spaces and
// joiners, soft hyphens and byte-order marks.
const INVISIBLE = /[\u{E0000}-\u{E007F}­͏᠎​-‏⁠-⁤﻿]/gu

export function normalizeVoteMessage(message: string): string {
  return message.normalize('NFKC').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim().toLowerCase()
}

/**
 * Index of the candidate a chat message votes for, or -1. Accepts `!vote 2`,
 * `!vote2`, `vote 2`, `!v 2`, a bare `2` or `#2`, and the emote in any case,
 * alone, repeated or leading a message ("Kappa Kappa", "kappa lets go").
 */
export function matchVote(message: string, candidateEmotes: string[]): number {
  const text = normalizeVoteMessage(message)
  if (!text) return -1
  const numbered = /^(?:!?(?:vote|v)\s*)?#?(\d+)$/.exec(text)
  if (numbered) {
    const index = Number(numbered[1]) - 1
    return index >= 0 && index < candidateEmotes.length ? index : -1
  }
  const first = text.split(' ')[0]
  return candidateEmotes.findIndex((emote) => emote.toLowerCase() === first)
}

export default class MapVoting {
  private candidates: Candidate[] = []
  private votes = new Map<string, string>()
  private timeout: ReturnType<typeof setTimeout> | undefined
  private revision = 0
  private active = false
  private endsAt = 0
  private nextMap: Candidate | undefined
  private finishing: Promise<void> | undefined

  constructor(
    private announce: (message: string) => Promise<unknown>,
    private onState: (state: MapVotingState | null) => void = () => {},
    private appMapList: () => AppMapList = () => ({ maps: [], mode: 'merge' })
  ) {}

  private counts() {
    const votes = [...this.votes.values()]
    return this.candidates.map((map) => votes.filter((id) => id === map.URL).length)
  }

  private emitState() {
    const counts = this.counts()
    this.onState({
      phase: this.active ? 'open' : 'closed',
      endsAt: this.endsAt,
      candidates: this.candidates.map((map, index) => ({
        number: index + 1,
        name: map.name,
        emote: map.emote,
        votes: counts[index]
      })),
      winner: this.nextMap ? this.candidates.indexOf(this.nextMap) : null
    })
  }

  cancel() {
    this.revision++
    clearTimeout(this.timeout)
    this.active = false
    this.candidates = []
    this.votes.clear()
    this.nextMap = undefined
    this.finishing = undefined
    this.onState(null)
  }

  async start() {
    this.cancel()
    const revision = this.revision
    const { maps: appMaps, mode } = this.appMapList()
    let remote: AutoCgMap[] | null = null
    // The server list is only needed when merging, or when the app list is empty.
    if (mode === 'merge' || !parseAutoCgMaps(appMaps).length) {
      try {
        const response = await fetch('https://vinz3210.gg/automaplist.json', {
          signal: AbortSignal.timeout(5000)
        })
        if (response.ok) remote = parseAutoCgMaps(await response.json())
      } catch {
        // Offline: the bundled pool from the original automation branch stands in.
      }
    }
    if (revision !== this.revision) return
    this.candidates = sampleAutoCgMaps(buildMapPool(appMaps, remote, mode))
    this.active = true
    this.endsAt = Date.now() + VOTING_MS
    this.timeout = setTimeout(() => void this.finish().catch(console.error), VOTING_MS)
    this.emitState()
    await this.announce(
      'Vote for the next map! Send the emote, !vote 1/2/3 or just the number. Voting lasts 2.5 minutes, or until the game ends.'
    )
    for (const [index, map] of this.candidates.entries()) {
      if (revision !== this.revision) return
      await this.announce(`${map.emote} / !vote ${index + 1}: ${map.name}`)
    }
  }

  /** Returns whether the message counted as a vote. */
  vote(userId: string, message: string): boolean {
    if (!this.active || !userId) return false
    const index = matchVote(
      message,
      this.candidates.map((map) => map.emote)
    )
    if (index < 0) return false
    const url = this.candidates[index].URL
    if (this.votes.get(userId) !== url) {
      this.votes.set(userId, url)
      this.emitState()
    }
    return true
  }

  finish(): Promise<void> {
    if (this.finishing) return this.finishing
    if (!this.active) return Promise.resolve()
    this.active = false
    clearTimeout(this.timeout)
    const counts = this.counts()
    const highest = Math.max(...counts)
    const winners = this.candidates.filter((_, index) => counts[index] === highest)
    this.nextMap = winners[Math.floor(Math.random() * winners.length)]
    this.emitState()
    const total = counts.reduce((sum, count) => sum + count, 0)
    const tally = this.candidates.map((map, index) => `${map.name} ${counts[index]}`).join(', ')
    const message = !this.nextMap
      ? ''
      : total === 0
        ? `No votes, picked at random: the next map is ${this.nextMap.name}!`
        : `The next map is ${this.nextMap.name}! (${total} vote${total === 1 ? '' : 's'}: ${tally})`
    this.finishing = message
      ? Promise.resolve(this.announce(message)).then(() => {})
      : Promise.resolve()
    return this.finishing
  }

  async takeNextMap(): Promise<{ id: string; nmpz?: boolean } | null> {
    await this.finish()
    const nextMap = this.nextMap
    this.cancel()
    return nextMap ? { id: nextMap.URL, nmpz: nextMap.NMPZ === true } : null
  }
}
