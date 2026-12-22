import React from 'react';

interface PluConnectedBadgeProps {
  connected: boolean;
  configured?: boolean;
  size?: 'sm' | 'md';
  labelConnected?: string;
  labelDisconnected?: string;
  labelUnconfigured?: string;
}

// Payload API rusak: "false"/0 tidak boleh truthy jadi CONNECTED palsu.
const strictTrue = (v: unknown): boolean =>
  v === true || v === 1 || (typeof v === 'string' && v.normalize('NFKC').replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '').trim().toLowerCase() === 'true');

const cleanLabel = (v: unknown, fallback: string): string => {
  const s = (typeof v === 'string' ? v : '')
    .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s ? [...s].slice(0, 60).join('') : fallback;
};

export const PluConnectedBadge: React.FC<PluConnectedBadgeProps> = ({
  connected: connectedProp,
  configured: configuredProp = true,
  size = 'sm',
  labelConnected: labelConnectedProp = 'CONNECTED',
  labelDisconnected: labelDisconnectedProp = 'DISCONNECTED',
  labelUnconfigured: labelUnconfiguredProp = 'BELUM DIATUR',
}) => {
  const connected = strictTrue(connectedProp);
  const configured = strictTrue(configuredProp);
  const labelConnected = cleanLabel(labelConnectedProp, 'CONNECTED');
  const labelDisconnected = cleanLabel(labelDisconnectedProp, 'DISCONNECTED');
  const labelUnconfigured = cleanLabel(labelUnconfiguredProp, 'BELUM DIATUR');
  const dotSize = size === 'md' ? 'w-2.5 h-2.5' : 'w-2 h-2';
  const textSize = size === 'md' ? 'text-xs' : 'text-[11px]';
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
