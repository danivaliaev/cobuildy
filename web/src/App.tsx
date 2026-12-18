import { useEffect, useState } from 'react'
import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from './auth'
import { configured } from './lib/supabase'
import { Login } from './pages/Login'
import { PrivacyPolicy } from './pages/PrivacyPolicy'
import { Funnel } from './pages/Funnel'
import { Join } from './pages/Join'
import { Thanks } from './pages/Thanks'
import { detectLang, tr, useT } from './i18n'
import { Onboarding } from './pages/Onboarding'
import { peekWelcome } from './lib/carry'
import { Admin } from './pages/Admin'
import { Developer } from './pages/Developer'
import { ProjectPage } from './pages/Project'
import { Investor } from './pages/Investor'
import { Bell } from './components/Bell'
import { AccountMenu } from './components/AccountMenu'
import { Settings } from './pages/Settings'
import { isStaffRole, type Role } from './lib/types'

const HOME: Record<Role, string> = { admin: '/admin', expert: '/admin', manager: '/admin', developer: '/developer', investor: '/investor' }

function Shell({ children }: { children: React.ReactNode }) {
  const { profile } = useAuth()
  const t = useT()
  const path = useLocation().pathname
  const wide = path.startsWith('/developer') || path.startsWith('/investor')
  const admin = path.startsWith('/admin')
  const staff = isStaffRole(profile?.role)
  return (
    <>
      <header className="top">
        <a className="logo" href="/" aria-label="Cobuildy">Cobuildy</a>
        <nav className="nav">
          {staff && <NavLink to="/admin" className={({ isActive }) => (isActive ? 'on' : '')}>Admin</NavLink>}
          {profile?.role === 'developer' && <NavLink to="/developer" className={({ isActive }) => (isActive ? 'on' : '')}>{t('My projects', 'Mis proyectos')}</NavLink>}
          {profile?.role === 'investor' && <NavLink to="/investor" className={({ isActive }) => (isActive ? 'on' : '')}>{t('Investor workspace', 'Espacio de inversor')}</NavLink>}
        </nav>
        <Bell />
        <AccountMenu />
      </header>
      <main className={admin ? 'wrapfull' : `wrap${wide ? ' wide' : ''}`}>{children}</main>
    </>
  )
}

/** A visitor who came from the funnel lands on the project made from their answers, not on an empty-looking list. */
function DeveloperHome() {
  const [w] = useState(() => peekWelcome())
  if (w?.id) return <Navigate to={`/developer/projects/${w.id}?welcome=${w.score}`} replace />
  return <Developer firstRun={!!w} />
}

/** Signed-out visitors see the landing page; /login is the sign-in form. A returning magic link keeps its parameters and is not redirected. */
function SignedOut() {
  const { pathname, search, hash } = useLocation()
  const returning = /[?&#](code|access_token|error)=/.test(search + hash)
  const toLanding = pathname !== '/login' && !returning
  useEffect(() => { if (toLanding) window.location.replace((/^\/pt(\/|$)/.test(pathname) ? '/landing-pt.html' : /^\/es(\/|$)/.test(pathname) ? '/landing-es.html' : detectLang() === 'pt' ? '/landing-pt.html' : detectLang() === 'es' ? '/landing-es.html' : '/landing.html') + search) }, [toLanding]) // eslint-disable-line react-hooks/exhaustive-deps
  return toLanding ? <div className="login"><span className="muted">{tr('Loading…', 'Cargando…')}</span></div> : <Login />
}

export function App() {
  const { loading, session, profile } = useAuth()
  if (!configured) return <div className="login"><div className="card"><h2>Configuration missing</h2><p className="muted">Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY. See web/.env.example.</p></div></div>
  // The ad funnel is public and has no menu, so nothing pulls the visitor away from the questions.
  if (/^\/((es|pt)\/)?meta-test\/?$/.test(window.location.pathname)) return <Funnel variant="test" />
  if (/^\/((es|pt)\/)?(meta|start)\/?$/.test(window.location.pathname)) return <Funnel />
  if (/^\/join\/?$/.test(window.location.pathname)) return <Join />
  if (/^\/gracias\/?$/.test(window.location.pathname)) return <Thanks />
  if (/^\/((es|pt)\/)?privacy\/?$/.test(window.location.pathname)) return <PrivacyPolicy />
  if (loading) return <div className="login"><span className="muted">{tr('Loading…', 'Cargando…')}</span></div>
  if (!session) return <SignedOut />
  if (!profile) return <Onboarding />
  const home = HOME[profile.role]
  return (
    <Shell>
      <Routes>
        <Route path="/admin/*" element={isStaffRole(profile.role) ? <Admin /> : <Navigate to={home} replace />} />
        <Route path="/developer" element={profile.role === 'developer' ? <DeveloperHome /> : <Navigate to={home} replace />} />
        <Route path="/developer/projects/:id" element={profile.role === 'developer' ? <ProjectPage /> : <Navigate to={home} replace />} />
        <Route path="/investor" element={profile.role === 'investor' ? <Investor /> : <Navigate to={home} replace />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Navigate to={home} replace />} />
      </Routes>
    </Shell>
  )
}
