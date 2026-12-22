import React from 'react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../i18n';

interface BrandLogoProps {
  to?: string;
  appName?: string;
  className?: string;
  /** Sembunyikan jargon (hanya logo + nama) bila ruang sangat sempit. */
  hideTagline?: boolean;
  /** Tagline custom dari admin Pengaturan Situs; kosong = jargon bawaan bahasa. */
  tagline?: string;
}

/**
 * Logo Portal Uang: monogram alphabet PU di dalam shield modern,
 * warna biru aksen yang sama dengan tombol dan menu aktif.
 * Di samping logo tampil nama dan jargon singkat.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  to = '/',
  appName,
  className = '',
  hideTagline = false,
  tagline,
}) => {
  const { t } = useLanguage();
  const name = appName || 'Portal Uang';
  const shownTagline = tagline?.trim() || t('brand.tagline');

  return (
    <Link
      to={to}
      className={`flex items-center gap-2.5 group shrink-0 min-w-0 ${className}`}
      aria-label={`${name} — ${shownTagline}`}
      title={`${name} — ${shownTagline}`}
    >
      <span className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-[#2563EB] to-[#1E3A8A] shadow-sm shadow-blue-600/25 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
        <svg viewBox="0 0 64 64" className="w-8 h-8 sm:w-9 sm:h-9" role="img" aria-hidden="true">
          {/* Shield modern */}
          <path
            d="M32 5.5 51 12.5v19c0 12.3-7.8 21.1-19 27C20.8 52.6 13 43.8 13 31.5v-19Z"
            fill="#FFFFFF"
          />
          {/* Alphabet P */}
          <path
            d="M21 43V21h5.2a6.3 6.3 0 0 1 0 12.6H21"
            fill="none"
            stroke="#123B8F"
            strokeWidth="4.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Alphabet U */}
          <path
            d="M36 21v15.2a4.6 4.6 0 0 0 9.2 0V21"
            fill="none"
            stroke="#D97706"
            strokeWidth="4.6"
            strokeLinecap="round"
          />
        </svg>
      </span>
      <span className="flex flex-col min-w-0 leading-tight">
        <span className="font-display font-extrabold text-[15px] sm:text-lg tracking-tight text-slate-900 whitespace-nowrap">
          {name}
        </span>
        {!hideTagline && (
          <span className="text-[10px] sm:text-[11px] font-medium text-slate-500 whitespace-nowrap">
            {shownTagline}
          </span>
        )}
      </span>
    </Link>
  );
};
