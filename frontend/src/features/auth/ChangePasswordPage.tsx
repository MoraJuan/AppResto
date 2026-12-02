import { useState, type FormEvent } from 'react'
import { Brand } from '../../shared/ui/Brand'
import { ErrorNotice } from '../../shared/ui/Feedback'
import { errorMessage } from '../../shared/api/client'
import { useSession } from './SessionProvider'

// Same rule as the API: at least 12 characters and at most 256 bytes.
export function passwordProblem(password: string) {
  if (Array.from(password).length < 12 || new TextEncoder().encode(password).length > 256) return 'La contraseña requiere al menos 12 caracteres y hasta 256 bytes.'
  return ''
}

function ChangePasswordForm({ forced, onChanged }: { forced: boolean; onChanged: () => void }) {
  const { changePassword } = useSession()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const current = String(data.get('current'))
    const next = String(data.get('next'))
    const problem = passwordProblem(next) || (next !== String(data.get('confirm')) ? 'La confirmación no coincide con la contraseña nueva.' : '') || (next === current ? 'La contraseña nueva debe ser distinta de la actual.' : '')
    setError(problem)
    if (problem) { form.querySelector<HTMLInputElement>('#new-password')?.focus(); return }
    setBusy(true)
    try { await changePassword(current, next); form.reset(); onChanged() }
    catch (error) { setError(errorMessage(error)) }
    finally { setBusy(false) }
  }
  return <form className="password-form" onSubmit={submit} noValidate>
    {error && <ErrorNotice message={error} />}
    <fieldset disabled={busy}>
      <label htmlFor="current-password">{forced ? 'Contraseña temporal' : 'Contraseña actual'}</label><input id="current-password" name="current" type="password" autoComplete="current-password" maxLength={256} required autoFocus />
      <label htmlFor="new-password">Contraseña nueva</label><input id="new-password" name="next" type="password" autoComplete="new-password" minLength={12} required aria-describedby="new-password-hint" />
      <p id="new-password-hint" className="field-hint">Al menos 12 caracteres. Al guardarla se cierran tus otras sesiones abiertas.</p>
      <label htmlFor="confirm-password">Repetí la contraseña nueva</label><input id="confirm-password" name="confirm" type="password" autoComplete="new-password" minLength={12} required />
      <button className="button primary full" type="submit">{busy ? 'Guardando…' : 'Cambiar contraseña'}</button>
    </fieldset>
  </form>
}

// Shown instead of the app while the owner-reset flag is set.
export function ForcedPasswordChange() {
  const { session, logout } = useSession()
  const [error, setError] = useState('')
  const exit = async () => { setError(''); try { await logout() } catch (error) { setError(errorMessage(error)) } }
  return <main className="login-page">
    <section className="login-story" aria-label="App Resto">
      <div className="brand"><Brand /></div>
      <div className="story-copy"><span className="eyebrow">SEGURIDAD DE TU CUENTA</span><h1>Elegí una contraseña propia.</h1><p>El propietario restableció tu acceso con una contraseña temporal. Cambiala para seguir trabajando.</p></div>
      <span className="story-foot">Organización y acceso</span>
    </section>
    <section className="login-content">
      <div className="login-form">
        <span className="eyebrow">CAMBIO OBLIGATORIO</span><h2>Cambiá tu contraseña</h2><p className="muted">{session?.usuario.email}</p>
        <div className="notice" role="status">Ingresá la contraseña temporal que te dio el propietario y elegí una nueva.</div>
        {error && <ErrorNotice message={error} />}
        <ChangePasswordForm forced onChanged={() => undefined} />
        <p className="login-help"><button type="button" className="button secondary" onClick={exit}>Cerrar sesión</button></p>
      </div>
    </section>
  </main>
}

export function ChangePasswordPage() {
  const [success, setSuccess] = useState('')
  return <section><div className="page-heading"><div><span className="eyebrow">TU CUENTA</span><h1>Cambiar contraseña</h1><p className="muted">Necesitás tu contraseña actual. Las demás sesiones abiertas se cierran al guardar.</p></div></div>
    {success && <div className="notice success" role="status">{success}</div>}
    <div className="panel"><ChangePasswordForm forced={false} onChanged={() => setSuccess('Contraseña actualizada. Cerramos tus otras sesiones.')} /></div>
  </section>
}
