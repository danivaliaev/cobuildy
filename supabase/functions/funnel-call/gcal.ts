// Google Calendar for Pedro's calendar, through his own OAuth refresh token. Without the three secrets everything still works,
// but nothing is read from or written to Google (bookings live only in the database and are marked synced = false).
import type { Span } from './calc.ts'

const ID = Deno.env.get('GOOGLE_CLIENT_ID'), SECRET = Deno.env.get('GOOGLE_CLIENT_SECRET'), REFRESH = Deno.env.get('GOOGLE_REFRESH_TOKEN')
const CAL = encodeURIComponent(Deno.env.get('GOOGLE_CALENDAR_ID') ?? 'primary')
export const connected = Boolean(ID && SECRET && REFRESH)

let cached: { token: string; exp: number } | null = null
async function token(): Promise<string> {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: ID!, client_secret: SECRET!, refresh_token: REFRESH!, grant_type: 'refresh_token' }),
    signal: AbortSignal.timeout(10_000),
  })
  const j = await r.json()
  if (!r.ok || !j.access_token) throw new Error(`google token: ${j.error ?? r.status}`)
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in ?? 3000) * 1000 }
  return cached.token
}
const auth = async () => ({ authorization: `Bearer ${await token()}`, 'content-type': 'application/json' })

/** Busy time on Pedro's calendar between two instants. */
export async function busy(fromMs: number, toMs: number): Promise<Span[]> {
  if (!connected) return []
  const r = await fetch('https://www.googleapis.com/calendar/v3/freeBusy', {
    method: 'POST', headers: await auth(), signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({ timeMin: new Date(fromMs).toISOString(), timeMax: new Date(toMs).toISOString(), items: [{ id: decodeURIComponent(CAL) }] }),
  })
  const j = await r.json()
  if (!r.ok) throw new Error(`google freebusy ${r.status}`)
  const list = j.calendars?.[decodeURIComponent(CAL)]?.busy ?? []
  return list.map((b: { start: string; end: string }) => ({ start: Date.parse(b.start), end: Date.parse(b.end) }))
}

export async function createEvent(e: { startMs: number; endMs: number; summary: string; description: string; attendee: string; requestId: string }): Promise<{ id: string; meet: string | null }> {
  const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${CAL}/events?conferenceDataVersion=1&sendUpdates=all`, {
    method: 'POST', headers: await auth(), signal: AbortSignal.timeout(15_000),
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

export async function deleteEvent(id: string): Promise<void> {
  if (!connected) return
  await fetch(`https://www.googleapis.com/calendar/v3/calendars/${CAL}/events/${encodeURIComponent(id)}?sendUpdates=all`, { method: 'DELETE', headers: await auth(), signal: AbortSignal.timeout(10_000) })
}
