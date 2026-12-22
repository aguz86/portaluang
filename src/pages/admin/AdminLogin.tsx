import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { LanguageToggle, useLanguage } from '../../i18n';
import { Shield, Key, AlertTriangle, ArrowRight, Eye, EyeOff, ShieldCheck, Check, X, Sparkles, Copy, ArrowLeft } from 'lucide-react';

export const AdminLogin: React.FC = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [twoFactor, setTwoFactor] = useState('');
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [totpRequired, setTotpRequired] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [enrollment, setEnrollment] = useState<{ token: string; qrCodeUrl: string; manualKey: string } | null>(null);
  const [enrollCode, setEnrollCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [pendingToken, setPendingToken] = useState('');
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState('');
  const [statusFailed, setStatusFailed] = useState(false);
  const [statusNonce, setStatusNonce] = useState(0);
  const [honeypot, setHoneypot] = useState('');
  const navigate = useNavigate();
  const { lang } = useLanguage();
  const en = lang === 'en';
  const [searchParams] = useSearchParams();
  const isExpired = searchParams.get('expired') === '1';

  useEffect(() => {
    let alive = true;
    const checkBootstrap = async () => {
      try {
        const res = await fetch('/api/admin/bootstrap-status', { signal: AbortSignal.timeout(10_000) });
        const data = await res.json().catch(() => null);
        if (!alive) return;
        if (res.ok && data && data.success === true) {
          // Hanya boolean true persis: string "false" dari payload rusak
          // tidak boleh membuka mode setup admin pertama / mewajibkan 2FA.
          setNeedsBootstrap(data.needsBootstrap === true);
          setTotpRequired(data.totpEnabled === true);
          setStatusFailed(false);
        } else {
          setStatusFailed(true);
        }
      } catch {
        // Status tidak terbukti: tampilkan peringatan + Coba Lagi, jangan
        // diam-diam mengklaim 2FA opsional.
        if (alive) setStatusFailed(true);
      }
    };
    checkBootstrap();
    return () => { alive = false; };
  }, [statusNonce]);

  const serverText = (v: unknown): string => (typeof v === 'string' && v.trim() ? v : '');
  const validToken = (v: unknown): string => (typeof v === 'string' && v.trim() ? v.trim() : '');
  const storeToken = (token: string) => {
    try {
      localStorage.removeItem('adminToken');
      localStorage.setItem('admin_token', token);
    } catch {
      // Mode privat/storage diblokir: sesi cookie server tetap jalan,
      // jangan gagalkan login yang sudah berhasil.
    }
  };

  const criteria = {
    length: password.length > 0 && password.length >= 8,
    uppercase: /[A-Z]/.test(password),
    number: /\d/.test(password),
    special: /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password),
  };

  const isPasswordValid = Object.values(criteria).every(Boolean);

  // Fetch dengan timeout + satu kali ulangan otomatis bila koneksi putus
  // atau server sedang restart deploy (respons non-JSON / 503). Kode
  // Authenticator yang benar tidak boleh gagal hanya karena koneksi.
  const fetchJsonRetry = async (url: string, init: RequestInit): Promise<any> => {
    let lastErr: any = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 25000);
        const res = await fetch(url, { ...init, signal: ctrl.signal });
        clearTimeout(timer);
        const text = await res.text();
        let data: any = null;
        try { data = JSON.parse(text); } catch { data = null; }
        if (!data) throw new Error('non-json');
        if (res.status === 503 && data.retryable === true && attempt === 0) {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        return data;
      } catch (err) {
        lastErr = err;
        if (attempt === 0) await new Promise((r) => setTimeout(r, 1500));
      }
    }
    throw lastErr || new Error('network');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (needsBootstrap && !isPasswordValid) {
      setError('Kata sandi belum memenuhi semua kriteria keamanan');
      return;
    }
    setSubmitting(true);
    try {
      const endpoint = needsBootstrap ? '/api/admin/bootstrap' : '/api/admin/login';
      const submittedEmail = email.trim();
      const bodyPayload = needsBootstrap ? { email: submittedEmail, password, website: honeypot } : { email: submittedEmail, password, twoFactor: twoFactor.trim(), website: honeypot };

      const data = await fetchJsonRetry(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });

      if (data.success === true && data.needs2faEnrollment === true) {
        // Instalasi baru: wajib enrollment QR Authenticator dulu,
        // token dashboard belum diberikan server.
        const enrollToken = validToken(data.enrollmentToken);
        if (!enrollToken) {
          setError(en ? 'The server did not send an enrollment token. Try signing in again.' : 'Server tidak mengirim token enrollment. Coba masuk lagi.');
          return;
        }
        setEnrollment({
          token: enrollToken,
          qrCodeUrl: serverText(data.qrCodeUrl),
          manualKey: serverText(data.manualKey),
        });
        setEnrollCode('');
      } else if (data.success === true && validToken(data.token)) {
        storeToken(validToken(data.token));
        navigate('/admin/dashboard');
      } else {
        setError(serverText(data.error) || (en ? 'Email, password, or 2FA code does not match. Check them and try again.' : 'Email, password, atau kode 2FA tidak cocok. Periksa lagi lalu coba kembali.'));
      }
    } catch {
      setError('Koneksi ke server terputus (server mungkin sedang restart). Kode kamu tidak salah — tunggu beberapa detik lalu coba lagi dengan kode terbaru.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyEnrollment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enrollment) return;
    setError('');
    setSubmitting(true);
    try {
      const data = await fetchJsonRetry('/api/admin/bootstrap/2fa-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enrollmentToken: enrollment.token, code: enrollCode }),
      });
      if (data.success === true && validToken(data.token)) {
        const codes = Array.isArray(data.recoveryCodes)
          ? [...new Set(data.recoveryCodes.filter((c: unknown): c is string => typeof c === 'string' && Boolean(c.trim())))]
          : [];
        if (codes.length === 0) {
          storeToken(validToken(data.token));
          navigate('/admin/dashboard');
          return;
        }
        setPendingToken(validToken(data.token));
        setRecoveryCodes(codes);
        setEnrollment(null);
      } else {
        setError(serverText(data.error) || (en ? 'Invalid 2FA code.' : 'Kode 2FA tidak valid.'));
      }
    } catch {
      setError('Koneksi ke server terputus (server mungkin sedang restart). Kode kamu tidak salah — tunggu beberapa detik lalu coba lagi dengan kode terbaru.');
    } finally {
      setSubmitting(false);
    }
  };

  const enterDashboard = () => {
    if (!pendingToken) return;
    storeToken(pendingToken);
    navigate('/admin/dashboard');
  };

  const copyRecoveryCodes = async () => {
    setCopyError('');
    try {
      await navigator.clipboard.writeText(recoveryCodes.join('\n'));
      setCopied(true);
    } catch {
      // Clipboard ditolak/tidak tersedia: jangan klaim tersalin.
      setCopied(false);
      setCopyError(en ? 'Copy failed. Select the codes above and copy them manually before continuing.' : 'Salin gagal. Blok kode di atas lalu salin manual sebelum lanjut.');
    }
  };

  const canSubmit =
    !submitting &&
    (needsBootstrap ? isPasswordValid : Boolean(password)) &&
    Boolean(email.trim()) &&
    (needsBootstrap || !totpRequired || Boolean(twoFactor.trim()));

  return (
    <div className="min-h-screen bg-stone-950 flex flex-col justify-center py-8 sm:py-12 px-4 sm:px-6 lg:px-8 selection:bg-[#2563EB] selection:text-white font-sans">
      <div className="mx-auto w-full max-w-md flex items-center justify-between gap-3">
        <a href="/" className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-3 text-sm font-semibold text-stone-300 hover:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"><ArrowLeft className="w-4 h-4" />{en ? 'Back to site' : 'Kembali ke situs'}</a>
        <LanguageToggle className="shrink-0" />
      </div>
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="flex justify-center">
          <img src="/icon.svg" alt="Logo Portal Uang" className="w-16 h-[4.5rem] drop-shadow-[0_10px_18px_rgba(0,0,0,0.4)]" />
        </div>
        <h2 className="mt-6 text-center text-3xl font-extrabold text-stone-100 tracking-tight">
          {recoveryCodes.length > 0 ? (en ? 'Save Recovery Codes' : 'Simpan Kode Pemulihan') : enrollment ? (en ? 'Enable Authenticator 2FA' : 'Aktifkan Authenticator 2FA') : needsBootstrap ? (en ? 'First Admin Setup' : 'Setup Admin Pertama') : (en ? 'Admin Portal' : 'Portal Admin')}
        </h2>
        <p className="mt-2 text-center text-sm text-stone-400">
          {recoveryCodes.length > 0
            ? (en ? 'Recovery codes are shown only this once. Save them in a password manager before entering the dashboard.' : 'Kode pemulihan hanya tampil sekali ini. Simpan di password manager sebelum masuk dashboard.')
            : enrollment
              ? (en ? 'Required for a new installation: scan the QR code with an Authenticator app, then enter the 6-digit code.' : 'Langkah wajib instalasi baru: pindai QR code dengan aplikasi Authenticator, lalu masukkan kode 6 digit.')
              : needsBootstrap
                ? (en ? 'Create the first admin credentials, then complete the mandatory Authenticator 2FA QR enrollment before entering the dashboard.' : 'Buat kredensial admin perdana, lalu wajib enrollment QR code Authenticator 2FA sebelum masuk dashboard.')
                : (en ? 'Restricted access. Your IP address is logged.' : 'Akses terbatas. Alamat IP Anda dicatat.')}
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-stone-900 border border-stone-800 py-8 px-4 shadow sm:rounded-xl sm:px-10">
          {isExpired && !error && (
            <div className="mb-6 bg-amber-500/10 border border-amber-500/25 rounded-xl p-4 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <p className="text-xs text-amber-200 leading-relaxed">
                Sesi admin benar-benar berakhir (kedaluwarsa atau dicabut saat logout) — restart/deploy server tidak lagi mengakhiri sesi. Login kembali dengan email, password, dan kode Authenticator 6 digit.
              </p>
            </div>
          )}
          {statusFailed && !enrollment && recoveryCodes.length === 0 && (
            <div role="alert" className="mb-6 bg-amber-500/10 border border-amber-500/25 rounded-xl p-4 flex items-start gap-3">
              <AlertTriangle aria-hidden="true" className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-200 leading-relaxed">
                <p>{en ? 'Could not check the admin setup/2FA status. If 2FA is active, fill in the 2FA code anyway, or retry the check.' : 'Status setup admin/2FA belum bisa dicek. Bila 2FA aktif, tetap isi kode 2FA, atau coba cek lagi.'}</p>
                <button type="button" onClick={() => setStatusNonce((n) => n + 1)} className="mt-2 inline-flex min-h-[44px] items-center rounded-lg px-3 font-bold text-amber-100 underline focus:outline-none focus:ring-2 focus:ring-[#2563EB]">{en ? 'Retry check' : 'Coba cek lagi'}</button>
              </div>
            </div>
          )}
          {needsBootstrap && (
            <div className="mb-6 bg-amber-500/10 border border-amber-500/25 rounded-xl p-4 flex items-start gap-3">
              <Sparkles className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <p className="text-xs text-amber-200 leading-relaxed">
                Kredensial perdana ini otomatis terkunci setelah dibuat. Untuk produksi, disarankan menyetel{' '}
                <code className="text-amber-300">ADMIN_EMAIL</code> &{' '}
                <code className="text-amber-300">ADMIN_PASSWORD</code> melalui Environment Variables server.
              </p>
            </div>
          )}

          {recoveryCodes.length > 0 ? (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-2 font-mono text-sm text-stone-100">
                {recoveryCodes.map((c) => (
                  <span key={c} className="bg-stone-950 border border-stone-800 rounded-lg px-3 py-2 text-center">{c}</span>
                ))}
              </div>
              <p className="text-xs text-amber-200 leading-relaxed">
                {en ? 'Each code can be used only once if the Authenticator phone is lost. The server stores only a hash of these codes.' : 'Tiap kode hanya bisa dipakai satu kali bila HP Authenticator hilang. Server hanya menyimpan hash kode ini.'}
              </p>
              <button
                type="button"
                onClick={copyRecoveryCodes}
                className="w-full inline-flex justify-center items-center gap-2 py-3 px-4 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-100 text-sm font-bold"
              >
                {copied ? <Check aria-hidden="true" className="w-4 h-4" /> : <Copy aria-hidden="true" className="w-4 h-4" />} {copied ? (en ? 'Copied' : 'Tersalin') : (en ? 'Copy all codes' : 'Salin semua kode')}
              </button>
              {copyError && <p role="alert" className="text-xs text-rose-300 leading-relaxed">{copyError}</p>}
              <button
                type="button"
                onClick={enterDashboard}
                className="w-full inline-flex justify-center items-center gap-2 py-3 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-bold"
              >
                {en ? 'Saved, enter dashboard' : 'Sudah kusimpan, masuk dashboard'} <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          ) : enrollment ? (
            <form className="space-y-5" onSubmit={handleVerifyEnrollment}>
              <div className="w-56 h-56 mx-auto bg-white p-3 rounded-2xl flex items-center justify-center">
                {enrollment.qrCodeUrl
                  ? <img src={enrollment.qrCodeUrl} alt="QR code enrollment Authenticator 2FA" className="w-full h-full object-contain" />
                  : <span className="text-stone-500 text-sm">{en ? 'QR unavailable — use the manual key below' : 'QR tidak tersedia — pakai kunci manual di bawah'}</span>}
              </div>
              {enrollment.manualKey && (
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-stone-400">{en ? 'Manual key if the QR cannot be scanned' : 'Kunci manual bila QR tidak bisa dipindai'}</p>
                  <code className="mt-2 block break-all bg-stone-950 border border-stone-800 rounded-xl px-3 py-2 text-sm text-stone-100">{enrollment.manualKey}</code>
                </div>
              )}
              {error && (
                <div role="alert" className="bg-rose-500/10 border border-rose-500/20 rounded-lg p-4 flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
                  <p className="text-sm text-rose-400 font-medium">{error}</p>
                </div>
              )}
              <div>
                <label htmlFor="admin-enroll-code" className="block text-sm font-medium text-stone-300">{en ? '6-digit code from Authenticator' : 'Kode 6 digit dari Authenticator'}</label>
                <input
                  id="admin-enroll-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  disabled={submitting}
                  value={enrollCode}
                  onChange={(e) => setEnrollCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="123456"
                  className="mt-2 block w-full px-4 py-3 border border-stone-700 rounded-xl bg-stone-950 text-stone-100 text-center font-mono tracking-[0.3em] text-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                />
              </div>
              <button
                type="submit"
                disabled={enrollCode.length !== 6 || submitting}
                className="w-full flex justify-center items-center gap-2 py-3 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-bold disabled:opacity-50"
              >
                {submitting ? (en ? 'Verifying...' : 'Memverifikasi...') : (en ? 'Verify & Enable 2FA' : 'Verifikasi & Aktifkan 2FA')} <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          ) : (
          <form className="space-y-6" onSubmit={handleSubmit}>
              <input type="text" name="website" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} className="hidden" tabIndex={-1} autoComplete="off" aria-hidden="true" />
            <div>
              <label htmlFor="admin-email" className="block text-sm font-medium text-stone-300">{en ? 'Admin Email' : 'Email Admin'}</label>
              <div className="mt-2">
                <input
                  id="admin-email"
                  type="email"
                  required
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  disabled={submitting}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="appearance-none block w-full px-4 py-3 border border-stone-700 rounded-xl bg-stone-950 text-stone-100 placeholder-stone-500 focus:outline-none focus:ring-2 focus:ring-[#2563EB] focus:border-[#2563EB] text-base sm:text-sm transition-shadow"
                  placeholder="admin@portaluang.id"
                />
              </div>
            </div>

            {error && (
              <div role="alert" className="bg-rose-500/10 border border-rose-500/20 rounded-lg p-4 flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
                <p className="text-sm text-rose-400 font-medium">{error}</p>
              </div>
            )}

            <div>
              <label htmlFor="admin-password" className="block text-sm font-medium text-stone-300">{en ? 'Admin Password' : 'Kata Sandi Admin'}</label>
              <div className="mt-2 relative">
                <input
                  id="admin-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete={needsBootstrap ? 'new-password' : 'current-password'}
                  disabled={submitting}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="appearance-none block w-full px-4 py-3 pr-14 border border-stone-700 rounded-xl bg-stone-950 text-stone-100 placeholder-stone-500 focus:outline-none focus:ring-2 focus:ring-[#2563EB] focus:border-[#2563EB] text-base sm:text-sm transition-shadow"
                  placeholder={en ? 'Enter admin password' : 'Masukkan kata sandi admin'}
                />
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? (en ? 'Hide password' : 'Sembunyikan kata sandi') : (en ? 'Show password' : 'Tampilkan kata sandi')}
                  aria-pressed={showPassword}
                  title={showPassword ? (en ? 'Hide password' : 'Sembunyikan kata sandi') : (en ? 'Show password' : 'Tampilkan kata sandi')}
                  className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-11 w-11 items-center justify-center rounded-xl text-stone-400 hover:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB] transition-colors"
                >
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>

            {!needsBootstrap && (
              <div>
                <label htmlFor="admin-2fa" className="block text-sm font-medium text-stone-300">
                  {en ? '2FA Code' : 'Kode 2FA'} {totpRequired ? (en ? '(Required)' : '(Wajib)') : (en ? '(Optional if 2FA is not active yet)' : '(Opsional jika 2FA belum aktif)')}
                </label>
                <div className="mt-2 relative">
                  <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                    <Key className="h-5 w-5 text-stone-500" />
                  </div>
                  <input
                    id="admin-2fa"
                    type="text"
                    required={totpRequired}
                    autoComplete="one-time-code"
                    autoCapitalize="characters"
                    spellCheck={false}
                    disabled={submitting}
                    value={twoFactor}
                    onChange={(e) => setTwoFactor(e.target.value)}
                    className="appearance-none block w-full pl-11 pr-4 py-3 border border-stone-700 rounded-xl bg-stone-950 text-stone-100 placeholder-stone-500 focus:outline-none focus:ring-2 focus:ring-[#2563EB] focus:border-[#2563EB] text-base sm:text-sm transition-shadow"
                    placeholder={en ? '6-digit code or recovery code' : 'Kode 6 digit atau kode pemulihan'}
                  />
                </div>
              </div>
            )}

            {needsBootstrap && (
            <div className="bg-stone-950 border border-stone-800 rounded-xl p-4 mt-4">
              <h3 className="text-xs font-bold text-stone-300 mb-3 flex items-center gap-2">
                <ShieldCheck aria-hidden="true" className="w-4 h-4 text-[#2563EB]" />
                {en ? 'Password Security Criteria' : 'Kriteria Keamanan Password'}
              </h3>
              <div className="space-y-2 text-xs">
                <div className={`flex items-center gap-2 transition-colors ${criteria.length ? 'text-emerald-400' : 'text-stone-500'}`}>
                  {criteria.length ? <Check className="w-3 h-3 shrink-0" /> : <X className="w-3 h-3 shrink-0" />}
                  <span>{en ? 'At least 8 characters' : 'Minimal 8 karakter'}</span>
                </div>
                <div className={`flex items-center gap-2 transition-colors ${criteria.uppercase ? 'text-emerald-400' : 'text-stone-500'}`}>
                  {criteria.uppercase ? <Check className="w-3 h-3 shrink-0" /> : <X className="w-3 h-3 shrink-0" />}
                  <span>{en ? 'Uppercase letter (A-Z)' : 'Huruf kapital (A-Z)'}</span>
                </div>
                <div className={`flex items-center gap-2 transition-colors ${criteria.number ? 'text-emerald-400' : 'text-stone-500'}`}>
                  {criteria.number ? <Check className="w-3 h-3 shrink-0" /> : <X className="w-3 h-3 shrink-0" />}
                  <span>{en ? 'Contains a number (0-9)' : 'Mengandung angka (0-9)'}</span>
                </div>
                <div className={`flex items-center gap-2 transition-colors ${criteria.special ? 'text-emerald-400' : 'text-stone-500'}`}>
                  {criteria.special ? <Check className="w-3 h-3 shrink-0" /> : <X className="w-3 h-3 shrink-0" />}
                  <span>{en ? 'Special character (!@#$%^&*)' : 'Karakter spesial (!@#$%^&*)'}</span>
                </div>
              </div>
            </div>
            )}

            <button
              type="submit"
              disabled={!canSubmit}
              className={`w-full flex justify-center items-center gap-2 py-3 px-4 border border-transparent rounded-xl shadow-sm text-sm font-bold transition-all ${
                !canSubmit
                  ? 'bg-stone-800 text-stone-500 cursor-not-allowed'
                  : 'text-white bg-[#2563EB] hover:bg-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-stone-900 focus:ring-[#2563EB]'
              }`}
            >
              {submitting ? (en ? 'Signing in...' : 'Memproses...') : needsBootstrap ? (en ? 'Create Admin & Continue 2FA Enrollment' : 'Buat Admin & Lanjut Enrollment 2FA') : (en ? 'Sign In' : 'Masuk')} <ArrowRight className="w-4 h-4" />
            </button>
          </form>
          )}
        </div>
      </div>
    </div>
  );
};
