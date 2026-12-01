"use client"

import { useState, useEffect } from "react"
import { getSupabaseClient } from "@/lib/supabase"
import { reviewKYCDocument } from "@/lib/admin-service"
import { FileText, Download, Eye } from "lucide-react"

interface KYCDocumentsProps {
  userId?: string
}

interface KYCDocument {
  id?: string
  userId: string
  username: string
  documentUrl: string
  documentPath: string
  uploadedAt: number
  status: "pending" | "approved" | "rejected"
}

export function KYCDocuments({ userId }: KYCDocumentsProps) {
  const [documents, setDocuments] = useState<KYCDocument[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedDoc, setSelectedDoc] = useState<KYCDocument | null>(null)

  useEffect(() => {
    const supabase = getSupabaseClient()
    let active = true
    const load = async () => {
      let request = supabase.from("kyc_documents").select("*").order("uploaded_at", { ascending: false })
      if (userId) request = request.eq("user_id", userId)
      const { data, error } = await request
      if (error) throw error
      const docs = await Promise.all(data.map(async (row) => {
        const { data: signed, error: signedError } = await supabase.storage.from("kyc-documents").createSignedUrl(row.document_path, 3600)
        if (signedError) throw signedError
        return {
          id: row.id,
          userId: row.user_id,
          username: row.username,
          documentPath: row.document_path,
          documentUrl: signed.signedUrl,
          uploadedAt: row.uploaded_at,
          status: row.status,
        } as KYCDocument
      }))
      if (active) {
        setDocuments(docs)
        setLoading(false)
      }
    }
    void load().catch((error) => {
      console.error("[kyc] Document load failed:", error)
      if (active) setLoading(false)
    })
    const channel = supabase.channel("admin-kyc-documents").on(
      "postgres_changes",
      { event: "*", schema: "public", table: "kyc_documents" },
      () => { void load().catch((error) => console.error("[kyc] Realtime refresh failed:", error)) },
    ).subscribe()
    return () => {
      active = false
      void supabase.removeChannel(channel)
    }
  }, [userId])

  const loadDocuments = async () => {
    // kept for compatibility but no longer required
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="w-12 h-12 border-4 lime-400 border-t-transparent rounded-full animate-pulse"></div>
      </div>
    )
  }

  if (selectedDoc) {
    const handleReview = async (status: "approved" | "rejected") => {
      try {
        await reviewKYCDocument(selectedDoc.id || "", status, "admin")
        setSelectedDoc({ ...selectedDoc, status })
      } catch (error) {
        console.error("[v0] Review KYC doc error:", error)
      }
    }

    return (
      <div className="space-y-4">
        <button
          onClick={() => setSelectedDoc(null)}
          className="text-amber-500 hover:text-amber-400 text-sm font-medium"
        >
          ← Back to Documents
        </button>

        <div className="bg-slate-900 rounded-lg border border-slate-800 p-6">
          <div className="mb-4">
            <p className="text-sm text-slate-400">User</p>
            <p className="text-lg font-semibold text-white">{selectedDoc.username}</p>
          </div>

          <div className="mb-4">
            <p className="text-sm text-slate-400">Uploaded</p>
            <p className="text-white">{new Date(selectedDoc.uploadedAt).toLocaleString()}</p>
          </div>

          <div className="mb-6">
            <p className="text-sm text-slate-400 mb-3">Document Preview</p>
            {selectedDoc.documentUrl.startsWith("data:image") ? (
              <img
                src={selectedDoc.documentUrl || "/placeholder.svg"}
                alt="KYC Document"
                className="max-w-full h-auto rounded-lg border border-slate-700"
              />
            ) : (
              <div className="bg-slate-800 rounded-lg p-8 text-center">
                <FileText className="w-12 h-12 text-slate-400 mx-auto mb-2" />
                <p className="text-slate-400">PDF Document</p>
              </div>
            )}
          </div>

          <div className="flex gap-2">
            <a
              href={selectedDoc.documentUrl}
              download
              className="flex-1 flex items-center justify-center gap-2 bg-emerald-500 hover:bg-emerald-600 text-white font-medium py-2 rounded-lg"
            >
              <Download className="w-4 h-4" />
              Download
            </a>
            <button
              onClick={() => handleReview("approved")}
              className="flex-1 bg-emerald-500 hover:bg-emerald-600 text-white font-medium py-2 rounded-lg"
            >
              Approve
            </button>
            <button
              onClick={() => handleReview("rejected")}
              className="flex-1 bg-red-500 hover:bg-red-600 text-white font-medium py-2 rounded-lg"
            >
              Reject
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-white mb-2">KYC Documents</h2>
        <p className="text-slate-400">View and manage user KYC documents</p>
      </div>

      {documents.length === 0 ? (
        <div className="bg-slate-900 rounded-lg border border-slate-800 p-8 text-center">
          <FileText className="w-12 h-12 text-slate-400 mx-auto mb-3" />
          <p className="text-slate-400">No KYC documents found</p>
        </div>
      ) : (
        <div className="grid gap-4">
          {documents.map((doc, index) => (
            <div
              key={index}
              className="bg-slate-900 rounded-lg border border-slate-800 p-4 space-y-3"
            >
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <p className="text-white font-medium text-lg">{doc.username}</p>
                  <p className="text-sm text-slate-400">Submitted: {new Date(doc.uploadedAt).toLocaleString()}</p>
                  <p className="text-xs text-slate-500 mt-1">Document ID: {doc.id?.slice(0, 20)}...</p>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 ${
                      doc.status === "approved"
                        ? "bg-emerald-500/20 text-emerald-400"
                        : doc.status === "rejected"
                          ? "bg-red-500/20 text-red-400"
                          : "bg-yellow-500/20 text-yellow-400"
                    }`}
                  >
                    {doc.status === "approved" ? "✓" : doc.status === "rejected" ? "✕" : "⏳"}
                    {doc.status.charAt(0).toUpperCase() + doc.status.slice(1)}
                  </span>
                </div>
              </div>

              <button
                onClick={() => setSelectedDoc(doc)}
                className="w-full flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 text-white font-medium py-2.5 rounded-lg transition-colors"
              >
                <Eye className="w-4 h-4" />
                Review Document
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
