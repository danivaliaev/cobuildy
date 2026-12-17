// Service email templates. One layout, one function per template; copy is written in the recipient's language.
export type Lang = 'es' | 'pt' | 'en'
export interface Rendered { subject: string; html: string; text: string }

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c])
const str = (v: unknown, max = 300) => (typeof v === 'string' ? v.slice(0, max) : '')
const safeUrl = (v: unknown) => { const u = str(v, 600); return /^https:\/\/[^\s"'<>]+$/.test(u) ? u : '' }

interface LayoutIn { lang: Lang; title: string; intro: string; rows: [string, string][]; cta?: { label: string; url: string }; footer: string }
function layout(o: LayoutIn): { html: string; text: string } {
  const rows = o.rows.filter(([, v]) => v).map(([k, v]) =>
    `<tr><td style="padding:8px 0;font:13px/1.4 Arial,Helvetica,sans-serif;color:#6b7280;width:120px;vertical-align:top">${esc(k)}</td>` +
    `<td style="padding:8px 0;font:15px/1.5 Arial,Helvetica,sans-serif;color:#111827">${esc(v)}</td></tr>`).join('')
  const cta = o.cta ? `<tr><td style="padding-top:24px"><a href="${esc(o.cta.url)}" style="display:inline-block;background:#0f3d2e;color:#ffffff;font:600 15px Arial,Helvetica,sans-serif;text-decoration:none;padding:12px 22px;border-radius:8px">${esc(o.cta.label)}</a></td></tr>` : ''
  const html = `<!DOCTYPE html><html lang="${o.lang}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>${esc(o.title)}</title></head>
<body style="margin:0;padding:0;background:#f3f4f6"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f3f4f6"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px"><tr><td style="padding:0 4px 12px;font:700 18px Arial,Helvetica,sans-serif;color:#0f3d2e">Cobuildy</td></tr>
<tr><td bgcolor="#ffffff" style="background:#ffffff;border-radius:12px;padding:28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td style="font:700 20px/1.3 Arial,Helvetica,sans-serif;color:#111827;padding-bottom:8px">${esc(o.title)}</td></tr>
<tr><td style="font:15px/1.5 Arial,Helvetica,sans-serif;color:#374151;padding-bottom:12px">${esc(o.intro)}</td></tr>
<tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table></td></tr>${cta}</table></td></tr>
<tr><td style="padding:14px 4px;font:12px/1.5 Arial,Helvetica,sans-serif;color:#9ca3af">${esc(o.footer)}</td></tr></table></td></tr></table></body></html>`
  const text = [o.title, '', o.intro, '', ...o.rows.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`), ...(o.cta ? ['', `${o.cta.label}: ${o.cta.url}`] : []), '', o.footer].join('\n')
  return { html, text }
}

const COPY = {
  es: { title: 'Nueva reunión agendada', intro: (n: string) => `${n} ha reservado una llamada contigo.`, when: 'Cuándo', phone: 'Teléfono', email: 'Email', summary: 'Resumen', meet: 'Enlace Meet', cta: 'Abrir en Cobuildy', subject: (n: string, w: string) => `Nueva reunión · ${n} · ${w}`, footer: 'Aviso automático de Cobuildy. El evento ya está en tu calendario.' },
  pt: { title: 'Nova reunião agendada', intro: (n: string) => `${n} marcou uma chamada consigo.`, when: 'Quando', phone: 'Telefone', email: 'Email', summary: 'Resumo', meet: 'Link Meet', cta: 'Abrir no Cobuildy', subject: (n: string, w: string) => `Nova reunião · ${n} · ${w}`, footer: 'Aviso automático da Cobuildy. O evento já está no seu calendário.' },
  en: { title: 'New meeting booked', intro: (n: string) => `${n} booked a call with you.`, when: 'When', phone: 'Phone', email: 'Email', summary: 'Summary', meet: 'Meet link', cta: 'Open in Cobuildy', subject: (n: string, w: string) => `New meeting · ${n} · ${w}`, footer: 'Automatic notice from Cobuildy. The event is already in your calendar.' },
} as const

/** Notice to the host (João or Pedro) that a lead has booked a call. */
function hostBooking(lang: Lang, d: Record<string, unknown>): Rendered {
  const c = COPY[lang]
  const name = str(d.name, 120) || '—'
  const tz = str(d.tz, 60) || 'Europe/Madrid'
  const t = Date.parse(str(d.startsAt, 40))
  let when = '—'
  if (Number.isFinite(t)) {
    try { when = new Intl.DateTimeFormat(lang === 'pt' ? 'pt-PT' : lang === 'es' ? 'es-ES' : 'en-GB', { dateStyle: 'full', timeStyle: 'short', timeZone: tz }).format(new Date(t)) }
    catch { when = new Date(t).toISOString() }
  }
  const url = safeUrl(d.leadUrl)
  const meet = safeUrl(d.meet)
  const { html, text } = layout({
    lang, title: c.title, intro: c.intro(name),
    rows: [[c.when, when], [c.phone, str(d.phone, 60)], [c.email, str(d.email, 200)], [c.summary, str(d.summary, 400)], [c.meet, meet]],
    cta: url ? { label: c.cta, url } : undefined, footer: c.footer,
  })
  return { subject: c.subject(name, when), html, text }
}

const LEAD = {
  es: { title: 'Tu llamada con Cobuildy está confirmada', intro: (n: string) => `Hola${n ? ' ' + n : ''}, gracias por contarnos tu proyecto. Tu llamada está reservada y te esperamos.`, when: 'Cuándo', dur: 'Duración', min: (m: number) => `${m} minutos`, who: 'Con', where: 'Dónde', meetRow: 'Videollamada (Google Meet)', cta: 'Entrar en la videollamada', subject: (w: string) => `Tu llamada con Cobuildy: ${w}`, footer: 'Si necesitas cambiar la hora o tienes alguna duda, responde a este correo. Cobuildy · cobuildy.com' },
  pt: { title: 'A sua chamada com a Cobuildy está marcada', intro: (n: string) => `Olá${n ? ' ' + n : ''}, obrigado por nos ter contado o seu projeto. A sua chamada está marcada e estamos à sua espera.`, when: 'Quando', dur: 'Duração', min: (m: number) => `${m} minutos`, who: 'Com', where: 'Onde', meetRow: 'Videochamada (Google Meet)', cta: 'Entrar na videochamada', subject: (w: string) => `A sua chamada com a Cobuildy: ${w}`, footer: 'Se precisar de alterar a hora ou tiver alguma dúvida, responda a este email. Cobuildy · cobuildy.com' },
  en: { title: 'Your call with Cobuildy is confirmed', intro: (n: string) => `Hi${n ? ' ' + n : ''}, thank you for telling us about your project. Your call is booked and we are looking forward to it.`, when: 'When', dur: 'Duration', min: (m: number) => `${m} minutes`, who: 'With', where: 'Where', meetRow: 'Video call (Google Meet)', cta: 'Join the video call', subject: (w: string) => `Your call with Cobuildy: ${w}`, footer: 'If you need to change the time or have any question, reply to this email. Cobuildy · cobuildy.com' },
} as const

/** Confirmation to the lead who booked a call: when, with whom, the Meet link, and that we are expecting them. */
function leadBooking(lang: Lang, d: Record<string, unknown>): Rendered {
  const c = LEAD[lang]
  const first = str(d.name, 120).trim().split(/\s+/)[0] ?? ''
  const tz = str(d.tz, 60) || 'Europe/Madrid'
  const t = Date.parse(str(d.startsAt, 40))
  let when = '—'
  if (Number.isFinite(t)) {
    const loc = lang === 'pt' ? 'pt-PT' : lang === 'es' ? 'es-ES' : 'en-GB'
    try { when = new Intl.DateTimeFormat(loc, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: tz, timeZoneName: 'short' }).format(new Date(t)) }
    catch { when = new Date(t).toISOString() }
  }
  const min = Number(d.durationMin)
  const meet = safeUrl(d.meet)
  const { html, text } = layout({
    lang, title: c.title, intro: c.intro(first),
    rows: [[c.when, when], [c.dur, Number.isFinite(min) && min > 0 ? c.min(min) : ''], [c.who, str(d.hostName, 120)], [c.where, meet ? c.meetRow : '']],
    cta: meet ? { label: c.cta, url: meet } : undefined, footer: c.footer,
  })
  return { subject: c.subject(when), html, text }
}

const CB = {
  es: { title: 'Un lead pide que le llames', intro: (n: string) => `${n} ha pedido que le llames. Contáctale lo antes posible.`, phone: 'Teléfono', email: 'Email', summary: 'Resumen', cta: 'Abrir en Cobuildy', subject: (n: string) => `Llamar a ${n}`, footer: 'Aviso automático de Cobuildy.' },
  pt: { title: 'Um lead pede que lhe ligue', intro: (n: string) => `${n} pediu que lhe ligue. Contacte o mais depressa possível.`, phone: 'Telefone', email: 'Email', summary: 'Resumo', cta: 'Abrir no Cobuildy', subject: (n: string) => `Ligar a ${n}`, footer: 'Aviso automático da Cobuildy.' },
  en: { title: 'A lead asks for a call back', intro: (n: string) => `${n} asked you to call them. Please reach out as soon as you can.`, phone: 'Phone', email: 'Email', summary: 'Summary', cta: 'Open in Cobuildy', subject: (n: string) => `Call ${n}`, footer: 'Automatic notice from Cobuildy.' },
} as const

/** Notice to the host that a lead asked to be called instead of booking a slot. */
function hostCallback(lang: Lang, d: Record<string, unknown>): Rendered {
  const c = CB[lang]
  const name = str(d.name, 120) || '—'
  const url = safeUrl(d.leadUrl)
  const { html, text } = layout({
    lang, title: c.title, intro: c.intro(name),
    rows: [[c.phone, str(d.phone, 60)], [c.email, str(d.email, 200)], [c.summary, str(d.summary, 400)]],
    cta: url ? { label: c.cta, url } : undefined, footer: c.footer,
  })
  return { subject: c.subject(name), html, text }
}

const REG = {
  es: { title: 'Completa tu registro en Cobuildy', intro: (n: string) => `Hola${n ? ' ' + n : ''}, hemos guardado la evaluación de tu proyecto. Pulsa el botón para crear tu cuenta y seguir desde donde lo dejaste.`, cta: 'Crear mi cuenta', subject: 'Tu enlace para registrarte en Cobuildy', note: 'El enlace caduca en 14 días', noteRow: 'Validez', footer: 'Si no has pedido este correo, puedes ignorarlo. Cobuildy · cobuildy.com' },
  pt: { title: 'Conclua o seu registo na Cobuildy', intro: (n: string) => `Olá${n ? ' ' + n : ''}, guardámos a avaliação do seu projeto. Carregue no botão para criar a sua conta e continuar de onde ficou.`, cta: 'Criar a minha conta', subject: 'O seu link para se registar na Cobuildy', note: 'O link expira em 14 dias', noteRow: 'Validade', footer: 'Se não pediu este email, pode ignorá-lo. Cobuildy · cobuildy.com' },
  en: { title: 'Finish your registration on Cobuildy', intro: (n: string) => `Hi${n ? ' ' + n : ''}, we have saved the assessment of your project. Press the button to create your account and carry on where you left off.`, cta: 'Create my account', subject: 'Your link to register on Cobuildy', note: 'The link expires in 14 days', noteRow: 'Validity', footer: 'If you did not ask for this email, you can ignore it. Cobuildy · cobuildy.com' },
} as const

/** The registration link a lead asked for in the funnel. The link opens /join with their saved project. */
function leadRegister(lang: Lang, d: Record<string, unknown>): Rendered {
  const c = REG[lang]
  const first = str(d.name, 120).trim().split(/\s+/)[0] ?? ''
  const url = safeUrl(d.url)
  const { html, text } = layout({
    lang, title: c.title, intro: c.intro(first), rows: [[c.noteRow, c.note]],
    cta: url ? { label: c.cta, url } : undefined, footer: c.footer,
  })
  return { subject: c.subject, html, text }
}

export const TEMPLATES: Record<string, (lang: Lang, data: Record<string, unknown>) => Rendered> = {
  host_booking: hostBooking,
  lead_booking: leadBooking,
  host_callback: hostCallback,
  lead_register: leadRegister,
}
