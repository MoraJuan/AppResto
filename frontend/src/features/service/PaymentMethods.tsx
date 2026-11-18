import { useState, type FormEvent } from 'react'
import { errorMessage } from '../../shared/api/client'
import { ErrorNotice } from '../../shared/ui/Feedback'
import { serviceApi } from './api'
import type { PaymentMethodOption } from './types'

const legacyLabels: Record<string, string> = { efectivo: 'Efectivo', debito: 'Débito', credito: 'Crédito', transferencia: 'Transferencia', billetera: 'Billetera' }
export const paymentMethodLabel = (method: string, snapshot?: string | null) => snapshot?.trim() || legacyLabels[method] || (method === 'efectivo' ? 'Efectivo' : method === 'otro' ? 'Otros medios' : 'Medio de pago')
export const paymentMethodIsCash = (methods: PaymentMethodOption[], id: string) => methods.some(method => method.id === id && method.clase === 'efectivo')

export function PaymentMethodSelect({ id, value, methods, onChange, disabled }: { id: string; value: string; methods: PaymentMethodOption[]; onChange: (value: string) => void; disabled?: boolean }) {
 const active = methods.filter(method => method.activo)
 return <><label htmlFor={id}>Medio</label><select id={id} value={value} onChange={event => onChange(event.target.value)} disabled={disabled || !active.length} required><option value="">Seleccioná un medio</option>{active.map(method => <option key={method.id} value={method.id}>{method.nombre}{method.clase === 'efectivo' ? ' · Efectivo' : ''}</option>)}</select>{!active.length && <span className="field-hint">No hay medios de pago activos disponibles.</span>}</>
}

export function PaymentMethodAdmin({ commerceId, methods, onSaved }: { commerceId: string; methods: PaymentMethodOption[]; onSaved: () => void }) {
 const [name, setName] = useState('')
 const [className, setClassName] = useState<'efectivo' | 'otro'>('otro')
 const [busy, setBusy] = useState('')
 const [error, setError] = useState('')
 const [notice, setNotice] = useState('')
 async function create(event: FormEvent<HTMLFormElement>) {
  event.preventDefault(); if (busy || !name.trim()) return
  setBusy('new'); setError(''); setNotice('')
  try { await serviceApi.createPaymentMethod(commerceId, { nombre: name.trim(), clase: className }); setName(''); setNotice('Medio de pago creado.'); onSaved() }
  catch (cause) { setError(errorMessage(cause)) } finally { setBusy('') }
 }
 async function update(method: PaymentMethodOption, form: HTMLFormElement) {
  const data = new FormData(form)
  setBusy(method.id); setError(''); setNotice('')
  try {
   const nombre = String(data.get('nombre')).trim()
   const activo = data.get('activo') === 'on'
   if (!activo && method.activo) {
    const current = nombre !== method.nombre ? await serviceApi.updatePaymentMethod(commerceId, method.id, { version_esperada: method.version, nombre }) : method
    await serviceApi.deactivatePaymentMethod(commerceId, method.id, { version_esperada: current.version })
   } else if (nombre !== method.nombre) await serviceApi.updatePaymentMethod(commerceId, method.id, { version_esperada: method.version, nombre })
   setNotice('Medio de pago actualizado.'); onSaved()
  } catch (cause) { setError(errorMessage(cause)) } finally { setBusy('') }
 }
 return <section className="financial-section payment-method-admin"><div className="page-heading"><div><h2>Medios de pago</h2><p className="muted">Los nombres y la clase quedan guardados en cada movimiento y pago histórico.</p></div></div>
  {notice && <div className="notice success" role="status">{notice}</div>}{error && <ErrorNotice message={error} />}
  <form className="panel kitchen-sector-create" onSubmit={create}><div><label htmlFor="payment-method-name">Nombre</label><input id="payment-method-name" value={name} onChange={event => setName(event.target.value)} maxLength={80} required /></div><div><label htmlFor="payment-method-class">Clase</label><select id="payment-method-class" value={className} onChange={event => setClassName(event.target.value as typeof className)}><option value="otro">Otro · sin efectivo recibido</option><option value="efectivo">Efectivo · con efectivo recibido y vuelto</option></select></div><button className="button primary" disabled={busy === 'new' || !name.trim()}>{busy === 'new' ? 'Guardando…' : 'Agregar medio'}</button></form>
  <div className="catalog-grid">{methods.map(method => {
   const editable = method.editable ?? !method.integrado
   return editable
    ? <form className="panel kitchen-sector-card" key={method.id} onSubmit={event => { event.preventDefault(); void update(method, event.currentTarget) }}><div><label htmlFor={`payment-name-${method.id}`}>Nombre</label><input id={`payment-name-${method.id}`} name="nombre" defaultValue={method.nombre} maxLength={80} required /></div><p className="small muted">Clase {method.clase}</p><label className="check-field"><input type="checkbox" name="activo" defaultChecked={method.activo} />Activo en nuevos cobros</label><button className="button secondary" disabled={Boolean(busy)}>{busy === method.id ? 'Guardando…' : 'Guardar'}</button></form>
    : <article className="panel kitchen-sector-card" key={method.id}><h3>{method.nombre}</h3><p className="small muted">Clase {method.clase} · {method.activo ? 'Activo' : 'Inactivo'}</p><p className="small muted">Medio integrado en AppResto</p></article>
  })}</div>
 </section>
}
