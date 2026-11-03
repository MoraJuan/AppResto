import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { errorMessage } from '../../shared/api/client'
import { ErrorNotice, Loading } from '../../shared/ui/Feedback'
import { partiesApi, type Customer } from '../inventory/api'
import { useCursorList } from '../inventory/useCursorList'
import './customer-selector.css'

export type CustomerAssignment = {
  pedido_id: string
  cliente_id: string | null
  cliente_nombre_snapshot: string | null
  cliente_telefono_snapshot: string | null
  version: number
}
export type CustomerSelectorProps = {
  commerceId: string
  branchId: string
  orderId: string
  customerId: string | null
  onAssigned: (assignment: CustomerAssignment) => void
}

export function CustomerSelector({ commerceId, branchId, orderId, customerId, onAssigned }: CustomerSelectorProps) {
  const [search, setSearch] = useState('')
  const [selection, setSelection] = useState(customerId ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const load = useCallback((cursor: string | undefined, signal: AbortSignal) => partiesApi.customers(commerceId, branchId, search, cursor, signal), [commerceId, branchId, search])
  const customers = useCursorList(load)
  useEffect(() => setSelection(customerId ?? ''), [customerId])
  const current = customers.data?.items.find(item => item.id === customerId)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || selection === (customerId ?? '')) return
    setBusy(true); setError('')
    try {
      const result = await partiesApi.linkOrderCustomer(commerceId, branchId, orderId, selection || null) as CustomerAssignment
      onAssigned(result)
    } catch (failure) { setError(errorMessage(failure)) }
    finally { setBusy(false) }
  }

  return <form className="customer-selector" onSubmit={submit} aria-label="Asignar cliente al pedido">
    <label>Cliente del pedido<input value={search} onChange={event => setSearch(event.target.value)} placeholder="Buscar cliente por nombre o teléfono" autoComplete="off" /></label>
    {customers.loading && !customers.data && <Loading label="Buscando clientes…" />}
    {customers.error && <ErrorNotice message={customers.error} retry={customers.reload} />}
    {customers.data && <><select aria-label="Seleccionar cliente" value={selection} onChange={event => setSelection(event.target.value)} disabled={busy}>
      <option value="">Sin cliente asociado</option>
      {customerId && !customers.data.items.some(item => item.id === customerId) && <option value={customerId}>{current?.nombre ?? 'Cliente asignado'}</option>}
      {customers.data.items.map((customer: Customer) => <option key={customer.id} value={customer.id}>{customer.nombre}{customer.telefono ? ` · ${customer.telefono}` : ''}{!customer.activo ? ' · Inactivo' : ''}</option>)}
    </select>
    {customers.data.siguiente_cursor && <button type="button" className="customer-selector-more" disabled={customers.loadingMore} onClick={() => void customers.loadMore()}>{customers.loadingMore ? 'Cargando…' : 'Cargar más clientes'}</button>}
    <div className="customer-selector-actions"><span>{customerId ? `Asignado: ${current?.nombre ?? 'cliente actual'}` : 'La asignación guarda una copia de nombre y teléfono.'}</span><button className="customer-selector-button" disabled={busy || selection === (customerId ?? '')}>{busy ? 'Guardando…' : 'Guardar cliente'}</button></div></>}
    {error && <ErrorNotice message={error} />}
  </form>
}
