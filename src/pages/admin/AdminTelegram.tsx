import React, { useState, useEffect, useRef } from 'react';
import {
  Send,
  MessageSquare,
  Settings,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Bot,
  Link,
  Radio,
  Lock,
  Webhook,
  Users,
  Info,
  Copy,
  Check,
  RefreshCw,
} from 'lucide-react';
import { PluConnectedBadge } from '../../components/PluConnectedBadge';
import { AdminRealtimeBadge, useAdminRealtime } from './AdminRealtime';

interface WebhookStatus {
  url: string;
  isConfiguredOnTelegram: boolean;
  isMatch: boolean;
  pendingUpdateCount: number;
  lastErrorMessage?: string;
  lastErrorDate?: number;
}

const FORMAT_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g;
const cleanText = (v: unknown, cap: number): string =>
  typeof v === 'string'
    ? Array.from(v.normalize('NFKC').replace(FORMAT_RE, '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')).slice(0, cap).join('')
    : '';
const serverError = (data: any, fallback: string): string => cleanText(data?.error, 300).trim() || fallback;
// Boolean bentuk kata/angka dari DB/spreadsheet: "false"/"0"/"nonaktif" tidak boleh jadi true.
const boolValue = (v: unknown, fallback = false): boolean => {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v === 1 ? true : v === 0 ? false : fallback;
  if (typeof v === 'string') {
    const t = v.normalize('NFKC').replace(FORMAT_RE, '').trim().toLowerCase().replace(/[\s_-]+/g, '');
    if (['true', '1', '01', '001', 'ya', 'aktif', 'on', 'enabled', 'yes'].includes(t)) return true;
    if (['false', '0', '00', '000', 'tidak', 'nonaktif', 'off', 'disabled', 'no', ''].includes(t)) return false;
  }
  return fallback;
};
const DIGIT_RANGES = [0x0660, 0x06f0, 0x0966, 0x09e6, 0x0e50];
const foldDigits = (v: string): string =>
  v.normalize('NFKC').replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0E50-\u0E59]/g, (c) => {
    const cp = c.charCodeAt(0);
    const base = DIGIT_RANGES.find((b) => cp >= b && cp <= b + 9) ?? cp;
    return String(cp - base);
  });
const strictCount = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.min(1e12, Math.floor(v)) : 0;
  if (typeof v === 'string') {
    const t = foldDigits(v).replace(FORMAT_RE, '').trim();
    if (/^\d{1,3}([.,]\d{3})+$/.test(t)) return Math.min(1e12, Number(t.replace(/[.,]/g, '')));
    if (/^\d+$/.test(t)) return Math.min(1e12, Number(t));
  }
  return 0;
};
const cleanUsername = (v: unknown): string => {
  let t = cleanText(v, 80).trim();
  t = t.replace(/^https?:\/\/(?:t\.me|telegram\.me)\//i, '').replace(/^@+/, '').replace(/[/?#].*$/, '');
  return /^[A-Za-z0-9_]{5,32}$/.test(t) ? t : '';
};
const cleanWebhookUrl = (v: unknown): string => {
  const t = cleanText(v, 500).trim();
  if (!t || /\s/.test(t)) return '';
  try {
    const u = new URL(t);
    if (u.protocol !== 'https:' || u.username || u.password || !u.hostname.includes('.')) return '';
    u.hash = '';
    return u.href;
  } catch { return ''; }
};
const parseEpochSec = (v: unknown): number | undefined => {
  let ms = NaN;
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) ms = v < 1e11 ? v * 1000 : v;
  else if (typeof v === 'string') {
    const t = foldDigits(v).replace(FORMAT_RE, '').trim();
    if (/^\d{9,13}$/.test(t)) { const n = Number(t); ms = n < 1e11 ? n * 1000 : n; }
    else if (/^\d{4}-\d{2}-\d{2}/.test(t)) ms = new Date(t).getTime();
  }
  if (!Number.isFinite(ms) || ms <= 0 || ms > Date.now() + 86400000) return undefined;
  return Math.floor(ms / 1000);
};
const formatEpochSec = (sec?: number): string => {
  if (!sec) return '';
  const d = new Date(sec * 1000);
  if (Number.isNaN(d.getTime())) return '';
  return ` (${new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' }).format(d)} WIB)`;
};
const normalizeWebhook = (raw: unknown, expectedUrl: string): WebhookStatus | null => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const w = raw as any;
  const url = cleanWebhookUrl(w.url);
  return {
    url,
    isConfiguredOnTelegram: boolValue(w.isConfiguredOnTelegram, Boolean(url)),
    isMatch: boolValue(w.isMatch, Boolean(url) && url === cleanWebhookUrl(expectedUrl)),
    pendingUpdateCount: strictCount(w.pendingUpdateCount),
    lastErrorMessage: cleanText(w.lastErrorMessage, 300).trim() || undefined,
    lastErrorDate: parseEpochSec(w.lastErrorDate),
  };
};
const unwrapData = (raw: unknown): any => {
  let d: any = raw;
  for (let i = 0; i < 2 && typeof d === 'string'; i++) {
    try { d = JSON.parse(d); } catch { return null; }
  }
  return d && typeof d === 'object' && !Array.isArray(d) ? d : null;
};
const fetchWithTimeout = async (url: string, init: RequestInit, ms = 15000): Promise<Response> => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try { return await fetch(url, { ...init, signal: ctrl.signal }); }
  finally { clearTimeout(timer); }
};
const codePointLength = (v: string): number => Array.from(v).length;

export const AdminTelegram: React.FC = () => {
  const [message, setMessage] = useState('');
  const [configured, setConfigured] = useState(false);
  const [botUsername, setBotUsername] = useState('');
  const [linkedUsersCount, setLinkedUsersCount] = useState(0);
  const [webhookStatus, setWebhookStatus] = useState<WebhookStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [broadcasting, setBroadcasting] = useState(false);
  const [testingBot, setTestingBot] = useState(false);
  const [settingWebhook, setSettingWebhook] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [suggestedWebhookUrl, setSuggestedWebhookUrl] = useState(`${window.location.origin}/api/telegram/webhook`);
  const [webhookFromEnv, setWebhookFromEnv] = useState(false);
  const [feedback, setFeedback] = useState<{ success: boolean; text: string } | null>(null);
  const [loadError, setLoadError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const busyRef = useRef(false);
  const loadSeqRef = useRef(0);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feedbackSeqRef = useRef(0);

  const expectedWebhookUrl = suggestedWebhookUrl;
  const adminToken = () => { try { return localStorage.getItem('admin_token') || localStorage.getItem('adminToken') || ''; } catch { return ''; } };
  const busy = testingBot || settingWebhook || broadcasting;
  const parseJson = async (res: Response) => { try { return unwrapData(await res.json()); } catch { return null; } };
  const handle401 = () => {
    try { localStorage.removeItem('admin_token'); localStorage.removeItem('adminToken'); } catch { /* mode privat */ }
    window.location.href = '/admin/login?expired=1';
  };
  const showFeedback = (success: boolean, text: string) => {
    feedbackSeqRef.current += 1;
    setFeedback({ success, text: cleanText(text, 500) });
  };
  const messageLength = codePointLength(message.trim());

  useEffect(() => () => { if (copyTimerRef.current) clearTimeout(copyTimerRef.current); }, []);

  const fetchTelegramStatus = async (showLoading = false) => {
    const seq = ++loadSeqRef.current;
    if (showLoading) setLoading(true);
    try {
      const res = await fetchWithTimeout('/api/admin/telegram/status', {
        headers: { Authorization: `Bearer ${adminToken()}` },
      });
      if (res.status === 401) { handle401(); return; }
      const data = await parseJson(res);
      if (!res.ok || data?.success !== true) throw new Error(serverError(data, 'status'));
      if (seq !== loadSeqRef.current) return;
      const suggested = cleanWebhookUrl(data.suggestedWebhookUrl) || `${window.location.origin}/api/telegram/webhook`;
      setConfigured(boolValue(data.configured));
      setBotUsername(cleanUsername(data.username));
      setLinkedUsersCount(strictCount(data.linkedUsersCount));
      setWebhookStatus(normalizeWebhook(data.webhook, suggested));
      setSuggestedWebhookUrl(suggested);
      setWebhookFromEnv(boolValue(data.webhookFromEnv));
      setLoadError('');
      setLoaded(true);
    } catch (e: any) {
      if (seq !== loadSeqRef.current) return;
      const detail = cleanText(e?.message, 200).trim();
      setLoadError(`Status Telegram gagal dimuat${detail && detail !== 'status' ? `: ${detail}` : ''}. Tampilan di bawah bisa basi, jadi uji bot, webhook, dan broadcast diblokir sampai muat ulang berhasil.`);
      setLoaded(false);
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  };

  const handleVerifyBotServer = async () => {
    if (busyRef.current || !loaded) return;
    busyRef.current = true;
    setTestingBot(true);
    setFeedback(null);
    try {
      const token = adminToken();
      const res = await fetchWithTimeout('/api/admin/telegram/verify', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ webhookUrl: expectedWebhookUrl }),
      });
      if (res.status === 401) { handle401(); return; }
      const data = await parseJson(res);
      if (res.ok && data?.success === true) {
        const username = cleanUsername(data.username);
        const firstName = cleanText(data.firstName, 80).trim();
        setConfigured(boolValue(data.configured, true));
        if (username) setBotUsername(username);
        const wh = normalizeWebhook(data.webhook, expectedWebhookUrl);
        if (wh) setWebhookStatus(wh);
        showFeedback(true, `Bot terverifikasi (${username ? `@${username}` : 'username belum terdeteksi'}${firstName ? ` - ${firstName}` : ''}) dan daftar perintah bot sudah disinkronkan.`);
      } else {
        showFeedback(false, serverError(data, 'Gagal memverifikasi TELEGRAM_BOT_TOKEN di server.'));
      }
    } catch {
      showFeedback(false, 'Gagal menghubungi server untuk verifikasi Telegram API.');
    } finally {
      busyRef.current = false;
      setTestingBot(false);
    }
  };

  const handleRegisterWebhook = async () => {
    if (busyRef.current || !loaded || !configured) return;
    busyRef.current = true;
    setSettingWebhook(true);
    setFeedback(null);
    try {
      const token = adminToken();
      const res = await fetchWithTimeout('/api/admin/telegram/set-webhook', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ webhookUrl: expectedWebhookUrl }),
      });
      if (res.status === 401) { handle401(); return; }
      const data = await parseJson(res);
      if (res.ok && data?.success === true) {
        // Sukses tanpa payload webhook tidak boleh menghapus status jadi "belum aktif".
        setWebhookStatus(normalizeWebhook(data.webhook, expectedWebhookUrl) || {
          url: expectedWebhookUrl, isConfiguredOnTelegram: true, isMatch: true, pendingUpdateCount: 0,
        });
        showFeedback(true, cleanText(data.message, 300).trim() || `Webhook Telegram berhasil diaktifkan ke ${expectedWebhookUrl}`);
      } else {
        showFeedback(false, serverError(data, 'Gagal mendaftarkan webhook ke Telegram.'));
      }
    } catch {
      showFeedback(false, 'Gagal menghubungi server saat mendaftarkan webhook.');
    } finally {
      busyRef.current = false;
      setSettingWebhook(false);
    }
  };

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim() || messageLength > 4096 || busyRef.current || !loaded || !configured || linkedUsersCount === 0) return;
    busyRef.current = true;
    setBroadcasting(true);
    setFeedback(null);

    try {
      const token = adminToken();
      const res = await fetchWithTimeout('/api/admin/telegram/broadcast', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message: message.trim() }),
      }, 120000);
      if (res.status === 401) { handle401(); return; }
      const data = await parseJson(res);

      if (res.ok && data?.success === true) {
        const sent = strictCount(data.sentCount);
        const total = Math.max(strictCount(data.totalTargets), sent);
        const serverMsg = cleanText(data.message, 300).trim();
        if (sent > 0) {
          showFeedback(true, serverMsg || `Broadcast selesai: terkirim ke ${sent} dari ${total} pengguna Telegram terhubung.`);
          setMessage('');
        } else {
          // success:true tapi 0 terkirim bukan keberhasilan; pesan dipertahankan.
          showFeedback(false, serverMsg || `Broadcast belum terkirim ke siapa pun (0 dari ${total} pengguna). Pesan dipertahankan, coba lagi.`);
        }
      } else {
        showFeedback(false, serverError(data, 'Gagal mengirim broadcast Telegram.'));
      }
    } catch {
      showFeedback(false, 'Terjadi kesalahan jaringan saat broadcast. Pesan dipertahankan.');
    } finally {
      busyRef.current = false;
      setBroadcasting(false);
    }
  };

  const copyWebhookUrl = async () => {
    const markCopied = () => {
      setCopiedWebhook(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedWebhook(false), 2000);
    };
    try {
      await navigator.clipboard.writeText(expectedWebhookUrl);
      markCopied();
      return;
    } catch { /* fallback textarea di bawah (Safari/iOS lama) */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = expectedWebhookUrl;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      if (!ok) throw new Error('copy');
      markCopied();
    } catch {
      setCopiedWebhook(false);
      showFeedback(false, 'Gagal menyalin otomatis. Salin alamat webhook secara manual dari kotak di atas.');
    }
  };

  const { lastUpdated, refreshing, refreshNow } = useAdminRealtime(fetchTelegramStatus);
  return (
    <div className="space-y-6 max-w-5xl">
      <AdminRealtimeBadge lastUpdated={lastUpdated} refreshing={refreshing} onRefresh={refreshNow} />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-stone-100 flex items-center gap-2.5">
            <Bot className="w-7 h-7 text-[#2563EB]" />
            <span>Telegram Bot & Notifikasi Pengguna</span>
          </h1>
          <p className="text-sm text-stone-400 mt-1">
            Kelola koneksi Bot Telegram, aktifkan Pemberitahuan Otomatis agar bot membalas chat user otomatis, dan kirim pesan massal.
          </p>
        </div>
        <button
          type="button"
          onClick={() => fetchTelegramStatus(true)}
          disabled={loading || busy}
          className="min-h-[44px] px-3.5 py-2 bg-stone-900 hover:bg-stone-800 border border-stone-800 rounded-xl text-xs font-bold text-stone-300 flex items-center gap-2 self-start"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Muat Ulang Status
        </button>
      </div>

      {loadError && (
        <div role="alert" className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-sm flex flex-col sm:flex-row sm:items-center gap-3">
          <span className="flex-1">{loadError}</span>
          <button type="button" onClick={() => fetchTelegramStatus(true)} disabled={loading} className="min-h-[44px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold disabled:opacity-50">Coba Lagi</button>
        </div>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {/* BOT CONFIGURATION STATUS CARD (ENV-ONLY) */}
          <div className="bg-stone-900 border border-stone-800 rounded-3xl p-6 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-stone-100 flex items-center gap-2">
                <Settings className="w-5 h-5 text-[#2563EB]" />
                <span>Kredensial Bot Telegram (ENV Server Only)</span>
              </h3>
              <PluConnectedBadge
                connected={configured}
                configured={false}
                size="sm"
                labelConnected="CONNECTED"
                labelUnconfigured="Belum diset di ENV"
              />
            </div>

            {loading ? (
              <div className="flex justify-center p-6">
                <Loader2 className="w-6 h-6 animate-spin text-stone-500" />
              </div>
            ) : (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-stone-950 border border-stone-800 flex items-start gap-3">
                  <Lock className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                  <div className="space-y-1 text-xs text-stone-300">
                    <div className="font-bold text-stone-100">
                      Token Bot disimpan eksklusif di Environment Variable server
                    </div>
                    <p className="text-stone-400 leading-relaxed">
                      <code className="text-[#2563EB]">TELEGRAM_BOT_TOKEN</code> (dan opsional{' '}
                      <code className="text-[#2563EB]">TELEGRAM_BOT_USERNAME</code>) dibaca langsung dari file{' '}
                      <code className="text-[#2563EB]">.env</code> server dan tidak pernah dikirim ke browser.
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-stone-950 border border-stone-800">
                  <div>
                    <div className="text-[11px] uppercase tracking-wider font-bold text-stone-500">
                      Bot Username Terdeteksi
                    </div>
                    <div className="text-sm font-mono text-[#2563EB] mt-0.5">
                      {botUsername ? `@${botUsername}` : 'Belum terdeteksi'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleVerifyBotServer}
                    disabled={busy || !loaded}
                    className="min-h-[44px] px-4 py-2.5 bg-stone-800 hover:bg-stone-700 text-[#2563EB] rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                  >
                    {testingBot ? <Loader2 className="w-4 h-4 animate-spin" /> : <Radio className="w-4 h-4" />}
                    <span>Uji Koneksi Bot (via Server)</span>
                  </button>
                </div>

                {feedback && (
                  <div
                    key={feedbackSeqRef.current}
                    role={feedback.success ? 'status' : 'alert'}
                    className={`p-3.5 rounded-2xl text-xs flex items-center gap-2 ${
                      feedback.success
                        ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20'
                        : 'bg-rose-500/10 text-rose-300 border border-rose-500/20'
                    }`}
                  >
                    {feedback.success ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                    )}
                    <span>{feedback.text}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* WEBHOOK INTEGRATION & EXPLANATION CARD */}
          <div className="bg-stone-900 border border-[#2563EB]/40 rounded-3xl p-6 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h3 className="text-base font-bold text-stone-100 flex items-center gap-2">
                <Webhook className="w-5 h-5 text-[#2563EB]" />
                <span>Status & Aktivasi Link Pemberitahuan Otomatis Bot</span>
              </h3>
              <PluConnectedBadge
                connected={Boolean(webhookStatus?.isConfiguredOnTelegram && webhookStatus?.isMatch)}
                configured={Boolean(configured)}
                size="sm"
                labelConnected="WEBHOOK AKTIF"
                labelDisconnected={webhookStatus?.url ? 'URL BERBEDA' : 'BELUM DIAKTIFKAN'}
                labelUnconfigured="BOT BELUM DISET"
              />
            </div>

            <div className="p-4 rounded-2xl bg-[#2563EB]/10 border border-[#2563EB]/30 flex items-start gap-3 text-xs text-stone-300 leading-relaxed">
              <Info className="w-5 h-5 text-[#2563EB] shrink-0 mt-0.5" />
              <div className="space-y-1.5">
                <div className="font-bold text-[#BFDBFE]">Apa kegunaan Link Pemberitahuan Otomatis ini?</div>
                <p className="text-stone-400">
                  Link Webhook adalah alamat &ldquo;penerima pesan masuk&rdquo; di server Anda. Setiap kali pengguna
                  menekan <strong>Start</strong>, mengetik <code className="text-[#93C5FD]">/status</code>,{' '}
                  <code className="text-[#93C5FD]">/tagihan</code>, atau{' '}
                  <code className="text-[#93C5FD]">/ringkasan</code> di Telegram, server Telegram langsung meneruskan
                  chat tersebut ke link ini agar Portal Uang otomatis menghubungkan akun &amp; membalas pesan user.
                </p>
                <p className="text-stone-400">
                  Tanpa mengaktifkan Webhook (status masih <em>BELUM DIAKTIFKAN</em>), bot bisa mengirim notif keluar,
                  tetapi <strong>tidak akan merespons chat masuk atau pairing user</strong>. Cukup klik tombol{' '}
                  <strong>Aktifkan Pemberitahuan Otomatis Sekarang</strong> di bawah ini (tidak perlu atur manual).
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                Endpoint Webhook Aplikasi Anda {webhookFromEnv && <span className="text-emerald-400">(Dari ENV TELEGRAM_WEBHOOK_URL)</span>}
              </div>
              <div className="flex items-center gap-2">
                <div className="flex-1 p-2.5 rounded-xl bg-stone-950 border border-stone-800 font-mono text-xs text-[#93C5FD] break-all select-all">
                  {expectedWebhookUrl}
                </div>
                <button
                  type="button"
                  onClick={copyWebhookUrl}
                  className="min-h-[44px] px-3 py-2.5 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-200 text-xs font-bold flex items-center gap-1.5 shrink-0"
                >
                  {copiedWebhook ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedWebhook ? 'Tersalin' : 'Salin'}</span>
                </button>
              </div>
            </div>

            {webhookStatus && (
              <div className="p-3.5 rounded-2xl bg-stone-950 border border-stone-800 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-stone-500">Pemberitahuan Otomatis terdaftar di Telegram:</span>
                  <span className="font-mono text-stone-200 break-all text-right">
                    {webhookStatus.url || '(Belum ada URL terdaftar)'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-stone-500">Antrean update tertunda:</span>
                  <span className="font-mono text-stone-300">{webhookStatus.pendingUpdateCount}</span>
                </div>
                {webhookStatus.lastErrorMessage && (
                  <div className="text-rose-400 pt-1 border-t border-stone-900">
                    Error terakhir Telegram: {webhookStatus.lastErrorMessage}
                    {formatEpochSec(webhookStatus.lastErrorDate)}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="text-[11px] text-stone-500">
                Perintah aktif otomatis: <code className="text-stone-300">/start</code>,{' '}
                <code className="text-stone-300">/status</code>, <code className="text-stone-300">/tagihan</code>,{' '}
                <code className="text-stone-300">/ringkasan</code>, <code className="text-stone-300">/bantuan</code>
              </div>
              <button
                type="button"
                onClick={handleRegisterWebhook}
                disabled={busy || !loaded || !configured}
                className="min-h-[44px] px-5 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl text-xs flex items-center gap-2 transition-colors disabled:opacity-50"
              >
                {settingWebhook ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link className="w-4 h-4" />}
                <span>
                  {webhookStatus?.isConfiguredOnTelegram && webhookStatus?.isMatch
                    ? 'Sinkronkan Ulang Webhook'
                    : 'Aktifkan Webhook Sekarang'}
                </span>
              </button>
            </div>
          </div>

          {/* BROADCAST CARD */}
          <div className="bg-stone-900 border border-stone-800 rounded-3xl p-6 shadow-sm">
            <div className="flex items-center justify-between gap-2 mb-2">
              <h3 className="text-base font-bold text-stone-100 flex items-center gap-2">
                <MessageSquare className="w-5 h-5 text-[#2563EB]" />
                <span>Kirim Pengumuman (Broadcast Telegram)</span>
              </h3>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-stone-950 border border-stone-800 text-[11px] font-bold text-stone-300">
                <Users className="w-3.5 h-3.5 text-[#2563EB]" />
                {linkedUsersCount} User Terhubung
              </span>
            </div>
            <p className="text-xs text-stone-400 mb-4">
              Kirimkan pengumuman penting, info fitur baru, atau peringatan sistem ke seluruh pengguna yang telah
              menghubungkan Telegram.
            </p>
            <form onSubmit={handleBroadcast}>
              <textarea
                rows={4}
                className="w-full px-4 py-3 bg-stone-950 border border-stone-800 rounded-2xl text-stone-100 placeholder-stone-500 focus:outline-none focus:ring-2 focus:ring-[#2563EB] focus:border-[#2563EB] transition-shadow resize-none text-base sm:text-sm"
                aria-label="Pesan pengumuman broadcast Telegram"
                placeholder="Tulis pesan pengumuman kirim massal..."
                value={message}
                onChange={(e) => setMessage(Array.from(e.target.value).slice(0, 8192).join(''))}
                required
              />
              <div className={`mt-2 text-[11px] ${messageLength > 4096 ? 'text-rose-400 font-bold' : 'text-stone-500'}`} role="status">{messageLength}/4096 karakter{messageLength > 4096 ? ' — melebihi batas Telegram, pendekkan pesan' : ''}</div>
              <div className="mt-3 flex justify-end">
                <button
                  type="submit"
                  disabled={busy || !loaded || !configured || linkedUsersCount === 0 || !message.trim() || messageLength > 4096}
                  className="min-h-[44px] px-6 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl flex items-center gap-2 transition-colors disabled:opacity-50 text-xs shadow-md"
                >
                  {broadcasting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  Kirim Broadcast ({linkedUsersCount})
                </button>
              </div>
            </form>
          </div>
        </div>

        {/* SIDEBAR INFO & WEBHOOK */}
        <div className="space-y-6">
          <div className="bg-stone-900 border border-stone-800 rounded-3xl p-6 shadow-sm text-center">
            <div className="w-14 h-14 mx-auto bg-[#2563EB]/10 border border-[#2563EB]/30 rounded-2xl flex items-center justify-center text-[#2563EB] mb-3">
              <Send className="w-7 h-7 ml-[-2px]" />
            </div>
            <h3 className="text-base font-bold text-stone-100">Status Bot</h3>

            {configured ? (
              <div className="mt-2 space-y-2 flex flex-col items-center">
                <PluConnectedBadge connected={true} size="sm" labelConnected="CONNECTED" />
                {botUsername && (
                  <p className="text-xs text-[#2563EB] font-mono pt-1 break-all">@{botUsername}</p>
                )}
                <p className="text-[11px] text-stone-400">
                  {linkedUsersCount} akun user terhubung ke bot
                </p>
              </div>
            ) : (
              <div className="mt-2 flex justify-center">
                <PluConnectedBadge connected={false} configured={false} size="sm" labelUnconfigured="Belum Terkonfigurasi" />
              </div>
            )}

            <div className="mt-5 pt-4 border-t border-stone-800 text-left text-xs text-stone-400 space-y-2">
              <div className="font-bold text-stone-300">Alur Kerja Verifikasi:</div>
              <ol className="list-decimal list-inside space-y-1 text-[11px] leading-relaxed">
                <li>Admin aktifkan Webhook (1 klik di halaman ini)</li>
                <li>User klik &ldquo;Hubungkan Telegram&rdquo; di aplikasi</li>
                <li>Web membuat token &amp; QR code pairing</li>
                <li>User membuka bot &amp; tekan Start</li>
                <li>Telegram mengirim pesan ke Webhook &amp; akun otomatis terhubung</li>
              </ol>
            </div>
          </div>

          <div className="bg-stone-900 border border-stone-800 rounded-3xl p-6 shadow-sm space-y-3">
            <div className="flex items-center gap-2 text-stone-200 font-bold text-xs">
              <Bot className="w-4 h-4 text-[#2563EB]" />
              <span>Daftar Perintah Bot User</span>
            </div>
            <div className="space-y-2 text-[11px] text-stone-400">
              <div className="p-2.5 rounded-xl bg-stone-950 border border-stone-800">
                <code className="text-[#93C5FD] font-bold">/start</code> — Panduan &amp; verifikasi pairing akun
              </div>
              <div className="p-2.5 rounded-xl bg-stone-950 border border-stone-800">
                <code className="text-[#93C5FD] font-bold">/status</code> — Cek apakah chat Telegram sudah tersambung
              </div>
              <div className="p-2.5 rounded-xl bg-stone-950 border border-stone-800">
                <code className="text-[#93C5FD] font-bold">/tagihan</code> — Lihat daftar tagihan yang belum lunas
              </div>
              <div className="p-2.5 rounded-xl bg-stone-950 border border-stone-800">
                <code className="text-[#93C5FD] font-bold">/ringkasan</code> — Lihat ringkasan saldo &amp; pengeluaran
              </div>
              <div className="p-2.5 rounded-xl bg-stone-950 border border-stone-800">
                <code className="text-[#93C5FD] font-bold">/bantuan</code> — Tampilkan daftar perintah
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
