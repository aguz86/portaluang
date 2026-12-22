import React, { useState, useRef, useId, useEffect } from 'react';
import { SinkingFund, Account, formatRupiah } from '../types';
import { formatRpInput, parseRpInput } from '../utils/format';
import { Target, Plus, Trash2, ArrowUpRight, ArrowDownLeft, Calendar, Pencil, X } from 'lucide-react';


const cleanText=(v:unknown,cap=120):string=>typeof v==='string'?Array.from(v.normalize('NFKC').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,'')).slice(0,cap).join('').trim():'';
const cleanAmount=(v:unknown):number=>{
  if(typeof v==='number')return Number.isFinite(v)?v:0;
  if(typeof v!=='string')return 0;
  const t=v.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g,'').trim().replace(/^(rp|idr)\s*/i,'').replace(/,00$/,'');
  if(!/^-?\d{1,3}(\.\d{3})+$/.test(t)&&!/^-?\d+(\.\d+)?$/.test(t))return 0;
  const n=Number(t.replace(/\.(?=\d{3}(\D|$))/g,''));
  return Number.isFinite(n)?n:0;
};
const validDate=(v:unknown):string=>{const t=cleanText(v,10);const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(t);if(!m)return '';const d=new Date(Date.UTC(+m[1],+m[2]-1,+m[3]));return d.getUTCFullYear()===+m[1]&&d.getUTCMonth()===+m[2]-1&&d.getUTCDate()===+m[3]?t:'';};
const todayJakarta=():string=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const fmtDate=(t:string):string=>{if(!t)return '-';const[y,m,d]=t.split('-').map(Number);return new Intl.DateTimeFormat('id-ID',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(Date.UTC(y,m-1,d)));};

interface SinkingFundsViewProps {
  sinkingFunds: SinkingFund[];
  accounts: Account[];
  onAddSinkingFund: (fund: Omit<SinkingFund, 'id'>) => void;
  // Opsional agar pemanggil lama tidak crash; koordinator wajib
  // memasang handler ini di DashboardApp agar Ubah benar tersimpan.
  onUpdateSinkingFund?: (id: string, patch: Partial<SinkingFund>) => void;
  onDeposit: (id: string, amount: number, accountId: string) => void;
  onWithdraw: (id: string, amount: number, accountId: string) => void;
  onDeleteSinkingFund: (id: string) => void;
}

export const SinkingFundsView: React.FC<SinkingFundsViewProps> = ({
  sinkingFunds,
  accounts,
  onAddSinkingFund,
  onUpdateSinkingFund,
  onDeposit,
  onWithdraw,
  onDeleteSinkingFund,
}) => {
  const uid=useId().replace(/:/g,'');
  const funds=(Array.isArray(sinkingFunds)?sinkingFunds:[]).filter((f:any)=>f&&typeof f==='object'&&cleanText(f.id,80)).filter((f:any,i:number,a:any[])=>a.findIndex((x:any)=>cleanText(x.id,80)===cleanText(f.id,80))===i).map((f:any)=>{const target=Math.max(0,cleanAmount(f.targetAmount));const current=Math.max(0,cleanAmount(f.currentAmount));const td=validDate(f.targetDate);let monthly=Math.max(0,cleanAmount(f.monthlyContrib));if(!monthly&&target>current&&td){const months=Math.max(1,Math.ceil((Date.parse(td)-Date.parse(todayJakarta()))/86400000/30));monthly=Math.round((target-current)/months);}return{...f,id:cleanText(f.id,80),name:cleanText(f.name)||'Target Tabungan',category:cleanText(f.category,60)||'Dana Tabungan Terencana',notes:cleanText(f.notes,200),targetAmount:target,currentAmount:current,targetDate:td,monthlyContrib:monthly};});
  const cleanAccounts=(Array.isArray(accounts)?accounts:[]).filter((a:any)=>a&&typeof a==='object'&&cleanText(a.id,80)).map((a:any)=>({...a,id:cleanText(a.id,80),name:cleanText(a.name)||'Rekening',balance:cleanAmount(a.balance),category:cleanText(a.category,40).toLowerCase()}));
  const [isAdding, setIsAdding] = useState(false);
  const [formError,setFormError]=useState('');
  const [actionError,setActionError]=useState('');
  const [confirmDeleteId,setConfirmDeleteId]=useState('');
  const busyRef=useRef(false);
  const [selectedFundForAction, setSelectedFundForAction] = useState<{
    id: string;
    mode: 'deposit' | 'withdraw';
  } | null>(null);
  const [actionAmount, setActionAmount] = useState('500.000');
  const [selectedAccountId, setSelectedAccountId] = useState('');

  const assetAccounts = cleanAccounts.filter((a) => a.category === 'asset');

  const [name, setName] = useState('');
  const [targetAmount, setTargetAmount] = useState('15.000.000');
  const [currentAmount, setCurrentAmount] = useState('3.500.000');
  const [targetDate, setTargetDate] = useState('2027-03-01');
  const [category, setCategory] = useState('Dana Tabungan Terencana');
  const [editingFund, setEditingFund] = useState<SinkingFund | null>(null);

  const totalSaved = funds.reduce((sum, f) => sum + f.currentAmount, 0);
  const totalTarget = funds.reduce((sum, f) => sum + f.targetAmount, 0);
  const overallPercent = totalTarget > 0 ? Math.min(100,Math.max(0,Math.round((totalSaved / totalTarget) * 100))) : 0;

  const openEditFund = (fund: SinkingFund) => {
    setEditingFund(fund);
    setName(fund.name);
    setTargetAmount(formatRpInput(fund.targetAmount));
    setCurrentAmount(formatRpInput(fund.currentAmount));
    setTargetDate(fund.targetDate);
    setCategory(fund.category || 'Dana Tabungan Terencana');
    setFormError('');
    setIsAdding(true);
  };

  const closeFundForm = () => {
    setIsAdding(false);
    setEditingFund(null);
    setFormError('');
  };

  const handleCreateFund = (e: React.FormEvent) => {
    e.preventDefault();
    if(busyRef.current)return;
    const cleanName=cleanText(name);
    const tAmt=parseRpInput(targetAmount)||0;
    const cAmt=parseRpInput(currentAmount)||0;
    const td=validDate(targetDate);
    if(!/[\p{L}\p{N}]/u.test(cleanName)){setFormError('Nama target wajib diisi huruf atau angka.');return;}
    if(tAmt<=0){setFormError('Target nominal wajib lebih dari Rp0.');return;}
    if(cAmt<0){setFormError('Saldo terkumpul tidak boleh minus.');return;}
    if(!td){setFormError('Tanggal target tidak valid.');return;}
    if(td<todayJakarta()){setFormError('Tanggal target sudah lewat. Pilih tanggal hari ini atau sesudahnya.');return;}
    busyRef.current=true;
    try{
      const months=Math.max(1,Math.ceil((Date.parse(td)-Date.parse(todayJakarta()))/86400000/30));
      const payload={name:cleanName,targetAmount:tAmt,currentAmount:cAmt,targetDate:td,category:cleanText(category,60)||'Dana Tabungan Terencana',monthlyContrib:Math.max(0,Math.round((tAmt-cAmt)/months))};
      if(editingFund){if(!onUpdateSinkingFund){setFormError('Ubah target belum terhubung ke penyimpanan. Muat ulang halaman lalu coba lagi.');return;}onUpdateSinkingFund(editingFund.id,payload);}else onAddSinkingFund(payload);
      setName('');setTargetAmount('15.000.000');setCurrentAmount('3.500.000');setCategory('Dana Tabungan Terencana');setFormError('');closeFundForm();
    }finally{busyRef.current=false;}
  };

  const handleExecuteAction = (e: React.FormEvent) => {
    e.preventDefault();
    if(busyRef.current||!selectedFundForAction)return;
    const amt=parseRpInput(actionAmount)||0;
    const account=assetAccounts.find((a)=>a.id===selectedAccountId);
    const fund=funds.find((f)=>f.id===selectedFundForAction.id);
    if(!fund){setActionError('Target tabungan sudah tidak ada. Tutup lalu coba lagi.');return;}
    if(!account){setActionError('Pilih rekening aset yang masih tersedia.');return;}
    if(amt<=0){setActionError('Nominal wajib lebih dari Rp0.');return;}
    const max=selectedFundForAction.mode==='deposit'?account.balance:fund.currentAmount;
    if(max<=0){setActionError(selectedFundForAction.mode==='deposit'?'Saldo rekening sumber kosong, setoran tidak bisa dilakukan.':'Saldo target kosong, belum ada yang bisa ditarik.');return;}
    if(amt>max){setActionError(`Nominal melebihi saldo tersedia ${formatRupiah(max)}. Kurangi nominalnya, tidak dipotong diam-diam.`);return;}
    busyRef.current=true;
    try{
      if(selectedFundForAction.mode==='deposit')onDeposit(fund.id,amt,account.id);else onWithdraw(fund.id,amt,account.id);
      setSelectedFundForAction(null);setActionAmount('500.000');setSelectedAccountId('');setActionError('');
    }finally{busyRef.current=false;}
  };
  useEffect(()=>{if(!isAdding&&!selectedFundForAction)return;const h=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!e.repeat&&!(e as any).isComposing){closeFundForm();setSelectedFundForAction(null);setActionError('');}};window.addEventListener('keydown',h);return()=>window.removeEventListener('keydown',h);},[isAdding,selectedFundForAction]);

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200/80 p-5 sm:p-6 rounded-3xl shadow-[0_2px_10px_rgba(15,23,42,0.03)] space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <Target className="w-5 h-5 text-[#2563EB]" />
              <h2 className="text-xl font-bold text-slate-900">Target Tabungan (Sinking Fund)</h2>
            </div>
            <p className="text-xs text-slate-500 max-w-2xl">
              Cegah lonjakan pengeluaran besar (Mudik, Pajak Kendaraan, Kurban, Liburan) dengan mencicil dana target secara terencana.
            </p>
          </div>

          <button
            type="button"
            onClick={() => { setEditingFund(null); setFormError(''); setIsAdding(true); }}
            className="px-4 py-2.5 min-h-[44px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm shadow-blue-600/20 transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Buat Target Tabungan</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-slate-50 border border-slate-200/70 p-4 rounded-2xl">
            <span className="text-xs text-slate-500 font-semibold">Total Dana Terkumpul</span>
            <div className="text-xl font-extrabold text-[#2563EB] font-mono tabular-nums mt-1">
              {formatRupiah(totalSaved)}
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200/70 p-4 rounded-2xl">
            <span className="text-xs text-slate-500 font-semibold">Total Target Pos</span>
            <div className="text-xl font-extrabold text-slate-900 font-mono tabular-nums mt-1">
              {formatRupiah(totalTarget)}
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200/70 p-4 rounded-2xl">
            <span className="text-xs text-slate-500 font-semibold">Persentase Capaian</span>
            <div className="text-xl font-extrabold text-emerald-600 font-mono tabular-nums mt-1">
              {overallPercent}% Terkumpul
            </div>
          </div>
        </div>
      </div>

      {/* Add Modal */}
      {isAdding && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-fadeIn">
          <form noValidate
            onSubmit={handleCreateFund}
            role="dialog" aria-modal="true" className="bg-white border border-slate-200 p-6 rounded-3xl space-y-5 shadow-2xl w-full max-w-md max-h-[100dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900 text-lg">{editingFund ? 'Ubah Target Tabungan' : 'Buat Target Tabungan Baru'}</h3>
              <button
                type="button"
                onClick={closeFundForm}
                aria-label="Tutup"
                className="w-11 h-11 shrink-0 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label htmlFor={`${uid}-sf-name`} className="text-xs font-semibold text-slate-600 block mb-1.5">Nama Target Pos</label>
                <input
                  type="text"
                  id={`${uid}-sf-name`} value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="misal: Mudik Lebaran, Pajak Mobil"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  required
                />
              </div>
              <div>
                <label htmlFor={`${uid}-sf-target`} className="text-xs font-semibold text-slate-600 block mb-1.5">Target Nominal (Rp)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  id={`${uid}-sf-target`} value={targetAmount}
                  onChange={(e) => setTargetAmount(formatRpInput(e.target.value))}
                  placeholder="15.000.000"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-mono text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  required
                />
              </div>
              <div>
                <label htmlFor={`${uid}-sf-current`} className="text-xs font-semibold text-slate-600 block mb-1.5">Saldo Terkumpul Saat Ini (Rp)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  id={`${uid}-sf-current`} value={currentAmount}
                  onChange={(e) => setCurrentAmount(formatRpInput(e.target.value))}
                  placeholder="3.500.000"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-mono text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  required
                />
              </div>
              <div>
                <label htmlFor={`${uid}-sf-date`} className="text-xs font-semibold text-slate-600 block mb-1.5">Target Tanggal Terkumpul</label>
                <input
                  type="date"
                  id={`${uid}-sf-date`} value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  required
                />
              </div>
              <div>
                <label htmlFor={`${uid}-sf-category`} className="text-xs font-semibold text-slate-600 block mb-1.5">Kategori</label>
                <input id={`${uid}-sf-category`}
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="misal: Dana Tabungan Terencana"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                />
              </div>
            </div>

            {formError&&<p role="alert" className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2.5">{formError}</p>}
              <div className="sheet-actions flex gap-3 pt-2">
              <button
                type="button"
                onClick={closeFundForm}
                className="flex-1 py-3 px-4 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold hover:bg-slate-200 transition-colors"
              >
                Batal
              </button>
              <button
                type="submit"
                className="flex-1 py-3 px-4 rounded-xl bg-[#2563EB] text-white text-sm font-bold hover:bg-[#1D4ED8] transition-colors shadow-sm"
              >
                {editingFund ? 'Simpan Perubahan' : 'Simpan Target'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Deposit / Withdraw Modal */}
      {selectedFundForAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-fadeIn">
          <form noValidate
            onSubmit={handleExecuteAction}
            role="dialog" aria-modal="true" className="bg-white border border-slate-200 p-6 rounded-3xl space-y-5 shadow-2xl w-full max-w-md max-h-[100dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900 text-lg">
                {selectedFundForAction.mode === 'deposit'
                  ? 'Setor Dana ke Tabungan'
                  : 'Tarik Dana dari Tabungan'}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedFundForAction(null)}
                aria-label="Tutup"
                className="w-11 h-11 shrink-0 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label htmlFor={`${uid}-sf-account`} className="text-xs font-semibold text-slate-600 block mb-1.5">
                  Pilih Rekening {selectedFundForAction.mode === 'deposit' ? 'Sumber' : 'Tujuan'}
                </label>
                <select
                  id={`${uid}-sf-account`} value={selectedAccountId}
                  onChange={(e) => setSelectedAccountId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  required
                >
                  <option value="" disabled>
                    Pilih Rekening Aset...
                  </option>
                  {assetAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} (Saldo: {formatRupiah(acc.balance)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={`${uid}-sf-amount`} className="text-xs font-semibold text-slate-600 block mb-1.5">Nominal (Rp)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  id={`${uid}-sf-amount`} value={actionAmount}
                  onChange={(e) => setActionAmount(formatRpInput(e.target.value))}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900 font-mono font-bold focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  required
                  autoFocus
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Nominal tidak boleh melebihi saldo tersedia; kelebihan ditolak jelas, tidak dipotong diam-diam.
                </p>
              </div>
              {actionError&&<p role="alert" className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2.5">{actionError}</p>}
              <div className="sheet-actions flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => { setSelectedFundForAction(null); setActionError(''); }}
                  className="flex-1 py-3 px-4 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold hover:bg-slate-200 transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className={`flex-1 py-3 px-4 rounded-xl text-sm font-bold text-white transition-colors shadow-sm ${
                    selectedFundForAction.mode === 'deposit'
                      ? 'bg-[#2563EB] hover:bg-[#1D4ED8]'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  Konfirmasi {selectedFundForAction.mode === 'deposit' ? 'Setoran' : 'Penarikan'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Goal Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {funds.length===0&&(<div className="md:col-span-2 bg-white border border-dashed border-slate-300 rounded-3xl p-8 text-center text-sm text-slate-500">Belum ada target tabungan. Klik <span className="font-bold text-[#2563EB]">Buat Target Tabungan</span> untuk mulai mencicil dana mudik, pajak, atau liburan.</div>)}
        {funds.map((fund) => {
          const percent = fund.targetAmount>0?Math.min(100,Math.max(0,Math.round((fund.currentAmount/fund.targetAmount)*100))):0;

          return (
            <div
              key={fund.id}
              className="bg-white border border-slate-200/80 p-5 sm:p-6 rounded-3xl space-y-4 shadow-[0_2px_10px_rgba(15,23,42,0.03)] hover:border-blue-300 transition-all"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <span className="text-[10px] uppercase font-bold text-[#2563EB] bg-blue-50 px-2.5 py-0.5 rounded-full">
                    {fund.category}
                  </span>
                  <h3 className="text-lg font-bold text-slate-900 mt-2 truncate">{fund.name}</h3>
                  {fund.notes && <p className="text-xs text-slate-500 mt-0.5">{fund.notes}</p>}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => openEditFund(fund)}
                  className="w-11 h-11 text-slate-400 hover:text-[#2563EB] hover:bg-blue-50 rounded-xl transition-colors flex items-center justify-center shrink-0"
                  title="Ubah Target Tabungan"
                  aria-label={`Ubah target ${fund.name}`}
                >
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => { if(confirmDeleteId===fund.id){onDeleteSinkingFund(fund.id);setConfirmDeleteId('');}else setConfirmDeleteId(fund.id); }}
                  onBlur={() => setConfirmDeleteId('')}
                  className="w-11 h-11 min-w-11 min-h-11 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors flex items-center justify-center shrink-0"
                  aria-label={`Hapus pos target ${fund.name}`}
                  title={confirmDeleteId===fund.id?'Klik lagi untuk yakin hapus':'Hapus Pos Target'}
                >
                  {confirmDeleteId===fund.id?<span className="text-[10px] font-bold text-rose-600 px-1">Yakin?</span>:<Trash2 className="w-4 h-4" />}
                </button>
                </div>
              </div>

              <div className="flex items-baseline justify-between font-mono tabular-nums gap-2">
                <div className="min-w-0">
                  <span className="text-2xl font-extrabold text-slate-900">{formatRupiah(fund.currentAmount)}</span>
                  <span className="text-slate-500 text-xs ml-1.5">/ {formatRupiah(fund.targetAmount)}</span>
                </div>
                <div className="text-[#2563EB] font-bold text-base shrink-0">{percent}%</div>
              </div>

              <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={`Kemajuan ${fund.name} ${percent}%`}>
                <div
                  className="h-full bg-[#2563EB] rounded-full transition-all duration-500"
                  style={{ width: `${percent}%` }}
                />
              </div>

              <div className="bg-slate-50 border border-slate-200/70 rounded-2xl p-3 flex flex-wrap items-center justify-between text-xs text-slate-600 gap-2">
                <div className="flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  <span>Target: {fmtDate(fund.targetDate)}</span>
                </div>
                <div>
                  Setoran Saran:{' '}
                  <span className="text-[#2563EB] font-mono font-bold tabular-nums">
                    {formatRupiah(fund.monthlyContrib)}/bln
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSelectedFundForAction({ id: fund.id, mode: 'deposit' })}
                  className="flex-1 py-2.5 min-h-[44px] px-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors shadow-sm shadow-blue-600/15"
                >
                  <ArrowUpRight className="w-4 h-4" />
                  <span>Setor</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedFundForAction({ id: fund.id, mode: 'withdraw' })}
                  className="flex-1 py-2.5 min-h-[44px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <ArrowDownLeft className="w-4 h-4" />
                  <span>Tarik</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
