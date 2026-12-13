import { createHash } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { InsightsBooking, InsightsPayload, InsightsPayment } from '@/utils/insights';

/**
 * Rows for the admin Insights page. The page does the maths, so its filters respond instantly.
 * Phone numbers never leave the server: each guest gets a one-way key, enough to count returning guests.
 */
function guestKey(phone: string | null | undefined): string | null {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 7) return null;
  // Last 10 digits, so 0917..., 63917... and +63917... count as the same guest
  return createHash('sha256').update(digits.slice(-10)).digest('hex').slice(0, 16);
}

type BookingRow = {
  id: string;
  villa_id: string;
  customer_name: string | null;
  customer_phone: string | null;
  event_date: string;
  end_date: string | null;
  slot_assignment: string | null;
  package_option: string | null;
  pax_count: number | null;
  total_price: number | string | null;
  amount_paid: number | string | null;
  status: string;
  catering_status: string | null;
  catering_required_amount: number | string | null;
  catering_deadline_date: string | null;
  is_forfeited: boolean | null;
  refund_status: string | null;
  created_at: string;
  cancelled_at: string | null;
};

type PaymentRow = {
  booking_id: string;
  amount: number | string | null;
  status: string | null;
  phase: string | null;
  payment_channel: string | null;
  created_at: string;
};

export async function loadInsightsPayload(supabase: SupabaseClient): Promise<InsightsPayload> {
  const [villasRes, bookingsRes, paymentsRes, settingsRes] = await Promise.all([
    supabase.from('villas').select('id, name').order('name'),
    supabase
      .from('bookings')
      .select(
        'id, villa_id, customer_name, customer_phone, event_date, end_date, slot_assignment, package_option, pax_count, total_price, amount_paid, status, catering_status, catering_required_amount, catering_deadline_date, is_forfeited, refund_status, created_at, cancelled_at'
      ),
    supabase
      .from('payment_transactions')
      .select('booking_id, amount, status, phase, payment_channel, created_at'),
    supabase
      .from('system_settings')
      .select('catering_required_amount, catering_deadline_days')
      .eq('id', 'default')
      .maybeSingle(),
  ]);

  if (villasRes.error) throw villasRes.error;
  if (bookingsRes.error) throw bookingsRes.error;
  if (paymentsRes.error) throw paymentsRes.error;

  const bookings: InsightsBooking[] = ((bookingsRes.data || []) as BookingRow[]).map((b) => ({
    id: b.id,
    villaId: b.villa_id,
    guestName: b.customer_name || 'Guest',
    guestKey: guestKey(b.customer_phone),
    eventDate: b.event_date,
    endDate: b.end_date,
    slot: b.slot_assignment,
    packageOption: b.package_option,
    pax: Number(b.pax_count) || 0,
    total: Number(b.total_price) || 0,
    paid: Number(b.amount_paid) || 0,
    status: b.status,
    cateringStatus: b.catering_status,
    cateringRequired: Number(b.catering_required_amount) || 0,
    cateringDeadline: b.catering_deadline_date,
    isForfeited: Boolean(b.is_forfeited),
    refundStatus: b.refund_status,
    createdAt: b.created_at,
    cancelledAt: b.cancelled_at,
  }));

  const payments: InsightsPayment[] = ((paymentsRes.data || []) as PaymentRow[]).map((p) => ({
    bookingId: p.booking_id,
    amount: Number(p.amount) || 0,
    status: p.status || '',
    phase: p.phase || '',
    channel: p.payment_channel || '',
    createdAt: p.created_at,
  }));

  const payload: InsightsPayload = {
    villas: (villasRes.data || []).map((v) => ({ id: v.id as string, name: v.name as string })),
    bookings,
    payments,
    settings: {
      cateringRequiredAmount: Number(settingsRes.data?.catering_required_amount ?? 10000),
      cateringDeadlineDays: Number(settingsRes.data?.catering_deadline_days ?? 7),
    },
  };

  return payload;
}
