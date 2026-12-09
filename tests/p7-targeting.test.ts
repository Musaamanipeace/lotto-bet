import test from 'node:test';
import assert from 'node:assert/strict';
import { parseOddsInstruction, selectTargetedPicks, TargetingCandidate } from '../src/lib/targeting';
import { SelectedPick } from '../src/types';

function makePick(gameId: string, marketName: string, pick: string, odd: number, sport: 'football' | 'tennis' | 'basketball' = 'football'): SelectedPick {
  return {
    gameId,
    sport,
    homeTeam: `Home-${gameId}`,
    awayTeam: `Away-${gameId}`,
    league: sport === 'tennis' ? 'ATP' : sport === 'basketball' ? 'NBA' : 'Premier League',
    kickoffTime: new Date(Date.now() + 3600_000).toISOString(),
    marketName,
    pick,
    odd,
  };
}

function makeSyntheticPool(): TargetingCandidate[] {
  const pool: TargetingCandidate[] = [];
  // Many near-certain 1.03 - 1.18 picks (previously biased picks)
  for (let i = 1; i <= 10; i++) {
    pool.push({
      pick: makePick(`g-${i}`, 'Over 0.5', 'Over 0.5', Number((1.03 + i * 0.015).toFixed(2))),
      fitScore: 0.9,
      criteriaCoverage: 2,
    });
  }
  // Real 1.4 - 2.5 picks on the same + extra games
  const higherOdds = [1.45, 1.52, 1.65, 1.78, 1.92, 2.02, 2.15, 2.35, 2.48];
  higherOdds.forEach((odd, idx) => {
    const gid = `g-${idx + 1}`;
    pool.push({
      pick: makePick(gid, idx % 2 === 0 ? 'Match Winner' : 'Total Games', idx % 2 === 0 ? '1' : 'Over 21.5', odd, idx % 3 === 0 ? 'tennis' : 'football'),
      fitScore: 0.72,
      criteriaCoverage: 1,
      gapPts: -4.0,
    });
  });
  return pool;
}

test('P7: parseOddsInstruction parses total, per-leg, range, and none accurately', () => {
  assert.equal(parseOddsInstruction('').kind, 'none');
  const t20 = parseOddsInstruction('20 odds');
  assert.equal(t20.kind, 'total');
  if (t20.kind === 'total') assert.equal(t20.targetTotal, 20);

  const leg2 = parseOddsInstruction('a 2.0 game');
  assert.equal(leg2.kind, 'per_leg');
  if (leg2.kind === 'per_leg') {
    assert.equal(leg2.targetOdd, 2.0);
    assert.equal(leg2.count, 1);
  }

  const leg3 = parseOddsInstruction('3 games around 1.5');
  assert.equal(leg3.kind, 'per_leg');
  if (leg3.kind === 'per_leg') {
    assert.equal(leg3.targetOdd, 1.5);
    assert.equal(leg3.count, 3);
  }

  const rng = parseOddsInstruction('between 1.4 and 1.6');
  assert.equal(rng.kind, 'range');
  if (rng.kind === 'range') {
    assert.equal(rng.minOdd, 1.4);
    assert.equal(rng.maxOdd, 1.6);
  }
});

test('P7: total target 20 lands within 5% without implied probability bias', () => {
  const pool = makeSyntheticPool();
  const res = selectTargetedPicks(pool, parseOddsInstruction('20 odds'));
  assert.equal(res.reachable, true);
  assert.ok(res.totalOdds >= 19.0 && res.totalOdds <= 21.0, `Expected within 5% of 20, got ${res.totalOdds}`);
  const uniqueGames = new Set(res.picks.map((p) => p.gameId));
  assert.equal(uniqueGames.size, res.picks.length);
});

test('P7: per-leg 2.0 and 1.5 never return a 1.03 Over 0.5 pick', () => {
  const pool = makeSyntheticPool();

  const res20 = selectTargetedPicks(pool, parseOddsInstruction('a 2.0 game'));
  assert.equal(res20.picks.length, 1);
  assert.ok(res20.picks[0].odd >= 1.85 && res20.picks[0].odd <= 2.15);

  const res15 = selectTargetedPicks(pool, parseOddsInstruction('pick a 1.5'));
  assert.equal(res15.picks.length, 1);
  assert.ok(res15.picks[0].odd >= 1.38 && res15.picks[0].odd <= 1.62);
  assert.notEqual(res15.picks[0].marketName, 'Over 0.5');
});

test('P7: empty initial window widens and reports notice; unreachable target explains best reachable', () => {
  const smallPool: TargetingCandidate[] = [
    { pick: makePick('s1', 'Home Win', '1', 1.72), fitScore: 0.7 },
    { pick: makePick('s2', 'Home Win', '1', 1.80), fitScore: 0.7 },
  ];
  const widened = selectTargetedPicks(smallPool, parseOddsInstruction('a 1.5 game'));
  assert.ok(widened.widenedNotice && widened.widenedNotice.includes('1.50'));
  assert.equal(widened.picks[0].odd, 1.72);

  const unreachable = selectTargetedPicks(smallPool, parseOddsInstruction('50 odds'));
  assert.equal(unreachable.reachable, false);
  assert.ok(unreachable.message && unreachable.message.includes('Best reachable total is'));
});

test('P7: no instruction returns unchanged=true', () => {
  const res = selectTargetedPicks(makeSyntheticPool(), parseOddsInstruction(''));
  assert.equal(res.unchanged, true);
});
