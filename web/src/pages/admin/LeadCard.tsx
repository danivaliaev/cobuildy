import { rpc } from '../../lib/supabase'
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
