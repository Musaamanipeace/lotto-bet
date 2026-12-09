'use client';

import React, { useState } from 'react';
import { SelectedPick, StandardGame, UserProfile, SavedBetslip } from '@/types';
import { listSavedSlips } from '@/lib/storage';
import { runPreparedBrowserAiJob } from '@/lib/llm/browserJobRunner';
import { getVaultUnlockedProviders } from '@/lib/key-vault';
import { Sparkles, Loader2, Lock } from 'lucide-react';

interface AiCoachPanelProps {
  selections: SelectedPick[];
  games: StandardGame[];
  user: UserProfile | null;
  onOpenSettings?: () => void;
}

export const AiCoachPanel: React.FC<AiCoachPanelProps> = ({
  selections,
  games,
  user,
  onOpenSettings,
}) => {
  const [prompt, setPrompt] = useState(
    'Review my current slip. Flag weak legs and suggest replacements from available fixtures where relevant. Summarize how saved tickets have performed.'
  );
  const [analysis, setAnalysis] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const run = async () => {
    if (!user) {
      setError('Sign in to run AI analysis.');
      return;
    }
    const unlocked = getVaultUnlockedProviders();
    const provider = unlocked[0] || 'gemini';

    setLoading(true);
    setError(null);
    setAnalysis(null);
    try {
      const saved: SavedBetslip[] = listSavedSlips(user.username);
      const res = await runPreparedBrowserAiJob({
        kind: 'analyze',
        provider,
        prepareBody: {
          prompt,
          activeSlip: selections,
          savedSlips: saved.map((s) => ({
            name: s.name,
            status: s.status,
            totalOdds: s.totalOdds,
            bookingCode: s.bookingCode,
            createdAt: s.createdAt,
            earliestKickoff: s.earliestKickoff,
            legs: s.selections,
          })),
          availableMatches: games.slice(0, 35),
        },
      });

      if (!res.ok) {
        throw new Error(res.error);
      }
      setAnalysis(String(res.data.analysis || '(empty response)'));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-[#111927] border border-slate-800 rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <Sparkles className="w-4 h-4 text-emerald-400" />
          AI Strategy Coach
        </div>
        {onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            className="text-[11px] text-amber-300 hover:text-amber-200 flex items-center gap-1"
          >
            <Lock className="w-3 h-3" /> Vault Settings
          </button>
        )}
      </div>
      <p className="text-[11px] text-slate-400">
        Runs directly from your browser using your unlocked Encrypted Vault key via prepare/finish verification.
      </p>
      <textarea
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        rows={4}
        className="w-full bg-[#0b111e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
        placeholder="Ask for analysis, replacements, or review of saved tickets…"
      />
      <button
        type="button"
        onClick={run}
        disabled={loading}
        className="w-full px-3 py-2 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
        {loading ? 'Analyzing…' : 'Run analysis'}
      </button>
      {error && <p className="text-[11px] text-red-400">{error}</p>}
      {analysis && (
        <div className="p-3 rounded-xl bg-[#0b111e] border border-slate-800 text-xs text-slate-200 whitespace-pre-wrap max-h-64 overflow-y-auto">
          {analysis}
        </div>
      )}
    </div>
  );
};
