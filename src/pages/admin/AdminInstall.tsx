import React, { useState } from 'react';
import { Check, Copy, ShieldCheck, Terminal } from 'lucide-react';

const CHECKLIST = [
  'Runtime Node.js 22, root repo, branch main',
  'Install: npm install --include=dev',
  'Build: npm run build',
  'Start: node dist/server.cjs',
  'Health check: /api/health',
  'NODE_ENV=production dan APP_URL=https://portaluang.id',
  'Secret diisi pemilik di panel hosting, integrasi kosong dikosongkan total',
  'Database Supabase lewat DATABASE_URL, autobackup 30 menit aktif',
];

export const AdminInstall: React.FC = () => {
  const [copied, setCopied] = useState(false);
  const copyChecklist = async () => {
    const text = CHECKLIST.join('\n');
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch { /* abaikan */ }
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-stone-100">Pemasangan Aman Portal Uang</h1>
        <p className="text-sm text-stone-400 mt-1">
          Panduan pasang dari repo resmi. Tidak ada skrip unduhan dan tidak ada perintah
          curl dari domain luar: jangan pernah menjalankan skrip yang tidak kamu periksa.
        </p>
      </div>
      <div className="bg-stone-900 border border-stone-800 rounded-2xl p-6 shadow-sm">
        <h3 className="text-lg font-bold text-stone-100 mb-4 flex items-center gap-2">
          <Terminal className="w-5 h-5 text-emerald-400" /> Checklist Altare / VPS
        </h3>
        <ul className="space-y-2 text-sm text-stone-300">
          {CHECKLIST.map((item) => (
            <li key={item} className="flex gap-2"><Check className="w-4 h-4 mt-0.5 text-emerald-400 shrink-0" />{item}</li>
          ))}
        </ul>
        <button onClick={copyChecklist} className="mt-5 px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-stone-950 font-bold rounded-xl flex items-center gap-2">
          {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
          {copied ? 'Checklist tersalin' : 'Salin checklist'}
        </button>
      </div>
      <div className="bg-stone-900 border border-stone-800 rounded-2xl p-6 shadow-sm">
        <h3 className="text-lg font-bold text-stone-100 mb-2 flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-emerald-400" /> Keamanan installer
        </h3>
        <p className="text-sm text-stone-400">
          Menu ini hanya panduan di balik login admin dan 2FA. File kode, secret, dan
          daftar aset tidak diekspos untuk diunduh publik. Contoh variabel ada di
          .env.example repo, nilai asli hanya di panel hosting pemilik.
        </p>
      </div>
    </div>
  );
};
