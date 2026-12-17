import { describe, expect, it } from 'vitest'
import { TEMPLATES } from '../../../supabase/functions/send-email/templates'

describe('lead_booking', () => {
  const d = { name: 'Osvaldo Victor Lopes', startsAt: '2026-12-18T12:00:00.000Z', tz: 'Europe/Lisbon', durationMin: 20, hostName: 'João Loureiro', meet: 'https://meet.google.com/xpa-mstv-byp' }
  it('tells a Portuguese lead when, with whom and where, in his time zone', () => {
    const m = TEMPLATES.lead_booking('pt', d)
    expect(m.subject).toContain('A sua chamada com a Cobuildy'); expect(m.subject).toContain('12:00')
    expect(m.text).toContain('Olá Osvaldo'); expect(m.text).toContain('João Loureiro'); expect(m.text).toContain('20 minutos'); expect(m.html).toContain('https://meet.google.com/xpa-mstv-byp')
  })
  it('works without a Meet link and escapes the name', () => {
    const m = TEMPLATES.lead_booking('es', { ...d, name: '<b>x</b>', meet: '' })
    expect(m.html).not.toContain('<b>x</b>'); expect(m.html).not.toContain('Entrar en la videollamada')
  })
  it('refuses a non-https link', () => { expect(TEMPLATES.lead_booking('en', { ...d, meet: 'javascript:alert(1)' }).html).not.toContain('javascript:') })
})

describe('host_callback', () => {
  it('tells the host who to call, in each language', () => {
    for (const lang of ['es', 'pt', 'en'] as const) {
      const r = TEMPLATES.host_callback(lang, { name: 'Ana <b>', phone: '+34 600 111 222', email: 'ana@x.com', summary: 'Score 70/100', leadUrl: 'https://cobuildy.com/admin' })
      expect(r.subject).toContain('Ana')
      expect(r.html).toContain('+34 600 111 222')
      expect(r.html).not.toContain('<b>')
      expect(r.text).toContain('ana@x.com')
    }
  })
})

describe('lead_register', () => {
  it('carries the sign-up link in each language and drops unsafe urls', () => {
    for (const lang of ['es', 'pt', 'en'] as const) {
      const r = TEMPLATES.lead_register(lang, { name: 'Ana López', url: 'https://cobuildy.com/join?t=abc' })
      expect(r.html).toContain('https://cobuildy.com/join?t=abc')
      expect(r.text).toContain('https://cobuildy.com/join?t=abc')
      expect(r.html).toContain('Ana')
    }
    expect(TEMPLATES.lead_register('es', { name: 'A', url: 'javascript:alert(1)' }).html).not.toContain('javascript:')
  })
})
