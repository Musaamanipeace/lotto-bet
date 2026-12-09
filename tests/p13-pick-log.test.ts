import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPickLogEntries, validatePickLogEntries } from '../src/lib/pickLog';
import { runPickStrategy } from '../src/lib/strategies';
import { createDefaultFilterStateV2 } from '../src/lib/filter-state';
import { evaluateAndFilterGames } from '../src/lib/filterEngine';
import { StandardGame } from '../src/types';
import { POST as pickLogPost } from '../src/app/api/pick-log/route';

test('P13: buildPickLogEntries captures sport, strategy, score components with availability, rules, notes & probabilities', () => {
  const games: StandardGame[] = [
    {
      id: 'g_fb_log',
      sport: 'football',
      homeTeam: 'Arsenal',
      awayTeam: 'Chelsea',
      league: 'Premier League',
      kickoffTime: new Date(Date.now() + 3600_000).toISOString(),
      status: 'SCHEDULED',
      bookies: ['sportybet:ke'],
      markets: {
        doubleChance: [{ pick: '1X', odd: 1.32 }],
        homeWin: { pick: '1', odd: 1.9 },
      },
      cashoutAvailable: true,
    },
    {
      id: 'g_tn_log',
      sport: 'tennis',
      homeTeam: 'Alcaraz',
      awayTeam: 'Sinner',
      league: 'ATP Tour',
      kickoffTime: new Date(Date.now() + 7200_000).toISOString(),
      status: 'SCHEDULED',
      bookies: ['sportybet:ke'],
      markets: {
        homeWin: { pick: '1', odd: 1.75 },
        awayWin: { pick: '2', odd: 2.1 },
      },
    },
  ];

  const evals = evaluateAndFilterGames(games, createDefaultFilterStateV2());
  const stratRes = runPickStrategy({
    strategy: 'best_per_game',
    evaluations: evals,
    count: 2,
    signalsByGameId: {
      g_fb_log: [
        {
          noteId: 'note_abc',
          noteTitle: 'Derby form',
          entity: 'Arsenal',
          topic: 'motivation',
          direction: 'supports_home',
          strength: 2,
          excerpt: 'Strong home lineup',
        },
      ],
    },
  });

  const entries = buildPickLogEntries({
    result: stratRes,
    signalsByGameId: {
      g_fb_log: [
        {
          noteId: 'note_abc',
          noteTitle: 'Derby form',
          entity: 'Arsenal',
          topic: 'motivation',
          direction: 'supports_home',
          strength: 2,
          excerpt: 'Strong home lineup',
        },
      ],
    },
  });

  assert.equal(entries.length, 2);
  const check = validatePickLogEntries(entries);
  assert.equal(check.ok, true);
  const fbEntry = entries.find((e) => e.sport === 'football');
  const tnEntry = entries.find((e) => e.sport === 'tennis');
  assert.ok(fbEntry);
  assert.ok(tnEntry);
  assert.equal(fbEntry.strategy, 'best_per_game');
  assert.deepEqual(fbEntry.noteIds, ['note_abc']);
  assert.equal(tnEntry.scoreComponents.stats.available, false);
  assert.equal(tnEntry.modelProb, null);
});

test('P13: /api/pick-log validates entries and handles missing DATABASE_URL cleanly', async () => {
  const prevDb = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const res = await pickLogPost(
      new Request('http://localhost:3000/api/pick-log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entries: [] }),
      })
    );
    assert.equal(res.status, 503);
  } finally {
    if (prevDb !== undefined) process.env.DATABASE_URL = prevDb;
  }

  const badValidation = validatePickLogEntries([{ sport: 'cricket', odds: 0.5 }]);
  assert.equal(badValidation.ok, false);
});
