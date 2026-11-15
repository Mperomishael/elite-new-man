"use client"

import { useState, useEffect } from "react"
import { collection, getDocs } from "firebase/firestore"
import { db } from "@/lib/firebase"
import { updateUserBalances, updateUserProfile } from "@/lib/auth-service"
import { deleteUserAccount } from "@/lib/admin-service"
import { isAdminEmail } from "@/lib/admin-emails"
import type { UserProfile } from "@/lib/auth-service"

export function UsersManagement() {
  const [users, setUsers] = useState<UserProfile[]>([])
  const [loading, setLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState("")
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null)
  const [editForm, setEditForm] = useState<Partial<UserProfile>>({})
  const [balanceAdjustment, setBalanceAdjustment] = useState({ amount: 0, type: "add" as "add" | "deduct" })
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<UserProfile | null>(null)
  const [deleteConfirmText, setDeleteConfirmText] = useState("")
  const [isDeleting, setIsDeleting] = useState(false)

  useEffect(() => {
    loadUsers()
  }, [])

  const openDelete = (user: UserProfile) => {
    setError(null)
    setSuccess(null)
    setDeleteConfirmText("")
    setDeleteTarget(user)
  }

  const handleDeleteUser = async () => {
    if (!deleteTarget) return
    setIsDeleting(true)
    setError(null)
    setSuccess(null)

    const result = await deleteUserAccount(deleteTarget.uid)
    if (result.success) {
      setUsers((prev) => prev.filter((u) => u.uid !== deleteTarget.uid))
      setSuccess(`Account for ${deleteTarget.email || deleteTarget.username} was permanently deleted.`)
      setDeleteTarget(null)
    } else {
      setError(result.error || "Failed to delete account")
      setDeleteTarget(null)
    }
    setIsDeleting(false)
  }

  const loadUsers = async () => {
    try {
      setError(null)
      const usersSnapshot = await getDocs(collection(db, "users"))
      const usersData: UserProfile[] = []
      usersSnapshot.forEach((doc) => {
        const data = doc.data()
        if (data && data.uid) {
          usersData.push({
            uid: data.uid || "",
            firstName: data.firstName || "",
            lastName: data.lastName || "",
            username: data.username || "",
            email: data.email || "",
            phone: data.phone || "",
            currency: data.currency || "USD",
            country: data.country || "",
            balance: data.balance || 0,
            profitBalance: data.profitBalance || 0,
            kycDocuments: data.kycDocuments || [],
            kycStatus: data.kycStatus || "pending",
            createdAt: data.createdAt || "",
            displayName: data.displayName || "",
          } as UserProfile)
        }
      })
      setUsers(usersData)
    } catch (err: any) {
      console.error("[v0] Load users error:", err)
      setError(err.message || "Failed to load users")
    } finally {
      setLoading(false)
    }
  }

  const handleEditUser = (user: UserProfile) => {
    setEditingUser(user)
    setEditForm(user)
    setBalanceAdjustment({ amount: 0, type: "add" })
  }

  const handleSaveUser = async () => {
    if (!editingUser) return

    try {
      setError(null)
      const result = await updateUserProfile(editingUser.uid, editForm)
      if (result.success) {
        setUsers(users.map((u) => (u.uid === editingUser.uid ? { ...u, ...editForm } : u)))
        setEditingUser(null)
      } else {
        setError(result.error || "Failed to save user")
      }
    } catch (err: any) {
      setError(err.message || "Failed to save user")
    }
  }

  const handleAdjustBalance = async (userId: string, balanceType: "main" | "profit") => {
    const user = users.find((u) => u.uid === userId)
    if (!user || balanceAdjustment.amount <= 0) {
      setError("Invalid amount or user not found")
      return
    }

    try {
      setError(null)
      let newMainBalance = user.balance
      let newProfitBalance = user.profitBalance

      if (balanceType === "main") {
        newMainBalance =
          balanceAdjustment.type === "add"
            ? user.balance + balanceAdjustment.amount
            : Math.max(0, user.balance - balanceAdjustment.amount)
      } else {
        newProfitBalance =
          balanceAdjustment.type === "add"
            ? user.profitBalance + balanceAdjustment.amount
            : Math.max(0, user.profitBalance - balanceAdjustment.amount)
      }

      const result = await updateUserBalances(userId, newMainBalance, newProfitBalance)
      if (result.success) {
        setUsers(
          users.map((u) => (u.uid === userId ? { ...u, balance: newMainBalance, profitBalance: newProfitBalance } : u)),
        )
        setBalanceAdjustment({ amount: 0, type: "add" })
      } else {
        setError(result.error || "Failed to adjust balance")
      }
    } catch (err: any) {
      setError(err.message || "Failed to adjust balance")
    }
  }

  const filteredUsers = users.filter(
    (user) =>
      user.username?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      false ||
      user.email?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      false ||
      user.firstName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      false ||
      user.lastName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      false,
  )

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="w-12 h-12 border-4 lime-400 border-t-transparent rounded-full animate-pulse"></div>
      </div>
    )
  }

  if (editingUser) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <h2 className="text-2xl font-bold text-white">Edit User</h2>
          <button onClick={() => setEditingUser(null)} className="text-slate-400 hover:text-white">
            ✕
          </button>
        </div>

        {error && <div className="bg-red-500/20 border border-red-500 text-red-400 px-4 py-3 rounded-lg">{error}</div>}

        <div className="bg-slate-900 rounded-lg border border-slate-800 p-6 space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-sm text-slate-400 mb-2 block">First Name</label>
              <input
                type="text"
                value={editForm.firstName || ""}
                onChange={(e) => setEditForm({ ...editForm, firstName: e.target.value })}
                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-4 py-2 text-white"
              />
            </div>
            <div>
              <label className="text-sm text-slate-400 mb-2 block">Last Name</label>
              <input
                type="text"
                value={editForm.lastName || ""}
                onChange={(e) => setEditForm({ ...editForm, lastName: e.target.value })}
                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-4 py-2 text-white"
              />
            </div>
          </div>

          <div>
            <label className="text-sm text-slate-400 mb-2 block">Email</label>
            <div className="w-full bg-slate-800 border border-slate-700 rounded-lg px-4 py-2 text-slate-300">
              {editForm.email}
            </div>
          </div>

          <div>
            <label className="text-sm text-slate-400 mb-2 block">Main Balance</label>
            <div className="space-y-2">
              <input
                type="number"
                value={editForm.balance || 0}
                onChange={(e) => setEditForm({ ...editForm, balance: Number(e.target.value) })}
                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-4 py-2 text-white"
              />
              <div className="flex gap-2">
                <div className="flex-1 flex gap-2">
                  <input
                    type="number"
                    value={balanceAdjustment.amount}
                    onChange={(e) => setBalanceAdjustment({ ...balanceAdjustment, amount: Number(e.target.value) })}
                    placeholder="Amount"
                    className="flex-1 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white text-sm"
                  />
                  <select
                    value={balanceAdjustment.type}
                    onChange={(e) =>
                      setBalanceAdjustment({ ...balanceAdjustment, type: e.target.value as "add" | "deduct" })
                    }
                    className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white text-sm"
                  >
                    <option value="add">Add</option>
                    <option value="deduct">Deduct</option>
                  </select>
                </div>
                <button
                  onClick={() => handleAdjustBalance(editingUser.uid, "main")}
                  className="bg-emerald-500 hover:bg-emerald-600 text-white px-4 py-2 rounded-lg text-sm font-medium"
                >
                  Apply
                </button>
              </div>
            </div>
          </div>

          <div>
            <label className="text-sm text-slate-400 mb-2 block">Profit Balance</label>
            <div className="space-y-2">
              <input
                type="number"
                value={editForm.profitBalance || 0}
                onChange={(e) => setEditForm({ ...editForm, profitBalance: Number(e.target.value) })}
                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-4 py-2 text-white"
              />
              <div className="flex gap-2">
                <div className="flex-1 flex gap-2">
                  <input
                    type="number"
                    value={balanceAdjustment.amount}
                    onChange={(e) => setBalanceAdjustment({ ...balanceAdjustment, amount: Number(e.target.value) })}
                    placeholder="Amount"
                    className="flex-1 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white text-sm"
                  />
                  <select
                    value={balanceAdjustment.type}
                    onChange={(e) =>
                      setBalanceAdjustment({ ...balanceAdjustment, type: e.target.value as "add" | "deduct" })
                    }
                    className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white text-sm"
                  >
                    <option value="add">Add</option>
                    <option value="deduct">Deduct</option>
                  </select>
                </div>
                <button
                  onClick={() => handleAdjustBalance(editingUser.uid, "profit")}
                  className="bg-blue-500 hover:bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium"
                >
                  Apply
                </button>
              </div>
            </div>
          </div>

          <div>
            <label className="text-sm text-slate-400 mb-2 block">KYC Status</label>
            <select
              value={editForm.kycStatus || "pending"}
              onChange={(e) => setEditForm({ ...editForm, kycStatus: e.target.value as any })}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-4 py-2 text-white"
            >
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>

          <div className="flex gap-2">
            <button
              onClick={handleSaveUser}
              className="flex-1 bg-amber-500 hover:bg-amber-600 text-white font-medium py-2 rounded-lg"
            >
              Save Changes
            </button>
            <button
              onClick={() => setEditingUser(null)}
              className="flex-1 bg-slate-800 hover:bg-slate-700 text-white font-medium py-2 rounded-lg"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-white mb-2">Users Management</h2>
        <p className="text-slate-400">View and manage all registered users</p>
      </div>

      {error && <div className="bg-red-500/20 border border-red-500 text-red-400 px-4 py-3 rounded-lg">{error}</div>}
      {success && (
        <div className="bg-emerald-500/20 border border-emerald-500 text-emerald-400 px-4 py-3 rounded-lg">{success}</div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-[100] bg-black/70 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-red-500/40 rounded-xl p-6 w-full max-w-md space-y-4">
            <h3 className="text-xl font-bold text-white">Delete this account?</h3>
            <p className="text-sm text-slate-300 leading-relaxed">
              This permanently deletes <span className="font-semibold text-white">{deleteTarget.email}</span>
              {deleteTarget.firstName ? ` (${deleteTarget.firstName} ${deleteTarget.lastName})` : ""}: their login,
              profile, balances, transactions, KYC documents, activity log and support messages. This cannot be
              undone. Deposit and withdrawal request records are kept for your audit trail.
            </p>
            {(deleteTarget.balance > 0 || deleteTarget.profitBalance > 0) && (
              <p className="text-sm text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">
                This user still has funds (main ${(deleteTarget.balance || 0).toLocaleString()}, profit $
                {(deleteTarget.profitBalance || 0).toLocaleString()}).
              </p>
            )}
            <div>
              <label className="text-sm text-slate-400 mb-2 block">
                Type <span className="font-mono text-red-400">DELETE</span> to confirm
              </label>
              <input
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                disabled={isDeleting}
                autoComplete="off"
                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:ring-2 focus:ring-red-500"
              />
            </div>
            <div className="flex gap-2">
              <button
                onClick={handleDeleteUser}
                disabled={isDeleting || deleteConfirmText.trim() !== "DELETE"}
                className="flex-1 bg-red-600 hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-medium py-2 rounded-lg"
              >
                {isDeleting ? "Deleting..." : "Delete permanently"}
              </button>
              <button
                onClick={() => setDeleteTarget(null)}
                disabled={isDeleting}
                className="flex-1 bg-slate-800 hover:bg-slate-700 text-white font-medium py-2 rounded-lg"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="bg-slate-900 rounded-lg p-4 border border-slate-800">
        <input
          type="text"
          placeholder="Search users by name, username, or email..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="w-full bg-slate-800 border border-slate-700 rounded-lg px-4 py-3 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500"
        />
      </div>

      <div className="bg-slate-900 rounded-lg border border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-slate-800">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-medium text-slate-400 uppercase">User</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-slate-400 uppercase">Email</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-slate-400 uppercase">Main Balance</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-slate-400 uppercase">Profit Balance</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-slate-400 uppercase">KYC Status</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-slate-400 uppercase">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {filteredUsers.length > 0 ? (
                filteredUsers.map((user) => (
                  <tr key={user.uid} className="hover:bg-slate-800/50">
                    <td className="px-4 py-4">
                      <div>
                        <p className="text-white font-medium">
                          {user.firstName} {user.lastName}
                        </p>
                        <p className="text-sm text-slate-400">@{user.username}</p>
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <p className="text-sm text-slate-300">{user.email}</p>
                    </td>
                    <td className="px-4 py-4">
                      <span className="text-emerald-500 font-semibold">${(user.balance || 0).toLocaleString()}</span>
                    </td>
                    <td className="px-4 py-4">
                      <span className="text-blue-500 font-semibold">${(user.profitBalance || 0).toLocaleString()}</span>
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={`px-3 py-1 rounded-full text-xs font-medium ${
                          user.kycStatus === "approved"
                            ? "bg-emerald-500/20 text-emerald-400"
                            : user.kycStatus === "rejected"
                              ? "bg-red-500/20 text-red-400"
                              : "bg-yellow-500/20 text-yellow-400"
                        }`}
                      >
                        {user.kycStatus}
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-4">
                        <button
                          onClick={() => handleEditUser(user)}
                          className="text-amber-500 hover:text-amber-400 font-medium text-sm"
                        >
                          Edit
                        </button>
                        {!isAdminEmail(user.email) && (
                          <button
                            onClick={() => openDelete(user)}
                            className="text-red-500 hover:text-red-400 font-medium text-sm"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    No users found
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
