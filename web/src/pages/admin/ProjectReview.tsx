import { useState } from 'react'
import { rpc } from '../../lib/supabase'
import { ErrorLine, Empty, Pill, useAction, useLoad } from '../../components/ui'
import { eur, when } from '../../lib/format'
import { downloadDoc, sizeText } from '../../lib/docs'
import { FIELDS, SECTIONS } from '../../lib/profile'
import { describeAnswers } from '../../lib/funnel'
import { ratios, reviewFlags, type Review } from '../../lib/review'

const SRC: Record<string, string> = { doc: 'from document', chat: 'told in chat', edit: 'typed by developer', form: 'form', site: 'site funnel', system: 'system' }

/** Everything known about a project and its developer, with the points to check, and the Approve button at the end. */
export function ProjectReview({ id, onClose, onApprove, busy, readOnly = false }: { id: string; onClose: () => void; onApprove: () => void; busy: boolean; readOnly?: boolean }) {
  const data = useLoad(() => rpc<Review>('admin_project_review', { p_project: id }), [id])
  const dl = useAction(async () => {})
  const [sure, setSure] = useState(false)
  const r = data.data
  const flags = r ? reviewFlags(r, FIELDS.filter(d => d.doc).map(d => ({ key: d.key, label: d.doc! }))) : []
  const warns = flags.filter(f => f.level === 'warn').length
  const f = r?.project.profile?.fields ?? {}
  return (
    <div className="adm-card" style={{ marginTop: 8 }}>
      <div className="row"><b className="sp">{r ? `${r.project.code} · ${r.project.title}` : 'Loading…'}</b><button className="btn" onClick={onClose}>Close</button></div>
      <ErrorLine error={data.error ?? dl.error} />
      {r && <>
        <h4>Points to check {warns ? <Pill tone="warn">{warns}</Pill> : null}</h4>
        {flags.length === 0 ? <Empty>Nothing looks off.</Empty> : flags.map((x, i) => (
          <div key={i} className="card soft" style={{ marginBottom: 6 }}><b>{x.level === 'warn' ? '⚠ ' : 'ℹ '}{x.title}</b><div className="muted">{x.text}</div></div>
        ))}

        <h4>Numbers</h4>
        <div className="muted">Ask {eur(r.project.ask_eur)} · cost {eur(r.project.cost_eur)} · GDV {eur(r.project.gdv_eur)} · readiness {r.project.readiness}% · submitted {when(r.project.updated_at)}</div>
        <div className="muted">{ratios(r).map(x => `${x.label}: ${x.value}`).join(' · ')}</div>

        <h4>Developer</h4>
        {r.owner ? <div className="muted">
          {r.owner.full_name ?? '—'} · {r.owner.email ?? '—'} · {r.owner.phone ?? 'no phone'}<br />
          Registered {when(r.owner.registered_at)} · last sign-in {when(r.owner.last_sign_in_at)} · via {(r.owner.providers ?? []).join(', ') || '—'}
        </div> : <Empty>No account.</Empty>}
        {r.company ? <div className="muted" style={{ marginTop: 6 }}>
          <b>{r.company.name}</b>{r.company.website ? ` · ${r.company.website}` : ''}{r.company.founded ? ` · founded ${r.company.founded}` : ''}<br />
          Delivered {r.company.delivered} projects, {r.company.units} units, €{r.company.volume_m}M · active {r.company.active} · team {r.company.team} · references {r.company.refs}<br />
          Verified: registry {r.company.ver_registry ? '✓' : '✗'} · website {r.company.ver_web ? '✓' : '✗'} · financials {r.company.ver_fin ? '✓' : '✗'} · references {r.company.ver_refs ? '✓' : '✗'}
          {r.company_checks.map(c => <div key={c.check_key}>{c.check_key}: {c.note ?? '—'} ({when(c.checked_at)})</div>)}
        </div> : null}
        {r.related_projects.length > 0 && <div className="muted" style={{ marginTop: 6 }}><b>Other projects</b>{r.related_projects.map(o => <div key={o.code}>{o.code} · {o.title} · {o.status.replace('_', ' ')} · ask {eur(o.ask_eur)} · GDV {eur(o.gdv_eur)} · {o.same_account ? 'same account' : `other account ${o.owner_email ?? ''}`}</div>)}</div>}

        <h4>Documents ({r.docs.filter(d => d.storage_path).length})</h4>
        {r.docs.length === 0 ? <Empty>No documents.</Empty> : r.docs.map(d => (
          <div className="row" key={d.id}>
            <span className="sp">{d.title} <span className="muted">{d.file_name} · {sizeText(d.size_bytes)} · {when(d.created_at)}</span></span>
            <Pill tone={d.verified ? 'good' : 'warn'}>{d.verified ? 'verified' : 'not verified'}</Pill>
            {d.storage_path && <button className="btn" onClick={() => void dl.run(() => downloadDoc(d.storage_path!, d.file_name))}>Open</button>}
          </div>
        ))}

        <h4>Project answers</h4>
        {SECTIONS.map(sec => {
          const rows = FIELDS.filter(d => d.section === sec.id)
          return <div key={sec.id} style={{ marginBottom: 6 }}><b>{sec.title}</b>
            {rows.map(d => { const v = f[d.key]; return (
              <div className="muted" key={d.key}>{d.label}: {v && v.st !== 'empty' ? <>{v.v || (v.n != null ? eur(v.n) : '—')}{v.st === 'partial' ? ' (partial)' : v.st === 'unknown' ? ' (unknown)' : ''} <i>· {v.from ? `${SRC.doc}: ${v.from.name}${v.from.ref ? `, ${v.from.ref}` : ''}` : SRC[v.src ?? ''] ?? v.src ?? ''}</i></> : '—'}</div>
            ) })}
          </div>
        })}

        <h4>Funnel history ({r.funnel.length})</h4>
        {r.funnel.length === 0 ? <Empty>No funnel runs found for this account or phone.</Empty> : r.funnel.map((x, i) => (
          <div className="muted" key={i}>{when(x.created_at)} · {x.completed_at ? `done, score ${x.score ?? '—'}` : `stopped at step ${x.step}`} · {x.name ?? ''} · {describeAnswers(x.answers).join(' · ')}</div>
        ))}

        {!readOnly && <div className="row" style={{ marginTop: 12 }}>
          <span className="sp muted">{warns ? `${warns} point${warns === 1 ? '' : 's'} to check before approving.` : 'No warnings.'}</span>
          {warns > 0 && !sure ? <button className="btn" onClick={() => setSure(true)}>I checked them</button> : <button className="btn pri" disabled={busy} onClick={onApprove}>Approve teaser</button>}
        </div>}
      </>}
    </div>
  )
}
