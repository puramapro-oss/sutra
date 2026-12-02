import { createClient } from '@supabase/supabase-js'
import { enforceAccountAccess } from '@/lib/account-access'
import { createServerClient } from '@/lib/supabase-server'

/** Native uses a Supabase access token; the web studio uses its existing session cookie. */
export async function videoRequestUser(request: Request) {
  const authorization = request.headers.get('authorization')
  if (authorization === null) {
    const session = await createServerClient()
    const { data, error } = await session.auth.getUser()
    return error ? null : data.user
  }
  const match = /^Bearer ([A-Za-z0-9._~+/-]{1,8192}={0,2})$/i.exec(authorization)
  if (!match) return null

  // Both Auth and the RLS-protected profile lookup must see the same caller.
  const session = enforceAccountAccess(createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      global: { headers: { Authorization: `Bearer ${match[1]}` } },
      db: { schema: process.env.NEXT_PUBLIC_APP_SCHEMA || 'sutra' },
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    },
  ))
  const { data, error } = await session.auth.getUser(match[1])
  return error ? null : data.user
}
