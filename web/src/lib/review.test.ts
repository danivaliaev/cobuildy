import { describe, expect, it } from 'vitest'
import { ratios, reviewFlags, type Review } from './review'

const base = (): Review => ({
  project: { id: 'p', code: 'P-1', title: 'T', status: 'teaser_review', ask_eur: 500000, cost_eur: 900000, gdv_eur: 1180000, ltc: 0.556, margin: 0.311, license: 'granted', readiness: 100, created_at: '', updated_at: '',
    profile: { fields: { k_equity: { n: 400000, st: 'filled', src: 'chat' }, l_price: { n: 200000, st: 'filled', src: 'chat' }, k_ask: { n: 500000, st: 'filled', src: 'doc' }, p_status: { v: 'Granted', st: 'filled', src: 'chat' } } } },
  docs: [{ id: 'd', kind: 'Other', title: 'Teaser', file_name: 'teaser.pdf', size_bytes: 1, mime: 'application/pdf', field_key: null, storage_path: 'x', verified: false, created_at: '' }],
  owner: { id: 'o', full_name: 'Ana Silva', phone: '+351', email: 'a@x.com', registered_at: '', last_sign_in_at: null, providers: ['email'] },
  company: { name: 'Greenkingdom Lda', website: null, founded: null, delivered: 0, volume_m: 0, units: 0, active: 0, team: 0, refs: 0, ver_registry: false, ver_web: false, ver_fin: false, ver_refs: false },
  company_checks: [], related_projects: [], funnel: [],
})

describe('review flags', () => {
  it('flags a funnel run that disagrees with the project', () => {
    const r = base(); r.funnel = [{ created_at: '2026-11-29T10:00:00Z', completed_at: null, step: 8, score: 93, answers: { ask: 600000, gdv: 10000000, equity: 500000 }, name: 'Ana Silva', phone: null, source: null }]
    const t = reviewFlags(r).find(f => f.title.startsWith('Funnel figures'))
    expect(t?.text).toContain('GDV €10M then, €1.18M now')
    expect(t?.text).toContain('equity €500k then, €400k now')
  })
  it('flags unverified company, unverified documents, missing documents and a second account on the same phone', () => {
    const r = base(); r.related_projects = [{ code: 'P-2', title: 'x', status: 'teaser_review', readiness: 9, ask_eur: null, gdv_eur: null, created_at: '', same_account: false, owner_name: 'A', owner_email: 'b@x.com' }]
    const titles = reviewFlags(r, [{ key: 'licence', label: 'Planning licence' }]).map(f => f.title)
    expect(titles).toContain('Company not verified')
    expect(titles).toContain('No document has been verified')
    expect(titles).toContain('1 supporting document missing')
    expect(titles).toContain('Same phone on another account')
    expect(titles).toContain('Licence stated as granted, no licence file')
  })
  it('is quiet when ask plus equity covers the cost', () => {
    const r = base()
    expect(reviewFlags(r).some(f => f.title.includes('Cost is not covered'))).toBe(false)
    r.project.cost_eur = 1200000
    expect(reviewFlags(r).some(f => f.title.includes('Cost is not covered'))).toBe(true)
  })
  it('computes ratios from the stated figures', () => {
    expect(ratios(base()).find(x => x.label === 'Loan to GDV')?.value).toBe('42%')
  })
})
