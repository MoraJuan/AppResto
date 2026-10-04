import { useState, type FormEvent } from 'react'
import { usePlatformSession } from './SessionProvider'
import { errorMessage } from '../../shared/api/client'
import { ErrorNotice } from '../../shared/ui/Feedback'

export function PlatformLogin() {
  const { login, message } = usePlatformSession()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [visible, setVisible] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    setBusy(true)
    setError('')
    try {
      await login(String(data.get('email')), String(data.get('password')))
    } catch (error) {
      setError(errorMessage(error))
      form.querySelector<HTMLInputElement>('#password')?.focus()
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="login-page">
      <section className="login-story" aria-label="App Resto">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            R
          </span>
          App Resto
        </div>
        <div className="story-copy">
          <span className="eyebrow">ADMINISTRACIÓN DE LA PLATAFORMA</span>
          <h1>
            Tus comercios.
            <br />
            Una plataforma.
          </h1>
          <p>Gestioná el alta y la habilitación de los comercios que usan App Resto.</p>
        </div>
        <span className="story-foot">Administración del SaaS</span>
      </section>
      <section className="login-content">
        <form className="login-form" onSubmit={submit}>
          <span className="eyebrow">ACCESO INTERNO</span>
          <h2>Ingresá a la plataforma</h2>
          <p className="muted">Usá tu cuenta de administrador de plataforma.</p>
          {message && (
            <div className="notice" role="status">
              {message}
            </div>
          )}
          {error && <ErrorNotice message={error} />}
          <fieldset disabled={busy}>
            <label htmlFor="email">Correo electrónico</label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="username"
              maxLength={254}
              placeholder="administrador@plataforma.com"
              required
              autoFocus
            />
            <label htmlFor="password">Contraseña</label>
            <div className="password-field">
              <input
                id="password"
                name="password"
                type={visible ? 'text' : 'password'}
                autoComplete="current-password"
                required
              />
              <button
                type="button"
                aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                onClick={() => setVisible(!visible)}
              >
                {visible ? 'Ocultar' : 'Mostrar'}
              </button>
            </div>
            <button className="button primary full" type="submit">
              {busy ? 'Ingresando…' : 'Ingresar'}
            </button>
          </fieldset>
          <p className="login-help">Este acceso es exclusivo para la administración del SaaS.</p>
        </form>
      </section>
    </main>
  )
}
