export class ApiError extends Error {
    status;
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}
export function createApiClient(base, namespace) {
    let csrfToken = '';
    const sessionExpiredEvent = `${namespace}:session-expired`;
    const accessChangedEvent = `${namespace}:access-changed`;
    function setCsrfToken(token) { csrfToken = token; }
    async function request(path, options = {}) {
        const headers = new Headers({ Accept: 'application/json' });
        if (options.body !== undefined || options.serializedBody !== undefined)
            headers.set('Content-Type', 'application/json');
        if (options.method && options.method !== 'GET' && csrfToken)
            headers.set('X-CSRF-Token', csrfToken);
        if (options.idempotencyKey)
            headers.set('Idempotency-Key', options.idempotencyKey);
        const timeout = AbortSignal.timeout(15_000);
        const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
        let response;
        try {
            response = await fetch(`${base}${path}`, { method: options.method ?? 'GET', credentials: 'same-origin', headers, signal, body: options.body === undefined && options.serializedBody === undefined ? undefined : options.serializedBody ?? JSON.stringify(options.body) });
        }
        catch (error) {
            if (options.signal?.aborted)
                throw error;
            throw new ApiError(0, 'No pudimos conectar con el servidor. Volvé a intentar.');
        }
        if (!response.ok) {
            const payload = (await response.json().catch(() => null));
            if (response.status === 401 && options.notifyUnauthorized !== false) {
                setCsrfToken('');
                window.dispatchEvent(new Event(sessionExpiredEvent));
            }
            if (response.status === 403 && path.startsWith('/comercios'))
                window.dispatchEvent(new Event(accessChangedEvent));
            throw new ApiError(response.status, payload?.error ?? 'No pudimos completar la solicitud.');
        }
        if (response.status === 204)
            return undefined;
        return response.json();
    }
    return { request, setCsrfToken, sessionExpiredEvent, accessChangedEvent };
}
export const { request, setCsrfToken, sessionExpiredEvent, accessChangedEvent } = createApiClient('/api/v1', 'resto');
const pendingMutations = new Map();
async function idempotent(identity, path, body, method) {
    const serialized = JSON.stringify(body);
    const current = pendingMutations.get(identity);
    const pending = current?.body === serialized ? current : { key: crypto.randomUUID(), body: serialized };
    pendingMutations.set(identity, pending);
    try {
        const result = await request(path, { method, serializedBody: pending.body, idempotencyKey: pending.key });
        pendingMutations.delete(identity);
        return result;
    }
    catch (error) {
        if (error instanceof ApiError && error.status > 0 && error.status < 500)
            pendingMutations.delete(identity);
        throw error;
    }
}
export const idempotentRequest = (identity, path, body) => idempotent(identity, path, body, 'POST');
export const idempotentPatch = (identity, path, body) => idempotent(identity, path, body, 'PATCH');
export const idempotentPut = (identity, path, body) => idempotent(identity, path, body, 'PUT');
export const idempotentDelete = (identity, path, body) => idempotent(identity, path, body, 'DELETE');
export function errorMessage(error) { return error instanceof Error ? error.message : 'No pudimos completar la solicitud.'; }
