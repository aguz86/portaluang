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

  // Initialize and generate link when modal opens
  useEffect(() => {
    if (isOpen) {
      generatePairingLink();
    } else {
      cleanupTimers();
      setStatus('generating');
      setLinkedData(null);
    }
    return () => cleanupTimers();
  }, [isOpen]);

  const cleanupTimers = () => {
    if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
  };

  // 1. Generate Link
  const generatePairingLink = async () => {
    cleanupTimers();
    setLoading(true);
    setStatus('generating');
    try {
      const res = await fetch('/api/telegram/generate-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId })
      });
      const data = await res.json();

      if (data.success) {
        setToken(data.token);
        setDeepLink(data.deepLink);
        setBotUsername(data.botUsername || 'Portal UangBot');
        setIsConfigured(data.isConfigured);
        setStatus('pending');
        setTimeLeft(900); // 15 mins

        // Generate QR code
        try {
          const qrUrl = await QRCode.toDataURL(data.deepLink, {
            width: 256,
            margin: 2,
            color: {
              dark: '#0f172a',
              light: '#ffffff'
            }
          });
          setQrDataUrl(qrUrl);
        } catch (qrErr) {
          console.error('QR code generation error:', qrErr);
        }

        // Start Countdown Timer
        countdownTimerRef.current = setInterval(() => {
          setTimeLeft((prev) => {
            if (prev <= 1) {
              setStatus('expired');
              cleanupTimers();
              return 0;
            }
            return prev - 1;
          });
        }, 1000);

        // Start Live Polling every 2 seconds
        startPolling(data.token);
      } else {
        setStatus('error');
        showToast(data.error || 'Gagal membuat tautan penghubungan.');
      }
    } catch (e: any) {
      console.error(e);
      setStatus('error');
      showToast('Terjadi kesalahan jaringan saat membuat tautan.');
    } finally {
      setLoading(false);
    }
  };

  // 2. Start Status Polling
  const startPolling = (pairingToken: string) => {
    if (pollTimerRef.current) clearInterval(pollTimerRef.current);

    pollTimerRef.current = setInterval(async () => {
      try {
        const res = await fetch(`/api/telegram/check-status?token=${pairingToken}&userId=${encodeURIComponent(userId)}`);
        const data = await res.json();

        if (data.success) {
          if (data.status === 'linked') {
            cleanupTimers();
            setStatus('linked');
            setLinkedData({
              telegramChatId: data.telegramChatId,
              telegramUsername: data.telegramUsername,
              telegramFirstName: data.telegramFirstName,
              linkedAt: data.linkedAt || new Date().toISOString()
            });

            // Update parent state
            onLinked({
              telegramChatId: data.telegramChatId,
              telegramUsername: data.telegramUsername,
              telegramFirstName: data.telegramFirstName,
              telegramLinkedAt: data.linkedAt || new Date().toISOString(),
              telegramEnabled: true
            });

            showToast(`Berhasil terhubung ke Telegram @${data.telegramUsername || 'User'}!`);

            // Auto close after 2.5 seconds
            setTimeout(() => {
              onClose();
            }, 2500);
          } else if (data.status === 'expired') {
            cleanupTimers();
            setStatus('expired');
          }
        }
      } catch (err) {
        console.error('Polling Telegram status error:', err);
      }
    }, 2000);
  };

  const copyText = async (text: string, okMsg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      showToast(okMsg);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast('Gagal menyalin otomatis. Salin manual dari teks yang tampil.');
    }
  };

  const handleCopyLink = () => {
    if (!deepLink) return;
    void copyText(deepLink, 'Tautan bot Telegram berhasil disalin!');
  };

  const handleCopyCommand = () => {
    if (!token) return;
    void copyText(`/start ${token}`, 'Perintah /start berhasil disalin!');
  };

  // Sandbox / Simulation Trigger
  const handleSimulateConnection = async () => {
    setSimulating(true);
    try {
      const cleanName = userId.split('@')[0] || 'pengguna';
      const fakeUsername = `${cleanName}_aura`;

      const res = await fetch('/api/telegram/simulate-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          userId,
          username: fakeUsername,
          firstName: cleanName.charAt(0).toUpperCase() + cleanName.slice(1),
          chatId: '184920482'
        })
      });
      const data = await res.json();
      if (data.success) {
        cleanupTimers();
        setStatus('linked');
        setLinkedData({
          telegramChatId: data.telegramChatId,
          telegramUsername: data.telegramUsername,
          telegramFirstName: data.telegramFirstName,
          linkedAt: data.linkedAt
        });

        onLinked({
          telegramChatId: data.telegramChatId,
          telegramUsername: data.telegramUsername,
          telegramFirstName: data.telegramFirstName,
          telegramLinkedAt: data.linkedAt,
          telegramEnabled: true
        });

        showToast(`Simulasi berhasil! Terhubung ke Telegram @${data.telegramUsername}`);
        setTimeout(() => onClose(), 2000);
      } else {
        showToast(data?.error || 'Simulasi tidak tersedia. Hubungkan lewat tombol buka bot Telegram.');
      }
    } catch (e) {
      showToast('Gagal menjalankan simulasi');
    } finally {
      setSimulating(false);
    }
  };

  if (!isOpen) return null;

  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;
  const formattedTime = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
      <div
        className="bg-white border border-slate-200/80 rounded-3xl max-w-lg w-full p-6 sm:p-7 shadow-[0_20px_50px_rgba(15,23,42,0.14)] relative overflow-hidden text-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-sky-50 border border-sky-200/70 text-[#2563EB] flex items-center justify-center shrink-0">
              <Send className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Hubungkan Bot Telegram</h3>
              <p className="text-xs text-slate-500">Terima pengingat tagihan & update keuangan instan</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-11 h-11 shrink-0 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 flex items-center justify-center transition-colors"
            aria-label="Tutup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        {loading || status === 'generating' ? (
          <div className="py-12 flex flex-col items-center justify-center text-center space-y-4">
            <Loader2 className="w-10 h-10 text-[#2563EB] animate-spin" />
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
                Akun web kamu kini terhubung dengan Telegram <strong className="text-[#2563EB]">@{linkedData?.telegramUsername || 'Pengguna'}</strong>
              </p>
            </div>

            <div className="w-full bg-slate-50 border border-slate-200/80 rounded-2xl p-4 text-xs text-left space-y-2">
              <div className="flex justify-between">
                <span className="text-slate-500">Username Telegram:</span>
                <span className="font-bold text-[#2563EB]">@{linkedData?.telegramUsername || '-'}</span>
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
              onClick={generatePairingLink}
              className="px-6 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold rounded-2xl text-xs flex items-center gap-2 transition-colors shadow-sm whitespace-nowrap"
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
                <Loader2 className="w-4 h-4 text-[#2563EB] animate-spin shrink-0" />
                <span className="text-xs font-semibold text-blue-900 truncate">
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
                  <img src={qrDataUrl} alt="Telegram Pairing QR Code" className="w-28 h-28" />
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
                    onClick={handleCopyLink}
                    className="px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl text-[11px] font-semibold text-slate-700 flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                    <span>Salin Link</span>
                  </button>
                  <button
                    onClick={handleCopyCommand}
                    className="px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl text-[11px] font-semibold text-slate-700 flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Salin /start</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Token details */}
            <div className="text-center text-[10px] text-slate-400 font-mono">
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
                className="text-[11px] font-bold text-[#2563EB] hover:text-[#1D4ED8] flex items-center gap-1 transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                {simulating ? <Loader2 className="w-3 h-3 animate-spin" /> : <Zap className="w-3 h-3" />}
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
