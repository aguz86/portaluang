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
  // ig.me/m/<user> tautan pesan resmi Instagram ke akun yang
  // sama; aturan path di bawah hanya menerima bentuk /m/<user>.
  instagram: ['instagram.com', 'www.instagram.com', 'm.instagram.com', 'instagr.am', 'www.instagr.am', 'ig.me', 'www.ig.me'],
  facebook: ['facebook.com', 'www.facebook.com', 'm.facebook.com', 'mbasic.facebook.com', 'web.facebook.com', 'fb.com', 'www.fb.com', 'fb.me', 'www.fb.me'],
  tiktok: ['tiktok.com', 'www.tiktok.com', 'm.tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'],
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

// URL salin-tempel admin dari chat/dokumen sering terbungkus
// kurung/kutip/markdown ("(https://instagram.com/portal)",
// "[Instagram](https://instagram.com/portal)",
// "<https://x.com/portal>") atau membawa tanda baca akhir
// kalimat ("https://instagram.com/portal.",
// "wa.me/6281312345678,"): dulu gagal parse atau pathname
// kotor sehingga ikon hilang walau akunnya sah. Lepas
// pembungkus yang berpasangan dan tanda baca akhir hanya
// bila tidak ada query/fragment (isi ?text= bisa sah berakhir
// tanda baca); allowlist host + aturan profil di bawah tetap
// menolak host penyamar dan rute sistem/konten. Float
// LandingLayout memakai pembersih yang sama.
const unwrapCopiedUrl = (v: string): string => {
  let s = v.trim();
  const pairs: Record<string, string> = {
    '(': ')', '[': ']', '<': '>', '"': '"', "'": "'",
    '\u201C': '\u201D', '\u2018': '\u2019', '`': '`',
    '\u00AB': '\u00BB', '\u2039': '\u203A', '{': '}',
    '\u3010': '\u3011', '\u300C': '\u300D', '\u300E': '\u300F',
    '\u3008': '\u3009', '\u300A': '\u300B',
  };
  for (let i = 0; i < 8; i += 1) {
    // Tempelan HTML dari editor/dokumen
    // (<a href="url">IG</a>) dan markdown berjudul
    // ([IG](url "judul")) dulu gagal parse sehingga
    // ikon+float hilang; ambil href/url-nya saja,
    // allowlist host + aturan profil/nomor di bawah
    // tetap menolak host penyamar. Bentuk markdown
    // lama ber-spasi (nomor WA berformat) tetap jalan
    // lewat pola cadangan sesudah pola berjudul.
    const anchor = s.match(/^<a\s[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>.*<\/a>$/is);
    if (anchor) { s = (anchor[1] || anchor[2] || anchor[3]).replace(/&amp;/gi, '&').trim(); continue; }
    // Badge/gambar markdown salin README/dokumen
    // ([![IG](badge)](url), ![IG](url)) dulu gagal parse /
    // URL badge yang tertangkap sehingga ikon+float hilang
    // atau menuju gambar. Ambil URL luar/gambarnya saja;
    // allowlist host + aturan profil/nomor tetap menolak
    // host penyamar.
    const mdBadge = s.match(/^\[!\[[^\]]*\]\([^)]*\)\]\(\s*(?:<([^>]+)>|(\S+))(?:\s+(?:\"[^\"]*\"|'[^']*'|\([^)]*\)))?\s*\)$/s)
      || s.match(/^\[!\[[^\]]*\]\([^)]*\)\]\((.+)\)$/s);
    if (mdBadge) { s = (mdBadge[1] || mdBadge[2]).trim(); continue; }
    const mdImage = s.match(/^!\[[^\]]*\]\(\s*(?:<([^>]+)>|(\S+))(?:\s+(?:\"[^\"]*\"|'[^']*'|\([^)]*\)))?\s*\)$/s)
      || s.match(/^!\[[^\]]*\]\((.+)\)$/s);
    if (mdImage) { s = (mdImage[1] || mdImage[2]).trim(); continue; }
    const mdTitle = s.match(/^\[[^\]]*\]\(\s*(?:<([^>]+)>|(\S+))(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)$/s);
    if (mdTitle) { s = (mdTitle[1] || mdTitle[2]).trim(); continue; }
    const md = s.match(/^\[[^\]]*\]\((.+)\)$/s);
    if (md) { s = md[1].trim(); continue; }
    // Label awalan salin daftar bio/chat ("Instagram: url",
    // "WA - wa.me/<nomor>", emoji + url), label ekor
    // ("url (Instagram)"), dan BBCode forum
    // ([url=url]IG[/url], [url]url[/url]) dulu gagal parse
    // sehingga ikon+float hilang. Label hanya dilepas bila
    // sisanya berbentuk URL/host bertitik dan labelnya bukan
    // skema, jadi teks bebas ("Catatan: halo dunia") utuh;
    // allowlist host + aturan profil/nomor tetap menolak
    // host penyamar. &amp; telanjang dari salin HTML di
    // query (?text=a&amp;b) didekode sama bentuk anchor.
    const urlShaped = (t: string) => /^(?:https?:\/\/|\/\/|\[[^\]]*\]\(|[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:[/?#]|$))/i.test(t);
    // Tempelan terstruktur dari ekspor kontak/CMS/spreadsheet:
    // JSON ({"instagram":"url"}), XML (<url>url</url>), vCard
    // (URL;TYPE=INSTAGRAM:url / X-SOCIALPROFILE;type=...:url),
    // label dan URL beda baris, definisi referensi markdown,
    // URL utuh ter-encode persen, dan entitas HTML di skema
    // (https&#58;//...) dulu gagal parse sehingga ikon+float
    // hilang. Hanya kandidat berbentuk URL yang diambil;
    // allowlist host + aturan profil/nomor tetap menolak
    // host penyamar, teks bebas tidak jadi tautan.
    const urlCandidate = (t: string) => urlShaped(t.trim()
      .replace(/^(?:\*\*|__|~~|==|\|\||``|`|[*_\u00AB\u2039(<"'])+/, ''))
      || /^https?%3a%2f%2f/i.test(t.trim())
      || /^[a-z0-9-]+(?:%2e[a-z0-9-]+)+(?::\d+)?(?:%2f|[/?#]|$)/i.test(t.trim())
      || /^https?(?:&(?:#\d+|#x[0-9a-f]+|colon);)/i.test(t.trim());
    const findUrlString = (value: unknown): string | undefined => {
      if (typeof value === 'string') return urlCandidate(value) ? value : undefined;
      if (Array.isArray(value)) {
        for (const item of value) { const found = findUrlString(item); if (found) return found; }
      } else if (value && typeof value === 'object') {
        for (const item of Object.values(value)) { const found = findUrlString(item); if (found) return found; }
      }
      return undefined;
    };
    if (/^[{[]/.test(s)) {
      try {
        const found = findUrlString(JSON.parse(s));
        if (found) { s = found.trim(); continue; }
      } catch { /* bukan JSON, lanjut pola lain */ }
    }
    const xmlTag = s.match(/^<([A-Za-z][\w:-]*)(?:\s[^>]*)?>(.+)<\/\1>$/s);
    if (xmlTag && urlCandidate(xmlTag[2])) { s = xmlTag[2].trim(); continue; }
    const vcard = s.match(/^(?:item\d+\.)?(?:url|x-socialprofile)(?:;[^:\r\n]*)?:\s*(.+)$/is);
    if (vcard && urlCandidate(vcard[1])) { s = vcard[1].trim(); continue; }
    const refDef = s.match(/^\[[^\]]+\]:\s*(.+)$/s);
    if (refDef && urlCandidate(refDef[1])) { s = refDef[1].trim(); continue; }
    const copiedLines = s.split(/\r?\n|\\[nrt]/).map((line) => line.trim()).filter(Boolean);
    if (copiedLines.length > 1) {
      const line = copiedLines.find((item) => {
        const labelled = item.replace(/^(?:[-*+]\s+)?/, '').match(/^[\p{L}][\p{L}\p{N} _.\/-]{0,39}?(?:\s*[:=]\s*|\s*=>\s*|[ \t]+)(\S+)$/u);
        return urlCandidate(item)
          || /^\[[^\]]+\]:\s*\S+/s.test(item)
          || /^<[A-Za-z][\w:-]*\b[^>]*\b(?:href|url|xmlurl|content|src)\s*=/i.test(item)
          || (!!labelled && urlCandidate(labelled[1].replace(/^["']|["'],?$/g, '')));
      });
      if (line) { s = line; continue; }
    }
    const queryMatch = s.match(/\?|#(?!(?:\d+|x[0-9a-f]+);)/i);
    const queryAt = queryMatch?.index ?? -1;
    const entityHead = queryAt === -1 ? s : s.slice(0, queryAt);
    const entityTail = queryAt === -1 ? '' : s.slice(queryAt);
    const entityDecoded = entityHead.replace(
      /&(?:#(\d+)|#x([0-9a-f]+)|(colon|sol|period|commat|num|equals|amp));/gi,
      (_m, dec, hex, named) => {
        if (dec || hex) {
          const code = dec ? Number(dec) : parseInt(hex, 16);
          return code >= 32 && code <= 126 ? String.fromCharCode(code) : _m;
        }
        return ({ colon: ':', sol: '/', period: '.', commat: '@', num: '#', equals: '=', amp: '&' } as Record<string, string>)[String(named).toLowerCase()] || _m;
      },
    ) + entityTail;
    if (entityDecoded !== s && urlCandidate(entityDecoded)) { s = entityDecoded.trim(); continue; }
    if (/^https?%3a%2f%2f/i.test(s)
      || /^[a-z0-9-]+(?:%2e[a-z0-9-]+)+(?::\d+)?(?:%2f|[/?#]|$)/i.test(s)) {
      try {
        const decoded = decodeURIComponent(s);
        if (urlShaped(decoded)) { s = decoded.trim(); continue; }
      } catch { /* persen rusak, biarkan ditolak di bawah */ }
    }
    if (/&amp;/i.test(s)) { s = s.replace(/&amp;/gi, '&'); continue; }
    // Baris tabel markdown salin dokumen/spreadsheet
    // ("| Instagram | url |", "| WA | wa.me/<nomor> |")
    // dulu gagal parse sehingga ikon+float hilang.
    // Hanya sel berbentuk URL yang diambil (dua sel,
    // atau sel terakhir bila kolomnya lebih), jadi teks
    // bebas ("| Catatan | halo dunia |") utuh dan isi
    // ?text= ber-pipa tidak terpotong; allowlist host +
    // aturan profil/nomor tetap menolak host penyamar.
    const tableCells = /^\|.*\|$/.test(s)
      ? s.split('|').map((cell) => cell.trim()).filter(Boolean) : [];
    if (tableCells.length >= 2) {
      const tableCell = tableCells.find((cell, idx) =>
        (tableCells.length === 2 || idx === tableCells.length - 1)
        && urlCandidate(cell.replace(/^(?:\*\*|__|~~|==|\|\||``|`|[*_\u00AB\u2039(<"'])+/, '')));
      if (tableCell) { s = tableCell; continue; }
    }
    const bbcode = s.match(/^\[(url|link|img)(?:=([^\]]+))?\](.*)\[\/\1\]$/is);
    if (bbcode) { s = (bbcode[2] || bbcode[3]).trim(); continue; }
    // Sintaks tautan markup dokumen/wiki/chat (Slack
    // <url|label>, Org [[url][label]], Doku/Tiddly
    // [[url|label]] / [[label|url]], LaTeX \href{url}{label}
    // + \url{url}, AsciiDoc link:url[label] + url[label],
    // RST `label <url>`_ + .. _label: url, MediaWiki
    // [url label]) dulu gagal parse sehingga ikon+float
    // hilang. Hanya kandidat berbentuk URL yang diambil,
    // teks bebas utuh, isi ?text= berkurung siku tidak
    // dipotong; allowlist host + aturan profil/nomor tetap
    // menolak host penyamar.
    const markupLink = s.match(/^<([^<>\s|]+)\|[^<>]*>$/s)
      || s.match(/^\[\[(.+?)\]\[[^\]]*\]\]$/s)
      || s.match(/^\\href\{([^{}]+)\}\{[^{}]*\}$/s)
      || s.match(/^\\url\{([^{}]+)\}$/s)
      || s.match(/^link:([^\s\[]+)\[[^\]]*\]$/is)
      || s.match(/^`[^`<>]*<([^<>]+)>`__?$/s)
      || s.match(/^\.\.\s+_[^:\n]+:\s*(\S+)$/s)
      || s.match(/^\[(\S+)\s+[^\]]+\]$/s);
    if (markupLink && urlCandidate(markupLink[1])) { s = markupLink[1].trim(); continue; }
    const wikiPipe = s.match(/^\[\[([^\[\]|]+)\|([^\[\]|]+)\]\]$/s);
    if (wikiPipe && (urlCandidate(wikiPipe[1]) || urlCandidate(wikiPipe[2]))) {
      s = (urlCandidate(wikiPipe[1]) ? wikiPipe[1] : wikiPipe[2]).trim(); continue;
    }
    const asciidoc = s.match(/^([^\s\[]+)\[[^\]]*\]$/s);
    if (asciidoc && !/[?#]/.test(asciidoc[1]) && urlCandidate(asciidoc[1])) {
      s = asciidoc[1].trim(); continue;
    }
    // Sintaks tautan Jira/Confluence ([label|url] /
    // [url|label]), Pod Perl (L<label|url>,
    // L<<label|url>>, L<url>), RST anonymous (__ url),
    // dan shortcode WordPress
    // ([button url="url"]label[/button]) salin
    // dokumen/wiki/CMS dulu gagal parse atau terpotong
    // sehingga ikon+float hilang, termasuk bentuk yang
    // sama sesudah penanda daftar/emoji bio. Hanya sisi
    // berbentuk URL yang diambil, teks bebas utuh, isi
    // ?text= ber-pipa tidak dipotong pola pipa tunggal;
    // allowlist host + aturan profil/nomor tetap menolak
    // host penyamar.
    const markupPrefix = '(?:(?:>\\s*|[-*+\\u2022\\u00B7]\\s+|\\d{1,3}[.)]\\s+)(?:\\[[ xX]\\]\\s+)?|(?:\\p{Extended_Pictographic}[\\uFE0F\\u200D\\p{Extended_Pictographic}]*\\s*)+)?';
    const jiraPipe = s.match(new RegExp(`^${markupPrefix}\\[([^\\[\\]|]+)\\|([^\\[\\]|]+)\\]$`, 'su'));
    if (jiraPipe && (urlCandidate(jiraPipe[1]) || urlCandidate(jiraPipe[2]))) {
      s = (urlCandidate(jiraPipe[1]) ? jiraPipe[1] : jiraPipe[2]).trim(); continue;
    }
    const podLink = s.match(new RegExp(`^${markupPrefix}L<<\\s*([^<>]+?)\\s*>>$`, 'su'))
      || s.match(new RegExp(`^${markupPrefix}L<([^<>]+)>$`, 'su'));
    if (podLink) {
      const podParts = podLink[1].split('|').map((part) => part.trim());
      const podUrl = podParts.find((part) => urlCandidate(part));
      if (podUrl) { s = podUrl; continue; }
    }
    const rstAnon = s.match(new RegExp(`^${markupPrefix}__\\s+(\\S+)$`, 'su'));
    if (rstAnon && urlCandidate(rstAnon[1])) { s = rstAnon[1].trim(); continue; }
    const shortcode = s.match(new RegExp(`^${markupPrefix}\\[([A-Za-z][\\w-]*)\\b[^\\]]*?\\b(?:url|href|link)\\s*=\\s*(?:"([^"]+)"|'([^']+)'|([^\\s\\]]+))[^\\]]*\\](?:.*\\[/\\1\\])?$`, 'isu'));
    if (shortcode && urlCandidate(shortcode[2] || shortcode[3] || shortcode[4])) {
      s = (shortcode[2] || shortcode[3] || shortcode[4]).trim(); continue;
    }
    // Tag HTML/XML ber-atribut salin head dokumen/CMS/feed
    // (<link rel="me" href="url">, <meta property="og:url"
    // content="url">, <atom:link href="url"/>, OPML
    // <outline xmlUrl="url"/>, <social url="url"/>) dan XML
    // bersarang sitemap/RSS (<url><loc>url</loc></url>,
    // <channel><link>url</link></channel>) dulu gagal parse
    // sehingga ikon+float hilang, termasuk sesudah penanda
    // daftar/emoji bio. Hanya nilai atribut/isi berbentuk
    // URL yang diambil, teks bebas tidak jadi tautan;
    // allowlist host + aturan profil/nomor tetap menolak
    // host penyamar.
    const tagAttr = s.match(new RegExp(`^${markupPrefix}<([A-Za-z][\\w:-]*)\\b[^>]*?\\b(?:href|url|xmlurl|content|src)\\s*=\\s*(?:"([^"]+)"|'([^']+)'|\\{\\s*["'\`]((?:[^"'\`]+))["'\`]\\s*\\}|([^\\s>]+))[^>]*>(?:.*</\\1>)?$`, 'isu'));
    if (tagAttr) {
      const tagValue = (tagAttr[2] || tagAttr[3] || tagAttr[4] || tagAttr[5] || '')
        .replace(/&amp;/gi, '&').trim()
        .replace(/\/$/, (slash) => (tagAttr[5] && /\/>\s*$/.test(s) ? '' : slash));
      if (urlCandidate(tagValue)) { s = tagValue; continue; }
    }
    const nestedXml = s.match(new RegExp(`^${markupPrefix}<([A-Za-z][\\w:-]*)(?:\\s[^>]*)?>\\s*<([A-Za-z][\\w:-]*)(?:\\s[^>]*)?>(.+?)</\\2>\\s*</\\1>$`, 'isu'));
    if (nestedXml && urlCandidate(nestedXml[3])) { s = nestedXml[3].trim(); continue; }
    // Deep-link aplikasi resmi salin tombol bio/link-tool
    // (instagram://user?username=<akun>,
    // whatsapp://send?phone=<nomor>&text=...,
    // tg://resolve?domain=<channel>, tg://join?invite=<kode>,
    // twitter://user?screen_name=<akun>, fb://profile/<id>)
    // dulu skemanya terpotong pola label menjadi
    // "//user?username=..." sehingga ikon+float hilang walau
    // akun/nomornya sah, termasuk sesudah penanda daftar/
    // emoji/label ("WA: whatsapp://send?..."). Kanonikkan ke
    // https profil/chat resmi yang sama; allowlist host +
    // aturan profil/nomor di bawah tetap menolak akun rute
    // sistem, nomor lokal, dan platform yang tidak cocok.
    // Bentuk deep-link tidak sah (instagram://media?id=...,
    // whatsapp://send tanpa phone) dibiarkan utuh untuk
    // ditolak di bawah, tidak dipotong jadi host palsu.
    const deepLink = s.match(new RegExp(`^${markupPrefix}(?:[\\p{L}][\\p{L}\\p{N} _./-]{0,39}?\\s*[:=|]\\s*)?(instagram|whatsapp|tg|twitter|fb):\\/\\/(.+)$`, 'isu'));
    if (deepLink) {
      const deepScheme = deepLink[1].toLowerCase();
      let deepCanonical = '';
      try {
        const deepUrl = new URL(`${deepScheme}://${deepLink[2].trim()}`);
        const deepParam = (name: string) => {
          for (const [key, value] of deepUrl.searchParams) {
            if (key.toLowerCase() === name) return value.trim();
          }
          return '';
        };
        const deepHost = deepUrl.hostname.toLowerCase();
        if (deepScheme === 'instagram' && deepHost === 'user') {
          const deepName = deepParam('username').replace(/^@/, '');
          if (/^[A-Za-z0-9._]{1,30}$/.test(deepName) && /[A-Za-z0-9]/.test(deepName)) {
            deepCanonical = `https://instagram.com/${deepName}`;
          }
        } else if (deepScheme === 'whatsapp' && deepHost === 'send') {
          const deepPhoneRaw = deepParam('phone');
          let deepPhone = deepPhoneRaw.replace(/\D/g, '');
          if (deepPhone.startsWith('00')) deepPhone = deepPhone.slice(2);
          if (/^(?:\+|00)?[\d\s().-]+$/.test(deepPhoneRaw)
            && /^[1-9]\d{4,14}$/.test(deepPhone)) {
            const deepText = deepParam('text');
            deepCanonical = `https://wa.me/${deepPhone}${deepText ? `?text=${encodeURIComponent(deepText)}` : ''}`;
          }
        } else if (deepScheme === 'tg' && deepHost === 'resolve' && !deepParam('post')) {
          const deepName = deepParam('domain').replace(/^@/, '');
          if (/^[A-Za-z0-9_]{5,32}$/.test(deepName) && /[A-Za-z0-9]/.test(deepName)) {
            deepCanonical = `https://t.me/${deepName}`;
          }
        } else if (deepScheme === 'tg' && deepHost === 'join') {
          const deepInvite = deepParam('invite');
          if (/^[A-Za-z0-9_-]{5,64}$/.test(deepInvite) && /[A-Za-z0-9]/.test(deepInvite)) {
            deepCanonical = `https://t.me/joinchat/${deepInvite}`;
          }
        } else if (deepScheme === 'twitter' && deepHost === 'user') {
          const deepName = deepParam('screen_name').replace(/^@/, '');
          if (/^[A-Za-z0-9_]{1,15}$/.test(deepName) && /[A-Za-z0-9]/.test(deepName)) {
            deepCanonical = `https://x.com/${deepName}`;
          }
        } else if (deepScheme === 'fb' && deepHost === 'profile') {
          const deepId = deepUrl.pathname.replace(/^\//, '').replace(/\/$/, '');
          if (/^[1-9]\d{4,19}$/.test(deepId)) {
            deepCanonical = `https://facebook.com/profile.php?id=${deepId}`;
          }
        }
      } catch { /* deep-link rusak, ditolak di bawah */ }
      if (!deepCanonical) break;
      s = deepCanonical; continue;
    }
    const emojiLabel = s.match(/^(?:\p{Extended_Pictographic}[\uFE0F\u200D\p{Extended_Pictographic}]*\s*)+(.+)$/su);
    if (emojiLabel && urlShaped(emojiLabel[1].trim()
          .replace(/^(\*\*|__|~~|==|\|\||``|`|\*|_)[\p{L}][\p{L}\p{N} _.\/-]{0,39}?:?\1(?:\s*[:=|,;]\s*|\s+[-\u2013]\s+|\s*(?:\u2014|\u2192|\u00BB)\s*|\s+)/u, '')
          .replace(/^[\p{L}][\p{L}\p{N} _.\/-]{0,39}?(?:\s*[:=|,;]\s*|\s+[-\u2013]\s+|\s*(?:\u2014|\u2192|\u00BB)\s*)/u, '')
          .replace(/^[\p{L}][\p{L}\p{N} _.\/-]{0,39}?\s*[\[(]/u, '')
          .replace(/^(?:\[\[|<(?!a\s)|\\(?:href|url)\{|link:|`[^`<>]*<|\[(?=(?:https?:\/\/|\/\/|[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:[/?#]|\s))))/i, '').replace(/^(?:\*\*|__|~~|==|\|\||``|`|[*_\u00AB\u2039(<"'])+/, ''))) { s = emojiLabel[1].trim(); continue; }
    const label = s.match(/^([\p{L}][\p{L}\p{N} _.\/-]{0,39}?)(?:\s*=>\s*|\s*[:=|,;]\s*|\s+[-\u2013]\s+|\s*(?:\u2014|\u2192|\u00BB)\s*)(.+)$/su);
    if (label && !/^(?:https?|ftp|javascript|mailto|tel)$/i.test(label[1].trim())
      && urlShaped(label[2].trim().replace(/^(?:\*\*|__|~~|==|\|\||``|`|[*_\u00AB\u2039(<"'])+/, ''))) {
      s = label[2].trim(); continue;
    }
    // Label + URL berkurung/berkutip salin dokumen/bio
    // ("Instagram (https://instagram.com/<akun>)",
    // "WA [wa.me/<nomor>]", '"Instagram": <url>',
    // "'WA' - wa.me/<nomor>") dulu gagal parse sehingga
    // ikon+float hilang. Sama guard label biasa: isi
    // kurung/sisa wajib berbentuk URL, teks bebas
    // ("Catatan (halo dunia)") utuh, allowlist host +
    // aturan profil/nomor tetap menolak host penyamar.
    const bracketLabel = s.match(/^([\p{L}][\p{L}\p{N} _.\/-]{0,39}?)\s*[\[(](.+)[\])]$/su);
    if (bracketLabel && urlShaped(bracketLabel[2].trim().replace(/^(?:\*\*|__|~~|==|\|\||``|`|[*_\u00AB\u2039(<"'])+/, ''))) {
      s = bracketLabel[2].trim(); continue;
    }
    const quotedLabel = s.match(/^(?:["'\u201C\u2018\u00AB\u2039])([\p{L}][\p{L}\p{N} _.\/-]{0,39}?)(?:["'\u201D\u2019\u00BB\u203A])(?:\s*=>\s*|\s*[:=|,;]\s*|\s+[-\u2013]\s+|\s*(?:\u2014|\u2192|\u00BB)\s*)(.+)$/su);
    if (quotedLabel && urlShaped(quotedLabel[2].trim().replace(/^(?:\*\*|__|~~|==|\|\||``|`|[*_\u00AB\u2039(<"'])+/, ''))) {
      s = quotedLabel[2].trim(); continue;
    }
    // Label tebal/miring markdown salin bio
    // ("**Instagram:** url", "**WA**: wa.me/<nomor>",
    // "~~Instagram:~~ url", "`Instagram:` url",
    // "==Instagram:== url", "||Instagram:|| url"),
    // "_IG:_ url") dan label bentuk env/daftar
    // ("INSTAGRAM_URL=url", "Hubungi-Admin: wa.me/<nomor>",
    // "IG→url" tanpa spasi) dulu gagal parse sehingga
    // ikon+float hilang. Guard bentuk URL sama label biasa:
    // teks bebas tebal ("**Catatan** halo dunia") utuh,
    // allowlist host + aturan profil/nomor tetap menolak
    // host penyamar.
    const boldLabel = s.match(/^(\*\*|__|~~|==|\|\||``|`|\*|_)([\p{L}][\p{L}\p{N} _.\/-]{0,39}?):?\1(?:\s*[:=|,;]\s*|\s+[-\u2013]\s+|\s*(?:\u2014|\u2192|\u00BB)\s*|\s+)(.+)$/su);
    if (boldLabel && urlShaped(boldLabel[3].trim().replace(/^(?:\*\*|__|~~|==|\|\||``|`|[*_\u00AB\u2039(<"'])+/, ''))) {
      s = boldLabel[3].trim(); continue;
    }
    // Label hanya dipisah tab/spasi (salin TSV spreadsheet
    // "Instagram<TAB>url", bio "WA wa.me/<nomor>") dulu gagal
    // parse sehingga ikon+float hilang. Sisa wajib satu token
    // berbentuk URL; kalimat bebas ("Kunjungi kami sekarang")
    // utuh, allowlist host tetap menolak host penyamar.
    const spaceLabel = s.match(/^([\p{L}][\p{L}\p{N} _.\/-]{0,39}?)[ \t]+(\S+)$/su);
    if (spaceLabel && !/^(?:https?|ftp|javascript|mailto|tel)$/i.test(spaceLabel[1].trim())
      && urlShaped(spaceLabel[2].trim().replace(/^(?:\*\*|__|~~|==|\|\||``|`|[*_\u00AB\u2039(<"'])+/, ''))) {
      s = spaceLabel[2].trim(); continue;
    }
    const tailLabel = s.match(/^(.+?)(?:\s+[\[(][\p{L}][\p{L}\p{N} _-]{0,39}[\])]|\s+(?:[-\u2013\u2014]|\|)\s+[\p{L}][\p{L}\p{N} _-]{0,39})$/su);
    if (tailLabel && urlShaped(tailLabel[1].trim()) && !/[\[(]/.test(tailLabel[1]) && !/[?#]/.test(tailLabel[1])) {
      s = tailLabel[1].trim(); continue;
    }
    // Penanda daftar salin chat/dokumen ("- url",
    // "• wa.me/<nomor>", "1. url") hanya dilepas
    // bila sisanya berbentuk URL/host bertitik (boleh
    // masih terbungkus penekanan/kode), jadi teks bebas
    // tidak berubah jadi tautan.
    // Blockquote ("> url") dan task-list
    // ("- [ ] url") salin dokumen bentuk yang sama;
    // guard bentuk URL di bawah tetap berlaku jadi
    // teks bebas berpenanda tidak jadi tautan.
    const list = s.match(/^(?:>\s*|(?:[-*+\u2022\u00B7]|\d{1,3}[.)])\s+)(?:\[[ xX]\]\s+)?(.+)$/s);
    if (list && /^(?:https?:\/\/|\/\/|\[[^\]]*\]\(|[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:[/?#]|$))/i
      .test(list[1].trim().replace(/^(?:>\s*|[-*+\u2022\u00B7]\s+|\d{1,3}[.)]\s+|\[[ xX]\]\s+)+/, '').replace(/^(?:\p{Extended_Pictographic}[\uFE0F\u200D\p{Extended_Pictographic}]*\s*)+/u, '').replace(/^(\*\*|__|~~|==|\|\||``|`|\*|_)[\p{L}][\p{L}\p{N} _.\/-]{0,39}?:?\1(?:\s*[:=|,;]\s*|\s+[-\u2013]\s+|\s*(?:\u2014|\u2192|\u00BB)\s*|\s+)/u, '').replace(/^[\p{L}][\p{L}\p{N} _.\/-]{0,39}?(?:\s*[:=|,;]\s*|\s+[-\u2013]\s+|\s*(?:\u2014|\u2192|\u00BB)\s*)/u, '').replace(/^[\p{L}][\p{L}\p{N} _.\/-]{0,39}?\s*[\[(]/u, '').replace(/^(?:["'\u201C\u2018\u00AB\u2039])[\p{L}][\p{L}\p{N} _.\/-]{0,39}?(?:["'\u201D\u2019\u00BB\u203A])(?:\s*[:=|,;]\s*|\s+[-\u2013]\s+|\s*(?:\u2014|\u2192|\u00BB)\s*)/u, '').replace(/^(?:\[\[|<(?!a\s)|\\(?:href|url)\{|link:|`[^`<>]*<|\[(?=(?:https?:\/\/|\/\/|[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:[/?#]|\s))))/i, '').replace(/^(?:\*\*|__|~~|==|\|\||``|`|[*_\u00AB\u2039(<"'])+/, ''))) {
      s = list[1].trim(); continue;
    }
    // Penekanan/kode markdown (**url**, __url__, *url*,
    // _url_, ~~url~~, ``url``) bentuk salin yang sama;
    // dulu gagal parse sehingga ikon+float hilang.
    const emphasis = s.match(/^(\*\*|__|~~|==|\|\||``)(.+)\1$/s)
      || s.match(/^([*_])(.+)\1$/s);
    if (emphasis) { s = emphasis[2].trim(); continue; }
    if (s.length >= 2 && pairs[s[0]] === s[s.length - 1]) {
      s = s.slice(1, -1).trim();
      continue;
    }
    if (!/[?#]/.test(s)) {
      // Tanda baca akhir kalimat dan kurung tutup tak
      // berpasangan (".../portal).", ".../portal)") bukan
      // bagian username/nomor/kode platform mana pun.
      const stripped = s.replace(/[,.;:!?\u2026\u00BB\u203A]+$/, '')
        .replace(/([)\]}]+)$/, (tail) => {
          const openers = (s.match(/[([{]/g) || []).length;
          const closers = (s.match(/[)\]}]/g) || []).length;
          return closers > openers ? tail.slice(closers - openers) : tail;
        });
      if (stripped !== s) { s = stripped.trim(); continue; }
    }
    break;
  }
  return s;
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
      if (host === 'ig.me' || host === 'www.ig.me') {
        return segments.length === 2 && first === 'm'
          && /^[A-Za-z0-9._]{1,30}$/.test(segments[1] || '')
          && /[A-Za-z0-9]/.test(segments[1] || '')
          && dottedNameOk(segments[1] || '');
      }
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
      // Tautan kartu profil dari aplikasi
      // (instagram.com/<user>/profilecard/?igsh=...) bentuk
      // share akun yang sama; dulu ikon hilang.
      return (segments.length === 1
          || (segments.length === 2 && ['reels', 'tagged', 'followers', 'following', 'profilecard'].includes((segments[1] || '').toLowerCase())))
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
      // Tautan share pendek dari aplikasi (vm/vt.tiktok.com/<kode>)
      // yang disalin admin dulu ikon hilang; kode simbol saja
      // tetap ditolak, wajib huruf/angka.
      if (host === 'vm.tiktok.com' || host === 'vt.tiktok.com') {
        return segments.length === 1 && /^[A-Za-z0-9]{5,32}$/.test(segments[0] || '');
      }
      // Tautan share pendek bentuk path (tiktok.com/t/<kode>)
      // yang disalin admin dari aplikasi selaras vm/vt di atas;
      // dulu ikon hilang. Kode simbol saja tetap ditolak.
      if (first === 't') {
        return segments.length === 2 && /^[A-Za-z0-9_-]{5,32}$/.test(segments[1] || '')
          && /[A-Za-z0-9]/.test(segments[1] || '');
      }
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
      // Tab Join (membership) dan Courses channel yang
      // disalin admin dari browser bentuk halaman channel
      // yang sama; dulu ikon hilang untuk keduanya.
      const ytTabs = ['featured', 'videos', 'shorts', 'streams', 'playlists', 'community', 'posts', 'podcasts', 'store', 'about', 'live', 'search', 'channels', 'releases', 'join', 'courses'];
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
          && /^\d{1,12}$/.test(segments[2]))
        // Halaman boost channel (t.me/boost/<channel>) yang
        // disalin admin halaman channel yang sama; dulu ikon
        // hilang. Username simbol saja tetap ditolak.
        || (segments.length === 2 && first === 'boost'
          && /^[A-Za-z0-9_]{5,32}$/.test(segments[1])
          && /[A-Za-z0-9]/.test(segments[1]));
    case 'x':
      // Profil ber-ID numerik (x.com/i/user/<id>) bentuk
      // tautan profil resmi yang disalin dari aplikasi;
      // dulu ikon hilang. i/<lainnya> tetap bukan profil.
      if (first === 'i') {
        return segments.length === 3 && (segments[1] || '').toLowerCase() === 'user'
          && /^[1-9]\d{0,19}$/.test(segments[2] || '');
      }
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
      const rawUrl = unwrapCopiedUrl(cleanUrl(s.url));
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
      // Tautan follow resmi X (x.com/intent/follow?screen_name=
      // <user>, twitter.com/intent/user?screen_name=<user>) yang
      // disalin admin dulu ikon hilang karena intent bukan
      // username. Kanonikkan ke profilnya; screen_name simbol/
      // rute sistem tetap ditolak accountPathOk di bawah.
      if (platform === 'x' && /^\/intent\/(?:follow|user)\/?$/i.test(url.pathname)) {
        const screenName = (url.searchParams.get('screen_name') || '').replace(/^@/, '');
        if (/^[A-Za-z0-9_]{1,15}$/.test(screenName)) {
          url.pathname = `/${screenName}`;
          url.search = '';
          url.hash = '';
        }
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
            // Katalog bisnis (whatsapp.com/catalog/<nomor>)
            // sah sebagai ikon footer seperti wa.me/c/<nomor>;
            // float "Hubungi Admin" tetap menolaknya karena
            // katalog bukan chat. Nomor lokal awalan 0 ditolak.
            || ((host === 'whatsapp.com' || host === 'www.whatsapp.com')
              && /^\/catalog\/[1-9]\d{4,14}\/?$/.test(url.pathname))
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
