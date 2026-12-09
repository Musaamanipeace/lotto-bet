'use client';

import React from 'react';
import { StandardGame, SelectedPick, BookieId, Sport } from '@/types';
import {
  Clock,
  Plus,
  Check,
  ShieldCheck,
  Trophy,
  Sparkles,
  Activity,
  Coins,
  Zap,
  FileText,
} from 'lucide-react';

interface GameCardProps {
  game: StandardGame;
  eligiblePicks: SelectedPick[];
  currentSelection: SelectedPick | null;
  selectedCompany: 'ALL' | BookieId;
  isAlgoCandidate?: boolean;
  onTogglePick: (pick: SelectedPick) => void;
  onSelectSpecificPick: (pick: SelectedPick) => void;
  onOpenStats?: (game: StandardGame) => void;
  onAddNoteForMatch?: (game: StandardGame) => void;
}

const SPORT_BADGE: Record<Sport, { label: string; cls: string }> = {
  football: { label: 'Football', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  tennis: { label: 'Tennis', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  basketball: { label: 'Basketball', cls: 'bg-orange-500/15 text-orange-300 border-orange-500/30' },
};

export const GameCard: React.FC<GameCardProps> = ({
  game,
  eligiblePicks,
  currentSelection,
  isAlgoCandidate = false,
  onTogglePick,
  onSelectSpecificPick,
  onOpenStats,
  onAddNoteForMatch,
}) => {
  const isSelected = currentSelection !== null;
  const sport: Sport = game.sport === 'tennis' || game.sport === 'basketball' ? game.sport : 'football';
  const sportMeta = SPORT_BADGE[sport];

  const kickoff = new Date(game.kickoffTime);
  const now = new Date();
  const diffHours = Math.max(0, Math.round((kickoff.getTime() - now.getTime()) / (1000 * 60 * 60)));

  const formattedTime = kickoff.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const formattedDate = kickoff.toLocaleDateString([], { month: 'short', day: 'numeric' });

  const getMarketBadgeStyle = (marketName: string) => {
    if (marketName === 'Double Chance') return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30';
    if (marketName === 'Home Win' || marketName === 'Match Winner' || marketName === 'Winner (incl. OT)') {
      return 'bg-blue-500/10 text-blue-400 border-blue-500/30';
    }
    if (marketName.includes('Over') || marketName.includes('Total')) {
      return 'bg-amber-500/10 text-amber-400 border-amber-500/30';
    }
    if (marketName.includes('Under')) return 'bg-purple-500/10 text-purple-400 border-purple-500/30';
    if (marketName === 'BTTS') return 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30';
    return 'bg-slate-800 text-slate-300 border-slate-700';
  };

  // Group picks by marketName for clean multi-line presentation without capping lines
  const groupedPicks = eligiblePicks.reduce<Record<string, SelectedPick[]>>((acc, p) => {
    const k = p.marketName || 'Market';
    if (!acc[k]) acc[k] = [];
    acc[k].push(p);
    return acc;
  }, {});

  return (
    <div
      className={`rounded-xl border transition-all duration-200 relative overflow-hidden ${
        isSelected
          ? 'bg-[#132032] border-emerald-500/60 shadow-lg shadow-emerald-950/40 ring-1 ring-emerald-500/30'
          : 'bg-[#0f172a]/90 border-slate-800 hover:border-slate-700 hover:bg-[#111c30]'
      }`}
    >
      {/* Top Bar: Sport Badge, League & Kickoff Countdown */}
      <div className="flex items-center justify-between px-3.5 py-2 bg-slate-900/60 border-b border-slate-800/60 text-xs gap-2">
        <div className="flex items-center gap-1.5 text-slate-400 font-medium truncate min-w-0">
          <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border shrink-0 ${sportMeta.cls}`}>
            {sportMeta.label}
          </span>
          <Trophy className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="truncate">{game.league}</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
          {game.cashoutAvailable && (
            <span
              className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-bold border border-emerald-500/30 flex items-center gap-0.5"
              title="Cashout Available on this fixture"
            >
              <Coins className="w-2.5 h-2.5 text-emerald-400" /> Cashout
            </span>
          )}

          {game.abnormalOddsFlag && (
            <span
              className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px] font-bold border border-amber-500/30 flex items-center gap-0.5"
              title="Pricing worth a closer look"
            >
              <Zap className="w-2.5 h-2.5 text-amber-400" /> Closer look
            </span>
          )}

          {isSelected ? (
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold border border-emerald-500/40 flex items-center gap-1">
              <Check className="w-3 h-3 stroke-[2.5]" /> In Slip
            </span>
          ) : isAlgoCandidate ? (
            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px] font-bold border border-amber-500/30 flex items-center gap-1">
              <Sparkles className="w-3 h-3" /> Algo Pick
            </span>
          ) : null}

          <div className="flex items-center gap-1 text-slate-400 text-[11px] font-mono ml-1">
            <Clock className="w-3 h-3 text-slate-400" />
            <span>in {diffHours}h</span>
          </div>
        </div>
      </div>

      {/* Main Body */}
      <div className="p-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex-1 space-y-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-white truncate">{game.homeTeam}</span>
              <span className="text-[11px] font-mono text-slate-400 font-medium shrink-0">
                {sport === 'tennis' ? 'P1' : '1 (Home)'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-slate-300 truncate">{game.awayTeam}</span>
              <span className="text-[11px] font-mono text-slate-400 font-medium shrink-0">
                {sport === 'tennis' ? 'P2' : '2 (Away)'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onAddNoteForMatch && (
              <button
                type="button"
                onClick={() => onAddNoteForMatch(game)}
                className="px-2 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-amber-300 border border-slate-700 text-xs flex items-center gap-1 transition-colors"
                title="Add note for this match"
              >
                <FileText className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => onOpenStats?.(game)}
              className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 text-xs font-semibold flex items-center gap-1 transition-colors"
              title="View Match Statistics"
            >
              <Activity className="w-3.5 h-3.5 text-emerald-400" />
              <span>Stats</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (currentSelection) onTogglePick(currentSelection);
                else if (eligiblePicks.length > 0) onTogglePick(eligiblePicks[0]);
              }}
              className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all shrink-0 ${
                isSelected
                  ? 'bg-emerald-500 text-slate-950 font-bold shadow-md shadow-emerald-500/30'
                  : 'bg-slate-800 text-slate-400 hover:text-white hover:bg-slate-700 border border-slate-700'
              }`}
              title={isSelected ? 'Remove from betslip' : 'Add qualifying pick to betslip'}
            >
              {isSelected ? <Check className="w-5 h-5 stroke-[2.5]" /> : <Plus className="w-5 h-5" />}
            </button>
          </div>
        </div>

        <div className="mt-1 text-[11px] text-slate-400 font-mono">
          Kickoff: {formattedDate} at {formattedTime}
        </div>

        {/* Grouped Eligible Markets — never cap or drop lines */}
        <div className="mt-3 pt-2.5 border-t border-slate-800/80 space-y-2">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              Eligible Picks ({eligiblePicks.length}):
            </span>
          </div>

          <div className="space-y-1.5">
            {Object.entries(groupedPicks).map(([marketGroup, picks]) => (
              <div key={marketGroup} className="space-y-1">
                {Object.keys(groupedPicks).length > 1 && (
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    {marketGroup}
                  </div>
                )}
                <div className="flex flex-wrap gap-1.5">
                  {picks.map((pickItem, idx) => {
                    const isItemActive =
                      currentSelection?.pick === pickItem.pick &&
                      currentSelection?.marketName === pickItem.marketName &&
                      currentSelection?.specifier === pickItem.specifier;

                    return (
                      <button
                        key={`${pickItem.marketName}-${pickItem.pick}-${pickItem.specifier ?? idx}`}
                        onClick={() => onSelectSpecificPick(pickItem)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium border flex items-center gap-1.5 transition-all ${
                          isItemActive
                            ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-bold shadow-sm'
                            : `${getMarketBadgeStyle(pickItem.marketName)} hover:brightness-125`
                        }`}
                      >
                        <span>{pickItem.pick}</span>
                        <span
                          className={`text-[10px] font-mono px-1 rounded ${
                            isItemActive
                              ? 'bg-slate-900/30 text-slate-950 font-black'
                              : 'bg-slate-900/60 text-emerald-400'
                          }`}
                        >
                          @{pickItem.odd.toFixed(2)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
