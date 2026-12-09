import { NextRequest, NextResponse } from 'next/server';
import { fetchLiveOdds } from '@/lib/oddsFetcher';
import { estimateLegModel, LegModelEstimate } from '@/lib/poissonModel';
import { getServerFdCache } from '@/lib/fdCacheServer';
import { SelectedPick, StandardGame } from '@/types';

export const dynamic = 'force-dynamic';

let cachedFixtures: { at: number; games: StandardGame[] } | null = null;

async function getServerGames(): Promise<StandardGame[]> {
  if (cachedFixtures && Date.now() - cachedFixtures.at < 60_000) {
    return cachedFixtures.games;
  }
  const live = await fetchLiveOdds();
  cachedFixtures = { at: Date.now(), games: live.games };
  return live.games;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as { legs?: SelectedPick[] };
    const legs = Array.isArray(body?.legs) ? body.legs.slice(0, 60) : [];
    if (legs.length === 0) {
      return NextResponse.json({ success: true, estimates: {} });
    }

    let serverGames: StandardGame[] = [];
    try {
      serverGames = await getServerGames();
    } catch {
      serverGames = [];
    }

    const byId = new Map<string, StandardGame>();
    for (const g of serverGames) {
      byId.set(g.id, g);
      if (g.eventId) byId.set(g.eventId, g);
    }

    const estimates: Record<string, LegModelEstimate> = {};
    const reasonCounts: Record<string, number> = {};

    await Promise.all(
      legs.map(async (rawLeg) => {
        const game = byId.get(rawLeg.gameId) || (rawLeg.eventId ? byId.get(rawLeg.eventId) : undefined);
        // Server resolves fixture identity; never trusts client-supplied team or league names
        const resolvedLeg: SelectedPick = {
          gameId: rawLeg.gameId,
          eventId: game?.eventId,
          sport: game?.sport || rawLeg.sport || 'football',
          homeTeam: game?.homeTeam || '',
          awayTeam: game?.awayTeam || '',
          league: game?.league || '',
          kickoffTime: game?.kickoffTime || rawLeg.kickoffTime || '',
          marketName: String(rawLeg.marketName || ''),
          pick: String(rawLeg.pick || ''),
          odd: Number(rawLeg.odd) || 1,
          marketId: rawLeg.marketId,
          outcomeId: rawLeg.outcomeId,
          specifier: rawLeg.specifier,
          line: rawLeg.line,
          impliedProb: rawLeg.impliedProb,
        };

        const est = await estimateLegModel(resolvedLeg, game, {
          allowLiveFetch: true,
          cache: getServerFdCache(),
        });
        estimates[rawLeg.gameId] = est;
        const key = est.reason || 'ok';
        reasonCounts[key] = (reasonCounts[key] || 0) + 1;
      })
    );

    console.info('[model/estimates] batch summary:', {
      legCount: legs.length,
      reasonCounts,
    });

    return NextResponse.json({
      success: true,
      estimates,
      reasonCounts,
    });
  } catch (err) {
    console.error('[model/estimates] error:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to compute model estimates' },
      { status: 500 }
    );
  }
}
