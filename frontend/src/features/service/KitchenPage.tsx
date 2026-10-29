import { useCallback, useState } from 'react'
import { useOutletContext, useParams } from 'react-router-dom'
import type { CommerceAccess } from '../organization/types'
import { serviceApi } from './api'
import type { KitchenState } from './types'
import { useResource } from '../../shared/hooks/useResource'
import { useBranchRefresh } from './useBranchRefresh'
import { ApiError, errorMessage } from '../../shared/api/client'
import { ErrorNotice, Loading } from '../../shared/ui/Feedback'

const label: Record<KitchenState, string> = { sin_enviar: 'Sin enviar', pendiente: 'Pendiente', en_preparacion: 'En preparación', listo: 'Listo', entregado: 'Entregado', cancelado: 'Anulado' }
const canHandoff = (role: CommerceAccess['rol']) => role === 'propietario' || role === 'encargado' || role === 'mozo'
export function KitchenPage() {
  const commerce = useOutletContext<CommerceAccess>()
  const { branchId = '' } = useParams()
  return <KitchenWorkspace key={`${commerce.id}:${branchId}`} commerce={commerce} branchId={branchId} />
}
function KitchenWorkspace({ commerce, branchId }: { commerce: CommerceAccess; branchId: string }) {
  const load = useCallback((signal: AbortSignal) => serviceApi.kitchenTickets(commerce.id, branchId, signal), [commerce.id, branchId])
  const resource = useResource(load)
  useBranchRefresh(commerce.id, branchId, resource.reload)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const role = commerce.rol
  const tickets = (resource.data ?? []).filter(ticket => ticket.items.some(item => item.estado === 'activo' && item.estado_cocina !== 'entregado' && item.estado_cocina !== 'cancelado')).sort((a, b) => a.creada_en.localeCompare(b.creada_en))
  async function transition(ticketId: string, itemId: string, state: 'en_preparacion' | 'listo' | 'entregado', version: number) {
    if (busy) return
    setBusy(itemId); setError(''); setNotice('')
    try { await serviceApi.updateKitchenItem(commerce.id, branchId, ticketId, itemId, { estado_cocina: state, version_esperada: version }); setNotice(`Ítem actualizado: ${label[state].toLocaleLowerCase('es')}.`); resource.reload() }
    catch (reason) { setError(reason instanceof ApiError && reason.status === 409 ? 'La comanda cambió en otra pantalla. Actualizamos el estado para que puedas continuar.' : errorMessage(reason)); resource.reload() }
    finally { setBusy('') }
  }
  return <section className="service-page kitchen-page">
    <div className="page-heading"><div><span className="eyebrow">OPERACIÓN · PREPARACIÓN</span><h1>Cocina</h1><p className="muted">Comandas confirmadas de la sucursal, ordenadas por hora.</p></div><button className="button secondary" onClick={resource.reload}>Actualizar</button></div>
    {notice && <div className="notice success" role="status">{notice}</div>}{error && <ErrorNotice message={error} retry={resource.reload} />}
    {resource.loading && <Loading label="Cargando comandas…" />}{resource.error && <ErrorNotice message={resource.error} retry={resource.reload} />}
    {resource.data && (tickets.length ? <div className="kitchen-ticket-list">{tickets.map(ticket => <article className="panel kitchen-ticket" key={ticket.id}><div className="kitchen-ticket-header"><div><span className="eyebrow">COMANDA {ticket.numero}</span><h2>{ticket.canal === 'salon' ? `Mesa ${ticket.mesa_numero ?? '—'}` : ticket.canal === 'retiro' ? 'Retiro' : 'Mostrador'}</h2><p className="small muted">Pedido {ticket.pedido_numero} · {new Date(ticket.creada_en).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}</p></div><span className="badge">{ticket.items.filter(item => item.estado_cocina === 'listo' || item.estado_cocina === 'entregado').length}/{ticket.items.length} listos</span></div>
        <ul className="kitchen-items">{ticket.items.filter(item => item.estado === 'activo' && item.estado_cocina !== 'entregado' && item.estado_cocina !== 'cancelado').map(item => {
          const state = item.estado_cocina ?? 'pendiente'
          const next = state === 'pendiente' || state === 'sin_enviar' ? 'en_preparacion' : state === 'en_preparacion' ? 'listo' : state === 'listo' && canHandoff(role) ? 'entregado' : null
          return <li key={item.id} className={`kitchen-item kitchen-${state}`}><div><strong>{item.cantidad} × {item.descripcion_snapshot ?? item.nombre ?? 'Producto'}</strong><span className="kitchen-item-state">{label[state]}</span>{item.observaciones && <p className="field-hint">{item.observaciones}</p>}</div>{next && <button className={`button ${next === 'entregado' ? 'secondary' : 'primary'}`} disabled={Boolean(busy)} onClick={() => void transition(ticket.id, item.id, next, ticket.version_pedido)}>{busy === item.id ? 'Guardando…' : next === 'en_preparacion' ? 'Iniciar preparación' : next === 'listo' ? 'Marcar listo' : 'Marcar entregado'}</button>}</li>
        })}</ul>
      </article>)}</div> : <div className="empty-state"><h2>No hay comandas pendientes</h2><p>Las rondas confirmadas aparecerán aquí cuando el salón envíe nuevos pedidos.</p></div>)}
  </section>
}
