import React, { useState, useEffect } from 'react';
import {
  Mail,
  Briefcase,
  Star,
  Clock,
  CreditCard,
  Shield,
  Key,
  LogOut,
  Sparkles,
  X,
  Check,
  AlertCircle,
  Calendar,
  Zap,
  ArrowUpRight,
  ShieldCheck,
  CheckCircle2,
  Download,
  Gift,
  Pencil,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { PaymentStatusBadge } from './PaymentStatusBadge';
import { clearUserAuthSession, userAuthHeaders } from '../utils/auth';
import {
  getUserProfile,
  getUserSubscription,
  getRemainingTimeDisplay,
  RENEWAL_PLANS,
  SubscriptionPlanId,
  getPaymentHistory,
  syncUserSubscriptionFromServer,
  UserProfile,
  UserSubscription,
  PaymentRecord,
} from '../utils/subscription';

interface ProfileViewProps {
  showToast: (msg: string) => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({ showToast }) => {
  const [profile, setProfile] = useState<UserProfile>(getUserProfile());
  const [subscription, setSubscription] = useState<UserSubscription>(getUserSubscription());

  const [activeModal, setActiveModal] = useState<'password' | 'add_pin' | 'change_pin' | 'upgrade' | 'invoice_pin' | 'edit_profile' | null>(null);
  const [selectedUpgradePlan, setSelectedUpgradePlan] = useState<SubscriptionPlanId>('annual');

  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [editName, setEditName] = useState('');
  const [editCity, setEditCity] = useState('');
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState('');

  const [newPin, setNewPin] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [invoicePin, setInvoicePin] = useState('');
  const [pendingInvoiceId, setPendingInvoiceId] = useState<string | null>(null);
  const [pinError, setPinError] = useState('');
  const [hasPin, setHasPin] = useState(false);
  const [emailVerified, setEmailVerified] = useState<boolean | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyCooldown, setVerifyCooldown] = useState(0);

  const navigate = useNavigate();

  const [reviewRating, setReviewRating] = useState(5);
  const [reviewText, setReviewText] = useState('');
  const [reviewSending, setReviewSending] = useState(false);
  const [remainingInfo, setRemainingInfo] = useState(() => getRemainingTimeDisplay(subscription.expiresAt));
  const [paymentHistory, setPaymentHistory] = useState<PaymentRecord[]>(() => getPaymentHistory());

  useEffect(() => {
    const refreshLocal = () => {
      const p = getUserProfile();
      const s = getUserSubscription();
      setProfile(p);
      setSubscription(s);
      setPaymentHistory(getPaymentHistory());
      setRemainingInfo(getRemainingTimeDisplay(s.expiresAt));
    };

    refreshLocal();
    const pinEmail = (getUserProfile().email || '').toLowerCase();
    if (pinEmail) {
      fetch(`/api/user/invoice-pin/status?email=${encodeURIComponent(pinEmail)}`, { headers: userAuthHeaders() })
        .then((r) => r.json())
        .then((d) => { if (d?.success) setHasPin(Boolean(d.hasPin)); })
        .catch(() => {});
    }
    if (pinEmail) {
      fetch(`/api/auth/me?email=${encodeURIComponent(pinEmail)}`, { headers: userAuthHeaders() })
        .then((r) => r.json())
        .then((d) => { if (d?.success && d.user) setEmailVerified(Boolean(d.user.emailVerified)); })
        .catch(() => {});
    }
    syncUserSubscriptionFromServer().then((synced) => {
      if (synced) refreshLocal();
    });

    const interval = setInterval(() => {
      const currentSub = getUserSubscription();
      setRemainingInfo(getRemainingTimeDisplay(currentSub.expiresAt));
      setPaymentHistory(getPaymentHistory());
    }, 30000);

    return () => clearInterval(interval);
  }, []);


  useEffect(() => {
    if (verifyCooldown <= 0) return;
    const t = setTimeout(() => setVerifyCooldown((v) => v - 1), 1000);
    return () => clearTimeout(t);
  }, [verifyCooldown]);

  const handleResendVerifyEmail = async () => {
    if (verifyBusy || verifyCooldown > 0) return;
    setVerifyBusy(true);
    try {
      const res = await fetch('/api/auth/send-verify-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...userAuthHeaders() },
        body: JSON.stringify({ email: profile.email }),
      });
      const data = await res.json().catch(() => null);
      if (data?.alreadyVerified) { setEmailVerified(true); showToast('Email kamu sudah terverifikasi'); return; }
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Tautan verifikasi belum bisa dikirim. Coba lagi sebentar.');
      setVerifyCooldown(60);
      showToast('Tautan verifikasi dikirim. Cek kotak masuk dan folder Spam.');
    } catch (err: any) {
      showToast(err?.message || 'Tautan verifikasi belum bisa dikirim.');
    } finally {
      setVerifyBusy(false);
    }
  };

  const saveLocalProfile = (name: string, city: string) => {
    try {
      const raw = localStorage.getItem('auraledger_user_profile');
      const current = raw ? JSON.parse(raw) : { ...profile };
      localStorage.setItem('auraledger_user_profile', JSON.stringify({ ...current, name, city, email: profile.email }));
    } catch { /* abaikan */ }
    setProfile((prev) => ({ ...prev, name, city }));
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = editName.trim();
    const city = editCity.trim();
    if (name.length < 2) { setProfileError('Nama minimal 2 karakter.'); return; }
    setProfileBusy(true);
    setProfileError('');
    try {
      const res = await fetch('/api/auth/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...userAuthHeaders() },
        body: JSON.stringify({ email: profile.email, name, city }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Profil belum bisa disimpan ke server. Coba lagi sebentar.');
      }
      saveLocalProfile(data.user?.name || name, data.user?.city ?? city);
      setActiveModal(null);
      showToast('Nama profil berhasil diubah');
    } catch (err: any) {
      setProfileError(err?.message || 'Profil belum bisa disimpan. Coba lagi sebentar.');
    } finally {
      setProfileBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!oldPassword || !newPassword) { setPasswordError('Kata sandi lama dan baru wajib diisi.'); return; }
    if (newPassword.length < 8 || newPassword.length > 64 || !/[a-z]/.test(newPassword) || !/[A-Z]/.test(newPassword) || !/\d/.test(newPassword) || !/[^A-Za-z0-9]/.test(newPassword)) {
      setPasswordError('Kata sandi baru minimal 8 karakter dengan huruf besar, huruf kecil, angka, dan karakter spesial.');
      return;
    }
    if (newPassword !== confirmPassword) { setPasswordError('Konfirmasi kata sandi baru tidak sama.'); return; }
    if (newPassword === oldPassword) { setPasswordError('Kata sandi baru harus berbeda dari kata sandi lama.'); return; }
    setPasswordBusy(true);
    setPasswordError('');
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...userAuthHeaders() },
        body: JSON.stringify({ email: profile.email, currentPassword: oldPassword, newPassword }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Kata sandi belum bisa diganti. Coba lagi sebentar.');
      }
      if (data.token) {
        try { localStorage.setItem('auraledger_auth_token', data.token); } catch { /* abaikan */ }
      }
      setOldPassword(''); setNewPassword(''); setConfirmPassword('');
      setActiveModal(null);
      showToast('Kata sandi berhasil diganti. Sesi perangkat lain sudah dicabut.');
    } catch (err: any) {
      setPasswordError(err?.message || 'Kata sandi belum bisa diganti. Coba lagi sebentar.');
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleDownloadInvoicePdf = async (invoiceId: string, pinOverride?: string) => {
    if (!hasPin && !pinOverride) {
      showToast('Buat PIN invoice 6 digit dulu, file invoice hanya terbuka dengan PIN kamu.');
      setPendingInvoiceId(invoiceId);
      setActiveModal('add_pin');
      return;
    }
    const pin = pinOverride ?? invoicePin;
    if (!/^\d{6}$/.test(pin)) {
      setPendingInvoiceId(invoiceId);
      setPinError('');
      setActiveModal('invoice_pin');
      return;
    }
    try {
      const email = (profile.email || '').toLowerCase();
      const res = await fetch(`/api/user/invoice-pdf/${encodeURIComponent(invoiceId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...userAuthHeaders() },
        body: JSON.stringify({ email, pin }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data?.code === 'INVOICE_PIN_NOT_SET') {
          setHasPin(false);
          setPendingInvoiceId(invoiceId);
          setActiveModal('add_pin');
          return;
        }
        setPinError(data?.error || 'PDF tagihan belum tersedia di server untuk transaksi ini.');
        setPendingInvoiceId(invoiceId);
        setActiveModal('invoice_pin');
        return;
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Invoice_Portal_Uang_${invoiceId}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      setInvoicePin('');
      setPendingInvoiceId(null);
      setActiveModal(null);
      showToast(`Invoice Portal Uang ${invoiceId}.pdf berhasil diunduh. Buka file dengan PIN kamu.`);
    } catch {
      showToast('Gagal mengunduh file tagihan PDF.');
    }
  };

  const handleSavePin = async () => {
    if (!/^\d{6}$/.test(newPin)) {
      setPinError('PIN harus 6 digit angka.');
      return;
    }
    if (/^(\d)\1{5}$/.test(newPin) || newPin === '123456' || newPin === '654321') {
      setPinError('PIN terlalu mudah ditebak, pilih kombinasi lain.');
      return;
    }
    if (hasPin && newPin === currentPin) {
      setPinError('PIN baru harus berbeda dari PIN saat ini.');
      return;
    }
    if (hasPin && !/^\d{6}$/.test(currentPin)) {
      setPinError('Masukkan PIN saat ini 6 digit.');
      return;
    }
    try {
      const res = await fetch('/api/user/invoice-pin/set', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...userAuthHeaders() },
        body: JSON.stringify({ email: (profile.email || '').toLowerCase(), pin: newPin, currentPin }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setPinError(data?.error || 'Gagal menyimpan PIN invoice.');
        return;
      }
      setHasPin(true);
      setCurrentPin('');
      const savedPin = newPin;
      setNewPin('');
      showToast('PIN invoice berhasil disimpan. File invoice hanya terbuka dengan PIN ini.');
      if (pendingInvoiceId) {
        setInvoicePin(savedPin);
        await handleDownloadInvoicePdf(pendingInvoiceId, savedPin);
      } else {
        setActiveModal(null);
      }
    } catch {
      setPinError('Gagal menyimpan PIN invoice.');
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto animate-fadeIn">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900 tracking-tight">Profil & Langganan</h2>
          <p className="text-slate-500 text-sm mt-0.5">Kelola data keanggotaan, masa aktif paket, dan keamanan akun kamu.</p>
        </div>
        <button
          type="button"
          onClick={() => setActiveModal('upgrade')}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl shadow-md shadow-blue-600/20 text-xs sm:text-sm transition-all whitespace-nowrap shrink-0"
        >
          <Zap className="w-4 h-4" />
          <span>Perpanjang Paket</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: User Avatar & Info */}
        <div className="lg:col-span-1 space-y-5">
          <div className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)] flex flex-col items-center text-center">
            <div className="w-20 h-20 rounded-full bg-gradient-to-br from-[#2563EB] to-[#1E3A8A] flex items-center justify-center shadow-lg shadow-blue-600/20 ring-4 ring-blue-50 mb-3">
              <span className="text-3xl font-black text-white">{profile.name.charAt(0).toUpperCase()}</span>
            </div>
            <h3 className="text-lg font-bold text-slate-900">{profile.name}</h3>
            <p className="text-slate-500 text-xs flex items-center gap-1.5 justify-center mt-1 break-all">
              <Mail className="w-3.5 h-3.5 shrink-0" /> {profile.email}
            </p>
            {emailVerified === true && (
              <span className="mt-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold">
                <CheckCircle2 className="w-3.5 h-3.5" /> Email terverifikasi
              </span>
            )}
            {emailVerified === false && (
              <div className="mt-2 flex flex-col items-center gap-1">
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold">
                  <AlertCircle className="w-3.5 h-3.5" /> Email belum terverifikasi
                </span>
                <button type="button" disabled={verifyBusy || verifyCooldown > 0} onClick={handleResendVerifyEmail}
                  className="min-h-[44px] px-3 text-xs font-bold text-[#2563EB] hover:text-[#1D4ED8] disabled:text-slate-400">
                  {verifyBusy ? 'Mengirim...' : verifyCooldown > 0 ? `Kirim ulang tautan (${verifyCooldown}s)` : 'Kirim tautan verifikasi'}
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => { setEditName(profile.name || ''); setEditCity(profile.city || ''); setProfileError(''); setActiveModal('edit_profile'); }}
              className="mt-3 inline-flex min-h-[44px] items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-100 hover:bg-blue-50 hover:text-[#2563EB] text-slate-700 text-xs font-bold transition-colors"
            >
              <Pencil className="w-3.5 h-3.5" /> Ubah Nama
            </button>

            <div className="mt-4 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 border border-blue-200 text-[#2563EB] text-xs font-bold uppercase tracking-wider">
              <Star className="w-3.5 h-3.5" />
              <span>{subscription.planName}</span>
            </div>
          </div>

          {/* Review Pengguna */}
          <div className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)] space-y-3">
            <h4 className="font-bold text-slate-900 text-sm">Beri Ulasan Portal Uang</h4>
            <p className="text-xs text-slate-500">Ulasan tampil di halaman depan setelah moderasi admin.</p>
            <div role="group" aria-label="Nilai ulasan dalam bintang" className="flex gap-1">{[1,2,3,4,5].map((n) => (
              <button key={n} type="button" aria-label={`${n} bintang`} aria-pressed={n === reviewRating} onClick={() => setReviewRating(n)} className="min-w-[44px] min-h-[44px] flex items-center justify-center">
                <Star className={`w-6 h-6 ${n <= reviewRating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`} />
              </button>))}</div>
            <textarea aria-label="Isi ulasan Portal Uang" value={reviewText} onChange={(e) => setReviewText(e.target.value)} maxLength={500} rows={4}
              placeholder="Ceritakan pengalamanmu memakai Portal Uang (minimal 10 karakter)"
              className="w-full p-3 rounded-xl border border-slate-200 text-base focus:outline-none focus:border-[#2563EB]" />
            <button type="button" disabled={reviewSending || reviewText.trim().length < 10}
              onClick={async () => { setReviewSending(true); try {
                const res = await fetch('/api/reviews', { method: 'POST', headers: { 'Content-Type': 'application/json', ...userAuthHeaders() }, body: JSON.stringify({ email: profile.email, rating: reviewRating, text: reviewText.trim() }) });
                const data = await res.json(); showToast(data.success ? 'Ulasan terkirim dan menunggu peninjauan admin' : (data.error || 'Gagal mengirim ulasan'));
                if (data.success) setReviewText('');
              } catch { showToast('Gagal mengirim ulasan'); } finally { setReviewSending(false); } }}
              className="w-full min-h-[44px] rounded-xl bg-[#2563EB] disabled:opacity-50 text-white text-sm font-bold">
              {reviewSending ? 'Mengirim...' : 'Kirim Review'}
            </button>
          </div>

          {/* Personal Info */}
          <div className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)] space-y-4">
            <h4 className="font-bold text-slate-900 border-b border-slate-100 pb-3 text-sm">Informasi Akun</h4>

            <div className="space-y-3">
              <div>
                <p className="text-xs font-medium text-slate-500 flex items-center gap-1.5 mb-1">
                  <Briefcase className="w-3.5 h-3.5" /> Status Akun
                </p>
                <div className="text-xs font-semibold text-slate-800 bg-slate-50 px-3.5 py-2.5 rounded-xl border border-slate-200/70 flex items-center justify-between">
                  <span>{subscription.status === 'active' ? 'Aktif' : 'Kadaluarsa'}</span>
                  <span className={`w-2 h-2 rounded-full ${subscription.status === 'active' ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-slate-500 flex items-center gap-1.5 mb-1">
                  <Clock className="w-3.5 h-3.5" /> Terdaftar Sejak
                </p>
                <div className="text-xs font-semibold text-slate-800 bg-slate-50 px-3.5 py-2.5 rounded-xl border border-slate-200/70">
                  {new Intl.DateTimeFormat('id-ID', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                  }).format(new Date(profile.createdAt))}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                showToast('Berhasil Keluar');
                clearUserAuthSession();
                window.location.href = '/';
              }}
              className="w-full mt-2 flex items-center justify-center gap-2 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-bold border border-rose-200 transition-colors"
            >
              <LogOut className="w-4 h-4" /> Keluar dari Akun
            </button>
          </div>
        </div>

        {/* Right Column: Subscription Detail, Invoices & Security */}
        <div className="lg:col-span-2 space-y-6">
          {/* Active Subscription Card */}
          <div className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-5">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-[#2563EB]">
                  Paket Langganan Aktif
                </span>
                <h3 className="text-2xl font-extrabold text-slate-900 mt-0.5">{subscription.planName}</h3>
                <p className="text-xs text-slate-500 mt-1">
                  {subscription.price === 0
                    ? 'Uji coba akses penuh seluruh fitur'
                    : `Biaya berlangganan Rp ${subscription.price.toLocaleString('id-ID')}`}
                </p>
              </div>

              <div className="sm:text-right">
                <div className="text-xs text-slate-500 font-medium">Sisa Waktu Aktif</div>
                <div
                  className={`text-lg font-extrabold tabular-nums ${
                    remainingInfo.isUrgent ? 'text-amber-600' : 'text-emerald-600'
                  }`}
                >
                  {remainingInfo.text}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200/70 mb-5">
              <div>
                <div className="text-[11px] text-slate-500 font-bold uppercase">Durasi Paket</div>
                <div className="text-sm font-bold text-slate-900 mt-0.5 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#2563EB]" />
                  {subscription.durationHours ? `${subscription.durationHours} Jam` : `${subscription.durationDays} Hari`}
                </div>
              </div>

              <div>
                <div className="text-[11px] text-slate-500 font-bold uppercase">Mulai Aktif</div>
                <div className="text-xs font-semibold text-slate-700 mt-0.5">
                  {new Intl.DateTimeFormat('id-ID', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  }).format(new Date(subscription.startDate))}
                </div>
              </div>

              <div>
                <div className="text-[11px] text-slate-500 font-bold uppercase">Berakhir Pada</div>
                <div className="text-xs font-semibold text-[#2563EB] mt-0.5">
                  {remainingInfo.formattedExpiry}
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1">
              <div className="text-xs text-slate-600 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Seluruh fitur Portal Uang aktif dan siap digunakan</span>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal('upgrade')}
                className="w-full sm:w-auto px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <span>Lihat Pilihan Paket</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Payment / Invoice History */}
          <div className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4 border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-[#2563EB]" />
                <span>Riwayat Pembayaran & Invois</span>
              </h3>
              {paymentHistory[0]?.invoiceId && (
                <button
                  type="button"
                  onClick={() => handleDownloadInvoicePdf(paymentHistory[0].invoiceId)}
                  className="min-h-[44px] px-3 rounded-xl bg-blue-50 text-xs text-[#1D4ED8] font-bold inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh Invois Terbaru</span>
                </button>
              )}
            </div>

            {paymentHistory.length === 0 && (
              <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3 py-3">Belum ada riwayat pembayaran atau invois.</p>
            )}
            {/* Kartu invois mobile: tanpa geser tabel */}
            <div className="space-y-3 sm:hidden">
              {paymentHistory.map((payment, i) => {
                const isComp = Boolean(payment.isCompensation || payment.status === 'compensation' || String(payment.invoiceId || '').startsWith('INV-COMP'));
                return (
                  <div key={payment.invoiceId || i} className="border border-slate-200 rounded-2xl p-4 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 text-sm break-words">{payment.planName}</div>
                        <div className="font-mono text-[11px] text-slate-500 break-all">{payment.invoiceId || payment.id}</div>
                        <div className="text-[11px] text-slate-500">{payment.date}</div>
                      </div>
                      <PaymentStatusBadge status={isComp ? 'compensation' : payment.status} className="uppercase shrink-0" />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-bold tabular-nums text-slate-900">{isComp ? 'Rp 0 (Kompensasi)' : payment.amount === 0 ? 'Rp 0 (Uji Coba)' : `Rp ${payment.amount.toLocaleString('id-ID')}`}</span>
                      <button type="button" onClick={() => handleDownloadInvoicePdf(payment.invoiceId || payment.id)}
                        className="min-h-[44px] px-4 rounded-xl bg-blue-50 text-[#1D4ED8] text-xs font-bold inline-flex items-center gap-1.5" title="Unduh PDF Tagihan">
                        <Download className="w-4 h-4" /> Unduh PDF
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="overflow-x-auto hidden sm:block">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-blue-50 text-[#1E3A8A] text-[13px] uppercase tracking-wide border-b-2 border-blue-200">
                    <th className="py-2.5 px-3 font-bold">No. Invois</th>
                    <th className="py-2.5 px-3 font-bold">Tanggal</th>
                    <th className="py-2.5 px-3 font-bold">Paket</th>
                    <th className="py-3 px-3 font-bold text-right bg-blue-100">Jumlah</th>
                    <th className="py-3 px-3 font-bold text-center bg-emerald-50 text-emerald-700">Status</th>
                    <th className="py-2.5 px-3 font-bold text-right">PDF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paymentHistory.map((payment, i) => {
                    const isComp = Boolean(
                      payment.isCompensation ||
                        payment.status === 'compensation' ||
                        String(payment.invoiceId || '').startsWith('INV-COMP')
                    );
                    return (
                      <tr key={payment.invoiceId || i} className="text-slate-700 hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-3 font-mono text-xs text-slate-700 break-all">{payment.invoiceId || payment.id}</td>
                        <td className="py-3 px-3 whitespace-nowrap text-slate-500">{payment.date}</td>
                        <td className="py-3 px-3">
                          <div className={`font-semibold flex items-center gap-1.5 ${isComp ? 'text-emerald-600' : 'text-slate-900'}`}>
                            {isComp && <Gift className="w-3.5 h-3.5 shrink-0" />}
                            <span>{payment.planName}</span>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums">
                          {isComp
                            ? 'Rp 0 (Kompensasi)'
                            : payment.amount === 0
                            ? 'Rp 0 (Uji Coba)'
                            : `Rp ${payment.amount.toLocaleString('id-ID')}`}
                        </td>
                        <td className="py-3 px-3 text-center">
                          <PaymentStatusBadge
                            status={isComp ? 'compensation' : payment.status}
                            className="uppercase"
                          />
                        </td>
                        <td className="py-3 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleDownloadInvoicePdf(payment.invoiceId || payment.id)}
                            className="inline-flex min-h-[44px] items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-blue-50 text-[#1D4ED8] text-[11px] font-bold transition-colors"
                            title="Unduh PDF Tagihan"
                          >
                            <Download className="w-3 h-3" />
                            <span>PDF</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Security Settings */}
          <div className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2 mb-4 border-b border-slate-100 pb-3">
              <Shield className="w-4 h-4 text-[#2563EB]" />
              <span>Keamanan Akun</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-slate-50 border border-slate-200/70 rounded-2xl p-4">
                <div className="flex items-start gap-3">
                  <div className="p-2.5 rounded-xl bg-white border border-slate-200 text-[#2563EB]">
                    <Key className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="font-bold text-slate-900 text-xs mb-1">Kata Sandi</h4>
                    <p className="text-[11px] text-slate-500 mb-3">Minimal 8 karakter: huruf besar, huruf kecil, angka, dan karakter spesial.</p>
                    <button
                      type="button"
                      onClick={() => setActiveModal('password')}
                      className="text-xs font-bold text-white bg-[#2563EB] hover:bg-[#1D4ED8] px-3.5 py-2 rounded-xl transition-colors"
                    >
                      Ubah Sandi
                    </button>
                  </div>
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200/70 rounded-2xl p-4">
                <div className="flex items-start gap-3">
                  <div className="p-2.5 rounded-xl bg-white border border-slate-200 text-[#2563EB]">
                    <ShieldCheck className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="font-bold text-slate-900 text-xs mb-1">PIN Invoice</h4>
                    <p className="text-[11px] text-slate-500 mb-3">PIN 6 digit untuk membuka file PDF invoice Portal Uang. Buat PIN dulu sebelum unduh invoice.</p>
                    <button
                      type="button"
                      onClick={() => setActiveModal(hasPin ? 'change_pin' : 'add_pin')}
                      className="text-xs font-bold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 px-3.5 py-2 rounded-xl transition-colors"
                    >
                      {hasPin ? 'Ubah PIN' : 'Tambah PIN'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* UPGRADE / RENEW MODAL */}
      {activeModal === 'upgrade' && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fadeIn">
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-3xl overflow-hidden shadow-2xl relative max-h-[90vh] flex flex-col">
            <div className="p-5 border-b border-slate-100 flex justify-between items-center bg-slate-50/70">
              <div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-[#2563EB] text-[11px] font-bold uppercase tracking-wider mb-1">
                  <Zap className="w-3 h-3" /> Perpanjangan Langganan
                </div>
                <h3 className="font-extrabold text-xl text-slate-900 flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-[#2563EB]" />
                  Pilih Paket Perpanjangan Akun
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pilih paket berbayar di bawah ini untuk memperpanjang masa aktif secara akumulatif:
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                aria-label="Tutup"
                className="w-11 h-11 shrink-0 text-slate-500 hover:text-slate-700 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 flex-1">
              <div role="radiogroup" aria-label="Pilihan paket perpanjangan" className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {RENEWAL_PLANS.map((plan, planIndex) => {
                  const isSelected = selectedUpgradePlan === plan.id;
                  const isCurrent = subscription.planId === plan.id;

                  return (
                    <div
                      key={plan.id}
                      role="radio"
                      aria-checked={isSelected}
                      tabIndex={isSelected ? 0 : -1}
                      data-renewal-plan={planIndex}
                      aria-label={`Pilih paket ${plan.name}`}
                      onClick={() => setSelectedUpgradePlan(plan.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedUpgradePlan(plan.id); return; }
                        const last = RENEWAL_PLANS.length - 1;
                        const target = ['ArrowRight', 'ArrowDown'].includes(e.key) ? (planIndex + 1) % RENEWAL_PLANS.length
                          : ['ArrowLeft', 'ArrowUp'].includes(e.key) ? (planIndex - 1 + RENEWAL_PLANS.length) % RENEWAL_PLANS.length
                          : e.key === 'Home' ? 0
                          : e.key === 'End' ? last : -1;
                        if (target >= 0) {
                          e.preventDefault();
                          setSelectedUpgradePlan(RENEWAL_PLANS[target].id);
                          requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-renewal-plan="${target}"]`)?.focus());
                        }
                      }}
                      className={`p-4 rounded-2xl border-2 cursor-pointer transition-all flex flex-col justify-between ${
                        isSelected
                          ? 'border-[#2563EB] bg-blue-50/50 shadow-md shadow-blue-600/10'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-xs font-bold uppercase text-slate-600">{plan.name}</span>
                          {plan.popular && (
                            <span className="text-[10px] bg-[#2563EB] text-white font-bold px-2 py-0.5 rounded-full">
                              Populer
                            </span>
                          )}
                          {plan.discountText && !plan.popular && (
                            <span className="text-[10px] bg-emerald-100 text-emerald-700 font-bold px-2 py-0.5 rounded-full">
                              {plan.discountText}
                            </span>
                          )}
                        </div>

                        <div className="text-xl font-black text-slate-900 tabular-nums">
                          Rp {plan.price.toLocaleString('id-ID')}
                        </div>

                        <div className="text-xs text-[#2563EB] font-semibold mt-1 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          <span>{plan.durationLabel}</span>
                        </div>

                        <p className="text-[11px] text-slate-500 mt-2 leading-relaxed">{plan.tagline}</p>
                      </div>

                      <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                        {isCurrent ? (
                          <span className="text-[10px] text-emerald-600 font-bold">Paket Saat Ini</span>
                        ) : (
                          <span className="text-[10px] text-slate-400 font-medium">Klik untuk memilih</span>
                        )}
                        <div
                          className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                            isSelected ? 'border-[#2563EB] bg-[#2563EB] text-white' : 'border-slate-300'
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 flex items-center gap-2 text-xs text-slate-600">
                <AlertCircle className="w-4 h-4 text-[#2563EB] shrink-0" />
                <span>
                  <strong>Catatan:</strong> Masa aktif baru akan ditambahkan secara akumulatif setelah pembayaran lunas.
                </span>
              </div>
            </div>

            <div className="p-5 border-t border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-500">Langkah 1 dari 3 · Pilih paket di atas</div>

              <div className="sheet-actions flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setActiveModal(null)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-bold hover:bg-slate-100"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveModal(null);
                    navigate(`/checkout?plan=${selectedUpgradePlan}&mode=renew`);
                  }}
                  className="px-6 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl text-xs flex items-center gap-2 shadow-md shadow-blue-600/20 transition-all"
                >
                  <span>Lanjut ke Pembayaran</span>
                  <ArrowUpRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Profile Modal */}
      {activeModal === 'edit_profile' && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fadeIn">
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl relative">
            <div className="p-4 border-b border-slate-100 flex justify-between items-center">
              <h3 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
                <Pencil className="w-4 h-4 text-[#2563EB]" /> Ubah Nama Profil
              </h3>
              <button type="button" onClick={() => setActiveModal(null)} className="w-11 h-11 text-slate-400 hover:text-slate-700 flex items-center justify-center" aria-label="Tutup">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveProfile} className="p-5 space-y-4">
              {profileError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 p-3 rounded-xl text-xs">{profileError}</div>
              )}
              <div>
                <label htmlFor="profileview-field-1" className="text-xs font-semibold text-slate-600 mb-1.5 block">Nama Lengkap</label>
                <input id="profileview-field-1" type="text" value={editName} onChange={(e) => setEditName(e.target.value)} maxLength={120} required
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]" />
              </div>
              <div>
                <label htmlFor="profileview-field-2" className="text-xs font-semibold text-slate-600 mb-1.5 block">Kota (opsional)</label>
                <input id="profileview-field-2" type="text" value={editCity} onChange={(e) => setEditCity(e.target.value)} maxLength={120}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]" />
              </div>
              <p className="text-xs text-slate-500">Email tidak bisa diubah dari sini: {profile.email}</p>
              <button type="submit" disabled={profileBusy}
                className="w-full min-h-[48px] py-3 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white font-bold rounded-xl text-sm transition-colors">
                {profileBusy ? 'Menyimpan...' : 'Simpan Nama'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Password Modal */}
      {activeModal === 'password' && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fadeIn">
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl relative">
            <div className="p-4 border-b border-slate-100 flex justify-between items-center">
              <h3 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
                <Key className="w-4 h-4 text-[#2563EB]" />
                Ubah Kata Sandi
              </h3>
              <button
                type="button"
                onClick={() => {
                  setActiveModal(null);
                  setPasswordError('');
                  setOldPassword('');
                  setNewPassword('');
                  setConfirmPassword('');
                }}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleChangePassword} className="p-5 space-y-4">
              {passwordError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 p-3 rounded-xl text-xs">
                  {passwordError}
                </div>
              )}
              <div>
                <label htmlFor="profileview-field-3" className="text-xs font-semibold text-slate-600 mb-1.5 block">Kata Sandi Lama</label>
                <input id="profileview-field-3"
                  type="password"
                  placeholder="••••••••"
                  value={oldPassword}
                  onChange={(e) => setOldPassword(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label htmlFor="profileview-field-4" className="text-xs font-semibold text-slate-600 mb-1.5 block">Kata Sandi Baru</label>
                <input id="profileview-field-4"
                  type="password"
                  placeholder="Min 8 kar, huruf besar/kecil, angka, spesial"
                  maxLength={64}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label htmlFor="profileview-field-5" className="text-xs font-semibold text-slate-600 mb-1.5 block">Konfirmasi Kata Sandi Baru</label>
                <input id="profileview-field-5"
                  type="password"
                  placeholder="••••••••"
                  maxLength={64}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                />
              </div>
              <button
                type="submit"
                disabled={passwordBusy}
                className="w-full min-h-[48px] py-3 mt-2 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white font-bold rounded-xl text-sm transition-colors"
              >
                {passwordBusy ? 'Mengganti kata sandi...' : 'Simpan Kata Sandi Baru'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setOldPassword('');
                  setNewPassword('');
                  setConfirmPassword('');
                  setPasswordError('');
                  setActiveModal(null);
                  window.location.assign('/forgot-password');
                }}
                className="w-full min-h-[44px] py-2 text-xs font-semibold text-slate-500 hover:text-[#2563EB] transition-colors"
              >
                Lupa kata sandi lama? Ganti via OTP email
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Add / Change PIN Modal */}
      {(activeModal === 'add_pin' || activeModal === 'change_pin') && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fadeIn">
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl relative">
            <div className="p-4 border-b border-slate-100 flex justify-between items-center">
              <h3 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
                <ShieldCheck className="w-4 h-4 text-[#2563EB]" />
                {hasPin ? 'Ubah PIN 6-Digit' : 'Tambah PIN 6-Digit'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setActiveModal(null);
                  setPinError('');
                }}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-center">
              {pinError && (
                <div role="alert" className="bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-xl text-xs">
                  {pinError}
                </div>
              )}
              <p className="text-xs text-slate-500">PIN ini dipakai membuka file PDF invoice Portal Uang. Masukkan 6 digit angka PIN baru:</p>
              {hasPin && (
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  aria-label="PIN invoice saat ini" autoComplete="current-password" value={currentPin}
                  onChange={(e) => { setCurrentPin(e.target.value.replace(/\D/g, '')); setPinError(''); }}
                  placeholder="PIN saat ini"
                  className="w-full text-center tracking-widest text-lg bg-slate-50 border border-slate-200 rounded-xl py-3 text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                />
              )}
              <input
                type="password"
                maxLength={6}
                aria-label="PIN invoice baru 6 digit" autoComplete="new-password" inputMode="numeric" value={newPin}
                onChange={(e) => {
                  setNewPin(e.target.value.replace(/\D/g, ''));
                  setPinError('');
                }}
                placeholder="••••••"
                className="w-full text-center tracking-widest text-2xl bg-slate-50 border border-slate-200 rounded-xl py-3 text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
              />
              <button
                type="button"
                onClick={handleSavePin}
                className="w-full py-3 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl text-xs transition-colors"
              >
                Simpan PIN
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Invoice PIN Modal */}
      {activeModal === 'invoice_pin' && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fadeIn">
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl relative">
            <div className="p-4 border-b border-slate-100 flex justify-between items-center">
              <h3 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
                <ShieldCheck className="w-4 h-4 text-[#2563EB]" /> PIN Invoice Portal Uang
              </h3>
              <button type="button" onClick={() => { setActiveModal(null); setPinError(''); }} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-center">
              {pinError && <div role="alert" className="bg-rose-50 border border-rose-200 text-rose-700 p-2.5 rounded-xl text-xs">{pinError}</div>}
              <p className="text-xs text-slate-500">Masukkan PIN 6 digit kamu. File PDF invoice terenkripsi dan hanya terbuka dengan PIN ini.</p>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                aria-label="PIN invoice untuk membuka PDF" autoComplete="current-password" value={invoicePin}
                onChange={(e) => { setInvoicePin(e.target.value.replace(/\D/g, '')); setPinError(''); }}
                placeholder="••••••"
                className="w-full text-center tracking-widest text-2xl bg-slate-50 border border-slate-200 rounded-xl py-3 text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
              />
              <button
                type="button"
                onClick={() => pendingInvoiceId && handleDownloadInvoicePdf(pendingInvoiceId)}
                className="w-full py-3 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold rounded-xl text-xs transition-colors"
              >
                Unduh Invoice PDF
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
