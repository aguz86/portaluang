import React, { useState, useEffect } from "react";
import { useGlobalSettings } from "../hooks/useGlobalSettings";
import { LandingLayout } from "../components/LandingLayout";
import { SafeMarkdown } from "../components/SafeMarkdown";
import { Loader2, Calendar } from "lucide-react";
import { safeParseJson } from "../utils/safeFetch";
import { useLanguage } from "../i18n";

export default function About() {
  const { lang } = useLanguage();
  const { settings } = useGlobalSettings();
  const defaultContent = `<p><strong>${settings.appName}</strong> lahir dari sebuah kebutuhan sederhana: alat manajemen keuangan pribadi yang benar-benar memahami cara kerja anggaran bulanan yang terencana, tanpa disesaki fitur yang tidak relevan.</p><p>Misi kami adalah membantu masyarakat mencapai kebebasan finansial melalui pemahaman pencatatan yang disiplin dan cerdas. Dengan bantuan Kecerdasan Buatan (AI), kami ingin ${settings.appName} bukan hanya sekadar pencatat, tapi juga asisten cerdas yang menganalisis pola keuangan kamu.</p><h3>Tim Kami</h3><p>Kami adalah tim kecil yang terdiri dari pengembang dan penggemar keuangan pribadi yang berbasis di Indonesia.</p>`;
  const [content, setContent] = useState<string>("");
  const [title, setTitle] = useState<string>("");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/content/about")
      .then((res) => safeParseJson(res))
      .then((data) => {
        if (data.success && data.data) {
          if (data.data.content) setContent(data.data.content);
          if (data.data.title) setTitle(data.data.title);
          if (data.data.updatedAt) setUpdatedAt(data.data.updatedAt);
        }
        setLoading(false);
      })
      .catch(() => {
        setLoading(false);
      });
  }, []);

  const displayTitle = title || (lang === 'en' ? `About ${settings.appName}` : `Tentang ${settings.appName}`);
  const displayContent = content || defaultContent;

  return (
    <LandingLayout>
      <div className="py-12 sm:py-16 max-w-4xl mx-auto px-4 w-full">
        {loading ? (
          <div className="flex justify-center items-center h-64" role="status" aria-label={lang === 'en' ? 'Loading' : 'Memuat'}>
            <Loader2 className="w-8 h-8 text-[#2563EB] animate-spin" />
          </div>
        ) : (
          <article className="bg-white border border-slate-200/90 rounded-3xl p-6 sm:p-10 shadow-[0_2px_12px_rgba(15,23,42,0.04)]">
            <div className="mb-8 pb-6 border-b border-slate-100">
              <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-2">
                {lang === 'en' ? 'Platform Profile' : 'Profil Platform'}
              </div>
              <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight mb-3">
                {displayTitle}
              </h1>
              {updatedAt && (
                <div className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                  <Calendar className="w-3.5 h-3.5 text-[#2563EB]" />
                  <span>
                    {lang === 'en' ? 'Updated on' : 'Diperbarui pada'}{" "}
                    {new Date(updatedAt).toLocaleDateString(lang === 'en' ? "en-GB" : "id-ID", { timeZone: "Asia/Jakarta",
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    })}
                  </span>
                </div>
              )}
            </div>
            <div className="prose prose-slate lg:prose-lg max-w-none prose-headings:text-slate-900 prose-a:text-[#2563EB] prose-strong:text-slate-900">
              <SafeMarkdown theme="light">{displayContent}</SafeMarkdown>
            </div>
          </article>
        )}
      </div>
    </LandingLayout>
  );
}
