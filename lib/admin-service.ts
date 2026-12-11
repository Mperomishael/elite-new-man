import { getSupabaseClient } from "./supabase"
import { ADMIN_EMAILS, hasGoogleProvider, isAdminEmail } from "./admin-emails"
import type { Transaction } from "./auth-service"
export type { Transaction }

export interface BankDetails {
  bankName: string
  accountHolderName: string
  accountNumber: string
  routingNumber?: string
  swiftCode?: string
  iban?: string
  country: string
}

export interface WithdrawalRequest {
  id: string
  userId: string
  username: string
  amount: number
  crypto: string
  walletAddress: string
  status: "pending" | "approved" | "rejected" | "completed"
  requestedAt: string
  processedAt?: string
  processedBy?: string
}

export interface DepositRequest {
  id: string
  transactionId: string
  userId: string
  username: string
  amount: number
  currency: "BTC" | "USDT" | "XRP" | "ETH" | "BANK"
  proofScreenshot: string
  status: "pending" | "completed" | "rejected"
  requestedAt: string
  processedAt?: string
  processedBy?: string
}

export interface AdminWalletSettings {
  btcAddress: string
  btcTag: string
  usdtAddress: string
  usdtTag: string
  xrpAddress: string
  xrpTag: string
  ethAddress: string
  ethTag: string
  bankDetails?: BankDetails
  whatsappNumber?: string
  supportPhone?: string
  lastUpdated: string
  updatedBy: string
}

export { ADMIN_EMAILS }

export async function isAdminByEmail(email: string, appMetadata?: Record<string, unknown>): Promise<boolean> {
  return isAdminEmail(email) && hasGoogleProvider(appMetadata)
}

export async function deleteUserAccount(uid: string): Promise<{ success: boolean; error?: string }> {
  try {
    const { data: { session }, error: sessionError } = await getSupabaseClient().auth.getSession()
    if (sessionError) throw sessionError
    if (!session) return { success: false, error: "You are not signed in." }

    const response = await fetch("/api/admin/delete-user", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ uid }),
    })
    const data = await response.json()
    if (!response.ok || !data.success) return { success: false, error: data.error || `Delete failed (${response.status})` }
    return { success: true }
  } catch (error) {
    console.error("[admin] Delete user failed:", error)
    return { success: false, error: error instanceof Error ? error.message : "Network error while deleting the account." }
  }
}

function walletSettingsFromRow(row: Record<string, any>): AdminWalletSettings {
  return {
    btcAddress: row.btc_address || "",
    btcTag: row.btc_tag || "",
    usdtAddress: row.usdt_address || "",
    usdtTag: row.usdt_tag || "",
    xrpAddress: row.xrp_address || "",
    xrpTag: row.xrp_tag || "",
    ethAddress: row.eth_address || "",
    ethTag: row.eth_tag || "",
    bankDetails: row.bank_details || undefined,
    whatsappNumber: row.whatsapp_number || "",
    supportPhone: row.support_phone || "",
    lastUpdated: row.updated_at || "",
    updatedBy: row.updated_by || "",
  }
}

export async function getAdminWalletSettings(): Promise<AdminWalletSettings | null> {
  const { data, error } = await getSupabaseClient().from("wallet_settings").select("*").eq("id", 1).maybeSingle()
  if (error) throw error
  return data ? walletSettingsFromRow(data) : null
}

export async function updateAdminWalletSettings(
  settings: Omit<AdminWalletSettings, "lastUpdated">,
): Promise<{ success: boolean; error?: string }> {
  try {
    const { error } = await getSupabaseClient().from("wallet_settings").upsert({
      id: 1,
      btc_address: settings.btcAddress,
      btc_tag: settings.btcTag,
      usdt_address: settings.usdtAddress,
      usdt_tag: settings.usdtTag,
      xrp_address: settings.xrpAddress,
      xrp_tag: settings.xrpTag,
      eth_address: settings.ethAddress,
      eth_tag: settings.ethTag,
      bank_details: settings.bankDetails || null,
      whatsapp_number: settings.whatsappNumber || null,
      support_phone: settings.supportPhone || null,
      updated_by: settings.updatedBy,
      updated_at: new Date().toISOString(),
    })
    if (error) throw error
    return { success: true }
  } catch (error) {
    console.error("[admin] Wallet settings update failed:", error)
    return { success: false, error: error instanceof Error ? error.message : "Failed to update wallet settings." }
  }
}

export function listenToAdminWalletSettings(callback: (settings: AdminWalletSettings | null) => void) {
  const supabase = getSupabaseClient()
  let active = true
  const load = async () => {
    const settings = await getAdminWalletSettings()
    if (active) callback(settings)
  }
  void load().catch((error) => console.error("[settings] Initial load failed:", error))
  const channel = supabase.channel("admin-wallet-settings").on(
    "postgres_changes",
    { event: "*", schema: "public", table: "wallet_settings", filter: "id=eq.1" },
    () => { void load().catch((error) => console.error("[settings] Realtime refresh failed:", error)) },
  ).subscribe((status) => {
    if (status === "SUBSCRIBED") void load().catch((error) => console.error("[settings] Initial load failed:", error))
  })
  return () => {
    active = false
    void supabase.removeChannel(channel)
  }
}

export function listenToBankDetails(callback: (details: BankDetails | null) => void) {
  return listenToAdminWalletSettings((settings) => callback(settings?.bankDetails || null))
}

export async function createWithdrawalRequest(
  _userId: string,
  username: string,
  amount: number,
  crypto: string,
  destination: string,
): Promise<{ success: boolean; error?: string; requestId?: string; newBalance?: number }> {
  try {
    const { data, error } = await getSupabaseClient().rpc("create_withdrawal_request", {
      p_username: username,
      p_amount: amount,
      p_crypto: crypto,
      p_destination: destination,
    })
    if (error) throw error
    return { success: true, requestId: data.id, newBalance: Number(data.balance) }
  } catch (error) {
    console.error("[withdrawal] Request failed:", error)
    return { success: false, error: error instanceof Error ? error.message : "Failed to submit withdrawal request." }
  }
}

export async function approveWithdrawal(requestId: string, adminId: string) {
  try {
    const { error } = await getSupabaseClient().rpc("approve_withdrawal", {
      p_request_id: requestId,
      p_admin_id: adminId,
    })
    if (error) throw error
    return { success: true }
  } catch (error) {
    console.error("[withdrawal] Approval failed:", error)
    return { success: false, error: error instanceof Error ? error.message : "Failed to approve withdrawal." }
  }
}

export async function reviewKYCDocument(
  documentId: string,
  status: "approved" | "rejected",
  adminId: string,
  rejectionReason?: string,
) {
  const { error } = await getSupabaseClient().rpc("review_kyc_document", {
    p_document_id: documentId,
    p_status: status,
    p_admin_id: adminId,
    p_rejection_reason: rejectionReason || null,
  })
  if (error) throw error
}

export async function deleteKYCDocument(documentId: string, documentPath: string) {
  const supabase = getSupabaseClient()
  const { error } = await supabase.from("kyc_documents").delete().eq("id", documentId)
  if (error) throw error
  const { error: storageError } = await supabase.storage.from("kyc-documents").remove([documentPath])
  if (storageError) throw storageError
}

export function listenToWithdrawalStatus(userId: string, callback: (withdrawals: WithdrawalRequest[]) => void) {
  const supabase = getSupabaseClient()
  const load = async () => {
    const { data, error } = await supabase.from("withdrawal_requests").select("*").eq("user_id", userId)
    if (error) throw error
    callback(data.map(withdrawalFromRow))
  }
  const channel = supabase.channel(`withdrawals:${userId}`).on(
    "postgres_changes",
    { event: "*", schema: "public", table: "withdrawal_requests", filter: `user_id=eq.${userId}` },
    () => { void load().catch((error) => console.error("[withdrawal] Realtime refresh failed:", error)) },
  ).subscribe((status) => {
    if (status === "SUBSCRIBED") void load().catch((error) => console.error("[withdrawal] Initial load failed:", error))
  })
  return () => { void supabase.removeChannel(channel) }
}

function withdrawalFromRow(row: Record<string, any>): WithdrawalRequest {
  return {
    id: row.id,
    userId: row.user_id,
    username: row.username,
    amount: Number(row.amount),
    crypto: row.crypto,
    walletAddress: row.wallet_address,
    status: row.status,
    requestedAt: row.requested_at,
    processedAt: row.processed_at || undefined,
    processedBy: row.processed_by || undefined,
  }
}

export async function createDepositRequest(
  userId: string,
  username: string,
  amount: number,
  currency: "BTC" | "USDT" | "XRP" | "BANK",
  proofFile: File | null,
): Promise<{ success: boolean; error?: string; requestId?: string; transactionId?: string }> {
  let uploadedPath: string | null = null
  try {
    const supabase = getSupabaseClient()
    const { data: authData, error: authError } = await supabase.auth.getUser()
    if (authError) throw authError
    if (authData.user?.id !== userId) throw new Error("You can only submit a deposit for your own account.")
    if (proofFile) {
      if (proofFile.size > 5 * 1024 * 1024 || !["image/png", "image/jpeg", "application/pdf"].includes(proofFile.type)) {
        throw new Error("Deposit proof must be a PNG, JPG, or PDF file under 5MB.")
      }
      uploadedPath = `${userId}/${crypto.randomUUID()}-${proofFile.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`
      const { error: uploadError } = await supabase.storage.from("deposit-proofs").upload(uploadedPath, proofFile, {
        contentType: proofFile.type,
        upsert: false,
      })
      if (uploadError) throw uploadError
    }
    const { data, error } = await supabase.rpc("create_deposit_request", {
      p_username: username,
      p_amount: amount,
      p_currency: currency,
      p_proof_screenshot: uploadedPath || "",
    })
    if (error) throw error
    return { success: true, requestId: data.id, transactionId: data.transaction_id }
  } catch (error) {
    if (uploadedPath) {
      const { error: cleanupError } = await getSupabaseClient().storage.from("deposit-proofs").remove([uploadedPath])
      if (cleanupError) console.error("[deposit] Failed to remove unlinked proof file:", cleanupError)
    }
    console.error("[deposit] Request failed:", error)
    return { success: false, error: error instanceof Error ? error.message : "Failed to submit deposit request." }
  }
}

export async function approveDeposit(requestId: string, adminId: string, creditAmount?: number) {
  try {
    const { error } = await getSupabaseClient().rpc("approve_deposit", {
      p_request_id: requestId,
      p_admin_id: adminId,
      p_credit_amount: creditAmount ?? null,
    })
    if (error) throw error
    return { success: true }
  } catch (error) {
    console.error("[deposit] Approval failed:", error)
    return { success: false, error: error instanceof Error ? error.message : "Failed to approve deposit." }
  }
}

export async function rejectDeposit(requestId: string, adminId: string) {
  try {
    const { error } = await getSupabaseClient().rpc("reject_deposit", {
      p_request_id: requestId,
      p_admin_id: adminId,
    })
    if (error) throw error
    return { success: true }
  } catch (error) {
    console.error("[deposit] Rejection failed:", error)
    return { success: false, error: error instanceof Error ? error.message : "Failed to reject deposit." }
  }
}

export function listenToDepositRequests(callback: (deposits: DepositRequest[]) => void) {
  const supabase = getSupabaseClient()
  const load = async () => {
    const { data, error } = await supabase.from("deposit_requests").select("*")
    if (error) throw error
    const deposits = await Promise.all(data.map(async (row) => {
      let proofScreenshot = ""
      if (row.proof_screenshot) {
        const { data: signed, error: signedError } = await supabase.storage.from("deposit-proofs").createSignedUrl(row.proof_screenshot, 3600)
        if (signedError) throw signedError
        proofScreenshot = signed.signedUrl
      }
      return {
      id: row.id,
      transactionId: row.transaction_id,
      userId: row.user_id || "",
      username: row.username,
      amount: Number(row.amount),
      currency: row.currency,
      proofScreenshot,
      status: row.status,
      requestedAt: row.requested_at,
      processedAt: row.processed_at || undefined,
      processedBy: row.processed_by || undefined,
      }
    }))
    callback(deposits)
  }
  const channel = supabase.channel("deposit-requests").on(
    "postgres_changes",
    { event: "*", schema: "public", table: "deposit_requests" },
    () => { void load().catch((error) => console.error("[deposit] Realtime refresh failed:", error)) },
  ).subscribe((status) => {
    if (status === "SUBSCRIBED") void load().catch((error) => console.error("[deposit] Initial load failed:", error))
  })
  return () => { void supabase.removeChannel(channel) }
}
