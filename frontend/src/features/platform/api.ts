import { createApiClient } from '../../shared/api/client'
export const { request, setCsrfToken, sessionExpiredEvent } = createApiClient(
  '/api/v1/plataforma',
  'resto-platform',
)
export type Commerce = {
  id: string
  nombre: string
  slug: string
  estado: 'activo' | 'inactivo'
  moneda: string
  creado_en: string
  razon_social?: string | null
  cuit?: string | null
}
export type Detail = Commerce & {
  sucursales: {
    id: string
    nombre: string
    activo: boolean
    zona_horaria: string
    corte_dia_operativo: string
  }[]
  propietarios: { id: string; nombre: string; email: string; activo: boolean; estado_usuario: string }[]
}
