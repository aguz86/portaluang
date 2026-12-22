import html2pdf from 'html2pdf.js';

/**
 * Unduh satu elemen dashboard sebagai PDF.
 * - Elemen tidak ditemukan / kosong = gagal jelas, BUKAN diam-diam menangkap
 *   seluruh body (sidebar/modal ikut terfoto, laporan jadi salah).
 * - Mengembalikan Promise agar pemanggil bisa menampilkan error; kegagalan
 *   sinkron html2pdf juga jadi rejected promise, bukan throw lepas.
 * - Nama berkas dibersihkan (NFKC, pemisah path/kontrol, titik/spasi tepi,
 *   nama tersembunyi ".pdf", potong per code point) dan selalu .pdf.
 * - Skala html2canvas dibatasi lebar hasil ~1600px DAN tinggi canvas
 *   ~12000px: dashboard desktop sangat panjang tidak membuat canvas
 *   raksasa yang menghabiskan memori tab / melewati batas canvas browser
 *   (hasil kosong). Skala boleh turun di bawah 1 untuk halaman raksasa.
 * - Klik dobel pada elemen yang sama ditolak selama proses berjalan agar
 *   tidak ada dua unduhan/canvas bersamaan.
 */
export const cleanPdfFilename = (filename: unknown): string => {
  const cleaned = String(filename ?? '')
    .normalize('NFKC')
    .replace(/[\\/:*?"<>|\p{Cc}\p{Cf}]/gu, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[. ]+$/, '');
  const capped = Array.from(cleaned).slice(0, 120).join('').replace(/[. ]+$/, '');
  if (!capped || /^pdf$/i.test(capped)) return 'Portal_Uang_Laporan.pdf';
  return /\.pdf$/i.test(capped) ? capped : `${capped}.pdf`;
};

export const pdfCanvasScale = (width: unknown, height: unknown): number => {
  const w = Number(width);
  const h = Number(height);
  const safeW = Number.isFinite(w) && w > 0 ? w : 800;
  const safeH = Number.isFinite(h) && h > 0 ? h : safeW;
  return Math.max(0.25, Math.min(2, 1600 / safeW, 12000 / safeH));
};

const inFlight = new Set<string>();

export const generatePDF = (elementId: string, filename: string): Promise<void> => {
  const id = typeof elementId === 'string' ? elementId.trim() : '';
  const element = id ? document.getElementById(id) : null;
  if (!element) {
    return Promise.reject(new Error('Bagian laporan tidak ditemukan di halaman. Muat ulang lalu coba lagi.'));
  }
  const width = element.scrollWidth || element.clientWidth || 0;
  const height = element.scrollHeight || element.clientHeight || 0;
  if (!(width > 0) || !(height > 0)) {
    return Promise.reject(new Error('Bagian laporan sedang tidak tampil, jadi belum bisa dibuat PDF. Tampilkan dulu lalu coba lagi.'));
  }
  if (inFlight.has(id)) {
    return Promise.reject(new Error('PDF laporan ini sedang dibuat. Tunggu sampai selesai.'));
  }
  inFlight.add(id);

  const opt = {
    margin: 0.4,
    filename: cleanPdfFilename(filename),
    image: { type: 'jpeg' as const, quality: 0.98 },
    html2canvas: { scale: pdfCanvasScale(width, height), useCORS: true, logging: false },
    jsPDF: { unit: 'in', format: 'a4', orientation: 'portrait' },
  } as any;

  let result: Promise<void>;
  try {
    result = Promise.resolve(html2pdf().set(opt).from(element).save());
  } catch (err) {
    inFlight.delete(id);
    return Promise.reject(err instanceof Error ? err : new Error('Gagal membuat PDF. Coba lagi.'));
  }
  return result.finally(() => inFlight.delete(id));
};
