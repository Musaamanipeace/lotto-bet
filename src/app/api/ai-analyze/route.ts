import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * Legacy server proxy removed in P9.
 */
export async function POST() {
  return NextResponse.json(
    {
      success: false,
      error:
        'Server-side AI proxying is disabled. Unlock your encrypted AI key in Settings and use the browser prepare/finish flow.',
    },
    { status: 410 }
  );
}
