import { describe, expect, it } from 'vitest'
import { confirmSuggestions, suggestFromV1, suggestionKeys, withSuggestions } from './migrateV1'
import type { Fields, FieldState } from './profile'

const fs = (v: string, n: number | null = null, st: FieldState['st'] = 'filled'): FieldState => ({ st, v, n, src: 'chat' })

describe('suggestFromV1', () => {
  it('reads clear facts and marks them as suggestions', () => {
    const f: Fields = { k_instr: fs('Senior loan'), a_stage: fs('Land purchased'), p_status: fs('Licence submitted, waiting', null, 'partial'), l_own: fs('Owned'), a_units: fs('8 villas · ~1,600 m²'), a_loc: fs('Blanes, Barcelona'), k_ask: fs('€3M', 3000000) }
    const s = suggestFromV1(f, { geo: 'BCN' })
    expect(s['deal.country'].v).toBe('ES')
    expect(s['deal.instrument'].v).toBe('senior_loan')
    expect(s['asset.stage'].v).toBe('land_only')
    expect(s['permit.status'].v).toBe('filed')
    expect(s['land.ownership'].v).toBe('owned_by_borrower')
    expect(s['asset.units_total'].n).toBe(8)
    expect(s['ask.amount_eur'].n).toBe(3000000)
    expect(s['loc.municipality'].v).toBe('Blanes, Barcelona')
    expect(Object.values(s).every(x => x.st === 'partial' && x.src === 'migrated')).toBe(true)
  })
  it('leaves out free text it cannot read with confidence', () => {
    const f: Fields = { k_instr: fs('Open to advice'), l_own: fs('Applicants are owners, each 1/2 full ownership'), a_stage: fs('Received quotations from construction companies'), a_units: fs('A-83m2, B-60m2') }
    const s = suggestFromV1(f, { geo: null, instrument: [] })
    expect(Object.keys(s)).toEqual([])
  })
  it('uses the instrument already on the project when the text is vague', () => {
    expect(suggestFromV1({ k_instr: fs('Bridging loan') }, { instrument: ['senior'] })['deal.instrument']?.v).toBe('senior_loan')
  })
  it('knows Portugal from the region code', () => {
    expect(suggestFromV1({}, { geo: 'LIS' })['deal.country'].v).toBe('PT')
  })
})

describe('merging and confirming', () => {
  it('never overwrites what the developer already answered', () => {
    const cur = { 'deal.country': { st: 'filled' as const, v: 'PT', n: null, src: 'edit' as const } }
    const merged = withSuggestions(cur, { 'deal.country': { st: 'partial', v: 'ES', n: null, src: 'migrated' }, 'asset.stage': { st: 'partial', v: 'licensed', n: null, src: 'migrated' } })
    expect(merged['deal.country'].v).toBe('PT')
    expect(merged['asset.stage'].v).toBe('licensed')
  })
  it('confirm all turns suggestions into answers and leaves the rest alone', () => {
    const f = confirmSuggestions({ a: { st: 'partial', v: 'x', n: null, src: 'migrated' }, b: { st: 'partial', v: 'y', n: null, src: 'chat' } })
    expect(f.a.st).toBe('filled')
    expect(f.b.st).toBe('partial')
    expect(suggestionKeys(f)).toEqual([])
  })
})
