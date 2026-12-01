import { request } from '../../shared/api/client'
import type { Branch, BranchInput, Commerce, CommerceAccess, EmployeeRole, Member, MemberInput } from './types'

const commercePath = (id: string) => `/comercios/${encodeURIComponent(id)}`
export const organizationApi = {
  commerces: (signal?: AbortSignal) => request<CommerceAccess[]>('/comercios', { signal }),
  commerce: (id: string, signal: AbortSignal) => request<Commerce>(commercePath(id), { signal }),
  updateCommerce: (id: string, body: Pick<Commerce, 'nombre' | 'razon_social' | 'cuit'>, idempotencyKey: string, serializedBody: string) => request<Commerce>(commercePath(id), { method: 'PATCH', body, idempotencyKey, serializedBody }),
  branches: (id: string, signal: AbortSignal) => request<Branch[]>(`${commercePath(id)}/sucursales`, { signal }),
  createBranch: (id: string, body: BranchInput, idempotencyKey: string, serializedBody: string) => request<Branch>(`${commercePath(id)}/sucursales`, { method: 'POST', body, idempotencyKey, serializedBody }),
  updateBranch: (id: string, branch: string, body: Partial<BranchInput & { activo: boolean }>, idempotencyKey: string, serializedBody: string) => request<Branch>(`${commercePath(id)}/sucursales/${encodeURIComponent(branch)}`, { method: 'PATCH', body, idempotencyKey, serializedBody }),
  members: (id: string, signal: AbortSignal) => request<Member[]>(`${commercePath(id)}/miembros`, { signal }),
  createMember: (id: string, body: MemberInput, idempotencyKey: string, serializedBody: string) => request(`${commercePath(id)}/miembros`, { method: 'POST', body, idempotencyKey, serializedBody }),
  updateMember: (id: string, member: string, body: { rol?: EmployeeRole; activo?: boolean }, idempotencyKey: string, serializedBody: string) => request(`${commercePath(id)}/miembros/${encodeURIComponent(member)}`, { method: 'PATCH', body, idempotencyKey, serializedBody }),
  // Without Idempotency-Key on purpose: the server never stores password fingerprints.
  resetMemberPassword: (id: string, member: string, password: string) => request(`${commercePath(id)}/miembros/${encodeURIComponent(member)}/password`, { method: 'POST', body: { password } }),
}
