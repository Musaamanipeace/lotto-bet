import { PROVISIONAL_CRITERIA } from './criteria';
import { SelectedPick } from '@/types';

export type OddsInstruction =
  | { kind: 'none' }
  | { kind: 'total'; targetTotal: number; count?: number }
  | { kind: 'per_leg'; targetOdd: number; count: number }
  | { kind: 'range'; minOdd: number; maxOdd: number; count: number };

export interface TargetingCandidate {
  pick: SelectedPick;
  /** Fit score in [0, 1] from strategy rules / scorecard (never implied probability) */
  fitScore: number;
  /** Count of active rules / criteria satisfied */
  criteriaCoverage?: number;
  /** Signed disparity market - model; negative means model > market */
  gapPts?: number | null;
  /** Lower number = higher league priority */
  leaguePriority?: number;
}

export interface TargetingResult {
  unchanged?: boolean;
  instruction: OddsInstruction;
  picks: SelectedPick[];
  totalOdds: number;
  reachable: boolean;
  widenedNotice?: string;
  message?: string;
}

/**
 * Parses natural-language odds target requests into a structured instruction.
 * Supports:
 * - Total accumulator target: "20 odds", "target 20", "build a 50x slip", "5 games 20 odds"
 * - Per-leg target: "a 2.0 game", "a 2 odds game", "3 games at 1.5", "around 1.5", "pick a 1.5"
 * - Odds range: "1.4 to 1.6", "between 1.4 and 1.6"
 */
export function parseOddsInstruction(input: string, defaultCount: number = 5): OddsInstruction {
  const text = (input || '').toLowerCase().trim();
  if (!text) return { kind: 'none' };

  const countMatch = text.match(/\b(\d{1,2})\s*(?:games?|legs?|picks?|matches?)\b/);
  const explicitCount = countMatch ? Math.max(1, Math.min(50, parseInt(countMatch[1], 10))) : undefined;

  // 1. Range: "between 1.4 and 1.6", "1.4 to 1.6", "1.40 - 1.60"
  const rangeMatch =
    text.match(/(?:between\s+)?(\d+(?:\.\d+)?)\s*(?:to|and|-)\s*(\d+(?:\.\d+)?)/i);
  if (rangeMatch) {
    const a = parseFloat(rangeMatch[1]);
    const b = parseFloat(rangeMatch[2]);
    if (Number.isFinite(a) && Number.isFinite(b) && a >= 1.01 && b >= a) {
      return {
        kind: 'range',
        minOdd: a,
        maxOdd: b,
        count: explicitCount ?? defaultCount,
      };
    }
  }

  // 2. Per-leg phrases: "a 2.0 game", "a 2 odds game", "3 games around 1.5", "pick a 1.5", "around 1.8"
  const perLegMatch =
    text.match(/\b(?:a|an|pick\s+a|around|approx(?:imately)?|about|at|@)\s*(\d+(?:\.\d+)?)\s*(?:odds?\s+game|odds?\s+pick|odd\b|odds\b|game|pick)?\b/i) ||
    text.match(/\b(\d+(?:\.\d+)?)\s*(?:odds?\s+game|per\s+leg|each)\b/i);

  if (perLegMatch) {
    const targetOdd = parseFloat(perLegMatch[1]);
    if (Number.isFinite(targetOdd) && targetOdd >= 1.05 && targetOdd <= 25) {
      const count = explicitCount ?? (/(\ba\b|\bpick a\b|\b1\s+game\b)/.test(text) ? 1 : defaultCount);
      return {
        kind: 'per_leg',
        targetOdd,
        count,
      };
    }
  }

  // 3. Total accumulator target: "20 odds", "target 20", "total 25x", "15x slip"
  const totalMatch =
    text.match(/\b(?:target(?:\s+total)?|total(?:\s+odds)?)\s*(?:of\s*)?(\d+(?:\.\d+)?)\s*x?\b/i) ||
    text.match(/\b(\d+(?:\.\d+)?)\s*(?:odds|x)\b/i);

  if (totalMatch) {
    const targetTotal = parseFloat(totalMatch[1]);
    if (Number.isFinite(targetTotal) && targetTotal >= 1.1) {
      // Single "1.5 odds" without "game" below 3.0 could still be per-leg if count was given as games
      if (explicitCount && targetTotal <= 3.0 && !text.includes('total')) {
        return {
          kind: 'per_leg',
          targetOdd: targetTotal,
          count: explicitCount,
        };
      }
      return {
        kind: 'total',
        targetTotal,
        count: explicitCount,
      };
    }
  }

  return { kind: 'none' };
}

function compareCandidatesNoImpliedBias(
  a: TargetingCandidate,
  b: TargetingCandidate,
  targetOdd?: number
): number {
  // Primary: strategy/scorecard fitScore
  const fitDiff = b.fitScore - a.fitScore;
  if (Math.abs(fitDiff) > 1e-4) return fitDiff;

  // Closeness to requested target price if applicable
  if (targetOdd !== undefined) {
    const distDiff = Math.abs(a.pick.odd - targetOdd) - Math.abs(b.pick.odd - targetOdd);
    if (Math.abs(distDiff) > 1e-4) return distDiff;
  }

  // Tie-break 1: criteria coverage
  const covDiff = (b.criteriaCoverage ?? 0) - (a.criteriaCoverage ?? 0);
  if (covDiff !== 0) return covDiff;

  // Tie-break 2: disparity gap (model above market = negative gapPts ranks first)
  const gapA = a.gapPts == null ? Infinity : a.gapPts;
  const gapB = b.gapPts == null ? Infinity : b.gapPts;
  if (gapA !== gapB) return gapA - gapB;

  // Tie-break 3: league priority
  return (a.leaguePriority ?? 99) - (b.leaguePriority ?? 99);
}

function productOdds(picks: SelectedPick[]): number {
  if (picks.length === 0) return 1;
  return Math.round(picks.reduce((acc, p) => acc * p.odd, 1) * 100) / 100;
}

function chooseLegCountForTarget(targetTotal: number, maxAvailableGames: number): number {
  const [minN, maxN] = PROVISIONAL_CRITERIA.targeting.defaultLegRange;
  const [prefLow, prefHigh] = PROVISIONAL_CRITERIA.targeting.preferredLegOdds;
  const prefMid = (prefLow + prefHigh) / 2;

  let bestN = Math.min(Math.max(1, minN), Math.max(1, maxAvailableGames));
  let bestScore = Infinity;

  const upper = Math.min(maxN, Math.max(1, maxAvailableGames));
  for (let n = 1; n <= upper; n++) {
    const geo = Math.pow(targetTotal, 1 / n);
    const inside = geo >= prefLow && geo <= prefHigh;
    const dist = Math.abs(geo - prefMid) + (inside ? 0 : 2) + (n < minN ? 0.5 : 0);
    if (dist < bestScore) {
      bestScore = dist;
      bestN = n;
    }
  }
  return bestN;
}

/**
 * Selects picks strictly matching an OddsInstruction across all sports.
 * Never ranks by implied probability.
 */
export function selectTargetedPicks(
  candidates: TargetingCandidate[],
  instruction: OddsInstruction,
  options: {
    lockedAnchors?: SelectedPick[];
    excludeGameIds?: Set<string>;
  } = {}
): TargetingResult {
  if (instruction.kind === 'none') {
    return {
      unchanged: true,
      instruction,
      picks: [],
      totalOdds: 1,
      reachable: true,
    };
  }

  const excluded = new Set(options.excludeGameIds || []);
  for (const anchor of options.lockedAnchors || []) {
    excluded.add(anchor.gameId);
  }
  const usable = candidates.filter((c) => c.pick.odd >= 1.01 && !excluded.has(c.pick.gameId));

  if (usable.length === 0) {
    const locked = options.lockedAnchors || [];
    return {
      instruction,
      picks: locked,
      totalOdds: productOdds(locked),
      reachable: false,
      message: 'No eligible picks available to reach target odds.',
    };
  }

  // --- Per-leg or Range ---
  if (instruction.kind === 'per_leg' || instruction.kind === 'range') {
    const targetMid =
      instruction.kind === 'per_leg'
        ? instruction.targetOdd
        : (instruction.minOdd + instruction.maxOdd) / 2;
    const steps = PROVISIONAL_CRITERIA.targeting.legToleranceSteps;
    const desiredCount = Math.max(1, Math.min(50, instruction.count));

    let chosenPool: TargetingCandidate[] = [];
    let usedStep: number | null = null;

    if (instruction.kind === 'range') {
      const exactMatches = usable.filter(
        (c) => c.pick.odd >= instruction.minOdd && c.pick.odd <= instruction.maxOdd
      );
      if (exactMatches.length > 0) {
        chosenPool = exactMatches;
        usedStep = 0;
      }
    }

    if (chosenPool.length === 0) {
      for (const tol of steps) {
        const low =
          instruction.kind === 'range'
            ? instruction.minOdd * (1 - tol)
            : instruction.targetOdd * (1 - tol);
        const high =
          instruction.kind === 'range'
            ? instruction.maxOdd * (1 + tol)
            : instruction.targetOdd * (1 + tol);
        const inWindow = usable.filter((c) => c.pick.odd >= low && c.pick.odd <= high);
        if (inWindow.length > 0) {
          chosenPool = inWindow;
          usedStep = tol;
          break;
        }
      }
    }

    let widenedNotice: string | undefined;
    if (chosenPool.length === 0) {
      // Fall back to closest available price across the pool
      chosenPool = [...usable].sort(
        (a, b) => Math.abs(a.pick.odd - targetMid) - Math.abs(b.pick.odd - targetMid)
      );
      widenedNotice = `Nothing within ${targetMid.toFixed(2)} +/- 30%; showing ${chosenPool[0].pick.odd.toFixed(2)}.`;
    } else {
      chosenPool.sort((a, b) => compareCandidatesNoImpliedBias(a, b, targetMid));
      if (usedStep && usedStep > steps[0]) {
        widenedNotice = `Nothing within ${targetMid.toFixed(2)} +/- ${Math.round(steps[0] * 100)}%; showing ${chosenPool[0].pick.odd.toFixed(2)}.`;
      }
    }

    const picked: SelectedPick[] = [];
    const seenGames = new Set<string>();
    for (const c of chosenPool) {
      if (picked.length >= desiredCount) break;
      if (seenGames.has(c.pick.gameId)) continue;
      seenGames.add(c.pick.gameId);
      picked.push(c.pick);
    }

    return {
      instruction,
      picks: picked,
      totalOdds: productOdds(picked),
      reachable: picked.length > 0 && usedStep !== null,
      widenedNotice,
      message: widenedNotice,
    };
  }

  // --- Total accumulator target ---
  const targetT = instruction.targetTotal;
  const tol = PROVISIONAL_CRITERIA.targeting.totalTolerance;
  const locked = options.lockedAnchors || [];
  const anchorProduct = locked.reduce((acc, p) => acc * p.odd, 1);

  // Deduplicate to top candidate per game (or top 2 diverse odd options per game) for search diversity
  const byGame = new Map<string, TargetingCandidate[]>();
  for (const c of usable) {
    const arr = byGame.get(c.pick.gameId) || [];
    arr.push(c);
    byGame.set(c.pick.gameId, arr);
  }
  const uniqueGameCount = byGame.size;

  const targetTotalN = instruction.count
    ? Math.max(locked.length + 1, Math.min(PROVISIONAL_CRITERIA.targeting.maxLegsCap, instruction.count))
    : Math.max(
        locked.length + 1,
        Math.min(
          PROVISIONAL_CRITERIA.targeting.defaultLegRange[1],
          chooseLegCountForTarget(targetT, locked.length + uniqueGameCount)
        )
      );
  const additionalNeeded = Math.max(1, targetTotalN - locked.length);

  // Rank distinct candidates globally without implied probability bias
  const orderedCandidates = [...usable].sort((a, b) => compareCandidatesNoImpliedBias(a, b));
  const searchPool = orderedCandidates.slice(0, 120);

  const idealPerLeg = Math.pow(Math.max(1.01, targetT / anchorProduct), 1 / additionalNeeded);

  interface BeamNode {
    picks: TargetingCandidate[];
    usedGames: Set<string>;
    prod: number;
    fitSum: number;
    score: number;
  }

  const evalNodeScore = (prod: number, legCount: number, fitSum: number): number => {
    const relErr = Math.abs(prod - targetT) / targetT;
    const avgFit = legCount > 0 ? fitSum / legCount : 0;
    return relErr * 10 - avgFit * 0.25;
  };

  let beam: BeamNode[] = [
    {
      picks: [],
      usedGames: new Set(),
      prod: anchorProduct,
      fitSum: 0,
      score: evalNodeScore(anchorProduct, 0, 0),
    },
  ];

  const BEAM_WIDTH = 40;
  const maxSteps = Math.min(additionalNeeded, uniqueGameCount);

  for (let step = 0; step < maxSteps; step++) {
    const remainingSteps = maxSteps - step - 1;
    const nextBeam: BeamNode[] = [];

    for (const node of beam) {
      const neededAvgRemaining =
        remainingSteps > 0 ? Math.pow(Math.max(1.01, targetT / node.prod), 1 / (remainingSteps + 1)) : targetT / node.prod;

      // Consider top 18 candidates sorted by closeness to neededAvgRemaining blended with fit
      const rankedNext = searchPool
        .filter((c) => !node.usedGames.has(c.pick.gameId))
        .sort((a, b) => {
          const da = Math.abs(Math.log(a.pick.odd) - Math.log(neededAvgRemaining)) - a.fitScore * 0.15;
          const db = Math.abs(Math.log(b.pick.odd) - Math.log(neededAvgRemaining)) - b.fitScore * 0.15;
          return da - db;
        })
        .slice(0, 18);

      for (const cand of rankedNext) {
        const newProd = node.prod * cand.pick.odd;
        if (newProd > targetT * 1.45 && cand.pick.odd > idealPerLeg * 1.5) continue;
        const nextGames = new Set(node.usedGames);
        nextGames.add(cand.pick.gameId);
        const nextPicks = [...node.picks, cand];
        const nextFitSum = node.fitSum + cand.fitScore;
        nextBeam.push({
          picks: nextPicks,
          usedGames: nextGames,
          prod: newProd,
          fitSum: nextFitSum,
          score: evalNodeScore(newProd, nextPicks.length, nextFitSum),
        });
      }
    }

    if (nextBeam.length === 0) break;
    nextBeam.sort((a, b) => a.score - b.score);
    beam = nextBeam.slice(0, BEAM_WIDTH);
  }

  let bestNode = beam[0];

  // One-leg swap pass to tighten accuracy within +/- 5%
  if (bestNode && bestNode.picks.length > 0) {
    let bestErr = Math.abs(bestNode.prod - targetT) / targetT;
    let improved = [...bestNode.picks];
    let improvedProd = bestNode.prod;

    for (let i = 0; i < improved.length; i++) {
      const baseProd = improvedProd / improved[i].pick.odd;
      const usedOther = new Set(improved.filter((_, idx) => idx !== i).map((c) => c.pick.gameId));
      for (const cand of searchPool) {
        if (usedOther.has(cand.pick.gameId)) continue;
        const testProd = baseProd * cand.pick.odd;
        const err = Math.abs(testProd - targetT) / targetT;
        if (err < bestErr - 1e-4) {
          bestErr = err;
          improved[i] = cand;
          improvedProd = testProd;
        }
      }
    }

    bestNode = {
      ...bestNode,
      picks: improved,
      prod: improvedProd,
    };
  }

  let finalPicks = [...locked, ...bestNode.picks.map((c) => c.pick)];
  let finalTotal = productOdds(finalPicks);
  let withinTol = Math.abs(finalTotal - targetT) / targetT <= tol;

  // If still short and user didn't freeze leg count, try adding extra legs up to maxAllowed (defaultLegRange[1] = 12)
  if (!withinTol && !instruction.count) {
    const maxExtraLegs = Math.min(PROVISIONAL_CRITERIA.targeting.defaultLegRange[1], locked.length + uniqueGameCount);
    const usedIds = new Set(finalPicks.map((p) => p.gameId));

    if (finalTotal < targetT * (1 - tol)) {
      const highOddsPool = [...searchPool]
        .filter((c) => !usedIds.has(c.pick.gameId))
        .sort((a, b) => b.pick.odd - a.pick.odd || compareCandidatesNoImpliedBias(a, b));

      for (const cand of highOddsPool) {
        if (finalPicks.length >= maxExtraLegs) break;
        if (usedIds.has(cand.pick.gameId)) continue;
        finalPicks.push(cand.pick);
        usedIds.add(cand.pick.gameId);
        finalTotal = productOdds(finalPicks);
        if (Math.abs(finalTotal - targetT) / targetT <= tol) {
          withinTol = true;
          break;
        }
        if (finalTotal > targetT * (1 + tol)) {
          break;
        }
      }
    }
  }

  finalTotal = productOdds(finalPicks);
  withinTol = Math.abs(finalTotal - targetT) / targetT <= tol;

  return {
    instruction,
    picks: finalPicks,
    totalOdds: finalTotal,
    reachable: withinTol,
    message: withinTol
      ? undefined
      : `Best reachable total is ${finalTotal} using ${finalPicks.length} legs.`,
  };
}
