import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useState } from 'react';
import { Link, useLocation, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { serviceApi } from './api';
import { useResource } from '../../shared/hooks/useResource';
import { useBranchRefresh } from './useBranchRefresh';
import { ErrorNotice, Loading } from '../../shared/ui/Feedback';
import { formatMoney } from '../../shared/money';
import { paymentMethodLabel } from './PaymentMethods';
const canCharge = (role) => role === 'propietario' || role === 'encargado' || role === 'cajero';
const channelLabel = { salon: 'Salón', mostrador: 'Mostrador', retiro: 'Retiro' };
const PAGE_SIZE = 25;
export function CollectionsPage() {
    const commerce = useOutletContext();
    const { branchId = '' } = useParams();
    const location = useLocation();
    const [searchParams, setSearchParams] = useSearchParams();
    const history = searchParams.get('vista') === 'historial';
    const [q, setQ] = useState('');
    const [channel, setChannel] = useState('');
    const [method, setMethod] = useState('');
    const [from, setFrom] = useState('');
    const [to, setTo] = useState('');
    const [page, setPage] = useState(1);
    const methodsLoad = useCallback((signal) => serviceApi.paymentMethods(commerce.id, signal), [commerce.id]);
    const methods = useResource(methodsLoad);
    const filters = history
        ? { q: q.trim(), canal: channel, medio_id: method, desde: from, hasta: to, page, page_size: PAGE_SIZE }
        : { q: q.trim(), estado: 'abierto', canal: channel, desde: from, hasta: to, page, page_size: PAGE_SIZE };
    const load = useCallback((signal) => history
        ? serviceApi.financialPayments(commerce.id, branchId, filters, signal)
        : serviceApi.financialSales(commerce.id, branchId, filters, signal), [commerce.id, branchId, history, q, channel, method, from, to, page]);
    const resource = useResource(load);
    useBranchRefresh(commerce.id, branchId, resource.reload);
    useBranchRefresh(commerce.id, branchId, methods.reload);
    const setView = (next) => { setSearchParams(next ? { vista: 'historial' } : {}); setPage(1); };
    const updateFilter = (setter) => (value) => { setter(value); setPage(1); };
    const totalPages = Math.max(1, Math.ceil((resource.data?.total ?? 0) / PAGE_SIZE));
    if (!canCharge(commerce.rol))
        return _jsx("section", { className: "service-page", children: _jsx("div", { className: "page-heading", children: _jsxs("div", { children: [_jsx("span", { className: "eyebrow", children: "VENTAS Y CAJA" }), _jsx("h1", { children: "Cobros" }), _jsx("p", { className: "muted", children: "El cobro est\u00E1 disponible para propietario, encargado y cajero." })] }) }) });
    return _jsxs("section", { className: "service-page financial-page", children: [_jsxs("div", { className: "page-heading", children: [_jsxs("div", { children: [_jsx("span", { className: "eyebrow", children: "VENTAS Y CAJA" }), _jsx("h1", { children: "Cobros" }), _jsx("p", { className: "muted", children: "Consult\u00E1 pagos y saldos de todos los canales." })] }), _jsx(Link, { className: "button secondary", to: { pathname: `/comercios/${commerce.id}/sucursales/${branchId}/caja`, search: location.search }, children: "Ver caja" })] }), _jsxs("div", { className: "financial-tabs", role: "tablist", "aria-label": "Cobros", children: [_jsx("button", { role: "tab", "aria-selected": !history, className: !history ? 'active' : '', onClick: () => setView(false), children: "Pendientes" }), _jsx("button", { role: "tab", "aria-selected": history, className: history ? 'active' : '', onClick: () => setView(true), children: "Historial" })] }), _jsxs("div", { className: "financial-filters", children: [_jsxs("div", { children: [_jsx("label", { htmlFor: "collections-search", children: "Buscar" }), _jsx("input", { id: "collections-search", type: "search", value: q, onChange: event => updateFilter(setQ)(event.target.value), placeholder: "N\u00FAmero, cliente o referencia" })] }), _jsxs("div", { children: [_jsx("label", { htmlFor: "collections-channel", children: "Canal" }), _jsxs("select", { id: "collections-channel", value: channel, onChange: event => updateFilter(setChannel)(event.target.value), children: [_jsx("option", { value: "", children: "Todos" }), _jsx("option", { value: "salon", children: "Sal\u00F3n" }), _jsx("option", { value: "mostrador", children: "Mostrador" }), _jsx("option", { value: "retiro", children: "Retiro" })] })] }), history && _jsxs("div", { children: [_jsx("label", { htmlFor: "collections-method", children: "Medio de pago" }), _jsxs("select", { id: "collections-method", value: method, onChange: event => updateFilter(setMethod)(event.target.value), children: [_jsx("option", { value: "", children: "Todos" }), (methods.data?.medios ?? []).map(paymentMethod => _jsxs("option", { value: paymentMethod.id, children: [paymentMethod.nombre, !paymentMethod.activo ? ' (inactivo)' : ''] }, paymentMethod.id))] })] }), history && methods.error && _jsx(ErrorNotice, { message: methods.error, retry: methods.reload }), _jsxs("div", { children: [_jsx("label", { htmlFor: "collections-from", children: "Desde" }), _jsx("input", { id: "collections-from", type: "date", value: from, onChange: event => updateFilter(setFrom)(event.target.value) })] }), _jsxs("div", { children: [_jsx("label", { htmlFor: "collections-to", children: "Hasta" }), _jsx("input", { id: "collections-to", type: "date", value: to, onChange: event => updateFilter(setTo)(event.target.value) })] })] }), resource.loading && _jsx(Loading, { label: history ? 'Cargando historial de pagos…' : 'Cargando cobros pendientes…' }), resource.error && _jsx(ErrorNotice, { message: resource.error, retry: resource.reload }), resource.data && (history ? _jsx(PaymentRows, { rows: resource.data.items, commerceId: commerce.id, branchId: branchId, currency: commerce.moneda, search: location.search }) : _jsx(PendingRows, { rows: resource.data.items, commerceId: commerce.id, branchId: branchId, currency: commerce.moneda, search: location.search })), resource.data && _jsxs("div", { className: "financial-pagination", children: [_jsxs("span", { children: [resource.data.total, " resultados \u00B7 P\u00E1gina ", page, " de ", totalPages] }), _jsxs("div", { children: [_jsx("button", { className: "button secondary", disabled: page <= 1 || resource.loading, onClick: () => setPage(value => Math.max(1, value - 1)), children: "Anterior" }), _jsx("button", { className: "button secondary", disabled: page >= totalPages || resource.loading, onClick: () => setPage(value => Math.min(totalPages, value + 1)), children: "Siguiente" })] })] })] });
}
function PendingRows({ rows, commerceId, branchId, currency, search }) {
    if (!rows.length)
        return _jsxs("div", { className: "empty-state", children: [_jsx("h2", { children: "No hay cobros pendientes" }), _jsx("p", { children: "Las ventas abiertas aparecer\u00E1n ac\u00E1." })] });
    return _jsx("div", { className: "financial-table-wrap", children: _jsxs("table", { className: "financial-table", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Venta" }), _jsx("th", { children: "Canal" }), _jsx("th", { children: "Estado" }), _jsx("th", { children: "Abierta" }), _jsx("th", { children: "Total" }), _jsx("th", { children: "Cobrado" }), _jsx("th", { children: "Saldo" })] }) }), _jsx("tbody", { children: rows.map(sale => _jsxs("tr", { children: [_jsx("td", { children: _jsx(Link, { to: { pathname: `/comercios/${commerceId}/sucursales/${branchId}/ventas/${sale.id}`, search }, children: _jsxs("strong", { children: ["#", sale.numero] }) }) }), _jsx("td", { children: channelLabel[sale.canal] ?? sale.canal }), _jsx("td", { children: sale.estado_atencion }), _jsx("td", { children: dateTime(sale.abierta_en) }), _jsx("td", { children: formatMoney(currency, sale.total_confirmado) }), _jsx("td", { children: formatMoney(currency, sale.cobrado) }), _jsx("td", { children: _jsx("strong", { children: formatMoney(currency, sale.saldo) }) })] }, sale.id)) })] }) });
}
function PaymentRows({ rows, commerceId, branchId, currency, search }) {
    if (!rows.length)
        return _jsxs("div", { className: "empty-state", children: [_jsx("h2", { children: "No hay pagos en este per\u00EDodo" }), _jsx("p", { children: "Prob\u00E1 cambiar las fechas o los filtros." })] });
    return _jsx("div", { className: "financial-table-wrap", children: _jsxs("table", { className: "financial-table", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Fecha" }), _jsx("th", { children: "Pago" }), _jsx("th", { children: "Venta" }), _jsx("th", { children: "Medio" }), _jsx("th", { children: "Estado" }), _jsx("th", { children: "Responsable" }), _jsx("th", { children: "Caja" }), _jsx("th", { children: "Importe" })] }) }), _jsx("tbody", { children: rows.map(payment => _jsxs("tr", { children: [_jsx("td", { children: dateTime(payment.fecha) }), _jsx("td", { children: _jsx(Link, { to: { pathname: `/comercios/${commerceId}/sucursales/${branchId}/pagos/${payment.id}`, search }, children: _jsx("strong", { children: payment.id.slice(0, 8) }) }) }), _jsx("td", { children: _jsxs(Link, { to: { pathname: `/comercios/${commerceId}/sucursales/${branchId}/ventas/${payment.pedido_id}`, search }, children: ["#", payment.pedido_numero, payment.nombre_contacto ? ` · ${payment.nombre_contacto}` : ''] }) }), _jsx("td", { children: paymentMethodLabel(payment.medio_nombre_snapshot) }), _jsx("td", { children: payment.estado }), _jsx("td", { children: payment.responsable_nombre ?? '—' }), _jsx("td", { children: payment.caja_nombre }), _jsx("td", { children: _jsx("strong", { children: formatMoney(currency, payment.importe) }) })] }, payment.id)) })] }) });
}
function dateTime(value) { const date = new Date(value); return Number.isNaN(date.valueOf()) ? value : date.toLocaleString('es-AR'); }
