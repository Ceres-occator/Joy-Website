import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Upload a customer's receipt or ID through the server (/api/booking/upload).
 * Returns the storage path to send with the booking or payment.
 */
export async function uploadBookingAttachment(file: File, kind: 'receipt' | 'id'): Promise<string> {
  const form = new FormData();
  form.append('file', file);
  form.append('kind', kind);

  const res = await fetch('/api/booking/upload', { method: 'POST', body: form });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.path) {
    const label = kind === 'id' ? 'ID photo' : 'receipt';
    throw new Error(data?.error || `Could not upload your ${label}.`);
  }
  return data.path as string;
}

/**
 * Short-lived link to a file in the private booking-attachments bucket.
 * Anyone may open qr_codes/; receipts and IDs only open for admins.
 */
export async function getAttachmentUrl(
  supabase: SupabaseClient,
  filePath: string,
  expiresInSeconds = 60 * 60
): Promise<string | null> {
  const { data } = await supabase.storage
    .from('booking-attachments')
    .createSignedUrl(filePath, expiresInSeconds);
  return data?.signedUrl ?? null;
}
