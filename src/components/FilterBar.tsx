'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  FilterStateV2,
  FilterTemplate,
  Sport,
  SportLeagues,
  CardState,
  SubState,
} from '@/types';
import {
  TIMEFRAME_OPTIONS,
  PICK_COUNT_PRESETS,
} from '@/lib/constants';
import {
  DEFAULT_FILTER_STATE_V2,
  SPORT_CARD_META,
  createDefaultFilterStateV2,
} from '@/lib/filter-state';
import {
  RotateCcw,
  Search,
  Sliders,
  Check,
  ShieldCheck,
  Plus,
  Minus,
  Shuffle,
  ChevronDown,
  ChevronRight,
  Coins,
  Sparkles,
  Dices,
  Lock,
  Bookmark,
} from 'lucide-react';

interface FilterBarProps {
  criteria: FilterStateV2;
  onChange: (criteria: FilterStateV2) => void;
  availableLeagues: string[];
  leaguesBySport?: SportLeagues;
  totalEligibleMatches: number;
  sportCounts?: Record<Sport, number>;
  templates?: FilterTemplate[];
  onApplyTemplate?: (tplId: string) => void;
  onSaveTemplate?: (name: string) => Promise<{ ok: boolean; message: string }>;
  onDeleteTemplate?: (tplId: string) => Promise<{ ok: boolean; message: string }>;
  templateStatusMsg?: string | null;
  onNextAdd: (count: number) => void;
  onShuffle: (target: 'staging' | 'slip', count: number, mode?: 'ai' | 'random') => void;
  onAddAiPicks?: (count: number) => void;
  onAddRandomPicks?: (count: number) => void;
  onRemoveGames: (count: number) => void;
  onSoloFilter?: (market: string) => void;
  hasAiKey?: boolean;
  onRequireKey?: (feature: string) => void;
}

interface DualRangeSliderProps {
  min: number;
  max: number;
  step: number;
  minVal: number;
  maxVal: number;
  onChange: (min: number, max: number) => void;
}

const DualRangeSlider: React.FC<DualRangeSliderProps> = ({
  min,
  max,
  step,
  minVal,
  maxVal,
  onChange,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const minHandleRef = useRef<HTMLButtonElement>(null);
  const maxHandleRef = useRef<HTMLButtonElement>(null);
  const rangeRef = useRef<HTMLDivElement>(null);
  const minLabelRef = useRef<HTMLSpanElement>(null);
  const maxLabelRef = useRef<HTMLSpanElement>(null);

  const draggingRef = useRef<'min' | 'max' | null>(null);
  const minValueRef = useRef(minVal);
  const maxValueRef = useRef(maxVal);
  const onChangeRef = useRef(onChange);
  const frameRef = useRef<number | null>(null);
  const pendingClientXRef = useRef<number | null>(null);

  const clamp = useCallback(
    (value: number, lower: number, upper: number) => Math.min(Math.max(value, lower), upper),
    []
  );

  const snap = useCallback(
    (value: number) => {
      const steps = Math.round((value - min) / step);
      return clamp(min + steps * step, min, max);
    },
    [min, max, step, clamp]
  );

  const toPercent = useCallback(
    (value: number) => {
      if (max <= min) return 0;
      const clamped = clamp(value, min, max);
      return ((clamped - min) / (max - min)) * 100;
    },
    [min, max, clamp]
  );

  const updateVisuals = useCallback(
    (nextMin: number, nextMax: number) => {
      const safeMin = clamp(nextMin, min, max);
      const safeMax = clamp(nextMax, min, max);
      const minPercent = toPercent(safeMin);
      const maxPercent = toPercent(safeMax);

      if (minHandleRef.current) minHandleRef.current.style.left = `${minPercent}%`;
      if (maxHandleRef.current) maxHandleRef.current.style.left = `${maxPercent}%`;
      if (rangeRef.current) {
        rangeRef.current.style.left = `${minPercent}%`;
        rangeRef.current.style.width = `${Math.max(0, maxPercent - minPercent)}%`;
      }
      if (minLabelRef.current) minLabelRef.current.textContent = safeMin.toFixed(2);
      if (maxLabelRef.current) maxLabelRef.current.textContent = safeMax.toFixed(2);
    },
    [toPercent, clamp, min, max]
  );

  const positionToValue = useCallback(
    (clientX: number) => {
      const track = trackRef.current;
      if (!track) return min;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return min;
      const x = clamp(clientX - rect.left, 0, rect.width);
      return min + (x / rect.width) * (max - min);
    },
    [min, max, clamp]
  );

  const renderPendingPosition = useCallback(() => {
    frameRef.current = null;
    const clientX = pendingClientXRef.current;
    const handle = draggingRef.current;
    if (clientX === null || !handle) return;

    const value = snap(positionToValue(clientX));
    let nextMin = minValueRef.current;
    let nextMax = maxValueRef.current;

    if (handle === 'min') {
      nextMin = clamp(value, min, nextMax - step);
    } else {
      nextMax = clamp(value, nextMin + step, max);
    }

    minValueRef.current = nextMin;
    maxValueRef.current = nextMax;
    updateVisuals(nextMin, nextMax);
  }, [min, max, step, clamp, positionToValue, snap, updateVisuals]);

  const scheduleVisualUpdate = useCallback(
    (clientX: number) => {
      pendingClientXRef.current = clientX;
      if (frameRef.current === null) {
        frameRef.current = requestAnimationFrame(renderPendingPosition);
      }
    },
    [renderPendingPosition]
  );

  const stopDragging = useCallback(() => {
    if (!draggingRef.current) return;
    if (pendingClientXRef.current !== null) {
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
      renderPendingPosition();
    }
    draggingRef.current = null;
    pendingClientXRef.current = null;
    onChangeRef.current(minValueRef.current, maxValueRef.current);
  }, [renderPendingPosition]);

  const handlePointerMove = useCallback(
    (event: PointerEvent) => {
      if (!draggingRef.current) return;
      event.preventDefault();
      scheduleVisualUpdate(event.clientX);
    },
    [scheduleVisualUpdate]
  );

  const handlePointerUp = useCallback(
    (event: PointerEvent) => {
      if (!draggingRef.current) return;
      event.preventDefault();
      stopDragging();
    },
    [stopDragging]
  );

  const startDragging = useCallback(
    (handle: 'min' | 'max') => (event: React.PointerEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.stopPropagation();
      const safeMin = clamp(minVal, min, max);
      const safeMax = clamp(maxVal, min, max);
      minValueRef.current = safeMin;
      maxValueRef.current = safeMax;
      draggingRef.current = handle;
      pendingClientXRef.current = null;
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    [minVal, maxVal, min, max, clamp]
  );

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (draggingRef.current !== null) return;
    const safeMin = clamp(minVal, min, max);
    const safeMax = clamp(maxVal, min, max);
    minValueRef.current = safeMin;
    maxValueRef.current = safeMax;
    updateVisuals(safeMin, safeMax);
  }, [minVal, maxVal, min, max, clamp, updateVisuals]);

  useEffect(() => {
    document.addEventListener('pointermove', handlePointerMove, { passive: false });
    document.addEventListener('pointerup', handlePointerUp, { passive: false });
    document.addEventListener('pointercancel', handlePointerUp, { passive: false });
    return () => {
      document.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerup', handlePointerUp);
      document.removeEventListener('pointercancel', handlePointerUp);
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    };
  }, [handlePointerMove, handlePointerUp]);

  const safeMin = clamp(minVal, min, max);
  const safeMax = clamp(maxVal, min, max);
  const minPercent = toPercent(safeMin);
  const maxPercent = toPercent(safeMax);

  return (
    <div className="space-y-1.5 w-full max-w-full overflow-hidden">
      <div ref={trackRef} className="relative h-5 flex items-center touch-none select-none w-full">
        <div className="absolute left-0 right-0 h-1.5 bg-slate-800 rounded-lg" />
        <div
          ref={rangeRef}
          className="absolute h-1.5 bg-emerald-500/40 rounded-lg"
          style={{
            left: `${minPercent}%`,
            width: `${Math.max(0, maxPercent - minPercent)}%`,
          }}
        />
        <button
          ref={minHandleRef}
          type="button"
          onPointerDown={startDragging('min')}
          style={{ left: `${minPercent}%` }}
          aria-label="Minimum odds"
          className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-4 bg-slate-900 border-2 border-emerald-500 rounded-full shadow cursor-grab active:cursor-grabbing z-10 touch-none"
        />
        <button
          ref={maxHandleRef}
          type="button"
          onPointerDown={startDragging('max')}
          style={{ left: `${maxPercent}%` }}
          aria-label="Maximum odds"
          className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-4 bg-slate-900 border-2 border-emerald-500 rounded-full shadow cursor-grab active:cursor-grabbing z-10 touch-none"
        />
      </div>
      <div className="flex justify-between items-center text-[11px] font-mono text-slate-400">
        <span ref={minLabelRef} className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200">
          {safeMin.toFixed(2)}
        </span>
        <span ref={maxLabelRef} className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200">
          {safeMax.toFixed(2)}
        </span>
      </div>
    </div>
  );
};

const SPORT_LABELS: { sport: Sport; label: string; accent: string }[] = [
  { sport: 'football', label: 'Football', accent: 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10' },
  { sport: 'tennis', label: 'Tennis', accent: 'text-amber-400 border-amber-500/30 bg-amber-500/10' },
  { sport: 'basketball', label: 'Basketball', accent: 'text-orange-400 border-orange-500/30 bg-orange-500/10' },
];

export const FilterBar: React.FC<FilterBarProps> = ({
  criteria,
  onChange,
  availableLeagues,
  leaguesBySport,
  totalEligibleMatches,
  sportCounts,
  templates = [],
  onApplyTemplate,
  onSaveTemplate,
  onDeleteTemplate,
  templateStatusMsg,
  onNextAdd,
  onShuffle,
  onAddAiPicks,
  onAddRandomPicks,
  onRemoveGames,
  onSoloFilter,
  hasAiKey = true,
  onRequireKey,
}) => {
  const [pickInputStr, setPickInputStr] = useState<string>(String(criteria.pickCount || 30));
  const [shuffleTarget, setShuffleTarget] = useState<'staging' | 'slip'>('staging');
  const [shuffleMode, setShuffleMode] = useState<'ai' | 'random'>('ai');
  const [isShuffleMenuOpen, setIsShuffleMenuOpen] = useState(false);
  const [expandedSports, setExpandedSports] = useState<Record<Sport, boolean>>({
    football: true,
    tennis: false,
    basketball: false,
  });
  const [newTemplateName, setNewTemplateName] = useState('');
  const [savingTpl, setSavingTpl] = useState(false);

  useEffect(() => {
    setPickInputStr(String(criteria.pickCount));
  }, [criteria.pickCount]);

  const updateTop = <K extends keyof FilterStateV2>(key: K, value: FilterStateV2[K]) => {
    onChange({ ...criteria, [key]: value, filterVersion: 2 });
  };

  const handleResetAll = () => {
    onChange(createDefaultFilterStateV2());
  };

  const toggleSportEnabled = (sport: Sport) => {
    const prev = criteria.sports[sport];
    onChange({
      ...criteria,
      filterVersion: 2,
      sports: {
        ...criteria.sports,
        [sport]: {
          ...prev,
          enabled: !prev.enabled,
        },
      },
    });
  };

  const updateCard = (sport: Sport, cardKey: string, nextCard: CardState) => {
    const prevSport = criteria.sports[sport];
    onChange({
      ...criteria,
      filterVersion: 2,
      sports: {
        ...criteria.sports,
        [sport]: {
          ...prevSport,
          cards: {
            ...prevSport.cards,
            [cardKey]: nextCard,
          },
        },
      },
    });
  };

  const updateSub = (sport: Sport, cardKey: string, subKey: string, nextSub: SubState) => {
    const card = criteria.sports[sport].cards[cardKey];
    if (!card) return;
    updateCard(sport, cardKey, {
      ...card,
      subs: {
        ...card.subs,
        [subKey]: nextSub,
      },
    });
  };

  const handleSoloCard = (sport: Sport, targetCardKey: string) => {
    const prevSport = criteria.sports[sport];
    const nextCards: Record<string, CardState> = {};
    for (const [ck, card] of Object.entries(prevSport.cards)) {
      nextCards[ck] = { ...card, enabled: ck === targetCardKey };
    }
    onChange({
      ...criteria,
      filterVersion: 2,
      sports: {
        ...criteria.sports,
        [sport]: {
          ...prevSport,
          enabled: true,
          cards: nextCards,
        },
      },
    });
    onSoloFilter?.(targetCardKey);
  };

  const handleResetCard = (sport: Sport, targetCardKey: string) => {
    const defCard = DEFAULT_FILTER_STATE_V2.sports[sport].cards[targetCardKey];
    if (!defCard) return;
    updateCard(sport, targetCardKey, JSON.parse(JSON.stringify(defCard)));
  };

  const handlePickInputChange = (val: string) => {
    setPickInputStr(val);
    const parsed = parseInt(val, 10);
    if (!isNaN(parsed) && parsed >= 1 && parsed <= 100) {
      updateTop('pickCount', parsed);
    }
  };

  const handlePickInputBlur = () => {
    const parsed = parseInt(pickInputStr, 10);
    if (isNaN(parsed) || parsed < 1) {
      setPickInputStr('1');
      updateTop('pickCount', 1);
    } else if (parsed > 100) {
      setPickInputStr('100');
      updateTop('pickCount', 100);
    } else {
      setPickInputStr(String(parsed));
      updateTop('pickCount', parsed);
    }
  };

  const handleSaveTplClick = async () => {
    if (!onSaveTemplate || !newTemplateName.trim()) return;
    setSavingTpl(true);
    try {
      const res = await onSaveTemplate(newTemplateName.trim());
      if (res.ok) setNewTemplateName('');
    } finally {
      setSavingTpl(false);
    }
  };

  return (
    <div className="bg-[#111927] border border-slate-800 rounded-2xl p-4 md:p-6 mb-8 shadow-xl space-y-5">
      {/* Top Search & Quick Actions Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-800/80">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 rounded-xl">
            <Sliders className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              SportyBet Market Filters
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 font-mono">
                {totalEligibleMatches} Qualifying
              </span>
            </h2>
            <p className="text-xs text-slate-400">
              Toggle each sport on or off, set separate odds ranges per selection, and save filter templates
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <div className="relative flex-1 md:w-52">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search match or league..."
              value={criteria.searchQuery}
              onChange={(e) => updateTop('searchQuery', e.target.value)}
              className="w-full bg-[#0b111e] border border-slate-700/80 rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition-colors"
            />
          </div>

          <button
            type="button"
            onClick={() => updateTop('cashoutOnly', !criteria.cashoutOnly)}
            className={`px-3 py-2 rounded-xl text-xs flex items-center gap-1.5 transition-all border ${
              criteria.cashoutOnly
                ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300 font-bold'
                : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300'
            }`}
          >
            <Coins className="w-3.5 h-3.5 text-emerald-400" />
            <span>Cashout Only</span>
          </button>

          <button
            type="button"
            onClick={() => updateTop('requireFullMarketData', !criteria.requireFullMarketData)}
            className={`px-3 py-2 rounded-xl text-xs flex items-center gap-1.5 transition-colors border ${
              criteria.requireFullMarketData
                ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300 font-semibold'
                : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Bookable only</span>
          </button>

          <button
            type="button"
            onClick={handleResetAll}
            className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs flex items-center gap-1.5 transition-colors border border-slate-700 font-semibold"
          >
            <RotateCcw className="w-3.5 h-3.5 text-emerald-400" />
            <span>Reset All</span>
          </button>
        </div>
      </div>

      {/* Saved / Built-in Templates Bar (P4 & P11) */}
      {(templates.length > 0 || onSaveTemplate) && (
        <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-slate-900/60 border border-slate-800/80 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="flex items-center gap-1 text-slate-400 font-semibold mr-1">
              <Bookmark className="w-3.5 h-3.5 text-amber-400" />
              Templates:
            </span>
            {templates.map((tpl) => (
              <div
                key={tpl.id}
                className="inline-flex items-center rounded-lg bg-slate-800 border border-slate-700 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => onApplyTemplate?.(tpl.id)}
                  className="px-2.5 py-1 hover:bg-slate-700 text-slate-200 font-medium transition-colors flex items-center gap-1"
                >
                  <span>{tpl.name}</span>
                  {!tpl.isDefault && <span className="text-[10px] text-amber-400">★</span>}
                  {(tpl.localOnly || tpl.unsynced) && (
                    <span className="text-[9px] text-amber-300 bg-amber-500/15 px-1 rounded">
                      this device only
                    </span>
                  )}
                </button>
                {!tpl.isDefault && onDeleteTemplate && (
                  <button
                    type="button"
                    onClick={() => onDeleteTemplate(tpl.id)}
                    aria-label={`Delete template ${tpl.name}`}
                    className="px-1.5 py-1 text-slate-400 hover:text-rose-400 hover:bg-slate-700/80 border-l border-slate-700 text-[11px]"
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
          </div>

          {onSaveTemplate && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                placeholder="Template name..."
                value={newTemplateName}
                onChange={(e) => setNewTemplateName(e.target.value)}
                className="bg-[#0b111e] border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-white w-40 focus:outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={handleSaveTplClick}
                disabled={savingTpl || !newTemplateName.trim()}
                className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 font-bold disabled:opacity-40"
              >
                {savingTpl ? 'Saving...' : 'Save Template'}
              </button>
              {templateStatusMsg && (
                <span
                  role="status"
                  className={`text-[11px] font-medium ${
                    templateStatusMsg === 'Saved' || templateStatusMsg.startsWith('Applied')
                      ? 'text-emerald-300'
                      : 'text-amber-300'
                  }`}
                >
                  {templateStatusMsg}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Collapsible Per-Sport Filter Panels */}
      <div className="space-y-3">
        {SPORT_LABELS.map(({ sport, label, accent }) => {
          const sportFilter = criteria.sports[sport];
          const isEnabled = sportFilter?.enabled !== false;
          const isExpanded = expandedSports[sport];
          const cardsMeta = SPORT_CARD_META.filter((m) => m.sport === sport);
          const count = sportCounts?.[sport] ?? 0;

          return (
            <div
              key={sport}
              className={`rounded-xl border transition-all overflow-hidden ${
                isEnabled
                  ? 'border-slate-700/80 bg-[#0d1422]'
                  : 'border-slate-800/60 bg-slate-900/40 opacity-75'
              }`}
            >
              {/* Sport Panel Header */}
              <div className="flex items-center justify-between px-4 py-2.5 bg-slate-900/70 border-b border-slate-800/60">
                <button
                  type="button"
                  onClick={() => setExpandedSports((prev) => ({ ...prev, [sport]: !prev[sport] }))}
                  className="flex items-center gap-2 text-left"
                >
                  {isExpanded ? (
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-slate-400" />
                  )}
                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded border ${accent}`}>
                    {label}
                  </span>
                  <span className="text-xs text-slate-400 font-mono">
                    {count} matches · {cardsMeta.length} market cards
                  </span>
                </button>

                <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold">
                  <span className={isEnabled ? 'text-emerald-300' : 'text-slate-500'}>
                    {isEnabled ? 'On' : 'Off'}
                  </span>
                  <input
                    type="checkbox"
                    checked={isEnabled}
                    onChange={() => toggleSportEnabled(sport)}
                    aria-label={`Toggle ${label}`}
                    className="w-4 h-4 rounded text-emerald-500 bg-slate-800 border-slate-700 focus:ring-0"
                  />
                </label>
              </div>

              {/* Sport Market Cards Grid */}
              {isExpanded && (
                <div className="p-3.5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 w-full">
                  {cardsMeta.map((meta) => {
                    const card = sportFilter.cards[meta.cardKey];
                    if (!card) return null;
                    const cardEnabled = card.enabled !== false && isEnabled;

                    return (
                      <div
                        key={meta.cardKey}
                        className={`p-3 rounded-xl border flex flex-col gap-2.5 min-w-0 w-full overflow-hidden ${
                          cardEnabled
                            ? 'bg-[#0f172a] border-emerald-500/30'
                            : 'bg-slate-900/40 border-slate-800/60 opacity-60'
                        }`}
                      >
                        {/* Card Title + Checkbox + Solo + Reset */}
                        <div className="flex items-center justify-between gap-2">
                          <label className="flex items-center gap-2 cursor-pointer min-w-0">
                            <input
                              type="checkbox"
                              checked={card.enabled !== false}
                              disabled={!isEnabled}
                              onChange={(e) =>
                                updateCard(sport, meta.cardKey, {
                                  ...card,
                                  enabled: e.target.checked,
                                })
                              }
                              className="w-4 h-4 rounded text-emerald-500 bg-slate-800 border-slate-700 focus:ring-0 shrink-0"
                            />
                            <span className="text-xs font-bold text-slate-200 truncate">
                              {meta.title}
                            </span>
                          </label>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleSoloCard(sport, meta.cardKey)}
                              className="px-1.5 py-0.5 rounded text-[10px] font-bold font-mono bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700"
                            >
                              Solo
                            </button>
                            <button
                              type="button"
                              onClick={() => handleResetCard(sport, meta.cardKey)}
                              className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800"
                              title={`Reset ${meta.title}`}
                            >
                              <RotateCcw className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        {/* Optional Line Min / Max for Totals */}
                        {meta.supportsLineRange && cardEnabled && (
                          <div className="flex items-center gap-2 text-[11px] text-slate-400 bg-slate-900/70 p-2 rounded-lg border border-slate-800">
                            <span className="shrink-0 font-semibold">Line range:</span>
                            <input
                              type="number"
                              step="0.5"
                              placeholder="Min"
                              value={card.lineMin ?? ''}
                              onChange={(e) =>
                                updateCard(sport, meta.cardKey, {
                                  ...card,
                                  lineMin: e.target.value === '' ? undefined : Number(e.target.value),
                                })
                              }
                              className="w-16 bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 text-white font-mono text-[11px]"
                            />
                            <span>to</span>
                            <input
                              type="number"
                              step="0.5"
                              placeholder="Max"
                              value={card.lineMax ?? ''}
                              onChange={(e) =>
                                updateCard(sport, meta.cardKey, {
                                  ...card,
                                  lineMax: e.target.value === '' ? undefined : Number(e.target.value),
                                })
                              }
                              className="w-16 bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 text-white font-mono text-[11px]"
                            />
                          </div>
                        )}

                        {/* Separate Range Per Sub-Selection */}
                        {cardEnabled && (
                          <div className="space-y-2.5">
                            {meta.subs.map((subMeta) => {
                              const subState = card.subs[subMeta.key] || {
                                enabled: true,
                                low: subMeta.defaultLow,
                                high: subMeta.defaultHigh,
                              };
                              return (
                                <div
                                  key={subMeta.key}
                                  className="p-2 rounded-lg bg-slate-900/60 border border-slate-800/80 space-y-1.5 min-w-0 w-full overflow-hidden"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateSub(sport, meta.cardKey, subMeta.key, {
                                          ...subState,
                                          enabled: !subState.enabled,
                                        })
                                      }
                                      className={`px-2 py-0.5 rounded text-[11px] font-bold border flex items-center gap-1 transition-colors ${
                                        subState.enabled
                                          ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                                          : 'bg-slate-800 border-slate-700 text-slate-500'
                                      }`}
                                    >
                                      {subState.enabled && <Check className="w-3 h-3" />}
                                      <span>{subMeta.label}</span>
                                    </button>
                                    <span className="text-[10px] font-mono text-slate-400">
                                      {subState.low.toFixed(2)}–{subState.high.toFixed(2)}
                                    </span>
                                  </div>

                                  {subState.enabled && (
                                    <DualRangeSlider
                                      min={subMeta.minBound}
                                      max={subMeta.maxBound}
                                      step={0.02}
                                      minVal={subState.low}
                                      maxVal={subState.high}
                                      onChange={(low, high) =>
                                        updateSub(sport, meta.cardKey, subMeta.key, {
                                          ...subState,
                                          low,
                                          high,
                                        })
                                      }
                                    />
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
          );
        })}
      </div>

      {/* Timeframe, League & Selection Controls */}
      <div className="pt-2 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 border-t border-slate-800/80">
        <div className="space-y-1.5 w-full lg:w-auto">
          <span className="text-[11px] font-medium text-slate-400 uppercase tracking-wider block">
            Kickoff Window:
          </span>
          <div className="flex flex-wrap gap-1.5">
            {TIMEFRAME_OPTIONS.map((tf) => (
              <button
                key={tf.label}
                type="button"
                onClick={() => updateTop('timeframeHours', tf.value)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all ${
                  criteria.timeframeHours === tf.value
                    ? 'bg-emerald-500 text-slate-950 font-bold shadow-sm'
                    : 'bg-slate-800/80 text-slate-400 hover:text-white hover:bg-slate-700'
                }`}
              >
                {tf.label}
              </button>
            ))}
          </div>
        </div>

        {/* Grouped League Selector Dropdown */}
        <div className="space-y-1.5 w-full lg:w-auto">
          <span className="text-[11px] font-medium text-slate-400 uppercase tracking-wider block">
            Filter League:
          </span>
          <select
            value={criteria.selectedLeague}
            onChange={(e) => updateTop('selectedLeague', e.target.value)}
            className="w-full lg:w-60 bg-[#0b111e] border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-500"
          >
            <option value="ALL">All Leagues</option>
            {leaguesBySport ? (
              <>
                {leaguesBySport.football.length > 0 && (
                  <optgroup label="Football">
                    {leaguesBySport.football.map((lg) => (
                      <option key={`fb-${lg}`} value={lg}>{lg}</option>
                    ))}
                  </optgroup>
                )}
                {leaguesBySport.tennis.length > 0 && (
                  <optgroup label="Tennis">
                    {leaguesBySport.tennis.map((lg) => (
                      <option key={`tn-${lg}`} value={lg}>{lg}</option>
                    ))}
                  </optgroup>
                )}
                {leaguesBySport.basketball.length > 0 && (
                  <optgroup label="Basketball">
                    {leaguesBySport.basketball.map((lg) => (
                      <option key={`bk-${lg}`} value={lg}>{lg}</option>
                    ))}
                  </optgroup>
                )}
              </>
            ) : (
              availableLeagues.map((lg) => (
                <option key={lg} value={lg}>{lg}</option>
              ))
            )}
          </select>
        </div>

        {/* Pick Size & Actions */}
        <div className="space-y-1.5 w-full lg:w-auto">
          <span className="text-[11px] font-medium text-slate-400 uppercase tracking-wider block">
            Selection &amp; Accumulator Controls:
          </span>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-xl border border-slate-800">
              {PICK_COUNT_PRESETS.slice(0, 4).map((count) => (
                <button
                  key={count}
                  type="button"
                  onClick={() => updateTop('pickCount', count)}
                  className={`px-2 py-0.5 rounded-lg text-xs font-mono font-medium transition-all ${
                    criteria.pickCount === count
                      ? 'bg-emerald-500 text-slate-950 font-bold shadow-sm'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {count}
                </button>
              ))}

              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={pickInputStr}
                onChange={(e) => handlePickInputChange(e.target.value)}
                onBlur={handlePickInputBlur}
                className="w-12 bg-slate-800 border border-slate-700 text-center py-0.5 text-xs text-emerald-400 font-mono font-bold rounded-lg focus:outline-none focus:border-emerald-400"
                title="Type any number of picks (1 - 100)"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                if (!hasAiKey) {
                  onRequireKey?.('AI Picks');
                  return;
                }
                if (onAddAiPicks) onAddAiPicks(criteria.pickCount);
                else onNextAdd(criteria.pickCount);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all active:scale-95 ${
                hasAiKey
                  ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                  : 'bg-emerald-950/40 text-emerald-400/80 border border-emerald-500/30 hover:border-emerald-500/60'
              }`}
            >
              {hasAiKey ? <Sparkles className="w-3.5 h-3.5 fill-current" /> : <Lock className="w-3.5 h-3.5 text-amber-400" />}
              <span>AI Pick ({criteria.pickCount})</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (onAddRandomPicks) onAddRandomPicks(criteria.pickCount);
                else onShuffle('slip', criteria.pickCount, 'random');
              }}
              className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold flex items-center gap-1.5"
            >
              <Dices className="w-3.5 h-3.5 text-amber-400" />
              <span>Random Pick</span>
            </button>

            <button
              type="button"
              onClick={() => onNextAdd(criteria.pickCount)}
              className="px-3 py-1.5 rounded-xl bg-slate-200 hover:bg-white text-slate-950 text-xs font-bold flex items-center gap-1 shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add to Slip</span>
            </button>

            <div className="relative inline-flex items-center">
              <button
                type="button"
                onClick={() => onShuffle(shuffleTarget, criteria.pickCount, shuffleMode)}
                className="px-2.5 py-1.5 rounded-l-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1"
              >
                <Shuffle className="w-3.5 h-3.5 text-amber-400" />
                <span>Shuffle</span>
              </button>
              <button
                type="button"
                onClick={() => setIsShuffleMenuOpen(!isShuffleMenuOpen)}
                className="px-1.5 py-1.5 rounded-r-xl bg-slate-800 hover:bg-slate-700 border border-l-0 border-slate-700 text-slate-200 text-xs"
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </button>

              {isShuffleMenuOpen && (
                <div className="absolute top-full mt-1 right-0 z-30 bg-[#0d1422] border border-slate-700 rounded-xl shadow-2xl py-1 w-48 divide-y divide-slate-800">
                  <div className="px-3 py-1.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider">Target</div>
                  <button
                    type="button"
                    onClick={() => {
                      setShuffleTarget('staging');
                      setIsShuffleMenuOpen(false);
                      onShuffle('staging', criteria.pickCount, shuffleMode);
                    }}
                    className={`w-full text-left px-3 py-1.5 text-xs flex items-center justify-between hover:bg-slate-800 ${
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
                      onShuffle('slip', criteria.pickCount, shuffleMode);
                    }}
                    className={`w-full text-left px-3 py-1.5 text-xs flex items-center justify-between hover:bg-slate-800 ${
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
              onClick={() => onRemoveGames(criteria.pickCount)}
              className="px-2.5 py-1.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-400 text-xs font-semibold flex items-center gap-1"
            >
              <Minus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Remove</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
