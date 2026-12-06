import { createServerClient } from '@supabase/ssr';
import { createClient as createSupabaseJsClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

export async function createClient() {
  const cookieStore = await cookies();

  // Create a server-side Supabase client with safe cookie handling
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // The `setAll` method can be called from a Server Component.
            // This can be ignored if you have proxy refreshing user sessions.
          }
        },
      },
    }
  );
}

/**
 * Server-only Supabase client for trusted backend work: creating bookings, pricing,
 * guest lookups, uploads and availability.
 *
 * Uses `SUPABASE_SERVICE_ROLE_KEY` (Supabase secret key, never sent to the browser) when it
 * is set in `.env`. Without it, falls back to the cookie-aware anon client, which only works
 * while the database still grants the public role access to those tables and functions.
 */
let warnedMissingServiceKey = false;

export async function createServiceClient() {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (serviceRoleKey && process.env.NEXT_PUBLIC_SUPABASE_URL) {
    return createSupabaseJsClient(process.env.NEXT_PUBLIC_SUPABASE_URL, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }

  if (!warnedMissingServiceKey) {
    warnedMissingServiceKey = true;
    console.warn(
      '[supabase] SUPABASE_SERVICE_ROLE_KEY is not set; server routes are using the public anon key. ' +
        'Add the secret key to .env so the server can do privileged work on its own.'
    );
  }
  return createClient();
}

/**
 * True when the signed-in user of `supabase` is on the admin allowlist (`public.admin_users`).
 * A signed-in account that is not on the list is not an admin.
 */
export async function isAdminSession(supabase: Awaited<ReturnType<typeof createClient>>) {
  const { data, error } = await supabase.rpc('is_admin');
  if (error) {
    console.error('Admin check failed:', error.message);
    return false;
  }
  return data === true;
}

/**
 * Use at the top of every /api/admin/* handler. Requires a signed-in user who is on the
 * admin allowlist. Never trusts `getSession()` on the server.
 */
export async function requireAdminUser() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return {
      supabase,
      user: null,
      unauthorizedResponse: NextResponse.json(
        { error: 'Unauthorized: Admin authentication required.' },
        { status: 401 }
      ),
    };
  }

  if (!(await isAdminSession(supabase))) {
    return {
      supabase,
      user: null,
      unauthorizedResponse: NextResponse.json(
        { error: 'Forbidden: this account is not an admin.' },
        { status: 403 }
      ),
    };
  }

  return {
    supabase,
    user,
    unauthorizedResponse: null,
  };
}
