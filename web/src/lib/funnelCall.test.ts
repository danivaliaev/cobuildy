import { describe, expect, it } from 'vitest'
import { score as webScore } from './funnel'
import { score, freeSlots, zonedToUtc, localDay, type Config } from '../../../supabase/functions/funnel-call/calc'

const cfg: Config = { tz: 'Europe/Madrid', weekdays: [1, 2, 3, 4, 5], day_start: '10:00', day_end: '12:00', duration_min: 20, buffer_min: 10, min_notice_hours: 3, horizon_days: 3, max_per_day: 6 }

describe('funnel-call calc', () => {
  it('scores like the web funnel', () => {
    const cases = [
      { strategy: 'land', stage: 'licensed', permit: 'granted', gdv: 1.8e6, ask: 9e5, equity: 4e5 },
      { strategy: 'land', stage: 'reserved', permit: 'process', gdv: 3e6, ask: 2e6, equity: 5e5 },
      { strategy: 'refurb', stage: 'identified', permit: 'none', gdv: 4e5, ask: 4e5, equity: 0 },
      { strategy: 'land', stage: 'licensed', permit: 'granted', gdv: 9e5, ask: 4e5, equity: 2e5 },
      { strategy: 'wip', stage: 'near', permit: 'notreq', gdv: 9e6, ask: 3e6, equity: 2e6 },
    ] as const
    for (const c of cases) expect(score(c)!.total).toBe(webScore({ ...c, geo: 'MAD' } as never).total)
  })
  it('converts wall clock time across the daylight saving change', () => {
    expect(new Date(zonedToUtc(2026, 12, 14, 10, 0, 'Europe/Madrid')).toISOString()).toBe('2026-12-14T09:00:00.000Z')
    expect(new Date(zonedToUtc(2026, 7, 14, 10, 0, 'Europe/Madrid')).toISOString()).toBe('2026-07-14T08:00:00.000Z')
  })
  it('offers slots inside working hours on working days only, after the minimum notice', () => {
    const now = Date.parse('2026-12-11T20:00:00Z') // Friday evening in Madrid
    const slots = freeSlots(cfg, now, [])
    expect(slots.length).toBeGreaterThan(0)
    for (const s of slots) {
      const local = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(s))
      expect(local).not.toMatch(/Sat|Sun/)
      expect(['10:00', '10:30', '11:00', '11:30'].some(t => local.endsWith(t))).toBe(true)
    }
    expect(localDay(slots[0], 'Europe/Madrid')).toBe('2026-12-14')
  })
  it('skips busy time with the buffer and respects the daily limit', () => {
    const now = Date.parse('2026-12-13T08:00:00Z')
    const monday10 = zonedToUtc(2026, 12, 14, 10, 0, 'Europe/Madrid')
    const free = freeSlots(cfg, now, [{ start: monday10, end: monday10 + 20 * 60000 }])
    expect(free).not.toContain(monday10)
    expect(free).toContain(zonedToUtc(2026, 12, 14, 10, 30, 'Europe/Madrid')) // exactly the 10 minute buffer after the call is allowed
    expect(freeSlots({ ...cfg, max_per_day: 1 }, now, []).filter(s => localDay(s, 'Europe/Madrid') === '2026-12-14')).toHaveLength(1)
    expect(freeSlots(cfg, now, [], { '2026-12-14': 6 }).filter(s => localDay(s, 'Europe/Madrid') === '2026-12-14')).toHaveLength(0)
  })
})

import { fallbackFeedback } from './feedbackFallback'
describe('fallback feedback', () => {
  const a = { strategy: 'land', geo: 'MAD', stage: 'purchased', permit: 'submitted', gdv: 3e6, ask: 1.5e6, equity: 6e5 } as never
  it('is written in each language from the numbers', () => {
    for (const l of ['en', 'es', 'pt'] as const) {
      const f = fallbackFeedback(a, l)!
      expect(f.headline.length).toBeGreaterThan(10)
      expect(f.summary).toContain('29%') // equity share 600k / 2.1M
      expect(f.gaps.length + f.strengths.length).toBeGreaterThan(2)
      expect(f.steps).toHaveLength(3)
    }
  })
  it('returns null when the answers are incomplete', () => { expect(fallbackFeedback({ strategy: 'land' } as never, 'en')).toBeNull() })
})

describe('host windows', () => {
  const wcfg = { tz: 'Europe/Madrid', weekdays: [1, 2, 3, 4, 5], day_start: '09:00', day_end: '18:00', duration_min: 20, buffer_min: 0, min_notice_hours: 0, horizon_days: 7, max_per_day: 20,
    windows: { '1': [['10:00', '13:30'], ['15:30', '16:30']], '5': [['10:00', '13:30']] } as Record<string, [string, string][]> }
  it('offers only the host\'s own hours', () => {
    const now = Date.UTC(2026, 11, 13, 12) // Sunday
    const hours = (day: string) => freeSlots(wcfg, now, []).filter(s => localDay(s, 'Europe/Madrid') === day).map(s => new Date(s).toLocaleTimeString('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' }))
    const mon = hours('2026-12-14')
    expect(mon[0]).toBe('10:00'); expect(mon).toContain('15:30'); expect(mon).not.toContain('14:00'); expect(mon).not.toContain('16:40')
    expect(mon[mon.length - 1]).toBe('16:10')
    expect(hours('2026-12-15')).toHaveLength(0) // Tuesday not listed
    expect(hours('2026-12-18').pop()).toBe('13:00') // Friday morning only
  })
})
