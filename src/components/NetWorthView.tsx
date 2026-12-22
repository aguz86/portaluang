import React, { useId, useMemo, useRef, useState } from 'react';
import { jakartaMonthStr } from '../utils/format';
import { computeNetWorth } from '../utils/netWorth';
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

const cleanText = (value: unknown, cap: number): string => {
  if (typeof value !== 'string') return '';
  const cleaned = value.normalize('NFKC').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
  return [...cleaned].slice(0, cap).join('');
};

// Nominal snapshot bisa string tergrup dari payload lama; boolean/hex/
// notasi ilmiah bukan nominal. Kekayaan bersih boleh negatif.
const cleanSignedAmount = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const text = value.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g, '').trim().replace(/^(?:rp|idr)\s*/i, '');
  if (!/^-?\d{1,3}(?:[.,]\d{3})*(?:[.,]00)?$|^-?\d+(?:[.,]00)?$/.test(text)) return null;
  const parsed = Number(text.replace(/[.,]00$/, '').replace(/[.,]/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
};

// Tanggal snapshot sah hanya YYYY-MM (atau YYYY-MM-DD lama) bulan nyata,
// tidak masa depan: "2026-13"/"9999-12" korup tidak masuk grafik.
const cleanMonth = (value: unknown, currentMonth: string): string => {
  if (typeof value !== 'string') return '';
  const match = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(value.normalize('NFKC').trim());
  if (!match) return '';
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (year < 2000 || month < 1 || month > 12) return '';
  const normalized = `${match[1]}-${match[2]}`;
  return normalized <= currentMonth ? normalized : '';
};

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const monthLabel = (month: string): string => `${MONTH_LABELS[Number(month.slice(5, 7)) - 1] || ''} ${month.slice(0, 4)}`;

// Sumbu Y bertanda benar: -2jt bukan "-2000rb", 999.999 bukan "1000rb".
const compactAxis = (value: unknown): string => {
  const amount = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  const trim = (n: number) => n.toFixed(1).replace(/\.0$/, '').replace('.', ',');
  if (abs >= 999_950_000) return `${sign}${trim(abs / 1_000_000_000)}M`;
  if (abs >= 999_950) return `${sign}${trim(abs / 1_000_000)}Jt`;
  if (abs >= 1_000) return `${sign}${trim(abs / 1_000)}rb`;
  return `${sign}${Math.round(abs)}`;
};

export const NetWorthView: React.FC<NetWorthViewProps> = ({
  accounts,
  investments = [],
  marketPrices = {},
  snapshots,
  onAddSnapshot,
  onDeleteSnapshot,
}) => {
  const [notes, setNotes] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState('');
  const lastLogRef = useRef('');
  const gradientId = `nwGrad-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

  const computed = computeNetWorth(
    Array.isArray(accounts) ? accounts : [],
    Array.isArray(investments) ? investments : [],
    marketPrices && typeof marketPrices === 'object' ? marketPrices : {},
  );
  const totalAssets = cleanSignedAmount(computed.totalAssets) ?? 0;
  const totalLiabilities = Math.max(0, cleanSignedAmount(computed.totalLiabilities) ?? 0);
  const currentNetWorth = cleanSignedAmount(computed.netWorth) ?? (totalAssets - totalLiabilities);

  const handleLogSnapshot = () => {
    const todayYYYYMM = jakartaMonthStr();
    const cleanNotes = cleanText(notes, 200);
    // Dobel klik/Enter di tick sama tidak mencatat rekap dua kali.
    const signature = `${todayYYYYMM}|${totalAssets}|${totalLiabilities}|${currentNetWorth}|${cleanNotes}`;
    if (lastLogRef.current === signature) return;
    lastLogRef.current = signature;
    window.setTimeout(() => { if (lastLogRef.current === signature) lastLogRef.current = ''; }, 1500);
    onAddSnapshot({
      date: todayYYYYMM,
      totalAssets,
      totalLiabilities,
      netWorth: currentNetWorth,
      notes: cleanNotes || undefined,
    });
    setNotes('');
  };

  // Baris korup disaring, bulan sama terakhir menang, maks 60 bulan.
  const sortedSnapshots = useMemo(() => {
    const currentMonth = jakartaMonthStr();
    const byMonth = new Map<string, NetWorthSnapshot & { label: string }>();
    for (const row of Array.isArray(snapshots) ? snapshots : []) {
      if (!row || typeof row !== 'object') continue;
      const date = cleanMonth(row.date, currentMonth);
      if (!date) continue;
      const assets = Math.max(0, cleanSignedAmount(row.totalAssets) ?? 0);
      const liabilities = Math.max(0, cleanSignedAmount(row.totalLiabilities) ?? 0);
      byMonth.set(date, {
        id: typeof row.id === 'string' && row.id.trim() ? row.id : date,
        date,
        label: monthLabel(date),
        totalAssets: assets,
        totalLiabilities: liabilities,
        netWorth: cleanSignedAmount(row.netWorth) ?? (assets - liabilities),
        notes: cleanText(row.notes, 200) || undefined,
      });
    }
    return [...byMonth.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-60);
  }, [snapshots]);

  const latest = sortedSnapshots[sortedSnapshots.length - 1];

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Top Banner */}
      <div className="bg-white border border-slate-200/80 p-5 sm:p-6 rounded-3xl shadow-[0_2px_10px_rgba(15,23,42,0.03)] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <TrendingUp className="w-5 h-5 text-[#2563EB]" aria-hidden="true" />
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
            autoComplete="off"
            maxLength={220}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.repeat && !e.isComposing) handleLogSnapshot(); }}
            placeholder="Catatan snapshot (opsional)..."
            className="bg-slate-50 border border-slate-200 rounded-xl px-4 min-h-11 text-base sm:text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB] w-full sm:w-52"
          />
          <button
            type="button"
            onClick={handleLogSnapshot}
            className="px-4 min-h-11 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-bold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shadow-sm shadow-blue-600/20 w-full sm:w-auto"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
            <span>Catat Rekap Bulanan</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200/80 p-5 rounded-2xl shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
          <span className="text-xs text-slate-500 font-semibold">Total Bank &amp; Simpanan</span>
          <div className="text-2xl font-extrabold text-emerald-600 font-mono tabular-nums mt-1 break-words">
            {formatRupiah(totalAssets)}
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 p-5 rounded-2xl shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
          <span className="text-xs text-slate-500 font-semibold">Total Utang</span>
          <div className="text-2xl font-extrabold text-rose-600 font-mono tabular-nums mt-1 break-words">
            {formatRupiah(totalLiabilities)}
          </div>
        </div>

        <div className="bg-gradient-to-br from-[#2563EB] to-[#1E3A8A] p-5 rounded-2xl shadow-md text-white">
          <span className="text-xs text-blue-100 font-semibold">Kekayaan Bersih Saat Ini</span>
          <div className="text-2xl font-extrabold font-mono tabular-nums mt-1 break-words">
            {formatRupiah(currentNetWorth)}
          </div>
        </div>
      </div>

      {/* Area Chart */}
      <div className="bg-white border border-slate-200/80 rounded-3xl p-5 sm:p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)] space-y-4">
        <h3 className="font-bold text-slate-900 text-base">Tren Pertumbuhan Kekayaan Bersih</h3>
        {sortedSnapshots.length === 0 ? (
          <p className="text-sm text-slate-500 py-10 text-center">Belum ada rekap bulanan. Tekan Catat Rekap Bulanan untuk mulai memantau tren.</p>
        ) : (
          <div
            className="h-64 w-full"
            role="img"
            aria-label={`Grafik kekayaan bersih ${sortedSnapshots.length} bulan, terakhir ${latest ? `${latest.label} ${formatRupiah(latest.netWorth)}` : ''}`}
          >
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={sortedSnapshots} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563EB" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="label" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} minTickGap={24} interval="preserveStartEnd" />
                <YAxis
                  stroke="#64748B"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  width={52}
                  tickFormatter={compactAxis}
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
                  formatter={(val: number) => formatRupiah(cleanSignedAmount(val) ?? 0)}
                />
                <Area
                  type="monotone"
                  dataKey="netWorth"
                  name="Kekayaan Bersih"
                  stroke="#2563EB"
                  fillOpacity={1}
                  fill={`url(#${gradientId})`}
                  strokeWidth={2.5}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Snapshot Table */}
      <div className="bg-white border border-slate-200/80 rounded-3xl overflow-hidden shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
        <div className="p-5 bg-slate-50/70 border-b border-slate-200/70">
          <h3 className="font-bold text-slate-900 text-sm">Riwayat catatan kekayaan</h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="bg-blue-50 text-[#1E3A8A] font-bold uppercase text-[13px] tracking-wide border-b-2 border-blue-200">
              <tr>
                <th scope="col" className="py-3 px-4">Bulan</th>
                <th scope="col" className="py-3 px-4 bg-emerald-50 text-emerald-700">Total Aset</th>
                <th scope="col" className="py-3 px-4 bg-rose-50 text-rose-700">Total Utang</th>
                <th scope="col" className="py-3 px-4 bg-blue-100">Kekayaan Bersih</th>
                <th scope="col" className="py-3 px-4">Catatan</th>
                <th scope="col" className="py-3 px-4 text-center bg-rose-50 text-rose-700">Hapus</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {sortedSnapshots.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 px-4 text-center text-sm text-slate-500">Belum ada catatan kekayaan.</td>
                </tr>
              )}
              {sortedSnapshots.map((s) => (
                <tr key={`${s.date}-${s.id}`} className="hover:bg-slate-50 transition-colors">
                  <td className="py-3 px-4 font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">{s.label}</td>
                  <td className="py-3 px-4 font-mono text-emerald-600 tabular-nums whitespace-nowrap">{formatRupiah(s.totalAssets)}</td>
                  <td className="py-3 px-4 font-mono text-rose-600 tabular-nums whitespace-nowrap">{formatRupiah(s.totalLiabilities)}</td>
                  <td className="py-3 px-4 font-mono font-extrabold text-[#2563EB] tabular-nums whitespace-nowrap">
                    {formatRupiah(s.netWorth)}
                  </td>
                  <td className="py-3 px-4 text-slate-500 break-words max-w-[220px]">{s.notes || '—'}</td>
                  <td className="py-3 px-4 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        // Dua langkah: klik pertama meminta yakin, kedua menghapus.
                        if (confirmDeleteId !== s.id) { setConfirmDeleteId(s.id); return; }
                        setConfirmDeleteId('');
                        onDeleteSnapshot(s.id);
                      }}
                      onBlur={() => { if (confirmDeleteId === s.id) setConfirmDeleteId(''); }}
                      className={`min-w-11 min-h-11 px-2 inline-flex items-center justify-center rounded-lg transition-colors font-bold ${confirmDeleteId === s.id ? 'bg-rose-600 text-white hover:bg-rose-700' : 'text-slate-500 hover:text-rose-600 hover:bg-rose-50'}`}
                      title={confirmDeleteId === s.id ? 'Klik lagi untuk benar-benar menghapus' : 'Hapus Snapshot'}
                      aria-label={confirmDeleteId === s.id ? `Klik lagi untuk menghapus snapshot ${s.label}` : `Hapus snapshot ${s.label}`}
                    >
                      {confirmDeleteId === s.id ? <span className="text-xs">Yakin?</span> : <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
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
