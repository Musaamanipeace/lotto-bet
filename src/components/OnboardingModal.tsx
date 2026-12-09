'use client';

import React, { useState } from 'react';
import { saveByokKeys } from '@/lib/byokStorage';
import {
  Sparkles,
  Key,
  Shield,
  ArrowRight,
  Dices,
} from 'lucide-react';

interface OnboardingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenSettings: () => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  isOpen,
  onClose,
  onOpenSettings,
}) => {
  const [dismissedMsg, setDismissedMsg] = useState(false);

  if (!isOpen) return null;

  const handleOpenVault = () => {
    saveByokKeys({ hasSkippedOnboarding: true });
    onClose();
    onOpenSettings();
  };

  const handleSkip = () => {
    saveByokKeys({ hasSkippedOnboarding: true });
    setDismissedMsg(true);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200"
    >
      <div className="relative w-full max-w-lg bg-slate-900 border border-emerald-500/30 rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        <div className="h-2 bg-gradient-to-r from-emerald-500 via-teal-400 to-indigo-500" />

        <div className="p-6 sm:p-8 space-y-5">
          <div className="text-center space-y-2">
            <div className="inline-flex p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 mb-1">
              <Sparkles className="w-7 h-7" />
            </div>
            <h2 id="onboarding-modal-title" className="text-xl font-black text-white tracking-tight">
              Encrypted Browser AI Vault
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Your AI key is encrypted with your passphrase in your browser before being stored and is only unlocked in browser memory.
            </p>
          </div>

          <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800 text-[11px] text-slate-300 flex items-start gap-2.5">
            <Shield className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>
              Use a provider key with a spending limit. Gemini is the recommended default for direct browser calls.
            </span>
          </div>

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={handleOpenVault}
              className="w-full py-3 px-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black rounded-xl text-sm transition-all flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20"
            >
              <Key className="w-4 h-4" />
              <span>Open Settings & Configure AI Vault</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleSkip}
              disabled={dismissedMsg}
              className="w-full text-xs text-slate-400 hover:text-slate-200 py-2 px-3 rounded-lg hover:bg-slate-800/60 transition-colors flex items-center justify-center gap-1.5"
            >
              <Dices className="w-3.5 h-3.5 text-amber-400" />
              <span>Skip For Now (Use filters & strategies without AI chat)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
