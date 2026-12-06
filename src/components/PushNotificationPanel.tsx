import React, { useState } from 'react';
import { Bell, BellOff, Lock, Send, Smartphone } from 'lucide-react';
import { usePushNotifications } from '../hooks/usePushNotifications';
import { PWAInstallButton } from './PWAInstallButton';

interface PushNotificationPanelProps {
  userLabel: string;
  canEdit?: boolean;
}

export const PushNotificationPanel: React.FC<PushNotificationPanelProps> = ({
  userLabel,
  canEdit = false,
}) => {
  const {
    isSupported,
    isIOS,
    isStandalone,
    permission,
    isSubscribed,
    subscriberCount,
    vapidConfigured,
    loading,
    statusMessage,
    adminStatus,
    subscribe,
    unsubscribe,
    sendTestPush,
    authenticateAdmin,
    sendBroadcast,
    lockAdmin,
  } = usePushNotifications(userLabel);

  const [passcodeInput, setPasscodeInput] = useState('');
  const [titleInput, setTitleInput] = useState('Pengingat Iuran Kas Majlis');
  const [bodyInput, setBodyInput] = useState(
    'Assalamu\'alaikum, mohon segera menyelesaikan setoran arisan/iuran kas bulan ini. Jazakumullah khair.'
  );

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcodeInput.trim()) return;
    const ok = await authenticateAdmin(passcodeInput.trim(), adminStatus.needsSetup);
    if (ok) setPasscodeInput('');
  };

  const handleBroadcastSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!titleInput.trim() || !bodyInput.trim()) return;
    await sendBroadcast(titleInput.trim(), bodyInput.trim(), '/');
  };

  return (
    <section className="lg:col-span-3 bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
      <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4 text-[#0f72c3]" />
          <h2 className="text-base font-semibold text-[#222d32]">
            Notifikasi Latar Belakang &amp; Aplikasi (PWA)
          </h2>
        </div>
        <PWAInstallButton variant="card" />
      </div>

      <div className="p-5 space-y-5">
        {statusMessage && (
          <div
            className={`p-3 text-xs font-medium rounded-sm border ${
              statusMessage.type === 'success'
                ? 'text-[#008d4c] bg-emerald-50 border-emerald-200'
                : statusMessage.type === 'error'
                  ? 'text-[#dd4b39] bg-red-50 border-red-200'
                  : 'text-[#0c5da1] bg-sky-50 border-sky-200'
            }`}
          >
            {statusMessage.text}
          </div>
        )}

        {isIOS && !isStandalone && (
          <div className="flex items-start gap-2.5 p-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-sm leading-relaxed">
            <Smartphone className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Pada iPhone/iPad, notifikasi latar belakang hanya bekerja setelah SISMA dipasang ke
              <strong> Layar Utama</strong> melalui Safari (tombol Bagikan → Tambah ke Layar Utama).
            </span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 p-4 bg-slate-50 border border-slate-200 rounded-sm">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[#222d32]">
              {isSubscribed ? 'Notifikasi Aktif di Perangkat Ini' : 'Notifikasi Belum Aktif'}
            </p>
            <p className="text-xs text-slate-600 leading-relaxed">
              {!isSupported
                ? 'Browser atau konteks saat ini belum mendukung Web Push API.'
                : permission === 'denied'
                  ? 'Izin notifikasi ditolak di browser. Ubah izin melalui pengaturan situs di HP/browser Anda.'
                  : 'Aktifkan agar pengingat iuran arisan dan jadwal rutinan majlis tetap muncul saat aplikasi ditutup.'}
            </p>
            <p className="text-[11px] text-slate-500">
              Perangkat terdaftar di server saat ini: <strong className="font-mono tabular-nums">{subscriberCount}</strong>
              {!vapidConfigured && ' · Mode kunci pratinjau (atur VAPID di Secrets untuk produksi permanen)'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isSubscribed ? (
              <>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void sendTestPush()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] disabled:opacity-50 rounded-sm transition-colors cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Uji Notifikasi</span>
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void unsubscribe()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 disabled:opacity-50 rounded-sm transition-colors cursor-pointer"
                >
                  <BellOff className="w-3.5 h-3.5" />
                  <span>Nonaktifkan</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={loading || !isSupported}
                onClick={() => void subscribe()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] disabled:opacity-50 rounded-sm transition-colors cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>{loading ? 'Memproses...' : 'Aktifkan Notifikasi'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Broadcast Section (Hidden for regular members) */}
        {canEdit && (
        <div className="pt-4 border-t border-slate-200 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#222d32]">
                Kirim Pengumuman ke Semua Perangkat
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Notifikasi akan dikirim langsung melalui server ke seluruh pengguna yang telah mengaktifkan notifikasi.
              </p>
            </div>
            {adminStatus.authenticated && (
              <button
                type="button"
                onClick={lockAdmin}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-sm cursor-pointer"
              >
                <Lock className="w-3 h-3" />
                <span>Kunci</span>
              </button>
            )}
          </div>

          {!adminStatus.authenticated ? (
            <form
              onSubmit={(e) => void handleAdminSubmit(e)}
              className="p-4 bg-sky-50/70 border border-sky-200 rounded-sm space-y-3"
            >
              <p className="text-xs text-slate-700 leading-relaxed">
                {adminStatus.needsSetup
                  ? 'Pengaturan awal: buat kode sandi pengumuman (minimal 6 karakter) untuk mengamankan pengiriman notifikasi massal.'
                  : 'Masukkan kode sandi pengumuman untuk membuka formulir kirim notifikasi ke semua perangkat.'}
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="password"
                  value={passcodeInput}
                  onChange={(e) => setPasscodeInput(e.target.value)}
                  minLength={adminStatus.needsSetup ? 6 : 1}
                  maxLength={128}
                  placeholder={
                    adminStatus.needsSetup
                      ? 'Buat kode sandi baru (min. 6 karakter)'
                      : 'Kode sandi pengumuman'
                  }
                  className="flex-1 px-3 py-2 text-sm bg-white border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                  required
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] disabled:opacity-50 rounded-sm transition-colors cursor-pointer whitespace-nowrap"
                >
                  {adminStatus.needsSetup ? 'Simpan & Buka Akses' : 'Verifikasi'}
                </button>
              </div>
            </form>
          ) : (
              <form onSubmit={(e) => void handleBroadcastSubmit(e)} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Judul Notifikasi
                  </label>
                  <input
                    type="text"
                    value={titleInput}
                    onChange={(e) => setTitleInput(e.target.value)}
                    maxLength={100}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Isi Pesan Pemberitahuan
                  </label>
                  <textarea
                    value={bodyInput}
                    onChange={(e) => setBodyInput(e.target.value)}
                    maxLength={300}
                    rows={2}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                    required
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={loading || subscriberCount === 0}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] disabled:opacity-50 rounded-sm transition-colors cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {loading
                        ? 'Mengirim...'
                        : `Kirim ke ${subscriberCount} Perangkat`}
                    </span>
                  </button>
                </div>
              </form>
          )}
        </div>
        )}
      </div>
    </section>
  );
};
