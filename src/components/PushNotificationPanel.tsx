import React, { useState } from 'react';
import {
  Bell,
  BellOff,
  CheckCircle2,
  ExternalLink,
  Lock,
  Megaphone,
  Send,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { usePushNotifications } from '../hooks/usePushNotifications';
import { PWAInstallButton } from './PWAInstallButton';

interface PushNotificationPanelProps {
  userLabel: string;
  userEmail?: string;
  userName?: string;
  canEdit?: boolean;
  adminSessionToken?: string | null;
  onAnnouncementSent?: (announcement: { title: string; body: string }) => void;
}

function formatAnnouncementTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const PushNotificationPanel: React.FC<PushNotificationPanelProps> = ({
  userLabel,
  userEmail,
  userName,
  canEdit = false,
  adminSessionToken = null,
  onAnnouncementSent,
}) => {
  const {
    isSupported,
    isInIframe,
    isIOS,
    isStandalone,
    permission,
    isSubscribed,
    subscriberCount,
    registeredAccountCount,
    pushDeviceCount,
    vapidConfigured,
    announcements,
    loading,
    statusMessage,
    adminStatus,
    subscribe,
    unsubscribe,
    sendTestPush,
    authenticateAdmin,
    sendBroadcast,
    deleteAnnouncement,
    lockAdmin,
  } = usePushNotifications(userLabel, adminSessionToken, userEmail, userName || userLabel);

  const [passcodeInput, setPasscodeInput] = useState('');
  const [titleInput, setTitleInput] = useState('Pengingat Iuran Kas Majlis');
  const [bodyInput, setBodyInput] = useState(
    "Assalamu'alaikum, mohon segera menyelesaikan setoran arisan/iuran kas bulan ini. Jazakumullah khair."
  );

  const currentUrl =
    typeof window !== 'undefined' &&
    (window.location.protocol === 'https:' || window.location.protocol === 'http:')
      ? window.location.href
      : '#';

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcodeInput.trim()) return;
    const ok = await authenticateAdmin(passcodeInput.trim(), adminStatus.needsSetup);
    if (ok) setPasscodeInput('');
  };

  const handleBroadcastSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = titleInput.trim();
    const cleanBody = bodyInput.trim();
    if (!cleanTitle || !cleanBody) return;
    const ok = await sendBroadcast(cleanTitle, cleanBody, '/');
    if (ok && onAnnouncementSent) {
      onAnnouncementSent({ title: cleanTitle, body: cleanBody });
    }
  };

  const handleTestInApp = () => {
    if (onAnnouncementSent) {
      onAnnouncementSent({
        title: 'Uji Notifikasi SISMA',
        body: 'Notifikasi langsung di dalam aplikasi Majlis Hijratulfata aktif di perangkat ini.',
      });
    }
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

        {isInIframe && !isSubscribed && (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3 text-xs text-sky-900 bg-sky-50 border border-sky-200 rounded-sm leading-relaxed">
            <span>
              <strong>Mode Pratinjau:</strong> Browser memblokir izin push latar belakang di dalam
              bingkai pratinjau. Notifikasi <strong>dalam aplikasi tetap aktif</strong>, atau buka di
              tab baru untuk mengaktifkan push saat aplikasi ditutup.
            </span>
            {currentUrl !== '#' && (
              <a
                href={currentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0c5da1] bg-white hover:bg-sky-100 border border-sky-300 rounded-sm shrink-0 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Buka di Tab Baru</span>
              </a>
            )}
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
              {isSubscribed
                ? 'Notifikasi Push Aktif di Perangkat Ini'
                : 'Notifikasi Push Belum Aktif'}
            </p>
            <p className="text-xs text-slate-600 leading-relaxed">
              {!isSupported
                ? 'Browser atau konteks saat ini belum mendukung Web Push API. Pengumuman tetap muncul di dalam aplikasi.'
                : permission === 'denied' && isInIframe
                  ? 'Izin push dibatasi oleh mode pratinjau. Buka di tab baru atau pasang aplikasi (PWA) untuk mengaktifkan notifikasi latar belakang.'
                  : permission === 'denied'
                    ? 'Izin notifikasi ditolak di browser. Klik ikon pengaturan situs di bilah alamat browser, ubah Notifikasi menjadi Izinkan, lalu muat ulang.'
                    : 'Aktifkan agar pengingat iuran arisan dan jadwal rutinan majlis tetap muncul saat aplikasi ditutup.'}
            </p>
            <p className="text-[11px] text-slate-500">
              Penerima notifikasi terdaftar:{' '}
              <strong className="font-mono tabular-nums">{subscriberCount}</strong>
              {registeredAccountCount > 0 && (
                <>
                  {' · '}
                  <span>
                    Akun register:{' '}
                    <strong className="font-mono tabular-nums">{registeredAccountCount}</strong>
                  </span>
                </>
              )}
              {pushDeviceCount > 0 && (
                <>
                  {' · '}
                  <span>
                    Push langsung:{' '}
                    <strong className="font-mono tabular-nums">{pushDeviceCount}</strong>
                  </span>
                </>
              )}
              {' · '}
              <span className="text-[#008d4c] font-medium">Notifikasi dalam aplikasi aktif</span>
              {!vapidConfigured && ' · Atur kunci VAPID di Secrets untuk push permanen'}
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
                  <span>Uji Push</span>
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
              <>
                <button
                  type="button"
                  disabled={loading || !isSupported}
                  onClick={() => void subscribe()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] disabled:opacity-50 rounded-sm transition-colors cursor-pointer"
                >
                  <Bell className="w-3.5 h-3.5" />
                  <span>{loading ? 'Memproses...' : 'Aktifkan Notifikasi'}</span>
                </button>
                {onAnnouncementSent && (
                  <button
                    type="button"
                    onClick={handleTestInApp}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0c5da1] bg-white hover:bg-sky-50 border border-sky-200 rounded-sm transition-colors cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Uji Banner</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Broadcast Section (Hidden for regular members) */}
        {canEdit && (
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#222d32]">
                  Kirim Pengumuman ke Semua Perangkat
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pengumuman tampil langsung di aplikasi seluruh pengguna dan dikirim sebagai
                  notifikasi push ke perangkat yang terdaftar.
                </p>
              </div>
              {adminStatus.authenticated && !adminSessionToken && (
                <button
                  type="button"
                  onClick={lockAdmin}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-sm cursor-pointer shrink-0"
                >
                  <Lock className="w-3 h-3" />
                  <span>Kunci</span>
                </button>
              )}
              {adminStatus.authenticated && adminSessionToken && (
                <span className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#008d4c] bg-emerald-50 border border-emerald-200 rounded-sm shrink-0">
                  <CheckCircle2 className="w-3 h-3" />
                  <span>Admin Terverifikasi</span>
                </span>
              )}
            </div>

            {!adminStatus.authenticated ? (
              <form
                onSubmit={(e) => void handleAdminSubmit(e)}
                className="p-4 bg-sky-50/70 border border-sky-200 rounded-sm space-y-3"
              >
                <p className="text-xs text-slate-700 leading-relaxed">
                  {adminStatus.needsSetup
                    ? 'Pengaturan awal: buat kode sandi pengumuman (minimal 6 karakter), atau login dengan akun administrator untuk akses otomatis.'
                    : 'Masukkan kode sandi pengumuman atau kata sandi administrator untuk membuka formulir kirim notifikasi.'}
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
                        : 'Kode sandi / password admin'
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
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    {subscriberCount > 0
                      ? `Otomatis mengenali & mengirim ke ${subscriberCount} anggota/pengurus terdaftar.`
                      : 'Terkirim ke seluruh pengguna aktif di dalam aplikasi.'}
                  </span>
                  <button
                    type="submit"
                    disabled={loading || !titleInput.trim() || !bodyInput.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] disabled:opacity-50 rounded-sm transition-colors cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {loading
                        ? 'Mengirim...'
                        : subscriberCount > 0
                          ? `Kirim Pengumuman (${subscriberCount} Penerima)`
                          : 'Kirim Pengumuman'}
                    </span>
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* Recent Announcements History */}
        {announcements.length > 0 && (
          <div className="pt-4 border-t border-slate-200 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#222d32]">
              <Megaphone className="w-3.5 h-3.5 text-[#0f72c3]" />
              <span>Riwayat Pengumuman Terbaru ({announcements.length})</span>
            </div>
            <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
              {announcements.slice(0, 6).map((item) => (
                <div
                  key={item.id}
                  className="p-3 bg-slate-50 border border-slate-200/80 rounded-sm flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-semibold text-[#222d32]">{item.title}</p>
                    <p className="text-xs text-slate-600 leading-relaxed">{item.body}</p>
                    <p className="text-[10px] text-slate-400">
                      {item.sender} · {formatAnnouncementTime(item.createdAt)}
                      {item.pushSent > 0 ? ` · ${item.pushSent} push` : ''}
                    </p>
                  </div>
                  {canEdit && adminStatus.authenticated && (
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => void deleteAnnouncement(item.id)}
                      aria-label="Hapus pengumuman"
                      title="Hapus pengumuman"
                      className="p-1.5 text-slate-400 hover:text-[#dd4b39] hover:bg-red-50 rounded-sm transition-colors shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
