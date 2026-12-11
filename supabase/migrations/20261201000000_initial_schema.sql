create extension if not exists pgcrypto;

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

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  first_name text not null default '',
  last_name text not null default '',
  username text not null default '',
  email text not null default '',
  phone text not null default '',
  currency text not null default 'USD - US Dollar',
  country text not null default '',
  address text,
  balance numeric(18, 2) not null default 0 check (balance >= 0),
  profit_balance numeric(18, 2) not null default 0 check (profit_balance >= 0),
  kyc_documents text[] not null default '{}',
  kyc_status text not null default 'not-started'
    check (kyc_status in ('not-started', 'pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  display_name text not null default '',
  onboarding_completed boolean not null default false
);

create table public.transactions (
  id text primary key default ('TXN-' || gen_random_uuid()::text),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null check (type in ('buy', 'sell', 'deposit', 'withdraw', 'transfer')),
  amount numeric(18, 2) not null check (amount >= 0),
  currency text not null,
  status text not null check (status in ('pending', 'completed', 'failed', 'rejected')),
  timestamp timestamptz not null default now(),
  description text not null default '',
  receipt_url text,
  wallet_address text,
  proof_screenshot text
);

create table public.activities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  username text not null default '',
  type text not null,
  description text not null,
  amount numeric(18, 2),
  previous_value text,
  new_value text,
  created_at timestamptz not null default now()
);

create table public.kyc_documents (
  id text primary key default ('KYC-' || gen_random_uuid()::text),
  user_id uuid not null references auth.users(id) on delete cascade,
  username text not null default '',
  document_path text not null,
  uploaded_at bigint not null default ((extract(epoch from now()) * 1000)::bigint),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  approved_by text,
  approved_at bigint,
  rejection_reason text
);

create table public.deposit_requests (
  id text primary key default ('DEPOSIT-' || gen_random_uuid()::text),
  transaction_id text not null,
  user_id uuid references auth.users(id) on delete set null,
  username text not null,
  amount numeric(18, 2) not null check (amount > 0),
  currency text not null check (currency in ('BTC', 'USDT', 'XRP', 'ETH', 'BANK')),
  proof_screenshot text not null default '',
  status text not null default 'pending' check (status in ('pending', 'completed', 'rejected')),
  requested_at timestamptz not null default now(),
  processed_at timestamptz,
  processed_by text
);

create table public.withdrawal_requests (
  id text primary key default ('WD-' || gen_random_uuid()::text),
  user_id uuid references auth.users(id) on delete set null,
  username text not null,
  amount numeric(18, 2) not null check (amount > 0),
  crypto text not null,
  wallet_address text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'completed')),
  requested_at timestamptz not null default now(),
  processed_at timestamptz,
  processed_by text
);

create table public.support_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  username text not null default '',
  message text not null,
  subject text,
  timestamp timestamptz not null default now(),
  is_admin_reply boolean not null default false,
  sent_by text
);

create table public.referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references auth.users(id) on delete cascade,
  referred_user_id uuid references auth.users(id) on delete set null,
  referred_username text not null default '',
  referred_email text not null default '',
  referral_date timestamptz not null default now(),
  status text not null default 'active' check (status in ('active', 'inactive')),
  earnings numeric(18, 2) not null default 0
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  description text not null default '',
  source text not null default '',
  category text not null default 'market',
  symbol text,
  change_percent numeric,
  type text not null default 'news',
  timestamp timestamptz not null default now(),
  is_read boolean not null default false,
  data jsonb
);

create table public.user_metadata (
  user_id uuid primary key references auth.users(id) on delete cascade,
  message_count integer not null default 0,
  updated_at timestamptz not null default now()
);

create or replace function public.increment_message_count(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is distinct from p_user_id then raise exception 'User access required'; end if;
  insert into public.user_metadata (user_id, message_count, updated_at)
  values (p_user_id, 1, now())
  on conflict (user_id) do update set
    message_count = public.user_metadata.message_count + 1,
    updated_at = now();
end;
$$;

create table public.wallet_settings (
  id integer primary key check (id = 1),
  btc_address text not null default '',
  btc_tag text not null default '',
  usdt_address text not null default '',
  usdt_tag text not null default '',
  xrp_address text not null default '',
  xrp_tag text not null default '',
  eth_address text not null default '',
  eth_tag text not null default '',
  bank_details jsonb,
  whatsapp_number text,
  support_phone text,
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);

create index transactions_user_timestamp_idx on public.transactions(user_id, timestamp desc);
create index activities_user_created_idx on public.activities(user_id, created_at desc);
create index kyc_documents_user_idx on public.kyc_documents(user_id);
create index deposit_requests_status_idx on public.deposit_requests(status);
create index withdrawal_requests_status_idx on public.withdrawal_requests(status);
create index support_messages_user_timestamp_idx on public.support_messages(user_id, timestamp);
create index referrals_referrer_idx on public.referrals(referrer_id);
create index notifications_user_timestamp_idx on public.notifications(user_id, timestamp desc);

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

create trigger assign_admin_role_before_auth_user_created
  before insert on auth.users
  for each row execute procedure public.assign_admin_role_to_google_user();

create or replace function public.create_profile_for_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  metadata jsonb := new.raw_user_meta_data;
  full_name text := coalesce(metadata ->> 'full_name', metadata ->> 'name', '');
begin
  insert into public.profiles (id, first_name, last_name, username, email, phone, currency, country, address, display_name)
  values (
    new.id,
    coalesce(metadata ->> 'firstName', split_part(full_name, ' ', 1), ''),
    coalesce(metadata ->> 'lastName', ''),
    coalesce(metadata ->> 'username', split_part(new.email, '@', 1), ''),
    coalesce(new.email, ''),
    coalesce(metadata ->> 'phone', new.phone, ''),
    coalesce(metadata ->> 'currency', 'USD - US Dollar'),
    coalesce(metadata ->> 'country', ''),
    metadata ->> 'address',
    full_name
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.create_profile_for_new_auth_user();

alter table public.profiles enable row level security;
alter table public.transactions enable row level security;
alter table public.activities enable row level security;
alter table public.kyc_documents enable row level security;
alter table public.deposit_requests enable row level security;
alter table public.withdrawal_requests enable row level security;
alter table public.support_messages enable row level security;
alter table public.referrals enable row level security;
alter table public.notifications enable row level security;
alter table public.user_metadata enable row level security;
alter table public.wallet_settings enable row level security;

create policy "Profiles are visible to their owner and admins" on public.profiles
  for select to authenticated using (id = (select auth.uid()) or (select public.is_admin()));
create policy "Users can create their own profile" on public.profiles
  for insert to authenticated with check (id = (select auth.uid()));
create policy "Users and admins can update profile details" on public.profiles
  for update to authenticated using (id = (select auth.uid()) or (select public.is_admin()))
  with check (id = (select auth.uid()) or (select public.is_admin()));
revoke update on public.profiles from authenticated;
grant update (first_name, last_name, username, phone, currency, country, address, display_name, onboarding_completed)
  on public.profiles to authenticated;

grant select, insert on public.profiles to authenticated;
grant select on public.transactions, public.deposit_requests, public.withdrawal_requests,
  public.support_messages, public.referrals, public.notifications, public.user_metadata,
  public.wallet_settings to authenticated;
grant select, insert on public.activities to authenticated;
grant select, insert, update, delete on public.kyc_documents to authenticated;
grant insert on public.support_messages to authenticated;
grant update on public.notifications to authenticated;
grant insert on public.notifications to authenticated;
grant insert, update on public.wallet_settings to authenticated;

create policy "Transactions are visible to their owner and admins" on public.transactions
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy "Activities are visible to their owner and admins" on public.activities
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy "Users can create their own activities" on public.activities
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Admins can record user activities" on public.activities
  for insert to authenticated with check ((select public.is_admin()));
create policy "KYC records are visible to their owner and admins" on public.kyc_documents
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy "Users can submit their own KYC records" on public.kyc_documents
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Admins can review KYC records" on public.kyc_documents
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "Admins can delete KYC records" on public.kyc_documents
  for delete to authenticated using ((select public.is_admin()));

create or replace function public.set_kyc_pending()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set kyc_status = 'pending' where id = new.user_id;
  return new;
end;
$$;

create trigger on_kyc_document_created
  after insert on public.kyc_documents
  for each row execute procedure public.set_kyc_pending();

create or replace function public.review_kyc_document(
  p_document_id text,
  p_status text,
  p_admin_id text,
  p_rejection_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  document public.kyc_documents%rowtype;
begin
  if not (select public.is_admin()) then raise exception 'Admin access required'; end if;
  if p_status not in ('approved', 'rejected') then raise exception 'Invalid KYC status'; end if;
  select * into document from public.kyc_documents where id = p_document_id for update;
  if not found then raise exception 'KYC document not found'; end if;
  update public.kyc_documents set
    status = p_status,
    approved_by = p_admin_id,
    approved_at = (extract(epoch from now()) * 1000)::bigint,
    rejection_reason = p_rejection_reason
  where id = p_document_id;
  update public.profiles set kyc_status = p_status where id = document.user_id;
  insert into public.activities (user_id, username, type, description)
  values (document.user_id, document.username, 'kyc_approved', 'KYC verification ' || p_status);
end;
$$;

create policy "Deposit requests are visible to owners and admins" on public.deposit_requests
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy "Withdrawal requests are visible to owners and admins" on public.withdrawal_requests
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy "Support messages are visible to participants and admins" on public.support_messages
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy "Users can send support messages" on public.support_messages
  for insert to authenticated with check (user_id = (select auth.uid()) and not is_admin_reply);
create policy "Admins can reply to support messages" on public.support_messages
  for insert to authenticated with check ((select public.is_admin()) and is_admin_reply);
create policy "Referrals are visible to their referrer and admins" on public.referrals
  for select to authenticated using (referrer_id = (select auth.uid()) or (select public.is_admin()));
create policy "Notifications are visible to their owner and admins" on public.notifications
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy "Users can create their own notifications" on public.notifications
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Users can mark their notifications read" on public.notifications
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Users can read their own metadata" on public.user_metadata
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Authenticated users can read wallet settings" on public.wallet_settings
  for select to authenticated using (true);
create policy "Admins can manage wallet settings" on public.wallet_settings
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('kyc-documents', 'kyc-documents', false, 5242880, array['image/png', 'image/jpeg', 'application/pdf'])
on conflict (id) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('deposit-proofs', 'deposit-proofs', false, 5242880, array['image/png', 'image/jpeg', 'application/pdf'])
on conflict (id) do nothing;

create policy "Owners and admins can read KYC files" on storage.objects
  for select to authenticated using (
    bucket_id = 'kyc-documents'
    and (name like (auth.uid()::text || '/%') or (select public.is_admin()))
  );
create policy "Users can upload their own KYC files" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'kyc-documents' and name like (auth.uid()::text || '/%')
  );
create policy "Owners and admins can delete KYC files" on storage.objects
  for delete to authenticated using (
    bucket_id = 'kyc-documents'
    and (name like (auth.uid()::text || '/%') or (select public.is_admin()))
  );
create policy "Owners and admins can read deposit proofs" on storage.objects
  for select to authenticated using (
    bucket_id = 'deposit-proofs'
    and (name like (auth.uid()::text || '/%') or (select public.is_admin()))
  );
create policy "Users can upload their own deposit proofs" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'deposit-proofs' and name like (auth.uid()::text || '/%')
  );
create policy "Admins can delete deposit proofs" on storage.objects
  for delete to authenticated using (bucket_id = 'deposit-proofs' and (select public.is_admin()));

create or replace function public.execute_trade(p_type text, p_amount numeric, p_currency text, p_description text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_current_balance numeric;
  v_holdings numeric;
  next_balance numeric;
  transaction_id text := 'TXN-' || gen_random_uuid()::text;
begin
  if v_user_id is null or p_type not in ('buy', 'sell') or p_amount <= 0 then
    raise exception 'Invalid trade request';
  end if;
  select balance into v_current_balance from public.profiles where id = v_user_id for update;
  if v_current_balance is null then raise exception 'User profile not found'; end if;
  if p_type = 'sell' then
    select coalesce(sum(case when type = 'buy' then amount else -amount end), 0)
      into v_holdings
      from public.transactions
      where user_id = v_user_id and currency = p_currency and type in ('buy', 'sell');
    if v_holdings < p_amount then raise exception 'Insufficient holdings'; end if;
  end if;
  next_balance := case when p_type = 'buy' then v_current_balance - p_amount else v_current_balance + p_amount end;
  if next_balance < 0 then raise exception 'Insufficient balance'; end if;
  update public.profiles set balance = next_balance where id = v_user_id;
  insert into public.transactions (id, user_id, type, amount, currency, status, description)
  values (transaction_id, v_user_id, p_type, p_amount, p_currency, 'completed', p_description);
  return jsonb_build_object('balance', next_balance, 'transaction_id', transaction_id);
end;
$$;

create or replace function public.create_withdrawal_request(p_username text, p_amount numeric, p_crypto text, p_destination text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  user_id uuid := auth.uid();
  current_balance numeric;
  next_balance numeric;
  request_id text := 'WD-' || gen_random_uuid()::text;
  transaction_id text := 'TXN-' || gen_random_uuid()::text;
begin
  if user_id is null or p_amount < 100 or coalesce(p_destination, '') = '' then raise exception 'Invalid withdrawal request'; end if;
  select balance into current_balance from public.profiles where id = user_id for update;
  if current_balance is null or current_balance < p_amount then raise exception 'Insufficient balance'; end if;
  next_balance := current_balance - p_amount;
  update public.profiles set balance = next_balance where id = user_id;
  insert into public.withdrawal_requests (id, user_id, username, amount, crypto, wallet_address)
  values (request_id, user_id, p_username, p_amount, p_crypto, p_destination);
  insert into public.transactions (id, user_id, type, amount, currency, status, description)
  values (transaction_id, user_id, 'withdraw', p_amount, p_crypto, 'pending', 'Withdrawal request #' || request_id);
  return jsonb_build_object('id', request_id, 'balance', next_balance);
end;
$$;

create or replace function public.create_deposit_request(p_username text, p_amount numeric, p_currency text, p_proof_screenshot text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  user_id uuid := auth.uid();
  request_id text := 'DEPOSIT-' || gen_random_uuid()::text;
  transaction_id text := 'TXN-' || gen_random_uuid()::text;
begin
  if user_id is null or p_amount < 50 or p_currency not in ('BTC', 'USDT', 'XRP', 'BANK') then raise exception 'Invalid deposit request'; end if;
  if p_proof_screenshot <> '' and p_proof_screenshot not like user_id::text || '/%' then raise exception 'Invalid proof file path'; end if;
  insert into public.deposit_requests (id, transaction_id, user_id, username, amount, currency, proof_screenshot)
  values (request_id, transaction_id, user_id, p_username, p_amount, p_currency, p_proof_screenshot);
  insert into public.transactions (id, user_id, type, amount, currency, status, description, receipt_url, proof_screenshot)
  values (transaction_id, user_id, 'deposit', p_amount, p_currency, 'pending', 'Deposit request #' || request_id, p_proof_screenshot, p_proof_screenshot);
  return jsonb_build_object('id', request_id, 'transaction_id', transaction_id);
end;
$$;

create or replace function public.approve_deposit(p_request_id text, p_admin_id text, p_credit_amount numeric default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  deposit public.deposit_requests%rowtype;
  credit numeric;
begin
  if not (select public.is_admin()) then raise exception 'Admin access required'; end if;
  select * into deposit from public.deposit_requests where id = p_request_id for update;
  if not found or deposit.status <> 'pending' or deposit.user_id is null then raise exception 'Pending deposit not found'; end if;
  credit := coalesce(p_credit_amount, deposit.amount);
  if credit <= 0 then raise exception 'Invalid credit amount'; end if;
  update public.profiles set balance = balance + credit where id = deposit.user_id;
  update public.deposit_requests set status = 'completed', processed_at = now(), processed_by = p_admin_id where id = p_request_id;
  update public.transactions set status = 'completed' where id = deposit.transaction_id;
end;
$$;

create or replace function public.reject_deposit(p_request_id text, p_admin_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  deposit public.deposit_requests%rowtype;
begin
  if not (select public.is_admin()) then raise exception 'Admin access required'; end if;
  select * into deposit from public.deposit_requests where id = p_request_id for update;
  if not found or deposit.status <> 'pending' then raise exception 'Pending deposit not found'; end if;
  update public.deposit_requests set status = 'rejected', processed_at = now(), processed_by = p_admin_id where id = p_request_id;
  update public.transactions set status = 'rejected' where id = deposit.transaction_id;
end;
$$;

create or replace function public.approve_withdrawal(p_request_id text, p_admin_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  withdrawal public.withdrawal_requests%rowtype;
begin
  if not (select public.is_admin()) then raise exception 'Admin access required'; end if;
  select * into withdrawal from public.withdrawal_requests where id = p_request_id for update;
  if not found or withdrawal.status <> 'pending' then raise exception 'Pending withdrawal not found'; end if;
  update public.withdrawal_requests set status = 'completed', processed_at = now(), processed_by = p_admin_id where id = p_request_id;
  update public.transactions set status = 'completed'
    where user_id = withdrawal.user_id and description = 'Withdrawal request #' || p_request_id;
end;
$$;

grant execute on function public.execute_trade(text, numeric, text, text) to authenticated;
grant execute on function public.create_withdrawal_request(text, numeric, text, text) to authenticated;
grant execute on function public.create_deposit_request(text, numeric, text, text) to authenticated;
grant execute on function public.approve_deposit(text, text, numeric) to authenticated;
grant execute on function public.reject_deposit(text, text) to authenticated;
grant execute on function public.approve_withdrawal(text, text) to authenticated;
grant execute on function public.review_kyc_document(text, text, text, text) to authenticated;
grant execute on function public.increment_message_count(uuid) to authenticated;

revoke execute on function public.execute_trade(text, numeric, text, text) from public, anon;
revoke execute on function public.create_withdrawal_request(text, numeric, text, text) from public, anon;
revoke execute on function public.create_deposit_request(text, numeric, text, text) from public, anon;
revoke execute on function public.approve_deposit(text, text, numeric) from public, anon;
revoke execute on function public.reject_deposit(text, text) from public, anon;
revoke execute on function public.approve_withdrawal(text, text) from public, anon;
revoke execute on function public.review_kyc_document(text, text, text, text) from public, anon;
revoke execute on function public.increment_message_count(uuid) from public, anon;

alter publication supabase_realtime add table public.profiles;
alter publication supabase_realtime add table public.transactions;
alter publication supabase_realtime add table public.activities;
alter publication supabase_realtime add table public.kyc_documents;
alter publication supabase_realtime add table public.deposit_requests;
alter publication supabase_realtime add table public.withdrawal_requests;
alter publication supabase_realtime add table public.support_messages;
alter publication supabase_realtime add table public.wallet_settings;
alter publication supabase_realtime add table public.notifications;
