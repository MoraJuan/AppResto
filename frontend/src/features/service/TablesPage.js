import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { useSession } from '../auth/SessionProvider';
import { catalogApi } from '../catalog/api';
import { organizationApi } from '../organization/api';
import { serviceApi } from './api';
import { CustomerSelector } from '../parties/CustomerSelector';
import { useResource } from '../../shared/hooks/useResource';
import { useBranchRefresh } from './useBranchRefresh';
import { formatQuantity } from '../../shared/quantity';
import { addMoney, cashChange, cashCovers, compareMoney, formatMoney, formatMoneyAmount, formatUnitPrice, minorUnits, moneyOrZero, multiplyMoneyByQuantity, normalizeMoneyInput, roundMoney, subMoney, sumMoney } from '../../shared/money';
import { ApiError, errorMessage } from '../../shared/api/client';
import { ErrorNotice, Loading } from '../../shared/ui/Feedback';
import { Modal } from '../../shared/ui/Modal';
import { PaymentMethodSelect, paymentMethodIsCash } from './PaymentMethods';
const canConfigure = (role) => role === 'propietario' || role === 'encargado';
const canCharge = (role) => role === 'propietario' || role === 'encargado' || role === 'cajero';
const canAskAccount = (role) => role !== 'cocina';
const openOrderId = (table) => {
    const value = table.ocupacion ?? table.pedido_abierto ?? table.pedido_abierto_id;
    if (typeof value === 'string')
        return value;
    if (value && typeof value === 'object')
        return value.pedido_id ?? value.id;
    return undefined;
};
const decimalParts = (value) => {
    const clean = normalizeMoneyInput(value);
    if (!/^\d+(?:\.\d+)?$/.test(clean))
        return null;
    const [whole, fraction = ''] = clean.split('.');
    return { value: BigInt(whole + fraction), scale: fraction.length };
};
const decimalMicros = (value) => {
    const parsed = decimalParts(value);
    if (!parsed || parsed.scale > 6)
        return null;
    return parsed.value * 10n ** BigInt(6 - parsed.scale);
};
const microsText = (value) => {
    const whole = value / 1000000n;
    const fraction = String(value % 1000000n).padStart(6, '0').replace(/0+$/, '');
    return fraction ? `${whole}.${fraction}` : String(whole);
};
const addOne = (value) => { const units = decimalMicros(value); return microsText((units ?? 0n) + 1000000n); };
const subtractOne = (value) => { const units = decimalMicros(value) ?? 1001000n; const next = units - 1000000n; return microsText(next < 1000n ? 1000n : next); };
const isPositiveQuantity = (value) => { const units = decimalMicros(value); return units !== null && units > 0n; };
function duration(value) {
    if (!value)
        return '—';
    const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60_000));
    return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
export function TablesPage() {
    const commerce = useOutletContext();
    const { branchId = '' } = useParams();
    return _jsx(FloorWorkspace, { commerce: commerce, branchId: branchId }, `${commerce.id}:${branchId}`);
}
function FloorWorkspace({ commerce, branchId }) {
    const location = useLocation();
    const navigate = useNavigate();
    const [params, setParams] = useSearchParams();
    const tablesLoad = useCallback((signal) => serviceApi.tables(commerce.id, branchId, signal), [commerce.id, branchId]);
    const salonsLoad = useCallback((signal) => serviceApi.salons(commerce.id, branchId, signal), [commerce.id, branchId]);
    const ordersLoad = useCallback((signal) => serviceApi.orders(commerce.id, branchId, signal), [commerce.id, branchId]);
    const tablesResource = useResource(tablesLoad);
    const salonsResource = useResource(salonsLoad);
    const ordersResource = useResource(ordersLoad);
    useBranchRefresh(commerce.id, branchId, () => { tablesResource.reload(); salonsResource.reload(); ordersResource.reload(); });
    const { mesaId = '' } = useParams();
    const tables = tablesResource.data ?? [];
    const salons = salonsResource.data ?? [];
    const selectedSalonId = params.get('salon') || salons.find(salon => salon.activo)?.id || '';
    const selectedSalon = salons.find(salon => salon.id === selectedSalonId);
    const [search, setSearch] = useState('');
    const [notice, setNotice] = useState('');
    const [pendingDraft, setPendingDraft] = useState(false);
    const [closeWarning, setCloseWarning] = useState(false);
    const filtered = tables.filter(table => table.salon_id === selectedSalonId && `${table.numero} ${table.nombre ?? ''}`.toLocaleLowerCase('es').includes(search.toLocaleLowerCase('es')));
    const chosen = tables.find(table => table.id === mesaId);
    const setSalon = (id) => { const next = new URLSearchParams(params); next.set('salon', id); setParams(next); };
    const navigateToFloor = () => { setCloseWarning(false); setPendingDraft(false); navigate({ pathname: `${location.pathname.replace(/\/[^/]+$/, '')}`, search: location.search }); };
    const closePanel = () => { if (pendingDraft) {
        setCloseWarning(true);
        return;
    } navigateToFloor(); };
    const branchBase = `/comercios/${commerce.id}/sucursales/${branchId}`;
    const currentFor = (table) => (ordersResource.data ?? []).find(order => order.mesa_id === table.id && order.estado === 'abierto');
    const statusFor = (table) => {
        const order = currentFor(table);
        const occupied = Boolean(openOrderId(table) || table.ocupada || order);
        if (occupied)
            return order?.cuenta_solicitada_en || (table.ocupacion && typeof table.ocupacion === 'object' && table.ocupacion.cuenta_solicitada_en) ? 'Cuenta solicitada' : 'Ocupada';
        if (!selectedSalon?.activo)
            return 'Salón inactivo';
        return table.activo && table.estado_servicio === 'habilitada' ? 'Libre' : table.estado_servicio === 'limpieza' ? 'Limpieza' : table.estado_servicio === 'fuera_servicio' ? 'Fuera de servicio' : 'Inactiva';
    };
    const createBlocked = !salons.filter(salon => salon.activo).length;
    return _jsxs("section", { className: "service-page floor-page", children: [_jsxs("div", { className: "page-heading", children: [_jsxs("div", { children: [_jsx("span", { className: "eyebrow", children: "OPERACI\u00D3N \u00B7 SAL\u00D3N" }), _jsx("h1", { children: "Mesas" }), _jsxs("p", { className: "muted", children: ["Plano y estado de atenci\u00F3n de ", selectedSalon?.nombre ?? 'la sucursal', "."] })] }), _jsxs("div", { className: "floor-heading-actions", children: [_jsx("label", { className: "sr-only", htmlFor: "floor-table-search", children: "Buscar mesa" }), _jsx("input", { id: "floor-table-search", type: "search", placeholder: "Buscar mesa", value: search, onChange: event => setSearch(event.target.value) }), canConfigure(commerce.rol) && _jsx(Link, { className: "button secondary", to: { pathname: `${branchBase}/configuracion-mesas`, search: location.search }, children: "Administrar salones y mesas" })] })] }), notice && _jsx("div", { className: "notice success", role: "status", children: notice }), tablesResource.loading && _jsx(Loading, { label: "Cargando plano de mesas\u2026" }), tablesResource.error && _jsx(ErrorNotice, { message: tablesResource.error, retry: tablesResource.reload }), salonsResource.error && _jsx(ErrorNotice, { message: salonsResource.error, retry: salonsResource.reload }), ordersResource.error && _jsx(ErrorNotice, { message: ordersResource.error, retry: ordersResource.reload }), salonsResource.data && !salons.length && _jsxs("div", { className: "empty-state", children: [_jsx("h2", { children: "Esta sucursal todav\u00EDa no tiene salones" }), _jsx("p", { children: "Configur\u00E1 un sal\u00F3n y ubic\u00E1 sus mesas para empezar a tomar pedidos." }), canConfigure(commerce.rol) && _jsx(Link, { className: "button primary", to: { pathname: `${branchBase}/configuracion-mesas`, search: location.search }, children: "Configurar salones" })] }), selectedSalon && _jsxs(_Fragment, { children: [_jsx("div", { className: "salon-tabs", role: "tablist", "aria-label": "Salones", children: salons.filter(salon => salon.activo).sort((a, b) => a.orden - b.orden).map(salon => _jsx("button", { type: "button", role: "tab", "aria-selected": salon.id === selectedSalonId, className: salon.id === selectedSalonId ? 'active' : '', onClick: () => setSalon(salon.id), children: salon.nombre }, salon.id)) }), _jsxs("div", { className: "floor-legend", "aria-label": "Estados de mesa", children: [_jsxs("span", { children: [_jsx("i", { className: "legend-dot free" }), " Libre"] }), _jsxs("span", { children: [_jsx("i", { className: "legend-dot busy" }), " Ocupada"] }), _jsxs("span", { children: [_jsx("i", { className: "legend-dot bill" }), " Cuenta solicitada"] }), _jsxs("span", { children: [_jsx("i", { className: "legend-dot unavailable" }), " No disponible"] })] }), createBlocked && _jsx("p", { className: "notice info", children: "No hay salones habilitados para operar. Pedile al encargado que revise la configuraci\u00F3n." }), tablesResource.data && (filtered.length ? _jsx("div", { className: "floor-grid", children: filtered.sort((a, b) => (a.y ?? 0) - (b.y ?? 0) || (a.x ?? 0) - (b.x ?? 0) || a.numero - b.numero).map(table => {
                            const status = statusFor(table);
                            const activeOrder = currentFor(table);
                            const occupied = Boolean(openOrderId(table) || table.ocupada || activeOrder);
                            const orderInfo = table.ocupacion && typeof table.ocupacion === 'object' ? table.ocupacion : null;
                            return _jsxs(Link, { style: { gridColumn: (table.x ?? 0) + 1, gridRow: (table.y ?? 0) + 1 }, className: `floor-table ${status === 'Libre' ? 'free' : occupied ? status === 'Cuenta solicitada' ? 'bill' : 'busy' : 'unavailable'}`, to: { pathname: `${branchBase}/mesas/${table.id}`, search: location.search }, "aria-disabled": !occupied && status !== 'Libre', tabIndex: !occupied && status !== 'Libre' ? -1 : undefined, onClick: event => { if (!occupied && status !== 'Libre')
                                    event.preventDefault(); }, "aria-label": `Mesa ${table.numero}${table.nombre ? ` ${table.nombre}` : ''}, ${status}${occupied && orderInfo?.comensales ? `, ${orderInfo.comensales} comensales` : ''}`, children: [_jsx("span", { className: "floor-table-number", children: table.nombre || `Mesa ${table.numero}` }), _jsx("span", { className: "floor-table-status", children: status }), occupied && _jsxs("span", { className: "floor-table-detail", children: [activeOrder?.comensales ?? orderInfo?.comensales ? `${activeOrder?.comensales ?? orderInfo?.comensales} comensales` : '', activeOrder?.abierto_en || orderInfo?.abierto_en ? ` · ${duration(activeOrder?.abierto_en ?? orderInfo?.abierto_en)}` : ''] }), occupied && (activeOrder?.total_confirmado ?? orderInfo?.total_confirmado) && _jsx("strong", { className: "floor-table-total", children: formatMoney(commerce.moneda, activeOrder?.total_confirmado ?? orderInfo?.total_confirmado) })] }, table.id);
                        }) }) : _jsxs("div", { className: "empty-state", children: [_jsx("h2", { children: search ? 'No encontramos esa mesa' : 'Este salón no tiene mesas habilitadas' }), _jsx("p", { children: search ? 'Revisá el número o el nombre.' : 'Podés agregar mesas desde la configuración de salones.' }), canConfigure(commerce.rol) && _jsx(Link, { className: "button secondary", to: { pathname: `${branchBase}/configuracion-mesas`, search: location.search }, children: "Editar plano" })] }))] }), mesaId && _jsx(Modal, { title: chosen ? `${chosen.nombre || `Mesa ${chosen.numero}`}` : 'Mesa', onClose: closePanel, className: "service-drawer-dialog", children: _jsxs("div", { className: "service-drawer-body", children: [closeWarning && _jsxs("div", { className: "notice error", role: "alert", children: [_jsx("p", { children: "Hay cambios del borrador que todav\u00EDa no se confirmaron en el servidor. Segu\u00ED editando o descart\u00E1 los cambios locales antes de cerrar el panel." }), _jsxs("div", { className: "form-actions", children: [_jsx("button", { className: "button secondary", onClick: () => setCloseWarning(false), children: "Seguir editando" }), _jsx("button", { className: "button danger", onClick: navigateToFloor, children: "Descartar cambios y cerrar" })] })] }), chosen ? _jsx(TablePanel, { commerce: commerce, branchId: branchId, table: chosen, activeOrderId: openOrderId(chosen) ?? currentFor(chosen)?.id, onDraftStateChange: setPendingDraft, onSaved: order => { tablesResource.reload(); ordersResource.reload(); if (order)
                                setNotice(`Atención ${order.numero} abierta.`);
                            else {
                                setPendingDraft(false);
                                setCloseWarning(false);
                                navigate({ pathname: `${branchBase}/mesas`, search: location.search });
                                setNotice('Mesa disponible nuevamente.');
                            } }, onChanged: () => { tablesResource.reload(); salonsResource.reload(); ordersResource.reload(); } }, chosen.id) : tablesResource.loading ? _jsx(Loading, { label: "Recuperando la mesa\u2026" }) : _jsxs("div", { className: "empty-state", children: [_jsx("h2", { children: "Mesa no disponible" }), _jsx("p", { children: "El plano cambi\u00F3 o la mesa ya no pertenece a esta sucursal." }), _jsx("button", { className: "button secondary", onClick: closePanel, children: "Volver al plano" })] })] }) })] });
}
function TablePanel({ commerce, branchId, table, activeOrderId: activeOrderOverride, onDraftStateChange, onSaved, onChanged }) {
    const { session } = useSession();
    const orderId = activeOrderOverride ?? openOrderId(table);
    const orderLoad = useCallback((signal) => orderId ? serviceApi.order(commerce.id, branchId, orderId, signal) : Promise.resolve(null), [commerce.id, branchId, orderId]);
    const catalogLoad = useCallback((signal) => catalogApi.load(commerce.id, branchId, signal), [commerce.id, branchId]);
    const membersLoad = useCallback((signal) => organizationApi.members(commerce.id, signal), [commerce.id]);
    const cashLoad = useCallback((signal) => serviceApi.currentCash(commerce.id, branchId, signal), [commerce.id, branchId]);
    const cashBoxesLoad = useCallback((signal) => serviceApi.cashBoxes(commerce.id, branchId, signal), [commerce.id, branchId]);
    const paymentMethodsLoad = useCallback((signal) => serviceApi.paymentMethods(commerce.id, signal), [commerce.id]);
    const orderResource = useResource(orderLoad);
    const catalog = useResource(catalogLoad);
    const members = useResource(membersLoad);
    const cash = useResource(cashLoad);
    const cashBoxes = useResource(cashBoxesLoad);
    const paymentMethods = useResource(paymentMethodsLoad);
    useBranchRefresh(commerce.id, branchId, () => { orderResource.reload(); cash.reload(); paymentMethods.reload(); });
    const [order, setOrder] = useState(null);
    const [draft, setDraft] = useState([]);
    const [draftDirty, setDraftDirty] = useState(false);
    const [savingDraft, setSavingDraft] = useState(false);
    const [draftConflict, setDraftConflict] = useState(false);
    const [error, setError] = useState('');
    const [openBusy, setOpenBusy] = useState(false);
    const [capacityAck, setCapacityAck] = useState(false);
    const [numDiners, setNumDiners] = useState('1');
    const [selectedCategory, setSelectedCategory] = useState('');
    const [search, setSearch] = useState('');
    const [modifierVariantId, setModifierVariantId] = useState('');
    const [accountExpanded, setAccountExpanded] = useState(false);
    const accountsPanel = useRef(null);
    const [splittingAccount, setSplittingAccount] = useState(false);
    const [editingServiceMeta, setEditingServiceMeta] = useState(false);
    const [reasonAction, setReasonAction] = useState(null);
    const [payLines, setPayLines] = useState([{ medio_id: '', importe: '0.00', efectivo_recibido: '', propina: '0.00' }]);
    const [openingCash, setOpeningCash] = useState(false);
    const [openingAmount, setOpeningAmount] = useState('0.00');
    const [selectedBoxId, setSelectedBoxId] = useState('');
    const [busy, setBusy] = useState(false);
    const cancellationStarted = useRef(false);
    const latestDraft = useRef(draft);
    latestDraft.current = draft;
    const localDraftActive = useRef(false);
    const latestOrder = useRef(null);
    localDraftActive.current = draftDirty || savingDraft || draftConflict;
    useEffect(() => { onDraftStateChange(draftDirty || savingDraft || draftConflict); }, [draftDirty, savingDraft, draftConflict, onDraftStateChange]);
    useEffect(() => { const methods = paymentMethods.data?.medios.filter(method => method.activo) ?? []; const preferred = methods.find(method => method.clase === 'efectivo')?.id ?? methods[0]?.id ?? ''; if (preferred)
        setPayLines(lines => lines.map(line => methods.some(method => method.id === line.medio_id) ? line : { ...line, medio_id: preferred })); }, [paymentMethods.data]);
    useEffect(() => { if (!orderResource.data || (latestOrder.current && orderResource.data.version < latestOrder.current.version))
        return; if (localDraftActive.current) {
        if (latestOrder.current && latestOrder.current.version !== orderResource.data.version) {
            setOrder(orderResource.data);
            setDraftConflict(true);
            setError('La atención cambió en otra pantalla; conservamos tus cambios locales.');
        }
        else
            setOrder(orderResource.data);
        return;
    } setOrder(orderResource.data); const initial = orderResource.data.rondas?.find(round => round.estado === 'borrador')?.items.map(item => ({ id: item.id, variante_id: item.variante_id, cantidad: formatQuantity(item.cantidad).replace(',', '.'), observaciones: item.observaciones, modificadores: item.modificadores?.flatMap(modifier => modifier.opcion_id ? [{ opcion_id: modifier.opcion_id, cantidad: modifier.cantidad ?? 1 }] : []) })) ?? []; setDraft(initial); setDraftDirty(false); setDraftConflict(false); }, [orderResource.data]);
    const current = order ?? orderResource.data;
    latestOrder.current = current ?? null;
    const resolvedOrderId = order?.id ?? orderId;
    const draftRound = current?.rondas?.find(round => round.estado === 'borrador');
    const draftEstimate = useMemo(() => formatMoneyAmount(sumMoney(draft.map(line => { const offer = catalog.data?.ofertas.find(item => item.variante_id === line.variante_id); const groups = catalog.data?.grupos_modificadores ?? []; const additional = (line.modificadores ?? []).flatMap(selected => { const option = groups.flatMap(group => group.opciones).find(item => item.id === selected.opcion_id); return option ? [option.adicional] : []; }); return roundMoney(multiplyMoneyByQuantity(addMoney(offer?.precio, ...additional), line.cantidad), minorUnits(commerce.moneda)); })), minorUnits(commerce.moneda)), [draft, catalog.data, commerce.moneda]);
    const available = useMemo(() => {
        const data = catalog.data;
        if (!data)
            return [];
        return data.productos.filter(product => product.activo && data.categorias.some(category => category.id === product.categoria_id && category.activo) && (!selectedCategory || product.categoria_id === selectedCategory) && `${product.nombre} ${product.variantes.map(variant => `${variant.nombre} ${variant.sku ?? ''}`).join(' ')}`.toLocaleLowerCase('es').includes(search.toLocaleLowerCase('es'))).flatMap(product => product.variantes.filter(variant => variant.activo && data.ofertas.some(offer => offer.variante_id === variant.id && offer.disponibilidad_efectiva)).map(variant => ({ product, variant, offer: data.ofertas.find(offer => offer.variante_id === variant.id) })));
    }, [catalog.data, search, selectedCategory]);
    const mutate = async (action, done) => {
        if (busy || cancellationStarted.current)
            return;
        setBusy(true);
        setError('');
        try {
            const next = await action();
            latestOrder.current = next;
            setOrder(next);
            done?.(next);
            orderResource.reload();
            onChanged();
            if (next.estado === 'cerrado' || next.estado === 'cancelado')
                onSaved(null);
        }
        catch (reason) {
            setError(errorMessage(reason));
        }
        finally {
            setBusy(false);
        }
    };
    useEffect(() => {
        if (!draftDirty || !current || current.estado !== 'abierto' || !resolvedOrderId || draftConflict || reasonAction?.type === 'cancel' || cancellationStarted.current)
            return;
        const orderAtStart = current;
        const sent = JSON.stringify(draft);
        const timeout = window.setTimeout(async () => {
            if (cancellationStarted.current)
                return;
            setSavingDraft(true);
            setError('');
            try {
                const saved = await serviceApi.saveDraft(commerce.id, branchId, resolvedOrderId, { version_esperada: orderAtStart.version, items: JSON.parse(sent) });
                latestOrder.current = saved;
                setOrder(saved);
                if (JSON.stringify(latestDraft.current) === sent) {
                    setDraft(saved.rondas?.find(round => round.estado === 'borrador')?.items.map(item => ({ id: item.id, variante_id: item.variante_id, cantidad: formatQuantity(item.cantidad).replace(',', '.'), observaciones: item.observaciones, modificadores: item.modificadores?.flatMap(modifier => modifier.opcion_id ? [{ opcion_id: modifier.opcion_id, cantidad: modifier.cantidad ?? 1 }] : []) })) ?? []);
                    setDraftDirty(false);
                }
                else
                    setDraftDirty(true);
            }
            catch (reason) {
                if (reason instanceof ApiError && reason.status === 409)
                    setDraftConflict(true);
                setError(errorMessage(reason));
            }
            finally {
                setSavingDraft(false);
                onChanged();
            }
        }, 650);
        return () => window.clearTimeout(timeout);
    }, [draftDirty, draft, current?.version, resolvedOrderId, draftConflict, reasonAction?.type, commerce.id, branchId]);
    const updateDraft = (next) => { if (cancellationStarted.current)
        return; setDraft(next); setDraftDirty(true); setError(''); };
    const addVariant = (variantId, modifiers = []) => {
        const product = catalog.data?.productos.find(item => item.variantes.some(variant => variant.id === variantId));
        if (!modifiers.length && (catalog.data?.grupos_modificadores ?? []).some(group => group.producto_id === product?.id && group.opciones.some(option => option.activo))) {
            setModifierVariantId(variantId);
            return;
        }
        const signature = JSON.stringify([...modifiers].sort((a, b) => a.opcion_id.localeCompare(b.opcion_id)));
        const line = draft.find(item => item.variante_id === variantId && !item.observaciones && JSON.stringify([...(item.modificadores ?? [])].sort((a, b) => a.opcion_id.localeCompare(b.opcion_id))) === signature);
        if (line)
            updateDraft(draft.map(item => item === line ? { ...item, cantidad: addOne(item.cantidad) } : item));
        else
            updateDraft([...draft, { variante_id: variantId, cantidad: '1', observaciones: null, ...(modifiers.length ? { modificadores: modifiers } : {}) }]);
    };
    const dinerCount = Number(numDiners);
    const exceedCapacity = dinerCount > table.capacidad;
    async function openTable(event) {
        event.preventDefault();
        if (!Number.isInteger(dinerCount) || dinerCount < 1 || (exceedCapacity && !capacityAck))
            return;
        const data = new FormData(event.currentTarget);
        setOpenBusy(true);
        setError('');
        try {
            const result = await serviceApi.createOrder(commerce.id, branchId, { canal: 'salon', mesa_id: table.id, comensales: dinerCount, camarero_id: String(data.get('camarero_id') ?? '') || null, nombre_contacto: String(data.get('nombre_contacto') ?? '').trim() || null, telefono_contacto: String(data.get('telefono_contacto') ?? '').trim() || null, observaciones: String(data.get('observaciones') ?? '').trim() || null });
            setOrder(result);
            onSaved(result);
            onChanged();
        }
        catch (reason) {
            setError(errorMessage(reason));
            if (reason instanceof ApiError && reason.status === 409)
                onChanged();
        }
        finally {
            setOpenBusy(false);
        }
    }
    async function openCashSession(event) {
        event.preventDefault();
        setBusy(true);
        setError('');
        try {
            const boxes = cashBoxes.data?.cajas.filter(box => box.activo) ?? [];
            await serviceApi.openCash(commerce.id, branchId, { saldo_inicial: normalizeMoneyInput(openingAmount), ...(boxes.length > 1 && selectedBoxId ? { caja_id: selectedBoxId } : {}) });
            cash.reload();
            setOpeningCash(false);
        }
        catch (reason) {
            setError(errorMessage(reason));
        }
        finally {
            setBusy(false);
        }
    }
    async function cancelService(reason) {
        if (!current || busy || savingDraft || cancellationStarted.current)
            return;
        cancellationStarted.current = true;
        setBusy(true);
        setError('');
        try {
            await serviceApi.cancelOrder(commerce.id, branchId, current.id, { motivo: reason, version_esperada: current.version });
            setReasonAction(null);
            setDraft([]);
            setDraftDirty(false);
            setDraftConflict(false);
            onDraftStateChange(false);
            onChanged();
            onSaved(null);
        }
        catch (cause) {
            cancellationStarted.current = false;
            setError(errorMessage(cause));
        }
        finally {
            setBusy(false);
        }
    }
    const activeCashBoxes = cashBoxes.data?.cajas.filter(box => box.activo) ?? [];
    useEffect(() => { if (!selectedBoxId && activeCashBoxes.length === 1)
        setSelectedBoxId(activeCashBoxes[0].id); }, [activeCashBoxes, selectedBoxId]);
    async function confirmAccount() {
        if (!current || busy)
            return;
        setBusy(true);
        setError('');
        try {
            const result = await serviceApi.confirmAccount(commerce.id, branchId, current.id, { version_esperada: current.version });
            setOrder({ ...result.pedido, cuenta_estado: result.cuenta.estado, total_confirmado: result.cuenta.total, pagado: result.cuenta.abonado, saldo: result.cuenta.saldo });
            orderResource.reload();
            onChanged();
        }
        catch (reason) {
            setError(errorMessage(reason));
        }
        finally {
            setBusy(false);
        }
    }
    async function saveServiceMeta(event) {
        event.preventDefault();
        if (!current || busy)
            return;
        const data = new FormData(event.currentTarget);
        const diners = Number(data.get('comensales'));
        if (!Number.isInteger(diners) || diners < 1) {
            setError('Ingresá al menos un comensal.');
            return;
        }
        await mutate(() => serviceApi.updateOrder(commerce.id, branchId, current.id, { nombre_contacto: current.nombre_contacto, telefono_contacto: current.telefono_contacto, observaciones: current.observaciones, comensales: diners, camarero_id: String(data.get('camarero_id') ?? '') || null, version_esperada: current.version }), () => setEditingServiceMeta(false));
    }
    const confirmedTotal = current?.total_confirmado ?? current?.total ?? '0.00';
    const paid = current?.pagado ?? '0.00';
    const balance = current?.saldo ?? formatMoneyAmount(subMoney(confirmedTotal, paid), minorUnits(commerce.moneda));
    const singleAccount = current?.cuentas?.length === 1 ? current.cuentas[0] : undefined;
    const hasSplitAccounts = splittingAccount || (current?.cuentas?.length ?? 0) > 1 || singleAccount?.estado === 'abierta' || Boolean(singleAccount?.etiqueta || singleAccount?.comensal_nro);
    useEffect(() => { if (singleAccount?.estado === 'abierta')
        setSplittingAccount(true); }, [singleAccount?.id, singleAccount?.estado]);
    const accountConfirmed = (current?.cuenta_estado ?? singleAccount?.estado) === 'confirmada';
    const paymentTotal = formatMoneyAmount(sumMoney(payLines.map(item => item.importe)), minorUnits(commerce.moneda));
    const invalidCashPayment = payLines.some(line => paymentMethodIsCash(paymentMethods.data?.medios ?? [], line.medio_id) && moneyOrZero(line.importe) > 0n && !cashCovers(line.efectivo_recibido, line.importe, line.propina));
    const canClose = compareMoney(paymentTotal, balance) === 0;
    const categories = catalog.data?.categorias.filter(category => category.activo).sort((a, b) => a.orden - b.orden) ?? [];
    const activeMembers = members.data?.filter(member => member.activo && member.rol === 'mozo') ?? [];
    const role = commerce.rol;
    const sessionMember = activeMembers.find(member => member.usuario_id === session?.usuario.id && member.rol === 'mozo');
    const orderRounds = current?.rondas ?? [];
    useEffect(() => { if (accountConfirmed && payLines.length === 1 && moneyOrZero(payLines[0].importe) === 0n)
        setPayLines([{ medio_id: payLines[0].medio_id, importe: balance, efectivo_recibido: balance, propina: '0.00' }]); }, [accountConfirmed, balance]);
    if (!orderId && !order)
        return _jsxs("div", { className: "table-open-panel", children: [_jsxs("p", { className: "muted", children: ["Mesa libre \u00B7 Capacidad ", table.capacidad, " personas"] }), error && _jsx(ErrorNotice, { message: error, retry: () => onChanged() }), _jsxs("form", { onSubmit: openTable, children: [_jsx("label", { htmlFor: "table-diners", children: "Comensales" }), _jsx("input", { id: "table-diners", type: "number", min: "1", max: "1000", required: true, value: numDiners, onChange: event => { setNumDiners(event.target.value); setCapacityAck(false); } }), exceedCapacity && _jsxs("label", { className: "check-field capacity-warning", children: [_jsx("input", { type: "checkbox", checked: capacityAck, onChange: event => setCapacityAck(event.target.checked) }), "La mesa tiene capacidad para ", table.capacidad, "; confirmo que puede recibir ", dinerCount, " comensales."] }), _jsxs("label", { htmlFor: "table-waiter", children: ["Mozo ", _jsx("span", { className: "optional", children: "(opcional)" })] }), _jsxs("select", { id: "table-waiter", name: "camarero_id", defaultValue: sessionMember?.id ?? '', children: [_jsx("option", { value: "", children: "Sin asignar" }), activeMembers.map(member => _jsxs("option", { value: member.id, children: [member.nombre, " \u00B7 ", member.rol] }, member.id))] }), members.error && _jsx("p", { className: "field-hint", children: "No se pudo cargar el equipo. Pod\u00E9s abrir la mesa sin asignar un mozo." }), _jsxs("label", { htmlFor: "table-contact", children: ["Contacto ", _jsx("span", { className: "optional", children: "(opcional)" })] }), _jsx("input", { id: "table-contact", name: "nombre_contacto", maxLength: 120 }), _jsxs("label", { htmlFor: "table-phone", children: ["Tel\u00E9fono ", _jsx("span", { className: "optional", children: "(opcional)" })] }), _jsx("input", { id: "table-phone", name: "telefono_contacto", type: "tel", maxLength: 40 }), _jsxs("label", { htmlFor: "table-notes", children: ["Observaciones ", _jsx("span", { className: "optional", children: "(opcional)" })] }), _jsx("textarea", { id: "table-notes", name: "observaciones", maxLength: 1000 }), _jsx("button", { type: "submit", className: "button primary full", disabled: openBusy || (exceedCapacity && !capacityAck), children: openBusy ? 'Abriendo mesa…' : 'Abrir mesa' })] })] });
    if (orderResource.loading && !current)
        return _jsx(Loading, { label: "Cargando atenci\u00F3n\u2026" });
    if (orderResource.error && !current)
        return _jsx(ErrorNotice, { message: orderResource.error, retry: orderResource.reload });
    if (!current)
        return null;
    return _jsxs("div", { className: "table-order-panel", children: [_jsxs("div", { className: "table-order-summary", children: [_jsxs("div", { children: [_jsxs("span", { className: "eyebrow", children: ["ATENCI\u00D3N ", current.numero] }), _jsxs("p", { children: [current.comensales ?? '—', " comensales \u00B7 ", activeMembers.find(member => member.id === current.camarero_id)?.nombre ?? (current.camarero_id ? 'Mozo asignado' : 'Sin mozo asignado'), current.abierto_en ? ` · Abierta hace ${duration(current.abierto_en)}` : ''] }), current.cuenta_solicitada_en && _jsxs("span", { className: "badge bill", children: ["Cuenta solicitada \u00B7 ", formatMoney(commerce.moneda, confirmedTotal)] })] }), _jsxs("div", { className: "table-order-totals", children: [_jsx("span", { children: "Total de atenci\u00F3n" }), _jsx("strong", { children: formatMoney(commerce.moneda, current.total_confirmado ?? current.total) }), _jsx("button", { className: "button secondary", type: "button", onClick: () => window.print(), children: "Imprimir precuenta" }), current.estado === 'abierto' && canAskAccount(role) && _jsx("button", { className: "text-button", type: "button", onClick: () => setEditingServiceMeta(value => !value), children: editingServiceMeta ? 'Cerrar edición' : 'Editar comensales y mozo' })] })] }), current.estado === 'abierto' && canAskAccount(role) && _jsxs("section", { className: "panel customer-assignment-panel", children: [_jsx("h3", { children: "Cliente del pedido" }), _jsx(CustomerSelector, { commerceId: commerce.id, branchId: branchId, orderId: current.id, customerId: current.cliente_id ?? null, onAssigned: (assignment) => { setOrder(value => value ? { ...value, cliente_id: assignment.cliente_id, cliente_nombre_snapshot: assignment.cliente_nombre_snapshot, cliente_telefono_snapshot: assignment.cliente_telefono_snapshot, version: assignment.version } : value); orderResource.reload(); onChanged(); } })] }), _jsxs("section", { className: "printable-bill", "aria-label": "Precuenta para imprimir", children: [_jsx("h1", { children: commerce.nombre }), _jsxs("p", { children: ["Precuenta \u00B7 Mesa ", table.numero, " \u00B7 Atenci\u00F3n ", current.numero] }), _jsxs("p", { children: [new Date().toLocaleString('es-AR'), " \u00B7 ", current.comensales ?? '—', " comensales"] }), _jsx("hr", {}), _jsx("ul", { children: current.items.filter(item => item.estado === 'activo').flatMap(item => {
                            const name = item.descripcion_snapshot ?? item.nombre ?? 'Producto';
                            const detail = [item.modificadores?.map(modifier => modifier.nombre_snapshot).filter(Boolean).join(' · '), item.componentes_combo_snapshot?.length ? `Incluye: ${item.componentes_combo_snapshot.map(component => `${formatQuantity(component.cantidad)} × ${component.nombre_snapshot}`).join(' · ')}` : ''].filter(Boolean).join(' · ');
                            const assignments = item.asignaciones ?? [];
                            if (!current.cuentas?.length || !assignments.length)
                                return !current.cuentas?.length ? [_jsxs("li", { children: [_jsxs("span", { children: [formatQuantity(item.cantidad), " \u00D7 ", name, detail ? ` · ${detail}` : '', item.pedido_origen_numero ? ` · Recibido de atención ${item.pedido_origen_numero}` : '', item.comanda_origen_numero ? ` · Comanda ${item.comanda_origen_numero}` : ''] }), _jsx("span", { children: item.importe ? formatMoney(commerce.moneda, item.importe) : '—' })] }, item.id)] : [];
                            return assignments.map((assignment, index) => _jsxs("li", { children: [_jsxs("span", { children: [formatQuantity(assignment.cantidad), " \u00D7 ", name, detail ? ` · ${detail}` : '', " \u00B7 ", assignment.cuenta_etiqueta || `Cuenta ${assignment.cuenta_numero ?? ''}`, assignment.pedido_origen_numero ? ` · Recibido de atención ${assignment.pedido_origen_numero}` : '', item.comanda_origen_numero ? ` · Comanda ${item.comanda_origen_numero}` : ''] }), _jsx("span", { children: formatMoney(commerce.moneda, assignment.importe) })] }, `${item.id}-${assignment.cuenta_id}-${index}`));
                        }) }), current.cuentas?.length ? _jsxs(_Fragment, { children: [_jsx("hr", {}), _jsx("h2", { children: "Cuentas" }), _jsx("ul", { children: current.cuentas.filter(account => account.estado !== 'anulada').map(account => _jsxs("li", { children: [_jsxs("span", { children: [account.etiqueta || `Cuenta ${account.numero}`, account.comensal_nro ? ` · Comensal ${account.comensal_nro}` : '', " \u00B7 ", account.estado] }), _jsxs("span", { children: [formatMoney(commerce.moneda, account.total), " \u00B7 saldo ", formatMoney(commerce.moneda, account.saldo)] })] }, account.id)) })] }) : null, current.traslados_salientes?.length ? _jsxs(_Fragment, { children: [_jsx("hr", {}), _jsx("h2", { children: "Consumo trasladado" }), _jsx("ul", { children: current.traslados_salientes.flatMap(transfer => transfer.items.map((moved, index) => _jsxs("li", { children: [_jsxs("span", { children: [formatQuantity(moved.cantidad), " \u00D7 ", current.items.find(item => item.id === moved.item_id)?.descripcion_snapshot ?? current.items.find(item => item.id === moved.item_id)?.nombre ?? 'Producto', " \u00B7 Atenci\u00F3n destino ", transfer.pedido_destino_numero, " \u00B7 ", transfer.motivo] }), _jsx("span", { children: formatMoney(commerce.moneda, moved.importe) })] }, `${transfer.id}-${index}`))) })] }) : null, _jsx("hr", {}), _jsxs("strong", { children: ["Total de atenci\u00F3n: ", formatMoney(commerce.moneda, current.total_confirmado ?? current.total)] }), current.total_sin_asignar && moneyOrZero(current.total_sin_asignar) > 0n && _jsxs("p", { children: ["Consumo sin asignar: ", formatMoney(commerce.moneda, current.total_sin_asignar)] }), _jsx("p", { children: "Precuenta informativa, no fiscal." })] }), editingServiceMeta && current.estado === 'abierto' && _jsxs("form", { className: "service-meta-form panel", onSubmit: event => void saveServiceMeta(event), children: [_jsxs("div", { children: [_jsx("label", { htmlFor: "service-diners", children: "Comensales" }), _jsx("input", { id: "service-diners", name: "comensales", type: "number", min: "1", step: "1", defaultValue: current.comensales ?? 1, required: true })] }), _jsxs("div", { children: [_jsx("label", { htmlFor: "service-waiter", children: "Mozo" }), _jsxs("select", { id: "service-waiter", name: "camarero_id", defaultValue: current.camarero_id ?? '', children: [_jsx("option", { value: "", children: "Sin asignar" }), activeMembers.map(member => _jsx("option", { value: member.id, children: member.nombre }, member.id))] })] }), _jsx("button", { className: "button primary", disabled: busy, children: "Guardar datos" })] }), (error || orderResource.error) && _jsx(ErrorNotice, { message: error || orderResource.error, retry: orderResource.reload }), draftConflict && _jsxs("div", { className: "notice error", role: "alert", children: [_jsx("p", { children: "La atenci\u00F3n cambi\u00F3 mientras editabas. Conservamos tu borrador local; revis\u00E1 el historial y eleg\u00ED qu\u00E9 versi\u00F3n guardar." }), _jsx("button", { className: "button secondary", onClick: () => { setDraft(orderResource.data?.rondas?.find(round => round.estado === 'borrador')?.items.map(item => ({ id: item.id, variante_id: item.variante_id, cantidad: formatQuantity(item.cantidad).replace(',', '.'), observaciones: item.observaciones, modificadores: item.modificadores?.flatMap(modifier => modifier.opcion_id ? [{ opcion_id: modifier.opcion_id, cantidad: modifier.cantidad ?? 1 }] : []) })) ?? []); setOrder(orderResource.data ?? null); setDraftConflict(false); setDraftDirty(false); setError(''); }, children: "Reemplazar por la versi\u00F3n del servidor" })] }), current.estado === 'abierto' && _jsxs("section", { className: "draft-section", "aria-labelledby": "draft-title", children: [_jsxs("div", { className: "panel-heading", children: [_jsxs("div", { children: [_jsx("h3", { id: "draft-title", children: "Nueva ronda" }), _jsx("p", { className: "small muted", children: "Los cambios se guardan en el servidor antes de confirmar." })] }), _jsx("span", { className: "save-state", role: "status", children: savingDraft ? 'Guardando…' : draftDirty ? 'Pendiente de guardado' : draftRound ? 'Guardado' : 'Sin líneas' })] }), _jsxs("div", { className: "order-builder", children: [_jsxs("section", { className: "order-catalog", "aria-label": "Cat\u00E1logo para la atenci\u00F3n", children: [_jsx("label", { htmlFor: "order-product-search", children: "Buscar por nombre o SKU" }), _jsx("input", { id: "order-product-search", type: "search", value: search, onChange: event => setSearch(event.target.value), placeholder: "Producto o SKU" }), catalog.error && _jsx(ErrorNotice, { message: catalog.error, retry: catalog.reload }), catalog.loading && _jsx(Loading, { label: "Cargando cat\u00E1logo\u2026" }), _jsxs("div", { className: "catalog-category-tabs", role: "group", "aria-label": "Categor\u00EDas", children: [" ", _jsx("button", { className: !selectedCategory ? 'active' : '', onClick: () => setSelectedCategory(''), children: "Todas" }), categories.map(category => _jsx("button", { className: selectedCategory === category.id ? 'active' : '', onClick: () => setSelectedCategory(category.id), children: category.categoria_padre_id ? `↳ ${category.nombre}` : category.nombre }, category.id))] }), catalog.data && _jsxs("div", { className: "quick-products", children: [available.map(({ product, variant, offer }) => _jsxs("button", { className: "quick-product", onClick: () => addVariant(variant.id), disabled: savingDraft || draftConflict, children: [_jsxs("span", { children: [_jsx("strong", { children: product.nombre }), _jsxs("small", { children: [variant.nombre, variant.sku ? ` · SKU ${variant.sku}` : ''] }), product.tipo === 'combo' && _jsxs("small", { children: ["Incluye: ", (product.componentes_combo ?? []).map(component => `${formatQuantity(component.cantidad)} × ${component.nombre}`).join(' · ') || 'Componentes pendientes'] })] }), _jsxs("strong", { children: [formatUnitPrice(commerce.moneda, offer.precio), " ", _jsx("span", { "aria-hidden": "true", children: "+" })] })] }, variant.id)), !available.length && _jsx("p", { className: "muted", children: "No hay presentaciones disponibles para esta b\u00FAsqueda." })] })] }), _jsxs("section", { className: "order-draft-list", "aria-label": "Consumo de la nueva ronda", children: [_jsxs("div", { className: "panel-heading", children: [_jsx("h4", { children: "Consumo por confirmar" }), _jsx("strong", { children: formatMoney(commerce.moneda, draftEstimate) })] }), draft.length ? draft.map((line, index) => {
                                        const product = catalog.data?.productos.find(item => item.variantes.some(variant => variant.id === line.variante_id));
                                        const variant = product?.variantes.find(item => item.id === line.variante_id);
                                        const offer = catalog.data?.ofertas.find(item => item.variante_id === line.variante_id);
                                        const selectedOptions = (line.modificadores ?? []).flatMap(selected => { const option = (catalog.data?.grupos_modificadores ?? []).flatMap(group => group.opciones).find(item => item.id === selected.opcion_id); return option ? [option] : []; });
                                        const linePrice = addMoney(offer?.precio, ...selectedOptions.map(option => option.adicional));
                                        return _jsxs("article", { className: "draft-line", children: [_jsxs("div", { className: "draft-line-heading", children: [_jsxs("div", { children: [_jsx("strong", { children: product?.nombre ?? 'Producto' }), _jsxs("span", { className: "small muted", children: [variant?.nombre ?? 'Presentación', selectedOptions.length ? ` · ${selectedOptions.map(option => option.nombre).join(' · ')}` : ''] })] }), _jsx("button", { className: "text-button", "aria-label": `Quitar ${product?.nombre ?? 'producto'}`, onClick: () => updateDraft(draft.filter((_, at) => at !== index)), children: "Quitar" })] }), _jsxs("div", { className: "draft-line-controls", children: [_jsx("button", { "aria-label": "Restar una unidad", onClick: () => updateDraft(draft.map((item, at) => at === index ? { ...item, cantidad: subtractOne(item.cantidad) } : item)), children: "\u2212" }), _jsx("input", { "aria-label": `Cantidad de ${product?.nombre ?? 'producto'}`, inputMode: "decimal", value: line.cantidad, onChange: event => updateDraft(draft.map((item, at) => at === index ? { ...item, cantidad: event.target.value } : item)) }), _jsx("button", { "aria-label": "Sumar una unidad", onClick: () => updateDraft(draft.map((item, at) => at === index ? { ...item, cantidad: addOne(item.cantidad) } : item)), children: "+" }), _jsx("strong", { children: formatMoney(commerce.moneda, multiplyMoneyByQuantity(linePrice, line.cantidad)) })] }), _jsxs("label", { className: "sr-only", htmlFor: `draft-note-${index}`, children: ["Comentario de ", product?.nombre ?? 'producto'] }), _jsx("input", { id: `draft-note-${index}`, value: line.observaciones ?? '', maxLength: 500, placeholder: "Comentario para cocina", onChange: event => updateDraft(draft.map((item, at) => at === index ? { ...item, observaciones: event.target.value || null } : item)) })] }, line.id ?? `${line.variante_id}-${index}`);
                                    }) : _jsx("p", { className: "muted", children: "Agreg\u00E1 productos para preparar la nueva ronda." })] })] }), _jsxs("button", { className: "button primary full", disabled: busy || savingDraft || draftDirty || draftConflict || !draft.length || draft.some(line => !/^\d+(?:[.,]\d{1,6})?$/.test(line.cantidad) || !isPositiveQuantity(line.cantidad)), onClick: () => void mutate(() => serviceApi.confirmRound(commerce.id, branchId, current.id, { version_esperada: current.version }), next => { latestOrder.current = next; setOrder(next); setDraft(next.rondas?.find(round => round.estado === 'borrador')?.items.map(item => ({ id: item.id, variante_id: item.variante_id, cantidad: formatQuantity(item.cantidad).replace(',', '.'), observaciones: item.observaciones, modificadores: item.modificadores?.flatMap(modifier => modifier.opcion_id ? [{ opcion_id: modifier.opcion_id, cantidad: modifier.cantidad ?? 1 }] : []) })) ?? []); setDraftDirty(false); }), children: ["Confirmar pedido \u00B7 ", formatMoney(commerce.moneda, draftEstimate)] }), draftDirty && _jsx("p", { className: "field-hint", children: "Esper\u00E1 a que el borrador quede guardado antes de confirmar la ronda." })] }), _jsxs("section", { className: "round-history", children: [_jsxs("div", { className: "panel-heading", children: [_jsx("h3", { children: "Historial de comandas" }), _jsxs("span", { className: "badge", children: [orderRounds.filter(round => round.estado !== 'borrador').length, " rondas"] })] }), orderRounds.filter(round => round.estado !== 'borrador').length ? orderRounds.filter(round => round.estado !== 'borrador').map(round => _jsx(RoundHistory, { round: round, currency: commerce.moneda, canAnnul: canConfigure(role) && current.estado === 'abierto', onAnnul: item => setReasonAction({ type: 'annul', item }) }, round.id)) : _jsx("p", { className: "muted", children: "Todav\u00EDa no hay rondas confirmadas." })] }), _jsxs("div", { className: "table-order-actions", children: [canAskAccount(role) && current.estado === 'abierto' && _jsx("button", { className: "button secondary", disabled: busy || savingDraft || draftDirty || !orderRounds.some(round => round.estado !== 'borrador'), onClick: () => void mutate(() => serviceApi.requestAccount(commerce.id, branchId, current.id, { version_esperada: current.version }), next => { if (canCharge(role) && !hasSplitAccounts && (next.cuentas?.length ?? 0) <= 1)
                            setAccountExpanded(true); }), children: current.cuenta_solicitada_en ? 'Cuenta solicitada' : 'Solicitar cuenta' }), canCharge(role) && current.estado === 'abierto' && _jsx("button", { className: "button primary", disabled: busy || savingDraft || draftDirty, onClick: () => { if (hasSplitAccounts)
                            accountsPanel.current?.scrollIntoView({ block: 'start' });
                        else {
                            setSplittingAccount(false);
                            setAccountExpanded(value => !value);
                        } }, children: hasSplitAccounts ? 'Ver cuentas y cobrar' : accountExpanded ? 'Cerrar cobro' : current.cuenta_solicitada_en ? 'Cobrar' : accountConfirmed ? 'Continuar cobro' : 'Cobrar' }), canAskAccount(role) && current.estado === 'abierto' && !hasSplitAccounts && !accountConfirmed && !splittingAccount && _jsx("button", { className: "button secondary", disabled: busy || savingDraft || draftDirty, onClick: () => { setSplittingAccount(true); setAccountExpanded(false); }, children: "Dividir cuenta" }), canConfigure(role) && current.estado === 'abierto' && moneyOrZero(paid) === 0n && _jsx("button", { className: "button danger", disabled: busy || savingDraft, onClick: () => setReasonAction({ type: 'cancel' }), children: "Cancelar atenci\u00F3n" })] }), hasSplitAccounts && _jsx("div", { ref: accountsPanel, children: _jsx(AccountsWorkspace, { order: current, commerceId: commerce.id, branchId: branchId, currency: commerce.moneda, role: role, cashAvailable: Boolean(cash.data), paymentMethods: paymentMethods.data?.medios ?? [], onReload: () => { orderResource.reload(); onChanged(); }, onUpdated: next => { latestOrder.current = next; setOrder(next); orderResource.reload(); onChanged(); if (next.estado === 'cerrado' || next.estado === 'cancelado')
                        onSaved(null); } }) }), accountExpanded && canCharge(role) && !hasSplitAccounts && _jsxs("section", { className: "account-panel", children: [_jsxs("div", { className: "panel-heading", children: [_jsx("h3", { children: "Cuenta y cobro" }), _jsx("button", { className: "text-button", onClick: () => setAccountExpanded(false), children: "Volver" })] }), _jsxs("dl", { className: "account-summary", children: [_jsxs("div", { children: [_jsx("dt", { children: "Total confirmado" }), _jsx("dd", { children: formatMoney(commerce.moneda, confirmedTotal) })] }), _jsxs("div", { children: [_jsx("dt", { children: "Pagado" }), _jsx("dd", { children: formatMoney(commerce.moneda, paid) })] }), _jsxs("div", { children: [_jsx("dt", { children: "Saldo" }), _jsx("dd", { children: _jsx("strong", { children: formatMoney(commerce.moneda, balance) }) })] })] }), cash.loading && _jsx(Loading, { label: "Consultando caja\u2026" }), cash.error && _jsx(ErrorNotice, { message: cash.error, retry: cash.reload }), cash.data === null && !openingCash && _jsxs("div", { className: "notice info", children: [_jsx("p", { children: "Necesit\u00E1s una caja abierta para registrar el cobro." }), _jsx("button", { className: "button secondary", onClick: () => setOpeningCash(true), children: "Abrir caja" }), _jsx(Link, { className: "context-link", to: `/comercios/${commerce.id}/sucursales/${branchId}/caja`, children: "Ir a caja" })] }), openingCash && _jsxs("form", { className: "cash-open-inline", onSubmit: openCashSession, children: [activeCashBoxes.length > 1 && _jsxs(_Fragment, { children: [_jsx("label", { htmlFor: "table-cash-box", children: "Caja" }), _jsxs("select", { id: "table-cash-box", value: selectedBoxId, onChange: event => setSelectedBoxId(event.target.value), required: true, children: [_jsx("option", { value: "", children: "Seleccion\u00E1 una caja" }), activeCashBoxes.map(box => _jsx("option", { value: box.id, children: box.nombre }, box.id))] })] }), activeCashBoxes.length === 1 && _jsxs("p", { className: "small muted", children: ["Caja: ", activeCashBoxes[0].nombre] }), _jsx("label", { htmlFor: "table-cash-opening", children: "Saldo inicial" }), _jsx("input", { id: "table-cash-opening", inputMode: "decimal", pattern: "\\d+(\\.\\d{1,2})?", required: true, value: openingAmount, onChange: event => setOpeningAmount(event.target.value) }), _jsxs("div", { className: "form-actions", children: [_jsx("button", { type: "button", className: "button secondary", onClick: () => setOpeningCash(false), children: "Cancelar" }), _jsx("button", { className: "button primary", disabled: busy || cashBoxes.loading || activeCashBoxes.length > 1 && !selectedBoxId, children: "Abrir caja" })] })] }), cash.data && !accountConfirmed && _jsxs("div", { className: "account-confirm-step", children: [_jsx("p", { children: "Confirmar la cuenta congela el consumo y el total de esta atenci\u00F3n. Despu\u00E9s no se pueden agregar productos." }), _jsx("button", { className: "button primary full", disabled: busy || draftDirty || savingDraft, onClick: () => void confirmAccount(), children: "Confirmar cuenta y continuar" })] }), cash.data && accountConfirmed && moneyOrZero(balance) > 0n && _jsxs("form", { className: "payment-form", onSubmit: event => { event.preventDefault(); const entries = payLines.filter(line => moneyOrZero(line.importe) > 0n).map(line => ({ medio_id: line.medio_id, importe: normalizeMoneyInput(line.importe), ...(paymentMethodIsCash(paymentMethods.data?.medios ?? [], line.medio_id) && line.efectivo_recibido ? { efectivo_recibido: normalizeMoneyInput(line.efectivo_recibido) } : {}), ...(moneyOrZero(line.propina) > 0n ? { propina: normalizeMoneyInput(line.propina) } : {}) })); if (!entries.length || invalidCashPayment)
                            return; void mutate(async () => (await serviceApi.registerPayments(commerce.id, branchId, current.id, { version_esperada: current.version, pagos: entries, cerrar: canClose })).pedido); }, children: [_jsx("h4", { children: "Registrar pago" }), payLines.map((line, index) => _jsxs("div", { className: "payment-row", children: [_jsx(PaymentMethodSelect, { id: `payment-method-${index}`, value: line.medio_id, methods: paymentMethods.data?.medios ?? [], onChange: medio_id => setPayLines(payLines.map((item, at) => at === index ? { ...item, medio_id } : item)) }), _jsx("label", { htmlFor: `payment-amount-${index}`, children: "Importe" }), _jsx("input", { id: `payment-amount-${index}`, inputMode: "decimal", pattern: "\\d+(\\.\\d{1,2})?", value: line.importe, onChange: event => setPayLines(payLines.map((item, at) => at === index ? { ...item, importe: event.target.value } : item)), required: true }), _jsx("label", { htmlFor: `payment-tip-${index}`, children: "Propina" }), _jsx("input", { id: `payment-tip-${index}`, inputMode: "decimal", pattern: "\\d+(\\.\\d{1,2})?", value: line.propina, onChange: event => setPayLines(payLines.map((item, at) => at === index ? { ...item, propina: event.target.value } : item)) }), paymentMethodIsCash(paymentMethods.data?.medios ?? [], line.medio_id) && _jsxs(_Fragment, { children: [_jsx("label", { htmlFor: `payment-cash-${index}`, children: "Efectivo recibido" }), _jsx("input", { id: `payment-cash-${index}`, inputMode: "decimal", pattern: "\\d+(\\.\\d{1,2})?", value: line.efectivo_recibido, required: true, onChange: event => setPayLines(payLines.map((item, at) => at === index ? { ...item, efectivo_recibido: event.target.value } : item)) }), _jsxs("span", { className: "small muted", children: ["Vuelto: ", formatMoney(commerce.moneda, cashChange(line.efectivo_recibido, line.importe, line.propina))] })] }), payLines.length > 1 && _jsx("button", { type: "button", className: "text-button", onClick: () => setPayLines(payLines.filter((_, at) => at !== index)), children: "Quitar medio" })] }, index)), _jsxs("div", { className: "payment-total", children: [_jsx("span", { children: "Este pago" }), _jsx("strong", { children: formatMoney(commerce.moneda, paymentTotal) }), _jsx("button", { type: "button", className: "text-button", onClick: () => setPayLines([...payLines, { medio_id: paymentMethods.data?.medios.find(method => method.clase === 'otro' && method.activo)?.id ?? paymentMethods.data?.medios.find(method => method.activo)?.id ?? '', importe: '0.00', efectivo_recibido: '', propina: '0.00' }]), children: "Agregar otro medio" })] }), _jsx("p", { className: "field-hint", children: "La propina se registra separada del total de la cuenta. Un pago parcial deja la atenci\u00F3n abierta." }), invalidCashPayment && _jsx("p", { className: "field-hint", role: "alert", children: "El efectivo recibido debe cubrir el importe y la propina." }), _jsx("button", { className: "button primary full", disabled: busy || invalidCashPayment || !paymentMethods.data?.medios.some(method => method.activo) || moneyOrZero(paymentTotal) <= 0n || compareMoney(paymentTotal, balance) > 0, children: busy ? 'Registrando…' : canClose ? 'Cobrar y cerrar mesa' : 'Registrar pago parcial' })] }), cash.data && accountConfirmed && moneyOrZero(balance) === 0n && _jsx("button", { className: "button primary full", disabled: busy, onClick: () => void mutate(async () => (await serviceApi.registerPayments(commerce.id, branchId, current.id, { version_esperada: current.version, pagos: [], cerrar: true })).pedido), children: "Cerrar mesa sin generar otro pago" })] }), modifierVariantId && _jsx(ModifierPicker, { groups: (catalog.data?.grupos_modificadores ?? []).filter(group => group.producto_id === catalog.data?.productos.find(product => product.variantes.some(variant => variant.id === modifierVariantId))?.id), onClose: () => setModifierVariantId(''), onAdd: modifiers => { addVariant(modifierVariantId, modifiers); setModifierVariantId(''); } }), reasonAction && _jsx(ReasonDialog, { title: reasonAction.type === 'cancel' ? 'Cancelar atención' : 'Anular ítem', prompt: reasonAction.type === 'cancel' ? 'Motivo de cancelación' : 'Motivo de anulación', warning: reasonAction.type === 'cancel' && orderRounds.some(round => round.items.some(item => item.estado_cocina === 'listo' || item.estado_cocina === 'entregado')) ? 'Hay productos listos o entregados. La cancelación quedará registrada y cocina conservará el aviso.' : undefined, onClose: () => setReasonAction(null), onSubmit: reason => { if (reasonAction.type === 'cancel')
                    return cancelService(reason); return mutate(() => serviceApi.annulItem(commerce.id, branchId, current.id, reasonAction.item.id, { motivo: reason, version_esperada: current.version }), () => setReasonAction(null)); } })] });
}
function ModifierPicker({ groups, onClose, onAdd }) {
    const [selected, setSelected] = useState({});
    const [error, setError] = useState('');
    const activeGroups = groups.filter(group => group.opciones.some(option => option.activo)).sort((a, b) => a.orden - b.orden);
    return _jsx(Modal, { title: "Elegir opciones", onClose: onClose, children: _jsxs("form", { onSubmit: event => { event.preventDefault(); const invalid = activeGroups.find(group => (selected[group.id]?.length ?? 0) < group.min_selecciones || (selected[group.id]?.length ?? 0) > group.max_selecciones); if (invalid) {
                setError(`Elegí entre ${invalid.min_selecciones} y ${invalid.max_selecciones} opciones en ${invalid.nombre}.`);
                return;
            } onAdd(activeGroups.flatMap(group => (selected[group.id] ?? []).map(opcion_id => ({ opcion_id, cantidad: 1 })))); }, children: [error && _jsx(ErrorNotice, { message: error }), activeGroups.map(group => _jsxs("fieldset", { className: "modifier-picker-group", children: [_jsxs("legend", { children: [group.nombre, " ", _jsx("span", { className: "small muted", children: group.min_selecciones ? `Requerido · ${group.min_selecciones}–${group.max_selecciones}` : `Opcional · hasta ${group.max_selecciones}` })] }), group.opciones.filter(option => option.activo).sort((a, b) => a.orden - b.orden).map(option => { const values = selected[group.id] ?? []; const checked = values.includes(option.id); return _jsxs("label", { className: "modifier-picker-option", children: [_jsx("input", { type: group.max_selecciones === 1 ? 'radio' : 'checkbox', name: `modifier-${group.id}`, checked: checked, onChange: event => setSelected(current => ({ ...current, [group.id]: event.target.type === 'radio' ? [option.id] : event.target.checked ? [...values, option.id] : values.filter(id => id !== option.id) })), disabled: !checked && group.max_selecciones > 0 && values.length >= group.max_selecciones }), _jsx("span", { children: option.nombre }), _jsx("span", { children: option.adicional === '0' || option.adicional === '0.0000' ? 'Sin adicional' : `+ ${option.adicional}` })] }, option.id); })] }, group.id)), _jsxs("div", { className: "form-actions", children: [_jsx("button", { type: "button", className: "button secondary", onClick: onClose, children: "Cancelar" }), _jsx("button", { className: "button primary", type: "submit", children: "Agregar al consumo" })] })] }) });
}
function AccountsWorkspace({ order, commerceId, branchId, currency, role, cashAvailable, paymentMethods, onReload, onUpdated }) {
    const [label, setLabel] = useState('');
    const [diner, setDiner] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [transferOpen, setTransferOpen] = useState(false);
    const [transferNotice, setTransferNotice] = useState('');
    const accounts = order.cuentas ?? [];
    order = { ...order, items: order.items.map(item => ({ ...item, asignaciones: accounts.flatMap(account => account.asignaciones ? account.asignaciones.filter(assignment => assignment.item_id === item.id).map(assignment => ({ ...assignment, cuenta_id: account.id })) : (item.asignaciones ?? []).filter(assignment => assignment.cuenta_id === account.id)) })) };
    async function create(event) {
        event.preventDefault();
        if (busy)
            return;
        const accountLabel = label.trim();
        setBusy(true);
        setError('');
        try {
            await serviceApi.createAccount(commerceId, branchId, order.id, { version_esperada_pedido: order.version, ...(accountLabel ? { etiqueta: accountLabel } : {}), ...(diner ? { comensal_nro: Number(diner) } : {}) });
            setLabel('');
            setDiner('');
            onUpdated(await serviceApi.order(commerceId, branchId, order.id, new AbortController().signal));
        }
        catch (cause) {
            setError(errorMessage(cause));
        }
        finally {
            setBusy(false);
        }
    }
    return _jsxs("section", { className: "account-panel accounts-workspace", children: [_jsxs("div", { className: "panel-heading", children: [_jsxs("div", { children: [_jsx("h3", { children: "Cuentas de esta atenci\u00F3n" }), _jsx("p", { className: "small muted", children: "Distribu\u00ED l\u00EDneas confirmadas sin duplicar cantidades." })] }), _jsxs("div", { className: "account-header-actions", children: [(role === 'propietario' || role === 'encargado') && order.estado === 'abierto' && accounts.some(account => account.estado === 'abierta' && moneyOrZero(account.abonado) === 0n) && _jsx("button", { className: "button secondary", onClick: () => setTransferOpen(true), children: "Trasladar consumo" }), _jsx("span", { className: "badge", children: accounts.filter(account => account.estado !== 'anulada').length })] })] }), transferNotice && _jsx("div", { className: "notice success", role: "status", children: transferNotice }), error && _jsx(ErrorNotice, { message: error }), order.total_sin_asignar !== undefined && _jsxs("p", { className: "account-unassigned", children: ["Consumo sin asignar: ", _jsx("strong", { children: formatMoney(currency, order.total_sin_asignar) })] }), order.traslados_salientes?.length ? _jsxs("section", { className: "account-transfer-history", "aria-label": "Consumo trasladado a otras atenciones", children: [_jsx("h4", { children: "Traslados salientes" }), _jsx("ul", { children: order.traslados_salientes.flatMap(transfer => transfer.items.map((moved, index) => _jsxs("li", { children: [_jsxs("span", { children: [formatQuantity(moved.cantidad), " \u00D7 ", order.items.find(item => item.id === moved.item_id)?.descripcion_snapshot ?? order.items.find(item => item.id === moved.item_id)?.nombre ?? 'Producto', " \u00B7 Atenci\u00F3n ", transfer.pedido_destino_numero] }), _jsx("strong", { children: formatMoney(currency, moved.importe) }), _jsxs("small", { children: [transfer.motivo, " \u00B7 ", new Date(transfer.registrado_en).toLocaleString('es-AR')] })] }, `${transfer.id}-${index}`))) })] }) : null, accounts.map(account => _jsx(AccountCard, { account: account, order: order, commerceId: commerceId, branchId: branchId, currency: currency, role: role, cashAvailable: cashAvailable, paymentMethods: paymentMethods, onReload: onReload, onUpdated: onUpdated }, `${account.id}-${order.version}`)), order.estado === 'abierto' && role !== 'cocina' && _jsxs("form", { className: "new-account-form", onSubmit: create, children: [_jsxs("div", { children: [_jsxs("label", { htmlFor: "new-account-label", children: ["Etiqueta ", _jsx("span", { className: "optional", children: "(opcional)" })] }), _jsx("input", { id: "new-account-label", value: label, onChange: event => setLabel(event.target.value), maxLength: 80, placeholder: "Ej. Cuenta 1" })] }), _jsxs("div", { children: [_jsxs("label", { htmlFor: "new-account-diner", children: ["Comensal ", _jsx("span", { className: "optional", children: "(opcional)" })] }), _jsx("input", { id: "new-account-diner", type: "number", min: "1", step: "1", value: diner, onChange: event => setDiner(event.target.value) })] }), _jsx("button", { className: "button secondary", disabled: busy, children: busy ? 'Creando…' : 'Crear cuenta' })] }), !accounts.length && _jsx("p", { className: "small muted", children: "Todav\u00EDa no hay cuentas; pod\u00E9s crear una para empezar a repartir el consumo." }), transferOpen && _jsx(TransferConsumption, { source: order, accounts: accounts, commerceId: commerceId, branchId: branchId, onClose: () => setTransferOpen(false), onSaved: destinationNumber => { setTransferOpen(false); setTransferNotice(`Consumo trasladado a la atención ${destinationNumber}. El servidor conserva el historial en origen y destino.`); onReload(); } })] });
}
function TransferConsumption({ source, accounts, commerceId, branchId, onClose, onSaved }) {
    const [destinationId, setDestinationId] = useState('');
    const [sourceAccountId, setSourceAccountId] = useState(accounts.find(account => account.estado === 'abierta' && moneyOrZero(account.abonado) === 0n)?.id ?? '');
    const [itemId, setItemId] = useState('');
    const [destinationAccountId, setDestinationAccountId] = useState('');
    const [quantity, setQuantity] = useState('1');
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const ordersLoad = useCallback((signal) => serviceApi.orders(commerceId, branchId, signal), [commerceId, branchId]);
    const orders = useResource(ordersLoad);
    const candidates = (orders.data ?? []).filter(order => order.id !== source.id && order.estado === 'abierto');
    useEffect(() => { if (!destinationId && candidates.length)
        setDestinationId(candidates[0].id); }, [destinationId, candidates]);
    const destinationLoad = useCallback((signal) => destinationId ? serviceApi.order(commerceId, branchId, destinationId, signal) : Promise.resolve(null), [commerceId, branchId, destinationId]);
    const destinationResource = useResource(destinationLoad);
    const destination = destinationResource.data;
    const eligibleSourceAccounts = accounts.filter(account => account.estado === 'abierta' && moneyOrZero(account.abonado) === 0n);
    const sourceAccount = eligibleSourceAccounts.find(account => account.id === sourceAccountId);
    const eligibleItems = source.items.filter(item => item.estado === 'activo' && item.asignaciones?.some(assignment => assignment.cuenta_id === sourceAccountId && decimalMicros(assignment.cantidad) !== null && (decimalMicros(assignment.cantidad) ?? 0n) > 0n));
    const destinationAccounts = (destination?.cuentas ?? []).filter(account => account.estado === 'abierta' && moneyOrZero(account.abonado) === 0n);
    useEffect(() => { if (!itemId && eligibleItems.length)
        setItemId(eligibleItems[0].id); }, [itemId, eligibleItems]);
    useEffect(() => { if (!destinationAccountId && destinationAccounts.length)
        setDestinationAccountId(destinationAccounts[0].id); }, [destinationAccountId, destinationAccounts]);
    const sourceAssignment = source.items.find(item => item.id === itemId)?.asignaciones?.find(assignment => assignment.cuenta_id === sourceAccountId);
    async function submit(event) {
        event.preventDefault();
        if (busy || !destination || !sourceAccount || !itemId || !destinationAccountId)
            return;
        const quantityValue = decimalMicros(quantity), max = decimalMicros(sourceAssignment?.cantidad ?? '0');
        if (!quantityValue || !max || quantityValue > max || quantityValue <= 0n || reason.trim().length < 3) {
            setError('Revisá la cantidad disponible y el motivo del traslado.');
            return;
        }
        setBusy(true);
        setError('');
        try {
            await serviceApi.transferConsumption(commerceId, branchId, source.id, { version_esperada_origen: source.version, version_esperada_destino: destination.version, pedido_destino_id: destination.id, cuenta_origen_id: sourceAccountId, cuenta_destino_id: destinationAccountId, motivo: reason.trim(), items: [{ item_id: itemId, cuenta_origen_id: sourceAccountId, cantidad: quantity.trim().replace(',', '.'), cuenta_destino_id: destinationAccountId }] });
            onSaved(destination.numero);
        }
        catch (cause) {
            setError(errorMessage(cause));
        }
        finally {
            setBusy(false);
        }
    }
    return _jsx(Modal, { title: "Trasladar consumo a otra atenci\u00F3n", onClose: onClose, busy: busy, children: _jsxs("form", { onSubmit: submit, children: [error && _jsx(ErrorNotice, { message: error }), orders.error && _jsx(ErrorNotice, { message: orders.error, retry: orders.reload }), destinationResource.error && _jsx(ErrorNotice, { message: destinationResource.error, retry: destinationResource.reload }), _jsx("label", { htmlFor: "transfer-destination", children: "Atenci\u00F3n de destino" }), _jsxs("select", { id: "transfer-destination", value: destinationId, onChange: event => { setDestinationId(event.target.value); setDestinationAccountId(''); }, required: true, children: [_jsx("option", { value: "", children: "Eleg\u00ED otra atenci\u00F3n abierta" }), candidates.map(candidate => _jsxs("option", { value: candidate.id, children: ["Atenci\u00F3n ", candidate.numero] }, candidate.id))] }), _jsx("label", { htmlFor: "transfer-source-account", children: "Cuenta de origen" }), _jsx("select", { id: "transfer-source-account", value: sourceAccountId, onChange: event => { setSourceAccountId(event.target.value); setItemId(''); }, required: true, children: eligibleSourceAccounts.map(account => _jsx("option", { value: account.id, children: account.etiqueta || `Cuenta ${account.numero}` }, account.id)) }), _jsx("label", { htmlFor: "transfer-item", children: "Consumo" }), _jsx("select", { id: "transfer-item", value: itemId, onChange: event => { setItemId(event.target.value); setQuantity('1'); }, required: true, children: eligibleItems.map(item => _jsxs("option", { value: item.id, children: [item.descripcion_snapshot ?? item.nombre ?? 'Producto', " \u00B7 ", formatQuantity(item.asignaciones?.find(assignment => assignment.cuenta_id === sourceAccountId)?.cantidad ?? '0')] }, item.id)) }), destination && (destinationAccounts.length ? _jsxs(_Fragment, { children: [_jsx("label", { htmlFor: "transfer-destination-account", children: "Cuenta de destino" }), _jsx("select", { id: "transfer-destination-account", value: destinationAccountId, onChange: event => setDestinationAccountId(event.target.value), required: true, children: destinationAccounts.map(account => _jsx("option", { value: account.id, children: account.etiqueta || `Cuenta ${account.numero}` }, account.id)) })] }) : _jsx("p", { className: "notice info", children: "La atenci\u00F3n de destino necesita una cuenta editable sin pagos." })), _jsx("label", { htmlFor: "transfer-quantity", children: "Cantidad a trasladar" }), _jsx("input", { id: "transfer-quantity", inputMode: "decimal", value: quantity, onChange: event => setQuantity(event.target.value), max: sourceAssignment?.cantidad ?? undefined, required: true }), _jsx("label", { htmlFor: "transfer-reason", children: "Motivo" }), _jsx("textarea", { id: "transfer-reason", minLength: 3, maxLength: 500, value: reason, onChange: event => setReason(event.target.value), required: true }), !candidates.length && !orders.loading && _jsx("p", { className: "muted", children: "No hay otra atenci\u00F3n abierta en esta sucursal." }), _jsxs("div", { className: "form-actions", children: [_jsx("button", { type: "button", className: "button secondary", onClick: onClose, children: "Cancelar" }), _jsx("button", { className: "button primary", disabled: busy || !destination || !destinationAccountId || !itemId || !sourceAccount, children: busy ? 'Registrando…' : 'Confirmar traslado' })] })] }) });
}
function AccountCard({ account, order, commerceId, branchId, currency, role, cashAvailable, paymentMethods, onReload, onUpdated }) {
    const [quantities, setQuantities] = useState(() => Object.fromEntries(order.items.filter(item => item.estado === 'activo').map(item => [item.id, formatQuantity(item.asignaciones?.find(assignment => assignment.cuenta_id === account.id)?.cantidad ?? '0')])));
    const [payments, setPayments] = useState([{ medio_id: '', importe: account.saldo, efectivo_recibido: account.saldo, propina: '0.00' }]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const editable = account.estado === 'abierta';
    const confirmed = account.estado === 'confirmada';
    const assignmentsDirty = order.items.filter(item => item.estado === 'activo').some(item => decimalMicros(quantities[item.id] ?? '0') !== decimalMicros(item.asignaciones?.find(assignment => assignment.cuenta_id === account.id)?.cantidad ?? '0'));
    const canChargeAccount = role === 'propietario' || role === 'encargado' || role === 'cajero';
    useEffect(() => { const active = paymentMethods.filter(method => method.activo); const preferred = active.find(method => method.clase === 'efectivo')?.id ?? active[0]?.id ?? ''; if (preferred)
        setPayments(lines => lines.map(line => active.some(method => method.id === line.medio_id) ? line : { ...line, medio_id: preferred })); }, [paymentMethods]);
    const paymentTotal = formatMoneyAmount(sumMoney(payments.map(payment => payment.importe)), minorUnits(currency));
    const invalidCashPayment = payments.some(payment => paymentMethodIsCash(paymentMethods, payment.medio_id) && moneyOrZero(payment.importe) > 0n && !cashCovers(payment.efectivo_recibido, payment.importe, payment.propina));
    const willClose = compareMoney(paymentTotal, account.saldo) === 0;
    async function run(action, success) {
        if (busy)
            return;
        setBusy(true);
        setError('');
        try {
            const result = await action();
            if (success)
                success(result);
            else
                onReload();
        }
        catch (cause) {
            setError(errorMessage(cause));
        }
        finally {
            setBusy(false);
        }
    }
    async function saveAssignments(event) {
        event.preventDefault();
        const exceeds = order.items.filter(item => item.estado === 'activo').some(item => {
            const others = (item.asignaciones ?? []).filter(assignment => assignment.cuenta_id !== account.id).reduce((sum, assignment) => sum + (decimalMicros(assignment.cantidad) ?? 0n), 0n);
            const max = (decimalMicros(item.cantidad) ?? 0n) - others;
            const value = decimalMicros(quantities[item.id] ?? '0');
            return value === null || value > max;
        });
        if (exceeds) {
            setError('La cantidad asignada supera el consumo disponible en otra cuenta.');
            return;
        }
        const items = Object.entries(quantities).filter(([, quantity]) => isPositiveQuantity(quantity)).map(([item_id, cantidad]) => ({ item_id, cantidad: normalizeMoneyInput(cantidad) }));
        await run(() => serviceApi.assignAccountItems(commerceId, branchId, order.id, account.id, { version_esperada: order.version, items }));
    }
    async function pay(event) {
        event.preventDefault();
        const entries = payments.filter(payment => moneyOrZero(payment.importe) > 0n).map(payment => ({ medio_id: payment.medio_id, importe: normalizeMoneyInput(payment.importe), ...(paymentMethodIsCash(paymentMethods, payment.medio_id) && payment.efectivo_recibido ? { efectivo_recibido: normalizeMoneyInput(payment.efectivo_recibido) } : {}), ...(moneyOrZero(payment.propina) > 0n ? { propina: normalizeMoneyInput(payment.propina) } : {}) }));
        if (!entries.length || invalidCashPayment || compareMoney(paymentTotal, account.saldo) > 0)
            return;
        await run(() => serviceApi.registerAccountPayments(commerceId, branchId, order.id, account.id, { version_esperada: order.version, pagos: entries, cerrar: willClose }), result => { const next = result.pedido; if (next)
            onUpdated(next);
        else
            onReload(); });
    }
    return _jsxs("article", { className: "account-card", children: [_jsxs("div", { className: "account-card-heading", children: [_jsxs("div", { children: [_jsxs("strong", { children: [account.etiqueta || `Cuenta ${account.numero}`, account.comensal_nro ? ` · Comensal ${account.comensal_nro}` : ''] }), _jsx("span", { className: "small muted", children: account.estado })] }), _jsx("strong", { children: formatMoney(currency, account.total) })] }), _jsxs("dl", { className: "account-inline-summary", children: [_jsxs("div", { children: [_jsx("dt", { children: "Pagado" }), _jsx("dd", { children: formatMoney(currency, account.abonado) })] }), _jsxs("div", { children: [_jsx("dt", { children: "Propina" }), _jsx("dd", { children: formatMoney(currency, account.propina_pagada) })] }), _jsxs("div", { children: [_jsx("dt", { children: "Saldo" }), _jsx("dd", { children: formatMoney(currency, account.saldo) })] })] }), error && _jsx(ErrorNotice, { message: error }), editable && _jsxs("form", { className: "account-assignment-form", onSubmit: saveAssignments, children: [_jsx("h4", { children: "Asignar consumo" }), assignmentsDirty && _jsx("p", { role: "status", children: "Guard\u00E1 la asignaci\u00F3n antes de confirmar la cuenta." }), order.items.filter(item => item.estado === 'activo').map(item => { const other = (item.asignaciones ?? []).filter(assignment => assignment.cuenta_id !== account.id).reduce((sum, assignment) => sum + (decimalMicros(assignment.cantidad) ?? 0n), 0n); const remaining = (decimalMicros(item.cantidad) ?? 0n) - other; const max = remaining; const source = item.pedido_origen_numero ? ` · Recibido de atención ${item.pedido_origen_numero}` : ''; const ticket = item.comanda_origen_numero ? ` · Comanda ${item.comanda_origen_numero}` : ''; return _jsxs("label", { className: "assignment-line", children: [_jsxs("span", { children: [item.descripcion_snapshot ?? item.nombre ?? 'Producto', source, ticket, _jsxs("small", { children: [formatQuantity(item.cantidad), " total \u00B7 hasta ", formatQuantity(microsText(max)), " disponible"] })] }), _jsx("input", { "aria-label": `Cantidad para ${account.etiqueta || `Cuenta ${account.numero}`} de ${item.descripcion_snapshot ?? item.nombre ?? 'Producto'}`, inputMode: "decimal", max: microsText(max), value: quantities[item.id] ?? '0', onChange: event => setQuantities(value => ({ ...value, [item.id]: event.target.value })) })] }, item.id); }), _jsx("button", { className: "button secondary", disabled: busy, children: busy ? 'Guardando…' : 'Guardar asignación' }), _jsx("button", { type: "button", className: "button primary", disabled: busy || assignmentsDirty || moneyOrZero(account.total) <= 0n, onClick: () => void run(() => serviceApi.confirmSpecificAccount(commerceId, branchId, order.id, account.id, { version_esperada: order.version }), result => { const next = result.pedido; if (next)
                            onUpdated(next);
                        else
                            onReload(); }), children: "Confirmar cuenta para cobro" })] }), confirmed && moneyOrZero(account.saldo) > 0n && (canChargeAccount ? cashAvailable ? _jsxs("form", { className: "payment-form account-payment-form", onSubmit: event => void pay(event), children: [_jsx("h4", { children: "Cobrar esta cuenta" }), payments.map((payment, index) => _jsxs("div", { className: "account-payment-row", children: [_jsx("div", { children: _jsx(PaymentMethodSelect, { id: `account-method-${account.id}-${index}`, value: payment.medio_id, methods: paymentMethods, onChange: medio_id => setPayments(value => value.map((item, at) => at === index ? { ...item, medio_id } : item)) }) }), _jsxs("div", { children: [_jsx("label", { htmlFor: `account-amount-${account.id}-${index}`, children: "Importe" }), _jsx("input", { id: `account-amount-${account.id}-${index}`, inputMode: "decimal", value: payment.importe, onChange: event => setPayments(value => value.map((item, at) => at === index ? { ...item, importe: event.target.value } : item)), required: true })] }), _jsxs("div", { children: [_jsx("label", { htmlFor: `account-tip-${account.id}-${index}`, children: "Propina" }), _jsx("input", { id: `account-tip-${account.id}-${index}`, inputMode: "decimal", value: payment.propina, onChange: event => setPayments(value => value.map((item, at) => at === index ? { ...item, propina: event.target.value } : item)) })] }), paymentMethodIsCash(paymentMethods, payment.medio_id) && _jsxs("div", { children: [_jsx("label", { htmlFor: `account-cash-${account.id}-${index}`, children: "Efectivo recibido" }), _jsx("input", { id: `account-cash-${account.id}-${index}`, inputMode: "decimal", value: payment.efectivo_recibido, required: true, onChange: event => setPayments(value => value.map((item, at) => at === index ? { ...item, efectivo_recibido: event.target.value } : item)) }), _jsxs("span", { className: "small muted", children: ["Vuelto: ", formatMoney(currency, cashChange(payment.efectivo_recibido, payment.importe, payment.propina))] })] })] }, index)), _jsxs("div", { className: "payment-total", children: [_jsx("span", { children: "Pago de cuenta" }), _jsxs("strong", { children: [formatMoney(currency, paymentTotal), " \u00B7 saldo ", formatMoney(currency, account.saldo)] }), _jsx("button", { type: "button", className: "text-button", onClick: () => setPayments(value => [...value, { medio_id: paymentMethods.find(method => method.clase === 'otro' && method.activo)?.id ?? paymentMethods.find(method => method.activo)?.id ?? '', importe: '0.00', efectivo_recibido: '', propina: '0.00' }]), children: "Agregar otro medio" })] }), invalidCashPayment && _jsx("p", { className: "field-hint", role: "alert", children: "El efectivo recibido debe cubrir el importe y la propina." }), _jsx("button", { className: "button primary", disabled: busy || invalidCashPayment || !paymentMethods.some(method => method.activo) || moneyOrZero(paymentTotal) <= 0n || compareMoney(paymentTotal, account.saldo) > 0, children: busy ? 'Registrando…' : willClose ? 'Cobrar y cerrar esta cuenta' : 'Registrar pago parcial' })] }) : _jsx("p", { className: "notice info", children: "Abr\u00ED una caja para registrar el pago de esta cuenta." }) : _jsx("p", { className: "small muted", children: "Solo propietario, encargado o cajero pueden registrar pagos." })), account.estado === 'cerrada' && _jsx("p", { className: "small muted", children: "Cuenta saldada." })] });
}
function RoundHistory({ round, currency, canAnnul, onAnnul }) {
    return _jsxs("article", { className: "round-history-card", children: [_jsxs("div", { className: "round-history-heading", children: [_jsxs("div", { children: [_jsxs("strong", { children: ["Ronda ", round.id.slice(0, 8)] }), _jsx("span", { className: "small muted", children: round.confirmado_en ? new Date(round.confirmado_en).toLocaleString('es-AR') : round.estado })] }), _jsx("strong", { children: formatMoney(currency, round.subtotal) })] }), _jsx("ul", { children: round.items.map(item => _jsxs("li", { children: [_jsxs("span", { children: [formatQuantity(item.cantidad), " \u00D7 ", item.descripcion_snapshot ?? item.nombre ?? 'Producto', item.observaciones ? ` · ${item.observaciones}` : '', item.modificadores?.length ? ` · ${item.modificadores.map(modifier => modifier.nombre_snapshot).join(' · ')}` : '', item.componentes_combo_snapshot?.length ? ` · Incluye: ${item.componentes_combo_snapshot.map(component => `${formatQuantity(component.cantidad)} × ${component.nombre_snapshot}`).join(' · ')}` : '', item.pedido_origen_numero ? ` · Recibido de atención ${item.pedido_origen_numero}` : '', item.comanda_origen_numero ? ` · Comanda ${item.comanda_origen_numero}` : '', _jsx("small", { className: "round-item-state", children: item.estado === 'anulado' ? 'Anulado' : `${item.estado_cocina ?? 'Pendiente'}${item.sector_nombre_snapshot ? ` · ${item.sector_nombre_snapshot}` : ''}` })] }), _jsxs("span", { className: "round-item-actions", children: [item.importe && _jsx("strong", { children: formatMoney(currency, item.importe) }), canAnnul && item.estado === 'activo' && _jsx("button", { className: "text-button", onClick: () => onAnnul(item), children: "Anular" })] })] }, item.id)) })] });
}
function ReasonDialog({ title, prompt, warning, onClose, onSubmit }) {
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    return _jsx(Modal, { title: title, onClose: onClose, busy: busy, children: _jsxs("form", { onSubmit: async (event) => { event.preventDefault(); setBusy(true); try {
                await onSubmit(reason.trim());
            }
            finally {
                setBusy(false);
            } }, children: [warning && _jsx("p", { className: "notice info", children: warning }), _jsx("label", { htmlFor: "service-action-reason", children: prompt }), _jsx("textarea", { id: "service-action-reason", required: true, minLength: 3, maxLength: 500, value: reason, onChange: event => setReason(event.target.value), autoFocus: true }), _jsxs("div", { className: "form-actions", children: [_jsx("button", { type: "button", className: "button secondary", onClick: onClose, children: "Volver" }), _jsx("button", { type: "submit", className: "button danger", disabled: busy || reason.trim().length < 3, children: busy ? 'Guardando…' : title })] })] }) });
}
