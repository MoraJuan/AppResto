import type { ReactNode } from 'react'

export function ErrorNotice({ message, retry }: { message: string; retry?: () => void }) {
  return <div className="notice error" role="alert"><p>{message}</p>{retry && <button className="button secondary" onClick={retry}>Volver a intentar</button>}</div>
}
export function SuccessNotice({ message }: { message: ReactNode }) {
  return <div className="notice success" role="status">{message}</div>
}
export function Notice({ children }: { children: ReactNode }) {
  return <div className="notice" role="status">{children}</div>
}
export function Loading({ label = 'Cargando información…' }: { label?: string }) {
  return <div className="loading" role="status"><span className="spinner" aria-hidden="true" />{label}</div>
}
export function Status({ active }: { active: boolean }) {
  return <span className={`badge ${active ? 'active' : 'inactive'}`}>{active ? 'Activo' : 'Inactivo'}</span>
}
