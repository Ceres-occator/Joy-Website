'use client';

import { Suspense, useState, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  CheckCircle2,
  ChevronDown,
  Copy,
  CreditCard,
  Lock,
  MessageCircle,
  Search,
  Smartphone,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { getAttachmentUrl, uploadBookingAttachment } from '@/utils/attachments';
import {
  formatCurrency,
  formatEventDate,
  formatPackageLabel,
  formatSlotLabel,
  formatStatusLabel,
  formatStayDates,
  sentenceCase,
} from '@/utils/formatters';
import {
  accountChannelValue,
  accountLabel,
  customerPaymentAccounts,
  isGcashAccount,
  referenceHint,
} from '@/utils/paymentAccounts';
import { CONTACT } from '@/utils/contact';
import type { PaymentSetting, SystemSettings } from '@/types';
import BookingRef from '@/components/ui/BookingRef';
import FloatingInput from '@/components/ui/FloatingInput';
import PhoneInput from '@/components/ui/PhoneInput';
import { SkeletonBox } from '@/components/ui/Skeleton';
import UploadField from '@/components/booking/UploadField';
import SlotMark, { slotHalf } from '@/components/booking/SlotMark';

const LAST_REF_KEY = 'joy:lastBookingRef';

// The code of the last booking made on this device, read without a hydration mismatch
function subscribeToStorage(onChange: () => void) {
  window.addEventListener('storage', onChange);
  return () => window.removeEventListener('storage', onChange);
}
function readLastRef(): string | null {
  try {
    return localStorage.getItem(LAST_REF_KEY);
  } catch {
    return null;
  }
}

interface ClientBooking {
  id: string;
  guest_id: string;
  customer_name: string;
  customer_phone: string;
  email?: string | null;
  event_date: string;
  end_date?: string | null;
  total_price: number;
  amount_paid: number;
  remaining_balance: number;
  status: string;
  package_option: string;
  pax_count: number;
  slot_assignment: string;
  payment_gateway?: string;
  payment_channel?: string | null;
  catering_status?: string;
  catering_required_amount?: number;
  catering_deadline_date?: string | null;
  is_forfeited?: boolean;
  forfeiture_reason?: string | null;
  refund_status?: string;
  refund_amount?: number;
  villas?: { name: string };
  villa_id?: string;
}

interface GuestPayment {
  id: string;
  phase: string | null;
  channel: string | null;
  amount: number;
  referenceTail: string | null;
  status: string;
  createdAt: string;
}

type Notice = { tone: 'success' | 'error'; text: string } | null;

const STATUS_COPY: Record<string, { title: string; body: string; tone: 'wait' | 'good' | 'bad' }> = {
  pending_verification: {
    title: "We're checking your payment",
    body: "Your date is held for you. You'll get an SMS as soon as your payment is confirmed.",
    tone: 'wait',
  },
  confirmed: { title: "You're booked", body: 'Your date is confirmed.', tone: 'good' },
  completed: { title: 'Completed', body: 'Thank you for celebrating with us.', tone: 'good' },
  cancelled_request_pending: {
    title: 'Cancellation requested',
    body: 'Our team is reviewing your request and will contact you.',
    tone: 'wait',
  },
  cancelled: { title: 'Cancelled', body: 'This booking was cancelled.', tone: 'bad' },
  rejected: { title: 'Not accepted', body: 'This booking could not be accepted.', tone: 'bad' },
};

const TONE_CLASSES = {
  wait: 'bg-amber-50 border-amber-200 text-amber-700',
  good: 'bg-emerald-50 border-emerald-200 text-emerald-700',
  bad: 'bg-red-50 border-red-200 text-red-700',
};

function paymentStatus(status: string): { label: string; tone: keyof typeof TONE_CLASSES } {
  if (status === 'paid' || status === 'verified') return { label: 'Verified', tone: 'good' };
  if (status === 'rejected' || status === 'failed') return { label: 'Not accepted', tone: 'bad' };
  return { label: 'Waiting for check', tone: 'wait' };
}

function paymentPhase(phase: string | null): string {
  if (phase === 'downpayment') return 'First payment';
  if (phase === 'full_payment') return 'Full payment';
  if (phase === 'follow_up') return 'Top-up';
  return sentenceCase(phase) || 'Payment';
}

function cateringStatusLabel(status: string | undefined): string {
  if (status === 'confirmed') return 'Paid';
  if (status === 'flagged_unpaid') return 'Unpaid after the deadline';
  if (status === 'cancelled_unpaid') return 'Cancelled, unpaid';
  return 'Waiting for payment';
}

function daysUntil(dateString: string): number {
  const [y, m, d] = dateString.split('-').map(Number);
  const target = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}

function GuestPortalContent() {
  const supabase = createClient();
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialRef = searchParams.get('guest_id');
  const justReceived = searchParams.get('received') === '1';

  const [inputToken, setInputToken] = useState(initialRef || '');
  const lastRef = useSyncExternalStore(subscribeToStorage, readLastRef, () => null);
  const [booking, setBooking] = useState<ClientBooking | null>(null);
  const [payments, setPayments] = useState<GuestPayment[]>([]);
  const [loading, setLoading] = useState(Boolean(initialRef));
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [copied, setCopied] = useState(false);

  // Change request form
  const [formName, setFormName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPax, setFormPax] = useState<number>(10);
  const [formPkg, setFormPkg] = useState('with_catering');
  const [formSlot, setFormSlot] = useState('day');
  const [formDate, setFormDate] = useState('');
  const [savingChanges, setSavingChanges] = useState(false);

  // Balance payment
  const [showPay, setShowPay] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState<string>('');
  const [refNum, setRefNum] = useState('');
  const [accName, setAccName] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [triedPay, setTriedPay] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [accounts, setAccounts] = useState<PaymentSetting[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const payPanelRef = useRef<HTMLDivElement>(null);

  // Cancellation
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const keepBookingRef = useRef<HTMLButtonElement>(null);

  const [systemSettings, setSystemSettings] = useState<Pick<
    SystemSettings,
    'forfeiture_days' | 'catering_required_amount'
  >>({ forfeiture_days: 7, catering_required_amount: 10000 });

  async function lookupByGuestToken(token: string) {
    setLoading(true);
    setLookupError(null);
    try {
      const cleanToken = token.trim().replace(/^#/, '').toUpperCase();
      const res = await fetch('/api/booking/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'lookup', guestId: cleanToken }),
      });
      const payload = await res.json().catch(() => null);

      if (res.ok && payload?.booking) {
        const record = payload.booking as ClientBooking;
        setBooking(record);
        setPayments(Array.isArray(payload.payments) ? payload.payments : []);
        setFormName(record.customer_name);
        setFormPhone(record.customer_phone);
        setFormEmail(record.email || '');
        setFormPax(record.pax_count);
        setFormPkg(record.package_option);
        setFormSlot(record.slot_assignment);
        setFormDate(record.event_date);
        setAccName((prev) => prev || record.customer_name);
        try {
          localStorage.setItem(LAST_REF_KEY, record.guest_id);
        } catch {
          // storage blocked; nothing to remember
        }
      } else {
        setBooking(null);
        setLookupError(
          res.status === 404
            ? "We couldn't find a booking with that code. Check the code in your SMS, or message us."
            : payload?.error || 'We could not look up your booking right now. Please try again.'
        );
      }
    } catch {
      setLookupError('We could not reach the server. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    async function initPortal() {
      const [{ data: rows }, settingsRes] = await Promise.all([
        supabase.from('payment_settings').select('*').order('id'),
        fetch('/api/system-settings').catch(() => null),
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

      if (settingsRes?.ok) {
        const sJson = await settingsRes.json();
        if (sJson?.settings) setSystemSettings(sJson.settings);
      }
    }
    initPortal().catch((err) => console.error('Failed to load payment accounts:', err));

    // Opening a link with ?guest_id= loads that booking once; `loading` already starts true for it
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (initialRef) lookupByGuestToken(initialRef);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeAccount = useMemo(
    () => accounts.find((a) => a.id === selectedAccountId) || accounts[0],
    [accounts, selectedAccountId]
  );
  const reference = referenceHint(activeAccount);

  const waitingTotal = payments
    .filter((p) => paymentStatus(p.status).tone === 'wait')
    .reduce((sum, p) => sum + p.amount, 0);
  const balance = Number(booking?.remaining_balance || 0);
  const suggestedTopUp = Math.max(0, balance - waitingTotal);

  const isClosed =
    !!booking && ['completed', 'archived', 'cancelled', 'rejected'].includes(booking.status.toLowerCase());

  const openPayPanel = () => {
    setShowPay(true);
    setPaymentAmount(String(suggestedTopUp || balance));
    requestAnimationFrame(() =>
      payPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    );
  };

  const copyRef = async () => {
    if (!booking) return;
    try {
      await navigator.clipboard.writeText(booking.guest_id);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard blocked: the code is selectable
    }
  };

  const handleVerifyToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputToken.trim()) {
      setLookupError('Enter the booking code from your SMS, for example JOY-738912.');
      return;
    }
    await lookupByGuestToken(inputToken);
  };

  const handleSaveChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!booking || isClosed) return;
    setSavingChanges(true);
    setNotice(null);
    try {
      const res = await fetch('/api/booking/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'change_request',
          bookingId: booking.id,
          guestId: booking.guest_id,
          villaId: booking.villa_id,
          customerName: formName.trim(),
          customerPhone: formPhone.trim(),
          email: formEmail.trim() || null,
          eventDate: formDate,
          slotAssignment: formSlot === 'day' ? 'day' : 'evening',
          paxCount: Number(formPax),
          packageOption: formPkg,
        }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) throw new Error(payload?.error || 'We could not send your changes right now.');
      setNotice({
        tone: 'success',
        text: 'Change request sent. Your booking updates once our team approves it.',
      });
    } catch (err: any) {
      setNotice({ tone: 'error', text: err.message || 'We could not send your changes. Please try again.' });
    } finally {
      setSavingChanges(false);
    }
  };

  const handleInstallmentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!booking || isClosed || !activeAccount) return;
    setTriedPay(true);
    const amt = Number(paymentAmount || 0);
    if (amt <= 0 || amt > balance || refNum.trim().length < 4 || !accName.trim() || !receiptFile) {
      return;
    }

    setUploading(true);
    setNotice(null);
    try {
      const filePath = await uploadBookingAttachment(receiptFile, 'receipt');
      const res = await fetch('/api/booking/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'manual_installment',
          bookingId: booking.id,
          guestId: booking.guest_id,
          channel: accountChannelValue(activeAccount),
          amount: amt,
          accountName: accName.trim(),
          referenceNumber: refNum.trim(),
          receiptFilePath: filePath,
        }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) throw new Error(payload?.error || 'We could not send your payment.');

      setRefNum('');
      setReceiptFile(null);
      setTriedPay(false);
      setShowPay(false);
      setNotice({
        tone: 'success',
        text: `Payment of ${formatCurrency(amt)} sent. It shows below as "Waiting for check" until our team confirms it.`,
      });
      await lookupByGuestToken(booking.guest_id);
    } catch (err: any) {
      setNotice({ tone: 'error', text: err.message || 'We could not send your payment. Please try again.' });
    } finally {
      setUploading(false);
    }
  };

  const handleRequestCancellation = async () => {
    if (!booking || isClosed) return;
    const days = daysUntil(booking.event_date);
    setCancelling(true);
    setNotice(null);
    try {
      const res = await fetch('/api/booking/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'cancellation_request',
          bookingId: booking.id,
          guestId: booking.guest_id,
          summary: `Requested booking cancellation (${days} days before the date; forfeiture threshold: ${systemSettings.forfeiture_days} days)`,
        }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) throw new Error(payload?.error || 'We could not send your cancellation request.');
      setConfirmingCancel(false);
      setNotice({ tone: 'success', text: 'Cancellation request sent. Our team will contact you.' });
      await lookupByGuestToken(booking.guest_id);
    } catch (err: any) {
      setNotice({ tone: 'error', text: err.message || 'We could not send your request. Please try again.' });
    } finally {
      setCancelling(false);
    }
  };

  useEffect(() => {
    if (confirmingCancel) keepBookingRef.current?.focus();
  }, [confirmingCancel]);

  // ---------------------------------------------------------------- loading
  if (loading && !booking) {
    return (
      <div className="max-w-5xl mx-auto px-2 sm:px-4 py-8 space-y-4" aria-busy="true">
        <SkeletonBox className="h-24 w-full" />
        <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
          <SkeletonBox className="h-72 w-full" />
          <SkeletonBox className="h-56 w-full" />
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------- lookup
  if (!booking) {
    return (
      <div className="max-w-md mx-auto px-0 py-12 space-y-6 animate-fadeIn">
        <div className="space-y-2">
          <h2 className="text-3xl font-semibold text-gray-900 dark:text-gray-100">Find your booking</h2>
          <p className="text-base text-gray-600 dark:text-gray-300 leading-relaxed">
            Enter the booking code from your SMS to check its status, pay the balance or request
            changes.
          </p>
        </div>

        {lastRef && (
          <button
            type="button"
            onClick={() => {
              setInputToken(lastRef);
              lookupByGuestToken(lastRef);
            }}
            className="neu-card-sm w-full flex items-center justify-between gap-3 p-4 text-left hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
          >
            <span className="text-sm text-gray-700 dark:text-gray-200">Continue with your last booking</span>
            <BookingRef code={lastRef} />
          </button>
        )}

        <form onSubmit={handleVerifyToken} noValidate className="neu-card p-6 sm:p-8 space-y-4">
          <label htmlFor="booking-code" className="block text-sm font-medium text-gray-900 dark:text-gray-100">
            Booking code
          </label>
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-gray-500 absolute left-3.5 pointer-events-none" strokeWidth={1.5} />
            <input
              id="booking-code"
              type="text"
              autoComplete="off"
              value={inputToken}
              onChange={(e) => setInputToken(e.target.value)}
              placeholder="JOY-738912"
              aria-invalid={lookupError ? true : undefined}
              aria-describedby={lookupError ? 'lookup-error' : undefined}
              className="neu-input w-full pl-10 pr-4 py-3.5 text-base font-mono font-medium text-gray-900 dark:text-gray-100 uppercase placeholder:normal-case placeholder:font-normal"
            />
          </div>
          {lookupError && (
            <p id="lookup-error" role="alert" className="text-sm text-red-600 dark:text-red-400">
              {lookupError}
            </p>
          )}
          <button type="submit" disabled={loading} className="neu-btn-primary w-full py-3.5 text-base">
            {loading ? 'Looking up…' : 'Find my booking'}
          </button>
        </form>

        <p className="text-sm text-gray-600 dark:text-gray-300">
          Lost your code?{' '}
          <a
            href={CONTACT.messengerUrl}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-emerald-700 hover:underline underline-offset-4"
          >
            Message us on Messenger
          </a>{' '}
          with your name and date and we&apos;ll send it again.
        </p>
      </div>
    );
  }

  const status = STATUS_COPY[booking.status] || {
    title: formatStatusLabel(booking.status),
    body: '',
    tone: 'wait' as const,
  };
  const dateLine =
    booking.package_option === 'accommodation_only'
      ? formatStayDates(booking.event_date, booking.end_date, booking.package_option)
      : `${formatEventDate(booking.event_date)} · ${formatSlotLabel(booking.slot_assignment)}`;
  const daysLeft = daysUntil(booking.event_date);
  const insideForfeitWindow = daysLeft <= Number(systemSettings.forfeiture_days || 7);

  // ---------------------------------------------------------------- booking
  return (
    <div className="max-w-5xl mx-auto px-2 sm:px-4 py-8 space-y-6 animate-fadeIn">
      {justReceived && !isClosed && (
        <section className="neu-card p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-5 justify-between">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-6 h-6 shrink-0 text-emerald-700 mt-0.5" strokeWidth={1.5} />
            <div className="space-y-1">
              <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100">Booking received</h2>
              <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed max-w-md">
                Keep this code. It&apos;s how you come back to this page, and it&apos;s in the SMS we
                sent{booking.email ? ' and in your email' : ''}.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="select-all">
              <BookingRef code={booking.guest_id} size="lg" />
            </span>
            <button
              type="button"
              onClick={copyRef}
              className="neu-btn inline-flex items-center gap-2 px-3 py-2.5 text-sm"
              aria-live="polite"
            >
              <Copy className="w-4 h-4" strokeWidth={1.5} />
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </section>
      )}

      {notice && (
        <div
          role={notice.tone === 'error' ? 'alert' : 'status'}
          className={`rounded-md border p-4 text-sm flex items-start justify-between gap-3 ${
            notice.tone === 'error' ? TONE_CLASSES.bad : TONE_CLASSES.good
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="shrink-0 text-sm font-medium underline underline-offset-4"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Header: what, when, and where it stands */}
      <header className="space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-2">
            {!justReceived && <BookingRef code={booking.guest_id} />}
            <h2 className="text-2xl sm:text-3xl font-semibold text-gray-900 dark:text-gray-100">
              {booking.villas?.name || 'Your booking'}
            </h2>
            <p className="flex items-center gap-2 text-base text-gray-600 dark:text-gray-300">
              <SlotMark half={slotHalf(booking.slot_assignment, booking.package_option === 'accommodation_only')} />
              {dateLine}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setBooking(null);
              setInputToken('');
              setNotice(null);
              router.replace('/my-bookings');
            }}
            className="shrink-0 text-sm font-medium text-gray-600 dark:text-gray-300 hover:text-gray-900 underline-offset-4 hover:underline"
          >
            Other booking
          </button>
        </div>

        <div className={`rounded-md border p-4 ${TONE_CLASSES[status.tone]}`}>
          <p className="font-medium">{status.title}</p>
          {status.body && <p className="text-sm text-gray-700 dark:text-gray-200 mt-0.5">{status.body}</p>}
          {booking.is_forfeited && booking.forfeiture_reason && (
            <p className="text-sm mt-1">{booking.forfeiture_reason}</p>
          )}
          {booking.refund_status && booking.refund_status !== 'none' && (
            <p className="text-sm mt-1 text-gray-700 dark:text-gray-200">
              Refund: {sentenceCase(booking.refund_status).toLowerCase()}
              {booking.refund_amount ? `, ${formatCurrency(booking.refund_amount)}` : ''}
            </p>
          )}
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px] items-start">
        {/* Money: first on phones, right column on desktop */}
        <section className="lg:order-2 lg:sticky lg:top-24 space-y-4" aria-labelledby="balance-heading">
          <div className="neu-card p-5 sm:p-6 space-y-4">
            <h3 id="balance-heading" className="text-base font-semibold text-gray-900 dark:text-gray-100">
              Payment
            </h3>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-gray-600 dark:text-gray-300">Total</dt>
                <dd className="font-mono text-gray-900 dark:text-gray-100">{formatCurrency(booking.total_price)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-gray-600 dark:text-gray-300">Paid and verified</dt>
                <dd className="font-mono text-gray-900 dark:text-gray-100">{formatCurrency(booking.amount_paid)}</dd>
              </div>
              {waitingTotal > 0 && (
                <div className="flex justify-between">
                  <dt className="text-gray-600 dark:text-gray-300">Waiting for our check</dt>
                  <dd className="font-mono text-amber-700">{formatCurrency(waitingTotal)}</dd>
                </div>
              )}
              <div className="flex justify-between border-t border-gray-200 dark:border-gray-800 pt-3">
                <dt className="font-medium text-gray-900 dark:text-gray-100">Balance</dt>
                <dd className="font-mono text-lg font-medium text-gray-900 dark:text-gray-100">
                  {formatCurrency(balance)}
                </dd>
              </div>
            </dl>

            {isClosed ? null : balance <= 0 ? (
              <p className="flex items-center gap-2 text-sm text-emerald-700">
                <CheckCircle2 className="w-4 h-4" strokeWidth={1.5} /> Fully paid
              </p>
            ) : suggestedTopUp <= 0 ? (
              <p className="text-sm text-gray-600 dark:text-gray-300">
                The rest is already waiting for our check. No need to send it again.
              </p>
            ) : !showPay ? (
              <button type="button" onClick={openPayPanel} className="neu-btn-primary w-full py-3 text-base">
                Pay balance
              </button>
            ) : null}

            {booking.package_option === 'with_catering' && (
              <p className="text-sm text-gray-600 dark:text-gray-300 border-t border-gray-200 dark:border-gray-800 pt-3">
                Catering: at least{' '}
                {formatCurrency(booking.catering_required_amount || systemSettings.catering_required_amount)} by{' '}
                {booking.catering_deadline_date
                  ? formatEventDate(booking.catering_deadline_date)
                  : 'one week before the event'}
                . {cateringStatusLabel(booking.catering_status)}.
              </p>
            )}
          </div>

          {showPay && !isClosed && (
            <div ref={payPanelRef} className="neu-card p-5 sm:p-6 space-y-5 scroll-mt-24">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">Pay the balance</h3>
                <button
                  type="button"
                  onClick={() => setShowPay(false)}
                  className="text-sm text-gray-600 dark:text-gray-300 hover:underline underline-offset-4"
                >
                  Close
                </button>
              </div>

              {waitingTotal > 0 && (
                <p className="text-sm text-gray-600 dark:text-gray-300">
                  {formatCurrency(waitingTotal)} is already waiting for our check, so the amount
                  below leaves it out.
                </p>
              )}

              {accounts.length > 1 && (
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
                        className={`py-2.5 px-2 rounded-md text-sm font-medium flex items-center justify-center gap-2 transition-colors ${
                          selected ? 'neu-btn-primary' : 'text-gray-700 dark:text-gray-200 hover:bg-white dark:hover:bg-gray-800'
                        }`}
                      >
                        <Icon className="w-4 h-4" strokeWidth={1.5} />
                        {accountLabel(account)}
                      </button>
                    );
                  })}
                </div>
              )}

              <FloatingInput
                label={`Amount (up to ${formatCurrency(balance)})`}
                value={paymentAmount}
                numericOnly
                allowDecimal
                zeroAsEmpty
                onChange={setPaymentAmount}
                error={
                  triedPay && (Number(paymentAmount) <= 0 || Number(paymentAmount) > balance)
                    ? `Enter an amount from ₱1 to ${formatCurrency(balance)}.`
                    : null
                }
              />

              {activeAccount ? (
                <div className="payment-slip">
                  <div className="flex items-end justify-between gap-4 p-5">
                    <div className="space-y-1">
                      <p className="text-sm text-gray-600 dark:text-gray-300">Amount to send</p>
                      <p className="font-mono text-2xl font-medium text-gray-900 dark:text-gray-100">
                        {formatCurrency(Number(paymentAmount) || 0)}
                      </p>
                    </div>
                    <p className="text-sm font-medium text-gray-700 dark:text-gray-200 pb-1">
                      {accountLabel(activeAccount)}
                    </p>
                  </div>
                  <div className="payment-slip__tear" aria-hidden="true" />
                  <div className="flex items-start gap-4 p-5">
                    {activeAccount.qrUrl && (
                      <a
                        href={activeAccount.qrUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="block w-32 shrink-0 aspect-square bg-white rounded-md p-2 border border-gray-200"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={activeAccount.qrUrl}
                          alt={`${accountLabel(activeAccount)} QR code`}
                          className="h-full w-full object-contain"
                        />
                      </a>
                    )}
                    <dl className="space-y-3 text-sm min-w-0">
                      <div>
                        <dt className="text-gray-600 dark:text-gray-300">Account name</dt>
                        <dd className="font-medium text-gray-900 dark:text-gray-100">{activeAccount.account_name}</dd>
                      </div>
                      <div>
                        <dt className="text-gray-600 dark:text-gray-300">
                          {isGcashAccount(activeAccount) ? 'GCash number' : 'Account number'}
                        </dt>
                        <dd className="font-mono font-medium text-gray-900 dark:text-gray-100 select-all break-all">
                          {activeAccount.account_number}
                        </dd>
                      </div>
                    </dl>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-gray-600 dark:text-gray-300">
                  Online payment isn&apos;t set up yet.{' '}
                  <a href={CONTACT.messengerUrl} target="_blank" rel="noreferrer" className="font-medium text-emerald-700 hover:underline underline-offset-4">
                    Message us
                  </a>{' '}
                  for the payment details.
                </p>
              )}

              <form onSubmit={handleInstallmentSubmit} noValidate className="space-y-4">
                <FloatingInput
                  label="Name on the paying account"
                  value={accName}
                  onChange={setAccName}
                  required
                  error={triedPay && !accName.trim() ? 'Enter the name shown on the paying account.' : null}
                />
                <div className="space-y-2">
                  <FloatingInput
                    label={reference.label}
                    value={refNum}
                    onChange={(v) => setRefNum(v.replace(/\s+/g, ''))}
                    required
                    error={triedPay && refNum.trim().length < 4 ? 'Copy the full reference number from your receipt.' : null}
                  />
                  <p className="text-xs text-gray-600 dark:text-gray-300">{reference.hint}</p>
                </div>
                <UploadField
                  label="Payment receipt"
                  hint="Screenshot of the confirmation"
                  file={receiptFile}
                  onChange={setReceiptFile}
                  error={triedPay && !receiptFile ? 'Add a photo of your receipt.' : null}
                />
                <button
                  type="submit"
                  disabled={uploading || !activeAccount}
                  className="neu-btn-primary w-full py-3 text-base"
                >
                  {uploading ? 'Sending…' : 'Send payment for checking'}
                </button>
              </form>
            </div>
          )}
        </section>

        <div className="lg:order-1 space-y-6">
          {/* Payments the guest has sent */}
          <section className="neu-card p-5 sm:p-6 space-y-4" aria-labelledby="payments-heading">
            <h3 id="payments-heading" className="text-base font-semibold text-gray-900 dark:text-gray-100">
              Your payments
            </h3>
            {payments.length === 0 ? (
              <p className="text-sm text-gray-600 dark:text-gray-300">No payments yet.</p>
            ) : (
              <ul className="divide-y divide-gray-200 dark:divide-gray-800">
                {payments.map((p) => {
                  const s = paymentStatus(p.status);
                  return (
                    <li key={p.id} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-4">
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                          {paymentPhase(p.phase)}
                          <span className="font-normal text-gray-600 dark:text-gray-300">
                            {' '}
                            · {p.channel === 'gcash' ? 'GCash' : p.channel || 'Payment'}
                          </span>
                        </p>
                        <p className="text-xs text-gray-600 dark:text-gray-300">
                          {new Date(p.createdAt).toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric' })}
                          {p.referenceTail ? ` · ref ending ${p.referenceTail}` : ''}
                        </p>
                        {s.tone === 'bad' && (
                          <a
                            href={CONTACT.messengerUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 hover:underline underline-offset-4"
                          >
                            <MessageCircle className="w-3.5 h-3.5" strokeWidth={1.5} /> Ask us why
                          </a>
                        )}
                      </div>
                      <div className="text-right shrink-0 space-y-1">
                        <p className="font-mono text-sm text-gray-900 dark:text-gray-100">{formatCurrency(p.amount)}</p>
                        <span className={`inline-block rounded border px-2 py-0.5 text-xs ${TONE_CLASSES[s.tone]}`}>
                          {s.label}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Booking details, read-only */}
          <section className="neu-card p-5 sm:p-6 space-y-4" aria-labelledby="details-heading">
            <h3 id="details-heading" className="text-base font-semibold text-gray-900 dark:text-gray-100">
              Booking details
            </h3>
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 text-sm">
              {[
                ['Date', dateLine],
                ['Package', formatPackageLabel(booking.package_option)],
                ['Guests', String(booking.pax_count)],
                ['Name', booking.customer_name],
                ['Mobile', booking.customer_phone],
                ...(booking.email ? [['Email', booking.email]] : []),
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-gray-600 dark:text-gray-300">{label}</dt>
                  <dd className="text-gray-900 dark:text-gray-100 break-words">{value}</dd>
                </div>
              ))}
            </dl>
          </section>

          {isClosed ? (
            <p className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
              <Lock className="w-4 h-4" strokeWidth={1.5} />
              This booking is closed, so it can&apos;t be changed.{' '}
              <a href={CONTACT.messengerUrl} target="_blank" rel="noreferrer" className="font-medium text-emerald-700 hover:underline underline-offset-4">
                Message us
              </a>
            </p>
          ) : (
            <section className="space-y-3" aria-label="Changes and cancellation">
              <details className="group neu-card">
                <summary className="flex cursor-pointer list-none items-center justify-between p-5 sm:p-6 text-base font-medium text-gray-900 dark:text-gray-100">
                  Request changes
                  <ChevronDown className="w-4 h-4 text-gray-500 transition-transform group-open:rotate-180" strokeWidth={1.5} />
                </summary>
                <form onSubmit={handleSaveChanges} className="grid gap-4 sm:grid-cols-2 px-5 pb-5 sm:px-6 sm:pb-6">
                  <p className="sm:col-span-2 text-sm text-gray-600 dark:text-gray-300">
                    Our team reviews every change before it applies. A new date or more guests may
                    change the price.
                  </p>
                  <FloatingInput label="Full name" value={formName} onChange={setFormName} required />
                  <FloatingInput label="Email (optional)" type="email" value={formEmail} onChange={setFormEmail} />
                  <div className="sm:col-span-2">
                    <PhoneInput label="Mobile number" value={formPhone} onChange={setFormPhone} required />
                  </div>
                  <div>
                    <label htmlFor="change-date" className="block text-sm font-medium text-gray-900 dark:text-gray-100 mb-2">
                      Date
                    </label>
                    <input
                      id="change-date"
                      type="date"
                      required
                      value={formDate}
                      onChange={(e) => setFormDate(e.target.value)}
                      className="neu-input w-full px-4 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="change-slot" className="block text-sm font-medium text-gray-900 dark:text-gray-100 mb-2">
                      Time
                    </label>
                    <select
                      id="change-slot"
                      value={formSlot}
                      onChange={(e) => setFormSlot(e.target.value)}
                      className="neu-input w-full px-4 py-2.5 text-sm"
                    >
                      <option value="day">Daytime, 8 AM to 5 PM</option>
                      <option value="evening">Evening, 6 PM to 7 AM</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="change-package" className="block text-sm font-medium text-gray-900 dark:text-gray-100 mb-2">
                      Package
                    </label>
                    <select
                      id="change-package"
                      value={formPkg}
                      onChange={(e) => setFormPkg(e.target.value)}
                      className="neu-input w-full px-4 py-2.5 text-sm"
                    >
                      <option value="with_catering">With catering</option>
                      <option value="venue_only">Venue only</option>
                      <option value="accommodation_only">Overnight stay</option>
                    </select>
                  </div>
                  <FloatingInput
                    label="Guests"
                    value={formPax}
                    numericOnly
                    onChange={(val) => setFormPax(Math.max(1, Number(val || 1)))}
                    required
                  />
                  <div className="sm:col-span-2">
                    <button type="submit" disabled={savingChanges} className="neu-btn px-5 py-3 text-sm font-medium">
                      {savingChanges ? 'Sending…' : 'Send change request'}
                    </button>
                  </div>
                </form>
              </details>

              {booking.status !== 'cancelled_request_pending' && (
                <div className="neu-card p-5 sm:p-6 space-y-3">
                  {!confirmingCancel ? (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <p className="text-sm text-gray-600 dark:text-gray-300">
                        Can&apos;t make it? Cancelling within {systemSettings.forfeiture_days} days of
                        your date forfeits what you&apos;ve paid.
                      </p>
                      <button
                        type="button"
                        onClick={() => setConfirmingCancel(true)}
                        className="shrink-0 text-sm font-medium text-red-700 hover:underline underline-offset-4 self-start sm:self-center"
                      >
                        Cancel booking
                      </button>
                    </div>
                  ) : (
                    <div role="alertdialog" aria-labelledby="cancel-title" aria-describedby="cancel-body" className="space-y-4">
                      <h3 id="cancel-title" className="text-base font-semibold text-gray-900 dark:text-gray-100">
                        Cancel this booking?
                      </h3>
                      <p id="cancel-body" className="text-sm text-gray-700 dark:text-gray-200 leading-relaxed">
                        {insideForfeitWindow
                          ? `Your date is ${daysLeft <= 0 ? 'today or past' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} away`}, inside the ${systemSettings.forfeiture_days}-day window. If you cancel, the ${formatCurrency(booking.amount_paid)} you've paid is forfeited and can't be refunded.`
                          : `Your date is ${daysLeft} days away, outside the ${systemSettings.forfeiture_days}-day window. Our team will review your request and contact you about your ${formatCurrency(booking.amount_paid)} payment.`}
                      </p>
                      <div className="flex flex-col sm:flex-row gap-3">
                        <button
                          ref={keepBookingRef}
                          type="button"
                          onClick={() => setConfirmingCancel(false)}
                          className="neu-btn-primary px-5 py-3 text-sm"
                        >
                          Keep my booking
                        </button>
                        <button
                          type="button"
                          onClick={handleRequestCancellation}
                          disabled={cancelling}
                          className="neu-btn px-5 py-3 text-sm font-medium text-red-700"
                        >
                          {cancelling
                            ? 'Sending…'
                            : insideForfeitWindow
                            ? `Cancel and forfeit ${formatCurrency(booking.amount_paid)}`
                            : 'Request cancellation'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

export default function GuestPortalPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-md mx-auto px-4 py-16 space-y-4">
          <SkeletonBox className="h-8 w-56" />
          <SkeletonBox className="h-36 w-full rounded-lg" />
        </div>
      }
    >
      <GuestPortalContent />
    </Suspense>
  );
}
