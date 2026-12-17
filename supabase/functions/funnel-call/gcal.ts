// Google Calendar for a host's calendar, through their own OAuth refresh token. A host without a token still works,
// but nothing is read from or written to Google (bookings live only in the database and are marked synced = false).
// Pedro: GOOGLE_REFRESH_TOKEN (+ optional GOOGLE_CALENDAR_ID). João: GOOGLE_REFRESH_TOKEN_JOAO (+ optional GOOGLE_CALENDAR_ID_JOAO). Gonzalo: GOOGLE_REFRESH_TOKEN_GONZALO (+ optional GOOGLE_CALENDAR_ID_GONZALO).
import type { Span } from './calc.ts'

export type HostId = 'pedro' | 'joao' | 'gonzalo'
const ID = Deno.env.get('GOOGLE_CLIENT_ID'), SECRET = Deno.env.get('GOOGLE_CLIENT_SECRET')
export const HOSTS: Record<HostId, { name: string; refresh?: string; cal: string }> = {
  pedro: { name: Deno.env.get('PEDRO_NAME') ?? 'Pedro', refresh: Deno.env.get('GOOGLE_REFRESH_TOKEN'), cal: Deno.env.get('GOOGLE_CALENDAR_ID') ?? 'primary' },
  joao: { name: Deno.env.get('JOAO_NAME') ?? 'João', refresh: Deno.env.get('GOOGLE_REFRESH_TOKEN_JOAO'), cal: Deno.env.get('GOOGLE_CALENDAR_ID_JOAO') ?? 'primary' },
  gonzalo: { name: Deno.env.get('GONZALO_NAME') ?? 'Gonzalo', refresh: Deno.env.get('GOOGLE_REFRESH_TOKEN_GONZALO'), cal: Deno.env.get('GOOGLE_CALENDAR_ID_GONZALO') ?? 'primary' },
}
/** Portuguese-speaking leads talk to João, everyone else to Pedro. Spanish-speaking leads are shared between Pedro and Gonzalo: see ES_POOL and the server's hostOf. */
export const hostFor = (lang: string): HostId => (lang === 'pt' ? 'joao' : 'pedro')
export const ES_POOL: HostId[] = ['pedro', 'gonzalo']
export const connected = (h: HostId) => Boolean(ID && SECRET && HOSTS[h].refresh)

const cached: Partial<Record<HostId, { token: string; exp: number }>> = {}
async function token(h: HostId): Promise<string> {
  const c = cached[h]
  if (c && c.exp > Date.now() + 60_000) return c.token
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: ID!, client_secret: SECRET!, refresh_token: HOSTS[h].refresh!, grant_type: 'refresh_token' }),
    signal: AbortSignal.timeout(10_000),
  })
  const j = await r.json()
  if (!r.ok || !j.access_token) throw new Error(`google token: ${j.error ?? r.status}`)
  cached[h] = { token: j.access_token, exp: Date.now() + (j.expires_in ?? 3000) * 1000 }
  return j.access_token as string
}
const auth = async (h: HostId) => ({ authorization: `Bearer ${await token(h)}`, 'content-type': 'application/json' })

/** Busy time on Pedro's calendar between two instants. */
export async function busy(h: HostId, fromMs: number, toMs: number): Promise<Span[]> {
  if (!connected(h)) return []
  const calId = HOSTS[h].cal
  const r = await fetch('https://www.googleapis.com/calendar/v3/freeBusy', {
    method: 'POST', headers: await auth(h), signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({ timeMin: new Date(fromMs).toISOString(), timeMax: new Date(toMs).toISOString(), items: [{ id: calId }] }),
  })
  const j = await r.json()
  if (!r.ok) throw new Error(`google freebusy ${r.status}`)
  const list = j.calendars?.[calId]?.busy ?? []
  return list.map((b: { start: string; end: string }) => ({ start: Date.parse(b.start), end: Date.parse(b.end) }))
}

export async function createEvent(h: HostId, e: { startMs: number; endMs: number; summary: string; description: string; attendee: string; requestId: string }): Promise<{ id: string; meet: string | null }> {
  const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(HOSTS[h].cal)}/events?conferenceDataVersion=1&sendUpdates=all`, {
    method: 'POST', headers: await auth(h), signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({
      summary: e.summary, description: e.description,
      start: { dateTime: new Date(e.startMs).toISOString() }, end: { dateTime: new Date(e.endMs).toISOString() },
      attendees: [{ email: e.attendee }],
      conferenceData: { createRequest: { requestId: e.requestId, conferenceSolutionKey: { type: 'hangoutsMeet' } } },
      reminders: { useDefault: true },
    }),
  })
  const j = await r.json()
  if (!r.ok) throw new Error(`google event ${r.status}: ${j.error?.message ?? ''}`)
  return { id: j.id, meet: j.hangoutLink ?? j.conferenceData?.entryPoints?.find((p: { entryPointType: string }) => p.entryPointType === 'video')?.uri ?? null }
}

export async function deleteEvent(h: HostId, id: string): Promise<void> {
  if (!connected(h)) return
  await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(HOSTS[h].cal)}/events/${encodeURIComponent(id)}?sendUpdates=all`, { method: 'DELETE', headers: await auth(h), signal: AbortSignal.timeout(10_000) })
}
