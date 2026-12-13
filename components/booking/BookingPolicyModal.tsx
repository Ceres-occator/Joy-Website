'use client';

import Link from 'next/link';
import { formatCurrency } from '@/utils/formatters';

interface BookingPolicyModalProps {
  activePopup: 'faq' | 'terms' | 'privacy' | null;
  onClose: () => void;
  minDepositPercent?: number;
  forfeitureDays?: number;
  cateringRequiredAmount?: number;
  cateringDeadlineDays?: number;
}

export default function BookingPolicyModal({
  activePopup,
  onClose,
  minDepositPercent = 50,
  forfeitureDays = 7,
  cateringRequiredAmount = 10000,
  cateringDeadlineDays = 7,
}: BookingPolicyModalProps) {
  if (!activePopup) return null;

  const quickFaqs = [
    {
      q: 'How do I confirm my booking?',
      a: `Pay at least ${minDepositPercent}% of the total by GCash or bank transfer and send us the receipt. You can pay more, up to the full amount. Your date is held while we check the payment, and the booking is confirmed once we've verified it.`,
    },
    {
      q: 'Can I pay the rest later?',
      a: 'Yes. Pay the balance any time from My Bookings with your booking code, or at check-in.',
    },
    {
      q: 'What if I need to cancel?',
      a: `Cancel more than ${forfeitureDays} days before your date and you can get back what you've paid, after our team reviews the request. Cancel within ${forfeitureDays} days and everything you've paid is forfeited.`,
    },
    {
      q: 'What is the rule for catering bookings?',
      a: `At least ${formatCurrency(cateringRequiredAmount)} must be paid and verified ${cateringDeadlineDays} days before the event, so we can prepare the food.`,
    },
    {
      q: 'Is there a security deposit at check-in?',
      a: 'Yes. A refundable ₱3,000 cash security deposit is collected at check-in and returned in full at check-out if there are no damages.',
    },
  ];

  return (
    <div
      className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4 animate-fadeIn"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="policy-title"
        className="neu-card p-6 sm:p-8 max-w-lg w-full max-h-[82vh] flex flex-col justify-between text-sm text-slate-700"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-300/60 pb-3 mb-4 shrink-0">
          <h3 id="policy-title" className="font-semibold text-slate-800 text-base">
            {activePopup === 'faq' && 'Common questions'}
            {activePopup === 'terms' && 'Booking rules'}
            {activePopup === 'privacy' && 'Privacy policy'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="neu-btn px-3 h-8 flex items-center justify-center text-sm font-medium text-slate-600"
          >
            Close
          </button>
        </div>

        <div className="flex-1 overflow-y-auto pr-1 space-y-4 leading-relaxed">
          {activePopup === 'faq' && (
            <div className="space-y-3">
              {quickFaqs.map((faq) => (
                <div key={faq.q} className="neu-inset p-4 space-y-1">
                  <p className="font-medium text-slate-800">{faq.q}</p>
                  <p className="text-slate-600">{faq.a}</p>
                </div>
              ))}
            </div>
          )}

          {activePopup === 'terms' && (
            <div className="space-y-4">
              <div className="neu-inset p-4 space-y-2">
                <h4 className="font-semibold text-slate-800">Deposit and payments</h4>
                <p className="text-slate-600">
                  Pay at least <strong>{minDepositPercent}% of the total</strong> to book, or more, up
                  to the full amount. Your date is held while we check your payment. Pay the balance
                  any time from My Bookings, or at check-in.
                </p>
              </div>

              <div className="neu-inset p-4 space-y-2">
                <h4 className="font-semibold text-slate-800">Cancellations</h4>
                <p className="text-slate-600">
                  Cancel more than <strong>{forfeitureDays} days</strong> before your date and you can
                  get back what you&apos;ve paid, after our team reviews the request. Cancel within{' '}
                  <strong>{forfeitureDays} days</strong> and everything you&apos;ve paid is forfeited.
                </p>
              </div>

              <div className="neu-inset p-4 space-y-2">
                <h4 className="font-semibold text-slate-800">Catering</h4>
                <p className="text-slate-600">
                  At least <strong>{formatCurrency(cateringRequiredAmount)}</strong> must be paid and
                  verified <strong>{cateringDeadlineDays} days</strong> before the event, so we can
                  prepare the food.
                </p>
              </div>

              <div className="neu-inset p-4 space-y-2">
                <h4 className="font-semibold text-slate-800">Guest limits and security deposit</h4>
                <p className="text-slate-600">
                  Only the declared number of guests may enter. A refundable{' '}
                  <strong>₱3,000 cash security deposit</strong> is collected at check-in.
                </p>
              </div>

              <Link
                href="/terms-and-conditions"
                target="_blank"
                className="inline-block text-sm font-medium text-slate-800 underline underline-offset-4"
              >
                Read the full terms
              </Link>
            </div>
          )}

          {activePopup === 'privacy' && (
            <div className="neu-inset p-4 space-y-3">
              <p>
                We only collect what we need to confirm your booking and send your receipt:
              </p>
              <ul className="list-disc pl-5 space-y-1 text-slate-600">
                <li>Your full name, phone number and, if you give it, your email address</li>
                <li>A photo of a valid ID and your payment receipt, kept in a private folder</li>
              </ul>
            </div>
          )}
        </div>

        <div className="pt-4 mt-4 border-t border-slate-300/60 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="neu-btn-primary w-full font-medium py-2.5 text-sm"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
