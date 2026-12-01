import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { serviceApi } from './api';
import { catalogApi } from '../catalog/api';
import { useResource } from '../../shared/hooks/useResource';
import { formatQuantity } from '../../shared/quantity';
import { formatMoney, formatUnitPrice } from '../../shared/money';
import { useBranchRefresh } from './useBranchRefresh';
import { ApiError, errorMessage } from '../../shared/api/client';
import { ErrorNotice, Loading } from '../../shared/ui/Feedback';
import { Modal } from '../../shared/ui/Modal';
import { CustomerSelector } from '../parties/CustomerSelector';
const channelName = { salon: 'Salón', mostrador: 'Mostrador', retiro: 'Retiro' };
const canEdit = (role) => role !== 'cocina';
const canAdmin = (role) => role === 'propietario' || role === 'encargado';
const validQuantity = (value) => /^\d+(?:[.,]\d{1,6})?$/.test(value.trim()) && Number(value.replace(',', '.')) > 0;
export function OrdersPage() {
    const commerce = useOutletContext();
    const { branchId = '' } = useParams();
    return _jsx(OrdersWorkspace, { commerce: commerce, branchId: branchId }, `${commerce.id}:${branchId}`);
}
function OrdersWorkspace({ commerce, branchId }) {
    const location = useLocation();
    const navigate = useNavigate();
    const load = useCallback((signal) => serviceApi.orders(commerce.id, branchId, signal), [commerce.id, branchId]);
    const tablesLoad = useCallback((signal) => serviceApi.tables(commerce.id, branchId, signal), [commerce.id, branchId]);
    const resource = useResource(load);
    const tables = useResource(tablesLoad);
    useBranchRefresh(commerce.id, branchId, resource.reload);
    const [creating, setCreating] = useState(false);
    const [error, setError] = useState('');
    const orders = [...(resource.data ?? [])].sort((a, b) => b.numero - a.numero);
    const [stateFilter, setStateFilter] = useState('todos');
    const [channelFilter, setChannelFilter] = useState('todos');
    const filteredOrders = orders.filter(order => (stateFilter === 'todos' || order.estado === stateFilter) && (channelFilter === 'todos' || order.canal === channelFilter));
    const tableName = new Map((tables.data ?? []).map(table => [table.id, table.numero]));
    return _jsxs("section", { className: "service-page", children: [_jsxs("div", { className: "page-heading", children: [_jsxs("div", { children: [_jsx("span", { className: "eyebrow", children: "OPERACI\u00D3N" }), _jsx("h1", { children: "Pedidos" }), _jsx("p", { className: "muted", children: "Pedidos de la sucursal. Filtr\u00E1 por estado y canal." })] }), canEdit(commerce.rol) && _jsx("button", { className: "button primary", onClick: () => { setError(''); setCreating(true); }, children: "Nuevo pedido" })] }), error && _jsx(ErrorNotice, { message: error }), resource.loading && _jsx(Loading, {}), resource.error && _jsx(ErrorNotice, { message: resource.error, retry: resource.reload }), resource.data && _jsxs(_Fragment, { children: [_jsxs("div", { className: "catalog-filters", role: "group", "aria-label": "Filtros de pedidos", children: [_jsxs("div", { children: [_jsx("label", { htmlFor: "orders-state-filter", children: "Estado" }), _jsxs("select", { id: "orders-state-filter", value: stateFilter, onChange: event => setStateFilter(event.target.value), children: [_jsx("option", { value: "todos", children: "Todos los estados" }), _jsx("option", { value: "abierto", children: "Abierto" }), _jsx("option", { value: "cerrado", children: "Cerrado" }), _jsx("option", { value: "cancelado", children: "Cancelado" })] })] }), _jsxs("div", { children: [_jsx("label", { htmlFor: "orders-channel-filter", children: "Canal" }), _jsxs("select", { id: "orders-channel-filter", value: channelFilter, onChange: event => setChannelFilter(event.target.value), children: [_jsx("option", { value: "todos", children: "Todos los canales" }), _jsx("option", { value: "salon", children: "Sal\u00F3n" }), _jsx("option", { value: "mostrador", children: "Mostrador" }), _jsx("option", { value: "retiro", children: "Retiro" })] })] })] }), filteredOrders.length ? _jsx("div", { className: "order-list", children: filteredOrders.map(order => _jsxs(Link, { className: "order-row panel", to: { pathname: `${location.pathname}/${order.id}`, search: location.search }, children: [_jsxs("div", { children: [_jsxs("span", { className: "eyebrow", children: ["PEDIDO ", order.numero] }), _jsxs("h2", { children: [channelName[order.canal] ?? order.canal, order.mesa_id ? ` · Mesa ${tableName.get(order.mesa_id) ?? '—'}` : ''] }), _jsxs("p", { className: "muted", children: [order.items.filter(item => item.estado === 'activo').length, " ", order.items.filter(item => item.estado === 'activo').length === 1 ? 'ítem activo' : 'ítems activos', " \u00B7 Versi\u00F3n ", order.version] })] }), _jsxs("div", { className: "order-row-total", children: [_jsx("span", { className: `badge ${order.estado === 'abierto' ? 'active' : 'inactive'}`, children: order.estado }), _jsx("strong", { children: formatMoney(commerce.moneda, order.total) })] })] }, order.id)) }) : _jsxs("div", { className: "empty-state", children: [_jsx("h2", { children: orders.length ? 'No hay pedidos con esos filtros' : 'No hay pedidos' }), _jsx("p", { children: orders.length ? 'Probá cambiar el estado o el canal.' : canEdit(commerce.rol) ? 'Creá un pedido de salón, mostrador o retiro.' : 'Los pedidos aparecerán cuando el equipo empiece a cargar consumos.' })] })] }), creating && _jsx(CreateOrder, { commerceId: commerce.id, branchId: branchId, tables: tables.data ?? [], onClose: () => setCreating(false), onSaved: order => { setCreating(false); navigate({ pathname: `${location.pathname}/${order.id}`, search: location.search }); } })] });
}
function CreateOrder({ commerceId, branchId, tables, onClose, onSaved }) {
    const [channel, setChannel] = useState('salon');
    const [busy, setBusy] = useState(false);
    const [uncertain, setUncertain] = useState(false);
    const [error, setError] = useState('');
    async function submit(event) {
        event.preventDefault();
        if (busy)
            return;
        const data = new FormData(event.currentTarget);
        const body = { canal: channel, mesa_id: channel === 'salon' ? String(data.get('mesa_id') ?? '') || null : null, nombre_contacto: String(data.get('nombre_contacto')).trim() || null, telefono_contacto: String(data.get('telefono_contacto')).trim() || null, observaciones: String(data.get('observaciones')).trim() || null };
        if (channel === 'salon' && !body.mesa_id) {
            setError('Elegí una mesa habilitada para el pedido de salón.');
            return;
        }
        setBusy(true);
        setError('');
        try {
            onSaved(await serviceApi.createOrder(commerceId, branchId, body));
        }
        catch (e) {
            setUncertain(e instanceof ApiError && (e.status === 0 || e.status >= 500));
            setError(errorMessage(e));
        }
        finally {
            setBusy(false);
        }
    }
    const freeTables = tables.filter(table => table.activo && table.estado_servicio === 'habilitada' && !table.ocupacion && !table.pedido_abierto && !table.pedido_abierto_id);
    return _jsx(Modal, { title: "Nuevo pedido", onClose: onClose, busy: busy, children: _jsxs("form", { onSubmit: submit, children: [error && _jsx(ErrorNotice, { message: error }), _jsxs("fieldset", { disabled: busy, children: [_jsx("label", { htmlFor: "order-channel", children: "Canal" }), _jsxs("select", { id: "order-channel", value: channel, onChange: event => setChannel(event.target.value), children: [_jsx("option", { value: "salon", children: "Sal\u00F3n" }), _jsx("option", { value: "mostrador", children: "Mostrador" }), _jsx("option", { value: "retiro", children: "Retiro" })] }), channel === 'salon' && _jsxs(_Fragment, { children: [_jsx("label", { htmlFor: "order-table", children: "Mesa" }), _jsxs("select", { id: "order-table", name: "mesa_id", required: true, defaultValue: "", children: [_jsx("option", { value: "", children: "Seleccion\u00E1 una mesa" }), freeTables.map(table => _jsxs("option", { value: table.id, children: ["Mesa ", table.numero, " \u00B7 ", table.capacidad, " personas"] }, table.id))] }), !freeTables.length && _jsx("p", { className: "field-hint", children: "No hay mesas habilitadas y libres." })] }), _jsxs("label", { htmlFor: "order-name", children: ["Nombre de contacto ", _jsx("span", { className: "optional", children: "(opcional)" })] }), _jsx("input", { id: "order-name", name: "nombre_contacto", maxLength: 120 }), _jsxs("label", { htmlFor: "order-phone", children: ["Tel\u00E9fono ", _jsx("span", { className: "optional", children: "(opcional)" })] }), _jsx("input", { id: "order-phone", name: "telefono_contacto", type: "tel", maxLength: 40 }), _jsxs("label", { htmlFor: "order-notes", children: ["Observaciones ", _jsx("span", { className: "optional", children: "(opcional)" })] }), _jsx("textarea", { id: "order-notes", name: "observaciones", maxLength: 1000 }), uncertain && _jsx("p", { className: "field-hint", children: "El servidor puede haber creado el pedido. Reintent\u00E1 con el mismo contenido para no duplicarlo." }), _jsxs("div", { className: "form-actions", children: [_jsx("button", { type: "button", className: "button secondary", onClick: onClose, children: "Cancelar" }), _jsx("button", { className: "button primary", type: "submit", children: busy ? 'Creando…' : uncertain ? 'Reintentar creación' : 'Crear pedido vacío' })] })] })] }) });
}
export function OrderDetailPage() {
    const commerce = useOutletContext();
    const { branchId = '', pedidoId = '' } = useParams();
    return _jsx(OrderDetail, { commerce: commerce, branchId: branchId, orderId: pedidoId }, `${commerce.id}:${branchId}:${pedidoId}`);
}
function OrderDetail({ commerce, branchId, orderId }) {
    const location = useLocation();
    const load = useCallback((signal) => serviceApi.order(commerce.id, branchId, orderId, signal), [commerce.id, branchId, orderId]);
    const catalogLoad = useCallback((signal) => catalogApi.load(commerce.id, branchId, signal), [commerce.id, branchId]);
    const resource = useResource(load);
    const catalog = useResource(catalogLoad);
    useBranchRefresh(commerce.id, branchId, resource.reload);
    const [order, setOrder] = useState();
    const current = order ?? resource.data;
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');
    const [conflict, setConflict] = useState(false);
    const [uncertain, setUncertain] = useState(false);
    const [cancelOpen, setCancelOpen] = useState(false);
    const [annul, setAnnul] = useState(null);
    const [variantId, setVariantId] = useState('');
    const [quantity, setQuantity] = useState('1');
    const [itemNotes, setItemNotes] = useState('');
    const [saving, setSaving] = useState(false);
    useEffect(() => { setOrder(undefined); }, [resource.data]);
    const canChange = canEdit(commerce.rol) && current?.estado === 'abierto';
    const canCancel = canAdmin(commerce.rol) && current?.estado === 'abierto';
    const availableVariants = useMemo(() => {
        const data = catalog.data;
        if (!data)
            return [];
        return data.productos.filter(product => product.activo && data.categorias.find(category => category.id === product.categoria_id)?.activo).flatMap(product => product.variantes.filter(variant => variant.activo && data.ofertas.some(offer => offer.variante_id === variant.id && offer.disponibilidad_efectiva)).map(variant => ({ id: variant.id, name: `${product.nombre} · ${variant.nombre}` })));
    }, [catalog.data]);
    const update = async (action, success) => {
        if (saving)
            return false;
        setSaving(true);
        setError('');
        setNotice('');
        setConflict(false);
        setUncertain(false);
        try {
            const result = await action();
            setOrder(result);
            setNotice(success);
            return true;
        }
        catch (e) {
            setConflict(e instanceof ApiError && e.status === 409);
            setUncertain(e instanceof ApiError && (e.status === 0 || e.status >= 500));
            setError(errorMessage(e));
            return false;
        }
        finally {
            setSaving(false);
        }
    };
    async function saveOrder(event) {
        event.preventDefault();
        if (!current)
            return;
        const data = new FormData(event.currentTarget);
        await update(() => serviceApi.updateOrder(commerce.id, branchId, orderId, { nombre_contacto: String(data.get('nombre_contacto')).trim() || null, telefono_contacto: String(data.get('telefono_contacto')).trim() || null, observaciones: String(data.get('observaciones')).trim() || null, version_esperada: current.version }), 'Datos del pedido guardados.');
    }
    async function addItem(event) {
        event.preventDefault();
        if (!current)
            return;
        if (!validQuantity(quantity)) {
            setError('Ingresá una cantidad mayor que cero, con hasta seis decimales.');
            return;
        }
        if (await update(() => serviceApi.addItem(commerce.id, branchId, orderId, { variante_id: variantId, cantidad: quantity.trim().replace(',', '.'), observaciones: itemNotes.trim() || null, version_esperada: current.version }), 'Ítem agregado al pedido.')) {
            setQuantity('1');
            setItemNotes('');
        }
    }
    if (resource.loading && !resource.data)
        return _jsx(Loading, { label: "Cargando pedido\u2026" });
    if (resource.error && !resource.data)
        return _jsx(ErrorNotice, { message: resource.error, retry: resource.reload });
    if (!current)
        return null;
    const activeItems = current.items.filter(item => item.estado === 'activo');
    const editItem = async (event, item) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const amount = String(data.get('cantidad'));
        if (!validQuantity(amount)) {
            setError('Ingresá una cantidad mayor que cero, con hasta seis decimales.');
            return;
        }
        await update(() => serviceApi.updateItem(commerce.id, branchId, orderId, item.id, { cantidad: amount.trim().replace(',', '.'), observaciones: String(data.get('observaciones')).trim() || null, version_esperada: current.version }), 'Ítem actualizado.');
    };
    return _jsxs("section", { className: "service-page order-detail", children: [_jsx(Link, { className: "context-link", to: { pathname: `/comercios/${commerce.id}/sucursales/${branchId}/pedidos`, search: location.search }, children: "Volver a pedidos" }), _jsxs("div", { className: "page-heading", children: [_jsxs("div", { children: [_jsxs("span", { className: "eyebrow", children: ["PEDIDO ", current.numero] }), _jsxs("h1", { children: [channelName[current.canal] ?? current.canal, current.mesa_id ? ' · Salón' : ''] }), _jsxs("p", { className: "muted", children: ["Estado: ", current.estado, " \u00B7 Versi\u00F3n ", current.version, current.mesa_id ? ` · Mesa ${current.mesa_id}` : ''] })] }), _jsxs("div", { className: "order-detail-total", children: [_jsx("span", { children: "Total del servidor" }), _jsx("strong", { children: formatUnitPrice(commerce.moneda, current.total) })] })] }), notice && _jsx("div", { className: "notice success", role: "status", children: notice }), error && !conflict && _jsx(ErrorNotice, { message: error }), conflict && _jsxs("div", { className: "notice error", role: "alert", children: [_jsx("p", { children: "El pedido cambi\u00F3 en el servidor. Conservamos tu borrador; recarg\u00E1 los datos para revisar la nueva versi\u00F3n antes de guardarlo otra vez." }), _jsx("button", { className: "button secondary", onClick: () => { setOrder(undefined); setConflict(false); setError(''); resource.reload(); }, children: "Recargar datos del servidor" })] }), uncertain && _jsx("p", { className: "field-hint", children: "La operaci\u00F3n puede haberse guardado. Reintent\u00E1 con el mismo contenido para reutilizar la clave y el cuerpo originales." }), _jsxs("section", { className: "panel order-meta", children: [_jsxs("div", { className: "panel-heading", children: [_jsx("h2", { children: "Datos del pedido" }), _jsxs("span", { className: "badge", children: [channelName[current.canal], current.mesa_id ? ` · Mesa ${current.mesa_id}` : ''] })] }), _jsxs("form", { onSubmit: saveOrder, children: [_jsxs("label", { htmlFor: "detail-contact", children: ["Nombre de contacto ", _jsx("span", { className: "optional", children: "(opcional)" })] }), _jsx("input", { id: "detail-contact", name: "nombre_contacto", defaultValue: current.nombre_contacto ?? '', maxLength: 120, disabled: !canChange || saving }), _jsxs("label", { htmlFor: "detail-phone", children: ["Tel\u00E9fono ", _jsx("span", { className: "optional", children: "(opcional)" })] }), _jsx("input", { id: "detail-phone", name: "telefono_contacto", type: "tel", defaultValue: current.telefono_contacto ?? '', maxLength: 40, disabled: !canChange || saving }), _jsxs("label", { htmlFor: "detail-notes", children: ["Observaciones ", _jsx("span", { className: "optional", children: "(opcional)" })] }), _jsx("textarea", { id: "detail-notes", name: "observaciones", defaultValue: current.observaciones ?? '', maxLength: 1000, disabled: !canChange || saving }), canChange && _jsx("button", { className: "button secondary", disabled: saving, type: "submit", children: "Guardar datos del pedido" })] })] }), canChange && _jsxs("section", { className: "panel customer-assignment-panel", children: [_jsx("h2", { children: "Cliente del pedido" }), _jsx(CustomerSelector, { commerceId: commerce.id, branchId: branchId, orderId: current.id, customerId: current.cliente_id ?? null, onAssigned: assignment => { setOrder(value => value ? { ...value, cliente_id: assignment.cliente_id, cliente_nombre_snapshot: assignment.cliente_nombre_snapshot, cliente_telefono_snapshot: assignment.cliente_telefono_snapshot, version: assignment.version } : value); resource.reload(); } })] }), canChange && _jsxs("section", { className: "panel add-order-item", children: [_jsx("h2", { children: "Agregar \u00EDtem" }), catalog.error && _jsx(ErrorNotice, { message: catalog.error, retry: catalog.reload }), catalog.loading && _jsx(Loading, { label: "Cargando cat\u00E1logo\u2026" }), catalog.data && (availableVariants.length ? _jsxs("form", { onSubmit: addItem, children: [_jsx("label", { htmlFor: "item-variant", children: "Producto y presentaci\u00F3n" }), _jsxs("select", { id: "item-variant", value: variantId, required: true, onChange: event => setVariantId(event.target.value), children: [_jsx("option", { value: "", children: "Eleg\u00ED una presentaci\u00F3n disponible" }), availableVariants.map(variant => _jsx("option", { value: variant.id, children: variant.name }, variant.id))] }), _jsxs("div", { className: "item-edit-fields", children: [_jsxs("div", { children: [_jsx("label", { htmlFor: "item-quantity", children: "Cantidad" }), _jsx("input", { id: "item-quantity", inputMode: "decimal", pattern: "[0-9]+([.,][0-9]{1,6})?", value: quantity, onChange: event => setQuantity(event.target.value), required: true })] }), _jsxs("div", { children: [_jsx("label", { htmlFor: "item-notes", children: "Observaciones" }), _jsx("input", { id: "item-notes", value: itemNotes, maxLength: 500, onChange: event => setItemNotes(event.target.value) })] })] }), _jsx("p", { className: "field-hint", children: "La cantidad se guarda como decimal, con hasta seis cifras decimales. El servidor fija el precio y el total." }), _jsx("button", { className: "button primary", disabled: saving || !variantId, children: "Agregar \u00EDtem" })] }) : _jsx("p", { className: "muted", children: "No hay presentaciones activas y disponibles en esta sucursal." }))] }), _jsxs("section", { className: "order-items", children: [_jsxs("div", { className: "panel-heading", children: [_jsx("h2", { children: "\u00CDtems" }), _jsxs("span", { className: "badge", children: [activeItems.length, " activos"] })] }), current.items.length ? current.items.map(item => _jsxs("article", { className: `panel order-item ${item.estado === 'anulado' ? 'item-annulled' : ''}`, children: [_jsxs("div", { className: "order-item-heading", children: [_jsxs("div", { children: [_jsx("h3", { children: item.nombre ?? item.descripcion_snapshot ?? `Variante ${item.variante_id}` }), _jsx("span", { className: "small muted", children: item.estado === 'anulado' ? 'Anulado' : item.estado_cocina ?? 'Activo' })] }), _jsx("strong", { children: item.importe ? formatUnitPrice(commerce.moneda, item.importe) : '' })] }), item.estado === 'activo' && canChange && (!item.estado_cocina || item.estado_cocina === 'sin_enviar') ? _jsxs("form", { className: "item-edit-fields", onSubmit: event => void editItem(event, item), children: [_jsxs("div", { children: [_jsx("label", { htmlFor: `quantity-${item.id}`, children: "Cantidad" }), _jsx("input", { id: `quantity-${item.id}`, name: "cantidad", inputMode: "decimal", pattern: "[0-9]+([.,][0-9]{1,6})?", defaultValue: formatQuantity(item.cantidad), required: true })] }), _jsxs("div", { children: [_jsx("label", { htmlFor: `notes-${item.id}`, children: "Observaciones" }), _jsx("input", { id: `notes-${item.id}`, name: "observaciones", defaultValue: item.observaciones ?? '', maxLength: 500 })] }), _jsx("button", { className: "button secondary", disabled: saving, children: "Guardar \u00EDtem" })] }) : _jsxs("p", { className: "muted", children: ["Cantidad: ", formatQuantity(item.cantidad), item.observaciones ? ` · ${item.observaciones}` : '', item.estado_cocina && item.estado_cocina !== 'sin_enviar' ? ' · Ya enviado a cocina; para cambiarlo, anulalo y agregá una nueva línea.' : ''] }), item.estado === 'activo' && canCancel && _jsx("button", { className: "button secondary", onClick: () => setAnnul(item), children: "Anular \u00EDtem" })] }, item.id)) : _jsxs("div", { className: "empty-state", children: [_jsx("h2", { children: "Pedido vac\u00EDo" }), _jsx("p", { children: "Agreg\u00E1 la primera l\u00EDnea cuando el cliente confirme su consumo." })] })] }), canCancel && _jsx("button", { className: "button danger", onClick: () => setCancelOpen(true), children: "Cancelar pedido" }), cancelOpen && _jsx(ReasonDialog, { title: "Cancelar pedido", prompt: "Motivo de cancelaci\u00F3n", onClose: () => setCancelOpen(false), onSubmit: async (motivo) => { if (await update(() => serviceApi.cancelOrder(commerce.id, branchId, orderId, { motivo, version_esperada: current.version }), 'Pedido cancelado.'))
                    setCancelOpen(false); } }), annul && _jsx(ReasonDialog, { title: "Anular \u00EDtem", prompt: "Motivo de anulaci\u00F3n", onClose: () => setAnnul(null), onSubmit: async (motivo) => { if (await update(() => serviceApi.annulItem(commerce.id, branchId, orderId, annul.id, { motivo, version_esperada: current.version }), 'Ítem anulado.'))
                    setAnnul(null); } })] });
}
function ReasonDialog({ title, prompt, onClose, onSubmit }) {
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    return _jsx(Modal, { title: title, onClose: onClose, busy: busy, children: _jsxs("form", { onSubmit: async (event) => { event.preventDefault(); setBusy(true); try {
                await onSubmit(reason.trim());
            }
            finally {
                setBusy(false);
            } }, children: [_jsx("label", { htmlFor: "reason", children: prompt }), _jsx("textarea", { id: "reason", required: true, minLength: 3, maxLength: 500, value: reason, onChange: event => setReason(event.target.value), autoFocus: true }), _jsxs("div", { className: "form-actions", children: [_jsx("button", { className: "button secondary", type: "button", onClick: onClose, children: "Volver" }), _jsx("button", { className: "button danger", type: "submit", disabled: busy || reason.trim().length < 3, children: title })] })] }) });
}
