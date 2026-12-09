import { NextResponse } from 'next/server';
import { fetchLiveOdds } from '@/lib/oddsFetcher';
import { groupLeaguesBySport } from '@/lib/sportybetParser';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const result = await fetchLiveOdds();
    const grouped = groupLeaguesBySport(result.games);
    return NextResponse.json({
      success: true,
      ...grouped,
      sportSummaries: result.sportSummaries,
    });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : 'Unable to load leagues',
        football: [],
        tennis: [],
        basketball: [],
        all: [],
      },
      { status: 500 }
    );
  }
}
