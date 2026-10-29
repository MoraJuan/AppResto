import { useCallback, useState, type FormEvent } from 'react'
import { Link, useLocation, useOutletContext, useParams } from 'react-router-dom'
import type { CommerceAccess } from '../organization/types'
import { serviceApi } from './api'
import { useResource } from '../../shared/hooks/useResource'
import { useBranchRefresh } from './useBranchRefresh'
import { errorMessage } from '../../shared/api/client'
import { ErrorNotice, Loading } from '../../shared/ui/Feedback'

const canUseCash = (role: CommerceAccess['rol']) => role === 'propietario' || role === 'encargado' || role === 'cajero'
export function CashPage() {
  const commerce = useOutletContext<CommerceAccess>()
  const { branchId = '' } = useParams()
  const location = useLocation()
  const load = useCallback((signal: AbortSignal) => serviceApi.currentCash(commerce.id, branchId, signal), [commerce.id, branchId])
  const resource = useResource(load)
  useBranchRefresh(commerce.id, branchId, resource.reload)
  const [openingBalance, setOpeningBalance] = useState('0.00')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  async function open(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return
    setBusy(true); setError(''); setNotice('')
    try { await serviceApi.openCash(commerce.id, branchId, { saldo_inicial: openingBalance.trim() }); setNotice('Caja abierta.'); resource.reload() }
    catch (reason) { setError(errorMessage(reason)) } finally { setBusy(false) }
  }
  if (!canUseCash(commerce.rol)) return <section className="service-page"><div className="page-heading"><div><span className="eyebrow">VENTAS Y CAJA</span><h1>Caja</h1><p className="muted">La caja está disponible para propietario, encargado y cajero.</p></div></div><Link className="button secondary" to={{ pathname: `/comercios/${commerce.id}/sucursales/${branchId}/mesas`, search: location.search }}>Volver a mesas</Link></section>
  const cash = resource.data
  return <section className="service-page cash-page">
    <div className="page-heading"><div><span className="eyebrow">VENTAS Y CAJA</span><h1>Caja</h1><p className="muted">Sesión de caja para registrar cobros de esta sucursal.</p></div><button className="button secondary" onClick={resource.reload}>Actualizar</button></div>
    {notice && <div className="notice success" role="status">{notice}</div>}{error && <ErrorNotice message={error} retry={resource.reload} />}
    {resource.loading && <Loading label="Consultando caja…" />}{resource.error && <ErrorNotice message={resource.error} retry={resource.reload} />}
    {resource.data !== undefined && (cash ? <article className="panel cash-session-card"><div><span className="eyebrow">SESIÓN ABIERTA</span><h2>{cash.nombre}</h2><p className="muted">Sesión {cash.sesion_id.slice(0, 8)}</p></div><dl className="account-summary"><div><dt>Saldo inicial</dt><dd>{commerce.moneda} {cash.saldo_inicial}</dd></div><div><dt>Efectivo esperado</dt><dd>{commerce.moneda} {cash.efectivo_esperado}</dd></div></dl><p className="field-hint">Los cobros desde las mesas se registran en esta sesión.</p><Link className="button primary" to={{ pathname: `/comercios/${commerce.id}/sucursales/${branchId}/mesas`, search: location.search }}>Volver al plano de mesas</Link></article> : <article className="panel cash-open-card"><span className="eyebrow">SIN SESIÓN ABIERTA</span><h2>Abrir caja</h2><p className="muted">Ingresá el saldo inicial contado antes de comenzar a cobrar.</p><form onSubmit={open}><label htmlFor="cash-opening-balance">Saldo inicial</label><input id="cash-opening-balance" inputMode="decimal" pattern="\d+(\.\d{1,2})?" value={openingBalance} onChange={event => setOpeningBalance(event.target.value)} required /><div className="form-actions"><Link className="button secondary" to={{ pathname: `/comercios/${commerce.id}/sucursales/${branchId}/mesas`, search: location.search }}>Volver a mesas</Link><button className="button primary" disabled={busy}>{busy ? 'Abriendo…' : 'Abrir caja'}</button></div></form></article>)}
  </section>
}
