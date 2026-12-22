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

// Host resmi per platform: ikon berlabel Instagram/Facebook/dst
// sebelumnya menerima https host apa pun, jadi data admin/API
// yang salah/rusak bisa membuat ikon footer menaut ke situs lain
// yang menyamar sebagai akun resmi. Subdomain resmi (www/m/api)
// tetap sah; host mirip (instagram.com.evil.test) ditolak.
const HOSTS: Record<SocialPlatform, string[]> = {
  // instagr.am adalah domain pendek resmi Instagram; tautan
  // profil yang disalin dari sana (instagr.am/<user>) dulu
  // membuat ikon hilang walau menuju akun yang sama. Aturan
  // path profil di bawah tetap sama, konten /p/<kode> ditolak.
  instagram: ['instagram.com', 'instagr.am'],
  facebook: ['facebook.com', 'fb.com', 'fb.me'],
  tiktok: ['tiktok.com'],
  youtube: ['youtube.com', 'youtu.be'],
  telegram: ['t.me', 'telegram.me', 'telegram.org'],
  x: ['x.com', 'twitter.com'],
  whatsapp: ['wa.me', 'whatsapp.com'],
  threads: ['threads.net', 'threads.com'],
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

// Ikon sosmed wajib menuju akun/profil admin, bukan halaman depan
// atau halaman login platform: https://instagram.com/ dan
// https://x.com/home dulu lolos allowlist host lalu tampil sebagai
// ikon resmi padahal tidak menuju akun Portal Uang. Bentuk profil
// sah tiap platform tetap diterima; entri tidak sah dilewati agar
// entri sah berikutnya untuk platform yang sama tetap tampil.
const accountPathOk = (platform: SocialPlatform, url: URL, host: string): boolean => {
  const segments = url.pathname.split('/').filter(Boolean).map((segment) => {
    try { return decodeURIComponent(segment); } catch { return segment; }
  });
  const first = (segments[0] || '').toLowerCase();
  // Username bertitik tidak boleh diawali/diakhiri titik atau
  // bertitik ganda: ".portal", "portal.", "portal..uang" dulu
  // lolos pola karakter dan tampil sebagai ikon resmi padahal
  // bukan username sah platform mana pun (tautan 404).
  const dottedNameOk = (name: string) => !name.startsWith('.')
    && !name.endsWith('.') && !name.includes('..');
  switch (platform) {
    case 'instagram':
      // Tab profil sah yang disalin admin dari browser
      // (instagram.com/<user>/reels) dulu membuat ikon hilang;
      // subpath konten (p/reel/stories) tetap bukan profil.
      // Username simbol saja ("___") dan rute sistem
      // (challenge/oauth/session) bukan akun.
      // Channel siaran resmi (instagram.com/channel/<kode>)
      // dulu membuat ikon hilang padahal itu halaman akun
      // admin yang sama; kode pendek/acak tetap ditolak.
      if (first === 'channel') {
        return segments.length === 2 && /^[A-Za-z0-9_-]{10,64}$/.test(segments[1] || '');
      }
      return (segments.length === 1
          || (segments.length === 2 && ['reels', 'tagged'].includes((segments[1] || '').toLowerCase())))
        && /^[A-Za-z0-9._]{1,30}$/.test(segments[0])
        && /[A-Za-z0-9]/.test(segments[0])
        && dottedNameOk(segments[0])
        && !['accounts', 'explore', 'reels', 'reel', 'p', 'tv', 'stories', 'direct', 'about', 'legal', 'privacy', 'terms', 'developer', 'api', 'graphql', 'static', 'challenge', 'oauth', 'session', 'emails', 'download', 'web', 'press', 'blog', 'jobs', 'help', 'directory'].includes(first);
    case 'facebook':
      if (first === 'profile.php') return /^[1-9]\d{4,19}$/.test(url.searchParams.get('id') || '');
      if (['pages', 'groups', 'people'].includes(first)) {
        // Dulu segmen ketiga+ apa pun lolos (pages/<nama>/acak/
        // acak); bentuk sah hanya nama, nama/id-angka, atau
        // nama/about. Tab profil username/about juga sah.
        // Tab grup yang disalin admin dari browser
        // (groups/<id>/members|discussion|media|events) dan
        // bentuk pages/people nama/id/about dulu membuat ikon
        // hilang padahal halaman yang sama; segmen acak lain
        // tetap ditolak.
        const nameOk = /^[A-Za-z0-9._-]{1,100}$/.test(segments[1] || '');
        if (first === 'groups') {
          return nameOk && (segments.length === 2
            || (segments.length === 3
              && ['about', 'members', 'discussion', 'media', 'events'].includes((segments[2] || '').toLowerCase())));
        }
        return nameOk
          && (segments.length === 2
            || (segments.length === 3 && (/^\d+$/.test(segments[2]) || segments[2].toLowerCase() === 'about'))
            || (segments.length === 4 && /^\d+$/.test(segments[2]) && segments[3].toLowerCase() === 'about'));
      }
      return (segments.length === 1
          || (segments.length === 2 && ['about', 'photos', 'videos', 'friends', 'followers', 'following', 'reels'].includes((segments[1] || '').toLowerCase())))
        && /^[A-Za-z0-9.]{1,100}$/.test(segments[0])
        && dottedNameOk(segments[0])
        && !['login', 'help', 'watch', 'marketplace', 'gaming', 'events', 'pages', 'groups', 'people', 'sharer', 'dialog', 'plugins', 'api', 'me', 'profile', 'friends', 'notifications', 'settings', 'bookmarks', 'search', 'stories', 'reels', 'live', 'about', 'privacy', 'terms', 'business', 'ads'].includes(first);
    case 'tiktok':
      return segments.length === 1
        && /^@[A-Za-z0-9._]{2,24}$/.test(segments[0])
        && /[A-Za-z0-9]/.test(segments[0])
        && dottedNameOk(segments[0].slice(1));
    case 'youtube':
      // youtu.be adalah pemendek tautan video, bukan alamat
      // channel: youtu.be/@portal dulu lolos bentuk handle dan
      // tampil sebagai ikon YouTube resmi padahal membuka video
      // tidak ditemukan. Profil hanya di youtube.com.
      if (host === 'youtu.be' || host.endsWith('.youtu.be')) return false;
      // Tab channel yang disalin dari browser (@handle/videos,
      // channel/<id>/about) dulu membuat ikon hilang. ID channel
      // asli berbentuk UC + 22 karakter; channel/<acak> bukan
      // channel. c/user adalah nama legacy bebas.
      // Tab Podcasts/Posts/Store channel yang disalin admin
      // dari browser dulu membuat ikon hilang; tab konten
      // tunggal (watch/shorts/<id>) tetap bukan profil.
      const ytTabs = ['featured', 'videos', 'shorts', 'streams', 'playlists', 'community', 'posts', 'podcasts', 'store', 'about', 'live'];
      const ytTab = segments.length === 2
        ? ytTabs.includes((segments[1] || '').toLowerCase())
        : segments.length === 3
          && ytTabs.includes((segments[2] || '').toLowerCase());
      return ((segments.length === 1 || (segments.length === 2 && ytTab))
          && /^@[A-Za-z0-9._-]{3,30}$/.test(segments[0]) && dottedNameOk(segments[0].slice(1)))
        || ((segments.length === 2 || (segments.length === 3 && ytTab))
          && ((first === 'channel' && /^UC[A-Za-z0-9_-]{22}$/.test(segments[1] || ''))
            || (['c', 'user'].includes(first) && /^[A-Za-z0-9._-]{3,100}$/.test(segments[1] || ''))));
    case 'telegram':
      // telegram.org adalah situs resmi Telegram, bukan alamat
      // username (itu t.me/telegram.me): telegram.org/portal
      // dulu tampil sebagai ikon resmi menuju halaman situs.
      if (host === 'telegram.org' || host.endsWith('.telegram.org')) return false;
      return (segments.length === 1
          && (/^[A-Za-z0-9_]{5,32}$/.test(segments[0]) || /^\+[A-Za-z0-9_-]{5,}$/.test(segments[0]))
          && !['share', 'proxy', 'addstickers', 'setlanguage', 'iv', 'joinchat', 's', 'socks', 'login', 'auth', 'confirmphone'].includes(first))
        || (segments.length === 2 && ['joinchat', 's'].includes(first)
          && /^[A-Za-z0-9_-]{3,100}$/.test(segments[1]))
        // Pratinjau publik channel yang disalin dari browser
        // (t.me/s/<channel>/<id-pesan>) dulu membuat ikon hilang;
        // bentuknya tetap halaman channel yang sama. Tautan
        // pesan biasa t.me/<channel>/<id> tetap bukan profil.
        || (segments.length === 3 && first === 's'
          && /^[A-Za-z0-9_]{5,32}$/.test(segments[1])
          && /^\d{1,12}$/.test(segments[2]));
    case 'x':
      return (segments.length === 1
          // Tab Likes/Lists profil yang disalin admin dari
          // browser dulu membuat ikon hilang; subpath konten
          // (status/<id>) tetap bukan profil.
          || (segments.length === 2 && ['media', 'with_replies', 'highlights', 'articles', 'likes', 'lists', 'followers', 'following', 'verified_followers'].includes((segments[1] || '').toLowerCase())))
        && /^[A-Za-z0-9_]{1,15}$/.test(segments[0])
        && /[A-Za-z0-9]/.test(segments[0])
        && !['home', 'explore', 'search', 'notifications', 'messages', 'settings', 'compose', 'i', 'intent', 'share', 'login', 'signup', 'twitter', 'x', 'about', 'privacy', 'tos', 'jobs', 'download', 'logout', 'account'].includes(first);
    case 'threads':
      return (segments.length === 1
          || (segments.length === 2 && ['replies', 'media', 'reposts'].includes((segments[1] || '').toLowerCase())))
        && /^@[A-Za-z0-9._]{1,30}$/.test(segments[0])
        && /[A-Za-z0-9]/.test(segments[0])
        && dottedNameOk(segments[0].slice(1));
    case 'whatsapp':
      return true;
    default:
      return false;
  }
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
  // Pemanggil data mentah (pratinjau admin) juga bisa mengirim
  // platform kapital ("Instagram") yang dulu hilang, dan active
  // string "false" yang truthy sehingga sosmed nonaktif tetap
  // tampil: platform di-trim/lowercase, aktif hanya boolean true
  // atau string "true" (selaras cleanBool useSiteSettings).
  // Pemanggil data mentah bisa mengirim "EN"/"en-US"; label
  // aksesibel dulu jatuh ke Indonesia padahal mode Inggris.
  const isEn = typeof lang === 'string' && lang.trim().toLowerCase().startsWith('en');
  const seen = new Set<SocialPlatform>();
  const visible = (Array.isArray(socials) ? socials : []).flatMap((s) => {
    const rawPlatform: unknown = s?.platform;
    const rawActive: unknown = s?.active;
    const platform = (typeof rawPlatform === 'string'
      ? rawPlatform.trim().toLowerCase() : '') as SocialPlatform;
    const active = rawActive === true
      || (typeof rawActive === 'string' && rawActive.trim().toLowerCase() === 'true');
    if (!active || !ICONS[platform] || seen.has(platform)) return [];
    try {
      const rawUrl = String(s.url || '').trim();
      // URL raksasa dari data rusak tidak dirender jadi href;
      // entri sah berikutnya tetap tampil (seen belum ditandai).
      if (rawUrl.length > 2048) return [];
      const url = new URL(rawUrl);
      // Titik akar FQDN (instagram.com.) host resmi yang sama;
      // host mirip instagram.com.evil.test tetap ditolak.
      const host = url.hostname.replace(/\.$/, '');
      const hostOk = HOSTS[platform].some(
        (h) => host === h || host.endsWith(`.${h}`),
      );
      if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') || !hostOk) return [];
      // Ikon WhatsApp wajib menuju nomor admin, sama seperti float
      // "Hubungi Admin": wa.me/ tanpa nomor atau whatsapp.com
      // polos dulu tetap tampil sebagai ikon footer tetapi hanya
      // membuka halaman depan WhatsApp. Entri tidak sah dilewati
      // (seen belum ditandai) agar entri sah berikutnya tampil.
      if (platform === 'whatsapp') {
        // whatsapp.com hanya sah sebagai click-to-chat /send:
        // whatsapp.com/download?phone=628... dulu lolos karena
        // parameter phone ada, padahal membuka halaman unduh.
        // Parameter phone juga wajib bentuk nomor (huruf di
        // dalamnya dulu dibuang diam-diam lalu digit sisanya
        // dianggap nomor), dan nomor format internasional tidak
        // diawali 0 (08... tanpa kode negara ditolak WhatsApp).
        // Sebaliknya wa.me/message/<kode> adalah tautan bisnis
        // WhatsApp yang sah dan dulu hilang dari footer.
        const waPhoneRaw = (url.searchParams.get('phone') || '').trim();
        const waPhone = waPhoneRaw.replace(/\D/g, '');
        const waPhoneOk = /^\+?[\d\s()-]+$/.test(waPhoneRaw)
          && waPhone.length >= 5 && waPhone.length <= 15 && !waPhone.startsWith('0');
        const waHasNumber = host === 'wa.me' || host.endsWith('.wa.me')
          ? /^\/[1-9]\d{4,14}\/?$/.test(url.pathname)
            || /^\/message\/[A-Za-z0-9_-]{5,64}\/?$/.test(url.pathname)
            // wa.me/qr/<kode> adalah tautan QR resmi WhatsApp
            // Business yang membuka chat admin; dulu ikon hilang.
            // wa.me/c/<nomor> katalog bisnis sah sebagai ikon
            // footer, tetapi float "Hubungi Admin" tetap
            // menolaknya karena katalog bukan chat.
            || /^\/qr\/[A-Za-z0-9_-]{5,64}\/?$/.test(url.pathname)
            || /^\/c\/[1-9]\d{4,14}\/?$/.test(url.pathname)
          : (/^\/send\/?$/.test(url.pathname) && waPhoneOk)
            // Channel WhatsApp resmi (whatsapp.com/channel/<kode>)
            // sah sebagai ikon footer; float "Hubungi Admin" di
            // LandingLayout sengaja tetap menolaknya karena
            // channel tidak bisa diajak chat. Undangan grup
            // chat.whatsapp.com/<kode> sama: ikon sah, float tidak.
            // Tautan pos channel yang disalin admin
            // (whatsapp.com/channel/<kode>/<id-pos>) dan
            // undangan grup bentuk lama
            // (chat.whatsapp.com/invite/<kode>) dulu membuat
            // ikon hilang; keduanya tetap ikon saja, float
            // "Hubungi Admin" tetap menolaknya.
            || /^\/channel\/[A-Za-z0-9]{10,64}(?:\/\d{1,12})?\/?$/.test(url.pathname)
            || ((host === 'chat.whatsapp.com')
              && (/^\/[A-Za-z0-9_-]{10,64}\/?$/.test(url.pathname)
                || /^\/invite\/[A-Za-z0-9_-]{10,64}\/?$/.test(url.pathname)));
        if (!waHasNumber) return [];
      }
      if (!accountPathOk(platform, url, host)) return [];
      seen.add(platform);
      return [{ ...s, platform, url: url.toString() }];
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
            aria-label={`${label} (${isEn ? 'opens in new tab' : 'buka tab baru'})`}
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
