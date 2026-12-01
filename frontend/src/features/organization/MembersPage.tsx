import { useCallback, useRef, useState, type FormEvent } from 'react'
import { Navigate, useOutletContext } from 'react-router-dom'
import { organizationApi } from './api'
import { roleLabels, type CommerceAccess, type EmployeeRole, type Member, type MemberInput } from './types'
import { useResource } from '../../shared/hooks/useResource'
import { useCommerceEvents } from '../../shared/sync/useCommerceEvents'
import { ApiError, errorMessage } from '../../shared/api/client'
import { ErrorNotice, Loading, Status } from '../../shared/ui/Feedback'
import { Modal } from '../../shared/ui/Modal'

export function MembersPage() {
  const commerce = useOutletContext<CommerceAccess>()
  if (commerce.rol !== 'propietario') return <Navigate to={`/comercios/${commerce.id}/sucursales`} replace />
  return <MembersWorkspace key={commerce.id} commerce={commerce} />
}
function MembersWorkspace({ commerce }: { commerce: CommerceAccess }) {
  const load = useCallback((signal: AbortSignal) => organizationApi.members(commerce.id, signal), [commerce.id])
  const resource = useResource(load)
  useCommerceEvents(commerce.id, undefined, resource.reload)
  const [form, setForm] = useState<Member | 'new' | null>(null)
  const [resetting, setResetting] = useState<Member | null>(null)
  const [search, setSearch] = useState('')
  const [success, setSuccess] = useState('')
  const members = resource.data?.filter(member => `${member.nombre} ${member.email}`.toLocaleLowerCase('es').includes(search.toLocaleLowerCase('es'))) ?? []
  return <section><div className="page-heading"><div><span className="eyebrow">ACCESOS</span><h1>Empleados</h1><p className="muted">Organizá quién puede entrar y con qué rol.</p></div><button className="button primary" onClick={() => { setSuccess(''); setForm('new') }}>Dar acceso</button></div>
    {success && <div className="notice success" role="status">{success}</div>}
    <div className="list-toolbar"><div><strong>{resource.data?.length ?? '—'}</strong><span className="muted"> {resource.data?.length === 1 ? 'persona' : 'personas'} en el comercio</span></div><div className="search-field"><label className="sr-only" htmlFor="member-search">Buscar empleado</label><input id="member-search" type="search" placeholder="Buscar por nombre o correo…" value={search} onChange={event => setSearch(event.target.value)} /></div></div>
    {resource.loading && <Loading />}{resource.error && <ErrorNotice message={resource.error} retry={resource.reload} />}
    {resource.data && (members.length ? <div className="member-list">{members.map(member => <article className="member-row" key={member.id}>
      <div className="member-identity"><span className="avatar" aria-hidden="true">{member.nombre.slice(0, 1).toUpperCase()}</span><div><h2>{member.nombre}</h2><p>{member.email}</p></div></div><span className="member-role">{roleLabels[member.rol]}</span><Status active={member.activo} />
      {member.rol === 'propietario' ? <span className="small muted protected-label">Acceso protegido</span> : <span className="member-actions"><button className="button secondary" onClick={() => { setSuccess(''); setForm(member) }} aria-label={`Editar acceso de ${member.nombre}`}>Editar acceso</button><button className="button secondary" onClick={() => { setSuccess(''); setResetting(member) }} aria-label={`Restablecer contraseña de ${member.nombre}`}>Restablecer contraseña</button></span>}
    </article>)}</div> : <div className="empty-state"><h2>No encontramos personas</h2><p>{search ? 'Probá con otro nombre o correo.' : 'Dale acceso a una persona para sumarla al comercio.'}</p></div>)}
    {form && <MemberForm commerceId={commerce.id} member={form === 'new' ? undefined : form} onClose={() => setForm(null)} onSaved={() => { setSuccess(form === 'new' ? 'Acceso creado.' : 'Acceso actualizado.'); setForm(null); resource.reload() }} />}
    {resetting && <PasswordResetForm commerceId={commerce.id} member={resetting} onClose={() => setResetting(null)} onSaved={() => { setSuccess(`Contraseña restablecida. ${resetting.nombre} tendrá que cambiarla al ingresar.`); setResetting(null) }} />}
  </section>
}
function PasswordResetForm({ commerceId, member, onClose, onSaved }: { commerceId: string; member: Member; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const password = String(new FormData(event.currentTarget).get('password'))
    setError('')
    if (Array.from(password).length < 12 || new TextEncoder().encode(password).length > 256) { setError('La contraseña requiere al menos 12 caracteres y hasta 256 bytes.'); return }
    setBusy(true)
    try { await organizationApi.resetMemberPassword(commerceId, member.id, password); onSaved() }
    catch (error) { setError(errorMessage(error)) }
    finally { setBusy(false) }
  }
  return <Modal title="Restablecer contraseña" onClose={onClose} busy={busy}><form onSubmit={submit} noValidate>{error && <ErrorNotice message={error} />}<fieldset disabled={busy}>
    <div className="form-summary"><strong>{member.nombre}</strong><p>{member.email}</p></div>
    <label htmlFor="reset-password">Contraseña temporal</label><input id="reset-password" type="password" name="password" autoComplete="new-password" minLength={12} required autoFocus aria-describedby="reset-password-hint" />
    <p id="reset-password-hint" className="field-hint">Al menos 12 caracteres. Se cierran sus sesiones abiertas y tendrá que elegir una contraseña nueva al ingresar. Compartila de forma privada.</p>
    <div className="form-actions"><button type="button" className="button secondary" onClick={onClose}>Cancelar</button><button type="submit" className="button primary">{busy ? 'Guardando…' : 'Restablecer contraseña'}</button></div>
  </fieldset></form></Modal>
}
function MemberForm({ commerceId, member, onClose, onSaved }: { commerceId: string; member?: Member; onClose: () => void; onSaved: () => void }) {
  const [mode, setMode] = useState<'new' | 'existing'>('new')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pendingMutation = useRef<{ fingerprint: string; key: string; serializedBody: string } | null>(null)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const data = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try {
      const role = String(data.get('rol')) as EmployeeRole
      let pathMember = member?.id ?? null
      let body: MemberInput | { rol: EmployeeRole; activo: boolean }
      if (member) body = { rol: role, activo: data.get('activo') === 'on' }
      else {
        const input: MemberInput = { email: String(data.get('email')).trim(), rol: role }
        if (mode === 'new') {
          input.nombre = String(data.get('nombre')).trim()
          input.password = String(data.get('password'))
          if (Array.from(input.password).length < 12 || new TextEncoder().encode(input.password).length > 256) throw new Error('La contraseña requiere al menos 12 caracteres y hasta 256 bytes.')
        }
        body = input
      }
      const fingerprint = JSON.stringify([commerceId, pathMember, body])
      if (!pendingMutation.current || pendingMutation.current.fingerprint !== fingerprint) pendingMutation.current = { fingerprint, key: crypto.randomUUID(), serializedBody: JSON.stringify(body) }
      const pending = pendingMutation.current
      const [pendingCommerce, pendingMember] = JSON.parse(pending.fingerprint) as [string, string | null]
      const retryBody = JSON.parse(pending.serializedBody)
      if (pendingMember) await organizationApi.updateMember(pendingCommerce, pendingMember, retryBody, pending.key, pending.serializedBody)
      else await organizationApi.createMember(pendingCommerce, retryBody, pending.key, pending.serializedBody)
      pendingMutation.current = null
      onSaved()
    } catch (error) { if (error instanceof ApiError && error.status >= 400 && error.status < 500) pendingMutation.current = null; setError(errorMessage(error)) } finally { setBusy(false) }
  }
  return <Modal title={member ? 'Editar acceso' : 'Dar acceso a un empleado'} onClose={onClose} busy={busy}><form onSubmit={submit}>{error && <ErrorNotice message={error} />}<fieldset disabled={busy}>
    {member ? <div className="form-summary"><strong>{member.nombre}</strong><p>{member.email}</p></div> : <>
      <label htmlFor="account-mode">Cuenta de la persona</label><select id="account-mode" value={mode} onChange={event => { setMode(event.target.value as 'new' | 'existing'); setError('') }}><option value="new">Crear una cuenta nueva</option><option value="existing">Usar una cuenta existente</option></select>
      <p className="field-hint">{mode === 'existing' ? 'Se conserva su nombre y contraseña. Usá el correo con el que ya ingresa.' : 'Creás su cuenta y le das acceso a este comercio. No se envía un correo de invitación.'}</p>
      <label htmlFor="member-email">Correo electrónico</label><input id="member-email" type="email" name="email" autoComplete="off" maxLength={254} required autoFocus />
      {mode === 'new' && <><label htmlFor="member-name">Nombre de la persona</label><input id="member-name" name="nombre" autoComplete="off" maxLength={120} required /><label htmlFor="member-password">Contraseña inicial</label><input id="member-password" type="password" name="password" autoComplete="new-password" minLength={12} required aria-describedby="password-hint" /><p id="password-hint" className="field-hint">Al menos 12 caracteres. Compartila de forma privada con la persona.</p></>}
    </>}
    <label htmlFor="member-role">Rol en el comercio</label><select id="member-role" name="rol" defaultValue={member?.rol ?? 'mozo'}>{(['encargado', 'cajero', 'mozo', 'cocina'] as EmployeeRole[]).map(role => <option value={role} key={role}>{roleLabels[role]}</option>)}</select>
    <p className="field-hint">En esta etapa, los empleados consultan los datos y las sucursales. La administración corresponde al propietario.</p>
    {member && <div className="check-field"><input id="member-active" name="activo" type="checkbox" defaultChecked={member.activo} /><label htmlFor="member-active">Acceso activo</label><p className="field-hint">Desactivar impide el acceso a este comercio y conserva su cuenta.</p></div>}
    <div className="form-actions"><button type="button" className="button secondary" onClick={onClose}>Cancelar</button><button type="submit" className="button primary">{busy ? 'Guardando…' : member ? 'Guardar cambios' : 'Crear acceso'}</button></div>
  </fieldset></form></Modal>
}
