import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  BookOpen,
  CalendarCheck,
  ChevronRight,
  Coins,
  FileSpreadsheet,
  Headphones,
  Home,
  Landmark,
  LayoutGrid,
  LogOut,
  Menu,
  QrCode,
  Settings,
  ShieldCheck,
  User,
  Users,
  X,
} from 'lucide-react';
import { ActivitiesView } from './components/ActivitiesView';
import { ArisanView } from './components/ArisanView';
import { AssetsView } from './components/AssetsView';
import { DashboardView } from './components/DashboardView';
import { HelpCenterView } from './components/HelpCenterView';
import { LoginView } from './components/LoginView';
import { MajlisProfileView } from './components/MajlisProfileView';
import { MembersView } from './components/MembersView';
import { MobileHomeView } from './components/MobileHomeView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { QrisPaymentSheet } from './components/QrisPaymentSheet';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import {
  getSavedUserAvatar,
  isBroadcastRole,
  isManagerRole,
  SismaLogo,
  useIsLaptopLayout,
  UserAvatar,
} from './components/SharedUI';
import { VisitorsView } from './components/VisitorsView';
import { INITIAL_SISMA_STATE } from './data/initialData';
import { useSismaStore } from './hooks/useSismaStore';
import { NavSection } from './types/sisma';

interface NavItem {
  id: NavSection;
  label: string;
  breadcrumb: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: NavSection.BERANDA, label: 'Beranda', breadcrumb: 'Dasbor', icon: Home },
  {
    id: NavSection.KEGIATAN,
    label: 'Kegiatan & Program',
    breadcrumb: 'Kegiatan & Program',
    icon: ArrowLeftRight,
  },
  { id: NavSection.ANGGOTA, label: 'Data Anggota', breadcrumb: 'Data Anggota', icon: Users },
  { id: NavSection.ARISAN, label: 'Arisan', breadcrumb: 'Arisan', icon: Coins },
  {
    id: NavSection.LAPORAN,
    label: 'Laporan Organisasi',
    breadcrumb: 'Laporan',
    icon: FileSpreadsheet,
  },
  {
    id: NavSection.PROFIL_MAJLIS,
    label: 'Profil Majlis',
    breadcrumb: 'Profil & Sejarah Majlis',
    icon: Landmark,
  },
  {
    id: NavSection.PENGATURAN,
    label: 'Pengaturan Akun',
    breadcrumb: 'Pengaturan Akun',
    icon: Settings,
  },
];

export default function App() {
  const {
    state,
    updateProfile,
    addActivity,
    updateActivity,
    deleteActivity,
    addMember,
    updateMember,
    deleteMember,
    addAsset,
    updateAsset,
    deleteAsset,
    addVisitor,
    updateVisitor,
    deleteVisitor,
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
    resetAllData,
  } = useSismaStore();

  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    try {
      return localStorage.getItem('sisma_hijratulfata_auth') === 'true';
    } catch {
      return false;
    }
  });
  const [activeSection, setActiveSection] = useState<NavSection>(NavSection.BERANDA);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [quickSheetOpen, setQuickSheetOpen] = useState(false);
  const [qrisSheetOpen, setQrisSheetOpen] = useState(false);
  const isLaptop = useIsLaptopLayout();

  // Keep refs in sync for the browser/phone back-button (popstate) listener
  const activeSectionRef = useRef<NavSection>(activeSection);
  const quickSheetOpenRef = useRef<boolean>(quickSheetOpen);
  const qrisSheetOpenRef = useRef<boolean>(qrisSheetOpen);
  const hasPushedSubpageRef = useRef<boolean>(false);

  useEffect(() => {
    activeSectionRef.current = activeSection;
  }, [activeSection]);

  useEffect(() => {
    quickSheetOpenRef.current = quickSheetOpen;
  }, [quickSheetOpen]);

  useEffect(() => {
    qrisSheetOpenRef.current = qrisSheetOpen;
  }, [qrisSheetOpen]);

  useEffect(() => {
    if (!isAuthenticated) {
      hasPushedSubpageRef.current = false;
      return;
    }

    try {
      window.history.replaceState({ sismaSection: activeSectionRef.current }, '');
    } catch {
      // Ignore history API restrictions in sandboxed frames
    }

    const handlePopState = () => {
      if (qrisSheetOpenRef.current) {
        setQrisSheetOpen(false);
        try {
          window.history.pushState({ sismaSection: activeSectionRef.current }, '');
        } catch {
          // ignore
        }
        return;
      }

      if (quickSheetOpenRef.current) {
        setQuickSheetOpen(false);
        try {
          window.history.pushState({ sismaSection: activeSectionRef.current }, '');
        } catch {
          // ignore
        }
        return;
      }

      if (activeSectionRef.current !== NavSection.BERANDA) {
        hasPushedSubpageRef.current = false;
        setActiveSection(NavSection.BERANDA);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [isAuthenticated]);

  const currentNav =
    activeSection === NavSection.BANTUAN
      ? {
          id: NavSection.BANTUAN,
          label: 'Pusat Bantuan',
          breadcrumb: 'Pusat Bantuan',
          icon: Headphones,
        }
      : activeSection === NavSection.DIVISI_ASET
      ? {
          id: NavSection.DIVISI_ASET,
          label: 'Inventaris',
          breadcrumb: 'Inventaris',
          icon: BookOpen,
        }
      : NAV_ITEMS.find((n) => n.id === activeSection) ?? NAV_ITEMS[0];

  const handleLogin = (loginEmail?: string) => {
    if (loginEmail && loginEmail.trim()) {
      const normalized = loginEmail.trim().toLowerCase();
      const matchedMember = state.members.find(
        (m) => m.email.trim().toLowerCase() === normalized
      );
      if (matchedMember) {
        const savedAvatar = getSavedUserAvatar(matchedMember.email);
        updateProfile({
          ...state.profile,
          name: matchedMember.name,
          email: matchedMember.email,
          role: matchedMember.position,
          avatarUrl:
            savedAvatar ??
            (matchedMember.id === 'AGT-001'
              ? INITIAL_SISMA_STATE.profile.avatarUrl
              : ''),
        });
      } else if (normalized === 'admin@hijratulfata.org') {
        const savedAvatar = getSavedUserAvatar(INITIAL_SISMA_STATE.profile.email);
        updateProfile({
          ...state.profile,
          name: INITIAL_SISMA_STATE.profile.name,
          email: INITIAL_SISMA_STATE.profile.email,
          role: INITIAL_SISMA_STATE.profile.role,
          avatarUrl: savedAvatar ?? INITIAL_SISMA_STATE.profile.avatarUrl,
        });
      } else {
        const localName = loginEmail.split('@')[0]?.replace(/[._-]+/g, ' ').trim();
        const savedAvatar = getSavedUserAvatar(loginEmail.trim());
        updateProfile({
          ...state.profile,
          name: localName || state.profile.name,
          email: loginEmail.trim(),
          role: 'Anggota',
          avatarUrl: savedAvatar ?? '',
        });
      }
    }
    try {
      localStorage.setItem('sisma_hijratulfata_auth', 'true');
    } catch {
      // ignore storage errors
    }
    setActiveSection(NavSection.BERANDA);
    setIsAuthenticated(true);
    window.scrollTo({ top: 0 });
  };

  const handleLogout = () => {
    try {
      localStorage.removeItem('sisma_hijratulfata_auth');
    } catch {
      // ignore storage errors
    }
    setQuickSheetOpen(false);
    setIsAuthenticated(false);
    window.scrollTo({ top: 0 });
  };

  const handleSelectNav = (id: NavSection) => {
    setQuickSheetOpen(false);
    setQrisSheetOpen(false);

    if (id === NavSection.BERANDA) {
      if (activeSectionRef.current !== NavSection.BERANDA && hasPushedSubpageRef.current) {
        hasPushedSubpageRef.current = false;
        setActiveSection(NavSection.BERANDA);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        try {
          window.history.back();
        } catch {
          // ignore
        }
        return;
      }
      setActiveSection(NavSection.BERANDA);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    try {
      if (!hasPushedSubpageRef.current) {
        window.history.pushState({ sismaSection: id }, '');
        hasPushedSubpageRef.current = true;
      } else {
        window.history.replaceState({ sismaSection: id }, '');
      }
    } catch {
      // ignore
    }

    setActiveSection(id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleRegisterMember = (data: {
    name: string;
    email: string;
    phone: string;
    division: string;
  }) => {
    const normalize = (value: string) =>
      value.trim().replace(/\s+/g, ' ').toLowerCase();
    const existingMember = state.members.find(
      (m) => normalize(m.name) === normalize(data.name)
    );

    if (existingMember) {
      updateMember({
        ...existingMember,
        email: data.email,
        phone: data.phone ? data.phone : existingMember.phone,
      });
    } else {
      const today = new Date().toISOString().slice(0, 10);
      const year = today.slice(0, 4);
      const nextNum = String(state.members.length + 1).padStart(3, '0');
      addMember({
        nia: `HF.${year}.${nextNum}`,
        name: data.name,
        division: data.division,
        position: 'Anggota Majlis',
        phone: data.phone || '-',
        email: data.email,
        joinedAt: today,
        status: 'Aktif',
      });
    }

    updateProfile({
      ...state.profile,
      name: existingMember ? existingMember.name : data.name,
      email: data.email,
      role: 'Anggota Majlis',
    });
    handleLogin();
  };

  if (!isAuthenticated) {
    return (
      <LoginView
        profile={state.profile}
        activities={state.activities}
        members={state.members}
        arisan={state.arisan}
        visitors={state.visitors}
        onLoginSuccess={handleLogin}
        onAddQuickVisitor={addVisitor}
        onRegisterMember={handleRegisterMember}
      />
    );
  }

  const effectiveRole = (() => {
    const emailNorm = state.profile.email.trim().toLowerCase();
    if (emailNorm === 'admin@hijratulfata.org') {
      return state.profile.role || 'Admin Majlis';
    }
    const matched = state.members.find(
      (m) => m.email.trim().toLowerCase() === emailNorm
    );
    if (matched) return matched.position;
    return 'Anggota';
  })();

  const renderModuleContent = (isMobileView: boolean) => {
    const canEdit = isManagerRole(effectiveRole);
    const canBroadcast = isBroadcastRole(effectiveRole);

    switch (activeSection) {
      case NavSection.BERANDA:
        return isMobileView ? (
          <MobileHomeView
            profile={state.profile}
            activities={state.activities}
            members={state.members}
            arisan={state.arisan}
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
            onAdd={addAsset}
            onUpdate={updateAsset}
            onDelete={deleteAsset}
          />
        );
      case NavSection.ANGGOTA:
        return (
          <MembersView
            members={state.members}
            canEdit={canEdit}
            paymentSubmissions={state.paymentSubmissions || []}
            reviewerName={state.profile.name}
            onAdd={addMember}
            onUpdate={updateMember}
            onDelete={deleteMember}
            onApprovePayment={approveQrisPayment}
            onRejectPayment={rejectQrisPayment}
            onDeletePayment={deleteQrisPayment}
          />
        );
      case NavSection.ARISAN:
        return (
          <ArisanView
            arisan={state.arisan}
            members={state.members}
            canEdit={canEdit}
            onBack={() => handleSelectNav(NavSection.BERANDA)}
            onAddParticipant={addArisanParticipant}
            onTogglePaid={toggleArisanPaid}
            onToggleMonthlyCheck={toggleArisanMonthlyCheck}
            onDeleteParticipant={deleteArisanParticipant}
            onAddExpense={addArisanExpense}
            onDeleteExpense={deleteArisanExpense}
            onUpdateConfig={updateArisanConfig}
            onStartNextRound={startNextArisanRound}
            onResetCycle={resetArisanCycle}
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
      case NavSection.PENGATURAN:
        return (
          <SettingsView
            profile={state.profile}
            canEdit={canEdit}
            canBroadcast={canBroadcast}
            onUpdateProfile={updateProfile}
            onResetAllData={resetAllData}
            onLogout={handleLogout}
          />
        );
      case NavSection.BANTUAN:
        return (
          <HelpCenterView
            profile={state.profile}
            canEdit={canEdit}
            onNavigate={handleSelectNav}
          />
        );
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#ecf0f5] text-[#222d32]">
      {isLaptop ? (
        <>
          {/* ================= LAPTOP & DESKTOP SHELL ================= */}
          <header className="no-print flex h-[50px] bg-[#0f72c3] text-white items-center shrink-0 sticky top-0 z-30 shadow-xs">
            <div
              className={`h-full bg-[#0c5da1] flex items-center justify-center transition-all duration-200 shrink-0 ${
                sidebarCollapsed ? 'w-16 px-2' : 'w-[230px] px-4'
              }`}
            >
              <button
                type="button"
                onClick={() => handleSelectNav(NavSection.BERANDA)}
                aria-label="Beranda SISMA"
                className="flex items-center justify-center shrink-0 focus-visible:outline-none rounded-xl focus-visible:ring-2 focus-visible:ring-white/70"
              >
                <SismaLogo sizeClass={sidebarCollapsed ? 'w-9 h-9' : 'w-10 h-10'} />
              </button>
            </div>

            <div className="flex-1 flex items-center justify-between px-4 h-full min-w-0">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setSidebarCollapsed((prev) => !prev)}
                  aria-label="Alihkan bilah navigasi"
                  className="p-2 rounded-sm hover:bg-[#0c5da1] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 shrink-0"
                >
                  <Menu className="w-5 h-5" />
                </button>
                <span className="text-xs text-white/85 truncate">
                  {state.profile.organizationName}
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <PWAInstallButton variant="header" />
                <button
                  type="button"
                  onClick={() => handleSelectNav(NavSection.PENGATURAN)}
                  className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-sm hover:bg-[#0c5da1] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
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
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm hover:bg-[#0c5da1] text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Keluar</span>
                </button>
              </div>
            </div>
          </header>

          <div className="flex flex-1 relative">
        <aside
          className={`no-print bg-[#222d32] text-[#b8c7ce] shrink-0 transition-all duration-200 flex flex-col ${
            sidebarCollapsed ? 'w-16' : 'w-[230px]'
          }`}
        >
          <div
            className={`p-3.5 flex items-center gap-3 border-b border-white/5 ${
              sidebarCollapsed ? 'justify-center px-2' : ''
            }`}
          >
            <UserAvatar
              src={state.profile.avatarUrl}
              name={state.profile.name}
              sizeClass="w-10 h-10"
            />
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white truncate">
                  {state.profile.name}
                </p>
                <p className="flex items-center gap-1 text-xs text-[#b8c7ce] truncate mt-0.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#00a65a] shrink-0" />
                  <span className="truncate">{state.profile.role}</span>
                </p>
              </div>
            )}
          </div>

          {!sidebarCollapsed && (
            <div className="px-4 py-2.5 bg-[#1a2226] text-[11px] font-semibold tracking-wider text-[#4b646f] uppercase">
              Menu
            </div>
          )}

          <nav className="flex-1 py-1.5 space-y-0.5" aria-label="Menu Utama SISMA">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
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
                      isActive ? 'text-[#0f72c3]' : 'text-[#8aa4af]'
                    }`}
                  />
                  {!sidebarCollapsed && (
                    <span className="truncate flex-1">{item.label}</span>
                  )}
                  {!sidebarCollapsed &&
                    item.id === NavSection.ANGGOTA &&
                    isManagerRole(effectiveRole) &&
                    (state.paymentSubmissions || []).some((p) => p.status === 'Menunggu') && (
                      <span className="px-1.5 py-0.5 text-[10px] font-bold bg-[#dd4b39] text-white rounded-sm tabular-nums">
                        {(state.paymentSubmissions || []).filter((p) => p.status === 'Menunggu').length}
                      </span>
                    )}
                </button>
              );
            })}
          </nav>
        </aside>

        <main className="flex-1 min-w-0 flex flex-col">
          <div className="no-print px-6 pt-5 pb-3 flex items-center justify-between gap-2">
            <h1 className="text-2xl font-normal text-[#222d32] tracking-tight">
              {currentNav.label}
            </h1>
            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-1.5 text-xs text-slate-600"
            >
              <button
                type="button"
                onClick={() => handleSelectNav(NavSection.BERANDA)}
                className="inline-flex items-center gap-1 font-medium text-[#222d32] hover:text-[#0f72c3] transition-colors"
              >
                <Home className="w-3.5 h-3.5" />
                <span>Beranda</span>
              </button>
              <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              <span className="text-slate-500">{currentNav.breadcrumb}</span>
            </nav>
          </div>

          <div className="px-6 pb-8 flex-1">{renderModuleContent(false)}</div>
        </main>
      </div>
        </>
      ) : (
        <>
          {/* ================= MOBILE & TABLET TOUCH SHELL ================= */}
          <div className="flex-1 flex flex-col bg-[#ecf0f5]">
        {activeSection !== NavSection.BERANDA && activeSection !== NavSection.ARISAN && (
          <header className="no-print sticky top-0 z-30 pt-safe-bar bg-gradient-to-b from-[#0f74c7] to-[#0f72c3] text-white px-2 shadow-xs">
            <div className="max-w-2xl mx-auto h-[52px] flex items-center justify-between">
              <button
                type="button"
                onClick={() => handleSelectNav(NavSection.BERANDA)}
                aria-label="Kembali ke Beranda"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-[#0c5da1] transition-colors"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h1 className="text-base font-semibold truncate px-2">
                {currentNav.label}
              </h1>
              {activeSection === NavSection.BANTUAN ? (
                <span className="min-h-[44px] min-w-[44px]" aria-hidden="true" />
              ) : (
                <button
                  type="button"
                  onClick={() => setQuickSheetOpen(true)}
                  aria-label="Menu layanan majlis"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-[#0c5da1] transition-colors"
                >
                  <LayoutGrid className="w-5 h-5" />
                </button>
              )}
            </div>
          </header>
        )}

        {activeSection === NavSection.BERANDA || activeSection === NavSection.ARISAN ? (
          renderModuleContent(true)
        ) : (
          <div className="px-3.5 py-4 pb-24 flex-1 max-w-2xl mx-auto w-full">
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
                ? 'text-[#0f72c3] font-semibold'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <Home className="w-5 h-5" />
            <span className="text-[10px] tracking-tight">Beranda</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectNav(NavSection.ANGGOTA)}
            className={`relative min-h-[44px] bg-white flex flex-col items-center justify-center gap-0.5 transition-colors ${
              activeSection === NavSection.ANGGOTA
                ? 'text-[#0f72c3] font-semibold'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <div className="relative">
              <Users className="w-5 h-5" />
              {isManagerRole(effectiveRole) &&
                (state.paymentSubmissions || []).some((p) => p.status === 'Menunggu') && (
                  <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-[#dd4b39] text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                    {(state.paymentSubmissions || []).filter((p) => p.status === 'Menunggu').length}
                  </span>
                )}
            </div>
            <span className="text-[10px] tracking-tight">Anggota</span>
          </button>

          {/* Elevated Center Bayar (QRIS) Button (White) */}
          <div className="flex flex-col items-center justify-center bg-white">
            <button
              type="button"
              onClick={() => setQrisSheetOpen(true)}
              aria-label="Buka pembayaran QRIS"
              className="w-13 h-13 -mt-6 rounded-full bg-white text-[#0f72c3] border border-slate-200 shadow-md ring-4 ring-white flex items-center justify-center active:scale-95 transition-transform"
            >
              <QrCode className="w-6 h-6" />
            </button>
            <span className="text-[10px] font-medium text-[#0f72c3] mt-0.5">
              Bayar
            </span>
          </div>

          <button
            type="button"
            onClick={() => handleSelectNav(NavSection.KEGIATAN)}
            className={`min-h-[44px] bg-white flex flex-col items-center justify-center gap-0.5 transition-colors ${
              activeSection === NavSection.KEGIATAN
                ? 'text-[#0f72c3] font-semibold'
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
                ? 'text-[#0f72c3] font-semibold'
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

              <div className="mt-3 divide-y divide-slate-100">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectNav(item.id)}
                      className={`w-full min-h-[52px] flex items-center justify-between gap-3 py-2.5 px-2 rounded-xl transition-colors text-left ${
                        isActive ? 'bg-sky-50 text-[#0f72c3]' : 'hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isActive
                              ? 'bg-[#0f72c3] text-white'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                        </span>
                        <span className="text-sm font-medium truncate">
                          {item.label}
                        </span>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                    </button>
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
      <OfflineIndicator />
    </div>
  );
}
