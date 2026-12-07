import { useCallback, useState } from 'react'
import { Link, useLocation, useOutletContext, useParams } from 'react-router-dom'
import type { CommerceAccess } from '../organization/types'
import { serviceApi, type FinancialFilters } from './api'
import type { FinancialSale, FinancialState, OrderChannel } from './types'
import { useResource } from '../../shared/hooks/useResource'
import { useBranchRefresh } from './useBranchRefresh'
import { ErrorNotice, Loading } from '../../shared/ui/Feedback'
import { formatDateTime } from '../../shared/format'
import { useBranchTimeZone } from '../../shared/timeZone'
import { formatMoney } from '../../shared/money'

const states: Record<FinancialState, string> = { abierta: 'Abierta', cerrada: 'Cerrada', cancelada: 'Cancelada' }
const channels: Record<OrderChannel, string> = { salon: 'Salón', mostrador: 'Mostrador', retiro: 'Retiro' }
const PAGE_SIZE = 25

export function SalesPage() {
  const commerce = useOutletContext<CommerceAccess>()
  const { branchId = '' } = useParams()
  const location = useLocation()
  const [q, setQ] = useState('')
  const [state, setState] = useState('')
  const [channel, setChannel] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const filters: FinancialFilters = { q: q.trim(), estado: state, canal: channel, desde: from, hasta: to, page, page_size: PAGE_SIZE }
  const load = useCallback((signal: AbortSignal) => serviceApi.financialSales(commerce.id, branchId, filters, signal), [commerce.id, branchId, q, state, channel, from, to, page])
  const resource = useResource(load)
  useBranchRefresh(commerce.id, branchId, resource.reload)
  const pages = Math.max(1, Math.ceil((resource.data?.total ?? 0) / PAGE_SIZE))
  return <section className="service-page financial-page">
    <div className="page-heading"><div><span className="eyebrow">Ventas y caja</span><h1>Ventas</h1><p className="muted">Todas las atenciones de salón, mostrador y retiro.</p></div></div>
    <div className="financial-filters">
      <div><label htmlFor="sales-search">Buscar venta</label><input id="sales-search" type="search" value={q} onChange={event => { setQ(event.target.value); setPage(1) }} placeholder="Número, cliente o referencia" /></div>
      <div><label htmlFor="sales-state">Estado</label><select id="sales-state" value={state} onChange={event => { setState(event.target.value); setPage(1) }}><option value="">Todos</option><option value="abierto">Abierta</option><option value="cerrado">Cerrada</option><option value="cancelado">Cancelada</option></select></div>
      <div><label htmlFor="sales-channel">Canal</label><select id="sales-channel" value={channel} onChange={event => { setChannel(event.target.value); setPage(1) }}><option value="">Todos</option><option value="salon">Salón</option><option value="mostrador">Mostrador</option><option value="retiro">Retiro</option></select></div>
      <div><label htmlFor="sales-from">Desde</label><input id="sales-from" type="date" value={from} onChange={event => { setFrom(event.target.value); setPage(1) }} /></div>
      <div><label htmlFor="sales-to">Hasta</label><input id="sales-to" type="date" value={to} onChange={event => { setTo(event.target.value); setPage(1) }} /></div>
    </div>
    {resource.loading && <Loading label="Cargando ventas…" />}{resource.error && <ErrorNotice message={resource.error} retry={resource.reload} />}
    {resource.data && <SalesTable rows={resource.data.items} commerceId={commerce.id} branchId={branchId} currency={commerce.moneda} search={location.search} />}
    {resource.data && <div className="financial-pagination"><span>{resource.data.total} resultados · Página {page} de {pages}</span><div><button className="button secondary" disabled={page <= 1 || resource.loading} onClick={() => setPage(value => Math.max(1, value - 1))}>Anterior</button><button className="button secondary" disabled={page >= pages || resource.loading} onClick={() => setPage(value => Math.min(pages, value + 1))}>Siguiente</button></div></div>}
  </section>
}

function SalesTable({ rows, commerceId, branchId, currency, search }: { rows: FinancialSale[]; commerceId: string; branchId: string; currency: string; search: string }) {
  const timeZone = useBranchTimeZone()
  if (!rows.length) return <div className="empty-state"><h2>No hay ventas con esos filtros</h2><p>Probá cambiar el período o el estado.</p></div>
  return <div className="financial-table-wrap"><table className="financial-table"><thead><tr><th>Venta</th><th>Canal</th><th>Estado</th><th>Abierta</th><th>Cerrada</th><th>Total</th><th>Cobrado</th><th>Saldo</th></tr></thead><tbody>{rows.map(sale => <tr key={sale.id}><td><Link to={{ pathname: `/comercios/${commerceId}/sucursales/${branchId}/ventas/${sale.id}`, search }}><strong>#{sale.numero}</strong></Link></td><td>{channels[sale.canal] ?? sale.canal}</td><td>{states[sale.estado_atencion] ?? sale.estado_atencion}</td><td>{formatDateTime(sale.abierta_en, timeZone)}</td><td>{sale.cerrada_en ? formatDateTime(sale.cerrada_en, timeZone) : '—'}</td><td>{formatMoney(currency, sale.total_confirmado)}</td><td>{formatMoney(currency, sale.cobrado)}</td><td>{formatMoney(currency, sale.saldo)}</td></tr>)}</tbody></table></div>
}


