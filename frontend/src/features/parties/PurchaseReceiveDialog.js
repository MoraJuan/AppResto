import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
import './parties.css';
import './purchase-receive.css';
export function PurchaseReceiveDialog({ suppliers, stock, ingredients, products, hasMoreStock, loadingMoreStock, loadMoreStock, hasMoreIngredients, loadingMoreIngredients, loadMoreIngredients, busy, close, receive }) {
    const controlledVariants = new Set(stock.filter(item => item.variante_id && item.controla_stock).map(item => item.variante_id));
    const variants = products.filter(product => product.tipo === 'reventa').flatMap(product => product.variantes.filter(variant => variant.activo && controlledVariants.has(variant.id)).map(variant => ({ kind: 'variante', id: variant.id, label: `${product.nombre} · ${variant.nombre}`, unit: variant.unidad })));
    const ingredientsOptions = ingredients.filter(item => item.activo).map(item => ({ kind: 'insumo', id: item.id, label: item.nombre, unit: item.unidad_base }));
    const options = [...variants, ...ingredientsOptions];
    const [lines, setLines] = useState([]);
    const [selected, setSelected] = useState('');
    const [localError, setLocalError] = useState('');
    const optionFor = (line) => options.find(option => option.id === (line.variante_id ?? line.insumo_id));
    function addLine() {
        setLocalError('');
        const [kind, id] = selected.split(':', 2);
        const option = options.find(item => item.kind === kind && item.id === id);
        if (!option) {
            setLocalError('Seleccioná un producto o ingrediente activo.');
            return;
        }
        if (lines.some(line => (line.variante_id ?? line.insumo_id) === id)) {
            setLocalError('Ese artículo ya está en la recepción.');
            return;
        }
        const identity = option.kind === 'variante' ? { variante_id: option.id } : { insumo_id: option.id };
        setLines(current => [...current, { ...identity, cantidad: '1', costo_unitario: '0' }]);
        setSelected('');
    }
    async function submit(event) {
        event.preventDefault();
        setLocalError('');
        if (!lines.length) {
            setLocalError('Agregá al menos una línea recibida.');
            return;
        }
        const data = new FormData(event.currentTarget);
        await receive({ proveedor_id: String(data.get('proveedor_id')), numero_documento: String(data.get('documento')).trim() || null, lineas: lines, observaciones: String(data.get('observaciones')).trim() || null });
    }
    return _jsx("div", { className: "party-overlay", children: _jsxs("div", { className: "party-dialog", role: "dialog", "aria-modal": "true", "aria-labelledby": "receive-title", children: [_jsxs("div", { className: "party-dialog-head", children: [_jsxs("div", { children: [_jsx("span", { className: "parties-eyebrow", children: "STOCK DE SUCURSAL" }), _jsx("h2", { id: "receive-title", children: "Registrar recepci\u00F3n" })] }), _jsx("button", { type: "button", className: "party-close", "aria-label": "Cerrar recepci\u00F3n", disabled: busy, onClick: close, children: "\u00D7" })] }), _jsxs("form", { onSubmit: submit, children: [_jsxs("fieldset", { disabled: busy, children: [_jsxs("label", { children: ["Proveedor", _jsxs("select", { name: "proveedor_id", required: true, defaultValue: "", children: [_jsx("option", { value: "", children: "Seleccionar proveedor" }), suppliers.filter(supplier => supplier.activo).map(supplier => _jsx("option", { value: supplier.id, children: supplier.nombre }, supplier.id))] })] }), _jsxs("label", { children: ["N\u00FAmero de documento", _jsx("input", { name: "documento", maxLength: 120 })] }), _jsxs("div", { className: "purchase-line-editor", children: [_jsx("strong", { children: "Art\u00EDculos recibidos" }), lines.map((line, index) => {
                                            const option = optionFor(line);
                                            return _jsxs("div", { className: "purchase-line-input", children: [_jsxs("span", { children: [option?.label ?? 'Artículo', " \u00B7 ", option?.unit] }), _jsxs("label", { children: ["Cantidad", _jsx("input", { type: "number", min: "0.000001", step: "0.000001", value: line.cantidad, onChange: event => setLines(current => current.map((item, position) => position === index ? { ...item, cantidad: event.target.value } : item)), required: true })] }), _jsxs("label", { children: ["Costo unitario", _jsx("input", { type: "number", min: "0", step: "0.0001", value: line.costo_unitario, onChange: event => setLines(current => current.map((item, position) => position === index ? { ...item, costo_unitario: event.target.value } : item)), required: true })] }), _jsx("button", { type: "button", "aria-label": `Quitar ${option?.label ?? 'artículo'}`, onClick: () => setLines(current => current.filter((_, position) => position !== index)), children: "Quitar" })] }, line.variante_id ?? line.insumo_id);
                                        }), _jsxs("div", { className: "purchase-line-add", children: [_jsxs("label", { children: ["Producto o ingrediente", _jsxs("select", { value: selected, onChange: event => setSelected(event.target.value), children: [_jsx("option", { value: "", children: "Seleccionar art\u00EDculo" }), _jsx("optgroup", { label: "Variantes de reventa con stock activo", children: variants.filter(option => !lines.some(line => line.variante_id === option.id)).map(option => _jsxs("option", { value: `variante:${option.id}`, children: [option.label, " \u00B7 ", option.unit] }, option.id)) }), _jsx("optgroup", { label: "Insumos activos", children: ingredientsOptions.filter(option => !lines.some(line => line.insumo_id === option.id)).map(option => _jsxs("option", { value: `insumo:${option.id}`, children: [option.label, " \u00B7 ", option.unit] }, option.id)) })] })] }), _jsx("button", { type: "button", className: "party-secondary", onClick: addLine, children: "Agregar l\u00EDnea" })] }), _jsxs("div", { className: "purchase-option-pages", children: [hasMoreStock && _jsx("button", { type: "button", className: "party-link", disabled: loadingMoreStock, onClick: loadMoreStock, children: loadingMoreStock ? 'Cargando variantes…' : 'Cargar más variantes' }), hasMoreIngredients && _jsx("button", { type: "button", className: "party-link", disabled: loadingMoreIngredients, onClick: loadMoreIngredients, children: loadingMoreIngredients ? 'Cargando insumos…' : 'Cargar más insumos' })] })] }), _jsxs("label", { children: ["Observaciones", _jsx("textarea", { name: "observaciones", maxLength: 1000 })] }), _jsxs("p", { className: "party-callout compact", children: [_jsx("strong", { children: "Esto registra recepci\u00F3n y stock." }), _jsx("span", { children: "No registra pagos, caja, gastos ni saldo adeudado." })] }), localError && _jsx("p", { className: "party-form-error", role: "alert", children: localError })] }), _jsxs("div", { className: "party-dialog-actions", children: [_jsx("button", { type: "button", className: "party-secondary", disabled: busy, onClick: close, children: "Cancelar" }), _jsx("button", { className: "party-primary", disabled: busy || !lines.length, children: busy ? 'Registrando…' : 'Confirmar recepción' })] })] })] }) });
}
