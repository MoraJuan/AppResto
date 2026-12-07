import { useCallback, useMemo, useState, type FormEvent } from 'react'
import { useOutletContext, useParams } from 'react-router-dom'
import { catalogApi } from '../catalog/api'
import type { CommerceAccess } from '../organization/types'
import { errorMessage } from '../../shared/api/client'
import { useResource } from '../../shared/hooks/useResource'
import { ErrorNotice, Loading } from '../../shared/ui/Feedback'
import { invalidateBranchResources, useBranchRefresh } from '../service/useBranchRefresh'
import { inventoryApi, type Ingredient, type StockMovement } from './api'
import { useCursorList } from './useCursorList'
import './inventory.css'

type Section = 'stock' | 'insumos' | 'recetas'
const adminRole = (role: CommerceAccess['rol']) => role === 'propietario' || role === 'encargado'
const cashier = (role: CommerceAccess['rol']) => role === 'propietario' || role === 'encargado' || role === 'cajero'
const validAmount = (value: string) => /^\d+(?:[.,]\d{1,6})?$/.test(value.trim()) && Number(value.replace(',', '.')) > 0
const quantity = (value: string) => value.trim().replace(',', '.')

export function InventoryPage() {
  const commerce = useOutletContext<CommerceAccess>()
  const { branchId = '' } = useParams()
  return <InventoryWorkspace key={`${commerce.id}:${branchId}`} commerce={commerce} branchId={branchId} />
}

function InventoryWorkspace({ commerce, branchId }: { commerce: CommerceAccess; branchId: string }) {
  const canManage = adminRole(commerce.rol)
  const [section, setSection] = useState<Section>('stock')
  const [search, setSearch] = useState('')
  const [kind, setKind] = useState('')
  const [stockControl, setStockControl] = useState('')
  const [movementType, setMovementType] = useState('')
  const [movementFrom, setMovementFrom] = useState('')
  const [movementTo, setMovementTo] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [movementOpen, setMovementOpen] = useState(false)
  const [reverse, setReverse] = useState<StockMovement | null>(null)
  const stockLoad = useCallback((cursor: string | undefined, signal: AbortSignal) => inventoryApi.stock(commerce.id, branchId, { busqueda: search || undefined, tipo: kind || undefined, solo_controlados: stockControl || undefined, cursor }, signal), [commerce.id, branchId, search, kind, stockControl])
  const ingredientLoad = useCallback((cursor: string | undefined, signal: AbortSignal) => adminRole(commerce.rol) ? inventoryApi.ingredients(commerce.id, branchId, { busqueda: search || undefined, cursor }, signal) : Promise.resolve({ items: [] as Ingredient[], siguiente_cursor: null }), [commerce.id, branchId, search, commerce.rol])
  const catalogLoad = useCallback((signal: AbortSignal) => catalogApi.load(commerce.id, branchId, signal), [commerce.id, branchId])
  const movementLoad = useCallback((cursor: string | undefined, signal: AbortSignal) => cashier(commerce.rol) ? inventoryApi.movements(commerce.id, branchId, { tipo: movementType || undefined, desde: movementFrom || undefined, hasta: movementTo || undefined, cursor }, signal) : Promise.resolve({ items: [] as StockMovement[], siguiente_cursor: null }), [commerce.id, branchId, commerce.rol, movementType, movementFrom, movementTo])
  const stock = useCursorList(stockLoad)
  const ingredients = useCursorList(ingredientLoad)
  const catalog = useResource(catalogLoad)
  const movements = useCursorList(movementLoad)
  const [recipeVersion, setRecipeVersion] = useState(0)
  const recipesLoad = useCallback((signal: AbortSignal) => adminRole(commerce.rol) ? inventoryApi.recipes(commerce.id, branchId, undefined, signal) : Promise.resolve([]), [commerce.id, branchId, commerce.rol, recipeVersion])
  const recipes = useResource(recipesLoad)
  useBranchRefresh(commerce.id, branchId, () => { stock.reload(); movements.reload(); ingredients.reload(); catalog.reload(); recipes.reload() })
  const balances = stock.data?.items ?? []
  const belowMinimum = balances.filter(item => Number(item.stock_minimo || '0') > 0 && Number(item.saldo) <= Number(item.stock_minimo)).length
  const ingredientRows = ingredients.data?.items ?? []
  const movementRows = movements.data?.items ?? []
  const allVariants = useMemo(() => (catalog.data?.productos ?? []).filter(product => product.activo).flatMap(product => product.variantes.filter(variant => variant.activo).map(variant => ({ ...variant, label: `${product.nombre} · ${variant.nombre}`, tipoProducto: product.tipo }))), [catalog.data])
  const activeRecipes = new Map((recipes.data ?? []).filter(recipe => recipe.activa).map(recipe => [recipe.variante_id, recipe]))
  const run = async (action: () => Promise<unknown>, success: string, reload: () => void): Promise<boolean> => {
    if (busy) return false
    setBusy(true); setError(''); setNotice('')
    try { await action(); setNotice(success); reload(); invalidateBranchResources(commerce.id, branchId); return true }
    catch (e) { setError(errorMessage(e)); return false }
    finally { setBusy(false) }
  }
  async function addIngredient(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const formElement=event.currentTarget; const form = new FormData(formElement)
    const minimum=String(form.get('stock_minimo')).trim().replace(',', '.') || '0'
    const ok=await run(() => inventoryApi.createIngredient(commerce.id, branchId, { nombre: String(form.get('nombre')).trim(), unidad_base: String(form.get('unidad')).trim(), stock_minimo: minimum }), 'Insumo creado.', ingredients.reload)
    if(ok)formElement.reset()
  }
  async function saveMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget)
    const selection = String(form.get('item'))
    const selected = balances.find(item => item.id === selection)
    const newIngredientId = selection.startsWith('insumo:') ? selection.slice('insumo:'.length) : ''
    if (!selected && !newIngredientId) { setError('Elegí un artículo de stock disponible.'); return }
    const type = String(form.get('tipo')) as 'entrada'|'ajuste'|'merma'
    const body = { ...(selected?.variante_id ? { variante_id: selected.variante_id } : { insumo_id: selected?.insumo_id ?? newIngredientId }), tipo: type, ...(type === 'ajuste' ? { direccion: String(form.get('direccion')) as 'entrada'|'salida' } : {}), cantidad: quantity(String(form.get('cantidad'))), motivo: String(form.get('motivo')).trim() }
    const ok=await run(() => inventoryApi.move(commerce.id, branchId, body), 'Movimiento registrado en el libro.', () => { stock.reload(); movements.reload() })
    if (ok) setMovementOpen(false)
  }
  async function reverseMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!reverse) return
    const form = new FormData(event.currentTarget); const amount = quantity(String(form.get('cantidad')))
    if (Number(amount) > Math.abs(Number(reverse.cantidad))) { setError('La reversión no puede superar el egreso original.'); return }
    const ok=await run(() => inventoryApi.reverse(commerce.id, branchId, { movimiento_id: reverse.id, cantidad: amount, motivo: String(form.get('motivo')).trim() }), 'Reversión agregada al libro.', () => { movements.reload(); stock.reload() })
    if(ok)setReverse(null)
  }
  return <section className="service-page inventory-page">
    <header className="page-heading">
      <div><span className="eyebrow">Operación · Sucursal</span><h1>Stock e insumos</h1><p className="muted">Saldos y movimientos del libro de inventario de esta sucursal.</p></div>
      {section === 'stock' && canManage && <button className="button primary" onClick={() => { setError(''); setMovementOpen(true) }}>Registrar movimiento</button>}
    </header>
    <div className="financial-tabs" role="tablist" aria-label="Secciones de inventario">{([['stock','Stock'],['insumos','Insumos'],['recetas','Recetas']] as const).map(([key,label]) => <button key={key} role="tab" aria-selected={section === key} className={section === key ? 'active' : ''} onClick={() => { setSection(key); setError(''); setNotice('') }}>{label}</button>)}</div>
    {notice && <p className="notice success" role="status">{notice}</p>}{error && <ErrorNotice message={error} />}
    {section !== 'recetas' && <div className="financial-filters">
      <div><label htmlFor="inventory-search">Buscar</label><input id="inventory-search" value={search} onChange={e => setSearch(e.target.value)} placeholder={section === 'stock' ? 'Producto o insumo' : 'Nombre del insumo'} /></div>
      {section === 'stock' && <>
        <div><label htmlFor="inventory-kind">Tipo</label><select id="inventory-kind" value={kind} onChange={e => setKind(e.target.value)}><option value="">Todos</option><option value="reventa">Reventa</option><option value="ingrediente">Ingrediente</option></select></div>
        <div><label htmlFor="inventory-control">Control de stock</label><select id="inventory-control" value={stockControl} onChange={e => setStockControl(e.target.value)}><option value="">Todos</option><option value="true">Controlados</option><option value="false">Sin control</option></select></div>
      </>}
    </div>}
    {section === 'stock' && <>
      {stock.loading && !stock.data && <Loading />}{stock.error && <ErrorNotice message={stock.error} retry={stock.reload} />}
      {stock.data && <>
        <div className="inventory-summary"><strong>{balances.length}</strong><span>artículos de stock cargados</span>{stock.data.siguiente_cursor&&<span>Hay más registros</span>}{belowMinimum>0&&<span className="badge pending">{belowMinimum} bajo mínimo</span>}<span className="inventory-summary-note">El saldo se calcula desde el libro inmutable.</span></div>
        <div className="financial-table-wrap"><table className="financial-table inventory-table"><thead><tr><th>Artículo</th><th>Clase</th><th className="number">Saldo</th><th className="number">Mínimo</th><th>Unidad</th><th>Control</th></tr></thead><tbody>{balances.map(item => {const low=Number(item.stock_minimo||'0')>0&&Number(item.saldo)<=Number(item.stock_minimo);return <tr key={item.id}><td><strong>{item.nombre}</strong>{low&&<small className="badge pending">Bajo mínimo</small>}</td><td>{item.insumo_id ? 'Insumo' : item.tipo === 'reventa' ? 'Reventa' : 'Elaborado'}</td><td className="number">{item.saldo}</td><td className="number">{item.stock_minimo||'0'}</td><td>{item.unidad}</td><td>{item.controla_stock ? 'Activo' : 'Inactivo'}</td></tr>})}</tbody></table>{!balances.length && <p className="inventory-empty">No hay artículos que coincidan con estos filtros.</p>}</div>
        {stock.data.siguiente_cursor&&<LoadMore loading={stock.loadingMore} onClick={stock.loadMore}/>}
      </>}
      {cashier(commerce.rol) ? <>
        <div className="inventory-section-heading"><div><span className="eyebrow">Auditoría</span><h2>Libro de movimientos</h2><p className="muted">Las entradas, mermas, ventas y reversiones permanecen registradas.</p></div><button className="button secondary" onClick={movements.reload}>Actualizar libro</button></div>
        <div className="financial-filters">
          <div><label htmlFor="inventory-movement-type">Tipo</label><select id="inventory-movement-type" value={movementType} onChange={e=>setMovementType(e.target.value)}><option value="">Todos los movimientos</option>{['entrada','ajuste','merma','venta','consumo_receta','compra','reversion'].map(type=><option key={type} value={type}>{type.replace('_',' ')}</option>)}</select></div>
          <div><label htmlFor="inventory-movement-from">Desde</label><input id="inventory-movement-from" type="date" value={movementFrom} onChange={e=>setMovementFrom(e.target.value)}/></div>
          <div><label htmlFor="inventory-movement-to">Hasta</label><input id="inventory-movement-to" type="date" value={movementTo} onChange={e=>setMovementTo(e.target.value)}/></div>
        </div>
        {movements.loading && !movements.data && <Loading />}{movements.error && <ErrorNotice message={movements.error} retry={movements.reload} />}
        {movements.data && <>
          <div className="financial-table-wrap"><table className="financial-table inventory-table"><thead><tr><th>Fecha</th><th>Artículo</th><th>Movimiento</th><th className="number">Cantidad</th><th>Motivo / origen</th><th></th></tr></thead><tbody>{movementRows.map(row => <tr key={row.id}><td>{new Date(row.fecha).toLocaleString('es-AR')}</td><td>{row.nombre}</td><td>{row.tipo}</td><td className="number">{row.cantidad} {row.unidad}</td><td>{row.motivo || (row.origen_id ? `Origen ${row.tipo}` : '—')}</td><td>{canManage && Number(row.cantidad) < 0 && !['compra','venta','consumo_receta','reversion'].includes(row.tipo) && <button className="text-button" onClick={() => { setReverse(row); setError('') }}>Revertir</button>}</td></tr>)}</tbody></table>{!movementRows.length && <p className="inventory-empty">Todavía no hay movimientos en el rango cargado.</p>}</div>
          {movements.data.siguiente_cursor&&<LoadMore loading={movements.loadingMore} onClick={movements.loadMore}/>}
        </>}
      </> : <p className="notice">El libro de movimientos está disponible para propietario, encargado y cajero.</p>}
    </>}
    {section === 'insumos' && <>
      {!canManage && <p className="notice">La administración de insumos está disponible para propietario y encargado.</p>}
      {canManage && <>
      {canManage && <form className="panel inventory-inline-form" onSubmit={addIngredient}><label>Nombre<input name="nombre" required maxLength={120} /></label><label>Unidad base<input name="unidad" required maxLength={24} placeholder="kg, g, unidad…" /></label><label>Stock mínimo<input name="stock_minimo" inputMode="decimal" pattern="\d+(\.\d{1,6})?" defaultValue="0" /></label><button className="button primary" disabled={busy}>{busy ? 'Guardando…' : 'Crear insumo'}</button><p className="muted">La unidad base queda fija al crear recetas o registrar stock.</p></form>}
      {ingredients.loading && !ingredients.data && <Loading />}{ingredients.error && <ErrorNotice message={ingredients.error} retry={ingredients.reload} />}
      {ingredients.data && <>
        <div className="financial-table-wrap"><table className="financial-table inventory-table"><thead><tr><th>Insumo</th><th>Unidad base</th><th>Stock mínimo</th><th>Estado</th><th></th></tr></thead><tbody>{ingredientRows.map(item => <tr key={item.id}><td><strong>{item.nombre}</strong></td><td>{item.unidad_base}</td><td><form className="inventory-minimum-form" onSubmit={event=>{event.preventDefault();const form=new FormData(event.currentTarget);void run(()=>inventoryApi.updateIngredient(commerce.id,branchId,item.id,{stock_minimo:String(form.get('stock_minimo')).trim().replace(',','.')||'0'}),'Stock mínimo actualizado.',ingredients.reload)}}><input name="stock_minimo" aria-label={`Stock mínimo de ${item.nombre}`} defaultValue={item.stock_minimo||'0'} inputMode="decimal"/><button className="text-button" disabled={busy}>Guardar</button></form></td><td>{item.activo ? 'Activo' : 'Inactivo'}</td><td>{canManage && <button className="text-button" disabled={busy} onClick={() => void run(() => inventoryApi.updateIngredient(commerce.id, branchId, item.id, { activo: !item.activo }), item.activo ? 'Insumo desactivado.' : 'Insumo activado.', ingredients.reload)}>{item.activo ? 'Desactivar' : 'Activar'}</button>}</td></tr>)}</tbody></table>{!ingredientRows.length && <p className="inventory-empty">No hay insumos con ese nombre.</p>}</div>
        {ingredients.data.siguiente_cursor&&<LoadMore loading={ingredients.loadingMore} onClick={ingredients.loadMore}/>}
      </>}
      </>}
    </>}
    {section === 'recetas' && <>
      {!canManage && <p className="notice">Las recetas versionadas están disponibles para propietario y encargado.</p>}
      {catalog.loading && !catalog.data && <Loading label="Cargando productos reales…" />}{catalog.error && <ErrorNotice message={catalog.error} retry={catalog.reload} />}
      {recipes.loading && !recipes.data && <Loading label="Cargando versiones de recetas…" />}{recipes.error && <ErrorNotice message={recipes.error} retry={recipes.reload} />}
      {canManage && catalog.data && <RecipeEditor variants={allVariants} ingredients={ingredientRows.filter(i => i.activo)} busy={busy} create={async body => { await run(() => inventoryApi.createRecipe(commerce.id, branchId, body), 'Nueva versión de receta creada.', () => setRecipeVersion(v => v + 1)) }} />}
      {canManage && ingredients.loading && !ingredients.data && <Loading label="Cargando insumos reales…" />}{canManage && ingredients.error && <ErrorNotice message={ingredients.error} retry={ingredients.reload} />}
      {canManage && catalog.data && <div className="financial-table-wrap"><table className="financial-table inventory-table"><thead><tr><th>Producto / variante</th><th>Versión activa</th><th>Componentes</th><th>Historial</th></tr></thead><tbody>{allVariants.map(variant => { const current = activeRecipes.get(variant.id); const history = (recipes.data ?? []).filter(r => r.variante_id === variant.id).sort((a,b) => b.numero_version-a.numero_version); return <tr key={variant.id}><td><strong>{variant.label}</strong><small>{variant.tipoProducto === 'elaborado' ? 'Elaborado' : 'Reventa'} · {variant.unidad}</small></td><td>{current ? `v${current.numero_version}` : 'Sin receta'}</td><td>{current?.componentes.map(c => `${c.nombre}: ${c.cantidad_por_unidad} ${c.unidad}`).join(' · ') ?? '—'}</td><td>{history.map(v => `v${v.numero_version}${v.activa ? ' (activa)' : ''}`).join(', ') || '—'}</td></tr>})}</tbody></table></div>}
    </>}
    {movementOpen && <div className="inventory-overlay"><div className="inventory-dialog" role="dialog" aria-modal="true" aria-labelledby="movement-title"><h2 id="movement-title">Registrar movimiento</h2><form onSubmit={saveMovement}><fieldset disabled={busy}><label>Artículo de stock<select name="item" required defaultValue=""><option value="">Seleccionar artículo</option>{balances.map(item => <option key={item.id} value={item.id}>{item.nombre} · saldo {item.saldo} {item.unidad}</option>)}{ingredientRows.filter(i=>i.activo&&!balances.some(item=>item.insumo_id===i.id)).map(item=><option key={item.id} value={`insumo:${item.id}`}>{item.nombre} · sin movimientos · {item.unidad_base}</option>)}</select></label><label>Tipo<select name="tipo"><option value="entrada">Entrada</option><option value="ajuste">Ajuste</option><option value="merma">Merma</option></select></label><label>Dirección del ajuste<select name="direccion"><option value="entrada">Suma stock</option><option value="salida">Descuenta stock</option></select></label><label>Cantidad<input name="cantidad" inputMode="decimal" pattern="\d+(\.\d{1,6})?" required /></label><label>Motivo<textarea name="motivo" required maxLength={500} /></label><p className="muted">El saldo nunca puede quedar negativo. Cada movimiento requiere motivo y queda en el libro.</p></fieldset><div className="form-actions"><button type="button" className="button secondary" disabled={busy} onClick={() => setMovementOpen(false)}>Cerrar</button><button className="button primary" disabled={busy}>{busy ? 'Registrando…' : 'Registrar movimiento'}</button></div></form></div></div>}
    {reverse && <div className="inventory-overlay"><div className="inventory-dialog" role="dialog" aria-modal="true" aria-labelledby="reverse-title"><h2 id="reverse-title">Revertir egreso de stock</h2><p className="muted">{reverse.nombre} · original {reverse.cantidad} {reverse.unidad}</p><form onSubmit={reverseMovement}><label>Cantidad a reponer<input name="cantidad" defaultValue={Math.abs(Number(reverse.cantidad))} inputMode="decimal" required /></label><label>Motivo<textarea name="motivo" required maxLength={500} /></label><p className="muted">La recepción de compra no se revierte desde esta acción.</p><div className="form-actions"><button type="button" className="button secondary" disabled={busy} onClick={() => setReverse(null)}>Cerrar</button><button className="button primary" disabled={busy}>{busy ? 'Revirtiendo…' : 'Confirmar reversión'}</button></div></form></div></div>}
  </section>
}

type VariantOption = { id: string; label: string; unidad: string; tipoProducto: string }
function RecipeEditor({ variants, ingredients, busy, create }: { variants:VariantOption[]; ingredients:Ingredient[]; busy:boolean; create:(body:{variante_id:string;componentes:Array<{insumo_id:string;cantidad:string}>})=>Promise<void> }) {
  const [variantId, setVariantId] = useState('')
  const [componentId, setComponentId] = useState('')
  const [amount, setAmount] = useState('')
  const [lines, setLines] = useState<Array<{insumo_id:string;cantidad:string}>>([])
  const [localError, setLocalError] = useState('')
  async function submit(event:FormEvent<HTMLFormElement>) { event.preventDefault(); setLocalError(''); if (!variantId || !lines.length) { setLocalError('Elegí el producto y agregá al menos un ingrediente.'); return } await create({variante_id:variantId,componentes:lines}); setLines([]) }
  return <form className="panel inventory-recipe-form" onSubmit={submit}><h2>Nueva versión de receta</h2><p className="muted">La versión anterior se conserva en el historial. Las cantidades usan la unidad base del insumo.</p><label>Producto y variante<select required value={variantId} onChange={e=>setVariantId(e.target.value)}><option value="">Seleccionar producto real</option>{variants.map(v=><option value={v.id} key={v.id}>{v.label}</option>)}</select></label><div className="inventory-recipe-add"><label>Ingrediente<select value={componentId} onChange={e=>setComponentId(e.target.value)}><option value="">Seleccionar insumo</option>{ingredients.map(i=><option key={i.id} value={i.id}>{i.nombre} · {i.unidad_base}</option>)}</select></label><label>Cantidad por unidad<input value={amount} onChange={e=>setAmount(e.target.value)} inputMode="decimal" /></label><button type="button" className="button secondary" onClick={()=>{if(!componentId||!validAmount(amount)){setLocalError('Seleccioná un insumo y una cantidad positiva.');return}if(lines.some(l=>l.insumo_id===componentId)){setLocalError('Cada insumo debe aparecer una sola vez por versión.');return}setLines([...lines,{insumo_id:componentId,cantidad:quantity(amount)}]);setComponentId('');setAmount('');setLocalError('')}}>Agregar componente</button></div>{localError&&<p className="notice error" role="alert">{localError}</p>}{lines.length>0&&<ul className="inventory-recipe-lines">{lines.map(line=>{const item=ingredients.find(i=>i.id===line.insumo_id);return <li key={line.insumo_id}>{item?.nombre}: {line.cantidad} {item?.unidad_base}<button type="button" className="text-button" aria-label={`Quitar ${item?.nombre}`} onClick={()=>setLines(lines.filter(x=>x!==line))}>Quitar</button></li>})}</ul>}<button className="button primary" disabled={busy}>{busy?'Guardando…':'Guardar nueva versión'}</button></form>
}

function LoadMore({ loading, onClick }: { loading: boolean; onClick: () => void }) {
  return <div className="inventory-load-more"><button className="button secondary" onClick={onClick} disabled={loading}>{loading ? 'Cargando…' : 'Cargar siguientes 100'}</button></div>
}
