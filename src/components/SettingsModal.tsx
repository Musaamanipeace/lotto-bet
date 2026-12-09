'use client';

import React, { useState, useEffect } from 'react';
import { ByokKeys, VaultAIProvider } from '@/types';
import {
  getByokKeys,
  saveByokKeys,
  hasSportsDataKeys,
} from '@/lib/byokStorage';
import {
  EncryptedKeyBlob,
  MIN_PASSPHRASE_LENGTH,
  encryptKeyBlob,
  getVaultUnlockedProviders,
  isVaultUnlocked,
  lockVault,
  setUnlockedKeyInMemory,
  unlockVault,
  getUnlockedKey,
} from '@/lib/key-vault';
import {
  VAULT_PROVIDER_META,
  testProviderConnection,
} from '@/lib/llm/providers';
import {
  X,
  Key,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Eye,
  EyeOff,
  Cpu,
  Database,
  Trash2,
  Lock,
  Unlock,
  AlertTriangle,
  Wifi,
  Loader2,
} from 'lucide-react';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialProvider?: VaultAIProvider;
  user?: { id?: string; username: string } | null;
  onVaultStatusChanged?: () => void;
}

const PROVIDERS: VaultAIProvider[] = ['gemini', 'openrouter', 'mistral', 'anthropic'];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  initialProvider,
  user,
  onVaultStatusChanged,
}) => {
  const [keys, setKeys] = useState<ByokKeys>(getByokKeys());
  const [activeTab, setActiveTab] = useState<'ai' | 'sports'>('ai');

  const [selectedProvider, setSelectedProvider] = useState<VaultAIProvider>('gemini');
  const [selectedModel, setSelectedModel] = useState<string>(VAULT_PROVIDER_META.gemini.defaultModel);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [showSportsKeys, setShowSportsKeys] = useState<Record<string, boolean>>({});

  const [blobsByProvider, setBlobsByProvider] = useState<Partial<Record<VaultAIProvider, EncryptedKeyBlob>>>({});
  const [hasLegacyServerKey, setHasLegacyServerKey] = useState(false);
  const [unlockedSet, setUnlockedSet] = useState<VaultAIProvider[]>([]);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err' | 'info'; text: string } | null>(null);

  const hasLegacyLocalKey = Boolean(
    keys.geminiKey?.trim() || keys.openrouterKey?.trim() || keys.mistralKey?.trim()
  );

  const refreshVaultFromServer = async () => {
    setUnlockedSet(getVaultUnlockedProviders());
    if (!user) {
      setBlobsByProvider({});
      setHasLegacyServerKey(false);
      return;
    }
    try {
      const res = await fetch('/api/keys/blob');
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        const map: Partial<Record<VaultAIProvider, EncryptedKeyBlob>> = {};
        for (const b of data.blobs || []) {
          map[b.provider as VaultAIProvider] = b;
        }
        setBlobsByProvider(map);
        setHasLegacyServerKey(Boolean(data.hasLegacyServerKey));
      }
    } catch {
      // ignore fetch issue
    }
  };

  useEffect(() => {
    if (isOpen) {
      const current = getByokKeys();
      setKeys(current);
      const prov: VaultAIProvider = initialProvider || 'gemini';
      setSelectedProvider(prov);
      setSelectedModel(VAULT_PROVIDER_META[prov].defaultModel);
      setStatusMsg(null);
      setApiKeyInput('');
      setPassphrase('');
      refreshVaultFromServer();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialProvider, user]);

  if (!isOpen) return null;

  const handleProviderSelect = (prov: VaultAIProvider) => {
    setSelectedProvider(prov);
    setSelectedModel(VAULT_PROVIDER_META[prov].defaultModel);
    setStatusMsg(null);
  };

  const handlePrefillLegacyLocalKey = () => {
    const legacy =
      selectedProvider === 'gemini'
        ? keys.geminiKey
        : selectedProvider === 'openrouter'
        ? keys.openrouterKey
        : selectedProvider === 'mistral'
        ? keys.mistralKey
        : '';
    const candidate = legacy?.trim() || keys.geminiKey?.trim() || keys.openrouterKey?.trim() || keys.mistralKey?.trim() || '';
    if (candidate) {
      setApiKeyInput(candidate);
      setStatusMsg({
        kind: 'info',
        text: 'Prefilled key from legacy storage. Choose a passphrase (12+ chars) and click Save & Encrypt.',
      });
    }
  };

  const handleSaveEncrypted = async () => {
    if (!user) {
      setStatusMsg({ kind: 'err', text: 'Sign in first to store your encrypted AI key blob.' });
      return;
    }
    if (passphrase.length < MIN_PASSPHRASE_LENGTH) {
      setStatusMsg({
        kind: 'err',
        text: `Passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters.`,
      });
      return;
    }
    if (!apiKeyInput.trim()) {
      setStatusMsg({ kind: 'err', text: 'Paste an API key first.' });
      return;
    }

    setBusy(true);
    setStatusMsg(null);
    try {
      const blob = await encryptKeyBlob(selectedProvider, apiKeyInput.trim(), passphrase);
      const res = await fetch('/api/keys/blob', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(blob),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setStatusMsg({ kind: 'err', text: data?.error || `Failed to save (${res.status})` });
        return;
      }

      // Unlock in memory immediately; never store plain key or passphrase in storage
      setUnlockedKeyInMemory(selectedProvider, apiKeyInput.trim());
      if (selectedProvider !== 'anthropic') {
        saveByokKeys({ aiProvider: selectedProvider, hasSkippedOnboarding: true });
      }
      setApiKeyInput('');
      setPassphrase('');
      await refreshVaultFromServer();
      onVaultStatusChanged?.();
      setStatusMsg({
        kind: 'ok',
        text: `Encrypted ${VAULT_PROVIDER_META[selectedProvider].name} key saved and unlocked in browser memory.`,
      });
    } catch (err) {
      setStatusMsg({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Encryption failed',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleUnlock = async () => {
    const blob = blobsByProvider[selectedProvider];
    if (!blob) {
      setStatusMsg({
        kind: 'err',
        text: `No encrypted key saved yet for ${VAULT_PROVIDER_META[selectedProvider].name}.`,
      });
      return;
    }
    if (!passphrase) {
      setStatusMsg({ kind: 'err', text: 'Enter your passphrase to unlock.' });
      return;
    }

    setBusy(true);
    setStatusMsg(null);
    try {
      await unlockVault(blob, passphrase);
      setPassphrase('');
      setUnlockedSet(getVaultUnlockedProviders());
      onVaultStatusChanged?.();
      setStatusMsg({
        kind: 'ok',
        text: `Unlocked ${VAULT_PROVIDER_META[selectedProvider].name} in browser memory (locks after 30 min idle or sign-out).`,
      });
    } catch (err) {
      setStatusMsg({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not unlock vault.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleLock = () => {
    lockVault(selectedProvider);
    setUnlockedSet(getVaultUnlockedProviders());
    onVaultStatusChanged?.();
    setStatusMsg({ kind: 'info', text: `${VAULT_PROVIDER_META[selectedProvider].name} locked in memory.` });
  };

  const handleDeleteBlob = async () => {
    if (!user) return;
    if (!confirm(`Delete encrypted ${VAULT_PROVIDER_META[selectedProvider].name} key from your account?`)) {
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/keys/blob?provider=${encodeURIComponent(selectedProvider)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setStatusMsg({ kind: 'err', text: data?.error || 'Delete failed' });
        return;
      }
      lockVault(selectedProvider);
      await refreshVaultFromServer();
      onVaultStatusChanged?.();
      setStatusMsg({
        kind: 'ok',
        text: `Deleted ${VAULT_PROVIDER_META[selectedProvider].name} key blob.`,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTestConnection = async () => {
    const keyToTest = getUnlockedKey(selectedProvider) || apiKeyInput.trim();
    if (!keyToTest) {
      setStatusMsg({
        kind: 'err',
        text: 'Unlock your saved key or paste a key above before testing.',
      });
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await testProviderConnection(selectedProvider, keyToTest, selectedModel);
      setStatusMsg({ kind: res.ok ? 'ok' : 'err', text: res.message });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSportsKeys = () => {
    saveByokKeys({
      ...keys,
      hasSkippedOnboarding: true,
    });
    setStatusMsg({ kind: 'ok', text: 'Sports data preferences updated.' });
  };

  const currentProviderUnlocked = isVaultUnlocked(selectedProvider) || unlockedSet.includes(selectedProvider);
  const currentBlobExists = Boolean(blobsByProvider[selectedProvider]);
  const sportsValid = hasSportsDataKeys(keys);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200"
    >
      <div className="relative w-full max-w-2xl bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-5 bg-gradient-to-r from-slate-900 via-slate-800 to-emerald-950/40 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
              <Key className="w-5 h-5" />
            </div>
            <div>
              <h2 id="settings-modal-title" className="text-lg font-bold text-white flex items-center gap-2">
                AI Key Vault & Settings
                <span className="text-[10px] font-semibold uppercase tracking-wider bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 px-2 py-0.5 rounded-full">
                  Encrypted Browser Vault
                </span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Server stores only AES-GCM encrypted blobs. Plain keys stay only in browser memory.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Status Bar & Tabs */}
        <div className="bg-slate-950/60 px-6 py-3 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-1.5">
              <span
                className={`w-2 h-2 rounded-full ${
                  currentProviderUnlocked ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                }`}
              />
              <span className="text-slate-300 font-medium">Vault:</span>
              <span className={currentProviderUnlocked ? 'text-emerald-400 font-bold' : 'text-amber-400'}>
                {currentProviderUnlocked
                  ? `${VAULT_PROVIDER_META[selectedProvider].name} Unlocked`
                  : currentBlobExists
                  ? 'Locked'
                  : 'Not Set'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${sportsValid ? 'bg-emerald-400' : 'bg-slate-500'}`} />
              <span className="text-slate-300 font-medium">Sports Data:</span>
              <span className={sportsValid ? 'text-emerald-400 font-bold' : 'text-slate-400'}>
                {sportsValid ? 'Custom Feed Active' : 'Default Feed'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('ai')}
              className={`px-3 py-1 rounded-lg font-medium transition-colors ${
                activeTab === 'ai'
                  ? 'bg-emerald-500 text-slate-950 font-bold shadow'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
              }`}
            >
              <Cpu className="w-3.5 h-3.5 inline mr-1" /> AI Key
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('sports')}
              className={`px-3 py-1 rounded-lg font-medium transition-colors ${
                activeTab === 'sports'
                  ? 'bg-emerald-500 text-slate-950 font-bold shadow'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
              }`}
            >
              <Database className="w-3.5 h-3.5 inline mr-1" /> Sports Data Keys
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1 text-slate-300 text-sm">
          {activeTab === 'ai' ? (
            <div className="space-y-5">
              {/* Legacy migration banner */}
              {(hasLegacyLocalKey || hasLegacyServerKey) && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>Move your key to the new vault</span>
                  </div>
                  {hasLegacyLocalKey && (
                    <button
                      type="button"
                      onClick={handlePrefillLegacyLocalKey}
                      className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-semibold"
                    >
                      Load into vault form
                    </button>
                  )}
                </div>
              )}

              {/* Spending-limit & browser-session warning */}
              <div className="p-3 rounded-xl bg-amber-950/30 border border-amber-500/30 text-amber-200 text-xs flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Your key is used in this browser. Use a key with a spending limit. Anyone using this browser session while it is unlocked can use your key.
                </span>
              </div>

              {/* Provider cards */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                  Provider
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {PROVIDERS.map((prov) => {
                    const info = VAULT_PROVIDER_META[prov];
                    const selected = selectedProvider === prov;
                    const saved = Boolean(blobsByProvider[prov]);
                    const unlocked = isVaultUnlocked(prov) || unlockedSet.includes(prov);
                    return (
                      <button
                        key={prov}
                        type="button"
                        onClick={() => handleProviderSelect(prov)}
                        className={`p-3 rounded-xl border text-left transition-all ${
                          selected
                            ? 'bg-emerald-950/30 border-emerald-500 ring-1 ring-emerald-500/50'
                            : 'bg-slate-800/40 border-slate-700 hover:border-slate-600'
                        }`}
                      >
                        <div className="font-bold text-xs text-white truncate">{info.name}</div>
                        <div className="text-[10px] text-slate-400 mt-0.5 truncate">{info.tag}</div>
                        <div className="mt-2 text-[10px] font-semibold">
                          {unlocked ? (
                            <span className="text-emerald-400">Unlocked</span>
                          ) : saved ? (
                            <span className="text-amber-300">Saved (Locked)</span>
                          ) : (
                            <span className="text-slate-500">Empty</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Model & Inputs */}
              <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white text-xs">
                    {VAULT_PROVIDER_META[selectedProvider].name} Vault Controls
                  </span>
                  <a
                    href={VAULT_PROVIDER_META[selectedProvider].getUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-emerald-400 hover:text-emerald-300 flex items-center gap-1 underline"
                  >
                    Get Key <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Model (for Test / Calls)
                  </label>
                  <select
                    value={selectedModel}
                    onChange={(e) => setSelectedModel(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                  >
                    {VAULT_PROVIDER_META[selectedProvider].models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} ({m.id})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    API Key (needed only when saving a new encrypted blob)
                  </label>
                  <div className="relative">
                    <input
                      type={showApiKey ? 'text' : 'password'}
                      value={apiKeyInput}
                      onChange={(e) => setApiKeyInput(e.target.value)}
                      placeholder={`Paste ${VAULT_PROVIDER_META[selectedProvider].name} API key...`}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white placeholder-slate-500 font-mono pr-10 focus:outline-none focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowApiKey(!showApiKey)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                    >
                      {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Vault Passphrase (minimum {MIN_PASSPHRASE_LENGTH} characters)
                  </label>
                  <div className="relative">
                    <input
                      type={showPassphrase ? 'text' : 'password'}
                      value={passphrase}
                      onChange={(e) => setPassphrase(e.target.value)}
                      placeholder="12+ character passphrase to encrypt/unlock"
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white placeholder-slate-500 font-mono pr-10 focus:outline-none focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassphrase(!showPassphrase)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                    >
                      {showPassphrase ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSaveEncrypted}
                    className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                    Save
                  </button>

                  {currentBlobExists && !currentProviderUnlocked && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleUnlock}
                      className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Unlock className="w-3.5 h-3.5" />
                      Unlock
                    </button>
                  )}

                  {currentProviderUnlocked && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleLock}
                      className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs flex items-center gap-1.5 border border-slate-700"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      Lock
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleTestConnection}
                    className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 font-semibold text-xs flex items-center gap-1.5 border border-slate-700"
                  >
                    <Wifi className="w-3.5 h-3.5" />
                    Test connection
                  </button>

                  {currentBlobExists && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleDeleteBlob}
                      className="px-3.5 py-2 rounded-lg text-rose-400 hover:bg-rose-500/10 font-semibold text-xs flex items-center gap-1.5 ml-auto"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white text-xs">THESPORTSDB_API_KEY</span>
                  <span className="text-[11px] text-slate-400">H2H & team form</span>
                </div>
                <div className="relative">
                  <input
                    type={showSportsKeys.thesportsdb ? 'text' : 'password'}
                    value={keys.theSportsDbKey}
                    onChange={(e) => setKeys((p) => ({ ...p, theSportsDbKey: e.target.value }))}
                    placeholder="Enter key (empty uses public test key '3')"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white font-mono pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSportsKeys((s) => ({ ...s, thesportsdb: !s.thesportsdb }))}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                  >
                    {showSportsKeys.thesportsdb ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white text-xs">API_FOOTBALL_KEY</span>
                  <span className="text-[11px] text-slate-400">Squad injuries & stats</span>
                </div>
                <div className="relative">
                  <input
                    type={showSportsKeys.apifootball ? 'text' : 'password'}
                    value={keys.apiFootballKey}
                    onChange={(e) => setKeys((p) => ({ ...p, apiFootballKey: e.target.value }))}
                    placeholder="Paste API-Football key..."
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white font-mono pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSportsKeys((s) => ({ ...s, apifootball: !s.apifootball }))}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                  >
                    {showSportsKeys.apifootball ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={handleSaveSportsKeys}
                className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs"
              >
                Save Sports Keys
              </button>
            </div>
          )}

          {statusMsg && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                statusMsg.kind === 'ok'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : statusMsg.kind === 'err'
                  ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                  : 'bg-slate-800 border-slate-700 text-slate-200'
              }`}
            >
              {statusMsg.kind === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{statusMsg.text}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-950 border-t border-slate-800 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-300 hover:text-white rounded-lg bg-slate-800 hover:bg-slate-700 transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
