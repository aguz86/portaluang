import React, { useState, useEffect, useMemo, useRef } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { LandingLayout } from "../components/LandingLayout";
import { SafeMarkdown } from "../components/SafeMarkdown";
import { Loader2, Calendar, ArrowLeft, Search, Clock, User, BookOpen, X } from "lucide-react";
import type { BlogPost } from "./admin/AdminPosts";
import { isSafeUrl } from "../utils/security";
import { safeParseJson } from "../utils/safeFetch";
import { useLanguage } from "../i18n";

const asText = (v: unknown): string => (typeof v === "string" ? v : "");
// Teks CMS: NFKC (fullwidth terbaca), buang karakter format/bidi yang bisa
// membalik tampilan, cap per code point agar tidak membelah emoji.
const cleanText = (v: unknown, cap: number): string =>
  Array.from(
    asText(v)
      .normalize("NFKC")
      .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g, "")
  )
    .slice(0, cap)
    .join("")
    .trim();
const foldDigits = (s: string): string =>
  s.replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0E50-\u0E59]/g, (ch) => {
    const c = ch.charCodeAt(0);
    const base = c >= 0x0e50 ? 0x0e50 : c >= 0x09e6 ? 0x09e6 : c >= 0x0966 ? 0x0966 : c >= 0x06f0 ? 0x06f0 : 0x0660;
    return String(c - base);
  });
// Tanggal ketat: ISO kalender mustahil (2026-02-31) dulu rollover jadi
// 3 Mar; epoch detik/ms angka dan string numerik dulu tampil kosong/1970.
const parsePostDate = (value: unknown): Date | null => {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    const ms = value < 1e12 ? value * 1000 : value;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const s = foldDigits(cleanText(value, 64));
  if (!s) return null;
  if (/^\d{10,13}$/.test(s)) return parsePostDate(Number(s));
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/);
  if (iso) {
    const [y, m, day] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
    const probe = new Date(Date.UTC(y, m - 1, day));
    if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== day) return null;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};
const formatPostDate = (value: string, en: boolean, long = false): string => {
  const d = parsePostDate(value);
  if (!d) return "";
  return d.toLocaleDateString(en ? "en-GB" : "id-ID", {
    year: "numeric",
    month: long ? "long" : "short",
    day: "numeric",
    timeZone: "Asia/Jakarta",
  });
};
// readingTime: "5 menit"/fullwidth terbaca; hex/array/boolean/raksasa ditolak.
const cleanReadingTime = (v: unknown): number | undefined => {
  let n: number;
  if (typeof v === "number") n = v;
  else if (typeof v === "string") {
    const s = foldDigits(v.normalize("NFKC")).trim().replace(/\s*(menit|mnt|min|minutes?)$/i, "");
    if (!/^\d+(?:[.,]\d+)?$/.test(s)) return undefined;
    n = Number(s.replace(",", "."));
  } else return undefined;
  return Number.isFinite(n) && n > 0 && n <= 600 ? Math.max(1, Math.ceil(n)) : undefined;
};
const normalizePost = (raw: unknown): BlogPost | null => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  // Status kapital/fullwidth/alias dulu membuat artikel terbit hilang.
  const status = cleanText(r.status, 32).toLowerCase().replace(/[\s_-]+/g, "");
  if (!["published", "publish", "terbit", "live", "online"].includes(status)) return null;
  const id =
    typeof r.id === "number" && Number.isFinite(r.id) ? String(r.id) : cleanText(r.id, 128);
  const title = cleanText(r.title, 300);
  if (!id || !title) return null;
  const created = parsePostDate(r.createdAt);
  return {
    id,
    title,
    slug: cleanText(r.slug, 200),
    content: cleanText(r.content, 200000),
    excerpt: cleanText(r.excerpt, 1000),
    coverImage: cleanText(r.coverImage, 2048) || undefined,
    category: cleanText(r.category, 80) || undefined,
    titleEn: cleanText(r.titleEn, 300) || undefined,
    excerptEn: cleanText(r.excerptEn, 1000) || undefined,
    contentEn: cleanText(r.contentEn, 200000) || undefined,
    categoryEn: cleanText(r.categoryEn, 80) || undefined,
    seoTitle: cleanText(r.seoTitle, 300) || undefined,
    seoDescription: cleanText(r.seoDescription, 1000) || undefined,
    seoTitleEn: cleanText(r.seoTitleEn, 300) || undefined,
    seoDescriptionEn: cleanText(r.seoDescriptionEn, 1000) || undefined,
    author: cleanText(r.author, 100) || undefined,
    readingTime: cleanReadingTime(r.readingTime),
    createdAt: created ? created.toISOString() : "",
    status: "published",
  };
};
// Pencarian: spasi ganda/fullwidth/diakritik disamakan dua arah.
const foldSearch = (s: string): string =>
  foldDigits(s.normalize("NFKC"))
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036F]/g, "")
    .replace(/\s+/g, " ")
    .trim();
const excerptOf = (p: BlogPost, en = false): string => {
  const raw =
    (en && p.excerptEn?.trim() ? p.excerptEn : p.excerpt) ||
    (en && p.contentEn?.trim() ? p.contentEn : p.content)
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/[#*_`>]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  if (!raw) return "";
  const chars = Array.from(raw);
  return chars.length > 150 ? chars.slice(0, 150).join("").trimEnd() + "..." : raw;
};

const DEFAULT_POSTS: BlogPost[] = [
  {
    id: "bawaan-anggaran-terencana", slug: "anggaran-terencana-setiap-rupiah-punya-tugas",
    title: "Anggaran Terencana: Setiap Rupiah Punya Tugas",
    excerpt: "Cara sederhana membagi penghasilan ke kebutuhan, tagihan, tabungan, dan investasi sebelum bulan dimulai.",
    category: "Anggaran", author: "Portal Uang", status: "published", readingTime: 4,
    createdAt: "2026-12-22T00:00:00.000Z",
    titleEn: "Planned Budgeting: Every Rupiah Has a Job",
    excerptEn: "A simple way to split your income across needs, bills, savings, and investments before the month begins.",
    categoryEn: "Budgeting",
    contentEn: "## Start with real income\n\nRecord the income that actually arrives, then give every rupiah a job: essentials, bills, savings goals, and investments.\n\n## Check what is still unallocated\n\nThe target is simple: unallocated money close to Rp0, not because it was spent, but because everything is planned.\n\n## Review once a week\n\nLook at categories that went over plan, move allocations deliberately, and do not wait until month-end to be surprised.",
    content: "## Mulai dari penghasilan nyata\n\nCatat penghasilan yang benar-benar masuk, lalu beri tugas ke setiap rupiah: kebutuhan pokok, tagihan, tabungan untuk tujuanmu, dan investasi.\n\n## Periksa sisa yang belum dialokasi\n\nTargetnya sederhana: uang yang belum dialokasi mendekati Rp0, bukan karena habis dibelanjakan, tetapi karena semua sudah direncanakan.\n\n## Tinjau seminggu sekali\n\nLihat pos yang melewati rencana, pindahkan alokasi dengan sadar, dan jangan menunggu akhir bulan untuk terkejut.",
  },
  {
    id: "bawaan-foto-struk", slug: "catat-transaksi-dari-foto-struk",
    title: "Catat Transaksi dari Foto Struk Tanpa Mengetik Panjang",
    excerpt: "Kirim foto struk ke bot Telegram, periksa kategori yang disarankan, lalu simpan setelah kamu setuju.",
    category: "Panduan", author: "Portal Uang", status: "published", readingTime: 3,
    createdAt: "2026-12-21T00:00:00.000Z",
    titleEn: "Record Transactions from a Receipt Photo Without Long Typing",
    excerptEn: "Send a receipt photo to the Telegram bot, check the suggested category, then save after you agree.",
    categoryEn: "Guide",
    contentEn: "## Send a clear photo\n\nMake sure the total, date, and store name are readable. A blurry photo makes the reading less accurate.\n\n## Check before saving\n\nPortal Uang shows a draft transaction and category. You can approve it, change the category, or cancel. Nothing is saved until you confirm.\n\n## Protect your privacy\n\nNever send a photo showing a card number, PIN, or OTP code.",
    content: "## Kirim foto yang jelas\n\nPastikan total, tanggal, dan nama toko terbaca. Foto yang buram membuat hasil bacaan kurang tepat.\n\n## Periksa sebelum simpan\n\nPortal Uang menampilkan draf transaksi dan kategori. Kamu bisa menyetujui, mengganti kategori, atau membatalkan. Transaksi hanya tersimpan setelah kamu konfirmasi.\n\n## Jaga privasi\n\nJangan kirim foto yang memuat nomor kartu, PIN, atau kode OTP.",
  },
  {
    id: "bawaan-dana-darurat", slug: "membangun-dana-darurat-pelan-pelan",
    title: "Membangun Dana Darurat Pelan-Pelan",
    excerpt: "Mulai dari target kecil yang realistis, pisahkan tabungannya, dan naikkan bertahap setiap gajian.",
    category: "Tabungan", author: "Portal Uang", status: "published", readingTime: 4,
    createdAt: "2026-12-20T00:00:00.000Z",
    titleEn: "Building an Emergency Fund, Slowly",
    excerptEn: "Start with a small realistic target, keep it separate, and raise it gradually every payday.",
    categoryEn: "Savings",
    contentEn: "## Set the first target\n\nIt does not have to be big right away. The first target can be one month of living costs, then grow step by step.\n\n## Keep it apart from daily money\n\nCreate a dedicated savings goal so the emergency fund does not mix with spending.\n\n## Automate it after payday\n\nSet it aside at the start, not from what is left. Small regular amounts beat large rare intentions.",
    content: "## Tentukan target pertama\n\nTidak harus langsung besar. Target pertama bisa biaya hidup satu bulan, lalu naik bertahap.\n\n## Pisahkan dari uang harian\n\nBuat target tabungan khusus agar dana darurat tidak tercampur belanja.\n\n## Otomatiskan setelah gajian\n\nSisihkan di awal, bukan menunggu sisa. Jumlah kecil yang rutin lebih kuat daripada niat besar yang jarang jalan.",
  },
];

export default function Blog() {
  const { lang } = useLanguage();
  const en = lang === "en";
  const pick = (idText?: string, enText?: string) =>
    en && enText?.trim() ? enText : idText || "";
  const [posts, setPosts] = useState<BlogPost[]>(DEFAULT_POSTS);
  const [loading, setLoading] = useState(false);
  const [postsLoaded, setPostsLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();
  const loadSeqRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const seq = ++loadSeqRef.current;
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 15000);
      try {
        const res = await fetch("/api/posts", { cache: "no-store", signal: controller.signal });
        const data = await safeParseJson(res);
        if (cancelled || seq !== loadSeqRef.current) return;
        // success:"false" (string) dulu truthy dan lolos sebagai sukses.
        if (!res.ok || data?.success !== true || !Array.isArray(data.data)) { setLoadError(true); return; }
        setLoadError(false);
        const seenId = new Set<string>();
        const seenSlug = new Set<string>();
        const published = data.data
          .map(normalizePost)
          .filter((post: BlogPost | null): post is BlogPost => {
            if (!post || seenId.has(post.id)) return false;
            seenId.add(post.id);
            // Slug dobel: tautan artikel kedua dulu membuka artikel pertama.
            const slugKey = post.slug.toLowerCase();
            if (slugKey && seenSlug.has(slugKey)) post.slug = "";
            else if (slugKey) seenSlug.add(slugKey);
            return true;
          })
          .sort((a: BlogPost, b: BlogPost) => (parsePostDate(b.createdAt)?.getTime() || 0) - (parsePostDate(a.createdAt)?.getTime() || 0));
        // Realtime admin/CMS: daftar dan artikel terbuka mengikuti server.
        // Bila server kosong, artikel bawaan tetap tampil.
        if (published.length > 0) setPosts((prev) => JSON.stringify(prev) === JSON.stringify(published) ? prev : published);
      } catch { if (!cancelled && seq === loadSeqRef.current) setLoadError(true); /* pertahankan artikel terakhir/bawaan */ }
      finally { window.clearTimeout(timer); if (!cancelled && seq === loadSeqRef.current) { setLoading(false); setPostsLoaded(true); } }
    };
    void load();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 30000);
    const onFocus = () => { void load(); };
    const onVisible = () => { if (document.visibilityState === "visible") void load(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => { cancelled = true; loadSeqRef.current += 1; window.clearInterval(timer); window.removeEventListener("focus", onFocus); document.removeEventListener("visibilitychange", onVisible); };
  }, [reloadKey]);

  // Slug tautan tempelan ber-spasi/fullwidth/kapital tetap membuka artikel.
  const activeSlug = cleanText(searchParams.get("slug"), 200);
  const activePost = useMemo(
    () =>
      activeSlug
        ? posts.find(
            (p) =>
              (p.slug && p.slug.toLowerCase() === activeSlug.toLowerCase()) || p.id === activeSlug
          ) || null
        : null,
    [posts, activeSlug]
  );

  // Sentinel null: kategori asli bernama "SEMUA" dulu bentrok chip Semua.
  const categories = useMemo(() => {
    const seen = new Map<string, string>();
    posts.forEach((p) => {
      if (p.category && !seen.has(p.category.toLowerCase())) seen.set(p.category.toLowerCase(), p.category);
    });
    return Array.from(seen.values());
  }, [posts]);

  const filteredPosts = useMemo(() => {
    const q = foldSearch(searchTerm);
    return posts.filter((p) => {
      const matchCat =
        !selectedCategory || (p.category || "").toLowerCase() === selectedCategory.toLowerCase();
      const matchSearch =
        !q ||
        foldSearch(p.title).includes(q) ||
        foldSearch(p.titleEn || "").includes(q) ||
        foldSearch(p.excerpt || "").includes(q) ||
        foldSearch(p.excerptEn || "").includes(q) ||
        foldSearch(p.category || "").includes(q) ||
        foldSearch(p.categoryEn || "").includes(q) ||
        foldSearch(p.author || "").includes(q) ||
        foldSearch(p.content).includes(q) ||
        foldSearch(p.contentEn || "").includes(q);
      return matchCat && matchSearch;
    });
  }, [posts, selectedCategory, searchTerm]);

  const tocHeadings = useMemo(() => {
    const tocContent = activePost ? pick(activePost.content, activePost.contentEn) : "";
    if (!tocContent) return [];
    const out: Array<{ level: number; text: string; id: string }> = [];
    const seen = new Map<string, number>();
    let inFence = false;
    for (const line of tocContent.split(/\r?\n/)) {
      // Baris "## ..." di dalam blok kode dulu ikut jadi daftar isi.
      if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
      if (inFence) continue;
      const m = line.match(/^(#{2,3})\s+(.+)/);
      if (!m) continue;
      const text = m[2]
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/[*_`~]/g, "")
        .replace(/\s+#+\s*$/, "")
        .trim();
      const base = foldSearch(text).replace(/[^a-z0-9\s-]/g, "").trim().replace(/\s+/g, "-");
      if (!text || !base) continue;
      const n = (seen.get(base) || 0) + 1;
      seen.set(base, n);
      out.push({ level: m[1].length, text, id: n > 1 ? `${base}-${n}` : base });
      if (out.length >= 60) break;
    }
    return out;
  }, [activePost, lang]);

  const openPost = (post: BlogPost) => {
    setSearchParams({ slug: post.slug || post.id });
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  };

  const scrollTop = () => {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  };
  const closePost = () => {
    setSearchParams({});
    scrollTop();
  };

  return (
    <LandingLayout>
      <div className="py-12 sm:py-16 max-w-6xl mx-auto px-4 w-full">
        {!activePost ? (
          <>
            {activeSlug && postsLoaded && (
              <div className="mb-8 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900" role="alert">
                {en ? "The article you opened was not found. The link may be broken or the article has moved." : "Artikel yang kamu buka tidak ditemukan. Tautannya mungkin rusak atau artikelnya sudah dipindah."}{' '}
                <button type="button" onClick={closePost} className="inline-flex min-h-[44px] items-center font-bold underline underline-offset-2">{en ? "View all articles" : "Lihat semua artikel"}</button>
              </div>
            )}
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-2">
                  {en ? "Financial Education" : "Edukasi Finansial"}
                </div>
                <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight mb-2">
                  {en ? "Blog & Articles" : "Blog & Artikel"}
                </h1>
                <p className="text-base text-slate-600">
                  {en ? "In-depth guides, cash management tips, and inspiration for your financial journey." : "Panduan mendalam, tips pengelolaan kas, dan inspirasi perjalanan finansial kamu."}
                </p>
              </div>
              <div className="relative w-full md:w-72">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Escape") setSearchTerm(""); }}
                  placeholder={en ? "Search articles or topics..." : "Cari artikel atau topik..."}
                  aria-label={en ? "Search articles" : "Cari artikel"}
                  className="w-full min-h-[44px] pl-10 pr-12 py-2.5 bg-white border border-slate-200 rounded-xl text-base sm:text-sm text-slate-900 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 shadow-sm"
                />
                {searchTerm && (
                  <button type="button" aria-label={en ? "Clear search" : "Hapus pencarian"} onClick={() => setSearchTerm("")} className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]">
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {posts.length > 0 && (
              <p role="status" className="text-xs text-slate-500 mb-4">
                {en
                  ? `${filteredPosts.length} of ${posts.length} articles`
                  : `${filteredPosts.length} dari ${posts.length} artikel`}
              </p>
            )}

            {loadError && (
              <div className="mb-6 flex flex-wrap items-center gap-3 rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-800" role="alert">
                <span>{en ? "Articles could not be refreshed. Showing the last available articles." : "Artikel belum bisa diperbarui. Menampilkan artikel terakhir yang tersedia."}</span>
                <button type="button" onClick={() => setReloadKey((n) => n + 1)} className="min-h-[44px] rounded-xl bg-[#2563EB] px-4 font-bold text-white hover:bg-[#1D4ED8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2">{en ? "Try again" : "Coba Lagi"}</button>
              </div>
            )}
            {categories.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-8">
                {[ "", ...categories ].map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    aria-pressed={selectedCategory === cat}
                    className={`min-h-[44px] px-4 py-1.5 rounded-xl text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 ${
                      selectedCategory === cat
                        ? "bg-[#2563EB] text-white shadow-sm shadow-blue-600/20"
                        : "bg-white border border-slate-200 text-slate-600 hover:border-slate-300 hover:text-slate-900"
                    }`}
                  >
                    {cat === "" ? (en ? "All" : "Semua") : cat}
                  </button>
                ))}
              </div>
            )}

            {loading ? (
              <div className="flex justify-center items-center h-64" role="status" aria-label={en ? "Loading articles" : "Memuat artikel"}>
                <Loader2 className="w-8 h-8 text-[#2563EB] animate-spin" />
              </div>
            ) : filteredPosts.length === 0 ? (
              <div className="text-center py-16 bg-white rounded-3xl border border-slate-200/90 shadow-sm">
                <h3 className="text-xl font-bold text-slate-800 mb-2">{searchTerm || selectedCategory !== "" ? (en ? "No matching articles" : "Tidak ada artikel yang cocok") : (en ? "No articles yet" : "Belum ada artikel")}</h3>
                <p className="text-slate-500 text-sm">
                  {searchTerm || selectedCategory !== "" ? (en ? "Try another keyword or category." : "Coba kata kunci atau kategori lain.") : (en ? "We are preparing helpful educational content for you. Please come back later." : "Kami sedang menyiapkan konten edukasi menarik untuk kamu. Kembali lagi nanti.")}
                </p>
                {(searchTerm || selectedCategory !== "") && posts.length > 0 && (
                  <button type="button" onClick={() => { setSearchTerm(""); setSelectedCategory(""); }} className="mt-5 min-h-[44px] px-5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2">
                    {en ? "Show all articles" : "Tampilkan semua artikel"}
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredPosts.map((post) => (
                  <Link
                    key={post.id}
                    to={`/blog?slug=${encodeURIComponent(post.slug || post.id)}`}
                    aria-label={`${en ? "Read article" : "Baca artikel"}: ${pick(post.title, post.titleEn)}`}
                    onClick={scrollTop}
                    className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden hover:border-blue-300 hover:shadow-[0_8px_24px_rgba(37,99,235,0.08)] shadow-[0_2px_10px_rgba(15,23,42,0.03)] transition-all flex flex-col group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
                  >
                    {post.coverImage && isSafeUrl(post.coverImage) && (
                      <img
                        src={post.coverImage}
                        alt={pick(post.title, post.titleEn)}
                        loading="lazy"
                        onError={(e) => { e.currentTarget.style.display = "none"; }}
                        className="w-full h-44 object-cover border-b border-slate-100"
                      />
                    )}
                    <div className="p-6 flex flex-col flex-1">
                      <div className="flex items-center justify-between gap-2 text-slate-400 text-xs mb-3">
                        {formatPostDate(post.createdAt, en) && (
                          <span className="inline-flex items-center gap-1.5">
                            <Calendar aria-hidden="true" className="w-3.5 h-3.5" />
                            {formatPostDate(post.createdAt, en)}
                          </span>
                        )}
                        {post.readingTime && (
                          <span className="inline-flex items-center gap-1 text-[#2563EB] font-semibold">
                            <Clock className="w-3.5 h-3.5" /> {post.readingTime} {en ? "min read" : "menit baca"}
                          </span>
                        )}
                      </div>
                      {post.category && (
                        <span className="inline-block w-fit px-2 py-0.5 rounded-md bg-blue-50 border border-blue-100 text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-2">
                          {pick(post.category, post.categoryEn)}
                        </span>
                      )}
                      <h2 className="text-lg font-extrabold text-slate-900 mb-2 line-clamp-2 break-words group-hover:text-[#2563EB] transition-colors">
                        {pick(post.title, post.titleEn)}
                      </h2>
                      <p className="text-sm text-slate-600 mb-5 line-clamp-3 flex-1">
                        {excerptOf(post, en)}
                      </p>

                      <div className="text-[#2563EB] font-bold text-sm mt-auto">
                        {en ? "Read more" : "Baca selengkapnya"} &rarr;
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <article className="lg:col-span-8 bg-white border border-slate-200/90 rounded-3xl p-6 sm:p-10 shadow-[0_2px_12px_rgba(15,23,42,0.04)]">
              <button
                type="button"
                onClick={closePost}
                className="inline-flex items-center gap-2 text-slate-500 hover:text-[#2563EB] transition-colors mb-7 font-semibold text-sm min-h-[44px]"
              >
                <ArrowLeft className="w-4 h-4" />
                {en ? "Back to All Articles" : "Kembali ke Semua Artikel"}
              </button>

              {activePost.coverImage && isSafeUrl(activePost.coverImage) && (
                <img
                  src={activePost.coverImage}
                  alt={pick(activePost.title, activePost.titleEn)}
                  onError={(e) => { e.currentTarget.style.display = "none"; }}
                  className="w-full max-h-96 object-cover rounded-2xl border border-slate-200 mb-8"
                />
              )}

              <div className="mb-8 pb-6 border-b border-slate-100">
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 font-medium mb-3">
                  {activePost.category && (
                    <span className="px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-100 text-[#2563EB] font-bold uppercase">
                      {pick(activePost.category, activePost.categoryEn)}
                    </span>
                  )}
                  {formatPostDate(activePost.createdAt, en, true) && (
                    <span className="inline-flex items-center gap-1.5 text-slate-600">
                      <Calendar aria-hidden="true" className="w-4 h-4 text-[#2563EB]" />
                      {formatPostDate(activePost.createdAt, en, true)}
                    </span>
                  )}
                  {activePost.author && (
                    <span className="inline-flex items-center gap-1.5">
                      <User className="w-4 h-4 text-slate-400" /> {activePost.author}
                    </span>
                  )}
                  {activePost.readingTime && (
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-slate-400" /> {activePost.readingTime} {en ? "minutes read" : "menit baca"}
                    </span>
                  )}
                </div>
                <h1 className="text-2xl sm:text-4xl font-extrabold text-slate-900 leading-tight tracking-tight break-words">
                  {pick(activePost.title, activePost.titleEn)}
                </h1>
              </div>

              <div className="prose prose-slate lg:prose-lg max-w-none prose-headings:text-slate-900 prose-a:text-[#2563EB] prose-strong:text-slate-900">
                <SafeMarkdown theme="light">{pick(activePost.content, activePost.contentEn)}</SafeMarkdown>
              </div>
            </article>

            {tocHeadings.length > 0 && (
              <aside className="lg:col-span-4 hidden lg:block">
                <div className="sticky top-24 bg-white border border-slate-200/90 rounded-2xl p-5 space-y-3 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#2563EB] border-b border-slate-100 pb-2.5">
                    <BookOpen className="w-4 h-4" />
                    {en ? "Table of Contents" : "Daftar Isi Artikel"}
                  </div>
                  <nav className="space-y-1.5 text-xs">
                    {tocHeadings.map((h, i) => (
                      <a
                        key={`${h.id}-${i}`}
                        href={`#${h.id}`}
                        className={`flex min-h-[44px] items-center text-slate-600 hover:text-[#2563EB] transition-colors py-1 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                          h.level === 3 ? "pl-3 text-xs" : "font-semibold"
                        }`}
                      >
                        {h.text}
                      </a>
                    ))}
                  </nav>
                </div>
              </aside>
            )}
          </div>
        )}
      </div>
    </LandingLayout>
  );
}
