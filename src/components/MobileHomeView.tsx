import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Bell,
  CalendarCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  EyeOff,
  FileText,
  FolderArchive,
  Headphones,
  Info,
  Landmark,
  LogOut,
  Minus,
  Music,
  Package,
  Plus,
  QrCode,
  Receipt,
  ScrollText,
  Search,
  SquarePen,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { SismaMenuIcon } from './SismaMenuIcons';
import { SpecialForYouSection } from './SpecialForYouSection';
import {
  formatIndonesianDate,
  formatRupiah,
  ARISAN_START_MONTH_KEY,
  getActiveArisanMonthKey,
  getArisanParticipantTotalFilledCount,
  isArisanPeriodInFuture,
  Modal,
  SismaLogo,
} from './SharedUI';
import { applyNativeStatusBarColor } from '../utils/nativePushHelper';
import {
  NotificationBellModal,
  NotificationTargetTab,
  useBellNotificationInbox,
} from './NotificationBellModal';
import {
  ActivityRecord,
  AdminProfile,
  ArisanState,
  BendaharaUtamaRecord,
  MemberRecord,
  NavSection,
  PasswordResetRequest,
  PaymentSubmission,
  SupportTicket,
} from '../types/sisma';

interface MobileHomeViewProps {
  profile: AdminProfile;
  activities: ActivityRecord[];
  members: MemberRecord[];
  arisan: ArisanState;
  bendaharaUtamaRecords?: BendaharaUtamaRecord[];
  paymentSubmissions?: PaymentSubmission[];
  supportTickets?: SupportTicket[];
  passwordResetRequests?: PasswordResetRequest[];
  canEdit?: boolean;
  isAdmin?: boolean;
  canViewEKinerja?: boolean;
  notificationBadgeCount?: number;
  onNavigate: (section: NavSection, tab?: NotificationTargetTab) => void;
  onLogout: () => void;
}

function getGreetingByTime(date: Date): string {
  const hour = date.getHours();
  if (hour >= 4 && hour < 11) return 'Selamat Pagi,';
  if (hour >= 11 && hour < 15) return 'Selamat Siang,';
  if (hour >= 15 && hour < 18) return 'Selamat Sore,';
  return 'Selamat Malam,';
}

interface PersonalArrearItem {
  id: string;
  title: string;
  category: string;
  period: string;
  amount: number;
  targetSection: NavSection;
}

export const MobileHomeView: React.FC<MobileHomeViewProps> = ({
  profile,
  activities,
  members,
  arisan,
  bendaharaUtamaRecords = [],
  paymentSubmissions = [],
  supportTickets = [],
  passwordResetRequests = [],
  canEdit = false,
  isAdmin = false,
  canViewEKinerja = false,
  notificationBadgeCount = 0,
  onNavigate,
  onLogout,
}) => {
  const activeArisanMonthKey = useMemo(
    () => getActiveArisanMonthKey(arisan.periodLabel),
    [arisan.periodLabel]
  );
  const isArisanFuturePeriod = useMemo(
    () => isArisanPeriodInFuture(arisan.periodLabel),
    [arisan.periodLabel]
  );

  const hiddenTilesStorageKey = `sisma_home_hidden_tiles_v1_${canEdit ? 'admin' : 'member'}`;
  const favoriteTilesStorageKey = `sisma_home_favorite_tiles_v1_${canEdit ? 'admin' : 'member'}`;
  const [customizeFeaturesOpen, setCustomizeFeaturesOpen] = useState(false);
  const [showAllFeatures, setShowAllFeatures] = useState(false);
  const [closingCustomizePage, setClosingCustomizePage] = useState(false);
  const [customizeEditMode, setCustomizeEditMode] = useState<'none' | 'favorit' | 'utama'>('none');
  const [customizeInfoOpen, setCustomizeInfoOpen] = useState(false);
  const [customizeNotice, setCustomizeNotice] = useState<string | null>(null);
  const closeCustomizeTimerRef = useRef<number | null>(null);
  const customizeNoticeTimerRef = useRef<number | null>(null);
  const [hiddenTileIds, setHiddenTileIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(hiddenTilesStorageKey);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const [favoriteTileIds, setFavoriteTileIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(favoriteTilesStorageKey);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed)
        ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 4)
        : [];
    } catch {
      return [];
    }
  });

  const showCustomizeNotice = (message: string) => {
    setCustomizeNotice(message);
    if (customizeNoticeTimerRef.current !== null) {
      window.clearTimeout(customizeNoticeTimerRef.current);
    }
    customizeNoticeTimerRef.current = window.setTimeout(() => {
      setCustomizeNotice(null);
      customizeNoticeTimerRef.current = null;
    }, 2600);
  };

  const openCustomizeFeatures = () => {
    if (closeCustomizeTimerRef.current !== null) {
      window.clearTimeout(closeCustomizeTimerRef.current);
      closeCustomizeTimerRef.current = null;
    }
    setClosingCustomizePage(false);
    setCustomizeEditMode('none');
    setCustomizeNotice(null);
    setCustomizeFeaturesOpen(true);
  };

  const closeCustomizeFeatures = useCallback(() => {
    if (!customizeFeaturesOpen || closingCustomizePage) return;
    setCustomizeEditMode('none');
    setCustomizeInfoOpen(false);
    setCustomizeNotice(null);
    setClosingCustomizePage(true);
    closeCustomizeTimerRef.current = window.setTimeout(() => {
      setCustomizeFeaturesOpen(false);
      setClosingCustomizePage(false);
      closeCustomizeTimerRef.current = null;
    }, 220);
  }, [customizeFeaturesOpen, closingCustomizePage]);

  useEffect(() => {
    if (!customizeFeaturesOpen) return;
    const prevBackHandler = window.__sismaModuleBackPress;
    window.__sismaModuleBackPress = () => {
      if (customizeInfoOpen) {
        setCustomizeInfoOpen(false);
        return true;
      }
      closeCustomizeFeatures();
      return true;
    };
    return () => {
      if (prevBackHandler) {
        window.__sismaModuleBackPress = prevBackHandler;
      } else {
        delete window.__sismaModuleBackPress;
      }
    };
  }, [customizeFeaturesOpen, customizeInfoOpen, closeCustomizeFeatures]);

  useEffect(() => {
    return () => {
      if (closeCustomizeTimerRef.current !== null) {
        window.clearTimeout(closeCustomizeTimerRef.current);
      }
      if (customizeNoticeTimerRef.current !== null) {
        window.clearTimeout(customizeNoticeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!customizeFeaturesOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [customizeFeaturesOpen]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(hiddenTilesStorageKey);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      setHiddenTileIds(
        Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
      );
    } catch {
      setHiddenTileIds([]);
    }
  }, [hiddenTilesStorageKey]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(favoriteTilesStorageKey);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      setFavoriteTileIds(
        Array.isArray(parsed)
          ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 4)
          : []
      );
    } catch {
      setFavoriteTileIds([]);
    }
  }, [favoriteTilesStorageKey]);

  const persistFavoriteIds = (next: string[]) => {
    const clamped = next.slice(0, 4);
    setFavoriteTileIds(clamped);
    try {
      localStorage.setItem(favoriteTilesStorageKey, JSON.stringify(clamped));
    } catch {
      // Ignore storage errors
    }
  };

  const toggleTileVisibility = (tileId: string) => {
    setHiddenTileIds((prev) => {
      const next = prev.includes(tileId) ? prev.filter((id) => id !== tileId) : [...prev, tileId];
      try {
        localStorage.setItem(hiddenTilesStorageKey, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const resetTileVisibility = () => {
    setHiddenTileIds([]);
    setFavoriteTileIds([]);
    setCustomizeNotice(null);
    try {
      localStorage.removeItem(hiddenTilesStorageKey);
      localStorage.removeItem(favoriteTilesStorageKey);
    } catch {
      // Ignore storage errors
    }
  };

  const carouselRef = useRef<HTMLDivElement | null>(null);
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [priceListOpenSignal, setPriceListOpenSignal] = useState(0);

  const bannerSlides = useMemo(
    () => [
      {
        id: 'sisma-kegiatan',
        title: 'SISMA Hadir Lebih Cepat!',
        subtitle: 'Lihat jadwal kegiatan majlis di sini.',
        section: NavSection.KEGIATAN,
        rightType: 'logo' as const,
      },
      {
        id: 'sisma-price-list',
        title: 'Daftar Price List',
        subtitle: 'Cek paket Job Majelis mulai Rp 300rb.',
        section: null,
        rightType: 'pricelist' as const,
      },
      {
        id: 'sisma-arisan-qris',
        title: 'Bayar Arisan via QRIS',
        subtitle: 'Pembayaran arisan mudah dengan QRIS.',
        section: NavSection.ARISAN,
        rightType: 'qris' as const,
      },
      canEdit
        ? {
            id: 'sisma-anggota',
            title: 'Pantau Data Anggota',
            subtitle: 'Kelola data anggota & status terbaru.',
            section: NavSection.ANGGOTA,
            rightType: 'members' as const,
          }
        : {
            id: 'sisma-kta',
            title: 'Cek KTA Digital Anda',
            subtitle: 'Tampilkan kartu anggota & kode QR.',
            section: NavSection.KTA_DIGITAL,
            rightType: 'kta' as const,
          },
      {
        id: 'sisma-kas',
        title: 'Iuran & Arisan Majlis',
        subtitle: 'Klik disini untuk cek catatan kas.',
        section: NavSection.ARISAN,
        rightType: 'kas' as const,
      },
    ],
    [canEdit]
  );

  const infoTickerItems = useMemo(
    () => [
      {
        id: 'ticker-sisma',
        title: 'SISMA Hadir Lebih Cepat',
        subtitle: 'Akses jadwal, kas & anggota praktis',
        section: NavSection.KEGIATAN,
        iconType: 'logo' as const,
        iconBg: 'bg-gradient-to-br from-[#1B8AF0] to-[#0E62A8]',
      },
      {
        id: 'ticker-qris',
        title: 'Bayar Arisan via QRIS',
        subtitle: 'Pembayaran arisan lebih mudah dengan QRIS',
        section: NavSection.ARISAN,
        iconType: 'qris' as const,
        iconBg: 'bg-gradient-to-br from-[#0EA5E9] to-[#0369A1]',
      },
      {
        id: 'ticker-agenda',
        title: 'Agenda Terdekat Majlis',
        subtitle: activities[0]?.title || 'Lihat jadwal kegiatan terbaru majlis',
        section: NavSection.KEGIATAN,
        iconType: 'agenda' as const,
        iconBg: 'bg-gradient-to-br from-[#F59E0B] to-[#D97706]',
      },
      canEdit
        ? {
            id: 'ticker-anggota',
            title: 'Pantau Data Anggota',
            subtitle: 'Kelola data & status anggota terbaru',
            section: NavSection.ANGGOTA,
            iconType: 'members' as const,
            iconBg: 'bg-gradient-to-br from-[#6366F1] to-[#4338CA]',
          }
        : {
            id: 'ticker-kta',
            title: 'Cek KTA Digital Anda',
            subtitle: 'Tampilkan kartu anggota & kode QR',
            section: NavSection.KTA_DIGITAL,
            iconType: 'qris' as const,
            iconBg: 'bg-gradient-to-br from-[#6366F1] to-[#4338CA]',
          },
    ],
    [activities, canEdit]
  );

  const [infoTickerIndex, setInfoTickerIndex] = useState(0);
  const [isInfoTickerPaused, setIsInfoTickerPaused] = useState(false);

  useEffect(() => {
    if (isInfoTickerPaused || infoTickerItems.length <= 1) return;
    const timer = window.setInterval(() => {
      setInfoTickerIndex((prev) => (prev + 1) % infoTickerItems.length);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [isInfoTickerPaused, infoTickerItems.length]);

  const scrollToSlide = (idx: number) => {
    const el = carouselRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(idx, bannerSlides.length - 1));
    const child = el.children[clamped] as HTMLElement | undefined;
    if (child) {
      el.scrollTo({ left: child.offsetLeft - el.offsetLeft, behavior: 'smooth' });
    }
    setActiveSlideIndex(clamped);
  };

  const handleCarouselScroll = () => {
    const el = carouselRef.current;
    if (!el || el.children.length === 0) return;
    const scrollLeft = el.scrollLeft;
    let closestIdx = 0;
    let minDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < el.children.length; i++) {
      const child = el.children[i] as HTMLElement;
      const dist = Math.abs(child.offsetLeft - el.offsetLeft - scrollLeft);
      if (dist < minDist) {
        minDist = dist;
        closestIdx = i;
      }
    }
    if (closestIdx !== activeSlideIndex) {
      setActiveSlideIndex(closestIdx);
    }
  };

  const financeSummary = useMemo(() => {
    const unit = arisan.contributionAmount || 20000;
    let paidArisanCount = 0;
    let arisanIncome = 0;
    for (const p of arisan.participants) {
      const checks = p.monthlyChecks?.[activeArisanMonthKey];
      const filledActive = checks
        ? checks.filter(Boolean).length
        : !p.monthlyChecks && p.paid && activeArisanMonthKey >= ARISAN_START_MONTH_KEY
          ? 2
          : 0;
      if (filledActive === 2) paidArisanCount += 1;
      const totalFilled = getArisanParticipantTotalFilledCount(p);
      arisanIncome += Math.round((totalFilled * unit) / 2);
    }
    const approvedQrisTotal = paymentSubmissions
      .filter((s) => s.status === 'Disetujui')
      .reduce((sum, s) => sum + (s.amount || 0), 0);
    const records = arisan.expenses || [];
    const manualIncome = records
      .filter((e) => e.type === 'income')
      .reduce((sum, e) => sum + (e.amount || 0), 0);
    const arisanExpense = records
      .filter((e) => e.type !== 'income')
      .reduce((sum, e) => sum + (e.amount || 0), 0);
    const bendaharaUtamaIncome = bendaharaUtamaRecords
      .filter((r) => r.type === 'Pemasukan')
      .reduce((sum, r) => sum + (r.amount || 0), 0);
    const bendaharaUtamaExpense = bendaharaUtamaRecords
      .filter((r) => r.type !== 'Pemasukan')
      .reduce((sum, r) => sum + (r.amount || 0), 0);
    const totalIncome = arisanIncome + approvedQrisTotal + manualIncome + bendaharaUtamaIncome;
    const totalExpense = arisanExpense + bendaharaUtamaExpense;
    const netBalance = totalIncome - totalExpense;
    return {
      totalIncome,
      totalExpense,
      netBalance,
      paidArisanCount,
      totalParticipants: arisan.participants.length,
    };
  }, [arisan, activeArisanMonthKey, bendaharaUtamaRecords, paymentSubmissions]);
  const [featureQuery, setFeatureQuery] = useState('');
  const [arrearsDetailOpen, setArrearsDetailOpen] = useState(false);

  const currentMember = useMemo(() => {
    const emailLower = profile.email.trim().toLowerCase();
    const byEmail = members.find(
      (m) => m.email.trim().toLowerCase() === emailLower
    );
    if (byEmail) return byEmail;
    const nameLower = profile.name.trim().toLowerCase();
    return members.find((m) => m.name.trim().toLowerCase() === nameLower) ?? null;
  }, [members, profile.email, profile.name]);

  const {
    notificationsOpen,
    openNotifications: handleOpenNotifications,
    closeNotifications,
    bellLoading,
    bellFeedItems,
    bellBadgeCount,
  } = useBellNotificationInbox({
    profile,
    currentMember,
    paymentSubmissions,
    supportTickets,
    passwordResetRequests,
    canEdit,
    notificationBadgeCount,
  });

  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 15000);
    return () => window.clearInterval(timer);
  }, []);

  const [isHeaderScrolled, setIsHeaderScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      setIsHeaderScrolled(window.scrollY > 4);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const greetingText = useMemo(() => getGreetingByTime(now), [now]);

  // Keep mobile status bar seamlessly aligned with solid #1277C9 blue header
  useEffect(() => {
    const syncColor = () => applyNativeStatusBarColor('#1277C9');
    syncColor();
    const rafId = window.requestAnimationFrame(syncColor);
    window.addEventListener('resize', syncColor);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncColor);
    };
  }, []);



  const myArrears = useMemo<PersonalArrearItem[]>(() => {
    if (!currentMember) return [];
    const items: PersonalArrearItem[] = [];
    const memberArrears = currentMember.arrearsAmount ?? 0;
    if (memberArrears > 0) {
      items.push({
        id: 'iuran-majlis',
        title: currentMember.arrearsNote?.trim() || 'Tunggakan Iuran Kas Majlis',
        category: 'Iuran Majlis',
        period: `NIA ${currentMember.nia}`,
        amount: memberArrears,
        targetSection: NavSection.ANGGOTA,
      });
    }
    const arisanParticipant = arisan.participants.find(
      (p) => p.memberName.trim().toLowerCase() === currentMember.name.trim().toLowerCase()
    );
    if (arisanParticipant && !isArisanFuturePeriod) {
      const monthlyUnit = arisan.contributionAmount || 20000;
      const checks = arisanParticipant.monthlyChecks?.[activeArisanMonthKey];
      const filled = checks
        ? checks.filter(Boolean).length
        : !arisanParticipant.monthlyChecks && arisanParticipant.paid
          ? 2
          : 0;
      if (filled < 2) {
        const unpaidAmount =
          filled === 1 ? Math.round(monthlyUnit / 2) : monthlyUnit;
        items.push({
          id: 'arisan-majlis',
          title: `Setoran Arisan Putaran #${arisan.currentRound}`,
          category: 'Arisan Majlis',
          period: arisan.periodLabel,
          amount: unpaidAmount,
          targetSection: NavSection.ARISAN,
        });
      }
    }
    return items;
  }, [currentMember, arisan, activeArisanMonthKey, isArisanFuturePeriod]);

  const totalMyArrears = useMemo(
    () => myArrears.reduce((sum, item) => sum + item.amount, 0),
    [myArrears]
  );

  const featureTiles = useMemo<
    Array<{
      id: string;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
      tint: string;
      section: NavSection;
      badge?: string;
    }>
  >(
    () =>
      canEdit
        ? [
            {
              id: 'pemberitahuan',
              label: 'Pemberitahuan',
              icon: Bell,
              tint: 'bg-amber-50 text-[#f39c12]',
              section: NavSection.PEMBERITAHUAN,
              badge:
                notificationBadgeCount > 0
                  ? notificationBadgeCount > 99
                    ? '99+'
                    : String(notificationBadgeCount)
                  : undefined,
            },
            {
              id: 'bendahara-utama',
              label: 'Bendahara Utama',
              icon: Wallet,
              tint: 'bg-teal-50 text-[#0f766e]',
              section: NavSection.BENDAHARA_UTAMA,
            },
            {
              id: 'bendahara-kegiatan',
              label: 'Bendahara Kegiatan',
              icon: Wallet,
              tint: 'bg-emerald-50 text-[#008d4c]',
              section: NavSection.BENDAHARA_KEGIATAN,
            },
            {
              id: 'sekretaris',
              label: 'Sekretaris',
              icon: FileText,
              tint: 'bg-sky-50 text-[#1277c9]',
              section: NavSection.SEKRETARIS,
            },
            {
              id: 'sk-pengurus',
              label: 'SK & Legalitas',
              icon: ScrollText,
              tint: 'bg-violet-50 text-[#7c3aed]',
              section: NavSection.SK_PENGURUS,
              badge: 'Baru',
            },
            {
              id: 'profil-majlis',
              label: 'Profil Majlis',
              icon: Landmark,
              tint: 'bg-pink-50 text-[#ec4899]',
              section: NavSection.PROFIL_MAJLIS,
            },
            {
              id: 'anggota',
              label: 'Data Anggota',
              icon: Users,
              tint: 'bg-indigo-50 text-[#6366f1]',
              section: NavSection.ANGGOTA,
            },
            {
              id: 'qosidah',
              label: 'Qosidah',
              icon: Music,
              tint: 'bg-emerald-50 text-[#008d4c]',
              section: NavSection.QOSIDAH,
              badge: 'Baru',
            },
            {
              id: 'kegiatan',
              label: 'Kegiatan',
              icon: CalendarCheck,
              tint: 'bg-sky-50 text-[#0e62a8]',
              section: NavSection.KEGIATAN,
            },
            {
              id: 'kta-digital',
              label: 'KTA Digital',
              icon: QrCode,
              tint: 'bg-sky-50 text-[#0e62a8]',
              section: NavSection.KTA_DIGITAL,
              badge: 'Baru',
            },
            {
              id: 'inventaris',
              label: 'Inventaris',
              icon: Package,
              tint: 'bg-amber-50 text-[#f39c12]',
              section: NavSection.DIVISI_ASET,
            },
            {
              id: 'log-kunjungan',
              label: 'Log Kunjungan',
              icon: UserCheck,
              tint: 'bg-sky-50 text-[#1277c9]',
              section: NavSection.ACCESS_LOG,
              badge: 'Baru',
            },
            ...(isAdmin || canViewEKinerja
              ? [
                  {
                    id: 'kinerja-pengurus',
                    label: 'E-Kinerja',
                    icon: BarChart3,
                    tint: 'bg-sky-50 text-[#0e62a8]',
                    section: NavSection.KINERJA_PENGURUS,
                    badge: isAdmin ? 'Admin' : undefined,
                  },
                ]
              : []),
            {
              id: 'bantuan',
              label: 'Pusat Bantuan',
              icon: Headphones,
              tint: 'bg-cyan-50 text-[#1379cc]',
              section: NavSection.BANTUAN,
            },
          ]
        : [
            {
              id: 'rutinan',
              label: 'Rutinan Maulid',
              icon: CalendarCheck,
              tint: 'bg-sky-50 text-[#0e62a8]',
              section: NavSection.KEGIATAN,
            },
            {
              id: 'anggota',
              label: 'Data Anggota',
              icon: Users,
              tint: 'bg-indigo-50 text-[#6366f1]',
              section: NavSection.ANGGOTA,
            },
            {
              id: 'kta-digital',
              label: 'KTA Digital',
              icon: QrCode,
              tint: 'bg-sky-50 text-[#0e62a8]',
              section: NavSection.KTA_DIGITAL,
              badge: 'Baru',
            },
            {
              id: 'qosidah',
              label: 'Qosidah',
              icon: Music,
              tint: 'bg-emerald-50 text-[#008d4c]',
              section: NavSection.QOSIDAH,
              badge: 'Baru',
            },
            {
              id: 'inventaris',
              label: 'Inventaris',
              icon: Package,
              tint: 'bg-amber-50 text-[#f39c12]',
              section: NavSection.DIVISI_ASET,
            },
            {
              id: 'sk-pengurus',
              label: 'SK & Legalitas',
              icon: ScrollText,
              tint: 'bg-violet-50 text-[#7c3aed]',
              section: NavSection.SK_PENGURUS,
              badge: 'Baru',
            },
            {
              id: 'profil-majlis',
              label: 'Profil Majlis',
              icon: Landmark,
              tint: 'bg-pink-50 text-[#ec4899]',
              section: NavSection.PROFIL_MAJLIS,
            },
            {
              id: 'bantuan',
              label: 'Pusat Bantuan',
              icon: Headphones,
              tint: 'bg-cyan-50 text-[#1379cc]',
              section: NavSection.BANTUAN,
            },
          ],
    [canEdit, isAdmin, canViewEKinerja, notificationBadgeCount]
  );

  const resolvedFavoriteIds = useMemo(() => {
    const validIds = new Set(featureTiles.map((t) => t.id));
    const storedValid = favoriteTileIds.filter((id) => validIds.has(id)).slice(0, 4);
    if (storedValid.length > 0) return storedValid;
    return featureTiles.slice(0, 4).map((t) => t.id);
  }, [featureTiles, favoriteTileIds]);

  const favoriteTiles = useMemo(
    () =>
      resolvedFavoriteIds
        .map((id) => featureTiles.find((t) => t.id === id))
        .filter((t): t is (typeof featureTiles)[number] => Boolean(t)),
    [featureTiles, resolvedFavoriteIds]
  );

  const mainFeatureTiles = useMemo(
    () => featureTiles.filter((t) => !resolvedFavoriteIds.includes(t.id)),
    [featureTiles, resolvedFavoriteIds]
  );

  const toggleFavoriteTile = (tileId: string) => {
    const current = resolvedFavoriteIds;
    if (current.includes(tileId)) {
      if (current.length <= 1) {
        showCustomizeNotice('Minimal 1 fitur harus ada di Fitur Favorit.');
        return;
      }
      persistFavoriteIds(current.filter((id) => id !== tileId));
      return;
    }
    if (current.length >= 4) {
      showCustomizeNotice('Maksimal 4 fitur favorit. Lepas salah satu dulu.');
      return;
    }
    persistFavoriteIds([...current, tileId]);
    // Pastikan fitur yang dijadikan favorit tidak ikut tersembunyi di beranda
    if (hiddenTileIds.includes(tileId)) {
      toggleTileVisibility(tileId);
    }
  };

  const orderedFeatureTiles = useMemo(
    () => [...favoriteTiles, ...mainFeatureTiles],
    [favoriteTiles, mainFeatureTiles]
  );

  const filteredTiles = useMemo(() => {
    const q = featureQuery.trim().toLowerCase();
    if (!q) {
      return orderedFeatureTiles.filter((t) => !hiddenTileIds.includes(t.id));
    }
    return orderedFeatureTiles.filter((t) => t.label.toLowerCase().includes(q));
  }, [orderedFeatureTiles, featureQuery, hiddenTileIds]);

  const matchingRecords = useMemo(() => {
    const q = featureQuery.trim().toLowerCase();
    if (!q) return [];
    const actMatches = activities
      .filter(
        (a) =>
          a.title.toLowerCase().includes(q) || a.memberName.toLowerCase().includes(q)
      )
      .slice(0, 3)
      .map((a) => ({
        id: `act-${a.id}`,
        title: a.title,
        subtitle: `Kegiatan · ${a.memberName} · ${formatIndonesianDate(a.date)}`,
        section: NavSection.KEGIATAN,
      }));
    const memberMatches = members
      .filter((m) => m.name.toLowerCase().includes(q) || m.division.toLowerCase().includes(q))
      .slice(0, 3)
      .map((m) => ({
        id: `mem-${m.id}`,
        title: m.name,
        subtitle: `Anggota · ${m.position} · ${m.division}`,
        section: NavSection.ANGGOTA,
      }));
    return [...actMatches, ...memberMatches];
  }, [featureQuery, activities, members]);

  return (
    <div className="min-h-[100dvh] bg-[#f0f4f8] pb-24">
      {/* Pinned Solid Blue SISMA Header (Tetap di atas saat halaman discroll) */}
      <div
        className={`sticky top-0 z-30 bg-[#1277C9] text-white pt-safe-hero pb-4 px-4 transition-shadow duration-300 ${
          isHeaderScrolled ? 'shadow-md' : 'shadow-none'
        }`}
      >
        <div className="relative z-10 max-w-xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <SismaLogo sizeClass="w-10 h-10" />
            <div className="min-w-0">
              <p className="text-[11px] text-white/95 leading-tight">{greetingText}</p>
              <p className="text-sm font-semibold text-white truncate">{profile.name}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleOpenNotifications}
              aria-label="Notifikasi"
              title="Notifikasi"
              className="relative w-8 h-8 flex items-center justify-center rounded-full bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer active:scale-95"
            >
              <Bell className="w-4 h-4" />
              {bellBadgeCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#dd4b39] text-white text-[9px] font-bold flex items-center justify-center tabular-nums shadow-xs">
                  {bellBadgeCount > 99 ? '99+' : bellBadgeCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => onNavigate(NavSection.BANTUAN)}
              aria-label="Pusat Bantuan"
              title="Pusat Bantuan"
              className="w-8 h-8 flex items-center justify-center rounded-full bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer"
            >
              <Headphones className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Logout dari akun"
              title="Logout"
              className="w-8 h-8 flex items-center justify-center rounded-full bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer active:scale-95"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Seamless blue continuation strip tucked behind the overlapping Saldo card */}
      <div aria-hidden="true" className="h-44 bg-[#1277C9]" />

      {/* Overlapping Main Card: Saldo Keuangan Majlis + Quick Actions + Attached Info Ticker */}
      <div className="relative z-10 -mt-[168px] px-4 max-w-xl mx-auto space-y-4 animate-sisma-page-enter">
        <div>
          <div className="relative z-10 bg-white rounded-2xl shadow-md border border-slate-200/80 overflow-hidden">
          {/* Kartu Saldo Keuangan (Diambil langsung dari data menu Keuangan) */}
          <div className="m-2.5 p-4 rounded-xl bg-gradient-to-br from-[#0e62a8] to-[#083b6e] text-white">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/95">
                <Wallet className="w-3.5 h-3.5 shrink-0" />
                <span>Saldo Keuangan Majlis</span>
              </span>

              {!canEdit && (
                <button
                  type="button"
                  onClick={() => setArrearsDetailOpen(true)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium hover:text-white transition-colors cursor-pointer"
                  title="Lihat detail tunggakan kas Anda"
                >
                  {myArrears.length > 0 ? (
                    <span className="font-mono text-amber-200 tabular-nums">
                      {myArrears.length} Tunggakan
                    </span>
                  ) : isArisanFuturePeriod ? (
                    <span className="inline-flex items-center gap-1 text-emerald-200">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Belum Mulai</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-emerald-200">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Lunas</span>
                    </span>
                  )}
                </button>
              )}
            </div>

            <div className="mt-2">
              <p className="text-2xl font-bold tracking-tight text-white tabular-nums">
                {formatRupiah(financeSummary.netBalance)}
              </p>
            </div>

            <div className="mt-2.5 w-full grid grid-cols-2 gap-2 pt-2 border-t border-white/15 text-[11px] text-left">
              <div>
                <p className="text-emerald-200">Pemasukan</p>
                <p className="font-semibold tabular-nums text-white">
                  {formatRupiah(financeSummary.totalIncome)}
                </p>
              </div>
              <div>
                <p className="text-amber-200">Pengeluaran</p>
                <p className="font-semibold tabular-nums text-white">
                  {formatRupiah(financeSummary.totalExpense)}
                </p>
              </div>
            </div>

            {!canEdit && (
              <button
                type="button"
                onClick={() => setArrearsDetailOpen(true)}
                className="mt-2.5 w-full px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="inline-flex items-center gap-1 text-[11px] text-white/85">
                    <Receipt className="w-3 h-3 shrink-0" />
                    <span>Tunggakan Kas Anda</span>
                  </p>
                  <p
                    className={`text-sm font-bold font-mono tabular-nums ${
                      totalMyArrears > 0 ? 'text-amber-200' : 'text-emerald-200'
                    }`}
                  >
                    {totalMyArrears > 0
                      ? formatRupiah(totalMyArrears)
                      : isArisanFuturePeriod
                        ? `Rp 0 (Aktif ${arisan.periodLabel})`
                        : 'Rp 0 (Lunas)'}
                  </p>
                </div>
                <span className="text-[11px] font-medium text-white/90 shrink-0">
                  Rincian &rarr;
                </span>
              </button>
            )}

          </div>

          {/* Quick Action Tiles (above Search Input) */}
          <div className="grid grid-cols-4 gap-1 px-2 pt-1.5 pb-4">
            {!canEdit && (
              <button
                type="button"
                onClick={() => onNavigate(NavSection.SK_PENGURUS)}
                className="flex flex-col items-center gap-1.5 py-1.5 rounded-xl hover:bg-slate-50 active:scale-[0.97] transition-all cursor-pointer"
              >
                <span className="relative w-[52px] h-[52px] rounded-[16px] bg-[#EAF3FC] flex items-center justify-center">
                  <SismaMenuIcon id="sk-pengurus" className="w-8 h-8" />
                  <span
                    aria-label="Baru"
                    className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#E53935] ring-2 ring-white"
                  />
                </span>
                <span className="text-[11px] font-medium text-[#1F2937] leading-tight text-center">
                  SK &amp; Legalitas
                </span>
              </button>
            )}

            {!canEdit && (
              <button
                type="button"
                onClick={() => onNavigate(NavSection.KEGIATAN)}
                className="flex flex-col items-center gap-1.5 py-1.5 rounded-xl hover:bg-slate-50 active:scale-[0.97] transition-all cursor-pointer"
              >
                <span className="w-[52px] h-[52px] rounded-[16px] bg-[#EAF3FC] flex items-center justify-center">
                  <SismaMenuIcon id="kegiatan" className="w-8 h-8" />
                </span>
                <span className="text-[11px] font-medium text-[#1F2937] leading-tight text-center">
                  Kegiatan
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onNavigate(NavSection.ARISAN)}
              className="flex flex-col items-center gap-1.5 py-1.5 rounded-xl hover:bg-slate-50 active:scale-[0.97] transition-all cursor-pointer"
            >
              <span className="w-[52px] h-[52px] rounded-[16px] bg-[#EAF3FC] flex items-center justify-center">
                <SismaMenuIcon id="arisan" className="w-8 h-8" />
              </span>
              <span className="text-[11px] font-medium text-[#1F2937] leading-tight text-center">
                Arisan
              </span>
            </button>

            {!canEdit && (
              <button
                type="button"
                onClick={() => onNavigate(NavSection.BANTUAN)}
                className="flex flex-col items-center gap-1.5 py-1.5 rounded-xl hover:bg-slate-50 active:scale-[0.97] transition-all cursor-pointer"
              >
                <span className="w-[52px] h-[52px] rounded-[16px] bg-[#EAF3FC] flex items-center justify-center">
                  <SismaMenuIcon id="bantuan" className="w-8 h-8" />
                </span>
                <span className="text-[11px] font-medium text-[#1F2937] leading-tight text-center">
                  Pusat Bantuan
                </span>
              </button>
            )}

            {canEdit && (
              <button
                type="button"
                onClick={() => onNavigate(NavSection.BENDAHARA_UTAMA)}
                className="flex flex-col items-center gap-1.5 py-1.5 rounded-xl hover:bg-slate-50 active:scale-[0.97] transition-all cursor-pointer"
              >
                <span className="w-[52px] h-[52px] rounded-[16px] bg-[#EAF3FC] flex items-center justify-center">
                  <SismaMenuIcon id="bendahara-utama" className="w-8 h-8" />
                </span>
                <span className="text-[11px] font-medium text-[#1F2937] leading-tight text-center">
                  Bendahara Utama
                </span>
              </button>
            )}

            {canEdit && (
              <button
                type="button"
                onClick={() => onNavigate(NavSection.BENDAHARA_KEGIATAN)}
                className="flex flex-col items-center gap-1.5 py-1.5 rounded-xl hover:bg-slate-50 active:scale-[0.97] transition-all cursor-pointer"
              >
                <span className="w-[52px] h-[52px] rounded-[16px] bg-[#EAF3FC] flex items-center justify-center">
                  <SismaMenuIcon id="bendahara-kegiatan" className="w-8 h-8" />
                </span>
                <span className="text-[11px] font-medium text-[#1F2937] leading-tight text-center">
                  Bendahara Kegiatan
                </span>
              </button>
            )}

            {canEdit && (
              <button
                type="button"
                onClick={() => onNavigate(NavSection.SEKRETARIS)}
                className="flex flex-col items-center gap-1.5 py-1.5 rounded-xl hover:bg-slate-50 active:scale-[0.97] transition-all cursor-pointer"
              >
                <span className="w-[52px] h-[52px] rounded-[16px] bg-[#EAF3FC] flex items-center justify-center">
                  <SismaMenuIcon id="sekretaris" className="w-8 h-8" />
                </span>
                <span className="text-[11px] font-medium text-[#1F2937] leading-tight text-center">
                  Sekretaris
                </span>
              </button>
            )}
          </div>
          </div>

          {/* Tucked Vertical Auto-Scrolling Info Strip (scrolls downward) */}
          <div
            onMouseEnter={() => setIsInfoTickerPaused(true)}
            onMouseLeave={() => setIsInfoTickerPaused(false)}
            onTouchStart={() => setIsInfoTickerPaused(true)}
            onTouchEnd={() => setIsInfoTickerPaused(false)}
            className="relative z-0 -mt-3 pt-[18px] pb-2.5 px-3 bg-white/95 rounded-b-2xl border border-t-0 border-slate-200/80 shadow-xs flex items-center gap-2.5"
          >
            {/* Vertical indicator dots */}
            <div className="flex flex-col items-center justify-center gap-1 shrink-0 py-0.5" role="tablist" aria-label="Pilih info cepat">
              {infoTickerItems.map((item, idx) => {
                const isActive = idx === infoTickerIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    aria-label={item.title}
                    onClick={() => setInfoTickerIndex(idx)}
                    className={`w-[3px] rounded-full transition-all duration-300 cursor-pointer ${
                      isActive ? 'h-2.5 bg-[#1277C9]' : 'h-1 bg-slate-300 hover:bg-slate-400'
                    }`}
                  />
                );
              })}
            </div>

            {/* Downward vertical sliding viewport */}
            <div className="relative flex-1 min-w-0 h-9 overflow-hidden">
              {infoTickerItems.map((item, idx) => {
                const isActive = idx === infoTickerIndex;
                const isExiting =
                  idx === (infoTickerIndex - 1 + infoTickerItems.length) % infoTickerItems.length;
                const positionClass = isActive
                  ? 'translate-y-0 opacity-100 transition-all duration-500 ease-out'
                  : isExiting
                    ? 'translate-y-full opacity-0 transition-all duration-500 ease-out pointer-events-none'
                    : '-translate-y-full opacity-0 pointer-events-none';
                return (
                  <button
                    key={item.id}
                    type="button"
                    tabIndex={isActive ? 0 : -1}
                    onClick={() => onNavigate(item.section)}
                    className={`absolute inset-0 w-full h-9 flex items-center justify-between gap-2 text-left cursor-pointer active:opacity-80 ${positionClass}`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span
                        className={`w-8 h-8 rounded-lg ${item.iconBg} text-white flex items-center justify-center shrink-0 shadow-xs`}
                      >
                        {item.iconType === 'logo' && <SismaLogo sizeClass="w-5 h-5" />}
                        {item.iconType === 'qris' && <QrCode className="w-4 h-4 stroke-[2.2]" />}
                        {item.iconType === 'agenda' && (
                          <CalendarCheck className="w-4 h-4 stroke-[2.2]" />
                        )}
                        {item.iconType === 'members' && <Users className="w-4 h-4 stroke-[2.2]" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[12px] font-bold text-[#1277C9] leading-tight truncate">
                          {item.title}
                        </p>
                        <p className="text-[10.5px] font-medium text-slate-500 leading-tight truncate mt-0.5">
                          {item.subtitle}
                        </p>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-slate-500 shrink-0 pl-1">
                      <span>Klik di sini</span>
                      <ChevronRight className="w-3.5 h-3.5 stroke-[2.2] text-slate-400" />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* SISMA Highlight Banner Carousel (Anggota, Admin, & Pengurus) */}
        <section aria-label="Sorotan Layanan SISMA" className="pt-0.5">
          <div
            ref={carouselRef}
            onScroll={handleCarouselScroll}
            className="flex gap-3 overflow-x-auto snap-x snap-mandatory scroll-smooth [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden -mx-4 px-4"
          >
            {bannerSlides.map((slide) => (
              <button
                key={slide.id}
                type="button"
                onClick={() => {
                  if (slide.rightType === 'pricelist' || slide.section === null) {
                    setPriceListOpenSignal((prev) => prev + 1);
                    return;
                  }
                  onNavigate(slide.section);
                }}
                className="relative w-[88%] shrink-0 snap-start overflow-hidden rounded-2xl bg-gradient-to-r from-[#1277C9] via-[#2687DC] to-[#4CA2EA] px-4 py-2.5 h-[68px] text-left text-white shadow-sm active:scale-[0.99] transition-transform cursor-pointer flex items-center justify-between gap-2.5"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 220 96"
                  fill="none"
                  className="pointer-events-none absolute inset-0 w-full h-full"
                  preserveAspectRatio="none"
                >
                  <path
                    d="M112 96C128 50 156 16 220 0V96H112Z"
                    fill="#FFFFFF"
                    fillOpacity="0.09"
                  />
                  <path
                    d="M68 96C94 42 138 14 198 0"
                    stroke="#FFFFFF"
                    strokeOpacity="0.18"
                    strokeWidth="1.2"
                  />
                </svg>

                <div className="relative z-10 min-w-0 flex-1">
                  <p className="text-[13.5px] font-bold leading-tight tracking-tight text-white truncate">
                    {slide.title}
                  </p>
                  <p className="mt-0.5 text-[10.5px] font-medium leading-tight text-white/90 truncate">
                    {slide.subtitle}
                  </p>
                </div>

                <div className="relative z-10 shrink-0 flex flex-col items-center justify-center pl-1">
                  {slide.rightType === 'logo' && (
                    <>
                      <SismaLogo sizeClass="w-9 h-7" />
                      <span className="text-[7.5px] font-medium tracking-wide text-white/90 leading-none mt-0.5">
                        by Hijratulfata
                      </span>
                    </>
                  )}
                  {slide.rightType === 'qris' && (
                    <div className="flex flex-col items-center text-white">
                      <span className="w-8 h-8 rounded-lg bg-white/15 border border-white/25 flex items-center justify-center">
                        <QrCode className="w-5 h-5 stroke-[2]" />
                      </span>
                      <span className="text-[7.5px] font-bold tracking-wider uppercase text-white/95 leading-none mt-0.5">
                        QRIS
                      </span>
                    </div>
                  )}
                  {slide.rightType === 'members' && (
                    <div className="flex flex-col items-center text-white">
                      <Users className="w-6 h-6 stroke-[2]" />
                      <span className="text-[7.5px] font-semibold tracking-wide text-white/90 leading-none mt-0.5">
                        Anggota
                      </span>
                    </div>
                  )}
                  {slide.rightType === 'kta' && (
                    <div className="flex flex-col items-center text-white">
                      <QrCode className="w-6 h-6 stroke-[2]" />
                      <span className="text-[7.5px] font-semibold tracking-wide text-white/90 leading-none mt-0.5">
                        KTA QR
                      </span>
                    </div>
                  )}
                  {slide.rightType === 'pricelist' && (
                    <div className="flex flex-col items-center text-white">
                      <span className="w-8 h-8 rounded-lg bg-white/15 border border-white/25 flex items-center justify-center">
                        <Receipt className="w-4.5 h-4.5 stroke-[2]" />
                      </span>
                      <span className="text-[7.5px] font-bold tracking-wider uppercase text-white/95 leading-none mt-0.5">
                        Harga
                      </span>
                    </div>
                  )}
                  {slide.rightType === 'kas' && (
                    <div className="flex flex-col items-center text-white">
                      <Wallet className="w-6 h-6 stroke-[2]" />
                      <span className="text-[7.5px] font-semibold tracking-wide text-white/90 leading-none mt-0.5">
                        Kas Majlis
                      </span>
                    </div>
                  )}
                </div>
              </button>
            ))}
          </div>

          <div className="mt-2.5 flex items-center justify-center gap-1.5" role="tablist" aria-label="Pilih sorotan">
            {bannerSlides.map((slide, idx) => {
              const isActive = idx === activeSlideIndex;
              return (
                <button
                  key={slide.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-label={`Tampilkan sorotan ${idx + 1}: ${slide.title}`}
                  onClick={() => scrollToSlide(idx)}
                  className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                    isActive ? 'w-4 bg-[#1277C9]' : 'w-1.5 bg-slate-300 hover:bg-slate-400'
                  }`}
                />
              );
            })}
          </div>
        </section>

        {/* Search Input + Atur Fitur Pill Row */}
        <div className="flex items-center gap-2.5">
          <div className="flex-1 min-w-0 h-11 rounded-full bg-white border border-slate-200/70 px-4 flex items-center gap-2.5 shadow-sm focus-within:border-[#1277C9] focus-within:ring-2 focus-within:ring-[#1277C9]/15 transition-all">
            <Search className="w-4 h-4 text-[#1277C9] stroke-[2.2] shrink-0" />
            <input
              type="text"
              value={featureQuery}
              onChange={(e) => setFeatureQuery(e.target.value)}
              placeholder="Cari fitur"
              aria-label="Cari fitur atau data majlis"
              className="w-full h-full text-[13.5px] font-medium text-slate-800 placeholder:text-[#1277C9]/80 focus:outline-none bg-transparent"
            />
          </div>

          <button
            type="button"
            onClick={openCustomizeFeatures}
            aria-label="Atur Fitur Beranda"
            className="h-11 rounded-full bg-[#E8F4FD] hover:bg-[#D8ECFC] border border-[#CBE4FA] pl-1.5 pr-3.5 flex items-center gap-2 text-[#1277C9] text-[12.5px] font-semibold shrink-0 shadow-xs active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
          >
            <span className="w-7 h-7 rounded-full bg-[#1277C9] text-white flex items-center justify-center shrink-0">
              <SquarePen className="w-3.5 h-3.5 stroke-[2.2]" />
            </span>
            <span>Atur Fitur</span>
          </button>
        </div>

        {/* Quick Search Results */}
        {matchingRecords.length > 0 && (
          <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
            {matchingRecords.map((res) => (
              <button
                key={res.id}
                type="button"
                onClick={() => onNavigate(res.section)}
                className="w-full px-4 py-3 text-left hover:bg-slate-50 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-800 truncate">{res.title}</p>
                  <p className="text-xs text-slate-500 truncate mt-0.5">{res.subtitle}</p>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            ))}
          </div>
        )}

        {/* Feature Grid (transparent background, 2 rows + smooth slide-down Lainnya/Tutup) */}
        <section aria-label="Menu Layanan Majlis" className="pt-1">
          {filteredTiles.length > 0 ? (() => {
            const isSearching = featureQuery.trim().length > 0;
            const hasMoreTiles = !isSearching && filteredTiles.length > 8;
            const isExpanded = isSearching || showAllFeatures;
            const primaryTiles = isSearching ? filteredTiles : filteredTiles.slice(0, 8);
            const extraTiles = isSearching ? [] : filteredTiles.slice(8);

            const renderTile = (tile: (typeof filteredTiles)[number], hidden: boolean) => (
              <button
                key={tile.id}
                type="button"
                tabIndex={hidden ? -1 : undefined}
                onClick={() => onNavigate(tile.section)}
                className="flex flex-col items-center gap-1.5 py-0.5 rounded-xl hover:bg-white/50 active:scale-[0.96] transition-all cursor-pointer"
              >
                <span className="relative w-[56px] h-[56px] rounded-[18px] bg-[#E5F1FC] flex items-center justify-center shadow-[0_1px_2px_rgba(18,119,201,0.06)]">
                  <SismaMenuIcon id={tile.id} className="w-9 h-9" />
                  {tile.badge &&
                    (tile.badge.toLowerCase() === 'baru' ? (
                      <span
                        aria-label="Baru"
                        className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#E53935] ring-2 ring-[#f0f4f8]"
                      />
                    ) : (
                      <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#E53935] text-white text-[9.5px] font-bold leading-none flex items-center justify-center tabular-nums ring-2 ring-[#f0f4f8]">
                        {tile.badge}
                      </span>
                    ))}
                </span>
                <span className="text-[10.5px] sm:text-[11px] font-medium text-[#1F2937] text-center leading-[1.25] w-full">
                  {tile.label}
                </span>
              </button>
            );

            return (
              <>
                <div className="pt-1 pb-2">
                  <div className="grid grid-cols-4 gap-x-1 gap-y-5">
                    {primaryTiles.map((tile) => renderTile(tile, false))}
                  </div>

                  {extraTiles.length > 0 && (
                    <div
                      aria-hidden={!isExpanded}
                      className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
                        isExpanded
                          ? 'grid-rows-[1fr] opacity-100'
                          : 'grid-rows-[0fr] opacity-0 pointer-events-none'
                      }`}
                    >
                      <div className="overflow-hidden">
                        <div className="grid grid-cols-4 gap-x-1 gap-y-5 pt-5 pb-1">
                          {extraTiles.map((tile) => renderTile(tile, !isExpanded))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {hasMoreTiles && (
                  <div className="mt-2 border-t border-slate-300/70">
                    <button
                      type="button"
                      onClick={() => setShowAllFeatures((prev) => !prev)}
                      aria-expanded={showAllFeatures}
                      className="w-full py-2.5 flex items-center justify-center gap-1.5 text-[12.5px] font-semibold text-[#1277C9] hover:bg-white/40 active:bg-white/60 rounded-b-xl transition-colors cursor-pointer"
                    >
                      <span>{showAllFeatures ? 'Tutup' : 'Lainnya'}</span>
                      <ChevronDown
                        className={`w-4 h-4 stroke-[2.4] transition-transform duration-300 ${
                          showAllFeatures ? 'rotate-180' : 'rotate-0'
                        }`}
                      />
                    </button>
                  </div>
                )}
              </>
            );
          })() : (
            <div className="px-4 py-6 text-center space-y-2">
              <p className="text-xs font-medium text-slate-600">
                Semua menu pintasan sedang disembunyikan.
              </p>
              <button
                type="button"
                onClick={openCustomizeFeatures}
                className="text-xs font-semibold text-[#1277C9] hover:underline cursor-pointer"
              >
                Buka Atur Fitur
              </button>
            </div>
          )}
        </section>

        {/* Compact Recent Activity Feed */}
        <section className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100">
            <h2 className="text-sm font-semibold text-[#222d32]">
              Agenda Terdekat Majlis
            </h2>
          </div>
          <div className="divide-y divide-slate-100">
            <button
              type="button"
              onClick={() => onNavigate(NavSection.KEGIATAN)}
              className="w-full px-4 py-3 text-left flex items-start gap-3 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <span className="w-9 h-9 rounded-full bg-sky-50 text-[#1277c9] flex items-center justify-center shrink-0 mt-0.5">
                <FolderArchive className="w-4 h-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-slate-800 leading-relaxed">
                  Sabtu, 2 Januari 2027: Rapat koordinasi periode VI, Tahun anggaran belanja (TAB), Perubahan spesimen, dan Bimtek Aplikasi SISma versi 2.19.1.26
                </p>
              </div>
            </button>
            {activities.slice(0, 3).map((act) => (
              <button
                key={act.id}
                type="button"
                onClick={() => onNavigate(NavSection.KEGIATAN)}
                className="w-full px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-full bg-sky-50 text-[#1277c9] flex items-center justify-center shrink-0">
                    <FolderArchive className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-800 truncate">
                      {act.title}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-mono text-[11px] text-slate-700 tabular-nums">
                    {formatIndonesianDate(act.date)}
                  </p>
                  <p className="text-[11px] font-medium text-[#1277c9] mt-0.5">
                    {act.status}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Spesial Untukmu Section (Price List Job Majelis + SISMA Highlights) */}
        <SpecialForYouSection openSignal={priceListOpenSignal} />
      </div>

      {/* Personal Member Arrears Report Modal (Only Logged-In Member Data) */}
      <Modal
        isOpen={arrearsDetailOpen}
        onClose={() => setArrearsDetailOpen(false)}
        title="Laporan Tunggakan Anggota"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <div className="p-3.5 bg-sky-50 border border-sky-200/80 rounded-sm space-y-1">
            <p className="text-xs text-slate-500">Data Akun Anggota Login</p>
            <p className="text-sm font-bold text-[#222d32]">
              {currentMember ? currentMember.name : profile.name}
            </p>
            <p className="text-xs text-slate-600">
              {currentMember
                ? `${currentMember.nia} · ${currentMember.division} · ${currentMember.email}`
                : profile.email}
            </p>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-sm flex items-center justify-between gap-3">
            <div>
              <p className="text-xs text-slate-500">Total Tunggakan Anda</p>
              <p className="text-lg font-bold text-[#222d32] font-mono tabular-nums mt-0.5">
                {formatRupiah(totalMyArrears)}
              </p>
            </div>
            <span
              className={`text-xs font-semibold ${
                totalMyArrears > 0 ? 'text-[#dd4b39]' : 'text-[#008d4c]'
              }`}
            >
              {totalMyArrears > 0 ? `${myArrears.length} Item Belum Lunas` : 'Lunas'}
            </span>
          </div>

          {myArrears.length > 0 ? (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-sm">
              {myArrears.map((item) => (
                <div
                  key={item.id}
                  className="p-3 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#222d32]">
                      {item.title}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                      {item.category} · {item.period}
                    </p>
                  </div>
                  <span className="text-xs font-bold text-[#dd4b39] font-mono tabular-nums shrink-0">
                    {formatRupiah(item.amount)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-4 text-center bg-emerald-50 border border-emerald-200 rounded-sm">
              <CheckCircle2 className="w-7 h-7 text-[#00a65a] mx-auto mb-1.5" />
              <p className="text-xs font-semibold text-[#008d4c]">
                Tidak ada tunggakan atas nama Anda.
              </p>
              <p className="text-[11px] text-slate-600 mt-0.5">
                {isArisanFuturePeriod
                  ? `Periode arisan (${arisan.periodLabel}) belum dimulai, sehingga belum dihitung sebagai tunggakan.`
                  : 'Terima kasih telah menunaikan iuran dan setoran majlis tepat waktu.'}
              </p>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            {myArrears.some((item) => item.id === 'arisan-majlis') && (
              <button
                type="button"
                onClick={() => {
                  setArrearsDetailOpen(false);
                  onNavigate(NavSection.ARISAN);
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm whitespace-nowrap"
              >
                Cek Menu Arisan
              </button>
            )}
            <button
              type="button"
              onClick={() => setArrearsDetailOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm whitespace-nowrap"
            >
              Tutup
            </button>
          </div>
        </div>
      </Modal>
      {/* Notification Inbox Modal (All Roles: Anggota, Pengurus, Admin) */}
      <NotificationBellModal
        isOpen={notificationsOpen}
        onClose={closeNotifications}
        canEdit={canEdit}
        notificationBadgeCount={notificationBadgeCount}
        bellLoading={bellLoading}
        bellFeedItems={bellFeedItems}
        onNavigate={onNavigate}
      />
      {/* Full-Screen Subpage: Atur Fitur (layout matches reference: Fitur Favorit + Fitur Utama 4-col grid cards) */}
      {customizeFeaturesOpen && (
        <div
          role="region"
          data-sisma-subpage="true"
          aria-label="Halaman Atur Fitur"
          className={`fixed inset-0 z-50 bg-[#F2F6FA] flex flex-col overflow-hidden ${
            closingCustomizePage
              ? 'animate-sisma-slide-out-right pointer-events-none'
              : 'animate-sisma-slide-in'
          }`}
        >
          <header className="bg-[#1277C9] text-white pt-[var(--safe-top)] shrink-0 shadow-xs">
            <div className="h-[54px] px-2 flex items-center justify-between max-w-2xl mx-auto">
              <button
                type="button"
                onClick={closeCustomizeFeatures}
                aria-label="Kembali ke Beranda"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-white/10 active:bg-white/20 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-5 h-5 stroke-[2.2]" />
              </button>
              <h1 className="text-[17px] font-bold tracking-tight truncate px-2">
                Atur Fitur
              </h1>
              <button
                type="button"
                onClick={() => setCustomizeInfoOpen(true)}
                aria-label="Informasi Atur Fitur"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-white/10 active:bg-white/20 transition-colors cursor-pointer"
              >
                <span className="w-7 h-7 rounded-full bg-white text-[#1277C9] flex items-center justify-center shadow-2xs">
                  <Info className="w-4 h-4 stroke-[2.5]" />
                </span>
              </button>
            </div>
          </header>

          <div className="flex-1 overflow-y-auto pb-[calc(var(--safe-bottom)+2.5rem)]">
            <div className="max-w-2xl mx-auto px-4 pt-5 pb-6 space-y-6">
              {customizeNotice && (
                <div
                  role="status"
                  className="rounded-xl bg-[#E8F4FD] border border-[#CBE4FA] px-3.5 py-2.5 text-[12px] font-medium text-[#0E5DA1]"
                >
                  {customizeNotice}
                </div>
              )}

              {/* Section: Fitur Favorit */}
              <section aria-label="Fitur Favorit" className="space-y-3">
                <div className="flex items-center justify-between px-0.5">
                  <h2 className="text-[15px] font-bold text-[#1F2937]">
                    Fitur Favorit
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomizeNotice(null);
                      setCustomizeEditMode((prev) =>
                        prev === 'favorit' ? 'none' : 'favorit'
                      );
                    }}
                    className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#1F2937] hover:text-[#1277C9] active:scale-[0.97] transition-all cursor-pointer py-1 px-1.5 rounded-lg"
                  >
                    <SquarePen className="w-4 h-4 text-[#1277C9] stroke-[2.1]" />
                    <span className={customizeEditMode === 'favorit' ? 'text-[#1277C9]' : ''}>
                      {customizeEditMode === 'favorit' ? 'Selesai' : 'Atur'}
                    </span>
                  </button>
                </div>

                {customizeEditMode === 'favorit' && (
                  <p className="text-[11.5px] text-slate-600 px-0.5 -mt-1.5">
                    Pilih hingga <strong>4 fitur</strong> untuk tampil paling atas di beranda. Ketuk ikon{' '}
                    <span className="font-semibold text-[#E53935]">−</span> untuk melepas, atau ketuk{' '}
                    <span className="font-semibold text-[#1277C9]">+</span> di Fitur Utama untuk menambahkan.
                  </p>
                )}

                <div className="bg-white/95 rounded-[22px] border border-white shadow-[0_2px_12px_rgba(15,23,42,0.04)] px-3 py-5">
                  <div className="grid grid-cols-4 gap-x-1 gap-y-5">
                    {favoriteTiles.map((tile) => {
                      const isEditingFav = customizeEditMode === 'favorit';
                      return (
                        <button
                          key={tile.id}
                          type="button"
                          onClick={() => {
                            if (isEditingFav) {
                              toggleFavoriteTile(tile.id);
                              return;
                            }
                            if (customizeEditMode === 'utama') return;
                            closeCustomizeFeatures();
                            onNavigate(tile.section);
                          }}
                          className={`flex flex-col items-center gap-2 py-0.5 rounded-xl transition-all cursor-pointer ${
                            customizeEditMode === 'utama'
                              ? 'opacity-50 cursor-default'
                              : 'hover:bg-slate-50/80 active:scale-[0.96]'
                          }`}
                        >
                          <span className="relative w-[54px] h-[54px] rounded-[16px] bg-[#F2F6FA] flex items-center justify-center shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                            <SismaMenuIcon id={tile.id} className="w-8 h-8" />
                            {isEditingFav && (
                              <span
                                aria-hidden="true"
                                className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#E53935] text-white flex items-center justify-center ring-2 ring-white shadow-2xs"
                              >
                                <Minus className="w-3 h-3 stroke-[3]" />
                              </span>
                            )}
                            {!isEditingFav && tile.badge && tile.badge.toLowerCase() === 'baru' && (
                              <span
                                aria-label="Baru"
                                className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#E53935] ring-2 ring-white"
                              />
                            )}
                          </span>
                          <span className="text-[11px] font-medium text-[#1F2937] text-center leading-[1.25] w-full line-clamp-2">
                            {tile.label}
                          </span>
                        </button>
                      );
                    })}

                    {customizeEditMode === 'favorit' &&
                      Array.from({ length: Math.max(0, 4 - favoriteTiles.length) }).map((_, idx) => (
                        <div
                          key={`empty-fav-${idx}`}
                          aria-hidden="true"
                          className="flex flex-col items-center gap-2 py-0.5"
                        >
                          <span className="w-[54px] h-[54px] rounded-[16px] border-2 border-dashed border-slate-200 bg-slate-50/60 flex items-center justify-center text-slate-300">
                            <Plus className="w-5 h-5" />
                          </span>
                          <span className="text-[10.5px] font-medium text-slate-400 text-center leading-[1.25]">
                            Kosong
                          </span>
                        </div>
                      ))}
                  </div>
                </div>
              </section>

              {/* Section: Fitur Utama */}
              <section aria-label="Fitur Utama" className="space-y-3">
                <div className="flex items-center justify-between px-0.5">
                  <h2 className="text-[15px] font-bold text-[#1F2937]">
                    Fitur Utama
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomizeNotice(null);
                      setCustomizeEditMode((prev) =>
                        prev === 'utama' ? 'none' : 'utama'
                      );
                    }}
                    className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#1F2937] hover:text-[#1277C9] active:scale-[0.97] transition-all cursor-pointer py-1 px-1.5 rounded-lg"
                  >
                    <SquarePen className="w-4 h-4 text-[#1277C9] stroke-[2.1]" />
                    <span className={customizeEditMode === 'utama' ? 'text-[#1277C9]' : ''}>
                      {customizeEditMode === 'utama' ? 'Selesai' : 'Atur'}
                    </span>
                  </button>
                </div>

                {customizeEditMode === 'utama' && (
                  <p className="text-[11.5px] text-slate-600 px-0.5 -mt-1.5">
                    Ketuk fitur untuk <strong>menampilkan</strong> atau <strong>menyembunyikan</strong> pintasan dari beranda. Fitur yang disembunyikan tetap bisa diakses lewat <strong>Cari fitur</strong>.
                  </p>
                )}

                <div className="bg-white/95 rounded-[22px] border border-white shadow-[0_2px_12px_rgba(15,23,42,0.04)] px-3 py-5">
                  <div className="grid grid-cols-4 gap-x-1 gap-y-5">
                    {mainFeatureTiles.map((tile) => {
                      const isHidden = hiddenTileIds.includes(tile.id);
                      const isEditingFav = customizeEditMode === 'favorit';
                      const isEditingMain = customizeEditMode === 'utama';
                      return (
                        <button
                          key={tile.id}
                          type="button"
                          onClick={() => {
                            if (isEditingFav) {
                              toggleFavoriteTile(tile.id);
                              return;
                            }
                            if (isEditingMain) {
                              toggleTileVisibility(tile.id);
                              return;
                            }
                            closeCustomizeFeatures();
                            onNavigate(tile.section);
                          }}
                          className={`flex flex-col items-center gap-2 py-0.5 rounded-xl hover:bg-slate-50/80 active:scale-[0.96] transition-all cursor-pointer ${
                            isHidden && !isEditingFav ? 'opacity-45' : ''
                          }`}
                        >
                          <span
                            className={`relative w-[54px] h-[54px] rounded-[16px] flex items-center justify-center shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${
                              isHidden && isEditingMain
                                ? 'bg-slate-100 border border-dashed border-slate-300'
                                : 'bg-[#F2F6FA]'
                            }`}
                          >
                            <SismaMenuIcon id={tile.id} className="w-8 h-8" />
                            {isEditingFav && (
                              <span
                                aria-hidden="true"
                                className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#1277C9] text-white flex items-center justify-center ring-2 ring-white shadow-2xs"
                              >
                                <Plus className="w-3 h-3 stroke-[3]" />
                              </span>
                            )}
                            {isEditingMain && (
                              <span
                                aria-hidden="true"
                                className={`absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full text-white flex items-center justify-center ring-2 ring-white shadow-2xs ${
                                  isHidden ? 'bg-slate-400' : 'bg-[#1277C9]'
                                }`}
                              >
                                {isHidden ? (
                                  <EyeOff className="w-2.5 h-2.5 stroke-[2.5]" />
                                ) : (
                                  <Check className="w-3 h-3 stroke-[3]" />
                                )}
                              </span>
                            )}
                            {!isEditingFav &&
                              !isEditingMain &&
                              tile.badge &&
                              tile.badge.toLowerCase() === 'baru' && (
                                <span
                                  aria-label="Baru"
                                  className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#E53935] ring-2 ring-white"
                                />
                              )}
                          </span>
                          <span className="text-[11px] font-medium text-[#1F2937] text-center leading-[1.25] w-full line-clamp-2">
                            {tile.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>

              {(hiddenTileIds.length > 0 || favoriteTileIds.length > 0) && (
                <div className="pt-1 flex justify-center">
                  <button
                    type="button"
                    onClick={resetTileVisibility}
                    className="text-xs font-semibold text-[#1277C9] hover:underline cursor-pointer py-1.5 px-3"
                  >
                    Reset ke Pengaturan Awal
                  </button>
                </div>
              )}
            </div>
          </div>

          <Modal
            isOpen={customizeInfoOpen}
            onClose={() => setCustomizeInfoOpen(false)}
            title="Tentang Atur Fitur"
          >
            <div className="space-y-3 text-xs text-slate-600 leading-relaxed">
              <p>
                <strong>Fitur Favorit</strong> menampilkan maksimal <strong>4 menu utama</strong> di baris paling atas beranda SISMA. Tekan tombol <strong>Atur</strong> di bagian Fitur Favorit untuk menambah atau melepas pilihan.
              </p>
              <p>
                <strong>Fitur Utama</strong> berisi seluruh menu layanan lainnya. Tekan tombol <strong>Atur</strong> di bagian Fitur Utama untuk menampilkan atau menyembunyikan menu dari beranda.
              </p>
              <p>
                Menu yang disembunyikan tetap bisa diakses kapan saja dari halaman ini atau melalui kolom <strong>Cari fitur</strong> di beranda.
              </p>
              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => setCustomizeInfoOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#1277C9] hover:bg-[#0e62a8] rounded-lg cursor-pointer"
                >
                  Mengerti
                </button>
              </div>
            </div>
          </Modal>
        </div>
      )}
    </div>
  );
};
