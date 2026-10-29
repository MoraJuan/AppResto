import { useCallback } from 'react'
import { Link, useLocation, useOutletContext, useParams } from 'react-router-dom'
import type { CommerceAccess } from '../organization/types'
import { serviceApi } from './api'
import { useResource } from '../../shared/hooks/useResource'
import { useBranchRefresh } from './useBranchRefresh'
import { ErrorNotice, Loading } from '../../shared/ui/Feedback'

const canCharge = (role: CommerceAccess['rol']) => role === 'propietario' || role === 'encargado' || role === 'cajero'
export function CollectionsPage() {
  const commerce = useOutletContext<CommerceAccess>()
  const { branchId = '' } = useParams()
  const location = useLocation()
  const load = useCallback((signal: AbortSignal) => serviceApi.orders(commerce.id, branchId, signal), [commerce.id, branchId])
  const tablesLoad = useCallback((signal: AbortSignal) => serviceApi.tables(commerce.id, branchId, signal), [commerce.id, branchId])
  const resource = useResource(load)
  const tables = useResource(tablesLoad)
  useBranchRefresh(commerce.id, branchId, () => { resource.reload(); tables.reload() })
  if (!canCharge(commerce.rol)) return <section className="service-page"><div className="page-heading"><div><span className="eyebrow">VENTAS Y CAJA</span><h1>Cobros</h1><p className="muted">El cobro está disponible para propietario, encargado y cajero.</p></div></div></section>
  const orders = (resource.data ?? []).filter(order => order.estado === 'abierto' && order.mesa_id).sort((a, b) => b.numero - a.numero)
  const tableNumbers = new Map((tables.data ?? []).map(table => [table.id, table.numero]))
  return <section className="service-page collections-page">
    <div className="page-heading"><div><span className="eyebrow">VENTAS Y CAJA</span><h1>Cobros</h1><p className="muted">Atenciones de salón que todavía no se cerraron.</p></div><Link className="button secondary" to={{ pathname: `/comercios/${commerce.id}/sucursales/${branchId}/caja`, search: location.search }}>Ver caja</Link></div>
    {resource.loading && <Loading label="Cargando cuentas abiertas…" />}{resource.error && <ErrorNotice message={resource.error} retry={resource.reload} />}
    {(resource.loading || tables.loading) && <Loading label="Cargando cuentas abiertas…" />}{tables.error && <ErrorNotice message={tables.error} retry={tables.reload} />}
    {resource.data && tables.data && (orders.length ? <div className="collection-list">{orders.map(order => <Link className="panel collection-row" key={order.id} to={{ pathname: `/comercios/${commerce.id}/sucursales/${branchId}/mesas/${order.mesa_id}`, search: location.search }}><div><span className="eyebrow">PEDIDO {order.numero}</span><h2>Mesa {tableNumbers.get(order.mesa_id!) ?? '—'}</h2><p className="muted">{order.comensales ?? '—'} comensales · {order.cuenta_solicitada_en ? 'Cuenta solicitada' : order.cuenta_estado === 'confirmada' ? 'Cuenta confirmada' : 'En atención'}</p></div><div className="collection-total"><span>Saldo</span><strong>{commerce.moneda} {order.saldo ?? order.total_confirmado ?? order.total}</strong><span className="card-link">Abrir cobro →</span></div></Link>)}</div> : <div className="empty-state"><h2>No hay cobros pendientes de salón</h2><p>Las mesas abiertas aparecerán aquí.</p><Link className="button primary" to={{ pathname: `/comercios/${commerce.id}/sucursales/${branchId}/mesas`, search: location.search }}>Ir a mesas</Link></div>)}
  </section>
}
