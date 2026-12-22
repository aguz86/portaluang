import CryptoJS from 'crypto-js';

// PIN yang sama harus menghasilkan hash/passphrase yang sama dari
// jalur mana pun (PinModal, Profil, restore): digit fullwidth dan
// non-Latin (Arab-Indic/Devanagari/Bengali/Thai) serta karakter tak
// terlihat dilipat ke digit ASCII. PinModal sudah menormalisasi
// sebelum memanggil, jadi ini no-op untuk PIN tersimpan/cadangan lama.
const foldPinDigits = (pin: unknown): string => {
  if (typeof pin !== 'string') return '';
  return pin.normalize('NFKC')
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06F0))
    .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 0x0966))
    .replace(/[০-৯]/g, (c) => String(c.charCodeAt(0) - 0x09E6))
    .replace(/[๐-๙]/g, (c) => String(c.charCodeAt(0) - 0x0E50))
    .replace(/[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFFD]/g, '');
};

export const hashPin = (pin: string): string => {
  return CryptoJS.SHA256(foldPinDigits(pin)).toString();
};

export const encryptData = (data: any, pin: string): string => {
  const passphrase = foldPinDigits(pin);
  // PIN kosong/bukan string dulu mengenkripsi dengan passphrase kosong
  // diam-diam: file cadangan tampak terenkripsi padahal bisa dibuka
  // siapa pun. Fail-closed kosong agar pemanggil menolak menyimpan.
  if (!passphrase) return '';
  try {
    // Data sirkular/BigInt dulu throw lepas dan meng-crash handler
    // cadangan; sekarang gagal jujur sebagai string kosong.
    const jsonString = JSON.stringify(data ?? null);
    if (typeof jsonString !== 'string') return '';
    const encrypted = CryptoJS.AES.encrypt(jsonString, passphrase).toString();
    // Hasil sah format OpenSSL CryptoJS selalu base64 "Salted__".
    return encrypted.startsWith('U2FsdGVkX1') ? encrypted : '';
  } catch {
    return '';
  }
};

export const decryptData = (encryptedText: string, pin: string): any => {
  const passphrase = foldPinDigits(pin);
  if (typeof encryptedText !== 'string' || !passphrase) return null;
  // File cadangan yang disalin lewat email/chat sering terbungkus
  // spasi/baris baru, BOM, atau ter-encode JSON sekali lagi
  // ("\"U2FsdGVkX1...\""). Bersihkan sebelum dekripsi; isi yang
  // bukan ciphertext Salted__ ditolak, bukan ditebak.
  let text = encryptedText.replace(/^\uFEFF/, '').trim();
  if (text.length > 32 * 1024 * 1024) return null;
  if (text.startsWith('"')) {
    try {
      const unwrapped = JSON.parse(text);
      if (typeof unwrapped === 'string') text = unwrapped.trim();
    } catch { /* bukan JSON: lanjut cek bentuk ciphertext */ }
  }
  text = text.replace(/\s+/g, '');
  if (!text.startsWith('U2FsdGVkX1') || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return null;
  try {
    const bytes = CryptoJS.AES.decrypt(text, passphrase);
    const decryptedString = bytes.toString(CryptoJS.enc.Utf8);
    if (!decryptedString) return null;
    const parsed = JSON.parse(decryptedString);
    // Plaintext ter-encode dua kali (string berisi JSON objek/array)
    // dibuka sekali; string polos lain dikembalikan apa adanya.
    if (typeof parsed === 'string') {
      try {
        const inner = JSON.parse(parsed);
        if (inner && typeof inner === 'object') return inner;
      } catch { /* string polos sah */ }
    }
    return parsed;
  } catch (error) {
    return null;
  }
};
