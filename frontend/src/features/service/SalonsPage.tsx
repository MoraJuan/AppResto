import { useCallback, useEffect, useMemo, useState, type DragEvent, type FormEvent, type KeyboardEvent } from 'react'
import { Link, useLocation, useOutletContext, useParams, useSearchParams } from 'react-router-dom'
import type { CommerceAccess } from '../organization/types'
import { serviceApi } from './api'
import type { Salon, Table } from './types'
import { useResource } from '../../shared/hooks/useResource'
import { ApiError, errorMessage } from '../../shared/api/client'
import { ErrorNotice, Loading } from '../../shared/ui/Feedback'
import { Modal } from '../../shared/ui/Modal'

const canConfigure = (role: CommerceAccess['rol']) => role === 'propietario' || role === 'encargado'
const cols = 8
const rows = 6
const occupied = (table: Table) => Boolean(table.ocupada || table.pedido_abierto_id)
type Position = { x: number; y: number }

export function SalonsPage() {
  const commerce = useOutletContext<CommerceAccess>()
  const { branchId = '' } = useParams()
  const location = useLocation()
  const allowed = canConfigure(commerce.rol)
  const [params, setParams] = useSearchParams()
  const load = useCallback((signal: AbortSignal) => serviceApi.salons(commerce.id, branchId, signal), [commerce.id, branchId])
  const resource = useResource(load)
  const salons = resource.data ?? []
  const activeId = params.get('salon') || salons[0]?.id || ''
  const activeSalon = salons.find(salon => salon.id === activeId)
  const tables = activeSalon?.mesas ?? []
  const [positions, setPositions] = useState<Record<string, Position>>({})
  const [planDirty, setPlanDirty] = useState(false)
  const [savingPlan, setSavingPlan] = useState(false)
  const [planError, setPlanError] = useState('')
  const [notice, setNotice] = useState('')
  const [salonName, setSalonName] = useState('')
  const [creatingSalon, setCreatingSalon] = useState(false)
  const [savingSalon, setSavingSalon] = useState(false)
  const [salonError, setSalonError] = useState('')
  const [editingSalon, setEditingSalon] = useState(false)
  const [tableEditor, setTableEditor] = useState<Table | 'new' | null>(null)
  const [draggedId, setDraggedId] = useState('')
  const [invalidCell, setInvalidCell] = useState('')
  const branchBase = `/comercios/${commerce.id}/sucursales/${branchId}`
  const orderedSalons = [...salons].sort((a, b) => a.orden - b.orden)
  const availableCells = useMemo(() => {
    const used = new Set(tables.map(table => `${positions[table.id]?.x ?? table.x ?? 0}:${positions[table.id]?.y ?? table.y ?? 0}`))
    return Array.from({ length: cols * rows }, (_, index) => ({ x: index % cols, y: Math.floor(index / cols) })).filter(cell => !used.has(`${cell.x}:${cell.y}`))
  }, [tables, positions])
  useEffect(() => {
    if (!activeSalon) return
    setPositions(Object.fromEntries(tables.map(table => [table.id, { x: table.x ?? 0, y: table.y ?? 0 }])))
    setPlanDirty(false); setPlanError(''); setInvalidCell('')
  }, [activeSalon?.id, activeSalon?.version_plano, activeSalon?.mesas])
  const chooseSalon = (id: string) => { const next = new URLSearchParams(params); next.set('salon', id); setParams(next) }
  const moveTable = (id: string, x: number, y: number) => {
    const moving = tables.find(table => table.id === id)
    const width = moving?.ancho ?? 1, height = moving?.alto ?? 1
    if (x < 0 || y < 0 || x + width > cols || y + height > rows) { setInvalidCell('La mesa debe quedar completa dentro del plano de 8 × 6 posiciones.'); return }
    const collision = tables.some(table => {
      if (table.id === id) return false
      const otherX = positions[table.id]?.x ?? table.x ?? 0, otherY = positions[table.id]?.y ?? table.y ?? 0
      return x < otherX + (table.ancho ?? 1) && x + width > otherX && y < otherY + (table.alto ?? 1) && y + height > otherY
    })
    if (collision) { setInvalidCell('Ese espacio se cruza con otra mesa. Elegí otra posición.'); return }
    setInvalidCell(''); setPositions(current => ({ ...current, [id]: { x, y } })); setPlanDirty(true)
  }
  async function createSalon(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!allowed || savingSalon) return
    setSavingSalon(true); setSalonError(''); setNotice('')
    try { const created = await serviceApi.createSalon(commerce.id, branchId, { nombre: salonName.trim() }); setSalonName(''); setCreatingSalon(false); setNotice('Salón creado.'); await resource.reload(); chooseSalon(created.id) }
    catch (error) { setSalonError(errorMessage(error)) } finally { setSavingSalon(false) }
  }
  async function updateSalon(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!activeSalon || savingSalon) return
    const form = new FormData(event.currentTarget)
    setSavingSalon(true); setSalonError(''); setNotice('')
    try { await serviceApi.updateSalon(commerce.id, branchId, activeSalon.id, { nombre: String(form.get('nombre')).trim(), activo: form.get('activo') === 'on' }); setEditingSalon(false); setNotice('Salón actualizado.'); resource.reload() }
    catch (error) { setSalonError(errorMessage(error)) } finally { setSavingSalon(false) }
  }
  async function savePlan() {
    if (!activeSalon || savingPlan || !planDirty) return
    setSavingPlan(true); setPlanError(''); setNotice('')
    try { await serviceApi.saveFloorPlan(commerce.id, branchId, activeSalon.id, { version_esperada: activeSalon.version_plano, mesas: tables.map(table => ({ id: table.id, x: positions[table.id]?.x ?? table.x ?? 0, y: positions[table.id]?.y ?? table.y ?? 0 })) }); setPlanDirty(false); setNotice('Distribución guardada.'); resource.reload() }
    catch (error) { if (error instanceof ApiError && error.status === 409) setPlanError('El plano fue modificado por otra persona. Conservamos tus posiciones; compará con la versión actual antes de volver a guardar.'); else setPlanError(errorMessage(error)) }
    finally { setSavingPlan(false) }
  }
  function dropOnCell(event: DragEvent<HTMLDivElement>, x: number, y: number) { event.preventDefault(); if (draggedId) moveTable(draggedId, x, y); setDraggedId('') }
  function keyboardMove(event: KeyboardEvent<HTMLElement>, table: Table) {
    const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
    if (!delta) return
    event.preventDefault()
    const position = positions[table.id] ?? { x: table.x ?? 0, y: table.y ?? 0 }
    moveTable(table.id, position.x + delta[0], position.y + delta[1])
  }
  const nextNumber = Math.max(0, ...tables.map(table => table.numero)) + 1
  if (!allowed) return <section className="service-page"><div className="page-heading"><div><span className="eyebrow">CONFIGURACIÓN</span><h1>Salones y mesas</h1><p className="muted">Esta configuración está disponible para propietario y encargado.</p></div></div><Link className="button secondary" to={{ pathname: `${branchBase}/mesas`, search: location.search }}>Volver a mesas</Link></section>
  return <section className="service-page salons-admin-page">
    <Link className="context-link" to={{ pathname: `${branchBase}/mesas`, search: location.search }}>Volver al plano operativo</Link>
    <div className="page-heading"><div><span className="eyebrow">CONFIGURACIÓN DE SUCURSAL</span><h1>Salones y mesas</h1><p className="muted">Organizá las mesas en el plano. Guardá los cambios para que el equipo los vea.</p></div><button className="button primary" onClick={() => { setCreatingSalon(value => !value); setSalonError('') }}>{creatingSalon ? 'Cancelar' : 'Nuevo salón'}</button></div>
    {notice && <div className="notice success" role="status">{notice}</div>}
    {salonError && <ErrorNotice message={salonError} />}
    {creatingSalon && <form className="panel salon-create-form" onSubmit={createSalon}><div><label htmlFor="new-salon-name">Nombre del salón</label><input id="new-salon-name" autoFocus maxLength={120} required value={salonName} onChange={event => setSalonName(event.target.value)} /></div><button className="button primary" disabled={savingSalon || !salonName.trim()}>{savingSalon ? 'Creando…' : 'Crear salón'}</button></form>}
    {resource.loading && <Loading label="Cargando salones…" />}{resource.error && <ErrorNotice message={resource.error} retry={resource.reload} />}
    {resource.data && salons.length === 0 && <div className="empty-state"><h2>Todavía no hay salones</h2><p>Creá un salón y después agregá sus mesas.</p><button className="button primary" onClick={() => setCreatingSalon(true)}>Crear primer salón</button></div>}
    {activeSalon && <>
      <div className="salon-admin-toolbar"><div className="salon-tabs" role="tablist" aria-label="Salones configurados">{orderedSalons.map(salon => <button key={salon.id} type="button" role="tab" aria-selected={salon.id === activeId} className={salon.id === activeId ? 'active' : ''} onClick={() => chooseSalon(salon.id)}>{salon.nombre}{!salon.activo ? ' · Inactivo' : ''}</button>)}</div><div className="salon-admin-actions"><button className="button secondary" onClick={() => setEditingSalon(true)}>Editar salón</button><button className="button secondary" onClick={() => setTableEditor('new')} disabled={!activeSalon.activo}>Agregar mesa</button></div></div>
      <div className="plan-toolbar"><div><strong>{tables.length} {tables.length === 1 ? 'mesa' : 'mesas'}</strong><span className="muted"> · Plano {activeSalon.version_plano}</span>{planDirty && <span className="badge pending"> Cambios sin guardar</span>}</div><button className="button primary" onClick={() => void savePlan()} disabled={!planDirty || savingPlan}>{savingPlan ? 'Guardando plano…' : 'Guardar distribución'}</button></div>
      {planError && <div className="notice error" role="alert"><p>{planError}</p>{activeSalon && <button className="button secondary" onClick={() => { setPlanDirty(false); setPlanError(''); resource.reload() }}>Descartar mis posiciones y cargar versión actual</button>}</div>}
      {invalidCell && <p className="notice error" role="alert">{invalidCell}</p>}
      <p className="field-hint">Arrastrá una mesa a otra celda o usá las flechas del teclado cuando la mesa esté seleccionada. Las mesas ocupadas se mantienen en su lugar.</p>
      <div className="floor-editor" role="grid" aria-label={`Plano del salón ${activeSalon.nombre}`}>
        {Array.from({ length: rows }, (_, y) => Array.from({ length: cols }, (_, x) => {
          const table = tables.find(item => (positions[item.id]?.x ?? item.x ?? 0) === x && (positions[item.id]?.y ?? item.y ?? 0) === y)
          const covered = !table && tables.some(other => { const ox = positions[other.id]?.x ?? other.x ?? 0, oy = positions[other.id]?.y ?? other.y ?? 0; return x >= ox && x < ox + (other.ancho ?? 1) && y >= oy && y < oy + (other.alto ?? 1) })
          return <div key={`${x}-${y}`} style={{ gridColumn: `${x + 1} / span ${table?.ancho ?? 1}`, gridRow: `${y + 1} / span ${table?.alto ?? 1}`, zIndex: table ? 1 : undefined }} className={`floor-cell ${table ? 'has-table' : ''}${covered ? ' is-covered' : ''}`} role="gridcell" aria-label={table ? `Mesa ${table.numero} en posición ${x + 1}, ${y + 1} · ${table.ancho ?? 1} × ${table.alto ?? 1}` : `Posición libre ${x + 1}, ${y + 1}`} onDragOver={event => event.preventDefault()} onDrop={event => dropOnCell(event, x, y)}>
            {table && <div className={`editor-table ${occupied(table) ? 'occupied' : ''}`} draggable={!occupied(table)} tabIndex={0} role="group" aria-label={`Mesa ${table.numero}, posición ${x + 1}, ${y + 1}${occupied(table) ? ', ocupada, no se puede mover' : ''}`} onKeyDown={event => keyboardMove(event, table)} onDragStart={() => setDraggedId(table.id)} onDragEnd={() => setDraggedId('')}>
              <strong>{table.nombre || `Mesa ${table.numero}`}</strong><span>{table.ancho ?? 1} × {table.alto ?? 1} posiciones · {occupied(table) ? 'Ocupada' : `${table.capacidad} personas`}</span><button className="icon-button edit-table-button" type="button" aria-label={`Editar mesa ${table.numero}`} onClick={event => { event.stopPropagation(); setTableEditor(table) }}>Editar</button>
            </div>}
          </div>
        } ))}
      </div>
      {tables.length > 0 && <div className="admin-table-list"><h2>Mesas del salón</h2><div className="table-grid">{[...tables].sort((a, b) => a.numero - b.numero).map(table => <article className="panel admin-table-row" key={table.id}><div><strong>{table.nombre || `Mesa ${table.numero}`}</strong><p className="small muted">Mesa {table.numero} · {table.capacidad} personas · Plano {table.ancho ?? 1} × {table.alto ?? 1} · {occupied(table) ? 'Ocupada' : table.estado_servicio}</p></div><button className="button secondary" onClick={() => setTableEditor(table)} disabled={occupied(table)}>Editar</button></article>)}</div></div>}
    </>}
    {editingSalon && activeSalon && <Modal title={`Editar salón ${activeSalon.nombre}`} onClose={() => setEditingSalon(false)} busy={savingSalon}><form onSubmit={updateSalon}>{salonError && <ErrorNotice message={salonError} />}<label htmlFor="edit-salon-name">Nombre</label><input id="edit-salon-name" name="nombre" defaultValue={activeSalon.nombre} maxLength={120} required /><label className="check-field"><input type="checkbox" name="activo" defaultChecked={activeSalon.activo} disabled={tables.some(occupied)} />Salón habilitado</label>{tables.some(occupied) && <p className="field-hint">No se puede desactivar un salón con atenciones abiertas.</p>}<div className="form-actions"><button type="button" className="button secondary" onClick={() => setEditingSalon(false)}>Cancelar</button><button className="button primary" disabled={savingSalon}>Guardar cambios</button></div></form></Modal>}
    {tableEditor && activeSalon && <TableEditor key={tableEditor === 'new' ? `new-${activeSalon.id}` : tableEditor.id} commerceId={commerce.id} branchId={branchId} salon={activeSalon} table={tableEditor === 'new' ? undefined : tableEditor} nextNumber={nextNumber} initialCell={availableCells[0]} cells={[...availableCells, ...(tableEditor !== 'new' ? [{ x: tableEditor.x ?? 0, y: tableEditor.y ?? 0 }] : [])]} onClose={() => setTableEditor(null)} onSaved={created => { setTableEditor(null); setNotice(created ? 'Mesa creada.' : 'Mesa actualizada.'); resource.reload() }} />}
  </section>
}

function TableEditor({ commerceId, branchId, salon, table, nextNumber, initialCell, cells, onClose, onSaved }: { commerceId: string; branchId: string; salon: Salon; table?: Table; nextNumber: number; initialCell?: Position; cells: Position[]; onClose: () => void; onSaved: (created: boolean) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [uncertain, setUncertain] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return
    const data = new FormData(event.currentTarget)
    const body = { numero: Number(data.get('numero')), capacidad: Number(data.get('capacidad')), estado_servicio: String(data.get('estado_servicio')) as Table['estado_servicio'], activo: data.get('activo') === 'on', salon_id: salon.id, nombre: String(data.get('nombre')).trim() || null, x: Number(data.get('x')), y: Number(data.get('y')) }
    setBusy(true); setError('')
    try { if (table) await serviceApi.updateTable(commerceId, branchId, table.id, body); else await serviceApi.createTable(commerceId, branchId, body); onSaved(!table) }
    catch (reason) { setUncertain(reason instanceof ApiError && (reason.status === 0 || reason.status >= 500)); setError(errorMessage(reason)) } finally { setBusy(false) }
  }
  return <Modal title={table ? `Editar mesa ${table.numero}` : 'Agregar mesa'} onClose={onClose} busy={busy}><form onSubmit={submit}>{error && <ErrorNotice message={error} />}<fieldset disabled={busy}>
    <label htmlFor="admin-table-number">Número de mesa</label><input id="admin-table-number" name="numero" type="number" min="1" step="1" defaultValue={table?.numero ?? nextNumber} required autoFocus />
    <label htmlFor="admin-table-name">Nombre <span className="optional">(opcional)</span></label><input id="admin-table-name" name="nombre" maxLength={120} defaultValue={table?.nombre ?? ''} />
    <label htmlFor="admin-table-capacity">Capacidad</label><input id="admin-table-capacity" name="capacidad" type="number" min="1" max="1000" step="1" defaultValue={table?.capacidad ?? 2} required />
    <label htmlFor="admin-table-service">Estado de servicio</label><select id="admin-table-service" name="estado_servicio" defaultValue={table?.estado_servicio ?? 'habilitada'}><option value="habilitada">Habilitada</option><option value="limpieza">Limpieza</option><option value="fuera_servicio">Fuera de servicio</option></select>
    <label htmlFor="admin-table-cell">Posición del plano</label><select id="admin-table-cell" name="position" defaultValue={`${table?.x ?? initialCell?.x ?? 0}:${table?.y ?? initialCell?.y ?? 0}`} onChange={event => { const [x, y] = event.target.value.split(':'); const form = event.currentTarget.form; if (form) { (form.elements.namedItem('x') as HTMLInputElement).value = x; (form.elements.namedItem('y') as HTMLInputElement).value = y } }}>{cells.map(cell => <option key={`${cell.x}:${cell.y}`} value={`${cell.x}:${cell.y}`}>Fila {cell.y + 1} · Columna {cell.x + 1}</option>)}</select><input type="hidden" name="x" defaultValue={table?.x ?? initialCell?.x ?? 0} /><input type="hidden" name="y" defaultValue={table?.y ?? initialCell?.y ?? 0} />
    <label className="check-field"><input type="checkbox" name="activo" defaultChecked={table?.activo ?? true} />Mesa habilitada</label>
    {uncertain && <p className="field-hint">La operación puede haberse guardado. Reintentá con los mismos datos para conservar la clave y el cuerpo.</p>}
    <div className="form-actions"><button type="button" className="button secondary" onClick={onClose}>Cancelar</button><button className="button primary">{busy ? 'Guardando…' : uncertain ? 'Reintentar guardado' : table ? 'Guardar cambios' : 'Crear mesa'}</button></div>
  </fieldset></form></Modal>
}
