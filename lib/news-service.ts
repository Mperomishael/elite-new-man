import { getSupabaseClient } from "./supabase"

export interface TradingNews {
  id: string
  title: string
  description: string
  source: string
  category: "crypto" | "forex" | "stocks" | "market"
  timestamp: string
  symbol?: string
  changePercent?: number
  isRead: boolean
}

export interface UserNotification {
  id: string
  userId: string
  type: "news" | "activity" | "kyc" | "transaction"
  title: string
  description: string
  timestamp: string
  isRead: boolean
  data?: unknown
}

const mockTradingNews = [
  { title: "Bitcoin Surges Past $45,000", description: "Bitcoin reaches highest level in months amid market optimism", source: "TradingView", category: "crypto" as const, symbol: "BTC", changePercent: 5.2 },
  { title: "US Dollar Weakens Against Euro", description: "EUR/USD breaks above 1.10 level on inflation concerns", source: "TradingView", category: "forex" as const, symbol: "EURUSD", changePercent: 2.1 },
  { title: "S&P 500 Reaches New High", description: "Tech stocks lead gains as earnings season heats up", source: "TradingView", category: "stocks" as const, symbol: "SPX", changePercent: 1.8 },
  { title: "Ethereum Breaks Resistance", description: "ETH hits $3,000 on growing DeFi adoption", source: "TradingView", category: "crypto" as const, symbol: "ETH", changePercent: 4.5 },
  { title: "Oil Prices Rally", description: "Crude oil reaches $85/barrel on supply concerns", source: "TradingView", category: "market" as const, symbol: "CL", changePercent: 3.2 },
]

function notificationFromRow(row: Record<string, any>): TradingNews {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    source: row.source,
    category: row.category,
    timestamp: row.timestamp,
    symbol: row.symbol || undefined,
    changePercent: row.change_percent == null ? undefined : Number(row.change_percent),
    isRead: row.is_read,
  }
}

export async function addTradingNewsNotification(
  userId: string,
  news: Omit<TradingNews, "id" | "isRead" | "timestamp">,
): Promise<{ success: boolean; error?: string; notificationId?: string }> {
  try {
    const supabase = getSupabaseClient()
    const { data, error } = await supabase.from("notifications").insert({
      user_id: userId,
      title: news.title,
      description: news.description,
      source: news.source,
      category: news.category,
      symbol: news.symbol,
      change_percent: news.changePercent,
      is_read: false,
    }).select("id").single()
    if (error) throw error
    await incrementMessageCount(userId)
    return { success: true, notificationId: data.id }
  } catch (error) {
    console.error("[notifications] Insert failed:", error)
    return { success: false, error: error instanceof Error ? error.message : "Failed to add notification." }
  }
}

export async function markNotificationAsRead(userId: string, notificationId: string): Promise<void> {
  const { error } = await getSupabaseClient().from("notifications").update({ is_read: true }).eq("user_id", userId).eq("id", notificationId)
  if (error) throw error
}

export function listenToNotifications(userId: string, callback: (notifications: TradingNews[]) => void) {
  const supabase = getSupabaseClient()
  const load = async () => {
    const { data, error } = await supabase.from("notifications").select("*").eq("user_id", userId).order("timestamp", { ascending: false }).limit(50)
    if (error) throw error
    callback(data.map(notificationFromRow))
  }
  const channel = supabase.channel(`notifications:${userId}`).on(
    "postgres_changes",
    { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` },
    () => { void load().catch((error) => console.error("[notifications] Realtime refresh failed:", error)) },
  ).subscribe((status) => {
    if (status === "SUBSCRIBED") void load().catch((error) => console.error("[notifications] Initial load failed:", error))
  })
  return () => { void supabase.removeChannel(channel) }
}

export function listenToUnreadCount(userId: string, callback: (count: number) => void) {
  const supabase = getSupabaseClient()
  const load = async () => {
    const { count, error } = await supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("is_read", false)
    if (error) throw error
    callback(count || 0)
  }
  const channel = supabase.channel(`unread-notifications:${userId}`).on(
    "postgres_changes",
    { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` },
    () => { void load().catch((error) => console.error("[notifications] Unread count refresh failed:", error)) },
  ).subscribe((status) => {
    if (status === "SUBSCRIBED") void load().catch((error) => console.error("[notifications] Unread count load failed:", error))
  })
  return () => { void supabase.removeChannel(channel) }
}

export async function incrementMessageCount(userId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc("increment_message_count", { p_user_id: userId })
  if (error) throw error
}

export async function getMessageCount(userId: string): Promise<number> {
  const { data, error } = await getSupabaseClient().from("user_metadata").select("message_count").eq("user_id", userId).maybeSingle()
  if (error) throw error
  return Number(data?.message_count || 0)
}

export function startNewsFeed(userId: string): ReturnType<typeof setInterval> {
  return setInterval(() => {
    const news = mockTradingNews[Math.floor(Math.random() * mockTradingNews.length)]
    void addTradingNewsNotification(userId, news).catch((error) => console.error("[news] Feed update failed:", error))
  }, 45000)
}

export function stopNewsFeed(intervalId: ReturnType<typeof setInterval>): void {
  clearInterval(intervalId)
}
