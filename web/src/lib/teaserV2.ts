import spec from './fields.v2.json'

/** Teaser format v2: 75 fields (62 for the teaser, 13 for "Contacto"). Single source: fields.v2.json (copied to the agent). */
export type V2Status = 'empty' | 'filled' | 'partial' | 'unknown'
export type SourceTag = 'verified_by_cobuildy' | 'sponsor_reported' | 'sponsor_estimate'
export interface V2State { st: V2Status; v: string; n: number | null; d?: unknown; src: '' | 'chat' | 'edit' | 'form' | 'doc' | 'system' | 'migrated'; tag?: SourceTag }
export type V2Fields = Record<string, V2State>
export interface V2Def {
  key: string; block: string; stage: 'teaser' | 'contacto'; type: string; label: string; question: string
  required: boolean; visible: string; options?: string[]; when?: Partial<Record<'instrument' | 'asset_type' | 'stage' | 'permit_status', string[]>>; auto?: boolean
}
export const V2_BLOCKS = spec.blocks as Array<{ id: string; title: string }>
export const V2_FIELDS = spec.fields as V2Def[]
export const V2_KEYS: Record<string, V2Def> = Object.fromEntries(V2_FIELDS.map(f => [f.key, f]))
export const blankV2 = (): V2State => ({ st: 'empty', v: '', n: null, src: '' })

const text = (s: V2State | undefined): string => (s && s.st === 'filled' ? String(s.d ?? s.v ?? '') : '')
const context = (f: V2Fields) => ({
  instrument: text(f['deal.instrument']), asset_type: text(f['deal.asset_type']), stage: text(f['asset.stage']), permit_status: text(f['permit.status']),
})

/** A field applies to the deal when every condition in `when` matches. A condition on something not answered yet keeps the field in play. */
export function applies(d: V2Def, f: V2Fields): boolean {
  if (!d.when) return true
  const c = context(f)
  return (Object.entries(d.when) as Array<[keyof typeof c, string[]]>).every(([k, allowed]) => !c[k] || allowed.includes(c[k]))
}
export const isRequired = (d: V2Def, f: V2Fields) => d.required && applies(d, f)
export const isDone = (s: V2State | undefined) => !!s && s.st === 'filled'

/** Required fields still open, in form order. `auto` fields are filled by the system and never block. */
export function missing(f: V2Fields, stage: 'teaser' | 'contacto' | 'all' = 'all'): V2Def[] {
  return V2_FIELDS.filter(d => !d.auto && (stage === 'all' || d.stage === stage) && isRequired(d, f) && !isDone(f[d.key]))
}
export function completion(f: V2Fields) {
  const req = V2_FIELDS.filter(d => !d.auto && isRequired(d, f))
  const done = req.filter(d => isDone(f[d.key])).length
  return { done, total: req.length, pct: req.length ? Math.round((done / req.length) * 100) : 0 }
}
/** The teaser can go to review when every required teaser field is filled. "Contacto" fields are collected in the same form but do not block the submission. */
export const readyToSubmit = (f: V2Fields) => { const m = missing(f, 'teaser'); return { ok: m.length === 0, missing: m } }
/** The next question: the first open required field, teaser block before contacto. */
export const nextV2 = (f: V2Fields): string | null => {
  const order = (d: V2Def) => (d.stage === 'teaser' ? 0 : 1)
  const open = V2_FIELDS.filter(d => !d.auto && isRequired(d, f) && (f[d.key] ?? blankV2()).st === 'empty')
  return open.length ? [...open].sort((a, b) => order(a) - order(b))[0].key : null
}

const ym = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
const addMonths = (month: string, n: number) => { const [y, m] = month.split('-').map(Number); return ym(new Date(Date.UTC(y, m - 1 + n, 1))) }
const set = (f: V2Fields, key: string, v: string, d?: unknown): void => { f[key] = { st: 'filled', v, n: null, d: d ?? v, src: 'system' } }
/** Fields the system fills in: open flag, data month, repayment month. Existing answers are never overwritten. */
export function autoFill(f: V2Fields, now = new Date()): V2Fields {
  const out: V2Fields = { ...f }
  const empty = (k: string) => (out[k] ?? blankV2()).st === 'empty'
  if (empty('deal.is_open')) set(out, 'deal.is_open', 'yes', true)
  if (empty('deal.as_of')) set(out, 'deal.as_of', ym(now))
  if (empty('sales.as_of') && (isDone(out['sales.units_sold']) || isDone(out['sales.units_reserved']))) set(out, 'sales.as_of', ym(now))
  const start = text(out['ask.start_month']), term = out['ask.term_months']?.n
  if (empty('ask.repayment_month') && /^\d{4}-\d{2}$/.test(start) && term) set(out, 'ask.repayment_month', addMonths(start, term))
  return out
}

export interface Warning { key: string; message: string }
/** Checks that warn but never block saving. */
export function warnings(f: V2Fields): Warning[] {
  const w: Warning[] = []
  const stage = text(f['asset.stage']), permit = text(f['permit.status'])
  if (['licensed', 'works_in_progress', 'completed'].includes(stage) && permit && !['granted', 'not_required'].includes(permit))
    w.push({ key: 'permit.status', message: 'The stage implies a permit, but its status is not "granted" or "not required".' })
  const stack = f.capital_stack?.d, cost = f['econ.total_cost_eur']?.n
  if (Array.isArray(stack) && stack.length && cost) {
    const sum = stack.reduce((a: number, r: { amount_eur?: number }) => a + (Number(r?.amount_eur) || 0), 0)
    if (Math.abs(sum - cost) / cost > 0.03) w.push({ key: 'capital_stack', message: 'The capital stack differs from the total cost by more than 3%.' })
  }
  return w
}
