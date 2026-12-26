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
  Music,
  Package,
  QrCode,
  Receipt,
  ScrollText,
  Search,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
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
              label: 'SK Pengurus',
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
              label: 'SK Pengurus',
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

  return (
    <div className="min-h-[100dvh] bg-[#f0f4f8] pb-24">
      {/* Pinned Solid Blue SISMA Header (Tetap di atas saat halaman discroll) */}
      <div
        className={`sticky top-0 z-30 overflow-hidden bg-[#1277C9] text-white pt-safe-hero pb-4 px-4 transition-shadow duration-300 ${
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

        <div className="relative z-10 mt-3 max-w-xl mx-auto flex items-center text-xs text-white">
          <p className="font-medium truncate">{profile.organizationName}</p>
        </div>
      </div>

      {/* Seamless blue continuation strip tucked behind the overlapping Saldo card */}
      <div aria-hidden="true" className="h-16 bg-[#1277C9]" />

      {/* Overlapping Main Card: Saldo Keuangan Majlis + Quick Actions */}
      <div className="relative z-10 -mt-14 px-4 max-w-xl mx-auto space-y-4 animate-sisma-page-enter">
        <div className="bg-white rounded-2xl shadow-md border border-slate-200/80 overflow-hidden">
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
              <p className="text-2xl font-bold tracking-tight text-white font-mono tabular-nums">
                {formatRupiah(financeSummary.netBalance)}
              </p>
            </div>

            <button
              type="button"
              onClick={() => onNavigate(NavSection.KEUANGAN)}
              className="mt-2.5 w-full grid grid-cols-2 gap-2 pt-2 border-t border-white/15 text-[11px] text-left rounded-md hover:bg-white/5 transition-colors cursor-pointer"
              title="Lihat rincian pemasukan & pengeluaran di menu Keuangan"
            >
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
            </button>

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
                <span className="w-11 h-11 rounded-xl bg-sky-50 text-[#0e62a8] flex items-center justify-center">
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
              <span className="w-11 h-11 rounded-xl bg-sky-50 text-[#1277c9] flex items-center justify-center">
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

            {canEdit && (
              <button
                type="button"
                onClick={() => onNavigate(NavSection.SEKRETARIS)}
                className="flex flex-col items-center gap-1.5 py-1.5 rounded-xl hover:bg-slate-50 active:scale-[0.98] transition-all cursor-pointer"
              >
                <span className="w-11 h-11 rounded-xl bg-indigo-50 text-[#1277c9] flex items-center justify-center">
                  <FileText className="w-5 h-5" />
                </span>
                <span className="text-[10px] font-medium text-slate-700 leading-tight text-center">
                  Sekretaris
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Search Input */}
        <div className="bg-white rounded-xl border border-slate-200/90 px-3.5 min-h-[44px] flex items-center gap-2.5 shadow-2xs focus-within:border-[#1277c9]">
          <Search className="w-4 h-4 text-[#1277c9] shrink-0" />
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
    </div>
  );
};
