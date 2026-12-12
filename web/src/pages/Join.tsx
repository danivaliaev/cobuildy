import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../auth'
import { JOIN } from '../i18n/join'
import { FUNNEL } from '../i18n/funnel'
import type { Lang } from '../i18n'
import { eurFor } from '../lib/format'
import { adoptSession } from '../lib/funnelTrack'
import { importCarry } from '../lib/carry'

interface Opened { sid: string; first_name: string; lang: string; score: number | null; answers: { strategy?: string; geo?: string; city?: string; stage?: string; gdv?: number; ask?: number; equity?: number; permit?: string } }
const LANGS: Lang[] = ['en', 'es', 'pt']

/** Opened from a link staff send: shows the project the lead saved and leads to registration, which brings the answers along. */
export function Join() {
  const { session, profile } = useAuth()
  const [data, setData] = useState<Opened | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const token = new URLSearchParams(window.location.search).get('t') ?? ''

  useEffect(() => {
    document.title = 'Cobuildy'
    const m = document.createElement('meta'); m.name = 'robots'; m.content = 'noindex'; document.head.appendChild(m)
    void supabase.rpc('funnel_link_open', { p_token: token }).then(({ data: d }) => { setData((d as Opened | null) ?? null) }, () => setData(null))
    return () => { m.remove() }
  }, [token])

  const lang: Lang = data && LANGS.includes(data.lang as Lang) ? (data.lang as Lang) : (['es', 'pt'].includes(navigator.language.slice(0, 2)) ? (navigator.language.slice(0, 2) as Lang) : 'en')
  const L = JOIN[lang], F = FUNNEL[lang]
  const eur = (n?: number) => (typeof n === 'number' ? eurFor(n, lang === 'en' ? 'en' : 'es') : '—')

  async function go() {
    if (!data) return
    setBusy(true)
    adoptSession(data.sid) // the registration that follows claims this session, exactly as for a visitor of the funnel
    if (session && profile?.role === 'developer') { await importCarry(session.user.id, 'developer'); window.location.assign('/'); return }
    window.location.assign(session ? '/' : '/login?role=developer')
  }

  const a = data?.answers
  const rows: Array<[string, string]> = a ? [
    [L.rows.type, (a.strategy && F.strategy[a.strategy]) || '—'],
    [L.rows.place, a.city || a.geo || '—'],
    [L.rows.stage, (a.strategy && a.stage && F.stages[a.strategy]?.[a.stage]) || '—'],
    [L.rows.gdv, eur(a.gdv)], [L.rows.ask, eur(a.ask)], [L.rows.equity, a.equity === 0 ? F.noEquity : eur(a.equity)],
    [L.rows.permits, (a.permit && F.permits[a.permit]) || '—'],
    ...(data!.score != null ? [[L.rows.score, `${data!.score}/100`] as [string, string]] : []),
  ] : []

  return (
    <div className="fn">
      <header className="fn-top"><span className="fn-logo">Cobuildy</span></header>
      <main className="fn-main" style={{ display: 'grid', justifyItems: 'center' }}>
        <div className="fn-col" style={{ maxWidth: 560, width: '100%' }}>
          {data === undefined && <p className="fn-fine" role="status">{L.loading}</p>}
          {data === null && <section className="fn-result"><h2>{L.invalid}</h2><p>{L.invalidBody}</p></section>}
          {data && (
            <section className="fn-result" aria-label={L.title}>
              <h2>{L.hi(data.first_name)}</h2>
              <p>{L.saved}</p>
              <table className="fn-join"><tbody>{rows.map(([k, v]) => <tr key={k}><td>{k}</td><td>{v}</td></tr>)}</tbody></table>
              <button className="fn-cta" disabled={busy} onClick={() => void go()}>{L.cta}</button>
              <p className="fn-fine">{L.ctaFine}</p>
            </section>
          )}
        </div>
      </main>
    </div>
  )
}
