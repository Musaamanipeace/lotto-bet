import { NextRequest, NextResponse } from 'next/server';
import { fetchLiveOdds } from '@/lib/oddsFetcher';
import { enrichGamesWithStats } from '@/lib/statsEnricher';
import { DATA_STATE_LABELS } from '@/lib/data-state';
import {
  fetchCompetitionStandings,
  findStandingRow,
  mapLeagueToCompetitionCode,
} from '@/lib/poissonModel';
import { getServerFdCache } from '@/lib/fdCacheServer';
import { StandardGame } from '@/types';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const gameId = req.nextUrl.searchParams.get('gameId') || '';
    if (!gameId) {
      return NextResponse.json(
        { success: false, error: 'gameId parameter is required' },
        { status: 400 }
      );
    }

    // Resolve the game server-side; never trust client-supplied team names
    let game: StandardGame | undefined;
    try {
      const live = await fetchLiveOdds();
      game = live.games.find((g) => g.id === gameId || g.eventId === gameId);
    } catch {
      game = undefined;
    }

    if (!game) {
      return NextResponse.json(
        { success: false, error: DATA_STATE_LABELS.NOT_AVAILABLE, reason: DATA_STATE_LABELS.NOT_AVAILABLE },
        { status: 404 }
      );
    }

    const sport = game.sport || 'football';
    if (sport === 'tennis' || sport === 'basketball') {
      return NextResponse.json({
        success: true,
        gameId: game.id,
        sport,
        statsProviderStatus: DATA_STATE_LABELS.NOT_CONFIGURED,
        reason: DATA_STATE_LABELS.UNSUPPORTED_SPORT,
        retirementNote: sport === 'tennis' ? DATA_STATE_LABELS.RETIREMENT_NOTE : undefined,
      });
    }

    await enrichGamesWithStats([game], { maxGames: 1, concurrency: 1 }).catch(() => undefined);

    const code = mapLeagueToCompetitionCode(game.league, game.country);
    let standingsInfo: Record<string, unknown> = {
      status: !process.env.FOOTBALL_DATA_API_KEY
        ? DATA_STATE_LABELS.NOT_CONFIGURED
        : !code
          ? DATA_STATE_LABELS.NOT_COVERED
          : DATA_STATE_LABELS.NOT_FETCHED,
    };

    if (code && process.env.FOOTBALL_DATA_API_KEY) {
      const st = await fetchCompetitionStandings(code, { allowLiveFetch: true, cache: getServerFdCache() });
      if (st.ok && st.standings) {
        const homeRow = findStandingRow(st.standings.home, game.homeTeam).row;
        const awayRow = findStandingRow(st.standings.away, game.awayTeam).row;
        const totalHome = st.standings.total.find((r) => homeRow && r.team.id === homeRow.team.id);
        const totalAway = st.standings.total.find((r) => awayRow && r.team.id === awayRow.team.id);
        standingsInfo = {
          status: 'ok',
          competitionCode: code,
          homeRank: totalHome?.position ?? null,
          awayRank: totalAway?.position ?? null,
          homePlayedHome: homeRow?.playedGames ?? null,
          awayPlayedAway: awayRow?.playedGames ?? null,
          homeRecord: homeRow ? `${homeRow.won}W-${homeRow.draw}D-${homeRow.lost}L` : DATA_STATE_LABELS.NOT_COVERED_TEAM,
          awayRecord: awayRow ? `${awayRow.won}W-${awayRow.draw}D-${awayRow.lost}L` : DATA_STATE_LABELS.NOT_COVERED_TEAM,
          homeGoals: homeRow ? `${homeRow.goalsFor}:${homeRow.goalsAgainst}` : DATA_STATE_LABELS.NOT_COVERED_TEAM,
          awayGoals: awayRow ? `${awayRow.goalsFor}:${awayRow.goalsAgainst}` : DATA_STATE_LABELS.NOT_COVERED_TEAM,
          homeForm: totalHome?.form ?? null,
          awayForm: totalAway?.form ?? null,
          restDays: DATA_STATE_LABELS.NOT_AVAILABLE,
        };
      } else {
        standingsInfo = { status: st.reason || DATA_STATE_LABELS.NOT_FETCHED };
      }
    }

    return NextResponse.json({
      success: true,
      gameId: game.id,
      sport: 'football',
      homeTeam: game.homeTeam,
      awayTeam: game.awayTeam,
      league: game.league,
      standings: standingsInfo,
      insights: game.insights || null,
      h2hRecent5: game.h2hRecent5 || [],
    });
  } catch (err) {
    console.error('[stats/fixture] error:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load fixture stats' },
      { status: 500 }
    );
  }
}
