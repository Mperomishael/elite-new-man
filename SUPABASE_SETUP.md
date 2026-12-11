# Supabase setup

## 1. Create the project

Create a new Supabase project and open its SQL Editor. Run the migration at
[`supabase/migrations/20261201000000_initial_schema.sql`](./supabase/migrations/20261201000000_initial_schema.sql)
to create the application tables, row-level security and Storage policies, private file buckets, and
transactional functions.

The migration configures the approved administrator email addresses in
`public.is_admin()`. Admin access requires an allowlisted email and a Google identity in the
Supabase auth metadata. Keep the SQL function in sync with `lib/admin-emails.ts` if you change the
allowlist.

If the project is already set up, run this once in the Supabase SQL Editor to update the database
allowlist and provider-based admin check:

```sql
begin;

create or replace function public.is_admin()
returns boolean
language sql
stable
as $$
  select (
      auth.jwt() -> 'app_metadata' ->> 'provider' = 'google'
      or coalesce(auth.jwt() -> 'app_metadata' -> 'providers', '[]'::jsonb) ? 'google'
    )
    and lower(coalesce(auth.jwt() ->> 'email', '')) in (
      'empiredigitalsworldwide@gmail.com',
      'bigdrem35@gmail.com',
      'bigdrem292@gmail.com'
    );
$$;

drop trigger if exists assign_admin_role_before_auth_user_created on auth.users;
drop function if exists public.assign_admin_role_to_google_user();

commit;
```

Verify the account in the SQL Editor. Expect `google_provider = true` and `allowlisted = true`.
Sign in to the app with that Google account after applying the SQL changes.

```sql
select
  id,
  email,
  raw_app_meta_data ->> 'provider' as provider,
  coalesce(raw_app_meta_data -> 'providers', '[]'::jsonb) as providers,
  (
    raw_app_meta_data ->> 'provider' = 'google'
    or coalesce(raw_app_meta_data -> 'providers', '[]'::jsonb) ? 'google'
  ) as google_provider,
  lower(email) in (
    'empiredigitalsworldwide@gmail.com',
    'bigdrem35@gmail.com',
    'bigdrem292@gmail.com'
  ) as allowlisted
from auth.users
where lower(coalesce(email, '')) = 'bigdrem292@gmail.com';
```

## 2. Configure authentication

- Enable Email and Google providers under **Authentication → Sign In / Providers**.
- Admin access is provisioned only for the allowlisted Google accounts; users signing up with email
  and password do not gain admin access, even if they enter an allowlisted address.
- Set the site URL to your production domain and add the Vercel preview/production URLs under
  **Authentication → URL Configuration → Redirect URLs**. Google OAuth must also list the Supabase
  callback URL shown by the provider setup.
- Set the email confirmation and SMTP settings appropriate for your launch. With email confirmation
  enabled, new users must confirm their email before signing in.

## 3. Add Vercel environment variables

Add these values for every Vercel environment (Production, Preview, and Development as needed), then
redeploy:

| Variable | Supabase location | Used for |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Project Settings → API → Project URL | Browser and server API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Project Settings → API → anon/public key | Browser authentication and RLS-protected queries |
| `SUPABASE_SERVICE_ROLE_KEY` | Project Settings → API → service_role key | Server-only account deletion and admin balance updates |

Never expose or prefix the service-role key with `NEXT_PUBLIC_`. It bypasses row-level security and
must only exist in the Vercel server environment. `.env.example` lists the variable names.

## 4. Set up private file storage

The migration creates private `kyc-documents` and `deposit-proofs` buckets with a 5 MB limit and
PNG/JPEG/PDF MIME allowlist. Storage policies restrict user uploads and access to their own folder;
admins can review documents and deposit proofs using temporary signed URLs.

## 5. Verify the deployment

After redeploying, test email signup/confirmation, password reset, Google admin sign-in, a test KYC
upload, and the admin dashboard. Supabase Realtime is enabled for the tables used by live views in
the migration. Approved admins share the same Supabase data; saved changes to users, wallet settings,
transactions, onboarding, deposits, withdrawals, KYC, and support messages should refresh across
their open admin panels. All admin deployments must use the same Supabase project, and the project
must have those tables in the `supabase_realtime` publication.
