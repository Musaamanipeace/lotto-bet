import { Sport, StandardGame } from '@/types';
import { teamSimilarity } from './poissonModel';

export const MAX_NOTES_PER_USER = 300;
export const MAX_TOTAL_NOTE_CHARS = 200_000;
export const MAX_NOTE_BODY_CHARS = 20_000;
export const MAX_GAME_NOTES_CHARS = 6_000;
export const MAX_RUN_NOTES_CHARS = 24_000;

export type NoteSport = Sport | 'general';

export type SignalTopic =
  | 'injury'
  | 'rotation'
  | 'motivation'
  | 'form'
  | 'style'
  | 'schedule'
  | 'coach'
  | 'other';

export type SignalDirection =
  | 'supports_over'
  | 'supports_under'
  | 'supports_home'
  | 'supports_away'
  | 'caution';

export interface ResearchNote {
  id: string;
  userId: string;
  sport: NoteSport;
  title: string;
  body: string;
  tags: string[];
  eventId?: string | null;
  expiresOn?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExtractedSignal {
  noteId: string;
  entity: string;
  topic: SignalTopic;
  direction: SignalDirection;
  strength: 1 | 2 | 3;
  excerpt: string;
}

export interface ValidatedSignalSummary {
  signals: ExtractedSignal[];
  droppedCount: number;
  contextAvailable: boolean;
  contextScore: number; // 0..1
  cautionFlag: boolean;
  maxStrength: number;
  confidence: 'Low' | 'Medium' | 'High';
  reasons: string[];
  noteIdsUsed: string[];
}

export const VALID_TOPICS = new Set<SignalTopic>([
  'injury',
  'rotation',
  'motivation',
  'form',
  'style',
  'schedule',
  'coach',
  'other',
]);

export const VALID_DIRECTIONS = new Set<SignalDirection>([
  'supports_over',
  'supports_under',
  'supports_home',
  'supports_away',
  'caution',
]);

export function normalizeTextForQuoteCheck(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function countWords(text: string): number {
  const cleaned = String(text || '').trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).length;
}

export function validateResearchNoteInput(
  input: {
    sport?: unknown;
    title?: unknown;
    body?: unknown;
    tags?: unknown;
    eventId?: unknown;
    expiresOn?: unknown;
  },
  existingUserNotes: ResearchNote[],
  editingNoteId?: string
):
  | {
      ok: true;
      clean: {
        sport: NoteSport;
        title: string;
        body: string;
        tags: string[];
        eventId: string | null;
        expiresOn: string | null;
      };
    }
  | { ok: false; error: string } {
  const sport = String(input.sport || 'general').trim().toLowerCase() as NoteSport;
  if (!['football', 'tennis', 'basketball', 'general'].includes(sport)) {
    return { ok: false, error: 'Invalid sport. Use football, tennis, basketball, or general.' };
  }

  const title = String(input.title || '').trim();
  if (!title || title.length > 160) {
    return { ok: false, error: 'Title is required (max 160 characters).' };
  }

  const body = String(input.body || '').trim();
  if (!body) {
    return { ok: false, error: 'Note body cannot be empty.' };
  }
  if (body.length > MAX_NOTE_BODY_CHARS) {
    return {
      ok: false,
      error: `Note body exceeds maximum ${MAX_NOTE_BODY_CHARS.toLocaleString()} characters.`,
    };
  }

  const otherNotes = editingNoteId
    ? existingUserNotes.filter((n) => n.id !== editingNoteId)
    : existingUserNotes;

  if (!editingNoteId && otherNotes.length >= MAX_NOTES_PER_USER) {
    return {
      ok: false,
      error: `Note limit reached (${MAX_NOTES_PER_USER} notes max per user).`,
    };
  }

  const otherChars = otherNotes.reduce((sum, n) => sum + (n.body?.length || 0), 0);
  if (otherChars + body.length > MAX_TOTAL_NOTE_CHARS) {
    return {
      ok: false,
      error: `Total research notes character limit exceeded (${MAX_TOTAL_NOTE_CHARS.toLocaleString()} max).`,
    };
  }

  const tags: string[] = Array.isArray(input.tags)
    ? input.tags
        .map((t) => String(t || '').trim())
        .filter(Boolean)
        .slice(0, 20)
    : typeof input.tags === 'string'
    ? input.tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 20)
    : [];

  const eventId =
    typeof input.eventId === 'string' && input.eventId.trim()
      ? input.eventId.trim().slice(0, 128)
      : null;

  let expiresOn: string | null = null;
  if (typeof input.expiresOn === 'string' && input.expiresOn.trim()) {
    const d = input.expiresOn.trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) {
      return { ok: false, error: 'expiresOn must be YYYY-MM-DD.' };
    }
    expiresOn = d;
  }

  return { ok: true, clean: { sport, title, body, tags, eventId, expiresOn } };
}

export function isNoteExpired(note: ResearchNote, nowMs: number = Date.now()): boolean {
  if (!note.expiresOn) return false;
  const todayIso = new Date(nowMs).toISOString().slice(0, 10);
  return note.expiresOn < todayIso;
}

export function isNoteFresh(
  note: ResearchNote,
  freshnessDays: number = 14,
  nowMs: number = Date.now()
): boolean {
  if (freshnessDays <= 0) return true;
  const refTime = new Date(note.updatedAt || note.createdAt).getTime();
  if (isNaN(refTime)) return false;
  return nowMs - refTime <= freshnessDays * 86_400_000;
}

function noteMatchesGame(game: StandardGame, note: ResearchNote): { matches: boolean; linked: boolean } {
  const gameSport: Sport = game.sport === 'tennis' || game.sport === 'basketball' ? game.sport : 'football';
  const linked = Boolean(
    note.eventId && (note.eventId === game.eventId || note.eventId === game.id)
  );
  if (linked) return { matches: true, linked: true };

  if (note.sport !== 'general' && note.sport !== gameSport) {
    return { matches: false, linked: false };
  }

  const haystacks = [...note.tags, note.title];
  for (const h of haystacks) {
    if (
      teamSimilarity(h, game.homeTeam) >= 0.65 ||
      teamSimilarity(h, game.awayTeam) >= 0.65 ||
      teamSimilarity(h, game.league) >= 0.72
    ) {
      return { matches: true, linked: false };
    }
  }

  const bodyLower = note.body.toLowerCase();
  const homeLower = game.homeTeam.toLowerCase();
  const awayLower = game.awayTeam.toLowerCase();
  if (
    (homeLower.length >= 4 && bodyLower.includes(homeLower)) ||
    (awayLower.length >= 4 && bodyLower.includes(awayLower))
  ) {
    return { matches: true, linked: false };
  }

  return { matches: false, linked: false };
}

export function selectNotesForGame(
  game: StandardGame,
  notes: ResearchNote[],
  opts: {
    freshnessDays?: number;
    linkedOnly?: boolean;
    nowMs?: number;
    maxCharsPerGame?: number;
  } = {}
): ResearchNote[] {
  const nowMs = opts.nowMs ?? Date.now();
  const freshnessDays = opts.freshnessDays ?? 14;
  const maxChars = opts.maxCharsPerGame ?? MAX_GAME_NOTES_CHARS;

  const matched: { note: ResearchNote; linked: boolean; updatedMs: number }[] = [];
  for (const n of notes) {
    if (isNoteExpired(n, nowMs)) continue;
    if (!isNoteFresh(n, freshnessDays, nowMs)) continue;
    const m = noteMatchesGame(game, n);
    if (!m.matches) continue;
    if (opts.linkedOnly && !m.linked) continue;
    matched.push({
      note: n,
      linked: m.linked,
      updatedMs: new Date(n.updatedAt || n.createdAt).getTime() || 0,
    });
  }

  // Linked notes first, then newest first
  matched.sort((a, b) => {
    if (a.linked !== b.linked) return a.linked ? -1 : 1;
    return b.updatedMs - a.updatedMs;
  });

  const out: ResearchNote[] = [];
  let chars = 0;
  for (const item of matched) {
    const snippetLen = Math.min(item.note.body.length, maxChars - chars);
    if (snippetLen <= 0) break;
    out.push({
      ...item.note,
      body: item.note.body.slice(0, snippetLen),
    });
    chars += snippetLen;
    if (chars >= maxChars) break;
  }
  return out;
}

export function directionFitsMarket(
  direction: SignalDirection,
  candidateMarket?: string
): boolean {
  if (direction === 'caution') return true;
  if (!candidateMarket) return true;
  const m = candidateMarket.toLowerCase();

  if (direction === 'supports_over') {
    return m.includes('over') || m.includes('total') || m.includes('btts') || m.includes('gg');
  }
  if (direction === 'supports_under') {
    return m.includes('under') || m.includes('total') || m.includes('ngg') || m.includes('btts');
  }
  if (direction === 'supports_home') {
    return (
      m.includes('home') ||
      m.includes('winner') ||
      m.includes('double chance') ||
      m.includes('1x') ||
      m.includes('12') ||
      m === '1'
    );
  }
  if (direction === 'supports_away') {
    return (
      m.includes('away') ||
      m.includes('winner') ||
      m.includes('double chance') ||
      m.includes('x2') ||
      m.includes('12') ||
      m === '2'
    );
  }
  return false;
}

export function entityMatchesGame(
  entity: string,
  game: { homeTeam: string; awayTeam: string; league?: string }
): boolean {
  const clean = normalizeTextForQuoteCheck(entity);
  if (!clean || clean.length < 2) return false;
  const home = normalizeTextForQuoteCheck(game.homeTeam);
  const away = normalizeTextForQuoteCheck(game.awayTeam);
  if (home.includes(clean) || clean.includes(home)) return true;
  if (away.includes(clean) || clean.includes(away)) return true;
  if (teamSimilarity(clean, game.homeTeam) >= 0.45) return true;
  if (teamSimilarity(clean, game.awayTeam) >= 0.45) return true;
  return false;
}

export function validateExtractedSignals(
  rawSignals: unknown[],
  opts: {
    userId: string;
    notesById: Map<string, ResearchNote>;
    game: { homeTeam: string; awayTeam: string; league?: string };
    candidateMarket?: string;
  }
): { validSignals: ExtractedSignal[]; droppedCount: number; reasons: string[] } {
  const validSignals: ExtractedSignal[] = [];
  const reasons: string[] = [];
  let droppedCount = 0;

  for (const raw of rawSignals) {
    if (!raw || typeof raw !== 'object') {
      droppedCount++;
      continue;
    }
    const s = raw as Partial<ExtractedSignal>;
    const noteId = typeof s.noteId === 'string' ? s.noteId : '';
    const note = opts.notesById.get(noteId);

    // 1. Ownership & existence
    if (!note || note.userId !== opts.userId) {
      droppedCount++;
      continue;
    }

    // 2. Topic, direction, strength checks
    if (!s.topic || !VALID_TOPICS.has(s.topic)) {
      droppedCount++;
      continue;
    }
    if (!s.direction || !VALID_DIRECTIONS.has(s.direction)) {
      droppedCount++;
      continue;
    }
    const strengthNum = Number(s.strength);
    if (strengthNum !== 1 && strengthNum !== 2 && strengthNum !== 3) {
      droppedCount++;
      continue;
    }

    // 3. Verbatim excerpt <= 25 words normalized substring check
    const excerpt = String(s.excerpt || '').trim();
    if (!excerpt || countWords(excerpt) > 25) {
      droppedCount++;
      continue;
    }
    const normNote = normalizeTextForQuoteCheck(note.body);
    const normExcerpt = normalizeTextForQuoteCheck(excerpt);
    if (!normExcerpt || !normNote.includes(normExcerpt)) {
      droppedCount++;
      continue;
    }

    // 4. Entity belongs to this match
    const entity = String(s.entity || '').trim();
    if (!entityMatchesGame(entity, opts.game)) {
      droppedCount++;
      continue;
    }

    // 5. Direction fits candidate market
    if (!directionFitsMarket(s.direction, opts.candidateMarket)) {
      droppedCount++;
      continue;
    }

    validSignals.push({
      noteId,
      entity,
      topic: s.topic,
      direction: s.direction,
      strength: strengthNum as 1 | 2 | 3,
      excerpt,
    });
    reasons.push(`Notes: ${note.title}: '${excerpt}'`);
  }

  return { validSignals, droppedCount, reasons };
}

export function summarizeSignalsForPick(
  signals: ExtractedSignal[],
  droppedCount: number,
  notesById: Map<string, ResearchNote>
): ValidatedSignalSummary {
  if (signals.length === 0) {
    return {
      signals: [],
      droppedCount,
      contextAvailable: false,
      contextScore: 0,
      cautionFlag: false,
      maxStrength: 0,
      confidence: 'Low',
      reasons: [],
      noteIdsUsed: [],
    };
  }

  let signedSum = 0;
  let cautionFlag = false;
  let maxStrength = 0;
  const noteIds = new Set<string>();
  const reasons: string[] = [];

  for (const s of signals) {
    noteIds.add(s.noteId);
    if (s.strength > maxStrength) maxStrength = s.strength;
    if (s.direction === 'caution') {
      cautionFlag = true;
      signedSum -= s.strength * 0.5;
    } else {
      signedSum += s.strength;
    }
    const title = notesById.get(s.noteId)?.title || 'Research note';
    reasons.push(`Notes: ${title}: '${s.excerpt}'`);
  }

  // Cap normalized score to 0..1 without using percentages
  const contextScore = Number(Math.max(0, Math.min(1, signedSum / 6)).toFixed(3));
  const absTotal = signals.reduce((sum, s) => sum + s.strength, 0);
  const confidence: 'Low' | 'Medium' | 'High' =
    absTotal >= 5 ? 'High' : absTotal >= 3 ? 'Medium' : 'Low';

  return {
    signals,
    droppedCount,
    contextAvailable: true,
    contextScore,
    cautionFlag,
    maxStrength,
    confidence,
    reasons,
    noteIdsUsed: Array.from(noteIds),
  };
}
