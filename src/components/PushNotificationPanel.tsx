import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BellOff,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  Lock,
  Megaphone,
  RefreshCw,
  Send,
  Smartphone,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import {
  RegisteredNotificationMember,
  usePushNotifications,
} from '../hooks/usePushNotifications';
import { MemberRecord } from '../types/sisma';
import {
  isPlaceholderMemberEmail,
  normalizeMemberMatchName,
  RegisteredAccountRecord,
} from '../utils/firestoreSync';
import { PWAInstallButton } from './PWAInstallButton';

interface PushNotificationPanelProps {
  userLabel: string;
  userEmail?: string;
  userName?: string;
  canEdit?: boolean;
  adminSessionToken?: string | null;
  registeredAccounts?: RegisteredAccountRecord[];
  members?: MemberRecord[];
  onAnnouncementSent?: (announcement: { title: string; body: string }) => void;
}

const MANAGER_POSITION_KEYWORDS = [
  'admin',
  'administrator',
  'ketua',
  'wakil',
  'sekretaris',
  'bendahara',
  'koordinator',
  'pengurus',
  'pembina',
  'penasehat',
];

function isExcludedSystemEmail(email?: string | null): boolean {
  const norm = (email || '').trim().toLowerCase();
  if (isPlaceholderMemberEmail(norm)) return true;
  return norm === 'admin@gmail.com' || norm === 'shahrur234@gmail.com';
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
  registeredAccounts = [],
  members = [],
  onAnnouncementSent,
}) => {
  const fallbackKnownRegisteredCount = useMemo(() => {
    const keys = new Set<string>();
    for (const acc of registeredAccounts) {
      const email = (acc.email || '').trim().toLowerCase();
      if (email && !isExcludedSystemEmail(email)) {
        keys.add(email);
      }
    }
    for (const m of members) {
      if (isExcludedSystemEmail(m.email)) continue;
      const key = (m.id || '').trim().toLowerCase() || (m.email || '').trim().toLowerCase();
      if (key) keys.add(key);
    }
    return keys.size;
  }, [registeredAccounts, members]);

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
    webSubscriberCount,
    nativeSubscriberCount,
    activePollingCount,
    registeredMembers,
    vapidConfigured,
    vapidSource,
    pushMode,
    fcmConfigured,
    firestoreSyncWarning,
    firebaseIsAdmin,
    announcements,
    loading,
    cancellingMemberId,
    deletingAnnouncementId,
    statusMessage,
    adminStatus,
    subscribe,
    unsubscribe,
    sendTestPush,
    authenticateAdmin,
    sendBroadcast,
    deleteAnnouncement,
    cancelMemberPush,
    refreshAdminStatus,
    lockAdmin,
  } = usePushNotifications(
    userLabel,
    adminSessionToken,
    userEmail,
    userName || userLabel,
    fallbackKnownRegisteredCount
  );

  const [passcodeInput, setPasscodeInput] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const [bodyInput, setBodyInput] = useState('');

  const canManagePush = adminStatus.authenticated || Boolean(adminSessionToken) || firebaseIsAdmin;

  // Perbarui otomatis status penerimaan notifikasi secara hemat saat tab aktif
  useEffect(() => {
    if (!canEdit || !canManagePush) return;
    const refreshIfVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      void refreshAdminStatus();
    };
    const timer = window.setInterval(refreshIfVisible, 60_000);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [canEdit, canManagePush, refreshAdminStatus]);

  const mergedRegisteredMembers = useMemo<RegisteredNotificationMember[]>(() => {
    const memberById = new Map<string, MemberRecord>();
    const memberByEmail = new Map<string, MemberRecord>();
    const memberByName = new Map<string, MemberRecord>();

    for (const m of members) {
      if (m.id?.trim()) memberById.set(m.id.trim().toLowerCase(), m);
      const mEmail = (m.email || '').trim().toLowerCase();
      if (mEmail && !isPlaceholderMemberEmail(mEmail)) {
        memberByEmail.set(mEmail, m);
      }
      const normName = normalizeMemberMatchName(m.name);
      if (normName) memberByName.set(normName, m);
    }

    const serverById = new Map<string, RegisteredNotificationMember>();
    const serverByEmail = new Map<string, RegisteredNotificationMember>();
    const serverByName = new Map<string, RegisteredNotificationMember>();
    for (const srv of registeredMembers) {
      if (srv.id?.trim()) serverById.set(srv.id.trim().toLowerCase(), srv);
      if (srv.email?.trim()) serverByEmail.set(srv.email.trim().toLowerCase(), srv);
      const normName = normalizeMemberMatchName(srv.name);
      if (normName) serverByName.set(normName, srv);
    }

    const directoryMap = new Map<string, RegisteredNotificationMember>();

    const upsertRow = (
      dedupeKey: string,
      candidate: RegisteredNotificationMember
    ) => {
      const existing = directoryMap.get(dedupeKey);
      if (!existing) {
        directoryMap.set(dedupeKey, candidate);
        return;
      }
      directoryMap.set(dedupeKey, {
        ...existing,
        ...candidate,
        name: candidate.name || existing.name,
        position:
          candidate.position && candidate.position !== 'Anggota Majlis'
            ? candidate.position
            : existing.position,
        registeredAt: candidate.registeredAt || existing.registeredAt,
        hasPushDevice: candidate.hasPushDevice || existing.hasPushDevice,
        isManager: candidate.isManager || existing.isManager,
        deliveryStatus:
          candidate.deliveryStatus !== 'none'
            ? candidate.deliveryStatus
            : existing.deliveryStatus,
        deliveryUpdatedAt: candidate.deliveryUpdatedAt || existing.deliveryUpdatedAt,
        deliveryCancelled: candidate.deliveryCancelled ?? existing.deliveryCancelled,
        lastNotificationTitle: candidate.lastNotificationTitle || existing.lastNotificationTitle,
      });
    };

    for (const acc of registeredAccounts) {
      const normEmail = (acc.email || '').trim().toLowerCase();
      if (isExcludedSystemEmail(normEmail)) continue;
      const matchedMember =
        (acc.memberId ? memberById.get(acc.memberId.trim().toLowerCase()) : undefined) ||
        memberByEmail.get(normEmail) ||
        (acc.memberName
          ? memberByName.get(normalizeMemberMatchName(acc.memberName))
          : undefined);
      const canonicalId = matchedMember?.id?.trim() || acc.memberId?.trim() || acc.id;
      const canonicalName =
        matchedMember?.name?.trim() ||
        acc.memberName?.trim() ||
        normEmail.split('@')[0] ||
        'Anggota Majlis';
      const canonicalPosition =
        matchedMember?.position?.trim() || acc.position?.trim() || 'Anggota Majlis';
      const normNameKey = normalizeMemberMatchName(canonicalName);
      const srv =
        serverById.get(canonicalId.toLowerCase()) ||
        serverByEmail.get(normEmail) ||
        (normNameKey ? serverByName.get(normNameKey) : undefined);

      const dedupeKey = matchedMember?.id?.trim()
        ? `id:${matchedMember.id.trim().toLowerCase()}`
        : normNameKey
          ? `name:${normNameKey}`
          : `email:${normEmail}`;

      const posLower = canonicalPosition.toLowerCase();
      const isManager =
        srv?.isManager ?? MANAGER_POSITION_KEYWORDS.some((kw) => posLower.includes(kw));

      upsertRow(dedupeKey, {
        id: srv?.id || canonicalId,
        email: srv?.email || normEmail,
        name: canonicalName,
        position: srv?.position && srv.position !== 'Anggota Majlis' ? srv.position : canonicalPosition,
        registeredAt: srv?.registeredAt || acc.updatedAt || '',
        hasPushDevice: Boolean(srv?.hasPushDevice),
        isManager,
        deliveryStatus: srv?.deliveryStatus || 'none',
        ...(srv?.deliveryUpdatedAt ? { deliveryUpdatedAt: srv.deliveryUpdatedAt } : {}),
        ...(srv?.deliveryCancelled ? { deliveryCancelled: true } : {}),
        ...(srv?.lastNotificationTitle ? { lastNotificationTitle: srv.lastNotificationTitle } : {}),
      });
    }

    for (const m of members) {
      if (isExcludedSystemEmail(m.email)) continue;
      const mEmailNorm = m.email.trim().toLowerCase();
      const normNameKey = normalizeMemberMatchName(m.name);
      const dedupeKey = m.id?.trim()
        ? `id:${m.id.trim().toLowerCase()}`
        : normNameKey
          ? `name:${normNameKey}`
          : `email:${mEmailNorm}`;
      if (directoryMap.has(dedupeKey)) continue;
      const srv =
        (m.id?.trim() ? serverById.get(m.id.trim().toLowerCase()) : undefined) ||
        serverByEmail.get(mEmailNorm) ||
        (normNameKey ? serverByName.get(normNameKey) : undefined);
      const posLower = (m.position || '').toLowerCase();
      const isManager =
        srv?.isManager ?? MANAGER_POSITION_KEYWORDS.some((kw) => posLower.includes(kw));

      upsertRow(dedupeKey, {
        id: srv?.id || m.id,
        email: srv?.email || mEmailNorm,
        name: m.name,
        position: m.position || srv?.position || 'Anggota Majlis',
        registeredAt: srv?.registeredAt || '',
        hasPushDevice: Boolean(srv?.hasPushDevice),
        isManager,
        deliveryStatus: srv?.deliveryStatus || 'none',
        ...(srv?.deliveryUpdatedAt ? { deliveryUpdatedAt: srv.deliveryUpdatedAt } : {}),
        ...(srv?.deliveryCancelled ? { deliveryCancelled: true } : {}),
        ...(srv?.lastNotificationTitle ? { lastNotificationTitle: srv.lastNotificationTitle } : {}),
      });
    }

    for (const srv of registeredMembers) {
      const normNameKey = normalizeMemberMatchName(srv.name);
      const srvIdLower = (srv.id || '').trim().toLowerCase();
      const srvEmailLower = (srv.email || '').trim().toLowerCase();
      const dedupeKey =
        srvIdLower && !srvIdLower.startsWith('reg-')
          ? `id:${srvIdLower}`
          : normNameKey
            ? `name:${normNameKey}`
            : srvEmailLower
              ? `email:${srvEmailLower}`
              : `id:${srvIdLower}`;
      upsertRow(dedupeKey, srv);
    }

    return Array.from(directoryMap.values()).sort((a, b) => {
      const timeA = a.registeredAt ? Date.parse(a.registeredAt) : 0;
      const timeB = b.registeredAt ? Date.parse(b.registeredAt) : 0;
      if (Number.isFinite(timeB) && Number.isFinite(timeA) && timeB !== timeA) {
        return timeB - timeA;
      }
      return a.name.localeCompare(b.name, 'id');
    });
  }, [registeredAccounts, members, registeredMembers]);

  const effectiveRegisteredCount =
    mergedRegisteredMembers.length > 0
      ? mergedRegisteredMembers.length
      : registeredAccountCount;

  const effectiveSubscriberCount = Math.max(subscriberCount, effectiveRegisteredCount);

  const deliveryCounts = mergedRegisteredMembers.reduce(
    (acc, member) => {
      if (member.deliveryStatus === 'selesai') acc.selesai += 1;
      else if (member.deliveryStatus === 'proses') acc.proses += 1;
      else if (member.deliveryStatus === 'pending') acc.pending += 1;
      return acc;
    },
    { selesai: 0, proses: 0, pending: 0 }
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
    if (ok) {
      setTitleInput('');
      setBodyInput('');
      if (onAnnouncementSent) {
        onAnnouncementSent({ title: cleanTitle, body: cleanBody });
      }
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
          <Bell className="w-4 h-4 text-[#1277c9]" />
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
                  : 'text-[#0e62a8] bg-sky-50 border-sky-200'
            }`}
          >
            {statusMessage.text}
          </div>
        )}

        {canEdit && firestoreSyncWarning && (
          <div className="p-3 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-sm leading-relaxed">
            {firestoreSyncWarning}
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
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0e62a8] bg-white hover:bg-sky-100 border border-sky-300 rounded-sm shrink-0 transition-colors"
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
              Total estimasi penerima:{' '}
              <strong className="font-mono tabular-nums">{effectiveSubscriberCount}</strong>
              {effectiveRegisteredCount > 0 && (
                <>
                  {' · '}
                  <span>
                    Akun terdaftar:{' '}
                    <strong className="font-mono tabular-nums">{effectiveRegisteredCount}</strong>
                  </span>
                </>
              )}
              {webSubscriberCount > 0 ? (
                <>
                  {' · '}
                  <span>
                    Push web:{' '}
                    <strong className="font-mono tabular-nums">{webSubscriberCount}</strong>
                  </span>
                </>
              ) : (
                pushDeviceCount > 0 && (
                  <>
                    {' · '}
                    <span>
                      Push langsung:{' '}
                      <strong className="font-mono tabular-nums">{pushDeviceCount}</strong>
                    </span>
                  </>
                )
              )}
              {activePollingCount > 0 && (
                <>
                  {' · '}
                  <span>
                    Polling 24j:{' '}
                    <strong className="font-mono tabular-nums">{activePollingCount}</strong>
                  </span>
                </>
              )}
              {' · '}
              <span className="text-[#008d4c] font-medium">Notifikasi dalam aplikasi aktif</span>
              {fcmConfigured ? (
                <>
                  {' · '}
                  <span className="text-[#008d4c] font-medium">
                    FCM Android terhubung
                    {nativeSubscriberCount > 0 ? ` (${nativeSubscriberCount})` : ''}
                  </span>
                </>
              ) : (
                <>
                  {' · '}
                  <span className="text-amber-700 font-medium">
                    FCM Android belum aktif di server
                  </span>
                </>
              )}
              {pushMode === 'fcm-v1-gas' ? (
                <>
                  {' · '}
                  <span className="text-slate-600 font-medium">
                    Web Push browser tidak aktif (mode Google Sheets; push instan aktif di APK Android)
                  </span>
                </>
              ) : vapidConfigured ? (
                <>
                  {' · '}
                  <span className="text-[#008d4c] font-medium">
                    Push permanen aktif
                    {vapidSource === 'env'
                      ? ' (Secrets)'
                      : vapidSource === 'local'
                        ? ' (Server)'
                        : ''}
                  </span>
                </>
              ) : (
                <>
                  {' · '}
                  <span className="text-amber-700 font-medium">
                    Kunci VAPID belum diatur — push browser belum aktif
                  </span>
                </>
              )}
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
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] disabled:opacity-50 rounded-sm transition-colors cursor-pointer"
                >
                  <Bell className="w-3.5 h-3.5" />
                  <span>{loading ? 'Memproses...' : 'Aktifkan Notifikasi'}</span>
                </button>
                {pushMode === 'fcm-v1-gas' && fcmConfigured && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void sendTestPush()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] disabled:opacity-50 rounded-sm transition-colors cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Uji Push FCM</span>
                  </button>
                )}
                {onAnnouncementSent && (
                  <button
                    type="button"
                    onClick={handleTestInApp}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0e62a8] bg-white hover:bg-sky-50 border border-sky-200 rounded-sm transition-colors cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Uji Banner</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Tabel Nama Anggota & Pengurus yang Berhasil Register */}
        {canEdit && (
          <div className="pt-4 border-t border-slate-200 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-semibold text-[#222d32]">
                <span className="inline-flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-[#1277c9]" />
                  <span>
                    Daftar Anggota Berhasil Register ({effectiveRegisteredCount})
                  </span>
                </span>
                {mergedRegisteredMembers.length > 0 &&
                  (deliveryCounts.selesai > 0 ||
                    deliveryCounts.proses > 0 ||
                    deliveryCounts.pending > 0) && (
                    <span className="text-[11px] font-normal text-slate-500">
                      <span className="font-semibold text-[#008d4c]">
                        Selesai: {deliveryCounts.selesai}
                      </span>
                      {' · '}
                      <span className="font-semibold text-[#1277c9]">
                        Proses: {deliveryCounts.proses}
                      </span>
                      {' · '}
                      <span className="font-semibold text-amber-600">
                        Pending: {deliveryCounts.pending}
                      </span>
                    </span>
                  )}
              </div>
              <button
                type="button"
                onClick={() => void refreshAdminStatus()}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#0e62a8] bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-sm transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Muat Ulang</span>
              </button>
            </div>

            {mergedRegisteredMembers.length === 0 ? (
              <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-sm px-3 py-2.5">
                {canManagePush
                  ? 'Belum ada anggota yang mendaftarkan email aktif pada sistem.'
                  : 'Verifikasi akses pengumuman di bawah untuk menampilkan daftar lengkap anggota yang sudah register.'}
              </p>
            ) : (
              <div className="border border-slate-200 rounded-sm overflow-hidden">
                <div className="overflow-x-auto max-h-64 overflow-y-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 z-10">
                      <tr className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                        <th className="py-2 px-3 w-10 text-center">No</th>
                        <th className="py-2 px-3">Nama Anggota</th>
                        <th className="py-2 px-3">Jabatan</th>
                        <th className="py-2 px-3 whitespace-nowrap">Waktu Register</th>
                        <th className="py-2 px-3 whitespace-nowrap">Status Notifikasi</th>
                        <th className="py-2 px-3 whitespace-nowrap">Status Diterima</th>
                        {canManagePush && (
                          <th className="py-2 px-3 whitespace-nowrap text-center">Aksi</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {mergedRegisteredMembers.map((member, index) => {
                        const isCancelling = cancellingMemberId === member.id;
                        const canCancel =
                          member.hasPushDevice ||
                          member.deliveryStatus === 'selesai' ||
                          member.deliveryStatus === 'proses';
                        return (
                          <tr key={member.id} className="hover:bg-sky-50/40 transition-colors">
                            <td className="py-2 px-3 text-center font-mono tabular-nums text-slate-500">
                              {index + 1}
                            </td>
                            <td className="py-2 px-3 font-semibold text-[#222d32] whitespace-nowrap">
                              {member.name}
                            </td>
                            <td className="py-2 px-3 text-slate-600 whitespace-nowrap">
                              {member.position}
                            </td>
                            <td className="py-2 px-3 text-slate-500 tabular-nums whitespace-nowrap">
                              {member.registeredAt ? formatAnnouncementTime(member.registeredAt) : '-'}
                            </td>
                            <td className="py-2 px-3 whitespace-nowrap">
                              {member.hasPushDevice ? (
                                <span className="font-semibold text-[#008d4c]">
                                  Push Langsung Aktif
                                </span>
                              ) : (
                                <span className="font-medium text-[#0e62a8]">
                                  Terdaftar (Aktif)
                                </span>
                              )}
                            </td>
                            <td
                              className="py-2 px-3 whitespace-nowrap"
                              title={
                                member.lastNotificationTitle
                                  ? `Notifikasi terbaru: ${member.lastNotificationTitle}`
                                  : undefined
                              }
                            >
                              {member.deliveryStatus === 'selesai' ? (
                                <div className="inline-flex flex-col leading-tight">
                                  <span className="inline-flex items-center gap-1 font-semibold text-[#008d4c]">
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                    <span>Selesai</span>
                                  </span>
                                  {member.deliveryUpdatedAt && (
                                    <span className="text-[10px] text-slate-400 tabular-nums mt-0.5">
                                      Diterima {formatAnnouncementTime(member.deliveryUpdatedAt)}
                                    </span>
                                  )}
                                </div>
                              ) : member.deliveryStatus === 'proses' ? (
                                <span className="inline-flex items-center gap-1 font-semibold text-[#1277c9]">
                                  <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
                                  <span>Proses</span>
                                </span>
                              ) : member.deliveryStatus === 'pending' ? (
                                <div className="inline-flex flex-col leading-tight">
                                  <span className="inline-flex items-center gap-1 font-semibold text-amber-600">
                                    <Clock className="w-3.5 h-3.5 shrink-0" />
                                    <span>Pending</span>
                                  </span>
                                  {member.deliveryCancelled && member.deliveryUpdatedAt && (
                                    <span className="text-[10px] text-slate-400 tabular-nums mt-0.5">
                                      Dibatalkan {formatAnnouncementTime(member.deliveryUpdatedAt)}
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-400">-</span>
                              )}
                            </td>
                            {canManagePush && (
                              <td className="py-2 px-3 whitespace-nowrap text-center">
                                <button
                                  type="button"
                                  disabled={isCancelling || !canCancel}
                                  onClick={() => void cancelMemberPush(member.id, member.name, member.email)}
                                  title={
                                    canCancel
                                      ? `Batalkan push notifikasi untuk ${member.name} dan kembalikan status ke Pending`
                                      : 'Sudah berstatus Pending'
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#dd4b39] bg-red-50 hover:bg-red-100 border border-red-200 disabled:opacity-45 disabled:hover:bg-red-50 disabled:cursor-not-allowed rounded-sm transition-colors cursor-pointer"
                                >
                                  {isCancelling ? (
                                    <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                                  ) : (
                                    <XCircle className="w-3 h-3 shrink-0" />
                                  )}
                                  <span>{isCancelling ? 'Proses...' : 'Cancel Push'}</span>
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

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
              {canManagePush && !adminSessionToken && !firebaseIsAdmin && (
                <button
                  type="button"
                  onClick={lockAdmin}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-sm cursor-pointer shrink-0"
                >
                  <Lock className="w-3 h-3" />
                  <span>Kunci</span>
                </button>
              )}
              {canManagePush && (adminSessionToken || firebaseIsAdmin) && (
                <span className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#008d4c] bg-emerald-50 border border-emerald-200 rounded-sm shrink-0">
                  <CheckCircle2 className="w-3 h-3" />
                  <span>Admin Terverifikasi</span>
                </span>
              )}
            </div>

            {!canManagePush ? (
              <form
                onSubmit={(e) => void handleAdminSubmit(e)}
                className="p-4 bg-sky-50/70 border border-sky-200 rounded-sm space-y-3"
              >
                <p className="text-xs text-slate-700 leading-relaxed">
                  {adminStatus.needsSetup
                    ? 'Pengaturan awal (khusus Administrator utama yang sudah login): buat kode sandi pengumuman (minimal 6 karakter) untuk membuka akses kirim notifikasi.'
                    : 'Masukkan kode sandi pengumuman atau masuk dengan akun administrator untuk membuka formulir kirim notifikasi.'}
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
                    className="flex-1 px-3 py-2 text-sm bg-white border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                    required
                  />
                  <button
                    type="submit"
                    disabled={loading}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] disabled:opacity-50 rounded-sm transition-colors cursor-pointer whitespace-nowrap"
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
                    placeholder="Contoh: Pengingat Iuran Kas Majlis"
                    maxLength={100}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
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
                    placeholder="Tulis isi pesan pemberitahuan untuk anggota & pengurus..."
                    maxLength={300}
                    rows={2}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                    required
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    {effectiveSubscriberCount > 0
                      ? `Otomatis mengenali & mengirim ke ${effectiveSubscriberCount} anggota/pengurus terdaftar.`
                      : 'Terkirim ke seluruh pengguna aktif di dalam aplikasi.'}
                  </span>
                  <button
                    type="submit"
                    disabled={loading || !titleInput.trim() || !bodyInput.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] disabled:opacity-50 rounded-sm transition-colors cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {loading
                        ? 'Mengirim...'
                        : effectiveSubscriberCount > 0
                          ? `Kirim Pengumuman (${effectiveSubscriberCount} Penerima)`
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
              <Megaphone className="w-3.5 h-3.5 text-[#1277c9]" />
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
                  {canEdit && canManagePush && (
                    <button
                      type="button"
                      disabled={deletingAnnouncementId === item.id}
                      onClick={() => void deleteAnnouncement(item.id)}
                      aria-label="Hapus pengumuman"
                      title="Hapus pengumuman"
                      className="min-h-[34px] min-w-[34px] flex items-center justify-center p-1.5 text-slate-400 hover:text-[#dd4b39] hover:bg-red-50 rounded-sm transition-colors shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      {deletingAnnouncementId === item.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#dd4b39]" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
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
