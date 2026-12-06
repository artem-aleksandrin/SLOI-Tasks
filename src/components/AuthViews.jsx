import { useState } from 'react'
import { AlertCircle, LoaderCircle, LogOut } from 'lucide-react'
import { useAuth } from '../auth/AuthContext.jsx'
import Logo from './Logo.jsx'

const roleLabels = {
  admin: 'Администратор',
  project_manager: 'Руководитель проекта',
  employee: 'Сотрудник',
}

export function SessionLoading({ label = 'Проверяем сессию…' }) {
  return (
    <main className="auth-state-page" role="status" aria-live="polite">
      <LoaderCircle className="auth-spinner" size={24} aria-hidden="true" />
      <span>{label}</span>
    </main>
  )
}

export function ProfileErrorPage() {
  const { error, signOut } = useAuth()
  const [signOutError, setSignOutError] = useState('')
  const [pending, setPending] = useState(false)

  async function handleSignOut() {
    setPending(true)
    setSignOutError('')
    const result = await signOut()
    setPending(false)
    if (result.error) setSignOutError(result.error)
  }

  return (
    <main className="auth-state-page">
      <section className="auth-message-card" role="alert">
        <AlertCircle size={25} aria-hidden="true" />
        <h1>Не удалось открыть рабочее пространство</h1>
        <p>{error}</p>
        {signOutError && <p className="auth-error-text">{signOutError}</p>}
        <button className="auth-secondary-button" type="button" onClick={handleSignOut} disabled={pending}>
          <LogOut size={16} />{pending ? 'Выходим…' : 'Выйти из аккаунта'}
        </button>
      </section>
    </main>
  )
}

export function LoginPage() {
  const { signIn, status, error: authError } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [formError, setFormError] = useState('')
  const [pending, setPending] = useState(false)
  const configurationError = status === 'configuration_error' ? authError : ''

  async function handleSubmit(event) {
    event.preventDefault()
    setPending(true)
    setFormError('')
    const result = await signIn(email, password)
    setPending(false)
    if (result.error) setFormError(result.error)
  }

  return (
    <main className="login-page">
      <section className="login-card" aria-labelledby="login-title">
        <div className="login-brand"><Logo /></div>
        <p className="eyebrow">РАБОЧЕЕ ПРОСТРАНСТВО</p>
        <h1 id="login-title">С возвращением</h1>
        <p className="login-intro">Войдите, чтобы продолжить работу с проектами SLOI Studio.</p>

        {configurationError ? (
          <div className="auth-alert" role="alert"><AlertCircle size={17} /><span>{configurationError}</span></div>
        ) : (
          <form className="login-form" onSubmit={handleSubmit}>
            <label htmlFor="login-email">Email</label>
            <input id="login-email" name="email" type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} />
            <label htmlFor="login-password">Пароль</label>
            <input id="login-password" name="password" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
            {(formError || (status === 'profile_error' && authError)) && (
              <div className="auth-alert" role="alert"><AlertCircle size={17} /><span>{formError || authError}</span></div>
            )}
            <button className="login-submit" type="submit" disabled={pending}>
              {pending ? <><LoaderCircle className="auth-spinner" size={17} />Входим…</> : 'Войти'}
            </button>
          </form>
        )}
        <p className="login-footer">Доступ предоставляется администратором SLOI Studio.</p>
      </section>
    </main>
  )
}

export function roleLabel(role) {
  return roleLabels[role] ?? 'Пользователь'
}
