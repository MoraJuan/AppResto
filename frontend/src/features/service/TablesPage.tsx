import { useCallback, useState, type FormEvent } from 'react'
import { useOutletContext, useParams } from 'react-router-dom'
import { serviceApi } from './api'
import type { Table, ServiceState } from './types'
import type { CommerceAccess } from '../organization/types'
import { useResource } from '../../shared/hooks/useResource'
import { useBranchRefresh } from './useBranchRefresh'
import { ApiError, errorMessage } from '../../shared/api/client'
import { ErrorNotice, Loading } from '../../shared/ui/Feedback'
import { Modal } from '../../shared/ui/Modal'

const serviceLabels: Record<ServiceState, string> = { habilitada: 'Habilitada', limpieza: 'Limpieza', fuera_servicio: 'Fuera de servicio' }
const canManage = (role: CommerceAccess['rol']) => role === 'propietario' || role === 'encargado'

export function TablesPage() {
  const commerce = useOutletContext<CommerceAccess>()
  const { branchId = '' } = useParams()
  return <TablesWorkspace key={`${commerce.id}:${branchId}`} commerce={commerce} branchId={branchId} />
}
function TablesWorkspace({ commerce, branchId }: { commerce: CommerceAccess; branchId: string }) {
  const load = useCallback((signal: AbortSignal) => serviceApi.tables(commerce.id, branchId, signal), [commerce.id, branchId])
  const resource = useResource(load)
  useBranchRefresh(commerce.id, branchId, resource.reload)
  const [editor, setEditor] = useState<Table | 'new' | null>(null)
  const [notice, setNotice] = useState('')
  const owner = canManage(commerce.rol)
  const tables = [...(resource.data ?? [])].sort((a, b) => a.numero - b.numero)
  return <section className="service-page">
    <div className="page-heading"><div><span className="eyebrow">OPERACIÓN</span><h1>Mesas</h1><p className="muted">Estado de servicio y ocupación de {tables.length} {tables.length === 1 ? 'mesa' : 'mesas'}.</p></div>{owner && <button className="button primary" onClick={() => setEditor('new')}>Nueva mesa</button>}</div>
    {notice && <div className="notice success" role="status">{notice}</div>}
    {resource.loading && <Loading />}{resource.error && <ErrorNotice message={resource.error} retry={resource.reload} />}
    {resource.data && (tables.length ? <div className="table-grid">{tables.map(table => {
      const openOrder = table.ocupacion || table.pedido_abierto || table.pedido_abierto_id || null
      const occupied = Boolean(openOrder)
      const orderNumber = typeof openOrder === 'object' && openOrder !== null ? openOrder.numero : undefined
      return <article className={`table-card panel ${occupied ? 'occupied' : ''}`} key={table.id}>
        <div className="table-card-heading"><div><span className="eyebrow">MESA</span><h2>{table.numero}</h2></div><span className={`badge ${table.activo ? 'active' : 'inactive'}`}>{table.activo ? 'Activa' : 'Inactiva'}</span></div>
        <dl className="table-facts"><div><dt>Capacidad</dt><dd>{table.capacidad} personas</dd></div><div><dt>Servicio</dt><dd>{serviceLabels[table.estado_servicio] ?? table.estado_servicio}</dd></div><div><dt>Ocupación</dt><dd>{occupied ? `Ocupada${orderNumber ? ` · Pedido ${orderNumber}` : ''}` : 'Libre'}</dd></div></dl>
        {owner && <button className="button secondary full" disabled={occupied} title={occupied ? 'La mesa está asociada a un pedido abierto.' : undefined} onClick={() => setEditor(table)}>{occupied ? 'Mesa ocupada' : 'Editar mesa'}</button>}
      </article>
    })}</div> : <div className="empty-state"><h2>Todavía no hay mesas</h2><p>{owner ? 'Agregá una mesa para comenzar a tomar pedidos de salón.' : 'El propietario o encargado puede administrar las mesas.'}</p></div>)}
    {editor && <TableForm key={editor === 'new' ? 'new' : editor.id} commerceId={commerce.id} branchId={branchId} table={editor === 'new' ? undefined : editor} onClose={() => setEditor(null)} onSaved={() => { setEditor(null); setNotice(editor === 'new' ? 'Mesa creada.' : 'Mesa actualizada.'); resource.reload() }} />}
  </section>
}

function TableForm({ commerceId, branchId, table, onClose, onSaved }: { commerceId: string; branchId: string; table?: Table; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [uncertain, setUncertain] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return
    const data = new FormData(event.currentTarget)
    const body = { numero: Number(data.get('numero')), capacidad: Number(data.get('capacidad')), estado_servicio: String(data.get('estado_servicio')) as ServiceState, activo: data.get('activo') === 'on' }
    setBusy(true); setError('')
    try {
      if (table) await serviceApi.updateTable(commerceId, branchId, table.id, body)
      else await serviceApi.createTable(commerceId, branchId, body)
      onSaved()
    } catch (e) { setUncertain(e instanceof ApiError && (e.status === 0 || e.status >= 500)); setError(errorMessage(e)) } finally { setBusy(false) }
  }
  return <Modal title={table ? `Editar mesa ${table.numero}` : 'Nueva mesa'} onClose={onClose} busy={busy}><form onSubmit={submit}>{error && <ErrorNotice message={error} />}<fieldset disabled={busy}>
    <label htmlFor="table-number">Número</label><input id="table-number" name="numero" type="number" min="1" step="1" defaultValue={table?.numero ?? ''} required autoFocus />
    <label htmlFor="table-capacity">Capacidad</label><input id="table-capacity" name="capacidad" type="number" min="1" max="1000" step="1" defaultValue={table?.capacidad ?? 2} required />
    <label htmlFor="table-service">Estado de servicio</label><select id="table-service" name="estado_servicio" defaultValue={table?.estado_servicio ?? 'habilitada'}><option value="habilitada">Habilitada</option><option value="limpieza">Limpieza</option><option value="fuera_servicio">Fuera de servicio</option></select>
    <label className="check-field"><input type="checkbox" name="activo" defaultChecked={table?.activo ?? true} />Mesa activa</label>
    {uncertain && <p className="field-hint">La operación puede haberse guardado. Si reintentás con los mismos datos se conservarán la clave y el contenido originales.</p>}
    <div className="form-actions"><button type="button" className="button secondary" onClick={onClose}>Cancelar</button><button className="button primary" type="submit" disabled={busy}>{busy ? 'Guardando…' : uncertain ? 'Reintentar guardado' : table ? 'Guardar cambios' : 'Crear mesa'}</button></div>
  </fieldset></form></Modal>
}
