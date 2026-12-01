import { idempotentPut, request } from '../../shared/api/client';
export const catalogApi = {
    load: (commerce, branch, signal) => request(`/comercios/${commerce}/sucursales/${branch}/catalogo`, { signal }),
    setFavorite: (commerce, branch, product, favorito) => idempotentPut(`producto:${product}:favorito`, `/comercios/${commerce}/sucursales/${branch}/productos/${encodeURIComponent(product)}/favorito`, { favorito }),
    setComboComponents: (commerce, branch, product, version, componentes) => idempotentPut(`producto:${product}:componentes-combo`, `/comercios/${commerce}/sucursales/${branch}/productos/${encodeURIComponent(product)}/componentes-combo`, { version_esperada: version, componentes }),
    save: (commerce, resource, body, method, idempotencyKey, serializedBody) => request(`/comercios/${commerce}/${resource}`, { method, body, idempotencyKey, serializedBody }),
};
