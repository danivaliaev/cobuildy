import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'
import { TEST } from '../i18n/funnelTest'
import type { Lang } from '../i18n'
import { privacyHref } from '../i18n'
import { fallbackFeedback, type Feedback } from '../lib/feedbackFallback'
import type { Complete } from '../lib/funnel'
import { validName, validPhone } from '../lib/funnelTrack'

interface Slots { hostId?: string; allowed: boolean; duration: number; connected: boolean; calendarOk: boolean; slots: string[]; booking: { start: string; token: string; meet: string | null; email?: string } | null }
interface Done { start: string; token: string; meet: string | null; synced: boolean; email?: string }
const call = async <T,>(body: Record<string, unknown>): Promise<T | null> => {
  const { data, error } = await supabase.functions.invoke('funnel-call', { body })
  return error ? null : (data as T)
}
const HOSTS: Record<string, { name: string; full: string; photo: string; role: Record<Lang, string> }> = {
  joao: { name: 'João', full: 'João Loureiro', photo: '/joao.jpg', role: { en: 'Developer Relations, Cobuildy', es: 'Relaciones con Promotores, Cobuildy', pt: 'Relações com Promotores, Cobuildy' } },
  pedro: { name: 'Pedro', full: 'Pedro Pacios', photo: '/pedro.jpg', role: { en: 'Developer Relations, Cobuildy', es: 'Relaciones con Promotores, Cobuildy', pt: 'Relações com Promotores, Cobuildy' } },
  gonzalo: { name: 'Gonzalo', full: 'Gonzalo Giovannelli', photo: '/gonzalo.jpg', role: { en: 'Head of Developer Relations, Cobuildy', es: 'Responsable de Relaciones con Promotores, Cobuildy', pt: 'Responsável de Relações com Promotores, Cobuildy' } },
}
const zone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone } catch { return 'UTC' } }

/** /meta-test only: the call booking first (so it is never pushed off screen), then the AI assessment. */
export function MetaTestResult({ sid, lang, answers, who, onSkip, onBooked, onCallback, onRegister, scoreSlot, knownPhone, knownEmail, notice, gated }: { sid: string; lang: Lang; answers: Complete; who: { name: string; phone: string } | null; late?: boolean; onSkip: () => void; onBooked?: (contact: { name: string; phone: string }) => void; onCallback?: (contact: { name: string; phone: string }) => void; onRegister?: (contact: { name: string; phone: string }) => void; scoreSlot?: ReactNode; knownPhone?: string; knownEmail?: string; notice?: ReactNode; gated?: boolean }) {
  const L = TEST[lang]
  // The server decides who the lead talks to (João for Portuguese, Pedro or Gonzalo in turns for Spanish) and says so with the slots; the card shows that person.
  const tz = useMemo(zone, [])
  const [fb, setFb] = useState<Feedback | null | undefined>(undefined) // undefined = loading
  const [slots, setSlots] = useState<Slots | null | undefined>(undefined)
  const [day, setDay] = useState<string | null>(null)
  const [start, setStart] = useState<string | null>(null)
  const [email, setEmail] = useState(knownEmail ?? '')
  const [hp, setHp] = useState('')
  const [nm, setNm] = useState('')
  const [ph, setPh] = useState(knownPhone ?? '')
  const [bad, setBad] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<Done | null>(null)
  const [photo, setPhoto] = useState(true)
  const [mode, setMode] = useState<'choose' | 'book' | 'call' | 'reg'>('choose')
  const [cbPh, setCbPh] = useState(who?.phone ?? knownPhone ?? '')
  const [cbDone, setCbDone] = useState<string | null>(null) // the phone we will call
  const [regDone, setRegDone] = useState<string | null>(null) // the email the registration link went to
  const host = HOSTS[slots?.hostId ?? ''] ?? (lang === 'pt' ? HOSTS.joao : HOSTS.pedro)
  const hostReady = slots !== undefined // until the slots arrive we do not know who it is, so no face is shown yet

  useEffect(() => {
    let live = true
    void call<{ feedback: Feedback | null }>({ action: 'feedback', id: sid, lang }).then(r => { if (live) setFb(r?.feedback ?? fallbackFeedback(answers, lang)) })
    return () => { live = false }
  }, [sid, lang]) // eslint-disable-line react-hooks/exhaustive-deps
  const loadSlots = () => call<Slots>({ action: 'slots', id: sid, lang }).then(r => {
    setSlots(r)
    if (r?.booking) setDone({ start: r.booking.start, token: r.booking.token, meet: r.booking.meet, synced: r.connected, email: r.booking.email })
  })
  useEffect(() => { void loadSlots() }, [sid]) // eslint-disable-line react-hooks/exhaustive-deps

  const fmtDay = (iso: string) => new Date(iso).toLocaleDateString(lang, { weekday: 'short', day: 'numeric', month: 'short' })
  const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })
  const dayKey = (iso: string) => new Date(iso).toLocaleDateString('en-CA')
  const days = useMemo(() => {
    const m = new Map<string, string[]>()
    for (const s of slots?.slots ?? []) { const k = dayKey(s); m.set(k, [...(m.get(k) ?? []), s]) }
    return [...m.entries()]
  }, [slots])
  const times = days.find(([k]) => k === day)?.[1] ?? []
  const first = who?.name.split(' ')[0] ?? ''

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!start) return
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return setBad(L.emailBad)
    let contact = who
    if (!contact) {
      const n = validName(nm), p = validPhone(ph)
      if (!n) return setBad(L.nameBad)
      if (!p) return setBad(L.phoneBad)
      contact = { name: n, phone: p }
    }
    setBusy(true); setBad(null)
    const { data, error } = await supabase.functions.invoke('funnel-call', { body: { action: 'book', id: sid, start, email: email.trim(), tz, lang, hp, ...(who ? {} : { name: contact.name, phone: contact.phone }) } })
    setBusy(false)
    if (error || !data?.booked) {
      const status = (error as { context?: Response } | null)?.context?.status
      setBad(status === 409 ? L.taken : L.failed)
      if (status === 409) { setStart(null); void loadSlots() }
      return
    }
    setDone({ start: data.start, token: data.token, meet: data.meet, synced: data.synced })
    onBooked?.(contact)
  }
  async function requestCall(e: FormEvent) {
    e.preventDefault()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return setBad(L.emailBad)
    const p = validPhone(cbPh)
    if (!p) return setBad(L.phoneBad)
    let name = who?.name ?? ''
    if (!who) { const n = validName(nm); if (!n) return setBad(L.nameBad); name = n }
    setBusy(true); setBad(null)
    const { data, error } = await supabase.functions.invoke('funnel-call', { body: { action: 'callback', id: sid, email: email.trim(), lang, hp, name, phone: p } })
    setBusy(false)
    if (error || !data?.requested) return setBad(L.failed)
    setCbDone(p)
    onCallback?.({ name, phone: p })
  }
  async function requestLink(e: FormEvent) {
    e.preventDefault()
    const mail = email.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)) return setBad(L.emailBad)
    const p = validPhone(cbPh)
    if (!p) return setBad(L.phoneBad)
    let name = who?.name ?? ''
    if (!who) { const n = validName(nm); if (!n) return setBad(L.nameBad); name = n }
    setBusy(true); setBad(null)
    const { data, error } = await supabase.functions.invoke('funnel-call', { body: { action: 'register', id: sid, email: mail, lang, hp, name, phone: p } })
    setBusy(false)
    if (error || !data?.sent) return setBad(L.failed)
    setRegDone(mail)
    onRegister?.({ name, phone: p })
  }
  async function change() {
    if (!done) return
    setBusy(true)
    await call({ action: 'cancel', token: done.token })
    setDone(null); setStart(null); setDay(null); setBusy(false)
    void loadSlots()
  }

  return (
    <>
      {!gated && <p className="fn-below" role="status">{notice ?? L.below}</p>}
      <section className="fn-result fn-pedro" aria-label={hostReady ? (who ? L.pedroHi(first, host.name) : L.lateHi(host.name)) : L.loadingSlots}>
        <div className="fn-host">
          {!hostReady ? <span className="fn-avatar" aria-hidden="true" /> : photo ? <img src={host.photo} alt={host.name} width={64} height={64} onError={() => setPhoto(false)} /> : <span className="fn-avatar" aria-hidden="true">{host.name[0]}</span>}
          <div>{gated ? <b style={{ display: 'block' }}>{hostReady ? host.full : ' '}</b> : <h2>{!hostReady ? L.loadingSlots : who ? L.pedroHi(first, host.name) : L.lateHi(host.name)}</h2>}<span className="fn-fine" style={{ display: 'block' }}>{hostReady ? (gated ? host.role[lang] : `${host.full} · ${host.role[lang]}`) : ' '}</span></div>
        </div>
        {gated ? <p role="status">{notice}</p> : <p>{L.pedroBody}</p>}

        {gated ? null : done ? (
          <div className="fn-done" role="status">
            <h3>{L.doneTitle}</h3>
            <p><b>{L.doneWhen(`${fmtDay(done.start)}, ${fmtTime(done.start)}`, tz)}</b></p>
            <p>{done.synced ? L.doneInvite(email || done.email || '…') : L.doneManual(email || done.email || '…', host.name)}</p>
            {done.meet && <p><a href={done.meet} target="_blank" rel="noopener">{L.meet}</a></p>}
            <button type="button" className="fn-link" disabled={busy} onClick={() => void change()}>{busy ? L.changing : L.change}</button>
          </div>
        ) : regDone ? (
          <div className="fn-done" role="status">
            <h3>{L.regDoneTitle}</h3>
            <p>{L.regDone(regDone)}</p>
          </div>
        ) : cbDone ? (
          <div className="fn-done" role="status">
            <h3>{L.cbDoneTitle}</h3>
            <p>{L.cbDone(host.name, cbDone)}</p>
          </div>
        ) : slots === undefined ? <p className="fn-fine" role="status">{L.loadingSlots}</p>
          : mode === 'choose' ? (
            <div className="fn-choice" role="group" aria-label={L.callTitle(slots?.duration ?? 20)}>
              <button type="button" className="fn-pick" onClick={() => setMode('book')}><b>{L.chooseBook}</b><span>{L.chooseBookSub}</span></button>
              <button type="button" className="fn-pick" onClick={() => setMode('call')}><b>{L.chooseCall}</b><span>{L.chooseCallSub}</span></button>
              <button type="button" className="fn-pick" onClick={() => setMode('reg')}><b>{L.chooseReg}</b><span>{L.chooseRegSub}</span></button>
            </div>
          ) : mode === 'reg' ? (
            <form className="fn-book" onSubmit={e => void requestLink(e)}>
              <h3>{L.regTitle}</h3>
              <p className="fn-fine">{L.regBody}</p>
              {!who && <input autoComplete="name" autoCapitalize="words" aria-label={L.nameLabel} placeholder={L.namePh} maxLength={120} value={nm} onChange={e => { setNm(e.target.value); setBad(null) }} />}
              <input type="tel" inputMode="tel" autoComplete="tel" aria-label={L.phoneLabel} placeholder={L.phonePh} maxLength={24} value={cbPh} onChange={e => { setCbPh(e.target.value); setBad(null) }} />
              <input type="email" inputMode="email" autoComplete="email" aria-label={L.emailLabel} placeholder={L.emailPh} maxLength={200} value={email} onChange={e => { setEmail(e.target.value); setBad(null) }} aria-invalid={!!bad} />
              <input className="fn-hp" tabIndex={-1} autoComplete="off" aria-hidden="true" name="website" value={hp} onChange={e => setHp(e.target.value)} />
              {bad && <span className="fn-bad" role="alert">{bad}</span>}
              <button className="fn-cta" type="submit" disabled={busy}>{busy ? L.regSending : L.regSend}</button>
              <span className="fn-fine">{L.regConsent} <a href={privacyHref(lang)}>→</a></span>
              <button type="button" className="fn-link" onClick={() => { setMode('choose'); setBad(null) }}>{L.cbBack}</button>
            </form>
          ) : mode === 'call' ? (
            <form className="fn-book" onSubmit={e => void requestCall(e)}>
              <h3>{L.cbTitle}</h3>
              <p className="fn-fine">{L.cbBody(host.name)}</p>
              {!who && <>
                <input id="fn-cb-name" autoComplete="name" autoCapitalize="words" aria-label={L.nameLabel} placeholder={L.namePh} maxLength={120} value={nm} onChange={e => { setNm(e.target.value); setBad(null) }} />
              </>}
              <input type="tel" inputMode="tel" autoComplete="tel" aria-label={L.phoneLabel} placeholder={L.phonePh} maxLength={24} value={cbPh} onChange={e => { setCbPh(e.target.value); setBad(null) }} />
              <input type="email" inputMode="email" autoComplete="email" aria-label={L.emailLabel} placeholder={L.emailPh} maxLength={200} value={email} onChange={e => { setEmail(e.target.value); setBad(null) }} aria-invalid={!!bad} />
              <input className="fn-hp" tabIndex={-1} autoComplete="off" aria-hidden="true" name="website" value={hp} onChange={e => setHp(e.target.value)} />
              {bad && <span className="fn-bad" role="alert">{bad}</span>}
              <button className="fn-cta" type="submit" disabled={busy}>{busy ? L.cbSending : L.cbSend}</button>
              <span className="fn-fine">{L.cbConsent} <a href={privacyHref(lang)}>→</a></span>
              <button type="button" className="fn-link" onClick={() => { setMode('choose'); setBad(null) }}>{L.cbBack}</button>
            </form>
          )
          : !slots || !slots.allowed || days.length === 0 ? <p>{who ? L.noSlots(who.phone, host.name) : L.noSlotsLate}</p>
          : (
            <form className="fn-book" onSubmit={e => void submit(e)}>
              <h3>{L.callTitle(slots.duration)}</h3>
              <div role="group" aria-label={L.pickDay}>
                <div className="fn-units">{days.map(([k, v]) => <button key={k} type="button" className={`fn-chip${day === k ? ' on' : ''}`} aria-pressed={day === k} onClick={() => { setDay(k); setStart(null) }}>{fmtDay(v[0])}</button>)}</div>
              </div>
              {day && <div role="group" aria-label={L.pickTime}>
                <div className="fn-units">{times.map(t => <button key={t} type="button" className={`fn-chip${start === t ? ' on' : ''}`} aria-pressed={start === t} onClick={() => setStart(t)}>{fmtTime(t)}</button>)}</div>
              </div>}
              <span className="fn-fine">{L.zone(tz)}</span>
              {start && <>
                {!who && <>
                  <label className="fn-lab" htmlFor="fn-name">{L.contactLabel}</label>
                  <input id="fn-name" autoComplete="name" autoCapitalize="words" aria-label={L.nameLabel} placeholder={L.namePh} maxLength={120} value={nm} onChange={e => { setNm(e.target.value); setBad(null) }} />
                  <input type="tel" inputMode="tel" autoComplete="tel" aria-label={L.phoneLabel} placeholder={L.phonePh} maxLength={24} value={ph} onChange={e => { setPh(e.target.value); setBad(null) }} />
                </>}
                <label className="fn-lab" htmlFor="fn-email">{L.emailLabel}</label>
                <input id="fn-email" type="email" inputMode="email" autoComplete="email" placeholder={L.emailPh} maxLength={200} value={email} onChange={e => { setEmail(e.target.value); setBad(null) }} aria-invalid={!!bad} />
                <input className="fn-hp" tabIndex={-1} autoComplete="off" aria-hidden="true" name="website" value={hp} onChange={e => setHp(e.target.value)} />
                {bad && <span className="fn-bad" role="alert">{bad}</span>}
                <button className="fn-cta" type="submit" disabled={busy}>{busy ? L.booking : L.book}</button>
                <span className="fn-fine">{L.consent} <a href={privacyHref(lang)}>→</a></span>
              </>}
              {!slots.connected && <span className="fn-fine">{L.testMode}</span>}
              <button type="button" className="fn-link" onClick={() => setMode('choose')}>{L.cbBack}</button>
            </form>
          )}
        <button type="button" className="fn-link" onClick={onSkip}>{L.skip}</button>
      </section>

      {scoreSlot}

      <section className="fn-result" aria-label={L.fbTitle}>
        <h2>{L.fbTitle}</h2>
        {fb === undefined && <p className="fn-fine" role="status">{L.fbLoading}</p>}
        {fb && <div className="fn-fb">
          <p><b>{fb.headline}</b></p>
          <p>{fb.summary}</p>
          {fb.strengths.length > 0 && <><h3>{L.strengths}</h3><ul className="fn-list ok">{fb.strengths.map(x => <li key={x}>{x}</li>)}</ul></>}
          {fb.gaps.length > 0 && <><h3>{L.gaps}</h3><ul className="fn-list gap">{fb.gaps.map(x => <li key={x}>{x}</li>)}</ul></>}
          {fb.steps.length > 0 && <><h3>{L.steps}</h3><ol className="fn-list">{fb.steps.map(x => <li key={x}>{x}</li>)}</ol></>}
          <p className="fn-fine">{fb.lang ? L.fbNote : L.fbNoteAuto}</p>
        </div>}
      </section>
    </>
  )
}
