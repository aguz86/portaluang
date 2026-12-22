import React, { useCallback, useEffect, useState } from 'react';
import {
  ShieldCheck, Plus, Trash2, AlertTriangle, AlertCircle, KeyRound,
  Copy, Check, RefreshCw, Lock,
} from 'lucide-react';
import { AdminRealtimeBadge, useAdminRealtime } from './AdminRealtime';

interface WhitelistEntry {
  value: string;
  enabled: boolean;
  label?: string;
  createdAt?: string;
}

// Validasi ringan di browser; server tetap memvalidasi IPv4/IPv6/CIDR.
const isPlausibleIpRule = (raw: string): boolean => {
  const value = raw.trim();
  if (value === '*') return true;
  const [addr, prefix, ...rest] = value.split('/');
  if (rest.length > 0 || !addr) return false;
  const isV4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/.test(addr);
  const isV6 = addr.includes(':') && /^[0-9a-fA-F:]+$/.test(addr);
  if (!isV4 && !isV6) return false;
  if (prefix !== undefined) {
    if (!/^\d+$/.test(prefix)) return false;
    const n = Number(prefix);
    if (n < 0 || n > (isV4 ? 32 : 128)) return false;
  }
  return true;
};

export const AdminSecurity: React.FC = () => {
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // 2FA enrollment
  const [totpEnabled, setTotpEnabled] = useState<boolean | null>(null);
  const [configuredViaEnv, setConfiguredViaEnv] = useState(false);
  const [envTotpInvalid, setEnvTotpInvalid] = useState(false);
  const [qrCodeUrl, setQrCodeUrl] = useState('');
  const [manualKey, setManualKey] = useState('');
  const [code, setCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [copied, setCopied] = useState('');

  // Whitelist IP
  const [enabled, setEnabled] = useState(true);
  const [entries, setEntries] = useState<WhitelistEntry[]>([]);
  const [envEntries, setEnvEntries] = useState<WhitelistEntry[]>([]);
  const [currentIp, setCurrentIp] = useState('');
  const [currentIpAllowed, setCurrentIpAllowed] = useState(true);
  const [allowAll, setAllowAll] = useState(true);
  const [newIp, setNewIp] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [lockoutPrompt, setLockoutPrompt] = useState<{ nextEnabled: boolean; nextEntries: WhitelistEntry[]; message: string } | null>(null);
  const [lockoutConfirmText, setLockoutConfirmText] = useState('');
  const [sessionCfg, setSessionCfg] = useState({ adminMinutes: 60, userHours: 24, userRememberDays: 30, affiliateHours: 12 });
  const [fwLocked, setFwLocked] = useState<any[]>([]);
  const [fwAudit, setFwAudit] = useState<any[]>([]);
  const [unlockEmail, setUnlockEmail] = useState('');

  const authHeaders = () => ({
    Authorization: `Bearer ${localStorage.getItem('admin_token') || ''}`,
    'Content-Type': 'application/json',
  });

  const load2fa = useCallback(async (regenerate = false) => {
    const res = await fetch(`/api/admin/2fa/setup${regenerate ? '?regenerate=1' : ''}`, {
      headers: authHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal memuat status 2FA.');
    setTotpEnabled(Boolean(data.enabled));
    setConfiguredViaEnv(Boolean(data.configuredViaEnv));
    setEnvTotpInvalid(Boolean(data.envTotpInvalid));
    setQrCodeUrl(data.qrCodeUrl || '');
    setManualKey(data.manualKey || '');
  }, []);

  const loadWhitelist = useCallback(async () => {
    const res = await fetch('/api/admin/ip-whitelist', { headers: authHeaders() });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) throw new Error(data.error || 'Gagal memuat Whitelist IP.');
    setEnabled(data.enabled !== false);
    setEntries(Array.isArray(data.entries) ? data.entries : []);
    setEnvEntries(Array.isArray(data.envEntries) ? data.envEntries : []);
    setCurrentIp(data.currentIp || '');
    setCurrentIpAllowed(data.currentIpAllowed !== false);
    setAllowAll(Boolean(data.allowAll));
  }, []);

  useEffect(() => {
    (async () => {
      try {
        await Promise.all([load2fa(), loadWhitelist()]);
      } catch (err: any) {
        setError(err?.message || 'Gagal memuat pengaturan keamanan.');
      } finally {
        setLoading(false);
      }
    })();
  }, [load2fa, loadWhitelist]);

  const loadSessionAndFirewall = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([
        fetch('/api/admin/session-settings', { headers: authHeaders() }).then((r) => r.json()).catch(() => ({})),
        fetch('/api/admin/login-firewall', { headers: authHeaders() }).then((r) => r.json()).catch(() => ({})),
      ]);
      if (a.settings) setSessionCfg(a.settings);
      if (Array.isArray(b.locked)) setFwLocked(b.locked);
      if (Array.isArray(b.audit)) setFwAudit(b.audit.slice(0, 30));
    } catch { /* abaikan */ }
  }, []);
  const { lastUpdated, refreshing, refreshNow } = useAdminRealtime(async () => { await Promise.all([loadWhitelist(), loadSessionAndFirewall()]); });

  const saveSessionCfg = async () => {
    setError(''); setSuccess('');
    const res = await fetch('/api/admin/session-settings', {
      method: 'POST', headers: authHeaders(), body: JSON.stringify(sessionCfg),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) { setError(data.error || 'Gagal menyimpan pengaturan sesi.'); return; }
    setSessionCfg(data.settings);
    setSuccess('Pengaturan durasi sesi tersimpan di Supabase. Berlaku untuk login berikutnya.');
  };

  const unlockLogin = async () => {
    if (!unlockEmail.trim()) return;
    for (const scope of ['admin', 'user', 'affiliate_pin']) {
      await fetch('/api/admin/login-firewall/unlock', {
        method: 'POST', headers: authHeaders(),
        body: JSON.stringify({ scope, email: unlockEmail.trim().toLowerCase() }),
      }).catch(() => {});
    }
    setSuccess('Kunci login untuk email itu dibuka.');
    loadSessionAndFirewall();
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(''), 2000);
    } catch {
      setError('Gagal menyalin. Salin manual teks yang tampil.');
    }
  };

  const handleVerify2fa = async () => {
    setError('');
    setSuccess('');
    setVerifying(true);
    try {
      const res = await fetch('/api/admin/2fa/verify', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ code }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || 'Kode 2FA tidak valid.');
      setTotpEnabled(true);
      setQrCodeUrl('');
      setManualKey('');
      setCode('');
      setRecoveryCodes(Array.isArray(data.recoveryCodes) ? data.recoveryCodes : []);
      setSuccess('2FA Authenticator berhasil diaktifkan. Simpan kode pemulihan di tempat aman, kode hanya tampil sekali ini.');
    } catch (err: any) {
      setError(err?.message || 'Gagal verifikasi 2FA.');
    } finally {
      setVerifying(false);
    }
  };

  const saveWhitelist = async (nextEnabled: boolean, nextEntries: WhitelistEntry[], confirmLockout = false) => {
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const res = await fetch('/api/admin/ip-whitelist', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ enabled: nextEnabled, entries: nextEntries, confirmLockout }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && data.requiresLockoutConfirmation) {
        setLockoutPrompt({ nextEnabled, nextEntries, message: data.error || '' });
        setLockoutConfirmText('');
        return;
      }
      if (!res.ok || !data.success) throw new Error(data.error || 'Gagal menyimpan Whitelist IP.');
      setEnabled(data.enabled !== false);
      setEntries(Array.isArray(data.entries) ? data.entries : nextEntries);
      setCurrentIp(data.currentIp || currentIp);
      setCurrentIpAllowed(data.currentIpAllowed !== false);
      setAllowAll(Boolean(data.allowAll));
      setLockoutPrompt(null);
      setSuccess('Whitelist IP berhasil disimpan.');
    } catch (err: any) {
      setError(err?.message || 'Koneksi gagal saat menyimpan Whitelist IP.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddIp = () => {
    const value = newIp.trim().toLowerCase();
    if (!value) return;
    if (!isPlausibleIpRule(value)) {
      setError('Format IP/CIDR tidak valid. Contoh: 203.0.113.10, 203.0.113.0/24, 2001:db8::1, 2001:db8::/32.');
      return;
    }
    if (entries.some((e) => e.value === value)) {
      setError('IP/CIDR sudah ada dalam whitelist.');
      return;
    }
    setNewIp('');
    saveWhitelist(enabled, [...entries, { value, enabled: true }]);
  };

  return (
    <div className="space-y-6">
      <AdminRealtimeBadge lastUpdated={lastUpdated} refreshing={refreshing} onRefresh={refreshNow} />
      <div>
        <h1 className="text-2xl font-bold text-stone-100 flex items-center gap-2">
          <ShieldCheck className="w-6 h-6 text-rose-500" />
          Keamanan &amp; Whitelist IP
        </h1>
        <p className="text-sm text-stone-400 mt-1">
          Enrollment Authenticator 2FA dan daftar IP yang diizinkan login ke portal admin.
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-300 text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}
      {success && (
        <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-sm flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0" /> {success}
        </div>
      )}

      {/* 2FA Enrollment */}
      <section className="bg-stone-900 border border-stone-800 rounded-2xl p-6 shadow-sm">
        <h2 className="text-lg font-bold text-stone-100 flex items-center gap-2">
          <KeyRound className="w-5 h-5 text-emerald-500" />
          Authenticator 2FA
        </h2>
        {loading || totpEnabled === null ? (
          <p className="text-sm text-stone-500 mt-4">Memuat status 2FA...</p>
        ) : totpEnabled ? (
          <div className="mt-4 space-y-4">
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-sm">
              2FA sudah aktif{configuredViaEnv ? ' melalui Environment Variable server' : ''}. Setiap login admin wajib kode 6 digit
              dari aplikasi Authenticator{configuredViaEnv ? '' : ' atau kode pemulihan sekali pakai'}.
              QR code dan secret tidak ditampilkan lagi setelah enrollment.
            </div>
            {recoveryCodes.length > 0 && (
              <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30">
                <p className="text-sm font-bold text-amber-200">Kode pemulihan, tampil sekali ini saja</p>
                <p className="text-xs text-amber-200/80 mt-1">
                  Simpan di password manager. Tiap kode hanya bisa dipakai satu kali bila HP Authenticator hilang.
                </p>
                <div className="grid grid-cols-2 gap-2 mt-3 font-mono text-sm text-stone-100">
                  {recoveryCodes.map((c) => (
                    <span key={c} className="bg-stone-950 border border-stone-800 rounded-lg px-3 py-2 text-center">{c}</span>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => copyText(recoveryCodes.join('\n'), 'recovery')}
                  className="mt-3 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 text-sm font-bold"
                >
                  {copied === 'recovery' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  Salin semua kode
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-200 text-sm">
              2FA belum aktif. Pindai QR code dengan Google Authenticator, Microsoft Authenticator, Authy,
              atau aplikasi TOTP lain, lalu masukkan kode 6 digit untuk mengaktifkan.
              {envTotpInvalid && ' Secret 2FA lama di Environment Variable tidak valid sehingga diabaikan, enrollment baru ini menggantikannya.'}
            </div>
            <div className="flex flex-col sm:flex-row gap-6 items-start">
              <div className="w-56 h-56 bg-white p-3 rounded-2xl shrink-0 flex items-center justify-center">
                {qrCodeUrl
                  ? <img src={qrCodeUrl} alt="QR code enrollment Authenticator 2FA" className="w-full h-full object-contain" />
                  : <span className="text-stone-500 text-sm">Memuat QR...</span>}
              </div>
              <div className="flex-1 space-y-4 w-full">
                {manualKey && (
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-stone-400">Kunci manual bila QR tidak bisa dipindai</p>
                    <div className="mt-2 flex gap-2">
                      <code className="flex-1 break-all bg-stone-950 border border-stone-800 rounded-xl px-3 py-2 text-sm text-stone-100">{manualKey}</code>
                      <button
                        type="button"
                        onClick={() => copyText(manualKey, 'manual')}
                        className="px-3 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-100"
                        aria-label="Salin kunci manual"
                      >
                        {copied === 'manual' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                      </button>
                    </div>
                    <p className="text-xs text-stone-500 mt-1">Kunci ini hanya tampil selama enrollment dan hilang setelah 2FA aktif.</p>
                  </div>
                )}
                <div>
                  <label className="block text-sm font-medium text-stone-300" htmlFor="totp-code">Kode 6 digit dari Authenticator</label>
                  <div className="mt-2 flex gap-2">
                    <input
                      id="totp-code"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="123456"
                      className="flex-1 min-w-0 bg-stone-950 border border-stone-700 rounded-xl px-4 py-3 text-center font-mono tracking-[0.3em] text-lg text-stone-100 focus:outline-none focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      disabled={code.length !== 6 || verifying}
                      onClick={handleVerify2fa}
                      className="px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-stone-950 font-bold disabled:opacity-50"
                    >
                      {verifying ? 'Memverifikasi...' : 'Aktifkan 2FA'}
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => load2fa(true).catch((e) => setError(e.message))}
                  className="inline-flex items-center gap-2 text-sm text-stone-400 hover:text-stone-100"
                >
                  <RefreshCw className="w-4 h-4" /> Buat QR baru, QR lama tidak berlaku
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Whitelist IP */}
      <section className="bg-stone-900 border border-stone-800 rounded-2xl p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-stone-100 flex items-center gap-2">
              <Lock className="w-5 h-5 text-rose-500" />
              Whitelist IP Login Admin
            </h2>
            <p className="text-sm text-stone-400 mt-1">
              IP Anda saat ini: <code className="text-stone-100">{currentIp || 'tidak terdeteksi'}</code>
              {' '}({currentIpAllowed ? 'diizinkan' : 'tidak termasuk whitelist'}).
              {allowAll
                ? ' Saat ini semua IP boleh mencoba login.'
                : ' Hanya IP/CIDR aktif di bawah dan dari ENV yang boleh login.'}
            </p>
          </div>
          <label className="inline-flex items-center gap-3 cursor-pointer">
            <span className="text-sm font-bold text-stone-200">{enabled ? 'Aktif' : 'Nonaktif'}</span>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-label="Aktifkan whitelist IP"
              disabled={saving || loading}
              onClick={() => saveWhitelist(!enabled, entries)}
              className={`w-14 h-8 rounded-full p-1 transition-colors disabled:opacity-50 ${enabled ? 'bg-emerald-500' : 'bg-stone-700'}`}
            >
              <span className={`block w-6 h-6 rounded-full bg-white transition-transform ${enabled ? 'translate-x-6' : ''}`} />
            </button>
          </label>
        </div>

        <div className="flex items-start gap-3 mt-5 p-4 rounded-xl bg-amber-500/10 border border-amber-500/20">
          <AlertCircle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
          <p className="text-sm text-amber-200">
            Hati-hati: IP rumah dan HP biasanya berubah. Tambahkan IP saat ini dulu sebelum mengaktifkan
            pembatasan. Sistem akan meminta konfirmasi kuat bila pengaturan baru akan mengunci IP Anda sendiri.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2 mt-5">
          <input
            type="text"
            value={newIp}
            onChange={(e) => setNewIp(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleAddIp(); }}
            placeholder="203.0.113.10 atau 203.0.113.0/24 atau 2001:db8::/32"
            className="flex-1 min-w-0 bg-stone-950 border border-stone-700 rounded-xl px-4 py-3 text-stone-100 focus:outline-none focus:border-rose-500"
          />
          {currentIp && (
            <button
              type="button"
              disabled={saving}
              onClick={() => setNewIp(currentIp)}
              className="px-4 py-3 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-100 text-sm font-bold disabled:opacity-50"
            >
              Pakai IP saya
            </button>
          )}
          <button
            type="button"
            onClick={handleAddIp}
            disabled={saving || !newIp.trim()}
            className="px-5 py-3 bg-rose-500 hover:bg-rose-400 text-stone-950 font-bold rounded-xl inline-flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" /> Tambah
          </button>
        </div>

        <div className="mt-5 border border-stone-800 rounded-xl overflow-hidden">
          {loading ? (
            <p className="p-4 text-center text-stone-500 text-sm">Memuat whitelist...</p>
          ) : entries.length === 0 && envEntries.length === 0 ? (
            <div className="p-8 text-center text-stone-500">
              <ShieldCheck className="w-8 h-8 mx-auto mb-2 opacity-50" />
              <p>Belum ada IP dalam whitelist. Semua IP saat ini boleh mencoba login.</p>
            </div>
          ) : (
            <ul className="divide-y divide-stone-800">
              {envEntries.map((entry) => (
                <li key={`env-${entry.value}`} className="p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="font-mono text-stone-200 break-all">{entry.value}</span>
                    <span className="ml-2 text-[11px] font-bold uppercase tracking-wider text-amber-300">ENV server</span>
                    <p className="text-xs text-stone-500">Diubah lewat Environment Variable, bukan dari dashboard.</p>
                  </div>
                  <span className="text-xs font-bold text-emerald-400 shrink-0">Aktif</span>
                </li>
              ))}
              {entries.map((entry) => (
                <li key={entry.value} className="p-4 flex items-center justify-between gap-3">
                  <span className={`font-mono break-all ${entry.enabled ? 'text-stone-100' : 'text-stone-500 line-through'}`}>
                    {entry.value}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => saveWhitelist(enabled, entries.map((e) => e.value === entry.value ? { ...e, enabled: !e.enabled } : e))}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-50 ${entry.enabled ? 'bg-emerald-500/15 text-emerald-300' : 'bg-stone-800 text-stone-400'}`}
                    >
                      {entry.enabled ? 'Aktif' : 'Nonaktif'}
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => saveWhitelist(enabled, entries.filter((e) => e.value !== entry.value))}
                      className="text-stone-500 hover:text-rose-400 p-2 rounded-lg hover:bg-stone-800 disabled:opacity-50"
                      aria-label={`Hapus ${entry.value}`}
                      title="Hapus entri"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>


      <section className="bg-stone-900 border border-stone-800 rounded-2xl p-6 shadow-sm">
        <h2 className="text-lg font-bold text-stone-100 flex items-center gap-2">
          <Lock className="w-5 h-5 text-rose-500" /> Durasi Sesi &amp; Firewall Login
        </h2>
        <p className="text-sm text-stone-400 mt-1">
          Sesi admin kedaluwarsa wajib login ulang dengan kode Authenticator 6 digit.
          Pengaturan tersimpan di Supabase dan berlaku untuk login berikutnya.
          Firewall: 5 percobaan gagal dalam 15 menit mengunci sementara
          (admin 15 menit berlipat maks 60, user/PIN afiliasi 5 menit berlipat maks 30),
          jeda bertahap mulai gagal ke-3, kunci tidak pernah permanen.
        </p>
        <div className="grid sm:grid-cols-2 gap-4 mt-4">
          {([
            ['adminMinutes', 'Sesi admin (menit, 15–1440)'],
            ['userHours', 'Sesi user (jam, 1–720)'],
            ['userRememberDays', 'Sesi user ingat saya (hari, 1–90)'],
            ['affiliateHours', 'Sesi afiliasi (jam, 1–72)'],
          ] as const).map(([key, label]) => (
            <label key={key} className="text-sm text-stone-300">
              {label}
              <input type="number" value={(sessionCfg as any)[key]}
                onChange={(e) => setSessionCfg({ ...sessionCfg, [key]: Number(e.target.value) })}
                className="mt-1 w-full bg-stone-950 border border-stone-700 rounded-xl px-4 py-3 text-stone-100 focus:outline-none focus:border-rose-500" />
            </label>
          ))}
        </div>
        <button type="button" onClick={saveSessionCfg}
          className="mt-4 px-4 py-3 rounded-xl bg-rose-500 hover:bg-rose-400 text-stone-950 font-bold">
          Simpan Pengaturan Sesi
        </button>
        <div className="mt-6">
          <h3 className="font-bold text-stone-100">Kunci login aktif ({fwLocked.length})</h3>
          {fwLocked.length === 0 ? (
            <p className="text-sm text-stone-500 mt-1">Tidak ada login yang sedang terkunci.</p>
          ) : (
            <ul className="text-sm text-stone-300 mt-2 space-y-1">
              {fwLocked.map((l, i) => (
                <li key={i}>{l.scope} · {l.email} · IP {l.ip} · sisa {Math.ceil(l.retryAfterSec / 60)} menit</li>
              ))}
            </ul>
          )}
          <div className="flex gap-2 mt-3">
            <input value={unlockEmail} onChange={(e) => setUnlockEmail(e.target.value)}
              placeholder="Email yang mau dibuka kuncinya"
              className="flex-1 bg-stone-950 border border-stone-700 rounded-xl px-4 py-3 text-stone-100 focus:outline-none focus:border-rose-500" />
            <button type="button" onClick={unlockLogin}
              className="px-4 py-3 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-100 font-bold">Buka Kunci</button>
          </div>
        </div>
        <div className="mt-6">
          <h3 className="font-bold text-stone-100">Audit percobaan login terakhir</h3>
          <ul className="text-xs text-stone-400 mt-2 space-y-1 max-h-64 overflow-y-auto">
            {fwAudit.map((a, i) => (
              <li key={i}>{new Date(a.at).toLocaleString('id-ID')} · {a.scope} · {a.result} ({a.reason}) · {a.email} · IP {a.ip}</li>
            ))}
            {fwAudit.length === 0 && <li>Belum ada catatan.</li>}
          </ul>
        </div>
      </section>

      {lockoutPrompt && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-md bg-stone-900 border border-rose-500/40 rounded-2xl p-6 space-y-4">
            <h3 className="text-lg font-bold text-rose-300 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5" /> Anda bisa terkunci
            </h3>
            <p className="text-sm text-stone-300">{lockoutPrompt.message}</p>
            <p className="text-sm text-stone-400">
              Lanjutkan hanya bila Anda yakin punya IP lain yang terdaftar atau bisa mengubah
              Environment Variable server. Ketik <strong className="text-stone-100">KUNCI</strong> untuk konfirmasi.
            </p>
            <input
              value={lockoutConfirmText}
              onChange={(e) => setLockoutConfirmText(e.target.value.toUpperCase())}
              placeholder="KUNCI"
              className="w-full bg-stone-950 border border-stone-700 rounded-xl px-4 py-3 text-stone-100 focus:outline-none focus:border-rose-500"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setLockoutPrompt(null)}
                className="flex-1 px-4 py-3 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-100 font-bold"
              >
                Batal, jangan kunci saya
              </button>
              <button
                type="button"
                disabled={lockoutConfirmText !== 'KUNCI' || saving}
                onClick={() => saveWhitelist(lockoutPrompt.nextEnabled, lockoutPrompt.nextEntries, true)}
                className="flex-1 px-4 py-3 rounded-xl bg-rose-500 hover:bg-rose-400 text-stone-950 font-bold disabled:opacity-50"
              >
                Tetap simpan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
