import { StandardGame, Sport, SportFetchSummary } from '@/types';
import { SPORTYBET_UPCOMING_EVENTS_URL } from './constants';
import {
  mapSportyEvent,
  SPORTYBET_SPORT_IDS,
  SPORTYBET_SPORT_MARKET_IDS,
  SportyBetRawEvent,
} from './sportybetParser';

interface SportyBetRawTournament {
  id?: string;
  name?: string;
  categoryName?: string;
  events?: SportyBetRawEvent[];
}

interface SportyBetApiResponse {
  bizCode?: number;
  message?: string;
  data?: {
    totalNum?: number;
    tournaments?: SportyBetRawTournament[];
  };
}

const DEFAULT_HEADERS: HeadersInit = {
  Accept: 'application/json',
  'Content-Type': 'application/json',
  'Current-Country': 'KE',
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  Referer: 'https://www.sportybet.com/ke/',
};

async function fetchSportPage(
  sport: Sport,
  pageNum: number,
  pageSize: number,
  timelineHours: number
): Promise<SportyBetRawEvent[]> {
  const url = new URL(SPORTYBET_UPCOMING_EVENTS_URL);
  url.searchParams.set('sportId', SPORTYBET_SPORT_IDS[sport]);
  url.searchParams.set('marketId', SPORTYBET_SPORT_MARKET_IDS[sport]);
  url.searchParams.set('pageSize', String(pageSize));
  url.searchParams.set('pageNum', String(pageNum));
  url.searchParams.set('timeline', String(timelineHours));
  url.searchParams.set('todayGames', 'false');
  url.searchParams.set('_t', String(Date.now()));

  const response = await fetch(url.toString(), {
    headers: DEFAULT_HEADERS,
    next: { revalidate: 60 },
  } as RequestInit & { next?: { revalidate?: number } });

  if (!response.ok) {
    throw new Error(`SportyBet ${sport} upcoming events API returned ${response.status}`);
  }

  const data: SportyBetApiResponse = await response.json();
  if (data.bizCode !== undefined && data.bizCode !== 10000) {
    throw new Error(`SportyBet ${sport} API bizCode ${data.bizCode}: ${data.message || 'unknown'}`);
  }

  const tournaments = data.data?.tournaments || [];
  const events: SportyBetRawEvent[] = [];
  for (const t of tournaments) {
    for (const e of t.events || []) {
      e._tournamentName = t.name || '';
      e._categoryName = t.categoryName || '';
      events.push(e);
    }
  }
  return events;
}

export interface FetchSportEventsResult {
  games: StandardGame[];
  summary: SportFetchSummary;
}

/**
 * Isolated single-sport fetcher. Can be tested with a custom pageFetcher.
 */
export async function fetchSportEvents(
  sport: Sport,
  options: {
    pageSize?: number;
    pageCount?: number;
    timelineHours?: number;
    pageFetcher?: (sport: Sport, pageNum: number, pageSize: number, timelineHours: number) => Promise<SportyBetRawEvent[]>;
  } = {}
): Promise<FetchSportEventsResult> {
  const pageSize = options.pageSize ?? (sport === 'football' ? 50 : 30);
  const pageCount = options.pageCount ?? (sport === 'football' ? 3 : 2);
  const timelineHours = options.timelineHours ?? 48;
  const fetcher = options.pageFetcher ?? fetchSportPage;

  let droppedMismatches = 0;
  const games: StandardGame[] = [];
  const seen = new Set<string>();

  try {
    const pages = await Promise.all(
      Array.from({ length: pageCount }, (_, i) => fetcher(sport, i + 1, pageSize, timelineHours))
    );

    for (const events of pages) {
      for (const raw of events) {
        const mapped = mapSportyEvent(raw, sport, raw._tournamentName || '', raw._categoryName || '');
        if (mapped.sportMismatch) {
          droppedMismatches++;
          continue;
        }
        if (mapped.game && !seen.has(mapped.game.id)) {
          seen.add(mapped.game.id);
          games.push(mapped.game);
        }
      }
    }

    return {
      games,
      summary: {
        sport,
        sportId: SPORTYBET_SPORT_IDS[sport],
        ok: true,
        count: games.length,
        droppedMismatches,
      },
    };
  } catch (err) {
    return {
      games: [],
      summary: {
        sport,
        sportId: SPORTYBET_SPORT_IDS[sport],
        ok: false,
        count: 0,
        droppedMismatches,
        error: err instanceof Error ? err.message : String(err),
      },
    };
  }
}

export async function fetchLiveOdds(options: {
  sports?: Sport[];
  pageFetcher?: (sport: Sport, pageNum: number, pageSize: number, timelineHours: number) => Promise<SportyBetRawEvent[]>;
} = {}): Promise<{
  games: StandardGame[];
  source: 'api';
  sportSummaries: SportFetchSummary[];
}> {
  const sports: Sport[] = options.sports ?? ['football', 'tennis', 'basketball'];

  // Isolation: each sport has its own try/catch inside fetchSportEvents;
  // tennis or basketball failure never fails football.
  const results = await Promise.all(
    sports.map((sport) => fetchSportEvents(sport, { pageFetcher: options.pageFetcher }))
  );

  const allGames: StandardGame[] = [];
  const seen = new Set<string>();
  const sportSummaries: SportFetchSummary[] = [];

  for (const r of results) {
    sportSummaries.push(r.summary);
    for (const g of r.games) {
      if (!seen.has(g.id)) {
        seen.add(g.id);
        allGames.push(g);
      }
    }
  }

  const footballResult = results.find((r) => r.summary.sport === 'football');
  if (allGames.length === 0 && (!footballResult || !footballResult.summary.ok)) {
    throw new Error(footballResult?.summary.error || 'No upcoming events found from SportyBet API');
  }

  return { games: allGames, source: 'api', sportSummaries };
}
