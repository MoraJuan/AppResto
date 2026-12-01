import { idempotentPatch, idempotentPut, idempotentRequest, request } from '../../shared/api/client';
const base = (commerce, branch) => `/comercios/${encodeURIComponent(commerce)}/sucursales/${encodeURIComponent(branch)}`;
const query = (values) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(values))
    if (v)
        p.set(k, v); return p.size ? `?${p}` : ''; };
export const inventoryApi = {
    stock: (c, b, values, signal) => request(`${base(c, b)}/stock${query({ limite: '100', ...values })}`, { signal }),
    movements: (c, b, values, signal) => request(`${base(c, b)}/stock/movimientos${query({ limite: '100', ...values })}`, { signal }),
    move: (c, b, body) => idempotentRequest(`stock-move:${c}:${b}`, `${base(c, b)}/stock/movimientos`, body),
    reverse: (c, b, body) => idempotentRequest(`stock-reverse:${body.movimiento_id}`, `${base(c, b)}/stock/reversiones`, body),
    ingredients: (c, b, values, signal) => request(`${base(c, b)}/insumos${query({ limite: '100', ...values })}`, { signal }),
    createIngredient: (c, b, body) => idempotentRequest(`ingredient-new:${c}:${b}`, `${base(c, b)}/insumos`, body),
    updateIngredient: (c, b, id, body) => idempotentPatch(`ingredient:${id}`, `${base(c, b)}/insumos/${encodeURIComponent(id)}`, body),
    recipes: (c, b, variantId, signal) => request(`${base(c, b)}/recetas${query({ variante_id: variantId })}`, { signal }),
    createRecipe: (c, b, body) => idempotentRequest(`recipe:${body.variante_id}`, `${base(c, b)}/recetas`, body),
    toggleStock: (c, b, id, controla_stock) => idempotentPut(`stock-control:${id}`, `${base(c, b)}/catalogo/variantes/${encodeURIComponent(id)}/control-stock`, { controla_stock }),
};
export const partiesApi = {
    customers: (c, b, search, cursor, signal) => request(`${base(c, b)}/clientes${query({ busqueda: search || undefined, cursor, limite: '100' })}`, { signal }),
    customer: (c, b, id, signal) => request(`${base(c, b)}/clientes/${encodeURIComponent(id)}`, { signal }),
    customerSales: (c, b, id, cursor, signal) => request(`${base(c, b)}/clientes/${encodeURIComponent(id)}/ventas${query({ limite: '100', cursor })}`, { signal }),
    createCustomer: (c, b, body) => idempotentRequest(`customer-new:${c}:${b}`, `${base(c, b)}/clientes`, body),
    updateCustomer: (c, b, id, body) => idempotentPatch(`customer:${id}`, `${base(c, b)}/clientes/${encodeURIComponent(id)}`, body),
    linkOrderCustomer: (c, b, orderId, customerId) => idempotentRequest(`order-customer:${orderId}`, `${base(c, b)}/pedidos/${encodeURIComponent(orderId)}/cliente`, { cliente_id: customerId }),
    suppliers: (c, b, search, cursor, signal) => request(`${base(c, b)}/proveedores${query({ busqueda: search || undefined, limite: '100', cursor })}`, { signal }),
    supplier: (c, b, id, signal) => request(`${base(c, b)}/proveedores/${encodeURIComponent(id)}`, { signal }),
    supplierPurchases: (c, b, id, cursor, signal) => request(`${base(c, b)}/proveedores/${encodeURIComponent(id)}/compras${query({ limite: '100', cursor })}`, { signal }),
    createSupplier: (c, b, body) => idempotentRequest(`supplier-new:${c}:${b}`, `${base(c, b)}/proveedores`, body),
    updateSupplier: (c, b, id, body) => idempotentPatch(`supplier:${id}`, `${base(c, b)}/proveedores/${encodeURIComponent(id)}`, body),
    purchase: (c, b, id, signal) => request(`${base(c, b)}/compras/${encodeURIComponent(id)}`, { signal }),
    receive: (c, b, body) => idempotentRequest(`purchase-new:${c}:${b}`, `${base(c, b)}/compras`, body),
};
