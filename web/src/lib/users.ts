/** Staff view of everyone who has an account (admin_users). */
export interface UserRow {
  id: string
  created_at: string
  name: string | null
  email: string | null
  phone: string | null
  role: 'admin' | 'expert' | 'manager' | 'developer' | 'investor' | 'pending' | 'unconfirmed'
  company: string | null
  projects: number
  entry: string | null
  campaign: string | null
  score: number | null
  cta: boolean | null
  completed: boolean | null
  /** The funnel session behind the phone and answers; opens the lead card. */
  session_id: string | null
  /** The phone and name come from a funnel session matched by time and first name, not from a saved link. */
  guessed: boolean | null
}

export type UserFilter = 'all' | 'developer' | 'investor' | 'staff' | 'pending' | 'unconfirmed'

export const USER_FILTERS: Array<[UserFilter, string]> = [['all', 'Everyone'], ['developer', 'Developers'], ['investor', 'Investors'], ['staff', 'Staff'], ['unconfirmed', 'Link not opened'], ['pending', 'Onboarding not finished']]

const inFilter = (r: UserRow, f: UserFilter) =>
  f === 'all' ? true : f === 'staff' ? r.role === 'admin' || r.role === 'expert' || r.role === 'manager' : r.role === f

/** Filters by role and by a search that matches the name, email, phone digits, company or campaign. */
export function filterUsers(rows: UserRow[], filter: UserFilter, query: string): UserRow[] {
  const q = query.trim().toLowerCase()
  const digits = q.replace(/\D/g, '')
  return rows.filter(r => {
    if (!inFilter(r, filter)) return false
    if (!q) return true
    const text = [r.name, r.email, r.company, r.campaign].some(v => (v ?? '').toLowerCase().includes(q))
    return text || (digits.length >= 3 && (r.phone ?? '').replace(/\D/g, '').includes(digits))
  })
}

export function countUsers(rows: UserRow[]): Record<UserFilter, number> {
  return { all: rows.length, developer: 0, investor: 0, staff: 0, pending: 0, unconfirmed: 0, ...Object.fromEntries((['developer', 'investor', 'staff', 'pending', 'unconfirmed'] as const).map(f => [f, rows.filter(r => inFilter(r, f)).length])) } as Record<UserFilter, number>
}

/** Where the person came from, in one short line: "Meta page · es_site", or a dash for accounts that did not start in the funnel. */
export function cameFrom(r: Pick<UserRow, 'entry' | 'campaign'>, entryLabel: Record<string, string>): string {
  if (!r.entry) return '—'
  return [entryLabel[r.entry] ?? r.entry, r.campaign && r.campaign !== '(none)' ? r.campaign : null].filter(Boolean).join(' · ')
}

/** What the Role column says. A login without a profile is described by how far the person got. */
export const roleLabel = (r: UserRow['role']): string => (r === 'unconfirmed' ? 'link not opened' : r === 'pending' ? 'onboarding not finished' : r)

/** Where the project count of a user leads: the project itself when there is one, otherwise the list filtered to that developer. */
export function projectsLink(userId: string, projectIds: string[]): string {
  const q = new URLSearchParams({ owner: userId })
  if (projectIds.length === 1) q.set('open', projectIds[0])
  return `/admin/projects?${q.toString()}`
}
