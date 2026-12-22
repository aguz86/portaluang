import React from 'react';
import { Star } from 'lucide-react';

export type RatingDistributionData = Record<string, number>;

type Props = {
  distribution?: RatingDistributionData | null;
  count: number;
  average?: number;
  dark?: boolean;
};

/** Distribusi bintang 5–1 dari ulasan yang disetujui: jumlah total + persen per bintang. */
export const RatingDistribution: React.FC<Props> = ({ distribution, count, average = 0, dark = false }) => {
  const total = Math.max(0, Number(count) || 0);
  const safeAverage = Math.min(5, Math.max(0, Number(average) || 0));
  return (
    <div className={`rounded-2xl border p-5 space-y-3 ${dark ? 'border-stone-800 bg-stone-900/60' : 'border-slate-200 bg-white'}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className={`text-sm font-extrabold ${dark ? 'text-white' : 'text-slate-900'}`}>Distribusi bintang</h3>
        <div className={`text-xs font-semibold ${dark ? 'text-stone-400' : 'text-slate-500'}`}>
          {safeAverage > 0 ? <span className="text-amber-500 font-extrabold">{safeAverage.toLocaleString('id-ID', { maximumFractionDigits: 2 })}/5 · </span> : null}
          {total.toLocaleString('id-ID')} ulasan disetujui
        </div>
      </div>
      <div className="space-y-2">
        {[5, 4, 3, 2, 1].map((star) => {
          const n = Math.max(0, Number(distribution?.[String(star)]) || 0);
          const pct = total > 0 ? Math.min(100, Math.round((n / total) * 100)) : 0;
          return (
            <div key={star} className="flex items-center gap-2.5 text-xs" role="img" aria-label={`${star} bintang: ${n} ulasan (${pct}%)`}>
              <span className={`inline-flex items-center gap-1 w-10 shrink-0 font-bold ${dark ? 'text-stone-200' : 'text-slate-700'}`}>
                {star} <Star aria-hidden="true" className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
              </span>
              <div className={`flex-1 h-2.5 rounded-full overflow-hidden ${dark ? 'bg-stone-800' : 'bg-slate-100'}`} role="progressbar" aria-hidden="true" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
                <div className="h-full rounded-full bg-amber-400 transition-all duration-500" style={{ width: `${pct}%` }} />
              </div>
              <span className={`w-20 shrink-0 text-right font-semibold tabular-nums ${dark ? 'text-stone-300' : 'text-slate-600'}`}>
                {n.toLocaleString('id-ID')} ({pct}%)
              </span>
            </div>
          );
        })}
      </div>
      {total === 0 && (
        <p className={`text-xs ${dark ? 'text-stone-500' : 'text-slate-400'}`}>Belum ada ulasan yang disetujui, semua bintang masih nol.</p>
      )}
    </div>
  );
};
