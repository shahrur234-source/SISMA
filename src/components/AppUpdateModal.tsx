import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Fingerprint, Loader2, ShieldCheck } from 'lucide-react';
import {
  LATEST_APK_RELEASE_NOTES,
  LATEST_APK_VERSION_CODE,
  LATEST_APK_VERSION_NAME,
} from '../constants/appRelease';
import {
  downloadAndInstallNativeApk,
  getNativeAppInfo,
  isNativeAndroidApp,
  onApkDownloadProgress,
  openExternalBrowser,
} from '../utils/nativePushHelper';

interface RemoteUpdateInfo {
  versionCode: number;
  versionName: string;
  releaseNotes: string;
  apkUrl: string | null;
  hasApkLink: boolean;
  shortUrl: string;
}

declare global {
  interface Window {
    __sismaHandleBackPress?: () => boolean;
  }
}

export const AppUpdateModal: React.FC = () => {
  const [visible, setVisible] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<RemoteUpdateInfo>({
    versionCode: LATEST_APK_VERSION_CODE,
    versionName: LATEST_APK_VERSION_NAME,
    releaseNotes: LATEST_APK_RELEASE_NOTES,
    apkUrl: null,
    hasApkLink: false,
    shortUrl: '/SISMA.apk',
  });
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const checkUpdate = useCallback(async () => {
    if (!isNativeAndroidApp()) return;

    const appInfo = await getNativeAppInfo();
    if (appInfo.pluginMissing || appInfo.versionCode < LATEST_APK_VERSION_CODE) {
      setVisible(true);
    }

    let remote: RemoteUpdateInfo = {
      versionCode: LATEST_APK_VERSION_CODE,
      versionName: LATEST_APK_VERSION_NAME,
      releaseNotes: LATEST_APK_RELEASE_NOTES,
      apkUrl: null,
      hasApkLink: false,
      shortUrl: '/SISMA.apk',
    };

    try {
      const res = await fetch(`/api/app/update-info?t=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache, no-store, must-revalidate' },
      });
      if (res.ok) {
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const data = (await res.json()) as Partial<RemoteUpdateInfo>;
          remote = {
            versionCode:
              typeof data.versionCode === 'number' && data.versionCode > 0
                ? data.versionCode
                : LATEST_APK_VERSION_CODE,
            versionName:
              typeof data.versionName === 'string' && data.versionName.trim()
                ? data.versionName.trim()
                : LATEST_APK_VERSION_NAME,
            releaseNotes:
              typeof data.releaseNotes === 'string' && data.releaseNotes.trim()
                ? data.releaseNotes.trim()
                : LATEST_APK_RELEASE_NOTES,
            apkUrl: typeof data.apkUrl === 'string' && data.apkUrl.trim() ? data.apkUrl.trim() : null,
            hasApkLink: Boolean(data.hasApkLink && data.apkUrl),
            shortUrl: typeof data.shortUrl === 'string' && data.shortUrl ? data.shortUrl : '/SISMA.apk',
          };
        }
      }
    } catch {
      // Keep bundled defaults when offline/unreachable
    }

    setUpdateInfo(remote);

    const needsUpdate = appInfo.pluginMissing || appInfo.versionCode < remote.versionCode;
    setVisible(needsUpdate);
  }, []);

  useEffect(() => {
    if (!isNativeAndroidApp()) return;
    void checkUpdate();

    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        void checkUpdate();
      }
    };
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('online', handleResume);
    return () => {
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('online', handleResume);
    };
  }, [checkUpdate]);

  // Listen to native APK download progress events
  useEffect(() => {
    if (!visible || !isNativeAndroidApp()) return;
    let cleanup: (() => void) | null = null;
    let active = true;
    void onApkDownloadProgress((data) => {
      if (!active) return;
      setProgress(data.percent);
      setStatusMessage(`Mengunduh pembaruan... ${data.percent}%`);
    }).then((fn) => {
      if (active) {
        cleanup = fn;
      } else if (fn) {
        fn();
      }
    });
    return () => {
      active = false;
      if (cleanup) cleanup();
    };
  }, [visible]);

  // Lock Android hardware back button, Escape/Tab focus, and body scroll while mandatory update popup is shown
  useEffect(() => {
    if (!visible) return;
    const prevHandler = window.__sismaHandleBackPress;
    const prevOverflow = document.body.style.overflow;
    const prevTouchAction = document.body.style.touchAction;
    document.body.style.overflow = 'hidden';
    document.body.style.touchAction = 'none';
    window.__sismaHandleBackPress = () => true;
    const blockKeys = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', blockKeys, true);
    return () => {
      window.__sismaHandleBackPress = prevHandler;
      document.body.style.overflow = prevOverflow;
      document.body.style.touchAction = prevTouchAction;
      window.removeEventListener('keydown', blockKeys, true);
    };
  }, [visible]);

  const handleUpdateClick = async () => {
    if (downloading) return;
    setErrorMessage(null);
    setStatusMessage('Menyiapkan unduhan pembaruan...');
    setDownloading(true);
    setProgress(null);

    try {
      let targetUrl = updateInfo.apkUrl;
      if (!targetUrl) {
        try {
          const res = await fetch(`/api/app/update-info?t=${Date.now()}`, { cache: 'no-store' });
          if (res.ok) {
            const data = (await res.json()) as Partial<RemoteUpdateInfo>;
            if (typeof data.apkUrl === 'string' && data.apkUrl.startsWith('https://')) {
              targetUrl = data.apkUrl.trim();
              setUpdateInfo((prev) => ({
                ...prev,
                apkUrl: targetUrl,
                hasApkLink: true,
              }));
            }
          }
        } catch {
          // ignore network error
        }
      }

      if (!targetUrl) {
        setDownloading(false);
        setStatusMessage(null);
        setErrorMessage(
          'Tautan file SISMA.apk terbaru belum diatur oleh admin server. Hubungi pengurus untuk mengaktifkan tautan unduhan APK.'
        );
        return;
      }

      const nativeRes = await downloadAndInstallNativeApk(targetUrl);
      if (!nativeRes.pluginMissing) {
        setDownloading(false);
        if (nativeRes.started) {
          setProgress(100);
          setStatusMessage(
            'Paket pembaruan siap. Pilih "Perbarui" pada layar instalasi Android untuk menimpa aplikasi sebelumnya.'
          );
          return;
        }
        setProgress(null);
        setStatusMessage(null);
        setErrorMessage(
          nativeRes.message || 'Gagal mengunduh pembaruan. Pastikan koneksi internet aktif lalu coba lagi.'
        );
        return;
      }

      // Fallback for older APK builds without native in-app installer
      const opened = await openExternalBrowser(targetUrl);
      setDownloading(false);
      if (opened) {
        setStatusMessage(
          'Mengunduh pembaruan melalui browser. Setelah selesai, buka file SISMA.apk lalu pilih "Perbarui" untuk menimpa aplikasi lama.'
        );
      } else {
        window.location.href = targetUrl;
      }
    } catch {
      setDownloading(false);
      setProgress(null);
      setStatusMessage(null);
      setErrorMessage('Terjadi kesalahan saat memulai pembaruan. Periksa koneksi internet lalu coba lagi.');
    }
  };

  if (!visible) return null;

  const modalContent = (
    <div
      className="fixed inset-0 z-[99999] flex items-center justify-center bg-gradient-to-b from-[#0b5696] via-[#0f72c3] to-[#0a467a] px-4 select-none touch-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sisma-update-title"
    >
      <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl overflow-hidden border border-white/20">
        {/* Header */}
        <div className="bg-gradient-to-br from-[#0f74c7] to-[#0b5696] px-6 pt-6 pb-5 text-center text-white">
          <div className="w-14 h-14 mx-auto mb-3 rounded-2xl bg-white/15 flex items-center justify-center ring-1 ring-white/25">
            <Download className="w-7 h-7 text-white" />
          </div>
          <h2 id="sisma-update-title" className="text-lg font-bold tracking-tight">
            Pembaruan Tersedia
          </h2>
          <p className="mt-1 text-xs font-medium text-sky-100">
            Versi terbaru {updateInfo.versionName}
          </p>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-4">
          <p className="text-xs text-slate-600 text-center leading-relaxed">
            Harap perbarui aplikasi SISMA ke versi terbaru agar seluruh fitur keamanan dan stabilitas berjalan optimal. Data Anda tetap aman saat pembaruan menimpa aplikasi sebelumnya.
          </p>

          {/* Feature notes box */}
          <div className="rounded-xl bg-sky-50 border border-sky-200/80 p-3.5 space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[#0f72c3]">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>Fitur Baru</span>
            </div>
            <div className="flex items-start gap-2 text-xs font-semibold text-slate-800 leading-relaxed">
              <Fingerprint className="w-4 h-4 text-[#0f72c3] shrink-0 mt-0.5" />
              <span>{updateInfo.releaseNotes}</span>
            </div>
          </div>

          {/* Progress bar */}
          {downloading && (
            <div className="space-y-1.5">
              <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full bg-[#0f72c3] transition-all duration-200 ${
                    progress === null
                      ? 'w-1/2 animate-pulse'
                      : progress >= 100
                        ? 'w-full'
                        : progress >= 90
                          ? 'w-11/12'
                          : progress >= 80
                            ? 'w-4/5'
                            : progress >= 75
                              ? 'w-3/4'
                              : progress >= 66
                                ? 'w-2/3'
                                : progress >= 50
                                  ? 'w-1/2'
                                  : progress >= 33
                                    ? 'w-1/3'
                                    : progress >= 25
                                      ? 'w-1/4'
                                      : progress >= 10
                                        ? 'w-[10%]'
                                        : 'w-[4%]'
                  }`}
                />
              </div>
              {statusMessage && (
                <p className="text-[11px] font-medium text-[#0f72c3] text-center">
                  {statusMessage}
                </p>
              )}
            </div>
          )}

          {!downloading && statusMessage && (
            <p className="text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 text-center leading-relaxed">
              {statusMessage}
            </p>
          )}

          {errorMessage && (
            <p className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-center leading-relaxed">
              {errorMessage}
            </p>
          )}

          <button
            type="button"
            onClick={() => void handleUpdateClick()}
            disabled={downloading}
            className="w-full h-12 rounded-xl bg-[#0f72c3] hover:bg-[#0c5da1] active:scale-[0.99] disabled:opacity-70 text-white text-sm font-bold shadow-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            {downloading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Mengunduh...</span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                <span>Perbarui</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
