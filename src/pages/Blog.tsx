import React, { useState, useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { LandingLayout } from "../components/LandingLayout";
import { SafeMarkdown } from "../components/SafeMarkdown";
import { Loader2, Calendar, ArrowLeft, Search, Clock, User, BookOpen } from "lucide-react";
import type { BlogPost } from "./admin/AdminPosts";
import { isSafeUrl } from "../utils/security";
import { safeParseJson } from "../utils/safeFetch";


const DEFAULT_POSTS: BlogPost[] = [
  {
    id: "bawaan-anggaran-terencana", slug: "anggaran-terencana-setiap-rupiah-punya-tugas",
    title: "Anggaran Terencana: Setiap Rupiah Punya Tugas",
    excerpt: "Cara sederhana membagi penghasilan ke kebutuhan, tagihan, tabungan, dan investasi sebelum bulan dimulai.",
    category: "Anggaran", author: "Portal Uang", status: "published", readingTime: 4,
    createdAt: "2026-12-22T00:00:00.000Z",
    content: "## Mulai dari penghasilan nyata\n\nCatat penghasilan yang benar-benar masuk, lalu beri tugas ke setiap rupiah: kebutuhan pokok, tagihan, tabungan tujuan, dan investasi.\n\n## Periksa sisa yang belum dialokasi\n\nTargetnya sederhana: uang yang belum dialokasi mendekati Rp0, bukan karena habis dibelanjakan, tetapi karena semua sudah direncanakan.\n\n## Tinjau seminggu sekali\n\nLihat pos yang melewati rencana, pindahkan alokasi dengan sadar, dan jangan menunggu akhir bulan untuk terkejut.",
  },
  {
    id: "bawaan-foto-struk", slug: "catat-transaksi-dari-foto-struk",
    title: "Catat Transaksi dari Foto Struk Tanpa Mengetik Panjang",
    excerpt: "Kirim foto struk ke bot Telegram, periksa kategori yang disarankan, lalu simpan setelah kamu setuju.",
    category: "Panduan", author: "Portal Uang", status: "published", readingTime: 3,
    createdAt: "2026-12-21T00:00:00.000Z",
    content: "## Kirim foto yang jelas\n\nPastikan total, tanggal, dan nama toko terbaca. Foto yang buram membuat hasil bacaan kurang tepat.\n\n## Periksa sebelum simpan\n\nPortal Uang menampilkan draf transaksi dan kategori. Kamu bisa menyetujui, mengganti kategori, atau membatalkan. Transaksi hanya tersimpan setelah kamu konfirmasi.\n\n## Jaga privasi\n\nJangan kirim foto yang memuat nomor kartu, PIN, atau kode OTP.",
  },
  {
    id: "bawaan-dana-darurat", slug: "membangun-dana-darurat-pelan-pelan",
    title: "Membangun Dana Darurat Pelan-Pelan",
    excerpt: "Mulai dari target kecil yang realistis, pisahkan tabungannya, dan naikkan bertahap setiap gajian.",
    category: "Tabungan", author: "Portal Uang", status: "published", readingTime: 4,
    createdAt: "2026-12-20T00:00:00.000Z",
    content: "## Tentukan target pertama\n\nTidak harus langsung besar. Target pertama bisa biaya hidup satu bulan, lalu naik bertahap.\n\n## Pisahkan dari uang harian\n\nBuat target tabungan khusus agar dana darurat tidak tercampur belanja.\n\n## Otomatiskan setelah gajian\n\nSisihkan di awal, bukan menunggu sisa. Jumlah kecil yang rutin lebih kuat daripada niat besar yang jarang jalan.",
  },
];

export default function Blog() {
  const [posts, setPosts] = useState<BlogPost[]>(DEFAULT_POSTS);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("SEMUA");
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    fetch("/api/posts")
      .then((res) => safeParseJson(res))
      .then((data) => {
        if (data.success && data.data) {
          const published = data.data.filter((p: BlogPost) => p.status === "published");
          published.sort(
            (a: BlogPost, b: BlogPost) =>
              new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );
          // Data admin/CMS menggantikan bawaan; bila server kosong,
          // artikel bawaan tetap tampil (tidak ada halaman kosong).
          if (published.length > 0) setPosts(published);
        }
        setLoading(false);
      })
      .catch(() => {
        setLoading(false);
      });
  }, []);

  const activeSlug = searchParams.get("slug");
  const activePost = useMemo(
    () => (activeSlug ? posts.find((p) => p.slug === activeSlug || p.id === activeSlug) || null : null),
    [posts, activeSlug]
  );

  const categories = useMemo(() => {
    const cats = new Set<string>(["SEMUA"]);
    posts.forEach((p) => {
      if (p.category) cats.add(p.category);
    });
    return Array.from(cats);
  }, [posts]);

  const filteredPosts = useMemo(() => {
    return posts.filter((p) => {
      const matchCat = selectedCategory === "SEMUA" || p.category === selectedCategory;
      const q = searchTerm.trim().toLowerCase();
      const matchSearch =
        !q ||
        p.title.toLowerCase().includes(q) ||
        (p.excerpt || "").toLowerCase().includes(q) ||
        (p.category || "").toLowerCase().includes(q);
      return matchCat && matchSearch;
    });
  }, [posts, selectedCategory, searchTerm]);

  const tocHeadings = useMemo(() => {
    if (!activePost?.content) return [];
    return activePost.content
      .split("\n")
      .map((line) => {
        const m = line.match(/^(#{2,3})\s+(.+)/);
        if (!m) return null;
        const text = m[2].replace(/[*_`]/g, "").trim();
        const id = text
          .toLowerCase()
          .replace(/[^a-z0-9\s-]/g, "")
          .trim()
          .replace(/\s+/g, "-");
        return { level: m[1].length, text, id };
      })
      .filter(Boolean) as Array<{ level: number; text: string; id: string }>;
  }, [activePost?.content]);

  const openPost = (post: BlogPost) => {
    setSearchParams({ slug: post.slug || post.id });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const closePost = () => {
    setSearchParams({});
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <LandingLayout>
      <div className="py-12 sm:py-16 max-w-6xl mx-auto px-4 w-full">
        {!activePost ? (
          <>
            {activeSlug && !loading && (
              <div className="mb-8 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900" role="alert">
                Artikel yang kamu buka tidak ditemukan. Tautannya mungkin rusak atau artikelnya sudah dipindah.{' '}
                <button type="button" onClick={closePost} className="font-bold underline underline-offset-2">Lihat semua artikel</button>
              </div>
            )}
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-2">
                  Edukasi Finansial
                </div>
                <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight mb-2">
                  Blog &amp; Artikel
                </h1>
                <p className="text-base text-slate-600">
                  Panduan mendalam, tips pengelolaan kas, dan inspirasi perjalanan finansial kamu.
                </p>
              </div>
              <div className="relative w-full md:w-72">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Cari artikel atau topik..."
                  className="w-full min-h-[44px] pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 shadow-sm"
                />
              </div>
            </div>

            {categories.length > 1 && (
              <div className="flex flex-wrap gap-2 mb-8">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                      selectedCategory === cat
                        ? "bg-[#2563EB] text-white shadow-sm shadow-blue-600/20"
                        : "bg-white border border-slate-200 text-slate-600 hover:border-slate-300 hover:text-slate-900"
                    }`}
                  >
                    {cat === "SEMUA" ? "Semua" : cat}
                  </button>
                ))}
              </div>
            )}

            {loading ? (
              <div className="flex justify-center items-center h-64">
                <Loader2 className="w-8 h-8 text-[#2563EB] animate-spin" />
              </div>
            ) : filteredPosts.length === 0 ? (
              <div className="text-center py-16 bg-white rounded-3xl border border-slate-200/90 shadow-sm">
                <h3 className="text-xl font-bold text-slate-800 mb-2">Belum ada artikel</h3>
                <p className="text-slate-500 text-sm">
                  Kami sedang menyiapkan konten edukasi menarik untuk kamu. Kembali lagi nanti.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredPosts.map((post) => (
                  <div
                    key={post.id}
                    className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden hover:border-blue-300 hover:shadow-[0_8px_24px_rgba(37,99,235,0.08)] shadow-[0_2px_10px_rgba(15,23,42,0.03)] transition-all flex flex-col cursor-pointer group"
                    onClick={() => openPost(post)}
                  >
                    {post.coverImage && isSafeUrl(post.coverImage) && (
                      <img
                        src={post.coverImage}
                        alt={post.title}
                        loading="lazy"
                        className="w-full h-44 object-cover border-b border-slate-100"
                      />
                    )}
                    <div className="p-6 flex flex-col flex-1">
                      <div className="flex items-center justify-between gap-2 text-slate-400 text-xs mb-3">
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5" />
                          {new Date(post.createdAt).toLocaleDateString("id-ID", {
                            year: "numeric",
                            month: "short",
                            day: "numeric",
                          })}
                        </span>
                        {post.readingTime && (
                          <span className="inline-flex items-center gap-1 text-[#2563EB] font-semibold">
                            <Clock className="w-3.5 h-3.5" /> {post.readingTime} menit baca
                          </span>
                        )}
                      </div>
                      {post.category && (
                        <span className="inline-block w-fit px-2 py-0.5 rounded-md bg-blue-50 border border-blue-100 text-[10px] font-bold uppercase tracking-wider text-[#2563EB] mb-2">
                          {post.category}
                        </span>
                      )}
                      <h2 className="text-lg font-extrabold text-slate-900 mb-2 line-clamp-2 group-hover:text-[#2563EB] transition-colors">
                        {post.title}
                      </h2>
                      <p className="text-sm text-slate-600 mb-5 line-clamp-3 flex-1">
                        {post.excerpt || post.content.replace(/[#*_`]/g, "").substring(0, 150) + "..."}
                      </p>

                      <div className="text-[#2563EB] font-bold text-sm mt-auto">
                        Baca selengkapnya &rarr;
                      </div>
                    </div>
                  </div>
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
                className="inline-flex items-center gap-2 text-slate-500 hover:text-[#2563EB] transition-colors mb-7 font-semibold text-sm min-h-[36px]"
              >
                <ArrowLeft className="w-4 h-4" />
                Kembali ke Semua Artikel
              </button>

              {activePost.coverImage && isSafeUrl(activePost.coverImage) && (
                <img
                  src={activePost.coverImage}
                  alt={activePost.title}
                  className="w-full max-h-96 object-cover rounded-2xl border border-slate-200 mb-8"
                />
              )}

              <div className="mb-8 pb-6 border-b border-slate-100">
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 font-medium mb-3">
                  {activePost.category && (
                    <span className="px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-100 text-[#2563EB] font-bold uppercase">
                      {activePost.category}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5 text-slate-600">
                    <Calendar className="w-4 h-4 text-[#2563EB]" />
                    {new Date(activePost.createdAt).toLocaleDateString("id-ID", {
                      year: "numeric",
                      month: "long",
                      day: "numeric",
                    })}
                  </span>
                  {activePost.author && (
                    <span className="inline-flex items-center gap-1.5">
                      <User className="w-4 h-4 text-slate-400" /> {activePost.author}
                    </span>
                  )}
                  {activePost.readingTime && (
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-slate-400" /> {activePost.readingTime} menit baca
                    </span>
                  )}
                </div>
                <h1 className="text-2xl sm:text-4xl font-extrabold text-slate-900 leading-tight tracking-tight">
                  {activePost.title}
                </h1>
              </div>

              <div className="prose prose-slate lg:prose-lg max-w-none prose-headings:text-slate-900 prose-a:text-[#2563EB] prose-strong:text-slate-900">
                <SafeMarkdown theme="light">{activePost.content}</SafeMarkdown>
              </div>
            </article>

            {tocHeadings.length > 0 && (
              <aside className="lg:col-span-4 hidden lg:block">
                <div className="sticky top-24 bg-white border border-slate-200/90 rounded-2xl p-5 space-y-3 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#2563EB] border-b border-slate-100 pb-2.5">
                    <BookOpen className="w-4 h-4" />
                    Daftar Isi Artikel
                  </div>
                  <nav className="space-y-1.5 text-xs">
                    {tocHeadings.map((h, i) => (
                      <a
                        key={`${h.id}-${i}`}
                        href={`#${h.id}`}
                        className={`block text-slate-600 hover:text-[#2563EB] transition-colors py-1 ${
                          h.level === 3 ? "pl-3 text-[11px]" : "font-semibold"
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
