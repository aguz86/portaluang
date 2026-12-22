import crypto from 'crypto';

// Use environment variable for the encryption key, with an ephemeral runtime fallback
const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || crypto.randomBytes(32).toString('hex');
const IV_LENGTH = 16;

// Format tersimpan lama dipertahankan persis: enc:<iv hex 32>:<cipher hex>.
// Hanya nilai yang benar-benar berbentuk itu yang dianggap sudah terenkripsi;
// teks biasa yang kebetulan diawali "enc:" tetap dienkripsi agar tidak hilang
// saat decrypt. Derivasi kunci tidak diubah supaya data lama tetap terbaca.
const ENCRYPTED_RE = /^enc:([0-9a-fA-F]{32}):([0-9a-fA-F]+)$/;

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

const keyBuffer = () => Buffer.from(ENCRYPTION_KEY.padEnd(32, '0').slice(0, 32));

export function encrypt(text: string): string {
  // Data rusak non-string tidak boleh meng-crash pemanggil atau bocor apa adanya.
  if (typeof text !== 'string' || !text) return '';
  if (parseEncrypted(text)) return text;

  try {
    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv('aes-256-cbc', keyBuffer(), iv);
    let encrypted = cipher.update(text);
    encrypted = Buffer.concat([encrypted, cipher.final()]);
    return 'enc:' + iv.toString('hex') + ':' + encrypted.toString('hex');
  } catch {
    // Gagal enkripsi tidak boleh menyimpan teks biasa apa adanya.
    console.error('Encryption failed');
    return '';
  }
}

export function decrypt(text: string): string {
  if (typeof text !== 'string' || !text) return '';
  if (!text.startsWith('enc:')) return text;

  const parsed = parseEncrypted(text);
  // Bentuk enc: rusak/terpotong tidak diteruskan ke decipher (hex tidak sah
  // sebelumnya dipotong diam-diam Buffer.from dan bisa menghasilkan sampah).
  if (!parsed) return '';

  try {
    const decipher = crypto.createDecipheriv('aes-256-cbc', keyBuffer(), parsed.iv);
    let decrypted = decipher.update(parsed.encryptedText);
    decrypted = Buffer.concat([decrypted, decipher.final()]);
    return decrypted.toString();
  } catch (err) {
    console.error('Decryption failed:', err);
    return ''; // Return empty string or original text? Empty string is safer if decryption fails
  }
}
