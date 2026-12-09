import { NextRequest, NextResponse } from 'next/server';
import { isAuthorizedAdminOrCron } from '@/lib/db';
import { fetchLiveOdds } from '@/lib/oddsFetcher';
import { diagnoseGameModel } from '@/lib/poissonModel';
import { getServerFdCache } from '@/lib/fdCacheServer';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!isAuthorizedAdminOrCron(req)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const gameId = req.nextUrl.searchParams.get('gameId') || '';
  if (!gameId) {
    return NextResponse.json(
      { success: false, error: 'gameId query parameter is required' },
      { status: 400 }
    );
  }

  try {
    const live = await fetchLiveOdds();
    const game = live.games.find((g) => g.id === gameId || g.eventId === gameId);
    if (!game) {
      return NextResponse.json(
        { success: false, error: `Game ${gameId} not found in live feed` },
        { status: 404 }
      );
    }

    const report = await diagnoseGameModel(game, undefined, { cache: getServerFdCache() });
    return NextResponse.json({ success: true, report });
  } catch (err) {
    console.error('[model/diagnose] error:', err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Diagnostic failed' },
      { status: 500 }
    );
  }
}
