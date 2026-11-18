import { useCallback, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useLocation } from 'react-router-dom'
import { request, type Commerce, type Detail } from './api'
import { useResource } from '../../shared/hooks/useResource'
import { errorMessage } from '../../shared/api/client'
import { ErrorNotice, Loading } from '../../shared/ui/Feedback'
import { Modal } from '../../shared/ui/Modal'
function State({ state }: { state: string }) {
  return (
    <span className={`badge ${state === 'activo' ? '' : 'inactive'}`}>
      {state === 'activo' ? 'Activo' : 'Suspendido'}
    </span>
  )
}
export function CommerceList() {
  const [filters, setFilters] = useState({ q: '', estado: '', pagina: 1 })
  const load = useCallback(
    (signal: AbortSignal) =>
      request<{ comercios: Commerce[]; total: number }>(
        `/comercios?${new URLSearchParams({ q: filters.q, estado: filters.estado, pagina: String(filters.pagina), limite: '25' })}`,
        { signal },
      ),
    [filters],
  )
  const resource = useResource(load)
  function search(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const d = new FormData(e.currentTarget)
    setFilters({ q: String(d.get('q')), estado: String(d.get('estado')), pagina: 1 })
  }
  return (
    <section>
      <div className="page-heading">
        <div>
          <span className="eyebrow">PLATAFORMA</span>
          <h1>Comercios</h1>
          <p className="muted">Gestioná el alta y el acceso de los negocios a App Resto.</p>
        </div>
        <Link className="button primary" to="/plataforma/comercios/nuevo">
          Nuevo comercio
        </Link>
      </div>
      <form className="platform-filters" onSubmit={search}>
        <div>
          <label htmlFor="search">Nombre o slug</label>
          <input id="search" name="q" type="search" maxLength={120} />
        </div>
        <div>
          <label htmlFor="state-filter">Estado</label>
          <select id="state-filter" name="estado">
            <option value="">Todos</option>
            <option value="activo">Activos</option>
            <option value="inactivo">Suspendidos</option>
          </select>
        </div>
        <button className="button secondary" type="submit">
          Buscar
        </button>
      </form>
      {resource.loading && <Loading />}
      {resource.error && <ErrorNotice message={resource.error} retry={resource.reload} />}
      {resource.data && (
        <>
          <p className="muted" role="status">
            {resource.data.total} comercios encontrados
          </p>
          {resource.data.comercios.length ? (
            <div className="commerce-grid">
              {resource.data.comercios.map((c) => (
                <Link className="commerce-card platform-commerce-card" key={c.id} to={`/plataforma/comercios/${c.id}`}>
                  <State state={c.estado} />
                  <h2>{c.nombre}</h2>
                  <p>
                    {c.slug} · {c.moneda}
                  </p>
                  <p>Alta: {new Date(c.creado_en).toLocaleDateString('es-AR')}</p>
                  <span className="card-link">Ver detalle →</span>
                </Link>
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <h2>No hay comercios para esta búsqueda</h2>
              <p>Cambiá los filtros o registrá un comercio.</p>
            </div>
          )}
          <div className="form-actions">
            <button
              className="button secondary"
              disabled={filters.pagina === 1}
              onClick={() => setFilters({ ...filters, pagina: filters.pagina - 1 })}
            >
              Anterior
            </button>
            <span className="pagination-label">Página {filters.pagina}</span>
            <button
              className="button secondary"
              disabled={filters.pagina * 25 >= resource.data.total}
              onClick={() => setFilters({ ...filters, pagina: filters.pagina + 1 })}
            >
              Siguiente
            </button>
          </div>
        </>
      )}
    </section>
  )
}
export function CreateCommerce() {
  const navigate = useNavigate()
  const [mode, setMode] = useState('nuevo')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [uncertain, setUncertain] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const d = new FormData(form)
    const input = Object.fromEntries(d)
    setBusy(true)
    setError('')
    setUncertain(false)
    try {
      const result = await request<{ comercio_id: string }>('/comercios', { method: 'POST', body: input })
      form.reset()
      navigate(`/plataforma/comercios/${result.comercio_id}`, { state: { created: true } })
    } catch (e) {
      setError(errorMessage(e))
      setUncertain(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section>
      <div className="page-heading">
        <div>
          <span className="eyebrow">PLATAFORMA</span>
          <h1>Nuevo comercio</h1>
          <p className="muted">Creá el negocio, su primera sucursal y el acceso del propietario.</p>
        </div>
      </div>
      <form className="platform-form" onSubmit={submit}>
        {error && <ErrorNotice message={error} />}{' '}
        {uncertain && (
          <p className="field-hint">
            Si se interrumpió la conexión, revisá el listado antes de repetir el alta. El slug es único.
          </p>
        )}
        <fieldset disabled={busy}>
          <h2>Comercio y sucursal</h2>
          <label htmlFor="trade-name">Nombre del comercio</label>
          <input id="trade-name" name="comercio" maxLength={120} required autoFocus />
          <label htmlFor="trade-slug">Slug</label>
          <input
            id="trade-slug"
            name="slug"
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            maxLength={80}
            required
            aria-describedby="slug-hint"
          />
          <p id="slug-hint" className="field-hint">
            Identificador único, con minúsculas, números y guiones.
          </p>
          <label htmlFor="branch-name">Primera sucursal</label>
          <input id="branch-name" name="sucursal" maxLength={120} defaultValue="Principal" required />
          <div className="platform-form-grid">
            <div>
              <label htmlFor="currency">Moneda</label>
              <input
                id="currency"
                name="moneda"
                defaultValue="ARS"
                pattern="[A-Z]{3}"
                maxLength={3}
                required
              />
            </div>
            <div>
              <label htmlFor="cutoff">Corte del día operativo</label>
              <input id="cutoff" name="corte" type="time" defaultValue="00:00" required />
            </div>
          </div>
          <label htmlFor="zone">Zona horaria</label>
          <input id="zone" name="zona_horaria" defaultValue="America/Argentina/Buenos_Aires" required />
          <h2>Propietario</h2>
          <label htmlFor="owner-mode">Tipo de cuenta</label>
          <select id="owner-mode" name="modo" value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="nuevo">Crear usuario nuevo</option>
            <option value="existente">Vincular usuario existente</option>
          </select>
          <label htmlFor="owner-email">Correo del propietario</label>
          <input id="owner-email" type="email" name="email" maxLength={254} autoComplete="off" required />
          {mode === 'nuevo' ? (
            <>
              <label htmlFor="owner-name">Nombre del propietario</label>
              <input id="owner-name" name="nombre" maxLength={120} autoComplete="off" required />
              <label htmlFor="owner-password">Contraseña inicial</label>
              <input
                id="owner-password"
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={256}
                required
                aria-describedby="password-hint"
              />
              <p className="field-hint" id="password-hint">
                Al menos 12 caracteres. Entregala al propietario por el canal acordado.
              </p>
            </>
          ) : (
            <p className="notice">
              El correo debe pertenecer a un usuario activo. Se conservan su nombre y contraseña.
            </p>
          )}
          <div className="form-actions">
            <Link
              className="button secondary"
              to="/plataforma/comercios"
              onClick={(e) => {
                if (busy) e.preventDefault()
              }}
            >
              Cancelar
            </Link>
            <button className="button primary" type="submit">
              {busy ? 'Creando…' : 'Crear comercio'}
            </button>
          </div>
        </fieldset>
      </form>
    </section>
  )
}
export function CommerceDetail() {
  const { id } = useParams()
  return <DetailWorkspace key={id} id={id!} />
}
function DetailWorkspace({ id }: { id: string }) {
  const load = useCallback((signal: AbortSignal) => request<Detail>(`/comercios/${id}`, { signal }), [id])
  const resource = useResource(load)
  const [change, setChange] = useState(false)
  const location = useLocation()
  const [success, setSuccess] = useState(location.state?.created ? 'Comercio creado. Entregá el acceso inicial al propietario por el canal acordado.' : '')
  if (resource.loading) return <Loading />
  if (resource.error) return <ErrorNotice message={resource.error} retry={resource.reload} />
  const c = resource.data
  if (!c) return null
  return (
    <section>
      <Link className="card-link" to="/plataforma/comercios">
        ← Volver a comercios
      </Link>
      <div className="page-heading">
        <div>
          <span className="eyebrow">DETALLE ADMINISTRATIVO</span>
          <h1>{c.nombre}</h1>
          <p className="muted">
            {c.slug} · {c.moneda}
          </p>
          <State state={c.estado} />
        </div>
        <button
          className="button secondary"
          onClick={() => {
            setSuccess('')
            setChange(true)
          }}
        >
          {c.estado === 'activo' ? 'Suspender comercio' : 'Reactivar comercio'}
        </button>
      </div>
      {success && (
        <div className="notice success" role="status">
          {success}
        </div>
      )}
      {c.estado === 'inactivo' && (
        <p className="notice">
          Este comercio está suspendido. Sus miembros no pueden acceder; los datos se conservan.
        </p>
      )}
      <h2>Propietarios</h2>
      <div className="branch-grid">
        {c.propietarios.map((p) => (
          <article className="branch-card" key={p.id}>
            <h3>{p.nombre}</h3>
            <p>{p.email}</p>
            <p className="muted">
              {p.activo && p.estado_usuario === 'activo' ? 'Cuenta y pertenencia activas' : 'Acceso inactivo'}
            </p>
          </article>
        ))}
      </div>
      <h2 className="platform-section-title">Sucursales</h2>
      <div className="branch-grid">
        {c.sucursales.map((s) => (
          <article className="branch-card" key={s.id}>
            <h3>{s.nombre}</h3>
            <p>{s.activo ? 'Activa' : 'Inactiva'}</p>
            <dl className="branch-details">
              <div>
                <dt>Zona horaria</dt>
                <dd>{s.zona_horaria}</dd>
              </div>
              <div>
                <dt>Corte operativo</dt>
                <dd>{s.corte_dia_operativo}</dd>
              </div>
            </dl>
          </article>
        ))}
      </div>
      {change && (
        <StateForm
          commerce={c}
          onClose={() => setChange(false)}
          onSaved={() => {
            setChange(false)
            setSuccess('Estado actualizado.')
            resource.reload()
          }}
        />
      )}
    </section>
  )
}
function StateForm({
  commerce: c,
  onClose,
  onSaved,
}: {
  commerce: Commerce
  onClose: () => void
  onSaved: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const target = c.estado === 'activo' ? 'inactivo' : 'activo'
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const d = new FormData(e.currentTarget)
    setBusy(true)
    setError('')
    try {
      await request(`/comercios/${c.id}/estado`, {
        method: 'PATCH',
        body: { estado: target, estado_esperado: c.estado, motivo: String(d.get('motivo')).trim() },
      })
      onSaved()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title={target === 'inactivo' ? 'Suspender comercio' : 'Reactivar comercio'}
      onClose={onClose}
      busy={busy}
    >
      <form onSubmit={submit}>
        {error && <ErrorNotice message={error} />}
        <p>
          {target === 'inactivo'
            ? `Los miembros de ${c.nombre} perderán acceso a este comercio. Sus otros comercios seguirán disponibles.`
            : `Los miembros con acceso activo podrán volver a ingresar a ${c.nombre}.`}
        </p>
        <fieldset disabled={busy}>
          <label htmlFor="reason">Motivo</label>
          <input id="reason" name="motivo" maxLength={500} required autoFocus />
          <div className="form-actions">
            <button className="button secondary" type="button" onClick={onClose}>
              Cancelar
            </button>
            <button className="button primary" type="submit">
              {busy ? 'Guardando…' : 'Confirmar cambio'}
            </button>
          </div>
        </fieldset>
      </form>
    </Modal>
  )
}
