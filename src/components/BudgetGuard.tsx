import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ActiveTab, BudgetCategory, SinkingFund, Transaction, formatRupiah } from '../types';
import { jakartaMonthStr, jakartaTodayStr } from '../utils/format';
import { AlertTriangle, CalendarDays, CheckCircle2, PiggyBank, Scale, X } from 'lucide-react';
import { getCurrentAuthIdentity } from '../utils/auth';

interface BudgetGuardProps {
  transactions: Transaction[];
  budgetCategories: BudgetCategory[];
  sinkingFunds: SinkingFund[];
  accountsCount: number;
  setActiveTab: (tab: ActiveTab) => void;
  onOpenQuickAdd: () => void;
}

const NEED_WORDS = ['sewa', 'listrik', 'air', 'makan', 'dapur', 'transport', 'bensin', 'kesehatan', 'pendidikan', 'sekolah', 'tagihan', 'cicilan', 'utang', 'hutang', 'internet', 'pulsa', 'beras', 'sembako', 'asuransi', 'pajak'];
const WANT_WORDS = ['kopi', 'hiburan', 'fashion', 'liburan', 'jajan', 'game', 'streaming', 'restoran', 'cafe', 'kafe', 'belanja', 'gadget', 'hobi', 'konser', 'nongkrong'];

const classify = (category: string): 'need' | 'want' | 'other' => {
  const text = category.toLowerCase();
  if (WANT_WORDS.some((word) => text.includes(word))) return 'want';
  if (NEED_WORDS.some((word) => text.includes(word))) return 'need';
  return 'other';
};

export const BudgetGuard: React.FC<BudgetGuardProps> = ({
  transactions,
  budgetCategories,
  sinkingFunds,
  accountsCount,
  setActiveTab,
  onOpenQuickAdd,
}) => {
  // Onboarding per akun: penanda global lama membuat akun B tidak pernah
  // melihat onboarding hanya karena akun A pernah menutupnya.
  const onboardingKey = (() => {
    const { key } = getCurrentAuthIdentity();
    return key ? `portaluang-onboarding-dismissed:${key}` : '';
  })();
  const [onboardingDismissed, setOnboardingDismissed] = useState(
    () => typeof window !== 'undefined' && !!onboardingKey && window.localStorage.getItem(onboardingKey) === '1'
  );

  const data = useMemo(() => {
    const month = jakartaMonthStr();
    const today = jakartaTodayStr();
    const [year, monthNumber, day] = today.split('-').map(Number);
    const daysInMonth = new Date(year, monthNumber, 0).getDate();
    const daysLeft = Math.max(1, daysInMonth - day + 1);
    // Belanja konsumtif saja: pembelian investasi adalah pindah aset, bukan
    // belanja, jadi tidak mengurangi sisa aman harian.
    const monthExpenses = transactions.filter(
      (t) => t.type === 'expense' && t.date?.startsWith(month) && t.category !== 'Investasi'
    );
    const plannedIncome = budgetCategories
      .filter((c) => c.group === 'Pemasukan')
      .reduce((sum, c) => sum + (c.planned || 0), 0);
    const planned = budgetCategories
      .filter((c) => c.group !== 'Pemasukan')
      .reduce((sum, c) => sum + (c.planned || 0), 0);
    const plannedSurplus = plannedIncome - planned;
    const spent = monthExpenses.reduce((sum, t) => sum + t.amount, 0);
    const remaining = planned - spent;
    const overspent = Math.max(0, spent - planned);
    const dailySafe = planned > 0 ? Math.max(0, Math.floor(remaining / daysLeft)) : 0;

    const warnings = budgetCategories
      .filter((c) => c.group !== 'Pemasukan' && c.planned > 0)
      .map((c) => {
        const used = monthExpenses
          .filter((t) => t.category === c.name)
          .reduce((sum, t) => sum + t.amount, 0);
        return { name: c.name, planned: c.planned, used, percent: Math.round((used / c.planned) * 100) };
      })
      .filter((c) => c.percent >= 80)
      .sort((a, b) => b.percent - a.percent)
      .slice(0, 3);

    let needs = 0;
    let wants = 0;
    let other = 0;
    monthExpenses.forEach((t) => {
      const kind = classify(`${t.category} ${t.subcategory || ''}`);
      if (kind === 'need') needs += t.amount;
      else if (kind === 'want') wants += t.amount;
      else other += t.amount;
    });

    return { planned, plannedIncome, plannedSurplus, spent, remaining, overspent, dailySafe, daysLeft, warnings, needs, wants, other };
  }, [transactions, budgetCategories]);

  const steps = [
    { done: accountsCount > 0, label: 'Buat dompet pertama', tab: 'accounts_debt' as ActiveTab },
    { done: data.planned > 0, label: 'Isi anggaran bulan ini', tab: 'zero_based' as ActiveTab },
    { done: transactions.length > 0, label: 'Catat transaksi pertama', action: onOpenQuickAdd },
    { done: sinkingFunds.length > 0, label: 'Buat target tabungan', tab: 'sinking_funds' as ActiveTab },
  ];
  const showOnboarding = !onboardingDismissed && steps.some((step) => !step.done);
  const totalSaved = sinkingFunds.reduce((sum, fund) => sum + (Number.isFinite(fund.currentAmount) ? fund.currentAmount : 0), 0);
  const totalTarget = sinkingFunds.reduce((sum, fund) => sum + (Number.isFinite(fund.targetAmount) ? fund.targetAmount : 0), 0);
  const savingPercent = totalTarget > 0 ? Math.min(100, Math.round((totalSaved / totalTarget) * 100)) : 0;

  return (
    <section className="space-y-4" aria-label="Penjaga anggaran">
      {showOnboarding && (
        <div className="rounded-3xl border border-blue-200 bg-blue-50 p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">Mulai dari sini, pelan-pelan saja</h3>
              <p className="mt-1 text-sm text-slate-600">Empat langkah kecil ini cukup untuk membuat uangmu mulai terbaca.</p>
            </div>
            <button
              type="button"
              aria-label="Tutup onboarding"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              onClick={() => {
                if (onboardingKey) window.localStorage.setItem(onboardingKey, '1');
                setOnboardingDismissed(true);
              }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <ol className="mt-4 grid gap-2 sm:grid-cols-2">
            {steps.map((step, index) => (
              <li key={step.label}>
                <button
                  type="button"
                  disabled={step.done}
                  onClick={() => (step.action ? step.action() : step.tab && setActiveTab(step.tab))}
                  className="flex min-h-11 w-full items-center gap-3 rounded-2xl bg-white px-4 py-3 text-left text-sm font-semibold text-slate-800 disabled:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                >
                  {step.done ? <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" /> : <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#2563EB] text-xs font-bold text-white">{index + 1}</span>}
                  <span>{step.label}{step.done ? ' · selesai' : ''}</span>
                </button>
              </li>
            ))}
          </ol>
          <Link to="/visi-misi" className="mt-4 inline-flex min-h-11 items-center rounded-xl px-2 text-sm font-bold text-[#2563EB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]">
            Baca visi misi Portal Uang
          </Link>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <article className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <CalendarDays className="h-5 w-5 text-[#2563EB]" /> Sisa aman hari ini
          </div>
          {data.planned > 0 ? (
            <>
              <p className={`mt-3 text-2xl font-extrabold tabular-nums ${data.remaining >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                {formatRupiah(data.dailySafe)}<span className="text-sm font-semibold text-slate-500"> / hari</span>
              </p>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Rencana bulan ini: pemasukan {formatRupiah(data.plannedIncome)}, rencana belanja {formatRupiah(data.planned)},
                selisih rencana {data.plannedSurplus >= 0 ? '+' : '−'}{formatRupiah(Math.abs(data.plannedSurplus))}.
                Belanja tercatat {formatRupiah(data.spent)}.
                {data.remaining < 0
                  ? ` Belanjamu sudah ${formatRupiah(data.overspent)} di atas rencana belanja, jadi sisa aman hari ini Rp0. Tidak apa-apa, kita rem pelan-pelan dari sini.`
                  : ` Sisa rencana belanja ${formatRupiah(data.remaining)} untuk ${data.daysLeft} hari lagi. Di bawah angka harian ini, belanjamu masih sesuai rencana.`}
              </p>
            </>
          ) : (
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Isi anggaran dulu, nanti sisa aman harianmu muncul di sini.
            </p>
          )}
          <button type="button" onClick={() => setActiveTab('zero_based')} className="mt-4 min-h-11 rounded-xl bg-slate-100 px-4 text-sm font-bold text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]">
            Lihat anggaran
          </button>
        </article>

        <article className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Scale className="h-5 w-5 text-[#2563EB]" /> Kebutuhan vs keinginan
          </div>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Kebutuhan</dt><dd className="font-bold tabular-nums text-slate-900">{formatRupiah(data.needs)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Keinginan</dt><dd className="font-bold tabular-nums text-slate-900">{formatRupiah(data.wants)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Lainnya</dt><dd className="font-bold tabular-nums text-slate-900">{formatRupiah(data.other)}</dd></div>
          </dl>
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            Bukan untuk melarang senang-senang. Ini cermin kecil supaya lapar mata terlihat sebelum jadi melewati anggaran.
          </p>
          <button type="button" onClick={() => setActiveTab('reports')} className="mt-4 min-h-11 rounded-xl bg-slate-100 px-4 text-sm font-bold text-slate-700">
            Lihat statistik
          </button>
        </article>

        <article className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <PiggyBank className="h-5 w-5 text-[#2563EB]" /> Target tabunganmu
          </div>
          {sinkingFunds.length > 0 ? (
            <>
              <p className="mt-3 text-2xl font-extrabold tabular-nums text-slate-900">{savingPercent}%</p>
              <div className="mt-2 h-3 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label="Kemajuan target tabungan" aria-valuenow={savingPercent} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full rounded-full bg-[#2563EB]" style={{ width: `${savingPercent}%` }} />
              </div>
              <p className="mt-2 text-sm text-slate-600">{formatRupiah(totalSaved)} dari {formatRupiah(totalTarget)} terkumpul.</p>
            </>
          ) : (
            <p className="mt-3 text-sm leading-relaxed text-slate-600">Belum ada target. Satu target kecil pun cukup untuk mulai.</p>
          )}
          <button type="button" onClick={() => setActiveTab('sinking_funds')} className="mt-4 min-h-11 rounded-xl bg-slate-100 px-4 text-sm font-bold text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]">
            Lihat tabungan
          </button>
        </article>
      </div>

      {data.warnings.length > 0 && (
        <div className="rounded-3xl border border-amber-200 bg-amber-50 p-5" role="status">
          <div className="flex items-center gap-2 text-sm font-bold text-amber-950">
            <AlertTriangle className="h-5 w-5" /> Pelan-pelan, pos ini hampir habis
          </div>
          <ul className="mt-3 space-y-2 text-sm text-amber-950">
            {data.warnings.map((warning) => (
              <li key={warning.name}><button type="button" onClick={() => setActiveTab('zero_based')} aria-label={`Buka Anggaran pos ${warning.name}`} className="flex w-full flex-wrap justify-between gap-2 rounded-2xl bg-white/70 px-4 py-3 text-left transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600">
                <span className="font-semibold">{warning.name}</span>
                <span className="tabular-nums">
                  {warning.percent}% terpakai · {formatRupiah(warning.used)} dari {formatRupiah(warning.planned)}
                  {warning.percent >= 100 ? ' · sudah melewati anggaran' : ' · mendekati batas'}
                </span>
              </button></li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-amber-900">Tidak menghakimi. Kalau memang kebutuhan, catat saja. Kalau keinginan, jeda semalam sering membantu.</p>
        </div>
      )}
    </section>
  );
};
