'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  MAX_NOTE_BODY_CHARS,
  MAX_NOTES_PER_USER,
  MAX_TOTAL_NOTE_CHARS,
  NoteSport,
  ResearchNote,
} from '@/lib/research';
import {
  DEFAULT_GUARDRAILS,
  PickGuardrails,
  normalizeGuardrails,
} from '@/lib/guardrails';
import {
  X,
  FileText,
  Shield,
  Plus,
  Search,
  Trash2,
  Edit2,
  Save,
  AlertCircle,
  CheckCircle2,
  Loader2,
} from 'lucide-react';

export interface NotePrefill {
  sport: NoteSport;
  title: string;
  tags: string[];
  eventId?: string;
}

interface ResearchNotesModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'notes' | 'guardrails';
  prefill?: NotePrefill | null;
  user: { username: string } | null;
  notes: ResearchNote[];
  onNotesChanged: (notes: ResearchNote[]) => void;
  guardrails: PickGuardrails;
  onGuardrailsChanged: (g: PickGuardrails) => void;
}

export const ResearchNotesModal: React.FC<ResearchNotesModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'notes',
  prefill,
  user,
  notes,
  onNotesChanged,
  guardrails,
  onGuardrailsChanged,
}) => {
  const [tab, setTab] = useState<'notes' | 'guardrails'>(initialTab);
  const [search, setSearch] = useState('');
  const [sportFilter, setSportFilter] = useState<'all' | NoteSport>('all');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [sport, setSport] = useState<NoteSport>('football');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [eventId, setEventId] = useState('');
  const [expiresOn, setExpiresOn] = useState('');

  const [localGuardrails, setLocalGuardrails] = useState<PickGuardrails>(guardrails);
  const [excludedMarketsInput, setExcludedMarketsInput] = useState(
    guardrails.excludedMarkets.join(', ')
  );

  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      setStatus(null);
      setLocalGuardrails(guardrails);
      setExcludedMarketsInput(guardrails.excludedMarkets.join(', '));
      if (prefill) {
        setEditingId(null);
        setSport(prefill.sport);
        setTitle(prefill.title);
        setTagsText(prefill.tags.join(', '));
        setEventId(prefill.eventId || '');
        setBody('');
        setExpiresOn('');
        setTab('notes');
      }
    }
  }, [isOpen, initialTab, prefill, guardrails]);

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return notes.filter((n) => {
      if (sportFilter !== 'all' && n.sport !== sportFilter) return false;
      if (!q) return true;
      return (
        n.title.toLowerCase().includes(q) ||
        n.body.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [notes, search, sportFilter]);

  if (!isOpen) return null;

  const totalChars = notes.reduce((s, n) => s + (n.body?.length || 0), 0);

  const resetForm = () => {
    setEditingId(null);
    setSport('football');
    setTitle('');
    setBody('');
    setTagsText('');
    setEventId('');
    setExpiresOn('');
  };

  const handleEditNote = (n: ResearchNote) => {
    setEditingId(n.id);
    setSport(n.sport);
    setTitle(n.title);
    setBody(n.body);
    setTagsText(n.tags.join(', '));
    setEventId(n.eventId || '');
    setExpiresOn(n.expiresOn || '');
    setStatus(null);
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setStatus({ kind: 'err', text: 'Sign in first to save research notes.' });
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const payload = {
        id: editingId || undefined,
        sport,
        title: title.trim(),
        body,
        tags: tagsText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        eventId: eventId.trim() || undefined,
        expiresOn: expiresOn.trim() || undefined,
      };
      const res = await fetch('/api/research', {
        method: editingId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success || !data.note) {
        setStatus({ kind: 'err', text: data?.error || `Save failed (${res.status})` });
        return;
      }
      const nextNotes = editingId
        ? notes.map((x) => (x.id === editingId ? data.note : x))
        : [data.note, ...notes];
      onNotesChanged(nextNotes);
      resetForm();
      setStatus({ kind: 'ok', text: editingId ? 'Research note updated.' : 'Research note saved.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteNote = async (id: string) => {
    if (!user || !confirm('Delete this research note?')) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/research?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setStatus({ kind: 'err', text: data?.error || 'Delete failed' });
        return;
      }
      onNotesChanged(notes.filter((n) => n.id !== id));
      if (editingId === id) resetForm();
      setStatus({ kind: 'ok', text: 'Note deleted.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveGuardrails = async () => {
    if (!user) {
      setStatus({ kind: 'err', text: 'Sign in to save guardrails to your account.' });
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const normalized = normalizeGuardrails({
        ...localGuardrails,
        excludedMarkets: excludedMarketsInput
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean),
      });
      const res = await fetch('/api/guardrails', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guardrails: normalized }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setStatus({ kind: 'err', text: data?.error || `Failed to save guardrails (${res.status})` });
        return;
      }
      onGuardrailsChanged(data.guardrails);
      setStatus({ kind: 'ok', text: 'Pick guardrails saved.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="research-guardrails-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm"
    >
      <div className="w-full max-w-4xl bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400">
              {tab === 'notes' ? <FileText className="w-5 h-5" /> : <Shield className="w-5 h-5" />}
            </div>
            <div>
              <h2 id="research-guardrails-title" className="text-base font-bold text-white">
                Research Notes &amp; Pick Guardrails
              </h2>
              <p className="text-[11px] text-slate-400">
                Plain-text notes validated by verbatim excerpt; never alter Poisson math.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('notes')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                tab === 'notes' ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-300'
              }`}
            >
              Research Notes ({notes.length}/{MAX_NOTES_PER_USER})
            </button>
            <button
              type="button"
              onClick={() => setTab('guardrails')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                tab === 'guardrails' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300'
              }`}
            >
              Guardrails (12 Rules)
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4 text-xs text-slate-200">
          {status && (
            <div
              className={`p-2.5 rounded-xl border flex items-center gap-2 ${
                status.kind === 'ok'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              }`}
            >
              {status.kind === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{status.text}</span>
            </div>
          )}

          {tab === 'notes' ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Left: Editor */}
              <form onSubmit={handleSaveNote} className="space-y-3 bg-slate-950/60 p-4 rounded-xl border border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white flex items-center gap-1.5">
                    <Plus className="w-3.5 h-3.5 text-amber-400" />
                    {editingId ? 'Edit Research Note' : 'Add Research Note'}
                  </span>
                  {editingId && (
                    <button
                      type="button"
                      onClick={resetForm}
                      className="text-[11px] text-slate-400 hover:text-white"
                    >
                      Cancel Edit
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Sport</label>
                    <select
                      value={sport}
                      onChange={(e) => setSport(e.target.value as NoteSport)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
                    >
                      <option value="football">Football</option>
                      <option value="tennis">Tennis</option>
                      <option value="basketball">Basketball</option>
                      <option value="general">General</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Expires On (optional)</label>
                    <input
                      type="date"
                      value={expiresOn}
                      onChange={(e) => setExpiresOn(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Title</label>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Arsenal missing starting CB"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Tags (teams, players, league)
                    </label>
                    <input
                      type="text"
                      value={tagsText}
                      onChange={(e) => setTagsText(e.target.value)}
                      placeholder="Arsenal, Premier League"
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Linked Event ID (optional)
                    </label>
                    <input
                      type="text"
                      value={eventId}
                      onChange={(e) => setEventId(e.target.value)}
                      placeholder="sr:match:..."
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-white font-mono"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] text-slate-400">Note Body (Plain text)</label>
                    <span className="text-[10px] font-mono text-slate-400">
                      {body.length.toLocaleString()} / {MAX_NOTE_BODY_CHARS.toLocaleString()} chars · Total used{' '}
                      {totalChars.toLocaleString()} / {MAX_TOTAL_NOTE_CHARS.toLocaleString()}
                    </span>
                  </div>
                  <textarea
                    rows={6}
                    required
                    maxLength={MAX_NOTE_BODY_CHARS}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder="Paste match observations, injury updates, or transcript summaries..."
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-white"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  {editingId ? 'Update Note' : 'Save Note'}
                </button>
              </form>

              {/* Right: Notes List */}
              <div className="space-y-3">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search notes or tags..."
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-white"
                    />
                  </div>
                  <select
                    value={sportFilter}
                    onChange={(e) => setSportFilter(e.target.value as 'all' | NoteSport)}
                    className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-white"
                  >
                    <option value="all">All sports</option>
                    <option value="football">Football</option>
                    <option value="tennis">Tennis</option>
                    <option value="basketball">Basketball</option>
                    <option value="general">General</option>
                  </select>
                </div>

                <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                  {filteredNotes.length === 0 ? (
                    <div className="p-6 text-center text-slate-500 border border-slate-800 rounded-xl">
                      No research notes match your filter.
                    </div>
                  ) : (
                    filteredNotes.map((n) => (
                      <div
                        key={n.id}
                        className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-bold text-white block truncate">{n.title}</span>
                            <span className="text-[10px] text-amber-300 uppercase font-mono">
                              {n.sport}
                              {n.eventId ? ` · linked: ${n.eventId}` : ''}
                              {n.expiresOn ? ` · expires: ${n.expiresOn}` : ''}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleEditNote(n)}
                              className="p-1 text-slate-400 hover:text-white"
                              title="Edit note"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteNote(n.id)}
                              className="p-1 text-slate-400 hover:text-rose-400"
                              title="Delete note"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <p className="text-slate-300 whitespace-pre-wrap line-clamp-4">{n.body}</p>
                        {n.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {n.tags.map((t, i) => (
                              <span
                                key={`${t}_${i}`}
                                className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px]"
                              >
                                {t}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <label className="flex items-center justify-between p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                  <span>1. Require at least one validated signal</span>
                  <input
                    type="checkbox"
                    checked={localGuardrails.requireSignal}
                    onChange={(e) =>
                      setLocalGuardrails((g) => ({ ...g, requireSignal: e.target.checked }))
                    }
                  />
                </label>

                <label className="flex items-center justify-between p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                  <span>2. Minimum signal strength (1–3)</span>
                  <input
                    type="number"
                    min={1}
                    max={3}
                    value={localGuardrails.minSignalStrength}
                    onChange={(e) =>
                      setLocalGuardrails((g) => ({
                        ...g,
                        minSignalStrength: Math.max(1, Math.min(3, Number(e.target.value) || 1)),
                      }))
                    }
                    className="w-16 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-right font-mono"
                  />
                </label>

                <label className="flex items-center justify-between p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                  <span>3. Exclude picks with a caution signal</span>
                  <input
                    type="checkbox"
                    checked={localGuardrails.excludeCaution}
                    onChange={(e) =>
                      setLocalGuardrails((g) => ({ ...g, excludeCaution: e.target.checked }))
                    }
                  />
                </label>

                <div className="flex items-center justify-between p-3 rounded-xl bg-slate-950/70 border border-slate-800 gap-2">
                  <span>4. Min / Max odds per leg</span>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      step="0.05"
                      placeholder="Min"
                      value={localGuardrails.minOdd ?? ''}
                      onChange={(e) =>
                        setLocalGuardrails((g) => ({
                          ...g,
                          minOdd: e.target.value === '' ? null : Number(e.target.value),
                        }))
                      }
                      className="w-16 bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono"
                    />
                    <input
                      type="number"
                      step="0.05"
                      placeholder="Max"
                      value={localGuardrails.maxOdd ?? ''}
                      onChange={(e) =>
                        setLocalGuardrails((g) => ({
                          ...g,
                          maxOdd: e.target.value === '' ? null : Number(e.target.value),
                        }))
                      }
                      className="w-16 bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono"
                    />
                  </div>
                </div>

                <label className="flex items-center justify-between p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                  <span>5. Maximum legs per league</span>
                  <input
                    type="number"
                    min={1}
                    placeholder="None"
                    value={localGuardrails.maxLegsPerLeague ?? ''}
                    onChange={(e) =>
                      setLocalGuardrails((g) => ({
                        ...g,
                        maxLegsPerLeague: e.target.value === '' ? null : Number(e.target.value),
                      }))
                    }
                    className="w-20 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-right font-mono"
                  />
                </label>

                <label className="flex items-center justify-between p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                  <span>6. Maximum legs per team / player</span>
                  <input
                    type="number"
                    min={1}
                    placeholder="1"
                    value={localGuardrails.maxLegsPerTeam ?? ''}
                    onChange={(e) =>
                      setLocalGuardrails((g) => ({
                        ...g,
                        maxLegsPerTeam: e.target.value === '' ? null : Number(e.target.value),
                      }))
                    }
                    className="w-20 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-right font-mono"
                  />
                </label>

                <label className="flex items-center justify-between p-3 rounded-xl bg-slate-950/70 border border-slate-800 gap-2">
                  <span>7. Excluded markets (comma-separated)</span>
                  <input
                    type="text"
                    placeholder="q4_totals"
                    value={excludedMarketsInput}
                    onChange={(e) => setExcludedMarketsInput(e.target.value)}
                    className="w-40 bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono"
                  />
                </label>

                <label className="flex items-center justify-between p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                  <span>8. Notes freshness (days)</span>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={localGuardrails.notesFreshnessDays}
                    onChange={(e) =>
                      setLocalGuardrails((g) => ({
                        ...g,
                        notesFreshnessDays: Number(e.target.value) || 14,
                      }))
                    }
                    className="w-20 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-right font-mono"
                  />
                </label>

                <label className="flex items-center justify-between p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                  <span>9. Notes linked to the match only</span>
                  <input
                    type="checkbox"
                    checked={localGuardrails.linkedNotesOnly}
                    onChange={(e) =>
                      setLocalGuardrails((g) => ({ ...g, linkedNotesOnly: e.target.checked }))
                    }
                  />
                </label>

                <label className="flex items-center justify-between p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                  <span>10. Max bookmaker margin (e.g. 0.12)</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max="1"
                    placeholder="None"
                    value={localGuardrails.maxBookmakerMargin ?? ''}
                    onChange={(e) =>
                      setLocalGuardrails((g) => ({
                        ...g,
                        maxBookmakerMargin: e.target.value === '' ? null : Number(e.target.value),
                      }))
                    }
                    className="w-20 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-right font-mono"
                  />
                </label>

                <label className="flex items-center justify-between p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                  <span>11. Kickoff window (hours)</span>
                  <input
                    type="number"
                    min={1}
                    placeholder="48"
                    value={localGuardrails.kickoffWindowHours ?? ''}
                    onChange={(e) =>
                      setLocalGuardrails((g) => ({
                        ...g,
                        kickoffWindowHours: e.target.value === '' ? null : Number(e.target.value),
                      }))
                    }
                    className="w-20 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-right font-mono"
                  />
                </label>

                <label className="flex items-center justify-between p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                  <span>12. Require a model figure (football)</span>
                  <input
                    type="checkbox"
                    checked={localGuardrails.requireFootballModel}
                    onChange={(e) =>
                      setLocalGuardrails((g) => ({ ...g, requireFootballModel: e.target.checked }))
                    }
                  />
                </label>
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setLocalGuardrails({ ...DEFAULT_GUARDRAILS });
                    setExcludedMarketsInput('');
                  }}
                  className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold"
                >
                  Reset to Defaults
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSaveGuardrails}
                  className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold flex items-center gap-1.5 disabled:opacity-50"
                >
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  Save Guardrails
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
