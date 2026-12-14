import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Bell,
  CalendarCheck,
  CheckCircle2,
  Coins,
  FileText,
  FolderArchive,
  Headphones,
  Landmark,
  LogOut,
  Package,
  Receipt,
  ScrollText,
  Search,
  Users,
  Wallet,
} from 'lucide-react';
import { formatIndonesianDate, formatRupiah, Modal, SismaLogo } from './SharedUI';
import {
  ActivityRecord,
  AdminProfile,
  ArisanState,
  BendaharaUtamaRecord,
  MemberRecord,
  MemberReminderNotification,
  NavSection,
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
  canEdit?: boolean;
  notificationBadgeCount?: number;
  onNavigate: (section: NavSection) => void;
  onLogout: () => void;
}

type DayPhase = 'morning' | 'day' | 'afternoon' | 'night';

interface TimePhaseInfo {
  phase: DayPhase;
  greeting: string;
  defaultWeather: string;
  headerGradient: string;
  statusBarColor: string;
}

interface LiveWeatherInfo {
  tempC: number;
  label: string;
  code: number;
}

function getTimePhaseInfo(date: Date): TimePhaseInfo {
  const hour = date.getHours();
  const phase: DayPhase =
    hour >= 4 && hour < 11
      ? 'morning'
      : hour >= 11 && hour < 15
        ? 'day'
        : hour >= 15 && hour < 18
          ? 'afternoon'
          : 'night';

  if (phase === 'morning') {
    return {
      phase: 'morning',
      greeting: 'Selamat Pagi,',
      defaultWeather: 'Cerah Pagi',
      headerGradient: 'from-[#0f74c7] via-[#1379cc] to-[#2b90e0]',
      statusBarColor: '#0f74c7',
    };
  }
  if (phase === 'day') {
    return {
      phase: 'day',
      greeting: 'Selamat Siang,',
      defaultWeather: 'Cerah Siang',
      headerGradient: 'from-[#0d6bb8] via-[#1379cc] to-[#3498eb]',
      statusBarColor: '#0d6bb8',
    };
  }
  if (phase === 'afternoon') {
    return {
      phase: 'afternoon',
      greeting: 'Selamat Sore,',
      defaultWeather: 'Teduh Sore',
      headerGradient: 'from-[#164e87] via-[#3b6ea5] to-[#f0935b]',
      statusBarColor: '#164e87',
    };
  }
  return {
    phase: 'night',
    greeting: 'Selamat Malam,',
    defaultWeather: 'Malam Tenang',
    headerGradient: 'from-[#083b6e] via-[#0c5699] to-[#0f72c3]',
    statusBarColor: '#083b6e',
  };
}

function describeWmoCode(code: number, phase: DayPhase): string {
  if (code === 0) {
    if (phase === 'night') return 'Malam Cerah';
    if (phase === 'morning') return 'Cerah Pagi';
    if (phase === 'day') return 'Cerah Siang';
    return 'Cerah Sore';
  }
  if (code >= 1 && code <= 3) return 'Cerah Berawan';
  if (code === 45 || code === 48) return 'Berkabut';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'Hujan';
  if (code >= 95) return 'Hujan Petir';
  return 'Berawan';
}

interface PersonalArrearItem {
  id: string;
  title: string;
  category: string;
  period: string;
  amount: number;
  targetSection: NavSection;
}

const ARISAN_MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

function getActiveArisanMonthKey(periodLabel: string): string {
  const now = new Date();
  let monthIdx = now.getMonth();
  for (let i = 0; i < ARISAN_MONTH_NAMES.length; i += 1) {
    if (new RegExp(`\\b${ARISAN_MONTH_NAMES[i]}\\b`, 'i').test(periodLabel)) {
      monthIdx = i;
      break;
    }
  }
  const yearMatch = periodLabel.match(/\b(20\d{2})\b/);
  const year = yearMatch ? parseInt(yearMatch[1], 10) : now.getFullYear();
  return `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
}

interface BroadcastAnnouncementItem {
  id: string;
  title: string;
  body: string;
  sender?: string;
  createdAt: string;
}

interface BellFeedItem {
  id: string;
  category: string;
  title: string;
  body: string;
  createdAt: string;
  sender?: string;
  targetSection?: NavSection;
  isUnread: boolean;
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

export const MobileHomeView: React.FC<MobileHomeViewProps> = ({
  profile,
  activities,
  members,
  arisan,
  bendaharaUtamaRecords = [],
  paymentSubmissions = [],
  supportTickets = [],
  canEdit = false,
  notificationBadgeCount = 0,
  onNavigate,
  onLogout,
}) => {
  const activeArisanMonthKey = useMemo(
    () => getActiveArisanMonthKey(arisan.periodLabel),
    [arisan.periodLabel]
  );

  const financeSummary = useMemo(() => {
    const unit = arisan.contributionAmount || 20000;
    let paidArisanCount = 0;
    let arisanIncome = 0;
    for (const p of arisan.participants) {
      const checks = p.monthlyChecks?.[activeArisanMonthKey];
      const filled = checks
        ? checks.filter(Boolean).length
        : !p.monthlyChecks && p.paid
          ? 2
          : 0;
      if (filled === 2) paidArisanCount += 1;
      arisanIncome += Math.round((filled * unit) / 2);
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
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [bellLoading, setBellLoading] = useState(false);
  const [announcements, setAnnouncements] = useState<BroadcastAnnouncementItem[]>([]);
  const [personalReminders, setPersonalReminders] = useState<MemberReminderNotification[]>([]);
  const bellStorageKey = useMemo(() => {
    const keyPart = (profile.email || profile.name || 'user')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9@._-]+/g, '_');
    return `sisma_bell_last_seen_${keyPart}`;
  }, [profile.email, profile.name]);
  const [lastSeenBellTs, setLastSeenBellTs] = useState<number>(() => {
    try {
      const keyPart = (profile.email || profile.name || 'user')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9@._-]+/g, '_');
      const raw = localStorage.getItem(`sisma_bell_last_seen_${keyPart}`);
      const parsed = raw ? Number(raw) : 0;
      return Number.isFinite(parsed) ? parsed : 0;
    } catch {
      return 0;
    }
  });
  const [now, setNow] = useState<Date>(() => new Date());
  const [liveWeather, setLiveWeather] = useState<LiveWeatherInfo | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(bellStorageKey);
      const parsed = raw ? Number(raw) : 0;
      setLastSeenBellTs(Number.isFinite(parsed) ? parsed : 0);
    } catch {
      setLastSeenBellTs(0);
    }
  }, [bellStorageKey]);

  const fetchBellInbox = React.useCallback(async (showSpinner = false) => {
    if (showSpinner) setBellLoading(true);
    try {
      const params = new URLSearchParams({
        email: profile.email || '',
        name: profile.name || '',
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
          setAnnouncements(annJson.announcements.slice(0, 20));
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
  }, [profile.email, profile.name]);

  useEffect(() => {
    void fetchBellInbox(false);
    const timer = window.setInterval(() => {
      void fetchBellInbox(false);
    }, 20_000);
    const onRefresh = () => {
      void fetchBellInbox(false);
    };
    window.addEventListener('sisma:announcement', onRefresh);
    window.addEventListener('sisma:member-reminder', onRefresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('sisma:announcement', onRefresh);
      window.removeEventListener('sisma:member-reminder', onRefresh);
    };
  }, [fetchBellInbox]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 15000);
    return () => window.clearInterval(timer);
  }, []);

  const timeInfo = useMemo(() => getTimePhaseInfo(now), [now]);

  // Blend mobile status bar seamlessly with the active time-of-day hero gradient
  useEffect(() => {
    const color = timeInfo.statusBarColor;
    const applyColor = (nextColor: string, restoreRoot = false) => {
      let themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
      if (!themeMeta) {
        themeMeta = document.createElement('meta');
        themeMeta.name = 'theme-color';
        document.head.appendChild(themeMeta);
      }
      themeMeta.setAttribute('content', nextColor);

      const navMeta = document.querySelector<HTMLMetaElement>(
        'meta[name="msapplication-navbutton-color"]'
      );
      if (navMeta) {
        navMeta.setAttribute('content', nextColor);
      }

      if (restoreRoot || window.innerWidth >= 1280) {
        document.documentElement.style.backgroundColor = '';
      } else {
        document.documentElement.style.backgroundColor = nextColor;
      }
    };

    applyColor(color);

    const handleResize = () => applyColor(color);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      applyColor('#0f74c7', true);
    };
  }, [timeInfo.statusBarColor]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    let cancelled = false;
    const controller = new AbortController();

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        if (cancelled) return;
        try {
          const { latitude, longitude } = pos.coords;
          const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude.toFixed(
            4
          )}&longitude=${longitude.toFixed(
            4
          )}&current=temperature_2m,weather_code&timezone=auto`;
          const res = await fetch(url, { signal: controller.signal });
          if (!res.ok) return;
          const json = (await res.json()) as {
            current?: { temperature_2m?: number; weather_code?: number };
          };
          if (
            !cancelled &&
            typeof json.current?.temperature_2m === 'number' &&
            typeof json.current?.weather_code === 'number'
          ) {
            setLiveWeather({
              tempC: Math.round(json.current.temperature_2m),
              code: json.current.weather_code,
              label: describeWmoCode(json.current.weather_code, timeInfo.phase),
            });
          }
        } catch {
          // Silently keep time-of-day sky status
        }
      },
      () => {
        // Geolocation declined or unavailable; keep time-of-day sky status
      },
      { timeout: 4000, maximumAge: 600000 }
    );

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [timeInfo.phase]);

  const currentMember = useMemo(() => {
    const emailLower = profile.email.trim().toLowerCase();
    const byEmail = members.find(
      (m) => m.email.trim().toLowerCase() === emailLower
    );
    if (byEmail) return byEmail;
    const nameLower = profile.name.trim().toLowerCase();
    return members.find((m) => m.name.trim().toLowerCase() === nameLower) ?? null;
  }, [members, profile.email, profile.name]);

  const bellFeedItems = useMemo<BellFeedItem[]>(() => {
    const items: BellFeedItem[] = [];

    for (const ann of announcements) {
      const createdMs = Date.parse(ann.createdAt);
      items.push({
        id: `ann-${ann.id}`,
        category: 'Pengumuman Majlis',
        title: ann.title,
        body: ann.body,
        createdAt: ann.createdAt,
        sender: ann.sender,
        isUnread: Number.isFinite(createdMs) ? createdMs > lastSeenBellTs : false,
      });
    }

    for (const rem of personalReminders) {
      const createdMs = Date.parse(rem.createdAt);
      items.push({
        id: `rem-${rem.id}`,
        category: 'Pengingat Pribadi',
        title: rem.title,
        body: rem.body,
        createdAt: rem.createdAt,
        sender: rem.sender,
        targetSection: NavSection.KEUANGAN,
        isUnread: Number.isFinite(createdMs) ? createdMs > lastSeenBellTs : false,
      });
    }

    if (!canEdit) {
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
        const tsMs = Date.parse(tsIso);
        const statusText =
          p.status === 'Disetujui'
            ? `Pembayaran QRIS sebesar ${formatRupiah(p.amount)} telah disetujui${p.reviewedBy ? ` oleh ${p.reviewedBy}` : ''}.`
            : p.status === 'Ditolak'
              ? `Pembayaran QRIS sebesar ${formatRupiah(p.amount)} ditolak. Silakan cek riwayat mutasi.`
              : `Pengajuan pembayaran QRIS sebesar ${formatRupiah(p.amount)} sedang menunggu verifikasi pengurus.`;
        items.push({
          id: `pay-${p.id}`,
          category: `Pembayaran QRIS (${p.status})`,
          title: `Setoran ${formatRupiah(p.amount)}`,
          body: statusText,
          createdAt: tsIso,
          targetSection: NavSection.KEUANGAN,
          isUnread:
            p.status !== 'Menunggu' && Number.isFinite(tsMs) ? tsMs > lastSeenBellTs : false,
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
        const tsMs = Date.parse(tsIso);
        items.push({
          id: `tkt-${t.id}`,
          category: `Pengaduan (${t.status})`,
          title: t.title,
          body: t.adminReply
            ? `Tanggapan ${t.repliedBy || 'Pengurus'}: ${t.adminReply}`
            : t.description,
          createdAt: tsIso,
          targetSection: NavSection.BANTUAN,
          isUnread:
            Boolean(t.adminReply) && Number.isFinite(tsMs) ? tsMs > lastSeenBellTs : false,
        });
      }
    }

    return items
      .sort((a, b) => {
        const ta = Date.parse(a.createdAt);
        const tb = Date.parse(b.createdAt);
        return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
      })
      .slice(0, 30);
  }, [
    announcements,
    personalReminders,
    lastSeenBellTs,
    canEdit,
    profile.email,
    profile.name,
    currentMember,
    paymentSubmissions,
    supportTickets,
  ]);

  const unreadFeedCount = useMemo(
    () => bellFeedItems.filter((item) => item.isUnread).length,
    [bellFeedItems]
  );

  const bellBadgeCount = (canEdit ? notificationBadgeCount : 0) + unreadFeedCount;

  const handleOpenNotifications = () => {
    setNotificationsOpen(true);
    const nowTs = Date.now();
    setLastSeenBellTs(nowTs);
    try {
      localStorage.setItem(bellStorageKey, String(nowTs));
    } catch {
      // ignore storage quota errors
    }
    void fetchBellInbox(true);
  };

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
    if (arisanParticipant) {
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
  }, [currentMember, arisan, activeArisanMonthKey]);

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
    () => [
      ...(canEdit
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
          ]
        : []),
      {
        id: 'sk-pengurus',
        label: 'SK Pengurus',
        icon: ScrollText,
        tint: 'bg-violet-50 text-[#7c3aed]',
        section: NavSection.SK_PENGURUS,
        badge: 'Baru',
      },
      ...(canEdit
        ? [
            {
              id: 'kegiatan',
              label: 'Kegiatan',
              icon: CalendarCheck,
              tint: 'bg-sky-50 text-[#0c5da1]',
              section: NavSection.KEGIATAN,
            },
          ]
        : [
            {
              id: 'rutinan',
              label: 'Rutinan Maulid',
              icon: CalendarCheck,
              tint: 'bg-sky-50 text-[#0c5da1]',
              section: NavSection.KEGIATAN,
            },
          ]),
      {
        id: 'anggota',
        label: 'Data Anggota',
        icon: Users,
        tint: 'bg-indigo-50 text-[#6366f1]',
        section: NavSection.ANGGOTA,
      },
      ...(canEdit
        ? [
            {
              id: 'sekretaris',
              label: 'Sekretaris',
              icon: FileText,
              tint: 'bg-sky-50 text-[#0f72c3]',
              section: NavSection.SEKRETARIS,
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
          ]
        : []),
      {
        id: 'inventaris',
        label: 'Inventaris',
        icon: Package,
        tint: 'bg-amber-50 text-[#f39c12]',
        section: NavSection.DIVISI_ASET,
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
    [canEdit, notificationBadgeCount]
  );

  const filteredTiles = useMemo(() => {
    const q = featureQuery.trim().toLowerCase();
    if (!q) return featureTiles;
    return featureTiles.filter((t) => t.label.toLowerCase().includes(q));
  }, [featureTiles, featureQuery]);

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

  const renderWeatherIcon = () => {
    const isRain =
      liveWeather &&
      ((liveWeather.code >= 51 && liveWeather.code <= 67) || liveWeather.code >= 80);
    const isCloudy =
      liveWeather && liveWeather.code >= 1 && liveWeather.code <= 48;

    if (isRain) {
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0 drop-shadow-xs" aria-hidden="true">
          <path
            d="M7 15h9.5a3.5 3.5 0 0 0 .4-6.98A5 5 0 0 0 7.2 7.2 4 4 0 0 0 7 15Z"
            fill="#ffffff"
          />
          <path
            d="M8.5 17.5 7.5 20M12.5 17.5 11.5 20M16.5 17.5 15.5 20"
            stroke="#bae6fd"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );
    }

    if (isCloudy) {
      return timeInfo.phase === 'night' ? (
        <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0 drop-shadow-xs" aria-hidden="true">
          <path
            d="M15.5 4.5a5.5 5.5 0 1 0 5 7.8 4.4 4.4 0 1 1-5-7.8Z"
            fill="#fef08a"
          />
          <path
            d="M6.5 19h10a3 3 0 0 0 .3-5.98 4.3 4.3 0 0 0-8.3-.7A3.4 3.4 0 0 0 6.5 19Z"
            fill="#ffffff"
          />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0 drop-shadow-xs" aria-hidden="true">
          <circle cx="15" cy="8.5" r="4" fill="#fde047" />
          <path
            d="M6.5 19h10a3 3 0 0 0 .3-5.98 4.3 4.3 0 0 0-8.3-.7A3.4 3.4 0 0 0 6.5 19Z"
            fill="#ffffff"
          />
        </svg>
      );
    }

    if (timeInfo.phase === 'morning') {
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0 drop-shadow-xs" aria-hidden="true">
          <path
            d="M12 3.5v2M6.2 6l1.4 1.4M17.8 6l-1.4 1.4"
            stroke="#fde047"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <path d="M7 14a5 5 0 0 1 10 0Z" fill="#fde047" />
          <path
            d="M4.5 17.5h15M7 20h10"
            stroke="#ffffff"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );
    }

    if (timeInfo.phase === 'day') {
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0 drop-shadow-xs" aria-hidden="true">
          <circle cx="12" cy="12" r="4.8" fill="#fde047" />
          <path
            d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6"
            stroke="#fef08a"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );
    }

    if (timeInfo.phase === 'afternoon') {
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0 drop-shadow-xs" aria-hidden="true">
          <circle cx="15" cy="8.5" r="4.2" fill="#fbbf24" />
          <path
            d="M6.2 19h10.3a3 3 0 0 0 .3-5.98 4.3 4.3 0 0 0-8.3-.7A3.4 3.4 0 0 0 6.2 19Z"
            fill="#ffffff"
          />
        </svg>
      );
    }

    return (
      <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0 drop-shadow-xs" aria-hidden="true">
        <path
          d="M14.5 4.2a6.8 6.8 0 1 0 5.3 11.1 5.4 5.4 0 1 1-5.3-11.1Z"
          fill="#fef08a"
        />
        <path
          d="M17.5 5l.5 1.3 1.3.5-1.3.5-.5 1.3-.5-1.3-1.3-.5 1.3-.5.5-1.3Z"
          fill="#ffffff"
        />
      </svg>
    );
  };

  const weatherText = liveWeather
    ? `${liveWeather.tempC}°C · ${liveWeather.label}`
    : timeInfo.defaultWeather;

  return (
    <div className="min-h-screen bg-[#f0f4f8] pb-24">
      {/* Time-of-Day Aware SISMA Sky Header */}
      <div
        className={`relative overflow-hidden bg-gradient-to-b ${timeInfo.headerGradient} text-white pt-safe-hero pb-32 px-4 transition-colors duration-500`}
      >
        {/* Pagi: Matahari | Siang: Matahari & Awan | Sore: Matahari Terbenam | Malam: Bulan & Bintang */}
        {timeInfo.phase === 'morning' && (
          <svg
            aria-hidden="true"
            viewBox="0 0 360 140"
            className="absolute inset-x-0 top-[var(--safe-top)] bottom-0 w-full h-full pointer-events-none select-none"
            preserveAspectRatio="xMidYMid slice"
          >
            <circle cx="235" cy="54" r="36" fill="#fef08a" opacity="0.16" />
            <circle cx="235" cy="54" r="24" fill="#fef08a" opacity="0.28" />
            <circle cx="235" cy="54" r="15" fill="#fde047" />
            <g stroke="#fef08a" strokeWidth="2.4" strokeLinecap="round" opacity="0.8">
              <line x1="235" y1="26" x2="235" y2="18" />
              <line x1="235" y1="82" x2="235" y2="90" />
              <line x1="207" y1="54" x2="199" y2="54" />
              <line x1="263" y1="54" x2="271" y2="54" />
              <line x1="215" y1="34" x2="209" y2="28" />
              <line x1="255" y1="74" x2="261" y2="80" />
              <line x1="255" y1="34" x2="261" y2="28" />
              <line x1="215" y1="74" x2="209" y2="80" />
            </g>
          </svg>
        )}

        {timeInfo.phase === 'day' && (
          <svg
            aria-hidden="true"
            viewBox="0 0 360 140"
            className="absolute inset-x-0 top-[var(--safe-top)] bottom-0 w-full h-full pointer-events-none select-none"
            preserveAspectRatio="xMidYMid slice"
          >
            {/* Bright Sun */}
            <circle cx="238" cy="40" r="26" fill="#fef08a" opacity="0.22" />
            <circle cx="238" cy="40" r="15" fill="#fde047" />
            {/* Crisp Daytime Clouds */}
            <path
              d="M150 68h46a8.5 8.5 0 0 0 1-16.9A12.5 12.5 0 0 0 173 47a10 10 0 0 0-23 21Z"
              fill="#ffffff"
              opacity="0.72"
            />
            <path
              d="M224 64h44a7.5 7.5 0 0 0 .8-14.9 11 11 0 0 0-21.4-2.8A8.8 8.8 0 0 0 224 64Z"
              fill="#ffffff"
              opacity="0.82"
            />
            <path
              d="M78 86h38a6.5 6.5 0 0 0 .6-13 9.5 9.5 0 0 0-18.4-2.4A7.5 7.5 0 0 0 78 86Z"
              fill="#ffffff"
              opacity="0.45"
            />
          </svg>
        )}

        {timeInfo.phase === 'afternoon' && (
          <svg
            aria-hidden="true"
            viewBox="0 0 360 140"
            className="absolute inset-x-0 top-[var(--safe-top)] bottom-0 w-full h-full pointer-events-none select-none"
            preserveAspectRatio="xMidYMid slice"
          >
            {/* Warm Sunset Horizon Glow positioned cleanly above the overlapping card */}
            <ellipse cx="228" cy="84" rx="125" ry="40" fill="#fdba74" opacity="0.34" />
            <circle cx="228" cy="82" r="36" fill="#fb923c" opacity="0.36" />
            {/* Setting Sun clipped smoothly at the horizon line */}
            <defs>
              <clipPath id="sisma-sunset-clip">
                <rect x="0" y="0" width="360" height="82" />
              </clipPath>
            </defs>
            <g clipPath="url(#sisma-sunset-clip)">
              <circle cx="228" cy="82" r="23" fill="#fde047" />
              <circle cx="228" cy="86" r="23" fill="#f97316" opacity="0.48" />
            </g>
            {/* Warm Horizon & Golden Reflection Streaks */}
            <line x1="20" y1="82" x2="340" y2="82" stroke="#fed7aa" strokeWidth="1.6" opacity="0.72" />
            <line x1="188" y1="88" x2="268" y2="88" stroke="#fef08a" strokeWidth="2.2" strokeLinecap="round" opacity="0.65" />
            <line x1="204" y1="94" x2="252" y2="94" stroke="#fed7aa" strokeWidth="1.6" strokeLinecap="round" opacity="0.48" />
            {/* Soft Dusk Clouds */}
            <path
              d="M122 58h40a6.8 6.8 0 0 0 .7-13.5A10 10 0 0 0 143 41a7.8 7.8 0 0 0-21 17Z"
              fill="#fed7aa"
              opacity="0.52"
            />
            <path
              d="M266 52h32a5.5 5.5 0 0 0 .6-10.9A8 8 0 0 0 283 38a6.2 6.2 0 0 0-17 14Z"
              fill="#ffedd5"
              opacity="0.42"
            />
          </svg>
        )}

        {timeInfo.phase === 'night' && (
          <svg
            aria-hidden="true"
            viewBox="0 0 360 140"
            className="absolute inset-x-0 top-[var(--safe-top)] bottom-0 w-full h-full pointer-events-none select-none"
            preserveAspectRatio="xMidYMid slice"
          >
            {/* Soft Moon Halo */}
            <circle cx="232" cy="46" r="26" fill="#fef08a" opacity="0.12" />
            {/* Crescent Moon */}
            <path
              d="M236 28a17 17 0 1 0 14.5 25.5A13.5 13.5 0 1 1 236 28Z"
              fill="#fef08a"
            />
            {/* Sparkling 4-point Stars */}
            <path
              d="M172 28l1.4 4.2 4.2 1.4-4.2 1.4-1.4 4.2-1.4-4.2-4.2-1.4 4.2-1.4 1.4-4.2Z"
              fill="#ffffff"
              opacity="0.92"
            />
            <path
              d="M274 52l1.2 3.4 3.4 1.2-3.4 1.2-1.2 3.4-1.2-3.4-3.4-1.2 3.4-1.2 1.2-3.4Z"
              fill="#fef9c3"
              opacity="0.9"
            />
            <path
              d="M120 68l1 2.8 2.8 1-2.8 1-1 2.8-1-2.8-2.8-1 2.8-1 1-2.8Z"
              fill="#ffffff"
              opacity="0.82"
            />
            <path
              d="M204 78l1 2.8 2.8 1-2.8 1-1 2.8-1-2.8-2.8-1 2.8-1 1-2.8Z"
              fill="#fef9c3"
              opacity="0.78"
            />
            {/* Twinkling Star Dots */}
            <circle cx="88" cy="44" r="1.4" fill="#ffffff" opacity="0.7" />
            <circle cx="144" cy="48" r="1.7" fill="#ffffff" opacity="0.85" />
            <circle cx="196" cy="20" r="1.4" fill="#fef9c3" opacity="0.85" />
            <circle cx="268" cy="24" r="1.6" fill="#ffffff" opacity="0.8" />
            <circle cx="298" cy="36" r="1.3" fill="#ffffff" opacity="0.7" />
            <circle cx="256" cy="82" r="1.5" fill="#ffffff" opacity="0.75" />
            <circle cx="160" cy="88" r="1.3" fill="#fef9c3" opacity="0.65" />
            <circle cx="62" cy="74" r="1.3" fill="#ffffff" opacity="0.6" />
          </svg>
        )}

        <div className="relative z-10 max-w-xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <SismaLogo sizeClass="w-10 h-10" />
            <div className="min-w-0">
              <p className="text-[11px] text-white/95 leading-tight">{timeInfo.greeting}</p>
              <p className="text-sm font-semibold text-white truncate">{profile.name}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleOpenNotifications}
              aria-label="Notifikasi"
              title="Notifikasi"
              className="relative w-8 h-8 flex items-center justify-center rounded-full bg-black/20 hover:bg-black/30 text-white transition-colors cursor-pointer active:scale-95"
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
              className="w-8 h-8 flex items-center justify-center rounded-full bg-black/20 hover:bg-black/30 text-white transition-colors cursor-pointer"
            >
              <Headphones className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Logout dari akun"
              title="Logout"
              className="w-8 h-8 flex items-center justify-center rounded-full bg-black/20 hover:bg-black/30 text-white transition-colors cursor-pointer active:scale-95"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="relative z-10 mt-3 max-w-xl mx-auto flex items-center justify-between gap-3 text-xs text-white">
          <p className="font-medium truncate drop-shadow-2xs">{profile.organizationName}</p>
          <div
            className="inline-flex items-center shrink-0"
            title={weatherText}
            aria-label={weatherText}
          >
            {renderWeatherIcon()}
          </div>
        </div>
      </div>

      {/* Overlapping Main Card: Saldo Keuangan Majlis + Quick Actions */}
      <div className="relative z-20 -mt-16 px-4 max-w-xl mx-auto space-y-4">
        <div className="bg-white rounded-2xl shadow-md border border-slate-200/80 overflow-hidden">
          {/* Kartu Saldo Keuangan (Diambil langsung dari data menu Keuangan) */}
          <div className="m-2.5 p-4 rounded-xl bg-gradient-to-br from-[#0c5da1] to-[#083b6e] text-white">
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
              <p className="text-2xl font-bold tracking-tight text-white font-mono tabular-nums">
                {formatRupiah(financeSummary.netBalance)}
              </p>
            </div>

            <div className="mt-2.5 grid grid-cols-2 gap-2 pt-2 border-t border-white/15 text-[11px]">
              <div>
                <p className="text-emerald-200">Pemasukan</p>
                <p className="font-semibold font-mono tabular-nums text-white">
                  {formatRupiah(financeSummary.totalIncome)}
                </p>
              </div>
              <div>
                <p className="text-amber-200">Pengeluaran</p>
                <p className="font-semibold font-mono tabular-nums text-white">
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
                    {totalMyArrears > 0 ? formatRupiah(totalMyArrears) : 'Rp 0 (Lunas)'}
                  </p>
                </div>
                <span className="text-[11px] font-medium text-white/90 shrink-0">
                  Rincian &rarr;
                </span>
              </button>
            )}

          </div>

          {/* Quick Action Tiles (above Search Input) */}
          <div className="grid grid-cols-4 gap-1 px-2 pt-1 pb-3.5">
            {!canEdit && (
              <button
                type="button"
                onClick={() => onNavigate(NavSection.SK_PENGURUS)}
                className="flex flex-col items-center gap-1.5 py-1.5 rounded-xl hover:bg-slate-50 active:scale-[0.98] transition-all cursor-pointer"
              >
                <span className="relative w-11 h-11 rounded-xl bg-violet-50 text-[#7c3aed] flex items-center justify-center">
                  <ScrollText className="w-5 h-5" />
                  <span className="absolute -top-1.5 -right-2 px-1 py-0.5 rounded-sm bg-[#dd4b39] text-white text-[8px] font-bold leading-none tracking-wide uppercase shadow-xs">
                    Baru
                  </span>
                </span>
                <span className="text-[10px] font-medium text-slate-700 leading-tight text-center">
                  SK Pengurus
                </span>
              </button>
            )}

            {!canEdit && (
              <button
                type="button"
                onClick={() => onNavigate(NavSection.KEGIATAN)}
                className="flex flex-col items-center gap-1.5 py-1.5 rounded-xl hover:bg-slate-50 active:scale-[0.98] transition-all cursor-pointer"
              >
                <span className="w-11 h-11 rounded-xl bg-sky-50 text-[#0c5da1] flex items-center justify-center">
                  <CalendarCheck className="w-5 h-5" />
                </span>
                <span className="text-[10px] font-medium text-slate-700 leading-tight text-center">
                  Kegiatan
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onNavigate(NavSection.ARISAN)}
              className="flex flex-col items-center gap-1.5 py-1.5 rounded-xl hover:bg-slate-50 active:scale-[0.98] transition-all cursor-pointer"
            >
              <span className="w-11 h-11 rounded-xl bg-sky-50 text-[#0f72c3] flex items-center justify-center">
                <Coins className="w-5 h-5" />
              </span>
              <span className="text-[10px] font-medium text-slate-700 leading-tight text-center">
                Arisan
              </span>
            </button>

            {!canEdit && (
              <button
                type="button"
                onClick={() => onNavigate(NavSection.BANTUAN)}
                className="flex flex-col items-center gap-1.5 py-1.5 rounded-xl hover:bg-slate-50 active:scale-[0.98] transition-all cursor-pointer"
              >
                <span className="w-11 h-11 rounded-xl bg-cyan-50 text-[#1379cc] flex items-center justify-center">
                  <Headphones className="w-5 h-5" />
                </span>
                <span className="text-[10px] font-medium text-slate-700 leading-tight text-center">
                  Pusat Bantuan
                </span>
              </button>
            )}

            {canEdit && (
              <button
                type="button"
                onClick={() => onNavigate(NavSection.SEKRETARIS)}
                className="flex flex-col items-center gap-1.5 py-1.5 rounded-xl hover:bg-slate-50 active:scale-[0.98] transition-all cursor-pointer"
              >
                <span className="w-11 h-11 rounded-xl bg-indigo-50 text-[#0f72c3] flex items-center justify-center">
                  <FileText className="w-5 h-5" />
                </span>
                <span className="text-[10px] font-medium text-slate-700 leading-tight text-center">
                  Sekretaris
                </span>
              </button>
            )}

            {canEdit && (
              <button
                type="button"
                onClick={() => onNavigate(NavSection.BENDAHARA_UTAMA)}
                className="flex flex-col items-center gap-1.5 py-1.5 rounded-xl hover:bg-slate-50 active:scale-[0.98] transition-all cursor-pointer"
              >
                <span className="w-11 h-11 rounded-xl bg-teal-50 text-[#0f766e] flex items-center justify-center">
                  <Wallet className="w-5 h-5" />
                </span>
                <span className="text-[10px] font-medium text-slate-700 leading-tight text-center">
                  Bendahara Utama
                </span>
              </button>
            )}

            {canEdit && (
              <button
                type="button"
                onClick={() => onNavigate(NavSection.BENDAHARA_KEGIATAN)}
                className="flex flex-col items-center gap-1.5 py-1.5 rounded-xl hover:bg-slate-50 active:scale-[0.98] transition-all cursor-pointer"
              >
                <span className="w-11 h-11 rounded-xl bg-emerald-50 text-[#008d4c] flex items-center justify-center">
                  <Wallet className="w-5 h-5" />
                </span>
                <span className="text-[10px] font-medium text-slate-700 leading-tight text-center">
                  Bendahara Kegiatan
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Search Input */}
        <div className="bg-white rounded-xl border border-slate-200/90 px-3.5 min-h-[44px] flex items-center gap-2.5 shadow-2xs focus-within:border-[#0f72c3]">
          <Search className="w-4 h-4 text-[#0f72c3] shrink-0" />
          <input
            type="text"
            value={featureQuery}
            onChange={(e) => setFeatureQuery(e.target.value)}
            placeholder="Cari menu, kegiatan, atau jamaah..."
            aria-label="Cari fitur atau data majlis"
            className="w-full py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none bg-transparent"
          />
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

        {/* Feature Grid */}
        <section aria-label="Menu Layanan Majlis">
          <div className="grid grid-cols-4 gap-x-2 gap-y-4 pt-1">
            {filteredTiles.map((tile) => {
              const Icon = tile.icon;
              return (
                <button
                  key={tile.id}
                  type="button"
                  onClick={() => onNavigate(tile.section)}
                  className="flex flex-col items-center gap-1.5 py-1 rounded-xl hover:bg-white/70 active:scale-[0.97] transition-all"
                >
                  <span
                    className={`relative w-12 h-12 rounded-2xl ${tile.tint} flex items-center justify-center shadow-2xs border border-black/5`}
                  >
                    <Icon className="w-5 h-5" />
                    {tile.badge && (
                      <span className="absolute -top-1.5 -right-2 px-1.5 py-0.5 rounded-sm bg-[#dd4b39] text-white text-[9px] font-bold leading-none tracking-wide uppercase shadow-xs">
                        {tile.badge}
                      </span>
                    )}
                  </span>
                  <span className="text-[11px] font-medium text-slate-700 text-center leading-tight px-0.5">
                    {tile.label}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Compact Recent Activity Feed */}
        <section className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100">
            <h2 className="text-sm font-semibold text-[#222d32]">
              Agenda Terdekat Majlis
            </h2>
          </div>
          <div className="divide-y divide-slate-100">
            {activities.slice(0, 3).map((act) => (
              <button
                key={act.id}
                type="button"
                onClick={() => onNavigate(NavSection.KEGIATAN)}
                className="w-full px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-full bg-sky-50 text-[#0f72c3] flex items-center justify-center shrink-0">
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
                  <p className="text-[11px] font-medium text-[#0f72c3] mt-0.5">
                    {act.status}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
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
                Terima kasih telah menunaikan iuran dan setoran majlis tepat waktu.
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
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-sm whitespace-nowrap"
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
      <Modal
        isOpen={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        title="Pusat Notifikasi"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-3.5">
          {canEdit && (
            <div className="p-3.5 rounded-sm bg-sky-50 border border-sky-200/80 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#0c5da1]">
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
                  setNotificationsOpen(false);
                  onNavigate(NavSection.PEMBERITAHUAN);
                }}
                className="px-3 py-2 text-[11px] font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-sm shrink-0 cursor-pointer"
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
                  className={`p-3 space-y-1 ${
                    item.isUnread ? 'bg-sky-50/60' : 'bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="font-semibold text-[#0c5da1]">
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
                          setNotificationsOpen(false);
                          onNavigate(item.targetSection!);
                        }}
                        className="text-[11px] font-semibold text-[#0f72c3] hover:underline cursor-pointer"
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
              onClick={() => setNotificationsOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm cursor-pointer"
            >
              Tutup
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
