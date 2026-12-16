import { createClient } from '@supabase/supabase-js'
import { withAbortSignal } from './abortableFetch'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

export const isSupabaseConfigured = Boolean(supabaseUrl && supabasePublishableKey)

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabasePublishableKey, {
      global: { fetch: (input, init) => {
        const timeout = AbortSignal.timeout(12000)
        if (!init?.signal || AbortSignal.any)
          return fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal,timeout]) : timeout })
        return withAbortSignal(init.signal,timeout,signal=>fetch(input,{...init,signal}))
      } },
      auth: {
        autoRefreshToken: true,
        detectSessionInUrl: true,
        persistSession: true,
      },
    })
  : null
