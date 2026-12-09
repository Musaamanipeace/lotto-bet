'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { SelectedPick, BookieId } from '@/types';
import { calculateAccumulatorOdds } from '@/lib/filterEngine';
import { BOOKIE_CONFIGS, getCompanyBonusPercentage } from '@/lib/constants';
import { DATA_STATE_LABELS } from '@/lib/data-state';
import { LegModelEstimate, summarizeBetslipEstimates } from '@/lib/poissonModel';
import {
  ChevronUp,
  ChevronDown,
  Trash2,
  Send,
  Ticket,
  X,
  Coins,
  Gift,
  Plus,
  Minus,
  Shuffle,
  Bookmark,
  BookmarkPlus,
  Sparkles,
  Check,
  Dices,
  Lock,
  Info,
  AlertCircle,
} from 'lucide-react';

interface BetslipDrawerProps {
  selections: SelectedPick[];
  selectedCompany: 'ALL' | BookieId;
  onCompanyChange: (bookie: 'ALL' | BookieId) => void;
  onRemovePick: (gameId: string) => void;
  onClearSlip: () => void;
  onAddAiPicks: (count: number) => void;
  onAddRandomPicks?: (count: number) => void;
  onNextAdd: (count: number) => void;
  onShuffle: (target: 'staging' | 'slip', count: number) => void;
  onRemoveGames: (count: number) => void;
  onResetFiltersKeepSlip: () => void;
  defaultAddCount: number;
  eligibleCount: number;
  stagingOdds?: number;
  stagingCount?: number;
  onOpenExportModal: () => void;
  stake: number;
  onStakeChange: (stake: number) => void;
  onOpenSavedSlips?: () => void;
  onSaveCurrentSlip?: () => void;
  savedSlipsCount?: number;
  hasAiKey?: boolean;
  onRequireKey?: (feature: string) => void;
  estimatesByGameId?: Record<string, LegModelEstimate>;
}

interface FixtureStatsResponse {
  success: boolean;
  sport?: string;
  standings?: {
    status?: string;
    homeRank?: number | null;
    awayRank?: number | null;
    homeRecord?: string;
    awayRecord?: string;
    homeGoals?: string;
    awayGoals?: string;
    homeForm?: string | null;
    awayForm?: string | null;
    restDays?: string;
  };
  insights?: {
    homeForm?: { form?: string; avgGoalsFor?: number; avgGoalsAgainst?: number };
    awayForm?: { form?: string; avgGoalsFor?: number; avgGoalsAgainst?: number };
  } | null;
  statsProviderStatus?: string;
  reason?: string;
  retirementNote?: string;
}

function formatPct(prob: number | null | undefined): string {
  if (prob == null || !Number.isFinite(prob)) return 'Not available';
  return `${(prob * 100).toFixed(1)}%`;
}

function formatGap(gapPts: number | null | undefined): string {
  if (gapPts == null || !Number.isFinite(gapPts)) return '';
  const sign = gapPts > 0 ? '+' : '';
  return `${sign}${gapPts.toFixed(1)}`;
}

export const BetslipDrawer: React.FC<BetslipDrawerProps> = ({
  selections,
  selectedCompany,
  onCompanyChange,
  onRemovePick,
  onClearSlip,
  onAddAiPicks,
  onAddRandomPicks,
  onNextAdd,
  onShuffle,
  onRemoveGames,
  onResetFiltersKeepSlip,
  defaultAddCount,
  eligibleCount,
  stagingOdds,
  stagingCount = 0,
  onOpenExportModal,
  stake,
  onStakeChange,
  onOpenSavedSlips,
  onSaveCurrentSlip,
  savedSlipsCount = 0,
  hasAiKey = true,
  onRequireKey,
  estimatesByGameId = {},
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [addCountStr, setAddCountStr] = useState<string>(String(defaultAddCount || 10));
  const [addCount, setAddCount] = useState<number>(defaultAddCount || 10);
  const [shuffleTarget, setShuffleTarget] = useState<'staging' | 'slip'>('staging');
  const [isShuffleMenuOpen, setIsShuffleMenuOpen] = useState(false);
  const [expandedLegId, setExpandedLegId] = useState<string | null>(null);
  const [fixtureStatsMap, setFixtureStatsMap] = useState<Record<string, FixtureStatsResponse>>({});
  const [loadingStatsId, setLoadingStatsId] = useState<string | null>(null);
  const [isInfoOpen, setIsInfoOpen] = useState(false);

  useEffect(() => {
    setAddCount(defaultAddCount);
    setAddCountStr(String(defaultAddCount));
  }, [defaultAddCount]);

  // Close Info popover on Escape
  useEffect(() => {
    if (!isInfoOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsInfoOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isInfoOpen]);

  const handleToggleLegExpand = async (sel: SelectedPick) => {
    if (expandedLegId === sel.gameId) {
      setExpandedLegId(null);
      return;
    }
    setExpandedLegId(sel.gameId);
    if (!fixtureStatsMap[sel.gameId]) {
      setLoadingStatsId(sel.gameId);
      try {
        const res = await fetch(`/api/stats/fixture?gameId=${encodeURIComponent(sel.gameId)}`);
        const data = (await res.json()) as FixtureStatsResponse;
        setFixtureStatsMap((prev) => ({ ...prev, [sel.gameId]: data }));
      } catch {
        setFixtureStatsMap((prev) => ({
          ...prev,
          [sel.gameId]: { success: false, reason: DATA_STATE_LABELS.NOT_FETCHED },
        }));
      } finally {
        setLoadingStatsId(null);
      }
    }
  };

  const handleAddCountChange = (val: string) => {
    setAddCountStr(val);
    const parsed = parseInt(val, 10);
    if (!isNaN(parsed) && parsed >= 1 && parsed <= 100) {
      setAddCount(parsed);
    }
  };

  const handleAddCountBlur = () => {
    const parsed = parseInt(addCountStr, 10);
    if (isNaN(parsed) || parsed < 1) {
      setAddCountStr('1');
      setAddCount(1);
    } else if (parsed > 100) {
      setAddCountStr('100');
      setAddCount(100);
    } else {
      setAddCountStr(String(parsed));
      setAddCount(parsed);
    }
  };

  const targetBookie: BookieId = selectedCompany === 'ALL' ? 'sportybet:ke' : selectedCompany;
  const bookieConfig = BOOKIE_CONFIGS[targetBookie];

  const totalOdds = calculateAccumulatorOdds(selections);
  const baseReturn = Math.round(stake * totalOdds);

  const bonusPct = getCompanyBonusPercentage(targetBookie, selections.length);
  const bonusAmount = Math.round(baseReturn * (bonusPct / 100));
  const grossPayout = baseReturn + bonusAmount;

  const netWinningsBeforeTax = Math.max(0, grossPayout - stake);
  const withholdingTax = Math.round(netWinningsBeforeTax * 0.2);
  const netTakeHome = grossPayout - withholdingTax;

  const slipModelSummary = useMemo(
    () => summarizeBetslipEstimates(selections, estimatesByGameId),
    [selections, estimatesByGameId]
  );

  const quickStakes = [15, 30, 50, 100, 200, 500, 1000];

  return (
    <>
      {isOpen && (
        <div
          onClick={() => setIsOpen(false)}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 transition-opacity lg:hidden"
        />
      )}

      <div className="fixed bottom-0 left-0 right-0 z-50 transition-all duration-300">
        <div className="max-w-4xl mx-auto px-3 sm:px-6 pb-3">
          <div className="bg-[#111928] border-2 border-emerald-500/50 rounded-2xl shadow-2xl shadow-emerald-950/60 overflow-hidden">
            {/* Header / Summary Bar */}
            <div className="flex items-center justify-between p-3.5 sm:p-4 bg-[#0d1422] border-b border-slate-800">
              <div
                onClick={() => setIsOpen(!isOpen)}
                className="flex items-center gap-3 cursor-pointer select-none"
              >
                <div className="p-2 bg-emerald-500 text-slate-950 rounded-xl font-bold flex items-center justify-center">
                  <Ticket className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-white">Betslip</span>
                    <span className="px-2 py-0.5 text-xs font-mono font-bold bg-emerald-500/20 text-emerald-400 rounded-full border border-emerald-500/30">
                      {selections.length} in Slip
                    </span>

                    <span
                      className={`text-[10px] font-mono px-2 py-0.5 rounded font-bold border ${bookieConfig.badgeBg} ${bookieConfig.badgeText} ${bookieConfig.badgeBorder}`}
                    >
                      {bookieConfig.shortName}
                    </span>
                  </div>
                  <div className="text-xs text-slate-400 flex flex-wrap items-center gap-2 font-mono">
                    <span>
                      In-Slip Odds: <strong className="text-emerald-400 font-bold">{totalOdds.toLocaleString()}x</strong>
                    </span>
                    {stagingOdds !== undefined && (
                      <>
                        <span className="text-slate-600">•</span>
                        <span>
                          Staging Odds: <strong className="text-amber-400 font-bold">{stagingOdds.toLocaleString()}x</strong> ({stagingCount} games)
                        </span>
                      </>
                    )}
                    {bonusPct > 0 && (
                      <>
                        <span className="text-slate-600">•</span>
                        <span className="text-amber-400 font-semibold flex items-center gap-0.5">
                          <Gift className="w-3 h-3" /> +{bonusPct}% Bonus (estimated, if SportyBet bonus applies)
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Action Buttons in Header */}
              <div className="flex items-center gap-2">
                {onSaveCurrentSlip && selections.length > 0 && (
                  <button
                    onClick={onSaveCurrentSlip}
                    className="px-2.5 py-1.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 text-xs font-semibold rounded-xl flex items-center gap-1.5 transition-colors border border-amber-500/30"
                    title="Save this betslip with custom name"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Save Slip</span>
                  </button>
                )}

                {onOpenSavedSlips && (
                  <button
                    onClick={onOpenSavedSlips}
                    className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-xl flex items-center gap-1.5 transition-colors border border-slate-700"
                    title="View and concatenate saved betslips"
                  >
                    <Bookmark className="w-3.5 h-3.5 text-amber-400" />
                    <span className="hidden sm:inline">Saved ({savedSlipsCount})</span>
                  </button>
                )}

                <button
                  onClick={onOpenExportModal}
                  disabled={selections.length === 0}
                  className="px-4 py-2 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-bold text-xs rounded-xl flex items-center gap-1.5 shadow-lg shadow-emerald-500/20 active:scale-95 transition-all"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Generate Code</span>
                </button>

                <button
                  onClick={() => setIsOpen(!isOpen)}
                  className="p-2 text-slate-400 hover:text-white rounded-lg transition-colors"
                  aria-label="Toggle Betslip"
                >
                  {isOpen ? <ChevronDown className="w-5 h-5" /> : <ChevronUp className="w-5 h-5" />}
                </button>
              </div>
            </div>

            {/* Expandable Content Area */}
            {isOpen && (
              <div className="max-h-[72vh] sm:max-h-[540px] flex flex-col bg-[#0b111e] relative">
                {/* Bookie Switcher Bar */}
                <div className="p-3 bg-slate-900/90 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2">
                    <Ticket className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="font-bold text-white">In Slip Selections ({selections.length} Matches)</span>
                    <span className="text-slate-400">• Accumulator: <strong className="text-emerald-400 font-mono">{totalOdds.toLocaleString()}x</strong></span>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] text-slate-400 hidden sm:inline">Bookmaker:</span>
                    {(['sportybet:ke'] as BookieId[]).map((bId) => {
                      const cfg = BOOKIE_CONFIGS[bId];
                      const isTarget = targetBookie === bId;
                      return (
                        <button
                          key={bId}
                          type="button"
                          onClick={() => onCompanyChange(bId)}
                          className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition-all ${
                            isTarget
                              ? `${cfg.badgeBg} ${cfg.badgeText} ${cfg.badgeBorder} ring-1 ring-current font-bold`
                              : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
                          }`}
                        >
                          {cfg.shortName}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Add-to-slip controls */}
                <div className="px-3 py-2.5 border-b border-slate-800/80 bg-[#0d1420] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="text-slate-400 font-medium">Selecting Area Controls</span>
                      <label className="flex items-center gap-1 text-slate-300">
                        <span className="text-[10px] uppercase tracking-wide text-slate-500">Pick Size</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          value={addCountStr}
                          onChange={(e) => handleAddCountChange(e.target.value)}
                          onBlur={handleAddCountBlur}
                          className="w-14 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-white font-mono text-xs focus:outline-none focus:border-emerald-500 text-center"
                          title="Type pick size (1-100)"
                        />
                      </label>
                    </div>

                    <span className="text-[10px] text-slate-500 font-mono">
                      {eligibleCount} eligible · {stagingCount} in staging area
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onNextAdd(addCount)}
                      disabled={eligibleCount === 0}
                      title="Add candidate games from staging area into the slip"
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-bold flex items-center gap-1 disabled:opacity-40 transition-all active:scale-95"
                    >
                      <Plus className="w-3 h-3" />
                      Add {addCount}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (!hasAiKey) {
                          onRequireKey?.('AI Picks');
                          return;
                        }
                        onAddAiPicks(addCount);
                      }}
                      disabled={eligibleCount === 0}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 disabled:opacity-40 transition-colors ${
                        hasAiKey
                          ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300'
                          : 'bg-slate-800 border border-slate-700 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {hasAiKey ? (
                        <Sparkles className="w-3 h-3" />
                      ) : (
                        <Lock className="w-3 h-3 text-amber-400" />
                      )}
                      <span>AI Pick {addCount}</span>
                      {!hasAiKey && (
                        <span className="text-[9px] bg-amber-500/20 text-amber-300 px-1 py-0.2 rounded font-mono font-bold">
                          KEY
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => (onAddRandomPicks ? onAddRandomPicks(addCount) : onNextAdd(addCount))}
                      disabled={eligibleCount === 0}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-[11px] font-bold flex items-center gap-1 disabled:opacity-40"
                    >
                      <Dices className="w-3 h-3" />
                      Random Pick {addCount}
                    </button>

                    <div className="relative inline-flex items-center">
                      <button
                        type="button"
                        onClick={() => onShuffle(shuffleTarget, addCount)}
                        disabled={eligibleCount === 0}
                        className="px-2.5 py-1.5 rounded-l-lg bg-slate-200 hover:bg-white text-slate-950 text-[11px] font-bold flex items-center gap-1 disabled:opacity-40 transition-colors"
                      >
                        <Shuffle className="w-3 h-3 text-amber-500" />
                        Shuffle ({shuffleTarget === 'staging' ? 'Staging' : 'In Slip'})
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsShuffleMenuOpen(!isShuffleMenuOpen)}
                        className="px-1.5 py-1.5 rounded-r-lg bg-slate-300 hover:bg-white text-slate-950 border-l border-slate-400 text-[11px] transition-colors"
                        title="Choose Shuffle Target"
                      >
                        <ChevronDown className="w-3 h-3" />
                      </button>

                      {isShuffleMenuOpen && (
                        <div className="absolute top-full mt-1 left-0 z-30 bg-[#0d1422] border border-slate-700 rounded-xl shadow-2xl py-1 w-44">
                          <button
                            type="button"
                            onClick={() => {
                              setShuffleTarget('staging');
                              setIsShuffleMenuOpen(false);
                              onShuffle('staging', addCount);
                            }}
                            className={`w-full text-left px-3 py-1.5 text-xs flex items-center justify-between hover:bg-slate-800 transition-colors ${
                              shuffleTarget === 'staging' ? 'text-amber-400 font-bold' : 'text-slate-300'
                            }`}
                          >
                            <span>Staging Area</span>
                            {shuffleTarget === 'staging' && <Check className="w-3 h-3 text-amber-400" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShuffleTarget('slip');
                              setIsShuffleMenuOpen(false);
                              onShuffle('slip', addCount);
                            }}
                            className={`w-full text-left px-3 py-1.5 text-xs flex items-center justify-between hover:bg-slate-800 transition-colors ${
                              shuffleTarget === 'slip' ? 'text-emerald-400 font-bold' : 'text-slate-300'
                            }`}
                          >
                            <span>In Slip</span>
                            {shuffleTarget === 'slip' && <Check className="w-3 h-3 text-emerald-400" />}
                          </button>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onRemoveGames(addCount)}
                      disabled={selections.length === 0}
                      className="px-2.5 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 text-red-300 text-[11px] font-bold flex items-center gap-1 disabled:opacity-40"
                    >
                      <Minus className="w-3 h-3" />
                      Remove {addCount}
                    </button>

                    <button
                      type="button"
                      onClick={onClearSlip}
                      disabled={selections.length === 0}
                      className="px-2.5 py-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 border border-red-500/50 text-red-300 text-[11px] font-bold flex items-center gap-1 disabled:opacity-40"
                    >
                      <Trash2 className="w-3 h-3 text-red-400" />
                      Empty Slip
                    </button>

                    <button
                      type="button"
                      onClick={onResetFiltersKeepSlip}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-[11px] font-semibold"
                    >
                      Reset Filters
                    </button>
                  </div>
                </div>

                {/* IN SLIP MATCHES LIST */}
                <div className="overflow-y-auto p-4 space-y-2 flex-1">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-800/80 text-xs text-slate-400">
                    <span>Matches in Slip ({selections.length}):</span>
                    {selections.length > 0 && (
                      <button
                        onClick={onClearSlip}
                        className="px-2 py-0.5 rounded bg-red-500/15 hover:bg-red-500/25 text-red-300 border border-red-500/30 flex items-center gap-1 text-[11px] font-bold transition-colors"
                      >
                        <Trash2 className="w-3 h-3 text-red-400" />
                        Empty Slip
                      </button>
                    )}
                  </div>

                  {selections.length === 0 ? (
                    <div className="py-8 text-center text-slate-500 text-xs">
                      No matches in slip yet. Click Add or select picks from the fixture cards.
                    </div>
                  ) : (
                    selections.map((sel, idx) => {
                      const est = estimatesByGameId[sel.gameId];
                      const implied = est?.impliedProb ?? sel.impliedProb ?? null;
                      const isOtherSport = sel.sport === 'tennis' || sel.sport === 'basketball';
                      const isExpanded = expandedLegId === sel.gameId;
                      const fixtureStats = fixtureStatsMap[sel.gameId];

                      return (
                        <div
                          key={sel.gameId}
                          className={`border rounded-xl text-xs overflow-hidden transition-opacity ${
                            sel.greyed
                              ? 'bg-slate-900/35 border-slate-800/50 opacity-55'
                              : 'bg-slate-900/80 hover:bg-slate-900 border-slate-800'
                          }`}
                        >
                          <div className="flex items-center justify-between p-2.5 gap-3">
                            <button
                              type="button"
                              onClick={() => handleToggleLegExpand(sel)}
                              className="flex items-start gap-2 min-w-0 flex-1 text-left"
                            >
                              <span className="font-mono text-slate-400 text-[10px] w-4 pt-0.5">{idx + 1}.</span>
                              <div className="min-w-0 flex-1">
                                <p className="font-semibold text-white truncate flex items-center gap-1.5">
                                  <span className="truncate">
                                    {sel.homeTeam} <span className="text-slate-400 font-normal">vs</span> {sel.awayTeam}
                                  </span>
                                  {sel.locked && (
                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[9px] font-bold shrink-0">
                                      <Lock className="w-2.5 h-2.5" /> Locked
                                    </span>
                                  )}
                                  {sel.greyed && (
                                    <span className="px-1.5 py-0.2 rounded bg-slate-800 text-slate-400 text-[9px] font-semibold shrink-0">
                                      Muted
                                    </span>
                                  )}
                                </p>
                                <p className="text-[11px] text-slate-400 truncate">
                                  {sel.league} • <span className="text-slate-300 font-medium">{sel.marketName}</span>
                                </p>
                                {/* Second line: implied prob + gap/reason + accessible flag text */}
                                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                                  <span className="text-slate-300">
                                    implied {formatPct(implied)}
                                  </span>
                                  <span className="text-slate-600">·</span>
                                  {isOtherSport ? (
                                    <span className="text-slate-400">{DATA_STATE_LABELS.UNSUPPORTED_SPORT}</span>
                                  ) : est?.modelProb != null && est.gapPts != null ? (
                                    <span className={est.gapPts < 0 ? 'text-emerald-300' : 'text-amber-300'}>
                                      gap {formatGap(est.gapPts)}
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">
                                      {est?.reason || DATA_STATE_LABELS.NOT_FETCHED}
                                    </span>
                                  )}

                                  {est?.flag && (
                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-amber-500/20 border border-amber-500/40 text-amber-200 font-bold">
                                      <AlertCircle className="w-2.5 h-2.5" />
                                      {est.flag}
                                    </span>
                                  )}
                                </div>
                                {sel.sport === 'tennis' && (
                                  <p className="text-[10px] text-slate-400 mt-0.5">
                                    {DATA_STATE_LABELS.RETIREMENT_NOTE}
                                  </p>
                                )}
                              </div>
                            </button>

                            <div className="flex items-center gap-2.5 shrink-0">
                              <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-bold font-mono">
                                {sel.pick}
                              </span>
                              <div className="text-right">
                                <span className="text-[9px] text-slate-400 block font-mono uppercase tracking-wider">Pick Odd</span>
                                <span className="font-mono font-bold text-emerald-400 text-xs">
                                  @{sel.odd.toFixed(2)}
                                </span>
                              </div>
                              <button
                                onClick={() => onRemovePick(sel.gameId)}
                                className="p-1 text-slate-400 hover:text-red-400 transition-colors ml-1"
                                title="Remove pick from betslip"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Expandable Leg Details (Model %, inputs, real fixture stats or explicit reason) */}
                          {isExpanded && (
                            <div className="px-3 pb-3 pt-2 border-t border-slate-800/80 bg-[#0d1422] space-y-1.5 text-[11px] text-slate-300">
                              {isOtherSport ? (
                                <div className="space-y-1">
                                  <p className="text-slate-300">{DATA_STATE_LABELS.UNSUPPORTED_SPORT}</p>
                                  <p className="text-slate-400">
                                    Stats provider: {fixtureStats?.statsProviderStatus || DATA_STATE_LABELS.NOT_CONFIGURED}
                                  </p>
                                </div>
                              ) : (
                                <>
                                  <div className="flex flex-wrap items-center gap-3 font-mono">
                                    <span>
                                      Model:{' '}
                                      <strong className="text-white">
                                        {est?.modelProb != null ? formatPct(est.modelProb) : (est?.reason || DATA_STATE_LABELS.NOT_FETCHED)}
                                      </strong>
                                    </span>
                                    {est?.modelDetails && (
                                      <span className="text-slate-400">
                                        Inputs: λH {est.modelDetails.lambdaHome} · λA {est.modelDetails.lambdaAway} (n={est.modelDetails.homePlayed}/{est.modelDetails.awayPlayed})
                                      </span>
                                    )}
                                  </div>

                                  {loadingStatsId === sel.gameId && (
                                    <p className="text-slate-400">Loading match details...</p>
                                  )}

                                  {est?.modelDetails && (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[10px] text-slate-400 font-mono">
                                      <div>
                                        Home rank {est.modelDetails.homeRank ?? '—'} · {est.modelDetails.homeRecord} · GF:GA {est.modelDetails.homeGoalsForAgainst}
                                      </div>
                                      <div>
                                        Away rank {est.modelDetails.awayRank ?? '—'} · {est.modelDetails.awayRecord} · GF:GA {est.modelDetails.awayGoalsForAgainst}
                                      </div>
                                    </div>
                                  )}

                                  {fixtureStats && (
                                    <div className="text-[10px] text-slate-400 space-y-0.5">
                                      {fixtureStats.standings?.status && fixtureStats.standings.status !== 'ok' && (
                                        <p>Standings: {fixtureStats.standings.status}</p>
                                      )}
                                      {fixtureStats.standings?.restDays && (
                                        <p>Rest days: {fixtureStats.standings.restDays}</p>
                                      )}
                                      {fixtureStats.insights?.homeForm?.form || fixtureStats.insights?.awayForm?.form ? (
                                        <p>
                                          Form: {fixtureStats.insights?.homeForm?.form || '—'} vs {fixtureStats.insights?.awayForm?.form || '—'}
                                        </p>
                                      ) : (
                                        <p>Form feed: {fixtureStats.reason || DATA_STATE_LABELS.NOT_AVAILABLE}</p>
                                      )}
                                    </div>
                                  )}
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Info Popover (closes on Escape or close button) */}
                {isInfoOpen && (
                  <div
                    role="dialog"
                    aria-label="Model vs Market explanation"
                    className="mx-4 mb-2 p-3 rounded-xl bg-[#090d16] border border-emerald-500/40 shadow-2xl text-[11px] text-slate-300 space-y-1.5"
                  >
                    <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
                      <span className="font-bold text-white">Model vs Market Guide (Provisional)</span>
                      <button
                        type="button"
                        onClick={() => setIsInfoOpen(false)}
                        className="p-0.5 text-slate-400 hover:text-white"
                        aria-label="Close guide"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p>
                      <strong className="text-emerald-300">Implied probability:</strong> Bookmaker odds converted into a percentage with the overround margin removed.
                    </p>
                    <p>
                      <strong className="text-emerald-300">The model:</strong> An independent Poisson estimate from season-to-date goals scored and conceded (home and away), shrunk toward the league average early in the season.
                    </p>
                    <p>
                      <strong className="text-emerald-300">Gap:</strong> Market minus model in signed percentage points. Minus means market sits below model; plus means market sits above model.
                    </p>
                    <p>
                      <strong className="text-amber-300">How useful it is:</strong> A second opinion, not a guaranteed outcome. It does not track injuries, lineups, rotation, or motivation, so a large gap often points to information the model cannot see. Covered football leagues only; others show &ldquo;Not covered&rdquo;. Thresholds are provisional.
                    </p>
                  </div>
                )}

                {/* Footer Controls, Model vs Market Summary & Potential Return */}
                <div className="p-4 bg-[#0d1422] border-t border-slate-800 space-y-3">
                  {/* Model vs Market Footer Line + Info Icon */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800/70 text-[11px]">
                    <div className="flex flex-wrap items-center gap-3 font-mono">
                      <span className="text-slate-300">
                        Combined implied probability:{' '}
                        <strong className="text-white">{formatPct(slipModelSummary.combinedImpliedProb)}</strong>
                      </span>
                      <span className="text-slate-600">•</span>
                      <span className="text-slate-300">
                        Combined model probability:{' '}
                        <strong className="text-white">
                          {slipModelSummary.allLegsHaveModel
                            ? formatPct(slipModelSummary.combinedModelProb)
                            : 'Not available (all legs required)'}
                        </strong>
                      </span>
                      <span className="text-slate-600">•</span>
                      <span className="text-slate-300">
                        Flagged legs:{' '}
                        <strong className={slipModelSummary.flaggedCount > 0 ? 'text-amber-300' : 'text-slate-200'}>
                          {slipModelSummary.flaggedCount}
                        </strong>
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setIsInfoOpen((prev) => !prev)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-[11px]"
                      aria-label="Model vs market info"
                      title="About implied probability, Poisson model, and gap"
                    >
                      <Info className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Info</span>
                    </button>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    {/* Stake Input */}
                    <div className="flex items-center gap-2">
                      <span className="text-slate-400 flex items-center gap-1">
                        <Coins className="w-3.5 h-3.5 text-amber-400" />
                        Stake (KES):
                      </span>
                      <div className="relative">
                        <input
                          type="number"
                          min={bookieConfig.minStake}
                          step="10"
                          value={stake}
                          onChange={(e) =>
                            onStakeChange(
                              Math.max(bookieConfig.minStake, parseInt(e.target.value) || bookieConfig.minStake)
                            )
                          }
                          className="w-24 bg-[#0b111e] border border-slate-700 rounded-lg px-2.5 py-1 text-white font-mono font-bold focus:outline-none focus:border-emerald-500"
                        />
                      </div>
                      <div className="flex gap-1">
                        {quickStakes.slice(0, 4).map((amt) => (
                          <button
                            key={amt}
                            onClick={() => onStakeChange(amt)}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                              stake === amt
                                ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 font-bold'
                                : 'bg-slate-800 text-slate-400 hover:text-white'
                            }`}
                          >
                            {amt}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Calculated Return with Net Take-Home */}
                    <div className="flex items-center justify-between sm:justify-end gap-3">
                      <div className="text-right">
                        <div className="text-[11px] text-slate-400 flex items-center justify-end gap-1.5">
                          <span>Take-Home (Post-Tax):</span>
                          {bonusPct > 0 && (
                            <span className="text-amber-400 font-bold">
                              (+{bonusPct}% est.)
                            </span>
                          )}
                        </div>
                        <span className="text-base font-extrabold text-emerald-400 font-mono">
                          KES {netTakeHome.toLocaleString()}
                        </span>
                      </div>

                      <button
                        onClick={onOpenExportModal}
                        disabled={selections.length === 0}
                        className="px-5 py-2.5 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-bold text-xs rounded-xl flex items-center gap-2 shadow-lg shadow-emerald-500/30 active:scale-95 transition-all"
                      >
                        <Send className="w-4 h-4" />
                        <span>Export Betslip</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
};
