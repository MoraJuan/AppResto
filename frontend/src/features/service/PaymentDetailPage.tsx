import { useCallback, useState, type FormEvent } from 'react'
import { Link, useLocation, useOutletContext, useParams } from 'react-router-dom'
import type { CommerceAccess } from '../organization/types'
import type { FinancialPaymentDetail } from './types'
import { serviceApi } from './api'
import { useResource } from '../../shared/hooks/useResource'
import { ErrorNotice, Loading, SuccessNotice } from '../../shared/ui/Feedback'
import { formatDateTime } from '../../shared/format'
import { useBranchTimeZone } from '../../shared/timeZone'
import { Modal } from '../../shared/ui/Modal'
import { errorMessage } from '../../shared/api/client'
import { compareMoney, formatMoney, formatMoneyAmount, parseMoney, roundMoney } from '../../shared/money'
import { PaymentMethodSelect, paymentMethodLabel } from './PaymentMethods'

// Refunds follow the order-cancellation permission: owner and manager only.
const canRefund = (role: CommerceAccess['rol']) => role === 'propietario' || role === 'encargado'

export function PaymentDetailPage() {
  const timeZone = useBranchTimeZone()
  const commerce = useOutletContext<CommerceAccess>()
  const { branchId = '', pagoId = '' } = useParams()
  const location = useLocation()
  const load = useCallback((signal: AbortSignal) => serviceApi.financialPayment(commerce.id, branchId, pagoId, signal), [commerce.id, branchId, pagoId])
  const resource = useResource(load)
  const payment = resource.data
  const [refundOpen, setRefundOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const refundable = payment?.tipo === 'cobro' && compareMoney(payment.reembolsable, 0n) > 0
  const linkTo = (pathname: string) => ({ pathname: `/comercios/${commerce.id}/sucursales/${branchId}${pathname}`, search: location.search })
  return <section className="service-page financial-page">
    <div className="page-heading"><div><span className="eyebrow">Ventas y caja · Pago</span><h1>Pago</h1><p className="muted">Registro financiero persistido.</p></div><Link className="button secondary" to={linkTo('/cobros')}>Volver a cobros</Link></div>
    {notice && <SuccessNotice message={notice} />}
    {resource.loading && <Loading label="Cargando pago…" />}{resource.error && <ErrorNotice message={resource.error} retry={resource.reload} />}
    {payment && <article className="financial-detail panel">
      <dl className="financial-facts">
        <div><dt>Estado</dt><dd>{payment.estado}</dd></div><div><dt>Tipo</dt><dd>{payment.tipo}</dd></div>
        <div><dt>Fecha</dt><dd>{formatDateTime(payment.fecha, timeZone)}</dd></div><div><dt>Medio</dt><dd>{paymentMethodLabel(payment.medio_nombre_snapshot)}</dd></div>
        <div><dt>Importe</dt><dd><strong>{formatMoney(commerce.moneda, payment.importe)}</strong></dd></div><div><dt>Referencia</dt><dd>{payment.referencia || '—'}</dd></div>
        <div><dt>Responsable</dt><dd>{payment.responsable_nombre ?? '—'}</dd></div><div><dt>Caja</dt><dd>{payment.caja_nombre}</dd></div>
        {payment.pedido_numero !== undefined && <div><dt>Atención</dt><dd>#{payment.pedido_numero}{payment.nombre_contacto ? ` · ${payment.nombre_contacto}` : ''}</dd></div>}
        {payment.pago_original_id && <div><dt>Pago original</dt><dd><Link to={linkTo(`/pagos/${payment.pago_original_id}`)}>{payment.pago_original_id}</Link></dd></div>}{payment.motivo && <div><dt>Motivo</dt><dd>{payment.motivo}</dd></div>}
        {payment.efectivo_recibido != null && <div><dt>Efectivo recibido</dt><dd>{formatMoney(commerce.moneda, payment.efectivo_recibido)}</dd></div>}{payment.vuelto != null && <div><dt>Vuelto</dt><dd>{formatMoney(commerce.moneda, payment.vuelto)}</dd></div>}
        {payment.reembolsado !== undefined && <div><dt>Reembolsado</dt><dd>{formatMoney(commerce.moneda, payment.reembolsado)}</dd></div>}
        {payment.reembolsable !== undefined && <div><dt>Disponible para reembolsar</dt><dd>{formatMoney(commerce.moneda, payment.reembolsable)}</dd></div>}
      </dl>
      {payment.reembolsos && payment.reembolsos.length > 0 && <section className="financial-section"><div className="panel-heading"><h2>Reembolsos</h2><span className="badge">{payment.reembolsos.length}</span></div><div className="financial-table-wrap"><table className="financial-table"><thead><tr><th>Fecha</th><th>Reembolso</th><th>Motivo</th><th>Medio</th><th>Importe</th></tr></thead><tbody>{payment.reembolsos.map(refund => <tr key={refund.id}><td>{formatDateTime(refund.fecha, timeZone)}</td><td><Link to={linkTo(`/pagos/${refund.id}`)}>{refund.id.slice(0, 8)}</Link></td><td>{refund.motivo}</td><td>{paymentMethodLabel(refund.medio_nombre_snapshot)}</td><td>{formatMoney(commerce.moneda, refund.importe)}</td></tr>)}</tbody></table></div></section>}
      <div className="financial-detail-actions">
        {refundable && canRefund(commerce.rol) && <button className="button danger" type="button" onClick={() => { setNotice(''); setRefundOpen(true) }}>Reembolsar</button>}
        <Link className="button primary" to={linkTo(`/ventas/${payment.pedido_id}`)}>Abrir venta vinculada</Link>
      </div>
    </article>}
    {refundOpen && payment && <RefundDialog commerce={commerce} branchId={branchId} payment={payment} onClose={() => setRefundOpen(false)} onRefunded={() => { setRefundOpen(false); setNotice('Reembolso registrado.'); resource.reload() }} />}
  </section>
}

function RefundDialog({ commerce, branchId, payment, onClose, onRefunded }: { commerce: CommerceAccess; branchId: string; payment: FinancialPaymentDetail; onClose: () => void; onRefunded: () => void }) {
  const remaining = payment.reembolsable ?? '0'
  const [amount, setAmount] = useState(formatMoneyAmount(remaining))
  const [reason, setReason] = useState('')
  const [medium, setMedium] = useState(payment.medio_id ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const loadMethods = useCallback((signal: AbortSignal) => serviceApi.paymentMethods(commerce.id, signal), [commerce.id])
  const methods = useResource(loadMethods)
  const parsed = parseMoney(amount)
  // pago.importe has two decimals: the server rounds half-up, so validate the rounded value.
  const rounded = parsed === null ? null : roundMoney(parsed, 2)
  const amountError = rounded === null || rounded <= 0n ? 'Ingresá un importe mayor a cero.' : compareMoney(rounded, remaining) > 0 ? `El reembolso no puede superar ${formatMoney(commerce.moneda, remaining)}.` : ''
  const valid = !amountError && reason.trim().length >= 3 && medium !== ''
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!valid || rounded === null) return
    setBusy(true)
    setError('')
    try {
      await serviceApi.refundPayment(commerce.id, branchId, payment.id, { importe: formatMoneyAmount(rounded), motivo: reason.trim(), medio_id: medium })
      onRefunded()
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setBusy(false)
    }
  }
  return <Modal title="Reembolsar pago" onClose={onClose} busy={busy}>
    <form onSubmit={submit} noValidate>
      <p className="muted">Disponible para reembolsar: <strong>{formatMoney(commerce.moneda, remaining)}</strong></p>
      <label htmlFor="refund-amount">Importe a reembolsar</label>
      <input id="refund-amount" inputMode="decimal" autoComplete="off" value={amount} onChange={event => setAmount(event.target.value)} aria-invalid={Boolean(amountError)} aria-describedby="refund-amount-hint" autoFocus />
      <span id="refund-amount-hint" className="field-hint">{amountError || 'Total o parcial, hasta lo que queda del pago.'}</span>
      <PaymentMethodSelect id="refund-medium" value={medium} methods={methods.data?.medios ?? []} onChange={setMedium} disabled={busy || methods.loading} />
      <label htmlFor="refund-reason">Motivo</label>
      <textarea id="refund-reason" required minLength={3} maxLength={500} value={reason} onChange={event => setReason(event.target.value)} />
      {methods.error && <ErrorNotice message={methods.error} retry={methods.reload} />}
      {error && <ErrorNotice message={error} />}
      <div className="form-actions"><button className="button secondary" type="button" onClick={onClose} disabled={busy}>Volver</button><button className="button danger" type="submit" disabled={busy || !valid}>{busy ? 'Reembolsando…' : 'Confirmar reembolso'}</button></div>
    </form>
  </Modal>
}


