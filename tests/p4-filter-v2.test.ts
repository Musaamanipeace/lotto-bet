import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TEMPLATES,
  createDefaultFilterStateV2,
  migrateFilterState,
} from '../src/lib/filter-state';
import { evaluateAndFilterGames } from '../src/lib/filterEngine';
import { DEFAULT_FILTER_CRITERIA } from '../src/lib/constants';
import { StandardGame } from '../src/types';

const FUTURE_ISO = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

function makeSampleGames(): StandardGame[] {
  return [
    {
      id: 'fb-1',
      eventId: 'sr:match:1001',
      sport: 'football',
      homeTeam: 'Arsenal',
      awayTeam: 'Chelsea',
      league: 'Premier League',
      kickoffTime: FUTURE_ISO,
      status: 'SCHEDULED',
      bookies: ['sportybet:ke'],
      markets: {
        homeWin: { odd: 1.75, pick: '1' },
        draw: { odd: 3.6, pick: 'X' },
        awayWin: { odd: 4.5, pick: '2' },
        doubleChance: [
          { pick: '1X', odd: 1.18 },
          { pick: '12', odd: 1.28 },
          { pick: 'X2', odd: 2.05 },
        ],
        overUnder: [
          { pick: 'Over 0.5', odd: 1.05 },
          { pick: 'Over 1.5', odd: 1.24 },
          { pick: 'Under 3.5', odd: 1.38 },
          { pick: 'Under 4.5', odd: 1.15 },
        ],
        btts: [
          { pick: 'GG', odd: 1.72 },
          { pick: 'NG', odd: 2.05 },
        ],
      },
    },
    {
      id: 'tn-1',
      eventId: 'sr:match:1002',
      sport: 'tennis',
      homeTeam: 'Alcaraz, Carlos',
      awayTeam: 'Sinner, Jannik',
      league: 'ATP Tour',
      kickoffTime: FUTURE_ISO,
      status: 'SCHEDULED',
      bookies: ['sportybet:ke'],
      markets: {
        homeWin: { odd: 1.85, pick: '1' },
        awayWin: { odd: 1.95, pick: '2' },
      },
      parsedMarkets: [
        {
          sport: 'tennis',
          marketId: '186',
          desc: 'Winner',
          kind: 'match_winner',
          period: 'ft',
          signalOnly: false,
          specifier: null,
          specifierMap: {},
          line: null,
          marginFreePair: true,
          outcomes: [
            { outcomeId: '4', label: 'Alcaraz, Carlos', odd: 1.85, isActive: true, impliedProb: 0.513 },
            { outcomeId: '5', label: 'Sinner, Jannik', odd: 1.95, isActive: true, impliedProb: 0.487 },
          ],
        },
        {
          sport: 'tennis',
          marketId: '189',
          desc: 'Total games',
          kind: 'over_under',
          period: 'ft',
          signalOnly: false,
          specifier: 'total=22.5',
          specifierMap: { total: '22.5' },
          line: 22.5,
          marginFreePair: true,
          outcomes: [
            { outcomeId: '12', label: 'Over 22.5', odd: 1.82, isActive: true, impliedProb: 0.51 },
            { outcomeId: '13', label: 'Under 22.5', odd: 1.94, isActive: true, impliedProb: 0.49 },
          ],
        },
      ],
    },
    {
      id: 'bb-1',
      eventId: 'sr:match:1003',
      sport: 'basketball',
      homeTeam: 'Boston Celtics',
      awayTeam: 'Miami Heat',
      league: 'NBA',
      kickoffTime: FUTURE_ISO,
      status: 'SCHEDULED',
      bookies: ['sportybet:ke'],
      markets: {
        homeWin: { odd: 1.42, pick: '1' },
        awayWin: { odd: 2.85, pick: '2' },
      },
      parsedMarkets: [
        {
          sport: 'basketball',
          marketId: '219',
          desc: 'Winner (incl. OT)',
          kind: 'match_winner',
          period: 'ft',
          signalOnly: false,
          specifier: null,
          specifierMap: {},
          line: null,
          marginFreePair: true,
          outcomes: [
            { outcomeId: '4', label: 'Boston Celtics', odd: 1.42, isActive: true, impliedProb: 0.667 },
            { outcomeId: '5', label: 'Miami Heat', odd: 2.85, isActive: true, impliedProb: 0.333 },
          ],
        },
        {
          sport: 'basketball',
          marketId: '225',
          desc: 'Total (incl. OT)',
          kind: 'over_under',
          period: 'ft',
          signalOnly: false,
          specifier: 'total=215.5',
          specifierMap: { total: '215.5' },
          line: 215.5,
          marginFreePair: true,
          outcomes: [
            { outcomeId: '12', label: 'Over 215.5', odd: 1.88, isActive: true, impliedProb: 0.5 },
            { outcomeId: '13', label: 'Under 215.5', odd: 1.88, isActive: true, impliedProb: 0.5 },
          ],
        },
        {
          sport: 'basketball',
          marketId: '236',
          desc: '1st quarter - total',
          kind: 'over_under',
          period: 'q1',
          signalOnly: false,
          specifier: 'quarternr=1|total=54.5',
          specifierMap: { quarternr: '1', total: '54.5' },
          line: 54.5,
          marginFreePair: true,
          outcomes: [
            { outcomeId: '12', label: 'Over 54.5', odd: 1.85, isActive: true, impliedProb: 0.5 },
            { outcomeId: '13', label: 'Under 54.5', odd: 1.85, isActive: true, impliedProb: 0.5 },
          ],
        },
      ],
    },
  ];
}

test('P4: createDefaultFilterStateV2 enables football, tennis, and basketball by default', () => {
  const def = createDefaultFilterStateV2();
  assert.equal(def.filterVersion, 2);
  assert.equal(def.sports.football.enabled, true);
  assert.equal(def.sports.tennis.enabled, true);
  assert.equal(def.sports.basketball.enabled, true);
});

test('P4: migrateFilterState converts legacy v1 criteria with tennis and basketball OFF', () => {
  const migrated = migrateFilterState({
    ...DEFAULT_FILTER_CRITERIA,
    dcMin: 1.05,
    dcMax: 1.40,
    enableDc12: false,
  });
  assert.equal(migrated.filterVersion, 2);
  assert.equal(migrated.sports.football.enabled, true);
  assert.equal(migrated.sports.tennis.enabled, false);
  assert.equal(migrated.sports.basketball.enabled, false);
  assert.equal(migrated.sports.football.cards.double_chance.subs['1X'].low, 1.05);
  assert.equal(migrated.sports.football.cards.double_chance.subs['1X'].high, 1.40);
  assert.equal(migrated.sports.football.cards.double_chance.subs['12'].enabled, false);
});

test('P4: per-sub-selection independent ranges filter each outcome separately', () => {
  const state = createDefaultFilterStateV2({ enableTennis: false, enableBasketball: false });
  // Disable other cards so only Double Chance picks appear
  for (const key of Object.keys(state.sports.football.cards)) {
    state.sports.football.cards[key].enabled = key === 'double_chance';
  }
  state.sports.football.cards.double_chance.subs['1X'] = { enabled: true, low: 1.05, high: 1.25 };
  state.sports.football.cards.double_chance.subs['12'] = { enabled: true, low: 1.35, high: 1.90 }; // 1.28 is outside!
  state.sports.football.cards.double_chance.subs['X2'] = { enabled: true, low: 1.95, high: 2.20 }; // 2.05 is inside!

  const evals = evaluateAndFilterGames(makeSampleGames(), state);
  assert.equal(evals.length, 1);
  const picks = evals[0].eligiblePicks.map((p) => p.pick);
  assert.deepEqual(picks, ['1X', 'X2']);
});

test('P4: sport toggle switches exclude disabled sports and lineMin/lineMax filter totals', () => {
  const state = createDefaultFilterStateV2();
  // Exclude tennis via toggle
  state.sports.tennis.enabled = false;
  // Require basketball Q1 line >= 56.0 so 54.5 drops out
  state.sports.basketball.cards.q1_total.lineMin = 56.0;

  const evals = evaluateAndFilterGames(makeSampleGames(), state);
  const sports = evals.map((e) => e.game.sport);
  assert.ok(sports.includes('football'));
  assert.ok(!sports.includes('tennis'));
  assert.ok(sports.includes('basketball'));

  const bbEval = evals.find((e) => e.game.sport === 'basketball')!;
  const q1Picks = bbEval.eligiblePicks.filter((p) => p.cardKey === 'q1_total');
  assert.equal(q1Picks.length, 0);
});

test('P4: built-in templates preserve legacy football behaviour with tennis/basketball disabled', () => {
  assert.equal(DEFAULT_TEMPLATES.length, 5);
  const goalFeast = DEFAULT_TEMPLATES.find((t) => t.id === 'tpl_goal_feast')!;
  const evals = evaluateAndFilterGames(makeSampleGames(), goalFeast.filter);
  assert.equal(evals.length, 1);
  assert.equal(evals[0].game.sport, 'football');
  assert.ok(evals[0].eligiblePicks.some((p) => p.pick === 'Over 1.5'));
  assert.ok(evals[0].eligiblePicks.some((p) => p.pick === 'GG'));
});
