"use client"

import { useState, useEffect } from "react"
import { TrendingUp, TrendingDown, Eye, Check, MoreVertical } from "lucide-react"
import { getCurrentUser, getUserProfile } from "@/lib/auth-service"
import { getSupabaseClient } from "@/lib/supabase"

import type { AppView } from "@/lib/view"

interface Transaction {
  id: string
  userId: string
  type: "deposit" | "withdraw" | "profit"
  amount: number
  description?: string
  status: "pending" | "completed" | "failed"
  timestamp: number
}

interface DashboardViewProps {
  userName: string
  onNavigate: (view: AppView) => void
}

export function DashboardView({ userName, onNavigate }: DashboardViewProps) {
  const [activeTab, setActiveTab] = useState<"daily" | "weekly" | "monthly" | "yearly">("daily")
  const [balance, setBalance] = useState(0)
  const [profitBalance, setProfitBalance] = useState(0)
  const [selectedCurrency, setSelectedCurrency] = useState("USD")
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [kycStatus, setKycStatus] = useState("pending")

  // TradingView crypto price widget - same widget used in the Buying section
  useEffect(() => {
    const script = document.createElement("script")
    script.src = "https://s3.tradingview.com/external-embedding/embed-widget-screener.js"
    script.async = true
    script.innerHTML = JSON.stringify({
      width: "100%",
      height: 400,
      defaultColumn: "overview",
      screener_type: "crypto_mkt",
      displayCurrency: "USD",
      colorTheme: "dark",
      locale: "en",
    })

    const widgetContainer = document.getElementById("tradingview-dashboard-screener")
    if (widgetContainer) {
      widgetContainer.innerHTML = ""
      widgetContainer.appendChild(script)
    }

    return () => {
      if (widgetContainer && widgetContainer.contains(script)) {
        widgetContainer.removeChild(script)
      }
    }
  }, [])
  useEffect(() => {
    let active = true
    let channel: ReturnType<ReturnType<typeof getSupabaseClient>["channel"]> | undefined
    const load = async () => {
      const user = await getCurrentUser()
      if (!user || !active) return
      const profile = await getUserProfile(user.id)
      if (!profile || !active) return
      setBalance(profile.balance)
      setProfitBalance(profile.profitBalance)
      setSelectedCurrency(profile.currency || "USD")
      setKycStatus(profile.kycStatus || "pending")
      channel = getSupabaseClient().channel(`dashboard-profile:${user.id}`).on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "profiles", filter: `id=eq.${user.id}` },
        (payload) => {
          setBalance(Number(payload.new.balance || 0))
          setProfitBalance(Number(payload.new.profit_balance || 0))
          setSelectedCurrency(payload.new.currency || "USD")
          setKycStatus(payload.new.kyc_status || "pending")
        },
      ).subscribe()
    }
    void load().catch((error) => console.error("[dashboard] Profile load failed:", error))
    return () => {
      active = false
      if (channel) void getSupabaseClient().removeChannel(channel)
    }
  }, [])

  // Load recent transactions and keep the latest rows synchronized.
  useEffect(() => {
    const supabase = getSupabaseClient()
    let active = true
    let channel: ReturnType<typeof supabase.channel> | undefined
    const load = async (userId: string) => {
      const { data, error } = await supabase.from("transactions").select("*").eq("user_id", userId).order("timestamp", { ascending: false }).limit(5)
      if (error) throw error
      if (active) setTransactions(data.map((row) => ({
        id: row.id,
        userId: row.user_id,
        type: row.type,
        amount: Number(row.amount),
        description: row.description,
        status: row.status,
        timestamp: new Date(row.timestamp).getTime(),
      })))
    }
    void getCurrentUser().then((user) => {
      if (!user || !active) return
      channel = supabase.channel(`dashboard-transactions:${user.id}`).on(
        "postgres_changes",
        { event: "*", schema: "public", table: "transactions", filter: `user_id=eq.${user.id}` },
        () => { void load(user.id).catch((error) => console.error("[dashboard] Transaction refresh failed:", error)) },
      ).subscribe((status) => {
        if (status === "SUBSCRIBED") void load(user.id).catch((error) => console.error("[dashboard] Transaction load failed:", error))
      })
    }).catch((error) => console.error("[dashboard] User lookup failed:", error))
    return () => {
      active = false
      if (channel) void supabase.removeChannel(channel)
    }
  }, [])

  return (
    <div className="relative max-w-2xl mx-auto space-y-5 pb-24 px-4">
      {/* Faint background image */}
      <div
        className="fixed inset-0 -z-10 pointer-events-none opacity-[0.08]"
        style={{
          backgroundImage: "url('https://i.ibb.co/xKZFTHJW/hero-image.jpg')",
          backgroundSize: "cover",
          backgroundPosition: "center top",
          backgroundRepeat: "no-repeat",
          filter: "blur(1px) saturate(0.6)",
        }}
      />

      {/* Welcome Section with Status Badge */}
      <div className="pt-3">
        <p className="text-neutral-500 text-xs uppercase tracking-wider font-semibold">Welcome back,</p>
        <div className="flex items-center gap-2 mt-1">
          <h1 className="text-3xl font-bold text-white">{userName}</h1>
          {kycStatus === "approved" && (
            <div className="flex items-center gap-1 bg-lime-400/20 px-2 py-1 rounded-full">
              <Check className="w-4 h-4 text-lime-400" />
              <span className="text-xs font-semibold text-lime-400">Verified</span>
            </div>
          )}
        </div>
        <p className="text-neutral-400 text-sm mt-2">Here&apos;s what&apos;s happening with your account today.</p>
      </div>

      {/* Total Balance Card - Full Width with Icon */}
      <div className="bg-gradient-to-br from-lime-400/10 to-lime-400/5 rounded-2xl p-6 border border-lime-400/30">
        <div className="flex items-start justify-between">
          <div className="flex-1">
            <div className="flex items-center gap-2 mb-2">
              <p className="text-neutral-400 text-sm font-semibold">Total Balance</p>
              <Eye className="w-4 h-4 text-neutral-400" />
            </div>
            <h2 className="text-4xl font-bold text-white">${(balance + profitBalance).toFixed(2)}</h2>
            <p className="text-neutral-500 text-xs mt-2">≈ {((balance + profitBalance) / 40000).toFixed(6)} BTC</p>
          </div>
          <div className="text-5xl">💰</div>
        </div>
      </div>

      {/* Balance Cards Grid - 2 Column with Icons */}
      <div className="grid grid-cols-2 gap-3">
        {/* Main Balance */}
        <div className="bg-gradient-to-br from-purple-500/20 to-purple-500/5 rounded-2xl p-4 border border-purple-500/30">
          <div className="flex items-center justify-between mb-3">
            <p className="text-neutral-400 text-xs font-semibold">Deposit Balance</p>
            <span className="text-xl">👜</span>
          </div>
          <h3 className="text-2xl font-bold text-white">${balance.toFixed(2)}</h3>
          <p className="text-neutral-500 text-xs mt-2">≈ {(balance / 40000).toFixed(6)} BTC</p>
        </div>
        
        {/* Profit Balance */}
        <div className="bg-gradient-to-br from-yellow-500/20 to-yellow-500/5 rounded-2xl p-4 border border-yellow-500/30">
          <div className="flex items-center justify-between mb-3">
            <p className="text-neutral-400 text-xs font-semibold">Profit Balance</p>
            <span className="text-xl">🏆</span>
          </div>
          <h3 className="text-2xl font-bold text-white">${profitBalance.toFixed(2)}</h3>
          <p className="text-neutral-500 text-xs mt-2">≈ {(profitBalance / 40000).toFixed(6)} BTC</p>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="grid grid-cols-2 gap-3">
        <button
          onClick={() => onNavigate("deposit")}
          className="bg-lime-400 hover:bg-lime-500 text-black font-bold py-4 rounded-2xl transition-all active:scale-95 text-sm flex items-center justify-center gap-2"
        >
          <span>+</span> Deposit
        </button>
        <button
          onClick={() => onNavigate("withdraw")}
          className="bg-transparent border-2 border-lime-400 hover:bg-lime-400/10 text-lime-400 font-bold py-4 rounded-2xl transition-all active:scale-95 text-sm flex items-center justify-center gap-2"
        >
          <span>↗</span> Withdraw
        </button>
      </div>

      {/* Live Crypto Prices - same widget used in the Buying section */}
      <div className="bg-neutral-900 rounded-2xl p-3 sm:p-4 border border-neutral-800 overflow-hidden">
        <h3 className="text-sm font-bold text-white uppercase tracking-wider px-2 pt-1 pb-2">Live Crypto Prices</h3>
        <div id="tradingview-dashboard-screener" className="tradingview-widget-container w-full overflow-hidden">
          <div className="tradingview-widget-container__widget"></div>
        </div>
      </div>

      {/* Portfolio Performance Section */}
      <div className="bg-neutral-900 rounded-2xl p-6 border border-neutral-800 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-white uppercase tracking-wider">Portfolio Performance</h3>
          <select
            onChange={(e) => setActiveTab(e.target.value as any)}
            value={activeTab}
            className="text-xs bg-neutral-800 border border-neutral-700 rounded px-2 py-1 text-neutral-300 focus:outline-none hover:border-neutral-600"
          >
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
            <option value="yearly">Yearly</option>
          </select>
        </div>

        {/* Earnings Stats - Horizontal */}
        <div className="flex items-center justify-between py-2 border-t border-neutral-800">
          <div>
            <p className="text-neutral-500 text-xs uppercase tracking-wider font-semibold">Earnings</p>
            <p className="text-2xl font-bold text-lime-400 mt-1">${(balance + profitBalance).toFixed(2)}</p>
          </div>
          <div className="text-right">
            <p className="text-neutral-500 text-xs uppercase tracking-wider font-semibold">Change</p>
            <p className="text-lg font-bold text-lime-400 mt-1">+12.45%</p>
          </div>
        </div>

        {/* Chart */}
        <div className="pt-2" style={{ height: "180px" }}>
          <svg className="w-full h-full" viewBox="0 0 800 300" preserveAspectRatio="none">
            <defs>
              <linearGradient id="chartGradient" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#d4ff00" stopOpacity="0.15" />
                <stop offset="100%" stopColor="#d4ff00" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path
              d="M 0 200 Q 100 180, 200 150 T 400 120 Q 500 100, 600 80 T 800 50"
              fill="url(#chartGradient)"
              stroke="none"
            />
            <path
              d="M 0 200 Q 100 180, 200 150 T 400 120 Q 500 100, 600 80 T 800 50"
              fill="none"
              stroke="#d4ff00"
              strokeWidth="2"
            />
            <circle cx="400" cy="120" r="4" fill="#d4ff00" />
          </svg>
        </div>
      </div>

      {/* Recent Transactions - Real Data */}
      <div className="bg-neutral-900 rounded-2xl p-6 border border-neutral-800 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-white uppercase tracking-wider">Recent Transactions</h3>
          <button className="text-lime-400 text-xs hover:text-lime-300 font-semibold">View All</button>
        </div>
        
        {transactions.length === 0 ? (
          <div className="text-center py-6">
            <p className="text-neutral-500 text-sm">No transactions yet</p>
          </div>
        ) : (
          <div className="space-y-3">
            {transactions.map((tx) => {
              const isPositive = tx.type === "deposit" || tx.type === "profit"
              const getIcon = () => {
                switch (tx.type) {
                  case "deposit":
                    return "↓"
                  case "withdraw":
                    return "↑"
                  case "profit":
                    return "📊"
                  default:
                    return "•"
                }
              }
              const getIconBg = () => {
                switch (tx.type) {
                  case "deposit":
                    return "bg-green-500/20"
                  case "withdraw":
                    return "bg-orange-500/20"
                  case "profit":
                    return "bg-purple-500/20"
                  default:
                    return "bg-neutral-800/20"
                }
              }
              const getIconColor = () => {
                switch (tx.type) {
                  case "deposit":
                    return "text-green-400"
                  case "withdraw":
                    return "text-orange-400"
                  case "profit":
                    return "text-purple-400"
                  default:
                    return "text-neutral-400"
                }
              }

              const date = new Date(tx.timestamp)
              const formattedDate = date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
              const formattedTime = date.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })

              return (
                <div key={tx.id} className="flex items-center justify-between py-3 border-b border-neutral-800 last:border-b-0">
                  <div className="flex items-center gap-3">
                    <div className={`w-9 h-9 ${getIconBg()} rounded-lg flex items-center justify-center text-xs`}>
                      <span className={getIconColor()}>{getIcon()}</span>
                    </div>
                    <div className="flex-1">
                      <p className="text-white text-sm font-medium capitalize">{tx.type}</p>
                      <p className="text-neutral-500 text-xs">{tx.description || `${tx.type} transaction`}</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className={`text-sm font-semibold ${isPositive ? "text-lime-400" : "text-red-400"}`}>
                      {isPositive ? "+" : "-"}${Math.abs(tx.amount).toFixed(2)}
                    </p>
                    <p className="text-neutral-500 text-xs">{formattedDate} {formattedTime}</p>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Quick Access */}
      <div className="grid grid-cols-5 gap-2">
        <button
          onClick={() => onNavigate("deposit")}
          className="bg-neutral-900 border border-neutral-800 rounded-xl p-4 flex flex-col items-center gap-2 hover:bg-neutral-800 transition-colors"
        >
          <span className="text-2xl">💰</span>
          <p className="text-xs text-center text-neutral-400 font-medium">Fund Wallet</p>
        </button>
        <button
          onClick={() => onNavigate("withdraw")}
          className="bg-neutral-900 border border-neutral-800 rounded-xl p-4 flex flex-col items-center gap-2 hover:bg-neutral-800 transition-colors"
        >
          <span className="text-2xl">📤</span>
          <p className="text-xs text-center text-neutral-400 font-medium">Withdraw</p>
        </button>
        <button className="bg-neutral-900 border border-neutral-800 rounded-xl p-4 flex flex-col items-center gap-2 hover:bg-neutral-800 transition-colors">
          <span className="text-2xl">↔</span>
          <p className="text-xs text-center text-neutral-400 font-medium">Transfer</p>
        </button>
        <button className="bg-neutral-900 border border-neutral-800 rounded-xl p-4 flex flex-col items-center gap-2 hover:bg-neutral-800 transition-colors">
          <span className="text-2xl">⏱</span>
          <p className="text-xs text-center text-neutral-400 font-medium">Transactions</p>
        </button>
        <button className="bg-neutral-900 border border-neutral-800 rounded-xl p-4 flex flex-col items-center gap-2 hover:bg-neutral-800 transition-colors">
          <span className="text-2xl">⊞</span>
          <p className="text-xs text-center text-neutral-400 font-medium">More</p>
        </button>
      </div>

      {/* Referral Earnings Card */}
      <div className="bg-neutral-900 rounded-2xl p-6 border border-neutral-800 overflow-hidden relative">
        <div className="flex items-start justify-between">
          <div className="flex-1">
            <p className="text-neutral-500 text-xs uppercase tracking-wider font-semibold">Referral Earnings</p>
            <h3 className="text-2xl font-bold text-white mt-2">Invite & Earn</h3>
            <p className="text-neutral-400 text-sm mt-1">Get up to 10% commission on referrals</p>
            <button className="text-lime-400 text-xs font-semibold hover:text-lime-300 mt-3 uppercase tracking-wider">
              View Referrals →
            </button>
          </div>
          <div className="text-4xl opacity-20">🎁</div>
        </div>
      </div>


    </div>
  )
}
