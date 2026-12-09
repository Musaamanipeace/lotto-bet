import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluatePickResult,
  evaluateSavedSlip,
  extractUniqueKickoffDates,
  MatchResult,
} from '../src/lib/resultsFetcher';
import { SelectedPick } from '../src/types';

test('P1: missing real score evaluates as PENDING and exposes Edit Score slot (hasRealScore=false)', () => {
  const pick: SelectedPick = {
    gameId: 'g1',
    sport: 'football',
    homeTeam: 'Arsenal',
    awayTeam: 'Chelsea',
    league: 'Premier League',
    kickoffTime: '2026-12-08T18:00:00Z',
    marketName: 'Home Win',
    pick: '1',
    odd: 1.85,
  };
  const ev = evaluatePickResult(pick, []);
  assert.equal(ev.status, 'PENDING');
  assert.equal(ev.hasRealScore, false);
});

test('P1: real finished football score settles pick and sets hasRealScore=true', () => {
  const pick: SelectedPick = {
    gameId: 'g2',
    sport: 'football',
    homeTeam: 'Arsenal',
    awayTeam: 'Chelsea',
    league: 'Premier League',
    kickoffTime: '2026-12-08T18:00:00Z',
    marketName: 'Home Win',
    pick: '1',
    odd: 1.85,
  };
  const results: MatchResult[] = [
    {
      id: 'm1',
      homeTeam: 'Arsenal',
      awayTeam: 'Chelsea',
      league: 'Premier League',
      date: '2026-12-08T18:00:00Z',
      status: 'FINISHED',
      homeScore: 2,
      awayScore: 1,
      winner: '1',
      totalGoals: 3,
      btts: true,
      source: 'API-Football',
    },
  ];
  const ev = evaluatePickResult(pick, results);
  assert.equal(ev.status, 'WON');
  assert.equal(ev.hasRealScore, true);
});

test('P1: tennis and basketball stay PENDING until settled manually', () => {
  const tennisPending: SelectedPick = {
    gameId: 't1',
    sport: 'tennis',
    homeTeam: 'Alcaraz, Carlos',
    awayTeam: 'Sinner, Jannik',
    league: 'ATP Tour',
    kickoffTime: '2026-12-08T15:00:00Z',
    marketName: 'Match Winner',
    pick: '1',
    odd: 1.9,
  };
  assert.equal(evaluatePickResult(tennisPending, []).status, 'PENDING');
  assert.equal(evaluatePickResult(tennisPending, []).hasRealScore, false);

  const settled = evaluatePickResult({ ...tennisPending, manualStatus: 'WON' }, []);
  assert.equal(settled.status, 'WON');
  assert.equal(settled.hasRealScore, false);
  assert.equal(settled.manual, true);
});

test('P1: manual score settles missing football leg cleanly', () => {
  const pick: SelectedPick = {
    gameId: 'f2',
    sport: 'football',
    homeTeam: 'Barcelona',
    awayTeam: 'Sevilla',
    league: 'La Liga',
    kickoffTime: '2026-12-07T20:00:00Z',
    marketName: 'Over 1.5',
    pick: 'Over 1.5',
    odd: 1.25,
    manualScore: { homeScore: 3, awayScore: 0 },
  };
  const ev = evaluatePickResult(pick, []);
  assert.equal(ev.status, 'WON');
  assert.equal(ev.hasRealScore, false);
  assert.equal(ev.manual, true);
});

test('P1: extractUniqueKickoffDates collects unique dates capped for quota', () => {
  const picks: SelectedPick[] = [
    { gameId: '1', homeTeam: 'A', awayTeam: 'B', league: 'L', kickoffTime: '2026-12-08T12:00:00Z', marketName: '1', pick: '1', odd: 1.5 },
    { gameId: '2', homeTeam: 'C', awayTeam: 'D', league: 'L', kickoffTime: '2026-12-08T18:00:00Z', marketName: '1', pick: '1', odd: 1.5 },
    { gameId: '3', homeTeam: 'E', awayTeam: 'F', league: 'L', kickoffTime: '2026-12-07T18:00:00Z', marketName: '1', pick: '1', odd: 1.5 },
    { gameId: '4', homeTeam: 'G', awayTeam: 'H', league: 'L', kickoffTime: '2026-12-06T18:00:00Z', marketName: '1', pick: '1', odd: 1.5 },
  ];
  const dates = extractUniqueKickoffDates(picks, 2);
  assert.deepEqual(dates, ['2026-12-08', '2026-12-07']);
});

test('P1: evaluateSavedSlip aggregates WON/LOST/PENDING/VOID legs accurately', () => {
  const picks: SelectedPick[] = [
    { gameId: '1', sport: 'football', homeTeam: 'A', awayTeam: 'B', league: 'L', kickoffTime: '2026-12-08T12:00:00Z', marketName: 'Home Win', pick: '1', odd: 1.5 },
    { gameId: '2', sport: 'basketball', homeTeam: 'C', awayTeam: 'D', league: 'NBA', kickoffTime: '2026-12-08T14:00:00Z', marketName: 'Winner', pick: '1', odd: 1.7, manualStatus: 'WON' },
  ];
  const results: MatchResult[] = [
    { id: 'r1', homeTeam: 'A', awayTeam: 'B', league: 'L', date: '2026-12-08T12:00:00Z', status: 'FINISHED', homeScore: 2, awayScore: 0, winner: '1', totalGoals: 2, btts: false, source: 'Test' },
  ];
  const slipEval = evaluateSavedSlip('s1', picks, results);
  assert.equal(slipEval.status, 'WON');
  assert.equal(slipEval.legsWon, 2);
  assert.equal(slipEval.legsPending, 0);
});
