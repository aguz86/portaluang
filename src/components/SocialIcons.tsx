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

// Host profil resmi per platform, persis: ikon berlabel
// Instagram/Facebook/dst sebelumnya menerima https host apa pun,
// lalu subdomain resmi apa pun. Subdomain non-profil resmi yang
// ditempel admin/API (help.instagram.com/<user>,
// developers.facebook.com/docs, graph.facebook.com/<user>,
// l.facebook.com/l.php, studio.youtube.com/channel/<id>,
// api.twitter.com/<user>, desktop.telegram.org/<user>,
// chat.wa.me/<nomor>) dulu lolos bentuk path profil dan tampil
// sebagai ikon resmi menuju halaman bantuan/API/studio/login,
// bukan akun Portal Uang, sekaligus mengalahkan entri sah
// berikutnya. Hanya host yang benar-benar menyajikan profil
// publik yang sah (www/m, music.youtube.com, mobile.twitter.com,
// web/mbasic.facebook.com); host mirip
// (instagram.com.evil.test) tetap ditolak.
const HOSTS: Record<SocialPlatform, string[]> = {
  // instagr.am adalah domain pendek resmi Instagram; tautan
  // profil yang disalin dari sana (instagr.am/<user>) dulu
  // membuat ikon hilang walau menuju akun yang sama. Aturan
  // path profil di bawah tetap sama, konten /p/<kode> ditolak.
  instagram: ['instagram.com', 'www.instagram.com', 'm.instagram.com', 'instagr.am', 'www.instagr.am'],
  facebook: ['facebook.com', 'www.facebook.com', 'm.facebook.com', 'mbasic.facebook.com', 'web.facebook.com', 'fb.com', 'www.fb.com', 'fb.me', 'www.fb.me'],
  tiktok: ['tiktok.com', 'www.tiktok.com', 'm.tiktok.com'],
  // youtu.be tetap di daftar agar penolakan eksplisit di
  // accountPathOk yang berlaku (pemendek video, bukan channel).
  youtube: ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'],
  // telegram.org sama: ditolak eksplisit di accountPathOk
  // (situs resmi, bukan alamat username).
  telegram: ['t.me', 'www.t.me', 'telegram.me', 'www.telegram.me', 'telegram.org'],
  x: ['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com'],
  whatsapp: ['wa.me', 'www.wa.me', 'whatsapp.com', 'www.whatsapp.com', 'api.whatsapp.com', 'chat.whatsapp.com'],
  threads: ['threads.net', 'www.threads.net', 'threads.com', 'www.threads.com'],
};


// Salin-tempel admin/API bisa membawa karakter fullwidth
// ("ＩＧ", "ｈｔｔｐｓ：／／instagram．com／portal") dan
// zero-width tak terlihat di platform/active/URL: dulu ikon
// hilang diam-diam walau akunnya sah, selaras normalisasi
// lane auth/pricing. URL hanya dipetakan fullwidth-ASCII +
// dibuang karakter format, isi teks query tidak di-NFKC.
const stripFormat = (v: string) => v
  .replace(/[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2069\u3164\uFE00-\uFE0F\uFEFF\uFFA0]/gu, '');
const cleanKey = (v: string) => stripFormat(v.normalize('NFKC'));
const cleanUrl = (v: string) => stripFormat(v)
  .replace(/[\uFF01-\uFF5E\u3002]/g, (ch) => ch === '\u3002' ? '.' : String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
// Nomor WhatsApp salin-tempel bisa memakai digit non-Latin
// (Arab-Indic/Devanagari/Bengali/Thai, selaras lane affiliate):
// dulu digit itu terstrip \D sehingga ikon hilang padahal nomor
// yang sama. Petakan ke digit ASCII hanya untuk nomor WA.
const normalizeWaDigits = (v: string) => v
  .replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0E50-\u0E59]/g, (ch) => {
    const c = ch.charCodeAt(0);
    const base = c >= 0x0E50 ? 0x0E50 : c >= 0x09E6 ? 0x09E6
      : c >= 0x0966 ? 0x0966 : c >= 0x06F0 ? 0x06F0 : 0x0660;
    return String(c - base);
  });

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
        // Kode simbol saja ("----------") bukan channel; wajib
        // ada huruf/angka seperti username platform lain.
        return segments.length === 2 && /^[A-Za-z0-9_-]{10,64}$/.test(segments[1] || '')
          && /[A-Za-z0-9]/.test(segments[1] || '');
      }
      // Tab pengikut/mengikuti yang disalin admin dari browser
      // (instagram.com/<user>/followers|following) juga halaman
      // akun yang sama, selaras tab followers/following
      // Facebook + X; dulu ikon hilang untuk bentuk itu.
      return (segments.length === 1
          || (segments.length === 2 && ['reels', 'tagged', 'followers', 'following'].includes((segments[1] || '').toLowerCase())))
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
        // Nama simbol saja ("___", "---", "...") dan bertitik
        // tepi/ganda bukan halaman/grup; dulu lolos pola
        // karakter dan tampil sebagai ikon resmi menuju 404.
        const nameOk = /^[A-Za-z0-9._-]{1,100}$/.test(segments[1] || '')
          && /[A-Za-z0-9]/.test(segments[1] || '')
          && dottedNameOk(segments[1] || '');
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
      // Tab Grup/Acara/Suka profil yang disalin admin dari
      // browser dulu membuat ikon hilang; rute konten sistem
      // (reel/share/photo/hashtag) bukan username.
      return (segments.length === 1
          || (segments.length === 2 && ['about', 'photos', 'videos', 'friends', 'followers', 'following', 'reels', 'groups', 'events', 'likes'].includes((segments[1] || '').toLowerCase())))
        && /^[A-Za-z0-9.]{1,100}$/.test(segments[0])
        && dottedNameOk(segments[0])
        && !['login', 'help', 'watch', 'marketplace', 'gaming', 'events', 'pages', 'groups', 'people', 'sharer', 'dialog', 'plugins', 'api', 'me', 'profile', 'friends', 'notifications', 'settings', 'bookmarks', 'search', 'stories', 'reels', 'reel', 'share', 'photo', 'video', 'hashtag', 'live', 'about', 'privacy', 'terms', 'business', 'ads'].includes(first);
    case 'tiktok':
      // Halaman live akun (tiktok.com/@user/live) yang disalin
      // admin dulu membuat ikon hilang; video tunggal
      // (@user/video/<id>) tetap konten, bukan profil.
      return (segments.length === 1
          || (segments.length === 2 && (segments[1] || '').toLowerCase() === 'live'))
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
      // Tab Pencarian/Channel channel yang disalin dari browser
      // (@handle/search, @handle/channels) dulu membuat ikon
      // hilang padahal halaman channel yang sama.
      const ytTabs = ['featured', 'videos', 'shorts', 'streams', 'playlists', 'community', 'posts', 'podcasts', 'store', 'about', 'live', 'search', 'channels'];
      const ytTab = segments.length === 2
        ? ytTabs.includes((segments[1] || '').toLowerCase())
        : segments.length === 3
          && ytTabs.includes((segments[2] || '').toLowerCase());
      // Handle/nama simbol saja ("@___", "@---", "c/___") dan
      // ID channel UC + simbol semua bukan channel; wajib ada
      // huruf/angka seperti username platform lain.
      return ((segments.length === 1 || (segments.length === 2 && ytTab))
          && /^@[A-Za-z0-9._-]{3,30}$/.test(segments[0])
          && /[A-Za-z0-9]/.test(segments[0]) && dottedNameOk(segments[0].slice(1)))
        || ((segments.length === 2 || (segments.length === 3 && ytTab))
          && ((first === 'channel' && /^UC[A-Za-z0-9_-]{22}$/.test(segments[1] || '')
              && /[A-Za-z0-9]/.test((segments[1] || '').slice(2)))
            || (['c', 'user'].includes(first) && /^[A-Za-z0-9._-]{3,100}$/.test(segments[1] || '')
              && /[A-Za-z0-9]/.test(segments[1] || '') && dottedNameOk(segments[1] || ''))));
    case 'telegram':
      // telegram.org adalah situs resmi Telegram, bukan alamat
      // username (itu t.me/telegram.me): telegram.org/portal
      // dulu tampil sebagai ikon resmi menuju halaman situs.
      if (host === 'telegram.org' || host.endsWith('.telegram.org')) return false;
      // Username/kode simbol saja ("_____", "+-----",
      // "joinchat/---") bukan akun/undangan; wajib huruf/angka.
      return (segments.length === 1
          && (/^[A-Za-z0-9_]{5,32}$/.test(segments[0]) || /^\+[A-Za-z0-9_-]{5,}$/.test(segments[0]))
          && /[A-Za-z0-9]/.test(segments[0])
          && !['share', 'proxy', 'addstickers', 'setlanguage', 'iv', 'joinchat', 's', 'socks', 'login', 'auth', 'confirmphone'].includes(first))
        || (segments.length === 2 && ['joinchat', 's'].includes(first)
          && /^[A-Za-z0-9_-]{3,100}$/.test(segments[1])
          && /[A-Za-z0-9]/.test(segments[1]))
        // Pratinjau publik channel yang disalin dari browser
        // (t.me/s/<channel>/<id-pesan>) dulu membuat ikon hilang;
        // bentuknya tetap halaman channel yang sama. Tautan
        // pesan biasa t.me/<channel>/<id> tetap bukan profil.
        || (segments.length === 3 && first === 's'
          && /^[A-Za-z0-9_]{5,32}$/.test(segments[1])
          && /[A-Za-z0-9]/.test(segments[1])
          && /^\d{1,12}$/.test(segments[2]));
    case 'x':
      return (segments.length === 1
          // Tab Likes/Lists profil yang disalin admin dari
          // browser dulu membuat ikon hilang; subpath konten
          // (status/<id>) tetap bukan profil.
          || (segments.length === 2 && ['media', 'with_replies', 'highlights', 'articles', 'likes', 'lists', 'followers', 'following', 'verified_followers'].includes((segments[1] || '').toLowerCase())))
        && /^[A-Za-z0-9_]{1,15}$/.test(segments[0])
        && /[A-Za-z0-9]/.test(segments[0])
        && !['home', 'explore', 'search', 'notifications', 'messages', 'settings', 'compose', 'i', 'intent', 'share', 'login', 'signup', 'twitter', 'x', 'about', 'privacy', 'tos', 'jobs', 'download', 'logout', 'account', 'lists', 'hashtag', 'communities', 'followers', 'following'].includes(first);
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
    // Nama platform lama/singkatan dari data admin/API
    // ("Twitter", "IG", "FB", "YT", "WA", "Tik-Tok", "Whats App")
    // dulu tidak dikenal sehingga ikon hilang walau URL profil
    // sah; kanonikkan ke platform resmi, dedupe tetap per
    // platform kanonis. Nama asing tetap ditolak ICONS di bawah.
    const platformKey = typeof rawPlatform === 'string'
      ? cleanKey(rawPlatform).trim().toLowerCase().replace(/[\s_-]+/g, '') : '';
    const platform = ({
      twitter: 'x', ig: 'instagram', fb: 'facebook', yt: 'youtube',
      wa: 'whatsapp', tt: 'tiktok', tg: 'telegram',
    } as Record<string, SocialPlatform>)[platformKey]
      || platformKey as SocialPlatform;
    // Active numerik/string longgar (1/"1"/"ya"/"aktif"/"on")
    // dari data admin/API lama dulu ditolak sehingga ikon hilang
    // walau admin mengaktifkan; "false"/0 tetap nonaktif.
    const active = rawActive === true || rawActive === 1
      || (typeof rawActive === 'string'
        && ['true', '1', 'ya', 'aktif', 'on', 'yes'].includes(cleanKey(rawActive).trim().toLowerCase()));
    if (!active || !ICONS[platform] || seen.has(platform)) return [];
    // URL bukan string (array/objek data rusak) dulu dipaksa
    // String() sehingga ikon bisa tampil dari bentuk yang
    // ditolak float LandingLayout; samakan: hanya string.
    if (typeof s?.url !== 'string') return [];
    try {
      const rawUrl = cleanUrl(s.url).trim();
      // URL raksasa dari data rusak tidak dirender jadi href;
      // entri sah berikutnya tetap tampil (seen belum ditandai).
      if (rawUrl.length > 2048) return [];
      // Admin sering menempel alamat tanpa skema
      // (instagram.com/portal, wa.me/628...) atau bentuk
      // protocol-relative (//instagram.com/portal): dulu URL
      // gagal parse dan ikon hilang diam-diam. Lengkapi https
      // hanya untuk bentuk host bertitik; allowlist host +
      // aturan profil di bawah tetap menolak host penyamar.
      const normalizedUrl = rawUrl.startsWith('//')
        ? `https:${rawUrl}`
        : /^[a-z0-9-]+(\.[a-z0-9-]+)+(?::\d+)?([/?#]|$)/i.test(rawUrl)
          ? `https://${rawUrl}`
          : rawUrl;
      const url = new URL(normalizedUrl);
      // Titik akar FQDN (instagram.com.) host resmi yang sama;
      // host mirip instagram.com.evil.test tetap ditolak.
      const host = url.hostname.replace(/\.$/, '');
      const hostOk = HOSTS[platform].includes(host);
      // Tempelan lama http://<host resmi>/<akun> dulu ikon hilang
      // diam-diam, padahal bentuk tanpa skema dan
      // protocol-relative sudah dilengkapi https di atas.
      // Upgrade skema hanya sesudah host persis allowlist +
      // aturan profil/nomor di bawah lolos, dan href yang
      // dirender selalu https; port 80 bawaan http dibuang,
      // port lain tetap ditolak. Skema lain (ftp:, javascript:)
      // tetap ditolak.
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password
        || (url.port && url.port !== '443' && !(url.protocol === 'http:' && url.port === '80'))
        || !hostOk) return [];
      // Tempelan profil ber-@ (instagram.com/@portal, x.com/@portal,
      // facebook.com/@portal, t.me/@portal) yang disalin admin dari
      // bio/kartu nama dulu membuat ikon hilang padahal akunnya sama;
      // platform itu memakai username tanpa @ di URL (beda TikTok/
      // Threads/YouTube yang wajib @). Kanonikkan href tanpa @,
      // aturan profil di bawah tetap menolak rute sistem/konten.
      if (['instagram', 'facebook', 'x', 'telegram'].includes(platform)
        && /^\/(?:@|%40)[^/]/i.test(url.pathname)) {
        url.pathname = `/${url.pathname.replace(/^\/(?:@|%40)/i, '')}`;
      }
      // Tempelan nomor WhatsApp bentuk internasional ber-+ atau
      // awalan panggilan 00 (wa.me/+628..., wa.me/00628...,
      // wa.me/c/+628...) dan digit ter-encode persen dulu membuat
      // ikon hilang; WhatsApp mewajibkan digit polos tanpa +/00.
      // Kanonikkan path ke digit polos (query ?text= dipertahankan),
      // nomor lokal berawalan 0 tanpa kode negara tetap ditolak.
      if (platform === 'whatsapp' && (host === 'wa.me' || host === 'www.wa.me')) {
        let decodedPath = url.pathname;
        try { decodedPath = decodeURIComponent(url.pathname); } catch { /* biarkan apa adanya */ }
        // Nomor berformat pemisah yang disalin admin dari kartu
        // nama/kontak (wa.me/62 813-1234-5678, wa.me/(+62)813.…,
        // wa.me/62.813.…) dulu membuat ikon hilang padahal nomor
        // yang sama, dan bentuk send?phone= ber-spasi/strip sudah
        // diterima di bawah. Kanonikkan ke digit polos; kode
        // message/qr berhuruf tidak tersentuh pola digit+pemisah
        // ini, nomor lokal awalan 0 tetap ditolak di bawah.
        // Pemisah en/em dash (wa.me/62–813–…) dan digit
        // non-Latin bentuk salin kontak yang sama; dulu keduanya
        // membuat ikon hilang. Varian hyphen Word/kontak
        // (U+2010/U+2011/U+2012/U+2015/U+2212) serta pemisah
        // garis miring/garis bawah (wa.me/62/813_1234) juga
        // nomor yang sama dan dulu ikon hilang; kode message/qr
        // berhuruf tetap tidak tersentuh pola digit ini.
        const waFormatted = decodedPath.match(/^\/(c\/)?((?:\+\(?|\(\+|\(|\+)?[0-9\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0E50-\u0E59][0-9\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0E50-\u0E59\s().\u2010\u2011\u2012\u2013\u2014\u2015\u2212/_-]*[0-9\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0E50-\u0E59])\/?$/);
        if (waFormatted) {
          let waDigits = normalizeWaDigits(waFormatted[2]).replace(/\D/g, '');
          if (waDigits.startsWith('00')) waDigits = waDigits.slice(2);
          if (/^[1-9]\d{4,14}$/.test(waDigits)) {
            url.pathname = `/${waFormatted[1] || ''}${waDigits}`;
          }
        }
      }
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
        const waPhoneRaw = normalizeWaDigits((url.searchParams.get('phone') || '').trim());
        // Awalan panggilan internasional 00 (00628...) bentuk sah
        // nomor yang sama; buang agar tidak ditolak awalan 0 dan
        // href dirender digit polos seperti wa.me di atas.
        const waPhoneDigits = waPhoneRaw.replace(/\D/g, '');
        const waPhone = waPhoneDigits.startsWith('00') ? waPhoneDigits.slice(2) : waPhoneDigits;
        // Pemisah titik (phone=62.813.1234.5678) bentuk format
        // nomor yang sama seperti spasi/strip; dulu ditolak.
        // Awalan (+62) dan pemisah en/em dash selaras bentuk
        // wa.me/(+62)… di atas: send?phone=(+62)813… dulu ikon
        // hilang padahal nomor yang sama. Tanda + di tengah
        // nomor tetap ditolak.
        const waPhoneOk = /^(?:\+\(?|\(\+|\(|\+)?[\d\s().\u2010\u2011\u2012\u2013\u2014\u2015\u2212/_-]+$/.test(waPhoneRaw)
          && waPhone.length >= 5 && waPhone.length <= 15 && !waPhone.startsWith('0');
        // Kode bisnis/QR/undangan simbol saja ("message/-----",
        // "qr/_____", "invite/-----") bukan tautan sah; wajib
        // ada huruf/angka di kodenya.
        const waCodeOk = (re: RegExp) => re.test(url.pathname)
          && /[A-Za-z0-9]/.test(url.pathname.split('/').filter(Boolean).pop() || '');
        // wa.me hanya bare/www: chat/api.wa.me/<nomor> dulu lolos
        // ikon+float padahal bukan alamat click-to-chat resmi.
        const waHasNumber = host === 'wa.me' || host === 'www.wa.me'
          ? /^\/[1-9]\d{4,14}\/?$/.test(url.pathname)
            || waCodeOk(/^\/message\/[A-Za-z0-9_-]{5,64}\/?$/)
            // wa.me/qr/<kode> adalah tautan QR resmi WhatsApp
            // Business yang membuka chat admin; dulu ikon hilang.
            // wa.me/c/<nomor> katalog bisnis sah sebagai ikon
            // footer, tetapi float "Hubungi Admin" tetap
            // menolaknya karena katalog bukan chat.
            || waCodeOk(/^\/qr\/[A-Za-z0-9_-]{5,64}\/?$/)
            || /^\/c\/[1-9]\d{4,14}\/?$/.test(url.pathname)
          // Bentuk /send hanya di host click-to-chat resmi
          // (whatsapp.com/www/api) dan channel hanya di
          // whatsapp.com/www: chat/business.whatsapp.com/send
          // atau chat.whatsapp.com/channel/<kode> yang ditempel
          // admin dulu lolos ikon padahal bukan alamat itu,
          // selaras float LandingLayout.
          : ((['whatsapp.com', 'www.whatsapp.com', 'api.whatsapp.com'].includes(host)
              && /^\/send\/?$/.test(url.pathname) && waPhoneOk)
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
            || ((host === 'whatsapp.com' || host === 'www.whatsapp.com')
              && /^\/channel\/[A-Za-z0-9]{10,64}(?:\/\d{1,12})?\/?$/.test(url.pathname))
            || ((host === 'chat.whatsapp.com')
              && (waCodeOk(/^\/[A-Za-z0-9_-]{10,64}\/?$/)
                || waCodeOk(/^\/invite\/[A-Za-z0-9_-]{10,64}\/?$/))));
        if (!waHasNumber) return [];
        // Bentuk /send: tulis ulang phone ke digit kanonis
        // (tanpa +, spasi, tanda hubung, atau awalan 00).
        if (/^\/send\/?$/.test(url.pathname) && waPhoneOk) {
          url.searchParams.set('phone', waPhone);
        }
      }
      if (!accountPathOk(platform, url, host)) return [];
      if (url.protocol === 'http:') {
        url.protocol = 'https:';
        if (url.port === '80') url.port = '';
      }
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
