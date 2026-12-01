# Signup troubleshooting

## Signup succeeds but you cannot sign in

When email confirmation is enabled in Supabase Auth, users must confirm their address before
signing in. Check the confirmation email and the Supabase Auth user list. For local testing, add
the local app URL to the Supabase Auth redirect allowlist.

## Supabase is not configured

Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in your local environment and
Vercel. For admin account deletion and balance management, also set the server-only
`SUPABASE_SERVICE_ROLE_KEY`. Redeploy Vercel after changing environment variables.

## Profile setup fails after signup

Run the SQL migration in `supabase/migrations/20261201000000_initial_schema.sql` against the new
project. It creates the profile table, auth-user trigger, RLS policies, storage buckets, and
transaction RPCs. Review Supabase **Logs → Postgres/Auth** for permission or schema errors.

## Google admin sign-in fails

Enable the Google provider in Supabase Auth and add the Supabase callback URL to the Google OAuth
client. Add the production and preview app URLs to Supabase's redirect allowlist. Only addresses
listed in `lib/admin-emails.ts` can access the admin portal.

## User-friendly errors

The app reports invalid credentials, unconfirmed email, weak passwords, duplicate signup, network,
and database configuration errors with actionable messages. Check the browser console and Supabase
logs for the corresponding request details.
