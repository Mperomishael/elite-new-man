"use client"

import { useState, useEffect } from "react"
import { getSupabaseClient } from "@/lib/supabase"

export function AdminStats() {
  const [stats, setStats] = useState({
    totalUsers: 0,
    totalBalance: 0,
    pendingWithdrawals: 0,
    pendingDeposits: 0,
    totalTransactions: 0,
    approvedKYC: 0,
    pendingKYC: 0,
  })
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const supabase = getSupabaseClient()
    let active = true
    const load = async () => {
      const [
        { data: withdrawals, error: withdrawalsError },
        { data: deposits, error: depositsError },
        { data: kyc, error: kycError },
        { data: profiles, error: profilesError },
        { data: transactions, error: transactionsError },
      ] = await Promise.all([
        supabase.from("withdrawal_requests").select("id,status"),
        supabase.from("deposit_requests").select("id,status"),
        supabase.from("kyc_documents").select("status"),
        supabase.from("profiles").select("balance"),
        supabase.from("transactions").select("id"),
      ])
      const error = withdrawalsError || depositsError || kycError || profilesError || transactionsError
      if (error) throw error
      if (!active) return
      setStats({
        totalUsers: profiles.length,
        totalBalance: profiles.reduce((sum, profile) => sum + Number(profile.balance || 0), 0),
        pendingWithdrawals: withdrawals.filter((row) => row.status === "pending").length,
        pendingDeposits: deposits.filter((row) => row.status === "pending").length,
        totalTransactions: transactions.length,
        approvedKYC: kyc.filter((row) => row.status === "approved").length,
        pendingKYC: kyc.filter((row) => row.status === "pending").length,
      })
      setLoading(false)
    }
    void load().catch((error) => {
      console.error("[admin] Stats load failed:", error)
      if (active) setLoading(false)
    })
    const tables = ["withdrawal_requests", "deposit_requests", "kyc_documents", "profiles", "transactions"]
    const channel = supabase.channel("admin-stats")
    tables.forEach((table) => {
      channel.on("postgres_changes", { event: "*", schema: "public", table }, () => {
        void load().catch((error) => console.error("[admin] Stats refresh failed:", error))
      })
    })
    channel.subscribe()
    return () => {
      active = false
      void supabase.removeChannel(channel)
    }
  }, [])

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="w-12 h-12 border-4 lime-400 border-t-transparent rounded-full animate-pulse"></div>
      </div>
    )
  }

  const statCards = [
    { label: "Total Users", value: stats.totalUsers, icon: "👥", color: "from-blue-500 to-cyan-500" },
    {
      label: "Total Balance",
      value: `$${stats.totalBalance.toLocaleString()}`,
      icon: "💰",
      color: "from-emerald-500 to-green-500",
    },
    {
      label: "Pending Deposits",
      value: stats.pendingDeposits,
      icon: "📥",
      color: "from-purple-500 to-pink-500",
    },
    {
      label: "Pending Withdrawals",
      value: stats.pendingWithdrawals,
      icon: "💸",
      color: "from-amber-500 to-orange-500",
    },
    {
      label: "Approved KYC",
      value: stats.approvedKYC,
      icon: "✓",
      color: "from-green-500 to-emerald-500",
    },
    {
      label: "Pending KYC",
      value: stats.pendingKYC,
      icon: "⏳",
      color: "from-yellow-500 to-amber-500",
    },
  ]

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold text-white">Dashboard Overview</h2>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {statCards.map((stat, index) => (
          <div key={index} className="bg-slate-900 rounded-lg p-6 border border-slate-800">
            <div className="flex items-center justify-between mb-4">
              <div
                className={`w-12 h-12 rounded-lg bg-gradient-to-br ${stat.color} flex items-center justify-center text-2xl`}
              >
                {stat.icon}
              </div>
            </div>
            <p className="text-slate-400 text-sm mb-1">{stat.label}</p>
            <p className="text-3xl font-bold text-white">{stat.value}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
