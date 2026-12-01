import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useOutletContext, useParams } from 'react-router-dom';
import { serviceApi } from './api';
import { useResource } from '../../shared/hooks/useResource';
import { invalidateBranchResources, useBranchRefresh } from './useBranchRefresh';
import { errorMessage } from '../../shared/api/client';
import { ErrorNotice, Loading } from '../../shared/ui/Feedback';
import { formatMoney, normalizeMoneyInput } from '../../shared/money';
import { PaymentMethodAdmin, PaymentMethodSelect } from './PaymentMethods';
const canUseCash = (role) => role === 'propietario' || role === 'encargado' || role === 'cajero';
export function CashPage() {
    const commerce = useOutletContext();
    const { branchId = '' } = useParams();
    const location = useLocation();
    const load = useCallback((signal) => serviceApi.currentCash(commerce.id, branchId, signal), [commerce.id, branchId]);
    const resource = useResource(load);
    useBranchRefresh(commerce.id, branchId, resource.reload);
    const boxesLoad = useCallback((signal) => serviceApi.cashBoxes(commerce.id, branchId, signal), [commerce.id, branchId]);
    const boxesResource = useResource(boxesLoad);
    const paymentMethodsLoad = useCallback((signal) => serviceApi.paymentMethods(commerce.id, signal), [commerce.id]);
    const paymentMethods = useResource(paymentMethodsLoad);
    const [from, setFrom] = useState('');
    const [to, setTo] = useState('');
    const [page, setPage] = useState(1);
    const sessionsLoad = useCallback((signal) => serviceApi.cashSessions(commerce.id, branchId, { desde: from, hasta: to, page, page_size: 20 }, signal), [commerce.id, branchId, from, to, page]);
    const sessions = useResource(sessionsLoad);
    useBranchRefresh(commerce.id, branchId, sessions.reload);
    useBranchRefresh(commerce.id, branchId, paymentMethods.reload);
    const [openingBalance, setOpeningBalance] = useState('0.00');
    const [selectedBoxId, setSelectedBoxId] = useState('');
    const [declaredCash, setDeclaredCash] = useState('');
    const [confirmClose, setConfirmClose] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const cash = resource.data;
    const boxes = boxesResource.data?.cajas.filter(box => box.activo) ?? [];
    useEffect(() => { if (!selectedBoxId && boxes.length === 1)
        setSelectedBoxId(boxes[0].id); }, [boxes, selectedBoxId]);
    async function open(event) {
        event.preventDefault();
        if (busy)
            return;
        setBusy(true);
        setError('');
        setNotice('');
        try {
            await serviceApi.openCash(commerce.id, branchId, { saldo_inicial: normalizeMoneyInput(openingBalance), ...(boxes.length > 1 && selectedBoxId ? { caja_id: selectedBoxId } : {}) });
            setNotice('Caja abierta.');
            resource.reload();
        }
        catch (reason) {
            setError(errorMessage(reason));
        }
        finally {
            setBusy(false);
        }
    }
    async function close(event) {
        event.preventDefault();
        if (busy || !cash)
            return;
        setBusy(true);
        setError('');
        setNotice('');
        try {
            await serviceApi.closeCash(commerce.id, branchId, { efectivo_declarado: normalizeMoneyInput(declaredCash), version_esperada: cash.version, sesion_id: cash.sesion_id });
            setNotice('Caja cerrada. El arqueo quedó guardado.');
            setConfirmClose(false);
            resource.reload();
            sessions.reload();
        }
        catch (reason) {
            setError(errorMessage(reason));
        }
        finally {
            setBusy(false);
        }
    }
    if (!canUseCash(commerce.rol))
        return _jsxs("section", { className: "service-page", children: [_jsx("div", { className: "page-heading", children: _jsxs("div", { children: [_jsx("span", { className: "eyebrow", children: "VENTAS Y CAJA" }), _jsx("h1", { children: "Caja" }), _jsx("p", { className: "muted", children: "La caja est\u00E1 disponible para propietario, encargado y cajero." })] }) }), _jsx(Link, { className: "button secondary", to: { pathname: `/comercios/${commerce.id}/sucursales/${branchId}/mesas`, search: location.search }, children: "Volver a mesas" })] });
    return _jsxs("section", { className: "service-page cash-page", children: [_jsxs("div", { className: "page-heading", children: [_jsxs("div", { children: [_jsx("span", { className: "eyebrow", children: "VENTAS Y CAJA" }), _jsx("h1", { children: "Caja" }), _jsx("p", { className: "muted", children: "Sesi\u00F3n de caja para registrar cobros de esta sucursal." })] }), _jsx("button", { className: "button secondary", onClick: resource.reload, children: "Actualizar" })] }), notice && _jsx("div", { className: "notice success", role: "status", children: notice }), error && _jsx(ErrorNotice, { message: error, retry: resource.reload }), resource.loading && _jsx(Loading, { label: "Consultando caja\u2026" }), resource.error && _jsx(ErrorNotice, { message: resource.error, retry: resource.reload }), paymentMethods.error && _jsx(ErrorNotice, { message: paymentMethods.error, retry: paymentMethods.reload }), boxesResource.error && !cash && _jsx(ErrorNotice, { message: boxesResource.error, retry: boxesResource.reload }), resource.data !== undefined && (cash ? _jsxs("article", { className: "panel cash-session-card", children: [_jsxs("div", { children: [_jsx("span", { className: "eyebrow", children: "SESI\u00D3N ABIERTA" }), _jsx("h2", { children: cash.nombre }), _jsxs("p", { className: "muted", children: ["Sesi\u00F3n abierta ", dateTime(cash.abierta_en)] })] }), _jsxs("dl", { className: "account-summary", children: [_jsxs("div", { children: [_jsx("dt", { children: "Saldo inicial" }), _jsx("dd", { children: formatMoney(commerce.moneda, cash.saldo_inicial) })] }), _jsxs("div", { children: [_jsx("dt", { children: "Efectivo esperado" }), _jsx("dd", { children: formatMoney(commerce.moneda, cash.efectivo_esperado) })] })] }), _jsx("p", { className: "field-hint", children: "Los cobros desde las mesas se registran en esta sesi\u00F3n." }), _jsxs("div", { className: "cash-session-actions", children: [_jsx(Link, { className: "button secondary", to: { pathname: `/comercios/${commerce.id}/sucursales/${branchId}/mesas`, search: location.search }, children: "Volver al plano de mesas" }), _jsx("button", { className: "button danger", onClick: () => { setDeclaredCash(''); setConfirmClose(true); }, children: "Cerrar caja y arqueo" })] }), canUseCash(commerce.rol) && _jsx(CashManualMovement, { commerceId: commerce.id, branchId: branchId, currency: commerce.moneda, sessionId: cash.sesion_id, version: cash.version, methods: paymentMethods.data?.medios ?? [], onSaved: () => { setNotice('Movimiento de caja registrado.'); resource.reload(); sessions.reload(); } }), confirmClose && _jsxs("form", { className: "cash-close-form", onSubmit: close, children: [_jsx("h3", { children: "Cierre de caja" }), _jsx("p", { className: "muted", children: "Cont\u00E1 el efectivo disponible e ingres\u00E1 el total. El sistema calcula la diferencia contra el efectivo esperado." }), _jsx("label", { htmlFor: "cash-declared", children: "Efectivo declarado" }), _jsx("input", { id: "cash-declared", inputMode: "decimal", pattern: "\\d+(\\.\\d{1,2})?", value: declaredCash, onChange: event => setDeclaredCash(event.target.value), required: true }), _jsxs("div", { className: "form-actions", children: [_jsx("button", { type: "button", className: "button secondary", onClick: () => setConfirmClose(false), children: "Cancelar" }), _jsx("button", { className: "button danger", disabled: busy, children: busy ? 'Cerrando…' : 'Confirmar cierre' })] })] })] }) : _jsxs("article", { className: "panel cash-open-card", children: [_jsx("span", { className: "eyebrow", children: "SIN SESI\u00D3N ABIERTA" }), _jsx("h2", { children: "Abrir caja" }), _jsx("p", { className: "muted", children: "Ingres\u00E1 el saldo inicial contado antes de comenzar a cobrar." }), _jsxs("form", { onSubmit: open, children: [boxes.length > 1 && _jsxs(_Fragment, { children: [_jsx("label", { htmlFor: "cash-box-select", children: "Caja" }), _jsxs("select", { id: "cash-box-select", value: selectedBoxId, onChange: event => setSelectedBoxId(event.target.value), required: true, children: [_jsx("option", { value: "", children: "Seleccion\u00E1 una caja" }), boxes.map(box => _jsx("option", { value: box.id, children: box.nombre }, box.id))] })] }), boxes.length === 1 && _jsxs("p", { className: "field-hint", children: ["Caja: ", boxes[0].nombre] }), _jsx("label", { htmlFor: "cash-opening-balance", children: "Saldo inicial" }), _jsx("input", { id: "cash-opening-balance", inputMode: "decimal", pattern: "\\d+(\\.\\d{1,2})?", value: openingBalance, onChange: event => setOpeningBalance(event.target.value), required: true }), _jsxs("div", { className: "form-actions", children: [_jsx(Link, { className: "button secondary", to: { pathname: `/comercios/${commerce.id}/sucursales/${branchId}/mesas`, search: location.search }, children: "Volver a mesas" }), _jsx("button", { className: "button primary", disabled: busy || boxesResource.loading || boxes.length > 1 && !selectedBoxId, children: busy ? 'Abriendo…' : 'Abrir caja' })] })] })] })), _jsx(CashSessionHistory, { rows: sessions.data?.items ?? [], loading: sessions.loading, error: sessions.error, reload: sessions.reload, commerceId: commerce.id, branchId: branchId, currency: commerce.moneda, search: location.search, from: from, to: to, page: page, total: sessions.data?.total ?? 0, onFrom: value => { setFrom(value); setPage(1); }, onTo: value => { setTo(value); setPage(1); }, onPage: setPage }), canManageMethods(commerce.rol) && paymentMethods.data && _jsx(PaymentMethodAdmin, { commerceId: commerce.id, methods: paymentMethods.data.medios, onSaved: () => { paymentMethods.reload(); invalidateBranchResources(commerce.id, branchId); } })] });
}
const canManageMethods = (role) => role === 'propietario' || role === 'encargado';
function CashSessionHistory({ rows, loading, error, reload, commerceId, branchId, currency, search, from, to, page, total, onFrom, onTo, onPage }) {
    const pages = Math.max(1, Math.ceil(total / 20));
    return _jsxs("section", { className: "financial-section cash-history", children: [_jsx("div", { className: "page-heading", children: _jsxs("div", { children: [_jsx("span", { className: "eyebrow", children: "CAJA" }), _jsx("h2", { children: "Sesiones" }), _jsx("p", { className: "muted", children: "Historial y arqueos guardados." })] }) }), _jsxs("div", { className: "financial-filters", children: [_jsxs("div", { children: [_jsx("label", { htmlFor: "cash-from", children: "Desde" }), _jsx("input", { id: "cash-from", type: "date", value: from, onChange: event => onFrom(event.target.value) })] }), _jsxs("div", { children: [_jsx("label", { htmlFor: "cash-to", children: "Hasta" }), _jsx("input", { id: "cash-to", type: "date", value: to, onChange: event => onTo(event.target.value) })] })] }), loading && _jsx(Loading, { label: "Cargando sesiones\u2026" }), error && _jsx(ErrorNotice, { message: error, retry: reload }), rows.length > 0 && _jsx("div", { className: "financial-table-wrap", children: _jsxs("table", { className: "financial-table", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Caja" }), _jsx("th", { children: "Estado" }), _jsx("th", { children: "Abierta" }), _jsx("th", { children: "Cerrada" }), _jsx("th", { children: "Saldo inicial" }), _jsx("th", { children: "Efectivo esperado" }), _jsx("th", { children: "Declarado" }), _jsx("th", { children: "Diferencia" })] }) }), _jsx("tbody", { children: rows.map(session => _jsxs("tr", { children: [_jsx("td", { children: _jsx(Link, { to: { pathname: `/comercios/${commerceId}/sucursales/${branchId}/caja/sesiones/${session.id}`, search }, children: _jsx("strong", { children: session.caja_nombre }) }) }), _jsx("td", { children: session.estado }), _jsx("td", { children: dateTime(session.abierta_en) }), _jsx("td", { children: session.cerrada_en ? dateTime(session.cerrada_en) : '—' }), _jsx("td", { children: formatMoney(currency, session.saldo_inicial) }), _jsx("td", { children: formatMoney(currency, session.esperado) }), _jsx("td", { children: session.declarado ? formatMoney(currency, session.declarado) : '—' }), _jsx("td", { children: session.diferencia ? formatMoney(currency, session.diferencia) : '—' })] }, session.id)) })] }) }), !loading && !error && !rows.length && _jsx("p", { className: "muted", children: "No hay sesiones de caja para ese per\u00EDodo." }), _jsxs("div", { className: "financial-pagination", children: [_jsxs("span", { children: [total, " sesiones \u00B7 P\u00E1gina ", page, " de ", pages] }), _jsxs("div", { children: [_jsx("button", { className: "button secondary", disabled: page <= 1 || loading, onClick: () => onPage(Math.max(1, page - 1)), children: "Anterior" }), _jsx("button", { className: "button secondary", disabled: page >= pages || loading, onClick: () => onPage(Math.min(pages, page + 1)), children: "Siguiente" })] })] })] });
}
function CashManualMovement({ commerceId, branchId, currency, sessionId, version, methods, onSaved }) {
    const [type, setType] = useState('ingreso');
    const [mediumId, setMediumId] = useState('');
    const [amount, setAmount] = useState('');
    const [reason, setReason] = useState('');
    const [reference, setReference] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    useEffect(() => { if (!methods.some(method => method.id === mediumId && method.activo))
        setMediumId(methods.find(method => method.activo)?.id ?? ''); }, [methods, mediumId]);
    async function submit(event) {
        event.preventDefault();
        if (busy || !mediumId)
            return;
        setBusy(true);
        setError('');
        try {
            await serviceApi.cashMovement(commerceId, branchId, { sesion_id: sessionId, version_esperada: version, tipo: type, medio_id: mediumId, importe: normalizeMoneyInput(amount), motivo: reason.trim(), ...(reference.trim() ? { referencia: reference.trim() } : {}) });
            setAmount('');
            setReason('');
            setReference('');
            onSaved();
        }
        catch (cause) {
            setError(errorMessage(cause));
        }
        finally {
            setBusy(false);
        }
    }
    return _jsxs("form", { className: "cash-manual-form", onSubmit: submit, children: [_jsx("h3", { children: "Ingreso o egreso manual" }), _jsx("p", { className: "small muted", children: "Se registra en esta sesi\u00F3n con su motivo, sin crear una venta." }), error && _jsx(ErrorNotice, { message: error }), _jsxs("div", { className: "cash-manual-fields", children: [_jsxs("div", { children: [_jsx("label", { htmlFor: "cash-movement-type", children: "Movimiento" }), _jsxs("select", { id: "cash-movement-type", value: type, onChange: event => setType(event.target.value), children: [_jsx("option", { value: "ingreso", children: "Ingreso" }), _jsx("option", { value: "egreso", children: "Egreso" })] })] }), _jsx("div", { children: _jsx(PaymentMethodSelect, { id: "cash-movement-medium", value: mediumId, methods: methods, onChange: setMediumId }) }), _jsxs("div", { children: [_jsxs("label", { htmlFor: "cash-movement-amount", children: ["Importe (", currency, ")"] }), _jsx("input", { id: "cash-movement-amount", inputMode: "decimal", pattern: "\\d+(\\.\\d{1,2})?", value: amount, onChange: event => setAmount(event.target.value), required: true })] }), _jsxs("div", { children: [_jsx("label", { htmlFor: "cash-movement-reason", children: "Motivo" }), _jsx("input", { id: "cash-movement-reason", value: reason, onChange: event => setReason(event.target.value), minLength: 3, maxLength: 240, required: true })] }), _jsxs("div", { children: [_jsxs("label", { htmlFor: "cash-movement-reference", children: ["Referencia ", _jsx("span", { className: "optional", children: "(opcional)" })] }), _jsx("input", { id: "cash-movement-reference", value: reference, onChange: event => setReference(event.target.value), maxLength: 120 })] })] }), _jsx("button", { className: "button secondary", disabled: busy || !mediumId, children: busy ? 'Guardando…' : `Registrar ${type}` })] });
}
function dateTime(value) { const date = new Date(value); return Number.isNaN(date.valueOf()) ? value : date.toLocaleString('es-AR'); }
