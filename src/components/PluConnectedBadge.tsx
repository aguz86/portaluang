import React from 'react';

interface PluConnectedBadgeProps {
  connected: unknown;
  configured?: unknown;
  size?: string;
  labelConnected?: unknown;
  labelDisconnected?: unknown;
  labelUnconfigured?: unknown;
}

// Payload API rusak: "false"/0 tidak boleh truthy jadi CONNECTED palsu,
// tetapi bentuk sah lain ("1"/"001"/"yes"/"on"/"enabled"/"aktif"/
// fullwidth) juga tidak boleh terbaca putus palsu.
const strictTrue = (v: unknown): boolean => {
  if (v === true || v === 1) return true;
  if (typeof v !== 'string') return false;
  const t = v.normalize('NFKC')
    .replace(/[\u00AD\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
    .trim().toLowerCase().replace(/[\s_-]+/g, '');
  return ['true', '1', '001', 'yes', 'y', 'on', 'enabled', 'enable', 'active', 'aktif', 'connected', 'terhubung', 'configured', 'terkonfigurasi', 'ok'].includes(t);
};

function isEnglish(): boolean {
  try {
    const lang = document.documentElement.lang || localStorage.getItem('portaluang_language') || '';
    return /^en\b/i.test(lang.normalize('NFKC').trim());
  } catch {
    return false;
  }
}

const cleanLabel = (v: unknown, fallback: string): string => {
  const s = (typeof v === 'string' ? v : '')
    .normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F\u00AD\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const chars = [...s];
  return s ? (chars.length > 60 ? `${chars.slice(0, 59).join('')}…` : s) : fallback;
};

export const PluConnectedBadge: React.FC<PluConnectedBadgeProps> = ({
  connected: connectedProp,
  configured: configuredProp = true,
  size = 'sm',
  labelConnected: labelConnectedProp = 'CONNECTED',
  labelDisconnected: labelDisconnectedProp = 'DISCONNECTED',
  labelUnconfigured: labelUnconfiguredProp,
}) => {
  const configured = strictTrue(configuredProp);
  // Data korup configured=false + connected=true tidak boleh mengklaim
  // CONNECTED: belum diatur menang.
  const connected = configured && strictTrue(connectedProp);
  const labelConnected = cleanLabel(labelConnectedProp, 'CONNECTED');
  const labelDisconnected = cleanLabel(labelDisconnectedProp, 'DISCONNECTED');
  const labelUnconfigured = cleanLabel(labelUnconfiguredProp, isEnglish() ? 'NOT CONFIGURED' : 'BELUM DIATUR');
  const isMd = typeof size === 'string' && size.normalize('NFKC').trim().toLowerCase() === 'md';
  const dotSize = isMd ? 'w-2.5 h-2.5' : 'w-2 h-2';
  const textSize = isMd ? 'text-xs' : 'text-[11px]';
  // Label panjang dari pemanggil tidak lagi mendorong layout admin
  // keluar layar 360px; perubahan status diumumkan screen reader.
  const wrap = `inline-flex max-w-full min-w-0 items-center gap-2 tracking-wider uppercase ${textSize}`;

  if (connected) {
    return (
      <span role="status" className={`${wrap} font-bold text-emerald-400`}>
        <span aria-hidden="true" className={`relative flex shrink-0 ${dotSize}`}>
          <span className="animate-ping motion-reduce:animate-none absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
          <span className={`relative inline-flex rounded-full ${dotSize} bg-emerald-400 shadow-[0_0_8px_#34d399]`} />
        </span>
        <span className="min-w-0 break-words [overflow-wrap:anywhere]">{labelConnected}</span>
      </span>
    );
  }

  if (configured) {
    return (
      <span role="status" className={`${wrap} font-bold text-rose-400`}>
        <span aria-hidden="true" className={`inline-flex shrink-0 rounded-full ${dotSize} bg-rose-500 shadow-[0_0_6px_#f43f5e]`} />
        <span className="min-w-0 break-words [overflow-wrap:anywhere]">{labelDisconnected}</span>
      </span>
    );
  }

  return (
    <span role="status" className={`${wrap} font-semibold text-stone-400`}>
      <span aria-hidden="true" className={`inline-flex shrink-0 rounded-full ${dotSize} bg-stone-500`} />
      <span className="min-w-0 break-words [overflow-wrap:anywhere]">{labelUnconfigured}</span>
    </span>
  );
};
