import type { User, AuthChangeEvent } from "@supabase/supabase-js"
import { getSupabaseClient } from "./supabase"

export type AuthUser = User

export interface Transaction {
  id: string
  userId: string
  type: "buy" | "sell" | "deposit" | "withdraw" | "transfer"
  amount: number
  currency: string
  status: "pending" | "completed" | "failed" | "rejected"
  timestamp: string | Date | number
  description: string
  receiptUrl?: string
  walletAddress?: string
  proofScreenshot?: string
}

export interface UserProfile {
  uid: string
  firstName: string
  lastName: string
  username: string
  email: string
  phone: string
  currency: string
  country: string
  address?: string
  balance: number
  profitBalance: number
  kycDocuments: string[]
  kycStatus: "not-started" | "pending" | "approved" | "rejected"
  createdAt: string
  displayName: string
  onboardingCompleted: boolean
}

export type NewProfileInput = Pick<
  UserProfile,
  "firstName" | "lastName" | "username" | "email" | "phone" | "currency" | "country"
> & { address?: string }

const PROFILE_COLUMNS = {
  uid: "id",
  firstName: "first_name",
  lastName: "last_name",
  username: "username",
  email: "email",
  phone: "phone",
  currency: "currency",
  country: "country",
  address: "address",
  balance: "balance",
  profitBalance: "profit_balance",
  kycDocuments: "kyc_documents",
  kycStatus: "kyc_status",
  createdAt: "created_at",
  displayName: "display_name",
  onboardingCompleted: "onboarding_completed",
} as const

function profileFromRow(row: Record<string, any>): UserProfile {
  return {
    uid: row.id,
    firstName: row.first_name || "",
    lastName: row.last_name || "",
    username: row.username || "",
    email: row.email || "",
    phone: row.phone || "",
    currency: row.currency || "USD - US Dollar",
    country: row.country || "",
    address: row.address || "",
    balance: Number(row.balance || 0),
    profitBalance: Number(row.profit_balance || 0),
    kycDocuments: row.kyc_documents || [],
    kycStatus: row.kyc_status || "not-started",
    createdAt: row.created_at,
    displayName: row.display_name || "",
    onboardingCompleted: Boolean(row.onboarding_completed),
  }
}

function profileToRow(profile: Partial<UserProfile>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(profile)
      .filter(([key, value]) => key in PROFILE_COLUMNS && value !== undefined)
      .map(([key, value]) => [PROFILE_COLUMNS[key as keyof typeof PROFILE_COLUMNS], value]),
  )
}

function profileUpdateToRow(profile: Partial<UserProfile>): Record<string, unknown> {
  const allowed = new Set(["firstName", "lastName", "username", "phone", "currency", "country", "address", "displayName", "onboardingCompleted"])
  return Object.fromEntries(
    Object.entries(profile)
      .filter(([key, value]) => allowed.has(key) && value !== undefined)
      .map(([key, value]) => [PROFILE_COLUMNS[key as keyof typeof PROFILE_COLUMNS], value]),
  )
}

const PENDING_PROFILE_KEY = "ebm-pending-profile"

export function isConnectionError(error: unknown): boolean {
  const value = error as { code?: string; message?: string }
  const message = String(value?.message || "").toLowerCase()
  return (
    value?.code === "fetch_failed" ||
    value?.code === "network_error" ||
    message.includes("network") ||
    message.includes("failed to fetch") ||
    message.includes("timeout")
  )
}

export function getFriendlyAuthError(error: unknown, fallback = "Something went wrong. Please try again."): string {
  const value = error as { code?: string; message?: string }
  if (isConnectionError(error)) {
    return "We couldn't reach the server. Please check your internet connection and try again."
  }

  switch (value?.code) {
    case "invalid_credentials":
      return "Incorrect email or password. Please check them and try again."
    case "email_not_confirmed":
      return "Please confirm your email address before signing in."
    case "user_already_exists":
      return "This email is already registered. Please sign in."
    case "weak_password":
      return "Password too weak. Use at least 6 characters."
    case "over_email_send_rate_limit":
      return "Too many attempts. Please wait a few minutes before trying again."
    default:
      return value?.message || fallback
  }
}

export function subscribeToAuthChanges(callback: (user: AuthUser | null, event: AuthChangeEvent) => void) {
  const { data } = getSupabaseClient().auth.onAuthStateChange((event, session) => {
    if (event === "TOKEN_REFRESHED") return
    callback(session?.user ?? null, event)
  })
  return () => data.subscription.unsubscribe()
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  const { data, error } = await getSupabaseClient().auth.getUser()
  if (error) throw error
  return data.user
}

function readPendingProfile(email?: string | null): Partial<NewProfileInput> | null {
  try {
    const raw = localStorage.getItem(PENDING_PROFILE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (email && parsed?.email && String(parsed.email).toLowerCase() !== email.toLowerCase()) return null
    return parsed
  } catch {
    return null
  }
}

function clearPendingProfile() {
  localStorage.removeItem(PENDING_PROFILE_KEY)
}

export async function createUserProfile(user: AuthUser, profileData: NewProfileInput): Promise<UserProfile> {
  const fullName = `${profileData.firstName} ${profileData.lastName}`.trim()
  const row = {
    id: user.id,
    ...profileToRow(profileData),
    display_name: fullName,
    balance: 0,
    profit_balance: 0,
    kyc_documents: [],
    kyc_status: "not-started",
    onboarding_completed: false,
  }
  const { data, error } = await getSupabaseClient().from("profiles").upsert(row, { onConflict: "id", ignoreDuplicates: true }).select().maybeSingle()
  if (error) throw error
  if (data) return profileFromRow(data)
  const existing = await getUserProfile(user.id)
  if (!existing) throw new Error("Profile creation did not return a profile.")
  return existing
}

export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const { data, error } = await getSupabaseClient().from("profiles").select("*").eq("id", uid).maybeSingle()
  if (error) throw error
  return data ? profileFromRow(data) : null
}

export async function ensureUserProfile(user: AuthUser): Promise<UserProfile> {
  const existing = await getUserProfile(user.id)
  if (existing) return existing

  const pending = readPendingProfile(user.email)
  const metadataName = String(user.user_metadata?.full_name || user.user_metadata?.name || "").trim()
  const nameParts = metadataName.split(/\s+/).filter(Boolean)
  const emailName = user.email?.split("@")[0] || ""
  const profile = await createUserProfile(user, {
    firstName: pending?.firstName ?? nameParts[0] ?? emailName ?? "User",
    lastName: pending?.lastName ?? nameParts.slice(1).join(" "),
    username: pending?.username ?? emailName ?? user.id.slice(0, 8),
    email: user.email || pending?.email || "",
    phone: pending?.phone ?? user.phone ?? "",
    currency: pending?.currency ?? "USD - US Dollar",
    country: pending?.country ?? "",
    address: pending?.address,
  })
  clearPendingProfile()
  return profile
}

export async function signUpWithEmail(
  email: string,
  password: string,
  profileData: Omit<NewProfileInput, "email">,
) {
  const cleanEmail = email.trim().toLowerCase()
  try {
    localStorage.setItem(PENDING_PROFILE_KEY, JSON.stringify({ ...profileData, email: cleanEmail }))
    const { data, error } = await getSupabaseClient().auth.signUp({
      email: cleanEmail,
      password,
      options: { data: { ...profileData, full_name: `${profileData.firstName} ${profileData.lastName}`.trim() } },
    })
    if (error) throw error
    if (!data.user) throw new Error("Supabase did not return the new user.")

    let userProfile: UserProfile | null = null
    if (data.session) {
      userProfile = await ensureUserProfile(data.user)
      clearPendingProfile()
    }
    return { success: true, user: data.user, userProfile }
  } catch (error) {
    console.error("[auth] Sign up failed:", error)
    return { success: false, error: getFriendlyAuthError(error, "Sign up failed.") }
  }
}

export async function signInWithEmail(email: string, password: string) {
  try {
    const { data, error } = await getSupabaseClient().auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    })
    if (error) throw error
    const userProfile = await ensureUserProfile(data.user)
    return { success: true, user: data.user, userProfile }
  } catch (error) {
    console.error("[auth] Sign in failed:", error)
    return { success: false, error: getFriendlyAuthError(error, "Login failed. Please try again.") }
  }
}

export async function sendPasswordReset(email: string) {
  const { error } = await getSupabaseClient().auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo: `${window.location.origin}/auth/login`,
  })
  if (error) throw error
}

export async function signOutUser() {
  const { error } = await getSupabaseClient().auth.signOut()
  if (error) {
    console.error("[auth] Sign out failed:", error)
    return { success: false, error: error.message }
  }
  return { success: true }
}

export async function updateUserProfile(uid: string, updates: Partial<UserProfile>) {
  try {
    const update = profileUpdateToRow(updates)
    if (Object.keys(update).length === 0) throw new Error("No editable profile details were provided.")
    const { error } = await getSupabaseClient().from("profiles").update(update).eq("id", uid)
    if (error) throw error
    return { success: true }
  } catch (error) {
    console.error("[profile] Update failed:", error)
    return { success: false, error: error instanceof Error ? error.message : "Failed to update profile." }
  }
}

export async function updateUserBalance(_uid: string, _newBalance: number) {
  return { success: false, error: "Balances may only be changed through an approved transaction." }
}

export async function addTransaction(uid: string, transaction: Omit<Transaction, "id" | "userId">) {
  try {
    const row = {
      user_id: uid,
      type: transaction.type,
      amount: transaction.amount,
      currency: transaction.currency,
      status: transaction.status,
      timestamp: transaction.timestamp || new Date().toISOString(),
      description: transaction.description,
      receipt_url: transaction.receiptUrl,
      wallet_address: transaction.walletAddress,
      proof_screenshot: transaction.proofScreenshot,
    }
    const { data, error } = await getSupabaseClient().from("transactions").insert(row).select().single()
    if (error) throw error
    return { success: true, transaction: transactionFromRow(data) }
  } catch (error) {
    console.error("[transactions] Insert failed:", error)
    return { success: false, error: error instanceof Error ? error.message : "Failed to save transaction." }
  }
}

function transactionFromRow(row: Record<string, any>): Transaction {
  return {
    id: row.id,
    userId: row.user_id,
    type: row.type,
    amount: Number(row.amount),
    currency: row.currency,
    status: row.status,
    timestamp: row.timestamp,
    description: row.description || "",
    receiptUrl: row.receipt_url || undefined,
    walletAddress: row.wallet_address || undefined,
    proofScreenshot: row.proof_screenshot || undefined,
  }
}

export async function getUserTransactions(uid: string): Promise<Transaction[]> {
  const { data, error } = await getSupabaseClient().from("transactions").select("*").eq("user_id", uid).order("timestamp", { ascending: false })
  if (error) throw error
  return data.map(transactionFromRow)
}

export function listenToUserTransactions(uid: string, callback: (transactions: Transaction[]) => void) {
  const supabase = getSupabaseClient()
  const channel = supabase
    .channel(`transactions:${uid}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "transactions", filter: `user_id=eq.${uid}` }, async () => {
      try {
        callback(await getUserTransactions(uid))
      } catch (error) {
        console.error("[transactions] Realtime refresh failed:", error)
      }
    })
    .subscribe((status) => {
      if (status === "SUBSCRIBED") {
        getUserTransactions(uid).then(callback).catch((error) => console.error("[transactions] Initial load failed:", error))
      }
    })
  return () => { void supabase.removeChannel(channel) }
}

export async function executeTrade(type: "buy" | "sell", amount: number, currency: string, description: string) {
  const { data, error } = await getSupabaseClient().rpc("execute_trade", {
    p_type: type,
    p_amount: amount,
    p_currency: currency,
    p_description: description,
  })
  if (error) throw error
  return data as { balance: number; transaction_id: string }
}

export async function addKYCDocument(uid: string, file: File) {
  try {
    const supabase = getSupabaseClient()
    const { data: authData } = await supabase.auth.getUser()
    if (authData.user?.id !== uid) throw new Error("You can only upload documents to your own account.")
    const path = `${uid}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`
    const { error: uploadError } = await supabase.storage.from("kyc-documents").upload(path, file, {
      contentType: file.type,
      upsert: false,
    })
    if (uploadError) throw uploadError

    const profile = await getUserProfile(uid)
    if (!profile) throw new Error("User profile not found.")
    const { error } = await supabase.from("kyc_documents").insert({
      user_id: uid,
      username: profile.displayName || profile.username || profile.email,
      document_path: path,
      uploaded_at: Date.now(),
      status: "pending",
    })
    if (error) {
      await supabase.storage.from("kyc-documents").remove([path])
      throw error
    }
    return { success: true }
  } catch (error) {
    console.error("[kyc] Upload failed:", error)
    return { success: false, error: error instanceof Error ? error.message : "Failed to upload document." }
  }
}

export interface Activity {
  id?: string
  userId: string
  username: string
  type: string
  description: string
  amount?: number
  previousValue?: number | string
  newValue?: number | string
  timestamp: string
}

export async function logUserActivity(
  uid: string,
  activity: Omit<Activity, "id" | "userId" | "timestamp" | "username">,
) {
  try {
    const profile = await getUserProfile(uid)
    if (!profile) return { success: false, error: "User not found." }
    const { error } = await getSupabaseClient().from("activities").insert({
      user_id: uid,
      username: profile.displayName || profile.username || profile.email,
      type: activity.type,
      description: activity.description,
      amount: activity.amount,
      previous_value: activity.previousValue,
      new_value: activity.newValue,
    })
    if (error) throw error
    return { success: true }
  } catch (error) {
    console.error("[activity] Insert failed:", error)
    return { success: false, error: error instanceof Error ? error.message : "Failed to log activity." }
  }
}

export function listenToUserActivities(uid: string, callback: (activities: Activity[]) => void) {
  const supabase = getSupabaseClient()
  const load = async () => {
    const { data, error } = await supabase.from("activities").select("*").eq("user_id", uid).order("created_at", { ascending: false }).limit(100)
    if (error) throw error
    callback(data.map((row) => ({
      id: row.id,
      userId: row.user_id,
      username: row.username,
      type: row.type,
      description: row.description,
      amount: row.amount,
      previousValue: row.previous_value,
      newValue: row.new_value,
      timestamp: row.created_at,
    })))
  }
  const channel = supabase.channel(`activities:${uid}`).on(
    "postgres_changes",
    { event: "*", schema: "public", table: "activities", filter: `user_id=eq.${uid}` },
    () => { void load().catch((error) => console.error("[activity] Realtime refresh failed:", error)) },
  ).subscribe((status) => {
    if (status === "SUBSCRIBED") void load().catch((error) => console.error("[activity] Initial load failed:", error))
  })
  return () => { void supabase.removeChannel(channel) }
}

export async function updateUserBalances(uid: string, balance?: number, profitBalance?: number) {
  try {
    const { data: { session }, error: sessionError } = await getSupabaseClient().auth.getSession()
    if (sessionError) throw sessionError
    if (!session) throw new Error("You are not signed in.")
    const response = await fetch("/api/admin/balances", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ uid, balance, profitBalance }),
    })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error || "Failed to update balances.")
    return { success: true }
  } catch (error) {
    console.error("[admin] Balance update failed:", error)
    return { success: false, error: error instanceof Error ? error.message : "Failed to update balances." }
  }
}
