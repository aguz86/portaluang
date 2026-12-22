export interface GuideTopic {
  id: string;
  chapterNumber: number;
  title: string;
  category: 'Dasar Finansial' | 'Anggaran Berbasis Nol' | 'Tagihan & Arus Kas' | 'Pos Sinking Fund' | 'Pelunasan Utang' | 'Kekayaan & Aset' | 'Privasi & AI';
  readTimeMinutes: number;
  summary: string;
  content: string[];
  keyTakeaways: string[];
  actionableStep: string;
}

export const GUIDE_CHAPTERS: GuideTopic[] = [
  {
    id: 'ch-1',
    chapterNumber: 1,
    title: 'Memegang kendali atas keuanganmu',
    category: 'Dasar Finansial',
    readTimeMinutes: 4,
    summary: 'Mengapa pencatatan yang sadar dan sederhana membantumu memegang kendali atas uangmu.',
    content: [
      'Sebagian aplikasi keuangan bergantung pada koneksi bank otomatis yang dapat terputus, atau membuatmu sulit memahami ke mana uangmu pergi.',
      'Portal Uang menyimpan data yang kamu masukkan agar dapat kamu akses kembali saat masuk ke akunmu.',
      'Dengan mencatat transaksi secara sadar, kamu lebih mudah mengenali kebocoran kecil dan kebiasaan belanja impulsif sebelum menjadi masalah besar.'
    ],
    keyTakeaways: [
      'Biaya paket ditampilkan dengan jelas sebelum kamu membayar.',
      'Kamu tidak perlu memberikan kata sandi bankmu.',
      'Tampilan ringan dan mudah digunakan dari ponsel maupun komputer.'
    ],
    actionableStep: 'Buka menu Dompet, lalu catat saldo utamamu di bank atau dompet digital sebagai langkah awal.'
  },
  {
    id: 'ch-2',
    chapterNumber: 2,
    title: 'Menguasai anggaran Semua Uang Ada Tugasnya',
    category: 'Anggaran Berbasis Nol',
    readTimeMinutes: 5,
    summary: 'Cara menentukan tujuan setiap rupiah penghasilanmu hingga seluruhnya teralokasi.',
    content: [
      'Metode Semua Uang Ada Tugasnya bukan berarti saldo rekeningmu harus menjadi Rp0. Artinya, penggunaan setiap rupiah penghasilanmu sudah direncanakan sebelum bulan dimulai.',
      'Rumusnya: total pemasukan bulanan dikurangi tagihan tetap, pengeluaran tidak tetap, tabungan tujuan, pembayaran utang, investasi, dan tabungan lainnya sama dengan Rp0 yang belum dialokasikan.',
      'Jika masih ada dana yang belum dialokasikan, dana itu mudah terpakai untuk belanja impulsif tanpa terasa. Tentukan tujuannya, misalnya untuk investasi reksa dana atau dana darurat.'
    ],
    keyTakeaways: [
      'Pemasukan dikurangi pengeluaran, tabungan, dan pembayaran utang sama dengan Rp0 yang belum dialokasikan.',
      'Cegah kebocoran uang sebelum bulan berjalan.',
      'Tetap fleksibel: sesuaikan alokasi di tengah bulan jika ada prioritas mendesak.'
    ],
    actionableStep: 'Buka menu Anggaran dan atur alokasi hingga uang yang belum dialokasikan menjadi Rp0.'
  },
  {
    id: 'ch-3',
    chapterNumber: 3,
    title: 'Membangun tabungan untuk tujuan tertentu',
    category: 'Pos Sinking Fund',
    readTimeMinutes: 6,
    summary: 'Siapkan dana untuk pengeluaran tahunan seperti mudik Lebaran, servis kendaraan, dan pajak agar tidak terasa seperti keadaan darurat.',
    content: [
      'Pengeluaran tahunan seperti Mudik Lebaran Rp 6.000.000 atau servis besar kendaraan Rp 1.800.000 sering kali menguras tabungan jika dibayar sekaligus.',
      'Tabungan tujuan membantu dengan membagi kebutuhan besar menjadi setoran bulanan yang teratur (Rp6.000.000 dibagi 12 sama dengan Rp500.000 per bulan).',
      'Saat kebutuhan itu tiba, dananya sudah siap dan tidak mengganggu anggaran bulananmu.'
    ],
    keyTakeaways: [
      'Tabungan tujuan mengubah biaya besar yang dapat diperkirakan menjadi setoran bulanan yang lebih ringan.',
      'Target setoran bulanan dihitung dari target dana dikurangi tabungan saat ini, lalu dibagi sisa bulan.',
      'Simpan dana ini di tempat yang aman dan mudah dicairkan saat dibutuhkan.'
    ],
    actionableStep: 'Buka menu Tabungan, buat target seperti “Mudik Lebaran” atau “Servis Motor”, lalu tentukan tanggal targetnya.'
  },
  {
    id: 'ch-4',
    chapterNumber: 4,
    title: 'Strategi melunasi utang: bunga terbesar atau saldo terkecil terlebih dahulu',
    category: 'Pelunasan Utang',
    readTimeMinutes: 7,
    summary: 'Perbandingan antara cara yang paling hemat bunga dan cara yang memberi rasa berhasil lebih cepat.',
    content: [
      'Metode bunga terbesar terlebih dahulu mengurutkan utang dari bunga tertinggi. Cara ini biasanya menghemat total bunga paling banyak.',
      'Metode saldo terkecil terlebih dahulu mengurutkan utang dari saldo paling kecil. Melunasi utang kecil lebih cepat dapat memberi semangat untuk melanjutkan.',
      'Portal Uang membantumu membandingkan kedua cara tersebut berdasarkan data utang yang kamu masukkan.',
      'Jika kamu tidak memasukkan nominal pembayaran minimum, sistem dapat menggunakan perkiraan. Periksa kembali ketentuan bank atau pemberi pinjamanmu karena aturan setiap lembaga dapat berbeda.'
    ],
    keyTakeaways: [
      'Metode bunga terbesar terlebih dahulu biasanya menghemat bunga paling banyak.',
      'Metode saldo terkecil terlebih dahulu dapat membangun semangat karena utang kecil lebih cepat lunas.',
      'Kuncinya adalah konsisten dan membayar lebih pada utang yang menjadi prioritas.'
    ],
    actionableStep: 'Buka menu Dompet untuk melihat daftar utangmu dan menyusun rencana pelunasannya.'
  },
  {
    id: 'ch-5',
    chapterNumber: 5,
    title: 'Membagi gaji secara otomatis',
    category: 'Tagihan & Arus Kas',
    readTimeMinutes: 5,
    summary: 'Cara membagi gaji ke anggaran yang sudah ditentukan segera setelah gaji masuk.',
    content: [
      'Perencanaan gajian membantu mengurangi godaan belanja impulsif. Dengan aturan pembagian otomatis, gajimu langsung dialokasikan untuk tagihan, tabungan tujuan, dan kebutuhan lain.',
      'Contoh pada gaji Rp 8.500.000: Rp 2.400.000 untuk KPR, Rp 1.800.000 untuk Belanja Bulanan, Rp 1.000.000 untuk Reksadana Bibit, dan Rp 400.000 untuk Tabungan Tujuan Mudik.',
      'Membagi gaji segera setelah diterima membantu mencegah uang habis tanpa terasa.'
    ],
    keyTakeaways: [
      'Alokasikan gaji pada hari gajian, sebelum digunakan untuk belanja pilihan.',
      'Tetapkan nominal untuk tagihan penting dan persentase untuk investasi.',
      'Pantau pembagian gajimu melalui menu Gajian di Portal Uang.'
    ],
    actionableStep: 'Buka menu Gajian, atur jadwal gajian, lalu tentukan pembagian uangmu.'
  },
  {
    id: 'ch-6',
    chapterNumber: 6,
    title: 'Kalender tagihan agar terhindar dari denda keterlambatan',
    category: 'Tagihan & Arus Kas',
    readTimeMinutes: 4,
    summary: 'Hindari denda dan tagihan yang terlewat dengan kalender jatuh tempo yang jelas.',
    content: [
      'Denda keterlambatan dapat mengganggu arus uangmu. Portal Uang menampilkan tagihan bulanan berdasarkan tanggal jatuh tempo.',
      'Tandai tagihan sebagai “Lunas” untuk mencatat pembayarannya dan mengurangi saldo dompet yang kamu pilih.',
      'Periksa tagihan setiap minggu agar kamu tahu kapan pengeluaran besar akan terjadi dan saldo tetap terjaga.'
    ],
    keyTakeaways: [
      'Tanggal jatuh tempo membantu kamu melihat pembayaran yang akan datang.',
      'Menandai tagihan lunas akan mencatatnya ke riwayat transaksi.',
      'Bedakan tagihan yang dibayar otomatis dan manual agar tidak terbayar dua kali.'
    ],
    actionableStep: 'Periksa menu Tagihan, lalu tandai tagihan yang sudah dibayar sebagai lunas.'
  },
  {
    id: 'ch-7',
    chapterNumber: 7,
    title: 'Memantau kekayaan bersih dan aset',
    category: 'Kekayaan & Aset',
    readTimeMinutes: 6,
    summary: 'Pantau perubahan aset, utang, dan investasimu dari waktu ke waktu.',
    content: [
      'Kekayaan bersih adalah total aset, seperti saldo bank, deposito, investasi, dan rumah, dikurangi total utang, seperti kartu kredit, cicilan kendaraan, dan KPR.',
      'Pemasukan menunjukkan uang yang masuk, sedangkan kekayaan bersih menunjukkan selisih antara seluruh aset dan utangmu.',
      'Mencatat kekayaan bersih setiap bulan membantumu melihat perubahannya dari waktu ke waktu.'
    ],
    keyTakeaways: [
      'Fokuslah memperbesar selisih antara total aset dan total utang.',
      'Catat riwayat kekayaan bersih pada tanggal 1 setiap bulan.',
      'Hargai setiap kemajuan, misalnya saat kekayaan bersihmu mulai bernilai positif.'
    ],
    actionableStep: 'Buka menu Kekayaan, lalu catat nilai kekayaan bersihmu bulan ini.'
  },
  {
    id: 'ch-8',
    chapterNumber: 8,
    title: 'Privasi, cadangan data, dan asisten AI',
    category: 'Privasi & AI',
    readTimeMinutes: 5,
    summary: 'Cara membuat cadangan data, mengunduh laporan, dan menggunakan AI untuk memeriksa anggaranmu.',
    content: [
      'Unduh file cadangan data secara berkala dan simpan di tempat yang aman, misalnya Google Drive atau perangkatmu.',
      'Butuh bantuan memahami keuanganmu? Gunakan menu Tanya AI untuk membahas kebiasaan belanja, anggaran, dan strategi melunasi utang berdasarkan data yang kamu masukkan.',
      'Kamu juga dapat mengirim foto struk melalui bot Telegram, lalu mengonfirmasi kategori transaksinya sebelum disimpan.'
    ],
    keyTakeaways: [
      'Unduh file cadangan secara berkala agar datamu tetap aman.',
      'Pulihkan data dari file cadangan saat kamu membutuhkannya.',
      'Gunakan AI sebagai alat bantu, lalu tetap periksa hasilnya sebelum mengambil keputusan.'
    ],
    actionableStep: 'Buka menu Cadangkan Data untuk mengunduh file cadangan datamu.'
  }
];

