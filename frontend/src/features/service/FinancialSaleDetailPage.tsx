import { useCallback } from 'react'
import { Link, useLocation, useOutletContext, useParams } from 'react-router-dom'
import type { CommerceAccess } from '../organization/types'
import { serviceApi } from './api'
import type { OrderChannel } from './types'
import { useResource } from '../../shared/hooks/useResource'
import { useBranchRefresh } from './useBranchRefresh'
import { ErrorNotice, Loading } from '../../shared/ui/Feedback'
import { formatDateTime } from '../../shared/format'
import { useBranchTimeZone } from '../../shared/timeZone'
import { formatMoney } from '../../shared/money'
import { paymentMethodLabel } from './PaymentMethods'

const channelLabel: Record<OrderChannel, string> = { salon: 'Salón', mostrador: 'Mostrador', retiro: 'Retiro' }

export function FinancialSaleDetailPage() {
  const timeZone = useBranchTimeZone()
  const commerce = useOutletContext<CommerceAccess>()
  const { branchId = '', ventaId = '' } = useParams()
  const location = useLocation()
  const load = useCallback((signal: AbortSignal) => serviceApi.financialSale(commerce.id, branchId, ventaId, signal), [commerce.id, branchId, ventaId])
  const resource = useResource(load)
  useBranchRefresh(commerce.id, branchId, resource.reload)
  const detail = resource.data
  const order = detail?.pedido
  return <section className="service-page financial-page">
    <div className="page-heading"><div><span className="eyebrow">Ventas y caja · Venta</span><h1>{order ? `Venta #${order.numero}` : 'Detalle de venta'}</h1><p className="muted">Atención persistida con consumo, pagos y auditoría.</p></div><Link className="button secondary" to={{ pathname: `/comercios/${commerce.id}/sucursales/${branchId}/ventas`, search: location.search }}>Volver a ventas</Link></div>
    {resource.loading && <Loading label="Cargando detalle de venta…" />}{resource.error && <ErrorNotice message={resource.error} retry={resource.reload} />}
    {detail && order && <>
      <article className="panel financial-detail">
        <h2>Venta</h2><dl className="financial-facts">
          <div><dt>Número</dt><dd>#{order.numero}</dd></div><div><dt>Canal</dt><dd>{channelLabel[order.canal] ?? order.canal}</dd></div><div><dt>Estado</dt><dd>{order.estado}</dd></div>
          <div><dt>Total</dt><dd>{formatMoney(commerce.moneda, order.total_confirmado ?? order.total)}</dd></div><div><dt>Pagado</dt><dd>{formatMoney(commerce.moneda, order.pagado ?? detail.cuenta?.abonado ?? '0')}</dd></div>
          {order.nombre_contacto && <div><dt>Cliente</dt><dd>{order.nombre_contacto}</dd></div>}
          {order.abierto_en && <div><dt>Abierta</dt><dd>{formatDateTime(order.abierto_en, timeZone)}</dd></div>}
        </dl>
      </article>
      <section className="financial-section"><div className="panel-heading"><h2>Cuenta</h2></div>{detail.cuenta ? <dl className="financial-facts"><div><dt>Estado</dt><dd>{detail.cuenta.estado}</dd></div><div><dt>Total</dt><dd>{formatMoney(commerce.moneda, detail.cuenta.total)}</dd></div><div><dt>Abonado</dt><dd>{formatMoney(commerce.moneda, detail.cuenta.abonado)}</dd></div><div><dt>Saldo</dt><dd>{formatMoney(commerce.moneda, detail.cuenta.saldo)}</dd></div></dl> : <p className="muted">Esta venta no tiene cuenta asociada.</p>}</section>
      <section className="financial-section"><div className="panel-heading"><h2>Rondas e ítems</h2><span className="badge">{order.rondas?.length ?? 0} rondas</span></div>{order.rondas?.length ? <div className="financial-table-wrap"><table className="financial-table"><thead><tr><th>Ronda</th><th>Estado</th><th>Confirmada</th><th>Ítem</th><th>Cantidad</th><th>Estado cocina</th><th>Importe</th></tr></thead><tbody>{order.rondas.flatMap(round => round.items.map((item, index) => <tr key={item.id}><td>{index === 0 ? round.id.slice(0, 8) : ''}</td><td>{index === 0 ? round.estado : ''}</td><td>{index === 0 ? round.confirmado_en ? formatDateTime(round.confirmado_en, timeZone) : '—' : ''}</td><td>{item.descripcion_snapshot ?? item.nombre ?? item.variante_id}{item.observaciones ? ` · ${item.observaciones}` : ''}</td><td>{item.cantidad}</td><td>{item.estado === 'anulado' ? 'Anulado' : item.estado_cocina ?? 'Pendiente'}</td><td>{item.importe ? formatMoney(commerce.moneda, item.importe) : '—'}</td></tr>))}</tbody></table></div> : <div className="financial-table-wrap"><table className="financial-table"><thead><tr><th>Ítem</th><th>Cantidad</th><th>Estado</th><th>Importe</th></tr></thead><tbody>{order.items.map(item => <tr key={item.id}><td>{item.descripcion_snapshot ?? item.nombre ?? item.variante_id}</td><td>{item.cantidad}</td><td>{item.estado === 'anulado' ? 'Anulado' : item.estado_cocina ?? 'Pendiente'}</td><td>{item.importe ? formatMoney(commerce.moneda, item.importe) : '—'}</td></tr>)}</tbody></table></div>}</section>
      <section className="financial-section"><div className="panel-heading"><h2>Pagos</h2><span className="badge">{detail.pagos.length}</span></div>{detail.pagos.length ? <div className="financial-table-wrap"><table className="financial-table"><thead><tr><th>Fecha</th><th>Pago</th><th>Medio</th><th>Estado</th><th>Responsable</th><th>Caja / sesión</th><th>Importe</th></tr></thead><tbody>{detail.pagos.map(payment => <tr key={payment.id}><td>{formatDateTime(payment.fecha, timeZone)}</td><td><Link to={{ pathname: `/comercios/${commerce.id}/sucursales/${branchId}/pagos/${payment.id}`, search: location.search }}>{payment.id.slice(0, 8)}</Link></td><td>{paymentMethodLabel(payment.medio_nombre_snapshot)}</td><td>{payment.estado}</td><td>{payment.responsable_nombre ?? '—'}</td><td><Link to={{ pathname: `/comercios/${commerce.id}/sucursales/${branchId}/caja/sesiones/${payment.sesion_caja_id}`, search: location.search }}>{payment.caja_nombre}</Link></td><td>{formatMoney(commerce.moneda, payment.importe)}</td></tr>)}</tbody></table></div> : <p className="muted">Todavía no hay pagos registrados.</p>}</section>
      <section className="financial-section"><div className="panel-heading"><h2>Comandas</h2><span className="badge">{detail.comandas.length}</span></div>{detail.comandas.length ? <div className="financial-table-wrap"><table className="financial-table"><thead><tr><th>Comanda</th><th>Ronda</th><th>Creada</th><th>Ítem</th><th>Cantidad</th><th>Estado</th></tr></thead><tbody>{detail.comandas.flatMap(ticket => ticket.items.map((item, index) => <tr key={item.id}><td>{index === 0 ? `#${ticket.numero}` : ''}</td><td>{index === 0 ? ticket.ronda_id.slice(0, 8) : ''}</td><td>{index === 0 ? formatDateTime(ticket.creada_en, timeZone) : ''}</td><td>{item.descripcion_snapshot}</td><td>{item.cantidad}</td><td>{item.estado_cocina}</td></tr>))}</tbody></table></div> : <p className="muted">No hay comandas asociadas.</p>}</section>
      <section className="financial-section"><div className="panel-heading"><h2>Auditoría</h2><span className="badge">{detail.auditoria.length}</span></div>{detail.auditoria.length ? <div className="financial-table-wrap"><table className="financial-table"><thead><tr><th>Fecha</th><th>Acción</th><th>Entidad</th><th>Actor</th><th>Motivo</th></tr></thead><tbody>{detail.auditoria.map(entry => <tr key={entry.id}><td>{formatDateTime(entry.fecha, timeZone)}</td><td>{entry.accion}</td><td>{entry.entidad} · {entry.entidad_id.slice(0, 8)}</td><td>Usuario autorizado</td><td>{entry.motivo || '—'}</td></tr>)}</tbody></table></div> : <p className="muted">No hay eventos de auditoría para esta venta.</p>}</section>
    </>}
  </section>
}


