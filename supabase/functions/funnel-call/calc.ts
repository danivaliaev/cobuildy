// Pure logic for /meta-test: the readiness score (same numbers as web/src/lib/funnel.ts) and the call slots. No Deno APIs here, so vitest can import it.

export interface Answers { strategy?: string; geo?: string; city?: string; stage?: string; gdv?: number; ask?: number; equity?: number; permit?: string }

const STAGE_PTS: Record<string, Record<string, number>> = {
  land: { identified: 5, reserved: 12, purchased: 19, licensed: 25 },
  wip: { started: 18, partial: 22, near: 25 },
  refurb: { identified: 5, acquired: 14, started: 20, done: 25 },
}
const PERMIT_PTS: Record<string, number> = { granted: 25, submitted: 17, process: 10, none: 3, notreq: 25 }
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)

export function numbers(a: Answers) {
  const ask = num(a.ask), eq = num(a.equity), gdv = num(a.gdv)
  if (ask == null || eq == null || gdv == null || ask + eq <= 0) return null
  const cost = ask + eq
  return { gdv, ask, equity: eq, cost, ltc: ask / cost, margin: (gdv - cost) / cost, equityShare: eq / cost, gdvCover: gdv / ask }
}

export function score(a: Answers) {
  const n = numbers(a)
  if (!n || !a.strategy) return null
  const stage = STAGE_PTS[a.strategy]?.[a.stage ?? ''] ?? 0
  const permits = PERMIT_PTS[a.permit ?? ''] ?? 0
  const equity = Math.round(25 * Math.min(1, Math.max(0, n.equityShare) / 0.3))
  const margin = Math.round(25 * Math.min(1, Math.max(0, n.margin) / 0.2))
  const raw = stage + permits + equity + margin
  // We do not raise less than the minimum ask, so such a project cannot score above BELOW_MIN_ASK_CAP.
  const total = n.ask < QUALIFIED_MIN_ASK ? Math.min(raw, BELOW_MIN_ASK_CAP) : raw
  return { total, parts: { stage, permits, equity, margin }, n }
}
export const BELOW_MIN_ASK_CAP = 40

// ---------- time zones ----------
function parts(ms: number, tz: string) {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
  const o: Record<string, number> = {}
  for (const p of f.formatToParts(new Date(ms))) if (p.type !== 'literal') o[p.type] = Number(p.value)
  return o as { year: number; month: number; day: number; hour: number; minute: number; second: number }
}
const offsetMs = (ms: number, tz: string) => { const p = parts(ms, tz); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000 }
/** The instant when a wall clock reads y-m-d h:mi in the zone. */
export function zonedToUtc(y: number, m: number, d: number, h: number, mi: number, tz: string): number {
  const guess = Date.UTC(y, m - 1, d, h, mi)
  let t = guess - offsetMs(guess, tz)
  t = guess - offsetMs(t, tz)
  return t
}
export const localDay = (ms: number, tz: string) => { const p = parts(ms, tz); return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}` }

// ---------- slots ----------
export interface Config { tz: string; weekdays: number[]; day_start: string; day_end: string; duration_min: number; buffer_min: number; min_notice_hours: number; horizon_days: number; max_per_day: number
  /** A host's own weekly hours: ISO weekday (1-7) -> [start, end] ranges. When present they replace weekdays/day_start/day_end. */
  windows?: Record<string, [string, string][]> }
export interface Span { start: number; end: number }
const hm = (s: string) => { const [h, m] = s.split(':').map(Number); return h * 60 + (m || 0) }

/** Start times (epoch ms) that are free: inside working hours, far enough ahead, not overlapping busy time or a booking, and under the daily limit.
 *  `booked` maps a local day (YYYY-MM-DD) to the calls already confirmed that day. */
export function freeSlots(cfg: Config, nowMs: number, busy: Span[], booked: Record<string, number> = {}): number[] {
  const out: number[] = []
  const dur = cfg.duration_min * 60000, buf = cfg.buffer_min * 60000
  const first = nowMs + cfg.min_notice_hours * 3600000
  const today = parts(nowMs, cfg.tz)
  for (let off = 0; off <= cfg.horizon_days; off++) {
    const dt = new Date(Date.UTC(today.year, today.month - 1, today.day + off))
    const wd = dt.getUTCDay() === 0 ? 7 : dt.getUTCDay()
    const ranges: [string, string][] = cfg.windows ? (cfg.windows[String(wd)] ?? []) : cfg.weekdays.includes(wd) ? [[cfg.day_start, cfg.day_end]] : []
    if (!ranges.length) continue
    const y = dt.getUTCFullYear(), m = dt.getUTCMonth() + 1, d = dt.getUTCDate()
    const dayKey = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    let room = cfg.max_per_day - (booked[dayKey] ?? 0)
    for (const [from, to] of ranges) {
      for (let min = hm(from); min + cfg.duration_min <= hm(to) && room > 0; min += cfg.duration_min + cfg.buffer_min) {
        const s = zonedToUtc(y, m, d, Math.floor(min / 60), min % 60, cfg.tz)
        if (s < first || localDay(s, cfg.tz) !== dayKey) continue
        const e = s + dur
        if (busy.some(b => s < b.end + buf && e > b.start - buf)) continue
        out.push(s)
        room--
      }
    }
  }
  return out
}

export const QUALIFIED_MIN_ASK = 500_000
export const QUALIFIED_MIN_EQUITY = 0.2
export const isQualified = (a: Answers) => { const n = numbers(a); return !!n && n.ask >= QUALIFIED_MIN_ASK && n.equityShare >= QUALIFIED_MIN_EQUITY }
