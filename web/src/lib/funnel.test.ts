import { describe, expect, it } from 'vitest'
import { answerRows, describeAnswers, leadFlags, ENTRY_LABEL, complete, numbers, qualified, parseMoney, score, toCarry, verdict } from './funnel'
import { devUpdates } from './carry'

describe('parseMoney with a unit', () => {
  it('a small bare number takes the chosen unit, a large one is euros', () => {
    expect(parseMoney('5', false, 'm')).toBe(5_000_000); expect(parseMoney('2,5', false, 'm')).toBe(2_500_000); expect(parseMoney('750', false, 'k')).toBe(750_000)
    expect(parseMoney('5000000', false, 'm')).toBe(5_000_000); expect(parseMoney('5m', false, 'k')).toBe(5_000_000)
  })
  it('without a unit a few euros is not an amount', () => { expect(parseMoney('5')).toBeNull(); expect(parseMoney('999')).toBeNull(); expect(parseMoney('0', true, 'm')).toBe(0) })
})

describe('parseMoney', () => {
  it('reads common ways to write an amount', () => {
    expect(parseMoney('4.5M')).toBe(4_500_000); expect(parseMoney('€4,500,000')).toBe(4_500_000); expect(parseMoney('750k')).toBe(750_000)
    expect(parseMoney('1,5m')).toBe(1_500_000); expect(parseMoney('2 000 000')).toBe(2_000_000); expect(parseMoney('4.500.000')).toBe(4_500_000)
    expect(parseMoney('12m eur')).toBe(12_000_000)
  })
  it('rejects nonsense, zero (unless allowed) and absurd amounts', () => {
    expect(parseMoney('lots')).toBeNull(); expect(parseMoney('')).toBeNull(); expect(parseMoney('0')).toBeNull(); expect(parseMoney('0', true)).toBe(0)
    expect(parseMoney('99999m')).toBeNull(); expect(parseMoney('-5')).toBeNull()
  })
})

const base = { strategy: 'land', geo: 'BCN', stage: 'licensed', gdv: 10_000_000, ask: 5_000_000, equity: 2_000_000, permit: 'granted' } as const
describe('score', () => {
  it('rewards progress, permits, equity and margin', () => {
    const s = score(base)
    expect(s.parts).toEqual({ stage: 25, permits: 25, equity: 24, margin: 25 }) // equity 28.6% of 7M cost; margin 42.9%
    expect(s.total).toBe(99)
  })
  it('an early project with thin equity and no margin scores low', () => {
    const s = score({ ...base, stage: 'identified', permit: 'none', equity: 100_000, gdv: 5_000_000 })
    expect(s.total).toBeLessThan(25)
  })
  it('stays within 0–100 even when sales value is below cost', () => {
    const s = score({ ...base, gdv: 1_000_000 }); expect(s.parts.margin).toBe(0); expect(s.total).toBeGreaterThanOrEqual(0)
  })
  it('a capital need below EUR 500k caps the score at 40', () => {
    const s = score({ ...base, ask: 400_000, equity: 200_000, gdv: 900_000 })
    expect(s.parts).toEqual({ stage: 25, permits: 25, equity: 25, margin: 25 }); expect(s.total).toBe(40)
    expect(score({ ...base, ask: 500_000, equity: 250_000, gdv: 900_000 }).total).toBe(100)
  })
  it('numbers: cost is capital plus equity', () => {
    const n = numbers(base); expect(n.cost).toBe(7_000_000); expect(n.ltc).toBeCloseTo(0.714, 3)
  })
  it('wording follows the score', () => {
    expect(verdict(78)).toContain('good'); expect(verdict(60)).toContain('moderate'); expect(verdict(30)).toContain('early stage')
  })
})

describe('carry into the account', () => {
  it('turns the answers into profile updates', () => {
    expect(complete(base)).toBe(true)
    const c = toCarry(base, 99)
    const u = devUpdates(c.dev)
    const by = Object.fromEntries(u.map(x => [x.key, x]))
    expect(by.a_loc.display).toBe('Barcelona'); expect(by.f_gdv.amount).toBe(10_000_000); expect(by.k_ask.amount).toBe(5_000_000)
    expect(by.k_equity.amount).toBe(2_000_000); expect(by.f_cost.amount).toBe(7_000_000); expect(by.p_status.display).toMatch(/granted/i)
    expect(by.l_own.status).toBe('filled')
  })
  it('identified land is only partly under control', () => {
    const u = devUpdates(toCarry({ ...base, stage: 'identified', permit: 'process' }, 40).dev)
    expect(u.find(x => x.key === 'l_own')!.status).toBe('partial'); expect(u.find(x => x.key === 'p_status')!.display).toMatch(/not yet submitted/i)
  })
})

import { geoCode } from './profile'
describe('typed place', () => {
  it('known towns resolve to a region, unknown ones need a country', () => {
    expect(geoCode('Marbella')).toBe('CS'); expect(geoCode('Sitges')).toBe('BCN'); expect(geoCode('Sevilla')).toBeNull()
    expect(geoCode('Sevilla, Spain')).toBe('XES'); expect(geoCode('Braga, Portugal')).toBe('XPT'); expect(geoCode('Paris, other country')).toBe('XX')
  })
  it('the typed place becomes the project location in the account', () => {
    const u = devUpdates({ geo: 'XES', city: 'Sevilla, Spain' })
    expect(u.find(x => x.key === 'a_loc')!.display).toBe('Sevilla, Spain')
    expect(devUpdates({ geo: 'BCN' }).find(x => x.key === 'a_loc')!.display).toBe('Barcelona')
  })
})

import { loadPlaces, labelFor } from './places'
describe('places', () => {
  it('knows the towns and puts each in its region', async () => {
    const pl = await loadPlaces()
    expect(pl.find('Torremolinos')).toMatchObject({ geo: 'CS', label: 'Torremolinos, Costa del Sol' })
    expect(pl.find('Alcalá de Henares')?.geo).toBe('MAD'); expect(pl.find('alcala de henares')?.geo).toBe('MAD')
    expect(pl.find('Cascais')?.geo).toBe('LIS'); expect(pl.find('Matosinhos')?.geo).toBe('OPO'); expect(pl.find('Tavira')?.geo).toBe('ALG')
    expect(pl.find('Sevilla')).toMatchObject({ geo: 'XES', label: 'Sevilla, Spain' }); expect(pl.find('Seville')?.name).toBe('Sevilla')
    expect(pl.find('Braga')).toMatchObject({ geo: 'XPT', label: 'Braga, Portugal' }); expect(pl.find('Nowhereville')).toBeNull()
  })
  it('suggests larger towns first', async () => {
    const pl = await loadPlaces()
    const s = pl.suggest('mar'); expect(s.length).toBeGreaterThan(1); expect(s.some(x => x.name === 'Marbella')).toBe(true)
    expect(pl.suggest('x')).toEqual([])
  })
  it('the label reads back to the same region, even for towns named like another region', async () => {
    const pl = await loadPlaces()
    for (const name of ['Palma del Río', 'Valencia de Alcántara', 'Porto de Mós', 'Torremolinos', 'Gandía', 'Tavira', 'Sitges', 'Madrid', 'Barcelona', 'Lisbon', 'Porto']) {
      const p = pl.find(name); if (!p) continue
      expect(geoCode(p.label), name).toBe(p.geo)
    }
    expect(labelFor('Madrid', 'MAD')).toBe('Madrid')
    expect(pl.find('Ibiza')).toMatchObject({ geo: 'ISL', label: 'Ibiza, Balearic Islands' }); expect(pl.find('Arrecife')).toMatchObject({ geo: 'ISL', label: 'Arrecife, Canary Islands' })
    expect(geoCode('Arrecife, Canary Islands')).toBe('ISL')
  })
})

import { trafficSource, validName, validPhone } from './funnelTrack'
describe('funnel tracking helpers', () => {
  it('reads the ad tags, the Meta click id and the referrer', () => {
    expect(trafficSource('?utm_source=facebook&utm_campaign=spring_a&fbclid=abc', 'https://l.facebook.com/x', 'cobuildy.com')).toEqual({ utm_source: 'facebook', utm_campaign: 'spring_a', fbclid: '1', referrer: 'l.facebook.com' })
    expect(trafficSource('', '', 'cobuildy.com')).toEqual({})
  })
  it('accepts normal names and phones, rejects the rest', () => {
    expect(validName('  Ana   García ')).toBe('Ana García'); expect(validName('A')).toBeNull()
    expect(validPhone('+34 600 123 456')).toBe('+34 600 123 456'); expect(validPhone('600123')).toBeNull(); expect(validPhone('call me')).toBeNull()
  })
  it('the carry holds the session, so the account can claim it', () => {
    const c = toCarry({ strategy: 'land', geo: 'BCN', stage: 'licensed', gdv: 1e7, ask: 5e6, equity: 2e6, permit: 'granted' }, 90, { sid: 's1', name: 'Ana', phone: '+34 600 123 456' })
    expect(c.sid).toBe('s1'); expect(c.name).toBe('Ana')
  })
})

describe('describeAnswers', () => {
  it('lists every answer in plain words', () => {
    expect(describeAnswers({ strategy: 'land', geo: 'BCN', city: 'Sant Cugat del Vallès, Barcelona', stage: 'purchased', gdv: 12e6, ask: 3.3e6, equity: 0, permit: 'submitted' })).toEqual([
      'Land development', 'Sant Cugat del Vallès, Barcelona', 'Land purchased', 'GDV €12M', 'Ask €3.3M', 'No own equity', 'Permits: Application submitted'])
  })
  it('shows only what was answered, and handles an empty lead', () => {
    expect(describeAnswers({ strategy: 'wip', geo: 'CS' })).toEqual(['Work in progress', 'Costa del Sol'])
    expect(describeAnswers(null)).toEqual([])
    expect(ENTRY_LABEL.meta).toBe('Meta page')
  })
})

describe('parseMoney in Spanish', () => {
  it('reads millones, mil and de euros', () => {
    expect(parseMoney('4,5 millones')).toBe(4_500_000); expect(parseMoney('750 mil')).toBe(750_000); expect(parseMoney('2 millones de euros')).toBe(2_000_000)
    expect(parseMoney('1,2M')).toBe(1_200_000); expect(parseMoney('4.500.000 €')).toBe(4_500_000)
  })
})

describe('qualified lead', () => {
  it('needs an ask of at least 500k and at least 20% own equity', () => {
    expect(qualified({ gdv: 9e6, ask: 5e6, equity: 2e6 })).toBe(true)
    expect(qualified({ gdv: 9e6, ask: 5e6, equity: 0 })).toBe(false)
    expect(qualified({ gdv: 9e6, ask: 4e5, equity: 4e5 })).toBe(false)
    expect(qualified({ gdv: 9e6, ask: 8e5, equity: 2e5 })).toBe(true)
  })
})

describe('lead card helpers', () => {
  it('lists the answers in the order of the questions', () => {
    const rows = answerRows({ strategy: 'land', geo: 'BCN', city: 'Madrid', stage: 'licensed', gdv: 4_900_000, ask: 300_000, equity: 1_600_000, permit: 'granted' })
    expect(rows.map(r => r[0])).toEqual(['Project type', 'Location', 'Stage', 'GDV (value when finished)', 'Capital needed', 'Own equity', 'Permits'])
    expect(rows.find(r => r[0] === 'Own equity')?.[1]).toBe('€1,600,000')
    expect(rows[1][1]).toBe('Madrid')
    expect(answerRows(null)).toEqual([])
  })
  it('flags amounts that do not fit together and says why a lead is not qualified', () => {
    expect(leadFlags({ gdv: 1e6, ask: 1e6, equity: 9e8 }).map(f => f.level)).toEqual(['warn'])
    expect(leadFlags({ gdv: 2e5, ask: 1.3e6, equity: 4e5 }).some(f => f.level === 'warn' && f.text.includes('larger than the GDV'))).toBe(true)
    expect(leadFlags({ gdv: 7.3e6, ask: 6e6, equity: 1.3e6 }).some(f => f.text.includes('no margin'))).toBe(true)
    expect(leadFlags({ gdv: 3e6, ask: 1e6, equity: 5e5 })).toEqual([])
    expect(leadFlags({ gdv: 1e6, ask: 2.5e5, equity: 2e5 }).map(f => f.text)).toEqual(['Not qualified: the capital needed is below €500,000.'])
    expect(leadFlags({ gdv: 5e6, ask: 3e6, equity: 3e5 }).map(f => f.text)).toEqual(['Not qualified: own equity is below 20% of the total cost.'])
    expect(leadFlags({ gdv: 5e6 })).toEqual([])
  })
})
