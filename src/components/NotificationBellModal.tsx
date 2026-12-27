import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell } from 'lucide-react';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { auth } from '../firebase';
import {
  checkFirebaseAdminAccess,
  subscribeAnnouncementsFromFirestore,
} from '../utils/firestoreSync';
import { formatIndonesianDate, formatRupiah, Modal } from './SharedUI';
import {
  AdminProfile,
  MemberRecord,
  MemberReminderNotification,
  NavSection,
  PasswordResetRequest,
  PaymentSubmission,
  SupportTicket,
} from '../types/sisma';

export interface BroadcastAnnouncementItem {
  id: string;
  title: string;
  body: string;
  sender?: string;
  createdAt: string;
}

export type NotificationTargetTab = 'qris' | 'aduan' | 'reset';

export interface BellFeedItem {
  id: string;
  category: string;
  title: string;
  body: string;
  createdAt: string;
  sender?: string;
  targetSection?: NavSection;
  targetTab?: NotificationTargetTab;
  isUnread: boolean;
  isQueueItem?: boolean;
}

function formatBellTimestamp(iso?: string): string {
  if (!iso) return '-';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  try {
    return new Date(parsed).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return formatIndonesianDate(iso);
  }
}

interface UseBellInboxParams {
  profile: AdminProfile;
  currentMember: MemberRecord | null;
  paymentSubmissions: PaymentSubmission[];
  supportTickets: SupportTicket[];
  passwordResetRequests?: PasswordResetRequest[];
  canEdit: boolean;
  notificationBadgeCount: number;
}

export function useBellNotificationInbox({
  profile,
  currentMember,
  paymentSubmissions,
  supportTickets,
  passwordResetRequests = [],
  canEdit,
  notificationBadgeCount,
}: UseBellInboxParams) {
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [bellLoading, setBellLoading] = useState(false);
  const [firestoreAnnouncements, setFirestoreAnnouncements] = useState<
    BroadcastAnnouncementItem[]
  >([]);
  const [serverAnnouncements, setServerAnnouncements] = useState<BroadcastAnnouncementItem[]>([]);
  const [personalReminders, setPersonalReminders] = useState<MemberReminderNotification[]>([]);
  const deletedAnnIdsRef = useRef<Set<string>>(new Set());

  const seenIdsStorageKey = useMemo(() => {
    const keyPart = (profile.email || profile.name || 'user')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9@._-]+/g, '_');
    return `sisma_bell_seen_ids_v1_${keyPart}`;
  }, [profile.email, profile.name]);

  const readSeenIds = useCallback((storageKey: string): Set<string> => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return new Set();
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return new Set();
      return new Set(parsed.filter((v): v is string => typeof v === 'string'));
    } catch {
      return new Set();
    }
  }, []);

  const [seenIds, setSeenIds] = useState<Set<string>>(() => readSeenIds(seenIdsStorageKey));

  useEffect(() => {
    setSeenIds(readSeenIds(seenIdsStorageKey));
    const onSeenSync = (event: Event) => {
      const detail = (event as CustomEvent<{ storageKey?: string }>).detail;
      if (!detail?.storageKey || detail.storageKey === seenIdsStorageKey) {
        setSeenIds(readSeenIds(seenIdsStorageKey));
      }
    };
    window.addEventListener('sisma:bell-seen-updated', onSeenSync);
    return () => {
      window.removeEventListener('sisma:bell-seen-updated', onSeenSync);
    };
  }, [readSeenIds, seenIdsStorageKey]);

  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(auth.currentUser);
  const [firebaseIsAdmin, setFirebaseIsAdmin] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    const unsub = onAuthStateChanged(auth, (user) => {
      if (!active) return;
      setFirebaseUser(user);
      if (!user) {
        setFirebaseIsAdmin(false);
        setFirestoreAnnouncements([]);
        return;
      }
      void (async () => {
        try {
          const isAdm = await checkFirebaseAdminAccess(user);
          if (active) setFirebaseIsAdmin(isAdm);
        } catch {
          if (active) setFirebaseIsAdmin(false);
        }
      })();
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    if (!firebaseUser || !firebaseUser.emailVerified) return;
    const unsub = subscribeAnnouncementsFromFirestore({
      user: firebaseUser,
      isAdmin: firebaseIsAdmin,
      onAnnouncements: (items) => {
        setFirestoreAnnouncements(
          items.filter((a) => !deletedAnnIdsRef.current.has(a.id)).slice(0, 20)
        );
      },
    });
    return () => unsub();
  }, [firebaseUser, firebaseIsAdmin]);

  const announcements = useMemo<BroadcastAnnouncementItem[]>(() => {
    const byId = new Map<string, BroadcastAnnouncementItem>();
    for (const item of serverAnnouncements) {
      if (!deletedAnnIdsRef.current.has(item.id)) {
        byId.set(item.id, item);
      }
    }
    for (const item of firestoreAnnouncements) {
      if (!deletedAnnIdsRef.current.has(item.id)) {
        byId.set(item.id, item);
      }
    }
    return Array.from(byId.values())
      .sort((a, b) => {
        const ta = Date.parse(a.createdAt);
        const tb = Date.parse(b.createdAt);
        return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
      })
      .slice(0, 20);
  }, [firestoreAnnouncements, serverAnnouncements]);

  const fetchBellInbox = useCallback(
    async (showSpinner = false) => {
      if (showSpinner) setBellLoading(true);
      try {
        let altName = '';
        try {
          altName = localStorage.getItem('sisma_last_registered_username_v1')?.trim() || '';
        } catch {
          altName = '';
        }
        const params = new URLSearchParams({
          email: profile.email || '',
          name: currentMember?.name || profile.name || '',
          ...(altName ? { altName } : {}),
        });
        const [annRes, remRes] = await Promise.all([
          fetch('/api/push/announcements', { cache: 'no-store' }),
          fetch(`/api/push/reminders?${params.toString()}`, { cache: 'no-store' }),
        ]);
        if (annRes.ok) {
          const annJson = (await annRes.json()) as {
            announcements?: BroadcastAnnouncementItem[];
          };
          if (Array.isArray(annJson.announcements)) {
            setServerAnnouncements(
              annJson.announcements
                .filter((a) => !deletedAnnIdsRef.current.has(a.id))
                .slice(0, 20)
            );
          }
        }
        if (remRes.ok) {
          const remJson = (await remRes.json()) as {
            reminders?: MemberReminderNotification[];
          };
          if (Array.isArray(remJson.reminders)) {
            setPersonalReminders(remJson.reminders.slice(0, 20));
          }
        }
      } catch {
        // ignore offline/transient fetch error
      } finally {
        if (showSpinner) setBellLoading(false);
      }
    },
    [currentMember?.name, profile.email, profile.name]
  );

  useEffect(() => {
    void fetchBellInbox(false);
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      void fetchBellInbox(false);
    }, 300_000);
    const onAnnouncement = (event: Event) => {
      const detail = (event as CustomEvent<BroadcastAnnouncementItem>).detail;
      if (detail?.id && detail.title && detail.body) {
        deletedAnnIdsRef.current.delete(detail.id);
        setServerAnnouncements((prev) => [
          detail,
          ...prev.filter((a) => a.id !== detail.id),
        ].slice(0, 20));
      }
      void fetchBellInbox(false);
    };
    const onAnnouncementDeleted = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (id) {
        deletedAnnIdsRef.current.add(id);
        setFirestoreAnnouncements((prev) => prev.filter((a) => a.id !== id));
        setServerAnnouncements((prev) => prev.filter((a) => a.id !== id));
      }
      void fetchBellInbox(false);
    };
    const onRefresh = () => {
      void fetchBellInbox(false);
    };
    window.addEventListener('sisma:announcement', onAnnouncement);
    window.addEventListener('sisma:announcement-deleted', onAnnouncementDeleted);
    window.addEventListener('sisma:member-reminder', onRefresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('sisma:announcement', onAnnouncement);
      window.removeEventListener('sisma:announcement-deleted', onAnnouncementDeleted);
      window.removeEventListener('sisma:member-reminder', onRefresh);
    };
  }, [fetchBellInbox]);

  const bellFeedItems = useMemo<BellFeedItem[]>(() => {
    const items: BellFeedItem[] = [];

    for (const ann of announcements) {
      const itemId = `ann-${ann.id}`;
      items.push({
        id: itemId,
        category: 'Pengumuman Majlis',
        title: ann.title,
        body: ann.body,
        createdAt: ann.createdAt,
        sender: ann.sender,
        isUnread: !seenIds.has(itemId),
      });
    }

    for (const rem of personalReminders) {
      const itemId = `rem-${rem.id}`;
      items.push({
        id: itemId,
        category: 'Pengingat Pribadi',
        title: rem.title,
        body: rem.body,
        createdAt: rem.createdAt,
        sender: rem.sender,
        targetSection: NavSection.KEUANGAN,
        isUnread: !seenIds.has(itemId),
      });
    }

    if (canEdit) {
      for (const req of passwordResetRequests) {
        if (req.status !== 'Menunggu') continue;
        items.push({
          id: `rst-queue-${req.id}`,
          category: 'Reset Password',
          title: `Permintaan Reset: ${req.memberName}`,
          body: `${req.memberEmail}${req.note ? ` — ${req.note}` : ' mengajukan reset kata sandi akun SISMA.'}`,
          createdAt: req.requestedAt,
          sender: req.division || 'Halaman Login',
          targetSection: NavSection.PEMBERITAHUAN,
          targetTab: 'reset',
          isUnread: true,
          isQueueItem: true,
        });
      }

      for (const p of paymentSubmissions) {
        if (p.status !== 'Menunggu') continue;
        items.push({
          id: `qris-queue-${p.id}`,
          category: 'Verifikasi QRIS',
          title: `${p.memberName} · ${formatRupiah(p.amount)}`,
          body: p.note?.trim() || 'Menunggu verifikasi pembayaran iuran QRIS oleh pengurus.',
          createdAt: p.submittedAt,
          targetSection: NavSection.PEMBERITAHUAN,
          targetTab: 'qris',
          isUnread: true,
          isQueueItem: true,
        });
      }

      for (const t of supportTickets) {
        if (t.status === 'Selesai') continue;
        items.push({
          id: `aduan-queue-${t.id}`,
          category: `Pengaduan (${t.status})`,
          title: t.title,
          body: `${t.reporterName || 'Anggota'}: ${t.description}`,
          createdAt: t.createdAt,
          targetSection: NavSection.PEMBERITAHUAN,
          targetTab: 'aduan',
          isUnread: true,
          isQueueItem: true,
        });
      }
    } else {
      const myEmail = profile.email.trim().toLowerCase();
      const myName = (currentMember?.name || profile.name).trim().toLowerCase();

      for (const p of paymentSubmissions) {
        const pEmail = (p.memberEmail || '').trim().toLowerCase();
        const pName = p.memberName.trim().toLowerCase();
        const isMine =
          (Boolean(myEmail) && pEmail === myEmail) ||
          (Boolean(myName) && pName === myName);
        if (!isMine) continue;
        const tsIso = p.reviewedAt || p.submittedAt;
        const itemId = `pay-${p.id}-${p.status}`;
        const statusText =
          p.status === 'Disetujui'
            ? `Pembayaran QRIS sebesar ${formatRupiah(p.amount)} telah disetujui${p.reviewedBy ? ` oleh ${p.reviewedBy}` : ''}.`
            : p.status === 'Ditolak'
              ? `Pembayaran QRIS sebesar ${formatRupiah(p.amount)} ditolak. Silakan cek riwayat mutasi.`
              : `Pengajuan pembayaran QRIS sebesar ${formatRupiah(p.amount)} sedang menunggu verifikasi pengurus.`;
        items.push({
          id: itemId,
          category: `Pembayaran QRIS (${p.status})`,
          title: `Setoran ${formatRupiah(p.amount)}`,
          body: statusText,
          createdAt: tsIso,
          targetSection: NavSection.KEUANGAN,
          isUnread: p.status !== 'Menunggu' && !seenIds.has(itemId),
        });
      }

      for (const t of supportTickets) {
        const tEmail = (t.reporterEmail || '').trim().toLowerCase();
        const tName = (t.reporterName || '').trim().toLowerCase();
        const isMine =
          (Boolean(myEmail) && tEmail === myEmail) ||
          (Boolean(myName) && tName === myName);
        if (!isMine) continue;
        const tsIso = t.repliedAt || t.createdAt;
        const itemId = `tkt-${t.id}-${t.repliedAt || t.status}`;
        items.push({
          id: itemId,
          category: `Pengaduan (${t.status})`,
          title: t.title,
          body: t.adminReply
            ? `Tanggapan ${t.repliedBy || 'Pengurus'}: ${t.adminReply}`
            : t.description,
          createdAt: tsIso,
          targetSection: NavSection.BANTUAN,
          isUnread: Boolean(t.adminReply) && !seenIds.has(itemId),
        });
      }
    }

    return items
      .sort((a, b) => {
        if (Boolean(a.isQueueItem) !== Boolean(b.isQueueItem)) {
          return a.isQueueItem ? -1 : 1;
        }
        const ta = Date.parse(a.createdAt);
        const tb = Date.parse(b.createdAt);
        return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
      })
      .slice(0, 30);
  }, [
    announcements,
    personalReminders,
    seenIds,
    canEdit,
    profile.email,
    profile.name,
    currentMember,
    paymentSubmissions,
    supportTickets,
    passwordResetRequests,
  ]);

  const markFeedItemsSeen = useCallback(
    (items: BellFeedItem[]) => {
      if (items.length === 0) return;
      let didUpdate = false;
      setSeenIds((prev) => {
        const next = new Set(prev);
        let changed = false;
        for (const item of items) {
          if (!next.has(item.id)) {
            next.add(item.id);
            changed = true;
          }
        }
        if (!changed) return prev;
        didUpdate = true;
        const capped = Array.from(next).slice(-150);
        try {
          localStorage.setItem(seenIdsStorageKey, JSON.stringify(capped));
        } catch {
          // ignore storage quota errors
        }
        return new Set(capped);
      });
      if (didUpdate && typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('sisma:bell-seen-updated', {
            detail: { storageKey: seenIdsStorageKey },
          })
        );
      }
    },
    [seenIdsStorageKey]
  );

  useEffect(() => {
    if (notificationsOpen && bellFeedItems.length > 0) {
      markFeedItemsSeen(bellFeedItems);
    }
  }, [notificationsOpen, bellFeedItems, markFeedItemsSeen]);

  const unreadFeedCount = useMemo(
    () => bellFeedItems.filter((item) => item.isUnread && !item.isQueueItem).length,
    [bellFeedItems]
  );

  const bellBadgeCount = (canEdit ? notificationBadgeCount : 0) + unreadFeedCount;

  const openNotifications = useCallback(() => {
    setNotificationsOpen(true);
    markFeedItemsSeen(bellFeedItems);
    // Acknowledge latest announcement & personal reminder delivery when opened in Bell Inbox
    const ackIds: string[] = [];
    if (announcements[0]?.id?.startsWith('ann-')) {
      ackIds.push(announcements[0].id);
    }
    if (personalReminders[0]?.id?.startsWith('rem-')) {
      ackIds.push(personalReminders[0].id);
    }
    const email = profile.email?.trim().toLowerCase() || '';
    const name = (currentMember?.name || profile.name || '').trim();
    if (ackIds.length > 0 && (email || name)) {
      for (const notifId of ackIds) {
        void fetch('/api/push/ack', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          keepalive: true,
          body: JSON.stringify({
            notificationId: notifId,
            email: email || undefined,
            name: name || undefined,
          }),
        }).catch(() => undefined);
      }
    }
    void fetchBellInbox(true);
  }, [
    announcements,
    bellFeedItems,
    currentMember?.name,
    fetchBellInbox,
    markFeedItemsSeen,
    personalReminders,
    profile.email,
    profile.name,
  ]);

  const closeNotifications = useCallback(() => {
    setNotificationsOpen(false);
  }, []);

  return {
    notificationsOpen,
    openNotifications,
    closeNotifications,
    bellLoading,
    bellFeedItems,
    bellBadgeCount,
  };
}

interface NotificationBellModalProps {
  isOpen: boolean;
  onClose: () => void;
  canEdit: boolean;
  notificationBadgeCount: number;
  bellLoading: boolean;
  bellFeedItems: BellFeedItem[];
  onNavigate: (section: NavSection, tab?: NotificationTargetTab) => void;
}

export const NotificationBellModal: React.FC<NotificationBellModalProps> = ({
  isOpen,
  onClose,
  canEdit,
  notificationBadgeCount,
  bellLoading,
  bellFeedItems,
  onNavigate,
}) => (
  <Modal
    isOpen={isOpen}
    onClose={onClose}
    title="Pusat Notifikasi"
    maxWidthClass="max-w-md"
  >
    <div className="space-y-3.5">
      {canEdit && (
        <div className="p-3.5 rounded-sm bg-sky-50 border border-sky-200/80 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#0e62a8]">
              Pemberitahuan &amp; Verifikasi Pengurus
            </p>
            <p className="text-[11px] text-slate-600 mt-0.5">
              {notificationBadgeCount > 0
                ? `${notificationBadgeCount} item menunggu tindak lanjut (QRIS, pengaduan, atau reset password).`
                : 'Semua pengajuan QRIS, pengaduan, dan reset password sudah ditangani.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              onClose();
              onNavigate(NavSection.PEMBERITAHUAN);
            }}
            className="px-3 py-2 text-[11px] font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm shrink-0 cursor-pointer"
          >
            Buka Menu
          </button>
        </div>
      )}

      {bellLoading && bellFeedItems.length === 0 ? (
        <div className="p-5 text-center text-xs text-slate-500">
          Memuat notifikasi terbaru...
        </div>
      ) : bellFeedItems.length === 0 ? (
        <div className="p-6 text-center bg-slate-50 border border-slate-200 rounded-sm">
          <Bell className="w-7 h-7 text-slate-400 mx-auto mb-1.5" />
          <p className="text-xs font-semibold text-slate-700">
            Belum ada notifikasi baru saat ini.
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Pengumuman majlis, pengingat iuran, dan pembaruan status akan tampil di sini.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100 border border-slate-200 rounded-sm max-h-[55vh] overflow-y-auto">
          {bellFeedItems.map((item) => (
            <div
              key={item.id}
              className={`p-3 space-y-1 ${item.isUnread ? 'bg-sky-50/60' : 'bg-white'}`}
            >
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                <span className="font-semibold text-[#0e62a8]">
                  {item.category}
                  {item.sender ? ` · ${item.sender}` : ''}
                </span>
                <span className="font-mono tabular-nums shrink-0">
                  {formatBellTimestamp(item.createdAt)}
                </span>
              </div>
              <p className="text-xs font-semibold text-[#222d32]">{item.title}</p>
              <p className="text-xs text-slate-600 leading-relaxed">{item.body}</p>
              {item.targetSection && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigate(item.targetSection!, item.targetTab);
                    }}
                    className="text-[11px] font-semibold text-[#1277c9] hover:underline cursor-pointer"
                  >
                    Lihat detail menu →
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="flex justify-end pt-2 border-t border-slate-100">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm cursor-pointer"
        >
          Tutup
        </button>
      </div>
    </div>
  </Modal>
);
