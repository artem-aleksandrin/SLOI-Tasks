import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { supabase, supabaseConfigurationError } from '../lib/supabase.js'

const AuthContext = createContext(null)

function describeSignInError(error) {
  const message = error?.message?.toLowerCase() ?? ''
  if (/fetch|network|offline|timeout|load failed/.test(message)) {
    return 'Не удалось связаться с сервером. Проверьте интернет-соединение и попробуйте снова.'
  }

  if (/invalid login credentials|invalid credentials|user not found|email not confirmed/.test(message)) {
    return 'Не удалось войти. Проверьте email и пароль.'
  }

  return 'Не удалось выполнить вход. Проверьте данные и попробуйте снова.'
}

export function AuthProvider({ children }) {
  const initialState = supabase
    ? { status: 'loading_session', session: null, user: null, profile: null, error: null }
    : { status: 'configuration_error', session: null, user: null, profile: null, error: supabaseConfigurationError }
  const [authState, setAuthState] = useState(initialState)
  const authStateRef = useRef(initialState)
  const requestIdRef = useRef(0)

  useEffect(() => {
    if (!supabase) return undefined

    let active = true
    const commit = (nextState) => {
      if (!active) return
      authStateRef.current = nextState
      setAuthState(nextState)
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      const requestId = ++requestIdRef.current

      if (!session?.user) {
        commit({ status: 'unauthenticated', session: null, user: null, profile: null, error: null })
        return
      }

      const previous = authStateRef.current
      if (previous.status === 'authenticated' && previous.user?.id === session.user.id) {
        commit({ ...previous, session, user: session.user })
        return
      }

      commit({ status: 'loading_profile', session, user: session.user, profile: null, error: null })

      // Supabase auth callbacks must stay synchronous; defer the profile query
      // until the callback has returned to avoid locking the auth client.
      window.setTimeout(async () => {
        if (!active || requestId !== requestIdRef.current) return

        try {
          const { data: profile, error } = await supabase
            .from('profiles')
            .select('id, full_name, role')
            .eq('id', session.user.id)
            .maybeSingle()

          if (!active || requestId !== requestIdRef.current) return

          if (error) {
            commit({ status: 'profile_error', session, user: session.user, profile: null, error: 'Не удалось загрузить профиль. Проверьте соединение и попробуйте войти снова.' })
            return
          }

          if (!profile) {
            commit({ status: 'profile_error', session, user: session.user, profile: null, error: 'Аккаунт авторизован, но профиль SLOI Tasks не найден. Обратитесь к администратору.' })
            return
          }

          commit({ status: 'authenticated', session, user: session.user, profile, error: null })
        } catch {
          if (active && requestId === requestIdRef.current) {
            commit({ status: 'profile_error', session, user: session.user, profile: null, error: 'Не удалось загрузить профиль. Проверьте соединение и попробуйте снова.' })
          }
        }
      }, 0)
    })

    return () => {
      active = false
      requestIdRef.current += 1
      subscription.unsubscribe()
    }
  }, [])

  async function signIn(email, password) {
    if (!supabase) return { error: supabaseConfigurationError }

    try {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
      return { error: error ? describeSignInError(error) : null }
    } catch (error) {
      return { error: describeSignInError(error) }
    }
  }

  async function signOut() {
    if (!supabase) return { error: supabaseConfigurationError }

    try {
      const { error } = await supabase.auth.signOut()
      return { error: error ? 'Не удалось завершить сеанс. Проверьте соединение и попробуйте снова.' : null }
    } catch {
      return { error: 'Не удалось завершить сеанс. Проверьте соединение и попробуйте снова.' }
    }
  }

  const value = useMemo(() => ({ ...authState, signIn, signOut }), [authState])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth должен вызываться внутри AuthProvider')
  return context
}
