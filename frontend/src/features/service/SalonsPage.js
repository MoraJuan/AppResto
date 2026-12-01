import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { serviceApi } from './api';
import { useResource } from '../../shared/hooks/useResource';
import { ApiError, errorMessage } from '../../shared/api/client';
import { ErrorNotice, Loading } from '../../shared/ui/Feedback';
import { Modal } from '../../shared/ui/Modal';
const canConfigure = (role) => role === 'propietario' || role === 'encargado';
const cols = 8;
const rows = 6;
const occupied = (table) => Boolean(table.ocupada || table.pedido_abierto_id);
export function SalonsPage() {
    const commerce = useOutletContext();
    const { branchId = '' } = useParams();
    const location = useLocation();
    const allowed = canConfigure(commerce.rol);
    const [params, setParams] = useSearchParams();
    const load = useCallback((signal) => serviceApi.salons(commerce.id, branchId, signal), [commerce.id, branchId]);
    const resource = useResource(load);
    const salons = resource.data ?? [];
    const activeId = params.get('salon') || salons[0]?.id || '';
    const activeSalon = salons.find(salon => salon.id === activeId);
    const tables = activeSalon?.mesas ?? [];
    const [positions, setPositions] = useState({});
    const [planDirty, setPlanDirty] = useState(false);
    const [savingPlan, setSavingPlan] = useState(false);
    const [planError, setPlanError] = useState('');
    const [notice, setNotice] = useState('');
    const [salonName, setSalonName] = useState('');
    const [creatingSalon, setCreatingSalon] = useState(false);
    const [savingSalon, setSavingSalon] = useState(false);
    const [salonError, setSalonError] = useState('');
    const [editingSalon, setEditingSalon] = useState(false);
    const [tableEditor, setTableEditor] = useState(null);
    const [draggedId, setDraggedId] = useState('');
    const [invalidCell, setInvalidCell] = useState('');
    const branchBase = `/comercios/${commerce.id}/sucursales/${branchId}`;
    const orderedSalons = [...salons].sort((a, b) => a.orden - b.orden);
    const availableCells = useMemo(() => {
        const used = new Set(tables.map(table => `${positions[table.id]?.x ?? table.x ?? 0}:${positions[table.id]?.y ?? table.y ?? 0}`));
        return Array.from({ length: cols * rows }, (_, index) => ({ x: index % cols, y: Math.floor(index / cols) })).filter(cell => !used.has(`${cell.x}:${cell.y}`));
    }, [tables, positions]);
    useEffect(() => {
        if (!activeSalon)
            return;
        setPositions(Object.fromEntries(tables.map(table => [table.id, { x: table.x ?? 0, y: table.y ?? 0 }])));
        setPlanDirty(false);
        setPlanError('');
        setInvalidCell('');
    }, [activeSalon?.id, activeSalon?.version_plano, activeSalon?.mesas]);
    const chooseSalon = (id) => { const next = new URLSearchParams(params); next.set('salon', id); setParams(next); };
    const moveTable = (id, x, y) => {
        const moving = tables.find(table => table.id === id);
        const width = moving?.ancho ?? 1, height = moving?.alto ?? 1;
        if (x < 0 || y < 0 || x + width > cols || y + height > rows) {
            setInvalidCell('La mesa debe quedar completa dentro del plano de 8 × 6 posiciones.');
            return;
        }
        const collision = tables.some(table => {
            if (table.id === id)
                return false;
            const otherX = positions[table.id]?.x ?? table.x ?? 0, otherY = positions[table.id]?.y ?? table.y ?? 0;
            return x < otherX + (table.ancho ?? 1) && x + width > otherX && y < otherY + (table.alto ?? 1) && y + height > otherY;
        });
        if (collision) {
            setInvalidCell('Ese espacio se cruza con otra mesa. Elegí otra posición.');
            return;
        }
        setInvalidCell('');
        setPositions(current => ({ ...current, [id]: { x, y } }));
        setPlanDirty(true);
    };
    async function createSalon(event) {
        event.preventDefault();
        if (!allowed || savingSalon)
            return;
        setSavingSalon(true);
        setSalonError('');
        setNotice('');
        try {
            const created = await serviceApi.createSalon(commerce.id, branchId, { nombre: salonName.trim() });
            setSalonName('');
            setCreatingSalon(false);
            setNotice('Salón creado.');
            await resource.reload();
            chooseSalon(created.id);
        }
        catch (error) {
            setSalonError(errorMessage(error));
        }
        finally {
            setSavingSalon(false);
        }
    }
    async function updateSalon(event) {
        event.preventDefault();
        if (!activeSalon || savingSalon)
            return;
        const form = new FormData(event.currentTarget);
        setSavingSalon(true);
        setSalonError('');
        setNotice('');
        try {
            await serviceApi.updateSalon(commerce.id, branchId, activeSalon.id, { nombre: String(form.get('nombre')).trim(), activo: form.get('activo') === 'on' });
            setEditingSalon(false);
            setNotice('Salón actualizado.');
            resource.reload();
        }
        catch (error) {
            setSalonError(errorMessage(error));
        }
        finally {
            setSavingSalon(false);
        }
    }
    async function savePlan() {
        if (!activeSalon || savingPlan || !planDirty)
            return;
        setSavingPlan(true);
        setPlanError('');
        setNotice('');
        try {
            await serviceApi.saveFloorPlan(commerce.id, branchId, activeSalon.id, { version_esperada: activeSalon.version_plano, mesas: tables.map(table => ({ id: table.id, x: positions[table.id]?.x ?? table.x ?? 0, y: positions[table.id]?.y ?? table.y ?? 0 })) });
            setPlanDirty(false);
            setNotice('Distribución guardada.');
            resource.reload();
        }
        catch (error) {
            if (error instanceof ApiError && error.status === 409)
                setPlanError('El plano fue modificado por otra persona. Conservamos tus posiciones; compará con la versión actual antes de volver a guardar.');
            else
                setPlanError(errorMessage(error));
        }
        finally {
            setSavingPlan(false);
        }
    }
    function dropOnCell(event, x, y) { event.preventDefault(); if (draggedId)
        moveTable(draggedId, x, y); setDraggedId(''); }
    function keyboardMove(event, table) {
        const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
        if (!delta)
            return;
        event.preventDefault();
        const position = positions[table.id] ?? { x: table.x ?? 0, y: table.y ?? 0 };
        moveTable(table.id, position.x + delta[0], position.y + delta[1]);
    }
    const nextNumber = Math.max(0, ...tables.map(table => table.numero)) + 1;
    if (!allowed)
        return _jsxs("section", { className: "service-page", children: [_jsx("div", { className: "page-heading", children: _jsxs("div", { children: [_jsx("span", { className: "eyebrow", children: "CONFIGURACI\u00D3N" }), _jsx("h1", { children: "Salones y mesas" }), _jsx("p", { className: "muted", children: "Esta configuraci\u00F3n est\u00E1 disponible para propietario y encargado." })] }) }), _jsx(Link, { className: "button secondary", to: { pathname: `${branchBase}/mesas`, search: location.search }, children: "Volver a mesas" })] });
    return _jsxs("section", { className: "service-page salons-admin-page", children: [_jsx(Link, { className: "context-link", to: { pathname: `${branchBase}/mesas`, search: location.search }, children: "Volver al plano operativo" }), _jsxs("div", { className: "page-heading", children: [_jsxs("div", { children: [_jsx("span", { className: "eyebrow", children: "CONFIGURACI\u00D3N DE SUCURSAL" }), _jsx("h1", { children: "Salones y mesas" }), _jsx("p", { className: "muted", children: "Organiz\u00E1 las mesas en el plano. Guard\u00E1 los cambios para que el equipo los vea." })] }), _jsx("button", { className: "button primary", onClick: () => { setCreatingSalon(value => !value); setSalonError(''); }, children: creatingSalon ? 'Cancelar' : 'Nuevo salón' })] }), notice && _jsx("div", { className: "notice success", role: "status", children: notice }), salonError && _jsx(ErrorNotice, { message: salonError }), creatingSalon && _jsxs("form", { className: "panel salon-create-form", onSubmit: createSalon, children: [_jsxs("div", { children: [_jsx("label", { htmlFor: "new-salon-name", children: "Nombre del sal\u00F3n" }), _jsx("input", { id: "new-salon-name", autoFocus: true, maxLength: 120, required: true, value: salonName, onChange: event => setSalonName(event.target.value) })] }), _jsx("button", { className: "button primary", disabled: savingSalon || !salonName.trim(), children: savingSalon ? 'Creando…' : 'Crear salón' })] }), resource.loading && _jsx(Loading, { label: "Cargando salones\u2026" }), resource.error && _jsx(ErrorNotice, { message: resource.error, retry: resource.reload }), resource.data && salons.length === 0 && _jsxs("div", { className: "empty-state", children: [_jsx("h2", { children: "Todav\u00EDa no hay salones" }), _jsx("p", { children: "Cre\u00E1 un sal\u00F3n y despu\u00E9s agreg\u00E1 sus mesas." }), _jsx("button", { className: "button primary", onClick: () => setCreatingSalon(true), children: "Crear primer sal\u00F3n" })] }), activeSalon && _jsxs(_Fragment, { children: [_jsxs("div", { className: "salon-admin-toolbar", children: [_jsx("div", { className: "salon-tabs", role: "tablist", "aria-label": "Salones configurados", children: orderedSalons.map(salon => _jsxs("button", { type: "button", role: "tab", "aria-selected": salon.id === activeId, className: salon.id === activeId ? 'active' : '', onClick: () => chooseSalon(salon.id), children: [salon.nombre, !salon.activo ? ' · Inactivo' : ''] }, salon.id)) }), _jsxs("div", { className: "salon-admin-actions", children: [_jsx("button", { className: "button secondary", onClick: () => setEditingSalon(true), children: "Editar sal\u00F3n" }), _jsx("button", { className: "button secondary", onClick: () => setTableEditor('new'), disabled: !activeSalon.activo, children: "Agregar mesa" })] })] }), _jsxs("div", { className: "plan-toolbar", children: [_jsxs("div", { children: [_jsxs("strong", { children: [tables.length, " ", tables.length === 1 ? 'mesa' : 'mesas'] }), _jsxs("span", { className: "muted", children: [" \u00B7 Plano ", activeSalon.version_plano] }), planDirty && _jsx("span", { className: "badge pending", children: " Cambios sin guardar" })] }), _jsx("button", { className: "button primary", onClick: () => void savePlan(), disabled: !planDirty || savingPlan, children: savingPlan ? 'Guardando plano…' : 'Guardar distribución' })] }), planError && _jsxs("div", { className: "notice error", role: "alert", children: [_jsx("p", { children: planError }), activeSalon && _jsx("button", { className: "button secondary", onClick: () => { setPlanDirty(false); setPlanError(''); resource.reload(); }, children: "Descartar mis posiciones y cargar versi\u00F3n actual" })] }), invalidCell && _jsx("p", { className: "notice error", role: "alert", children: invalidCell }), _jsx("p", { className: "field-hint", children: "Arrastr\u00E1 una mesa a otra celda o us\u00E1 las flechas del teclado cuando la mesa est\u00E9 seleccionada. Las mesas ocupadas se mantienen en su lugar." }), _jsx("div", { className: "floor-editor", role: "grid", "aria-label": `Plano del salón ${activeSalon.nombre}`, children: Array.from({ length: rows }, (_, y) => Array.from({ length: cols }, (_, x) => {
                            const table = tables.find(item => (positions[item.id]?.x ?? item.x ?? 0) === x && (positions[item.id]?.y ?? item.y ?? 0) === y);
                            const covered = !table && tables.some(other => { const ox = positions[other.id]?.x ?? other.x ?? 0, oy = positions[other.id]?.y ?? other.y ?? 0; return x >= ox && x < ox + (other.ancho ?? 1) && y >= oy && y < oy + (other.alto ?? 1); });
                            return _jsx("div", { style: { gridColumn: `${x + 1} / span ${table?.ancho ?? 1}`, gridRow: `${y + 1} / span ${table?.alto ?? 1}`, zIndex: table ? 1 : undefined }, className: `floor-cell ${table ? 'has-table' : ''}${covered ? ' is-covered' : ''}`, role: "gridcell", "aria-label": table ? `Mesa ${table.numero} en posición ${x + 1}, ${y + 1} · ${table.ancho ?? 1} × ${table.alto ?? 1}` : `Posición libre ${x + 1}, ${y + 1}`, onDragOver: event => event.preventDefault(), onDrop: event => dropOnCell(event, x, y), children: table && _jsxs("div", { className: `editor-table ${occupied(table) ? 'occupied' : ''}`, draggable: !occupied(table), tabIndex: 0, role: "group", "aria-label": `Mesa ${table.numero}, posición ${x + 1}, ${y + 1}${occupied(table) ? ', ocupada, no se puede mover' : ''}`, onKeyDown: event => keyboardMove(event, table), onDragStart: () => setDraggedId(table.id), onDragEnd: () => setDraggedId(''), children: [_jsx("strong", { children: table.nombre || `Mesa ${table.numero}` }), _jsxs("span", { children: [table.ancho ?? 1, " \u00D7 ", table.alto ?? 1, " posiciones \u00B7 ", occupied(table) ? 'Ocupada' : `${table.capacidad} personas`] }), _jsx("button", { className: "icon-button edit-table-button", type: "button", "aria-label": `Editar mesa ${table.numero}`, onClick: event => { event.stopPropagation(); setTableEditor(table); }, children: "Editar" })] }) }, `${x}-${y}`);
                        })) }), tables.length > 0 && _jsxs("div", { className: "admin-table-list", children: [_jsx("h2", { children: "Mesas del sal\u00F3n" }), _jsx("div", { className: "table-grid", children: [...tables].sort((a, b) => a.numero - b.numero).map(table => _jsxs("article", { className: "panel admin-table-row", children: [_jsxs("div", { children: [_jsx("strong", { children: table.nombre || `Mesa ${table.numero}` }), _jsxs("p", { className: "small muted", children: ["Mesa ", table.numero, " \u00B7 ", table.capacidad, " personas \u00B7 Plano ", table.ancho ?? 1, " \u00D7 ", table.alto ?? 1, " \u00B7 ", occupied(table) ? 'Ocupada' : table.estado_servicio] })] }), _jsx("button", { className: "button secondary", onClick: () => setTableEditor(table), disabled: occupied(table), children: "Editar" })] }, table.id)) })] })] }), editingSalon && activeSalon && _jsx(Modal, { title: `Editar salón ${activeSalon.nombre}`, onClose: () => setEditingSalon(false), busy: savingSalon, children: _jsxs("form", { onSubmit: updateSalon, children: [salonError && _jsx(ErrorNotice, { message: salonError }), _jsx("label", { htmlFor: "edit-salon-name", children: "Nombre" }), _jsx("input", { id: "edit-salon-name", name: "nombre", defaultValue: activeSalon.nombre, maxLength: 120, required: true }), _jsxs("label", { className: "check-field", children: [_jsx("input", { type: "checkbox", name: "activo", defaultChecked: activeSalon.activo, disabled: tables.some(occupied) }), "Sal\u00F3n habilitado"] }), tables.some(occupied) && _jsx("p", { className: "field-hint", children: "No se puede desactivar un sal\u00F3n con atenciones abiertas." }), _jsxs("div", { className: "form-actions", children: [_jsx("button", { type: "button", className: "button secondary", onClick: () => setEditingSalon(false), children: "Cancelar" }), _jsx("button", { className: "button primary", disabled: savingSalon, children: "Guardar cambios" })] })] }) }), tableEditor && activeSalon && _jsx(TableEditor, { commerceId: commerce.id, branchId: branchId, salon: activeSalon, table: tableEditor === 'new' ? undefined : tableEditor, nextNumber: nextNumber, initialCell: availableCells[0], cells: [...availableCells, ...(tableEditor !== 'new' ? [{ x: tableEditor.x ?? 0, y: tableEditor.y ?? 0 }] : [])], onClose: () => setTableEditor(null), onSaved: created => { setTableEditor(null); setNotice(created ? 'Mesa creada.' : 'Mesa actualizada.'); resource.reload(); } }, tableEditor === 'new' ? `new-${activeSalon.id}` : tableEditor.id)] });
}
function TableEditor({ commerceId, branchId, salon, table, nextNumber, initialCell, cells, onClose, onSaved }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [uncertain, setUncertain] = useState(false);
    async function submit(event) {
        event.preventDefault();
        if (busy)
            return;
        const data = new FormData(event.currentTarget);
        const body = { numero: Number(data.get('numero')), capacidad: Number(data.get('capacidad')), estado_servicio: String(data.get('estado_servicio')), activo: data.get('activo') === 'on', salon_id: salon.id, nombre: String(data.get('nombre')).trim() || null, x: Number(data.get('x')), y: Number(data.get('y')) };
        setBusy(true);
        setError('');
        try {
            if (table)
                await serviceApi.updateTable(commerceId, branchId, table.id, body);
            else
                await serviceApi.createTable(commerceId, branchId, body);
            onSaved(!table);
        }
        catch (reason) {
            setUncertain(reason instanceof ApiError && (reason.status === 0 || reason.status >= 500));
            setError(errorMessage(reason));
        }
        finally {
            setBusy(false);
        }
    }
    return _jsx(Modal, { title: table ? `Editar mesa ${table.numero}` : 'Agregar mesa', onClose: onClose, busy: busy, children: _jsxs("form", { onSubmit: submit, children: [error && _jsx(ErrorNotice, { message: error }), _jsxs("fieldset", { disabled: busy, children: [_jsx("label", { htmlFor: "admin-table-number", children: "N\u00FAmero de mesa" }), _jsx("input", { id: "admin-table-number", name: "numero", type: "number", min: "1", step: "1", defaultValue: table?.numero ?? nextNumber, required: true, autoFocus: true }), _jsxs("label", { htmlFor: "admin-table-name", children: ["Nombre ", _jsx("span", { className: "optional", children: "(opcional)" })] }), _jsx("input", { id: "admin-table-name", name: "nombre", maxLength: 120, defaultValue: table?.nombre ?? '' }), _jsx("label", { htmlFor: "admin-table-capacity", children: "Capacidad" }), _jsx("input", { id: "admin-table-capacity", name: "capacidad", type: "number", min: "1", max: "1000", step: "1", defaultValue: table?.capacidad ?? 2, required: true }), _jsx("label", { htmlFor: "admin-table-service", children: "Estado de servicio" }), _jsxs("select", { id: "admin-table-service", name: "estado_servicio", defaultValue: table?.estado_servicio ?? 'habilitada', children: [_jsx("option", { value: "habilitada", children: "Habilitada" }), _jsx("option", { value: "limpieza", children: "Limpieza" }), _jsx("option", { value: "fuera_servicio", children: "Fuera de servicio" })] }), _jsx("label", { htmlFor: "admin-table-cell", children: "Posici\u00F3n del plano" }), _jsx("select", { id: "admin-table-cell", name: "position", defaultValue: `${table?.x ?? initialCell?.x ?? 0}:${table?.y ?? initialCell?.y ?? 0}`, onChange: event => { const [x, y] = event.target.value.split(':'); const form = event.currentTarget.form; if (form) {
                                form.elements.namedItem('x').value = x;
                                form.elements.namedItem('y').value = y;
                            } }, children: cells.map(cell => _jsxs("option", { value: `${cell.x}:${cell.y}`, children: ["Fila ", cell.y + 1, " \u00B7 Columna ", cell.x + 1] }, `${cell.x}:${cell.y}`)) }), _jsx("input", { type: "hidden", name: "x", defaultValue: table?.x ?? initialCell?.x ?? 0 }), _jsx("input", { type: "hidden", name: "y", defaultValue: table?.y ?? initialCell?.y ?? 0 }), _jsxs("label", { className: "check-field", children: [_jsx("input", { type: "checkbox", name: "activo", defaultChecked: table?.activo ?? true }), "Mesa habilitada"] }), uncertain && _jsx("p", { className: "field-hint", children: "La operaci\u00F3n puede haberse guardado. Reintent\u00E1 con los mismos datos para conservar la clave y el cuerpo." }), _jsxs("div", { className: "form-actions", children: [_jsx("button", { type: "button", className: "button secondary", onClick: onClose, children: "Cancelar" }), _jsx("button", { className: "button primary", children: busy ? 'Guardando…' : uncertain ? 'Reintentar guardado' : table ? 'Guardar cambios' : 'Crear mesa' })] })] })] }) });
}
