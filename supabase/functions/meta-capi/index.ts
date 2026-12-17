// Sends the funnel's Lead, QualifiedLead and (for a booked call) Schedule to Meta's Conversions API, the server-side twin of the browser pixel events.
// Safe by design: it is inert until META_CAPI_TOKEN is set; it reads name, phone and answers from the database (never from the request);
// it sends each event once per session; the browser only calls it after the visitor accepted marketing cookies.
// The browser sends the same event ids (<session>-lead, <session>-qlead, <session>-schedule), so Meta counts each event once.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'jsr:@supabase/supabase-js@2'

const PIXEL = Deno.env.get('META_PIXEL_ID') ?? '1526380059314399'
const TOKEN = Deno.env.get('META_CAPI_TOKEN')
const TEST_CODE = Deno.env.get('META_CAPI_TEST_CODE') // optional: shows events in Events Manager > Test events only
const API = `https://graph.facebook.com/v21.0/${PIXEL}/events`
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

async function sha256(v: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('')
}
const clean = (s: unknown, max = 300) => (typeof s === 'string' ? s.slice(0, max) : undefined)

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'method' }, 405)
  if (!TOKEN) return json({ sent: false, reason: 'not configured' })
  let body: Record<string, unknown>
  try { body = await req.json() } catch { return json({ error: 'bad json' }, 400) }
  const id = clean(body.id, 40)
  if (!id || !/^[0-9a-f-]{36}$/.test(id)) return json({ error: 'bad id' }, 400)

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { data: s } = await db.from('funnel_sessions').select('*').eq('id', id).maybeSingle()
  if (!s || s.step < 8 || !s.phone) return json({ sent: false, reason: 'no lead' })
  // a lead older than a day is not a live ad conversion; never replay old sessions
  if (Date.now() - new Date(s.updated_at).getTime() > 24 * 3600 * 1000) return json({ sent: false, reason: 'too old' })

  const a = (s.answers ?? {}) as { ask?: number; equity?: number; gdv?: number }
  const ask = Number(a.ask) || 0, equity = Number(a.equity) || 0
  const share = ask + equity > 0 ? equity / (ask + equity) : 0
  const isQualified = ask >= 500_000 && share >= 0.2

  const lang = (s.source as { lang?: string } | null)?.lang === 'pt' ? 'pt' : 'es'
  const digits = String(s.phone).replace(/\D/g, '')
  const first = String(s.name ?? '').trim().toLowerCase().split(/\s+/)[0]
  const last = String(s.name ?? '').trim().toLowerCase().split(/\s+/).slice(1).join(' ')
  const user_data: Record<string, unknown> = {
    ph: [await sha256(digits)],
    ...(first ? { fn: [await sha256(first)] } : {}),
    ...(last ? { ln: [await sha256(last)] } : {}),
    country: [await sha256(lang === 'pt' ? 'pt' : 'es')],
    external_id: [await sha256(id)],
    client_user_agent: clean(req.headers.get('user-agent'), 400),
    client_ip_address: req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim(),
    ...(clean(body.fbp, 100) ? { fbp: clean(body.fbp, 100) } : {}),
    ...(clean(body.fbc, 200) ? { fbc: clean(body.fbc, 200) } : {}),
  }
  const url = clean(body.url, 500)
  const t = Math.floor(Date.now() / 1000)
  const base = { event_time: t, action_source: 'website', event_source_url: url, user_data }
  const events: unknown[] = []
  const stamp: Record<string, string> = {}
  const now = new Date().toISOString()
  const wantSchedule = body.event === 'schedule'
  if (wantSchedule) {
    const { data: bk } = await db.from('call_bookings').select('email').eq('session_id', id).eq('status', 'confirmed').maybeSingle()
    if (!bk) return json({ sent: false, reason: 'no booking' })
    if (!s.capi_schedule_at) {
      const em = String(bk.email ?? '').trim().toLowerCase()
      if (em) (user_data as Record<string, unknown>).em = [await sha256(em)]
      events.push({ ...base, event_name: 'Schedule', event_id: `${id}-schedule`, custom_data: { content_name: `call_${lang}`, score: s.score ?? undefined, qualified: isQualified } })
      stamp.capi_schedule_at = now
    }
  } else if (!s.capi_lead_at) {
    // In the booking funnels the lead's email is known once they booked a slot or asked for a call-back: add it (hashed) for better matching.
    const { data: bk } = await db.from('call_bookings').select('email').eq('session_id', id).eq('status', 'confirmed').maybeSingle()
    const { data: cb } = bk?.email ? { data: null } : await db.from('callback_requests').select('email').eq('session_id', id).maybeSingle()
    const em = String(bk?.email ?? cb?.email ?? '').trim().toLowerCase()
    if (em) (user_data as Record<string, unknown>).em = [await sha256(em)]
    events.push({ ...base, event_name: 'Lead', event_id: `${id}-lead`, custom_data: { content_name: `funnel_${lang}`, value: isQualified ? 1 : 0, currency: 'EUR', score: s.score ?? undefined, qualified: isQualified } })
    stamp.capi_lead_at = now
  }
  if (!wantSchedule && isQualified && !s.capi_qualified_at) {
    events.push({ ...base, event_name: 'QualifiedLead', event_id: `${id}-qlead`, custom_data: { score: s.score ?? undefined } })
    stamp.capi_qualified_at = now
  }
  if (!events.length) return json({ sent: false, reason: 'already sent' })

  const res = await fetch(`${API}?access_token=${encodeURIComponent(TOKEN)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: events, ...(TEST_CODE ? { test_event_code: TEST_CODE } : {}) }),
  })
  const out = await res.json().catch(() => ({}))
  if (!res.ok) { console.error('meta capi', res.status, JSON.stringify(out).slice(0, 400)); return json({ sent: false, reason: 'meta error' }, 502) }
  await db.from('funnel_sessions').update(stamp).eq('id', id)
  return json({ sent: true, events: events.length })
})
