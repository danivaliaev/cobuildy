import { describe, expect, it } from 'vitest'
import { V2_FIELDS, applies, autoFill, completion, missing, nextV2, readyToSubmit, warnings, type V2Fields, type V2State } from './teaserV2'

const ok = (v: string, n: number | null = null, d?: unknown): V2State => ({ st: 'filled', v, n, d, src: 'chat' })
const base = (over: V2Fields = {}): V2Fields => ({
  'deal.instrument': ok('senior_loan'), 'deal.asset_type': ok('residential_building'), 'asset.stage': ok('licensed'), 'permit.status': ok('granted'), ...over,
})

describe('teaser v2 spec', () => {
  it('has 75 fields: 62 teaser and 13 contacto', () => {
    expect(V2_FIELDS).toHaveLength(75)
    expect(V2_FIELDS.filter(f => f.stage === 'teaser')).toHaveLength(62)
    expect(V2_FIELDS.filter(f => f.stage === 'contacto')).toHaveLength(13)
    expect(new Set(V2_FIELDS.map(f => f.key)).size).toBe(75)
  })
})

describe('applicability', () => {
  const def = (k: string) => V2_FIELDS.find(f => f.key === k)!
  it('debt-only fields are skipped for equity deals', () => {
    expect(applies(def('sec.primary'), base())).toBe(true)
    expect(applies(def('sec.primary'), base({ 'deal.instrument': ok('equity') }))).toBe(false)
    expect(applies(def('ask.target_return'), base({ 'deal.instrument': ok('equity') }))).toBe(true)
  })
  it('works fields need works in progress', () => {
    expect(applies(def('econ.cost_to_complete_eur'), base())).toBe(false)
    expect(applies(def('econ.cost_to_complete_eur'), base({ 'asset.stage': ok('works_in_progress') }))).toBe(true)
  })
  it('keeps a conditional field in play while its condition is unanswered', () => {
    expect(applies(def('sec.primary'), {})).toBe(true)
  })
  it('permit number is required only when the permit is granted', () => {
    expect(missing(base(), 'contacto').some(f => f.key === 'permit.number')).toBe(true)
    expect(missing(base({ 'permit.status': ok('filed') }), 'contacto').some(f => f.key === 'permit.number')).toBe(false)
  })
})

describe('completeness', () => {
  it('an empty form is not ready and names the open teaser fields', () => {
    const r = readyToSubmit({})
    expect(r.ok).toBe(false)
    expect(r.missing.length).toBeGreaterThan(20)
    expect(r.missing.every(f => f.stage === 'teaser')).toBe(true)
  })
  it('filling every required teaser field makes it ready; optional and auto fields never block', () => {
    const f: V2Fields = base()
    for (const d of missing(f, 'teaser')) f[d.key] = ok('x', 1)
    expect(readyToSubmit(f).ok).toBe(true)
    expect(missing(f, 'teaser').some(d => d.key === 'ask.repayment_type' || d.key === 'deal.as_of')).toBe(false)
  })
  it('contacto fields do not block the teaser', () => {
    const f: V2Fields = base()
    for (const d of missing(f, 'teaser')) f[d.key] = ok('x', 1)
    expect(missing(f, 'contacto').length).toBeGreaterThan(0)
    expect(readyToSubmit(f).ok).toBe(true)
  })
  it('reports progress', () => {
    const c = completion(base())
    expect(c.done).toBe(4)
    expect(c.pct).toBeGreaterThan(0)
  })
  it('asks teaser questions before contacto', () => {
    expect(V2_FIELDS.find(f => f.key === nextV2({}))!.stage).toBe('teaser')
  })
})

describe('auto fields', () => {
  const now = new Date(Date.UTC(2026, 11, 28))
  it('fills the open flag, data month and repayment month, keeping existing answers', () => {
    const f = autoFill({ 'ask.start_month': ok('2026-12', null, '2026-12'), 'ask.term_months': ok('12', 12), 'deal.as_of': ok('2026-05') }, now)
    expect(f['deal.is_open'].d).toBe(true)
    expect(f['deal.as_of'].v).toBe('2026-05')
    expect(f['ask.repayment_month'].v).toBe('2027-12')
  })
})

describe('warnings', () => {
  it('warns when a licensed stage has no granted permit, but allows "not required"', () => {
    expect(warnings(base({ 'permit.status': ok('filed') })).some(w => w.key === 'permit.status')).toBe(true)
    expect(warnings(base({ 'permit.status': ok('not_required') }))).toHaveLength(0)
  })
  it('warns when the capital stack misses the total cost by more than 3%', () => {
    const stack = ok('3 lines', null, [{ amount_eur: 900 }, { amount_eur: 50 }])
    expect(warnings(base({ capital_stack: stack, 'econ.total_cost_eur': ok('1000', 1000) })).some(w => w.key === 'capital_stack')).toBe(true)
    expect(warnings(base({ capital_stack: ok('2', null, [{ amount_eur: 980 }]), 'econ.total_cost_eur': ok('1000', 1000) }))).toHaveLength(0)
  })
})
