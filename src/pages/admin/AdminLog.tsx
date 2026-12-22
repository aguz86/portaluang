import React, { useEffect, useMemo, useState } from 'react';
import { ScrollText, RefreshCw, Search } from 'lucide-react';

// Menu Log admin: halaman mana saja yang error (server + client).
// Read-only, tanpa secret: pesan sudah disanitasi server (sanitizeErrorText).
interface LogItem {
  id: string; integration?: string; severity?: string; action?: string;
  message?: string; status?: string; occurrences?: number;
  firstSeenAt?: string; lastSeenAt?: string;
}
const fmt = (iso?: string) => iso ? new Date(iso).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) + ' WIB' : '-';
const pageOf = (l: LogItem) => {
  const m = `${l.action || ''} ${l.message || ''}`.match(/(\/[a-z0-9\-_/]*)/i);
  return m ? m[1] : (l.integration || 'server');
};
import { AdminLogWebtools } from './AdminLogWebtools';
export const AdminLog: React.FC = () => {
  const [logs, setLogs] = useState<LogItem[]>([]);
  const [filter, setFilter] = useState('semua');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const load = async () => {
    setLoading(true); setErr('');
    try {
      const token = localStorage.getItem('adminToken') || '';
      const res = await fetch('/api/admin/error-monitor', { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setLogs(Array.isArray(data?.logs) ? data.logs : Array.isArray(data?.errors) ? data.errors : []);
    } catch (e: any) { setErr(e?.message || 'Gagal memuat log'); }
    setLoading(false);
  };
  useEffect(() => { load(); }, []);
  const pages = useMemo(() => ['semua', ...Array.from(new Set(logs.map(pageOf))).sort()], [logs]);
  const shown = logs.filter(l => (filter === 'semua' || pageOf(l) === filter)
    && (!q || `${pageOf(l)} ${l.message || ''} ${l.action || ''}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <div className="p-4 sm:p-6 space-y-4" style={{ fontFamily: "'Microsoft YaHei', sans-serif" }}>
      <div className="flex flex-wrap items-center gap-3">
        <ScrollText className="w-6 h-6 text-[#2563EB]" />
        <h1 className="text-xl font-bold">Log Error Halaman</h1>
        <span className="text-sm opacity-70">{shown.length} dari {logs.length} log</span>
        <button onClick={load} className="ml-auto min-h-11 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white inline-flex items-center gap-2">
          <RefreshCw className="w-4 h-4" /> Muat Ulang
        </button>
      </div>
      <div className="flex flex-wrap gap-3">
        <label className="text-sm">Halaman
          <select value={filter} onChange={e => setFilter(e.target.value)} className="ml-2 min-h-11 rounded-lg border px-3 bg-stone-900 text-stone-100">
            {pages.map(p => <option key={p} value={p}>{p === 'semua' ? 'Semua halaman' : p}</option>)}
          </select>
        </label>
        <label className="text-sm inline-flex items-center gap-2"><Search className="w-4 h-4" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari pesan error" className="min-h-11 rounded-lg border px-3 bg-stone-900 text-stone-100" />
        </label>
      </div>
      {err && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300"><span>Gagal memuat: {err}</span><button onClick={load} className="min-h-11 rounded-lg bg-[#2563EB] px-4 font-bold text-white hover:bg-[#1D4ED8]">Coba Lagi</button></div>}
      {loading ? <p aria-busy="true" className="text-sm opacity-70">Memuat log…</p> : shown.length === 0 ? (
        <p className="text-sm opacity-70">Tidak ada error tercatat untuk filter ini. Bagus.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead><tr className="text-left border-b">
              <th className="p-3">Waktu terakhir</th><th className="p-3">Halaman / Route</th>
              <th className="p-3">Pesan</th><th className="p-3">Status</th><th className="p-3">Kejadian</th>
            </tr></thead>
            <tbody>{shown.map(l => (
              <tr key={l.id} className="border-b last:border-0 align-top">
                <td className="p-3 whitespace-nowrap">{fmt(l.lastSeenAt || l.firstSeenAt)}</td>
                <td className="p-3 break-all">{pageOf(l)}</td>
                <td className="p-3 break-words">{l.message || l.action || '-'}</td>
                <td className="p-3">{l.status === 'resolved' ? 'Selesai' : 'Terbuka'} · {l.severity || 'error'}</td>
                <td className="p-3">{l.occurrences ?? 1}×</td>
              </tr>))}
            </tbody>
          </table>
        </div>
      )}
      <AdminLogWebtools />
    </div>
  );
};
