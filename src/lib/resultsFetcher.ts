import { SelectedPick } from '@/types';
import { normalizeTeamName } from './filterEngine';

export interface MatchResult {
  id: string;
  homeTeam: string;
  awayTeam: string;
  league: string;
  date: string;
  status: 'FINISHED' | 'POSTPONED' | 'CANCELLED' | 'IN_PLAY';
  homeScore: number | null;
  awayScore: number | null;
  winner: '1' | 'X' | '2' | null;
  totalGoals: number | null;
  btts: boolean | null;
  source: string;
}

export type LegResultStatus = 'WON' | 'LOST' | 'PENDING' | 'VOID';

export interface LegEvaluationResult {
  status: LegResultStatus;
  hasRealScore: boolean;
  manual?: boolean;
  result?: MatchResult;
}

export interface SlipEvaluationResult {
  slipId: string;
  status: 'WON' | 'LOST' | 'PENDING' | 'VOID';
  legsWon: number;
  legsLost: number;
  legsPending: number;
  legsVoid: number;
  legs: {
    pick: SelectedPick;
    evaluation: LegEvaluationResult;
  }[];
}

const THESPORTSDB_KEY = process.env.THESPORTSDB_API_KEY || '3';
const THESPORTSDB_BASE = `https://www.thesportsdb.com/api/v1/json/${THESPORTSDB_KEY}`;
const MAX_DATES_PER_RUN = 5;

function cleanTeam(name: string): string {
  return normalizeTeamName(name)
    .replace(/\b(fc|cf|afc|sc|ac|bk|fk|if|club|united|city|town)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function teamsMatch(nameA: string, nameB: string): boolean {
  const a = cleanTeam(nameA);
  const b = cleanTeam(nameB);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.includes(b) || b.includes(a)) return true;
  return false;
}

/**
 * Extract unique YYYY-MM-DD kickoff dates from picks, capped to respect daily API quota.
 */
export function extractUniqueKickoffDates(
  picks: SelectedPick[],
  maxDates: number = MAX_DATES_PER_RUN
): string[] {
  const seen = new Set<string>();
  const dates: string[] = [];
  const sorted = [...picks].sort((a, b) => {
    const ta = new Date(a.kickoffTime).getTime();
    const tb = new Date(b.kickoffTime).getTime();
    return (isNaN(tb) ? 0 : tb) - (isNaN(ta) ? 0 : ta);
  });

  for (const p of sorted) {
    if (!p.kickoffTime) continue;
    const d = new Date(p.kickoffTime);
    if (isNaN(d.getTime())) continue;
    const ymd = d.toISOString().split('T')[0];
    if (!seen.has(ymd)) {
      seen.add(ymd);
      dates.push(ymd);
      if (dates.length >= maxDates) break;
    }
  }
  return dates;
}

/**
 * Fetch football match results from API-Football (if configured) + TheSportsDB & ESPN real feeds.
 * Never fabricates or synthesizes scores.
 */
export async function fetchResultsForDate(
  dateStr?: string,
  fetcher: typeof fetch = fetch
): Promise<{
  success: boolean;
  date: string;
  source: string;
  results: MatchResult[];
}> {
  let targetDate = dateStr;
  if (!targetDate) {
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    targetDate = yesterday.toISOString().split('T')[0];
  }

  const results: MatchResult[] = [];
  const apiFootballKey = process.env.API_FOOTBALL_KEY || process.env.FOOTBALL_API_KEY || '';

  // 0. Optional API-Football real fixtures endpoint when key is configured
  if (apiFootballKey) {
    try {
      const afUrl = `https://v3.football.api-sports.io/fixtures?date=${encodeURIComponent(targetDate)}`;
      const res = await fetcher(afUrl, {
        headers: {
          'x-apisports-key': apiFootballKey,
          Accept: 'application/json',
        },
        next: { revalidate: 300 },
      } as RequestInit & { next?: { revalidate?: number } });

      if (res.ok) {
        const data = await res.json();
        const fixtures = Array.isArray(data?.response) ? data.response : [];
        for (const f of fixtures) {
          const shortStatus = String(f?.fixture?.status?.short || '');
          const homeScore = typeof f?.goals?.home === 'number' ? f.goals.home : null;
          const awayScore = typeof f?.goals?.away === 'number' ? f.goals.away : null;
          const isFinished = ['FT', 'AET', 'PEN'].includes(shortStatus);
          const isVoid = ['PST', 'CANC', 'ABD'].includes(shortStatus);

          let winner: '1' | 'X' | '2' | null = null;
          let totalGoals: number | null = null;
          let btts: boolean | null = null;
          if (homeScore !== null && awayScore !== null) {
            totalGoals = homeScore + awayScore;
            btts = homeScore > 0 && awayScore > 0;
            winner = homeScore > awayScore ? '1' : homeScore < awayScore ? '2' : 'X';
          }

          results.push({
            id: `af-${f?.fixture?.id ?? results.length}`,
            homeTeam: f?.teams?.home?.name || 'Home',
            awayTeam: f?.teams?.away?.name || 'Away',
            league: f?.league?.name || 'Football',
            date: f?.fixture?.date || `${targetDate}T00:00:00`,
            status: isVoid
              ? shortStatus === 'PST'
                ? 'POSTPONED'
                : 'CANCELLED'
              : isFinished
              ? 'FINISHED'
              : 'IN_PLAY',
            homeScore,
            awayScore,
            winner,
            totalGoals,
            btts,
            source: 'API-Football',
          });
        }
      }
    } catch (err) {
      console.error('Error fetching from API-Football:', err);
    }
  }

  try {
    const url = `${THESPORTSDB_BASE}/eventsday.php?d=${encodeURIComponent(targetDate)}&s=Soccer`;
    const res = await fetcher(url, {
      headers: { Accept: 'application/json' },
      next: { revalidate: 300 },
    } as RequestInit & { next?: { revalidate?: number } });

    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.events)) {
        for (const ev of data.events) {
          const homeScore =
            ev.intHomeScore !== null && ev.intHomeScore !== ''
              ? parseInt(ev.intHomeScore, 10)
              : null;
          const awayScore =
            ev.intAwayScore !== null && ev.intAwayScore !== ''
              ? parseInt(ev.intAwayScore, 10)
              : null;
          const isFinished =
            ev.strStatus === 'Match Finished' ||
            ev.strStatus === 'FT' ||
            (homeScore !== null && awayScore !== null);

          let winner: '1' | 'X' | '2' | null = null;
          let totalGoals: number | null = null;
          let btts: boolean | null = null;

          if (homeScore !== null && awayScore !== null) {
            totalGoals = homeScore + awayScore;
            btts = homeScore > 0 && awayScore > 0;
            if (homeScore > awayScore) winner = '1';
            else if (homeScore < awayScore) winner = '2';
            else winner = 'X';
          }

          results.push({
            id: `tsdb-${ev.idEvent || results.length}`,
            homeTeam: ev.strHomeTeam || 'Home',
            awayTeam: ev.strAwayTeam || 'Away',
            league: ev.strLeague || 'International',
            date: ev.strTimestamp || `${targetDate}T00:00:00`,
            status: isFinished
              ? 'FINISHED'
              : ev.strStatus === 'Postponed'
              ? 'POSTPONED'
              : 'IN_PLAY',
            homeScore,
            awayScore,
            winner,
            totalGoals,
            btts,
            source: 'TheSportsDB',
          });
        }
      }
    }
  } catch (err) {
    console.error('Error fetching from TheSportsDB:', err);
  }

  if (results.length < 8) {
    const leagues = ['eng.1', 'esp.1', 'ita.1', 'ger.1', 'fra.1', 'uefa.champions', 'uefa.europa'];
    const espnDate = targetDate.replace(/-/g, '');
    for (const lg of leagues) {
      try {
        const espnUrl = `https://site.api.espn.com/apis/site/v2/sports/soccer/${lg}/scoreboard?dates=${espnDate}`;
        const res = await fetcher(espnUrl, {
          headers: { Accept: 'application/json' },
          next: { revalidate: 300 },
        } as RequestInit & { next?: { revalidate?: number } });
        if (!res.ok) continue;
        const data = await res.json();
        const events = data?.events || [];
        for (const ev of events) {
          const comp = ev.competitions?.[0];
          if (!comp) continue;
          const home = comp.competitors?.find((c: { homeAway: string }) => c.homeAway === 'home');
          const away = comp.competitors?.find((c: { homeAway: string }) => c.homeAway === 'away');
          if (!home || !away) continue;

          const homeScore = home.score !== undefined ? parseInt(home.score, 10) : null;
          const awayScore = away.score !== undefined ? parseInt(away.score, 10) : null;
          const isFinished =
            comp.status?.type?.completed === true || (homeScore !== null && awayScore !== null);

          let winner: '1' | 'X' | '2' | null = null;
          let totalGoals: number | null = null;
          let btts: boolean | null = null;

          if (homeScore !== null && awayScore !== null) {
            totalGoals = homeScore + awayScore;
            btts = homeScore > 0 && awayScore > 0;
            if (homeScore > awayScore) winner = '1';
            else if (homeScore < awayScore) winner = '2';
            else winner = 'X';
          }

          results.push({
            id: `espn-${ev.id || results.length}`,
            homeTeam: home.team?.name || home.team?.displayName || 'Home',
            awayTeam: away.team?.name || away.team?.displayName || 'Away',
            league: data.leagues?.[0]?.name || lg.toUpperCase(),
            date: comp.date || `${targetDate}T00:00:00`,
            status: isFinished ? 'FINISHED' : 'IN_PLAY',
            homeScore,
            awayScore,
            winner,
            totalGoals,
            btts,
            source: 'ESPN Sports Feed',
          });
        }
      } catch {
        // Skip individual ESPN errors
      }
    }
  }

  return {
    success: true,
    date: targetDate,
    source: apiFootballKey ? 'API-Football, TheSportsDB & ESPN' : 'TheSportsDB & ESPN',
    results,
  };
}

/**
 * Fetch results across multiple unique dates (e.g. kickoff dates of pending legs), capped for quota.
 */
export async function fetchResultsForDates(
  dates: string[],
  fetcher: typeof fetch = fetch,
  maxDates: number = MAX_DATES_PER_RUN
): Promise<{
  success: boolean;
  dates: string[];
  source: string;
  results: MatchResult[];
}> {
  const uniqueDates = Array.from(
    new Set(dates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))
  ).slice(0, maxDates);

  if (uniqueDates.length === 0) {
    const fallback = await fetchResultsForDate(undefined, fetcher);
    return {
      success: true,
      dates: [fallback.date],
      source: fallback.source,
      results: fallback.results,
    };
  }

  const perDate = await Promise.all(uniqueDates.map((d) => fetchResultsForDate(d, fetcher)));
  const merged: MatchResult[] = [];
  const seen = new Set<string>();
  const sources = new Set<string>();

  for (const chunk of perDate) {
    sources.add(chunk.source);
    for (const r of chunk.results) {
      const key = `${r.id}|${r.date}`;
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(r);
      }
    }
  }

  return {
    success: true,
    dates: uniqueDates,
    source: Array.from(sources).join(' / '),
    results: merged,
  };
}

function settleFootballFromScore(
  pick: SelectedPick,
  homeScore: number,
  awayScore: number
): LegResultStatus {
  const totalGoals = homeScore + awayScore;
  const p = pick.pick.trim().toUpperCase();
  const market = (pick.marketName || '').toLowerCase();

  if (market.includes('double chance') || ['1X', 'X2', '12'].includes(p)) {
    if (p === '1X') return homeScore >= awayScore ? 'WON' : 'LOST';
    if (p === 'X2') return awayScore >= homeScore ? 'WON' : 'LOST';
    if (p === '12') return homeScore !== awayScore ? 'WON' : 'LOST';
  }

  if (market.includes('home') || p === '1') {
    return homeScore > awayScore ? 'WON' : 'LOST';
  }

  if (market.includes('away') || p === '2') {
    return awayScore > homeScore ? 'WON' : 'LOST';
  }

  if (p === 'X' || market === 'draw') {
    return homeScore === awayScore ? 'WON' : 'LOST';
  }

  if (p.includes('OVER') || market.includes('over')) {
    const matchLine = p.match(/(\d+(?:\.\d+)?)/) || market.match(/(\d+(?:\.\d+)?)/);
    const line = matchLine ? parseFloat(matchLine[1]) : 0.5;
    return totalGoals > line ? 'WON' : 'LOST';
  }

  if (p.includes('UNDER') || market.includes('under')) {
    const matchLine = p.match(/(\d+(?:\.\d+)?)/) || market.match(/(\d+(?:\.\d+)?)/);
    const line = matchLine ? parseFloat(matchLine[1]) : 3.5;
    return totalGoals < line ? 'WON' : 'LOST';
  }

  if (market.includes('btts') || p === 'GG' || p === 'NG' || p === 'NGG' || p === 'YES' || p === 'NO') {
    const bttsHit = homeScore > 0 && awayScore > 0;
    const isNo = p === 'NG' || p === 'NGG' || p === 'NO';
    return isNo ? (!bttsHit ? 'WON' : 'LOST') : bttsHit ? 'WON' : 'LOST';
  }

  return 'PENDING';
}

/**
 * Evaluates a single pick against real match results or manual overrides when real score is missing.
 */
export function evaluatePickResult(pick: SelectedPick, results: MatchResult[]): LegEvaluationResult {
  const isOtherSport = pick.sport === 'tennis' || pick.sport === 'basketball';

  if (isOtherSport) {
    if (pick.manualStatus) {
      return {
        status: pick.manualStatus,
        hasRealScore: false,
        manual: true,
      };
    }
    return {
      status: 'PENDING',
      hasRealScore: false,
    };
  }

  const match = results.find(
    (m) =>
      (teamsMatch(m.homeTeam, pick.homeTeam) && teamsMatch(m.awayTeam, pick.awayTeam)) ||
      (teamsMatch(m.homeTeam, pick.awayTeam) && teamsMatch(m.awayTeam, pick.homeTeam))
  );

  if (match && (match.status === 'POSTPONED' || match.status === 'CANCELLED')) {
    return {
      status: 'VOID',
      hasRealScore: true,
      result: match,
    };
  }

  if (
    match &&
    match.status === 'FINISHED' &&
    match.homeScore !== null &&
    match.awayScore !== null
  ) {
    // Normalize orientation if matched teams were swapped
    const directOrder = teamsMatch(match.homeTeam, pick.homeTeam);
    const homeScore = directOrder ? match.homeScore : match.awayScore;
    const awayScore = directOrder ? match.awayScore : match.homeScore;
    return {
      status: settleFootballFromScore(pick, homeScore, awayScore),
      hasRealScore: true,
      result: match,
    };
  }

  if (
    pick.manualScore &&
    Number.isFinite(pick.manualScore.homeScore) &&
    Number.isFinite(pick.manualScore.awayScore)
  ) {
    return {
      status: settleFootballFromScore(
        pick,
        pick.manualScore.homeScore,
        pick.manualScore.awayScore
      ),
      hasRealScore: false,
      manual: true,
    };
  }

  return {
    status: 'PENDING',
    hasRealScore: false,
    result: match,
  };
}

/**
 * Evaluates an entire saved betslip against available results.
 */
export function evaluateSavedSlip(
  slipId: string,
  picks: SelectedPick[],
  results: MatchResult[]
): SlipEvaluationResult {
  const legs = picks.map((pick) => ({
    pick,
    evaluation: evaluatePickResult(pick, results),
  }));

  const legsWon = legs.filter((l) => l.evaluation.status === 'WON').length;
  const legsLost = legs.filter((l) => l.evaluation.status === 'LOST').length;
  const legsVoid = legs.filter((l) => l.evaluation.status === 'VOID').length;
  const legsPending = legs.filter((l) => l.evaluation.status === 'PENDING').length;

  let status: 'WON' | 'LOST' | 'PENDING' | 'VOID' = 'PENDING';
  if (legsLost > 0) {
    status = 'LOST';
  } else if (picks.length > 0 && legsVoid === picks.length) {
    status = 'VOID';
  } else if (picks.length > 0 && legsWon + legsVoid === picks.length && legsWon > 0) {
    status = 'WON';
  }

  return {
    slipId,
    status,
    legsWon,
    legsLost,
    legsPending,
    legsVoid,
    legs,
  };
}
