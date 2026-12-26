import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { isPhoneApp } from '@/phone/phoneApp'
import { secureSession } from '@/phone/secureSession'
import { env, isSupabaseConfigured } from '@/utils/env'

/**
 * Supabase is used here for two things only: the login (sign up, log in, email
 * verification, session refresh, log out) and copies of papers in the private
 * storage (services/paperFiles.ts). All other data goes through the FastAPI
 * backend, and the database denies direct table access to browser keys via Row
 * Level Security.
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
        ...(isPhoneApp() && { storage: secureSession }),
      },
    })
  : null
