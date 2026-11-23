import { useCallback } from 'react'
import { Link, useLocation, useOutletContext, useParams } from 'react-router-dom'
import type { CommerceAccess } from '../organization/types'
import { serviceApi } from './api'
import { useResource } from '../../shared/hooks/useResource'
import { ErrorNotice, Loading } from '../../shared/ui/Feedback'
import { formatMoney } from '../../shared/money'
import { paymentMethodLabel } from './PaymentMethods'


export function PaymentDetailPage() {
  const commerce = useOutletContext<CommerceAccess>()
  const { branchId = '', pagoId = '' } = useParams()
  const location = useLocation()
  const load = useCallback((signal: AbortSignal) => serviceApi.financialPayment(commerce.id, branchId, pagoId, signal), [commerce.id, branchId, pagoId])
  const resource = useResource(load)
  const payment = resource.data
  return <section className="service-page financial-page">
    <div className="page-heading"><div><span className="eyebrow">VENTAS Y CAJA · PAGO</span><h1>Pago</h1><p className="muted">Registro financiero persistido.</p></div><Link className="button secondary" to={{ pathname: `/comercios/${commerce.id}/sucursales/${branchId}/cobros`, search: location.search }}>Volver a cobros</Link></div>
    {resource.loading && <Loading label="Cargando pago…" />}{resource.error && <ErrorNotice message={resource.error} retry={resource.reload} />}
    {payment && <article className="financial-detail panel">
      <dl className="financial-facts">
        <div><dt>Estado</dt><dd>{payment.estado}</dd></div><div><dt>Tipo</dt><dd>{payment.tipo}</dd></div>
        <div><dt>Fecha</dt><dd>{dateTime(payment.fecha)}</dd></div><div><dt>Medio</dt><dd>{paymentMethodLabel(payment.medio_id ?? payment.medio ?? '', payment.medio_nombre_snapshot)}</dd></div>
        <div><dt>Importe</dt><dd><strong>{formatMoney(commerce.moneda, payment.importe)}</strong></dd></div><div><dt>Referencia</dt><dd>{payment.referencia || '—'}</dd></div>
        <div><dt>Responsable</dt><dd>{payment.responsable_nombre ?? '—'}</dd></div><div><dt>Caja</dt><dd>{payment.caja_nombre}</dd></div>
        {payment.pedido_numero !== undefined && <div><dt>Atención</dt><dd>#{payment.pedido_numero}{payment.nombre_contacto ? ` · ${payment.nombre_contacto}` : ''}</dd></div>}
        {payment.pago_original_id && <div><dt>Pago original</dt><dd>{payment.pago_original_id}</dd></div>}{payment.motivo && <div><dt>Motivo</dt><dd>{payment.motivo}</dd></div>}
        {payment.efectivo_recibido != null && <div><dt>Efectivo recibido</dt><dd>{formatMoney(commerce.moneda, payment.efectivo_recibido)}</dd></div>}{payment.vuelto != null && <div><dt>Vuelto</dt><dd>{formatMoney(commerce.moneda, payment.vuelto)}</dd></div>}
      </dl>
      <div className="financial-detail-actions"><Link className="button primary" to={{ pathname: `/comercios/${commerce.id}/sucursales/${branchId}/ventas/${payment.pedido_id}`, search: location.search }}>Abrir venta vinculada</Link></div>
    </article>}
  </section>
}

function dateTime(value: string) { const date = new Date(value); return Number.isNaN(date.valueOf()) ? value : date.toLocaleString('es-AR') }
