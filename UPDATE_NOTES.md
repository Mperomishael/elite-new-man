# Update notes (Nov 2026)

## 1. Admin "Delete account" – one-time setup (required)
Deleting someone's Firebase *login* can only be done from a server. The new route
`/api/admin/delete-user` uses the Firebase Admin SDK and re-checks that the caller is a
verified admin (`lib/admin-emails.ts`) before deleting anything.

1. Firebase Console → Project settings → **Service accounts** → **Generate new private key** (downloads a JSON file).
2. In Vercel → Project → Settings → **Environment Variables** add ONE of:
   - `FIREBASE_SERVICE_ACCOUNT_KEY` = the whole JSON file contents (or the same JSON base64-encoded), **or**
   - `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` (copy the three values from the JSON).
3. Redeploy. Never commit the JSON file or put it in a `NEXT_PUBLIC_` variable.

What gets deleted: Firebase login, `users/{uid}` + its transactions, KYC documents, activity log, support messages.
Kept on purpose: `depositRequests` and `withdrawalRequests` (financial audit trail).
Admin accounts cannot be deleted from the panel.

## 2. Smartsupp
Already wired in `components/smartsupp-chat.tsx` (loaded from `app/layout.tsx`). It now:
- tells Smartsupp the customer's name, email, username, country and user id when logged in,
- hides the chat bubble inside `/admin`.
Optional: set `NEXT_PUBLIC_SMARTSUPP_KEY` in Vercel to change the key without editing code.

## 3. Firebase Console checks for users abroad
- Authentication → Settings → **Authorized domains**: your live domain(s) must be listed (not just `localhost`).
- Firestore: keep one database region; the app now falls back to HTTP long-polling automatically on bad networks.

## 4. Countries
`lib/countries.ts` holds all 249 ISO countries/territories + Kosovo. Used by signup, Settings and the admin bank-details form.
