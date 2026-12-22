import React from 'react';
import {
  FaFacebook, FaInstagram, FaTelegram, FaThreads, FaTiktok, FaWhatsapp, FaXTwitter, FaYoutube,
} from 'react-icons/fa6';
import { SOCIAL_PLATFORM_LABELS, type SocialLink, type SocialPlatform } from '../hooks/useSiteSettings';

const ICONS: Record<SocialPlatform, React.ComponentType<{ className?: string }>> = {
  instagram: FaInstagram,
  facebook: FaFacebook,
  tiktok: FaTiktok,
  youtube: FaYoutube,
  telegram: FaTelegram,
  x: FaXTwitter,
  whatsapp: FaWhatsapp,
  threads: FaThreads,
};

const HOVER: Record<SocialPlatform, string> = {
  instagram: 'hover:text-[#E1306C] hover:border-pink-200 hover:bg-pink-50',
  facebook: 'hover:text-[#1877F2] hover:border-blue-200 hover:bg-blue-50',
  tiktok: 'hover:text-slate-900 hover:border-slate-300 hover:bg-slate-50',
  youtube: 'hover:text-[#FF0000] hover:border-red-200 hover:bg-red-50',
  telegram: 'hover:text-[#229ED9] hover:border-sky-200 hover:bg-sky-50',
  x: 'hover:text-slate-900 hover:border-slate-300 hover:bg-slate-50',
  whatsapp: 'hover:text-[#25D366] hover:border-emerald-200 hover:bg-emerald-50',
  threads: 'hover:text-slate-900 hover:border-slate-300 hover:bg-slate-50',
};

/**
 * Icon sosmed footer/kontak. Link dan aktif/nonaktif dikontrol admin di
 * /admin/site-settings; di sini hanya sosmed aktif berlink https yang
 * tampil. Icon dari react-icons lokal, tanpa hotlink eksternal.
 */
export const SocialIcons: React.FC<{ socials: SocialLink[]; className?: string; lang?: string }> = ({
  socials,
  className = '',
  lang = 'id',
}) => {
  // Data admin bisa berisi spasi, huruf besar pada skema, URL rusak,
  // atau platform dobel. Normalisasi sekali: hanya https sah dan
  // satu ikon per platform agar footer tidak dobel/overflow.
  const seen = new Set<SocialPlatform>();
  const visible = (Array.isArray(socials) ? socials : []).flatMap((s) => {
    if (!s?.active || !ICONS[s.platform] || seen.has(s.platform)) return [];
    try {
      const url = new URL(String(s.url || '').trim());
      if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return [];
      seen.add(s.platform);
      return [{ ...s, url: url.toString() }];
    } catch {
      return [];
    }
  });
  if (visible.length === 0) return null;
  return (
    <div className={`flex flex-wrap items-center gap-2.5 ${className}`}>
      {visible.map((social) => {
        const Icon = ICONS[social.platform];
        const label = SOCIAL_PLATFORM_LABELS[social.platform];
        return (
          <a
            key={social.platform}
            href={social.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${label} (${lang === 'en' ? 'opens in new tab' : 'buka tab baru'})`}
            title={label}
            className={`inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 ${HOVER[social.platform]}`}
          >
            <span aria-hidden="true" className="inline-flex"><Icon className="h-5 w-5" /></span>
          </a>
        );
      })}
    </div>
  );
};
