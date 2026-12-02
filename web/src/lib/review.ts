// What a reviewer needs to see before approving a teaser: facts from the database and the points that look wrong.
// The database call is admin_project_review. Everything here is read-only arithmetic on that answer.

export type FieldVal = { v?: string; n?: number | null; st?: string; src?: string; from?: { doc?: string; ref?: string; name?: string } }
export interface ReviewDoc { id: string; kind: string; title: string; file_name: string | null; size_bytes: number | null; mime: string | null; field_key: string | null; storage_path: string | null; verified: boolean; created_at: string }
export interface ReviewFunnel { created_at: string; completed_at: string | null; step: number; score: number | null; answers: Record<string, unknown> | null; name: string | null; phone: string | null; source: { entry?: string } | null }
export interface ReviewRelated { code: string; title: string; status: string; readiness: number; ask_eur: number | null; gdv_eur: number | null; created_at: string; same_account: boolean; owner_name: string | null; owner_email: string | null }
export interface Review {
  project: Record<string, unknown> & { id: string; code: string; title: string; status: string; ask_eur: number | null; cost_eur: number | null; gdv_eur: number | null; ltc: number | null; margin: number | null; license: string | null; readiness: number; created_at: string; updated_at: string; profile: { fields?: Record<string, FieldVal> } | null }
  docs: ReviewDoc[]
  owner: { id: string; full_name: string | null; phone: string | null; email: string | null; registered_at: string; last_sign_in_at: string | null; providers: string[] | null } | null
  company: { name: string; website: string | null; founded: number | null; delivered: number; volume_m: number; units: number; active: number; team: number; refs: number; ver_registry: boolean; ver_web: boolean; ver_fin: boolean; ver_refs: boolean } | null
  company_checks: Array<{ check_key: string; note: string | null; checked_at: string }>
  related_projects: ReviewRelated[]
  funnel: ReviewFunnel[]
}
export interface Flag { level: 'warn' | 'info'; title: string; text: string }

const money = (v: number) => (v >= 1e6 ? `€${(Math.round(v / 1e4) / 100).toString()}M` : `€${Math.round(v / 1e3)}k`)
const norm = (s: string | null | undefined) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : null)
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

/** Figures the developer stated in the project profile, in euros. */
export function stated(r: Review) {
  const f = r.project.profile?.fields ?? {}
  return { ask: num(r.project.ask_eur) ?? num(f.k_ask?.n), equity: num(f.k_equity?.n), cost: num(r.project.cost_eur) ?? num(f.f_cost?.n), gdv: num(r.project.gdv_eur) ?? num(f.f_gdv?.n), land: num(f.l_price?.n) }
}

export function ratios(r: Review): Array<{ label: string; value: string }> {
  const s = stated(r)
  const out: Array<{ label: string; value: string }> = []
  const pct = (x: number) => `${Math.round(x * 100)}%`
  if (s.ask && s.cost) out.push({ label: 'Loan to cost (LTC)', value: pct(s.ask / s.cost) })
  if (s.ask && s.gdv) out.push({ label: 'Loan to GDV', value: pct(s.ask / s.gdv) })
  if (s.gdv && s.cost) out.push({ label: 'Margin on cost', value: pct((s.gdv - s.cost) / s.cost) })
  if (s.equity && s.cost) out.push({ label: 'Developer equity share of cost', value: pct(s.equity / s.cost) })
  if (s.gdv && s.ask) out.push({ label: 'GDV covers the loan', value: `${(s.gdv / s.ask).toFixed(1)}×` })
  return out
}

export function reviewFlags(r: Review, expectedDocs: Array<{ key: string; label: string }> = []): Flag[] {
  const flags: Flag[] = []
  const s = stated(r)
  const f = r.project.profile?.fields ?? {}

  // 1. The funnel answers behind the account against what the project says now.
  const runs = r.funnel.filter(x => x.answers && (num(x.answers.ask) || num(x.answers.gdv) || num(x.answers.equity)))
  for (const run of runs) {
    const a = run.answers!
    const diffs: string[] = []
    for (const [key, label, now] of [['ask', 'ask', s.ask], ['gdv', 'GDV', s.gdv], ['equity', 'equity', s.equity]] as const) {
      const was = num(a[key])
      if (was && now && Math.max(was, now) / Math.min(was, now) >= 1.2) diffs.push(`${label} ${money(was)} then, ${money(now)} now`)
    }
    if (diffs.length) flags.push({ level: 'warn', title: `Funnel figures do not match (${day(run.created_at)})`, text: `${diffs.join('; ')}. Ask the developer which is right.` })
  }

  // 2. Does the money add up?
  if (s.cost && s.ask && s.equity) {
    const gap = s.cost - (s.ask + s.equity)
    if (Math.abs(gap) / s.cost > 0.05) flags.push({ level: 'warn', title: 'Cost is not covered by ask plus equity', text: `Total cost ${money(s.cost)}, ask ${money(s.ask)} plus equity ${money(s.equity)} = ${money(s.ask + s.equity)}. ${gap > 0 ? `${money(gap)} of the cost has no source.` : `Funding exceeds cost by ${money(-gap)}.`}` })
  }
  if (s.cost && s.land && s.equity && s.ask && s.land + s.equity + s.ask === s.cost) { /* consistent, nothing to say */ }
  if (r.project.margin != null && (r.project.margin > 0.6 || r.project.margin < 0.05)) flags.push({ level: 'warn', title: 'Unusual margin', text: `Margin on cost is ${Math.round(r.project.margin * 100)}%. Check the GDV and cost figures against documents.` })
  if (r.project.ltc != null && r.project.ltc > 0.75) flags.push({ level: 'warn', title: 'High loan to cost', text: `LTC is ${Math.round(r.project.ltc * 100)}%.` })

  // 3. Evidence.
  const files = r.docs.filter(d => d.storage_path)
  const docFields = Object.values(f).filter(x => x.st === 'filled' || x.st === 'partial')
  const fromDoc = docFields.filter(x => x.src === 'doc').length
  if (!files.length) flags.push({ level: 'warn', title: 'No documents uploaded', text: 'Every figure is self-reported.' })
  else if (!files.some(d => d.verified)) flags.push({ level: 'warn', title: 'No document has been verified', text: `${files.length} file${files.length === 1 ? '' : 's'} uploaded, none marked as checked.` })
  if (docFields.length && fromDoc / docFields.length < 0.5) flags.push({ level: 'info', title: 'Mostly self-reported', text: `${fromDoc} of ${docFields.length} answers come from a document; the rest were typed or said in chat.` })
  const have = new Set(r.docs.filter(d => d.storage_path && d.field_key).map(d => d.field_key))
  const missing = expectedDocs.filter(d => !have.has(d.key))
  if (missing.length) flags.push({ level: 'warn', title: `${missing.length} supporting document${missing.length === 1 ? '' : 's'} missing`, text: missing.map(m => m.label).join(', ') })
  const lic = f.p_status
  if (lic && (lic.st === 'filled') && /grant|approved|concedid|aprobad/i.test(lic.v ?? '') && !r.docs.some(d => d.storage_path && (d.field_key === 'p_status' || /licen|licenc|alvar/i.test(`${d.title} ${d.file_name ?? ''}`)))) flags.push({ level: 'warn', title: 'Licence stated as granted, no licence file', text: 'The licence status rests on the developer’s word.' })

  // 4. Who is behind it.
  const c = r.company
  const checks = c ? [c.ver_registry, c.ver_web, c.ver_fin, c.ver_refs].filter(Boolean).length : 0
  if (!c) flags.push({ level: 'warn', title: 'No company on the account', text: 'Nothing to verify the sponsor against.' })
  else if (checks === 0) flags.push({ level: 'warn', title: 'Company not verified', text: `${c.name}: none of the four checks (registry, website, financials, references) has been done.` })
  const entity = f.d_entity?.v
  if (c && entity && norm(entity) !== norm(c.name) && !norm(entity).includes(norm(c.name)) && !norm(c.name).includes(norm(entity))) flags.push({ level: 'info', title: 'Company name differs', text: `Profile says “${c.name}”, the project says “${entity}”.` })
  const others = r.related_projects
  const sibling = others.filter(o => !o.same_account)
  if (sibling.length) flags.push({ level: 'warn', title: 'Same phone on another account', text: sibling.map(o => `${o.code} (${o.status.replace('_', ' ')}, ${o.owner_email ?? o.owner_name ?? 'other account'})`).join('; ') + '. Likely the same person with a second login: check both projects together.' })
  const mine = others.filter(o => o.same_account)
  if (mine.length) flags.push({ level: 'info', title: 'Other projects on this account', text: mine.map(o => `${o.code} (${o.status.replace('_', ' ')})`).join('; ') })
  const names = new Set([r.owner?.full_name, ...r.funnel.map(x => x.name)].filter(Boolean).map(x => norm(x as string)))
  if (names.size > 1) flags.push({ level: 'info', title: 'Name written differently', text: [...new Set([r.owner?.full_name, ...r.funnel.map(x => x.name)].filter(Boolean) as string[])].join(' · ') })
  if (r.owner && !r.owner.phone) flags.push({ level: 'info', title: 'No phone number', text: 'The developer has not left a phone.' })
  return flags
}
