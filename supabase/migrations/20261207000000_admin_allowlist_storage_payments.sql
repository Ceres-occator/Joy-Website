-- =============================================================================
-- 1. Admin allowlist
--
-- Until now every policy granted admin rights to *any* signed-in account
-- ("auth.uid() IS NOT NULL"), so anyone able to create an account was an admin.
-- Admin rights now come from public.admin_users. Add or remove admins with:
--   insert into public.admin_users (user_id, email)
--     select id, email from auth.users where email = 'someone@example.com';
--   delete from public.admin_users where email = 'someone@example.com';
-- =============================================================================

create table if not exists public.admin_users (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  email      text,
  created_at timestamptz not null default now()
);

alter table public.admin_users enable row level security;

revoke all on public.admin_users from anon, authenticated;
grant select on public.admin_users to authenticated;

-- A signed-in user can only see their own row, which is all is_admin() needs.
drop policy if exists admin_users_select_own on public.admin_users;
create policy admin_users_select_own on public.admin_users
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Seed: every account that existed when the allowlist was introduced (owner's decision).
insert into public.admin_users (user_id, email)
select id, email from auth.users
on conflict (user_id) do nothing;

-- SECURITY INVOKER on purpose: it reads admin_users through the policy above,
-- so it does not need elevated rights (and is not flagged by the linter).
create or replace function public.is_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1 from public.admin_users where user_id = (select auth.uid())
  );
$$;

revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated, service_role;

-- Switch every "any signed-in user" policy to the allowlist, keeping names, commands and roles.
do $$
declare
  p record;
  signed_in constant text := '(( SELECT auth.uid() AS uid) IS NOT NULL)';
  admin_check constant text := '(select public.is_admin())';
begin
  for p in
    select schemaname, tablename, policyname, cmd, qual, with_check
    from pg_policies
    where schemaname in ('public', 'storage')
      and (qual = signed_in or with_check = signed_in)
  loop
    if p.cmd = 'INSERT' then
      execute format('alter policy %I on %I.%I with check (%s)',
        p.policyname, p.schemaname, p.tablename, admin_check);
    elsif p.cmd in ('SELECT', 'DELETE') then
      execute format('alter policy %I on %I.%I using (%s)',
        p.policyname, p.schemaname, p.tablename, admin_check);
    else
      execute format('alter policy %I on %I.%I using (%s) with check (%s)',
        p.policyname, p.schemaname, p.tablename, admin_check, admin_check);
    end if;
  end loop;
end $$;

-- admin_settings had RLS on but no policies (linter 0008). Admin-only access.
drop policy if exists admin_settings_admin_all on public.admin_settings;
create policy admin_settings_admin_all on public.admin_settings
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- =============================================================================
-- 2. Storage
--
-- booking-attachments holds customer government IDs and payment receipts, plus
-- the payment QR codes. It was public, so any file could be opened by anyone
-- who had or guessed its path. It is now private:
--   * customers may only upload into receipts/ and ids/
--   * admins may read and upload anything (the app uses signed links)
--   * anyone may read qr_codes/ (shown on the payment pages via signed links)
-- property-listings (villa photos) let anyone upload, replace and delete files.
-- Reads stay public; writes are admin-only.
-- =============================================================================

update storage.buckets set public = false where id = 'booking-attachments';

drop policy if exists "Allow public anonymous uploads j845do_0" on storage.objects;
drop policy if exists booking_attachments_customer_upload on storage.objects;
drop policy if exists booking_attachments_admin_upload on storage.objects;
drop policy if exists booking_attachments_admin_read on storage.objects;
drop policy if exists booking_attachments_public_qr_read on storage.objects;

create policy booking_attachments_customer_upload
  on storage.objects for insert to anon, authenticated
  with check (
    bucket_id = 'booking-attachments'
    and (storage.foldername(name))[1] in ('receipts', 'ids')
  );

create policy booking_attachments_admin_upload
  on storage.objects for insert to authenticated
  with check (bucket_id = 'booking-attachments' and (select public.is_admin()));

create policy booking_attachments_admin_read
  on storage.objects for select to authenticated
  using (bucket_id = 'booking-attachments' and (select public.is_admin()));

create policy booking_attachments_public_qr_read
  on storage.objects for select to anon, authenticated
  using (
    bucket_id = 'booking-attachments'
    and (storage.foldername(name))[1] = 'qr_codes'
  );

drop policy if exists "Allow public inserts on property listings" on storage.objects;
drop policy if exists "Allow public updates on property listings" on storage.objects;
drop policy if exists "Allow public deletions on property listings" on storage.objects;
drop policy if exists property_listings_admin_insert on storage.objects;
drop policy if exists property_listings_admin_update on storage.objects;
drop policy if exists property_listings_admin_delete on storage.objects;

create policy property_listings_admin_insert
  on storage.objects for insert to authenticated
  with check (bucket_id = 'property-listings' and (select public.is_admin()));

create policy property_listings_admin_update
  on storage.objects for update to authenticated
  using (bucket_id = 'property-listings' and (select public.is_admin()))
  with check (bucket_id = 'property-listings' and (select public.is_admin()));

create policy property_listings_admin_delete
  on storage.objects for delete to authenticated
  using (bucket_id = 'property-listings' and (select public.is_admin()));

-- =============================================================================
-- 3. Payments count only once an admin confirms them
--
-- bookings.amount_paid now means "money an admin has verified". A customer's
-- payment (first payment or a later top-up) is stored as a pending row in
-- payment_transactions and added to amount_paid exactly once, when an admin
-- approves it. This function does both steps in one transaction, so a double
-- click or two admins approving at once cannot count a payment twice.
-- =============================================================================

create or replace function public.review_payment_transaction(
  p_transaction_id uuid,
  p_new_status text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tx public.payment_transactions%rowtype;
  v_booking public.bookings%rowtype;
  v_paid numeric;
begin
  if not (select public.is_admin()) then
    raise exception 'Only admins can review payments.' using errcode = '42501';
  end if;

  if p_new_status not in ('paid', 'verified', 'rejected', 'failed') then
    raise exception 'Invalid payment status: %', p_new_status;
  end if;

  update public.payment_transactions
     set status = p_new_status, updated_at = now()
   where id = p_transaction_id and status = 'pending'
  returning * into v_tx;

  if not found then
    raise exception 'This payment has already been reviewed or does not exist.' using errcode = 'P0002';
  end if;

  if p_new_status in ('paid', 'verified') then
    select * into v_booking from public.bookings where id = v_tx.booking_id for update;
    v_paid := coalesce(v_booking.amount_paid, 0) + v_tx.amount;

    update public.bookings
       set amount_paid = v_paid,
           remaining_balance = greatest(0, coalesce(total_price, 0) - v_paid),
           payment_mode = case when v_paid >= coalesce(total_price, 0) then 'full' else 'half' end,
           updated_at = now()
     where id = v_tx.booking_id
    returning * into v_booking;
  else
    select * into v_booking from public.bookings where id = v_tx.booking_id;
  end if;

  return jsonb_build_object('transaction', to_jsonb(v_tx), 'booking', to_jsonb(v_booking));
end;
$$;

revoke execute on function public.review_payment_transaction(uuid, text) from public, anon;
grant execute on function public.review_payment_transaction(uuid, text) to authenticated, service_role;

-- Bookings still awaiting verification were created under the old rule, where the
-- customer's first payment counted as paid immediately. Take those unverified
-- amounts back out so approving them adds the money once, not twice.
update public.bookings b
   set amount_paid = greatest(0, coalesce(b.amount_paid, 0) - p.pending_sum),
       remaining_balance = greatest(0, coalesce(b.total_price, 0)
                                       - greatest(0, coalesce(b.amount_paid, 0) - p.pending_sum)),
       updated_at = now()
  from (
    select booking_id, sum(amount) as pending_sum
      from public.payment_transactions
     where status = 'pending' and phase in ('downpayment', 'full_payment')
     group by booking_id
  ) p
 where b.id = p.booking_id
   and b.status = 'pending_verification';

-- =============================================================================
-- 4. Functions the app no longer calls
-- create_secure_booking accepted a client-supplied price; bookings are now created
-- by the server route. PayMongo was removed from the app.
-- =============================================================================

revoke execute on function public.create_secure_booking(jsonb) from public, anon, authenticated;
revoke execute on function public.attach_paymongo_checkout_session(uuid, text, text, text, numeric, text) from public, anon, authenticated;
