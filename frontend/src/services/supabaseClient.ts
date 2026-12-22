import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { env, isSupabaseConfigured } from '@/utils/env'

/**
 * Supabase is used in the browser ONLY for authentication (sign up, log in,
 * email verification, session refresh, log out). All application data goes
 * through the FastAPI backend, and the database denies direct table access
 * to browser keys via Row Level Security.
 *
 * The anon/publishable key is public by design. The service_role key must
 * never appear in frontend code.
 */
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(env.supabaseUrl, env.supabaseAnonKey, {
      auth: {
        flowType: 'pkce',
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null
