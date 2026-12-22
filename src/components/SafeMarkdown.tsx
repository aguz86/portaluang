import React from 'react';
import Markdown from 'react-markdown';
import rehypeRaw from 'rehype-raw';
import remarkGfm from 'remark-gfm';
import { sanitizeHtml } from '../utils/security';
import { useLanguage } from '../i18n';
import { Link } from 'react-router-dom';
import { isValidInternalRoute } from '../utils/internalRoutes';

interface SafeMarkdownProps {
  children: string;
  className?: string;
  theme?: 'dark' | 'light';
}

const slugifyHeading = (text: string): string =>
  String(text || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 80)
    .replace(/^-+|-+$/g, '');

const extractTextFromReactNode = (node: React.ReactNode): string => {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractTextFromReactNode).join('');
  if (React.isValidElement(node) && (node.props as any)?.children) {
    return extractTextFromReactNode((node.props as any).children);
  }
  return '';
};

const FORMAT_CHARS = /[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g;

/** Teks atribut (title/alt): buang kontrol/bidi/format, cap per code point. */
const cleanText = (value: unknown, max: number): string =>
  typeof value === 'string'
    ? Array.from(
        value
          .normalize('NFKC')
          .replace(FORMAT_CHARS, '')
          .replace(/[\u0000-\u001f\u007f]/g, ' ')
          .trim()
      )
        .slice(0, max)
        .join('')
        .trim()
    : '';

const isPrivateHost = (hostname: string): boolean => {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa')
  ) {
    return true;
  }
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  // IPv6: hostname URL menyertakan kurung siku ("[::1]").
  const v6 = host.replace(/^\[|\]$/g, '');
  if (v6 === '::1' || v6 === '::') return true;
  const first = v6.split(':')[0];
  const firstVal = /^[0-9a-f]{1,4}$/.test(first) ? parseInt(first, 16) : NaN;
  // fc00::/7 unik-lokal dan fe80::/10 link-local bukan host publik.
  if ((firstVal & 0xfe00) === 0xfc00 || (firstVal & 0xffc0) === 0xfe80 || (firstVal & 0xffc0) === 0xfec0) return true;
  // Mapped IPv4 "::ffff:7f00:1" (= 127.0.0.1) sesudah normalisasi URL.
  const mapped = v6.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mapped) {
    const hi = parseInt(mapped[1], 16);
    const lo = parseInt(mapped[2], 16);
    return isPrivateHost(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  return false;
};

/**
 * URL konten CMS lebih ketat dari isSafeUrl umum:
 * - "/\host-lain" dan "//host-lain" ditolak (browser membacanya
 *   sebagai protocol-relative ke host lain).
 * - backslash dan karakter kontrol di mana pun ditolak.
 * - skema hanya http/https/mailto/tel; path relatif/fragment boleh.
 * - selaras isSafeUrl (CMS security v43): kredensial tertanam
 *   ("https://portal-uang@host-lain") dan host lokal/privat ditolak —
 *   tautan/gambar markdown tidak melewati hook sanitizeHtml, jadi
 *   gerbangnya di sini. Bentuk IP desimal/heksa ("http://2130706433")
 *   dinormalisasi URL menjadi 127.0.0.1 lalu ikut tertolak.
 * - salin-tempel fullwidth/zero-width dinormalisasi NFKC dulu.
 */
const parseContentUrl = (raw: unknown): { href: string; external: boolean } | null => {
  if (typeof raw !== 'string') return null;
  const href = raw.normalize('NFKC').replace(FORMAT_CHARS, '').trim();
  if (!href || href.length > 2048 || /[\u0000-\u0020\u007f\\]/.test(href)) return null;
  if (href.startsWith('//')) return null;
  if (href.startsWith('#') || href.startsWith('?')) return { href, external: false };
  if (href.startsWith('/')) return { href, external: false };

  const scheme = href.match(/^([a-z][a-z0-9+.-]*):/i)?.[1]?.toLowerCase();
  if (scheme) {
    if (!['http', 'https', 'mailto', 'tel'].includes(scheme)) return null;
    if (scheme === 'mailto') {
      // "mailto:" kosong / bukan email dulu tampil sebagai tautan mati;
      // parameter selain subject dibuang (bcc/cc tidak ikut terkirim).
      const rest = href.slice(scheme.length + 1);
      const qIndex = rest.indexOf('?');
      const addrRaw = qIndex >= 0 ? rest.slice(0, qIndex) : rest;
      const queryRaw = qIndex >= 0 ? rest.slice(qIndex + 1) : '';
      let addr = addrRaw;
      try {
        addr = decodeURIComponent(addrRaw);
      } catch {
        return null;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr) || addr.includes('..')) return null;
      const subject = queryRaw
        ? new URLSearchParams(queryRaw).get('subject')
        : null;
      const cleanSubject = cleanText(subject, 200);
      return {
        href: `mailto:${addr}${cleanSubject ? `?subject=${encodeURIComponent(cleanSubject)}` : ''}`,
        external: false,
      };
    }
    if (scheme === 'tel') {
      const rest = href.slice(scheme.length + 1);
      if (!/^\+?[\d().-]{5,24}$/.test(rest)) return null;
      const digits = rest.replace(/\D/g, '');
      if (digits.length < 5 || digits.length > 15) return null;
      return { href: `tel:${rest.startsWith('+') ? '+' : ''}${digits}`, external: false };
    }
    try {
      const parsed = new URL(href);
      if (parsed.username || parsed.password) return null;
      if (isPrivateHost(parsed.hostname)) return null;
      const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
      const sameHost = ['portaluang.id', 'www.portaluang.id'].includes(host);
      return { href: parsed.href, external: !sameHost };
    } catch {
      return null;
    }
  }
  // Path relatif tanpa skema (mis. "harga" atau "./harga").
  return { href, external: false };
};

const cleanTitle = (title: unknown): string | undefined => cleanText(title, 200) || undefined;

const cleanDimension = (value: unknown): number | undefined => {
  // Hanya bilangan bulat asli / string digit polos (fullwidth terbaca);
  // boolean true, hex "0x10", notasi ilmiah, dan array dulu lolos
  // Number() menjadi dimensi gambar yang tidak ditulis penulis.
  const text =
    typeof value === 'number'
      ? Number.isInteger(value)
        ? String(value)
        : ''
      : typeof value === 'string'
        ? value.normalize('NFKC').replace(FORMAT_CHARS, '').trim()
        : '';
  if (!/^\d{1,5}$/.test(text)) return undefined;
  const n = Number(text);
  return n > 0 && n <= 10000 ? n : undefined;
};

export const SafeMarkdown: React.FC<SafeMarkdownProps> = ({ children, className, theme = 'dark' }) => {
  const { lang } = useLanguage();
  const isEn = lang === 'en';
  const cleanContent = sanitizeHtml(typeof children === 'string' ? children : '');
  const isLight = theme === 'light';

  // ID heading unik per render: judul sama berulang tidak lagi
  // menghasilkan id dobel yang membuat tautan jangkar salah sasaran.
  const headingCounts = new Map<string, number>();
  const headingId = (node: React.ReactNode): string | undefined => {
    const base = slugifyHeading(extractTextFromReactNode(node));
    if (!base) return undefined;
    const seen = headingCounts.get(base) || 0;
    headingCounts.set(base, seen + 1);
    return seen === 0 ? base : `${base}-${seen + 1}`;
  };
  const heading = (Tag: 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6') =>
    ({ children: hChildren }: any) => (
      <Tag id={headingId(hChildren)} className="scroll-mt-24 break-words">
        {hChildren}
      </Tag>
    );

  return (
    <div className={typeof className === 'string' ? className : undefined}>
      <Markdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeRaw]}
        components={{
          h1: heading('h1'),
          h2: heading('h2'),
          h3: heading('h3'),
          h4: heading('h4'),
          h5: heading('h5'),
          h6: heading('h6'),
          a: ({ href, title, children: aChildren }: any) => {
            const parsed = parseContentUrl(href);
            if (!parsed) {
              return <span className={`underline decoration-dotted break-words ${isLight ? 'text-slate-400' : 'text-stone-400'}`}>{aChildren}</span>;
            }
            const linkText = extractTextFromReactNode(aChildren).trim();
            // Tautan internal dari konten CMS: route harus benar-benar
            // ada; yang rusak tampil sebagai teks, bukan link 404.
            if (parsed.href.startsWith('/')) {
              if (!isValidInternalRoute(parsed.href)) {
                return <span className={`underline decoration-dotted break-words ${isLight ? 'text-slate-400' : 'text-stone-400'}`}>{aChildren}</span>;
              }
              return (
                <Link
                  to={parsed.href}
                  title={cleanTitle(title)}
                  className={`${isLight ? 'text-[#2563EB] hover:text-[#1D4ED8]' : 'text-blue-300 hover:text-blue-200'} hover:underline transition-colors break-words rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2`}
                >
                  {aChildren}
                </Link>
              );
            }
            return (
              <a
                href={parsed.href}
                title={cleanTitle(title)}
                target={parsed.external ? '_blank' : undefined}
                rel={parsed.external ? 'noopener noreferrer nofollow' : undefined}
                aria-label={
                  parsed.external && linkText
                    ? `${linkText} (${isEn ? 'opens in new tab' : 'buka tab baru'})`
                    : undefined
                }
                className={`${isLight ? 'text-[#2563EB] hover:text-[#1D4ED8]' : 'text-blue-300 hover:text-blue-200'} hover:underline transition-colors break-words rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2`}
              >
                {aChildren}
              </a>
            );
          },
          img: ({ src, alt, title, width, height }: any) => {
            const parsed = parseContentUrl(src);
            if (!parsed || /^(mailto|tel):/i.test(parsed.href)) {
              return null;
            }
            return (
              <img
                src={parsed.href}
                alt={cleanText(alt, 300) || (isEn ? 'Image' : 'Gambar')}
                title={cleanTitle(title)}
                width={cleanDimension(width)}
                height={cleanDimension(height)}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className={`rounded-2xl border ${isLight ? 'border-slate-200' : 'border-stone-800'} my-4 max-w-full h-auto`}
              />
            );
          },
          table: ({ children: tChildren }: any) => (
            <div
              role="region"
              tabIndex={0}
              aria-label={isEn ? 'Table, scroll sideways to see all columns' : 'Tabel, geser ke samping untuk melihat semua kolom'}
              className={`overflow-x-auto my-5 rounded-2xl border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${isLight ? 'border-slate-200' : 'border-stone-800'}`}
            >
              <table className={`min-w-full divide-y text-sm ${isLight ? 'divide-slate-200' : 'divide-stone-800'}`}>{tChildren}</table>
            </div>
          ),
          th: ({ children: thChildren }: any) => (
            <th scope="col" className={`px-4 py-2.5 text-left text-[13px] font-bold uppercase tracking-wide ${isLight ? 'bg-blue-50 text-[#1E3A8A] border-b-2 border-blue-200' : 'bg-blue-950/60 text-blue-200 border-b-2 border-blue-900/60'}`}>
              {thChildren}
            </th>
          ),
          td: ({ children: tdChildren }: any) => (
            <td className={`px-4 py-2.5 border-t break-words ${isLight ? 'border-slate-100 text-slate-700' : 'border-stone-800/70 text-stone-300'}`}>{tdChildren}</td>
          ),
          blockquote: ({ children: bChildren }: any) => (
            <blockquote className={`border-l-4 pl-4 pr-3 py-2 rounded-r-xl my-4 italic break-words ${isLight ? 'border-[#2563EB]/70 bg-blue-50/70 text-slate-700' : 'border-blue-400/70 bg-stone-900/70 text-stone-300'}`}>
              {bChildren}
            </blockquote>
          ),
          pre: ({ children: pChildren }: any) => (
            <pre className={`overflow-x-auto max-w-full rounded-2xl border p-4 my-4 text-sm ${isLight ? 'border-slate-200 bg-slate-50 text-slate-800' : 'border-stone-800 bg-stone-900 text-stone-200'}`}>
              {pChildren}
            </pre>
          ),
          code: ({ children: cChildren, className: codeClassName }: any) => {
            // Class mentah dari HTML CMS tidak diteruskan: hanya penanda
            // bahasa markdown yang sah, bukan utility layout sembarang.
            const langClass =
              typeof codeClassName === 'string'
                ? codeClassName
                    .split(/\s+/)
                    .find((c: string) => /^language-[a-z0-9][a-z0-9+.-]*$/i.test(c))
                : undefined;
            return (
              <code className={`${langClass || ''} break-words`}>
                {cChildren}
              </code>
            );
          },
          // Tag polos dirender tanpa atribut mentah: class/id/style dari
          // HTML CMS (sanitize mengizinkan class) tidak boleh menjadi
          // overlay/layout sembarang di halaman publik; tipografi tetap
          // dari prose induk.
          p: ({ children: c }: any) => <p>{c}</p>,
          span: ({ children: c }: any) => <span>{c}</span>,
          ul: ({ children: c }: any) => <ul>{c}</ul>,
          ol: ({ children: c }: any) => <ol>{c}</ol>,
          li: ({ children: c }: any) => <li>{c}</li>,
          strong: ({ children: c }: any) => <strong>{c}</strong>,
          em: ({ children: c }: any) => <em>{c}</em>,
          b: ({ children: c }: any) => <b>{c}</b>,
          i: ({ children: c }: any) => <i>{c}</i>,
          u: ({ children: c }: any) => <u>{c}</u>,
          del: ({ children: c }: any) => <del>{c}</del>,
          sup: ({ children: c }: any) => <sup>{c}</sup>,
          sub: ({ children: c }: any) => <sub>{c}</sub>,
          thead: ({ children: c }: any) => <thead>{c}</thead>,
          tbody: ({ children: c }: any) => <tbody>{c}</tbody>,
          tr: ({ children: c }: any) => <tr>{c}</tr>,
          hr: () => <hr />,
          br: () => <br />,
          // Blok kolom/galeri CMS: class penanda dari editor dipetakan ke
          // layout aman di sini. Class lain dari konten tidak diteruskan,
          // jadi konten tidak bisa menyuntikkan gaya sembarang.
          div: ({ className, children: dChildren }: any) => {
            const cls = String(className || '');
            if (cls.includes('cms-columns-3')) {
              return <div className="grid grid-cols-1 md:grid-cols-3 gap-4 my-5">{dChildren}</div>;
            }
            if (cls.includes('cms-columns')) {
              return <div className="grid grid-cols-1 md:grid-cols-2 gap-4 my-5">{dChildren}</div>;
            }
            if (cls.includes('cms-gallery-item')) {
              return (
                <div className={`rounded-2xl border overflow-hidden ${isLight ? 'border-slate-200 bg-white' : 'border-stone-800 bg-stone-900'} [&_img]:my-0 [&_img]:rounded-none [&_img]:border-0 [&_img]:w-full [&_img]:h-36 sm:[&_img]:h-44 [&_img]:object-cover [&_p]:px-3 [&_p]:py-2 [&_p]:text-[13px] [&_p]:leading-snug`}>
                  {dChildren}
                </div>
              );
            }
            if (cls.includes('cms-gallery')) {
              return <div className="grid grid-cols-2 md:grid-cols-3 gap-2 sm:gap-3 my-5 min-w-0">{dChildren}</div>;
            }
            if (cls.includes('cms-col')) {
              return <div className={`rounded-2xl border p-4 min-w-0 break-words ${isLight ? 'border-slate-200 bg-slate-50' : 'border-stone-800 bg-stone-900/60'} [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&>div]:my-3 [&_img]:max-w-full`}>{dChildren}</div>;
            }
            return <div>{dChildren}</div>;
          },
          iframe: () => null,
          script: () => null,
          object: () => null,
          embed: () => null,
        }}
      >
        {cleanContent}
      </Markdown>
    </div>
  );
};
