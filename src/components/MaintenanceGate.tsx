import React, { useEffect, useRef, useState } from 'react';
import { useLocation, Link } from 'react-router-dom';
import { Wrench, Gift, RefreshCw, Clock, ShieldCheck, X, ArrowRight, Sparkles } from 'lucide-react';
import { safeParseJson } from '../utils/safeFetch';
import { useLanguage } from '../i18n';
import { getCurrentAuthIdentity } from '../utils/auth';
import { useRealtimePoll } from '../hooks/useRealtimePoll';

/* Data konfigurasi berasal dari server/admin: teks raksasa/berkarakter
   kontrol-bidi sebelumnya dirender utuh memenuhi layar pemeliharaan.
   Hanya string, NFKC, karakter format dibuang, cap per code point. */
const cleanText = (value: unknown, max: number): string => {
  if (typeof value !== 'string') return '';
  const cleaned = value
    .normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(cleaned).slice(0, max).join('').trim();
};

const textOr = (value: unknown, fallback = '', max = 300): string =>
  cleanText(value, max) || fallback;

/* Boolean ketat: `enabled: "false"`/`0`/`"nonaktif"` sebelumnya truthy
   lewat Boolean() sehingga SEMUA user terkunci layar pemeliharaan palsu
   walau admin sudah mematikan. Nilai tak dikenal fail-closed (mati),
   kecuali pemanggil memberi fallback eksplisit. */
const strictBool = (value: unknown, fallback = false): boolean => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1 ? true : value === 0 ? false : fallback;
  if (typeof value !== 'string') return fallback;
  const v = value.normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, '').trim().toLowerCase();
  if (['true', '1', 'ya', 'aktif', 'on', 'yes'].includes(v)) return true;
  if (['false', '0', 'tidak', 'nonaktif', 'non-aktif', 'off', 'no', ''].includes(v)) return false;
  return fallback;
};

/* Email dukungan ketat selaras lane lain: label hyphen tepi dan TLD
   satu huruf ditolak, punycode sah, fullwidth dinormalisasi. */
const cleanEmail = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  const email = value.normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, '').trim().toLowerCase().replace(/\.$/, '');
  if (email.length > 254) return '';
  return /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.(?:[a-z]{2,}|xn--[a-z0-9-]+)$/.test(email)
    ? email
    : '';
};

/* Instan ketat: tanggal mustahil (2026-02-31) sebelumnya di-rollover
   Date jadi Maret, epoch detik terbaca 1970. Hanya ISO kalender sah
   atau epoch detik/milidetik desimal polos dalam jendela wajar. */
const parseInstant = (value: unknown): Date | null => {
  let ms: number | null = null;
  if (typeof value === 'number' && Number.isFinite(value)) {
    ms = value < 1e11 ? value * 1000 : value;
  } else if (typeof value === 'string') {
    const v = value.normalize('NFKC').replace(/[\u200b-\u200f\u2060-\u2064\ufeff]/g, '').trim();
    if (/^\d{10}(\d{3})?$/.test(v)) {
      const n = Number(v);
      ms = v.length === 10 ? n * 1000 : n;
    } else {
      const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?\s*(Z|[+-]\d{2}:?\d{2})?)?$/.exec(v);
      if (!m) return null;
      const [, y, mo, d, h = '0', mi = '0', s = '0'] = m;
      const probe = new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s));
      if (
        probe.getUTCFullYear() !== +y || probe.getUTCMonth() !== +mo - 1 || probe.getUTCDate() !== +d ||
        probe.getUTCHours() !== +h || probe.getUTCMinutes() !== +mi || probe.getUTCSeconds() !== +s
      ) return null;
      const parsed = Date.parse(v.includes('T') || v.includes(' ') ? v.replace(' ', 'T') : `${v}T00:00:00Z`);
      ms = Number.isNaN(parsed) ? null : parsed;
    }
  }
  if (ms === null || !Number.isFinite(ms)) return null;
  const now = Date.now();
  if (ms < now - 366 * 864e5 || ms > now + 10 * 366 * 864e5) return null;
  return new Date(ms);
};

/* Hari bonus: string tergrup/fullwidth sah terbaca, boolean/hex
   ditolak, dijepit 0..3650 agar banner tidak menjanjikan ribuan tahun. */
const cleanBonusDays = (value: unknown): number => {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? Math.min(3650, Math.max(0, Math.floor(value))) : 0;
  }
  if (typeof value !== 'string') return 0;
  const v = value.normalize('NFKC').replace(/[\u200b-\u200f\u2060-\u2064\ufeff\s]/g, '');
  if (!/^\d{1,3}(?:[.,]\d{3})*$|^\d+$/.test(v)) return 0;
  const n = Number(v.replace(/[.,](?=\d{3}\b)/g, ''));
  return Number.isFinite(n) ? Math.min(3650, Math.max(0, Math.floor(n))) : 0;
};

export interface MaintenanceConfig {
  enabled: boolean;
  title: string;
  message: string;
  estimatedEnd?: string;
  compensationBannerEnabled: boolean;
  compensationBannerText: string;
  updatedAt?: string | null;
}

export interface UserCompensationNotice {
  id: string;
  bonusDays: number;
  reason: string;
  newExpiresAt: string;
  createdAt: string;
}

export const MaintenanceGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { lang } = useLanguage();
  const en = lang === 'en';
  const location = useLocation();
  /* Segmen persis: `/administrator` publik sebelumnya ikut bypass
     pemeliharaan, `/ADMIN` kapital tidak dikenali rute admin. */
  const isAdminRoute = /^\/admin(?:\/|$)/i.test(location.pathname);
  const [loading, setLoading] = useState(!isAdminRoute);
  const [appName, setAppName] = useState('Portal Uang');
  const [supportEmail, setSupportEmail] = useState('support@portaluang.id');
  const [config, setConfig] = useState<MaintenanceConfig | null>(null);
  const [checking, setChecking] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [statusSeq, setStatusSeq] = useState(0);
  const seqRef = useRef(0);
  const manualBusyRef = useRef(false);

  const checkMaintenance = async (manual = false) => {
    /* Guard sinkron: klik/Enter kedua di tick yang sama tidak
       mengirim dua cek; respons lama tidak menimpa yang baru. */
    if (manual) {
      if (manualBusyRef.current) return;
      manualBusyRef.current = true;
      setChecking(true);
      setStatusMsg('');
    }
    const seq = ++seqRef.current;
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 15000);
      let res: Response;
      try {
        res = await fetch('/api/public-settings', { cache: 'no-store', signal: controller.signal });
      } finally {
        window.clearTimeout(timer);
      }
      const data = await safeParseJson(res);
      if (seq !== seqRef.current) return;
      if (res.ok && data?.success === true) {
        setAppName(textOr(data.appName, 'Portal Uang', 40));
        setSupportEmail(cleanEmail(data.supportEmail) || 'support@portaluang.id');
        if (data.maintenanceConfig && typeof data.maintenanceConfig === 'object' && !Array.isArray(data.maintenanceConfig)) {
          const raw = data.maintenanceConfig;
          const enabled = strictBool(raw.enabled);
          setConfig({
            enabled,
            title: textOr(raw.title, '', 120),
            message: textOr(raw.message, '', 600),
            estimatedEnd: textOr(raw.estimatedEnd, '', 80),
            compensationBannerEnabled: strictBool(raw.compensationBannerEnabled),
            compensationBannerText: textOr(raw.compensationBannerText, '', 600),
            updatedAt: cleanText(raw.updatedAt, 80) || null,
          });
          if (manual && enabled) {
            setStatusMsg(en ? 'Still under maintenance. Please try again later.' : 'Masih dalam pemeliharaan. Coba lagi nanti.');
            setStatusSeq((n) => n + 1);
          }
        } else {
          setConfig({
            enabled: strictBool(data.maintenance),
            title: 'Sistem Sedang Dalam Pemeliharaan',
            message:
              'Kami sedang melakukan pemeliharaan dan peningkatan server agar layanan semakin cepat & stabil. Data keuangan kamu tetap aman.',
            estimatedEnd: '',
            compensationBannerEnabled: false,
            compensationBannerText: '',
            updatedAt: null,
          });
        }
      }
    } catch {
      // Fail open on transient network error
      if (manual && seq === seqRef.current) {
        setStatusMsg(en ? 'Could not check the status. Check your connection and try again.' : 'Status belum bisa dicek. Periksa koneksi lalu coba lagi.');
        setStatusSeq((n) => n + 1);
      }
    } finally {
      if (manual) manualBusyRef.current = false;
      if (seq === seqRef.current) {
        setLoading(false);
        setChecking(false);
      }
    }
  };

  useEffect(() => {
    if (!isAdminRoute) {
      checkMaintenance();
    } else {
      setLoading(false);
    }
  }, [isAdminRoute, location.pathname]);

  // Realtime: admin menyalakan/mematikan mode perawatan berlaku tanpa
  // reload — user tidak terjebak di halaman perawatan setelah selesai.
  useRealtimePoll(() => { void checkMaintenance(); }, 30_000, !isAdminRoute);

  if (isAdminRoute) {
    return <>{children}</>;
  }

  if (loading && !config) {
    return <>{children}</>;
  }

  if (config?.enabled) {
    /* Estimasi ISO/epoch ditampilkan tanggal+jam WIB bahasa awam;
       teks bebas admin yang bukan tanggal tampil apa adanya (tercap).
       Estimasi yang sudah lewat sehari tidak dijanjikan lagi. */
    const estimateDate = parseInstant(config.estimatedEnd);
    const estimateText = estimateDate
      ? estimateDate.getTime() < Date.now() - 864e5
        ? ''
        : estimateDate.toLocaleString(en ? 'en-GB' : 'id-ID', {
            day: 'numeric', month: 'long', year: 'numeric',
            hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Jakarta',
          }) + ' WIB'
      : config.estimatedEnd;
    return (
      <main className="min-h-[100dvh] bg-[#F4F7FC] text-slate-900 flex items-center justify-center p-4" aria-labelledby="pu-maintenance-title">
        <div className="max-w-xl w-full bg-white border border-slate-200/80 rounded-3xl p-7 sm:p-10 shadow-[0_8px_30px_rgba(15,23,42,0.06)] space-y-6 text-center">
          <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB]">
            {en ? 'Maintenance Mode' : 'Mode Perawatan'} &bull; {appName}
          </div>

          <div className="w-16 h-16 mx-auto rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center text-[#2563EB]">
            <Wrench className="w-8 h-8" aria-hidden="true" />
          </div>

          <div className="space-y-2.5">
            <h1 id="pu-maintenance-title" className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight break-words">
              {config.title || (en ? 'System Under Maintenance' : 'Sistem Sedang Dalam Pemeliharaan')}
            </h1>
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed break-words">
              {config.message ||
                (en
                  ? 'We are maintaining and upgrading the server so the service stays fast and stable. Your financial data remains safe.'
                  : 'Kami sedang melakukan pemeliharaan dan peningkatan server agar layanan semakin cepat & stabil. Data keuangan kamu tetap aman.')}
            </p>
          </div>

          {estimateText && (
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs sm:text-sm text-slate-700 font-semibold">
              <Clock className="w-4 h-4 text-[#2563EB] shrink-0" aria-hidden="true" />
              <span className="break-words">{en ? 'Estimated finish' : 'Estimasi Selesai'}: {estimateText}</span>
            </div>
          )}

          {config.compensationBannerEnabled && config.compensationBannerText && (
            <div className="text-left bg-[#EFF6FF] border border-blue-200 rounded-2xl p-4 sm:p-5 space-y-1.5">
              <div className="flex items-center gap-2 text-[#1D4ED8] text-xs font-bold uppercase tracking-wider">
                <Gift className="w-4 h-4 shrink-0" aria-hidden="true" />
                {en ? 'User Compensation Information' : 'Informasi Kompensasi Pengguna'}
              </div>
              <p className="text-xs sm:text-sm text-slate-700 leading-relaxed break-words">
                {config.compensationBannerText}
              </p>
            </div>
          )}

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => checkMaintenance(true)}
              disabled={checking}
              aria-busy={checking}
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white font-semibold text-sm transition-colors shadow-sm shadow-blue-600/20 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
            >
              <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin motion-reduce:animate-none' : ''}`} aria-hidden="true" />
              {checking ? (en ? 'Checking…' : 'Mengecek…') : en ? 'Check Status Again' : 'Cek Status Kembali'}
            </button>
            <Link
              to="/admin/login"
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
            >
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              {en ? 'Admin Login' : 'Login Admin'}
            </Link>
          </div>

          {statusMsg && (
            <p key={statusSeq} role="status" aria-live="polite" className="text-xs sm:text-sm font-semibold text-[#1D4ED8]">
              {statusMsg}
            </p>
          )}

          <p className="text-xs text-slate-500 pt-3 border-t border-slate-100">
            {en ? 'Need urgent help? Contact us at' : 'Butuh bantuan mendesak? Hubungi kami di'}{' '}
            {supportEmail ? (
              <a
                href={`mailto:${supportEmail}`}
                className="inline-flex min-h-[44px] items-center break-all font-semibold text-[#2563EB] hover:text-[#1D4ED8] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded"
              >
                {supportEmail}
              </a>
            ) : (
              <span className="text-slate-700 font-semibold">{supportEmail}</span>
            )}
          </p>
        </div>
      </main>
    );
  }

  return <>{children}</>;
};

export const CompensationNoticeBanner: React.FC<{
  maintenanceConfig: MaintenanceConfig | null;
  userCompensationNotice: UserCompensationNotice | null;
  onViewProfile: () => void;
}> = ({ maintenanceConfig, userCompensationNotice, onViewProfile }) => {
  const { lang } = useLanguage();
  const en = lang === 'en';
  // Penanda tutup banner per akun: kunci global lama membuat banner
  // kompensasi yang ditutup akun A ikut hilang untuk akun B.
  const dismissedStorageKey = (() => {
    const { key } = getCurrentAuthIdentity();
    return key ? `pu_dismissed_compensation_key:${key}` : '';
  })();
  const [dismissedKey, setDismissedKey] = useState<string | null>(() => {
    try {
      return dismissedStorageKey ? localStorage.getItem(dismissedStorageKey) : null;
    } catch {
      return null;
    }
  });

  /* Kunci dismiss tercap: teks banner raksasa sebelumnya tersimpan utuh
     ke localStorage tiap dismiss. Id/teks dibersihkan dulu. */
  const noticeId = cleanText(userCompensationNotice?.id, 80);
  const globalText = cleanText(maintenanceConfig?.compensationBannerText, 600);
  const activeKey = noticeId
    ? `user_${noticeId}`
    : strictBool(maintenanceConfig?.compensationBannerEnabled) && globalText
    ? `global_${cleanText(maintenanceConfig.updatedAt, 80) || globalText.slice(0, 120)}`
    : null;

  if (!activeKey || dismissedKey === activeKey) return null;

  const bonusDays = cleanBonusDays(userCompensationNotice?.bonusDays);
  const hasPersonalBonus = bonusDays > 0;
  const expDate = parseInstant(userCompensationNotice?.newExpiresAt);
  const formattedExp =
    expDate
      ? expDate.toLocaleDateString(en ? 'en-US' : 'id-ID', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
          timeZone: 'Asia/Jakarta',
        })
      : '';

  const handleDismiss = () => {
    try {
      if (dismissedStorageKey) localStorage.setItem(dismissedStorageKey, activeKey);
    } catch {
      // ignore
    }
    setDismissedKey(activeKey);
  };

  return (
    <div role="status" className="bg-[#EFF6FF] border-b border-blue-200 px-4 py-3 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3">
          <div className="p-2 rounded-xl bg-blue-100 text-[#1D4ED8] shrink-0">
            <Gift className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="text-xs sm:text-sm">
            <div className="font-bold text-[#1D4ED8] flex items-center gap-1.5 flex-wrap">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              {hasPersonalBonus
                ? en
                  ? `Subscription Compensation +${bonusDays} Days Added!`
                  : `Kompensasi Masa Langganan +${bonusDays} Hari Telah Ditambahkan!`
                : en
                  ? 'System Compensation Notice'
                  : 'Pemberitahuan Kompensasi Sistem'}
            </div>
            <p className="text-slate-700 mt-0.5 break-words">
              {hasPersonalBonus ? (
                <>
                  {textOr(userCompensationNotice!.reason, en ? 'Maintenance compensation' : 'Kompensasi pemeliharaan', 300)}.{' '}
                  {en ? 'Your plan is now active until' : 'Masa aktif kamu kini berlaku hingga'}{' '}
                  <strong className="text-slate-900">{formattedExp || (en ? 'the updated date in your profile' : 'tanggal terbaru di profil kamu')}</strong> (Invoice: <span className="font-mono text-[#1D4ED8] font-semibold">{noticeId || '-'}</span>).
                </>
              ) : (
                globalText
              )}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
          <button
            type="button"
            onClick={onViewProfile}
            className="inline-flex min-h-[44px] items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
          >
            {en ? 'View Billing' : 'Lihat Tagihan'}
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 hover:bg-blue-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            aria-label={en ? 'Dismiss notification' : 'Tutup notifikasi'}
            title={en ? 'Dismiss notification' : 'Tutup notifikasi'}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};
