import { request } from '../../shared/api/client';
const commercePath = (id) => `/comercios/${encodeURIComponent(id)}`;
export const organizationApi = {
    commerces: (signal) => request('/comercios', { signal }),
    commerce: (id, signal) => request(commercePath(id), { signal }),
    updateCommerce: (id, body, idempotencyKey, serializedBody) => request(commercePath(id), { method: 'PATCH', body, idempotencyKey, serializedBody }),
    branches: (id, signal) => request(`${commercePath(id)}/sucursales`, { signal }),
    createBranch: (id, body, idempotencyKey, serializedBody) => request(`${commercePath(id)}/sucursales`, { method: 'POST', body, idempotencyKey, serializedBody }),
    updateBranch: (id, branch, body, idempotencyKey, serializedBody) => request(`${commercePath(id)}/sucursales/${encodeURIComponent(branch)}`, { method: 'PATCH', body, idempotencyKey, serializedBody }),
    members: (id, signal) => request(`${commercePath(id)}/miembros`, { signal }),
    createMember: (id, body, idempotencyKey, serializedBody) => request(`${commercePath(id)}/miembros`, { method: 'POST', body, idempotencyKey, serializedBody }),
    updateMember: (id, member, body, idempotencyKey, serializedBody) => request(`${commercePath(id)}/miembros/${encodeURIComponent(member)}`, { method: 'PATCH', body, idempotencyKey, serializedBody }),
};
