import { Sport, StrategyId } from '@/types';
import type { LegModelEstimate } from './poissonModel';
import type { StrategyRunResult, ValidatedResearchSignal } from './strategies';

export interface PickLogEntry {
  sport: Sport;
  strategy: StrategyId;
  market: string;
  line: number | null;
  odds: number;
  scoreComponents: {
    market: { available: boolean; value: number; reason?: string };
    context: { available: boolean; value: number; reason?: string };
    stats: { available: boolean; value: number; reason?: string };
  };
  firedRules: { id: string; label: string; strength: number }[];
  noteIds: string[];
  guardrailsDropped: Record<string, number>;
  marketProb: number | null;
  modelProb: number | null;
}

const VALID_SPORTS = new Set<Sport>(['football', 'tennis', 'basketball']);
const VALID_STRATEGIES = new Set<StrategyId>(['autonomous', 'barbell', 'best_per_game']);

export function buildPickLogEntries(params: {
  result: StrategyRunResult;
  estimatesByGameId?: Record<string, LegModelEstimate>;
  signalsByGameId?: Record<string, ValidatedResearchSignal[]>;
}): PickLogEntry[] {
  const { result, estimatesByGameId = {}, signalsByGameId = {} } = params;
  const entries: PickLogEntry[] = [];

  for (const pick of result.picks) {
    const det = result.detailsByGameId[pick.gameId];
    const est = estimatesByGameId[pick.gameId];
    const signals = signalsByGameId[pick.gameId] || [];
    const sport: Sport = pick.sport || det?.sport || 'football';

    const noteIds = Array.from(new Set(signals.map((s) => s.noteId).filter(Boolean)));
    const firedRules = (det?.rulesFired || []).map((r) => ({
      id: r.id,
      label: r.label,
      strength: r.strength,
    }));

    entries.push({
      sport,
      strategy: result.strategy,
      market: `${pick.marketName}: ${pick.pick}`,
      line: pick.line ?? null,
      odds: pick.odd,
      scoreComponents: det?.components || {
        market: { available: true, value: 0 },
        context: { available: false, value: 0, reason: 'No notes' },
        stats: { available: false, value: 0, reason: 'Not configured' },
      },
      firedRules,
      noteIds,
      guardrailsDropped: result.guardrailsBreakdown || {},
      marketProb: est?.impliedProb ?? pick.impliedProb ?? null,
      modelProb: sport === 'football' ? (est?.modelProb ?? null) : null,
    });
  }

  return entries;
}

export function validatePickLogEntries(raw: unknown): { ok: true; entries: PickLogEntry[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { ok: false, error: 'entries must be a non-empty array' };
  }
  if (raw.length > 50) {
    return { ok: false, error: 'Maximum 50 pick log entries per batch' };
  }

  const out: PickLogEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      return { ok: false, error: 'Invalid entry object' };
    }
    const e = item as Partial<PickLogEntry>;
    if (!e.sport || !VALID_SPORTS.has(e.sport)) {
      return { ok: false, error: 'Invalid sport in pick log entry' };
    }
    if (!e.strategy || !VALID_STRATEGIES.has(e.strategy)) {
      return { ok: false, error: 'Invalid strategy in pick log entry' };
    }
    if (typeof e.market !== 'string' || !e.market.trim()) {
      return { ok: false, error: 'market is required' };
    }
    if (typeof e.odds !== 'number' || !Number.isFinite(e.odds) || e.odds <= 1) {
      return { ok: false, error: 'odds must be > 1' };
    }

    out.push({
      sport: e.sport,
      strategy: e.strategy,
      market: e.market.trim().slice(0, 160),
      line: typeof e.line === 'number' && Number.isFinite(e.line) ? e.line : null,
      odds: e.odds,
      scoreComponents:
        e.scoreComponents && typeof e.scoreComponents === 'object'
          ? e.scoreComponents
          : {
              market: { available: false, value: 0 },
              context: { available: false, value: 0 },
              stats: { available: false, value: 0 },
            },
      firedRules: Array.isArray(e.firedRules) ? e.firedRules.slice(0, 20) : [],
      noteIds: Array.isArray(e.noteIds) ? e.noteIds.slice(0, 30) : [],
      guardrailsDropped:
        e.guardrailsDropped && typeof e.guardrailsDropped === 'object' ? e.guardrailsDropped : {},
      marketProb:
        typeof e.marketProb === 'number' && Number.isFinite(e.marketProb) ? e.marketProb : null,
      modelProb:
        typeof e.modelProb === 'number' && Number.isFinite(e.modelProb) ? e.modelProb : null,
    });
  }

  return { ok: true, entries: out };
}
