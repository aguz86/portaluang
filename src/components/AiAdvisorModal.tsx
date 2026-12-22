import React, { useState, useRef, useEffect, useId } from 'react';
import { Account, BudgetCategory, Transaction } from '../types';
import { Sparkles, X, Send, Bot, FileText, Flame, AlertCircle } from 'lucide-react';
import { useGlobalSettings } from '../hooks/useGlobalSettings';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { safeParseJson } from '../utils/safeFetch';
import { getCurrentAuthIdentity, userAuthHeaders } from '../utils/auth';


const cleanText=(v:unknown,cap=120):string=>typeof v==='string'?Array.from(v.normalize('NFKC').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,'')).slice(0,cap).join('').trim():'';
const cleanNum=(v:unknown):number=>{if(typeof v==='number')return Number.isFinite(v)?v:0;if(typeof v!=='string')return 0;const t=v.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g,'').trim().replace(/^(rp|idr)\s*/i,'').replace(/,00$/,'');if(!/^-?\d{1,3}(\.\d{3})+$/.test(t)&&!/^-?\d+(\.\d+)?$/.test(t))return 0;const n=Number(t.replace(/\.(?=\d{3}(\D|$))/g,''));return Number.isFinite(n)?n:0;};
const cleanRows=(v:unknown,cap:number):any[]=>Array.isArray(v)?v.filter((x:any)=>x&&typeof x==='object'&&!Array.isArray(x)).slice(0,cap):[];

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
  const aiName = cleanText((settings as any)?.aiName,60) || 'Portal Uang Advisor';
  const aiRoleTitle = cleanText((settings as any)?.aiRoleTitle,60) || 'AI Wealth Strategist';
  const uid=useId().replace(/:/g,'');
  const busyRef=useRef(false);
  const abortRef=useRef<AbortController|null>(null);
  const seqRef=useRef(0);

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
      setErrorMsg(null);
      document.querySelector<HTMLElement>(`[data-ai-mode="${targetMode}"]`)?.focus();
    }
  };
  const [userPrompt, setUserPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [aiResult, setAiResult] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(()=>{if(!isOpen)return;const h=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!e.repeat&&!(e as any).isComposing)handleClose();};window.addEventListener('keydown',h);return()=>window.removeEventListener('keydown',h);});
  useEffect(()=>()=>{abortRef.current?.abort();},[]);
  const handleClose=()=>{seqRef.current++;abortRef.current?.abort();busyRef.current=false;setLoading(false);onClose();};
  if (!isOpen) return null;

  const handleRunAiAnalysis = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if(busyRef.current)return;
    const prompt=userPrompt.trim().slice(0,8000);
    if((mode==='custom'||mode==='parse_statement')&&!prompt){setErrorMsg(mode==='custom'?'Tulis dulu pertanyaanmu, baru jalankan analisis.':'Tempel dulu teks mutasi atau struknya, baru jalankan analisis.');return;}
    busyRef.current=true;
    const seq=++seqRef.current;
    const ctrl=new AbortController();abortRef.current=ctrl;
    const timer=setTimeout(()=>ctrl.abort(),90000);
    setLoading(true);setErrorMsg(null);setAiResult(null);
    const payload={
      accounts:cleanRows(accounts,50).map((a:any)=>({name:cleanText(a.name,80),category:cleanText(a.category,40),type:cleanText(a.type,40),balance:cleanNum(a.balance)})),
      budgetCategories:cleanRows(budgetCategories,50).map((c:any)=>({name:cleanText(c.name,80),group:cleanText(c.group,40),planned:cleanNum(c.plannedAmount??c.planned),spent:cleanNum(c.spentAmount??c.spent)})),
      unassignedCash:cleanNum(unassignedCash),
      recentTransactions:cleanRows(transactions,15).map((t:any)=>({date:cleanText(t.date,30),description:cleanText(t.description??t.title,160),category:cleanText(t.category,60),type:cleanText(t.type,20),amount:cleanNum(t.amount)})),
    };
    // Payload keuangan hanya atas nama identitas sesi yang sedang
    // masuk; user_id mentah lama bisa basi/bertabrakan akun lain.
    const identity = getCurrentAuthIdentity();
    if (!identity.key) {
      clearTimeout(timer); busyRef.current = false; setLoading(false);
      setErrorMsg('Masuk dulu sebelum memakai penasihat AI.');
      return;
    }
    try{
      const res=await fetch('/api/ai-insights',{method:'POST',headers:{'Content-Type':'application/json',...userAuthHeaders()},signal:ctrl.signal,body:JSON.stringify({mode,payload,userPrompt:prompt,userId:identity.email})});
      const data:any=await safeParseJson(res).catch(()=>null);
      if(seq!==seqRef.current)return;
      if(res.status===429){setErrorMsg(cleanText(data?.error,300)||'Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.');}
      else if(!res.ok||!data||data.success!==true){setErrorMsg(cleanText(data?.error,300)||'Analisis belum berhasil. Coba lagi sebentar lagi.');}
      else if(typeof data.response!=='string'||!data.response.trim()){setErrorMsg('Jawaban asisten kosong. Coba jalankan lagi.');}
      else setAiResult(data.response.slice(0,20000));
    }catch(err:any){
      if(seq!==seqRef.current)return;
      setErrorMsg(err?.name==='AbortError'?'Analisis terlalu lama dan dihentikan. Coba lagi.':'Koneksi ke server gagal. Periksa internet lalu coba lagi.');
    }finally{clearTimeout(timer);if(seq===seqRef.current){busyRef.current=false;setLoading(false);}}
  };

  return (
    <div onClick={(e)=>{if(e.target===e.currentTarget)handleClose();}} className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto animate-fadeIn">
      <div role="dialog" aria-modal="true" aria-labelledby={`${uid}-ai-title`} className="bg-white border border-slate-200 rounded-3xl w-full max-w-2xl overflow-hidden shadow-2xl max-h-[100dvh] flex flex-col">
        {/* Header */}
        <div className="bg-slate-50/80 border-b border-slate-100 p-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-blue-50 text-[#2563EB] rounded-2xl">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 id={`${uid}-ai-title`} className="font-bold text-slate-900 text-base break-words">
                {aiName} · {aiRoleTitle}
              </h3>
              <p className="text-xs text-slate-500">Asisten Analisis Keuangan Pribadi</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Tutup"
            className="w-11 h-11 shrink-0 text-slate-500 hover:text-slate-700 hover:bg-slate-200 bg-slate-100 rounded-xl transition-colors flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 sm:p-6 space-y-4 max-h-[75dvh] overflow-y-auto custom-scrollbar">
          {/* Mode Selector */}
          <div role="radiogroup" aria-label="Pilihan analisis AI" className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <button
              type="button"
              onClick={() => {setMode('budget_audit');setErrorMsg(null);}}
              onKeyDown={(e) => handleModeKeyDown(e, 'budget_audit')}
              role="radio"
              aria-checked={mode === 'budget_audit'}
              tabIndex={mode === 'budget_audit' ? 0 : -1}
              data-ai-mode="budget_audit"
              className={`p-3 min-h-[44px] rounded-2xl border text-xs font-semibold flex flex-col items-center gap-1.5 transition-all ${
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
              onClick={() => {setMode('debt_strategy');setErrorMsg(null);}}
              onKeyDown={(e) => handleModeKeyDown(e, 'debt_strategy')}
              role="radio"
              aria-checked={mode === 'debt_strategy'}
              tabIndex={mode === 'debt_strategy' ? 0 : -1}
              data-ai-mode="debt_strategy"
              className={`p-3 min-h-[44px] rounded-2xl border text-xs font-semibold flex flex-col items-center gap-1.5 transition-all ${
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
              onClick={() => {setMode('parse_statement');setErrorMsg(null);}}
              onKeyDown={(e) => handleModeKeyDown(e, 'parse_statement')}
              role="radio"
              aria-checked={mode === 'parse_statement'}
              tabIndex={mode === 'parse_statement' ? 0 : -1}
              data-ai-mode="parse_statement"
              className={`p-3 min-h-[44px] rounded-2xl border text-xs font-semibold flex flex-col items-center gap-1.5 transition-all ${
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
              onClick={() => {setMode('custom');setErrorMsg(null);}}
              onKeyDown={(e) => handleModeKeyDown(e, 'custom')}
              role="radio"
              aria-checked={mode === 'custom'}
              tabIndex={mode === 'custom' ? 0 : -1}
              data-ai-mode="custom"
              className={`p-3 min-h-[44px] rounded-2xl border text-xs font-semibold flex flex-col items-center gap-1.5 transition-all ${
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
              <label htmlFor={`${uid}-ai-prompt`} className="text-xs font-semibold text-slate-600 block mb-1.5">
                {mode === 'parse_statement'
                  ? 'Tempelkan teks mutasi bank atau struk belanja:'
                  : `Tanyakan masalah keuangan kamu kepada ${aiName}:`}
              </label>
              <textarea id={`${uid}-ai-prompt`} maxLength={8000}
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
            className="w-full py-3 min-h-[44px] rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold flex items-center justify-center gap-2 transition-all disabled:opacity-50 shadow-md shadow-blue-600/20"
          >
            {loading ? (
              <>
                <Sparkles className="w-4 h-4 animate-spin" />
                <span role="status">Menganalisis...</span>
              </>
            ) : (
              <>
                <Send className="w-4 h-4" />
                <span>Jalankan Analisis</span>
              </>
            )}
          </button>

          {errorMsg && (
            <div role="alert" className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {aiResult && (
            <div aria-live="polite" className="bg-slate-50 border border-slate-200/80 rounded-2xl p-5 space-y-2 break-words">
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
