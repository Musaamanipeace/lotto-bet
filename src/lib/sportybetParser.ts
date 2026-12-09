import {
  BookieId,
  GameMarkets,
  MarketKind,
  MarketPeriod,
  ParsedSportMarket,
  Sport,
  SportLeagues,
  SportyBetMarket,
  StandardGame,
} from '@/types';

export const SPORTYBET_SPORT_IDS: Record<Sport, string> = {
  football: 'sr:sport:1',
  tennis: 'sr:sport:5',
  basketball: 'sr:sport:2',
};

export const SPORTYBET_SPORT_MARKET_IDS: Record<Sport, string> = {
  football: '1,10,18,29',
  tennis: '186,189,202,204',
  basketball: '219,225,236,68,90,227,228,223',
};

export interface SportyBetRawOutcome {
  id?: string | number;
  desc?: string;
  odds?: string | number;
  isActive?: number;
}

export interface SportyBetRawMarket {
  id?: string | number;
  name?: string;
  desc?: string;
  specifier?: string;
  status?: number;
  outcomes?: SportyBetRawOutcome[];
}

export interface SportyBetRawEvent {
  eventId?: string;
  homeTeamName?: string;
  awayTeamName?: string;
  estimateStartTime?: number;
  matchStatus?: string;
  markets?: SportyBetRawMarket[];
  sport?: {
    id?: string;
    name?: string;
    category?: {
      name?: string;
      tournament?: { name?: string };
    };
  };
  containsPcbb?: boolean;
  banned?: boolean;
  _tournamentName?: string;
  _categoryName?: string;
}

interface MarketSpecDef {
  sport: Sport;
  id: string;
  meaning: string;
  kind: MarketKind;
  period: MarketPeriod;
  signalOnly: boolean;
  expectedOutcomeIds?: [string, string];
  needsTotalDot5?: boolean;
  needsQuarterNr?: boolean;
  needsSetNr?: boolean;
  needsHcp?: boolean;
}

/**
 * Verified SportyBet market table (from Section 4), strictly keyed by `${sport}:${id}`.
 * Never map by market name/desc; never assume ids are shared across sports.
 */
const VERIFIED_MARKET_MAP = new Map<string, MarketSpecDef>([
  // Football (sr:sport:1) - preserved unchanged
  ['football:1', { sport: 'football', id: '1', meaning: '1X2', kind: 'match_winner', period: 'ft', signalOnly: false }],
  ['football:10', { sport: 'football', id: '10', meaning: 'Double Chance', kind: 'double_chance', period: 'ft', signalOnly: false }],
  ['football:18', { sport: 'football', id: '18', meaning: 'Over/Under', kind: 'over_under', period: 'ft', signalOnly: false, expectedOutcomeIds: ['12', '13'], needsTotalDot5: true }],
  ['football:29', { sport: 'football', id: '29', meaning: 'BTTS', kind: 'btts', period: 'ft', signalOnly: false }],

  // Tennis (sr:sport:5)
  ['tennis:186', { sport: 'tennis', id: '186', meaning: 'Winner', kind: 'match_winner', period: 'ft', signalOnly: false, expectedOutcomeIds: ['4', '5'] }],
  ['tennis:189', { sport: 'tennis', id: '189', meaning: 'Total games', kind: 'over_under', period: 'ft', signalOnly: false, expectedOutcomeIds: ['12', '13'], needsTotalDot5: true }],
  ['tennis:202', { sport: 'tennis', id: '202', meaning: 'Set winner', kind: 'set_winner', period: 'ft', signalOnly: true, expectedOutcomeIds: ['4', '5'], needsSetNr: true }],
  ['tennis:204', { sport: 'tennis', id: '204', meaning: 'Set total games', kind: 'over_under', period: 'ft', signalOnly: true, expectedOutcomeIds: ['12', '13'], needsTotalDot5: true, needsSetNr: true }],

  // Basketball (sr:sport:2)
  ['basketball:219', { sport: 'basketball', id: '219', meaning: 'Winner (incl. OT)', kind: 'match_winner', period: 'ft', signalOnly: false, expectedOutcomeIds: ['4', '5'] }],
  ['basketball:225', { sport: 'basketball', id: '225', meaning: 'Total points (incl. OT)', kind: 'over_under', period: 'ft', signalOnly: false, expectedOutcomeIds: ['12', '13'], needsTotalDot5: true }],
  ['basketball:236', { sport: 'basketball', id: '236', meaning: 'Quarter total', kind: 'over_under', period: 'q1', signalOnly: false, expectedOutcomeIds: ['12', '13'], needsTotalDot5: true, needsQuarterNr: true }],
  ['basketball:68', { sport: 'basketball', id: '68', meaning: '1st half total', kind: 'over_under', period: 'h1', signalOnly: false, expectedOutcomeIds: ['12', '13'], needsTotalDot5: true }],
  ['basketball:90', { sport: 'basketball', id: '90', meaning: '2nd half total', kind: 'over_under', period: 'h2', signalOnly: false, expectedOutcomeIds: ['12', '13'], needsTotalDot5: true }],
  ['basketball:227', { sport: 'basketball', id: '227', meaning: 'Home team total', kind: 'team_total', period: 'ft', signalOnly: true, expectedOutcomeIds: ['12', '13'], needsTotalDot5: true }],
  ['basketball:228', { sport: 'basketball', id: '228', meaning: 'Away team total', kind: 'team_total', period: 'ft', signalOnly: true, expectedOutcomeIds: ['12', '13'], needsTotalDot5: true }],
  ['basketball:223', { sport: 'basketball', id: '223', meaning: 'Handicap incl. OT', kind: 'handicap', period: 'ft', signalOnly: true, expectedOutcomeIds: ['1714', '1715'], needsHcp: true }],
]);

export function parseSpecifierString(specifier: string | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!specifier || typeof specifier !== 'string') return out;
  for (const part of specifier.split('|')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const k = trimmed.slice(0, eqIdx).trim();
    const v = trimmed.slice(eqIdx + 1).trim();
    if (k) out[k] = v;
  }
  return out;
}

export function isHalfPointLine(rawTotal: string | undefined): { valid: boolean; value: number | null } {
  if (!rawTotal) return { valid: false, value: null };
  const n = Number(rawTotal);
  if (!Number.isFinite(n) || n <= 0) return { valid: false, value: null };
  // Must end in .5 cleanly (handles floats like 219.5, 21.5, 0.5, 45.5)
  const scaled = Math.round(n * 10);
  if (Math.abs(n * 10 - scaled) > 1e-6) return { valid: false, value: null };
  return { valid: Math.abs(scaled % 10) === 5, value: n };
}

export function isValidSportyEventId(eventId: string | undefined): boolean {
  if (!eventId || typeof eventId !== 'string') return false;
  const trimmed = eventId.trim();
  if (!trimmed || trimmed.startsWith('sr:match:fallback')) return false;
  // Accepts standard sr:match:<8..20+ digits> (including 15+ digit doubles IDs) or alphanumeric feed IDs
  return /^sr:match:\d{5,25}$/.test(trimmed) || trimmed.length >= 6;
}

function parseOddNum(value: string | number | undefined): number {
  if (value === undefined || value === null) return 0;
  const n = typeof value === 'number' ? value : parseFloat(String(value));
  return Number.isFinite(n) && n > 1 ? n : 0;
}

export function computePairMarginFreeImplied(
  oddA: number,
  activeA: boolean,
  oddB: number,
  activeB: boolean
): [number | null, number | null] {
  if (!activeA || !activeB || !(oddA > 1) || !(oddB > 1)) {
    return [null, null];
  }
  const rawA = 1 / oddA;
  const rawB = 1 / oddB;
  const sum = rawA + rawB;
  if (!(sum > 0)) return [null, null];
  return [rawA / sum, rawB / sum];
}

export function parseSportyBetMarket(
  sport: Sport,
  raw: SportyBetRawMarket
): ParsedSportMarket {
  const marketId = String(raw.id ?? '').trim();
  const desc = raw.name || raw.desc || '';
  const specifierStr = raw.specifier === undefined || raw.specifier === '' ? null : String(raw.specifier);
  const specMap = parseSpecifierString(specifierStr);
  const rawOutcomes = Array.isArray(raw.outcomes) ? raw.outcomes : [];
  const marketStatusActive = raw.status === undefined || raw.status === 0;

  const reject = (reason: string): ParsedSportMarket => ({
    sport,
    marketId,
    desc,
    kind: null,
    period: 'ft',
    signalOnly: false,
    specifier: specifierStr,
    specifierMap: specMap,
    line: null,
    outcomes: [],
    marginFreePair: false,
    rejectReason: reason,
  });

  if (!marketId) return reject('missing market id');

  // Football 1X2/DC/O-U/BTTS allow-list check stays compatible with legacy football behaviour
  const def = VERIFIED_MARKET_MAP.get(`${sport}:${marketId}`);
  if (!def) {
    // Explicit collision safety (e.g. basketball 18)
    return reject(sport === 'basketball' && marketId === '18' ? 'unsupported basketball market id 18' : 'unlisted market');
  }

  let period: MarketPeriod = def.period;
  let line: number | null = null;
  let quarterNr: number | undefined;
  let setNr: number | undefined;

  if (def.needsQuarterNr) {
    const qRaw = specMap.quarternr;
    const qNum = qRaw ? Number(qRaw) : NaN;
    if (!Number.isInteger(qNum) || qNum < 1 || qNum > 4) {
      return reject('invalid quarternr');
    }
    quarterNr = qNum;
    period = (`q${qNum}` as MarketPeriod);
  }

  if (def.needsSetNr) {
    const sRaw = specMap.setnr;
    const sNum = sRaw ? Number(sRaw) : NaN;
    if (!Number.isInteger(sNum) || sNum < 1 || sNum > 5) {
      return reject('invalid setnr');
    }
    setNr = sNum;
  }

  if (def.needsTotalDot5) {
    const totalCheck = isHalfPointLine(specMap.total);
    if (!totalCheck.valid || totalCheck.value === null) {
      return reject('whole-number line');
    }
    line = totalCheck.value;
  }

  if (def.expectedOutcomeIds) {
    const [expectedA, expectedB] = def.expectedOutcomeIds;
    const presentIds = rawOutcomes.map((o) => String(o.id ?? '').trim()).filter(Boolean);
    const idSet = new Set(presentIds);
    // Two-way markets must carry exact outcome ids {4,5} or {12,13} (or {1714,1715} for hcp 223)
    if (idSet.size !== 2 || !idSet.has(expectedA) || !idSet.has(expectedB) || presentIds.length !== 2) {
      return reject('unexpected outcomes');
    }

    const outA = rawOutcomes.find((o) => String(o.id ?? '').trim() === expectedA)!;
    const outB = rawOutcomes.find((o) => String(o.id ?? '').trim() === expectedB)!;

    const oddA = parseOddNum(outA.odds);
    const oddB = parseOddNum(outB.odds);
    const activeA = marketStatusActive && outA.isActive !== 0 && oddA > 1;
    const activeB = marketStatusActive && outB.isActive !== 0 && oddB > 1;

    const [impA, impB] = computePairMarginFreeImplied(oddA, activeA, oddB, activeB);

    const outcomes: ParsedSportMarket['outcomes'] = [];
    const labelA =
      def.kind === 'over_under' || def.kind === 'team_total'
        ? `Over ${line}`
        : def.kind === 'handicap'
          ? outA.desc || `Home (${specMap.hcp || ''})`
          : outA.desc || '1';
    const labelB =
      def.kind === 'over_under' || def.kind === 'team_total'
        ? `Under ${line}`
        : def.kind === 'handicap'
          ? outB.desc || `Away (${specMap.hcp || ''})`
          : outB.desc || '2';

    outcomes.push({
      outcomeId: expectedA,
      label: labelA,
      odd: oddA,
      isActive: activeA,
      impliedProb: impA,
    });
    outcomes.push({
      outcomeId: expectedB,
      label: labelB,
      odd: oddB,
      isActive: activeB,
      impliedProb: impB,
    });

    return {
      sport,
      marketId,
      desc: def.meaning,
      kind: def.kind,
      period,
      signalOnly: def.signalOnly,
      specifier: specifierStr,
      specifierMap: specMap,
      line,
      quarterNr,
      setNr,
      hcp: specMap.hcp,
      outcomes,
      marginFreePair: impA !== null && impB !== null,
    };
  }

  // Football 3-way (1), DC (10), BTTS (29)
  const activeOutcomes = rawOutcomes.map((o) => {
    const oid = String(o.id ?? '').trim();
    const odd = parseOddNum(o.odds);
    const isActive = marketStatusActive && o.isActive !== 0 && odd > 1;
    return {
      outcomeId: oid,
      label: o.desc || '',
      odd,
      isActive,
      impliedProb: null as number | null,
    };
  });

  // Margin-free implied prob if every outcome is active (>1)
  if (activeOutcomes.length >= 2 && activeOutcomes.every((o) => o.isActive && o.odd > 1)) {
    const sum = activeOutcomes.reduce((s, o) => s + 1 / o.odd, 0);
    if (sum > 0) {
      for (const o of activeOutcomes) {
        o.impliedProb = (1 / o.odd) / sum;
      }
    }
  }

  return {
    sport,
    marketId,
    desc: def.meaning,
    kind: def.kind,
    period,
    signalOnly: def.signalOnly,
    specifier: specifierStr,
    specifierMap: specMap,
    line,
    outcomes: activeOutcomes,
    marginFreePair: false,
  };
}

function buildGameMarketsForFootball(sportyMarkets: SportyBetMarket[]): GameMarkets {
  const findOutcomeByDesc = (marketId: string, descIncludes: string) => {
    const lower = descIncludes.toLowerCase();
    for (const m of sportyMarkets) {
      if (m.marketId !== marketId) continue;
      const found = m.outcomes.find((o) => o.name.toLowerCase().includes(lower));
      if (found) return found;
    }
    return undefined;
  };

  const findDc = (pick: '1X' | 'X2' | '12') => {
    const m = sportyMarkets.find((x) => x.marketId === '10');
    if (!m) return undefined;
    const aliases: Record<string, string[]> = {
      '1X': ['1x', 'home or draw', 'home/draw', '1 or x', '1 or draw'],
      X2: ['x2', 'draw or away', 'draw/away', 'x or 2', 'draw or 2'],
      '12': ['12', 'home or away', 'home/away', '1 or 2', 'home or 2'],
    };
    const keys = aliases[pick] || [pick.toLowerCase()];
    let found = m.outcomes.find((o) => {
      const n = o.name.toLowerCase().replace(/\s+/g, ' ').trim();
      return keys.some((a) => n === a || n.includes(a));
    });
    if (!found) {
      const byId: Record<string, string[]> = { '1X': ['9', '1'], '12': ['10', '3'], X2: ['11', '2'] };
      found = m.outcomes.find((o) => (byId[pick] || []).includes(o.outcomeId));
    }
    return found;
  };

  const findOu = (isOver: boolean, total: number) => {
    const specifier = `total=${total}`;
    const label = isOver ? 'over' : 'under';
    for (const m of sportyMarkets) {
      if (m.marketId !== '18') continue;
      if (m.specifier !== specifier) continue;
      const found = m.outcomes.find((o) => o.name.toLowerCase().includes(label));
      if (found) return found;
    }
    return undefined;
  };

  const mBtts = sportyMarkets.find((x) => x.marketId === '29');
  const gg = mBtts?.outcomes.find((o) => {
    const n = o.name.toLowerCase();
    return n === 'yes' || n.includes('gg') || o.outcomeId === '74';
  });
  const ng = mBtts?.outcomes.find((o) => {
    const n = o.name.toLowerCase();
    return n === 'no' || n.includes('ng') || o.outcomeId === '76';
  });

  const home = findOutcomeByDesc('1', 'home') || sportyMarkets.find((m) => m.marketId === '1')?.outcomes.find((o) => o.outcomeId === '1');
  const draw = findOutcomeByDesc('1', 'draw') || sportyMarkets.find((m) => m.marketId === '1')?.outcomes.find((o) => o.outcomeId === '2');
  const away = findOutcomeByDesc('1', 'away') || sportyMarkets.find((m) => m.marketId === '1')?.outcomes.find((o) => o.outcomeId === '3');

  const dcOutcomes: { pick: '1X' | 'X2' | '12'; odd: number }[] = [];
  const dc1x = findDc('1X');
  const dcX2 = findDc('X2');
  const dc12 = findDc('12');
  if (dc1x) dcOutcomes.push({ pick: '1X', odd: dc1x.odd });
  if (dcX2) dcOutcomes.push({ pick: 'X2', odd: dcX2.odd });
  if (dc12) dcOutcomes.push({ pick: '12', odd: dc12.odd });

  const ouPicks: { pick: string; odd: number }[] = [];
  const over05 = findOu(true, 0.5);
  const over15 = findOu(true, 1.5);
  const under35 = findOu(false, 3.5);
  const under45 = findOu(false, 4.5);
  if (over05) ouPicks.push({ pick: 'Over 0.5', odd: over05.odd });
  if (over15) ouPicks.push({ pick: 'Over 1.5', odd: over15.odd });
  if (under35) ouPicks.push({ pick: 'Under 3.5', odd: under35.odd });
  if (under45) ouPicks.push({ pick: 'Under 4.5', odd: under45.odd });

  const bttsArr: { pick: 'GG' | 'NG'; odd: number }[] = [];
  if (gg) bttsArr.push({ pick: 'GG', odd: gg.odd });
  if (ng) bttsArr.push({ pick: 'NG', odd: ng.odd });

  return {
    doubleChance: dcOutcomes.length ? dcOutcomes : undefined,
    homeWin: home ? { pick: '1', odd: home.odd } : undefined,
    draw: draw ? { pick: 'X', odd: draw.odd } : undefined,
    awayWin: away ? { pick: '2', odd: away.odd } : undefined,
    overUnder: ouPicks.length ? ouPicks : undefined,
    btts: bttsArr.length ? bttsArr : undefined,
  };
}

function buildGameMarketsForMultiSport(parsed: ParsedSportMarket[]): GameMarkets {
  const winner = parsed.find((m) => m.kind === 'match_winner' && !m.signalOnly);
  const outHome = winner?.outcomes.find((o) => o.outcomeId === '4' && o.isActive);
  const outAway = winner?.outcomes.find((o) => o.outcomeId === '5' && o.isActive);

  const ouPicks: { pick: string; odd: number }[] = [];
  for (const m of parsed) {
    if (m.signalOnly || m.kind !== 'over_under') continue;
    for (const o of m.outcomes) {
      if (!o.isActive || !(o.odd > 1)) continue;
      const prefix = m.period !== 'ft' ? `${m.period.toUpperCase()} ` : '';
      ouPicks.push({ pick: `${prefix}${o.label}`, odd: o.odd });
    }
  }

  return {
    homeWin: outHome ? { pick: '1', odd: outHome.odd } : undefined,
    awayWin: outAway ? { pick: '2', odd: outAway.odd } : undefined,
    overUnder: ouPicks.length > 0 ? ouPicks : undefined,
  };
}

export function mapSportyEvent(
  raw: SportyBetRawEvent,
  expectedSport: Sport,
  tournamentName: string,
  categoryName: string
): { game: StandardGame | null; sportMismatch: boolean } {
  const eventId = raw.eventId || '';
  const homeTeam = raw.homeTeamName || '';
  const awayTeam = raw.awayTeamName || '';
  if (!isValidSportyEventId(eventId) || !homeTeam || !awayTeam) {
    return { game: null, sportMismatch: false };
  }

  // Rule 7: cross-check event's own sport field if provided
  const rawSportId = raw.sport?.id;
  const expectedSportId = SPORTYBET_SPORT_IDS[expectedSport];
  if (rawSportId && rawSportId !== expectedSportId) {
    return { game: null, sportMismatch: true };
  }

  const kickoffTime = raw.estimateStartTime
    ? new Date(raw.estimateStartTime).toISOString()
    : new Date().toISOString();

  const defaultLeagueName =
    expectedSport === 'tennis' ? 'Tennis' : expectedSport === 'basketball' ? 'Basketball' : 'Soccer';
  const league =
    tournamentName ||
    raw.sport?.category?.tournament?.name ||
    categoryName ||
    raw.sport?.category?.name ||
    defaultLeagueName;

  const rawMarkets = raw.markets || [];
  const parsedMarkets: ParsedSportMarket[] = [];
  const rejectedMarkets: ParsedSportMarket[] = [];
  const sportyMarkets: SportyBetMarket[] = [];

  for (const rm of rawMarkets) {
    const parsed = parseSportyBetMarket(expectedSport, rm);
    if (parsed.kind === null) {
      rejectedMarkets.push(parsed);
      continue;
    }
    parsedMarkets.push(parsed);

    const activeOutcomes = parsed.outcomes
      .filter((o) => o.isActive && o.odd > 1)
      .map((o) => ({
        outcomeId: o.outcomeId,
        name: o.label,
        odd: o.odd,
        impliedProb: o.impliedProb,
        isActive: o.isActive,
      }));

    if (activeOutcomes.length > 0) {
      sportyMarkets.push({
        marketId: parsed.marketId,
        name: parsed.desc,
        specifier: parsed.specifier,
        outcomes: activeOutcomes,
        sport: expectedSport,
        kind: parsed.kind,
        period: parsed.period,
        signalOnly: parsed.signalOnly,
      });
    }
  }

  const baseMarkets: GameMarkets =
    expectedSport === 'football'
      ? buildGameMarketsForFootball(sportyMarkets)
      : buildGameMarketsForMultiSport(parsedMarkets);

  const cashoutAvailable = Boolean(
    raw.containsPcbb !== false && raw.banned !== true
  );
  const bookies: BookieId[] = ['sportybet:ke'];

  return {
    sportMismatch: false,
    game: {
      id: eventId,
      eventId,
      sport: expectedSport,
      homeTeam,
      awayTeam,
      league,
      country: categoryName || raw.sport?.category?.name,
      kickoffTime,
      status: 'SCHEDULED',
      bookies,
      markets: baseMarkets,
      companyOdds: { 'sportybet:ke': baseMarkets },
      sportyMarkets,
      parsedMarkets,
      rejectedMarkets,
      cashoutAvailable,
    },
  };
}

export function groupLeaguesBySport(games: StandardGame[]): SportLeagues {
  const bySport: Record<Sport, Set<string>> = {
    football: new Set(),
    tennis: new Set(),
    basketball: new Set(),
  };

  for (const g of games) {
    const s: Sport = g.sport === 'tennis' || g.sport === 'basketball' ? g.sport : 'football';
    if (g.league) bySport[s].add(g.league);
  }

  const football = Array.from(bySport.football).sort();
  const tennis = Array.from(bySport.tennis).sort();
  const basketball = Array.from(bySport.basketball).sort();

  const all: { sport: Sport; league: string }[] = [
    ...football.map((league) => ({ sport: 'football' as Sport, league })),
    ...tennis.map((league) => ({ sport: 'tennis' as Sport, league })),
    ...basketball.map((league) => ({ sport: 'basketball' as Sport, league })),
  ];

  return { football, tennis, basketball, all };
}
