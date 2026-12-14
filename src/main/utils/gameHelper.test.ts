import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import * as GameHelper from './gameHelper'

describe('getStreakCode', () => {
  // These are not political opinions, but checks to ensure we match whatever decisions
  // GeoGuessr has made, even when those decisions are bad.

  it('identifies the country', async () => {
    const korea = { lat: 37.00990352577917, lng: 128.60820945116575 }
    await expect(GameHelper.getStreakCode(korea)).resolves.toBe('KR')
    const luxNearBorder = { lat: 50.18241242506854, lng: 6.022353016459996 }
    await expect(GameHelper.getStreakCode(luxNearBorder)).resolves.toBe('LU')
    const nearNorthPole = { lat: 87.94532231211203, lng: 102.72437132716654 }
    await expect(GameHelper.getStreakCode(nearNorthPole)).resolves.toBe(undefined)
  })
  it('counts TW islands near China as Taiwan', async () => {
    const kinmen = { lat: 24.478693881519966, lng: 118.30351505188996 }
    await expect(GameHelper.getStreakCode(kinmen)).resolves.toBe('TW')
    const lienchiang = { lat: 26.1640452690357, lng: 119.91813403003158 }
    await expect(GameHelper.getStreakCode(lienchiang)).resolves.toBe('TW')
    const dongyin = { lat: 26.37011790575555, lng: 120.48353606410257 }
    await expect(GameHelper.getStreakCode(dongyin)).resolves.toBe('TW')
  })
  it('counts HK/Macao as China', async () => {
    const hongKong = { lat: 22.424952693214557, lng: 114.12527863797602 }
    await expect(GameHelper.getStreakCode(hongKong)).resolves.toBe('CN')
    const macao = { lat: 22.17174108804142, lng: 113.53648510492957 }
    await expect(GameHelper.getStreakCode(macao)).resolves.toBe('CN')
  })
  it('counts Israel and Palestine as separate countries', async () => {
    const il = await GameHelper.getStreakCode({ lat: 32.034961561407215, lng: 34.75764745886409 })
    const westBank = await GameHelper.getStreakCode({ lat: 31.862835854507576, lng: 35.456499397290635 })
    const gaza = await GameHelper.getStreakCode({ lat: 31.5, lng: 34.45 })
    expect(il).toBe('IL')
    expect(westBank).toBe('PS')
    expect(gaza).toBe('PS')
  })
  it('counts East Jerusalem as Palestine', async () => {
    const oldCity = { lat: 31.7767, lng: 35.2345 }
    const westJerusalem = { lat: 31.781, lng: 35.217 }
    const mountScopus = { lat: 31.7925, lng: 35.244 }
    expect(await GameHelper.getStreakCode(oldCity)).toBe('PS')
    expect(await GameHelper.getStreakCode(westJerusalem)).toBe('IL')
    expect(await GameHelper.getStreakCode(mountScopus)).toBe('IL')
  })
  it('counts the Golan Heights as Syria', async () => {
    const katzrin = { lat: 32.99, lng: 35.69 }
    const majdalShams = { lat: 33.27, lng: 35.77 }
    const tiberias = { lat: 32.79, lng: 35.53 }
    expect(await GameHelper.getStreakCode(katzrin)).toBe('SY')
    expect(await GameHelper.getStreakCode(majdalShams)).toBe('SY')
    expect(await GameHelper.getStreakCode(tiberias)).toBe('IL')
  })
  it('counts Åland as Finland', async () => {
    const aland = { lat: 60.41415638472204, lng: 20.309877225436857 }
    await expect(GameHelper.getStreakCode(aland)).resolves.toBe('FI')
  })
  it('counts Lesotho as Lesotho', async () => {
    const ls = { lat: -29.496987596535757, lng: 28.212890625 }
    expect(await GameHelper.getStreakCode(ls)).toBe('LS')
  })
  it("counts Campione d'Italia as Italy", async () => {
    const campione = { lat: 45.9689301700563, lng: 8.97377014160156 }
    expect(await GameHelper.getStreakCode(campione)).toBe('IT')
  })
  it('counts San Marino', async () => {
    const sanMarino = { lat: 43.937461690316646, lng: 12.47222900390625 }
    expect(await GameHelper.getStreakCode(sanMarino)).toBe('SM')
  })
  it('counts Vatican City', async () => {
    const vatican = { lat: 41.903363034132724, lng: 12.452659606933594 }
    expect(await GameHelper.getStreakCode(vatican)).toBe('VA')
  })
  it('Baarle-Nassau and Baarle-Hertog are resolved properly', async () => {
    const nl = { lat: 51.439391, lng: 4.931514 }
    const be = { lat: 51.445161, lng: 4.94144 }
    expect(await GameHelper.getStreakCode(nl)).toBe('NL')
    expect(await GameHelper.getStreakCode(be)).toBe('BE')
  })
  it('the Vennbahn is resolved properly', async () => {
    const de = { lat: 50.563848, lng: 6.211089 }
    const be = { lat: 50.563992, lng: 6.231465 }
    expect(await GameHelper.getStreakCode(de)).toBe('DE')
    expect(await GameHelper.getStreakCode(be)).toBe('BE')
  })
  it('counts Llívia as spain', async () => {
    const es = { lat: 42.465134, lng: 1.976742 }
    expect(await GameHelper.getStreakCode(es)).toBe('ES')
  })
  it('counts Kosovo as its own country', async () => {
    const pristina = { lat: 42.66, lng: 21.16 }
    const belgrade = { lat: 44.82, lng: 20.46 }
    expect(await GameHelper.getStreakCode(pristina)).toBe('XK')
    expect(await GameHelper.getStreakCode(belgrade)).toBe('RS')
  })
  it('counts the Sovereign Base Areas on Cyprus as the UK', async () => {
    const akrotiri = { lat: 34.6, lng: 32.95 }
    const dhekelia = { lat: 34.99, lng: 33.75 }
    const limassol = { lat: 34.68, lng: 33.04 }
    expect(await GameHelper.getStreakCode(akrotiri)).toBe('GB')
    expect(await GameHelper.getStreakCode(dhekelia)).toBe('GB')
    expect(await GameHelper.getStreakCode(limassol)).toBe('CY')
  })
  it('counts the Cypriot enclaves inside Dhekelia as Cyprus', async () => {
    const ormideia = { lat: 34.9939, lng: 33.7743 }
    const xylotymbou = { lat: 35.0167, lng: 33.7421 }
    const powerStation = { lat: 34.9847, lng: 33.7446 }
    expect(await GameHelper.getStreakCode(ormideia)).toBe('CY')
    expect(await GameHelper.getStreakCode(xylotymbou)).toBe('CY')
    expect(await GameHelper.getStreakCode(powerStation)).toBe('CY')
  })
  it('resolves territories that only have an ISO3 code in the border data', async () => {
    const curacao = { lat: 12.12, lng: -68.93 }
    const bonaire = { lat: 12.15, lng: -68.27 }
    const sintMaarten = { lat: 18.03, lng: -63.05 }
    expect(await GameHelper.getStreakCode(curacao)).toBe('NL')
    expect(await GameHelper.getStreakCode(bonaire)).toBe('NL')
    expect(await GameHelper.getStreakCode(sintMaarten)).toBe('NL')
  })
  it('counts Crimea as Ukraine', async () => {
    const simferopol = { lat: 44.95, lng: 34.1 }
    expect(await GameHelper.getStreakCode(simferopol)).toBe('UA')
  })
})

describe('parseCoordinates', () => {
  it("Checks if '30.12345, 50.54321' are valid coordinates >> true", () => {
    expect(GameHelper.parseCoordinates('30.12345, 50.54321')).toBeTruthy()
  })
  it("Checks if '30.12345,50.54321' are valid coordinates >> true", () => {
    expect(GameHelper.parseCoordinates('30.12345,50.54321')).toBeTruthy()
  })
  it("Checks if '-30.12345, -50.54321' are valid coordinates >> true", () => {
    const coord = GameHelper.parseCoordinates('-30.12345, -50.54321')
    expect(coord).toBeDefined()
    expect(coord!.lat).toBeCloseTo(-30.12345, 4)
    expect(coord!.lng).toBeCloseTo(-50.54321, 4)
  })
  it("Checks if '-30.12345,-50.54321' are valid coordinates >> true", () => {
    expect(GameHelper.parseCoordinates('-30.12345,-50.54321')).toBeTruthy()
  })
  it("Checks if '95.12345, 50.54321' are invalid coordinates >> false", () => {
    expect(GameHelper.parseCoordinates('95.12345, 50.54321')).toBeFalsy()
  })
  it("Checks if '30.12345, 190.54321' are invalid coordinates >> false", () => {
    expect(GameHelper.parseCoordinates('30.12345, 190.54321')).toBeFalsy()
  })
})

describe('randomPlonk', () => {
  // Requires ~30ms/test
  const repeats = 100
  it('Checks if randomplonk without bounds avoids antarctica', async () => {
    // This takes about 30ms/test, so ...
    for (let i = 0; i < repeats; i++) {
      const { lat, lng } = await GameHelper.getRandomCoordsInLand()
      expect(lat > -60).toBeTruthy()
      expect(lat < 90).toBeTruthy()
      expect(lng > -180).toBeTruthy()
      expect(lng < 180).toBeTruthy()
    }
  })
  it('Checks if randomplonk with bounds remains in bounds', async () => {
    const inBounds = { min: { lat: 32, lng: -117 }, max: { lat: 33, lng: -116 } }
    for (let i = 0; i < repeats; i++) {
      const { lat, lng } = await GameHelper.getRandomCoordsInLand(inBounds)
      expect(lat > inBounds.min.lat).toBeTruthy()
      expect(lat < inBounds.max.lat).toBeTruthy()
      expect(lng > inBounds.min.lng).toBeTruthy()
      expect(lng < inBounds.max.lng).toBeTruthy()
    }
  })
})

describe('parseUserDate', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('Handles undefined date as epoch=0', async () => {
    expect(await GameHelper.parseUserDate(undefined)).toEqual({ timeStamp: 0 })
  })

  it('Handles empty date as epoch=0', async () => {
    expect(await GameHelper.parseUserDate('')).toEqual({ timeStamp: 0 })
  })

  it('Parses "day" correctly', async () => {
    vi.setSystemTime(new Date('2000-01-17T16:01:23'))
    const dateInfo = await GameHelper.parseUserDate('day')
    expect(dateInfo.timeStamp).toEqual(
      GameHelper.dateToUnixTimestamp(new Date('2000-01-17T00:00:00'))
    )
  })

  it('Parses "week" correctly', async () => {
    const monday = '2024-04-15:01:23'
    vi.setSystemTime(new Date(monday))
    let dateInfo = await GameHelper.parseUserDate('week')
    expect(dateInfo.timeStamp).toEqual(GameHelper.dateToUnixTimestamp(new Date('2024-04-15:00:00')))
    const sunday = '2024-04-21:01:23'
    vi.setSystemTime(new Date(sunday))
    dateInfo = await GameHelper.parseUserDate('week')
    expect(dateInfo.timeStamp).toEqual(GameHelper.dateToUnixTimestamp(new Date('2024-04-15:00:00')))
  })

  it('Parses "month" correctly', async () => {
    vi.setSystemTime(new Date('2001-01-17T16:01:23'))
    const dateInfo = await GameHelper.parseUserDate('month')
    expect(dateInfo.timeStamp).toEqual(
      GameHelper.dateToUnixTimestamp(new Date('2001-01-01T00:00:00'))
    )
  })

  it('Parses "year" correctly', async () => {
    vi.setSystemTime(new Date('2002-04-17T16:01:23'))
    const dateInfo = await GameHelper.parseUserDate('year')
    expect(dateInfo.timeStamp).toEqual(
      GameHelper.dateToUnixTimestamp(new Date('2002-01-01T00:00:00'))
    )
  })
})

describe('getAxisDistances', () => {
  it('returns the per-axis miss in degrees', () => {
    const axis = GameHelper.getAxisDistances({ lat: 10, lng: 20 }, { lat: -5, lng: 50 })
    expect(axis.latDeg).toBeCloseTo(15)
    expect(axis.lngDeg).toBeCloseTo(30)
    expect(axis.lat).toBeCloseTo(15 * 111.32)
  })

  it('takes the short way around across the antimeridian', () => {
    const axis = GameHelper.getAxisDistances({ lat: 0, lng: 179 }, { lat: 0, lng: -179 })
    expect(axis.lngDeg).toBeCloseTo(2)
    expect(axis.lng).toBeCloseTo(2 * 111.32)
  })
})

describe('decodePanoId', () => {
  it('decodes hex-encoded GeoGuessr pano IDs', () => {
    expect(GameHelper.decodePanoId('2D4358757031614237616373466976476C4D68457967')).toBe(
      '-CXup1aB7acsFivGlMhEyg'
    )
  })

  it('leaves plain pano IDs and empty values alone', () => {
    expect(GameHelper.decodePanoId('-CXup1aB7acsFivGlMhEyg')).toBe('-CXup1aB7acsFivGlMhEyg')
    expect(GameHelper.decodePanoId(null)).toBeNull()
    expect(GameHelper.decodePanoId('')).toBeNull()
  })
})
