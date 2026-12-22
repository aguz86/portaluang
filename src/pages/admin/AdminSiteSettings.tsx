import React, { useEffect, useMemo, useState } from 'react';
import {
  Check, Eye, EyeOff, Globe, Keyboard, Loader2, Mail, MapPin, Save,
} from 'lucide-react';
import {
  SOCIAL_PLATFORM_LABELS, clampHeroTypingSpeed, HERO_TYPING_SPEED_DEFAULT_MS,
  HERO_TYPING_SPEED_MAX_MS, HERO_TYPING_SPEED_MIN_MS,
  type SiteSettings, type SocialPlatform,
} from '../../hooks/useSiteSettings';
import { SocialIcons } from '../../components/SocialIcons';
import { AdminRealtimeBadge, useAdminRealtime } from './AdminRealtime';

const token = () => localStorage.getItem('admin_token') || localStorage.getItem('adminToken') || '';

const PLATFORMS: SocialPlatform[] = [
  'instagram', 'facebook', 'tiktok', 'youtube', 'telegram', 'x', 'whatsapp', 'threads',
];

const PLACEHOLDERS: Record<SocialPlatform, string> = {
  instagram: 'https://instagram.com/portaluang',
  facebook: 'https://facebook.com/portaluang',
  tiktok: 'https://tiktok.com/@portaluang',
  youtube: 'https://youtube.com/@portaluang',
  telegram: 'https://t.me/portaluang',
  x: 'https://x.com/portaluang',
  whatsapp: 'https://wa.me/6281234567890',
  threads: 'https://threads.net/@portaluang',
};

const EMPTY: SiteSettings = {
  tagline: '',
  contactEmail: '',
  address: '',
  socials: PLATFORMS.map((platform) => ({ platform, url: '', active: false })),
  heroTypingSpeedMs: HERO_TYPING_SPEED_DEFAULT_MS,
};

const HERO_PREVIEW_WORDS = 'Tinggalkan spreadsheet rumit dan aplikasi berat penuh iklan, kuasai laporan keuanganmu dengan Portal Uang.'.split(' ');

export const AdminSiteSettings: React.FC = () => {
  const [settings, setSettings] = useState<SiteSettings>(EMPTY);
  const [savedSnapshot, setSavedSnapshot] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState(false);
  const [message, setMessage] = useState('');

  const dirty = useMemo(() => JSON.stringify(settings) !== savedSnapshot, [settings, savedSnapshot]);
  const activeSocials = settings.socials.filter((s) => s.active && s.url.trim());
  const [previewCount, setPreviewCount] = useState(0);
  const previewSpeed = clampHeroTypingSpeed(settings.heroTypingSpeedMs);

  useEffect(() => {
    let count = 0;
    let timer: number;
    const tick = () => {
      count += 1;
      setPreviewCount(count);
      timer = window.setTimeout(tick, count < HERO_PREVIEW_WORDS.length ? previewSpeed : 2600);
      if (count >= HERO_PREVIEW_WORDS.length) count = 0;
    };
    timer = window.setTimeout(tick, 120);
    return () => window.clearTimeout(timer);
  }, [previewSpeed]);

  const load = async (silent = false) => {
    if (!silent) { setLoading(true); setError(''); setLoadError(false); }
    try {
      const res = await fetch('/api/admin/site-settings', {
        headers: { Authorization: `Bearer ${token()}` },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Gagal memuat pengaturan situs');
      const loaded: SiteSettings = {
        ...EMPTY,
        ...data.settings,
        heroTypingSpeedMs: clampHeroTypingSpeed(data.settings.heroTypingSpeedMs),
        socials: PLATFORMS.map((platform) => {
          const found = (data.settings.socials || []).find((s: any) => s.platform === platform);
          return { platform, url: found?.url || '', active: Boolean(found?.active) };
        }),
      };
      setLoadError(false);
      setSettings(loaded);
      setSavedSnapshot(JSON.stringify(loaded));
    } catch (e: any) {
      setLoadError(true);
      setError(e.message || 'Gagal memuat pengaturan situs');
    } finally { setLoading(false); }
  };

  const { lastUpdated, refreshing, refreshNow } = useAdminRealtime(async () => { if (dirty) return false; await load(true); });

  const updateSocial = (platform: SocialPlatform, patch: Partial<{ url: string; active: boolean }>) =>
    setSettings((prev) => ({
      ...prev,
      socials: prev.socials.map((s) => (s.platform === platform ? { ...s, ...patch } : s)),
    }));

  const save = async () => {
    if (saving || loading || loadError) return;
    const badSocial = settings.socials.find((s) => s.active && s.url.trim() && !s.url.trim().toLowerCase().startsWith('https://'));
    if (badSocial) {
      setError(`Link ${SOCIAL_PLATFORM_LABELS[badSocial.platform]} wajib diawali https:// sebelum diaktifkan.`);
      return;
    }
    setSaving(true); setError(''); setMessage('');
    try {
      const res = await fetch('/api/admin/site-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` },
        body: JSON.stringify({ settings }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Gagal menyimpan pengaturan situs');
      setSettings(data.settings);
      setSavedSnapshot(JSON.stringify(data.settings));
      setMessage(data.message || 'Pengaturan situs tersimpan dan langsung tampil.');
    } catch (e: any) {
      setError(e.message || 'Gagal menyimpan pengaturan situs');
    } finally { setSaving(false); }
  };

  const inputClass = 'w-full min-h-[44px] rounded-xl border border-stone-700 bg-stone-950 px-3 text-base text-stone-100 outline-none sm:text-sm focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/30';
  const labelClass = 'mb-1 block text-xs font-bold text-stone-400';

  return (
    <div className="space-y-5">
      <AdminRealtimeBadge lastUpdated={lastUpdated} refreshing={refreshing} onRefresh={refreshNow} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-extrabold text-white sm:text-2xl">
            <Globe className="h-6 w-6 text-[#2563EB]" /> Pengaturan Situs
          </h1>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-stone-400">
            Tagline web, email kontak, alamat, link icon sosmed footer, dan kecepatan ketik hero. Tampil di halaman kontak
            dan footer, perubahan langsung tampil ke pengguna tanpa reload. Menu ini tidak menampilkan
            saldo pengguna mana pun.
          </p>
        </div>
        <button
          type="button" onClick={save} disabled={saving || loading || loadError || !dirty}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#2563EB] px-4 text-sm font-bold text-white transition hover:bg-[#1D4ED8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 focus-visible:ring-offset-stone-950 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Simpan &amp; Tampilkan
        </button>
      </div>

      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl bg-rose-500/10 p-3 text-sm text-rose-300">
          <span>{error}</span>
          {loadError && (
            <button type="button" onClick={() => load()} disabled={loading}
              className="inline-flex min-h-[44px] items-center rounded-xl bg-[#2563EB] px-3 text-xs font-bold text-white transition hover:bg-[#1D4ED8] disabled:opacity-40">
              Coba Lagi
            </button>
          )}
        </div>
      )}
      {message && (
        <div role="status" className="flex items-center gap-2 rounded-xl bg-emerald-500/10 p-3 text-sm text-emerald-300">
          <Check className="h-4 w-4" /> {message}
        </div>
      )}
      {dirty && !message && !loadError && (
        <div className="rounded-xl bg-amber-500/10 p-3 text-sm text-amber-300">
          Ada perubahan belum disimpan. Pengguna masih melihat versi sebelumnya.
        </div>
      )}

      {loading ? (
        <Loader2 className="h-6 w-6 animate-spin text-stone-400" />
      ) : (
        <>
          <section className="rounded-2xl border border-stone-800 bg-stone-900/60 p-4">
            <h2 className="mb-3 text-sm font-extrabold text-white">Pratinjau Footer &amp; Kontak</h2>
            <div className="rounded-2xl bg-white p-4 text-slate-900">
              <div className="text-base font-extrabold">Portal Uang</div>
              <div className="text-sm font-medium text-slate-500">{settings.tagline || 'Tagline web'}</div>
              <div className="mt-3 space-y-1.5 text-sm text-slate-600">
                <div className="flex items-center gap-2">
                  <Mail className="h-4 w-4 text-[#2563EB]" /> {settings.contactEmail || 'email@contoh.id'}
                </div>
                <div className="flex items-center gap-2">
                  <MapPin className="h-4 w-4 text-[#2563EB]" /> {settings.address || 'Alamat'}
                </div>
              </div>
              {activeSocials.length > 0 ? (
                <SocialIcons socials={settings.socials} className="mt-4" />
              ) : (
                <p className="mt-4 rounded-xl border border-dashed border-slate-300 p-3 text-center text-sm text-slate-500">
                  Belum ada icon sosmed aktif, footer tidak menampilkan icon sosmed.
                </p>
              )}
            </div>
          </section>

          <section className="rounded-2xl border border-stone-800 bg-stone-900/60 p-4">
            <h2 className="mb-3 text-sm font-extrabold text-white">Tagline, Email &amp; Alamat</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className={labelClass} htmlFor="site-tagline">Tagline web (maks 90 karakter)</label>
                <input
                  id="site-tagline" className={inputClass} maxLength={90}
                  value={settings.tagline}
                  onChange={(e) => setSettings({ ...settings, tagline: e.target.value })}
                  placeholder="Uang tenang, keputusan jelas"
                />
                <p className="mt-1 text-[11px] text-stone-500">Tampil di bawah logo, footer, dan halaman kontak.</p>
              </div>
              <div>
                <label className={labelClass} htmlFor="site-email">Email kontak</label>
                <input
                  id="site-email" type="email" autoComplete="email" inputMode="email" className={inputClass} maxLength={120}
                  value={settings.contactEmail}
                  onChange={(e) => setSettings({ ...settings, contactEmail: e.target.value })}
                  placeholder="support@portaluang.id"
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="site-address">Alamat</label>
                <input
                  id="site-address" className={inputClass} maxLength={240}
                  value={settings.address}
                  onChange={(e) => setSettings({ ...settings, address: e.target.value })}
                  placeholder="Jakarta, Indonesia"
                />
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-stone-800 bg-stone-900/60 p-4">
            <h2 className="mb-1 flex items-center gap-2 text-sm font-extrabold text-white">
              <Keyboard className="h-4 w-4 text-[#2563EB]" /> Kecepatan Ketik Hero
            </h2>
            <p className="mb-3 text-xs leading-relaxed text-stone-400">
              Jeda munculnya tiap kata di judul halaman depan. Makin kecil makin cepat.
              Batas aman {HERO_TYPING_SPEED_MIN_MS}–{HERO_TYPING_SPEED_MAX_MS} milidetik per kata,
              bawaan {HERO_TYPING_SPEED_DEFAULT_MS}. Tersimpan di Supabase dan berlaku live
              tanpa deploy, paling lama sekitar 20 detik di tab pengguna yang terbuka.
            </p>
            <div className="rounded-2xl bg-white p-4 text-slate-900">
              <p className="min-h-[3.5rem] text-lg font-extrabold leading-snug sm:text-xl" aria-label={HERO_PREVIEW_WORDS.join(' ')}>
                {HERO_PREVIEW_WORDS.map((word, i) => (
                  <span key={i} style={{ visibility: i < previewCount ? 'visible' : 'hidden' }}>
                    {word}{' '}
                    {i === Math.max(0, previewCount - 1) && (
                      <span className="ml-0.5 inline-block h-[1em] w-[3px] animate-pulse rounded bg-[#2563EB] align-[-0.12em]" aria-hidden="true" />
                    )}
                  </span>
                ))}
              </p>
              <p className="mt-2 text-xs font-medium text-slate-500">
                Pratinjau langsung pada {previewSpeed} milidetik per kata
                ({(1000 / previewSpeed).toFixed(1)} kata per detik).
              </p>
            </div>
            <div className="mt-4 grid items-end gap-3 sm:grid-cols-[1fr_170px]">
              <div>
                <label className={labelClass} htmlFor="hero-typing-speed">
                  Kecepatan ketik hero: {previewSpeed} milidetik per kata
                </label>
                <input
                  id="hero-typing-speed" type="range" className="w-full accent-[#2563EB]"
                  min={HERO_TYPING_SPEED_MIN_MS} max={HERO_TYPING_SPEED_MAX_MS} step={20}
                  value={previewSpeed}
                  onChange={(e) => setSettings({ ...settings, heroTypingSpeedMs: clampHeroTypingSpeed(e.target.value) })}
                />
                <div className="flex justify-between text-[11px] text-stone-500">
                  <span>{HERO_TYPING_SPEED_MIN_MS} cepat</span>
                  <span>{HERO_TYPING_SPEED_DEFAULT_MS} bawaan</span>
                  <span>{HERO_TYPING_SPEED_MAX_MS} lambat</span>
                </div>
              </div>
              <div>
                <label className={labelClass} htmlFor="hero-typing-speed-number">Milidetik per kata</label>
                <input
                  id="hero-typing-speed-number" type="number" className={inputClass}
                  min={HERO_TYPING_SPEED_MIN_MS} max={HERO_TYPING_SPEED_MAX_MS} step={20}
                  value={settings.heroTypingSpeedMs}
                  onChange={(e) => setSettings({ ...settings, heroTypingSpeedMs: clampHeroTypingSpeed(e.target.value) })}
                />
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {[
                { label: 'Cepat 200', value: 200 },
                { label: 'Bawaan 380', value: 380 },
                { label: 'Santai 650', value: 650 },
                { label: 'Lambat 1000', value: 1000 },
              ].map((preset) => (
                <button
                  key={preset.value} type="button"
                  onClick={() => setSettings({ ...settings, heroTypingSpeedMs: preset.value })}
                  aria-pressed={previewSpeed === preset.value}
                  className={`min-h-[44px] rounded-xl px-3 text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                    previewSpeed === preset.value ? 'bg-[#2563EB] text-white' : 'bg-stone-800 text-stone-200'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-stone-800 bg-stone-900/60 p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-white">Icon Sosmed Footer</h2>
              <span className="text-xs text-stone-400">{activeSocials.length} aktif dari {PLATFORMS.length} sosmed</span>
            </div>
            <div className="space-y-3">
              {settings.socials.map((social) => (
                <div
                  key={social.platform}
                  className={`grid gap-2 rounded-2xl border p-3 sm:grid-cols-[150px_1fr_auto] sm:items-end ${
                    social.active ? 'border-stone-700 bg-stone-950/40' : 'border-stone-800 bg-stone-950/20 opacity-80'
                  }`}
                >
                  <div className="flex items-center gap-2 pb-1">
                    <SocialIcons socials={[{ ...social, active: true, url: social.url || 'https://portaluang.id' }]} />
                    <span className="text-sm font-bold text-white">{SOCIAL_PLATFORM_LABELS[social.platform]}</span>
                  </div>
                  <div>
                    <label className={labelClass} htmlFor={`social-${social.platform}`}>
                      Link {SOCIAL_PLATFORM_LABELS[social.platform]} (wajib https)
                    </label>
                    <input
                      id={`social-${social.platform}`} className={inputClass}
                      value={social.url}
                      onChange={(e) => updateSocial(social.platform, { url: e.target.value })}
                      placeholder={PLACEHOLDERS[social.platform]}
                      inputMode="url" autoComplete="url" spellCheck={false}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => updateSocial(social.platform, { active: !social.active })}
                    aria-pressed={social.active}
                    className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                      social.active ? 'bg-[#2563EB] text-white' : 'bg-stone-800 text-stone-300'
                    }`}
                  >
                    {social.active ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                    {social.active ? 'Aktif' : 'Nonaktif'}
                  </button>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-stone-500">
              Icon hanya tampil di footer dan halaman kontak bila aktif dan link https terisi.
              Kosongkan link atau nonaktifkan untuk menyembunyikan icon.
            </p>
          </section>

          <button
            type="button" onClick={save} disabled={saving || loading || loadError || !dirty}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#2563EB] px-4 text-sm font-bold text-white transition hover:bg-[#1D4ED8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 focus-visible:ring-offset-stone-950 disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Simpan &amp; Tampilkan ke Pengguna
          </button>
        </>
      )}
    </div>
  );
};
