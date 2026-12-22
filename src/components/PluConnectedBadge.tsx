import React from 'react';

interface PluConnectedBadgeProps {
  connected: boolean;
  configured?: boolean;
  size?: 'sm' | 'md';
  labelConnected?: string;
  labelDisconnected?: string;
  labelUnconfigured?: string;
}

export const PluConnectedBadge: React.FC<PluConnectedBadgeProps> = ({
  connected,
  configured = true,
  size = 'sm',
  labelConnected = 'CONNECTED',
  labelDisconnected = 'DISCONNECTED',
  labelUnconfigured = 'BELUM DIATUR',
}) => {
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
        <span className="min-w-0 break-words">{labelConnected}</span>
      </span>
    );
  }

  if (configured) {
    return (
      <span role="status" className={`${wrap} font-bold text-rose-400`}>
        <span aria-hidden="true" className={`inline-flex shrink-0 rounded-full ${dotSize} bg-rose-500 shadow-[0_0_6px_#f43f5e]`} />
        <span className="min-w-0 break-words">{labelDisconnected}</span>
      </span>
    );
  }

  return (
    <span role="status" className={`${wrap} font-semibold text-stone-400`}>
      <span aria-hidden="true" className={`inline-flex shrink-0 rounded-full ${dotSize} bg-stone-500`} />
      <span className="min-w-0 break-words">{labelUnconfigured}</span>
    </span>
  );
};
