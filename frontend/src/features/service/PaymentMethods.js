import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
import { errorMessage } from '../../shared/api/client';
import { ErrorNotice } from '../../shared/ui/Feedback';
import { serviceApi } from './api';
// Payments and cash movements carry the medium name as it was when recorded.
export const paymentMethodLabel = (snapshot) => snapshot?.trim() || 'Medio de pago';
export const paymentMethodIsCash = (methods, id) => methods.some(method => method.id === id && method.clase === 'efectivo');
export function PaymentMethodSelect({ id, value, methods, onChange, disabled }) {
    const active = methods.filter(method => method.activo);
    return _jsxs(_Fragment, { children: [_jsx("label", { htmlFor: id, children: "Medio" }), _jsxs("select", { id: id, value: value, onChange: event => onChange(event.target.value), disabled: disabled || !active.length, required: true, children: [_jsx("option", { value: "", children: "Seleccion\u00E1 un medio" }), active.map(method => _jsxs("option", { value: method.id, children: [method.nombre, method.clase === 'efectivo' ? ' · Efectivo' : ''] }, method.id))] }), !active.length && _jsx("span", { className: "field-hint", children: "No hay medios de pago activos disponibles." })] });
}
export function PaymentMethodAdmin({ commerceId, methods, onSaved }) {
    const [name, setName] = useState('');
    const [className, setClassName] = useState('otro');
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    async function create(event) {
        event.preventDefault();
        if (busy || !name.trim())
            return;
        setBusy('new');
        setError('');
        setNotice('');
        try {
            await serviceApi.createPaymentMethod(commerceId, { nombre: name.trim(), clase: className });
            setName('');
            setNotice('Medio de pago creado.');
            onSaved();
        }
        catch (cause) {
            setError(errorMessage(cause));
        }
        finally {
            setBusy('');
        }
    }
    async function update(method, form) {
        const data = new FormData(form);
        setBusy(method.id);
        setError('');
        setNotice('');
        try {
            const nombre = String(data.get('nombre')).trim();
            const activo = data.get('activo') === 'on';
            if (!activo && method.activo) {
                const current = nombre !== method.nombre ? await serviceApi.updatePaymentMethod(commerceId, method.id, { version_esperada: method.version, nombre }) : method;
                await serviceApi.deactivatePaymentMethod(commerceId, method.id, { version_esperada: current.version });
            }
            else if (nombre !== method.nombre)
                await serviceApi.updatePaymentMethod(commerceId, method.id, { version_esperada: method.version, nombre });
            setNotice('Medio de pago actualizado.');
            onSaved();
        }
        catch (cause) {
            setError(errorMessage(cause));
        }
        finally {
            setBusy('');
        }
    }
    return _jsxs("section", { className: "financial-section payment-method-admin", children: [_jsx("div", { className: "page-heading", children: _jsxs("div", { children: [_jsx("h2", { children: "Medios de pago" }), _jsx("p", { className: "muted", children: "Los nombres y la clase quedan guardados en cada movimiento y pago hist\u00F3rico." })] }) }), notice && _jsx("div", { className: "notice success", role: "status", children: notice }), error && _jsx(ErrorNotice, { message: error }), _jsxs("form", { className: "panel kitchen-sector-create", onSubmit: create, children: [_jsxs("div", { children: [_jsx("label", { htmlFor: "payment-method-name", children: "Nombre" }), _jsx("input", { id: "payment-method-name", value: name, onChange: event => setName(event.target.value), maxLength: 80, required: true })] }), _jsxs("div", { children: [_jsx("label", { htmlFor: "payment-method-class", children: "Clase" }), _jsxs("select", { id: "payment-method-class", value: className, onChange: event => setClassName(event.target.value), children: [_jsx("option", { value: "otro", children: "Otro \u00B7 sin efectivo recibido" }), _jsx("option", { value: "efectivo", children: "Efectivo \u00B7 con efectivo recibido y vuelto" })] })] }), _jsx("button", { className: "button primary", disabled: busy === 'new' || !name.trim(), children: busy === 'new' ? 'Guardando…' : 'Agregar medio' })] }), _jsx("div", { className: "catalog-grid", children: methods.map(method => {
                    const editable = method.editable ?? !method.integrado;
                    return editable
                        ? _jsxs("form", { className: "panel kitchen-sector-card", onSubmit: event => { event.preventDefault(); void update(method, event.currentTarget); }, children: [_jsxs("div", { children: [_jsx("label", { htmlFor: `payment-name-${method.id}`, children: "Nombre" }), _jsx("input", { id: `payment-name-${method.id}`, name: "nombre", defaultValue: method.nombre, maxLength: 80, required: true })] }), _jsxs("p", { className: "small muted", children: ["Clase ", method.clase] }), _jsxs("label", { className: "check-field", children: [_jsx("input", { type: "checkbox", name: "activo", defaultChecked: method.activo }), "Activo en nuevos cobros"] }), _jsx("button", { className: "button secondary", disabled: Boolean(busy), children: busy === method.id ? 'Guardando…' : 'Guardar' })] }, method.id)
                        : _jsxs("article", { className: "panel kitchen-sector-card", children: [_jsx("h3", { children: method.nombre }), _jsxs("p", { className: "small muted", children: ["Clase ", method.clase, " \u00B7 ", method.activo ? 'Activo' : 'Inactivo'] }), _jsx("p", { className: "small muted", children: "Medio integrado en AppResto" })] }, method.id);
                }) })] });
}
