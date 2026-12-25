import React, { useEffect, useState } from 'react';
import { Download, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { isAnyNativeApp } from '../utils/nativePushHelper';

interface PWAInstallButtonProps {
  variant?: 'header' | 'card' | 'login';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'card' }) => {
  const { isInstallable, isInstalled, isIOS, isIOSSafari, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [hasApkLink, setHasApkLink] = useState(false);

  const isNative = isAnyNativeApp();
  const isAndroidBrowser =
    !isNative &&
    !isIOS &&
    typeof navigator !== 'undefined' &&
    /android/i.test(navigator.userAgent);

  useEffect(() => {
    if (isNative || isIOS || variant === 'login') return;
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
  }, [isNative, isIOS, variant]);

  if (isNative || isInstalled) {
    return null;
  }

  const getButtonClass = (tone: 'primary' | 'apk' | 'ios') => {
    if (variant === 'header') {
      return 'inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white bg-white/15 hover:bg-white/25 border border-white/25 rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer';
    }
    if (variant === 'login') {
      if (tone === 'apk') {
        return 'inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#007a42] bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-full transition-colors cursor-pointer';
      }
      return 'inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#08549d] bg-blue-50/90 hover:bg-blue-100 border border-blue-200/80 rounded-full transition-colors cursor-pointer';
    }
    if (tone === 'apk') {
      return 'inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm transition-colors';
    }
    if (tone === 'ios') {
      return 'inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0f72c3] bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-sm transition-colors cursor-pointer';
    }
    return 'inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-sm transition-colors cursor-pointer';
  };

  if (variant !== 'login' && hasApkLink && (isAndroidBrowser || !isInstallable)) {
    return (
      <div className="inline-flex items-center justify-center gap-1.5 shrink-0 flex-wrap">
        <a
          href="/SISMA.apk"
          download="SISMA.apk"
          className={getButtonClass('apk')}
        >
          <Smartphone className="w-3.5 h-3.5 shrink-0" />
          <span>Unduh APK</span>
        </a>
        {isInstallable && (
          <button
            type="button"
            onClick={() => void install()}
            className={getButtonClass('primary')}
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
        className={getButtonClass('primary')}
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
          className={getButtonClass('ios')}
        >
          <Share className="w-3.5 h-3.5 shrink-0" />
          <span>{variant === 'login' ? 'Pasang Aplikasi di iPhone' : 'Pasang di iPhone / iPad'}</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-[2px] modal-safe-pad animate-sisma-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl border border-slate-200 text-slate-800 animate-sisma-sheet-up sm:animate-sisma-page-enter"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <img
                    src="/apple-touch-icon.png?v=3"
                    alt="Ikon SISMA"
                    className="w-10 h-10 rounded-xl shadow-xs shrink-0 border border-slate-200"
                  />
                  <div>
                    <h3 id="ios-install-title" className="text-sm font-bold text-[#222d32] leading-tight">
                      Pasang SISMA di iPhone / iPad
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Tampil layar penuh seperti aplikasi asli
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Tutup panduan"
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-full transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {!isIOSSafari && (
                <div className="mt-3.5 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11.5px] text-amber-800 leading-relaxed">
                  Untuk hasil terbaik di iPhone, pastikan Anda membuka halaman ini melalui browser <strong>Safari</strong> (atau gunakan tombol Bagikan di kanan atas bilah alamat browser ini).
                </div>
              )}

              <div className="mt-4 space-y-2.5">
                <div className="flex items-start gap-3 rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                  <div className="w-8 h-8 rounded-lg bg-[#08549d]/10 text-[#08549d] flex items-center justify-center shrink-0">
                    <Share className="w-4 h-4" />
                  </div>
                  <div className="text-xs text-slate-700 leading-relaxed">
                    <span className="font-bold text-[#222d32]">1. Ketuk tombol Bagikan</span>
                    <p className="text-[11.5px] text-slate-600 mt-0.5">
                      {isIOSSafari
                        ? 'Ada di bilah bawah Safari (ikon kotak dengan panah ke atas).'
                        : 'Ikon kotak dengan panah ke atas di bilah navigasi browser.'}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3 rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                  <div className="w-8 h-8 rounded-lg bg-[#08549d]/10 text-[#08549d] flex items-center justify-center shrink-0">
                    <PlusSquare className="w-4 h-4" />
                  </div>
                  <div className="text-xs text-slate-700 leading-relaxed">
                    <span className="font-bold text-[#222d32]">2. Pilih Tambah ke Layar Utama</span>
                    <p className="text-[11.5px] text-slate-600 mt-0.5">
                      Gulir menu ke bawah, ketuk <strong>Tambah ke Layar Utama</strong>, lalu ketuk <strong>Tambah</strong>.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3 rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                  <div className="w-8 h-8 rounded-lg bg-emerald-50 text-[#008d4c] flex items-center justify-center shrink-0">
                    <Smartphone className="w-4 h-4" />
                  </div>
                  <div className="text-xs text-slate-700 leading-relaxed">
                    <span className="font-bold text-[#222d32]">3. Buka SISMA dari Layar Utama</span>
                    <p className="text-[11.5px] text-slate-600 mt-0.5">
                      SISMA akan berjalan layar penuh dan mendukung notifikasi di iPhone.
                    </p>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full rounded-xl bg-[#08549d] hover:bg-[#06407a] py-2.5 text-xs font-semibold text-white transition-colors cursor-pointer"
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
