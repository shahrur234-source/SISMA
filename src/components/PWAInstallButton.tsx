import React, { useEffect, useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { isAnyNativeApp } from '../utils/nativePushHelper';

interface PWAInstallButtonProps {
  variant?: 'header' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'card' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [hasApkLink, setHasApkLink] = useState(false);

  const isNative = isAnyNativeApp();
  const isAndroidBrowser =
    !isNative &&
    !isIOS &&
    typeof navigator !== 'undefined' &&
    /android/i.test(navigator.userAgent);

  useEffect(() => {
    if (isNative || isIOS) return;
    let cancelled = false;
    void fetch('/api/push/apk-link', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { url?: string | null } | null) => {
        if (!cancelled && typeof data?.url === 'string' && data.url.startsWith('https://')) {
          setHasApkLink(true);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isNative, isIOS]);

  if (isNative || isInstalled) {
    return null;
  }

  if (hasApkLink && (isAndroidBrowser || !isInstallable)) {
    return (
      <div className="inline-flex items-center gap-1.5 shrink-0">
        <a
          href="/SISMA.apk"
          download="SISMA.apk"
          className={
            variant === 'header'
              ? 'inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white bg-white/15 hover:bg-white/25 border border-white/25 rounded-sm transition-colors whitespace-nowrap shrink-0'
              : 'inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm transition-colors'
          }
        >
          <Smartphone className="w-3.5 h-3.5 shrink-0" />
          <span>Unduh APK</span>
        </a>
        {isInstallable && (
          <button
            type="button"
            onClick={() => void install()}
            className={
              variant === 'header'
                ? 'inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white bg-white/15 hover:bg-white/25 border border-white/25 rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer'
                : 'inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-sm transition-colors cursor-pointer'
            }
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>Pasang Web</span>
          </button>
        )}
      </div>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={
          variant === 'header'
            ? 'inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white bg-white/15 hover:bg-white/25 border border-white/25 rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer'
            : 'inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-sm transition-colors cursor-pointer'
        }
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>Pasang Aplikasi</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            variant === 'header'
              ? 'inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white bg-white/15 hover:bg-white/25 border border-white/25 rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer'
              : 'inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0f72c3] bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-sm transition-colors cursor-pointer'
          }
        >
          <Share className="w-3.5 h-3.5 shrink-0" />
          <span>Pasang di iPhone / iPad</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 modal-safe-pad"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="w-full max-w-sm rounded-lg bg-white p-5 shadow-xl border border-slate-200 text-slate-800">
              <div className="flex items-center justify-between">
                <h3 id="ios-install-title" className="text-sm font-bold text-[#222d32]">
                  Pasang SISMA di iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Tutup panduan"
                  className="p-1 text-slate-400 hover:text-slate-600 rounded"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="mt-3 space-y-2 text-xs text-slate-600 list-decimal list-inside leading-relaxed">
                <li>
                  Ketuk tombol <strong>Bagikan (Share)</strong> di bilah bawah Safari.
                </li>
                <li>
                  Gulir ke bawah lalu pilih <strong>Tambah ke Layar Utama (Add to Home Screen)</strong>.
                </li>
                <li>
                  Buka kembali SISMA dari ikon di Layar Utama agar notifikasi latar belakang dapat diaktifkan.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full rounded-sm bg-[#0f72c3] py-2 text-xs font-semibold text-white hover:bg-[#0c5da1] transition-colors cursor-pointer"
              >
                Mengerti
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
