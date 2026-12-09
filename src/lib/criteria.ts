/**
 * Provisional quantitative thresholds and strategy constants.
 * Calibration against historical Football-Data CSVs has not been run yet;
 * labels and defaults here are marked provisional per architecture rules.
 */

export const PROVISIONAL_CRITERIA = {
  disparity: {
    /** Between 15% and 85%, flag on percentage-point difference |market - model| */
    midRangeMin: 0.15,
    midRangeMax: 0.85,
    midNoticePts: 5,
    midStrongPts: 10,
    /** Outside [15%, 85%], compare chance of losing (1 - p) ratio */
    tailNoticeLossRatio: 1.5,
    tailStrongLossRatio: 2.0,
  },
  poisson: {
    /** Shrinkage weight k toward 1.0 in s_adj = (n * s + k) / (n + k) */
    shrinkageK: 6,
    /** Minimum matches required in HOME and AWAY standings tables */
    minGamesPerTable: 5,
    /** Scoreline summation horizon 0..10 goals per side */
    maxGoals: 10,
    /** Minimum team similarity score to match SportyBet team to Football-Data team */
    teamMatchThreshold: 0.65,
  },
  targeting: {
    legToleranceSteps: [0.08, 0.15, 0.30] as readonly number[],
    totalTolerance: 0.05,
    defaultLegRange: [2, 12] as readonly [number, number],
    preferredLegOdds: [1.4, 2.2] as readonly [number, number],
    maxLegsCap: 50,
  },
  barbell: {
    defaultAnchorShare: 1 / 3,
    minAnchors: 1,
    defaultAnchorWindow: [1.8, 3.5] as readonly [number, number],
    /** Provisional SportyBet bonus assumptions (real bonus table not verified) */
    bonusMinLegOdds: 1.20,
    fillerMaxOdds: 1.60,
    bonusTableVerified: false,
  },
  scorecardWeights: {
    football: { market: 0.35, context: 0.35, stats: 0.30 },
    basketball: { market: 0.55, context: 0.45, stats: 0.0 },
    tennis: { market: 0.55, context: 0.45, stats: 0.0 },
  },
  footballRules: {
    mustWinMaxGapPts: 6,
    mustWinMaxGamesLeft: 8,
    highGoalRatio: 1.15,
    veryHighGoalRatio: 1.35,
    strongHomeMinWinRate: 0.55,
    topSideMaxRank: 5,
    midTableMinRank: 9,
    midTableMaxRank: 12,
    midTableSafeGapPts: 8,
    lowGoalRatio: 0.82,
  },
} as const;

export type DisparityFlag = 'Check' | 'Check!' | null;

/**
 * Computes signed disparity: market probability - model probability (in percentage points).
 * Minus = market below model; Plus = market above model.
 */
export function computeDisparityGapPts(marketProb: number, modelProb: number): number {
  return Math.round((marketProb - modelProb) * 1000) / 10;
}

/**
 * Evaluates provisional Check / Check! flag on market vs model probability.
 * Inside [15%, 85%]: +/- 5 pts -> Check, +/- 10 pts -> Check!.
 * Outside [15%, 85%]: ratio of chance of losing (1 - p) >= 1.5 -> Check, >= 2.0 -> Check!.
 */
export function evaluateDisparityFlag(marketProb: number, modelProb: number): DisparityFlag {
  const { midRangeMin, midRangeMax, midNoticePts, midStrongPts, tailNoticeLossRatio, tailStrongLossRatio } =
    PROVISIONAL_CRITERIA.disparity;

  const inMidBand =
    marketProb >= midRangeMin &&
    marketProb <= midRangeMax &&
    modelProb >= midRangeMin &&
    modelProb <= midRangeMax;

  if (inMidBand) {
    const absGapPts = Math.round(Math.abs(marketProb - modelProb) * 1000) / 10;
    if (absGapPts >= midStrongPts) return 'Check!';
    if (absGapPts >= midNoticePts) return 'Check';
    return null;
  }

  const lossMarket = Math.max(0.0001, 1 - marketProb);
  const lossModel = Math.max(0.0001, 1 - modelProb);
  const ratio = Math.round(Math.max(lossMarket / lossModel, lossModel / lossMarket) * 1000) / 1000;
  if (ratio >= tailStrongLossRatio) return 'Check!';
  if (ratio >= tailNoticeLossRatio) return 'Check';
  return null;
}
