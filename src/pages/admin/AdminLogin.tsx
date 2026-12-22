import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Shield, Key, AlertTriangle, ArrowRight, Eye, EyeOff, ShieldCheck, Check, X, Sparkles, Copy } from 'lucide-react';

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
  const [honeypot, setHoneypot] = useState('');
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isExpired = searchParams.get('expired') === '1';

  useEffect(() => {
    const checkBootstrap = async () => {
      try {
        const res = await fetch('/api/admin/bootstrap-status', { signal: AbortSignal.timeout(10_000) });
        const data = await res.json();
        if (data.success) {
          setNeedsBootstrap(Boolean(data.needsBootstrap));
          setTotpRequired(Boolean(data.totpEnabled));
        }
      } catch {
        // Default to standard login if status check fails
      }
    };
    checkBootstrap();
  }, []);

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
        if (res.status === 503 && data.retryable && attempt === 0) {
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
    if (!isPasswordValid) {
      setError('Kata sandi belum memenuhi semua kriteria keamanan');
      return;
    }
    setSubmitting(true);
    try {
      const endpoint = needsBootstrap ? '/api/admin/bootstrap' : '/api/admin/login';
      const bodyPayload = needsBootstrap ? { email, password, website: honeypot } : { email, password, twoFactor, website: honeypot };

      const data = await fetchJsonRetry(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });

      if (data.success && data.needs2faEnrollment) {
        // Instalasi baru: wajib enrollment QR Authenticator dulu,
        // token dashboard belum diberikan server.
        setEnrollment({
          token: data.enrollmentToken || '',
          qrCodeUrl: data.qrCodeUrl || '',
          manualKey: data.manualKey || '',
        });
        setEnrollCode('');
      } else if (data.success && data.token) {
        localStorage.removeItem('adminToken'); localStorage.setItem('admin_token', data.token);
        navigate('/admin/dashboard');
      } else {
        setError(data.error || 'Email, password, atau kode 2FA tidak cocok. Periksa lagi lalu coba kembali.');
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
      if (data.success && data.token) {
        if (!Array.isArray(data.recoveryCodes) || data.recoveryCodes.length === 0) {
          localStorage.removeItem('adminToken'); localStorage.setItem('admin_token', data.token);
          navigate('/admin/dashboard');
          return;
        }
        setPendingToken(data.token);
        setRecoveryCodes(data.recoveryCodes);
        setEnrollment(null);
      } else {
        setError(data.error || 'Kode 2FA tidak valid.');
      }
    } catch {
      setError('Koneksi ke server terputus (server mungkin sedang restart). Kode kamu tidak salah — tunggu beberapa detik lalu coba lagi dengan kode terbaru.');
    } finally {
      setSubmitting(false);
    }
  };

  const enterDashboard = () => {
    if (!pendingToken) return;
    localStorage.removeItem('adminToken'); localStorage.setItem('admin_token', pendingToken);
    navigate('/admin/dashboard');
  };

  const canSubmit =
    !submitting &&
    isPasswordValid &&
    Boolean(email.trim()) &&
    (needsBootstrap || !totpRequired || Boolean(twoFactor.trim()));

  return (
    <div className="min-h-screen bg-stone-950 flex flex-col justify-center py-12 sm:px-6 lg:px-8 selection:bg-rose-500 selection:text-stone-950 font-sans">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="flex justify-center">
          <img src="/icon.svg" alt="Logo Portal Uang" className="w-16 h-16 rounded-2xl" />
        </div>
        <h2 className="mt-6 text-center text-3xl font-extrabold text-stone-100 tracking-tight">
          {recoveryCodes.length > 0 ? 'Simpan Kode Pemulihan' : enrollment ? 'Aktifkan Authenticator 2FA' : needsBootstrap ? 'Setup Admin Pertama' : 'Admin Portal'}
        </h2>
        <p className="mt-2 text-center text-sm text-stone-400">
          {recoveryCodes.length > 0
            ? 'Kode pemulihan hanya tampil sekali ini. Simpan di password manager sebelum masuk dashboard.'
            : enrollment
              ? 'Langkah wajib instalasi baru: pindai QR code dengan aplikasi Authenticator, lalu masukkan kode 6 digit.'
              : needsBootstrap
                ? 'Buat kredensial admin perdana, lalu wajib enrollment QR code Authenticator 2FA sebelum masuk dashboard.'
                : 'Restricted Access. IP Address Logged.'}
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
                Tiap kode hanya bisa dipakai satu kali bila HP Authenticator hilang. Server hanya menyimpan hash kode ini.
              </p>
              <button
                type="button"
                onClick={() => { navigator.clipboard.writeText(recoveryCodes.join('\n')); setCopied(true); }}
                className="w-full inline-flex justify-center items-center gap-2 py-3 px-4 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-100 text-sm font-bold"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} Salin semua kode
              </button>
              <button
                type="button"
                onClick={enterDashboard}
                className="w-full inline-flex justify-center items-center gap-2 py-3 px-4 rounded-xl bg-rose-500 hover:bg-rose-400 text-stone-950 text-sm font-bold"
              >
                Sudah kusimpan, masuk dashboard <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          ) : enrollment ? (
            <form className="space-y-5" onSubmit={handleVerifyEnrollment}>
              <div className="w-56 h-56 mx-auto bg-white p-3 rounded-2xl flex items-center justify-center">
                {enrollment.qrCodeUrl
                  ? <img src={enrollment.qrCodeUrl} alt="QR code enrollment Authenticator 2FA" className="w-full h-full object-contain" />
                  : <span className="text-stone-500 text-sm">Memuat QR...</span>}
              </div>
              {enrollment.manualKey && (
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-stone-400">Kunci manual bila QR tidak bisa dipindai</p>
                  <code className="mt-2 block break-all bg-stone-950 border border-stone-800 rounded-xl px-3 py-2 text-sm text-stone-100">{enrollment.manualKey}</code>
                </div>
              )}
              {error && (
                <div className="bg-rose-500/10 border border-rose-500/20 rounded-lg p-4 flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
                  <p className="text-sm text-rose-400 font-medium">{error}</p>
                </div>
              )}
              <div>
                <label className="block text-sm font-medium text-stone-300">Kode 6 digit dari Authenticator</label>
                <input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={enrollCode}
                  onChange={(e) => setEnrollCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="123456"
                  className="mt-2 block w-full px-4 py-3 border border-stone-700 rounded-xl bg-stone-950 text-stone-100 text-center font-mono tracking-[0.3em] text-lg focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>
              <button
                type="submit"
                disabled={enrollCode.length !== 6 || submitting}
                className="w-full flex justify-center items-center gap-2 py-3 px-4 rounded-xl bg-rose-500 hover:bg-rose-400 text-stone-950 text-sm font-bold disabled:opacity-50"
              >
                {submitting ? 'Memverifikasi...' : 'Verifikasi & Aktifkan 2FA'} <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          ) : (
          <form className="space-y-6" onSubmit={handleSubmit}>
              <input type="text" name="website" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} className="hidden" tabIndex={-1} autoComplete="off" aria-hidden="true" />
            <div>
              <label className="block text-sm font-medium text-stone-300">Admin Email</label>
              <div className="mt-2">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="appearance-none block w-full px-4 py-3 border border-stone-700 rounded-xl bg-stone-950 text-stone-100 placeholder-stone-500 focus:outline-none focus:ring-2 focus:ring-rose-500 focus:border-rose-500 sm:text-sm transition-shadow"
                  placeholder="admin@portaluang.id"
                />
              </div>
            </div>

            {error && (
              <div className="bg-rose-500/10 border border-rose-500/20 rounded-lg p-4 flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
                <p className="text-sm text-rose-400 font-medium">{error}</p>
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-stone-300">Admin Password</label>
              <div className="mt-2 relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="appearance-none block w-full px-4 py-3 pr-11 border border-stone-700 rounded-xl bg-stone-950 text-stone-100 placeholder-stone-500 focus:outline-none focus:ring-2 focus:ring-rose-500 focus:border-rose-500 sm:text-sm transition-shadow"
                  placeholder="Enter admin password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-500 hover:text-stone-300 p-1 transition-colors"
                >
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>

            {!needsBootstrap && (
              <div>
                <label className="block text-sm font-medium text-stone-300">
                  2FA Code {totpRequired ? '(Wajib)' : '(Opsional jika 2FA belum aktif)'}
                </label>
                <div className="mt-2 relative">
                  <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                    <Key className="h-5 w-5 text-stone-500" />
                  </div>
                  <input
                    type="text"
                    required={totpRequired}
                    value={twoFactor}
                    onChange={(e) => setTwoFactor(e.target.value)}
                    className="appearance-none block w-full pl-11 pr-4 py-3 border border-stone-700 rounded-xl bg-stone-950 text-stone-100 placeholder-stone-500 focus:outline-none focus:ring-2 focus:ring-rose-500 focus:border-rose-500 sm:text-sm transition-shadow"
                    placeholder="Kode 6 digit atau kode pemulihan"
                  />
                </div>
              </div>
            )}

            <div className="bg-stone-950 border border-stone-800 rounded-xl p-4 mt-4">
              <h3 className="text-xs font-bold text-stone-300 mb-3 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-rose-500" />
                Kriteria Keamanan Password
              </h3>
              <div className="space-y-2 text-xs">
                <div className={`flex items-center gap-2 transition-colors ${criteria.length ? 'text-emerald-400' : 'text-stone-500'}`}>
                  {criteria.length ? <Check className="w-3 h-3 shrink-0" /> : <X className="w-3 h-3 shrink-0" />}
                  <span>Minimal 8 karakter</span>
                </div>
                <div className={`flex items-center gap-2 transition-colors ${criteria.uppercase ? 'text-emerald-400' : 'text-stone-500'}`}>
                  {criteria.uppercase ? <Check className="w-3 h-3 shrink-0" /> : <X className="w-3 h-3 shrink-0" />}
                  <span>Huruf kapital (A-Z)</span>
                </div>
                <div className={`flex items-center gap-2 transition-colors ${criteria.number ? 'text-emerald-400' : 'text-stone-500'}`}>
                  {criteria.number ? <Check className="w-3 h-3 shrink-0" /> : <X className="w-3 h-3 shrink-0" />}
                  <span>Mengandung angka (0-9)</span>
                </div>
                <div className={`flex items-center gap-2 transition-colors ${criteria.special ? 'text-emerald-400' : 'text-stone-500'}`}>
                  {criteria.special ? <Check className="w-3 h-3 shrink-0" /> : <X className="w-3 h-3 shrink-0" />}
                  <span>Karakter spesial (!@#$%^&*)</span>
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={!canSubmit}
              className={`w-full flex justify-center items-center gap-2 py-3 px-4 border border-transparent rounded-xl shadow-sm text-sm font-bold transition-all ${
                !canSubmit
                  ? 'bg-stone-800 text-stone-500 cursor-not-allowed'
                  : 'text-stone-950 bg-rose-500 hover:bg-rose-400 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-rose-500'
              }`}
            >
              {needsBootstrap ? 'Buat Admin & Lanjut Enrollment 2FA' : 'Authenticate'} <ArrowRight className="w-4 h-4" />
            </button>
          </form>
          )}
        </div>
      </div>
    </div>
  );
};
