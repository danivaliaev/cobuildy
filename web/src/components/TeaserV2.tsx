import { useMemo, useRef, useState, type FormEvent } from 'react'
import { supabase, rpc, errText } from '../lib/supabase'
import { ErrorLine, Pill, useAction } from './ui'
import { getLang, useT } from '../i18n'
import type { Project } from '../lib/types'
import type { Fields } from '../lib/profile'
import {
  V2_BLOCKS, V2_KEYS, V2_FIELDS, applies, autoFill, blankV2, completion, nextV2, readyToSubmit, warnings,
  type V2Def, type V2Fields, type V2State,
} from '../lib/teaserV2'
import { confirmSuggestions, suggestFromV1, suggestionKeys, withSuggestions } from '../lib/migrateV1'
import { blockTitle, fieldLabel, fieldQuestion, optionLabel, showAnswer, yesNo } from '../lib/teaserV2Text'

interface Update { key: string; status: 'filled' | 'partial' | 'unknown'; display?: string; amount?: number | null; value?: unknown }
interface Msg { r: 'a' | 'u'; t: string }

const NUMERIC = ['money', 'int', 'number', 'percent']
const typed = (d: V2Def): boolean => d.type !== 'list' && d.type !== 'object'

/** Turns what the agent returned into the stored shape. Enum values and months are kept as codes; numbers go in `n`. */
export function fromUpdate(d: V2Def, u: Update): V2State {
  if (u.status === 'unknown') return { st: 'unknown', v: '', n: null, src: 'chat' }
  const base = { st: u.status, n: null as number | null, src: 'chat' as const }
  if (NUMERIC.includes(d.type)) return { ...base, v: u.display || String(u.amount ?? ''), n: u.amount ?? null }
  if (d.type === 'bool') return { ...base, v: u.value === true ? 'yes' : 'no', d: u.value === true }
  if (d.type === 'enum' || d.type === 'month') return { ...base, v: String(u.value ?? u.display ?? ''), d: u.value }
  return { ...base, v: u.display ?? '', d: u.value }
}

export function TeaserV2({ project, onChanged }: { project: Project; onChanged: () => void | Promise<void> }) {
  const t0 = useT()
  const v1 = ((project.profile as { fields?: Fields } | null)?.fields ?? {}) as Fields
  const initial = useMemo(() => {
    const saved = (project.teaser_v2?.fields ?? {}) as V2Fields
    const base = Object.keys(saved).length ? saved : withSuggestions({}, suggestFromV1(v1, project))
    return autoFill(base)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const [f, setF] = useState<V2Fields>(initial)
  const [cur, setCur] = useState<string | null>(() => nextV2(initial))
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [edit, setEdit] = useState<string | null>(null)
  const live = useRef(f)
  live.current = f

  const review = project.status === 'teaser_review'
  const confirmed = review && !!project.v2_confirmed_at
  const editable = project.status === 'draft' || (review && !confirmed)
  const done = completion(f)
  const ready = readyToSubmit(f)
  const warn = warnings(f)
  const pending = suggestionKeys(f)
  const curDef = cur ? V2_KEYS[cur] : undefined

  const persist = async (next: V2Fields) => { setF(next); live.current = next; await rpc('save_teaser_v2', { p_project: project.id, p_fields: next }) }
  const setOne = async (key: string, s: V2State) => {
    const next = autoFill({ ...live.current, [key]: s })
    await persist(next)
    setCur(nextV2(next))
  }
  const say = (r: Msg['r'], t: string) => setMsgs(a => [...a, { r, t }])

  const send = async (e?: FormEvent) => {
    e?.preventDefault()
    const t = text.trim()
    if (!t || busy || !editable) return
    setText(''); say('u', t); setBusy(true); setError(null)
    try {
      await persist(live.current) // the agent reads the saved answers
      const { data, error: err } = await supabase.functions.invoke('agent-chat', { body: { project_id: project.id, text: t, current_key: cur, lang: getLang(), schema: 2 } })
      if (err) throw err
      const out = data as { reply?: string; updates?: Update[]; error?: string }
      if (out.error) throw new Error(out.error)
      let next = { ...live.current }
      for (const u of out.updates ?? []) { const d = V2_KEYS[u.key]; if (d) next[u.key] = fromUpdate(d, u) }
      next = autoFill(next)
      await persist(next)
      setCur(nextV2(next))
      say('a', out.reply ?? '')
    } catch (er) { setError(errText(er)) } finally { setBusy(false) }
  }

  const submit = useAction(async () => { await onChanged() })
  const sendForReview = () => void submit.run(async () => { await persist(live.current); await rpc('submit_teaser_v2', { p_project: project.id }) })
  const confirmFormat = () => void submit.run(async () => { await persist(live.current); await rpc('confirm_teaser_v2', { p_project: project.id }) })

  const chip = (label: string, s: V2State) => <button key={label} type="button" className="btn sm" disabled={busy || !editable} onClick={() => void setOne(curDef!.key, s)}>{label}</button>
  const chips = curDef && (curDef.type === 'enum'
    ? (curDef.options ?? []).map(o => chip(optionLabel(o), { st: 'filled', v: o, n: null, d: o, src: 'form' }))
    : curDef.type === 'bool'
      ? [true, false].map(b => chip(yesNo(b), { st: 'filled', v: b ? 'yes' : 'no', n: null, d: b, src: 'form' }))
      : [])

  return (
    <>
      <div className="card soft">
        <div className="row"><b>{t0('Teaser details', 'Datos del teaser')}</b><Pill tone={ready.ok ? 'good' : 'plan'}>{done.pct}%</Pill><span className="sp" />
          <span className="muted">{t0(`${done.done} of ${done.total} required answers`, `${done.done} de ${done.total} respuestas obligatorias`, `${done.done} de ${done.total} respostas obrigatórias`)}</span></div>
        {review && !confirmed && <p className="muted">{t0('Your teaser is in review. To continue, check the answers below in the new format and confirm them. Nothing you entered before was removed.', 'Tu teaser está en revisión. Para continuar, revisa las respuestas de abajo en el nuevo formato y confírmalas. No se ha eliminado nada de lo que introdujiste.')}</p>}
        {confirmed && <p className="muted">{t0('Confirmed. Cobuildy will review it.', 'Confirmado. Cobuildy lo revisará.')}</p>}
        {pending.length > 0 && editable && (
          <div className="row"><span>{t0(`We moved ${pending.length} answers from your earlier profile. Please check them.`, `Hemos pasado ${pending.length} respuestas de tu perfil anterior. Revísalas, por favor.`, `Passámos ${pending.length} respostas do seu perfil anterior. Reveja-as, por favor.`)}</span><span className="sp" />
            <button className="btn sm pri" type="button" disabled={busy} onClick={() => void persist(confirmSuggestions(live.current)).then(() => setCur(nextV2(live.current)))}>{t0('Confirm all', 'Confirmar todo')}</button></div>)}
        {warn.map(w => <div className="muted" key={w.key + w.message}>⚠ {w.message}</div>)}
      </div>

      {editable && (
        <div className="card">
          {curDef ? (
            <>
              <span className="mono">{blockTitle(curDef.block)}</span>
              <h3>{fieldQuestion(curDef)}</h3>
              <div className="row">{chips}
                <button type="button" className="btn sm" disabled={busy} onClick={() => void setOne(curDef.key, { st: 'unknown', v: '', n: null, src: 'form' })}>{t0('I don’t have this yet', 'Aún no lo tengo')}</button></div>
            </>) : <h3>{t0('All required questions are answered.', 'Todas las preguntas obligatorias están respondidas.')}</h3>}
          {msgs.slice(-4).map((m, i) => <div key={i} className={m.r === 'a' ? 'q a' : 'q'}>{m.t}</div>)}
          <form className="row" onSubmit={e => void send(e)}>
            <input className="sp" value={text} disabled={busy} placeholder={t0('Write in your own words', 'Escribe con tus palabras')} onChange={e => setText(e.target.value)} />
            <button className="btn pri" type="submit" disabled={busy || !text.trim()}>{t0('Send', 'Enviar')}</button>
          </form>
          <ErrorLine error={error} />
        </div>)}

      {V2_BLOCKS.map(b => {
        const defs = V2_FIELDS.filter(d => d.block === b.id && !d.auto && applies(d, f))
        if (!defs.length) return null
        return (
          <div className="card soft" key={b.id}>
            <b>{blockTitle(b.id)}</b>
            {defs.map(d => {
              const s = f[d.key] ?? blankV2()
              const suggested = s.src === 'migrated' && s.st === 'partial'
              return (
                <div className="row" key={d.key}>
                  <span>{fieldLabel(d)}{d.required ? ' *' : ''}</span><span className="sp" />
                  {edit === d.key ? <Editor d={d} s={s} onSave={async n => { setEdit(null); await setOne(d.key, n) }} onCancel={() => setEdit(null)} />
                    : <>
                      <span className={s.st === 'empty' ? 'muted' : ''}>{showAnswer(d, s) || '—'}</span>
                      {suggested && <Pill tone="plan">{t0('check', 'revisar')}</Pill>}
                      {editable && (typed(d) ? <button className="linkbtn" type="button" onClick={() => setEdit(d.key)}>{t0('Edit', 'Editar')}</button>
                        : <button className="linkbtn" type="button" onClick={() => setCur(d.key)}>{t0('Answer in chat', 'Responder en el chat')}</button>)}
                    </>}
                </div>)
            })}
          </div>)
      })}

      {editable && (
        <div className="card">
          {!ready.ok && <p className="muted">{t0(`Still needed for the teaser: ${ready.missing.slice(0, 5).map(fieldLabel).join(', ')}${ready.missing.length > 5 ? '…' : ''}`, `Aún falta para el teaser: ${ready.missing.slice(0, 5).map(fieldLabel).join(', ')}${ready.missing.length > 5 ? '…' : ''}`, `Ainda falta para o teaser: ${ready.missing.slice(0, 5).map(fieldLabel).join(', ')}${ready.missing.length > 5 ? '…' : ''}`)}</p>}
          <div className="row">
            {project.status === 'draft'
              ? <button className="btn pri" type="button" disabled={!ready.ok || submit.busy} onClick={sendForReview}>{t0('Send teaser for review', 'Enviar el teaser a revisión')}</button>
              : <button className="btn pri" type="button" disabled={!ready.ok || submit.busy} onClick={confirmFormat}>{t0('Confirm in the new format', 'Confirmar en el nuevo formato')}</button>}
          </div>
          <ErrorLine error={submit.error} />
        </div>)}
    </>
  )
}

function Editor({ d, s, onSave, onCancel }: { d: V2Def; s: V2State; onSave: (n: V2State) => Promise<void>; onCancel: () => void }) {
  const t0 = useT()
  const [v, setV] = useState(s.st === 'filled' || s.st === 'partial' ? (NUMERIC.includes(d.type) ? String(s.n ?? '') : s.v) : '')
  const save = () => {
    if (d.type === 'enum') return onSave({ st: 'filled', v, n: null, d: v, src: 'edit' })
    if (d.type === 'bool') return onSave({ st: 'filled', v, n: null, d: v === 'yes', src: 'edit' })
    if (NUMERIC.includes(d.type)) { const n = Number(v.replace(/[\s,]/g, '')); return Number.isFinite(n) && v.trim() ? onSave({ st: 'filled', v: String(n), n, src: 'edit' }) : onCancel() }
    return v.trim() ? onSave({ st: 'filled', v: v.trim(), n: null, d: v.trim(), src: 'edit' }) : onCancel()
  }
  return (
    <>
      {d.type === 'enum' ? <select value={v} onChange={e => setV(e.target.value)}><option value="">—</option>{(d.options ?? []).map(o => <option key={o} value={o}>{optionLabel(o)}</option>)}</select>
        : d.type === 'bool' ? <select value={v} onChange={e => setV(e.target.value)}><option value="">—</option><option value="yes">{yesNo(true)}</option><option value="no">{yesNo(false)}</option></select>
          : <input type={d.type === 'month' ? 'month' : NUMERIC.includes(d.type) ? 'number' : 'text'} value={v} onChange={e => setV(e.target.value)} />}
      <button className="btn sm pri" type="button" disabled={!v.trim()} onClick={() => void save()}>{t0('Save', 'Guardar')}</button>
      <button className="btn sm" type="button" onClick={onCancel}>{t0('Cancel', 'Cancelar')}</button>
    </>
  )
}
