import { SelectedPick, StandardGame } from '@/types';
import type { LegModelEstimate } from './poissonModel';
import type { ValidatedSignalSummary } from './research';

export const GUARDRAILS_SCHEMA_VERSION = 1;

export interface PickGuardrails {
  version: 1;
  /** 1. Require at least one validated signal */
  requireSignal: boolean;
  /** 2. Minimum signal strength (1..3) */
  minSignalStrength: number;
  /** 3. Exclude picks with a caution signal */
  excludeCaution: boolean;
  /** 4a. Minimum odds per leg */
  minOdd: number | null;
  /** 4b. Maximum odds per leg */
  maxOdd: number | null;
  /** 5. Maximum legs per league */
  maxLegsPerLeague: number | null;
  /** 6. Maximum legs per team or player */
  maxLegsPerTeam: number | null;
  /** 7. Excluded markets (e.g. "q4_totals") */
  excludedMarkets: string[];
  /** 8. Notes freshness (days) */
  notesFreshnessDays: number;
  /** 9. Notes linked to the match only */
  linkedNotesOnly: boolean;
  /** 10. Maximum bookmaker margin per market (e.g. 0.12 = 12%) */
  maxBookmakerMargin: number | null;
  /** 11. Kickoff window in hours */
  kickoffWindowHours: number | null;
  /** 12. Require a model figure (football) */
  requireFootballModel: boolean;
}

export const DEFAULT_GUARDRAILS: PickGuardrails = {
  version: 1,
  requireSignal: false,
  minSignalStrength: 1,
  excludeCaution: false,
  minOdd: null,
  maxOdd: null,
  maxLegsPerLeague: null,
  maxLegsPerTeam: 1,
  excludedMarkets: [],
  notesFreshnessDays: 14,
  linkedNotesOnly: false,
  maxBookmakerMargin: null,
  kickoffWindowHours: 48,
  requireFootballModel: false,
};

export function normalizeGuardrails(raw: unknown): PickGuardrails {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_GUARDRAILS };
  const r = raw as Partial<PickGuardrails>;

  const numOrNull = (val: unknown, min: number, max: number): number | null => {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(val);
    if (!Number.isFinite(n)) return null;
    return Math.max(min, Math.min(max, n));
  };

  return {
    version: 1,
    requireSignal: Boolean(r.requireSignal ?? DEFAULT_GUARDRAILS.requireSignal),
    minSignalStrength: Math.max(
      1,
      Math.min(3, Math.round(Number(r.minSignalStrength ?? DEFAULT_GUARDRAILS.minSignalStrength) || 1))
    ),
    excludeCaution: Boolean(r.excludeCaution ?? DEFAULT_GUARDRAILS.excludeCaution),
    minOdd: numOrNull(r.minOdd, 1.01, 1000),
    maxOdd: numOrNull(r.maxOdd, 1.01, 1000),
    maxLegsPerLeague: numOrNull(r.maxLegsPerLeague, 1, 50),
    maxLegsPerTeam:
      r.maxLegsPerTeam === undefined ? DEFAULT_GUARDRAILS.maxLegsPerTeam : numOrNull(r.maxLegsPerTeam, 1, 20),
    excludedMarkets: Array.isArray(r.excludedMarkets)
      ? r.excludedMarkets.map((s) => String(s).trim().toLowerCase()).filter(Boolean)
      : [...DEFAULT_GUARDRAILS.excludedMarkets],
    notesFreshnessDays: Math.max(
      1,
      Math.min(365, Math.round(Number(r.notesFreshnessDays ?? DEFAULT_GUARDRAILS.notesFreshnessDays) || 14))
    ),
    linkedNotesOnly: Boolean(r.linkedNotesOnly ?? DEFAULT_GUARDRAILS.linkedNotesOnly),
    maxBookmakerMargin: numOrNull(r.maxBookmakerMargin, 0.01, 1),
    kickoffWindowHours:
      r.kickoffWindowHours === undefined
        ? DEFAULT_GUARDRAILS.kickoffWindowHours
        : numOrNull(r.kickoffWindowHours, 1, 720),
    requireFootballModel: Boolean(r.requireFootballModel ?? DEFAULT_GUARDRAILS.requireFootballModel),
  };
}

export interface GuardrailCandidate {
  pick: SelectedPick;
  game?: StandardGame;
  signalSummary?: ValidatedSignalSummary;
  modelEstimate?: LegModelEstimate;
  marketMargin?: number | null;
}

export interface GuardrailResult<T extends GuardrailCandidate> {
  kept: T[];
  droppedCount: number;
  droppedByRule: Record<string, number>;
}

function marketMatchesExcluded(pick: SelectedPick, excluded: string[]): boolean {
  if (excluded.length === 0) return false;
  const hay = [
    pick.marketName,
    pick.pick,
    pick.cardKey || '',
    pick.subKey || '',
    pick.period || '',
    pick.marketId || '',
  ]
    .join(' ')
    .toLowerCase();

  for (const rule of excluded) {
    if (rule === 'q4_totals' || rule === 'q4 totals') {
      if (pick.period === 'q4' || hay.includes('q4') || hay.includes('quarter 4') || hay.includes('4th quarter')) {
        return true;
      }
    } else if (hay.includes(rule)) {
      return true;
    }
  }
  return false;
}

export function applyGuardrailsToPool<T extends GuardrailCandidate>(
  candidates: T[],
  guardrails: PickGuardrails,
  nowMs: number = Date.now()
): GuardrailResult<T> {
  const g = normalizeGuardrails(guardrails);
  const droppedByRule: Record<string, number> = {};
  const bump = (rule: string) => {
    droppedByRule[rule] = (droppedByRule[rule] || 0) + 1;
  };

  const kept: T[] = [];
  const leagueCounts = new Map<string, number>();
  const teamCounts = new Map<string, number>();

  for (const cand of candidates) {
    const { pick, signalSummary, modelEstimate, marketMargin } = cand;

    if (g.requireSignal && (!signalSummary || !signalSummary.contextAvailable || signalSummary.signals.length === 0)) {
      bump('requireSignal');
      continue;
    }

    if (signalSummary && signalSummary.contextAvailable && signalSummary.maxStrength < g.minSignalStrength) {
      bump('minSignalStrength');
      continue;
    }

    if (g.excludeCaution && signalSummary?.cautionFlag) {
      bump('excludeCaution');
      continue;
    }

    if (g.minOdd !== null && pick.odd < g.minOdd) {
      bump('minOdd');
      continue;
    }

    if (g.maxOdd !== null && pick.odd > g.maxOdd) {
      bump('maxOdd');
      continue;
    }

    if (marketMatchesExcluded(pick, g.excludedMarkets)) {
      bump('excludedMarkets');
      continue;
    }

    if (g.maxBookmakerMargin !== null && typeof marketMargin === 'number' && marketMargin > g.maxBookmakerMargin) {
      bump('maxBookmakerMargin');
      continue;
    }

    if (g.kickoffWindowHours !== null && pick.kickoffTime) {
      const kt = new Date(pick.kickoffTime).getTime();
      if (!isNaN(kt)) {
        const diffHours = (kt - nowMs) / 3_600_000;
        if (diffHours > g.kickoffWindowHours || diffHours < -1) {
          bump('kickoffWindowHours');
          continue;
        }
      }
    }

    const sport = pick.sport || cand.game?.sport || 'football';
    if (g.requireFootballModel && sport === 'football') {
      if (!modelEstimate || modelEstimate.modelProb == null || !Number.isFinite(modelEstimate.modelProb)) {
        bump('requireFootballModel');
        continue;
      }
    }

    const leagueKey = (pick.league || 'unknown').toLowerCase();
    if (g.maxLegsPerLeague !== null) {
      const currentLeagueCount = leagueCounts.get(leagueKey) || 0;
      if (currentLeagueCount >= g.maxLegsPerLeague) {
        bump('maxLegsPerLeague');
        continue;
      }
    }

    const homeKey = (pick.homeTeam || '').trim().toLowerCase();
    const awayKey = (pick.awayTeam || '').trim().toLowerCase();
    if (g.maxLegsPerTeam !== null) {
      const hCount = homeKey ? teamCounts.get(homeKey) || 0 : 0;
      const aCount = awayKey ? teamCounts.get(awayKey) || 0 : 0;
      if (hCount >= g.maxLegsPerTeam || aCount >= g.maxLegsPerTeam) {
        bump('maxLegsPerTeam');
        continue;
      }
    }

    leagueCounts.set(leagueKey, (leagueCounts.get(leagueKey) || 0) + 1);
    if (homeKey) teamCounts.set(homeKey, (teamCounts.get(homeKey) || 0) + 1);
    if (awayKey) teamCounts.set(awayKey, (teamCounts.get(awayKey) || 0) + 1);
    kept.push(cand);
  }

  return {
    kept,
    droppedCount: candidates.length - kept.length,
    droppedByRule,
  };
}
