import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Clock3, Loader2, Mail, RefreshCw, Search, Ticket, X, CheckCheck } from 'lucide-react';

type TicketStatus = 'pending' | 'approved' | 'done' | 'rejected';
type ContactTicket = {
  id: string;
  ticketNumber: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  status: TicketStatus;
  adminNote: string;
  createdAt: string;
  updatedAt: string;
  history: { status: TicketStatus; at: string }[];
};

const token = () => localStorage.getItem('admin_token') || localStorage.getItem('adminToken') || '';

const STATUS_LABEL: Record<TicketStatus, string> = {
  pending: 'Pending (Menunggu)',
  approved: 'Approve (Disetujui)',
  done: 'Selesai',
  rejected: 'Ditolak',
};

const STATUS_BADGE: Record<TicketStatus, string> = {
  pending: 'bg-amber-400/15 text-amber-300 border border-amber-400/40',
  approved: 'bg-emerald-400/15 text-emerald-300 border border-emerald-400/40',
  done: 'bg-sky-400/15 text-sky-300 border border-sky-400/40',
  rejected: 'bg-rose-500/15 text-rose-300 border border-rose-500/40',
};

const formatTime = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' }) + ' WIB';
};

export const AdminContactTickets: React.FC = () => {
  const [tickets, setTickets] = useState<ContactTicket[]>([]);
  const [counts, setCounts] = useState({ total: 0, pending: 0, approved: 0, done: 0, rejected: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState<'all' | TicketStatus>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [savingId, setSavingId] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/contact-tickets', {
        headers: { Authorization: `Bearer ${token()}` },
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Gagal memuat tiket kontak.');
      setTickets(data.tickets || []);
      if (data.counts) setCounts(data.counts);
    } catch (e: any) {
      setError(e.message || 'Gagal memuat tiket kontak.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((t) => {
      if (filter !== 'all' && t.status !== filter) return false;
      if (!q) return true;
      return [t.ticketNumber, t.name, t.email, t.subject, t.message]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [tickets, filter, search]);

  const selected = tickets.find((t) => t.id === selectedId) || null;

  const changeStatus = async (ticket: ContactTicket, status: TicketStatus) => {
    setSavingId(ticket.id);
    setError('');
    setNotice('');
    try {
      const res = await fetch(`/api/admin/contact-tickets/${encodeURIComponent(ticket.id)}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` },
        body: JSON.stringify({
          status,
          ...(selectedId === ticket.id ? { adminNote: noteDraft } : {}),
        }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Gagal memperbarui status tiket.');
      setTickets((prev) => prev.map((t) => (t.id === ticket.id ? data.ticket : t)));
      setCounts((prev) => ({
        ...prev,
        [ticket.status]: Math.max(0, (prev as any)[ticket.status] - 1),
        [status]: (prev as any)[status] + 1,
      }));
      setNotice(`Tiket ${ticket.ticketNumber} sekarang ${STATUS_LABEL[status]}.`);
    } catch (e: any) {
      setError(e.message || 'Gagal memperbarui status tiket.');
    } finally {
      setSavingId('');
    }
  };

  const openDetail = (ticket: ContactTicket) => {
    setSelectedId(ticket.id);
    setNoteDraft(ticket.adminNote || '');
  };

  const filterTabs: { key: 'all' | TicketStatus; label: string; count: number }[] = [
    { key: 'all', label: 'Semua', count: counts.total },
    { key: 'pending', label: 'Pending', count: counts.pending },
    { key: 'approved', label: 'Approve', count: counts.approved },
    { key: 'done', label: 'Selesai', count: counts.done },
    { key: 'rejected', label: 'Ditolak', count: counts.rejected },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-white flex items-center gap-2">
            <Ticket className="w-6 h-6 text-rose-400" /> Tiket Kontak
          </h1>
          <p className="text-sm text-stone-400 mt-1">
            Monitoring case dari form kontak. Nomor tiket dibuat otomatis berurutan
            (PU-000001, PU-000002, …). Ubah status manual: Approve, Pending, Selesai, atau Ditolak.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="min-h-[44px] px-4 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-100 text-sm font-bold inline-flex items-center gap-2"
        >
          <RefreshCw className="w-4 h-4" /> Muat Ulang
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {filterTabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilter(tab.key)}
            className={`min-h-[52px] rounded-2xl border px-3 py-2 text-left transition-colors ${
              filter === tab.key
                ? 'border-rose-500 bg-rose-500/10 text-white'
                : 'border-stone-800 bg-stone-900/60 text-stone-300 hover:border-stone-700'
            }`}
          >
            <div className="text-lg font-extrabold leading-none">{tab.count}</div>
            <div className="text-xs font-bold mt-1">{tab.label}</div>
          </button>
        ))}
      </div>

      <label className="flex items-center gap-2 rounded-2xl border border-stone-800 bg-stone-900/60 px-4 min-h-[48px]">
        <Search className="w-4 h-4 text-stone-500 shrink-0" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari nomor tiket, nama, email, atau subjek…"
          className="w-full bg-transparent outline-none text-sm text-stone-100 placeholder:text-stone-500"
        />
      </label>

      {error && <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm">{error}</div>}
      {notice && <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-sm">{notice}</div>}

      {loading ? (
        <div className="flex items-center gap-2 text-stone-400 text-sm py-8">
          <Loader2 className="w-5 h-5 animate-spin" /> Memuat tiket kontak…
        </div>
      ) : visible.length === 0 ? (
        <div className="p-6 rounded-2xl border border-stone-800 text-stone-400 text-sm">
          {tickets.length === 0
            ? 'Belum ada tiket kontak masuk. Tiket pertama akan bernomor PU-000001.'
            : 'Tidak ada tiket yang cocok dengan filter atau pencarian ini.'}
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((t) => (
            <article key={t.id} className="p-4 rounded-2xl border border-stone-800 bg-stone-900/60 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="font-mono font-extrabold text-white">{t.ticketNumber}</span>
                  <span className={`text-[11px] font-bold uppercase px-2 py-1 rounded-full ${STATUS_BADGE[t.status]}`}>
                    {STATUS_LABEL[t.status]}
                  </span>
                </div>
                <span className="text-xs text-stone-500 inline-flex items-center gap-1">
                  <Clock3 className="w-3.5 h-3.5" /> {formatTime(t.createdAt)}
                </span>
              </div>

              <div className="min-w-0">
                <div className="font-bold text-white text-base break-words">{t.subject}</div>
                <div className="text-sm text-stone-300 mt-0.5 break-words">
                  {t.name} ·{' '}
                  <a href={`mailto:${t.email}`} className="text-sky-300 hover:underline inline-flex items-center gap-1">
                    <Mail className="w-3.5 h-3.5" /> {t.email}
                  </a>
                </div>
                <p className="text-sm text-stone-300 leading-relaxed mt-2 whitespace-pre-wrap break-words">
                  {selectedId === t.id ? t.message : t.message.length > 220 ? `${t.message.slice(0, 220)}…` : t.message}
                </p>
              </div>

              {selectedId === t.id && (
                <div className="space-y-3 rounded-xl border border-stone-800 bg-stone-950/60 p-3">
                  <div className="text-xs text-stone-400 space-y-1">
                    <div>Dibuat: {formatTime(t.createdAt)} · Terakhir diubah: {formatTime(t.updatedAt)}</div>
                    {Array.isArray(t.history) && t.history.length > 0 && (
                      <div>
                        Riwayat status:{' '}
                        {t.history.map((h) => `${STATUS_LABEL[h.status] || h.status} (${formatTime(h.at)})`).join(' → ')}
                      </div>
                    )}
                  </div>
                  <label className="block">
                    <span className="text-xs font-bold uppercase tracking-wider text-stone-400">
                      Catatan admin (tersimpan saat status diubah)
                    </span>
                    <textarea
                      rows={2}
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      placeholder="Contoh: sudah dibalas lewat email, menunggu balasan pengguna…"
                      className="mt-1.5 w-full rounded-xl border border-stone-800 bg-stone-900 px-3 py-2.5 text-sm text-stone-100 outline-none focus:border-rose-500"
                    />
                  </label>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={savingId === t.id || t.status === 'approved'}
                  onClick={() => changeStatus(t, 'approved')}
                  className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-sm font-bold inline-flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" /> Approve
                </button>
                <button
                  type="button"
                  disabled={savingId === t.id || t.status === 'pending'}
                  onClick={() => changeStatus(t, 'pending')}
                  className="min-h-[44px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-stone-950 text-sm font-bold inline-flex items-center gap-1.5"
                >
                  <Clock3 className="w-4 h-4" /> Pending
                </button>
                <button
                  type="button"
                  disabled={savingId === t.id || t.status === 'done'}
                  onClick={() => changeStatus(t, 'done')}
                  className="min-h-[44px] px-4 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-sm font-bold inline-flex items-center gap-1.5"
                >
                  <CheckCheck className="w-4 h-4" /> Selesai
                </button>
                <button
                  type="button"
                  disabled={savingId === t.id || t.status === 'rejected'}
                  onClick={() => changeStatus(t, 'rejected')}
                  className="min-h-[44px] px-4 rounded-xl bg-stone-800 hover:bg-rose-600 disabled:opacity-40 text-stone-100 text-sm font-bold inline-flex items-center gap-1.5"
                >
                  <X className="w-4 h-4" /> Tolak
                </button>
                <button
                  type="button"
                  onClick={() => (selectedId === t.id ? setSelectedId('') : openDetail(t))}
                  className="min-h-[44px] px-4 rounded-xl border border-stone-700 text-stone-200 text-sm font-bold"
                >
                  {selectedId === t.id ? 'Tutup Detail' : 'Detail'}
                </button>
                {savingId === t.id && <Loader2 className="w-5 h-5 animate-spin text-stone-400 self-center" />}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
