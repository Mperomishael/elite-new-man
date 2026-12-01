import { NextResponse } from "next/server"
import { getSupabaseAdmin, SupabaseAdminNotConfiguredError, verifyAdminRequest } from "@/lib/supabase-server"
import { isAdminEmail } from "@/lib/admin-emails"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(request: Request) {
  try {
    const authorization = await verifyAdminRequest(request)
    if ("error" in authorization) {
      return NextResponse.json({ success: false, error: authorization.error }, { status: authorization.status })
    }

    const body = await request.json().catch(() => null)
    const uid = typeof body?.uid === "string" ? body.uid.trim() : ""
    if (!uid || uid.length > 128) {
      return NextResponse.json({ success: false, error: "Missing user id." }, { status: 400 })
    }
    if (uid === authorization.user.id) {
      return NextResponse.json({ success: false, error: "You cannot delete your own admin account." }, { status: 400 })
    }

    const supabase = getSupabaseAdmin()
    const { data, error: lookupError } = await supabase.auth.admin.getUserById(uid)
    if (lookupError || !data.user) {
      return NextResponse.json({ success: false, error: "User account not found." }, { status: 404 })
    }
    if (isAdminEmail(data.user.email)) {
      return NextResponse.json({ success: false, error: "Admin accounts cannot be deleted from here." }, { status: 400 })
    }

    for (const bucket of ["kyc-documents", "deposit-proofs"]) {
      while (true) {
        const { data: files, error: listError } = await supabase.storage.from(bucket).list(uid, { limit: 100 })
        if (listError) throw listError
        if (files.length === 0) break
        const { error: deleteFilesError } = await supabase.storage.from(bucket).remove(files.map((file) => `${uid}/${file.name}`))
        if (deleteFilesError) throw deleteFilesError
      }
    }

    const { error } = await supabase.auth.admin.deleteUser(uid)
    if (error) throw error
    return NextResponse.json({ success: true })
  } catch (error) {
    if (error instanceof SupabaseAdminNotConfiguredError) {
      return NextResponse.json({ success: false, code: "supabase-admin-not-configured", error: error.message }, { status: 500 })
    }
    console.error("[admin/delete-user] Failed:", error)
    return NextResponse.json({ success: false, error: "Failed to delete the account." }, { status: 500 })
  }
}
