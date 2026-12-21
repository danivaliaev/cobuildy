import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { CARRY_KEY } from '../lib/carry'
import { eurFor } from '../lib/format'
import { FUNNEL } from '../i18n/funnel'
import { LANGS, otherLangHref, privacyHref, useLang } from '../i18n'
import { geoCode } from '../lib/profile'
import { loadPlaces, type Place, type Places } from '../lib/places'
import { MetaTestResult } from '../components/MetaTestResult'
import { TEST } from '../i18n/funnelTest'
import { ConsentBanner } from '../components/ConsentBanner'
import { getConsent } from '../lib/consent'
import { adoptSession, logConsent, save, sessionId, TEST_KEY, trafficSource, validName, validPhone } from '../lib/funnelTrack'
import {
  COUNTRIES, PERMITS, REGIONS, STAGES, cleanCity, STRATEGY, complete, initPixel as initPixelReal, metaCookies, numbers, qualified, parseMoney, score, toCarry, track as trackEvent, verdictKey,
  type Answers, type Complete, type Matches, type Strategy, type Unit,
} from '../lib/funnel'

type Step = 'strategy' | 'geo' | 'stage' | 'gdv' | 'ask' | 'equity' | 'permit'
const STEPS: Step[] = ['strategy', 'geo', 'stage', 'gdv', 'ask', 'equity', 'permit']
/** `variant="test"` is /meta-test: the same questions, then an AI assessment and a call booked with Pedro (Spanish, English) or João (Portuguese). It tracks exactly like /meta (pixel and server events, same ids) and adds a Schedule event when a call is booked. Its leads are tagged entry=meta-test.
 *  Opening any address with ?notrack=1 turns tracking off for that browser tab, for internal tests. */
/** Who is shown in the bar on the first screen: photo, name, job and country. */
const BAR_HOSTS: Record<string, Partial<Record<'es' | 'pt', { full: string; photo: string; role: string }>>> = {
  joao: { pt: { full: 'João Loureiro', photo: '/joao.jpg', role: 'Relações com Promotores, Portugal' } },
  pedro: { es: { full: 'Pedro Pacios', photo: '/pedro.jpg', role: 'Relaciones con Promotores, España' } },
  gonzalo: { es: { full: 'Gonzalo Giovannelli', photo: '/gonzalo.jpg', role: 'Responsable de Relaciones con Promotores, España' } },
}

export function Funnel({ variant = 'meta' }: { variant?: 'meta' | 'test' }) {
  const isTest = variant === 'test'
  const muted = useMemo(() => { try { if (new URLSearchParams(window.location.search).get('notrack') === '1') sessionStorage.setItem('cb.notrack', '1'); return sessionStorage.getItem('cb.notrack') === '1' } catch { return false } }, [])
  const track: typeof trackEvent = (...a) => { if (!muted) trackEvent(...a) }
  const lang = useLang()
  const L = FUNNEL[lang]
  /** Portuguese /meta-test: the assessment comes first, name and phone are asked together with the call booking, the AI comment follows the booking. */
  const es = /^\/es\//.test(window.location.pathname)
  /** The gated version, on every Spanish and Portuguese address (/es/meta, /meta, /pt/..., /meta-test): after the 7 questions only a phone number is asked, then an email for the brochure PDF, and only then the assessment. ?gate=0 switches it off (for comparing with the old flow). */
  const gate = (es || lang === 'pt') && new URLSearchParams(window.location.search).get('gate') !== '0'
  /** The booking version: /meta-test, the Spanish ad links, and the gated flow, so every campaign keeps its link. */
  const book = isTest || es || gate
  const late = (isTest && lang === 'pt') || es || gate
  const T = TEST[lang]
  const eur = (n: number) => eurFor(n, lang)
  const regionLabel = (v: string, city?: string) => (city && L.island[city]) || L.region[v] || REGIONS.find(r => r.v === v)?.label || v
  const [a, setA] = useState<Answers>({})
  const [i, setI] = useState(0)
  const [text, setText] = useState('')
  const [bad, setBad] = useState(false)
  const [unit, setUnit] = useState<Unit>('m')
  const [places, setPlaces] = useState<Places | null>(null)
  const [pending, setPending] = useState<string | null>(null) // a typed place we could not place in a region yet
  const [sentHost, setSentHost] = useState('pedro')
  const [phase, setPhase] = useState<'ask' | 'contact' | 'phone' | 'email' | 'think' | 'result'>('ask')
  const sid = useMemo(() => sessionId(isTest ? TEST_KEY : undefined), [isTest])
  const [barHost, setBarHost] = useState<string | null>(lang === 'pt' ? 'joao' : null)
  useEffect(() => {
    if (!gate || lang !== 'es') return
    let live = true, tries = 0, timer = 0
    // The session row exists once step 0 is saved; the server then picks Pedro or Gonzalo and keeps the choice. Retried briefly in case the save is still on its way.
    const ask = () => { tries++; void supabase.functions.invoke('funnel-call', { body: { action: 'host', id: sid, lang } }).then(r => { const h = (r.data as { hostId?: string } | null)?.hostId; if (!live) return; if (h) setBarHost(h); else if (tries < 3) timer = window.setTimeout(ask, 1500) }, () => { if (live && tries < 3) timer = window.setTimeout(ask, 1500) }) }
    timer = window.setTimeout(ask, 600)
    return () => { live = false; window.clearTimeout(timer) }
  }, [gate, lang, sid])
  const bar = barHost ? BAR_HOSTS[barHost]?.[lang === 'pt' ? 'pt' : 'es'] : undefined
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [contactBad, setContactBad] = useState<'name' | 'phone' | null>(null)
  const [who, setWho] = useState<{ name: string; phone: string } | null>(null)
  const [gPhone, setGPhone] = useState('')
  const [gEmail, setGEmail] = useState('')
  const [gName, setGName] = useState('')
  const [gHp, setGHp] = useState('')
  const [gBad, setGBad] = useState<'phone' | 'email' | 'failed' | null>(null)
  const [gBusy, setGBusy] = useState(false)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [knownPhone, setKnownPhone] = useState<string | null>(null)
  const [shown, setShown] = useState(0)
  const [matches, setMatches] = useState<Matches | null>(null)
  const [investors, setInvestors] = useState<number | null>(null)
  const [asked, setAsked] = useState(() => getConsent() !== null)
  const endRef = useRef<HTMLDivElement>(null)
  const step = STEPS[i]
  const suggestions = step === 'geo' && !pending && places ? places.suggest(text) : []

  useEffect(() => {
    document.title = L.title
    const m = document.createElement('meta'); m.name = 'robots'; m.content = 'noindex'; document.head.appendChild(m)
    if (!muted && getConsent() === 'granted') { initPixelReal(); track('ViewContent') }
    const known = getConsent()
    if (known) void logConsent(sid, known, undefined, true) // a choice remembered from an earlier visit: no banner this time
    void save(sid, { step: 0, source: { ...trafficSource(), entry: isTest ? 'meta-test' : 'meta', lang, ...(gate ? { gate: '1' } : {}) } })
    void loadPlaces().then(setPlaces, () => setPlaces(null))
    void supabase.rpc('funnel_stats').then(({ data }) => { const n = (data as { investors?: number } | null)?.investors; if (typeof n === 'number' && n > 0) setInvestors(n) })
    return () => { m.remove() }
  }, [lang])
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }) }, [i, phase, shown, matches, suggestions.length])

  const stages = a.strategy ? STAGES[a.strategy] : []
  const label = (s: Step): string | null => {
    switch (s) {
      case 'strategy': return a.strategy ? L.strategy[a.strategy] ?? null : null
      case 'geo': return a.city ? (L.island[a.city] ?? a.city) : (a.geo ? regionLabel(a.geo) : null)
      case 'stage': return a.strategy && a.stage ? L.stages[a.strategy]?.[a.stage] ?? null : null
      case 'gdv': return a.gdv ? eur(a.gdv) : null
      case 'ask': return a.ask ? eur(a.ask) : null
      case 'equity': return a.equity == null ? null : a.equity === 0 ? L.noEquity : eur(a.equity)
      case 'permit': return a.permit ? L.permits[a.permit] ?? null : null
    }
  }

  function next(patch: Partial<Answers>) {
    const merged = { ...a, ...patch }
    // a different project type has different stages, so the old stage no longer applies
    if (patch.strategy && patch.strategy !== a.strategy) delete merged.stage
    setA(merged); setText(''); setBad(false); setUnit('m'); setPending(null)
    track('FunnelAnswered', true, { step: step, n: i + 1 })
    void save(sid, { step: i + 1, answers: merged })
    if (i < STEPS.length - 1) { setI(i + 1); return }
    if (complete(merged)) { if (gate) setPhase('phone'); else if (late) finish(merged, null); else setPhase('contact') }
  }
  function back() {
    if (phase === 'contact') { setPhase('ask'); setContactBad(null); return }
    if (phase === 'phone') { setPhase('ask'); setGBad(null); return }
    if (phase === 'email') { setPhase('phone'); setGBad(null); return }
    if (i > 0 && phase === 'ask') { setI(i - 1); setText(''); setBad(false) }
  }

  function submitContact(e: FormEvent) {
    e.preventDefault()
    const n = validName(name), ph = validPhone(phone)
    if (!n) return setContactBad('name')
    if (!ph) return setContactBad('phone')
    if (!complete(a)) return
    setContactBad(null); setWho({ name: n, phone: ph })
    void save(sid, { step: 8, answers: a, name: n, phone: ph })
    fireLead(a)
    finish(a, { name: n, phone: ph })
  }


  /** Gated step 1: the phone is saved and the host is told at once. */
  async function submitPhone(e: FormEvent) {
    e.preventDefault()
    const ph = validPhone(gPhone)
    if (!ph) return setGBad('phone')
    if (!complete(a) || gBusy) return
    setGBusy(true); setGBad(null)
    const { data, error } = await supabase.functions.invoke('funnel-call', { body: { action: 'phone', id: sid, phone: ph, lang, hp: gHp } })
    setGBusy(false)
    if (error || !data?.ok) return setGBad('failed')
    setKnownPhone(ph); fireLead(a); setPhase('email')
  }
  /** Gated step 2: the address for the brochure. The assessment appears after it. */
  async function submitEmail(e: FormEvent) {
    e.preventDefault()
    const mail = gEmail.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)) return setGBad('email')
    if (!complete(a) || gBusy) return
    setGBusy(true); setGBad(null)
    const { data, error } = await supabase.functions.invoke('funnel-call', { body: { action: 'email', id: sid, email: mail, name: gName.trim() || undefined, lang, hp: gHp } })
    if (error || !data?.sent) { setGBusy(false); return setGBad('failed') }
    setSentTo(mail); setSentHost(typeof data.hostId === 'string' ? data.hostId : 'pedro'); finish(a, null, true)
  }

  /** Lead and QualifiedLead, in the browser and from the server (same event ids, so Meta counts each once). */
  function fireLead(done: Complete) {
    const q = qualified(done), sc = score(done).total
    track('Lead', false, { content_name: `funnel_${lang}`, value: q ? 1 : 0, currency: 'EUR', score: sc, qualified: q }, `${sid}-lead`)
    if (q) track('QualifiedLead', true, { score: sc }, `${sid}-qlead`)
    // Server-side twin of the same events (deduplicated by event id). It reads the answers from the database and only runs when marketing cookies were accepted.
    if (!muted && getConsent() === 'granted') {
      void supabase.functions.invoke('meta-capi', { body: { id: sid, url: window.location.href.split('#')[0], ...metaCookies() } }).then(() => undefined, () => undefined)
    }
  }

  function finish(done: Complete, contact: { name: string; phone: string } | null, instant = false) {
    const n = numbers(done)
    const sc = score(done)
    const lic = PERMITS.find(p => p.v === done.permit)!.license
    try { localStorage.setItem(CARRY_KEY, JSON.stringify(toCarry(done, sc.total, { sid, ...(contact ?? {}) }))) } catch { /* private mode: the answers are simply not carried over */ }
    // gated flow: the lead was already told the assessment is ready, so no "analysing" animation
    if (!instant) { setPhase('think'); setShown(0) }
    const timer = instant ? 0 : window.setInterval(() => setShown(s => Math.min(L.checks.length, s + 1)), 750)
    const wait = instant ? Promise.resolve() : new Promise(r => window.setTimeout(r, 750 * L.checks.length + 500))
    const call = supabase.rpc('funnel_match', { p_geo: done.geo, p_ask: done.ask, p_license: lic, p_ltc: Math.round(n.ltc * 1000) / 1000, p_margin: Math.round(n.margin * 1000) / 1000 })
      .then(({ data }) => (data as Matches | null) ?? null, () => null)
    void Promise.all([wait, call]).then(([, m]) => { if (timer) window.clearInterval(timer); setGBusy(false); setMatches(m); setPhase('result'); track('FunnelCompleted', true, { score: sc.total }); void save(sid, { result: { score: sc.total, matches: m } }) })
  }

  const pick = (p: Place) => next({ geo: p.geo, city: p.label })
  function submitCity(e: FormEvent) {
    e.preventDefault()
    const city = cleanCity(text)
    if (city.length < 2) return setBad(true)
    const hit = places?.find(city) ?? places?.suggest(city, 1).filter(p => p.name.toLowerCase() === city.toLowerCase())[0]
    if (hit) return pick(hit)
    const geo = geoCode(city)
    if (geo) next({ geo, city })
    else setPending(city)
  }
  function submitMoney(e: FormEvent) {
    e.preventDefault()
    const v = parseMoney(text, step === 'equity', unit)
    if (v == null) return setBad(true)
    next(step === 'gdv' ? { gdv: v } : step === 'ask' ? { ask: v } : { equity: v })
  }

  const typed = parseMoney(text, true, unit)
  const result = useMemo(() => (phase === 'result' && complete(a) ? score(a) : null), [phase, a])
  
  async function unlock() {
    track('UnlockClicked', true)
    if (book) adoptSession(sid)
    await Promise.race([save(sid, { cta: true }), new Promise(r => window.setTimeout(r, 800))])
    const { data } = await supabase.auth.getSession()
    window.location.assign(data.session ? '/' : '/login?role=developer')
  }

  const inCard = book && phase === 'result' && !!result && !!(who || late) && complete(a)
  const resultSection = result && !gate ? (
            <section className="fn-result" aria-label={L.resultTitle}>
              {!gate && <h2>{L.resultTitle}</h2>}
              {!gate && <div className="fn-score"><span className="fn-big">{result.total}</span><span className="fn-of">/100</span><span className="fn-lbl">{L.readiness}</span></div>}
              {!gate && <div className="fn-bar" aria-hidden="true"><i style={{ width: `${result.total}%` }} /></div>}
              {!gate && <p>{L.verdict[verdictKey(result.total)]}</p>}
              {matches && <>
                <h3>{L.matchesTitle}</h3>
                <ul className="fn-matches">
                  <li><b>{matches.high}</b> {L.strong}</li>
                  <li><b>{matches.medium}</b> {L.possible}</li>
                  <li><b>{matches.low}</b> {L.within}</li>
                </ul>
              </>}
              {!book && <><button className="fn-cta" onClick={() => void unlock()}>{L.unlock}</button>
              <p className="fn-fine">{L.unlockFine}</p></>}
            </section>
  ) : null

  return (
    <div className="fn">
      {gate && bar && phase !== 'think' && phase !== 'result' && (
        <div className="fn-hostbar"><img src={bar.photo} alt={bar.full} width={40} height={40} />
          <div><b>{bar.full}</b><span>{bar.role}</span></div></div>
      )}
      <header className="fn-top"><span className="fn-logo">Cobuildy</span>
        <nav className="fn-lang" aria-label="Language">
          {LANGS.map(l => l === lang ? <b key={l} aria-current="true">{l.toUpperCase()}</b> : <a key={l} href={otherLangHref(l)} hrefLang={l}>{l.toUpperCase()}</a>)}
        </nav></header>
      <main className="fn-main">
        <div className={`fn-intro${phase === 'ask' && i === 0 ? '' : ' later'}`}>
          <h1>{L.h1}</h1>
          <p>{L.sub(investors)}</p>
          <ul className="fn-trust">
            {L.trust.map(x => <li key={x}>{x}</li>)}
          </ul>
        </div>
        <div className="fn-col">
        <div className="fn-chat" aria-live="polite">
          {STEPS.slice(0, Math.min(i, STEPS.length - 1) + 1).map((s, k) => {
            const answered = k < i || phase !== 'ask'
            return (
              <div key={s} className="fn-turn">
                <div className="fn-q"><span className="fn-n">{k + 1} / 7</span>{L.q[s]}</div>
                {answered && <div className="fn-a">{label(s)}</div>}
              </div>
            )
          })}

          {phase === 'ask' && (
            <div className="fn-input">
              {(step === 'strategy' || (step === 'geo' && !pending && !text.trim()) || step === 'stage' || step === 'permit') && (
                <div className="fn-chips" role="group" aria-label={L.q[step]}>
                  {step === 'strategy' && STRATEGY.map(o => <button key={o.v} className="fn-chip" onClick={() => next({ strategy: o.v as Strategy })}>{L.strategy[o.v]}</button>)}
                  {step === 'geo' && REGIONS.map(o => <button key={o.label} className="fn-chip" onClick={() => next({ geo: o.v, city: o.city })}>{regionLabel(o.v, o.city)}</button>)}
                  {step === 'stage' && stages.map(o => <button key={o.v} className="fn-chip" onClick={() => next({ stage: o.v })}>{L.stages[a.strategy!]?.[o.v] ?? o.label}</button>)}
                  {step === 'permit' && PERMITS.map(o => <button key={o.v} className="fn-chip" onClick={() => next({ permit: o.v })}>{L.permits[o.v]}</button>)}
                </div>
              )}
              {step === 'geo' && !pending && (
                <form className="fn-money" onSubmit={submitCity}>
                  <input autoComplete="off" autoCapitalize="words" aria-label={L.cityAria} placeholder={L.cityPlaceholder} maxLength={80} value={text}
                    onChange={e => { setText(e.target.value); setBad(false) }} aria-invalid={bad} />
                  <button className="fn-go" type="submit" disabled={cleanCity(text).length < 2}>{L.next}</button>
                  {bad && <span className="fn-bad" role="alert">{L.cityBad}</span>}
                  {suggestions.length > 0 && <div className="fn-units" role="listbox" aria-label={L.suggestions}>
                    {suggestions.map(p => <button key={p.label} type="button" role="option" aria-selected={false} className="fn-chip" onClick={() => pick(p)}>{p.label}</button>)}
                  </div>}
                </form>
              )}
              {step === 'geo' && pending && (
                <div className="fn-input">
                  <div className="fn-q">{L.country(pending)}</div>
                  <div className="fn-chips" role="group" aria-label={L.countryAria}>
                    {COUNTRIES.map(c => <button key={c.v} className="fn-chip" onClick={() => next({ geo: c.v, city: c.v === 'XX' ? `${pending}, other country` : `${pending}, ${c.label}` })}>{L.countries[c.v]}</button>)}
                  </div>
                  <button type="button" className="fn-link" onClick={() => { setPending(null); setText(pending) }}>{L.changePlace}</button>
                </div>
              )}
              {(step === 'gdv' || step === 'ask' || step === 'equity') && (
                <form className="fn-money" onSubmit={submitMoney}>
                  <input autoFocus inputMode="decimal" autoComplete="off" aria-label={L.q[step]} placeholder={L.moneyHint} value={text}
                    onChange={e => { setText(e.target.value); setBad(false) }} aria-invalid={bad} />
                  <button className="fn-go" type="submit" disabled={!text.trim()}>{L.next}</button>
                  <div className="fn-units" role="group" aria-label={L.unitAria}>
                    <button type="button" className={`fn-chip${unit === 'k' ? ' on' : ''}`} aria-pressed={unit === 'k'} onClick={() => setUnit('k')}>{L.thousand}</button>
                    <button type="button" className={`fn-chip${unit === 'm' ? ' on' : ''}`} aria-pressed={unit === 'm'} onClick={() => setUnit('m')}>{L.million}</button>
                    {text.trim() && typed != null && <span className="fn-pre" aria-live="polite">= {typed === 0 ? (lang !== 'en' ? '0 €' : '€0') : eur(typed)}</span>}
                  </div>
                  {bad && <span className="fn-bad" role="alert">{step === 'equity' ? L.moneyBadEquity : L.moneyBad}{L.moneyHint}.</span>}
                  {step === 'equity' && <button type="button" className="fn-link" onClick={() => next({ equity: 0 })}>{L.noEquityBtn}</button>}
                </form>
              )}
              {i > 0 && <button type="button" className="fn-link" onClick={back}>{L.back}</button>}
            </div>
          )}

          {phase === 'contact' && (
            <div className="fn-input">
              <div className="fn-q"><span className="fn-n">{L.lastStep}</span>{L.lastStepBody}</div>
              <form className="fn-contact" onSubmit={submitContact}>
                <input autoFocus autoComplete="name" autoCapitalize="words" aria-label={L.nameAria} placeholder={L.namePh} maxLength={120} value={name}
                  onChange={e => { setName(e.target.value); setContactBad(null) }} aria-invalid={contactBad === 'name'} />
                <input type="tel" inputMode="tel" autoComplete="tel" aria-label={L.phoneAria} placeholder={L.phonePh} maxLength={24} value={phone}
                  onChange={e => { setPhone(e.target.value); setContactBad(null) }} aria-invalid={contactBad === 'phone'} />
                {contactBad && <span className="fn-bad" role="alert">{contactBad === 'name' ? L.nameBad : L.phoneBad}</span>}
                <button className="fn-cta" type="submit">{L.showAssessment}</button>
                <span className="fn-fine">{L.fine} <a href={privacyHref(lang)}>{L.privacy}</a></span>
              </form>
              <button type="button" className="fn-link" onClick={back}>{L.back}</button>
            </div>
          )}

          {phase === 'phone' && (
            <div className="fn-input">
              <div className="fn-q">{T.gatePhoneQ}</div>
              <form className="fn-contact" onSubmit={e => void submitPhone(e)}>
                <input autoFocus type="tel" inputMode="tel" autoComplete="tel" aria-label={L.phoneAria} placeholder={L.phonePh} maxLength={24} value={gPhone}
                  onChange={e => { setGPhone(e.target.value); setGBad(null) }} aria-invalid={gBad === 'phone'} />
                <input className="fn-hp" tabIndex={-1} autoComplete="off" aria-hidden="true" name="website" value={gHp} onChange={e => setGHp(e.target.value)} />
                {gBad && <span className="fn-bad" role="alert">{gBad === 'phone' ? L.phoneBad : T.gateFailed}</span>}
                <button className="fn-cta" type="submit" disabled={gBusy}>{gBusy ? T.gateSending : T.gatePhoneBtn}</button>
                <span className="fn-fine">{T.gatePhoneFine} <a href={privacyHref(lang)}>{L.privacy}</a></span>
              </form>
              <button type="button" className="fn-link" onClick={back}>{L.back}</button>
            </div>
          )}

          {phase === 'email' && (
            <>
              {knownPhone && <div className="fn-a">{knownPhone}</div>}
              <div className="fn-input">
                <div className="fn-q">{T.gateEmailQ}</div>
                <form className="fn-contact" onSubmit={e => void submitEmail(e)}>
                  <input type="text" autoComplete="name" aria-label={T.nameLabel} placeholder={T.gateNamePh} maxLength={120} value={gName}
                    onChange={e => setGName(e.target.value)} />
                  <input autoFocus type="email" inputMode="email" autoComplete="email" aria-label={T.emailLabel} placeholder={T.emailPh} maxLength={200} value={gEmail}
                    onChange={e => { setGEmail(e.target.value); setGBad(null) }} aria-invalid={gBad === 'email'} />
                  <input className="fn-hp" tabIndex={-1} autoComplete="off" aria-hidden="true" name="website" value={gHp} onChange={e => setGHp(e.target.value)} />
                  {gBad && <span className="fn-bad" role="alert">{gBad === 'email' ? T.emailBad : T.gateFailed}</span>}
                  <button className="fn-cta" type="submit" disabled={gBusy}>{gBusy ? T.gateSending : T.gateEmailBtn}</button>
                  <span className="fn-fine">{T.gateEmailFine} <a href={privacyHref(lang)}>{L.privacy}</a></span>
                </form>
              </div>
            </>
          )}

          {who && phase !== 'ask' && phase !== 'contact' && <div className="fn-a">{who.name} · {who.phone}</div>}

          {phase === 'think' && (
            <div className="fn-think" role="status">
              <b>{L.thinking}</b>
              <ul>{L.checks.map((c, k) => <li key={c} className={k < shown ? 'on' : ''}><span aria-hidden="true">{k < shown ? '✓' : '·'}</span>{c}</li>)}</ul>
            </div>
          )}

          {phase === 'result' && result && !inCard && resultSection}
          {inCard && <MetaTestResult gated={gate} scoreSlot={resultSection} knownPhone={knownPhone ?? undefined} knownEmail={sentTo ?? undefined} notice={sentTo ? <>{T.gateThanks(sentTo)} {T.gateDlLead} <a href={`/brochures/Cobuildy_Brochure_${lang === 'pt' ? 'PT' : 'ES'}_${sentHost === 'joao' ? 'Joao' : sentHost === 'gonzalo' ? 'Gonzalo' : 'Pedro'}.pdf`} target="_blank" rel="noopener">{T.gateDl}</a>. {T.gateBelow}</> : undefined} sid={sid} lang={lang} answers={a} who={who} late={late} onSkip={() => void unlock()} onBooked={contact => {
            if (late) { setWho(contact); fireLead(a) } // the contact is known only now, so the Lead is counted at the booking
            const q = qualified(a), sc = score(a).total
            track('Schedule', false, { content_name: `call_${lang}`, score: sc, qualified: q }, `${sid}-schedule`)
            if (!muted && getConsent() === 'granted') void supabase.functions.invoke('meta-capi', { body: { id: sid, event: 'schedule', url: window.location.href.split('#')[0], ...metaCookies() } }).then(() => undefined, () => undefined)
          }} onCallback={contact => { if (late) { setWho(contact); fireLead(a) } }} onRegister={contact => { if (late) { setWho(contact); fireLead(a) } }} />}
          <div ref={endRef} />
        </div>
        </div>
      </main>
      <footer className="fn-foot">
        <span>{L.footer}</span>
        <a href={privacyHref(lang)}>{L.footerLink}</a>
      </footer>
      {!asked && <ConsentBanner lang={lang} sid={sid} onChoose={granted => { setAsked(true); if (granted && !muted) { initPixelReal(); track('ViewContent') } }} />}
    </div>
  )
}
