import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { serviceApi } from './api';
import { useResource } from '../../shared/hooks/useResource';
import { formatQuantity } from '../../shared/quantity';
import { useBranchRefresh } from './useBranchRefresh';
import { ApiError, errorMessage } from '../../shared/api/client';
import { ErrorNotice, Loading } from '../../shared/ui/Feedback';
const label = { sin_enviar: 'Sin enviar', pendiente: 'Pendiente', en_preparacion: 'En preparación', listo: 'Listo', entregado: 'Entregado', cancelado: 'Anulado' };
const canHandoff = (role) => role === 'propietario' || role === 'encargado' || role === 'mozo';
const elapsed = (createdAt, now) => {
    const minutes = Math.max(0, Math.floor((now - new Date(createdAt).getTime()) / 60_000));
    return minutes < 60 ? `hace ${minutes} min` : `hace ${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};
export function KitchenPage() {
    const commerce = useOutletContext();
    const { branchId = '' } = useParams();
    return _jsx(KitchenWorkspace, { commerce: commerce, branchId: branchId }, `${commerce.id}:${branchId}`);
}
function KitchenWorkspace({ commerce, branchId }) {
    const [sectorId, setSectorId] = useState('');
    const load = useCallback((signal) => serviceApi.kitchenTickets(commerce.id, branchId, signal, sectorId || undefined), [commerce.id, branchId, sectorId]);
    const sectorsLoad = useCallback((signal) => serviceApi.kitchenSectors(commerce.id, branchId, signal), [commerce.id, branchId]);
    const resource = useResource(load);
    const sectors = useResource(sectorsLoad);
    useBranchRefresh(commerce.id, branchId, resource.reload);
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(timer); }, []);
    const role = commerce.rol;
    // The API returns only commands with an item still to prepare or hand off, oldest first.
    const tickets = resource.data ?? [];
    async function transition(ticketId, itemId, state, version) {
        if (busy)
            return;
        setBusy(itemId);
        setError('');
        setNotice('');
        try {
            await serviceApi.updateKitchenItem(commerce.id, branchId, ticketId, itemId, { estado_cocina: state, version_esperada: version });
            setNotice(`Ítem actualizado: ${label[state].toLocaleLowerCase('es')}.`);
            resource.reload();
        }
        catch (reason) {
            setError(reason instanceof ApiError && reason.status === 409 ? 'La comanda cambió en otra pantalla. Actualizamos el estado para que puedas continuar.' : errorMessage(reason));
            resource.reload();
        }
        finally {
            setBusy('');
        }
    }
    return _jsxs("section", { className: "service-page kitchen-page", children: [_jsxs("div", { className: "page-heading", children: [_jsxs("div", { children: [_jsx("span", { className: "eyebrow", children: "OPERACI\u00D3N \u00B7 PREPARACI\u00D3N" }), _jsx("h1", { children: "Cocina" }), _jsx("p", { className: "muted", children: "Comandas confirmadas de la sucursal, ordenadas por hora." })] }), _jsxs("div", { className: "kitchen-toolbar", children: [_jsx("label", { htmlFor: "kitchen-sector-filter", children: "Sector" }), _jsxs("select", { id: "kitchen-sector-filter", value: sectorId, onChange: event => setSectorId(event.target.value), children: [_jsx("option", { value: "", children: "Todos" }), (sectors.data?.sectores ?? []).filter(sector => sector.activo).map(sector => _jsx("option", { value: sector.id, children: sector.nombre }, sector.id))] }), _jsx("button", { className: "button secondary", onClick: resource.reload, children: "Actualizar" })] })] }), sectors.error && _jsx(ErrorNotice, { message: sectors.error, retry: sectors.reload }), notice && _jsx("div", { className: "notice success", role: "status", children: notice }), error && _jsx(ErrorNotice, { message: error, retry: resource.reload }), resource.loading && _jsx(Loading, { label: "Cargando comandas\u2026" }), resource.error && _jsx(ErrorNotice, { message: resource.error, retry: resource.reload }), resource.data && (tickets.length ? _jsx("div", { className: "kitchen-ticket-list", children: tickets.map(ticket => _jsxs("article", { className: "panel kitchen-ticket", children: [_jsxs("div", { className: "kitchen-ticket-header", children: [_jsxs("div", { children: [_jsxs("span", { className: "eyebrow", children: ["COMANDA ", ticket.numero] }), _jsx("h2", { children: ticket.canal === 'salon' ? `Mesa ${ticket.mesa_numero ?? '—'}` : ticket.canal === 'retiro' ? 'Retiro' : 'Mostrador' }), _jsxs("p", { className: "small muted", children: ["Pedido ", ticket.pedido_numero, " \u00B7 ", new Date(ticket.creada_en).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }), " \u00B7 ", elapsed(ticket.creada_en, now)] })] }), _jsxs("span", { className: "badge", children: [ticket.items.filter(item => item.estado_cocina === 'listo' || item.estado_cocina === 'entregado').length, "/", ticket.items.length, " listos"] })] }), _jsx("ul", { className: "kitchen-items", children: ticket.items.filter(item => item.estado === 'activo' && item.estado_cocina !== 'entregado' && item.estado_cocina !== 'cancelado').map(item => {
                                const state = item.estado_cocina ?? 'pendiente';
                                const next = state === 'pendiente' || state === 'sin_enviar' ? 'en_preparacion' : state === 'en_preparacion' ? 'listo' : state === 'listo' && canHandoff(role) ? 'entregado' : null;
                                return _jsxs("li", { className: `kitchen-item kitchen-${state}`, children: [_jsxs("div", { children: [_jsxs("strong", { children: [formatQuantity(item.cantidad), " \u00D7 ", item.descripcion_snapshot ?? item.nombre ?? 'Producto'] }), _jsxs("span", { className: "kitchen-item-state", children: [label[state], item.sector_nombre_snapshot ? ` · ${item.sector_nombre_snapshot}` : ''] }), item.modificadores?.length ? _jsx("p", { className: "small", children: item.modificadores.map(modifier => modifier.nombre_snapshot).join(' · ') }) : null, item.componentes_combo_snapshot?.length ? _jsxs("p", { className: "small", children: ["Incluye: ", item.componentes_combo_snapshot.map(component => `${formatQuantity(component.cantidad)} × ${component.nombre_snapshot}`).join(' · ')] }) : null, item.observaciones && _jsx("p", { className: "field-hint", children: item.observaciones })] }), next && _jsx("button", { className: `button ${next === 'entregado' ? 'secondary' : 'primary'}`, disabled: Boolean(busy), onClick: () => void transition(ticket.id, item.id, next, ticket.version_pedido), children: busy === item.id ? 'Guardando…' : next === 'en_preparacion' ? 'Iniciar preparación' : next === 'listo' ? 'Marcar listo' : 'Marcar entregado' })] }, item.id);
                            }) })] }, ticket.id)) }) : _jsxs("div", { className: "empty-state", children: [_jsx("h2", { children: "No hay comandas pendientes" }), _jsx("p", { children: "Las rondas confirmadas aparecer\u00E1n aqu\u00ED cuando el sal\u00F3n env\u00EDe nuevos pedidos." })] }))] });
}
