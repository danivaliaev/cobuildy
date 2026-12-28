import text from '../i18n/fields.v2.json'
import { getLang } from '../i18n'
import { V2_BLOCKS, type V2Def, type V2State } from './teaserV2'

type Pack = { blocks?: Record<string, string>; fields?: Record<string, { label: string; question: string }>; options: Record<string, string> }
const T = text as unknown as Record<'en' | 'es' | 'pt', Pack>
const EN_OPTIONS: Record<string, string> = { ES: 'Spain', PT: 'Portugal', eco: 'ECO', drive_by: 'Drive-by', mortgage_1st: '1st mortgage', mortgage_2nd: '2nd mortgage', asset_as_built: 'Asset as built' }

export const optionLabel = (code: string): string => {
  const l = getLang()
  return (l === 'en' ? EN_OPTIONS[code] ?? T.en.options[code] : T[l].options[code]) ?? code
}
export const fieldLabel = (d: V2Def) => (getLang() === 'en' ? d.label : T[getLang()].fields?.[d.key]?.label ?? d.label)
export const fieldQuestion = (d: V2Def) => (getLang() === 'en' ? d.question : T[getLang()].fields?.[d.key]?.question ?? d.question)
export const blockTitle = (id: string) => (getLang() === 'en' ? V2_BLOCKS.find(b => b.id === id)?.title : T[getLang()].blocks?.[id]) ?? id

const yes = () => ({ en: 'Yes', es: 'Sí', pt: 'Sim' })[getLang()]
const no = () => 'No'
export const yesNo = (v: boolean) => (v ? yes() : no())

/** What a stored answer looks like on screen. */
export function showAnswer(d: V2Def, s: V2State | undefined): string {
  if (!s || s.st === 'empty') return ''
  if (s.st === 'unknown') return ({ en: 'Not yet', es: 'Aún no', pt: 'Ainda não' })[getLang()]
  if (d.type === 'enum') return optionLabel(s.v)
  if (d.type === 'bool') return yesNo(s.d === true || s.v === 'yes')
  if ((d.type === 'money') && s.n != null) return `€${s.n.toLocaleString(getLang() === 'en' ? 'en-GB' : getLang() === 'es' ? 'es-ES' : 'pt-PT')}`
  return s.v
}
