import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useSession } from '../auth/SessionProvider';
import { organizationApi } from './api';
import { roleLabels } from './types';
import { useResource } from '../../shared/hooks/useResource';
import { useCommerceEvents } from '../../shared/sync/useCommerceEvents';
import { ApiError, errorMessage } from '../../shared/api/client';
import { ErrorNotice, Loading } from '../../shared/ui/Feedback';
import { Modal } from '../../shared/ui/Modal';
export function CommercePage() {
    const commerce = useOutletContext();
    return _jsx(CommerceWorkspace, { commerce: commerce }, commerce.id);
}
function CommerceWorkspace({ commerce }) {
    const { refresh } = useSession();
    const load = useCallback((signal) => organizationApi.commerce(commerce.id, signal), [commerce.id]);
    const resource = useResource(load);
    useCommerceEvents(commerce.id, undefined, resource.reload);
    const [editing, setEditing] = useState(false);
    const [success, setSuccess] = useState('');
    const saved = () => { setEditing(false); setSuccess('Datos del comercio actualizados.'); resource.reload(); void refresh(); };
    return _jsxs("section", { children: [_jsxs("div", { className: "page-heading", children: [_jsxs("div", { children: [_jsx("span", { className: "eyebrow", children: "ORGANIZACI\u00D3N" }), _jsx("h1", { children: "Datos del comercio" }), _jsx("p", { className: "muted", children: "Informaci\u00F3n general de tu negocio." })] }), commerce.rol === 'propietario' && resource.data && _jsx("button", { className: "button primary", onClick: () => { setSuccess(''); setEditing(true); }, children: "Editar datos" })] }), success && _jsx("div", { className: "notice success", role: "status", children: success }), resource.loading && _jsx(Loading, {}), resource.error && _jsx(ErrorNotice, { message: resource.error, retry: resource.reload }), resource.data && _jsxs("div", { className: "panel", children: [_jsxs("div", { className: "panel-heading", children: [_jsx("h2", { children: resource.data.nombre }), _jsx("span", { className: "badge", children: roleLabels[commerce.rol] })] }), _jsxs("dl", { className: "detail-grid", children: [_jsxs("div", { children: [_jsx("dt", { children: "Raz\u00F3n social" }), _jsx("dd", { children: resource.data.razon_social || 'Sin informar' })] }), _jsxs("div", { children: [_jsx("dt", { children: "CUIT" }), _jsx("dd", { children: resource.data.cuit || 'Sin informar' })] }), _jsxs("div", { children: [_jsx("dt", { children: "Moneda" }), _jsx("dd", { children: resource.data.moneda })] }), _jsxs("div", { children: [_jsx("dt", { children: "Identificador p\u00FAblico" }), _jsx("dd", { children: resource.data.slug })] })] }), commerce.rol !== 'propietario' && _jsx("p", { className: "muted small", children: "El propietario administra los datos del comercio." })] }), editing && resource.data && _jsx(CommerceForm, { commerce: resource.data, onClose: () => setEditing(false), onSaved: saved })] });
}
function CommerceForm({ commerce, onClose, onSaved }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const pendingMutation = useRef(null);
    async function submit(event) {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        setBusy(true);
        setError('');
        try {
            const body = { nombre: String(data.get('nombre')).trim(), razon_social: String(data.get('razon_social')).trim() || null, cuit: String(data.get('cuit')).trim() || null };
            const fingerprint = JSON.stringify([commerce.id, body]);
            if (!pendingMutation.current || pendingMutation.current.fingerprint !== fingerprint)
                pendingMutation.current = { fingerprint, key: crypto.randomUUID(), serializedBody: JSON.stringify(body) };
            const pending = pendingMutation.current;
            const [pendingCommerce] = JSON.parse(pending.fingerprint);
            await organizationApi.updateCommerce(pendingCommerce, JSON.parse(pending.serializedBody), pending.key, pending.serializedBody);
            pendingMutation.current = null;
            onSaved();
        }
        catch (error) {
            if (error instanceof ApiError && error.status >= 400 && error.status < 500)
                pendingMutation.current = null;
            setError(errorMessage(error));
        }
        finally {
            setBusy(false);
        }
    }
    return _jsx(Modal, { title: "Editar datos del comercio", onClose: onClose, busy: busy, children: _jsxs("form", { onSubmit: submit, children: [error && _jsx(ErrorNotice, { message: error }), _jsxs("fieldset", { disabled: busy, children: [_jsx("label", { htmlFor: "commerce-name", children: "Nombre del comercio" }), _jsx("input", { id: "commerce-name", name: "nombre", defaultValue: commerce.nombre, maxLength: 120, required: true, autoFocus: true }), _jsxs("label", { htmlFor: "legal-name", children: ["Raz\u00F3n social ", _jsx("span", { className: "optional", children: "(opcional)" })] }), _jsx("input", { id: "legal-name", name: "razon_social", defaultValue: commerce.razon_social ?? '', maxLength: 200 }), _jsxs("label", { htmlFor: "cuit", children: ["CUIT ", _jsx("span", { className: "optional", children: "(opcional)" })] }), _jsx("input", { id: "cuit", name: "cuit", inputMode: "numeric", pattern: "[0-9]{11}", maxLength: 11, defaultValue: commerce.cuit ?? '', "aria-describedby": "cuit-hint" }), _jsx("p", { id: "cuit-hint", className: "field-hint", children: "11 d\u00EDgitos, sin guiones. Dejalo vac\u00EDo para quitarlo." }), _jsxs("div", { className: "form-actions", children: [_jsx("button", { type: "button", className: "button secondary", onClick: onClose, children: "Cancelar" }), _jsx("button", { className: "button primary", type: "submit", children: busy ? 'Guardando…' : 'Guardar cambios' })] })] })] }) });
}
