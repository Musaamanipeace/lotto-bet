import { PROVISIONAL_CRITERIA, DisparityFlag, computeDisparityGapPts, evaluateDisparityFlag } from './criteria';
import { DATA_STATE_LABELS, DataStateReason } from './data-state';
import { SelectedPick, Sport, StandardGame } from '@/types';

export interface FdStandingRow {
  position: number;
  team: {
    id: number;
    name: string;
    shortName?: string;
    tla?: string;
  };
  playedGames: number;
  won: number;
  draw: number;
  lost: number;
  points: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference?: number;
  form?: string | null;
}

export interface FdStandingsPayload {
  competition: {
    id?: number;
    code: string;
    name: string;
  };
  season?: {
    id?: number;
    currentMatchday?: number;
  };
  total: FdStandingRow[];
  home: FdStandingRow[];
  away: FdStandingRow[];
  fetchedAt: string;
}

export interface FdCacheAdapter {
  label: string;
  get(key: string): Promise<{ payload: unknown; expired: boolean } | null>;
  set(key: string, payload: unknown, ttlSeconds: number): Promise<void>;
}

export function createMemoryFdCache(
  backingMap: Map<string, { payload: unknown; expiresAtMs: number }> = new Map()
): FdCacheAdapter {
  return {
    label: 'memory',
    async get(key: string) {
      const entry = backingMap.get(key);
      if (!entry) return null;
      return {
        payload: entry.payload,
        expired: Date.now() > entry.expiresAtMs,
      };
    },
    async set(key: string, payload: unknown, ttlSeconds: number) {
      backingMap.set(key, {
        payload,
        expiresAtMs: Date.now() + ttlSeconds * 1000,
      });
    },
  };
}

const DEFAULT_MEMORY_FD_CACHE = createMemoryFdCache();

/**
 * The 9 free football-data.org competitions.
 */
export const FREE_FD_COMPETITIONS = [
  { code: 'PL', name: 'Premier League', country: 'England' },
  { code: 'ELC', name: 'Championship', country: 'England' },
  { code: 'PD', name: 'Primera Division', country: 'Spain' },
  { code: 'BL1', name: 'Bundesliga', country: 'Germany' },
  { code: 'SA', name: 'Serie A', country: 'Italy' },
  { code: 'FL1', name: 'Ligue 1', country: 'France' },
  { code: 'DED', name: 'Eredivisie', country: 'Netherlands' },
  { code: 'PPL', name: 'Primeira Liga', country: 'Portugal' },
  { code: 'CL', name: 'UEFA Champions League', country: 'Europe' },
] as const;

export type FreeCompetitionCode = (typeof FREE_FD_COMPETITIONS)[number]['code'];

function cleanLeagueText(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strict mapping of league names to one of the 9 free football-data.org competitions.
 * Never confuses Kenyan/Ghana/Women's Premier League with England Premier League.
 */
export function mapLeagueToCompetitionCode(
  leagueName: string,
  country?: string
): FreeCompetitionCode | null {
  const raw = cleanLeagueText(leagueName);
  const c = cleanLeagueText(country || '');
  const combined = c ? `${c} ${raw}` : raw;

  if (!raw) return null;

  // Exclude youth, women, reserves, regional/other countries explicitly
  if (/\b(women|feminina|feminin|frauen|u19|u20|u21|u23|reserves|youth|2|b|c)\b/.test(raw)) {
    // Allow "2" only if not Bundesliga 2 etc. (we exclude Bundesliga 2, LaLiga 2, Ligue 2, Serie B)
    if (!raw.includes('premier league')) {
      return null;
    }
    if (/\b(women|u21|u23|2|cup|ghana|kenya|kazakhstan|belarus|russia|egypt|thailand|taiwan)\b/.test(combined)) {
      return null;
    }
  }

  // CL: UEFA Champions League
  if (
    raw === 'champions league' ||
    raw === 'uefa champions league' ||
    combined.includes('uefa champions league')
  ) {
    if (!/\b(caf|afc|concacaf|ofc|asian|women)\b/.test(combined)) {
      return 'CL';
    }
    return null;
  }

  // PL: England Premier League
  if (raw === 'england premier league' || raw === 'english premier league' || (raw === 'premier league' && (!c || c === 'england'))) {
    if (!/\b(kenya|fkf|ghana|nigeria|egypt|uganda|tanzania|scotland|wales|russia|ukraine|belarus|canada|armenia|israel)\b/.test(combined)) {
      return 'PL';
    }
  }

  // ELC: England Championship
  if (
    raw === 'england championship' ||
    raw === 'efl championship' ||
    (raw === 'championship' && (!c || c === 'england'))
  ) {
    if (!/\b(scotland|scottish|northern ireland|usl)\b/.test(combined)) {
      return 'ELC';
    }
  }

  // PD: Spain LaLiga / Primera Division
  if (
    raw === 'laliga' ||
    raw === 'la liga' ||
    raw === 'spain laliga' ||
    raw === 'spain la liga' ||
    raw === 'primera division' ||
    raw === 'spain primera division'
  ) {
    if (!/\b(2|hypermotion|women|argentina|chile|uruguay|costa rica|peru)\b/.test(combined)) {
      return 'PD';
    }
  }

  // BL1: Germany Bundesliga
  if (raw === 'bundesliga' || raw === 'germany bundesliga' || raw === '1 bundesliga') {
    if (!/\b(austria|austrian|2|women|frauen)\b/.test(combined)) {
      return 'BL1';
    }
  }

  // SA: Italy Serie A
  if (raw === 'serie a' || raw === 'italy serie a') {
    if (!/\b(brazil|brasileirao|ecuador|femminile|women)\b/.test(combined)) {
      return 'SA';
    }
  }

  // FL1: France Ligue 1
  if (raw === 'ligue 1' || raw === 'france ligue 1') {
    if (!/\b(algeria|tunisia|ivory coast|morocco|senegal|women)\b/.test(combined)) {
      return 'FL1';
    }
  }

  // DED: Netherlands Eredivisie
  if (raw === 'eredivisie' || raw === 'netherlands eredivisie') {
    if (!/\b(vrouwen|women)\b/.test(combined)) {
      return 'DED';
    }
  }

  // PPL: Portugal Primeira Liga / Liga Portugal
  if (
    raw === 'primeira liga' ||
    raw === 'portugal primeira liga' ||
    raw === 'liga portugal' ||
    raw === 'portugal liga portugal'
  ) {
    if (!/\b(2|sabseg|women)\b/.test(combined)) {
      return 'PPL';
    }
  }

  return null;
}

function normalizeClubTokens(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(fc|cf|afc|sc|ac|sv|fsv|vfb|as|ss|us|rc|cd|ud|rcd|sd)\b/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function diceCoefficient(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;

  const bigramsA = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) || 0) + 1);
  }
  let intersection = 0;
  let totalB = b.length - 1;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const cnt = bigramsA.get(bg) || 0;
    if (cnt > 0) {
      intersection++;
      bigramsA.set(bg, cnt - 1);
    }
  }
  return (2 * intersection) / (a.length - 1 + totalB);
}

/**
 * Symmetric string similarity in [0, 1] after safe football club affix normalization.
 */
export function teamSimilarity(a: string, b: string): number {
  const na = normalizeClubTokens(a);
  const nb = normalizeClubTokens(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;

  const tokensA = new Set(na.split(' ').filter(Boolean));
  const tokensB = new Set(nb.split(' ').filter(Boolean));
  let inter = 0;
  for (const t of Array.from(tokensA)) {
    if (tokensB.has(t)) inter++;
  }
  const tokenJaccard = inter / Math.max(1, tokensA.size + tokensB.size - inter);
  const charDice = diceCoefficient(na.replace(/\s+/g, ''), nb.replace(/\s+/g, ''));

  return Math.max(tokenJaccard, charDice);
}

export function findStandingRow(
  table: FdStandingRow[],
  teamName: string,
  threshold: number = PROVISIONAL_CRITERIA.poisson.teamMatchThreshold
): { row: FdStandingRow | null; bestCandidate?: string; bestScore: number } {
  let bestRow: FdStandingRow | null = null;
  let bestScore = 0;
  let bestCandidate: string | undefined;

  for (const row of table) {
    const candidates = [row.team.name, row.team.shortName || ''].filter(Boolean);
    for (const cand of candidates) {
      const s = teamSimilarity(cand, teamName);
      if (s > bestScore) {
        bestScore = s;
        bestCandidate = row.team.name;
        bestRow = row;
      }
    }
  }

  if (bestScore >= threshold && bestRow) {
    return { row: bestRow, bestCandidate, bestScore };
  }
  return { row: null, bestCandidate, bestScore };
}

function poissonPmf(k: number, lambda: number): number {
  let num = Math.exp(-lambda);
  for (let i = 1; i <= k; i++) {
    num *= lambda / i;
  }
  return num;
}

export interface PoissonProbabilities {
  lambdaHome: number;
  lambdaAway: number;
  homePlayed: number;
  awayPlayed: number;
  leagueHomeAvgGoals: number;
  leagueAwayAvgGoals: number;
  homeAttackAdj: number;
  homeDefenseAdj: number;
  awayAttackAdj: number;
  awayDefenseAdj: number;
  homeWin: number;
  draw: number;
  awayWin: number;
  dc1X: number;
  dc12: number;
  dcX2: number;
  bttsYes: number;
  bttsNo: number;
  over: Record<string, number>;
  under: Record<string, number>;
}

/**
 * Double Chance probability decomposition reusing the same sub-selection semantics as FilterStateV2.
 */
export function doubleChanceSubOf(
  subKey: '1X' | '12' | 'X2',
  probs: { homeWin: number; draw: number; awayWin: number }
): number {
  if (subKey === '1X') return probs.homeWin + probs.draw;
  if (subKey === '12') return probs.homeWin + probs.awayWin;
  return probs.draw + probs.awayWin;
}

/**
 * Pure Poisson expectation + 0..10 independent scoreline matrix builder.
 */
export function computePoissonFromStandings(
  standings: FdStandingsPayload,
  homeTeamName: string,
  awayTeamName: string
):
  | { ok: true; probs: PoissonProbabilities; homeRow: FdStandingRow; awayRow: FdStandingRow }
  | { ok: false; reason: DataStateReason } {
  const { shrinkageK, minGamesPerTable, maxGoals, teamMatchThreshold } = PROVISIONAL_CRITERIA.poisson;

  const homeMatch = findStandingRow(standings.home, homeTeamName, teamMatchThreshold);
  const awayMatch = findStandingRow(standings.away, awayTeamName, teamMatchThreshold);

  if (!homeMatch.row || !awayMatch.row) {
    return { ok: false, reason: DATA_STATE_LABELS.NOT_COVERED_TEAM };
  }

  const homeRow = homeMatch.row;
  const awayRow = awayMatch.row;

  if (homeRow.playedGames < minGamesPerTable || awayRow.playedGames < minGamesPerTable) {
    return { ok: false, reason: DATA_STATE_LABELS.TOO_FEW_MATCHES };
  }

  const totalHomePlayed = standings.home.reduce((s, r) => s + r.playedGames, 0);
  const totalHomeGoalsFor = standings.home.reduce((s, r) => s + r.goalsFor, 0);
  const totalAwayPlayed = standings.away.reduce((s, r) => s + r.playedGames, 0);
  const totalAwayGoalsFor = standings.away.reduce((s, r) => s + r.goalsFor, 0);

  if (totalHomePlayed === 0 || totalAwayPlayed === 0 || totalHomeGoalsFor === 0 || totalAwayGoalsFor === 0) {
    return { ok: false, reason: DATA_STATE_LABELS.TOO_FEW_MATCHES };
  }

  const H_avg = totalHomeGoalsFor / totalHomePlayed;
  const A_avg = totalAwayGoalsFor / totalAwayPlayed;

  const nH = homeRow.playedGames;
  const nA = awayRow.playedGames;

  const rawAttH = homeRow.goalsFor / nH / H_avg;
  const rawDefH = homeRow.goalsAgainst / nH / A_avg;
  const rawAttA = awayRow.goalsFor / nA / A_avg;
  const rawDefA = awayRow.goalsAgainst / nA / H_avg;

  const shrink = (s: number, n: number) => (n * s + shrinkageK) / (n + shrinkageK);

  const homeAttackAdj = shrink(rawAttH, nH);
  const homeDefenseAdj = shrink(rawDefH, nH);
  const awayAttackAdj = shrink(rawAttA, nA);
  const awayDefenseAdj = shrink(rawDefA, nA);

  const lambdaHome = Math.max(0.05, H_avg * homeAttackAdj * awayDefenseAdj);
  const lambdaAway = Math.max(0.05, A_avg * awayAttackAdj * homeDefenseAdj);

  const pH: number[] = [];
  const pA: number[] = [];
  for (let g = 0; g <= maxGoals; g++) {
    pH.push(poissonPmf(g, lambdaHome));
    pA.push(poissonPmf(g, lambdaAway));
  }

  let totalMass = 0;
  let homeWin = 0;
  let draw = 0;
  let awayWin = 0;
  let bttsYes = 0;
  const overLines = ['0.5', '1.5', '2.5', '3.5', '4.5', '5.5'];
  const overAcc: Record<string, number> = Object.fromEntries(overLines.map((l) => [l, 0]));

  for (let h = 0; h <= maxGoals; h++) {
    for (let a = 0; a <= maxGoals; a++) {
      const p = pH[h] * pA[a];
      totalMass += p;
      if (h > a) homeWin += p;
      else if (h === a) draw += p;
      else awayWin += p;

      if (h > 0 && a > 0) bttsYes += p;
      const tot = h + a;
      for (const l of overLines) {
        if (tot > Number(l)) overAcc[l] += p;
      }
    }
  }

  const norm = totalMass > 0 ? 1 / totalMass : 1;
  homeWin *= norm;
  draw *= norm;
  awayWin *= norm;
  bttsYes *= norm;

  const over: Record<string, number> = {};
  const under: Record<string, number> = {};
  for (const l of overLines) {
    const ov = Math.min(1, Math.max(0, overAcc[l] * norm));
    over[l] = ov;
    under[l] = Math.min(1, Math.max(0, 1 - ov));
  }

  const probs: PoissonProbabilities = {
    lambdaHome,
    lambdaAway,
    homePlayed: nH,
    awayPlayed: nA,
    leagueHomeAvgGoals: H_avg,
    leagueAwayAvgGoals: A_avg,
    homeAttackAdj,
    homeDefenseAdj,
    awayAttackAdj,
    awayDefenseAdj,
    homeWin,
    draw,
    awayWin,
    dc1X: doubleChanceSubOf('1X', { homeWin, draw, awayWin }),
    dc12: doubleChanceSubOf('12', { homeWin, draw, awayWin }),
    dcX2: doubleChanceSubOf('X2', { homeWin, draw, awayWin }),
    bttsYes,
    bttsNo: Math.max(0, 1 - bttsYes),
    over,
    under,
  };

  return { ok: true, probs, homeRow, awayRow };
}

export function extractModelProbForPick(
  probs: PoissonProbabilities,
  pick: Pick<SelectedPick, 'marketName' | 'pick' | 'line'>
): number | null {
  const m = (pick.marketName || '').toLowerCase();
  const p = (pick.pick || '').trim().toUpperCase();

  if (m.includes('double chance') || p === '1X' || p === '12' || p === 'X2') {
    if (p === '1X') return probs.dc1X;
    if (p === '12') return probs.dc12;
    if (p === 'X2') return probs.dcX2;
    return null;
  }
  if (m === 'home win' || p === '1') return probs.homeWin;
  if (m === 'draw' || p === 'X') return probs.draw;
  if (m === 'away win' || p === '2') return probs.awayWin;

  if (m.includes('btts') || p === 'GG' || p === 'NG' || p === 'NGG' || p === 'YES' || p === 'NO') {
    if (p === 'GG' || p === 'YES') return probs.bttsYes;
    if (p === 'NG' || p === 'NGG' || p === 'NO') return probs.bttsNo;
    return null;
  }

  if (m.includes('over') || p.startsWith('OVER')) {
    const match = `${pick.pick} ${pick.marketName}`.match(/(\d+(?:\.\d+)?)/);
    const lineKey = pick.line != null ? String(pick.line) : match?.[1];
    if (lineKey && probs.over[lineKey] !== undefined) return probs.over[lineKey];
    return null;
  }

  if (m.includes('under') || p.startsWith('UNDER')) {
    const match = `${pick.pick} ${pick.marketName}`.match(/(\d+(?:\.\d+)?)/);
    const lineKey = pick.line != null ? String(pick.line) : match?.[1];
    if (lineKey && probs.under[lineKey] !== undefined) return probs.under[lineKey];
    return null;
  }

  return null;
}

/**
 * Margin-free market implied probability for any leg given live fixture markets.
 * Never fabricates a pair if an outcome is missing/suspended.
 */
export function computeLegImpliedProb(
  leg: Pick<SelectedPick, 'sport' | 'marketName' | 'pick' | 'odd' | 'marketId' | 'outcomeId' | 'specifier' | 'impliedProb'>,
  game?: StandardGame | null
): number | null {
  if (typeof leg.impliedProb === 'number' && Number.isFinite(leg.impliedProb)) {
    return leg.impliedProb;
  }
  if (!game) return null;

  // Try matching exact market/outcome in parsedMarkets
  if (Array.isArray(game.parsedMarkets) && leg.marketId && leg.outcomeId) {
    const pm = game.parsedMarkets.find(
      (m) =>
        m.marketId === leg.marketId &&
        (leg.specifier ? m.specifier === leg.specifier : true)
    );
    const out = pm?.outcomes.find((o) => o.outcomeId === leg.outcomeId);
    if (out && out.impliedProb != null) return out.impliedProb;
  }

  const m = (leg.marketName || '').toLowerCase();
  const p = (leg.pick || '').trim().toUpperCase();

  // Check sportyMarkets for football/generic
  if (Array.isArray(game.sportyMarkets)) {
    if (leg.marketId && leg.outcomeId) {
      const sm = game.sportyMarkets.find(
        (x) => x.marketId === leg.marketId && (!leg.specifier || x.specifier === leg.specifier)
      );
      if (sm && sm.outcomes.length >= 2) {
        const active = sm.outcomes.filter((o) => o.isActive !== false && o.odd > 1);
        if (active.length === sm.outcomes.length) {
          const sumInv = active.reduce((s, o) => s + 1 / o.odd, 0);
          const target = active.find((o) => o.outcomeId === leg.outcomeId);
          if (target && sumInv > 0) {
            const factor = sm.marketId === '10' && active.length === 3 ? sumInv / 2 : sumInv;
            return Math.min(0.999, Math.max(0.001, (1 / target.odd) / factor));
          }
        }
      }
    }
  }

  const gm = game.markets;
  if (gm) {
    // 1X2 complete 3-way
    if ((m === 'home win' || m === 'away win' || m === 'draw' || p === '1' || p === 'X' || p === '2') && gm.homeWin && gm.draw && gm.awayWin) {
      const sumInv = 1 / gm.homeWin.odd + 1 / gm.draw.odd + 1 / gm.awayWin.odd;
      const odd = p === '1' || m === 'home win' ? gm.homeWin.odd : p === 'X' ? gm.draw.odd : gm.awayWin.odd;
      return (1 / odd) / sumInv;
    }

    // Double chance 3-way (sum of probs = 2)
    if ((m.includes('double chance') || p === '1X' || p === '12' || p === 'X2') && gm.doubleChance && gm.doubleChance.length === 3) {
      const sumInv = gm.doubleChance.reduce((s, x) => s + 1 / x.odd, 0);
      const found = gm.doubleChance.find((x) => x.pick.toUpperCase() === p);
      if (found && sumInv > 0) {
        return Math.min(0.999, Math.max(0.001, (1 / found.odd) / (sumInv / 2)));
      }
    }

    // BTTS pair
    if ((m.includes('btts') || p === 'GG' || p === 'NG' || p === 'NGG') && gm.btts && gm.btts.length >= 2) {
      const gg = gm.btts.find((x) => x.pick.toUpperCase() === 'GG' || x.pick.toUpperCase() === 'YES');
      const ng = gm.btts.find((x) => ['NG', 'NGG', 'NO'].includes(x.pick.toUpperCase()));
      if (gg && ng && gg.odd > 1 && ng.odd > 1) {
        const sumInv = 1 / gg.odd + 1 / ng.odd;
        const target = p === 'GG' || p === 'YES' ? gg : ng;
        return (1 / target.odd) / sumInv;
      }
    }

    // Over/Under pair for matching line
    if ((m.includes('over') || m.includes('under') || p.includes('OVER') || p.includes('UNDER')) && gm.overUnder) {
      const match = `${leg.pick} ${leg.marketName}`.match(/(\d+(?:\.\d+)?)/);
      const lineStr = match?.[1];
      if (lineStr) {
        const overSide = gm.overUnder.find((x) => x.pick === `Over ${lineStr}`);
        const underSide = gm.overUnder.find((x) => x.pick === `Under ${lineStr}`);
        if (overSide && underSide && overSide.odd > 1 && underSide.odd > 1) {
          const sumInv = 1 / overSide.odd + 1 / underSide.odd;
          const isOver = p.includes('OVER') || m.includes('over');
          return (1 / (isOver ? overSide.odd : underSide.odd)) / sumInv;
        }
      }
    }
  }

  return null;
}

const STANDINGS_TTL_SECONDS = 6 * 3600;

export async function fetchCompetitionStandings(
  code: FreeCompetitionCode,
  options: {
    apiKey?: string;
    cache?: FdCacheAdapter;
    fetcher?: typeof fetch;
    allowLiveFetch?: boolean;
    forceRefresh?: boolean;
  } = {}
): Promise<{
  ok: boolean;
  standings?: FdStandingsPayload;
  reason?: DataStateReason;
  fromCache?: boolean;
}> {
  const apiKey = options.apiKey ?? process.env.FOOTBALL_DATA_API_KEY ?? '';
  const cache = options.cache ?? DEFAULT_MEMORY_FD_CACHE;
  const cacheKey = `standings:${code}`;

  if (!options.forceRefresh) {
    try {
      const cached = await cache.get(cacheKey);
      if (cached && cached.payload && !cached.expired) {
        return { ok: true, standings: cached.payload as FdStandingsPayload, fromCache: true };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.startsWith('Migration pending:')) {
        return { ok: false, reason: msg as DataStateReason };
      }
    }
  }

  if (!apiKey) {
    return { ok: false, reason: DATA_STATE_LABELS.NOT_CONFIGURED };
  }

  if (options.allowLiveFetch === false) {
    return { ok: false, reason: DATA_STATE_LABELS.NOT_FETCHED };
  }

  const fetcher = options.fetcher ?? fetch;
  try {
    const res = await fetcher(`https://api.football-data.org/v4/competitions/${code}/standings`, {
      headers: {
        'X-Auth-Token': apiKey,
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      return { ok: false, reason: DATA_STATE_LABELS.NOT_FETCHED };
    }
    const raw = (await res.json()) as {
      competition?: { id?: number; code?: string; name?: string };
      season?: { id?: number; currentMatchday?: number };
      standings?: { type: string; table: FdStandingRow[] }[];
    };

    const total = raw.standings?.find((s) => s.type === 'TOTAL')?.table || [];
    const home = raw.standings?.find((s) => s.type === 'HOME')?.table || [];
    const away = raw.standings?.find((s) => s.type === 'AWAY')?.table || [];

    const payload: FdStandingsPayload = {
      competition: {
        id: raw.competition?.id,
        code,
        name: raw.competition?.name || code,
      },
      season: raw.season,
      total,
      home,
      away,
      fetchedAt: new Date().toISOString(),
    };

    try {
      await cache.set(cacheKey, payload, STANDINGS_TTL_SECONDS);
    } catch {
      // Cache write failure is non-fatal when response succeeded
    }

    return { ok: true, standings: payload, fromCache: false };
  } catch {
    return { ok: false, reason: DATA_STATE_LABELS.NOT_FETCHED };
  }
}

export interface LegModelEstimate {
  gameId: string;
  sport: Sport;
  impliedProb: number | null;
  modelProb: number | null;
  /** Signed percentage points: market - model */
  gapPts: number | null;
  flag: DisparityFlag;
  reason?: DataStateReason;
  competitionCode?: FreeCompetitionCode;
  retirementNote?: string;
  modelDetails?: {
    lambdaHome: number;
    lambdaAway: number;
    homePlayed: number;
    awayPlayed: number;
    homeRank?: number;
    awayRank?: number;
    homeRecord?: string;
    awayRecord?: string;
    homeGoalsForAgainst?: string;
    awayGoalsForAgainst?: string;
    homeForm?: string | null;
    awayForm?: string | null;
  };
}

export async function estimateLegModel(
  leg: SelectedPick,
  game: StandardGame | undefined,
  options: {
    apiKey?: string;
    cache?: FdCacheAdapter;
    fetcher?: typeof fetch;
    allowLiveFetch?: boolean;
  } = {}
): Promise<LegModelEstimate> {
  const sport: Sport = leg.sport || game?.sport || 'football';
  const impliedProb = computeLegImpliedProb(leg, game);

  if (sport === 'tennis' || sport === 'basketball') {
    return {
      gameId: leg.gameId,
      sport,
      impliedProb,
      modelProb: null,
      gapPts: null,
      flag: null,
      reason: DATA_STATE_LABELS.UNSUPPORTED_SPORT,
      retirementNote: sport === 'tennis' ? DATA_STATE_LABELS.RETIREMENT_NOTE : undefined,
    };
  }

  const apiKey = options.apiKey ?? process.env.FOOTBALL_DATA_API_KEY ?? '';
  if (!apiKey) {
    return {
      gameId: leg.gameId,
      sport: 'football',
      impliedProb,
      modelProb: null,
      gapPts: null,
      flag: null,
      reason: DATA_STATE_LABELS.NOT_CONFIGURED,
    };
  }

  const league = game?.league || leg.league;
  const code = mapLeagueToCompetitionCode(league, game?.country);
  if (!code) {
    return {
      gameId: leg.gameId,
      sport: 'football',
      impliedProb,
      modelProb: null,
      gapPts: null,
      flag: null,
      reason: DATA_STATE_LABELS.NOT_COVERED,
    };
  }

  const standingsRes = await fetchCompetitionStandings(code, options);
  if (!standingsRes.ok || !standingsRes.standings) {
    return {
      gameId: leg.gameId,
      sport: 'football',
      impliedProb,
      modelProb: null,
      gapPts: null,
      flag: null,
      reason: standingsRes.reason || DATA_STATE_LABELS.NOT_FETCHED,
      competitionCode: code,
    };
  }

  const standings = standingsRes.standings;
  const homeName = game?.homeTeam || leg.homeTeam;
  const awayName = game?.awayTeam || leg.awayTeam;
  const computed = computePoissonFromStandings(standings, homeName, awayName);
  if (!computed.ok) {
    return {
      gameId: leg.gameId,
      sport: 'football',
      impliedProb,
      modelProb: null,
      gapPts: null,
      flag: null,
      reason: computed.reason,
      competitionCode: code,
    };
  }

  const modelProb = extractModelProbForPick(computed.probs, leg);
  if (modelProb == null) {
    return {
      gameId: leg.gameId,
      sport: 'football',
      impliedProb,
      modelProb: null,
      gapPts: null,
      flag: null,
      reason: DATA_STATE_LABELS.NOT_OFFERED,
      competitionCode: code,
    };
  }

  const gapPts = impliedProb != null ? computeDisparityGapPts(impliedProb, modelProb) : null;
  const flag = impliedProb != null ? evaluateDisparityFlag(impliedProb, modelProb) : null;

  const totalHome = standings.total.find((r) => r.team.id === computed.homeRow.team.id);
  const totalAway = standings.total.find((r) => r.team.id === computed.awayRow.team.id);

  return {
    gameId: leg.gameId,
    sport: 'football',
    impliedProb,
    modelProb,
    gapPts,
    flag,
    competitionCode: code,
    modelDetails: {
      lambdaHome: Number(computed.probs.lambdaHome.toFixed(2)),
      lambdaAway: Number(computed.probs.lambdaAway.toFixed(2)),
      homePlayed: computed.probs.homePlayed,
      awayPlayed: computed.probs.awayPlayed,
      homeRank: totalHome?.position,
      awayRank: totalAway?.position,
      homeRecord: `${computed.homeRow.won}W-${computed.homeRow.draw}D-${computed.homeRow.lost}L (Home)`,
      awayRecord: `${computed.awayRow.won}W-${computed.awayRow.draw}D-${computed.awayRow.lost}L (Away)`,
      homeGoalsForAgainst: `${computed.homeRow.goalsFor}:${computed.homeRow.goalsAgainst} (Home)`,
      awayGoalsForAgainst: `${computed.awayRow.goalsFor}:${computed.awayRow.goalsAgainst} (Away)`,
      homeForm: totalHome?.form ?? null,
      awayForm: totalAway?.form ?? null,
    },
  };
}

export interface SlipModelSummary {
  combinedImpliedProb: number | null;
  combinedModelProb: number | null;
  flaggedCount: number;
  allLegsHaveModel: boolean;
}

export function summarizeBetslipEstimates(
  selections: SelectedPick[],
  estimatesByGameId: Record<string, LegModelEstimate>
): SlipModelSummary {
  if (selections.length === 0) {
    return {
      combinedImpliedProb: null,
      combinedModelProb: null,
      flaggedCount: 0,
      allLegsHaveModel: false,
    };
  }

  let impliedProduct = 1;
  let allHaveImplied = true;
  let modelProduct = 1;
  let allLegsHaveModel = true;
  let flaggedCount = 0;

  for (const sel of selections) {
    const est = estimatesByGameId[sel.gameId];
    const imp = est?.impliedProb ?? sel.impliedProb ?? null;
    if (imp == null || !Number.isFinite(imp)) {
      allHaveImplied = false;
    } else {
      impliedProduct *= imp;
    }

    if (!est || est.modelProb == null || !Number.isFinite(est.modelProb)) {
      allLegsHaveModel = false;
    } else {
      modelProduct *= est.modelProb;
    }

    if (est?.flag) {
      flaggedCount++;
    }
  }

  return {
    combinedImpliedProb: allHaveImplied ? impliedProduct : null,
    combinedModelProb: allLegsHaveModel ? modelProduct : null,
    flaggedCount,
    allLegsHaveModel,
  };
}

export interface ModelDiagnosticStage {
  stage: number;
  name: string;
  passed: boolean;
  value: string;
  label?: DataStateReason;
}

export async function diagnoseGameModel(
  game: StandardGame,
  samplePick?: SelectedPick,
  options: {
    apiKey?: string;
    cache?: FdCacheAdapter;
    fetcher?: typeof fetch;
  } = {}
): Promise<{
  gameId: string;
  homeTeam: string;
  awayTeam: string;
  league: string;
  sport: Sport;
  stages: ModelDiagnosticStage[];
  finalReason?: DataStateReason;
}> {
  const sport: Sport = game.sport || 'football';
  const stages: ModelDiagnosticStage[] = [];
  const apiKey = options.apiKey ?? process.env.FOOTBALL_DATA_API_KEY ?? '';

  if (sport !== 'football') {
    return {
      gameId: game.id,
      homeTeam: game.homeTeam,
      awayTeam: game.awayTeam,
      league: game.league,
      sport,
      stages: [
        {
          stage: 1,
          name: 'Sport support',
          passed: false,
          value: sport,
          label: DATA_STATE_LABELS.UNSUPPORTED_SPORT,
        },
      ],
      finalReason: DATA_STATE_LABELS.UNSUPPORTED_SPORT,
    };
  }

  // Stage 1: FOOTBALL_DATA_API_KEY
  const hasKey = Boolean(apiKey);
  stages.push({
    stage: 1,
    name: 'FOOTBALL_DATA_API_KEY set',
    passed: hasKey,
    value: hasKey ? 'configured' : 'missing',
    label: hasKey ? undefined : DATA_STATE_LABELS.NOT_CONFIGURED,
  });
  if (!hasKey) {
    return { gameId: game.id, homeTeam: game.homeTeam, awayTeam: game.awayTeam, league: game.league, sport, stages, finalReason: DATA_STATE_LABELS.NOT_CONFIGURED };
  }

  // Stage 2: Competition coverage
  const code = mapLeagueToCompetitionCode(game.league, game.country);
  stages.push({
    stage: 2,
    name: 'Free competition mapping (9 leagues)',
    passed: Boolean(code),
    value: code ? `${game.league} -> ${code}` : game.league,
    label: code ? undefined : DATA_STATE_LABELS.NOT_COVERED,
  });
  if (!code) {
    return { gameId: game.id, homeTeam: game.homeTeam, awayTeam: game.awayTeam, league: game.league, sport, stages, finalReason: DATA_STATE_LABELS.NOT_COVERED };
  }

  // Stage 3: Standings cache or fetch
  const stRes = await fetchCompetitionStandings(code, { ...options, allowLiveFetch: true });
  stages.push({
    stage: 3,
    name: 'Standings cache / live fetch',
    passed: stRes.ok && Boolean(stRes.standings),
    value: stRes.ok ? (stRes.fromCache ? `cache hit (${code})` : `live fetched (${code})`) : (stRes.reason || 'failed'),
    label: stRes.ok ? undefined : (stRes.reason || DATA_STATE_LABELS.NOT_FETCHED),
  });
  if (!stRes.ok || !stRes.standings) {
    return { gameId: game.id, homeTeam: game.homeTeam, awayTeam: game.awayTeam, league: game.league, sport, stages, finalReason: stRes.reason || DATA_STATE_LABELS.NOT_FETCHED };
  }

  // Stage 4: Team matching
  const homeMatch = findStandingRow(stRes.standings.home, game.homeTeam);
  const awayMatch = findStandingRow(stRes.standings.away, game.awayTeam);
  const teamsOk = Boolean(homeMatch.row && awayMatch.row);
  stages.push({
    stage: 4,
    name: 'Team similarity matching',
    passed: teamsOk,
    value: `home=${homeMatch.bestCandidate || 'none'} (${homeMatch.bestScore.toFixed(2)}), away=${awayMatch.bestCandidate || 'none'} (${awayMatch.bestScore.toFixed(2)})`,
    label: teamsOk ? undefined : DATA_STATE_LABELS.NOT_COVERED_TEAM,
  });
  if (!teamsOk) {
    return { gameId: game.id, homeTeam: game.homeTeam, awayTeam: game.awayTeam, league: game.league, sport, stages, finalReason: DATA_STATE_LABELS.NOT_COVERED_TEAM };
  }

  // Stage 5: Minimum played games
  const minG = PROVISIONAL_CRITERIA.poisson.minGamesPerTable;
  const hPlayed = homeMatch.row!.playedGames;
  const aPlayed = awayMatch.row!.playedGames;
  const gamesOk = hPlayed >= minG && aPlayed >= minG;
  stages.push({
    stage: 5,
    name: `Minimum games per table (>=${minG})`,
    passed: gamesOk,
    value: `homePlayed=${hPlayed}, awayPlayed=${aPlayed}`,
    label: gamesOk ? undefined : DATA_STATE_LABELS.TOO_FEW_MATCHES,
  });
  if (!gamesOk) {
    return { gameId: game.id, homeTeam: game.homeTeam, awayTeam: game.awayTeam, league: game.league, sport, stages, finalReason: DATA_STATE_LABELS.TOO_FEW_MATCHES };
  }

  // Stage 6: Leg market probability mapping
  const computed = computePoissonFromStandings(stRes.standings, game.homeTeam, game.awayTeam);
  const targetPick: SelectedPick = samplePick || {
    gameId: game.id,
    homeTeam: game.homeTeam,
    awayTeam: game.awayTeam,
    league: game.league,
    kickoffTime: game.kickoffTime,
    marketName: 'Home Win',
    pick: '1',
    odd: game.markets.homeWin?.odd || 2.0,
  };
  const prob = computed.ok ? extractModelProbForPick(computed.probs, targetPick) : null;
  const marketOk = prob !== null;
  stages.push({
    stage: 6,
    name: 'Leg market & line probability mapping',
    passed: marketOk,
    value: marketOk ? `${targetPick.marketName} (${targetPick.pick}) -> ${(prob * 100).toFixed(1)}%` : `${targetPick.marketName} (${targetPick.pick}) unsupported`,
    label: marketOk ? undefined : DATA_STATE_LABELS.NOT_OFFERED,
  });

  return {
    gameId: game.id,
    homeTeam: game.homeTeam,
    awayTeam: game.awayTeam,
    league: game.league,
    sport,
    stages,
    finalReason: marketOk ? undefined : DATA_STATE_LABELS.NOT_OFFERED,
  };
}

export async function warmAllFreeCompetitions(
  options: {
    apiKey?: string;
    cache?: FdCacheAdapter;
    fetcher?: typeof fetch;
  } = {}
): Promise<{ code: FreeCompetitionCode; ok: boolean; reason?: string }[]> {
  const results: { code: FreeCompetitionCode; ok: boolean; reason?: string }[] = [];
  for (const comp of FREE_FD_COMPETITIONS) {
    const res = await fetchCompetitionStandings(comp.code, {
      ...options,
      allowLiveFetch: true,
      forceRefresh: true,
    });
    results.push({
      code: comp.code,
      ok: res.ok,
      reason: res.reason,
    });
  }
  return results;
}
