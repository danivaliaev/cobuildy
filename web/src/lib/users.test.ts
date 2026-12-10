import { describe, expect, it } from 'vitest'
import { cameFrom, countUsers, filterUsers, type UserRow } from './users'

const u = (o: Partial<UserRow>): UserRow => ({ id: 'x', created_at: '2026-12-09T17:51:00Z', name: null, email: null, phone: null, role: 'developer', company: null, projects: 0, entry: null, campaign: null, score: null, cta: null, completed: null, ...o })
const rows = [
  u({ id: '1', name: 'Miguel Gisbert', email: 'miguel@example.com', phone: '+34 643 701 138', entry: 'meta', campaign: 'es_site', cta: true }),
  u({ id: '2', name: 'Ana', role: 'investor', email: 'ana@fund.eu' }),
  u({ id: '3', role: 'admin', email: 'boss@cobuildy.com' }),
  u({ id: '4', role: 'pending', email: 'new@example.com' }),
]

describe('users list', () => {
  it('filters by role, with staff covering admin, expert and manager', () => {
    expect(filterUsers(rows, 'developer', '').map(r => r.id)).toEqual(['1'])
    expect(filterUsers(rows, 'staff', '').map(r => r.id)).toEqual(['3'])
    expect(filterUsers(rows, 'pending', '').map(r => r.id)).toEqual(['4'])
    expect(filterUsers(rows, 'all', '')).toHaveLength(4)
  })
  it('searches the name, email, campaign and the digits of a phone number', () => {
    expect(filterUsers(rows, 'all', 'gisbert').map(r => r.id)).toEqual(['1'])
    expect(filterUsers(rows, 'all', 'FUND.eu').map(r => r.id)).toEqual(['2'])
    expect(filterUsers(rows, 'all', 'es_site').map(r => r.id)).toEqual(['1'])
    expect(filterUsers(rows, 'all', '643701').map(r => r.id)).toEqual(['1'])
    expect(filterUsers(rows, 'all', '12')).toHaveLength(0)
  })
  it('counts every filter', () => {
    expect(countUsers(rows)).toEqual({ all: 4, developer: 1, investor: 1, staff: 1, pending: 1 })
  })
  it('says where a person came from', () => {
    const L = { meta: 'Meta page', site: 'Main site' }
    expect(cameFrom({ entry: 'meta', campaign: 'es_site' }, L)).toBe('Meta page · es_site')
    expect(cameFrom({ entry: 'site', campaign: '(none)' }, L)).toBe('Main site')
    expect(cameFrom({ entry: null, campaign: null }, L)).toBe('—')
  })
})
