import React from 'react';
import { Activity, ExternalLink } from 'lucide-react';

// Panel webtool eksternal di menu Log admin (Rp0, tanpa secret).
// Crawl semua halaman tetap crawler internal; UptimeRobot hanya mata luar
// bila server mati total. Tautan publik saja, tidak ada API key/DSN di sini.
const TOOLS = [
  {
    name: 'UptimeRobot (gratis)',
    desc: 'Ping eksternal 22 halaman publik + health tiap 5 menit, alert email bila server mati.',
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
    aria-label="Webtool monitoring eksternal"
  >
    <h2 className="font-bold inline-flex items-center gap-2">
      <Activity className="w-5 h-5 text-[#2563EB]" /> Monitoring Eksternal (Rp0)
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
          rel="noreferrer"
          className="min-h-11 px-4 rounded-xl border inline-flex items-center gap-2 text-sm hover:border-[#2563EB]"
          title={t.desc}
        >
          {t.name} <ExternalLink className="w-4 h-4 text-[#1D4ED8]" />
        </a>
      ))}
    </div>
  </section>
);
