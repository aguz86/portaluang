import { useEffect, useRef } from 'react';

/**
 * Polling realtime ringan untuk halaman publik: data admin/Supabase tampil
 * tanpa reload. Hanya jalan saat tab terlihat, plus refresh saat tab
 * kembali fokus/terlihat. Beban kecil: satu fetch per interval per tab aktif.
 * Pemuatan awal tetap tanggung jawab pemanggil (agar spinner awal utuh).
 */
export function useRealtimePoll(load: () => void, intervalMs = 60_000, enabled = true) {
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (!enabled) return;
    const run = () => {
      if (document.visibilityState === 'visible') loadRef.current();
    };
    const timer = setInterval(run, intervalMs);
    const onVisible = () => {
      if (document.visibilityState === 'visible') loadRef.current();
    };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [intervalMs, enabled]);
}
