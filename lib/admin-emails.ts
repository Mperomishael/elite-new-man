// admin-emails.ts
// Single source of truth for approved admin emails.
// Kept in its own file (no Firebase client imports) so the server API routes can use it too.
// Admin accounts must sign in with a verified Google account that matches one of these.
export const ADMIN_EMAILS = [
  "empiredigitalsworldwide@gmail.com",
  "bigdrem35@gmail.com",
]

export function isAdminEmail(email?: string | null): boolean {
  if (!email) return false
  const normalized = email.trim().toLowerCase()
  return ADMIN_EMAILS.some((adminEmail) => adminEmail.toLowerCase() === normalized)
}
