import React, { useState } from 'react';
import { Account, BudgetCategory, Transaction } from '../types';
import { Sparkles, X, Send, Bot, FileText, Flame, AlertCircle } from 'lucide-react';
import { useGlobalSettings } from '../hooks/useGlobalSettings';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { safeParseJson } from '../utils/safeFetch';
import { getCurrentAuthIdentity, userAuthHeaders } from '../utils/auth';

interface AiAdvisorModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: Account[];
  budgetCategories: BudgetCategory[];
  transactions: Transaction[];
  unassignedCash: number;
  onAddParsedTransactions?: (txs: Omit<Transaction, 'id'>[]) => void;
}

export const AiAdvisorModal: React.FC<AiAdvisorModalProps> = ({
  isOpen,
  onClose,
  accounts,
  budgetCategories,
  transactions,
  unassignedCash,
}) => {
  const { settings } = useGlobalSettings();
  const aiName = settings.aiName || 'Portal Uang Advisor';
  const aiRoleTitle = settings.aiRoleTitle || 'AI Wealth Strategist';

  const aiModes = ['budget_audit', 'debt_strategy', 'parse_statement', 'custom'] as const;
  type AiMode = (typeof aiModes)[number];
  const [mode, setMode] = useState<AiMode>('budget_audit');

  const handleModeKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentMode: AiMode) => {
    const currentIndex = aiModes.indexOf(currentMode);
    const last = aiModes.length - 1;
    const targetIndex = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? Math.min(last, currentIndex + 1)
      : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? Math.max(0, currentIndex - 1)
      : e.key === 'Home' ? 0
      : e.key === 'End' ? last : -1;
    if (targetIndex >= 0 && targetIndex !== currentIndex) {
      e.preventDefault();
      const targetMode = aiModes[targetIndex];
      setMode(targetMode);
      document.querySelector<HTMLElement>(`[data-ai-mode="${targetMode}"]`)?.focus();
    }
  };
  const [userPrompt, setUserPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [aiResult, setAiResult] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleRunAiAnalysis = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    setAiResult(null);

    const payload = {
      accounts,
      budgetCategories,
      unassignedCash,
      recentTransactions: transactions.slice(0, 15),
    };

    try {
      // Payload keuangan hanya atas nama identitas sesi yang sedang
      // masuk; user_id mentah lama bisa basi/bertabrakan akun lain.
      const identity = getCurrentAuthIdentity();
      if (!identity.key) {
        setErrorMsg('Masuk dulu sebelum memakai penasihat AI.');
        return;
      }
      const res = await fetch('/api/ai-insights', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...userAuthHeaders() },
        body: JSON.stringify({
          mode,
          payload,
          userPrompt,
          userId: identity.email,
        }),
      });

      const data = await safeParseJson(res);

      if (res.status === 429 || !data.success) {
        setErrorMsg(data.error || 'Failed to fetch AI insights.');
      } else {
        setAiResult(data.response);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Server error generating AI insights.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto animate-fadeIn">
      <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-2xl overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="bg-slate-50/80 border-b border-slate-100 p-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-blue-50 text-[#2563EB] rounded-2xl">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-base">
                {aiName} · {aiRoleTitle}
              </h3>
              <p className="text-xs text-slate-500">Asisten Analisis Keuangan Pribadi</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="w-11 h-11 shrink-0 text-slate-500 hover:text-slate-700 hover:bg-slate-200 bg-slate-100 rounded-xl transition-colors flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 sm:p-6 space-y-4 max-h-[75vh] overflow-y-auto custom-scrollbar">
          {/* Mode Selector */}
          <div role="radiogroup" aria-label="Pilihan analisis AI" className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <button
              type="button"
              onClick={() => setMode('budget_audit')}
              onKeyDown={(e) => handleModeKeyDown(e, 'budget_audit')}
              role="radio"
              aria-checked={mode === 'budget_audit'}
              tabIndex={mode === 'budget_audit' ? 0 : -1}
              data-ai-mode="budget_audit"
              className={`p-3 rounded-2xl border text-xs font-semibold flex flex-col items-center gap-1.5 transition-all ${
                mode === 'budget_audit'
                  ? 'bg-blue-50 border-[#2563EB] text-[#2563EB]'
                  : 'bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900'
              }`}
            >
              <Bot className="w-4 h-4" />
              <span>Audit Anggaran</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('debt_strategy')}
              onKeyDown={(e) => handleModeKeyDown(e, 'debt_strategy')}
              role="radio"
              aria-checked={mode === 'debt_strategy'}
              tabIndex={mode === 'debt_strategy' ? 0 : -1}
              data-ai-mode="debt_strategy"
              className={`p-3 rounded-2xl border text-xs font-semibold flex flex-col items-center gap-1.5 transition-all ${
                mode === 'debt_strategy'
                  ? 'bg-blue-50 border-[#2563EB] text-[#2563EB]'
                  : 'bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900'
              }`}
            >
              <Flame className="w-4 h-4" />
              <span>Strategi Utang</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('parse_statement')}
              onKeyDown={(e) => handleModeKeyDown(e, 'parse_statement')}
              role="radio"
              aria-checked={mode === 'parse_statement'}
              tabIndex={mode === 'parse_statement' ? 0 : -1}
              data-ai-mode="parse_statement"
              className={`p-3 rounded-2xl border text-xs font-semibold flex flex-col items-center gap-1.5 transition-all ${
                mode === 'parse_statement'
                  ? 'bg-blue-50 border-[#2563EB] text-[#2563EB]'
                  : 'bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="w-4 h-4" />
              <span>Ekstrak Struk</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('custom')}
              onKeyDown={(e) => handleModeKeyDown(e, 'custom')}
              role="radio"
              aria-checked={mode === 'custom'}
              tabIndex={mode === 'custom' ? 0 : -1}
              data-ai-mode="custom"
              className={`p-3 rounded-2xl border text-xs font-semibold flex flex-col items-center gap-1.5 transition-all ${
                mode === 'custom'
                  ? 'bg-blue-50 border-[#2563EB] text-[#2563EB]'
                  : 'bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              <span>Konsultasi Bebas</span>
            </button>
          </div>

          {(mode === 'parse_statement' || mode === 'custom') && (
            <div>
              <label htmlFor="aiadvisormodal-field-1" className="text-xs font-semibold text-slate-600 block mb-1.5">
                {mode === 'parse_statement'
                  ? 'Tempelkan teks mutasi bank atau struk belanja:'
                  : `Tanyakan masalah keuangan kamu kepada ${aiName}:`}
              </label>
              <textarea id="aiadvisormodal-field-1"
                value={userPrompt}
                onChange={(e) => setUserPrompt(e.target.value)}
                placeholder={
                  mode === 'parse_statement'
                    ? 'Misal: 2026-07-24 Indomaret Rp 42.100\n2026-07-25 Beli Bensin Rp 35.000'
                    : 'Misal: Berapa idealnya dana darurat untuk saya dengan gaji 5 juta?'
                }
                rows={3}
                className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-3.5 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB] font-mono"
              />
            </div>
          )}

          <button
            type="button"
            onClick={() => handleRunAiAnalysis()}
            disabled={loading}
            className="w-full py-3 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold flex items-center justify-center gap-2 transition-all disabled:opacity-50 shadow-md shadow-blue-600/20"
          >
            {loading ? (
              <>
                <Sparkles className="w-4 h-4 animate-spin" />
                <span>Menganalisis...</span>
              </>
            ) : (
              <>
                <Send className="w-4 h-4" />
                <span>Jalankan Analisis</span>
              </>
            )}
          </button>

          {errorMsg && (
            <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {aiResult && (
            <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-5 space-y-2">
              <span className="text-[10px] uppercase font-bold text-[#2563EB] block tracking-wider">
                AI Strategic Feedback
              </span>
              <div className="text-sm text-slate-800 leading-relaxed prose prose-slate prose-blue max-w-none prose-p:leading-relaxed">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{aiResult}</ReactMarkdown>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
