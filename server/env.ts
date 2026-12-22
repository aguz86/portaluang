// Nilai dummy di panel hosting ("-", "placeholder", "MY_...") bukan
// konfigurasi asli. Kosongkan saat startup agar integrasi fail-closed
// dan tidak mencoba host/URL dummy. Secret asli tidak diubah.
const DUMMY = /^(-+|placeholder|changeme|change-me|todo|none|null|undefined|my_[a-z0-9_]+|your_[a-z0-9_]+|.*_here)$/i;
export const cleanEnvValue = (value: string | undefined): string => {
  const v = (value || '').trim().replace(/^"|"$/g, '');
  return DUMMY.test(v) ? '' : v;
};
for (const key of Object.keys(process.env)) {
  const cleaned = cleanEnvValue(process.env[key]);
  if (!cleaned && (process.env[key] || '').trim()) process.env[key] = '';
}
