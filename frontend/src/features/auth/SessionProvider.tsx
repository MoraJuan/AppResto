import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { accessChangedEvent, ApiError, errorMessage, request, sessionExpiredEvent, setCsrfToken } from '../../shared/api/client'
import type { CommerceAccess } from '../organization/types'

// debe_cambiar_password is true after an owner reset: the API only allows
// session, password change and logout until the user picks a new password.
type User = { id: string; nombre: string; email: string; debe_cambiar_password?: boolean }
type Session = { usuario: User; comercios: CommerceAccess[]; csrf_token: string }
type State = { status: 'checking' | 'anonymous' | 'active' | 'error'; session?: Session; message: string }
type SessionContext = State & { login: (email: string, password: string) => Promise<void>; logout: () => Promise<void>; refresh: () => Promise<void>; changePassword: (current: string, next: string) => Promise<void> }
const Context = createContext<SessionContext | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: 'checking', message: '' })
  const generation = useRef(0)
  const refresh = useCallback(async () => {
    const ticket = ++generation.current
    try {
      const session = await request<Session>('/auth/session', { notifyUnauthorized: false })
      if (ticket !== generation.current) return
      setCsrfToken(session.csrf_token)
      setState({ status: 'active', session, message: '' })
    } catch (error) {
      if (ticket !== generation.current) return
      if (error instanceof ApiError && error.status === 401) {
        setCsrfToken('')
        setState(current => ({ status: 'anonymous', message: current.status === 'active' ? 'Tu sesión terminó. Ingresá nuevamente.' : '' }))
      } else {
        setState(current => current.status === 'active' ? current : { status: 'error', message: errorMessage(error) })
      }
    }
  }, [])
  useEffect(() => {
    void refresh()
    const expired = () => {
      generation.current++
      setCsrfToken('')
      setState({ status: 'anonymous', message: 'Tu sesión terminó. Ingresá nuevamente.' })
    }
    const focus = () => { void refresh() }
    window.addEventListener(sessionExpiredEvent, expired)
    window.addEventListener('focus', focus)
    window.addEventListener(accessChangedEvent, focus)
    return () => { generation.current++; window.removeEventListener(sessionExpiredEvent, expired); window.removeEventListener('focus', focus); window.removeEventListener(accessChangedEvent, focus) }
  }, [refresh])

  const login = async (email: string, password: string) => {
    const ticket = ++generation.current
    const result = await request<{ usuario: User; csrf_token: string }>('/auth/login', { method: 'POST', body: { email, password }, notifyUnauthorized: false })
    if (ticket !== generation.current) return
    setCsrfToken(result.csrf_token)
    // Read the authoritative commerce list and current roles after authentication.
    const session = await request<Session>('/auth/session')
    if (ticket !== generation.current) return
    setState({ status: 'active', session, message: '' })
  }
  const logout = async () => {
    await request('/auth/logout', { method: 'POST' })
    generation.current++
    setCsrfToken('')
    setState({ status: 'anonymous', message: '' })
  }
  // The current session keeps working with the same CSRF token; the server
  // closes the other ones. Refresh to clear a forced-change flag.
  const changePassword = async (current: string, next: string) => {
    await request('/auth/password', { method: 'POST', body: { password_actual: current, password_nueva: next } })
    await refresh()
  }
  return <Context.Provider value={{ ...state, login, logout, refresh, changePassword }}>{children}</Context.Provider>
}

export function useSession() {
  const context = useContext(Context)
  if (!context) throw new Error('SessionProvider is required')
  return context
}
