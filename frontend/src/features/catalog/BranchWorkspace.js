import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { useSession } from '../auth/SessionProvider';
import { catalogApi } from './api';
import { useResource } from '../../shared/hooks/useResource';
import { useCommerceEvents } from '../../shared/sync/useCommerceEvents';
import { ApiError, errorMessage } from '../../shared/api/client';
import { Breadcrumbs, WorkspaceSidebar } from '../../shared/ui/WorkspaceNavigation';
import { ErrorNotice, Loading } from '../../shared/ui/Feedback';
import { Modal } from '../../shared/ui/Modal';
import { formatUnitPrice, normalizeMoneyInput } from '../../shared/money';
import { invalidateBranchResources } from '../service/useBranchRefresh';
import { serviceApi } from '../service/api';
const sharedWarning = 'Las categorías, productos y presentaciones se comparten entre las sucursales de este comercio.';
export function BranchWorkspace() {
    const commerce = useOutletContext();
    const { branchId = '' } = useParams();
    return _jsx(Workspace, { commerce: commerce, branchId: branchId }, `${commerce.id}:${branchId}`);
}
function Workspace({ commerce, branchId }) {
    const { session, logout } = useSession();
    const load = useCallback((signal) => catalogApi.load(commerce.id, branchId, signal), [commerce.id, branchId]);
    const resource = useResource(load);
    useCommerceEvents(commerce.id, branchId, () => { resource.reload(); invalidateBranchResources(commerce.id, branchId); });
    const [editor, setEditor] = useState(null);
    const [search, setSearch] = useState('');
    const [category, setCategory] = useState('');
    const [availability, setAvailability] = useState('all');
    const [searchParams, setSearchParams] = useSearchParams();
    const location = useLocation();
    const branchPath = `/comercios/${commerce.id}/sucursales/${branchId}`;
    const isCatalog = location.pathname === branchPath;
    const section = searchParams.get('vista') === 'categorias' ? 'categories' : searchParams.get('vista') === 'cocina' ? 'kitchen' : 'products';
    const setSection = (value) => { const next = new URLSearchParams(searchParams); next.set('vista', value === 'categories' ? 'categorias' : value === 'kitchen' ? 'cocina' : 'productos'); setSearchParams(next); };
    const [notice, setNotice] = useState('');
    const [exitError, setExitError] = useState('');
    const [exiting, setExiting] = useState(false);
    const canManage = commerce.rol === 'propietario' || commerce.rol === 'encargado';
    const canCharge = canManage || commerce.rol === 'cajero';
    const main = useRef(null);
    useEffect(() => { main.current?.focus(); }, []);
    const data = resource.data;
    const offerFor = (id) => data?.ofertas.find(o => o.variante_id === id);
    const statusFor = (id) => { const offer = offerFor(id); return !offer ? 'unconfigured' : offer.disponibilidad_efectiva ? 'available' : 'unavailable'; };
    const statusLabel = (id) => ({ unconfigured: 'Sin configurar', available: 'Disponible', unavailable: 'No disponible' })[statusFor(id)];
    const products = data?.productos.filter(p => (!category || p.categoria_id === category) && `${p.nombre} ${p.variantes.map(v => v.nombre).join(' ')}`.toLocaleLowerCase('es').includes(search.toLocaleLowerCase('es')) && (availability === 'all' || p.variantes.some(v => statusFor(v.id) === availability))) ?? [];
    const exit = async () => { setExiting(true); setExitError(''); try {
        await logout();
    }
    catch (e) {
        setExitError(errorMessage(e));
    }
    finally {
        setExiting(false);
    } };
    const open = (value) => { setNotice(''); setEditor(value); };
    return _jsxs("div", { className: "app-shell branch-workspace", children: [_jsx("a", { className: "skip-link", href: "#branch-main", children: "Ir al contenido" }), _jsxs(WorkspaceSidebar, { software: true, children: [_jsxs("nav", { "aria-label": "Navegaci\u00F3n del software", children: [_jsxs("div", { className: "navigation-group", children: [_jsx("p", { className: "sidebar-label", children: "OPERACI\u00D3N" }), _jsx(Link, { className: location.pathname.includes('/mesas') ? 'active' : '', "aria-current": location.pathname.includes('/mesas') ? 'page' : undefined, to: { pathname: `${branchPath}/mesas`, search: location.search }, children: "Mesas" }), _jsx(Link, { className: location.pathname.includes('/pedidos') ? 'active' : '', "aria-current": location.pathname.includes('/pedidos') ? 'page' : undefined, to: { pathname: `${branchPath}/pedidos`, search: location.search }, children: "Pedidos" }), _jsx(Link, { className: location.pathname.endsWith('/cocina') ? 'active' : '', "aria-current": location.pathname.endsWith('/cocina') ? 'page' : undefined, to: { pathname: `${branchPath}/cocina`, search: location.search }, children: "Cocina" })] }), canCharge && _jsxs("div", { className: "navigation-group", children: [_jsx("p", { className: "sidebar-label", children: "VENTAS Y CAJA" }), _jsx(Link, { className: location.pathname.includes('/cobros') ? 'active' : '', "aria-current": location.pathname.includes('/cobros') ? 'page' : undefined, to: { pathname: `${branchPath}/cobros`, search: location.search }, children: "Cobros" }), _jsx(Link, { className: location.pathname.includes('/ventas') ? 'active' : '', "aria-current": location.pathname.includes('/ventas') ? 'page' : undefined, to: { pathname: `${branchPath}/ventas`, search: location.search }, children: "Ventas" }), _jsx(Link, { className: location.pathname.includes('/caja') ? 'active' : '', "aria-current": location.pathname.includes('/caja') ? 'page' : undefined, to: { pathname: `${branchPath}/caja`, search: location.search }, children: "Caja" })] }), _jsxs("div", { className: "navigation-group", children: [_jsx("p", { className: "sidebar-label", children: "GESTI\u00D3N" }), _jsx(Link, { className: isCatalog ? 'active' : '', "aria-current": isCatalog ? 'page' : undefined, to: { pathname: branchPath, search: location.search }, children: "Cat\u00E1logo" }), _jsx(Link, { className: location.pathname.endsWith('/stock') ? 'active' : '', "aria-current": location.pathname.endsWith('/stock') ? 'page' : undefined, to: { pathname: `${branchPath}/stock`, search: location.search }, children: "Stock" }), _jsx(Link, { className: location.pathname.endsWith('/clientes') ? 'active' : '', "aria-current": location.pathname.endsWith('/clientes') ? 'page' : undefined, to: { pathname: `${branchPath}/clientes`, search: location.search }, children: "Clientes y proveedores" })] }), canManage && _jsxs("div", { className: "navigation-group", children: [_jsx("p", { className: "sidebar-label", children: "Configuraci\u00F3n" }), _jsx(Link, { className: location.pathname.endsWith('/configuracion-mesas') ? 'active' : '', "aria-current": location.pathname.endsWith('/configuracion-mesas') ? 'page' : undefined, to: { pathname: `${branchPath}/configuracion-mesas`, search: location.search }, children: "Salones y mesas" })] }), "   "] }), _jsx("div", { className: "sidebar-foot", children: _jsx(Link, { to: `/comercios/${commerce.id}/sucursales`, children: "Volver a administraci\u00F3n" }) })] }), _jsxs("div", { className: "workspace", children: [_jsxs("header", { className: "topbar", children: [_jsxs("div", { children: [_jsx("span", { className: "small muted", children: "SOFTWARE \u00B7 SUCURSAL" }), _jsxs("strong", { children: [commerce.nombre, " \u00B7 ", data?.sucursal.nombre ?? (resource.error ? 'No disponible' : 'Cargando…')] }), _jsx(Link, { className: "context-link", to: `/comercios/${commerce.id}/sucursales`, children: "Cambiar sucursal" })] }), _jsxs("div", { className: "account", children: [_jsx("span", { className: "account-name", children: session?.usuario.nombre }), _jsx("button", { className: "button secondary", disabled: exiting, onClick: exit, children: exiting ? 'Saliendo…' : 'Cerrar sesión' })] })] }), _jsx("main", { id: "branch-main", className: "main-content", tabIndex: -1, ref: main, children: !isCatalog ? _jsx(Outlet, { context: commerce }) : _jsxs(_Fragment, { children: [_jsxs(Breadcrumbs, { children: [_jsx(Link, { to: "/comercios", children: "Mis comercios" }), _jsx("span", { "aria-hidden": "true", children: "/" }), _jsx(Link, { to: `/comercios/${commerce.id}/sucursales`, children: commerce.nombre }), _jsx("span", { "aria-hidden": "true", children: "/" }), _jsx(Link, { to: `/comercios/${commerce.id}/sucursales`, children: "Sucursales" }), _jsx("span", { "aria-hidden": "true", children: "/" }), _jsx("span", { children: data?.sucursal.nombre ?? 'Sucursal' }), _jsx("span", { "aria-hidden": "true", children: "/" }), _jsx("span", { children: "Cat\u00E1logo" }), _jsx("span", { "aria-hidden": "true", children: "/" }), _jsx("span", { "aria-current": "page", children: section === 'categories' ? 'Categorías' : section === 'kitchen' ? 'Cocina' : 'Productos' })] }), exitError && _jsx(ErrorNotice, { message: exitError }), _jsxs("div", { className: "page-heading", children: [_jsxs("div", { children: [_jsx("span", { className: "eyebrow", children: "CARTA Y PRODUCTOS" }), _jsx("h1", { children: "Cat\u00E1logo de la sucursal" }), _jsxs("p", { className: "muted", children: ["Precios, opciones y sectores de preparaci\u00F3n de ", data?.sucursal.nombre ?? 'este local', "."] })] }), canManage && data && section !== 'kitchen' && _jsx("button", { className: "button primary", onClick: () => open(section === 'categories' ? { kind: 'category' } : { kind: 'product' }), children: section === 'categories' ? 'Nueva categoría' : 'Nuevo producto' })] }), notice && _jsx("div", { className: "notice success", role: "status", children: notice }), resource.loading && _jsx(Loading, { label: "Cargando cat\u00E1logo\u2026" }), resource.error && _jsxs(_Fragment, { children: [_jsx(ErrorNotice, { message: resource.error, retry: resource.reload }), _jsx(Link, { className: "button secondary", to: `/comercios/${commerce.id}/sucursales`, children: "Volver a sucursales" })] }), data && _jsxs(_Fragment, { children: [_jsxs("div", { className: "catalog-tabs", role: "group", "aria-label": "Vista del cat\u00E1logo", children: [_jsx("button", { className: `button ${section === 'products' ? 'primary' : 'secondary'}`, "aria-pressed": section === 'products', onClick: () => setSection('products'), children: "Productos" }), _jsx("button", { className: `button ${section === 'categories' ? 'primary' : 'secondary'}`, "aria-pressed": section === 'categories', onClick: () => setSection('categories'), children: "Categor\u00EDas" }), _jsx("button", { className: `button ${section === 'kitchen' ? 'primary' : 'secondary'}`, "aria-pressed": section === 'kitchen', onClick: () => setSection('kitchen'), children: "Sectores de cocina" })] }), section === 'categories' ? _jsxs(_Fragment, { children: [_jsxs("p", { className: "muted", children: [sharedWarning, " Se permite un nivel de subcategor\u00EDas."] }), _jsx("div", { className: "catalog-grid", children: data.categorias.map(c => _jsxs("article", { className: "panel", children: [_jsx("span", { className: "badge", children: c.activo ? 'Activa' : 'Inactiva' }), _jsx("h2", { children: c.categoria_padre_id ? `↳ ${c.nombre}` : c.nombre }), _jsx("p", { className: "muted", children: c.categoria_padre_id ? `Subcategoría de ${data.categorias.find(parent => parent.id === c.categoria_padre_id)?.nombre ?? 'categoría'}` : `Orden: ${c.orden}` }), canManage && _jsx("button", { className: "button secondary", "aria-label": `Editar categoría ${c.nombre}`, onClick: () => open({ kind: 'category', value: c }), children: "Editar categor\u00EDa" })] }, c.id)) }), !data.categorias.length && _jsxs("div", { className: "empty-state", children: [_jsx("h2", { children: "Todav\u00EDa no hay categor\u00EDas" }), _jsx("p", { children: canManage ? 'Creá una categoría para organizar tus productos.' : 'El propietario o encargado puede cargar el catálogo.' })] })] }) : section === 'kitchen' ? _jsx(KitchenSectorAdmin, { commerceId: commerce.id, branchId: branchId, canManage: canManage, onSaved: () => { resource.reload(); invalidateBranchResources(commerce.id, branchId); } }) : _jsxs(_Fragment, { children: [_jsxs("div", { className: "catalog-filters", children: [_jsxs("div", { children: [_jsx("label", { htmlFor: "catalog-search", children: "Buscar producto" }), _jsx("input", { id: "catalog-search", type: "search", value: search, onChange: e => setSearch(e.target.value), placeholder: "Nombre o presentaci\u00F3n" })] }), _jsxs("div", { children: [_jsx("label", { htmlFor: "catalog-category", children: "Categor\u00EDa" }), _jsxs("select", { id: "catalog-category", value: category, onChange: e => setCategory(e.target.value), children: [_jsx("option", { value: "", children: "Todas las categor\u00EDas" }), data.categorias.map(c => _jsxs("option", { value: c.id, children: [c.nombre, !c.activo ? ' (inactiva)' : ''] }, c.id))] })] }), _jsxs("div", { children: [_jsx("label", { htmlFor: "catalog-availability", children: "Disponibilidad" }), _jsxs("select", { id: "catalog-availability", value: availability, onChange: e => setAvailability(e.target.value), children: [_jsx("option", { value: "all", children: "Todos los estados" }), _jsx("option", { value: "available", children: "Disponible" }), _jsx("option", { value: "unavailable", children: "No disponible" }), _jsx("option", { value: "unconfigured", children: "Sin configurar" })] })] })] }), _jsx("div", { className: "catalog-grid", children: products.map(p => _jsxs("article", { className: "catalog-product panel", children: [_jsxs("div", { className: "catalog-product-heading", children: [_jsxs("div", { children: [_jsx("span", { className: "eyebrow", children: data.categorias.find(c => c.id === p.categoria_id)?.nombre }), _jsx("h2", { children: p.nombre })] }), _jsx("span", { className: "badge", children: p.activo ? p.tipo === 'elaborado' ? 'Elaborado' : p.tipo === 'combo' ? 'Combo' : 'Reventa' : 'Inactivo' })] }), p.descripcion && _jsx("p", { className: "muted", children: p.descripcion }), _jsxs("div", { className: "catalog-column-labels", children: [_jsx("span", { children: "Presentaciones" }), _jsxs("span", { children: ["Precio y disponibilidad \u00B7 ", data.sucursal.nombre] })] }), _jsx("div", { className: "catalog-variants", children: p.variantes.map(v => _jsxs("div", { className: "catalog-variant", children: [_jsxs("div", { children: [_jsxs("strong", { children: [v.nombre, !v.activo ? ' · Inactiva' : ''] }), _jsxs("span", { className: "small muted", children: [v.unidad, v.sku ? ` · ${v.sku}` : ''] })] }), _jsxs("div", { className: "catalog-offer", children: [_jsx("strong", { children: offerFor(v.id) ? formatUnitPrice(commerce.moneda, offerFor(v.id).precio) : '—' }), _jsx("span", { className: `catalog-status ${statusFor(v.id)}`, children: statusLabel(v.id) })] }), canManage && _jsxs("div", { className: "catalog-actions", children: [_jsx("button", { className: "button secondary", "aria-label": `Precio y disponibilidad de ${p.nombre} ${v.nombre}`, onClick: () => open({ kind: 'offer', product: p, variant: v }), children: "Precio y disponibilidad" }), _jsx("button", { className: "button secondary", "aria-label": `Editar presentación ${p.nombre} ${v.nombre}`, onClick: () => open({ kind: 'variant', product: p, value: v }), children: "Editar presentaci\u00F3n" })] })] }, v.id)) }), _jsx(ProductModifierConfig, { groups: (data.grupos_modificadores ?? []).filter(group => group.producto_id === p.id) }), p.tipo === 'combo' && _jsx(ComboComponentConfig, { product: p, products: data.productos, canManage: canManage, commerceId: commerce.id, branchId: branchId, onSaved: () => { resource.reload(); invalidateBranchResources(commerce.id, branchId); } }), _jsxs("div", { className: "catalog-actions", children: [_jsx("button", { className: "button secondary", "aria-pressed": Boolean(p.favorito), disabled: p.favorito === undefined, "aria-label": `${p.favorito ? 'Quitar de' : 'Marcar como'} favoritos ${p.nombre}`, onClick: async () => { try {
                                                                            await catalogApi.setFavorite(commerce.id, branchId, p.id, !p.favorito);
                                                                            setNotice(p.favorito ? 'Producto quitado de favoritos.' : 'Producto agregado a favoritos.');
                                                                            resource.reload();
                                                                        }
                                                                        catch (error) {
                                                                            setExitError(errorMessage(error));
                                                                        } }, children: p.favorito ? '★ Favorito' : '☆ Marcar favorito' }), canManage && _jsxs(_Fragment, { children: [_jsx("button", { className: "button secondary", "aria-label": `Editar producto ${p.nombre}`, onClick: () => open({ kind: 'product', value: p }), children: "Editar producto" }), _jsx("button", { className: "button secondary", "aria-label": `Agregar presentación a ${p.nombre}`, onClick: () => open({ kind: 'variant', product: p }), children: "Agregar presentaci\u00F3n" })] })] })] }, p.id)) }), !products.length && _jsxs("div", { className: "empty-state", children: [_jsx("h2", { children: data.productos.length ? 'No encontramos productos' : 'Todavía no hay productos' }), _jsx("p", { children: data.productos.length ? 'Revisá la búsqueda y los filtros.' : canManage ? 'Creá categorías y productos para preparar la carta de este local.' : 'El propietario o encargado puede cargar el catálogo.' })] })] })] }), editor && data && _jsx(CatalogForm, { editor: editor, data: data, commerceId: commerce.id, branchId: branchId, onClose: () => setEditor(null), onSaved: () => { setEditor(null); setNotice('Cambios guardados.'); resource.reload(); } }, JSON.stringify(editor))] }) })] })] });
}
function ProductModifierConfig({ groups }) {
    if (!groups.length)
        return null;
    return _jsxs("section", { className: "modifier-admin", children: [_jsx("div", { className: "modifier-admin-heading", children: _jsx("h3", { children: "Opciones del producto" }) }), groups.sort((a, b) => a.orden - b.orden).map(group => _jsx("div", { className: "modifier-admin-row", children: _jsxs("div", { children: [_jsx("strong", { children: group.nombre }), _jsxs("span", { className: "small muted", children: [group.min_selecciones, "\u2013", group.max_selecciones, " opciones \u00B7 ", group.opciones.filter(option => option.activo).length, " activas"] })] }) }, group.id))] });
}
function ComboComponentConfig({ product, products, canManage, commerceId, branchId, onSaved }) {
    const [version, setVersion] = useState(product.combo_version);
    const [components, setComponents] = useState(() => (product.componentes_combo ?? []).map(component => ({ variante_id: component.variante_id, cantidad: component.cantidad })));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const variants = products.filter(candidate => candidate.id !== product.id && candidate.tipo !== 'combo' && candidate.activo).flatMap(candidate => candidate.variantes.filter(variant => variant.activo).map(variant => ({ id: variant.id, label: `${candidate.nombre} · ${variant.nombre}` })));
    async function save(event) {
        event.preventDefault();
        if (version === undefined || !components.length || new Set(components.map(component => component.variante_id)).size !== components.length || components.some(component => !component.variante_id || !/^\d+(?:[.,]\d{1,6})?$/.test(component.cantidad) || Number(component.cantidad.replace(',', '.')) <= 0)) {
            setError('Elegí componentes distintos y cantidades mayores que cero.');
            return;
        }
        setBusy(true);
        setError('');
        try {
            const result = await catalogApi.setComboComponents(commerceId, branchId, product.id, version, components.map(component => ({ ...component, cantidad: component.cantidad.replace(',', '.') })));
            setVersion(result.combo_version);
            setComponents(result.componentes.map(component => ({ variante_id: component.variante_id, cantidad: component.cantidad })));
            onSaved();
        }
        catch (cause) {
            setError(errorMessage(cause));
        }
        finally {
            setBusy(false);
        }
    }
    return _jsxs("section", { className: "modifier-admin", children: [_jsxs("div", { className: "modifier-admin-heading", children: [_jsx("h3", { children: "Componentes del combo" }), version !== undefined && _jsxs("span", { className: "small muted", children: ["Versi\u00F3n ", version] })] }), product.componentes_combo?.length ? _jsx("ul", { children: product.componentes_combo.map((component, index) => _jsxs("li", { children: [component.cantidad, " \u00D7 ", component.nombre] }, `${component.variante_id}-${index}`)) }) : _jsx("p", { className: "small muted", children: "El combo todav\u00EDa no tiene componentes." }), canManage && _jsxs("form", { onSubmit: save, children: [_jsx("p", { className: "small muted", children: "La composici\u00F3n se guarda para las pr\u00F3ximas rondas. Los consumos confirmados conservan su snapshot." }), error && _jsx(ErrorNotice, { message: error }), components.map((component, index) => _jsxs("div", { className: "modifier-option-admin", children: [_jsxs("label", { children: ["Producto y presentaci\u00F3n", _jsxs("select", { "aria-label": `Componente ${index + 1}`, value: component.variante_id, onChange: event => setComponents(current => current.map((item, at) => at === index ? { ...item, variante_id: event.target.value } : item)), required: true, children: [_jsx("option", { value: "", children: "Eleg\u00ED un componente" }), variants.filter(variant => variant.id === component.variante_id || !components.some((other, at) => at !== index && other.variante_id === variant.id)).map(variant => _jsx("option", { value: variant.id, children: variant.label }, variant.id))] })] }), _jsxs("label", { children: ["Cantidad por combo", _jsx("input", { "aria-label": `Cantidad componente ${index + 1}`, inputMode: "decimal", pattern: "\\d+(\\.\\d{1,6})?", value: component.cantidad, onChange: event => setComponents(current => current.map((item, at) => at === index ? { ...item, cantidad: event.target.value } : item)), required: true })] }), _jsx("button", { type: "button", className: "text-button", onClick: () => setComponents(current => current.filter((_, at) => at !== index)), children: "Quitar" })] }, index)), _jsxs("div", { className: "modifier-option-admin-heading", children: [_jsx("button", { type: "button", className: "text-button", onClick: () => setComponents(current => [...current, { variante_id: '', cantidad: '1' }]), children: "Agregar componente" }), _jsx("button", { className: "button secondary", disabled: busy || version === undefined || !components.length, children: busy ? 'Guardando…' : 'Guardar componentes' })] })] })] });
}
function KitchenSectorAdmin({ commerceId, branchId, canManage, onSaved }) {
    const load = useCallback((signal) => serviceApi.kitchenSectors(commerceId, branchId, signal), [commerceId, branchId]);
    const sectors = useResource(load);
    const catalogLoad = useCallback((signal) => catalogApi.load(commerceId, branchId, signal), [commerceId, branchId]);
    const catalog = useResource(catalogLoad);
    const [name, setName] = useState('');
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [mapping, setMapping] = useState({});
    useEffect(() => {
        if (catalog.data)
            setMapping(Object.fromEntries(catalog.data.productos.map(product => [product.id, product.sector_id ?? ''])));
    }, [catalog.data]);
    async function createSector(event) {
        event.preventDefault();
        if (!canManage || busy)
            return;
        setBusy('new');
        setError('');
        setNotice('');
        try {
            await serviceApi.createKitchenSector(commerceId, branchId, { nombre: name.trim(), activo: true });
            setName('');
            setNotice('Sector creado.');
            sectors.reload();
            onSaved();
        }
        catch (cause) {
            setError(errorMessage(cause));
        }
        finally {
            setBusy('');
        }
    }
    async function saveSector(sector, values) {
        if (!canManage || busy)
            return;
        setBusy(sector.id);
        setError('');
        setNotice('');
        try {
            await serviceApi.updateKitchenSector(commerceId, branchId, sector.id, { ...values, version_esperada: sector.version });
            setNotice('Sector actualizado.');
            sectors.reload();
            onSaved();
        }
        catch (cause) {
            setError(errorMessage(cause));
        }
        finally {
            setBusy('');
        }
    }
    async function saveMapping(product) {
        if (!canManage || busy || product.sector_version === undefined)
            return;
        setBusy(product.id);
        setError('');
        setNotice('');
        try {
            await serviceApi.assignProductSector(commerceId, branchId, product.id, { sector_id: mapping[product.id] || null, version_esperada: product.sector_version });
            setNotice(`Sector de ${product.nombre} actualizado.`);
            catalog.reload();
            onSaved();
        }
        catch (cause) {
            setError(errorMessage(cause));
        }
        finally {
            setBusy('');
        }
    }
    const rows = catalog.data?.productos.filter(product => product.activo) ?? [];
    return _jsxs("section", { className: "kitchen-sector-admin", children: [_jsx("div", { className: "page-heading", children: _jsxs("div", { children: [_jsx("h2", { children: "Sectores de preparaci\u00F3n" }), _jsx("p", { className: "muted", children: "Organiz\u00E1 las comandas por \u00E1rea. Cada ronda conserva el sector que ten\u00EDa al confirmarse." })] }) }), error && _jsx(ErrorNotice, { message: error, retry: () => { sectors.reload(); catalog.reload(); } }), notice && _jsx("div", { className: "notice success", role: "status", children: notice }), sectors.loading && _jsx(Loading, { label: "Cargando sectores\u2026" }), sectors.error && _jsx(ErrorNotice, { message: sectors.error, retry: sectors.reload }), canManage && _jsxs("form", { className: "panel kitchen-sector-create", onSubmit: createSector, children: [_jsxs("div", { children: [_jsx("label", { htmlFor: "new-kitchen-sector", children: "Nombre del sector" }), _jsx("input", { id: "new-kitchen-sector", value: name, onChange: event => setName(event.target.value), maxLength: 80, required: true })] }), _jsx("button", { className: "button primary", disabled: Boolean(busy) || !name.trim(), children: busy === 'new' ? 'Guardando…' : 'Crear sector' })] }), sectors.data && _jsx("div", { className: "catalog-grid", children: sectors.data.sectores.map(sector => _jsxs("form", { className: "panel kitchen-sector-card", onSubmit: event => { event.preventDefault(); const form = new FormData(event.currentTarget); void saveSector(sector, { nombre: String(form.get('nombre')).trim(), activo: form.get('activo') === 'on' }); }, children: [_jsxs("div", { children: [_jsx("label", { htmlFor: `sector-name-${sector.id}`, children: "Nombre" }), _jsx("input", { id: `sector-name-${sector.id}`, name: "nombre", defaultValue: sector.nombre, maxLength: 80, required: true })] }), _jsxs("label", { className: "check-field", children: [_jsx("input", { type: "checkbox", name: "activo", defaultChecked: sector.activo }), "Sector activo"] }), canManage && _jsx("button", { className: "button secondary", disabled: Boolean(busy), children: busy === sector.id ? 'Guardando…' : 'Guardar sector' })] }, sector.id)) }), catalog.loading && _jsx(Loading, { label: "Cargando productos\u2026" }), catalog.error && _jsx(ErrorNotice, { message: catalog.error, retry: catalog.reload }), catalog.data && _jsxs("section", { className: "kitchen-product-sector", children: [_jsxs("div", { className: "panel-heading", children: [_jsx("h3", { children: "Sector por producto" }), _jsx("span", { className: "small muted", children: "Las rondas nuevas usar\u00E1n esta asignaci\u00F3n." })] }), rows.length ? _jsx("div", { className: "financial-table-wrap", children: _jsxs("table", { className: "financial-table", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Producto" }), _jsx("th", { children: "Sector" }), canManage && _jsx("th", { children: "Acci\u00F3n" })] }) }), _jsx("tbody", { children: rows.map(product => _jsxs("tr", { children: [_jsx("td", { children: product.nombre }), _jsx("td", { children: product.sector_version === undefined ? _jsx("span", { className: "small muted", children: "Asignaci\u00F3n no disponible desde el servidor" }) : _jsxs("select", { "aria-label": `Sector de ${product.nombre}`, value: mapping[product.id] ?? '', onChange: event => setMapping(value => ({ ...value, [product.id]: event.target.value })), children: [_jsx("option", { value: "", children: "Sin sector" }), (sectors.data?.sectores ?? []).filter(sector => sector.activo).map(sector => _jsx("option", { value: sector.id, children: sector.nombre }, sector.id))] }) }), canManage && _jsx("td", { children: product.sector_version !== undefined && _jsx("button", { className: "button secondary", disabled: Boolean(busy) || mapping[product.id] === (product.sector_id ?? ''), onClick: () => void saveMapping(product), children: busy === product.id ? 'Guardando…' : 'Guardar' }) })] }, product.id)) })] }) }) : _jsx("p", { className: "muted", children: "No hay productos activos para asignar." })] })] });
}
function CatalogForm({ editor, data, commerceId, branchId, onClose, onSaved }) {
    const value = 'value' in editor ? editor.value : undefined;
    const [name, setName] = useState(value?.nombre ?? '');
    const [active, setActive] = useState(value?.activo ?? true);
    const [order, setOrder] = useState(editor.kind === 'category' ? String(editor.value?.orden ?? 0) : '0');
    const [parentCategory, setParentCategory] = useState(editor.kind === 'category' ? editor.value?.categoria_padre_id ?? '' : '');
    const [category, setCategory] = useState(editor.kind === 'product' ? editor.value?.categoria_id ?? data.categorias.find(c => c.activo)?.id ?? '' : '');
    const [description, setDescription] = useState(editor.kind === 'product' ? editor.value?.descripcion ?? '' : '');
    const [type, setType] = useState(editor.kind === 'product' ? editor.value?.tipo ?? 'elaborado' : 'elaborado');
    const [sku, setSku] = useState(editor.kind === 'variant' ? editor.value?.sku ?? '' : '');
    const [unit, setUnit] = useState(editor.kind === 'variant' ? editor.value?.unidad ?? 'unidad' : 'unidad');
    const offer = editor.kind === 'offer' ? data.ofertas.find(o => o.variante_id === editor.variant.id) : undefined;
    const [price, setPrice] = useState(offer?.precio ?? '');
    const [available, setAvailable] = useState(offer?.disponible ?? true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const pendingMutation = useRef(null);
    const title = editor.kind === 'category' ? value ? 'Editar categoría' : 'Nueva categoría' : editor.kind === 'product' ? value ? 'Editar producto' : 'Nuevo producto' : editor.kind === 'variant' ? value ? 'Editar presentación' : 'Agregar presentación' : 'Precio y disponibilidad';
    const submit = async (e) => {
        e.preventDefault();
        if (busy)
            return;
        setError('');
        setBusy(true);
        try {
            let path = '';
            let body;
            let method = value ? 'PATCH' : 'POST';
            if (editor.kind === 'category') {
                path = `categorias${value ? `/${value.id}` : ''}`;
                body = { nombre: name, orden: Number(order), activo: active, categoria_padre_id: parentCategory || null };
            }
            else if (editor.kind === 'product') {
                path = `productos${value ? `/${value.id}` : ''}`;
                body = { nombre: name, categoria_id: category, descripcion: description.trim() || null, tipo: type, activo: active };
            }
            else if (editor.kind === 'variant') {
                path = value ? `variantes/${value.id}` : `productos/${editor.product.id}/variantes`;
                body = { nombre: name, sku: sku.trim() || null, unidad: unit, activo: active };
            }
            else {
                path = `sucursales/${branchId}/ofertas/${editor.variant.id}`;
                method = 'PUT';
                body = { precio: normalizeMoneyInput(price), disponible: available };
            }
            const fingerprint = JSON.stringify([commerceId, path, method, body]);
            if (!pendingMutation.current || pendingMutation.current.fingerprint !== fingerprint)
                pendingMutation.current = { fingerprint, key: crypto.randomUUID(), serializedBody: JSON.stringify(body) };
            const pending = pendingMutation.current;
            const [pendingCommerce, pendingPath, pendingMethod] = JSON.parse(pending.fingerprint);
            await catalogApi.save(pendingCommerce, pendingPath, JSON.parse(pending.serializedBody), pendingMethod, pending.key, pending.serializedBody);
            pendingMutation.current = null;
            onSaved();
        }
        catch (e) {
            if (e instanceof ApiError && e.status >= 400 && e.status < 500)
                pendingMutation.current = null;
            setError(errorMessage(e));
        }
        finally {
            setBusy(false);
        }
    };
    return _jsx(Modal, { title: title, onClose: onClose, busy: busy, children: _jsxs("form", { className: "form", onSubmit: submit, children: [_jsx("p", { className: "muted small", children: editor.kind === 'offer' ? `Estos cambios se aplican únicamente a ${data.sucursal.nombre}.` : sharedWarning }), error && _jsx(ErrorNotice, { message: error }), _jsx("fieldset", { className: "catalog-fieldset", disabled: busy, children: editor.kind === 'offer' ? _jsxs(_Fragment, { children: [_jsx("p", { children: _jsxs("strong", { children: [editor.product.nombre, " \u00B7 ", editor.variant.nombre] }) }), _jsx("label", { htmlFor: "offer-price", children: "Precio final" }), _jsx("input", { id: "offer-price", inputMode: "decimal", required: true, pattern: "[0-9]+([.,][0-9]{1,4})?", value: price, onChange: e => setPrice(e.target.value) }), _jsx("p", { className: "small muted", children: "Mayor que cero, con hasta cuatro decimales." }), _jsxs("label", { className: "checkbox", children: [_jsx("input", { type: "checkbox", checked: available, onChange: e => setAvailable(e.target.checked) }), "Disponible en esta sucursal"] }), (!editor.product.activo || !editor.variant.activo || !data.categorias.find(c => c.id === editor.product.categoria_id)?.activo) && _jsx("p", { className: "notice", children: "Para estar disponible tambi\u00E9n deben estar activos la categor\u00EDa, el producto y la presentaci\u00F3n." })] }) : _jsxs(_Fragment, { children: [_jsx("label", { htmlFor: "catalog-name", children: editor.kind === 'category' ? 'Nombre de la categoría' : editor.kind === 'product' ? 'Nombre del producto' : 'Nombre de la presentación' }), _jsx("input", { id: "catalog-name", required: true, maxLength: 120, value: name, onChange: e => setName(e.target.value) }), editor.kind === 'category' && _jsxs(_Fragment, { children: [_jsx("label", { htmlFor: "category-order", children: "Orden de la categor\u00EDa" }), _jsx("input", { id: "category-order", type: "number", min: "0", max: "2147483647", step: "1", required: true, value: order, onChange: e => setOrder(e.target.value) }), _jsxs("label", { htmlFor: "category-parent", children: ["Categor\u00EDa principal ", _jsx("span", { className: "optional", children: "(opcional)" })] }), _jsxs("select", { id: "category-parent", value: parentCategory, disabled: Boolean(value && data.categorias.some(c => c.categoria_padre_id === value.id)), onChange: e => setParentCategory(e.target.value), children: [_jsx("option", { value: "", children: "Sin categor\u00EDa principal" }), data.categorias.filter(c => c.activo && !c.categoria_padre_id && c.id !== value?.id).map(c => _jsx("option", { value: c.id, children: c.nombre }, c.id))] }), value && data.categorias.some(c => c.categoria_padre_id === value.id) && _jsx("p", { className: "small muted", children: "Esta categor\u00EDa ya tiene subcategor\u00EDas y se mantiene como principal." })] }), editor.kind === 'product' && _jsxs(_Fragment, { children: [_jsx("label", { htmlFor: "product-category", children: "Categor\u00EDa del producto" }), _jsxs("select", { id: "product-category", required: true, value: category, onChange: e => setCategory(e.target.value), children: [_jsx("option", { value: "", children: "Seleccion\u00E1 una categor\u00EDa" }), data.categorias.map(c => _jsxs("option", { value: c.id, children: [c.categoria_padre_id ? `↳ ${c.nombre}` : c.nombre, !c.activo ? ' (inactiva)' : ''] }, c.id))] }), !data.categorias.length && _jsx("p", { className: "small muted", children: "Primero cre\u00E1 una categor\u00EDa en la vista Categor\u00EDas." }), _jsx("label", { htmlFor: "product-description", children: "Descripci\u00F3n (opcional)" }), _jsx("textarea", { id: "product-description", maxLength: 1000, value: description, onChange: e => setDescription(e.target.value) }), _jsx("label", { htmlFor: "product-type", children: "Tipo de producto" }), _jsxs("select", { id: "product-type", value: type, onChange: e => setType(e.target.value), children: [_jsx("option", { value: "elaborado", children: "Elaborado" }), _jsx("option", { value: "reventa", children: "Reventa" }), _jsx("option", { value: "combo", children: "Combo" })] }), type === 'combo' && _jsx("p", { className: "small muted", children: "Configur\u00E1 los componentes del combo en su ficha despu\u00E9s de guardar el producto." }), !value && _jsx("p", { className: "small muted", children: "Se crear\u00E1 una presentaci\u00F3n Est\u00E1ndar. Despu\u00E9s pod\u00E9s agregar tama\u00F1os o presentaciones." })] }), editor.kind === 'variant' && _jsxs(_Fragment, { children: [_jsxs("p", { className: "small muted", children: ["Producto: ", editor.product.nombre] }), _jsx("label", { htmlFor: "variant-sku", children: "SKU (opcional)" }), _jsx("input", { id: "variant-sku", maxLength: 80, value: sku, onChange: e => setSku(e.target.value) }), _jsx("label", { htmlFor: "variant-unit", children: "Unidad" }), _jsx("input", { id: "variant-unit", required: true, maxLength: 30, value: unit, onChange: e => setUnit(e.target.value) })] }), _jsxs("label", { className: "checkbox", children: [_jsx("input", { type: "checkbox", checked: active, onChange: e => setActive(e.target.checked) }), editor.kind === 'category' ? 'Categoría activa' : editor.kind === 'product' ? 'Producto activo' : 'Presentación activa'] })] }) }), _jsxs("div", { className: "form-actions", children: [_jsx("button", { className: "button secondary", type: "button", onClick: onClose, disabled: busy, children: "Cancelar" }), _jsx("button", { className: "button primary", type: "submit", disabled: busy, children: busy ? 'Guardando…' : 'Guardar cambios' })] })] }) });
}
