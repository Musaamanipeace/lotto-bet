import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DISPLAY_FILTER,
  DEFAULT_TEMPLATES,
  createDefaultFilterStateV2,
} from '../src/lib/filter-state';
import { applyDisplayFilters } from '../src/lib/filterEngine';
import { StandardGame } from '../src/types';

const FUTURE_ISO = new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString();

function makeMultiSportGames(): StandardGame[] {
  return [
    {
      id: 'fb-display-1',
      eventId: 'sr:match:2001',
      sport: 'football',
      homeTeam: 'Inter Milan',
      awayTeam: 'Napoli',
      league: 'Serie A',
      kickoffTime: FUTURE_ISO,
      status: 'SCHEDULED',
      bookies: ['sportybet:ke'],
      markets: {
        homeWin: { odd: 1.95, pick: '1' },
        doubleChance: [{ pick: '1X', odd: 1.22 }],
        btts: [{ pick: 'GG', odd: 1.78 }],
      },
    },
    {
      id: 'bb-display-1',
      eventId: 'sr:match:2002',
      sport: 'basketball',
      homeTeam: 'Denver Nuggets',
      awayTeam: 'LA Lakers',
      league: 'NBA',
      kickoffTime: FUTURE_ISO,
      status: 'SCHEDULED',
      bookies: ['sportybet:ke'],
      markets: {
        homeWin: { odd: 1.55, pick: '1' },
        awayWin: { odd: 2.45, pick: '2' },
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
            { outcomeId: '4', label: 'Denver Nuggets', odd: 1.55, isActive: true, impliedProb: 0.61 },
            { outcomeId: '5', label: 'LA Lakers', odd: 2.45, isActive: true, impliedProb: 0.39 },
          ],
        },
        {
          sport: 'basketball',
          marketId: '225',
          desc: 'Total (incl. OT)',
          kind: 'over_under',
          period: 'ft',
          signalOnly: false,
          specifier: 'total=220.5',
          specifierMap: { total: '220.5' },
          line: 220.5,
          marginFreePair: true,
          outcomes: [
            { outcomeId: '12', label: 'Over 220.5', odd: 1.90, isActive: true, impliedProb: 0.5 },
            { outcomeId: '13', label: 'Under 220.5', odd: 1.90, isActive: true, impliedProb: 0.5 },
          ],
        },
        {
          sport: 'basketball',
          marketId: '225',
          desc: 'Total (incl. OT)',
          kind: 'over_under',
          period: 'ft',
          signalOnly: false,
          specifier: 'total=224.5',
          specifierMap: { total: '224.5' },
          line: 224.5,
          marginFreePair: true,
          outcomes: [
            { outcomeId: '12', label: 'Over 224.5', odd: 2.15, isActive: true, impliedProb: 0.44 },
            { outcomeId: '13', label: 'Under 224.5', odd: 1.70, isActive: true, impliedProb: 0.56 },
          ],
        },
      ],
    },
  ];
}

test('P5: applyDisplayFilters narrows view by sport without mutating saved state', () => {
  const saved = createDefaultFilterStateV2();
  const snapshotBefore = JSON.stringify(saved);

  const onlyBasketball = applyDisplayFilters(
    makeMultiSportGames(),
    saved,
    { ...DEFAULT_DISPLAY_FILTER, sport: 'basketball' },
    DEFAULT_TEMPLATES
  );
  assert.equal(onlyBasketball.length, 1);
  assert.equal(onlyBasketball[0].game.sport, 'basketball');
  assert.equal(JSON.stringify(saved), snapshotBefore);
});

test('P5: applyDisplayFilters supports card:<sport>:<cardKey> and oddsMin/oddsMax display filtering', () => {
  const saved = createDefaultFilterStateV2();
  const gameTotalOnly = applyDisplayFilters(
    makeMultiSportGames(),
    saved,
    { ...DEFAULT_DISPLAY_FILTER, filterKey: 'card:basketball:game_total', oddsMin: 1.85, oddsMax: 2.0 },
    DEFAULT_TEMPLATES
  );
  assert.equal(gameTotalOnly.length, 1);
  assert.equal(gameTotalOnly[0].eligiblePicks.length, 2); // Over 220.5 @ 1.90, Under 220.5 @ 1.90
  assert.ok(gameTotalOnly[0].eligiblePicks.every((p) => p.cardKey === 'game_total' && p.odd >= 1.85 && p.odd <= 2.0));
});

test('P5: applyDisplayFilters keeps uncapped multiple lines per game total', () => {
  const saved = createDefaultFilterStateV2();
  const allGameTotals = applyDisplayFilters(
    makeMultiSportGames(),
    saved,
    { ...DEFAULT_DISPLAY_FILTER, filterKey: 'card:basketball:game_total' },
    DEFAULT_TEMPLATES
  );
  assert.equal(allGameTotals.length, 1);
  // Both 220.5 (Over/Under) and 224.5 (Over/Under) => 4 picks uncapped
  assert.equal(allGameTotals[0].eligiblePicks.length, 4);
});

test('P5: applyDisplayFilters applies template:<id> to display only without mutating saved filters', () => {
  const saved = createDefaultFilterStateV2();
  const snapshotBefore = JSON.stringify(saved);

  const bttsDisplay = applyDisplayFilters(
    makeMultiSportGames(),
    saved,
    { ...DEFAULT_DISPLAY_FILTER, filterKey: 'template:tpl_btts_gg' },
    DEFAULT_TEMPLATES
  );
  assert.equal(bttsDisplay.length, 1);
  assert.equal(bttsDisplay[0].game.id, 'fb-display-1');
  assert.deepEqual(bttsDisplay[0].eligiblePicks.map((p) => p.pick), ['GG']);
  assert.equal(saved.sports.basketball.enabled, true);
  assert.equal(JSON.stringify(saved), snapshotBefore);
});
