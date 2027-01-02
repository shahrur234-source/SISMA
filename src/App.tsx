import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  BarChart3,
  Bell,
  CalendarCheck,
  Check,
  ChevronRight,
  Coins,
  Copy,
  FileSpreadsheet,
  FileText,
  Headphones,
  History,
  Home,
  Landmark,
  LogOut,
  Menu,
  Music,
  Package,
  QrCode,
  Receipt,
  ScrollText,
  Settings,
  ShieldCheck,
  User,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AccessLogView } from './components/AccessLogView';
import { ActivitiesView } from './components/ActivitiesView';
import { ArisanView } from './components/ArisanView';
import { AssetsView } from './components/AssetsView';
import { AuditLogView } from './components/AuditLogView';
import { BendaharaKegiatanView } from './components/BendaharaKegiatanView';
import { BendaharaUtamaView } from './components/BendaharaUtamaView';
import { DashboardView } from './components/DashboardView';
import { FirstInstallNotificationPrompt } from './components/FirstInstallNotificationPrompt';
import { HelpCenterView } from './components/HelpCenterView';
import { KeuanganView } from './components/KeuanganView';
import {
  KinerjaPengurusView,
  resolveEKinerjaAllowedRoles,
} from './components/KinerjaPengurusView';
import { KtaDigitalView } from './components/KtaDigitalView';
import { KtaVerifyView } from './components/KtaVerifyView';
import { getKtaVerifyFromUrl, KtaScanPayload } from './utils/ktaPayload';
import { LoginView } from './components/LoginView';
import { MajlisProfileView } from './components/MajlisProfileView';
import { MembersView } from './components/MembersView';
import { MobileHomeView } from './components/MobileHomeView';
import { NotificationsCenterView } from './components/NotificationsCenterView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import {
  playNotificationSound,
  setupNotificationAudioUnlock,
} from './utils/notificationSound';
import {
  ensurePushSubscribedOnUserAction,
  hasBackgroundTagNotified,
  markBackgroundTagNotified,
  saveBackgroundNotificationIdentity,
  showStatusBarNotification,
  syncGrantedPushSubscription,
} from './utils/pushHelper';
import {
  applyNativeStatusBarColor,
  clearClientVisitToken,
  consumePendingNativeAuthCallback,
  getClientPlatformHint,
  getNativeLastNotifiedAnnId,
  getNativeLastNotifiedReminderId,
  initNativeNotifications,
  isNativeAndroidApp,
  isStandaloneMobilePwa,
  openExternalBrowser,
  readClientVisitToken,
  saveClientVisitToken,
  syncNativeSessionState,
} from './utils/nativePushHelper';
import {
  ActiveMobileGoogleSession,
  MOBILE_GOOGLE_BC_NAME,
  MOBILE_GOOGLE_STORAGE_KEY,
  MobileGoogleChromeBridgeView,
} from './components/MobileGoogleAuthModal';
import {
  NotificationBellModal,
  NotificationTargetTab,
  useBellNotificationInbox,
} from './components/NotificationBellModal';
import { QosidahView } from './components/QosidahView';
import { ComingSoonSheet } from './components/ComingSoonSheet';
import { QrisPaymentSheet } from './components/QrisPaymentSheet';
import { ReportsView } from './components/ReportsView';
import { SekretarisView } from './components/SekretarisView';
import { SettingsView } from './components/SettingsView';
import { MobileSplashScreen } from './components/MobileSplashScreen';
import { SismaLaunchCountdownModal } from './components/SismaLaunchCountdownModal';
import { AdminPreviewRoleId, AdminRoleDropdown } from './components/AdminRoleDropdown';
import {
  getSavedAdminOrgMeta,
  getSavedSessionKind,
  getSavedUserAvatar,
  isArisanEditorRole,
  isBendaharaKegiatanEditorRole,
  isBendaharaUtamaEditorRole,
  isBroadcastRole,
  isDefaultBundledAvatarUrl,
  isManagerRole,
  isSekretarisEditorRole,
  saveSessionKind,
  SismaLogo,
  toLocalIsoDate,
  useIsLaptopLayout,
  UserAvatar,
} from './components/SharedUI';
import { SkPengurusView } from './components/SkPengurusView';
import { VisitorsView } from './components/VisitorsView';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  onIdTokenChanged,
  signInWithCredential,
  signInWithPopup,
  signOut,
  User as FirebaseUser,
} from 'firebase/auth';
import { INITIAL_SISMA_STATE } from './data/initialData';
import { auth, BOOTSTRAPPED_ADMIN_EMAIL, googleProvider } from './firebase';
import { useSismaStore } from './hooks/useSismaStore';
import {
  AccessLogRecord,
  MemberRecord,
  MemberReminderNotification,
  NavSection,
  SkKepengurusanRecord,
  SkLegalitasCategory,
  SkLegalitasMap,
} from './types/sisma';
import {
  checkFirebaseAdminAccess,
  deleteRegisteredAccountFromFirestore,
  ensureUserProfileDoc,
  recordRegisteredAccountInFirestore,
  RegisteredAccountRecord,
  subscribeAnnouncementsFromFirestore,
  subscribeMyFirebaseAdminAccess,
  subscribeSkPengurus,
  verifyRegisteredGoogleAccountInFirestore,
} from './utils/firestoreSync';
import { apiFetch, getDirectGasWebAppUrl, setRuntimeGasWebAppUrl, setSheetsSessionToken } from './utils/sheetsApi';

type NavGroup =
  | 'Utama'
  | 'Keuangan'
  | 'Anggota & Organisasi'
  | 'Operasional'
  | 'Laporan & Audit'
  | 'Bantuan & Akun';

interface NavItem {
  id: NavSection;
  label: string;
  breadcrumb: string;
  icon: React.ComponentType<{ className?: string }>;
  group: NavGroup;
  managerOnly?: boolean;
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  // 1. Utama
  {
    id: NavSection.BERANDA,
    label: 'Beranda',
    breadcrumb: 'Dasbor',
    icon: Home,
    group: 'Utama',
  },
  {
    id: NavSection.PEMBERITAHUAN,
    label: 'Pemberitahuan',
    breadcrumb: 'Pemberitahuan & Verifikasi',
    icon: Bell,
    group: 'Utama',
    managerOnly: true,
  },
  {
    id: NavSection.KEGIATAN,
    label: 'Kegiatan & Program',
    breadcrumb: 'Kegiatan & Program',
    icon: ArrowLeftRight,
    group: 'Utama',
  },

  // 2. Keuangan
  {
    id: NavSection.BENDAHARA_UTAMA,
    label: 'Bendahara Utama',
    breadcrumb: 'Kas Utama Majlis',
    icon: Wallet,
    group: 'Keuangan',
    managerOnly: true,
  },
  {
    id: NavSection.BENDAHARA_KEGIATAN,
    label: 'Bendahara Kegiatan',
    breadcrumb: 'Keuangan & LPJ Kegiatan',
    icon: Wallet,
    group: 'Keuangan',
    managerOnly: true,
  },
  {
    id: NavSection.KEUANGAN,
    label: 'Mutasi & Statement',
    breadcrumb: 'Laporan Statement Anggota',
    icon: Receipt,
    group: 'Keuangan',
  },
  {
    id: NavSection.ARISAN,
    label: 'Arisan',
    breadcrumb: 'Arisan',
    icon: Coins,
    group: 'Keuangan',
  },

  // 3. Anggota & Organisasi
  {
    id: NavSection.ANGGOTA,
    label: 'Data Anggota',
    breadcrumb: 'Data Anggota',
    icon: Users,
    group: 'Anggota & Organisasi',
  },
  {
    id: NavSection.KTA_DIGITAL,
    label: 'KTA Digital',
    breadcrumb: 'Kartu Tanda Anggota',
    icon: QrCode,
    group: 'Anggota & Organisasi',
  },
  {
    id: NavSection.SK_PENGURUS,
    label: 'SK & Legalitas',
    breadcrumb: 'SK & Legalitas',
    icon: ScrollText,
    group: 'Anggota & Organisasi',
  },
  {
    id: NavSection.PROFIL_MAJLIS,
    label: 'Profil Majlis',
    breadcrumb: 'Profil & Sejarah Majlis',
    icon: Landmark,
    group: 'Anggota & Organisasi',
  },

  // 4. Operasional
  {
    id: NavSection.SEKRETARIS,
    label: 'Sekretaris',
    breadcrumb: 'Administrasi Sekretaris',
    icon: FileText,
    group: 'Operasional',
    managerOnly: true,
  },
  {
    id: NavSection.DIVISI_ASET,
    label: 'Inventaris',
    breadcrumb: 'Inventaris & Aset',
    icon: Package,
    group: 'Operasional',
  },
  {
    id: NavSection.QOSIDAH,
    label: 'Qosidah',
    breadcrumb: 'Lirik Qosidah & Sholawat',
    icon: Music,
    group: 'Operasional',
  },

  // 5. Laporan & Audit
  {
    id: NavSection.LAPORAN,
    label: 'Laporan',
    breadcrumb: 'Rekap & Laporan Majlis',
    icon: FileSpreadsheet,
    group: 'Laporan & Audit',
  },
  {
    id: NavSection.ACCESS_LOG,
    label: 'Log Kunjungan',
    breadcrumb: 'Log Masuk & Kunjungan',
    icon: UserCheck,
    group: 'Laporan & Audit',
    managerOnly: true,
  },
  {
    id: NavSection.AUDIT_LOG,
    label: 'Jejak Audit',
    breadcrumb: 'Log Aktivitas Pengurus',
    icon: History,
    group: 'Laporan & Audit',
    managerOnly: true,
  },
  {
    id: NavSection.KINERJA_PENGURUS,
    label: 'E-Kinerja',
    breadcrumb: 'E-Kinerja',
    icon: BarChart3,
    group: 'Laporan & Audit',
    managerOnly: true,
  },

  // 6. Bantuan & Akun
  {
    id: NavSection.BANTUAN,
    label: 'Pusat Bantuan',
    breadcrumb: 'Pusat Bantuan',
    icon: Headphones,
    group: 'Bantuan & Akun',
  },
  {
    id: NavSection.PENGATURAN,
    label: 'Pengaturan Akun',
    breadcrumb: 'Pengaturan Akun',
    icon: Settings,
    group: 'Bantuan & Akun',
  },
];

function isNavAllowedForAdminPreviewRole(
  item: NavItem,
  previewRole: AdminPreviewRoleId
): boolean {
  if (previewRole === 'administrator') return true;
  if (item.adminOnly) return false;
  if (previewRole === 'anggota') {
    return !item.managerOnly;
  }
  if (previewRole === 'kepala_majlis') {
    return (
      item.id !== NavSection.SEKRETARIS &&
      item.id !== NavSection.BENDAHARA_UTAMA &&
      item.id !== NavSection.BENDAHARA_KEGIATAN
    );
  }
  if (previewRole === 'bendahara_utama') {
    return (
      item.id !== NavSection.SEKRETARIS &&
      item.id !== NavSection.BENDAHARA_KEGIATAN &&
      item.id !== NavSection.ACCESS_LOG &&
      item.id !== NavSection.AUDIT_LOG
    );
  }
  if (previewRole === 'bendahara_kegiatan') {
    return (
      item.id !== NavSection.SEKRETARIS &&
      item.id !== NavSection.BENDAHARA_UTAMA &&
      item.id !== NavSection.ACCESS_LOG &&
      item.id !== NavSection.AUDIT_LOG
    );
  }
  if (previewRole === 'sekretaris') {
    return (
      item.id !== NavSection.BENDAHARA_UTAMA &&
      item.id !== NavSection.BENDAHARA_KEGIATAN &&
      item.id !== NavSection.ACCESS_LOG &&
      item.id !== NavSection.AUDIT_LOG
    );
  }
  return true;
}

export default function App() {
  const INACTIVITY_TIMEOUT_MS = 10 * 60 * 1000; // 10 menit
  const AUTH_STORAGE_KEY = 'sisma_hijratulfata_auth';
  const LAST_ACTIVITY_STORAGE_KEY = 'sisma_hijratulfata_last_activity';
  const SESSION_TOKEN_STORAGE_KEY = 'sisma_hijratulfata_session_token';
  const SEEN_REMINDERS_STORAGE_KEY = 'sisma_seen_reminders_v1';
  const NOTIFIED_MANAGER_ALERTS_KEY = 'sisma_notified_manager_alerts_v1';
  const DISMISSED_BANNERS_STORAGE_KEY = 'sisma_dismissed_banners_v1';
  const LAST_MEMBER_IDENTITY_KEY = 'sisma_last_member_identity_v1';
  const LAST_LOGIN_METHOD_KEY = 'sisma_last_login_method_v1';
  const LAST_GOOGLE_EMAIL_KEY = 'sisma_last_google_email_v1';
  const LAST_GOOGLE_NAME_KEY = 'sisma_last_google_name_v1';
  const LAST_REGISTERED_USERNAME_KEY = 'sisma_last_registered_username_v1';
  const LAST_REGISTERED_EMAIL_KEY = 'sisma_last_registered_email_v1';

  const initialSessionState = (() => {
    try {
      const isGasDirect = Boolean(getDirectGasWebAppUrl());
      if (!isGasDirect) {
        localStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
      }
      const authed = localStorage.getItem(AUTH_STORAGE_KEY) === 'true';
      if (!authed) {
        localStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
        sessionStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
        return { authed: false, expired: false };
      }
      const rawLast = localStorage.getItem(LAST_ACTIVITY_STORAGE_KEY);
      const lastTs = rawLast ? Number(rawLast) : NaN;
      if (Number.isFinite(lastTs) && Date.now() - lastTs >= INACTIVITY_TIMEOUT_MS) {
        localStorage.removeItem(AUTH_STORAGE_KEY);
        localStorage.removeItem(LAST_ACTIVITY_STORAGE_KEY);
        localStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
        sessionStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
        return { authed: false, expired: true };
      }
      return { authed: true, expired: false };
    } catch {
      return { authed: false, expired: false };
    }
  })();

  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(initialSessionState.authed);
  const [showMobileSplash, setShowMobileSplash] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    if (window.innerWidth >= 1024) return false;
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('sisma_mobile_auth') || params.get('kta')) return false;
    } catch {
      // ignore query parse errors
    }
    return true;
  });
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<boolean>(
    initialSessionState.expired
  );
  useEffect(() => {
    if (!sessionExpiredNotice || isAuthenticated || showMobileSplash) return;
    const timer = window.setTimeout(() => {
      setSessionExpiredNotice(false);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [sessionExpiredNotice, isAuthenticated, showMobileSplash]);
  const [adminSessionToken, setAdminSessionToken] = useState<string | null>(() => {
    if (!initialSessionState.authed || !getDirectGasWebAppUrl()) return null;
    try {
      const saved = (
        localStorage.getItem(SESSION_TOKEN_STORAGE_KEY) ||
        sessionStorage.getItem(SESSION_TOKEN_STORAGE_KEY) ||
        ''
      ).trim();
      return saved || null;
    } catch {
      return null;
    }
  });
  const [firebaseAuthReady, setFirebaseAuthReady] = useState<boolean>(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [firebaseIsAdmin, setFirebaseIsAdmin] = useState<boolean>(false);
  const firebaseUserRef = useRef<FirebaseUser | null>(null);
  firebaseUserRef.current = firebaseUser;

  const MOBILE_GOOGLE_SESSION_STORAGE_KEY = 'sisma_active_mobile_google_session_v1';
  const [mobileGoogleSession, setMobileGoogleSession] =
    useState<ActiveMobileGoogleSession | null>(() => {
      try {
        const raw = sessionStorage.getItem(MOBILE_GOOGLE_SESSION_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as ActiveMobileGoogleSession;
        if (parsed?.sessionId && parsed?.readSecret && parsed?.startToken && parsed.expiresAt > Date.now()) {
          return parsed;
        }
      } catch {
        // ignore storage errors
      }
      return null;
    });
  const [mobileGoogleError, setMobileGoogleError] = useState('');
  const [mobileGoogleStatusMsg, setMobileGoogleStatusMsg] = useState('');
  const [mobileGoogleSubmittingCode, setMobileGoogleSubmittingCode] = useState(false);
  const completingMobileGoogleRef = useRef(false);
  const recentlyVerifiedGoogleUidRef = useRef<{ uid: string; isAdmin: boolean; at: number } | null>(null);
  const mobileGoogleSessionRef = useRef<ActiveMobileGoogleSession | null>(null);
  mobileGoogleSessionRef.current = mobileGoogleSession;

  useEffect(() => {
    let wasFirebaseSignedIn = false;
    let unsubscribeAdminRole: (() => void) | null = null;
    const stopAdminRoleListener = () => {
      if (unsubscribeAdminRole) {
        unsubscribeAdminRole();
        unsubscribeAdminRole = null;
      }
    };

    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      stopAdminRoleListener();
      setFirebaseUser(user);
      if (!user) {
        setFirebaseIsAdmin(false);
        setFirebaseAuthReady(true);
        if (wasFirebaseSignedIn) {
          wasFirebaseSignedIn = false;
          setAdminSessionToken(null);
        }
        return;
      }
      wasFirebaseSignedIn = true;
      const recent = recentlyVerifiedGoogleUidRef.current;
      if (recent && recent.uid === user.uid && Date.now() - recent.at < 60_000) {
        setFirebaseIsAdmin(recent.isAdmin);
        setFirebaseAuthReady(true);
        unsubscribeAdminRole = subscribeMyFirebaseAdminAccess(user, (liveIsAdmin) => {
          setFirebaseIsAdmin(liveIsAdmin);
        });
        return;
      }
      void (async () => {
        try {
          const [idToken, fsReg] = await Promise.all([
            user.getIdToken().catch(() => ''),
            verifyRegisteredGoogleAccountInFirestore(user),
          ]);
          if (idToken) {
            setAdminSessionToken(idToken);
          }
          if (fsReg.registered) {
            await ensureUserProfileDoc(user);
            setFirebaseIsAdmin(fsReg.isAdmin);
          } else {
            const isAdm = await checkFirebaseAdminAccess(user);
            setFirebaseIsAdmin(isAdm);
          }
          unsubscribeAdminRole = subscribeMyFirebaseAdminAccess(user, (liveIsAdmin) => {
            setFirebaseIsAdmin(liveIsAdmin);
          });
        } catch {
          setFirebaseIsAdmin(false);
        } finally {
          setFirebaseAuthReady(true);
        }
      })();
    });

    const unsubscribeToken = onIdTokenChanged(auth, (user) => {
      if (!user) return;
      void user
        .getIdToken()
        .then((token) => {
          if (token) setAdminSessionToken(token);
        })
        .catch(() => {});
    });

    return () => {
      stopAdminRoleListener();
      unsubscribeAuth();
      unsubscribeToken();
    };
  }, []);

  const {
    state,
    registeredAccounts,
    applyRegisteredAccounts,
    removeRegisteredAccountLocal,
    updateProfile,
    updateLetterLogo,
    updateKopSurat,
    applyProfileEmailChange,
    addActivity,
    updateActivity,
    deleteActivity,
    addMember,
    upsertMemberLocal,
    addMembersBatch,
    updateMember,
    deleteMember,
    deduplicateMembers,
    addAsset,
    updateAsset,
    deleteAsset,
    addVisitor,
    updateVisitor,
    deleteVisitor,
    addSekretarisDoc,
    updateSekretarisDoc,
    deleteSekretarisDoc,
    addBendaharaUtamaRecord,
    updateBendaharaUtamaRecord,
    deleteBendaharaUtamaRecord,
    addBendaharaKegiatanRecord,
    updateBendaharaKegiatanRecord,
    deleteBendaharaKegiatanRecord,
    addArisanParticipant,
    toggleArisanPaid,
    toggleArisanMonthlyCheck,
    deleteArisanParticipant,
    addArisanExpense,
    deleteArisanExpense,
    updateArisanConfig,
    startNextArisanRound,
    resetArisanCycle,
    submitQrisPayment,
    approveQrisPayment,
    rejectQrisPayment,
    deleteQrisPayment,
    addSupportTicket,
    updateSupportTicket,
    deleteSupportTicket,
    submitPasswordResetRequest,
    approvePasswordReset,
    rejectPasswordReset,
    completePasswordResetForMember,
    deletePasswordReset,
    upsertQosidahItem,
    deleteQosidahItem,
    exportBackupPayload,
    restoreBackupPayload,
    resetAllData,
  } = useSismaStore(adminSessionToken, {
    authReady: firebaseAuthReady,
    user: firebaseUser,
    isAdmin: firebaseIsAdmin,
  });
  const [liveBanner, setLiveBanner] = useState<{
    id: string;
    title: string;
    body: string;
    targetSection?: NavSection;
    targetTab?: NotificationTargetTab;
  } | null>(null);
  const liveBannerRef = useRef<{
    id: string;
    title: string;
    body: string;
    targetSection?: NavSection;
    targetTab?: NotificationTargetTab;
  } | null>(null);
  const dismissedBannerIdsRef = useRef<Set<string>>(new Set());

  const readPersistedIdList = useCallback((storageKey: string): string[] => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed)
        ? parsed.filter((x): x is string => typeof x === 'string' && x.length > 0)
        : [];
    } catch {
      return [];
    }
  }, []);

  const hasPersistedId = useCallback(
    (storageKey: string, id: string): boolean => {
      if (!id) return false;
      return readPersistedIdList(storageKey).includes(id);
    },
    [readPersistedIdList]
  );

  const recordPersistedIds = useCallback(
    (storageKey: string, ids: string[], maxItems = 150): void => {
      const clean = ids.map((id) => id.trim()).filter(Boolean);
      if (clean.length === 0) return;
      try {
        const existing = readPersistedIdList(storageKey);
        const merged = Array.from(new Set([...clean, ...existing])).slice(0, maxItems);
        localStorage.setItem(storageKey, JSON.stringify(merged));
      } catch {
        // ignore storage errors
      }
    },
    [readPersistedIdList]
  );

  const showLiveBanner = useCallback(
    (banner: {
      id: string;
      title: string;
      body: string;
      targetSection?: NavSection;
      targetTab?: NotificationTargetTab;
    }) => {
      if (!banner?.id) return;
      if (dismissedBannerIdsRef.current.has(banner.id)) return;
      if (hasPersistedId(DISMISSED_BANNERS_STORAGE_KEY, banner.id)) {
        dismissedBannerIdsRef.current.add(banner.id);
        return;
      }
      if (liveBannerRef.current?.id === banner.id) return;
      liveBannerRef.current = banner;
      setLiveBanner(banner);
    },
    [DISMISSED_BANNERS_STORAGE_KEY, hasPersistedId]
  );

  const dismissLiveBanner = useCallback(() => {
    const current = liveBannerRef.current;
    if (current) {
      dismissedBannerIdsRef.current.add(current.id);
      if (
        current.id.startsWith('rst-banner-') ||
        current.id.startsWith('qris-banner-') ||
        current.id.startsWith('ticket-banner-') ||
        current.id.startsWith('local-')
      ) {
        recordPersistedIds(DISMISSED_BANNERS_STORAGE_KEY, [current.id], 150);
      } else if (!current.id.startsWith('rem-') && !current.id.startsWith('rst-')) {
        try {
          localStorage.setItem('sisma_last_seen_announcement', current.id);
        } catch {
          // ignore
        }
      }
    }
    liveBannerRef.current = null;
    setLiveBanner(null);
  }, [DISMISSED_BANNERS_STORAGE_KEY, recordPersistedIds]);
  const lastActivityRef = useRef<number>(Date.now());
  const [activeSection, setActiveSection] = useState<NavSection>(NavSection.BERANDA);
  const [adminPreviewRole, setAdminPreviewRole] =
    useState<AdminPreviewRoleId>('administrator');
  const [subPageTitle, setSubPageTitle] = useState<string | null>(null);
  const [navDirection, setNavDirection] = useState<'forward' | 'back'>('forward');
  const [requestedNotificationsTab, setRequestedNotificationsTab] =
    useState<NotificationTargetTab | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [quickSheetOpen, setQuickSheetOpen] = useState(false);
  const [qrisSheetOpen, setQrisSheetOpen] = useState(false);
  const [qosidahComingSoonOpen, setQosidahComingSoonOpen] = useState(false);
  const qosidahComingSoonOpenRef = useRef<boolean>(false);
  qosidahComingSoonOpenRef.current = qosidahComingSoonOpen;
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const logoutConfirmOpenRef = useRef<boolean>(false);
  logoutConfirmOpenRef.current = logoutConfirmOpen;
  const [skDocuments, setSkDocuments] = useState<SkLegalitasMap>({});
  const [beritaAcaraItems, setBeritaAcaraItems] = useState<SkKepengurusanRecord[]>([]);
  const [skPengurus, setSkPengurus] = useState<SkKepengurusanRecord | null>(null);
  const [skPengurusLoading, setSkPengurusLoading] = useState<boolean>(true);
  const [initialSkUploadCategory, setInitialSkUploadCategory] =
    useState<SkLegalitasCategory | null>(null);
  const hasFirestoreSkRef = useRef<boolean>(false);
  const isLaptop = useIsLaptopLayout();

  const applySkDocumentUpdate = useCallback(
    (category: SkLegalitasCategory, doc: SkKepengurusanRecord | null) => {
      if (category === 'berita_acara') {
        if (doc) {
          setBeritaAcaraItems((prev) => [
            doc,
            ...prev.filter((item) => item.id !== doc.id),
          ]);
        }
        return;
      }
      setSkDocuments((prev) => ({
        ...prev,
        [category]: doc,
      }));
      if (category === 'sk_kepengurusan') {
        setSkPengurus(doc);
      }
    },
    []
  );

  const handleBeritaAcaraAdded = useCallback((doc: SkKepengurusanRecord) => {
    setBeritaAcaraItems((prev) => [doc, ...prev.filter((item) => item.id !== doc.id)]);
  }, []);

  const handleBeritaAcaraDeleted = useCallback((id: string) => {
    setBeritaAcaraItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const refreshSkPengurus = useCallback(async () => {
    if (hasFirestoreSkRef.current) {
      setSkPengurusLoading(false);
      return;
    }
    try {
      const res = await fetch('/api/sk-pengurus');
      if (!res.ok) return;
      const data = (await res.json()) as {
        sk?: SkKepengurusanRecord | null;
        items?: SkLegalitasMap;
        beritaAcaraItems?: SkKepengurusanRecord[];
      };
      if (
        data &&
        ('sk' in data || 'items' in data || 'beritaAcaraItems' in data) &&
        !hasFirestoreSkRef.current
      ) {
        const nextItems: SkLegalitasMap =
          data.items && typeof data.items === 'object'
            ? data.items
            : { sk_kepengurusan: data.sk || null };
        setSkDocuments(nextItems);
        setSkPengurus(nextItems.sk_kepengurusan ?? data.sk ?? null);
        if (Array.isArray(data.beritaAcaraItems)) {
          setBeritaAcaraItems(data.beritaAcaraItems);
        }
      }
    } catch {
      // ignore offline error
    } finally {
      setSkPengurusLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribeSk = subscribeSkPengurus((sk, hasDoc, items, baList) => {
      hasFirestoreSkRef.current = hasDoc;
      if (hasDoc) {
        const nextItems: SkLegalitasMap =
          items && typeof items === 'object' ? items : { sk_kepengurusan: sk };
        setSkDocuments(nextItems);
        setSkPengurus(nextItems.sk_kepengurusan ?? sk ?? null);
        if (Array.isArray(baList)) {
          setBeritaAcaraItems(baList);
        }
        setSkPengurusLoading(false);
      } else {
        void refreshSkPengurus();
      }
    });

    void refreshSkPengurus();
    const handleSkUpdated = (event: Event) => {
      const customEvent = event as CustomEvent<
        | SkKepengurusanRecord
        | { sk?: SkKepengurusanRecord | null; category?: SkLegalitasCategory; deletedId?: string }
        | null
      >;
      const raw = customEvent.detail ?? null;
      if (raw && typeof raw === 'object' && ('sk' in raw || 'deletedId' in raw)) {
        const cat: SkLegalitasCategory = raw.category || raw.sk?.category || 'sk_kepengurusan';
        if (cat === 'berita_acara' && raw.deletedId) {
          handleBeritaAcaraDeleted(raw.deletedId);
        } else {
          applySkDocumentUpdate(cat, raw.sk ?? null);
        }
      } else {
        const doc = (raw as SkKepengurusanRecord | null) ?? null;
        const cat: SkLegalitasCategory = doc?.category || 'sk_kepengurusan';
        applySkDocumentUpdate(cat, doc);
      }
      setSkPengurusLoading(false);
    };
    const handleRefreshTrigger = () => {
      if (document.visibilityState === 'visible') {
        void refreshSkPengurus();
      }
    };
    const handleOnline = () => {
      void refreshSkPengurus();
    };
    window.addEventListener('sisma:sk-updated', handleSkUpdated);
    window.addEventListener('focus', handleRefreshTrigger);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleRefreshTrigger);
    return () => {
      unsubscribeSk();
      window.removeEventListener('sisma:sk-updated', handleSkUpdated);
      window.removeEventListener('focus', handleRefreshTrigger);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleRefreshTrigger);
    };
  }, [refreshSkPengurus]);

  useEffect(() => {
    if (isAuthenticated && activeSection === NavSection.SK_PENGURUS) {
      void refreshSkPengurus();
    }
  }, [isAuthenticated, activeSection, refreshSkPengurus]);

  // Listen to live announcements in Firebase Firestore so all signed-in members receive broadcasts immediately
  useEffect(() => {
    if (!firebaseUser || !firebaseUser.emailVerified) return;
    let firstSnap = true;
    const unsub = subscribeAnnouncementsFromFirestore({
      user: firebaseUser,
      isAdmin: firebaseIsAdmin,
      onAnnouncements: (items) => {
        const activeBannerId = liveBannerRef.current?.id || '';
        if (activeBannerId.startsWith('ann-')) {
          const stillExists = items.some((a) => a.id === activeBannerId);
          if (!stillExists) {
            dismissLiveBanner();
          }
        }

        const latest = items[0];
        if (!latest) return;
        let lastSeen = '';
        let lastNotified = '';
        let lastAnnTs = 0;
        try {
          lastSeen = localStorage.getItem('sisma_last_seen_announcement') || '';
          lastNotified = localStorage.getItem('sisma_last_notified_announcement') || '';
          lastAnnTs = Number(localStorage.getItem('sisma_last_announcement_ts') || '0') || 0;
        } catch {
          // ignore
        }
        const createdMs = latest.createdAt ? Date.parse(latest.createdAt) : NaN;
        if (firstSnap) {
          firstSnap = false;
          if (!lastSeen && !lastNotified) {
            try {
              localStorage.setItem('sisma_last_seen_announcement', latest.id);
              localStorage.setItem('sisma_last_notified_announcement', latest.id);
              if (Number.isFinite(createdMs)) {
                localStorage.setItem('sisma_last_announcement_ts', String(createdMs));
              }
            } catch {
              // ignore
            }
            return;
          }
        }
        if (Number.isFinite(createdMs) && lastAnnTs > 0 && createdMs < lastAnnTs) {
          return;
        }
        const isWithin24h = Number.isFinite(createdMs)
          ? Date.now() - createdMs <= 24 * 60 * 60 * 1000
          : true;
        if (!isWithin24h) return;

        if (
          latest.id !== lastSeen &&
          latest.id !== lastNotified &&
          !dismissedBannerIdsRef.current.has(latest.id) &&
          !hasPersistedId(DISMISSED_BANNERS_STORAGE_KEY, latest.id)
        ) {
          showLiveBanner({
            id: latest.id,
            title: latest.title,
            body: latest.body,
          });
          try {
            localStorage.setItem('sisma_last_notified_announcement', latest.id);
            localStorage.setItem('sisma_last_seen_announcement', latest.id);
            if (Number.isFinite(createdMs)) {
              localStorage.setItem(
                'sisma_last_announcement_ts',
                String(Math.max(lastAnnTs, createdMs))
              );
            }
          } catch {
            // ignore
          }
          dismissedBannerIdsRef.current.add(latest.id);
          recordPersistedIds(DISMISSED_BANNERS_STORAGE_KEY, [latest.id], 150);
          if (!isNativeAndroidApp()) {
            void playNotificationSound();
          }
          void showStatusBarNotification(latest.title, latest.body, {
            tag: `sisma-ann-${latest.id}`,
            url: latest.url || '/',
          });
        }
      },
    });
    return () => unsub();
  }, [
    DISMISSED_BANNERS_STORAGE_KEY,
    dismissLiveBanner,
    firebaseUser,
    firebaseIsAdmin,
    hasPersistedId,
    recordPersistedIds,
    showLiveBanner,
  ]);

  // Keep refs in sync for native Android back button & browser popstate listener
  const isAuthenticatedRef = useRef<boolean>(isAuthenticated);
  const activeSectionRef = useRef<NavSection>(activeSection);
  const subPageTitleRef = useRef<string | null>(subPageTitle);
  const prevSubPageTitleRef = useRef<string | null>(subPageTitle);
  const quickSheetOpenRef = useRef<boolean>(quickSheetOpen);
  const qrisSheetOpenRef = useRef<boolean>(qrisSheetOpen);
  const historyStackRef = useRef<NavSection[]>([NavSection.BERANDA]);
  const lastBackPressRef = useRef<number>(0);
  const [exitToastVisible, setExitToastVisible] = useState(false);
  const exitToastTimerRef = useRef<number | null>(null);
  const isExitingAppRef = useRef<boolean>(false);
  const historySeqRef = useRef<number>(0);
  const historyDepthRef = useRef<number>(0);
  const lastHistoryPushAtRef = useRef<number>(0);
  const lastNativeBackAtRef = useRef<number>(0);

  useEffect(() => {
    isAuthenticatedRef.current = isAuthenticated;
  }, [isAuthenticated]);

  useEffect(() => {
    activeSectionRef.current = activeSection;
    setSubPageTitle(null);
  }, [activeSection]);

  useEffect(() => {
    subPageTitleRef.current = subPageTitle;
  }, [subPageTitle]);

  useEffect(() => {
    quickSheetOpenRef.current = quickSheetOpen;
  }, [quickSheetOpen]);

  useEffect(() => {
    qrisSheetOpenRef.current = qrisSheetOpen;
  }, [qrisSheetOpen]);

  const getBaseUrlWithoutHash = useCallback((): string => {
    try {
      return `${window.location.pathname}${window.location.search}`;
    } catch {
      return '';
    }
  }, []);

  const pushUserGestureHistory = useCallback(
    (hashTag: string, force = false) => {
      const now = Date.now();
      if (!force && now - lastHistoryPushAtRef.current < 220) {
        return;
      }
      try {
        const nextSeq = historySeqRef.current + 1;
        historySeqRef.current = nextSeq;
        historyDepthRef.current = Math.min(historyDepthRef.current + 1, 20);
        lastHistoryPushAtRef.current = now;
        const cleanTag = hashTag.replace(/[^a-z0-9_-]/gi, '').toLowerCase() || 'beranda';
        const targetUrl = `${getBaseUrlWithoutHash()}#${cleanTag}-${nextSeq}`;
        window.history.pushState(
          { sismaApp: true, sismaSeq: nextSeq, section: activeSectionRef.current },
          '',
          targetUrl
        );
      } catch {
        // Ignore history API restrictions in sandboxed frames
      }
    },
    [getBaseUrlWithoutHash]
  );

  const getDesiredHistoryDepth = useCallback((): number => {
    const selector =
      '[role="dialog"], [role="alertdialog"], [aria-modal="true"], [data-sisma-subpage="true"]';
    if (!isAuthenticatedRef.current) {
      const openOverlays = document.querySelectorAll(selector).length;
      return Math.min(2 + openOverlays, 8);
    }
    const sectionDepth = Math.max(0, historyStackRef.current.length - 1);
    const subPageDepth = subPageTitleRef.current ? 1 : 0;
    const openOverlays = document.querySelectorAll(selector).length;
    const sheetDepth = (qrisSheetOpenRef.current ? 1 : 0) + (quickSheetOpenRef.current ? 1 : 0);
    // Keep headroom (+2) for modals, bottom sheets, module sub-pages, and double-back exit confirmation
    return Math.min(2 + sectionDepth + subPageDepth + sheetDepth + openOverlays, 16);
  }, []);

  useEffect(() => {
    const prevTitle = prevSubPageTitleRef.current;
    prevSubPageTitleRef.current = subPageTitle;
    if (!prevTitle && subPageTitle && isAuthenticatedRef.current) {
      pushUserGestureHistory('subpage', true);
    }
  }, [subPageTitle, pushUserGestureHistory]);

  const closeTopmostDialog = useCallback((): boolean => {
    const dialogs = Array.from(
      document.querySelectorAll<HTMLElement>(
        '[role="dialog"], [role="alertdialog"], [aria-modal="true"]'
      )
    );
    for (let i = dialogs.length - 1; i >= 0; i--) {
      const dialog = dialogs[i];
      const closeBtn = dialog.querySelector<HTMLButtonElement>(
        'button[aria-label^="Tutup"], button[aria-label*="Kembali"], button[aria-label*="Close"]'
      );
      if (closeBtn) {
        closeBtn.click();
        return true;
      }
    }
    return false;
  }, []);

  const triggerExitConfirmation = useCallback((): boolean => {
    const now = Date.now();
    if (now - lastBackPressRef.current > 2000) {
      lastBackPressRef.current = now;
      setExitToastVisible(true);
      if (exitToastTimerRef.current !== null) {
        window.clearTimeout(exitToastTimerRef.current);
      }
      exitToastTimerRef.current = window.setTimeout(() => {
        setExitToastVisible(false);
      }, 2000);
      return true;
    }
    lastBackPressRef.current = 0;
    setExitToastVisible(false);
    return false;
  }, []);

  // Unified in-app back step. Returns true if back was consumed (stay in app),
  // or false ONLY when user pressed back twice within 2s on the root screen to exit.
  const performInAppBackStep = useCallback((): boolean => {
    if (!isAuthenticatedRef.current) {
      if (mobileGoogleSessionRef.current) {
        setMobileGoogleSession(null);
        setMobileGoogleError('');
        setMobileGoogleStatusMsg('');
        setMobileGoogleSubmittingCode(false);
        try {
          sessionStorage.removeItem(MOBILE_GOOGLE_SESSION_STORAGE_KEY);
          localStorage.removeItem(MOBILE_GOOGLE_STORAGE_KEY);
        } catch {
          // ignore
        }
        return true;
      }
      if (window.__sismaLoginBackPress?.()) {
        return true;
      }
      if (closeTopmostDialog()) {
        return true;
      }
      return triggerExitConfirmation();
    }

    if (logoutConfirmOpenRef.current) {
      setLogoutConfirmOpen(false);
      return true;
    }
    if (qosidahComingSoonOpenRef.current) {
      setQosidahComingSoonOpen(false);
      return true;
    }
    if (qrisSheetOpenRef.current) {
      setQrisSheetOpen(false);
      return true;
    }
    if (quickSheetOpenRef.current) {
      setQuickSheetOpen(false);
      return true;
    }
    if (closeTopmostDialog()) {
      return true;
    }
    if (window.__sismaModuleBackPress?.()) {
      return true;
    }
    if (historyStackRef.current.length > 1) {
      historyStackRef.current.pop();
      const prevSection =
        historyStackRef.current[historyStackRef.current.length - 1] || NavSection.BERANDA;
      setNavDirection('back');
      setActiveSection(prevSection);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return true;
    }
    if (activeSectionRef.current !== NavSection.BERANDA) {
      historyStackRef.current = [NavSection.BERANDA];
      setNavDirection('back');
      setActiveSection(NavSection.BERANDA);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return true;
    }
    return triggerExitConfirmation();
  }, [closeTopmostDialog, triggerExitConfirmation]);

  // Native Android hardware/system back handler called by MainActivity.OnBackPressedCallback
  useEffect(() => {
    window.__sismaHandleBackPress = (): boolean => {
      lastNativeBackAtRef.current = Date.now();
      return performInAppBackStep();
    };

    return () => {
      delete window.__sismaHandleBackPress;
      if (exitToastTimerRef.current !== null) {
        window.clearTimeout(exitToastTimerRef.current);
      }
    };
  }, [performInAppBackStep]);

  // Browser, Installed PWA & fallback WebView back listener using ONLY genuine user-activation history entries
  // (avoids Chrome's History Manipulation Intervention which skips non-gesture pushState entries).
  useEffect(() => {
    if (!isAuthenticated) {
      historyStackRef.current = [NavSection.BERANDA];
    }

    // Only replaceState on mount (never pushState without user gesture, or Chrome marks Entry 0 as skip-on-back)
    try {
      const currentState = window.history.state as { sismaApp?: boolean; sismaSeq?: number } | null;
      if (!currentState?.sismaApp) {
        const baseHash = isAuthenticatedRef.current ? activeSectionRef.current : 'login';
        window.history.replaceState(
          { sismaApp: true, sismaSeq: 0, section: activeSectionRef.current },
          '',
          `${getBaseUrlWithoutHash()}#${baseHash}`
        );
        historySeqRef.current = 0;
        historyDepthRef.current = 0;
      }
    } catch {
      // Ignore history API restrictions in sandboxed frames
    }

    let historyRafId: number | null = null;
    let historyTimeoutId: number | null = null;

    const syncHistoryToDesired = (requireUserActivation: boolean) => {
      if (isExitingAppRef.current) return;
      if (requireUserActivation) {
        const ua = (navigator as Navigator & { userActivation?: { isActive?: boolean } })
          .userActivation;
        if (ua && ua.isActive === false) return;
      }
      const desired = getDesiredHistoryDepth();
      let pushes = 0;
      while (historyDepthRef.current < desired && pushes < 2) {
        const tag = isAuthenticatedRef.current ? activeSectionRef.current : 'login';
        pushUserGestureHistory(tag, true);
        pushes += 1;
      }
    };

    const ensureHistoryOnUserGesture = () => {
      if (isExitingAppRef.current) return;
      syncHistoryToDesired(false);
      // After React commits newly opened modals/subpages/sheets, top up history while userActivation is still active
      if (historyRafId !== null) window.cancelAnimationFrame(historyRafId);
      if (historyTimeoutId !== null) window.clearTimeout(historyTimeoutId);
      historyRafId = window.requestAnimationFrame(() => {
        historyRafId = null;
        syncHistoryToDesired(true);
      });
      historyTimeoutId = window.setTimeout(() => {
        historyTimeoutId = null;
        syncHistoryToDesired(true);
      }, 60);
    };

    const handlePopState = (event: PopStateEvent) => {
      if (isExitingAppRef.current) {
        return;
      }

      // If native Android MainActivity just handled this back press, do not double-handle
      if (Date.now() - lastNativeBackAtRef.current < 180) {
        return;
      }

      const poppedSeq =
        typeof (event.state as { sismaSeq?: unknown } | null)?.sismaSeq === 'number'
          ? (event.state as { sismaSeq: number }).sismaSeq
          : Math.max(0, historyDepthRef.current - 1);
      historyDepthRef.current = Math.max(
        0,
        Math.min(historyDepthRef.current - 1, poppedSeq)
      );

      const stayedInApp = performInAppBackStep();
      if (stayedInApp) {
        isExitingAppRef.current = false;
        // Always keep at least one history cushion entry while inside the app so
        // pressing Back again navigates to the previous page/Beranda instead of closing the app.
        if (historyDepthRef.current < 1) {
          const guardTag = isAuthenticatedRef.current ? activeSectionRef.current : 'login';
          pushUserGestureHistory(guardTag, true);
        }
      } else {
        // User confirmed exit on 2nd back press within 2s on root screen
        if (historyDepthRef.current > 0) {
          isExitingAppRef.current = true;
          try {
            window.history.go(-(historyDepthRef.current + 1));
          } catch {
            isExitingAppRef.current = false;
          }
        }
      }
    };

    // Listen on click & keydown (which ALWAYS carry valid Chromium userActivation, unlike pointerdown on touch)
    window.addEventListener('click', ensureHistoryOnUserGesture, {
      capture: false,
      passive: true,
    });
    window.addEventListener('keydown', ensureHistoryOnUserGesture, {
      capture: false,
      passive: true,
    });
    window.addEventListener('popstate', handlePopState);
    return () => {
      if (historyRafId !== null) window.cancelAnimationFrame(historyRafId);
      if (historyTimeoutId !== null) window.clearTimeout(historyTimeoutId);
      window.removeEventListener('click', ensureHistoryOnUserGesture, {
        capture: false,
      });
      window.removeEventListener('keydown', ensureHistoryOnUserGesture, {
        capture: false,
      });
      window.removeEventListener('popstate', handlePopState);
    };
  }, [
    isAuthenticated,
    getBaseUrlWithoutHash,
    getDesiredHistoryDepth,
    performInAppBackStep,
    pushUserGestureHistory,
  ]);

  const lastSoundAnnouncementRef = useRef<string>('');
  const prevManagerNotifCountRef = useRef<number | null>(null);
  const prevPendingResetIdsRef = useRef<Set<string> | null>(null);
  const prevWasAuthenticatedForAlertsRef = useRef<boolean>(false);

  useEffect(() => {
    return setupNotificationAudioUnlock();
  }, []);

  const normalizeIdentity = useCallback((val?: string) => {
    return (val || '').trim().replace(/\s+/g, ' ').toLowerCase();
  }, []);

  const normalizeNameKey = useCallback((val?: string) => {
    return (val || '')
      .trim()
      .replace(/[.,\-_'`]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }, []);

  const getDeviceNotificationIdentity = useCallback(() => {
    let lastRegUsername = '';
    let deviceRegistered = false;
    let savedMemberName = '';
    let savedMemberEmail = '';
    let savedIsManager = false;
    try {
      lastRegUsername = localStorage.getItem('sisma_last_registered_username_v1')?.trim() || '';
      deviceRegistered = localStorage.getItem('sisma_device_registered_v1') === 'true';
      const rawIdentity = localStorage.getItem(LAST_MEMBER_IDENTITY_KEY);
      if (rawIdentity) {
        const parsed = JSON.parse(rawIdentity) as {
          name?: unknown;
          email?: unknown;
          isManager?: unknown;
        } | null;
        if (typeof parsed?.name === 'string') savedMemberName = parsed.name.trim();
        if (typeof parsed?.email === 'string') savedMemberEmail = parsed.email.trim();
        if (typeof parsed?.isManager === 'boolean') savedIsManager = parsed.isManager;
      }
    } catch {
      // ignore storage errors
    }

    const profileEmail = state.profile.email.trim();
    const profileName = state.profile.name.trim();
    const savedAdminMeta = getSavedAdminOrgMeta();
    const sessionKind = getSavedSessionKind();
    const isAdminProfileMatch =
      (normalizeIdentity(profileEmail) ===
        normalizeIdentity(INITIAL_SISMA_STATE.profile.email) &&
        normalizeIdentity(profileName) ===
          normalizeIdentity(INITIAL_SISMA_STATE.profile.name)) ||
      (Boolean(savedAdminMeta?.adminEmail) &&
        normalizeIdentity(profileEmail) === normalizeIdentity(savedAdminMeta?.adminEmail)) ||
      (Boolean(savedAdminMeta?.adminName) &&
        normalizeNameKey(profileName) === normalizeNameKey(savedAdminMeta?.adminName));

    const regIsAdmin =
      normalizeNameKey(lastRegUsername) === 'admin' ||
      normalizeNameKey(lastRegUsername) === 'administrator';

    const matchedByReg =
      lastRegUsername && !regIsAdmin
        ? state.members.find(
            (m) =>
              normalizeNameKey(m.name) === normalizeNameKey(lastRegUsername) ||
              normalizeIdentity(m.email) === normalizeIdentity(lastRegUsername)
          )
        : undefined;

    const matchedBySaved =
      savedMemberEmail || savedMemberName
        ? state.members.find(
            (m) =>
              (savedMemberEmail &&
                normalizeIdentity(m.email) === normalizeIdentity(savedMemberEmail)) ||
              (savedMemberName &&
                normalizeNameKey(m.name) === normalizeNameKey(savedMemberName))
          )
        : undefined;

    const hasSavedMember = Boolean(
      savedMemberName || savedMemberEmail || (lastRegUsername && !regIsAdmin)
    );
    const preferSavedMember =
      !isAuthenticated &&
      hasSavedMember &&
      (sessionKind === 'member' || (sessionKind !== 'admin' && isAdminProfileMatch));

    const resolvedName = preferSavedMember
      ? matchedBySaved?.name ||
        savedMemberName ||
        matchedByReg?.name ||
        lastRegUsername
      : profileName ||
        matchedBySaved?.name ||
        savedMemberName ||
        matchedByReg?.name ||
        lastRegUsername;

    const resolvedEmail = preferSavedMember
      ? matchedBySaved?.email ||
        savedMemberEmail ||
        matchedByReg?.email ||
        ''
      : profileEmail ||
        matchedBySaved?.email ||
        savedMemberEmail ||
        matchedByReg?.email ||
        '';

    const hasKnownIdentity =
      isAuthenticated ||
      deviceRegistered ||
      Boolean(lastRegUsername) ||
      Boolean(savedMemberName || savedMemberEmail) ||
      (Boolean(resolvedEmail) &&
        normalizeIdentity(resolvedEmail) !==
          normalizeIdentity(INITIAL_SISMA_STATE.profile.email));

    return {
      email: resolvedEmail,
      name: resolvedName,
      lastRegUsername: regIsAdmin ? '' : lastRegUsername,
      hasKnownIdentity,
      savedIsManager,
    };
  }, [
    isAuthenticated,
    normalizeIdentity,
    normalizeNameKey,
    state.members,
    state.profile.email,
    state.profile.name,
  ]);

  // Play notification sound & show background OS notification for Admin/Pengurus when new QRIS, ticket, or reset request arrives — even while logged out
  const trackedPendingTotal =
    (state.paymentSubmissions || []).filter((p) => p.status === 'Menunggu').length +
    (state.supportTickets || []).filter(
      (t) => t.status !== 'Selesai' && t.id !== 'ADU-101' && t.id !== 'ADU-102'
    ).length +
    (state.passwordResetRequests || []).filter((r) => r.status === 'Menunggu').length;

  useEffect(() => {
    const identity = getDeviceNotificationIdentity();
    const emailNorm = normalizeIdentity(identity.email);
    const savedAdminEmailNorm = normalizeIdentity(getSavedAdminOrgMeta()?.adminEmail);
    const savedKind = getSavedSessionKind();
    const isAdminSession =
      firebaseIsAdmin ||
      savedKind === 'admin' ||
      emailNorm === 'admin@gmail.com' ||
      emailNorm === 'admin@hijratulfata.org' ||
      (Boolean(savedAdminEmailNorm) && emailNorm === savedAdminEmailNorm) ||
      (savedKind !== 'member' && Boolean(adminSessionToken));

    const matchedMemberRec = state.members.find(
      (m) =>
        (emailNorm && normalizeIdentity(m.email) === emailNorm) ||
        (identity.name && normalizeNameKey(m.name) === normalizeNameKey(identity.name))
    );
    const roleForAudio =
      emailNorm === 'admin@gmail.com'
        ? 'Administrator'
        : isAdminSession
          ? state.profile.role || 'Admin Majlis'
          : matchedMemberRec?.position || 'Anggota';
    const isManagerDevice =
      isAdminSession ||
      isManagerRole(roleForAudio) ||
      (!matchedMemberRec && identity.savedIsManager);

    const isQuickMemberIdentity =
      normalizeIdentity(identity.email) === 'anggota@hijratulfata.org';

    if (isAuthenticated && !isQuickMemberIdentity) {
      try {
        localStorage.setItem('sisma_device_registered_v1', 'true');
        if (!isAdminSession && (identity.name || identity.email)) {
          localStorage.setItem(
            LAST_MEMBER_IDENTITY_KEY,
            JSON.stringify({
              name: identity.name,
              email: identity.email,
              isManager: isManagerDevice,
            })
          );
        }
      } catch {
        // ignore storage errors
      }
    }

    // Tetap aktif meskipun sedang logout agar Pengurus/Admin tetap menerima notifikasi di latar belakang
    const managerActive =
      (firebaseIsAdmin || identity.hasKnownIdentity) && isManagerDevice;

    void syncNativeSessionState({
      isManager: managerActive,
      ...(isAuthenticated ? { pendingTotal: trackedPendingTotal } : {}),
      ...(identity.hasKnownIdentity && identity.email ? { userEmail: identity.email } : {}),
      ...(identity.hasKnownIdentity && (identity.name || identity.lastRegUsername)
        ? { userName: identity.name || identity.lastRegUsername }
        : {}),
    });

    void saveBackgroundNotificationIdentity({
      email: identity.hasKnownIdentity ? identity.email : undefined,
      name: identity.hasKnownIdentity ? identity.name : undefined,
      altName: identity.hasKnownIdentity ? identity.lastRegUsername : undefined,
      isManager: managerActive,
    });

    const pendingResets = (state.passwordResetRequests || []).filter(
      (r) => r.status === 'Menunggu'
    );
    const pendingQris = (state.paymentSubmissions || []).filter(
      (p) => p.status === 'Menunggu'
    );
    const openTickets = (state.supportTickets || []).filter(
      (t) => t.status !== 'Selesai' && t.id !== 'ADU-101' && t.id !== 'ADU-102'
    );
    const currentPendingResetIds = new Set(pendingResets.map((r) => r.id));

    prevWasAuthenticatedForAlertsRef.current = isAuthenticated;

    if (!managerActive) {
      prevManagerNotifCountRef.current = trackedPendingTotal;
      prevPendingResetIdsRef.current = currentPendingResetIds;
      return;
    }

    const prevResetIds = prevPendingResetIdsRef.current;
    const isInitialMountWhileLoggedOut = prevResetIds === null && !isAuthenticated;

    const toAlertResets = isInitialMountWhileLoggedOut
      ? []
      : pendingResets.filter(
          (r) =>
            !hasPersistedId(NOTIFIED_MANAGER_ALERTS_KEY, `rst:${r.id}`) &&
            (isAuthenticated || (prevResetIds !== null && !prevResetIds.has(r.id)))
        );

    const toAlertQris = isInitialMountWhileLoggedOut
      ? []
      : pendingQris.filter(
          (p) => !hasPersistedId(NOTIFIED_MANAGER_ALERTS_KEY, `qris:${p.id}`)
        );

    const toAlertTickets = isInitialMountWhileLoggedOut
      ? []
      : openTickets.filter(
          (t) => !hasPersistedId(NOTIFIED_MANAGER_ALERTS_KEY, `ticket:${t.id}`)
        );

    if (toAlertResets.length > 0 || toAlertQris.length > 0 || toAlertTickets.length > 0) {
      recordPersistedIds(NOTIFIED_MANAGER_ALERTS_KEY, [
        ...toAlertResets.map((r) => `rst:${r.id}`),
        ...toAlertQris.map((p) => `qris:${p.id}`),
        ...toAlertTickets.map((t) => `ticket:${t.id}`),
      ]);

      let bannerPayload: {
        id: string;
        title: string;
        body: string;
        targetSection: NavSection;
        targetTab: NotificationTargetTab;
        tag: string;
      };

      if (toAlertResets.length > 0) {
        const latestReset = toAlertResets[0];
        const resetBody =
          toAlertResets.length === 1
            ? `${latestReset.memberName} (${latestReset.memberEmail}) mengajukan reset kata sandi. Ketuk untuk meninjau.`
            : `${toAlertResets.length} permintaan reset password menunggu persetujuan pengurus.`;
        bannerPayload = {
          id: `rst-banner-${latestReset.id}`,
          title: 'Permintaan Reset Password',
          body: resetBody,
          targetSection: NavSection.PEMBERITAHUAN,
          targetTab: 'reset',
          tag: `sisma-reset-${latestReset.id}`,
        };
      } else if (toAlertQris.length > 0) {
        const latestQris = toAlertQris[0];
        const qrisBody =
          toAlertQris.length === 1
            ? `${latestQris.memberName} mengirim bukti pembayaran iuran. Ketuk untuk meninjau.`
            : `${toAlertQris.length} pengajuan pembayaran QRIS menunggu verifikasi pengurus.`;
        bannerPayload = {
          id: `qris-banner-${latestQris.id}`,
          title: 'Pengajuan Iuran QRIS Baru',
          body: qrisBody,
          targetSection: NavSection.PEMBERITAHUAN,
          targetTab: 'qris',
          tag: `sisma-qris-${latestQris.id}`,
        };
      } else {
        const latestTicket = toAlertTickets[0];
        const ticketBody =
          toAlertTickets.length === 1
            ? `${latestTicket.reporterName || 'Anggota'}: ${latestTicket.title}`
            : `${toAlertTickets.length} tiket pengaduan baru menunggu tanggapan pengurus.`;
        bannerPayload = {
          id: `ticket-banner-${latestTicket.id}`,
          title: 'Tiket Pengaduan Baru',
          body: ticketBody,
          targetSection: NavSection.PEMBERITAHUAN,
          targetTab: 'aduan',
          tag: `sisma-ticket-${latestTicket.id}`,
        };
      }

      showLiveBanner({
        id: bannerPayload.id,
        title: bannerPayload.title,
        body: bannerPayload.body,
        targetSection: bannerPayload.targetSection,
        targetTab: bannerPayload.targetTab,
      });
      recordPersistedIds(DISMISSED_BANNERS_STORAGE_KEY, [bannerPayload.id], 150);

      if (!isNativeAndroidApp()) {
        void (async () => {
          const alreadyPushed = await hasBackgroundTagNotified(bannerPayload.tag);
          if (alreadyPushed) return;
          await markBackgroundTagNotified(bannerPayload.tag);
          void playNotificationSound();
          void showStatusBarNotification(bannerPayload.title, bannerPayload.body, {
            tag: bannerPayload.tag,
            url: '/',
          });
        })();
      }
    }
    prevPendingResetIdsRef.current = currentPendingResetIds;
    prevManagerNotifCountRef.current = trackedPendingTotal;
  }, [
    adminSessionToken,
    firebaseIsAdmin,
    isAuthenticated,
    trackedPendingTotal,
    state.paymentSubmissions,
    state.supportTickets,
    state.passwordResetRequests,
    state.profile.role,
    state.members,
    DISMISSED_BANNERS_STORAGE_KEY,
    NOTIFIED_MANAGER_ALERTS_KEY,
    getDeviceNotificationIdentity,
    hasPersistedId,
    normalizeIdentity,
    normalizeNameKey,
    recordPersistedIds,
    showLiveBanner,
  ]);

  const ackedNotifIdsRef = useRef<Set<string>>(new Set());

  const acknowledgeNotificationDelivery = useCallback(
    async (notificationId: string) => {
      const cleanId = typeof notificationId === 'string' ? notificationId.trim() : '';
      if (!cleanId || (!cleanId.startsWith('ann-') && !cleanId.startsWith('rem-'))) return;
      const identity = getDeviceNotificationIdentity();
      if (!identity.hasKnownIdentity) return;

      const dedupKey = `${cleanId}:${identity.email || identity.name || identity.lastRegUsername}`;
      if (ackedNotifIdsRef.current.has(dedupKey)) return;
      ackedNotifIdsRef.current.add(dedupKey);

      try {
        await fetch('/api/push/ack', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          keepalive: true,
          body: JSON.stringify({
            notificationId: cleanId,
            email: identity.email || undefined,
            name: identity.name || undefined,
            altName: identity.lastRegUsername || undefined,
          }),
        });
      } catch {
        // Allow retry on next check if offline
        ackedNotifIdsRef.current.delete(dedupKey);
      }
    },
    [getDeviceNotificationIdentity]
  );

  // Auto-sync & auto-repair device Web Push / Native subscriptions even while logged out
  useEffect(() => {
    const identity = getDeviceNotificationIdentity();
    const label = identity.name || identity.email || 'Anggota';
    const syncEmail = identity.hasKnownIdentity ? identity.email : undefined;
    const syncName = identity.hasKnownIdentity ? identity.name : undefined;

    void syncGrantedPushSubscription(label, syncEmail, syncName);
    void initNativeNotifications(label, syncEmail, syncName);

    const handleVisible = () => {
      if (document.visibilityState === 'visible') {
        const latestIdentity = getDeviceNotificationIdentity();
        const latestLabel = latestIdentity.name || latestIdentity.email || 'Anggota';
        const latestEmail = latestIdentity.hasKnownIdentity ? latestIdentity.email : undefined;
        const latestName = latestIdentity.hasKnownIdentity ? latestIdentity.name : undefined;
        void syncGrantedPushSubscription(latestLabel, latestEmail, latestName);
        void initNativeNotifications(latestLabel, latestEmail, latestName);
      }
    };
    document.addEventListener('visibilitychange', handleVisible);

    // Record notification tags already displayed by background push-sw.js to avoid duplicates
    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string;
        tag?: string;
        title?: string;
        body?: string;
      } | null;
      if (data?.type === 'SISMA_PUSH_SHOWN' && typeof data.tag === 'string') {
        try {
          if (data.tag.startsWith('sisma-ann-')) {
            const annId = data.tag.slice('sisma-ann-'.length);
            const alreadyNotified =
              lastSoundAnnouncementRef.current === annId ||
              localStorage.getItem('sisma_last_notified_announcement') === annId ||
              localStorage.getItem('sisma_last_seen_announcement') === annId ||
              hasPersistedId(DISMISSED_BANNERS_STORAGE_KEY, annId);
            lastSoundAnnouncementRef.current = annId;
            localStorage.setItem('sisma_last_notified_announcement', annId);
            localStorage.setItem('sisma_last_seen_announcement', annId);
            void acknowledgeNotificationDelivery(annId);
            if (!alreadyNotified) {
              void playNotificationSound();
              if (typeof data.title === 'string' && typeof data.body === 'string') {
                showLiveBanner({ id: annId, title: data.title, body: data.body });
              }
            }
            recordPersistedIds(DISMISSED_BANNERS_STORAGE_KEY, [annId], 150);
          } else if (data.tag.startsWith('sisma-rem-')) {
            const remId = data.tag.slice('sisma-rem-'.length);
            const rawSeen = localStorage.getItem(SEEN_REMINDERS_STORAGE_KEY);
            const seenList = rawSeen ? (JSON.parse(rawSeen) as string[]) : [];
            const alreadySeen =
              (Array.isArray(seenList) && seenList.includes(remId)) ||
              hasPersistedId(DISMISSED_BANNERS_STORAGE_KEY, remId);
            if (Array.isArray(seenList) && !seenList.includes(remId)) {
              localStorage.setItem(
                SEEN_REMINDERS_STORAGE_KEY,
                JSON.stringify([remId, ...seenList].slice(0, 50))
              );
            }
            void acknowledgeNotificationDelivery(remId);
            if (!alreadySeen) {
              void playNotificationSound();
              if (typeof data.title === 'string' && typeof data.body === 'string') {
                showLiveBanner({ id: remId, title: data.title, body: data.body });
              }
            }
            recordPersistedIds(DISMISSED_BANNERS_STORAGE_KEY, [remId], 150);
          } else if (data.tag.startsWith('sisma-reset-')) {
            const resetId = data.tag.slice('sisma-reset-'.length);
            const alertKey = `rst:${resetId}`;
            const alreadyNotified = hasPersistedId(NOTIFIED_MANAGER_ALERTS_KEY, alertKey);
            recordPersistedIds(NOTIFIED_MANAGER_ALERTS_KEY, [alertKey]);
            if (!alreadyNotified) {
              void playNotificationSound();
              if (typeof data.title === 'string' && typeof data.body === 'string') {
                showLiveBanner({
                  id: `rst-banner-${resetId}`,
                  title: data.title,
                  body: data.body,
                  targetSection: NavSection.PEMBERITAHUAN,
                  targetTab: 'reset',
                });
                recordPersistedIds(DISMISSED_BANNERS_STORAGE_KEY, [`rst-banner-${resetId}`], 150);
              }
            }
          } else if (data.tag.startsWith('sisma-qris-')) {
            const qrisId = data.tag.slice('sisma-qris-'.length);
            const alertKey = `qris:${qrisId}`;
            const alreadyNotified = hasPersistedId(NOTIFIED_MANAGER_ALERTS_KEY, alertKey);
            recordPersistedIds(NOTIFIED_MANAGER_ALERTS_KEY, [alertKey]);
            if (!alreadyNotified) {
              void playNotificationSound();
              if (typeof data.title === 'string' && typeof data.body === 'string') {
                showLiveBanner({
                  id: `qris-banner-${qrisId}`,
                  title: data.title,
                  body: data.body,
                  targetSection: NavSection.PEMBERITAHUAN,
                  targetTab: 'qris',
                });
                recordPersistedIds(DISMISSED_BANNERS_STORAGE_KEY, [`qris-banner-${qrisId}`], 150);
              }
            }
          } else if (data.tag.startsWith('sisma-ticket-')) {
            const ticketId = data.tag.slice('sisma-ticket-'.length);
            const alertKey = `ticket:${ticketId}`;
            const alreadyNotified = hasPersistedId(NOTIFIED_MANAGER_ALERTS_KEY, alertKey);
            recordPersistedIds(NOTIFIED_MANAGER_ALERTS_KEY, [alertKey]);
            if (!alreadyNotified) {
              void playNotificationSound();
              if (typeof data.title === 'string' && typeof data.body === 'string') {
                showLiveBanner({
                  id: `ticket-banner-${ticketId}`,
                  title: data.title,
                  body: data.body,
                  targetSection: NavSection.PEMBERITAHUAN,
                  targetTab: 'aduan',
                });
                recordPersistedIds(DISMISSED_BANNERS_STORAGE_KEY, [`ticket-banner-${ticketId}`], 150);
              }
            }
          } else if (data.tag && data.tag !== 'sisma-pending-summary') {
            const genericKey = `sw:${data.tag}`;
            const alreadyNotified = hasPersistedId(NOTIFIED_MANAGER_ALERTS_KEY, genericKey);
            if (!alreadyNotified) {
              recordPersistedIds(NOTIFIED_MANAGER_ALERTS_KEY, [genericKey]);
              void playNotificationSound();
            }
          }
        } catch {
          // ignore
        }
      }
    };
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }

    return () => {
      document.removeEventListener('visibilitychange', handleVisible);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
    };
  }, [
    DISMISSED_BANNERS_STORAGE_KEY,
    NOTIFIED_MANAGER_ALERTS_KEY,
    acknowledgeNotificationDelivery,
    getDeviceNotificationIdentity,
    hasPersistedId,
    recordPersistedIds,
    showLiveBanner,
  ]);

  const deliverMemberReminder = useCallback(
    async (reminder: MemberReminderNotification) => {
      if (!reminder?.id || !reminder.title || !reminder.body) return;
      const identity = getDeviceNotificationIdentity();
      if (!identity.hasKnownIdentity) return;

      const myEmails = new Set<string>();
      const myNames = new Set<string>();
      const myMemberIds = new Set<string>();

      const addMyEmail = (v?: string) => {
        const n = normalizeIdentity(v);
        if (n && n !== '-') myEmails.add(n);
      };
      const addMyName = (v?: string) => {
        const raw = normalizeIdentity(v);
        const key = normalizeNameKey(v);
        if (raw && raw !== '-') myNames.add(raw);
        if (key && key !== '-') myNames.add(key);
      };

      addMyEmail(identity.email);
      addMyName(identity.name);
      addMyName(identity.lastRegUsername);

      for (const m of state.members) {
        const mEmail = normalizeIdentity(m.email);
        const mNameRaw = normalizeIdentity(m.name);
        const mNameKey = normalizeNameKey(m.name);
        if (
          (mEmail && myEmails.has(mEmail)) ||
          (mNameRaw && myNames.has(mNameRaw)) ||
          (mNameKey && myNames.has(mNameKey))
        ) {
          myMemberIds.add(normalizeIdentity(m.id));
          addMyEmail(m.email);
          addMyName(m.name);
        }
      }

      const tEmail = normalizeIdentity(reminder.targetEmail);
      const tNameRaw = normalizeIdentity(reminder.targetName);
      const tNameKey = normalizeNameKey(reminder.targetName);
      const tId = normalizeIdentity(reminder.targetMemberId);
      const tIdStripped = tId.startsWith('ars-') ? tId.slice(4) : tId;

      const matchesMe =
        (Boolean(tIdStripped) && myMemberIds.has(tIdStripped)) ||
        (Boolean(tEmail) && (myEmails.has(tEmail) || myNames.has(tEmail))) ||
        (Boolean(tNameRaw) && (myNames.has(tNameRaw) || myEmails.has(tNameRaw))) ||
        (Boolean(tNameKey) && myNames.has(tNameKey));
      if (!matchesMe) return;

      // Confirm receipt to server so status becomes "Selesai"
      void acknowledgeNotificationDelivery(reminder.id);

      let seenIds: string[] = [];
      try {
        const raw = localStorage.getItem(SEEN_REMINDERS_STORAGE_KEY);
        const parsed = raw ? (JSON.parse(raw) as unknown) : [];
        if (Array.isArray(parsed)) {
          seenIds = parsed.filter((x): x is string => typeof x === 'string');
        }
      } catch {
        seenIds = [];
      }
      if (seenIds.includes(reminder.id)) return;

      const updatedSeen = [reminder.id, ...seenIds].slice(0, 50);
      try {
        localStorage.setItem(SEEN_REMINDERS_STORAGE_KEY, JSON.stringify(updatedSeen));
      } catch {
        // ignore
      }

      const nativeRemId = isNativeAndroidApp() ? await getNativeLastNotifiedReminderId() : '';
      const hasVisibleDelivery =
        isNativeAndroidApp() ||
        (typeof document !== 'undefined' && document.visibilityState === 'visible') ||
        (typeof Notification !== 'undefined' && Notification.permission === 'granted');

      showLiveBanner({ id: reminder.id, title: reminder.title, body: reminder.body });
      recordPersistedIds(DISMISSED_BANNERS_STORAGE_KEY, [reminder.id], 150);

      let statusBarShown = false;
      if (nativeRemId !== reminder.id) {
        if (!isNativeAndroidApp()) {
          void playNotificationSound();
        }
        void syncNativeSessionState({ lastReminderId: reminder.id });
        statusBarShown = await showStatusBarNotification(reminder.title, reminder.body, {
          tag: `sisma-rem-${reminder.id}`,
          url: reminder.url || '/',
        });
      }
      if (nativeRemId === reminder.id || statusBarShown || hasVisibleDelivery) {
        void acknowledgeNotificationDelivery(reminder.id);
      }
    },
    [
      DISMISSED_BANNERS_STORAGE_KEY,
      acknowledgeNotificationDelivery,
      getDeviceNotificationIdentity,
      normalizeIdentity,
      normalizeNameKey,
      recordPersistedIds,
      showLiveBanner,
      state.members,
    ]
  );

  // Listen for instant real-time targeted member reminders & broadcast announcements over WebSocket / SSE (even when logged out)
  useEffect(() => {
    const onRealtimeReminder = (event: Event) => {
      const detail = (event as CustomEvent<MemberReminderNotification>).detail;
      if (detail) {
        void deliverMemberReminder(detail);
      }
    };
    const onRealtimeAnnouncement = async (event: Event) => {
      const detail = (
        event as CustomEvent<{
          id?: string;
          title?: string;
          body?: string;
          url?: string;
          createdAt?: string;
        }>
      ).detail;
      if (!detail?.id || !detail.title || !detail.body) return;
      let lastNotified = '';
      let lastSeen = '';
      try {
        lastNotified = localStorage.getItem('sisma_last_notified_announcement') || '';
        lastSeen = localStorage.getItem('sisma_last_seen_announcement') || '';
      } catch {
        // ignore
      }
      const alreadyHandled =
        lastNotified === detail.id ||
        lastSeen === detail.id ||
        hasPersistedId(DISMISSED_BANNERS_STORAGE_KEY, detail.id);
      const isVisible =
        typeof document !== 'undefined' && document.visibilityState === 'visible';
      let statusBarShown = false;
      if (!alreadyHandled) {
        showLiveBanner({ id: detail.id, title: detail.title, body: detail.body });
        try {
          localStorage.setItem('sisma_last_notified_announcement', detail.id);
          localStorage.setItem('sisma_last_seen_announcement', detail.id);
          const detailTs = detail.createdAt ? Date.parse(detail.createdAt) : Date.now();
          if (Number.isFinite(detailTs)) {
            const prevTs = Number(localStorage.getItem('sisma_last_announcement_ts') || '0');
            localStorage.setItem(
              'sisma_last_announcement_ts',
              String(Math.max(Number.isFinite(prevTs) ? prevTs : 0, detailTs))
            );
          }
        } catch {
          // ignore
        }
        recordPersistedIds(DISMISSED_BANNERS_STORAGE_KEY, [detail.id], 150);
        if (lastSoundAnnouncementRef.current !== detail.id) {
          lastSoundAnnouncementRef.current = detail.id;
          if (!isNativeAndroidApp()) {
            void playNotificationSound();
          }
        }
        const nativeAnnId = isNativeAndroidApp() ? await getNativeLastNotifiedAnnId() : '';
        if (nativeAnnId !== detail.id) {
          void syncNativeSessionState({ lastAnnId: detail.id });
          statusBarShown = await showStatusBarNotification(detail.title, detail.body, {
            tag: `sisma-ann-${detail.id}`,
            url: detail.url || '/',
          });
        }
      }
      if (isNativeAndroidApp() || statusBarShown || isVisible) {
        void acknowledgeNotificationDelivery(detail.id);
      }
    };
    const onRealtimeAnnouncementDeleted = (event: Event) => {
      const deletedId = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (deletedId && liveBannerRef.current?.id === deletedId) {
        dismissLiveBanner();
      }
    };
    window.addEventListener('sisma:member-reminder', onRealtimeReminder);
    window.addEventListener('sisma:announcement', onRealtimeAnnouncement);
    window.addEventListener('sisma:announcement-deleted', onRealtimeAnnouncementDeleted);
    return () => {
      window.removeEventListener('sisma:member-reminder', onRealtimeReminder);
      window.removeEventListener('sisma:announcement', onRealtimeAnnouncement);
      window.removeEventListener('sisma:announcement-deleted', onRealtimeAnnouncementDeleted);
    };
  }, [
    DISMISSED_BANNERS_STORAGE_KEY,
    deliverMemberReminder,
    acknowledgeNotificationDelivery,
    dismissLiveBanner,
    hasPersistedId,
    recordPersistedIds,
    showLiveBanner,
  ]);

  // Poll server announcements & targeted member reminders even when logged out so all users receive Admin/Pengurus notifications
  useEffect(() => {
    let cancelled = false;

    const checkLatestAnnouncement = async () => {
      try {
        const res = await fetch('/api/push/announcements');
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as {
          announcements?: Array<{
            id?: string;
            title?: string;
            body?: string;
            url?: string;
            createdAt?: string;
          }>;
          notifyAfterTs?: number;
          latestNotifiableAnnouncement?: {
            id?: string;
            title?: string;
            body?: string;
            url?: string;
            createdAt?: string;
          } | null;
        };

        const activeBannerId = liveBannerRef.current?.id || '';
        if (activeBannerId.startsWith('ann-')) {
          const stillExists = Array.isArray(json?.announcements)
            ? json.announcements.some((a) => a.id === activeBannerId)
            : false;
          if (!stillExists) {
            dismissLiveBanner();
          }
        }

        const latest =
          json?.latestNotifiableAnnouncement !== undefined
            ? json.latestNotifiableAnnouncement
            : json?.announcements?.[0] ?? null;
        if (!latest?.id || !latest.title || !latest.body) return;

        let lastSeen = '';
        let lastNotified = '';
        let lastAnnTs = 0;
        try {
          lastSeen = localStorage.getItem('sisma_last_seen_announcement') || '';
          lastNotified = localStorage.getItem('sisma_last_notified_announcement') || '';
          lastAnnTs = Number(localStorage.getItem('sisma_last_announcement_ts') || '0') || 0;
        } catch {
          // ignore
        }
        const nativeNotifiedId = isNativeAndroidApp() ? await getNativeLastNotifiedAnnId() : '';
        if (nativeNotifiedId && nativeNotifiedId === latest.id && lastNotified !== latest.id) {
          lastNotified = latest.id;
          try {
            localStorage.setItem('sisma_last_notified_announcement', latest.id);
          } catch {
            // ignore
          }
        }
        const createdMs = latest.createdAt ? Date.parse(latest.createdAt) : NaN;
        const notifyAfterTs =
          typeof json?.notifyAfterTs === 'number' && Number.isFinite(json.notifyAfterTs)
            ? json.notifyAfterTs
            : 0;
        // Never resurface an older announcement after a newer one was seen/deleted
        if (
          Number.isFinite(createdMs) &&
          ((notifyAfterTs > 0 && createdMs <= notifyAfterTs) ||
            (lastAnnTs > 0 && createdMs < lastAnnTs))
        ) {
          return;
        }
        const isWithin24h = Number.isFinite(createdMs)
          ? Date.now() - createdMs <= 24 * 60 * 60 * 1000
          : true;
        const isVisible =
          typeof document !== 'undefined' && document.visibilityState === 'visible';
        const hasGrantedOsPermission =
          isNativeAndroidApp() ||
          (typeof Notification !== 'undefined' && Notification.permission === 'granted');

        let deliveredNow = false;
        const alreadyDismissed =
          dismissedBannerIdsRef.current.has(latest.id) ||
          hasPersistedId(DISMISSED_BANNERS_STORAGE_KEY, latest.id);
        if (latest.id !== lastSeen && latest.id !== lastNotified && !alreadyDismissed) {
          if (isWithin24h) {
            showLiveBanner({ id: latest.id, title: latest.title, body: latest.body });
            if (isVisible) deliveredNow = true;
            try {
              localStorage.setItem('sisma_last_notified_announcement', latest.id);
              localStorage.setItem('sisma_last_seen_announcement', latest.id);
              if (Number.isFinite(createdMs)) {
                localStorage.setItem(
                  'sisma_last_announcement_ts',
                  String(Math.max(lastAnnTs, createdMs))
                );
              }
            } catch {
              // ignore
            }
            recordPersistedIds(DISMISSED_BANNERS_STORAGE_KEY, [latest.id], 150);
            if (lastSoundAnnouncementRef.current !== latest.id) {
              lastSoundAnnouncementRef.current = latest.id;
              if (!isNativeAndroidApp()) {
                void playNotificationSound();
              }
            }
            void syncNativeSessionState({ lastAnnId: latest.id });
            const shown = await showStatusBarNotification(latest.title, latest.body, {
              tag: `sisma-ann-${latest.id}`,
              url: latest.url || '/',
            });
            if (shown) deliveredNow = true;
          }
        } else if (
          (nativeNotifiedId === latest.id ||
            lastSeen === latest.id ||
            lastNotified === latest.id) &&
          (isVisible || hasGrantedOsPermission)
        ) {
          deliveredNow = true;
        }

        if (deliveredNow) {
          void acknowledgeNotificationDelivery(latest.id);
        }
      } catch {
        // Ignore offline/transient errors
      }
    };

    const checkMemberReminders = async () => {
      try {
        const identity = getDeviceNotificationIdentity();
        if (!identity.hasKnownIdentity) return;

        const params = new URLSearchParams({
          email: identity.email || '',
          name: identity.name || identity.lastRegUsername || '',
          ...(identity.lastRegUsername ? { altName: identity.lastRegUsername } : {}),
        });
        const res = await fetch(`/api/push/reminders?${params.toString()}`, {
          cache: 'no-store',
        });
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as { reminders?: MemberReminderNotification[] };
        const list = Array.isArray(json?.reminders) ? json.reminders : [];
        if (list.length === 0) return;

        // Mark older backlog reminders as seen so only the newest recent (<24h) reminder notifies
        if (list.length > 1) {
          try {
            const raw = localStorage.getItem(SEEN_REMINDERS_STORAGE_KEY);
            const parsed = raw ? (JSON.parse(raw) as unknown) : [];
            const seen = Array.isArray(parsed)
              ? parsed.filter((x): x is string => typeof x === 'string')
              : [];
            const olderIds = list.slice(1).map((r) => r.id);
            const merged = Array.from(new Set([...seen, ...olderIds])).slice(0, 50);
            localStorage.setItem(SEEN_REMINDERS_STORAGE_KEY, JSON.stringify(merged));
          } catch {
            // ignore
          }
        }

        const newest = list[0];
        const createdMs = Date.parse(newest.createdAt);
        const isWithin24h = Number.isFinite(createdMs)
          ? Date.now() - createdMs <= 24 * 60 * 60 * 1000
          : true;
        if (isWithin24h) {
          await deliverMemberReminder(newest);
        }
      } catch {
        // Ignore offline/transient errors
      }
    };

    let lastCheckAt = 0;
    const MIN_NOTIF_CHECK_COOLDOWN_MS = 10_000;
    const NOTIF_POLL_INTERVAL_MS = 35_000;

    const runChecks = (force = false) => {
      const now = Date.now();
      if (!force && now - lastCheckAt < MIN_NOTIF_CHECK_COOLDOWN_MS) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      lastCheckAt = now;
      if (!(firebaseUser && firebaseUser.emailVerified)) {
        void checkLatestAnnouncement();
      }
      void checkMemberReminders();
    };

    runChecks(true);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        runChecks();
      }
    }, NOTIF_POLL_INTERVAL_MS);
    const onVisibleOrFocus = () => {
      if (document.visibilityState === 'visible') {
        runChecks();
      }
    };
    const onOnline = () => {
      runChecks(true);
    };
    document.addEventListener('visibilitychange', onVisibleOrFocus);
    window.addEventListener('focus', onVisibleOrFocus);
    window.addEventListener('online', onOnline);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibleOrFocus);
      window.removeEventListener('focus', onVisibleOrFocus);
      window.removeEventListener('online', onOnline);
    };
  }, [
    DISMISSED_BANNERS_STORAGE_KEY,
    dismissLiveBanner,
    getDeviceNotificationIdentity,
    deliverMemberReminder,
    acknowledgeNotificationDelivery,
    hasPersistedId,
    recordPersistedIds,
    showLiveBanner,
    firebaseUser,
  ]);

  const activeLiveBannerId = liveBanner?.id ?? null;

  // Otomatis sembunyikan banner notifikasi di dalam aplikasi tepat setelah 5 detik
  useEffect(() => {
    if (!activeLiveBannerId) return;
    const hideTimer = window.setTimeout(() => {
      dismissLiveBanner();
    }, 5_000);
    return () => window.clearTimeout(hideTimer);
  }, [activeLiveBannerId, dismissLiveBanner]);

  const currentNav =
    NAV_ITEMS.find((n) => n.id === activeSection) ?? NAV_ITEMS[0];

  const lastFreshLoginAtRef = useRef<number>(0);
  const freshLoginHadTokenRef = useRef<boolean>(false);

  const isTrueAdminEmail = useCallback(
    (email: string, membersList: typeof state.members, savedAdminEmailNorm: string) => {
      const norm = email.trim().toLowerCase();
      if (!norm) return false;
      if (norm === 'admin@gmail.com' || norm === 'admin@hijratulfata.org') {
        return true;
      }
      if (!savedAdminEmailNorm || norm !== savedAdminEmailNorm) {
        return false;
      }
      const belongsToMember = membersList.some(
        (m) => m.email.trim().toLowerCase() === norm
      );
      return !belongsToMember;
    },
    []
  );

  const handleLogin = (
    loginEmail?: string,
    authToken?: string,
    serverRole?: string,
    serverMemberName?: string,
    serverIsAdmin?: boolean,
    loginMethod: 'password' | 'google' | 'biometric' = 'password',
    accessLogEntry?: AccessLogRecord
  ) => {
    lastFreshLoginAtRef.current = Date.now();
    freshLoginHadTokenRef.current = Boolean(authToken);
    setAdminSessionToken(authToken ?? null);
    try {
      if (authToken && getDirectGasWebAppUrl()) {
        localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, authToken);
        sessionStorage.setItem(SESSION_TOKEN_STORAGE_KEY, authToken);
      } else if (!authToken) {
        localStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
        sessionStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
    if (loginMethod !== 'google' && auth.currentUser) {
      const fbEmail = auth.currentUser.email?.trim().toLowerCase() || '';
      const targetEmail = (loginEmail || '').trim().toLowerCase();
      if (!targetEmail || (fbEmail && fbEmail !== targetEmail)) {
        void signOut(auth).catch(() => {});
        setFirebaseUser(null);
        setFirebaseIsAdmin(false);
      }
    }
    try {
      localStorage.setItem(LAST_LOGIN_METHOD_KEY, loginMethod);
      if (loginMethod === 'google' && loginEmail?.trim()) {
        localStorage.setItem(LAST_GOOGLE_EMAIL_KEY, loginEmail.trim().toLowerCase());
        if (serverMemberName?.trim()) {
          localStorage.setItem(LAST_GOOGLE_NAME_KEY, serverMemberName.trim());
        }
      }
    } catch {
      // ignore storage errors
    }
    if (loginEmail && loginEmail.trim()) {
      const normalized = loginEmail.trim().toLowerCase();
      const normalizedServerName = (serverMemberName || '').trim().toLowerCase();
      const savedAdmin = getSavedAdminOrgMeta();
      const savedAdminEmailNorm = savedAdmin?.adminEmail?.trim().toLowerCase() || '';
      const matchedMember = state.members.find(
        (m) =>
          m.email.trim().toLowerCase() === normalized ||
          m.name.trim().toLowerCase() === normalized ||
          (Boolean(normalizedServerName) &&
            m.name.trim().toLowerCase() === normalizedServerName)
      );
      const isAdminLogin =
        serverIsAdmin === true
          ? true
          : serverIsAdmin === false
            ? false
            : normalized === 'administrator' ||
              normalized === 'admin' ||
              isTrueAdminEmail(normalized, state.members, savedAdminEmailNorm);

      if (isAdminLogin) {
        const previousWasAdmin =
          getSavedSessionKind() === 'admin' ||
          state.profile.email.trim().toLowerCase() === 'admin@hijratulfata.org' ||
          isTrueAdminEmail(state.profile.email, state.members, savedAdminEmailNorm);
        saveSessionKind('admin');

        const loginEmailClean = loginEmail.trim().toLowerCase();
        const isGenericLoginEmail =
          !loginEmailClean.includes('@') ||
          loginEmailClean === 'admin@gmail.com' ||
          loginEmailClean === 'admin@hijratulfata.org';
        const isPrimaryBootstrapEmail = loginEmailClean === BOOTSTRAPPED_ADMIN_EMAIL;
        const savedAdminEmailClean = savedAdmin?.adminEmail?.trim() || '';
        const hasCustomSavedAdmin =
          Boolean(savedAdminEmailClean) &&
          savedAdminEmailNorm !== 'admin@hijratulfata.org' &&
          isTrueAdminEmail(savedAdminEmailClean, state.members, savedAdminEmailNorm);

        // Jika login menggunakan email pribadi (mis. shahrurrobby17@gmail.com atau shahrur234@gmail.com),
        // SELALU pertahankan email login tersebut agar antar akun Administrator tidak saling menimpa.
        const resolvedEmail = !isGenericLoginEmail
          ? loginEmailClean
          : hasCustomSavedAdmin
            ? savedAdminEmailClean
            : savedAdmin?.adminEmail &&
                isTrueAdminEmail(savedAdmin.adminEmail, state.members, savedAdminEmailNorm)
              ? savedAdmin.adminEmail
              : previousWasAdmin && state.profile.email
                ? state.profile.email
                : 'admin@hijratulfata.org';

        const isSharedPrimaryAdmin =
          isGenericLoginEmail ||
          isPrimaryBootstrapEmail ||
          (Boolean(savedAdminEmailNorm) && resolvedEmail.trim().toLowerCase() === savedAdminEmailNorm);

        const cleanServerName = (serverMemberName || '').trim();
        const isGenericDisplayName = (value?: string | null) => {
          const norm = (value || '').trim().toLowerCase();
          return (
            !norm ||
            norm === 'administrator' ||
            norm === 'admin majlis' ||
            norm === 'wais alqorni'
          );
        };
        const hasPersonalServerName =
          Boolean(cleanServerName) && !isGenericDisplayName(cleanServerName);
        const cleanSavedAdminName = (savedAdmin?.adminName || '').trim();
        const personalSavedAdminName = !isGenericDisplayName(cleanSavedAdminName)
          ? cleanSavedAdminName
          : '';
        const matchedMemberName = matchedMember?.name?.trim() || '';
        const prevMatchingPersonalName =
          previousWasAdmin &&
          state.profile.email.trim().toLowerCase() === resolvedEmail.toLowerCase() &&
          !isGenericDisplayName(state.profile.name)
            ? state.profile.name.trim()
            : '';

        const rawResolvedName = !isGenericLoginEmail
          ? (hasPersonalServerName ? cleanServerName : '') ||
            matchedMemberName ||
            (isSharedPrimaryAdmin ? personalSavedAdminName : '') ||
            prevMatchingPersonalName ||
            resolvedEmail.split('@')[0]?.replace(/[._-]+/g, ' ').trim() ||
            'Administrator'
          : (hasPersonalServerName ? cleanServerName : '') ||
            savedAdmin?.adminName ||
            (previousWasAdmin && state.profile.name ? state.profile.name : 'Administrator');
        const resolvedName =
          rawResolvedName.trim().toLowerCase() === 'wais alqorni'
            ? 'Administrator'
            : rawResolvedName;

        const resolvedRole = !isSharedPrimaryAdmin
          ? (serverRole?.trim() || matchedMember?.position?.trim() || 'Administrator')
          : savedAdmin?.adminRole ||
            serverRole?.trim() ||
            (previousWasAdmin && state.profile.role ? state.profile.role : 'Administrator');

        const ownSavedAvatar = getSavedUserAvatar(resolvedEmail);
        const savedAvatar = !isSharedPrimaryAdmin
          ? ownSavedAvatar
          : ownSavedAvatar ??
            getSavedUserAvatar('admin@hijratulfata.org') ??
            (savedAdmin?.adminAvatarUrl !== undefined
              ? savedAdmin.adminAvatarUrl
              : previousWasAdmin
                ? state.profile.avatarUrl
                : null);
        const resolvedAvatar =
          savedAvatar !== null
            ? isDefaultBundledAvatarUrl(savedAvatar)
              ? INITIAL_SISMA_STATE.profile.avatarUrl
              : savedAvatar
            : isSharedPrimaryAdmin
              ? INITIAL_SISMA_STATE.profile.avatarUrl
              : '';

        updateProfile(
          {
            ...state.profile,
            organizationName:
              savedAdmin?.organizationName || state.profile.organizationName,
            period: savedAdmin?.period || state.profile.period,
            name: resolvedName,
            email: resolvedEmail,
            role: resolvedRole,
            avatarUrl: resolvedAvatar,
          },
          { skipRemoteSync: true }
        );
        void syncNativeSessionState({
          isManager: true,
          userEmail: resolvedEmail,
          userName: resolvedName,
        });
        void saveBackgroundNotificationIdentity({
          email: resolvedEmail,
          name: resolvedName,
          isManager: true,
        });
        void ensurePushSubscribedOnUserAction(resolvedName, resolvedEmail, resolvedName);
        void initNativeNotifications(resolvedName, resolvedEmail, resolvedName);
      } else if (matchedMember) {
        saveSessionKind('member');
        const memberIsManager = isManagerRole(matchedMember.position);
        try {
          localStorage.setItem(
            LAST_MEMBER_IDENTITY_KEY,
            JSON.stringify({
              name: matchedMember.name,
              email: matchedMember.email,
              isManager: memberIsManager,
            })
          );
        } catch {
          // ignore
        }
        const savedAvatar =
          getSavedUserAvatar(matchedMember.email) ??
          getSavedUserAvatar(loginEmail.trim());
        const resolvedAvatar =
          savedAvatar !== null
            ? isDefaultBundledAvatarUrl(savedAvatar)
              ? INITIAL_SISMA_STATE.profile.avatarUrl
              : savedAvatar
            : matchedMember.id === 'AGT-001'
              ? INITIAL_SISMA_STATE.profile.avatarUrl
              : '';
        updateProfile(
          {
            ...state.profile,
            name: matchedMember.name,
            email: matchedMember.email,
            role: matchedMember.position,
            avatarUrl: resolvedAvatar,
          },
          { skipRemoteSync: true }
        );
        void syncNativeSessionState({
          isManager: memberIsManager,
          userEmail: matchedMember.email,
          userName: matchedMember.name,
        });
        void saveBackgroundNotificationIdentity({
          email: matchedMember.email,
          name: matchedMember.name,
          isManager: memberIsManager,
        });
        void ensurePushSubscribedOnUserAction(
          matchedMember.name,
          matchedMember.email,
          matchedMember.name
        );
        void initNativeNotifications(
          matchedMember.name,
          matchedMember.email,
          matchedMember.name
        );
      } else {
        saveSessionKind('member');
        const localName = loginEmail.split('@')[0]?.replace(/[._-]+/g, ' ').trim();
        const memberName = serverMemberName?.trim() || localName || state.profile.name;
        const memberEmail = loginEmail.trim();
        const resolvedRole = serverRole?.trim() || 'Anggota';
        const fallbackIsManager = isManagerRole(resolvedRole);
        try {
          localStorage.setItem(
            LAST_MEMBER_IDENTITY_KEY,
            JSON.stringify({
              name: memberName,
              email: memberEmail,
              isManager: fallbackIsManager,
            })
          );
        } catch {
          // ignore
        }
        void saveBackgroundNotificationIdentity({
          email: memberEmail,
          name: memberName,
          isManager: fallbackIsManager,
        });
        const savedAvatar = getSavedUserAvatar(memberEmail);
        const resolvedAvatar =
          savedAvatar !== null
            ? isDefaultBundledAvatarUrl(savedAvatar)
              ? INITIAL_SISMA_STATE.profile.avatarUrl
              : savedAvatar
            : '';
        updateProfile(
          {
            ...state.profile,
            name: memberName,
            email: memberEmail,
            role: resolvedRole,
            avatarUrl: resolvedAvatar,
          },
          { skipRemoteSync: true }
        );
        void syncNativeSessionState({
          isManager: fallbackIsManager,
          userEmail: memberEmail,
          userName: memberName,
        });
        void ensurePushSubscribedOnUserAction(memberName, memberEmail, memberName);
        void initNativeNotifications(memberName, memberEmail, memberName);
      }
    }
    const now = Date.now();
    lastActivityRef.current = now;
    try {
      localStorage.setItem(AUTH_STORAGE_KEY, 'true');
      localStorage.setItem(LAST_ACTIVITY_STORAGE_KEY, String(now));
      localStorage.setItem('sisma_device_registered_v1', 'true');
      if (loginMethod !== 'google' && loginEmail && loginEmail.trim()) {
        const cleanEmail = loginEmail.trim().toLowerCase();
        if (cleanEmail.includes('@')) {
          localStorage.setItem(LAST_REGISTERED_EMAIL_KEY, cleanEmail);
        }
        const preferredName = serverMemberName?.trim();
        if (preferredName) {
          localStorage.setItem(LAST_REGISTERED_USERNAME_KEY, preferredName);
        }
      }
      if (!getDirectGasWebAppUrl()) {
        localStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
    historyStackRef.current = [NavSection.BERANDA];
    lastBackPressRef.current = 0;
    isExitingAppRef.current = false;
    setExitToastVisible(false);
    setSessionExpiredNotice(false);
    setActiveSection(NavSection.BERANDA);
    setIsAuthenticated(true);
    pushUserGestureHistory(NavSection.BERANDA, true);
    window.scrollTo({ top: 0 });

    if (accessLogEntry?.id) {
      window.dispatchEvent(
        new CustomEvent<AccessLogRecord>('sisma:access-log-created', {
          detail: accessLogEntry,
        })
      );
    }

    window.dispatchEvent(
      new CustomEvent('sisma:retry-sync-fetch', {
        detail: { forceFull: true },
      })
    );

    if (loginMethod === 'google' && !accessLogEntry?.id) {
      const capturedToken = authToken || '';
      const capturedPlatform = getClientPlatformHint();
      void (async () => {
        try {
          const visitToken = readClientVisitToken();
          let bearer = capturedToken;
          if (!bearer && firebaseUserRef.current) {
            bearer = await firebaseUserRef.current.getIdToken().catch(() => '');
          }
          if (!bearer && !visitToken) return;
          const res = await fetch('/api/access-logs/activity', {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
              ...(visitToken ? { 'X-Sisma-Visit-Token': visitToken } : {}),
            },
            body: JSON.stringify({
              eventType: 'MASUK',
              method: 'Google',
              module: 'Autentikasi',
              summary: 'Masuk ke aplikasi SISMA dengan akun Google',
              platform: capturedPlatform,
              ...(visitToken ? { visitToken } : {}),
            }),
          });
          if (res.ok) {
            const payload = (await res.json().catch(() => null)) as {
              entry?: AccessLogRecord;
            } | null;
            if (payload?.entry?.id) {
              window.dispatchEvent(
                new CustomEvent<AccessLogRecord>('sisma:access-log-created', {
                  detail: payload.entry,
                })
              );
            }
          }
        } catch {
          // non-fatal access log error
        }
      })();
    }
  };

  const performLogout = useCallback(
    (expired = false) => {
      // Pertahankan identitas notifikasi latar belakang saat logout agar notifikasi tetap masuk tanpa perlu login ulang
      const preservedIdentity = getDeviceNotificationIdentity();
      if (preservedIdentity.hasKnownIdentity) {
        const label = preservedIdentity.name || preservedIdentity.email || 'Anggota';
        void syncGrantedPushSubscription(label, preservedIdentity.email, preservedIdentity.name);
        void syncNativeSessionState({
          ...(preservedIdentity.email ? { userEmail: preservedIdentity.email } : {}),
          ...(preservedIdentity.name || preservedIdentity.lastRegUsername
            ? { userName: preservedIdentity.name || preservedIdentity.lastRegUsername }
            : {}),
        });
        void saveBackgroundNotificationIdentity({
          email: preservedIdentity.email,
          name: preservedIdentity.name,
          altName: preservedIdentity.lastRegUsername,
        });
      }

      const logoutBearer = adminSessionTokenRef.current || '';
      const logoutFbUser = firebaseUserRef.current;
      const logoutVisitToken = readClientVisitToken();
      const logoutPlatform = getClientPlatformHint();
      const logoutReason = expired ? 'inactivity' : 'manual';

      void (async () => {
        try {
          let bearer = logoutBearer;
          if (!bearer && logoutFbUser) {
            bearer = await logoutFbUser.getIdToken().catch(() => '');
          }
          if (bearer || logoutVisitToken) {
            void fetch('/api/presence/heartbeat', {
              method: 'POST',
              credentials: 'include',
              keepalive: true,
              headers: {
                'Content-Type': 'application/json',
                ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
                ...(logoutVisitToken ? { 'X-Sisma-Visit-Token': logoutVisitToken } : {}),
              },
              body: JSON.stringify({
                status: 'offline',
                platform: logoutPlatform,
                ...(logoutVisitToken ? { visitToken: logoutVisitToken } : {}),
              }),
            }).catch(() => {});
          }
          await fetch('/api/auth/logout', {
            method: 'POST',
            credentials: 'include',
            keepalive: true,
            headers: {
              'Content-Type': 'application/json',
              ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
              ...(logoutVisitToken ? { 'X-Sisma-Visit-Token': logoutVisitToken } : {}),
            },
            body: JSON.stringify({
              reason: logoutReason,
              platform: logoutPlatform,
              ...(logoutVisitToken ? { visitToken: logoutVisitToken } : {}),
            }),
          });
        } catch {
          // non-fatal logout error
        } finally {
          await signOut(auth).catch(() => {});
        }
      })();

      lastFreshLoginAtRef.current = 0;
      freshLoginHadTokenRef.current = false;
      setAdminSessionToken(null);
      setSheetsSessionToken('');
      setFirebaseIsAdmin(false);
      recentlyVerifiedGoogleUidRef.current = null;
      liveBannerRef.current = null;
      setLiveBanner(null);
      clearClientVisitToken();
      try {
        localStorage.removeItem(AUTH_STORAGE_KEY);
        localStorage.removeItem(LAST_ACTIVITY_STORAGE_KEY);
        localStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
        sessionStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
        sessionStorage.removeItem('sisma_last_visit_ping_v1');
      } catch {
        // ignore storage errors
      }
      historyStackRef.current = [NavSection.BERANDA];
      lastBackPressRef.current = 0;
      setExitToastVisible(false);
      setQuickSheetOpen(false);
      setQrisSheetOpen(false);
      setSessionExpiredNotice(expired);
      setIsAuthenticated(false);
      window.scrollTo({ top: 0 });
    },
    [getDeviceNotificationIdentity]
  );

  const handleLoginRef = useRef(handleLogin);
  handleLoginRef.current = handleLogin;

  const generateMobileRandomToken = (byteLength: number): string => {
    const bytes = new Uint8Array(byteLength);
    window.crypto.getRandomValues(bytes);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 1) {
      bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  };

  const sha256HexClient = async (value: string): Promise<string> => {
    const encoded = new TextEncoder().encode(value);
    const digest = await window.crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  };

  const clearMobileGoogleSession = useCallback(() => {
    setMobileGoogleSession(null);
    setMobileGoogleError('');
    setMobileGoogleStatusMsg('');
    setMobileGoogleSubmittingCode(false);
    try {
      sessionStorage.removeItem(MOBILE_GOOGLE_SESSION_STORAGE_KEY);
      localStorage.removeItem(MOBILE_GOOGLE_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }, []);

  const verifyGoogleUserAuthorized = useCallback(
    async (
      user: FirebaseUser,
      firebaseIdToken: string,
      googleOAuthIdToken?: string,
      googleAccessToken?: string
    ): Promise<{
      allowed: boolean;
      isAdmin: boolean;
      memberName?: string;
      position?: string;
      accessLogEntry?: AccessLogRecord;
      error?: string;
    }> => {
      // Di mode Google Sheets GAS, cukup 1 panggilan auth/google-verify (sudah mengecek Anggota, AkunTerdaftar, AdminCloud)
      if (getDirectGasWebAppUrl()) {
        try {
          const res = await apiFetch('/api/auth/google-verify', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              firebaseIdToken,
              ...(googleOAuthIdToken ? { googleOAuthIdToken } : {}),
              ...(googleAccessToken ? { googleAccessToken } : {}),
              platform: getClientPlatformHint(),
            }),
          });
          const json = (await res.json().catch(() => ({}))) as {
            ok?: boolean;
            registered?: boolean;
            mustReregister?: boolean;
            isAdmin?: boolean;
            memberName?: string;
            position?: string;
            visitToken?: string;
            error?: string;
            accessLogEntry?: AccessLogRecord;
          };
          if (typeof json.visitToken === 'string' && json.visitToken) {
            saveClientVisitToken(json.visitToken);
          }
          const allowed = Boolean(res.ok && json.ok && json.registered && !json.mustReregister);
          if (!allowed) {
            const userEmailLabel = user.email || 'ini';
            return {
              allowed: false,
              isAdmin: false,
              error: json.mustReregister
                ? `Password akun (${userEmailLabel}) telah direset oleh Pengurus. Silakan Register ulang dengan Email Aktif sebelum Masuk dengan Google.`
                : json.error ||
                  `Akun Google (${userEmailLabel}) belum pernah terdaftar. Silakan tekan Register terlebih dahulu dan isi Email Aktif Anda.`,
            };
          }
          return {
            allowed: true,
            isAdmin: Boolean(json.isAdmin),
            memberName: json.memberName || user.displayName || undefined,
            position: json.position || undefined,
            accessLogEntry: json.accessLogEntry?.id ? json.accessLogEntry : undefined,
          };
        } catch {
          return {
            allowed: false,
            isAdmin: false,
            error: 'Gagal memverifikasi pendaftaran akun Google. Periksa koneksi internet Anda lalu coba lagi.',
          };
        }
      }

      const [fsCheck, serverCheck] = await Promise.all([
        verifyRegisteredGoogleAccountInFirestore(user),
        fetch('/api/auth/google-verify', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            firebaseIdToken,
            platform: getClientPlatformHint(),
          }),
        })
          .then(async (res) => {
            if (!res.ok) return { ok: false };
            const json = (await res.json().catch(() => ({}))) as {
              registered?: boolean;
              mustReregister?: boolean;
              memberName?: string;
              position?: string;
              visitToken?: string;
              accessLogEntry?: AccessLogRecord;
            };
            if (typeof json.visitToken === 'string' && json.visitToken) {
              saveClientVisitToken(json.visitToken);
            }
            return {
              ok: true,
              registered: Boolean(json.registered),
              mustReregister: Boolean(json.mustReregister),
              memberName: json.memberName,
              position: json.position,
              accessLogEntry: json.accessLogEntry?.id ? json.accessLogEntry : undefined,
            };
          })
          .catch(() => ({ ok: false })),
      ]);

      const serverSaysReset =
        serverCheck.ok && (serverCheck as { mustReregister?: boolean }).mustReregister === true;
      const serverRegistered =
        serverCheck.ok && (serverCheck as { registered?: boolean }).registered === true;
      const isAdm = fsCheck.isAdmin;
      const allowed = (fsCheck.registered || serverRegistered) && !serverSaysReset;

      if (!allowed) {
        const userEmailLabel = user.email || 'ini';
        return {
          allowed: false,
          isAdmin: false,
          error: serverSaysReset
            ? `Password akun (${userEmailLabel}) telah direset oleh Pengurus. Silakan Register ulang dengan Email Aktif sebelum Masuk dengan Google.`
            : fsCheck.offlineOrError && !serverCheck.ok
              ? 'Gagal memverifikasi pendaftaran akun Google. Periksa koneksi internet Anda lalu coba lagi.'
              : `Akun Google (${userEmailLabel}) belum pernah terdaftar. Silakan tekan Register terlebih dahulu dan isi Email Aktif Anda.`,
        };
      }

      return {
        allowed: true,
        isAdmin: isAdm,
        memberName:
          fsCheck.memberName ||
          (serverCheck as { memberName?: string }).memberName ||
          user.displayName ||
          undefined,
        position:
          fsCheck.position ||
          (serverCheck as { position?: string }).position ||
          undefined,
        accessLogEntry: (serverCheck as { accessLogEntry?: AccessLogRecord }).accessLogEntry,
      };
    },
    []
  );

  const completeMobileGoogleCredential = useCallback(
    async (
      creds: {
        googleIdToken?: string;
        googleAccessToken?: string;
        verifiedByServer?: boolean;
        isAdmin?: boolean;
        memberName?: string;
        position?: string;
        gasToken?: string;
      },
      alreadyLocked = false
    ) => {
      if (!alreadyLocked && completingMobileGoogleRef.current) return;
      completingMobileGoogleRef.current = true;
      try {
        setMobileGoogleStatusMsg('Login terverifikasi! Mengaktifkan akun SISMA...');
        const credential = GoogleAuthProvider.credential(
          creds.googleIdToken || null,
          creds.googleAccessToken || null
        );
        const result = await signInWithCredential(auth, credential);
        const user = result.user;
        if (!user || !user.email) {
          setMobileGoogleError('Akun Google tidak memiliki alamat email yang valid.');
          return;
        }
        const idToken = await user.getIdToken();

        let authz: {
          allowed: boolean;
          isAdmin: boolean;
          memberName?: string;
          position?: string;
          accessLogEntry?: AccessLogRecord;
          error?: string;
        };

        if (creds.verifiedByServer) {
          authz = {
            allowed: true,
            isAdmin: Boolean(
              creds.isAdmin || user.email.trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL
            ),
            memberName: creds.memberName || user.displayName || undefined,
            position: creds.position || undefined,
          };
          if (creds.gasToken) {
            setSheetsSessionToken(creds.gasToken);
          }
        } else {
          authz = await verifyGoogleUserAuthorized(
            user,
            idToken,
            creds.googleIdToken,
            creds.googleAccessToken
          );
        }

        if (!authz.allowed) {
          await signOut(auth).catch(() => {});
          setFirebaseUser(null);
          setFirebaseIsAdmin(false);
          clearMobileGoogleSession();
          setMobileGoogleError(
            authz.error ||
              'Akun Google ini belum terdaftar. Silakan Register terlebih dahulu dengan Email Aktif Anda.'
          );
          return;
        }

        recentlyVerifiedGoogleUidRef.current = {
          uid: user.uid,
          isAdmin: authz.isAdmin,
          at: Date.now(),
        };
        if (!getDirectGasWebAppUrl()) {
          await ensureUserProfileDoc(user);
        }
        setFirebaseUser(user);
        setFirebaseIsAdmin(authz.isAdmin);
        setFirebaseAuthReady(true);

        clearMobileGoogleSession();
        const isPrimaryBootstrapGoogle =
          user.email.trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
        handleLoginRef.current(
          user.email,
          idToken,
          authz.isAdmin
            ? isPrimaryBootstrapGoogle
              ? 'Administrator'
              : authz.position || 'Administrator'
            : authz.position,
          authz.isAdmin
            ? isPrimaryBootstrapGoogle
              ? 'Administrator'
              : authz.memberName || user.displayName || 'Administrator'
            : authz.memberName || user.displayName || undefined,
          authz.isAdmin,
          'google',
          authz.accessLogEntry
        );
      } catch {
        setMobileGoogleError(
          'Gagal masuk menggunakan kredensial Google. Silakan ulangi login Google.'
        );
      } finally {
        completingMobileGoogleRef.current = false;
      }
    },
    [clearMobileGoogleSession, verifyGoogleUserAuthorized]
  );

  const exchangeMobileGooglePacket = useCallback(
    async (session: ActiveMobileGoogleSession, packet: string) => {
      const cleanPacket = packet.trim();
      if (!cleanPacket || completingMobileGoogleRef.current) return;
      completingMobileGoogleRef.current = true;
      setMobileGoogleSubmittingCode(true);
      setMobileGoogleError('');
      setMobileGoogleStatusMsg('Menyelesaikan verifikasi akun...');
      let handedOffToCredential = false;
      try {
        const res = await apiFetch('/api/auth/mobile-google/exchange', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: session.sessionId,
            readSecret: session.readSecret,
            startToken: session.startToken,
            packet: cleanPacket,
          }),
        });
        const rawText = await res.text();
        let json: {
          ok?: boolean;
          googleIdToken?: string;
          googleAccessToken?: string;
          verifiedByServer?: boolean;
          isAdmin?: boolean;
          memberName?: string;
          position?: string;
          token?: string;
          error?: string;
        } = {};
        let parsedAsJson = false;
        try {
          json = JSON.parse(rawText || '{}');
          parsedAsJson = true;
        } catch {
          parsedAsJson = false;
        }
        if (!res.ok || !json.ok || (!json.googleIdToken && !json.googleAccessToken)) {
          setMobileGoogleError(
            json.error ||
              (!parsedAsJson
                ? `Respons server bukan JSON (HTTP ${res.status}). Pastikan Code.gs sudah di-deploy ulang.`
                : 'Kode login Google tidak valid atau sudah kedaluwarsa.')
          );
          return;
        }
        handedOffToCredential = true;
        await completeMobileGoogleCredential(
          {
            googleIdToken: json.googleIdToken,
            googleAccessToken: json.googleAccessToken,
            verifiedByServer: json.verifiedByServer,
            isAdmin: json.isAdmin,
            memberName: json.memberName,
            position: json.position,
            gasToken: json.token,
          },
          true
        );
      } catch {
        setMobileGoogleError('Gagal menghubungi server untuk verifikasi login Google.');
      } finally {
        if (!handedOffToCredential) {
          completingMobileGoogleRef.current = false;
        }
        setMobileGoogleSubmittingCode(false);
      }
    },
    [completeMobileGoogleCredential]
  );

  const startMobileGoogleHandoff = useCallback(
    async (mode: 'apk' | 'pwa'): Promise<{ ok: boolean; error?: string }> => {
      try {
        const sessionId = generateMobileRandomToken(18);
        const readSecret = generateMobileRandomToken(24);
        const origin =
          typeof window !== 'undefined' &&
          window.location.origin.startsWith('https://')
            ? window.location.origin
            : 'https://sisma.shahrur234.workers.dev';
        const handoffUrl = `${origin}/?sisma_mobile_auth=${encodeURIComponent(
          sessionId
        )}&mode=${mode}`;

        // Buka browser secara sinkron sebelum await agar user-gesture PWA/mobile tidak terblokir
        let pwaOpened = false;
        if (mode === 'pwa') {
          try {
            const openedWin = window.open(handoffUrl, '_blank', 'noopener');
            pwaOpened = Boolean(openedWin);
          } catch {
            pwaOpened = false;
          }
        }
        const openBrowserPromise =
          mode === 'apk' ? openExternalBrowser(handoffUrl) : Promise.resolve(pwaOpened);

        const readSecretHash = await sha256HexClient(readSecret);
        const [openedInBrowser, res] = await Promise.all([
          openBrowserPromise,
          apiFetch('/api/auth/mobile-google/start', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId, readSecretHash }),
          }),
        ]);

        const rawStartText = await res.text();
        let json: {
          ok?: boolean;
          startToken?: string;
          expiresAt?: number;
          error?: string;
        } = {};
        let startParsedAsJson = false;
        try {
          json = JSON.parse(rawStartText || '{}');
          startParsedAsJson = true;
        } catch {
          startParsedAsJson = false;
        }
        if (!res.ok || !json.ok || !json.startToken) {
          return {
            ok: false,
            error:
              json.error ||
              (!startParsedAsJson
                ? `Respons server bukan JSON (HTTP ${res.status}). Pastikan VITE_GAS_WEBAPP_URL aktif.`
                : 'Gagal memulai sesi login Google untuk HP.'),
          };
        }

        const activeSession: ActiveMobileGoogleSession = {
          sessionId,
          readSecret,
          startToken: json.startToken,
          handoffUrl,
          mode,
          openedInBrowser,
          expiresAt: json.expiresAt || Date.now() + 5 * 60_000,
        };
        setMobileGoogleError('');
        setMobileGoogleStatusMsg('');
        setMobileGoogleSession(activeSession);
        try {
          sessionStorage.setItem(MOBILE_GOOGLE_SESSION_STORAGE_KEY, JSON.stringify(activeSession));
          localStorage.removeItem(MOBILE_GOOGLE_STORAGE_KEY);
        } catch {
          // ignore storage errors
        }
        return { ok: false };
      } catch {
        return {
          ok: false,
          error: 'Gagal memulai autentikasi Google HP. Periksa koneksi internet Anda.',
        };
      }
    },
    []
  );

  useEffect(() => {
    if (!mobileGoogleSession) return;
    let cancelled = false;
    const session = mobileGoogleSession;

    const handleCallbackUrl = (rawUrl: string) => {
      if (!rawUrl || cancelled) return;
      try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== 'org.hijratulfata.sisma:' || parsed.host !== 'auth') return;
        const sid = parsed.searchParams.get('sid') || '';
        const packet = parsed.searchParams.get('packet') || '';
        if (sid === session.sessionId && packet) {
          void exchangeMobileGooglePacket(session, packet);
        }
      } catch {
        // ignore invalid callback url
      }
    };

    const checkLocalStorageResult = () => {
      if (cancelled) return;
      try {
        const raw = localStorage.getItem(MOBILE_GOOGLE_STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw) as { sid?: string; packet?: string };
        if (parsed?.sid === session.sessionId && parsed?.packet) {
          localStorage.removeItem(MOBILE_GOOGLE_STORAGE_KEY);
          void exchangeMobileGooglePacket(session, parsed.packet);
        }
      } catch {
        // ignore storage errors
      }
    };

    const checkPendingAndStorage = async () => {
      if (cancelled) return;
      if (isNativeAndroidApp()) {
        const pendingUrl = await consumePendingNativeAuthCallback();
        if (pendingUrl) {
          handleCallbackUrl(pendingUrl);
          return;
        }
      }
      checkLocalStorageResult();
    };

    const onNativeAuthCallback = (event: Event) => {
      const detailUrl = (event as CustomEvent<{ url?: string }>).detail?.url;
      if (typeof detailUrl === 'string' && detailUrl) {
        handleCallbackUrl(detailUrl);
      }
    };

    const onStorageEvent = (event: StorageEvent) => {
      if (event.key === MOBILE_GOOGLE_STORAGE_KEY) {
        checkLocalStorageResult();
      }
    };

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void checkPendingAndStorage();
      }
    };

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel(MOBILE_GOOGLE_BC_NAME);
        bc.onmessage = (event: MessageEvent<{ sid?: string; packet?: string }>) => {
          if (event.data?.sid === session.sessionId && event.data?.packet) {
            void exchangeMobileGooglePacket(session, event.data.packet);
          }
        };
      }
    } catch {
      // ignore BroadcastChannel errors
    }

    window.addEventListener('sisma:native-auth-callback', onNativeAuthCallback);
    window.addEventListener('storage', onStorageEvent);
    window.addEventListener('focus', onVisibilityOrFocus);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);

    void checkPendingAndStorage();

    const pollTimer = window.setInterval(async () => {
      if (cancelled || completingMobileGoogleRef.current) return;
      if (Date.now() > session.expiresAt) {
        setMobileGoogleError('Sesi login Google kedaluwarsa. Tutup lalu tekan Masuk dengan Google lagi.');
        return;
      }
      try {
        const res = await apiFetch('/api/auth/mobile-google/status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: session.sessionId,
            readSecret: session.readSecret,
            startToken: session.startToken,
          }),
        });
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as {
          ok?: boolean;
          status?: 'pending' | 'completed' | 'consumed' | 'expired';
          googleIdToken?: string;
          googleAccessToken?: string;
          verifiedByServer?: boolean;
          isAdmin?: boolean;
          memberName?: string;
          position?: string;
          token?: string;
        };
        if (json.status === 'completed' && (json.googleIdToken || json.googleAccessToken)) {
          setMobileGoogleStatusMsg('Login terverifikasi! Mengaktifkan akun SISMA...');
          await completeMobileGoogleCredential({
            googleIdToken: json.googleIdToken,
            googleAccessToken: json.googleAccessToken,
            verifiedByServer: json.verifiedByServer,
            isAdmin: json.isAdmin,
            memberName: json.memberName,
            position: json.position,
            gasToken: json.token,
          });
        } else if (json.status === 'expired') {
          setMobileGoogleError('Sesi login Google kedaluwarsa. Silakan ulangi kembali.');
        }
      } catch {
        // ignore transient poll errors
      }
    }, 3000);

    return () => {
      cancelled = true;
      window.clearInterval(pollTimer);
      window.removeEventListener('sisma:native-auth-callback', onNativeAuthCallback);
      window.removeEventListener('storage', onStorageEvent);
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      try {
        bc?.close();
      } catch {
        // ignore
      }
    };
  }, [mobileGoogleSession, exchangeMobileGooglePacket, completeMobileGoogleCredential]);

  const handleFirebaseGoogleLogin = async (): Promise<{ ok: boolean; error?: string }> => {
    if (isNativeAndroidApp()) {
      return startMobileGoogleHandoff('apk');
    }
    if (isStandaloneMobilePwa()) {
      return startMobileGoogleHandoff('pwa');
    }
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const user = cred.user;
      if (!user || !user.email) {
        return { ok: false, error: 'Akun Google tidak memiliki alamat email yang valid.' };
      }
      const oauthCred = GoogleAuthProvider.credentialFromResult(cred);
      const idToken = await user.getIdToken();
      const authz = await verifyGoogleUserAuthorized(
        user,
        idToken,
        oauthCred?.idToken || undefined,
        oauthCred?.accessToken || undefined
      );
      if (!authz.allowed) {
        await signOut(auth).catch(() => {});
        setFirebaseUser(null);
        setFirebaseIsAdmin(false);
        return {
          ok: false,
          error:
            authz.error ||
            'Akun Google ini belum pernah terdaftar. Silakan Register terlebih dahulu dengan Email Aktif Anda.',
        };
      }

      recentlyVerifiedGoogleUidRef.current = {
        uid: user.uid,
        isAdmin: authz.isAdmin,
        at: Date.now(),
      };
      if (!getDirectGasWebAppUrl()) {
        await ensureUserProfileDoc(user);
      }
      setFirebaseUser(user);
      setFirebaseIsAdmin(authz.isAdmin);
      setFirebaseAuthReady(true);

      const isPrimaryBootstrapGoogle =
        user.email.trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
      handleLogin(
        user.email,
        idToken,
        authz.isAdmin
          ? isPrimaryBootstrapGoogle
            ? 'Administrator'
            : authz.position || 'Administrator'
          : authz.position,
        authz.isAdmin
          ? isPrimaryBootstrapGoogle
            ? 'Administrator'
            : authz.memberName || user.displayName || 'Administrator'
          : authz.memberName || user.displayName || undefined,
        authz.isAdmin,
        'google',
        authz.accessLogEntry
      );
      return { ok: true };
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const message = (err as { message?: string })?.message || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return { ok: false };
      }
      if (
        code === 'auth/missing-initial-state' ||
        code === 'auth/popup-blocked' ||
        message.toLowerCase().includes('missing initial state') ||
        message.toLowerCase().includes('sessionstorage')
      ) {
        if (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '')) {
          return startMobileGoogleHandoff('pwa');
        }
        return {
          ok: false,
          error:
            code === 'auth/popup-blocked'
              ? 'Popup login Google diblokir browser. Izinkan popup lalu coba lagi.'
              : 'Sesi login Google terputus karena penyimpanan browser terisolasi. Nonaktifkan mode Samaran atau izinkan popup lalu coba lagi.',
        };
      }
      if (code === 'auth/unauthorized-domain') {
        const host =
          typeof window !== 'undefined' && window.location.hostname
            ? window.location.hostname
            : 'domain ini';
        return {
          ok: false,
          error: `Domain "${host}" belum didaftarkan di Firebase Authentication. Tambahkan domain tersebut di Firebase Console → Authentication → Settings → Authorized domains.`,
        };
      }
      return {
        ok: false,
        error: 'Gagal masuk dengan Google Firebase. Periksa koneksi internet dan coba lagi.',
      };
    }
  };

  const handleLogout = () => setLogoutConfirmOpen(true);

  const adminSessionTokenRef = useRef<string | null>(adminSessionToken);
  adminSessionTokenRef.current = adminSessionToken;

  const membersListRef = useRef(state.members);
  membersListRef.current = state.members;

  const profileEmailForSessionNorm = state.profile.email.trim().toLowerCase();
  const profileNameForSessionNorm = state.profile.name.trim().toLowerCase();
  const activeMemberPosition =
    (profileEmailForSessionNorm
      ? state.members.find((m) => m.email.trim().toLowerCase() === profileEmailForSessionNorm)
          ?.position
      : undefined) ||
    (profileNameForSessionNorm
      ? state.members.find((m) => m.name.trim().toLowerCase() === profileNameForSessionNorm)
          ?.position
      : undefined) ||
    '';

  // Verifikasi & segarkan token sesi via cookie HttpOnly di memori aplikasi
  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    const savedKind = getSavedSessionKind();
    const profileEmailNorm = state.profile.email.trim().toLowerCase();
    const savedAdminEmailNorm = getSavedAdminOrgMeta()?.adminEmail?.trim().toLowerCase() || '';
    const currentMembers = membersListRef.current;
    const matchedMember =
      currentMembers.find(
        (m) => Boolean(profileEmailNorm) && m.email.trim().toLowerCase() === profileEmailNorm
      ) ||
      currentMembers.find(
        (m) =>
          Boolean(profileNameForSessionNorm) &&
          m.name.trim().toLowerCase() === profileNameForSessionNorm
      );
    const isAdminEmail = isTrueAdminEmail(profileEmailNorm, currentMembers, savedAdminEmailNorm);
    const isAdminSession = savedKind === 'admin' || (savedKind !== 'member' && isAdminEmail);
    const resolvedRole =
      profileEmailNorm === 'admin@gmail.com' ||
      profileEmailNorm === 'admin@hijratulfata.org'
        ? 'Administrator'
        : isAdminSession
          ? state.profile.role || 'Administrator'
          : matchedMember?.position || activeMemberPosition || state.profile.role || 'Anggota';
    const isAdminOrManagerProfile = isAdminSession || isManagerRole(resolvedRole);

    if (!isAdminOrManagerProfile) return;

    // Jika sesi aktif menggunakan Firebase Auth, tidak perlu verifikasi /api/auth/session
    if (firebaseUserRef.current) {
      return;
    }

    // Jika sesi ini baru saja login tanpa token dari server (mis. anggota biasa yang tidak butuh token),
    // jangan memanggil /api/auth/session agar tidak menendang pengguna keluar secara keliru,
    // kecuali perannya baru saja dipromosikan menjadi Pengurus.
    const isFreshLogin = lastFreshLoginAtRef.current > 0;
    if (
      isFreshLogin &&
      !freshLoginHadTokenRef.current &&
      !isAdminSession &&
      !isManagerRole(resolvedRole)
    ) {
      return;
    }
    // Jika baru saja login (< 15 detik) dan sudah memegang token segar dari /api/auth/login,
    // tidak perlu langsung memverifikasi ulang /api/auth/session yang bisa memicu logout prematur.
    if (
      isFreshLogin &&
      Date.now() - lastFreshLoginAtRef.current < 15_000 &&
      Boolean(adminSessionTokenRef.current)
    ) {
      return;
    }

    const hydrateSession = async () => {
      try {
        const res = await fetch('/api/auth/session', {
          cache: 'no-store',
          credentials: 'include',
          headers: adminSessionTokenRef.current
            ? { Authorization: `Bearer ${adminSessionTokenRef.current}` }
            : {},
        });
        if (!res.ok || cancelled) {
          if (
            !cancelled &&
            res.status === 401 &&
            getDirectGasWebAppUrl() &&
            !firebaseUserRef.current &&
            (!adminSessionTokenRef.current || isAdminSession || isManagerRole(resolvedRole))
          ) {
            performLogout(true);
          }
          return;
        }
        const json = (await res.json()) as {
          authenticated?: boolean;
          token?: string;
          role?: string;
        };
        if (cancelled) return;
        if (json.authenticated && typeof json.token === 'string') {
          if (!savedKind && json.role) {
            saveSessionKind(json.role === 'admin' ? 'admin' : 'member');
          }
          freshLoginHadTokenRef.current = true;
          setAdminSessionToken(json.token);
          if (getDirectGasWebAppUrl()) {
            try {
              sessionStorage.setItem(SESSION_TOKEN_STORAGE_KEY, json.token);
            } catch {
              // ignore storage errors
            }
          }
        } else if (json.authenticated === false) {
          // Hanya paksa logout jika ini sesi hasil reload tanpa token segar atau sesi Admin resmi
          if (!adminSessionTokenRef.current || isAdminSession) {
            performLogout(true);
          }
        }
      } catch {
        // Tetap gunakan cache lokal jika sedang offline
      }
    };

    void hydrateSession();
    return () => {
      cancelled = true;
    };
  }, [
    isAuthenticated,
    state.profile.email,
    state.profile.role,
    profileNameForSessionNorm,
    activeMemberPosition,
    isTrueAdminEmail,
    performLogout,
  ]);

  // Jika server menolak mutasi bagian terproteksi karena sesi tidak sah, segarkan token dulu sebelum logout
  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    let refreshInFlight = false;

    const handleSyncAuthRequired = (event: Event) => {
      const rejected = (event as CustomEvent<string[]>).detail;
      if (!Array.isArray(rejected) || rejected.length === 0) return;

      const savedKind = getSavedSessionKind();
      const profileEmailNorm = state.profile.email.trim().toLowerCase();
      const savedAdminEmailNorm = getSavedAdminOrgMeta()?.adminEmail?.trim().toLowerCase() || '';
      const isAdminSess =
        savedKind === 'admin' ||
        (savedKind !== 'member' &&
          isTrueAdminEmail(profileEmailNorm, state.members, savedAdminEmailNorm));
      const matchedMember = state.members.find(
        (m) => Boolean(profileEmailNorm) && m.email.trim().toLowerCase() === profileEmailNorm
      );
      const role = isAdminSess
        ? state.profile.role || 'Administrator'
        : matchedMember?.position || activeMemberPosition || 'Anggota';

      const shouldRequireRelogin =
        rejected.includes('*') ||
        (rejected.includes('members') && (isAdminSess || isManagerRole(role))) ||
        (rejected.includes('activities') && (isAdminSess || isManagerRole(role))) ||
        (rejected.includes('assets') && (isAdminSess || isManagerRole(role))) ||
        (rejected.includes('visitors') && (isAdminSess || isManagerRole(role))) ||
        (rejected.includes('organization') && isAdminSess) ||
        (rejected.includes('sekretarisDocs') && (isAdminSess || isSekretarisEditorRole(role))) ||
        (rejected.includes('bendaharaUtamaRecords') &&
          (isAdminSess || isBendaharaUtamaEditorRole(role))) ||
        (rejected.includes('bendaharaKegiatanRecords') &&
          (isAdminSess || isBendaharaKegiatanEditorRole(role))) ||
        (rejected.includes('arisan') && (isAdminSess || isArisanEditorRole(role)));

      if (!shouldRequireRelogin || refreshInFlight) return;
      refreshInFlight = true;

      void (async () => {
        try {
          if (firebaseUserRef.current) {
            const freshToken = await firebaseUserRef.current.getIdToken(true);
            if (cancelled) return;
            if (freshToken) {
              freshLoginHadTokenRef.current = true;
              setAdminSessionToken(freshToken);
              window.dispatchEvent(new CustomEvent('sisma:retry-sync-fetch'));
              return;
            }
            performLogout(true);
            return;
          }

          const res = await fetch('/api/auth/session', {
            cache: 'no-store',
            credentials: 'include',
            headers: adminSessionTokenRef.current
              ? { Authorization: `Bearer ${adminSessionTokenRef.current}` }
              : {},
          });
          if (cancelled) return;
          if (!res.ok) {
            if (res.status === 401 || res.status === 403) {
              performLogout(true);
            }
            return;
          }
          const json = (await res.json()) as {
            authenticated?: boolean;
            token?: string;
            role?: string;
          };
          if (cancelled) return;
          if (json.authenticated && typeof json.token === 'string') {
            freshLoginHadTokenRef.current = true;
            setAdminSessionToken(json.token);
            if (getDirectGasWebAppUrl()) {
              try {
                sessionStorage.setItem(SESSION_TOKEN_STORAGE_KEY, json.token);
              } catch {
                // ignore storage errors
              }
            }
            window.dispatchEvent(new CustomEvent('sisma:retry-sync-fetch'));
            return;
          }
          if (json.authenticated === false) {
            performLogout(true);
          }
        } catch {
          // Abaikan gangguan jaringan sementara agar tidak memutus sesi saat offline
        } finally {
          refreshInFlight = false;
        }
      })();
    };

    window.addEventListener('sisma:sync-auth-required', handleSyncAuthRequired);
    return () => {
      cancelled = true;
      window.removeEventListener('sisma:sync-auth-required', handleSyncAuthRequired);
    };
  }, [
    isAuthenticated,
    state.profile.email,
    state.profile.role,
    state.members,
    activeMemberPosition,
    isTrueAdminEmail,
    performLogout,
  ]);

  const [syncWarning, setSyncWarning] = useState<string | null>(null);
  const [gasUrlInput, setGasUrlInput] = useState<string>('');
  const [gasUrlError, setGasUrlError] = useState<string>('');
  useEffect(() => {
    const handleSyncWarning = (event: Event) => {
      const msg = (event as CustomEvent<string | null>).detail;
      setSyncWarning(typeof msg === 'string' && msg.trim() ? msg.trim() : null);
    };
    window.addEventListener('sisma:sync-warning', handleSyncWarning);
    return () => {
      window.removeEventListener('sisma:sync-warning', handleSyncWarning);
    };
  }, []);

  const handleSaveManualGasUrl = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const saved = setRuntimeGasWebAppUrl(gasUrlInput);
      if (!saved) {
        setGasUrlError(
          'Masukkan URL Web App Google Apps Script yang valid (https://script.google.com/macros/s/.../exec).'
        );
        return;
      }
      setGasUrlError('');
      setSyncWarning(null);
      window.location.reload();
    },
    [gasUrlInput]
  );

  // Auto-logout setelah 10 menit tidak ada aktivitas pengguna (termasuk saat tab/HP sleep)
  useEffect(() => {
    if (!isAuthenticated) return;

    let lastPersisted = Date.now();
    lastActivityRef.current = lastPersisted;
    try {
      localStorage.setItem(LAST_ACTIVITY_STORAGE_KEY, String(lastPersisted));
    } catch {
      // ignore
    }

    let timeoutId: number | null = null;

    const triggerIfExpired = () => {
      const elapsed = Date.now() - lastActivityRef.current;
      if (elapsed >= INACTIVITY_TIMEOUT_MS) {
        performLogout(true);
        return true;
      }
      return false;
    };

    const scheduleTimer = () => {
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      const remaining = Math.max(
        1000,
        INACTIVITY_TIMEOUT_MS - (Date.now() - lastActivityRef.current)
      );
      timeoutId = window.setTimeout(() => {
        if (!triggerIfExpired()) {
          scheduleTimer();
        }
      }, remaining);
    };

    const recordActivity = () => {
      const now = Date.now();
      if (now - lastActivityRef.current >= INACTIVITY_TIMEOUT_MS) {
        performLogout(true);
        return;
      }
      lastActivityRef.current = now;
      if (now - lastPersisted >= 5000) {
        lastPersisted = now;
        try {
          localStorage.setItem(LAST_ACTIVITY_STORAGE_KEY, String(now));
        } catch {
          // ignore
        }
      }
      scheduleTimer();
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        if (!triggerIfExpired()) {
          scheduleTimer();
        }
      }
    };

    const activityEvents: (keyof WindowEventMap)[] = [
      'pointerdown',
      'mousedown',
      'keydown',
      'touchstart',
      'scroll',
      'wheel',
      'click',
    ];

    activityEvents.forEach((evt) =>
      window.addEventListener(evt, recordActivity, { passive: true })
    );
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    scheduleTimer();
    const intervalId = window.setInterval(() => {
      triggerIfExpired();
    }, 10_000);

    return () => {
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      window.clearInterval(intervalId);
      activityEvents.forEach((evt) => window.removeEventListener(evt, recordActivity));
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [isAuthenticated, INACTIVITY_TIMEOUT_MS, performLogout]);

  // Lightweight live app presence heartbeat (online while visible, offline on hide/close)
  useEffect(() => {
    if (!isAuthenticated) return;
    let disposed = false;
    let lastSentAt = 0;

    const sendHeartbeat = (status: 'online' | 'offline', force = false) => {
      if (disposed && status === 'online') return;
      const now = Date.now();
      if (status === 'online' && !force && now - lastSentAt < 25_000) return;
      lastSentAt = now;
      const visitToken = readClientVisitToken();
      const platform = getClientPlatformHint();
      const storedBearer = adminSessionTokenRef.current || '';
      const fbUser = firebaseUserRef.current;

      const dispatch = (bearer: string) => {
        if (!bearer && !visitToken) return;
        void fetch('/api/presence/heartbeat', {
          method: 'POST',
          credentials: 'include',
          keepalive: status === 'offline',
          headers: {
            'Content-Type': 'application/json',
            ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
            ...(visitToken ? { 'X-Sisma-Visit-Token': visitToken } : {}),
          },
          body: JSON.stringify({
            status,
            platform,
            ...(visitToken ? { visitToken } : {}),
          }),
        }).catch(() => {});
      };

      if (storedBearer || !fbUser) {
        dispatch(storedBearer);
        return;
      }
      if (status === 'offline') {
        dispatch('');
        return;
      }
      void fbUser
        .getIdToken()
        .then((tok) => dispatch(tok))
        .catch(() => dispatch(''));
    };

    if (document.visibilityState === 'visible') {
      sendHeartbeat('online', true);
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        sendHeartbeat('online');
      } else {
        sendHeartbeat('offline', true);
      }
    };
    const onFocus = () => sendHeartbeat('online');
    const onPageHide = () => sendHeartbeat('offline', true);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        sendHeartbeat('online', true);
      }
    }, 60_000);

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onFocus);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      disposed = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [isAuthenticated, adminSessionToken]);

  const handleGoBack = useCallback(() => {
    if (qrisSheetOpenRef.current) {
      setQrisSheetOpen(false);
      return;
    }
    if (quickSheetOpenRef.current) {
      setQuickSheetOpen(false);
      return;
    }
    if (window.__sismaModuleBackPress?.()) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (historyStackRef.current.length > 1) {
      historyStackRef.current.pop();
      const prev =
        historyStackRef.current[historyStackRef.current.length - 1] || NavSection.BERANDA;
      setNavDirection('back');
      setActiveSection(prev);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (activeSectionRef.current !== NavSection.BERANDA) {
      historyStackRef.current = [NavSection.BERANDA];
      setNavDirection('back');
      setActiveSection(NavSection.BERANDA);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const lastMenuAccessLoggedAtRef = useRef<Map<string, number>>(new Map());

  const trackMenuNavigationAccess = useCallback((sectionId: NavSection) => {
    const navLabel = NAV_ITEMS.find((item) => item.id === sectionId)?.label || String(sectionId);
    const now = Date.now();
    const prevTs = lastMenuAccessLoggedAtRef.current.get(navLabel) ?? 0;
    if (now - prevTs < 1_000) return;
    lastMenuAccessLoggedAtRef.current.set(navLabel, now);

    const visitToken = readClientVisitToken();
    const platform = getClientPlatformHint();
    const initialBearer = adminSessionTokenRef.current || '';
    const fbUser = firebaseUserRef.current;

    void (async () => {
      try {
        let bearer = initialBearer;
        if (!bearer && fbUser) {
          bearer = await fbUser.getIdToken().catch(() => '');
        }
        if (!bearer && !visitToken) return;
        const res = await fetch('/api/access-logs/activity', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
            ...(visitToken ? { 'X-Sisma-Visit-Token': visitToken } : {}),
          },
          body: JSON.stringify({
            eventType: 'KUNJUNGAN',
            method: 'Buka Menu',
            module: navLabel,
            summary: `Membuka menu ${navLabel}`,
            platform,
            ...(visitToken ? { visitToken } : {}),
          }),
        });
        if (res.ok) {
          const payload = (await res.json().catch(() => null)) as {
            entry?: AccessLogRecord;
          } | null;
          if (payload?.entry?.id) {
            window.dispatchEvent(
              new CustomEvent<AccessLogRecord>('sisma:access-log-created', {
                detail: payload.entry,
              })
            );
          }
        }
      } catch {
        // non-fatal navigation log failure
      }
    })();
  }, []);

  const handleSelectNav = (id: NavSection, tab?: NotificationTargetTab) => {
    setQuickSheetOpen(false);
    setQrisSheetOpen(false);
    isExitingAppRef.current = false;

    if (id === NavSection.QOSIDAH) {
      setQosidahComingSoonOpen(true);
      return;
    }

    setRequestedNotificationsTab(id === NavSection.PEMBERITAHUAN ? (tab ?? null) : null);

    if (id === activeSectionRef.current) {
      window.__sismaModuleBackPress?.();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    trackMenuNavigationAccess(id);

    if (id === NavSection.BERANDA) {
      historyStackRef.current = [NavSection.BERANDA];
      setNavDirection('back');
      setActiveSection(NavSection.BERANDA);
      pushUserGestureHistory(NavSection.BERANDA, true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (historyStackRef.current[historyStackRef.current.length - 1] !== id) {
      historyStackRef.current.push(id);
    }
    pushUserGestureHistory(id, true);
    setNavDirection('forward');
    setActiveSection(id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleApprovePasswordReset = async (
    request: { id: string; memberEmail: string },
    reviewerName: string
  ) => {
    if (request.memberEmail) {
      let serverOk = false;
      try {
        const res = await fetch('/api/auth/admin/reset-password', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...(adminSessionToken ? { Authorization: `Bearer ${adminSessionToken}` } : {}),
          },
          body: JSON.stringify({ email: request.memberEmail }),
        });
        serverOk = res.ok;
      } catch {
        serverOk = false;
      }
      const firestoreOk = firebaseIsAdmin
        ? await deleteRegisteredAccountFromFirestore(request.memberEmail)
        : false;
      if (!serverOk && !firestoreOk) {
        return;
      }
    }
    if (request.memberEmail) {
      removeRegisteredAccountLocal(request.memberEmail);
    }
    approvePasswordReset(request.id, reviewerName);
  };

  const handleRegisterMember = (data: {
    name: string;
    email: string;
    phone: string;
    memberId?: string;
    position?: string;
    division?: string;
    token?: string;
    createdMember?: MemberRecord;
    updatedMember?: MemberRecord;
  }) => {
    const normalize = (value: string) =>
      value.trim().replace(/\s+/g, ' ').toLowerCase();
    const normEmail = data.email.trim().toLowerCase();
    const existingMember =
      (data.memberId
        ? state.members.find((m) => m.id === data.memberId)
        : undefined) ??
      state.members.find(
        (m) =>
          m.email.trim().toLowerCase() === normEmail ||
          normalize(m.name) === normalize(data.name)
      );

    if (data.createdMember) {
      upsertMemberLocal(data.createdMember);
    } else if (data.updatedMember) {
      upsertMemberLocal(data.updatedMember);
    } else if (existingMember) {
      // Server /api/auth/register sudah memperbarui data anggota; perbarui preview lokal tanpa memicu push tanpa izin
      const shouldUpdateEmail = existingMember.email.trim().toLowerCase() !== normEmail;
      const shouldUpdatePhone = Boolean(data.phone && (!existingMember.phone || existingMember.phone === '-'));
      if (shouldUpdateEmail || shouldUpdatePhone) {
        upsertMemberLocal({
          ...existingMember,
          ...(shouldUpdateEmail ? { email: data.email.trim().toLowerCase() } : {}),
          ...(shouldUpdatePhone ? { phone: data.phone } : {}),
        });
      }
    } else {
      const today = toLocalIsoDate();
      const year = today.slice(0, 4);
      const nextNum = String(state.members.length + 1).padStart(3, '0');
      upsertMemberLocal({
        id: data.memberId || `AGT-${Date.now().toString(36).toUpperCase()}`,
        nia: `HF.${year}.${nextNum}`,
        name: data.name,
        division: data.division || INITIAL_SISMA_STATE.members[0]?.division || 'Pengurus Inti',
        position: data.position || 'Anggota Majlis',
        phone: data.phone || '-',
        email: data.email.trim().toLowerCase(),
        joinedAt: today,
        status: 'Aktif',
      });
    }

    completePasswordResetForMember(
      data.email.trim(),
      existingMember ? existingMember.name : data.name
    );

    saveSessionKind('member');
    const registeredName = existingMember ? existingMember.name : data.name;
    const registeredEmail = data.email.trim();
    const resolvedPosition =
      existingMember?.position || data.position || 'Anggota Majlis';
    if (registeredEmail.includes('@')) {
      const lowerRegEmail = registeredEmail.toLowerCase();
      applyRegisteredAccounts([
        {
          id: lowerRegEmail,
          emailHash: lowerRegEmail,
          email: lowerRegEmail,
          memberName: registeredName,
          ...(existingMember?.id || data.createdMember?.id || data.updatedMember?.id
            ? {
                memberId:
                  existingMember?.id ||
                  data.createdMember?.id ||
                  data.updatedMember?.id,
              }
            : {}),
          ...(data.phone ? { phone: data.phone } : {}),
          position: resolvedPosition,
          ...(existingMember?.division || data.division
            ? { division: existingMember?.division || data.division }
            : {}),
          registeredBy: 'self_register',
        },
      ]);
    }
    const savedAvatar = getSavedUserAvatar(registeredEmail);
    const resolvedAvatar =
      savedAvatar !== null
        ? isDefaultBundledAvatarUrl(savedAvatar)
          ? INITIAL_SISMA_STATE.profile.avatarUrl
          : savedAvatar
        : '';
    updateProfile(
      {
        ...state.profile,
        name: registeredName,
        email: registeredEmail,
        role: resolvedPosition,
        avatarUrl: resolvedAvatar,
      },
      { skipRemoteSync: true }
    );
    if (data.token) {
      setAdminSessionToken(data.token);
      if (getDirectGasWebAppUrl()) {
        try {
          sessionStorage.setItem(SESSION_TOKEN_STORAGE_KEY, data.token);
        } catch {
          // ignore storage errors
        }
      }
    }
    const registeredIsManager = isManagerRole(resolvedPosition);
    try {
      localStorage.setItem('sisma_device_registered_v1', 'true');
      localStorage.setItem(LAST_LOGIN_METHOD_KEY, 'password');
      localStorage.setItem(LAST_REGISTERED_USERNAME_KEY, registeredName);
      if (registeredEmail.includes('@')) {
        localStorage.setItem(LAST_REGISTERED_EMAIL_KEY, registeredEmail.toLowerCase());
      }
      localStorage.setItem(
        LAST_MEMBER_IDENTITY_KEY,
        JSON.stringify({
          name: registeredName,
          email: registeredEmail,
          isManager: registeredIsManager,
        })
      );
      localStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    void syncNativeSessionState({
      isManager: registeredIsManager,
      userEmail: registeredEmail,
      userName: registeredName,
    });
    void ensurePushSubscribedOnUserAction(registeredName, registeredEmail, registeredName);
    void initNativeNotifications(registeredName, registeredEmail, registeredName);
  };

  const liveBannerElement = liveBanner ? (
    <div
      role="status"
      aria-live="polite"
      className="no-print fixed top-3 left-1/2 -translate-x-1/2 z-[95] w-[calc(100%-1.5rem)] max-w-md bg-slate-700/95 backdrop-blur-md text-white rounded-2xl shadow-xl border border-white/25 px-4 py-3 flex items-start gap-3"
    >
      <img
        src="/pwa-192x192.png"
        alt="Ikon SISMA"
        className="w-9 h-9 rounded-xl object-cover shadow-xs shrink-0 mt-0.5"
      />
      {liveBanner.targetSection && isAuthenticated ? (
        <button
          type="button"
          onClick={() => {
            const targetSec = liveBanner.targetSection!;
            const targetTab = liveBanner.targetTab;
            dismissLiveBanner();
            handleSelectNav(targetSec, targetTab);
          }}
          className="flex-1 min-w-0 text-left cursor-pointer"
        >
          <p className="text-xs font-bold leading-snug text-white">{liveBanner.title}</p>
          <p className="text-[11px] text-white/90 mt-0.5 leading-relaxed">{liveBanner.body}</p>
        </button>
      ) : (
        <div className="flex-1 min-w-0">
          <p className="text-xs font-bold leading-snug text-white">{liveBanner.title}</p>
          <p className="text-[11px] text-white/90 mt-0.5 leading-relaxed">{liveBanner.body}</p>
        </div>
      )}
      <button
        type="button"
        onClick={dismissLiveBanner}
        aria-label="Tutup notifikasi"
        className="p-1 text-white/80 hover:text-white hover:bg-white/15 rounded-full shrink-0 cursor-pointer"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  ) : null;

  const activeDeviceIdentity = getDeviceNotificationIdentity();

  const savedAdminEmailNorm = getSavedAdminOrgMeta()?.adminEmail?.trim().toLowerCase() || '';
  const profileEmailNorm = state.profile.email.trim().toLowerCase();
  const savedSessionKind = getSavedSessionKind();
  const firebaseEmailNorm = firebaseUser?.email?.trim().toLowerCase() || '';
  const isAdminAccountSession =
    (firebaseIsAdmin &&
      (savedSessionKind !== 'member' ||
        (Boolean(firebaseEmailNorm) && firebaseEmailNorm === profileEmailNorm))) ||
    savedSessionKind === 'admin' ||
    (savedSessionKind !== 'member' &&
      (isTrueAdminEmail(profileEmailNorm, state.members, savedAdminEmailNorm) ||
        Boolean(adminSessionToken)));

  const matchedCurrentMember =
    state.members.find(
      (m) => Boolean(profileEmailNorm) && m.email.trim().toLowerCase() === profileEmailNorm
    ) ??
    state.members.find(
      (m) => m.name.trim().toLowerCase() === state.profile.name.trim().toLowerCase()
    ) ??
    null;

  const baseRole = (() => {
    if (
      profileEmailNorm === 'admin@gmail.com' ||
      profileEmailNorm === 'admin@hijratulfata.org'
    ) {
      return 'Administrator';
    }
    if (isAdminAccountSession) {
      return state.profile.role || 'Admin Majlis';
    }
    if (matchedCurrentMember) return matchedCurrentMember.position;
    if (state.profile.role && state.profile.role.trim()) return state.profile.role.trim();
    return 'Anggota';
  })();

  const isAdministratorAccount =
    isAdminAccountSession ||
    /(?:^|[\s_-])admin(?:istrator)?(?:$|[\s_0-9-])/.test(baseRole.toLowerCase());

  const ADMIN_PREVIEW_ROLE_LABELS: Record<AdminPreviewRoleId, string> = {
    administrator: baseRole,
    kepala_majlis: 'Kepala Majlis',
    bendahara_utama: 'Bendahara Utama',
    bendahara_kegiatan: 'Bendahara Kegiatan',
    sekretaris: 'Sekretaris',
    anggota: 'Anggota',
  };

  const isRolePreviewActive =
    isAdministratorAccount && adminPreviewRole !== 'administrator';
  const isEffectiveAdmin = isAdministratorAccount && !isRolePreviewActive;
  const effectiveRole = isRolePreviewActive
    ? ADMIN_PREVIEW_ROLE_LABELS[adminPreviewRole]
    : baseRole;

  const isManager = isEffectiveAdmin || isManagerRole(effectiveRole);
  const matchedMemberOwnerUid =
    (matchedCurrentMember as (typeof matchedCurrentMember & { ownerUid?: string }) | null)
      ?.ownerUid || '';
  const matchedRegisteredGoogleUid = (() => {
    const emailKey = state.profile.email.trim().toLowerCase();
    const memberIdKey = matchedCurrentMember?.id?.trim() || '';
    const match = registeredAccounts.find(
      (acc) =>
        (memberIdKey && acc.memberId?.trim() === memberIdKey) ||
        (emailKey && acc.email.trim().toLowerCase() === emailKey)
    );
    const raw = (match?.googleUid || '').trim();
    return raw && !/^USR-/i.test(raw) ? raw : '';
  })();
  const activeFirebaseUid = (
    firebaseUser?.uid ||
    matchedMemberOwnerUid ||
    matchedRegisteredGoogleUid
  ).trim();
  const [copiedSidebarUid, setCopiedSidebarUid] = useState(false);

  const handleCopySidebarUid = () => {
    if (!activeFirebaseUid) return;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard
        .writeText(activeFirebaseUid)
        .then(() => {
          setCopiedSidebarUid(true);
          window.setTimeout(() => setCopiedSidebarUid(false), 1800);
        })
        .catch(() => {});
    }
  };

  const pendingQrisCount = (state.paymentSubmissions || []).filter(
    (p) => p.status === 'Menunggu'
  ).length;
  const openTicketCount = (state.supportTickets || []).filter(
    (t) => t.status !== 'Selesai' && t.id !== 'ADU-101' && t.id !== 'ADU-102'
  ).length;
  const totalNotificationCount = pendingQrisCount + openTicketCount;

  const desktopBellInbox = useBellNotificationInbox({
    profile: state.profile,
    currentMember: matchedCurrentMember,
    paymentSubmissions: state.paymentSubmissions || [],
    supportTickets: state.supportTickets || [],
    passwordResetRequests: state.passwordResetRequests || [],
    canEdit: isManager,
    notificationBadgeCount: totalNotificationCount,
  });

  useEffect(() => {
    if (!isAuthenticated || !isManager) return;
    let cancelled = false;
    const loadServerRegisteredAccounts = async () => {
      try {
        const res = await fetch('/api/auth/admin/registered-accounts', {
          cache: 'no-store',
          credentials: 'include',
          headers: adminSessionToken
            ? { Authorization: `Bearer ${adminSessionToken}` }
            : {},
        });
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as {
          ok?: boolean;
          accounts?: Array<{
            email?: string;
            memberName?: string;
            memberId?: string;
            phone?: string;
            position?: string;
            division?: string;
            googleUid?: string;
          }>;
        };
        if (cancelled || !json?.ok || !Array.isArray(json.accounts)) return;
        const mapped: RegisteredAccountRecord[] = json.accounts
          .filter((a) => typeof a?.email === 'string' && a.email.includes('@'))
          .map((a) => {
            const cleanEmail = a.email!.trim().toLowerCase();
            return {
              id: cleanEmail,
              emailHash: cleanEmail,
              email: cleanEmail,
              memberName: typeof a.memberName === 'string' ? a.memberName.trim() : '',
              ...(typeof a.memberId === 'string' && a.memberId.trim()
                ? { memberId: a.memberId.trim() }
                : {}),
              ...(typeof a.phone === 'string' && a.phone.trim() && a.phone.trim() !== '-'
                ? { phone: a.phone.trim() }
                : {}),
              ...(typeof a.position === 'string' && a.position.trim()
                ? { position: a.position.trim() }
                : {}),
              ...(typeof a.division === 'string' && a.division.trim()
                ? { division: a.division.trim() }
                : {}),
              ...(typeof a.googleUid === 'string' && a.googleUid.trim()
                ? { googleUid: a.googleUid.trim() }
                : {}),
              registeredBy: 'self_register' as const,
            };
          });
        if (mapped.length > 0) {
          applyRegisteredAccounts(mapped);
        }
      } catch {
        // ignore transient network errors
      }
    };
    let lastFetchedAt = Date.now();
    void loadServerRegisteredAccounts();
    const onReturn = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastFetchedAt < 15_000) return;
      lastFetchedAt = now;
      void loadServerRegisteredAccounts();
    };
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [isAuthenticated, isManager, activeSection, adminSessionToken, applyRegisteredAccounts]);

  const handleChangeAccountEmail = useCallback(
    async (payload: {
      newEmail: string;
      newPhone?: string;
      name?: string;
    }): Promise<{
      ok: boolean;
      error?: string;
      email?: string;
      phone?: string;
      unchanged?: boolean;
      phoneChanged?: boolean;
    }> => {
      const cleanNewEmail = payload.newEmail.trim().toLowerCase();
      const cleanNewPhone = (payload.newPhone || '').trim();
      const oldEmail = state.profile.email.trim().toLowerCase();
      if (!cleanNewEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanNewEmail)) {
        return { ok: false, error: 'Masukkan alamat email yang valid.' };
      }

      const collectBackupCredentialTokens = (): string[] => {
        try {
          const raw = localStorage.getItem('sisma_cred_tokens_v1');
          if (!raw) return [];
          const parsed = JSON.parse(raw) as Record<string, { token?: unknown }>;
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
          return Object.values(parsed)
            .map((item) => (typeof item?.token === 'string' ? item.token.trim() : ''))
            .filter(Boolean)
            .slice(0, 6);
        } catch {
          return [];
        }
      };

      let bearer = adminSessionTokenRef.current || '';
      if (!bearer && firebaseUserRef.current) {
        bearer = await firebaseUserRef.current.getIdToken().catch(() => '');
      }
      const visitToken = readClientVisitToken();
      const credentialTokens = collectBackupCredentialTokens();

      try {
        const res = await fetch('/api/auth/change-email', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
            ...(visitToken ? { 'X-Sisma-Visit-Token': visitToken } : {}),
          },
          body: JSON.stringify({
            newEmail: cleanNewEmail,
            ...(cleanNewPhone ? { newPhone: cleanNewPhone } : {}),
            currentEmail: oldEmail,
            ...(payload.name?.trim() ? { memberName: payload.name.trim() } : {}),
            ...(visitToken ? { visitToken } : {}),
            ...(credentialTokens.length > 0 ? { credentialTokens } : {}),
          }),
        });

        const contentType = res.headers.get('content-type') || '';
        const json = contentType.includes('application/json')
          ? ((await res.json()) as {
              ok?: boolean;
              unchanged?: boolean;
              phoneChanged?: boolean;
              isAdmin?: boolean;
              email?: string;
              oldEmail?: string;
              memberId?: string;
              memberName?: string;
              position?: string;
              division?: string;
              phone?: string;
              firestoreRegisteredOk?: boolean;
              version?: number;
              token?: string;
              visitToken?: string;
              credentialToken?: string;
              error?: string;
            })
          : null;

        if (!res.ok || !json?.ok || !json.email) {
          return {
            ok: false,
            error: json?.error || 'Gagal menyimpan perubahan email ke server database.',
          };
        }

        const resolvedNewEmail = json.email.trim().toLowerCase();
        const resolvedOldEmail = (json.oldEmail || oldEmail).trim().toLowerCase();
        const resolvedName = json.memberName?.trim() || payload.name?.trim() || state.profile.name;

        if (typeof json.token === 'string' && json.token) {
          adminSessionTokenRef.current = json.token;
          lastFreshLoginAtRef.current = Date.now();
          freshLoginHadTokenRef.current = true;
          setAdminSessionToken(json.token);
        }
        if (typeof json.visitToken === 'string' && json.visitToken) {
          saveClientVisitToken(json.visitToken);
        }

        try {
          if (typeof json.credentialToken === 'string' && json.credentialToken) {
            const rawMap = localStorage.getItem('sisma_cred_tokens_v1');
            const parsedMap = rawMap
              ? (JSON.parse(rawMap) as Record<
                  string,
                  { email: string; name?: string; token: string; updatedAt: number }
                >)
              : {};
            const nextMap = parsedMap && typeof parsedMap === 'object' ? { ...parsedMap } : {};
            if (resolvedOldEmail && resolvedOldEmail !== resolvedNewEmail) {
              delete nextMap[resolvedOldEmail];
            }
            nextMap[resolvedNewEmail] = {
              email: resolvedNewEmail,
              ...(resolvedName ? { name: resolvedName } : {}),
              token: json.credentialToken,
              updatedAt: Date.now(),
            };
            localStorage.setItem('sisma_cred_tokens_v1', JSON.stringify(nextMap));
          }

          const rawBio = localStorage.getItem('sisma_webauthn_device_v1');
          if (rawBio) {
            const bio = JSON.parse(rawBio) as { email?: string; displayName?: string };
            if (
              bio &&
              typeof bio.email === 'string' &&
              (bio.email.trim().toLowerCase() === resolvedOldEmail ||
                bio.email.trim().toLowerCase() === oldEmail)
            ) {
              localStorage.setItem(
                'sisma_webauthn_device_v1',
                JSON.stringify({
                  ...bio,
                  email: resolvedNewEmail,
                  ...(resolvedName ? { displayName: resolvedName } : {}),
                })
              );
            }
          }

          localStorage.setItem(LAST_REGISTERED_EMAIL_KEY, resolvedNewEmail);
          if (resolvedName) {
            localStorage.setItem(LAST_REGISTERED_USERNAME_KEY, resolvedName);
          }

          if (!json.isAdmin) {
            const resolvedPos = json.position || state.profile.role;
            localStorage.setItem(
              LAST_MEMBER_IDENTITY_KEY,
              JSON.stringify({
                name: resolvedName,
                email: resolvedNewEmail,
                isManager: isManagerRole(resolvedPos),
              })
            );
          }
        } catch {
          // ignore localStorage errors
        }

        applyProfileEmailChange({
          oldEmail: resolvedOldEmail || oldEmail,
          newEmail: resolvedNewEmail,
          memberId: json.memberId,
          memberName: resolvedName,
          position: json.position,
          division: json.division,
          phone: json.phone,
          phoneChanged: Boolean(json.phoneChanged),
          isAdmin: Boolean(json.isAdmin),
          serverVersion: json.version,
        });

        if (!json.isAdmin && !json.firestoreRegisteredOk) {
          void recordRegisteredAccountInFirestore({
            email: resolvedNewEmail,
            memberName: resolvedName,
            ...(json.memberId ? { memberId: json.memberId } : {}),
            ...(json.phone && json.phone !== '-' ? { phone: json.phone } : {}),
            ...(json.position ? { position: json.position } : {}),
            ...(json.division ? { division: json.division } : {}),
            registeredBy: 'self_register',
          });
        }
        if (
          !json.isAdmin &&
          firebaseIsAdmin &&
          resolvedOldEmail &&
          resolvedOldEmail !== resolvedNewEmail
        ) {
          void deleteRegisteredAccountFromFirestore(resolvedOldEmail);
        }

        const isMgr = Boolean(json.isAdmin) || isManagerRole(json.position || state.profile.role);
        void saveBackgroundNotificationIdentity({
          email: resolvedNewEmail,
          name: resolvedName,
          isManager: isMgr,
        });
        void syncGrantedPushSubscription(resolvedName, resolvedNewEmail, resolvedName);
        void syncNativeSessionState({
          isManager: isMgr,
          userEmail: resolvedNewEmail,
          userName: resolvedName,
        });

        return {
          ok: true,
          email: resolvedNewEmail,
          phone: json.phone,
          unchanged: Boolean(json.unchanged),
          phoneChanged: Boolean(json.phoneChanged),
        };
      } catch {
        return {
          ok: false,
          error: 'Tidak dapat terhubung ke server database. Periksa koneksi internet Anda.',
        };
      }
    },
    [state.profile.email, state.profile.name, state.profile.role, applyProfileEmailChange, firebaseIsAdmin]
  );

  // Catat kunjungan aplikasi aktif untuk anggota & pengurus (throttled per 15 menit)
  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    const VISIT_PING_KEY = 'sisma_last_visit_ping_v1';
    const VISIT_PING_COOLDOWN_MS = 60 * 1000;
    const FRESH_LOGIN_SKIP_MS = 10 * 1000;

    const collectBackupCredentialTokens = (): string[] => {
      try {
        const raw = localStorage.getItem('sisma_cred_tokens_v1');
        if (!raw) return [];
        const parsed = JSON.parse(raw) as Record<string, { token?: unknown }>;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
        return Object.values(parsed)
          .map((item) => (typeof item?.token === 'string' ? item.token.trim() : ''))
          .filter(Boolean)
          .slice(0, 4);
      } catch {
        return [];
      }
    };

    const pingVisit = async () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (lastFreshLoginAtRef.current > 0 && now - lastFreshLoginAtRef.current < FRESH_LOGIN_SKIP_MS) {
        return;
      }
      try {
        const lastRaw = sessionStorage.getItem(VISIT_PING_KEY);
        const lastTs = lastRaw ? Number(lastRaw) : 0;
        if (Number.isFinite(lastTs) && lastTs > 0 && now - lastTs < VISIT_PING_COOLDOWN_MS) {
          return;
        }
      } catch {
        // ignore storage errors
      }

      const visitToken = readClientVisitToken();
      const credentialTokens = collectBackupCredentialTokens();
      let bearer = adminSessionToken || '';
      if (!bearer && firebaseUserRef.current) {
        bearer = await firebaseUserRef.current.getIdToken().catch(() => '');
      }
      if (cancelled) return;

      try {
        const res = await fetch('/api/access-logs/visit', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
            ...(visitToken ? { 'X-Sisma-Visit-Token': visitToken } : {}),
          },
          body: JSON.stringify({
            platform: getClientPlatformHint(),
            ...(visitToken ? { visitToken } : {}),
            ...(credentialTokens.length > 0 ? { credentialTokens } : {}),
          }),
        });
        if (res.ok) {
          const payload = (await res.json().catch(() => null)) as {
            entry?: AccessLogRecord;
          } | null;
          if (payload?.entry?.id) {
            window.dispatchEvent(
              new CustomEvent<AccessLogRecord>('sisma:access-log-created', {
                detail: payload.entry,
              })
            );
          }
          try {
            sessionStorage.setItem(VISIT_PING_KEY, String(Date.now()));
          } catch {
            // ignore storage errors
          }
        }
      } catch {
        // non-fatal network failure
      }
    };

    void pingVisit();
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void pingVisit();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isAuthenticated, adminSessionToken]);

  useEffect(() => {
    if (!isAuthenticated || activeSection === NavSection.BERANDA) return;
    applyNativeStatusBarColor('#1277c9');
  }, [isAuthenticated, activeSection]);

  useEffect(() => {
    if (!isAuthenticated || !isAdministratorAccount) {
      setAdminPreviewRole('administrator');
    }
  }, [isAuthenticated, isAdministratorAccount]);

  const mobileGoogleBridgeParams = (() => {
    if (typeof window === 'undefined') return null;
    try {
      const params = new URLSearchParams(window.location.search);
      const sid = params.get('sisma_mobile_auth')?.trim() || '';
      if (!/^[a-zA-Z0-9_-]{16,80}$/.test(sid)) return null;
      const rawMode = params.get('mode')?.trim().toLowerCase();
      return {
        sessionId: sid,
        mode: (rawMode === 'pwa' ? 'pwa' : 'apk') as 'apk' | 'pwa',
      };
    } catch {
      return null;
    }
  })();

  const [ktaScanPayload, setKtaScanPayload] = useState<KtaScanPayload | null>(() =>
    getKtaVerifyFromUrl()
  );

  const dismissKtaScanView = () => {
    setKtaScanPayload(null);
    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('kta');
        window.history.replaceState({}, document.title, url.toString());
      } catch {
        // ignore URL cleanup error
      }
    }
  };

  if (ktaScanPayload) {
    return (
      <KtaVerifyView
        payload={ktaScanPayload}
        members={state.members}
        onClose={dismissKtaScanView}
        closeLabel={isAuthenticated ? 'Kembali ke Aplikasi SISMA' : 'Masuk ke SISMA'}
      />
    );
  }

  if (mobileGoogleBridgeParams) {
    return (
      <MobileGoogleChromeBridgeView
        sessionId={mobileGoogleBridgeParams.sessionId}
        mode={mobileGoogleBridgeParams.mode}
      />
    );
  }

  if (!isAuthenticated) {
    const isNowLaptop = typeof window !== 'undefined' && window.innerWidth >= 1024;
    const launchTargetTime = Date.UTC(2026, 11, 19, 12, 0, 0); // Dec 19, 2026 19:00 WIB
    const showCountdownModal = !isNowLaptop && Date.now() < launchTargetTime;

    return (
      <>
        {showMobileSplash && (
          <MobileSplashScreen
            durationMs={2000}
            onComplete={() => setShowMobileSplash(false)}
          />
        )}
        {!showMobileSplash && (
          <FirstInstallNotificationPrompt
            userLabel={activeDeviceIdentity.name || state.profile.name || 'Pengguna Baru'}
            userEmail={activeDeviceIdentity.hasKnownIdentity ? activeDeviceIdentity.email : undefined}
            userName={activeDeviceIdentity.hasKnownIdentity ? activeDeviceIdentity.name : undefined}
          />
        )}
        {liveBannerElement}
        <div className="animate-sisma-page-enter">
          <LoginView
            profile={state.profile}
            activities={state.activities}
            members={state.members}
            qosidahItems={state.qosidahItems || []}
            passwordResetRequests={state.passwordResetRequests || []}
            onRequestPasswordReset={submitPasswordResetRequest}
            onLoginSuccess={handleLogin}
            onRegisterMember={handleRegisterMember}
            onFirebaseGoogleLogin={handleFirebaseGoogleLogin}
            externalLoginError={mobileGoogleError || undefined}
            onDismissExternalLoginError={() => setMobileGoogleError('')}
            sessionExpiredMessage={
              sessionExpiredNotice
                ? 'Sesi login Anda telah habis. Silakan login ulang untuk mengakses kembali aplikasi.'
                : undefined
            }
            onDismissSessionExpired={() => setSessionExpiredNotice(false)}
          />
        </div>
        {showCountdownModal && (
          <SismaLaunchCountdownModal />
        )}
        {exitToastVisible && (
          <div className="no-print fixed bottom-20 left-1/2 -translate-x-1/2 z-[100] px-4 py-2 rounded-full bg-slate-900/90 text-white text-xs font-medium shadow-xl backdrop-blur-sm pointer-events-none flex items-center gap-2 border border-white/10">
            <span>Tekan sekali lagi untuk keluar aplikasi</span>
          </div>
        )}
        <OfflineIndicator allowDismiss />
      </>
    );
  }

  const eKinerjaScope = resolveEKinerjaAllowedRoles({
    isAdmin: isEffectiveAdmin,
    previewRole: isRolePreviewActive ? adminPreviewRole : null,
    profile: state.profile,
    members: state.members,
  });
  const canEditArisan = isEffectiveAdmin || isArisanEditorRole(effectiveRole);
  const canEditSekretaris = isEffectiveAdmin || isSekretarisEditorRole(effectiveRole);
  const canEditBendaharaUtama =
    isEffectiveAdmin || isBendaharaUtamaEditorRole(effectiveRole);
  const canEditBendaharaKegiatan =
    isEffectiveAdmin || isBendaharaKegiatanEditorRole(effectiveRole);
  const visibleNavItems = NAV_ITEMS.filter(
    (item) =>
      (item.id !== NavSection.KINERJA_PENGURUS || eKinerjaScope.canAccess) &&
      (!item.adminOnly || isEffectiveAdmin) &&
      (!item.managerOnly || isManager) &&
      (!isRolePreviewActive || isNavAllowedForAdminPreviewRole(item, adminPreviewRole))
  );

  const handleSelectAdminRole = (
    roleId: AdminPreviewRoleId,
    targetSection: NavSection
  ) => {
    setAdminPreviewRole(roleId);
    setSubPageTitle(null);
    handleSelectNav(targetSection);
  };

  const renderModuleContent = (isMobileView: boolean) => {
    const canEdit = isManager;
    const canBroadcast = isBroadcastRole(effectiveRole);

    switch (activeSection) {
      case NavSection.BERANDA:
        return isMobileView ? (
          <MobileHomeView
            profile={state.profile}
            activities={state.activities}
            members={state.members}
            arisan={state.arisan}
            bendaharaUtamaRecords={state.bendaharaUtamaRecords || []}
            paymentSubmissions={state.paymentSubmissions || []}
            supportTickets={state.supportTickets || []}
            passwordResetRequests={state.passwordResetRequests || []}
            canEdit={canEdit}
            isAdmin={isEffectiveAdmin}
            canViewEKinerja={eKinerjaScope.canAccess}
            notificationBadgeCount={totalNotificationCount}
            onNavigate={handleSelectNav}
            onLogout={handleLogout}
          />
        ) : (
          <DashboardView
            activities={state.activities}
            members={state.members}
            arisan={state.arisan}
            bendaharaUtamaRecords={state.bendaharaUtamaRecords || []}
            paymentSubmissions={state.paymentSubmissions || []}
            canEdit={canEdit}
            onNavigate={handleSelectNav}
            onUpdateActivity={updateActivity}
          />
        );
      case NavSection.SK_PENGURUS:
        return (
          <SkPengurusView
            sk={skPengurus}
            skDocuments={skDocuments}
            beritaAcaraList={beritaAcaraItems}
            loading={skPengurusLoading}
            isAdmin={isEffectiveAdmin}
            adminSessionToken={adminSessionToken}
            uploaderName={state.profile.name}
            onNavigateToUpload={(category) => {
              setInitialSkUploadCategory(category || 'sk_kepengurusan');
              handleSelectNav(NavSection.PENGATURAN);
            }}
            onBeritaAcaraAdded={handleBeritaAcaraAdded}
            onBeritaAcaraDeleted={handleBeritaAcaraDeleted}
            onSubPageTitleChange={setSubPageTitle}
          />
        );
      case NavSection.QOSIDAH:
        return (
          <QosidahView
            canUpload={isManager}
            uploaderName={state.profile.name}
            firebaseUser={firebaseUser}
            firebaseIsAdmin={firebaseIsAdmin}
            adminSessionToken={adminSessionToken}
            sharedQosidahItems={state.qosidahItems || []}
            onUpsertSharedQosidah={upsertQosidahItem}
            onDeleteSharedQosidah={deleteQosidahItem}
          />
        );
      case NavSection.KEGIATAN:
        return (
          <ActivitiesView
            activities={state.activities}
            members={state.members}
            canEdit={canEdit}
            onAdd={addActivity}
            onUpdate={updateActivity}
            onDelete={deleteActivity}
          />
        );
      case NavSection.DIVISI_ASET:
        return (
          <AssetsView
            assets={state.assets}
            members={state.members}
            canEdit={canEdit}
            onSubPageTitleChange={setSubPageTitle}
            onAdd={addAsset}
            onUpdate={updateAsset}
            onDelete={deleteAsset}
          />
        );
      case NavSection.ANGGOTA:
        return (
          <MembersView
            members={state.members}
            registeredAccounts={registeredAccounts}
            canEdit={canEdit}
            adminSessionToken={adminSessionToken}
            currentUserEmail={state.profile.email}
            currentUserName={state.profile.name}
            organizationName={state.profile.organizationName}
            period={state.profile.period}
            paymentSubmissions={state.paymentSubmissions || []}
            reviewerName={state.profile.name}
            onAdd={addMember}
            onAddBatch={addMembersBatch}
            onUpdate={updateMember}
            onDelete={deleteMember}
            onDeduplicate={deduplicateMembers}
            onApprovePayment={approveQrisPayment}
            onRejectPayment={rejectQrisPayment}
            onDeletePayment={deleteQrisPayment}
          />
        );
      case NavSection.KTA_DIGITAL:
        return (
          <KtaDigitalView
            profile={state.profile}
            members={state.members}
            canEdit={canEdit}
          />
        );
      case NavSection.KEUANGAN:
        return (
          <KeuanganView
            arisan={state.arisan}
            members={state.members}
            activities={state.activities}
            bendaharaUtamaRecords={state.bendaharaUtamaRecords || []}
            paymentSubmissions={state.paymentSubmissions || []}
            currentUserEmail={state.profile.email}
            currentUserName={state.profile.name}
            canEdit={canEdit}
            onNavigate={handleSelectNav}
            onOpenQris={() => setQrisSheetOpen(true)}
            onAddTransaction={addArisanExpense}
            onDeleteTransaction={canEdit ? deleteArisanExpense : undefined}
            onDeleteBendaharaUtamaRecord={
              canEditBendaharaUtama ? deleteBendaharaUtamaRecord : undefined
            }
            onDeletePaymentSubmission={canEdit ? deleteQrisPayment : undefined}
          />
        );
      case NavSection.ARISAN:
        return (
          <ArisanView
            arisan={state.arisan}
            members={state.members}
            paymentSubmissions={state.paymentSubmissions || []}
            canEdit={canEditArisan}
            isManager={isManager}
            senderName={state.profile.name}
            senderEmail={state.profile.email}
            adminSessionToken={adminSessionToken}
            onBack={handleGoBack}
            onAddParticipant={(item) => {
              if (!canEditArisan) return;
              addArisanParticipant(item);
            }}
            onTogglePaid={(id, method, date) => {
              if (!canEditArisan) return;
              toggleArisanPaid(id, method, date);
            }}
            onToggleMonthlyCheck={(id, monthKey, slotIndex, date, isActiveMonth) => {
              if (!canEditArisan) return;
              toggleArisanMonthlyCheck(id, monthKey, slotIndex, date, isActiveMonth);
            }}
            onDeleteParticipant={(id) => {
              if (!canEditArisan) return;
              deleteArisanParticipant(id);
            }}
            onAddExpense={(item) => {
              if (!canEditArisan) return;
              addArisanExpense(item);
            }}
            onDeleteExpense={(id) => {
              if (!canEditArisan) return;
              deleteArisanExpense(id);
            }}
            onDeletePayment={
              canEditArisan || isManager
                ? (submissionId) => {
                    deleteQrisPayment(submissionId);
                  }
                : undefined
            }
            onUpdateConfig={(contributionAmount, periodLabel) => {
              if (!canEditArisan) return;
              updateArisanConfig(contributionAmount, periodLabel);
            }}
            onStartNextRound={(nextPeriodLabel) => {
              if (!canEditArisan) return;
              startNextArisanRound(nextPeriodLabel);
            }}
            onResetCycle={(newPeriodLabel) => {
              if (!canEditArisan) return;
              resetArisanCycle(newPeriodLabel);
            }}
          />
        );
      case NavSection.SEKRETARIS:
        if (!canEdit || (isRolePreviewActive && !canEditSekretaris)) {
          return isMobileView ? (
            <MobileHomeView
              profile={state.profile}
              activities={state.activities}
              members={state.members}
              arisan={state.arisan}
              bendaharaUtamaRecords={state.bendaharaUtamaRecords || []}
              paymentSubmissions={state.paymentSubmissions || []}
              supportTickets={state.supportTickets || []}
              passwordResetRequests={state.passwordResetRequests || []}
              canEdit={false}
              notificationBadgeCount={0}
              onNavigate={handleSelectNav}
              onLogout={handleLogout}
            />
          ) : (
            <DashboardView
              activities={state.activities}
              members={state.members}
              arisan={state.arisan}
              canEdit={false}
              onNavigate={handleSelectNav}
              onUpdateActivity={updateActivity}
            />
          );
        }
        return (
          <SekretarisView
            documents={state.sekretarisDocs || []}
            activities={state.activities}
            members={state.members}
            canEdit={canEditSekretaris}
            defaultPicName={state.profile.name}
            letterLogoDataUrl={state.profile.letterLogoDataUrl}
            kopSurat={state.profile.kopSurat}
            adminSessionToken={adminSessionToken}
            onSubPageTitleChange={setSubPageTitle}
            onAdd={(item) => {
              if (!canEditSekretaris) return;
              addSekretarisDoc(item);
            }}
            onUpdate={(updated) => {
              if (!canEditSekretaris) return;
              updateSekretarisDoc(updated);
            }}
            onDelete={(id) => {
              if (!canEditSekretaris) return;
              deleteSekretarisDoc(id);
            }}
          />
        );
      case NavSection.BENDAHARA_UTAMA:
        if (!canEdit || (isRolePreviewActive && !canEditBendaharaUtama)) {
          return isMobileView ? (
            <MobileHomeView
              profile={state.profile}
              activities={state.activities}
              members={state.members}
              arisan={state.arisan}
              bendaharaUtamaRecords={state.bendaharaUtamaRecords || []}
              paymentSubmissions={state.paymentSubmissions || []}
              supportTickets={state.supportTickets || []}
              passwordResetRequests={state.passwordResetRequests || []}
              canEdit={false}
              notificationBadgeCount={0}
              onNavigate={handleSelectNav}
              onLogout={handleLogout}
            />
          ) : (
            <DashboardView
              activities={state.activities}
              members={state.members}
              arisan={state.arisan}
              canEdit={false}
              onNavigate={handleSelectNav}
              onUpdateActivity={updateActivity}
            />
          );
        }
        return (
          <BendaharaUtamaView
            records={state.bendaharaUtamaRecords || []}
            members={state.members}
            canEdit={canEditBendaharaUtama}
            defaultPicName={state.profile.name}
            onSubPageTitleChange={setSubPageTitle}
            onAdd={(item) => {
              if (!canEditBendaharaUtama) return;
              addBendaharaUtamaRecord(item);
            }}
            onUpdate={(updated) => {
              if (!canEditBendaharaUtama) return;
              updateBendaharaUtamaRecord(updated);
            }}
            onDelete={(id) => {
              if (!canEditBendaharaUtama) return;
              deleteBendaharaUtamaRecord(id);
            }}
          />
        );
      case NavSection.BENDAHARA_KEGIATAN:
        if (!canEdit || (isRolePreviewActive && !canEditBendaharaKegiatan)) {
          return isMobileView ? (
            <MobileHomeView
              profile={state.profile}
              activities={state.activities}
              members={state.members}
              arisan={state.arisan}
              bendaharaUtamaRecords={state.bendaharaUtamaRecords || []}
              paymentSubmissions={state.paymentSubmissions || []}
              supportTickets={state.supportTickets || []}
              passwordResetRequests={state.passwordResetRequests || []}
              canEdit={false}
              notificationBadgeCount={0}
              onNavigate={handleSelectNav}
              onLogout={handleLogout}
            />
          ) : (
            <DashboardView
              activities={state.activities}
              members={state.members}
              arisan={state.arisan}
              canEdit={false}
              onNavigate={handleSelectNav}
              onUpdateActivity={updateActivity}
            />
          );
        }
        return (
          <BendaharaKegiatanView
            records={state.bendaharaKegiatanRecords || []}
            activities={state.activities}
            members={state.members}
            canEdit={canEditBendaharaKegiatan}
            defaultPicName={state.profile.name}
            adminSessionToken={adminSessionToken}
            onSubPageTitleChange={setSubPageTitle}
            onAdd={(item) => {
              if (!canEditBendaharaKegiatan) return;
              addBendaharaKegiatanRecord(item);
            }}
            onUpdate={(updated) => {
              if (!canEditBendaharaKegiatan) return;
              updateBendaharaKegiatanRecord(updated);
            }}
            onDelete={(id) => {
              if (!canEditBendaharaKegiatan) return;
              deleteBendaharaKegiatanRecord(id);
            }}
          />
        );
      case NavSection.PEMBERITAHUAN:
        if (!canEdit) {
          return isMobileView ? (
            <MobileHomeView
              profile={state.profile}
              activities={state.activities}
              members={state.members}
              arisan={state.arisan}
              bendaharaUtamaRecords={state.bendaharaUtamaRecords || []}
              paymentSubmissions={state.paymentSubmissions || []}
              supportTickets={state.supportTickets || []}
              passwordResetRequests={state.passwordResetRequests || []}
              canEdit={false}
              notificationBadgeCount={0}
              onNavigate={handleSelectNav}
              onLogout={handleLogout}
            />
          ) : (
            <DashboardView
              activities={state.activities}
              members={state.members}
              arisan={state.arisan}
              canEdit={false}
              onNavigate={handleSelectNav}
              onUpdateActivity={updateActivity}
            />
          );
        }
        return (
          <NotificationsCenterView
            reviewerName={state.profile.name}
            members={state.members}
            paymentSubmissions={state.paymentSubmissions || []}
            supportTickets={state.supportTickets || []}
            passwordResetRequests={state.passwordResetRequests || []}
            requestedTab={requestedNotificationsTab}
            onApprovePayment={approveQrisPayment}
            onRejectPayment={rejectQrisPayment}
            onDeletePayment={deleteQrisPayment}
            onUpdateTicket={updateSupportTicket}
            onDeleteTicket={deleteSupportTicket}
            onApprovePasswordReset={(req, reviewer) =>
              void handleApprovePasswordReset(req, reviewer)
            }
            onRejectPasswordReset={rejectPasswordReset}
            onDeletePasswordReset={deletePasswordReset}
          />
        );
      case NavSection.TAMU_HADIR:
        return (
          <VisitorsView
            visitors={state.visitors}
            members={state.members}
            canEdit={canEdit}
            onAdd={addVisitor}
            onUpdate={updateVisitor}
            onDelete={deleteVisitor}
          />
        );
      case NavSection.LAPORAN:
        return (
          <ReportsView
            profile={state.profile}
            activities={state.activities}
            members={state.members}
            assets={state.assets}
            visitors={state.visitors}
            bendaharaUtamaRecords={state.bendaharaUtamaRecords || []}
            bendaharaKegiatanRecords={state.bendaharaKegiatanRecords || []}
            arisan={state.arisan}
            canEdit={canEdit}
            onDeleteActivity={deleteActivity}
            onDeleteMember={deleteMember}
            onDeleteAsset={deleteAsset}
            onDeleteVisitor={deleteVisitor}
          />
        );
      case NavSection.PROFIL_MAJLIS:
        return (
          <MajlisProfileView
            profile={state.profile}
            membersCount={state.members.length}
          />
        );
      case NavSection.AUDIT_LOG:
        if (!canEdit || (isRolePreviewActive && adminPreviewRole !== 'kepala_majlis')) {
          return isMobileView ? (
            <MobileHomeView
              profile={state.profile}
              activities={state.activities}
              members={state.members}
              arisan={state.arisan}
              bendaharaUtamaRecords={state.bendaharaUtamaRecords || []}
              paymentSubmissions={state.paymentSubmissions || []}
              supportTickets={state.supportTickets || []}
              passwordResetRequests={state.passwordResetRequests || []}
              canEdit={false}
              notificationBadgeCount={0}
              onNavigate={handleSelectNav}
              onLogout={handleLogout}
            />
          ) : (
            <DashboardView
              activities={state.activities}
              members={state.members}
              arisan={state.arisan}
              canEdit={false}
              onNavigate={handleSelectNav}
              onUpdateActivity={updateActivity}
            />
          );
        }
        return <AuditLogView logs={state.auditLogs || []} />;
      case NavSection.ACCESS_LOG:
        if (!canEdit || (isRolePreviewActive && adminPreviewRole !== 'kepala_majlis')) {
          return isMobileView ? (
            <MobileHomeView
              profile={state.profile}
              activities={state.activities}
              members={state.members}
              arisan={state.arisan}
              bendaharaUtamaRecords={state.bendaharaUtamaRecords || []}
              paymentSubmissions={state.paymentSubmissions || []}
              supportTickets={state.supportTickets || []}
              passwordResetRequests={state.passwordResetRequests || []}
              canEdit={false}
              notificationBadgeCount={0}
              onNavigate={handleSelectNav}
              onLogout={handleLogout}
            />
          ) : (
            <DashboardView
              activities={state.activities}
              members={state.members}
              arisan={state.arisan}
              canEdit={false}
              onNavigate={handleSelectNav}
              onUpdateActivity={updateActivity}
            />
          );
        }
        return (
          <AccessLogView
            adminSessionToken={adminSessionToken}
            firebaseIsAdmin={firebaseIsAdmin}
          />
        );
      case NavSection.KINERJA_PENGURUS:
        if (!eKinerjaScope.canAccess) {
          return isMobileView ? (
            <MobileHomeView
              profile={state.profile}
              activities={state.activities}
              members={state.members}
              arisan={state.arisan}
              bendaharaUtamaRecords={state.bendaharaUtamaRecords || []}
              paymentSubmissions={state.paymentSubmissions || []}
              supportTickets={state.supportTickets || []}
              passwordResetRequests={state.passwordResetRequests || []}
              canEdit={canEdit}
              isAdmin={false}
              canViewEKinerja={false}
              notificationBadgeCount={totalNotificationCount}
              onNavigate={handleSelectNav}
              onLogout={handleLogout}
            />
          ) : (
            <DashboardView
              activities={state.activities}
              members={state.members}
              arisan={state.arisan}
              canEdit={canEdit}
              onNavigate={handleSelectNav}
              onUpdateActivity={updateActivity}
            />
          );
        }
        return (
          <KinerjaPengurusView
            bendaharaUtamaRecords={state.bendaharaUtamaRecords || []}
            bendaharaKegiatanRecords={state.bendaharaKegiatanRecords || []}
            sekretarisDocs={state.sekretarisDocs || []}
            beritaAcaraItems={beritaAcaraItems}
            activities={state.activities}
            members={state.members}
            arisan={state.arisan}
            paymentSubmissions={state.paymentSubmissions || []}
            auditLogs={state.auditLogs || []}
            adminSessionToken={adminSessionToken}
            firebaseIsAdmin={firebaseIsAdmin}
            isAdmin={isEffectiveAdmin}
            allowedRoleIds={eKinerjaScope.allowedRoleIds}
            roleSourceLabel={eKinerjaScope.sourceLabel}
            onNavigate={handleSelectNav}
          />
        );
      case NavSection.PENGATURAN: {
        const emailLower = state.profile.email.trim().toLowerCase();
        const nameLower = state.profile.name.trim().toLowerCase();
        const matchedMember =
          state.members.find(
            (m) => m.email.trim().toLowerCase() === emailLower
          ) ||
          state.members.find(
            (m) => m.name.trim().toLowerCase() === nameLower
          ) ||
          null;
        return (
          <SettingsView
            profile={
              isRolePreviewActive
                ? { ...state.profile, role: effectiveRole }
                : state.profile
            }
            canEdit={canEdit}
            isAdmin={isEffectiveAdmin}
            canBroadcast={canBroadcast}
            isMobileView={isMobileView}
            notificationCount={desktopBellInbox.bellBadgeCount}
            adminSessionToken={adminSessionToken}
            registeredAccounts={registeredAccounts}
            members={state.members}
            skPengurus={skPengurus}
            skDocuments={skDocuments}
            beritaAcaraList={beritaAcaraItems}
            initialSkUploadCategory={initialSkUploadCategory}
            matchedMember={matchedMember}
            backupStats={{
              members: state.members.length,
              activities: state.activities.length,
              finance:
                (state.bendaharaUtamaRecords?.length || 0) +
                (state.bendaharaKegiatanRecords?.length || 0),
              arisan: state.arisan.participants.length,
              sekretaris: state.sekretarisDocs?.length || 0,
              assets: state.assets.length,
              visitors: state.visitors.length,
              auditLogs: state.auditLogs?.length || 0,
            }}
            onGoBack={handleGoBack}
            onOpenNotifications={desktopBellInbox.openNotifications}
            onSkPengurusUpdated={(doc) => applySkDocumentUpdate('sk_kepengurusan', doc)}
            onSkDocumentUpdated={applySkDocumentUpdate}
            onBeritaAcaraAdded={handleBeritaAcaraAdded}
            onBeritaAcaraDeleted={handleBeritaAcaraDeleted}
            onNavigateToSkView={() => {
              setInitialSkUploadCategory(null);
              handleSelectNav(NavSection.SK_PENGURUS);
            }}
            onNavigateToHelp={() => handleSelectNav(NavSection.BANTUAN)}
            onNavigateToProfile={() => handleSelectNav(NavSection.PROFIL_MAJLIS)}
            onNavigateToAccessLog={
              !isRolePreviewActive || adminPreviewRole === 'kepala_majlis'
                ? () => handleSelectNav(NavSection.ACCESS_LOG)
                : undefined
            }
            onNavigateToAuditLog={
              !isRolePreviewActive || adminPreviewRole === 'kepala_majlis'
                ? () => handleSelectNav(NavSection.AUDIT_LOG)
                : undefined
            }
            onNavigateToKinerjaPengurus={
              eKinerjaScope.canAccess
                ? () => handleSelectNav(NavSection.KINERJA_PENGURUS)
                : undefined
            }
            onAnnouncementSent={(item) => {
              showLiveBanner({
                id: `local-${Date.now()}`,
                title: item.title,
                body: item.body,
              });
              void playNotificationSound();
            }}
            onUpdateProfile={updateProfile}
            onUpdateLetterLogo={isEffectiveAdmin ? updateLetterLogo : undefined}
            onUpdateKopSurat={isEffectiveAdmin ? updateKopSurat : undefined}
            onChangeEmail={handleChangeAccountEmail}
            onExportBackup={exportBackupPayload}
            onRestoreBackup={restoreBackupPayload}
            onResetAllData={resetAllData}
            onLogout={handleLogout}
          />
        );
      }
      case NavSection.BANTUAN:
        return (
          <HelpCenterView
            profile={state.profile}
            tickets={state.supportTickets || []}
            onSubmitTicket={addSupportTicket}
            onNavigate={handleSelectNav}
          />
        );
    }
  };

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[#ecf0f5] text-[#222d32]">
      <FirstInstallNotificationPrompt
        userLabel={activeDeviceIdentity.name || state.profile.name || state.profile.email || 'Anggota'}
        userEmail={activeDeviceIdentity.hasKnownIdentity ? activeDeviceIdentity.email : undefined}
        userName={activeDeviceIdentity.hasKnownIdentity ? activeDeviceIdentity.name : undefined}
      />
      {liveBannerElement}
      {isLaptop ? (
        <>
          {/* ================= LAPTOP & DESKTOP SHELL ================= */}
          <header className="no-print flex h-[50px] bg-[#1277c9] text-white items-center shrink-0 sticky top-0 z-30 shadow-xs">
            <div
              className={`h-full bg-[#0e62a8] flex items-center justify-center transition-all duration-200 shrink-0 ${
                sidebarCollapsed ? 'w-16 px-2' : 'w-[230px] px-4'
              }`}
            >
              <button
                type="button"
                onClick={() => handleSelectNav(NavSection.BERANDA)}
                aria-label="Beranda SISMA"
                className="flex items-center justify-center gap-2 shrink-0 focus-visible:outline-none rounded-xl focus-visible:ring-2 focus-visible:ring-white/70"
              >
                <SismaLogo sizeClass={sidebarCollapsed ? 'w-9 h-9' : 'w-10 h-10'} />
                {!sidebarCollapsed && (
                  <span className="text-[11px] font-medium font-mono text-white/85 tabular-nums whitespace-nowrap">
                    Versi 2.42.0.27
                  </span>
                )}
              </button>
            </div>

            <div className="flex-1 flex items-center justify-between px-4 h-full min-w-0">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setSidebarCollapsed((prev) => !prev)}
                  aria-label="Alihkan bilah navigasi"
                  className="p-2 rounded-sm hover:bg-[#0e62a8] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 shrink-0"
                >
                  <Menu className="w-5 h-5" />
                </button>
                <span className="text-xs text-white/85 truncate">
                  {state.profile.organizationName}
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <PWAInstallButton variant="header" />
                {isAdministratorAccount && (
                  <AdminRoleDropdown
                    selectedRole={adminPreviewRole}
                    onSelectRole={handleSelectAdminRole}
                    variant="desktop"
                  />
                )}
                <button
                  type="button"
                  onClick={desktopBellInbox.openNotifications}
                  aria-label="Notifikasi"
                  title="Notifikasi"
                  className="relative p-2 rounded-sm hover:bg-[#0e62a8] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 cursor-pointer"
                >
                  <Bell className="w-4 h-4" />
                  {desktopBellInbox.bellBadgeCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#dd4b39] text-white text-[9px] font-bold flex items-center justify-center tabular-nums shadow-xs">
                      {desktopBellInbox.bellBadgeCount > 99
                        ? '99+'
                        : desktopBellInbox.bellBadgeCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectNav(NavSection.BANTUAN)}
                  aria-label="Pusat Bantuan"
                  title="Pusat Bantuan"
                  className="p-2 rounded-sm hover:bg-[#0e62a8] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 cursor-pointer"
                >
                  <Headphones className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectNav(NavSection.PENGATURAN)}
                  className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-sm hover:bg-[#0e62a8] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                >
                  <UserAvatar
                    src={state.profile.avatarUrl}
                    name={state.profile.name}
                    sizeClass="w-7 h-7"
                  />
                  <span className="text-sm font-medium whitespace-nowrap shrink-0">
                    {state.profile.name}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  title="Keluar dari akun"
                  aria-label="Keluar dari akun"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm hover:bg-[#0e62a8] text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Keluar</span>
                </button>
              </div>
            </div>
          </header>

          <div className="flex flex-1 relative">
        <aside
          className={`no-print bg-[#222d32] text-[#b8c7ce] shrink-0 transition-all duration-200 flex flex-col sticky top-[50px] h-[calc(100vh-50px)] overflow-hidden ${
            sidebarCollapsed ? 'w-16' : 'w-[230px]'
          }`}
        >
          <div
            className={`p-3.5 border-b border-white/5 shrink-0 ${
              sidebarCollapsed ? 'flex justify-center px-2' : 'space-y-2'
            }`}
          >
            <div
              className={`flex items-center gap-3 ${
                sidebarCollapsed ? 'justify-center' : ''
              }`}
            >
              <UserAvatar
                src={state.profile.avatarUrl}
                name={state.profile.name}
                sizeClass="w-10 h-10"
              />
              {!sidebarCollapsed && (
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-white truncate">
                    {state.profile.name}
                  </p>
                  <p className="flex items-center gap-1 text-xs text-[#b8c7ce] truncate mt-0.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#00a65a] shrink-0" />
                    <span className="truncate">
                      {isRolePreviewActive ? effectiveRole : state.profile.role}
                    </span>
                  </p>
                </div>
              )}
            </div>
            {!sidebarCollapsed &&
              (activeFirebaseUid ? (
                <div className="flex items-center justify-between gap-1.5 min-w-0 px-2 py-1 rounded-sm bg-[#1a2226]/70 border border-white/5">
                  <span
                    title="UID Firebase"
                    className="font-mono text-[10.5px] text-[#8aa4af] truncate"
                  >
                    UID: {activeFirebaseUid.slice(0, 5)}
                    {activeFirebaseUid.length > 5 ? '**********' : ''}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopySidebarUid}
                    title={copiedSidebarUid ? 'UID tersalin' : 'Salin UID Firebase'}
                    aria-label="Salin UID Firebase"
                    className="shrink-0 p-0.5 rounded text-[#8aa4af] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    {copiedSidebarUid ? (
                      <Check className="w-3 h-3 text-[#00a65a]" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                  </button>
                </div>
              ) : (
                <p
                  title="Masuk dengan Google untuk menampilkan UID Firebase aktif"
                  className="font-mono text-[10.5px] text-[#8aa4af] truncate px-2 py-1 rounded-sm bg-[#1a2226]/70 border border-white/5"
                >
                  UID: Belum login Google
                </p>
              ))}
          </div>

          {!sidebarCollapsed && (
            <div className="px-4 py-2.5 bg-[#1a2226] text-[11px] font-semibold tracking-wider text-[#4b646f] uppercase shrink-0">
              Menu
            </div>
          )}

          <nav className="flex-1 min-h-0 overflow-y-auto overscroll-contain sidebar-scroll py-1.5 space-y-0.5" aria-label="Menu Utama SISMA">
            {visibleNavItems.map((item, idx) => {
              const Icon = item.icon;
              const isActive = activeSection === item.id;
              const prevGroup = idx > 0 ? visibleNavItems[idx - 1].group : null;
              const isNewGroup = item.group !== prevGroup;
              return (
                <React.Fragment key={item.id}>
                  {isNewGroup &&
                    (sidebarCollapsed ? (
                      idx > 0 && <div className="my-1.5 mx-3 border-t border-white/10" />
                    ) : (
                      <div
                        className={`px-4 text-[10px] font-semibold tracking-wider text-[#5b7683] uppercase ${
                          idx === 0 ? 'pt-1.5 pb-1' : 'pt-3 pb-1 mt-1 border-t border-white/[0.06]'
                        }`}
                      >
                        {item.group}
                      </div>
                    ))}
                  <button
                    type="button"
                    onClick={() => handleSelectNav(item.id)}
                    title={sidebarCollapsed ? item.label : undefined}
                    className={`w-full flex items-center gap-3 px-4 py-2.5 text-sm transition-colors whitespace-nowrap shrink-0 text-left ${
                      isActive
                        ? 'bg-[#1e282c] text-white font-medium'
                        : 'text-[#b8c7ce] hover:bg-[#1e282c] hover:text-white'
                    } ${sidebarCollapsed ? 'justify-center px-2' : ''}`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? 'text-[#1277c9]' : 'text-[#8aa4af]'
                      }`}
                    />
                    {!sidebarCollapsed && (
                      <span className="truncate flex-1">{item.label}</span>
                    )}
                    {!sidebarCollapsed &&
                      (item.id === NavSection.SK_PENGURUS ||
                        item.id === NavSection.QOSIDAH ||
                        item.id === NavSection.KTA_DIGITAL ||
                        item.id === NavSection.ACCESS_LOG ||
                        item.id === NavSection.KINERJA_PENGURUS) && (
                        <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide bg-[#dd4b39] text-white rounded-sm">
                          Baru
                        </span>
                      )}
                    {!sidebarCollapsed &&
                      item.id === NavSection.ANGGOTA &&
                      isManager &&
                      pendingQrisCount > 0 && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold bg-[#dd4b39] text-white rounded-sm tabular-nums">
                          {pendingQrisCount}
                        </span>
                      )}
                    {!sidebarCollapsed &&
                      item.id === NavSection.PEMBERITAHUAN &&
                      isManager &&
                      totalNotificationCount > 0 && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold bg-[#dd4b39] text-white rounded-sm tabular-nums">
                          {totalNotificationCount}
                        </span>
                      )}
                  </button>
                </React.Fragment>
              );
            })}
          </nav>
        </aside>

        <main className="flex-1 min-w-0 flex flex-col">
          <div className="no-print px-6 pt-5 pb-3 flex items-center justify-between gap-2">
            <h1 className="text-2xl font-normal text-[#222d32] tracking-tight">
              {subPageTitle || currentNav.label}
            </h1>
            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-1.5 text-xs text-slate-600"
            >
              <button
                type="button"
                onClick={() => handleSelectNav(NavSection.BERANDA)}
                className="inline-flex items-center gap-1 font-medium text-[#222d32] hover:text-[#1277c9] transition-colors"
              >
                <Home className="w-3.5 h-3.5" />
                <span>Beranda</span>
              </button>
              <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              {subPageTitle ? (
                <>
                  <button
                    type="button"
                    onClick={() => window.__sismaModuleBackPress?.()}
                    className="font-medium text-[#222d32] hover:text-[#1277c9] transition-colors cursor-pointer"
                  >
                    {currentNav.breadcrumb}
                  </button>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  <span className="text-slate-500">{subPageTitle}</span>
                </>
              ) : (
                <span className="text-slate-500">{currentNav.breadcrumb}</span>
              )}
            </nav>
          </div>

          {syncWarning && (
            <div className="no-print mx-6 mb-3 rounded-sm border border-[#e08e0b]/40 bg-[#fcf8e3] px-3.5 py-2.5 text-xs text-[#8a6d3b] shadow-2xs space-y-2">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 text-[#e08e0b] mt-0.5" />
                <span className="flex-1 leading-relaxed">{syncWarning}</span>
                <button
                  type="button"
                  onClick={() => setSyncWarning(null)}
                  aria-label="Tutup peringatan penyimpanan"
                  className="p-0.5 rounded-sm hover:bg-[#e08e0b]/15 transition-colors shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              {!getDirectGasWebAppUrl() && (
                <form
                  onSubmit={handleSaveManualGasUrl}
                  className="flex flex-wrap items-center gap-2 pl-6"
                >
                  <input
                    type="url"
                    value={gasUrlInput}
                    onChange={(e) => {
                      setGasUrlInput(e.target.value);
                      if (gasUrlError) setGasUrlError('');
                    }}
                    placeholder="Tempel URL Google Apps Script (https://script.google.com/macros/s/.../exec)"
                    className="flex-1 min-w-[240px] rounded-sm border border-[#e08e0b]/40 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#1277C9]"
                  />
                  <button
                    type="submit"
                    className="rounded-sm bg-[#1277C9] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0E62A8] transition-colors cursor-pointer"
                  >
                    Hubungkan
                  </button>
                  {gasUrlError && (
                    <p className="w-full text-[11px] font-medium text-rose-700">{gasUrlError}</p>
                  )}
                </form>
              )}
            </div>
          )}

          <div
            key={activeSection}
            className={`px-6 pb-8 flex-1 ${
              navDirection === 'back' ? 'animate-sisma-slide-back' : 'animate-sisma-page-enter'
            }`}
          >
            {renderModuleContent(false)}
          </div>
        </main>
      </div>
        </>
      ) : (
        <>
          {/* ================= MOBILE & TABLET TOUCH SHELL ================= */}
          <div className="flex-1 flex flex-col bg-[#ecf0f5]">
        {activeSection !== NavSection.BERANDA &&
          activeSection !== NavSection.ARISAN &&
          activeSection !== NavSection.PENGATURAN && (
          <header className="no-print sticky top-0 z-30 pt-safe-bar bg-gradient-to-b from-[#1277c9] to-[#1277c9] text-white px-2 shadow-xs">
            <div className="max-w-2xl mx-auto h-[52px] flex items-center justify-between">
              <button
                type="button"
                onClick={handleGoBack}
                aria-label="Kembali ke halaman sebelumnya"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-[#0e62a8] transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h1
                key={`${activeSection}-${subPageTitle || 'root'}`}
                className="text-base font-semibold truncate px-2 animate-sisma-fade-in"
              >
                {subPageTitle || currentNav.label}
              </h1>
              <span className="min-h-[44px] min-w-[44px]" aria-hidden="true" />
            </div>
          </header>
        )}

        {syncWarning && (
          <div className="no-print mx-3.5 mt-3 rounded-sm border border-[#e08e0b]/40 bg-[#fcf8e3] px-3 py-2 text-xs text-[#8a6d3b] shadow-2xs space-y-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-[#e08e0b] mt-0.5" />
              <span className="flex-1 leading-relaxed">{syncWarning}</span>
              <button
                type="button"
                onClick={() => setSyncWarning(null)}
                aria-label="Tutup peringatan penyimpanan"
                className="p-0.5 rounded-sm hover:bg-[#e08e0b]/15 transition-colors shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {!getDirectGasWebAppUrl() && (
              <form onSubmit={handleSaveManualGasUrl} className="flex flex-col gap-1.5 pl-6">
                <div className="flex gap-1.5">
                  <input
                    type="url"
                    value={gasUrlInput}
                    onChange={(e) => {
                      setGasUrlInput(e.target.value);
                      if (gasUrlError) setGasUrlError('');
                    }}
                    placeholder="https://script.google.com/macros/s/.../exec"
                    className="flex-1 min-w-0 rounded-sm border border-[#e08e0b]/40 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#1277C9]"
                  />
                  <button
                    type="submit"
                    className="rounded-sm bg-[#1277C9] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0E62A8] shrink-0 transition-colors cursor-pointer"
                  >
                    Hubungkan
                  </button>
                </div>
                {gasUrlError && (
                  <p className="text-[11px] font-medium text-rose-700">{gasUrlError}</p>
                )}
              </form>
            )}
          </div>
        )}

        {activeSection === NavSection.BERANDA ||
        activeSection === NavSection.ARISAN ||
        activeSection === NavSection.PENGATURAN ? (
          <div
            key={activeSection}
            className="flex-1 flex flex-col animate-sisma-fade-in"
          >
            {renderModuleContent(true)}
          </div>
        ) : (
          <div
            key={activeSection}
            className={`px-3.5 py-4 pb-32 flex-1 max-w-2xl mx-auto w-full ${
              navDirection === 'back' ? 'animate-sisma-slide-back' : 'animate-sisma-slide-in'
            }`}
          >
            {renderModuleContent(true)}
          </div>
        )}

        {/* Fixed Mobile & Tablet Bottom Navigation Bar (Hidden when in ArisanView) */}
        {activeSection !== NavSection.ARISAN && (
          <nav
            aria-label="Navigasi Bawah Majlis"
            className="no-print fixed bottom-0 left-0 right-0 z-40 pb-safe bg-white border-t border-slate-200/80 shadow-[0_-2px_12px_rgba(15,41,66,0.06)]"
          >
            <div className="max-w-xl mx-auto h-16 grid grid-cols-5 items-center px-1 bg-white">
          <button
            type="button"
            onClick={() => handleSelectNav(NavSection.BERANDA)}
            className={`min-h-[44px] bg-white flex flex-col items-center justify-center gap-0.5 transition-colors ${
              activeSection === NavSection.BERANDA
                ? 'text-[#1277c9] font-semibold'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <Home className="w-5 h-5" />
            <span className="text-[10px] tracking-tight">Beranda</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectNav(NavSection.KEUANGAN)}
            aria-label="Mutasi dan Laporan Statement Anggota"
            className={`relative min-h-[44px] bg-white flex flex-col items-center justify-center gap-0.5 transition-colors ${
              activeSection === NavSection.KEUANGAN
                ? 'text-[#1277c9] font-semibold'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <div className="relative">
              <Receipt className="w-5 h-5" />
              {isManagerRole(effectiveRole) &&
                (state.paymentSubmissions || []).some((p) => p.status === 'Menunggu') && (
                  <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-[#dd4b39] text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                    {(state.paymentSubmissions || []).filter((p) => p.status === 'Menunggu').length}
                  </span>
                )}
            </div>
            <span className="text-[10px] tracking-tight">Mutasi</span>
          </button>

          {/* Elevated Center Bayar (QRIS) Button (White) */}
          <div className="flex flex-col items-center justify-center bg-white">
            <button
              type="button"
              onClick={() => setQrisSheetOpen(true)}
              aria-label="Buka pembayaran QRIS"
              className="w-13 h-13 -mt-6 rounded-full bg-white text-[#1277c9] border border-slate-200 shadow-md ring-4 ring-white flex items-center justify-center active:scale-95 transition-transform"
            >
              <QrCode className="w-6 h-6" />
            </button>
            <span className="text-[10px] font-medium text-[#1277c9] mt-0.5">
              Bayar
            </span>
          </div>

          <button
            type="button"
            onClick={() => handleSelectNav(NavSection.KEGIATAN)}
            className={`min-h-[44px] bg-white flex flex-col items-center justify-center gap-0.5 transition-colors ${
              activeSection === NavSection.KEGIATAN
                ? 'text-[#1277c9] font-semibold'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <CalendarCheck className="w-5 h-5" />
            <span className="text-[10px] tracking-tight">Kegiatan</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectNav(NavSection.PENGATURAN)}
            className={`min-h-[44px] bg-white flex flex-col items-center justify-center gap-0.5 transition-colors ${
              activeSection === NavSection.PENGATURAN
                ? 'text-[#1277c9] font-semibold'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <User className="w-5 h-5" />
            <span className="text-[10px] tracking-tight">Akun</span>
          </button>
          </div>
        </nav>
        )}

        {/* Mobile & Tablet Quick Action Bottom Sheet */}
        {quickSheetOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Menu Majlis Hijratulfata"
            className="no-print fixed inset-0 z-50 flex items-end bg-slate-900/50 backdrop-blur-xs"
            onClick={() => setQuickSheetOpen(false)}
          >
            <div
              className="w-full max-w-xl mx-auto bg-white rounded-t-3xl px-5 pt-2 pb-7 shadow-2xl max-h-[82vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto my-2.5" />
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div>
                  <h2 className="text-base font-bold text-[#222d32]">
                    Menu Majlis Hijratulfata
                  </h2>
                  <p className="text-xs text-slate-500">
                    Pilih modul manajemen organisasi
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setQuickSheetOpen(false)}
                  aria-label="Tutup menu"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="mt-3 space-y-1">
                {visibleNavItems.map((item, idx) => {
                  const Icon = item.icon;
                  const isActive = activeSection === item.id;
                  const prevGroup = idx > 0 ? visibleNavItems[idx - 1].group : null;
                  const isNewGroup = item.group !== prevGroup;
                  const badgeCount =
                    item.id === NavSection.PEMBERITAHUAN && isManager
                      ? totalNotificationCount
                      : item.id === NavSection.ANGGOTA && isManager
                        ? pendingQrisCount
                        : 0;
                  return (
                    <React.Fragment key={item.id}>
                      {isNewGroup && (
                        <div
                          className={`px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400 ${
                            idx === 0 ? 'pt-1 pb-1' : 'pt-3 pb-1 border-t border-slate-100 mt-1'
                          }`}
                        >
                          {item.group}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => handleSelectNav(item.id)}
                        className={`w-full min-h-[50px] flex items-center justify-between gap-3 py-2 px-2 rounded-xl transition-colors text-left ${
                          isActive ? 'bg-sky-50 text-[#1277c9]' : 'hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                              isActive
                                ? 'bg-[#1277c9] text-white'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                          </span>
                          <span className="text-sm font-medium truncate">
                            {item.label}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {(item.id === NavSection.SK_PENGURUS ||
                            item.id === NavSection.QOSIDAH ||
                            item.id === NavSection.KTA_DIGITAL ||
                            item.id === NavSection.ACCESS_LOG ||
                            item.id === NavSection.KINERJA_PENGURUS) && (
                            <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide bg-[#dd4b39] text-white rounded-sm">
                              Baru
                            </span>
                          )}
                          {badgeCount > 0 && (
                            <span className="px-1.5 py-0.5 text-[10px] font-bold bg-[#dd4b39] text-white rounded-full tabular-nums">
                              {badgeCount}
                            </span>
                          )}
                          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                        </div>
                      </button>
                    </React.Fragment>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Mobile & Tablet QRIS Payment Bottom Sheet */}
        {qrisSheetOpen && (
          <QrisPaymentSheet
            organizationName={state.profile.organizationName}
            userEmail={state.profile.email}
            userName={state.profile.name}
            members={state.members}
            submissions={state.paymentSubmissions || []}
            onSubmitPayment={submitQrisPayment}
            onClose={() => setQrisSheetOpen(false)}
          />
        )}

      </div>
        </>
      )}
      {exitToastVisible && (
        <div className="no-print fixed bottom-20 left-1/2 -translate-x-1/2 z-[100] px-4 py-2 rounded-full bg-slate-900/90 text-white text-xs font-medium shadow-xl backdrop-blur-sm pointer-events-none flex items-center gap-2 border border-white/10">
          <span>Tekan sekali lagi untuk keluar aplikasi</span>
        </div>
      )}
      <NotificationBellModal
        isOpen={desktopBellInbox.notificationsOpen}
        onClose={desktopBellInbox.closeNotifications}
        canEdit={isManager}
        notificationBadgeCount={totalNotificationCount}
        bellLoading={desktopBellInbox.bellLoading}
        bellFeedItems={desktopBellInbox.bellFeedItems}
        unreadFeedCount={desktopBellInbox.unreadFeedCount}
        onMarkItemRead={desktopBellInbox.markFeedItemSeen}
        onMarkAllRead={desktopBellInbox.markAllFeedItemsSeen}
        onNavigate={handleSelectNav}
      />

      {logoutConfirmOpen && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="logout-confirm-title"
          aria-describedby="logout-confirm-desc"
          className="no-print fixed inset-0 z-[120] flex items-center justify-center p-5"
        >
          <button
            type="button"
            aria-label="Tutup konfirmasi keluar"
            onClick={() => setLogoutConfirmOpen(false)}
            className="absolute inset-0 bg-black/45 animate-sisma-backdrop cursor-default"
          />
          <div className="relative z-10 w-full max-w-[330px] rounded-2xl bg-white px-5 pt-6 pb-5 shadow-2xl text-center">
            <h2
              id="logout-confirm-title"
              className="text-[16px] font-bold text-[#333333] leading-snug"
            >
              Yakin ingin Keluar dari SISma?
            </h2>
            <p
              id="logout-confirm-desc"
              className="mt-2 text-[13px] text-slate-400 leading-relaxed"
            >
              Jika keluar, kamu perlu login ulang untuk melanjutkan aktivitasmu
            </p>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setLogoutConfirmOpen(false);
                  performLogout(false);
                }}
                className="h-11 rounded-lg border border-[#1277c9]/40 bg-white hover:bg-blue-50 text-[#1277c9] text-sm font-semibold active:scale-[0.98] transition-all cursor-pointer"
              >
                Keluar
              </button>
              <button
                type="button"
                onClick={() => setLogoutConfirmOpen(false)}
                className="h-11 rounded-lg bg-[#1277c9] hover:bg-[#0e62a8] text-white text-sm font-semibold shadow-2xs active:scale-[0.98] transition-all cursor-pointer"
              >
                Batal
              </button>
            </div>
          </div>
        </div>
      )}

      <ComingSoonSheet
        open={qosidahComingSoonOpen}
        onClose={() => setQosidahComingSoonOpen(false)}
      />

      <OfflineIndicator />
    </div>
  );
}
