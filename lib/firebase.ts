// firebase.ts
import { initializeApp, getApps, getApp } from "firebase/app"
import { getAuth, GoogleAuthProvider } from "firebase/auth"
import { getFirestore, initializeFirestore, type Firestore } from "firebase/firestore"

const firebaseConfig = {
  apiKey: "AIzaSyAW5H7A7cN3sohPipz4rPmd2rJZe9NCvzU",
  authDomain: "eliteblockmarket.firebaseapp.com",
  databaseURL: "https://eliteblockmarket-default-rtdb.firebaseio.com",
  projectId: "eliteblockmarket",
  storageBucket: "eliteblockmarket.firebasestorage.app",
  messagingSenderId: "946756766507",
  appId: "1:946756766507:web:a307e50d1d6503ce58d36e",
  measurementId: "G-3H80LVSN3W",
}

// Ensure single app instance
const app = !getApps().length ? initializeApp(firebaseConfig) : getApp()

// Export core instances
export const auth = getAuth(app)

/**
 * Firestore with automatic transport fallback.
 *
 * By default Firestore talks to Google over a streaming WebChannel connection. On slow,
 * long-distance, mobile-carrier, VPN, school/office or otherwise filtered networks that stream
 * is often blocked or silently dropped, which shows up as "client is offline" errors, endless
 * loading screens and logins that "work for me but not for them".
 * `experimentalAutoDetectLongPolling` makes the SDK detect this and fall back to plain HTTP
 * long-polling, which works almost everywhere.
 */
function createDb(): Firestore {
  try {
    return initializeFirestore(app, {
      experimentalAutoDetectLongPolling: true,
      // Keep long-polling requests short enough for proxies/CDNs that cut idle connections.
      experimentalLongPollingOptions: { timeoutSeconds: 25 },
    })
  } catch {
    // Already initialised (hot reload / second import) -> reuse the existing instance.
    return getFirestore(app)
  }
}

export const db = createDb()

// Configure Google Provider
export const googleProvider = new GoogleAuthProvider()
googleProvider.addScope("profile")
googleProvider.addScope("email")
// Set custom parameters for Google Sign-In popup
googleProvider.setCustomParameters({
  prompt: "select_account",
})
