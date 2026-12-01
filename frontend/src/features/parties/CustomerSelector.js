import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useState } from 'react';
import { errorMessage } from '../../shared/api/client';
import { ErrorNotice, Loading } from '../../shared/ui/Feedback';
import { partiesApi } from '../inventory/api';
import { useCursorList } from '../inventory/useCursorList';
import './customer-selector.css';
export function CustomerSelector({ commerceId, branchId, orderId, customerId, onAssigned }) {
    const [search, setSearch] = useState('');
    const [selection, setSelection] = useState(customerId ?? '');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const load = useCallback((cursor, signal) => partiesApi.customers(commerceId, branchId, search, cursor, signal), [commerceId, branchId, search]);
    const customers = useCursorList(load);
    useEffect(() => setSelection(customerId ?? ''), [customerId]);
    const current = customers.data?.items.find(item => item.id === customerId);
    async function submit(event) {
        event.preventDefault();
        if (busy || selection === (customerId ?? ''))
            return;
        setBusy(true);
        setError('');
        try {
            const result = await partiesApi.linkOrderCustomer(commerceId, branchId, orderId, selection || null);
            onAssigned(result);
        }
        catch (failure) {
            setError(errorMessage(failure));
        }
        finally {
            setBusy(false);
        }
    }
    return _jsxs("form", { className: "customer-selector", onSubmit: submit, "aria-label": "Asignar cliente al pedido", children: [_jsxs("label", { children: ["Cliente del pedido", _jsx("input", { value: search, onChange: event => setSearch(event.target.value), placeholder: "Buscar cliente por nombre o tel\u00E9fono", autoComplete: "off" })] }), customers.loading && !customers.data && _jsx(Loading, { label: "Buscando clientes\u2026" }), customers.error && _jsx(ErrorNotice, { message: customers.error, retry: customers.reload }), customers.data && _jsxs(_Fragment, { children: [_jsxs("select", { "aria-label": "Seleccionar cliente", value: selection, onChange: event => setSelection(event.target.value), disabled: busy, children: [_jsx("option", { value: "", children: "Sin cliente asociado" }), customerId && !customers.data.items.some(item => item.id === customerId) && _jsx("option", { value: customerId, children: current?.nombre ?? 'Cliente asignado' }), customers.data.items.map((customer) => _jsxs("option", { value: customer.id, children: [customer.nombre, customer.telefono ? ` · ${customer.telefono}` : '', !customer.activo ? ' · Inactivo' : ''] }, customer.id))] }), customers.data.siguiente_cursor && _jsx("button", { type: "button", className: "customer-selector-more", disabled: customers.loadingMore, onClick: () => void customers.loadMore(), children: customers.loadingMore ? 'Cargando…' : 'Cargar más clientes' }), _jsxs("div", { className: "customer-selector-actions", children: [_jsx("span", { children: customerId ? `Asignado: ${current?.nombre ?? 'cliente actual'}` : 'La asignación guarda una copia de nombre y teléfono.' }), _jsx("button", { className: "customer-selector-button", disabled: busy || selection === (customerId ?? ''), children: busy ? 'Guardando…' : 'Guardar cliente' })] })] }), error && _jsx(ErrorNotice, { message: error })] });
}
