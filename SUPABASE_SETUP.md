# Supabase setup

## 1. Create the project

Create a new Supabase project and open its SQL Editor. Run the migration at
[`supabase/migrations/20261201000000_initial_schema.sql`](./supabase/migrations/20261201000000_initial_schema.sql)
to create the application tables, row-level security and Storage policies, private file buckets, and
transactional functions.

The migration configures the approved administrator email addresses in
`public.is_admin()`. Keep that function in sync with `lib/admin-emails.ts` if you change the allowlist.

If the project is already set up, run this once in the Supabase SQL Editor to update the database
allowlist and grant the role to the existing, confirmed Google account. The update only grants the
role when that account has signed in through Google and its email is confirmed:

```sql
begin;

create or replace function public.is_admin()
returns boolean
language sql
stable
as $$
  select auth.jwt() -> 'app_metadata' ->> 'role' = 'admin'
    and lower(coalesce(auth.jwt() ->> 'email', '')) in (
      'empiredigitalsworldwide@gmail.com',
      'bigdrem35@gmail.com',
      'bigdrem292@gmail.com'
    );
$$;

create or replace function public.assign_admin_role_to_google_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if lower(coalesce(new.email, '')) in (
    'empiredigitalsworldwide@gmail.com',
    'bigdrem35@gmail.com',
    'bigdrem292@gmail.com'
  ) and new.raw_app_meta_data ->> 'provider' = 'google' and new.email_confirmed_at is not null then
    new.raw_app_meta_data := coalesce(new.raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'::jsonb;
  end if;
  return new;
end;
$$;

update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'::jsonb
where lower(coalesce(email, '')) = 'bigdrem292@gmail.com'
  and raw_app_meta_data ->> 'provider' = 'google'
  and email_confirmed_at is not null;

commit;
```

Verify the account in the SQL Editor. Expect `provider = google`, `email_confirmed = true`,
`role = admin`, and `allowlisted = true`. If the update above affected no row, sign in with that
Google account first and rerun it. Then sign out and back in so Supabase issues a fresh token with the
admin role.

```sql
select
  id,
  email,
  email_confirmed_at is not null as email_confirmed,
  raw_app_meta_data ->> 'provider' as provider,
  raw_app_meta_data ->> 'role' as role,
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
the migration.
