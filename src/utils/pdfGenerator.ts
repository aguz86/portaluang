import html2pdf from 'html2pdf.js';

/**
 * Unduh satu elemen dashboard sebagai PDF.
 * - Elemen tidak ditemukan = gagal jelas, BUKAN diam-diam menangkap seluruh
 *   body (sidebar/modal ikut terfoto, laporan jadi salah).
 * - Mengembalikan Promise agar pemanggil bisa menampilkan error; kegagalan
 *   lama tidak tertangani sama sekali.
 * - Nama berkas dibersihkan dari pemisah path/karakter kontrol dan selalu
 *   berakhiran .pdf.
 * - Skala html2canvas dibatasi lebar hasil ~1600px: skala 2 tetap di HP,
 *   tetapi dashboard desktop panjang tidak membuat canvas raksasa yang
 *   bisa menghabiskan memori tab.
 */
export const generatePDF = (elementId: string, filename: string): Promise<void> => {
  const element = document.getElementById(elementId);
  if (!element) {
    return Promise.reject(new Error('Bagian laporan tidak ditemukan di halaman. Muat ulang lalu coba lagi.'));
  }

  const safeName =
    String(filename ?? '')
      .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '_')
      .trim()
      .slice(0, 120) || 'Portal_Uang_Laporan.pdf';
  const finalName = /\.pdf$/i.test(safeName) ? safeName : `${safeName}.pdf`;

  const width = Math.max(1, element.scrollWidth || element.clientWidth || 800);
  const scale = Math.max(1, Math.min(2, 1600 / width));

  const opt = {
    margin: 0.4,
    filename: finalName,
    image: { type: 'jpeg' as const, quality: 0.98 },
    html2canvas: { scale, useCORS: true, logging: false },
    jsPDF: { unit: 'in', format: 'a4', orientation: 'portrait' },
  } as any;

  return Promise.resolve(html2pdf().set(opt).from(element).save());
};
