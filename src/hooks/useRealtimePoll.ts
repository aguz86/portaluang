import { useEffect, useRef } from 'react';

/**
 * Polling realtime ringan untuk halaman publik: data admin/Supabase tampil
 * tanpa reload. Hanya jalan saat tab terlihat, plus refresh saat tab
 * kembali fokus/terlihat, koneksi kembali online, atau halaman dipulihkan
 * dari bfcache. Beban kecil: satu fetch per interval per tab aktif.
 * Pemuatan awal tetap tanggung jawab pemanggil (agar spinner awal utuh).
 */

export const POLL_MIN_MS = 5_000;
export const POLL_MAX_MS = 3_600_000;
export const POLL_DEFAULT_MS = 60_000;

/**
 * Interval korup dari pemanggil (0/negatif/NaN/Infinity/string) sebelumnya
 * diteruskan apa adanya ke setInterval: 0/negatif/NaN berarti fetch spam
 * secepat browser sanggup, dan nilai di atas 2^31-1 meluap jadi nyaris 0.
 * Sekarang hanya angka finite yang diterima, dijepit 5 detik–1 jam;
 * selain itu jatuh ke bawaan 60 detik.
 */
export function clampPollInterval(intervalMs: unknown): number {
  const n = typeof intervalMs === 'number' ? intervalMs : Number.NaN;
  if (!Number.isFinite(n)) return POLL_DEFAULT_MS;
  return Math.min(POLL_MAX_MS, Math.max(POLL_MIN_MS, Math.round(n)));
}

export function useRealtimePoll(load: () => void, intervalMs = POLL_DEFAULT_MS, enabled = true) {
  const loadRef = useRef(load);
  // Perbarui ref sesudah render, bukan saat render (render yang dibuang
  // React tidak boleh mengganti callback yang sedang dipakai polling).
  useEffect(() => {
    loadRef.current = load;
  });

  const interval = clampPollInterval(intervalMs);
  // Boolean ketat: string "false"/0 dari data korup tidak menyalakan polling.
  const active = enabled === true;

  useEffect(() => {
    if (!active) return;
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    let disposed = false;
    let inFlight = false;
    let inFlightSince = 0;
    let lastRunAt = 0;

    const run = (force = false) => {
      if (disposed) return;
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      // focus + visibilitychange + pageshow bisa menembak bersamaan saat
      // kembali ke tab: satu refresh saja, bukan dua-tiga fetch dobel.
      if (now - lastRunAt < (force ? 250 : 1_000)) return;
      // Load async yang lambat tidak ditumpuk tick berikutnya (respons lama
      // bisa menimpa yang baru di pemanggil tanpa seq guard). Guard dilepas
      // paksa sesudah batas wajar agar promise yang tidak pernah selesai
      // tidak mematikan polling selamanya.
      if (inFlight && now - inFlightSince < Math.max(interval * 2, 30_000)) return;
      lastRunAt = now;
      let result: unknown;
      try {
        result = loadRef.current();
      } catch {
        // Load yang melempar sinkron tidak boleh jadi uncaught error
        // berulang tiap interval; tick berikutnya tetap dicoba.
        return;
      }
      if (result && typeof (result as Promise<unknown>).then === 'function') {
        inFlight = true;
        inFlightSince = now;
        (result as Promise<unknown>).then(
          () => { inFlight = false; },
          () => { inFlight = false; },
        );
      }
    };

    const timer = setInterval(() => run(), interval);
    const onVisible = () => run();
    const onOnline = () => run(true);
    const onPageShow = (event: PageTransitionEvent) => {
      // Pulih dari bfcache: focus/visibilitychange tidak selalu menembak,
      // data bisa basi berjam-jam tanpa refresh.
      if (event.persisted) run(true);
    };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      disposed = true;
      clearInterval(timer);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [interval, active]);
}
