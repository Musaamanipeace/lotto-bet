import { NextResponse } from 'next/server';
import { fetchLiveOdds } from '@/lib/oddsFetcher';
import { enrichGamesWithStats } from '@/lib/statsEnricher';
import { groupLeaguesBySport } from '@/lib/sportybetParser';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const result = await fetchLiveOdds();
    // Enrich football matches only with H2H encounters and stats analysis
    await enrichGamesWithStats(result.games, { maxGames: 30, concurrency: 5 }).catch((err) => {
      console.warn('Non-fatal stats enrichment warning:', err);
    });

    const leaguesBySport = groupLeaguesBySport(result.games);

    return NextResponse.json({
      success: true,
      count: result.games.length,
      source: result.source,
      timestamp: new Date().toISOString(),
      sportSummaries: result.sportSummaries,
      leaguesBySport,
      games: result.games,
    });
  } catch (error) {
    console.error('Failed to fetch odds:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Unable to retrieve match odds at this time.',
      },
      { status: 500 }
    );
  }
}
