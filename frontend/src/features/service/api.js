import { idempotentDelete, idempotentPatch, idempotentPut, idempotentRequest, request } from '../../shared/api/client';
const path = (commerceId, branchId) => `/comercios/${encodeURIComponent(commerceId)}/sucursales/${encodeURIComponent(branchId)}`;
const query = (filters = {}) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters))
        if (value !== undefined && value !== '')
            params.set(key, String(value));
    return params.size ? `?${params.toString()}` : '';
};
export const serviceApi = {
    paymentMethods: async (commerceId, signal) => {
        const response = await request(`/comercios/${encodeURIComponent(commerceId)}/medios-pago`, { signal });
        return { medios: response.items };
    },
    createPaymentMethod: (commerceId, body) => idempotentRequest(`medio-pago:nuevo:${commerceId}`, `/comercios/${encodeURIComponent(commerceId)}/medios-pago`, body),
    updatePaymentMethod: (commerceId, id, body) => idempotentPut(`medio-pago:${id}:actualizar`, `/comercios/${encodeURIComponent(commerceId)}/medios-pago/${encodeURIComponent(id)}`, body),
    deactivatePaymentMethod: (commerceId, id, body) => idempotentDelete(`medio-pago:${id}:desactivar`, `/comercios/${encodeURIComponent(commerceId)}/medios-pago/${encodeURIComponent(id)}`, body),
    tables: (commerceId, branchId, signal) => request(`${path(commerceId, branchId)}/mesas`, { signal }),
    salons: (commerceId, branchId, signal) => request(`${path(commerceId, branchId)}/salones`, { signal }),
    createSalon: (commerceId, branchId, body) => idempotentRequest(`salon:nuevo:${commerceId}:${branchId}`, `${path(commerceId, branchId)}/salones`, body),
    updateSalon: (commerceId, branchId, salonId, body) => idempotentPatch(`salon:${salonId}`, `${path(commerceId, branchId)}/salones/${encodeURIComponent(salonId)}`, body),
    saveFloorPlan: (commerceId, branchId, salonId, body) => idempotentPut(`salon:${salonId}:plano`, `${path(commerceId, branchId)}/salones/${encodeURIComponent(salonId)}/plano`, body),
    createTable: (commerceId, branchId, body) => idempotentRequest(`mesa:nueva:${commerceId}:${branchId}`, `${path(commerceId, branchId)}/mesas`, body),
    updateTable: (commerceId, branchId, tableId, body) => idempotentPatch(`mesa:${tableId}`, `${path(commerceId, branchId)}/mesas/${encodeURIComponent(tableId)}`, body),
    orders: (commerceId, branchId, signal) => request(`${path(commerceId, branchId)}/pedidos`, { signal }),
    financialSales: (commerceId, branchId, filters, signal) => request(`${path(commerceId, branchId)}/ventas${query(filters)}`, { signal }),
    financialSale: (commerceId, branchId, saleId, signal) => request(`${path(commerceId, branchId)}/ventas/${encodeURIComponent(saleId)}`, { signal }),
    financialPayments: (commerceId, branchId, filters, signal) => request(`${path(commerceId, branchId)}/pagos${query(filters)}`, { signal }),
    financialPayment: (commerceId, branchId, paymentId, signal) => request(`${path(commerceId, branchId)}/pagos/${encodeURIComponent(paymentId)}`, { signal }),
    cashSessions: (commerceId, branchId, filters, signal) => request(`${path(commerceId, branchId)}/caja/sesiones${query(filters)}`, { signal }),
    cashSession: (commerceId, branchId, sessionId, filters, signal) => request(`${path(commerceId, branchId)}/caja/sesiones/${encodeURIComponent(sessionId)}${query(filters)}`, { signal }),
    order: (commerceId, branchId, orderId, signal) => request(`${path(commerceId, branchId)}/pedidos/${encodeURIComponent(orderId)}`, { signal }),
    createOrder: (commerceId, branchId, body) => idempotentRequest(`pedido:nuevo:${commerceId}:${branchId}`, `${path(commerceId, branchId)}/pedidos`, body),
    saveDraft: (commerceId, branchId, orderId, body) => idempotentPut(`pedido:${orderId}:borrador`, `${path(commerceId, branchId)}/pedidos/${encodeURIComponent(orderId)}/borrador`, body),
    confirmRound: (commerceId, branchId, orderId, body) => idempotentRequest(`pedido:${orderId}:confirmar`, `${path(commerceId, branchId)}/pedidos/${encodeURIComponent(orderId)}/confirmar`, body),
    requestAccount: (commerceId, branchId, orderId, body) => idempotentRequest(`pedido:${orderId}:solicitar-cuenta`, `${path(commerceId, branchId)}/pedidos/${encodeURIComponent(orderId)}/solicitar-cuenta`, body),
    addItem: (commerceId, branchId, orderId, body) => idempotentRequest(`pedido:${orderId}:item:nuevo`, `${path(commerceId, branchId)}/pedidos/${encodeURIComponent(orderId)}/items`, body),
    updateOrder: (commerceId, branchId, orderId, body) => idempotentPatch(`pedido:${orderId}`, `${path(commerceId, branchId)}/pedidos/${encodeURIComponent(orderId)}`, body),
    updateItem: (commerceId, branchId, orderId, itemId, body) => idempotentPatch(`pedido:${orderId}:item:${itemId}`, `${path(commerceId, branchId)}/pedidos/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}`, body),
    annulItem: (commerceId, branchId, orderId, itemId, body) => idempotentRequest(`pedido:${orderId}:item:${itemId}:anular`, `${path(commerceId, branchId)}/pedidos/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}/anular`, body),
    cancelOrder: (commerceId, branchId, orderId, body) => idempotentRequest(`pedido:${orderId}:cancelar`, `${path(commerceId, branchId)}/pedidos/${encodeURIComponent(orderId)}/cancelar`, body),
    kitchenTickets: async (commerceId, branchId, signal, sectorId) => {
        const result = await request(`${path(commerceId, branchId)}/comandas${sectorId ? `?sector_id=${encodeURIComponent(sectorId)}` : ''}`, { signal });
        return Array.isArray(result) ? result : result.items;
    },
    updateKitchenItem: (commerceId, branchId, ticketId, itemId, body) => idempotentPatch(`comanda:${ticketId}:item:${itemId}`, `${path(commerceId, branchId)}/comandas/${encodeURIComponent(ticketId)}/items/${encodeURIComponent(itemId)}`, body),
    currentCash: (commerceId, branchId, signal) => request(`${path(commerceId, branchId)}/caja/actual`, { signal }),
    cashBoxes: (commerceId, branchId, signal) => request(`${path(commerceId, branchId)}/caja/cajas`, { signal }),
    openCash: (commerceId, branchId, body) => idempotentRequest(`caja:abrir:${commerceId}:${branchId}`, `${path(commerceId, branchId)}/caja/abrir`, body),
    cashMovement: (commerceId, branchId, body) => idempotentRequest(`caja:movimiento:${commerceId}:${branchId}:${body.sesion_id}`, `${path(commerceId, branchId)}/caja/movimientos`, body),
    closeCash: (commerceId, branchId, body) => idempotentRequest(`caja:cerrar:${commerceId}:${branchId}`, `${path(commerceId, branchId)}/caja/cerrar`, body),
    confirmAccount: (commerceId, branchId, orderId, body) => idempotentRequest(`pedido:${orderId}:cuenta:confirmar`, `${path(commerceId, branchId)}/pedidos/${encodeURIComponent(orderId)}/cuenta/confirmar`, body),
    createAccount: (commerceId, branchId, orderId, body) => idempotentRequest(`pedido:${orderId}:cuenta:nueva`, `${path(commerceId, branchId)}/pedidos/${encodeURIComponent(orderId)}/cuentas`, body),
    assignAccountItems: (commerceId, branchId, orderId, accountId, body) => idempotentPut(`pedido:${orderId}:cuenta:${accountId}:asignaciones`, `${path(commerceId, branchId)}/pedidos/${encodeURIComponent(orderId)}/cuentas/${encodeURIComponent(accountId)}/asignaciones`, body),
    confirmSpecificAccount: (commerceId, branchId, orderId, accountId, body) => idempotentRequest(`pedido:${orderId}:cuenta:${accountId}:confirmar`, `${path(commerceId, branchId)}/pedidos/${encodeURIComponent(orderId)}/cuentas/${encodeURIComponent(accountId)}/confirmar`, body),
    registerPayments: (commerceId, branchId, orderId, body) => idempotentRequest(`pedido:${orderId}:pagos`, `${path(commerceId, branchId)}/pedidos/${encodeURIComponent(orderId)}/pagos`, body),
    registerAccountPayments: (commerceId, branchId, orderId, accountId, body) => idempotentRequest(`pedido:${orderId}:cuenta:${accountId}:pagos`, `${path(commerceId, branchId)}/pedidos/${encodeURIComponent(orderId)}/cuentas/${encodeURIComponent(accountId)}/pagos`, body),
    transferConsumption: (commerceId, branchId, sourceOrderId, body) => idempotentRequest(`pedido:${sourceOrderId}:traslado`, `${path(commerceId, branchId)}/pedidos/${encodeURIComponent(sourceOrderId)}/traslados`, body),
    kitchenSectors: (commerceId, branchId, signal) => request(`${path(commerceId, branchId)}/sectores-cocina`, { signal }),
    createKitchenSector: (commerceId, branchId, body) => idempotentRequest(`sector:nuevo:${commerceId}:${branchId}`, `${path(commerceId, branchId)}/sectores-cocina`, body),
    updateKitchenSector: (commerceId, branchId, sectorId, body) => idempotentPatch(`sector:${sectorId}`, `${path(commerceId, branchId)}/sectores-cocina/${encodeURIComponent(sectorId)}`, body),
    assignProductSector: (commerceId, branchId, productId, body) => idempotentPut(`producto:${productId}:sector-cocina`, `${path(commerceId, branchId)}/productos/${encodeURIComponent(productId)}/sector-cocina`, body),
};
