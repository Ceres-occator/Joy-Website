'use client';

import { Suspense, useState, useRef, useEffect, useMemo } from 'react';
import { useSearchParams, useRouter, useParams } from 'next/navigation';
import {
  Key,
  AlertTriangle,
  CreditCard,
  QrCode,
  ShieldCheck,
  CheckCircle2,
  Smartphone,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { getAttachmentUrl, uploadBookingAttachment } from '@/utils/attachments';
import { formatCurrency } from '@/utils/formatters';
import type { PaymentSetting, SystemSettings } from '@/types';
import BookingRef from '@/components/ui/BookingRef';
import FloatingInput from '@/components/ui/FloatingInput';
import { PaymentPageSkeleton, SkeletonBox } from '@/components/ui/Skeleton';

const DEFAULT_MANUAL_CHANNELS: PaymentSetting[] = [
  {
    id: 'gcash',
    provider_name: 'GCash',
    account_name: "Joy's Events & Party Place",
    account_number: '0917-000-0000',
    qr_file_path: null,
    qrUrl: null,
  },
  {
    id: 'visa',
    provider_name: 'Visa / Bank Transfer',
    account_name: "Joy's Events & Party Place",
    account_number: '0000-0000-0000',
    qr_file_path: null,
    qrUrl: null,
  },
];

function mergeManualGateways(dbRows: PaymentSetting[]): PaymentSetting[] {
  const result: PaymentSetting[] = [];
  const usedIds = new Set<string>();

  // 1. Ensure GCash is always first
  const gcashMatch = dbRows.find(
    (r) =>
      r.id?.toLowerCase().includes('gcash') ||
      r.provider_name?.toLowerCase().includes('gcash')
  );
  if (gcashMatch) {
    result.push({
      ...gcashMatch,
      provider_name: gcashMatch.provider_name || 'GCash',
    });
    usedIds.add(gcashMatch.id);
  } else {
    result.push(DEFAULT_MANUAL_CHANNELS[0]);
    usedIds.add('gcash');
  }

  // 2. Ensure Visa / Bank Transfer is always second
  const visaOrBankMatch = dbRows.find(
    (r) =>
      !usedIds.has(r.id) &&
      (r.id?.toLowerCase().includes('visa') ||
        r.id?.toLowerCase().includes('bank') ||
        r.id?.toLowerCase().includes('bdo') ||
        r.provider_name?.toLowerCase().includes('visa') ||
        r.provider_name?.toLowerCase().includes('bank') ||
        r.provider_name?.toLowerCase().includes('bdo'))
  );
  if (visaOrBankMatch) {
    const label = visaOrBankMatch.provider_name?.toLowerCase().includes('visa')
      ? visaOrBankMatch.provider_name
      : `Visa / ${visaOrBankMatch.provider_name || 'Bank Transfer'}`;
    result.push({
      ...visaOrBankMatch,
      provider_name: label,
    });
    usedIds.add(visaOrBankMatch.id);
  } else {
    result.push(DEFAULT_MANUAL_CHANNELS[1]);
    usedIds.add('visa');
  }

  // 3. Append any additional configured manual accounts
  for (const row of dbRows) {
    if (!usedIds.has(row.id)) {
      result.push(row);
      usedIds.add(row.id);
    }
  }

  return result;
}

function PaymentPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const params = useParams();

  const villaId = params.villaId as string;

  const villaTitle = searchParams.get('villaTitle') || 'Selected Villa';
  const fullName = searchParams.get('fullName') || '';
  const phone = searchParams.get('phone') || '';
  const email = searchParams.get('email') || '';
  const eventDate = searchParams.get('eventDate') || '';
  const timeSlot = searchParams.get('timeSlot') || 'day';
  // Only a placeholder while the server price loads; the server's price is what gets charged.
  const urlPriceHint = Number(searchParams.get('price') || 0);

  const paxCount = searchParams.get('paxCount') || '1';
  const selectedBasePaxTier = Number(searchParams.get('selectedBasePaxTier') || '0');
  const extraGuests = Number(searchParams.get('extraGuests') || '0');
  const packageOption = searchParams.get('packageOption') || 'accommodation_only';
  const includeOvernight = searchParams.get('includeOvernight') === 'true';
  const overnightPaxCount = Number(searchParams.get('overnightPaxCount') || '0');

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
  const [selectedChannel, setSelectedChannel] = useState<string>('gcash');

  const [liveGateways, setLiveGateways] = useState<PaymentSetting[]>(DEFAULT_MANUAL_CHANNELS);
  const [fetchingGateways, setFetchingGateways] = useState(true);
  const [villaMinDepositPercent, setVillaMinDepositPercent] = useState<number>(
    Number(searchParams.get('minDepositPercent') || 50)
  );
  const [systemSettings, setSystemSettings] = useState<SystemSettings>({
    id: 'default',
    min_deposit_percent: 50,
    forfeiture_days: 7,
    catering_required_amount: 10000,
    catering_deadline_days: 7,
    catering_auto_action: 'flagged_unpaid',
    admin_alert_phone: null,
    admin_alert_email: null,
  });

  const receiptInputRef = useRef<HTMLInputElement>(null);
  const idInputRef = useRef<HTMLInputElement>(null);

  const [submitting, setSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [returnedGuestId, setReturnedGuestId] = useState<string>('');

  const totalPrice = serverQuote?.totalPrice ?? urlPriceHint;
  const minDepositPercent = serverQuote?.minDepositPercent ?? Number(villaMinDepositPercent || 50);
  const minDepositAmount =
    serverQuote?.requiredDepositAmount ?? Math.round(totalPrice * (minDepositPercent / 100));
  const computedAmountPaid = Math.max(0, Number(amountInput) || 0);
  const computedRemainingBalance = Math.max(0, totalPrice - computedAmountPaid);
  const isAmountValid =
    serverQuote !== null &&
    computedAmountPaid >= minDepositAmount &&
    computedAmountPaid <= totalPrice;

  const isReferenceValid = useMemo(
    () => referenceNumber.trim().length >= 6,
    [referenceNumber]
  );

  const canSubmitManual =
    isAmountValid &&
    accountName.trim().length > 0 &&
    isReferenceValid &&
    receiptFile !== null &&
    idFile !== null &&
    !submitting;

  useEffect(() => {
    async function fetchGatewaysAndSettings() {
      try {
        const supabase = createClient();
        const [{ data: gates }, { data: villaRow }, settingsRes] = await Promise.all([
          supabase.from('payment_settings').select('*').order('id'),
          supabase.from('villas').select('*').eq('id', villaId).maybeSingle(),
          fetch('/api/system-settings'),
        ]);

        if (villaRow && villaRow.min_deposit_percent != null) {
          setVillaMinDepositPercent(Number(villaRow.min_deposit_percent));
        }

        // booking-attachments is private; QR codes open through short-lived signed links
        const mapped = await Promise.all(
          (gates || []).map(async (gate) => ({
            ...gate,
            qrUrl: gate.qr_file_path ? await getAttachmentUrl(supabase, gate.qr_file_path) : null,
          }))
        );

        const merged = mergeManualGateways(mapped);
        setLiveGateways(merged);
        if (merged.length > 0) {
          setSelectedChannel(merged[0].id);
        }

        if (settingsRes.ok) {
          const sJson = await settingsRes.json();
          if (sJson?.settings) setSystemSettings(sJson.settings);
        }
      } catch (err) {
        console.error(err);
      } finally {
        setFetchingGateways(false);
      }
    }
    fetchGatewaysAndSettings();
  }, [villaId]);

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
          throw new Error(data?.error || 'Could not calculate the price for this booking.');
        }
        if (cancelled) return;
        setServerQuote({
          totalPrice: Number(data.totalPrice),
          minDepositPercent: Number(data.minDepositPercent),
          requiredDepositAmount: Number(data.requiredDepositAmount),
        });
        setAmountInput(String(data.requiredDepositAmount));
      } catch (err: any) {
        if (!cancelled) setQuoteError(err.message);
      }
    }
    loadQuote();
    return () => {
      cancelled = true;
    };
  }, [villaId, eventDate, timeSlot, paxCount, selectedBasePaxTier, extraGuests, packageOption, includeOvernight, overnightPaxCount]);

  const activeGateway = useMemo(
    () => liveGateways.find((gate) => gate.id === selectedChannel) || liveGateways[0],
    [liveGateways, selectedChannel]
  );

  const handleManualVerificationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmitManual || !receiptFile || !idFile) return;
    setSubmitting(true);
    setApiError(null);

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
          amountToPay: computedAmountPaid,
          paymentGateway: 'manual',
          paymentChannel: activeGateway?.provider_name?.toLowerCase().includes('gcash')
            ? 'gcash'
            : activeGateway?.provider_name?.toLowerCase().includes('visa')
            ? 'visa'
            : selectedChannel,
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
        throw new Error(data?.error || `Request failed (${response.status})`);
      }

      if (data?.booking?.guest_id) {
        setReturnedGuestId(data.booking.guest_id);
      }

      setIsSuccess(true);
    } catch (err: any) {
      setApiError(err.message || 'Something went wrong while submitting your booking.');
    } finally {
      setSubmitting(false);
    }
  };

  if (isSuccess) {
    return (
      <div className="mx-auto max-w-2xl p-4 mt-6 animate-fadeIn font-sans">
        <div className="neu-card p-8 text-center space-y-6">
          <div className="inline-flex h-16 w-16 items-center justify-center rounded-full neu-inset text-emerald-600">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <div className="space-y-1">
            <h2 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">
              Booking received
            </h2>
            <p className="text-xs text-gray-600 dark:text-gray-300">
              We have sent your complete booking receipt via SMS
              {email ? ` and Email (${email})` : ''}. Our team will verify your payment shortly.
            </p>
          </div>

          <div className="neu-inset p-5 text-left flex items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="text-xs text-gray-600 dark:text-gray-300 font-medium block">
                Your booking reference. Keep it to look up this booking
              </span>
              <div className="select-all pt-1">
                <BookingRef code={returnedGuestId} size="lg" />
              </div>
              <p className="text-xs text-gray-600 dark:text-gray-300 leading-normal">
                Use this code anytime on the <strong>My Bookings</strong> page to check your
                status, send a follow-up payment or request changes.
              </p>
            </div>
            <div className="h-11 w-11 shrink-0 neu-card-sm flex items-center justify-center text-emerald-600 dark:text-emerald-400">
              <Key className="w-5 h-5" />
            </div>
          </div>

          <div className="neu-inset p-6 text-left space-y-2.5 text-xs sm:text-sm font-medium">
            <div className="flex justify-between">
              <span className="text-gray-600 dark:text-gray-300">Guest Name:</span>
              <span className="text-gray-900 dark:text-gray-100 font-medium">{fullName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-600 dark:text-gray-300">Contact:</span>
              <span className="text-gray-900 dark:text-gray-100 font-medium">
                {phone}
                {email ? ` • ${email}` : ''}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-600 dark:text-gray-300">Venue:</span>
              <span className="text-gray-900 dark:text-gray-100 font-medium">{villaTitle}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-600 dark:text-gray-300">Date &amp; Slot:</span>
              <span className="text-gray-900 dark:text-gray-100 font-medium">
                {eventDate} ({timeSlot})
              </span>
            </div>
            <div className="flex justify-between border-t border-gray-200 dark:border-gray-800 pt-3">
              <span className="text-gray-600 dark:text-gray-300">Total Cost:</span>
              <span className="text-gray-900 dark:text-gray-100 font-mono font-medium tabular-nums">
                {formatCurrency(totalPrice)}
              </span>
            </div>
            <div className="flex justify-between text-emerald-600 dark:text-emerald-400 font-medium">
              <span>Amount Submitted:</span>
              <span className="font-mono">{formatCurrency(computedAmountPaid)}</span>
            </div>
            <div className="flex justify-between pt-2 border-t border-gray-200 dark:border-gray-800 text-amber-600 dark:text-amber-400 font-medium">
              <span>Remaining Balance:</span>
              <span className="font-mono">{formatCurrency(computedRemainingBalance)}</span>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => router.push('/my-bookings')}
              className="neu-btn py-3.5 text-sm font-semibold"
            >
              Go to My Bookings
            </button>
            <button
              type="button"
              onClick={() => router.push('/')}
              className="neu-btn-primary py-3.5 text-sm font-semibold"
            >
              Back to Home
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl w-full p-2 sm:p-6 mt-2 animate-fadeIn font-sans">
      <div className="neu-card p-6 md:p-10 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-200 dark:border-gray-800 pb-4">
          <div>
            <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
              Step 3 • Manual Payment &amp; Receipt Upload
            </p>
            <h2 className="text-2xl md:text-3xl font-semibold text-gray-900 dark:text-gray-100">
              Complete Your Reservation
            </h2>
            <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5">
              {villaTitle} • {eventDate} • {paxCount} Guests
            </p>
          </div>

          <div className="neu-inset px-5 py-3 text-right">
            <span className="text-xs font-medium text-gray-600 dark:text-gray-300 block">
              Amount Due Now
            </span>
            <span className="text-emerald-600 dark:text-emerald-400 text-2xl font-medium tabular-nums font-mono">
              {formatCurrency(computedAmountPaid)}
            </span>
          </div>
        </div>

        {/* Payment Plan & Channel Selector */}
        <div className="grid gap-5 md:grid-cols-2">
          <div className="space-y-2">
            <label className="block text-xs font-medium text-gray-900 dark:text-gray-100">
              1. Choose Payment Amount
            </label>
            {quoteError ? (
              <p className="text-xs font-semibold text-red-600 dark:text-red-400 neu-inset p-3">
                {quoteError}
              </p>
            ) : !serverQuote ? (
              <SkeletonBox className="h-24 w-full" />
            ) : (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2 p-1.5 neu-inset">
                  <button
                    type="button"
                    onClick={() => setAmountInput(String(minDepositAmount))}
                    className={`py-2.5 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      computedAmountPaid === minDepositAmount
                        ? 'neu-btn-primary'
                        : 'text-gray-600 dark:text-gray-300'
}`}
                  >
                    Minimum {minDepositPercent}% ({formatCurrency(minDepositAmount)})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAmountInput(String(totalPrice))}
                    className={`py-2.5 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      computedAmountPaid === totalPrice
                        ? 'neu-btn-primary'
                        : 'text-gray-600 dark:text-gray-300'
}`}
                  >
                    Full amount ({formatCurrency(totalPrice)})
                  </button>
                </div>
                <FloatingInput
                  label="Or enter another amount (PHP)"
                  inputMode="decimal"
                  numericOnly
                  allowDecimal
                  value={amountInput}
                  onChange={setAmountInput}
                />
                <p
                  className={`text-xs ${
                    isAmountValid ? 'text-gray-600 dark:text-gray-300' : 'text-red-600 dark:text-red-400 font-semibold'
}`}
                >
                  Pay anything from {formatCurrency(minDepositAmount)} to {formatCurrency(totalPrice)}.
                  You can pay the rest later from My Bookings.
                </p>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-gray-900 dark:text-gray-100">
              2. Choose Payment Method (GCash or Visa)
            </label>
            <div className="grid grid-cols-2 gap-2 p-1.5 neu-inset">
              {liveGateways.map((g) => {
                const isGcash = g.provider_name?.toLowerCase().includes('gcash');
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setSelectedChannel(g.id)}
                    className={`py-2.5 px-3 text-xs font-medium rounded-md transition-colors cursor-pointer flex items-center justify-center gap-2 ${
                      selectedChannel === g.id
                        ? 'neu-btn-primary'
                        : 'text-gray-600 dark:text-gray-300'
}`}
                  >
                    {isGcash ? (
                      <Smartphone className="w-3.5 h-3.5" />
                    ) : (
                      <CreditCard className="w-3.5 h-3.5" />
                    )}
                    <span>{g.provider_name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Catering & Forfeiture Policy Banner */}
        <div className="neu-inset-sm p-4 text-xs text-gray-600 dark:text-gray-300 grid sm:grid-cols-2 gap-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <strong className="text-gray-900 dark:text-gray-100 block">
                {systemSettings.forfeiture_days}-Day Cancellation Forfeiture Policy
              </strong>
              <span>
                Cancelling within {systemSettings.forfeiture_days} days of your scheduled date
                forfeits your payment with no refund.
              </span>
            </div>
          </div>
          {packageOption === 'with_catering' && (
            <div className="flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <strong className="text-gray-900 dark:text-gray-100 block">
                  Catering Payment Rule
                </strong>
                <span>
                  At least {formatCurrency(systemSettings.catering_required_amount)} must be settled
                  1 week ({systemSettings.catering_deadline_days} days) before your event.
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Manual Payment Details + Receipt & ID Upload */}
        <div className="grid gap-8 lg:grid-cols-2 pt-2 items-start animate-fadeIn">
          {/* Left: Payment Account Details */}
          <div className="space-y-4">
            <div>
              <h4 className="text-sm font-semibold text-gray-900 dark:text-gray-100 flex items-center gap-2">
                <QrCode className="w-4 h-4 text-gray-500" strokeWidth={1.5} />
                Pay with {activeGateway?.provider_name || 'a manual transfer'}
              </h4>
              <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5">
                Send {formatCurrency(computedAmountPaid)} via{' '}
                {activeGateway?.provider_name || 'GCash or bank transfer'}, then upload the receipt
              </p>
            </div>

            {fetchingGateways ? (
              <div className="payment-slip p-6 space-y-4">
                <SkeletonBox className="h-48 w-48 mx-auto" />
                <SkeletonBox className="h-5 w-40 mx-auto" />
                <SkeletonBox className="h-8 w-48 mx-auto" />
              </div>
            ) : !activeGateway ? (
              <p className="text-xs text-gray-600 dark:text-gray-300 py-6">
                Payment account details are not yet configured.
              </p>
            ) : (
              <div className="payment-slip">
                <div className="flex items-end justify-between gap-4 p-5 sm:p-6">
                  <div className="space-y-1">
                    <p className="text-xs text-gray-600 dark:text-gray-300">Amount to send</p>
                    <p className="font-mono text-2xl sm:text-3xl font-medium tabular-nums text-gray-900 dark:text-gray-100">
                      {formatCurrency(computedAmountPaid)}
                    </p>
                  </div>
                  <p className="text-sm font-medium text-gray-700 dark:text-gray-200 pb-1">
                    {activeGateway.provider_name}
                  </p>
                </div>

                <div className="payment-slip__tear" aria-hidden="true" />

                <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5 p-5 sm:p-6">
                  {activeGateway.qrUrl && (
                    <a
                      href={activeGateway.qrUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="block w-44 shrink-0 aspect-square bg-white rounded-md p-2 border border-gray-200"
                    >
                      <img
                        src={activeGateway.qrUrl}
                        alt={`${activeGateway.provider_name} QR code`}
                        className="h-full w-full object-contain cursor-zoom-in"
                      />
                    </a>
                  )}

                  <dl className="w-full space-y-4 text-sm">
                    <div className="space-y-1">
                      <dt className="text-xs text-gray-600 dark:text-gray-300">Account name</dt>
                      <dd className="font-medium text-gray-900 dark:text-gray-100">
                        {activeGateway.account_name}
                      </dd>
                    </div>
                    <div className="space-y-1">
                      <dt className="text-xs text-gray-600 dark:text-gray-300">
                        {activeGateway.provider_name?.toLowerCase().includes('gcash')
                          ? 'GCash number'
                          : 'Account number'}
                      </dt>
                      <dd className="font-mono font-medium tabular-nums text-gray-900 dark:text-gray-100 select-all">
                        {activeGateway.account_number}
                      </dd>
                    </div>
                    {activeGateway.qrUrl && (
                      <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
                        Scan the code in your banking app or send to the number above
                      </p>
                    )}
                  </dl>
                </div>
              </div>
            )}
          </div>

          {/* Right: Upload Proof Form */}
          <form
            onSubmit={handleManualVerificationSubmit}
            className="neu-inset p-5 sm:p-6 space-y-4"
          >
            <h4 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
              Submit {activeGateway?.provider_name || 'Manual'} Payment Proof
            </h4>

            <FloatingInput
              label="Sender Account Name"
              value={accountName}
              onChange={setAccountName}
              required
            />

            <FloatingInput
              label="Transaction Reference Number (Min 6 chars)"
              value={referenceNumber}
              onChange={(val) => setReferenceNumber(val.replace(/\s+/g, ''))}
              required
              error={
                referenceNumber && !isReferenceValid
                  ? 'Please enter at least 6 characters from your payment receipt.'
                  : null
              }
            />

            <div className="grid gap-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-2 block text-xs font-medium text-gray-900 dark:text-gray-100">
                  Payment Receipt *
                </label>
                <input
                  type="file"
                  ref={receiptInputRef}
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                />
                <button
                  type="button"
                  onClick={() => receiptInputRef.current?.click()}
                  className={`w-full p-3 text-center text-xs font-medium rounded-md transition cursor-pointer ${
                    receiptFile ? 'neu-btn-primary' : 'neu-btn text-gray-600 dark:text-gray-300'
}`}
                >
                  {receiptFile ? 'Receipt Attached' : 'Upload Receipt'}
                </button>
              </div>
              <div>
                <label className="mb-2 block text-xs font-medium text-gray-900 dark:text-gray-100">
                  Valid ID Photo *
                </label>
                <input
                  type="file"
                  ref={idInputRef}
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => setIdFile(e.target.files?.[0] || null)}
                />
                <button
                  type="button"
                  onClick={() => idInputRef.current?.click()}
                  className={`w-full p-3 text-center text-xs font-medium rounded-md transition cursor-pointer ${
                    idFile ? 'neu-btn-primary' : 'neu-btn text-gray-600 dark:text-gray-300'
}`}
                >
                  {idFile ? 'ID Attached' : 'Upload Valid ID'}
                </button>
              </div>
            </div>

            {apiError && (
              <div className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 p-4 rounded-md">
                {apiError}
              </div>
            )}

            <button
              type="submit"
              disabled={!canSubmitManual}
              className="neu-btn-primary w-full py-3.5 text-sm font-semibold"
            >
              {submitting ? 'Submitting Booking...' : 'Submit Payment & Confirm Booking'}
            </button>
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