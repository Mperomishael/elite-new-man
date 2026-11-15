"use client"

import Script from "next/script"
import { useCallback, useEffect, useRef } from "react"
import { usePathname } from "next/navigation"
import { onAuthStateChanged } from "firebase/auth"
import { doc, getDoc } from "firebase/firestore"
import { auth, db } from "@/lib/firebase"
import { isAdminEmail } from "@/lib/admin-emails"

// Smartsupp chat keys are public (they are meant to be embedded in the page).
// Override on Vercel with NEXT_PUBLIC_SMARTSUPP_KEY if you ever rotate it.
const SMARTSUPP_KEY = process.env.NEXT_PUBLIC_SMARTSUPP_KEY || "7b4841efa688aedfe6f7e1fa634e5dac501b905b"

type Identity = { name?: string; email?: string; username?: string; country?: string; uid?: string }

declare global {
  interface Window {
    smartsupp?: (...args: any[]) => void
    _smartsupp?: Record<string, any>
  }
}

/**
 * Loads the Smartsupp live-chat widget on every page, tells Smartsupp who the logged-in customer
 * is (so your agents see name / email / country in the chat), and hides the widget in /admin.
 */
export function SmartsuppChat() {
  const pathname = usePathname()
  const identityRef = useRef<Identity | null>(null)
  const readyRef = useRef(false)
  const hiddenRef = useRef(false)

  const applyIdentity = useCallback(() => {
    const id = identityRef.current
    if (!readyRef.current || !id || typeof window.smartsupp !== "function") return
    try {
      if (id.name) window.smartsupp("name", id.name)
      if (id.email) window.smartsupp("email", id.email)
      window.smartsupp("variables", {
        ...(id.username ? { username: { label: "Username", value: id.username } } : {}),
        ...(id.country ? { country: { label: "Country", value: id.country } } : {}),
        ...(id.uid ? { uid: { label: "User ID", value: id.uid } } : {}),
      })
    } catch (error) {
      console.error("[smartsupp] identify failed:", error)
    }
  }, [])

  // Identify the logged-in customer (never blocks the page, never throws).
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!user || isAdminEmail(user.email)) {
        identityRef.current = null
        return
      }
      identityRef.current = { name: user.displayName || undefined, email: user.email || undefined, uid: user.uid }
      applyIdentity()
      try {
        const snap = await getDoc(doc(db, "users", user.uid))
        if (snap.exists()) {
          const p = snap.data() as any
          identityRef.current = {
            name: p.displayName || `${p.firstName || ""} ${p.lastName || ""}`.trim() || user.displayName || undefined,
            email: user.email || p.email || undefined,
            username: p.username,
            country: p.country,
            uid: user.uid,
          }
          applyIdentity()
        }
      } catch {
        /* profile lookup is optional */
      }
    })
    return () => unsubscribe()
  }, [applyIdentity])

  // Keep the chat bubble out of the admin panel.
  useEffect(() => {
    const isAdminRoute = pathname?.startsWith("/admin")
    if (!readyRef.current || typeof window.smartsupp !== "function") return
    try {
      if (isAdminRoute && !hiddenRef.current) {
        window.smartsupp("chat:hide")
        hiddenRef.current = true
      } else if (!isAdminRoute && hiddenRef.current) {
        window.smartsupp("chat:show")
        hiddenRef.current = false
      }
    } catch {
      /* ignore */
    }
  }, [pathname])

  return (
    <>
      <Script
        id="smartsupp-chat"
        strategy="afterInteractive"
        onReady={() => {
          readyRef.current = true
          applyIdentity()
          if (pathname?.startsWith("/admin") && typeof window.smartsupp === "function") {
            try {
              window.smartsupp("chat:hide")
              hiddenRef.current = true
            } catch {
              /* ignore */
            }
          }
        }}
      >
        {`
          var _smartsupp = _smartsupp || {};
          _smartsupp.key = ${JSON.stringify(SMARTSUPP_KEY)};
          window._smartsupp = _smartsupp;
          window.smartsupp||(function(d) {
            var s,c,o=smartsupp=function(){ o._.push(arguments)};o._=[];
            s=d.getElementsByTagName('script')[0];c=d.createElement('script');
            c.type='text/javascript';c.charset='utf-8';c.async=true;
            c.src='https://www.smartsuppchat.com/loader.js?';s.parentNode.insertBefore(c,s);
          })(document);
        `}
      </Script>
      <noscript>
        Powered by{" "}
        <a href="https://www.smartsupp.com" target="_blank" rel="noreferrer">
          Smartsupp
        </a>
      </noscript>
    </>
  )
}
