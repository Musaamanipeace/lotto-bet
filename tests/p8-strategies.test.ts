import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateCandidateScorecard,
  ruleHighGoalVolume,
  ruleLowScoringPairing,
  ruleMustWinSide,
  ruleStrongHomeRecord,
  ruleTopSideAtHomeVsMidTable,
  runPickStrategy,
} from '../src/lib/strategies';
import { evaluateAndFilterGames, GameEvaluation } from '../src/lib/filterEngine';
import { createDefaultFilterStateV2 } from '../src/lib/filter-state';
import { parseOddsInstruction } from '../src/lib/targeting';
import { FdStandingsPayload } from '../src/lib/poissonModel';
import { DATA_STATE_LABELS } from '../src/lib/data-state';
import { StandardGame } from '../src/types';

function makeStandingsForRules(): FdStandingsPayload {
  const teams = [
    { id: 1, name: 'Leader FC', pts: 60, gfH: 30, gaH: 8, gfA: 24, gaA: 12, wonH: 10, drawH: 1, lostH: 1 },
    { id: 2, name: 'Chaser FC', pts: 57, gfH: 26, gaH: 10, gfA: 22, gaA: 12, wonH: 9, drawH: 2, lostH: 1 },
    { id: 3, name: 'Third FC', pts: 52, gfH: 22, gaH: 12, gfA: 18, gaA: 14, wonH: 7, drawH: 3, lostH: 2 },
    { id: 4, name: 'Fourth FC', pts: 50, gfH: 20, gaH: 13, gfA: 16, gaA: 15, wonH: 6, drawH: 4, lostH: 2 },
    { id: 5, name: 'Fifth FC', pts: 45, gfH: 19, gaH: 14, gfA: 15, gaA: 15, wonH: 6, drawH: 3, lostH: 3 },
    { id: 6, name: 'Sixth FC', pts: 41, gfH: 16, gaH: 14, gfA: 14, gaA: 16, wonH: 5, drawH: 4, lostH: 3 },
    { id: 7, name: 'Seventh FC', pts: 39, gfH: 15, gaH: 15, gfA: 12, gaA: 16, wonH: 5, drawH: 3, lostH: 4 },
    { id: 8, name: 'Eighth FC', pts: 37, gfH: 14, gaH: 15, gfA: 11, gaA: 16, wonH: 4, drawH: 4, lostH: 4 },
    { id: 9, name: 'MidTable A', pts: 35, gfH: 14, gaH: 14, gfA: 12, gaA: 16, wonH: 4, drawH: 4, lostH: 4 },
    { id: 10, name: 'MidSafe B', pts: 33, gfH: 12, gaH: 13, gfA: 10, gaA: 14, wonH: 4, drawH: 3, lostH: 5 },
    { id: 11, name: 'Eleventh FC', pts: 30, gfH: 11, gaH: 14, gfA: 9, gaA: 15, wonH: 3, drawH: 4, lostH: 5 },
    { id: 12, name: 'Twelfth FC', pts: 29, gfH: 11, gaH: 15, gfA: 9, gaA: 16, wonH: 3, drawH: 3, lostH: 6 },
    { id: 13, name: 'GoalMachine FC', pts: 27, gfH: 28, gaH: 26, gfA: 24, gaA: 25, wonH: 4, drawH: 2, lostH: 6 },
    { id: 14, name: 'DefenseLow FC', pts: 26, gfH: 6, gaH: 7, gfA: 5, gaA: 8, wonH: 3, drawH: 6, lostH: 3 },
    { id: 15, name: 'BottomSafe FC', pts: 25, gfH: 10, gaH: 16, gfA: 8, gaA: 18, wonH: 3, drawH: 2, lostH: 7 },
    { id: 16, name: 'DefenseLow2 FC', pts: 20, gfH: 6, gaH: 8, gfA: 6, gaA: 9, wonH: 2, drawH: 5, lostH: 5 },
    { id: 17, name: 'RelZone FC', pts: 18, gfH: 9, gaH: 20, gfA: 7, gaA: 22, wonH: 2, drawH: 2, lostH: 8 },
    { id: 18, name: 'Last FC', pts: 15, gfH: 8, gaH: 22, gfA: 6, gaA: 24, wonH: 1, drawH: 2, lostH: 9 },
  ];
  return {
    competition: { code: 'PL', name: 'Premier League' },
    total: teams.map((t, i) => ({
      position: i + 1,
      team: { id: t.id, name: t.name },
      playedGames: 28,
      won: 10,
      draw: 5,
      lost: 13,
      points: t.pts,
      goalsFor: t.gfH + t.gfA,
      goalsAgainst: t.gaH + t.gaA,
    })),
    home: teams.map((t, i) => ({
      position: i + 1,
      team: { id: t.id, name: t.name },
      playedGames: 14,
      won: t.wonH,
      draw: t.drawH,
      lost: t.lostH,
      points: t.wonH * 3 + t.drawH,
      goalsFor: t.gfH,
      goalsAgainst: t.gaH,
    })),
    away: teams.map((t, i) => ({
      position: i + 1,
      team: { id: t.id, name: t.name },
      playedGames: 14,
      won: 4,
      draw: 4,
      lost: 6,
      points: 16,
      goalsFor: t.gfA,
      goalsAgainst: t.gaA,
    })),
    fetchedAt: new Date().toISOString(),
  };
}

function makeMixedGames(): StandardGame[] {
  const future = new Date(Date.now() + 4 * 3600_000).toISOString();
  return [
    {
      id: 'fb-high',
      sport: 'football',
      homeTeam: 'Leader FC',
      awayTeam: 'MidSafe B',
      league: 'England - Premier League',
      kickoffTime: future,
      status: 'SCHEDULED',
      bookies: ['sportybet:ke'],
      markets: {
        homeWin: { pick: '1', odd: 1.48 },
        doubleChance: [{ pick: '1X', odd: 1.12 }, { pick: '12', odd: 1.24 }, { pick: 'X2', odd: 2.35 }],
        overUnder: [{ pick: 'Over 0.5', odd: 1.03 }, { pick: 'Over 1.5', odd: 1.26 }, { pick: 'Under 3.5', odd: 1.42 }],
      },
    },
    {
      id: 'fb-anchor',
      sport: 'football',
      homeTeam: 'Chaser FC',
      awayTeam: 'GoalMachine FC',
      league: 'England - Premier League',
      kickoffTime: future,
      status: 'SCHEDULED',
      bookies: ['sportybet:ke'],
      markets: {
        homeWin: { pick: '1', odd: 2.15 },
        doubleChance: [{ pick: '1X', odd: 1.32 }],
        overUnder: [{ pick: 'Over 1.5', odd: 1.28 }],
      },
    },
    {
      id: 'tn-1',
      sport: 'tennis',
      homeTeam: 'Sinner, Jannik',
      awayTeam: 'Medvedev, Daniil',
      league: 'ATP Tour',
      kickoffTime: future,
      status: 'SCHEDULED',
      bookies: ['sportybet:ke'],
      markets: { homeWin: { pick: '1', odd: 1.45 }, awayWin: { pick: '2', odd: 2.65 } },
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
            { outcomeId: '4', label: 'Sinner, Jannik', odd: 1.45, isActive: true, impliedProb: 0.646 },
            { outcomeId: '5', label: 'Medvedev, Daniil', odd: 2.65, isActive: true, impliedProb: 0.354 },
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
            { outcomeId: '12', label: 'Over 22.5', odd: 1.92, isActive: true, impliedProb: 0.5 },
            { outcomeId: '13', label: 'Under 22.5', odd: 1.92, isActive: true, impliedProb: 0.5 },
          ],
        },
      ],
    },
    {
      id: 'bb-1',
      sport: 'basketball',
      homeTeam: 'Celtics',
      awayTeam: 'Knicks',
      league: 'NBA',
      kickoffTime: future,
      status: 'SCHEDULED',
      bookies: ['sportybet:ke'],
      markets: { homeWin: { pick: '1', odd: 1.38 }, awayWin: { pick: '2', odd: 2.95 } },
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
            { outcomeId: '4', label: 'Celtics', odd: 1.38, isActive: true, impliedProb: 0.68 },
            { outcomeId: '5', label: 'Knicks', odd: 2.95, isActive: true, impliedProb: 0.32 },
          ],
        },
        {
          sport: 'basketball',
          marketId: '225',
          desc: 'Total (incl. OT)',
          kind: 'over_under',
          period: 'ft',
          signalOnly: false,
          specifier: 'total=216.5',
          specifierMap: { total: '216.5' },
          line: 216.5,
          marginFreePair: true,
          outcomes: [
            { outcomeId: '12', label: 'Over 216.5', odd: 1.88, isActive: true, impliedProb: 0.5 },
            { outcomeId: '13', label: 'Under 216.5', odd: 1.88, isActive: true, impliedProb: 0.5 },
          ],
        },
      ],
    },
  ];
}

test('P8: All 5 football rules behave cleanly as pure functions and return Not available when standings missing', () => {
  const standings = makeStandingsForRules();

  assert.equal(ruleMustWinSide(standings, 'Chaser FC', 'MidSafe B').fires, true);
  assert.equal(ruleHighGoalVolume(standings, 'Leader FC', 'GoalMachine FC').fires, true);
  assert.equal(ruleTopSideAtHomeVsMidTable(standings, 'Leader FC', 'MidSafe B').fires, true);
  assert.equal(ruleStrongHomeRecord(standings, 'Leader FC').fires, true);
  assert.equal(ruleLowScoringPairing(standings, 'DefenseLow FC', 'DefenseLow2 FC').fires, true);

  // Missing data -> Not available, adds nothing
  assert.equal(ruleMustWinSide(null, 'A', 'B').status, 'Not available');
  assert.equal(ruleHighGoalVolume(null, 'A', 'B').fires, false);
});

test('P8: Unavailable stats provider is excluded (not zeroed) and shows Market-only, low information + tennis retirement note', () => {
  const games = makeMixedGames();
  const tn = games.find((g) => g.sport === 'tennis')!;
  const detail = evaluateCandidateScorecard(tn, {
    gameId: tn.id,
    sport: 'tennis',
    homeTeam: tn.homeTeam,
    awayTeam: tn.awayTeam,
    league: tn.league,
    kickoffTime: tn.kickoffTime,
    marketName: 'Match Winner',
    pick: '1',
    odd: 1.45,
    cardKey: 'match_winner',
  });
  assert.equal(detail.components.stats.available, false);
  assert.ok(detail.score > 0.3, 'Unavailable stats must not pull score to zero');
  assert.equal(detail.lowInfoLabel, 'Market-only, low information');
  assert.equal(detail.retirementNote, DATA_STATE_LABELS.RETIREMENT_NOTE);
});

test('P8: Barbell splits anchors & fillers respecting bonusMinLegOdds (1.20) and fillerMaxOdds (1.60)', () => {
  const evals = evaluateAndFilterGames(makeMixedGames(), createDefaultFilterStateV2());
  const res = runPickStrategy({
    strategy: 'barbell',
    evaluations: evals,
    count: 3,
  });

  assert.ok((res.anchorGameIds?.length || 0) >= 1);
  assert.ok((res.fillerGameIds?.length || 0) >= 1);
  for (const fid of res.fillerGameIds || []) {
    const leg = res.picks.find((p) => p.gameId === fid)!;
    assert.ok(leg.odd >= 1.20 && leg.odd <= 1.60, `Filler odd ${leg.odd} must respect [1.20, 1.60]`);
  }
  assert.ok(res.bonusNotice && res.bonusNotice.includes('estimated'));
});

test('P8: Best Pick per game returns 1 pick per game across mixed sports; 1.5 instruction never picks 1.03', () => {
  const evals: GameEvaluation[] = evaluateAndFilterGames(makeMixedGames(), createDefaultFilterStateV2());

  const bestRes = runPickStrategy({
    strategy: 'best_per_game',
    evaluations: evals,
    count: 4,
  });
  const gameIds = new Set(bestRes.picks.map((p) => p.gameId));
  assert.equal(gameIds.size, bestRes.picks.length);
  const sportsPresent = new Set(bestRes.picks.map((p) => p.sport));
  assert.ok(sportsPresent.has('football') && sportsPresent.has('tennis') && sportsPresent.has('basketball'));

  for (const st of ['autonomous', 'best_per_game'] as const) {
    const targeted = runPickStrategy({
      strategy: st,
      evaluations: evals,
      count: 2,
      oddsInstruction: parseOddsInstruction('pick a 1.5'),
    });
    assert.ok(targeted.picks.every((p) => p.odd >= 1.35));
  }
});
