import React, { useEffect, useState } from 'react';
import { WifiOff, RefreshCw } from 'lucide-react';
import { useNetworkGuard } from '../hooks/useOnlineStatus';
import { NetworkIssueSheet } from './NetworkIssueSheet';
import { useIsLaptopLayout } from './SharedUI';

interface OfflineIndicatorProps {
  allowDismiss?: boolean;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({ allowDismiss = false }) => {
  const { isBlocked, checking, recheck } = useNetworkGuard();
  const isLaptop = useIsLaptopLayout();
  const [retryHint, setRetryHint] = useState<string>('');
  const [dismissed, setDismissed] = useState<boolean>(false);

  useEffect(() => {
    if (!isBlocked) {
      setRetryHint('');
      setDismissed(false);
    }
  }, [isBlocked]);

  const showModal = isBlocked && !(allowDismiss && dismissed);

  useEffect(() => {
    if (!showModal) {
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const blockBack = (e: PopStateEvent) => {
      e.preventDefault();
    };
    window.addEventListener('popstate', blockBack);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('popstate', blockBack);
    };
  }, [showModal]);

  if (!isBlocked) return null;

  const handleRetry = async () => {
    if (checking) return;
    setRetryHint('');
    const ok = await recheck();
    if (!ok) {
      if (allowDismiss) {
        setDismissed(true);
      } else {
        setRetryHint('Koneksi belum stabil. Pastikan internet aktif lalu tekan OKE lagi.');
      }
    }
  };

  if (allowDismiss && dismissed) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed top-[calc(var(--safe-top)+0.625rem)] left-3 right-3 z-[150] max-w-md mx-auto rounded-xl border border-amber-200 bg-amber-50/95 backdrop-blur-sm px-3.5 py-2.5 shadow-lg flex items-center justify-between gap-2.5"
      >
        <button
          type="button"
          onClick={() => setDismissed(false)}
          className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
        >
          <span className="shrink-0 w-7 h-7 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center">
            <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span className="block text-[12px] font-bold text-amber-950 leading-tight truncate">
              Koneksi internet tidak stabil
            </span>
            <span className="block text-[11px] text-amber-800/90 leading-tight truncate">
              Periksa Wifi / Paket Data Anda
            </span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => void handleRetry()}
          disabled={checking}
          className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-[11.5px] font-semibold px-2.5 py-1.5 transition-colors cursor-pointer whitespace-nowrap"
        >
          <RefreshCw className={`w-3 h-3 ${checking ? 'animate-spin' : ''}`} aria-hidden="true" />
          {checking ? 'Cek...' : 'Coba Lagi'}
        </button>
      </div>
    );
  }

  return (
    <NetworkIssueSheet
      open
      isLaptop={isLaptop}
      checking={checking}
      hint={
        allowDismiss
          ? 'Anda tetap bisa melihat halaman login. Tekan OKE untuk melanjutkan.'
          : retryHint
      }
      onClose={() => void handleRetry()}
    />
  );
};
