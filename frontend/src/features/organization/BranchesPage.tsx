import { useCallback, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useOutletContext } from 'react-router-dom'
import { organizationApi } from './api'
import type { Branch, CommerceAccess } from './types'
import { useResource } from '../../shared/hooks/useResource'
import { useCommerceEvents } from '../../shared/sync/useCommerceEvents'
import { ApiError, errorMessage } from '../../shared/api/client'
import { ErrorNotice, Loading, Status } from '../../shared/ui/Feedback'
import { Modal } from '../../shared/ui/Modal'

export function BranchesPage() {
  const commerce = useOutletContext<CommerceAccess>()
  return <BranchesWorkspace key={commerce.id} commerce={commerce} />
}
function BranchesWorkspace({ commerce }: { commerce: CommerceAccess }) {
  const location = useLocation()
  const load = useCallback((signal: AbortSignal) => organizationApi.branches(commerce.id, signal), [commerce.id])
  const resource = useResource(load)
  useCommerceEvents(commerce.id, undefined, resource.reload)
  const [form, setForm] = useState<Branch | 'new' | null>(null)
  const [search, setSearch] = useState('')
  const [success, setSuccess] = useState('')
  const owner = commerce.rol === 'propietario'
  const canConfigureService = owner || commerce.rol === 'encargado'
  const branches = resource.data?.filter(branch => branch.nombre.toLocaleLowerCase('es').includes(search.toLocaleLowerCase('es'))) ?? []
  return <section><div className="page-heading"><div><span className="eyebrow">ORGANIZACIÓN</span><h1>Sucursales</h1><p className="muted">{owner ? 'Administrá los locales de tu comercio.' : 'Consultá los locales disponibles para tu equipo.'}</p></div>{owner && <button className="button primary" onClick={() => { setSuccess(''); setForm('new') }}>Nueva sucursal</button>}</div>
    {success && <div className="notice success" role="status">{success}</div>}
    <div className="list-toolbar"><div><strong>{resource.data?.length ?? '—'}</strong><span className="muted"> {resource.data?.length === 1 ? `sucursal ${owner ? 'registrada' : 'disponible'}` : `sucursales ${owner ? 'registradas' : 'disponibles'}`}</span></div><div className="search-field"><label className="sr-only" htmlFor="branch-search">Buscar sucursal</label><input id="branch-search" type="search" placeholder="Buscar sucursal…" value={search} onChange={event => setSearch(event.target.value)} /></div></div>
    {resource.loading && <Loading />}{resource.error && <ErrorNotice message={resource.error} retry={resource.reload} />}
    {resource.data && (branches.length ? <div className="branch-grid">{branches.map((branch, index) => <article className="branch-card" key={branch.id}>
      <div className="branch-card-top"><span className="branch-number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span><Status active={branch.activo} /></div><h2>{branch.nombre}</h2><p className="branch-address">{branch.direccion || 'Dirección sin informar'}</p>
      <dl className="branch-details"><div><dt>Zona horaria</dt><dd>{branch.zona_horaria}</dd></div><div><dt>Corte del día operativo</dt><dd>{branch.corte_dia_operativo}</dd></div></dl>
      {branch.activo && <Link className="button primary full branch-enter" to={{ pathname: `/comercios/${commerce.id}/sucursales/${branch.id}`, search: location.search }}>Abrir software</Link>}
      {canConfigureService && branch.activo && <Link className="button secondary full" to={{ pathname: `/comercios/${commerce.id}/sucursales/${branch.id}/configuracion-mesas`, search: location.search }}>Salones y mesas</Link>}
      {owner && <button className="button secondary full" onClick={() => { setSuccess(''); setForm(branch) }} aria-label={`Editar sucursal ${branch.nombre}`}>Editar sucursal</button>}
    </article>)}</div> : <div className="empty-state"><h2>{search ? 'No encontramos esa sucursal' : 'Todavía no hay sucursales disponibles'}</h2><p>{search ? 'Probá con otro nombre.' : owner ? 'Creá una sucursal para organizar tu comercio.' : 'El propietario puede revisar la disponibilidad de los locales.'}</p></div>)}
    {form && <BranchForm commerceId={commerce.id} branch={form === 'new' ? undefined : form} onClose={() => setForm(null)} onSaved={() => { setSuccess(form === 'new' ? 'Sucursal creada.' : 'Sucursal actualizada.'); setForm(null); resource.reload() }} />}
  </section>
}

function BranchForm({ commerceId, branch, onClose, onSaved }: { commerceId: string; branch?: Branch; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pendingMutation = useRef<{ fingerprint: string; key: string; serializedBody: string } | null>(null)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const data = new FormData(event.currentTarget)
    const input = { nombre: String(data.get('nombre')).trim(), direccion: String(data.get('direccion')).trim() || null, zona_horaria: String(data.get('zona_horaria')).trim(), corte_dia_operativo: String(data.get('corte')) }
    const body = branch ? { ...input, activo: data.get('activo') === 'on' } : input
    const fingerprint = JSON.stringify([commerceId, branch?.id ?? null, body])
    setBusy(true); setError('')
    try {
      if (!pendingMutation.current || pendingMutation.current.fingerprint !== fingerprint) pendingMutation.current = { fingerprint, key: crypto.randomUUID(), serializedBody: JSON.stringify(body) }
      const pending = pendingMutation.current
      const retryBody = JSON.parse(pending.serializedBody)
      const [pendingCommerce, pendingBranch] = JSON.parse(pending.fingerprint) as [string, string | null]
      if (pendingBranch) await organizationApi.updateBranch(pendingCommerce, pendingBranch, retryBody, pending.key, pending.serializedBody)
      else await organizationApi.createBranch(pendingCommerce, retryBody, pending.key, pending.serializedBody)
      pendingMutation.current = null
      onSaved()
    } catch (error) { if (error instanceof ApiError && error.status >= 400 && error.status < 500) pendingMutation.current = null; setError(errorMessage(error)) } finally { setBusy(false) }
  }
  return <Modal title={branch ? 'Editar sucursal' : 'Nueva sucursal'} onClose={onClose} busy={busy}><form onSubmit={submit}>{error && <ErrorNotice message={error} />}<fieldset disabled={busy}>
    <label htmlFor="branch-name">Nombre de la sucursal</label><input id="branch-name" name="nombre" defaultValue={branch?.nombre ?? ''} maxLength={120} required autoFocus />
    <label htmlFor="branch-address">Dirección <span className="optional">(opcional)</span></label><input id="branch-address" name="direccion" defaultValue={branch?.direccion ?? ''} maxLength={300} />
    <label htmlFor="branch-zone">Zona horaria</label><input id="branch-zone" name="zona_horaria" list="timezones" defaultValue={branch?.zona_horaria ?? 'America/Argentina/Buenos_Aires'} required aria-describedby="zone-hint" /><datalist id="timezones"><option value="America/Argentina/Buenos_Aires" /><option value="America/Argentina/San_Juan" /><option value="America/Argentina/Cordoba" /><option value="UTC" /></datalist><p className="field-hint" id="zone-hint">Usá una zona IANA, por ejemplo America/Argentina/Buenos_Aires.</p>
    <label htmlFor="branch-cutoff">Corte del día operativo</label><input id="branch-cutoff" type="time" name="corte" step={1} defaultValue={branch?.corte_dia_operativo ?? '00:00'} required />
    {branch && <div className="check-field"><input id="branch-active" name="activo" type="checkbox" defaultChecked={branch.activo} /><label htmlFor="branch-active">Sucursal activa</label><p className="field-hint">Las sucursales inactivas dejan de estar disponibles para los empleados.</p></div>}
    <div className="form-actions"><button type="button" className="button secondary" onClick={onClose}>Cancelar</button><button className="button primary" type="submit">{busy ? 'Guardando…' : branch ? 'Guardar cambios' : 'Crear sucursal'}</button></div>
  </fieldset></form></Modal>
}
