import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { usePlatformSession } from './SessionProvider'
import { PlatformLogin } from './LoginPage'
import { CommerceList, CommerceDetail, CreateCommerce } from './Commerces'
import { ErrorNotice, Loading } from '../../shared/ui/Feedback'
import { errorMessage } from '../../shared/api/client'
function Shell() {
  const { session, logout } = usePlatformSession()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const main = useRef<HTMLElement>(null)
  const location = useLocation()
  useEffect(() => {
    main.current?.focus()
    setError('')
  }, [location.pathname])
  async function exit() {
    setBusy(true)
    try {
      await logout()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="app-shell">
      <a href="#main" className="skip-link">
        Ir al contenido
      </a>
      <aside className="sidebar">
        <Link className="brand" to="/plataforma/comercios">
          <span className="brand-mark" aria-hidden="true">
            R
          </span>
          Comandante
        </Link>
        <p className="sidebar-label">Plataforma</p>
        <nav aria-label="Navegación de plataforma">
          <NavLink to="/plataforma/comercios" end>
            Comercios
          </NavLink>
          <NavLink to="/plataforma/comercios/nuevo">Alta de comercio</NavLink>
        </nav>
        <div className="sidebar-foot">
          <span className="small">Administración del SaaS</span>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div>
            <span className="small muted">Acceso interno</span>
            <strong>Administración de la plataforma</strong>
          </div>
          <div className="account">
            <span className="account-name">{session?.administrador.nombre}</span>
            <button className="button secondary" disabled={busy} onClick={exit}>
              {busy ? 'Saliendo…' : 'Cerrar sesión'}
            </button>
          </div>
        </header>
        <main id="main" className="main-content" ref={main} tabIndex={-1}>
          {error && <ErrorNotice message={error} />}
          <Outlet />
        </main>
      </div>
    </div>
  )
}
export function PlatformApp() {
  const { status, message, refresh } = usePlatformSession()
  if (status === 'checking')
    return (
      <main className="boot-state">
        <Loading label="Comprobando acceso de plataforma…" />
      </main>
    )
  if (status === 'error')
    return (
      <main className="boot-state">
        <ErrorNotice
          message={message}
          retry={() => {
            void refresh()
          }}
        />
      </main>
    )
  if (status === 'anonymous') return <PlatformLogin />
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route path="/plataforma/comercios" element={<CommerceList />} />
        <Route path="/plataforma/comercios/nuevo" element={<CreateCommerce />} />
        <Route path="/plataforma/comercios/:id" element={<CommerceDetail />} />
        <Route path="*" element={<Navigate to="/plataforma/comercios" replace />} />
      </Route>
    </Routes>
  )
}
