import React, { useEffect, useState } from 'react';
import { useLocation, Link } from 'react-router-dom';
import { Wrench, Gift, RefreshCw, Clock, ShieldCheck, X, ArrowRight, Sparkles } from 'lucide-react';
import { safeParseJson } from '../utils/safeFetch';
import { useLanguage } from '../i18n';
import { getCurrentAuthIdentity } from '../utils/auth';
import { useRealtimePoll } from '../hooks/useRealtimePoll';

const textOr = (value: unknown, fallback = ''): string =>
  typeof value === 'string' && value.trim() ? value : fallback;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
  const isAdminRoute = location.pathname.startsWith('/admin');
  const [loading, setLoading] = useState(!isAdminRoute);
  const [appName, setAppName] = useState('Portal Uang');
  const [supportEmail, setSupportEmail] = useState('support@portaluang.id');
  const [config, setConfig] = useState<MaintenanceConfig | null>(null);
  const [checking, setChecking] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const checkMaintenance = async (manual = false) => {
    if (manual) {
      setChecking(true);
      setStatusMsg('');
    }
    try {
      const res = await fetch('/api/public-settings', { cache: 'no-store' });
      const data = await safeParseJson(res);
      if (data?.success) {
        setAppName(textOr(data.appName, 'Portal Uang'));
        setSupportEmail(textOr(data.supportEmail, 'support@portaluang.id'));
        if (data.maintenanceConfig && typeof data.maintenanceConfig === 'object') {
          const raw = data.maintenanceConfig;
          setConfig({
            enabled: Boolean(raw.enabled),
            title: textOr(raw.title),
            message: textOr(raw.message),
            estimatedEnd: textOr(raw.estimatedEnd),
            compensationBannerEnabled: Boolean(raw.compensationBannerEnabled),
            compensationBannerText: textOr(raw.compensationBannerText),
            updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
          });
          if (manual && raw.enabled) {
            setStatusMsg(en ? 'Still under maintenance. Please try again later.' : 'Masih dalam pemeliharaan. Coba lagi nanti.');
          }
        } else {
          setConfig({
            enabled: Boolean(data.maintenance),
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
      if (manual) {
        setStatusMsg(en ? 'Could not check the status. Check your connection and try again.' : 'Status belum bisa dicek. Periksa koneksi lalu coba lagi.');
      }
    } finally {
      setLoading(false);
      setChecking(false);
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
    return (
      <main className="min-h-screen bg-[#F4F7FC] text-slate-900 flex items-center justify-center p-4" aria-labelledby="pu-maintenance-title">
        <div className="max-w-xl w-full bg-white border border-slate-200/80 rounded-3xl p-7 sm:p-10 shadow-[0_8px_30px_rgba(15,23,42,0.06)] space-y-6 text-center">
          <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB]">
            {en ? 'Maintenance Mode' : 'Mode Perawatan'} &bull; {appName}
          </div>

          <div className="w-16 h-16 mx-auto rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center text-[#2563EB]">
            <Wrench className="w-8 h-8" aria-hidden="true" />
          </div>

          <div className="space-y-2.5">
            <h1 id="pu-maintenance-title" className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              {config.title || (en ? 'System Under Maintenance' : 'Sistem Sedang Dalam Pemeliharaan')}
            </h1>
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
              {config.message ||
                (en
                  ? 'We are maintaining and upgrading the server so the service stays fast and stable. Your financial data remains safe.'
                  : 'Kami sedang melakukan pemeliharaan dan peningkatan server agar layanan semakin cepat & stabil. Data keuangan kamu tetap aman.')}
            </p>
          </div>

          {config.estimatedEnd && (
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs sm:text-sm text-slate-700 font-semibold">
              <Clock className="w-4 h-4 text-[#2563EB] shrink-0" aria-hidden="true" />
              <span>{en ? 'Estimated finish' : 'Estimasi Selesai'}: {config.estimatedEnd}</span>
            </div>
          )}

          {config.compensationBannerEnabled && config.compensationBannerText && (
            <div className="text-left bg-[#EFF6FF] border border-blue-200 rounded-2xl p-4 sm:p-5 space-y-1.5">
              <div className="flex items-center gap-2 text-[#1D4ED8] text-xs font-bold uppercase tracking-wider">
                <Gift className="w-4 h-4 shrink-0" aria-hidden="true" />
                {en ? 'User Compensation Information' : 'Informasi Kompensasi Pengguna'}
              </div>
              <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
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
              <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} aria-hidden="true" />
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
            <p role="status" aria-live="polite" className="text-xs sm:text-sm font-semibold text-[#1D4ED8]">
              {statusMsg}
            </p>
          )}

          <p className="text-xs text-slate-500 pt-3 border-t border-slate-100">
            {en ? 'Need urgent help? Contact us at' : 'Butuh bantuan mendesak? Hubungi kami di'}{' '}
            {EMAIL_RE.test(supportEmail) ? (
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

  const activeKey = userCompensationNotice?.id
    ? `user_${userCompensationNotice.id}`
    : maintenanceConfig?.compensationBannerEnabled
    ? `global_${maintenanceConfig.updatedAt || maintenanceConfig.compensationBannerText}`
    : null;

  if (!activeKey || dismissedKey === activeKey) return null;

  const bonusDays =
    userCompensationNotice && Number.isFinite(userCompensationNotice.bonusDays)
      ? Math.max(0, Math.floor(userCompensationNotice.bonusDays))
      : 0;
  const hasPersonalBonus = bonusDays > 0;
  const expDate = userCompensationNotice?.newExpiresAt ? new Date(userCompensationNotice.newExpiresAt) : null;
  const formattedExp =
    expDate && !Number.isNaN(expDate.getTime())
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
            <p className="text-slate-700 mt-0.5">
              {hasPersonalBonus ? (
                <>
                  {textOr(userCompensationNotice!.reason, en ? 'Maintenance compensation' : 'Kompensasi pemeliharaan')}.{' '}
                  {en ? 'Your plan is now active until' : 'Masa aktif kamu kini berlaku hingga'}{' '}
                  <strong className="text-slate-900">{formattedExp || (en ? 'the updated date in your profile' : 'tanggal terbaru di profil kamu')}</strong> (Invoice: <span className="font-mono text-[#1D4ED8] font-semibold">{textOr(userCompensationNotice!.id, '-')}</span>).
                </>
              ) : (
                textOr(maintenanceConfig?.compensationBannerText)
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
