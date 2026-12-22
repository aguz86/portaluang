import React, { useEffect, useId, useRef, useState } from 'react';
import { PaydayConfig, formatRupiah } from '../types';
import { formatRpInput, parseRpInput } from '../utils/format';
import { DollarSign, Play, CheckCircle2, ArrowRight, AlertCircle } from 'lucide-react';

interface IncomePaydayViewProps {
  paydayConfig: PaydayConfig;
  onUpdatePaydayConfig: (config: PaydayConfig) => void;
  onExecutePayday: (totalIncome: number) => void;
}

type Frequency = PaydayConfig['frequency'];
const FREQUENCIES: Frequency[] = ['weekly', 'biweekly', 'semimonthly', 'monthly'];

// Konfigurasi bisa datang dari polling/DB: nominal string tergrup
// ("49.000"/"Rp 349.000,00"/fullwidth) terbaca benar, boolean/hex/notasi
// ilmiah/objek bukan nominal.
const cleanAmount = (value: unknown): number => {
  let num: number;
  if (typeof value === 'number') {
    num = value;
  } else if (typeof value === 'string') {
    const text = value.normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '').trim()
      .replace(/^(?:rp|idr)\s*/i, '').replace(/\s+/g, '');
    if (!/^\d{1,3}(?:[.,]\d{3})+(?:[.,]00)?$|^\d+(?:[.,]00)?$/.test(text)) return 0;
    num = Number(text.replace(/[.,](?=\d{3}(?:[.,]00)?$)/g, '').replace(/[.,]00$/, ''));
  } else {
    return 0;
  }
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(Math.round(num), 1_000_000_000_000_000);
};

const cleanPercent = (value: unknown): number => {
  const num = typeof value === 'number' ? value
    : typeof value === 'string' && /^\d+(?:[.,]\d+)?$/.test(value.normalize('NFKC').trim())
      ? Number(value.normalize('NFKC').trim().replace(',', '.'))
      : NaN;
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(num, 1000);
};

const cleanText = (value: unknown, fallback: string): string => {
  if (typeof value !== 'string') return fallback;
  const text = value.normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, ' ')
    .replace(/\s+/g, ' ').trim();
  return text ? Array.from(text).slice(0, 80).join('') : fallback;
};

// Tanggal kalender ketat: 2026-02-31 ditolak, bukan rollover ke 3 Mar.
const cleanDate = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  const match = value.normalize('NFKC').trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/);
  if (!match) return '';
  const [, y, m, d] = match;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  if (date.getUTCFullYear() !== Number(y) || date.getUTCMonth() !== Number(m) - 1 || date.getUTCDate() !== Number(d)) return '';
  return `${y}-${m}-${d}`;
};

const cleanFrequency = (value: unknown): Frequency => {
  const text = typeof value === 'string'
    ? value.normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '').trim().toLowerCase()
    : '';
  return (FREQUENCIES as string[]).includes(text) ? (text as Frequency) : 'monthly';
};

const jakartaToday = (): string => {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
};

interface CleanRule { key: string; categoryName: string; type: 'fixed' | 'percentage'; value: number }

const cleanRules = (value: unknown): CleanRule[] => {
  if (!Array.isArray(value)) return [];
  const rules: CleanRule[] = [];
  value.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
    const rule = raw as Record<string, unknown>;
    const typeText = typeof rule.type === 'string' ? rule.type.trim().toLowerCase() : '';
    const type: CleanRule['type'] = typeText === 'fixed' || typeText === 'tetap' ? 'fixed' : 'percentage';
    const amount = type === 'fixed' ? cleanAmount(rule.value) : cleanPercent(rule.value);
    if (amount <= 0) return;
    const id = typeof rule.id === 'string' && rule.id.trim() ? rule.id.trim() : `rule-${idx}`;
    rules.push({ key: `${id}-${idx}`, categoryName: cleanText(rule.categoryName, 'Kategori'), type, value: amount });
  });
  return rules.slice(0, 100);
};

export const IncomePaydayView: React.FC<IncomePaydayViewProps> = ({
  paydayConfig,
  onUpdatePaydayConfig,
  onExecutePayday,
}) => {
  const config = (paydayConfig && typeof paydayConfig === 'object' ? paydayConfig : {}) as Partial<PaydayConfig>;
  const propIncome = cleanAmount(config.expectedIncome);
  const propDate = cleanDate(config.nextDate);
  const propFrequency = cleanFrequency(config.frequency);
  const rules = cleanRules(config.rules);

  const [expectedIncome, setExpectedIncome] = useState<number>(propIncome);
  const [nextDate, setNextDate] = useState<string>(propDate);
  const [frequency, setFrequency] = useState<Frequency>(propFrequency);
  const [executedSuccess, setExecutedSuccess] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const dirtyRef = useRef(false);
  const executingRef = useRef(false);
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const baseId = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  // Polling realtime mengganti konfigurasi: isian belum disentuh ikut segar,
  // isian yang sedang diedit tidak ditimpa.
  useEffect(() => {
    if (dirtyRef.current) return;
    setExpectedIncome(propIncome);
    setNextDate(propDate);
    setFrequency(propFrequency);
  }, [propIncome, propDate, propFrequency]);

  useEffect(() => () => {
    if (successTimerRef.current) clearTimeout(successTimerRef.current);
  }, []);

  const markDirty = () => { dirtyRef.current = true; setSaved(false); setError(''); };

  const ruleAmount = (rule: CleanRule) =>
    rule.type === 'fixed' ? rule.value : Math.round(expectedIncome * (rule.value / 100));
  const totalAllocatedFromRules = rules.reduce((sum, rule) => sum + ruleAmount(rule), 0);
  const unassignedPaydayCash = expectedIncome - totalAllocatedFromRules;
  const overAllocated = unassignedPaydayCash < 0;
  const canExecute = expectedIncome > 0 && rules.length > 0 && !overAllocated;

  const handleSaveConfig = () => {
    if (!cleanDate(nextDate)) {
      setError('Tanggal gajian berikutnya belum sah. Isi tanggal yang benar dulu.');
      return;
    }
    try {
      onUpdatePaydayConfig({
        ...(config as PaydayConfig),
        expectedIncome,
        nextDate: cleanDate(nextDate),
        frequency,
        rules: Array.isArray(config.rules) ? config.rules : [],
      });
    } catch {
      setError('Jadwal gagal disimpan. Coba lagi.');
      return;
    }
    dirtyRef.current = false;
    setError('');
    setSaved(true);
  };

  const handleRunDistribution = () => {
    // Guard sinkron: klik/Enter kedua di tick sama tidak mencatat dobel.
    if (executingRef.current) return;
    if (expectedIncome <= 0) {
      setError('Estimasi gaji masih Rp0, jadi alokasi belum bisa dieksekusi.');
      return;
    }
    if (rules.length === 0) {
      setError('Belum ada aturan pembagian dana, jadi alokasi belum bisa dieksekusi.');
      return;
    }
    if (overAllocated) {
      setError(`Total aturan melebihi gaji sebesar ${formatRupiah(-unassignedPaydayCash)}. Kurangi aturan dulu sebelum eksekusi.`);
      return;
    }
    executingRef.current = true;
    try {
      onExecutePayday(expectedIncome);
    } catch {
      setError('Eksekusi alokasi gagal dicatat. Coba lagi.');
      executingRef.current = false;
      return;
    }
    setError('');
    setExecutedSuccess(true);
    if (successTimerRef.current) clearTimeout(successTimerRef.current);
    successTimerRef.current = setTimeout(() => {
      setExecutedSuccess(false);
      executingRef.current = false;
    }, 4000);
  };

  const dateInPast = Boolean(nextDate) && nextDate < jakartaToday();

  return (
    <div className="space-y-6 animate-fadeIn motion-reduce:animate-none">
      <div className="bg-white border border-slate-200/80 p-5 sm:p-6 rounded-3xl shadow-[0_2px_10px_rgba(15,23,42,0.03)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <DollarSign className="w-5 h-5 text-[#2563EB]" aria-hidden="true" />
              <h2 className="text-xl font-bold text-slate-900">Perencana Gajian</h2>
            </div>
            <p className="text-xs text-slate-500 max-w-2xl">
              Otomatiskan rutinitas gajian kamu. Saat gaji cair, eksekusi alokasi untuk membagi dana ke tagihan dan tabungan hanya dalam 1 klik.
            </p>
          </div>

          <button
            type="button"
            onClick={handleRunDistribution}
            disabled={!canExecute}
            title={!canExecute ? 'Isi gaji, aturan pembagian, dan pastikan total aturan tidak melebihi gaji' : undefined}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold flex items-center gap-2 transition-all shadow-md shadow-blue-600/20 whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
          >
            <Play className="w-4 h-4 fill-current stroke-none" aria-hidden="true" />
            <span>Eksekusi Alokasi ({formatRupiah(expectedIncome)})</span>
          </button>
        </div>

        {executedSuccess && (
          <div role="status" className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-2xl text-xs font-semibold flex items-center gap-2 animate-fadeIn motion-reduce:animate-none">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
            <span>Transaksi gajian berhasil dicatat ke dalam buku catatan dan rekening kamu!</span>
          </div>
        )}
        {error && (
          <div role="alert" className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
            <span className="break-words">{error}</span>
          </div>
        )}
      </div>

      <div className="bg-white border border-slate-200/80 p-5 sm:p-6 rounded-3xl space-y-4 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
        <h3 className="font-bold text-slate-900 text-base">Aturan &amp; Jadwal Gajian</h3>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor={`${baseId}-frequency`} className="text-xs font-semibold text-slate-600 block mb-1.5">Frekuensi Penerimaan</label>
            <select
              id={`${baseId}-frequency`}
              value={frequency}
              onChange={(e) => { markDirty(); setFrequency(cleanFrequency(e.target.value)); }}
              className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-base sm:text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB] focus-visible:ring-2 focus-visible:ring-[#2563EB]/40"
            >
              <option value="weekly">Mingguan</option>
              <option value="biweekly">Dwi-Mingguan (Setiap 2 Minggu)</option>
              <option value="semimonthly">Dua Kali Sebulan (Tgl 25 &amp; 10)</option>
              <option value="monthly">Bulanan</option>
            </select>
          </div>

          <div>
            <label htmlFor={`${baseId}-income`} className="text-xs font-semibold text-slate-600 block mb-1.5">Estimasi Gaji Bersih (Rp)</label>
            <input
              id={`${baseId}-income`}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={formatRpInput(expectedIncome)}
              onChange={(e) => { markDirty(); setExpectedIncome(cleanAmount(parseRpInput(e.target.value))); }}
              className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-base sm:text-xs text-slate-900 font-mono font-bold focus:outline-none focus:bg-white focus:border-[#2563EB] focus-visible:ring-2 focus-visible:ring-[#2563EB]/40"
            />
          </div>

          <div>
            <label htmlFor={`${baseId}-date`} className="text-xs font-semibold text-slate-600 block mb-1.5">Tanggal Gajian Berikutnya</label>
            <input
              id={`${baseId}-date`}
              type="date"
              value={nextDate}
              aria-describedby={dateInPast ? `${baseId}-date-hint` : undefined}
              onChange={(e) => { markDirty(); setNextDate(e.target.value); }}
              className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-base sm:text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB] focus-visible:ring-2 focus-visible:ring-[#2563EB]/40"
            />
            {dateInPast && (
              <p id={`${baseId}-date-hint`} className="text-[11px] text-amber-700 mt-1.5">Tanggal ini sudah lewat. Perbarui ke tanggal gajian berikutnya.</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
          {saved && <span role="status" className="text-xs font-semibold text-emerald-600">Jadwal tersimpan.</span>}
          <button
            type="button"
            onClick={handleSaveConfig}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
          >
            Simpan Jadwal
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200/80 rounded-3xl overflow-hidden shadow-[0_2px_10px_rgba(15,23,42,0.03)] space-y-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="min-w-0">
            <h3 className="font-bold text-slate-900 text-base">Aturan Pembagian Dana Gajian</h3>
            <p className="text-xs text-slate-500">Pembagian otomatis yang diterapkan saat tombol eksekusi diklik</p>
          </div>

          <div className="text-right font-mono text-xs tabular-nums break-words">
            <span className="text-slate-500">Dialokasikan: </span>
            <span className="font-bold text-[#2563EB]">{formatRupiah(totalAllocatedFromRules)}</span>
            <span className="text-slate-300 mx-1.5">·</span>
            <span className="text-slate-500">Sisa Bebas: </span>
            <span className={`font-bold ${overAllocated ? 'text-rose-600' : 'text-emerald-600'}`}>{formatRupiah(unassignedPaydayCash)}</span>
          </div>
        </div>

        {overAllocated && (
          <div role="alert" className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Total aturan melebihi gaji sebesar {formatRupiah(-unassignedPaydayCash)}. Eksekusi ditahan sampai aturan dikurangi.</span>
          </div>
        )}

        {rules.length === 0 ? (
          <p className="text-xs text-slate-500 py-2">Belum ada aturan pembagian dana. Tambahkan aturan dulu agar alokasi gajian bisa dieksekusi.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {rules.map((rule) => (
              <div key={rule.key} className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-7 h-7 shrink-0 rounded-lg bg-blue-50 text-[#2563EB] flex items-center justify-center">
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </div>
                  <span className="font-bold text-slate-900 break-words">{rule.categoryName}</span>
                </div>

                <div className="flex items-center gap-4 font-mono tabular-nums">
                  <span className="text-slate-500">
                    {rule.type === 'fixed' ? formatRupiah(rule.value) : `${rule.value}%`}
                  </span>
                  <span className="font-bold text-emerald-600">{formatRupiah(ruleAmount(rule))}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
