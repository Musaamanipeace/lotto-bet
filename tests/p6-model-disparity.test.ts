import test from 'node:test';
import assert from 'node:assert/strict';
import { computeDisparityGapPts, evaluateDisparityFlag } from '../src/lib/criteria';
import { DATA_STATE_LABELS } from '../src/lib/data-state';
import {
  FdStandingsPayload,
  computePoissonFromStandings,
  createMemoryFdCache,
  diagnoseGameModel,
  estimateLegModel,
  mapLeagueToCompetitionCode,
  summarizeBetslipEstimates,
} from '../src/lib/poissonModel';
import { SelectedPick, StandardGame } from '../src/types';

function makePlStandings(played: number = 10): FdStandingsPayload {
  const home = [
    {
      position: 1,
      team: { id: 57, name: 'Arsenal FC', shortName: 'Arsenal', tla: 'ARS' },
      playedGames: played,
      won: 8,
      draw: 1,
      lost: 1,
      points: 25,
      goalsFor: 22,
      goalsAgainst: 7,
      form: 'W,W,D,W,W',
    },
    {
      position: 4,
      team: { id: 61, name: 'Chelsea FC', shortName: 'Chelsea', tla: 'CHE' },
      playedGames: played,
      won: 6,
      draw: 2,
      lost: 2,
      points: 20,
      goalsFor: 18,
      goalsAgainst: 11,
      form: 'W,D,W,L,W',
    },
  ];
  const away = [
    {
      position: 2,
      team: { id: 57, name: 'Arsenal FC', shortName: 'Arsenal', tla: 'ARS' },
      playedGames: played,
      won: 6,
      draw: 2,
      lost: 2,
      points: 20,
      goalsFor: 17,
      goalsAgainst: 9,
      form: 'W,D,W,L,W',
    },
    {
      position: 5,
      team: { id: 61, name: 'Chelsea FC', shortName: 'Chelsea', tla: 'CHE' },
      playedGames: played,
      won: 5,
      draw: 3,
      lost: 2,
      points: 18,
      goalsFor: 15,
      goalsAgainst: 12,
      form: 'D,W,W,L,D',
    },
  ];
  return {
    competition: { id: 2021, code: 'PL', name: 'Premier League' },
    total: [home[0], home[1]],
    home,
    away,
    fetchedAt: new Date().toISOString(),
  };
}

function makePlGame(): StandardGame {
  return {
    id: 'pl-1',
    eventId: 'sr:match:3001',
    sport: 'football',
    homeTeam: 'Arsenal',
    awayTeam: 'Chelsea',
    league: 'England - Premier League',
    kickoffTime: new Date(Date.now() + 3600_000).toISOString(),
    status: 'SCHEDULED',
    bookies: ['sportybet:ke'],
    markets: {
      homeWin: { pick: '1', odd: 1.95 },
      draw: { pick: 'X', odd: 3.55 },
      awayWin: { pick: '2', odd: 3.85 },
      doubleChance: [
        { pick: '1X', odd: 1.25 },
        { pick: '12', odd: 1.30 },
        { pick: 'X2', odd: 1.85 },
      ],
      overUnder: [
        { pick: 'Over 0.5', odd: 1.05 },
        { pick: 'Under 0.5', odd: 9.50 },
      ],
    },
  };
}

test('P6: Poisson probabilities sum to 1 across 1X2, O/U pairs, and BTTS', () => {
  const res = computePoissonFromStandings(makePlStandings(12), 'Arsenal', 'Chelsea');
  assert.equal(res.ok, true);
  if (!res.ok) return;

  const { probs } = res;
  assert.ok(Math.abs(probs.homeWin + probs.draw + probs.awayWin - 1) < 1e-6);
  assert.ok(Math.abs(probs.bttsYes + probs.bttsNo - 1) < 1e-6);
  for (const l of ['0.5', '1.5', '2.5', '3.5', '4.5', '5.5']) {
    assert.ok(Math.abs(probs.over[l] + probs.under[l] - 1) < 1e-6);
  }
  assert.ok(Math.abs(probs.dc1X - (probs.homeWin + probs.draw)) < 1e-6);
});

test('P6: Disparity sign convention (market - model) and both threshold rules', () => {
  // Signed gapPts: market 50% vs model 55% => -5.0 pts (Check)
  assert.equal(computeDisparityGapPts(0.5, 0.55), -5.0);
  assert.equal(evaluateDisparityFlag(0.5, 0.55), 'Check');
  // +/- 10 pts inside [15%, 85%] => Check!
  assert.equal(computeDisparityGapPts(0.65, 0.55), 10.0);
  assert.equal(evaluateDisparityFlag(0.65, 0.55), 'Check!');
  // Small gap inside [15%, 85%] => null
  assert.equal(evaluateDisparityFlag(0.52, 0.50), null);

  // Outside [15%, 85%]: compare chance of losing (1 - p)
  // pMarket = 0.90 (loss 0.10), pModel = 0.95 (loss 0.05) => ratio = 2.0 => Check!
  assert.equal(evaluateDisparityFlag(0.90, 0.95), 'Check!');
  // pMarket = 0.91 (loss 0.09), pModel = 0.94 (loss 0.06) => ratio = 1.5 => Check
  assert.equal(evaluateDisparityFlag(0.91, 0.94), 'Check');
});

test('P6: Competition mapping covers 9 free leagues and rejects uncovered leagues', () => {
  assert.equal(mapLeagueToCompetitionCode('England - Premier League'), 'PL');
  assert.equal(mapLeagueToCompetitionCode('Spain - LaLiga'), 'PD');
  assert.equal(mapLeagueToCompetitionCode('Germany - Bundesliga'), 'BL1');
  assert.equal(mapLeagueToCompetitionCode('Italy - Serie A'), 'SA');
  assert.equal(mapLeagueToCompetitionCode('France - Ligue 1'), 'FL1');
  assert.equal(mapLeagueToCompetitionCode('Netherlands - Eredivisie'), 'DED');
  assert.equal(mapLeagueToCompetitionCode('Portugal - Liga Portugal'), 'PPL');
  assert.equal(mapLeagueToCompetitionCode('England - Championship'), 'ELC');
  assert.equal(mapLeagueToCompetitionCode('UEFA Champions League'), 'CL');

  // Uncovered must not false-match
  assert.equal(mapLeagueToCompetitionCode('Kenya Premier League'), null);
  assert.equal(mapLeagueToCompetitionCode('FKF Premier League'), null);
  assert.equal(mapLeagueToCompetitionCode('CAF Champions League'), null);
});

test('P6: Each missing stage produces its exact explicit reason label', async () => {
  const game = makePlGame();
  const leg: SelectedPick = {
    gameId: game.id,
    sport: 'football',
    homeTeam: game.homeTeam,
    awayTeam: game.awayTeam,
    league: game.league,
    kickoffTime: game.kickoffTime,
    marketName: 'Home Win',
    pick: '1',
    odd: 1.95,
  };

  // Stage 1: Not configured
  const d1 = await diagnoseGameModel(game, leg, { apiKey: '' });
  assert.equal(d1.finalReason, DATA_STATE_LABELS.NOT_CONFIGURED);

  // Stage 2: Not covered
  const uncoveredGame = { ...game, league: 'Kenya Premier League' };
  const d2 = await diagnoseGameModel(uncoveredGame, leg, { apiKey: 'test-key' });
  assert.equal(d2.finalReason, DATA_STATE_LABELS.NOT_COVERED);

  // Stage 3: Not fetched (empty cache + unreachable live fetch)
  const emptyCache = createMemoryFdCache();
  const est3 = await estimateLegModel(leg, game, {
    apiKey: 'test-key',
    cache: emptyCache,
    allowLiveFetch: false,
  });
  assert.equal(est3.reason, DATA_STATE_LABELS.NOT_FETCHED);

  // Stage 4: Team not found ("Man Utd" vs "Manchester United")
  const cache = createMemoryFdCache();
  await cache.set('standings:PL', makePlStandings(10), 3600);
  const badTeamGame = { ...game, homeTeam: 'Man Utd' };
  const d4 = await diagnoseGameModel(badTeamGame, leg, { apiKey: 'test-key', cache });
  assert.equal(d4.finalReason, DATA_STATE_LABELS.NOT_COVERED_TEAM);

  // Stage 5: Too few matches (< 5)
  const earlyCache = createMemoryFdCache();
  await earlyCache.set('standings:PL', makePlStandings(3), 3600);
  const d5 = await diagnoseGameModel(game, leg, { apiKey: 'test-key', cache: earlyCache });
  assert.equal(d5.finalReason, DATA_STATE_LABELS.TOO_FEW_MATCHES);

  // Stage 6: Unsupported market / line
  const oddLeg: SelectedPick = { ...leg, marketName: 'Corner Handicap', pick: '+1.5' };
  const est6 = await estimateLegModel(oddLeg, game, { apiKey: 'test-key', cache });
  assert.equal(est6.reason, DATA_STATE_LABELS.NOT_OFFERED);

  // Tennis/Basketball model unavailable message
  const tennisLeg: SelectedPick = { ...leg, gameId: 'tn-9', sport: 'tennis', marketName: 'Match Winner' };
  const estTennis = await estimateLegModel(tennisLeg, { ...game, id: 'tn-9', sport: 'tennis' }, { apiKey: 'test-key', cache });
  assert.equal(estTennis.reason, DATA_STATE_LABELS.UNSUPPORTED_SPORT);
  assert.equal(estTennis.retirementNote, DATA_STATE_LABELS.RETIREMENT_NOTE);
});

test('P6: Premier League cached fixture returns market %, model %, signed gap, and conditional combined model prob', async () => {
  const cache = createMemoryFdCache();
  await cache.set('standings:PL', makePlStandings(12), 3600);

  const game = makePlGame();
  const leg1: SelectedPick = {
    gameId: game.id,
    sport: 'football',
    homeTeam: game.homeTeam,
    awayTeam: game.awayTeam,
    league: game.league,
    kickoffTime: game.kickoffTime,
    marketName: 'Home Win',
    pick: '1',
    odd: 1.95,
  };

  const est1 = await estimateLegModel(leg1, game, { apiKey: 'test-key', cache });
  assert.equal(est1.reason, undefined);
  assert.ok(est1.impliedProb !== null && est1.impliedProb > 0 && est1.impliedProb < 1);
  assert.ok(est1.modelProb !== null && est1.modelProb > 0 && est1.modelProb < 1);
  assert.equal(est1.gapPts, computeDisparityGapPts(est1.impliedProb!, est1.modelProb!));

  const sumAllModel = summarizeBetslipEstimates([leg1], { [leg1.gameId]: est1 });
  assert.equal(sumAllModel.allLegsHaveModel, true);
  assert.ok(sumAllModel.combinedModelProb !== null);
  assert.ok(sumAllModel.combinedImpliedProb !== null);

  // Mixed slip with a tennis leg must omit combinedModelProb (null)
  const leg2: SelectedPick = {
    ...leg1,
    gameId: 'tn-mixed-1',
    sport: 'tennis',
    marketName: 'Match Winner',
    impliedProb: 0.62,
  };
  const est2 = await estimateLegModel(leg2, { ...game, id: 'tn-mixed-1', sport: 'tennis' }, { apiKey: 'test-key', cache });
  const sumMixed = summarizeBetslipEstimates([leg1, leg2], {
    [leg1.gameId]: est1,
    [leg2.gameId]: est2,
  });
  assert.equal(sumMixed.allLegsHaveModel, false);
  assert.equal(sumMixed.combinedModelProb, null);
  assert.ok(sumMixed.combinedImpliedProb !== null);
});
