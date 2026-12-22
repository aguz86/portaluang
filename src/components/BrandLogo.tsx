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
 * Logo Portal Uang premium: shield navy elegan tanpa kotak aplikasi generik,
 * keyline emas tipis, monogram PU putih-emas yang ramping.
 * Bentuk sama dengan public/icon.svg, favicon, PWA, admin, dan invoice.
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
      <span className="w-9 h-10 sm:w-10 sm:h-11 flex items-center justify-center shrink-0 drop-shadow-[0_5px_10px_rgba(7,23,61,0.28)] group-hover:scale-[1.04] transition-transform">
        <svg viewBox="0 0 64 64" className="w-full h-full" role="img" aria-hidden="true">
          <path d="M32 4.25C38.25 7.5 45.25 9.5 52.25 10.75V30c0 13.75-8.5 23.5-20.25 29.75C20.25 53.5 11.75 43.75 11.75 30V10.75C18.75 9.5 25.75 7.5 32 4.25Z" fill="#0C2560" />
          <path d="M32 4.25C38.25 7.5 45.25 9.5 52.25 10.75V30c0 13.75-8.5 23.5-20.25 29.75C20.25 53.5 11.75 43.75 11.75 30V10.75C18.75 9.5 25.75 7.5 32 4.25Z" fill="#FFFFFF" opacity="0.07" />
          <path d="M32 7.75c5.25 2.75 11 4.5 16.75 5.625V29.75c0 11.75-7 20-16.75 25.5C22.25 49.75 15.25 41.5 15.25 29.75V13.375C21 12.25 26.75 10.5 32 7.75Z" fill="none" stroke="#D9A441" strokeWidth="0.45" opacity="0.9" />
          <path d="M21.5 42.75V18.75h4.75a5.5 5.5 0 0 1 0 11H21.5" fill="none" stroke="#FFFFFF" strokeWidth="3.625" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M36 18.75v20.75a3.5 3.5 0 0 0 7 0V18.75" fill="none" stroke="#E3B341" strokeWidth="3.625" strokeLinecap="round" />
        </svg>
      </span>
      <span className="flex flex-col min-w-0 leading-tight">
        <span className="font-display font-extrabold text-[15px] sm:text-lg tracking-tight text-slate-900 break-words">
          {name}
        </span>
        {!hideTagline && (
          <span className="text-[9px] sm:text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500 break-words">
            {shownTagline}
          </span>
        )}
      </span>
    </Link>
  );
};
