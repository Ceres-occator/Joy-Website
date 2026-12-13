import Link from 'next/link';
import { createClient } from '@/utils/supabase/server';
import { formatCurrency } from '@/utils/formatters';

// The deposit, cancellation and catering numbers come from the admin settings,
// so this page never disagrees with what the booking form and My Bookings enforce.
export const dynamic = 'force-dynamic';

const DEFAULTS = { forfeitureDays: 7, cateringAmount: 10000, cateringDays: 7, depositPercent: 50 };

async function loadPolicy() {
  try {
    const supabase = await createClient();
    const [{ data: settings }, { data: villas }] = await Promise.all([
      supabase
        .from('system_settings')
        .select('forfeiture_days, catering_required_amount, catering_deadline_days')
        .eq('id', 'default')
        .maybeSingle(),
      supabase.from('villas').select('name, min_deposit_percent').order('name'),
    ]);

    const deposits = (villas || []).map((v) => ({
      name: v.name as string,
      percent: Number(v.min_deposit_percent ?? DEFAULTS.depositPercent),
    }));

    return {
      forfeitureDays: Number(settings?.forfeiture_days ?? DEFAULTS.forfeitureDays),
      cateringAmount: Number(settings?.catering_required_amount ?? DEFAULTS.cateringAmount),
      cateringDays: Number(settings?.catering_deadline_days ?? DEFAULTS.cateringDays),
      deposits,
    };
  } catch {
    return { forfeitureDays: DEFAULTS.forfeitureDays, cateringAmount: DEFAULTS.cateringAmount, cateringDays: DEFAULTS.cateringDays, deposits: [] };
  }
}

/** "50%" when every villa asks the same; otherwise "50% for Sandy's Villa Space and 30% for …" */
function depositText(deposits: { name: string; percent: number }[]): string {
  if (deposits.length === 0) return `${DEFAULTS.depositPercent}%`;
  const percents = Array.from(new Set(deposits.map((d) => d.percent)));
  if (percents.length === 1) return `${percents[0]}%`;
  return deposits.map((d) => `${d.percent}% for ${d.name}`).join(' and ');
}

export default async function TermsPage() {
  const policy = await loadPolicy();
  const deposit = depositText(policy.deposits);

  return (
    <div className="mx-auto max-w-3xl sm:px-8 space-y-6 text-sm text-gray-700 leading-relaxed animate-fadeIn font-sans">
      <div>
        <h1 className="text-3xl font-semibold text-gray-900 dark:text-gray-100">Booking rules and terms</h1>
      </div>

      <section className="neu-card p-6 sm:p-8 space-y-6">
        <div className="space-y-2">
          <h2 className="font-semibold text-gray-900 text-base">1. Deposits and payments</h2>
          <ul className="list-disc pl-5 space-y-2 text-gray-600">
            <li>
              To book, pay at least <strong>{deposit} of the total price</strong> as your deposit. You
              can pay more, up to the full amount.
            </li>
            <li>
              Your date is held for you while we check your payment. Your booking is confirmed once
              we&apos;ve verified it, and only verified payments count toward what you&apos;ve paid.
            </li>
            <li>
              Pay the balance any time from{' '}
              <Link href="/my-bookings" className="font-medium text-gray-900 dark:text-gray-100 underline underline-offset-4">
                My Bookings
              </Link>{' '}
              with your booking code, or at check-in.
            </li>
            <li>
              Bookings with catering need at least{' '}
              <strong>{formatCurrency(policy.cateringAmount)} paid and verified {policy.cateringDays} days
              before the event</strong>, so we can prepare the food.
            </li>
          </ul>
        </div>

        <div className="space-y-2 border-t border-gray-300/60 pt-5">
          <h2 className="font-semibold text-gray-900 text-base">2. Rescheduling and cancellations</h2>
          <ul className="list-disc pl-5 space-y-2 text-gray-600">
            <li>
              You can ask to move your date from My Bookings for free up to 7 days before your
              booking, as long as the new date is open. Our team confirms the change.
            </li>
            <li>
              Cancel <strong>more than {policy.forfeitureDays} days</strong> before your date and
              you can get back what you&apos;ve paid. Our team reviews the request and arranges the
              refund.
            </li>
            <li>
              Cancel <strong>within {policy.forfeitureDays} days</strong> of your date and everything
              you&apos;ve paid is forfeited.
            </li>
          </ul>
        </div>

        <div className="space-y-2 border-t border-gray-300/60 pt-5">
          <h2 className="font-semibold text-gray-900 text-base">
            3. Guest limits and extra guest fees
          </h2>
          <p className="text-gray-600">
            Only the declared number of guests may enter the property. Extra guests are charged as
            follows:
          </p>
          <ul className="list-disc pl-5 space-y-2 text-gray-600">
            <li>
              <strong>Overnight stays:</strong> Sandy&apos;s Villa Space includes 16 guests (max 30), with{' '}
              <strong>₱600 per extra overnight guest</strong>. Suki&apos;s Events Space includes 8 guests
              (max 25), with <strong>₱500 per extra overnight guest</strong>.
            </li>
            <li>
              <strong>Event visitors:</strong> Extra daytime or evening visitors not staying
              overnight are <strong>₱400/person at Sandy&apos;s Villa Space</strong> and{' '}
              <strong>₱300/person at Suki&apos;s Events Space</strong>.
            </li>
            <li>
              <strong>Evening event overnight add-on:</strong> Includes up to 15 overnight guests
              (check-out at 9:00 AM the next day). Extra overnight guests beyond 15 are{' '}
              <strong>₱600/person at Sandy&apos;s</strong> and{' '}
              <strong>₱500/person at Suki&apos;s</strong>.
            </li>
          </ul>
        </div>

        <div className="space-y-2 border-t border-gray-300/60 pt-5">
          <h2 className="font-semibold text-gray-900 text-base">
            4. Security deposit and cleaning fee
          </h2>
          <p className="text-gray-600">
            Any remaining balance and a refundable <strong>₱3,000 cash security deposit</strong> are
            collected at check-in. The security deposit is returned in full at check-out once our
            staff confirms there are no damages. All overnight stays also include a one-time{' '}
            <strong>₱500 cleaning fee</strong>.
          </p>
        </div>

        <div className="space-y-2 border-t border-gray-300/60 pt-5">
          <h2 className="font-semibold text-gray-900 text-base">
            5. Check-in times and care of the property
          </h2>
          <p className="text-gray-600">
            For overnight stays, check-in starts at <strong>3:00 PM</strong> and check-out is at{' '}
            <strong>9:00 AM</strong>. Daytime events run from <strong>11:00 AM – 3:00 PM</strong>{' '}
            (4 hours) and evening events run from <strong>5:00 PM – 10:00 PM</strong> (5 hours).
            Guests are responsible for any damage to the pool, karaoke equipment, furniture,
            appliances, or linens during their stay.
          </p>
        </div>
      </section>
    </div>
  );
}