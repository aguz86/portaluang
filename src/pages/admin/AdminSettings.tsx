import React, { useState, useEffect } from 'react';
import {
  Shield,
  Mail,
  Send,
  Loader2,
  Save,
  Key,
  Globe,
  AlertTriangle,
  CheckCircle2,
  Settings,
  Lock,
  Plus,
  X
} from 'lucide-react';
import { useGlobalSettings } from '../../hooks/useGlobalSettings';
import { isSafeUrl, checkMaliciousContent } from '../../utils/security';
import { PluConnectedBadge } from '../../components/PluConnectedBadge';
import { AdminRealtimeBadge, useAdminRealtime } from './AdminRealtime';

interface EnvStatus {
  database: boolean;
  duitkuEnv: 'sandbox' | 'production';
  duitkuEnvSetInEnv: boolean;
  duitkuSandbox: boolean;
  duitkuProduction: boolean;
  smtp: boolean;
  freeResend: boolean;
  telegramBot: boolean;
  metaPixel: boolean;
  metaCapi: boolean;
  aiEngine: boolean;
  adminIpWhitelist: boolean;
  adminIpWhitelistIps: string[];
}

const DEFAULT_ENV_STATUS: EnvStatus = {
  database: false,
  duitkuEnv: 'sandbox',
  duitkuEnvSetInEnv: false,
  duitkuSandbox: false,
  duitkuProduction: false,
  smtp: false,
  freeResend: false,
  telegramBot: false,
  metaPixel: false,
  metaCapi: false,
  aiEngine: false,
  adminIpWhitelist: false,
  adminIpWhitelistIps: [],
};

const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const strictBool = (v: unknown): boolean => v === true || v === 'true';
const serverText = (v: unknown, fallback: string): string =>
  typeof v === 'string' && v.trim() ? v : fallback;
const isValidEmail = (v: string): boolean => {
  const email = v.trim();
  const at = email.lastIndexOf('@');
  if (at < 1 || at !== email.indexOf('@')) return false;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (local.length > 64 || local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  if (!/^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+$/.test(local)) return false;
  const labels = domain.split('.');
  if (labels.length < 2) return false;
  if (!labels.every((l) => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(l))) return false;
  const tld = labels[labels.length - 1];
  return /^[A-Za-z]{2,}$/.test(tld) || /^xn--[A-Za-z0-9-]{2,}$/i.test(tld);
};
const adminToken = (): string => {
  try {
    return localStorage.getItem('admin_token') || localStorage.getItem('adminToken') || '';
  } catch {
    return '';
  }
};
const clearAdminTokens = () => {
  try {
    localStorage.removeItem('admin_token');
    localStorage.removeItem('adminToken');
  } catch { /* mode privat */ }
};
const fetchJson = async (url: string, init: RequestInit = {}, timeoutMs = 15000) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const data = await res.json().catch(() => null);
    return { res, data: data && typeof data === 'object' ? data : {} };
  } finally {
    clearTimeout(timer);
  }
};
const normalizeEnvStatus = (raw: unknown): EnvStatus => {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    database: strictBool(r.database),
    duitkuEnv: r.duitkuEnv === 'production' ? 'production' : 'sandbox',
    duitkuEnvSetInEnv: strictBool(r.duitkuEnvSetInEnv),
    duitkuSandbox: strictBool(r.duitkuSandbox),
    duitkuProduction: strictBool(r.duitkuProduction),
    smtp: strictBool(r.smtp),
    freeResend: strictBool(r.freeResend),
    telegramBot: strictBool(r.telegramBot),
    metaPixel: strictBool(r.metaPixel),
    metaCapi: strictBool(r.metaCapi),
    aiEngine: strictBool(r.aiEngine),
    adminIpWhitelist: strictBool(r.adminIpWhitelist),
    adminIpWhitelistIps: Array.isArray(r.adminIpWhitelistIps)
      ? r.adminIpWhitelistIps.filter((ip): ip is string => typeof ip === 'string' && Boolean(ip.trim())).map((ip) => ip.trim())
      : [],
  };
};

const EnvStatusBadge: React.FC<{ active: boolean; labelActive?: string; labelInactive?: string }> = ({
  active,
  labelActive = 'CONNECTED',
  labelInactive = 'Belum diset di ENV',
}) => (
  <PluConnectedBadge
    connected={active}
    configured={false}
    size="sm"
    labelConnected={labelActive}
    labelUnconfigured={labelInactive}
  />
);

export const AdminSettings: React.FC = () => {
  const [maintenance, setMaintenance] = useState(false);
  const { settings, updateSettings } = useGlobalSettings();
  const [appName, setAppName] = useState(settings.appName);
  const [supportEmail, setSupportEmail] = useState(settings.supportEmail);
  const [appVersion, setAppVersion] = useState(settings.appVersion);
  const [aiName, setAiName] = useState(settings.aiName || 'Portal Uang Advisor');
  const [aiRoleTitle, setAiRoleTitle] = useState(settings.aiRoleTitle || 'AI Wealth Strategist');

  // 2FA State (no raw secret ever exposed in UI)
  const [qrCodeUrl, setQrCodeUrl] = useState('');
  const [totpToken, setTotpToken] = useState('');
  const [is2FAEnabled, setIs2FAEnabled] = useState(false);
  const [totpConfiguredViaEnv, setTotpConfiguredViaEnv] = useState(false);
  const [twoFaMessage, setTwoFaMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Nilai awal dari hook; polling pengaturan publik tidak boleh menimpa
  // isian admin yang sedang diketik. Nilai server dimuat sekali di bawah.

  // Hero Section Settings
  const [heroTitle1, setHeroTitle1] = useState(settings.heroTitle1 || 'Tinggalkan spreadsheet rumit dan aplikasi berat penuh iklan,');
  const [heroTitle2Prefix, setHeroTitle2Prefix] = useState(settings.heroTitle2Prefix || 'kuasai laporan keuanganmu dengan ');
  const [heroSubtitle, setHeroSubtitle] = useState(
    settings.heroSubtitle ||
      'Hentikan "bocor halus" seketika dengan sistem <strong class="text-amber-300">Anggaran Semua Uang Ada Tugasnya</strong>, integrasi <strong class="text-cyan-300">Telegram Bot 3 Detik</strong>, dan wawasan <strong class="text-emerald-300">AI Cerdas</strong>.'
  );
  const [heroFont, setHeroFont] = useState(settings.heroFont || '"Microsoft YaHei", "Microsoft YaHei UI", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif');

  const [messages, setMessages] = useState<{ [key: string]: { type: 'success' | 'error'; text: string } }>({});

  // Non-secret integration settings & read-only ENV status
  const [envStatus, setEnvStatus] = useState<EnvStatus>(DEFAULT_ENV_STATUS);
  const [duitkuEnv, setDuitkuEnv] = useState<'sandbox' | 'production'>('sandbox');
  const [duitkuSandboxWhitelist, setDuitkuSandboxWhitelist] = useState('');
  const [adminIpWhitelist, setAdminIpWhitelist] = useState('');
  const [ipSlots, setIpSlots] = useState<string[]>(['', '', '']);

  // Email Gateway non-secret preferences
  const [emailProvider, setEmailProvider] = useState<'auto' | 'freeresend' | 'smtp'>('smtp');
  const [emailFrom, setEmailFrom] = useState('');
  const [emailOtpEnabled, setEmailOtpEnabled] = useState(true);
  const [emailWelcomeEnabled, setEmailWelcomeEnabled] = useState(true);
  const [emailRenewalReminderEnabled, setEmailRenewalReminderEnabled] = useState(true);
  const [testEmailTarget, setTestEmailTarget] = useState('');
  const [testingEmail, setTestingEmail] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [savingSection, setSavingSection] = useState<string | null>(null);
  const [verifying2FA, setVerifying2FA] = useState(false);
  const [twoFaLoadError, setTwoFaLoadError] = useState(false);
  const [copyError, setCopyError] = useState('');
  const [loadedMaintenance, setLoadedMaintenance] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [detectedClientIp, setDetectedClientIp] = useState('');
  const [socials, setSocials] = useState({
    whatsapp: '',
    tiktok: '',
    threads: '',
    instagram: '',
    youtube: '',
    facebook: '',
  });

  const fetchSettings = async () => {
      setLoading(true);
      setLoadError('');
      const token = adminToken();
      if (!token) {
        setLoadError('Sesi admin berakhir. Masuk lagi untuk mengubah pengaturan.');
        setLoading(false);
        return;
      }
      try {
        const { res, data } = await fetchJson('/api/admin/settings', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401) {
          clearAdminTokens();
          window.location.href = '/admin/login?expired=1';
          return;
        }
        if (!res.ok || data.success !== true || !data.data || typeof data.data !== 'object') {
          throw new Error(serverText(data.error, 'Pengaturan belum termuat.'));
        }
        const d = data.data as Record<string, any>;
        const env = normalizeEnvStatus(data.envStatus);
        setEnvStatus(env);
        setDuitkuEnv(env.duitkuEnv);
        setDetectedClientIp(text(data.detectedClientIp));
        setDuitkuSandboxWhitelist(text(d.duitkuSandboxWhitelist));
        const loadedWhitelist = text(d.adminIpWhitelist);
        setAdminIpWhitelist(loadedWhitelist);
        const parsedLoaded = loadedWhitelist.split(',').map((x: string) => x.trim()).filter(Boolean).slice(0, 3);
        setIpSlots([parsedLoaded[0] || '', parsedLoaded[1] || '', parsedLoaded[2] || '']);
        if (d.emailProvider === 'auto' || d.emailProvider === 'freeresend' || d.emailProvider === 'smtp') {
          setEmailProvider(d.emailProvider);
        }
        setEmailFrom(text(d.emailFrom));
        if (d.emailOtpEnabled !== undefined) setEmailOtpEnabled(strictBool(d.emailOtpEnabled));
        if (d.emailWelcomeEnabled !== undefined) setEmailWelcomeEnabled(strictBool(d.emailWelcomeEnabled));
        if (d.emailRenewalReminderEnabled !== undefined) setEmailRenewalReminderEnabled(strictBool(d.emailRenewalReminderEnabled));
        setMaintenance(strictBool(d.maintenance));
        setLoadedMaintenance(strictBool(d.maintenance));
        if (text(d.appName)) setAppName(text(d.appName));
        if (text(d.supportEmail)) setSupportEmail(text(d.supportEmail));
        if (text(d.appVersion)) setAppVersion(text(d.appVersion));
        if (text(d.aiName)) setAiName(text(d.aiName));
        if (text(d.aiRoleTitle)) setAiRoleTitle(text(d.aiRoleTitle));
        if (text(d.heroTitle1)) setHeroTitle1(text(d.heroTitle1));
        if (text(d.heroTitle2Prefix)) setHeroTitle2Prefix(text(d.heroTitle2Prefix));
        if (text(d.heroSubtitle)) setHeroSubtitle(text(d.heroSubtitle));
        if (text(d.heroFont)) setHeroFont(text(d.heroFont));
        const soc = d.socials && typeof d.socials === 'object' ? d.socials : {};
        setSocials({
          whatsapp: text(soc.whatsapp),
          tiktok: text(soc.tiktok),
          threads: text(soc.threads),
          instagram: text(soc.instagram),
          youtube: text(soc.youtube),
          facebook: text(soc.facebook),
        });
        setLoaded(true);
      } catch (err) {
        setLoaded(false);
        setLoadError(
          err instanceof Error && err.name === 'AbortError'
            ? 'Memuat pengaturan terlalu lama. Periksa koneksi lalu coba lagi.'
            : 'Pengaturan belum termuat. Simpan diblokir agar data asli tidak tertimpa nilai bawaan.'
        );
      } finally {
        setLoading(false);
      }
      try {
        const { res: res2fa, data: data2fa } = await fetchJson('/api/admin/2fa/setup', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res2fa.status === 401) {
          clearAdminTokens();
          window.location.href = '/admin/login?expired=1';
          return;
        }
        if (!res2fa.ok) throw new Error('2fa');
        const qr = text(data2fa.qrCodeUrl);
        setQrCodeUrl(qr.startsWith('data:image/') ? qr : '');
        setIs2FAEnabled(strictBool(data2fa.enabled));
        setTotpConfiguredViaEnv(strictBool(data2fa.configuredViaEnv));
        setTwoFaLoadError(false);
      } catch {
        setTwoFaLoadError(true);
      }
    };

  useEffect(() => {
    void fetchSettings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshEnvStatus = async () => {
    const token = localStorage.getItem('admin_token') || localStorage.getItem('adminToken') || '';
    const res = await fetch('/api/admin/settings', { headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json().catch(() => ({}));
    if (data.envStatus) setEnvStatus({ ...DEFAULT_ENV_STATUS, ...data.envStatus });
    if (data.detectedClientIp) setDetectedClientIp(String(data.detectedClientIp));
  };
  const { lastUpdated, refreshing, refreshNow } = useAdminRealtime(refreshEnvStatus);
  const handleSaveSection = async (sectionId: string, successMessage: string) => {
    if (!loaded) {
      setMessages((prev) => ({
        ...prev,
        [sectionId]: { type: 'error', text: 'Pengaturan belum termuat. Muat ulang dulu agar data asli tidak tertimpa.' },
      }));
      return false;
    }
    if (savingSection) return false;
    setMessages((prev) => {
      const next = { ...prev };
      delete next[sectionId];
      return next;
    });
    const fail = (msg: string) => {
      setMessages((prev) => ({ ...prev, [sectionId]: { type: 'error', text: msg } }));
      return false;
    };

    const trimmedSocials = Object.fromEntries(
      Object.entries(socials).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : ''])
    ) as typeof socials;
    if (sectionId === 'social' || sectionId === 'all') {
      for (const [platform, url] of Object.entries(trimmedSocials)) {
        if (!url) continue;
        if (!isSafeUrl(url) || !url.startsWith('https://')) {
          return fail(`Link ${platform} harus diawali https:// dan aman.`);
        }
        if (checkMaliciousContent(url).isMalicious) {
          return fail(`Link ${platform} ditolak: terdeteksi pola berbahaya.`);
        }
      }
    }
    if ((sectionId === 'general' || sectionId === 'all')) {
      if (!appName.trim()) return fail('Nama aplikasi tidak boleh kosong.');
      if (supportEmail.trim() && !isValidEmail(supportEmail)) return fail('Email bantuan tidak valid.');
    }
    if (sectionId === 'email' || sectionId === 'all') {
      const from = emailFrom.trim();
      const fromEmail = from.includes('<') ? from.slice(from.indexOf('<') + 1, from.indexOf('>')) : from;
      if (from && !isValidEmail(fromEmail)) return fail('Alamat pengirim email tidak valid.');
    }
    if (sectionId === 'duitku' || sectionId === 'all') {
      const emails = duitkuSandboxWhitelist.split(',').map((e) => e.trim()).filter(Boolean);
      if (emails.some((e) => !isValidEmail(e))) return fail('Daftar email whitelist uji coba berisi email tidak valid.');
    }

    const remainingForDb = Math.max(0, 3 - envStatus.adminIpWhitelistIps.slice(0, 3).length);
    const cleanedDashboardIps = Array.from(
      new Set(ipSlots.slice(0, remainingForDb).map((x) => x.trim()).filter(Boolean))
    );
    if (sectionId === 'security') {
      const totalUnique = Array.from(new Set([...envStatus.adminIpWhitelistIps.slice(0, 3), ...cleanedDashboardIps]));
      if (totalUnique.length > 3) return fail('Maksimal hanya 3 IP yang dapat diisi pada Admin IP Whitelist.');
    }

    // Payload hanya section yang disimpan: server merge parsial, jadi
    // section lain (termasuk teks hero & mode perawatan) tidak tertimpa
    // nilai basi dari halaman ini.
    const payload: Record<string, unknown> = {};
    if (sectionId === 'duitku' || sectionId === 'all') payload.duitkuSandboxWhitelist = duitkuSandboxWhitelist.trim();
    if (sectionId === 'security') payload.adminIpWhitelist = cleanedDashboardIps.join(', ');
    if (sectionId === 'email' || sectionId === 'all') {
      payload.emailProvider = emailProvider;
      payload.emailFrom = emailFrom.trim();
      payload.emailOtpEnabled = emailOtpEnabled;
      payload.emailWelcomeEnabled = emailWelcomeEnabled;
      payload.emailRenewalReminderEnabled = emailRenewalReminderEnabled;
    }
    if (sectionId === 'social' || sectionId === 'all') payload.socials = trimmedSocials;
    if (sectionId === 'general' || sectionId === 'all') {
      payload.appName = appName.trim();
      payload.appVersion = appVersion.trim();
      payload.supportEmail = supportEmail.trim();
      payload.aiName = aiName.trim();
      payload.aiRoleTitle = aiRoleTitle.trim();
    }
    if (sectionId === 'hero' || sectionId === 'all') {
      payload.heroTitle1 = heroTitle1;
      payload.heroTitle2Prefix = heroTitle2Prefix;
      payload.heroSubtitle = heroSubtitle;
      payload.heroFont = heroFont;
    }
    if (sectionId === 'all') payload.maintenance = maintenance;

    setSavingSection(sectionId);
    try {
      const { res, data: resData } = await fetchJson('/api/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken()}` },
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        clearAdminTokens();
        window.location.href = '/admin/login?expired=1';
        return false;
      }
      if (resData.envStatus) setEnvStatus(normalizeEnvStatus(resData.envStatus));
      if (res.ok && resData.success === true) {
        if (sectionId === 'general' || sectionId === 'hero' || sectionId === 'all') {
          updateSettings({
            appName: appName.trim(),
            appVersion: appVersion.trim(),
            supportEmail: supportEmail.trim(),
            aiName: aiName.trim(),
            aiRoleTitle: aiRoleTitle.trim(),
            heroTitle1,
            heroTitle2Prefix,
            heroSubtitle,
            heroFont,
          });
        }
        if (sectionId === 'all') setLoadedMaintenance(maintenance);
        setMessages((prev) => ({ ...prev, [sectionId]: { type: 'success', text: successMessage } }));
        return true;
      }
      return fail(serverText(resData.error, 'Gagal menyimpan pengaturan.'));
    } catch {
      return fail('Koneksi gagal. Periksa koneksi internet Anda.');
    } finally {
      setSavingSection(null);
    }
  };

  const handleTestEmail = async () => {
    const target = (testEmailTarget || supportEmail || '').trim();
    if (!isValidEmail(target)) {
      setMessages((prev) => ({
        ...prev,
        email: { type: 'error', text: 'Masukkan alamat email tujuan untuk uji coba.' },
      }));
      return;
    }
    setTestingEmail(true);
    try {
      const saved = await handleSaveSection('email', 'Pengaturan email disimpan, mengirim uji coba...');
      if (!saved) return;
      const { res, data } = await fetchJson('/api/admin/email/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken()}` },
        body: JSON.stringify({ toEmail: target }),
      }, 30000);
      if (res.status === 401) {
        clearAdminTokens();
        window.location.href = '/admin/login?expired=1';
        return;
      }
      if (res.ok && data.success === true) {
        setMessages((prev) => ({
          ...prev,
          email: { type: 'success', text: serverText(data.message, `Email uji coba terkirim ke ${target}!`) },
        }));
      } else {
        setMessages((prev) => ({
          ...prev,
          email: { type: 'error', text: serverText(data.error, 'Gagal mengirim email uji coba.') },
        }));
      }
    } catch {
      setMessages((prev) => ({
        ...prev,
        email: { type: 'error', text: 'Koneksi gagal saat mengirim uji coba email.' },
      }));
    } finally {
      setTestingEmail(false);
    }
  };

  const copyTimer = React.useRef<number | null>(null);
  const copyToClipboard = async (value: string, label: string) => {
    setCopyError('');
    let ok = false;
    try {
      await navigator.clipboard.writeText(value);
      ok = true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = value;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        ta.remove();
      } catch { ok = false; }
    }
    if (!ok) {
      setCopiedUrl(null);
      setCopyError('Gagal menyalin. Salin manual teksnya.');
      return;
    }
    setCopiedUrl(label);
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopiedUrl(null), 2000);
  };

  const handleVerify2FA = async () => {
    if (verifying2FA || totpToken.length !== 6) return;
    setVerifying2FA(true);
    setTwoFaMessage(null);
    try {
      const { res, data } = await fetchJson('/api/admin/2fa/verify', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: totpToken }),
      });
      if (res.status === 401) {
        clearAdminTokens();
        window.location.href = '/admin/login?expired=1';
        return;
      }
      if (res.ok && data.success === true) {
        setIs2FAEnabled(true);
        setQrCodeUrl('');
        setTwoFaMessage({ type: 'success', text: 'Google Authenticator 2FA berhasil diaktifkan!' });
        setTotpToken('');
      } else {
        setTwoFaMessage({ type: 'error', text: serverText(data.error, 'Kode tidak valid. Silakan coba lagi.') });
      }
    } catch {
      setTwoFaMessage({ type: 'error', text: 'Koneksi gagal saat memverifikasi 2FA.' });
    } finally {
      setVerifying2FA(false);
    }
  };

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const callbackUrl = `${currentOrigin}/api/payment/duitku/callback`;
  const returnUrl = `${currentOrigin}/checkout?payment=success`;

  const isDuitkuActiveEnvConfigured = duitkuEnv === 'production' ? envStatus.duitkuProduction : envStatus.duitkuSandbox;

  return (
    <div className="space-y-6 max-w-4xl">
      <AdminRealtimeBadge lastUpdated={lastUpdated} refreshing={refreshing} onRefresh={refreshNow} />
      <div>
        <h1 className="text-2xl font-bold text-stone-100">Pengaturan Sistem & Integrasi</h1>
        <p className="text-sm text-stone-400 mt-1">
          Seluruh private key, secret key, API key, token, dan merchant credential dikelola eksklusif melalui Environment Variables server (tidak pernah disimpan atau diinput via dashboard).
        </p>
      </div>

      {loading && (
        <div role="status" className="p-4 rounded-xl bg-stone-900 border border-stone-800 flex items-center gap-3 text-xs text-stone-400">
          <Loader2 aria-hidden="true" className="w-4 h-4 animate-spin text-blue-500 motion-reduce:animate-none" />
          Memuat konfigurasi & status Environment Variables...
        </div>
      )}

      {loadError && (
        <div role="alert" className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-300 flex flex-col sm:flex-row sm:items-center gap-3">
          <p className="text-sm flex-1">{loadError}</p>
          <button type="button" onClick={() => void fetchSettings()} disabled={loading} className="min-h-[44px] px-4 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-100 text-sm font-bold disabled:opacity-50">
            Coba Lagi
          </button>
        </div>
      )}
      {copyError && <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-300 text-sm">{copyError}</div>}

      <div className="space-y-6">
        {/* STATUS KUNCI INTEGRASI (ENVIRONMENT VARIABLES ONLY) */}
        <div className="bg-stone-900 border border-blue-600/30 rounded-2xl p-6 shadow-md relative overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <h2 className="text-lg font-bold text-stone-100 flex items-center gap-2">
              <Lock aria-hidden="true" className="w-5 h-5 text-blue-500" />
              Status Kredensial Integrasi (Environment Variables)
            </h2>
            <span className="text-[11px] font-bold text-blue-400 bg-blue-600/10 border border-blue-600/25 px-3 py-1 rounded-full w-fit">
              Kebijakan Halaman Utama Tanpa Rahasia Terbuka
            </span>
          </div>
          <p className="text-xs text-stone-400 mb-5">
            Demi keamanan tingkat produksi, tidak ada formulir input untuk secret key, merchant key, token API, atau password SMTP di dashboard. Atur variabel berikut pada Environment / Secret panel hosting Anda (Render / VPS / Cloud Run).
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-xl bg-stone-950 border border-stone-800 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-stone-200">Supabase PostgreSQL</div>
                <div className="text-[11px] font-mono text-stone-500">DATABASE_URL</div>
              </div>
              <EnvStatusBadge active={envStatus.database} />
            </div>

            <div className="p-3.5 rounded-xl bg-stone-950 border border-stone-800 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-stone-200">Mesin Penasihat AI</div>
                <div className="text-[11px] font-mono text-stone-500">OPENROUTER_API_KEY / GEMINI_API_KEY</div>
              </div>
              <EnvStatusBadge active={envStatus.aiEngine} />
            </div>

            <div className="p-3.5 rounded-xl bg-stone-950 border border-stone-800 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-stone-200">Telegram Bot Token</div>
                <div className="text-[11px] font-mono text-stone-500">TELEGRAM_BOT_TOKEN</div>
              </div>
              <EnvStatusBadge active={envStatus.telegramBot} />
            </div>

            <div className="p-3.5 rounded-xl bg-stone-950 border border-stone-800 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-stone-200">Meta Pixel & CAPI</div>
                <div className="text-[11px] font-mono text-stone-500">META_PIXEL_ID / META_CAPI_TOKEN</div>
              </div>
              <EnvStatusBadge active={envStatus.metaPixel && envStatus.metaCapi} />
            </div>
          </div>
        </div>

        {/* DUITKU PAYMENT GATEWAY CONFIGURATION */}
        <div className="bg-stone-900 border border-blue-600/30 rounded-2xl p-6 shadow-md relative overflow-hidden">
          <div className="absolute top-0 right-0 px-4 py-1 bg-blue-600/15 border-b border-l border-blue-600/30 rounded-bl-xl text-[11px] font-bold text-blue-400">
            Penyedia Pembayaran Resmi
          </div>

          <h2 className="text-lg font-bold text-stone-100 mb-2 flex items-center gap-2">
            <Key aria-hidden="true" className="w-5 h-5 text-blue-500" />
            Integrasi Pembayaran
          </h2>
          <p className="text-xs text-stone-400 mb-6">
            Mode aktif (<code className="text-blue-400">DUITKU_ENV</code>) maupun Merchant Code &amp; API Key pembayaran dibaca eksklusif dari Environment Variables server (<code className="text-blue-400">.env</code>) dan tidak dapat diubah melalui dashboard.
          </p>

          <div className="space-y-4 mt-4">
            {messages['duitku'] && (
              <div
                role={messages['duitku'].type === 'error' ? 'alert' : 'status'} className={`p-4 rounded-xl flex items-center gap-3 ${
                  messages['duitku'].type === 'success'
                    ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400'
                    : 'bg-rose-500/10 border border-rose-500/20 text-rose-400'
                }`}
              >
                {messages['duitku'].type === 'success' ? (
                  <CheckCircle2 aria-hidden="true" className="w-5 h-5" />
                ) : (
                  <AlertTriangle aria-hidden="true" className="w-5 h-5" />
                )}
                <p className="text-sm font-medium">{messages['duitku'].text}</p>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-3.5 rounded-xl bg-stone-950 border border-stone-800 flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-stone-300 uppercase">
                    Mode Aktif (Read-Only ENV)
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase border ${
                      duitkuEnv === 'production'
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                    }`}
                  >
                    {duitkuEnv === 'production' ? 'PRODUCTION / LIVE' : 'SANDBOX / TESTING'}
                  </span>
                </div>
                <div className="text-[11px] font-mono text-stone-500 leading-relaxed">
                  ENV: DUITKU_ENV=&quot;{duitkuEnv}&quot;{' '}
                  {!envStatus.duitkuEnvSetInEnv && '(default sandbox karena DUITKU_ENV kosong)'}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-stone-950 border border-stone-800 flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-stone-300 uppercase">
                    Kredensial ({duitkuEnv})
                  </span>
                  <EnvStatusBadge active={isDuitkuActiveEnvConfigured} />
                </div>
                <div className="text-[11px] font-mono text-stone-500 leading-relaxed">
                  {duitkuEnv === 'production'
                    ? 'ENV: DUITKU_PRODUCTION_MERCHANT_CODE & DUITKU_PRODUCTION_API_KEY'
                    : 'ENV: DUITKU_SANDBOX_MERCHANT_CODE & DUITKU_SANDBOX_API_KEY'}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-stone-300 mb-1.5">
                Whitelist Email Sandbox (opsional, pisahkan koma)
              </label>
              <input
                type="text"
                value={duitkuSandboxWhitelist}
                onChange={(e) => setDuitkuSandboxWhitelist(e.target.value)}
                placeholder="tester@domain.com, qa@domain.com"
                className="block w-full px-4 py-2.5 bg-stone-950 border border-stone-800 rounded-xl text-stone-100 font-mono text-xs focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="bg-stone-950 p-4 rounded-xl border border-stone-800/80 space-y-3 mt-4 text-xs">
              <div className="text-stone-300 font-bold flex items-center justify-between">
                <span>URL Callback Webhook Pembayaran (salin ke dashboard penyedia pembayaran):</span>
                {copiedUrl === 'callback' && <span className="text-emerald-400 font-normal">Tersalin!</span>}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={callbackUrl}
                  className="w-full bg-stone-900 border border-stone-800 px-3 py-2 rounded-lg font-mono text-[11px] text-blue-400"
                />
                <button
                  type="button"
                  onClick={() => copyToClipboard(callbackUrl, 'callback')}
                  className="min-h-[44px] px-3 py-2 bg-stone-800 hover:bg-stone-700 text-stone-200 rounded-lg text-xs font-bold shrink-0"
                >
                  Salin
                </button>
              </div>

              <div className="text-stone-300 font-bold flex items-center justify-between pt-2 border-t border-stone-900">
                <span>URL Return / Redirect Selesai Bayar:</span>
                {copiedUrl === 'return' && <span className="text-emerald-400 font-normal">Tersalin!</span>}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={returnUrl}
                  className="w-full bg-stone-900 border border-stone-800 px-3 py-2 rounded-lg font-mono text-[11px] text-stone-300"
                />
                <button
                  type="button"
                  onClick={() => copyToClipboard(returnUrl, 'return')}
                  className="min-h-[44px] px-3 py-2 bg-stone-800 hover:bg-stone-700 text-stone-200 rounded-lg text-xs font-bold shrink-0"
                >
                  Salin
                </button>
              </div>
            </div>

            <div className="flex justify-end mt-6 pt-4 border-t border-blue-600/20">
              <button
                type="button"
                onClick={() => handleSaveSection('duitku', 'Whitelist sandbox pembayaran berhasil disimpan!')}
                className="px-5 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl flex items-center gap-2 transition-colors text-sm min-h-[44px] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Save aria-hidden="true" className="w-4 h-4" /> Simpan Whitelist Sandbox
              </button>
            </div>
          </div>
        </div>

        <div className="bg-stone-900 border border-stone-800 rounded-2xl p-6 shadow-sm">
          <h2 className="text-lg font-bold text-stone-100 mb-6 flex items-center gap-2">
            <Globe aria-hidden="true" className="w-5 h-5 text-stone-400" /> Konfigurasi Umum
          </h2>
          <div className="space-y-4">
            {messages['general'] && (
              <div
                role={messages['general'].type === 'error' ? 'alert' : 'status'} className={`p-4 rounded-xl flex items-center gap-3 ${
                  messages['general'].type === 'success'
                    ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400'
                    : 'bg-rose-500/10 border border-rose-500/20 text-rose-400'
                }`}
              >
                {messages['general'].type === 'success' ? (
                  <CheckCircle2 aria-hidden="true" className="w-5 h-5" />
                ) : (
                  <AlertTriangle aria-hidden="true" className="w-5 h-5" />
                )}
                <p className="text-sm font-medium">{messages['general'].text}</p>
              </div>
            )}
            <div>
              <label className="block text-sm font-medium text-stone-300">Nama Aplikasi</label>
              <input
                type="text"
                value={appName}
                onChange={(e) => setAppName(e.target.value)}
                className="mt-2 block w-full px-4 py-3 bg-stone-950 border border-stone-800 rounded-xl text-stone-100"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-stone-300">
                  Nama Asisten AI (Default: Portal Uang Advisor)
                </label>
                <input
                  type="text"
                  value={aiName}
                  onChange={(e) => setAiName(e.target.value)}
                  placeholder="Portal Uang Advisor"
                  className="mt-2 block w-full px-4 py-3 bg-stone-950 border border-stone-800 focus:border-blue-600 rounded-xl text-stone-100 font-semibold"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-300">Gelar / Role AI</label>
                <input
                  type="text"
                  value={aiRoleTitle}
                  onChange={(e) => setAiRoleTitle(e.target.value)}
                  placeholder="AI Wealth Strategist"
                  className="mt-2 block w-full px-4 py-3 bg-stone-950 border border-stone-800 focus:border-blue-600 rounded-xl text-stone-100"
                />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-300">Email Bantuan</label>
              <input
                type="email"
                value={supportEmail}
                onChange={(e) => setSupportEmail(e.target.value)}
                className="mt-2 block w-full px-4 py-3 bg-stone-950 border border-stone-800 rounded-xl text-stone-100"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-300">Versi Aplikasi</label>
              <input
                type="text"
                value={appVersion}
                onChange={(e) => setAppVersion(e.target.value)}
                placeholder="mis. 1.2.0"
                className="mt-2 block w-full px-4 py-3 bg-stone-950 border border-stone-800 rounded-xl text-stone-100 font-mono text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end mt-6 pt-4 border-t border-stone-800/60">
            <button
              type="button"
              onClick={() => handleSaveSection('general', 'Konfigurasi umum berhasil disimpan!')}
              className="px-5 py-2.5 bg-stone-100 hover:bg-white text-stone-950 font-bold rounded-xl flex items-center gap-2 transition-colors text-sm min-h-[44px] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Save aria-hidden="true" className="w-4 h-4" /> Simpan Konfigurasi Umum
            </button>
          </div>
        </div>

        {/* Hero Section Configuration */}
        <div className="bg-stone-900 border border-stone-800 rounded-2xl p-6 shadow-sm">
          <div className="flex items-center gap-2 mb-6">
            <Settings aria-hidden="true" className="w-5 h-5 text-blue-500" />
            <h2 className="text-xl font-bold text-white tracking-tight">Teks & Tipografi Halaman Depan</h2>
          </div>

          <div className="grid grid-cols-1 gap-6">
            {messages['hero'] && (
              <div
                role={messages['hero'].type === 'error' ? 'alert' : 'status'} className={`p-4 rounded-xl flex items-center gap-3 ${
                  messages['hero'].type === 'success'
                    ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400'
                    : 'bg-rose-500/10 border border-rose-500/20 text-rose-400'
                }`}
              >
                {messages['hero'].type === 'success' ? (
                  <CheckCircle2 aria-hidden="true" className="w-5 h-5" />
                ) : (
                  <AlertTriangle aria-hidden="true" className="w-5 h-5" />
                )}
                <p className="text-sm font-medium">{messages['hero'].text}</p>
              </div>
            )}
            <div>
              <label className="block text-sm font-semibold text-stone-300">Pilihan Font Headline</label>
              <select
                value={heroFont}
                onChange={(e) => setHeroFont(e.target.value)}
                className="mt-2 block w-full px-4 py-3 bg-stone-950 border border-stone-800 rounded-xl text-stone-100 font-mono text-sm focus:border-blue-600"
              >
                <option value={'"Microsoft YaHei", "Microsoft YaHei UI", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'}>Microsoft YaHei (bawaan Portal Uang)</option>
                <option value="Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif">Inter / System (Notion Clean, Rekomendasi)</option>
                <option value="ui-serif, 'Iowan Old Style', Palatino, Georgia, serif">Serif Elegan (WordPress Editorial)</option>
                <option value="ui-sans-serif, system-ui, -apple-system, sans-serif">System Default</option>
                <option value="ui-monospace, SFMono-Regular, Menlo, monospace">Monospace (Terminal)</option>
              </select>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-stone-300">Headline Baris 1</label>
                <input
                  type="text"
                  value={heroTitle1}
                  onChange={(e) => setHeroTitle1(e.target.value)}
                  placeholder="Tinggalkan spreadsheet rumit dan aplikasi berat penuh iklan,"
                  className="mt-2 block w-full px-4 py-3 bg-stone-950 border border-stone-800 rounded-xl text-stone-100 font-mono text-sm focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-stone-300">Headline Baris 2 (Prefix)</label>
                <input
                  type="text"
                  value={heroTitle2Prefix}
                  onChange={(e) => setHeroTitle2Prefix(e.target.value)}
                  placeholder="kuasai laporan keuanganmu dengan "
                  className="mt-2 block w-full px-4 py-3 bg-stone-950 border border-stone-800 rounded-xl text-stone-100 font-mono text-sm focus:border-blue-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold text-stone-300">
                Subtitle Bawah Headline (Bisa pakai HTML)
              </label>
              <p className="text-xs text-stone-500 mt-1 mb-2">
                Contoh formatting:{' '}
                <code className="bg-stone-950 px-1 py-0.5 rounded text-amber-400">
                  &lt;strong class="text-amber-400"&gt;Teks Kuning&lt;/strong&gt;
                </code>
              </p>
              <textarea
                value={heroSubtitle}
                onChange={(e) => setHeroSubtitle(e.target.value)}
                rows={4}
                className="mt-2 block w-full px-4 py-3 bg-stone-950 border border-stone-800 rounded-xl text-stone-100 font-mono text-sm focus:border-blue-600"
              />
            </div>
          </div>

          <div className="flex justify-end mt-6 pt-4 border-t border-stone-800/60">
            <button
              type="button"
              onClick={() => handleSaveSection('hero', 'Teks & Font Landing Page berhasil disimpan!')}
              className="px-5 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl flex items-center gap-2 transition-colors text-sm min-h-[44px] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Save aria-hidden="true" className="w-4 h-4" /> Simpan Halaman Depan
            </button>
          </div>
        </div>

        {/* EMAIL GATEWAY: VPS SMTP (RP 0 SELAMANYA) & SELF-HOSTED FREERESEND */}
        <div className="bg-stone-900 border border-blue-600/30 rounded-2xl p-6 shadow-md relative overflow-hidden">
          <div className="absolute top-0 right-0 px-4 py-1 bg-blue-600/15 border-b border-l border-blue-600/30 rounded-bl-xl text-[11px] font-bold text-blue-400">
            Rp 0 Selamanya • 1 App Slot + Supabase
          </div>

          <h2 className="text-lg font-bold text-stone-100 mb-2 flex items-center gap-2">
            <Mail aria-hidden="true" className="w-5 h-5 text-blue-500" />
            Email Gateway (SMTP VPS Sendiri & FreeResend Self-Hosted)
          </h2>
          <p className="text-xs text-stone-400 mb-6">
            Host SMTP, username, password, dan API key FreeResend dibaca otomatis dari Environment Variables (<code className="text-blue-400">SMTP_*</code> / <code className="text-blue-400">RESEND_*</code>). Seluruh template email, status toggle notifikasi, dan log pengiriman tersimpan di Supabase.
          </p>

          {messages['email'] && (
            <div
              role={messages['email'].type === 'error' ? 'alert' : 'status'} className={`p-4 rounded-xl flex items-center gap-3 mb-5 ${
                messages['email'].type === 'success'
                  ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400'
                  : 'bg-rose-500/10 border border-rose-500/20 text-rose-400'
              }`}
            >
              {messages['email'].type === 'success' ? (
                <CheckCircle2 aria-hidden="true" className="w-5 h-5 shrink-0" />
              ) : (
                <AlertTriangle aria-hidden="true" className="w-5 h-5 shrink-0" />
              )}
              <p className="text-sm font-medium">{messages['email'].text}</p>
            </div>
          )}

          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-3.5 rounded-xl bg-stone-950 border border-stone-800 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-stone-200">SMTP Server VPS</div>
                  <div className="text-[11px] font-mono text-stone-500">SMTP_HOST, SMTP_USER, SMTP_PASS</div>
                </div>
                <EnvStatusBadge active={envStatus.smtp} />
              </div>
              <div className="p-3.5 rounded-xl bg-stone-950 border border-stone-800 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-stone-200">FreeResend HTTP API</div>
                  <div className="text-[11px] font-mono text-stone-500">RESEND_BASE_URL, RESEND_API_KEY</div>
                </div>
                <EnvStatusBadge active={envStatus.freeResend} />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-stone-300 mb-2">
                  Mode Pengiriman
                </label>
                <select
                  value={emailProvider}
                  onChange={(e) => setEmailProvider(e.target.value as 'auto' | 'freeresend' | 'smtp')}
                  className="w-full px-4 py-3 bg-stone-950 border border-stone-800 rounded-xl text-stone-100 text-sm focus:border-blue-600 outline-none"
                >
                  <option value="smtp">SMTP VPS Sendiri (Postfix / Stalwart / Mailcow - Rp 0)</option>
                  <option value="freeresend">Self-Hosted FreeResend HTTP API (di VPS Anda)</option>
                  <option value="auto">Otomatis (FreeResend VPS jika diset, fallback SMTP VPS)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-stone-300 mb-2">
                  Alamat Pengirim Tampilan (From)
                </label>
                <input
                  type="text"
                  value={emailFrom}
                  onChange={(e) => setEmailFrom(e.target.value)}
                  placeholder="Portal Uang <noreply@domainanda.com>"
                  className="w-full px-4 py-3 bg-stone-950 border border-stone-800 rounded-xl text-stone-100 text-sm font-mono focus:border-blue-600 outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-stone-950 border border-stone-800 cursor-pointer text-xs text-stone-200">
                <input
                  type="checkbox"
                  checked={emailOtpEnabled}
                  onChange={(e) => setEmailOtpEnabled(e.target.checked)}
                  className="w-4 h-4 rounded accent-blue-600"
                />
                <span>Wajib OTP Email saat Daftar</span>
              </label>
              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-stone-950 border border-stone-800 cursor-pointer text-xs text-stone-200">
                <input
                  type="checkbox"
                  checked={emailWelcomeEnabled}
                  onChange={(e) => setEmailWelcomeEnabled(e.target.checked)}
                  className="w-4 h-4 rounded accent-blue-600"
                />
                <span>Email Selamat Datang</span>
              </label>
              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-stone-950 border border-stone-800 cursor-pointer text-xs text-stone-200">
                <input
                  type="checkbox"
                  checked={emailRenewalReminderEnabled}
                  onChange={(e) => setEmailRenewalReminderEnabled(e.target.checked)}
                  className="w-4 h-4 rounded accent-blue-600"
                />
                <span>Pengingat Perpanjangan (H-3)</span>
              </label>
            </div>

            <div className="pt-4 border-t border-stone-800/60 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
              <div className="flex gap-2 flex-1">
                <input
                  type="email"
                  value={testEmailTarget}
                  onChange={(e) => setTestEmailTarget(e.target.value)}
                  placeholder="Email tujuan test (mis. emailanda@gmail.com)"
                  className="flex-1 px-3.5 py-2.5 bg-stone-950 border border-stone-800 rounded-xl text-stone-100 text-xs font-mono"
                />
                <button
                  type="button"
                  disabled={testingEmail || !loaded || savingSection !== null}
                  onClick={handleTestEmail}
                  className="min-h-[44px] px-4 py-2.5 bg-stone-800 hover:bg-stone-700 text-blue-400 font-bold rounded-xl flex items-center gap-2 text-xs transition-colors disabled:opacity-50 shrink-0"
                >
                  {testingEmail ? <Loader2 aria-hidden="true" className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" /> : <Send aria-hidden="true" className="w-3.5 h-3.5" />}
                  <span>Uji Kirim Email</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => handleSaveSection('email', 'Konfigurasi Email Gateway berhasil disimpan!')}
                className="px-5 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl flex items-center justify-center gap-2 transition-colors text-sm shrink-0"
              >
                <Save aria-hidden="true" className="w-4 h-4" /> Simpan Email Gateway
              </button>
            </div>
          </div>
        </div>

        <div className="bg-stone-900 border border-stone-800 rounded-2xl p-6 shadow-sm">
          <h2 className="text-lg font-bold text-stone-100 mb-6 flex items-center gap-2">
            <Globe aria-hidden="true" className="w-5 h-5 text-blue-500" /> Tautan Media Sosial
          </h2>
          {messages['social'] && (
            <div
              role={messages['social'].type === 'error' ? 'alert' : 'status'} className={`p-4 rounded-xl flex items-center gap-3 mb-4 ${
                messages['social'].type === 'success'
                  ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400'
                  : 'bg-rose-500/10 border border-rose-500/20 text-rose-400'
              }`}
            >
              {messages['social'].type === 'success' ? (
                <CheckCircle2 aria-hidden="true" className="w-5 h-5" />
              ) : (
                <AlertTriangle aria-hidden="true" className="w-5 h-5" />
              )}
              <p className="text-sm font-medium">{messages['social'].text}</p>
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-stone-300">WhatsApp</label>
              <input
                type="text"
                value={socials.whatsapp}
                onChange={(e) => setSocials({ ...socials, whatsapp: e.target.value })}
                placeholder="https://wa.me/..."
                className="mt-2 block w-full px-4 py-3 bg-stone-950 border border-stone-800 rounded-xl text-stone-100 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-300">TikTok</label>
              <input
                type="text"
                value={socials.tiktok}
                onChange={(e) => setSocials({ ...socials, tiktok: e.target.value })}
                placeholder="https://tiktok.com/@..."
                className="mt-2 block w-full px-4 py-3 bg-stone-950 border border-stone-800 rounded-xl text-stone-100 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-300">Threads</label>
              <input
                type="text"
                value={socials.threads}
                onChange={(e) => setSocials({ ...socials, threads: e.target.value })}
                placeholder="https://threads.net/@..."
                className="mt-2 block w-full px-4 py-3 bg-stone-950 border border-stone-800 rounded-xl text-stone-100 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-300">Instagram</label>
              <input
                type="text"
                value={socials.instagram}
                onChange={(e) => setSocials({ ...socials, instagram: e.target.value })}
                placeholder="https://instagram.com/..."
                className="mt-2 block w-full px-4 py-3 bg-stone-950 border border-stone-800 rounded-xl text-stone-100 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-300">YouTube</label>
              <input
                type="text"
                value={socials.youtube}
                onChange={(e) => setSocials({ ...socials, youtube: e.target.value })}
                placeholder="https://youtube.com/..."
                className="mt-2 block w-full px-4 py-3 bg-stone-950 border border-stone-800 rounded-xl text-stone-100 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-300">Facebook</label>
              <input
                type="text"
                value={socials.facebook}
                onChange={(e) => setSocials({ ...socials, facebook: e.target.value })}
                placeholder="https://facebook.com/..."
                className="mt-2 block w-full px-4 py-3 bg-stone-950 border border-stone-800 rounded-xl text-stone-100 font-mono text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end mt-6 pt-4 border-t border-stone-800/60">
            <button
              type="button"
              onClick={() => handleSaveSection('social', 'Tautan media sosial berhasil diperbarui!')}
              className="px-5 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl flex items-center gap-2 transition-colors text-sm min-h-[44px] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Save aria-hidden="true" className="w-4 h-4" /> Simpan Media Sosial
            </button>
          </div>
        </div>

        <div className="bg-stone-900 border border-blue-600/30 rounded-2xl p-6 shadow-sm">
          <h2 className="text-lg font-bold text-stone-100 mb-2 flex items-center gap-2">
            <Shield aria-hidden="true" className="w-5 h-5 text-blue-500" />
            Google Authenticator (2FA)
          </h2>
          <p className="text-sm text-stone-400 mb-6">
            Amankan akses admin dengan verifikasi dua langkah melalui aplikasi Google Authenticator atau Authy. Enrollment QR dan Whitelist IP dikelola lengkap di menu <strong className="text-stone-200">Keamanan &amp; Whitelist IP</strong>. Secret tidak pernah ditampilkan lagi setelah enrollment selesai.
          </p>

          {twoFaMessage && (
            <div
              role={twoFaMessage.type === 'error' ? 'alert' : 'status'}
              className={`p-4 rounded-xl flex items-center gap-3 mb-6 ${
                twoFaMessage.type === 'success'
                  ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400'
                  : 'bg-rose-500/10 border border-rose-500/20 text-rose-400'
              }`}
            >
              {twoFaMessage.type === 'success' ? (
                <CheckCircle2 aria-hidden="true" className="w-5 h-5" />
              ) : (
                <AlertTriangle aria-hidden="true" className="w-5 h-5" />
              )}
              <p className="text-sm font-medium">{twoFaMessage.text}</p>
            </div>
          )}

          <div className="flex flex-col md:flex-row gap-8 items-start">
            <div className="w-full md:w-1/3 bg-white p-4 rounded-xl flex items-center justify-center shrink-0 aspect-square">
              {qrCodeUrl ? (
                <img src={qrCodeUrl} alt="QR Code 2FA" className="w-full h-full object-contain" />
              ) : is2FAEnabled ? (
                <div className="w-full h-full bg-emerald-50 rounded-lg flex flex-col items-center justify-center gap-2 p-4 text-center">
                  <CheckCircle2 aria-hidden="true" className="w-10 h-10 text-emerald-600" />
                  <span className="text-emerald-800 text-sm font-bold">2FA sudah aktif</span>
                  <span className="text-emerald-700 text-xs">QR dan secret tidak ditampilkan lagi setelah enrollment.</span>
                </div>
              ) : twoFaLoadError ? (
                <div className="w-full h-full bg-rose-50 rounded-lg flex flex-col items-center justify-center gap-2 p-4 text-center">
                  <span className="text-rose-700 text-sm font-bold">Status 2FA belum termuat</span>
                  <span className="text-rose-600 text-xs">Muat ulang halaman atau kelola di menu Keamanan &amp; Whitelist IP.</span>
                </div>
              ) : (
                <div className="w-full h-full bg-stone-100 animate-pulse motion-reduce:animate-none rounded-lg flex items-center justify-center">
                  <span className="text-stone-400 text-sm">Memuat QR...</span>
                </div>
              )}
            </div>
            <div className="flex-1 space-y-4">
              <div className="bg-stone-950 p-4 rounded-xl border border-stone-800 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-stone-400 uppercase font-bold tracking-wider">Konfigurasi Secret Key 2FA</p>
                  <p className="text-[11px] font-mono text-stone-500 mt-1">
                    ENV: ADMIN_TOTP_SECRET (disembunyikan dari UI demi keamanan)
                  </p>
                </div>
                <EnvStatusBadge
                  active={totpConfiguredViaEnv}
                  labelActive="CONNECTED"
                  labelInactive="Sesi Ephemeral"
                />
              </div>

              {!is2FAEnabled && (
                <div className="pt-2 space-y-3">
                  <label className="block text-sm font-medium text-stone-300">
                    Masukkan 6 digit kode token untuk aktivasi:
                  </label>
                  <div className="flex gap-3">
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      aria-label="Kode 2FA 6 digit"
                      value={totpToken}
                      onChange={(e) => setTotpToken(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      onKeyDown={(e) => { if (e.key === 'Enter') void handleVerify2FA(); }}
                      className="flex-1 px-4 py-3 bg-stone-950 border border-stone-800 rounded-xl text-stone-100 font-mono tracking-[0.25em] text-lg text-center focus:border-blue-600 focus:outline-none"
                      placeholder="123456"
                    />
                    <button
                      type="button"
                      onClick={handleVerify2FA}
                      disabled={totpToken.length !== 6 || verifying2FA || !loaded}
                      className="min-h-[44px] px-6 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {verifying2FA ? 'Memverifikasi…' : 'Verifikasi'}
                    </button>
                  </div>
                </div>
              )}

              {is2FAEnabled && (
                <div className="mt-4 flex items-center gap-3 p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-emerald-400">
                  <CheckCircle2 aria-hidden="true" className="w-5 h-5 shrink-0" />
                  <p className="text-sm font-medium">Autentikasi Dua Langkah (2FA) telah aktif dan terverifikasi.</p>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="bg-stone-900 border border-stone-800 rounded-2xl p-6 shadow-sm">
          <h2 className="text-lg font-bold text-stone-100 mb-6 flex items-center gap-2">
            <Shield aria-hidden="true" className="w-5 h-5 text-blue-500" /> Keamanan Admin
          </h2>

          {messages['security'] && (
            <div
              className={`p-4 rounded-xl flex items-center gap-3 mb-6 ${
                messages['security'].type === 'success'
                  ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400'
                  : 'bg-rose-500/10 border border-rose-500/20 text-rose-400'
              }`}
            >
              {messages['security'].type === 'success' ? (
                <CheckCircle2 aria-hidden="true" className="w-5 h-5" />
              ) : (
                <AlertTriangle aria-hidden="true" className="w-5 h-5" />
              )}
              <p className="text-sm font-medium">{messages['security'].text}</p>
            </div>
          )}

          {(() => {
            const maxIps = 3;
            const envIps = envStatus.adminIpWhitelistIps.slice(0, maxIps);
            const remainingDashboardSlots = Math.max(0, maxIps - envIps.length);
            const slots = Array.from({ length: remainingDashboardSlots }, (_, idx) => ipSlots[idx] || '');
            const currentDashboardIps = Array.from(new Set(slots.map((s) => s.trim()).filter(Boolean)));
            const totalUniqueIps = Array.from(new Set([...envIps, ...currentDashboardIps])).slice(0, maxIps);
            const isFull = totalUniqueIps.length >= maxIps;
            const isCurrentIpAlreadyAdded = Boolean(detectedClientIp && totalUniqueIps.includes(detectedClientIp));

            const updateSlot = (slotIdx: number, value: string) => {
              const next = [...ipSlots];
              next[slotIdx] = value;
              setIpSlots(next);
              setAdminIpWhitelist(
                next
                  .slice(0, remainingDashboardSlots)
                  .map((s) => s.trim())
                  .filter(Boolean)
                  .join(', ')
              );
            };

            const addMyIpToNextSlot = () => {
              if (!detectedClientIp || isFull || isCurrentIpAlreadyAdded) return;
              const emptyIdx = slots.findIndex((v) => !v.trim());
              if (emptyIdx >= 0) {
                updateSlot(emptyIdx, detectedClientIp);
              }
            };

            return (
              <div className="space-y-6">
                <div className="p-4 rounded-xl bg-stone-950 border border-stone-800 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-stone-200">Admin IP Whitelist (ENV Server)</div>
                      <div className="text-[11px] font-mono text-stone-500">
                        ENV: ADMIN_IP_WHITELIST (maksimal {maxIps} IP, pisahkan koma)
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                          isFull
                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                            : 'bg-stone-900 text-stone-300 border-stone-700'
                        }`}
                      >
                        {totalUniqueIps.length} / {maxIps} IP Terpakai
                      </span>
                      <EnvStatusBadge
                        active={envStatus.adminIpWhitelist}
                        labelActive="AKTIF DI ENV"
                        labelInactive="Belum diset di ENV"
                      />
                    </div>
                  </div>

                  {envIps.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {envIps.map((ip, idx) => (
                        <span
                          key={ip}
                          className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 font-mono text-[11px]"
                        >
                          Slot #{idx + 1} (ENV): {ip}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-stone-400">
                      Tambahkan <code className="text-blue-400">ADMIN_IP_WHITELIST=&quot;{detectedClientIp || 'IP_ANDA'}&quot;</code> pada file <code className="text-blue-400">.env</code> server (maks. {maxIps} IP) atau isi langsung pada slot di bawah ini.
                    </p>
                  )}

                  {detectedClientIp && (
                    <div className="pt-2 border-t border-stone-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <div className="text-stone-400">
                        IP Anda saat ini: <span className="font-mono text-blue-400 font-bold">{detectedClientIp}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => copyToClipboard(detectedClientIp, 'clientIp')}
                          className="min-h-[44px] px-2.5 py-1 bg-stone-800 hover:bg-stone-700 text-stone-200 rounded-lg text-[11px] font-bold"
                        >
                          {copiedUrl === 'clientIp' ? 'IP Tersalin!' : 'Salin IP'}
                        </button>
                        {remainingDashboardSlots > 0 && (
                          <button
                            type="button"
                            disabled={isFull || isCurrentIpAlreadyAdded}
                            onClick={addMyIpToNextSlot}
                            className="min-h-[44px] px-2.5 py-1 bg-blue-600/15 hover:bg-blue-600/25 text-blue-400 border border-blue-600/30 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Plus aria-hidden="true" className="w-3 h-3" />
                            {isCurrentIpAlreadyAdded
                              ? 'IP Sudah Terdaftar'
                              : isFull
                              ? 'Slot Penuh (3/3)'
                              : 'Tambah IP Saya'}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-sm font-bold text-stone-300 mb-1">
                    Slot IP Whitelist Tambahan (Maksimal {maxIps} IP Total)
                  </label>
                  <p className="text-xs text-stone-500 mb-3">
                    Digabungkan dengan <code className="text-blue-400">ADMIN_IP_WHITELIST</code> di ENV hingga maksimal {maxIps} IP. IP lokal (127.0.0.1, localhost) otomatis diizinkan. Kosongkan semua slot (ENV &amp; sini) jika ingin mengizinkan semua IP.
                  </p>

                  {remainingDashboardSlots === 0 ? (
                    <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200">
                      Seluruh {maxIps} slot IP Whitelist sudah terisi di Environment Variable (<code className="text-blue-400">ADMIN_IP_WHITELIST</code>).
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {slots.map((slotVal, idx) => (
                        <div key={idx} className="space-y-1.5">
                          <label className="block text-[11px] font-bold uppercase tracking-wider text-stone-400">
                            IP Whitelist #{envIps.length + idx + 1}
                          </label>
                          <div className="relative">
                            <input
                              type="text"
                              value={slotVal}
                              onChange={(e) => updateSlot(idx, e.target.value)}
                              placeholder={`Contoh: 114.79.20.${150 + idx}`}
                              className="w-full bg-stone-950 border border-stone-800 rounded-xl pl-3.5 pr-9 py-2.5 text-sm font-mono text-stone-200 focus:outline-none focus:border-blue-600 transition-colors"
                            />
                            {slotVal && (
                              <button
                                type="button"
                                onClick={() => updateSlot(idx, '')}
                                title="Hapus IP dari slot ini" aria-label={`Hapus IP dari slot ${envIps.length + idx + 1}`}
                                className="absolute right-0 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center text-stone-500 hover:text-rose-400 transition-colors"
                              >
                                <X aria-hidden="true" className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex justify-end border-t border-stone-800 pt-6">
                  <button
                    type="button"
                    disabled={!loaded || savingSection !== null}
                    aria-busy={savingSection === 'security'}
                    onClick={() => handleSaveSection('security', 'Pengaturan Keamanan Admin berhasil diperbarui!')}
                    className="px-5 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl flex items-center gap-2 transition-colors text-sm min-h-[44px] disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Save aria-hidden="true" className="w-4 h-4" /> Simpan Keamanan Admin
                  </button>
                </div>
              </div>
            );
          })()}
        </div>

        <div className="bg-stone-900 border border-rose-500/20 rounded-2xl p-6 shadow-sm">
          <h2 className="text-lg font-bold text-rose-500 mb-6 flex items-center gap-2">
            <AlertTriangle aria-hidden="true" className="w-5 h-5" /> Zona Berbahaya
          </h2>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 border border-rose-500/20 bg-rose-500/5 rounded-xl">
            <div>
              <p className="font-bold text-stone-200">Mode Perawatan</p>
              <p className="text-sm text-stone-400 mt-1">
                Menutup akses non-admin sementara. Atur pesan khusus, notifikasi kompensasi & tambah hari di menu Perawatan & Kompensasi.
              </p>
              {maintenance !== loadedMaintenance && (
                <p role="status" className="text-xs font-bold text-blue-400 mt-2">
                  Perubahan mode perawatan belum tersimpan — tekan Simpan Semua Perubahan di bawah.
                </p>
              )}
              <a
                href="/admin/maintenance"
                className="inline-block text-xs font-bold text-blue-400 hover:underline mt-2"
              >
                Kelola Perawatan, Kompensasi & Tambah Hari →
              </a>
            </div>
            <button
              type="button"
              aria-pressed={maintenance}
              disabled={!loaded}
              onClick={() => setMaintenance(!maintenance)}
              className={`min-h-[44px] px-4 py-2 font-bold rounded-lg transition-colors shrink-0 disabled:opacity-50 ${
                maintenance ? 'bg-rose-500 text-stone-950' : 'bg-stone-800 text-stone-300 hover:bg-stone-700'
              }`}
            >
              {maintenance ? 'Nonaktifkan Perawatan' : 'Aktifkan Perawatan'}
            </button>
          </div>
        </div>

        <div className="flex justify-end">
          {messages['all'] && (
            <div
              role={messages['all'].type === 'error' ? 'alert' : 'status'}
              className={`p-4 rounded-xl flex items-center gap-3 mr-4 ${
                messages['all'].type === 'success'
                  ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400'
                  : 'bg-rose-500/10 border border-rose-500/20 text-rose-400'
              }`}
            >
              {messages['all'].type === 'success' ? (
                <CheckCircle2 aria-hidden="true" className="w-5 h-5" />
              ) : (
                <AlertTriangle aria-hidden="true" className="w-5 h-5" />
              )}
              <p className="text-sm font-medium">{messages['all'].text}</p>
            </div>
          )}
          <button
            type="button"
            onClick={() => handleSaveSection('all', 'Semua perubahan berhasil disimpan!')}
            className="min-h-[44px] px-6 py-3 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl flex items-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Save aria-hidden="true" className="w-5 h-5" /> Simpan Semua Perubahan
          </button>
        </div>
      </div>
    </div>
  );
};
