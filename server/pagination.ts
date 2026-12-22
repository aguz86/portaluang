// Pagination opt-in untuk endpoint admin.
//
// Kompatibilitas: tanpa query ?page / ?limit, endpoint lama tetap
// mengembalikan semua baris (konsumen lama menghitung dari array-nya).
// Dengan ?page=1&limit=50 (limit maks 200), respons hanya satu halaman
// plus metadata total/page/limit/totalPages, jadi admin tidak perlu
// mengunduh ribuan baris sekaligus saat pengguna bertambah.

export interface Pagination {
  /** true bila klien meminta halaman tertentu. */
  explicit: boolean;
  page: number;
  limit: number;
  offset: number;
}

/**
 * Angka halaman/limit hanya dari number finite atau string desimal
 * polos (fullwidth/zero-width salin-tempel dinormalisasi). Boolean,
 * null, hex ("0x10"), dan notasi ilmiah ("1e3") dari query rusak
 * tidak boleh berubah jadi halaman nyata. Query berulang
 * (?page=2&page=3, array dari Express) memakai nilai pertama.
 */
function plainInt(value: any): number | null {
  if (Array.isArray(value)) value = value[0];
  if (typeof value === 'number') {
    return Number.isFinite(value) ? Math.floor(value) : null;
  }
  if (typeof value !== 'string') return null;
  const text = value.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  if (!/^[+-]?\d+(?:[.,]0+)?$/.test(text)) return null;
  const n = Number(text.replace(',', '.'));
  return Number.isFinite(n) ? Math.floor(n) : null;
}

function present(value: any): boolean {
  if (Array.isArray(value)) value = value[0];
  if (value === undefined || value === null) return false;
  // ?page= kosong sama dengan tidak meminta halaman: konsumen lama
  // tetap menerima semua baris, bukan terpotong limit bawaan.
  if (typeof value === 'string' && value.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF\s]/g, '') === '') return false;
  return true;
}

export function parsePagination(query: any, defaultLimit = 50, maxLimit = 200): Pagination {
  const rawPage = query?.page;
  const rawLimit = query?.limit;
  const explicit = present(rawPage) || present(rawLimit);
  // Batas dari pemanggil yang rusak (NaN/0/negatif) tidak boleh
  // menghasilkan limit/offset NaN yang mengosongkan halaman.
  const safeMax = Math.max(1, plainInt(maxLimit) ?? 200);
  const safeDefault = Math.min(safeMax, Math.max(1, plainInt(defaultLimit) ?? 50));
  const parsedPage = plainInt(rawPage);
  const page = parsedPage === null ? 1 : Math.max(1, Math.min(100000, parsedPage));
  const parsedLimit = plainInt(rawLimit);
  const limit = parsedLimit === null || parsedLimit < 1
    ? safeDefault
    : Math.min(safeMax, parsedLimit);
  return { explicit, page, limit, offset: (page - 1) * limit };
}

export function paginate<T>(items: T[], p: Pagination): { items: T[]; total: number; page: number; limit: number; totalPages: number } {
  const list = Array.isArray(items) ? items : [];
  const total = list.length;
  // Objek pagination rusak (explicit "false" string truthy, limit NaN)
  // tidak boleh memotong daftar atau menghasilkan metadata NaN.
  if (!p || p.explicit !== true) {
    return { items: list, total, page: 1, limit: total, totalPages: total ? 1 : 0 };
  }
  const limit = Math.max(1, plainInt(p.limit) ?? 50);
  const totalPages = Math.ceil(total / limit);
  // Halaman melewati akhir (baris terhapus selagi admin membuka
  // halaman terakhir) dijepit ke halaman terakhir yang ada, bukan
  // tampil kosong dengan nomor halaman mustahil.
  const page = Math.max(1, Math.min(plainInt(p.page) ?? 1, Math.max(1, totalPages)));
  const offset = (page - 1) * limit;
  return {
    items: list.slice(offset, offset + limit),
    total,
    page,
    limit,
    totalPages,
  };
}
