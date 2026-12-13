import type { PaymentSetting } from '@/types';

/** An account number made only of zeros, dashes and spaces is a template placeholder, not a real account. */
export function isPlaceholderAccount(account: Pick<PaymentSetting, 'account_number'>): boolean {
  const number = (account.account_number || '').trim();
  return number.length === 0 || /^[0\-\s]+$/.test(number);
}

export function isGcashAccount(account: Pick<PaymentSetting, 'id' | 'provider_name'>): boolean {
  return (
    account.id?.toLowerCase().includes('gcash') ||
    account.provider_name?.toLowerCase().includes('gcash') ||
    false
  );
}

/**
 * The name customers see. No card payments are taken, so a leading "Visa /" is dropped:
 * "Visa / Bank Transfer" -> "Bank Transfer", "GCash E-Wallet" -> "GCash".
 */
export function accountLabel(account: Pick<PaymentSetting, 'id' | 'provider_name'>): string {
  if (isGcashAccount(account)) return 'GCash';
  const name = (account.provider_name || 'Bank transfer').replace(/^\s*visa\s*\/\s*/i, '').trim();
  return name || 'Bank transfer';
}

/** Value stored on the payment record: "gcash" stays as before, other accounts use their visible name. */
export function accountChannelValue(account: Pick<PaymentSetting, 'id' | 'provider_name'>): string {
  return isGcashAccount(account) ? 'gcash' : accountLabel(account);
}

/** Real, configured accounts only (placeholders hidden), GCash first. */
export function customerPaymentAccounts(rows: PaymentSetting[]): PaymentSetting[] {
  const real = rows.filter((row) => !isPlaceholderAccount(row));
  return [...real.filter(isGcashAccount), ...real.filter((row) => !isGcashAccount(row))];
}

/** Where to find the reference number for each kind of account. */
export function referenceHint(account: Pick<PaymentSetting, 'id' | 'provider_name'> | undefined): {
  label: string;
  hint: string;
} {
  if (account && isGcashAccount(account)) {
    return {
      label: 'GCash reference no.',
      hint: 'The 13-digit Ref No. at the bottom of your GCash receipt',
    };
  }
  return {
    label: 'Bank reference no.',
    hint: "The reference or confirmation number on your bank app's receipt",
  };
}
