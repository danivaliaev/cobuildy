// Candidate cards of one weekly digest: the hub proposes up to 8 per section, a person ticks the ones that go into the issue,
// edits them, orders them and copies only the ticked ones to Substack. Russian text is a reading copy and is never exported.
import { useEffect, useRef, useState } from 'react'
import { supabase, errText } from '../../lib/supabase'
import { ErrorLine, Field, Pill, useAction, useLoad } from '../../components/ui'
import { when } from '../../lib/format'
import { digestToMarkdown, exportTitle, https, mdToHtml, type DigestContent, type DigestItemRow } from '../../lib/digest'

const hub = () => supabase.schema('hub')
const PER_SECTION = 8
const TOP_N = 3
const ACTIVE_JOB = ['queued', 'running']

type Ru = { headline?: string; summary?: string; why_relevant?: string } | null
type SrcLink = { url: string; publisher: string | null; title: string | null }
export type DItem = DigestItemRow & { id: string; item_id: string | null; is_selected: boolean; translation_ru: Ru; translation_stale: boolean; personalization_score: number | null; item: { publication_date: string | null; sources: SrcLink[] } | null }
export type EditorDigest = { id: string; title: string; status: string; language: string; error: string | null; created_at: string }
type Content = DigestContent & { generated_at?: string; ru?: { market_pulse?: string; insight?: string }; ru_stale?: { market_pulse?: boolean; insight?: boolean } }

const DIGEST_TONE: Record<string, 'good' | 'warn' | 'plan' | 'bad'> = { approved: 'good', sent: 'good', generated: 'warn', in_review: 'plan', draft: 'warn', failed: 'bad' }
const SECTION_ORDER = ['market_news', 'financing', 'regulatory', 'opportunities']
const SECTION_NAME: Record<string, Record<string, string>> = {
  es: { market_news: 'Mercado', financing: 'Financiación', regulatory: 'Normativa', opportunities: 'Oportunidades' },
  pt: { market_news: 'Mercado', financing: 'Financiamento', regulatory: 'Regulação', opportunities: 'Oportunidades' },
  en: { market_news: 'Market news', financing: 'Financing', regulatory: 'Regulation', opportunities: 'Opportunities' },
}
const LANG_TAG: Record<string, string> = { es: 'ES', pt: 'PT', en: 'EN' }

const cardCols = 'id,item_id,section,position,headline,summary,why_relevant,impact,source_url,source_name,is_removed,is_selected,translation_ru,translation_stale,personalization_score,item:intelligence_items(publication_date,sources:intelligence_item_sources(url,publisher,title))'

export function DigestEditor({ d, onChange, onClose }: { d: EditorDigest; onChange: () => void; onClose: () => void }) {
  const items = useLoad(async () => {
    const { data, error } = await hub().from('digest_items').select(cardCols).eq('digest_id', d.id).eq('is_removed', false).order('section').order('position')
    if (error) throw error
    return data as unknown as DItem[]
  }, [d.id])
  const head = useLoad(async () => {
    const { data, error } = await hub().from('digests').select('content,status').eq('id', d.id).single()
    if (error) throw error
    return data as { content: Content | null; status: string }
  }, [d.id])
  const content = head.data?.content ?? null
  const status = head.data?.status ?? d.status
  const [pulse, setPulse] = useState(''), [insight, setInsight] = useState('')
  useEffect(() => { setPulse(content?.market_pulse ?? ''); setInsight(content?.insight ?? '') }, [content])
  const [edits, setEdits] = useState<Record<string, Partial<DItem>>>({})
  const [ruAll, setRuAll] = useState(false)
  const [ruCard, setRuCard] = useState<Record<string, boolean>>({})
  const [topN, setTopN] = useState(TOP_N)
  const [note, setNote] = useState('')
  const [rewriting, setRewriting] = useState(false)
  const act = useAction(async () => { onChange(); await Promise.all([items.reload(), head.reload()]); setEdits({}) })
  const locked = status === 'sent'
  const lang = d.language
  const merged: DItem[] = (items.data ?? []).map(i => ({ ...i, ...edits[i.id] }))
  const dirty = pulse !== (content?.market_pulse ?? '') || insight !== (content?.insight ?? '') || Object.keys(edits).length > 0
  const set = (id: string, p: Partial<DItem>) => setEdits(e => ({ ...e, [id]: { ...e[id], ...p } }))
  const showRu = (id: string) => ruCard[id] ?? ruAll
  const selected = merged.filter(i => i.is_selected)
  const generatedAt = content?.generated_at ?? d.created_at
  const exportContent: DigestContent = { ...(content ?? {}), market_pulse: pulse, insight }
  const md = digestToMarkdown(exportTitle(lang, generatedAt), lang, exportContent, selected)

  // Ticks and order are saved at once, so they survive a reload.
  const saveNow = (id: string, patch: Partial<DItem>) => void act.run(async () => {
    const { error } = await hub().from('digest_items').update(patch).eq('id', id)
    if (error) throw error
  })
  const moveTo = (sec: string, from: number, to: number) => void act.run(async () => {
    const list = merged.filter(i => i.section === sec).sort((a, b) => a.position - b.position)
    if (to < 0 || to >= list.length) return
    const [x] = list.splice(from, 1); list.splice(to, 0, x)
    for (let k = 0; k < list.length; k++) {
      if (list[k].position === k) continue
      const { error } = await hub().from('digest_items').update({ position: k }).eq('id', list[k].id)
      if (error) throw error
    }
  })
  const tickTop = (sec: string) => void act.run(async () => {
    const list = merged.filter(i => i.section === sec).sort((a, b) => a.position - b.position)
    for (let k = 0; k < list.length; k++) {
      const want = k < topN
      if (list[k].is_selected === want) continue
      const { error } = await hub().from('digest_items').update({ is_selected: want }).eq('id', list[k].id)
      if (error) throw error
    }
  })

  const save = () => void act.run(async () => {
    for (const [id, p] of Object.entries(edits)) {
      const orig = (items.data ?? []).find(i => i.id === id)
      const textChanged = !!orig && (p.headline !== undefined && p.headline !== orig.headline || p.summary !== undefined && p.summary !== orig.summary || p.why_relevant !== undefined && p.why_relevant !== orig.why_relevant)
      const { error } = await hub().from('digest_items').update({ headline: p.headline, summary: p.summary, why_relevant: p.why_relevant, ...(textChanged ? { translation_stale: true } : {}), updated_at: new Date().toISOString() }).eq('id', id)
      if (error) throw error
    }
    const c: Content = { ...(content ?? {}), market_pulse: pulse, insight }
    c.ru_stale = { ...(content?.ru_stale ?? {}), ...(pulse !== (content?.market_pulse ?? '') ? { market_pulse: true } : {}), ...(insight !== (content?.insight ?? '') ? { insight: true } : {}) }
    const { error } = await hub().from('digests').update({ content: c, html: null, status: status === 'generated' ? 'in_review' : status, updated_at: new Date().toISOString() }).eq('id', d.id)
    if (error) throw error
  })
  const setStatus = (s: string) => void act.run(async () => {
    const { error } = await hub().from('digests').update(s === 'approved' ? { status: s } : { status: s, approved_by: null, approved_at: null }).eq('id', d.id)
    if (error) throw error
  })

  const translate = (body: Record<string, string>) => void act.run(async () => {
    const { data, error } = await supabase.functions.invoke('hub-translate', { body })
    if (error) {
      let msg = errText(error)
      try { const b = await (error as unknown as { context?: Response }).context?.json(); if (b?.error) msg = b.error } catch { /* keep generic */ }
      throw new Error(msg)
    }
    if (data?.error) throw new Error(data.error)
  })

  // Intro and conclusion are rewritten from the ticked items by the hub (background job), then the page picks them up.
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const rewrite = () => void act.run(async () => {
    if (dirty && !confirm('Несохранённые правки будут потеряны после переписывания. Продолжить?')) return
    setRewriting(true)
    try {
      const { data: id, error } = await hub().rpc('enqueue_job', { p_type: 'regenerate_digest_section', p_payload: { digest_id: d.id, section: 'pulse_insight' }, p_triggered_by: 'manual' })
      if (error) throw new Error(error.message)
      for (let k = 0; k < 60 && alive.current; k++) {
        await new Promise(r => setTimeout(r, 4000))
        const { data: j } = await hub().from('research_jobs').select('status,error').eq('id', id as string).single()
        if (j && !ACTIVE_JOB.includes(j.status)) { if (j.status === 'failed') throw new Error(j.error ?? 'Не удалось переписать'); break }
      }
    } finally { setRewriting(false) }
  })

  const copy = async (what: 'md' | 'html') => {
    try {
      if (what === 'html' && 'ClipboardItem' in window) await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([mdToHtml(md)], { type: 'text/html' }), 'text/plain': new Blob([md], { type: 'text/plain' }) })])
      else await navigator.clipboard.writeText(md)
      setNote(what === 'html' ? `Скопировано (${selected.length} новостей). Вставьте в Substack.` : 'Markdown скопирован.')
    } catch (e) { setNote(errText(e)) }
  }

  const names = SECTION_NAME[lang] ?? SECTION_NAME.en
  const tag = LANG_TAG[lang] ?? lang.toUpperCase()
  const ruStale = content?.ru_stale ?? {}
  const showRuIntro = ruAll

  const ruBlock = (text: string | undefined, stale: boolean | undefined, part: 'market_pulse' | 'insight') => showRuIntro && (
    <div className="muted" style={{ fontSize: 14, marginTop: -6 }}>
      <b>RU:</b> {text || '—'} {stale && <Pill tone="warn">перевод устарел</Pill>}
      {stale && !dirty && <button className="btn sm" disabled={act.busy || locked} onClick={() => translate({ digest_id: d.id, part })}>Обновить перевод</button>}
    </div>)

  return (
    <section className="adm-card">
      <div className="row"><h2 style={{ margin: 0 }}>{d.title}</h2><span className="sp" /><Pill tone={DIGEST_TONE[status]}>{status.replace('_', ' ')}</Pill><button className="btn sm" onClick={onClose}>Close</button></div>
      <p className="muted">Создан {when(generatedAt)}. Отметьте новости, которые войдут в выпуск (по умолчанию ничего не отмечено). Галочки и порядок сохраняются сразу, тексты — по кнопке «Сохранить». Проверьте факты по ссылкам перед публикацией.</p>
      {d.error && <div className="err">{d.error}</div>}
      <ErrorLine error={act.error ?? items.error ?? head.error} />
      <div className="row">
        <label className="row" style={{ gap: 6 }}><input type="checkbox" style={{ width: 'auto', minHeight: 0 }} checked={ruAll} onChange={e => { setRuAll(e.target.checked); setRuCard({}) }} /> Показывать русский перевод (только для чтения, в выпуск не попадает)</label>
        <span className="sp" /><b>Отмечено: {selected.length}</b>
      </div>

      <Field label={`Вступление (${tag})`}><textarea rows={4} value={pulse} disabled={locked} onChange={e => setPulse(e.target.value)} /></Field>
      {ruBlock(content?.ru?.market_pulse, ruStale.market_pulse, 'market_pulse')}

      {SECTION_ORDER.map(sec => {
        const list = merged.filter(i => i.section === sec).sort((a, b) => a.position - b.position)
        if (!list.length) return null
        const n = list.filter(i => i.is_selected).length
        return (
          <div key={sec} style={{ display: 'grid', gap: 10 }}>
            <div className="row">
              <h3 style={{ margin: 0 }}>{names[sec] ?? sec}</h3>
              <Pill tone={n ? 'good' : undefined}>выбрано {n} из {PER_SECTION}</Pill>
              {list.length < PER_SECTION && <Pill tone="warn">меньше {PER_SECTION} за неделю ({list.length})</Pill>}
              <span className="sp" />
              <label className="muted" style={{ fontSize: 13 }}>Топ <input type="number" min={1} max={PER_SECTION} value={topN} onChange={e => setTopN(Math.max(1, Math.min(PER_SECTION, Number(e.target.value) || 1)))} style={{ width: 52, minHeight: 0 }} aria-label="Сколько отметить" /></label>
              <button className="btn sm" disabled={act.busy || locked} onClick={() => tickTop(sec)}>Отметить топ-{topN} раздела</button>
            </div>
            {list.map((i, idx) => {
              const ru = showRu(i.id)
              const hasRu = !!i.translation_ru?.headline
              const sources = i.item?.sources?.length ? i.item.sources : (i.source_url ? [{ url: i.source_url, publisher: i.source_name, title: null }] : [])
              const frozen = locked || ru
              return (
                <div key={i.id} className="adm-card" style={{ background: 'var(--soft)', borderLeft: i.is_selected ? '4px solid var(--good, #2e7d32)' : undefined }}>
                  <div className="row">
                    <label className="row" style={{ gap: 6, fontWeight: 600 }}><input type="checkbox" style={{ width: 'auto', minHeight: 0 }} checked={i.is_selected} disabled={locked || act.busy} onChange={e => saveNow(i.id, { is_selected: e.target.checked })} /> Включить в выпуск</label>
                    <Pill>оценка {i.personalization_score ?? '—'}</Pill>
                    <span className="muted" style={{ fontSize: 13 }}>{when(i.item?.publication_date)}</span>
                    <span className="sp" />
                    <button className="btn sm" aria-label="Выше" disabled={locked || act.busy || idx === 0} onClick={() => moveTo(sec, idx, idx - 1)}>↑</button>
                    <button className="btn sm" aria-label="Ниже" disabled={locked || act.busy || idx === list.length - 1} onClick={() => moveTo(sec, idx, idx + 1)}>↓</button>
                    <button className="btn sm" disabled={!hasRu} title={hasRu ? '' : 'Перевода нет'} onClick={() => setRuCard(c => ({ ...c, [i.id]: !ru }))}>{ru ? tag : 'RU'}</button>
                  </div>
                  {i.translation_stale && <div className="row"><Pill tone="warn">перевод устарел</Pill>{!dirty && <button className="btn sm" disabled={act.busy || locked} onClick={() => translate({ digest_item_id: i.id })}>Обновить перевод</button>}</div>}
                  {ru && hasRu ? (
                    <>
                      <p style={{ margin: 0 }}><b>{i.translation_ru?.headline}</b></p>
                      <p style={{ margin: 0 }}>{i.translation_ru?.summary}</p>
                      <p style={{ margin: 0 }}><b>Почему важно:</b> {i.translation_ru?.why_relevant}</p>
                    </>
                  ) : (
                    <>
                      <Field label="Заголовок"><input value={i.headline} disabled={frozen} onChange={e => set(i.id, { headline: e.target.value })} /></Field>
                      <Field label="Краткое содержание"><textarea rows={3} value={i.summary ?? ''} disabled={frozen} onChange={e => set(i.id, { summary: e.target.value })} /></Field>
                      <Field label="Почему важно"><textarea rows={2} value={i.why_relevant ?? ''} disabled={frozen} onChange={e => set(i.id, { why_relevant: e.target.value })} /></Field>
                    </>
                  )}
                  <div style={{ fontSize: 14 }}>
                    {sources.map((s, k) => <span key={s.url}>{k > 0 && ' · '}<a href={https(s.url)} target="_blank" rel="noreferrer">{s.publisher ?? s.title ?? new URL(s.url).hostname.replace(/^www\./, '')}</a></span>)}
                  </div>
                </div>)
            })}
          </div>)
      })}

      <Field label={`Вывод Cobuildy (${tag})`}><textarea rows={3} value={insight} disabled={locked} onChange={e => setInsight(e.target.value)} /></Field>
      {ruBlock(content?.ru?.insight, ruStale.insight, 'insight')}
      <div className="row"><button className="btn" disabled={act.busy || rewriting || locked || !selected.length} title={selected.length ? '' : 'Сначала отметьте новости'} onClick={rewrite}>{rewriting ? 'Переписываю…' : 'Переписать вступление и вывод по отмеченным'}</button></div>

      <details><summary>Предпросмотр текста для Substack (только отмеченные, без русского)</summary><pre style={{ whiteSpace: 'pre-wrap', fontSize: 13 }}>{selected.length ? md : 'Ничего не отмечено.'}</pre></details>
      {note && <p className="muted" role="status">{note}</p>}
      <div className="row">
        <button className="btn pri" disabled={act.busy || !dirty || locked} onClick={save}>Сохранить</button>
        <button className="btn" disabled={dirty || !selected.length} title={!selected.length ? 'Отметьте хотя бы одну новость' : dirty ? 'Сначала сохраните правки' : ''} onClick={() => void copy('html')}>Копировать для Substack</button>
        <button className="btn" disabled={dirty || !selected.length} title={!selected.length ? 'Отметьте хотя бы одну новость' : dirty ? 'Сначала сохраните правки' : ''} onClick={() => void copy('md')}>Copy Markdown</button>
        <span className="sp" />
        {!locked && (status === 'approved'
          ? <button className="btn" disabled={act.busy} onClick={() => setStatus('in_review')}>Back to review</button>
          : <button className="btn" disabled={act.busy || dirty || !selected.length} onClick={() => setStatus('approved')}>Mark as approved</button>)}
      </div>
    </section>
  )
}
