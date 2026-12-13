'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Receipt, ChevronRight, ChevronLeft, Banknote, CreditCard } from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { calculateNights, getDayGroup } from '@/utils/dateHelpers';
import { formatCurrency, formatEventDate, formatSlotLabel } from '@/utils/formatters';
import AvailabilityCalendar from './AvailabilityCalendar';
import BookingSteps from './BookingSteps';
import SlotMark, { slotHalf } from './SlotMark';
import { calculateBookingPrice, getVillaPricingRules } from '@/utils/pricing';
import type {
  BookingPurpose,
  PackageOption,
  PackageRow,
  RateTierRow,
  SystemSettings,
  TimeSlot,
} from '@/types';
import FloatingInput, { EMAIL_REGEX } from '@/components/ui/FloatingInput';
import PhoneInput from '@/components/ui/PhoneInput';
import { SkeletonBox } from '@/components/ui/Skeleton';
import BookingPolicyModal from './BookingPolicyModal';
import { E164_PHONE_REGEX, NO_HTML_REGEX, normalizeToE164 } from '@/schema/booking';

interface BookingFormProps {
  villaId: string;
  villaTitle: string;
  categoryType: string[];
  initialMinDepositPercent?: number;
  initialPackages?: PackageRow[];
  initialRateTiers?: RateTierRow[];
  /** When true, enables the unified Admin Walk-In Cash/Online checkout directly in Step 3 */
  isWalkInMode?: boolean;
  onWalkInSuccess?: (booking: any) => void;
}

export default function BookingForm({
  villaId,
  villaTitle,
  categoryType = [],
  initialMinDepositPercent,
  initialPackages = [],
  initialRateTiers = [],
  isWalkInMode = false,
  onWalkInSuccess,
}: BookingFormProps) {
  const router = useRouter();
  const supabase = createClient();

  // Wizard Step (1: Schedule & Package, 2: Guests & Contact, 3: Review & Payment)
  const [step, setStep] = useState<1 | 2 | 3>(1);

  const [agreeTerms, setAgreeTerms] = useState(isWalkInMode);
  const [agreePrivacy, setAgreePrivacy] = useState(isWalkInMode);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('+63');
  const [email, setEmail] = useState('');

  const [eventDate, setEventDate] = useState('');
  const [checkInDate, setCheckInDate] = useState('');
  const [checkOutDate, setCheckOutDate] = useState('');

  const [timeSlot, setTimeSlot] = useState<TimeSlot>('day');
  const [eventType, setEventType] = useState('Birthday');

  const [dbPackages, setDbPackages] = useState<PackageRow[]>(initialPackages);
  const [dbRateTiers, setDbRateTiers] = useState<RateTierRow[]>(initialRateTiers);
  const [fetchingDb, setFetchingDb] = useState<boolean>(
    initialPackages.length === 0 || initialRateTiers.length === 0
  );
  const [villaMinDepositPercent, setVillaMinDepositPercent] = useState<number>(
    Number(initialMinDepositPercent ?? 50)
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

  const [selectedBasePaxTier, setSelectedBasePaxTier] = useState<number>(0);
  const [excessPaxInput, setExcessPaxInput] = useState<number>(0);
  const [accommodationGuestCount, setAccommodationGuestCount] = useState<number>(1);

  const [addOptionalOvernight, setAddOptionalOvernight] = useState<boolean>(false);
  const [overnightGuestsCount, setOvernightGuestsCount] = useState<number>(1);

  const [availabilityMap, setAvailabilityMap] = useState<Record<string, string[]>>({});
  const [activePopup, setActivePopup] = useState<'faq' | 'terms' | 'privacy' | null>(null);
  // Set when Next is pressed with something missing, so the reasons show instead of a dead button
  const [triedStep, setTriedStep] = useState<0 | 1 | 2 | 3>(0);

  // Admin Walk-In Direct Payment States
  const [walkInGateway, setWalkInGateway] = useState<'cash' | 'gcash' | 'visa'>('cash');
  const [walkInPaymentPlan, setWalkInPaymentPlan] = useState<'half' | 'full' | 'custom'>('full');
  const [walkInCustomAmount, setWalkInCustomAmount] = useState<string>('');
  const [walkInRefNumber, setWalkInRefNumber] = useState<string>('');
  const [walkInSubmitting, setWalkInSubmitting] = useState(false);

  const offersEvents = categoryType.some((cat) => cat.toLowerCase() === 'events');
  const offersAccommodation = categoryType.some((cat) => cat.toLowerCase() === 'accommodation');
  const offersBoth = offersEvents && offersAccommodation;

  const [bookingPurpose, setBookingPurpose] = useState<BookingPurpose>(() => {
    if (offersAccommodation && !offersEvents) return 'accommodation';
    return 'events';
  });

  const [packageOption, setPackageOption] = useState<PackageOption>('with_catering');

  const villaRules = useMemo(() => getVillaPricingRules(villaTitle), [villaTitle]);

  useEffect(() => {
    if (timeSlot !== 'evening') {
      setAddOptionalOvernight(false);
    }
  }, [timeSlot]);

  useEffect(() => {
    async function loadPackagesAndSettings() {
      setFetchingDb(true);
      try {
        // Fetch villa with foreign-key joined packages and nested rate_tiers
        const [villaJoinRes, pkgsJoinRes, availRes, settingsRes] = await Promise.all([
          supabase
            .from('villas')
            .select('*, packages(*, rate_tiers(*))')
            .eq('id', villaId)
            .maybeSingle(),
          supabase
            .from('packages')
            .select('*, rate_tiers(*)')
            .eq('villa_id', villaId),
          fetch(`/api/villas/${villaId}/availability?year=${new Date().getFullYear()}&month=all`),
          fetch('/api/system-settings'),
        ]);

        if (villaJoinRes.data && villaJoinRes.data.min_deposit_percent != null) {
          setVillaMinDepositPercent(Number(villaJoinRes.data.min_deposit_percent));
        }

        // Resolve packages from joined villa response or direct packages response
        const rawPkgs: Array<any> =
          Array.isArray((villaJoinRes.data as any)?.packages) &&
          (villaJoinRes.data as any).packages.length > 0
            ? (villaJoinRes.data as any).packages
            : Array.isArray(pkgsJoinRes.data) && pkgsJoinRes.data.length > 0
            ? pkgsJoinRes.data
            : [];

        let resolvedPackages: PackageRow[] = rawPkgs.map((p) => ({
          id: p.id,
          villa_id: p.villa_id,
          name: p.name,
          excess_pax_rate: Number(p.excess_pax_rate || 0),
        }));

        if (resolvedPackages.length === 0) {
          const { data: fallbackPkgs } = await supabase
            .from('packages')
            .select('*')
            .eq('villa_id', villaId);
          if (fallbackPkgs && fallbackPkgs.length > 0) {
            resolvedPackages = fallbackPkgs as PackageRow[];
          }
        }

        if (resolvedPackages.length > 0) {
          setDbPackages(resolvedPackages);

          // Resolve rate_tiers from nested join or direct rate_tiers query
          let resolvedTiers: RateTierRow[] = rawPkgs.flatMap((p) =>
            Array.isArray(p.rate_tiers) ? p.rate_tiers : []
          );

          if (resolvedTiers.length === 0) {
            const pkgIds = resolvedPackages.map((p) => p.id);
            const { data: fallbackTiers } = await supabase
              .from('rate_tiers')
              .select('*')
              .in('package_id', pkgIds)
              .order('base_pax', { ascending: true });
            if (fallbackTiers) {
              resolvedTiers = fallbackTiers as RateTierRow[];
            }
          }

          if (resolvedTiers.length > 0) {
            setDbRateTiers(resolvedTiers);
          }
        }

        if (availRes.ok) {
          const blockData = await availRes.json();
          if (blockData?.availability) setAvailabilityMap(blockData.availability);
        }

        if (settingsRes.ok) {
          const sData = await settingsRes.json();
          if (sData?.settings) setSystemSettings(sData.settings);
        }
      } catch (err) {
        console.error('Failed to load booking rates or settings:', err);
      } finally {
        setFetchingDb(false);
      }
    }
    if (villaId) loadPackagesAndSettings();
  }, [villaId, supabase]);

  useEffect(() => {
    if (bookingPurpose === 'accommodation') {
      setPackageOption('accommodation_only');
      setAccommodationGuestCount(villaRules.basePax);
      setExcessPaxInput(0);
    } else {
      const eventPkgs = dbPackages.filter((p) => p.name !== 'accommodation_only');
      const hasWithCatering = eventPkgs.some((p) => p.name === 'with_catering');
      if (hasWithCatering || eventPkgs.length === 0) {
        setPackageOption('with_catering');
      } else {
        setPackageOption(eventPkgs[0].name);
      }
      setExcessPaxInput(0);
    }
  }, [bookingPurpose, villaRules, dbPackages]);

  const isNameValid = useMemo(() => {
    const trimmed = fullName.trim();
    return trimmed.length >= 2 && NO_HTML_REGEX.test(trimmed);
  }, [fullName]);

  const isPhoneValid = useMemo(() => {
    const normalized = String(normalizeToE164(phone) || '');
    return E164_PHONE_REGEX.test(normalized) && normalized.replace(/\D/g, '').length >= 9;
  }, [phone]);

  const isEmailValid = useMemo(() => {
    if (!email.trim()) return true;
    return EMAIL_REGEX.test(email.trim()) && NO_HTML_REGEX.test(email.trim());
  }, [email]);

  const isDateOrderValid = useMemo(() => {
    if (bookingPurpose === 'events') return true;
    if (!checkInDate || !checkOutDate) return true;
    return new Date(checkOutDate) > new Date(checkInDate);
  }, [bookingPurpose, checkInDate, checkOutDate]);

  const nightsCount = useMemo(
    () => (bookingPurpose === 'accommodation' ? calculateNights(checkInDate, checkOutDate) : 1),
    [bookingPurpose, checkInDate, checkOutDate]
  );

  const dayGroup = useMemo(() => {
    const targetDate = bookingPurpose === 'events' ? eventDate : checkInDate;
    return getDayGroup(targetDate);
  }, [bookingPurpose, eventDate, checkInDate]);

  const activePackage = useMemo(
    () =>
      dbPackages.find((p) => p.name === packageOption) ||
      dbPackages.find((p) => p.name !== 'accommodation_only') ||
      dbPackages[0],
    [dbPackages, packageOption]
  );

  const availableBasePaxOptions = useMemo(() => {
    if (!activePackage) return [];
    let filteredTiers = dbRateTiers.filter(
      (t) => t.package_id === activePackage.id && t.time_of_day === timeSlot
    );
    // Fallback if tiers are only configured under one time slot for this package
    if (filteredTiers.length === 0) {
      filteredTiers = dbRateTiers.filter((t) => t.package_id === activePackage.id);
    }
    const unique = new Set(filteredTiers.map((t) => Number(t.base_pax)));
    return Array.from(unique).sort((a, b) => a - b);
  }, [dbRateTiers, activePackage, timeSlot]);

  // Automatically select the first valid guest tier whenever packages/tiers load or timeSlot/packageOption changes
  useEffect(() => {
    if (
      availableBasePaxOptions.length > 0 &&
      !availableBasePaxOptions.includes(Number(selectedBasePaxTier))
    ) {
      setSelectedBasePaxTier(availableBasePaxOptions[0]);
    }
  }, [availableBasePaxOptions, selectedBasePaxTier]);

  const priceBreakdown = useMemo(
    () =>
      calculateBookingPrice({
        bookingPurpose,
        rateTiers: dbRateTiers,
        activePackage,
        selectedBasePaxTier:
          availableBasePaxOptions.includes(Number(selectedBasePaxTier))
            ? Number(selectedBasePaxTier)
            : availableBasePaxOptions[0] || Number(selectedBasePaxTier),
        timeSlot,
        dayGroup,
        excessPaxCount: excessPaxInput,
        rules: villaRules,
        nightsCount,
        addOptionalOvernight,
        overnightGuestsCount,
      }),
    [
      bookingPurpose,
      dbRateTiers,
      activePackage,
      selectedBasePaxTier,
      availableBasePaxOptions,
      timeSlot,
      dayGroup,
      excessPaxInput,
      villaRules,
      nightsCount,
      addOptionalOvernight,
      overnightGuestsCount,
    ]
  );

  const isDateRangeConflict = useMemo(() => {
    if (bookingPurpose === 'events') {
      if (!eventDate) return false;
      const activeSlots = availabilityMap[eventDate] || [];
      return activeSlots.includes(timeSlot);
    }

    if (!checkInDate || !checkOutDate || !isDateOrderValid) return false;
    const [inY, inM, inD] = checkInDate.split('-').map(Number);
    const [outY, outM, outD] = checkOutDate.split('-').map(Number);
    const cur = new Date(Date.UTC(inY, inM - 1, inD));
    const end = new Date(Date.UTC(outY, outM - 1, outD));

    while (cur < end) {
      const dateStr = cur.toISOString().split('T')[0];
      const activeSlots = availabilityMap[dateStr] || [];
      if (activeSlots.length > 0) return true;
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
    return false;
  }, [bookingPurpose, eventDate, timeSlot, checkInDate, checkOutDate, isDateOrderValid, availabilityMap]);

  const isDateFilled =
    bookingPurpose === 'events'
      ? Boolean(eventDate)
      : Boolean(checkInDate && checkOutDate && isDateOrderValid);

  const canAdvanceFromStep1 = isDateFilled && !isDateRangeConflict && !fetchingDb;
  const canAdvanceFromStep2 = isNameValid && isPhoneValid && isEmailValid;

  // Which halves of the chosen event date are already taken
  const takenSlots = bookingPurpose === 'events' && eventDate ? availabilityMap[eventDate] || [] : [];

  // Picking a date whose chosen half is taken moves to the open half instead of erroring
  const pickEventDate = (date: string) => {
    setEventDate(date);
    const taken = availabilityMap[date] || [];
    if (taken.includes(timeSlot)) {
      const other: TimeSlot = timeSlot === 'day' ? 'evening' : 'day';
      if (!taken.includes(other)) setTimeSlot(other);
    }
  };

  const mergeAvailability = useCallback((monthMap: Record<string, string[]>) => {
    setAvailabilityMap((prev) => ({ ...prev, ...monthMap }));
  }, []);

  const step1Missing: string[] = [
    !isDateFilled &&
      (bookingPurpose === 'events'
        ? 'Pick a date on the calendar'
        : checkInDate
        ? 'Pick your check-out date'
        : 'Pick your check-in date on the calendar'),
    isDateRangeConflict && 'That time is already booked. Pick another date or time',
    fetchingDb && 'Prices are still loading',
  ].filter(Boolean) as string[];

  const step2Missing: string[] = [
    !isNameValid && 'Your full name',
    !isPhoneValid && 'A mobile number we can text',
    !isEmailValid && 'A valid email, or leave it blank',
  ].filter(Boolean) as string[];

  const goToStep2 = () => {
    if (!canAdvanceFromStep1) return setTriedStep(1);
    setTriedStep(0);
    setStep(2);
  };
  const goToStep3 = () => {
    if (!canAdvanceFromStep2) return setTriedStep(2);
    setTriedStep(0);
    setStep(3);
  };

  const minDepositPercent = Number(villaMinDepositPercent || 50);
  const minimumDepositAmount = Math.round(
    priceBreakdown.aggregateTotalCost * (minDepositPercent / 100)
  );

  const cateringDeadlinePreview = useMemo(() => {
    if (packageOption !== 'with_catering' || !eventDate) return null;
    const d = new Date(`${eventDate}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - Number(systemSettings.catering_deadline_days || 7));
    return d.toISOString().split('T')[0];
  }, [packageOption, eventDate, systemSettings.catering_deadline_days]);

  const totalGuests =
    bookingPurpose === 'events'
      ? selectedBasePaxTier + excessPaxInput
      : accommodationGuestCount;

  const paymentUrl = useMemo(() => {
    const dateRangeValue =
      bookingPurpose === 'events' ? eventDate : `${checkInDate} to ${checkOutDate}`;
    const slotValue = bookingPurpose === 'events' ? timeSlot : 'evening';

    const params = new URLSearchParams({
      villaTitle,
      fullName: fullName.trim(),
      eventDate: dateRangeValue,
      timeSlot: slotValue,
      eventType: bookingPurpose === 'events' ? eventType : 'Overnight Stay',
      paxCount: String(totalGuests),
      selectedBasePaxTier: String(selectedBasePaxTier),
      extraGuests: String(excessPaxInput),
      packageOption,
      price: String(priceBreakdown.aggregateTotalCost),
      minDepositPercent: String(minDepositPercent),
      phone: String(normalizeToE164(phone) || phone.replace(/\s+/g, '')),
      email: email.trim(),
      includeOvernight: String(addOptionalOvernight),
      overnightPaxCount: String(addOptionalOvernight ? overnightGuestsCount : 0),
    });

    return `/villas/${villaId}/payment?${params.toString()}`;
  }, [
    villaId,
    villaTitle,
    fullName,
    phone,
    email,
    eventDate,
    checkInDate,
    checkOutDate,
    timeSlot,
    eventType,
    totalGuests,
    selectedBasePaxTier,
    excessPaxInput,
    packageOption,
    bookingPurpose,
    priceBreakdown.aggregateTotalCost,
    minDepositPercent,
    addOptionalOvernight,
    overnightGuestsCount,
  ]);

  const handleWalkInSubmit = async () => {
    if (!canAdvanceFromStep1 || !canAdvanceFromStep2) return;
    setWalkInSubmitting(true);

    try {
      const totalCost = priceBreakdown.aggregateTotalCost;
      const paidNow =
        walkInPaymentPlan === 'full'
          ? totalCost
          : walkInPaymentPlan === 'custom'
          ? Math.min(totalCost, Math.max(0, Number(walkInCustomAmount || 0)))
          : minimumDepositAmount;

      const dateRangeValue =
        bookingPurpose === 'events' ? eventDate : `${checkInDate} to ${checkOutDate}`;
      const slotValue = bookingPurpose === 'events' ? timeSlot : 'evening';

      const res = await fetch('/api/booking/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          villaId,
          fullName: fullName.trim(),
          phone: String(normalizeToE164(phone) || phone.replace(/\s+/g, '')),
          email: email.trim() || null,
          eventDate: dateRangeValue,
          timeSlot: slotValue,
          paxCount: totalGuests,
          selectedBasePaxTier,
          extraGuests: excessPaxInput,
          packageOption,
          includeOvernight: addOptionalOvernight,
          overnightPaxCount: addOptionalOvernight ? overnightGuestsCount : 0,
          totalPrice: totalCost,
          paymentMode: paidNow >= totalCost ? 'full' : 'half',
          paymentGateway: walkInGateway === 'cash' ? 'cash' : 'manual',
          paymentChannel: walkInGateway,
          amountPaid: paidNow,
          remainingBalance: Math.max(0, totalCost - paidNow),
          accountName: fullName.trim(),
          referenceNumber:
            walkInRefNumber.trim() ||
            (walkInGateway === 'cash'
              ? `WALKIN-CASH-${Date.now().toString().slice(-6)}`
              : `WALKIN-${walkInGateway.toUpperCase()}-${Date.now().toString().slice(-6)}`),
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create walk-in booking.');

      if (onWalkInSuccess) {
        onWalkInSuccess(data.booking);
      }
    } catch (err: any) {
      alert(err.message);
    } finally {
      setWalkInSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 font-sans">
      <div className="neu-card p-6 sm:p-8 space-y-8">
        {/* Header & Step Progress Indicator */}
        <div className="space-y-6">
          <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100">
            {isWalkInMode ? `Walk-in booking · ${villaTitle}` : 'Check dates and book'}
          </h2>

          <BookingSteps
            current={step}
            includePay={!isWalkInMode}
            onStepClick={(n) => setStep(n as 1 | 2 | 3)}
            canGoTo={(n) =>
              n === 1 || (n === 2 && canAdvanceFromStep1) || (n === 3 && canAdvanceFromStep1 && canAdvanceFromStep2)
            }
          />
        </div>

        {/* ============================================================
            STEP 1: SCHEDULE & PACKAGE
           ============================================================ */}
        {step === 1 && (
          <div className="space-y-6 animate-fadeIn">
            {offersBoth && (
              <div className="grid grid-cols-2 gap-2 p-1.5 neu-inset">
                <button
                  type="button"
                  aria-pressed={bookingPurpose === 'events'}
                  onClick={() => setBookingPurpose('events')}
                  className={`py-2.5 text-sm font-medium rounded-md transition-colors ${
                    bookingPurpose === 'events'
                      ? 'neu-btn-primary'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Event or party
                </button>
                <button
                  type="button"
                  aria-pressed={bookingPurpose === 'accommodation'}
                  onClick={() => setBookingPurpose('accommodation')}
                  className={`py-2.5 text-sm font-medium rounded-md transition-colors ${
                    bookingPurpose === 'accommodation'
                      ? 'neu-btn-primary'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Overnight stay
                </button>
              </div>
            )}

            {bookingPurpose === 'events' ? (
              <div className="space-y-4">
                <AvailabilityCalendar
                  villaId={villaId}
                  mode="single"
                  value={eventDate}
                  onSelect={pickEventDate}
                  onAvailability={mergeAvailability}
                />

                <fieldset className="space-y-2">
                  <legend className="text-sm font-medium text-gray-900 dark:text-gray-100 mb-2">
                    Time{eventDate ? ` on ${formatEventDate(eventDate)}` : ''}
                  </legend>
                  <div className="grid grid-cols-2 gap-2">
                    {(['day', 'evening'] as TimeSlot[]).map((slot) => {
                      const taken = takenSlots.includes(slot);
                      const selected = timeSlot === slot;
                      return (
                        <button
                          key={slot}
                          type="button"
                          aria-pressed={selected}
                          disabled={taken}
                          onClick={() => setTimeSlot(slot)}
                          className={`rounded-md border px-3 py-2.5 text-left text-sm transition-colors disabled:cursor-not-allowed ${
                            selected && !taken
                              ? 'border-emerald-600 bg-emerald-600/10 text-gray-900 dark:text-gray-100'
                              : 'border-gray-200 dark:border-gray-800 text-gray-700 dark:text-gray-200 hover:border-gray-400'
                          } ${taken ? 'opacity-60 line-through' : ''}`}
                        >
                          <span className="flex items-center gap-2 font-medium">
                            <SlotMark half={slot} tone={taken ? 'booked' : 'accent'} />
                            {slot === 'day' ? 'Daytime' : 'Evening'}
                          </span>
                          <span className="block text-xs text-gray-600 dark:text-gray-300">
                            {taken ? 'Already booked' : slot === 'day' ? '8 AM to 5 PM' : '6 PM to 7 AM'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              </div>
            ) : (
              <div className="space-y-3">
                <AvailabilityCalendar
                  villaId={villaId}
                  mode="range"
                  value={checkInDate}
                  rangeEnd={checkOutDate}
                  onSelectRange={(inDate, outDate) => {
                    setCheckInDate(inDate);
                    setCheckOutDate(outDate);
                  }}
                  onAvailability={mergeAvailability}
                />
                {checkInDate && (
                  <p className="text-sm text-gray-700 dark:text-gray-200">
                    Check-in {formatEventDate(checkInDate)}, 2 PM
                    {checkOutDate
                      ? ` · Check-out ${formatEventDate(checkOutDate)}, 9 AM · ${nightsCount} night${nightsCount === 1 ? '' : 's'}`
                      : ''}
                  </p>
                )}
              </div>
            )}

            {bookingPurpose === 'events' && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="bf-package" className="mb-2 block text-sm font-medium text-gray-900 dark:text-gray-100">
                    Package
                  </label>
                  <select
                    id="bf-package"
                    value={packageOption}
                    onChange={(e) => setPackageOption(e.target.value as PackageOption)}
                    className="neu-input w-full px-3 py-3 text-sm"
                  >
                    <option value="with_catering">Venue and catering</option>
                    <option value="venue_only">Venue only</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="bf-guests" className="mb-2 block text-sm font-medium text-gray-900 dark:text-gray-100">
                    Guests included
                  </label>
                  {fetchingDb ? (
                    <SkeletonBox className="h-11 w-full" />
                  ) : (
                    <select
                      id="bf-guests"
                      value={selectedBasePaxTier}
                      onChange={(e) => setSelectedBasePaxTier(Number(e.target.value))}
                      className="neu-input w-full px-3 py-3 text-sm"
                    >
                      {availableBasePaxOptions.map((pax) => (
                        <option key={pax} value={pax}>
                          Up to {pax} guests
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            )}

            {triedStep === 1 && step1Missing.length > 0 && (
              <ul role="alert" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-gray-800 dark:text-gray-200 space-y-0.5">
                {step1Missing.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            )}
            {triedStep !== 1 && isDateRangeConflict && (
              <p role="alert" className="text-sm text-red-700">
                That time is already booked. Pick another date or time.
              </p>
            )}

            <div className="flex items-center justify-between gap-4 pt-2">
              <div>
                {isDateFilled ? (
                  <>
                    <span className="text-xs text-gray-600 dark:text-gray-300 block">Estimated total</span>
                    <span className="text-lg font-medium font-mono text-gray-900 dark:text-gray-100">
                      {formatCurrency(priceBreakdown.aggregateTotalCost)}
                    </span>
                  </>
                ) : (
                  <span className="text-sm text-gray-600 dark:text-gray-300">
                    Pick a date to see the price
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={goToStep2}
                className="neu-btn-primary inline-flex items-center gap-2 px-5 py-3 text-sm"
              >
                Next <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* ============================================================
            STEP 2: GUEST COUNT & CONTACT DETAILS
           ============================================================ */}
        {step === 2 && (
          <div className="space-y-6 animate-fadeIn">
            {bookingPurpose === 'events' ? (
              <div className="space-y-4">
                <div>
                  <label htmlFor="bf-occasion" className="mb-2 block text-sm font-medium text-gray-900 dark:text-gray-100">
                    What are you celebrating?
                  </label>
                  <select
                    id="bf-occasion"
                    value={eventType}
                    onChange={(e) => setEventType(e.target.value)}
                    className="neu-input w-full px-3 py-3 text-sm"
                  >
                    <option value="Birthday">Birthday</option>
                    <option value="Wedding">Wedding</option>
                    <option value="Corporate">Company event</option>
                    <option value="Private Party">Private party</option>
                  </select>
                </div>
                <FloatingInput
                  label="Extra guests (leave blank if none)"
                  value={excessPaxInput}
                  numericOnly
                  zeroAsEmpty
                  onChange={(val) => setExcessPaxInput(val === '' ? 0 : Math.max(0, Number(val)))}
                  helperText={`Your package includes ${selectedBasePaxTier} guests. Extra event visitors are ${formatCurrency(
                    villaRules.eventVisitorRate
                  )} per person.`}
                />

                {timeSlot === 'evening' && (
                  <div className="neu-inset p-4 space-y-3">
                    <label className="flex items-center gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={addOptionalOvernight}
                        onChange={(e) => setAddOptionalOvernight(e.target.checked)}
                        className="accent-emerald-600 h-4 w-4 rounded"
                      />
                      <span className="text-sm font-medium text-gray-900 dark:text-gray-100">
                        Stay overnight (+{formatCurrency(villaRules.overnightAddonBasePrice)})
                      </span>
                    </label>
                    <p className="text-xs text-slate-500 pl-6">
                      Stay until 9:00 AM the next morning (includes up to 15 sleeping guests).
                    </p>

                    {addOptionalOvernight && (
                      <div className="pl-6 pt-1">
                        <FloatingInput
                          label="Overnight guests"
                          value={overnightGuestsCount}
                          numericOnly
                          onChange={(val) =>
                            setOvernightGuestsCount(Math.max(1, Number(val || 1)))
                          }
                          helperText={
                            overnightGuestsCount > villaRules.overnightAddonBasePax
                              ? `+${
                                  overnightGuestsCount - villaRules.overnightAddonBasePax
                                } extra overnight guests (+${formatCurrency(
                                  villaRules.overnightAddonExcessRate
                                )}/person)`
                              : 'Included within the 15-guest overnight allowance.'
                          }
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <FloatingInput
                  label={`Overnight guests (up to ${villaRules.maxPax})`}
                  value={accommodationGuestCount}
                  numericOnly
                  onChange={(val) => {
                    const num = Math.min(villaRules.maxPax, Math.max(1, Number(val || 1)));
                    setAccommodationGuestCount(num);
                    setExcessPaxInput(Math.max(0, num - villaRules.basePax));
                  }}
                  helperText={`Base rate covers up to ${villaRules.basePax} guests.`}
                />
                <div className="neu-inset p-4 flex flex-col justify-center text-xs">
                  <span className="text-slate-500 font-medium text-xs">
                    Extra guest charge
                  </span>
                  <span className="font-mono font-medium tabular-nums text-slate-800 mt-0.5">
                    {excessPaxInput} extra ({formatCurrency(villaRules.accommodationExcessRate)}/each)
                  </span>
                </div>
              </div>
            )}

            <div className="border-t border-gray-200 dark:border-gray-800 pt-6 space-y-5">
              <FloatingInput
                label="Full name"
                value={fullName}
                onChange={setFullName}
                required
                error={triedStep === 2 && !isNameValid ? 'Enter your full name.' : null}
              />

              <PhoneInput
                label="Mobile number"
                value={phone}
                onChange={setPhone}
                required
                helperText="Your booking code and updates come by SMS to this number."
              />

              <FloatingInput
                label="Email (optional)"
                type="email"
                value={email}
                onChange={setEmail}
                helperText="We'll also email you a printable receipt."
              />
            </div>

            {triedStep === 2 && step2Missing.length > 0 && (
              <div role="alert" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-gray-800 dark:text-gray-200">
                <p className="font-medium">Still needed:</p>
                <ul className="list-disc pl-5">
                  {step2Missing.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex items-center justify-between pt-2 gap-3">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="neu-btn inline-flex items-center gap-2 px-4 py-3 text-sm font-medium"
              >
                <ChevronLeft className="w-4 h-4" /> Back
              </button>
              <button
                type="button"
                onClick={goToStep3}
                className="neu-btn-primary inline-flex items-center gap-2 px-5 py-3 text-sm"
              >
                Review <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* ============================================================
            STEP 3: REVIEW PRICE BREAKDOWN & CHECKOUT
           ============================================================ */}
        {step === 3 && (
          <div className="space-y-6 animate-fadeIn">
            <div className="neu-inset p-5 space-y-3 text-sm font-normal text-slate-700">
              <div className="flex justify-between items-center border-b border-slate-300/60 pb-2">
                <h3 className="text-base font-semibold text-slate-800">Booking summary</h3>
                <span className="neu-card-sm px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                  {totalGuests} guests
                </span>
              </div>

              <div className="flex justify-between">
                <span className="text-slate-500">Guest</span>
                <span className="font-medium text-slate-800">
                  {fullName} ({phone})
                </span>
              </div>
              {email && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Email</span>
                  <span className="font-semibold text-slate-800">{email}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-500">When</span>
                <span className="inline-flex items-center gap-2 font-medium text-slate-800 text-right">
                  <SlotMark half={slotHalf(timeSlot, bookingPurpose !== 'events')} />
                  {bookingPurpose === 'events'
                    ? `${formatEventDate(eventDate)}, ${formatSlotLabel(timeSlot)}`
                    : `${formatEventDate(checkInDate)} to ${formatEventDate(checkOutDate)} (${nightsCount} night${
                        nightsCount > 1 ? 's' : ''
                      })`}
                </span>
              </div>

              <div className="border-t border-slate-300/50 pt-2 flex justify-between">
                <span>
                  Base rate (
                  {bookingPurpose === 'events'
                    ? `${selectedBasePaxTier} guests`
                    : `${villaRules.basePax} guests`}
                  )
                </span>
                <span className="font-mono text-slate-800 font-medium tabular-nums">
                  {formatCurrency(priceBreakdown.fixedPackagePrice)}
                </span>
              </div>

              {excessPaxInput > 0 && (
                <div className="flex justify-between">
                  <span>Extra guests ({excessPaxInput})</span>
                  <span className="font-mono text-slate-800 font-medium tabular-nums">
                    {formatCurrency(priceBreakdown.excessPaxSurcharge)}
                  </span>
                </div>
              )}

              {priceBreakdown.optionalOvernightAddonPrice > 0 && (
                <div className="flex justify-between text-emerald-700 font-medium">
                  <span>Overnight add-on</span>
                  <span className="font-mono">
                    {formatCurrency(priceBreakdown.optionalOvernightAddonPrice)}
                  </span>
                </div>
              )}

              {priceBreakdown.mandatoryCleaningFee > 0 && (
                <div className="flex justify-between">
                  <span>Cleaning fee</span>
                  <span className="font-mono text-slate-800 font-medium tabular-nums">
                    {formatCurrency(priceBreakdown.mandatoryCleaningFee)}
                  </span>
                </div>
              )}

              <div className="border-t border-slate-300/60 pt-2.5 flex justify-between items-center text-sm font-medium text-slate-800">
                <span>Total</span>
                <span className="font-mono text-emerald-700 text-base">
                  {formatCurrency(priceBreakdown.aggregateTotalCost)}
                </span>
              </div>

              <div className="flex justify-between items-center text-xs text-slate-600 pt-1">
                <span>Minimum deposit ({minDepositPercent}%)</span>
                <span className="font-mono font-medium tabular-nums text-slate-800">
                  {formatCurrency(minimumDepositAmount)}
                </span>
              </div>
            </div>

            {/* The booking rules, stated once, with real dates */}
            <div className="space-y-2 text-sm text-gray-700 dark:text-gray-200 leading-relaxed">
              <h3 className="font-medium text-gray-900 dark:text-gray-100">Before you pay</h3>
              <ul className="list-disc pl-5 space-y-1">
                <li>
                  You can pay {minDepositPercent}% now ({formatCurrency(minimumDepositAmount)}) and
                  the rest later from My Bookings.
                </li>
                <li>
                  Cancelling within {systemSettings.forfeiture_days} days of your date forfeits what
                  you&apos;ve paid.
                </li>
                {packageOption === 'with_catering' && (
                  <li>
                    For catering, at least {formatCurrency(systemSettings.catering_required_amount)} must
                    be paid by {cateringDeadlinePreview ? formatEventDate(cateringDeadlinePreview) : 'one week before the event'}.
                  </li>
                )}
              </ul>
            </div>

            {isWalkInMode ? (
              /* UNIFIED ADMIN WALK-IN CHECKOUT PANEL */
              <div className="neu-card-sm p-5 space-y-5">
                <h4 className="text-sm font-medium text-gray-900 dark:text-gray-100">
                  Payment collected
                </h4>

                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'cash', label: 'Cash', icon: Banknote },
                    { id: 'gcash', label: 'GCash', icon: Receipt },
                    { id: 'visa', label: 'Bank transfer', icon: CreditCard },
                  ].map((gw) => (
                    <button
                      key={gw.id}
                      type="button"
                      onClick={() => setWalkInGateway(gw.id as any)}
                      className={`py-2.5 px-2 text-sm font-medium rounded-md transition ${
                        walkInGateway === gw.id ? 'neu-btn-primary' : 'neu-btn'
}`}
                    >
                      {gw.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setWalkInPaymentPlan('half')}
                    className={`py-2.5 px-2 text-xs sm:text-sm font-medium rounded-md ${
                      walkInPaymentPlan === 'half' ? 'neu-btn-primary' : 'neu-btn'
}`}
                  >
                    {minDepositPercent}% deposit ({formatCurrency(minimumDepositAmount)})
                  </button>
                  <button
                    type="button"
                    onClick={() => setWalkInPaymentPlan('full')}
                    className={`py-2.5 px-2 text-xs sm:text-sm font-medium rounded-md ${
                      walkInPaymentPlan === 'full' ? 'neu-btn-primary' : 'neu-btn'
}`}
                  >
                    Full ({formatCurrency(priceBreakdown.aggregateTotalCost)})
                  </button>
                  <button
                    type="button"
                    onClick={() => setWalkInPaymentPlan('custom')}
                    className={`py-2.5 px-2 text-xs sm:text-sm font-medium rounded-md ${
                      walkInPaymentPlan === 'custom' ? 'neu-btn-primary' : 'neu-btn'
}`}
                  >
                    Other amount
                  </button>
                </div>

                {walkInPaymentPlan === 'custom' && (
                  <FloatingInput
                    label="Amount collected (₱)"
                    value={walkInCustomAmount}
                    onChange={setWalkInCustomAmount}
                    numericOnly
                    allowDecimal
                    zeroAsEmpty
                  />
                )}

                <FloatingInput
                  label="Reference no. (optional for cash)"
                  value={walkInRefNumber}
                  onChange={setWalkInRefNumber}
                />

                <div className="flex items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="neu-btn inline-flex items-center gap-1 px-4 py-3 text-sm font-semibold"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" /> Back
                  </button>
                  <button
                    type="button"
                    disabled={walkInSubmitting}
                    onClick={handleWalkInSubmit}
                    className="neu-btn-primary flex-1 py-3.5 text-sm font-semibold"
                  >
                    {walkInSubmitting
                      ? 'Saving…'
                      : `Confirm walk-in booking`}
                  </button>
                </div>
              </div>
            ) : (
              /* PUBLIC GUEST AGREEMENTS & CHECKOUT REDIRECT */
              <div className="space-y-4">
                <div className="flex items-center justify-between neu-inset px-4 py-2.5 text-xs">
                  <span className="text-slate-600">Questions before paying?</span>
                  <button
                    type="button"
                    onClick={() => setActivePopup('faq')}
                    className="text-emerald-700 font-medium hover:underline"
                  >
                    Read the FAQs
                  </button>
                </div>

                <div className="grid gap-2 sm:grid-cols-2 text-xs text-slate-600">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={agreeTerms}
                      onChange={(e) => setAgreeTerms(e.target.checked)}
                      className="accent-emerald-600 h-4 w-4 rounded"
                    />
                    <span>
                      I agree to the{' '}
                      <button
                        type="button"
                        onClick={() => setActivePopup('terms')}
                        className="underline font-medium text-slate-800 hover:text-emerald-700"
                      >
                        booking rules
                      </button>
                    </span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={agreePrivacy}
                      onChange={(e) => setAgreePrivacy(e.target.checked)}
                      className="accent-emerald-600 h-4 w-4 rounded"
                    />
                    <span>
                      I agree to the{' '}
                      <button
                        type="button"
                        onClick={() => setActivePopup('privacy')}
                        className="underline font-medium text-slate-800 hover:text-emerald-700"
                      >
                        privacy policy
                      </button>
                    </span>
                  </label>
                </div>

                {triedStep === 3 && (!agreeTerms || !agreePrivacy) && (
                  <p role="alert" className="text-sm text-red-700">
                    Tick both boxes to continue.
                  </p>
                )}

                <div className="flex items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="neu-btn inline-flex items-center gap-2 px-4 py-3.5 text-sm font-medium"
                  >
                    <ChevronLeft className="w-4 h-4" /> Back
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!agreeTerms || !agreePrivacy) return setTriedStep(3);
                      router.push(paymentUrl);
                    }}
                    className="neu-btn-primary flex-1 py-3.5 text-base"
                  >
                    Continue to payment
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <BookingPolicyModal
        activePopup={activePopup}
        onClose={() => setActivePopup(null)}
        minDepositPercent={minDepositPercent}
        forfeitureDays={systemSettings.forfeiture_days}
        cateringRequiredAmount={systemSettings.catering_required_amount}
        cateringDeadlineDays={systemSettings.catering_deadline_days}
      />
    </div>
  );
}
