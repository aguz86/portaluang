import { ExportDateRangeModal } from "./ExportDateRangeModal";
import { CategoryIcon } from './FinanceIcon';
import { DataManagementModal } from "./DataManagementModal";
import { PinModal, hasStoredPin } from "./PinModal";
import { canonicalEmailKey, getCurrentAuthIdentity } from "../utils/auth";
import { UserFeedbackHost, userConfirm, userToast } from './UserFeedback';
import { encryptData, decryptData } from "../utils/crypto";
import { getDriveToken, uploadToDrive, listBackupFiles, downloadFromDrive } from "../utils/googleDrive";
import React, { useState, useRef } from 'react';
import { BudgetCategory, BudgetGroup, Transaction, budgetGroupLabel, formatRupiah } from '../types';
import { formatRpInput, parseRpInput, formatDateToDDMMYYYY_HHMM , jakartaMonthStr } from '../utils/format';
import {
  Calculator,
  Plus,
  Trash2,
  PenLine,
  CheckCircle2,
  AlertTriangle,
  Wand2,
  FileSpreadsheet,
  X,
} from 'lucide-react';

interface ZeroBasedBudgetViewProps {
  budgetCategories: BudgetCategory[];
  transactions: Transaction[];
  onUpdateCategory: (id: string, planned: number) => void;
  onEditCategoryDetail: (id: string, group: BudgetGroup, name: string, planned: number) => void;
  onBulkUpdateCategories: (updates: { id: string; planned: number }[]) => void;
  onAddCategory: (group: BudgetGroup, name: string, planned: number) => void;
  onDeleteCategory: (id: string) => void;
  unassignedCash: number;
  onRestoreBudget?: (budgetCategories: BudgetCategory[], transactions: Transaction[]) => void;
}

export const ZeroBasedBudgetView: React.FC<ZeroBasedBudgetViewProps> = ({
  budgetCategories,
  transactions,
  onUpdateCategory,
  onEditCategoryDetail,
  onBulkUpdateCategories,
  onAddCategory,
  onDeleteCategory,
  unassignedCash,
  onRestoreBudget,
}) => {
  const [newCatName, setNewCatName] = useState('');
  const [newCatGroup, setNewCatGroup] = useState<BudgetGroup>('Pengeluaran Variabel');
  const [newCatPlanned, setNewCatPlanned] = useState<string>('500.000');
  const [isAdding, setIsAdding] = useState(false);
  const [editingCat, setEditingCat] = useState<BudgetCategory | null>(null);
  const [editCatName, setEditCatName] = useState('');
  const [editCatGroup, setEditCatGroup] = useState<BudgetGroup>('Pengeluaran Variabel');
  const [editCatPlanned, setEditCatPlanned] = useState<string>('');
  const [isDataModalOpen, setIsDataModalOpen] = useState(false);
  const [isPinModalOpen, setIsPinModalOpen] = useState(false);
  const [pinMode, setPinMode] = useState<'setup' | 'verify'>('setup');
  const [pendingAction, setPendingAction] = useState<
    'print_pdf' | 'backup_local' | 'backup_drive' | 'restore_drive' | 'import_local' | null
  >(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const tempPinRef = useRef<string>('');
  const tempPinIdentityRef = useRef<string>('');
  const tempPinTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearTempPin = () => {
    tempPinRef.current = '';
    tempPinIdentityRef.current = '';
    if (tempPinTimerRef.current) { clearTimeout(tempPinTimerRef.current); tempPinTimerRef.current = null; }
  };

  const [exportModalConfig, setExportModalConfig] = useState<{ isOpen: boolean; type: 'pdf' | 'csv' }>({
    isOpen: false,
    type: 'csv',
  });
  const [printDateRange, setPrintDateRange] = useState<{ start: string; end: string } | null>(null);

  const handleDataAction = (
    action: 'print_pdf' | 'backup_local' | 'backup_drive' | 'restore_drive' | 'import_local'
  ) => {
    setIsDataModalOpen(false);
    if (action === 'print_pdf') {
      setExportModalConfig({ isOpen: true, type: 'pdf' });
      return;
    }

    setPendingAction(action);
    const hasPin = hasStoredPin();

    if ((action === 'import_local' || action === 'restore_drive') && !hasPin) {
      // Belum ber-PIN: buka setup PIN langsung (bukan toast buntu dengan
      // pendingAction basi). Aksi impor/pulihkan tidak diteruskan otomatis
      // sesudah setup karena PIN cadangan lama bisa berbeda; user ulangi
      // aksinya sesudah PIN tersimpan.
      setPendingAction(null);
      setPinMode('setup');
      setIsPinModalOpen(true);
      userToast('Buat PIN cadangan dulu, lalu ulangi impor/pemulihan.', 'warning');
      return;
    }

    if (!hasPin) setPinMode('setup');
    else setPinMode('verify');
    setIsPinModalOpen(true);
  };


  // Pulihkan cadangan ke state akun yang sedang masuk. Jalur lama menulis
  // kunci global portal_uang_* yang tidak dibaca dashboard mana pun:
  // restore terlihat sukses lalu reload, data tidak berubah, dan salinan
  // keuangan global tertinggal terbaca akun berikutnya. Sekarang hasil
  // dekripsi masuk state dashboard akun ini (tersimpan per akun + sync
  // cloud oleh DashboardApp), cadangan ber-owner akun lain ditolak, dan
  // kunci global yatim lama dibersihkan.
  const applyRestoredBudget = (decrypted: any): string => {
    const identity = getCurrentAuthIdentity();
    if (!identity.key) return 'Masuk dulu sebelum memulihkan cadangan.';
    // Entri null/primitif di dalam daftar dulu lolos cek array lalu
    // meledak di tengah restore (kategori terganti, transaksi belum).
    // Seluruh isi wajib objek polos sebelum apa pun diterapkan.
    const plainList = (value: unknown): boolean =>
      Array.isArray(value) && value.length <= 100000 &&
      value.every((x) => !!x && typeof x === 'object' && !Array.isArray(x));
    // Isi entri ikut divalidasi: kategori/transaksi {} atau amount
    // Infinity dulu lolos restore, membuat total NaN/Infinity lalu
    // tersimpan + ter-sync cloud. Owner bersarang akun lain/korup
    // juga ditolak, bukan hanya owner luar cadangan.
    const finiteNum = (v: unknown): boolean =>
      typeof v === 'number' && Number.isFinite(v);
    // Sama DashboardApp: finite 1e308 menjumlah jadi Infinity dan
    // nominal negatif membalik arti type/planned.
    const nonNegMoney = (v: unknown): boolean =>
      finiteNum(v) && (v as number) >= 0 && (v as number) <= 1e15;
    const reqStr = (v: unknown): boolean =>
      typeof v === 'string' && v.length <= 500 && !!v.trim();
    // Sama DashboardApp v22: alias dinormalkan + container rekursif,
    // varian owner_email/OwnerEmail/metadata.ownerEmail tidak lolos.
    const OWNER_ALIAS_KEYS = new Set(['owneremail', 'useremail', 'email', 'owner',
      'userid', 'accountemail', 'ownerid', 'customeremail', 'profileemail',
      'createdby', 'createdbyemail', 'accountowner', 'accountowneremail',
      'emailaddress', 'uid', 'authuid', 'memberemail', 'holderemail',
      'exportedby', 'exportedbyemail', 'authoremail', 'importedby',
      'uploadedby', 'creatoremail', 'loginemail', 'mail', 'ownedby',
      'belongsto', 'managedby', 'primaryemail']);
    const OWNER_CONTAINER_KEYS = new Set(['metadata', 'meta', 'info', 'data',
      'state', 'backup', 'export', 'source', 'author', 'member', 'customer',
      'holder', 'identity', 'session', 'auth', 'creator', 'uploader',
      'accountinfo', 'userinfo', 'profileinfo', 'ownerprofile', 'userdata',
      'accountdata', 'snapshot', 'payload', 'record', 'document', 'doc',
      'profile', 'account', 'user', 'ownerinfo', 'ownership', 'createdbyinfo',
      'context', 'principal', 'tenant', 'workspace', 'organization', 'org',
      'household', 'headers', 'claims', 'permissions', 'access', 'acl',
      'members', 'collaborators', 'editors', 'viewers', 'roles']);
    const normOwnerKey = (k: string): string => k.normalize('NFKC')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]/g, '');
    const nestedOwnerOk = (r: any, depth = 0): boolean => {
      if (!r || typeof r !== 'object' || Array.isArray(r) || depth > 3) return depth <= 3;
      // Paritas DashboardApp v24: container daftar-di-dalam-daftar dan
      // container string email dulu lolos restore anggaran.
      const containerOk = (v: any, d: number): boolean => {
        if (d > 3) return false;
        if (Array.isArray(v)) return v.every((x) => containerOk(x, d + 1));
        if (v && typeof v === 'object') return nestedOwnerOk(v, d);
        if (typeof v === 'string') {
          const ck = canonicalEmailKey(v);
          return !ck || ck === identity.key;
        }
        return v === null || v === undefined ||
          typeof v === 'number' || typeof v === 'boolean';
      };
      for (const k of Object.keys(r)) {
        if (r[k] === undefined) continue;
        const nk = normOwnerKey(k);
        if (OWNER_ALIAS_KEYS.has(nk)) {
          if (r[k] && typeof r[k] === 'object' && !Array.isArray(r[k])) {
            // Semua alias/id di objek owner wajib se-inbox, bukan
            // hanya yang pertama ditemukan.
            const vals = Object.entries(r[k])
              .filter(([ik]) => OWNER_ALIAS_KEYS.has(normOwnerKey(ik)) ||
                normOwnerKey(ik) === 'id')
              .map(([, iv]) => iv);
            if (!vals.length ||
                vals.some((v) => canonicalEmailKey(v) !== identity.key) ||
                !nestedOwnerOk(r[k], depth + 1)) return false;
          } else if (canonicalEmailKey(r[k]) !== identity.key) return false;
        } else if (OWNER_CONTAINER_KEYS.has(nk) &&
            !containerOk(r[k], depth + 1)) return false;
      }
      return true;
    };
    // Field owner/container wajib kecil terbatas: nama "metadata"
    // dulu membebaskan string/object raksasa dari cap ekstra.
    const ownerFieldBounded = (v: any, depth = 0): boolean => {
      if (depth > 3) return false;
      if (v === null || v === undefined || typeof v === 'boolean') return true;
      if (typeof v === 'number') return Number.isFinite(v);
      if (typeof v === 'string') return v.length <= 500;
      if (Array.isArray(v)) return v.length <= 20 &&
        v.every((x) => ownerFieldBounded(x, depth + 1));
      if (v && typeof v === 'object') {
        const keys = Object.keys(v);
        return keys.length <= 20 &&
          keys.every((k) => ownerFieldBounded(v[k], depth + 1));
      }
      return false;
    };
    const extraFieldsOk = (r: any, known: string[]): boolean =>
      Object.keys(r).every((k) =>
        (OWNER_ALIAS_KEYS.has(normOwnerKey(k)) ||
          OWNER_CONTAINER_KEYS.has(normOwnerKey(k)))
          ? ownerFieldBounded(r[k])
          : known.includes(k) || r[k] === undefined ||
            r[k] === null || typeof r[k] === 'boolean' ||
            (typeof r[k] === 'number' && Number.isFinite(r[k])) ||
            (typeof r[k] === 'string' && r[k].length <= 500));
    const validDateStr = (v: unknown): boolean => {
      if (typeof v !== 'string') return false;
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
      if (!m || +m[1] < 1900 || +m[1] > 2200) return false;
      const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
      return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 &&
        d.getUTCDate() === +m[3];
    };
    const categoryOk = (r: any): boolean => nestedOwnerOk(r) &&
      ['Pemasukan', 'Tagihan Tetap', 'Pengeluaran Variabel',
        'Pos Sinking Fund', 'Pelunasan Utang', 'Tabungan & Investasi'].includes(r.group) &&
      reqStr(r.name) && nonNegMoney(r.planned) &&
      (!('actual' in r) || r.actual === undefined || nonNegMoney(r.actual)) &&
      (!('icon' in r) || r.icon === undefined ||
        (typeof r.icon === 'string' && r.icon.length <= 100)) &&
      extraFieldsOk(r, ['id', 'group', 'name', 'planned', 'actual', 'icon']);
    const transactionOk = (r: any): boolean => nestedOwnerOk(r) &&
      validDateStr(r.date) && nonNegMoney(r.amount) &&
      ['expense', 'income', 'transfer', 'sinking_fund'].includes(r.type) &&
      reqStr(r.category) && reqStr(r.accountId) && reqStr(r.payee) &&
      (!('status' in r) || r.status === undefined ||
        ['cleared', 'pending'].includes(r.status)) &&
      // Paritas DashboardApp: tags/notes/subcategory/sinkingFundId
      // korup (object/string raksasa) dulu lolos restore anggaran
      // lalu crash render/ter-sync, padahal impor JSON menolaknya.
      (!('subcategory' in r) || r.subcategory === undefined ||
        (typeof r.subcategory === 'string' && r.subcategory.length <= 500)) &&
      (!('notes' in r) || r.notes === undefined ||
        (typeof r.notes === 'string' && r.notes.length <= 10000)) &&
      (!('sinkingFundId' in r) || r.sinkingFundId === undefined ||
        (typeof r.sinkingFundId === 'string' && r.sinkingFundId.length <= 500)) &&
      (!('tags' in r) || r.tags === undefined ||
        (Array.isArray(r.tags) && r.tags.length <= 100 &&
          r.tags.every((t: unknown) => typeof t === 'string' && t.length <= 100))) &&
      extraFieldsOk(r, ['id', 'date', 'amount', 'type', 'category', 'subcategory',
        'accountId', 'payee', 'notes', 'status', 'tags', 'sinkingFundId']);
    if (!decrypted || typeof decrypted !== 'object' || Array.isArray(decrypted) ||
        !plainList(decrypted.budgetCategories) || !plainList(decrypted.transactions) ||
        !decrypted.budgetCategories.every(categoryOk) ||
        !decrypted.transactions.every(transactionOk)) {
      return 'PIN salah atau format file rusak.';
    }
    // Owner hadir tetapi rusak/kosong bukan cadangan lama tanpa owner.
    if (!nestedOwnerOk(decrypted)) {
      return 'Cadangan ini milik akun lain, tidak dipulihkan ke akun ini.';
    }
    try {
      localStorage.removeItem('portal_uang_budget_categories');
      localStorage.removeItem('portal_uang_transactions');
    } catch { /* kunci yatim tidak terhapus, restore tetap jalan */ }
    if (onRestoreBudget) {
      onRestoreBudget(decrypted.budgetCategories, decrypted.transactions);
      return '';
    }
    try {
      const scopedKey = `auraledger_state_v1:${identity.key}`;
      let existing: any = {};
      try {
        const parsed = JSON.parse(localStorage.getItem(scopedKey) || 'null');
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) &&
            nestedOwnerOk(parsed)) existing = parsed;
      } catch { /* state lama korup: tulis hasil restore saja */ }
      const scopedValue = JSON.stringify({
        ...existing,
        ownerEmail: identity.email,
        budgetCategories: decrypted.budgetCategories,
        transactions: decrypted.transactions,
      });
      localStorage.setItem(scopedKey, scopedValue);
      if (localStorage.getItem(scopedKey) !== scopedValue) {
        return 'Gagal menyimpan hasil pemulihan ke akun ini.';
      }
    } catch {
      return 'Gagal menyimpan hasil pemulihan ke akun ini.';
    }
    window.location.reload();
    return '';
  };

  const handlePinSuccess = async (pin: string) => {
    setIsPinModalOpen(false);
    // PIN diverifikasi untuk akun ini; backup/restore async (Drive,
    // konfirmasi, pemilih file) tidak boleh diterapkan ke akun lain
    // bila identitas berganti di tengah jalan.
    const pinIdentityKey = getCurrentAuthIdentity().key;
    const identityStillSame = () => !!pinIdentityKey && getCurrentAuthIdentity().key === pinIdentityKey;
    if (!identityStillSame()) {
      userToast('Masuk dulu sebelum memakai PIN cadangan.', 'warning');
      setPendingAction(null);
      return;
    }
    // Tangkap + bersihkan pending sekarang: return awal jalur Drive
    // dulu meninggalkan pendingAction basi untuk PIN sukses berikutnya.
    const action = pendingAction;
    setPendingAction(null);
    const dataToBackup = {
      ownerEmail: getCurrentAuthIdentity().email,
      budgetCategories,
      transactions,
      timestamp: new Date().toISOString(),
    };

    if (action === 'backup_local') {
      const encrypted = encryptData(dataToBackup, pin);
      const blob = new Blob([encrypted], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `PortalUang_Backup_${formatDateToDDMMYYYY_HHMM()}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } else if (action === 'backup_drive') {
      try {
        const encrypted = encryptData(dataToBackup, pin);
        const token = await getDriveToken();
        if (!identityStillSame()) throw new Error('akun berubah');
        await uploadToDrive(token, encrypted, `PortalUang_Backup_${formatDateToDDMMYYYY_HHMM()}.json`);
        if (!identityStillSame()) {
          userToast('Akun berubah selama unggah, periksa cadangan di akun sebelumnya.', 'warning');
          return;
        }
        userToast('Cadangan berhasil disimpan ke Google Drive!', 'success');
      } catch (err) {
        console.error(err);
        userToast('Gagal menyimpan cadangan ke Google Drive. Pastikan kamu memberikan izin akses.', 'error');
      }
    } else if (action === 'restore_drive') {
      try {
        const token = await getDriveToken();
        const files = await listBackupFiles(token);
        if (files.length === 0) {
          userToast('Tidak ditemukan file cadangan Portal Uang di Google Drive kamu.', 'warning');
          return;
        }

        const latestFile = files[0];
        const restoreConfirmed = await userConfirm(
          `Cadangan terbaru ditemukan: ${latestFile.name}. Lanjutkan pemulihan data? Data saat ini akan diganti isi cadangan.`,
          { title: 'Pulihkan dari Google Drive', confirmLabel: 'Ya, pulihkan', danger: true },
        );
        if (!restoreConfirmed) return;
        if (!identityStillSame()) {
          userToast('Akun berubah, pemulihan dibatalkan.', 'warning');
          return;
        }

        const fileContent = await downloadFromDrive(token, latestFile.id);
        if (!identityStillSame()) {
          userToast('Akun berubah, pemulihan dibatalkan.', 'warning');
          return;
        }
        if (typeof fileContent !== 'string' || fileContent.length > 25 * 1024 * 1024) {
          userToast('File cadangan terlalu besar atau rusak, pemulihan dibatalkan.', 'error');
          return;
        }
        const decrypted = decryptData(fileContent, pin);

        const restoreError = applyRestoredBudget(decrypted);
        if (restoreError) userToast(restoreError, 'error');
        else userToast('Data berhasil dipulihkan ke akun ini!', 'success');
      } catch (err) {
        console.error(err);
        userToast('Gagal memulihkan data dari Google Drive.', 'error');
      }
    } else if (action === 'import_local') {
      // PIN sementara terikat akun yang memverifikasi dan kedaluwarsa
      // 2 menit: pemilih file yang dibatalkan tidak meninggalkan PIN
      // hidup di memori untuk dipakai impor berikutnya.
      clearTempPin();
      tempPinRef.current = pin;
      tempPinIdentityRef.current = pinIdentityKey;
      tempPinTimerRef.current = setTimeout(clearTempPin, 2 * 60 * 1000);
      if (fileInputRef.current) fileInputRef.current.click();
    }
  };

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) { clearTempPin(); return; }

    const pin = tempPinRef.current;
    const pinIdentityKey = tempPinIdentityRef.current;
    clearTempPin();

    if (!pin || !pinIdentityKey || getCurrentAuthIdentity().key !== pinIdentityKey) {
      userToast('Sesi PIN tidak valid, silakan ulangi.', 'error');
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      userToast('File cadangan terlalu besar, impor dibatalkan.', 'error');
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => userToast('Gagal membaca file cadangan. Silakan ulangi.', 'error');
    reader.onabort = () => userToast('Pembacaan file cadangan dibatalkan.', 'error');
    reader.onload = (event) => {
      try {
        // File dibaca async: akun bisa berganti selama membaca. Cadangan
        // lama tanpa ownerEmail yang didekripsi PIN akun A tidak boleh
        // diterapkan ke akun B yang kini masuk.
        if (getCurrentAuthIdentity().key !== pinIdentityKey) {
          userToast('Akun berubah, impor dibatalkan.', 'error');
          return;
        }
        const content = event.target?.result;
        if (typeof content !== 'string') throw new Error('isi file bukan teks');
        const decrypted = decryptData(content, pin);

        const restoreError = applyRestoredBudget(decrypted);
        if (restoreError) throw new Error(restoreError);
        userToast('Data berhasil dipulihkan ke akun ini!', 'success');
      } catch {
        userToast('Gagal memulihkan data. PIN mungkin salah atau file rusak.', 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const executePrint = (startDate: string, endDate: string) => {
    setPrintDateRange({ start: startDate, end: endDate });
    setTimeout(() => {
      import('../utils/pdfGenerator').then(({ generatePDF }) => {
        generatePDF('zero-based-budget-view', `Laporan_Anggaran_${formatDateToDDMMYYYY_HHMM()}.pdf`);
        setTimeout(() => setPrintDateRange(null), 500);
      });
    }, 300);
  };

  const executeExportGoogleSheets = (startDate: string, endDate: string) => {
    setPrintDateRange({ start: startDate, end: endDate });
    setTimeout(() => {
      exportGoogleSheetsInternal();
      setTimeout(() => setPrintDateRange(null), 500);
    }, 300);
  };

  const exportGoogleSheetsInternal = () => {
    // Ekspor anggaran dulu tanpa metadata pemilik dan tanpa cek
    // identitas: file akun A tidak bisa dibedakan dari akun B, dan
    // kategori ber-metadata owner asing dicuci jadi milik akun ini.
    const identity = getCurrentAuthIdentity();
    if (!identity.key || !identity.email) {
      userToast('Masuk dulu sebelum mengunduh file tabel anggaran.', 'warning');
      return;
    }
    const ownerAlias = new Set(['owneremail', 'useremail', 'email',
      'owner', 'userid', 'accountemail', 'ownerid', 'customeremail',
      'profileemail', 'createdby', 'exportedby', 'authoremail',
      'ownedby', 'belongsto', 'managedby', 'primaryemail', 'username',
      'namapemilik', 'pemilik', 'pengguna']);
    const normKey = (k: string) => k.normalize('NFKC').normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const foreignOwner = (v: any, depth = 0): boolean => {
      if (!v || typeof v !== 'object') return false;
      if (depth > 6) return true;
      if (Array.isArray(v)) return v.some((x) => foreignOwner(x, depth + 1));
      return Object.entries(v).some(([k, value]) => {
        if (value === undefined) return false;
        if (ownerAlias.has(normKey(k))) {
          if (value && typeof value === 'object') return foreignOwner(value, depth + 1);
          return canonicalEmailKey(String(value ?? '')) !== identity.key;
        }
        return !!value && typeof value === 'object' &&
          foreignOwner(value, depth + 1);
      });
    };
    if (budgetCategories.some((c) => foreignOwner(c)) ||
        budgetCategories.some((c) => !Number.isFinite(Number(c.planned)))) {
      userToast('Ada kategori ber-metadata pemilik akun lain atau nominal rusak, unduhan dibatalkan.', 'warning');
      return;
    }
    const headers = ['Kelompok Kategori', 'Nama Anggaran', 'Rencana (IDR)', 'Sudah Terpakai (IDR)', 'Sisa Anggaran (IDR)', 'Owner Email'];
    const rows = budgetCategories.map((c) => {
      const actual = getActualForCategory(c.name);
      const remaining = c.planned - actual;
      const esc = (v: any) => {
        const text = String(v ?? '');
        const safe = /^[\t\r ]*[=+\-@|%]/.test(text) ? `'${text}` : text;
        return `"${safe.replace(/"/g, '""')}"`;
      };
      return [esc(c.group), esc(c.name), Number(c.planned), actual, remaining, esc(identity.email)].join(',');
    });

    // Blob, bukan data URI encodeURI: nama kategori ber-# dulu
    // memotong isi file di tengah baris.
    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `Portal Uang_AnggaranBerbasisNol_GoogleSheets_${formatDateToDDMMYYYY_HHMM()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(link.href);
  };

  const GROUPS: BudgetGroup[] = [
    'Pemasukan',
    'Tagihan Tetap',
    'Pengeluaran Variabel',
    'Pos Sinking Fund',
    'Pelunasan Utang',
    'Tabungan & Investasi',
  ];

  const currentMonth = jakartaMonthStr();
  const effectiveTransactions = printDateRange
    ? transactions.filter((t) => t.date >= printDateRange.start && t.date <= printDateRange.end)
    : transactions;

  const monthTransactions = printDateRange
    ? effectiveTransactions
    : transactions.filter((t) => t.date?.startsWith(currentMonth));

  const getActualForCategory = (catName: string) => {
    return monthTransactions
      .filter((t) => t.category === catName && t.type === 'expense')
      .reduce((sum, t) => sum + t.amount, 0);
  };

  const getActualIncomeForCategory = (catName: string) => {
    return monthTransactions
      .filter((t) => t.category === catName && t.type === 'income')
      .reduce((sum, t) => sum + t.amount, 0);
  };

  const totalPlannedIncome = budgetCategories
    .filter((c) => c.group === 'Pemasukan')
    .reduce((sum, c) => sum + c.planned, 0);

  const totalPlannedAllocations = budgetCategories
    .filter((c) => c.group !== 'Pemasukan')
    .reduce((sum, c) => sum + c.planned, 0);

  const handleCreateCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    onAddCategory(newCatGroup, newCatName.trim(), parseRpInput(newCatPlanned) || 0);
    setNewCatName('');
    setIsAdding(false);
  };

  const handleEditCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCat || !editCatName.trim()) return;
    onEditCategoryDetail(editingCat.id, editCatGroup, editCatName.trim(), parseRpInput(editCatPlanned) || 0);
    setEditingCat(null);
  };

  const openEditModal = (cat: BudgetCategory) => {
    setEditingCat(cat);
    setEditCatName(cat.name);
    setEditCatGroup(cat.group);
    setEditCatPlanned(cat.planned.toString());
  };

  const handleApplyPreset = () => {
    if (totalPlannedIncome <= 0) return;
    const needs = totalPlannedIncome * 0.5;
    const wants = totalPlannedIncome * 0.3;
    const savings = totalPlannedIncome * 0.2;

    const updates: { id: string; planned: number }[] = [];

    const fixedList = budgetCategories.filter((c) => c.group === 'Tagihan Tetap');
    if (fixedList.length) {
      const share = needs / fixedList.length;
      fixedList.forEach((c) => updates.push({ id: c.id, planned: Math.floor(share) }));
    }

    const varList = budgetCategories.filter((c) => c.group === 'Pengeluaran Variabel');
    if (varList.length) {
      const share = wants / varList.length;
      varList.forEach((c) => updates.push({ id: c.id, planned: Math.floor(share) }));
    }

    const savList = budgetCategories.filter(
      (c) =>
        c.group === 'Tabungan & Investasi' ||
        c.group === 'Pos Sinking Fund' ||
        c.group === 'Pelunasan Utang'
    );
    if (savList.length) {
      const share = savings / savList.length;
      savList.forEach((c) => updates.push({ id: c.id, planned: Math.floor(share) }));
    }

    if (updates.length > 0) onBulkUpdateCategories(updates);
  };

  return (
    <>
      <UserFeedbackHost />
      <ExportDateRangeModal
        isOpen={exportModalConfig.isOpen}
        onClose={() => setExportModalConfig({ ...exportModalConfig, isOpen: false })}
        onConfirm={exportModalConfig.type === 'pdf' ? executePrint : executeExportGoogleSheets}
        transactions={transactions}
        exportType={exportModalConfig.type}
      />

      <div id="zero-based-budget-view" className="space-y-6 animate-fadeIn">
        {/* Zero-Based Master Equation Banner */}
        <div
          className={`p-5 sm:p-6 rounded-3xl border shadow-[0_2px_10px_rgba(15,23,42,0.03)] transition-all ${
            Math.abs(unassignedCash) < 1
              ? 'bg-emerald-50/70 border-emerald-200'
              : unassignedCash > 0
              ? 'bg-white border-slate-200/80'
              : 'bg-rose-50/70 border-rose-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-6">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <Calculator className="w-5 h-5 text-[#2563EB]" />
                <h2 className="font-extrabold text-xl text-slate-900">Anggaran Berbasis Nol</h2>
              </div>
              <p className="text-xs text-slate-600 max-w-2xl">
                Beri tugas pada setiap Rupiah pemasukan ke amplop tagihan, pengeluaran, tabungan, atau investasi hingga sisa dana belum dialokasikan bernilai Rp 0.
              </p>
            </div>

            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="bg-slate-50 border border-slate-200 px-4 py-2.5 rounded-2xl text-center">
                <div className="text-[11px] text-slate-700 font-semibold uppercase">Pemasukan</div>
                <div className="text-base font-extrabold font-mono text-emerald-600 tabular-nums">
                  {formatRupiah(totalPlannedIncome)}
                </div>
              </div>

              <span className="text-slate-600 font-bold">-</span>

              <div className="bg-slate-50 border border-slate-200 px-4 py-2.5 rounded-2xl text-center">
                <div className="text-[11px] text-slate-700 font-semibold uppercase">Dialokasikan</div>
                <div className="text-base font-extrabold font-mono text-[#2563EB] tabular-nums">
                  {formatRupiah(totalPlannedAllocations)}
                </div>
              </div>

              <span className="text-slate-600 font-bold">=</span>

              <div
                className={`px-4 py-2.5 rounded-2xl text-center border font-mono font-bold tabular-nums ${
                  Math.abs(unassignedCash) < 1
                    ? 'bg-emerald-100/80 border-emerald-300 text-emerald-800'
                    : unassignedCash > 0
                    ? 'bg-blue-50 border-blue-200 text-[#1D4ED8]'
                    : 'bg-rose-100/80 border-rose-300 text-rose-800'
                }`}
              >
                <div className="text-[10px] opacity-80 font-sans font-semibold uppercase">Sisa Belum Dialokasi</div>
                <div className="text-lg font-extrabold">
                  {unassignedCash > 0 ? `+${formatRupiah(unassignedCash)}` : formatRupiah(unassignedCash)}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-slate-200/70 flex flex-wrap items-center justify-between text-xs gap-3">
            <div className="flex items-center gap-2">
              {Math.abs(unassignedCash) < 1 ? (
                <span className="flex items-center gap-1.5 text-emerald-700 font-semibold">
                  <CheckCircle2 className="w-4 h-4" /> Anggaran Berbasis Nol Sempurna! Seluruh gaji memiliki pos tugas.
                </span>
              ) : unassignedCash > 0 ? (
                <span className="flex items-center gap-1.5 text-[#2563EB] font-semibold">
                  <AlertTriangle className="w-4 h-4" /> Masih ada {formatRupiah(unassignedCash)} yang siap dialokasikan.
                </span>
              ) : (
                <span className="flex items-center gap-1.5 text-rose-700 font-semibold">
                  <AlertTriangle className="w-4 h-4" /> Alokasi melebihi pemasukan sebesar {formatRupiah(Math.abs(unassignedCash))}.
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setIsDataModalOpen(true)}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>Unduh File / Cadangan</span>
              </button>

              <button
                type="button"
                onClick={handleApplyPreset}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-[#2563EB] font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>Otomatis 50/30/20</span>
              </button>

              <button
                type="button"
                onClick={() => setIsAdding(!isAdding)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold flex items-center gap-1.5 transition-colors shadow-sm shadow-blue-600/20 whitespace-nowrap"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                <span>Tambah Pos</span>
              </button>
            </div>
          </div>
        </div>

        {/* Add Category Modal */}
        {isAdding && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-fadeIn">
            <form
              onSubmit={handleCreateCategory}
              className="bg-white border border-slate-200 p-6 rounded-3xl space-y-5 shadow-2xl w-full max-w-md"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-slate-900 text-lg">Buat Jenis Anggaran Baru</h3>
                <button
                  type="button"
                  onClick={() => setIsAdding(false)}
                  className="w-11 h-11 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-4">
                <div>
                  <label htmlFor="zb-field-1" className="text-xs font-semibold text-slate-600 block mb-1.5">Kelompok Anggaran</label>
                  <select id="zb-field-1"
                    value={newCatGroup}
                    onChange={(e) => setNewCatGroup(e.target.value as BudgetGroup)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  >
                    {GROUPS.map((g) => (
                      <option key={g} value={g}>
                        {budgetGroupLabel(g)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="zb-field-2" className="text-xs font-semibold text-slate-600 block mb-1.5">Nama Jenis Anggaran</label>
                  <input id="zb-field-2"
                    type="text"
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    placeholder="misal: Belanja Bulanan, Transportasi, Gym"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="zb-field-3" className="text-xs font-semibold text-slate-600 block mb-1.5">Nominal Anggaran (Rp)</label>
                  <input id="zb-field-3"
                    type="text"
                    inputMode="numeric"
                    value={newCatPlanned}
                    onChange={(e) => setNewCatPlanned(formatRpInput(e.target.value))}
                    placeholder="500.000"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-mono text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                    required
                  />
                </div>
              </div>
              <div className="sheet-actions flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAdding(false)}
                  className="flex-1 py-3 px-4 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold hover:bg-slate-200 transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 py-3 px-4 rounded-xl bg-[#2563EB] text-white text-sm font-bold hover:bg-[#1D4ED8] transition-colors shadow-sm"
                >
                  Simpan
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Edit Category Modal */}
        {editingCat && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-fadeIn">
            <form
              onSubmit={handleEditCategory}
              className="bg-white border border-slate-200 p-6 rounded-3xl space-y-5 shadow-2xl w-full max-w-md"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-slate-900 text-lg">Edit Jenis Anggaran</h3>
                <button
                  type="button"
                  onClick={() => setEditingCat(null)}
                  className="w-11 h-11 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-4">
                <div>
                  <label htmlFor="zb-field-4" className="text-xs font-semibold text-slate-600 block mb-1.5">Kelompok Anggaran</label>
                  <select id="zb-field-4"
                    value={editCatGroup}
                    onChange={(e) => setEditCatGroup(e.target.value as BudgetGroup)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  >
                    {GROUPS.map((g) => (
                      <option key={g} value={g}>
                        {budgetGroupLabel(g)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="zb-field-5" className="text-xs font-semibold text-slate-600 block mb-1.5">Nama Anggaran</label>
                  <input id="zb-field-5"
                    type="text"
                    value={editCatName}
                    onChange={(e) => setEditCatName(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="zb-field-6" className="text-xs font-semibold text-slate-600 block mb-1.5">Nominal Anggaran (Rp)</label>
                  <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 focus-within:bg-white focus-within:border-[#2563EB]">
                    <span className="text-slate-600 mr-2 text-sm font-mono">Rp</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={formatRpInput(parseRpInput(editCatPlanned))}
                      onChange={(e) => setEditCatPlanned(e.target.value)}
                      placeholder="0"
                      className="w-full bg-transparent text-sm font-mono text-slate-900 focus:outline-none"
                      required
                    />
                  </div>
                </div>
              </div>
              <div className="sheet-actions flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingCat(null)}
                  className="flex-1 py-3 px-4 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold hover:bg-slate-200 transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 py-3 px-4 rounded-xl bg-[#2563EB] text-white text-sm font-bold hover:bg-[#1D4ED8] transition-colors shadow-sm"
                >
                  Simpan
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Budget Groups */}
        <div className="space-y-5">
          {GROUPS.map((group) => {
            const groupCategories = budgetCategories.filter((c) => c.group === group);
            const isIncomeGroup = group === 'Pemasukan';

            const groupTotalPlanned = groupCategories.reduce((sum, c) => sum + c.planned, 0);
            const groupTotalActual = groupCategories.reduce(
              (sum, c) => sum + (isIncomeGroup ? getActualIncomeForCategory(c.name) : getActualForCategory(c.name)),
              0
            );

            if (groupCategories.length === 0) return null;

            return (
              <div
                key={group}
                className="bg-white border border-slate-200/80 rounded-3xl overflow-hidden shadow-[0_2px_10px_rgba(15,23,42,0.03)]"
              >
                <div className="bg-slate-50/80 border-b border-slate-200/70 px-5 py-4 flex items-center justify-between flex-wrap gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="font-bold text-slate-900 text-base">{budgetGroupLabel(group)}</span>
                    <span className="text-xs text-[#2563EB] bg-blue-50 px-2.5 py-0.5 rounded-full font-semibold">
                      {groupCategories.length} jenis
                    </span>
                  </div>

                  <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
                    <div>
                      <span className="text-slate-700 mr-1.5">Rencana:</span>
                      <span className="font-bold text-[#2563EB]">{formatRupiah(groupTotalPlanned)}</span>
                    </div>
                    <div>
                      <span className="text-slate-700 mr-1.5">Realisasi:</span>
                      <span className={`font-bold ${isIncomeGroup ? 'text-emerald-600' : 'text-slate-900'}`}>
                        {formatRupiah(groupTotalActual)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="divide-y divide-slate-100">
                  {groupCategories.map((cat) => {
                    const actual = isIncomeGroup
                      ? getActualIncomeForCategory(cat.name)
                      : getActualForCategory(cat.name);
                    const percent = cat.planned > 0 ? Math.min(Math.round((actual / cat.planned) * 100), 200) : 0;
                    const isOver = !isIncomeGroup && actual > cat.planned;

                    return (
                      <div
                        key={cat.id}
                        className="p-4 sm:px-5 hover:bg-slate-50/70 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between mb-1.5 gap-2">
                            <span className="flex items-center gap-2.5 min-w-0">
                              <CategoryIcon category={cat.name} group={cat.group} size="sm" />
                              <span className="font-semibold text-slate-900 text-sm truncate">{cat.name}</span>
                            </span>
                            <span className="text-xs font-mono text-slate-700 tabular-nums shrink-0">
                              {formatRupiah(actual)} / {formatRupiah(cat.planned)} ({percent}%)
                            </span>
                          </div>

                          {!isIncomeGroup && (
                            <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${
                                  isOver ? 'bg-rose-500' : percent > 85 ? 'bg-amber-500' : 'bg-[#2563EB]'
                                }`}
                                style={{ width: `${Math.min(percent, 100)}%` }}
                              />
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 focus-within:border-[#2563EB] focus-within:bg-white rounded-xl px-3 py-1.5">
                            <span className="text-slate-600 text-xs font-mono">Rp</span>
                            <input
                              type="text"
                              inputMode="numeric"
                              aria-label={`Rencana anggaran ${cat.name} (Rp)`}
                              value={formatRpInput(cat.planned)}
                              onChange={(e) => onUpdateCategory(cat.id, parseRpInput(e.target.value))}
                              className="w-28 bg-transparent text-xs text-slate-900 font-mono font-bold text-right focus:outline-none tabular-nums"
                            />
                          </div>

                          <button
                            type="button"
                            onClick={() => openEditModal(cat)}
                            className="w-11 h-11 inline-flex items-center justify-center text-slate-600 hover:text-[#2563EB] hover:bg-blue-50 rounded-xl transition-colors"
                            title="Edit Jenis Anggaran"
                            aria-label={`Ubah pos ${cat.name}`}
                          >
                            <PenLine className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteCategory(cat.id)}
                            className="w-11 h-11 inline-flex items-center justify-center text-slate-600 hover:text-rose-700 hover:bg-rose-50 rounded-xl transition-colors"
                            title="Hapus Jenis Anggaran"
                            aria-label={`Hapus pos ${cat.name}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <input type="file" accept=".json" ref={fileInputRef} onChange={handleFileImport} onCancel={clearTempPin} className="hidden" tabIndex={-1} aria-label="Pilih file cadangan anggaran (.JSON)" />

      <DataManagementModal
        isOpen={isDataModalOpen}
        onClose={() => setIsDataModalOpen(false)}
        onAction={handleDataAction}
      />

      <PinModal
        isOpen={isPinModalOpen}
        onClose={() => { setIsPinModalOpen(false); setPendingAction(null); clearTempPin(); }}
        onSuccess={handlePinSuccess}
        mode={pinMode}
      />
    </>
  );
};
