import { NextResponse } from 'next/server';
import { requireAdminUser } from '@/utils/supabase/server';
import { loadInsightsPayload } from '@/utils/insightsServer';

/** Rows for the admin Insights page; the page does the maths so its filters respond instantly. */
export async function GET() {
  try {
    const { supabase, unauthorizedResponse } = await requireAdminUser();
    if (unauthorizedResponse) return unauthorizedResponse;
    return NextResponse.json(await loadInsightsPayload(supabase));
  } catch (error) {
    console.error('Insights error:', error);
    return NextResponse.json(
      { error: 'Insights could not be loaded. Try again in a minute.' },
      { status: 500 }
    );
  }
}
