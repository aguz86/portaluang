import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';

/**
 * Polling realtime menu operasional admin.
 * Data tetap dibaca dari API server yang sumbernya Supabase; hook ini hanya
 * memuat ulang berkala saat tab terlihat, saat tab kembali aktif, dan saat
 * jendela mendapat fokus. Request yang masih berjalan tidak ditumpuk.
 */
export function useAdminRealtime(
  refresh: () => Promise<unknown> | unknown,
  intervalMs = 20000,
) {
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const busyRef = useRef(false);

  const refreshNow = useCallback(async (force?: unknown) => {
    if (busyRef.current) return;
    // Jangan timpa form saat admin sedang mengetik; tombol manual (force) tetap jalan.
    const el = document.activeElement as HTMLElement | null;
    const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
    if (typing && force !== true && !(force && typeof force === 'object')) return;
    busyRef.current = true;
    setRefreshing(true);
    try {
      const result = await refreshRef.current();
      if (result !== false) setLastUpdated(new Date());
    } catch {
      // Halaman masing-masing sudah menampilkan error muatnya sendiri;
      // waktu update tidak dimajukan bila muat ulang gagal.
    } finally {
      busyRef.current = false;
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void refreshNow();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshNow();
    }, intervalMs);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshNow();
    };
    const onFocus = () => void refreshNow();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
    };
  }, [intervalMs, refreshNow]);

  return { lastUpdated, refreshing, refreshNow, intervalSeconds: Math.round(intervalMs / 1000) };
}

export function formatWibTime(value: Date | null): string {
  if (!value) return 'belum diperbarui';
  return `${value.toLocaleTimeString('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })} WIB`;
}

export function AdminRealtimeBadge({
  lastUpdated,
  refreshing,
  onRefresh,
  intervalSeconds = 20,
}: {
  lastUpdated: Date | null;
  refreshing: boolean;
  onRefresh: () => void;
  intervalSeconds?: number;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
      <span className="inline-flex items-center gap-2 font-bold">
        <span className={`h-2 w-2 rounded-full bg-emerald-400 ${refreshing ? 'animate-ping' : 'animate-pulse'}`} />
        Realtime Supabase
      </span>
      <span className="text-emerald-100/80">
        Terakhir diperbarui: <span className="font-semibold text-emerald-100">{formatWibTime(lastUpdated)}</span>
        {' '}• otomatis tiap {intervalSeconds} detik saat tab terbuka
      </span>
      <button
        type="button"
        onClick={onRefresh}
        disabled={refreshing}
        className="ml-auto inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-emerald-400/30 px-3 py-1.5 font-bold text-emerald-100 hover:bg-emerald-400/15 disabled:opacity-50"
      >
        <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
        Perbarui sekarang
      </button>
    </div>
  );
}
