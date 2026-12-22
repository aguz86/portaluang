import React, { useEffect, useState } from "react";
import { useGlobalSettings } from "../hooks/useGlobalSettings";
import { LandingLayout } from "../components/LandingLayout";
import { SocialIcons } from "../components/SocialIcons";
import { useSiteSettings } from "../hooks/useSiteSettings";
import { Mail, MapPin, MessageSquare, CheckCircle2, Send, AlertCircle, Copy, Check, Loader2, Ticket, Lock, RefreshCw, Search } from "lucide-react";
import { useLanguage } from "../i18n";
import { canonicalEmailKey, getCurrentAuthIdentity } from "../utils/auth";

type SubjectOption = { label: string; labelEn: string };
type TicketStatusInfo = {
  ticketNumber: string;
  status: "pending" | "approved" | "done" | "rejected";
  subject: string;
  subjectEn?: string;
  createdAt: string;
  updatedAt: string;
  history: { status: string; at: string }[];
  replies?: { message: string; at: string }[];
};
const STATUS_TEXT: Record<string, { id: string; en: string; badge: string }> = {
  pending: { id: "Pending (Menunggu)", en: "Pending", badge: "bg-amber-100 border-amber-300 text-amber-800" },
  approved: { id: "Approve (Disetujui)", en: "Approved", badge: "bg-emerald-100 border-emerald-300 text-emerald-800" },
  done: { id: "Selesai", en: "Done", badge: "bg-sky-100 border-sky-300 text-sky-800" },
  rejected: { id: "Ditolak", en: "Rejected", badge: "bg-rose-100 border-rose-300 text-rose-800" },
};

// Reservasi nomor tiket per akun di tab yang sama: token reservasi akun A
// tidak boleh dipakai mengirim tiket akun B sesudah ganti akun. Tamu
// memakai scope anon sendiri; reservasi global lama tidak diklaim.
const contactReservationKey = () => {
  const { key } = getCurrentAuthIdentity();
  return `pu_contact_reservation:${key || 'anon'}`;
};

export default function Contact() {
  const { settings } = useGlobalSettings();
  const site = useSiteSettings();
  const { lang } = useLanguage();
  const en = lang === "en";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [subject, setSubject] = useState("");
  const [customSubject, setCustomSubject] = useState("");
  const [subjects, setSubjects] = useState<SubjectOption[]>([]);
  const [otherSubject, setOtherSubject] = useState("Lainnya");
  const [otherSubjectEn, setOtherSubjectEn] = useState("Other");
  const [reservation, setReservation] = useState<{ reservationId: string; ticketNumber: string; token: string; expiresAt: string } | null>(null);
  const [reserving, setReserving] = useState(false);
  const [reserveError, setReserveError] = useState("");
  const [message, setMessage] = useState("");
  const [website, setWebsite] = useState(""); // honeypot anti bot, tidak ditampilkan
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [ticketNumber, setTicketNumber] = useState("");
  const [userEmailNotice, setUserEmailNotice] = useState<"sent" | "skipped" | "failed" | "">("");
  const [copied, setCopied] = useState(false);
  const [checkTicket, setCheckTicket] = useState("");
  const [checkEmail, setCheckEmail] = useState("");
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState("");
  const [statusInfo, setStatusInfo] = useState<TicketStatusInfo | null>(null);
  const submitted = Boolean(ticketNumber);

  // Pengguna yang sudah masuk tidak perlu mengetik ulang nama dan email.
  useEffect(() => {
    try {
      // Prefill hanya akun yang sedang masuk; profil basi akun A sesudah
      // logout/ganti akun tidak boleh mengisi nama/email tiket B.
      const identity = getCurrentAuthIdentity();
      if (!identity.key) return;
      const profile = JSON.parse(localStorage.getItem("auraledger_user_profile") || "{}");
      if (profile.name && canonicalEmailKey(profile.email) === identity.key) {
        setName((prev) => prev || String(profile.name));
      }
      setEmail((prev) => prev || identity.email);
    } catch { /* profil lokal tidak terbaca, form tetap kosong */ }
  }, []);

  // Nomor tiket diterbitkan otomatis & terkunci sejak halaman kontak dibuka.
  const reserveTicketNumber = async (forceNew = false) => {
    if (!forceNew) {
      try {
        const saved = JSON.parse(sessionStorage.getItem(contactReservationKey()) || "null");
        if (saved?.ticketNumber && saved?.token && saved.expiresAt > new Date().toISOString()) {
          setReservation(saved);
          return saved;
        }
      } catch { /* reservasi lama tidak terbaca, terbitkan baru */ }
    }
    setReserving(true);
    setReserveError("");
    try {
      const res = await fetch("/api/contact/tickets/reserve", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || !data.reservation?.ticketNumber) {
        throw new Error(data.error || "Nomor tiket gagal diterbitkan.");
      }
      setReservation(data.reservation);
      try { sessionStorage.setItem(contactReservationKey(), JSON.stringify(data.reservation)); } catch { /* abaikan */ }
      return data.reservation;
    } catch (err: any) {
      setReserveError(err.message || "Nomor tiket gagal diterbitkan. Coba lagi.");
      return null;
    } finally {
      setReserving(false);
    }
  };

  useEffect(() => {
    reserveTicketNumber();
    fetch("/api/contact/subjects", { cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data.subjects) && data.subjects.length) {
          const options: SubjectOption[] = data.subjects.map((item: any) =>
            typeof item === "string"
              ? { label: item, labelEn: item }
              : { label: String(item?.label || ""), labelEn: String(item?.labelEn || item?.label || "") },
          ).filter((item: SubjectOption) => item.label);
          setSubjects(options);
          setSubject((prev) => prev || options[0]?.label || "");
        }
        if (data.otherSubject) setOtherSubject(String(data.otherSubject));
        if (data.otherSubjectEn) setOtherSubjectEn(String(data.otherSubjectEn));
      })
      .catch(() => { /* daftar subjek gagal dimuat, form tetap bisa Lainnya */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    const cleanName = name.trim();
    const cleanEmail = email.trim();
    const cleanSubject = subject.trim();
    const cleanCustomSubject = customSubject.trim();
    const cleanMessage = message.trim();

    if (cleanName.length < 2) {
      setError("Masukkan nama lengkap minimal 2 karakter.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError("Format alamat email tidak valid.");
      return;
    }
    if (!cleanSubject) {
      setError("Pilih subjek dari daftar yang tersedia.");
      return;
    }
    if (cleanSubject === otherSubject && cleanCustomSubject.length < 3) {
      setError("Isi subjek lainnya minimal 3 karakter.");
      return;
    }
    if (!reservation?.ticketNumber) {
      setError("Nomor tiket belum terbit. Tunggu sebentar atau tekan Terbitkan Nomor Tiket.");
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
          customSubject: cleanSubject === otherSubject ? cleanCustomSubject : "",
          reservationId: reservation.reservationId,
          reservationToken: reservation.token,
          message: cleanMessage,
          language: lang,
          website,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || !data.ticket?.ticketNumber) {
        if (data.code === "TICKET_RESERVATION_EXPIRED" || data.code === "TICKET_RESERVATION_INVALID") {
          try { sessionStorage.removeItem(contactReservationKey()); } catch { /* abaikan */ }
          const fresh = await reserveTicketNumber(true);
          throw new Error(
            fresh
              ? `Nomor tiket lama kedaluwarsa. Nomor baru kamu ${fresh.ticketNumber}, tekan Kirim Pesan lagi.`
              : (data.error || "Nomor tiket kedaluwarsa. Muat ulang halaman kontak."),
          );
        }
        throw new Error(data.error || "Gagal mengirim pesan. Coba lagi sebentar lagi.");
      }
      setTicketNumber(data.ticket.ticketNumber);
      setUserEmailNotice(["sent", "skipped", "failed"].includes(data.notifications?.userEmail) ? data.notifications.userEmail : "");
      setCheckTicket(data.ticket.ticketNumber);
      setCheckEmail(cleanEmail);
      try { sessionStorage.removeItem(contactReservationKey()); } catch { /* abaikan */ }
      setReservation(null);
      setCustomSubject("");
      setMessage("");
      setCopied(false);
    } catch (err: any) {
      setError(err.message || "Gagal mengirim pesan. Coba lagi sebentar lagi.");
    } finally {
      setSending(false);
    }
  };

  const checkStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    setCheckError("");
    setStatusInfo(null);
    const number = checkTicket.trim().toUpperCase();
    const mail = checkEmail.trim();
    if (!/^PU-\d{6}$/.test(number)) {
      setCheckError(en ? "Enter a ticket number in PU-000001 format." : "Masukkan nomor tiket format PU-000001.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) {
      setCheckError(en ? "Enter the email used when sending the message." : "Masukkan email yang dipakai saat mengirim pesan.");
      return;
    }
    setChecking(true);
    try {
      const res = await fetch("/api/contact/tickets/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticketNumber: number, email: mail }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || !data.ticket) {
        throw new Error(
          en
            ? "Ticket not found. Check the ticket number and sender email."
            : (data.error || "Tiket tidak ditemukan. Periksa nomor tiket dan email pengirimnya."),
        );
      }
      setStatusInfo(data.ticket);
    } catch (err: any) {
      setCheckError(err.message || (en ? "Could not check ticket status. Try again soon." : "Gagal cek status tiket. Coba lagi sebentar lagi."));
    } finally {
      setChecking(false);
    }
  };

  const formatTicketTime = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
      ? iso
      : d.toLocaleString(en ? "en-GB" : "id-ID", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short" }) + " WIB";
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
              {en ? "Customer Support" : "Dukungan Pelanggan"}
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight mb-3">
              {en ? "Contact Us" : "Hubungi Kami"}
            </h1>
            <p className="text-base font-semibold text-[#2563EB]">{site.tagline}</p>
            <p className="text-slate-600 text-base leading-relaxed">
              {en ? `Questions, technical issues, or product suggestions for ${settings.appName}? Our team is ready to help.` : `Punya pertanyaan, kendala teknis, atau saran pengembangan untuk ${settings.appName}? Tim kami siap membantu kamu.`}
            </p>
          </div>

          <div className="space-y-4">
            <div className="bg-white border border-slate-200/90 rounded-2xl p-4 flex items-center gap-3.5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
              <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-[#2563EB] shrink-0">
                <Mail className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">{en ? "Email Support" : "Email Bantuan"}</div>
                <a href={`mailto:${site.contactEmail}`} className="text-sm font-bold text-slate-900 hover:text-[#2563EB]">{site.contactEmail}</a>
              </div>
            </div>

            <div className="bg-white border border-slate-200/90 rounded-2xl p-4 flex items-center gap-3.5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
              <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-[#2563EB] shrink-0">
                <MessageSquare className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">{en ? "Official Channel" : "Kanal Resmi"}</div>
                <div className="text-sm font-bold text-slate-900">@{settings.appName.replace(/\s+/g, "")}</div>
              </div>
            </div>

            <div className="bg-white border border-slate-200/90 rounded-2xl p-4 flex items-center gap-3.5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
              <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-[#2563EB] shrink-0">
                <MapPin className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">{en ? "Address" : "Alamat"}</div>
                <div className="text-sm font-bold text-slate-900">{site.address}</div>
              </div>
            </div>

            {site.socials.length > 0 && (
              <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
                <div className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-3">{en ? "Social Media" : "Media Sosial"}</div>
                <SocialIcons socials={site.socials} />
              </div>
            )}

            <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
              <div className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1 inline-flex items-center gap-1.5">
                <Search className="w-4 h-4 text-[#2563EB]" /> {en ? "Check Ticket Status" : "Cek Status Tiket"}
              </div>
              <p className="text-xs text-slate-500 leading-relaxed mb-3">
                {en
                  ? "Enter your ticket number and sender email to see the latest status and our team's reply."
                  : "Masukkan nomor tiket dan email pengirim untuk melihat status terbaru dan balasan tim kami."}
              </p>
              <form className="space-y-2" onSubmit={checkStatus}>
                <input
                  type="text"
                  value={checkTicket}
                  onChange={(e) => setCheckTicket(e.target.value.toUpperCase())}
                  placeholder="PU-000001"
                  aria-label={en ? "Ticket number" : "Nomor tiket"}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-sm font-mono font-bold outline-none transition-all"
                />
                <input
                  type="email"
                  value={checkEmail}
                  onChange={(e) => setCheckEmail(e.target.value)}
                  placeholder={en ? "Sender email" : "Email pengirim"}
                  aria-label={en ? "Sender email" : "Email pengirim"}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-sm outline-none transition-all"
                />
                <button
                  type="submit"
                  disabled={checking}
                  className="w-full min-h-[44px] py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white font-bold rounded-xl transition-colors flex items-center justify-center gap-2 text-sm"
                >
                  {checking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                  <span>{checking ? (en ? "Checking…" : "Mengecek…") : (en ? "Check Status" : "Cek Status")}</span>
                </button>
              </form>
              {checkError && (
                <div role="alert" className="mt-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{checkError}</span>
                </div>
              )}
              {statusInfo && (
                <div className="mt-3 rounded-xl border border-blue-200 bg-blue-50 px-3 py-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-extrabold text-slate-900">{statusInfo.ticketNumber}</span>
                    <span className={`inline-flex items-center rounded-full border text-xs font-bold px-3 py-1 ${STATUS_TEXT[statusInfo.status]?.badge || STATUS_TEXT.pending.badge}`}>
                      {en ? "Status" : "Status"}: {en ? STATUS_TEXT[statusInfo.status]?.en : STATUS_TEXT[statusInfo.status]?.id}
                    </span>
                  </div>
                  <div className="text-sm font-bold text-slate-900 break-words">
                    {en ? (statusInfo.subjectEn || statusInfo.subject) : statusInfo.subject}
                  </div>
                  <div className="text-xs text-slate-600 leading-relaxed">
                    {en ? "Created" : "Dibuat"}: {formatTicketTime(statusInfo.createdAt)} · {en ? "Last updated" : "Terakhir diubah"}: {formatTicketTime(statusInfo.updatedAt)}
                  </div>
                  {Array.isArray(statusInfo.history) && statusInfo.history.length > 0 && (
                    <div className="text-xs text-slate-600 leading-relaxed">
                      {en ? "Status history" : "Riwayat status"}:{" "}
                      {statusInfo.history.map((h) => `${en ? (STATUS_TEXT[h.status]?.en || h.status) : (STATUS_TEXT[h.status]?.id || h.status)} (${formatTicketTime(h.at)})`).join(" → ")}
                    </div>
                  )}
                  {Array.isArray(statusInfo.replies) && statusInfo.replies.length > 0 ? (
                    <div className="space-y-2 pt-1">
                      <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        {en ? "Reply from our team" : "Balasan tim kami"} ({statusInfo.replies.length})
                      </div>
                      {statusInfo.replies.map((r, i) => (
                        <div key={i} className="rounded-xl border border-emerald-200 bg-white px-3 py-2.5">
                          <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap break-words">{r.message}</p>
                          <div className="text-xs text-slate-500 mt-1">{formatTicketTime(r.at)}</div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs text-slate-600 leading-relaxed">
                      {en
                        ? "No reply from our team yet. We will email you when there is an update."
                        : "Belum ada balasan dari tim kami. Kami akan mengabari lewat email bila ada pembaruan."}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200/90 shadow-[0_6px_24px_rgba(15,23,42,0.05)]">
          {submitted ? (
            <div className="text-center py-6 space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <h2 className="text-xl font-extrabold text-slate-900">{en ? "Message Sent" : "Pesan Terkirim"}</h2>
              <div className="max-w-sm mx-auto rounded-2xl border border-blue-200 bg-blue-50 px-4 py-4 space-y-2">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500 inline-flex items-center gap-1.5">
                  <Ticket className="w-4 h-4 text-[#2563EB]" /> {en ? "Your Ticket Number" : "Nomor Tiket Kamu"}
                </div>
                <div className="flex items-center justify-center gap-2">
                  <span className="font-mono text-2xl font-extrabold tracking-wide text-slate-900">{ticketNumber}</span>
                  <button
                    type="button"
                    onClick={copyTicket}
                    aria-label={en ? "Copy ticket number" : "Salin nomor tiket"}
                    className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-xl bg-white border border-blue-200 text-[#2563EB] hover:bg-blue-100 transition-colors"
                  >
                    {copied ? <Check className="w-5 h-5 text-emerald-600" /> : <Copy className="w-5 h-5" />}
                  </button>
                </div>
                <span className="inline-flex items-center rounded-full bg-amber-100 border border-amber-300 text-amber-800 text-xs font-bold px-3 py-1">
                  {en ? "Status: Pending" : "Status: Pending (Menunggu)"}
                </span>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {en ? "Keep this ticket number and mention it when contacting us again so we can find your message quickly." : "Simpan nomor tiket ini. Sebutkan nomornya saat menghubungi kami lagi agar pesanmu cepat ditemukan."}
                </p>
              </div>
              <p className="text-sm text-slate-600 max-w-sm mx-auto leading-relaxed">
                {en ? `Thank you for contacting ${settings.appName}. Our support team will review your message and reply by email as soon as possible.` : `Terima kasih telah menghubungi ${settings.appName}. Tim bantuan kami akan meninjau pesanmu dan membalasnya melalui email sesegera mungkin.`}
              </p>
              {userEmailNotice === "sent" && (
                <p className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 max-w-sm mx-auto">
                  {en ? "A confirmation email with your ticket number has been sent to your email." : "Email konfirmasi berisi nomor tiket sudah dikirim ke email kamu."}
                </p>
              )}
              {(userEmailNotice === "skipped" || userEmailNotice === "failed") && (
                <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 max-w-sm mx-auto">
                  {en ? "The confirmation email could not be sent yet. Keep your ticket number above to check the status on this page." : "Email konfirmasi belum bisa dikirim. Simpan nomor tiket di atas untuk cek status di halaman ini."}
                </p>
              )}
              <button
                type="button"
                onClick={() => { setTicketNumber(""); setUserEmailNotice(""); reserveTicketNumber(true); }}
                className="inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs transition-colors"
              >
                {en ? "Send Another Message" : "Kirim Pesan Lainnya"}
              </button>
            </div>
          ) : (
            <form className="space-y-4" onSubmit={handleSubmit}>
              <h2 className="text-lg font-extrabold text-slate-900 mb-1">{en ? "Send a Message" : "Kirim Pesan Langsung"}</h2>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  {en ? "Ticket Number (automatic & locked)" : "Nomor Tiket (otomatis & terkunci)"}
                </label>
                <div className="relative">
                  <Ticket className="w-5 h-5 text-[#2563EB] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    readOnly
                    aria-readonly="true"
                    value={reserving ? (en ? "Issuing ticket number…" : "Menerbitkan nomor tiket…") : reservation?.ticketNumber || (en ? "Not issued yet" : "Belum terbit")}
                    className="w-full min-h-[48px] bg-blue-50 border border-blue-200 rounded-xl pl-11 pr-11 py-2.5 text-slate-900 font-mono text-base font-extrabold tracking-wide outline-none cursor-not-allowed select-all"
                  />
                  <Lock className="w-4 h-4 text-slate-500 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
                <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                  {en ? "This number is created automatically when you open the contact page and cannot be changed. The same number is used when your message is sent." : "Nomor ini dibuat otomatis saat kamu membuka halaman kontak dan tidak bisa diubah. Nomor yang sama dipakai saat pesan terkirim."}
                </p>
                {reserveError && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-rose-700">{reserveError}</span>
                    <button
                      type="button"
                      onClick={() => reserveTicketNumber(true)}
                      className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> {en ? "Issue Ticket Number" : "Terbitkan Nomor Tiket"}
                    </button>
                  </div>
                )}
              </div>

              {error && (
                <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  {en ? "Name" : "Nama"}
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={en ? "Your full name" : "Nama lengkap kamu"}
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
                  placeholder={en ? "name@gmail.com" : "nama@gmail.com"}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-sm outline-none transition-all"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  {en ? "Subject" : "Subjek"}
                </label>
                <select
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-sm outline-none transition-all"
                >
                  {subjects.length === 0 && <option value="">{en ? otherSubjectEn : otherSubject}</option>}
                  {subjects.map((item) => (
                    <option key={item.label} value={item.label}>{en ? item.labelEn : item.label}</option>
                  ))}
                  {subjects.length > 0 && <option value={otherSubject}>{en ? otherSubjectEn : otherSubject}</option>}
                </select>
                {subject === otherSubject && (
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={customSubject}
                    onChange={(e) => setCustomSubject(e.target.value)}
                    placeholder={en ? "Write your subject…" : "Tulis subjek lainnya…"}
                    aria-label={en ? "Other subject" : "Subjek lainnya"}
                    className="mt-2 w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-sm outline-none transition-all"
                  />
                )}
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  {en ? "Message" : "Pesan"}
                </label>
                <textarea
                  rows={4}
                  required
                  maxLength={2000}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder={en ? "Write your question or feedback here..." : "Tuliskan pertanyaan atau masukan kamu di sini..."}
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
                disabled={sending || reserving || !reservation?.ticketNumber}
                className="w-full min-h-[46px] py-3 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white font-bold rounded-xl transition-colors flex items-center justify-center gap-2 text-sm shadow-sm shadow-blue-600/20"
              >
                {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                <span>{sending ? (en ? "Sending…" : "Mengirim…") : (en ? "Send Message" : "Kirim Pesan")}</span>
              </button>
              <p className="text-xs text-slate-500 text-center leading-relaxed">
                {en ? "The locked ticket number above is proof of your message once sent." : "Nomor tiket terkunci di atas menjadi bukti pesanmu saat terkirim."}
              </p>
            </form>
          )}
        </div>
      </div>
    </LandingLayout>
  );
}
