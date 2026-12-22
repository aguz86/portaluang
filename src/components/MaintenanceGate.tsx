import React, { useEffect, useState } from 'react';
import { useLocation, Link } from 'react-router-dom';
import { Wrench, Gift, RefreshCw, Clock, ShieldCheck, X, ArrowRight, Sparkles } from 'lucide-react';
import { safeParseJson } from '../utils/safeFetch';
import { getCurrentAuthIdentity } from '../utils/auth';
import { useRealtimePoll } from '../hooks/useRealtimePoll';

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
  const location = useLocation();
  const isAdminRoute = location.pathname.startsWith('/admin');
  const [loading, setLoading] = useState(!isAdminRoute);
  const [appName, setAppName] = useState('Portal Uang');
  const [supportEmail, setSupportEmail] = useState('support@portaluang.id');
  const [config, setConfig] = useState<MaintenanceConfig | null>(null);

  const checkMaintenance = async () => {
    try {
      const res = await fetch('/api/public-settings', { cache: 'no-store' });
      const data = await safeParseJson(res);
      if (data?.success) {
        if (data.appName) setAppName(data.appName);
        if (data.supportEmail) setSupportEmail(data.supportEmail);
        if (data.maintenanceConfig) {
          setConfig(data.maintenanceConfig);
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
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isAdminRoute) {
      checkMaintenance();
    } else {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdminRoute, location.pathname]);

  // Realtime: admin menyalakan/mematikan mode perawatan berlaku tanpa
  // reload — user tidak terjebak di halaman perawatan setelah selesai.
  useRealtimePoll(checkMaintenance, 30_000, !isAdminRoute);

  if (isAdminRoute) {
    return <>{children}</>;
  }

  if (loading && !config) {
    return <>{children}</>;
  }

  if (config?.enabled) {
    return (
      <div className="min-h-screen bg-[#F4F7FC] text-slate-900 flex items-center justify-center p-4">
        <div className="max-w-xl w-full bg-white border border-slate-200/80 rounded-3xl p-7 sm:p-10 shadow-[0_8px_30px_rgba(15,23,42,0.06)] space-y-6 text-center">
          <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB]">
            Mode Perawatan &bull; {appName}
          </div>

          <div className="w-16 h-16 mx-auto rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center text-[#2563EB]">
            <Wrench className="w-8 h-8" />
          </div>

          <div className="space-y-2.5">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              {config.title || 'Sistem Sedang Dalam Pemeliharaan'}
            </h1>
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
              {config.message ||
                'Kami sedang melakukan pemeliharaan dan peningkatan server agar layanan semakin cepat & stabil. Data keuangan kamu tetap aman.'}
            </p>
          </div>

          {config.estimatedEnd && (
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs sm:text-sm text-slate-700 font-semibold">
              <Clock className="w-4 h-4 text-[#2563EB] shrink-0" />
              <span>Estimasi Selesai: {config.estimatedEnd}</span>
            </div>
          )}

          {config.compensationBannerEnabled && config.compensationBannerText && (
            <div className="text-left bg-emerald-50 border border-emerald-200 rounded-2xl p-4 sm:p-5 space-y-1.5">
              <div className="flex items-center gap-2 text-emerald-700 text-xs font-bold uppercase tracking-wider">
                <Gift className="w-4 h-4 shrink-0" />
                Informasi Kompensasi Pengguna
              </div>
              <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                {config.compensationBannerText}
              </p>
            </div>
          )}

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => checkMaintenance()}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold text-sm transition-colors shadow-sm shadow-blue-600/20 whitespace-nowrap"
            >
              <RefreshCw className="w-4 h-4" />
              Cek Status Kembali
            </button>
            <Link
              to="/admin/login"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <ShieldCheck className="w-4 h-4" />
              Login Admin
            </Link>
          </div>

          <p className="text-xs text-slate-500 pt-3 border-t border-slate-100">
            Butuh bantuan mendesak? Hubungi kami di <span className="text-slate-700 font-semibold">{supportEmail}</span>
          </p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};

export const CompensationNoticeBanner: React.FC<{
  maintenanceConfig: MaintenanceConfig | null;
  userCompensationNotice: UserCompensationNotice | null;
  onViewProfile: () => void;
}> = ({ maintenanceConfig, userCompensationNotice, onViewProfile }) => {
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

  const hasPersonalBonus = Boolean(userCompensationNotice && userCompensationNotice.bonusDays > 0);
  const formattedExp = userCompensationNotice?.newExpiresAt
    ? new Date(userCompensationNotice.newExpiresAt).toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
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
    <div className="bg-emerald-50 border-b border-emerald-200 px-4 py-3 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3">
          <div className="p-2 rounded-xl bg-emerald-100 text-emerald-700 shrink-0">
            <Gift className="w-4 h-4" />
          </div>
          <div className="text-xs sm:text-sm">
            <div className="font-bold text-emerald-800 flex items-center gap-1.5 flex-wrap">
              <Sparkles className="w-3.5 h-3.5" />
              {hasPersonalBonus
                ? `Kompensasi Masa Langganan +${userCompensationNotice!.bonusDays} Hari Telah Ditambahkan!`
                : 'Pemberitahuan Kompensasi Sistem'}
            </div>
            <p className="text-slate-700 mt-0.5">
              {hasPersonalBonus ? (
                <>
                  {userCompensationNotice!.reason}. Masa aktif kamu kini berlaku hingga{' '}
                  <strong className="text-slate-900">{formattedExp}</strong> (Invoice: <span className="font-mono text-emerald-700 font-semibold">{userCompensationNotice!.id}</span>).
                </>
              ) : (
                maintenanceConfig?.compensationBannerText
              )}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
          <button
            type="button"
            onClick={onViewProfile}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors whitespace-nowrap"
          >
            Lihat Tagihan
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Tutup notifikasi"
            className="min-w-[44px] min-h-[44px] grid place-items-center rounded-lg text-slate-500 hover:text-slate-800 hover:bg-emerald-100 transition-colors"
            title="Tutup notifikasi"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
