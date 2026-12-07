import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation, useOutletContext, useParams } from 'react-router-dom'
import type { CommerceAccess } from '../organization/types'
import { serviceApi } from './api'
import type { PaymentMethodOption } from './types'
import { useResource } from '../../shared/hooks/useResource'
import { invalidateBranchResources, useBranchRefresh } from './useBranchRefresh'
import { errorMessage } from '../../shared/api/client'
import { ErrorNotice, Loading, SuccessNotice } from '../../shared/ui/Feedback'
import { formatDateTime } from '../../shared/format'
import { useBranchTimeZone } from '../../shared/timeZone'
import { formatMoney, normalizeMoneyInput } from '../../shared/money'
import { PaymentMethodAdmin, PaymentMethodSelect } from './PaymentMethods'
import { ExpenseForm, ExpenseList, useExpenseCategories } from './Expenses'

const canUseCash = (role: CommerceAccess['rol']) => role === 'propietario' || role === 'encargado' || role === 'cajero'
export function CashPage() {
  const timeZone = useBranchTimeZone()
  const commerce = useOutletContext<CommerceAccess>()
  const { branchId = '' } = useParams()
  const location = useLocation()
  const load = useCallback((signal: AbortSignal) => serviceApi.currentCash(commerce.id, branchId, signal), [commerce.id, branchId])
  const resource = useResource(load)
  useBranchRefresh(commerce.id, branchId, resource.reload)
  const boxesLoad = useCallback((signal: AbortSignal) => serviceApi.cashBoxes(commerce.id, branchId, signal), [commerce.id, branchId])
  const boxesResource = useResource(boxesLoad)
  const paymentMethodsLoad = useCallback((signal: AbortSignal) => serviceApi.paymentMethods(commerce.id, signal), [commerce.id])
  const paymentMethods = useResource(paymentMethodsLoad)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const sessionsLoad = useCallback((signal: AbortSignal) => serviceApi.cashSessions(commerce.id, branchId, { desde: from, hasta: to, page, page_size: 20 }, signal), [commerce.id, branchId, from, to, page])
  const sessions = useResource(sessionsLoad)
  useBranchRefresh(commerce.id, branchId, sessions.reload)
  useBranchRefresh(commerce.id, branchId, paymentMethods.reload)
  const [openingBalance, setOpeningBalance] = useState('0.00')
  const [selectedBoxId, setSelectedBoxId] = useState('')
  const [declaredCash, setDeclaredCash] = useState('')
  const [confirmClose, setConfirmClose] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [expensesVersion, setExpensesVersion] = useState(0)
  const expenseCategories = useExpenseCategories(commerce.id, branchId, canUseCash(commerce.rol))
  const cash = resource.data
  const boxes = boxesResource.data?.cajas.filter(box => box.activo) ?? []
  useEffect(() => { if (!selectedBoxId && boxes.length === 1) setSelectedBoxId(boxes[0].id) }, [boxes, selectedBoxId])
  async function open(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return
    setBusy(true); setError(''); setNotice('')
    try { await serviceApi.openCash(commerce.id, branchId, { saldo_inicial: normalizeMoneyInput(openingBalance), ...(boxes.length > 1 && selectedBoxId ? { caja_id: selectedBoxId } : {}) }); setNotice('Caja abierta.'); resource.reload() }
    catch (reason) { setError(errorMessage(reason)) } finally { setBusy(false) }
  }
  async function close(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy || !cash) return
    setBusy(true); setError(''); setNotice('')
    try { await serviceApi.closeCash(commerce.id, branchId, { efectivo_declarado: normalizeMoneyInput(declaredCash), version_esperada: cash.version, sesion_id: cash.sesion_id }); setNotice('Caja cerrada. El arqueo quedó guardado.'); setConfirmClose(false); resource.reload(); sessions.reload() }
    catch (reason) { setError(errorMessage(reason)) } finally { setBusy(false) }
  }
  if (!canUseCash(commerce.rol)) return <section className="service-page"><div className="page-heading"><div><span className="eyebrow">Ventas y caja</span><h1>Caja</h1><p className="muted">La caja está disponible para propietario, encargado y cajero.</p></div></div><Link className="button secondary" to={{ pathname: `/comercios/${commerce.id}/sucursales/${branchId}/mesas`, search: location.search }}>Volver a mesas</Link></section>
  return <section className="service-page cash-page">
    <div className="page-heading"><div><span className="eyebrow">Ventas y caja</span><h1>Caja</h1><p className="muted">Sesión de caja para registrar cobros de esta sucursal.</p></div><button className="button secondary" onClick={resource.reload}>Actualizar</button></div>
    {notice && <SuccessNotice message={notice} />}{error && <ErrorNotice message={error} retry={resource.reload} />}
    {resource.loading && <Loading label="Consultando caja…" />}{resource.error && <ErrorNotice message={resource.error} retry={resource.reload} />}
    {paymentMethods.error && <ErrorNotice message={paymentMethods.error} retry={paymentMethods.reload} />}
    {boxesResource.error && !cash && <ErrorNotice message={boxesResource.error} retry={boxesResource.reload} />}
    {resource.data !== undefined && (cash ? <article className="panel cash-session-card"><div><span className="eyebrow">Sesión abierta</span><h2>{cash.nombre}</h2><p className="muted">Sesión abierta {formatDateTime(cash.abierta_en, timeZone)}</p></div><dl className="account-summary"><div><dt>Saldo inicial</dt><dd>{formatMoney(commerce.moneda, cash.saldo_inicial)}</dd></div><div><dt>Efectivo esperado</dt><dd>{formatMoney(commerce.moneda, cash.efectivo_esperado)}</dd></div></dl><p className="field-hint">Los cobros desde las mesas se registran en esta sesión.</p><div className="cash-session-actions"><Link className="button secondary" to={{ pathname: `/comercios/${commerce.id}/sucursales/${branchId}/mesas`, search: location.search }}>Volver al plano de mesas</Link><button className="button danger" onClick={() => { setDeclaredCash(''); setConfirmClose(true) }}>Cerrar caja y arqueo</button></div>{canUseCash(commerce.rol) && <CashManualMovement commerceId={commerce.id} branchId={branchId} currency={commerce.moneda} sessionId={cash.sesion_id} version={cash.version} methods={paymentMethods.data?.medios ?? []} onSaved={() => { setNotice('Movimiento de caja registrado.'); resource.reload(); sessions.reload() }} />}{canUseCash(commerce.rol) && <ExpenseForm commerceId={commerce.id} branchId={branchId} currency={commerce.moneda} sessionId={cash.sesion_id} version={cash.version} methods={paymentMethods.data?.medios ?? []} categories={expenseCategories.data ?? []} onSaved={expense => { setNotice(`Gasto registrado: ${expense.concepto}.`); resource.reload(); sessions.reload(); setExpensesVersion(value => value + 1) }} />}{confirmClose && <form className="cash-close-form" onSubmit={close}><h3>Cierre de caja</h3><p className="muted">Contá el efectivo disponible e ingresá el total. El sistema calcula la diferencia contra el efectivo esperado.</p><label htmlFor="cash-declared">Efectivo declarado</label><input id="cash-declared" inputMode="decimal" pattern="\d+(\.\d{1,2})?" value={declaredCash} onChange={event => setDeclaredCash(event.target.value)} required /><div className="form-actions"><button type="button" className="button secondary" onClick={() => setConfirmClose(false)}>Cancelar</button><button className="button danger" disabled={busy}>{busy ? 'Cerrando…' : 'Confirmar cierre'}</button></div></form>}</article> : <article className="panel cash-open-card"><span className="eyebrow">Sin sesión abierta</span><h2>Abrir caja</h2><p className="muted">Ingresá el saldo inicial contado antes de comenzar a cobrar.</p><form onSubmit={open}>{boxes.length > 1 && <><label htmlFor="cash-box-select">Caja</label><select id="cash-box-select" value={selectedBoxId} onChange={event => setSelectedBoxId(event.target.value)} required><option value="">Seleccioná una caja</option>{boxes.map(box => <option key={box.id} value={box.id}>{box.nombre}</option>)}</select></>}{boxes.length === 1 && <p className="field-hint">Caja: {boxes[0].nombre}</p>}<label htmlFor="cash-opening-balance">Saldo inicial</label><input id="cash-opening-balance" inputMode="decimal" pattern="\d+(\.\d{1,2})?" value={openingBalance} onChange={event => setOpeningBalance(event.target.value)} required /><div className="form-actions"><Link className="button secondary" to={{ pathname: `/comercios/${commerce.id}/sucursales/${branchId}/mesas`, search: location.search }}>Volver a mesas</Link><button className="button primary" disabled={busy || boxesResource.loading || boxes.length > 1 && !selectedBoxId}>{busy ? 'Abriendo…' : 'Abrir caja'}</button></div></form></article>)}
    <CashSessionHistory rows={sessions.data?.items ?? []} loading={sessions.loading} error={sessions.error} reload={sessions.reload} commerceId={commerce.id} branchId={branchId} currency={commerce.moneda} search={location.search} from={from} to={to} page={page} total={sessions.data?.total ?? 0} onFrom={value => { setFrom(value); setPage(1) }} onTo={value => { setTo(value); setPage(1) }} onPage={setPage} />
    {expenseCategories.error && <ErrorNotice message={expenseCategories.error} retry={expenseCategories.reload} />}
    <ExpenseList title="Gastos" commerceId={commerce.id} branchId={branchId} currency={commerce.moneda} categories={expenseCategories.data ?? []} showFilters canRevert refreshKey={expensesVersion} onReverted={() => { resource.reload(); sessions.reload() }} />
    {canManageMethods(commerce.rol) && paymentMethods.data && <PaymentMethodAdmin commerceId={commerce.id} methods={paymentMethods.data.medios} onSaved={() => { paymentMethods.reload(); invalidateBranchResources(commerce.id, branchId) }} />}
  </section>
}

const canManageMethods = (role: CommerceAccess['rol']) => role === 'propietario' || role === 'encargado'

function CashSessionHistory({ rows, loading, error, reload, commerceId, branchId, currency, search, from, to, page, total, onFrom, onTo, onPage }: { rows: import('./types').CashSessionSummary[]; loading: boolean; error?: string; reload: () => void; commerceId: string; branchId: string; currency: string; search: string; from: string; to: string; page: number; total: number; onFrom: (value: string) => void; onTo: (value: string) => void; onPage: (page: number) => void }) {
  const timeZone = useBranchTimeZone()
  const pages = Math.max(1, Math.ceil(total / 20))
  return <section className="financial-section cash-history"><div className="page-heading"><div><span className="eyebrow">Caja</span><h2>Sesiones</h2><p className="muted">Historial y arqueos guardados.</p></div></div>
    <div className="financial-filters"><div><label htmlFor="cash-from">Desde</label><input id="cash-from" type="date" value={from} onChange={event => onFrom(event.target.value)} /></div><div><label htmlFor="cash-to">Hasta</label><input id="cash-to" type="date" value={to} onChange={event => onTo(event.target.value)} /></div></div>
    {loading && <Loading label="Cargando sesiones…" />}{error && <ErrorNotice message={error} retry={reload} />}
    {rows.length > 0 && <div className="financial-table-wrap"><table className="financial-table"><thead><tr><th>Caja</th><th>Estado</th><th>Abierta</th><th>Cerrada</th><th>Saldo inicial</th><th>Efectivo esperado</th><th>Declarado</th><th>Diferencia</th></tr></thead><tbody>{rows.map(session => <tr key={session.id}><td><Link to={{ pathname: `/comercios/${commerceId}/sucursales/${branchId}/caja/sesiones/${session.id}`, search }}><strong>{session.caja_nombre}</strong></Link></td><td>{session.estado}</td><td>{formatDateTime(session.abierta_en, timeZone)}</td><td>{session.cerrada_en ? formatDateTime(session.cerrada_en, timeZone) : '—'}</td><td>{formatMoney(currency, session.saldo_inicial)}</td><td>{formatMoney(currency, session.esperado)}</td><td>{session.declarado ? formatMoney(currency, session.declarado) : '—'}</td><td>{session.diferencia ? formatMoney(currency, session.diferencia) : '—'}</td></tr>)}</tbody></table></div>}
    {!loading && !error && !rows.length && <p className="muted">No hay sesiones de caja para ese período.</p>}
    <div className="financial-pagination"><span>{total} sesiones · Página {page} de {pages}</span><div><button className="button secondary" disabled={page <= 1 || loading} onClick={() => onPage(Math.max(1, page - 1))}>Anterior</button><button className="button secondary" disabled={page >= pages || loading} onClick={() => onPage(Math.min(pages, page + 1))}>Siguiente</button></div></div>
  </section>
}

function CashManualMovement({ commerceId, branchId, currency, sessionId, version, methods, onSaved }: { commerceId: string; branchId: string; currency: string; sessionId: string; version: number; methods: PaymentMethodOption[]; onSaved: () => void }) {
  const [type, setType] = useState<'ingreso' | 'egreso'>('ingreso')
  const [mediumId, setMediumId] = useState('')
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [reference, setReference] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { if (!methods.some(method => method.id === mediumId && method.activo)) setMediumId(methods.find(method => method.activo)?.id ?? '') }, [methods, mediumId])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy || !mediumId) return
    setBusy(true); setError('')
    try { await serviceApi.cashMovement(commerceId, branchId, { sesion_id: sessionId, version_esperada: version, tipo: type, medio_id: mediumId, importe: normalizeMoneyInput(amount), motivo: reason.trim(), ...(reference.trim() ? { referencia: reference.trim() } : {}) }); setAmount(''); setReason(''); setReference(''); onSaved() }
    catch (cause) { setError(errorMessage(cause)) } finally { setBusy(false) }
  }
  return <form className="cash-manual-form" onSubmit={submit}><h3>Ingreso o egreso manual</h3><p className="small muted">Se registra en esta sesión con su motivo, sin crear una venta.</p>{error && <ErrorNotice message={error} />}<div className="cash-manual-fields"><div><label htmlFor="cash-movement-type">Movimiento</label><select id="cash-movement-type" value={type} onChange={event => setType(event.target.value as typeof type)}><option value="ingreso">Ingreso</option><option value="egreso">Egreso</option></select></div><div><PaymentMethodSelect id="cash-movement-medium" value={mediumId} methods={methods} onChange={setMediumId} /></div><div><label htmlFor="cash-movement-amount">Importe ({currency})</label><input id="cash-movement-amount" inputMode="decimal" pattern="\d+(\.\d{1,2})?" value={amount} onChange={event => setAmount(event.target.value)} required /></div><div><label htmlFor="cash-movement-reason">Motivo</label><input id="cash-movement-reason" value={reason} onChange={event => setReason(event.target.value)} minLength={3} maxLength={240} required /></div><div><label htmlFor="cash-movement-reference">Referencia <span className="optional">(opcional)</span></label><input id="cash-movement-reference" value={reference} onChange={event => setReference(event.target.value)} maxLength={120} /></div></div><button className="button secondary" disabled={busy || !mediumId}>{busy ? 'Guardando…' : `Registrar ${type}`}</button></form>
}


