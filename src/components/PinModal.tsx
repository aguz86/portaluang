import React, { useEffect, useId, useRef, useState } from 'react';
import { X, Lock, ShieldCheck, AlertCircle } from 'lucide-react';
import { hashPin } from '../utils/crypto';
import { canonicalEmailKey, getCurrentAuthIdentity } from '../utils/auth';

// PIN cadangan wajib per akun. Kunci global lama membuat akun B diminta
// PIN akun A, dan setup PIN B menimpa PIN A (A terkunci dari cadangannya
// sendiri). PIN global lama hanya diklaim bila terbukti milik akun yang
// sedang masuk (profil se-inbox atau subscription ber-owner akun ini),
// sama seperti migrasi state keuangan; tanpa bukti B membuat PIN sendiri
// dan PIN lama A tetap utuh untuk saat A masuk lagi.
const LEGACY_PIN_KEY = 'portal_uang_pin_hash';
const pinStorageKey = (emailKey: string) => (emailKey ? `${LEGACY_PIN_KEY}:${emailKey}` : '');
const legacyPinBelongsTo = (emailKey: string): boolean => {
  if (!emailKey) return false;
  // Tiap sumber bukti dicek terpisah: profil JSON korup tidak boleh
  // membatalkan bukti subscription ber-owner akun ini (dan sebaliknya).
  try {
    const profile = JSON.parse(localStorage.getItem('auraledger_user_profile') || 'null');
    if (profile && typeof profile === 'object' && !Array.isArray(profile) &&
        canonicalEmailKey(profile.email) === emailKey) return true;
  } catch { /* profil korup: lanjut cek subscription */ }
  try {
    const sub = JSON.parse(localStorage.getItem('auraledger_subscription') || 'null');
    return !!sub && typeof sub === 'object' && !Array.isArray(sub) &&
      canonicalEmailKey(sub.ownerEmail) === emailKey;
  } catch { return false; }
};
// Hash PIN sah persis SHA-256 hex 64 karakter (hashPin). Nilai korup/
// terpotong/bukan hash di kunci scoped dulu dianggap PIN ada: verify
// tidak akan pernah cocok, setup menolak menimpa, akun terkunci permanen
// dari cadangan. Hash korup diperlakukan belum ada PIN (setup bisa
// memulihkan); huruf kapital/spasi tepi dinormalkan.
const normalizePinHash = (value: string | null): string => {
  const clean = (value || '').trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(clean) ? clean : '';
};
// Netralkan kunci global legacy dan buktikan hasilnya. removeItem yang
// melempar/tidak berpengaruh dulu meninggalkan hash global yang bisa
// diklaim ulang akun berikutnya; tombstone kosong adalah cadangan bila
// penghapusan gagal tetapi penulisan masih jalan.
const neutralizeLegacyPin = (): boolean => {
  try { localStorage.removeItem(LEGACY_PIN_KEY); } catch { /* coba tombstone */ }
  try {
    if (!localStorage.getItem(LEGACY_PIN_KEY)) return true;
  } catch { return false; }
  try { localStorage.setItem(LEGACY_PIN_KEY, ''); } catch { return false; }
  try { return !localStorage.getItem(LEGACY_PIN_KEY); }
  catch { return false; }
};
export const getStoredPinHash = (): string => {
  try {
    const { key } = getCurrentAuthIdentity();
    if (!key) return '';
    const scoped = normalizePinHash(localStorage.getItem(pinStorageKey(key)));
    const legacyRaw = localStorage.getItem(LEGACY_PIN_KEY);
    if (scoped) {
      // PIN scoped sudah ada bukan alasan membiarkan salinan global:
      // legacy terbukti milik akun ini wajib dinetralkan sekarang,
      // sebelum profil/subscription berganti dan akun lain mengklaimnya.
      if (legacyRaw && legacyPinBelongsTo(key)) neutralizeLegacyPin();
      return scoped;
    }
    const legacy = normalizePinHash(legacyRaw);
    if (legacyRaw && legacyPinBelongsTo(key)) {
      if (!legacy) {
        // Legacy terbukti milik akun ini tetapi hash-nya korup: bersihkan
        // agar tidak menghalangi setup PIN baru akun ini.
        neutralizeLegacyPin();
        return '';
      }
      try {
        localStorage.setItem(pinStorageKey(key), legacy);
        if (normalizePinHash(localStorage.getItem(pinStorageKey(key))) !== legacy) {
          throw new Error('migrasi PIN tidak terbaca kembali');
        }
        // Kunci global WAJIB dinetralkan sesudah migrasi terbukti: bukti
        // kepemilikan hanya profil/subscription yang sedang tertulis,
        // jadi sesudah akun B masuk (profil/subscription berganti B)
        // PIN legacy A yang tertinggal akan diklaim ulang oleh B. Bila
        // netralisasi mustahil, jangan tambah salinan scoped kedua;
        // PIN lama hanya dipakai sesi ini.
        if (!neutralizeLegacyPin()) {
          try { localStorage.removeItem(pinStorageKey(key)); } catch { /* abaikan */ }
        }
      } catch { /* migrasi gagal, PIN lama tetap terbaca sesi ini */ }
      return legacy;
    }
  } catch { /* storage tidak terbaca: anggap belum ada PIN akun ini */ }
  return '';
};
export const hasStoredPin = (): boolean => !!getStoredPinHash();

// Percobaan PIN salah dibatasi per akun: tanpa batas, PIN 4-8 digit bisa
// ditebak berulang di browser bersama sampai ketemu. 5x salah = kunci
// 60 detik, kunci berikutnya berlipat sampai maks 15 menit; sukses
// menghapus catatan gagal akun ini saja.
const pinLockKey = (emailKey: string) => (emailKey ? `portal_uang_pin_lock:${emailKey}` : '');
// Cadangan memori per akun: penulisan localStorage yang gagal (kuota/
// private mode) dulu membuat lockout tidak pernah tercatat, PIN bisa
// ditebak tanpa batas selama tab hidup.
const pinLockMemory = new Map<string, { fails: number; lockedUntil: number }>();
const sanitizePinLockField = (value: unknown, max: number): number => {
  // Hanya desimal polos: hex "0x10"/notasi ilmiah "1e3" dari catatan korup
  // dulu terbaca 16/1000 kegagalan dan langsung mengunci akun.
  const text = typeof value === 'number' ? String(value)
    : typeof value === 'string' ? value.normalize('NFKC').replace(/[\u200b-\u200f\u2060\ufeff]/g, '').trim() : '';
  if (!/^\d+(\.\d+)?$/.test(text)) return 0;
  const n = Number(text);
  return Number.isFinite(n) ? Math.min(max, Math.max(0, Math.ceil(n))) : 0;
};
// lockedUntil sah paling jauh 15 menit dari sekarang (kunci terpanjang).
// Nilai korup jauh masa depan dulu dijepit ke sekarang+15 menit pada
// SETIAP baca, jadi tidak pernah kedaluwarsa dan akun terkunci selamanya
// walau PIN benar. Di luar jendela sah = catatan korup, abaikan.
const sanitizeLockedUntil = (value: unknown): number => {
  const n = sanitizePinLockField(value, Number.MAX_SAFE_INTEGER);
  return n > 0 && n <= Date.now() + 15 * 60 * 1000 + 60 * 1000 ? n : 0;
};
// Tempel PIN fullwidth/digit non-Latin (keyboard HP lain) dulu terstrip
// kosong sehingga PIN sah terasa ditolak; normalisasi seperti lane lain.
const normalizePinDigits = (value: string): string =>
  value.normalize('NFKC')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\u0966-\u096f]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/[\u09e6-\u09ef]/g, (d) => String(d.charCodeAt(0) - 0x09e6))
    .replace(/[\u0e50-\u0e59]/g, (d) => String(d.charCodeAt(0) - 0x0e50))
    .replace(/[^0-9]/g, '')
    .slice(0, 8);
const readPinLock = (emailKey: string): { fails: number; lockedUntil: number } => {
  let stored = { fails: 0, lockedUntil: 0 };
  try {
    const parsed = JSON.parse(localStorage.getItem(pinLockKey(emailKey)) || 'null');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      // Sanitasi tiap field terpisah: satu field korup (string/pecahan/
      // negatif) dulu membuang seluruh catatan dan memberi jatah tebak
      // baru. fails dibulatkan ke atas 0..1000, kunci maks 15 menit.
      stored = {
        fails: sanitizePinLockField(parsed.fails, 1000),
        lockedUntil: sanitizeLockedUntil(parsed.lockedUntil),
      };
    }
  } catch { /* catatan kunci korup: cadangan memori tetap dipakai */ }
  const memory = pinLockMemory.get(emailKey) || { fails: 0, lockedUntil: 0 };
  return {
    fails: Math.max(stored.fails, memory.fails),
    lockedUntil: Math.max(stored.lockedUntil, memory.lockedUntil),
  };
};
const recordPinFailure = (emailKey: string): number => {
  const lock = readPinLock(emailKey);
  const fails = Math.min(1000, lock.fails + 1);
  const lockedUntil = fails >= 5
    ? Date.now() + Math.min(15 * 60, 60 * 2 ** Math.floor((fails - 5) / 5)) * 1000
    : 0;
  pinLockMemory.set(emailKey, { fails, lockedUntil });
  try { localStorage.setItem(pinLockKey(emailKey), JSON.stringify({ fails, lockedUntil })); } catch { /* memori tetap mengunci */ }
  return lockedUntil;
};
const clearPinFailures = (emailKey: string) => {
  pinLockMemory.delete(emailKey);
  try { localStorage.removeItem(pinLockKey(emailKey)); } catch { /* coba tombstone */ }
  try {
    if (localStorage.getItem(pinLockKey(emailKey))) {
      localStorage.setItem(pinLockKey(emailKey), JSON.stringify({ fails: 0, lockedUntil: 0 }));
    }
  } catch { /* abaikan */ }
};

interface PinModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (pin: string) => void;
  mode: 'setup' | 'verify';
}

export const PinModal: React.FC<PinModalProps> = ({ isOpen, onClose, onSuccess, mode }) => {
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [error, setError] = useState('');
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const restoreFocusRef = useRef<Element | null>(null);

  // Komponen tetap terpasang saat modal tertutup: PIN yang diketik tidak
  // boleh tertinggal tampil pada pembukaan berikutnya (browser bersama).
  useEffect(() => {
    if (!isOpen) { setPin(''); setConfirmPin(''); setError(''); }
  }, [isOpen, mode]);

  // Escape menutup (abaikan key-repeat/IME), fokus kembali ke pemanggil
  // sesudah modal tertutup agar keyboard tidak hilang ke body.
  useEffect(() => {
    if (!isOpen) return;
    restoreFocusRef.current = document.activeElement;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.repeat && !e.isComposing) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      const el = restoreFocusRef.current as HTMLElement | null;
      if (el && document.contains(el) && typeof el.focus === 'function') el.focus();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (pin.length < 4) {
      setError('PIN minimal 4 digit.');
      return;
    }

    if (mode === 'setup') {
      if (pin !== confirmPin) {
        setError('PIN konfirmasi tidak cocok.');
        return;
      }
      const { key } = getCurrentAuthIdentity();
      if (!key) {
        setError('Masuk dulu sebelum membuat PIN cadangan.');
        return;
      }
      // Setup tidak boleh menimpa PIN akun ini yang sudah ada tanpa
      // verifikasi PIN lama (jalur setup hanya untuk akun belum ber-PIN).
      if (getStoredPinHash()) {
        setError('Akun ini sudah memiliki PIN. Masukkan PIN yang ada untuk melanjutkan.');
        return;
      }
      try {
        const hash = hashPin(pin);
        localStorage.setItem(pinStorageKey(key), hash);
        // Sukses palsu dilarang: PIN hanya dianggap tersimpan bila
        // terbaca kembali persis untuk akun yang sama.
        if (getCurrentAuthIdentity().key !== key ||
            normalizePinHash(localStorage.getItem(pinStorageKey(key))) !== hash) {
          throw new Error('PIN tidak tersimpan');
        }
      } catch {
        setError('PIN gagal disimpan di perangkat ini. Coba lagi.');
        return;
      }
      clearPinFailures(key);
      setPin(''); setConfirmPin('');
      onSuccess(pin);
    } else {
      const { key } = getCurrentAuthIdentity();
      if (!key) {
        setError('Masuk dulu sebelum memasukkan PIN cadangan.');
        return;
      }
      const lock = readPinLock(key);
      if (lock.lockedUntil > Date.now()) {
        setError(`Terlalu banyak PIN salah. Coba lagi dalam ${Math.ceil((lock.lockedUntil - Date.now()) / 1000)} detik.`);
        return;
      }
      const storedHash = getStoredPinHash();
      if (!storedHash) {
        setError('Akun ini belum memiliki PIN cadangan.');
        return;
      }
      if (storedHash === hashPin(pin)) {
        clearPinFailures(key);
        setPin(''); setConfirmPin('');
        onSuccess(pin);
      } else {
        const lockedUntil = recordPinFailure(key);
        setPin('');
        setError(lockedUntil > Date.now()
          ? `PIN salah. Terlalu banyak percobaan, coba lagi dalam ${Math.ceil((lockedUntil - Date.now()) / 1000)} detik.`
          : 'PIN salah. Silakan coba lagi.');
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-label={mode === 'setup' ? 'Buat PIN Keamanan' : 'Masukkan PIN'} className="bg-white border border-slate-200/80 rounded-3xl w-full max-w-sm shadow-[0_20px_50px_rgba(15,23,42,0.12)] overflow-y-auto max-h-[calc(100dvh-2rem)]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-blue-50 text-[#2563EB] flex items-center justify-center">
              {mode === 'setup' ? <ShieldCheck className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
            </div>
            <span>{mode === 'setup' ? 'Buat PIN Keamanan' : 'Masukkan PIN'}</span>
          </h2>
          <button
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] grid place-items-center text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors"
            aria-label="Tutup"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <p className="text-sm text-slate-500 leading-relaxed">
            {mode === 'setup'
              ? 'Buat PIN untuk mengenkripsi dan melindungi file cadanganmu.'
              : 'Masukkan PIN kamu untuk mendekripsi atau mengunduh file cadangan.'}
          </p>

          {error && (
            <div role="alert" id={`pinmodal-${uid}-error`} className="flex items-start gap-2 p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-600 text-sm">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <p>{error}</p>
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label htmlFor={`pinmodal-${uid}-1`} className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5 block">PIN (Min. 4 Digit)</label>
              <input id={`pinmodal-${uid}-1`}
                type="password"
                inputMode="numeric"
                value={pin}
                onChange={(e) => { setPin(normalizePinDigits(e.target.value)); if (error) setError(''); }}
                className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-slate-900 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 focus:bg-white text-center tracking-[0.5em] text-lg font-mono transition-all"
                placeholder="••••"
                autoComplete={mode === 'setup' ? 'new-password' : 'current-password'}
                aria-invalid={!!error}
                aria-describedby={error ? `pinmodal-${uid}-error` : undefined}
                autoFocus
              />
            </div>

            {mode === 'setup' && (
              <div>
                <label htmlFor={`pinmodal-${uid}-2`} className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5 block">Konfirmasi PIN</label>
                <input id={`pinmodal-${uid}-2`}
                  type="password"
                  inputMode="numeric"
                  value={confirmPin}
                  onChange={(e) => { setConfirmPin(normalizePinDigits(e.target.value)); if (error) setError(''); }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-slate-900 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 focus:bg-white text-center tracking-[0.5em] text-lg font-mono transition-all"
                  placeholder="••••"
                  autoComplete="new-password"
                  />
              </div>
            )}
          </div>

          <div className="sheet-actions pt-2 flex gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[44px] px-4 py-3 rounded-2xl text-sm font-semibold text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] bg-slate-100 hover:text-slate-900 hover:bg-slate-200/80 transition-colors whitespace-nowrap"
            >
              Batal
            </button>
            <button
              type="submit"
              className="flex-1 min-h-[44px] px-4 py-3 rounded-2xl text-sm font-semibold text-white bg-[#2563EB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 hover:bg-[#1D4ED8] transition-colors shadow-sm whitespace-nowrap"
            >
              Lanjut
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
