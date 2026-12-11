import "server-only"
import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import { hasGoogleProvider, isAdminEmail } from "./admin-emails"

export class SupabaseAdminNotConfiguredError extends Error {
  constructor() {
    super("Supabase server access is not configured. Add SUPABASE_SERVICE_ROLE_KEY to the hosting environment.")
    this.name = "SupabaseAdminNotConfiguredError"
  }
}

export function getSupabaseAdmin(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceRoleKey) throw new SupabaseAdminNotConfiguredError()
  return createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

export async function verifyAdminRequest(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim()
  if (!token) return { error: "Not signed in.", status: 401 as const }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) {
    return { error: "Supabase authentication is not configured.", status: 500 as const }
  }
  const supabase = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data, error } = await supabase.auth.getUser(token)
  if (error || !data.user) return { error: "Your session expired. Please sign in again.", status: 401 as const }
  if (
    !data.user.email ||
    !data.user.email_confirmed_at ||
    !hasGoogleProvider(data.user.app_metadata) ||
    !isAdminEmail(data.user.email)
  ) {
    return { error: "You are not authorised to perform this action.", status: 403 as const }
  }
  return { user: data.user }
}
