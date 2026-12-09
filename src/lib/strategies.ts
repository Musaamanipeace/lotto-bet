import { GameEvaluation } from './filterEngine';
import { PROVISIONAL_CRITERIA } from './criteria';
import { DATA_STATE_LABELS } from './data-state';
import {
  FdStandingsPayload,
  computeLegImpliedProb,
  computePoissonFromStandings,
  doubleChanceSubOf,
  findStandingRow,
  summarizeBetslipEstimates,
  LegModelEstimate,
} from './poissonModel';
import { OddsInstruction, TargetingCandidate, selectTargetedPicks } from './targeting';
import { ParsedSportMarket, SelectedPick, Sport, StandardGame, StrategyId } from '@/types';
import { applyGuardrailsToPool, PickGuardrails } from './guardrails';
import type { ValidatedSignalSummary } from './research';

export interface StrategyMeta {
  id: StrategyId;
  label: string;
  description: string;
}

export const STRATEGIES_META: StrategyMeta[] = [
  {
    id: 'autonomous',
    label: 'Autonomous',
    description: 'Safe picks for football, best scorecard picks for tennis & basketball.',
  },
  {
    id: 'barbell',
    label: 'Barbell',
    description: 'High-odds anchor legs paired with high-probability fillers.',
  },
  {
    id: 'best_per_game',
    label: 'Best Pick per game',
    description: 'Evaluates every game with strategy rules & scorecards, then selects top N games.',
  },
];

export interface ValidatedResearchSignal {
  noteId: string;
  noteTitle: string;
  entity: string;
  topic: 'injury' | 'rotation' | 'motivation' | 'form' | 'style' | 'schedule' | 'coach' | 'other';
  direction: 'supports_over' | 'supports_under' | 'supports_home' | 'supports_away' | 'caution';
  strength: 1 | 2 | 3;
  excerpt: string;
}

export interface FootballRuleOutput {
  id: string;
  label: string;
  fires: boolean;
  strength: number;
  reasons: string[];
  dataUsed: string[];
  suggestedMarkets: string[];
  status: 'ok' | 'Not available';
}

export interface ScorecardComponent {
  available: boolean;
  value: number;
  reason?: string;
}

export interface EvaluatedPickDetail {
  pick: SelectedPick;
  sport: Sport;
  score: number;
  components: {
    market: ScorecardComponent;
    context: ScorecardComponent;
    stats: ScorecardComponent;
  };
  rulesFired: FootballRuleOutput[];
  reasons: string[];
  dataUsed: string[];
  unavailableComponents: string[];
  experimentalFlags: string[];
  lowInfoLabel?: string;
  retirementNote?: string;
  cautionFlags: string[];
}

export interface ExternalStatsProvider {
  getBasketballStats?(game: StandardGame): { available: boolean; reason?: string };
  getTennisStats?(game: StandardGame): { available: boolean; reason?: string };
}

export const DEFAULT_UNCONFIGURED_STATS_PROVIDER: ExternalStatsProvider = {
  getBasketballStats: () => ({ available: false, reason: DATA_STATE_LABELS.NOT_CONFIGURED }),
  getTennisStats: () => ({ available: false, reason: DATA_STATE_LABELS.NOT_CONFIGURED }),
};

// ---------------- P8: 5 Pure Football Strategy Rules ----------------

export function ruleMustWinSide(
  standings: FdStandingsPayload | null | undefined,
  homeTeam: string,
  awayTeam: string,
  signals: ValidatedResearchSignal[] = []
): FootballRuleOutput {
  const base: FootballRuleOutput = {
    id: 'must_win_side',
    label: 'Must-win side',
    fires: false,
    strength: 0,
    reasons: [],
    dataUsed: [],
    suggestedMarkets: [],
    status: 'Not available',
  };
  if (!standings || standings.total.length < 4) return base;

  const homeRow = findStandingRow(standings.total, homeTeam).row;
  const awayRow = findStandingRow(standings.total, awayTeam).row;
  if (!homeRow || !awayRow) return base;

  const totalTeams = standings.total.length;
  const totalSeasonGames = (totalTeams - 1) * 2;
  const homeGamesLeft = Math.max(0, totalSeasonGames - homeRow.playedGames);
  const awayGamesLeft = Math.max(0, totalSeasonGames - awayRow.playedGames);

  const leaderPts = standings.total[0]?.points ?? homeRow.points;
  const top4Pts = standings.total[Math.min(3, totalTeams - 1)]?.points ?? homeRow.points;
  const relPts = standings.total[Math.max(0, totalTeams - 3)]?.points ?? 0;

  const maxGap = PROVISIONAL_CRITERIA.footballRules.mustWinMaxGapPts;
  const maxLeft = PROVISIONAL_CRITERIA.footballRules.mustWinMaxGamesLeft;

  const isFighting = (row: typeof homeRow, gamesLeft: number) => {
    if (gamesLeft > maxLeft) return false;
    const gapTitle = Math.abs(leaderPts - row.points);
    const gapEuro = Math.abs(top4Pts - row.points);
    const gapRel = Math.abs(row.points - relPts);
    return gapTitle <= maxGap || gapEuro <= maxGap || gapRel <= maxGap;
  };

  const homeMotivated = isFighting(homeRow, homeGamesLeft) ||
    signals.some((s) => s.topic === 'motivation' && s.direction === 'supports_home');
  const awayMotivated = isFighting(awayRow, awayGamesLeft) ||
    signals.some((s) => s.topic === 'motivation' && s.direction === 'supports_away');

  if (homeMotivated && !awayMotivated) {
    return {
      ...base,
      status: 'ok',
      fires: true,
      strength: 0.78,
      reasons: [`Strategy rule (Must-win): ${homeTeam} chasing key table line with ${homeGamesLeft} games left while ${awayTeam} has lower urgency.`],
      dataUsed: [`Standings total table (${homeRow.position} vs ${awayRow.position})`, `Games remaining (${homeGamesLeft})`],
      suggestedMarkets: ['Home Win', 'Double Chance 1X'],
    };
  }
  if (awayMotivated && !homeMotivated) {
    return {
      ...base,
      status: 'ok',
      fires: true,
      strength: 0.72,
      reasons: [`Strategy rule (Must-win): ${awayTeam} chasing key table line with ${awayGamesLeft} games left while ${homeTeam} has lower urgency.`],
      dataUsed: [`Standings total table (${homeRow.position} vs ${awayRow.position})`, `Games remaining (${awayGamesLeft})`],
      suggestedMarkets: ['Away Win', 'Double Chance X2'],
    };
  }

  return {
    ...base,
    status: 'ok',
    dataUsed: [`Standings positions (${homeRow.position}, ${awayRow.position})`],
  };
}

export function ruleHighGoalVolume(
  standings: FdStandingsPayload | null | undefined,
  homeTeam: string,
  awayTeam: string
): FootballRuleOutput {
  const base: FootballRuleOutput = {
    id: 'high_goal_volume',
    label: 'High goal volume',
    fires: false,
    strength: 0,
    reasons: [],
    dataUsed: [],
    suggestedMarkets: [],
    status: 'Not available',
  };
  if (!standings || standings.home.length === 0 || standings.away.length === 0) return base;

  const homeRow = findStandingRow(standings.home, homeTeam).row;
  const awayRow = findStandingRow(standings.away, awayTeam).row;
  if (!homeRow || !awayRow || homeRow.playedGames < 3 || awayRow.playedGames < 3) return base;

  const totHPlayed = standings.home.reduce((s, r) => s + r.playedGames, 0);
  const totHGoals = standings.home.reduce((s, r) => s + r.goalsFor + r.goalsAgainst, 0);
  const totAPlayed = standings.away.reduce((s, r) => s + r.playedGames, 0);
  const totAGoals = standings.away.reduce((s, r) => s + r.goalsFor + r.goalsAgainst, 0);
  if (totHPlayed === 0 || totAPlayed === 0) return base;

  const leagueAvgTotal = (totHGoals / totHPlayed + totAGoals / totAPlayed) / 2;
  const homeMatchTotal = (homeRow.goalsFor + homeRow.goalsAgainst) / homeRow.playedGames;
  const awayMatchTotal = (awayRow.goalsFor + awayRow.goalsAgainst) / awayRow.playedGames;
  const pairRatio = (homeMatchTotal + awayMatchTotal) / 2 / leagueAvgTotal;

  if (pairRatio >= PROVISIONAL_CRITERIA.footballRules.highGoalRatio) {
    const isVeryHigh = pairRatio >= PROVISIONAL_CRITERIA.footballRules.veryHighGoalRatio;
    return {
      ...base,
      status: 'ok',
      fires: true,
      strength: Math.min(1, 0.55 + (pairRatio - 1) * 0.8),
      reasons: [
        `Strategy rule (High goal volume): Combined home/away match goals (${homeMatchTotal.toFixed(2)}, ${awayMatchTotal.toFixed(2)}) sit ${(pairRatio * 100 - 100).toFixed(0)}% above league average.`,
      ],
      dataUsed: [`Home goals table (${homeRow.goalsFor}:${homeRow.goalsAgainst})`, `Away goals table (${awayRow.goalsFor}:${awayRow.goalsAgainst})`],
      suggestedMarkets: isVeryHigh ? ['Over 2.5', 'Over 1.5'] : ['Over 1.5'],
    };
  }

  return {
    ...base,
    status: 'ok',
    dataUsed: [`Home/Away goal rates (${homeMatchTotal.toFixed(2)}, ${awayMatchTotal.toFixed(2)})`],
  };
}

export function ruleTopSideAtHomeVsMidTable(
  standings: FdStandingsPayload | null | undefined,
  homeTeam: string,
  awayTeam: string,
  signals: ValidatedResearchSignal[] = []
): FootballRuleOutput {
  const base: FootballRuleOutput = {
    id: 'top_side_home_vs_mid_table',
    label: 'Top side at home vs mid-table with nothing to play for',
    fires: false,
    strength: 0,
    reasons: [],
    dataUsed: [],
    suggestedMarkets: [],
    status: 'Not available',
  };
  if (!standings || standings.total.length < 12) return base;

  const homeTotal = findStandingRow(standings.total, homeTeam).row;
  const awayTotal = findStandingRow(standings.total, awayTeam).row;
  const homeHome = findStandingRow(standings.home, homeTeam).row;
  if (!homeTotal || !awayTotal || !homeHome || homeHome.playedGames < 3) return base;

  const cfg = PROVISIONAL_CRITERIA.footballRules;
  const top4Pts = standings.total[3]?.points ?? homeTotal.points;
  const relPts = standings.total[Math.max(0, standings.total.length - 3)]?.points ?? 0;

  const homeWinRate = homeHome.won / homeHome.playedGames;
  const oppSafeGap = Math.min(Math.abs(top4Pts - awayTotal.points), Math.abs(awayTotal.points - relPts));
  const rotationOrOtherCompNote = signals.some(
    (s) => (s.topic === 'rotation' || s.topic === 'motivation') && s.direction === 'supports_home'
  );

  if (
    homeTotal.position <= cfg.topSideMaxRank &&
    awayTotal.position >= cfg.midTableMinRank &&
    awayTotal.position <= cfg.midTableMaxRank &&
    oppSafeGap >= cfg.midTableSafeGapPts &&
    homeWinRate >= cfg.strongHomeMinWinRate
  ) {
    return {
      ...base,
      status: 'ok',
      fires: true,
      strength: rotationOrOtherCompNote ? 0.92 : 0.82,
      reasons: [
        `Strategy rule (Top vs safe mid-table): #${homeTotal.position} ${homeTeam} (${Math.round(homeWinRate * 100)}% home win rate) hosts #${awayTotal.position} ${awayTeam} (${oppSafeGap} pts from European/relegation lines).`,
      ],
      dataUsed: [`Total ranks (#${homeTotal.position} vs #${awayTotal.position})`, `Home table win rate`, `Points gaps`],
      suggestedMarkets: ['Home Win', 'Double Chance 1X'],
    };
  }

  return {
    ...base,
    status: 'ok',
    dataUsed: [`Total ranks (#${homeTotal.position} vs #${awayTotal.position})`],
  };
}

export function ruleStrongHomeRecord(
  standings: FdStandingsPayload | null | undefined,
  homeTeam: string
): FootballRuleOutput {
  const base: FootballRuleOutput = {
    id: 'strong_home_record',
    label: 'Strong home record',
    fires: false,
    strength: 0,
    reasons: [],
    dataUsed: [],
    suggestedMarkets: [],
    status: 'Not available',
  };
  if (!standings || standings.home.length === 0) return base;

  const homeRow = findStandingRow(standings.home, homeTeam).row;
  if (!homeRow || homeRow.playedGames < 4) return base;

  const winRate = homeRow.won / homeRow.playedGames;
  if (winRate >= PROVISIONAL_CRITERIA.footballRules.strongHomeMinWinRate) {
    return {
      ...base,
      status: 'ok',
      fires: true,
      strength: Math.min(1, winRate),
      reasons: [`Strategy rule (Strong home record): ${homeTeam} won ${homeRow.won}/${homeRow.playedGames} home matches (${Math.round(winRate * 100)}%).`],
      dataUsed: [`Home standings (${homeRow.won}W-${homeRow.draw}D-${homeRow.lost}L)`],
      suggestedMarkets: ['Double Chance 1X'],
    };
  }

  return {
    ...base,
    status: 'ok',
    dataUsed: [`Home standings (${homeRow.won}W/${homeRow.playedGames})`],
  };
}

export function ruleLowScoringPairing(
  standings: FdStandingsPayload | null | undefined,
  homeTeam: string,
  awayTeam: string
): FootballRuleOutput {
  const base: FootballRuleOutput = {
    id: 'low_scoring_pairing',
    label: 'Low-scoring pairing',
    fires: false,
    strength: 0,
    reasons: [],
    dataUsed: [],
    suggestedMarkets: [],
    status: 'Not available',
  };
  if (!standings || standings.home.length === 0 || standings.away.length === 0) return base;

  const homeRow = findStandingRow(standings.home, homeTeam).row;
  const awayRow = findStandingRow(standings.away, awayTeam).row;
  if (!homeRow || !awayRow || homeRow.playedGames < 3 || awayRow.playedGames < 3) return base;

  const totHPlayed = standings.home.reduce((s, r) => s + r.playedGames, 0);
  const totHGoals = standings.home.reduce((s, r) => s + r.goalsFor + r.goalsAgainst, 0);
  const totAPlayed = standings.away.reduce((s, r) => s + r.playedGames, 0);
  const totAGoals = standings.away.reduce((s, r) => s + r.goalsFor + r.goalsAgainst, 0);
  if (totHPlayed === 0 || totAPlayed === 0) return base;

  const leagueAvgTotal = (totHGoals / totHPlayed + totAGoals / totAPlayed) / 2;
  const homeMatchTotal = (homeRow.goalsFor + homeRow.goalsAgainst) / homeRow.playedGames;
  const awayMatchTotal = (awayRow.goalsFor + awayRow.goalsAgainst) / awayRow.playedGames;
  const pairRatio = (homeMatchTotal + awayMatchTotal) / 2 / leagueAvgTotal;

  if (pairRatio <= PROVISIONAL_CRITERIA.footballRules.lowGoalRatio) {
    return {
      ...base,
      status: 'ok',
      fires: true,
      strength: Math.min(1, 0.55 + (1 - pairRatio) * 1.1),
      reasons: [
        `Strategy rule (Low-scoring pairing): Combined home/away goals (${homeMatchTotal.toFixed(2)}, ${awayMatchTotal.toFixed(2)}) sit ${(100 - pairRatio * 100).toFixed(0)}% below league average.`,
      ],
      dataUsed: [`Home/Away goals tables`],
      suggestedMarkets: ['Under 2.5', 'Under 3.5'],
    };
  }

  return {
    ...base,
    status: 'ok',
    dataUsed: [`Home/Away goal rates (${homeMatchTotal.toFixed(2)}, ${awayMatchTotal.toFixed(2)})`],
  };
}

// ---------------- Helpers for Scorecards ----------------

export function findMainOverUnderLine(markets: ParsedSportMarket[]): ParsedSportMarket | null {
  if (markets.length === 0) return null;
  let best = markets[0];
  let bestDiff = Infinity;
  for (const m of markets) {
    const pOver = m.outcomes.find((o) => o.outcomeId === '12')?.impliedProb;
    const pUnder = m.outcomes.find((o) => o.outcomeId === '13')?.impliedProb;
    if (pOver == null || pUnder == null) continue;
    const diff = Math.abs(pOver - 0.5) + Math.abs(pUnder - 0.5);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = m;
    }
  }
  return best;
}

function marketPriceQuality(pick: SelectedPick, game: StandardGame): number {
  const pm = game.parsedMarkets?.find(
    (m) => m.marketId === pick.marketId && (!pick.specifier || m.specifier === pick.specifier)
  );
  if (pm && pm.outcomes.length >= 2 && pm.outcomes.every((o) => o.odd > 1)) {
    const margin = pm.outcomes.reduce((s, o) => s + 1 / o.odd, 0) - 1;
    // 3% margin -> ~0.88, 12% margin -> ~0.52
    return Math.max(0.1, Math.min(1, 1 - margin * 4));
  }
  return 0.5;
}

function computeContextFromSignals(
  pick: SelectedPick,
  signals: ValidatedResearchSignal[]
): { component: ScorecardComponent; reasons: string[]; cautionFlags: string[] } {
  if (!signals || signals.length === 0) {
    return {
      component: { available: false, value: 0, reason: DATA_STATE_LABELS.NOT_AVAILABLE },
      reasons: [],
      cautionFlags: [],
    };
  }

  const p = pick.pick.toUpperCase();
  const m = pick.marketName.toLowerCase();
  const isOver = p.includes('OVER') || m.includes('over');
  const isUnder = p.includes('UNDER') || m.includes('under');
  const isHome = p === '1' || p === '1X' || m.includes('home');
  const isAway = p === '2' || p === 'X2' || m.includes('away');

  let signedSum = 0;
  const reasons: string[] = [];
  const cautionFlags: string[] = [];

  for (const sig of signals) {
    reasons.push(`Notes: ${sig.noteTitle}: '${sig.excerpt}'`);
    if (sig.direction === 'caution') {
      cautionFlags.push(`Caution (${sig.noteTitle}): '${sig.excerpt}'`);
      continue;
    }
    const matches =
      (sig.direction === 'supports_over' && isOver) ||
      (sig.direction === 'supports_under' && isUnder) ||
      (sig.direction === 'supports_home' && isHome) ||
      (sig.direction === 'supports_away' && isAway);
    const opposes =
      (sig.direction === 'supports_over' && isUnder) ||
      (sig.direction === 'supports_under' && isOver) ||
      (sig.direction === 'supports_home' && isAway) ||
      (sig.direction === 'supports_away' && isHome);

    if (matches) signedSum += sig.strength;
    else if (opposes) signedSum -= sig.strength;
  }

  const normalized = Math.max(0, Math.min(1, 0.5 + signedSum / 6));
  return {
    component: { available: true, value: normalized },
    reasons,
    cautionFlags,
  };
}

function blendComponents(
  weights: { market: number; context: number; stats: number },
  components: { market: ScorecardComponent; context: ScorecardComponent; stats: ScorecardComponent }
): number {
  let num = 0;
  let den = 0;
  if (components.market.available && weights.market > 0) {
    num += weights.market * components.market.value;
    den += weights.market;
  }
  if (components.context.available && weights.context > 0) {
    num += weights.context * components.context.value;
    den += weights.context;
  }
  if (components.stats.available && weights.stats > 0) {
    num += weights.stats * components.stats.value;
    den += weights.stats;
  }
  return den > 0 ? Math.max(0, Math.min(1, num / den)) : 0;
}

function pickMatchesRuleMarket(pick: SelectedPick, suggestedMarkets: string[]): boolean {
  const m = pick.marketName.toLowerCase();
  const p = pick.pick.toUpperCase();
  for (const s of suggestedMarkets) {
    const sl = s.toLowerCase();
    if (sl === 'home win' && (m === 'home win' || p === '1')) return true;
    if (sl === 'away win' && (m === 'away win' || p === '2')) return true;
    if (sl.includes('1x') && p === '1X') return true;
    if (sl.includes('x2') && p === 'X2') return true;
    if (sl.includes('over 1.5') && p.includes('OVER 1.5')) return true;
    if (sl.includes('over 2.5') && p.includes('OVER 2.5')) return true;
    if (sl.includes('under 2.5') && p.includes('UNDER 2.5')) return true;
    if (sl.includes('under 3.5') && p.includes('UNDER 3.5')) return true;
  }
  return false;
}

export function evaluateCandidateScorecard(
  game: StandardGame,
  pick: SelectedPick,
  context: {
    standings?: FdStandingsPayload | null;
    allTennisGames?: StandardGame[];
    signals?: ValidatedResearchSignal[];
    statsProvider?: ExternalStatsProvider;
  } = {}
): EvaluatedPickDetail {
  const sport: Sport = pick.sport || game.sport || 'football';
  const signals = context.signals || [];
  const statsProvider = context.statsProvider || DEFAULT_UNCONFIGURED_STATS_PROVIDER;
  const ctxRes = computeContextFromSignals(pick, signals);

  const reasons: string[] = [...ctxRes.reasons];
  const dataUsed: string[] = [];
  const unavailableComponents: string[] = [];
  const experimentalFlags: string[] = [];
  let rulesFired: FootballRuleOutput[] = [];

  if (sport === 'football') {
    const r1 = ruleMustWinSide(context.standings, game.homeTeam, game.awayTeam, signals);
    const r2 = ruleHighGoalVolume(context.standings, game.homeTeam, game.awayTeam);
    const r3 = ruleTopSideAtHomeVsMidTable(context.standings, game.homeTeam, game.awayTeam, signals);
    const r4 = ruleStrongHomeRecord(context.standings, game.homeTeam);
    const r5 = ruleLowScoringPairing(context.standings, game.homeTeam, game.awayTeam);
    const allRules = [r1, r2, r3, r4, r5];
    rulesFired = allRules.filter((r) => r.fires);

    let ruleScore = 0;
    let matchedRules = 0;
    for (const r of rulesFired) {
      if (pickMatchesRuleMarket(pick, r.suggestedMarkets)) {
        ruleScore += r.strength;
        matchedRules++;
        reasons.push(...r.reasons);
        dataUsed.push(...r.dataUsed);
      }
    }

    const statsAvailable = Boolean(context.standings);
    const statsComp: ScorecardComponent = statsAvailable
      ? { available: true, value: Math.min(1, matchedRules > 0 ? ruleScore / matchedRules : 0.45) }
      : { available: false, value: 0, reason: DATA_STATE_LABELS.NOT_FETCHED };

    if (!statsAvailable) unavailableComponents.push('Standings rules (Not fetched)');
    if (!ctxRes.component.available) unavailableComponents.push('Research notes (None)');

    const marketComp: ScorecardComponent = {
      available: true,
      value: Math.max(0.25, marketPriceQuality(pick, game)),
    };
    dataUsed.push('Bookmaker market margin');

    const score = blendComponents(PROVISIONAL_CRITERIA.scorecardWeights.football, {
      market: marketComp,
      context: ctxRes.component,
      stats: statsComp,
    });

    const onlyMarket = marketComp.available && !ctxRes.component.available && !statsComp.available;
    return {
      pick,
      sport,
      score,
      components: { market: marketComp, context: ctxRes.component, stats: statsComp },
      rulesFired,
      reasons,
      dataUsed: Array.from(new Set(dataUsed)),
      unavailableComponents,
      experimentalFlags,
      lowInfoLabel: onlyMarket ? 'Market-only, low information' : undefined,
      cautionFlags: ctxRes.cautionFlags,
    };
  }

  if (sport === 'basketball') {
    const pq = marketPriceQuality(pick, game);
    let coherenceScore = pq;
    const allParsed = [...(game.parsedMarkets || []), ...(game.rejectedMarkets || [])];

    // Experimental line coherence heuristic
    if (pick.cardKey === 'game_total') {
      const mainGame = findMainOverUnderLine(allParsed.filter((m) => m.marketId === '225'));
      const qMains = [1, 2, 3, 4]
        .map((q) => findMainOverUnderLine(allParsed.filter((m) => m.marketId === '236' && m.quarterNr === q)))
        .filter((x): x is ParsedSportMarket => Boolean(x && x.line != null));

      if (mainGame?.line != null && qMains.length === 4) {
        const qSum = qMains.reduce((s, q) => s + (q.line || 0), 0);
        const diff = Math.abs(mainGame.line - qSum);
        experimentalFlags.push(
          `Experimental line coherence: game total ${mainGame.line} vs Q1-Q4 sum ${qSum.toFixed(1)} (diff ${diff.toFixed(1)})`
        );
        coherenceScore = Math.max(0.2, Math.min(1, 1 - diff * 0.08));
        reasons.push(`Experimental (Basketball coherence): game line ${mainGame.line} vs sum of quarter lines ${qSum.toFixed(1)}.`);
      }
      dataUsed.push('Market margin & quarter/game totals');
    } else if (pick.cardKey === 'moneyline') {
      const hcp = allParsed.find((m) => m.marketId === '223');
      if (hcp && hcp.hcp) {
        experimentalFlags.push(`Experimental moneyline vs handicap coherence (hcp=${hcp.hcp})`);
        reasons.push(`Experimental (Basketball coherence): moneyline paired against handicap ${hcp.hcp}.`);
      }
      dataUsed.push('Moneyline margin & handicap signal');
    } else {
      dataUsed.push('Bookmaker market margin');
    }

    const bbStats = statsProvider.getBasketballStats?.(game) ?? {
      available: false,
      reason: DATA_STATE_LABELS.NOT_CONFIGURED,
    };
    const statsComp: ScorecardComponent = bbStats.available
      ? { available: true, value: 0.5 }
      : { available: false, value: 0, reason: bbStats.reason || DATA_STATE_LABELS.NOT_CONFIGURED };

    if (!statsComp.available) {
      unavailableComponents.push(`Basketball stats (${statsComp.reason})`);
    }
    if (!ctxRes.component.available) {
      unavailableComponents.push('Research notes (None)');
    }

    const marketComp: ScorecardComponent = {
      available: true,
      value: (pq + coherenceScore) / 2,
    };

    const score = blendComponents(PROVISIONAL_CRITERIA.scorecardWeights.basketball, {
      market: marketComp,
      context: ctxRes.component,
      stats: statsComp,
    });

    const onlyMarket = marketComp.available && !ctxRes.component.available && !statsComp.available;
    return {
      pick,
      sport,
      score,
      components: { market: marketComp, context: ctxRes.component, stats: statsComp },
      rulesFired: [],
      reasons,
      dataUsed: Array.from(new Set(dataUsed)),
      unavailableComponents,
      experimentalFlags,
      lowInfoLabel: onlyMarket ? 'Market-only, low information' : undefined,
      cautionFlags: ctxRes.cautionFlags,
    };
  }

  // Tennis scorecard
  const pq = marketPriceQuality(pick, game);
  let coherenceScore = pq;
  const parsed = game.parsedMarkets || [];
  const winnerM = parsed.find((m) => m.marketId === '186');
  const totalMain = findMainOverUnderLine(parsed.filter((m) => m.marketId === '189'));

  if (pick.cardKey === 'total_games' && winnerM && totalMain?.line != null) {
    const maxFavProb = Math.max(...winnerM.outcomes.map((o) => o.impliedProb ?? 0));
    // Experimental comparison with day's other tennis matches
    const peers = (context.allTennisGames || []).filter((g) => g.id !== game.id);
    let outlierNote: string | null = null;
    if (maxFavProb >= 0.75 && totalMain.line >= 22.5) {
      outlierNote = `Experimental coherence flag: strong favourite (${Math.round(maxFavProb * 100)}%) paired with relatively high total games line (${totalMain.line}).`;
      coherenceScore = Math.max(0.25, coherenceScore - 0.15);
    } else if (peers.length > 0) {
      outlierNote = `Experimental coherence: total ${totalMain.line} compared across ${peers.length} day matches.`;
    }
    if (outlierNote) {
      experimentalFlags.push(outlierNote);
      reasons.push(outlierNote);
    }
  }
  dataUsed.push('Bookmaker market margin & winner/total lines');

  const tnStats = statsProvider.getTennisStats?.(game) ?? {
    available: false,
    reason: DATA_STATE_LABELS.NOT_CONFIGURED,
  };
  const statsComp: ScorecardComponent = tnStats.available
    ? { available: true, value: 0.5 }
    : { available: false, value: 0, reason: tnStats.reason || DATA_STATE_LABELS.NOT_CONFIGURED };

  if (!statsComp.available) unavailableComponents.push(`Tennis stats (${statsComp.reason})`);
  if (!ctxRes.component.available) unavailableComponents.push('Research notes (None)');

  const marketComp: ScorecardComponent = {
    available: true,
    value: (pq + coherenceScore) / 2,
  };
  const score = blendComponents(PROVISIONAL_CRITERIA.scorecardWeights.tennis, {
    market: marketComp,
    context: ctxRes.component,
    stats: statsComp,
  });

  const onlyMarket = marketComp.available && !ctxRes.component.available && !statsComp.available;
  return {
    pick,
    sport: 'tennis',
    score,
    components: { market: marketComp, context: ctxRes.component, stats: statsComp },
    rulesFired: [],
    reasons,
    dataUsed: Array.from(new Set(dataUsed)),
    unavailableComponents,
    experimentalFlags,
    lowInfoLabel: onlyMarket ? 'Market-only, low information' : undefined,
    retirementNote: DATA_STATE_LABELS.RETIREMENT_NOTE,
    cautionFlags: ctxRes.cautionFlags,
  };
}

// ---------------- P8: Three Pick Strategies Runner ----------------

export interface RunStrategyOptions {
  strategy: StrategyId;
  evaluations: GameEvaluation[];
  count: number;
  oddsInstruction?: OddsInstruction;
  standingsByGameId?: Record<string, FdStandingsPayload>;
  estimatesByGameId?: Record<string, LegModelEstimate>;
  signalsByGameId?: Record<string, ValidatedResearchSignal[]>;
  signalSummariesByGameId?: Record<string, ValidatedSignalSummary>;
  guardrails?: PickGuardrails;
  statsProvider?: ExternalStatsProvider;
  excludeGameIds?: Set<string>;
  anchorCount?: number;
  anchorWindow?: [number, number];
}

export interface StrategyRunResult {
  strategy: StrategyId;
  picks: SelectedPick[];
  detailsByGameId: Record<string, EvaluatedPickDetail>;
  anchorGameIds?: string[];
  fillerGameIds?: string[];
  totalOdds: number;
  combinedImpliedProb: number | null;
  combinedModelProb: number | null;
  bonusNotice?: string;
  targetMessage?: string;
  droppedByGuardrails?: number;
  guardrailsBreakdown?: Record<string, number>;
}

export function runPickStrategy(opts: RunStrategyOptions): StrategyRunResult {
  const {
    strategy,
    evaluations,
    count,
    oddsInstruction = { kind: 'none' },
    standingsByGameId = {},
    estimatesByGameId = {},
    signalsByGameId = {},
    signalSummariesByGameId = {},
    guardrails,
    statsProvider = DEFAULT_UNCONFIGURED_STATS_PROVIDER,
    excludeGameIds = new Set(),
  } = opts;

  const allTennisGames = evaluations
    .map((e) => e.game)
    .filter((g) => (g.sport || 'football') === 'tennis');

  let droppedByGuardrails = 0;
  let guardrailsBreakdown: Record<string, number> = {};

  const eligibleEvalsRaw = evaluations.filter(
    (e) => e.eligiblePicks.length > 0 && !excludeGameIds.has(e.game.id)
  );

  // When guardrails are supplied, filter individual candidate picks cleanly before ranking/building
  const eligibleEvals = guardrails
    ? eligibleEvalsRaw
        .map((ev) => {
          const gRes = applyGuardrailsToPool(
            ev.eligiblePicks.map((pick) => ({
              pick,
              game: ev.game,
              signalSummary: signalSummariesByGameId[ev.game.id],
              modelEstimate: estimatesByGameId[ev.game.id],
            })),
            guardrails
          );
          droppedByGuardrails += gRes.droppedCount;
          for (const [k, v] of Object.entries(gRes.droppedByRule)) {
            guardrailsBreakdown[k] = (guardrailsBreakdown[k] || 0) + v;
          }
          return {
            ...ev,
            eligiblePicks: gRes.kept.map((k) => k.pick),
          };
        })
        .filter((ev) => ev.eligiblePicks.length > 0)
    : eligibleEvalsRaw;

  const detailsByGameId: Record<string, EvaluatedPickDetail> = {};
  const allCandidates: TargetingCandidate[] = [];

  for (const ev of eligibleEvals) {
    for (const pick of ev.eligiblePicks) {
      const det = evaluateCandidateScorecard(ev.game, pick, {
        standings: standingsByGameId[ev.game.id],
        allTennisGames,
        signals: signalsByGameId[ev.game.id],
        statsProvider,
      });
      allCandidates.push({
        pick,
        fitScore: det.score,
        criteriaCoverage: det.rulesFired.length + (det.components.context.available ? 1 : 0),
        gapPts: estimatesByGameId[ev.game.id]?.gapPts ?? null,
        leaguePriority: 10,
      });
      if (!detailsByGameId[ev.game.id] || det.score > detailsByGameId[ev.game.id].score) {
        detailsByGameId[ev.game.id] = det;
      }
    }
  }

  const desiredCount = Math.max(1, Math.min(50, count));

  // If odds instruction is active on Autonomous or Best Pick per Game, P7 takes over
  if (oddsInstruction.kind !== 'none' && strategy !== 'barbell') {
    let pool = allCandidates;
    if (strategy === 'best_per_game') {
      // One best candidate per game determined by rules/scorecard first
      const bestPerGameMap = new Map<string, TargetingCandidate>();
      for (const c of allCandidates) {
        const prev = bestPerGameMap.get(c.pick.gameId);
        if (!prev || c.fitScore > prev.fitScore) {
          bestPerGameMap.set(c.pick.gameId, c);
        }
      }
      pool = Array.from(bestPerGameMap.values());
    }
    const targetRes = selectTargetedPicks(pool, oddsInstruction, { excludeGameIds });
    const summary = summarizeBetslipEstimates(targetRes.picks, estimatesByGameId);
    return {
      strategy,
      picks: targetRes.picks,
      detailsByGameId,
      totalOdds: targetRes.totalOdds,
      combinedImpliedProb: summary.combinedImpliedProb,
      combinedModelProb: summary.combinedModelProb,
      targetMessage: targetRes.message || targetRes.widenedNotice,
      droppedByGuardrails,
      guardrailsBreakdown,
    };
  }

  // --- Strategy 2: Barbell ---
  if (strategy === 'barbell') {
    const N =
      oddsInstruction.kind === 'per_leg' || oddsInstruction.kind === 'range'
        ? Math.max(2, oddsInstruction.count)
        : desiredCount;
    const anchorCount = Math.max(
      PROVISIONAL_CRITERIA.barbell.minAnchors,
      opts.anchorCount ?? Math.ceil(N * PROVISIONAL_CRITERIA.barbell.defaultAnchorShare)
    );
    const [winMin, winMax] = opts.anchorWindow ?? PROVISIONAL_CRITERIA.barbell.defaultAnchorWindow;

    const anchorPool = allCandidates
      .filter((c) => c.pick.odd >= winMin && c.pick.odd <= winMax)
      .sort((a, b) => b.fitScore - a.fitScore);

    const anchors: SelectedPick[] = [];
    const usedGames = new Set<string>(excludeGameIds);
    for (const c of anchorPool) {
      if (anchors.length >= anchorCount) break;
      if (usedGames.has(c.pick.gameId)) continue;
      usedGames.add(c.pick.gameId);
      anchors.push(c.pick);
    }

    // Fillers: explicit Barbell exception — highest probability, odds >= bonusMinLegOdds (1.20) & <= fillerMaxOdds (1.60)
    const minFillerOdd = PROVISIONAL_CRITERIA.barbell.bonusMinLegOdds;
    const maxFillerOdd = PROVISIONAL_CRITERIA.barbell.fillerMaxOdds;

    const fillerCandidates = eligibleEvals
      .filter((ev) => !usedGames.has(ev.game.id))
      .flatMap((ev) =>
        ev.eligiblePicks
          .filter((p) => p.odd >= minFillerOdd && p.odd <= maxFillerOdd)
          .map((p) => {
            const imp = computeLegImpliedProb(p, ev.game) ?? 1 / p.odd;
            const mod = estimatesByGameId[ev.game.id]?.modelProb;
            const prob = mod != null ? (imp + mod) / 2 : imp;
            return { ev, pick: p, prob };
          })
      )
      .sort((a, b) => b.prob - a.prob);

    let fillers: SelectedPick[] = [];
    let targetMessage: string | undefined;

    if (oddsInstruction.kind === 'total') {
      const fillerTargetingPool: TargetingCandidate[] = fillerCandidates.map((fc) => ({
        pick: fc.pick,
        fitScore: fc.prob,
      }));
      const targetRes = selectTargetedPicks(fillerTargetingPool, oddsInstruction, {
        lockedAnchors: anchors,
        excludeGameIds,
      });
      const anchorSet = new Set(anchors.map((a) => a.gameId));
      fillers = targetRes.picks.filter((p) => !anchorSet.has(p.gameId));
      targetMessage = targetRes.message || targetRes.widenedNotice;
    } else {
      const fillersNeeded = Math.max(0, N - anchors.length);
      for (const fc of fillerCandidates) {
        if (fillers.length >= fillersNeeded) break;
        if (usedGames.has(fc.pick.gameId)) continue;
        usedGames.add(fc.pick.gameId);
        fillers.push(fc.pick);
      }
    }

    const picks = [...anchors, ...fillers];
    const totalOdds = Math.round(picks.reduce((acc, p) => acc * p.odd, 1) * 100) / 100;
    const summary = summarizeBetslipEstimates(picks, estimatesByGameId);

    return {
      strategy: 'barbell',
      picks,
      detailsByGameId,
      anchorGameIds: anchors.map((a) => a.gameId),
      fillerGameIds: fillers.map((f) => f.gameId),
      totalOdds,
      combinedImpliedProb: summary.combinedImpliedProb,
      combinedModelProb: summary.combinedModelProb,
      bonusNotice:
        'estimated, if the SportyBet bonus applies (bonus table and minimum odds not verified)',
      targetMessage,
      droppedByGuardrails,
      guardrailsBreakdown,
    };
  }

  // --- Strategy 3: Best Pick per game ---
  if (strategy === 'best_per_game') {
    const bestPerGame: { detail: EvaluatedPickDetail; pick: SelectedPick }[] = [];
    for (const ev of eligibleEvals) {
      let bestDet: EvaluatedPickDetail | null = null;
      for (const pick of ev.eligiblePicks) {
        const det = evaluateCandidateScorecard(ev.game, pick, {
          standings: standingsByGameId[ev.game.id],
          allTennisGames,
          signals: signalsByGameId[ev.game.id],
          statsProvider,
        });
        if (!bestDet || det.score > bestDet.score) {
          bestDet = det;
        }
      }
      if (bestDet) {
        detailsByGameId[ev.game.id] = bestDet;
        bestPerGame.push({ detail: bestDet, pick: bestDet.pick });
      }
    }

    bestPerGame.sort((a, b) => b.detail.score - a.detail.score);
    const picks = bestPerGame.slice(0, desiredCount).map((x) => x.pick);
    const totalOdds = Math.round(picks.reduce((acc, p) => acc * p.odd, 1) * 100) / 100;
    const summary = summarizeBetslipEstimates(picks, estimatesByGameId);
    return {
      strategy: 'best_per_game',
      picks,
      detailsByGameId,
      totalOdds,
      combinedImpliedProb: summary.combinedImpliedProb,
      combinedModelProb: summary.combinedModelProb,
      droppedByGuardrails,
      guardrailsBreakdown,
    };
  }

  // --- Strategy 1: Autonomous ---
  const bestAutonomousPerGame: { score: number; pick: SelectedPick }[] = [];
  for (const ev of eligibleEvals) {
    let bestPick = ev.bestPick || ev.eligiblePicks[0];
    let bestScore = -1;
    for (const pick of ev.eligiblePicks) {
      const det = evaluateCandidateScorecard(ev.game, pick, {
        standings: standingsByGameId[ev.game.id],
        allTennisGames,
        signals: signalsByGameId[ev.game.id],
        statsProvider,
      });
      // For football autonomous without instruction, preserve preference for safe banker odds near 1.15
      const safetyTie =
        (ev.game.sport || 'football') === 'football'
          ? 0.25 / (1 + Math.abs(pick.odd - 1.15) * 4)
          : 0;
      const combined = det.score + safetyTie;
      if (combined > bestScore) {
        bestScore = combined;
        bestPick = pick;
        detailsByGameId[ev.game.id] = det;
      }
    }
    if (bestPick) {
      bestAutonomousPerGame.push({ score: bestScore, pick: bestPick });
    }
  }

  bestAutonomousPerGame.sort((a, b) => b.score - a.score);
  const picks = bestAutonomousPerGame.slice(0, desiredCount).map((x) => x.pick);
  const totalOdds = Math.round(picks.reduce((acc, p) => acc * p.odd, 1) * 100) / 100;
  const summary = summarizeBetslipEstimates(picks, estimatesByGameId);

  return {
    strategy: 'autonomous',
    picks,
    detailsByGameId,
    totalOdds,
    combinedImpliedProb: summary.combinedImpliedProb,
    combinedModelProb: summary.combinedModelProb,
    droppedByGuardrails,
    guardrailsBreakdown,
  };
}
