// admin-emails.ts
// Single source of truth for approved admin emails.
// Kept separate so both the client UI and server API routes use the same allowlist.
// Admin accounts must sign in with a verified Google account that matches one of these.
export const ADMIN_EMAILS = [
  "empiredigitalsworldwide@gmail.com",
  "bigdrem35@gmail.com",
  "bigdrem292@gmail.com",
]

export function isAdminEmail(email?: string | null): boolean {
  if (!email) return false
  const normalized = email.trim().toLowerCase()
  return ADMIN_EMAILS.some((adminEmail) => adminEmail.toLowerCase() === normalized)
}

export function hasGoogleProvider(appMetadata?: Record<string, unknown>): boolean {
  const providers = appMetadata?.providers
  return appMetadata?.provider === "google" || (Array.isArray(providers) && providers.includes("google"))
}
