import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MapVoting, {
  buildMapPool,
  matchVote,
  parseAutoCgMaps,
  sampleAutoCgMaps,
  type AutoCgMap
} from './MapVoting'

const maps: AutoCgMap[] = [
  { name: 'First', URL: '111111111111111111111111', weight: 100 },
  { name: 'Second', URL: '222222222222222222222222', weight: 20 },
  { name: 'Third', URL: '333333333333333333333333', weight: 5 }
]

describe('AutoCG map voting', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => maps }))
    )
    vi.spyOn(Math, 'random').mockReturnValue(0)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('validates the remote pool and samples unique maps without mutating it', () => {
    expect(
      parseAutoCgMaps([...maps, maps[0], { ...maps[0], URL: 'https://evil.example' }])
    ).toEqual(maps)
    expect(sampleAutoCgMaps(maps, () => 0).map((map) => map.URL)).toEqual(
      maps.map((map) => map.URL)
    )
    expect(maps[0]).not.toHaveProperty('emote')
  })

  it('counts one current vote per user, closes early at game end, and ignores late votes', async () => {
    const announce = vi.fn<[string], Promise<void>>(async () => {})
    const voting = new MapVoting(announce)
    await voting.start()
    voting.vote('player', '!vote 1')
    voting.vote('player', '!vote 2')
    await voting.finish()
    voting.vote('late-player', '!vote 3')
    expect(await voting.takeNextMap()).toEqual({ id: maps[1].URL, nmpz: false })
    expect(announce).toHaveBeenLastCalledWith(
      'The next map is Second! (1 vote: First 0, Second 1, Third 0)'
    )
    expect(await voting.takeNextMap()).toBeNull()
  })

  it('picks a fallback winner without votes and announces it once', async () => {
    const announce = vi.fn<[string], Promise<void>>(async () => {})
    const voting = new MapVoting(announce)
    await voting.start()
    await vi.advanceTimersByTimeAsync(150000)
    await voting.finish()
    expect(await voting.takeNextMap()).toEqual({ id: maps[0].URL, nmpz: false })
    expect(
      announce.mock.calls.filter(
        ([message]) => message === 'No votes, picked at random: the next map is First!'
      )
    ).toHaveLength(1)
  })

  it('cancels a vote whose map fetch finishes after automation was switched off', async () => {
    let resolve!: (value: unknown) => void
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise((done) => {
            resolve = done
          })
      )
    )
    const announce = vi.fn<[string], Promise<void>>(async () => {})
    const voting = new MapVoting(announce)
    const pending = voting.start()
    voting.cancel()
    resolve({ ok: true, json: async () => maps })
    await pending
    expect(announce).not.toHaveBeenCalled()
    expect(await voting.takeNextMap()).toBeNull()
  })

  it('matches votes forgivingly', () => {
    const emotes = ['Kappa', 'PogChamp', 'CoolCat']
    const tag = String.fromCodePoint(0xe0000)
    expect(matchVote('!vote 2', emotes)).toBe(1)
    expect(matchVote('!Vote 2', emotes)).toBe(1)
    expect(matchVote('!vote2', emotes)).toBe(1)
    expect(matchVote('vote 3', emotes)).toBe(2)
    expect(matchVote('!v 1', emotes)).toBe(0)
    expect(matchVote('2', emotes)).toBe(1)
    expect(matchVote('#3', emotes)).toBe(2)
    expect(matchVote('  kappa  ', emotes)).toBe(0)
    expect(matchVote('PogChamp PogChamp PogChamp', emotes)).toBe(1)
    expect(matchVote('CoolCat lets go', emotes)).toBe(2)
    expect(matchVote(`Kappa ${tag}`, emotes)).toBe(0)
    expect(matchVote(`!vote 1${tag}`, emotes)).toBe(0)
    expect(matchVote('Kap​pa', emotes)).toBe(0)
    expect(matchVote('!vote 4', emotes)).toBe(-1)
    expect(matchVote('0', emotes)).toBe(-1)
    expect(matchVote('I love Kappa', emotes)).toBe(-1)
    expect(matchVote('12 points', emotes)).toBe(-1)
  })

  it('reports live state and whether a message counted', async () => {
    const states: (MapVotingState | null)[] = []
    const voting = new MapVoting(async () => {}, (state) => states.push(state))
    await voting.start()
    expect(voting.vote('a', 'kappa')).toBe(true)
    expect(voting.vote('b', 'hello')).toBe(false)
    expect(states.at(-1)?.candidates.map((c) => c.votes)).toEqual([1, 0, 0])
    await voting.finish()
    expect(states.at(-1)).toMatchObject({ phase: 'closed', winner: 0 })
    await voting.takeNextMap()
    expect(states.at(-1)).toBeNull()
  })

  it('builds the pool from the app list, merged with the server list as a set', () => {
    const own = { name: 'Mine', URL: 'aaaaaaaaaaaaaaaaaaaaaaaa', weight: 10 }
    const override = { ...maps[0], name: 'First (app)', weight: 1 }
    const urls = (pool: AutoCgMap[]) => pool.map((map) => map.URL)

    // merge: app entries first, server maps only once, the app's version wins
    const merged = buildMapPool([own, override], maps, 'merge')
    expect(urls(merged)).toEqual([own.URL, maps[0].URL, maps[1].URL, maps[2].URL])
    expect(merged[1].name).toBe('First (app)')

    // app only
    expect(urls(buildMapPool([own], maps, 'app'))).toEqual([own.URL])
    // invalid app entries are dropped, and an empty app list falls back
    expect(urls(buildMapPool([{ name: 'x', URL: 'bad', weight: 1 }], maps, 'app'))).toEqual(
      urls(maps)
    )
    // server list unavailable: merge with the bundled maps
    expect(buildMapPool([own], null, 'merge').length).toBeGreaterThan(1)
  })

  it('skips the server list in app-only mode', async () => {
    const own = { name: 'Mine', URL: 'aaaaaaaaaaaaaaaaaaaaaaaa', weight: 10 }
    const voting = new MapVoting(
      async () => {},
      () => {},
      () => ({ maps: [own], mode: 'app' })
    )
    await voting.start()
    expect(fetch).not.toHaveBeenCalled()
    expect(await voting.takeNextMap()).toEqual({ id: own.URL, nmpz: false })
  })
})
