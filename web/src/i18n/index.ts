import { useSyncExternalStore } from 'react'
import ptDict from './pt.json'

/** Portuguese is a table next to the code, keyed by the English text; a missing entry shows the English. */
const PT = ptDict as Record<string, string>
export const ptOf = (en: string): string => PT[en] ?? en

/** The interface language. English is the default; Spanish and Portuguese are chosen by the /es/ or /pt/ address, ?lang=, a saved choice or the browser. */
export type Lang = 'en' | 'es' | 'pt'
export const LANGS: Lang[] = ['en', 'es', 'pt']
const KEY = 'cb.lang'

const isLang = (v: unknown): v is Lang => v === 'en' || v === 'es' || v === 'pt'

/** Which language an address asks for: /es/..., /pt/... or ?lang=. */
export function langOfUrl(pathname: string, search: string): Lang | null {
  if (/^\/es(\/|$)/.test(pathname)) return 'es'
  if (/^\/pt(\/|$)/.test(pathname)) return 'pt'
  const q = new URLSearchParams(search).get('lang')
  return isLang(q) ? q : null
}

export function detectLang(): Lang {
  try {
    const u = langOfUrl(window.location.pathname, window.location.search)
    if (u) return u
    const saved = localStorage.getItem(KEY)
    if (isLang(saved)) return saved
    const nav = (navigator.languages?.[0] ?? navigator.language ?? 'en').toLowerCase()
    return nav.startsWith('es') ? 'es' : nav.startsWith('pt') ? 'pt' : 'en'
  } catch { return 'en' }
}

let current: Lang = typeof window === 'undefined' ? 'en' : detectLang()
const subs = new Set<() => void>()
export const getLang = (): Lang => current

/** Remembers the choice, so the sign-in and the platform that follow a Spanish ad stay in Spanish. */
export function setLang(l: Lang): void {
  if (l === current) return
  current = l
  try { localStorage.setItem(KEY, l) } catch { /* private mode: the choice lasts for this page only */ }
  try { document.documentElement.lang = l } catch { /* ignore */ }
  subs.forEach(f => f())
}
/** Saves the language the address asked for, without notifying (used once at start). */
export function rememberUrlLang(): void {
  const u = langOfUrl(window.location.pathname, window.location.search)
  if (u) { try { localStorage.setItem(KEY, u) } catch { /* ignore */ } }
  try { document.documentElement.lang = current } catch { /* ignore */ }
}

export function useLang(): Lang {
  return useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, getLang, () => 'en' as Lang)
}

/** The same address in the other language, for the switch in the page header. */
export function otherLangHref(to: Lang, pathname = window.location.pathname, search = window.location.search): string {
  const bare = pathname.replace(/^\/(es|pt)(?=\/|$)/, '') || '/'
  const path = to === 'en' ? bare : `/${to}${bare === '/' ? '' : bare}`
  const q = new URLSearchParams(search); q.delete('lang')
  const s = q.toString()
  return `${path}${s ? `?${s}` : ''}`
}

/** `{n}` placeholders in a string. */
export const fill = (s: string, v: Record<string, string | number>): string => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ''))

/** Picks the English or Spanish text next to each other in the code: `t('Save', 'Guardar')`. Portuguese comes from the table by the English text, or from a third argument. Re-renders when the language changes. */
export function useT(): (en: string, es: string, pt?: string) => string {
  const l = useLang()
  return (en, es, pt) => (l === 'es' ? es : l === 'pt' ? pt ?? ptOf(en) : en)
}
/** For code outside components (it does not re-render by itself). */
export const tr = (en: string, es: string, pt?: string): string => (current === 'es' ? es : current === 'pt' ? pt ?? ptOf(en) : en)

/** Text that has a Spanish literal in the code and a Portuguese entry in the table: `lx('Draft', 'Borrador')`. */
export const lx = (en: string, es?: string): string => (current === 'es' ? es ?? en : current === 'pt' ? ptOf(en) : en)

/** The privacy policy in each language. */
export const privacyHref = (l: Lang): string => (l === 'en' ? '/privacy' : `/${l}/privacy`)

/** A label map that answers in the current language. The keys and codes stay English; only the text changes. The app is remounted when the language changes, so plain lookups are enough. */
export function pick<T extends Record<string, string>>(en: T, es: Partial<Record<keyof T, string>>, pt?: Partial<Record<keyof T, string>>): T {
  return new Proxy(en, { get: (t, k: string) => (current === 'es' && es[k as keyof T] !== undefined ? es[k as keyof T] : current === 'pt' ? (pt?.[k as keyof T] ?? (typeof t[k as keyof T] === 'string' ? ptOf(t[k as keyof T]) : t[k as keyof T])) : t[k as keyof T]) as string })
}
