import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { LanguageToggle, useLanguage } from '../i18n';

const rp = (n: number, lang: string = 'id') => 'Rp' + Math.round(n || 0).toLocaleString(lang === 'en' ? 'en-US' : 'id-ID');
const deviceId = () => {
  let id = localStorage.getItem('pu_device_id');
  if (!id) { id = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('pu_device_id', id); }
  return id;
};

export default function Affiliate() {
  const { t, lang } = useLanguage();
  const [email, setEmail] = useState(() => {
    try { return JSON.parse(localStorage.getItem('auraledger_user_profile') || '{}').email || ''; } catch { return ''; }
  });
  const [pin, setPin] = useState('');
  const [token, setToken] = useState(() => sessionStorage.getItem('affiliate_token') || '');
  const [data, setData] = useState<any>(null);
  const [msg, setMsg] = useState('');
  const [payoutId, setPayoutId] = useState('');
  const [amount, setAmount] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [qrUrl, setQrUrl] = useState('');

  const load = async (t = token) => {
    if (!t) return;
    const r = await fetch('/api/affiliate/me', { headers: { Authorization: `Bearer ${t}` } });
    const d = await r.json();
    if (d.success) setData(d); else { setMsg(d.error || 'Sesi berakhir.'); setToken(''); sessionStorage.removeItem('affiliate_token'); }
  };
  useEffect(() => { load(); }, []);

  const login = async () => {
    setMsg('');
    const r = await fetch('/api/affiliate/session', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, pin, deviceId: deviceId() }) });
    const d = await r.json();
    if (!d.success) return setMsg(d.error || 'Gagal masuk.');
    sessionStorage.setItem('affiliate_token', d.token); setToken(d.token); load(d.token);
  };

  const payout = async () => {
    setMsg('');
    const r = await fetch('/api/affiliate/payout', { method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ payoutId, amount: Number(amount), pin: confirmPin, confirm }) });
    const d = await r.json();
    setMsg(d.success ? `Pencairan ${d.payout.payoutId} diajukan, menunggu approval admin. Setelah disetujui, komisi masuk ke JargonPayment sebagai saldo e-wallet.` : d.error);
    if (d.success) load();
  };

  const link = data ? `https://portaluang.id/register?ref=${data.code}` : '';
  useEffect(() => {
    if (!link) { setQrUrl(''); return; }
    QRCode.toDataURL(link, { width: 512, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#0F172A', light: '#FFFFFF' } })
      .then(setQrUrl).catch(() => setQrUrl(''));
  }, [link]);
  const downloadQr = () => {
    if (!qrUrl) return;
    const a = document.createElement('a');
    a.href = qrUrl; a.download = `qr-referral-${data.code}.png`; a.click();
    setMsg('QR referral diunduh.');
  };
  const promo = data ? `Kelola uang lebih tenang bareng Portal Uang. Catat transaksi, anggaran anti overbudget, dan target tabungan dalam satu aplikasi. Daftar lewat link saya: ${link}` : '';
  const copy = (t: string) => { navigator.clipboard?.writeText(t); setMsg('Tersalin.'); };

  return (
    <main className="min-h-screen bg-[#F4F7FC] p-4 sm:p-8">
      <div className="max-w-3xl mx-auto space-y-4">
        <header className="bg-white rounded-2xl p-5 shadow-sm">
          <div className="flex items-start justify-between gap-3"><h1 className="text-2xl font-bold">{t('affiliate.title')}</h1><LanguageToggle /></div>
          <p className="text-sm text-slate-600 mt-1">Komisi 30% recurring: kamu dapat komisi di pembayaran pertama dan setiap perpanjangan downline selama ia masih berlangganan. Saldo komisi ini terpisah dari saldo dompet member kamu.</p>
          <a href="/program-afiliasi" className="inline-block mt-3 text-sm font-semibold text-emerald-700 underline underline-offset-2">Baca artikel program afiliasi dan skema komisinya</a>
        </header>
        {msg && <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-sm">{msg}</div>}
        {!data ? (
          <section className="bg-white rounded-2xl p-5 shadow-sm space-y-3">
            <h2 className="font-semibold">Login sama, lebih terproteksi</h2>
            <p className="text-sm text-slate-600">Pakai email member Portal Uang yang sama, ditambah PIN afiliator 6 digit dan sesi terpisah 12 jam. Pertama kali masuk, PIN yang kamu isi menjadi PIN afiliator kamu.</p>
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-900">
              Syarat daftar afiliasi: daftar <strong>JargonPayment</strong> dulu untuk mengambil ID pencairan
              (format J00001 sampai J10000). ID itu dipakai saat mencairkan komisi, dan komisi yang
              disetujui admin masuk ke JargonPayment sebagai saldo e-wallet.
              <span className="block text-xs text-emerald-700 mt-1">Tautan pendaftaran JargonPayment menyusul dari admin.</span>
            </div>
            <input className="w-full border rounded-xl p-3 min-h-[48px]" type="email" placeholder="Email member" value={email} onChange={(e) => setEmail(e.target.value)} />
            <input className="w-full border rounded-xl p-3 min-h-[48px]" type="password" inputMode="numeric" maxLength={6} placeholder="PIN afiliator 6 digit" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
            <button className="w-full min-h-[48px] rounded-xl bg-emerald-600 text-white font-semibold" onClick={login}>Masuk Halaman Utama Afiliator</button>
          </section>
        ) : (
          <>
            <section className="grid grid-cols-3 gap-3">
              {[[t('affiliate.available'), data.balance.available], [t('affiliate.pending'), data.balance.pending], [t('affiliate.paidOut'), data.balance.paid]].map(([label, v]: any) => (
                <div key={label} className="bg-white rounded-2xl p-4 shadow-sm">
                  <div className="text-xs text-slate-500">{t('affiliate.balance')} · {label}</div>
                  <div className="font-bold tabular-nums">{rp(v, lang)}</div>
                </div>
              ))}
            </section>
            <p className="text-xs text-slate-500">Komisi masa tahan {data.holdDays} hari untuk antisipasi refund. Minimal pencairan {rp(data.minPayout, lang)}.</p>

            <section className="bg-white rounded-2xl p-5 shadow-sm space-y-3">
              <h2 className="font-semibold">{t('affiliate.marketingKit')}</h2>
              <div className="text-sm">Kode referral: <strong>{data.code}</strong></div>
              <div className="flex gap-2"><input readOnly className="flex-1 border rounded-xl p-3 text-sm" value={link} />
                <button className="px-4 rounded-xl bg-slate-900 text-white" onClick={() => copy(link)}>Salin link</button></div>
              <textarea readOnly className="w-full border rounded-xl p-3 text-sm" rows={3} value={promo} />
              <button className="px-4 py-3 rounded-xl bg-slate-900 text-white" onClick={() => copy(promo)}>Salin teks promosi</button>
              <div className="rounded-2xl border border-slate-200 p-4 flex flex-col items-center gap-3 text-center">
                <div className="font-semibold text-sm">QR Link Referral Kamu</div>
                {qrUrl
                  ? <img src={qrUrl} alt={`QR link referral ${data.code}`} className="w-44 h-44 sm:w-52 sm:h-52 rounded-xl border border-slate-100" />
                  : <div className="w-44 h-44 flex items-center justify-center text-xs text-slate-400">QR sedang dibuat…</div>}
                <p className="text-xs text-slate-500 max-w-xs">Orang yang memindai QR ini langsung ke halaman pendaftaran dengan kode referral kamu terisi otomatis. Cocok untuk story, poster, dan grup komunitas.</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button className="min-h-[44px] px-4 rounded-xl bg-emerald-600 text-white font-semibold" onClick={downloadQr}>Unduh QR (PNG)</button>
                  <button className="min-h-[44px] px-4 rounded-xl bg-slate-900 text-white" onClick={() => copy(link)}>Salin link QR</button>
                </div>
              </div>
              <div className="rounded-2xl bg-emerald-600 text-white p-5">
                <div className="font-bold text-lg">Portal Uang</div>
                <div className="text-sm">Uang yang tenang, keputusan yang jelas.</div>
                <div className="text-xs mt-2 break-all">{link}</div>
              </div>
              <p className="text-xs text-slate-500">Banner di atas bisa di-screenshot untuk dibagikan. Dilarang janji keuntungan, spam, atau memakai kode sendiri.</p>
            </section>

            <section className="bg-white rounded-2xl p-5 shadow-sm space-y-3">
              <h2 className="font-semibold">{t('affiliate.payout')}</h2>
              <input className="w-full border rounded-xl p-3 min-h-[48px] uppercase" placeholder="ID pencairan, contoh J00002" maxLength={6} value={payoutId} onChange={(e) => setPayoutId(e.target.value.toUpperCase().replace(/[^J0-9]/g, ""))} />
              <p className="text-xs text-slate-500">Isi ID pencairan dari akun JargonPayment kamu, format J diikuti 5 digit, dari J00001 sampai J10000. Belum punya? Daftar JargonPayment dulu untuk mengambil ID-nya (tautan menyusul dari admin). Setelah approval admin, komisi masuk ke JargonPayment sebagai saldo e-wallet. ID yang sudah dipakai tidak bisa dipakai lagi.</p>
              <input className="w-full border rounded-xl p-3 min-h-[48px]" type="number" placeholder="Nominal pencairan" value={amount} onChange={(e) => setAmount(e.target.value)} />
              <input className="w-full border rounded-xl p-3 min-h-[48px]" type="password" inputMode="numeric" maxLength={6} placeholder="Konfirmasi PIN afiliator" value={confirmPin} onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))} />
              <label className="flex gap-2 text-sm"><input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
                Saya konfirmasi ID pencairan dan nominal di atas benar.</label>
              <button className="w-full min-h-[48px] rounded-xl bg-emerald-600 text-white font-semibold" onClick={payout}>Ajukan Pencairan</button>
            </section>

            <section className="bg-white rounded-2xl p-5 shadow-sm">
              <h2 className="font-semibold mb-2">Referral ({data.referrals.length}) dan komisi</h2>
              {data.commissions.length === 0 ? <p className="text-sm text-slate-500">Belum ada komisi. Komisi muncul setelah referral membayar langganan dan pemberitahuan pembayaran otomatis terverifikasi.</p> :
                data.commissions.map((c: any) => (
                  <div key={c.id} className="flex justify-between border-b py-2 text-sm">
                    <span>{c.buyerEmail} · {c.planId} · {c.status}{c.isRenewal ? ` · perpanjangan ke-${(c.recurringCount || 2) - 1} (recurring)` : ' · pembayaran pertama'}</span><strong className="tabular-nums">{rp(c.commission, lang)}</strong>
                  </div>))}
              {data.payouts.map((p: any) => (
                <div key={p.id} className="flex justify-between border-b py-2 text-sm">
                  <span>Pencairan {p.payoutId} · {p.status}</span><strong className="tabular-nums">{rp(p.amount, lang)}</strong>
                </div>))}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
