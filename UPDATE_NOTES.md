# Deployment notes

- Follow [`SUPABASE_SETUP.md`](./SUPABASE_SETUP.md) to create the project, apply the database
  migration, configure authentication, and set Vercel variables.
- `SUPABASE_SERVICE_ROLE_KEY` is server-only; never expose it with a `NEXT_PUBLIC_` prefix.
- Admin actions are restricted to addresses in `lib/admin-emails.ts` and checked again by the
  server API and database policies.
- Deleting a user removes their authentication account, profile, transactions, KYC records and
  files, activities, and support messages. Deposit and withdrawal requests remain for audit history.
- The Smartsupp widget can be configured with `NEXT_PUBLIC_SMARTSUPP_KEY`.
- `lib/countries.ts` supplies country options used by signup, settings, and bank forms.
