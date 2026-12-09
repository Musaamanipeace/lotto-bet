import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { BOOKIE_CONFIGS, DEFAULT_FILTER_CRITERIA, getCompanyBonusPercentage } from '../src/lib/constants';
import { evaluateAndFilterGames } from '../src/lib/filterEngine';
import { StandardGame } from '../src/types';

test('P2: BOOKIE_CONFIGS contains only sportybet:ke', () => {
  const keys = Object.keys(BOOKIE_CONFIGS);
  assert.deepEqual(keys, ['sportybet:ke']);
  assert.equal(getCompanyBonusPercentage('sportybet:ke', 5), 10);
});

test('P2: repo src/ contains zero betPawa or pawa leftovers', () => {
  const srcRoot = path.join(process.cwd(), 'src');
  function walk(dir: string): string[] {
    const out: string[] = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) out.push(...walk(full));
      else if (e.isFile() && /\.(ts|tsx|sql)$/.test(e.name)) out.push(full);
    }
    return out;
  }
  for (const file of walk(srcRoot)) {
    const text = fs.readFileSync(file, 'utf8');
    assert.equal(/betpawa|pawa/i.test(text), false, `Found pawa leftover in ${file}`);
  }
});

test('P2: existing football SportyBet filter behaviour remains intact', () => {
  const future = new Date(Date.now() + 3600_000).toISOString();
  const games: StandardGame[] = [
    {
      id: 'sr:match:10001',
      eventId: 'sr:match:10001',
      sport: 'football',
      homeTeam: 'Arsenal',
      awayTeam: 'Everton',
      league: 'Premier League',
      kickoffTime: future,
      status: 'SCHEDULED',
      bookies: ['sportybet:ke'],
      markets: {
        doubleChance: [{ pick: '1X', odd: 1.12 }],
        homeWin: { pick: '1', odd: 1.35 },
      },
      sportyMarkets: [
        {
          marketId: '1',
          name: '1X2',
          specifier: null,
          outcomes: [
            { outcomeId: '1', name: 'Home', odd: 1.35 },
            { outcomeId: '2', name: 'Draw', odd: 5.0 },
            { outcomeId: '3', name: 'Away', odd: 8.5 },
          ],
        },
        {
          marketId: '10',
          name: 'Double Chance',
          specifier: null,
          outcomes: [{ outcomeId: '9', name: '1X', odd: 1.12 }],
        },
      ],
    },
  ];

  const evals = evaluateAndFilterGames(games, { ...DEFAULT_FILTER_CRITERIA, selectedCompany: 'sportybet:ke' });
  assert.equal(evals.length, 1);
  assert.equal(evals[0].eligiblePicks.length >= 2, true);
  assert.equal(evals[0].eligiblePicks[0].marketId !== undefined, true);
});
