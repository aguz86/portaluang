import React, { useState } from 'react';
import { X, Lock, ShieldCheck, AlertCircle } from 'lucide-react';
import { hashPin } from '../utils/crypto';

interface PinModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (pin: string) => void;
  mode: 'setup' | 'verify';
}

export const PinModal: React.FC<PinModalProps> = ({ isOpen, onClose, onSuccess, mode }) => {
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (pin.length < 4) {
      setError('PIN minimal 4 digit.');
      return;
    }

    if (mode === 'setup') {
      if (pin !== confirmPin) {
        setError('PIN konfirmasi tidak cocok.');
        return;
      }
      localStorage.setItem('portal_uang_pin_hash', hashPin(pin));
      onSuccess(pin);
    } else {
      const storedHash = localStorage.getItem('portal_uang_pin_hash');
      if (storedHash === hashPin(pin)) {
        onSuccess(pin);
      } else {
        setError('PIN salah. Silakan coba lagi.');
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
      <div className="bg-white border border-slate-200/80 rounded-3xl w-full max-w-sm shadow-[0_20px_50px_rgba(15,23,42,0.12)] overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-blue-50 text-[#2563EB] flex items-center justify-center">
              {mode === 'setup' ? <ShieldCheck className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
            </div>
            <span>{mode === 'setup' ? 'Buat PIN Keamanan' : 'Masukkan PIN'}</span>
          </h2>
          <button
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] grid place-items-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors"
            aria-label="Tutup"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <p className="text-sm text-slate-500 leading-relaxed">
            {mode === 'setup'
              ? 'Buat PIN untuk mengenkripsi dan melindungi file cadanganmu.'
              : 'Masukkan PIN kamu untuk mendekripsi atau mengunduh file file.'}
          </p>

          {error && (
            <div className="flex items-start gap-2 p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-600 text-sm">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <p>{error}</p>
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label htmlFor="pinmodal-field-1" className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5 block">PIN (Min. 4 Digit)</label>
              <input id="pinmodal-field-1"
                type="password"
                inputMode="numeric"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, ''))}
                className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-slate-900 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 focus:bg-white text-center tracking-[0.5em] text-lg font-mono transition-all"
                placeholder="••••"
                autoFocus
                maxLength={8}
              />
            </div>

            {mode === 'setup' && (
              <div>
                <label htmlFor="pinmodal-field-2" className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5 block">Konfirmasi PIN</label>
                <input id="pinmodal-field-2"
                  type="password"
                  inputMode="numeric"
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value.replace(/[^0-9]/g, ''))}
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-slate-900 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 focus:bg-white text-center tracking-[0.5em] text-lg font-mono transition-all"
                  placeholder="••••"
                  maxLength={8}
                />
              </div>
            )}
          </div>

          <div className="sheet-actions pt-2 flex gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-3 rounded-2xl text-sm font-semibold text-slate-600 bg-slate-100 hover:text-slate-900 hover:bg-slate-200/80 transition-colors whitespace-nowrap"
            >
              Batal
            </button>
            <button
              type="submit"
              className="flex-1 px-4 py-3 rounded-2xl text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] transition-colors shadow-sm whitespace-nowrap"
            >
              Lanjut
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
