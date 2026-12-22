import React, { useEffect, useRef, useState } from 'react';
import { PaydayConfig, formatRupiah } from '../types';
import { formatRpInput, parseRpInput } from '../utils/format';
import { DollarSign, Play, CheckCircle2, ArrowRight } from 'lucide-react';
import { ConfirmModal } from './ConfirmModal';

interface IncomePaydayViewProps {
  paydayConfig: PaydayConfig;
  onUpdatePaydayConfig: (config: PaydayConfig) => void;
  onExecutePayday: (totalIncome: number) => void;
}

export const IncomePaydayView: React.FC<IncomePaydayViewProps> = ({
  paydayConfig,
  onUpdatePaydayConfig,
  onExecutePayday,
}) => {
  const [expectedIncome, setExpectedIncome] = useState<number>(paydayConfig.expectedIncome);
  const [nextDate, setNextDate] = useState<string>(paydayConfig.nextDate);
  const [frequency, setFrequency] = useState(paydayConfig.frequency);
  const [executedSuccess, setExecutedSuccess] = useState(false);
  const [formError, setFormError] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const executingRef = useRef(false);

  // Ikuti data terbaru dari server/import, jangan timpa dengan form basi.
  useEffect(() => {
    setExpectedIncome(paydayConfig.expectedIncome);
    setNextDate(paydayConfig.nextDate);
    setFrequency(paydayConfig.frequency);
  }, [paydayConfig.expectedIncome, paydayConfig.nextDate, paydayConfig.frequency]);

  const handleSaveConfig = () => {
    if (!Number.isFinite(expectedIncome) || expectedIncome <= 0 || !nextDate) {
      setFormError('Nominal gaji harus lebih dari Rp 0 dan tanggal gajian wajib diisi.');
      return;
    }
    setFormError('');
    onUpdatePaydayConfig({
      ...paydayConfig,
      expectedIncome,
      nextDate,
      frequency,
    });
  };

  const handleRunDistribution = () => {
    if (executingRef.current) return;
    if (!Number.isFinite(expectedIncome) || expectedIncome <= 0) {
      setFormError('Nominal gaji harus lebih dari Rp 0 sebelum dieksekusi.');
      return;
    }
    setFormError('');
    setConfirmOpen(true);
  };

  const executeDistribution = () => {
    if (executingRef.current) return;
    executingRef.current = true;
    setFormError('');
    onExecutePayday(expectedIncome);
    // Majukan jadwal ke periode berikutnya agar tombol yang sama tidak
    // terasa seperti gaji yang belum dieksekusi.
    const base = nextDate ? new Date(`${nextDate}T00:00:00`) : new Date();
    if (frequency === 'monthly') base.setMonth(base.getMonth() + 1);
    else if (frequency === 'weekly') base.setDate(base.getDate() + 7);
    else base.setDate(base.getDate() + 14);
    const advanced = base.toISOString().slice(0, 10);
    setNextDate(advanced);
    onUpdatePaydayConfig({ ...paydayConfig, expectedIncome, nextDate: advanced, frequency });
    setExecutedSuccess(true);
    setTimeout(() => { setExecutedSuccess(false); executingRef.current = false; }, 4000);
  };

  const totalAllocatedFromRules = paydayConfig.rules.reduce((sum, r) => {
    if (r.type === 'fixed') return sum + r.value;
    return sum + expectedIncome * (r.value / 100);
  }, 0);

  const unassignedPaydayCash = expectedIncome - totalAllocatedFromRules;

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Top Banner */}
      <div className="bg-white border border-slate-200/80 p-5 sm:p-6 rounded-3xl shadow-[0_2px_10px_rgba(15,23,42,0.03)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <DollarSign className="w-5 h-5 text-[#2563EB]" />
              <h2 className="text-xl font-bold text-slate-900">Perencana Gajian</h2>
            </div>
            <p className="text-xs text-slate-500 max-w-2xl">
              Otomatiskan rutinitas gajian kamu. Saat gaji cair, eksekusi alokasi untuk membagi dana ke tagihan dan tabungan hanya dalam 1 klik.
            </p>
          </div>

          <button
            type="button"
            onClick={handleRunDistribution}
            className="px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold flex items-center gap-2 transition-all shadow-md shadow-blue-600/20 whitespace-nowrap"
          >
            <Play className="w-4 h-4 fill-current stroke-none" />
            <span>Eksekusi Alokasi ({formatRupiah(expectedIncome)})</span>
          </button>
        </div>

        {formError && (
          <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl text-xs font-semibold" role="alert">{formError}</div>
        )}
        {executedSuccess && (
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-2xl text-xs font-semibold flex items-center gap-2 animate-fadeIn">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Transaksi gajian berhasil dicatat ke dalam buku catatan dan rekening kamu!</span>
          </div>
        )}
      </div>

      {/* Payday Schedule Config */}
      <div className="bg-white border border-slate-200/80 p-5 sm:p-6 rounded-3xl space-y-4 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
        <h3 className="font-bold text-slate-900 text-base">Aturan &amp; Jadwal Gajian</h3>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="pay-field-1" className="text-xs font-semibold text-slate-600 block mb-1.5">Frekuensi Penerimaan</label>
            <select id="pay-field-1"
              value={frequency}
              onChange={(e) => setFrequency(e.target.value as any)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
            >
              <option value="weekly">Mingguan</option>
              <option value="biweekly">Dwi-Mingguan (Setiap 2 Minggu)</option>
              <option value="semimonthly">Dua Kali Sebulan (Tgl 25 &amp; 10)</option>
              <option value="monthly">Bulanan</option>
            </select>
          </div>

          <div>
            <label htmlFor="pay-field-2" className="text-xs font-semibold text-slate-600 block mb-1.5">Estimasi Gaji Bersih (Rp)</label>
            <input id="pay-field-2"
              type="text"
              inputMode="numeric"
              value={formatRpInput(expectedIncome)}
              onChange={(e) => setExpectedIncome(parseRpInput(e.target.value))}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 font-mono font-bold focus:outline-none focus:bg-white focus:border-[#2563EB]"
            />
          </div>

          <div>
            <label htmlFor="pay-field-3" className="text-xs font-semibold text-slate-600 block mb-1.5">Tanggal Gajian Berikutnya</label>
            <input id="pay-field-3"
              type="date"
              value={nextDate}
              onChange={(e) => setNextDate(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
            />
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={handleSaveConfig}
            className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors"
          >
            Simpan Jadwal
          </button>
        </div>
      </div>

      {/* Rules Allocation Matrix */}
      <div className="bg-white border border-slate-200/80 rounded-3xl overflow-hidden shadow-[0_2px_10px_rgba(15,23,42,0.03)] space-y-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h3 className="font-bold text-slate-900 text-base">Aturan Pembagian Dana Gajian</h3>
            <p className="text-xs text-slate-500">Pembagian otomatis yang diterapkan saat tombol eksekusi diklik</p>
          </div>

          <div className="text-right font-mono text-xs tabular-nums">
            <span className="text-slate-500">Dialokasikan: </span>
            <span className="font-bold text-[#2563EB]">{formatRupiah(totalAllocatedFromRules)}</span>
            <span className="text-slate-300 mx-1.5">·</span>
            <span className="text-slate-500">Sisa Bebas: </span>
            <span className="font-bold text-emerald-600">{formatRupiah(unassignedPaydayCash)}</span>
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {paydayConfig.rules.map((rule, idx) => {
            const ruleAmount = rule.type === 'fixed' ? rule.value : expectedIncome * (rule.value / 100);

            return (
              <div key={idx} className="py-3 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-blue-50 text-[#2563EB] flex items-center justify-center">
                    <ArrowRight className="w-3.5 h-3.5" />
                  </div>
                  <span className="font-bold text-slate-900">{rule.categoryName}</span>
                </div>

                <div className="flex items-center gap-4 font-mono tabular-nums">
                  <span className="text-slate-500">
                    {rule.type === 'fixed' ? formatRupiah(rule.value) : `${rule.value}%`}
                  </span>
                  <span className="font-bold text-emerald-600">{formatRupiah(ruleAmount)}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <ConfirmModal
        isOpen={confirmOpen}
        title="Catat gaji sekarang?"
        message={`Gaji ${formatRupiah(expectedIncome)} akan dicatat dan dibagi sesuai aturan di bawah. Klik ulang akan mencatat gaji lagi, jadi pastikan gaji memang sudah cair.`}
        confirmLabel="Ya, catat gaji"
        tone="primary"
        onConfirm={executeDistribution}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
};
