import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useMemo, useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { catalogApi } from '../catalog/api';
import { errorMessage } from '../../shared/api/client';
import { useResource } from '../../shared/hooks/useResource';
import { ErrorNotice, Loading } from '../../shared/ui/Feedback';
import { invalidateBranchResources, useBranchRefresh } from '../service/useBranchRefresh';
import { inventoryApi } from './api';
import { useCursorList } from './useCursorList';
import './inventory.css';
import './inventory-minimum.css';
const adminRole = (role) => role === 'propietario' || role === 'encargado';
const cashier = (role) => role === 'propietario' || role === 'encargado' || role === 'cajero';
const validAmount = (value) => /^\d+(?:[.,]\d{1,6})?$/.test(value.trim()) && Number(value.replace(',', '.')) > 0;
const quantity = (value) => value.trim().replace(',', '.');
export function InventoryPage() {
    const commerce = useOutletContext();
    const { branchId = '' } = useParams();
    return _jsx(InventoryWorkspace, { commerce: commerce, branchId: branchId }, `${commerce.id}:${branchId}`);
}
function InventoryWorkspace({ commerce, branchId }) {
    const canManage = adminRole(commerce.rol);
    const [section, setSection] = useState('stock');
    const [search, setSearch] = useState('');
    const [kind, setKind] = useState('');
    const [stockControl, setStockControl] = useState('');
    const [movementType, setMovementType] = useState('');
    const [movementFrom, setMovementFrom] = useState('');
    const [movementTo, setMovementTo] = useState('');
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [movementOpen, setMovementOpen] = useState(false);
    const [reverse, setReverse] = useState(null);
    const stockLoad = useCallback((cursor, signal) => inventoryApi.stock(commerce.id, branchId, { busqueda: search || undefined, tipo: kind || undefined, solo_controlados: stockControl || undefined, cursor }, signal), [commerce.id, branchId, search, kind, stockControl]);
    const ingredientLoad = useCallback((cursor, signal) => adminRole(commerce.rol) ? inventoryApi.ingredients(commerce.id, branchId, { busqueda: search || undefined, cursor }, signal) : Promise.resolve({ items: [], siguiente_cursor: null }), [commerce.id, branchId, search, commerce.rol]);
    const catalogLoad = useCallback((signal) => catalogApi.load(commerce.id, branchId, signal), [commerce.id, branchId]);
    const movementLoad = useCallback((cursor, signal) => cashier(commerce.rol) ? inventoryApi.movements(commerce.id, branchId, { tipo: movementType || undefined, desde: movementFrom || undefined, hasta: movementTo || undefined, cursor }, signal) : Promise.resolve({ items: [], siguiente_cursor: null }), [commerce.id, branchId, commerce.rol, movementType, movementFrom, movementTo]);
    const stock = useCursorList(stockLoad);
    const ingredients = useCursorList(ingredientLoad);
    const catalog = useResource(catalogLoad);
    const movements = useCursorList(movementLoad);
    const [recipeVersion, setRecipeVersion] = useState(0);
    const recipesLoad = useCallback((signal) => adminRole(commerce.rol) ? inventoryApi.recipes(commerce.id, branchId, undefined, signal) : Promise.resolve([]), [commerce.id, branchId, commerce.rol, recipeVersion]);
    const recipes = useResource(recipesLoad);
    useBranchRefresh(commerce.id, branchId, () => { stock.reload(); movements.reload(); ingredients.reload(); catalog.reload(); recipes.reload(); });
    const balances = stock.data?.items ?? [];
    const belowMinimum = balances.filter(item => Number(item.stock_minimo || '0') > 0 && Number(item.saldo) <= Number(item.stock_minimo)).length;
    const ingredientRows = ingredients.data?.items ?? [];
    const movementRows = movements.data?.items ?? [];
    const allVariants = useMemo(() => (catalog.data?.productos ?? []).filter(product => product.activo).flatMap(product => product.variantes.filter(variant => variant.activo).map(variant => ({ ...variant, label: `${product.nombre} · ${variant.nombre}`, tipoProducto: product.tipo }))), [catalog.data]);
    const activeRecipes = new Map((recipes.data ?? []).filter(recipe => recipe.activa).map(recipe => [recipe.variante_id, recipe]));
    const run = async (action, success, reload) => {
        if (busy)
            return false;
        setBusy(true);
        setError('');
        setNotice('');
        try {
            await action();
            setNotice(success);
            reload();
            invalidateBranchResources(commerce.id, branchId);
            return true;
        }
        catch (e) {
            setError(errorMessage(e));
            return false;
        }
        finally {
            setBusy(false);
        }
    };
    async function addIngredient(event) {
        event.preventDefault();
        const formElement = event.currentTarget;
        const form = new FormData(formElement);
        const minimum = String(form.get('stock_minimo')).trim().replace(',', '.') || '0';
        const ok = await run(() => inventoryApi.createIngredient(commerce.id, branchId, { nombre: String(form.get('nombre')).trim(), unidad_base: String(form.get('unidad')).trim(), stock_minimo: minimum }), 'Insumo creado.', ingredients.reload);
        if (ok)
            formElement.reset();
    }
    async function saveMovement(event) {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const selection = String(form.get('item'));
        const selected = balances.find(item => item.id === selection);
        const newIngredientId = selection.startsWith('insumo:') ? selection.slice('insumo:'.length) : '';
        if (!selected && !newIngredientId) {
            setError('Elegí un artículo de stock disponible.');
            return;
        }
        const type = String(form.get('tipo'));
        const body = { ...(selected?.variante_id ? { variante_id: selected.variante_id } : { insumo_id: selected?.insumo_id ?? newIngredientId }), tipo: type, ...(type === 'ajuste' ? { direccion: String(form.get('direccion')) } : {}), cantidad: quantity(String(form.get('cantidad'))), motivo: String(form.get('motivo')).trim() };
        const ok = await run(() => inventoryApi.move(commerce.id, branchId, body), 'Movimiento registrado en el libro.', () => { stock.reload(); movements.reload(); });
        if (ok)
            setMovementOpen(false);
    }
    async function reverseMovement(event) {
        event.preventDefault();
        if (!reverse)
            return;
        const form = new FormData(event.currentTarget);
        const amount = quantity(String(form.get('cantidad')));
        if (Number(amount) > Math.abs(Number(reverse.cantidad))) {
            setError('La reversión no puede superar el egreso original.');
            return;
        }
        const ok = await run(() => inventoryApi.reverse(commerce.id, branchId, { movimiento_id: reverse.id, cantidad: amount, motivo: String(form.get('motivo')).trim() }), 'Reversión agregada al libro.', () => { movements.reload(); stock.reload(); });
        if (ok)
            setReverse(null);
    }
    return _jsxs("section", { className: "inv-page", children: [_jsxs("header", { className: "inv-heading", children: [_jsxs("div", { children: [_jsx("span", { className: "inv-eyebrow", children: "OPERACI\u00D3N \u00B7 SUCURSAL" }), _jsx("h1", { children: "Stock e insumos" }), _jsx("p", { children: "Saldos y movimientos del libro de inventario de esta sucursal." })] }), section === 'stock' && canManage && _jsx("button", { className: "inv-primary", onClick: () => { setError(''); setMovementOpen(true); }, children: "Registrar movimiento" })] }), _jsx("nav", { className: "inv-tabs", "aria-label": "Secciones de inventario", children: [['stock', 'Stock'], ['insumos', 'Insumos'], ['recetas', 'Recetas']].map(([key, label]) => _jsx("button", { "aria-current": section === key ? 'page' : undefined, onClick: () => { setSection(key); setError(''); setNotice(''); }, children: label }, key)) }), notice && _jsx("p", { className: "inv-success", role: "status", children: notice }), error && _jsx(ErrorNotice, { message: error }), section !== 'recetas' && _jsxs("div", { className: "inv-toolbar", children: [_jsxs("label", { children: ["Buscar", _jsx("input", { value: search, onChange: e => setSearch(e.target.value), placeholder: section === 'stock' ? 'Producto o insumo' : 'Nombre del insumo' })] }), section === 'stock' && _jsxs(_Fragment, { children: [_jsxs("label", { children: ["Tipo", _jsxs("select", { value: kind, onChange: e => setKind(e.target.value), children: [_jsx("option", { value: "", children: "Todos" }), _jsx("option", { value: "reventa", children: "Reventa" }), _jsx("option", { value: "ingrediente", children: "Ingrediente" })] })] }), _jsxs("label", { children: ["Control de stock", _jsxs("select", { value: stockControl, onChange: e => setStockControl(e.target.value), children: [_jsx("option", { value: "", children: "Todos" }), _jsx("option", { value: "true", children: "Controlados" }), _jsx("option", { value: "false", children: "Sin control" })] })] })] })] }), section === 'stock' && _jsxs(_Fragment, { children: [stock.loading && !stock.data && _jsx(Loading, {}), stock.error && _jsx(ErrorNotice, { message: stock.error, retry: stock.reload }), stock.data && _jsxs(_Fragment, { children: [_jsxs("div", { className: "inv-summary", children: [_jsx("strong", { children: balances.length }), _jsx("span", { children: "art\u00EDculos de stock cargados" }), stock.data.siguiente_cursor && _jsx("span", { children: "Hay m\u00E1s registros" }), belowMinimum > 0 && _jsxs("span", { className: "inv-low-count", children: [belowMinimum, " bajo m\u00EDnimo"] }), _jsx("span", { className: "inv-summary-note", children: "El saldo se calcula desde el libro inmutable." })] }), _jsxs("div", { className: "inv-table-wrap", children: [_jsxs("table", { className: "inv-table", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Art\u00EDculo" }), _jsx("th", { children: "Clase" }), _jsx("th", { children: "Saldo" }), _jsx("th", { children: "M\u00EDnimo" }), _jsx("th", { children: "Unidad" }), _jsx("th", { children: "Control" })] }) }), _jsx("tbody", { children: balances.map(item => { const low = Number(item.stock_minimo || '0') > 0 && Number(item.saldo) <= Number(item.stock_minimo); return _jsxs("tr", { children: [_jsxs("td", { children: [_jsx("strong", { children: item.nombre }), low && _jsx("small", { className: "inv-low-label", children: "Bajo m\u00EDnimo" })] }), _jsx("td", { children: item.insumo_id ? 'Insumo' : item.tipo === 'reventa' ? 'Reventa' : 'Elaborado' }), _jsx("td", { className: "inv-number", children: item.saldo }), _jsx("td", { className: "inv-number", children: item.stock_minimo || '0' }), _jsx("td", { children: item.unidad }), _jsx("td", { children: item.controla_stock ? 'Activo' : 'Inactivo' })] }, item.id); }) })] }), !balances.length && _jsx("p", { className: "inv-empty", children: "No hay art\u00EDculos que coincidan con estos filtros." })] }), stock.data.siguiente_cursor && _jsx(LoadMore, { loading: stock.loadingMore, onClick: stock.loadMore })] }), cashier(commerce.rol) ? _jsxs(_Fragment, { children: [_jsxs("div", { className: "inv-section-title", children: [_jsxs("div", { children: [_jsx("span", { className: "inv-eyebrow", children: "AUDITOR\u00CDA" }), _jsx("h2", { children: "Libro de movimientos" }), _jsx("p", { children: "Las entradas, mermas, ventas y reversiones permanecen registradas." })] }), _jsx("button", { className: "inv-secondary", onClick: movements.reload, children: "Actualizar libro" })] }), _jsxs("div", { className: "inv-toolbar inv-book-filters", children: [_jsxs("label", { children: ["Tipo", _jsxs("select", { value: movementType, onChange: e => setMovementType(e.target.value), children: [_jsx("option", { value: "", children: "Todos los movimientos" }), ['entrada', 'ajuste', 'merma', 'venta', 'consumo_receta', 'compra', 'reversion'].map(type => _jsx("option", { value: type, children: type.replace('_', ' ') }, type))] })] }), _jsxs("label", { children: ["Desde", _jsx("input", { type: "date", value: movementFrom, onChange: e => setMovementFrom(e.target.value) })] }), _jsxs("label", { children: ["Hasta", _jsx("input", { type: "date", value: movementTo, onChange: e => setMovementTo(e.target.value) })] })] }), movements.loading && !movements.data && _jsx(Loading, {}), movements.error && _jsx(ErrorNotice, { message: movements.error, retry: movements.reload }), movements.data && _jsxs(_Fragment, { children: [_jsxs("div", { className: "inv-table-wrap", children: [_jsxs("table", { className: "inv-table", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Fecha" }), _jsx("th", { children: "Art\u00EDculo" }), _jsx("th", { children: "Movimiento" }), _jsx("th", { children: "Cantidad" }), _jsx("th", { children: "Motivo / origen" }), _jsx("th", {})] }) }), _jsx("tbody", { children: movementRows.map(row => _jsxs("tr", { children: [_jsx("td", { children: new Date(row.fecha).toLocaleString('es-AR') }), _jsx("td", { children: row.nombre }), _jsx("td", { children: row.tipo }), _jsxs("td", { className: "inv-number", children: [row.cantidad, " ", row.unidad] }), _jsx("td", { children: row.motivo || (row.origen_id ? `Origen ${row.tipo}` : '—') }), _jsx("td", { children: canManage && Number(row.cantidad) < 0 && !['compra', 'venta', 'consumo_receta', 'reversion'].includes(row.tipo) && _jsx("button", { className: "inv-link", onClick: () => { setReverse(row); setError(''); }, children: "Revertir" }) })] }, row.id)) })] }), !movementRows.length && _jsx("p", { className: "inv-empty", children: "Todav\u00EDa no hay movimientos en el rango cargado." })] }), movements.data.siguiente_cursor && _jsx(LoadMore, { loading: movements.loadingMore, onClick: movements.loadMore })] })] }) : _jsx("p", { className: "inv-info", children: "El libro de movimientos est\u00E1 disponible para propietario, encargado y cajero." })] }), section === 'insumos' && _jsxs(_Fragment, { children: [!canManage && _jsx("p", { className: "inv-info", children: "La administraci\u00F3n de insumos est\u00E1 disponible para propietario y encargado." }), canManage && _jsxs(_Fragment, { children: [canManage && _jsxs("form", { className: "inv-inline-form", onSubmit: addIngredient, children: [_jsxs("label", { children: ["Nombre", _jsx("input", { name: "nombre", required: true, maxLength: 120 })] }), _jsxs("label", { children: ["Unidad base", _jsx("input", { name: "unidad", required: true, maxLength: 24, placeholder: "kg, g, unidad\u2026" })] }), _jsxs("label", { children: ["Stock m\u00EDnimo", _jsx("input", { name: "stock_minimo", inputMode: "decimal", pattern: "\\d+(\\.\\d{1,6})?", defaultValue: "0" })] }), _jsx("button", { className: "inv-primary", disabled: busy, children: busy ? 'Guardando…' : 'Crear insumo' }), _jsx("p", { children: "La unidad base queda fija al crear recetas o registrar stock." })] }), ingredients.loading && !ingredients.data && _jsx(Loading, {}), ingredients.error && _jsx(ErrorNotice, { message: ingredients.error, retry: ingredients.reload }), ingredients.data && _jsxs(_Fragment, { children: [_jsxs("div", { className: "inv-table-wrap", children: [_jsxs("table", { className: "inv-table", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Insumo" }), _jsx("th", { children: "Unidad base" }), _jsx("th", { children: "Stock m\u00EDnimo" }), _jsx("th", { children: "Estado" }), _jsx("th", {})] }) }), _jsx("tbody", { children: ingredientRows.map(item => _jsxs("tr", { children: [_jsx("td", { children: _jsx("strong", { children: item.nombre }) }), _jsx("td", { children: item.unidad_base }), _jsx("td", { children: _jsxs("form", { className: "inv-min-form", onSubmit: event => { event.preventDefault(); const form = new FormData(event.currentTarget); void run(() => inventoryApi.updateIngredient(commerce.id, branchId, item.id, { stock_minimo: String(form.get('stock_minimo')).trim().replace(',', '.') || '0' }), 'Stock mínimo actualizado.', ingredients.reload); }, children: [_jsx("input", { name: "stock_minimo", "aria-label": `Stock mínimo de ${item.nombre}`, defaultValue: item.stock_minimo || '0', inputMode: "decimal" }), _jsx("button", { className: "inv-link", disabled: busy, children: "Guardar" })] }) }), _jsx("td", { children: item.activo ? 'Activo' : 'Inactivo' }), _jsx("td", { children: canManage && _jsx("button", { className: "inv-link", disabled: busy, onClick: () => void run(() => inventoryApi.updateIngredient(commerce.id, branchId, item.id, { activo: !item.activo }), item.activo ? 'Insumo desactivado.' : 'Insumo activado.', ingredients.reload), children: item.activo ? 'Desactivar' : 'Activar' }) })] }, item.id)) })] }), !ingredientRows.length && _jsx("p", { className: "inv-empty", children: "No hay insumos con ese nombre." })] }), ingredients.data.siguiente_cursor && _jsx(LoadMore, { loading: ingredients.loadingMore, onClick: ingredients.loadMore })] })] })] }), section === 'recetas' && _jsxs(_Fragment, { children: [!canManage && _jsx("p", { className: "inv-info", children: "Las recetas versionadas est\u00E1n disponibles para propietario y encargado." }), catalog.loading && !catalog.data && _jsx(Loading, { label: "Cargando productos reales\u2026" }), catalog.error && _jsx(ErrorNotice, { message: catalog.error, retry: catalog.reload }), recipes.loading && !recipes.data && _jsx(Loading, { label: "Cargando versiones de recetas\u2026" }), recipes.error && _jsx(ErrorNotice, { message: recipes.error, retry: recipes.reload }), canManage && catalog.data && _jsx(RecipeEditor, { variants: allVariants, ingredients: ingredientRows.filter(i => i.activo), busy: busy, create: async (body) => { await run(() => inventoryApi.createRecipe(commerce.id, branchId, body), 'Nueva versión de receta creada.', () => setRecipeVersion(v => v + 1)); } }), canManage && ingredients.loading && !ingredients.data && _jsx(Loading, { label: "Cargando insumos reales\u2026" }), canManage && ingredients.error && _jsx(ErrorNotice, { message: ingredients.error, retry: ingredients.reload }), canManage && catalog.data && _jsx("div", { className: "inv-table-wrap", children: _jsxs("table", { className: "inv-table", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Producto / variante" }), _jsx("th", { children: "Versi\u00F3n activa" }), _jsx("th", { children: "Componentes" }), _jsx("th", { children: "Historial" })] }) }), _jsx("tbody", { children: allVariants.map(variant => { const current = activeRecipes.get(variant.id); const history = (recipes.data ?? []).filter(r => r.variante_id === variant.id).sort((a, b) => b.numero_version - a.numero_version); return _jsxs("tr", { children: [_jsxs("td", { children: [_jsx("strong", { children: variant.label }), _jsxs("small", { children: [variant.tipoProducto === 'elaborado' ? 'Elaborado' : 'Reventa', " \u00B7 ", variant.unidad] })] }), _jsx("td", { children: current ? `v${current.numero_version}` : 'Sin receta' }), _jsx("td", { children: current?.componentes.map(c => `${c.nombre}: ${c.cantidad_por_unidad} ${c.unidad}`).join(' · ') ?? '—' }), _jsx("td", { children: history.map(v => `v${v.numero_version}${v.activa ? ' (activa)' : ''}`).join(', ') || '—' })] }, variant.id); }) })] }) })] }), movementOpen && _jsx("div", { className: "inv-overlay", children: _jsxs("div", { className: "inv-dialog", role: "dialog", "aria-modal": "true", "aria-labelledby": "movement-title", children: [_jsx("h2", { id: "movement-title", children: "Registrar movimiento" }), _jsxs("form", { onSubmit: saveMovement, children: [_jsxs("fieldset", { disabled: busy, children: [_jsxs("label", { children: ["Art\u00EDculo de stock", _jsxs("select", { name: "item", required: true, defaultValue: "", children: [_jsx("option", { value: "", children: "Seleccionar art\u00EDculo" }), balances.map(item => _jsxs("option", { value: item.id, children: [item.nombre, " \u00B7 saldo ", item.saldo, " ", item.unidad] }, item.id)), ingredientRows.filter(i => i.activo && !balances.some(item => item.insumo_id === i.id)).map(item => _jsxs("option", { value: `insumo:${item.id}`, children: [item.nombre, " \u00B7 sin movimientos \u00B7 ", item.unidad_base] }, item.id))] })] }), _jsxs("label", { children: ["Tipo", _jsxs("select", { name: "tipo", children: [_jsx("option", { value: "entrada", children: "Entrada" }), _jsx("option", { value: "ajuste", children: "Ajuste" }), _jsx("option", { value: "merma", children: "Merma" })] })] }), _jsxs("label", { children: ["Direcci\u00F3n del ajuste", _jsxs("select", { name: "direccion", children: [_jsx("option", { value: "entrada", children: "Suma stock" }), _jsx("option", { value: "salida", children: "Descuenta stock" })] })] }), _jsxs("label", { children: ["Cantidad", _jsx("input", { name: "cantidad", inputMode: "decimal", pattern: "\\d+(\\.\\d{1,6})?", required: true })] }), _jsxs("label", { children: ["Motivo", _jsx("textarea", { name: "motivo", required: true, maxLength: 500 })] }), _jsx("p", { children: "El saldo nunca puede quedar negativo. Cada movimiento requiere motivo y queda en el libro." })] }), _jsxs("div", { className: "inv-actions", children: [_jsx("button", { type: "button", className: "inv-secondary", disabled: busy, onClick: () => setMovementOpen(false), children: "Cerrar" }), _jsx("button", { className: "inv-primary", disabled: busy, children: busy ? 'Registrando…' : 'Registrar movimiento' })] })] })] }) }), reverse && _jsx("div", { className: "inv-overlay", children: _jsxs("div", { className: "inv-dialog", role: "dialog", "aria-modal": "true", "aria-labelledby": "reverse-title", children: [_jsx("h2", { id: "reverse-title", children: "Revertir egreso de stock" }), _jsxs("p", { children: [reverse.nombre, " \u00B7 original ", reverse.cantidad, " ", reverse.unidad] }), _jsxs("form", { onSubmit: reverseMovement, children: [_jsxs("label", { children: ["Cantidad a reponer", _jsx("input", { name: "cantidad", defaultValue: Math.abs(Number(reverse.cantidad)), inputMode: "decimal", required: true })] }), _jsxs("label", { children: ["Motivo", _jsx("textarea", { name: "motivo", required: true, maxLength: 500 })] }), _jsx("p", { children: "La recepci\u00F3n de compra no se revierte desde esta acci\u00F3n." }), _jsxs("div", { className: "inv-actions", children: [_jsx("button", { type: "button", className: "inv-secondary", disabled: busy, onClick: () => setReverse(null), children: "Cerrar" }), _jsx("button", { className: "inv-primary", disabled: busy, children: busy ? 'Revirtiendo…' : 'Confirmar reversión' })] })] })] }) })] });
}
function RecipeEditor({ variants, ingredients, busy, create }) {
    const [variantId, setVariantId] = useState('');
    const [componentId, setComponentId] = useState('');
    const [amount, setAmount] = useState('');
    const [lines, setLines] = useState([]);
    const [localError, setLocalError] = useState('');
    async function submit(event) { event.preventDefault(); setLocalError(''); if (!variantId || !lines.length) {
        setLocalError('Elegí el producto y agregá al menos un ingrediente.');
        return;
    } await create({ variante_id: variantId, componentes: lines }); setLines([]); }
    return _jsxs("form", { className: "inv-recipe-form", onSubmit: submit, children: [_jsx("h2", { children: "Nueva versi\u00F3n de receta" }), _jsx("p", { children: "La versi\u00F3n anterior se conserva en el historial. Las cantidades usan la unidad base del insumo." }), _jsxs("label", { children: ["Producto y variante", _jsxs("select", { required: true, value: variantId, onChange: e => setVariantId(e.target.value), children: [_jsx("option", { value: "", children: "Seleccionar producto real" }), variants.map(v => _jsx("option", { value: v.id, children: v.label }, v.id))] })] }), _jsxs("div", { className: "inv-recipe-add", children: [_jsxs("label", { children: ["Ingrediente", _jsxs("select", { value: componentId, onChange: e => setComponentId(e.target.value), children: [_jsx("option", { value: "", children: "Seleccionar insumo" }), ingredients.map(i => _jsxs("option", { value: i.id, children: [i.nombre, " \u00B7 ", i.unidad_base] }, i.id))] })] }), _jsxs("label", { children: ["Cantidad por unidad", _jsx("input", { value: amount, onChange: e => setAmount(e.target.value), inputMode: "decimal" })] }), _jsx("button", { type: "button", className: "inv-secondary", onClick: () => { if (!componentId || !validAmount(amount)) {
                            setLocalError('Seleccioná un insumo y una cantidad positiva.');
                            return;
                        } if (lines.some(l => l.insumo_id === componentId)) {
                            setLocalError('Cada insumo debe aparecer una sola vez por versión.');
                            return;
                        } setLines([...lines, { insumo_id: componentId, cantidad: quantity(amount) }]); setComponentId(''); setAmount(''); setLocalError(''); }, children: "Agregar componente" })] }), localError && _jsx("p", { className: "inv-error", role: "alert", children: localError }), lines.length > 0 && _jsx("ul", { className: "inv-recipe-lines", children: lines.map(line => { const item = ingredients.find(i => i.id === line.insumo_id); return _jsxs("li", { children: [item?.nombre, ": ", line.cantidad, " ", item?.unidad_base, _jsx("button", { type: "button", "aria-label": `Quitar ${item?.nombre}`, onClick: () => setLines(lines.filter(x => x !== line)), children: "Quitar" })] }, line.insumo_id); }) }), _jsx("button", { className: "inv-primary", disabled: busy, children: busy ? 'Guardando…' : 'Guardar nueva versión' })] });
}
function LoadMore({ loading, onClick }) {
    return _jsx("div", { className: "inv-load-more", children: _jsx("button", { className: "inv-secondary", onClick: onClick, disabled: loading, children: loading ? 'Cargando…' : 'Cargar siguientes 100' }) });
}
