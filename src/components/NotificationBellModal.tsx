import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellRing,
  CheckCheck,
  Headphones,
  KeyRound,
  Megaphone,
  QrCode,
  Settings,
} from 'lucide-react';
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

const SHORT_MONTHS_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

function formatBellTimestamp(iso?: string): string {
  if (!iso) return '-';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  try {
    const d = new Date(parsed);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const mon = SHORT_MONTHS_ID[d.getMonth()] || '';
    const yyyy = d.getFullYear();
    return `${hh}:${mm}, ${dd} ${mon} ${yyyy}`;
  } catch {
    return formatIndonesianDate(iso);
  }
}

type NotifFilterKey = 'semua' | 'pembayaran' | 'pengumuman' | 'pengingat' | 'bantuan';

const NOTIF_FILTER_TABS: Array<{ key: NotifFilterKey; label: string }> = [
  { key: 'semua', label: 'Semua Notifikasi' },
  { key: 'pembayaran', label: 'Pembayaran' },
  { key: 'pengumuman', label: 'Pengumuman' },
  { key: 'pengingat', label: 'Pengingat' },
  { key: 'bantuan', label: 'Bantuan' },
];

function getItemFilterKey(item: BellFeedItem): Exclude<NotifFilterKey, 'semua'> {
  const cat = item.category.toLowerCase();
  if (cat.includes('qris') || cat.includes('pembayaran')) return 'pembayaran';
  if (cat.includes('pengingat')) return 'pengingat';
  if (cat.includes('pengaduan') || cat.includes('reset')) return 'bantuan';
  return 'pengumuman';
}

function getItemVisualMeta(item: BellFeedItem): {
  label: string;
  gradient: string;
  accentBg: string;
  Icon: React.ComponentType<{ className?: string }>;
} {
  const cat = item.category.toLowerCase();
  if (cat.includes('qris') || cat.includes('pembayaran')) {
    return {
      label: 'QRIS',
      gradient: 'from-[#0EA5A4] via-[#0F766E] to-[#0D5C56]',
      accentBg: 'bg-white/20',
      Icon: QrCode,
    };
  }
  if (cat.includes('pengingat')) {
    return {
      label: 'IURAN',
      gradient: 'from-[#F59E0B] via-[#EA8A00] to-[#C26A00]',
      accentBg: 'bg-white/20',
      Icon: BellRing,
    };
  }
  if (cat.includes('reset')) {
    return {
      label: 'AKUN',
      gradient: 'from-[#6366F1] via-[#4F46E5] to-[#3730A3]',
      accentBg: 'bg-white/20',
      Icon: KeyRound,
    };
  }
  if (cat.includes('pengaduan')) {
    return {
      label: 'BANTUAN',
      gradient: 'from-[#0284C7] via-[#0369A1] to-[#075985]',
      accentBg: 'bg-white/20',
      Icon: Headphones,
    };
  }
  return {
    label: 'INFO',
    gradient: 'from-[#1D8CE0] via-[#1277C9] to-[#0B528C]',
    accentBg: 'bg-white/20',
    Icon: Megaphone,
  };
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
          fetch('/api/push/announcements'),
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

  const sendPushAckForItems = useCallback(
    (items: BellFeedItem[]) => {
      const email = profile.email?.trim().toLowerCase() || '';
      const name = (currentMember?.name || profile.name || '').trim();
      if (!email && !name) return;
      const ackIds = new Set<string>();
      for (const item of items) {
        if (item.id.startsWith('ann-') || item.id.startsWith('rem-')) {
          ackIds.add(item.id);
        }
      }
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
    },
    [currentMember?.name, profile.email, profile.name]
  );

  const unreadFeedCount = useMemo(
    () => bellFeedItems.filter((item) => item.isUnread && !item.isQueueItem).length,
    [bellFeedItems]
  );

  const bellBadgeCount = (canEdit ? notificationBadgeCount : 0) + unreadFeedCount;

  const markFeedItemSeen = useCallback(
    (item: BellFeedItem) => {
      if (item.isQueueItem || !item.isUnread) return;
      markFeedItemsSeen([item]);
      sendPushAckForItems([item]);
    },
    [markFeedItemsSeen, sendPushAckForItems]
  );

  const markAllFeedItemsSeen = useCallback(() => {
    const unreadItems = bellFeedItems.filter((item) => !item.isQueueItem && item.isUnread);
    if (unreadItems.length === 0) return;
    markFeedItemsSeen(unreadItems);
    sendPushAckForItems(unreadItems);
  }, [bellFeedItems, markFeedItemsSeen, sendPushAckForItems]);

  const openNotifications = useCallback(() => {
    setNotificationsOpen(true);
    void fetchBellInbox(true);
  }, [fetchBellInbox]);

  const closeNotifications = useCallback(() => {
    setNotificationsOpen(false);
  }, []);

  return {
    notificationsOpen,
    openNotifications,
    closeNotifications,
    bellLoading,
    bellFeedItems,
    unreadFeedCount,
    bellBadgeCount,
    markFeedItemSeen,
    markAllFeedItemsSeen,
  };
}

interface NotificationBellModalProps {
  isOpen: boolean;
  onClose: () => void;
  canEdit: boolean;
  notificationBadgeCount: number;
  bellLoading: boolean;
  bellFeedItems: BellFeedItem[];
  unreadFeedCount?: number;
  onMarkItemRead?: (item: BellFeedItem) => void;
  onMarkAllRead?: () => void;
  onNavigate: (section: NavSection, tab?: NotificationTargetTab) => void;
}

export const NotificationBellModal: React.FC<NotificationBellModalProps> = ({
  isOpen,
  onClose,
  canEdit,
  notificationBadgeCount,
  bellLoading,
  bellFeedItems,
  unreadFeedCount,
  onMarkItemRead,
  onMarkAllRead,
  onNavigate,
}) => {
  const [activeTab, setActiveTab] = useState<NotifFilterKey>('semua');
  const [selectedItem, setSelectedItem] = useState<BellFeedItem | null>(null);
  const [isClosing, setIsClosing] = useState(false);
  const [readAllNotice, setReadAllNotice] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const readNoticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (isOpen) {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      setIsClosing(false);
      setActiveTab('semua');
      setSelectedItem(null);
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = prevOverflow;
      };
    }
    return undefined;
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
      if (readNoticeTimerRef.current !== null) {
        window.clearTimeout(readNoticeTimerRef.current);
      }
    };
  }, []);

  const resolvedUnreadCount = useMemo(
    () =>
      typeof unreadFeedCount === 'number'
        ? unreadFeedCount
        : bellFeedItems.filter((item) => item.isUnread && !item.isQueueItem).length,
    [bellFeedItems, unreadFeedCount]
  );

  const handleMarkAllReadClick = useCallback(() => {
    if (!onMarkAllRead || resolvedUnreadCount <= 0) return;
    onMarkAllRead();
    setReadAllNotice(true);
    if (readNoticeTimerRef.current !== null) {
      window.clearTimeout(readNoticeTimerRef.current);
    }
    readNoticeTimerRef.current = window.setTimeout(() => {
      setReadAllNotice(false);
      readNoticeTimerRef.current = null;
    }, 2500);
  }, [onMarkAllRead, resolvedUnreadCount]);

  const handleClose = useCallback(() => {
    if (isClosing) return;
    setSelectedItem(null);
    setIsClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      setIsClosing(false);
      closeTimerRef.current = null;
      onClose();
    }, 200);
  }, [isClosing, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const prevBackHandler = window.__sismaModuleBackPress;
    window.__sismaModuleBackPress = () => {
      if (selectedItem) {
        setSelectedItem(null);
        return true;
      }
      handleClose();
      return true;
    };
    return () => {
      if (prevBackHandler) {
        window.__sismaModuleBackPress = prevBackHandler;
      } else {
        delete window.__sismaModuleBackPress;
      }
    };
  }, [isOpen, selectedItem, handleClose]);

  const filteredItems = useMemo(() => {
    if (activeTab === 'semua') return bellFeedItems;
    return bellFeedItems.filter((item) => getItemFilterKey(item) === activeTab);
  }, [activeTab, bellFeedItems]);

  const tabCounts = useMemo(() => {
    const counts: Record<NotifFilterKey, number> = {
      semua: bellFeedItems.length,
      pembayaran: 0,
      pengumuman: 0,
      pengingat: 0,
      bantuan: 0,
    };
    for (const item of bellFeedItems) {
      counts[getItemFilterKey(item)] += 1;
    }
    return counts;
  }, [bellFeedItems]);

  if (!isOpen) return null;

  return (
    <div
      role="region"
      data-sisma-subpage="true"
      aria-label="Halaman Notifikasi SISMA"
      className={`fixed inset-0 z-50 bg-white flex flex-col overflow-hidden ${
        isClosing
          ? 'animate-sisma-slide-out-right pointer-events-none'
          : 'animate-sisma-slide-in'
      }`}
    >
      {/* Top Solid Blue Header + Pill Filter Tabs */}
      <header className="bg-[#1277C9] text-white pt-[var(--safe-top)] shrink-0 shadow-xs">
        <div className="h-[52px] px-2 flex items-center justify-between max-w-2xl mx-auto">
          <button
            type="button"
            onClick={handleClose}
            aria-label="Kembali"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-white/10 active:bg-white/20 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5 stroke-[2.2]" />
          </button>
          <h1 className="text-[17px] font-bold tracking-tight truncate px-2">
            Notifikasi
          </h1>
          <button
            type="button"
            onClick={() => {
              onClose();
              onNavigate(canEdit ? NavSection.PEMBERITAHUAN : NavSection.PENGATURAN);
            }}
            aria-label={canEdit ? 'Kelola Pemberitahuan' : 'Pengaturan Notifikasi'}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-white/10 active:bg-white/20 transition-colors cursor-pointer"
          >
            <Settings className="w-5 h-5 stroke-[2.1]" />
          </button>
        </div>

        {/* Scrollable Category Pills */}
        <div className="max-w-2xl mx-auto px-3 pb-3 pt-1 flex items-center gap-2 overflow-x-auto no-scrollbar">
          {NOTIF_FILTER_TABS.map((tab) => {
            const isActive = activeTab === tab.key;
            const count = tabCounts[tab.key];
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`shrink-0 px-4 py-1.5 rounded-full text-[12.5px] font-semibold transition-all cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                  isActive
                    ? 'bg-white text-[#1277C9] shadow-2xs'
                    : 'bg-[#0A4E87]/80 text-white/95 hover:bg-[#083F6E]'
                }`}
              >
                <span>{tab.label}</span>
                {count > 0 && tab.key !== 'semua' && (
                  <span
                    className={`min-w-[16px] h-[16px] px-1 rounded-full text-[10px] font-bold leading-none inline-flex items-center justify-center tabular-nums ${
                      isActive ? 'bg-[#E5F1FC] text-[#1277C9]' : 'bg-white/20 text-white'
                    }`}
                  >
                    {count > 99 ? '99+' : count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Scrollable Notification List */}
      <div className="flex-1 overflow-y-auto bg-white pb-[calc(var(--safe-bottom)+1.5rem)]">
        <div className="max-w-2xl mx-auto">
          {canEdit && notificationBadgeCount > 0 && activeTab === 'semua' && (
            <div className="mx-4 mt-3.5 mb-1 px-3.5 py-2.5 rounded-xl bg-[#EEF6FD] border border-[#CBE4FA] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[12px] font-bold text-[#0E5DA1]">
                  {notificationBadgeCount} item menunggu verifikasi pengurus
                </p>
                <p className="text-[11px] text-slate-600 truncate">
                  QRIS, pengaduan anggota, atau permintaan reset password.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigate(NavSection.PEMBERITAHUAN);
                }}
                className="shrink-0 px-3 py-1.5 rounded-lg bg-[#1277C9] hover:bg-[#0E62A8] text-white text-[11px] font-semibold cursor-pointer"
              >
                Kelola
              </button>
            </div>
          )}

          {onMarkAllRead && (resolvedUnreadCount > 0 || readAllNotice) && (
            <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between gap-3">
              <p className="text-[12px] font-medium text-slate-600 tabular-nums">
                {readAllNotice && resolvedUnreadCount === 0
                  ? 'Semua pesan masuk telah ditandai dibaca'
                  : `${resolvedUnreadCount} pesan belum dibaca`}
              </p>
              {resolvedUnreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllReadClick}
                  className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E8F3FC] hover:bg-[#D4E8FA] text-[#0E62A8] text-[11.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <CheckCheck className="w-3.5 h-3.5 stroke-[2.3]" />
                  <span>Baca Semua</span>
                </button>
              )}
            </div>
          )}

          {bellLoading && bellFeedItems.length === 0 ? (
            <div className="px-4 py-14 text-center text-xs text-slate-500">
              Memuat notifikasi terbaru...
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="px-6 py-16 text-center space-y-2">
              <div className="w-14 h-14 rounded-2xl bg-[#EEF6FD] text-[#1277C9] flex items-center justify-center mx-auto mb-1">
                <Bell className="w-7 h-7" />
              </div>
              <p className="text-[13.5px] font-bold text-[#1F2937]">
                Belum ada notifikasi di kategori ini
              </p>
              <p className="text-[12px] text-slate-500 max-w-xs mx-auto leading-relaxed">
                Pengumuman majlis, pengingat iuran, verifikasi pembayaran, dan informasi SISMA akan muncul di sini.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredItems.map((item) => {
                const visual = getItemVisualMeta(item);
                const VisualIcon = visual.Icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (!item.isQueueItem && item.isUnread) {
                        onMarkItemRead?.(item);
                      }
                      if (item.targetSection) {
                        onClose();
                        onNavigate(item.targetSection, item.targetTab);
                      } else {
                        setSelectedItem(item);
                      }
                    }}
                    className={`w-full text-left px-4 py-4 flex items-center justify-between gap-4 transition-colors cursor-pointer hover:bg-slate-50 active:bg-slate-100/70 ${
                      item.isUnread || item.isQueueItem ? 'bg-[#F4F9FE]' : 'bg-white'
                    }`}
                  >
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400 tabular-nums">
                        {(item.isUnread || item.isQueueItem) && (
                          <span
                            aria-hidden="true"
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              item.isQueueItem ? 'bg-[#F59E0B]' : 'bg-[#1277C9]'
                            }`}
                          />
                        )}
                        <span>{formatBellTimestamp(item.createdAt)}</span>
                      </div>
                      <p className="text-[13.5px] font-bold text-[#1F2937] leading-[1.35] line-clamp-2">
                        {item.title}
                      </p>
                      <p className="text-[12px] text-slate-500 leading-[1.45] line-clamp-2">
                        {item.body}
                      </p>
                    </div>

                    {/* Right-side rounded thumbnail graphic matching reference */}
                    <div
                      aria-hidden="true"
                      className={`relative w-[62px] h-[68px] rounded-[14px] bg-gradient-to-br ${visual.gradient} text-white shrink-0 overflow-hidden shadow-[0_3px_10px_rgba(15,23,42,0.12)] flex flex-col items-center justify-between py-2 px-1.5`}
                    >
                      <span
                        className="absolute -top-4 -right-4 w-11 h-11 rounded-full bg-white/15"
                      />
                      <span
                        className={`relative w-8 h-8 rounded-xl ${visual.accentBg} flex items-center justify-center mt-0.5`}
                      >
                        <VisualIcon className="w-[18px] h-[18px] stroke-[2.2]" />
                      </span>
                      <span className="relative text-[8.5px] font-bold tracking-wider uppercase text-white/95 leading-none">
                        {visual.label}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Detail Modal for plain announcements / messages */}
      <Modal
        isOpen={Boolean(selectedItem)}
        onClose={() => setSelectedItem(null)}
        title={selectedItem?.category || 'Detail Notifikasi'}
        maxWidthClass="max-w-md"
      >
        {selectedItem && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
              <span className="font-semibold text-[#1277C9]">
                {selectedItem.sender || 'Pengurus Majlis'}
              </span>
              <span className="tabular-nums">
                {formatBellTimestamp(selectedItem.createdAt)}
              </span>
            </div>
            <h3 className="text-[14.5px] font-bold text-[#1F2937] leading-snug">
              {selectedItem.title}
            </h3>
            <p className="text-[12.5px] text-slate-600 leading-relaxed whitespace-pre-line">
              {selectedItem.body}
            </p>
            <div className="pt-2 flex justify-end gap-2 border-t border-slate-100">
              {selectedItem.targetSection && (
                <button
                  type="button"
                  onClick={() => {
                    const target = selectedItem.targetSection!;
                    const tab = selectedItem.targetTab;
                    setSelectedItem(null);
                    onClose();
                    onNavigate(target, tab);
                  }}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#1277C9] hover:bg-[#0E62A8] rounded-lg cursor-pointer"
                >
                  Buka Menu
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
