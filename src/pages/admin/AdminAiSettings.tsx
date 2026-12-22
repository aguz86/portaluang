import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Bot, Sparkles, Save, CheckCircle2, AlertCircle, RefreshCw, MessageSquare, ShieldCheck, Zap } from 'lucide-react';
import { useGlobalSettings } from '../../hooks/useGlobalSettings';
import { AdminRealtimeBadge, useAdminRealtime } from './AdminRealtime';

const token = () => { try { return localStorage.getItem('admin_token') || localStorage.getItem('adminToken') || ''; } catch { return ''; } };
const adminAuthHeaders = () => ({ Authorization: `Bearer ${token()}` });

// Nilai server/admin tempelan tidak dipercaya mentah: hanya string, NFKC,
// buang karakter format/bidi/kontrol, cap per code point.
const cleanText = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.normalize('NFKC').replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  return [...t].slice(0, max).join('');
};
const TONES = ['professional_supportive', 'strict_cfo', 'casual_friendly', 'academic_analytic'] as const;
const cleanTone = (v: unknown): string => {
  if (typeof v !== 'string') return TONES[0];
  const t = v.normalize('NFKC').replace(/[\u200B-\u200F\uFEFF]/g, '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if ((TONES as readonly string[]).includes(t)) return t;
  if (/strict|cfo|tegas|ketat/.test(t)) return 'strict_cfo';
  if (/casual|friendly|santai|kasual|pemula/.test(t)) return 'casual_friendly';
  if (/academic|analytic|analitis|mendalam/.test(t)) return 'academic_analytic';
  return TONES[0];
};
const fetchJson = async (url: string, init: RequestInit = {}) => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    const data = await res.json().catch(() => null);
    return { res, data };
  } finally { clearTimeout(timer); }
};

export const AdminAiSettings: React.FC = () => {
  const { settings, updateSettings } = useGlobalSettings();
  const [aiName, setAiName] = useState(cleanText(settings.aiName, 80)?.trim() || 'Portal Uang Advisor');
  const [aiRoleTitle, setAiRoleTitle] = useState(cleanText(settings.aiRoleTitle, 80)?.trim() || 'AI Wealth Strategist');
  const [aiTone, setAiTone] = useState(cleanTone(settings.aiTone));
  const [aiSystemPrompt, setAiSystemPrompt] = useState(cleanText(settings.aiSystemPrompt, 4000) ?? '');
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const markDirty = () => { dirtyRef.current = true; };
  
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Sync when hook settings change — jangan timpa editan admin yang belum disimpan.
  useEffect(() => {
    if (dirtyRef.current) return;
    const n = cleanText(settings.aiName, 80); if (n?.trim()) setAiName(n.trim());
    const r = cleanText(settings.aiRoleTitle, 80); if (r?.trim()) setAiRoleTitle(r.trim());
    if (typeof settings.aiTone === 'string') setAiTone(cleanTone(settings.aiTone));
    const pr = cleanText(settings.aiSystemPrompt, 4000); if (pr !== null) setAiSystemPrompt(pr);
  }, [settings]);

  // Load latest settings from database
  const fetchAiSettings = useCallback(async () => {
    try {
      const { res, data } = await fetchJson('/api/admin/settings', { headers: adminAuthHeaders() });
      // success wajib boolean true: "false"/"0" string tidak boleh lolos.
      if (!res.ok || data?.success !== true || !data.data || typeof data.data !== 'object' || Array.isArray(data.data)) throw new Error('load');
      if (!dirtyRef.current) {
        const n = cleanText(data.data.aiName, 80); if (n?.trim()) setAiName(n.trim());
        const r = cleanText(data.data.aiRoleTitle, 80); if (r?.trim()) setAiRoleTitle(r.trim());
        if (typeof data.data.aiTone === 'string') setAiTone(cleanTone(data.data.aiTone));
        // Prompt kosong sah (sudah dikosongkan admin) — jangan bangkitkan yang lama.
        const pr = cleanText(data.data.aiSystemPrompt, 4000); if (pr !== null) setAiSystemPrompt(pr);
      }
      setLoadError(false);
    } catch (err) {
      console.error('Failed to load AI settings', err);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);
  const { lastUpdated, refreshing, refreshNow } = useAdminRealtime(fetchAiSettings);


  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRef.current || saving || loading || loadError) return;
    savingRef.current = true;
    setSaving(true);
    setMessage(null);

    const cleanAiName = (cleanText(aiName, 80) || '').trim() || 'Portal Uang Advisor';
    const cleanRoleTitle = (cleanText(aiRoleTitle, 80) || '').trim() || 'AI Wealth Strategist';
    const cleanToneValue = cleanTone(aiTone);
    const cleanPrompt = cleanText(aiSystemPrompt, 4000) ?? '';

    try {
      // 1. Fetch current settings to preserve them
      const { res: getRes, data: curData } = await fetchJson('/api/admin/settings', { headers: adminAuthHeaders() });
      if (!getRes.ok || curData?.success !== true || !curData.data || typeof curData.data !== 'object' || Array.isArray(curData.data)) throw new Error('Pengaturan existing gagal diambil, simpan dibatalkan agar pengaturan situs lain tidak tertimpa.');
      const existingSettings = curData.data;

      const payload = {
        ...existingSettings,
        aiName: cleanAiName,
        aiRoleTitle: cleanRoleTitle,
        aiTone: cleanToneValue,
        aiSystemPrompt: cleanPrompt
      };

      // 2. Save to backend database
      const { res, data: saveData } = await fetchJson('/api/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...adminAuthHeaders() },
        body: JSON.stringify(payload)
      });

      // Dulu success:"false" tetap diklaim tersimpan; sekarang wajib true persis.
      if (res.ok && saveData?.success === true) {
        // 3. Trigger immediate realtime update across all tabs and hooks
        dirtyRef.current = false;
        setAiName(cleanAiName); setAiRoleTitle(cleanRoleTitle);
        setAiTone(cleanToneValue); setAiSystemPrompt(cleanPrompt);
        updateSettings({
          aiName: cleanAiName,
          aiRoleTitle: cleanRoleTitle,
          aiTone: cleanToneValue,
          aiSystemPrompt: cleanPrompt
        });

        setMessage({
          type: 'success',
          text: `Nama Asisten AI berhasil diubah menjadi "${cleanAiName}". Perubahan tersinkronisasi secara langsung!`
        });
      } else {
        setMessage({ type: 'error', text: 'Gagal menyimpan perubahan pengaturan AI.' });
      }
    } catch (err) {
      setMessage({ type: 'error', text: 'Terjadi kesalahan saat menyimpan pengaturan.' });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleResetDefault = () => {
    if (savingRef.current) return;
    markDirty();
    setAiName('Portal Uang Advisor');
    setAiRoleTitle('AI Wealth Strategist');
    setAiTone('professional_supportive');
    setAiSystemPrompt('');
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <AdminRealtimeBadge lastUpdated={lastUpdated} refreshing={refreshing} onRefresh={refreshNow} />
      <div>
        <div className="flex items-center gap-2 text-[#2563EB] font-bold text-xs uppercase tracking-wider mb-1">
          <Bot className="w-4 h-4" />
          <span>Pengaturan Asisten Cerdas</span>
        </div>
        <h1 className="text-2xl font-bold text-stone-100">Kustomisasi Nama & Karakter AI</h1>
        <p className="text-sm text-stone-400 mt-1">
          Ubah nama asisten AI, jabatan/peran, dan personalitas respons secara langsung di seluruh aplikasi klien dan server.
        </p>
      </div>

      {message && (
        <div role={message.type === 'error' ? 'alert' : 'status'}
          className={`p-4 rounded-xl flex items-center gap-3 animate-fadeIn ${
            message.type === 'success'
              ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400'
              : 'bg-rose-500/10 border border-rose-500/20 text-rose-400'
          }`}
        >
          {message.type === 'success' ? <CheckCircle2 className="w-5 h-5 shrink-0" /> : <AlertCircle className="w-5 h-5 shrink-0" />}
          <p className="text-sm font-medium">{message.text}</p>
        </div>
      )}

      {loadError && (
        <div role="alert" className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 flex flex-wrap items-center gap-3">
          <p className="text-sm font-medium flex-1">Pengaturan AI gagal dimuat. Simpan diblokir agar data asli tidak tertimpa.</p>
          <button type="button" onClick={() => { setLoading(true); fetchAiSettings(); }} className="min-h-[44px] px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-bold">Coba Lagi</button>
        </div>
      )}
      {loading && <p role="status" className="text-sm text-stone-400">Memuat pengaturan AI…</p>}

      {/* Live Preview Card */}
      <div className="bg-stone-900 border border-[#2563EB]/40 rounded-2xl p-6 shadow-md relative overflow-hidden">
        <div className="absolute top-0 right-0 px-3.5 py-1 bg-[#2563EB]/15 border-b border-l border-[#2563EB]/40 rounded-bl-xl text-[10px] font-bold text-[#93C5FD] uppercase tracking-wider flex items-center gap-1">
          <Zap className="w-3 h-3" /> Live Preview Realtime
        </div>

        <div className="flex items-start gap-4">
          <div className="p-3 bg-[#2563EB]/20 text-[#93C5FD] rounded-2xl border border-[#2563EB]/40 shrink-0">
            <Bot className="w-7 h-7" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-extrabold text-lg text-stone-100 break-words">
                {aiName || 'Portal Uang Advisor'}
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-[#2563EB]/10 border border-[#2563EB]/30 text-[#93C5FD] text-[11px] font-semibold">
                {aiRoleTitle || 'AI Wealth Strategist'}
              </span>
            </div>
            <p className="text-xs text-stone-400 mt-1">
              "Halo! Saya <strong className="text-[#93C5FD]">{aiName || 'Portal Uang Advisor'}</strong>, siap membantu menganalisis anggaran berbasis nol, mendeteksi kebocoran pengeluaran, dan menyusun strategi pelunasan hutang Anda."
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        <div className="bg-stone-900 border border-stone-800 rounded-2xl p-6 shadow-sm space-y-5">
          <h3 className="text-base font-bold text-stone-100 flex items-center gap-2 border-b border-stone-800 pb-3">
            <Sparkles className="w-4 h-4 text-[#93C5FD]" />
            Identitas Asisten AI
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Input AI Name */}
            <div>
              <label htmlFor="ai-name" className="block text-xs font-bold uppercase tracking-wider text-stone-300 mb-1.5">
                Nama Asisten AI <span className="text-[#2563EB]">*</span>
              </label>
              <div className="relative">
                <input
                  type="text" id="ai-name"
                  required
                  value={aiName}
                  onChange={(e) => { markDirty(); setAiName(e.target.value); }} maxLength={80} autoComplete="off"
                  placeholder="Contoh: Portal Uang Advisor, Aura AI, FinBot, Artha AI"
                  className="w-full px-4 py-3 bg-stone-950 border border-stone-800 focus:border-[#2563EB] rounded-xl text-stone-100 text-base sm:text-sm font-semibold min-h-[44px] outline-none transition-all"
                />
              </div>
              <p className="text-[11px] text-stone-500 mt-1.5">
                Nama ini akan muncul di modal Tanya AI, tombol audit finansial, dan seluruh percakapan.
              </p>
            </div>

            {/* Input Role / Subtitle */}
            <div>
              <label htmlFor="ai-role" className="block text-xs font-bold uppercase tracking-wider text-stone-300 mb-1.5">
                Gelar / Peran AI
              </label>
              <input
                type="text" id="ai-role"
                value={aiRoleTitle}
                onChange={(e) => { markDirty(); setAiRoleTitle(e.target.value); }} maxLength={80} autoComplete="off"
                placeholder="Contoh: AI Wealth Strategist, Konsultan Keuangan Pribadi"
                className="w-full px-4 py-3 bg-stone-950 border border-stone-800 focus:border-[#2563EB] rounded-xl text-stone-100 text-base sm:text-sm outline-none min-h-[44px] transition-all"
              />
              <p className="text-[11px] text-stone-500 mt-1.5">
                Sub-judul atau titel yang mendampingi nama asisten pada header modal AI.
              </p>
            </div>
          </div>

          {/* Tone Selector */}
          <div>
            <label htmlFor="ai-tone" className="block text-xs font-bold uppercase tracking-wider text-stone-300 mb-1.5">
              Gaya Bahasa & Tone Percakapan
            </label>
            <select id="ai-tone"
              value={aiTone}
              onChange={(e) => { markDirty(); setAiTone(cleanTone(e.target.value)); }}
              className="w-full px-4 py-3 bg-stone-950 border border-stone-800 focus:border-[#2563EB] rounded-xl text-stone-100 text-base sm:text-sm outline-none min-h-[44px] transition-all"
            >
              <option value="professional_supportive">Profesional & Ramah Mendukung (Direkomendasikan)</option>
              <option value="strict_cfo">Tegas & Berorientasi Efisiensi Ketat (Strict CFO)</option>
              <option value="casual_friendly">Santai, Kasual & Mudah Dipahami Pemula</option>
              <option value="academic_analytic">Mendalam & Analitis Berbasis Angka</option>
            </select>
          </div>

          {/* Custom Prompt Override */}
          <div>
            <label htmlFor="ai-prompt" className="block text-xs font-bold uppercase tracking-wider text-stone-300 mb-1.5 flex items-center justify-between">
              <span>Instruksi Tambahan (System Prompt Persona)</span>
              <span className="text-[10px] text-stone-500 font-normal lowercase">(opsional)</span>
            </label>
            <textarea id="ai-prompt"
              value={aiSystemPrompt}
              onChange={(e) => { markDirty(); setAiSystemPrompt(e.target.value); }} maxLength={4000}
              rows={3}
              placeholder="Instruksi khusus tambahan untuk kepribadian AI, misalnya: Selalu beri analogi menabung yang menyenangkan dan prioritaskan dana darurat 6 bulan..."
              className="w-full px-4 py-3 bg-stone-950 border border-stone-800 focus:border-[#2563EB] rounded-xl text-stone-100 text-base sm:text-xs font-mono outline-none transition-all"
            />
          </div>
        </div>

        {/* Realtime Integration Status */}
        <div className="bg-stone-900/60 border border-stone-800 rounded-2xl p-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <div>
              <p className="text-xs font-bold text-stone-200">Penyimpanan Otomatis Aktif</p>
              <p className="text-[11px] text-stone-400">
                Setiap perubahan langsung disiarkan ke server & seluruh sesi pengguna yang aktif.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleResetDefault}
            className="min-h-[44px] px-3 py-1.5 bg-stone-800 hover:bg-stone-700 text-stone-300 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Reset Default
          </button>
        </div>

        {/* Action Buttons */}
        <div className="flex justify-end gap-3">
          <button
            type="submit"
            disabled={saving || loading || loadError} aria-busy={saving}
            className="px-6 py-3 bg-[#2563EB] hover:bg-[#1D4ED8] text-white min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] font-bold rounded-xl flex items-center gap-2 transition-all shadow-md shadow-[#2563EB]/20 disabled:opacity-50"
          >
            {saving ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Menyimpan...</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>Simpan Perubahan AI</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
