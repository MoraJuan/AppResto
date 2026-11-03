import { BranchWorkspace } from '../features/catalog/BranchWorkspace'
import { Breadcrumbs, WorkspaceSidebar } from '../shared/ui/WorkspaceNavigation'
import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { LoginPage } from '../features/auth/LoginPage'
import { useSession } from '../features/auth/SessionProvider'
import { roleLabels } from '../features/organization/types'
import { CommercePage } from '../features/organization/CommercePage'
import { BranchesPage } from '../features/organization/BranchesPage'
import { TablesPage } from '../features/service/TablesPage'
import { OrdersPage, OrderDetailPage } from '../features/service/OrdersPage'
import { SalonsPage } from '../features/service/SalonsPage'
import { KitchenPage } from '../features/service/KitchenPage'
import { CashPage } from '../features/service/CashPage'
import { CollectionsPage } from '../features/service/CollectionsPage'
import { SalesPage } from '../features/service/SalesPage'
import { PaymentDetailPage } from '../features/service/PaymentDetailPage'
import { FinancialSaleDetailPage } from '../features/service/FinancialSaleDetailPage'
import { CashSessionDetailPage } from '../features/service/CashSessionDetailPage'
import { InventoryPage } from '../features/inventory/InventoryPage'
import { PartiesPage } from '../features/parties/PartiesPage'
import { MembersPage } from '../features/organization/MembersPage'
import { ErrorNotice, Loading } from '../shared/ui/Feedback'
import { errorMessage } from '../shared/api/client'

function CommercePicker() {
  const { session } = useSession()

  return <section><div className="page-heading"><div><span className="eyebrow">ESPACIO DE TRABAJO</span>
            <h1>Tus comercios</h1><p className="muted">Elegí el comercio con el que vas a trabajar.</p></div></div>
    {session?.comercios.length ? <div className="commerce-grid">{session.comercios.map(commerce => 
              <Link key={commerce.id} className="commerce-card" to={`/comercios/${commerce.id}/sucursales`}>
      <span className="card-monogram" aria-hidden="true">{commerce.nombre.slice(0, 1).toUpperCase()}</span>
          <span className="badge">{roleLabels[commerce.rol]}</span><h2>{commerce.nombre}</h2><p>{commerce.moneda} · {commerce.slug}</p><span className="card-link">Abrir comercio <span aria-hidden="true">→</span></span>
    </Link>)}</div> : <div className="empty-state"><h2>No tenés comercios disponibles</h2><p>Pedile al propietario que revise tu acceso.</p></div>}
  </section>
}

function Shell() {
  const { session, logout } = useSession()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const location = useLocation()
  const main = useRef<HTMLElement>(null)
  const commerce = session?.comercios.find(item => location.pathname.startsWith(`/comercios/${item.id}/`))
  useEffect(() => { main.current?.focus(); setError('') }, [location.pathname])
  const exit = async () => { setBusy(true); setError(''); try { await logout() } catch (error) { setError(errorMessage(error)) } finally { setBusy(false) } }
  return <div className="app-shell administration-workspace"><a href="#main" className="skip-link">Ir al contenido</a>
    <WorkspaceSidebar>
      <nav aria-label="Navegación principal"><NavLink to="/comercios" end>Mis comercios</NavLink>{commerce && <>
        <NavLink to={`/comercios/${commerce.id}/sucursales`}>Sucursales</NavLink>
        <NavLink to={`/comercios/${commerce.id}/datos`}>Datos del comercio</NavLink>
        {commerce.rol === 'propietario' && <NavLink to={`/comercios/${commerce.id}/empleados`}>Empleados</NavLink>}
      </>}</nav><div className="sidebar-foot"><span className="small">Organización y acceso</span><span className="small muted">App Resto</span></div>
    </WorkspaceSidebar>
    <div className="workspace"><header className="topbar"><div><span className="small muted">ADMINISTRACIÓN</span><strong>{commerce?.nombre ?? 'Administración'}</strong></div><div className="account"><span className="account-name">{session?.usuario.nombre}</span><button className="button secondary" onClick={exit} disabled={busy}>{busy ? 'Saliendo…' : 'Cerrar sesión'}</button></div></header>
      <main id="main" ref={main} tabIndex={-1} className="main-content"><Breadcrumbs><Link to="/comercios">Mis comercios</Link>{commerce && <><span aria-hidden="true">/</span><Link to={`/comercios/${commerce.id}/sucursales`}>{commerce.nombre}</Link><span aria-hidden="true">/</span><span aria-current="page">{location.pathname.endsWith('/datos') ? 'Datos del comercio' : location.pathname.endsWith('/empleados') ? 'Empleados' : 'Sucursales'}</span></>}</Breadcrumbs>{error && <ErrorNotice message={error} />}<Outlet /></main>
    </div>
  </div>
}

export function CommerceBoundary() {
  const { commerceId } = useParams()
  const { session } = useSession()
  const commerce = session?.comercios.find(item => item.id === commerceId)
  if (!commerce) return <section className="empty-state"><h1>Comercio no disponible</h1><p>Tu cuenta no tiene acceso activo a este comercio.</p><Link className="button primary" to="/comercios">Volver a mis comercios</Link></section>
  return <Outlet context={commerce} />
}

export function App() {
  const { status, refresh, message } = useSession()
  if (status === 'checking') return <main className="boot-state"><Loading label="Comprobando tu sesión…" /></main>
  if (status === 'error') return <main className="boot-state"><ErrorNotice message={message} retry={() => { void refresh() }} /></main>
  if (status === 'anonymous') return <LoginPage />
  return <Routes><Route path="/comercios/:commerceId/sucursales/:branchId" element={<CommerceBoundary />}><Route element={<BranchWorkspace />}><Route index element={null} /><Route path="mesas" element={<TablesPage />} /><Route path="mesas/:mesaId" element={<TablesPage />} /><Route path="configuracion-mesas" element={<SalonsPage />} /><Route path="pedidos" element={<OrdersPage />} /><Route path="pedidos/:pedidoId" element={<OrderDetailPage />} /><Route path="cocina" element={<KitchenPage />} /><Route path="cobros" element={<CollectionsPage />} /><Route path="ventas" element={<SalesPage />} /><Route path="ventas/:ventaId" element={<FinancialSaleDetailPage />} /><Route path="pagos/:pagoId" element={<PaymentDetailPage />} /><Route path="caja" element={<CashPage />} /><Route path="caja/sesiones/:sesionId" element={<CashSessionDetailPage />} /><Route path="stock" element={<InventoryPage />} /><Route path="clientes" element={<PartiesPage />} /></Route></Route><Route element={<Shell />}>
    <Route path="/comercios" element={<CommercePicker />} />
    <Route path="/comercios/:commerceId" element={<CommerceBoundary />}>
      <Route index element={<Navigate to="sucursales" replace />} />
      <Route path="sucursales" element={<BranchesPage />} />
      <Route path="datos" element={<CommercePage />} />
      <Route path="empleados" element={<MembersPage />} />
    </Route>
    <Route path="*" element={<Navigate to="/comercios" replace />} />
  </Route></Routes>
}

