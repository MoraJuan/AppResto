import { useCallback, useState } from 'react'
import { Link, useLocation, useOutletContext, useParams } from 'react-router-dom'
import type { CommerceAccess } from '../organization/types'
import { serviceApi } from './api'
import { useResource } from '../../shared/hooks/useResource'
import { ErrorNotice, Loading } from '../../shared/ui/Feedback'
import { formatDateTime } from '../../shared/format'
import { useBranchTimeZone } from '../../shared/timeZone'
import { formatMoney } from '../../shared/money'
import { paymentMethodLabel } from './PaymentMethods'
import { ExpenseList, useExpenseCategories } from './Expenses'
import type { CashMovement } from './types'

function movementOrigin(move: CashMovement) {
  const origin = move.origen_tipo ?? move.origen
  if (origin === 'manual') return 'Movimiento manual'
  if (origin === 'gasto') return move.importe.startsWith('-') ? 'Gasto' : 'Reversión de gasto'
  return 'Pago'
}


export function CashSessionDetailPage() {
  const timeZone = useBranchTimeZone()
  const commerce = useOutletContext<CommerceAccess>()
  const { branchId = '', sesionId = '' } = useParams()
  const location = useLocation()
  const [page, setPage] = useState(1)
  const load = useCallback((signal: AbortSignal) => serviceApi.cashSession(commerce.id, branchId, sesionId, { page, page_size: 20 }, signal), [commerce.id, branchId, sesionId, page])
  const resource = useResource(load)
  const categories = useExpenseCategories(commerce.id, branchId, true)
  const detail = resource.data
  const pages = Math.max(1, Math.ceil((detail?.movimientos_total ?? 0) / 20))
  return <section className="service-page financial-page">
    <div className="page-heading"><div><span className="eyebrow">Ventas y caja · Sesión</span><h1>{detail?.sesion.caja_nombre ?? 'Detalle de caja'}</h1><p className="muted">Sesión y movimientos financieros persistidos.</p></div><Link className="button secondary" to={{ pathname: `/comercios/${commerce.id}/sucursales/${branchId}/caja`, search: location.search }}>Volver a caja</Link></div>
    {resource.loading && <Loading label="Cargando detalle de caja…" />}{resource.error && <ErrorNotice message={resource.error} retry={resource.reload} />}
    {detail && <>
      <article className="panel financial-detail"><div className="panel-heading"><h2>Arqueo</h2><span className="badge">{detail.sesion.cerrada_en ? 'Cerrada' : 'Abierta'}</span></div><dl className="financial-facts">
        <div><dt>Día operativo</dt><dd>{detail.sesion.dia_operativo}</dd></div><div><dt>Apertura</dt><dd>{formatDateTime(detail.sesion.abierta_en, timeZone)}</dd></div><div><dt>Cierre</dt><dd>{detail.sesion.cerrada_en ? formatDateTime(detail.sesion.cerrada_en, timeZone) : '—'}</dd></div>
        <div><dt>Saldo inicial</dt><dd>{formatMoney(commerce.moneda, detail.sesion.saldo_inicial)}</dd></div><div><dt>Efectivo esperado</dt><dd>{formatMoney(commerce.moneda, detail.esperado)}</dd></div><div><dt>Efectivo declarado</dt><dd>{detail.declarado === null ? '—' : formatMoney(commerce.moneda, detail.declarado)}</dd></div>
        <div><dt>Diferencia de efectivo</dt><dd>{detail.diferencia === null ? '—' : formatMoney(commerce.moneda, detail.diferencia)}</dd></div>
      </dl></article>
      <section className="financial-section"><div className="panel-heading"><h2>Esperado por medio</h2></div><div className="financial-table-wrap"><table className="financial-table"><thead><tr><th>Medio</th><th>Importe esperado</th></tr></thead><tbody>{detail.medios_detalle.map(method => <tr key={method.medio_id}><td>{method.nombre}</td><td>{formatMoney(commerce.moneda, method.total)}</td></tr>)}{!detail.medios_detalle.length && <tr><td colSpan={2}>No hay movimientos por medio.</td></tr>}</tbody></table></div></section>
      <section className="financial-section"><div className="panel-heading"><h2>Movimientos y origen</h2><span className="badge">{detail.movimientos_total}</span></div>{detail.movimientos.length ? <div className="financial-table-wrap"><table className="financial-table"><thead><tr><th>Fecha</th><th>Origen</th><th>Venta</th><th>Pago</th><th>Medio</th><th>Tipo / motivo</th><th>Importe</th></tr></thead><tbody>{detail.movimientos.map(move => <tr key={move.id}><td>{formatDateTime(move.fecha, timeZone)}</td><td>{movementOrigin(move)}</td><td>{move.pedido_id ? <Link to={{ pathname: `/comercios/${commerce.id}/sucursales/${branchId}/ventas/${move.pedido_id}`, search: location.search }}>Venta vinculada</Link> : 'Sin venta'}</td><td>{move.pago_id ? <Link to={{ pathname: `/comercios/${commerce.id}/sucursales/${branchId}/pagos/${move.pago_id}`, search: location.search }}>Ver pago</Link> : '—'}</td><td>{paymentMethodLabel(move.medio_nombre_snapshot)}</td><td>{move.motivo ?? move.tipo_pago ?? move.tipo ?? '—'}{move.referencia ? ` · ${move.referencia}` : ''}</td><td>{formatMoney(commerce.moneda, move.importe)}</td></tr>)}</tbody></table></div> : <p className="muted">No hay movimientos en esta página.</p>}
      <div className="financial-pagination"><span>{detail.movimientos_total} movimientos · Página {detail.page} de {pages}</span><div><button className="button secondary" disabled={page <= 1 || resource.loading} onClick={() => setPage(value => Math.max(1, value - 1))}>Anterior</button><button className="button secondary" disabled={page >= pages || resource.loading} onClick={() => setPage(value => Math.min(pages, value + 1))}>Siguiente</button></div></div></section>
      <ExpenseList title="Gastos de la sesión" commerceId={commerce.id} branchId={branchId} currency={commerce.moneda} categories={categories.data ?? []} sessionId={detail.sesion.id} canRevert onReverted={resource.reload} />
    </>}
  </section>
}


