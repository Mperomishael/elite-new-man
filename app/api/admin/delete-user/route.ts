import { NextResponse } from "next/server"
import { AdminNotConfiguredError, getAdminAuth, getAdminDb } from "@/lib/firebase-admin"
import { isAdminEmail } from "@/lib/admin-emails"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Collections holding a user's personal data, keyed by a `userId` field.
// depositRequests / withdrawalRequests are deliberately NOT deleted: they are financial records
// the business may need for audit and reconciliation.
const PERSONAL_COLLECTIONS = ["kycDocuments", "activities", "supportMessages"]

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status })
}

export async function POST(request: Request) {
  try {
    // 1) Verify the caller is a signed-in, verified admin.
    const header = request.headers.get("authorization") || ""
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : ""
    if (!token) return json({ success: false, error: "Not signed in." }, 401)

    const adminAuth = getAdminAuth()
    let caller
    try {
      caller = await adminAuth.verifyIdToken(token)
    } catch {
      return json({ success: false, error: "Your session expired. Please sign in again." }, 401)
    }

    if (!caller.email || caller.email_verified !== true || !isAdminEmail(caller.email)) {
      return json({ success: false, error: "You are not authorised to delete accounts." }, 403)
    }

    // 2) Validate the request.
    const body = await request.json().catch(() => null)
    const uid = typeof body?.uid === "string" ? body.uid.trim() : ""
    if (!uid || uid.length > 128) return json({ success: false, error: "Missing user id." }, 400)
    if (uid === caller.uid) return json({ success: false, error: "You cannot delete your own admin account." }, 400)

    // 3) Never delete another admin.
    let targetEmail: string | undefined
    try {
      targetEmail = (await adminAuth.getUser(uid)).email
    } catch (error: any) {
      if (error?.code !== "auth/user-not-found") throw error
      // No login record - still clean up leftover Firestore data below.
    }
    if (isAdminEmail(targetEmail)) {
      return json({ success: false, error: "Admin accounts cannot be deleted from here." }, 400)
    }

    // 4) Remove the login first so the person can no longer sign in, then their data.
    try {
      await adminAuth.deleteUser(uid)
    } catch (error: any) {
      if (error?.code !== "auth/user-not-found") throw error
    }

    const db = getAdminDb()
    // Profile + all subcollections (transactions, ...)
    await db.recursiveDelete(db.doc(`users/${uid}`))

    const writer = db.bulkWriter()
    for (const name of PERSONAL_COLLECTIONS) {
      const snap = await db.collection(name).where("userId", "==", uid).get()
      snap.forEach((d) => writer.delete(d.ref))
    }
    await writer.close()

    return json({ success: true })
  } catch (error: any) {
    if (error instanceof AdminNotConfiguredError) {
      return json({ success: false, code: "admin-not-configured", error: error.message }, 500)
    }
    console.error("[admin/delete-user] error:", error)
    return json({ success: false, error: error?.message || "Failed to delete the account." }, 500)
  }
}
