import React, { useMemo, useState } from 'react';
import { jakartaMonthStr } from '../utils/format';
import { useNavigate } from 'react-router-dom';
import { Account, Bill, BudgetCategory, Investment, SinkingFund, Transaction, ActiveTab, formatRupiah } from '../types';
import { useGlobalSettings } from '../hooks/useGlobalSettings';
import { BudgetGuard } from './BudgetGuard';
import { BannerSlider } from './BannerSlider';
import { getUserProfile } from '../utils/subscription';
import { useLanguage } from '../i18n';
import {
  TrendingUp,
  ArrowUpRight,
  ArrowDownLeft,
  Wallet,
  AlertCircle,
  Calculator,
  Plus,
  Target,
  CreditCard,
  Sparkles,
  Eye,
  EyeOff,
  BarChart3,
  Receipt,
  PieChart as PieChartIcon,
  CalendarClock,
  BookOpen,
  ChevronRight,
  ArrowRightLeft,
  PiggyBank,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
} from 'recharts';

interface DashboardViewProps {
  accounts: Account[];
  investments?: Investment[];
  marketPrices?: Record<string, { price: number; loading: boolean }>;
  transactions: Transaction[];
  budgetCategories: BudgetCategory[];
  bills: Bill[];
  sinkingFunds: SinkingFund[];
  unassignedCash: number;
  setActiveTab: (tab: ActiveTab) => void;
  onOpenQuickAdd: () => void;
  onOpenAiAdvisor: () => void;
}

const CHART_COLORS = ['#2563EB', '#10B981', '#F59E0B', '#6366F1', '#EC4899', '#06B6D4', '#EF4444'];

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

export const DashboardView: React.FC<DashboardViewProps> = ({
  accounts,
  investments = [],
  marketPrices = {},
  transactions,
  budgetCategories,
  bills,
  sinkingFunds,
  unassignedCash,
  setActiveTab,
  onOpenQuickAdd,
  onOpenAiAdvisor,
}) => {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { settings } = useGlobalSettings();
  const aiName = settings.aiName || 'Portal Uang Advisor';
  const userProfile = getUserProfile();
  const displayName = userProfile.name?.trim() || userProfile.email;

  const [hideBalances, setHideBalances] = useState(false);
  const [chartStyle, setChartStyle] = useState<'area' | 'bar'>('bar');

  // Core Calculations
  const investmentValue = useMemo(
    () => (investments || []).reduce((sum, inv) => {
      const price = inv.ticker && marketPrices?.[inv.ticker]?.price ? marketPrices[inv.ticker].price : inv.averageBuyPrice;
      return sum + inv.quantity * price * (inv.category === 'saham' ? 100 : 1);
    }, 0),
    [investments, marketPrices]
  );
  const totalAssets = useMemo(
    () => accounts.filter((a) => a.category === 'asset').reduce((sum, a) => sum + a.balance, 0) + investmentValue,
    [accounts, investmentValue]
  );

  const totalLiabilities = useMemo(
    () => accounts.filter((a) => a.category === 'liability').reduce((sum, a) => sum + a.balance, 0),
    [accounts]
  );

  const netWorth = totalAssets - totalLiabilities;

  const currentMonth = jakartaMonthStr();
  const monthTransactions = useMemo(
    () => transactions.filter((t) => t.date?.startsWith(currentMonth)),
    [transactions, currentMonth]
  );

  const monthlyIncome = useMemo(
    () => monthTransactions.filter((t) => t.type === 'income').reduce((sum, t) => sum + t.amount, 0),
    [monthTransactions]
  );

  const monthlyExpenses = useMemo(
    () => monthTransactions.filter((t) => t.type === 'expense').reduce((sum, t) => sum + t.amount, 0),
    [monthTransactions]
  );

  const netCashFlow = monthlyIncome - monthlyExpenses;

  const unpaidBills = useMemo(() => bills.filter((b) => !b.isPaid), [bills]);
  const totalUnpaidBills = useMemo(
    () => unpaidBills.reduce((sum, b) => sum + b.amount, 0),
    [unpaidBills]
  );

  const totalSinkingSaved = useMemo(
    () => sinkingFunds.reduce((sum, s) => sum + s.currentAmount, 0),
    [sinkingFunds]
  );
  const totalSinkingTarget = useMemo(
    () => sinkingFunds.reduce((sum, s) => sum + s.targetAmount, 0),
    [sinkingFunds]
  );

  const totalBudgetAssigned = useMemo(
    () => budgetCategories.filter((c) => c.group !== 'Pemasukan').reduce((sum, c) => sum + (c.planned || 0), 0),
    [budgetCategories]
  );
  const totalBudgetSpent = useMemo(
    () => monthTransactions.filter((t) => t.type === 'expense' || t.type === 'sinking_fund').reduce((sum, t) => sum + t.amount, 0),
    [monthTransactions]
  );

  // Spending breakdown donut data
  const pieData = useMemo(() => {
    const expensesByCategory: Record<string, number> = {};
    monthTransactions
      .filter((t) => t.type === 'expense')
      .forEach((t) => {
        expensesByCategory[t.category] = (expensesByCategory[t.category] || 0) + t.amount;
      });

    return Object.entries(expensesByCategory)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [monthTransactions]);

  // Real 6-month cash flow aggregation from transactions
  const cashFlowTrendData = useMemo(() => {
    const now = new Date();
    const buckets: { key: string; month: string; income: number; expense: number }[] = [];

    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      buckets.push({
        key: `${yyyy}-${mm}`,
        month: SHORT_MONTHS[d.getMonth()],
        income: 0,
        expense: 0,
      });
    }

    transactions.forEach((tx) => {
      if (!tx.date) return;
      const prefix = tx.date.substring(0, 7);
      const target = buckets.find((b) => b.key === prefix);
      if (target) {
        if (tx.type === 'income') target.income += tx.amount;
        else if (tx.type === 'expense') target.expense += tx.amount;
      }
    });

    return buckets;
  }, [transactions]);

  const maskVal = (val: number, prefix = '') =>
    hideBalances ? 'Rp •••••••' : `${prefix}${formatRupiah(val)}`;

  const shortcutModules = [
    {
      label: 'Anggaran',
      path: '/app/budget',
      icon: Calculator,
      bg: 'bg-blue-50',
      text: 'text-[#2563EB]',
    },
    {
      label: 'Tagihan',
      path: '/app/bills',
      icon: Receipt,
      bg: 'bg-rose-50',
      text: 'text-rose-600',
    },
    {
      label: 'Tabungan',
      path: '/app/goals',
      icon: Target,
      bg: 'bg-emerald-50',
      text: 'text-emerald-600',
    },
    {
      label: 'Investasi',
      path: '/app/investments',
      icon: TrendingUp,
      bg: 'bg-indigo-50',
      text: 'text-indigo-600',
    },
    {
      label: 'Gajian',
      path: '/app/payday',
      icon: CalendarClock,
      bg: 'bg-amber-50',
      text: 'text-amber-600',
    },
    {
      label: 'Kekayaan',
      path: '/app/net-worth',
      icon: PieChartIcon,
      bg: 'bg-cyan-50',
      text: 'text-cyan-600',
    },
    {
      label: 'Tanya AI',
      action: onOpenAiAdvisor,
      icon: Sparkles,
      bg: 'bg-violet-50',
      text: 'text-violet-600',
    },
    {
      label: 'Panduan',
      path: '/app/guide',
      icon: BookOpen,
      bg: 'bg-slate-100',
      text: 'text-slate-700',
    },
  ];

  const handleTabNavigate = (tab: ActiveTab, path: string) => {
    setActiveTab(tab);
    navigate(path);
  };

  return (
    <div className="space-y-5 lg:space-y-6 animate-fadeIn">
      <BannerSlider placement="dashboard" />
      {/* Top Hero Row: Cobalt Balance Card + Quick Services Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
        {/* Royal Cobalt Hero Balance Card */}
        <div className="lg:col-span-7 relative overflow-hidden rounded-[1.75rem] bg-gradient-to-br from-[#2563EB] via-[#1D4ED8] to-[#1E3A8A] p-5 sm:p-7 text-white shadow-[0_14px_34px_rgba(37,99,235,0.22)]">
          {/* Subtle Ambient Highlights */}
          <div className="pointer-events-none absolute -top-20 -right-16 w-64 h-64 rounded-full bg-white/10 blur-2xl" />
          <div className="pointer-events-none absolute -bottom-24 -left-12 w-56 h-56 rounded-full bg-sky-400/15 blur-2xl" />

          <div className="relative z-10 flex flex-col justify-between h-full space-y-5 sm:space-y-6">
            {/* Top Bar */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-blue-100/90 text-xs font-medium">
                  <span>Kekayaan Bersih Kamu</span>
                  <span className="opacity-50">·</span>
                  <span>{new Date().toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })}</span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
                  <h2 className="min-w-0 text-[1.65rem] leading-tight min-[400px]:text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums text-white font-display break-all">
                    {maskVal(netWorth)}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setHideBalances(!hideBalances)}
                    aria-label={hideBalances ? 'Tampilkan saldo' : 'Sembunyikan saldo'}
                    className="w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-white transition-colors shrink-0"
                  >
                    {hideBalances ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                  <div
                    className="min-w-0 flex-1 basis-44"
                    title={`${displayName} · ${userProfile.email}`}
                  >
                    <p className="truncate text-base font-semibold leading-tight text-white">
                      {displayName}
                    </p>
                    <p className="truncate text-sm leading-tight text-blue-100/90">
                      {userProfile.email}
                    </p>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => handleTabNavigate('zero_based', '/app/budget')}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-sm text-[11px] font-semibold text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Calculator className="w-3.5 h-3.5" />
                <span>
                  {Math.abs(unassignedCash) < 1
                    ? 'Semua Dana Terbagi'
                    : unassignedCash > 0
                    ? `Belum Dialokasi: ${hideBalances ? '•••' : formatRupiah(unassignedCash)}`
                    : 'Overbudget'}
                </span>
              </button>
            </div>

            {/* Assets & Monthly Cashflow Summary */}
            <div className="grid grid-cols-3 gap-2 sm:gap-3 py-3 px-3 sm:px-4 rounded-2xl bg-white/10 backdrop-blur-sm border border-white/15">
              <div className="min-w-0">
                <p className="text-[11px] text-blue-100/80 font-medium">{t('dash.totalAssets')}</p>
                <p className="text-sm sm:text-base font-bold text-white tabular-nums truncate mt-0.5">
                  {maskVal(totalAssets)}
                </p>
              </div>
              <div className="min-w-0 border-l border-white/15 pl-3">
                <p className="text-[11px] text-blue-100/80 font-medium">{t('common.income')}</p>
                <p className="text-sm sm:text-base font-bold text-emerald-200 tabular-nums truncate mt-0.5">
                  {maskVal(monthlyIncome, '+')}
                </p>
              </div>
              <div className="min-w-0 border-l border-white/15 pl-3">
                <p className="text-[11px] text-blue-100/80 font-medium">{t('common.expense')}</p>
                <p className="text-sm sm:text-base font-bold text-rose-200 tabular-nums truncate mt-0.5">
                  {maskVal(monthlyExpenses, '-')}
                </p>
              </div>
            </div>

            {/* 4 Circular Quick Actions (Matches Reference Hero Card) */}
            <div className="grid grid-cols-4 gap-2 sm:gap-4 pt-1">
              <button
                type="button"
                onClick={onOpenQuickAdd}
                className="flex min-h-[72px] flex-col items-center justify-center gap-2 group"
              >
                <span className="w-12 h-12 rounded-full bg-white text-[#1D4ED8] flex items-center justify-center shadow-md group-hover:scale-105 transition-transform">
                  <Plus className="w-5 h-5 stroke-[2.5]" />
                </span>
                <span className="text-sm font-semibold text-blue-50">Catat</span>
              </button>

              <button
                type="button"
                onClick={() => handleTabNavigate('accounts_debt', '/app/accounts')}
                className="flex min-h-[72px] flex-col items-center justify-center gap-2 group"
              >
                <span className="w-12 h-12 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center backdrop-blur-sm group-hover:scale-105 transition-transform">
                  <Wallet className="w-5 h-5" />
                </span>
                <span className="text-sm font-semibold text-blue-50">Dompet</span>
              </button>

              <button
                type="button"
                onClick={() => handleTabNavigate('zero_based', '/app/budget')}
                className="flex min-h-[72px] flex-col items-center justify-center gap-2 group"
              >
                <span className="w-12 h-12 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center backdrop-blur-sm group-hover:scale-105 transition-transform">
                  <Calculator className="w-5 h-5" />
                </span>
                <span className="text-sm font-semibold text-blue-50">Anggaran</span>
              </button>

              <button
                type="button"
                onClick={() => handleTabNavigate('reports', '/app/reports')}
                className="flex min-h-[72px] flex-col items-center justify-center gap-2 group"
              >
                <span className="w-12 h-12 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center backdrop-blur-sm group-hover:scale-105 transition-transform">
                  <BarChart3 className="w-5 h-5" />
                </span>
                <span className="text-sm font-semibold text-blue-50">Statistik</span>
              </button>
            </div>
          </div>
        </div>

        {/* Layanan & Modul Grid Card (Right 5 Cols) */}
        <div className="lg:col-span-5 bg-white border border-slate-200/80 rounded-[1.75rem] p-4 sm:p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)] flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Menu & Layanan</h3>
                <p className="text-xs text-slate-500">Akses cepat semua fitur finansial</p>
              </div>
              <button
                type="button"
                onClick={onOpenAiAdvisor}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-[#2563EB] text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{aiName.split(' ')[0]} AI</span>
              </button>
            </div>

            <div className="grid grid-cols-4 gap-x-1 gap-y-2 sm:gap-2.5">
              {shortcutModules.map((mod) => {
                const Icon = mod.icon;
                return (
                  <button
                    key={mod.label}
                    type="button"
                    onClick={() => {
                      if (mod.action) mod.action();
                      else if (mod.path) navigate(mod.path);
                    }}
                    className="flex min-h-[76px] flex-col items-center justify-start gap-1.5 py-2.5 px-0.5 rounded-2xl hover:bg-slate-50 active:bg-slate-100 transition-colors group"
                  >
                    <div
                      className={`w-12 h-12 rounded-2xl ${mod.bg} ${mod.text} flex items-center justify-center group-hover:scale-105 transition-transform shrink-0`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <span className="text-[11px] leading-tight font-semibold text-slate-700 text-center break-words max-w-full">
                      {mod.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Highlight Status Banner (Reference Promo/Status Strip) */}
          <div
            onClick={() => handleTabNavigate('zero_based', '/app/budget')}
            className="rounded-2xl bg-gradient-to-r from-[#1E3A8A] to-[#2563EB] p-4 text-white flex items-center justify-between gap-3 cursor-pointer hover:opacity-95 transition-opacity"
          >
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-blue-200 uppercase tracking-wider">
                Anggaran Semua Uang Ada Tugasnya
              </p>
              <p className="text-sm font-bold truncate mt-0.5">
                {totalBudgetAssigned > 0
                  ? `Terpakai ${Math.min(100, Math.round((totalBudgetSpent / totalBudgetAssigned) * 100))}% dari alokasi`
                  : 'Atur amplop anggaran bulan ini'}
              </p>
            </div>
            <div className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center shrink-0">
              <ChevronRight className="w-5 h-5" />
            </div>
          </div>
        </div>
      </div>

      <BudgetGuard
        transactions={transactions}
        budgetCategories={budgetCategories}
        sinkingFunds={sinkingFunds}
        accountsCount={accounts.length}
        setActiveTab={setActiveTab}
        onOpenQuickAdd={onOpenQuickAdd}
      />

      {/* 4 Clean KPI Cards (2-col Mobile Bento Grid -> 4-col Desktop) */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        {/* Arus Kas Bulan Ini */}
        <div
          onClick={() => handleTabNavigate('transactions', '/app/transactions')}
          className="bg-white border border-slate-200/80 p-3.5 sm:p-5 rounded-2xl shadow-[0_2px_10px_rgba(15,23,42,0.03)] hover:border-blue-300 cursor-pointer transition-all"
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-[11px] sm:text-xs font-semibold text-slate-500 truncate">Arus Kas Bln Ini</span>
            <div className={`p-1.5 sm:p-2 rounded-xl shrink-0 ${netCashFlow >= 0 ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'}`}>
              <Wallet className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </div>
          </div>
          <div className={`text-base sm:text-xl font-extrabold tabular-nums truncate ${netCashFlow >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
            {maskVal(netCashFlow, netCashFlow >= 0 ? '+' : '')}
          </div>
          <p className="text-[11px] text-slate-500 mt-1.5 line-clamp-2">
            Selisih masuk &amp; keluar bulan ini
          </p>
        </div>

        {/* Pos Belum Dialokasi */}
        <div
          onClick={() => handleTabNavigate('zero_based', '/app/budget')}
          className="bg-white border border-slate-200/80 p-3.5 sm:p-5 rounded-2xl shadow-[0_2px_10px_rgba(15,23,42,0.03)] hover:border-blue-300 cursor-pointer transition-all"
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-[11px] sm:text-xs font-semibold text-slate-500 truncate">Belum Dialokasi</span>
            <div className="p-1.5 sm:p-2 rounded-xl bg-blue-50 text-[#2563EB] shrink-0">
              <Calculator className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </div>
          </div>
          <div
            className={`text-base sm:text-xl font-extrabold tabular-nums truncate ${
              Math.abs(unassignedCash) < 1
                ? 'text-emerald-600'
                : unassignedCash > 0
                ? 'text-[#2563EB]'
                : 'text-rose-600'
            }`}
          >
            {maskVal(unassignedCash)}
          </div>
          <p className="text-[11px] text-slate-500 mt-1.5 line-clamp-2">
            {Math.abs(unassignedCash) < 1
              ? 'Semua dana terbagi rapi!'
              : unassignedCash > 0
              ? 'Siap dibagi ke amplop'
              : 'Melebihi saldo kas'}
          </p>
        </div>

        {/* Tagihan Belum Lunas */}
        <div
          onClick={() => handleTabNavigate('bills', '/app/bills')}
          className="bg-white border border-slate-200/80 p-3.5 sm:p-5 rounded-2xl shadow-[0_2px_10px_rgba(15,23,42,0.03)] hover:border-blue-300 cursor-pointer transition-all"
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-[11px] sm:text-xs font-semibold text-slate-500 truncate">
              Tagihan ({unpaidBills.length})
            </span>
            <div className="p-1.5 sm:p-2 rounded-xl bg-rose-50 text-rose-600 shrink-0">
              <AlertCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </div>
          </div>
          <div className="text-base sm:text-xl font-extrabold text-slate-900 tabular-nums truncate">
            {maskVal(totalUnpaidBills)}
          </div>
          <p className="text-[11px] text-slate-500 mt-1.5 line-clamp-2">
            {unpaidBills.length > 0 ? 'Jatuh tempo perlu dibayar' : 'Semua tagihan lunas'}
          </p>
        </div>

        {/* Sinking Funds */}
        <div
          onClick={() => handleTabNavigate('sinking_funds', '/app/goals')}
          className="bg-white border border-slate-200/80 p-3.5 sm:p-5 rounded-2xl shadow-[0_2px_10px_rgba(15,23,42,0.03)] hover:border-blue-300 cursor-pointer transition-all"
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-[11px] sm:text-xs font-semibold text-slate-500 truncate">
              Tabungan ({sinkingFunds.length})
            </span>
            <div className="p-1.5 sm:p-2 rounded-xl bg-emerald-50 text-emerald-600 shrink-0">
              <PiggyBank className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </div>
          </div>
          <div className="text-base sm:text-xl font-extrabold text-slate-900 tabular-nums truncate">
            {maskVal(totalSinkingSaved)}
          </div>
          <p className="text-[11px] text-slate-500 mt-1.5 truncate">
            Target {hideBalances ? '••••' : formatRupiah(totalSinkingTarget)}
          </p>
        </div>
      </div>

      {/* Analytics Row: Bar/Area Statistics + Donut Category Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left 7 Cols: Statistik Arus Kas */}
        <div className="lg:col-span-7 bg-white border border-slate-200/80 rounded-3xl p-5 sm:p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div>
              <h3 className="text-base font-bold text-slate-900">Statistik Arus Kas</h3>
              <p className="text-xs text-slate-500">Pemasukan vs Pengeluaran 6 bulan terakhir</p>
            </div>

            <div className="flex items-center gap-2">
              <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setChartStyle('bar')}
                  className={`px-2.5 py-1 rounded-lg transition-colors ${
                    chartStyle === 'bar' ? 'bg-white text-[#2563EB] shadow-xs' : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  Batang
                </button>
                <button
                  type="button"
                  onClick={() => setChartStyle('area')}
                  className={`px-2.5 py-1 rounded-lg transition-colors ${
                    chartStyle === 'area' ? 'bg-white text-[#2563EB] shadow-xs' : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  Kurva
                </button>
              </div>

              <button
                type="button"
                onClick={() => handleTabNavigate('reports', '/app/reports')}
                className="text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] px-2.5 py-1.5 rounded-lg hover:bg-blue-50 transition-colors whitespace-nowrap"
              >
                Detail →
              </button>
            </div>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {chartStyle === 'bar' ? (
                <BarChart data={cashFlowTrendData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--ut-chart-grid)" vertical={false} />
                  <XAxis dataKey="month" stroke="var(--ut-chart-tick)" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis
                    stroke="var(--ut-chart-tick)"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(val) =>
                      val >= 1000000 ? `${(val / 1000000).toFixed(0)}Jt` : `${Math.round(val / 1000)}rb`
                    }
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--ut-tooltip-bg)',
                      borderColor: 'var(--ut-tooltip-border)',
                      borderRadius: '14px',
                      boxShadow: '0 8px 24px rgba(15,23,42,0.12)',
                      fontSize: '12px',
                      color: 'var(--ut-ink)',
                    }}
                    formatter={(val: number) => formatRupiah(val)}
                  />
                  <Bar dataKey="income" name={t('common.income')} fill="var(--ut-accent)" radius={[6, 6, 0, 0]} maxBarSize={24} />
                  <Bar dataKey="expense" name={t('common.expense')} fill="#94A3B8" radius={[6, 6, 0, 0]} maxBarSize={24} />
                </BarChart>
              ) : (
                <AreaChart data={cashFlowTrendData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <defs>
                    <linearGradient id="cobaltIncomeGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.26} />
                      <stop offset="95%" stopColor="#3B82F6" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="emeraldExpGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10B981" stopOpacity={0.24} />
                      <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--ut-chart-grid)" vertical={false} />
                  <XAxis dataKey="month" stroke="var(--ut-chart-tick)" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis
                    stroke="var(--ut-chart-tick)"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(val) =>
                      val >= 1000000 ? `${(val / 1000000).toFixed(0)}Jt` : `${Math.round(val / 1000)}rb`
                    }
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--ut-tooltip-bg)',
                      borderColor: 'var(--ut-tooltip-border)',
                      borderRadius: '14px',
                      boxShadow: '0 8px 24px rgba(15,23,42,0.12)',
                      fontSize: '12px',
                      color: 'var(--ut-ink)',
                    }}
                    formatter={(val: number) => formatRupiah(val)}
                  />
                  <Area
                    type="monotone"
                    dataKey="income"
                    name={t('common.income')}
                    stroke="#3B82F6"
                    fillOpacity={1}
                    fill="url(#cobaltIncomeGrad)"
                    strokeWidth={2.5}
                  />
                  <Area
                    type="monotone"
                    dataKey="expense"
                    name={t('common.expense')}
                    stroke="#10B981"
                    fillOpacity={1}
                    fill="url(#emeraldExpGrad)"
                    strokeWidth={2.5}
                  />
                </AreaChart>
              )}
            </ResponsiveContainer>
          </div>
        </div>

        {/* Right 5 Cols: Category Donut Breakdown */}
        <div className="lg:col-span-5 bg-white border border-slate-200/80 rounded-[1.75rem] p-4 sm:p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)] flex flex-col justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900">Ringkasan Pengeluaran</h3>
            <p className="text-xs text-slate-500">Distribusi kategori pengeluaran bulan ini</p>
          </div>

          {pieData.length > 0 ? (
            <>
              <div className="relative h-48 w-full flex items-center justify-center my-2">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieData}
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={76}
                      paddingAngle={3}
                      dataKey="value"
                      stroke="none"
                    >
                      {pieData.map((_, index) => (
                        <Cell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--ut-tooltip-bg)',
                        borderColor: 'var(--ut-tooltip-border)',
                        borderRadius: '12px',
                        fontSize: '12px',
                        color: 'var(--ut-ink)',
                      }}
                      formatter={(val: number) => formatRupiah(val)}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Total Keluar
                  </span>
                  <span className="text-xs sm:text-sm font-extrabold text-slate-900 tabular-nums mt-0.5 max-w-[96px] truncate">
                    {hideBalances ? '••••••' : formatRupiah(monthlyExpenses)}
                  </span>
                </div>
              </div>

              <div className="space-y-2 max-h-36 overflow-y-auto custom-scrollbar pr-1 text-xs">
                {pieData.map((item, i) => {
                  const pct = monthlyExpenses > 0 ? Math.round((item.value / monthlyExpenses) * 100) : 0;
                  return (
                    <div key={item.name} className="flex items-center justify-between text-slate-700 py-0.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }}
                        />
                        <span className="truncate font-medium">{item.name}</span>
                        <span className="text-[11px] text-slate-400 tabular-nums shrink-0">({pct}%)</span>
                      </div>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums shrink-0 ml-2">
                        {hideBalances ? '••••' : formatRupiah(item.value)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="py-14 text-center">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-2.5">
                <PieChartIcon className="w-5 h-5" />
              </div>
              <p className="text-xs font-medium text-slate-500">Belum ada catatan pengeluaran bulan ini.</p>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Row: Recent Transactions + Upcoming Bills / Sinking Funds */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Recent Transactions */}
        <div className="lg:col-span-7 bg-white border border-slate-200/80 rounded-3xl p-5 sm:p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">Transaksi Terakhir</h3>
              <p className="text-xs text-slate-500">Aktivitas kas terbaru Kamu</p>
            </div>
            <button
              id="btn-lihat-semua-transaksi"
              type="button"
              onClick={() => handleTabNavigate('transactions', '/app/transactions')}
              className="text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 transition-colors whitespace-nowrap"
            >
              Lihat Semua →
            </button>
          </div>

          {transactions.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              Belum ada transaksi. Tekan tombol <strong className="text-[#2563EB]">+ Catat</strong> untuk memulai.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {transactions.slice(0, 6).map((tx) => {
                const isIncome = tx.type === 'income';
                const isTransfer = tx.type === 'transfer';

                return (
                  <div
                    key={tx.id}
                    onClick={() => handleTabNavigate('transactions', '/app/transactions')}
                    className="flex items-center justify-between gap-3 py-3 hover:bg-slate-50/80 px-2 -mx-2 rounded-2xl transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                          isIncome
                            ? 'bg-emerald-50 text-emerald-600'
                            : isTransfer
                            ? 'bg-blue-50 text-[#2563EB]'
                            : 'bg-rose-50 text-rose-600'
                        }`}
                      >
                        {isIncome ? (
                          <ArrowDownLeft className="w-4 h-4 stroke-[2.25]" />
                        ) : isTransfer ? (
                          <ArrowRightLeft className="w-4 h-4 stroke-[2.25]" />
                        ) : (
                          <ArrowUpRight className="w-4 h-4 stroke-[2.25]" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">{tx.payee}</p>
                        <p className="text-xs text-slate-500 truncate">
                          {tx.category} · {tx.date}
                        </p>
                      </div>
                    </div>

                    <div
                      className={`text-sm font-bold font-mono tabular-nums shrink-0 ${
                        isIncome ? 'text-emerald-600' : isTransfer ? 'text-[#2563EB]' : 'text-slate-900'
                      }`}
                    >
                      {hideBalances
                        ? '••••••'
                        : `${isIncome ? '+' : isTransfer ? '' : '-'}${formatRupiah(Math.abs(tx.amount))}`}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Bills & Sinking Funds Quick Tracker */}
        <div className="lg:col-span-5 bg-white border border-slate-200/80 rounded-[1.75rem] p-4 sm:p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)] space-y-5">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-slate-900">Tagihan Mendatang</h3>
              <button
                type="button"
                onClick={() => handleTabNavigate('bills', '/app/bills')}
                className="text-xs font-semibold text-[#2563EB] hover:underline"
              >
                Kelola
              </button>
            </div>

            {unpaidBills.length === 0 ? (
              <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200/80 text-xs text-emerald-700 font-medium">
                Semua tagihan bulan ini telah lunas!
              </div>
            ) : (
              <div className="space-y-2">
                {unpaidBills.slice(0, 3).map((b) => (
                  <div
                    key={b.id}
                    onClick={() => handleTabNavigate('bills', '/app/bills')}
                    className="flex items-center justify-between gap-2 p-3 rounded-2xl bg-slate-50 hover:bg-slate-100/80 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-800 truncate">{b.name}</p>
                      <p className="text-[11px] text-slate-500">Jatuh tempo tgl {b.dueDate}</p>
                    </div>
                    <span className="text-xs font-bold font-mono text-rose-600 tabular-nums shrink-0">
                      {hideBalances ? '••••' : formatRupiah(b.amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-slate-900">Progres Target Tabungan</h3>
              <button
                type="button"
                onClick={() => handleTabNavigate('sinking_funds', '/app/goals')}
                className="text-xs font-semibold text-[#2563EB] hover:underline"
              >
                Semua Target
              </button>
            </div>

            {sinkingFunds.length === 0 ? (
              <p className="text-xs text-slate-500">Belum ada pos tabungan target.</p>
            ) : (
              <div className="space-y-3">
                {sinkingFunds.slice(0, 3).map((sf) => {
                  const pct = sf.targetAmount > 0 ? Math.min(100, Math.round((sf.currentAmount / sf.targetAmount) * 100)) : 0;
                  return (
                    <div key={sf.id} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800 truncate">{sf.name}</span>
                        <span className="font-mono font-bold text-[#2563EB] tabular-nums">{pct}%</span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#2563EB] transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
