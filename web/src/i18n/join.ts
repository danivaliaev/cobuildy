import type { Lang } from './index'

/** The /join page (opened from a link a staff member sends) and the message text staff copy next to the link. */
export interface JoinText {
  title: string; hi: (first: string) => string; saved: string
  rows: { type: string; place: string; stage: string; gdv: string; ask: string; equity: string; permits: string; score: string }
  cta: string; ctaFine: string; invalid: string; invalidBody: string; loading: string
}
export const JOIN: Record<Lang, JoinText> = {
  en: {
    title: 'Your project on Cobuildy', hi: f => (f ? `Hi ${f}, your project is saved.` : 'Your project is saved.'), saved: 'This is what you told us. Complete your registration to see the investors that fit and to add documents.',
    rows: { type: 'Project type', place: 'Location', stage: 'Stage', gdv: 'Sales value (GDV)', ask: 'Capital sought', equity: 'Your equity', permits: 'Permits', score: 'Readiness score' },
    cta: 'Complete my registration', ctaFine: 'You sign in with Google or an email link. No password.', invalid: 'This link has expired', invalidBody: 'Ask Pedro for a new link, or start again at cobuildy.com.', loading: 'Loading your project…',
  },
  es: {
    title: 'Tu proyecto en Cobuildy', hi: f => (f ? `Hola ${f}, tu proyecto está guardado.` : 'Tu proyecto está guardado.'), saved: 'Esto es lo que nos contaste. Completa tu registro para ver los inversores que encajan y añadir documentos.',
    rows: { type: 'Tipo de proyecto', place: 'Ubicación', stage: 'Fase', gdv: 'Valor de venta (GDV)', ask: 'Capital que buscas', equity: 'Tu capital propio', permits: 'Permisos', score: 'Puntuación de preparación' },
    cta: 'Completar mi registro', ctaFine: 'Entras con Google o con un enlace por email. Sin contraseña.', invalid: 'Este enlace ha caducado', invalidBody: 'Pídele a Pedro un enlace nuevo, o empieza de nuevo en cobuildy.com.', loading: 'Cargando tu proyecto…',
  },
  pt: {
    title: 'O seu projeto na Cobuildy', hi: f => (f ? `Olá ${f}, o seu projeto está guardado.` : 'O seu projeto está guardado.'), saved: 'Isto é o que nos indicou. Conclua o registo para ver os investidores que encaixam e juntar documentos.',
    rows: { type: 'Tipo de projeto', place: 'Localização', stage: 'Fase', gdv: 'Valor de venda (GDV)', ask: 'Capital procurado', equity: 'O seu capital próprio', permits: 'Licenças', score: 'Pontuação de preparação' },
    cta: 'Concluir o meu registo', ctaFine: 'Entra com Google ou com uma ligação por email. Sem palavra-passe.', invalid: 'Esta ligação expirou', invalidBody: 'Peça ao Pedro uma ligação nova, ou recomece em cobuildy.com.', loading: 'A carregar o seu projeto…',
  },
}

/** What staff send with the link, in the lead's language. They edit it before sending. */
export const messageFor = (lang: Lang, first: string, place: string | null, url: string): string => {
  const p = place ? ` (${place})` : ''
  if (lang === 'pt') return `Olá${first ? ' ' + first : ''}, sou o Pedro da Cobuildy. Guardei o seu projeto${p} com a sua avaliação. Aqui pode concluir o registo em um minuto e ver os investidores que encaixam: ${url}\nPodemos falar?`
  if (lang === 'es') return `Hola${first ? ' ' + first : ''}, soy Pedro de Cobuildy. He guardado tu proyecto${p} con tu valoración. Aquí puedes completar tu registro en un minuto y ver los inversores que encajan: ${url}\n¿Hablamos?`
  return `Hi${first ? ' ' + first : ''}, it's Pedro from Cobuildy. I saved your project${p} with your assessment. You can complete your registration here in a minute and see the investors that fit: ${url}\nShall we talk?`
}
