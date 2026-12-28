import { kindLabel, countryName } from '../../lib/investorKinds'
import { Fragment, useState, type FormEvent } from 'react'
import { supabase, rpc } from '../../lib/supabase'
import { useAuth } from '../../auth'
import { eur, when } from '../../lib/format'
import { Empty, ErrorLine, Field, Pill, useAction, useLoad } from '../../components/ui'
import { ENTRY_LABEL, describeAnswers } from '../../lib/funnel'
import { Link } from 'react-router-dom'
import { USER_FILTERS, cameFrom, countUsers, filterUsers, projectsLink, roleLabel, type UserFilter, type UserRow } from '../../lib/users'
import { notifyChanged } from './counts'
import { ProjectReview } from './ProjectReview'
import { LeadCard } from './LeadCard'
import { GEO, ASSET, INV_GEO, INV_ASSET, INSTRUMENT, CHANNEL, STAGE_LABEL, type InvestorReply, type Invitation, type Investor, type Project, type Role } from '../../lib/types'


export function Invitations({ reloadKey }: { reloadKey: number }) {
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'admin'
  const list = useLoad(async () => {
    const { data, error } = await supabase.from('invitations').select('*').order('created_at', { ascending: false })
    if (error) throw error
    return data as Invitation[]
  }, [reloadKey])
  const act = useAction(list.reload)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('developer')
  const [company, setCompany] = useState('')

  const add = (e: FormEvent) => {
    e.preventDefault()
    void act.run(async () => {
      const { error } = await supabase.from('invitations').insert({ email: email.trim().toLowerCase(), role, company_name: company.trim() || null, invited_by: profile!.id, status: 'pending' })
      if (error) throw error
      setEmail(''); setCompany('')
    })
  }
  const tone = (s: Invitation['status']) => (s === 'accepted' ? 'good' : s === 'approved' || s === 'sent' ? 'plan' : s === 'revoked' ? 'bad' : 'warn')

  return (
    <section className="adm-card">
      <form className="row" onSubmit={add}>
        <div style={{ flex: 2, minWidth: 200 }}><Field label="Email"><input type="email" required value={email} onChange={e => setEmail(e.target.value)} /></Field></div>
        <div style={{ flex: 1, minWidth: 140 }}><Field label="Role"><select value={role} onChange={e => setRole(e.target.value as Role)}><option value="developer">Developer</option><option value="investor">Investor</option><option value="expert">Expert</option><option value="manager">Manager</option></select></Field></div>
        <div style={{ flex: 2, minWidth: 180 }}><Field label="Company"><input value={company} onChange={e => setCompany(e.target.value)} /></Field></div>
        <button className="btn pri" disabled={act.busy} type="submit" style={{ alignSelf: 'end' }}>Add</button>
      </form>
      <ErrorLine error={act.error ?? list.error} />
      {list.data && list.data.length === 0 ? <Empty>No invitations yet.</Empty> : (
        <div className="scrollx"><table>
          <thead><tr><th>Email</th><th>Role</th><th>Company</th><th>Status</th><th>Added</th><th /></tr></thead>
          <tbody>{list.data?.map(i => (
            <tr key={i.id}>
              <td>{i.email}</td><td>{i.role}</td><td>{i.company_name ?? '—'}</td>
              <td><Pill tone={tone(i.status)}>{i.status}</Pill></td><td>{when(i.created_at)}</td>
              <td className="row">
                {isAdmin && i.status === 'pending' && <button className="btn sm pri" disabled={act.busy} onClick={() => void act.run(() => rpc('approve_invite', { p_id: i.id }))}>Approve</button>}
                {isAdmin && ['pending', 'approved', 'sent'].includes(i.status) && <button className="btn sm" disabled={act.busy} onClick={() => void act.run(() => rpc('revoke_invite', { p_id: i.id }))}>Revoke</button>}
              </td>
            </tr>))}</tbody>
        </table></div>
      )}
    </section>
  )
}


interface Req { id: string; name: string; email: string; role: 'developer' | 'investor'; context: string | null; created_at: string }
export function Requests({ onInvited }: { onInvited: () => void | Promise<void> }) {
  const { profile } = useAuth()
  const list = useLoad(async () => {
    const { data, error } = await supabase.from('access_requests').select('*').eq('status', 'new').order('created_at')
    if (error) throw error
    return data as Req[]
  })
  const act = useAction(async () => { await list.reload(); await onInvited(); notifyChanged() })
  const invite = (r: Req) => void act.run(async () => {
    const { error } = await supabase.from('invitations').insert({ email: r.email, role: r.role, company_name: r.name, invited_by: profile!.id, status: 'pending' })
    if (error && !/duplicate|unique/i.test(error.message)) throw error
    const { error: e2 } = await supabase.from('access_requests').update({ status: 'invited' }).eq('id', r.id)
    if (e2) throw e2
  })
  const dismiss = (r: Req) => void act.run(async () => { const { error } = await supabase.from('access_requests').update({ status: 'dismissed' }).eq('id', r.id); if (error) throw error })
  return (
    <section className="adm-card">
      <ErrorLine error={act.error ?? list.error} />
      {list.data && list.data.length === 0 ? <Empty>No new requests.</Empty> : list.data?.map(r => (
        <div className="row card soft" key={r.id}>
          <div className="sp"><b>{r.name}</b> · {r.email} <Pill>{r.role}</Pill><div className="muted">{r.context ?? ''} · {when(r.created_at)}</div></div>
          <button className="btn sm pri" disabled={act.busy} onClick={() => invite(r)}>Create invitation</button>
          <button className="btn sm" disabled={act.busy} onClick={() => dismiss(r)}>Dismiss</button>
        </div>
      ))}
    </section>
  )
}

export function Teasers() {
  const list = useLoad(async () => {
    const { data, error } = await supabase.from('projects').select('*').eq('status', 'teaser_review').order('updated_at')
    if (error) throw error
    return data as Project[]
  })
  const act = useAction(async () => { await list.reload(); notifyChanged() })
  const [open, setOpen] = useState<string | null>(null)
  return (
    <section className="adm-card">
      <ErrorLine error={act.error ?? list.error} />
      {list.data && list.data.length === 0 ? <Empty>Nothing waiting for review.</Empty> : list.data?.map(p => (
        <Fragment key={p.id}>
        <div className="row card soft">
          <div className="sp">
            <b>{p.code} · {p.title}</b>
            <div className="muted">{GEO[p.geo ?? ''] ?? p.geo} · {ASSET[p.asset ?? ''] ?? p.asset} · ask {eur(p.ask_eur)} · cost {eur(p.cost_eur)} · GDV {eur(p.gdv_eur)} · margin {p.margin == null ? '—' : Math.round(p.margin * 100) + '%'}</div>
          </div>
          <button className="btn pri" onClick={() => setOpen(open === p.id ? null : p.id)}>{open === p.id ? 'Hide' : 'Review'}</button>
        </div>
        {open === p.id && <ProjectReview id={p.id} busy={act.busy} onClose={() => setOpen(null)} onApprove={() => void act.run(() => rpc('approve_teaser', { p_project: p.id }))} />}
        </Fragment>
      ))}
    </section>
  )
}

export function Investors() {
  const list = useLoad(async () => {
    const { data, error } = await supabase.from('investors').select('*').order('created_at', { ascending: false }).limit(500)
    if (error) throw error
    return data as Investor[]
  })
  const act = useAction(list.reload)
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [state, setState] = useState<'active' | 'inactive' | 'all'>('active')
  const [open, setOpen] = useState<string | null>(null)
  const all = list.data ?? []
  const cats = [...new Set(all.map(i => i.category).filter(Boolean))] as string[]
  const rows = all.filter(i => (state === 'all' || (state === 'active') === (i.active !== false)) && (!cat || i.category === cat)
    && (!q.trim() || `${i.name} ${i.code} ${i.crm_id ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())))
  const list2 = (xs: string[] | null, dict: Record<string, string>) => (xs?.length ? xs.map(x => dict[x] ?? x).join(', ') : 'any')
  const ticket = (i: Investor) => (i.ticket_min == null && i.ticket_max == null ? 'any' : `${i.ticket_min == null ? '…' : eur(i.ticket_min)} – ${i.ticket_max == null ? '…' : eur(i.ticket_max)}`)
  return (
    <section className="adm-card">
      <ErrorLine error={act.error ?? list.error} />
      <div className="row">
        <input style={{ maxWidth: 240 }} placeholder="Search name or code" aria-label="Search investors" value={q} onChange={e => setQ(e.target.value)} />
        <select aria-label="Category" value={cat} onChange={e => setCat(e.target.value)}><option value="">All categories</option>{cats.map(c => <option key={c}>{c}</option>)}</select>
        <select aria-label="Status" value={state} onChange={e => setState(e.target.value as typeof state)}><option value="active">Active</option><option value="inactive">No criteria yet</option><option value="all">All</option></select>
        <span className="sp muted">{rows.length} of {all.length}</span>
      </div>
      {list.data && all.length === 0 ? <Empty>No investors yet. They appear when an invited investor signs in.</Empty> : (
        <div className="scrollx"><table>
          <thead><tr><th>Investor</th><th>Category</th><th>Instruments</th><th>Regions</th><th>Assets</th><th>Ticket</th><th>KYC</th></tr></thead>
          <tbody>{rows.map(i => (<Fragment key={i.id}>
            <tr onClick={() => setOpen(open === i.id ? null : i.id)} style={{ cursor: 'pointer' }}>
              <td><b>{i.name}</b><div className="muted mono">{i.code} · {kindLabel(i.kind)}{i.user_id ? '' : ' · no login'}</div></td>
              <td>{i.category ?? '—'}</td>
              <td>{list2(i.instruments, INSTRUMENT)}</td><td>{list2(i.geos, INV_GEO)}</td><td>{list2(i.assets, INV_ASSET)}</td><td>{ticket(i)}</td>
              <td onClick={e => e.stopPropagation()}><select aria-label="Set KYC status" value={i.kyc_status} disabled={act.busy} onChange={e => void act.run(() => rpc('set_kyc', { p_investor: i.id, p_status: e.target.value }))}>
                {['none', 'pending', 'passed', 'failed'].map(s => <option key={s}>{s}</option>)}</select></td>
            </tr>
            {open === i.id && <tr><td colSpan={7}>
              <div className="muted">{i.crm ? <>
                <div><b>CRM:</b> {i.crm_id} · {i.crm.type ?? 'platform'} · instrument “{i.crm.instrument}” · ticket “{i.crm.ticket}”</div>
                <div>Geographies: {i.crm.geographies}</div><div>Assets: {i.crm.assets}</div></> : <div>Created on the platform, no CRM record.</div>}
                <div>Email {i.email ?? '—'} · phone {i.phone ?? '—'} · country {countryName(i.country)} · declared {i.declared_qualified_at ? when(i.declared_qualified_at) : 'no'}</div></div>
            </td></tr>}</Fragment>))}</tbody>
        </table></div>
      )}
    </section>
  )
}

type CompanyRow = {
  company_id: string; name: string; website: string | null; founded: number | null; delivered: number; volume_m: number; refs: number
  owner_email: string | null; projects: number
  ver_registry: boolean; ver_web: boolean; ver_fin: boolean; ver_refs: boolean
  notes: Record<string, { note: string | null; at: string }>
}
const CHECKS: Array<{ key: 'registry' | 'web' | 'fin' | 'refs'; flag: 'ver_registry' | 'ver_web' | 'ver_fin' | 'ver_refs'; label: string; hint: string }> = [
  { key: 'registry', flag: 'ver_registry', label: 'Registry', hint: 'The company exists in the commercial registry; founding year and directors match.' },
  { key: 'web', flag: 'ver_web', label: 'Website', hint: 'The site exists, belongs to the company and matches what they declared.' },
  { key: 'fin', flag: 'ver_fin', label: 'Financials', hint: 'Accounts or bank statements were reviewed.' },
  { key: 'refs', flag: 'ver_refs', label: 'References', hint: 'At least one past partner or buyer was contacted and confirmed.' },
]

function CompanyCard({ c, reload }: { c: CompanyRow; reload: () => void | Promise<void> }) {
  const [notes, setNotes] = useState<Record<string, string>>(() => Object.fromEntries(CHECKS.map(k => [k.key, c.notes[k.key]?.note ?? ''])))
  const act = useAction(reload)
  const set = (key: string, passed: boolean) => void act.run(() => rpc('set_company_check', { p_company: c.company_id, p_check: key, p_passed: passed, p_note: notes[key] ?? '' }))
  const passed = CHECKS.filter(k => c[k.flag]).length
  return (
    <div className="card soft">
      <div className="row">
        <b>{c.name}</b><Pill tone={passed === 4 ? 'good' : passed > 0 ? 'plan' : undefined}>{passed} of 4 verified</Pill><span className="sp" />
        <span className="muted">{c.owner_email ?? '—'} · {c.projects} {c.projects === 1 ? 'project' : 'projects'}</span>
      </div>
      <div className="muted">
        Founded {c.founded ?? '—'} · {c.delivered} delivered · €{c.volume_m}M volume · {c.refs} references
        {c.website && <> · <a href={/^https?:/.test(c.website) ? c.website : `https://${c.website}`} target="_blank" rel="noreferrer">{c.website}</a></>}
      </div>
      {CHECKS.map(k => {
        const done = c[k.flag]; const info = c.notes[k.key]
        return (
          <div className="grid2" key={k.key} style={{ alignItems: 'end' }}>
            <div><div className="row"><b>{k.label}</b>{done ? <Pill tone="good">Verified</Pill> : <Pill>Not verified</Pill>}</div>
              <div className="muted">{k.hint}{info && <> Last updated {when(info.at)}.</>}</div></div>
            <div className="row">
              <input className="sp" placeholder="What was checked, and where" value={notes[k.key] ?? ''} onChange={e => setNotes({ ...notes, [k.key]: e.target.value })} />
              {done
                ? <><button className="btn sm" disabled={act.busy || !(notes[k.key] ?? '').trim()} onClick={() => set(k.key, true)}>Save note</button><button className="btn sm" disabled={act.busy} onClick={() => set(k.key, false)}>Revoke</button></>
                : <button className="btn sm pri" disabled={act.busy || !(notes[k.key] ?? '').trim()} onClick={() => set(k.key, true)}>Mark verified</button>}
            </div>
          </div>
        )
      })}
      <ErrorLine error={act.error} />
    </div>
  )
}

type RolloutRow = { master: boolean; company_id: string; name: string; enabled: boolean; note: string | null; projects: number; in_review: number }

function TeaserV2Rollout() {
  const list = useLoad(async () => rpc<RolloutRow[]>('admin_teaser_v2_rollout'))
  const act = useAction(list.reload)
  const rows = list.data ?? []
  const master = rows[0]?.master ?? false
  return (
    <div className="card soft">
      <div className="row">
        <b>New teaser format (v2)</b>
        <Pill tone={master ? 'good' : undefined}>{master ? 'Master switch on' : 'Master switch off'}</Pill><span className="sp" />
        <button className="btn sm" disabled={act.busy || rows.length === 0} onClick={() => void act.run(() => rpc('set_teaser_v2_master', { p_enabled: !master }))}>{master ? 'Switch off for everyone' : 'Switch on'}</button>
      </div>
      <div className="muted">The new format is shown only to companies enabled below, and only while the master switch is on. Existing data is never changed by this switch.</div>
      {rows.map(r => (
        <div className="row" key={r.company_id}>
          <span>{r.name}</span>
          <span className="muted">{r.projects} {r.projects === 1 ? 'project' : 'projects'}{r.in_review > 0 ? `, ${r.in_review} in review` : ''}</span><span className="sp" />
          {r.enabled ? <Pill tone="good">v2 on</Pill> : <Pill>v1</Pill>}
          <button className="btn sm" disabled={act.busy} onClick={() => void act.run(() => rpc('set_teaser_v2_rollout', { p_company: r.company_id, p_enabled: !r.enabled }))}>{r.enabled ? 'Turn off' : 'Turn on'}</button>
        </div>
      ))}
      <ErrorLine error={list.error ?? act.error} />
    </div>
  )
}

type ProjectSwitch = { project_id: string; code: string; title: string; status: string; company_name: string | null; enabled: boolean }

function TeaserV2Projects() {
  const list = useLoad(async () => rpc<ProjectSwitch[]>('admin_teaser_v2_projects'))
  const act = useAction(list.reload)
  const rows = list.data ?? []
  return (
    <div className="card soft">
      <b>New teaser format (v2) by project</b>
      <div className="muted">Draft and in-review projects. A project is on when it is switched on here or its company is switched on above, and the master switch is on.</div>
      {rows.map(r => (
        <div className="row" key={r.project_id}>
          <span>{r.code} · {r.title}</span><span className="muted">{r.company_name ?? 'no company'} · {r.status}</span><span className="sp" />
          {r.enabled ? <Pill tone="good">v2 on</Pill> : <Pill>v1</Pill>}
          <button className="btn sm" disabled={act.busy} onClick={() => void act.run(() => rpc('set_teaser_v2_project', { p_project: r.project_id, p_enabled: !r.enabled }))}>{r.enabled ? 'Turn off' : 'Turn on'}</button>
        </div>
      ))}
      <ErrorLine error={list.error ?? act.error} />
    </div>
  )
}

export function Companies() {
  const list = useLoad(async () => rpc<CompanyRow[]>('admin_companies'))
  return (
    <section className="adm-card">
      <TeaserV2Rollout />
      <TeaserV2Projects />
      <ErrorLine error={list.error} />
      {list.data && list.data.length === 0 ? <Empty>No companies yet.</Empty> : list.data?.map(c => <CompanyCard key={c.company_id} c={c} reload={list.reload} />)}
    </section>
  )
}

export function Replies() {
  const list = useLoad(() => rpc<InvestorReply[]>('admin_investor_replies'))
  const act = useAction(async () => { await list.reload(); notifyChanged() })
  const [form, setForm] = useState<Record<string, { channel: string; note: string }>>({})
  const f = (id: string) => form[id] ?? { channel: 'email', note: '' }
  const set = (id: string, v: Partial<{ channel: string; note: string }>) => setForm({ ...form, [id]: { ...f(id), ...v } })
  const rec = (id: string, reply: 'interest' | 'pass') => void act.run(() => rpc('record_investor_reply', { p_deal: id, p_reply: reply, p_channel: f(id).channel, p_note: f(id).note || null }))
  const waiting = (list.data ?? []).filter(r => r.stage === 'sent')
  const done = (list.data ?? []).filter(r => r.reply)
  return (
    <section className="adm-card">
      <ErrorLine error={act.error ?? list.error} />
      {waiting.length === 0 ? <Empty>No teasers waiting for an answer.</Empty> : waiting.map(r => (
        <div className="card soft" key={r.deal_id}>
          <div className="row"><b>{r.investor_name}</b><span className="muted">{r.investor_code} · {r.investor_category}</span><span className="sp" /><span className="muted">{r.project_code} · sent {when(r.sent_at)}</span></div>
          <div className="row">
            <select style={{ maxWidth: 160 }} value={f(r.deal_id).channel} onChange={e => set(r.deal_id, { channel: e.target.value })}>{Object.entries(CHANNEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <input className="sp" placeholder="Note, e.g. replied to our email, wants the NDA (if passing: the reason, the developer will see it)" value={f(r.deal_id).note} onChange={e => set(r.deal_id, { note: e.target.value })} />
            <button className="btn sm pri" disabled={act.busy} onClick={() => rec(r.deal_id, 'interest')}>Record interest</button>
            <button className="btn sm" disabled={act.busy} onClick={() => rec(r.deal_id, 'pass')}>Record pass</button>
          </div>
        </div>
      ))}
      {done.length > 0 && <>
        <h3>Recorded</h3>
        {done.map(r => <div className="muted" key={r.deal_id}>{r.investor_name} · {r.project_code}: {r.reply === 'interest' ? 'interest' : 'pass'} recorded by {r.recorded_by ?? 'staff'} via {CHANNEL[r.channel ?? ''] ?? r.channel}, {when(r.recorded_at ?? '')} · now {STAGE_LABEL[r.stage]}{r.note ? ` · ${r.note}` : ''}</div>)}
      </>}
    </section>
  )
}

type FunnelReport = {
  steps: number[]; completed: number; cta: number; registered: number
  campaigns: Array<{ entry: string; campaign: string; started: number; contacts: number; completed: number; registered: number }>
  leads: Array<{ id: string; at: string; name: string | null; phone: string | null; step: number; score: number | null; completed: boolean; cta: boolean; registered: boolean
    email: string | null; account: 'yes' | 'pending' | 'no'; account_guess: boolean
    answers: Record<string, unknown> | null; entry: string; campaign: string }>
}
const FUNNEL_STEPS = ['Opened the page', 'Project type', 'Location', 'Project stage', 'GDV', 'Capital needed', 'Own equity', 'Permits', 'Left name and phone']
const pct = (n: number, of: number) => (of > 0 ? `${Math.round((100 * n) / of)}%` : '—')

export function Funnel() {
  const [days, setDays] = useState(30)
  const [entry, setEntry] = useState('')
  const [openLead, setOpenLead] = useState<string | null>(null)
  const rep = useLoad(() => rpc<FunnelReport>('admin_funnel_report', { p_days: days, p_entry: entry || null }), [days, entry])
  const r = rep.data
  const opened = r?.steps[0] ?? 0
  const rows: Array<[string, number]> = r ? [
    ...FUNNEL_STEPS.map((l, k) => [k === 0 || k === 8 ? l : `Answered: ${l}`, r.steps[k] ?? 0] as [string, number]),
    ['Saw the result', r.completed], ['Pressed “Unlock your investor matches”', r.cta], ['Registered', r.registered],
  ] : []
  return (
    <section className="adm-card">
      <div className="row"><select aria-label="Period" value={days} onChange={e => setDays(+e.target.value)}>
        <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={0}>All time</option></select>
        <select aria-label="Source" value={entry} onChange={e => setEntry(e.target.value)}>
          <option value="">All sources</option><option value="meta">Meta page</option><option value="site">Main site chat</option></select></div>
      <ErrorLine error={rep.error} />
      {r && (opened === 0 ? <Empty>Nobody opened the funnel in this period.</Empty> : <>
        <div className="scrollx"><table>
          <thead><tr><th>Step</th><th>People</th><th>Of those who opened</th><th>Lost since the previous step</th></tr></thead>
          <tbody>{rows.map(([l, n], k) => (
            <tr key={l}><td>{l}</td><td>{n}</td><td>{pct(n, opened)}</td><td>{k === 0 ? '' : rows[k - 1][1] - n > 0 ? `−${rows[k - 1][1] - n}` : '0'}</td></tr>))}</tbody>
        </table></div>
        <h3>Campaigns</h3>
        <div className="scrollx"><table>
          <thead><tr><th>Source</th><th>Campaign</th><th>Opened</th><th>Left contacts</th><th>Saw result</th><th>Registered</th></tr></thead>
          <tbody>{r.campaigns.map(c => <tr key={`${c.entry}|${c.campaign}`}><td>{ENTRY_LABEL[c.entry] ?? c.entry}</td><td>{c.campaign}</td><td>{c.started}</td><td>{c.contacts} ({pct(c.contacts, c.started)})</td><td>{c.completed}</td><td>{c.registered} ({pct(c.registered, c.started)})</td></tr>)}</tbody>
        </table></div>
        <h3>Leads</h3>
        {r.leads.length === 0 ? <Empty>No leads yet.</Empty> : <div className="scrollx"><table>
          <thead><tr><th>When</th><th>Name</th><th>Phone</th><th>Email</th><th>Project</th><th>Score</th><th>Got to</th><th>Source</th><th>Campaign</th><th>Account</th></tr></thead>
          <tbody>{r.leads.map(l => (
            <Fragment key={l.id}>
            <tr>
              <td>{when(l.at)}</td><td><button type="button" className="linkbtn" aria-expanded={openLead === l.id} onClick={() => setOpenLead(openLead === l.id ? null : l.id)}>{l.name ?? 'Open'}</button></td><td>{l.phone ? <a href={`tel:${l.phone.replace(/[^+0-9]/g, '')}`}>{l.phone}</a> : '—'}</td>
              <td>{l.email ?? '—'}{l.email && l.account_guess && <span className="muted" title="Matched by time and first name"> ~</span>}</td>
              <td>{describeAnswers(l.answers).join(' · ') || '—'}</td>
              <td>{l.score ?? '—'}</td>
              <td>{l.cta ? 'Pressed Unlock' : l.completed ? 'Saw result' : l.step >= 8 ? 'Left contacts' : `Question ${l.step}`}</td>
              <td>{ENTRY_LABEL[l.entry] ?? l.entry}</td><td>{l.campaign}</td><td>{l.account === 'yes' ? <Pill tone="good">yes</Pill> : l.account === 'pending' ? <Pill tone="warn">not finished</Pill> : <Pill>no</Pill>}</td>
            </tr>
            {openLead === l.id && <tr><td colSpan={10}><LeadCard id={l.id} onClose={() => setOpenLead(null)} /></td></tr>}
            </Fragment>))}</tbody>
        </table></div>}
      </>)}
    </section>
  )
}


export function Users() {
  const [filter, setFilter] = useState<UserFilter>('all')
  const [q, setQ] = useState('')
  const [openLead, setOpenLead] = useState<string | null>(null)
  const list = useLoad(() => rpc<UserRow[]>('admin_users'), [])
  // Which projects belong to whom, so that a project count can open the project.
  const owned = useLoad(async () => {
    const { data, error } = await supabase.from('projects').select('id,owner_id').limit(2000)
    if (error) throw error
    const by: Record<string, string[]> = {}
    for (const p of data as Array<{ id: string; owner_id: string }>) (by[p.owner_id] ??= []).push(p.id)
    return by
  }, [])
  const rows = list.data ?? []
  const shown = filterUsers(rows, filter, q)
  const counts = countUsers(rows)
  const tone = (r: UserRow['role']) => (r === 'developer' ? 'plan' : r === 'investor' ? 'good' : r === 'pending' || r === 'unconfirmed' ? 'warn' : undefined)
  return (
    <section className="adm-card">
      <div className="row">
        <select aria-label="Role" value={filter} onChange={e => setFilter(e.target.value as UserFilter)}>
          {USER_FILTERS.map(([k, l]) => <option key={k} value={k}>{l} ({counts[k]})</option>)}</select>
        <input aria-label="Search" type="search" placeholder="Name, email, phone, campaign" value={q} onChange={e => setQ(e.target.value)} style={{ flex: 1, minWidth: 220 }} />
      </div>
      <ErrorLine error={list.error} />
      {list.data && (shown.length === 0 ? <Empty>No users match.</Empty> : <div className="scrollx"><table>
        <thead><tr><th>Registered</th><th>Name</th><th>Email</th><th>Phone</th><th>Role</th><th>Company</th><th>Projects</th><th>Came from</th><th>Funnel</th></tr></thead>
        <tbody>{shown.map(r => (
          <Fragment key={r.id}>
          <tr>
            <td>{when(r.created_at)}</td><td>{r.name ?? '—'}</td><td>{r.email ?? '—'}</td>
            <td>{r.phone ? <><a href={`tel:${r.phone.replace(/[^+0-9]/g, '')}`}>{r.phone}</a>{r.guessed && <span className="muted" title="Matched to the funnel session by time and first name"> ~</span>}</> : '—'}</td>
            <td><Pill tone={tone(r.role)}>{roleLabel(r.role)}</Pill></td>
            <td>{r.company ?? '—'}</td><td>{r.projects > 0 ? <Link to={projectsLink(r.id, owned.data?.[r.id] ?? [])} title="Open the project">{r.projects}</Link> : r.projects}</td>
            <td>{cameFrom(r, ENTRY_LABEL)}</td>
            <td>{r.entry && r.session_id ? <button type="button" className="linkbtn" aria-expanded={openLead === r.session_id} onClick={() => setOpenLead(openLead === r.session_id ? null : r.session_id)}>{`${r.cta ? 'Pressed Unlock' : r.completed ? 'Saw result' : 'Left contacts'}${r.score != null ? ` · ${r.score}` : ''}`}</button> : '—'}</td>
          </tr>
          {openLead && openLead === r.session_id && <tr><td colSpan={9}><LeadCard id={openLead} onClose={() => setOpenLead(null)} /></td></tr>}
          </Fragment>))}</tbody>
      </table></div>)}
    </section>
  )
}
