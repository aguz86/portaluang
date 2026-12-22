import React, { useEffect, useState } from "react";
import { useGlobalSettings } from "../hooks/useGlobalSettings";
import { LandingLayout } from "../components/LandingLayout";
import { SocialIcons } from "../components/SocialIcons";
import { useSiteSettings } from "../hooks/useSiteSettings";
import { Mail, MapPin, MessageSquare, CheckCircle2, Send, AlertCircle, Copy, Check, Loader2, Ticket } from "lucide-react";

export default function Contact() {
  const { settings } = useGlobalSettings();
  const site = useSiteSettings();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [website, setWebsite] = useState(""); // honeypot anti bot, tidak ditampilkan
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [ticketNumber, setTicketNumber] = useState("");
  const [copied, setCopied] = useState(false);
  const submitted = Boolean(ticketNumber);

  // Pengguna yang sudah masuk tidak perlu mengetik ulang nama dan email.
  useEffect(() => {
    try {
      const profile = JSON.parse(localStorage.getItem("auraledger_user_profile") || "{}");
      if (profile.name) setName((prev) => prev || String(profile.name));
      if (profile.email) setEmail((prev) => prev || String(profile.email));
    } catch { /* profil lokal tidak terbaca, form tetap kosong */ }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    const cleanName = name.trim();
    const cleanEmail = email.trim();
    const cleanSubject = subject.trim();
    const cleanMessage = message.trim();

    if (cleanName.length < 2) {
      setError("Masukkan nama lengkap minimal 2 karakter.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError("Format alamat email tidak valid.");
      return;
    }
    if (cleanSubject.length < 3) {
      setError("Subjek minimal 3 karakter, contoh: Kendala pembayaran.");
      return;
    }
    if (cleanMessage.length < 10) {
      setError("Pesan minimal 10 karakter agar tim kami dapat memahami kebutuhan kamu.");
      return;
    }

    setSending(true);
    try {
      const res = await fetch("/api/contact/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: cleanName,
          email: cleanEmail,
          subject: cleanSubject,
          message: cleanMessage,
          website,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || !data.ticket?.ticketNumber) {
        throw new Error(data.error || "Gagal mengirim pesan. Coba lagi sebentar lagi.");
      }
      setTicketNumber(data.ticket.ticketNumber);
      setSubject("");
      setMessage("");
      setCopied(false);
    } catch (err: any) {
      setError(err.message || "Gagal mengirim pesan. Coba lagi sebentar lagi.");
    } finally {
      setSending(false);
    }
  };

  const copyTicket = async () => {
    try {
      await navigator.clipboard.writeText(ticketNumber);
      setCopied(true);
    } catch { /* clipboard ditolak browser, nomor tetap terlihat */ }
  };

  return (
    <LandingLayout>
      <div className="py-12 sm:py-16 max-w-5xl mx-auto px-4 w-full grid md:grid-cols-2 gap-8 sm:gap-12 items-start">
        <div className="space-y-6">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB] mb-2">
              Dukungan Pelanggan
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight mb-3">
              Hubungi Kami
            </h1>
            <p className="text-base font-semibold text-[#2563EB]">{site.tagline}</p>
            <p className="text-slate-600 text-base leading-relaxed">
              Punya pertanyaan, kendala teknis, atau saran pengembangan untuk {settings.appName}? Tim kami siap membantu kamu.
            </p>
          </div>

          <div className="space-y-4">
            <div className="bg-white border border-slate-200/90 rounded-2xl p-4 flex items-center gap-3.5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
              <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-[#2563EB] shrink-0">
                <Mail className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">Email Support</div>
                <a href={`mailto:${site.contactEmail}`} className="text-sm font-bold text-slate-900 hover:text-[#2563EB]">{site.contactEmail}</a>
              </div>
            </div>

            <div className="bg-white border border-slate-200/90 rounded-2xl p-4 flex items-center gap-3.5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
              <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-[#2563EB] shrink-0">
                <MessageSquare className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">Kanal Resmi</div>
                <div className="text-sm font-bold text-slate-900">@{settings.appName.replace(/\s+/g, "")}</div>
              </div>
            </div>

            <div className="bg-white border border-slate-200/90 rounded-2xl p-4 flex items-center gap-3.5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
              <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-[#2563EB] shrink-0">
                <MapPin className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">Alamat</div>
                <div className="text-sm font-bold text-slate-900">{site.address}</div>
              </div>
            </div>

            {site.socials.length > 0 && (
              <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
                <div className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-3">Media Sosial</div>
                <SocialIcons socials={site.socials} />
              </div>
            )}
          </div>
        </div>

        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200/90 shadow-[0_6px_24px_rgba(15,23,42,0.05)]">
          {submitted ? (
            <div className="text-center py-6 space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <h2 className="text-xl font-extrabold text-slate-900">Pesan Terkirim</h2>
              <div className="max-w-sm mx-auto rounded-2xl border border-blue-200 bg-blue-50 px-4 py-4 space-y-2">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500 inline-flex items-center gap-1.5">
                  <Ticket className="w-4 h-4 text-[#2563EB]" /> Nomor Tiket Kamu
                </div>
                <div className="flex items-center justify-center gap-2">
                  <span className="font-mono text-2xl font-extrabold tracking-wide text-slate-900">{ticketNumber}</span>
                  <button
                    type="button"
                    onClick={copyTicket}
                    aria-label="Salin nomor tiket"
                    className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-xl bg-white border border-blue-200 text-[#2563EB] hover:bg-blue-100 transition-colors"
                  >
                    {copied ? <Check className="w-5 h-5 text-emerald-600" /> : <Copy className="w-5 h-5" />}
                  </button>
                </div>
                <span className="inline-flex items-center rounded-full bg-amber-100 border border-amber-300 text-amber-800 text-xs font-bold px-3 py-1">
                  Status: Pending (Menunggu)
                </span>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Simpan nomor tiket ini. Sebutkan nomornya saat menghubungi kami lagi agar pesanmu cepat ditemukan.
                </p>
              </div>
              <p className="text-sm text-slate-600 max-w-sm mx-auto leading-relaxed">
                Terima kasih telah menghubungi {settings.appName}. Tim bantuan kami akan meninjau pesanmu dan membalasnya melalui email sesegera mungkin.
              </p>
              <button
                type="button"
                onClick={() => setTicketNumber("")}
                className="inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs transition-colors"
              >
                Kirim Pesan Lainnya
              </button>
            </div>
          ) : (
            <form className="space-y-4" onSubmit={handleSubmit}>
              <h2 className="text-lg font-extrabold text-slate-900 mb-1">Kirim Pesan Langsung</h2>

              {error && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  Nama
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Nama lengkap kamu"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-sm outline-none transition-all"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@gmail.com"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-sm outline-none transition-all"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  Subjek
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Contoh: Kendala pembayaran"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-sm outline-none transition-all"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  Pesan
                </label>
                <textarea
                  rows={4}
                  required
                  maxLength={2000}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Tuliskan pertanyaan atau masukan kamu di sini..."
                  className="w-full bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-3 text-slate-900 text-sm outline-none transition-all"
                />
              </div>

              {/* Honeypot anti bot: manusia tidak melihat dan tidak mengisi ini. */}
              <input
                type="text"
                name="website"
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                className="hidden"
              />

              <button
                type="submit"
                disabled={sending}
                className="w-full min-h-[46px] py-3 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white font-bold rounded-xl transition-colors flex items-center justify-center gap-2 text-sm shadow-sm shadow-blue-600/20"
              >
                {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                <span>{sending ? "Mengirim…" : "Kirim Pesan"}</span>
              </button>
              <p className="text-xs text-slate-500 text-center leading-relaxed">
                Setelah terkirim, kamu langsung mendapat nomor tiket otomatis sebagai bukti pesan diterima.
              </p>
            </form>
          )}
        </div>
      </div>
    </LandingLayout>
  );
}
