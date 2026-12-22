import React, { Component, ErrorInfo, ReactNode } from 'react';
import { getStoredLanguage, languageScope } from '../i18n';

interface Props {
  children?: ReactNode;
}

interface State {
  hasError: boolean;
}

const FONT = '"Microsoft YaHei", "Microsoft YaHei UI", ui-sans-serif, system-ui, sans-serif';

export class ErrorBoundary extends Component<Props, State> {
  public state: State = { hasError: false };

  public static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error:', error, errorInfo);
    // Catat ke menu Log admin (pesan saja, tanpa stack/secret, dibatasi server).
    try {
      fetch('/api/client-error', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({
          page: window.location.pathname,
          message: `ErrorBoundary: ${String(error?.message || 'render error').slice(0, 400)}`,
        }),
      }).catch(() => {});
    } catch { /* abaikan */ }
    if (/dynamically imported module|Loading chunk|Failed to fetch/i.test(error.message)) {
      try {
        const key = 'chunk-reload-at';
        const last = Number(sessionStorage.getItem(key) || 0);
        if (Date.now() - last > 30000) {
          sessionStorage.setItem(key, String(Date.now()));
          window.location.reload();
        }
      } catch { /* abaikan */ }
    }
  }

  public render() {
    if (this.state.hasError) {
      const en = getStoredLanguage(languageScope(window.location.pathname)) === 'en';
      const btn: React.CSSProperties = {
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        minHeight: '44px', padding: '10px 20px', borderRadius: '12px',
        fontWeight: 700, fontSize: '15px', textDecoration: 'none', cursor: 'pointer',
      };
      return (
        <div
          role="alert"
          style={{
            minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: '20px', backgroundColor: '#EFF6FF', fontFamily: FONT,
          }}
        >
          <div style={{
            maxWidth: '420px', width: '100%', backgroundColor: '#FFFFFF', borderRadius: '20px',
            border: '1px solid #DBEAFE', padding: '28px 24px', textAlign: 'center',
            boxShadow: '0 10px 30px rgba(37, 99, 235, 0.10)',
          }}>
            <h1 style={{ fontSize: '22px', fontWeight: 800, color: '#0F172A', margin: '0 0 10px' }}>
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
