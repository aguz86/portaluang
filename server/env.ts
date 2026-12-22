// Nilai dummy di panel hosting ("-", "placeholder", "MY_...") bukan
// konfigurasi asli. Kosongkan saat startup agar integrasi fail-closed
// dan tidak mencoba host/URL dummy. Secret asli tidak diubah.
// Bentuk hyphen ("your-api-key", "insert token here"), URL contoh
// (example.com/your-domain), template {{...}}/%VAR%, dan salin-tempel
// fullwidth/zero-width ("ｐｌａｃｅｈｏｌｄｅｒ",
// "place\u200bholder") dulu lolos sebagai konfigurasi asli.
const DUMMY = /^(-+|x{3,}|placeholder[-_ ]?\d*|change[-_ ]?me[-_ ]?\d*|todo[-_ ]?\d*|none|null|undefined|(my|your)[-_][a-z0-9][a-z0-9-_]*|.*[-_ ]here|<[^>]+>|\$\{[^}]+\}|\{\{[^}]+\}\}|%[a-z0-9_]+%|https?:\/\/([a-z0-9-]+\.)*example\.(com|org|net)([/:?#].*)?|https?:\/\/your[-_][a-z0-9-_]+(\.[a-z]{2,})?([/:?#].*)?)$/i;
const FORMAT_CHARS = /[\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]/g;
const EDGE_FORMAT = /^[\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]+|[\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]+$/g;

// Lepas pasangan quote sepasang ("..." atau '...'), termasuk quote
// bersarang dari panel hosting ('""https://...""'). Quote tunggal tak
// berpasangan di tepi nilai asli tidak dibuang.
const unquote = (value: string): string => {
  let v = value;
  for (let i = 0; i < 3; i++) {
    const t = v.trim();
    if (t.length >= 2
      && ((t.startsWith('"') && t.endsWith('"'))
        || (t.startsWith("'") && t.endsWith("'")))) {
      v = t.slice(1, -1);
    } else {
      return t;
    }
  }
  return v.trim();
};

export const cleanEnvValue = (value: string | undefined): string => {
  if (typeof value !== 'string') return '';
  const v = unquote(value).replace(EDGE_FORMAT, '').trim();
  // Deteksi dummy pada salinan ternormalisasi saja; nilai asli yang
  // sah dikembalikan apa adanya (NFKC tidak boleh mengubah secret).
  const probe = v.normalize('NFKC').replace(FORMAT_CHARS, '').trim();
  return DUMMY.test(probe) ? '' : v;
};
for (const key of Object.keys(process.env)) {
  const raw = process.env[key];
  const cleaned = cleanEnvValue(raw);
  // Tulis balik nilai dummy (jadi kosong) dan nilai berquote sah:
  // sebelumnya nilai berquote dari panel hosting ("https://...")
  // tetap berquote di process.env karena hanya nilai kosong yang
  // ditulis ulang. Beda spasi tepi saja tidak mengubah nilai asli.
  const trimmed = (raw || '').trim();
  const wasQuoted = trimmed.length >= 2
    && ((trimmed.startsWith('"') && trimmed.endsWith('"'))
      || (trimmed.startsWith("'") && trimmed.endsWith("'")));
  const hadEdgeFormat = EDGE_FORMAT.test(trimmed);
  EDGE_FORMAT.lastIndex = 0;
  if (cleaned !== raw && (cleaned === '' || wasQuoted || hadEdgeFormat)) {
    process.env[key] = cleaned;
  }
}
