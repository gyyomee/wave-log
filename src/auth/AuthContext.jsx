import {clearDeletedAccount} from './deletedAccount'
import { createContext, useEffect, useMemo, useState } from 'react'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import { cachedIdentity, identityKey, rememberIdentity } from '../offline/identity'

export const AuthContext = createContext(null)

function callbackError() {
  const url = new URL(window.location.href)
  const hash = new URLSearchParams(url.hash.slice(1))
  const code = url.searchParams.get('error') || hash.get('error')
  if (!code && !url.searchParams.has('error_description') && !hash.has('error_description')) return ''
  return code === 'access_denied'
    ? '카카오 로그인이 취소되었거나 허용되지 않았습니다. 다시 시도해 주세요.'
    : '카카오 로그인에 실패했습니다. 다시 시도해 주세요.'
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [localUser, setLocalUser] = useState(() => supabase ? cachedIdentity() : null)
  const [loading, setLoading] = useState(true)
  const [authError, setAuthError] = useState(callbackError)

  useEffect(() => {
    if (!supabase) {
      setAuthError('현재 로그인 서비스를 사용할 수 없습니다.')
      setLoading(false)
      return undefined
    }
    let active = true
    let authChanged = false
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return
      authChanged = true
      setSession(nextSession)
      if (event === 'SIGNED_OUT') { rememberIdentity(null); setLocalUser(null) }
      if (nextSession) {
        if (cachedIdentity()?.id!==nextSession.user.id) rememberIdentity(null)
        setLocalUser(null)
      }
      setLoading(false)
    })
    const storageChanged = event => {
      if (event.key !== identityKey && event.key !== null) return
      const owner = cachedIdentity()
      setLocalUser(null)
      setSession(old => old?.user.id === owner?.id ? old : null)
    }
    window.addEventListener('storage', storageChanged)
    // A late session read must not overwrite a newer auth event.
    async function restoreSession() {
      try {
        const { data, error } = await supabase.auth.getSession()
        if (!active) return
        if (error) throw error
        if (!authChanged) setSession(data.session)
        if (!data.session && navigator.onLine !== false) setLocalUser(null)
      } catch (error) {
        if (active && navigator.onLine !== false && error?.name !== 'AuthRetryableFetchError' && !(error?.status >= 500)) setLocalUser(null)
        if (active) setAuthError('로그인 정보를 확인하지 못했습니다. 다시 로그인해 주세요.')
      } finally {
        if (active) {
          setLoading(false)
          if (callbackError()) {
            const url = new URL(window.location.href)
            for (const key of ['error', 'error_code', 'error_description']) url.searchParams.delete(key)
            url.hash = ''
            window.history.replaceState(window.history.state, '', url)
          }
        }
      }
    }
    restoreSession()
    const timeout = setTimeout(() => {
      const url=new URL(window.location.href)
      if(active && cachedIdentity() && !callbackError() && !url.searchParams.has('code') && !url.hash.includes('access_token='))
        setLoading(false)
    },1500)
    return () => {
      active = false
      clearTimeout(timeout)
      window.removeEventListener('storage', storageChanged)
      subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!session?.access_token) return
    let current = true
    supabase.auth.getUser(session.access_token).then(({ data, error }) => {
      if (current && !error && data.user?.id === session.user.id) rememberIdentity(data.user)
    }).catch(() => {})
    return () => { current = false }
  }, [session?.access_token])

  useEffect(()=>{
    if(session || !localUser || !supabase)return
    let active=true
    async function reconnect() {
      if(navigator.onLine===false)return
      try {
        const {data}=await supabase.auth.getSession()
        if(active && data.session?.user.id===localUser.id)setSession(data.session)
      } catch { /* The cached identity is not a verified server login. */ }
    }
    window.addEventListener('online',reconnect)
    window.addEventListener('focus',reconnect)
    return()=>{active=false;window.removeEventListener('online',reconnect);window.removeEventListener('focus',reconnect)}
  },[session,localUser])

  const value = useMemo(() => ({
    isConfigured: isSupabaseConfigured,
    loading,
    authError,
    session,
    user: session?.user ?? localUser,
    offlineIdentity: !session && !!localUser,
    // auth.users.id, not the Kakao provider identifier.
    userId: session?.user.id ?? localUser?.id ?? null,
    signInWithKakao: async () => {
      setAuthError('')
      if (!supabase) throw new Error('Authentication is not configured.')
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'kakao',
        options: {
          redirectTo: `${window.location.origin}${import.meta.env.BASE_URL}`,
          scopes: 'profile_nickname',
        },
      })
      if (error) throw error
    },
    completeAccountDeletion: () => clearDeletedAccount(supabase.auth, () => {rememberIdentity(null);setLocalUser(null);setSession(null);setAuthError('')}, () => window.location.replace(window.location.origin+import.meta.env.BASE_URL)),
    signOut: async () => {
      if (!supabase) return
      const { error } = await supabase.auth.signOut({scope:'local'})
      if (error) throw error
      rememberIdentity(null)
      setLocalUser(null)
      setSession(null)
      setAuthError('')
    },
  }), [loading, session, localUser, authError])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
