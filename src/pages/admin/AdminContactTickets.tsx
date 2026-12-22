import React, { useCallback, useMemo, useState } from 'react';
import { AdminRealtimeBadge, useAdminRealtime } from './AdminRealtime';
import { Check, Clock3, Loader2, Mail, RefreshCw, Search, Ticket, X, CheckCheck, Plus, Trash2, ArrowUp, ArrowDown, Save, ListChecks, Send, MessageSquareReply } from 'lucide-react';

type TicketStatus = 'pending' | 'approved' | 'done' | 'rejected';
type SubjectOption = { label: string; labelEn: string };
const toSubjectOption = (item: any): SubjectOption =>
  typeof item === 'string'
    ? { label: item, labelEn: item }
    : { label: String(item?.label || ''), labelEn: String(item?.labelEn || item?.label || '') };
type ContactTicket = {
  id: string;
  ticketNumber: string;
  name: string;
  email: string;
  subject: string;
  subjectEn?: string;
  message: string;
  status: TicketStatus;
  adminNote: string;
  replies?: { id: string; message: string; at: string }[];
  createdAt: string;
  updatedAt: string;
  history: { status: TicketStatus; at: string }[];
  lang?: 'id' | 'en';
  notifications?: { kind: string; channel: string; success: boolean; notConfigured?: boolean; status?: TicketStatus; at: string }[];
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
  const [replyDraft, setReplyDraft] = useState('');
  const [replyStatus, setReplyStatus] = useState<'' | TicketStatus>('');
  const [replyingId, setReplyingId] = useState('');
  const [savingId, setSavingId] = useState('');
  const [subjects, setSubjects] = useState<SubjectOption[]>([]);
  const [defaultSubjects, setDefaultSubjects] = useState<SubjectOption[]>([]);
  const [subjectsCustomized, setSubjectsCustomized] = useState(false);
  const [newSubject, setNewSubject] = useState('');
  const [newSubjectEn, setNewSubjectEn] = useState('');
  const [savingSubjects, setSavingSubjects] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/contact-tickets', {
        headers: { Authorization: `Bearer ${token()}` },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Gagal memuat tiket kontak.');
      setLoadFailed(false);
      setTickets(Array.isArray(data.tickets) ? data.tickets.filter((t: any) => t && typeof t.id === 'string') : []);
      if (data.counts) setCounts(data.counts);
      if (Array.isArray(data.subjects)) setSubjects(data.subjects.map(toSubjectOption).filter((x: SubjectOption) => x.label));
      if (Array.isArray(data.defaultSubjects)) setDefaultSubjects(data.defaultSubjects.map(toSubjectOption).filter((x: SubjectOption) => x.label));
      setSubjectsCustomized(Boolean(data.subjectsCustomized));
    } catch (e: any) {
      setLoadFailed(true);
      setError(e.message || 'Gagal memuat tiket kontak.');
    } finally {
      setLoading(false);
    }
  }, []);

  const realtime = useAdminRealtime(load);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((t) => {
      if (filter !== 'all' && t.status !== filter) return false;
      if (!q) return true;
      return [t.ticketNumber, t.name, t.email, t.subject, t.message].map((x) => String(x || ''))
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
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success || !data.ticket) throw new Error(data?.error || 'Gagal memperbarui status tiket.');
      setTickets((prev) => prev.map((t) => (t.id === ticket.id ? data.ticket : t)));
      setCounts((prev) => ({
        ...prev,
        [ticket.status]: Math.max(0, (prev as any)[ticket.status] - 1),
        [status]: (prev as any)[status] + 1,
      }));
      const mail = data.notifications?.userEmail;
      setNotice(
        `Tiket ${ticket.ticketNumber} sekarang ${STATUS_LABEL[status]}.` +
        (mail === 'sent' ? ' Email update status terkirim ke pengguna.'
          : mail === 'skipped' ? ' Email update belum terkirim: layanan email belum dikonfigurasi.'
          : mail === 'failed' ? ' Email update status gagal terkirim, periksa konfigurasi email.'
          : ''),
      );
    } catch (e: any) {
      setError(e.message || 'Gagal memperbarui status tiket.');
    } finally {
      setSavingId('');
    }
  };

  const sendReply = async (ticket: ContactTicket) => {
    const message = replyDraft.trim();
    if (message.length < 5 || replyingId) return;
    setReplyingId(ticket.id);
    setError('');
    setNotice('');
    try {
      const clientRequestId =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `reply-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      const res = await fetch(`/api/admin/contact-tickets/${encodeURIComponent(ticket.id)}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` },
        body: JSON.stringify({
          message,
          clientRequestId,
          ...(replyStatus ? { status: replyStatus } : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success || !data.ticket) throw new Error(data?.error || 'Gagal mengirim balasan.');
      setTickets((prev) => prev.map((t) => (t.id === ticket.id ? data.ticket : t)));
      if (replyStatus && replyStatus !== ticket.status) {
        setCounts((prev) => ({
          ...prev,
          [ticket.status]: Math.max(0, (prev as any)[ticket.status] - 1),
          [replyStatus]: (prev as any)[replyStatus] + 1,
        }));
      }
      setReplyDraft('');
      setReplyStatus('');
      const mail = data.notifications?.userEmail;
      setNotice(
        `Balasan tiket ${ticket.ticketNumber} tersimpan dan tampil untuk pengguna di halaman kontak.` +
        (data.duplicate ? ' Balasan yang sama tidak dikirim ulang.'
          : mail === 'sent' ? ' Email balasan terkirim ke pengguna.'
          : mail === 'skipped' ? ' Email balasan belum terkirim: layanan email belum dikonfigurasi, pengguna tetap bisa membaca balasan di halaman kontak.'
          : mail === 'failed' ? ' Email balasan gagal terkirim, pengguna tetap bisa membaca balasan di halaman kontak.'
          : ''),
      );
    } catch (e: any) {
      setError(e.message || 'Gagal mengirim balasan.');
    } finally {
      setReplyingId('');
    }
  };

  const saveSubjects = async (next: SubjectOption[]) => {
    if (loadFailed) { setError('Daftar subjek belum termuat. Muat ulang dulu sebelum menyimpan agar daftar asli di database tidak tertimpa.'); return; }
    const cleaned = next
      .map((x) => ({ label: x.label.trim(), labelEn: x.labelEn.trim() || x.label.trim() }))
      .filter((x) => x.label.length >= 3 && x.label.toLowerCase() !== 'lainnya' && x.label.toLowerCase() !== 'other');
    if (!cleaned.length) { setError('Daftar subjek minimal 1 pilihan (selain Lainnya).'); return; }
    setSavingSubjects(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/contact-tickets/subjects', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` },
        body: JSON.stringify({ subjects: cleaned }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Gagal menyimpan daftar subjek.');
      setSubjects(Array.isArray(data.subjects) ? data.subjects.map(toSubjectOption) : cleaned);
      setSubjectsCustomized(true);
      setNotice('Daftar subjek kontak (ID & EN) tersimpan di Supabase dan langsung berlaku di halaman kontak. Pilihan Lainnya/Other selalu ada otomatis.');
    } catch (e: any) {
      setError(e.message || 'Gagal menyimpan daftar subjek.');
    } finally {
      setSavingSubjects(false);
    }
  };

  const moveSubject = (index: number, dir: -1 | 1) => {
    const next = [...subjects];
    const target = index + dir;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setSubjects(next);
  };

  const openDetail = (ticket: ContactTicket) => {
    setSelectedId(ticket.id);
    setNoteDraft(ticket.adminNote || '');
    setReplyDraft('');
    setReplyStatus('');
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
      <AdminRealtimeBadge lastUpdated={realtime.lastUpdated} refreshing={realtime.refreshing} onRefresh={realtime.refreshNow} intervalSeconds={realtime.intervalSeconds} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-white flex items-center gap-2">
            <Ticket className="w-6 h-6 text-[#2563EB]" /> Tiket Kontak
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
            aria-pressed={filter === tab.key}
            className={`min-h-[52px] rounded-2xl border px-3 py-2 text-left transition-colors ${
              filter === tab.key
                ? 'border-[#2563EB] bg-[#2563EB]/10 text-white'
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
          aria-label="Cari tiket kontak"
          placeholder="Cari nomor tiket, nama, email, atau subjek…"
          className="w-full bg-transparent outline-none text-base sm:text-sm text-stone-100 placeholder:text-stone-500"
        />
      </label>

      <section className="p-4 rounded-2xl border border-stone-800 bg-stone-900/60 space-y-3">
        <div>
          <h2 className="text-base font-extrabold text-white flex items-center gap-2">
            <ListChecks className="w-5 h-5 text-[#2563EB]" /> Daftar Subjek Kontak (Custom Admin)
          </h2>
          <p className="text-xs text-stone-400 mt-1 leading-relaxed">
            Pilihan subjek dwibahasa di halaman kontak: kolom pertama Bahasa Indonesia, kolom kedua English (mode EN).
            Tambah, ubah, urutkan, atau hapus lalu simpan — tersimpan di Supabase dan langsung berlaku live.
            Pilihan <b className="text-stone-200">Lainnya / Other</b> selalu ada otomatis dengan isian bebas dan tidak bisa dihapus.
            {subjectsCustomized ? ' Saat ini memakai daftar custom admin.' : ' Saat ini memakai daftar bawaan.'}
          </p>
        </div>
        <div className="space-y-2">
          {subjects.map((item, index) => (
            <div key={index} className="flex items-center gap-2">
              <span className="text-xs font-bold text-stone-500 w-6 text-right shrink-0">{index + 1}.</span>
              <input
                value={item.label}
                maxLength={80}
                onChange={(e) => setSubjects((prev) => prev.map((x, i) => (i === index ? { ...x, label: e.target.value } : x)))}
                aria-label={`Subjek Indonesia ${index + 1}`}
                placeholder="Subjek (ID)"
                className="flex-1 min-w-0 min-h-[44px] rounded-xl border border-stone-800 bg-stone-950 px-3 text-base sm:text-sm text-stone-100 outline-none focus:border-[#2563EB]"
              />
              <input
                value={item.labelEn}
                maxLength={80}
                onChange={(e) => setSubjects((prev) => prev.map((x, i) => (i === index ? { ...x, labelEn: e.target.value } : x)))}
                aria-label={`Subject English ${index + 1}`}
                placeholder="Subject (EN)"
                className="flex-1 min-w-0 min-h-[44px] rounded-xl border border-stone-800 bg-stone-950 px-3 text-base sm:text-sm text-stone-100 outline-none focus:border-[#2563EB]"
              />
              <button type="button" aria-label={`Naikkan subjek ${item.label || index + 1}`} onClick={() => moveSubject(index, -1)} disabled={index === 0}
                className="min-h-[44px] min-w-[44px] rounded-xl bg-stone-800 hover:bg-stone-700 disabled:opacity-30 text-stone-100 inline-flex items-center justify-center">
                <ArrowUp className="w-4 h-4" />
              </button>
              <button type="button" aria-label={`Turunkan subjek ${item.label || index + 1}`} onClick={() => moveSubject(index, 1)} disabled={index === subjects.length - 1}
                className="min-h-[44px] min-w-[44px] rounded-xl bg-stone-800 hover:bg-stone-700 disabled:opacity-30 text-stone-100 inline-flex items-center justify-center">
                <ArrowDown className="w-4 h-4" />
              </button>
              <button type="button" aria-label={`Hapus subjek ${item.label || index + 1}`} onClick={() => setSubjects((prev) => prev.filter((_, i) => i !== index))}
                className="min-h-[44px] min-w-[44px] rounded-xl bg-stone-800 hover:bg-rose-600 text-stone-100 inline-flex items-center justify-center">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
          <div className="flex items-center gap-2 pl-8">
            <span className="min-h-[44px] flex-1 rounded-xl border border-dashed border-stone-700 px-3 text-sm text-stone-400 inline-flex items-center">
              Lainnya / Other <span className="ml-2 text-xs">(otomatis, isian bebas)</span>
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            value={newSubject}
            maxLength={80}
            onChange={(e) => setNewSubject(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newSubject.trim().length >= 3) {
                setSubjects((prev) => [...prev, { label: newSubject.trim(), labelEn: newSubjectEn.trim() || newSubject.trim() }]);
                setNewSubject('');
                setNewSubjectEn('');
              }
            }}
            aria-label="Subjek baru Indonesia"
            placeholder="Subjek baru (ID), contoh: Kemitraan bisnis"
            className="flex-1 min-w-[200px] min-h-[44px] rounded-xl border border-stone-800 bg-stone-950 px-3 text-base sm:text-sm text-stone-100 outline-none focus:border-[#2563EB]"
          />
          <input
            value={newSubjectEn}
            maxLength={80}
            onChange={(e) => setNewSubjectEn(e.target.value)}
            placeholder="New subject (EN), e.g. Business partnership"
            aria-label="Subjek baru English"
            className="flex-1 min-w-[200px] min-h-[44px] rounded-xl border border-stone-800 bg-stone-950 px-3 text-base sm:text-sm text-stone-100 outline-none focus:border-[#2563EB]"
          />
          <button type="button" disabled={newSubject.trim().length < 3}
            onClick={() => { setSubjects((prev) => [...prev, { label: newSubject.trim(), labelEn: newSubjectEn.trim() || newSubject.trim() }]); setNewSubject(''); setNewSubjectEn(''); }}
            className="min-h-[44px] px-4 rounded-xl bg-stone-800 hover:bg-stone-700 disabled:opacity-40 text-stone-100 text-sm font-bold inline-flex items-center gap-1.5">
            <Plus className="w-4 h-4" /> Tambah
          </button>
          <button type="button" disabled={savingSubjects || loadFailed} onClick={() => saveSubjects(subjects)}
            className="min-h-[44px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-sm font-bold inline-flex items-center gap-1.5">
            {savingSubjects ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Simpan Subjek
          </button>
          {defaultSubjects.length > 0 && (
            <button type="button" disabled={savingSubjects || loadFailed} onClick={() => saveSubjects(defaultSubjects)}
              className="min-h-[44px] px-4 rounded-xl border border-stone-700 text-stone-200 text-sm font-bold">
              Kembalikan Bawaan
            </button>
          )}
        </div>
      </section>

      {error && (
        <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm flex flex-wrap items-center gap-3">
          <span className="flex-1 min-w-[200px]">{error}</span>
          {loadFailed && (
            <button type="button" onClick={load} className="min-h-[44px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-bold">Coba Lagi</button>
          )}
        </div>
      )}
      {notice && <div role="status" className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-sm">{notice}</div>}

      {loading ? (
        <div role="status" className="flex items-center gap-2 text-stone-400 text-sm py-8">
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
                {t.subjectEn && t.subjectEn !== t.subject && (
                  <div className="text-xs text-stone-400 mt-0.5 break-words">EN: {t.subjectEn}</div>
                )}
                <div className="text-sm text-stone-300 mt-0.5 break-words">
                  {t.name} ·{' '}
                  {/^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(String(t.email || '')) ? (
                    <a href={`mailto:${t.email}`} className="text-blue-300 hover:underline inline-flex items-center gap-1">
                      <Mail className="w-3.5 h-3.5" /> {t.email}
                    </a>
                  ) : (
                    <span className="inline-flex items-center gap-1"><Mail className="w-3.5 h-3.5" /> {String(t.email || '-')}</span>
                  )}
                </div>
                <p className="text-sm text-stone-300 leading-relaxed mt-2 whitespace-pre-wrap break-words">
                  {selectedId === t.id ? String(t.message || '') : String(t.message || '').length > 220 ? `${String(t.message).slice(0, 220)}…` : String(t.message || '')}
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
                    {Array.isArray(t.notifications) && t.notifications.length > 0 && (
                      <div>
                        Notifikasi email:{' '}
                        {t.notifications.map((n) => {
                          const kind = n.kind === 'created_user' ? 'konfirmasi pengguna'
                            : n.kind === 'created_admin' ? 'pemberitahuan admin'
                            : n.kind === 'reply_user' ? 'balasan pengguna'
                            : 'update status pengguna';
                          const result = n.success ? 'terkirim' : n.notConfigured ? 'belum dikonfigurasi' : 'gagal';
                          return `${kind}: ${result} (${formatTime(n.at)})`;
                        }).join(' · ')}
                      </div>
                    )}
                  </div>
                  {Array.isArray(t.replies) && t.replies.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-xs font-bold uppercase tracking-wider text-stone-400 inline-flex items-center gap-1.5">
                        <MessageSquareReply className="w-4 h-4 text-emerald-400" />
                        Balasan terkirim ke pengguna ({t.replies.length})
                      </div>
                      {t.replies.map((r) => (
                        <div key={r.id} className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 px-3 py-2.5">
                          <p className="text-sm text-stone-100 leading-relaxed whitespace-pre-wrap break-words">{r.message}</p>
                          <div className="text-xs text-stone-500 mt-1">{formatTime(r.at)}</div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="space-y-2">
                    <label className="block">
                      <span className="text-xs font-bold uppercase tracking-wider text-stone-400">
                        Balasan untuk pengguna (tampil di halaman kontak + dikirim via email)
                      </span>
                      <textarea
                        rows={3}
                        maxLength={2000}
                        value={replyDraft}
                        onChange={(e) => setReplyDraft(e.target.value)}
                        placeholder="Tulis jawaban untuk pengguna. Jangan cantumkan kata sandi, PIN, atau kode OTP…"
                        className="mt-1.5 w-full rounded-xl border border-stone-800 bg-stone-900 px-3 py-2.5 text-sm text-stone-100 outline-none focus:border-emerald-500"
                      />
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-2 text-xs font-bold text-stone-400">
                        Status sekalian:
                        <select
                          value={replyStatus}
                          onChange={(e) => setReplyStatus(e.target.value as '' | TicketStatus)}
                          className="min-h-[44px] rounded-xl border border-stone-800 bg-stone-900 px-3 text-sm text-stone-100 outline-none focus:border-emerald-500"
                        >
                          <option value="">Tetap {STATUS_LABEL[t.status]}</option>
                          <option value="pending">Pending (Menunggu)</option>
                          <option value="approved">Approve (Disetujui)</option>
                          <option value="done">Selesai</option>
                          <option value="rejected">Ditolak</option>
                        </select>
                      </label>
                      <button
                        type="button"
                        disabled={replyingId === t.id || replyDraft.trim().length < 5}
                        onClick={() => sendReply(t)}
                        className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-sm font-bold inline-flex items-center gap-1.5"
                      >
                        {replyingId === t.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                        Kirim Balasan
                      </button>
                      <span className="text-xs text-stone-500">{replyDraft.trim().length}/2000 · minimal 5 karakter</span>
                    </div>
                  </div>
                  <label className="block">
                    <span className="text-xs font-bold uppercase tracking-wider text-stone-400">
                      Catatan admin internal (tidak dikirim ke pengguna, tersimpan saat status diubah)
                    </span>
                    <textarea
                      rows={2}
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      placeholder="Contoh: menunggu balasan pengguna…"
                      className="mt-1.5 w-full rounded-xl border border-stone-800 bg-stone-900 px-3 py-2.5 text-base sm:text-sm text-stone-100 outline-none focus:border-[#2563EB]"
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
