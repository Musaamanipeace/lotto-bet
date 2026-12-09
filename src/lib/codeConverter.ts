import { BookieId, SelectedPick, BookingCodeResponse } from '@/types';
import {
  BOOKIE_CONFIGS,
  SPORTYBET_SHARE_URL,
  SPORTYBET_DEEP_LINK_BASE,
  getCompanyBonusPercentage,
} from './constants';
import { calculateAccumulatorOdds, normalizeTeamName } from './filterEngine';

export function findBookingCodeCompatibilityIssues(selections: SelectedPick[]): SelectedPick[] {
  return selections.filter((s) => s.sport === 'tennis' || s.sport === 'basketball');
}

interface SportyBetShareSelection {
  eventId: string;
  marketId: string;
  outcomeId: string;
  specifier: string | null;
}

interface SportyBetShareResponse {
  bizCode?: number;
  data?: {
    shareCode?: string;
    shareURL?: string;
    [key: string]: unknown;
  };
  message?: string;
  [key: string]: unknown;
}

const REQUEST_TIMEOUT_MS = 12_000;

/**
 * Computes Levenshtein Distance for fuzzy team matching
 */
export function levenshteinDistance(s1: string, s2: string): number {
  const m = s1.length;
  const n = s2.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));

  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (s1[i - 1] === s2[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1];
      } else {
        dp[i][j] = Math.min(
          dp[i - 1][j] + 1,     // deletion
          dp[i][j - 1] + 1,     // insertion
          dp[i - 1][j - 1] + 1  // substitution
        );
      }
    }
  }

  return dp[m][n];
}

/**
 * Calculates string similarity score between 0.0 and 1.0
 */
export function teamSimilarity(name1: string, name2: string): number {
  const clean1 = normalizeTeamName(name1).replace(/\b(fc|cf|afc|sc|ac|club|united|city|town)\b/g, '').trim();
  const clean2 = normalizeTeamName(name2).replace(/\b(fc|cf|afc|sc|ac|club|united|city|town)\b/g, '').trim();
  if (clean1 === clean2) return 1.0;
  if (!clean1 || !clean2) return 0.0;
  if (clean1.includes(clean2) || clean2.includes(clean1)) return 0.88;

  const maxLen = Math.max(clean1.length, clean2.length);
  const dist = levenshteinDistance(clean1, clean2);
  return Math.max(0, 1 - dist / maxLen);
}

function emptyErrorResponse(
  bookie: BookieId,
  selections: SelectedPick[],
  error: string
): BookingCodeResponse {
  const bookieConfig = BOOKIE_CONFIGS[bookie] || BOOKIE_CONFIGS['sportybet:ke'];
  const totalOdds = calculateAccumulatorOdds(selections);
  const now = new Date();
  return {
    success: false,
    bookingCode: '',
    destinationBookie: bookie,
    bookieName: bookieConfig.name,
    matchCount: selections.length,
    totalOdds,
    generatedAt: now.toISOString(),
    expiresAt: now.toISOString(),
    directUrl: bookieConfig.bookingUrl,
    selections,
    error,
  };
}

/**
 * Validates selections for SportyBet share API
 */
function buildSportyBetPayload(selections: SelectedPick[]): {
  payload: SportyBetShareSelection[] | null;
  error?: string;
} {
  const missing: string[] = [];
  const payload: SportyBetShareSelection[] = [];

  for (const s of selections) {
    const eventId = s.eventId || s.gameId;
    const marketId = s.marketId;
    const outcomeId = s.outcomeId;

    if (!eventId || eventId.startsWith('sr:match:fallback')) {
      missing.push(`${s.homeTeam} vs ${s.awayTeam} (missing eventId)`);
      continue;
    }
    if (!marketId || !outcomeId) {
      missing.push(
        `${s.homeTeam} vs ${s.awayTeam} [${s.marketName} ${s.pick}] (missing marketId/outcomeId)`
      );
      continue;
    }

    payload.push({
      eventId,
      marketId,
      outcomeId,
      specifier: s.specifier ?? null,
    });
  }

  if (missing.length > 0) {
    return {
      payload: null,
      error: `Cannot build booking code — incomplete market IDs for: ${missing.slice(0, 4).join('; ')}${missing.length > 4 ? ` (+${missing.length - 4} more)` : ''}`,
    };
  }

  if (payload.length === 0) {
    return { payload: null, error: 'No valid selections to book.' };
  }

  return { payload };
}

/**
 * Step 1: Decode Source Booking Code
 * Loads and extracts fixtures from source bookmaker booking codes.
 */
export async function decodeSourceBookingCode(
  sourceBookie: BookieId,
  bookingCode: string
): Promise<{ success: boolean; selections?: SelectedPick[]; error?: string }> {
  const trimmed = bookingCode.trim();
  if (!trimmed) {
    return { success: false, error: 'Booking code cannot be empty.' };
  }

  if (sourceBookie === 'sportybet:ke') {
    try {
      const url = `https://www.sportybet.com/api/ke/orders/share/${encodeURIComponent(trimmed)}`;
      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'Current-Country': 'KE',
          Referer: 'https://www.sportybet.com/ke/',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (!res.ok) {
        return {
          success: false,
          error: `SportyBet retrieve endpoint returned HTTP ${res.status} for code "${trimmed}".`,
        };
      }

      const data = await res.json();
      if (data.bizCode !== 10000 || !data.data?.outcomes) {
        return {
          success: false,
          error: data.message || `No valid selections found for SportyBet code ${trimmed}.`,
        };
      }

      const rawOutcomes = data.data.outcomes as {
        eventId?: string;
        marketId?: string;
        outcomeId?: string;
        homeTeam?: string;
        awayTeam?: string;
        odds?: number | string;
        desc?: string;
      }[];

      const selections: SelectedPick[] = rawOutcomes.map((o, idx) => ({
        gameId: o.eventId || `game-${idx}`,
        eventId: o.eventId,
        homeTeam: o.homeTeam || 'Home Team',
        awayTeam: o.awayTeam || 'Away Team',
        league: 'Soccer',
        kickoffTime: new Date().toISOString(),
        marketName: 'Match Selection',
        pick: o.desc || '1',
        odd: typeof o.odds === 'number' ? o.odds : parseFloat(String(o.odds || '1.20')),
        marketId: o.marketId,
        outcomeId: o.outcomeId,
        bookie: 'sportybet:ke',
      }));

      return { success: true, selections };
    } catch (err) {
      return {
        success: false,
        error: `Could not decode SportyBet code: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  return {
    success: false,
    error: `Unsupported source bookmaker: ${String(sourceBookie)}. Only SportyBet is supported.`,
  };
}

/**
 * Post to SportyBet Share API
 */
async function postSportyBetShare(
  body: object
): Promise<{ ok: true; data: SportyBetShareResponse } | { ok: false; error: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(SPORTYBET_SHARE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'Current-Country': 'KE',
        Origin: 'https://www.sportybet.com',
        Referer: 'https://www.sportybet.com/ke/',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
      cache: 'no-store',
    });

    const text = await res.text();
    let data: SportyBetShareResponse;
    try {
      data = JSON.parse(text) as SportyBetShareResponse;
    } catch {
      return {
        ok: false,
        error: `SportyBet returned non-JSON (HTTP ${res.status}). The share endpoint may be geoblocked or rate-limited.`,
      };
    }

    return { ok: true, data };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        ok: false,
        error: `SportyBet share API timed out after ${REQUEST_TIMEOUT_MS / 1000}s.`,
      };
    }
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `Could not reach SportyBet share API: ${msg}` };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * SportyBet Booking Code Generation Pipeline
 */
export async function convertSelectionsToBookingCode(
  bookie: BookieId,
  selections: SelectedPick[]
): Promise<BookingCodeResponse> {
  if (!Array.isArray(selections) || selections.length === 0) {
    return emptyErrorResponse(bookie, selections, 'Please select at least one match.');
  }

  const unsupported = findBookingCodeCompatibilityIssues(selections);
  if (unsupported.length > 0) {
    return emptyErrorResponse(
      bookie,
      selections,
      'Booking codes are not supported for these markets yet'
    );
  }

  const bookieConfig = BOOKIE_CONFIGS[bookie] || BOOKIE_CONFIGS['sportybet:ke'];
  const totalOdds = calculateAccumulatorOdds(selections);
  const now = new Date();
  const expires = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const bonusPct = getCompanyBonusPercentage(bookie, selections.length);

  if (bookie === 'sportybet:ke') {
    const { payload, error: buildError } = buildSportyBetPayload(selections);
    if (!payload) {
      return emptyErrorResponse(bookie, selections, buildError || 'Invalid selections.');
    }

    const bodyVariants: object[] = [{ selections: payload }, { outcomes: payload }];
    let lastError = 'SportyBet share API did not return a booking code.';

    for (const body of bodyVariants) {
      const result = await postSportyBetShare(body);
      if (!result.ok) {
        lastError = result.error;
        continue;
      }

      const data = result.data;
      if (data.bizCode === 10000 && data.data?.shareCode) {
        const code = data.data.shareCode;
        const deepLink = data.data.shareURL || `${SPORTYBET_DEEP_LINK_BASE}${code}`;

        return {
          success: true,
          bookingCode: code,
          destinationBookie: bookie,
          bookieName: bookieConfig.name,
          matchCount: selections.length,
          totalOdds,
          generatedAt: now.toISOString(),
          expiresAt: expires.toISOString(),
          directUrl: bookieConfig.bookingUrl,
          deepLink,
          selections,
          bonusPercentage: bonusPct > 0 ? bonusPct : undefined,
        };
      }

      lastError =
        (typeof data.message === 'string' && data.message) ||
        (data.bizCode !== undefined
          ? `SportyBet rejected the slip (bizCode ${data.bizCode}). Markets may have closed or IDs are invalid.`
          : 'SportyBet share API did not return a booking code.');
    }

    return emptyErrorResponse(bookie, selections, lastError);
  }

  return emptyErrorResponse(bookie, selections, 'Unsupported destination bookmaker. Only SportyBet is supported.');
}
