import { useState, type FormEvent } from 'react'
import type { Product } from '../catalog/api'
import type { Ingredient, PurchaseLineInput, StockBalance, Supplier } from '../inventory/api'
import './parties.css'
import './purchase-receive.css'

type Line = PurchaseLineInput
type Option = { kind: 'variante' | 'insumo'; id: string; label: string; unit: string }
export function PurchaseReceiveDialog({ suppliers, stock, ingredients, products, hasMoreStock, loadingMoreStock, loadMoreStock, hasMoreIngredients, loadingMoreIngredients, loadMoreIngredients, busy, close, receive }: {
  suppliers: Supplier[]
  stock: StockBalance[]
  ingredients: Ingredient[]
  products: Product[]
  hasMoreStock: boolean
  loadingMoreStock: boolean
  loadMoreStock: () => void
  hasMoreIngredients: boolean
  loadingMoreIngredients: boolean
  loadMoreIngredients: () => void
  busy: boolean
  close: () => void
  receive: (body: { proveedor_id: string; numero_documento: string | null; lineas: Line[]; observaciones: string | null }) => Promise<void>
}) {
  const controlledVariants = new Set(stock.filter(item => item.variante_id && item.controla_stock).map(item => item.variante_id))
  const variants: Option[] = products.filter(product => product.tipo === 'reventa').flatMap(product => product.variantes.filter(variant => variant.activo && controlledVariants.has(variant.id)).map(variant => ({ kind: 'variante', id: variant.id, label: `${product.nombre} · ${variant.nombre}`, unit: variant.unidad })))
  const ingredientsOptions: Option[] = ingredients.filter(item => item.activo).map(item => ({ kind: 'insumo', id: item.id, label: item.nombre, unit: item.unidad_base }))
  const options = [...variants, ...ingredientsOptions]
  const [lines, setLines] = useState<Line[]>([])
  const [selected, setSelected] = useState('')
  const [localError, setLocalError] = useState('')
  const optionFor = (line: Line) => options.find(option => option.id === (line.variante_id ?? line.insumo_id))

  function addLine() {
    setLocalError('')
    const [kind, id] = selected.split(':', 2)
    const option = options.find(item => item.kind === kind && item.id === id)
    if (!option) { setLocalError('Seleccioná un producto o ingrediente activo.'); return }
    if (lines.some(line => (line.variante_id ?? line.insumo_id) === id)) { setLocalError('Ese artículo ya está en la recepción.'); return }
    const identity = option.kind === 'variante' ? { variante_id: option.id } : { insumo_id: option.id }
    setLines(current => [...current, { ...identity, cantidad: '1', costo_unitario: '0' }])
    setSelected('')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setLocalError('')
    if (!lines.length) { setLocalError('Agregá al menos una línea recibida.'); return }
    const data = new FormData(event.currentTarget)
    await receive({ proveedor_id: String(data.get('proveedor_id')), numero_documento: String(data.get('documento')).trim() || null, lineas: lines, observaciones: String(data.get('observaciones')).trim() || null })
  }

  return <div className="party-overlay"><div className="party-dialog" role="dialog" aria-modal="true" aria-labelledby="receive-title">
    <div className="party-dialog-head"><div><span className="parties-eyebrow">STOCK DE SUCURSAL</span><h2 id="receive-title">Registrar recepción</h2></div><button type="button" className="party-close" aria-label="Cerrar recepción" disabled={busy} onClick={close}>×</button></div>
    <form onSubmit={submit}><fieldset disabled={busy}>
      <label>Proveedor<select name="proveedor_id" required defaultValue=""><option value="">Seleccionar proveedor</option>{suppliers.filter(supplier => supplier.activo).map(supplier => <option key={supplier.id} value={supplier.id}>{supplier.nombre}</option>)}</select></label>
      <label>Número de documento<input name="documento" maxLength={120}/></label>
      <div className="purchase-line-editor"><strong>Artículos recibidos</strong>
        {lines.map((line,index) => { const option = optionFor(line); return <div className="purchase-line-input" key={line.variante_id ?? line.insumo_id}>
          <span>{option?.label ?? 'Artículo'} · {option?.unit}</span>
          <label>Cantidad<input type="number" min="0.000001" step="0.000001" value={line.cantidad} onChange={event => setLines(current => current.map((item,position) => position === index ? { ...item, cantidad: event.target.value } : item))} required/></label>
          <label>Costo unitario<input type="number" min="0" step="0.0001" value={line.costo_unitario} onChange={event => setLines(current => current.map((item,position) => position === index ? { ...item, costo_unitario: event.target.value } : item))} required/></label>
          <button type="button" aria-label={`Quitar ${option?.label ?? 'artículo'}`} onClick={() => setLines(current => current.filter((_,position) => position !== index))}>Quitar</button>
        </div>})}
        <div className="purchase-line-add"><label>Producto o ingrediente<select value={selected} onChange={event => setSelected(event.target.value)}><option value="">Seleccionar artículo</option><optgroup label="Variantes de reventa con stock activo">{variants.filter(option => !lines.some(line => line.variante_id === option.id)).map(option => <option key={option.id} value={`variante:${option.id}`}>{option.label} · {option.unit}</option>)}</optgroup><optgroup label="Insumos activos">{ingredientsOptions.filter(option => !lines.some(line => line.insumo_id === option.id)).map(option => <option key={option.id} value={`insumo:${option.id}`}>{option.label} · {option.unit}</option>)}</optgroup></select></label><button type="button" className="party-secondary" onClick={addLine}>Agregar línea</button></div>
        <div className="purchase-option-pages">{hasMoreStock && <button type="button" className="party-link" disabled={loadingMoreStock} onClick={loadMoreStock}>{loadingMoreStock ? 'Cargando variantes…' : 'Cargar más variantes'}</button>}{hasMoreIngredients && <button type="button" className="party-link" disabled={loadingMoreIngredients} onClick={loadMoreIngredients}>{loadingMoreIngredients ? 'Cargando insumos…' : 'Cargar más insumos'}</button>}</div>
      </div>
      <label>Observaciones<textarea name="observaciones" maxLength={1000}/></label>
      <p className="party-callout compact"><strong>Esto registra recepción y stock.</strong><span>No registra pagos, caja, gastos ni saldo adeudado.</span></p>
      {localError && <p className="party-form-error" role="alert">{localError}</p>}
    </fieldset><div className="party-dialog-actions"><button type="button" className="party-secondary" disabled={busy} onClick={close}>Cancelar</button><button className="party-primary" disabled={busy || !lines.length}>{busy ? 'Registrando…' : 'Confirmar recepción'}</button></div></form>
  </div></div>
}
