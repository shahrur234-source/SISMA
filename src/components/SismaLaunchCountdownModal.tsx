import React, { useEffect, useState } from 'react';
import { Clock, Rocket, XCircle } from 'lucide-react';
import { SismaLogo } from './SharedUI';

interface SismaLaunchCountdownModalProps {
  onExitApp: () => void;
}

const LAUNCH_TARGET_MS = Date.UTC(2026, 11, 19, 12, 0, 0); // Dec 19, 2026 19:00 WIB (UTC+7 -> 12:00 UTC)

export const SismaLaunchCountdownModal: React.FC<SismaLaunchCountdownModalProps> = ({
  onExitApp,
}) => {
  const [timeLeft, setTimeLeft] = useState<{
    days: number;
    hours: number;
    minutes: number;
    seconds: number;
    expired: boolean;
  }>({ days: 0, hours: 0, minutes: 0, seconds: 0, expired: false });

  useEffect(() => {
    const calc = () => {
      const now = Date.now();
      const diff = LAUNCH_TARGET_MS - now;
      if (diff <= 0) {
        setTimeLeft({ days: 0, hours: 0, minutes: 0, seconds: 0, expired: true });
        return;
      }
      const seconds = Math.floor((diff / 1000) % 60);
      const minutes = Math.floor((diff / (1000 * 60)) % 60);
      const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
      const days = Math.floor(diff / (1000 * 60 * 60 * 24));
      setTimeLeft({ days, hours, minutes, seconds, expired: false });
    };

    calc();
    const timer = window.setInterval(calc, 1000);
    return () => window.clearInterval(timer);
  }, []);

  if (timeLeft.expired) {
    return null;
  }

  return (
    <div className="no-print fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200/90 w-full max-w-sm overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Top Header Banner */}
        <div className="bg-gradient-to-br from-[#0f72c3] to-[#083b6e] text-white p-6 text-center relative">
          <span className="absolute top-3 left-3 text-[11px] font-medium tracking-wide text-white/85 select-none pointer-events-none">
            Versi 1.2.1.26
          </span>
          <div className="absolute top-3 right-3 text-white/70">
            <Rocket className="w-5 h-5 animate-pulse" />
          </div>
          <div className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center mx-auto mb-3 shadow-inner">
            <SismaLogo sizeClass="w-8 h-8" />
          </div>
          <h2 className="text-base font-bold tracking-tight">
            Peluncuran Resmi SISMA
          </h2>
          <p className="text-xs text-sky-100 mt-1">
            Sistem Informasi Majlis Hijratulfata
          </p>
        </div>

        {/* Countdown Box */}
        <div className="p-5 space-y-4">
          <div className="grid grid-cols-4 gap-2 text-center">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
              <p className="text-xl font-bold font-mono text-[#0f72c3] tabular-nums">
                {String(timeLeft.days).padStart(2, '0')}
              </p>
              <p className="text-[10px] uppercase font-semibold text-slate-500 mt-0.5">Hari</p>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
              <p className="text-xl font-bold font-mono text-[#0f72c3] tabular-nums">
                {String(timeLeft.hours).padStart(2, '0')}
              </p>
              <p className="text-[10px] uppercase font-semibold text-slate-500 mt-0.5">Jam</p>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
              <p className="text-xl font-bold font-mono text-[#0f72c3] tabular-nums">
                {String(timeLeft.minutes).padStart(2, '0')}
              </p>
              <p className="text-[10px] uppercase font-semibold text-slate-500 mt-0.5">Menit</p>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
              <p className="text-xl font-bold font-mono text-[#0f72c3] tabular-nums">
                {String(timeLeft.seconds).padStart(2, '0')}
              </p>
              <p className="text-[10px] uppercase font-semibold text-slate-500 mt-0.5">Detik</p>
            </div>
          </div>

          <div className="flex items-center justify-center gap-1.5 text-xs text-slate-500 font-medium pt-1">
            <Clock className="w-4 h-4 text-[#0f72c3]" />
            <span>menuju</span>
          </div>

          <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-xs text-[#0c5da1] leading-relaxed text-center font-medium">
            Peluncuran resmi Aplikasi SISMA pada peringatan Puncak Harlah ke 3 Tahun 2026, cek secara berkala.
          </div>

          {/* Action Buttons */}
          <div className="pt-2 space-y-2">
            <button
              type="button"
              onClick={onExitApp}
              className="w-full h-11 rounded-xl text-xs font-bold text-white bg-[#dd4b39] hover:bg-[#c53d2c] shadow-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <XCircle className="w-4 h-4" />
              <span>Keluar Aplikasi</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
