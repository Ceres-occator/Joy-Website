'use client';

import { Suspense, useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter, useParams } from 'next/navigation';
import { CreditCard, MessageCircle, QrCode, ShieldCheck, Smartphone } from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { getAttachmentUrl, uploadBookingAttachment } from '@/utils/attachments';
import { formatCurrency, formatEventDate, formatSlotLabel } from '@/utils/formatters';
import {
  accountChannelValue,
  accountLabel,
  customerPaymentAccounts,
  isGcashAccount,
  referenceHint,
} from '@/utils/paymentAccounts';
import { CONTACT } from '@/utils/contact';
import type { PaymentSetting, SystemSettings } from '@/types';
import BookingSteps from '@/components/booking/BookingSteps';
import UploadField from '@/components/booking/UploadField';
import SlotMark, { slotHalf } from '@/components/booking/SlotMark';
import FloatingInput from '@/components/ui/FloatingInput';
import { PaymentPageSkeleton, SkeletonBox } from '@/components/ui/Skeleton';

/** Remembered per booking draft so a refresh or Back after submitting can't send it twice. */
const LAST_REF_KEY = 'joy:lastBookingRef';
function draftKey(parts: string[]) {
  return `joy:submitted:${parts.join('|')}`;
}

type MissingItem = { key: string; label: string };

function PaymentPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const params = useParams();

  const villaId = params.villaId as string;

  const villaTitle = searchParams.get('villaTitle') || 'Selected villa';
  const fullName = searchParams.get('fullName') || '';
  const phone = searchParams.get('phone') || '';
  const email = searchParams.get('email') || '';
  const eventDate = searchParams.get('eventDate') || '';
  const timeSlot = searchParams.get('timeSlot') || 'day';

  const paxCount = searchParams.get('paxCount') || '1';
  const selectedBasePaxTier = Number(searchParams.get('selectedBasePaxTier') || '0');
  const extraGuests = Number(searchParams.get('extraGuests') || '0');
  const packageOption = searchParams.get('packageOption') || 'accommodation_only';
  const includeOvernight = searchParams.get('includeOvernight') === 'true';
  const overnightPaxCount = Number(searchParams.get('overnightPaxCount') || '0');

  const submittedKey = draftKey([villaId, eventDate, timeSlot, phone]);

  const [accountName, setAccountName] = useState(fullName);
  const [referenceNumber, setReferenceNumber] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [idFile, setIdFile] = useState<File | null>(null);
  const [amountInput, setAmountInput] = useState<string>('');
  const [serverQuote, setServerQuote] = useState<{
    totalPrice: number;
    minDepositPercent: number;
    requiredDepositAmount: number;
  } | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoteAttempt, setQuoteAttempt] = useState(0);

  const [accounts, setAccounts] = useState<PaymentSetting[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [systemSettings, setSystemSettings] = useState<Pick<
    SystemSettings,
    'forfeiture_days' | 'catering_required_amount' | 'catering_deadline_days'
  >>({
    forfeiture_days: 7,
    catering_required_amount: 10000,
    catering_deadline_days: 7,
  });

  const [submitting, setSubmitting] = useState(false);
  const [triedSubmit, setTriedSubmit] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const missingListRef = useRef<HTMLDivElement>(null);

  // Already submitted this exact booking (refresh, Back button)? Go to its status page instead.
  useEffect(() => {
    try {
      const existingRef = sessionStorage.getItem(submittedKey);
      if (existingRef) {
        router.replace(`/my-bookings?guest_id=${encodeURIComponent(existingRef)}&received=1`);
      }
    } catch {
      // Storage can be blocked (private mode); the server still rejects a double-booked slot
    }
  }, [router, submittedKey]);

  const totalPrice = serverQuote?.totalPrice ?? 0;
  const minDepositPercent = serverQuote?.minDepositPercent ?? 50;
  const minDepositAmount = serverQuote?.requiredDepositAmount ?? 0;
  const amountToPay = Math.max(0, Number(amountInput) || 0);
  const remainingAfterPayment = Math.max(0, totalPrice - amountToPay);
  const isAmountValid =
    serverQuote !== null && amountToPay >= minDepositAmount && amountToPay <= totalPrice;
  const isReferenceValid = referenceNumber.trim().length >= 6;

  const activeAccount = useMemo(
    () => accounts.find((a) => a.id === selectedAccountId) || accounts[0],
    [accounts, selectedAccountId]
  );
  const reference = referenceHint(activeAccount);

  const missing: MissingItem[] = [
    !isAmountValid && { key: 'amount', label: `an amount from ${formatCurrency(minDepositAmount)} to ${formatCurrency(totalPrice)}` },
    !accountName.trim() && { key: 'name', label: 'the name on the paying account' },
    !isReferenceValid && { key: 'reference', label: reference.label.toLowerCase() },
    !receiptFile && { key: 'receipt', label: 'a photo of your receipt' },
    !idFile && { key: 'id', label: 'a photo of a valid ID' },
  ].filter(Boolean) as MissingItem[];

  useEffect(() => {
    async function loadAccountsAndRules() {
      try {
        const supabase = createClient();
        const [{ data: rows }, settingsRes] = await Promise.all([
          supabase.from('payment_settings').select('*').order('id'),
          fetch('/api/system-settings'),
        ]);

        // booking-attachments is private; QR codes open through short-lived signed links
        const withQr = await Promise.all(
          (rows || []).map(async (row: PaymentSetting) => ({
            ...row,
            qrUrl: row.qr_file_path ? await getAttachmentUrl(supabase, row.qr_file_path) : null,
          }))
        );
        const usable = customerPaymentAccounts(withQr);
        setAccounts(usable);
        if (usable[0]) setSelectedAccountId(usable[0].id);

        if (settingsRes.ok) {
          const sJson = await settingsRes.json();
          if (sJson?.settings) setSystemSettings(sJson.settings);
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoadingAccounts(false);
      }
    }
    loadAccountsAndRules();
  }, []);

  // Price and minimum deposit come from the server (same calculation as the final booking).
  useEffect(() => {
    let cancelled = false;
    async function loadQuote() {
      setQuoteError(null);
      try {
        const res = await fetch('/api/booking/quote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            villaId,
            eventDate,
            timeSlot,
            paxCount: Number(paxCount) || 1,
            selectedBasePaxTier: selectedBasePaxTier || undefined,
            extraGuests,
            packageOption,
            includeOvernight,
            overnightPaxCount,
          }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success) {
          throw new Error(data?.error || '');
        }
        if (cancelled) return;
        setServerQuote({
          totalPrice: Number(data.totalPrice),
          minDepositPercent: Number(data.minDepositPercent),
          requiredDepositAmount: Number(data.requiredDepositAmount),
        });
        setAmountInput(String(data.requiredDepositAmount));
      } catch (err: unknown) {
        if (!cancelled) setQuoteError(err instanceof Error ? err.message : '');
      }
    }
    loadQuote();
    return () => {
      cancelled = true;
    };
  }, [villaId, eventDate, timeSlot, paxCount, selectedBasePaxTier, extraGuests, packageOption, includeOvernight, overnightPaxCount, quoteAttempt]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setTriedSubmit(true);
    setApiError(null);

    if (missing.length > 0 || !receiptFile || !idFile || !activeAccount) {
      // Bring the list of what's still needed into view instead of a silent disabled button
      requestAnimationFrame(() =>
        missingListRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      );
      return;
    }

    setSubmitting(true);
    try {
      // Uploaded through the server into the private bucket under random names
      const receiptPath = await uploadBookingAttachment(receiptFile, 'receipt');
      const idPath = await uploadBookingAttachment(idFile, 'id');

      const response = await fetch('/api/booking/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          villaId,
          fullName,
          phone,
          email: email || null,
          eventDate,
          timeSlot,
          paxCount,
          selectedBasePaxTier,
          extraGuests,
          packageOption,
          // The server recalculates the price; it only needs how much the customer is paying now
          amountToPay,
          paymentGateway: 'manual',
          paymentChannel: accountChannelValue(activeAccount),
          referenceNumber,
          accountName,
          receiptFilePath: receiptPath,
          idFilePath: idPath,
          includeOvernight,
          overnightPaxCount,
        }),
      });

      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(
          data?.error ||
            'We could not save your booking. Your payment details are still here, so you can try again.'
        );
      }

      const code: string | undefined = data?.booking?.guest_id;
      if (code) {
        try {
          sessionStorage.setItem(submittedKey, code);
          localStorage.setItem(LAST_REF_KEY, code);
        } catch {
          // Storage blocked: the redirect below still shows the booking
        }
        // Replace, not push: Back and refresh land on the booking's status page, not this form
        router.replace(`/my-bookings?guest_id=${encodeURIComponent(code)}&received=1`);
        return;
      }
      router.replace('/my-bookings?received=1');
    } catch (err: unknown) {
      setApiError(err instanceof Error && err.message ? err.message : 'Something went wrong while sending your booking. Please try again.');
      setSubmitting(false);
    }
  };

  const summaryLine = [
    villaTitle,
    formatEventDate(eventDate),
    formatSlotLabel(timeSlot),
    `${paxCount} guests`,
  ]
    .filter(Boolean)
    .join(' · ');

  // The price could not be worked out: nothing on this page can be paid safely.
  if (quoteError !== null) {
    return (
      <div className="mx-auto max-w-xl p-4 mt-6 animate-fadeIn">
        <div className="neu-card p-6 sm:p-8 space-y-4">
          <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100">
            We couldn&apos;t work out the price for this booking
          </h2>
          <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed">
            {quoteError ||
              'The connection may have dropped, or this date was just taken.'}{' '}
            Nothing has been charged. Try again, or go back and check the date and guests.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <button
              type="button"
              onClick={() => setQuoteAttempt((n) => n + 1)}
              className="neu-btn-primary px-5 py-3 text-sm"
            >
              Try again
            </button>
            <Link href={`/villas/${villaId}`} className="neu-btn px-5 py-3 text-sm text-center">
              Back to booking
            </Link>
          </div>
          <a
            href={CONTACT.messengerUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 text-sm font-medium text-emerald-700 hover:underline underline-offset-4"
          >
            <MessageCircle className="w-4 h-4" strokeWidth={1.5} />
            Message us on Messenger
          </a>
        </div>
      </div>
    );
  }

  const quoteLoading = serverQuote === null;

  return (
    <div className="mx-auto max-w-5xl w-full p-2 sm:p-6 mt-2 animate-fadeIn">
      <div className="neu-card p-5 sm:p-8 md:p-10 space-y-8">
        {/* Header */}
        <div className="space-y-6">
          <BookingSteps current={4} />
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-2xl md:text-3xl font-semibold text-gray-900 dark:text-gray-100">
                Pay and send your receipt
              </h2>
              <p className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
                <SlotMark half={slotHalf(timeSlot, packageOption === 'accommodation_only')} />
                {summaryLine}
              </p>
            </div>
            <div className="sm:text-right">
              <p className="text-sm text-gray-600 dark:text-gray-300">Total</p>
              {quoteLoading ? (
                <SkeletonBox className="h-7 w-28 sm:ml-auto" />
              ) : (
                <p className="font-mono text-xl font-medium text-gray-900 dark:text-gray-100">
                  {formatCurrency(totalPrice)}
                </p>
              )}
            </div>
          </div>

          {/* Reassurance before anything else */}
          <div className="flex items-start gap-3 rounded-md bg-emerald-50 border border-emerald-200 p-4">
            <ShieldCheck className="w-5 h-5 shrink-0 text-emerald-700 mt-0.5" strokeWidth={1.5} />
            <div className="text-sm leading-relaxed text-gray-800 dark:text-gray-200">
              <p>
                Your date is held for you while we check your payment. We check receipts{' '}
                {CONTACT.supportHoursShort} and confirm by SMS{email ? ' and email' : ''}.
              </p>
              <a
                href={CONTACT.messengerUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-flex items-center gap-1.5 font-medium text-emerald-700 hover:underline underline-offset-4"
              >
                <MessageCircle className="w-4 h-4" strokeWidth={1.5} />
                Questions? Message us
              </a>
            </div>
          </div>
        </div>

        {/* 1. Amount and 2. Method */}
        <div className="grid gap-8 md:grid-cols-2">
          <fieldset className="space-y-3">
            <legend className="text-base font-semibold text-gray-900 dark:text-gray-100 mb-3">
              How much are you paying now?
            </legend>
            {quoteLoading ? (
              <SkeletonBox className="h-28 w-full" />
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2 p-1.5 neu-inset">
                  {[
                    {
                      value: minDepositAmount,
                      title: `Minimum ${minDepositPercent}%`,
                      sub: formatCurrency(minDepositAmount),
                    },
                    { value: totalPrice, title: 'Full amount', sub: formatCurrency(totalPrice) },
                  ].map((opt) => {
                    const selected = amountToPay === opt.value;
                    return (
                      <button
                        key={opt.title}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setAmountInput(String(opt.value))}
                        className={`py-2.5 px-2 rounded-md text-sm transition-colors ${
                          selected
                            ? 'neu-btn-primary'
                            : 'text-gray-700 dark:text-gray-200 hover:bg-white dark:hover:bg-gray-800'
                        }`}
                      >
                        <span className="block font-medium">{opt.title}</span>
                        <span className="block font-mono text-xs opacity-90">{opt.sub}</span>
                      </button>
                    );
                  })}
                </div>
                <FloatingInput
                  label="Or type another amount (₱)"
                  inputMode="decimal"
                  numericOnly
                  allowDecimal
                  value={amountInput}
                  onChange={setAmountInput}
                />
                <p
                  className={`text-sm ${
                    isAmountValid || !triedSubmit
                      ? 'text-gray-600 dark:text-gray-300'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  Pay anything from {formatCurrency(minDepositAmount)} to{' '}
                  {formatCurrency(totalPrice)}. You can pay the rest later from My Bookings
                  {isAmountValid && remainingAfterPayment > 0
                    ? ` (${formatCurrency(remainingAfterPayment)} left after this)`
                    : ''}
                  .
                </p>
              </>
            )}
          </fieldset>

          <fieldset className="space-y-3">
            <legend className="text-base font-semibold text-gray-900 dark:text-gray-100 mb-3">
              Pay with
            </legend>
            {loadingAccounts ? (
              <SkeletonBox className="h-12 w-full" />
            ) : accounts.length === 0 ? (
              <p className="text-sm text-gray-600 dark:text-gray-300">
                Online payment isn&apos;t set up yet.{' '}
                <a
                  href={CONTACT.messengerUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-emerald-700 hover:underline underline-offset-4"
                >
                  Message us
                </a>{' '}
                and we&apos;ll send the payment details.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2 p-1.5 neu-inset">
                {accounts.map((account) => {
                  const selected = activeAccount?.id === account.id;
                  const Icon = isGcashAccount(account) ? Smartphone : CreditCard;
                  return (
                    <button
                      key={account.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setSelectedAccountId(account.id)}
                      className={`py-3 px-3 rounded-md text-sm font-medium transition-colors flex items-center justify-center gap-2 ${
                        selected
                          ? 'neu-btn-primary'
                          : 'text-gray-700 dark:text-gray-200 hover:bg-white dark:hover:bg-gray-800'
                      }`}
                    >
                      <Icon className="w-4 h-4" strokeWidth={1.5} />
                      <span>{accountLabel(account)}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </fieldset>
        </div>

        {/* Slip + proof */}
        <div className="grid gap-8 lg:grid-cols-2 items-start">
          <div className="space-y-3">
            <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100 flex items-center gap-2">
              <QrCode className="w-4 h-4 text-gray-500" strokeWidth={1.5} />
              Send the payment
            </h3>

            {loadingAccounts || quoteLoading ? (
              <div className="payment-slip p-6 space-y-4">
                <SkeletonBox className="h-9 w-40" />
                <SkeletonBox className="h-44 w-44" />
              </div>
            ) : activeAccount ? (
              <div className="payment-slip">
                <div className="flex items-end justify-between gap-4 p-5 sm:p-6">
                  <div className="space-y-1">
                    <p className="text-sm text-gray-600 dark:text-gray-300">Amount to send</p>
                    <p className="font-mono text-3xl font-medium text-gray-900 dark:text-gray-100">
                      {formatCurrency(amountToPay)}
                    </p>
                  </div>
                  <p className="text-sm font-medium text-gray-700 dark:text-gray-200 pb-1">
                    {accountLabel(activeAccount)}
                  </p>
                </div>

                <div className="payment-slip__tear" aria-hidden="true" />

                <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5 p-5 sm:p-6">
                  {activeAccount.qrUrl && (
                    <a
                      href={activeAccount.qrUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="block w-44 shrink-0 aspect-square bg-white rounded-md p-2 border border-gray-200"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={activeAccount.qrUrl}
                        alt={`${accountLabel(activeAccount)} QR code`}
                        className="h-full w-full object-contain cursor-zoom-in"
                      />
                    </a>
                  )}

                  <dl className="w-full space-y-4 text-sm">
                    <div className="space-y-1">
                      <dt className="text-gray-600 dark:text-gray-300">Account name</dt>
                      <dd className="font-medium text-gray-900 dark:text-gray-100">
                        {activeAccount.account_name}
                      </dd>
                    </div>
                    <div className="space-y-1">
                      <dt className="text-gray-600 dark:text-gray-300">
                        {isGcashAccount(activeAccount) ? 'GCash number' : 'Account number'}
                      </dt>
                      <dd className="font-mono font-medium text-gray-900 dark:text-gray-100 select-all">
                        {activeAccount.account_number}
                      </dd>
                    </div>
                    <p className="text-gray-600 dark:text-gray-300 leading-relaxed">
                      {activeAccount.qrUrl
                        ? 'Scan the code in your app, or send to the number above. Then take a screenshot of the receipt.'
                        : 'Send to the account above, then take a screenshot of the receipt.'}
                    </p>
                  </dl>
                </div>
              </div>
            ) : null}
          </div>

          <form onSubmit={handleSubmit} noValidate className="neu-inset p-5 sm:p-6 space-y-5">
            <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">
              Send us the receipt
            </h3>

            <FloatingInput
              label={`Name on the ${activeAccount && isGcashAccount(activeAccount) ? 'GCash' : 'paying'} account`}
              value={accountName}
              onChange={setAccountName}
              required
              error={triedSubmit && !accountName.trim() ? 'Enter the name shown on the paying account.' : null}
            />

            <div className="space-y-2">
              <FloatingInput
                label={reference.label}
                value={referenceNumber}
                onChange={(val) => setReferenceNumber(val.replace(/\s+/g, ''))}
                required
                error={
                  (referenceNumber || triedSubmit) && !isReferenceValid
                    ? 'This looks too short. Copy the full reference number from your receipt.'
                    : null
                }
              />
              <p className="text-xs text-gray-600 dark:text-gray-300">{reference.hint}</p>
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <UploadField
                label="Payment receipt"
                hint="Screenshot of the confirmation"
                file={receiptFile}
                onChange={setReceiptFile}
                error={triedSubmit && !receiptFile ? 'Add a photo of your receipt.' : null}
              />
              <UploadField
                label="Valid ID"
                hint="Any government ID with your name"
                file={idFile}
                onChange={setIdFile}
                error={triedSubmit && !idFile ? 'Add a photo of a valid ID.' : null}
              />
            </div>

            {triedSubmit && missing.length > 0 && (
              <div
                ref={missingListRef}
                role="alert"
                className="rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-gray-800 dark:text-gray-200"
              >
                <p className="font-medium">Still needed before we can send this:</p>
                <ul className="mt-1 list-disc pl-5 space-y-0.5">
                  {missing.map((item) => (
                    <li key={item.key}>{item.label}</li>
                  ))}
                </ul>
              </div>
            )}

            {apiError && (
              <div role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 p-4 rounded-md">
                {apiError}
              </div>
            )}

            <div className="space-y-3">
              <button
                type="submit"
                disabled={submitting}
                className="neu-btn-primary w-full py-3.5 text-base"
              >
                {submitting ? 'Sending your booking…' : 'Send booking and receipt'}
              </button>
              <p className="text-xs leading-relaxed text-gray-600 dark:text-gray-300">
                Cancelling within {systemSettings.forfeiture_days} days of your date forfeits what
                you&apos;ve paid.
                {packageOption === 'with_catering' &&
                  ` For catering, at least ${formatCurrency(systemSettings.catering_required_amount)} must be paid ${systemSettings.catering_deadline_days} days before the event.`}{' '}
                <Link
                  href="/terms-and-conditions"
                  target="_blank"
                  className="font-medium text-gray-900 dark:text-gray-100 underline underline-offset-4"
                >
                  Booking policy
                </Link>
              </p>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

export default function PaymentPage() {
  return (
    <Suspense fallback={<PaymentPageSkeleton />}>
      <PaymentPageContent />
    </Suspense>
  );
}
