import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { FaWhatsapp } from 'react-icons/fa6';
import { ChevronDown, LayoutDashboard, Settings, LogOut, Menu, X, Mail, MapPin } from 'lucide-react';
import { useGlobalSettings } from '../hooks/useGlobalSettings';
import { isSafeUrl } from '../utils/security';
import { checkIsAuthenticated, clearUserAuthSession } from '../utils/auth';
import { getUserProfile, saveSelectedPlan } from '../utils/subscription';
import { LanguageToggle, useLanguage } from '../i18n';
import { BrandLogo } from './BrandLogo';
import { SocialIcons } from './SocialIcons';
import { DEFAULT_TAGLINE, useSiteSettings } from '../hooks/useSiteSettings';
import { preloadRoute } from '../utils/preloadRoutes';

export const LandingLayout: React.FC<{ children: React.ReactNode; hideFooter?: boolean }> = ({ children, hideFooter = false }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { settings } = useGlobalSettings();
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
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setShowDropdown(false); setMobileMenuOpen(false); }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => { document.removeEventListener('mousedown', handleClickOutside); document.removeEventListener('keydown', handleEscape); };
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
      data-user-theme="clean"
      data-theme-dark="false"
      data-accent="blue"
      className="min-h-screen landing-shell user-theme-scope bg-[#F4F7FC] text-slate-900 font-sans selection:bg-[#2563EB] selection:text-white flex flex-col antialiased transition-colors duration-200"
    >
      <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-[80] focus:bg-white focus:text-[#1D4ED8] focus:font-bold focus:px-4 focus:py-2 focus:rounded-xl focus:shadow-lg">
        Lewati ke konten utama
      </a>
      {/* Unified Top Navigation (Strict 3 Zones) */}
      <nav aria-label="Navigasi utama" className="border-b border-slate-200/80 bg-white/90 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex flex-nowrap justify-between h-16 items-center gap-2 sm:gap-3 min-w-0">
            {/* Brand Zone: logo + nama + jargon, ketuk ke halaman utama */}
            <BrandLogo to="/" appName={settings.appName} tagline={customTagline} hideTaglineOnMobile className="min-w-0" />

            {/* Center Navigation Links (5 links) */}
            <div className="hidden lg:flex lg:order-2 items-center gap-6 xl:gap-7 min-w-0">
              {navLinks.map((item) => {
                const active = location.pathname === item.to;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    aria-current={active ? 'page' : undefined}
                    onMouseEnter={() => preloadRoute(item.to)}
                    onFocus={() => preloadRoute(item.to)}
                    className={`inline-flex items-center min-h-[44px] text-sm font-semibold whitespace-nowrap transition-colors ${
                      active ? 'text-[#2563EB]' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </div>

            {/* Right Action Zone */}
            <div className="order-3 sm:order-2 lg:order-3 flex w-auto items-center justify-end gap-1.5 sm:gap-2.5 min-w-0 shrink">
              {/* Ubah bahasa selalu tampil di header, login maupun tidak, mobile dan desktop */}
              <LanguageToggle />
              {isAuth ? (
                <div className="relative" ref={dropdownRef}>
                  <button
                    type="button"
                    aria-haspopup="menu"
                    aria-expanded={showDropdown}
                    onClick={() => setShowDropdown(!showDropdown)}
                    onKeyDown={(e) => { if (e.key === 'Escape') setShowDropdown(false); }}
                    className="flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 transition-colors min-h-[40px] min-w-0 max-w-full"
                  >
                    <div className="flex flex-col items-end text-right min-w-0">
                      <span className="text-slate-900 text-xs sm:text-sm font-semibold truncate max-w-[72px] min-[430px]:max-w-[104px] sm:max-w-[150px] lg:max-w-[170px]">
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
                            <span className={`text-[13px] font-bold uppercase tracking-wider ${subColor}`}>
                              {subText}
                            </span>
                          );
                        })()}
                    </div>
                    <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>

                  {showDropdown && (
                    <div role="menu" className="absolute right-0 mt-2 w-52 bg-white border border-slate-200/90 rounded-2xl shadow-xl shadow-slate-900/10 py-1.5 z-50">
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
                    className="hidden sm:inline-flex items-center min-h-[44px] px-3 py-2 text-slate-600 hover:text-slate-900 transition-colors text-sm font-semibold whitespace-nowrap"
                  >
                    {t('nav.login')}
                  </Link>
                  <Link
                    to="/register?plan=free_trial" onClick={() => saveSelectedPlan('free_trial')}
                    className="hidden sm:inline-flex items-center bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-4 py-2.5 rounded-xl font-semibold text-sm transition-colors shadow-sm shadow-blue-600/20 whitespace-nowrap shrink-0"
                  >
                    {t('nav.trial')}
                  </Link>
                </>
              )}

              {/* Mobile Menu Toggle */}
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="lg:hidden inline-flex items-center justify-center w-11 h-11 shrink-0 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                aria-label={mobileMenuOpen ? "Tutup menu" : "Buka menu"}
                aria-expanded={mobileMenuOpen}
                aria-controls="mobile-nav-menu"
                onKeyDown={(e) => { if (e.key === 'Escape') setMobileMenuOpen(false); }}
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {/* Mobile Drawer */}
          {mobileMenuOpen && (
            <div id="mobile-nav-menu" className="lg:hidden pb-4 pt-2 border-t border-slate-100 space-y-1 animate-fadeIn">
              {navLinks.map((item) => {
                const active = location.pathname === item.to;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setMobileMenuOpen(false)}
                    onMouseEnter={() => preloadRoute(item.to)}
                    onFocus={() => preloadRoute(item.to)}
                    className={`flex items-center min-h-[44px] px-3 py-2.5 rounded-xl text-sm font-semibold ${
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
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center min-h-[44px] px-3 py-2.5 rounded-xl text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Kontak
              </Link>

              {!isAuth && (
                <div className="pt-2 flex items-center gap-2">
                  <Link
                    to="/login"
                    className="flex-1 text-center py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 font-semibold text-sm"
                  >
                    {t('nav.login')}
                  </Link>
                  <Link
                    to="/register?plan=free_trial" onClick={() => saveSelectedPlan('free_trial')}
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
      <main id="main-content" tabIndex={-1} className="flex-1 flex flex-col outline-none">{children}</main>

      {/* Unified Light Footer — omitted entirely on payment/checkout so the
          page stays focused (no Produk/Perusahaan/Legal columns). */}
      {!hideFooter && (
      <footer className="border-t border-slate-200/80 bg-white py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-2 md:grid-cols-4 gap-x-5 gap-y-6">
          <div className="col-span-2 min-w-0 md:col-span-1">
            <div className="mb-3">
              <BrandLogo to="/" appName={settings.appName} tagline={customTagline} />
            </div>
            <p className="max-w-none line-clamp-none break-words text-slate-500 text-sm leading-relaxed">
              <span>{`${(customTagline || t('brand.tagline')).replace(/[.,;:\s]+$/, "")}.`}</span>{" "}
              <span>Aplikasi keuangan pribadi untuk mengelola anggaran, tagihan, investasi, dan kekayaan bersih dengan rapi.</span>
            </p>
            <div className="mt-4 space-y-1.5 text-sm text-slate-500">
              <a href={`mailto:${site.contactEmail}`} className="flex min-w-0 items-center gap-2 break-all hover:text-[#2563EB] transition-colors">
                <Mail className="w-4 h-4 shrink-0" /> {site.contactEmail}
              </a>
              <div className="flex items-start gap-2 break-words">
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
              <li><Link to="/faq" className="hover:text-[#2563EB] transition-colors">Tanya Jawab</Link></li>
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

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-6 pt-5 border-t border-slate-100 flex flex-col md:flex-row items-center justify-between gap-2 text-center md:text-left text-[13px] leading-relaxed text-slate-600">
          <span className="min-w-0 break-words"><span>{`© ${new Date().getFullYear()} ${settings.appName || "Portal Uang"}.`}</span>{" "}<span>Seluruh hak cipta dilindungi.</span></span>

          <span className="shrink-0 font-mono text-slate-600">v{settings.appVersion}</span>
        </div>
      </footer>
      )}

      {/* Floating WhatsApp Button */}
      {whatsapp && isSafeUrl(whatsapp) && (
        <a
          href={whatsapp}
          target="_blank"
          rel="noopener noreferrer"
          className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] right-4 sm:right-5 z-30 bg-[#25D366] text-white w-11 h-11 sm:w-12 sm:h-12 rounded-full shadow-lg shadow-[#25D366]/25 hover:scale-105 hover:bg-[#20bd5a] transition-all flex items-center justify-center group"
          aria-label="WhatsApp Admin"
        >
          <FaWhatsapp className="w-6 h-6" />
          <span className="absolute right-full mr-3 bg-slate-900 text-white text-xs px-3 py-1.5 rounded-lg opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity whitespace-nowrap pointer-events-none shadow-md hidden md:block">
            Hubungi Admin
          </span>
        </a>
      )}
    </div>
  );
};
