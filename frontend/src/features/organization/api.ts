import { request } from '../../shared/api/client'
import type { Branch, BranchInput, Commerce, CommerceAccess, EmployeeRole, Member, MemberInput } from './types'

const commercePath = (id: string) => `/comercios/${encodeURIComponent(id)}`
export const organizationApi = {
  commerces: (signal?: AbortSignal) => request<CommerceAccess[]>('/comercios', { signal }),
  commerce: (id: string, signal: AbortSignal) => request<Commerce>(commercePath(id), { signal }),
  updateCommerce: (id: string, body: Pick<Commerce, 'nombre' | 'razon_social' | 'cuit'>) => request<Commerce>(commercePath(id), { method: 'PATCH', body }),
  branches: (id: string, signal: AbortSignal) => request<Branch[]>(`${commercePath(id)}/sucursales`, { signal }),
  createBranch: (id: string, body: BranchInput) => request<Branch>(`${commercePath(id)}/sucursales`, { method: 'POST', body }),
  updateBranch: (id: string, branch: string, body: Partial<BranchInput & { activo: boolean }>) => request<Branch>(`${commercePath(id)}/sucursales/${encodeURIComponent(branch)}`, { method: 'PATCH', body }),
  members: (id: string, signal: AbortSignal) => request<Member[]>(`${commercePath(id)}/miembros`, { signal }),
  createMember: (id: string, body: MemberInput) => request(`${commercePath(id)}/miembros`, { method: 'POST', body }),
  updateMember: (id: string, member: string, body: { rol?: EmployeeRole; activo?: boolean }) => request(`${commercePath(id)}/miembros/${encodeURIComponent(member)}`, { method: 'PATCH', body }),
}
