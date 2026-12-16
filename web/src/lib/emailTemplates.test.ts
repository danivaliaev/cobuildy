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
