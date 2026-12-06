-- =============================================================================
-- Server-only access to bookings, payments and guest lookups.
--
-- RUN THIS ONLY AFTER SUPABASE_SERVICE_ROLE_KEY is set in the server's .env and the
-- server has been restarted. The Next.js routes then do all of this work with the
-- secret key, so the public (anon) key no longer needs any of it.
--
-- What it closes:
--   * get_booking_secure returned a customer's full booking (name, phone, email)
--     to anyone guessing a 6-digit guest code, directly against Supabase with no
--     rate limit. Linter 0028/0029 flagged it and the other guest functions.
--   * The public role could insert bookings and payments directly, with any
--     price, bypassing the server's price calculation.
--   * Customers could upload straight into storage; uploads now go through
--     /api/booking/upload.
--
-- service_role keeps every permission it has; admins keep theirs through RLS.
-- =============================================================================

-- Guest functions: server (service_role) only
revoke execute on function public.get_villa_booked_slots(uuid) from public, anon, authenticated;
revoke execute on function public.get_booking_secure(uuid, text) from public, anon, authenticated;
revoke execute on function public.submit_guest_change_request(uuid, text, jsonb, text) from public, anon, authenticated;
revoke execute on function public.submit_guest_manual_installment(uuid, text, text, numeric, text, text, text) from public, anon, authenticated;

-- No direct writes from the public role
drop policy if exists bookings_anon_insert_only on public.bookings;
drop policy if exists payment_transactions_anon_insert on public.payment_transactions;
drop policy if exists booking_audit_history_anon_insert on public.booking_audit_history;
drop policy if exists booking_changes_approval_anon_insert on public.booking_changes_approval;

revoke insert on public.bookings from anon;
revoke insert on public.payment_transactions from anon;
revoke insert on public.booking_audit_history from anon;
revoke insert on public.booking_changes_approval from anon;

-- Customer uploads go through the server
drop policy if exists booking_attachments_customer_upload on storage.objects;
