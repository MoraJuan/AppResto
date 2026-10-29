import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom'
import { useSession } from '../auth/SessionProvider'
import { catalogApi } from '../catalog/api'
import type { CommerceAccess } from '../organization/types'
import { organizationApi } from '../organization/api'
import { serviceApi } from './api'
import type { Order, OrderItem, OrderRound, PaymentMethod, Table } from './types'
import { useResource } from '../../shared/hooks/useResource'
import { useBranchRefresh } from './useBranchRefresh'
import { ApiError, errorMessage } from '../../shared/api/client'
import { ErrorNotice, Loading } from '../../shared/ui/Feedback'
import { Modal } from '../../shared/ui/Modal'

const canConfigure = (role: CommerceAccess['rol']) => role === 'propietario' || role === 'encargado'
const canCharge = (role: CommerceAccess['rol']) => role === 'propietario' || role === 'encargado' || role === 'cajero'
const canAskAccount = (role: CommerceAccess['rol']) => role !== 'cocina'
const money = (currency: string, amount: string | undefined) => `${currency} ${amount ?? '0.00'}`
const openOrderId = (table: Table): string | undefined => {
  const value = table.ocupacion ?? table.pedido_abierto ?? table.pedido_abierto_id
  if (typeof value === 'string') return value
  if (value && typeof value === 'object') return value.pedido_id ?? value.id
  return undefined
}
const decimalParts = (value: string) => {
  const clean = value.trim().replace(',', '.')
  if (!/^\d+(?:\.\d+)?$/.test(clean)) return null
  const [whole, fraction = ''] = clean.split('.')
  return { value: BigInt(whole + fraction), scale: fraction.length }
}
const decimalMicros = (value: string) => {
  const parsed = decimalParts(value)
  if (!parsed || parsed.scale > 6) return null
  return parsed.value * 10n ** BigInt(6 - parsed.scale)
}
const microsText = (value: bigint) => {
  const whole = value / 1_000_000n
  const fraction = String(value % 1_000_000n).padStart(6, '0').replace(/0+$/, '')
  return fraction ? `${whole}.${fraction}` : String(whole)
}
const addOne = (value: string) => { const units = decimalMicros(value); return microsText((units ?? 0n) + 1_000_000n) }
const subtractOne = (value: string) => { const units = decimalMicros(value) ?? 1_001_000n; const next = units - 1_000_000n; return microsText(next < 1_000n ? 1_000n : next) }
const isPositiveQuantity = (value: string) => { const units = decimalMicros(value.replace(',', '.')); return units !== null && units > 0n }
const cents = (value: string | undefined) => {
  if (!value) return 0n
  const parsed = decimalParts(value)
  if (!parsed) return 0n
  const n = parsed.scale <= 2 ? parsed.value * 10n ** BigInt(2 - parsed.scale) : (parsed.value + 10n ** BigInt(parsed.scale - 3) * 5n) / 10n ** BigInt(parsed.scale - 2)
  return n
}
const centsText = (value: bigint) => `${value / 100n}.${String(value % 100n).padStart(2, '0')}`
function productCents(price: string | undefined, quantity: string) {
  const p = decimalParts(price ?? '0')
  const q = decimalParts(quantity)
  if (!p || !q) return 0n
  const product = p.value * q.value
  const scale = p.scale + q.scale
  if (scale <= 2) return product * 10n ** BigInt(2 - scale)
  const divisor = 10n ** BigInt(scale - 2)
  return (product + divisor / 2n) / divisor
}
function duration(value?: string) {
  if (!value) return '—'
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60_000))
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

export function TablesPage() {
  const commerce = useOutletContext<CommerceAccess>()
  const { branchId = '' } = useParams()
  return <FloorWorkspace key={`${commerce.id}:${branchId}`} commerce={commerce} branchId={branchId} />
}

function FloorWorkspace({ commerce, branchId }: { commerce: CommerceAccess; branchId: string }) {
  const location = useLocation()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const tablesLoad = useCallback((signal: AbortSignal) => serviceApi.tables(commerce.id, branchId, signal), [commerce.id, branchId])
  const salonsLoad = useCallback((signal: AbortSignal) => serviceApi.salons(commerce.id, branchId, signal), [commerce.id, branchId])
  const ordersLoad = useCallback((signal: AbortSignal) => serviceApi.orders(commerce.id, branchId, signal), [commerce.id, branchId])
  const tablesResource = useResource(tablesLoad)
  const salonsResource = useResource(salonsLoad)
  const ordersResource = useResource(ordersLoad)
  useBranchRefresh(commerce.id, branchId, () => { tablesResource.reload(); salonsResource.reload(); ordersResource.reload() })
  const { mesaId = '' } = useParams()
  const tables = tablesResource.data ?? []
  const salons = salonsResource.data ?? []
  const selectedSalonId = params.get('salon') || salons.find(salon => salon.activo)?.id || ''
  const selectedSalon = salons.find(salon => salon.id === selectedSalonId)
  const [search, setSearch] = useState('')
  const [notice, setNotice] = useState('')
  const [pendingDraft, setPendingDraft] = useState(false)
  const [closeWarning, setCloseWarning] = useState(false)
  const filtered = tables.filter(table => table.salon_id === selectedSalonId && `${table.numero} ${table.nombre ?? ''}`.toLocaleLowerCase('es').includes(search.toLocaleLowerCase('es')))
  const chosen = tables.find(table => table.id === mesaId)
  const setSalon = (id: string) => { const next = new URLSearchParams(params); next.set('salon', id); setParams(next) }
  const navigateToFloor = () => { setCloseWarning(false); setPendingDraft(false); navigate({ pathname: `${location.pathname.replace(/\/[^/]+$/, '')}`, search: location.search }) }
  const closePanel = () => { if (pendingDraft) { setCloseWarning(true); return } navigateToFloor() }
  const branchBase = `/comercios/${commerce.id}/sucursales/${branchId}`
  const currentFor = (table: Table) => (ordersResource.data ?? []).find(order => order.mesa_id === table.id && order.estado === 'abierto')
  const statusFor = (table: Table) => {
    const order = currentFor(table)
    const occupied = Boolean(openOrderId(table) || table.ocupada || order)
    if (occupied) return order?.cuenta_solicitada_en || (table.ocupacion && typeof table.ocupacion === 'object' && table.ocupacion.cuenta_solicitada_en) ? 'Cuenta solicitada' : 'Ocupada'
    if (!selectedSalon?.activo) return 'Salón inactivo'
    return table.activo && table.estado_servicio === 'habilitada' ? 'Libre' : table.estado_servicio === 'limpieza' ? 'Limpieza' : table.estado_servicio === 'fuera_servicio' ? 'Fuera de servicio' : 'Inactiva'
  }
  const createBlocked = !salons.filter(salon => salon.activo).length
  return <section className="service-page floor-page">
    <div className="page-heading"><div><span className="eyebrow">OPERACIÓN · SALÓN</span><h1>Mesas</h1><p className="muted">Plano y estado de atención de {selectedSalon?.nombre ?? 'la sucursal'}.</p></div><div className="floor-heading-actions"><label className="sr-only" htmlFor="floor-table-search">Buscar mesa</label><input id="floor-table-search" type="search" placeholder="Buscar mesa" value={search} onChange={event => setSearch(event.target.value)} />{canConfigure(commerce.rol) && <Link className="button secondary" to={{ pathname: `${branchBase}/configuracion-mesas`, search: location.search }}>Administrar salones y mesas</Link>}</div></div>
    {notice && <div className="notice success" role="status">{notice}</div>}
    {tablesResource.loading && <Loading label="Cargando plano de mesas…" />}{tablesResource.error && <ErrorNotice message={tablesResource.error} retry={tablesResource.reload} />}{salonsResource.error && <ErrorNotice message={salonsResource.error} retry={salonsResource.reload} />}{ordersResource.error && <ErrorNotice message={ordersResource.error} retry={ordersResource.reload} />}
    {salonsResource.data && !salons.length && <div className="empty-state"><h2>Esta sucursal todavía no tiene salones</h2><p>Configurá un salón y ubicá sus mesas para empezar a tomar pedidos.</p>{canConfigure(commerce.rol) && <Link className="button primary" to={{ pathname: `${branchBase}/configuracion-mesas`, search: location.search }}>Configurar salones</Link>}</div>}
    {selectedSalon && <>
      <div className="salon-tabs" role="tablist" aria-label="Salones">{salons.filter(salon => salon.activo).sort((a, b) => a.orden - b.orden).map(salon => <button key={salon.id} type="button" role="tab" aria-selected={salon.id === selectedSalonId} className={salon.id === selectedSalonId ? 'active' : ''} onClick={() => setSalon(salon.id)}>{salon.nombre}</button>)}</div>
      <div className="floor-legend" aria-label="Estados de mesa"><span><i className="legend-dot free" /> Libre</span><span><i className="legend-dot busy" /> Ocupada</span><span><i className="legend-dot bill" /> Cuenta solicitada</span><span><i className="legend-dot unavailable" /> No disponible</span></div>
      {createBlocked && <p className="notice info">No hay salones habilitados para operar. Pedile al encargado que revise la configuración.</p>}
      {tablesResource.data && (filtered.length ? <div className="floor-grid">{filtered.sort((a, b) => (a.y ?? 0) - (b.y ?? 0) || (a.x ?? 0) - (b.x ?? 0) || a.numero - b.numero).map(table => {
        const status = statusFor(table)
        const activeOrder = currentFor(table)
        const occupied = Boolean(openOrderId(table) || table.ocupada || activeOrder)
        const orderInfo = table.ocupacion && typeof table.ocupacion === 'object' ? table.ocupacion : null
        return <Link key={table.id} style={{ gridColumn: (table.x ?? 0) + 1, gridRow: (table.y ?? 0) + 1 }} className={`floor-table ${status === 'Libre' ? 'free' : occupied ? status === 'Cuenta solicitada' ? 'bill' : 'busy' : 'unavailable'}`} to={{ pathname: `${branchBase}/mesas/${table.id}`, search: location.search }} aria-disabled={!occupied && status !== 'Libre'} tabIndex={!occupied && status !== 'Libre' ? -1 : undefined} onClick={event => { if (!occupied && status !== 'Libre') event.preventDefault() }} aria-label={`Mesa ${table.numero}${table.nombre ? ` ${table.nombre}` : ''}, ${status}${occupied && orderInfo?.comensales ? `, ${orderInfo.comensales} comensales` : ''}`}>
          <span className="floor-table-number">{table.nombre || `Mesa ${table.numero}`}</span><span className="floor-table-status">{status}</span>
          {occupied && <span className="floor-table-detail">{activeOrder?.comensales ?? orderInfo?.comensales ? `${activeOrder?.comensales ?? orderInfo?.comensales} comensales` : ''}{activeOrder?.abierto_en || orderInfo?.abierto_en ? ` · ${duration(activeOrder?.abierto_en ?? orderInfo?.abierto_en)}` : ''}</span>}
          {occupied && (activeOrder?.total_confirmado ?? orderInfo?.total_confirmado) && <strong className="floor-table-total">{money(commerce.moneda, activeOrder?.total_confirmado ?? orderInfo?.total_confirmado)}</strong>}
        </Link>
      })}</div> : <div className="empty-state"><h2>{search ? 'No encontramos esa mesa' : 'Este salón no tiene mesas habilitadas'}</h2><p>{search ? 'Revisá el número o el nombre.' : 'Podés agregar mesas desde la configuración de salones.'}</p>{canConfigure(commerce.rol) && <Link className="button secondary" to={{ pathname: `${branchBase}/configuracion-mesas`, search: location.search }}>Editar plano</Link>}</div>)}
    </>}
    {mesaId && <Modal title={chosen ? `${chosen.nombre || `Mesa ${chosen.numero}`}` : 'Mesa'} onClose={closePanel} className="service-drawer-dialog"><div className="service-drawer-body">{closeWarning && <div className="notice error" role="alert"><p>Hay cambios del borrador que todavía no se confirmaron en el servidor. Seguí editando o descartá los cambios locales antes de cerrar el panel.</p><div className="form-actions"><button className="button secondary" onClick={() => setCloseWarning(false)}>Seguir editando</button><button className="button danger" onClick={navigateToFloor}>Descartar cambios y cerrar</button></div></div>}{chosen ? <TablePanel key={chosen.id} commerce={commerce} branchId={branchId} table={chosen} activeOrderId={openOrderId(chosen) ?? currentFor(chosen)?.id} onDraftStateChange={setPendingDraft} onSaved={order => { tablesResource.reload(); ordersResource.reload(); if (order) setNotice(`Atención ${order.numero} abierta.`); else { navigate({ pathname: `${branchBase}/mesas`, search: location.search }); setNotice('Mesa disponible nuevamente.') } }} onChanged={() => { tablesResource.reload(); salonsResource.reload(); ordersResource.reload() }} /> : tablesResource.loading ? <Loading label="Recuperando la mesa…" /> : <div className="empty-state"><h2>Mesa no disponible</h2><p>El plano cambió o la mesa ya no pertenece a esta sucursal.</p><button className="button secondary" onClick={closePanel}>Volver al plano</button></div>}</div></Modal>}
  </section>
}

type DraftLine = { id?: string; variante_id: string; cantidad: string; observaciones?: string | null }
function TablePanel({ commerce, branchId, table, activeOrderId: activeOrderOverride, onDraftStateChange, onSaved, onChanged }: { commerce: CommerceAccess; branchId: string; table: Table; activeOrderId?: string; onDraftStateChange: (pending: boolean) => void; onSaved: (order: Order | null) => void; onChanged: () => void }) {
  const { session } = useSession()
  const orderId = activeOrderOverride ?? openOrderId(table)
  const orderLoad = useCallback((signal: AbortSignal) => orderId ? serviceApi.order(commerce.id, branchId, orderId, signal) : Promise.resolve(null), [commerce.id, branchId, orderId])
  const catalogLoad = useCallback((signal: AbortSignal) => catalogApi.load(commerce.id, branchId, signal), [commerce.id, branchId])
  const membersLoad = useCallback((signal: AbortSignal) => organizationApi.members(commerce.id, signal), [commerce.id])
  const cashLoad = useCallback((signal: AbortSignal) => serviceApi.currentCash(commerce.id, branchId, signal), [commerce.id, branchId])
  const orderResource = useResource(orderLoad)
  const catalog = useResource(catalogLoad)
  const members = useResource(membersLoad)
  const cash = useResource(cashLoad)
  useBranchRefresh(commerce.id, branchId, () => { orderResource.reload(); cash.reload() })
  const [order, setOrder] = useState<Order | null>(null)
  const [draft, setDraft] = useState<DraftLine[]>([])
  const [draftDirty, setDraftDirty] = useState(false)
  const [savingDraft, setSavingDraft] = useState(false)
  const [draftConflict, setDraftConflict] = useState(false)
  const [error, setError] = useState('')
  const [openBusy, setOpenBusy] = useState(false)
  const [capacityAck, setCapacityAck] = useState(false)
  const [numDiners, setNumDiners] = useState('1')
  const [selectedCategory, setSelectedCategory] = useState('')
  const [search, setSearch] = useState('')
  const [accountExpanded, setAccountExpanded] = useState(false)
  const [reasonAction, setReasonAction] = useState<{ type: 'cancel' } | { type: 'annul'; item: OrderItem } | null>(null)
  const [payLines, setPayLines] = useState<Array<{ medio: PaymentMethod; importe: string; efectivo_recibido: string }>>([{ medio: 'efectivo', importe: '0.00', efectivo_recibido: '' }])
  const [openingCash, setOpeningCash] = useState(false)
  const [openingAmount, setOpeningAmount] = useState('0.00')
  const [busy, setBusy] = useState(false)
  const latestDraft = useRef(draft)
  latestDraft.current = draft
  const localDraftActive = useRef(false)
  const latestOrder = useRef<Order | null>(null)
  localDraftActive.current = draftDirty || savingDraft || draftConflict
  useEffect(() => { onDraftStateChange(draftDirty || savingDraft || draftConflict) }, [draftDirty, savingDraft, draftConflict, onDraftStateChange])

  useEffect(() => { if (!orderResource.data) return; if (localDraftActive.current) { if (latestOrder.current && latestOrder.current.version !== orderResource.data.version) { setOrder(orderResource.data); setDraftConflict(true); setError('La atención cambió en otra pantalla; conservamos tus cambios locales.') } else setOrder(orderResource.data); return } setOrder(orderResource.data); const initial = orderResource.data.rondas?.find(round => round.estado === 'borrador')?.items.map(item => ({ id: item.id, variante_id: item.variante_id, cantidad: item.cantidad, observaciones: item.observaciones })) ?? []; setDraft(initial); setDraftDirty(false); setDraftConflict(false) }, [orderResource.data])
  const current = order ?? orderResource.data
  latestOrder.current = current ?? null
  const resolvedOrderId = order?.id ?? orderId
  const draftRound = current?.rondas?.find(round => round.estado === 'borrador')
  const draftEstimate = useMemo(() => centsText(draft.reduce((sum, line) => { const offer = catalog.data?.ofertas.find(item => item.variante_id === line.variante_id); return sum + productCents(offer?.precio, line.cantidad) }, 0n)), [draft, catalog.data])
  const available = useMemo(() => {
    const data = catalog.data
    if (!data) return []
    return data.productos.filter(product => product.activo && data.categorias.some(category => category.id === product.categoria_id && category.activo) && (!selectedCategory || product.categoria_id === selectedCategory) && `${product.nombre} ${product.variantes.map(variant => `${variant.nombre} ${variant.sku ?? ''}`).join(' ')}`.toLocaleLowerCase('es').includes(search.toLocaleLowerCase('es'))).flatMap(product => product.variantes.filter(variant => variant.activo && data.ofertas.some(offer => offer.variante_id === variant.id && offer.disponibilidad_efectiva)).map(variant => ({ product, variant, offer: data.ofertas.find(offer => offer.variante_id === variant.id)! })))
  }, [catalog.data, search, selectedCategory])
  const mutate = async (action: () => Promise<Order>, done?: (next: Order) => void) => {
    if (busy) return
    setBusy(true); setError('')
    try { const next = await action(); setOrder(next); done?.(next); orderResource.reload(); onChanged(); if (next.estado === 'cerrado' || next.estado === 'cancelado') onSaved(null) }
    catch (reason) { setError(errorMessage(reason)) }
    finally { setBusy(false) }
  }
  useEffect(() => {
    if (!draftDirty || !current || !resolvedOrderId || draftConflict) return
    const orderAtStart = current
    const sent = JSON.stringify(draft)
    const timeout = window.setTimeout(async () => {
      setSavingDraft(true); setError('')
      try {
        const saved = await serviceApi.saveDraft(commerce.id, branchId, resolvedOrderId, { version_esperada: orderAtStart.version, items: JSON.parse(sent) })
        setOrder(saved)
        if (JSON.stringify(latestDraft.current) === sent) { setDraft(saved.rondas?.find(round => round.estado === 'borrador')?.items.map(item => ({ id: item.id, variante_id: item.variante_id, cantidad: item.cantidad, observaciones: item.observaciones })) ?? []); setDraftDirty(false) }
        else setDraftDirty(true)
      } catch (reason) {
        if (reason instanceof ApiError && reason.status === 409) setDraftConflict(true)
        setError(errorMessage(reason))
      } finally { setSavingDraft(false); onChanged() }
    }, 650)
    return () => window.clearTimeout(timeout)
  }, [draftDirty, draft, current?.version, resolvedOrderId, draftConflict, commerce.id, branchId])
  const updateDraft = (next: DraftLine[]) => { setDraft(next); setDraftDirty(true); setError('') }
  const addVariant = (variantId: string) => {
    const line = draft.find(item => item.variante_id === variantId && !item.observaciones)
    if (line) updateDraft(draft.map(item => item === line ? { ...item, cantidad: addOne(item.cantidad) } : item))
    else updateDraft([...draft, { variante_id: variantId, cantidad: '1', observaciones: null }])
  }
  const dinerCount = Number(numDiners)
  const exceedCapacity = dinerCount > table.capacidad
  async function openTable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!Number.isInteger(dinerCount) || dinerCount < 1 || (exceedCapacity && !capacityAck)) return
    const data = new FormData(event.currentTarget)
    setOpenBusy(true); setError('')
    try { const result = await serviceApi.createOrder(commerce.id, branchId, { canal: 'salon', mesa_id: table.id, comensales: dinerCount, camarero_id: String(data.get('camarero_id') ?? '') || null, nombre_contacto: String(data.get('nombre_contacto') ?? '').trim() || null, telefono_contacto: String(data.get('telefono_contacto') ?? '').trim() || null, observaciones: String(data.get('observaciones') ?? '').trim() || null }); setOrder(result); onSaved(result); onChanged() }
    catch (reason) { setError(errorMessage(reason)); if (reason instanceof ApiError && reason.status === 409) onChanged() }
    finally { setOpenBusy(false) }
  }
  async function openCashSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    try { await serviceApi.openCash(commerce.id, branchId, { saldo_inicial: openingAmount.trim() }); cash.reload(); setOpeningCash(false) }
    catch (reason) { setError(errorMessage(reason)) } finally { setBusy(false) }
  }
  async function confirmAccount() {
    if (!current || busy) return
    setBusy(true); setError('')
    try { const result = await serviceApi.confirmAccount(commerce.id, branchId, current.id, { version_esperada: current.version }); setOrder({ ...result.pedido, cuenta_estado: result.cuenta.estado, total_confirmado: result.cuenta.total, pagado: result.cuenta.abonado, saldo: result.cuenta.saldo }); orderResource.reload(); onChanged() }
    catch (reason) { setError(errorMessage(reason)) } finally { setBusy(false) }
  }
  const confirmedTotal = current?.total_confirmado ?? current?.total ?? '0.00'
  const paid = current?.pagado ?? '0.00'
  const balance = current?.saldo ?? centsText(cents(confirmedTotal) - cents(paid))
  const accountConfirmed = current?.cuenta_estado === 'confirmada'
  const paymentTotal = centsText(payLines.reduce((sum, item) => sum + cents(item.importe), 0n))
  const canClose = cents(paymentTotal) === cents(balance)
  const categories = catalog.data?.categorias.filter(category => category.activo).sort((a, b) => a.orden - b.orden) ?? []
  const activeMembers = members.data?.filter(member => member.activo && member.rol === 'mozo') ?? []
  const role = commerce.rol
  const sessionMember = activeMembers.find(member => member.usuario_id === session?.usuario.id && member.rol === 'mozo')
  const orderRounds = current?.rondas ?? []
  useEffect(() => { if (accountConfirmed && payLines.length === 1 && cents(payLines[0].importe) === 0n) setPayLines([{ medio: 'efectivo', importe: balance, efectivo_recibido: balance }]) }, [accountConfirmed, balance])

  if (!orderId && !order) return <div className="table-open-panel">
    <p className="muted">Mesa libre · Capacidad {table.capacidad} personas</p>
    {error && <ErrorNotice message={error} retry={() => onChanged()} />}
    <form onSubmit={openTable}>
      <label htmlFor="table-diners">Comensales</label><input id="table-diners" type="number" min="1" max="1000" required value={numDiners} onChange={event => { setNumDiners(event.target.value); setCapacityAck(false) }} />
      {exceedCapacity && <label className="check-field capacity-warning"><input type="checkbox" checked={capacityAck} onChange={event => setCapacityAck(event.target.checked)} />La mesa tiene capacidad para {table.capacidad}; confirmo que puede recibir {dinerCount} comensales.</label>}
      <label htmlFor="table-waiter">Mozo <span className="optional">(opcional)</span></label><select id="table-waiter" name="camarero_id" defaultValue={sessionMember?.id ?? ''}><option value="">Sin asignar</option>{activeMembers.map(member => <option value={member.id} key={member.id}>{member.nombre} · {member.rol}</option>)}</select>
      {members.error && <p className="field-hint">No se pudo cargar el equipo. Podés abrir la mesa sin asignar un mozo.</p>}
      <label htmlFor="table-contact">Contacto <span className="optional">(opcional)</span></label><input id="table-contact" name="nombre_contacto" maxLength={120} />
      <label htmlFor="table-phone">Teléfono <span className="optional">(opcional)</span></label><input id="table-phone" name="telefono_contacto" type="tel" maxLength={40} />
      <label htmlFor="table-notes">Observaciones <span className="optional">(opcional)</span></label><textarea id="table-notes" name="observaciones" maxLength={1000} />
      <button type="submit" className="button primary full" disabled={openBusy || (exceedCapacity && !capacityAck)}>{openBusy ? 'Abriendo mesa…' : 'Abrir mesa'}</button>
    </form>
  </div>

  if (orderResource.loading && !current) return <Loading label="Cargando atención…" />
  if (orderResource.error && !current) return <ErrorNotice message={orderResource.error} retry={orderResource.reload} />
  if (!current) return null
  return <div className="table-order-panel">
    <div className="table-order-summary"><div><span className="eyebrow">ATENCIÓN {current.numero}</span><p>{current.comensales ?? '—'} comensales{current.abierto_en ? ` · Abierta hace ${duration(current.abierto_en)}` : ''}</p>{current.cuenta_solicitada_en && <span className="badge bill">Cuenta solicitada · {money(commerce.moneda, confirmedTotal)}</span>}</div><div className="table-order-totals"><span>Confirmado</span><strong>{money(commerce.moneda, current.total_confirmado ?? current.total)}</strong></div></div>
    {(error || orderResource.error) && <ErrorNotice message={error || orderResource.error} retry={orderResource.reload} />}
    {draftConflict && <div className="notice error" role="alert"><p>La atención cambió mientras editabas. Conservamos tu borrador local; revisá el historial y elegí qué versión guardar.</p><button className="button secondary" onClick={() => { setDraft(orderResource.data?.rondas?.find(round => round.estado === 'borrador')?.items.map(item => ({ id: item.id, variante_id: item.variante_id, cantidad: item.cantidad, observaciones: item.observaciones })) ?? []); setOrder(orderResource.data ?? null); setDraftConflict(false); setDraftDirty(false); setError('') }}>Reemplazar por la versión del servidor</button></div>}
    {current.estado === 'abierto' && <section className="draft-section" aria-labelledby="draft-title">
      <div className="panel-heading"><div><h3 id="draft-title">Nueva ronda</h3><p className="small muted">Los cambios se guardan en el servidor antes de confirmar.</p></div><span className="save-state" role="status">{savingDraft ? 'Guardando…' : draftDirty ? 'Pendiente de guardado' : draftRound ? 'Guardado' : 'Sin líneas'}</span></div>
      <div className="order-builder">
        <section className="order-catalog" aria-label="Catálogo para la atención">
          <label htmlFor="order-product-search">Buscar por nombre o SKU</label><input id="order-product-search" type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Producto o SKU" />
          {catalog.error && <ErrorNotice message={catalog.error} retry={catalog.reload} />}{catalog.loading && <Loading label="Cargando catálogo…" />}
          <div className="catalog-category-tabs" role="group" aria-label="Categorías"> <button className={!selectedCategory ? 'active' : ''} onClick={() => setSelectedCategory('')}>Todas</button>{categories.map(category => <button key={category.id} className={selectedCategory === category.id ? 'active' : ''} onClick={() => setSelectedCategory(category.id)}>{category.nombre}</button>)}</div>
          {catalog.data && <div className="quick-products">{available.map(({ product, variant, offer }) => <button key={variant.id} className="quick-product" onClick={() => addVariant(variant.id)} disabled={savingDraft || draftConflict}><span><strong>{product.nombre}</strong><small>{variant.nombre}{variant.sku ? ` · SKU ${variant.sku}` : ''}</small></span><strong>{money(commerce.moneda, offer.precio)} <span aria-hidden="true">+</span></strong></button>)}{!available.length && <p className="muted">No hay presentaciones disponibles para esta búsqueda.</p>}</div>}
        </section>
        <section className="order-draft-list" aria-label="Consumo de la nueva ronda"><div className="panel-heading"><h4>Consumo por confirmar</h4><strong>{money(commerce.moneda, draftEstimate)}</strong></div>{draft.length ? draft.map((line, index) => {
          const product = catalog.data?.productos.find(item => item.variantes.some(variant => variant.id === line.variante_id))
          const variant = product?.variantes.find(item => item.id === line.variante_id)
          const offer = catalog.data?.ofertas.find(item => item.variante_id === line.variante_id)
          return <article className="draft-line" key={line.id ?? `${line.variante_id}-${index}`}><div className="draft-line-heading"><div><strong>{product?.nombre ?? 'Producto'}</strong><span className="small muted">{variant?.nombre ?? 'Presentación'}</span></div><button className="text-button" aria-label={`Quitar ${product?.nombre ?? 'producto'}`} onClick={() => updateDraft(draft.filter((_, at) => at !== index))}>Quitar</button></div><div className="draft-line-controls"><button aria-label="Restar una unidad" onClick={() => updateDraft(draft.map((item, at) => at === index ? { ...item, cantidad: subtractOne(item.cantidad) } : item))}>−</button><input aria-label={`Cantidad de ${product?.nombre ?? 'producto'}`} inputMode="decimal" value={line.cantidad} onChange={event => updateDraft(draft.map((item, at) => at === index ? { ...item, cantidad: event.target.value } : item))} /><button aria-label="Sumar una unidad" onClick={() => updateDraft(draft.map((item, at) => at === index ? { ...item, cantidad: addOne(item.cantidad) } : item))}>+</button><strong>{money(commerce.moneda, centsText(productCents(offer?.precio, line.cantidad)))}</strong></div><label className="sr-only" htmlFor={`draft-note-${index}`}>Comentario de {product?.nombre ?? 'producto'}</label><input id={`draft-note-${index}`} value={line.observaciones ?? ''} maxLength={500} placeholder="Comentario para cocina" onChange={event => updateDraft(draft.map((item, at) => at === index ? { ...item, observaciones: event.target.value || null } : item))} /></article>
        }) : <p className="muted">Agregá productos para preparar la nueva ronda.</p>}</section>
      </div>
      <button className="button primary full" disabled={busy || savingDraft || draftDirty || draftConflict || !draft.length || draft.some(line => !/^\d+(?:[.,]\d{1,6})?$/.test(line.cantidad) || !isPositiveQuantity(line.cantidad))} onClick={() => void mutate(() => serviceApi.confirmRound(commerce.id, branchId, current.id, { version_esperada: current.version }), next => { setOrder(next); setDraft(next.rondas?.find(round => round.estado === 'borrador')?.items.map(item => ({ id: item.id, variante_id: item.variante_id, cantidad: item.cantidad, observaciones: item.observaciones })) ?? []); setDraftDirty(false) })}>Confirmar pedido · {money(commerce.moneda, draftEstimate)}</button>
      {draftDirty && <p className="field-hint">Esperá a que el borrador quede guardado antes de confirmar la ronda.</p>}
    </section>}
    <section className="round-history"><div className="panel-heading"><h3>Historial de comandas</h3><span className="badge">{orderRounds.filter(round => round.estado !== 'borrador').length} rondas</span></div>{orderRounds.filter(round => round.estado !== 'borrador').length ? orderRounds.filter(round => round.estado !== 'borrador').map(round => <RoundHistory key={round.id} round={round} currency={commerce.moneda} canAnnul={canConfigure(role) && current.estado === 'abierto'} onAnnul={item => setReasonAction({ type: 'annul', item })} />) : <p className="muted">Todavía no hay rondas confirmadas.</p>}</section>
    <div className="table-order-actions">{canAskAccount(role) && current.estado === 'abierto' && <button className="button secondary" disabled={busy || savingDraft || draftDirty || !orderRounds.some(round => round.estado !== 'borrador')} onClick={() => void mutate(() => serviceApi.requestAccount(commerce.id, branchId, current.id, { version_esperada: current.version }))}>{current.cuenta_solicitada_en ? 'Cuenta solicitada' : 'Solicitar cuenta'}</button>}{canCharge(role) && current.estado === 'abierto' && <button className="button primary" disabled={busy || savingDraft || draftDirty} onClick={() => setAccountExpanded(value => !value)}>{accountExpanded ? 'Cerrar cobro' : current.cuenta_estado === 'confirmada' ? 'Continuar cobro' : 'Cobrar'}</button>}{canConfigure(role) && current.estado === 'abierto' && (!accountConfirmed || cents(paid) === 0n) && <button className="button danger" disabled={busy} onClick={() => setReasonAction({ type: 'cancel' })}>Cancelar atención</button>}</div>
    {accountExpanded && canCharge(role) && <section className="account-panel"><div className="panel-heading"><h3>Cuenta y cobro</h3><button className="text-button" onClick={() => setAccountExpanded(false)}>Volver</button></div><dl className="account-summary"><div><dt>Total confirmado</dt><dd>{money(commerce.moneda, confirmedTotal)}</dd></div><div><dt>Pagado</dt><dd>{money(commerce.moneda, paid)}</dd></div><div><dt>Saldo</dt><dd><strong>{money(commerce.moneda, balance)}</strong></dd></div></dl>
      {cash.loading && <Loading label="Consultando caja…" />}{cash.error && <ErrorNotice message={cash.error} retry={cash.reload} />}
      {cash.data === null && !openingCash && <div className="notice info"><p>Necesitás una caja abierta para registrar el cobro.</p><button className="button secondary" onClick={() => setOpeningCash(true)}>Abrir caja</button><Link className="context-link" to={`/comercios/${commerce.id}/sucursales/${branchId}/caja`}>Ir a caja</Link></div>}
      {openingCash && <form className="cash-open-inline" onSubmit={openCashSession}><label htmlFor="table-cash-opening">Saldo inicial</label><input id="table-cash-opening" inputMode="decimal" pattern="\d+(\.\d{1,2})?" required value={openingAmount} onChange={event => setOpeningAmount(event.target.value)} /><div className="form-actions"><button type="button" className="button secondary" onClick={() => setOpeningCash(false)}>Cancelar</button><button className="button primary" disabled={busy}>Abrir caja</button></div></form>}
      {cash.data && !accountConfirmed && <div className="account-confirm-step"><p>Confirmar la cuenta congela el consumo y el total de esta atención. Después no se pueden agregar productos.</p><button className="button primary full" disabled={busy || draftDirty || savingDraft} onClick={() => void confirmAccount()}>Confirmar cuenta y continuar</button></div>}
      {cash.data && accountConfirmed && cents(balance) > 0n && <form className="payment-form" onSubmit={event => { event.preventDefault(); const entries = payLines.filter(line => cents(line.importe) > 0n).map(line => ({ medio: line.medio, importe: line.importe, ...(line.medio === 'efectivo' && line.efectivo_recibido ? { efectivo_recibido: line.efectivo_recibido } : {}) })); if (!entries.length) return; void mutate(async () => (await serviceApi.registerPayments(commerce.id, branchId, current.id, { version_esperada: current.version, pagos: entries, cerrar: canClose })).pedido) }}>
        <h4>Registrar pago</h4>{payLines.map((line, index) => <div className="payment-row" key={index}><label htmlFor={`payment-method-${index}`}>Medio</label><select id={`payment-method-${index}`} value={line.medio} onChange={event => setPayLines(payLines.map((item, at) => at === index ? { ...item, medio: event.target.value as PaymentMethod } : item))}>{[['efectivo','Efectivo'],['debito','Débito'],['credito','Crédito'],['transferencia','Transferencia'],['billetera','Billetera']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><label htmlFor={`payment-amount-${index}`}>Importe</label><input id={`payment-amount-${index}`} inputMode="decimal" pattern="\d+(\.\d{1,2})?" value={line.importe} onChange={event => setPayLines(payLines.map((item, at) => at === index ? { ...item, importe: event.target.value } : item))} required />{line.medio === 'efectivo' && <><label htmlFor={`payment-cash-${index}`}>Efectivo recibido</label><input id={`payment-cash-${index}`} inputMode="decimal" pattern="\d+(\.\d{1,2})?" value={line.efectivo_recibido} onChange={event => setPayLines(payLines.map((item, at) => at === index ? { ...item, efectivo_recibido: event.target.value } : item))} /></>}{payLines.length > 1 && <button type="button" className="text-button" onClick={() => setPayLines(payLines.filter((_, at) => at !== index))}>Quitar medio</button>}</div>)}<div className="payment-total"><span>Este pago</span><strong>{money(commerce.moneda, paymentTotal)}</strong><button type="button" className="text-button" onClick={() => setPayLines([...payLines, { medio: 'transferencia', importe: '0.00', efectivo_recibido: '' }])}>Agregar otro medio</button></div><p className="field-hint">Si el pago cubre el saldo, se cerrará la atención. Un pago parcial la deja abierta.</p><button className="button primary full" disabled={busy || cents(paymentTotal) <= 0n || cents(paymentTotal) > cents(balance)}>{busy ? 'Registrando…' : canClose ? 'Cobrar y cerrar mesa' : 'Registrar pago parcial'}</button></form>}
      {cash.data && accountConfirmed && cents(balance) === 0n && <button className="button primary full" disabled={busy} onClick={() => void mutate(async () => (await serviceApi.registerPayments(commerce.id, branchId, current.id, { version_esperada: current.version, pagos: [], cerrar: true })).pedido)}>Cerrar mesa sin generar otro pago</button>}
    </section>}
    {reasonAction && <ReasonDialog title={reasonAction.type === 'cancel' ? 'Cancelar atención' : 'Anular ítem'} prompt={reasonAction.type === 'cancel' ? 'Motivo de cancelación' : 'Motivo de anulación'} warning={reasonAction.type === 'cancel' && orderRounds.some(round => round.items.some(item => item.estado_cocina === 'listo' || item.estado_cocina === 'entregado')) ? 'Hay productos listos o entregados. La cancelación quedará registrada y cocina conservará el aviso.' : undefined} onClose={() => setReasonAction(null)} onSubmit={reason => { if (reasonAction.type === 'cancel') return mutate(() => serviceApi.cancelOrder(commerce.id, branchId, current.id, { motivo: reason, version_esperada: current.version }), () => setReasonAction(null)); return mutate(() => serviceApi.annulItem(commerce.id, branchId, current.id, reasonAction.item.id, { motivo: reason, version_esperada: current.version }), () => setReasonAction(null)) }} />}
  </div>
}

function RoundHistory({ round, currency, canAnnul, onAnnul }: { round: OrderRound; currency: string; canAnnul: boolean; onAnnul: (item: OrderItem) => void }) {
  return <article className="round-history-card"><div className="round-history-heading"><div><strong>Ronda {round.id.slice(0, 8)}</strong><span className="small muted">{round.confirmado_en ? new Date(round.confirmado_en).toLocaleString('es-AR') : round.estado}</span></div><strong>{money(currency, round.subtotal)}</strong></div><ul>{round.items.map(item => <li key={item.id}><span>{item.cantidad} × {item.descripcion_snapshot ?? item.nombre ?? 'Producto'}{item.observaciones ? ` · ${item.observaciones}` : ''}<small className="round-item-state">{item.estado === 'anulado' ? 'Anulado' : item.estado_cocina ?? 'Pendiente'}</small></span><span className="round-item-actions">{item.importe && <strong>{money(currency, item.importe)}</strong>}{canAnnul && item.estado === 'activo' && <button className="text-button" onClick={() => onAnnul(item)}>Anular</button>}</span></li>)}</ul></article>
}

function ReasonDialog({ title, prompt, warning, onClose, onSubmit }: { title: string; prompt: string; warning?: string; onClose: () => void; onSubmit: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  return <Modal title={title} onClose={onClose} busy={busy}><form onSubmit={async event => { event.preventDefault(); setBusy(true); try { await onSubmit(reason.trim()) } finally { setBusy(false) } }}>{warning && <p className="notice info">{warning}</p>}<label htmlFor="service-action-reason">{prompt}</label><textarea id="service-action-reason" required minLength={3} maxLength={500} value={reason} onChange={event => setReason(event.target.value)} autoFocus /><div className="form-actions"><button type="button" className="button secondary" onClick={onClose}>Volver</button><button type="submit" className="button danger" disabled={busy || reason.trim().length < 3}>{busy ? 'Guardando…' : title}</button></div></form></Modal>
}
