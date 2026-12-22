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

/**
 * URL konten CMS lebih ketat dari isSafeUrl umum:
 * - "/\host-lain" dan "//host-lain" ditolak (browser membacanya
 *   sebagai protocol-relative ke host lain).
 * - backslash dan karakter kontrol di mana pun ditolak.
 * - skema hanya http/https/mailto/tel; path relatif/fragment boleh.
 */
const parseContentUrl = (raw: unknown): { href: string; external: boolean } | null => {
  if (typeof raw !== 'string') return null;
  const href = raw.trim();
  if (!href || /[\u0000-\u0020\u007f\\]/.test(href)) return null;
  if (href.startsWith('//')) return null;
  if (href.startsWith('#') || href.startsWith('?')) return { href, external: false };
  if (href.startsWith('/')) return { href, external: false };

  const scheme = href.match(/^([a-z][a-z0-9+.-]*):/i)?.[1]?.toLowerCase();
  if (scheme) {
    if (!['http', 'https', 'mailto', 'tel'].includes(scheme)) return null;
    if (scheme === 'mailto' || scheme === 'tel') return { href, external: false };
    try {
      const parsed = new URL(href);
      const sameHost = ['portaluang.id', 'www.portaluang.id'].includes(parsed.hostname.toLowerCase());
      return { href, external: !sameHost };
    } catch {
      return null;
    }
  }
  // Path relatif tanpa skema (mis. "harga" atau "./harga").
  return { href, external: false };
};

const cleanTitle = (title: unknown): string | undefined =>
  typeof title === 'string' && title.trim() ? title.trim().slice(0, 200) : undefined;

const cleanDimension = (value: unknown): number | undefined => {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) && n > 0 && n <= 10000 ? Math.round(n) : undefined;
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
                alt={typeof alt === 'string' && alt.trim() ? alt.trim().slice(0, 300) : isEn ? 'Image' : 'Gambar'}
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
          code: ({ children: cChildren, className: codeClassName }: any) => (
            <code className={`${typeof codeClassName === 'string' ? codeClassName : ''} break-words`}>
              {cChildren}
            </code>
          ),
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
