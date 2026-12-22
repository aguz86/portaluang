import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import AffiliateFlowchart from '../components/AffiliateFlowchart';
import { PaymentStatusBadge } from '../components/PaymentStatusBadge';
import { useLanguage } from '../i18n';
import { LandingLayout } from '../components/LandingLayout';
import { useUserTheme } from '../utils/theme';

const rp = (n: number, lang: string = 'id') => 'Rp' + Math.round(n || 0).toLocaleString(lang === 'en' ? 'en-US' : 'id-ID');
const deviceId = () => {
  let id = localStorage.getItem('pu_device_id');
  if (!id) { id = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('pu_device_id', id); }
  return id;
};

export default function Affiliate() {
  const { t, lang } = useLanguage();
  const { themeMode, isDark } = useUserTheme();
  const [busy, setBusy] = useState('');
  const [email, setEmail] = useState(() => {
    try { return JSON.parse(localStorage.getItem('auraledger_user_profile') || '{}').email || ''; } catch { return ''; }
  });
  const [pin, setPin] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [token, setToken] = useState(() => sessionStorage.getItem('affiliate_token') || '');
  const [data, setData] = useState<any>(null);
  const [simDownline, setSimDownline] = useState('10');
  const [simPlan, setSimPlan] = useState('annual');
  const [simPeriods, setSimPeriods] = useState('1');
  const [simPayout, setSimPayout] = useState('20000');
  const [simResult, setSimResult] = useState<any>(null);
  const [msg, setMsg] = useState('');
  const [jargonPaymentId, setJargonPaymentId] = useState('');
  const [amount, setAmount] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [qrUrl, setQrUrl] = useState('');
  const [emailChecked, setEmailChecked] = useState(false);
  const [emailOk, setEmailOk] = useState(false);
  const [redirectSeconds, setRedirectSeconds] = useState<number | null>(null);
  const [redirectCancelled, setRedirectCancelled] = useState(false);
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const payoutKeyRef = useRef<{ key: string; amount: number } | null>(null);

  const apiJson = async (url: string, init?: RequestInit) => {
    const r = await fetch(url, init);
    const d = await r.json().catch(() => ({}));
    return d;
  };
  const load = async (t = token, silent = false) => {
    if (!t) return;
    try {
      const d = await apiJson('/api/affiliate/me', { headers: { Authorization: `Bearer ${t}` } });
      if (d.success) setData(d);
      else if (!silent) { setMsg(d.error || 'Sesi berakhir.'); setToken(''); sessionStorage.removeItem('affiliate_token'); }
    } catch { if (!silent) setMsg('Koneksi gagal. Periksa internetmu, lalu muat ulang halaman ini.'); }
  };
  useEffect(() => { load(); }, []);
  // Realtime: saldo komisi, status pencairan/transfer, dan referral diperbarui
  // otomatis tiap 15 detik selama tab terlihat, dan langsung saat tab fokus
  // lagi. Polling senyap: tidak menimpa pesan yang sedang dibaca pengguna.
  useEffect(() => {
    if (!token) return;
    const tick = () => { if (document.visibilityState === 'visible') load(token, true); };
    const timer = setInterval(tick, 15000);
    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(timer); window.removeEventListener('focus', tick); document.removeEventListener('visibilitychange', tick); };
  }, [token]);

  const validateEmail = async () => {
    if (busy) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setMsg('Format email belum benar. Contoh: nama@gmail.com'); return; }
    setBusy('validate'); setMsg('');
    try {
    const d = await apiJson('/api/affiliate/validate-email', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim() }) });
    setEmailChecked(true); setEmailOk(Boolean(d.registered));
    setMsg(d.message || d.error || 'Gagal memeriksa email.');
    if (d.registered) { setRedirectCancelled(false); setRedirectSeconds(3); }
    else setRedirectSeconds(null);
    } catch { setMsg('Koneksi gagal saat memeriksa email. Coba lagi sebentar lagi.'); }
    finally { setBusy(''); }
  };

  useEffect(() => {
    if (redirectSeconds === null || redirectCancelled) return;
    if (redirectSeconds <= 0) { window.location.href = 'https://jargonpayment.com/register'; return; }
    const timer = setTimeout(() => setRedirectSeconds((s) => (s === null ? null : s - 1)), 1000);
    return () => clearTimeout(timer);
  }, [redirectSeconds, redirectCancelled]);

  const login = async () => {
    if (busy) return;
    if (pin.length !== 6) { setMsg('PIN afiliator harus 6 digit angka.'); return; }
    if (jargonPaymentId && !/^J\d{5}$/.test(jargonPaymentId)) { setMsg('User ID JargonPayment harus format J diikuti 5 digit, contoh J00002.'); return; }
    setBusy('login'); setMsg('');
    try {
      const d = await apiJson('/api/affiliate/session', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), pin, jargonPaymentId, deviceId: deviceId(), website: honeypot }) });
      if (!d.success) { setMsg(d.error || 'Gagal masuk.'); return; }
      sessionStorage.setItem('affiliate_token', d.token); setToken(d.token); await load(d.token);
    } catch { setMsg('Koneksi gagal saat masuk. Coba lagi sebentar lagi.'); }
    finally { setBusy(''); }
  };

  const payout = async () => {
    if (busy) return;
    if (!data?.codeLocked) { setMsg('Kode referralmu belum terkunci ke user ID JargonPayment. Keluar lalu masuk lagi dan isi ID JargonPayment milikmu sekali untuk menguncinya.'); return; }
    if (!(Number(amount) >= 20000)) { setMsg('Nominal pencairan minimal Rp20.000.'); return; }
    if (confirmPin.length !== 6) { setMsg('Konfirmasi PIN afiliator harus 6 digit angka.'); return; }
    if (!confirm) { setMsg('Centang pernyataan bahwa ID pencairan dan nominal sudah benar.'); return; }
    setBusy('payout'); setMsg('');
    // Kunci idempotensi per nominal: klik/retry dobel tidak membuat pencairan kedua.
    if (!payoutKeyRef.current || payoutKeyRef.current.amount !== Number(amount))
      payoutKeyRef.current = { key: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()), amount: Number(amount) };
    try {
      const d = await apiJson('/api/affiliate/payout', { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'Idempotency-Key': payoutKeyRef.current.key },
        body: JSON.stringify({ payoutId: data.code, amount: Number(amount), pin: confirmPin, confirm, website: honeypot }) });
      setMsg(d.success ? `Pencairan ${d.payout.payoutId} diajukan, menunggu persetujuan admin. Setelah disetujui, admin akan mentransfer komisi secara manual sebagai saldo JargonPayment. Saldo tersebut bisa ditarik tunai ke e-wallet atau dipakai untuk pembayaran tagihan (PPOB) lain di JargonPayment.` : (d.error || 'Pencairan gagal diajukan.'));
      if (d.success) { setConfirmPin(''); setConfirm(false); payoutKeyRef.current = null; await load(); }
    } catch { setMsg('Koneksi gagal saat mengajukan pencairan. Periksa daftar pencairan sebelum mencoba lagi agar tidak dobel.'); }
    finally { setBusy(''); }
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
    setMsg('QR referral berhasil diunduh.');
  };
  const promo = data ? `Kelola uang dengan lebih tenang bersama Portal Uang. Catat transaksi, jaga anggaran agar tidak terlampaui, dan pantau target tabungan dalam satu aplikasi. Daftar melalui tautan saya: ${link}` : '';
  const copy = async (t: string) => {
    try { await navigator.clipboard.writeText(t); setMsg('Tersalin.'); }
    catch {
      const ta = document.createElement('textarea');
      ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; }
      document.body.removeChild(ta);
      setMsg(ok ? 'Tersalin.' : 'Gagal menyalin otomatis. Salin manual teks di atas.');
    }
  };

  const changePin = async () => {
    if (busy) return;
    if (currentPin.length !== 6 || newPin.length !== 6) { setMsg('PIN saat ini dan PIN baru harus 6 digit angka.'); return; }
    if (currentPin === newPin) { setMsg('PIN baru harus berbeda dari PIN saat ini.'); return; }
    setBusy('pin'); setMsg('');
    try {
      const d = await apiJson('/api/affiliate/pin', { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ currentPin, newPin }) });
      setMsg(d.success ? 'PIN afiliator berhasil diganti. Gunakan PIN baru saat masuk dan konfirmasi pencairan berikutnya.' : (d.error || 'Gagal mengganti PIN.'));
      if (d.success) { setCurrentPin(''); setNewPin(''); }
    } catch { setMsg('Koneksi gagal saat mengganti PIN. Coba lagi sebentar lagi.'); }
    finally { setBusy(''); }
  };

  const simulate = async () => {
    if (busy) return;
    if (!data?.codeLocked) { setMsg('Kode referralmu belum terkunci ke user ID JargonPayment. Keluar lalu masuk lagi dan isi ID JargonPayment milikmu sekali untuk menguncinya.'); return; }
    setBusy('simulate'); setMsg('');
    try {
      const d = await apiJson('/api/affiliate/simulate', { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ downlineLevel1: Number(simDownline), planId: simPlan,
          periods: Number(simPeriods), payoutAmount: Number(simPayout), payoutId: data.code }) });
      if (!d.success) { setSimResult(null); setMsg(d.error || 'Simulasi gagal dijalankan.'); return; }
      setSimResult(d);
    } catch { setMsg('Koneksi gagal saat menjalankan simulasi. Tidak ada pencairan yang diajukan.'); }
    finally { setBusy(''); }
  };

  return (
    <LandingLayout>
    <main data-user-theme={themeMode} data-theme-dark={isDark ? 'true' : 'false'} className="landing-shell user-theme-scope bg-[#F4F7FC] text-slate-900 p-4 sm:p-6 w-full">
      <div className="max-w-3xl mx-auto space-y-4">
        <header className="sticky top-3 z-40 bg-white/95 backdrop-blur-md rounded-2xl p-5 shadow-sm">
          <nav aria-label="Navigasi afiliasi" className="flex flex-wrap gap-2 mb-3 text-sm font-semibold">
            <a href="/" className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-700 hover:text-[#2563EB]">← Kembali ke Beranda</a>
            <a href="/app/dashboard" className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-700 hover:text-[#2563EB]">Ke Dashboard</a>
            <a href="/program-afiliasi" className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-700 hover:text-[#2563EB]">Artikel Program Afiliasi</a>
          </nav>
          <h1 className="text-2xl font-bold min-w-0">{t('affiliate.title')}</h1>
          <p className="text-sm text-slate-600 mt-1">Komisi berulang 30% hanya level 1 (langsung): kamu menerima komisi dari pembayaran pertama dan setiap perpanjangan langganan pengguna yang langsung kamu ajak, selama mereka tetap berlangganan. Tidak ada level 2 dan seterusnya. Saldo komisi ini terpisah dari saldo dompetmu.</p>
          <a href="/program-afiliasi" className="inline-block mt-3 text-sm font-semibold text-emerald-700 underline underline-offset-2">Baca artikel program afiliasi dan skema komisinya</a>
        </header>
        {msg && <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-sm">{msg}</div>}
        <section className="bg-white rounded-2xl p-5 shadow-sm space-y-3">
          <h2 className="font-semibold">Skema komisi afiliasi</h2>
          <ul className="text-sm text-slate-600 space-y-1.5 list-disc pl-5">
            <li>Komisi <strong>berulang 30% hanya level 1 (langsung)</strong>: kamu menerima komisi dari pembayaran pertama <strong>dan setiap perpanjangan</strong> langganan pengguna yang <strong>langsung</strong> kamu ajak, selama ia tetap berlangganan dan pembayarannya terverifikasi.</li>
            <li><strong>Tidak ada level 2 dan seterusnya.</strong> Jika pengguna yang kamu ajak mengajak orang lain, komisi orang lain itu menjadi milik pengguna tersebut, bukan milikmu. Kamu hanya menerima komisi dari pengguna yang langsung memakai kode referralmu.</li>
            <li>Uji coba gratis tidak menghasilkan komisi.</li>
            <li>Komisi ditahan selama <strong>14 hari</strong> untuk mengantisipasi pengembalian dana, kemudian masuk ke saldo yang siap dicairkan.</li>
            <li>Minimal pencairan <strong>Rp20.000</strong>.</li>
            <li>Contoh: jika pengguna yang kamu ajak memilih paket 1 Tahun seharga Rp349.000, komisimu Rp104.700 setiap tahun ia memperpanjang. Untuk paket Bulanan seharga Rp49.000, komisimu Rp14.700 setiap bulan ia memperpanjang.</li>
          </ul>
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-900">
            Komisi dicairkan sebagai <strong>saldo JargonPayment</strong>
            menggunakan user ID JargonPayment milikmu (J00001 sampai J10000), yang sama persis dengan kode referralmu dan terkunci. Setelah pengajuan disetujui,
            admin mentransfer komisi secara manual (bukan transfer otomatis dari Portal Uang).
            Saldo JargonPayment tersebut bisa kamu tarik tunai ke e-wallet atau pakai untuk pembayaran tagihan (PPOB) lain di JargonPayment.
          </div>
          <div className="pt-2"><AffiliateFlowchart /></div>
        </section>
        {!data ? (
          <section className="bg-white rounded-2xl p-5 shadow-sm space-y-3">
            <h2 className="font-semibold">Masuk dengan akun yang sama, tetapi lebih aman</h2>
            <p className="text-sm text-slate-600">Gunakan email akun Portal Uang yang sama, ditambah PIN afiliator 6 digit. Sesi afiliator terpisah dan berlaku 12 jam. Saat pertama kali masuk, PIN yang kamu buat akan menjadi PIN afiliatormu.</p>
            <ol className="text-sm text-slate-600 space-y-1 list-decimal pl-5">
              <li>Daftar Portal Uang terlebih dahulu. Emailmu harus sudah terdaftar di Portal Uang.</li>
              <li>Periksa emailmu pada formulir di bawah ini.</li>
              <li>Setelah email terverifikasi terdaftar, kamu akan dialihkan otomatis dalam 3 detik ke halaman pendaftaran JargonPayment untuk mendapatkan ID pencairan (J00001 sampai J10000). Pengalihan ini bisa dibatalkan.</li>
              <li>Bergabunglah sebagai afiliator dengan PIN afiliator dan user ID JargonPayment milikmu. ID itu langsung menjadi kode referralmu dan terkunci, tidak bisa diubah. Lalu bagikan tautan atau QR referralmu. Kamu menerima komisi berulang 30% hanya level 1 dari setiap pembayaran dan perpanjangan langganan pengguna yang langsung kamu ajak.</li>
              <li>Setelah disetujui admin, komisi ditransfer secara manual sebagai saldo JargonPayment, yang bisa ditarik tunai ke e-wallet atau dipakai untuk pembayaran tagihan (PPOB) lain di JargonPayment.</li>
            </ol>
            <input className="w-full border rounded-xl p-3 min-h-[48px]" type="email" placeholder="Email member Portal Uang" value={email} onChange={(e) => { setEmail(e.target.value); setEmailChecked(false); setEmailOk(false); setRedirectSeconds(null); setRedirectCancelled(false); }} />
            <button type="button" disabled={Boolean(busy)} className="w-full min-h-[48px] rounded-xl bg-slate-900 text-white font-semibold disabled:opacity-60" onClick={validateEmail}>{busy === 'validate' ? 'Memeriksa…' : 'Periksa email saya'}</button>
            {emailChecked && !emailOk && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-900">
                Email ini belum terdaftar di Portal Uang, jadi kamu belum bisa bergabung sebagai afiliator.
                <a className="block mt-1 font-semibold underline underline-offset-2" href="https://portaluang.id/register">Daftar Portal Uang di sini</a>
              </div>
            )}
            {emailOk && (
              <>
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-sm text-emerald-900 space-y-3">
                  <p>Emailmu terdaftar di Portal Uang. Langkah berikutnya, daftar JargonPayment dan dapatkan ID pencairanmu (J00001 sampai J10000). ID tersebut digunakan untuk mencairkan komisi menjadi saldo JargonPayment, yang bisa ditarik tunai ke e-wallet atau dipakai untuk pembayaran tagihan (PPOB) lain di JargonPayment.</p>
                  {redirectSeconds !== null && !redirectCancelled ? (
                    <p className="font-semibold" role="status" aria-live="polite">
                      {lang === 'en'
                        ? `Your email is verified as registered. Redirecting to JargonPayment registration in ${Math.max(redirectSeconds, 0)} seconds…`
                        : `Email terverifikasi terdaftar. Mengalihkan ke pendaftaran JargonPayment dalam ${Math.max(redirectSeconds, 0)} detik…`}
                    </p>
                  ) : (
                    <p className="font-semibold" role="status">
                      {lang === 'en'
                        ? 'Redirect cancelled. You can still register whenever you are ready.'
                        : 'Pengalihan dibatalkan. Kamu tetap bisa mendaftar kapan pun kamu siap.'}
                    </p>
                  )}
                  <div className="flex flex-col sm:flex-row gap-2">
                    <a href="https://jargonpayment.com/register"
                       className="flex-1 min-h-[48px] flex items-center justify-center rounded-xl bg-emerald-600 text-white font-bold">
                      {lang === 'en' ? 'Register Now' : 'Daftar Sekarang'}
                    </a>
                    {redirectSeconds !== null && !redirectCancelled && (
                      <button type="button"
                        className="flex-1 min-h-[48px] flex items-center justify-center rounded-xl border border-emerald-600 bg-white text-emerald-700 font-bold"
                        onClick={() => { setRedirectCancelled(true); setRedirectSeconds(null); }}>
                        {lang === 'en' ? 'Cancel Redirect' : 'Batalkan Redirect'}
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-emerald-700">Sudah memiliki user ID JargonPayment? Batalkan pengalihan, lalu isi ID itu dan PIN afiliator di bawah ini untuk bergabung. ID tersebut menjadi kode referralmu dan langsung terkunci, tidak bisa diubah lagi.</p>
                </div>
                <label className="block text-sm font-semibold">User ID JargonPayment = kode referralmu (terkunci)
                  <input className="mt-1 w-full border rounded-xl p-3 min-h-[48px] uppercase" placeholder="Contoh J00002" maxLength={6} value={jargonPaymentId} onChange={(e) => setJargonPaymentId(e.target.value.toUpperCase().replace(/[^J0-9]/g, ''))} />
                </label>
                <p className="text-xs text-slate-500">Kode referralmu sama persis dengan user ID JargonPayment ini. Sekali bergabung, kode terkunci otomatis dan tidak bisa diubah olehmu maupun admin. Tautan dan QR referral memakai kode yang sama. Afiliator lama yang sudah terkunci boleh mengosongkan kolom ini saat masuk lagi.</p>
                <input className="w-full border rounded-xl p-3 min-h-[48px]" type="password" inputMode="numeric" maxLength={6} placeholder="PIN afiliator 6 digit" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
                <input type="text" name="website" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} className="hidden" tabIndex={-1} autoComplete="off" aria-hidden="true" />
                <button type="button" disabled={Boolean(busy)} className="w-full min-h-[48px] rounded-xl bg-emerald-600 text-white font-semibold disabled:opacity-60" onClick={login}>{busy === 'login' ? 'Memproses…' : 'Bergabung / masuk ke halaman afiliator'}</button>
              </>
            )}
          </section>
        ) : (
          <>
            <section className="grid grid-cols-1 min-[480px]:grid-cols-3 gap-3">
              {[[t('affiliate.available'), data.balance.available], [t('affiliate.pending'), data.balance.pending], [t('affiliate.paidOut'), data.balance.paid]].map(([label, v]: any) => (
                <div key={label} className="bg-white rounded-2xl p-4 shadow-sm">
                  <div className="text-xs text-slate-500">{t('affiliate.balance')} · {label}</div>
                  <div className="font-bold tabular-nums">{rp(v, lang)}</div>
                </div>
              ))}
            </section>
            <p className="text-xs text-slate-500">Komisi ditahan selama {data.holdDays} hari untuk mengantisipasi pengembalian dana. Pencairan minimum {rp(data.minPayout, lang)}.</p>

            <section className="bg-white rounded-2xl p-5 shadow-sm space-y-3">
              <h2 className="font-semibold">{t('affiliate.marketingKit')}</h2>
              <div className="text-sm">Kode referral = user ID JargonPayment: <strong>{data.code}</strong> <span className="ml-1 rounded-full bg-slate-900 text-white text-xs font-bold px-2 py-0.5">🔒 Terkunci</span></div>
              <p className="text-xs text-slate-500">Kode ini terkunci dan tidak bisa diubah. Tautan dan QR referral di bawah memakai kode yang sama, dan pencairan komisi juga masuk ke ID JargonPayment ini.</p>
              <div className="flex gap-2"><input readOnly className="flex-1 border rounded-xl p-3 text-sm" value={link} />
                <button type="button" className="px-4 min-h-[44px] rounded-xl bg-slate-900 text-white shrink-0" onClick={() => copy(link)}>Salin tautan</button></div>
              <textarea readOnly className="w-full border rounded-xl p-3 text-sm" rows={3} value={promo} />
              <button className="px-4 py-3 rounded-xl bg-slate-900 text-white" onClick={() => copy(promo)}>Salin teks promosi</button>
              <div className="rounded-2xl border border-slate-200 p-4 flex flex-col items-center gap-3 text-center">
                <div className="font-semibold text-sm">QR tautan referralmu</div>
                {qrUrl
                  ? <img src={qrUrl} alt={`QR link referral ${data.code}`} className="w-44 h-44 sm:w-52 sm:h-52 rounded-xl border border-slate-100" />
                  : <div className="w-44 h-44 flex items-center justify-center text-xs text-slate-400">QR sedang dibuat…</div>}
                <p className="text-xs text-slate-500 max-w-xs">Orang yang memindai QR ini akan langsung diarahkan ke halaman pendaftaran dengan kode referralmu terisi otomatis. QR ini cocok dibagikan melalui cerita media sosial, poster, dan grup komunitas.</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button className="min-h-[44px] px-4 rounded-xl bg-emerald-600 text-white font-semibold" onClick={downloadQr}>Unduh QR (PNG)</button>
                  <button className="min-h-[44px] px-4 rounded-xl bg-slate-900 text-white" onClick={() => copy(link)}>Salin tautan QR</button>
                </div>
              </div>
              <div className="rounded-2xl bg-emerald-600 text-white p-5">
                <div className="font-bold text-lg">Portal Uang</div>
                <div className="text-sm">Uang yang tenang, keputusan yang jelas.</div>
                <div className="text-xs mt-2 break-all">{link}</div>
              </div>
              <p className="text-xs text-slate-500">Kamu dapat mengambil tangkapan layar banner di atas untuk dibagikan. Dilarang menjanjikan keuntungan, mengirim spam, atau menggunakan kode referral sendiri.</p>
            </section>

            <section className="bg-white rounded-2xl p-5 shadow-sm space-y-3">
              <h2 className="font-semibold">{t('affiliate.payout')}</h2>
              <label className="block text-sm font-semibold">ID pencairan = kode referralmu (terkunci)
                <input readOnly aria-readonly="true" className="mt-1 w-full border rounded-xl p-3 min-h-[48px] uppercase bg-slate-100 text-slate-700 cursor-not-allowed" value={data.code} />
              </label>
              <p className="text-xs text-slate-500">🔒 ID pencairan sama persis dengan kode referral/user ID JargonPayment milikmu dan tidak bisa diganti. Setelah disetujui admin, komisi ditransfer secara manual sebagai saldo JargonPayment ke ID ini, yang bisa ditarik tunai ke e-wallet atau dipakai untuk pembayaran tagihan (PPOB) lain di JargonPayment.</p>
              <input className="w-full border rounded-xl p-3 min-h-[48px]" type="number" placeholder="Nominal pencairan" value={amount} onChange={(e) => setAmount(e.target.value)} />
              <input className="w-full border rounded-xl p-3 min-h-[48px]" type="password" inputMode="numeric" maxLength={6} placeholder="Konfirmasi PIN afiliator" value={confirmPin} onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))} />
              <label className="flex gap-2 text-sm"><input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
                Saya memastikan nominal pencairan di atas sudah benar dan masuk ke ID JargonPayment terkunci milik saya.</label>
              <button type="button" disabled={Boolean(busy)} className="w-full min-h-[48px] rounded-xl bg-emerald-600 text-white font-semibold disabled:opacity-60" onClick={payout}>{busy === 'payout' ? 'Mengajukan…' : 'Ajukan Pencairan'}</button>
            </section>

            <section className="bg-white rounded-2xl p-5 shadow-sm space-y-3">
              <h2 className="font-semibold">Ganti PIN Afiliator</h2>
              <p className="text-xs text-slate-500">PIN afiliator dipakai saat masuk dashboard afiliator dan konfirmasi pencairan. Ganti berkala dan jangan bagikan ke siapa pun.</p>
              <input className="w-full border rounded-xl p-3 min-h-[48px]" type="password" inputMode="numeric" maxLength={6} placeholder="PIN saat ini" value={currentPin} onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ''))} />
              <input className="w-full border rounded-xl p-3 min-h-[48px]" type="password" inputMode="numeric" maxLength={6} placeholder="PIN baru 6 digit" value={newPin} onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))} />
              <button type="button" disabled={Boolean(busy)} className="w-full min-h-[48px] rounded-xl bg-slate-900 text-white font-semibold disabled:opacity-60" onClick={changePin}>{busy === 'pin' ? 'Mengganti…' : 'Ganti PIN'}</button>
            </section>

            <section className="bg-white rounded-2xl p-5 shadow-sm">
              <h2 className="font-semibold mb-2">Pengguna yang kamu ajak ({data.referrals.length}) dan komisi</h2>
              {data.commissions.length === 0 ? <p className="text-sm text-slate-500">Belum ada komisi. Komisi akan muncul setelah pengguna yang kamu ajak membayar langganan dan pembayarannya terverifikasi.</p> :
                data.commissions.map((c: any) => (
                  <div key={c.id} className="flex justify-between border-b py-2 text-sm">
                    <span className="flex flex-wrap items-center gap-2">{c.buyerEmail} · {c.planId} <PaymentStatusBadge status={c.status} label={c.status === 'available' ? 'Tersedia' : c.status === 'flagged' ? 'Ditinjau' : c.status === 'cancelled' ? 'Dibatalkan' : c.status === 'pending' ? 'Masa Tahan' : undefined} />{c.isRenewal ? ` · perpanjangan ke-${(c.recurringCount || 2) - 1} (berulang)` : ' · pembayaran pertama'}</span><strong className="tabular-nums">{rp(c.commission, lang)}</strong>
                  </div>))}
              {data.payouts.map((p: any) => (
                <div key={p.id} className="flex justify-between border-b py-2 text-sm">
                  <span className="flex flex-wrap items-center gap-2">Pencairan {p.payoutId} <PaymentStatusBadge status={p.transferStatus === 'transferred' ? 'approved' : p.status} label={p.transferStatus === 'transferred' ? 'Sudah Ditransfer' : p.transferStatus === 'awaiting_transfer' ? 'Disetujui, Menunggu Transfer' : p.transferStatus === 'transfer_failed' ? 'Transfer Gagal, Dicoba Lagi' : p.status === 'rejected' ? 'Ditolak' : p.status === 'pending' ? 'Menunggu Persetujuan' : undefined} /></span><strong className="tabular-nums">{rp(p.amount, lang)}</strong>
                </div>))}
            </section>
    <section className="bg-white rounded-2xl p-5 shadow-sm space-y-3">
              <h2 className="font-semibold">Simulasi Komisi Level 1 &amp; Pencairan</h2>
              <p className="text-xs text-slate-500">Simulasi aman: hanya hitungan, tidak mengajukan pencairan, tidak mengubah saldo, dan tidak ada uang bergerak. Komisi 30% hanya dari pengguna yang langsung kamu ajak (level 1). Orang yang mereka ajak (level 2 dan seterusnya) tidak memberi komisi kepadamu.</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-sm font-semibold">Jumlah pengguna langsung (level 1)
                  <input className="mt-1 w-full border rounded-xl p-3 min-h-[48px]" type="number" min={0} max={100000} inputMode="numeric" value={simDownline} onChange={(e) => setSimDownline(e.target.value)} />
                </label>
                <label className="block text-sm font-semibold">Paket langganan mereka
                  <select className="mt-1 w-full border rounded-xl p-3 min-h-[48px] bg-white" value={simPlan} onChange={(e) => setSimPlan(e.target.value)}>
                    <option value="monthly">Bulanan — Rp49.000</option>
                    <option value="semi_annual">6 Bulan — Rp199.000</option>
                    <option value="annual">1 Tahun — Rp349.000</option>
                  </select>
                </label>
                <label className="block text-sm font-semibold">Berapa kali mereka membayar / memperpanjang
                  <input className="mt-1 w-full border rounded-xl p-3 min-h-[48px]" type="number" min={1} max={120} inputMode="numeric" value={simPeriods} onChange={(e) => setSimPeriods(e.target.value)} />
                </label>
                <label className="block text-sm font-semibold">Nominal pencairan yang disimulasikan
                  <input className="mt-1 w-full border rounded-xl p-3 min-h-[48px]" type="number" min={0} inputMode="numeric" value={simPayout} onChange={(e) => setSimPayout(e.target.value)} />
                </label>
              </div>
              <label className="block text-sm font-semibold">ID pencairan simulasi = kode referralmu (terkunci)
                <input readOnly aria-readonly="true" className="mt-1 w-full border rounded-xl p-3 min-h-[48px] uppercase bg-slate-100 text-slate-700 cursor-not-allowed" value={data.code} />
              </label>
              <button type="button" disabled={Boolean(busy)} className="w-full min-h-[48px] rounded-xl bg-slate-900 text-white font-semibold disabled:opacity-60" onClick={simulate}>{busy === 'simulate' ? 'Menghitung…' : 'Jalankan Simulasi (tanpa mengajukan pencairan)'}</button>
              {simResult && (
                <div className="rounded-2xl border border-slate-200 p-4 space-y-1 text-sm" role="status">
                  <div className="flex justify-between gap-3"><span>Komisi per pembayaran (30% × {rp(simResult.planPrice, lang)})</span><strong className="tabular-nums">{rp(simResult.commissionPerPayment, lang)}</strong></div>
                  <div className="flex justify-between gap-3"><span>Komisi level 1 per periode ({simResult.downlineLevel1} pengguna langsung)</span><strong className="tabular-nums">{rp(simResult.commissionPerPeriod, lang)}</strong></div>
                  <div className="flex justify-between gap-3"><span>Komisi level 2 dan seterusnya untukmu</span><strong className="tabular-nums">{rp(simResult.downlineLevel2Commission, lang)}</strong></div>
                  <div className="flex justify-between gap-3"><span>Total komisi simulasi ({simResult.periods}× pembayaran)</span><strong className="tabular-nums">{rp(simResult.totalCommission, lang)}</strong></div>
                  <div className="flex justify-between gap-3"><span>Saldo tersedia sekarang + komisi simulasi</span><strong className="tabular-nums">{rp(simResult.simulatedAvailable, lang)}</strong></div>
                  <div className="flex justify-between gap-3"><span>Pencairan simulasi ke ID terkunci {simResult.payoutId}</span><strong className="tabular-nums">{rp(simResult.payoutAmount, lang)}</strong></div>
                  <p className={simResult.payoutEligible ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                    {simResult.payoutEligible
                      ? `Simulasi lolos: nominal mencapai minimum ${rp(simResult.minPayout, lang)} dan tidak melebihi saldo simulasi. Sisa saldo simulasi ${rp(simResult.remainingAfterPayout, lang)}. Komisi asli tetap ditahan ${simResult.holdDays} hari dan pencairan asli tetap butuh PIN serta persetujuan admin.`
                      : !simResult.payoutChecks?.meetsMinimum
                        ? `Simulasi belum bisa dicairkan: nominal di bawah minimum ${rp(simResult.minPayout, lang)}.`
                        : 'Simulasi belum bisa dicairkan: nominal melebihi saldo tersedia + komisi simulasi.'}
                  </p>
                  <p className="text-xs text-slate-500">{simResult.note}</p>
                </div>
              )}
            </section>
          </>
        )}
      </div>
</main>
    </LandingLayout>
  );
}
