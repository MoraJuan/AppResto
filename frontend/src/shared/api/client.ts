export class ApiError extends Error {
  constructor(public readonly status: number, message: string) { super(message) }
}

let csrfToken = ''
export const sessionExpiredEvent = 'resto:session-expired'
export const accessChangedEvent = 'resto:access-changed'
export function setCsrfToken(token: string) { csrfToken = token }

type Options = { method?: 'GET' | 'POST' | 'PATCH'; body?: unknown; signal?: AbortSignal; notifyUnauthorized?: boolean }

export async function request<T>(path: string, options: Options = {}): Promise<T> {
  const headers = new Headers({ Accept: 'application/json' })
  if (options.body !== undefined) headers.set('Content-Type', 'application/json')
  if (options.method && options.method !== 'GET' && csrfToken) headers.set('X-CSRF-Token', csrfToken)
  let response: Response
  const timeout = AbortSignal.timeout(15_000)
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout
  try {
    response = await fetch(`/api/v1${path}`, {
      method: options.method ?? 'GET', credentials: 'same-origin', headers, signal,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    })
  } catch (error) {
    if (options.signal?.aborted) throw error
    throw new ApiError(0, 'No pudimos conectar con el servidor. Volvé a intentar.')
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { error?: string } | null
    if (response.status === 401 && options.notifyUnauthorized !== false) {
      setCsrfToken('')
      window.dispatchEvent(new Event(sessionExpiredEvent))
    }
    if (response.status === 403 && path.startsWith('/comercios')) window.dispatchEvent(new Event(accessChangedEvent))
    throw new ApiError(response.status, payload?.error ?? 'No pudimos completar la solicitud.')
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'No pudimos completar la solicitud.'
}
