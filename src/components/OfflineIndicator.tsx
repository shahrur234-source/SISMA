import React, { useEffect, useState } from 'react';
import { useNetworkGuard } from '../hooks/useOnlineStatus';
import { NetworkIssueSheet } from './NetworkIssueSheet';
import { useIsLaptopLayout } from './SharedUI';

export const OfflineIndicator: React.FC = () => {
  const { isBlocked, checking, recheck } = useNetworkGuard();
  const isLaptop = useIsLaptopLayout();
  const [retryHint, setRetryHint] = useState<string>('');

  useEffect(() => {
    if (!isBlocked) {
      setRetryHint('');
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
  }, [isBlocked]);

  if (!isBlocked) return null;

  const handleRetry = async () => {
    if (checking) return;
    setRetryHint('');
    const ok = await recheck();
    if (!ok) {
      setRetryHint('Koneksi belum stabil. Pastikan internet aktif lalu tekan OKE lagi.');
    }
  };

  return (
    <NetworkIssueSheet
      open
      isLaptop={isLaptop}
      checking={checking}
      hint={retryHint}
      onClose={() => void handleRetry()}
    />
  );
};
