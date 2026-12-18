import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { Lang } from '../i18n'

type V = '30d' | '1_3m' | 'later'
const TEXT: Record<Lang, { title: string; body: Record<V, string>; fail: string; cta: string }> = {
  es: { title: 'Gracias por tu respuesta', body: { '30d': 'Hemos avisado a tu gestor: te llamará hoy mismo.', '1_3m': 'Tu gestor te escribirá en los próximos días para concretar una llamada.', later: 'Perfecto. Te enviaremos información útil y quedamos a tu disposición cuando lo necesites.' }, fail: 'No hemos podido registrar tu respuesta. Responde al correo y te atendemos igualmente.', cta: 'Crear mi proyecto en Cobuildy' },
  pt: { title: 'Obrigado pela sua resposta', body: { '30d': 'Avisámos o seu gestor: ligará hoje mesmo.', '1_3m': 'O seu gestor escreverá nos próximos dias para combinar uma chamada.', later: 'Perfeito. Enviaremos informação útil e ficamos à sua disposição quando precisar.' }, fail: 'Não conseguimos registar a sua resposta. Responda ao email e atendemos igualmente.', cta: 'Criar o meu projeto na Cobuildy' },
  en: { title: 'Thank you for your answer', body: { '30d': 'We have told your manager: they will call you today.', '1_3m': 'Your manager will write to you in the next few days to arrange a call.', later: 'Perfect. We will send you useful information and stay at your disposal whenever you need.' }, fail: 'We could not record your answer. Reply to the email and we will still help you.', cta: 'Create my project on Cobuildy' },
}

/** Landing of the urgency buttons in the brochure email. The answer is sent from here (not by the link itself), so mail scanners that only fetch links do not count as clicks. */
export function Thanks() {
  const q = new URLSearchParams(window.location.search)
  const t = q.get('t') ?? '', v = (['30d', '1_3m', 'later'] as const).find(x => x === q.get('v'))
  const lang = (['es', 'pt'].includes(navigator.language.slice(0, 2)) ? navigator.language.slice(0, 2) : 'es') as Lang
  const L = TEXT[lang]
  const [state, setState] = useState<'wait' | 'ok' | 'fail'>('wait')
  useEffect(() => {
    document.title = 'Cobuildy'
    const m = document.createElement('meta'); m.name = 'robots'; m.content = 'noindex'; document.head.appendChild(m)
    if (!v || !t) { setState('fail'); return () => m.remove() }
    void supabase.functions.invoke('funnel-call', { body: { action: 'urgency', token: t, v } }).then(({ data, error }) => setState(!error && data?.ok ? 'ok' : 'fail'), () => setState('fail'))
    return () => { m.remove() }
  }, [t, v])
  return (
    <div className="login"><div className="card">
      <h2>{L.title}</h2>
      {state === 'wait' && <p className="muted">…</p>}
      {state === 'ok' && v && <><p>{L.body[v]}</p><p><a className="btn" href="/login?role=developer">{L.cta}</a></p></>}
      {state === 'fail' && <p>{L.fail}</p>}
    </div></div>
  )
}
