const FALLBACK_CLIENT_ID = "2650368982-2pvrjvr293snin1fa6150024rehp4eet.apps.googleusercontent.com";
const envClientId = (import.meta as any).env?.VITE_GDRIVE_CLIENT_ID;
const CLIENT_ID =
  typeof envClientId === 'string' && envClientId.trim().normalize('NFKC').trim()
    ? envClientId.trim().normalize('NFKC').trim()
    : FALLBACK_CLIENT_ID;
const SCOPES = "https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.readonly";
const MAX_BACKUP_BYTES = 32 * 1024 * 1024;

const cleanToken = (token: unknown): string => {
  const value = typeof token === 'string' ? token.trim() : '';
  if (!value) throw new Error('Sesi Google Drive belum ada. Hubungkan lagi lalu coba ulang.');
  return value;
};

export const cleanDriveFileName = (fileName: unknown): string => {
  const cleaned = String(fileName ?? '')
    .normalize('NFKC')
    .replace(/[\\/:*?"<>|\p{Cc}\p{Cf}]/gu, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[. ]+$/, '');
  const capped = Array.from(cleaned).slice(0, 160).join('').replace(/[. ]+$/, '');
  return capped || 'PortalUang_Backup.json';
};

/** Fetch dengan batas waktu: jaringan macet tidak menggantung tombol selamanya. */
const driveFetch = async (url: string, init: RequestInit, timeoutMs: number): Promise<Response> => {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    return await fetch(url, controller ? { ...init, signal: controller.signal } : init);
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('Google Drive tidak merespons. Periksa koneksi lalu coba lagi.');
    }
    throw new Error('Tidak bisa menghubungi Google Drive. Periksa koneksi lalu coba lagi.');
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const driveError = (response: Response, fallback: string): Error =>
  response.status === 401 || response.status === 403
    ? new Error('Izin Google Drive berakhir atau ditolak. Hubungkan lagi lalu coba ulang.')
    : new Error(fallback);

export const getDriveToken = (): Promise<string> => {
  return new Promise((resolve, reject) => {
    const oauth2 = (window as any).google?.accounts?.oauth2;
    if (!oauth2?.initTokenClient) {
      reject(new Error('Layanan masuk Google belum termuat. Muat ulang halaman lalu coba lagi.'));
      return;
    }
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    // Popup ditutup/diblokir browser: error_callback + batas waktu agar
    // promise tidak menggantung dan tombol cadangan tidak macet selamanya.
    const timer = setTimeout(() => {
      finish(() => reject(new Error('Otorisasi Google Drive terlalu lama atau popup tertutup. Coba lagi.')));
    }, 180000);
    try {
      const client = oauth2.initTokenClient({
        client_id: CLIENT_ID,
        scope: SCOPES,
        callback: (response: any) => {
          const token = typeof response?.access_token === 'string' ? response.access_token.trim() : '';
          if (response?.error || !token) {
            finish(() => reject(new Error('Otorisasi Google Drive gagal atau dibatalkan. Coba lagi.')));
            return;
          }
          finish(() => resolve(token));
        },
        error_callback: () => {
          finish(() => reject(new Error('Popup otorisasi Google Drive tertutup atau diblokir browser. Izinkan popup lalu coba lagi.')));
        },
      });
      client.requestAccessToken();
    } catch {
      finish(() => reject(new Error('Otorisasi Google Drive gagal dimulai. Muat ulang halaman lalu coba lagi.')));
    }
  });
};

export const uploadToDrive = async (token: string, fileData: string, fileName: string) => {
  const auth = cleanToken(token);
  if (typeof fileData !== 'string' || !fileData) {
    throw new Error('Isi cadangan kosong, jadi tidak diunggah ke Google Drive.');
  }
  if (fileData.length > MAX_BACKUP_BYTES) {
    throw new Error('File cadangan terlalu besar untuk diunggah ke Google Drive.');
  }
  const metadata = { name: cleanDriveFileName(fileName), mimeType: 'application/json' };
  const formData = new FormData();
  formData.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  formData.append('file', new Blob([fileData], { type: 'application/json' }));
  const response = await driveFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',
    { method: 'POST', headers: { Authorization: `Bearer ${auth}` }, body: formData },
    60000,
  );
  if (!response.ok) {
    throw driveError(response, 'Gagal mengunggah cadangan ke Google Drive. Periksa koneksi lalu coba lagi.');
  }
  // Unggahan sudah berhasil; body balasan rusak/bukan JSON tidak boleh
  // membuat pemanggil mengira gagal lalu mengunggah duplikat.
  try {
    const data = await response.json();
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
};

export const listBackupFiles = async (token: string) => {
  const auth = cleanToken(token);
  const query = encodeURIComponent("name contains 'PortalUang_Backup' and trashed = false");
  const fields = encodeURIComponent('files(id,name,createdTime,size)');
  const response = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&orderBy=createdTime desc&pageSize=100&fields=${fields}`,
    { headers: { Authorization: `Bearer ${auth}` } },
    30000,
  );
  if (!response.ok) {
    throw driveError(response, 'Gagal memuat daftar cadangan Google Drive. Periksa koneksi lalu coba lagi.');
  }
  let data: any = null;
  try {
    data = await response.json();
  } catch {
    throw new Error('Daftar cadangan Google Drive rusak. Coba lagi.');
  }
  const files = Array.isArray(data?.files) ? data.files : [];
  // Baris korup (tanpa id string) dibuang agar pemanggil tidak crash
  // membaca files[0].id / .name.
  return files
    .filter((f: any) => f && typeof f === 'object' && typeof f.id === 'string' && f.id.trim())
    .map((f: any) => ({
      ...f,
      id: f.id.trim(),
      name: typeof f.name === 'string' && f.name.trim() ? f.name : 'PortalUang_Backup',
    }))
    .slice(0, 100);
};

export const downloadFromDrive = async (token: string, fileId: string) => {
  const auth = cleanToken(token);
  const id = typeof fileId === 'string' ? fileId.trim() : '';
  if (!id) throw new Error('File cadangan Google Drive tidak dipilih. Muat daftar cadangan lalu coba lagi.');
  const response = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`,
    { headers: { Authorization: `Bearer ${auth}` } },
    60000,
  );
  if (!response.ok) {
    throw driveError(response, 'Gagal mengunduh cadangan Google Drive. Periksa koneksi lalu coba lagi.');
  }
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BACKUP_BYTES) {
    throw new Error('File cadangan Google Drive terlalu besar, unduhan dibatalkan.');
  }
  const text = await response.text();
  if (text.length > MAX_BACKUP_BYTES) {
    throw new Error('File cadangan Google Drive terlalu besar, unduhan dibatalkan.');
  }
  return text;
};
