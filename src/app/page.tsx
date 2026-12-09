'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { BookieId, FilterStateV2, FilterTemplate, SelectedPick, Sport, SportLeagues, StandardGame, StrategyId, UserProfile } from '@/types';
import type { LegModelEstimate } from '@/lib/poissonModel';
import { STRATEGIES_META, StrategyRunResult, runPickStrategy } from '@/lib/strategies';
import { parseOddsInstruction } from '@/lib/targeting';
import { BOOKIE_CONFIGS } from '@/lib/constants';
import {
  AvailableGamesDisplayFilter,
  DEFAULT_DISPLAY_FILTER,
  DEFAULT_FILTER_STATE_V2,
  DEFAULT_TEMPLATES,
  createDefaultFilterStateV2,
  listActiveCardOptions,
  migrateFilterState,
} from '@/lib/filter-state';
import {
  mergeServerAndLocalTemplates,
  readLocalTemplates,
  sanitizeStoredTemplates,
  saveTemplateFlow,
  writeLocalTemplates,
} from '@/lib/templates';
import {
  evaluateAndFilterGames,
  applyDisplayFilters,
  pickRandomSelections,
  pickSmartSelections,
  mergePicksIntoSlip,
  calculateAccumulatorOdds,
  removeLeastPreferredPicks,
} from '@/lib/filterEngine';
import { groupLeaguesBySport } from '@/lib/sportybetParser';
import { FilterBar } from '@/components/FilterBar';
import { GameCard } from '@/components/GameCard';
import { BetslipDrawer } from '@/components/BetslipDrawer';
import { ExportModal } from '@/components/ExportModal';
import { AccountPanel } from '@/components/AccountPanel';
import { AiCoachPanel } from '@/components/AiCoachPanel';
import { AuthModal } from '@/components/AuthModal';
import { SavedSlipsModal } from '@/components/SavedSlipsModal';
import { ResultsModal } from '@/components/ResultsModal';
import { StatsModal } from '@/components/StatsModal';
import { AiAgentDrawer } from '@/components/AiAgentDrawer';
import { SettingsModal } from '@/components/SettingsModal';
import { OnboardingModal } from '@/components/OnboardingModal';
import { TopAlertBanner } from '@/components/TopAlertBanner';
import { KeyGuardModal } from '@/components/KeyGuardModal';
import {
  getCurrentUser,
  signOutUser,
  listSavedSlips,
  saveBetslip,
  updateSavedSlip,
  deleteSavedSlip,
} from '@/lib/storage';
import { getByokKeys, BYOK_CHANGED_EVENT } from '@/lib/byokStorage';
import { isVaultUnlocked, lockVault, getVaultUnlockedProviders } from '@/lib/key-vault';
import { ResearchNotesModal, NotePrefill } from '@/components/ResearchNotesModal';
import {
  MAX_GAME_NOTES_CHARS,
  MAX_RUN_NOTES_CHARS,
  ResearchNote,
  ValidatedSignalSummary,
  selectNotesForGame,
} from '@/lib/research';
import { DEFAULT_GUARDRAILS, normalizeGuardrails, PickGuardrails } from '@/lib/guardrails';
import { copyTextToClipboard } from '@/lib/clipboard';
import { AgentExecutionHooks } from '@/lib/agentActions';
import { buildPickLogEntries } from '@/lib/pickLog';
import { runPreparedBrowserAiJob } from '@/lib/llm/browserJobRunner';
import type { ValidatedResearchSignal } from '@/lib/strategies';
import { ByokKeys } from '@/types';
import {
  Dices,
  RefreshCw,
  ShieldCheck,
  CheckCheck,
  AlertTriangle,
  Flame,
  Layers,
  Zap,
  Building2,
  Sparkles,
  User,
  LogOut,
  Bookmark,
  Bot,
  Trophy,
  Plus,
  Key,
  Settings,
} from 'lucide-react';

function useDebouncedValue<T>(value: T, delay: number): T {
  const [debouncedValue, setDebouncedValue] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedValue(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);

  return debouncedValue;
}

export default function HomePage() {
  const [games, setGames] = useState<StandardGame[]>([]);
  const [leaguesBySport, setLeaguesBySport] = useState<SportLeagues | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string>('');

  const [criteria, setCriteria] = useState<FilterStateV2>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem('lottobet_filter_state_v2');
        if (raw) return migrateFilterState(JSON.parse(raw));
      } catch {
        // ignore invalid local JSON
      }
    }
    return DEFAULT_FILTER_STATE_V2;
  });
  const debouncedCriteria = useDebouncedValue(criteria, 100);
  const [displayFilter, setDisplayFilter] = useState<AvailableGamesDisplayFilter>(DEFAULT_DISPLAY_FILTER);
  const [customTemplates, setCustomTemplates] = useState<FilterTemplate[]>([]);
  const [templateStatusMsg, setTemplateStatusMsg] = useState<string | null>(null);

  const [selectedPicks, setSelectedPicks] = useState<SelectedPick[]>([]);
  const [estimatesByGameId, setEstimatesByGameId] = useState<Record<string, LegModelEstimate>>({});
  const [selectedStrategy, setSelectedStrategy] = useState<StrategyId>('autonomous');
  const [targetOddsInput, setTargetOddsInput] = useState<string>('');
  const [lastStrategyResult, setLastStrategyResult] = useState<StrategyRunResult | null>(null);
  const [stake, setStake] = useState<number>(50);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'all' | 'algo' | 'picked'>('all');
  const [algoPicks, setAlgoPicks] = useState<SelectedPick[]>([]);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isSavedSlipsModalOpen, setIsSavedSlipsModalOpen] = useState(false);
  const [isResultsModalOpen, setIsResultsModalOpen] = useState(false);
  const [isAiAgentOpen, setIsAiAgentOpen] = useState(false);
  const [statsGame, setStatsGame] = useState<StandardGame | null>(null);
  const [savedSlipsCount, setSavedSlipsCount] = useState<number>(0);
  const [lastBookingCode] = useState<string | undefined>();

  // Encrypted AI Key Vault, Research Notes & Guardrails state
  const [byok, setByok] = useState<ByokKeys>(getByokKeys());
  const [vaultTick, setVaultTick] = useState(0);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [isOnboardingModalOpen, setIsOnboardingModalOpen] = useState(false);
  const [researchNotes, setResearchNotes] = useState<ResearchNote[]>([]);
  const [useResearchNotes, setUseResearchNotes] = useState(true);
  const [guardrails, setGuardrails] = useState<PickGuardrails>(DEFAULT_GUARDRAILS);
  const [isResearchModalOpen, setIsResearchModalOpen] = useState(false);
  const [researchModalTab, setResearchModalTab] = useState<'notes' | 'guardrails'>('notes');
  const [notePrefill, setNotePrefill] = useState<NotePrefill | null>(null);
  const [researchFallbackMsg, setResearchFallbackMsg] = useState<string | null>(null);
  const [keyGuard, setKeyGuard] = useState<{
    isOpen: boolean;
    featureName: string;
    description?: string;
  }>({ isOpen: false, featureName: '' });

  // Active AI capability reflects strictly whether the browser Encrypted Vault is unlocked in memory
  const hasAiKey = vaultTick >= 0 && isVaultUnlocked();

  // Persist FilterStateV2 cleanly whenever saved filter criteria change
  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(
          'lottobet_filter_state_v2',
          JSON.stringify({ ...criteria, filterVersion: 2 })
        );
      } catch {
        // ignore quota errors
      }
    }
  }, [criteria]);

  // Initialize user session (server cookie + local slips) and onboarding prompt
  useEffect(() => {
    const localU = getCurrentUser();
    if (localU) {
      setUser(localU);
      setSavedSlipsCount(listSavedSlips(localU.username).length);
    }

    fetch('/api/auth/session')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.authenticated && data.user) {
          const u: UserProfile = {
            username: data.user.username,
            passwordHash: '',
            createdAt: new Date().toISOString(),
          };
          setUser(u);
          setSavedSlipsCount(listSavedSlips(u.username).length);
        }
      })
      .catch(() => null);

    const currentKeys = getByokKeys();
    setByok(currentKeys);
    if (!isVaultUnlocked() && !currentKeys.hasSkippedOnboarding) {
      setIsOnboardingModalOpen(true);
    }

    const handleByokChange = (e: Event) => {
      const custom = e as CustomEvent<ByokKeys>;
      if (custom.detail) {
        setByok(custom.detail);
      }
      setVaultTick((t) => t + 1);
    };
    window.addEventListener(BYOK_CHANGED_EVENT, handleByokChange);
    return () => window.removeEventListener(BYOK_CHANGED_EVENT, handleByokChange);
  }, []);

  // Load research notes, guardrails, and custom templates whenever signed-in user changes
  useEffect(() => {
    if (!user) {
      setResearchNotes([]);
      setGuardrails(DEFAULT_GUARDRAILS);
      setCustomTemplates([]);
      return;
    }

    const localCustom = readLocalTemplates(user.username);
    if (localCustom.length > 0) {
      setCustomTemplates(localCustom);
    }

    fetch('/api/templates')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.ok && Array.isArray(data.templates)) {
          const serverTpls = sanitizeStoredTemplates(data.templates);
          const merged = mergeServerAndLocalTemplates(serverTpls, readLocalTemplates(user.username));
          setCustomTemplates(merged);
          writeLocalTemplates(user.username, merged);
        }
      })
      .catch(() => null);

    fetch('/api/research')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.success && Array.isArray(data.notes)) {
          setResearchNotes(data.notes);
        }
      })
      .catch(() => null);
    fetch('/api/guardrails')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.success && data.guardrails) {
          setGuardrails(data.guardrails);
        }
      })
      .catch(() => null);
  }, [user]);

  // Refresh leg market-vs-model estimates in component state only (never localStorage)
  useEffect(() => {
    if (selectedPicks.length === 0) {
      setEstimatesByGameId({});
      return;
    }
    let cancelled = false;
    fetch('/api/model/estimates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ legs: selectedPicks }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.success && data.estimates) {
          setEstimatesByGameId(data.estimates);
        }
      })
      .catch(() => {
        // Keep existing state or let drawer render explicit Not fetched fallback
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPicks]);

  const commitPicks = (next: SelectedPick[] | ((prev: SelectedPick[]) => SelectedPick[])) => {
    setSelectedPicks(next);
  };

  // Fetch games from /api/odds
  const loadOdds = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/odds');
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to ingest match odds');
      }
      setGames(data.games || []);
      setLeaguesBySport(data.leaguesBySport || groupLeaguesBySport(data.games || []));
      setLastUpdated(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error fetching match odds';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOdds();
  }, []);

  const allTemplates = useMemo(
    () => [...DEFAULT_TEMPLATES, ...customTemplates],
    [customTemplates]
  );

  // Saved filter evaluations (used by AI pools & Slip builder)
  const evaluations = useMemo(() => {
    return evaluateAndFilterGames(games, debouncedCriteria);
  }, [games, debouncedCriteria]);

  // Display-filtered evaluations (P5: Sport / Filter / Odds range — never mutates saved filters)
  const displayedEvaluations = useMemo(() => {
    return applyDisplayFilters(games, debouncedCriteria, displayFilter, allTemplates);
  }, [games, debouncedCriteria, displayFilter, allTemplates]);

  const activeCardOptions = useMemo(
    () => listActiveCardOptions(debouncedCriteria),
    [debouncedCriteria]
  );

  const sportCounts = useMemo<Record<Sport, number>>(() => {
    const counts: Record<Sport, number> = { football: 0, tennis: 0, basketball: 0 };
    for (const g of games) {
      const s: Sport = g.sport === 'tennis' || g.sport === 'basketball' ? g.sport : 'football';
      counts[s]++;
    }
    return counts;
  }, [games]);

  // Extract unique available leagues for dropdown filter
  const availableLeagues = useMemo(() => {
    const set = new Set<string>();
    games.forEach((g) => {
      if (g.league) set.add(g.league);
    });
    return Array.from(set).sort();
  }, [games]);

  // Map of currently selected picks on the betslip by gameId for fast lookup
  const selectedPicksMap = useMemo(() => {
    const map = new Map<string, SelectedPick>();
    selectedPicks.forEach((p) => map.set(p.gameId, p));
    return map;
  }, [selectedPicks]);

  // Remaining available games (evaluations not already in the betslip)
  const remainingEvaluations = useMemo(() => {
    return evaluations.filter((ev) => !selectedPicksMap.has(ev.game.id));
  }, [evaluations, selectedPicksMap]);

  // Keep algo candidate picks in sync with remaining available games and pickCount
  useEffect(() => {
    setAlgoPicks((prev) => {
      const valid = prev.filter((p) => !selectedPicksMap.has(p.gameId));
      const targetCount = Math.max(1, Math.min(100, criteria.pickCount));
      if (valid.length === targetCount) return valid;
      return pickRandomSelections(remainingEvaluations, targetCount);
    });
  }, [remainingEvaluations, criteria.pickCount, selectedPicksMap]);

  const algoPicksGameIdSet = useMemo(() => {
    return new Set(algoPicks.map((p) => p.gameId));
  }, [algoPicks]);

  // Handle changing target company
  const handleCompanyChange = (bookie: 'ALL' | BookieId) => {
    setCriteria((prev) => ({ ...prev, selectedCompany: bookie }));
    if (bookie === 'sportybet:ke' && stake < 15) {
      setStake(15);
    }
  };

  /** Toggle full-market-data filter — for testing real booking codes */
  const handleUseBookableOnly = () => {
    setCriteria((prev) => ({ ...prev, requireFullMarketData: !prev.requireFullMarketData }));
  };

  /** AI pick `count` new games from remaining, ADD to slip */
  const handleAddAiPicks = (count: number) => {
    if (!hasAiKey) {
      setKeyGuard({
        isOpen: true,
        featureName: 'AI Picks',
        description:
          'AI Picks use analysis to evaluate H2H historical records, team form gaps, and bookmaker pricing deviations. Unlock your encrypted API key in Settings to use AI Picks.',
      });
      return;
    }
    const n = Math.max(1, Math.min(100, count || criteria.pickCount));
    const exclude = new Set<string>(selectedPicks.map((p) => p.gameId));
    const fresh = pickSmartSelections(evaluations, n, exclude);
    if (fresh.length === 0) return;
    commitPicks((prev) => mergePicksIntoSlip(prev, fresh));
  };

  /** Random pick `count` new games from remaining, ADD to slip */
  const handleAddRandomPicks = (count: number) => {
    const n = Math.max(1, Math.min(100, count || criteria.pickCount));
    const fresh = pickRandomSelections(remainingEvaluations, n);
    if (fresh.length === 0) return;
    commitPicks((prev) => mergePicksIntoSlip(prev, fresh));
  };

  /**
   * Shuffle: drops down to either "staging" (Staging Area) or "slip" (In Slip)
   * Supports both 'ai' (educated analysis) and 'random' modes.
   */
  const handleShuffle = (target: 'staging' | 'slip', count?: number, mode?: 'ai' | 'random') => {
    const n = Math.max(1, Math.min(100, count || criteria.pickCount));
    const effectiveMode = mode || criteria.pickingStrategy || 'ai';

    if (effectiveMode === 'ai' && !hasAiKey) {
      setKeyGuard({
        isOpen: true,
        featureName: 'AI Shuffle',
        description:
          'AI Shuffle analyzes squad momentum and H2H. Configure your API key in Settings or use Random Shuffle.',
      });
      return;
    }

    if (target === 'staging') {
      const fresh =
        effectiveMode === 'ai'
          ? pickSmartSelections(remainingEvaluations, n)
          : pickRandomSelections(remainingEvaluations, n);
      setAlgoPicks(fresh);
    } else {
      if (selectedPicks.length === 0) return;
      const locked = selectedPicks.filter((p) => p.locked);
      const needed = Math.max(0, selectedPicks.length - locked.length);
      const lockedIds = new Set(locked.map((p) => p.gameId));
      const pool = evaluations.filter((e) => !lockedIds.has(e.game.id));
      const fresh =
        needed === 0
          ? []
          : effectiveMode === 'ai'
            ? pickSmartSelections(pool, needed)
            : pickRandomSelections(pool, needed);
      commitPicks([...locked, ...fresh]);
    }
  };

  /**
   * Next (Add Next):
   * Adds candidate Pick N games from staging area (or up to N from remaining games) to betslip.
   */
  const handlePickPicks = (count?: number) => {
    const n = Math.max(1, Math.min(100, count || criteria.pickCount));
    const toAdd = algoPicks.length > 0 ? algoPicks.slice(0, n) : pickRandomSelections(remainingEvaluations, n);
    if (toAdd.length === 0) return;
    commitPicks((prev) => mergePicksIntoSlip(prev, toAdd));
  };

  /**
   * Remove games you can "do without with" (least preferred, highest risk legs).
   */
  const handleRemoveGames = (count: number) => {
    const n = Math.max(1, Math.min(100, count || criteria.pickCount));
    commitPicks((prev) => removeLeastPreferredPicks(prev, n));
  };

  /** Reset filter criteria to defaults without clearing the betslip */
  const handleResetFiltersKeepSlip = () => {
    setCriteria(createDefaultFilterStateV2());
  };

  /** P7/P8/P10: Build picks using chosen strategy, guardrails, and optional browser-validated research notes */
  const handleBuildStrategySlip = async (addToSlip: boolean) => {
    setResearchFallbackMsg(null);
    const parsed = parseOddsInstruction(targetOddsInput, criteria.pickCount || 5);
    const exclude = addToSlip ? new Set(selectedPicks.map((p) => p.gameId)) : new Set<string>();

    const signalsByGameId: Record<string, ValidatedResearchSignal[]> = {};
    const signalSummariesByGameId: Record<string, ValidatedSignalSummary> = {};

    if (useResearchNotes && researchNotes.length > 0 && user) {
      const unlockedProviders = getVaultUnlockedProviders();
      if (unlockedProviders.length === 0) {
        setResearchFallbackMsg('Notes could not be used (AI key vault is locked); picks use market data.');
      } else {
        const provider = unlockedProviders[0];
        let runChars = 0;
        const matchedGames = evaluations
          .filter((ev) => !exclude.has(ev.game.id))
          .slice(0, 10);
        for (const ev of matchedGames) {
          if (runChars >= MAX_RUN_NOTES_CHARS) break;
          const gameNotes = selectNotesForGame(ev.game, researchNotes, {
            freshnessDays: guardrails.notesFreshnessDays,
            linkedOnly: guardrails.linkedNotesOnly,
            maxCharsPerGame: MAX_GAME_NOTES_CHARS,
          });
          if (gameNotes.length === 0) continue;
          runChars += gameNotes.reduce((s, n) => s + n.body.length, 0);
          try {
            const job = await runPreparedBrowserAiJob({
              kind: 'extract_signals',
              provider,
              prepareBody: {
                matchIdentity: {
                  gameId: ev.game.id,
                  homeTeam: ev.game.homeTeam,
                  awayTeam: ev.game.awayTeam,
                  sport: ev.game.sport || 'football',
                  league: ev.game.league,
                  candidateMarkets: ev.eligiblePicks.map((p) => p.marketName),
                },
                notesPayload: gameNotes.map((n) => ({
                  noteId: n.id,
                  title: n.title,
                  sport: n.sport,
                  tags: n.tags,
                  body: n.body,
                })),
              },
            });
            if (job.ok && job.data.summary) {
              const summary = job.data.summary as ValidatedSignalSummary;
              signalSummariesByGameId[ev.game.id] = summary;
              signalsByGameId[ev.game.id] = summary.signals.map((s) => ({
                ...s,
                noteTitle: gameNotes.find((n) => n.id === s.noteId)?.title || 'Note',
              }));
            } else if (!job.ok) {
              setResearchFallbackMsg('Notes could not be used; picks use market data.');
            }
          } catch {
            setResearchFallbackMsg('Notes could not be used; picks use market data.');
          }
        }
      }
    }

    const res = runPickStrategy({
      strategy: selectedStrategy,
      evaluations,
      count: criteria.pickCount || 5,
      oddsInstruction: parsed,
      estimatesByGameId,
      signalsByGameId,
      signalSummariesByGameId,
      guardrails,
      excludeGameIds: exclude,
    });
    setLastStrategyResult(res);
    if (res.picks.length > 0) {
      const logEntries = buildPickLogEntries({
        result: res,
        estimatesByGameId,
        signalsByGameId,
      });
      if (logEntries.length > 0) {
        fetch('/api/pick-log', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ entries: logEntries }),
        }).catch(() => null);
      }
      if (addToSlip) {
        commitPicks((prev) => mergePicksIntoSlip(prev, res.picks));
      } else {
        setAlgoPicks(res.picks);
        setActiveTab('algo');
      }
    }
  };

  const handleApplyTemplate = (tplId: string) => {
    const tpl = allTemplates.find((t) => t.id === tplId);
    if (!tpl) return;
    setCriteria({
      ...migrateFilterState(tpl.filter),
      pickCount: criteria.pickCount,
      timeframeHours: criteria.timeframeHours,
      searchQuery: criteria.searchQuery,
      selectedLeague: criteria.selectedLeague,
    });
    setTemplateStatusMsg(`Applied "${tpl.name}"`);
    setTimeout(() => setTemplateStatusMsg(null), 2500);
  };

  const handleSaveTemplate = async (name: string) => {
    const outcome = await saveTemplateFlow({
      user,
      name,
      filter: criteria,
      existingLocal: customTemplates,
    });
    if (outcome.templates) {
      setCustomTemplates(outcome.templates);
    }
    setTemplateStatusMsg(outcome.message);
    return { ok: outcome.ok, message: outcome.message };
  };

  const handleDeleteTemplate = async (tplId: string) => {
    const target = customTemplates.find((t) => t.id === tplId);
    if (!target) return { ok: false, message: 'Template not found' };
    if (target.isDefault) return { ok: false, message: 'Built-in default templates cannot be deleted.' };

    if (!user) {
      setTemplateStatusMsg('Sign in to delete templates');
      return { ok: false, message: 'Sign in to delete templates' };
    }

    if (target.localOnly) {
      const next = customTemplates.filter((t) => t.id !== tplId);
      setCustomTemplates(next);
      writeLocalTemplates(user.username, next);
      setTemplateStatusMsg('Deleted local template');
      return { ok: true, message: 'Deleted local template' };
    }

    try {
      const res = await fetch(`/api/templates?id=${encodeURIComponent(tplId)}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        const msg = data.error || 'Failed to delete template';
        setTemplateStatusMsg(msg);
        return { ok: false, message: msg };
      }
      const serverTpls = sanitizeStoredTemplates(data.templates || []);
      const merged = mergeServerAndLocalTemplates(serverTpls, customTemplates.filter((t) => t.id !== tplId));
      setCustomTemplates(merged);
      writeLocalTemplates(user.username, merged);
      setTemplateStatusMsg('Deleted template');
      return { ok: true, message: 'Deleted template' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete template';
      setTemplateStatusMsg(msg);
      return { ok: false, message: msg };
    }
  };

  /** Solo button on any filter box snaps selecting area to only that filter */
  const handleSoloFilter = (_market: string) => {
    setActiveTab('algo');
  };

  // Toggle selection on/off for a given pick
  const handleTogglePick = (pick: SelectedPick) => {
    commitPicks((prev) => {
      const exists = prev.some((p) => p.gameId === pick.gameId);
      if (exists) {
        return prev.filter((p) => p.gameId !== pick.gameId);
      } else {
        return [...prev, pick];
      }
    });
  };

  // Select a specific market pick for a match
  const handleSelectSpecificPick = (pick: SelectedPick) => {
    commitPicks((prev) => {
      const filtered = prev.filter((p) => p.gameId !== pick.gameId);
      return [...filtered, pick];
    });
  };

  // Remove individual pick
  const handleRemovePick = (gameId: string) => {
    commitPicks((prev) => prev.filter((p) => p.gameId !== gameId));
  };

  // Clear entire slip
  const handleClearSlip = () => {
    commitPicks([]);
  };

  const agentHooks: AgentExecutionHooks = {
    isAuthenticated: Boolean(user),
    activeSlip: selectedPicks,
    availableGames: games,
    setFilters: (patch) => {
      setCriteria((prev) => migrateFilterState({ ...prev, ...patch }));
    },
    toggleSport: (sport, enabled) => {
      setCriteria((prev) => ({
        ...prev,
        filterVersion: 2,
        sports: {
          ...prev.sports,
          [sport]: {
            ...prev.sports[sport],
            enabled: enabled !== undefined ? enabled : !prev.sports[sport].enabled,
          },
        },
      }));
    },
    resetFilters: () => {
      setCriteria(createDefaultFilterStateV2());
    },
    applyTemplate: ({ id, name }) => {
      const found = allTemplates.find(
        (t) => (id && t.id === id) || (name && t.name.trim().toLowerCase() === name.trim().toLowerCase())
      );
      if (!found) return { ok: false, message: `Template "${name || id}" not found` };
      handleApplyTemplate(found.id);
      return { ok: true, message: `Applied template '${found.name}'` };
    },
    saveTemplate: (name) => handleSaveTemplate(name),
    updateTemplate: async ({ id, name }) => {
      const existing = customTemplates.find(
        (t) => (id && t.id === id) || t.name.trim().toLowerCase() === name.trim().toLowerCase()
      );
      return saveTemplateFlow({
        user,
        name,
        filter: criteria,
        existingId: existing?.id,
        existingLocal: customTemplates,
      }).then((outcome) => {
        if (outcome.templates) setCustomTemplates(outcome.templates);
        setTemplateStatusMsg(outcome.message);
        return outcome;
      });
    },
    deleteTemplate: async ({ id, name }) => {
      const target = allTemplates.find(
        (t) => (id && t.id === id) || (name && t.name.trim().toLowerCase() === name.trim().toLowerCase())
      );
      if (!target) return { ok: false, message: `Template "${name || id}" not found` };
      return handleDeleteTemplate(target.id);
    },
    setStrategy: (strategy) => {
      setSelectedStrategy(strategy);
    },
    setGuardrails: async (patch) => {
      if (!user) return { ok: false, message: 'Sign in to save guardrails' };
      const next = normalizeGuardrails({ ...guardrails, ...patch });
      try {
        const res = await fetch('/api/guardrails', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ guardrails: next }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          return { ok: false, message: data.error || 'Failed to update guardrails' };
        }
        setGuardrails(data.guardrails || next);
        return { ok: true, message: 'Updated guardrails' };
      } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : 'Failed to update guardrails' };
      }
    },
    addPicks: ({ picks, count, targetInstruction }) => {
      const prevSlip = [...selectedPicks];
      if (Array.isArray(picks) && picks.length > 0) {
        const resolved: SelectedPick[] = [];
        for (const p of picks) {
          if (!p || typeof p !== 'object') continue;
          const obj = p as { gameId?: string; pick?: string; marketName?: string };
          const ev = evaluations.find((e) => e.game.id === obj.gameId);
          const match =
            ev?.eligiblePicks.find(
              (ep) =>
                (!obj.pick || ep.pick === obj.pick) &&
                (!obj.marketName || ep.marketName === obj.marketName)
            ) || ev?.eligiblePicks[0];
          if (match) resolved.push(match);
        }
        if (resolved.length > 0) {
          commitPicks((prev) => mergePicksIntoSlip(prev, resolved));
          return {
            ok: true,
            message: `Added ${resolved.length} picks to slip`,
            undo: () => commitPicks(prevSlip),
          };
        }
      }
      const parsed = targetInstruction
        ? parseOddsInstruction(targetInstruction, count || criteria.pickCount || 5)
        : undefined;
      const res = runPickStrategy({
        strategy: selectedStrategy,
        evaluations,
        count: count || criteria.pickCount || 5,
        oddsInstruction: parsed,
        estimatesByGameId,
        guardrails,
        excludeGameIds: new Set(prevSlip.map((p) => p.gameId)),
      });
      if (res.picks.length === 0) {
        return { ok: false, message: 'No eligible picks matched filters & guardrails' };
      }
      commitPicks((prev) => mergePicksIntoSlip(prev, res.picks));
      return {
        ok: true,
        message: `Added ${res.picks.length} picks (${res.totalOdds}x)`,
        undo: () => commitPicks(prevSlip),
      };
    },
    removeLeg: ({ gameId, teamName }) => {
      const prevSlip = [...selectedPicks];
      const norm = teamName?.trim().toLowerCase();
      const target = selectedPicks.find(
        (p) =>
          (gameId && p.gameId === gameId) ||
          (norm &&
            (p.homeTeam.toLowerCase().includes(norm) || p.awayTeam.toLowerCase().includes(norm)))
      );
      if (!target) return { ok: false, message: 'Leg not found on slip' };
      commitPicks((prev) => prev.filter((p) => p.gameId !== target.gameId));
      return {
        ok: true,
        message: `Removed ${target.homeTeam} vs ${target.awayTeam}`,
        undo: () => commitPicks(prevSlip),
      };
    },
    clearSlip: () => {
      const prevSlip = [...selectedPicks];
      commitPicks([]);
      return {
        ok: true,
        message: `Cleared ${prevSlip.length} legs from slip`,
        undo: () => commitPicks(prevSlip),
      };
    },
    greyLeg: (gameId, greyed) => {
      const prevSlip = [...selectedPicks];
      if (!selectedPicks.some((p) => p.gameId === gameId)) {
        return { ok: false, message: 'Leg not found on slip' };
      }
      commitPicks((prev) => prev.map((p) => (p.gameId === gameId ? { ...p, greyed } : p)));
      return {
        ok: true,
        message: `${greyed ? 'Muted' : 'Unmuted'} leg`,
        undo: () => commitPicks(prevSlip),
      };
    },
    lockLeg: (gameId, locked) => {
      const prevSlip = [...selectedPicks];
      if (!selectedPicks.some((p) => p.gameId === gameId)) {
        return { ok: false, message: 'Leg not found on slip' };
      }
      commitPicks((prev) => prev.map((p) => (p.gameId === gameId ? { ...p, locked } : p)));
      return {
        ok: true,
        message: `${locked ? 'Locked' : 'Unlocked'} leg`,
        undo: () => commitPicks(prevSlip),
      };
    },
    swapLeg: ({ oldGameId, newGameId, pick, marketName }) => {
      const prevSlip = [...selectedPicks];
      const ev = evaluations.find((e) => e.game.id === newGameId);
      const nextPick =
        ev?.eligiblePicks.find(
          (ep) => (!pick || ep.pick === pick) && (!marketName || ep.marketName === marketName)
        ) || ev?.eligiblePicks[0];
      if (!nextPick) return { ok: false, message: 'Replacement fixture pick not found' };
      commitPicks((prev) => {
        const filtered = oldGameId ? prev.filter((p) => p.gameId !== oldGameId) : prev.slice(1);
        return mergePicksIntoSlip(filtered, [nextPick]);
      });
      return {
        ok: true,
        message: `Swapped to ${nextPick.homeTeam} vs ${nextPick.awayTeam} (${nextPick.pick})`,
        undo: () => commitPicks(prevSlip),
      };
    },
    saveSlip: (name) => {
      if (!user) return { ok: false, message: 'Sign in to save slips' };
      if (selectedPicks.length === 0) return { ok: false, message: 'Betslip is empty' };
      const saved = saveBetslip(name, selectedPicks, { stake });
      if (!saved) return { ok: false, message: 'Failed to save betslip' };
      setSavedSlipsCount(listSavedSlips(user.username).length);
      return { ok: true, message: `Saved slip '${saved.name}'` };
    },
    renameSlip: ({ id, oldName, newName }) => {
      if (!user) return { ok: false, message: 'Sign in to rename slips' };
      const list = listSavedSlips(user.username);
      const target = list.find(
        (s) => (id && s.id === id) || (oldName && s.name.trim().toLowerCase() === oldName.trim().toLowerCase())
      );
      if (!target) return { ok: false, message: 'Saved slip not found' };
      updateSavedSlip(target.id, { name: newName });
      setSavedSlipsCount(listSavedSlips(user.username).length);
      return { ok: true, message: `Renamed slip to '${newName}'` };
    },
    deleteSlip: ({ id, name }) => {
      if (!user) return { ok: false, message: 'Sign in to delete slips' };
      const list = listSavedSlips(user.username);
      const target = list.find(
        (s) => (id && s.id === id) || (name && s.name.trim().toLowerCase() === name.trim().toLowerCase())
      );
      if (!target) return { ok: false, message: 'Saved slip not found' };
      deleteSavedSlip(target.id);
      setSavedSlipsCount(listSavedSlips(user.username).length);
      return { ok: true, message: `Deleted slip '${target.name}'` };
    },
    generateBookCode: async () => {
      if (selectedPicks.length === 0) return { ok: false, message: 'Betslip is empty' };
      try {
        const res = await fetch('/api/generate-code', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            selections: selectedPicks,
            bookie: 'sportybet:ke',
            stake,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          return { ok: false, message: data.error || 'Could not generate booking code' };
        }
        return { ok: true, message: `SportyBet booking code: ${data.bookingCode}` };
      } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : 'Booking code failed' };
      }
    },
    shareSlip: async () => {
      if (selectedPicks.length === 0) return { ok: false, message: 'Betslip is empty' };
      const lines = selectedPicks.map(
        (p, idx) => `${idx + 1}. ${p.homeTeam} vs ${p.awayTeam} — ${p.marketName}: ${p.pick} @ ${p.odd.toFixed(2)}`
      );
      const ok = await copyTextToClipboard(`${lines.join('\n')}\nTotal Odds: ${totalOdds}x`);
      return ok
        ? { ok: true, message: 'Copied slip summary to clipboard' }
        : { ok: false, message: 'Clipboard copy unavailable' };
    },
    navigate: (path) => {
      if (typeof window !== 'undefined' && path === '/') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    openModal: (modal) => {
      if (modal === 'settings') setIsSettingsModalOpen(true);
      else if (modal === 'betslip') setIsExportModalOpen(true);
      else if (modal === 'account') setIsAuthModalOpen(true);
      else if (modal === 'saved_slips') setIsSavedSlipsModalOpen(true);
      else if (modal === 'results') setIsResultsModalOpen(true);
      else if (modal === 'research') {
        setResearchModalTab('notes');
        setIsResearchModalOpen(true);
      } else if (modal === 'guardrails') {
        setResearchModalTab('guardrails');
        setIsResearchModalOpen(true);
      }
    },
    scrollTo: (target) => {
      if (typeof document === 'undefined') return;
      if (target === 'top') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      document.getElementById(`section-${target}`)?.scrollIntoView({ behavior: 'smooth' });
    },
    changeSetting: (key, value) => {
      if (key === 'stake' && typeof value === 'number') {
        const prevStake = stake;
        setStake(value);
        return { ok: true, message: `Updated stake to ${value}`, undo: () => setStake(prevStake) };
      }
      if (key === 'useResearchNotes' && typeof value === 'boolean') {
        const prev = useResearchNotes;
        setUseResearchNotes(value);
        return {
          ok: true,
          message: `Turned research notes ${value ? 'on' : 'off'}`,
          undo: () => setUseResearchNotes(prev),
        };
      }
      const prevCriteria = criteria;
      setCriteria((prev) => ({ ...prev, [key]: value }));
      return {
        ok: true,
        message: `Updated ${key}`,
        undo: () => setCriteria(prevCriteria),
      };
    },
    addResearchNote: async (note) => {
      if (!user) return { ok: false, message: 'Sign in to add research notes' };
      try {
        const res = await fetch('/api/research', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(note),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          return { ok: false, message: data.error || 'Failed to add research note' };
        }
        if (data.note) setResearchNotes((prev) => [data.note, ...prev]);
        return { ok: true, message: `Saved research note '${note.title}'` };
      } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : 'Failed to add note' };
      }
    },
    updateResearchNote: async (args) => {
      if (!user) return { ok: false, message: 'Sign in to update research notes' };
      try {
        const res = await fetch('/api/research', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(args),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          return { ok: false, message: data.error || 'Failed to update research note' };
        }
        if (data.note) {
          setResearchNotes((prev) => prev.map((n) => (n.id === data.note.id ? data.note : n)));
        }
        return { ok: true, message: `Updated research note` };
      } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : 'Failed to update note' };
      }
    },
    deleteResearchNote: async (id) => {
      if (!user) return { ok: false, message: 'Sign in to delete research notes' };
      try {
        const res = await fetch(`/api/research?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          return { ok: false, message: data.error || 'Failed to delete research note' };
        }
        setResearchNotes((prev) => prev.filter((n) => n.id !== id));
        return { ok: true, message: 'Deleted research note' };
      } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : 'Failed to delete note' };
      }
    },
  };

  // Separate Accumulator Odds for Staging Area and In-Slip
  const totalOdds = useMemo(() => calculateAccumulatorOdds(selectedPicks), [selectedPicks]);
  const stagingOdds = useMemo(() => calculateAccumulatorOdds(algoPicks), [algoPicks]);

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100 pb-36">
      {/* Top Persistent Alert Banner for Keyless / Guest Mode */}
      <TopAlertBanner
        isMissingKeys={!hasAiKey}
        onOpenSettings={() => setIsSettingsModalOpen(true)}
      />

      {/* Top Navbar */}
      <header className="sticky top-0 z-30 bg-[#0d1422]/90 backdrop-blur-md border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          {/* Logo & Branding */}
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-emerald-500 to-teal-400 p-0.5 shadow-lg shadow-emerald-500/20">
              <div className="w-full h-full bg-[#0d1422] rounded-[10px] flex items-center justify-center text-emerald-400">
                <Dices className="w-5 h-5" />
              </div>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-extrabold tracking-tight text-white flex items-center">
                  Lotto<span className="text-emerald-400">Bet</span>
                </h1>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-bold">
                  KE v1.0
                </span>
              </div>
              <p className="text-[11px] text-slate-400 hidden sm:block">
                SportyBet Odds Filtering &amp; Betslip Generator
              </p>
            </div>
          </div>

          {/* Right Header Status Controls */}
          <div className="flex items-center gap-2.5">
            <div className="hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-300">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>SportyBet Live Odds</span>
              {lastUpdated && <span className="text-slate-400 font-mono">({lastUpdated})</span>}
            </div>

            <button
              onClick={loadOdds}
              disabled={loading}
              className="p-2 bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white rounded-xl border border-slate-800 text-xs flex items-center gap-1.5 transition-all"
              title="Refresh match odds"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-emerald-400' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            {/* BYOK Settings Panel Button */}
            <button
              onClick={() => setIsSettingsModalOpen(true)}
              className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-all ${
                hasAiKey
                  ? 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200'
                  : 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/40 text-amber-300'
              }`}
              title="Manage Bring Your Own Key (BYOK) API keys"
            >
              <Key className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Settings</span>
              {!hasAiKey && (
                <span className="text-[9px] bg-amber-500/30 text-amber-300 px-1 py-0.2 rounded font-mono font-bold">
                  BYOK
                </span>
              )}
            </button>

            {/* Yesterday's Results & Saved Betslip Tracking Button */}
            <button
              onClick={() => setIsResultsModalOpen(true)}
              className="px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-bold text-xs flex items-center gap-1.5 shadow-sm transition-all"
              title="View yesterday's match results and saved betslip results from free credible sources"
            >
              <Trophy className="w-3.5 h-3.5 text-amber-400" />
              <span>Results</span>
            </button>

            {/* AI Agent Button */}
            <button
              onClick={() => setIsAiAgentOpen(true)}
              className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-500/20 to-teal-500/20 hover:from-emerald-500/30 hover:to-teal-500/30 border border-emerald-500/40 text-emerald-300 font-bold text-xs flex items-center gap-1.5 shadow-sm transition-all"
              title="Open AI Betting Agent to discuss and build slips"
            >
              <Bot className="w-3.5 h-3.5 text-emerald-400" />
              <span>AI Agent</span>
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            </button>

            {/* Saved Slips & User Account */}
            {user ? (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setIsSavedSlipsModalOpen(true)}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 flex items-center gap-1.5 transition-colors"
                  title="View, edit, or concatenate saved betslips"
                >
                  <Bookmark className="w-3.5 h-3.5 text-amber-400" />
                  <span className="hidden sm:inline">Saved Slips</span>
                  <span className="px-1.5 py-0.2 rounded-full bg-slate-800 text-[10px] text-amber-400 font-mono font-bold">
                    {savedSlipsCount}
                  </span>
                </button>

                <div className="flex items-center gap-1.5 pl-1.5 border-l border-slate-800">
                  <div className="flex items-center gap-1 px-2 py-1 rounded-xl bg-slate-900/80 border border-slate-800 text-xs font-mono font-bold text-emerald-400">
                    <User className="w-3 h-3" />
                    <span>@{user.username}</span>
                  </div>
                  <button
                    onClick={() => {
                      fetch('/api/auth/signout', { method: 'POST' }).catch(() => null);
                      lockVault();
                      setVaultTick((t) => t + 1);
                      signOutUser();
                      setUser(null);
                      setSavedSlipsCount(0);
                    }}
                    className="p-1.5 rounded-xl text-slate-400 hover:text-red-400 hover:bg-slate-800 transition-colors"
                    title="Sign out"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <button
                onClick={() => setIsAuthModalOpen(true)}
                className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all"
              >
                <User className="w-3.5 h-3.5 text-emerald-400" />
                <span>Sign In</span>
              </button>
            )}

            <button
              onClick={() => setIsExportModalOpen(true)}
              disabled={selectedPicks.length === 0}
              className="px-3.5 py-1.5 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-bold text-xs rounded-xl shadow-md shadow-emerald-500/20 flex items-center gap-1.5 transition-all"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Get Code</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-6">
        {/* Quick Highlights Banner with separate accumulators for Staging Area & In Slip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
          {/* Card 1: Staging Area Accumulator */}
          <div className="bg-[#111927] border border-amber-500/30 rounded-xl p-3 flex items-center gap-3">
            <div className="p-2.5 rounded-lg bg-amber-500/10 text-amber-400">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[11px] text-slate-400 uppercase tracking-wider block">
                Staging Area ({algoPicks.length})
              </span>
              <span className="text-lg font-black text-amber-400 font-mono">
                {stagingOdds.toLocaleString()}x
              </span>
            </div>
          </div>

          {/* Card 2: In Betslip Accumulator */}
          <div className="bg-[#111927] border border-emerald-500/30 rounded-xl p-3 flex items-center gap-3">
            <div className="p-2.5 rounded-lg bg-emerald-500/10 text-emerald-400">
              <CheckCheck className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[11px] text-slate-400 uppercase tracking-wider block">
                In Betslip ({selectedPicks.length})
              </span>
              <span className="text-lg font-black text-emerald-400 font-mono">
                {totalOdds.toLocaleString()}x
              </span>
            </div>
          </div>

          {/* Card 3: Eligible Pool */}
          <div className="bg-[#111927] border border-slate-800/80 rounded-xl p-3 flex items-center gap-3">
            <div className="p-2.5 rounded-lg bg-blue-500/10 text-blue-400">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[11px] text-slate-400 uppercase tracking-wider block">Eligible Pool</span>
              <span className="text-lg font-black text-white font-mono">{evaluations.length} Matches</span>
            </div>
          </div>

          {/* Card 4: Active Company */}
          <div className="bg-[#111927] border border-slate-800/80 rounded-xl p-3 flex items-center gap-3">
            <div className="p-2.5 rounded-lg bg-purple-500/10 text-purple-400">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[11px] text-slate-400 uppercase tracking-wider block">Active Company</span>
              <span className="text-xs font-bold text-slate-200">
                {criteria.selectedCompany === 'ALL'
                  ? 'All (SportyBet)'
                  : BOOKIE_CONFIGS[criteria.selectedCompany].shortName}
              </span>
            </div>
          </div>
        </div>

        {/* Filter Configuration Bar with Per-Sport Panels & Sub-Selection Bounds */}
        <FilterBar
          criteria={criteria}
          onChange={setCriteria}
          availableLeagues={availableLeagues}
          leaguesBySport={leaguesBySport}
          totalEligibleMatches={remainingEvaluations.length}
          sportCounts={sportCounts}
          templates={allTemplates}
          onApplyTemplate={handleApplyTemplate}
          onSaveTemplate={handleSaveTemplate}
          onDeleteTemplate={handleDeleteTemplate}
          templateStatusMsg={templateStatusMsg}
          onNextAdd={handlePickPicks}
          onShuffle={handleShuffle}
          onAddAiPicks={handleAddAiPicks}
          onAddRandomPicks={handleAddRandomPicks}
          onRemoveGames={handleRemoveGames}
          onSoloFilter={handleSoloFilter}
          hasAiKey={hasAiKey}
          onRequireKey={(feature) =>
            setKeyGuard({
              isOpen: true,
              featureName: feature,
              description:
                'This feature requires an active AI provider API key. Configure your private key in Settings to unlock all capabilities.',
            })
          }
        />

        {/* P7/P8: Pick Strategy Selector & Targeted Odds Bar */}
        <div className="mb-4 p-3 rounded-xl bg-[#0d1422] border border-slate-800 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                Pick Strategy:
              </span>
              <div className="inline-flex rounded-lg bg-[#0b111e] border border-slate-700 p-0.5">
                {STRATEGIES_META.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setSelectedStrategy(st.id)}
                    title={st.description}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                      selectedStrategy === st.id
                        ? 'bg-emerald-500 text-slate-950 font-bold'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={targetOddsInput}
                onChange={(e) => setTargetOddsInput(e.target.value)}
                placeholder='Optional target: e.g. "20 odds", "a 2.0 game", "1.4 to 1.6"'
                aria-label="Target odds instruction"
                className="w-64 sm:w-72 bg-[#0b111e] border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={() => handleBuildStrategySlip(false)}
                disabled={evaluations.length === 0}
                className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 text-[11px] font-bold disabled:opacity-40"
              >
                Preview Strategy
              </button>
              <button
                type="button"
                onClick={() => handleBuildStrategySlip(true)}
                disabled={evaluations.length === 0}
                className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-bold disabled:opacity-40"
              >
                Add Strategy Picks
              </button>
            </div>
          </div>

          {/* P10: Research Notes switch & Guardrails access */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/70 text-[11px]">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useResearchNotes}
                  onChange={(e) => setUseResearchNotes(e.target.checked)}
                />
                <span className="font-semibold">Use research notes ({researchNotes.length})</span>
              </label>
              <span className="text-slate-400">
                Notes are sent to the AI provider you configured when this is on
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setNotePrefill(null);
                  setResearchModalTab('notes');
                  setIsResearchModalOpen(true);
                }}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 font-semibold"
              >
                Research ({researchNotes.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setNotePrefill(null);
                  setResearchModalTab('guardrails');
                  setIsResearchModalOpen(true);
                }}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 font-semibold"
              >
                Guardrails
              </button>
            </div>
          </div>

          {researchFallbackMsg && (
            <p className="text-[11px] text-amber-300">{researchFallbackMsg}</p>
          )}

          {lastStrategyResult && (
            <div className="p-2.5 rounded-lg bg-[#090d16] border border-slate-800 text-[11px] text-slate-300 space-y-1">
              <div className="flex flex-wrap items-center gap-3 font-mono">
                <span>
                  Strategy: <strong className="text-emerald-300">{lastStrategyResult.strategy}</strong>
                </span>
                <span>
                  Legs: <strong className="text-white">{lastStrategyResult.picks.length}</strong>
                </span>
                <span>
                  Total Odds: <strong className="text-amber-300">{lastStrategyResult.totalOdds}x</strong>
                </span>
                {lastStrategyResult.anchorGameIds && (
                  <span>
                    Anchors: <strong>{lastStrategyResult.anchorGameIds.length}</strong> · Fillers:{' '}
                    <strong>{lastStrategyResult.fillerGameIds?.length || 0}</strong>
                  </span>
                )}
                {lastStrategyResult.combinedImpliedProb != null && (
                  <span>
                    Combined implied:{' '}
                    <strong>{(lastStrategyResult.combinedImpliedProb * 100).toFixed(1)}%</strong>
                  </span>
                )}
                {(lastStrategyResult.droppedByGuardrails || 0) > 0 && (
                  <span className="text-amber-300 font-sans font-semibold">
                    {lastStrategyResult.droppedByGuardrails} picks removed by guardrails
                  </span>
                )}
              </div>
              {lastStrategyResult.bonusNotice && (
                <p className="text-amber-300/90 text-[10px]">{lastStrategyResult.bonusNotice}</p>
              )}
              {lastStrategyResult.targetMessage && (
                <p className="text-amber-200 text-[10px] font-medium">{lastStrategyResult.targetMessage}</p>
              )}
            </div>
          )}
        </div>

        {/* P5: Available Games Display-Only Controls (Sport, Filter, Odds Range) */}
        <div className="mb-4 p-3 rounded-xl bg-[#0d1422] border border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <label className="flex items-center gap-1.5 text-slate-300">
              <span className="text-[11px] font-semibold text-slate-400">Sport:</span>
              <select
                aria-label="Available Games Sport Filter"
                value={displayFilter.sport}
                onChange={(e) =>
                  setDisplayFilter((prev) => ({ ...prev, sport: e.target.value as 'ALL' | Sport }))
                }
                className="bg-[#0b111e] border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-white focus:outline-none focus:border-emerald-500"
              >
                <option value="ALL">All</option>
                <option value="football">Football</option>
                <option value="tennis">Tennis</option>
                <option value="basketball">Basketball</option>
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-slate-300">
              <span className="text-[11px] font-semibold text-slate-400">Filter:</span>
              <select
                aria-label="Available Games Market or Template Filter"
                value={displayFilter.filterKey}
                onChange={(e) =>
                  setDisplayFilter((prev) => ({ ...prev, filterKey: e.target.value }))
                }
                className="bg-[#0b111e] border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-white focus:outline-none focus:border-emerald-500 max-w-[230px]"
              >
                <option value="ALL">All active filters</option>
                {activeCardOptions.length > 0 && (
                  <optgroup label="Active Market Cards">
                    {activeCardOptions.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </optgroup>
                )}
                {allTemplates.length > 0 && (
                  <optgroup label="Templates">
                    {allTemplates.map((t) => (
                      <option key={t.id} value={`template:${t.id}`}>
                        {t.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </label>

            <div className="flex items-center gap-1.5 text-slate-300">
              <span className="text-[11px] font-semibold text-slate-400">Odds range:</span>
              <input
                type="number"
                step="0.05"
                min="1"
                placeholder="Min"
                aria-label="Display Odds Min"
                value={displayFilter.oddsMin ?? ''}
                onChange={(e) =>
                  setDisplayFilter((prev) => ({
                    ...prev,
                    oddsMin: e.target.value === '' ? null : Number(e.target.value),
                  }))
                }
                className="w-16 bg-[#0b111e] border border-slate-700 rounded-lg px-2 py-1 text-xs text-white font-mono focus:outline-none focus:border-emerald-500"
              />
              <span className="text-slate-500">–</span>
              <input
                type="number"
                step="0.05"
                min="1"
                placeholder="Max"
                aria-label="Display Odds Max"
                value={displayFilter.oddsMax ?? ''}
                onChange={(e) =>
                  setDisplayFilter((prev) => ({
                    ...prev,
                    oddsMax: e.target.value === '' ? null : Number(e.target.value),
                  }))
                }
                className="w-16 bg-[#0b111e] border border-slate-700 rounded-lg px-2 py-1 text-xs text-white font-mono focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          {(displayFilter.sport !== 'ALL' ||
            displayFilter.filterKey !== 'ALL' ||
            displayFilter.oddsMin !== null ||
            displayFilter.oddsMax !== null) && (
            <button
              type="button"
              onClick={() => setDisplayFilter(DEFAULT_DISPLAY_FILTER)}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-300 font-semibold"
            >
              Clear display view
            </button>
          )}
        </div>

        {/* Fixtures Section Header Tabs */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                activeTab === 'all'
                  ? 'bg-emerald-500 text-slate-950 shadow-md'
                  : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Available Games ({displayedEvaluations.length})</span>
            </button>

            <button
              onClick={() => setActiveTab('algo')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                activeTab === 'algo'
                  ? 'bg-amber-400 text-slate-950 shadow-md font-extrabold'
                  : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>Pick ({algoPicks.length}) · {stagingOdds}x</span>
            </button>

            <button
              onClick={() => setActiveTab('picked')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                activeTab === 'picked'
                  ? 'bg-emerald-500 text-slate-950 shadow-md'
                  : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
              }`}
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>In Betslip ({selectedPicks.length}) · {totalOdds}x</span>
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span>
              Showing SportyBet fixtures
            </span>
            <button
              onClick={handleUseBookableOnly}
              title="Only fixtures with complete SportyBet market IDs"
              className={`px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1 border ${
                criteria.requireFullMarketData
                  ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                  : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
              }`}
            >
              <ShieldCheck className="w-3 h-3 text-emerald-400" />
              Bookable only
            </button>
          </div>
        </div>

        {/* Staging Area Info Banner when Pick tab is active */}
        {activeTab === 'algo' && (
          <div className="mb-4 p-3.5 bg-gradient-to-r from-amber-950/30 via-slate-900 to-slate-900 border border-amber-500/30 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-amber-500/20 text-amber-400 rounded-xl">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                  Selecting Area (Staging)
                  <span className="font-mono text-amber-400 font-black px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/30">
                    Staging Accumulator: {stagingOdds}x
                  </span>
                </h3>
                <p className="text-[11px] text-slate-400">
                  {algoPicks.length} staged candidate games selected by filters. Click Next to add them to your betslip.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => handlePickPicks(criteria.pickCount)}
                className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold rounded-xl flex items-center gap-1 transition-all"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Next (Add to Slip)</span>
              </button>
              <button
                onClick={() => handleShuffle('staging', criteria.pickCount)}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-xl flex items-center gap-1 border border-slate-700 transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Shuffle Staging</span>
              </button>
            </div>
          </div>
        )}

        {/* Loading State */}
        {loading && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[...Array(6)].map((_, i) => (
              <div
                key={i}
                className="bg-[#111927]/60 border border-slate-800 rounded-xl p-4 animate-pulse space-y-3"
              >
                <div className="h-4 bg-slate-800 rounded w-1/3" />
                <div className="space-y-2">
                  <div className="h-5 bg-slate-800 rounded w-3/4" />
                  <div className="h-5 bg-slate-800 rounded w-2/3" />
                </div>
                <div className="h-8 bg-slate-800 rounded w-full mt-4" />
              </div>
            ))}
          </div>
        )}

        {/* Error State */}
        {error && !loading && (
          <div className="p-6 bg-red-500/10 border border-red-500/30 rounded-2xl text-center space-y-3 my-8">
            <AlertTriangle className="w-8 h-8 text-red-400 mx-auto" />
            <h3 className="text-base font-bold text-white">Odds Ingestion Notice</h3>
            <p className="text-xs text-slate-400 max-w-md mx-auto">{error}</p>
            <button
              onClick={loadOdds}
              className="px-4 py-2 bg-red-600 hover:bg-red-500 text-white rounded-xl text-xs font-semibold"
            >
              Retry Ingestion
            </button>
          </div>
        )}

        {/* Empty State */}
        {!loading && !error && displayedEvaluations.length === 0 && (
          <div className="bg-[#111927] border border-slate-800 rounded-2xl p-10 text-center space-y-3 my-6">
            <ShieldCheck className="w-10 h-10 text-slate-600 mx-auto" />
            <h3 className="text-base font-bold text-white">
              No Matches Found For Selected View
            </h3>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Nothing matches the current sport, filter, or odds range controls.
            </p>
            <div className="flex justify-center gap-2 pt-2">
              <button
                onClick={() => setDisplayFilter(DEFAULT_DISPLAY_FILTER)}
                className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-white font-semibold rounded-xl text-xs border border-slate-700"
              >
                Reset Display View
              </button>
              <button
                onClick={() => setCriteria(createDefaultFilterStateV2())}
                className="px-4 py-2 bg-emerald-500 text-slate-950 font-bold rounded-xl text-xs"
              >
                Reset Saved Filters
              </button>
            </div>
          </div>
        )}

        {/* Fixtures List / Grid */}
        {!loading && !error && displayedEvaluations.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {displayedEvaluations
              .filter((ev) => {
                if (activeTab === 'picked') {
                  return selectedPicksMap.has(ev.game.id);
                }
                if (activeTab === 'algo') {
                  return algoPicksGameIdSet.has(ev.game.id);
                }
                return true;
              })
              .map((evaluation) => {
                const currentSelection = selectedPicksMap.get(evaluation.game.id) || null;
                const isAlgoCandidate = algoPicksGameIdSet.has(evaluation.game.id);
                return (
                  <GameCard
                    key={evaluation.game.id}
                    game={evaluation.game}
                    eligiblePicks={evaluation.eligiblePicks}
                    currentSelection={currentSelection}
                    selectedCompany={criteria.selectedCompany}
                    isAlgoCandidate={isAlgoCandidate}
                    onTogglePick={handleTogglePick}
                    onSelectSpecificPick={handleSelectSpecificPick}
                    onOpenStats={setStatsGame}
                    onAddNoteForMatch={(g) => {
                      setNotePrefill({
                        sport: g.sport || 'football',
                        title: `${g.homeTeam} vs ${g.awayTeam}`,
                        tags: [g.homeTeam, g.awayTeam, g.league].filter(Boolean),
                        eventId: g.eventId || g.id,
                      });
                      setResearchModalTab('notes');
                      setIsResearchModalOpen(true);
                    }}
                  />
                );
              })}
          </div>
        )}

        <div className="mt-8 grid grid-cols-1 lg:grid-cols-2 gap-4 pb-28">
          <AccountPanel
            selections={selectedPicks}
            stake={stake}
            bookingCode={lastBookingCode}
            onLoadSlip={(sels) => {
              commitPicks(sels);
              setActiveTab('picked');
            }}
            onUserChange={setUser}
          />
          <AiCoachPanel
            selections={selectedPicks}
            games={games}
            user={user}
            onOpenSettings={() => setIsSettingsModalOpen(true)}
          />
        </div>
      </main>

      {/* Docked Betslip Drawer */}
      <BetslipDrawer
        selections={selectedPicks}
        selectedCompany={criteria.selectedCompany}
        onCompanyChange={handleCompanyChange}
        onRemovePick={handleRemovePick}
        onClearSlip={handleClearSlip}
        onAddAiPicks={handleAddAiPicks}
        onAddRandomPicks={handleAddRandomPicks}
        onNextAdd={handlePickPicks}
        onShuffle={handleShuffle}
        onRemoveGames={handleRemoveGames}
        onResetFiltersKeepSlip={handleResetFiltersKeepSlip}
        defaultAddCount={criteria.pickCount}
        eligibleCount={evaluations.length}
        stagingOdds={stagingOdds}
        stagingCount={algoPicks.length}
        onOpenExportModal={() => setIsExportModalOpen(true)}
        stake={stake}
        onStakeChange={setStake}
        estimatesByGameId={estimatesByGameId}
        hasAiKey={hasAiKey}
        onRequireKey={(feature) =>
          setKeyGuard({
            isOpen: true,
            featureName: feature,
            description:
              'This feature requires an active AI provider API key. Configure your private key in BYOK Settings to unlock all capabilities.',
          })
        }
        onOpenSavedSlips={() => {
          if (!user) {
            setIsAuthModalOpen(true);
          } else {
            setIsSavedSlipsModalOpen(true);
          }
        }}
        onSaveCurrentSlip={() => {
          if (!user) {
            setIsAuthModalOpen(true);
          } else {
            setIsSavedSlipsModalOpen(true);
          }
        }}
        savedSlipsCount={savedSlipsCount}
      />

      {/* Booking Code Export Modal */}
      <ExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        selections={selectedPicks}
        stake={stake}
        initialBookie={criteria.selectedCompany === 'ALL' ? 'sportybet:ke' : criteria.selectedCompany}
        hasKeys={hasAiKey}
        onOpenSettings={() => setIsSettingsModalOpen(true)}
      />

      {/* Auth Modal (Username & Password only) */}
      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        onSuccess={(u) => {
          setUser(u);
          setSavedSlipsCount(listSavedSlips(u.username).length);
        }}
      />

      {/* Saved Betslips Modal (Named, Edited, Deleted, Concatenate) */}
      {user && (
        <SavedSlipsModal
          isOpen={isSavedSlipsModalOpen}
          onClose={() => {
            setIsSavedSlipsModalOpen(false);
            setSavedSlipsCount(listSavedSlips(user.username).length);
          }}
          username={user.username}
          currentSlip={selectedPicks}
          onLoadSlip={(sels) => {
            commitPicks(sels);
            setActiveTab('picked');
          }}
          onAppendToSlip={(sels) => {
            commitPicks((prev) => mergePicksIntoSlip(prev, sels));
            setActiveTab('picked');
          }}
        />
      )}

      {/* Results Modal (Match Results + Saved Betslip Tracking) */}
      <ResultsModal
        isOpen={isResultsModalOpen}
        onClose={() => setIsResultsModalOpen(false)}
        savedSlips={user ? listSavedSlips(user.username) : []}
        username={user ? user.username : null}
        onOpenAuth={() => setIsAuthModalOpen(true)}
        onSlipsChanged={() => {
          if (user) setSavedSlipsCount(listSavedSlips(user.username).length);
        }}
      />

      {/* AI Betting Agent Drawer (Discuss, Build, Save Slips) */}
      <AiAgentDrawer
        isOpen={isAiAgentOpen}
        onClose={() => setIsAiAgentOpen(false)}
        activeSlip={selectedPicks}
        availableMatches={games}
        user={user}
        onLoadSlip={(sels) => {
          commitPicks(sels);
          setActiveTab('picked');
        }}
        onAppendToSlip={(sels) => {
          commitPicks((prev) => mergePicksIntoSlip(prev, sels));
          setActiveTab('picked');
        }}
        onRefreshSavedSlips={() => {
          if (user) setSavedSlipsCount(listSavedSlips(user.username).length);
        }}
        onOpenSettings={() => setIsSettingsModalOpen(true)}
        guardrails={guardrails}
        customTemplates={customTemplates}
        agentHooks={agentHooks}
      />

      {/* Match Stats Modal (H2H, Form, Scoring, Goals, Cashout status) */}
      <StatsModal
        isOpen={Boolean(statsGame)}
        onClose={() => setStatsGame(null)}
        game={statsGame}
        onSelectPick={handleSelectSpecificPick}
        selectedPick={statsGame ? selectedPicksMap.get(statsGame.id) || null : null}
        hasKeys={hasAiKey}
        onOpenSettings={() => setIsSettingsModalOpen(true)}
      />

      {/* Encrypted AI Vault Settings Modal */}
      <SettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => {
          setIsSettingsModalOpen(false);
          setVaultTick((t) => t + 1);
        }}
        user={user}
        onVaultStatusChanged={() => setVaultTick((t) => t + 1)}
      />

      {/* BYOK Onboarding Modal */}
      <OnboardingModal
        isOpen={isOnboardingModalOpen}
        onClose={() => setIsOnboardingModalOpen(false)}
        onOpenSettings={() => setIsSettingsModalOpen(true)}
      />

      {/* Key Guard Alert Modal for Blocked Guest Features */}
      <KeyGuardModal
        isOpen={keyGuard.isOpen}
        onClose={() => setKeyGuard((prev) => ({ ...prev, isOpen: false }))}
        onOpenSettings={() => setIsSettingsModalOpen(true)}
        featureName={keyGuard.featureName}
        description={keyGuard.description}
      />

      {/* Research Notes & 12 Guardrails Modal */}
      <ResearchNotesModal
        isOpen={isResearchModalOpen}
        onClose={() => setIsResearchModalOpen(false)}
        initialTab={researchModalTab}
        prefill={notePrefill}
        user={user}
        notes={researchNotes}
        onNotesChanged={setResearchNotes}
        guardrails={guardrails}
        onGuardrailsChanged={setGuardrails}
      />
    </div>
  );
}
