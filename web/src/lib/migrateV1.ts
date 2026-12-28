import { firstInt, instrumentCodes, licenseCode, type Fields } from './profile'
import type { V2Fields, V2State } from './teaserV2'

/**
 * Suggestions for the new teaser format, read from what the developer already told the platform.
 * Every suggestion is "partial" and marked as migrated: the developer confirms or corrects it. Nothing is written to the old profile.
 * Only clear facts are suggested; long or mixed-language free text is left out rather than guessed.
 */
const STAGE: Record<string, string> = {
  'Land identified': 'land_only', 'Land reserved': 'land_only', 'Land purchased': 'land_only', 'Building licence granted': 'licensed',
  'Construction started': 'works_in_progress', 'Construction partially completed': 'works_in_progress', 'Near completion': 'works_in_progress',
  'Property identified': 'land_only', 'Property acquired': 'land_only', 'Renovation started': 'works_in_progress', 'Renovation completed': 'completed',
}
const OWN: Array<[RegExp, string]> = [[/^(owned|purchased|bought)$/i, 'owned_by_borrower'], [/option|reserved/i, 'option'], [/arras/i, 'arras_signed']]
const PT_GEO = new Set(['LIS', 'OPO', 'ALG', 'XPT'])
const ES_GEO = new Set(['CS', 'BCN', 'MAD', 'VLC', 'ISL', 'XES'])

const sug = (v: string, n: number | null = null, d?: unknown): V2State => ({ st: 'partial', v, n, d: d ?? v, src: 'migrated' })
const done = (f: Fields, k: string) => f[k] && (f[k].st === 'filled' || f[k].st === 'partial')
const short = (s: string) => s.trim().slice(0, 200)

export function suggestFromV1(f: Fields, project: { geo?: string | null; instrument?: string[] | null }): V2Fields {
  const out: V2Fields = {}
  const put = (key: string, s: V2State) => { out[key] = s }

  const geo = project.geo ?? ''
  if (ES_GEO.has(geo)) put('deal.country', sug('ES'))
  else if (PT_GEO.has(geo)) put('deal.country', sug('PT'))

  if (done(f, 'k_instr')) {
    const codes = instrumentCodes(f.k_instr.v)
    const list = codes.length ? codes : (project.instrument ?? [])
    if (list.length === 1) put('deal.instrument', sug(list[0] === 'mezz' ? 'mezzanine' : list[0] === 'equity' ? 'equity' : 'senior_loan'))
  }
  if (done(f, 'a_stage') && STAGE[f.a_stage.v]) put('asset.stage', sug(STAGE[f.a_stage.v]))
  if (done(f, 'p_status')) {
    const l = licenseCode(f.p_status.v)
    if (l) put('permit.status', sug(l === 'granted' ? 'granted' : l === 'submitted' ? 'filed' : 'not_filed'))
  }
  if (done(f, 'l_own')) {
    const hit = OWN.find(([re]) => re.test(f.l_own.v))
    if (hit) put('land.ownership', sug(hit[1]))
  }
  const money: Array<[string, string]> = [['k_ask', 'ask.amount_eur'], ['f_cost', 'econ.total_cost_eur'], ['f_gdv', 'econ.gdv_eur'], ['l_price', 'land.price_eur']]
  for (const [from, to] of money) if (done(f, from) && f[from].n) put(to, sug(f[from].v, f[from].n))
  if (done(f, 'a_units')) { const n = /^\s*\d{1,4}\b/.test(f.a_units.v) ? firstInt(f.a_units.v) : null; if (n) put('asset.units_total', sug(String(n), n)) }
  if (done(f, 'a_loc')) put('loc.municipality', sug(short(f.a_loc.v)))
  if (done(f, 'l_title') && /no charges|sin cargas|sem [oô]nus|free of/i.test(f.l_title.v)) put('asset.encumbrances', sug('none'))
  if (done(f, 'd_entity')) put('sponsor.entity_name', sug(short(f.d_entity.v)))
  if (done(f, 'd_track')) put('sponsor.projects_delivered', sug(short(f.d_track.v)))
  return out
}

/** Merge suggestions into the form without touching anything the developer has already answered. */
export const withSuggestions = (current: V2Fields, suggestions: V2Fields): V2Fields => {
  const out: V2Fields = { ...current }
  for (const [k, s] of Object.entries(suggestions)) if (!out[k] || out[k].st === 'empty') out[k] = s
  return out
}
/** "Confirm all": suggestions that came from the old profile become the developer's answers. */
export const confirmSuggestions = (f: V2Fields): V2Fields =>
  Object.fromEntries(Object.entries(f).map(([k, s]) => [k, s.src === 'migrated' && s.st === 'partial' ? { ...s, st: 'filled' as const, src: 'edit' as const } : s]))
export const suggestionKeys = (f: V2Fields) => Object.keys(f).filter(k => f[k].src === 'migrated' && f[k].st === 'partial')
