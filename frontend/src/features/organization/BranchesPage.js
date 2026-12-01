import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useRef, useState } from 'react';
import { Link, useLocation, useOutletContext } from 'react-router-dom';
import { organizationApi } from './api';
import { useResource } from '../../shared/hooks/useResource';
import { useCommerceEvents } from '../../shared/sync/useCommerceEvents';
import { ApiError, errorMessage } from '../../shared/api/client';
import { ErrorNotice, Loading, Status } from '../../shared/ui/Feedback';
import { Modal } from '../../shared/ui/Modal';
export function BranchesPage() {
    const commerce = useOutletContext();
    return _jsx(BranchesWorkspace, { commerce: commerce }, commerce.id);
}
function BranchesWorkspace({ commerce }) {
    const location = useLocation();
    const load = useCallback((signal) => organizationApi.branches(commerce.id, signal), [commerce.id]);
    const resource = useResource(load);
    useCommerceEvents(commerce.id, undefined, resource.reload);
    const [form, setForm] = useState(null);
    const [search, setSearch] = useState('');
    const [success, setSuccess] = useState('');
    const owner = commerce.rol === 'propietario';
    const canConfigureService = owner || commerce.rol === 'encargado';
    const branches = resource.data?.filter(branch => branch.nombre.toLocaleLowerCase('es').includes(search.toLocaleLowerCase('es'))) ?? [];
    return _jsxs("section", { children: [_jsxs("div", { className: "page-heading", children: [_jsxs("div", { children: [_jsx("span", { className: "eyebrow", children: "ORGANIZACI\u00D3N" }), _jsx("h1", { children: "Sucursales" }), _jsx("p", { className: "muted", children: owner ? 'Administrá los locales de tu comercio.' : 'Consultá los locales disponibles para tu equipo.' })] }), owner && _jsx("button", { className: "button primary", onClick: () => { setSuccess(''); setForm('new'); }, children: "Nueva sucursal" })] }), success && _jsx("div", { className: "notice success", role: "status", children: success }), _jsxs("div", { className: "list-toolbar", children: [_jsxs("div", { children: [_jsx("strong", { children: resource.data?.length ?? '—' }), _jsxs("span", { className: "muted", children: [" ", resource.data?.length === 1 ? `sucursal ${owner ? 'registrada' : 'disponible'}` : `sucursales ${owner ? 'registradas' : 'disponibles'}`] })] }), _jsxs("div", { className: "search-field", children: [_jsx("label", { className: "sr-only", htmlFor: "branch-search", children: "Buscar sucursal" }), _jsx("input", { id: "branch-search", type: "search", placeholder: "Buscar sucursal\u2026", value: search, onChange: event => setSearch(event.target.value) })] })] }), resource.loading && _jsx(Loading, {}), resource.error && _jsx(ErrorNotice, { message: resource.error, retry: resource.reload }), resource.data && (branches.length ? _jsx("div", { className: "branch-grid", children: branches.map((branch, index) => _jsxs("article", { className: "branch-card", children: [_jsxs("div", { className: "branch-card-top", children: [_jsx("span", { className: "branch-number", "aria-hidden": "true", children: String(index + 1).padStart(2, '0') }), _jsx(Status, { active: branch.activo })] }), _jsx("h2", { children: branch.nombre }), _jsx("p", { className: "branch-address", children: branch.direccion || 'Dirección sin informar' }), _jsxs("dl", { className: "branch-details", children: [_jsxs("div", { children: [_jsx("dt", { children: "Zona horaria" }), _jsx("dd", { children: branch.zona_horaria })] }), _jsxs("div", { children: [_jsx("dt", { children: "Corte del d\u00EDa operativo" }), _jsx("dd", { children: branch.corte_dia_operativo })] })] }), branch.activo && _jsx(Link, { className: "button primary full branch-enter", to: { pathname: `/comercios/${commerce.id}/sucursales/${branch.id}`, search: location.search }, children: "Abrir software" }), canConfigureService && branch.activo && _jsx(Link, { className: "button secondary full", to: { pathname: `/comercios/${commerce.id}/sucursales/${branch.id}/configuracion-mesas`, search: location.search }, children: "Salones y mesas" }), owner && _jsx("button", { className: "button secondary full", onClick: () => { setSuccess(''); setForm(branch); }, "aria-label": `Editar sucursal ${branch.nombre}`, children: "Editar sucursal" })] }, branch.id)) }) : _jsxs("div", { className: "empty-state", children: [_jsx("h2", { children: search ? 'No encontramos esa sucursal' : 'Todavía no hay sucursales disponibles' }), _jsx("p", { children: search ? 'Probá con otro nombre.' : owner ? 'Creá una sucursal para organizar tu comercio.' : 'El propietario puede revisar la disponibilidad de los locales.' })] })), form && _jsx(BranchForm, { commerceId: commerce.id, branch: form === 'new' ? undefined : form, onClose: () => setForm(null), onSaved: () => { setSuccess(form === 'new' ? 'Sucursal creada.' : 'Sucursal actualizada.'); setForm(null); resource.reload(); } })] });
}
function BranchForm({ commerceId, branch, onClose, onSaved }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const pendingMutation = useRef(null);
    async function submit(event) {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const input = { nombre: String(data.get('nombre')).trim(), direccion: String(data.get('direccion')).trim() || null, zona_horaria: String(data.get('zona_horaria')).trim(), corte_dia_operativo: String(data.get('corte')) };
        const body = branch ? { ...input, activo: data.get('activo') === 'on' } : input;
        const fingerprint = JSON.stringify([commerceId, branch?.id ?? null, body]);
        setBusy(true);
        setError('');
        try {
            if (!pendingMutation.current || pendingMutation.current.fingerprint !== fingerprint)
                pendingMutation.current = { fingerprint, key: crypto.randomUUID(), serializedBody: JSON.stringify(body) };
            const pending = pendingMutation.current;
            const retryBody = JSON.parse(pending.serializedBody);
            const [pendingCommerce, pendingBranch] = JSON.parse(pending.fingerprint);
            if (pendingBranch)
                await organizationApi.updateBranch(pendingCommerce, pendingBranch, retryBody, pending.key, pending.serializedBody);
            else
                await organizationApi.createBranch(pendingCommerce, retryBody, pending.key, pending.serializedBody);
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
    return _jsx(Modal, { title: branch ? 'Editar sucursal' : 'Nueva sucursal', onClose: onClose, busy: busy, children: _jsxs("form", { onSubmit: submit, children: [error && _jsx(ErrorNotice, { message: error }), _jsxs("fieldset", { disabled: busy, children: [_jsx("label", { htmlFor: "branch-name", children: "Nombre de la sucursal" }), _jsx("input", { id: "branch-name", name: "nombre", defaultValue: branch?.nombre ?? '', maxLength: 120, required: true, autoFocus: true }), _jsxs("label", { htmlFor: "branch-address", children: ["Direcci\u00F3n ", _jsx("span", { className: "optional", children: "(opcional)" })] }), _jsx("input", { id: "branch-address", name: "direccion", defaultValue: branch?.direccion ?? '', maxLength: 300 }), _jsx("label", { htmlFor: "branch-zone", children: "Zona horaria" }), _jsx("input", { id: "branch-zone", name: "zona_horaria", list: "timezones", defaultValue: branch?.zona_horaria ?? 'America/Argentina/Buenos_Aires', required: true, "aria-describedby": "zone-hint" }), _jsxs("datalist", { id: "timezones", children: [_jsx("option", { value: "America/Argentina/Buenos_Aires" }), _jsx("option", { value: "America/Argentina/San_Juan" }), _jsx("option", { value: "America/Argentina/Cordoba" }), _jsx("option", { value: "UTC" })] }), _jsx("p", { className: "field-hint", id: "zone-hint", children: "Us\u00E1 una zona IANA, por ejemplo America/Argentina/Buenos_Aires." }), _jsx("label", { htmlFor: "branch-cutoff", children: "Corte del d\u00EDa operativo" }), _jsx("input", { id: "branch-cutoff", type: "time", name: "corte", step: 1, defaultValue: branch?.corte_dia_operativo ?? '00:00', required: true }), branch && _jsxs("div", { className: "check-field", children: [_jsx("input", { id: "branch-active", name: "activo", type: "checkbox", defaultChecked: branch.activo }), _jsx("label", { htmlFor: "branch-active", children: "Sucursal activa" }), _jsx("p", { className: "field-hint", children: "Las sucursales inactivas dejan de estar disponibles para los empleados." })] }), _jsxs("div", { className: "form-actions", children: [_jsx("button", { type: "button", className: "button secondary", onClick: onClose, children: "Cancelar" }), _jsx("button", { className: "button primary", type: "submit", children: busy ? 'Guardando…' : branch ? 'Guardar cambios' : 'Crear sucursal' })] })] })] }) });
}
