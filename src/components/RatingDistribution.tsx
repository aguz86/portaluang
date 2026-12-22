import React from 'react';
import { Star } from 'lucide-react';
import { useLanguage } from '../i18n';

export type RatingDistributionData = Record<string, number>;

type Props = {
  distribution?: RatingDistributionData | null;
  count: number;
  average?: number;
  dark?: boolean;
};

/* Data ulasan berasal dari server/admin: nilai korup sebelumnya lolos
   Number() mentah — boolean true jadi 1 ulasan, "0x10" jadi 16, "1e3"
   jadi 1000, [5] jadi 5 — sedangkan bentuk sah "1.000" (grup ribuan ID)
   terbaca 1 dan digit fullwidth jadi NaN = 0. Parser ketat di bawah
   hanya menerima angka finite >= 0 atau string desimal polos/tergrup
   sesudah NFKC + buang karakter format. */
const FORMAT_CHARS = /[\u00AD\u034F\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;
const MAX_COUNT = 1_000_000_000;

const cleanCount = (value: unknown): number => {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? Math.min(MAX_COUNT, Math.floor(value)) : 0;
  }
  if (typeof value !== 'string') return 0;
  const text = value.normalize('NFKC').replace(FORMAT_CHARS, '').trim();
  if (/^\d+$/.test(text)) return Math.min(MAX_COUNT, Number(text));
  if (/^\d{1,3}([.,]\d{3})+$/.test(text)) return Math.min(MAX_COUNT, Number(text.replace(/[.,]/g, '')));
  if (/^\d+[.,]0+$/.test(text)) return Math.min(MAX_COUNT, Number(text.split(/[.,]/)[0]));
  return 0;
};

const cleanAverage = (value: unknown): number => {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 && value <= 5 ? value : 0;
  }
  if (typeof value !== 'string') return 0;
  const text = value.normalize('NFKC').replace(FORMAT_CHARS, '').trim();
  if (!/^\d+(?:[.,]\d+)?$/.test(text)) return 0;
  const parsed = Number(text.replace(',', '.'));
  return parsed > 0 && parsed <= 5 ? parsed : 0;
};

/** Distribusi bintang 5–1 dari ulasan yang disetujui: jumlah total + persen per bintang. */
export const RatingDistribution: React.FC<Props> = ({ distribution, count, average = 0, dark = false }) => {
  const { lang } = useLanguage();
  const en = lang === 'en';
  const locale = en ? 'en-US' : 'id-ID';
  const isDark = dark === true;

  /* Kunci distribusi salin-tempel fullwidth/ber-spasi ("5" fullwidth,
     " 5 ", "5.0") sebelumnya tidak ketemu dan baris bintang tampil nol
     padahal datanya ada. Normalisasi kunci, duplikat sesudah
     normalisasi dijumlah. */
  const byStar = new Map<number, number>([5, 4, 3, 2, 1].map((star) => [star, 0]));
  if (distribution && typeof distribution === 'object' && !Array.isArray(distribution)) {
    for (const [rawKey, rawValue] of Object.entries(distribution)) {
      const key = rawKey.normalize('NFKC').replace(FORMAT_CHARS, '').trim();
      const match = /^([1-5])(?:[.,]0+)?$/.exec(key);
      if (!match) continue;
      const star = Number(match[1]);
      byStar.set(star, Math.min(MAX_COUNT, (byStar.get(star) ?? 0) + cleanCount(rawValue)));
    }
  }
  const rows = [5, 4, 3, 2, 1].map((star) => ({ star, n: byStar.get(star) ?? 0 }));
  const distributed = rows.reduce((sum, row) => sum + row.n, 0);
  /* Total tidak boleh lebih kecil dari jumlah distribusi: sebelumnya
     count korup/hilang membuat persen 0 dan teks "belum ada ulasan"
     tampil padahal distribusi berisi, atau n per bintang melebihi
     total ulasan disetujui yang diumumkan. */
  const total = Math.max(cleanCount(count), distributed);

  /* Persen metode sisa terbesar: pembulatan per baris sebelumnya bisa
     berjumlah 99%/101% untuk distribusi utuh. Target jumlah persen =
     porsi distribusi dari total (100% bila distribusi utuh). */
  const pctByStar = new Map<number, number>();
  if (total > 0 && distributed > 0) {
    const exact = rows.map((row) => ({ star: row.star, value: (row.n / total) * 100 }));
    const target = Math.round((distributed / total) * 100);
    let assigned = 0;
    for (const item of exact) {
      const base = Math.floor(item.value);
      pctByStar.set(item.star, base);
      assigned += base;
    }
    const byRemainder = [...exact].sort(
      (a, b) => b.value - Math.floor(b.value) - (a.value - Math.floor(a.value)) || b.star - a.star,
    );
    for (const item of byRemainder) {
      if (assigned >= target) break;
      if (item.value === 0) continue;
      pctByStar.set(item.star, (pctByStar.get(item.star) ?? 0) + 1);
      assigned += 1;
    }
  }

  /* Rata-rata hilang/korup ("4,8" sebelumnya NaN) dihitung dari
     distribusi; rata-rata tanpa ulasan tidak diumumkan, dan nilai
     yang membulat jadi 0,0 tidak ditampilkan sebagai "0,0/5". */
  const providedAvg = cleanAverage(average);
  const weightedAvg = distributed > 0 ? rows.reduce((sum, row) => sum + row.star * row.n, 0) / distributed : 0;
  const avg = total > 0 ? providedAvg || weightedAvg : 0;
  const showAvg = avg >= 0.05;

  return (
    <div className={`rounded-2xl border p-5 space-y-3 ${isDark ? 'border-stone-800 bg-stone-900/60' : 'border-slate-200 bg-white'}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className={`text-sm font-extrabold ${isDark ? 'text-white' : 'text-slate-900'}`}>{en ? 'Star distribution' : 'Distribusi bintang'}</h3>
        <div className={`text-xs font-semibold ${isDark ? 'text-stone-400' : 'text-slate-500'}`}>
          {showAvg ? <span className="text-amber-500 font-extrabold">{avg.toLocaleString(locale, { maximumFractionDigits: 2 })}/5 · </span> : null}
          {total.toLocaleString(locale)} {en ? 'approved reviews' : 'ulasan disetujui'}
        </div>
      </div>
      <div className="space-y-2">
        {rows.map(({ star, n }) => {
          const pct = pctByStar.get(star) ?? 0;
          return (
            <div
              key={star}
              className="flex items-center gap-2.5 text-xs"
              role="img"
              aria-label={en ? `${star} stars: ${n.toLocaleString(locale)} reviews (${pct}%)` : `${star} bintang: ${n.toLocaleString(locale)} ulasan (${pct}%)`}
            >
              <span aria-hidden="true" className={`inline-flex items-center gap-1 w-10 shrink-0 font-bold ${isDark ? 'text-stone-200' : 'text-slate-700'}`}>
                {star} <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
              </span>
              <div className={`flex-1 h-2.5 rounded-full overflow-hidden ${isDark ? 'bg-stone-800' : 'bg-slate-100'}`} role="progressbar" aria-hidden="true" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
                <div className="h-full rounded-full bg-amber-400 transition-all duration-500 motion-reduce:transition-none" style={{ width: `${pct}%` }} />
              </div>
              <span aria-hidden="true" className={`w-20 shrink-0 text-right font-semibold tabular-nums ${isDark ? 'text-stone-300' : 'text-slate-600'}`}>
                {n.toLocaleString(locale)} ({pct}%)
              </span>
            </div>
          );
        })}
      </div>
      {total === 0 && (
        <p className={`text-xs ${isDark ? 'text-stone-500' : 'text-slate-400'}`}>{en ? 'No approved reviews yet, every star is still zero.' : 'Belum ada ulasan yang disetujui, semua bintang masih nol.'}</p>
      )}
    </div>
  );
};
