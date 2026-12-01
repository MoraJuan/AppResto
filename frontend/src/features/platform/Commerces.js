import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useState } from 'react';
import { Link, useNavigate, useParams, useLocation } from 'react-router-dom';
import { request } from './api';
import { useResource } from '../../shared/hooks/useResource';
import { errorMessage } from '../../shared/api/client';
import { ErrorNotice, Loading } from '../../shared/ui/Feedback';
import { Modal } from '../../shared/ui/Modal';
function State({ state }) {
    return (_jsx("span", { className: `badge ${state === 'activo' ? '' : 'inactive'}`, children: state === 'activo' ? 'Activo' : 'Suspendido' }));
}
export function CommerceList() {
    const [filters, setFilters] = useState({ q: '', estado: '', pagina: 1 });
    const load = useCallback((signal) => request(`/comercios?${new URLSearchParams({ q: filters.q, estado: filters.estado, pagina: String(filters.pagina), limite: '25' })}`, { signal }), [filters]);
    const resource = useResource(load);
    function search(e) {
        e.preventDefault();
        const d = new FormData(e.currentTarget);
        setFilters({ q: String(d.get('q')), estado: String(d.get('estado')), pagina: 1 });
    }
    return (_jsxs("section", { children: [_jsxs("div", { className: "page-heading", children: [_jsxs("div", { children: [_jsx("span", { className: "eyebrow", children: "PLATAFORMA" }), _jsx("h1", { children: "Comercios" }), _jsx("p", { className: "muted", children: "Gestion\u00E1 el alta y el acceso de los negocios a App Resto." })] }), _jsx(Link, { className: "button primary", to: "/plataforma/comercios/nuevo", children: "Nuevo comercio" })] }), _jsxs("form", { className: "platform-filters", onSubmit: search, children: [_jsxs("div", { children: [_jsx("label", { htmlFor: "search", children: "Nombre o slug" }), _jsx("input", { id: "search", name: "q", type: "search", maxLength: 120 })] }), _jsxs("div", { children: [_jsx("label", { htmlFor: "state-filter", children: "Estado" }), _jsxs("select", { id: "state-filter", name: "estado", children: [_jsx("option", { value: "", children: "Todos" }), _jsx("option", { value: "activo", children: "Activos" }), _jsx("option", { value: "inactivo", children: "Suspendidos" })] })] }), _jsx("button", { className: "button secondary", type: "submit", children: "Buscar" })] }), resource.loading && _jsx(Loading, {}), resource.error && _jsx(ErrorNotice, { message: resource.error, retry: resource.reload }), resource.data && (_jsxs(_Fragment, { children: [_jsxs("p", { className: "muted", role: "status", children: [resource.data.total, " comercios encontrados"] }), resource.data.comercios.length ? (_jsx("div", { className: "commerce-grid", children: resource.data.comercios.map((c) => (_jsxs(Link, { className: "commerce-card platform-commerce-card", to: `/plataforma/comercios/${c.id}`, children: [_jsx(State, { state: c.estado }), _jsx("h2", { children: c.nombre }), _jsxs("p", { children: [c.slug, " \u00B7 ", c.moneda] }), _jsxs("p", { children: ["Alta: ", new Date(c.creado_en).toLocaleDateString('es-AR')] }), _jsx("span", { className: "card-link", children: "Ver detalle \u2192" })] }, c.id))) })) : (_jsxs("div", { className: "empty-state", children: [_jsx("h2", { children: "No hay comercios para esta b\u00FAsqueda" }), _jsx("p", { children: "Cambi\u00E1 los filtros o registr\u00E1 un comercio." })] })), _jsxs("div", { className: "form-actions", children: [_jsx("button", { className: "button secondary", disabled: filters.pagina === 1, onClick: () => setFilters({ ...filters, pagina: filters.pagina - 1 }), children: "Anterior" }), _jsxs("span", { className: "pagination-label", children: ["P\u00E1gina ", filters.pagina] }), _jsx("button", { className: "button secondary", disabled: filters.pagina * 25 >= resource.data.total, onClick: () => setFilters({ ...filters, pagina: filters.pagina + 1 }), children: "Siguiente" })] })] }))] }));
}
export function CreateCommerce() {
    const navigate = useNavigate();
    const [mode, setMode] = useState('nuevo');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [uncertain, setUncertain] = useState(false);
    async function submit(e) {
        e.preventDefault();
        const form = e.currentTarget;
        const d = new FormData(form);
        const input = Object.fromEntries(d);
        setBusy(true);
        setError('');
        setUncertain(false);
        try {
            const result = await request('/comercios', { method: 'POST', body: input });
            form.reset();
            navigate(`/plataforma/comercios/${result.comercio_id}`, { state: { created: true } });
        }
        catch (e) {
            setError(errorMessage(e));
            setUncertain(true);
        }
        finally {
            setBusy(false);
        }
    }
    return (_jsxs("section", { children: [_jsx("div", { className: "page-heading", children: _jsxs("div", { children: [_jsx("span", { className: "eyebrow", children: "PLATAFORMA" }), _jsx("h1", { children: "Nuevo comercio" }), _jsx("p", { className: "muted", children: "Cre\u00E1 el negocio, su primera sucursal y el acceso del propietario." })] }) }), _jsxs("form", { className: "platform-form", onSubmit: submit, children: [error && _jsx(ErrorNotice, { message: error }), ' ', uncertain && (_jsx("p", { className: "field-hint", children: "Si se interrumpi\u00F3 la conexi\u00F3n, revis\u00E1 el listado antes de repetir el alta. El slug es \u00FAnico." })), _jsxs("fieldset", { disabled: busy, children: [_jsx("h2", { children: "Comercio y sucursal" }), _jsx("label", { htmlFor: "trade-name", children: "Nombre del comercio" }), _jsx("input", { id: "trade-name", name: "comercio", maxLength: 120, required: true, autoFocus: true }), _jsx("label", { htmlFor: "trade-slug", children: "Slug" }), _jsx("input", { id: "trade-slug", name: "slug", pattern: "[a-z0-9]+(-[a-z0-9]+)*", maxLength: 80, required: true, "aria-describedby": "slug-hint" }), _jsx("p", { id: "slug-hint", className: "field-hint", children: "Identificador \u00FAnico, con min\u00FAsculas, n\u00FAmeros y guiones." }), _jsx("label", { htmlFor: "branch-name", children: "Primera sucursal" }), _jsx("input", { id: "branch-name", name: "sucursal", maxLength: 120, defaultValue: "Principal", required: true }), _jsxs("div", { className: "platform-form-grid", children: [_jsxs("div", { children: [_jsx("label", { htmlFor: "currency", children: "Moneda" }), _jsx("input", { id: "currency", name: "moneda", defaultValue: "ARS", pattern: "[A-Z]{3}", maxLength: 3, required: true })] }), _jsxs("div", { children: [_jsx("label", { htmlFor: "cutoff", children: "Corte del d\u00EDa operativo" }), _jsx("input", { id: "cutoff", name: "corte", type: "time", defaultValue: "00:00", required: true })] })] }), _jsx("label", { htmlFor: "zone", children: "Zona horaria" }), _jsx("input", { id: "zone", name: "zona_horaria", defaultValue: "America/Argentina/Buenos_Aires", required: true }), _jsx("h2", { children: "Propietario" }), _jsx("label", { htmlFor: "owner-mode", children: "Tipo de cuenta" }), _jsxs("select", { id: "owner-mode", name: "modo", value: mode, onChange: (e) => setMode(e.target.value), children: [_jsx("option", { value: "nuevo", children: "Crear usuario nuevo" }), _jsx("option", { value: "existente", children: "Vincular usuario existente" })] }), _jsx("label", { htmlFor: "owner-email", children: "Correo del propietario" }), _jsx("input", { id: "owner-email", type: "email", name: "email", maxLength: 254, autoComplete: "off", required: true }), mode === 'nuevo' ? (_jsxs(_Fragment, { children: [_jsx("label", { htmlFor: "owner-name", children: "Nombre del propietario" }), _jsx("input", { id: "owner-name", name: "nombre", maxLength: 120, autoComplete: "off", required: true }), _jsx("label", { htmlFor: "owner-password", children: "Contrase\u00F1a inicial" }), _jsx("input", { id: "owner-password", name: "password", type: "password", autoComplete: "new-password", minLength: 12, maxLength: 256, required: true, "aria-describedby": "password-hint" }), _jsx("p", { className: "field-hint", id: "password-hint", children: "Al menos 12 caracteres. Entregala al propietario por el canal acordado." })] })) : (_jsx("p", { className: "notice", children: "El correo debe pertenecer a un usuario activo. Se conservan su nombre y contrase\u00F1a." })), _jsxs("div", { className: "form-actions", children: [_jsx(Link, { className: "button secondary", to: "/plataforma/comercios", onClick: (e) => {
                                            if (busy)
                                                e.preventDefault();
                                        }, children: "Cancelar" }), _jsx("button", { className: "button primary", type: "submit", children: busy ? 'Creando…' : 'Crear comercio' })] })] })] })] }));
}
export function CommerceDetail() {
    const { id } = useParams();
    return _jsx(DetailWorkspace, { id: id }, id);
}
function DetailWorkspace({ id }) {
    const load = useCallback((signal) => request(`/comercios/${id}`, { signal }), [id]);
    const resource = useResource(load);
    const [change, setChange] = useState(false);
    const location = useLocation();
    const [success, setSuccess] = useState(location.state?.created ? 'Comercio creado. Entregá el acceso inicial al propietario por el canal acordado.' : '');
    if (resource.loading)
        return _jsx(Loading, {});
    if (resource.error)
        return _jsx(ErrorNotice, { message: resource.error, retry: resource.reload });
    const c = resource.data;
    if (!c)
        return null;
    return (_jsxs("section", { children: [_jsx(Link, { className: "card-link", to: "/plataforma/comercios", children: "\u2190 Volver a comercios" }), _jsxs("div", { className: "page-heading", children: [_jsxs("div", { children: [_jsx("span", { className: "eyebrow", children: "DETALLE ADMINISTRATIVO" }), _jsx("h1", { children: c.nombre }), _jsxs("p", { className: "muted", children: [c.slug, " \u00B7 ", c.moneda] }), _jsx(State, { state: c.estado })] }), _jsx("button", { className: "button secondary", onClick: () => {
                            setSuccess('');
                            setChange(true);
                        }, children: c.estado === 'activo' ? 'Suspender comercio' : 'Reactivar comercio' })] }), success && (_jsx("div", { className: "notice success", role: "status", children: success })), c.estado === 'inactivo' && (_jsx("p", { className: "notice", children: "Este comercio est\u00E1 suspendido. Sus miembros no pueden acceder; los datos se conservan." })), _jsx("h2", { children: "Propietarios" }), _jsx("div", { className: "branch-grid", children: c.propietarios.map((p) => (_jsxs("article", { className: "branch-card", children: [_jsx("h3", { children: p.nombre }), _jsx("p", { children: p.email }), _jsx("p", { className: "muted", children: p.activo && p.estado_usuario === 'activo' ? 'Cuenta y pertenencia activas' : 'Acceso inactivo' })] }, p.id))) }), _jsx("h2", { className: "platform-section-title", children: "Sucursales" }), _jsx("div", { className: "branch-grid", children: c.sucursales.map((s) => (_jsxs("article", { className: "branch-card", children: [_jsx("h3", { children: s.nombre }), _jsx("p", { children: s.activo ? 'Activa' : 'Inactiva' }), _jsxs("dl", { className: "branch-details", children: [_jsxs("div", { children: [_jsx("dt", { children: "Zona horaria" }), _jsx("dd", { children: s.zona_horaria })] }), _jsxs("div", { children: [_jsx("dt", { children: "Corte operativo" }), _jsx("dd", { children: s.corte_dia_operativo })] })] })] }, s.id))) }), change && (_jsx(StateForm, { commerce: c, onClose: () => setChange(false), onSaved: () => {
                    setChange(false);
                    setSuccess('Estado actualizado.');
                    resource.reload();
                } }))] }));
}
function StateForm({ commerce: c, onClose, onSaved, }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const target = c.estado === 'activo' ? 'inactivo' : 'activo';
    async function submit(e) {
        e.preventDefault();
        const d = new FormData(e.currentTarget);
        setBusy(true);
        setError('');
        try {
            await request(`/comercios/${c.id}/estado`, {
                method: 'PATCH',
                body: { estado: target, estado_esperado: c.estado, motivo: String(d.get('motivo')).trim() },
            });
            onSaved();
        }
        catch (e) {
            setError(errorMessage(e));
        }
        finally {
            setBusy(false);
        }
    }
    return (_jsx(Modal, { title: target === 'inactivo' ? 'Suspender comercio' : 'Reactivar comercio', onClose: onClose, busy: busy, children: _jsxs("form", { onSubmit: submit, children: [error && _jsx(ErrorNotice, { message: error }), _jsx("p", { children: target === 'inactivo'
                        ? `Los miembros de ${c.nombre} perderán acceso a este comercio. Sus otros comercios seguirán disponibles.`
                        : `Los miembros con acceso activo podrán volver a ingresar a ${c.nombre}.` }), _jsxs("fieldset", { disabled: busy, children: [_jsx("label", { htmlFor: "reason", children: "Motivo" }), _jsx("input", { id: "reason", name: "motivo", maxLength: 500, required: true, autoFocus: true }), _jsxs("div", { className: "form-actions", children: [_jsx("button", { className: "button secondary", type: "button", onClick: onClose, children: "Cancelar" }), _jsx("button", { className: "button primary", type: "submit", children: busy ? 'Guardando…' : 'Confirmar cambio' })] })] })] }) }));
}
