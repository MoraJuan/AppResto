import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, Outlet, useLocation, useOutletContext, useParams, useSearchParams } from 'react-router-dom'
import { useSession } from '../auth/SessionProvider'
import type { CommerceAccess } from '../organization/types'
import { catalogApi, type Catalog, type Category, type Product, type Variant } from './api'
import { useResource } from '../../shared/hooks/useResource'
import { useCommerceEvents } from '../../shared/sync/useCommerceEvents'
import { ApiError, errorMessage } from '../../shared/api/client'
import { Breadcrumbs, WorkspaceSidebar } from '../../shared/ui/WorkspaceNavigation'
import { ErrorNotice, Loading } from '../../shared/ui/Feedback'
import { Modal } from '../../shared/ui/Modal'
import { invalidateBranchResources } from '../service/useBranchRefresh'
import { serviceApi } from '../service/api'

type Editor = { kind: 'category'; value?: Category } | { kind: 'product'; value?: Product } | { kind: 'variant'; product: Product; value?: Variant } | { kind: 'offer'; product: Product; variant: Variant }
const sharedWarning = 'Las categorías, productos y presentaciones se comparten entre las sucursales de este comercio.'

export function BranchWorkspace() {
 const commerce = useOutletContext<CommerceAccess>()
 const { branchId = '' } = useParams()
 return <Workspace key={`${commerce.id}:${branchId}`} commerce={commerce} branchId={branchId} />
}
function Workspace({ commerce, branchId }: { commerce: CommerceAccess; branchId: string }) {
 const { session, logout } = useSession()
 const load = useCallback((signal: AbortSignal) => catalogApi.load(commerce.id, branchId, signal), [commerce.id, branchId])
 const resource = useResource(load)
 useCommerceEvents(commerce.id, branchId, () => { resource.reload(); invalidateBranchResources(commerce.id, branchId) })
 const [editor, setEditor] = useState<Editor | null>(null)
 const [search, setSearch] = useState('')
 const [category, setCategory] = useState('')
 const [availability, setAvailability] = useState('all')
 const [searchParams, setSearchParams] = useSearchParams()
 const location = useLocation()
 const branchPath = `/comercios/${commerce.id}/sucursales/${branchId}`
 const isCatalog = location.pathname === branchPath
 const section = searchParams.get('vista') === 'categorias' ? 'categories' : searchParams.get('vista') === 'cocina' ? 'kitchen' : 'products'
 const setSection = (value: 'products' | 'categories' | 'kitchen') => { const next = new URLSearchParams(searchParams); next.set('vista', value === 'categories' ? 'categorias' : value === 'kitchen' ? 'cocina' : 'productos'); setSearchParams(next) }
 const [notice, setNotice] = useState('')
 const [exitError, setExitError] = useState('')
 const [exiting, setExiting] = useState(false)
 const canManage = commerce.rol === 'propietario' || commerce.rol === 'encargado'
 const canCharge = canManage || commerce.rol === 'cajero'
 const main = useRef<HTMLElement>(null)
 useEffect(() => { main.current?.focus() }, [])
 const data = resource.data
 const offerFor = (id: string) => data?.ofertas.find(o => o.variante_id === id)
 const statusFor = (id: string) => { const offer = offerFor(id); return !offer ? 'unconfigured' : offer.disponibilidad_efectiva ? 'available' : 'unavailable' }
 const statusLabel = (id: string) => ({ unconfigured: 'Sin configurar', available: 'Disponible', unavailable: 'No disponible' })[statusFor(id)]
 const products = data?.productos.filter(p => (!category || p.categoria_id === category) && `${p.nombre} ${p.variantes.map(v => v.nombre).join(' ')}`.toLocaleLowerCase('es').includes(search.toLocaleLowerCase('es')) && (availability === 'all' || p.variantes.some(v => statusFor(v.id) === availability))) ?? []
 const exit = async () => { setExiting(true); setExitError(''); try { await logout() } catch (e) { setExitError(errorMessage(e)) } finally { setExiting(false) } }
 const open = (value: Editor) => { setNotice(''); setEditor(value) }
 return <div className="app-shell branch-workspace"><a className="skip-link" href="#branch-main">Ir al contenido</a>
  <WorkspaceSidebar software>
   <nav aria-label="Navegación del software">
    <div className="navigation-group"><p className="sidebar-label">OPERACIÓN</p><Link className={location.pathname.includes('/mesas') ? 'active' : ''} aria-current={location.pathname.includes('/mesas') ? 'page' : undefined} to={{ pathname: `${branchPath}/mesas`, search: location.search }}>Mesas</Link><Link className={location.pathname.includes('/pedidos') ? 'active' : ''} aria-current={location.pathname.includes('/pedidos') ? 'page' : undefined} to={{ pathname: `${branchPath}/pedidos`, search: location.search }}>Pedidos</Link><Link className={location.pathname.endsWith('/cocina') ? 'active' : ''} aria-current={location.pathname.endsWith('/cocina') ? 'page' : undefined} to={{ pathname: `${branchPath}/cocina`, search: location.search }}>Cocina</Link></div>
    {canCharge && <div className="navigation-group"><p className="sidebar-label">VENTAS Y CAJA</p><Link className={location.pathname.includes('/cobros') ? 'active' : ''} aria-current={location.pathname.includes('/cobros') ? 'page' : undefined} to={{ pathname: `${branchPath}/cobros`, search: location.search }}>Cobros</Link><Link className={location.pathname.includes('/ventas') ? 'active' : ''} aria-current={location.pathname.includes('/ventas') ? 'page' : undefined} to={{ pathname: `${branchPath}/ventas`, search: location.search }}>Ventas</Link><Link className={location.pathname.includes('/caja') ? 'active' : ''} aria-current={location.pathname.includes('/caja') ? 'page' : undefined} to={{ pathname: `${branchPath}/caja`, search: location.search }}>Caja</Link></div>}
    {canManage && <div className="navigation-group"><p className="sidebar-label">CONFIGURACIÓN</p><Link className={location.pathname.endsWith('/configuracion-mesas') ? 'active' : ''} aria-current={location.pathname.endsWith('/configuracion-mesas') ? 'page' : undefined} to={{ pathname: `${branchPath}/configuracion-mesas`, search: location.search }}>Salones y mesas</Link></div>}
    <div className="navigation-group"><p className="sidebar-label">PRODUCTOS</p><Link className={isCatalog ? 'active' : ''} aria-current={isCatalog ? 'page' : undefined} to={{ pathname: branchPath, search: location.search }}>Catálogo</Link></div>
    <div className="navigation-group"><p className="sidebar-label">INVENTARIO</p><Link className={location.pathname.endsWith('/stock') ? 'active' : ''} aria-current={location.pathname.endsWith('/stock') ? 'page' : undefined} to={{ pathname: `${branchPath}/stock`, search: location.search }}>Stock</Link></div>
    <div className="navigation-group"><p className="sidebar-label">PERSONAS</p><Link className={location.pathname.endsWith('/clientes') ? 'active' : ''} aria-current={location.pathname.endsWith('/clientes') ? 'page' : undefined} to={{ pathname: `${branchPath}/clientes`, search: location.search }}>Clientes y proveedores</Link></div>
   </nav>
   <div className="sidebar-foot"><Link to={`/comercios/${commerce.id}/sucursales`}>Volver a administración</Link></div>
  </WorkspaceSidebar>
  <div className="workspace"><header className="topbar"><div><span className="small muted">SOFTWARE · SUCURSAL</span><strong>{commerce.nombre} · {data?.sucursal.nombre ?? (resource.error ? 'No disponible' : 'Cargando…')}</strong><Link className="context-link" to={`/comercios/${commerce.id}/sucursales`}>Cambiar sucursal</Link></div><div className="account"><span className="account-name">{session?.usuario.nombre}</span><button className="button secondary" disabled={exiting} onClick={exit}>{exiting ? 'Saliendo…' : 'Cerrar sesión'}</button></div></header>
   <main id="branch-main" className="main-content" tabIndex={-1} ref={main}>
   {!isCatalog ? <Outlet context={commerce} /> : <>
    <Breadcrumbs><Link to="/comercios">Mis comercios</Link><span aria-hidden="true">/</span><Link to={`/comercios/${commerce.id}/sucursales`}>{commerce.nombre}</Link><span aria-hidden="true">/</span><Link to={`/comercios/${commerce.id}/sucursales`}>Sucursales</Link><span aria-hidden="true">/</span><span>{data?.sucursal.nombre ?? 'Sucursal'}</span><span aria-hidden="true">/</span><span>Catálogo</span><span aria-hidden="true">/</span><span aria-current="page">{section === 'categories' ? 'Categorías' : section === 'kitchen' ? 'Cocina' : 'Productos'}</span></Breadcrumbs>
    {exitError && <ErrorNotice message={exitError} />}
    <div className="page-heading"><div><span className="eyebrow">CARTA Y PRODUCTOS</span><h1>Catálogo de la sucursal</h1><p className="muted">Precios, opciones y sectores de preparación de {data?.sucursal.nombre ?? 'este local'}.</p></div>{canManage && data && section !== 'kitchen' && <button className="button primary" onClick={() => open(section === 'categories' ? { kind: 'category' } : { kind: 'product' })}>{section === 'categories' ? 'Nueva categoría' : 'Nuevo producto'}</button>}</div>
    {notice && <div className="notice success" role="status">{notice}</div>}
    {resource.loading && <Loading label="Cargando catálogo…" />}
    {resource.error && <><ErrorNotice message={resource.error} retry={resource.reload} /><Link className="button secondary" to={`/comercios/${commerce.id}/sucursales`}>Volver a sucursales</Link></>}
    {data && <>
     <div className="catalog-tabs" role="group" aria-label="Vista del catálogo"><button className={`button ${section === 'products' ? 'primary' : 'secondary'}`} aria-pressed={section === 'products'} onClick={() => setSection('products')}>Productos</button><button className={`button ${section === 'categories' ? 'primary' : 'secondary'}`} aria-pressed={section === 'categories'} onClick={() => setSection('categories')}>Categorías</button><button className={`button ${section === 'kitchen' ? 'primary' : 'secondary'}`} aria-pressed={section === 'kitchen'} onClick={() => setSection('kitchen')}>Sectores de cocina</button></div>
     {section === 'categories' ? <><p className="muted">{sharedWarning} Se permite un nivel de subcategorías.</p><div className="catalog-grid">{data.categorias.map(c => <article className="panel" key={c.id}><span className="badge">{c.activo ? 'Activa' : 'Inactiva'}</span><h2>{c.categoria_padre_id ? `↳ ${c.nombre}` : c.nombre}</h2><p className="muted">{c.categoria_padre_id ? `Subcategoría de ${data.categorias.find(parent => parent.id === c.categoria_padre_id)?.nombre ?? 'categoría'}` : `Orden: ${c.orden}`}</p>{canManage && <button className="button secondary" aria-label={`Editar categoría ${c.nombre}`} onClick={() => open({ kind: 'category', value: c })}>Editar categoría</button>}</article>)}</div>{!data.categorias.length && <div className="empty-state"><h2>Todavía no hay categorías</h2><p>{canManage ? 'Creá una categoría para organizar tus productos.' : 'El propietario o encargado puede cargar el catálogo.'}</p></div>}</> : section === 'kitchen' ? <KitchenSectorAdmin commerceId={commerce.id} branchId={branchId} canManage={canManage} onSaved={() => { resource.reload(); invalidateBranchResources(commerce.id, branchId) }} /> : <>
      <div className="catalog-filters"><div><label htmlFor="catalog-search">Buscar producto</label><input id="catalog-search" type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Nombre o presentación" /></div><div><label htmlFor="catalog-category">Categoría</label><select id="catalog-category" value={category} onChange={e => setCategory(e.target.value)}><option value="">Todas las categorías</option>{data.categorias.map(c => <option key={c.id} value={c.id}>{c.nombre}{!c.activo ? ' (inactiva)' : ''}</option>)}</select></div><div><label htmlFor="catalog-availability">Disponibilidad</label><select id="catalog-availability" value={availability} onChange={e => setAvailability(e.target.value)}><option value="all">Todos los estados</option><option value="available">Disponible</option><option value="unavailable">No disponible</option><option value="unconfigured">Sin configurar</option></select></div></div>
      <div className="catalog-grid">{products.map(p => <article className="catalog-product panel" key={p.id}>
       <div className="catalog-product-heading"><div><span className="eyebrow">{data.categorias.find(c => c.id === p.categoria_id)?.nombre}</span><h2>{p.nombre}</h2></div><span className="badge">{p.activo ? p.tipo === 'elaborado' ? 'Elaborado' : p.tipo === 'combo' ? 'Combo' : 'Reventa' : 'Inactivo'}</span></div>
       {p.descripcion && <p className="muted">{p.descripcion}</p>}
       <div className="catalog-column-labels"><span>Presentaciones</span><span>Precio y disponibilidad · {data.sucursal.nombre}</span></div><div className="catalog-variants">{p.variantes.map(v => <div className="catalog-variant" key={v.id}>
        <div><strong>{v.nombre}{!v.activo ? ' · Inactiva' : ''}</strong><span className="small muted">{v.unidad}{v.sku ? ` · ${v.sku}` : ''}</span></div><div className="catalog-offer"><strong>{offerFor(v.id) ? `${commerce.moneda} ${offerFor(v.id)!.precio}` : '—'}</strong><span className={`catalog-status ${statusFor(v.id)}`}>{statusLabel(v.id)}</span></div>
        {canManage && <div className="catalog-actions"><button className="button secondary" aria-label={`Precio y disponibilidad de ${p.nombre} ${v.nombre}`} onClick={() => open({ kind: 'offer', product: p, variant: v })}>Precio y disponibilidad</button><button className="button secondary" aria-label={`Editar presentación ${p.nombre} ${v.nombre}`} onClick={() => open({ kind: 'variant', product: p, value: v })}>Editar presentación</button></div>}
       </div>)}</div>
       <ProductModifierConfig groups={(data.grupos_modificadores ?? []).filter(group => group.producto_id === p.id)} />
       {p.tipo === 'combo' && <ComboComponentConfig product={p} products={data.productos} canManage={canManage} commerceId={commerce.id} branchId={branchId} onSaved={() => { resource.reload(); invalidateBranchResources(commerce.id, branchId) }} />}
       <div className="catalog-actions"><button className="button secondary" aria-pressed={Boolean(p.favorito)} disabled={p.favorito === undefined} aria-label={`${p.favorito ? 'Quitar de' : 'Marcar como'} favoritos ${p.nombre}`} onClick={async () => { try { await catalogApi.setFavorite(commerce.id, branchId, p.id, !p.favorito); setNotice(p.favorito ? 'Producto quitado de favoritos.' : 'Producto agregado a favoritos.'); resource.reload() } catch (error) { setExitError(errorMessage(error)) } }}>{p.favorito ? '★ Favorito' : '☆ Marcar favorito'}</button>{canManage && <><button className="button secondary" aria-label={`Editar producto ${p.nombre}`} onClick={() => open({ kind: 'product', value: p })}>Editar producto</button><button className="button secondary" aria-label={`Agregar presentación a ${p.nombre}`} onClick={() => open({ kind: 'variant', product: p })}>Agregar presentación</button></>}</div>
      </article>)}</div>
      {!products.length && <div className="empty-state"><h2>{data.productos.length ? 'No encontramos productos' : 'Todavía no hay productos'}</h2><p>{data.productos.length ? 'Revisá la búsqueda y los filtros.' : canManage ? 'Creá categorías y productos para preparar la carta de este local.' : 'El propietario o encargado puede cargar el catálogo.'}</p></div>}
     </>}
    </>}
    {editor && data && <CatalogForm key={JSON.stringify(editor)} editor={editor} data={data} commerceId={commerce.id} branchId={branchId} onClose={() => setEditor(null)} onSaved={() => { setEditor(null); setNotice('Cambios guardados.'); resource.reload() }} />}
   </>}
   </main>
  </div>
 </div>
}

function ProductModifierConfig({ groups }: { groups: import('./api').ModifierGroup[] }) {
 if (!groups.length) return null
 return <section className="modifier-admin"><div className="modifier-admin-heading"><h3>Opciones del producto</h3></div>
  {groups.sort((a, b) => a.orden - b.orden).map(group => <div className="modifier-admin-row" key={group.id}><div><strong>{group.nombre}</strong><span className="small muted">{group.min_selecciones}–{group.max_selecciones} opciones · {group.opciones.filter(option => option.activo).length} activas</span></div></div>)}
 </section>
}

function ComboComponentConfig({ product, products, canManage, commerceId, branchId, onSaved }: { product: Product; products: Product[]; canManage: boolean; commerceId: string; branchId: string; onSaved: () => void }) {
 const [version, setVersion] = useState(product.combo_version)
 const [components, setComponents] = useState<Array<{ variante_id: string; cantidad: string }>>(() => (product.componentes_combo ?? []).map(component => ({ variante_id: component.variante_id, cantidad: component.cantidad })))
 const [busy, setBusy] = useState(false)
 const [error, setError] = useState('')
 const variants = products.filter(candidate => candidate.id !== product.id && candidate.tipo !== 'combo' && candidate.activo).flatMap(candidate => candidate.variantes.filter(variant => variant.activo).map(variant => ({ id: variant.id, label: `${candidate.nombre} · ${variant.nombre}` })))
 async function save(event: FormEvent<HTMLFormElement>) {
  event.preventDefault()
  if (version === undefined || !components.length || new Set(components.map(component => component.variante_id)).size !== components.length || components.some(component => !component.variante_id || !/^\d+(?:[.,]\d{1,6})?$/.test(component.cantidad) || Number(component.cantidad.replace(',', '.')) <= 0)) { setError('Elegí componentes distintos y cantidades mayores que cero.'); return }
  setBusy(true); setError('')
  try {
   const result = await catalogApi.setComboComponents(commerceId, branchId, product.id, version, components.map(component => ({ ...component, cantidad: component.cantidad.replace(',', '.') })))
   setVersion(result.combo_version); setComponents(result.componentes.map(component => ({ variante_id: component.variante_id, cantidad: component.cantidad }))); onSaved()
  } catch (cause) { setError(errorMessage(cause)) } finally { setBusy(false) }
 }
 return <section className="modifier-admin"><div className="modifier-admin-heading"><h3>Componentes del combo</h3>{version !== undefined && <span className="small muted">Versión {version}</span>}</div>
  {product.componentes_combo?.length ? <ul>{product.componentes_combo.map((component, index) => <li key={`${component.variante_id}-${index}`}>{component.cantidad} × {component.nombre}</li>)}</ul> : <p className="small muted">El combo todavía no tiene componentes.</p>}
  {canManage && <form onSubmit={save}><p className="small muted">La composición se guarda para las próximas rondas. Los consumos confirmados conservan su snapshot.</p>{error && <ErrorNotice message={error} />}
   {components.map((component, index) => <div className="modifier-option-admin" key={index}><label>Producto y presentación<select aria-label={`Componente ${index + 1}`} value={component.variante_id} onChange={event => setComponents(current => current.map((item, at) => at === index ? { ...item, variante_id: event.target.value } : item))} required><option value="">Elegí un componente</option>{variants.filter(variant => variant.id === component.variante_id || !components.some((other, at) => at !== index && other.variante_id === variant.id)).map(variant => <option key={variant.id} value={variant.id}>{variant.label}</option>)}</select></label><label>Cantidad por combo<input aria-label={`Cantidad componente ${index + 1}`} inputMode="decimal" pattern="\d+(\.\d{1,6})?" value={component.cantidad} onChange={event => setComponents(current => current.map((item, at) => at === index ? { ...item, cantidad: event.target.value } : item))} required /></label><button type="button" className="text-button" onClick={() => setComponents(current => current.filter((_, at) => at !== index))}>Quitar</button></div>)}
   <div className="modifier-option-admin-heading"><button type="button" className="text-button" onClick={() => setComponents(current => [...current, { variante_id: '', cantidad: '1' }])}>Agregar componente</button><button className="button secondary" disabled={busy || version === undefined || !components.length}>{busy ? 'Guardando…' : 'Guardar componentes'}</button></div>
  </form>}
 </section>
}

function KitchenSectorAdmin({ commerceId, branchId, canManage, onSaved }: { commerceId: string; branchId: string; canManage: boolean; onSaved: () => void }) {
 const load = useCallback((signal: AbortSignal) => serviceApi.kitchenSectors(commerceId, branchId, signal), [commerceId, branchId])
 const sectors = useResource(load)
 const catalogLoad = useCallback((signal: AbortSignal) => catalogApi.load(commerceId, branchId, signal), [commerceId, branchId])
 const catalog = useResource(catalogLoad)
 const [name, setName] = useState('')
 const [busy, setBusy] = useState('')
 const [error, setError] = useState('')
 const [notice, setNotice] = useState('')
 const [mapping, setMapping] = useState<Record<string, string>>({})
 useEffect(() => {
  if (catalog.data) setMapping(Object.fromEntries(catalog.data.productos.map(product => [product.id, product.sector_id ?? ''])))
 }, [catalog.data])
 async function createSector(event: FormEvent<HTMLFormElement>) {
  event.preventDefault(); if (!canManage || busy) return
  setBusy('new'); setError(''); setNotice('')
  try { await serviceApi.createKitchenSector(commerceId, branchId, { nombre: name.trim(), activo: true }); setName(''); setNotice('Sector creado.'); sectors.reload(); onSaved() }
  catch (cause) { setError(errorMessage(cause)) } finally { setBusy('') }
 }
 async function saveSector(sector: import('../service/types').KitchenSector, values: { nombre: string; activo: boolean }) {
  if (!canManage || busy) return
  setBusy(sector.id); setError(''); setNotice('')
  try { await serviceApi.updateKitchenSector(commerceId, branchId, sector.id, { ...values, version_esperada: sector.version }); setNotice('Sector actualizado.'); sectors.reload(); onSaved() }
  catch (cause) { setError(errorMessage(cause)) } finally { setBusy('') }
 }
 async function saveMapping(product: Product) {
  if (!canManage || busy || product.sector_version === undefined) return
  setBusy(product.id); setError(''); setNotice('')
  try { await serviceApi.assignProductSector(commerceId, branchId, product.id, { sector_id: mapping[product.id] || null, version_esperada: product.sector_version }); setNotice(`Sector de ${product.nombre} actualizado.`); catalog.reload(); onSaved() }
  catch (cause) { setError(errorMessage(cause)) } finally { setBusy('') }
 }
 const rows = catalog.data?.productos.filter(product => product.activo) ?? []
 return <section className="kitchen-sector-admin">
  <div className="page-heading"><div><h2>Sectores de preparación</h2><p className="muted">Organizá las comandas por área. Cada ronda conserva el sector que tenía al confirmarse.</p></div></div>
  {error && <ErrorNotice message={error} retry={() => { sectors.reload(); catalog.reload() }} />}{notice && <div className="notice success" role="status">{notice}</div>}
  {sectors.loading && <Loading label="Cargando sectores…" />}{sectors.error && <ErrorNotice message={sectors.error} retry={sectors.reload} />}
  {canManage && <form className="panel kitchen-sector-create" onSubmit={createSector}><div><label htmlFor="new-kitchen-sector">Nombre del sector</label><input id="new-kitchen-sector" value={name} onChange={event => setName(event.target.value)} maxLength={80} required /></div><button className="button primary" disabled={Boolean(busy) || !name.trim()}>{busy === 'new' ? 'Guardando…' : 'Crear sector'}</button></form>}
  {sectors.data && <div className="catalog-grid">{sectors.data.sectores.map(sector => <form className="panel kitchen-sector-card" key={sector.id} onSubmit={event => { event.preventDefault(); const form = new FormData(event.currentTarget); void saveSector(sector, { nombre: String(form.get('nombre')).trim(), activo: form.get('activo') === 'on' }) }}><div><label htmlFor={`sector-name-${sector.id}`}>Nombre</label><input id={`sector-name-${sector.id}`} name="nombre" defaultValue={sector.nombre} maxLength={80} required /></div><label className="check-field"><input type="checkbox" name="activo" defaultChecked={sector.activo} />Sector activo</label>{canManage && <button className="button secondary" disabled={Boolean(busy)}>{busy === sector.id ? 'Guardando…' : 'Guardar sector'}</button>}</form>)}</div>}
  {catalog.loading && <Loading label="Cargando productos…" />}{catalog.error && <ErrorNotice message={catalog.error} retry={catalog.reload} />}
  {catalog.data && <section className="kitchen-product-sector"><div className="panel-heading"><h3>Sector por producto</h3><span className="small muted">Las rondas nuevas usarán esta asignación.</span></div>{rows.length ? <div className="financial-table-wrap"><table className="financial-table"><thead><tr><th>Producto</th><th>Sector</th>{canManage && <th>Acción</th>}</tr></thead><tbody>{rows.map(product => <tr key={product.id}><td>{product.nombre}</td><td>{product.sector_version === undefined ? <span className="small muted">Asignación no disponible desde el servidor</span> : <select aria-label={`Sector de ${product.nombre}`} value={mapping[product.id] ?? ''} onChange={event => setMapping(value => ({ ...value, [product.id]: event.target.value }))}><option value="">Sin sector</option>{(sectors.data?.sectores ?? []).filter(sector => sector.activo).map(sector => <option key={sector.id} value={sector.id}>{sector.nombre}</option>)}</select>}</td>{canManage && <td>{product.sector_version !== undefined && <button className="button secondary" disabled={Boolean(busy) || mapping[product.id] === (product.sector_id ?? '')} onClick={() => void saveMapping(product)}>{busy === product.id ? 'Guardando…' : 'Guardar'}</button>}</td>}</tr>)}</tbody></table></div> : <p className="muted">No hay productos activos para asignar.</p>}</section>}
 </section>
}

function CatalogForm({ editor, data, commerceId, branchId, onClose, onSaved }: { editor: Editor; data: Catalog; commerceId: string; branchId: string; onClose: () => void; onSaved: () => void }) {
 const value = 'value' in editor ? editor.value : undefined
 const [name, setName] = useState(value?.nombre ?? '')
 const [active, setActive] = useState(value?.activo ?? true)
 const [order, setOrder] = useState(editor.kind === 'category' ? String(editor.value?.orden ?? 0) : '0')
 const [parentCategory, setParentCategory] = useState(editor.kind === 'category' ? editor.value?.categoria_padre_id ?? '' : '')
 const [category, setCategory] = useState(editor.kind === 'product' ? editor.value?.categoria_id ?? data.categorias.find(c => c.activo)?.id ?? '' : '')
 const [description, setDescription] = useState(editor.kind === 'product' ? editor.value?.descripcion ?? '' : '')
 const [type, setType] = useState(editor.kind === 'product' ? editor.value?.tipo ?? 'elaborado' : 'elaborado')
 const [sku, setSku] = useState(editor.kind === 'variant' ? editor.value?.sku ?? '' : '')
 const [unit, setUnit] = useState(editor.kind === 'variant' ? editor.value?.unidad ?? 'unidad' : 'unidad')
 const offer = editor.kind === 'offer' ? data.ofertas.find(o => o.variante_id === editor.variant.id) : undefined
 const [price, setPrice] = useState(offer?.precio ?? '')
 const [available, setAvailable] = useState(offer?.disponible ?? true)
 const [busy, setBusy] = useState(false)
 const [error, setError] = useState('')
 const pendingMutation = useRef<{ fingerprint: string; key: string; serializedBody: string } | null>(null)
 const title = editor.kind === 'category' ? value ? 'Editar categoría' : 'Nueva categoría' : editor.kind === 'product' ? value ? 'Editar producto' : 'Nuevo producto' : editor.kind === 'variant' ? value ? 'Editar presentación' : 'Agregar presentación' : 'Precio y disponibilidad'
 const submit = async (e: FormEvent) => {
  e.preventDefault(); if (busy) return; setError(''); setBusy(true)
  try {
   let path = ''; let body: unknown; let method: 'POST' | 'PATCH' | 'PUT' = value ? 'PATCH' : 'POST'
   if (editor.kind === 'category') { path = `categorias${value ? `/${value.id}` : ''}`; body = { nombre: name, orden: Number(order), activo: active, categoria_padre_id: parentCategory || null } }
   else if (editor.kind === 'product') { path = `productos${value ? `/${value.id}` : ''}`; body = { nombre: name, categoria_id: category, descripcion: description.trim() || null, tipo: type, activo: active } }
   else if (editor.kind === 'variant') { path = value ? `variantes/${value.id}` : `productos/${editor.product.id}/variantes`; body = { nombre: name, sku: sku.trim() || null, unidad: unit, activo: active } }
   else { path = `sucursales/${branchId}/ofertas/${editor.variant.id}`; method = 'PUT'; body = { precio: price.replace(',', '.'), disponible: available } }
   const fingerprint = JSON.stringify([commerceId, path, method, body])
   if (!pendingMutation.current || pendingMutation.current.fingerprint !== fingerprint) pendingMutation.current = { fingerprint, key: crypto.randomUUID(), serializedBody: JSON.stringify(body) }
   const pending = pendingMutation.current
   const [pendingCommerce, pendingPath, pendingMethod] = JSON.parse(pending.fingerprint) as [string, string, 'POST' | 'PATCH' | 'PUT']
   await catalogApi.save(pendingCommerce, pendingPath, JSON.parse(pending.serializedBody), pendingMethod, pending.key, pending.serializedBody)
   pendingMutation.current = null

   onSaved()
  } catch (e) { if (e instanceof ApiError && e.status >= 400 && e.status < 500) pendingMutation.current = null; setError(errorMessage(e)) } finally { setBusy(false) }
 }
 return <Modal title={title} onClose={onClose} busy={busy}><form className="form" onSubmit={submit}>
  <p className="muted small">{editor.kind === 'offer' ? `Estos cambios se aplican únicamente a ${data.sucursal.nombre}.` : sharedWarning}</p>
  {error && <ErrorNotice message={error} />}
  <fieldset className="catalog-fieldset" disabled={busy}>
   {editor.kind === 'offer' ? <>
    <p><strong>{editor.product.nombre} · {editor.variant.nombre}</strong></p><label htmlFor="offer-price">Precio final</label><input id="offer-price" inputMode="decimal" required pattern="[0-9]+([.,][0-9]{1,4})?" value={price} onChange={e => setPrice(e.target.value)} /><p className="small muted">Mayor que cero, con hasta cuatro decimales.</p><label className="checkbox"><input type="checkbox" checked={available} onChange={e => setAvailable(e.target.checked)} />Disponible en esta sucursal</label>
    {(!editor.product.activo || !editor.variant.activo || !data.categorias.find(c => c.id === editor.product.categoria_id)?.activo) && <p className="notice">Para estar disponible también deben estar activos la categoría, el producto y la presentación.</p>}
   </> : <>
    <label htmlFor="catalog-name">{editor.kind === 'category' ? 'Nombre de la categoría' : editor.kind === 'product' ? 'Nombre del producto' : 'Nombre de la presentación'}</label><input id="catalog-name" required maxLength={120} value={name} onChange={e => setName(e.target.value)} />
    {editor.kind === 'category' && <><label htmlFor="category-order">Orden de la categoría</label><input id="category-order" type="number" min="0" max="2147483647" step="1" required value={order} onChange={e => setOrder(e.target.value)} /><label htmlFor="category-parent">Categoría principal <span className="optional">(opcional)</span></label><select id="category-parent" value={parentCategory} disabled={Boolean(value && data.categorias.some(c => c.categoria_padre_id === value.id))} onChange={e => setParentCategory(e.target.value)}><option value="">Sin categoría principal</option>{data.categorias.filter(c => c.activo && !c.categoria_padre_id && c.id !== value?.id).map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select>{value && data.categorias.some(c => c.categoria_padre_id === value.id) && <p className="small muted">Esta categoría ya tiene subcategorías y se mantiene como principal.</p>}</>}
    {editor.kind === 'product' && <><label htmlFor="product-category">Categoría del producto</label><select id="product-category" required value={category} onChange={e => setCategory(e.target.value)}><option value="">Seleccioná una categoría</option>{data.categorias.map(c => <option key={c.id} value={c.id}>{c.categoria_padre_id ? `↳ ${c.nombre}` : c.nombre}{!c.activo ? ' (inactiva)' : ''}</option>)}</select>{!data.categorias.length && <p className="small muted">Primero creá una categoría en la vista Categorías.</p>}<label htmlFor="product-description">Descripción (opcional)</label><textarea id="product-description" maxLength={1000} value={description} onChange={e => setDescription(e.target.value)} /><label htmlFor="product-type">Tipo de producto</label><select id="product-type" value={type} onChange={e => setType(e.target.value as Product['tipo'])}><option value="elaborado">Elaborado</option><option value="reventa">Reventa</option><option value="combo">Combo</option></select>{type === 'combo' && <p className="small muted">Configurá los componentes del combo en su ficha después de guardar el producto.</p>}{!value && <p className="small muted">Se creará una presentación Estándar. Después podés agregar tamaños o presentaciones.</p>}</>}
    {editor.kind === 'variant' && <><p className="small muted">Producto: {editor.product.nombre}</p><label htmlFor="variant-sku">SKU (opcional)</label><input id="variant-sku" maxLength={80} value={sku} onChange={e => setSku(e.target.value)} /><label htmlFor="variant-unit">Unidad</label><input id="variant-unit" required maxLength={30} value={unit} onChange={e => setUnit(e.target.value)} /></>}
    <label className="checkbox"><input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} />{editor.kind === 'category' ? 'Categoría activa' : editor.kind === 'product' ? 'Producto activo' : 'Presentación activa'}</label>
   </>}
  </fieldset>
  <div className="form-actions"><button className="button secondary" type="button" onClick={onClose} disabled={busy}>Cancelar</button><button className="button primary" type="submit" disabled={busy}>{busy ? 'Guardando…' : 'Guardar cambios'}</button></div>
 </form></Modal>
}
