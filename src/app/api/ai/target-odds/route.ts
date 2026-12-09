import { NextRequest, NextResponse } from 'next/server';
import { fetchLiveOdds } from '@/lib/oddsFetcher';
import { evaluateAndFilterGames } from '@/lib/filterEngine';
import { createDefaultFilterStateV2, migrateFilterState } from '@/lib/filter-state';
import { parseOddsInstruction } from '@/lib/targeting';
import { runPickStrategy } from '@/lib/strategies';
import { StrategyId } from '@/types';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      instruction?: string;
      strategy?: StrategyId;
      count?: number;
      filterState?: unknown;
      excludeGameIds?: string[];
    };

    const live = await fetchLiveOdds();
    const filterState = body.filterState
      ? migrateFilterState(body.filterState)
      : createDefaultFilterStateV2();
    const evals = evaluateAndFilterGames(live.games, filterState);

    const parsed = parseOddsInstruction(body.instruction || '', body.count || filterState.pickCount || 5);
    const strategy: StrategyId = body.strategy || 'autonomous';

    const result = runPickStrategy({
      strategy,
      evaluations: evals,
      count: body.count || filterState.pickCount || 5,
      oddsInstruction: parsed,
      excludeGameIds: new Set(body.excludeGameIds || []),
    });

    return NextResponse.json({
      success: true,
      instruction: parsed,
      ...result,
    });
  } catch (err) {
    console.error('[ai/target-odds] error:', err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Target odds failed' },
      { status: 500 }
    );
  }
}
