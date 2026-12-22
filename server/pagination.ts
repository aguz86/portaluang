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

export function parsePagination(query: any, defaultLimit = 50, maxLimit = 200): Pagination {
  const rawPage = query?.page;
  const rawLimit = query?.limit;
  const explicit = rawPage !== undefined || rawLimit !== undefined;
  const page = Math.max(1, Math.min(100000, Math.floor(Number(rawPage)) || 1));
  const limit = Math.max(1, Math.min(maxLimit, Math.floor(Number(rawLimit)) || defaultLimit));
  return { explicit, page, limit, offset: (page - 1) * limit };
}

export function paginate<T>(items: T[], p: Pagination): { items: T[]; total: number; page: number; limit: number; totalPages: number } {
  const total = items.length;
  if (!p.explicit) {
    return { items, total, page: 1, limit: total, totalPages: total ? 1 : 0 };
  }
  return {
    items: items.slice(p.offset, p.offset + p.limit),
    total,
    page: p.page,
    limit: p.limit,
    totalPages: Math.ceil(total / p.limit),
  };
}
