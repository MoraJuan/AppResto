import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useRef, useState } from 'react';
import { Navigate, useOutletContext } from 'react-router-dom';
import { organizationApi } from './api';
import { roleLabels } from './types';
import { useResource } from '../../shared/hooks/useResource';
import { useCommerceEvents } from '../../shared/sync/useCommerceEvents';
import { ApiError, errorMessage } from '../../shared/api/client';
import { ErrorNotice, Loading, Status } from '../../shared/ui/Feedback';
import { Modal } from '../../shared/ui/Modal';
export function MembersPage() {
    const commerce = useOutletContext();
    if (commerce.rol !== 'propietario')
        return _jsx(Navigate, { to: `/comercios/${commerce.id}/sucursales`, replace: true });
    return _jsx(MembersWorkspace, { commerce: commerce }, commerce.id);
}
function MembersWorkspace({ commerce }) {
    const load = useCallback((signal) => organizationApi.members(commerce.id, signal), [commerce.id]);
    const resource = useResource(load);
    useCommerceEvents(commerce.id, undefined, resource.reload);
    const [form, setForm] = useState(null);
    const [search, setSearch] = useState('');
    const [success, setSuccess] = useState('');
    const members = resource.data?.filter(member => `${member.nombre} ${member.email}`.toLocaleLowerCase('es').includes(search.toLocaleLowerCase('es'))) ?? [];
    return _jsxs("section", { children: [_jsxs("div", { className: "page-heading", children: [_jsxs("div", { children: [_jsx("span", { className: "eyebrow", children: "ACCESOS" }), _jsx("h1", { children: "Empleados" }), _jsx("p", { className: "muted", children: "Organiz\u00E1 qui\u00E9n puede entrar y con qu\u00E9 rol." })] }), _jsx("button", { className: "button primary", onClick: () => { setSuccess(''); setForm('new'); }, children: "Dar acceso" })] }), success && _jsx("div", { className: "notice success", role: "status", children: success }), _jsxs("div", { className: "list-toolbar", children: [_jsxs("div", { children: [_jsx("strong", { children: resource.data?.length ?? '—' }), _jsxs("span", { className: "muted", children: [" ", resource.data?.length === 1 ? 'persona' : 'personas', " en el comercio"] })] }), _jsxs("div", { className: "search-field", children: [_jsx("label", { className: "sr-only", htmlFor: "member-search", children: "Buscar empleado" }), _jsx("input", { id: "member-search", type: "search", placeholder: "Buscar por nombre o correo\u2026", value: search, onChange: event => setSearch(event.target.value) })] })] }), resource.loading && _jsx(Loading, {}), resource.error && _jsx(ErrorNotice, { message: resource.error, retry: resource.reload }), resource.data && (members.length ? _jsx("div", { className: "member-list", children: members.map(member => _jsxs("article", { className: "member-row", children: [_jsxs("div", { className: "member-identity", children: [_jsx("span", { className: "avatar", "aria-hidden": "true", children: member.nombre.slice(0, 1).toUpperCase() }), _jsxs("div", { children: [_jsx("h2", { children: member.nombre }), _jsx("p", { children: member.email })] })] }), _jsx("span", { className: "member-role", children: roleLabels[member.rol] }), _jsx(Status, { active: member.activo }), member.rol === 'propietario' ? _jsx("span", { className: "small muted protected-label", children: "Acceso protegido" }) : _jsx("button", { className: "button secondary", onClick: () => { setSuccess(''); setForm(member); }, "aria-label": `Editar acceso de ${member.nombre}`, children: "Editar acceso" })] }, member.id)) }) : _jsxs("div", { className: "empty-state", children: [_jsx("h2", { children: "No encontramos personas" }), _jsx("p", { children: search ? 'Probá con otro nombre o correo.' : 'Dale acceso a una persona para sumarla al comercio.' })] })), form && _jsx(MemberForm, { commerceId: commerce.id, member: form === 'new' ? undefined : form, onClose: () => setForm(null), onSaved: () => { setSuccess(form === 'new' ? 'Acceso creado.' : 'Acceso actualizado.'); setForm(null); resource.reload(); } })] });
}
function MemberForm({ commerceId, member, onClose, onSaved }) {
    const [mode, setMode] = useState('new');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const pendingMutation = useRef(null);
    async function submit(event) {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        setBusy(true);
        setError('');
        try {
            const role = String(data.get('rol'));
            let pathMember = member?.id ?? null;
            let body;
            if (member)
                body = { rol: role, activo: data.get('activo') === 'on' };
            else {
                const input = { email: String(data.get('email')).trim(), rol: role };
                if (mode === 'new') {
                    input.nombre = String(data.get('nombre')).trim();
                    input.password = String(data.get('password'));
                    if (Array.from(input.password).length < 12 || new TextEncoder().encode(input.password).length > 256)
                        throw new Error('La contraseña requiere al menos 12 caracteres y hasta 256 bytes.');
                }
                body = input;
            }
            const fingerprint = JSON.stringify([commerceId, pathMember, body]);
            if (!pendingMutation.current || pendingMutation.current.fingerprint !== fingerprint)
                pendingMutation.current = { fingerprint, key: crypto.randomUUID(), serializedBody: JSON.stringify(body) };
            const pending = pendingMutation.current;
            const [pendingCommerce, pendingMember] = JSON.parse(pending.fingerprint);
            const retryBody = JSON.parse(pending.serializedBody);
            if (pendingMember)
                await organizationApi.updateMember(pendingCommerce, pendingMember, retryBody, pending.key, pending.serializedBody);
            else
                await organizationApi.createMember(pendingCommerce, retryBody, pending.key, pending.serializedBody);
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
    return _jsx(Modal, { title: member ? 'Editar acceso' : 'Dar acceso a un empleado', onClose: onClose, busy: busy, children: _jsxs("form", { onSubmit: submit, children: [error && _jsx(ErrorNotice, { message: error }), _jsxs("fieldset", { disabled: busy, children: [member ? _jsxs("div", { className: "form-summary", children: [_jsx("strong", { children: member.nombre }), _jsx("p", { children: member.email })] }) : _jsxs(_Fragment, { children: [_jsx("label", { htmlFor: "account-mode", children: "Cuenta de la persona" }), _jsxs("select", { id: "account-mode", value: mode, onChange: event => { setMode(event.target.value); setError(''); }, children: [_jsx("option", { value: "new", children: "Crear una cuenta nueva" }), _jsx("option", { value: "existing", children: "Usar una cuenta existente" })] }), _jsx("p", { className: "field-hint", children: mode === 'existing' ? 'Se conserva su nombre y contraseña. Usá el correo con el que ya ingresa.' : 'Creás su cuenta y le das acceso a este comercio. No se envía un correo de invitación.' }), _jsx("label", { htmlFor: "member-email", children: "Correo electr\u00F3nico" }), _jsx("input", { id: "member-email", type: "email", name: "email", autoComplete: "off", maxLength: 254, required: true, autoFocus: true }), mode === 'new' && _jsxs(_Fragment, { children: [_jsx("label", { htmlFor: "member-name", children: "Nombre de la persona" }), _jsx("input", { id: "member-name", name: "nombre", autoComplete: "off", maxLength: 120, required: true }), _jsx("label", { htmlFor: "member-password", children: "Contrase\u00F1a inicial" }), _jsx("input", { id: "member-password", type: "password", name: "password", autoComplete: "new-password", minLength: 12, required: true, "aria-describedby": "password-hint" }), _jsx("p", { id: "password-hint", className: "field-hint", children: "Al menos 12 caracteres. Compartila de forma privada con la persona." })] })] }), _jsx("label", { htmlFor: "member-role", children: "Rol en el comercio" }), _jsx("select", { id: "member-role", name: "rol", defaultValue: member?.rol ?? 'mozo', children: ['encargado', 'cajero', 'mozo', 'cocina'].map(role => _jsx("option", { value: role, children: roleLabels[role] }, role)) }), _jsx("p", { className: "field-hint", children: "En esta etapa, los empleados consultan los datos y las sucursales. La administraci\u00F3n corresponde al propietario." }), member && _jsxs("div", { className: "check-field", children: [_jsx("input", { id: "member-active", name: "activo", type: "checkbox", defaultChecked: member.activo }), _jsx("label", { htmlFor: "member-active", children: "Acceso activo" }), _jsx("p", { className: "field-hint", children: "Desactivar impide el acceso a este comercio y conserva su cuenta." })] }), _jsxs("div", { className: "form-actions", children: [_jsx("button", { type: "button", className: "button secondary", onClick: onClose, children: "Cancelar" }), _jsx("button", { type: "submit", className: "button primary", children: busy ? 'Guardando…' : member ? 'Guardar cambios' : 'Crear acceso' })] })] })] }) });
}
