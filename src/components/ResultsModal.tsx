'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { SavedBetslip, SelectedPick } from '@/types';
import {
  MatchResult,
  evaluateSavedSlip,
  extractUniqueKickoffDates,
} from '@/lib/resultsFetcher';
import { updateSavedSlip } from '@/lib/storage';
import {
  X,
  Calendar,
  RefreshCw,
  Trophy,
  Bookmark,
  User,
  ChevronDown,
  ChevronUp,
  Lock,
  ArrowRight,
  Search,
  Edit3,
} from 'lucide-react';

interface ResultsModalProps {
  isOpen: boolean;
  onClose: () => void;
  savedSlips: SavedBetslip[];
  username: string | null;
  onOpenAuth: () => void;
  onSlipsChanged?: () => void;
}

export const ResultsModal: React.FC<ResultsModalProps> = ({
  isOpen,
  onClose,
  savedSlips,
  username,
  onOpenAuth,
  onSlipsChanged,
}) => {
  const [activeTab, setActiveTab] = useState<'yesterday' | 'saved'>('yesterday');
  const [results, setResults] = useState<MatchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sourceAttribution, setSourceAttribution] = useState<string>('TheSportsDB & ESPN');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLeague, setSelectedLeague] = useState('ALL');
  const [expandedSlipId, setExpandedSlipId] = useState<string | null>(null);

  const [editingLegKey, setEditingLegKey] = useState<string | null>(null);
  const [homeScoreInput, setHomeScoreInput] = useState<string>('0');
  const [awayScoreInput, setAwayScoreInput] = useState<string>('0');

  const yesterdayStr = useMemo(() => {
    const d = new Date(Date.now() - 24 * 60 * 60 * 1000);
    return d.toISOString().split('T')[0];
  }, []);

  const [selectedDate, setSelectedDate] = useState(yesterdayStr);

  const pendingDatesKey = useMemo(() => {
    const allPendingPicks: SelectedPick[] = [];
    for (const s of savedSlips) {
      for (const leg of s.selections) {
        allPendingPicks.push(leg);
      }
    }
    const dates = extractUniqueKickoffDates(allPendingPicks);
    if (!dates.includes(selectedDate)) {
      dates.unshift(selectedDate);
    }
    return dates.slice(0, 5).join(',');
  }, [savedSlips, selectedDate]);

  const loadResults = async (datesCsv: string, singleDate: string) => {
    setLoading(true);
    setError(null);
    try {
      const endpoint =
        activeTab === 'saved' && datesCsv
          ? `/api/results?dates=${encodeURIComponent(datesCsv)}`
          : `/api/results?date=${encodeURIComponent(singleDate)}`;
      const res = await fetch(endpoint);
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to fetch match results');
      }
      setResults(data.results || []);
      if (data.source) setSourceAttribution(data.source);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error fetching results';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadResults(pendingDatesKey, selectedDate);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, selectedDate, activeTab]);

  const leagues = useMemo(() => {
    const set = new Set<string>();
    results.forEach((r) => {
      if (r.league) set.add(r.league);
    });
    return Array.from(set).sort();
  }, [results]);

  const filteredResults = useMemo(() => {
    return results.filter((r) => {
      if (selectedLeague !== 'ALL' && r.league !== selectedLeague) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          r.homeTeam.toLowerCase().includes(q) ||
          r.awayTeam.toLowerCase().includes(q) ||
          r.league.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [results, selectedLeague, searchQuery]);

  const evaluatedSlips = useMemo(() => {
    return savedSlips.map((slip) => ({
      slip,
      evaluation: evaluateSavedSlip(slip.id, slip.selections, results),
    }));
  }, [savedSlips, results]);

  const handleSaveManualScore = (slip: SavedBetslip, legIndex: number) => {
    const h = parseInt(homeScoreInput, 10);
    const a = parseInt(awayScoreInput, 10);
    if (isNaN(h) || isNaN(a) || h < 0 || a < 0) return;

    const updatedSelections = slip.selections.map((sel, i) =>
      i === legIndex ? { ...sel, manualScore: { homeScore: h, awayScore: a } } : sel
    );
    updateSavedSlip(slip.id, { selections: updatedSelections });
    setEditingLegKey(null);
    onSlipsChanged?.();
  };

  const handleManualSettleStatus = (
    slip: SavedBetslip,
    legIndex: number,
    status: 'WON' | 'LOST' | 'VOID'
  ) => {
    const updatedSelections = slip.selections.map((sel, i) =>
      i === legIndex ? { ...sel, manualStatus: status } : sel
    );
    updateSavedSlip(slip.id, { selections: updatedSelections });
    setEditingLegKey(null);
    onSlipsChanged?.();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-[#0e1626] border border-slate-700/80 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        <div className="p-4 sm:p-5 bg-[#090f1a] border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
              <Trophy className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                Match Results &amp; Saved Betslip Tracking
              </h2>
              <p className="text-xs text-slate-400 flex items-center gap-2">
                <span>Data feed:</span>
                <span className="text-amber-400 font-mono font-semibold">{sourceAttribution}</span>
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-3 bg-slate-900/90 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab('yesterday')}
              className={`px-3 py-1.5 rounded-xl font-bold transition-all flex items-center gap-1.5 ${
                activeTab === 'yesterday'
                  ? 'bg-amber-400 text-slate-950 shadow-md'
                  : 'bg-slate-800/80 text-slate-400 hover:text-white'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Results ({results.length})</span>
            </button>

            <button
              onClick={() => setActiveTab('saved')}
              className={`px-3 py-1.5 rounded-xl font-bold transition-all flex items-center gap-1.5 ${
                activeTab === 'saved'
                  ? 'bg-emerald-500 text-slate-950 shadow-md'
                  : 'bg-slate-800/80 text-slate-400 hover:text-white'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" />
              <span>Saved Betslip Results</span>
              {username && (
                <span className="px-1.5 py-0.2 rounded-full bg-slate-900/80 text-[10px] font-mono">
                  {savedSlips.length}
                </span>
              )}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-slate-400 font-mono text-[11px] hidden sm:inline">Date:</span>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) setSelectedDate(e.target.value);
              }}
              className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-slate-200 font-mono text-xs focus:outline-none focus:border-amber-400"
            />
            <button
              onClick={() => loadResults(pendingDatesKey, selectedDate)}
              disabled={loading}
              className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg border border-slate-700 text-xs transition-colors"
              title="Refresh results feed"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-amber-400' : ''}`} />
            </button>
          </div>
        </div>

        {activeTab === 'yesterday' && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Filter by team or league..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-[#090f1a] border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>

              <select
                value={selectedLeague}
                onChange={(e) => setSelectedLeague(e.target.value)}
                className="bg-[#090f1a] border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-amber-400 sm:w-56"
              >
                <option value="ALL">All Competitions ({leagues.length})</option>
                {leagues.map((lg) => (
                  <option key={lg} value={lg}>
                    {lg}
                  </option>
                ))}
              </select>
            </div>

            {loading && (
              <div className="py-12 text-center text-slate-400 space-y-2">
                <RefreshCw className="w-6 h-6 animate-spin mx-auto text-amber-400" />
                <p className="text-xs">Fetching verified match scores...</p>
              </div>
            )}

            {error && !loading && (
              <div className="p-4 bg-red-500/10 border border-red-500/30 rounded-xl text-center text-xs text-red-300">
                {error}
              </div>
            )}

            {!loading && !error && filteredResults.length === 0 && (
              <div className="py-12 text-center text-slate-400 space-y-2">
                <Calendar className="w-8 h-8 mx-auto text-slate-600" />
                <p className="text-sm font-semibold text-slate-300">No match records found for this date.</p>
                <p className="text-xs text-slate-500">Try changing the date selector above.</p>
              </div>
            )}

            {!loading && filteredResults.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredResults.map((match) => (
                  <div
                    key={match.id}
                    className="p-3.5 bg-slate-900/70 border border-slate-800 rounded-xl hover:border-slate-700 transition-all space-y-2"
                  >
                    <div className="flex items-center justify-between text-[11px] text-slate-400 border-b border-slate-800/80 pb-1.5">
                      <span className="font-semibold text-slate-300 truncate max-w-[200px]">
                        {match.league}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold font-mono ${
                          match.status === 'FINISHED'
                            ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                            : match.status === 'POSTPONED' || match.status === 'CANCELLED'
                            ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                            : 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                        }`}
                      >
                        {match.status === 'FINISHED' ? 'FT' : match.status}
                      </span>
                    </div>

                    <div className="flex items-center justify-between py-1">
                      <div className="space-y-1 flex-1">
                        <p className={`text-xs font-semibold ${match.winner === '1' ? 'text-emerald-400 font-bold' : 'text-slate-200'}`}>
                          {match.homeTeam}
                        </p>
                        <p className={`text-xs font-semibold ${match.winner === '2' ? 'text-emerald-400 font-bold' : 'text-slate-200'}`}>
                          {match.awayTeam}
                        </p>
                      </div>

                      {match.homeScore !== null && match.awayScore !== null ? (
                        <div className="text-right pl-3">
                          <span className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-sm font-mono font-black text-amber-400">
                            {match.homeScore} - {match.awayScore}
                          </span>
                        </div>
                      ) : (
                        <span className="text-xs font-mono text-slate-500">-</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'saved' && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {!username ? (
              <div className="p-8 text-center space-y-4 bg-slate-900/60 border border-slate-800 rounded-2xl max-w-lg mx-auto my-6">
                <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-400 flex items-center justify-center mx-auto">
                  <Lock className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Login Required for Saved Betslip Results</h3>
                  <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                    Sign in to track your saved betslips and grade matches against real scores.
                  </p>
                </div>
                <div className="pt-2">
                  <button
                    onClick={() => {
                      onClose();
                      onOpenAuth();
                    }}
                    className="px-5 py-2.5 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-bold text-xs rounded-xl shadow-lg shadow-emerald-500/20 inline-flex items-center gap-2 transition-all"
                  >
                    <User className="w-4 h-4" />
                    <span>Sign In or Create Account</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-slate-800 text-xs">
                  <span className="text-slate-300 font-semibold">
                    Saved Betslips for <strong className="text-emerald-400 font-mono">@{username}</strong> ({savedSlips.length})
                  </span>
                </div>

                {savedSlips.length === 0 ? (
                  <div className="py-12 text-center text-slate-400 space-y-2">
                    <Bookmark className="w-8 h-8 mx-auto text-slate-600" />
                    <p className="text-sm font-semibold text-slate-300">No saved betslips found.</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {evaluatedSlips.map(({ slip, evaluation }) => {
                      const isExpanded = expandedSlipId === slip.id;
                      return (
                        <div
                          key={slip.id}
                          className="bg-slate-900/80 border border-slate-800 rounded-xl overflow-hidden hover:border-slate-700 transition-all"
                        >
                          <div
                            onClick={() => setExpandedSlipId(isExpanded ? null : slip.id)}
                            className="p-3.5 sm:p-4 flex items-center justify-between cursor-pointer select-none gap-3"
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <h4 className="text-xs sm:text-sm font-bold text-white truncate">
                                  {slip.name}
                                </h4>
                                <span
                                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                                    evaluation.status === 'WON'
                                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                                      : evaluation.status === 'LOST'
                                      ? 'bg-red-500/20 text-red-300 border-red-500/40'
                                      : evaluation.status === 'VOID'
                                      ? 'bg-slate-700/40 text-slate-300 border-slate-600'
                                      : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                                  }`}
                                >
                                  {evaluation.status}
                                </span>
                              </div>

                              <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-2 font-mono">
                                <span>{slip.selections.length} Legs</span>
                                <span>•</span>
                                <span>Total Odds: <strong className="text-emerald-400 font-bold">{slip.totalOdds}x</strong></span>
                                <span>•</span>
                                <span>
                                  Won: <strong className="text-emerald-400">{evaluation.legsWon}</strong> / {slip.selections.length}
                                </span>
                                {evaluation.legsLost > 0 && (
                                  <>
                                    <span>•</span>
                                    <span className="text-red-400 font-bold">
                                      Lost: {evaluation.legsLost}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {isExpanded ? (
                                <ChevronUp className="w-4 h-4 text-slate-400" />
                              ) : (
                                <ChevronDown className="w-4 h-4 text-slate-400" />
                              )}
                            </div>
                          </div>

                          {isExpanded && (
                            <div className="p-3 bg-slate-950/60 border-t border-slate-800 space-y-2">
                              {evaluation.legs.map(({ pick, evaluation: legEval }, idx) => {
                                const legKey = `${slip.id}:${idx}`;
                                const isEditing = editingLegKey === legKey;
                                const isOtherSport =
                                  pick.sport === 'tennis' || pick.sport === 'basketball';
                                const outcomeLabel =
                                  legEval.status === 'WON'
                                    ? 'Won'
                                    : legEval.status === 'LOST'
                                    ? 'Lost'
                                    : legEval.status === 'VOID'
                                    ? 'Void'
                                    : 'Pending';

                                return (
                                  <div
                                    key={pick.gameId || idx}
                                    className="p-2.5 bg-slate-900/60 rounded-lg text-xs border border-slate-800/80 space-y-2"
                                  >
                                    <div className="flex items-center justify-between gap-3">
                                      <div className="flex items-center gap-2.5 min-w-0">
                                        <span className="px-2 py-0.5 rounded-md text-[11px] font-bold text-blue-400 border border-blue-500/40 bg-blue-500/10 shrink-0">
                                          {pick.pick}
                                        </span>
                                        <div className="min-w-0">
                                          <p className="font-semibold text-white truncate">
                                            {pick.homeTeam} vs {pick.awayTeam}
                                          </p>
                                          <p className="text-[11px] text-slate-400 truncate">
                                            {pick.league} · {pick.marketName} @{pick.odd.toFixed(2)}
                                          </p>
                                        </div>
                                      </div>

                                      <div className="flex items-center gap-2 shrink-0">
                                        {!legEval.hasRealScore && !isEditing && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setEditingLegKey(legKey);
                                              setHomeScoreInput(
                                                pick.manualScore ? String(pick.manualScore.homeScore) : '0'
                                              );
                                              setAwayScoreInput(
                                                pick.manualScore ? String(pick.manualScore.awayScore) : '0'
                                              );
                                            }}
                                            className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-semibold flex items-center gap-1"
                                          >
                                            <Edit3 className="w-3 h-3" />
                                            <span>{isOtherSport ? 'Settle manually' : 'Edit Score'}</span>
                                          </button>
                                        )}

                                        <span
                                          className={`px-2 py-0.5 rounded text-[11px] font-bold font-mono ${
                                            legEval.status === 'WON'
                                              ? 'text-emerald-400 bg-emerald-500/10 border border-emerald-500/30'
                                              : legEval.status === 'LOST'
                                              ? 'text-red-400 bg-red-500/10 border border-red-500/30'
                                              : legEval.status === 'VOID'
                                              ? 'text-slate-300 bg-slate-800 border border-slate-700'
                                              : 'text-amber-400 bg-amber-500/10 border border-amber-500/30'
                                          }`}
                                        >
                                          {outcomeLabel}
                                        </span>
                                      </div>
                                    </div>

                                    {!legEval.hasRealScore && isEditing && (
                                      <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center gap-2">
                                        {isOtherSport ? (
                                          <>
                                            <span className="text-[11px] text-slate-400">Settle manually:</span>
                                            {(['WON', 'LOST', 'VOID'] as const).map((st) => (
                                              <button
                                                key={st}
                                                type="button"
                                                onClick={() => handleManualSettleStatus(slip, idx, st)}
                                                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-bold"
                                              >
                                                {st === 'WON' ? 'Won' : st === 'LOST' ? 'Lost' : 'Void'}
                                              </button>
                                            ))}
                                            <button
                                              type="button"
                                              onClick={() => setEditingLegKey(null)}
                                              className="px-2 py-1 text-[11px] text-slate-400 hover:text-white"
                                            >
                                              Cancel
                                            </button>
                                          </>
                                        ) : (
                                          <>
                                            <span className="text-[11px] text-slate-400">Score:</span>
                                            <input
                                              type="number"
                                              min={0}
                                              value={homeScoreInput}
                                              onChange={(e) => setHomeScoreInput(e.target.value)}
                                              aria-label="Home score"
                                              className="w-14 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-white font-mono"
                                            />
                                            <span className="text-slate-500">-</span>
                                            <input
                                              type="number"
                                              min={0}
                                              value={awayScoreInput}
                                              onChange={(e) => setAwayScoreInput(e.target.value)}
                                              aria-label="Away score"
                                              className="w-14 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-white font-mono"
                                            />
                                            <button
                                              type="button"
                                              onClick={() => handleSaveManualScore(slip, idx)}
                                              className="px-2.5 py-1 rounded bg-emerald-500 text-slate-950 text-[11px] font-bold"
                                            >
                                              Save
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setEditingLegKey(null)}
                                              className="px-2 py-1 text-[11px] text-slate-400 hover:text-white"
                                            >
                                              Cancel
                                            </button>
                                          </>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
