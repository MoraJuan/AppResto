import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom'
import { useSession } from '../auth/SessionProvider'
import { catalogApi } from '../catalog/api'
import type { CommerceAccess } from '../organization/types'
import { organizationApi } from '../organization/api'
import { serviceApi } from './api'
import type { Order, OrderItem, OrderRound, PaymentMethod, PaymentMethodOption, ServiceAccount, Table } from './types'
import type { ModifierGroup } from '../catalog/api'
import { CustomerSelector, type CustomerAssignment } from '../parties/CustomerSelector'
import { useResource } from '../../shared/hooks/useResource'
import { useBranchRefresh } from './useBranchRefresh'
import { formatQuantity } from '../../shared/quantity'
import { ApiError, errorMessage } from '../../shared/api/client'
import { ErrorNotice, Loading } from '../../shared/ui/Feedback'
import { Modal } from '../../shared/ui/Modal'
import { PaymentMethodSelect, paymentMethodIsCash } from './PaymentMethods'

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
function addDecimalPrices(values: string[]) {
  const parts = values.map(value => decimalParts(value)).filter((value): value is NonNullable<typeof value> => value !== null)
  const scale = Math.max(0, ...parts.map(value => value.scale))
  const total = parts.reduce((sum, value) => sum + value.value * 10n ** BigInt(scale - value.scale), 0n)
  const digits = String(total).padStart(scale + 1, '0')
  return scale ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}` : digits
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
    {mesaId && <Modal title={chosen ? `${chosen.nombre || `Mesa ${chosen.numero}`}` : 'Mesa'} onClose={closePanel} className="service-drawer-dialog"><div className="service-drawer-body">{closeWarning && <div className="notice error" role="alert"><p>Hay cambios del borrador que todavía no se confirmaron en el servidor. Seguí editando o descartá los cambios locales antes de cerrar el panel.</p><div className="form-actions"><button className="button secondary" onClick={() => setCloseWarning(false)}>Seguir editando</button><button className="button danger" onClick={navigateToFloor}>Descartar cambios y cerrar</button></div></div>}{chosen ? <TablePanel key={chosen.id} commerce={commerce} branchId={branchId} table={chosen} activeOrderId={openOrderId(chosen) ?? currentFor(chosen)?.id} onDraftStateChange={setPendingDraft} onSaved={order => { tablesResource.reload(); ordersResource.reload(); if (order) setNotice(`Atención ${order.numero} abierta.`); else { setPendingDraft(false); setCloseWarning(false); navigate({ pathname: `${branchBase}/mesas`, search: location.search }); setNotice('Mesa disponible nuevamente.') } }} onChanged={() => { tablesResource.reload(); salonsResource.reload(); ordersResource.reload() }} /> : tablesResource.loading ? <Loading label="Recuperando la mesa…" /> : <div className="empty-state"><h2>Mesa no disponible</h2><p>El plano cambió o la mesa ya no pertenece a esta sucursal.</p><button className="button secondary" onClick={closePanel}>Volver al plano</button></div>}</div></Modal>}
  </section>
}

type DraftLine = { id?: string; variante_id: string; cantidad: string; observaciones?: string | null; modificadores?: Array<{ opcion_id: string; cantidad: number }> }
function TablePanel({ commerce, branchId, table, activeOrderId: activeOrderOverride, onDraftStateChange, onSaved, onChanged }: { commerce: CommerceAccess; branchId: string; table: Table; activeOrderId?: string; onDraftStateChange: (pending: boolean) => void; onSaved: (order: Order | null) => void; onChanged: () => void }) {
  const { session } = useSession()
  const orderId = activeOrderOverride ?? openOrderId(table)
  const orderLoad = useCallback((signal: AbortSignal) => orderId ? serviceApi.order(commerce.id, branchId, orderId, signal) : Promise.resolve(null), [commerce.id, branchId, orderId])
  const catalogLoad = useCallback((signal: AbortSignal) => catalogApi.load(commerce.id, branchId, signal), [commerce.id, branchId])
  const membersLoad = useCallback((signal: AbortSignal) => organizationApi.members(commerce.id, signal), [commerce.id])
  const cashLoad = useCallback((signal: AbortSignal) => serviceApi.currentCash(commerce.id, branchId, signal), [commerce.id, branchId])
  const cashBoxesLoad = useCallback((signal: AbortSignal) => serviceApi.cashBoxes(commerce.id, branchId, signal), [commerce.id, branchId])
  const paymentMethodsLoad = useCallback((signal: AbortSignal) => serviceApi.paymentMethods(commerce.id, signal), [commerce.id])
  const orderResource = useResource(orderLoad)
  const catalog = useResource(catalogLoad)
  const members = useResource(membersLoad)
  const cash = useResource(cashLoad)
  const cashBoxes = useResource(cashBoxesLoad)
  const paymentMethods = useResource(paymentMethodsLoad)
  useBranchRefresh(commerce.id, branchId, () => { orderResource.reload(); cash.reload(); paymentMethods.reload() })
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
  const [modifierVariantId, setModifierVariantId] = useState('')
  const [accountExpanded, setAccountExpanded] = useState(false)
  const accountsPanel = useRef<HTMLDivElement>(null)
  const [splittingAccount, setSplittingAccount] = useState(false)
  const [editingServiceMeta, setEditingServiceMeta] = useState(false)
  const [reasonAction, setReasonAction] = useState<{ type: 'cancel' } | { type: 'annul'; item: OrderItem } | null>(null)
  const [payLines, setPayLines] = useState<Array<{ medio_id: PaymentMethod; importe: string; efectivo_recibido: string; propina: string }>>([{ medio_id: '', importe: '0.00', efectivo_recibido: '', propina: '0.00' }])
  const [openingCash, setOpeningCash] = useState(false)
  const [openingAmount, setOpeningAmount] = useState('0.00')
  const [selectedBoxId, setSelectedBoxId] = useState('')
  const [busy, setBusy] = useState(false)
  const cancellationStarted = useRef(false)
  const latestDraft = useRef(draft)
  latestDraft.current = draft
  const localDraftActive = useRef(false)
  const latestOrder = useRef<Order | null>(null)
  localDraftActive.current = draftDirty || savingDraft || draftConflict
  useEffect(() => { onDraftStateChange(draftDirty || savingDraft || draftConflict) }, [draftDirty, savingDraft, draftConflict, onDraftStateChange])
  useEffect(() => { const methods = paymentMethods.data?.medios.filter(method => method.activo) ?? []; const preferred = methods.find(method => method.clase === 'efectivo')?.id ?? methods[0]?.id ?? ''; if (preferred) setPayLines(lines => lines.map(line => methods.some(method => method.id === line.medio_id) ? line : { ...line, medio_id: preferred })) }, [paymentMethods.data])

  useEffect(() => { if (!orderResource.data || (latestOrder.current && orderResource.data.version < latestOrder.current.version)) return; if (localDraftActive.current) { if (latestOrder.current && latestOrder.current.version !== orderResource.data.version) { setOrder(orderResource.data); setDraftConflict(true); setError('La atención cambió en otra pantalla; conservamos tus cambios locales.') } else setOrder(orderResource.data); return } setOrder(orderResource.data); const initial = orderResource.data.rondas?.find(round => round.estado === 'borrador')?.items.map(item => ({ id: item.id, variante_id: item.variante_id, cantidad: formatQuantity(item.cantidad).replace(',', '.'), observaciones: item.observaciones, modificadores: item.modificadores?.flatMap(modifier => modifier.opcion_id ? [{ opcion_id: modifier.opcion_id, cantidad: modifier.cantidad ?? 1 }] : []) })) ?? []; setDraft(initial); setDraftDirty(false); setDraftConflict(false) }, [orderResource.data])
  const current = order ?? orderResource.data
  latestOrder.current = current ?? null
  const resolvedOrderId = order?.id ?? orderId
  const draftRound = current?.rondas?.find(round => round.estado === 'borrador')
  const draftEstimate = useMemo(() => centsText(draft.reduce((sum, line) => { const offer = catalog.data?.ofertas.find(item => item.variante_id === line.variante_id); const groups = catalog.data?.grupos_modificadores ?? []; const additional = (line.modificadores ?? []).flatMap(selected => { const option = groups.flatMap(group => group.opciones).find(item => item.id === selected.opcion_id); return option ? [option.adicional] : [] }); return sum + productCents(addDecimalPrices([offer?.precio ?? '0', ...additional]), line.cantidad) }, 0n)), [draft, catalog.data])
  const available = useMemo(() => {
    const data = catalog.data
    if (!data) return []
    return data.productos.filter(product => product.activo && data.categorias.some(category => category.id === product.categoria_id && category.activo) && (!selectedCategory || product.categoria_id === selectedCategory) && `${product.nombre} ${product.variantes.map(variant => `${variant.nombre} ${variant.sku ?? ''}`).join(' ')}`.toLocaleLowerCase('es').includes(search.toLocaleLowerCase('es'))).flatMap(product => product.variantes.filter(variant => variant.activo && data.ofertas.some(offer => offer.variante_id === variant.id && offer.disponibilidad_efectiva)).map(variant => ({ product, variant, offer: data.ofertas.find(offer => offer.variante_id === variant.id)! })))
  }, [catalog.data, search, selectedCategory])
  const mutate = async (action: () => Promise<Order>, done?: (next: Order) => void) => {
    if (busy || cancellationStarted.current) return
    setBusy(true); setError('')
    try { const next = await action(); latestOrder.current = next; setOrder(next); done?.(next); orderResource.reload(); onChanged(); if (next.estado === 'cerrado' || next.estado === 'cancelado') onSaved(null) }
    catch (reason) { setError(errorMessage(reason)) }
    finally { setBusy(false) }
  }
  useEffect(() => {
    if (!draftDirty || !current || current.estado !== 'abierto' || !resolvedOrderId || draftConflict || reasonAction?.type === 'cancel' || cancellationStarted.current) return
    const orderAtStart = current
    const sent = JSON.stringify(draft)
    const timeout = window.setTimeout(async () => {
      if (cancellationStarted.current) return
      setSavingDraft(true); setError('')
      try {
        const saved = await serviceApi.saveDraft(commerce.id, branchId, resolvedOrderId, { version_esperada: orderAtStart.version, items: JSON.parse(sent) })
        latestOrder.current = saved; setOrder(saved)
        if (JSON.stringify(latestDraft.current) === sent) { setDraft(saved.rondas?.find(round => round.estado === 'borrador')?.items.map(item => ({ id: item.id, variante_id: item.variante_id, cantidad: formatQuantity(item.cantidad).replace(',', '.'), observaciones: item.observaciones, modificadores: item.modificadores?.flatMap(modifier => modifier.opcion_id ? [{ opcion_id: modifier.opcion_id, cantidad: modifier.cantidad ?? 1 }] : []) })) ?? []); setDraftDirty(false) }
        else setDraftDirty(true)
      } catch (reason) {
        if (reason instanceof ApiError && reason.status === 409) setDraftConflict(true)
        setError(errorMessage(reason))
      } finally { setSavingDraft(false); onChanged() }
    }, 650)
    return () => window.clearTimeout(timeout)
  }, [draftDirty, draft, current?.version, resolvedOrderId, draftConflict, reasonAction?.type, commerce.id, branchId])
  const updateDraft = (next: DraftLine[]) => { if (cancellationStarted.current) return; setDraft(next); setDraftDirty(true); setError('') }
  const addVariant = (variantId: string, modifiers: Array<{ opcion_id: string; cantidad: number }> = []) => {
    const product = catalog.data?.productos.find(item => item.variantes.some(variant => variant.id === variantId))
    if (!modifiers.length && (catalog.data?.grupos_modificadores ?? []).some(group => group.producto_id === product?.id && group.opciones.some(option => option.activo))) { setModifierVariantId(variantId); return }
    const signature = JSON.stringify([...modifiers].sort((a, b) => a.opcion_id.localeCompare(b.opcion_id)))
    const line = draft.find(item => item.variante_id === variantId && !item.observaciones && JSON.stringify([...(item.modificadores ?? [])].sort((a, b) => a.opcion_id.localeCompare(b.opcion_id))) === signature)
    if (line) updateDraft(draft.map(item => item === line ? { ...item, cantidad: addOne(item.cantidad) } : item))
    else updateDraft([...draft, { variante_id: variantId, cantidad: '1', observaciones: null, ...(modifiers.length ? { modificadores: modifiers } : {}) }])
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
    try { const boxes = cashBoxes.data?.cajas.filter(box => box.activo) ?? []; await serviceApi.openCash(commerce.id, branchId, { saldo_inicial: openingAmount.trim(), ...(boxes.length > 1 && selectedBoxId ? { caja_id: selectedBoxId } : {}) }); cash.reload(); setOpeningCash(false) }
    catch (reason) { setError(errorMessage(reason)) } finally { setBusy(false) }
  }
  async function cancelService(reason: string) {
    if (!current || busy || savingDraft || cancellationStarted.current) return
    cancellationStarted.current = true
    setBusy(true); setError('')
    try {
      await serviceApi.cancelOrder(commerce.id, branchId, current.id, { motivo: reason, version_esperada: current.version })
      setReasonAction(null); setDraft([]); setDraftDirty(false); setDraftConflict(false)
      onDraftStateChange(false)
      onChanged()
      onSaved(null)
    } catch (cause) {
      cancellationStarted.current = false
      setError(errorMessage(cause))
    } finally { setBusy(false) }
  }
  const activeCashBoxes = cashBoxes.data?.cajas.filter(box => box.activo) ?? []
  useEffect(() => { if (!selectedBoxId && activeCashBoxes.length === 1) setSelectedBoxId(activeCashBoxes[0].id) }, [activeCashBoxes, selectedBoxId])
  async function confirmAccount() {
    if (!current || busy) return
    setBusy(true); setError('')
    try { const result = await serviceApi.confirmAccount(commerce.id, branchId, current.id, { version_esperada: current.version }); setOrder({ ...result.pedido, cuenta_estado: result.cuenta.estado, total_confirmado: result.cuenta.total, pagado: result.cuenta.abonado, saldo: result.cuenta.saldo }); orderResource.reload(); onChanged() }
    catch (reason) { setError(errorMessage(reason)) } finally { setBusy(false) }
  }
  async function saveServiceMeta(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!current || busy) return
    const data = new FormData(event.currentTarget)
    const diners = Number(data.get('comensales'))
    if (!Number.isInteger(diners) || diners < 1) { setError('Ingresá al menos un comensal.'); return }
    await mutate(() => serviceApi.updateOrder(commerce.id, branchId, current.id, { nombre_contacto: current.nombre_contacto, telefono_contacto: current.telefono_contacto, observaciones: current.observaciones, comensales: diners, camarero_id: String(data.get('camarero_id') ?? '') || null, version_esperada: current.version }), () => setEditingServiceMeta(false))
  }
  const confirmedTotal = current?.total_confirmado ?? current?.total ?? '0.00'
  const paid = current?.pagado ?? '0.00'
  const balance = current?.saldo ?? centsText(cents(confirmedTotal) - cents(paid))
  const singleAccount = current?.cuentas?.length === 1 ? current.cuentas[0] : undefined
  const hasSplitAccounts = splittingAccount || (current?.cuentas?.length ?? 0) > 1 || singleAccount?.estado === 'abierta' || Boolean(singleAccount?.etiqueta || singleAccount?.comensal_nro)
  useEffect(() => { if (singleAccount?.estado === 'abierta') setSplittingAccount(true) }, [singleAccount?.id, singleAccount?.estado])
  const accountConfirmed = (current?.cuenta_estado ?? singleAccount?.estado) === 'confirmada'
  const paymentTotal = centsText(payLines.reduce((sum, item) => sum + cents(item.importe), 0n))
  const invalidCashPayment = payLines.some(line => paymentMethodIsCash(paymentMethods.data?.medios ?? [], line.medio_id) && cents(line.importe) > 0n && cents(line.efectivo_recibido) < cents(line.importe) + cents(line.propina))
  const canClose = cents(paymentTotal) === cents(balance)
  const categories = catalog.data?.categorias.filter(category => category.activo).sort((a, b) => a.orden - b.orden) ?? []
  const activeMembers = members.data?.filter(member => member.activo && member.rol === 'mozo') ?? []
  const role = commerce.rol
  const sessionMember = activeMembers.find(member => member.usuario_id === session?.usuario.id && member.rol === 'mozo')
  const orderRounds = current?.rondas ?? []
  useEffect(() => { if (accountConfirmed && payLines.length === 1 && cents(payLines[0].importe) === 0n) setPayLines([{ medio_id: payLines[0].medio_id, importe: balance, efectivo_recibido: balance, propina: '0.00' }]) }, [accountConfirmed, balance])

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
    <div className="table-order-summary"><div><span className="eyebrow">ATENCIÓN {current.numero}</span><p>{current.comensales ?? '—'} comensales · {activeMembers.find(member => member.id === current.camarero_id)?.nombre ?? (current.camarero_id ? 'Mozo asignado' : 'Sin mozo asignado')}{current.abierto_en ? ` · Abierta hace ${duration(current.abierto_en)}` : ''}</p>{current.cuenta_solicitada_en && <span className="badge bill">Cuenta solicitada · {money(commerce.moneda, confirmedTotal)}</span>}</div><div className="table-order-totals"><span>Total de atención</span><strong>{money(commerce.moneda, current.total_confirmado ?? current.total)}</strong><button className="button secondary" type="button" onClick={() => window.print()}>Imprimir precuenta</button>{current.estado === 'abierto' && canAskAccount(role) && <button className="text-button" type="button" onClick={() => setEditingServiceMeta(value => !value)}>{editingServiceMeta ? 'Cerrar edición' : 'Editar comensales y mozo'}</button>}</div></div>
    {current.estado === 'abierto' && canAskAccount(role) && <section className="panel customer-assignment-panel"><h3>Cliente del pedido</h3><CustomerSelector commerceId={commerce.id} branchId={branchId} orderId={current.id} customerId={current.cliente_id ?? null} onAssigned={(assignment: CustomerAssignment) => { setOrder(value => value ? { ...value, cliente_id: assignment.cliente_id, cliente_nombre_snapshot: assignment.cliente_nombre_snapshot, cliente_telefono_snapshot: assignment.cliente_telefono_snapshot, version: assignment.version } : value); orderResource.reload(); onChanged() }} /></section>}
    <section className="printable-bill" aria-label="Precuenta para imprimir">
      <h1>{commerce.nombre}</h1><p>Precuenta · Mesa {table.numero} · Atención {current.numero}</p>
      <p>{new Date().toLocaleString('es-AR')} · {current.comensales ?? '—'} comensales</p>
      <hr />
      <ul>{current.items.filter(item => item.estado === 'activo').flatMap(item => {
        const name = item.descripcion_snapshot ?? item.nombre ?? 'Producto'
        const detail = [item.modificadores?.map(modifier => modifier.nombre_snapshot).filter(Boolean).join(' · '), item.componentes_combo_snapshot?.length ? `Incluye: ${item.componentes_combo_snapshot.map(component => `${formatQuantity(component.cantidad)} × ${component.nombre_snapshot}`).join(' · ')}` : ''].filter(Boolean).join(' · ')
        const assignments = item.asignaciones ?? []
        if (!current.cuentas?.length || !assignments.length) return !current.cuentas?.length ? [<li key={item.id}><span>{formatQuantity(item.cantidad)} × {name}{detail ? ` · ${detail}` : ''}{item.pedido_origen_numero ? ` · Recibido de atención ${item.pedido_origen_numero}` : ''}{item.comanda_origen_numero ? ` · Comanda ${item.comanda_origen_numero}` : ''}</span><span>{item.importe ? money(commerce.moneda, item.importe) : '—'}</span></li>] : []
        return assignments.map((assignment, index) => <li key={`${item.id}-${assignment.cuenta_id}-${index}`}><span>{formatQuantity(assignment.cantidad)} × {name}{detail ? ` · ${detail}` : ''} · {assignment.cuenta_etiqueta || `Cuenta ${assignment.cuenta_numero ?? ''}`}{assignment.pedido_origen_numero ? ` · Recibido de atención ${assignment.pedido_origen_numero}` : ''}{item.comanda_origen_numero ? ` · Comanda ${item.comanda_origen_numero}` : ''}</span><span>{money(commerce.moneda, assignment.importe)}</span></li>)
      })}</ul>
      {current.cuentas?.length ? <><hr /><h2>Cuentas</h2><ul>{current.cuentas.filter(account => account.estado !== 'anulada').map(account => <li key={account.id}><span>{account.etiqueta || `Cuenta ${account.numero}`}{account.comensal_nro ? ` · Comensal ${account.comensal_nro}` : ''} · {account.estado}</span><span>{money(commerce.moneda, account.total)} · saldo {money(commerce.moneda, account.saldo)}</span></li>)}</ul></> : null}
      {current.traslados_salientes?.length ? <><hr /><h2>Consumo trasladado</h2><ul>{current.traslados_salientes.flatMap(transfer => transfer.items.map((moved, index) => <li key={`${transfer.id}-${index}`}><span>{formatQuantity(moved.cantidad)} × {current.items.find(item => item.id === moved.item_id)?.descripcion_snapshot ?? current.items.find(item => item.id === moved.item_id)?.nombre ?? 'Producto'} · Atención destino {transfer.pedido_destino_numero} · {transfer.motivo}</span><span>{money(commerce.moneda, moved.importe)}</span></li>))}</ul></> : null}
      <hr /><strong>Total de atención: {money(commerce.moneda, current.total_confirmado ?? current.total)}</strong>
      {current.total_sin_asignar && cents(current.total_sin_asignar) > 0n && <p>Consumo sin asignar: {money(commerce.moneda, current.total_sin_asignar)}</p>}
      <p>Precuenta informativa, no fiscal.</p>
    </section>
    {editingServiceMeta && current.estado === 'abierto' && <form className="service-meta-form panel" onSubmit={event => void saveServiceMeta(event)}><div><label htmlFor="service-diners">Comensales</label><input id="service-diners" name="comensales" type="number" min="1" step="1" defaultValue={current.comensales ?? 1} required /></div><div><label htmlFor="service-waiter">Mozo</label><select id="service-waiter" name="camarero_id" defaultValue={current.camarero_id ?? ''}><option value="">Sin asignar</option>{activeMembers.map(member => <option key={member.id} value={member.id}>{member.nombre}</option>)}</select></div><button className="button primary" disabled={busy}>Guardar datos</button></form>}
    {(error || orderResource.error) && <ErrorNotice message={error || orderResource.error} retry={orderResource.reload} />}
    {draftConflict && <div className="notice error" role="alert"><p>La atención cambió mientras editabas. Conservamos tu borrador local; revisá el historial y elegí qué versión guardar.</p><button className="button secondary" onClick={() => { setDraft(orderResource.data?.rondas?.find(round => round.estado === 'borrador')?.items.map(item => ({ id: item.id, variante_id: item.variante_id, cantidad: formatQuantity(item.cantidad).replace(',', '.'), observaciones: item.observaciones, modificadores: item.modificadores?.flatMap(modifier => modifier.opcion_id ? [{ opcion_id: modifier.opcion_id, cantidad: modifier.cantidad ?? 1 }] : []) })) ?? []); setOrder(orderResource.data ?? null); setDraftConflict(false); setDraftDirty(false); setError('') }}>Reemplazar por la versión del servidor</button></div>}
    {current.estado === 'abierto' && <section className="draft-section" aria-labelledby="draft-title">
      <div className="panel-heading"><div><h3 id="draft-title">Nueva ronda</h3><p className="small muted">Los cambios se guardan en el servidor antes de confirmar.</p></div><span className="save-state" role="status">{savingDraft ? 'Guardando…' : draftDirty ? 'Pendiente de guardado' : draftRound ? 'Guardado' : 'Sin líneas'}</span></div>
      <div className="order-builder">
        <section className="order-catalog" aria-label="Catálogo para la atención">
          <label htmlFor="order-product-search">Buscar por nombre o SKU</label><input id="order-product-search" type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Producto o SKU" />
          {catalog.error && <ErrorNotice message={catalog.error} retry={catalog.reload} />}{catalog.loading && <Loading label="Cargando catálogo…" />}
          <div className="catalog-category-tabs" role="group" aria-label="Categorías"> <button className={!selectedCategory ? 'active' : ''} onClick={() => setSelectedCategory('')}>Todas</button>{categories.map(category => <button key={category.id} className={selectedCategory === category.id ? 'active' : ''} onClick={() => setSelectedCategory(category.id)}>{category.categoria_padre_id ? `↳ ${category.nombre}` : category.nombre}</button>)}</div>
          {catalog.data && <div className="quick-products">{available.map(({ product, variant, offer }) => <button key={variant.id} className="quick-product" onClick={() => addVariant(variant.id)} disabled={savingDraft || draftConflict}><span><strong>{product.nombre}</strong><small>{variant.nombre}{variant.sku ? ` · SKU ${variant.sku}` : ''}</small>{product.tipo === 'combo' && <small>Incluye: {(product.componentes_combo ?? []).map(component => `${formatQuantity(component.cantidad)} × ${component.nombre}`).join(' · ') || 'Componentes pendientes'}</small>}</span><strong>{money(commerce.moneda, offer.precio)} <span aria-hidden="true">+</span></strong></button>)}{!available.length && <p className="muted">No hay presentaciones disponibles para esta búsqueda.</p>}</div>}
        </section>
        <section className="order-draft-list" aria-label="Consumo de la nueva ronda"><div className="panel-heading"><h4>Consumo por confirmar</h4><strong>{money(commerce.moneda, draftEstimate)}</strong></div>{draft.length ? draft.map((line, index) => {
          const product = catalog.data?.productos.find(item => item.variantes.some(variant => variant.id === line.variante_id))
          const variant = product?.variantes.find(item => item.id === line.variante_id)
          const offer = catalog.data?.ofertas.find(item => item.variante_id === line.variante_id)
          const selectedOptions = (line.modificadores ?? []).flatMap(selected => { const option = (catalog.data?.grupos_modificadores ?? []).flatMap(group => group.opciones).find(item => item.id === selected.opcion_id); return option ? [option] : [] })
          const linePrice = addDecimalPrices([offer?.precio ?? '0', ...selectedOptions.map(option => option.adicional)])
          return <article className="draft-line" key={line.id ?? `${line.variante_id}-${index}`}><div className="draft-line-heading"><div><strong>{product?.nombre ?? 'Producto'}</strong><span className="small muted">{variant?.nombre ?? 'Presentación'}{selectedOptions.length ? ` · ${selectedOptions.map(option => option.nombre).join(' · ')}` : ''}</span></div><button className="text-button" aria-label={`Quitar ${product?.nombre ?? 'producto'}`} onClick={() => updateDraft(draft.filter((_, at) => at !== index))}>Quitar</button></div><div className="draft-line-controls"><button aria-label="Restar una unidad" onClick={() => updateDraft(draft.map((item, at) => at === index ? { ...item, cantidad: subtractOne(item.cantidad) } : item))}>−</button><input aria-label={`Cantidad de ${product?.nombre ?? 'producto'}`} inputMode="decimal" value={line.cantidad} onChange={event => updateDraft(draft.map((item, at) => at === index ? { ...item, cantidad: event.target.value } : item))} /><button aria-label="Sumar una unidad" onClick={() => updateDraft(draft.map((item, at) => at === index ? { ...item, cantidad: addOne(item.cantidad) } : item))}>+</button><strong>{money(commerce.moneda, centsText(productCents(linePrice, line.cantidad)))}</strong></div><label className="sr-only" htmlFor={`draft-note-${index}`}>Comentario de {product?.nombre ?? 'producto'}</label><input id={`draft-note-${index}`} value={line.observaciones ?? ''} maxLength={500} placeholder="Comentario para cocina" onChange={event => updateDraft(draft.map((item, at) => at === index ? { ...item, observaciones: event.target.value || null } : item))} /></article>
        }) : <p className="muted">Agregá productos para preparar la nueva ronda.</p>}</section>
      </div>
      <button className="button primary full" disabled={busy || savingDraft || draftDirty || draftConflict || !draft.length || draft.some(line => !/^\d+(?:[.,]\d{1,6})?$/.test(line.cantidad) || !isPositiveQuantity(line.cantidad))} onClick={() => void mutate(() => serviceApi.confirmRound(commerce.id, branchId, current.id, { version_esperada: current.version }), next => { latestOrder.current = next; setOrder(next); setDraft(next.rondas?.find(round => round.estado === 'borrador')?.items.map(item => ({ id: item.id, variante_id: item.variante_id, cantidad: formatQuantity(item.cantidad).replace(',', '.'), observaciones: item.observaciones, modificadores: item.modificadores?.flatMap(modifier => modifier.opcion_id ? [{ opcion_id: modifier.opcion_id, cantidad: modifier.cantidad ?? 1 }] : []) })) ?? []); setDraftDirty(false) })}>Confirmar pedido · {money(commerce.moneda, draftEstimate)}</button>
      {draftDirty && <p className="field-hint">Esperá a que el borrador quede guardado antes de confirmar la ronda.</p>}
    </section>}
    <section className="round-history"><div className="panel-heading"><h3>Historial de comandas</h3><span className="badge">{orderRounds.filter(round => round.estado !== 'borrador').length} rondas</span></div>{orderRounds.filter(round => round.estado !== 'borrador').length ? orderRounds.filter(round => round.estado !== 'borrador').map(round => <RoundHistory key={round.id} round={round} currency={commerce.moneda} canAnnul={canConfigure(role) && current.estado === 'abierto'} onAnnul={item => setReasonAction({ type: 'annul', item })} />) : <p className="muted">Todavía no hay rondas confirmadas.</p>}</section>
    <div className="table-order-actions">{canAskAccount(role) && current.estado === 'abierto' && <button className="button secondary" disabled={busy || savingDraft || draftDirty || !orderRounds.some(round => round.estado !== 'borrador')} onClick={() => void mutate(() => serviceApi.requestAccount(commerce.id, branchId, current.id, { version_esperada: current.version }), next => { if (canCharge(role) && !hasSplitAccounts && (next.cuentas?.length ?? 0) <= 1) setAccountExpanded(true) })}>{current.cuenta_solicitada_en ? 'Cuenta solicitada' : 'Solicitar cuenta'}</button>}{canCharge(role) && current.estado === 'abierto' && <button className="button primary" disabled={busy || savingDraft || draftDirty} onClick={() => { if (hasSplitAccounts) accountsPanel.current?.scrollIntoView({ block: 'start' }); else { setSplittingAccount(false); setAccountExpanded(value => !value) } }}>{hasSplitAccounts ? 'Ver cuentas y cobrar' : accountExpanded ? 'Cerrar cobro' : current.cuenta_solicitada_en ? 'Cobrar' : accountConfirmed ? 'Continuar cobro' : 'Cobrar'}</button>}{canAskAccount(role) && current.estado === 'abierto' && !hasSplitAccounts && !accountConfirmed && !splittingAccount && <button className="button secondary" disabled={busy || savingDraft || draftDirty} onClick={() => { setSplittingAccount(true); setAccountExpanded(false) }}>Dividir cuenta</button>}{canConfigure(role) && current.estado === 'abierto' && cents(paid) === 0n && <button className="button danger" disabled={busy || savingDraft} onClick={() => setReasonAction({ type: 'cancel' })}>Cancelar atención</button>}</div>
    {hasSplitAccounts && <div ref={accountsPanel}><AccountsWorkspace order={current} commerceId={commerce.id} branchId={branchId} currency={commerce.moneda} role={role} cashAvailable={Boolean(cash.data)} paymentMethods={paymentMethods.data?.medios ?? []} onReload={() => { orderResource.reload(); onChanged() }} onUpdated={next => { latestOrder.current = next; setOrder(next); orderResource.reload(); onChanged(); if (next.estado === 'cerrado' || next.estado === 'cancelado') onSaved(null) }} /></div>}
    {accountExpanded && canCharge(role) && !hasSplitAccounts && <section className="account-panel"><div className="panel-heading"><h3>Cuenta y cobro</h3><button className="text-button" onClick={() => setAccountExpanded(false)}>Volver</button></div><dl className="account-summary"><div><dt>Total confirmado</dt><dd>{money(commerce.moneda, confirmedTotal)}</dd></div><div><dt>Pagado</dt><dd>{money(commerce.moneda, paid)}</dd></div><div><dt>Saldo</dt><dd><strong>{money(commerce.moneda, balance)}</strong></dd></div></dl>
      {cash.loading && <Loading label="Consultando caja…" />}{cash.error && <ErrorNotice message={cash.error} retry={cash.reload} />}
      {cash.data === null && !openingCash && <div className="notice info"><p>Necesitás una caja abierta para registrar el cobro.</p><button className="button secondary" onClick={() => setOpeningCash(true)}>Abrir caja</button><Link className="context-link" to={`/comercios/${commerce.id}/sucursales/${branchId}/caja`}>Ir a caja</Link></div>}
      {openingCash && <form className="cash-open-inline" onSubmit={openCashSession}>{activeCashBoxes.length > 1 && <><label htmlFor="table-cash-box">Caja</label><select id="table-cash-box" value={selectedBoxId} onChange={event => setSelectedBoxId(event.target.value)} required><option value="">Seleccioná una caja</option>{activeCashBoxes.map(box => <option key={box.id} value={box.id}>{box.nombre}</option>)}</select></>}{activeCashBoxes.length === 1 && <p className="small muted">Caja: {activeCashBoxes[0].nombre}</p>}<label htmlFor="table-cash-opening">Saldo inicial</label><input id="table-cash-opening" inputMode="decimal" pattern="\d+(\.\d{1,2})?" required value={openingAmount} onChange={event => setOpeningAmount(event.target.value)} /><div className="form-actions"><button type="button" className="button secondary" onClick={() => setOpeningCash(false)}>Cancelar</button><button className="button primary" disabled={busy || cashBoxes.loading || activeCashBoxes.length > 1 && !selectedBoxId}>Abrir caja</button></div></form>}
      {cash.data && !accountConfirmed && <div className="account-confirm-step"><p>Confirmar la cuenta congela el consumo y el total de esta atención. Después no se pueden agregar productos.</p><button className="button primary full" disabled={busy || draftDirty || savingDraft} onClick={() => void confirmAccount()}>Confirmar cuenta y continuar</button></div>}
      {cash.data && accountConfirmed && cents(balance) > 0n && <form className="payment-form" onSubmit={event => { event.preventDefault(); const entries = payLines.filter(line => cents(line.importe) > 0n).map(line => ({ medio_id: line.medio_id, importe: line.importe, ...(paymentMethodIsCash(paymentMethods.data?.medios ?? [], line.medio_id) && line.efectivo_recibido ? { efectivo_recibido: line.efectivo_recibido } : {}), ...(cents(line.propina) > 0n ? { propina: line.propina } : {}) })); if (!entries.length || invalidCashPayment) return; void mutate(async () => (await serviceApi.registerPayments(commerce.id, branchId, current.id, { version_esperada: current.version, pagos: entries, cerrar: canClose })).pedido) }}>
        <h4>Registrar pago</h4>{payLines.map((line, index) => <div className="payment-row" key={index}><PaymentMethodSelect id={`payment-method-${index}`} value={line.medio_id} methods={paymentMethods.data?.medios ?? []} onChange={medio_id => setPayLines(payLines.map((item, at) => at === index ? { ...item, medio_id } : item))} /><label htmlFor={`payment-amount-${index}`}>Importe</label><input id={`payment-amount-${index}`} inputMode="decimal" pattern="\d+(\.\d{1,2})?" value={line.importe} onChange={event => setPayLines(payLines.map((item, at) => at === index ? { ...item, importe: event.target.value } : item))} required /><label htmlFor={`payment-tip-${index}`}>Propina</label><input id={`payment-tip-${index}`} inputMode="decimal" pattern="\d+(\.\d{1,2})?" value={line.propina} onChange={event => setPayLines(payLines.map((item, at) => at === index ? { ...item, propina: event.target.value } : item))} />{paymentMethodIsCash(paymentMethods.data?.medios ?? [], line.medio_id) && <><label htmlFor={`payment-cash-${index}`}>Efectivo recibido</label><input id={`payment-cash-${index}`} inputMode="decimal" pattern="\d+(\.\d{1,2})?" value={line.efectivo_recibido} required onChange={event => setPayLines(payLines.map((item, at) => at === index ? { ...item, efectivo_recibido: event.target.value } : item))} /><span className="small muted">Vuelto: {money(commerce.moneda, centsText(cents(line.efectivo_recibido) > cents(line.importe) + cents(line.propina) ? cents(line.efectivo_recibido) - cents(line.importe) - cents(line.propina) : 0n))}</span></>}{payLines.length > 1 && <button type="button" className="text-button" onClick={() => setPayLines(payLines.filter((_, at) => at !== index))}>Quitar medio</button>}</div>)}<div className="payment-total"><span>Este pago</span><strong>{money(commerce.moneda, paymentTotal)}</strong><button type="button" className="text-button" onClick={() => setPayLines([...payLines, { medio_id: paymentMethods.data?.medios.find(method => method.clase === 'otro' && method.activo)?.id ?? paymentMethods.data?.medios.find(method => method.activo)?.id ?? '', importe: '0.00', efectivo_recibido: '', propina: '0.00' }])}>Agregar otro medio</button></div><p className="field-hint">La propina se registra separada del total de la cuenta. Un pago parcial deja la atención abierta.</p>{invalidCashPayment && <p className="field-hint" role="alert">El efectivo recibido debe cubrir el importe y la propina.</p>}<button className="button primary full" disabled={busy || invalidCashPayment || !paymentMethods.data?.medios.some(method => method.activo) || cents(paymentTotal) <= 0n || cents(paymentTotal) > cents(balance)}>{busy ? 'Registrando…' : canClose ? 'Cobrar y cerrar mesa' : 'Registrar pago parcial'}</button></form>}
      {cash.data && accountConfirmed && cents(balance) === 0n && <button className="button primary full" disabled={busy} onClick={() => void mutate(async () => (await serviceApi.registerPayments(commerce.id, branchId, current.id, { version_esperada: current.version, pagos: [], cerrar: true })).pedido)}>Cerrar mesa sin generar otro pago</button>}
    </section>}
    {modifierVariantId && <ModifierPicker groups={(catalog.data?.grupos_modificadores ?? []).filter(group => group.producto_id === catalog.data?.productos.find(product => product.variantes.some(variant => variant.id === modifierVariantId))?.id)} onClose={() => setModifierVariantId('')} onAdd={modifiers => { addVariant(modifierVariantId, modifiers); setModifierVariantId('') }} />}
    {reasonAction && <ReasonDialog title={reasonAction.type === 'cancel' ? 'Cancelar atención' : 'Anular ítem'} prompt={reasonAction.type === 'cancel' ? 'Motivo de cancelación' : 'Motivo de anulación'} warning={reasonAction.type === 'cancel' && orderRounds.some(round => round.items.some(item => item.estado_cocina === 'listo' || item.estado_cocina === 'entregado')) ? 'Hay productos listos o entregados. La cancelación quedará registrada y cocina conservará el aviso.' : undefined} onClose={() => setReasonAction(null)} onSubmit={reason => { if (reasonAction.type === 'cancel') return cancelService(reason); return mutate(() => serviceApi.annulItem(commerce.id, branchId, current.id, reasonAction.item.id, { motivo: reason, version_esperada: current.version }), () => setReasonAction(null)) }} />}
  </div>
}

function ModifierPicker({ groups, onClose, onAdd }: { groups: ModifierGroup[]; onClose: () => void; onAdd: (modifiers: Array<{ opcion_id: string; cantidad: number }>) => void }) {
  const [selected, setSelected] = useState<Record<string, string[]>>({})
  const [error, setError] = useState('')
  const activeGroups = groups.filter(group => group.opciones.some(option => option.activo)).sort((a, b) => a.orden - b.orden)
  return <Modal title="Elegir opciones" onClose={onClose}><form onSubmit={event => { event.preventDefault(); const invalid = activeGroups.find(group => (selected[group.id]?.length ?? 0) < group.min_selecciones || (selected[group.id]?.length ?? 0) > group.max_selecciones); if (invalid) { setError(`Elegí entre ${invalid.min_selecciones} y ${invalid.max_selecciones} opciones en ${invalid.nombre}.`); return } onAdd(activeGroups.flatMap(group => (selected[group.id] ?? []).map(opcion_id => ({ opcion_id, cantidad: 1 })))) }}>
    {error && <ErrorNotice message={error} />}
    {activeGroups.map(group => <fieldset className="modifier-picker-group" key={group.id}><legend>{group.nombre} <span className="small muted">{group.min_selecciones ? `Requerido · ${group.min_selecciones}–${group.max_selecciones}` : `Opcional · hasta ${group.max_selecciones}`}</span></legend>{group.opciones.filter(option => option.activo).sort((a, b) => a.orden - b.orden).map(option => { const values = selected[group.id] ?? []; const checked = values.includes(option.id); return <label className="modifier-picker-option" key={option.id}><input type={group.max_selecciones === 1 ? 'radio' : 'checkbox'} name={`modifier-${group.id}`} checked={checked} onChange={event => setSelected(current => ({ ...current, [group.id]: event.target.type === 'radio' ? [option.id] : event.target.checked ? [...values, option.id] : values.filter(id => id !== option.id) }))} disabled={!checked && group.max_selecciones > 0 && values.length >= group.max_selecciones} /><span>{option.nombre}</span><span>{option.adicional === '0' || option.adicional === '0.0000' ? 'Sin adicional' : `+ ${option.adicional}`}</span></label> })}</fieldset>)}
    <div className="form-actions"><button type="button" className="button secondary" onClick={onClose}>Cancelar</button><button className="button primary" type="submit">Agregar al consumo</button></div>
  </form></Modal>
}

function AccountsWorkspace({ order, commerceId, branchId, currency, role, cashAvailable, paymentMethods, onReload, onUpdated }: { order: Order; commerceId: string; branchId: string; currency: string; role: CommerceAccess['rol']; cashAvailable: boolean; paymentMethods: PaymentMethodOption[]; onReload: () => void; onUpdated: (order: Order) => void }) {
  const [label, setLabel] = useState('')
  const [diner, setDiner] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [transferOpen, setTransferOpen] = useState(false)
  const [transferNotice, setTransferNotice] = useState('')
  const accounts = order.cuentas ?? []
  order = { ...order, items: order.items.map(item => ({ ...item, asignaciones: accounts.flatMap(account => account.asignaciones ? account.asignaciones.filter(assignment => assignment.item_id === item.id).map(assignment => ({ ...assignment, cuenta_id: account.id })) : (item.asignaciones ?? []).filter(assignment => assignment.cuenta_id === account.id)) })) }
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return
    const accountLabel = label.trim()
    setBusy(true); setError('')
    try { await serviceApi.createAccount(commerceId, branchId, order.id, { version_esperada_pedido: order.version, ...(accountLabel ? { etiqueta: accountLabel } : {}), ...(diner ? { comensal_nro: Number(diner) } : {}) }); setLabel(''); setDiner(''); onUpdated(await serviceApi.order(commerceId, branchId, order.id, new AbortController().signal)) }
    catch (cause) { setError(errorMessage(cause)) } finally { setBusy(false) }
  }
  return <section className="account-panel accounts-workspace"><div className="panel-heading"><div><h3>Cuentas de esta atención</h3><p className="small muted">Distribuí líneas confirmadas sin duplicar cantidades.</p></div><div className="account-header-actions">{(role === 'propietario' || role === 'encargado') && order.estado === 'abierto' && accounts.some(account => account.estado === 'abierta' && cents(account.abonado) === 0n) && <button className="button secondary" onClick={() => setTransferOpen(true)}>Trasladar consumo</button>}<span className="badge">{accounts.filter(account => account.estado !== 'anulada').length}</span></div></div>
    {transferNotice && <div className="notice success" role="status">{transferNotice}</div>}
    {error && <ErrorNotice message={error} />}
    {order.total_sin_asignar !== undefined && <p className="account-unassigned">Consumo sin asignar: <strong>{money(currency, order.total_sin_asignar)}</strong></p>}
    {order.traslados_salientes?.length ? <section className="account-transfer-history" aria-label="Consumo trasladado a otras atenciones"><h4>Traslados salientes</h4><ul>{order.traslados_salientes.flatMap(transfer => transfer.items.map((moved, index) => <li key={`${transfer.id}-${index}`}><span>{formatQuantity(moved.cantidad)} × {order.items.find(item => item.id === moved.item_id)?.descripcion_snapshot ?? order.items.find(item => item.id === moved.item_id)?.nombre ?? 'Producto'} · Atención {transfer.pedido_destino_numero}</span><strong>{money(currency, moved.importe)}</strong><small>{transfer.motivo} · {new Date(transfer.registrado_en).toLocaleString('es-AR')}</small></li>))}</ul></section> : null}
    {accounts.map(account => <AccountCard key={`${account.id}-${order.version}`} account={account} order={order} commerceId={commerceId} branchId={branchId} currency={currency} role={role} cashAvailable={cashAvailable} paymentMethods={paymentMethods} onReload={onReload} onUpdated={onUpdated} />)}
    {order.estado === 'abierto' && role !== 'cocina' && <form className="new-account-form" onSubmit={create}><div><label htmlFor="new-account-label">Etiqueta <span className="optional">(opcional)</span></label><input id="new-account-label" value={label} onChange={event => setLabel(event.target.value)} maxLength={80} placeholder="Ej. Cuenta 1" /></div><div><label htmlFor="new-account-diner">Comensal <span className="optional">(opcional)</span></label><input id="new-account-diner" type="number" min="1" step="1" value={diner} onChange={event => setDiner(event.target.value)} /></div><button className="button secondary" disabled={busy}>{busy ? 'Creando…' : 'Crear cuenta'}</button></form>}
    {!accounts.length && <p className="small muted">Todavía no hay cuentas; podés crear una para empezar a repartir el consumo.</p>}
    {transferOpen && <TransferConsumption source={order} accounts={accounts} commerceId={commerceId} branchId={branchId} onClose={() => setTransferOpen(false)} onSaved={destinationNumber => { setTransferOpen(false); setTransferNotice(`Consumo trasladado a la atención ${destinationNumber}. El servidor conserva el historial en origen y destino.`); onReload() }} />}
  </section>
}

function TransferConsumption({ source, accounts, commerceId, branchId, onClose, onSaved }: { source: Order; accounts: ServiceAccount[]; commerceId: string; branchId: string; onClose: () => void; onSaved: (destinationNumber: number) => void }) {
  const [destinationId, setDestinationId] = useState('')
  const [sourceAccountId, setSourceAccountId] = useState(accounts.find(account => account.estado === 'abierta' && cents(account.abonado) === 0n)?.id ?? '')
  const [itemId, setItemId] = useState('')
  const [destinationAccountId, setDestinationAccountId] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ordersLoad = useCallback((signal: AbortSignal) => serviceApi.orders(commerceId, branchId, signal), [commerceId, branchId])
  const orders = useResource(ordersLoad)
  const candidates = (orders.data ?? []).filter(order => order.id !== source.id && order.estado === 'abierto')
  useEffect(() => { if (!destinationId && candidates.length) setDestinationId(candidates[0].id) }, [destinationId, candidates])
  const destinationLoad = useCallback((signal: AbortSignal) => destinationId ? serviceApi.order(commerceId, branchId, destinationId, signal) : Promise.resolve(null), [commerceId, branchId, destinationId])
  const destinationResource = useResource(destinationLoad)
  const destination = destinationResource.data
  const eligibleSourceAccounts = accounts.filter(account => account.estado === 'abierta' && cents(account.abonado) === 0n)
  const sourceAccount = eligibleSourceAccounts.find(account => account.id === sourceAccountId)
  const eligibleItems = source.items.filter(item => item.estado === 'activo' && item.asignaciones?.some(assignment => assignment.cuenta_id === sourceAccountId && decimalMicros(assignment.cantidad) !== null && (decimalMicros(assignment.cantidad) ?? 0n) > 0n))
  const destinationAccounts = (destination?.cuentas ?? []).filter(account => account.estado === 'abierta' && cents(account.abonado) === 0n)
  useEffect(() => { if (!itemId && eligibleItems.length) setItemId(eligibleItems[0].id) }, [itemId, eligibleItems])
  useEffect(() => { if (!destinationAccountId && destinationAccounts.length) setDestinationAccountId(destinationAccounts[0].id) }, [destinationAccountId, destinationAccounts])
  const sourceAssignment = source.items.find(item => item.id === itemId)?.asignaciones?.find(assignment => assignment.cuenta_id === sourceAccountId)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy || !destination || !sourceAccount || !itemId || !destinationAccountId) return
    const quantityValue = decimalMicros(quantity), max = decimalMicros(sourceAssignment?.cantidad ?? '0')
    if (!quantityValue || !max || quantityValue > max || quantityValue <= 0n || reason.trim().length < 3) { setError('Revisá la cantidad disponible y el motivo del traslado.'); return }
    setBusy(true); setError('')
    try { await serviceApi.transferConsumption(commerceId, branchId, source.id, { version_esperada_origen: source.version, version_esperada_destino: destination.version, pedido_destino_id: destination.id, cuenta_origen_id: sourceAccountId, cuenta_destino_id: destinationAccountId, motivo: reason.trim(), items: [{ item_id: itemId, cuenta_origen_id: sourceAccountId, cantidad: quantity.trim().replace(',', '.'), cuenta_destino_id: destinationAccountId }] }); onSaved(destination.numero) }
    catch (cause) { setError(errorMessage(cause)) } finally { setBusy(false) }
  }
  return <Modal title="Trasladar consumo a otra atención" onClose={onClose} busy={busy}><form onSubmit={submit}>{error && <ErrorNotice message={error} />}{orders.error && <ErrorNotice message={orders.error} retry={orders.reload} />}{destinationResource.error && <ErrorNotice message={destinationResource.error} retry={destinationResource.reload} />}
    <label htmlFor="transfer-destination">Atención de destino</label><select id="transfer-destination" value={destinationId} onChange={event => { setDestinationId(event.target.value); setDestinationAccountId('') }} required><option value="">Elegí otra atención abierta</option>{candidates.map(candidate => <option value={candidate.id} key={candidate.id}>Atención {candidate.numero}</option>)}</select>
    <label htmlFor="transfer-source-account">Cuenta de origen</label><select id="transfer-source-account" value={sourceAccountId} onChange={event => { setSourceAccountId(event.target.value); setItemId('') }} required>{eligibleSourceAccounts.map(account => <option key={account.id} value={account.id}>{account.etiqueta || `Cuenta ${account.numero}`}</option>)}</select>
    <label htmlFor="transfer-item">Consumo</label><select id="transfer-item" value={itemId} onChange={event => { setItemId(event.target.value); setQuantity('1') }} required>{eligibleItems.map(item => <option key={item.id} value={item.id}>{item.descripcion_snapshot ?? item.nombre ?? 'Producto'} · {formatQuantity(item.asignaciones?.find(assignment => assignment.cuenta_id === sourceAccountId)?.cantidad ?? '0')}</option>)}</select>
    {destination && (destinationAccounts.length ? <><label htmlFor="transfer-destination-account">Cuenta de destino</label><select id="transfer-destination-account" value={destinationAccountId} onChange={event => setDestinationAccountId(event.target.value)} required>{destinationAccounts.map(account => <option value={account.id} key={account.id}>{account.etiqueta || `Cuenta ${account.numero}`}</option>)}</select></> : <p className="notice info">La atención de destino necesita una cuenta editable sin pagos.</p>)}
    <label htmlFor="transfer-quantity">Cantidad a trasladar</label><input id="transfer-quantity" inputMode="decimal" value={quantity} onChange={event => setQuantity(event.target.value)} max={sourceAssignment?.cantidad ?? undefined} required />
    <label htmlFor="transfer-reason">Motivo</label><textarea id="transfer-reason" minLength={3} maxLength={500} value={reason} onChange={event => setReason(event.target.value)} required />
    {!candidates.length && !orders.loading && <p className="muted">No hay otra atención abierta en esta sucursal.</p>}
    <div className="form-actions"><button type="button" className="button secondary" onClick={onClose}>Cancelar</button><button className="button primary" disabled={busy || !destination || !destinationAccountId || !itemId || !sourceAccount}>{busy ? 'Registrando…' : 'Confirmar traslado'}</button></div>
  </form></Modal>
}

function AccountCard({ account, order, commerceId, branchId, currency, role, cashAvailable, paymentMethods, onReload, onUpdated }: { account: ServiceAccount; order: Order; commerceId: string; branchId: string; currency: string; role: CommerceAccess['rol']; cashAvailable: boolean; paymentMethods: PaymentMethodOption[]; onReload: () => void; onUpdated: (order: Order) => void }) {
  const [quantities, setQuantities] = useState<Record<string, string>>(() => Object.fromEntries(order.items.filter(item => item.estado === 'activo').map(item => [item.id, formatQuantity(item.asignaciones?.find(assignment => assignment.cuenta_id === account.id)?.cantidad ?? '0')])))
  const [payments, setPayments] = useState<Array<{ medio_id: PaymentMethod; importe: string; efectivo_recibido: string; propina: string }>>([{ medio_id: '', importe: account.saldo, efectivo_recibido: account.saldo, propina: '0.00' }])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const editable = account.estado === 'abierta'
  const confirmed = account.estado === 'confirmada'
  const assignmentsDirty = order.items.filter(item => item.estado === 'activo').some(item => decimalMicros(quantities[item.id] ?? '0') !== decimalMicros(item.asignaciones?.find(assignment => assignment.cuenta_id === account.id)?.cantidad ?? '0'))
  const canChargeAccount = role === 'propietario' || role === 'encargado' || role === 'cajero'
  useEffect(() => { const active = paymentMethods.filter(method => method.activo); const preferred = active.find(method => method.clase === 'efectivo')?.id ?? active[0]?.id ?? ''; if (preferred) setPayments(lines => lines.map(line => active.some(method => method.id === line.medio_id) ? line : { ...line, medio_id: preferred })) }, [paymentMethods])
  const paymentTotal = centsText(payments.reduce((sum, payment) => sum + cents(payment.importe), 0n))
  const invalidCashPayment = payments.some(payment => paymentMethodIsCash(paymentMethods, payment.medio_id) && cents(payment.importe) > 0n && cents(payment.efectivo_recibido) < cents(payment.importe) + cents(payment.propina))
  const willClose = cents(paymentTotal) === cents(account.saldo)
  async function run(action: () => Promise<unknown>, success?: (value: unknown) => void) {
    if (busy) return
    setBusy(true); setError('')
    try { const result = await action(); if (success) success(result); else onReload() }
    catch (cause) { setError(errorMessage(cause)) } finally { setBusy(false) }
  }
  async function saveAssignments(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const exceeds = order.items.filter(item => item.estado === 'activo').some(item => {
      const others = (item.asignaciones ?? []).filter(assignment => assignment.cuenta_id !== account.id).reduce((sum, assignment) => sum + (decimalMicros(assignment.cantidad) ?? 0n), 0n)
      const max = (decimalMicros(item.cantidad) ?? 0n) - others
      const value = decimalMicros(quantities[item.id] ?? '0')
      return value === null || value > max
    })
    if (exceeds) { setError('La cantidad asignada supera el consumo disponible en otra cuenta.'); return }
    const items = Object.entries(quantities).filter(([, quantity]) => isPositiveQuantity(quantity)).map(([item_id, cantidad]) => ({ item_id, cantidad: cantidad.trim().replace(',', '.') }))
    await run(() => serviceApi.assignAccountItems(commerceId, branchId, order.id, account.id, { version_esperada: order.version, items }))
  }
  async function pay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const entries = payments.filter(payment => cents(payment.importe) > 0n).map(payment => ({ medio_id: payment.medio_id, importe: payment.importe.trim(), ...(paymentMethodIsCash(paymentMethods, payment.medio_id) && payment.efectivo_recibido ? { efectivo_recibido: payment.efectivo_recibido.trim() } : {}), ...(cents(payment.propina) > 0n ? { propina: payment.propina.trim() } : {}) }))
    if (!entries.length || invalidCashPayment || cents(paymentTotal) > cents(account.saldo)) return
    await run(() => serviceApi.registerAccountPayments(commerceId, branchId, order.id, account.id, { version_esperada: order.version, pagos: entries, cerrar: willClose }), result => { const next = (result as { pedido?: Order }).pedido; if (next) onUpdated(next); else onReload() })
  }
  return <article className="account-card"><div className="account-card-heading"><div><strong>{account.etiqueta || `Cuenta ${account.numero}`}{account.comensal_nro ? ` · Comensal ${account.comensal_nro}` : ''}</strong><span className="small muted">{account.estado}</span></div><strong>{money(currency, account.total)}</strong></div>
    <dl className="account-inline-summary"><div><dt>Pagado</dt><dd>{money(currency, account.abonado)}</dd></div><div><dt>Propina</dt><dd>{money(currency, account.propina_pagada)}</dd></div><div><dt>Saldo</dt><dd>{money(currency, account.saldo)}</dd></div></dl>
    {error && <ErrorNotice message={error} />}
    {editable && <form className="account-assignment-form" onSubmit={saveAssignments}><h4>Asignar consumo</h4>{assignmentsDirty && <p role="status">Guardá la asignación antes de confirmar la cuenta.</p>}{order.items.filter(item => item.estado === 'activo').map(item => { const other = (item.asignaciones ?? []).filter(assignment => assignment.cuenta_id !== account.id).reduce((sum, assignment) => sum + (decimalMicros(assignment.cantidad) ?? 0n), 0n); const remaining = (decimalMicros(item.cantidad) ?? 0n) - other; const max = remaining; const source = item.pedido_origen_numero ? ` · Recibido de atención ${item.pedido_origen_numero}` : ''; const ticket = item.comanda_origen_numero ? ` · Comanda ${item.comanda_origen_numero}` : ''; return <label className="assignment-line" key={item.id}><span>{item.descripcion_snapshot ?? item.nombre ?? 'Producto'}{source}{ticket}<small>{formatQuantity(item.cantidad)} total · hasta {formatQuantity(microsText(max))} disponible</small></span><input aria-label={`Cantidad para ${account.etiqueta || `Cuenta ${account.numero}`} de ${item.descripcion_snapshot ?? item.nombre ?? 'Producto'}`} inputMode="decimal" max={microsText(max)} value={quantities[item.id] ?? '0'} onChange={event => setQuantities(value => ({ ...value, [item.id]: event.target.value }))} /></label> })}<button className="button secondary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar asignación'}</button><button type="button" className="button primary" disabled={busy || assignmentsDirty || cents(account.total) <= 0n} onClick={() => void run(() => serviceApi.confirmSpecificAccount(commerceId, branchId, order.id, account.id, { version_esperada: order.version }), result => { const next = (result as { pedido?: Order }).pedido; if (next) onUpdated(next); else onReload() })}>Confirmar cuenta para cobro</button></form>}
    {confirmed && cents(account.saldo) > 0n && (canChargeAccount ? cashAvailable ? <form className="payment-form account-payment-form" onSubmit={event => void pay(event)}><h4>Cobrar esta cuenta</h4>{payments.map((payment, index) => <div className="account-payment-row" key={index}><div><PaymentMethodSelect id={`account-method-${account.id}-${index}`} value={payment.medio_id} methods={paymentMethods} onChange={medio_id => setPayments(value => value.map((item, at) => at === index ? { ...item, medio_id } : item))} /></div><div><label htmlFor={`account-amount-${account.id}-${index}`}>Importe</label><input id={`account-amount-${account.id}-${index}`} inputMode="decimal" value={payment.importe} onChange={event => setPayments(value => value.map((item, at) => at === index ? { ...item, importe: event.target.value } : item))} required /></div><div><label htmlFor={`account-tip-${account.id}-${index}`}>Propina</label><input id={`account-tip-${account.id}-${index}`} inputMode="decimal" value={payment.propina} onChange={event => setPayments(value => value.map((item, at) => at === index ? { ...item, propina: event.target.value } : item))} /></div>{paymentMethodIsCash(paymentMethods, payment.medio_id) && <div><label htmlFor={`account-cash-${account.id}-${index}`}>Efectivo recibido</label><input id={`account-cash-${account.id}-${index}`} inputMode="decimal" value={payment.efectivo_recibido} required onChange={event => setPayments(value => value.map((item, at) => at === index ? { ...item, efectivo_recibido: event.target.value } : item))} /><span className="small muted">Vuelto: {money(currency, centsText(cents(payment.efectivo_recibido) > cents(payment.importe) + cents(payment.propina) ? cents(payment.efectivo_recibido) - cents(payment.importe) - cents(payment.propina) : 0n))}</span></div>}</div>)}<div className="payment-total"><span>Pago de cuenta</span><strong>{money(currency, paymentTotal)} · saldo {money(currency, account.saldo)}</strong><button type="button" className="text-button" onClick={() => setPayments(value => [...value, { medio_id: paymentMethods.find(method => method.clase === 'otro' && method.activo)?.id ?? paymentMethods.find(method => method.activo)?.id ?? '', importe: '0.00', efectivo_recibido: '', propina: '0.00' }])}>Agregar otro medio</button></div>{invalidCashPayment && <p className="field-hint" role="alert">El efectivo recibido debe cubrir el importe y la propina.</p>}<button className="button primary" disabled={busy || invalidCashPayment || !paymentMethods.some(method => method.activo) || cents(paymentTotal) <= 0n || cents(paymentTotal) > cents(account.saldo)}>{busy ? 'Registrando…' : willClose ? 'Cobrar y cerrar esta cuenta' : 'Registrar pago parcial'}</button></form> : <p className="notice info">Abrí una caja para registrar el pago de esta cuenta.</p> : <p className="small muted">Solo propietario, encargado o cajero pueden registrar pagos.</p>)}
    {account.estado === 'cerrada' && <p className="small muted">Cuenta saldada.</p>}
  </article>
}

function RoundHistory({ round, currency, canAnnul, onAnnul }: { round: OrderRound; currency: string; canAnnul: boolean; onAnnul: (item: OrderItem) => void }) {
  return <article className="round-history-card"><div className="round-history-heading"><div><strong>Ronda {round.id.slice(0, 8)}</strong><span className="small muted">{round.confirmado_en ? new Date(round.confirmado_en).toLocaleString('es-AR') : round.estado}</span></div><strong>{money(currency, round.subtotal)}</strong></div><ul>{round.items.map(item => <li key={item.id}><span>{formatQuantity(item.cantidad)} × {item.descripcion_snapshot ?? item.nombre ?? 'Producto'}{item.observaciones ? ` · ${item.observaciones}` : ''}{item.modificadores?.length ? ` · ${item.modificadores.map(modifier => modifier.nombre_snapshot).join(' · ')}` : ''}{item.componentes_combo_snapshot?.length ? ` · Incluye: ${item.componentes_combo_snapshot.map(component => `${formatQuantity(component.cantidad)} × ${component.nombre_snapshot}`).join(' · ')}` : ''}{item.pedido_origen_numero ? ` · Recibido de atención ${item.pedido_origen_numero}` : ''}{item.comanda_origen_numero ? ` · Comanda ${item.comanda_origen_numero}` : ''}<small className="round-item-state">{item.estado === 'anulado' ? 'Anulado' : `${item.estado_cocina ?? 'Pendiente'}${item.sector_nombre_snapshot ? ` · ${item.sector_nombre_snapshot}` : ''}`}</small></span><span className="round-item-actions">{item.importe && <strong>{money(currency, item.importe)}</strong>}{canAnnul && item.estado === 'activo' && <button className="text-button" onClick={() => onAnnul(item)}>Anular</button>}</span></li>)}</ul></article>
}

function ReasonDialog({ title, prompt, warning, onClose, onSubmit }: { title: string; prompt: string; warning?: string; onClose: () => void; onSubmit: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  return <Modal title={title} onClose={onClose} busy={busy}><form onSubmit={async event => { event.preventDefault(); setBusy(true); try { await onSubmit(reason.trim()) } finally { setBusy(false) } }}>{warning && <p className="notice info">{warning}</p>}<label htmlFor="service-action-reason">{prompt}</label><textarea id="service-action-reason" required minLength={3} maxLength={500} value={reason} onChange={event => setReason(event.target.value)} autoFocus /><div className="form-actions"><button type="button" className="button secondary" onClick={onClose}>Volver</button><button type="submit" className="button danger" disabled={busy || reason.trim().length < 3}>{busy ? 'Guardando…' : title}</button></div></form></Modal>
}
