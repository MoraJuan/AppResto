export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

type Options = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT'
  body?: unknown
  signal?: AbortSignal
  notifyUnauthorized?: boolean
  idempotencyKey?: string
  serializedBody?: string
}
export function createApiClient(base: string, namespace: string) {
  let csrfToken = ''
  const sessionExpiredEvent = `${namespace}:session-expired`
  const accessChangedEvent = `${namespace}:access-changed`
  function setCsrfToken(token: string) {
    csrfToken = token
  }

  async function request<T>(path: string, options: Options = {}): Promise<T> {
    const headers = new Headers({ Accept: 'application/json' })
    if (options.body !== undefined) headers.set('Content-Type', 'application/json')
    if (options.method && options.method !== 'GET' && csrfToken) headers.set('X-CSRF-Token', csrfToken)
    if (options.idempotencyKey) headers.set('Idempotency-Key', options.idempotencyKey)
    let response: Response
    const timeout = AbortSignal.timeout(15_000)
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout
    try {
      response = await fetch(`${base}${path}`, {
        method: options.method ?? 'GET',
        credentials: 'same-origin',
        headers,
        signal,
        body: options.body === undefined ? undefined : options.serializedBody ?? JSON.stringify(options.body),
      })
    } catch (error) {
      if (options.signal?.aborted) throw error
      throw new ApiError(0, 'No pudimos conectar con el servidor. Volvé a intentar.')
    }
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as { error?: string } | null
      if (response.status === 401 && options.notifyUnauthorized !== false) {
        setCsrfToken('')
        window.dispatchEvent(new Event(sessionExpiredEvent))
      }
      if (response.status === 403 && path.startsWith('/comercios'))
        window.dispatchEvent(new Event(accessChangedEvent))
      throw new ApiError(response.status, payload?.error ?? 'No pudimos completar la solicitud.')
    }
    if (response.status === 204) return undefined as T
    return response.json() as Promise<T>
  }

  return { request, setCsrfToken, sessionExpiredEvent, accessChangedEvent }
}
export const { request, setCsrfToken, sessionExpiredEvent, accessChangedEvent } = createApiClient(
  '/api/v1',
  'resto',
)

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'No pudimos completar la solicitud.'
}
