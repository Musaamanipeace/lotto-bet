'use client';

import React, { useState, useRef, useEffect } from 'react';
import { FilterTemplate, SelectedPick, StandardGame, UserProfile, VaultAIProvider } from '@/types';
import { calculateAccumulatorOdds } from '@/lib/filterEngine';
import { saveBetslip, listSavedSlips } from '@/lib/storage';
import { getUnlockedKey, isVaultUnlocked, lockVault } from '@/lib/key-vault';
import { VAULT_PROVIDER_META } from '@/lib/llm/providers';
import { runPreparedBrowserAiJob } from '@/lib/llm/browserJobRunner';
import {
  AgentExecutionHooks,
  executeAgentAction,
  ValidatedAgentAction,
} from '@/lib/agentActions';
import { PickGuardrails } from '@/lib/guardrails';
import {
  Bot,
  User,
  Send,
  Sparkles,
  X,
  Loader2,
  BookmarkPlus,
  Plus,
  ArrowRight,
  CheckCircle2,
  RotateCcw,
  Settings,
  AlertTriangle,
  Cpu,
  Lock,
  Undo2,
  ShieldAlert,
} from 'lucide-react';

interface ActionLogEntry {
  id: string;
  text: string;
  ok: boolean;
  undone?: boolean;
  undo?: () => void;
}

interface PendingConfirmEntry {
  id: string;
  action: ValidatedAgentAction;
  status: 'pending' | 'confirmed' | 'cancelled';
}

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  proposedPicks?: SelectedPick[];
  actionLogs?: ActionLogEntry[];
  pendingConfirmations?: PendingConfirmEntry[];
  isError?: boolean;
}

interface AiAgentDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activeSlip: SelectedPick[];
  availableMatches: StandardGame[];
  user: UserProfile | null;
  onLoadSlip: (selections: SelectedPick[]) => void;
  onAppendToSlip: (selections: SelectedPick[]) => void;
  onRefreshSavedSlips?: () => void;
  onOpenSettings?: () => void;
  guardrails?: PickGuardrails;
  customTemplates?: FilterTemplate[];
  agentHooks?: AgentExecutionHooks;
}

const QUICK_PROMPTS = [
  'Save these filters as "Weekend Safe"',
  'Switch strategy to Barbell and add 4 legs',
  'Toggle tennis off in my filters',
  'Build a 4-leg Double Chance accumulator',
  'Generate SportyBet booking code for my slip',
];

const PROVIDERS: VaultAIProvider[] = ['gemini', 'openrouter', 'mistral', 'anthropic'];

export const AiAgentDrawer: React.FC<AiAgentDrawerProps> = ({
  isOpen,
  onClose,
  activeSlip,
  availableMatches,
  user,
  onLoadSlip,
  onAppendToSlip,
  onRefreshSavedSlips,
  onOpenSettings,
  guardrails,
  customTemplates = [],
  agentHooks,
}) => {
  const [selectedProvider, setSelectedProvider] = useState<VaultAIProvider>('gemini');
  const [selectedModel, setSelectedModel] = useState<string>(VAULT_PROVIDER_META.gemini.defaultModel);

  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Hello! I am your LottoBet AI Agent. Calls run directly from your browser using your unlocked Encrypted Vault key, and every action runs through the typed action registry. Destructive actions always ask for confirmation first.',
    },
  ]);
  const [inputValue, setInputValue] = useState('');
  const [loading, setLoading] = useState(false);
  const [notification, setNotification] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const notify = (msg: string) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), 3500);
  };

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  if (!isOpen) return null;

  const isKeyUnlocked = isVaultUnlocked(selectedProvider) && Boolean(getUnlockedKey(selectedProvider));

  const handleProviderChange = (newProvider: VaultAIProvider) => {
    setSelectedProvider(newProvider);
    setSelectedModel(VAULT_PROVIDER_META[newProvider].defaultModel);
  };

  const handleUndoLog = (messageId: string, logId: string) => {
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== messageId || !m.actionLogs) return m;
        return {
          ...m,
          actionLogs: m.actionLogs.map((l) => {
            if (l.id !== logId || l.undone || !l.undo) return l;
            l.undo();
            return { ...l, undone: true, text: `${l.text} (undone)` };
          }),
        };
      })
    );
    notify('Reverted action');
  };

  const handleConfirmDestructive = async (
    messageId: string,
    confirmId: string,
    confirmed: boolean
  ) => {
    const targetMsg = messages.find((m) => m.id === messageId);
    const entry = targetMsg?.pendingConfirmations?.find((p) => p.id === confirmId);
    if (!entry || entry.status !== 'pending') return;

    if (!confirmed) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? {
                ...m,
                pendingConfirmations: m.pendingConfirmations?.map((p) =>
                  p.id === confirmId ? { ...p, status: 'cancelled' } : p
                ),
                actionLogs: [
                  ...(m.actionLogs || []),
                  { id: `log_${Date.now()}`, text: `Cancelled ${entry.action.name}`, ok: true },
                ],
              }
            : m
        )
      );
      return;
    }

    if (!agentHooks) return;
    const outcome = await executeAgentAction(entry.action, agentHooks, { confirmed: true });
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId
          ? {
              ...m,
              pendingConfirmations: m.pendingConfirmations?.map((p) =>
                p.id === confirmId ? { ...p, status: 'confirmed' } : p
              ),
              actionLogs: [
                ...(m.actionLogs || []),
                {
                  id: `log_${Date.now()}`,
                  text: outcome.logLine,
                  ok: outcome.ok,
                  undo: outcome.undo,
                },
              ],
            }
          : m
      )
    );
    notify(outcome.logLine);
  };

  const handleSendMessage = async (textToSend?: string) => {
    const text = (textToSend || inputValue).trim();
    if (!text || loading) return;

    if (!user) {
      notify('Sign in before running AI Agent jobs.');
      return;
    }

    if (!isKeyUnlocked) {
      notify(`Unlock ${VAULT_PROVIDER_META[selectedProvider].name} in Settings first.`);
      onOpenSettings?.();
      return;
    }

    const userMsg: Message = {
      id: `user_${Date.now()}`,
      role: 'user',
      content: text,
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputValue('');
    setLoading(true);

    try {
      const history = messages
        .filter((m) => !m.isError)
        .concat(userMsg)
        .map((m) => ({ role: m.role, content: m.content }));

      const savedList = user ? listSavedSlips(user.username) : [];
      const savedSummary = savedList.map((s) => ({
        id: s.id,
        name: s.name,
        matchCount: s.selections.length,
        totalOdds: s.totalOdds,
      }));

      const jobRes = await runPreparedBrowserAiJob({
        kind: 'agent',
        provider: selectedProvider,
        model: selectedModel,
        prepareBody: {
          messages: history,
          activeSlip,
          savedSlips: savedSummary,
          availableMatches: availableMatches.slice(0, 40),
          guardrails,
          customTemplates: customTemplates.map((t) => ({ id: t.id, name: t.name })),
        },
      });

      if (!jobRes.ok) {
        throw new Error(jobRes.error);
      }

      const data = jobRes.data as {
        reply?: string;
        proposedPicks?: SelectedPick[];
        actions?: ValidatedAgentAction[];
        rejectedActions?: { name: string; reason: string }[];
        droppedByGuardrails?: number;
      };

      const actionLogs: ActionLogEntry[] = [];
      const pendingConfirmations: PendingConfirmEntry[] = [];

      if (Array.isArray(data.actions) && agentHooks) {
        for (let i = 0; i < data.actions.length; i++) {
          const act = data.actions[i];
          const res = await executeAgentAction(act, agentHooks, { confirmed: false });
          if (res.requiresConfirmation) {
            pendingConfirmations.push({
              id: `confirm_${Date.now()}_${i}`,
              action: act,
              status: 'pending',
            });
          } else {
            actionLogs.push({
              id: `log_${Date.now()}_${i}`,
              text: res.logLine,
              ok: res.ok,
              undo: res.undo,
            });
          }
        }
      }

      if (Array.isArray(data.rejectedActions)) {
        for (let i = 0; i < data.rejectedActions.length; i++) {
          const rej = data.rejectedActions[i];
          actionLogs.push({
            id: `rej_${Date.now()}_${i}`,
            text: `Blocked ${rej.name}: ${rej.reason}`,
            ok: false,
          });
        }
      }

      if ((data.droppedByGuardrails || 0) > 0) {
        actionLogs.push({
          id: `grd_${Date.now()}`,
          text: `${data.droppedByGuardrails} proposed picks removed by guardrails`,
          ok: true,
        });
      }

      const botMsg: Message = {
        id: `assistant_${Date.now()}`,
        role: 'assistant',
        content: data.reply || 'Done.',
        proposedPicks: Array.isArray(data.proposedPicks) ? data.proposedPicks : [],
        actionLogs,
        pendingConfirmations,
      };

      setMessages((prev) => [...prev, botMsg]);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error talking to AI agent';
      setMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          role: 'assistant',
          content: msg,
          isError: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSavePicksAsSlip = (picks: SelectedPick[], customName?: string) => {
    if (!user) {
      notify('Please sign in to save betslips.');
      return;
    }
    const name =
      customName?.trim() ||
      `AI Acca - ${picks.length} Matches (${calculateAccumulatorOdds(picks)}x)`;
    saveBetslip(name, picks);
    onRefreshSavedSlips?.();
    notify(`Saved "${name}" successfully!`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-end bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div
        className="relative w-full max-w-lg h-full bg-[#0b111e] border-l border-slate-800 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 bg-slate-900 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-emerald-500 to-teal-400 p-0.5 shadow-md shadow-emerald-500/20">
              <div className="w-full h-full bg-[#0d1422] rounded-[10px] flex items-center justify-center text-emerald-400">
                <Bot className="w-4 h-4" />
              </div>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-white">LottoBet AI Agent</h3>
                <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                  27 Actions
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Browser-only LLM calls + typed action registry
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            {isKeyUnlocked && (
              <button
                type="button"
                onClick={() => {
                  lockVault(selectedProvider);
                  notify(`Locked ${VAULT_PROVIDER_META[selectedProvider].name}`);
                }}
                className="p-1.5 rounded-lg text-amber-300 hover:bg-slate-800 transition-colors"
                title="Lock AI key in memory"
              >
                <Lock className="w-4 h-4" />
              </button>
            )}
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                title="Open AI Key Vault Settings"
              >
                <Settings className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setMessages([
                  {
                    id: 'welcome',
                    role: 'assistant',
                    content: 'Conversation reset. What SportyBet strategy or filter action should I run?',
                  },
                ]);
              }}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-300 hover:bg-slate-800 transition-colors"
              title="Reset chat"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Provider Strip */}
        <div className="bg-slate-950 px-4 py-2.5 border-b border-slate-800/90 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-emerald-400" /> Provider:
            </span>
            <div className="flex items-center gap-1.5">
              <span
                className={`w-2 h-2 rounded-full ${
                  isKeyUnlocked ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'
                }`}
              />
              <span className={`text-[11px] font-semibold ${isKeyUnlocked ? 'text-emerald-400' : 'text-amber-400'}`}>
                {isKeyUnlocked ? 'Vault Unlocked' : 'Vault Locked'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-1">
            {PROVIDERS.map((p) => {
              const active = selectedProvider === p;
              const unlocked = isVaultUnlocked(p);
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => handleProviderChange(p)}
                  className={`py-1 px-2 rounded-lg text-[11px] font-bold transition-all flex items-center justify-between border ${
                    active
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/60'
                      : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
                  }`}
                >
                  <span className="truncate">{VAULT_PROVIDER_META[p].name.split(' ')[0]}</span>
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ml-1 ${
                      unlocked ? 'bg-emerald-400' : 'bg-slate-600'
                    }`}
                  />
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 pt-0.5">
            <select
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              className="flex-1 bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-emerald-500"
            >
              {VAULT_PROVIDER_META[selectedProvider].models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>

            {!isKeyUnlocked && onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="px-2.5 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 text-[11px] font-bold flex items-center gap-1 shrink-0"
              >
                <Lock className="w-3 h-3" />
                <span>Unlock in Settings</span>
              </button>
            )}
          </div>
        </div>

        {notification && (
          <div className="px-4 py-2 bg-emerald-500/15 border-b border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            <span>{notification}</span>
          </div>
        )}

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex gap-3 text-xs ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              {m.role === 'assistant' && (
                <div
                  className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${
                    m.isError
                      ? 'bg-rose-500/10 border-rose-500/30 text-rose-400'
                      : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                  }`}
                >
                  {m.isError ? <AlertTriangle className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5" />}
                </div>
              )}

              <div
                className={`max-w-[85%] rounded-2xl p-3.5 space-y-2.5 ${
                  m.role === 'user'
                    ? 'bg-emerald-500 text-slate-950 font-medium rounded-tr-none shadow-md'
                    : m.isError
                    ? 'bg-rose-950/40 text-rose-200 border border-rose-500/30 rounded-tl-none'
                    : 'bg-slate-900 text-slate-200 border border-slate-800 rounded-tl-none'
                }`}
              >
                <div className="whitespace-pre-wrap leading-relaxed">{m.content}</div>

                {/* Action Execution Logs with Undo */}
                {m.actionLogs && m.actionLogs.length > 0 && (
                  <div className="space-y-1 pt-2 border-t border-slate-800/80">
                    {m.actionLogs.map((log) => (
                      <div
                        key={log.id}
                        className={`flex items-center justify-between gap-2 px-2 py-1 rounded-lg text-[11px] ${
                          log.ok
                            ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20'
                            : 'bg-amber-500/10 text-amber-300 border border-amber-500/20'
                        }`}
                      >
                        <span>{log.text}</span>
                        {log.undo && !log.undone && (
                          <button
                            type="button"
                            onClick={() => handleUndoLog(m.id, log.id)}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-semibold shrink-0"
                          >
                            <Undo2 className="w-3 h-3" />
                            <span>Undo</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Destructive Action Confirmation Cards */}
                {m.pendingConfirmations && m.pendingConfirmations.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-slate-800/80">
                    {m.pendingConfirmations.map((c) => (
                      <div
                        key={c.id}
                        className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] space-y-2"
                      >
                        <div className="flex items-start gap-2 text-amber-200">
                          <ShieldAlert className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
                          <div>
                            <p className="font-bold">Confirm {c.action.name}</p>
                            <p className="text-slate-300">{c.action.description}</p>
                          </div>
                        </div>
                        {c.status === 'pending' ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleConfirmDestructive(m.id, c.id, true)}
                              className="px-2.5 py-1 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-bold text-[11px]"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => handleConfirmDestructive(m.id, c.id, false)}
                              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-[11px]"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <span className="text-[10px] font-mono text-slate-400 uppercase">
                            {c.status}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {m.isError && onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 font-bold rounded text-[11px] border border-rose-500/40 mt-1"
                  >
                    <Settings className="w-3 h-3" />
                    <span>Open AI Key Vault</span>
                  </button>
                )}

                {m.proposedPicks && m.proposedPicks.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-slate-800/80 space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-emerald-400 flex items-center gap-1">
                        <Sparkles className="w-3 h-3" /> Proposed Accumulator ({m.proposedPicks.length} matches)
                      </span>
                      <span className="font-mono text-slate-400">
                        Total:{' '}
                        <span className="text-emerald-400 font-bold">
                          {calculateAccumulatorOdds(m.proposedPicks)}x
                        </span>
                      </span>
                    </div>

                    <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                      {m.proposedPicks.map((pick, i) => (
                        <div
                          key={`${pick.gameId}_${i}`}
                          className="bg-slate-950/70 p-2 rounded-lg border border-slate-800/60 flex items-center justify-between text-[11px]"
                        >
                          <div className="truncate mr-2">
                            <span className="text-white font-medium">
                              {pick.homeTeam} vs {pick.awayTeam}
                            </span>
                            <div className="text-[10px] text-slate-400 truncate">
                              {pick.marketName}:{' '}
                              <span className="text-emerald-400 font-bold">{pick.pick}</span>
                            </div>
                          </div>
                          <span className="font-mono font-bold text-white shrink-0 bg-slate-900 px-1.5 py-0.5 rounded border border-slate-700">
                            {pick.odd.toFixed(2)}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => onLoadSlip(m.proposedPicks!)}
                        className="flex-1 py-1.5 px-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold rounded-lg transition-all flex items-center justify-center gap-1 text-[11px]"
                      >
                        <ArrowRight className="w-3 h-3" /> Replace Slip
                      </button>
                      <button
                        type="button"
                        onClick={() => onAppendToSlip(m.proposedPicks!)}
                        className="py-1.5 px-2 bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold rounded-lg transition-all flex items-center justify-center gap-1 text-[11px]"
                      >
                        <Plus className="w-3 h-3" /> Add to Current
                      </button>
                      {user && (
                        <button
                          type="button"
                          onClick={() => handleSavePicksAsSlip(m.proposedPicks!)}
                          className="py-1.5 px-2 bg-slate-800 hover:bg-slate-700 text-emerald-400 font-semibold rounded-lg transition-all flex items-center justify-center gap-1 text-[11px]"
                        >
                          <BookmarkPlus className="w-3 h-3" /> Save Slip
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {m.role === 'user' && (
                <div className="w-7 h-7 rounded-lg bg-emerald-500 text-slate-950 flex items-center justify-center shrink-0 mt-0.5 font-bold shadow-md">
                  <User className="w-3.5 h-3.5" />
                </div>
              )}
            </div>
          ))}

          {loading && (
            <div className="flex gap-3 text-xs justify-start items-center">
              <div className="w-7 h-7 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
                <Bot className="w-3.5 h-3.5" />
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl rounded-tl-none p-3.5 flex items-center gap-2 text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                <span>
                  Running {VAULT_PROVIDER_META[selectedProvider].name} ({selectedModel}) in browser...
                </span>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Quick Prompts */}
        <div className="px-4 py-2 border-t border-slate-800/80 bg-slate-950/60 overflow-x-auto whitespace-nowrap flex gap-1.5 no-scrollbar">
          {QUICK_PROMPTS.map((prompt, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => handleSendMessage(prompt)}
              disabled={loading}
              className="px-2.5 py-1 rounded-full bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-emerald-300 text-[11px] border border-slate-800 transition-colors shrink-0"
            >
              {prompt}
            </button>
          ))}
        </div>

        {/* Input */}
        <div className="p-3 bg-slate-900 border-t border-slate-800">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendMessage();
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder={
                isKeyUnlocked
                  ? `Ask ${VAULT_PROVIDER_META[selectedProvider].name} about fixtures, strategies, or actions...`
                  : 'Unlock your Encrypted Vault in Settings to chat...'
              }
              className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              disabled={!inputValue.trim() || loading}
              className="p-2.5 bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 text-slate-950 disabled:text-slate-600 rounded-xl transition-all shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
