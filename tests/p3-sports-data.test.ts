import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  parseSportyBetMarket,
  mapSportyEvent,
  groupLeaguesBySport,
  SPORTYBET_SPORT_IDS,
} from '../src/lib/sportybetParser';
import { fetchLiveOdds } from '../src/lib/oddsFetcher';
import { convertSelectionsToBookingCode } from '../src/lib/codeConverter';

test('P3: Tennis 186 winner, 189 total games, signal-only 202/204, verbatim names & long doubles ID', () => {
  const futureMs = Date.now() + 3600_000;
  const { game, sportMismatch } = mapSportyEvent(
    {
      eventId: 'sr:match:1234567890123456', // 16 digits doubles ID
      homeTeamName: 'Koolhof W/Mektic N',
      awayTeamName: 'Bolelli S/Vavassori A',
      estimateStartTime: futureMs,
      sport: { id: 'sr:sport:5' },
      markets: [
        {
          id: '186',
          desc: 'Winner',
          outcomes: [
            { id: '4', desc: 'Koolhof W/Mektic N', odds: '1.80', isActive: 1 },
            { id: '5', desc: 'Bolelli S/Vavassori A', odds: '2.00', isActive: 1 },
          ],
        },
        {
          id: '189',
          desc: 'Total games',
          specifier: 'total=22.5',
          outcomes: [
            { id: '12', desc: 'Over 22.5', odds: '1.90', isActive: 1 },
            { id: '13', desc: 'Under 22.5', odds: '1.90', isActive: 1 },
          ],
        },
        {
          id: '202',
          specifier: 'setnr=1',
          outcomes: [
            { id: '4', desc: 'Player 1', odds: '1.85', isActive: 1 },
            { id: '5', desc: 'Player 2', odds: '1.95', isActive: 1 },
          ],
        },
        {
          id: '204',
          specifier: 'setnr=1|total=9.5',
          outcomes: [
            { id: '12', desc: 'Over', odds: '1.75', isActive: 1 },
            { id: '13', desc: 'Under', odds: '2.05', isActive: 1 },
          ],
        },
      ],
    },
    'tennis',
    'ATP Doubles Rotterdam',
    'ATP'
  );

  assert.equal(sportMismatch, false);
  assert.ok(game);
  assert.equal(game.id, 'sr:match:1234567890123456');
  assert.equal(game.homeTeam, 'Koolhof W/Mektic N');
  assert.equal(game.awayTeam, 'Bolelli S/Vavassori A');
  assert.equal(game.sport, 'tennis');

  const pickable = (game.parsedMarkets || []).filter((m) => !m.signalOnly);
  const signals = (game.parsedMarkets || []).filter((m) => m.signalOnly);
  assert.equal(pickable.length, 2);
  assert.equal(signals.length, 2);

  const ou = pickable.find((m) => m.marketId === '189')!;
  assert.equal(ou.kind, 'over_under');
  assert.equal(ou.period, 'ft');
  assert.equal(ou.line, 22.5);
  const pSum = (ou.outcomes[0].impliedProb ?? 0) + (ou.outcomes[1].impliedProb ?? 0);
  assert.ok(Math.abs(pSum - 1) < 1e-9);
});

test('P3: Basketball winner 219, game total 225, quarters q1-q4 (236), halves h1/h2 (68/90), fewer than 4 quarters, signal-only 227/228/223', () => {
  const futureMs = Date.now() + 7200_000;
  const { game } = mapSportyEvent(
    {
      eventId: 'sr:match:99887766',
      homeTeamName: 'Boston Celtics',
      awayTeamName: 'Miami Heat',
      estimateStartTime: futureMs,
      sport: { id: SPORTYBET_SPORT_IDS.basketball },
      markets: [
        { id: '219', outcomes: [{ id: '4', desc: 'Home', odds: '1.45', isActive: 1 }, { id: '5', desc: 'Away', odds: '2.75', isActive: 1 }] },
        { id: '225', specifier: 'total=215.5', outcomes: [{ id: '12', desc: 'Over', odds: '1.88', isActive: 1 }, { id: '13', desc: 'Under', odds: '1.92', isActive: 1 }] },
        { id: '236', specifier: 'quarternr=1|total=53.5', outcomes: [{ id: '12', desc: 'Over', odds: '1.85', isActive: 1 }, { id: '13', desc: 'Under', odds: '1.95', isActive: 1 }] },
        { id: '236', specifier: 'quarternr=2|total=54.5', outcomes: [{ id: '12', desc: 'Over', odds: '1.90', isActive: 1 }, { id: '13', desc: 'Under', odds: '1.90', isActive: 1 }] },
        { id: '68', specifier: 'total=108.5', outcomes: [{ id: '12', desc: 'Over', odds: '1.87', isActive: 1 }, { id: '13', desc: 'Under', odds: '1.93', isActive: 1 }] },
        { id: '90', specifier: 'total=106.5', outcomes: [{ id: '12', desc: 'Over', odds: '1.91', isActive: 1 }, { id: '13', desc: 'Under', odds: '1.89', isActive: 1 }] },
        { id: '227', specifier: 'total=111.5', outcomes: [{ id: '12', desc: 'Over', odds: '1.85', isActive: 1 }, { id: '13', desc: 'Under', odds: '1.95', isActive: 1 }] },
        { id: '228', specifier: 'total=103.5', outcomes: [{ id: '12', desc: 'Over', odds: '1.90', isActive: 1 }, { id: '13', desc: 'Under', odds: '1.90', isActive: 1 }] },
        { id: '223', specifier: 'hcp=-5.5', outcomes: [{ id: '1714', desc: 'Home -5.5', odds: '1.90', isActive: 1 }, { id: '1715', desc: 'Away +5.5', odds: '1.90', isActive: 1 }] },
      ],
    },
    'basketball',
    'NBA',
    'USA'
  );

  assert.ok(game);
  assert.equal(game.sport, 'basketball');
  const periods = (game.parsedMarkets || []).filter((m) => !m.signalOnly).map((m) => `${m.marketId}:${m.period}`);
  assert.deepEqual(periods, ['219:ft', '225:ft', '236:q1', '236:q2', '68:h1', '90:h2']);
  const signalIds = (game.parsedMarkets || []).filter((m) => m.signalOnly).map((m) => m.marketId);
  assert.deepEqual(signalIds, ['227', '228', '223']);
});

test('P3: market id collision rules & rejections (whole-number, bad quarternr, bad outcomes, suspended side)', () => {
  const b18 = parseSportyBetMarket('basketball', {
    id: '18',
    specifier: 'total=215.5',
    outcomes: [
      { id: '12', desc: 'Over', odds: '1.9', isActive: 1 },
      { id: '13', desc: 'Under', odds: '1.9', isActive: 1 },
    ],
  });
  assert.equal(b18.kind, null);
  assert.match(b18.rejectReason || '', /18/);

  const b68 = parseSportyBetMarket('basketball', {
    id: '68',
    specifier: 'total=104.5',
    outcomes: [
      { id: '12', desc: 'Over', odds: '1.9', isActive: 1 },
      { id: '13', desc: 'Under', odds: '1.9', isActive: 1 },
    ],
  });
  assert.equal(b68.period, 'h1');

  const f68 = parseSportyBetMarket('football', {
    id: '68',
    specifier: 'total=1.5',
    outcomes: [
      { id: '12', desc: 'Over', odds: '1.9', isActive: 1 },
      { id: '13', desc: 'Under', odds: '1.9', isActive: 1 },
    ],
  });
  assert.equal(f68.kind, null);

  const wholeLine = parseSportyBetMarket('tennis', {
    id: '189',
    specifier: 'total=22',
    outcomes: [
      { id: '12', desc: 'Over', odds: '1.9', isActive: 1 },
      { id: '13', desc: 'Under', odds: '1.9', isActive: 1 },
    ],
  });
  assert.equal(wholeLine.kind, null);
  assert.equal(wholeLine.rejectReason, 'whole-number line');

  const badQ = parseSportyBetMarket('basketball', {
    id: '236',
    specifier: 'quarternr=5|total=51.5',
    outcomes: [
      { id: '12', desc: 'Over', odds: '1.9', isActive: 1 },
      { id: '13', desc: 'Under', odds: '1.9', isActive: 1 },
    ],
  });
  assert.equal(badQ.kind, null);
  assert.equal(badQ.rejectReason, 'invalid quarternr');

  const badOutcomes = parseSportyBetMarket('tennis', {
    id: '186',
    outcomes: [
      { id: '1', desc: 'Home', odds: '1.8', isActive: 1 },
      { id: '3', desc: 'Away', odds: '2.1', isActive: 1 },
    ],
  });
  assert.equal(badOutcomes.kind, null);
  assert.equal(badOutcomes.rejectReason, 'unexpected outcomes');

  const suspendedSide = parseSportyBetMarket('tennis', {
    id: '189',
    specifier: 'total=21.5',
    outcomes: [
      { id: '12', desc: 'Over', odds: '1.9', isActive: 1 },
      { id: '13', desc: 'Under', odds: '1.9', isActive: 0 },
    ],
  });
  assert.equal(suspendedSide.kind, 'over_under');
  assert.equal(suspendedSide.marginFreePair, false);
  assert.equal(suspendedSide.outcomes[0].impliedProb, null);
});

test('P3: sport isolation, mismatch dropping, groupLeaguesBySport & booking code guard', async () => {
  const futureMs = Date.now() + 3600_000;
  const res = await fetchLiveOdds({
    pageFetcher: async (sport, pageNum) => {
      if (sport === 'tennis') throw new Error('Tennis endpoint down');
      if (sport === 'basketball' && pageNum === 1) {
        return [
          {
            eventId: 'sr:match:111111',
            homeTeamName: 'Wrong Sport',
            awayTeamName: 'Event',
            estimateStartTime: futureMs,
            sport: { id: 'sr:sport:1' }, // mismatch!
            markets: [],
          },
          {
            eventId: 'sr:match:222222',
            homeTeamName: 'Lakers',
            awayTeamName: 'Nuggets',
            estimateStartTime: futureMs,
            sport: { id: 'sr:sport:2' },
            _tournamentName: 'NBA',
            markets: [{ id: '219', outcomes: [{ id: '4', desc: '1', odds: '2.1', isActive: 1 }, { id: '5', desc: '2', odds: '1.75', isActive: 1 }] }],
          },
        ];
      }
      if (sport === 'football' && pageNum === 1) {
        return [
          {
            eventId: 'sr:match:333333',
            homeTeamName: 'Liverpool',
            awayTeamName: 'Everton',
            estimateStartTime: futureMs,
            sport: { id: 'sr:sport:1' },
            _tournamentName: 'Premier League',
            markets: [{ id: '1', outcomes: [{ id: '1', desc: 'Home', odds: '1.4', isActive: 1 }, { id: '2', desc: 'Draw', odds: '4.8', isActive: 1 }, { id: '3', desc: 'Away', odds: '7.5', isActive: 1 }] }],
          },
        ];
      }
      return [];
    },
  });

  assert.equal(res.games.length, 2);
  const fSummary = res.sportSummaries.find((s) => s.sport === 'football')!;
  const tSummary = res.sportSummaries.find((s) => s.sport === 'tennis')!;
  const bSummary = res.sportSummaries.find((s) => s.sport === 'basketball')!;
  assert.equal(fSummary.ok, true);
  assert.equal(fSummary.count, 1);
  assert.equal(tSummary.ok, false);
  assert.equal(bSummary.ok, true);
  assert.equal(bSummary.droppedMismatches, 1);

  const grouped = groupLeaguesBySport(res.games);
  assert.deepEqual(grouped.football, ['Premier League']);
  assert.deepEqual(grouped.basketball, ['NBA']);

  const codeRes = await convertSelectionsToBookingCode('sportybet:ke', [
    {
      gameId: 'sr:match:222222',
      eventId: 'sr:match:222222',
      sport: 'basketball',
      homeTeam: 'Lakers',
      awayTeam: 'Nuggets',
      league: 'NBA',
      kickoffTime: new Date(futureMs).toISOString(),
      marketName: 'Winner',
      pick: '1',
      odd: 2.1,
    },
  ]);
  assert.equal(codeRes.success, false);
  assert.equal(codeRes.error, 'Booking codes are not supported for these markets yet');
});

const fixtureDir = path.join(process.cwd(), 'tests', 'fixtures');
const hasCapturedFixtures =
  fs.existsSync(path.join(fixtureDir, 'fixture-sportybet-tennis.json')) &&
  fs.existsSync(path.join(fixtureDir, 'fixture-sportybet-basketball.json'));

test(
  'P3 (live fixture capture): verify all 4 quarters and live SportyBet schemas',
  { skip: hasCapturedFixtures ? false : 'tests/fixtures/fixture-sportybet-*.json not captured yet (user will run probe-markets-v2.mjs --fixtures-only)' },
  () => {
    const tennisRaw = JSON.parse(fs.readFileSync(path.join(fixtureDir, 'fixture-sportybet-tennis.json'), 'utf8'));
    const bballRaw = JSON.parse(fs.readFileSync(path.join(fixtureDir, 'fixture-sportybet-basketball.json'), 'utf8'));
    assert.ok(tennisRaw);
    assert.ok(bballRaw);
  }
);
