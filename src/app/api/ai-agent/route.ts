import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * Legacy server proxy removed in P9.
 * User AI keys are encrypted in user_key_blobs, decrypted only in browser memory,
 * and sent directly from the browser using /api/ai/prepare and /api/ai/finish.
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
