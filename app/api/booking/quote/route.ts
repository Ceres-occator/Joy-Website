import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createServiceClient } from '@/utils/supabase/server';
import { enforceRateLimit, RATE_LIMIT_PROFILES } from '@/utils/rateLimit';
import { computeAuthoritativeBookingPrice } from '@/utils/serverPricing';
import type { PackageOption, TimeSlot } from '@/types';

/**
 * Server-calculated price for a booking, using the same calculation as /api/booking/confirm.
 * The payment page shows this instead of trusting a price passed in the URL.
 */
const QuoteSchema = z.object({
  villaId: z.string().trim().uuid('Villa ID must be a valid UUID.'),
  eventDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}(\s+to\s+\d{4}-\d{2}-\d{2})?$/, 'Please choose a valid date.'),
  timeSlot: z.string().trim().max(60).default('day'),
  paxCount: z.coerce.number().int().min(1).max(500).default(1),
  selectedBasePaxTier: z.coerce.number().int().min(0).max(500).optional(),
  extraGuests: z.coerce.number().int().min(0).max(500).optional(),
  packageOption: z.enum(['with_catering', 'venue_only', 'without_catering', 'accommodation_only']),
  includeOvernight: z.coerce.boolean().optional().default(false),
  overnightPaxCount: z.coerce.number().int().min(0).max(500).optional().default(0),
});

export async function POST(request: Request) {
  try {
    const rateLimitRes = enforceRateLimit(request, RATE_LIMIT_PROFILES.BOOKING_LOOKUP_AND_QUOTE);
    if (rateLimitRes) return rateLimitRes;

    const rawBody = await request.json().catch(() => null);
    const parsed = QuoteSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Please select a venue, date, and time slot.' },
        { status: 400 }
      );
    }

    const q = parsed.data;
    const [startDate, endDateRaw] = q.eventDate.split(' to ').map((s) => s.trim());
    const endDate = endDateRaw || startDate;

    const timeSlot: TimeSlot = q.timeSlot.toLowerCase().includes('day') ? 'day' : 'evening';
    const packageOption: PackageOption =
      q.packageOption === 'accommodation_only'
        ? 'accommodation_only'
        : q.packageOption === 'venue_only' || q.packageOption === 'without_catering'
        ? 'venue_only'
        : 'with_catering';

    const supabase = await createServiceClient();
    const pricing = await computeAuthoritativeBookingPrice(supabase, {
      villaId: q.villaId,
      packageOption,
      startDate,
      endDate,
      timeSlot,
      paxCount: q.paxCount,
      selectedBasePaxTier: q.selectedBasePaxTier,
      extraGuests: q.extraGuests,
      includeOvernight: q.includeOvernight,
      overnightPaxCount: q.overnightPaxCount,
    });

    return NextResponse.json({
      success: true,
      totalPrice: pricing.totalPrice,
      minDepositPercent: pricing.minDepositPercent,
      requiredDepositAmount: pricing.requiredDepositAmount,
      resolvedPaxCount: pricing.resolvedPaxCount,
    });
  } catch (err: any) {
    console.error('Quote calculation error:', err);
    return NextResponse.json(
      { error: err.message || 'Could not calculate the price for this booking.' },
      { status: 500 }
    );
  }
}
