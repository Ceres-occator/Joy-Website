-- Supabase linter 0011 (function_search_path_mutable). Applied 2026-12-07.
-- calculate_booking_quote refers to tables without a schema prefix, so pin it to public.
-- The other two already use public.* everywhere, so they can use an empty search_path.
alter function public.calculate_booking_quote(uuid, package_type, time_slot, day_type, integer, date, boolean, integer) set search_path = public;
alter function public.enforce_catering_deadlines() set search_path = '';
alter function public.evaluate_booking_cancellation(uuid, text) set search_path = '';
