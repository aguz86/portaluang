import React from 'react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../i18n';

interface BrandLogoProps {
  to?: string;
  appName?: string;
  className?: string;
  /** Sembunyikan jargon (hanya logo + nama) bila ruang sangat sempit. */
  hideTagline?: boolean;
  /** Sembunyikan jargon hanya di layar sangat sempit (header mobile). */
  hideTaglineOnMobile?: boolean;
  /** Tagline custom dari admin Pengaturan Situs; kosong = jargon bawaan bahasa. */
  tagline?: string;
}

/**
 * Logo Portal Uang: lengkung portal + koin, warna biru aksen yang sama
 * dengan tombol dan menu aktif agar header tetap clean dan matching.
 * Di samping logo tampil nama dan jargon singkat.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  to = '/',
  appName,
  className = '',
  hideTagline = false,
  hideTaglineOnMobile = false,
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
      <span className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-[#2563EB] to-[#1D4ED8] shadow-sm shadow-blue-600/25 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
        <svg viewBox="0 0 48 48" className="w-6 h-6 sm:w-7 sm:h-7" role="img" aria-hidden="true">
          {/* Lengkung portal */}
          <path
            d="M15.5 37.5 V24 C15.5 16.5 32.5 16.5 32.5 24 V37.5"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="4.5"
            strokeLinecap="round"
          />
          {/* Koin di dalam portal */}
          <circle cx="24" cy="30.5" r="4.6" fill="#FBBF24" />
        </svg>
      </span>
      <span className="flex flex-col min-w-0 leading-tight">
        <span className="font-display font-extrabold text-[15px] sm:text-lg tracking-tight text-slate-900 break-words">
          {name}
        </span>
        {!hideTagline && (
          <span className={`${hideTaglineOnMobile ? "hidden min-[430px]:block " : ""}text-[11px] font-medium text-slate-600 break-words`}>
            {shownTagline}
          </span>
        )}
      </span>
    </Link>
  );
};
