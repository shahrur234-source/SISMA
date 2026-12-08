import React, { useEffect, useState } from 'react';
import { Bell, CheckCircle2, X } from 'lucide-react';
import { isAnyNativeApp } from '../utils/nativePushHelper';
import { syncGrantedPushSubscription } from '../utils/pushHelper';

const NOTIF_PROMPT_DONE_KEY = 'sisma_notif_prompt_done_v1';

interface FirstInstallNotificationPromptProps {
  userLabel?: string;
  userEmail?: string;
  userName?: string;
}

export const FirstInstallNotificationPrompt: React.FC<
  FirstInstallNotificationPromptProps
> = ({ userLabel, userEmail, userName }) => {
  const [open, setOpen] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (isAnyNativeApp()) return;
    if (
      !('Notification' in window) ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window)
    ) {
      return;
    }

    // Jika izin sudah pernah diberikan, langsung sinkronkan langganan push secara otomatis
    if (Notification.permission === 'granted') {
      void syncGrantedPushSubscription(userLabel, userEmail, userName);
      return;
    }

    // Jika izin sudah ditolak di browser, jangan tampilkan popup
    if (Notification.permission === 'denied') return;

    // Hindari popup di dalam iframe pratinjau yang memblokir izin notifikasi
    try {
      if (window.self !== window.top) return;
    } catch {
      return;
    }

    // Di iOS, Web Push hanya tersedia saat dibuka dari aplikasi Layar Utama (standalone PWA)
    const isIOS =
      /iphone|ipad|ipod/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    if (isIOS && !isStandalone) return;

    try {
      if (localStorage.getItem(NOTIF_PROMPT_DONE_KEY) === 'true') return;
    } catch {
      // ignore storage errors
    }

    const timer = window.setTimeout(() => {
      setOpen(true);
    }, 450);

    return () => window.clearTimeout(timer);
  }, [userLabel, userEmail, userName]);

  const markDoneAndClose = () => {
    try {
      localStorage.setItem(NOTIF_PROMPT_DONE_KEY, 'true');
    } catch {
      // ignore storage errors
    }
    setOpen(false);
  };

  const handleAllow = async () => {
    if (requesting) return;
    setRequesting(true);
    setFeedback(null);

    try {
      const perm = await Notification.requestPermission();
      if (perm === 'granted') {
        await syncGrantedPushSubscription(
          userLabel || 'Perangkat Baru',
          userEmail,
          userName
        );
        try {
          localStorage.setItem(NOTIF_PROMPT_DONE_KEY, 'true');
        } catch {
          // ignore
        }
        setFeedback({
          type: 'success',
          text: 'Notifikasi berhasil diaktifkan di perangkat ini.',
        });
        window.setTimeout(() => {
          setOpen(false);
        }, 800);
      } else {
        markDoneAndClose();
      }
    } catch {
      setFeedback({
        type: 'error',
        text: 'Gagal meminta izin notifikasi. Coba lagi.',
      });
    } finally {
      setRequesting(false);
    }
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sisma-first-notif-title"
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/55 backdrop-blur-[2px] p-4"
    >
      <div className="relative w-full max-w-sm rounded-2xl bg-white shadow-xl border border-slate-200 overflow-hidden">
        <button
          type="button"
          onClick={markDoneAndClose}
          aria-label="Tutup"
          className="absolute top-3 right-3 p-1.5 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="px-6 pt-7 pb-6 text-center">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-sky-50 border border-sky-100 flex items-center justify-center text-[#0f72c3]">
            {feedback?.type === 'success' ? (
              <CheckCircle2 className="w-7 h-7 text-[#00a65a]" />
            ) : (
              <Bell className="w-7 h-7" />
            )}
          </div>

          <h2
            id="sisma-first-notif-title"
            className="mt-4 text-base font-bold text-[#222d32]"
          >
            Aktifkan Notifikasi SISMA
          </h2>
          <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
            Izinkan notifikasi agar pengumuman, jadwal maulid, dan informasi
            penting Majlis Hijratulfata langsung tampil di status bar HP Anda.
          </p>

          {feedback && (
            <p
              className={`mt-3 text-xs font-medium rounded-lg px-3 py-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 text-[#007a42] border border-emerald-200'
                  : 'bg-red-50 text-[#dd4b39] border border-red-200'
              }`}
            >
              {feedback.text}
            </p>
          )}

          <div className="mt-5 space-y-2">
            <button
              type="button"
              disabled={requesting || feedback?.type === 'success'}
              onClick={() => void handleAllow()}
              className="w-full h-11 rounded-xl bg-[#0f72c3] hover:bg-[#0c5da1] disabled:opacity-60 text-white text-sm font-semibold shadow-sm transition-colors cursor-pointer"
            >
              {requesting ? 'Mengaktifkan...' : 'Izinkan Notifikasi'}
            </button>
            <button
              type="button"
              disabled={requesting}
              onClick={markDoneAndClose}
              className="w-full h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-medium transition-colors cursor-pointer"
            >
              Nanti Saja
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
