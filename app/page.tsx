"use client"

import { useState, useEffect } from "react"
import { DashboardView } from "@/components/dashboard-view"
import { TransactionHistory } from "@/components/transaction-history"
import { DepositView } from "@/components/deposit-view"
import { WithdrawView } from "@/components/withdraw-view"
import { BuyingView } from "@/components/buying-view"
import { SellingView } from "@/components/selling-view"
import { BottomNav } from "@/components/bottom-nav"
import { TopBar } from "@/components/top-bar"
import { SideMenu } from "@/components/side-menu"
import { KYCUpload as KycView } from "@/components/kyc-view"
import { ReferralsView } from "@/components/referrals-view"
import { SupportView } from "@/components/support-view"
import { ActivityNotifications } from "@/components/activity-notifications"
import { SettingsView } from "@/components/settings-view"
import { CopyTradingView } from "@/components/copy-trading-view"
import { TermsView } from "@/components/terms-view"
import { ActivityPanel } from "@/components/activity-panel"
import { OnboardingModal } from "@/components/onboarding-modal"
import { PageLoader } from "@/components/page-loader"
import { subscribeToAuthChanges } from "@/lib/auth-service"
import { useRouter } from "next/navigation"
import {
  getUserProfile,
  ensureUserProfile,
  getFriendlyAuthError,
  signOutUser,
  logUserActivity,
  type UserProfile,
} from "@/lib/auth-service"
import { isAdminByEmail } from "@/lib/admin-service"

export default function TradingDashboard() {
  const router = useRouter()
  const [activeView, setActiveView] = useState<
    | "dashboard"
    | "history"
    | "activity"
    | "deposit"
    | "withdraw"
    | "buy"
    | "sell"
    | "kyc"
    | "referrals"
    | "support"
    | "settings"
    | "copytrading"
    | "terms"
  >("dashboard")
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [pageTransitioning, setPageTransitioning] = useState(false)
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null)
  const [userName, setUserName] = useState("")
  const [showOnboarding, setShowOnboarding] = useState(false)

  const [loadError, setLoadError] = useState<string | null>(null)
  const [retryKey, setRetryKey] = useState(0)

  useEffect(() => {
    let cancelled = false

    const unsubscribe = subscribeToAuthChanges(async (user) => {
      if (!user) {
        setIsLoading(false)
        router.push("/auth/login")
        return
      }

      setLoadError(null)
      setIsLoading(true)

      try {
        // Admins signing in with Google don't need a trader profile; everyone else gets theirs
        // created automatically if an interrupted sign-up left the account without one.
        const isAdmin = await isAdminByEmail(user.email || "", user.app_metadata)
        const profile = isAdmin ? await getUserProfile(user.id) : await ensureUserProfile(user)
        if (cancelled) return

        if (profile) {
          setUserProfile(profile)
          setUserName(`${profile.firstName} ${profile.lastName}`)
          setIsAuthenticated(true)

          // Check if onboarding is needed
          if (!profile.onboardingCompleted) {
            setShowOnboarding(true)
          }

          // Log login activity (once per session) - never block the dashboard on this
          if (!sessionStorage.getItem(`login-logged-${user.id}`)) {
            logUserActivity(user.id, {
              type: "login",
              description: `${profile.displayName || profile.firstName + " " + profile.lastName} logged in`,
            })
              .then(() => sessionStorage.setItem(`login-logged-${user.id}`, "1"))
              .catch((error) => console.error("[v0] Failed to log login activity:", error))
          }
        } else {
          // Signed-in account without a trader profile (e.g. admin) - let the dashboard render.
          setIsAuthenticated(true)
          setUserName(user.user_metadata?.full_name || user.user_metadata?.name || user.email || "")
        }
      } catch (error) {
        // Connection problem: show a retry screen instead of spinning forever.
        console.error("[dashboard] Failed to load account:", error)
        if (!cancelled) {
          setLoadError(getFriendlyAuthError(error, "We couldn't load your account. Please try again."))
        }
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    })

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [router, retryKey])

  const handleLogin = async (profile: UserProfile) => {
    setUserProfile(profile)
    setUserName(`${profile.firstName} ${profile.lastName}`)
    setIsAuthenticated(true)

    try {
      const res = await fetch("/api/sendWelcome", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `${profile.firstName} ${profile.lastName}`,
          email: profile.email,
        }),
      })

      const data = await res.json()

      if (!res.ok) {
        console.error("Zoho send error:", data)
      } else {
        console.log("✅ Welcome email sent:", data.message)
      }
    } catch (error) {
      console.error("❌ Failed to send welcome email:", error)
    }
  }

  const handleLogout = async () => {
    try {
      if (userProfile?.uid) {
        await logUserActivity(userProfile.uid, {
          type: "logout",
          description: `${userProfile.displayName || userName} logged out`,
        })
        sessionStorage.removeItem(`login-logged-${userProfile.uid}`)
      }
    } catch (error) {
      console.error("[v0] Failed to log logout activity:", error)
    }
    await signOutUser()
    setIsAuthenticated(false)
    setUserProfile(null)
    router.push("/auth/login")
  }

  const navigateTo = (view: typeof activeView) => {
    setPageTransitioning(true)
    setTimeout(() => {
      setActiveView(view)
      setPageTransitioning(false)
    }, 520)
  }

  const renderView = () => {
    switch (activeView) {
      case "dashboard":
        return <DashboardView userName={userName} onNavigate={navigateTo} />
      case "history":
        return <TransactionHistory userId={userProfile?.uid || ""} />
      case "activity":
        return (
          <ActivityPanel
            userId={userProfile?.uid || ""}
            maxItems={100}
            onSignOut={handleLogout}
          />
        )
      case "deposit":
        return <DepositView userId={userProfile?.uid || ""} username={userProfile?.username || ""} />
      case "withdraw":
        return (
          <WithdrawView userId={userProfile?.uid} username={userName} availableBalance={userProfile?.balance || 0} />
        )
      case "buy":
        return <BuyingView />
      case "sell":
        return <SellingView />
      case "kyc":
        return <KycView userId={userProfile?.uid || ""} />
      case "referrals":
        return <ReferralsView />
      case "support":
        return <SupportView userId={userProfile?.uid || ""} username={userProfile?.username || ""} />
      case "settings":
        return <SettingsView userName={userName} userProfile={userProfile || undefined} />
      case "copytrading":
        return <CopyTradingView />
      case "terms":
        return <TermsView />
      default:
        return <DashboardView userName={userName} onNavigate={setActiveView} />
    }
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <div className="text-center flex flex-col items-center gap-5">
          <div className="relative">
            <img
              src="https://i.ibb.co/DPWT64HW/file-00000000899871f49095bc51ed0ef7c0.png"
              alt="Loading"
              className="w-20 h-20 animate-logo-pulse"
            />
            <span className="absolute inset-0 rounded-full border-2 border-lime-400/60 animate-ripple" />
            <span className="absolute inset-0 rounded-full border-2 border-lime-400/30 animate-ripple [animation-delay:0.4s]" />
          </div>
          <div className="flex items-center gap-2">
            {[0,1,2,3,4].map((i) => (
              <span key={i} className="block rounded-full bg-lime-400 animate-dot-wave"
                style={{ width: i===2?10:6, height: i===2?10:6, animationDelay: `${i*0.12}s` }} />
            ))}
          </div>
          <p className="text-neutral-400 text-sm tracking-widest uppercase animate-pulse">Loading…</p>
        </div>
      </div>
    )
  }

  if (loadError) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center p-6">
        <div className="max-w-sm w-full text-center bg-neutral-900 border border-neutral-800 rounded-2xl p-8 space-y-5">
          <p className="text-white font-semibold text-lg">Connection problem</p>
          <p className="text-neutral-400 text-sm leading-relaxed">{loadError}</p>
          <div className="flex flex-col gap-3">
            <button
              onClick={() => setRetryKey((k) => k + 1)}
              className="w-full h-11 rounded-lg bg-lime-400 hover:bg-lime-500 text-black font-semibold"
            >
              Try again
            </button>
            <button
              onClick={async () => {
                await signOutUser()
                router.push("/auth/login")
              }}
              className="w-full h-11 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-white"
            >
              Back to login
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (!isAuthenticated) {
    return null
  }

  return (
    <div className="bg-black min-h-screen font-sans text-white pb-20">
      <PageLoader isLoading={pageTransitioning} />
      <TopBar
        onMenuClick={() => setIsMenuOpen(true)}
        userName={userName}
        onNavigateToKyc={() => navigateTo("kyc")}
        onLogout={handleLogout}
      />
      <SideMenu
        isOpen={isMenuOpen}
        onClose={() => setIsMenuOpen(false)}
        activeView={activeView}
        onNavigate={(view) => {
          setIsMenuOpen(false)
          navigateTo(view)
        }}
        onLogout={handleLogout}
      />
      <ActivityNotifications />
      <main className="px-4 pt-4">{renderView()}</main>
      <BottomNav activeView={activeView} onNavigate={navigateTo} />
      {userProfile && (
        <OnboardingModal
          userProfile={userProfile}
          isOpen={showOnboarding}
          onClose={(updated) => {
            setShowOnboarding(false)
            if (updated) {
              // Refresh user profile to get updated onboardingCompleted status
              getUserProfile(userProfile.uid).then((profile) => {
                if (profile) setUserProfile(profile)
              })
            }
          }}
        />
      )}
    </div>
  )
}
