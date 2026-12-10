/** Staff view of everyone who has an account (admin_users). */
export interface UserRow {
  id: string
  created_at: string
  name: string | null
  email: string | null
  phone: string | null
  role: 'admin' | 'expert' | 'manager' | 'developer' | 'investor' | 'pending'
  company: string | null
  projects: number
  entry: string | null
  campaign: string | null
  score: number | null
  cta: boolean | null
  completed: boolean | null
}

export type UserFilter = 'all' | 'developer' | 'investor' | 'staff' | 'pending'

export const USER_FILTERS: Array<[UserFilter, string]> = [['all', 'Everyone'], ['developer', 'Developers'], ['investor', 'Investors'], ['staff', 'Staff'], ['pending', 'Not onboarded']]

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
  return { all: rows.length, developer: 0, investor: 0, staff: 0, pending: 0, ...Object.fromEntries((['developer', 'investor', 'staff', 'pending'] as const).map(f => [f, rows.filter(r => inFilter(r, f)).length])) } as Record<UserFilter, number>
}

/** Where the person came from, in one short line: "Meta page · es_site", or a dash for accounts that did not start in the funnel. */
export function cameFrom(r: Pick<UserRow, 'entry' | 'campaign'>, entryLabel: Record<string, string>): string {
  if (!r.entry) return '—'
  return [entryLabel[r.entry] ?? r.entry, r.campaign && r.campaign !== '(none)' ? r.campaign : null].filter(Boolean).join(' · ')
}
