// /meta-test backend: the AI assessment, the free slots on the host's calendar (Pedro, or João for Portuguese), booking and cancelling.
// Public (no login): a visitor is known by the id of their funnel session, and can only touch that session.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { freeSlots, isQualified, localDay, score, type Answers, type Config, type Span } from './calc.ts'
import { makeFeedback } from './feedback.ts'
import * as gcal from './gcal.ts'

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

const HOST_MAIL: Record<gcal.HostId, { to: string; lang: string; tz: string; copies: string[]; fullName: string }> = {
  pedro: { fullName: 'Pedro Pacios', to: Deno.env.get('PEDRO_EMAIL') ?? 'ppacios@cobuildy.com', lang: 'es', tz: 'Europe/Madrid', copies: [] },
  joao: { fullName: 'João Loureiro', to: Deno.env.get('JOAO_EMAIL') ?? 'joaoloureiro@cobuildy.com', lang: 'pt', tz: 'Europe/Lisbon', copies: ['dv@cobuildy.com'] },
  gonzalo: { fullName: 'Gonzalo Giovannelli', to: Deno.env.get('GONZALO_EMAIL') ?? 'gonzalog@cobuildy.com', lang: 'es', tz: 'Europe/Madrid', copies: [] },
}
/** Tell the host about a new booking (Google does not email the organiser of their own event), and send a copy to anyone who follows that host. Never breaks the booking. */
async function notifyHost(host: gcal.HostId, data: Record<string, unknown>, bookingId: string) {
  const h = HOST_MAIL[host]
  const send = (to: string, lang: string, key: string) => fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/send-email`, {
    method: 'POST', signal: AbortSignal.timeout(15_000),
    headers: { authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`, 'content-type': 'application/json' },
    body: JSON.stringify({ template: 'host_booking', to, lang, data: { ...data, tz: h.tz }, dedupe_key: `host_booking:${bookingId}:${key}`, ref_type: 'call_booking', ref_id: bookingId }),
  }).then(async (r) => { if (!r.ok) console.error('host email', to, r.status, await r.text()) }).catch((e) => console.error('host email', to, String(e)))
  const p = Promise.all([send(h.to, h.lang, 'host'), ...h.copies.map((c) => send(c, 'en', `copy:${c}`))])
  // @ts-ignore EdgeRuntime exists on Supabase edge functions: keep the work alive after the response
  try { EdgeRuntime.waitUntil(p) } catch { await p }
}


/** One service email through send-email. Never throws: a failed email must not break the funnel. Returns whether it was accepted. */
async function sendMail(body: Record<string, unknown>): Promise<boolean> {
  try {
    const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/send-email`, {
      method: 'POST', signal: AbortSignal.timeout(15_000),
      headers: { authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!r.ok) console.error('email', body.template, r.status, await r.text())
    return r.ok
  } catch (e) { console.error('email', body.template, String(e)); return false }
}
const eur = (n: unknown) => typeof n === 'number' && Number.isFinite(n) ? `€${n >= 1e6 ? `${Math.round(n / 1e5) / 10}M` : `${Math.round(n / 1e3)}K`}` : '—'
/** One line for the host: where, what and how much. */
const leadSummary = (a: Answers) => [a.city ?? a.geo, a.strategy, a.stage, a.ask != null ? `ask ${eur(a.ask)}` : '', a.gdv != null ? `GDV ${eur(a.gdv)}` : ''].filter(Boolean).join(' · ')
/** The brochure carries the contact details of the lead's own manager. */
const brochureUrl = (h: gcal.HostId, lang: string) => `https://cobuildy.com/brochures/Cobuildy_Brochure_${lang === 'pt' ? 'PT' : 'ES'}_${h === 'pedro' ? 'Pedro' : h === 'joao' ? 'Joao' : 'Gonzalo'}.pdf`

/** Confirmation to the lead: when, with whom, the Meet link. In the lead's language, from hello@. Never breaks the booking. */
async function notifyLead(host: gcal.HostId, lang: string, data: Record<string, unknown>, bookingId: string) {
  const p = fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/send-email`, {
    method: 'POST', signal: AbortSignal.timeout(15_000),
    headers: { authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`, 'content-type': 'application/json' },
    body: JSON.stringify({ template: 'lead_booking', to: data.email, lang, from_kind: 'hello', data: { ...data, hostName: HOST_MAIL[host].fullName }, dedupe_key: `lead_booking:${bookingId}`, ref_type: 'call_booking', ref_id: bookingId }),
  }).then(async (r) => { if (!r.ok) console.error('lead email', r.status, await r.text()) }).catch((e) => console.error('lead email', String(e)))
  // @ts-ignore EdgeRuntime exists on Supabase edge functions: keep the work alive after the response
  try { EdgeRuntime.waitUntil(p) } catch { await p }
}

/** The manager a lead talks to. Portuguese: João. Spanish: Pedro and Gonzalo take turns, decided once when the lead first reaches the booking card (the database keeps it, so a lead never changes manager).
 *  Only managers whose calendar is connected are in the rotation; if none is, Pedro. Any other language: Pedro. */
async function hostOf(id: string, lang: string): Promise<gcal.HostId> {
  if (lang === 'pt') return 'joao'
  if (lang !== 'es') return 'pedro'
  const pool = gcal.ES_POOL.filter(gcal.connected)
  const { data, error } = await db.rpc('assign_funnel_host', { p_session: id, p_hosts: pool.length ? pool : ['pedro'] })
  if (error || typeof data !== 'string' || !(data in HOST_MAIL)) { console.error('assign host', error?.message ?? data); return 'pedro' }
  return data as gcal.HostId
}

/** The permit answer as the investor matching reads it (same mapping as PERMITS in web/src/lib/funnel.ts). */
const LICENSE: Record<string, string> = { granted: 'granted', submitted: 'submitted', process: 'none', none: 'none', notreq: 'granted' }
/** Score and investor matches from the seven answers, saved as soon as the phone is known. The browser writes the same values when the lead finishes. Never throws: the phone step must not fail because of it. */
async function saveAssessment(id: string, a: Answers, hasMatches: unknown) {
  try {
    const sc = score(a)
    if (!sc) return
    const patch: Record<string, unknown> = { score: sc.total }
    if (!hasMatches) {
      const { data: m, error } = await db.rpc('funnel_match', { p_geo: a.geo ?? null, p_ask: sc.n.ask, p_license: LICENSE[a.permit ?? ''] ?? 'none', p_ltc: Math.round(sc.n.ltc * 1000) / 1000, p_margin: Math.round(sc.n.margin * 1000) / 1000 })
      if (error) console.error('funnel_match', error.message); else if (m) patch.matches = m
    }
    await db.from('funnel_sessions').update(patch).eq('id', id)
  } catch (e) { console.error('assessment', String(e)) }
}

async function config(): Promise<Config & { qualified_only: boolean }> {
  const { data } = await db.from('booking_config').select('*').eq('id', 1).single()
  return data as Config & { qualified_only: boolean }
}
/** A visitor who finished the questions (step 7) may see slots, book and read the AI assessment: the assessment only uses the answers, and the answers are what the visitor gave. */
async function session(id: string, contactOptional = false) {
  const { data } = await db.from('funnel_sessions').select('*').eq('id', id).maybeSingle()
  if (!data) return null
  if (contactOptional) return data.step >= 7 ? data : null
  return data.step >= 8 && data.phone ? data : null
}
const PHONE = /^\+?[0-9 ()./-]{7,24}$/
/** Free start times (epoch ms) for a visitor: the host's calendar and our own bookings both count as busy. */
async function slotsFor(base: Config, host: gcal.HostId) {
  const { data: av } = await db.from('host_availability').select('windows, max_per_day').eq('host', host).maybeSingle()
  const cfg: Config = av?.windows ? { ...base, windows: av.windows as Config['windows'], max_per_day: av.max_per_day ?? base.max_per_day } : base
  const now = Date.now()
  const to = now + (cfg.horizon_days + 2) * 86400000
  const { data: rows } = await db.from('call_bookings').select('starts_at, ends_at').eq('status', 'confirmed').eq('host', host).gte('ends_at', new Date(now).toISOString())
  const own: Span[] = (rows ?? []).map(r => ({ start: Date.parse(r.starts_at), end: Date.parse(r.ends_at) }))
  let theirs: Span[] = []
  let calendarOk = true
  try { theirs = await gcal.busy(host, now, to) } catch (e) { console.error(String(e)); calendarOk = false }
  const booked: Record<string, number> = {}
  for (const s of own) booked[localDay(s.start, cfg.tz)] = (booked[localDay(s.start, cfg.tz)] ?? 0) + 1
  // if Google cannot be read, offer nothing rather than risk a double booking
  return { starts: calendarOk ? freeSlots(cfg, now, [...own, ...theirs], booked) : [], calendarOk }
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'method' }, 405)
  let b: Record<string, unknown>
  try { b = await req.json() } catch { return json({ error: 'bad json' }, 400) }
  const id = typeof b.id === 'string' && UUID.test(b.id) ? b.id : null
  const action = b.action

  if (action === 'cancel') {
    const token = typeof b.token === 'string' && UUID.test(b.token) ? b.token : null
    if (!token) return json({ error: 'bad token' }, 400)
    const { data: bk } = await db.from('call_bookings').update({ status: 'cancelled', cancelled_at: new Date().toISOString() }).eq('cancel_token', token).eq('status', 'confirmed').select('gcal_event_id, host').maybeSingle()
    if (!bk) return json({ cancelled: false })
    if (bk.gcal_event_id) { try { await gcal.deleteEvent(bk.host as gcal.HostId, bk.gcal_event_id) } catch (e) { console.error(String(e)) } }
    return json({ cancelled: true })
  }

  if (action === 'urgency') {
    // A click in the brochure email: the token is the lead's brochure_token (not the session id). The page /gracias sends it, so mail scanners that only fetch links do not count.
    const token = typeof b.token === 'string' && UUID.test(b.token) ? b.token : null
    const v = typeof b.v === 'string' && ['30d', '1_3m', 'later'].includes(b.v) ? b.v : null
    if (!token || !v) return json({ error: 'bad request' }, 400)
    const { data: row } = await db.from('funnel_sessions').select('id, host, phone, email, answers, urgency').eq('brochure_token', token).maybeSingle()
    if (!row) return json({ error: 'no lead' }, 404)
    await db.from('funnel_sessions').update({ urgency: v, urgency_at: new Date().toISOString() }).eq('id', row.id)
    if (v === '30d' && row.urgency !== '30d') {
      const h = HOST_MAIL[(row.host && row.host in HOST_MAIL ? row.host : 'pedro') as gcal.HostId]
      const p = sendMail({ template: 'host_urgent', to: h.to, lang: h.lang, data: { phone: row.phone, email: row.email, summary: leadSummary((row.answers ?? {}) as Answers) }, dedupe_key: `host_urgent:${row.id}`, ref_type: 'funnel_session', ref_id: row.id })
      // @ts-ignore EdgeRuntime exists on Supabase edge functions: keep the work alive after the response
      try { EdgeRuntime.waitUntil(p) } catch { await p }
    }
    return json({ ok: true, v })
  }

  if (!id) return json({ error: 'bad id' }, 400)
  // The manager shown from the first screen (Spanish: Pedro or Gonzalo in turns). Needs only that the session exists; the database keeps the choice, so the lead never changes manager.
  if (action === 'host') {
    if (!UUID.test(id)) return json({ error: 'bad id' }, 400)
    const { data: row } = await db.from('funnel_sessions').select('id').eq('id', id).maybeSingle()
    if (!row) return json({ error: 'no lead' }, 404)
    const lg = ['en', 'es', 'pt'].includes(String(b.lang)) ? String(b.lang) : 'en'
    return json({ hostId: await hostOf(id, lg) })
  }
  const s = await session(id, action === 'slots' || action === 'book' || action === 'callback' || action === 'register' || action === 'feedback' || action === 'phone' || action === 'email')
  if (!s) return json({ error: 'no lead' }, 404)
  const answers = (s.answers ?? {}) as Answers
  const lang = ['en', 'es', 'pt'].includes(String(b.lang)) ? String(b.lang) : 'en'
  const host = action === 'feedback' ? gcal.hostFor(lang) : await hostOf(id, lang)

  if (action === 'feedback') {
    if (s.feedback && s.feedback.lang === lang) return json({ feedback: s.feedback }) // one written in another language is made again
    const f = await makeFeedback(answers, lang)
    if (f) await db.from('funnel_sessions').update({ feedback: { ...f, lang }, feedback_at: new Date().toISOString() }).eq('id', id)
    return json({ feedback: f ? { ...f, lang } : null })
  }

  if (action === 'slots') {
    const cfg = await config()
    if (cfg.qualified_only && !isQualified(answers)) return json({ allowed: false, slots: [] })
    const { data: mine } = await db.from('call_bookings').select('starts_at, cancel_token, meet_url, email').eq('session_id', id).eq('status', 'confirmed').maybeSingle()
    const { starts, calendarOk } = await slotsFor(cfg, host)
    return json({ allowed: true, tz: cfg.tz, duration: cfg.duration_min, hostId: host, host: gcal.HOSTS[host].name, connected: gcal.connected(host), calendarOk, slots: starts.map(t => new Date(t).toISOString()), booking: mine ? { start: mine.starts_at, token: mine.cancel_token, meet: mine.meet_url, email: mine.email } : null })
  }

  if (action === 'callback') {
    if (b.hp) return json({ error: 'rejected' }, 400)
    const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : ''
    if (!EMAIL.test(email) || email.length > 200) return json({ error: 'email' }, 400)
    const nm = (typeof b.name === 'string' && b.name.trim() ? b.name : s.name ?? '').replace(/\s+/g, ' ').trim()
    const ph = (typeof b.phone === 'string' && b.phone.trim() ? b.phone : s.phone ?? '').trim()
    if (nm.length < 2 || nm.length > 120) return json({ error: 'name' }, 400)
    if (!PHONE.test(ph) || ph.replace(/\D/g, '').length < 7) return json({ error: 'phone' }, 400)
    if (!s.phone) { // contact asked together with the request (late-contact funnel): keep the lead
      const { error: se } = await db.rpc('funnel_save', { p_id: id, p_step: 8, p_name: nm, p_phone: ph })
      if (se) { console.error(se.message); return json({ error: 'save' }, 500) }
      s.name = nm; s.phone = ph
    }
    const { data: prev } = await db.from('callback_requests').select('id').eq('session_id', id).maybeSingle()
    const { data: row, error } = await db.from('callback_requests').upsert({ session_id: id, name: nm, phone: ph, email, lang, host, status: 'new' }, { onConflict: 'session_id' }).select('id').single()
    if (error || !row) { console.error(error?.message); return json({ error: 'save' }, 500) }
    if (!prev) { // the host hears about it once, even if the visitor sends the form twice
      const a = answers, sc = score(a)
      const p = fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/send-email`, {
        method: 'POST', signal: AbortSignal.timeout(15_000),
        headers: { authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`, 'content-type': 'application/json' },
        body: JSON.stringify({ template: 'host_callback', to: HOST_MAIL[host].to, lang: HOST_MAIL[host].lang, data: { name: nm, phone: ph, email, leadUrl: 'https://cobuildy.com/admin',
          summary: `Score ${sc?.total ?? '—'}/100 · ${a.strategy} · ${a.city ?? a.geo} · GDV €${a.gdv} · ask €${a.ask}` }, dedupe_key: `host_callback:${row.id}`, ref_type: 'callback_request', ref_id: row.id }),
      }).then(async (r) => { if (!r.ok) console.error('callback email', r.status, await r.text()) }).catch((e) => console.error('callback email', String(e)))
      // @ts-ignore EdgeRuntime exists on Supabase edge functions: keep the work alive after the response
      try { EdgeRuntime.waitUntil(p) } catch { await p }
    }
    return json({ requested: true, hostId: host })
  }

  if (action === 'phone') {
    // Gated funnel, step 1: the lead leaves a phone number. Saved at once, and the host hears about it within the minute.
    if (b.hp) return json({ error: 'rejected' }, 400)
    const ph = typeof b.phone === 'string' ? b.phone.trim() : ''
    if (!PHONE.test(ph) || ph.replace(/\D/g, '').length < 7) return json({ error: 'phone' }, 400)
    const { error: se } = await db.rpc('funnel_save', { p_id: id, p_step: 8, p_phone: ph })
    if (se) { console.error(se.message); return json({ error: 'save' }, 500) }
    await db.from('funnel_sessions').update({ phone_at: s.phone_at ?? new Date().toISOString() }).eq('id', id)
    await saveAssessment(id, answers, s.matches) // a lead with only a phone number still gets a score and investor matches (completed_at is not touched)
    if (!s.phone_at) {
      const h = HOST_MAIL[host]
      const p = sendMail({ template: 'host_new_lead', to: h.to, lang: h.lang, data: { phone: ph, summary: leadSummary(answers), qualified: isQualified(answers) }, dedupe_key: `host_new_lead:${id}`, ref_type: 'funnel_session', ref_id: id })
      // @ts-ignore EdgeRuntime exists on Supabase edge functions: keep the work alive after the response
      try { EdgeRuntime.waitUntil(p) } catch { await p }
    }
    return json({ ok: true, hostId: host })
  }

  if (action === 'email') {
    // Gated funnel, step 2: the address for the brochure. The email comes from hello@, written by the lead's host, with a registration link and the urgency question.
    if (b.hp) return json({ error: 'rejected' }, 400)
    const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : ''
    if (!EMAIL.test(email) || email.length > 200) return json({ error: 'email' }, 400)
    if (!s.phone) return json({ error: 'phone' }, 400)
    const { count } = await db.from('funnel_links').select('id', { count: 'exact', head: true }).eq('session_id', id)
    if ((count ?? 0) >= 3) return json({ error: 'limit' }, 429)
    const token = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '')
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))).map(x => x.toString(16).padStart(2, '0')).join('')
    const { data: link, error: le } = await db.from('funnel_links').insert({ session_id: id, token_hash: hash }).select('id').single()
    if (le || !link) { console.error(le?.message); return json({ error: 'save' }, 500) }
    // optional name asked next to the email: kept only when the session has none yet and the value is sane
    const gname = typeof b.name === 'string' ? b.name.replace(/\s+/g, ' ').trim() : ''
    const nameOk = !s.name && gname.length >= 2 && gname.length <= 120
    await db.from('funnel_sessions').update({ email, email_at: s.email_at ?? new Date().toISOString(), ...(nameOk ? { name: gname } : {}) }).eq('id', id)
    const u = (v: string) => `https://cobuildy.com/gracias?t=${s.brochure_token}&v=${v}`
    const ok = await sendMail({
      template: 'lead_brochure', to: email, lang, from_kind: 'hello', from_host: host, reply_to: HOST_MAIL[host].to,
      data: { hostName: HOST_MAIL[host].fullName, brochureUrl: brochureUrl(host, lang), registerUrl: `https://cobuildy.com/join?t=${token}`, urgencyUrls: { d30: u('30d'), m13: u('1_3m'), later: u('later') } },
      dedupe_key: `lead_brochure:${id}:${email}`, ref_type: 'funnel_session', ref_id: id,
    })
    if (!ok) { await db.from('funnel_links').delete().eq('id', link.id); return json({ error: 'email_send' }, 502) }
    await db.from('funnel_sessions').update({ brochure_sent_at: new Date().toISOString() }).eq('id', id)
    return json({ sent: true, hostId: host })
  }

  if (action === 'register') {
    // A registration link by email: /join?t=<token> opens the lead's saved project and leads to sign-up (see funnel_links, migration 046).
    if (b.hp) return json({ error: 'rejected' }, 400)
    const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : ''
    if (!EMAIL.test(email) || email.length > 200) return json({ error: 'email' }, 400)
    const nm = (typeof b.name === 'string' && b.name.trim() ? b.name : s.name ?? '').replace(/\s+/g, ' ').trim()
    const ph = (typeof b.phone === 'string' && b.phone.trim() ? b.phone : s.phone ?? '').trim()
    if (nm.length < 2 || nm.length > 120) return json({ error: 'name' }, 400)
    if (!PHONE.test(ph) || ph.replace(/\D/g, '').length < 7) return json({ error: 'phone' }, 400)
    if (!s.phone) {
      const { error: se } = await db.rpc('funnel_save', { p_id: id, p_step: 8, p_name: nm, p_phone: ph })
      if (se) { console.error(se.message); return json({ error: 'save' }, 500) }
      s.name = nm; s.phone = ph
    }
    // at most three links per visitor, so the form cannot be used to mail someone over and over
    const { count } = await db.from('funnel_links').select('id', { count: 'exact', head: true }).eq('session_id', id)
    if ((count ?? 0) >= 3) return json({ error: 'limit' }, 429)
    const token = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '')
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))).map(x => x.toString(16).padStart(2, '0')).join('')
    const { data: link, error: le } = await db.from('funnel_links').insert({ session_id: id, token_hash: hash }).select('id').single()
    if (le || !link) { console.error(le?.message); return json({ error: 'save' }, 500) }
    const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/send-email`, {
      method: 'POST', signal: AbortSignal.timeout(15_000),
      headers: { authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`, 'content-type': 'application/json' },
      body: JSON.stringify({ template: 'lead_register', to: email, lang, from_kind: 'hello', data: { name: nm, url: `https://cobuildy.com/join?t=${token}` }, dedupe_key: `lead_register:${link.id}`, ref_type: 'funnel_link', ref_id: link.id }),
    }).catch((e) => { console.error('register email', String(e)); return null })
    if (!r || !r.ok) { console.error('register email', r?.status); await db.from('funnel_links').delete().eq('id', link.id); return json({ error: 'email_send' }, 502) }
    return json({ sent: true })
  }

  if (action === 'book') {
    if (b.hp) return json({ error: 'rejected' }, 400) // honeypot field: people leave it empty
    const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : ''
    if (!EMAIL.test(email) || email.length > 200) return json({ error: 'email' }, 400)
    const start = typeof b.start === 'string' ? Date.parse(b.start) : NaN
    if (!Number.isFinite(start)) return json({ error: 'start' }, 400)
    const cfg = await config()
    if (cfg.qualified_only && !isQualified(answers)) return json({ error: 'not available' }, 403)
    // gated funnel: the phone is known but not the name, which is asked together with the booking
    if (!s.name && s.phone) {
      const nm = typeof b.name === 'string' ? b.name.replace(/\s+/g, ' ').trim() : ''
      if (nm.length < 2 || nm.length > 120) return json({ error: 'name' }, 400)
      const { error: se } = await db.rpc('funnel_save', { p_id: id, p_name: nm })
      if (se) { console.error(se.message); return json({ error: 'save' }, 500) }
      s.name = nm
    }
    // contact asked together with the booking (late-contact funnel): save it first, so the lead is kept even if the slot was just taken
    if (!s.phone) {
      const nm = typeof b.name === 'string' ? b.name.replace(/\s+/g, ' ').trim() : ''
      const ph = typeof b.phone === 'string' ? b.phone.trim() : ''
      if (nm.length < 2 || nm.length > 120) return json({ error: 'name' }, 400)
      if (!PHONE.test(ph) || ph.replace(/\D/g, '').length < 7) return json({ error: 'phone' }, 400)
      const { error: se } = await db.rpc('funnel_save', { p_id: id, p_step: 8, p_name: nm, p_phone: ph })
      if (se) { console.error(se.message); return json({ error: 'save' }, 500) }
      s.name = nm; s.phone = ph
    }
    const { starts } = await slotsFor(cfg, host)
    if (!starts.includes(start)) return json({ error: 'taken' }, 409)
    const end = start + cfg.duration_min * 60000
    const visitorTz = typeof b.tz === 'string' ? b.tz.slice(0, 60) : null
    // one active booking per visitor: a new choice replaces the old one
    const { data: old } = await db.from('call_bookings').update({ status: 'cancelled', cancelled_at: new Date().toISOString() }).eq('session_id', id).eq('status', 'confirmed').select('gcal_event_id, host').maybeSingle()
    const { data: row, error } = await db.from('call_bookings').insert({
      session_id: id, starts_at: new Date(start).toISOString(), ends_at: new Date(end).toISOString(), email, name: s.name, phone: s.phone, lang, host, visitor_tz: visitorTz,
    }).select('id, cancel_token').single()
    if (error || !row) return json({ error: 'taken' }, 409) // the unique index on the start time: someone was a moment faster
    let event: { id: string; meet: string | null } | null = null
    if (gcal.connected(host)) {
      const sc = score(answers)
      const a = answers
      const desc = [
        `Lead from /meta-test`, `${s.name} · ${s.phone} · ${email}`, '',
        `Score ${sc?.total ?? '—'}/100 · ${a.strategy} · ${a.city ?? a.geo} · stage ${a.stage} · permits ${a.permit}`,
        `GDV €${a.gdv} · ask €${a.ask} · own equity €${a.equity}`,
        s.feedback?.headline ? `\nAssessment shown to the lead: ${s.feedback.headline}` : '', '', `Full answers: https://cobuildy.com/admin`,
      ].join('\n')
      try { event = await gcal.createEvent(host, { startMs: start, endMs: end, summary: `Cobuildy · ${s.name}`, description: desc, attendee: email, requestId: row.id }) }
      catch (e) {
        console.error(String(e))
        await db.from('call_bookings').delete().eq('id', row.id) // do not keep a booking the host cannot see
        if (old?.gcal_event_id) { /* the old call is already released in the database; leave its calendar event as is */ }
        return json({ error: 'calendar' }, 502)
      }
      await db.from('call_bookings').update({ gcal_event_id: event.id, meet_url: event.meet, synced: true }).eq('id', row.id)
    }
    if (old?.gcal_event_id) { try { await gcal.deleteEvent(old.host as gcal.HostId, old.gcal_event_id) } catch (e) { console.error(String(e)) } }
    const a2 = answers, sc2 = score(a2)
    await notifyHost(host, { name: s.name, phone: s.phone, email, startsAt: new Date(start).toISOString(), meet: event?.meet ?? '',
      summary: `Score ${sc2?.total ?? '—'}/100 · ${a2.strategy} · ${a2.city ?? a2.geo} · GDV €${a2.gdv} · ask €${a2.ask}`, leadUrl: 'https://cobuildy.com/admin' }, row.id)
    await notifyLead(host, lang, { name: s.name, email, startsAt: new Date(start).toISOString(), tz: visitorTz ?? HOST_MAIL[host].tz, durationMin: cfg.duration_min, meet: event?.meet ?? '' }, row.id)
    return json({ booked: true, start: new Date(start).toISOString(), token: row.cancel_token, meet: event?.meet ?? null, synced: !!event })
  }
  return json({ error: 'action' }, 400)
})
