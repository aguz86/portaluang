import React, { useState } from 'react';
import { jakartaMonthStr } from '../utils/format';
import { Account, Investment, NetWorthSnapshot, formatRupiah } from '../types';
import { TrendingUp, Plus, Trash2 } from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';

interface NetWorthViewProps {
  accounts: Account[];
  investments?: Investment[];
  marketPrices?: Record<string, { price: number; loading: boolean }>;
  snapshots: NetWorthSnapshot[];
  onAddSnapshot: (snapshot: Omit<NetWorthSnapshot, 'id'>) => void;
  onDeleteSnapshot: (id: string) => void;
}

export const NetWorthView: React.FC<NetWorthViewProps> = ({
  accounts,
  investments = [],
  marketPrices = {},
  snapshots,
  onAddSnapshot,
  onDeleteSnapshot,
}) => {
  const [notes, setNotes] = useState('');

  const investmentValue = investments.reduce((sum, inv) => {
    const price = inv.ticker && marketPrices[inv.ticker]?.price ? marketPrices[inv.ticker].price : inv.averageBuyPrice;
    return sum + inv.quantity * price * (inv.category === 'saham' ? 100 : 1);
  }, 0);
  const totalAssets = accounts
    .filter((a) => a.category === 'asset')
    .reduce((sum, a) => sum + a.balance, 0) + investmentValue;

  const totalLiabilities = accounts
    .filter((a) => a.category === 'liability')
    .reduce((sum, a) => sum + a.balance, 0);

  const currentNetWorth = totalAssets - totalLiabilities;

  const handleLogSnapshot = () => {
    const todayYYYYMM = jakartaMonthStr();
    onAddSnapshot({
      date: todayYYYYMM,
      totalAssets,
      totalLiabilities,
      netWorth: currentNetWorth,
      notes: notes.trim() || undefined,
    });
    setNotes('');
  };

  const sortedSnapshots = [...snapshots].sort((a, b) => a.date.localeCompare(b.date));

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Top Banner */}
      <div className="bg-white border border-slate-200/80 p-5 sm:p-6 rounded-3xl shadow-[0_2px_10px_rgba(15,23,42,0.03)] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <TrendingUp className="w-5 h-5 text-[#2563EB]" />
            <h2 className="text-xl font-bold text-slate-900">Kekayaan Bersih (Net Worth)</h2>
          </div>
          <p className="text-xs text-slate-500 max-w-2xl">
            Pantau pertumbuhan kekayaan bersih kamu dari waktu ke waktu dengan mencatat rekap bulanan total aset dikurangi kewajiban.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
          <label htmlFor="networth-notes" className="sr-only">Catatan rekap bulanan (opsional)</label>
          <input
            id="networth-notes"
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Catatan snapshot (opsional)..."
            className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB] w-full sm:w-52"
          />
          <button
            type="button"
            onClick={handleLogSnapshot}
            className="px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shadow-sm shadow-blue-600/20 w-full sm:w-auto"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Catat Rekap Bulanan</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200/80 p-5 rounded-2xl shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
          <span className="text-xs text-slate-500 font-semibold">Total Bank &amp; Simpanan</span>
          <div className="text-2xl font-extrabold text-emerald-600 font-mono tabular-nums mt-1">
            {formatRupiah(totalAssets)}
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 p-5 rounded-2xl shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
          <span className="text-xs text-slate-500 font-semibold">Total Utang</span>
          <div className="text-2xl font-extrabold text-rose-600 font-mono tabular-nums mt-1">
            {formatRupiah(totalLiabilities)}
          </div>
        </div>

        <div className="bg-gradient-to-br from-[#2563EB] to-[#1E3A8A] p-5 rounded-2xl shadow-md text-white">
          <span className="text-xs text-blue-100 font-semibold">Kekayaan Bersih Saat Ini</span>
          <div className="text-2xl font-extrabold font-mono tabular-nums mt-1">
            {formatRupiah(currentNetWorth)}
          </div>
        </div>
      </div>

      {/* Area Chart */}
      <div className="bg-white border border-slate-200/80 rounded-3xl p-5 sm:p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)] space-y-4">
        <h3 className="font-bold text-slate-900 text-base">Tren Pertumbuhan Kekayaan Bersih</h3>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={sortedSnapshots} margin={{ top: 10, right: 10, left: -14, bottom: 0 }}>
              <defs>
                <linearGradient id="nwCobaltGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#2563EB" stopOpacity={0.25} />
                  <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis dataKey="date" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
              <YAxis
                stroke="#64748B"
                fontSize={11}
                tickLine={false}
                axisLine={false}
                tickFormatter={(val) =>
                  val >= 1000000 ? `${(val / 1000000).toFixed(0)}Jt` : `${Math.round(val / 1000)}rb`
                }
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  borderColor: '#E2E8F0',
                  borderRadius: '14px',
                  boxShadow: '0 8px 24px rgba(15,23,42,0.08)',
                  fontSize: '12px',
                  color: '#0F172A',
                }}
                formatter={(val: number) => formatRupiah(val)}
              />
              <Area
                type="monotone"
                dataKey="netWorth"
                name="Kekayaan Bersih"
                stroke="#2563EB"
                fillOpacity={1}
                fill="url(#nwCobaltGrad)"
                strokeWidth={2.5}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Snapshot Table */}
      <div className="bg-white border border-slate-200/80 rounded-3xl overflow-hidden shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
        <div className="p-5 bg-slate-50/70 border-b border-slate-200/70">
          <h3 className="font-bold text-slate-900 text-sm">Riwayat catatan kekayaan</h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-blue-50 text-[#1E3A8A] font-bold uppercase text-[13px] tracking-wide border-b-2 border-blue-200">
              <tr>
                <th className="py-3 px-4">Bulan</th>
                <th className="py-3 px-4 bg-emerald-50 text-emerald-700">Total Aset</th>
                <th className="py-3 px-4 bg-rose-50 text-rose-700">Total Utang</th>
                <th className="py-3 px-4 bg-blue-100">Kekayaan Bersih</th>
                <th className="py-3 px-4">Catatan</th>
                <th className="py-3 px-4 text-center bg-rose-50 text-rose-700">Hapus</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {sortedSnapshots.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50 transition-colors">
                  <td className="py-3 px-4 font-mono font-bold text-slate-900 tabular-nums">{s.date}</td>
                  <td className="py-3 px-4 font-mono text-emerald-600 tabular-nums">{formatRupiah(s.totalAssets)}</td>
                  <td className="py-3 px-4 font-mono text-rose-600 tabular-nums">{formatRupiah(s.totalLiabilities)}</td>
                  <td className="py-3 px-4 font-mono font-extrabold text-[#2563EB] tabular-nums">
                    {formatRupiah(s.netWorth)}
                  </td>
                  <td className="py-3 px-4 text-slate-500">{s.notes || '—'}</td>
                  <td className="py-3 px-4 text-center">
                    <button
                      type="button"
                      onClick={() => onDeleteSnapshot(s.id)}
                      className="w-8 h-8 inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                      title="Hapus Snapshot"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
