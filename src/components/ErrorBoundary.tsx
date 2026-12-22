import React, { Component, ErrorInfo, ReactNode } from 'react';
import { getStoredLanguage, languageScope } from '../i18n';
import { maskClientErrorPage, sanitizeClientErrorMessage } from '../utils/clientErrorLog';

interface Props {
  children?: ReactNode;
}

interface State {
  hasError: boolean;
}

const FONT = '"Microsoft YaHei", "Microsoft YaHei UI", ui-sans-serif, system-ui, sans-serif';

// Kegagalan memuat chunk sesudah deploy baru (semua browser): muat ulang
// sekali agar index.html + aset terbaru terambil, bukan layar error.
// Pola lama hanya Chrome/Firefox; Safari ("Importing a module script
// failed"), Vite preload CSS, dan ChunkLoadError dulu tidak tertangkap.
const CHUNK_ERROR =
  /dynamically imported module|loading chunk|chunkloaderror|importing a module script failed|unable to preload css|failed to fetch/i;

// Error jinak yang tidak menunjukkan halaman rusak; jangan penuhi
// menu Log admin (selaras clientErrorLog).
const isBenign = (message: string): boolean =>
  /^ResizeObserver loop/i.test(message) || message === 'Script error.';

// Nilai yang dilempar tidak selalu Error (string/null/objek): dulu
// error.message pada null melempar lagi di dalam componentDidCatch dan
// objek tampil "[object Object]" di Log admin.
export const errorBoundaryText = (error: unknown): string => {
  if (error == null) return 'render error';
  if (typeof error === 'string') return error || 'render error';
  const anyError = error as { name?: unknown; message?: unknown };
  if (typeof anyError.message === 'string' && anyError.message) {
    return typeof anyError.name === 'string' && anyError.name && anyError.name !== 'Error'
      ? `${anyError.name}: ${anyError.message}`
      : anyError.message;
  }
  try {
    const json = JSON.stringify(error);
    if (json && json !== '{}') return json;
  } catch { /* sirkular: jatuh ke String() */ }
  const text = String(error);
  return text && text !== '[object Object]' ? text : 'render error';
};

// Satu error yang sama bisa tertangkap beberapa boundary/remount;
// kirim sekali saja per halaman+pesan agar Log admin tidak banjir.
const reported = new Set<string>();

export const shouldReportBoundaryError = (page: string, message: string): boolean => {
  if (isBenign(message)) return false;
  const key = `${page}\n${message}`;
  if (reported.has(key)) return false;
  if (reported.size >= 20) return false;
  reported.add(key);
  return true;
};

// Timestamp reload terakhir bisa korup (bukan angka) atau dari masa
// depan (jam perangkat berubah): dulu NaN/masa depan membuat selisih
// tidak pernah > 30 detik sehingga auto-reload chunk mati selamanya
// di sesi itu. Nilai tidak masuk akal diperlakukan sebagai belum ada.
export const chunkReloadDue = (raw: string | null, now: number): boolean => {
  const last = Number(raw);
  if (!Number.isFinite(last) || last <= 0 || last > now) return true;
  return now - last > 30000;
};

export class ErrorBoundary extends Component<Props, State> {
  public state: State = { hasError: false };

  private headingRef = React.createRef<HTMLHeadingElement>();

  public static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error:', error, errorInfo);
    const message = errorBoundaryText(error);
    // Catat ke menu Log admin dengan penyamaran yang sama seperti
    // clientErrorLog: dulu path + pesan mentah dikirim apa adanya,
    // sehingga token di path tautan verifikasi/reset dan secret di
    // pesan error ikut tercatat di Log admin.
    try {
      const page = maskClientErrorPage(window.location.pathname);
      const clean = sanitizeClientErrorMessage(`ErrorBoundary: ${message}`);
      if (shouldReportBoundaryError(page, clean)) {
        fetch('/api/client-error', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          keepalive: true,
          body: JSON.stringify({ page, message: clean }),
        }).catch(() => {});
      }
    } catch { /* abaikan */ }
    if (CHUNK_ERROR.test(message)) {
      try {
        const key = 'chunk-reload-at';
        if (chunkReloadDue(sessionStorage.getItem(key), Date.now())) {
          // Tulis penanda dulu; bila storage tidak bisa ditulis
          // (mode privat), jangan reload agar tidak berputar.
          sessionStorage.setItem(key, String(Date.now()));
          window.location.reload();
        }
      } catch { /* abaikan */ }
    }
  }

  public componentDidUpdate(_prevProps: Props, prevState: State) {
    // Pindahkan fokus ke judul agar pembaca layar/keyboard langsung
    // tahu halaman berganti jadi layar error.
    if (!prevState.hasError && this.state.hasError) {
      try { this.headingRef.current?.focus(); } catch { /* abaikan */ }
    }
  }

  public render() {
    if (this.state.hasError) {
      let en = false;
      try {
        en = getStoredLanguage(languageScope(window.location.pathname)) === 'en';
      } catch { /* bahasa bawaan Indonesia */ }
      const btn: React.CSSProperties = {
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        minHeight: '44px', padding: '10px 20px', borderRadius: '12px',
        fontWeight: 700, fontSize: '15px', textDecoration: 'none', cursor: 'pointer',
        boxSizing: 'border-box', flex: '1 1 140px', minWidth: 0,
      };
      return (
        <div
          role="alert"
          style={{
            // boxSizing wajib inline: layar ini bisa tampil justru saat
            // CSS global gagal dimuat, dan width 100% + padding tanpa
            // border-box meluber di HP sempit.
            boxSizing: 'border-box',
            minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center',
            paddingTop: 'max(20px, env(safe-area-inset-top))',
            paddingBottom: 'max(20px, env(safe-area-inset-bottom))',
            paddingLeft: 'max(20px, env(safe-area-inset-left))',
            paddingRight: 'max(20px, env(safe-area-inset-right))',
            backgroundColor: '#EFF6FF', fontFamily: FONT,
          }}
        >
          <div style={{
            boxSizing: 'border-box', minWidth: 0, overflowWrap: 'anywhere',
            maxWidth: '420px', width: '100%', backgroundColor: '#FFFFFF', borderRadius: '20px',
            border: '1px solid #DBEAFE', padding: '28px 24px', textAlign: 'center',
            boxShadow: '0 10px 30px rgba(37, 99, 235, 0.10)',
          }}>
            <h1
              ref={this.headingRef}
              tabIndex={-1}
              style={{ fontSize: '22px', fontWeight: 800, color: '#0F172A', margin: '0 0 10px', outline: 'none' }}
            >
              {en ? 'Something went wrong' : 'Ada yang tidak beres'}
            </h1>
            <p style={{ fontSize: '15px', lineHeight: 1.6, color: '#475569', margin: '0 0 22px' }}>
              {en
                ? 'This page hit an error and could not be shown. Your data is safe. Please reload the page or go back to the home page.'
                : 'Halaman ini mengalami error dan tidak bisa ditampilkan. Data kamu aman. Silakan muat ulang halaman atau kembali ke beranda.'}
            </p>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center' }}>
              <button
                type="button"
                onClick={() => window.location.reload()}
                style={{ ...btn, border: 'none', backgroundColor: '#2563EB', color: '#FFFFFF' }}
              >
                {en ? 'Reload page' : 'Muat ulang'}
              </button>
              <a
                href="/"
                style={{ ...btn, border: '1px solid #BFDBFE', backgroundColor: '#FFFFFF', color: '#1D4ED8' }}
              >
                {en ? 'Back to home' : 'Kembali ke beranda'}
              </a>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
