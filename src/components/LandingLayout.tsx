import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { FaWhatsapp } from 'react-icons/fa6';
import { ChevronDown, LayoutDashboard, Settings, LogOut, Menu, X, Palette, Check, Mail, MapPin } from 'lucide-react';
import { useGlobalSettings } from '../hooks/useGlobalSettings';
import { isSafeUrl } from '../utils/security';
import { checkIsAuthenticated, clearUserAuthSession } from '../utils/auth';
import { getUserProfile } from '../utils/subscription';
import { CURATED_THEMES, useUserTheme } from '../utils/theme';
import { LanguageToggle, useLanguage } from '../i18n';
import { BrandLogo } from './BrandLogo';
import { SocialIcons } from './SocialIcons';
import { DEFAULT_TAGLINE, useSiteSettings } from '../hooks/useSiteSettings';
import { preloadRoute } from '../utils/preloadRoutes';

export const LandingLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { settings } = useGlobalSettings();
  const { themeMode, setThemeMode, isDark } = useUserTheme();
  const { t } = useLanguage();
  const site = useSiteSettings();
  const customTagline = site.tagline && site.tagline !== DEFAULT_TAGLINE ? site.tagline : undefined;
  const whatsapp = site.socials.find((s) => s.platform === 'whatsapp' && s.active && s.url)?.url;

  const [isAuth, setIsAuth] = useState(checkIsAuthenticated);
  const [userProfile, setUserProfile] = useState(() => (checkIsAuthenticated() ? getUserProfile() : null));
  const [showDropdown, setShowDropdown] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);


  useEffect(() => {
    const authStatus = checkIsAuthenticated();
    setIsAuth(authStatus);
    if (authStatus) {
      setUserProfile(getUserProfile());
    }
    setMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleLogout = () => {
    clearUserAuthSession();
    setIsAuth(false);
    navigate('/login');
  };

  const navLinks = [
    { to: '/features', label: t('nav.features') },
    { to: '/pricing', label: t('nav.pricing') },
    { to: '/blog', label: t('nav.blog') },
    { to: '/about', label: t('nav.about') },
    { to: '/visi-misi', label: t('nav.vision') },
    { to: '/faq', label: t('nav.faq') },
  ];

  return (
    <div
      data-user-theme={themeMode}
      data-theme-dark={isDark ? 'true' : 'false'}
      className="min-h-screen landing-shell user-theme-scope bg-[#F4F7FC] text-slate-900 font-sans selection:bg-[#2563EB] selection:text-white flex flex-col antialiased transition-colors duration-200"
    >
      {/* Unified Top Navigation (Strict 3 Zones) */}
      <nav className="border-b border-slate-200/80 bg-white/90 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap sm:flex-nowrap justify-between min-h-16 sm:h-16 py-2 sm:py-0 items-center gap-x-2 gap-y-2 sm:gap-3 min-w-0">
            {/* Brand Zone: logo + nama + jargon, ketuk ke halaman utama */}
            <BrandLogo to="/" appName={settings.appName} tagline={customTagline} />

            {/* Center Navigation Links (5 links) */}
            <div className="hidden lg:flex lg:order-2 items-center gap-6 xl:gap-7 min-w-0">
              {navLinks.map((item) => {
                const active = location.pathname === item.to;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onMouseEnter={() => preloadRoute(item.to)}
                    onFocus={() => preloadRoute(item.to)}
                    className={`text-sm font-semibold whitespace-nowrap transition-colors ${
                      active ? 'text-[#2563EB]' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </div>

            {/* Right Action Zone */}
            <div className="order-3 sm:order-2 lg:order-3 flex w-full sm:w-auto items-center justify-between sm:justify-end gap-2 sm:gap-2.5 min-w-0 shrink">
              {/* Ubah bahasa selalu tampil di header, login maupun tidak, mobile dan desktop */}
              <LanguageToggle />
              {isAuth ? (
                <div className="relative" ref={dropdownRef}>
                  <button
                    type="button"
                    onClick={() => setShowDropdown(!showDropdown)}
                    className="flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 transition-colors min-h-[40px] min-w-0 max-w-full"
                  >
                    <div className="flex flex-col items-end text-right min-w-0">
                      <span className="text-slate-900 text-xs sm:text-sm font-semibold truncate max-w-[104px] sm:max-w-[150px] lg:max-w-[170px]">
                        {userProfile?.email || t('nav.user')}
                      </span>
                      {userProfile?.subscription &&
                        (() => {
                          const sub = userProfile.subscription;
                          const expiresAt = new Date(sub.expiresAt).getTime();
                          const isExpired = Date.now() > expiresAt || sub.status === 'expired';
                          const isTrial = sub.planId === 'free_trial';
                          const remainingDays = Math.ceil((expiresAt - Date.now()) / (1000 * 60 * 60 * 24));
                          const subText = isExpired
                            ? 'Kedaluwarsa'
                            : isTrial
                            ? t('nav.freeTrial')
                            : `Pro (${remainingDays} hr)`;
                          const subColor = isExpired
                            ? 'text-rose-600'
                            : isTrial
                            ? 'text-emerald-600'
                            : 'text-[#2563EB]';
                          return (
                            <span className={`text-[10px] font-bold uppercase tracking-wider ${subColor}`}>
                              {subText}
                            </span>
                          );
                        })()}
                    </div>
                    <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>

                  {showDropdown && (
                    <div className="absolute right-0 mt-2 w-52 bg-white border border-slate-200/90 rounded-2xl shadow-xl shadow-slate-900/10 py-1.5 z-50">
                      <Link
                        onClick={() => setShowDropdown(false)}
                        to="/app/dashboard"
                        className="flex items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-slate-700 hover:text-[#2563EB] hover:bg-slate-50 transition-colors"
                      >
                        <LayoutDashboard className="w-4 h-4" /> Dashboard
                      </Link>
                      <Link
                        onClick={() => setShowDropdown(false)}
                        to="/app/profile"
                        className="flex items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-slate-700 hover:text-[#2563EB] hover:bg-slate-50 transition-colors"
                      >
                        <Settings className="w-4 h-4" /> {t('nav.accountSettings')}
                      </Link>
                      <div className="h-px bg-slate-100 my-1" />
                      <button
                        type="button"
                        onClick={() => {
                          setShowDropdown(false);
                          handleLogout();
                        }}
                        className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-rose-600 hover:bg-rose-50 transition-colors text-left"
                      >
                        <LogOut className="w-4 h-4" /> {t('nav.logout')}
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <Link
                    to="/login"
                    className="hidden sm:inline-flex items-center px-3 py-2 text-slate-600 hover:text-slate-900 transition-colors text-sm font-semibold whitespace-nowrap"
                  >
                    {t('nav.login')}
                  </Link>
                  <Link
                    to="/register"
                    className="bg-[#2563EB] hover:bg-[#1D4ED8] text-white px-3 sm:px-4 py-2.5 rounded-xl font-semibold text-[11px] sm:text-sm transition-colors shadow-sm shadow-blue-600/20 whitespace-nowrap shrink-0"
                  >
                    {t('nav.trial')}
                  </Link>
                </>
              )}

              {/* Mobile Menu Toggle */}
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="lg:hidden inline-flex items-center justify-center w-10 h-10 shrink-0 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                aria-label="Toggle Menu"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {/* Mobile Drawer */}
          {mobileMenuOpen && (
            <div className="lg:hidden pb-4 pt-2 border-t border-slate-100 space-y-1 animate-fadeIn">
              {navLinks.map((item) => {
                const active = location.pathname === item.to;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onMouseEnter={() => preloadRoute(item.to)}
                    onFocus={() => preloadRoute(item.to)}
                    className={`flex items-center px-3 py-2.5 rounded-xl text-sm font-semibold ${
                      active
                        ? 'bg-blue-50 text-[#2563EB]'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
              <Link
                to="/contact"
                className="flex items-center px-3 py-2.5 rounded-xl text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Kontak
              </Link>

              {/* Mobile Theme Switcher */}
              <div className="pt-2 mt-1 border-t border-slate-100">
                <div className="px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Palette className="w-3.5 h-3.5 text-[#2563EB]" />
                  <span>Mode Warna</span>
                </div>
                <div className="grid grid-cols-4 gap-1.5 px-1 pt-1">
                  {CURATED_THEMES.map((t) => {
                    const selected = themeMode === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setThemeMode(t.id)}
                        className={`min-h-[44px] py-1.5 px-1.5 rounded-xl border text-[11px] font-semibold flex flex-col items-center justify-center gap-1 transition-all ${
                          selected
                            ? 'bg-[#EFF6FF] border-blue-200 text-[#2563EB]'
                            : 'bg-slate-50 border-slate-200 text-slate-600'
                        }`}
                      >
                        <span
                          className="w-4 h-4 rounded-full border border-slate-300/70"
                          style={{
                            background: `linear-gradient(135deg, ${t.swatches.canvas} 50%, ${t.swatches.accent} 50%)`,
                          }}
                        />
                        <span className="truncate max-w-full">{t.shortName}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {!isAuth && (
                <div className="pt-2 flex items-center gap-2">
                  <Link
                    to="/login"
                    className="flex-1 text-center py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 font-semibold text-sm"
                  >
                    {t('nav.login')}
                  </Link>
                  <Link
                    to="/register"
                    className="flex-1 text-center py-2.5 rounded-xl bg-[#2563EB] text-white font-semibold text-sm"
                  >
                    Mulai Uji Coba
                  </Link>
                </div>
              )}
            </div>
          )}
        </div>
      </nav>

      {/* Main Content */}
      <main className="flex-1 flex flex-col">{children}</main>

      {/* Unified Light Footer */}
      <footer className="border-t border-slate-200/80 bg-white py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-2 md:grid-cols-4 gap-x-5 gap-y-6">
          <div className="col-span-2 md:col-span-1">
            <div className="mb-3">
              <BrandLogo to="/" appName={settings.appName} tagline={customTagline} />
            </div>
            <p className="text-slate-500 text-sm leading-relaxed">
              {customTagline || t('brand.tagline')}. Aplikasi keuangan pribadi yang membantumu mengelola anggaran, tagihan, investasi, dan kekayaan bersih dengan rapi.
            </p>
            <div className="mt-4 space-y-1.5 text-sm text-slate-500">
              <a href={`mailto:${site.contactEmail}`} className="flex items-center gap-2 hover:text-[#2563EB] transition-colors">
                <Mail className="w-4 h-4 shrink-0" /> {site.contactEmail}
              </a>
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 shrink-0" /> {site.address}
              </div>
            </div>
            <SocialIcons socials={site.socials} className="mt-5" />
          </div>

          <div>
            <h3 className="font-bold text-slate-900 text-sm mb-3.5">Produk</h3>
            <ul className="space-y-2 text-sm text-slate-500">
              <li><Link to="/features" className="hover:text-[#2563EB] transition-colors">Fitur</Link></li>
              <li><Link to="/pricing" className="hover:text-[#2563EB] transition-colors">Harga</Link></li>
              <li><Link to="/landing/pro" className="hover:text-[#2563EB] transition-colors">Portal Uang Pro</Link></li>
            </ul>
          </div>

          <div>
            <h3 className="font-bold text-slate-900 text-sm mb-3.5">Perusahaan</h3>
            <ul className="space-y-2 text-sm text-slate-500">
              <li><Link to="/about" className="hover:text-[#2563EB] transition-colors">Tentang Kami</Link></li>
              <li><Link to="/visi-misi" className="hover:text-[#2563EB] transition-colors">Visi Misi</Link></li>
              <li><Link to="/blog" className="hover:text-[#2563EB] transition-colors">Blog</Link></li>
              <li><Link to="/program-afiliasi" className="hover:text-[#2563EB] transition-colors">Program Afiliasi</Link></li>
              <li><Link to="/contact" className="hover:text-[#2563EB] transition-colors">Kontak</Link></li>
              <li><Link to="/faq" className="hover:text-[#2563EB] transition-colors">FAQ</Link></li>
            </ul>
          </div>

          <div>
            <h3 className="font-bold text-slate-900 text-sm mb-3.5">Legal</h3>
            <ul className="space-y-2 text-sm text-slate-500">
              <li><Link to="/legal/privacy" className="hover:text-[#2563EB] transition-colors">Kebijakan Privasi</Link></li>
              <li><Link to="/legal/terms" className="hover:text-[#2563EB] transition-colors">Syarat & Ketentuan</Link></li>
            </ul>
          </div>
        </div>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-6 pt-5 border-t border-slate-100 flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-slate-400">
          <span>&copy; {new Date().getFullYear()} {settings.appName}. Seluruh hak cipta dilindungi.</span>

          {/* Theme Color Picker Strip in Footer */}
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <span className="text-[11px] font-semibold text-slate-500 mr-1 flex items-center gap-1">
              <Palette className="w-3.5 h-3.5 text-[#2563EB]" />
              <span>Tampilan:</span>
            </span>
            {CURATED_THEMES.map((t) => {
              const selected = themeMode === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setThemeMode(t.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold transition-all whitespace-nowrap ${
                    selected
                      ? 'bg-[#EFF6FF] border-blue-200 text-[#2563EB]'
                      : 'bg-slate-50 border-slate-200/80 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <span
                    className="w-3 h-3 rounded-full border border-slate-300/60"
                    style={{
                      background: `linear-gradient(135deg, ${t.swatches.canvas} 50%, ${t.swatches.accent} 50%)`,
                    }}
                  />
                  <span>{t.name}</span>
                  {selected && <Check className="w-3 h-3" />}
                </button>
              );
            })}
          </div>

          <span className="font-mono">v{settings.appVersion}</span>
        </div>
      </footer>

      {/* Floating WhatsApp Button */}
      {whatsapp && isSafeUrl(whatsapp) && (
        <a
          href={whatsapp}
          target="_blank"
          rel="noopener noreferrer"
          className="fixed bottom-5 right-5 z-40 bg-[#25D366] text-white w-12 h-12 rounded-full shadow-lg shadow-[#25D366]/25 hover:scale-105 hover:bg-[#20bd5a] transition-all flex items-center justify-center group"
          aria-label="WhatsApp Admin"
        >
          <FaWhatsapp className="w-6 h-6" />
          <span className="absolute right-full mr-3 bg-slate-900 text-white text-xs px-3 py-1.5 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none shadow-md hidden md:block">
            Hubungi Admin
          </span>
        </a>
      )}
    </div>
  );
};
