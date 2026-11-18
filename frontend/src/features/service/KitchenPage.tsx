import { useCallback, useEffect, useState } from 'react'
import { useOutletContext, useParams } from 'react-router-dom'
import type { CommerceAccess } from '../organization/types'
import { serviceApi } from './api'
import type { KitchenState } from './types'
import { useResource } from '../../shared/hooks/useResource'
import { formatQuantity } from '../../shared/quantity'
import { useBranchRefresh } from './useBranchRefresh'
import { ApiError, errorMessage } from '../../shared/api/client'
import { ErrorNotice, Loading } from '../../shared/ui/Feedback'

const label: Record<KitchenState, string> = { sin_enviar: 'Sin enviar', pendiente: 'Pendiente', en_preparacion: 'En preparación', listo: 'Listo', entregado: 'Entregado', cancelado: 'Anulado' }
const canHandoff = (role: CommerceAccess['rol']) => role === 'propietario' || role === 'encargado' || role === 'mozo'
const elapsed = (createdAt: string, now: number) => {
  const minutes = Math.max(0, Math.floor((now - new Date(createdAt).getTime()) / 60_000))
  return minutes < 60 ? `hace ${minutes} min` : `hace ${Math.floor(minutes / 60)} h ${minutes % 60} min`
}
export function KitchenPage() {
  const commerce = useOutletContext<CommerceAccess>()
  const { branchId = '' } = useParams()
  return <KitchenWorkspace key={`${commerce.id}:${branchId}`} commerce={commerce} branchId={branchId} />
}
function KitchenWorkspace({ commerce, branchId }: { commerce: CommerceAccess; branchId: string }) {
  const [sectorId, setSectorId] = useState('')
  const load = useCallback((signal: AbortSignal) => serviceApi.kitchenTickets(commerce.id, branchId, signal, sectorId || undefined), [commerce.id, branchId, sectorId])
  const sectorsLoad = useCallback((signal: AbortSignal) => serviceApi.kitchenSectors(commerce.id, branchId, signal), [commerce.id, branchId])
  const resource = useResource(load)
  const sectors = useResource(sectorsLoad)
  useBranchRefresh(commerce.id, branchId, resource.reload)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(timer) }, [])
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
    <div className="page-heading"><div><span className="eyebrow">OPERACIÓN · PREPARACIÓN</span><h1>Cocina</h1><p className="muted">Comandas confirmadas de la sucursal, ordenadas por hora.</p></div><div className="kitchen-toolbar"><label htmlFor="kitchen-sector-filter">Sector</label><select id="kitchen-sector-filter" value={sectorId} onChange={event => setSectorId(event.target.value)}><option value="">Todos</option>{(sectors.data?.sectores ?? []).filter(sector => sector.activo).map(sector => <option key={sector.id} value={sector.id}>{sector.nombre}</option>)}</select><button className="button secondary" onClick={resource.reload}>Actualizar</button></div></div>
    {sectors.error && <ErrorNotice message={sectors.error} retry={sectors.reload} />}
    {notice && <div className="notice success" role="status">{notice}</div>}{error && <ErrorNotice message={error} retry={resource.reload} />}
    {resource.loading && <Loading label="Cargando comandas…" />}{resource.error && <ErrorNotice message={resource.error} retry={resource.reload} />}
      {resource.data && (tickets.length ? <div className="kitchen-ticket-list">{tickets.map(ticket => <article className="panel kitchen-ticket" key={ticket.id}><div className="kitchen-ticket-header"><div><span className="eyebrow">COMANDA {ticket.numero}</span><h2>{ticket.canal === 'salon' ? `Mesa ${ticket.mesa_numero ?? '—'}` : ticket.canal === 'retiro' ? 'Retiro' : 'Mostrador'}</h2><p className="small muted">Pedido {ticket.pedido_numero} · {new Date(ticket.creada_en).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} · {elapsed(ticket.creada_en, now)}</p></div><span className="badge">{ticket.items.filter(item => item.estado_cocina === 'listo' || item.estado_cocina === 'entregado').length}/{ticket.items.length} listos</span></div>
        <ul className="kitchen-items">{ticket.items.filter(item => item.estado === 'activo' && item.estado_cocina !== 'entregado' && item.estado_cocina !== 'cancelado').map(item => {
          const state = item.estado_cocina ?? 'pendiente'
          const next = state === 'pendiente' || state === 'sin_enviar' ? 'en_preparacion' : state === 'en_preparacion' ? 'listo' : state === 'listo' && canHandoff(role) ? 'entregado' : null
          return <li key={item.id} className={`kitchen-item kitchen-${state}`}><div><strong>{formatQuantity(item.cantidad)} × {item.descripcion_snapshot ?? item.nombre ?? 'Producto'}</strong><span className="kitchen-item-state">{label[state]}{item.sector_nombre_snapshot ? ` · ${item.sector_nombre_snapshot}` : ''}</span>{item.modificadores?.length ? <p className="small">{item.modificadores.map(modifier => modifier.nombre_snapshot).join(' · ')}</p> : null}{item.componentes_combo_snapshot?.length ? <p className="small">Incluye: {item.componentes_combo_snapshot.map(component => `${formatQuantity(component.cantidad)} × ${component.nombre_snapshot}`).join(' · ')}</p> : null}{item.observaciones && <p className="field-hint">{item.observaciones}</p>}</div>{next && <button className={`button ${next === 'entregado' ? 'secondary' : 'primary'}`} disabled={Boolean(busy)} onClick={() => void transition(ticket.id, item.id, next, ticket.version_pedido)}>{busy === item.id ? 'Guardando…' : next === 'en_preparacion' ? 'Iniciar preparación' : next === 'listo' ? 'Marcar listo' : 'Marcar entregado'}</button>}</li>
        })}</ul>
      </article>)}</div> : <div className="empty-state"><h2>No hay comandas pendientes</h2><p>Las rondas confirmadas aparecerán aquí cuando el salón envíe nuevos pedidos.</p></div>)}
  </section>
}
