import { useState } from 'react'
import { rpc } from '../../lib/supabase'
import { messageFor } from '../../i18n/join'
import type { Lang } from '../../i18n'
import { ErrorLine, Pill, useLoad } from '../../components/ui'
import { ENTRY_LABEL, answerRows, leadFlags, qualified } from '../../lib/funnel'
import { eur } from '../../lib/format'

interface Lead {
  id: string; created_at: string; updated_at: string; completed_at: string | null; cta_at: string | null; step: number; score: number | null
  matches: { high?: number; medium?: number; low?: number } | null; source: Record<string, string> | null; answers: Record<string, unknown> | null
  name: string | null; phone: string | null; email: string | null; account: 'yes' | 'pending' | 'no'; account_guess: boolean
}
const at = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null)
const gap = (a: string, b: string | null) => {
  if (!b) return ''
  const s = Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 1000))
  return s < 90 ? ` (${s} s)` : ` (${Math.round(s / 60)} min)`
}
interface LinkRow { created_at: string; expires_at: string; opens: number; first_opened_at: string | null; revoked: boolean }

/** A link staff send to the lead (WhatsApp or email): it opens the saved project and leads to registration. */
function JoinLink({ lead }: { lead: Lead }) {
  const links = useLoad(() => rpc<LinkRow[]>('admin_funnel_links', { p_session: lead.id }), [lead.id])
  const [text, setText] = useState<string | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const lang = (['en', 'es', 'pt'].includes(lead.source?.lang ?? '') ? lead.source!.lang : 'es') as Lang
  async function make() {
    setErr(null)
    try {
      const t = await rpc<string>('admin_create_funnel_link', { p_session: lead.id })
      const u = `${window.location.origin}/join?t=${t}`
      setUrl(u); setText(messageFor(lang, (lead.name ?? '').split(' ')[0], (lead.answers as { city?: string } | null)?.city ?? null, u))
      void links.reload()
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not create the link') }
  }
  const copy = (what: string, label: string) => { void navigator.clipboard.writeText(what).then(() => { setCopied(label); window.setTimeout(() => setCopied(null), 1500) }) }
  return (
    <>
      <h4>Link for the lead</h4>
      <ErrorLine error={err} />
      <div className="muted">Opens the lead’s saved project and leads to registration. Valid 14 days. Language: {lang.toUpperCase()}.</div>
      {links.data && links.data.length > 0 && <div className="muted">{links.data.map((k, i) => <div key={i}>Created {at(k.created_at)} · {k.opens === 0 ? 'not opened yet' : `opened ${k.opens}× (first ${at(k.first_opened_at)})`}</div>)}</div>}
      <div className="row" style={{ marginTop: 6 }}><button className="btn pri" onClick={() => void make()}>{url ? 'Create another link' : 'Create link'}</button></div>
      {text && url && <div style={{ marginTop: 8 }}>
        <textarea value={text} onChange={e => setText(e.target.value)} rows={5} style={{ width: '100%' }} aria-label="Message to send" />
        <div className="row"><button className="btn" onClick={() => copy(text, 'message')}>Copy message</button><button className="btn" onClick={() => copy(url, 'link')}>Copy link only</button>{lead.phone && <a className="btn" href={`https://wa.me/${lead.phone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener">Open in WhatsApp</a>}{copied && <span className="muted">Copied {copied}</span>}</div>
        <div className="muted">The link is shown only now. Creating another one does not cancel the earlier ones.</div>
      </div>}
    </>
  )
}

const ACCOUNT = { yes: 'has an account', pending: 'has a login, onboarding not finished', no: 'no account' } as const

/** Everything one funnel visitor left: contact, every answer, score and matches, the ad tags and the timeline. */
export function LeadCard({ id, onClose }: { id: string; onClose: () => void }) {
  const data = useLoad(() => rpc<Lead | null>('admin_funnel_lead', { p_id: id }), [id])
  const l = data.data
  const a = l?.answers as { gdv?: number; ask?: number; equity?: number } | null | undefined
  const full = !!a && typeof a.gdv === 'number' && typeof a.ask === 'number' && typeof a.equity === 'number'
  const flags = leadFlags(l?.answers)
  const rows = answerRows(l?.answers)
  const tags = Object.entries(l?.source ?? {}).filter(([, v]) => v !== '')
  return (
    <div className="adm-card" style={{ marginTop: 8 }}>
      <div className="row"><b className="sp">{l ? l.name ?? 'No name' : 'Loading…'}</b><button className="btn" onClick={onClose}>Close</button></div>
      <ErrorLine error={data.error} />
      {l === null && <div className="muted">This lead was not found.</div>}
      {l && <>
        <h4>Contact</h4>
        <div className="muted">
          {l.phone ? <a href={`tel:${l.phone.replace(/[^+0-9]/g, '')}`}>{l.phone}</a> : 'no phone'} · {l.email ?? 'no email'}{l.email && l.account_guess ? ' ~' : ''} · {ACCOUNT[l.account]}
        </div>

        <h4>Answers {full && (qualified(a as { gdv: number; ask: number; equity: number }) ? <Pill tone="good">qualified</Pill> : <Pill>not qualified</Pill>)} {l.score != null && <Pill tone="plan">score {l.score}</Pill>}</h4>
        {rows.length === 0 ? <div className="muted">No answers saved (stopped at step {l.step}).</div> : <table><tbody>{rows.map(([k, v]) => <tr key={k}><td className="muted">{k}</td><td>{v}</td></tr>)}</tbody></table>}
        {flags.map((f, i) => <div key={i} className="card soft" style={{ marginTop: 6 }}><b>{f.level === 'warn' ? '⚠ ' : 'ℹ '}</b>{f.text}</div>)}

        {l.matches && <>
          <h4>Investors the visitor was shown</h4>
          <div className="muted">{l.matches.high ?? 0} strong · {l.matches.medium ?? 0} possible · {l.matches.low ?? 0} within the perimeter</div>
        </>}

        <JoinLink lead={l} />

        <h4>Timeline</h4>
        <div className="muted">
          Opened {at(l.created_at)}
          {l.step >= 8 ? <><br />Left name and phone (step 8)</> : <><br />Stopped at step {l.step}</>}
          {l.completed_at && <><br />Saw the result {at(l.completed_at)}{gap(l.created_at, l.completed_at)}</>}
          {l.cta_at && <><br />Pressed “Unlock your investor matches” {at(l.cta_at)}</>}
          <br />Last activity {at(l.updated_at)}
        </div>

        <h4>Where it came from</h4>
        {tags.length === 0 ? <div className="muted">No tags saved.</div> : <table><tbody>{tags.map(([k, v]) => <tr key={k}><td className="muted">{k === 'entry' ? 'page' : k}</td><td>{k === 'entry' ? ENTRY_LABEL[v] ?? v : v}</td></tr>)}</tbody></table>}
        {l.answers && typeof (l.answers as { ask?: number }).ask === 'number' && <div className="muted" style={{ marginTop: 6 }}>Asked for {eur((l.answers as { ask: number }).ask)}.</div>}
      </>}
    </div>
  )
}
