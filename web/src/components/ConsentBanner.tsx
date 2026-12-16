import { useEffect, useRef } from 'react'
import { setConsent } from '../lib/consent'
import { logConsent } from '../lib/funnelTrack'
import { FUNNEL } from '../i18n/funnel'
import { privacyHref, type Lang } from '../i18n'

/** Asks once. Declining keeps the funnel fully working: only the ad pixel stays off. */
export function ConsentBanner({ onChoose, lang = 'en', sid }: { onChoose: (granted: boolean) => void; lang?: Lang; sid?: string }) {
  const L = FUNNEL[lang]
  const shownAt = useRef(performance.now())
  useEffect(() => { shownAt.current = performance.now(); if (sid) void logConsent(sid, 'shown') }, [sid])
  const choose = (granted: boolean) => {
    setConsent(granted ? 'granted' : 'denied')
    if (sid) void logConsent(sid, granted ? 'granted' : 'denied', performance.now() - shownAt.current)
    onChoose(granted)
  }
  return (
    <div className="consent" role="dialog" aria-label={L.cookiesAria} aria-live="polite">
      <p>{L.consent} <a href={privacyHref(lang)}>{L.consentLink}</a></p>
      <div className="consent-btns">
        <button type="button" className="fn-ghost" onClick={() => choose(false)}>{L.decline}</button>
        <button type="button" className="fn-cta" onClick={() => choose(true)}>{L.accept}</button>
      </div>
    </div>
  )
}
