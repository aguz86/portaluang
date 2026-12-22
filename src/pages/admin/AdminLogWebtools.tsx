import React from 'react';
import { Activity, ExternalLink } from 'lucide-react';

// Panel webtool eksternal di menu Log admin (Rp0, tanpa secret).
// Crawl semua halaman tetap crawler internal; UptimeRobot hanya mata luar
// bila server mati total. Tautan publik saja, tidak ada API key/DSN di sini.
const TOOLS = [
  {
    name: 'UptimeRobot (gratis)',
    // 22 monitor total di docs/uptimerobot-monitors.json, sudah termasuk
    // /api/health — bukan 22 halaman publik ditambah health.
    desc: 'Ping eksternal 22 monitor (halaman publik + health) tiap 5 menit, alert email bila server mati.',
    href: 'https://uptimerobot.com/dashboard',
  },
  {
    name: 'cron-job.org (gratis, cadangan)',
    desc: 'Ping cadangan /api/health tiap 5 menit bila perlu.',
    href: 'https://cron-job.org/en/',
  },
];
export const AdminLogWebtools: React.FC = () => (
  <section
    className="rounded-xl border p-4 space-y-3"
    style={{ fontFamily: "'Microsoft YaHei', sans-serif" }}
    aria-labelledby="admin-log-webtools-title"
  >
    <h2 id="admin-log-webtools-title" className="font-bold inline-flex items-center gap-2">
      <Activity className="w-5 h-5 text-[#2563EB]" aria-hidden="true" /> Monitoring Eksternal (Rp0)
    </h2>
    <p className="text-sm opacity-80">
      Error per halaman dibaca di tabel Log ini (crawler internal + error browser).
      Webtool di bawah hanya memberi tahu bila server mati total. Daftar monitor
      ada di docs/uptimerobot-monitors.json, panduan di docs/webtools-monitoring.md.
    </p>
    <div className="flex flex-wrap gap-3">
      {TOOLS.map((t) => (
        <a
          key={t.name}
          href={t.href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${t.name} (buka tab baru)`}
          className="min-h-11 max-w-full px-4 py-2 rounded-xl border inline-flex items-center gap-2 text-sm transition-colors motion-reduce:transition-none hover:border-[#2563EB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
        >
          <span className="min-w-0">
            <span className="font-semibold break-words">{t.name}</span>
            {/* Keterangan tampil terlihat, bukan hanya title hover yang
                tidak terbaca di HP dan tidak diumumkan screen reader. */}
            <span className="block text-xs opacity-75 break-words">{t.desc}</span>
          </span>
          <ExternalLink className="w-4 h-4 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
        </a>
      ))}
    </div>
  </section>
);
