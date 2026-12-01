import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useState } from 'react';
import { Link, useLocation, useOutletContext, useParams } from 'react-router-dom';
import { serviceApi } from './api';
import { useResource } from '../../shared/hooks/useResource';
import { useBranchRefresh } from './useBranchRefresh';
import { ErrorNotice, Loading } from '../../shared/ui/Feedback';
import { formatMoney } from '../../shared/money';
const states = { abierta: 'Abierta', cerrada: 'Cerrada', cancelada: 'Cancelada' };
const channels = { salon: 'Salón', mostrador: 'Mostrador', retiro: 'Retiro' };
const PAGE_SIZE = 25;
export function SalesPage() {
    const commerce = useOutletContext();
    const { branchId = '' } = useParams();
    const location = useLocation();
    const [q, setQ] = useState('');
    const [state, setState] = useState('');
    const [channel, setChannel] = useState('');
    const [from, setFrom] = useState('');
    const [to, setTo] = useState('');
    const [page, setPage] = useState(1);
    const filters = { q: q.trim(), estado: state, canal: channel, desde: from, hasta: to, page, page_size: PAGE_SIZE };
    const load = useCallback((signal) => serviceApi.financialSales(commerce.id, branchId, filters, signal), [commerce.id, branchId, q, state, channel, from, to, page]);
    const resource = useResource(load);
    useBranchRefresh(commerce.id, branchId, resource.reload);
    const pages = Math.max(1, Math.ceil((resource.data?.total ?? 0) / PAGE_SIZE));
    return _jsxs("section", { className: "service-page financial-page", children: [_jsx("div", { className: "page-heading", children: _jsxs("div", { children: [_jsx("span", { className: "eyebrow", children: "VENTAS Y CAJA" }), _jsx("h1", { children: "Ventas" }), _jsx("p", { className: "muted", children: "Todas las atenciones de sal\u00F3n, mostrador y retiro." })] }) }), _jsxs("div", { className: "financial-filters", children: [_jsxs("div", { children: [_jsx("label", { htmlFor: "sales-search", children: "Buscar venta" }), _jsx("input", { id: "sales-search", type: "search", value: q, onChange: event => { setQ(event.target.value); setPage(1); }, placeholder: "N\u00FAmero, cliente o referencia" })] }), _jsxs("div", { children: [_jsx("label", { htmlFor: "sales-state", children: "Estado" }), _jsxs("select", { id: "sales-state", value: state, onChange: event => { setState(event.target.value); setPage(1); }, children: [_jsx("option", { value: "", children: "Todos" }), _jsx("option", { value: "abierto", children: "Abierta" }), _jsx("option", { value: "cerrado", children: "Cerrada" }), _jsx("option", { value: "cancelado", children: "Cancelada" })] })] }), _jsxs("div", { children: [_jsx("label", { htmlFor: "sales-channel", children: "Canal" }), _jsxs("select", { id: "sales-channel", value: channel, onChange: event => { setChannel(event.target.value); setPage(1); }, children: [_jsx("option", { value: "", children: "Todos" }), _jsx("option", { value: "salon", children: "Sal\u00F3n" }), _jsx("option", { value: "mostrador", children: "Mostrador" }), _jsx("option", { value: "retiro", children: "Retiro" })] })] }), _jsxs("div", { children: [_jsx("label", { htmlFor: "sales-from", children: "Desde" }), _jsx("input", { id: "sales-from", type: "date", value: from, onChange: event => { setFrom(event.target.value); setPage(1); } })] }), _jsxs("div", { children: [_jsx("label", { htmlFor: "sales-to", children: "Hasta" }), _jsx("input", { id: "sales-to", type: "date", value: to, onChange: event => { setTo(event.target.value); setPage(1); } })] })] }), resource.loading && _jsx(Loading, { label: "Cargando ventas\u2026" }), resource.error && _jsx(ErrorNotice, { message: resource.error, retry: resource.reload }), resource.data && _jsx(SalesTable, { rows: resource.data.items, commerceId: commerce.id, branchId: branchId, currency: commerce.moneda, search: location.search }), resource.data && _jsxs("div", { className: "financial-pagination", children: [_jsxs("span", { children: [resource.data.total, " resultados \u00B7 P\u00E1gina ", page, " de ", pages] }), _jsxs("div", { children: [_jsx("button", { className: "button secondary", disabled: page <= 1 || resource.loading, onClick: () => setPage(value => Math.max(1, value - 1)), children: "Anterior" }), _jsx("button", { className: "button secondary", disabled: page >= pages || resource.loading, onClick: () => setPage(value => Math.min(pages, value + 1)), children: "Siguiente" })] })] })] });
}
function SalesTable({ rows, commerceId, branchId, currency, search }) {
    if (!rows.length)
        return _jsxs("div", { className: "empty-state", children: [_jsx("h2", { children: "No hay ventas con esos filtros" }), _jsx("p", { children: "Prob\u00E1 cambiar el per\u00EDodo o el estado." })] });
    return _jsx("div", { className: "financial-table-wrap", children: _jsxs("table", { className: "financial-table", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Venta" }), _jsx("th", { children: "Canal" }), _jsx("th", { children: "Estado" }), _jsx("th", { children: "Abierta" }), _jsx("th", { children: "Cerrada" }), _jsx("th", { children: "Total" }), _jsx("th", { children: "Cobrado" }), _jsx("th", { children: "Saldo" })] }) }), _jsx("tbody", { children: rows.map(sale => _jsxs("tr", { children: [_jsx("td", { children: _jsx(Link, { to: { pathname: `/comercios/${commerceId}/sucursales/${branchId}/ventas/${sale.id}`, search }, children: _jsxs("strong", { children: ["#", sale.numero] }) }) }), _jsx("td", { children: channels[sale.canal] ?? sale.canal }), _jsx("td", { children: states[sale.estado_atencion] ?? sale.estado_atencion }), _jsx("td", { children: dateTime(sale.abierta_en) }), _jsx("td", { children: sale.cerrada_en ? dateTime(sale.cerrada_en) : '—' }), _jsx("td", { children: formatMoney(currency, sale.total_confirmado) }), _jsx("td", { children: formatMoney(currency, sale.cobrado) }), _jsx("td", { children: formatMoney(currency, sale.saldo) })] }, sale.id)) })] }) });
}
function dateTime(value) { const date = new Date(value); return Number.isNaN(date.valueOf()) ? value : date.toLocaleString('es-AR'); }
