import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { serviceApi } from './api'
import type { Expense, ExpenseCategory, ExpensePage, ExpenseState, PaymentMethodOption } from './types'
import { useCursorList } from '../inventory/useCursorList'
import { useResource } from '../../shared/hooks/useResource'
import { errorMessage } from '../../shared/api/client'
import { ErrorNotice, Loading, SuccessNotice } from '../../shared/ui/Feedback'
import { formatDateTime } from '../../shared/format'
import { useBranchTimeZone } from '../../shared/timeZone'
import { formatMoney, normalizeMoneyInput } from '../../shared/money'

export function useExpenseCategories(commerceId: string, branchId: string, enabled: boolean) {
  const load = useCallback((signal: AbortSignal) => enabled ? serviceApi.expenseCategories(commerceId, branchId, signal) : Promise.resolve([] as ExpenseCategory[]), [commerceId, branchId, enabled])
  return useResource(load)
}

function categoryName(categories: ExpenseCategory[], code: string) {
  return categories.find(category => category.codigo === code)?.nombre ?? code
}

export function ExpenseForm({ commerceId, branchId, currency, sessionId, version, methods, categories, onSaved }: { commerceId: string; branchId: string; currency: string; sessionId: string; version: number; methods: PaymentMethodOption[]; categories: ExpenseCategory[]; onSaved: (expense: Expense) => void }) {
  const [concept, setConcept] = useState('')
  const [category, setCategory] = useState('')
  const [mediumId, setMediumId] = useState('')
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const activeMethods = methods.filter(method => method.activo)
  useEffect(() => { if (!methods.some(method => method.id === mediumId && method.activo)) setMediumId(methods.find(method => method.activo && method.clase === 'efectivo')?.id ?? methods.find(method => method.activo)?.id ?? '') }, [methods, mediumId])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy || !mediumId || !category) return
    setBusy(true); setError('')
    try {
      const expense = await serviceApi.registerExpense(commerceId, branchId, { sesion_id: sessionId, version_esperada: version, concepto: concept.trim(), categoria: category, medio_id: mediumId, importe: normalizeMoneyInput(amount) })
      setConcept(''); setAmount(''); setCategory(''); onSaved(expense)
    } catch (cause) { setError(errorMessage(cause)) } finally { setBusy(false) }
  }
  return <form className="cash-manual-form cash-expense-form" onSubmit={submit} aria-labelledby="cash-expense-title">
    <h3 id="cash-expense-title">Registrar gasto</h3>
    <p className="small muted">Gasto ya pagado. Si sale del efectivo, baja el efectivo esperado de esta sesión.</p>
    {error && <ErrorNotice message={error} />}
    <div className="cash-manual-fields">
      <div><label htmlFor="cash-expense-concept">Concepto</label><input id="cash-expense-concept" value={concept} onChange={event => setConcept(event.target.value)} maxLength={160} required /></div>
      <div><label htmlFor="cash-expense-category">Categoría</label><select id="cash-expense-category" value={category} onChange={event => setCategory(event.target.value)} required><option value="">Seleccioná una categoría</option>{categories.map(option => <option key={option.codigo} value={option.codigo}>{option.nombre}</option>)}</select></div>
      <div><label htmlFor="cash-expense-medium">Pagado con</label><select id="cash-expense-medium" value={mediumId} onChange={event => setMediumId(event.target.value)} disabled={!activeMethods.length} required><option value="">Seleccioná un medio</option>{activeMethods.map(method => <option key={method.id} value={method.id}>{method.nombre}{method.clase === 'efectivo' ? ' · Efectivo' : ''}</option>)}</select></div>
      <div><label htmlFor="cash-expense-amount">Monto del gasto ({currency})</label><input id="cash-expense-amount" inputMode="decimal" pattern="\d+([.,]\d{1,2})?" value={amount} onChange={event => setAmount(event.target.value)} required /></div>
    </div>
    <button className="button secondary" disabled={busy || !mediumId || !categories.length}>{busy ? 'Guardando…' : 'Registrar gasto'}</button>
  </form>
}

export function ExpenseList({ commerceId, branchId, currency, categories, sessionId, showFilters = false, canRevert = false, refreshKey = 0, title, onReverted }: { commerceId: string; branchId: string; currency: string; categories: ExpenseCategory[]; sessionId?: string; showFilters?: boolean; canRevert?: boolean; refreshKey?: number; title: string; onReverted?: () => void }) {
  const timeZone = useBranchTimeZone()
  const [category, setCategory] = useState('')
  const [state, setState] = useState<ExpenseState | ''>('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [reverting, setReverting] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const load = useCallback((cursor: string | undefined, signal: AbortSignal) => {
    void refreshKey
    return serviceApi.expenses(commerceId, branchId, { categoria: category, estado: state, desde: from, hasta: to, sesion_id: sessionId, limite: 20 }, cursor, signal)
  }, [commerceId, branchId, category, state, from, to, sessionId, refreshKey])
  const list = useCursorList<Expense, ExpensePage>(load)
  const rows = list.data?.items ?? []
  const totals = list.data?.totales
  async function revert(event: FormEvent<HTMLFormElement>, expense: Expense) {
    event.preventDefault(); if (busy) return
    setBusy(true); setError(''); setNotice('')
    try { await serviceApi.revertExpense(commerceId, branchId, expense.id, { motivo: reason.trim() }); setReverting(''); setReason(''); setNotice('Gasto revertido.'); list.reload(); onReverted?.() }
    catch (cause) { setError(errorMessage(cause)) } finally { setBusy(false) }
  }
  return <section className="financial-section expense-list" aria-label={title}>
    <div className="panel-heading"><h2>{title}</h2>{totals && <span className="badge">{formatMoney(currency, totals.total)}</span>}</div>
    {showFilters && <div className="financial-filters">
      <div><label htmlFor="expense-filter-category">Filtrar categoría</label><select id="expense-filter-category" value={category} onChange={event => setCategory(event.target.value)}><option value="">Todas</option>{categories.map(option => <option key={option.codigo} value={option.codigo}>{option.nombre}</option>)}</select></div>
      <div><label htmlFor="expense-filter-state">Estado del gasto</label><select id="expense-filter-state" value={state} onChange={event => setState(event.target.value as ExpenseState | '')}><option value="">Todos</option><option value="vigente">Vigentes</option><option value="revertido">Revertidos</option></select></div>
      <div><label htmlFor="expense-filter-from">Día inicial</label><input id="expense-filter-from" type="date" value={from} onChange={event => setFrom(event.target.value)} /></div>
      <div><label htmlFor="expense-filter-to">Día final</label><input id="expense-filter-to" type="date" value={to} onChange={event => setTo(event.target.value)} /></div>
    </div>}
    {notice && <SuccessNotice message={notice} />}{error && <ErrorNotice message={error} />}
    {list.loading && <Loading label="Cargando gastos…" />}{list.error && <ErrorNotice message={list.error} retry={list.reload} />}
    {totals && totals.por_categoria.length > 0 && <div className="financial-table-wrap"><table className="financial-table expense-totals"><caption>Total por categoría (sin gastos revertidos)</caption><thead><tr><th>Categoría</th><th>Gastos</th><th>Total</th></tr></thead><tbody>{totals.por_categoria.map(row => <tr key={row.categoria}><td>{categoryName(categories, row.categoria)}</td><td>{row.cantidad}</td><td>{formatMoney(currency, row.total)}</td></tr>)}</tbody></table></div>}
    {rows.length > 0 && <div className="financial-table-wrap"><table className="financial-table expense-table"><thead><tr><th>Fecha</th><th>Concepto</th><th>Categoría</th><th>Medio</th><th>Importe</th><th>Estado</th>{canRevert && <th>Acciones</th>}</tr></thead><tbody>{rows.map(expense => <tr key={expense.id}>
      <td>{formatDateTime(expense.fecha, timeZone)}</td>
      <td>{expense.concepto}{expense.responsable_nombre ? <span className="small muted"> · {expense.responsable_nombre}</span> : null}</td>
      <td>{categoryName(categories, expense.categoria)}</td>
      <td>{expense.medio_nombre_snapshot}</td>
      <td>{formatMoney(currency, expense.importe)}</td>
      <td>{expense.estado === 'revertido' ? <>Revertido{expense.reversion ? <span className="small muted"> · {expense.reversion.motivo}</span> : null}</> : 'Vigente'}</td>
      {canRevert && <td>{expense.estado === 'vigente' && (reverting === expense.id
        ? <form className="expense-revert-form" onSubmit={event => revert(event, expense)}><label htmlFor={`expense-revert-${expense.id}`}>Motivo de la reversión</label><input id={`expense-revert-${expense.id}`} value={reason} onChange={event => setReason(event.target.value)} minLength={3} maxLength={240} required /><div className="form-actions"><button type="button" className="button secondary" onClick={() => { setReverting(''); setReason('') }}>Cancelar</button><button className="button danger" disabled={busy || reason.trim().length < 3}>{busy ? 'Revirtiendo…' : 'Confirmar reversión'}</button></div></form>
        : <button className="button secondary" onClick={() => { setReverting(expense.id); setReason(''); setError(''); setNotice('') }}>Revertir</button>)}</td>}
    </tr>)}</tbody></table></div>}
    {!list.loading && !list.error && !rows.length && <p className="muted">No hay gastos para mostrar.</p>}
    {list.data?.siguiente_cursor && <button className="button secondary" disabled={list.loadingMore} onClick={() => { void list.loadMore() }}>{list.loadingMore ? 'Cargando…' : 'Cargar más gastos'}</button>}
  </section>
}


