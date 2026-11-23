import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useOutletContext, useParams } from 'react-router-dom'
import { serviceApi } from './api'
import type { Order, OrderChannel, OrderItem, Table } from './types'
import type { CommerceAccess } from '../organization/types'
import { catalogApi } from '../catalog/api'
import { useResource } from '../../shared/hooks/useResource'
import { formatQuantity } from '../../shared/quantity'
import { formatMoney, formatUnitPrice } from '../../shared/money'
import { useBranchRefresh } from './useBranchRefresh'
import { ApiError, errorMessage } from '../../shared/api/client'
import { ErrorNotice, Loading } from '../../shared/ui/Feedback'
import { Modal } from '../../shared/ui/Modal'
import { CustomerSelector } from '../parties/CustomerSelector'

const channelName: Record<OrderChannel, string> = { salon: 'Salón', mostrador: 'Mostrador', retiro: 'Retiro' }
const canEdit = (role: CommerceAccess['rol']) => role !== 'cocina'
const canAdmin = (role: CommerceAccess['rol']) => role === 'propietario' || role === 'encargado'
const validQuantity = (value: string) => /^\d+(?:[.,]\d{1,6})?$/.test(value.trim()) && Number(value.replace(',', '.')) > 0

export function OrdersPage() {
  const commerce = useOutletContext<CommerceAccess>()
  const { branchId = '' } = useParams()
  return <OrdersWorkspace key={`${commerce.id}:${branchId}`} commerce={commerce} branchId={branchId} />
}
function OrdersWorkspace({ commerce, branchId }: { commerce: CommerceAccess; branchId: string }) {
  const location = useLocation()
  const navigate = useNavigate()
  const load = useCallback((signal: AbortSignal) => serviceApi.orders(commerce.id, branchId, signal), [commerce.id, branchId])
  const tablesLoad = useCallback((signal: AbortSignal) => serviceApi.tables(commerce.id, branchId, signal), [commerce.id, branchId])
  const resource = useResource(load)
  const tables = useResource(tablesLoad)
  useBranchRefresh(commerce.id, branchId, resource.reload)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')
  const orders = [...(resource.data ?? [])].sort((a, b) => b.numero - a.numero)
  const [stateFilter, setStateFilter] = useState<'todos' | Order['estado']>('todos')
  const [channelFilter, setChannelFilter] = useState<'todos' | OrderChannel>('todos')
  const filteredOrders = orders.filter(order => (stateFilter === 'todos' || order.estado === stateFilter) && (channelFilter === 'todos' || order.canal === channelFilter))
  const tableName = new Map((tables.data ?? []).map(table => [table.id, table.numero]))
  return <section className="service-page">
    <div className="page-heading"><div><span className="eyebrow">OPERACIÓN</span><h1>Pedidos</h1><p className="muted">Pedidos de la sucursal. Filtrá por estado y canal.</p></div>{canEdit(commerce.rol) && <button className="button primary" onClick={() => { setError(''); setCreating(true) }}>Nuevo pedido</button>}</div>
    {error && <ErrorNotice message={error} />}{resource.loading && <Loading />}{resource.error && <ErrorNotice message={resource.error} retry={resource.reload} />}
    {resource.data && <><div className="catalog-filters" role="group" aria-label="Filtros de pedidos"><div><label htmlFor="orders-state-filter">Estado</label><select id="orders-state-filter" value={stateFilter} onChange={event => setStateFilter(event.target.value as typeof stateFilter)}><option value="todos">Todos los estados</option><option value="abierto">Abierto</option><option value="cerrado">Cerrado</option><option value="cancelado">Cancelado</option></select></div><div><label htmlFor="orders-channel-filter">Canal</label><select id="orders-channel-filter" value={channelFilter} onChange={event => setChannelFilter(event.target.value as typeof channelFilter)}><option value="todos">Todos los canales</option><option value="salon">Salón</option><option value="mostrador">Mostrador</option><option value="retiro">Retiro</option></select></div></div>{filteredOrders.length ? <div className="order-list">{filteredOrders.map(order => <Link className="order-row panel" key={order.id} to={{ pathname: `${location.pathname}/${order.id}`, search: location.search }}>
      <div><span className="eyebrow">PEDIDO {order.numero}</span><h2>{channelName[order.canal] ?? order.canal}{order.mesa_id ? ` · Mesa ${tableName.get(order.mesa_id) ?? '—'}` : ''}</h2><p className="muted">{order.items.filter(item => item.estado === 'activo').length} {order.items.filter(item => item.estado === 'activo').length === 1 ? 'ítem activo' : 'ítems activos'} · Versión {order.version}</p></div>
      <div className="order-row-total"><span className={`badge ${order.estado === 'abierto' ? 'active' : 'inactive'}`}>{order.estado}</span><strong>{formatMoney(commerce.moneda, order.total)}</strong></div>
    </Link>)}</div> : <div className="empty-state"><h2>{orders.length ? 'No hay pedidos con esos filtros' : 'No hay pedidos'}</h2><p>{orders.length ? 'Probá cambiar el estado o el canal.' : canEdit(commerce.rol) ? 'Creá un pedido de salón, mostrador o retiro.' : 'Los pedidos aparecerán cuando el equipo empiece a cargar consumos.'}</p></div>}</>}
    {creating && <CreateOrder commerceId={commerce.id} branchId={branchId} tables={tables.data ?? []} onClose={() => setCreating(false)} onSaved={order => { setCreating(false); navigate({ pathname: `${location.pathname}/${order.id}`, search: location.search }) }} />}
  </section>
}

function CreateOrder({ commerceId, branchId, tables, onClose, onSaved }: { commerceId: string; branchId: string; tables: Table[]; onClose: () => void; onSaved: (order: Order) => void }) {
  const [channel, setChannel] = useState<OrderChannel>('salon')
  const [busy, setBusy] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return
    const data = new FormData(event.currentTarget)
    const body = { canal: channel, mesa_id: channel === 'salon' ? String(data.get('mesa_id') ?? '') || null : null, nombre_contacto: String(data.get('nombre_contacto')).trim() || null, telefono_contacto: String(data.get('telefono_contacto')).trim() || null, observaciones: String(data.get('observaciones')).trim() || null }
    if (channel === 'salon' && !body.mesa_id) { setError('Elegí una mesa habilitada para el pedido de salón.'); return }
    setBusy(true); setError('')
    try { onSaved(await serviceApi.createOrder(commerceId, branchId, body)) }
    catch (e) { setUncertain(e instanceof ApiError && (e.status === 0 || e.status >= 500)); setError(errorMessage(e)) }
    finally { setBusy(false) }
  }
  const freeTables = tables.filter(table => table.activo && table.estado_servicio === 'habilitada' && !table.ocupacion && !table.pedido_abierto && !table.pedido_abierto_id)
  return <Modal title="Nuevo pedido" onClose={onClose} busy={busy}><form onSubmit={submit}>{error && <ErrorNotice message={error} />}<fieldset disabled={busy}>
    <label htmlFor="order-channel">Canal</label><select id="order-channel" value={channel} onChange={event => setChannel(event.target.value as OrderChannel)}><option value="salon">Salón</option><option value="mostrador">Mostrador</option><option value="retiro">Retiro</option></select>
    {channel === 'salon' && <><label htmlFor="order-table">Mesa</label><select id="order-table" name="mesa_id" required defaultValue=""><option value="">Seleccioná una mesa</option>{freeTables.map(table => <option value={table.id} key={table.id}>Mesa {table.numero} · {table.capacidad} personas</option>)}</select>{!freeTables.length && <p className="field-hint">No hay mesas habilitadas y libres.</p>}</>}
    <label htmlFor="order-name">Nombre de contacto <span className="optional">(opcional)</span></label><input id="order-name" name="nombre_contacto" maxLength={120} />
    <label htmlFor="order-phone">Teléfono <span className="optional">(opcional)</span></label><input id="order-phone" name="telefono_contacto" type="tel" maxLength={40} />
    <label htmlFor="order-notes">Observaciones <span className="optional">(opcional)</span></label><textarea id="order-notes" name="observaciones" maxLength={1000} />
    {uncertain && <p className="field-hint">El servidor puede haber creado el pedido. Reintentá con el mismo contenido para no duplicarlo.</p>}
    <div className="form-actions"><button type="button" className="button secondary" onClick={onClose}>Cancelar</button><button className="button primary" type="submit">{busy ? 'Creando…' : uncertain ? 'Reintentar creación' : 'Crear pedido vacío'}</button></div>
  </fieldset></form></Modal>
}

export function OrderDetailPage() {
  const commerce = useOutletContext<CommerceAccess>()
  const { branchId = '', pedidoId = '' } = useParams()
  return <OrderDetail key={`${commerce.id}:${branchId}:${pedidoId}`} commerce={commerce} branchId={branchId} orderId={pedidoId} />
}
function OrderDetail({ commerce, branchId, orderId }: { commerce: CommerceAccess; branchId: string; orderId: string }) {
  const location = useLocation()
  const load = useCallback((signal: AbortSignal) => serviceApi.order(commerce.id, branchId, orderId, signal), [commerce.id, branchId, orderId])
  const catalogLoad = useCallback((signal: AbortSignal) => catalogApi.load(commerce.id, branchId, signal), [commerce.id, branchId])
  const resource = useResource(load)
  const catalog = useResource(catalogLoad)
  useBranchRefresh(commerce.id, branchId, resource.reload)
  const [order, setOrder] = useState<Order | undefined>()
  const current = order ?? resource.data
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [annul, setAnnul] = useState<OrderItem | null>(null)
  const [variantId, setVariantId] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [itemNotes, setItemNotes] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => { setOrder(undefined) }, [resource.data])
  const canChange = canEdit(commerce.rol) && current?.estado === 'abierto'
  const canCancel = canAdmin(commerce.rol) && current?.estado === 'abierto'
  const availableVariants = useMemo(() => {
    const data = catalog.data
    if (!data) return []
    return data.productos.filter(product => product.activo && data.categorias.find(category => category.id === product.categoria_id)?.activo).flatMap(product => product.variantes.filter(variant => variant.activo && data.ofertas.some(offer => offer.variante_id === variant.id && offer.disponibilidad_efectiva)).map(variant => ({ id: variant.id, name: `${product.nombre} · ${variant.nombre}` })))
  }, [catalog.data])
  const update = async (action: () => Promise<Order>, success: string): Promise<boolean> => {
    if (saving) return false
    setSaving(true); setError(''); setNotice(''); setConflict(false); setUncertain(false)
    try { const result = await action(); setOrder(result); setNotice(success); return true }
    catch (e) { setConflict(e instanceof ApiError && e.status === 409); setUncertain(e instanceof ApiError && (e.status === 0 || e.status >= 500)); setError(errorMessage(e)); return false }
    finally { setSaving(false) }
  }
  async function saveOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!current) return
    const data = new FormData(event.currentTarget)
    await update(() => serviceApi.updateOrder(commerce.id, branchId, orderId, { nombre_contacto: String(data.get('nombre_contacto')).trim() || null, telefono_contacto: String(data.get('telefono_contacto')).trim() || null, observaciones: String(data.get('observaciones')).trim() || null, version_esperada: current.version }), 'Datos del pedido guardados.')
  }
  async function addItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!current) return
    if (!validQuantity(quantity)) { setError('Ingresá una cantidad mayor que cero, con hasta seis decimales.'); return }
    if (await update(() => serviceApi.addItem(commerce.id, branchId, orderId, { variante_id: variantId, cantidad: quantity.trim().replace(',', '.'), observaciones: itemNotes.trim() || null, version_esperada: current.version }), 'Ítem agregado al pedido.')) { setQuantity('1'); setItemNotes('') }
  }
  if (resource.loading && !resource.data) return <Loading label="Cargando pedido…" />
  if (resource.error && !resource.data) return <ErrorNotice message={resource.error} retry={resource.reload} />
  if (!current) return null
  const activeItems = current.items.filter(item => item.estado === 'activo')
  const editItem = async (event: FormEvent<HTMLFormElement>, item: OrderItem) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget); const amount = String(data.get('cantidad'))
    if (!validQuantity(amount)) { setError('Ingresá una cantidad mayor que cero, con hasta seis decimales.'); return }
    await update(() => serviceApi.updateItem(commerce.id, branchId, orderId, item.id, { cantidad: amount.trim().replace(',', '.'), observaciones: String(data.get('observaciones')).trim() || null, version_esperada: current.version }), 'Ítem actualizado.')
  }
  return <section className="service-page order-detail">
    <Link className="context-link" to={{ pathname: `/comercios/${commerce.id}/sucursales/${branchId}/pedidos`, search: location.search }}>Volver a pedidos</Link>
    <div className="page-heading"><div><span className="eyebrow">PEDIDO {current.numero}</span><h1>{channelName[current.canal] ?? current.canal}{current.mesa_id ? ' · Salón' : ''}</h1><p className="muted">Estado: {current.estado} · Versión {current.version}{current.mesa_id ? ` · Mesa ${current.mesa_id}` : ''}</p></div><div className="order-detail-total"><span>Total del servidor</span><strong>{formatUnitPrice(commerce.moneda, current.total)}</strong></div></div>
    {notice && <div className="notice success" role="status">{notice}</div>}{error && !conflict && <ErrorNotice message={error} />}
    {conflict && <div className="notice error" role="alert"><p>El pedido cambió en el servidor. Conservamos tu borrador; recargá los datos para revisar la nueva versión antes de guardarlo otra vez.</p><button className="button secondary" onClick={() => { setOrder(undefined); setConflict(false); setError(''); resource.reload() }}>Recargar datos del servidor</button></div>}
    {uncertain && <p className="field-hint">La operación puede haberse guardado. Reintentá con el mismo contenido para reutilizar la clave y el cuerpo originales.</p>}
    <section className="panel order-meta"><div className="panel-heading"><h2>Datos del pedido</h2><span className="badge">{channelName[current.canal]}{current.mesa_id ? ` · Mesa ${current.mesa_id}` : ''}</span></div><form onSubmit={saveOrder}>
      <label htmlFor="detail-contact">Nombre de contacto <span className="optional">(opcional)</span></label><input id="detail-contact" name="nombre_contacto" defaultValue={current.nombre_contacto ?? ''} maxLength={120} disabled={!canChange || saving} />
      <label htmlFor="detail-phone">Teléfono <span className="optional">(opcional)</span></label><input id="detail-phone" name="telefono_contacto" type="tel" defaultValue={current.telefono_contacto ?? ''} maxLength={40} disabled={!canChange || saving} />
      <label htmlFor="detail-notes">Observaciones <span className="optional">(opcional)</span></label><textarea id="detail-notes" name="observaciones" defaultValue={current.observaciones ?? ''} maxLength={1000} disabled={!canChange || saving} />
      {canChange && <button className="button secondary" disabled={saving} type="submit">Guardar datos del pedido</button>}
    </form></section>
    {canChange && <section className="panel customer-assignment-panel"><h2>Cliente del pedido</h2><CustomerSelector commerceId={commerce.id} branchId={branchId} orderId={current.id} customerId={current.cliente_id ?? null} onAssigned={assignment => { setOrder(value => value ? { ...value, cliente_id: assignment.cliente_id, cliente_nombre_snapshot: assignment.cliente_nombre_snapshot, cliente_telefono_snapshot: assignment.cliente_telefono_snapshot, version: assignment.version } : value); resource.reload() }} /></section>}
    {canChange && <section className="panel add-order-item"><h2>Agregar ítem</h2>{catalog.error && <ErrorNotice message={catalog.error} retry={catalog.reload} />}{catalog.loading && <Loading label="Cargando catálogo…" />}{catalog.data && (availableVariants.length ? <form onSubmit={addItem}>
      <label htmlFor="item-variant">Producto y presentación</label><select id="item-variant" value={variantId} required onChange={event => setVariantId(event.target.value)}><option value="">Elegí una presentación disponible</option>{availableVariants.map(variant => <option key={variant.id} value={variant.id}>{variant.name}</option>)}</select>
      <div className="item-edit-fields"><div><label htmlFor="item-quantity">Cantidad</label><input id="item-quantity" inputMode="decimal" pattern="[0-9]+([.,][0-9]{1,6})?" value={quantity} onChange={event => setQuantity(event.target.value)} required /></div><div><label htmlFor="item-notes">Observaciones</label><input id="item-notes" value={itemNotes} maxLength={500} onChange={event => setItemNotes(event.target.value)} /></div></div>
      <p className="field-hint">La cantidad se guarda como decimal, con hasta seis cifras decimales. El servidor fija el precio y el total.</p><button className="button primary" disabled={saving || !variantId}>Agregar ítem</button>
    </form> : <p className="muted">No hay presentaciones activas y disponibles en esta sucursal.</p>)}</section>}
    <section className="order-items"><div className="panel-heading"><h2>Ítems</h2><span className="badge">{activeItems.length} activos</span></div>
      {current.items.length ? current.items.map(item => <article className={`panel order-item ${item.estado === 'anulado' ? 'item-annulled' : ''}`} key={item.id}>
        <div className="order-item-heading"><div><h3>{item.nombre ?? item.descripcion_snapshot ?? `Variante ${item.variante_id}`}</h3><span className="small muted">{item.estado === 'anulado' ? 'Anulado' : item.estado_cocina ?? 'Activo'}</span></div><strong>{item.importe ? formatUnitPrice(commerce.moneda, item.importe) : ''}</strong></div>
        {item.estado === 'activo' && canChange && (!item.estado_cocina || item.estado_cocina === 'sin_enviar') ? <form className="item-edit-fields" onSubmit={event => void editItem(event, item)}><div><label htmlFor={`quantity-${item.id}`}>Cantidad</label><input id={`quantity-${item.id}`} name="cantidad" inputMode="decimal" pattern="[0-9]+([.,][0-9]{1,6})?" defaultValue={formatQuantity(item.cantidad)} required /></div><div><label htmlFor={`notes-${item.id}`}>Observaciones</label><input id={`notes-${item.id}`} name="observaciones" defaultValue={item.observaciones ?? ''} maxLength={500} /></div><button className="button secondary" disabled={saving}>Guardar ítem</button></form> : <p className="muted">Cantidad: {formatQuantity(item.cantidad)}{item.observaciones ? ` · ${item.observaciones}` : ''}{item.estado_cocina && item.estado_cocina !== 'sin_enviar' ? ' · Ya enviado a cocina; para cambiarlo, anulalo y agregá una nueva línea.' : ''}</p>}
        {item.estado === 'activo' && canCancel && <button className="button secondary" onClick={() => setAnnul(item)}>Anular ítem</button>}
      </article>) : <div className="empty-state"><h2>Pedido vacío</h2><p>Agregá la primera línea cuando el cliente confirme su consumo.</p></div>}
    </section>
    {canCancel && <button className="button danger" onClick={() => setCancelOpen(true)}>Cancelar pedido</button>}
    {cancelOpen && <ReasonDialog title="Cancelar pedido" prompt="Motivo de cancelación" onClose={() => setCancelOpen(false)} onSubmit={async motivo => { if (await update(() => serviceApi.cancelOrder(commerce.id, branchId, orderId, { motivo, version_esperada: current.version }), 'Pedido cancelado.')) setCancelOpen(false) }} />}
    {annul && <ReasonDialog title="Anular ítem" prompt="Motivo de anulación" onClose={() => setAnnul(null)} onSubmit={async motivo => { if (await update(() => serviceApi.annulItem(commerce.id, branchId, orderId, annul.id, { motivo, version_esperada: current.version }), 'Ítem anulado.')) setAnnul(null) }} />}
  </section>
}

function ReasonDialog({ title, prompt, onClose, onSubmit }: { title: string; prompt: string; onClose: () => void; onSubmit: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  return <Modal title={title} onClose={onClose} busy={busy}><form onSubmit={async event => { event.preventDefault(); setBusy(true); try { await onSubmit(reason.trim()) } finally { setBusy(false) } }}><label htmlFor="reason">{prompt}</label><textarea id="reason" required minLength={3} maxLength={500} value={reason} onChange={event => setReason(event.target.value)} autoFocus /><div className="form-actions"><button className="button secondary" type="button" onClick={onClose}>Volver</button><button className="button danger" type="submit" disabled={busy || reason.trim().length < 3}>{title}</button></div></form></Modal>
}
