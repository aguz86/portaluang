import { formatDateToDDMMYYYY_HHMM } from '../utils/format';
import { canonicalEmailKey, getCurrentAuthIdentity } from '../utils/auth';
import React, { useRef, useState } from 'react';
import { X, Download, Upload, RotateCcw, ShieldCheck, CheckCircle2, FileSpreadsheet, Printer } from 'lucide-react';


// --- CSV helpers: parser quoted-field, validasi, anti-dobel ---
const parseCSV = (text: string): string[][] => {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/)[0] || '';
  const delimiter = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [], field = '', inQuotes = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === delimiter) { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (ch !== '\r') field += ch;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
};

const txKey = (t: any) => [t?.date, String(t?.payee || '').trim().toLowerCase(), String(t?.category || '').trim().toLowerCase(), t?.accountId || '', Number(t?.amount), t?.type, String(t?.notes || '').trim().toLowerCase()].join('|');

const parseAmount = (raw: string): number => {
  const cleaned = raw.replace(/rp/gi, '').trim().replace(/\s/g, '');
  // Format Indonesia 1.000.000,50 atau internasional 1000000.50
  const normalized = /,\d{1,2}$/.test(cleaned) ? cleaned.replace(/\./g, '').replace(',', '.') : cleaned.replace(/,/g, '');
  return Math.abs(Number(normalized));
};

const parseDate = (raw: string): string | null => {
  const v = raw.trim();
  let y = 0, mo = 0, d = 0;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    [y, mo, d] = v.split('-').map(Number);
  } else {
    const m = v.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (!m) return null;
    d = Number(m[1]); mo = Number(m[2]); y = Number(m[3]);
  }
  // Tanggal mustahil (31/02, 2026-02-31) dulu lolos sebagai transaksi.
  if (y < 1900 || y > 2200) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

interface BackupModalProps {
  isOpen: boolean;
  onClose: () => void;
  fullData: any;
  onImportData: (importedData: any) => boolean | void;
  onResetData: () => void;
}

export const BackupModal: React.FC<BackupModalProps> = ({
  isOpen,
  onClose,
  fullData,
  onImportData,
  onResetData,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  // fullData adalah prop akun yang membuka modal; bila identitas sudah
  // berganti, ekspor/impor data basi akun lama wajib berhenti.
  const ownerStillCurrent = (): boolean => {
    const key = getCurrentAuthIdentity().key;
    return !!key && canonicalEmailKey(fullData?.ownerEmail) === key;
  };
  const rejectStaleOwner = (): boolean => {
    if (ownerStillCurrent()) return false;
    setSuccessMsg(null);
    setErrorMsg('Akun berubah, tindakan cadangan dibatalkan. Buka lagi dari akun yang sedang masuk.');
    return true;
  };

  const handleExportJSON = () => {
    if (rejectStaleOwner()) return;
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(fullData, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `Portal Uang_Backup_${formatDateToDDMMYYYY_HHMM()}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();

    setSuccessMsg('Cadangan JSON lengkap berhasil diunduh!');
    setTimeout(() => setSuccessMsg(null), 3000);
  };

  const handleExportCSV = () => {
    if (rejectStaleOwner()) return;
    const txs = fullData.transactions || [];
    const headers = ['ID', 'Tanggal', 'Penerima/Keterangan', 'Kategori', 'Subkategori', 'Rekening ID', 'Jumlah (IDR)', 'Jenis', 'Status', 'Catatan'];
    // Anti formula injection spreadsheet: payee/catatan berawalan
    // =/+/-/@ (dari impor CSV/JSON akun lain) dulu diekspor apa adanya
    // dan dieksekusi sebagai rumus saat dibuka di Excel/Sheets.
    const esc = (v: any) => {
      const raw = String(v ?? '');
      const safe = /^[\t\r ]*[=+\-@|%]/.test(raw) ? `'${raw}` : raw;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const rows = txs.map((t: any) =>
      [esc(t.id), t.date, esc(t.payee), esc(t.category), esc(t.subcategory), esc(t.accountId), t.amount, t.type, t.status, esc(t.notes)].join(',')
    );
    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `Portal Uang_SemuaTransaksi_GoogleSheets_${formatDateToDDMMYYYY_HHMM()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(link.href);
    setSuccessMsg('File CSV Google Sheets berhasil diunduh!');
    setTimeout(() => setSuccessMsg(null), 3000);
  };

  const handlePrint = () => {
    if (rejectStaleOwner()) return;
    import('../utils/pdfGenerator').then(({ generatePDF }) => {
      generatePDF('main-app-container', `Portal Uang_Backup_Report_${formatDateToDDMMYYYY_HHMM()}.pdf`);
    });
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileReader = new FileReader();
    const input = e.target;
    if (rejectStaleOwner()) { input.value = ''; return; }
    if (input.files && input.files[0]) {
      if (input.files[0].size > 25 * 1024 * 1024) {
        setErrorMsg('File cadangan terlalu besar, impor dibatalkan.');
        input.value = '';
        return;
      }
      fileReader.onerror = () => {
        setErrorMsg('Gagal membaca file cadangan. Silakan ulangi.');
        input.value = '';
      };
      fileReader.onabort = () => {
        setErrorMsg('Pembacaan file cadangan dibatalkan.');
        input.value = '';
      };
      fileReader.readAsText(input.files[0], 'UTF-8');
      fileReader.onload = (event) => {
        try {
          if (rejectStaleOwner()) return;
          const parsed = JSON.parse(event.target?.result as string);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) &&
              Array.isArray(parsed.accounts) && Array.isArray(parsed.transactions)) {
            // Impor bisa ditolak pemilik akun: jangan tampilkan sukses
            // palsu dan jangan tutup modal bila data tidak diterapkan.
            if (onImportData(parsed) === false) {
              setErrorMsg('Cadangan ditolak: milik akun lain, akun berubah, atau isi datanya rusak. Tidak ada data yang diganti.');
              return;
            }
            setSuccessMsg('Cadangan berhasil dipulihkan!');
            setTimeout(() => {
              setSuccessMsg(null);
              onClose();
            }, 1500);
          } else {
            setErrorMsg('Struktur file cadangan tidak valid: data akun dan transaksi harus berupa daftar.');
          }
        } catch {
          setErrorMsg('Gagal membaca file JSON. Pastikan file tersebut adalah file cadangan Portal Uang yang benar.');
        } finally {
          input.value = '';
        }
      };
    }
  };

  const handleCSVUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (rejectStaleOwner()) return;
    if (file.size > 25 * 1024 * 1024) {
      setErrorMsg('File tabel terlalu besar, impor dibatalkan.');
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setErrorMsg('Gagal membaca file tabel. Silakan ulangi.');
    reader.onabort = () => setErrorMsg('Pembacaan file tabel dibatalkan.');
    reader.readAsText(file, 'UTF-8');
    reader.onload = (event) => {
      try {
        if (rejectStaleOwner()) return;
        const rows = parseCSV(String(event.target?.result || ''));
        // Cap baris: file 25 MB bisa ratusan ribu baris dan membekukan
        // tab saat dedupe/impor; batas sama daftar impor JSON.
        if (rows.length > 100001) { setErrorMsg('File tabel terlalu banyak baris, impor dibatalkan.'); return; }
        if (rows.length < 2) { setErrorMsg('File CSV kosong atau hanya berisi header.'); return; }
        const header = rows[0].map((h) => h.trim().toLowerCase());
        const col = (...names: string[]) => header.findIndex((h) => names.includes(h));
        const idx = {
          id: col('id'), date: col('tanggal', 'date'), payee: col('penerima/keterangan', 'penerima', 'keterangan', 'payee'),
          category: col('kategori', 'category'), subcategory: col('subkategori', 'subcategory'),
          accountId: col('rekening id', 'accountid', 'rekening'), amount: col('jumlah (idr)', 'jumlah', 'amount', 'nominal'),
          type: col('jenis', 'type'), status: col('status'), notes: col('catatan', 'notes'),
        };
        if (idx.date < 0 || idx.amount < 0 || idx.type < 0) {
          setErrorMsg('Header CSV tidak dikenali. Wajib ada kolom Tanggal, Jumlah (IDR), dan Jenis.');
          return;
        }
        const accounts = fullData.accounts || [];
        if (!accounts.length) { setErrorMsg('Belum ada dompet/rekening. Buat dompet dulu sebelum memasukkan file tabel.'); return; }
        const existing = fullData.transactions || [];
        const seenIds = new Set(existing.map((t: any) => t.id));
        const seenKeys = new Set(existing.map(txKey));
        const added: any[] = [];
        let skippedDuplicate = 0, skippedInvalid = 0;
        rows.slice(1).forEach((r, i) => {
          const date = parseDate(r[idx.date] || '');
          const amount = parseAmount(r[idx.amount] || '');
          const rawType = (r[idx.type] || '').trim().toLowerCase();
          const type = ['income', 'pemasukan', 'masuk'].includes(rawType) ? 'income'
            : ['expense', 'pengeluaran', 'keluar'].includes(rawType) ? 'expense'
            : ['transfer', 'sinking_fund'].includes(rawType) ? rawType : null;
          if (!date || !amount || !Number.isFinite(amount) || amount > 1e15 || !type) { skippedInvalid++; return; }
          const rawAccount = idx.accountId >= 0 ? (r[idx.accountId] || '').trim() : '';
          const accountId = accounts.some((a: any) => a.id === rawAccount) ? rawAccount : accounts[0].id;
          const rawStatus = idx.status >= 0 ? (r[idx.status] || '').trim().toLowerCase() : '';
          const tx: any = {
            id: (idx.id >= 0 && (r[idx.id] || '').trim().slice(0, 500)) || `tx-csv-${Date.now()}-${i}`,
            date, amount, type, accountId,
            payee: ((idx.payee >= 0 && (r[idx.payee] || '').trim().slice(0, 500)) || 'Masukkan File CSV'),
            category: ((idx.category >= 0 && (r[idx.category] || '').trim().slice(0, 500)) || 'Lainnya'),
            subcategory: idx.subcategory >= 0 ? (r[idx.subcategory] || '').trim().slice(0, 500) || undefined : undefined,
            status: ['cleared', 'pending'].includes(rawStatus) ? rawStatus : 'cleared',
            notes: idx.notes >= 0 ? (r[idx.notes] || '').trim().slice(0, 10000) || undefined : undefined,
          };
          if (seenIds.has(tx.id) || seenKeys.has(txKey(tx))) { skippedDuplicate++; return; }
          seenIds.add(tx.id); seenKeys.add(txKey(tx)); added.push(tx);
        });
        if (existing.length + added.length > 100000) {
          setErrorMsg('Total transaksi melebihi batas impor, file tabel dibatalkan tanpa data berubah.');
          return;
        }
        if (added.length && onImportData({ transactions: [...existing, ...added] }) === false) {
          setErrorMsg('Akun berubah, impor file tabel dibatalkan.');
          return;
        }
        setErrorMsg(null);
        setSuccessMsg(`Masukkan file tabel selesai: ${added.length} transaksi ditambahkan, ${skippedDuplicate} dobel dilewati, ${skippedInvalid} baris tidak valid dilewati.`);
        setTimeout(() => setSuccessMsg(null), 6000);
      } catch {
        setErrorMsg('Gagal membaca file CSV. Pastikan formatnya sesuai unduh file Portal Uang.');
      }
    };
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
      <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl">
        <div className="bg-slate-50/80 border-b border-slate-100 p-5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#2563EB]" />
            <h3 className="font-bold text-slate-900 text-base">Cadangan &amp; Pengelolaan Data</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="w-11 h-11 shrink-0 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-4">
          <p className="text-xs text-slate-500 leading-relaxed">
            Portal Uang menyimpan data kamu secara aman di cloud &amp; browser. Kamu tetap bisa mengunduh cadangan file secara berkala di sini.
          </p>

          {successMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-xl text-xs flex items-center gap-2 font-semibold">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-semibold">{errorMsg}</div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={handleExportJSON}
              className="w-full py-3 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors shadow-sm"
            >
              <Download className="w-4 h-4" />
              <span>Unduh Cadangan Lengkap (file cadangan .JSON)</span>
            </button>

            <button
              type="button"
              onClick={handleExportCSV}
              className="w-full py-3 px-4 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold flex items-center justify-center gap-2 border border-emerald-200 transition-colors"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              <span>Unduh File Tabel Google Sheets (.CSV)</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="w-full py-3 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Printer className="w-4 h-4 text-[#2563EB]" />
              <span>Cetak / Simpan Laporan PDF</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full py-3 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Upload className="w-4 h-4 text-[#2563EB]" />
              <span>Pulihkan Cadangan (file cadangan .JSON)</span>
            </button>
            <input type="file" ref={fileInputRef} onChange={handleFileUpload} accept=".json" className="hidden" tabIndex={-1} aria-label="Pilih file cadangan (.JSON)" />

            <button
              type="button"
              onClick={() => csvInputRef.current?.click()}
              className="w-full py-3 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Upload className="w-4 h-4 text-emerald-600" />
              <span>Masukkan Transaksi (.CSV)</span>
            </button>
            <input type="file" ref={csvInputRef} onChange={handleCSVUpload} accept=".csv,text/csv" className="hidden" tabIndex={-1} aria-label="Pilih file transaksi (.CSV)" />

            <button
              type="button"
              onClick={() => {
                if (rejectStaleOwner()) return;
                onResetData();
                onClose();
              }}
              className="w-full py-3 px-4 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold flex items-center justify-center gap-2 border border-rose-200 transition-colors mt-3"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Hapus &amp; Reset Semua Data</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
