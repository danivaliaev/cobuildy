// A plain assessment written from the numbers alone, shown when the AI assessment is not available. Same shape as the AI one.
import type { Lang } from '../i18n'
import { numbers, score, type Answers } from './funnel'
import { eurFor } from './format'

export interface Feedback { headline: string; summary: string; strengths: string[]; gaps: string[]; steps: string[]; lang?: string }
type Complete = Parameters<typeof numbers>[0]

export function fallbackFeedback(a: Complete & Answers, lang: Lang): Feedback | null {
  if (a.gdv == null || a.ask == null || a.equity == null || !a.strategy) return null
  const n = numbers(a as Complete), sc = score(a as never)
  const p = (x: number) => `${Math.round(x * 100)}%`
  const e = (x: number) => eurFor(x, lang === 'en' ? 'en' : 'es')
  const permitsOk = a.permit === 'granted' || a.permit === 'notreq'
  const T = {
    en: {
      head: (s: number) => (s >= 75 ? 'A solid project on paper.' : s >= 50 ? 'A workable project with gaps to close.' : 'An early-stage project: the main gaps are fixable.'),
      sum: `You are asking for ${e(a.ask)} against ${e(a.equity)} of your own money, on an estimated total cost of ${e(n.cost)} and a sales value of ${e(a.gdv)}. That is ${p(n.ltc)} loan to cost, ${p(n.equityShare)} own equity and ${p(n.margin)} margin on cost.`,
      s: { permits: 'Permits are in place, which removes a major lender concern.', equity: `Your own equity of ${p(n.equityShare)} shows commitment.`, margin: `A ${p(n.margin)} margin on cost leaves room for overruns.`, ltc: `Loan to cost of ${p(n.ltc)} is within what lenders typically accept.` },
      g: { permits: 'Permits are not granted yet, so timing and approval risk remain.', equity: `Own equity of ${p(n.equityShare)} is low: lenders typically look for 20-30% or more.`, margin: `A ${p(n.margin)} margin on cost is thin: lenders typically look for 15-20% or more.`, ltc: `Loan to cost of ${p(n.ltc)} is high: lenders typically stop at about 60-70%.` },
      st: ['Prepare a one-page summary with the budget and the sales plan.', 'Gather proof of your equity and of the land ownership.', 'Add comparable sales that support your sales value.'],
    },
    es: {
      head: (s: number) => (s >= 75 ? 'Un proyecto sólido sobre el papel.' : s >= 50 ? 'Un proyecto viable con puntos por cerrar.' : 'Un proyecto en fase inicial: los principales puntos se pueden resolver.'),
      sum: `Pides ${e(a.ask)} frente a ${e(a.equity)} de tu propio dinero, sobre un coste total estimado de ${e(n.cost)} y un valor de venta de ${e(a.gdv)}. Eso es un ${p(n.ltc)} de préstamo sobre coste, un ${p(n.equityShare)} de capital propio y un ${p(n.margin)} de margen sobre coste.`,
      s: { permits: 'Los permisos están en regla, lo que elimina una gran preocupación del financiador.', equity: `Tu capital propio del ${p(n.equityShare)} demuestra compromiso.`, margin: `Un margen del ${p(n.margin)} sobre coste deja holgura ante desviaciones.`, ltc: `Un préstamo sobre coste del ${p(n.ltc)} está dentro de lo que suelen aceptar los financiadores.` },
      g: { permits: 'Los permisos aún no están concedidos, así que persiste el riesgo de plazos y aprobación.', equity: `Un capital propio del ${p(n.equityShare)} es bajo: los financiadores suelen buscar un 20-30% o más.`, margin: `Un margen del ${p(n.margin)} sobre coste es ajustado: suelen buscar un 15-20% o más.`, ltc: `Un préstamo sobre coste del ${p(n.ltc)} es alto: suelen quedarse en torno al 60-70%.` },
      st: ['Prepara un resumen de una página con el presupuesto y el plan de ventas.', 'Reúne la prueba de tu capital propio y de la propiedad del suelo.', 'Añade ventas comparables que respalden tu valor de venta.'],
    },
    pt: {
      head: (s: number) => (s >= 75 ? 'Um projeto sólido no papel.' : s >= 50 ? 'Um projeto viável com pontos a fechar.' : 'Um projeto em fase inicial: os principais pontos são resolúveis.'),
      sum: `Pede ${e(a.ask)} contra ${e(a.equity)} de capital próprio, sobre um custo total estimado de ${e(n.cost)} e um valor de venda de ${e(a.gdv)}. Isto corresponde a ${p(n.ltc)} de empréstimo sobre custo, ${p(n.equityShare)} de capital próprio e ${p(n.margin)} de margem sobre custo.`,
      s: { permits: 'As licenças estão em ordem, o que elimina uma grande preocupação do financiador.', equity: `O seu capital próprio de ${p(n.equityShare)} demonstra compromisso.`, margin: `Uma margem de ${p(n.margin)} sobre custo deixa folga para desvios.`, ltc: `Um empréstimo sobre custo de ${p(n.ltc)} está dentro do que os financiadores costumam aceitar.` },
      g: { permits: 'As licenças ainda não estão concedidas, pelo que subsiste o risco de prazos e aprovação.', equity: `Um capital próprio de ${p(n.equityShare)} é baixo: os financiadores costumam procurar 20-30% ou mais.`, margin: `Uma margem de ${p(n.margin)} sobre custo é curta: costumam procurar 15-20% ou mais.`, ltc: `Um empréstimo sobre custo de ${p(n.ltc)} é elevado: costumam ficar em cerca de 60-70%.` },
      st: ['Prepare um resumo de uma página com o orçamento e o plano de vendas.', 'Reúna a prova do seu capital próprio e da propriedade do terreno.', 'Junte vendas comparáveis que sustentem o seu valor de venda.'],
    },
  }[lang]
  const strengths: string[] = [], gaps: string[] = []
  ;(permitsOk ? strengths : gaps).push(permitsOk ? T.s.permits : T.g.permits)
  ;(n.equityShare >= 0.2 ? strengths : gaps).push(n.equityShare >= 0.2 ? T.s.equity : T.g.equity)
  ;(n.margin >= 0.15 ? strengths : gaps).push(n.margin >= 0.15 ? T.s.margin : T.g.margin)
  ;(n.ltc <= 0.7 ? strengths : gaps).push(n.ltc <= 0.7 ? T.s.ltc : T.g.ltc)
  return { headline: T.head(sc?.total ?? 0), summary: T.sum, strengths: strengths.slice(0, 3), gaps: gaps.slice(0, 3), steps: T.st }
}
