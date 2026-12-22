import React, { useEffect, useRef, useState } from "react";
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

// --- Helper guard payload/tempelan (selaras server contactTickets v49) ---
const foldDigits = (v: string) => v.normalize("NFKC").replace(/[\u0660-\u0669\u06f0-\u06f9\u0966-\u096f\u09e6-\u09ef\u0e50-\u0e59]/g, (c) => String("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹०१२३४५६७८९০১২৩৪৫৬৭৮৯๐๑๒๓๔๕๖๗๘๙".indexOf(c) % 10));
const cleanText = (v: unknown, cap: number): string =>
  typeof v === "string" ? [...v.normalize("NFKC").replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")].slice(0, cap).join("").trim() : "";
// Email tempelan header/mailto/kurung/fullwidth/titik akar -> alamat polos; dua alamat & titik akar ganda tetap tidak valid.
export const cleanEmailInput = (raw: string): string => {
  let v = foldDigits(String(raw || "")).replace(/[\u200b-\u200f\ufeff]/g, "").trim();
  const header = v.match(/<([^<>]+)>\s*[.,;:!?)]*$/);
  if (header) v = header[1].trim();
  v = v.replace(/^mailto:/i, "").split("?")[0];
  try { v = decodeURIComponent(v); } catch { /* biarkan */ }
  if (/@[^\s@]*\.\.(\s|$|[)\]}"'”’»›.,;:!?])/.test(v)) return ""; // titik akar ganda tetap tidak valid
  v = v.replace(/^[\s([{"'“‘«‹]+/, "").replace(/[\s)\]}"'”’»›.,;:!?]+$/, "").trim().toLowerCase();
  if ((v.match(/@/g) || []).length !== 1) return "";
  const [local, domainRaw] = v.split("@");
  const domain = domainRaw.replace(/\.$/, "");
  if (!local || local.startsWith(".") || local.endsWith(".") || local.includes("..")) return "";
  if (!/^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+$/.test(local)) return "";
  if (!/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(domain)) return "";
  if (!/\.[a-z]{2,}$/.test(domain) && !/\.xn--[a-z0-9-]+$/.test(domain)) return "";
  return `${local}@${domain}`;
};
// Nomor tiket tempelan pu 000001/PU000001/PU-1/fullwidth -> PU-000001 (maks 9 digit, selaras server).
export const cleanTicketInput = (raw: string): string => {
  const v = foldDigits(String(raw || "")).replace(/[\u200b-\u200f\ufeff]/g, "").trim().toUpperCase();
  const m = v.match(/^PU[\s\-_]*(\d{1,9})$/);
  return m ? `PU-${m[1].padStart(6, "0")}` : "";
};
const serverError = (data: any, fallback: string) => cleanText(data?.error, 300) || fallback;
const fetchTimeout = async (url: string, init: RequestInit = {}, ms = 15000) => {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try { return await fetch(url, { ...init, signal: ctrl.signal }); } finally { clearTimeout(t); }
};
const strictDateMs = (v: unknown): number => {
  if (typeof v === "number" && Number.isFinite(v)) return v < 1e11 ? v * 1000 : v;
  if (typeof v !== "string") return NaN;
  const t = foldDigits(v).trim();
  if (/^\d{10}(\.\d+)?$/.test(t) || /^\d{13}$/.test(t)) { const n = Number(t); return n < 1e11 ? n * 1000 : n; }
  const m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) { const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return NaN; }
  const ms = Date.parse(t);
  return Number.isNaN(ms) ? NaN : ms;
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
  const busyRef = useRef({ reserve: false, send: false, check: false });
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Pengguna yang sudah masuk tidak perlu mengetik ulang nama dan email.
  useEffect(() => {
    try {
      // Prefill hanya akun yang sedang masuk; profil basi akun A sesudah
      // logout/ganti akun tidak boleh mengisi nama/email tiket B.
      const identity = getCurrentAuthIdentity();
      if (!identity.key) return;
      const profile = JSON.parse(localStorage.getItem("auraledger_user_profile") || "{}");
      const pName = cleanText(profile?.name, 100);
      if (pName && canonicalEmailKey(profile.email) === identity.key) {
        setName((prev) => prev || pName);
      }
      setEmail((prev) => prev || identity.email);
    } catch { /* profil lokal tidak terbaca, form tetap kosong */ }
  }, []);

  // Nomor tiket diterbitkan otomatis & terkunci sejak halaman kontak dibuka.
  const reserveTicketNumber = async (forceNew = false) => {
    if (busyRef.current.reserve) return reservation;
    if (!forceNew) {
      try {
        const saved = JSON.parse(sessionStorage.getItem(contactReservationKey()) || "null");
        const num = typeof saved?.ticketNumber === "string" ? cleanTicketInput(saved.ticketNumber) : "";
        if (num && typeof saved?.reservationId === "string" && saved.reservationId && typeof saved?.token === "string" && saved.token && strictDateMs(saved.expiresAt) > Date.now()) {
          const clean = { reservationId: saved.reservationId, ticketNumber: num, token: saved.token, expiresAt: String(saved.expiresAt) };
          setReservation(clean);
          return clean;
        }
      } catch { /* reservasi lama tidak terbaca, terbitkan baru */ }
    }
    busyRef.current.reserve = true;
    setReserving(true);
    setReserveError("");
    try {
      const res = await fetchTimeout("/api/contact/tickets/reserve", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      const num = typeof data?.reservation?.ticketNumber === "string" ? cleanTicketInput(data.reservation.ticketNumber) : "";
      if (!res.ok || data?.success !== true || !num || typeof data.reservation?.token !== "string" || !data.reservation.token) {
        throw new Error(serverError(data, en ? "Could not issue a ticket number." : "Nomor tiket gagal diterbitkan."));
      }
      const clean = { reservationId: String(data.reservation.reservationId || ""), ticketNumber: num, token: data.reservation.token, expiresAt: String(data.reservation.expiresAt || "") };
      setReservation(clean);
      try { sessionStorage.setItem(contactReservationKey(), JSON.stringify(clean)); } catch { /* abaikan */ }
      return clean;
    } catch (err: any) {
      setReserveError(cleanText(err?.message, 300) || (en ? "Could not issue a ticket number. Try again." : "Nomor tiket gagal diterbitkan. Coba lagi."));
      return null;
    } finally {
      busyRef.current.reserve = false;
      setReserving(false);
    }
  };

  useEffect(() => {
    reserveTicketNumber();
    fetchTimeout("/api/contact/subjects", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data || data.success === false) return;
        const other = cleanText(data.otherSubject, 80) || "Lainnya";
        const otherEn = cleanText(data.otherSubjectEn, 80) || "Other";
        setOtherSubject(other);
        setOtherSubjectEn(otherEn);
        if (Array.isArray(data.subjects) && data.subjects.length) {
          const seen = new Set<string>();
          const options: SubjectOption[] = [];
          for (const item of data.subjects.slice(0, 50)) {
            const label = cleanText(typeof item === "string" ? item : item?.label, 80);
            const labelEn = cleanText(typeof item === "string" ? item : item?.labelEn, 80) || label;
            const key = label.toLowerCase();
            if (!label || seen.has(key) || key === other.toLowerCase()) continue;
            seen.add(key);
            options.push({ label, labelEn });
          }
          setSubjects(options);
          setSubject((prev) => (options.some((o) => o.label === prev) ? prev : options[0]?.label || other));
        } else {
          setSubject((prev) => prev || other);
        }
      })
      .catch(() => { /* daftar subjek gagal dimuat, form tetap bisa Lainnya */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyRef.current.send) return;
    setError("");

    const cleanName = cleanText(name, 100);
    const cleanEmail = cleanEmailInput(email);
    const cleanSubject = cleanText(subject, 80);
    const cleanCustomSubject = cleanText(customSubject, 80);
    const cleanMessage = cleanText(message, 2000);
    const isOther = cleanSubject.toLowerCase() === otherSubject.toLowerCase();

    if (cleanName.length < 2 || !/\p{L}/u.test(cleanName)) {
      setError(en ? "Enter your full name (at least 2 characters)." : "Masukkan nama lengkap minimal 2 karakter.");
      return;
    }
    if (!cleanEmail) {
      setError(en ? "That email address format is not valid." : "Format alamat email tidak valid.");
      return;
    }
    if (!cleanSubject) {
      setError(en ? "Choose a subject from the list." : "Pilih subjek dari daftar yang tersedia.");
      return;
    }
    if (isOther && cleanCustomSubject.length < 3) {
      setError(en ? "Write your subject (at least 3 characters)." : "Isi subjek lainnya minimal 3 karakter.");
      return;
    }
    if (!reservation?.ticketNumber) {
      setError(en ? "Ticket number not issued yet. Wait a moment or press Issue Ticket Number." : "Nomor tiket belum terbit. Tunggu sebentar atau tekan Terbitkan Nomor Tiket.");
      return;
    }
    if (cleanMessage.length < 10) {
      setError(en ? "Message must be at least 10 characters so our team can understand your needs." : "Pesan minimal 10 karakter agar tim kami dapat memahami kebutuhan kamu.");
      return;
    }

    busyRef.current.send = true;
    setSending(true);
    try {
      const res = await fetchTimeout("/api/contact/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: cleanName,
          email: cleanEmail,
          subject: cleanSubject,
          customSubject: isOther ? cleanCustomSubject : "",
          reservationId: reservation.reservationId,
          reservationToken: reservation.token,
          message: cleanMessage,
          language: lang,
          website,
          pu_hp_x: website,
        }),
      });
      const data = await res.json().catch(() => ({}));
      const issuedNumber = typeof data?.ticket?.ticketNumber === "string" ? cleanTicketInput(data.ticket.ticketNumber) : "";
      if (!res.ok || data?.success !== true || !issuedNumber) {
        if (data.code === "TICKET_RESERVATION_EXPIRED" || data.code === "TICKET_RESERVATION_INVALID") {
          try { sessionStorage.removeItem(contactReservationKey()); } catch { /* abaikan */ }
          const fresh = await reserveTicketNumber(true);
          throw new Error(
            fresh
              ? (en ? `Old ticket number expired. Your new number is ${fresh.ticketNumber}, press Send Message again.` : `Nomor tiket lama kedaluwarsa. Nomor baru kamu ${fresh.ticketNumber}, tekan Kirim Pesan lagi.`)
              : serverError(data, en ? "Ticket number expired. Reload the contact page." : "Nomor tiket kedaluwarsa. Muat ulang halaman kontak."),
          );
        }
        throw new Error(serverError(data, en ? "Could not send message. Try again soon." : "Gagal mengirim pesan. Coba lagi sebentar lagi."));
      }
      setTicketNumber(issuedNumber);
      setUserEmailNotice(["sent", "skipped", "failed"].includes(data.notifications?.userEmail) ? data.notifications.userEmail : "");
      setCheckTicket(issuedNumber);
      setCheckEmail(cleanEmail);
      try { sessionStorage.removeItem(contactReservationKey()); } catch { /* abaikan */ }
      setReservation(null);
      setCustomSubject("");
      setMessage("");
      setCopied(false);
    } catch (err: any) {
      setError(cleanText(err?.message, 300) || (en ? "Could not send message. Try again soon." : "Gagal mengirim pesan. Coba lagi sebentar lagi."));
    } finally {
      busyRef.current.send = false;
      setSending(false);
    }
  };

  const checkStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyRef.current.check) return;
    setCheckError("");
    setStatusInfo(null);
    const number = cleanTicketInput(checkTicket);
    const mail = cleanEmailInput(checkEmail);
    if (!number) {
      setCheckError(en ? "Enter a ticket number in PU-000001 format." : "Masukkan nomor tiket format PU-000001.");
      return;
    }
    if (!mail) {
      setCheckError(en ? "Enter the email used when sending the message." : "Masukkan email yang dipakai saat mengirim pesan.");
      return;
    }
    setCheckTicket(number);
    busyRef.current.check = true;
    setChecking(true);
    try {
      const res = await fetchTimeout("/api/contact/tickets/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticketNumber: number, email: mail }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success !== true || !data.ticket || typeof data.ticket !== "object" || Array.isArray(data.ticket)) {
        throw new Error(
          en
            ? "Ticket not found. Check the ticket number and sender email."
            : serverError(data, "Tiket tidak ditemukan. Periksa nomor tiket dan email pengirimnya."),
        );
      }
      const t = data.ticket;
      const statusKey = cleanText(t.status, 30).toLowerCase();
      setStatusInfo({
        ticketNumber: cleanTicketInput(typeof t.ticketNumber === "string" ? t.ticketNumber : "") || number,
        status: (STATUS_TEXT[statusKey] ? statusKey : "pending") as TicketStatusInfo["status"],
        subject: cleanText(t.subject, 200) || "-",
        subjectEn: cleanText(t.subjectEn, 200) || undefined,
        createdAt: typeof t.createdAt === "string" || typeof t.createdAt === "number" ? String(t.createdAt) : "",
        updatedAt: typeof t.updatedAt === "string" || typeof t.updatedAt === "number" ? String(t.updatedAt) : "",
        history: (Array.isArray(t.history) ? t.history : []).slice(-20).flatMap((h: any) => {
          const hs = cleanText(h?.status, 30).toLowerCase();
          return hs && STATUS_TEXT[hs] ? [{ status: hs, at: typeof h?.at === "string" || typeof h?.at === "number" ? String(h.at) : "" }] : [];
        }),
      });
    } catch (err: any) {
      setCheckError(cleanText(err?.message, 300) || (en ? "Could not check ticket status. Try again soon." : "Gagal cek status tiket. Coba lagi sebentar lagi."));
    } finally {
      busyRef.current.check = false;
      setChecking(false);
    }
  };

  const formatTicketTime = (iso: string) => {
    const ms = strictDateMs(iso);
    return Number.isNaN(ms)
      ? "-"
      : new Date(ms).toLocaleString(en ? "en-GB" : "id-ID", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short" }) + " WIB";
  };

  const copyTicket = async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(ticketNumber); ok = true; } catch { /* fallback di bawah */ }
    if (!ok) {
      try {
        const ta = document.createElement("textarea");
        ta.value = ticketNumber;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.focus(); ta.select(); ta.setSelectionRange(0, ticketNumber.length);
        ok = document.execCommand("copy");
        ta.remove();
      } catch { ok = false; }
    }
    setCopied(ok);
    if (copyTimer.current) clearTimeout(copyTimer.current);
    if (ok) copyTimer.current = setTimeout(() => setCopied(false), 2500);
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
              <form className="space-y-2" onSubmit={checkStatus} noValidate>
                <input
                  type="text"
                  value={checkTicket}
                  onChange={(e) => setCheckTicket(e.target.value)} autoCapitalize="characters" autoCorrect="off" spellCheck={false} enterKeyHint="next" maxLength={32}
                  placeholder="PU-000001"
                  aria-label={en ? "Ticket number" : "Nomor tiket"}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-base font-mono font-bold outline-none transition-all"
                />
                <input
                  type="email"
                  value={checkEmail}
                  onChange={(e) => setCheckEmail(e.target.value)}
                  placeholder={en ? "Sender email" : "Email pengirim"} autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="search" maxLength={512}
                  aria-label={en ? "Sender email" : "Email pengirim"}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-base outline-none transition-all"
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
            <form className="space-y-4" onSubmit={handleSubmit} noValidate>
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
                <label htmlFor="pu-contact-name" className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  {en ? "Name" : "Nama"}
                </label>
                <input
                  id="pu-contact-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={en ? "Your full name" : "Nama lengkap kamu"} autoComplete="name" maxLength={100} enterKeyHint="next"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-base outline-none transition-all"
                />
              </div>

              <div>
                <label htmlFor="pu-contact-email" className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  Email
                </label>
                <input
                  id="pu-contact-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={en ? "name@gmail.com" : "nama@gmail.com"} autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={512} enterKeyHint="next"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-base outline-none transition-all"
                />
              </div>

              <div>
                <label htmlFor="pu-contact-subject" className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  {en ? "Subject" : "Subjek"}
                </label>
                <select
                  id="pu-contact-subject"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-base outline-none transition-all"
                >
                  {subjects.length === 0 && <option value={otherSubject}>{en ? otherSubjectEn : otherSubject}</option>}
                  {subjects.map((item) => (
                    <option key={item.label} value={item.label}>{en ? item.labelEn : item.label}</option>
                  ))}
                  {subjects.length > 0 && <option value={otherSubject}>{en ? otherSubjectEn : otherSubject}</option>}
                </select>
                {subject.toLowerCase() === otherSubject.toLowerCase() && (
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={customSubject}
                    onChange={(e) => setCustomSubject(e.target.value)}
                    placeholder={en ? "Write your subject…" : "Tulis subjek lainnya…"}
                    aria-label={en ? "Other subject" : "Subjek lainnya"}
                    className="mt-2 w-full min-h-[44px] bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-2.5 text-slate-900 text-base outline-none transition-all"
                  />
                )}
              </div>

              <div>
                <label htmlFor="pu-contact-message" className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  {en ? "Message" : "Pesan"}
                </label>
                <textarea
                  id="pu-contact-message"
                  rows={4}
                  required
                  maxLength={2000}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder={en ? "Write your question or feedback here..." : "Tuliskan pertanyaan atau masukan kamu di sini..."}
                  className="w-full bg-slate-50 border border-slate-200 focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-blue-500/15 rounded-xl px-4 py-3 text-slate-900 text-base outline-none transition-all"
                />
              </div>

              {/* Honeypot anti bot: manusia tidak melihat dan tidak mengisi ini. */}
              <input
                type="text"
                name="pu_hp_x"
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
