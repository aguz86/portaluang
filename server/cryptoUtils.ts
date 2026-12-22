import crypto from 'crypto';

// Format tersimpan lama dipertahankan persis: enc:<iv hex 32>:<cipher hex>.
// Hanya nilai yang benar-benar berbentuk itu yang dianggap sudah terenkripsi;
// teks biasa yang kebetulan diawali "enc:" tetap dienkripsi agar tidak hilang
// saat decrypt. Derivasi kunci untuk kunci ASCII tidak diubah supaya data
// lama tetap terbaca; kunci lama berbentuk lain dicoba sebagai kandidat
// decrypt cadangan.
const ENCRYPTED_RE = /^enc:([0-9a-fA-F]{32}):([0-9a-fA-F]+)$/;
const IV_LENGTH = 16;

// Fallback ephemeral hanya bila ENCRYPTION_KEY benar-benar tidak diisi:
// nilai terenkripsi dengannya tidak terbaca sesudah restart, jadi beri
// peringatan sekali (tanpa nilai kunci) agar admin mengisi env-nya.
let ephemeralKey = '';
let warnedEphemeral = false;
function rawEncryptionKey(): string {
  const fromEnv = process.env.ENCRYPTION_KEY;
  if (typeof fromEnv === 'string' && fromEnv.length > 0) return fromEnv;
  if (!ephemeralKey) ephemeralKey = crypto.randomBytes(32).toString('hex');
  if (!warnedEphemeral) {
    warnedEphemeral = true;
    console.warn('[crypto] ENCRYPTION_KEY belum diisi; kunci sementara dipakai dan nilai terenkripsi tidak terbaca sesudah restart.');
  }
  return ephemeralKey;
}

// Tempelan env dari panel/chat sering membawa spasi tepi, karakter
// fullwidth, atau zero-width. Bentuk bersih itu yang dipakai encrypt;
// bentuk mentah lama tetap dicoba saat decrypt agar data lama terbaca.
function normalizedKey(raw: string): string {
  const cleaned = raw.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  return cleaned || raw;
}

// Kunci AES-256 wajib tepat 32 byte. Cara lama memotong 32 karakter lalu
// Buffer.from: kunci berkarakter multibyte (mis. huruf beraksen/fullwidth)
// menghasilkan >32 byte sehingga createCipheriv melempar dan encrypt dulu
// mengembalikan teks asli apa adanya. Sekarang byte UTF-8 dipad '0'/dipotong
// tepat 32 byte; untuk kunci ASCII hasilnya identik dengan cara lama.
function keyBytes(key: string): Buffer {
  const buf = Buffer.alloc(32, '0');
  Buffer.from(key, 'utf8').copy(buf, 0, 0, 32);
  return buf;
}

function decryptKeyCandidates(): Buffer[] {
  const raw = rawEncryptionKey();
  const candidates = [keyBytes(normalizedKey(raw))];
  const legacy = keyBytes(raw);
  if (!legacy.equals(candidates[0])) candidates.push(legacy);
  return candidates;
}

function parseEncrypted(text: string): { iv: Buffer; encryptedText: Buffer } | null {
  const match = ENCRYPTED_RE.exec(text);
  if (!match) return null;
  const encryptedHex = match[2];
  // AES-CBC selalu kelipatan blok 16 byte (32 karakter hex), minimal 1 blok.
  if (encryptedHex.length < 32 || encryptedHex.length % 32 !== 0) return null;
  return {
    iv: Buffer.from(match[1], 'hex'),
    encryptedText: Buffer.from(encryptedHex, 'hex'),
  };
}

// Nilai tersimpan hasil salin-tempel bisa terbungkus spasi/baris baru,
// memakai titik dua dan hex fullwidth, atau terpotong spasi di tengah.
// Bentuk-bentuk itu dulu lolos sebagai teks polos "enc:..." ke pemanggil
// (mis. dipakai sebagai API key) atau terenkripsi dua kali. Hanya calon
// yang sesudah dibersihkan benar-benar berbentuk enc:<iv>:<cipher> yang
// diperlakukan terenkripsi; teks polos lain tidak diubah.
function cleanedEncryptedCandidate(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, '');
}

export function encrypt(text: string): string {
  // Data rusak non-string tidak boleh meng-crash pemanggil atau bocor apa adanya.
  if (typeof text !== 'string' || !text) return '';
  if (parseEncrypted(cleanedEncryptedCandidate(text))) return text;

  try {
    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv('aes-256-cbc', keyBytes(normalizedKey(rawEncryptionKey())), iv);
    let encrypted = cipher.update(text, 'utf8');
    encrypted = Buffer.concat([encrypted, cipher.final()]);
    return 'enc:' + iv.toString('hex') + ':' + encrypted.toString('hex');
  } catch {
    // Gagal enkripsi tidak boleh menyimpan teks asli apa adanya; kosong
    // membuat pemanggil gagal jujur, bukan secret tersimpan polos.
    console.error('Encryption failed');
    return '';
  }
}

export function decrypt(text: string): string {
  if (typeof text !== 'string' || !text) return '';
  const candidate = cleanedEncryptedCandidate(text);
  if (!candidate.startsWith('enc:')) return text;

  const parsed = parseEncrypted(candidate);
  // Bentuk enc: rusak/terpotong tidak diteruskan ke decipher (hex tidak sah
  // sebelumnya dipotong diam-diam Buffer.from dan bisa menghasilkan sampah).
  if (!parsed) return '';

  for (const key of decryptKeyCandidates()) {
    try {
      const decipher = crypto.createDecipheriv('aes-256-cbc', key, parsed.iv);
      let decrypted = decipher.update(parsed.encryptedText);
      decrypted = Buffer.concat([decrypted, decipher.final()]);
      // Padding sah secara kebetulan pada kunci salah menghasilkan byte
      // bukan UTF-8; tolak sebagai kosong, jangan teruskan sampah.
      return new TextDecoder('utf-8', { fatal: true }).decode(decrypted);
    } catch {
      // Coba kandidat kunci berikutnya (bentuk mentah lama).
    }
  }
  console.error('Decryption failed: nilai terenkripsi tidak terbaca dengan kunci saat ini.');
  return '';
}
