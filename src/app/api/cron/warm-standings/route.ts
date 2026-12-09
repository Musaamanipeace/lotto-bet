import { NextRequest, NextResponse } from 'next/server';
import { isAuthorizedAdminOrCron } from '@/lib/db';
import { warmAllFreeCompetitions } from '@/lib/poissonModel';
import { getServerFdCache } from '@/lib/fdCacheServer';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!isAuthorizedAdminOrCron(req)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const summary = await warmAllFreeCompetitions({ cache: getServerFdCache() });
    return NextResponse.json({
      success: true,
      warmedAt: new Date().toISOString(),
      competitions: summary,
    });
  } catch (err) {
    console.error('[cron/warm-standings] error:', err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Warm standings failed' },
      { status: 500 }
    );
  }
}
