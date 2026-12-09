import {
  CardState,
  FilterCriteria,
  FilterStateV2,
  FilterTemplate,
  Sport,
  SportFilter,
  SubState,
} from '@/types';
import { DEFAULT_FILTER_CRITERIA } from './constants';

export interface CardSubMeta {
  key: string;
  label: string;
  defaultLow: number;
  defaultHigh: number;
  minBound: number;
  maxBound: number;
}

export interface SportCardMeta {
  sport: Sport;
  cardKey: string;
  title: string;
  displayLabel: string;
  supportsLineRange?: boolean;
  subs: CardSubMeta[];
}

export const SPORT_CARD_META: SportCardMeta[] = [
  // Football
  {
    sport: 'football',
    cardKey: 'double_chance',
    title: 'Double Chance (1X, 12, X2)',
    displayLabel: 'Football Double Chance',
    subs: [
      { key: '1X', label: '1X (Home/Draw)', defaultLow: 1.0, defaultHigh: 2.0, minBound: 1.0, maxBound: 5.0 },
      { key: '12', label: '12 (Home/Away)', defaultLow: 1.0, defaultHigh: 2.0, minBound: 1.0, maxBound: 5.0 },
      { key: 'X2', label: 'X2 (Draw/Away)', defaultLow: 1.0, defaultHigh: 2.0, minBound: 1.0, maxBound: 5.0 },
    ],
  },
  {
    sport: 'football',
    cardKey: 'home_win',
    title: 'Home Win (1)',
    displayLabel: 'Football Home Win',
    subs: [
      { key: '1', label: 'Home Win (1)', defaultLow: 1.0, defaultHigh: 3.0, minBound: 1.0, maxBound: 10.0 },
    ],
  },
  {
    sport: 'football',
    cardKey: 'away_win',
    title: 'Away Win (2)',
    displayLabel: 'Football Away Win',
    subs: [
      { key: '2', label: 'Away Win (2)', defaultLow: 1.0, defaultHigh: 3.0, minBound: 1.0, maxBound: 10.0 },
    ],
  },
  {
    sport: 'football',
    cardKey: 'over_goals',
    title: 'Over Goals',
    displayLabel: 'Football Over Goals',
    subs: [
      { key: 'over_0.5', label: 'Over 0.5', defaultLow: 1.01, defaultHigh: 3.0, minBound: 1.01, maxBound: 10.0 },
      { key: 'over_1.5', label: 'Over 1.5', defaultLow: 1.01, defaultHigh: 3.0, minBound: 1.01, maxBound: 10.0 },
    ],
  },
  {
    sport: 'football',
    cardKey: 'under_goals',
    title: 'Under Goals',
    displayLabel: 'Football Under Goals',
    subs: [
      { key: 'under_3.5', label: 'Under 3.5', defaultLow: 1.01, defaultHigh: 3.0, minBound: 1.01, maxBound: 10.0 },
      { key: 'under_4.5', label: 'Under 4.5', defaultLow: 1.01, defaultHigh: 3.0, minBound: 1.01, maxBound: 10.0 },
    ],
  },
  {
    sport: 'football',
    cardKey: 'btts',
    title: 'BTTS (GG / NGG)',
    displayLabel: 'Football BTTS',
    subs: [
      { key: 'GG', label: 'GG (Yes)', defaultLow: 1.01, defaultHigh: 3.0, minBound: 1.01, maxBound: 10.0 },
      { key: 'NGG', label: 'NGG (No)', defaultLow: 1.01, defaultHigh: 3.0, minBound: 1.01, maxBound: 10.0 },
    ],
  },

  // Tennis
  {
    sport: 'tennis',
    cardKey: 'match_winner',
    title: 'Match Winner',
    displayLabel: 'Tennis Match Winner',
    subs: [
      { key: 'player_1', label: 'Player 1', defaultLow: 1.01, defaultHigh: 5.0, minBound: 1.01, maxBound: 10.0 },
      { key: 'player_2', label: 'Player 2', defaultLow: 1.01, defaultHigh: 5.0, minBound: 1.01, maxBound: 10.0 },
    ],
  },
  {
    sport: 'tennis',
    cardKey: 'total_games',
    title: 'Total Games',
    displayLabel: 'Tennis Total Games',
    supportsLineRange: true,
    subs: [
      { key: 'over', label: 'Over', defaultLow: 1.01, defaultHigh: 5.0, minBound: 1.01, maxBound: 10.0 },
      { key: 'under', label: 'Under', defaultLow: 1.01, defaultHigh: 5.0, minBound: 1.01, maxBound: 10.0 },
    ],
  },

  // Basketball
  {
    sport: 'basketball',
    cardKey: 'moneyline',
    title: 'Moneyline (incl. OT)',
    displayLabel: 'Basketball Moneyline (incl. OT)',
    subs: [
      { key: 'home', label: 'Home', defaultLow: 1.01, defaultHigh: 5.0, minBound: 1.01, maxBound: 10.0 },
      { key: 'away', label: 'Away', defaultLow: 1.01, defaultHigh: 5.0, minBound: 1.01, maxBound: 10.0 },
    ],
  },
  {
    sport: 'basketball',
    cardKey: 'game_total',
    title: 'Game Total (incl. OT)',
    displayLabel: 'Basketball Game Total',
    supportsLineRange: true,
    subs: [
      { key: 'over', label: 'Over', defaultLow: 1.01, defaultHigh: 5.0, minBound: 1.01, maxBound: 10.0 },
      { key: 'under', label: 'Under', defaultLow: 1.01, defaultHigh: 5.0, minBound: 1.01, maxBound: 10.0 },
    ],
  },
  {
    sport: 'basketball',
    cardKey: 'q1_total',
    title: '1st Quarter Total',
    displayLabel: 'Basketball 1st quarter total',
    supportsLineRange: true,
    subs: [
      { key: 'over', label: 'Over', defaultLow: 1.01, defaultHigh: 5.0, minBound: 1.01, maxBound: 10.0 },
      { key: 'under', label: 'Under', defaultLow: 1.01, defaultHigh: 5.0, minBound: 1.01, maxBound: 10.0 },
    ],
  },
  {
    sport: 'basketball',
    cardKey: 'q2_total',
    title: '2nd Quarter Total',
    displayLabel: 'Basketball 2nd quarter total',
    supportsLineRange: true,
    subs: [
      { key: 'over', label: 'Over', defaultLow: 1.01, defaultHigh: 5.0, minBound: 1.01, maxBound: 10.0 },
      { key: 'under', label: 'Under', defaultLow: 1.01, defaultHigh: 5.0, minBound: 1.01, maxBound: 10.0 },
    ],
  },
  {
    sport: 'basketball',
    cardKey: 'q3_total',
    title: '3rd Quarter Total',
    displayLabel: 'Basketball 3rd quarter total',
    supportsLineRange: true,
    subs: [
      { key: 'over', label: 'Over', defaultLow: 1.01, defaultHigh: 5.0, minBound: 1.01, maxBound: 10.0 },
      { key: 'under', label: 'Under', defaultLow: 1.01, defaultHigh: 5.0, minBound: 1.01, maxBound: 10.0 },
    ],
  },
  {
    sport: 'basketball',
    cardKey: 'q4_total',
    title: '4th Quarter Total',
    displayLabel: 'Basketball 4th quarter total',
    supportsLineRange: true,
    subs: [
      { key: 'over', label: 'Over', defaultLow: 1.01, defaultHigh: 5.0, minBound: 1.01, maxBound: 10.0 },
      { key: 'under', label: 'Under', defaultLow: 1.01, defaultHigh: 5.0, minBound: 1.01, maxBound: 10.0 },
    ],
  },
  {
    sport: 'basketball',
    cardKey: 'h1_total',
    title: '1st Half Total',
    displayLabel: 'Basketball 1st half total',
    supportsLineRange: true,
    subs: [
      { key: 'over', label: 'Over', defaultLow: 1.01, defaultHigh: 5.0, minBound: 1.01, maxBound: 10.0 },
      { key: 'under', label: 'Under', defaultLow: 1.01, defaultHigh: 5.0, minBound: 1.01, maxBound: 10.0 },
    ],
  },
  {
    sport: 'basketball',
    cardKey: 'h2_total',
    title: '2nd Half Total',
    displayLabel: 'Basketball 2nd half total',
    supportsLineRange: true,
    subs: [
      { key: 'over', label: 'Over', defaultLow: 1.01, defaultHigh: 5.0, minBound: 1.01, maxBound: 10.0 },
      { key: 'under', label: 'Under', defaultLow: 1.01, defaultHigh: 5.0, minBound: 1.01, maxBound: 10.0 },
    ],
  },
];

function buildDefaultSportCards(sport: Sport): Record<string, CardState> {
  const cards: Record<string, CardState> = {};
  for (const meta of SPORT_CARD_META) {
    if (meta.sport !== sport) continue;
    const subs: Record<string, SubState> = {};
    for (const s of meta.subs) {
      subs[s.key] = {
        enabled: true,
        low: s.defaultLow,
        high: s.defaultHigh,
      };
    }
    cards[meta.cardKey] = { enabled: true, subs };
  }
  return cards;
}

export function createDefaultFilterStateV2(options: { enableTennis?: boolean; enableBasketball?: boolean } = {}): FilterStateV2 {
  return {
    selectedCompany: DEFAULT_FILTER_CRITERIA.selectedCompany,
    cashoutOnly: DEFAULT_FILTER_CRITERIA.cashoutOnly,
    timeframeHours: DEFAULT_FILTER_CRITERIA.timeframeHours,
    pickCount: DEFAULT_FILTER_CRITERIA.pickCount,
    searchQuery: DEFAULT_FILTER_CRITERIA.searchQuery,
    selectedLeague: DEFAULT_FILTER_CRITERIA.selectedLeague,
    requireFullMarketData: DEFAULT_FILTER_CRITERIA.requireFullMarketData,
    pickingStrategy: DEFAULT_FILTER_CRITERIA.pickingStrategy,
    sports: {
      football: {
        enabled: true,
        cards: buildDefaultSportCards('football'),
      },
      tennis: {
        enabled: options.enableTennis ?? true,
        cards: buildDefaultSportCards('tennis'),
      },
      basketball: {
        enabled: options.enableBasketball ?? true,
        cards: buildDefaultSportCards('basketball'),
      },
    },
    filterVersion: 2,
  };
}

export const DEFAULT_FILTER_STATE_V2: FilterStateV2 = createDefaultFilterStateV2();

export function isFilterStateV2(val: unknown): val is FilterStateV2 {
  return Boolean(
    val &&
      typeof val === 'object' &&
      (val as { filterVersion?: number }).filterVersion === 2 &&
      (val as { sports?: unknown }).sports
  );
}

function normalizeCardState(existing: CardState | undefined, fallback: CardState): CardState {
  if (!existing) return fallback;
  const subs: Record<string, SubState> = {};
  for (const [k, defSub] of Object.entries(fallback.subs)) {
    const rawSub = existing.subs?.[k];
    subs[k] = rawSub
      ? {
          enabled: rawSub.enabled !== false,
          low: Number.isFinite(rawSub.low) ? rawSub.low : defSub.low,
          high: Number.isFinite(rawSub.high) ? rawSub.high : defSub.high,
        }
      : { ...defSub };
  }
  return {
    enabled: existing.enabled !== false,
    subs,
    lineMin: existing.lineMin,
    lineMax: existing.lineMax,
  };
}

/**
 * Migrates v1 FilterCriteria OR older partial shapes into FilterStateV2.
 * Old saved state and old templates convert with tennis and basketball OFF
 * so legacy football filters never unexpectedly pull in new sports.
 */
export function migrateFilterState(raw: unknown): FilterStateV2 {
  if (isFilterStateV2(raw)) {
    const def = createDefaultFilterStateV2();
    const sports: Record<Sport, SportFilter> = {
      football: {
        enabled: raw.sports.football?.enabled !== false,
        cards: {},
      },
      tennis: {
        enabled: raw.sports.tennis?.enabled !== false,
        cards: {},
      },
      basketball: {
        enabled: raw.sports.basketball?.enabled !== false,
        cards: {},
      },
    };
    for (const s of ['football', 'tennis', 'basketball'] as Sport[]) {
      for (const [cardKey, defCard] of Object.entries(def.sports[s].cards)) {
        sports[s].cards[cardKey] = normalizeCardState(raw.sports[s]?.cards?.[cardKey], defCard);
      }
    }
    return {
      selectedCompany: raw.selectedCompany || 'ALL',
      cashoutOnly: Boolean(raw.cashoutOnly),
      timeframeHours: raw.timeframeHours === undefined ? 24 : raw.timeframeHours,
      pickCount: Number.isFinite(raw.pickCount) ? raw.pickCount : 30,
      searchQuery: raw.searchQuery || '',
      selectedLeague: raw.selectedLeague || 'ALL',
      requireFullMarketData: Boolean(raw.requireFullMarketData),
      pickingStrategy: raw.pickingStrategy || 'ai',
      sports,
      filterVersion: 2,
    };
  }

  // Legacy v1 FilterCriteria conversion (tennis and basketball OFF)
  const v1 = (raw && typeof raw === 'object' ? raw : DEFAULT_FILTER_CRITERIA) as Partial<FilterCriteria>;
  const def = createDefaultFilterStateV2({ enableTennis: false, enableBasketball: false });

  const overLines = Array.isArray(v1.overGoalLines)
    ? v1.overGoalLines
    : v1.overGoalLine
      ? [v1.overGoalLine]
      : ['0.5', '1.5'];
  const underLines = Array.isArray(v1.underGoalLines)
    ? v1.underGoalLines
    : v1.underGoalLine
      ? [v1.underGoalLine]
      : ['3.5', '4.5'];
  const bttsSels = Array.isArray(v1.bttsSelections) ? v1.bttsSelections : ['GG', 'NGG'];

  const dcMin = v1.dcMin ?? 1.0;
  const dcMax = v1.dcMax ?? 2.0;
  const hwMin = v1.homeWinMin ?? 1.0;
  const hwMax = v1.homeWinMax ?? 3.0;
  const awMin = v1.awayWinMin ?? 1.0;
  const awMax = v1.awayWinMax ?? 3.0;
  const oMin = v1.overMin ?? 1.01;
  const oMax = v1.overMax ?? 3.0;
  const uMin = v1.underMin ?? 1.01;
  const uMax = v1.underMax ?? 3.0;
  const bMin = v1.bttsMin ?? 1.01;
  const bMax = v1.bttsMax ?? 3.0;

  def.sports.football = {
    enabled: true,
    cards: {
      double_chance: {
        enabled: v1.enableDoubleChance !== false,
        subs: {
          '1X': { enabled: v1.enableDoubleChance !== false && v1.enableDc1X !== false, low: dcMin, high: dcMax },
          '12': { enabled: v1.enableDoubleChance !== false && v1.enableDc12 !== false, low: dcMin, high: dcMax },
          'X2': { enabled: v1.enableDoubleChance !== false && v1.enableDcX2 !== false, low: dcMin, high: dcMax },
        },
      },
      home_win: {
        enabled: v1.enableHomeWin !== false,
        subs: {
          '1': { enabled: v1.enableHomeWin !== false, low: hwMin, high: hwMax },
        },
      },
      away_win: {
        enabled: v1.enableAwayWin !== false,
        subs: {
          '2': { enabled: v1.enableAwayWin !== false, low: awMin, high: awMax },
        },
      },
      over_goals: {
        enabled: v1.enableOver !== false,
        subs: {
          'over_0.5': { enabled: v1.enableOver !== false && overLines.includes('0.5'), low: oMin, high: oMax },
          'over_1.5': { enabled: v1.enableOver !== false && overLines.includes('1.5'), low: oMin, high: oMax },
        },
      },
      under_goals: {
        enabled: v1.enableUnder !== false,
        subs: {
          'under_3.5': { enabled: v1.enableUnder !== false && underLines.includes('3.5'), low: uMin, high: uMax },
          'under_4.5': { enabled: v1.enableUnder !== false && underLines.includes('4.5'), low: uMin, high: uMax },
        },
      },
      btts: {
        enabled: v1.enableBtts !== false,
        subs: {
          GG: { enabled: v1.enableBtts !== false && bttsSels.includes('GG'), low: bMin, high: bMax },
          NGG: { enabled: v1.enableBtts !== false && bttsSels.includes('NGG'), low: bMin, high: bMax },
        },
      },
    },
  };

  return {
    ...def,
    selectedCompany: v1.selectedCompany || 'ALL',
    cashoutOnly: Boolean(v1.cashoutOnly),
    timeframeHours: v1.timeframeHours === undefined ? 24 : v1.timeframeHours,
    pickCount: Number.isFinite(v1.pickCount) ? Number(v1.pickCount) : 30,
    searchQuery: v1.searchQuery || '',
    selectedLeague: v1.selectedLeague || 'ALL',
    requireFullMarketData: Boolean(v1.requireFullMarketData),
    pickingStrategy: v1.pickingStrategy || 'ai',
  };
}

/**
 * Built-in football templates (5), preserved as FilterStateV2 with tennis & basketball off.
 */
export const DEFAULT_TEMPLATES: FilterTemplate[] = [
  {
    id: 'tpl_safe_accumulator',
    name: 'Safe Accumulator',
    isDefault: true,
    filter: migrateFilterState({
      ...DEFAULT_FILTER_CRITERIA,
      enableDoubleChance: true,
      enableDc1X: true,
      enableDc12: true,
      enableDcX2: true,
      dcMin: 1.01,
      dcMax: 1.35,
      enableHomeWin: false,
      enableAwayWin: false,
      enableOver: true,
      overGoalLines: ['0.5'],
      overMin: 1.01,
      overMax: 1.30,
      enableUnder: true,
      underGoalLines: ['4.5'],
      underMin: 1.01,
      underMax: 1.35,
      enableBtts: false,
    }),
  },
  {
    id: 'tpl_goal_feast',
    name: 'Goal Feast',
    isDefault: true,
    filter: migrateFilterState({
      ...DEFAULT_FILTER_CRITERIA,
      enableDoubleChance: false,
      enableHomeWin: false,
      enableAwayWin: false,
      enableOver: true,
      overGoalLines: ['1.5'],
      overMin: 1.15,
      overMax: 1.85,
      enableUnder: false,
      enableBtts: true,
      bttsSelections: ['GG'],
      bttsMin: 1.40,
      bttsMax: 2.30,
    }),
  },
  {
    id: 'tpl_tight_defense',
    name: 'Tight Defense',
    isDefault: true,
    filter: migrateFilterState({
      ...DEFAULT_FILTER_CRITERIA,
      enableDoubleChance: true,
      enableDc1X: true,
      enableDc12: false,
      enableDcX2: true,
      dcMin: 1.10,
      dcMax: 1.65,
      enableHomeWin: false,
      enableAwayWin: false,
      enableOver: false,
      enableUnder: true,
      underGoalLines: ['3.5', '4.5'],
      underMin: 1.05,
      underMax: 1.55,
      enableBtts: true,
      bttsSelections: ['NGG'],
      bttsMin: 1.50,
      bttsMax: 2.30,
    }),
  },
  {
    id: 'tpl_btts_gg',
    name: 'BTTS GG',
    isDefault: true,
    filter: migrateFilterState({
      ...DEFAULT_FILTER_CRITERIA,
      enableDoubleChance: false,
      enableHomeWin: false,
      enableAwayWin: false,
      enableOver: false,
      enableUnder: false,
      enableBtts: true,
      bttsSelections: ['GG'],
      bttsMin: 1.45,
      bttsMax: 2.20,
    }),
  },
  {
    id: 'tpl_home_fortress',
    name: 'Home Fortress',
    isDefault: true,
    filter: migrateFilterState({
      ...DEFAULT_FILTER_CRITERIA,
      enableDoubleChance: true,
      enableDc1X: true,
      enableDc12: false,
      enableDcX2: false,
      dcMin: 1.05,
      dcMax: 1.45,
      enableHomeWin: true,
      homeWinMin: 1.25,
      homeWinMax: 2.10,
      enableAwayWin: false,
      enableOver: false,
      enableUnder: false,
      enableBtts: false,
    }),
  },
];

export function subMatchesRange(sub: SubState | undefined, odd: number): boolean {
  if (!sub || !sub.enabled) return false;
  return odd >= sub.low && odd <= sub.high;
}

export function cardMatchesLine(card: CardState | undefined, line: number | null | undefined): boolean {
  if (!card) return false;
  if (line == null) return true;
  if (card.lineMin != null && Number.isFinite(card.lineMin) && line < card.lineMin) return false;
  if (card.lineMax != null && Number.isFinite(card.lineMax) && line > card.lineMax) return false;
  return true;
}

export function listActiveCardOptions(state: FilterStateV2): { value: string; label: string; sport: Sport; cardKey: string }[] {
  const options: { value: string; label: string; sport: Sport; cardKey: string }[] = [];
  for (const meta of SPORT_CARD_META) {
    const sportFilter = state.sports[meta.sport];
    if (!sportFilter?.enabled) continue;
    const card = sportFilter.cards[meta.cardKey];
    if (!card || card.enabled === false) continue;
    const hasActiveSub = Object.values(card.subs).some((s) => s.enabled);
    if (!hasActiveSub) continue;
    options.push({
      value: `card:${meta.sport}:${meta.cardKey}`,
      label: meta.displayLabel,
      sport: meta.sport,
      cardKey: meta.cardKey,
    });
  }
  return options;
}

export interface AvailableGamesDisplayFilter {
  sport: 'ALL' | Sport;
  filterKey: string; // 'ALL' | 'card:<sport>:<cardKey>' | 'template:<id>'
  oddsMin: number | null;
  oddsMax: number | null;
}

export const DEFAULT_DISPLAY_FILTER: AvailableGamesDisplayFilter = {
  sport: 'ALL',
  filterKey: 'ALL',
  oddsMin: null,
  oddsMax: null,
};
