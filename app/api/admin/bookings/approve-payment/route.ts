import { requireAdminUser } from '@/utils/supabase/server';
import { NextRequest, NextResponse } from 'next/server';
import { dispatchBookingNotifications } from '@/utils/notifications';

export async function POST(req: NextRequest) {
  try {
    const { supabase, unauthorizedResponse } = await requireAdminUser();
    if (unauthorizedResponse) return unauthorizedResponse;
    // `amount` from the browser is ignored: the amount always comes from the stored payment record.
    const { bookingId, logId, action, referenceNumber } = await req.json();

    if (!bookingId || !logId || !action) {
      return NextResponse.json(
        { error: 'Missing required fields: bookingId, logId, or action.' },
        { status: 400 }
      );
    }

    if (!['approved', 'rejected', 'failed'].includes(action)) {
      return NextResponse.json({ error: 'Invalid action.' }, { status: 400 });
    }

    // 1. Find the payment record. The history list sends either `tx_<transaction id>` or the id of
    //    a booking_audit_history row, which is matched to its payment by reference number.
    const isRawTx = typeof logId === 'string' && logId.startsWith('tx_');
    let transactionId: string | null = isRawTx ? logId.replace(/^tx_/, '') : null;
    let auditRef: string | null = referenceNumber || null;

    if (!isRawTx) {
      const { data: auditRow } = await supabase
        .from('booking_audit_history')
        .select('id, booking_id, status, reference_number')
        .eq('id', logId)
        .eq('booking_id', bookingId)
        .maybeSingle();

      if (!auditRow) {
        return NextResponse.json({ error: 'Payment record not found.' }, { status: 404 });
      }
      if (auditRow.status === 'approved' || auditRow.status === 'paid' || auditRow.status === 'rejected') {
        return NextResponse.json({ error: 'This payment has already been reviewed.' }, { status: 400 });
      }
      auditRef = auditRow.reference_number || auditRef;

      if (auditRef) {
        const { data: tx } = await supabase
          .from('payment_transactions')
          .select('id')
          .eq('booking_id', bookingId)
          .eq('reference_number', auditRef)
          .eq('status', 'pending')
          .order('created_at', { ascending: true })
          .limit(1)
          .maybeSingle();
        transactionId = tx?.id ?? null;
      }
    }

    if (!transactionId) {
      return NextResponse.json(
        { error: 'No pending payment record matches this entry. Adjust the booking amounts manually.' },
        { status: 404 }
      );
    }

    // 2. Mark the payment reviewed and, when approved, add it to amount_paid. Both happen in one
    //    database transaction, and only for a payment that is still pending, so it can't count twice.
    const newStatus = action === 'approved' ? 'paid' : action === 'failed' ? 'failed' : 'rejected';
    const { data: review, error: reviewErr } = await supabase.rpc('review_payment_transaction', {
      p_transaction_id: transactionId,
      p_new_status: newStatus,
    });

    if (reviewErr) {
      const alreadyDone = reviewErr.code === 'P0002';
      return NextResponse.json(
        { error: reviewErr.message || 'Could not review this payment.' },
        { status: alreadyDone ? 400 : 500 }
      );
    }

    const reviewedTx = (review as any)?.transaction;
    auditRef = reviewedTx?.reference_number || auditRef;

    // 3. Keep the guest-facing history in step
    const auditStatus = action === 'approved' ? 'approved' : 'rejected';
    if (!isRawTx) {
      await supabase.from('booking_audit_history').update({ status: auditStatus }).eq('id', logId);
    } else if (auditRef) {
      await supabase
        .from('booking_audit_history')
        .update({ status: auditStatus })
        .eq('booking_id', bookingId)
        .eq('reference_number', auditRef)
        .eq('status', 'pending_approval');
    }

    if (action !== 'approved') {
      const { data: booking } = await supabase
        .from('bookings')
        .select('*, villas(name, address)')
        .eq('id', bookingId)
        .single();
      return NextResponse.json({
        success: true,
        message: 'Payment declined.',
        updatedBooking: booking,
        status: 'rejected',
      });
    }

    // 4. Catering is confirmed once enough verified money has come in
    {
      const { data: booking } = await supabase
        .from('bookings')
        .select('package_option, amount_paid, catering_required_amount, catering_status')
        .eq('id', bookingId)
        .single();

      if (
        booking?.package_option === 'with_catering' &&
        booking.catering_status !== 'confirmed' &&
        Number(booking.amount_paid || 0) >= Number(booking.catering_required_amount || 0)
      ) {
        await supabase
          .from('bookings')
          .update({ catering_status: 'confirmed', updated_at: new Date().toISOString() })
          .eq('id', bookingId);
      }
    }

    {
      const { data: updatedBooking, error: updateErr } = await supabase
        .from('bookings')
        .select('*, villas(name, address)')
        .eq('id', bookingId)
        .single();

      if (updateErr) throw updateErr;

      // Dispatch booking updated notification
      if (updatedBooking) {
        try {
          await dispatchBookingNotifications({
            bookingId: updatedBooking.id,
            guestId: updatedBooking.guest_id,
            eventType: 'booking_updated',
            customerName: updatedBooking.customer_name,
            customerPhone: updatedBooking.customer_phone,
            customerEmail: updatedBooking.email,
            villaName: updatedBooking.villas?.name || 'Joy Events Venue',
            villaAddress: updatedBooking.villas?.address,
            eventDate: updatedBooking.event_date,
            endDate: updatedBooking.end_date,
            slotAssignment: updatedBooking.slot_assignment,
            packageOption: updatedBooking.package_option,
            paxCount: Number(updatedBooking.pax_count || 1),
            includeOvernight: Boolean(updatedBooking.include_overnight),
            overnightPaxCount: Number(updatedBooking.overnight_pax_count || 0),
            totalPrice: Number(updatedBooking.total_price || 0),
            amountPaid: Number(updatedBooking.amount_paid || 0),
            remainingBalance: Number(updatedBooking.remaining_balance || 0),
            requiredDepositPercent: Number(updatedBooking.required_deposit_percent || 50),
            requiredDepositAmount: Number(updatedBooking.required_deposit_amount || 0),
            paymentGateway: updatedBooking.payment_gateway,
            paymentChannel: updatedBooking.payment_channel,
            paymentMode: updatedBooking.payment_mode,
            accountName: updatedBooking.account_name,
            referenceNumber: updatedBooking.reference_number,
            status: updatedBooking.status,
            cateringStatus: updatedBooking.catering_status,
            cateringRequiredAmount: Number(updatedBooking.catering_required_amount || 0),
            cateringDeadlineDate: updatedBooking.catering_deadline_date,
          });
        } catch (notifErr) {
          console.error('Failed to dispatch payment notification:', notifErr);
        }
      }

      return NextResponse.json({
        success: true,
        message: 'Payment approved and applied to booking balance.',
        updatedBooking,
        status: 'approved',
      });
    }
  } catch (error: any) {
    console.error('approve-payment error:', error);
    return NextResponse.json({ error: error.message || 'Server error' }, { status: 500 });
  }
}

