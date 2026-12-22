import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { PaymentStatusBadge } from '../components/PaymentStatusBadge';
import { useLanguage } from '../i18n';
import { LandingLayout } from '../components/LandingLayout';
import { useUserTheme } from '../utils/theme';
import { canonicalEmailKey, getCurrentAuthIdentity } from '../utils/auth';
import { SUBSCRIPTION_PLANS, useSubscriptionPlansVersion } from '../utils/subscription';

const rp = (n: number, lang: string = 'id') => 'Rp' + Math.round(n || 0).toLocaleString(lang === 'en' ? 'en-US' : 'id-ID');
const planLabel = (id: string, lang: string) => lang === 'en'
  ? ({ monthly: 'Monthly', semi_annual: '6 Months', annual: '1 Year', free_trial: 'Free Trial' } as any)[id] || id
  : ({ monthly: 'Bulanan', semi_annual: '6 Bulan', annual: '1 Tahun', free_trial: 'Uji Coba Gratis' } as any)[id] || id;
const fmtDate = (iso: string, lang: string) => {
  const d = new Date(iso); if (!Number.isFinite(d.getTime())) return '';
  return d.toLocaleDateString(lang === 'en' ? 'en-GB' : 'id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' });
};
const deviceId = () => {
  let id = localStorage.getItem('pu_device_id');
  if (!id) { id = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('pu_device_id', id); }
  return id;
};

// Sesi afiliasi terpisah dari login Portal, tetapi token global lama
// membuat saldo/pencairan akun A tampil sesudah ganti akun ke B di tab
// yang sama. Token disimpan per inbox pemilik; token legacy tanpa
// pemilik tidak dimuat otomatis (masuk lagi dengan password member).
const affiliateTokenKey = (emailKey: string) => emailKey ? `affiliate_token:${emailKey}` : '';
const storedAffiliateSession = (): { email: string; token: string } => {
  try {
    const identity = getCurrentAuthIdentity();
    const ownerKey = sessionStorage.getItem('affiliate_token_owner') || '';
    const emailKey = identity.key || ownerKey;
    if (!emailKey || (identity.key && ownerKey && ownerKey !== identity.key)) return { email: identity.email, token: '' };
    return { email: identity.email || sessionStorage.getItem('affiliate_token_email') || '',
      token: sessionStorage.getItem(affiliateTokenKey(emailKey)) || '' };
  } catch { return { email: '', token: '' }; }
};

export default function Affiliate() {
  useSubscriptionPlansVersion();
  const annualPrice = SUBSCRIPTION_PLANS.find((p) => p.id === 'annual')?.price ?? 349000;
  const { t, lang } = useLanguage();
  const { themeMode, isDark } = useUserTheme();
  const [busy, setBusy] = useState('');
  const [initialAffiliateSession] = useState(storedAffiliateSession);
  const [email, setEmail] = useState(() => {
    if (initialAffiliateSession.email) return initialAffiliateSession.email;
    try { return JSON.parse(localStorage.getItem('auraledger_user_profile') || '{}').email || ''; } catch { return ''; }
  });
  const [memberPassword, setMemberPassword] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [token, setToken] = useState(initialAffiliateSession.token);
  const [data, setData] = useState<any>(null);
  const [simDownline, setSimDownline] = useState('10');
  const [simPlan, setSimPlan] = useState('annual');
  const [simPeriods, setSimPeriods] = useState('1');
  const [simPayout, setSimPayout] = useState('20000');
  const [simResult, setSimResult] = useState<any>(null);
  const [msg, setMsg] = useState('');
  const [jargonPaymentId, setJargonPaymentId] = useState('');
  const [proofImage, setProofImage] = useState('');
  const [proofName, setProofName] = useState('');
  const [amount, setAmount] = useState('');
  const [confirmCredential, setConfirmCredential] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [qrUrl, setQrUrl] = useState('');
  const [emailChecked, setEmailChecked] = useState(false);
  const [emailOk, setEmailOk] = useState(false);
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const payoutKeyRef = useRef<{ key: string; amount: number } | null>(null);
  // Mode login member: token member + identitas email yang sama berarti
  // email sudah terdaftar dan terverifikasi oleh sesi login itu sendiri,
  // jadi password tidak perlu diisi lagi (server tetap memverifikasi
  // token member email sama; UI tidak membuat akun/PIN baru).
  const [memberIdentity] = useState(() => { try { return getCurrentAuthIdentity(); } catch { return { email: '', key: '' }; } });
  const [hasMemberToken] = useState(() => { try { return Boolean(localStorage.getItem('auraledger_auth_token')); } catch { return false; } });
  const loggedInSameEmail = Boolean(hasMemberToken && memberIdentity.email
    && canonicalEmailKey(memberIdentity.email) === canonicalEmailKey(email));
  // Penjaga race async (v17): hasil fetch/baca file lama tidak boleh
  // menimpa keadaan baru (Keluar, ganti email, ganti bukti).
  const tokenRef = useRef(initialAffiliateSession.token);
  const validateSeqRef = useRef(0);
  const proofSeqRef = useRef(0);

  const apiJson = async (url: string, init?: RequestInit) => {
    const r = await fetch(url, init);
    const d = await r.json().catch(() => ({}));
    return d;
  };
  const load = async (t = token, silent = false) => {
    if (!t) return;
    try {
      const d = await apiJson('/api/affiliate/me', { headers: { Authorization: `Bearer ${t}` } });
      // Sudah Keluar / masuk akun lain selagi fetch berjalan: hasil lama dibuang.
      if (tokenRef.current !== t) return;
      if (d.success) setData(d);
      // Sesi kedaluwarsa/ditolak server bukan gangguan jaringan: walau
      // polling senyap, saldo lama tidak boleh tetap tampil seolah realtime.
      else { tokenRef.current = ''; setMsg(d.error || (lang === 'en' ? 'Your affiliate session has ended. Sign in again.' : 'Sesi afiliator berakhir. Masuk lagi.')); setToken(''); setData(null); setSimResult(null); setQrUrl('');
        try { const ownerKey = sessionStorage.getItem('affiliate_token_owner') || '';
          if (ownerKey) sessionStorage.removeItem(affiliateTokenKey(ownerKey));
          sessionStorage.removeItem('affiliate_token_owner'); sessionStorage.removeItem('affiliate_token_email');
          sessionStorage.removeItem('affiliate_token'); } catch {} }
    } catch { if (tokenRef.current !== t) return; if (!silent) setMsg('Koneksi gagal. Periksa internetmu, lalu muat ulang halaman ini.'); }
  };
  useEffect(() => { load(); }, []);
  // Mode login member: email terdaftar Portal Uang langsung divalidasi
  // sekali ke server, formulir gabung tampil tanpa klik Periksa dan
  // tanpa pengalihan otomatis. Password akun member tetap boleh kosong
  // bila token member email yang sama masih aktif (loggedInSameEmail);
  // server tetap memverifikasi token/password itu saat gabung/masuk.
  const autoValidatedRef = useRef(false);
  useEffect(() => {
    if (autoValidatedRef.current || data || token) return;
    const identity = getCurrentAuthIdentity();
    if (!identity.email) return;
    autoValidatedRef.current = true;
    const seq = ++validateSeqRef.current;
    setEmail(identity.email);
    (async () => {
      try {
        const d = await apiJson('/api/affiliate/validate-email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: identity.email }) });
        if (validateSeqRef.current !== seq) return;
        setEmailChecked(true); setEmailOk(Boolean(d.registered));
        if (d.registered) setMsg(lang === 'en' ? 'Your Portal Uang email is registered. Complete the affiliate form below — no automatic redirect.' : 'Email Portal Uangmu terdaftar. Lengkapi formulir afiliator di bawah ini, tanpa pengalihan otomatis.');
      } catch {
        // Validasi otomatis gagal (koneksi): sesi member email sama
        // tetap membuktikan email terdaftar, formulir langsung tampil;
        // tombol Periksa juga tetap tersedia manual.
        if (validateSeqRef.current === seq && hasMemberToken) { setEmailChecked(true); setEmailOk(true); }
      }
    })();
    // Hanya sekali saat halaman dibuka; mengubah email mereset pemeriksaan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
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
    const seq = ++validateSeqRef.current;
    const checkedEmail = email.trim();
    try {
    const d = await apiJson('/api/affiliate/validate-email', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: checkedEmail }) });
    if (validateSeqRef.current !== seq) return;
    setEmailChecked(true); setEmailOk(Boolean(d.registered));
    setMsg(d.message || d.error || 'Gagal memeriksa email.');
    // Tidak ada pengalihan otomatis: formulir gabung tetap di halaman ini,
    // tautan daftar JargonPayment hanya klik manual di tab baru.
    } catch { if (validateSeqRef.current === seq) setMsg('Koneksi gagal saat memeriksa email. Coba lagi sebentar lagi.'); }
    finally { setBusy(''); }
  };

  const login = async () => {
    if (busy) return;
    if (!loggedInSameEmail && !memberPassword) { setMsg('Isi password akun member Portal Uang yang sama dengan login member. Tidak perlu akun atau PIN baru.'); return; }
    if (jargonPaymentId && (!/^J\d{1,20}$/.test(jargonPaymentId))) { setMsg('Nomor akun JargonPayment harus awalan J diikuti angka, contoh J123.'); return; }
    setBusy('login'); setMsg('');
    try {
      const memberToken = localStorage.getItem('auraledger_auth_token') || '';
      const d = await apiJson('/api/affiliate/session', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(memberToken ? { Authorization: `Bearer ${memberToken}` } : {}) },
        body: JSON.stringify({ email: email.trim(), password: loggedInSameEmail ? '' : memberPassword, jargonPaymentId, proofImage, deviceId: deviceId(), website: honeypot }) });
      if (!d.success) { setMsg(d.error || 'Gagal masuk.'); return; }
      const emailKey = canonicalEmailKey(email);
      try { if (emailKey) sessionStorage.setItem(affiliateTokenKey(emailKey), d.token);
        sessionStorage.setItem('affiliate_token_owner', emailKey);
        sessionStorage.setItem('affiliate_token_email', email.trim().toLowerCase());
        sessionStorage.removeItem('affiliate_token'); } catch {}
      proofSeqRef.current++; validateSeqRef.current++;
      setMemberPassword(''); setProofImage(''); setProofName('');
      tokenRef.current = d.token;
      setToken(d.token); await load(d.token);
    } catch { setMsg('Koneksi gagal saat masuk. Coba lagi sebentar lagi.'); }
    finally { setBusy(''); }
  };

  const payout = async () => {
    if (busy) return;
    if (!data?.codeLocked) { setMsg('ID afiliator PUxxxx belum dibuat sistem. Keluar lalu masuk lagi untuk dibuatkan.'); return; }
    if (!data?.payoutLocked || !data?.jargonPaymentId) { setMsg('WD belum bisa diajukan: nomor JargonPayment belum terverifikasi/terkunci. Tunggu approval manual admin atas bukti sejak awal daftar.'); return; }
    const nominal = Math.floor(Number(amount));
    const minimum = Number.isFinite(Number(data?.minPayout)) && Number(data.minPayout) > 0 ? Number(data.minPayout) : 20000;
    if (!Number.isFinite(nominal) || nominal < minimum) { setMsg(`Nominal pencairan minimal ${rp(minimum, lang)}.`); return; }
    const tersedia = Number(data?.balance?.available);
    if (Number.isFinite(tersedia) && nominal > tersedia) { setMsg(`Nominal melebihi saldo komisi tersedia ${rp(tersedia, lang)}. Komisi masa tahan belum bisa dicairkan.`); return; }
    if (!confirmCredential) { setMsg('Isi konfirmasi pencairan: PIN afiliator lama atau password akun member Portal Uang.'); return; }
    if (!confirm) { setMsg('Centang pernyataan bahwa tujuan pencairan dan nominal sudah benar.'); return; }
    setBusy('payout'); setMsg('');
    // Kunci idempotensi per nominal: klik/retry dobel tidak membuat pencairan kedua.
    if (!payoutKeyRef.current || payoutKeyRef.current.amount !== nominal)
      payoutKeyRef.current = { key: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()), amount: nominal };
    try {
      const d = await apiJson('/api/affiliate/payout', { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'Idempotency-Key': payoutKeyRef.current.key },
        body: JSON.stringify({ payoutId: data.jargonPaymentId, amount: nominal, pin: /^\d{6}$/.test(confirmCredential) ? confirmCredential : '', password: confirmCredential, confirm, website: honeypot }) });
      if (tokenRef.current !== token) return;
      setMsg(d.success ? `Pencairan ${d.payout?.payoutId || data.jargonPaymentId} diajukan, menunggu persetujuan admin. Setelah disetujui, admin akan mentransfer komisi secara manual sebagai saldo JargonPayment. Saldo itu bisa ditarik ke dompet digital atau dipakai membayar tagihan seperti listrik dan pulsa (PPOB).` : (d.error || 'Pencairan gagal diajukan.'));
      if (d.success) { setConfirmCredential(''); setConfirm(false); setAmount(''); payoutKeyRef.current = null; await load(); }
    } catch { if (tokenRef.current === token) setMsg('Koneksi gagal saat mengajukan pencairan. Periksa daftar pencairan sebelum mencoba lagi agar tidak dobel.'); }
    finally { setBusy(''); }
  };

  const link = data ? `https://portaluang.id/register?ref=${data.code}` : '';
  useEffect(() => {
    // QR akun/kode sebelumnya tidak boleh tampil/terunduh selagi QR baru dibuat.
    setQrUrl('');
    if (!link) return;
    let cancelled = false;
    QRCode.toDataURL(link, { width: 512, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#0F172A', light: '#FFFFFF' } })
      .then((url) => { if (!cancelled) setQrUrl(url); })
      .catch(() => { if (!cancelled) setQrUrl(''); });
    return () => { cancelled = true; };
  }, [link]);
  const downloadQr = () => {
    if (!qrUrl) return;
    const a = document.createElement('a');
    a.href = qrUrl; a.download = `qr-referral-${data.code}.png`; a.click();
    setMsg('QR ajakan berhasil diunduh.');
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
      if (tokenRef.current !== token) return;
      setMsg(d.success ? 'PIN afiliator lama berhasil diganti. Gunakan PIN baru hanya untuk konfirmasi pencairan berikutnya; masuk afiliasi tetap memakai password akun member.' : (d.error || 'Gagal mengganti PIN.'));
      if (d.success) { setCurrentPin(''); setNewPin(''); }
    } catch { if (tokenRef.current === token) setMsg('Koneksi gagal saat mengganti PIN. Coba lagi sebentar lagi.'); }
    finally { setBusy(''); }
  };

  const simulate = async () => {
    if (busy) return;
    if (!data?.codeLocked) { setMsg('ID afiliator PUxxxx belum dibuat sistem. Keluar lalu masuk lagi untuk dibuatkan.'); return; }
    const simPeople = Number(simDownline); const simTimes = Number(simPeriods); const simAmount = Number(simPayout);
    if (!Number.isInteger(simPeople) || simPeople < 0 || simPeople > 100000) { setMsg('Jumlah orang yang kamu ajak harus angka bulat 0 sampai 100.000.'); return; }
    if (!Number.isInteger(simTimes) || simTimes < 1 || simTimes > 120) { setMsg('Berapa kali mereka membayar harus angka bulat 1 sampai 120.'); return; }
    if (!Number.isFinite(simAmount) || simAmount < 0) { setMsg('Nominal pencairan simulasi tidak boleh kosong atau negatif.'); return; }
    setBusy('simulate'); setMsg('');
    try {
      const d = await apiJson('/api/affiliate/simulate', { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ lang, downlineLevel1: simPeople, planId: simPlan,
          periods: simTimes, payoutAmount: simAmount, payoutId: data.jargonPaymentId }) });
      if (tokenRef.current !== token) return;
      if (!d.success) { setSimResult(null); setMsg(d.error || 'Simulasi gagal dijalankan.'); return; }
      setSimResult(d);
    } catch { if (tokenRef.current === token) setMsg('Koneksi gagal saat menjalankan simulasi. Tidak ada pencairan yang diajukan.'); }
    finally { setBusy(''); }
  };

  // Keluar (v14/v15): token 12 jam tidak menjebak di akun lama; semua
  // state sensitif + nomor J/status email lama dibersihkan.
  const logout = () => {
    tokenRef.current = ''; validateSeqRef.current++; proofSeqRef.current++;
    try { const ownerKey = sessionStorage.getItem('affiliate_token_owner') || '';
      if (ownerKey) sessionStorage.removeItem(affiliateTokenKey(ownerKey));
      sessionStorage.removeItem('affiliate_token_owner'); sessionStorage.removeItem('affiliate_token_email');
      sessionStorage.removeItem('affiliate_token'); } catch {}
    setToken(''); setData(null); setSimResult(null); setQrUrl('');
    setJargonPaymentId(''); setEmailChecked(false); setEmailOk(false);
    setMemberPassword(''); setProofImage(''); setProofName('');
    setAmount(''); setConfirmCredential(''); setConfirm(false);
    setCurrentPin(''); setNewPin(''); payoutKeyRef.current = null;
    setMsg(lang === 'en' ? 'You have signed out of the affiliate dashboard.' : 'Kamu sudah keluar dari dashboard afiliator.');
  };

  const balance = data?.balance || {};
  const holdDays = Number.isFinite(Number(data?.holdDays)) ? Number(data.holdDays) : 14;
  const minPayout = Number.isFinite(Number(data?.minPayout)) && Number(data.minPayout) > 0 ? Number(data.minPayout) : 20000;
  const referrals = Array.isArray(data?.referrals) ? data.referrals : [];
  const commissions = Array.isArray(data?.commissions) ? data.commissions : [];
  const payouts = Array.isArray(data?.payouts) ? data.payouts : [];
  return (
    <LandingLayout>
    <main data-user-theme={themeMode} data-theme-dark={isDark ? 'true' : 'false'} className="pu-affiliate-shell landing-shell user-theme-scope bg-[#F4F7FC] text-slate-900 w-full">
      <div className="pu-affiliate-shell__inner max-w-3xl mx-auto space-y-4">
        <header className="pu-affiliate-shell__header relative z-10 rounded-2xl bg-white/95 p-4 shadow-sm backdrop-blur-md sm:sticky sm:top-3 sm:z-40 sm:p-5">
          <nav aria-label="Navigasi afiliasi" className="flex flex-wrap gap-2 mb-3 text-sm font-semibold">
            <a href="/" className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-700 hover:text-[#2563EB]">← Kembali ke Beranda</a>
            <a href="/app/dashboard" className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-700 hover:text-[#2563EB]">Ke Dashboard</a>
            <a href="/program-afiliasi" className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-700 hover:text-[#2563EB]">Artikel Program Afiliasi</a>
            {data && <button type="button" onClick={logout} className="inline-flex min-h-[44px] items-center rounded-xl border border-[#2563EB] bg-white px-3 py-2 font-semibold text-[#1D4ED8] hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]">{lang === 'en' ? 'Sign out' : 'Keluar'}</button>}
          </nav>
          <h1 className="text-2xl font-bold min-w-0">{t('affiliate.title')}</h1>
          <p className="text-sm text-slate-600 mt-1">Komisi 30% dari orang yang langsung kamu ajak, masuk lagi setiap mereka memperpanjang. Saldo komisi terpisah dari saldo dompetmu.</p>
          <div className="mt-3 rounded-2xl border-2 border-[#2563EB] bg-blue-50 p-4 text-sm text-slate-800" role="note">
            <p className="font-bold text-[#1D4ED8]">{lang === 'en' ? 'Important: two different balances' : 'Penting: ada dua saldo yang berbeda'}</p>
            <ul className="mt-1.5 space-y-1.5 list-disc pl-5">
              <li>{lang === 'en' ? <><strong>Affiliate balance is real money.</strong> It comes from commissions and can be withdrawn (minimum Rp20,000, after the 14-day hold and admin approval) to your verified JargonPayment account.</> : <><strong>Saldo afiliator adalah uang sungguhan.</strong> Saldo ini dari komisi dan bisa dicairkan (minimal Rp20.000, sesudah masa tahan 14 hari dan disetujui admin) ke akun JargonPayment terverifikasimu.</>}</li>
              <li>{lang === 'en' ? <><strong>Balances in the portaluang.id dashboard are records only.</strong> Wallets, budgets, savings and net worth there are your own financial notes — that money is not held by Portal Uang and cannot be withdrawn from Portal Uang.</> : <><strong>Saldo di dashboard portaluang.id hanya catatan keuanganmu sendiri.</strong> Dompet, anggaran, tabungan, dan kekayaan bersih di sana adalah pencatatan saja — uangnya tidak disimpan Portal Uang dan tidak bisa dicairkan dari Portal Uang.</>}</li>
            </ul>
          </div>
        </header>
        {msg && <div role="status" aria-live="polite" className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-sm">{msg}</div>}
        <section className="bg-white rounded-2xl p-5 shadow-sm space-y-3">
          <h2 className="font-semibold">Skema komisi afiliasi</h2>
          <ul className="text-sm text-slate-600 space-y-1.5 list-disc pl-5">
            <li>Komisi <strong>30% satu tingkat saja</strong>: hanya dari orang yang <strong>langsung</strong> kamu ajak, pada pembayaran pertama dan setiap perpanjangan yang terverifikasi. Orang yang mereka ajak tidak memberi komisi kepadamu.</li>
            <li>Uji coba gratis tidak menghasilkan komisi. Komisi ditahan <strong>14 hari</strong> untuk mengantisipasi pengembalian dana.</li>
            <li>Minimal pencairan <strong>Rp20.000</strong>. Contoh: paket 1 Tahun {rp(annualPrice)} memberi komisi {rp(annualPrice * 0.3)} tiap perpanjangan.</li>
          </ul>
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-900">
            Komisi dikirim admin secara manual sebagai <strong>saldo JargonPayment</strong> ke nomor akun JargonPayment tujuan WD terkunci milikmu (awalan J diikuti angka, contoh J123). Kode ajakanmu terpisah, format PUxxxx dari sistem. Saldo itu bisa ditarik ke dompet digital atau dipakai membayar tagihan seperti listrik dan pulsa (PPOB).
          </div>
        </section>
        {!data ? (
          <section className="bg-white rounded-2xl p-5 shadow-sm space-y-3">
            <h2 className="font-semibold">Gabung / masuk afiliasi dengan akun member yang sama</h2>
            <p className="text-sm text-slate-600">Pakai email yang sudah terdaftar di Portal Uang dan password akun member yang sama dengan login member. Tidak ada akun baru dan tidak ada PIN baru. Kalau kamu masih login sebagai member dengan email yang sama, password boleh dikosongkan. Sesi afiliator terpisah dan berlaku 12 jam.</p>
            <ol className="text-sm text-slate-600 space-y-1 list-decimal pl-5">
              <li>Periksa email Portal Uangmu pada formulir di bawah ini (tervalidasi otomatis dan sudah terisi bila kamu masih login member).</li>
              <li>Kalau belum punya, daftar JargonPayment sendiri untuk mendapat nomor akun WD (awalan J diikuti angka, contoh J123). Halaman ini tidak mengalihkanmu otomatis.</li>
              <li>Isi nomor WD itu, password akun member Portal Uangmu (boleh dikosongkan bila masih login member dengan email yang sama), dan upload bukti screenshot profil (nomor J + email sama). ID ajakan PUxxxx dibuat sistem dan hanya tampil di dashboard afiliator; nomor J terkunci sesudah admin menyetujui bukti.</li>
            </ol>
            <input aria-label="Email member Portal Uang" autoComplete="email" className="w-full border rounded-xl p-3 min-h-[48px]" type="email" placeholder="Email member Portal Uang" value={email} onChange={(e) => { validateSeqRef.current++; setEmail(e.target.value); setEmailChecked(false); setEmailOk(false); }} />
            <button type="button" disabled={Boolean(busy)} className="w-full min-h-[48px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold disabled:opacity-60" onClick={validateEmail}>{busy === 'validate' ? 'Memeriksa…' : 'Periksa email saya'}</button>
            {emailChecked && !emailOk && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-900">
                Email ini belum terdaftar di Portal Uang, jadi kamu belum bisa bergabung sebagai afiliator.
                <a className="mt-1 inline-flex min-h-[44px] items-center font-semibold underline underline-offset-2" href="https://portaluang.id/register">Daftar Portal Uang di sini</a>
              </div>
            )}
            {emailOk && (
              <>
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-sm text-emerald-900 space-y-3">
                  <p>Emailmu terdaftar. Isi nomor WD JargonPayment, password akun member Portal Uang (boleh dikosongkan bila masih login member dengan email yang sama), dan bukti screenshot di bawah ini. Belum punya nomor J? <a className="inline-flex min-h-[44px] items-center font-semibold text-[#1D4ED8] underline underline-offset-2" href="https://jargonpayment.com/register" target="_blank" rel="noreferrer">Daftar JargonPayment</a> di tab baru, lalu kembali ke halaman ini.</p>
                  <p className="text-xs text-emerald-700">ID afiliator PUxxxx dibuat sistem dan hanya tampil di dashboard afiliator. Nomor J hanya tujuan WD, terkunci sesudah admin menyetujui bukti sejak awal daftar.</p>
                </div>
                <label className="block text-sm font-semibold">Nomor akun JargonPayment tujuan WD (terkunci sesudah admin approve)
                  <input aria-label="Nomor WD JargonPayment awalan J" autoComplete="off" className="mt-1 w-full border rounded-xl p-3 min-h-[48px] uppercase" placeholder="Contoh J123" maxLength={21} value={jargonPaymentId} onChange={(e) => { const v = e.target.value.toUpperCase().replace(/[^J0-9]/g, ''); setJargonPaymentId(v ? 'J' + v.replace(/J/g, '').slice(0, 20) : ''); }} />
                </label>
                <p className="text-xs text-slate-500">Sekali bergabung, kode terkunci dan tidak bisa diubah olehmu maupun admin. Afiliator lama yang sudah terkunci boleh mengosongkan kolom ini saat masuk lagi.</p>
                <label className="block text-sm font-semibold">Password akun member Portal Uang
                  <input aria-label="Password akun member Portal Uang" className="mt-1 w-full border rounded-xl p-3 min-h-[48px]" type="password" autoComplete="current-password" placeholder={loggedInSameEmail ? 'Sudah login member — boleh dikosongkan' : 'Password yang sama dengan login member'} value={memberPassword} onChange={(e) => setMemberPassword(e.target.value)} />
                </label>
                <p className="text-xs text-slate-500">{loggedInSameEmail
                  ? 'Kamu masih login sebagai member dengan email ini, jadi validasi memakai email terdaftar itu saja dan password tidak perlu diisi lagi. Tidak ada akun atau PIN baru yang dibuat.'
                  : 'Password ini sama persis dengan password login member Portal Uangmu, bukan PIN baru. Belum terdaftar? Daftar member Portal Uang dulu, baru gabung afiliasi.'}</p>
                <label className="block text-sm font-semibold">Bukti screenshot profil JargonPayment (nomor J + email sama terlihat)
                  <input aria-label="Upload bukti screenshot profil JargonPayment" className="mt-1 w-full border rounded-xl p-3 min-h-[48px]" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { const seq = ++proofSeqRef.current; const f = e.target.files?.[0]; const clear = () => { setProofImage(''); setProofName(''); e.target.value = ''; }; if (!f) { clear(); return; } if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type)) { clear(); setMsg('Bukti harus gambar PNG, JPG, atau WebP. Pilih screenshot profil JargonPayment.'); return; } if (f.size > 675000) { clear(); setMsg('Bukti terlalu besar, maks ~675KB. Kecilkan screenshot dulu, lalu pilih ulang.'); return; } const r = new FileReader(); r.onload = () => { if (proofSeqRef.current !== seq) return; setProofImage(String(r.result || '')); setProofName(f.name); setMsg('Bukti siap diperiksa admin manual. Pastikan nomor J dan email yang sama terlihat jelas.'); }; r.onerror = () => { if (proofSeqRef.current !== seq) return; clear(); setMsg('Bukti gagal dibaca. Pilih ulang screenshot profil JargonPayment.'); }; r.readAsDataURL(f); }} />
                </label>
                {proofImage && <p role="status" className="text-xs font-semibold text-emerald-700">Bukti terpilih: {proofName || 'screenshot profil'} — siap dikirim untuk approval manual admin.</p>}
                <p className="text-xs text-slate-500">Portal Uang tidak mengakses database JargonPayment. Bukti ini diperiksa admin manual; akun berstatus menunggu persetujuan, komisi & pencairan aktif sesudah disetujui. Afiliator lama yang sudah aktif boleh kosongkan.</p>
                <input type="text" name="website" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} className="hidden" tabIndex={-1} autoComplete="off" aria-hidden="true" />
                <button type="button" disabled={Boolean(busy)} className="w-full min-h-[48px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold disabled:opacity-60" onClick={login}>{busy === 'login' ? 'Memproses…' : 'Bergabung / masuk ke halaman afiliator'}</button>
              </>
            )}
          </section>
        ) : (
          <>
            <section className="pu-affiliate-balance grid grid-cols-1 min-[480px]:grid-cols-3 gap-3">
              {[[t('affiliate.available'), balance.available], [t('affiliate.pending'), balance.pending], [t('affiliate.paidOut'), balance.paid]].map(([label, v]: any) => (
                <div key={label} className="bg-white rounded-2xl p-4 shadow-sm">
                  <div className="text-xs text-slate-500">{t('affiliate.balance')} · {label}</div>
                  <div className="font-bold tabular-nums">{rp(v, lang)}</div>
                </div>
              ))}
            </section>
            {(balance.awaitingTransfer > 0 || balance.deficit > 0) && (
              <section className="grid grid-cols-1 min-[480px]:grid-cols-2 gap-3">
                {balance.awaitingTransfer > 0 && <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4"><div className="text-xs text-amber-800">{lang === 'en' ? 'Approved, waiting for transfer' : 'Disetujui, menunggu transfer'}</div><div className="font-bold tabular-nums">{rp(balance.awaitingTransfer, lang)}</div></div>}
                {balance.deficit > 0 && <div className="bg-red-50 border border-red-200 rounded-2xl p-4"><div className="text-xs text-red-800">{lang === 'en' ? 'Cancelled commission to cover before new payout' : 'Komisi dibatalkan yang harus tertutup sebelum pencairan baru'}</div><div className="font-bold tabular-nums">{rp(balance.deficit, lang)}</div></div>}
              </section>
            )}
            <p className="text-xs text-slate-500">{lang === 'en' ? `Commission is held for ${holdDays} days from the verified payment date in case of refunds, then becomes available. Minimum payout ${rp(minPayout, lang)}.` : `Komisi ditahan selama ${holdDays} hari sejak tanggal pembayaran terverifikasi untuk mengantisipasi pengembalian dana, lalu tersedia. Pencairan minimum ${rp(minPayout, lang)}.`}</p>

            <section className="bg-white rounded-2xl p-5 shadow-sm space-y-3">
              <h2 className="font-semibold">{t('affiliate.marketingKit')}</h2>
              <div className="text-sm">ID afiliator / kode ajakan Portal Uang: <strong>{data.code}</strong> <span className="ml-1 rounded-full bg-slate-900 text-white text-xs font-bold px-2 py-0.5">🔒 Terkunci</span></div>
              <p className="text-xs text-slate-500">Tautan dan QR memakai ID PUxxxx. Tujuan pencairan terpisah: hanya nomor JargonPayment Jxxxx terverifikasi sejak awal daftar.</p>
              <div className="flex gap-2"><input readOnly aria-label="Tautan ajakan afiliator" className="flex-1 min-w-0 border rounded-xl p-3 text-sm min-h-[44px]" value={link} />
                <button type="button" className="px-4 min-h-[44px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white shrink-0" onClick={() => copy(link)}>Salin tautan</button></div>
              <textarea readOnly aria-label="Teks promosi afiliator" className="w-full border rounded-xl p-3 text-sm" rows={3} value={promo} />
              <button type="button" className="px-4 min-h-[44px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white" onClick={() => copy(promo)}>Salin teks promosi</button>
              <div className="rounded-2xl border border-slate-200 p-4 flex flex-col items-center gap-3 text-center">
                <div className="font-semibold text-sm">QR tautan ajakanmu</div>
                {qrUrl
                  ? <img src={qrUrl} alt={`QR tautan ajakan ${data.code}`} className="w-44 h-44 sm:w-52 sm:h-52 rounded-xl border border-slate-100" />
                  : <div className="w-44 h-44 flex items-center justify-center text-xs text-slate-400">QR sedang dibuat…</div>}
                <p className="text-xs text-slate-500 max-w-xs">Orang yang memindai QR ini diarahkan ke pendaftaran dengan kode ajakanmu terisi otomatis.</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button type="button" disabled={!qrUrl} className="min-h-[44px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold disabled:opacity-60" onClick={downloadQr}>{qrUrl ? 'Unduh QR (PNG)' : 'QR sedang dibuat…'}</button>
                  </div>
              </div>
              <div className="rounded-2xl bg-gradient-to-br from-[#2563EB] to-[#1D4ED8] text-white p-5">
                <div className="font-bold text-lg">Portal Uang</div>
                <div className="text-sm">Uang yang tenang, keputusan yang jelas.</div>
                <div className="text-xs mt-2 break-all">{link}</div>
              </div>
              <p className="text-xs text-slate-500">Kamu dapat mengambil tangkapan layar banner di atas untuk dibagikan. Dilarang menjanjikan keuntungan, mengirim spam, atau menggunakan kode ajakan sendiri.</p>
            </section>

            <section className="bg-white rounded-2xl p-5 shadow-sm space-y-3">
              <h2 className="font-semibold">{t('affiliate.payout')}</h2>
              <label className="block text-sm font-semibold">Tujuan pencairan = nomor akun terkunci milikmu
                <input readOnly aria-label="Nomor WD J terverifikasi terkunci" aria-readonly="true" className="mt-1 w-full border rounded-xl p-3 min-h-[48px] uppercase bg-slate-100 text-slate-700 cursor-not-allowed" value={data.jargonPaymentId || 'Belum terverifikasi'} />
              </label>
              <p className="text-xs text-slate-500">🔒 Tujuan pencairan tidak bisa diganti. Setelah disetujui, admin mengirim komisi manual sebagai saldo JargonPayment ke nomor ini.</p>
              <input aria-label="Nominal pencairan" className="w-full border rounded-xl p-3 min-h-[48px]" type="number" inputMode="numeric" min={minPayout} step={1000} placeholder={`Nominal pencairan (min. ${rp(minPayout, lang)})`} value={amount} onChange={(e) => setAmount(e.target.value)} />
              <label className="block text-sm font-semibold">Konfirmasi pencairan
                <input aria-label="Konfirmasi pencairan PIN lama atau password member" className="mt-1 w-full border rounded-xl p-3 min-h-[48px]" type="password" autoComplete="current-password" placeholder="PIN afiliator lama atau password akun member" value={confirmCredential} onChange={(e) => setConfirmCredential(e.target.value)} />
              </label>
              <p className="text-xs text-slate-500">{data.hasPin
                ? 'Isi PIN afiliator lamamu, atau password akun member Portal Uang. Login afiliasi tetap memakai akun member, bukan PIN.'
                : 'Akun afiliator ini tanpa PIN: isi password akun member Portal Uang yang sama dengan login member.'}</p>
              <label className="flex min-h-[44px] items-center gap-2 text-sm"><input className="h-5 w-5 shrink-0 accent-[#2563EB]" type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
                Saya memastikan nominal pencairan di atas sudah benar dan masuk ke nomor akun JargonPayment terkunci milik saya.</label>
              <button type="button" disabled={Boolean(busy)} className="w-full min-h-[48px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold disabled:opacity-60" onClick={payout}>{busy === 'payout' ? 'Mengajukan…' : 'Ajukan Pencairan'}</button>
            </section>

            {data.hasPin ? (
            <section className="bg-white rounded-2xl p-5 shadow-sm space-y-3">
              <h2 className="font-semibold">Ganti PIN Afiliator Lama</h2>
              <p className="text-xs text-slate-500">PIN lama ini hanya untuk konfirmasi pencairan (WD). Gabung/masuk afiliasi memakai email terdaftar + password akun member Portal Uang, tanpa PIN baru. Ganti berkala dan jangan bagikan ke siapa pun.</p>
              <input aria-label="PIN afiliator saat ini" autoComplete="current-password" className="w-full border rounded-xl p-3 min-h-[48px]" type="password" inputMode="numeric" maxLength={6} placeholder="PIN saat ini" value={currentPin} onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ''))} />
              <input aria-label="PIN afiliator baru 6 digit" autoComplete="new-password" className="w-full border rounded-xl p-3 min-h-[48px]" type="password" inputMode="numeric" maxLength={6} placeholder="PIN baru 6 digit" value={newPin} onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))} />
              <button type="button" disabled={Boolean(busy)} className="w-full min-h-[48px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold disabled:opacity-60" onClick={changePin}>{busy === 'pin' ? 'Mengganti…' : 'Ganti PIN'}</button>
            </section>
            ) : (
            <section className="bg-white rounded-2xl p-5 shadow-sm space-y-3">
              <h2 className="font-semibold">Tanpa PIN Afiliator</h2>
              <p className="text-xs text-slate-500">Akun afiliator ini terhubung ke akun member Portal Uangmu: masuk dan konfirmasi pencairan (WD) memakai password akun member yang sama. Tidak ada akun atau PIN baru.</p>
            </section>
            )}

            <section className="bg-white rounded-2xl p-5 shadow-sm">
              <h2 className="font-semibold mb-2">Pengguna yang kamu ajak ({referrals.length}) dan komisi</h2>
              {commissions.length === 0 ? <p className="text-sm text-slate-500">Belum ada komisi. Komisi akan muncul setelah pengguna yang kamu ajak membayar langganan dan pembayarannya terverifikasi.</p> :
                commissions.map((c: any) => (
                  <div key={c.id} className="flex justify-between border-b py-2 text-sm">
                    <span className="flex flex-wrap items-center gap-2">{c.buyerEmail} · {planLabel(c.planId, lang)} <PaymentStatusBadge status={c.status} label={lang === 'en' ? (c.status === 'available' ? 'Available' : c.status === 'flagged' ? 'Under Review' : c.status === 'cancelled' ? 'Cancelled' : c.status === 'pending' ? 'On Hold' : undefined) : (c.status === 'available' ? 'Tersedia' : c.status === 'flagged' ? 'Ditinjau' : c.status === 'cancelled' ? 'Dibatalkan' : c.status === 'pending' ? 'Masa Tahan' : undefined)} />{c.isRenewal ? (lang === 'en' ? ` · renewal #${(c.recurringCount || 2) - 1} (recurring)` : ` · perpanjangan ke-${(c.recurringCount || 2) - 1} (berulang)`) : (lang === 'en' ? ' · first payment' : ' · pembayaran pertama')}{c.status === 'pending' && c.availableAt ? (lang === 'en' ? ` · available ${fmtDate(c.availableAt, lang)}` : ` · tersedia ${fmtDate(c.availableAt, lang)}`) : ''}</span><strong className="tabular-nums">{rp(c.commission, lang)}</strong>
                  </div>))}
              {payouts.map((p: any) => (
                <div key={p.id} className="flex justify-between border-b py-2 text-sm">
                  <span className="flex flex-wrap items-center gap-2">Pencairan {p.payoutId} <PaymentStatusBadge status={p.transferStatus === 'transferred' ? 'approved' : p.status} label={p.transferStatus === 'transferred' ? 'Sudah Ditransfer' : p.transferStatus === 'awaiting_transfer' ? 'Disetujui, Menunggu Transfer' : p.transferStatus === 'transfer_failed' ? 'Transfer Gagal, Dicoba Lagi' : p.status === 'rejected' ? 'Ditolak' : p.status === 'pending' ? 'Menunggu Persetujuan' : undefined} /></span><strong className="tabular-nums">{rp(p.amount, lang)}</strong>
                </div>))}
            </section>
    <section className="bg-white rounded-2xl p-5 shadow-sm space-y-3">
              <h2 className="font-semibold">Simulasi Komisi &amp; Pencairan</h2>
              <p className="text-xs text-slate-500">Hanya hitungan: tidak mengajukan pencairan, tidak mengubah saldo, tidak ada uang bergerak. Komisi 30% hanya dari orang yang langsung kamu ajak.</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-sm font-semibold">Jumlah orang yang langsung kamu ajak
                  <input aria-label="Jumlah downline simulasi" className="mt-1 w-full border rounded-xl p-3 min-h-[48px]" type="number" min={0} max={100000} inputMode="numeric" value={simDownline} onChange={(e) => { setSimDownline(e.target.value); setSimResult(null); }} />
                </label>
                <label className="block text-sm font-semibold">Paket langganan mereka
                  <select aria-label="Paket langganan simulasi" className="mt-1 w-full border rounded-xl p-3 min-h-[48px] bg-white" value={simPlan} onChange={(e) => { setSimPlan(e.target.value); setSimResult(null); }}>
                    <option value="monthly">{lang === 'en' ? 'Monthly (30 days)' : 'Bulanan (30 hari)'}</option>
                    <option value="semi_annual">{lang === 'en' ? '6 Months (180 days)' : '6 Bulan (180 hari)'}</option>
                    <option value="annual">{lang === 'en' ? '1 Year (365 days)' : '1 Tahun (365 hari)'}</option>
                  </select>
                </label>
                <label className="block text-sm font-semibold">Berapa kali mereka membayar / memperpanjang
                  <input aria-label="Periode simulasi bulan" className="mt-1 w-full border rounded-xl p-3 min-h-[48px]" type="number" min={1} max={120} inputMode="numeric" value={simPeriods} onChange={(e) => { setSimPeriods(e.target.value); setSimResult(null); }} />
                </label>
                <label className="block text-sm font-semibold">Nominal pencairan yang disimulasikan
                  <input aria-label="Nominal WD simulasi" className="mt-1 w-full border rounded-xl p-3 min-h-[48px]" type="number" min={0} inputMode="numeric" value={simPayout} onChange={(e) => { setSimPayout(e.target.value); setSimResult(null); }} />
                </label>
              </div>
              <label className="block text-sm font-semibold">Tujuan pencairan simulasi (terkunci)
                <input readOnly aria-label="Nomor WD J terverifikasi terkunci" aria-readonly="true" className="mt-1 w-full border rounded-xl p-3 min-h-[48px] uppercase bg-slate-100 text-slate-700 cursor-not-allowed" value={data.jargonPaymentId || 'Belum terverifikasi'} />
              </label>
              <button type="button" disabled={Boolean(busy)} className="w-full min-h-[48px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold disabled:opacity-60" onClick={simulate}>{busy === 'simulate' ? 'Menghitung…' : 'Jalankan Simulasi (tanpa mengajukan pencairan)'}</button>
              {simResult && (
                <div className="rounded-2xl border border-slate-200 p-4 space-y-1 text-sm" role="status">
                  <div className="flex justify-between gap-3"><span>Komisi per pembayaran (30% × {rp(simResult.planPrice, lang)})</span><strong className="tabular-nums">{rp(simResult.commissionPerPayment, lang)}</strong></div>
                  <div className="flex justify-between gap-3"><span>Komisi per periode ({simResult.downlineLevel1} orang yang kamu ajak)</span><strong className="tabular-nums">{rp(simResult.commissionPerPeriod, lang)}</strong></div>
                  <div className="flex justify-between gap-3"><span>Komisi dari orang yang mereka ajak</span><strong className="tabular-nums">{rp(simResult.downlineLevel2Commission, lang)}</strong></div>
                  <div className="flex justify-between gap-3"><span>Total komisi simulasi ({simResult.periods}× pembayaran)</span><strong className="tabular-nums">{rp(simResult.totalCommission, lang)}</strong></div>
                  <div className="flex justify-between gap-3"><span>Saldo tersedia sekarang + komisi simulasi</span><strong className="tabular-nums">{rp(simResult.simulatedAvailable, lang)}</strong></div>
                  <div className="flex justify-between gap-3"><span>Pencairan simulasi ke nomor terkunci {simResult.payoutId}</span><strong className="tabular-nums">{rp(simResult.payoutAmount, lang)}</strong></div>
                  <p className={simResult.payoutEligible ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                    {simResult.payoutEligible
                      ? (lang === 'en'
                        ? `Simulation passes: the amount meets the ${rp(simResult.minPayout, lang)} minimum and does not exceed the simulated balance. Remaining simulated balance ${rp(simResult.remainingAfterPayout, lang)}. Real commission is still held for ${simResult.holdDays} days, and a real payout still needs your legacy PIN or member password confirmation and admin approval.`
                        : `Simulasi lolos: nominal mencapai minimum ${rp(simResult.minPayout, lang)} dan tidak melebihi saldo simulasi. Sisa saldo simulasi ${rp(simResult.remainingAfterPayout, lang)}. Komisi asli tetap ditahan ${simResult.holdDays} hari dan pencairan asli tetap butuh konfirmasi PIN lama/password akun member serta persetujuan admin.`)
                      : !simResult.payoutChecks?.affiliateActive || !simResult.payoutChecks?.payoutLocked
                        ? (lang === 'en' ? 'Not payable yet: affiliate verification/admin approval is not complete, so the JargonPayment payout destination is not locked yet.' : 'Belum bisa dicairkan: verifikasi bukti/approval admin belum selesai, jadi tujuan WD JargonPayment belum terkunci.')
                        : !simResult.payoutChecks?.deficitCovered
                        ? (lang === 'en' ? 'Not payable yet in this simulation: a cancelled-commission deficit is not covered yet.' : 'Simulasi belum bisa dicairkan: defisit komisi yang dibatalkan belum tertutup.')
                      : !simResult.payoutChecks?.meetsMinimum
                        ? (lang === 'en' ? `Not payable yet in this simulation: the amount is below the ${rp(simResult.minPayout, lang)} minimum.` : `Simulasi belum bisa dicairkan: nominal di bawah minimum ${rp(simResult.minPayout, lang)}.`)
                        : (lang === 'en' ? 'Not payable yet in this simulation: the amount exceeds available balance + simulated commission.' : 'Simulasi belum bisa dicairkan: nominal melebihi saldo tersedia + komisi simulasi.')}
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
