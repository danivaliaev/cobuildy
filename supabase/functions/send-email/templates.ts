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


const HL = {
  es: { title: 'Nuevo lead: ha dejado su teléfono', intro: 'Un promotor ha completado la evaluación y ha dejado su teléfono. Llámale cuanto antes: la probabilidad de contacto cae muy rápido con los minutos.', phone: 'Teléfono', summary: 'Resumen', qual: 'Cualificado', yes: 'Sí (≥ €500K)', no: 'No (< €500K)', subject: (p: string) => `Nuevo lead · ${p}`, footer: 'Aviso automático de Cobuildy.' },
  pt: { title: 'Novo lead: deixou o telefone', intro: 'Um promotor concluiu a avaliação e deixou o telefone. Ligue o mais depressa possível: a probabilidade de contacto cai muito com os minutos.', phone: 'Telefone', summary: 'Resumo', qual: 'Qualificado', yes: 'Sim (≥ €500K)', no: 'Não (< €500K)', subject: (p: string) => `Novo lead · ${p}`, footer: 'Aviso automático da Cobuildy.' },
  en: { title: 'New lead: left their phone number', intro: 'A developer finished the assessment and left a phone number. Call as soon as you can: the odds of reaching them fall quickly with every minute.', phone: 'Phone', summary: 'Summary', qual: 'Qualified', yes: 'Yes (≥ €500K)', no: 'No (< €500K)', subject: (p: string) => `New lead · ${p}`, footer: 'Automatic notice from Cobuildy.' },
} as const

/** Notice to the host the moment a lead leaves a phone number in the gated funnel. */
function hostNewLead(lang: Lang, d: Record<string, unknown>): Rendered {
  const c = HL[lang]
  const phone = str(d.phone, 60) || '—'
  const { html, text } = layout({
    lang, title: c.title, intro: c.intro,
    rows: [[c.phone, phone], [c.summary, str(d.summary, 400)], [c.qual, d.qualified === true ? c.yes : d.qualified === false ? c.no : '']],
    footer: c.footer,
  })
  return { subject: c.subject(phone), html, text }
}

const HU = {
  es: { title: 'Lead con financiación urgente', intro: 'Un lead ha indicado que necesita la financiación en menos de 30 días. Contáctale hoy.', phone: 'Teléfono', email: 'Email', summary: 'Resumen', subject: (p: string) => `URGENTE (< 30 días) · ${p}`, footer: 'Aviso automático de Cobuildy.' },
  pt: { title: 'Lead com financiamento urgente', intro: 'Um lead indicou que precisa do financiamento em menos de 30 dias. Contacte hoje.', phone: 'Telefone', email: 'Email', summary: 'Resumo', subject: (p: string) => `URGENTE (< 30 dias) · ${p}`, footer: 'Aviso automático da Cobuildy.' },
  en: { title: 'Lead with urgent funding need', intro: 'A lead said they need the funding within 30 days. Contact them today.', phone: 'Phone', email: 'Email', summary: 'Summary', subject: (p: string) => `URGENT (< 30 days) · ${p}`, footer: 'Automatic notice from Cobuildy.' },
} as const

/** Notice to the host when a lead clicks "within 30 days" in the brochure email. */
function hostUrgent(lang: Lang, d: Record<string, unknown>): Rendered {
  const c = HU[lang]
  const phone = str(d.phone, 60) || '—'
  const { html, text } = layout({
    lang, title: c.title, intro: c.intro,
    rows: [[c.phone, phone], [c.email, str(d.email, 200)], [c.summary, str(d.summary, 400)]], footer: c.footer,
  })
  return { subject: c.subject(phone), html, text }
}


const DISC = {
  es: 'Aviso legal. Cobuildy act\u00faa exclusivamente como introductor: pone en contacto a promotores inmobiliarios con inversores y financiadores. No es una entidad de cr\u00e9dito, una empresa de servicios de inversi\u00f3n ni una gestora de fondos; no concede ni garantiza financiaci\u00f3n, no capta ni gestiona fondos de terceros y no presta asesoramiento de inversi\u00f3n, financiero, fiscal ni jur\u00eddico. Por ello, su actividad de introducci\u00f3n no requiere autorizaci\u00f3n como entidad financiera. Las condiciones y rangos indicados son orientativos, se basan en referencias de mercado, no constituyen una oferta ni una recomendaci\u00f3n personalizada y no vinculan a ning\u00fan inversor. Cualquier operaci\u00f3n se negocia y formaliza directamente entre las partes, y cada inversor decide bajo su propia responsabilidad. La inversi\u00f3n inmobiliaria conlleva riesgo, incluida la p\u00e9rdida total o parcial del capital. Tratamos tus datos conforme al RGPD para atender esta solicitud; puedes ejercer tus derechos escribiendo a info@cobuildy.com.',
  pt: 'Aviso legal. A Cobuildy atua exclusivamente como introdutor: p\u00f5e em contacto promotores imobili\u00e1rios com investidores e financiadores. N\u00e3o \u00e9 uma institui\u00e7\u00e3o de cr\u00e9dito, uma empresa de investimento nem uma gestora de fundos; n\u00e3o concede nem garante financiamento, n\u00e3o capta nem gere fundos de terceiros e n\u00e3o presta aconselhamento de investimento, financeiro, fiscal ou jur\u00eddico. Por isso, a sua atividade de introdu\u00e7\u00e3o n\u00e3o requer autoriza\u00e7\u00e3o como entidade financeira. As condi\u00e7\u00f5es e intervalos indicados s\u00e3o indicativos, baseiam-se em refer\u00eancias de mercado, n\u00e3o constituem uma oferta nem uma recomenda\u00e7\u00e3o personalizada e n\u00e3o vinculam nenhum investidor. Qualquer opera\u00e7\u00e3o \u00e9 negociada e formalizada diretamente entre as partes, e cada investidor decide sob a sua responsabilidade. O investimento imobili\u00e1rio envolve risco, incluindo a perda total ou parcial do capital. Tratamos os seus dados nos termos do RGPD para dar seguimento a este pedido; pode exercer os seus direitos em info@cobuildy.com.',
  en: 'Legal notice. Cobuildy acts solely as an introducer: it connects real estate developers with investors and lenders. It is not a credit institution, an investment firm or a fund manager; it does not grant or guarantee financing, does not raise or hold third-party funds, and does not provide investment, financial, tax or legal advice. Its introduction activity therefore does not require authorisation as a financial institution. Terms and ranges shown are indicative, based on market references, do not constitute an offer or a personal recommendation and do not bind any investor. Any transaction is negotiated and concluded directly between the parties, and each investor decides at its own responsibility. Real estate investment involves risk, including the partial or total loss of capital. We process your data under the GDPR to handle this request; you can exercise your rights at info@cobuildy.com.',
} as const

const BR = {
  es: {
    subject: (h: string) => `${h} de Cobuildy: brochure con condiciones orientativas para tu proyecto`,
    hi: 'Hola,',
    p1: (h: string) => `Soy ${h}, de Relaciones con Promotores en Cobuildy. Somos un equipo de Barcelona que conecta a promotores de España y Portugal con inversores de deuda y capital propio.`,
    p2: 'Has completado la evaluación de tu proyecto. Aquí tienes la brochure: cómo trabajamos, las condiciones orientativas para proyectos como el tuyo (LTC, coste, plazos) y lo que piden los inversores.',
    brochure: 'Ver la brochure (PDF)',
    p3: 'En cobuildy.com puedes presentar tu proyecto a nuestra red de inversores: creas la ficha en unos 10 minutos y solo se comparte con los que encajan con tu tamaño, ubicación y fase.',
    register: 'Crear mi proyecto en Cobuildy',
    q: '¿Cuándo necesitas la financiación?',
    opts: ['En menos de 30 días', 'Entre 1 y 3 meses', 'En 3–6 meses o más tarde'],
    p4: 'Basta con un clic. Si prefieres hablar, responde a este correo.',
    bye: 'Un saludo,', footer: 'Recibes este correo porque has completado la evaluación en cobuildy.com. Cobuildy · Barcelona',
  },
  pt: {
    subject: (h: string) => `${h} da Cobuildy: brochura com condições indicativas para o seu projeto`,
    hi: 'Olá,',
    p1: (h: string) => `Sou ${h}, de Relações com Promotores na Cobuildy. Somos uma equipa de Barcelona que liga promotores de Espanha e Portugal a investidores de dívida e capital próprio.`,
    p2: 'Concluiu a avaliação do seu projeto. Aqui tem a brochura: como trabalhamos, as condições indicativas para projetos como o seu (LTC, custo, prazos) e o que pedem os investidores.',
    brochure: 'Ver a brochura (PDF)',
    p3: 'Em cobuildy.com pode apresentar o seu projeto à nossa rede de investidores: cria a ficha em cerca de 10 minutos e só é partilhada com os que se ajustam à sua dimensão, localização e fase.',
    register: 'Criar o meu projeto na Cobuildy',
    q: 'Quando precisa do financiamento?',
    opts: ['Em menos de 30 dias', 'Entre 1 e 3 meses', 'Em 3–6 meses ou mais tarde'],
    p4: 'Basta um clique. Se preferir falar, responda a este email.',
    bye: 'Cumprimentos,', footer: 'Recebe este email porque concluiu a avaliação em cobuildy.com. Cobuildy · Barcelona',
  },
  en: {
    subject: (h: string) => `${h} from Cobuildy: brochure with indicative terms for your project`,
    hi: 'Hello,',
    p1: (h: string) => `I am ${h}, Developer Relations at Cobuildy. We are a Barcelona team that connects developers in Spain and Portugal with debt and equity investors.`,
    p2: 'You have completed the assessment of your project. Here is the brochure: how we work, indicative terms for projects like yours (LTC, cost, terms) and what investors ask for.',
    brochure: 'View the brochure (PDF)',
    p3: 'On cobuildy.com you can present your project to our investor network: the profile takes about 10 minutes and is shared only with investors that fit your size, location and stage.',
    register: 'Create my project on Cobuildy',
    q: 'When do you need the funding?',
    opts: ['Within 30 days', 'In 1 to 3 months', 'In 3–6 months or later'],
    p4: 'One click is enough. If you prefer to talk, just reply to this email.',
    bye: 'Best regards,', footer: 'You receive this email because you completed the assessment on cobuildy.com. Cobuildy · Barcelona',
  },
} as const

/** The email after the lead leaves an address: a short note from the host, the brochure, the platform, and a one-click question about urgency. */
function leadBrochure(lang: Lang, d: Record<string, unknown>): Rendered {
  const c = BR[lang]
  const host = str(d.hostName, 80) || 'Cobuildy'
  const brochure = safeUrl(d.brochureUrl), register = safeUrl(d.registerUrl)
  const u = (d.urgencyUrls && typeof d.urgencyUrls === 'object' ? d.urgencyUrls : {}) as Record<string, unknown>
  const urls = [safeUrl(u.d30), safeUrl(u.m13), safeUrl(u.later)]
  const p = 'margin:0 0 14px;font:15px/1.55 Arial,Helvetica,sans-serif;color:#1f2937'
  const btn = (label: string, url: string, solid: boolean) => url ? `<a href="${esc(url)}" style="display:inline-block;margin:0 8px 8px 0;font:600 14px Arial,Helvetica,sans-serif;text-decoration:none;padding:11px 16px;border-radius:8px;${solid ? 'background:#0f3d2e;color:#ffffff' : 'background:#ffffff;color:#0f3d2e;border:1.5px solid #0f3d2e'}">${esc(label)}</a>` : ''
  const html = `<!DOCTYPE html><html lang="${lang}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>${esc(c.subject(host))}</title></head>
<body style="margin:0;padding:0;background:#ffffff"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="padding:24px 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px"><tr><td>
<p style="${p}">${esc(c.hi)}</p><p style="${p}">${esc(c.p1(host))}</p><p style="${p}">${esc(c.p2)}</p>
<p style="margin:0 0 20px">${btn(c.brochure, brochure, true)}</p>
<p style="${p}">${esc(c.p3)}</p><p style="margin:0 0 20px">${btn(c.register, register, false)}</p>
<p style="margin:0 0 10px;font:600 15px Arial,Helvetica,sans-serif;color:#111827">${esc(c.q)}</p>
<p style="margin:0 0 14px">${btn(c.opts[0], urls[0], false)}${btn(c.opts[1], urls[1], false)}${btn(c.opts[2], urls[2], false)}</p>
<p style="${p}">${esc(c.p4)}</p><p style="${p}">${esc(c.bye)}<br>${esc(host)}<br>Cobuildy · cobuildy.com</p>
<p style="margin:18px 0 0;font:12px/1.5 Arial,Helvetica,sans-serif;color:#9ca3af">${esc(c.footer)}</p>
<p style="margin:12px 0 0;font:10px/1.5 Arial,Helvetica,sans-serif;color:#9ca3af">${esc(DISC[lang])}</p>
</td></tr></table></td></tr></table></body></html>`
  const text = [c.hi, '', c.p1(host), '', c.p2, `${c.brochure}: ${brochure}`, '', c.p3, `${c.register}: ${register}`, '', c.q, ...c.opts.map((o, i) => `- ${o}: ${urls[i]}`), '', c.p4, '', c.bye, host, 'Cobuildy · cobuildy.com', '', c.footer, '', DISC[lang]].join('\n')
  return { subject: c.subject(host), html, text }
}

export const TEMPLATES: Record<string, (lang: Lang, data: Record<string, unknown>) => Rendered> = {
  host_booking: hostBooking,
  lead_booking: leadBooking,
  host_callback: hostCallback,
  lead_register: leadRegister,
  host_new_lead: hostNewLead,
  host_urgent: hostUrgent,
  lead_brochure: leadBrochure,
}
