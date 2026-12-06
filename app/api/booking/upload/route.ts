import { NextResponse } from 'next/server';
import { createServiceClient } from '@/utils/supabase/server';
import { enforceRateLimit, RATE_LIMIT_PROFILES } from '@/utils/rateLimit';

/**
 * Customer uploads (payment receipts and government IDs) go through the server instead of
 * straight from the browser to storage. The server checks the file and picks a random,
 * unguessable name in the private booking-attachments bucket.
 *
 * Form fields: `file` (the file) and `kind` ('receipt' | 'id').
 * Returns `{ path }` to pass to /api/booking/confirm or /api/booking/lookup.
 */
// Kept under the proxy's 10 MB request-body buffer (proxyClientMaxBodySize), leaving room for form overhead.
const MAX_BYTES = 8 * 1024 * 1024;

const ALLOWED_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'application/pdf': 'pdf',
};

const FOLDERS = { receipt: 'receipts', id: 'ids' } as const;

export async function POST(request: Request) {
  const rateLimitRes = enforceRateLimit(request, RATE_LIMIT_PROFILES.BOOKING_UPLOAD);
  if (rateLimitRes) return rateLimitRes;

  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  const kind = String(form?.get('kind') || '') as keyof typeof FOLDERS;

  if (!(file instanceof File) || !(kind in FOLDERS)) {
    return NextResponse.json({ error: 'Please attach a receipt or ID file.' }, { status: 400 });
  }

  if (file.size === 0 || file.size > MAX_BYTES) {
    return NextResponse.json({ error: 'Files must be smaller than 8 MB.' }, { status: 400 });
  }

  const ext = ALLOWED_TYPES[file.type];
  if (!ext) {
    return NextResponse.json(
      { error: 'Please upload a photo (JPG, PNG, WEBP, HEIC) or a PDF.' },
      { status: 400 }
    );
  }

  const path = `${FOLDERS[kind]}/${crypto.randomUUID()}.${ext}`;
  const supabase = await createServiceClient();
  const { error } = await supabase.storage
    .from('booking-attachments')
    .upload(path, file, { contentType: file.type, upsert: false });

  if (error) {
    console.error('Attachment upload failed:', error);
    return NextResponse.json({ error: 'Could not upload the file. Please try again.' }, { status: 500 });
  }

  return NextResponse.json({ path });
}
