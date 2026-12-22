import React, { useState, useEffect, useRef } from 'react';
import QRCode from 'qrcode';
import {
  Send,
  Check,
  Copy,
  ExternalLink,
  QrCode,
  Loader2,
  Sparkles,
  RefreshCw,
  X,
  AlertCircle,
  Smartphone,
  CheckCircle2,
  Zap
} from 'lucide-react';
import { NotificationSettings } from '../types';

interface TelegramLinkModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  onLinked: (newSettings: Partial<NotificationSettings>) => void;
  showToast: (msg: string) => void;
}

// Respons server tidak dipercaya mentah: success "false" string truthy,
// tautan javascript:/host penyamar, token/username objek bisa crash render.
const cleanText = (value: unknown, cap = 120): string => {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  const text = String(value).normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, ' ')
    .replace(/\s+/g, ' ').trim();
  return Array.from(text).slice(0, cap).join('');
};
const strictBool = (value: unknown, fallback: boolean): boolean =>
  value === true || value === 1 || value === 'true' || value === '1' ? true
    : value === false || value === 0 || value === 'false' || value === '0' ? false
      : fallback;
const cleanToken = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  const token = value.normalize('NFKC').trim();
  return token.length >= 4 && token.length <= 256 && !/[\s\u0000-\u001f\u007f]/.test(token) ? token : '';
};
const cleanDeepLink = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  const link = value.normalize('NFKC').trim();
  try {
    const url = new URL(link);
    if (url.protocol === 'tg:' && url.hostname === 'resolve' && /^[A-Za-z0-9_]{3,64}$/.test(url.searchParams.get('domain') || '')) return link;
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    if (url.protocol === 'https:' && (host === 't.me' || host === 'telegram.me' || host === 'www.t.me')
      && /^\/[A-Za-z0-9_]{3,64}\/?$/.test(url.pathname) && !url.username && !url.password) return link;
  } catch { /* tautan rusak */ }
  return '';
};
const cleanBotUsername = (value: unknown): string => {
  const name = cleanText(value, 64).replace(/^@+/, '');
  return /^[A-Za-z0-9_ ]{1,64}$/.test(name) && name ? name : 'Portal UangBot';
};
const cleanChatId = (value: unknown): string => {
  const id = cleanText(value, 32).replace(/\s+/g, '');
  return /^-?\d{1,20}$/.test(id) ? id : '';
};
const fetchJson = async (url: string, init?: RequestInit): Promise<{ ok: boolean; data: any }> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const data = await res.json().catch(() => null);
    return { ok: res.ok, data: data && typeof data === 'object' ? data : {} };
  } finally {
    clearTimeout(timer);
  }
};
const serverError = (data: any, fallback: string): string => cleanText(data?.error, 300) || fallback;

export const TelegramLinkModal: React.FC<TelegramLinkModalProps> = ({
  isOpen,
  onClose,
  userId,
  onLinked,
  showToast
}) => {
  const [loading, setLoading] = useState<boolean>(true);
  const [token, setToken] = useState<string>('');
  const [deepLink, setDeepLink] = useState<string>('');
  const [botUsername, setBotUsername] = useState<string>('Portal UangBot');
  const [isConfigured, setIsConfigured] = useState<boolean>(true);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);
  const [status, setStatus] = useState<'generating' | 'pending' | 'linked' | 'expired' | 'error'>('generating');
  const [linkedData, setLinkedData] = useState<{
    telegramChatId?: string;
    telegramUsername?: string;
    telegramFirstName?: string;
    linkedAt?: string;
  } | null>(null);
  const [timeLeft, setTimeLeft] = useState<number>(900); // 15 minutes in seconds
  const [simulating, setSimulating] = useState<boolean>(false);

  const pollTimerRef = useRef<any>(null);
  const countdownTimerRef = useRef<any>(null);
  const autoCloseTimerRef = useRef<any>(null);
  const copiedTimerRef = useRef<any>(null);
  const seqRef = useRef(0);
  const generatingRef = useRef(false);
  const simulatingRef = useRef(false);
  const pollingRef = useRef(false);
  const linkedRef = useRef(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const cleanUserId = cleanText(userId, 254);

  const cleanupTimers = () => {
    if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
    if (autoCloseTimerRef.current) clearTimeout(autoCloseTimerRef.current);
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    pollTimerRef.current = null;
    countdownTimerRef.current = null;
    autoCloseTimerRef.current = null;
    copiedTimerRef.current = null;
  };

  const finishLinked = (data: any, message: string, seq: number) => {
    if (linkedRef.current || seq !== seqRef.current) return;
    linkedRef.current = true;
    cleanupTimers();
    const linkedAt = cleanText(data?.linkedAt, 64) || new Date().toISOString();
    const username = cleanText(data?.telegramUsername, 64).replace(/^@+/, '');
    const chatId = cleanChatId(data?.telegramChatId);
    const firstName = cleanText(data?.telegramFirstName, 80);
    setStatus('linked');
    setLinkedData({ telegramChatId: chatId, telegramUsername: username, telegramFirstName: firstName, linkedAt });
    onLinked({
      telegramChatId: chatId,
      telegramUsername: username,
      telegramFirstName: firstName,
      telegramLinkedAt: linkedAt,
      telegramEnabled: true
    });
    showToast(message.replace('{username}', username || 'Pengguna'));
    // Timer disimpan: modal ditutup manual lalu dibuka lagi tidak ikut
    // tertutup oleh timer sesi sebelumnya.
    autoCloseTimerRef.current = setTimeout(() => onClose(), 2500);
  };

  // Initialize and generate link when modal opens
  useEffect(() => {
    if (isOpen) {
      previouslyFocusedRef.current = document.activeElement as HTMLElement | null;
      generatePairingLink();
      const focusTimer = setTimeout(() => closeButtonRef.current?.focus(), 0);
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape' && !e.repeat && !(e as any).isComposing) onClose();
        if (e.key === 'Tab' && panelRef.current) {
          const focusable = Array.from(panelRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )).filter((el) => el.offsetParent !== null);
          if (!focusable.length) return;
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
          else if (!panelRef.current.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
        }
      };
      document.addEventListener('keydown', onKeyDown);
      return () => {
        clearTimeout(focusTimer);
        document.removeEventListener('keydown', onKeyDown);
        seqRef.current += 1;
        cleanupTimers();
        previouslyFocusedRef.current?.focus?.();
      };
    }
    seqRef.current += 1;
    cleanupTimers();
    setStatus('generating');
    setLinkedData(null);
    setToken('');
    setDeepLink('');
    setQrDataUrl('');
    setCopied(false);
    linkedRef.current = false;
    return () => cleanupTimers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // 1. Generate Link
  const generatePairingLink = async () => {
    if (generatingRef.current) return;
    generatingRef.current = true;
    const seq = ++seqRef.current;
    linkedRef.current = false;
    cleanupTimers();
    setLoading(true);
    setStatus('generating');
    setQrDataUrl('');
    try {
      if (!cleanUserId) throw new Error('no-user');
      const { ok, data } = await fetchJson('/api/telegram/generate-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: cleanUserId })
      });
      if (seq !== seqRef.current) return;
      const nextToken = cleanToken(data.token);
      const nextDeepLink = cleanDeepLink(data.deepLink);
      if (!ok || data.success !== true || !nextToken || !nextDeepLink) {
        setStatus('error');
        showToast(serverError(data, 'Gagal membuat tautan penghubungan.'));
        return;
      }
      setToken(nextToken);
      setDeepLink(nextDeepLink);
      setBotUsername(cleanBotUsername(data.botUsername));
      setIsConfigured(strictBool(data.isConfigured, true));
      setStatus('pending');
      const expiresRaw = typeof data.expiresInSeconds === 'number' ? data.expiresInSeconds
        : typeof data.expiresInSeconds === 'string' && /^\d+$/.test(data.expiresInSeconds.trim())
          ? Number(data.expiresInSeconds.trim()) : 900;
      const expiresIn = Math.min(3600, Math.max(60, Math.floor(expiresRaw) || 900));
      setTimeLeft(expiresIn);

      try {
        const qrUrl = await QRCode.toDataURL(nextDeepLink, {
          width: 256,
          margin: 2,
          color: { dark: '#0f172a', light: '#ffffff' }
        });
        if (seq === seqRef.current) setQrDataUrl(qrUrl);
      } catch (qrErr) {
        console.error('QR code generation error:', qrErr);
      }
      if (seq !== seqRef.current) return;

      const endAt = Date.now() + expiresIn * 1000;
      countdownTimerRef.current = setInterval(() => {
        const left = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
        setTimeLeft(left);
        if (left <= 0) {
          cleanupTimers();
          setStatus((prev) => (prev === 'linked' ? prev : 'expired'));
        }
      }, 1000);

      startPolling(nextToken, seq);
    } catch (e: any) {
      if (seq !== seqRef.current) return;
      console.error(e);
      setStatus('error');
      showToast('Terjadi kesalahan jaringan saat membuat tautan.');
    } finally {
      generatingRef.current = false;
      if (seq === seqRef.current) setLoading(false);
    }
  };

  // 2. Start Status Polling
  const startPolling = (pairingToken: string, seq: number) => {
    if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    pollTimerRef.current = setInterval(async () => {
      if (pollingRef.current || linkedRef.current) return;
      pollingRef.current = true;
      try {
        const { ok, data } = await fetchJson(
          `/api/telegram/check-status?token=${encodeURIComponent(pairingToken)}&userId=${encodeURIComponent(cleanUserId)}`
        );
        if (seq !== seqRef.current || !ok || data.success !== true) return;
        if (data.status === 'linked') {
          finishLinked(data, 'Berhasil terhubung ke Telegram @{username}!', seq);
        } else if (data.status === 'expired') {
          cleanupTimers();
          setStatus('expired');
        }
      } catch (err) {
        console.error('Polling Telegram status error:', err);
      } finally {
        pollingRef.current = false;
      }
    }, 2000);
  };

  const copyText = async (text: string, successMessage: string) => {
    let copiedOk = false;
    try {
      await navigator.clipboard.writeText(text);
      copiedOk = true;
    } catch {
      // Webview lama: fallback textarea, gagal = pesan jujur bukan sukses palsu.
      const area = document.createElement('textarea');
      area.value = text;
      area.readOnly = true;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      area.style.fontSize = '16px';
      document.body.appendChild(area);
      try {
        area.focus();
        area.select();
        area.setSelectionRange(0, text.length);
        copiedOk = document.execCommand('copy');
      } catch { copiedOk = false; }
      area.remove();
    }
    if (!copiedOk) {
      showToast('Gagal menyalin. Salin tautannya secara manual.');
      return;
    }
    setCopied(true);
    showToast(successMessage);
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = setTimeout(() => setCopied(false), 2000);
  };

  const handleCopyLink = () => { if (deepLink) void copyText(deepLink, 'Tautan bot Telegram berhasil disalin!'); };
  const handleCopyCommand = () => { if (token) void copyText(`/start ${token}`, 'Perintah /start berhasil disalin!'); };

  // Sandbox / Simulation Trigger
  const handleSimulateConnection = async () => {
    if (simulatingRef.current || linkedRef.current || !token) return;
    simulatingRef.current = true;
    const seq = seqRef.current;
    setSimulating(true);
    try {
      const cleanName = cleanText(cleanUserId.split('@')[0], 40).replace(/[^A-Za-z0-9_]/g, '') || 'pengguna';
      const { ok, data } = await fetchJson('/api/telegram/simulate-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          userId: cleanUserId,
          username: `${cleanName}_aura`,
          firstName: cleanName.charAt(0).toUpperCase() + cleanName.slice(1),
          chatId: '184920482'
        })
      });
      if (seq !== seqRef.current) return;
      if (!ok || data.success !== true) {
        showToast(serverError(data, 'Gagal menjalankan simulasi.'));
        return;
      }
      finishLinked(data, 'Simulasi berhasil! Terhubung ke Telegram @{username}', seq);
    } catch (e) {
      if (seq === seqRef.current) showToast('Gagal menjalankan simulasi.');
    } finally {
      simulatingRef.current = false;
      if (seq === seqRef.current) setSimulating(false);
    }
  };

  if (!isOpen) return null;

  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;
  const formattedTime = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm"
      onClick={onClose}
      style={{ paddingTop: 'max(1rem, env(safe-area-inset-top))', paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="telegram-link-title"
        className="bg-white border border-slate-200/80 rounded-3xl max-w-lg w-full max-h-[calc(100dvh-2rem)] overflow-y-auto p-6 sm:p-7 shadow-[0_20px_50px_rgba(15,23,42,0.14)] relative text-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-sky-50 border border-sky-200/70 text-[#2563EB] flex items-center justify-center shrink-0">
              <Send className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h3 id="telegram-link-title" className="text-base font-bold text-slate-900">Hubungkan Bot Telegram</h3>
              <p className="text-xs text-slate-500">Terima pengingat tagihan & update keuangan instan</p>
            </div>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            className="w-11 h-11 shrink-0 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 flex items-center justify-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            aria-label="Tutup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        {loading || status === 'generating' ? (
          <div className="py-12 flex flex-col items-center justify-center text-center space-y-4">
            <Loader2 className="w-10 h-10 text-[#2563EB] animate-spin motion-reduce:animate-none" />
            <div className="text-sm font-bold text-slate-900">Menghasilkan Kode Unik Pairing...</div>
            <p className="text-xs text-slate-500 max-w-xs">Menyiapkan token aman dan tautan integrasi bot Telegram untuk akun kamu.</p>
          </div>
        ) : status === 'linked' ? (
          /* SUCCESS STATE */
          <div className="py-8 flex flex-col items-center justify-center text-center space-y-4">
            <div className="w-16 h-16 rounded-full bg-emerald-50 border-2 border-emerald-200 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div>
              <h4 className="text-xl font-bold text-slate-900">Telegram Berhasil Terhubung!</h4>
              <p className="text-sm text-slate-600 mt-1">
                Akun web kamu kini terhubung dengan Telegram <strong className="text-[#2563EB] break-all">@{linkedData?.telegramUsername || 'Pengguna'}</strong>
              </p>
            </div>

            <div className="w-full bg-slate-50 border border-slate-200/80 rounded-2xl p-4 text-xs text-left space-y-2">
              <div className="flex justify-between">
                <span className="text-slate-500">Username Telegram:</span>
                <span className="font-bold text-[#2563EB] break-all text-right">@{linkedData?.telegramUsername || '-'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Telegram Chat ID:</span>
                <span className="font-mono text-slate-800">{linkedData?.telegramChatId || '-'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Status Notifikasi:</span>
                <span className="font-bold text-emerald-600">Aktif & Siap Menerima Alarm</span>
              </div>
            </div>

            <div className="text-xs text-slate-500 flex items-center gap-1.5 pt-2">
              <Sparkles className="w-3.5 h-3.5 text-[#2563EB]" />
              <span>Pesan selamat datang telah dikirimkan ke Telegram kamu.</span>
            </div>
          </div>
        ) : status === 'error' ? (
          <div className="py-8 flex flex-col items-center justify-center text-center space-y-4">
            <div className="w-14 h-14 rounded-full bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center">
              <AlertCircle className="w-7 h-7" aria-hidden="true" />
            </div>
            <div>
              <h4 className="text-lg font-bold text-slate-900">Tautan Gagal Dibuat</h4>
              <p className="text-xs text-slate-500 mt-1">Periksa koneksi kamu, lalu coba buat tautan lagi.</p>
            </div>
            <button
              type="button"
              onClick={generatePairingLink}
              className="min-h-[44px] px-6 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold rounded-2xl text-xs flex items-center gap-2 transition-colors shadow-sm whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              <span>Coba Lagi</span>
            </button>
          </div>
        ) : status === 'expired' ? (
          /* EXPIRED STATE */
          <div className="py-8 flex flex-col items-center justify-center text-center space-y-4">
            <div className="w-14 h-14 rounded-full bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center">
              <AlertCircle className="w-7 h-7" />
            </div>
            <div>
              <h4 className="text-lg font-bold text-slate-900">Tautan Pairing Kedaluwarsa</h4>
              <p className="text-xs text-slate-500 mt-1">Kode unik berlaku selama 15 menit demi keamanan akun kamu.</p>
            </div>
            <button
              type="button"
              onClick={generatePairingLink}
              className="min-h-[44px] px-6 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold rounded-2xl text-xs flex items-center gap-2 transition-colors shadow-sm whitespace-nowrap"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Buat Tautan Baru</span>
            </button>
          </div>
        ) : (
          /* ACTIVE PAIRING FLOW */
          <div className="space-y-4">
            {!isConfigured && (
              <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
                <span>Bot belum terkonfigurasi penuh di server; gunakan mode simulasi jika diperlukan.</span>
              </div>
            )}

            {/* Waiting Status Banner */}
            <div className="p-3 rounded-2xl bg-blue-50 border border-blue-200/80 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Loader2 className="w-4 h-4 text-[#2563EB] animate-spin motion-reduce:animate-none shrink-0" />
                <span role="status" className="text-xs font-semibold text-blue-900 truncate">
                  Menunggu kamu menekan tombol Start di Telegram...
                </span>
              </div>
              <div className="px-2.5 py-0.5 rounded-lg bg-white border border-blue-200 text-[11px] font-mono font-bold text-[#1D4ED8] tabular-nums shrink-0">
                {formattedTime}
              </div>
            </div>

            {/* Method 1: Click Link / Open App (Primary) */}
            <div className="space-y-2.5">
              <a
                href={deepLink}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-3.5 px-4 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold rounded-2xl text-sm flex items-center justify-center gap-2 transition-colors shadow-sm"
              >
                <Send className="w-4 h-4" />
                <span>1. Buka Bot Telegram (@{botUsername})</span>
                <ExternalLink className="w-4 h-4" />
              </a>

              <div className="text-center text-[11px] text-slate-500">
                Setelah Telegram terbuka, tekan tombol <strong className="text-slate-800">"START"</strong> di bagian bawah chat.
              </div>
            </div>

            {/* Method 2: QR Code Scan (Mobile) */}
            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200/80 flex flex-col sm:flex-row items-center gap-4">
              {qrDataUrl ? (
                <div className="p-2 bg-white rounded-2xl border border-slate-200/80 shrink-0 shadow-sm">
                  <img src={qrDataUrl} alt="Kode QR penghubungan Telegram" className="w-28 h-28" />
                </div>
              ) : (
                <div className="w-28 h-28 bg-white border border-slate-200 rounded-2xl flex items-center justify-center text-slate-400">
                  <QrCode className="w-8 h-8" />
                </div>
              )}
              <div className="text-left space-y-1.5 min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <Smartphone className="w-3.5 h-3.5 text-[#2563EB]" />
                  <span>2. Atau Scan QR Code lewat HP</span>
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Arahkan kamera smartphone kamu ke QR code ini untuk langsung membuka aplikasi Telegram secara otomatis.
                </p>
                <div className="pt-1 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="min-h-[44px] px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl text-[11px] font-semibold text-slate-700 flex items-center gap-1.5 transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                  >
                    {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                    <span>Salin Link</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyCommand}
                    className="min-h-[44px] px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl text-[11px] font-semibold text-slate-700 flex items-center gap-1.5 transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Salin /start</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Token details */}
            <div className="text-center text-[10px] text-slate-400 font-mono break-all">
              Sesi aman terenkripsi &bull; tautan berlaku terbatas
            </div>

            {/* Quick Sandbox / Simulation option for testing (dev only) */}
            {!import.meta.env.PROD && (
            <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500">Ingin menguji alur verifikasi langsung?</span>
              <button
                type="button"
                onClick={handleSimulateConnection}
                disabled={simulating}
                className="min-h-[44px] px-2 text-[11px] font-bold text-[#2563EB] hover:text-[#1D4ED8] flex items-center gap-1 transition-colors disabled:opacity-50 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-lg"
              >
                {simulating ? <Loader2 className="w-3 h-3 animate-spin motion-reduce:animate-none" /> : <Zap className="w-3 h-3" />}
                <span>Simulasi Cepat</span>
              </button>
            </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
