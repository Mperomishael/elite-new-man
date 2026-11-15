// firebase-admin.ts  (SERVER ONLY - never import this from a "use client" component)
import { cert, getApps, initializeApp, type App } from "firebase-admin/app"
import { getAuth } from "firebase-admin/auth"
import { getFirestore } from "firebase-admin/firestore"

export class AdminNotConfiguredError extends Error {
  constructor() {
    super(
      "Firebase Admin is not configured on the server. Add FIREBASE_SERVICE_ACCOUNT_KEY (or FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY) to your hosting environment variables and redeploy.",
    )
    this.name = "AdminNotConfiguredError"
  }
}

function loadServiceAccount(): { projectId: string; clientEmail: string; privateKey: string } | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY
  if (raw && raw.trim()) {
    try {
      const text = raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8")
      const json = JSON.parse(text)
      if (json.project_id && json.client_email && json.private_key) {
        return {
          projectId: json.project_id,
          clientEmail: json.client_email,
          privateKey: String(json.private_key).replace(/\\n/g, "\n"),
        }
      }
    } catch (error) {
      console.error("[firebase-admin] FIREBASE_SERVICE_ACCOUNT_KEY could not be parsed:", error)
    }
  }

  const projectId = process.env.FIREBASE_PROJECT_ID
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL
  const privateKey = process.env.FIREBASE_PRIVATE_KEY
  if (projectId && clientEmail && privateKey) {
    return { projectId, clientEmail, privateKey: privateKey.replace(/\\n/g, "\n") }
  }
  return null
}

function getAdminApp(): App {
  const existing = getApps().find((a) => a.name === "admin-server")
  if (existing) return existing

  const account = loadServiceAccount()
  if (!account) throw new AdminNotConfiguredError()

  return initializeApp({ credential: cert(account) }, "admin-server")
}

export function getAdminAuth() {
  return getAuth(getAdminApp())
}

export function getAdminDb() {
  return getFirestore(getAdminApp())
}
