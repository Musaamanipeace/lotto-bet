import {
  StandardGame,
  FilterCriteria,
  FilterStateV2,
  FilterTemplate,
  SelectedPick,
  BookieId,
  GameMarkets,
  SportyBetMarket,
  Sport,
  ParsedSportMarket,
} from '@/types';
import {
  AvailableGamesDisplayFilter,
  cardMatchesLine,
  isFilterStateV2,
  migrateFilterState,
  subMatchesRange,
} from './filter-state';

/**
 * Normalizes team or league names: converts to lowercase, strips accents/diacritics,
 * and collapses consecutive whitespaces.
 */
export function normalizeTeamName(name: string): string {
  if (!name) return '';
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Strips non-alphanumeric characters for robust key/ID matching.
 */
export function cleanString(str: string): string {
  if (!str) return '';
  return normalizeTeamName(str).replace(/[^a-z0-9]/g, '');
}

/**
 * Resolve SportyBet marketId / outcomeId / specifier from live markets.
 * Uses official market IDs (1=1X2, 10=Double Chance, 18=Over/Under) rather than
 * brittle name matching against labels like "Home Win".
 */
function findSportyBetIds(
  sportyMarkets: SportyBetMarket[] | undefined,
  marketName: string,
  pickName: string
): { marketId?: string; outcomeId?: string; specifier?: string | null } {
  if (!sportyMarkets || sportyMarkets.length === 0) return {};

  const lowerMarket = marketName.toLowerCase();
  const lowerPick = pickName.toLowerCase().trim();

  // --- Match Winner / Home Win (market 1) ---
  if (
    lowerMarket === 'home win' ||
    lowerMarket === 'match winner' ||
    lowerMarket === '1x2' ||
    lowerPick === '1' ||
    lowerPick === 'x' ||
    lowerPick === '2'
  ) {
    const m = sportyMarkets.find((x) => x.marketId === '1');
    if (m) {
      let outcome: (typeof m.outcomes)[0] | undefined;
      if (lowerPick === '1' || lowerPick === 'home' || lowerMarket === 'home win') {
        outcome =
          m.outcomes.find((o) => o.outcomeId === '1') ||
          m.outcomes.find((o) => o.name.toLowerCase().includes('home'));
      } else if (lowerPick === 'x' || lowerPick === 'draw') {
        outcome =
          m.outcomes.find((o) => o.outcomeId === '2') ||
          m.outcomes.find((o) => o.name.toLowerCase().includes('draw'));
      } else if (lowerPick === '2' || lowerPick === 'away') {
        outcome =
          m.outcomes.find((o) => o.outcomeId === '3') ||
          m.outcomes.find((o) => o.name.toLowerCase().includes('away'));
      }
      if (outcome) {
        return { marketId: m.marketId, outcomeId: outcome.outcomeId, specifier: m.specifier };
      }
    }
  }

  // --- Double Chance (market 10) ---
  // SportyBet labels vary: "1X" / "12" / "X2" OR "Home or Draw" / "Home or Away" / "Draw or Away"
  if (lowerMarket.includes('double chance') || ['1x', 'x2', '12'].includes(lowerPick)) {
    const m =
      sportyMarkets.find((x) => x.marketId === '10') ||
      sportyMarkets.find((x) => x.name.toLowerCase().includes('double chance'));
    if (m) {
      const aliases: Record<string, string[]> = {
        '1x': ['1x', 'home or draw', 'home/draw', '1 or x', '1 or draw'],
        x2: ['x2', 'draw or away', 'draw/away', 'x or 2', 'draw or 2'],
        '12': ['12', 'home or away', 'home/away', '1 or 2', 'home or 2'],
      };
      const keys = aliases[lowerPick] || [lowerPick];
      let outcome = m.outcomes.find((o) => {
        const n = o.name.toLowerCase().replace(/\s+/g, ' ').trim();
        return keys.some((a) => n === a || n.includes(a)) || o.outcomeId === pickName;
      });
      // Common numeric outcomeIds on SportyBet DC: 9=1X, 10=12, 11=X2 (varies by feed)
      if (!outcome) {
        const byId: Record<string, string[]> = {
          '1x': ['9', '1'],
          '12': ['10', '3'],
          x2: ['11', '2'],
        };
        const ids = byId[lowerPick] || [];
        outcome = m.outcomes.find((o) => ids.includes(o.outcomeId));
      }
      // Last resort: match by normalized pick characters only (1, x, 2)
      if (!outcome && lowerPick.length <= 2) {
        outcome = m.outcomes.find((o) => {
          const compact = o.name.toLowerCase().replace(/[^1x2]/g, '');
          return compact === lowerPick || compact === lowerPick.split('').reverse().join('');
        });
      }
      if (outcome) {
        return {
          marketId: m.marketId || '10',
          outcomeId: outcome.outcomeId,
          specifier: m.specifier ?? null,
        };
      }
    }
  }

  // --- Over / Under (market 18) ---
  if (
    lowerMarket.includes('over') ||
    lowerMarket.includes('under') ||
    lowerPick.includes('over') ||
    lowerPick.includes('under')
  ) {
    const isOver = lowerPick.includes('over') || lowerMarket.includes('over 0.5');
    // Extract total from pick e.g. "Over 0.5" / "Under 3.5"
    const totalMatch = lowerPick.match(/(\d+(?:\.\d+)?)/) || lowerMarket.match(/(\d+(?:\.\d+)?)/);
    const total = totalMatch ? totalMatch[1] : isOver ? '0.5' : '3.5';
    const specifier = `total=${total}`;

    const candidates = sportyMarkets.filter((x) => x.marketId === '18');
    const m =
      candidates.find((x) => x.specifier === specifier) ||
      candidates.find((x) => (x.specifier || '').includes(total)) ||
      candidates[0];

    if (m) {
      const label = isOver ? 'over' : 'under';
      const outcome =
        m.outcomes.find((o) => o.name.toLowerCase().includes(label)) ||
        m.outcomes.find((o) => (isOver ? o.outcomeId === '12' : o.outcomeId === '13'));
      if (outcome) {
        return {
          marketId: m.marketId,
          outcomeId: outcome.outcomeId,
          specifier: m.specifier ?? specifier,
        };
      }
    }
  }

  // --- BTTS / GG-NG (market 29) ---
  if (
    lowerMarket.includes('btts') ||
    lowerMarket.includes('both teams') ||
    lowerMarket === 'gg' ||
    lowerMarket === 'ng' ||
    lowerPick === 'gg' ||
    lowerPick === 'ng' ||
    lowerPick === 'yes' ||
    lowerPick === 'no'
  ) {
    const m =
      sportyMarkets.find((x) => x.marketId === '29') ||
      sportyMarkets.find((x) => {
        const n = x.name.toLowerCase();
        return n.includes('both teams') || n.includes('gg') || n.includes('btts');
      });
    if (m) {
      const wantGg = lowerPick === 'gg' || lowerPick === 'yes' || lowerMarket.includes('gg');
      const wantNg = lowerPick === 'ng' || lowerPick === 'no';
      let outcome = m.outcomes.find((o) => {
        const n = o.name.toLowerCase();
        if (wantNg) return n === 'no' || n.includes('ng') || n.includes('not');
        return n === 'yes' || n.includes('gg') || n.includes('both');
      });
      if (!outcome) {
        outcome = m.outcomes.find((o) =>
          wantNg ? o.outcomeId === '76' : o.outcomeId === '74'
        );
      }
      if (outcome) {
        return { marketId: m.marketId || '29', outcomeId: outcome.outcomeId, specifier: m.specifier ?? null };
      }
    }
  }

  // Generic name fallback (last resort)
  for (const market of sportyMarkets) {
    if (
      market.name.toLowerCase().includes(lowerMarket) ||
      market.marketId === lowerMarket
    ) {
      for (const outcome of market.outcomes) {
        if (
          outcome.name.toLowerCase().includes(lowerPick) ||
          outcome.outcomeId === pickName ||
          outcome.outcomeId === lowerPick
        ) {
          return {
            marketId: market.marketId,
            outcomeId: outcome.outcomeId,
            specifier: market.specifier,
          };
        }
      }
    }
  }

  return {};
}

export interface GameEvaluation {
  game: StandardGame;
  normalizedHome: string;
  normalizedAway: string;
  eligiblePicks: SelectedPick[];
  bestPick: SelectedPick | null;
  targetMarkets: GameMarkets;
  selectedCompany: 'ALL' | BookieId;
}

function getEffectiveParsedMarkets(game: StandardGame, sport: Sport): ParsedSportMarket[] {
  if (Array.isArray(game.parsedMarkets) && game.parsedMarkets.length > 0) {
    return game.parsedMarkets.filter((m) => !m.signalOnly && m.kind !== null);
  }
  const derived: ParsedSportMarket[] = [];
  if (sport === 'tennis' || sport === 'basketball') {
    if (game.markets.homeWin && game.markets.awayWin) {
      derived.push({
        sport,
        marketId: sport === 'tennis' ? '186' : '219',
        desc: sport === 'tennis' ? 'Winner' : 'Winner (incl. OT)',
        kind: 'match_winner',
        period: 'ft',
        signalOnly: false,
        specifier: null,
        specifierMap: {},
        line: null,
        marginFreePair: true,
        outcomes: [
          { outcomeId: '4', label: game.homeTeam, odd: game.markets.homeWin.odd, isActive: true, impliedProb: null },
          { outcomeId: '5', label: game.awayTeam, odd: game.markets.awayWin.odd, isActive: true, impliedProb: null },
        ],
      });
    }
  }
  return derived;
}

/**
 * Evaluates games against FilterCriteria or FilterStateV2 across Football, Tennis, and Basketball.
 * Uses per-sub-selection ranges for every market card and enforces per-sport on/off toggles.
 */
export function evaluateAndFilterGames(
  games: StandardGame[],
  criteriaOrState: FilterCriteria | FilterStateV2,
  now: Date = new Date()
): GameEvaluation[] {
  const state: FilterStateV2 = isFilterStateV2(criteriaOrState)
    ? criteriaOrState
    : migrateFilterState(criteriaOrState);

  const results: GameEvaluation[] = [];
  const nowMs = now.getTime();
  const maxMs = state.timeframeHours ? nowMs + state.timeframeHours * 60 * 60 * 1000 : null;
  const normalizedSearch = state.searchQuery ? normalizeTeamName(state.searchQuery) : '';

  for (const game of games) {
    const sport: Sport = game.sport === 'tennis' || game.sport === 'basketball' ? game.sport : 'football';
    const sportFilter = state.sports[sport];
    if (!sportFilter || !sportFilter.enabled) {
      continue;
    }

    // 1. Company Filter
    if (state.selectedCompany !== 'ALL') {
      const isOffered = game.bookies && game.bookies.includes(state.selectedCompany);
      if (!isOffered) continue;
    }

    // 1b. Cashout Filter
    if (state.cashoutOnly && !game.cashoutAvailable) {
      continue;
    }

    // 2. Prematch status only
    if (game.status === 'IN_PLAY' || game.status === 'CANCELLED' || game.status === 'POSTPONED') {
      continue;
    }

    // 3. Kickoff time check
    const kickoffMs = new Date(game.kickoffTime).getTime();
    if (isNaN(kickoffMs)) continue;
    if (kickoffMs < nowMs + 2 * 60 * 1000) continue;
    if (maxMs && kickoffMs > maxMs) continue;

    // 4. Normalized names
    const normHome = normalizeTeamName(game.homeTeam);
    const normAway = normalizeTeamName(game.awayTeam);
    const normLeague = normalizeTeamName(game.league);

    // 5. League Filter
    if (state.selectedLeague && state.selectedLeague !== 'ALL') {
      if (normalizeTeamName(state.selectedLeague) !== normLeague) {
        continue;
      }
    }

    // 6. Search Query Filter
    if (normalizedSearch) {
      if (
        !normHome.includes(normalizedSearch) &&
        !normAway.includes(normalizedSearch) &&
        !normLeague.includes(normalizedSearch)
      ) {
        continue;
      }
    }

    const activeMarkets: GameMarkets =
      (state.selectedCompany !== 'ALL' && game.companyOdds?.[state.selectedCompany]) ||
      game.markets;
    const sportyIds = game.sportyMarkets;

    if (state.requireFullMarketData) {
      const hasBookableMarkets =
        Array.isArray(sportyIds) &&
        sportyIds.length > 0 &&
        sportyIds.some((m) => !m.signalOnly && m.outcomes.length > 0);
      if (!hasBookableMarkets) continue;
    }

    const eligiblePicks: SelectedPick[] = [];
    const pickBookie: BookieId | undefined =
      state.selectedCompany !== 'ALL' ? state.selectedCompany : 'sportybet:ke';
    const mustHaveIds = state.requireFullMarketData;

    const pushPick = (
      base: Omit<SelectedPick, 'marketId' | 'outcomeId' | 'specifier' | 'bookie'>,
      ids: { marketId?: string; outcomeId?: string; specifier?: string | null }
    ) => {
      if (mustHaveIds && (!ids.marketId || !ids.outcomeId)) return;
      eligiblePicks.push({
        ...base,
        sport,
        marketId: ids.marketId,
        outcomeId: ids.outcomeId,
        specifier: ids.specifier,
        bookie: pickBookie,
      });
    };

    if (sport === 'football') {
      const cards = sportFilter.cards;

      // Double Chance (1X, 12, X2) — each sub has its own enabled + [low, high]
      const dcCard = cards.double_chance;
      if (dcCard && dcCard.enabled !== false && activeMarkets.doubleChance) {
        for (const dc of activeMarkets.doubleChance) {
          const subKey = (dc.pick || '').toUpperCase().trim();
          const sub = dcCard.subs[subKey];
          if (!subMatchesRange(sub, dc.odd)) continue;
          const ids = findSportyBetIds(sportyIds, 'Double Chance', dc.pick);
          pushPick(
            {
              gameId: game.id,
              eventId: game.eventId,
              homeTeam: game.homeTeam,
              awayTeam: game.awayTeam,
              league: game.league,
              kickoffTime: game.kickoffTime,
              marketName: 'Double Chance',
              pick: dc.pick,
              odd: dc.odd,
              period: 'ft',
              cardKey: 'double_chance',
              subKey,
            },
            ids
          );
        }
      }

      // Home Win (1)
      const hwCard = cards.home_win;
      if (hwCard && hwCard.enabled !== false && activeMarkets.homeWin) {
        const hw = activeMarkets.homeWin;
        if (subMatchesRange(hwCard.subs['1'], hw.odd)) {
          const ids = findSportyBetIds(sportyIds, 'Home Win', hw.pick);
          pushPick(
            {
              gameId: game.id,
              eventId: game.eventId,
              homeTeam: game.homeTeam,
              awayTeam: game.awayTeam,
              league: game.league,
              kickoffTime: game.kickoffTime,
              marketName: 'Home Win',
              pick: '1',
              odd: hw.odd,
              period: 'ft',
              cardKey: 'home_win',
              subKey: '1',
            },
            ids
          );
        }
      }

      // Away Win (2)
      const awCard = cards.away_win;
      if (awCard && awCard.enabled !== false && activeMarkets.awayWin) {
        const aw = activeMarkets.awayWin;
        if (subMatchesRange(awCard.subs['2'], aw.odd)) {
          const ids = findSportyBetIds(sportyIds, 'Away Win', aw.pick);
          pushPick(
            {
              gameId: game.id,
              eventId: game.eventId,
              homeTeam: game.homeTeam,
              awayTeam: game.awayTeam,
              league: game.league,
              kickoffTime: game.kickoffTime,
              marketName: 'Away Win',
              pick: '2',
              odd: aw.odd,
              period: 'ft',
              cardKey: 'away_win',
              subKey: '2',
            },
            ids
          );
        }
      }

      // Over Goals (0.5 and 1.5)
      const overCard = cards.over_goals;
      if (overCard && overCard.enabled !== false && activeMarkets.overUnder) {
        for (const line of ['0.5', '1.5'] as const) {
          const subKey = `over_${line}`;
          const lineNum = Number(line);
          const overPick = activeMarkets.overUnder.find((m) => m.pick === `Over ${line}`);
          if (
            overPick &&
            subMatchesRange(overCard.subs[subKey], overPick.odd) &&
            cardMatchesLine(overCard, lineNum)
          ) {
            const ids = findSportyBetIds(sportyIds, `Over ${line}`, overPick.pick);
            pushPick(
              {
                gameId: game.id,
                eventId: game.eventId,
                homeTeam: game.homeTeam,
                awayTeam: game.awayTeam,
                league: game.league,
                kickoffTime: game.kickoffTime,
                marketName: `Over ${line}`,
                pick: `Over ${line}`,
                odd: overPick.odd,
                period: 'ft',
                line: lineNum,
                cardKey: 'over_goals',
                subKey,
              },
              ids
            );
          }
        }
      }

      // Under Goals (3.5 and 4.5)
      const underCard = cards.under_goals;
      if (underCard && underCard.enabled !== false && activeMarkets.overUnder) {
        for (const line of ['3.5', '4.5'] as const) {
          const subKey = `under_${line}`;
          const lineNum = Number(line);
          const underPick = activeMarkets.overUnder.find((m) => m.pick === `Under ${line}`);
          if (
            underPick &&
            subMatchesRange(underCard.subs[subKey], underPick.odd) &&
            cardMatchesLine(underCard, lineNum)
          ) {
            const ids = findSportyBetIds(sportyIds, `Under ${line}`, underPick.pick);
            pushPick(
              {
                gameId: game.id,
                eventId: game.eventId,
                homeTeam: game.homeTeam,
                awayTeam: game.awayTeam,
                league: game.league,
                kickoffTime: game.kickoffTime,
                marketName: `Under ${line}`,
                pick: `Under ${line}`,
                odd: underPick.odd,
                period: 'ft',
                line: lineNum,
                cardKey: 'under_goals',
                subKey,
              },
              ids
            );
          }
        }
      }

      // BTTS (GG / NGG)
      const bttsCard = cards.btts;
      if (bttsCard && bttsCard.enabled !== false && activeMarkets.btts) {
        for (const bt of activeMarkets.btts) {
          const normPick = bt.pick.toUpperCase();
          const isGg = normPick === 'GG' || normPick === 'YES';
          const isNg = normPick === 'NG' || normPick === 'NGG' || normPick === 'NO';
          const subKey = isGg ? 'GG' : isNg ? 'NGG' : normPick;
          if (!subMatchesRange(bttsCard.subs[subKey], bt.odd)) continue;
          const ids = findSportyBetIds(sportyIds, 'BTTS', bt.pick);
          pushPick(
            {
              gameId: game.id,
              eventId: game.eventId,
              homeTeam: game.homeTeam,
              awayTeam: game.awayTeam,
              league: game.league,
              kickoffTime: game.kickoffTime,
              marketName: 'BTTS',
              pick: bt.pick,
              odd: bt.odd,
              period: 'ft',
              cardKey: 'btts',
              subKey,
            },
            ids
          );
        }
      }
    } else if (sport === 'tennis') {
      const cards = sportFilter.cards;
      const parsed = getEffectiveParsedMarkets(game, 'tennis');

      for (const m of parsed) {
        if (m.signalOnly) continue;
        if (m.marketId === '186' && m.kind === 'match_winner') {
          const card = cards.match_winner;
          if (!card || card.enabled === false) continue;
          for (const o of m.outcomes) {
            if (!o.isActive) continue;
            const subKey = o.outcomeId === '4' ? 'player_1' : o.outcomeId === '5' ? 'player_2' : '';
            if (!subKey || !subMatchesRange(card.subs[subKey], o.odd)) continue;
            pushPick(
              {
                gameId: game.id,
                eventId: game.eventId,
                homeTeam: game.homeTeam,
                awayTeam: game.awayTeam,
                league: game.league,
                kickoffTime: game.kickoffTime,
                marketName: 'Match Winner',
                pick: subKey === 'player_1' ? '1' : '2',
                odd: o.odd,
                period: 'ft',
                line: null,
                cardKey: 'match_winner',
                subKey,
                impliedProb: o.impliedProb,
              },
              { marketId: m.marketId, outcomeId: o.outcomeId, specifier: m.specifier }
            );
          }
        } else if (m.marketId === '189' && m.kind === 'over_under') {
          const card = cards.total_games;
          if (!card || card.enabled === false) continue;
          if (!cardMatchesLine(card, m.line)) continue;
          for (const o of m.outcomes) {
            if (!o.isActive) continue;
            const subKey = o.outcomeId === '12' ? 'over' : o.outcomeId === '13' ? 'under' : '';
            if (!subKey || !subMatchesRange(card.subs[subKey], o.odd)) continue;
            pushPick(
              {
                gameId: game.id,
                eventId: game.eventId,
                homeTeam: game.homeTeam,
                awayTeam: game.awayTeam,
                league: game.league,
                kickoffTime: game.kickoffTime,
                marketName: 'Total Games',
                pick: o.label,
                odd: o.odd,
                period: 'ft',
                line: m.line,
                cardKey: 'total_games',
                subKey,
                impliedProb: o.impliedProb,
              },
              { marketId: m.marketId, outcomeId: o.outcomeId, specifier: m.specifier }
            );
          }
        }
      }
    } else if (sport === 'basketball') {
      const cards = sportFilter.cards;
      const parsed = getEffectiveParsedMarkets(game, 'basketball');

      for (const m of parsed) {
        if (m.signalOnly) continue;
        if (m.marketId === '219' && m.kind === 'match_winner') {
          const card = cards.moneyline;
          if (!card || card.enabled === false) continue;
          for (const o of m.outcomes) {
            if (!o.isActive) continue;
            const subKey = o.outcomeId === '4' ? 'home' : o.outcomeId === '5' ? 'away' : '';
            if (!subKey || !subMatchesRange(card.subs[subKey], o.odd)) continue;
            pushPick(
              {
                gameId: game.id,
                eventId: game.eventId,
                homeTeam: game.homeTeam,
                awayTeam: game.awayTeam,
                league: game.league,
                kickoffTime: game.kickoffTime,
                marketName: 'Winner (incl. OT)',
                pick: subKey === 'home' ? '1' : '2',
                odd: o.odd,
                period: 'ft',
                line: null,
                cardKey: 'moneyline',
                subKey,
                impliedProb: o.impliedProb,
              },
              { marketId: m.marketId, outcomeId: o.outcomeId, specifier: m.specifier }
            );
          }
        } else if (m.kind === 'over_under') {
          const cardKeyMap: Record<string, string> = {
            '225:ft': 'game_total',
            '236:q1': 'q1_total',
            '236:q2': 'q2_total',
            '236:q3': 'q3_total',
            '236:q4': 'q4_total',
            '68:h1': 'h1_total',
            '90:h2': 'h2_total',
          };
          const marketLabelMap: Record<string, string> = {
            game_total: 'Game Total (incl. OT)',
            q1_total: '1st Quarter Total',
            q2_total: '2nd Quarter Total',
            q3_total: '3rd Quarter Total',
            q4_total: '4th Quarter Total',
            h1_total: '1st Half Total',
            h2_total: '2nd Half Total',
          };
          const cardKey = cardKeyMap[`${m.marketId}:${m.period}`];
          if (!cardKey) continue;
          const card = cards[cardKey];
          if (!card || card.enabled === false) continue;
          if (!cardMatchesLine(card, m.line)) continue;

          for (const o of m.outcomes) {
            if (!o.isActive) continue;
            const subKey = o.outcomeId === '12' ? 'over' : o.outcomeId === '13' ? 'under' : '';
            if (!subKey || !subMatchesRange(card.subs[subKey], o.odd)) continue;
            const periodTag = m.period !== 'ft' ? `${m.period.toUpperCase()} ` : '';
            pushPick(
              {
                gameId: game.id,
                eventId: game.eventId,
                homeTeam: game.homeTeam,
                awayTeam: game.awayTeam,
                league: game.league,
                kickoffTime: game.kickoffTime,
                marketName: marketLabelMap[cardKey] || m.desc,
                pick: `${periodTag}${o.label}`,
                odd: o.odd,
                period: m.period,
                line: m.line,
                cardKey,
                subKey,
                impliedProb: o.impliedProb,
              },
              { marketId: m.marketId, outcomeId: o.outcomeId, specifier: m.specifier }
            );
          }
        }
      }
    }

    if (eligiblePicks.length > 0) {
      const sorted = [...eligiblePicks].sort((a, b) => Math.abs(a.odd - 1.15) - Math.abs(b.odd - 1.15));
      results.push({
        game,
        normalizedHome: normHome,
        normalizedAway: normAway,
        eligiblePicks,
        bestPick: sorted[0],
        targetMarkets: activeMarkets,
        selectedCompany: state.selectedCompany,
      });
    }
  }

  return results.sort(
    (a, b) => new Date(a.game.kickoffTime).getTime() - new Date(b.game.kickoffTime).getTime()
  );
}

/**
 * Available Games display filter (P5):
 * Changes ONLY what is displayed (sport, single card or template, odds range),
 * never mutating the caller's saved FilterStateV2.
 */
export function applyDisplayFilters(
  games: StandardGame[],
  savedState: FilterStateV2,
  displayFilter: AvailableGamesDisplayFilter,
  templates: FilterTemplate[],
  now: Date = new Date()
): GameEvaluation[] {
  let effectiveState = savedState;

  if (displayFilter.filterKey.startsWith('template:')) {
    const tplId = displayFilter.filterKey.slice('template:'.length);
    const tpl = templates.find((t) => t.id === tplId);
    if (tpl) {
      effectiveState = {
        ...tpl.filter,
        selectedCompany: savedState.selectedCompany,
        timeframeHours: savedState.timeframeHours,
        searchQuery: savedState.searchQuery,
        selectedLeague: savedState.selectedLeague,
      };
    }
  }

  let evals = evaluateAndFilterGames(games, effectiveState, now);

  if (displayFilter.sport !== 'ALL') {
    evals = evals.filter((ev) => (ev.game.sport ?? 'football') === displayFilter.sport);
  }

  if (displayFilter.filterKey.startsWith('card:')) {
    const parts = displayFilter.filterKey.split(':');
    const targetSport = parts[1];
    const targetCardKey = parts[2];
    evals = evals
      .map((ev) => {
        const gSport = ev.game.sport ?? 'football';
        if (gSport !== targetSport) return { ...ev, eligiblePicks: [] };
        const filteredPicks = ev.eligiblePicks.filter((p) => p.cardKey === targetCardKey);
        return {
          ...ev,
          eligiblePicks: filteredPicks,
          bestPick: filteredPicks[0] || null,
        };
      })
      .filter((ev) => ev.eligiblePicks.length > 0);
  }

  const minOdd = displayFilter.oddsMin;
  const maxOdd = displayFilter.oddsMax;
  if (minOdd !== null || maxOdd !== null) {
    evals = evals
      .map((ev) => {
        const filteredPicks = ev.eligiblePicks.filter((p) => {
          if (minOdd !== null && p.odd < minOdd) return false;
          if (maxOdd !== null && p.odd > maxOdd) return false;
          return true;
        });
        return {
          ...ev,
          eligiblePicks: filteredPicks,
          bestPick: filteredPicks[0] || null,
        };
      })
      .filter((ev) => ev.eligiblePicks.length > 0);
  }

  return evals;
}

/**
 * Fisher-Yates Shuffle Algorithm for unbiased random distribution.
 */
export function fisherYatesShuffle<T>(array: T[]): T[] {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * Balanced Favoritism Random Selection Scheme for Guests and balanced slips:
 * - Strictly favors high-probability outcomes for the majority of the betslip (~70-75% of legs)
 * - Automatically blends in higher-odds value selections (~25-30% of legs) based on active user filters
 *   (e.g., Under 3.5/4.5 Goals, GG/NGG, value 1X2).
 * - Avoids duplicate matches in the generated slip.
 */
export function pickRandomSelections(
  evaluations: GameEvaluation[],
  count: number
): SelectedPick[] {
  if (evaluations.length === 0 || count <= 0) return [];

  const needed = Math.min(count, evaluations.length);
  if (needed === 1) {
    const sorted = [...evaluations].sort((a, b) => {
      const oddA = a.bestPick?.odd ?? 99;
      const oddB = b.bestPick?.odd ?? 99;
      return oddA - oddB;
    });
    const top = sorted.slice(0, Math.min(3, sorted.length));
    const chosen = fisherYatesShuffle(top)[0]?.bestPick;
    return chosen ? [chosen] : [];
  }

  const highProbTarget = Math.max(1, Math.ceil(needed * 0.70));
  const usedGameIds = new Set<string>();
  const selectedPicks: SelectedPick[] = [];

  // Categorize candidate picks across available evaluations
  const highProbPool: { evalItem: GameEvaluation; pick: SelectedPick }[] = [];
  const valuePool: { evalItem: GameEvaluation; pick: SelectedPick }[] = [];

  for (const ev of evaluations) {
    for (const p of ev.eligiblePicks) {
      const isValueMarket =
        p.marketName.includes('Under') ||
        p.marketName.includes('BTTS') ||
        p.marketName.includes('GG') ||
        p.odd >= 1.48;

      if (isValueMarket && p.odd >= 1.42 && p.odd <= 2.45) {
        valuePool.push({ evalItem: ev, pick: p });
      }

      if (
        p.odd <= 1.45 ||
        p.marketName === 'Double Chance' ||
        p.marketName === 'Over 0.5' ||
        p.marketName === 'Under 4.5'
      ) {
        highProbPool.push({ evalItem: ev, pick: p });
      }
    }
  }

  // 1. Pick majority high-probability banker outcomes
  const shuffledHigh = fisherYatesShuffle(highProbPool);
  // Sort with stochastic jitter towards safer odds
  shuffledHigh.sort((a, b) => a.pick.odd - b.pick.odd + (Math.random() - 0.5) * 0.2);

  for (const item of shuffledHigh) {
    if (selectedPicks.length >= highProbTarget) break;
    if (!usedGameIds.has(item.evalItem.game.id)) {
      usedGameIds.add(item.evalItem.game.id);
      selectedPicks.push(item.pick);
    }
  }

  // 2. Blend in higher-odds value selections based on active filters (Under 3.5/4.5, GG/NGG)
  const shuffledValue = fisherYatesShuffle(valuePool);
  for (const item of shuffledValue) {
    if (selectedPicks.length >= needed) break;
    if (!usedGameIds.has(item.evalItem.game.id)) {
      usedGameIds.add(item.evalItem.game.id);
      selectedPicks.push(item.pick);
    }
  }

  // 3. Fallback fill if needed
  if (selectedPicks.length < needed) {
    const remainingEvals = fisherYatesShuffle(
      evaluations.filter((ev) => !usedGameIds.has(ev.game.id))
    );
    for (const ev of remainingEvals) {
      if (selectedPicks.length >= needed) break;
      const pick = ev.bestPick || ev.eligiblePicks[0];
      if (pick) {
        usedGameIds.add(ev.game.id);
        selectedPicks.push(pick);
      }
    }
  }

  return selectedPicks;
}

/**
 * Section 3B: AI Pick (Educated Analysis) Logic
 * Evaluates up to last 5 H2H encounters with relevance filtering (ignoring obsolete historical matches),
 * applies educated fallback via recent form/momentum and home advantage, and executes a favoritism scheme
 * detecting abnormally high value odds where bookmaker pricing deviates.
 */
function scoreEvaluation(ev: GameEvaluation, usedLeagues: Set<string>): number {
  const pick = ev.bestPick;
  if (!pick) return -Infinity;

  const game = ev.game;
  const ideal = 1.15;
  const oddScore = 1 / (1 + Math.abs(pick.odd - ideal) * 6);
  const idBonus = pick.marketId && pick.outcomeId ? 0.3 : 0;

  // Base market safety ranking
  const marketScores: Record<string, number> = {
    'Double Chance': 0.30,
    'Home Win': 0.22,
    'Over 0.5': 0.22,
    'Under 3.5': 0.22,
    'Under 4.5': 0.20,
    'Over 1.5': 0.18,
    'BTTS': 0.16,
    'Away Win': 0.12,
  };
  const marketBonus = marketScores[pick.marketName] || 0.15;

  // 1. Head-to-Head (H2H) analysis (up to 5 recent relevant matches)
  let h2hScore = 0;
  if (game.h2hRecent5 && game.h2hRecent5.length > 0) {
    // Relevance filter: ignore obsolete historical matches (relevance flag)
    const relevantH2H = game.h2hRecent5.filter((m) => m.relevant);
    if (relevantH2H.length > 0) {
      const normHome = normalizeTeamName(game.homeTeam);
      let homeWins = 0;
      let awayWins = 0;
      let draws = 0;
      for (const m of relevantH2H) {
        const mHome = normalizeTeamName(m.homeTeam);
        const homeIsCurrentHome = mHome.includes(normHome) || normHome.includes(mHome);
        if (m.home_score > m.away_score) {
          if (homeIsCurrentHome) homeWins++; else awayWins++;
        } else if (m.away_score > m.home_score) {
          if (homeIsCurrentHome) awayWins++; else homeWins++;
        } else {
          draws++;
        }
      }
      const count = relevantH2H.length;
      if (pick.marketName === 'Home Win' || pick.pick === '1' || pick.pick === '1X') {
        h2hScore = ((homeWins + (pick.pick === '1X' ? draws * 0.7 : 0)) / count) * 0.45;
      } else if (pick.marketName === 'Away Win' || pick.pick === '2' || pick.pick === 'X2') {
        h2hScore = ((awayWins + (pick.pick === 'X2' ? draws * 0.7 : 0)) / count) * 0.45;
      } else if (pick.marketName.includes('Over') || pick.marketName === 'BTTS') {
        const totalGoals = relevantH2H.reduce((acc, m) => acc + m.home_score + m.away_score, 0);
        const avgGoals = totalGoals / count;
        h2hScore = avgGoals >= 2.0 ? 0.25 : -0.1;
      }
    }
  }

  // 2. Educated Fallback: Form edge, goal momentum & non-mathematical team advantage
  const homeAdvantage = 0.12; // non-mathematical team advantage (home turf)
  const formEdge = game.insights?.formEdge ?? 0.5;
  let formBonus = 0;
  if (pick.marketName === 'Home Win' || pick.pick === '1X') {
    formBonus = (formEdge - 0.5 + homeAdvantage) * 0.5;
  } else if (pick.marketName === 'Away Win' || pick.pick === 'X2') {
    formBonus = (0.5 - formEdge) * 0.5;
  }

  // 3. Favoritism Scheme & Value Odds Detection
  // Check if bookmaker pricing deviates favorably from recent performance trends
  let valueBonus = 0;
  const impliedProb = 1 / pick.odd;
  const estimatedProb = 0.5 + (formEdge - 0.5) * 0.4 + (h2hScore > 0 ? 0.1 : 0);
  if (estimatedProb > impliedProb + 0.12 && pick.odd >= 1.25) {
    game.abnormalOddsFlag = true;
    valueBonus = 0.35; // Value pick boost
  }

  // Cashout availability preference
  const cashoutBonus = game.cashoutAvailable ? 0.12 : 0;

  const league = (game.league || '').toLowerCase();
  const diversity = usedLeagues.has(league) ? -0.35 : 0.18;
  const jitter = Math.random() * 0.05;

  return oddScore + idBonus + marketBonus + h2hScore + formBonus + valueBonus + cashoutBonus + diversity + jitter;
}

/**
 * AI-style selection: ranks eligible games by score, picks top N with league diversity.
 * Skips gameIds already on the slip when excludeGameIds is provided.
 */
export function pickSmartSelections(
  evaluations: GameEvaluation[],
  count: number,
  excludeGameIds: Set<string> | Set<unknown> = new Set()
): SelectedPick[] {
  if (evaluations.length === 0 || count <= 0) return [];

  const pool = evaluations.filter(
    (ev) => ev.bestPick && !excludeGameIds.has(ev.game.id)
  );
  if (pool.length === 0) return [];

  const selected: SelectedPick[] = [];
  const usedLeagues = new Set<string>();
  const remaining = [...pool];

  while (selected.length < count && remaining.length > 0) {
    let bestIdx = 0;
    let bestScore = -Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const s = scoreEvaluation(remaining[i], usedLeagues);
      if (s > bestScore) {
        bestScore = s;
        bestIdx = i;
      }
    }
    const chosen = remaining.splice(bestIdx, 1)[0];
    if (chosen.bestPick) {
      selected.push(chosen.bestPick);
      usedLeagues.add((chosen.game.league || '').toLowerCase());
    }
  }

  return selected;
}

/**
 * Merge new picks into the slip without duplicating the same match (gameId).
 */
export function mergePicksIntoSlip(
  existing: SelectedPick[],
  incoming: SelectedPick[]
): SelectedPick[] {
  const byGame = new Map<string, SelectedPick>();
  for (const p of existing) byGame.set(p.gameId, p);
  for (const p of incoming) {
    if (!byGame.has(p.gameId)) byGame.set(p.gameId, p);
  }
  return Array.from(byGame.values());
}

/**
 * Computes accumulator total odds from selected picks.
 */
export function calculateAccumulatorOdds(picks: SelectedPick[]): number {
  if (picks.length === 0) return 1.0;
  const raw = picks.reduce((acc, curr) => acc * curr.odd, 1.0);
  return Math.round(raw * 100) / 100;
}

/**
 * Rates a pick's accumulator quality / safety.
 * Higher score = safer, higher-preference banker leg.
 * Lower score = riskier, more volatile leg that a bettor can "do without".
 */
export function scorePickPreference(pick: SelectedPick): number {
  const ideal = 1.15;
  const oddDistance = Math.abs(pick.odd - ideal);
  const oddScore = 1 / (1 + oddDistance * 6);
  const bookableBonus = pick.marketId && pick.outcomeId ? 0.3 : 0;
  const marketScores: Record<string, number> = {
    'Double Chance': 0.45,
    'Over 0.5': 0.4,
    'Under 3.5': 0.35,
    'Home Win': 0.25,
    'Under 4.5': 0.25,
    'Over 1.5': 0.2,
    'BTTS': 0.15,
    'Away Win': 0.1,
  };
  const marketScore = marketScores[pick.marketName] || 0.15;
  return oddScore + bookableBonus + marketScore;
}

/**
 * Remove N "least preferred" (highest risk / lowest quality) picks.
 * Discards the games the bettor can "do without", retaining the safest bankers.
 */
export function removeLeastPreferredPicks(
  picks: SelectedPick[],
  countToRemove: number
): SelectedPick[] {
  if (countToRemove <= 0) return picks;
  if (picks.length <= countToRemove) return [];

  // Score each pick keeping track of original index
  const scored = picks.map((p, originalIdx) => ({
    pick: p,
    score: scorePickPreference(p),
    originalIdx,
  }));

  // Sort ascending by score so the weakest / least preferred are first
  scored.sort((a, b) => a.score - b.score);

  // Take the indices of the countToRemove least preferred picks
  const toRemoveIndices = new Set(scored.slice(0, countToRemove).map((item) => item.originalIdx));

  // Return the remaining picks in their original order
  return picks.filter((_, idx) => !toRemoveIndices.has(idx));
}

