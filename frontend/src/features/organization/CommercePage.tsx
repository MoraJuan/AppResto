import { useCallback, useRef, useState, type FormEvent } from 'react'
import { useOutletContext } from 'react-router-dom'
import { useSession } from '../auth/SessionProvider'
import { organizationApi } from './api'
import { roleLabels, type CommerceAccess, type Commerce } from './types'
import { useResource } from '../../shared/hooks/useResource'
import { useCommerceEvents } from '../../shared/sync/useCommerceEvents'
import { ApiError, errorMessage } from '../../shared/api/client'
import { ErrorNotice, Loading } from '../../shared/ui/Feedback'
import { Modal } from '../../shared/ui/Modal'

export function CommercePage() {
  const commerce = useOutletContext<CommerceAccess>()
  return <CommerceWorkspace key={commerce.id} commerce={commerce} />
}
function CommerceWorkspace({ commerce }: { commerce: CommerceAccess }) {
  const { refresh } = useSession()
  const load = useCallback((signal: AbortSignal) => organizationApi.commerce(commerce.id, signal), [commerce.id])
  const resource = useResource(load)
  useCommerceEvents(commerce.id, undefined, resource.reload)
  const [editing, setEditing] = useState(false)
  const [success, setSuccess] = useState('')
  const saved = () => { setEditing(false); setSuccess('Datos del comercio actualizados.'); resource.reload(); void refresh() }
  return <section><div className="page-heading"><div><span className="eyebrow">ORGANIZACIÓN</span><h1>Datos del comercio</h1><p className="muted">Información general de tu negocio.</p></div>{commerce.rol === 'propietario' && resource.data && <button className="button primary" onClick={() => { setSuccess(''); setEditing(true) }}>Editar datos</button>}</div>
    {success && <div className="notice success" role="status">{success}</div>}
    {resource.loading && <Loading />}{resource.error && <ErrorNotice message={resource.error} retry={resource.reload} />}
    {resource.data && <div className="panel"><div className="panel-heading"><h2>{resource.data.nombre}</h2><span className="badge">{roleLabels[commerce.rol]}</span></div><dl className="detail-grid">
      <div><dt>Razón social</dt><dd>{resource.data.razon_social || 'Sin informar'}</dd></div><div><dt>CUIT</dt><dd>{resource.data.cuit || 'Sin informar'}</dd></div><div><dt>Moneda</dt><dd>{resource.data.moneda}</dd></div><div><dt>Identificador público</dt><dd>{resource.data.slug}</dd></div>
    </dl>{commerce.rol !== 'propietario' && <p className="muted small">El propietario administra los datos del comercio.</p>}</div>}
    {editing && resource.data && <CommerceForm commerce={resource.data} onClose={() => setEditing(false)} onSaved={saved} />}
  </section>
}
function CommerceForm({ commerce, onClose, onSaved }: { commerce: Commerce; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pendingMutation = useRef<{ fingerprint: string; key: string; serializedBody: string } | null>(null)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const data = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try {
      const body = { nombre: String(data.get('nombre')).trim(), razon_social: String(data.get('razon_social')).trim() || null, cuit: String(data.get('cuit')).trim() || null }
      const fingerprint = JSON.stringify([commerce.id, body])
      if (!pendingMutation.current || pendingMutation.current.fingerprint !== fingerprint) pendingMutation.current = { fingerprint, key: crypto.randomUUID(), serializedBody: JSON.stringify(body) }
      const pending = pendingMutation.current
      const [pendingCommerce] = JSON.parse(pending.fingerprint) as [string]
      await organizationApi.updateCommerce(pendingCommerce, JSON.parse(pending.serializedBody), pending.key, pending.serializedBody)
      pendingMutation.current = null
      onSaved()
    } catch (error) { if (error instanceof ApiError && error.status >= 400 && error.status < 500) pendingMutation.current = null; setError(errorMessage(error)) } finally { setBusy(false) }
  }
  return <Modal title="Editar datos del comercio" onClose={onClose} busy={busy}><form onSubmit={submit}>{error && <ErrorNotice message={error} />}<fieldset disabled={busy}>
    <label htmlFor="commerce-name">Nombre del comercio</label><input id="commerce-name" name="nombre" defaultValue={commerce.nombre} maxLength={120} required autoFocus />
    <label htmlFor="legal-name">Razón social <span className="optional">(opcional)</span></label><input id="legal-name" name="razon_social" defaultValue={commerce.razon_social ?? ''} maxLength={200} />
    <label htmlFor="cuit">CUIT <span className="optional">(opcional)</span></label><input id="cuit" name="cuit" inputMode="numeric" pattern="[0-9]{11}" maxLength={11} defaultValue={commerce.cuit ?? ''} aria-describedby="cuit-hint" /><p id="cuit-hint" className="field-hint">11 dígitos, sin guiones. Dejalo vacío para quitarlo.</p>
    <div className="form-actions"><button type="button" className="button secondary" onClick={onClose}>Cancelar</button><button className="button primary" type="submit">{busy ? 'Guardando…' : 'Guardar cambios'}</button></div>
  </fieldset></form></Modal>
}
