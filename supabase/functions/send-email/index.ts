// Single entry point for every service email (Resend). Internal only: callers must present the service-role key.
// Body: { template, to, lang?, data?, dedupe_key?, ref_type?, ref_id?, reply_to?, from_kind?: 'notifications' | 'hello' }
// Every attempt is recorded in public.email_log; a repeated dedupe_key is never sent twice.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { TEMPLATES, type Lang } from './templates.ts'

const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const KEY = Deno.env.get('RESEND_API_KEY')
const DOMAIN = Deno.env.get('EMAIL_DOMAIN') ?? 'mail.cobuildy.com'
const FROM = {
  notifications: Deno.env.get('EMAIL_FROM_NOTIFICATIONS') ?? `Cobuildy <notifications@${DOMAIN}>`,
  hello: Deno.env.get('EMAIL_FROM_HELLO') ?? `Cobuildy <hello@${DOMAIN}>`,
}
// A manager can be the visible sender: Name <address@cobuildy.com>. Needs cobuildy.com verified in Resend; until then the send falls back to hello@.
const PEOPLE: Record<string, string> = {
  pedro: `Pedro Pacios <${Deno.env.get('PEDRO_EMAIL') ?? 'ppacios@cobuildy.com'}>`,
  joao: `João Loureiro <${Deno.env.get('JOAO_EMAIL') ?? 'joaoloureiro@cobuildy.com'}>`,
  gonzalo: `Gonzalo Giovannelli <${Deno.env.get('GONZALO_EMAIL') ?? 'gonzalog@cobuildy.com'}>`,
}
const REPLY_TO = Deno.env.get('EMAIL_REPLY_TO') ?? 'info@cobuildy.com'
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/
const db = createClient(Deno.env.get('SUPABASE_URL')!, SERVICE)
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405)
  if ((req.headers.get('authorization') ?? '') !== `Bearer ${SERVICE}`) return json({ error: 'unauthorized' }, 401)
  if (!KEY) return json({ error: 'RESEND_API_KEY is not set' }, 500)

  let b: Record<string, unknown>
  try { b = await req.json() } catch { return json({ error: 'json' }, 400) }
  const template = typeof b.template === 'string' ? b.template : ''
  const to = typeof b.to === 'string' ? b.to.trim().toLowerCase() : ''
  const lang = (['es', 'pt', 'en'].includes(String(b.lang)) ? b.lang : 'en') as Lang
  const render = TEMPLATES[template]
  if (!render) return json({ error: 'unknown template' }, 400)
  if (!EMAIL.test(to)) return json({ error: 'to' }, 400)
  const data = (b.data && typeof b.data === 'object' ? b.data : {}) as Record<string, unknown>
  const dedupe = typeof b.dedupe_key === 'string' && b.dedupe_key ? b.dedupe_key.slice(0, 200) : null
  const refType = typeof b.ref_type === 'string' ? b.ref_type.slice(0, 60) : null
  const refId = typeof b.ref_id === 'string' ? b.ref_id.slice(0, 100) : null

  const mail = render(lang, data)
  const { data: row, error: logErr } = await db.from('email_log').insert({ template, to_email: to, lang, subject: mail.subject, ref_type: refType, ref_id: refId, dedupe_key: dedupe }).select('id').single()
  if (logErr || !row) return json({ ok: true, skipped: 'duplicate' }) // same dedupe_key already sent or in flight

  const kind = b.from_kind === 'hello' ? 'hello' : 'notifications'
  const replyTo = typeof b.reply_to === 'string' && EMAIL.test(b.reply_to) ? b.reply_to : REPLY_TO
  const person = typeof b.from_host === 'string' ? PEOPLE[b.from_host] : undefined
  const post = (from: string) => fetch('https://api.resend.com/emails', {
    method: 'POST', signal: AbortSignal.timeout(15_000),
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `${row.id}:${from === FROM.hello ? 'h' : 'p'}` },
    body: JSON.stringify({ from, to: [to], reply_to: replyTo, subject: mail.subject, html: mail.html, text: mail.text }),
  })
  try {
    let r = await post(person ?? FROM[kind])
    if (!r.ok && person && [400, 403, 422].includes(r.status)) { console.error('personal sender refused, using hello@', r.status); r = await post(FROM.hello) }
    const j = await r.json().catch(() => ({}))
    if (!r.ok) {
      await db.from('email_log').update({ status: 'failed', error: String(j.message ?? r.status).slice(0, 500) }).eq('id', row.id)
      return json({ ok: false, error: j.message ?? r.status }, 502)
    }
    await db.from('email_log').update({ status: 'sent', resend_id: j.id ?? null }).eq('id', row.id)
    return json({ ok: true, id: j.id })
  } catch (e) {
    await db.from('email_log').update({ status: 'failed', error: String(e).slice(0, 500) }).eq('id', row.id)
    return json({ ok: false, error: 'send' }, 502)
  }
})
