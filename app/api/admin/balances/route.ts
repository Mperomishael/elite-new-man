import { NextResponse } from "next/server"
import { getSupabaseAdmin, SupabaseAdminNotConfiguredError, verifyAdminRequest } from "@/lib/supabase-server"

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
    const updates: Record<string, number> = {}
    if (typeof body?.balance === "number") updates.balance = body.balance
    if (typeof body?.profitBalance === "number") updates.profit_balance = body.profitBalance
    if (!uid || Object.keys(updates).length === 0 || Object.values(updates).some((amount) => !Number.isFinite(amount) || amount < 0)) {
      return NextResponse.json({ success: false, error: "Provide a user id and valid non-negative balance values." }, { status: 400 })
    }

    const { error } = await getSupabaseAdmin().from("profiles").update(updates).eq("id", uid)
    if (error) throw error
    return NextResponse.json({ success: true })
  } catch (error) {
    if (error instanceof SupabaseAdminNotConfiguredError) {
      return NextResponse.json({ success: false, code: "supabase-admin-not-configured", error: error.message }, { status: 500 })
    }
    console.error("[admin/balances] Failed:", error)
    return NextResponse.json({ success: false, error: "Failed to update balances." }, { status: 500 })
  }
}
