import { useCallback, useState } from 'react'
import { Link, useLocation, useOutletContext, useParams, useSearchParams } from 'react-router-dom'
import type { CommerceAccess } from '../organization/types'
import { serviceApi, type FinancialFilters } from './api'
import type { FinancialPaymentList, FinancialSale, PageResult } from './types'
import { useResource } from '../../shared/hooks/useResource'
import { useBranchRefresh } from './useBranchRefresh'
import { ErrorNotice, Loading } from '../../shared/ui/Feedback'
import { formatDateTime } from '../../shared/format'
import { useBranchTimeZone } from '../../shared/timeZone'
import { formatMoney } from '../../shared/money'
import { paymentMethodLabel } from './PaymentMethods'

const canCharge = (role: CommerceAccess['rol']) => role === 'propietario' || role === 'encargado' || role === 'cajero'
const channelLabel: Record<string, string> = { salon: 'Salón', mostrador: 'Mostrador', retiro: 'Retiro' }
const PAGE_SIZE = 25

export function CollectionsPage() {
  const commerce = useOutletContext<CommerceAccess>()
  const { branchId = '' } = useParams()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const history = searchParams.get('vista') === 'historial'
  const [q, setQ] = useState('')
  const [channel, setChannel] = useState('')
  const [method, setMethod] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const methodsLoad = useCallback((signal: AbortSignal) => serviceApi.paymentMethods(commerce.id, signal), [commerce.id])
  const methods = useResource(methodsLoad)
  const filters: FinancialFilters = history
    ? { q: q.trim(), canal: channel, medio_id: method, desde: from, hasta: to, page, page_size: PAGE_SIZE }
    : { q: q.trim(), estado: 'abierto', canal: channel, desde: from, hasta: to, page, page_size: PAGE_SIZE }
  const load = useCallback((signal: AbortSignal) => history
    ? serviceApi.financialPayments(commerce.id, branchId, filters, signal)
    : serviceApi.financialSales(commerce.id, branchId, filters, signal), [commerce.id, branchId, history, q, channel, method, from, to, page])
  const resource = useResource<PageResult<FinancialPaymentList | FinancialSale>>(load)
  useBranchRefresh(commerce.id, branchId, resource.reload)
  useBranchRefresh(commerce.id, branchId, methods.reload)
  const setView = (next: boolean) => { setSearchParams(next ? { vista: 'historial' } : {}) ; setPage(1) }
  const updateFilter = (setter: (value: string) => void) => (value: string) => { setter(value); setPage(1) }
  const totalPages = Math.max(1, Math.ceil((resource.data?.total ?? 0) / PAGE_SIZE))
  if (!canCharge(commerce.rol)) return <section className="service-page"><div className="page-heading"><div><span className="eyebrow">Ventas y caja</span><h1>Cobros</h1><p className="muted">El cobro está disponible para propietario, encargado y cajero.</p></div></div></section>
  return <section className="service-page financial-page">
    <div className="page-heading"><div><span className="eyebrow">Ventas y caja</span><h1>Cobros</h1><p className="muted">Consultá pagos y saldos de todos los canales.</p></div><Link className="button secondary" to={{ pathname: `/comercios/${commerce.id}/sucursales/${branchId}/caja`, search: location.search }}>Ver caja</Link></div>
    <div className="financial-tabs" role="tablist" aria-label="Cobros"><button role="tab" aria-selected={!history} className={!history ? 'active' : ''} onClick={() => setView(false)}>Pendientes</button><button role="tab" aria-selected={history} className={history ? 'active' : ''} onClick={() => setView(true)}>Historial</button></div>
    <div className="financial-filters">
      <div><label htmlFor="collections-search">Buscar</label><input id="collections-search" type="search" value={q} onChange={event => updateFilter(setQ)(event.target.value)} placeholder="Número, cliente o referencia" /></div>
      <div><label htmlFor="collections-channel">Canal</label><select id="collections-channel" value={channel} onChange={event => updateFilter(setChannel)(event.target.value)}><option value="">Todos</option><option value="salon">Salón</option><option value="mostrador">Mostrador</option><option value="retiro">Retiro</option></select></div>
      {history && <div><label htmlFor="collections-method">Medio de pago</label><select id="collections-method" value={method} onChange={event => updateFilter(setMethod)(event.target.value)}><option value="">Todos</option>{(methods.data?.medios ?? []).map(paymentMethod => <option key={paymentMethod.id} value={paymentMethod.id}>{paymentMethod.nombre}{!paymentMethod.activo ? ' (inactivo)' : ''}</option>)}</select></div>}
      {history && methods.error && <ErrorNotice message={methods.error} retry={methods.reload} />}
      <div><label htmlFor="collections-from">Desde</label><input id="collections-from" type="date" value={from} onChange={event => updateFilter(setFrom)(event.target.value)} /></div>
      <div><label htmlFor="collections-to">Hasta</label><input id="collections-to" type="date" value={to} onChange={event => updateFilter(setTo)(event.target.value)} /></div>
    </div>
    {resource.loading && <Loading label={history ? 'Cargando historial de pagos…' : 'Cargando cobros pendientes…'} />}{resource.error && <ErrorNotice message={resource.error} retry={resource.reload} />}
    {resource.data && (history ? <PaymentRows rows={resource.data.items as FinancialPaymentList[]} commerceId={commerce.id} branchId={branchId} currency={commerce.moneda} search={location.search} /> : <PendingRows rows={resource.data.items as FinancialSale[]} commerceId={commerce.id} branchId={branchId} currency={commerce.moneda} search={location.search} />)}
    {resource.data && <div className="financial-pagination"><span>{resource.data.total} resultados · Página {page} de {totalPages}</span><div><button className="button secondary" disabled={page <= 1 || resource.loading} onClick={() => setPage(value => Math.max(1, value - 1))}>Anterior</button><button className="button secondary" disabled={page >= totalPages || resource.loading} onClick={() => setPage(value => Math.min(totalPages, value + 1))}>Siguiente</button></div></div>}
  </section>
}

function PendingRows({ rows, commerceId, branchId, currency, search }: { rows: FinancialSale[]; commerceId: string; branchId: string; currency: string; search: string }) {
  const timeZone = useBranchTimeZone()
  if (!rows.length) return <div className="empty-state"><h2>No hay cobros pendientes</h2><p>Las ventas abiertas aparecerán acá.</p></div>
  return <div className="financial-table-wrap"><table className="financial-table"><thead><tr><th>Venta</th><th>Canal</th><th>Estado</th><th>Abierta</th><th>Total</th><th>Cobrado</th><th>Saldo</th></tr></thead><tbody>{rows.map(sale => <tr key={sale.id}><td><Link to={{ pathname: `/comercios/${commerceId}/sucursales/${branchId}/ventas/${sale.id}`, search }}><strong>#{sale.numero}</strong></Link></td><td>{channelLabel[sale.canal] ?? sale.canal}</td><td>{sale.estado_atencion}</td><td>{formatDateTime(sale.abierta_en, timeZone)}</td><td>{formatMoney(currency, sale.total_confirmado)}</td><td>{formatMoney(currency, sale.cobrado)}</td><td><strong>{formatMoney(currency, sale.saldo)}</strong></td></tr>)}</tbody></table></div>
}

function PaymentRows({ rows, commerceId, branchId, currency, search }: { rows: FinancialPaymentList[]; commerceId: string; branchId: string; currency: string; search: string }) {
  const timeZone = useBranchTimeZone()
  if (!rows.length) return <div className="empty-state"><h2>No hay pagos en este período</h2><p>Probá cambiar las fechas o los filtros.</p></div>
  return <div className="financial-table-wrap"><table className="financial-table"><thead><tr><th>Fecha</th><th>Pago</th><th>Venta</th><th>Medio</th><th>Estado</th><th>Responsable</th><th>Caja</th><th>Importe</th></tr></thead><tbody>{rows.map(payment => <tr key={payment.id}><td>{formatDateTime(payment.fecha, timeZone)}</td><td><Link to={{ pathname: `/comercios/${commerceId}/sucursales/${branchId}/pagos/${payment.id}`, search }}><strong>{payment.id.slice(0, 8)}</strong></Link></td><td><Link to={{ pathname: `/comercios/${commerceId}/sucursales/${branchId}/ventas/${payment.pedido_id}`, search }}>#{payment.pedido_numero}{payment.nombre_contacto ? ` · ${payment.nombre_contacto}` : ''}</Link></td><td>{paymentMethodLabel(payment.medio_nombre_snapshot)}</td><td>{payment.estado}</td><td>{payment.responsable_nombre ?? '—'}</td><td>{payment.caja_nombre}</td><td><strong>{formatMoney(currency, payment.importe)}</strong></td></tr>)}</tbody></table></div>
}


