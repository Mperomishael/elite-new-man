// auth-service.ts
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from "firebase/auth"
import {
  doc,
  setDoc,
  getDoc,
  collection,
  query,
  orderBy,
  where,
  getDocs,
  Timestamp,
  onSnapshot,
  type Unsubscribe,
} from "firebase/firestore"
import { auth, db } from "./firebase"

export { auth }

export interface Transaction {
  id: string
  type: "buy" | "sell" | "deposit" | "withdraw" | "transfer"
  amount: number
  currency: string
  status: "pending" | "completed" | "failed" | "rejected"
  timestamp: any // Firestore Timestamp or Date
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
  createdAt: Timestamp
  displayName: string
  onboardingCompleted: boolean
}

/** The fields a person fills in when registering. */
export type NewProfileInput = Pick<
  UserProfile,
  "firstName" | "lastName" | "username" | "email" | "phone" | "currency" | "country"
> & { address?: string }

// -------------------------
// RELIABILITY HELPERS
// (long-distance / weak / filtered networks)
// -------------------------

const PENDING_PROFILE_KEY = "ebm-pending-profile"

/** True for errors caused by the connection (not by wrong input / permissions). */
export function isConnectionError(error: any): boolean {
  const code = String(error?.code || "")
  const msg = String(error?.message || "").toLowerCase()
  return (
    code === "auth/network-request-failed" ||
    code === "auth/timeout" ||
    code === "auth/internal-error" ||
    code === "unavailable" ||
    code === "firestore/unavailable" ||
    code === "deadline-exceeded" ||
    code === "firestore/deadline-exceeded" ||
    code === "cancelled" ||
    msg.includes("client is offline") ||
    msg.includes("network") ||
    msg.includes("failed to fetch")
  )
}

/** Retries an operation a few times, but only when the failure is a connection problem. */
async function withRetry<T>(fn: () => Promise<T>, attempts = 3, baseDelayMs = 900): Promise<T> {
  let lastError: any
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn()
    } catch (error: any) {
      lastError = error
      if (!isConnectionError(error) || i === attempts - 1) throw error
      await new Promise((resolve) => setTimeout(resolve, baseDelayMs * (i + 1)))
    }
  }
  throw lastError
}

/** Turns Firebase error codes into messages a normal person can act on. */
export function getFriendlyAuthError(error: any, fallback = "Something went wrong. Please try again."): string {
  const code = String(error?.code || "")

  if (isConnectionError(error)) {
    return "We couldn't reach the server. Please check your internet connection and try again. If you are using a VPN or a restricted Wi-Fi, switch to mobile data or another network."
  }

  switch (code) {
    case "auth/invalid-credential":
    case "auth/invalid-login-credentials":
    case "auth/user-not-found":
    case "auth/wrong-password":
      return "Incorrect email or password. Please check them and try again."
    case "auth/invalid-email":
      return "Invalid email address."
    case "auth/user-disabled":
      return "This account has been disabled. Please contact support."
    case "auth/too-many-requests":
      return "Too many attempts. Please wait a few minutes, or use 'Forgot password' to reset it."
    case "auth/email-already-in-use":
      return "This email is already registered. Please sign in."
    case "auth/weak-password":
      return "Password too weak. Use at least 6 characters."
    case "auth/operation-not-allowed":
      return "Email sign-in is currently unavailable. Please contact support."
    case "auth/requires-recent-login":
      return "Please sign in again and retry."
    case "permission-denied":
    case "firestore/permission-denied":
      return "Database permission error. Please contact support."
    default:
      return fallback
  }
}

function savePendingProfile(input: NewProfileInput) {
  try {
    localStorage.setItem(PENDING_PROFILE_KEY, JSON.stringify({ ...input, email: input.email.toLowerCase() }))
  } catch {
    /* storage unavailable (private mode / in-app browser) - safe to ignore */
  }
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
  try {
    localStorage.removeItem(PENDING_PROFILE_KEY)
  } catch {
    /* ignore */
  }
}

// -------------------------
// USER PROFILE
// -------------------------

export async function createUserProfile(user: User, profileData: NewProfileInput) {
  // Regular users always start with 0 balance
  const userProfile: UserProfile = {
    uid: user.uid,
    ...profileData,
    balance: 0,
    profitBalance: 0,
    kycDocuments: [],
    kycStatus: "not-started",
    createdAt: Timestamp.now(),
    displayName: `${profileData.firstName} ${profileData.lastName}`.trim(),
    onboardingCompleted: false,
  }

  await withRetry(() => setDoc(doc(db, "users", user.uid), userProfile))
  return userProfile
}

/**
 * Reads a profile. Returns null ONLY when the document truly does not exist.
 * Connection problems are retried and then thrown, so callers can tell
 * "no profile" apart from "couldn't reach the server".
 */
export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const snap = await withRetry(() => getDoc(doc(db, "users", uid)))
  return snap.exists() ? (snap.data() as UserProfile) : null
}

/**
 * Returns the user's profile, creating it if the account exists in Firebase Auth but its profile
 * was never written (this happens when a sign-up is interrupted by a bad connection).
 * It never overwrites an existing profile: it only creates one after a successful read that
 * confirmed the document does not exist.
 */
export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const existing = await getUserProfile(user.uid)
  if (existing) return existing

  const pending = readPendingProfile(user.email)
  const nameParts = (user.displayName || "").trim().split(/\s+/).filter(Boolean)
  const emailName = user.email?.split("@")[0] || ""

  const created = await createUserProfile(user, {
    firstName: pending?.firstName ?? nameParts[0] ?? emailName ?? "User",
    lastName: pending?.lastName ?? nameParts.slice(1).join(" "),
    username: pending?.username ?? (emailName || user.uid.slice(0, 8)),
    email: user.email || pending?.email || "",
    phone: pending?.phone ?? user.phoneNumber ?? "",
    currency: pending?.currency ?? "USD - US Dollar",
    country: pending?.country ?? "",
  })
  clearPendingProfile()
  return created
}

// -------------------------
// AUTHENTICATION
// -------------------------

export async function signUpWithEmail(
  email: string,
  password: string,
  profileData: Omit<NewProfileInput, "email">,
) {
  const cleanEmail = email.trim().toLowerCase()

  try {
    let user: User

    try {
      const cred = await withRetry(() => createUserWithEmailAndPassword(auth, cleanEmail, password))
      user = cred.user
    } catch (error: any) {
      if (error?.code !== "auth/email-already-in-use") throw error

      // The email exists. If an earlier attempt created the login but the profile write failed
      // (weak connection), finish the job. If it is a complete account, tell them to sign in.
      let existingUser: User
      try {
        existingUser = (await withRetry(() => signInWithEmailAndPassword(auth, cleanEmail, password))).user
      } catch {
        throw error // different password -> genuinely someone else's account
      }
      const existingProfile = await getUserProfile(existingUser.uid)
      if (existingProfile) {
        await signOut(auth).catch(() => {})
        return { success: false, error: "This email is already registered. Please sign in." }
      }
      user = existingUser
    }

    // Display name is cosmetic - never let it fail the sign-up.
    updateProfile(user, { displayName: `${profileData.firstName} ${profileData.lastName}`.trim() }).catch(() => {})

    // Keep the form data until the profile is safely stored, so it can be recovered at next login.
    const input: NewProfileInput = { ...profileData, email: cleanEmail }
    savePendingProfile(input)

    let userProfile: UserProfile
    try {
      userProfile = await createUserProfile(user, input)
    } catch (profileError: any) {
      console.error("[auth] Profile write failed after account creation:", profileError?.code, profileError?.message)
      return {
        success: false,
        error: isConnectionError(profileError)
          ? "Your account was created but the connection dropped before setup finished. Please log in with your email and password to complete it."
          : getFriendlyAuthError(profileError, "Account created but profile setup failed. Please log in to complete it."),
      }
    }

    clearPendingProfile()
    return { success: true, user, userProfile }
  } catch (error: any) {
    console.error("[auth] Sign up error code:", error?.code)
    console.error("[auth] Sign up error message:", error?.message)
    return { success: false, error: getFriendlyAuthError(error, error?.message || "Sign up failed") }
  }
}

export async function signInWithEmail(email: string, password: string) {
  try {
    const cred = await withRetry(() => signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password))
    const user = cred.user

    // Creates the profile if a previous sign-up was interrupted; never overwrites an existing one.
    const profile = await ensureUserProfile(user)

    return { success: true, user, userProfile: profile }
  } catch (error: any) {
    console.error("[auth] Sign in error:", error?.code, error?.message)
    return { success: false, error: getFriendlyAuthError(error, "Login failed. Please try again.") }
  }
}

export async function signOutUser() {
  try {
    await signOut(auth)
    return { success: true }
  } catch (error: any) {
    console.error("[v0] Sign out error:", error)
    return { success: false, error: error.message }
  }
}

// -------------------------
// BALANCE & TRANSACTIONS
// -------------------------

export async function updateUserBalance(uid: string, newBalance: number) {
  try {
    await setDoc(doc(db, "users", uid), { balance: newBalance }, { merge: true })
    return { success: true }
  } catch (error: any) {
    console.error("[v0] Update balance error:", error)
    return { success: false, error: error.message }
  }
}

export async function addTransaction(uid: string, transaction: Omit<Transaction, "id">) {
  try {
    const transactionId = `TXN-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
    const txnData: Transaction = { id: transactionId, ...transaction }
    await setDoc(doc(db, "users", uid, "transactions", transactionId), txnData)
    return { success: true, transaction: txnData }
  } catch (error: any) {
    console.error("[v0] Add transaction error:", error)
    return { success: false, error: error.message }
  }
}

export async function getUserTransactions(uid: string): Promise<Transaction[]> {
  try {
    const txnRef = collection(db, "users", uid, "transactions")
    const q = query(txnRef, orderBy("timestamp", "desc"))
    const snap = await getDocs(q)
    return snap.docs.map((d) => d.data() as Transaction)
  } catch (error) {
    console.error("[v0] Get transactions error:", error)
    return []
  }
}

// Real-time listener for user transactions
export function listenToUserTransactions(uid: string, callback: (transactions: Transaction[]) => void): Unsubscribe {
  const txnRef = collection(db, "users", uid, "transactions")
  const q = query(txnRef, orderBy("timestamp", "desc"))
  return onSnapshot(
    q,
    (snap) => {
      try {
        const transactions = snap.docs.map((d) => d.data() as Transaction)
        callback(transactions)
      } catch (error) {
        console.error("[v0] Error processing transactions:", error)
        callback([])
      }
    },
    (error) => {
      console.error("[v0] Transaction listener error:", error)
      callback([])
    }
  )
}

// -------------------------
// PROFILE UPDATES
// -------------------------

export async function updateUserProfile(uid: string, updates: Partial<UserProfile>) {
  try {
    await setDoc(doc(db, "users", uid), updates, { merge: true })
    return { success: true }
  } catch (error: any) {
    console.error("[v0] Update profile error:", error)
    return { success: false, error: error.message }
  }
}

// Add KYC documents
export async function addKYCDocument(uid: string, documentUrl: string) {
  try {
    const profile = await getUserProfile(uid)
    if (!profile) return { success: false, error: "User not found" }

    const updatedDocs = [...(profile.kycDocuments || []), documentUrl]
    await setDoc(doc(db, "users", uid), { kycDocuments: updatedDocs }, { merge: true })

    // Also create a record in the kycDocuments collection for admin review
    const kycId = `KYC-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
    await setDoc(doc(db, "kycDocuments", kycId), {
      id: kycId,
      userId: uid,
      username: profile.displayName || profile.username || profile.email,
      documentUrl,
      uploadedAt: Timestamp.now().toMillis(),
      status: "pending",
    })

    return { success: true }
  } catch (error: any) {
    console.error("[v0] Add KYC document error:", error)
    return { success: false, error: error.message }
  }
}

// Update both main and profit balances
export async function updateUserBalances(uid: string, mainBalance?: number, profitBalance?: number) {
  try {
    const updateData: any = {}
    if (mainBalance !== undefined) updateData.balance = mainBalance
    if (profitBalance !== undefined) updateData.profitBalance = profitBalance
    await setDoc(doc(db, "users", uid), updateData, { merge: true })
    return { success: true }
  } catch (error: any) {
    console.error("[v0] Update balances error:", error)
    return { success: false, error: error.message }
  }
}
// -------------------------
// ACTIVITY LOGGING
// -------------------------

export interface Activity {
  id?: string
  userId: string
  username: string
  type:
    | "login"
    | "logout"
    | "deposit"
    | "deposit_approved"
    | "withdraw"
    | "withdrawal_approved"
    | "trade"
    | "kyc_submission"
    | "kyc_approved"
    | "balance_change"
    | "profile_update"
  description: string
  amount?: number
  previousValue?: number | string
  newValue?: number | string
  timestamp: Timestamp
}

// Log user activity
export async function logUserActivity(uid: string, activity: Omit<Activity, "id" | "userId" | "timestamp" | "username">) {
  try {
    const profile = await getUserProfile(uid)
    if (!profile) return { success: false, error: "User not found" }

    const activityId = `ACT-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
    await setDoc(doc(db, "activities", activityId), {
      id: activityId,
      userId: uid,
      username: profile.displayName || profile.username || profile.email,
      ...activity,
      timestamp: Timestamp.now(),
    })

    return { success: true }
  } catch (error: any) {
    console.error("[v0] Log activity error:", error)
    return { success: false, error: error.message }
  }
}

// Listen to user activities in real-time
export function listenToUserActivities(uid: string, callback: (activities: Activity[]) => void): Unsubscribe {
  const q = query(collection(db, "activities"), where("userId", "==", uid), orderBy("timestamp", "desc"))
  return onSnapshot(q, (snap) => {
    const activities = snap.docs.map((d) => d.data() as Activity)
    callback(activities)
  })
}
