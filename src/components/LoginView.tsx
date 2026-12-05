import React, { useMemo, useState } from 'react';
import {
  CalendarCheck,
  CheckCircle2,
  Coins,
  Eye,
  EyeOff,
  Fingerprint,
  Info,
  Lock,
  Mail,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { ORGANIZATION_DIVISIONS } from '../data/initialData';
import {
  ActivityRecord,
  AdminProfile,
  ArisanState,
  MemberRecord,
  VisitorRecord,
} from '../types/sisma';
import {
  formatIndonesianDate,
  formatRupiah,
  Modal,
  SismaLogo,
  useIsLaptopLayout,
} from './SharedUI';

interface LoginViewProps {
  profile: AdminProfile;
  activities: ActivityRecord[];
  members: MemberRecord[];
  arisan: ArisanState;
  visitors: VisitorRecord[];
  onLoginSuccess: (loginEmail?: string) => void;
  onAddQuickVisitor: (item: Omit<VisitorRecord, 'id'>) => void;
  onRegisterMember: (data: {
    name: string;
    email: string;
    phone: string;
    division: string;
  }) => void;
}

type FastPreviewType = 'jadwal' | 'anggota' | 'arisan' | 'tamu' | null;

export const LoginView: React.FC<LoginViewProps> = ({
  profile,
  activities,
  members,
  arisan,
  visitors,
  onLoginSuccess,
  onAddQuickVisitor,
  onRegisterMember,
}) => {
  const [email, setEmail] = useState(profile.email);
  const [password, setPassword] = useState('hijratulfata');
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState('');
  const isLaptop = useIsLaptopLayout();

  const [mobileLoginModalOpen, setMobileLoginModalOpen] = useState(false);
  const [registerModalOpen, setRegisterModalOpen] = useState(false);
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regDivision, setRegDivision] = useState<string>(ORGANIZATION_DIVISIONS[0]);
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [registerError, setRegisterError] = useState('');

  const normalizeName = (value: string) =>
    value.trim().replace(/\s+/g, ' ').toLowerCase();

  const matchedMemberByName = useMemo(() => {
    const normalized = normalizeName(regName);
    if (!normalized) return null;
    return members.find((m) => normalizeName(m.name) === normalized) ?? null;
  }, [members, regName]);

  const effectiveRegDivision = matchedMemberByName?.division || regDivision;

  const [biometricOpen, setBiometricOpen] = useState(false);
  const [biometricVerified, setBiometricVerified] = useState(false);
  const [fastInfoOpen, setFastInfoOpen] = useState(false);
  const [fastPreview, setFastPreview] = useState<FastPreviewType>(null);

  // Quick guestbook form inside Fast Menu
  const [guestName, setGuestName] = useState('');
  const [guestOrigin, setGuestOrigin] = useState('');
  const [guestPurpose, setGuestPurpose] = useState('');
  const [guestSaved, setGuestSaved] = useState(false);

  const handleLoginSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || password.trim().length < 4) {
      setLoginError('Masukkan email dan kata sandi minimal 4 karakter.');
      return;
    }
    setLoginError('');
    setMobileLoginModalOpen(false);
    onLoginSuccess(email.trim());
  };

  const openRegisterModal = () => {
    setRegisterError('');
    setRegPassword('');
    setRegConfirmPassword('');
    setShowRegPassword(false);
    setRegisterModalOpen(true);
  };

  const handleRegisterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!regName.trim() || !regEmail.trim()) {
      setRegisterError('Nama lengkap dan email wajib diisi.');
      return;
    }
    if (regPassword.trim().length < 4) {
      setRegisterError('Kata sandi minimal 4 karakter.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setRegisterError('Konfirmasi kata sandi tidak cocok.');
      return;
    }
    setRegisterError('');
    setRegisterModalOpen(false);
    onRegisterMember({
      name: matchedMemberByName ? matchedMemberByName.name : regName.trim().toUpperCase(),
      email: regEmail.trim(),
      phone: regPhone.trim(),
      division: effectiveRegDivision,
    });
  };

  const handleBiometricLogin = () => {
    setBiometricVerified(false);
    setBiometricOpen(true);
    window.setTimeout(() => {
      setBiometricVerified(true);
      window.setTimeout(() => {
        setBiometricOpen(false);
        onLoginSuccess(email.trim() || profile.email);
      }, 550);
    }, 650);
  };

  const handleQuickGuestSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!guestName.trim() || !guestPurpose.trim()) return;
    const now = new Date();
    onAddQuickVisitor({
      visitorName: guestName.trim(),
      origin: guestOrigin.trim() || 'Jamaah / Umum',
      purpose: guestPurpose.trim(),
      hostName: profile.name,
      visitDate: now.toISOString().slice(0, 10),
      checkInTime: `${String(now.getHours()).padStart(2, '0')}:${String(
        now.getMinutes()
      ).padStart(2, '0')}`,
      category: 'Tamu Eksternal',
    });
    setGuestName('');
    setGuestOrigin('');
    setGuestPurpose('');
    setGuestSaved(true);
    window.setTimeout(() => setGuestSaved(false), 3000);
  };

  const arisanPaidCount = arisan.participants.filter((p) => p.paid).length;

  const fastMenuItems = [
    {
      id: 'jadwal' as const,
      label: 'Jadwal',
      icon: CalendarCheck,
      tint: 'bg-sky-50 text-[#367fa9]',
    },
    {
      id: 'anggota' as const,
      label: 'Anggota',
      icon: Users,
      tint: 'bg-emerald-50 text-[#00a65a]',
    },
    {
      id: 'arisan' as const,
      label: 'Arisan',
      icon: Coins,
      tint: 'bg-amber-50 text-[#d97706]',
    },
    {
      id: 'tamu' as const,
      label: 'Buku Tamu',
      icon: UserCheck,
      tint: 'bg-cyan-50 text-[#0097bc]',
    },
  ];

  // Shared friendly vector illustration modeled on the uploaded login layout
  const renderWelcomeIllustration = () => (
    <svg
      viewBox="0 0 320 175"
      className="w-full max-w-[300px] h-auto mx-auto select-none"
      aria-hidden="true"
    >
      {/* Soft floating clouds/stars */}
      <circle cx="48" cy="36" r="2.5" fill="#ffffff" opacity="0.65" />
      <circle cx="272" cy="44" r="2.5" fill="#ffffff" opacity="0.65" />
      <path
        d="M158 14l1.8 4.2 4.2 1.8-4.2 1.8-1.8 4.2-1.8-4.2-4.2-1.8 4.2-1.8 1.8-4.2Z"
        fill="#fde047"
      />

      {/* Floating rounded service cards (Majlis themed) */}
      <g transform="translate(36 62) rotate(-8)">
        <rect width="34" height="34" rx="9" fill="#ffffff" opacity="0.95" />
        <rect x="8" y="9" width="18" height="14" rx="2.5" fill="#e0f2fe" />
        <path d="M11 14h12M11 18h8" stroke="#367fa9" strokeWidth="2" strokeLinecap="round" />
      </g>
      <g transform="translate(88 26) rotate(-12)">
        <rect width="38" height="38" rx="10" fill="#ffffff" opacity="0.95" />
        <circle cx="19" cy="17" r="7" fill="#d1fae5" />
        <path d="M15 17l3 3 5-5" stroke="#00a65a" strokeWidth="2.2" fill="none" strokeLinecap="round" />
      </g>
      <g transform="translate(194 24) rotate(10)">
        <rect width="36" height="36" rx="10" fill="#ffffff" opacity="0.95" />
        <circle cx="18" cy="18" r="8" fill="#fef3c7" />
        <circle cx="18" cy="18" r="4" fill="#f59e0b" />
      </g>
      <g transform="translate(248 64) rotate(8)">
        <rect width="34" height="34" rx="9" fill="#ffffff" opacity="0.95" />
        <path d="M10 22c0-4 3.5-6 7-6s7 2 7 6" fill="#bae6fd" />
        <circle cx="17" cy="12" r="3.5" fill="#3c8dbc" />
      </g>

      {/* Stylized Foliage Left & Right */}
      <path
        d="M42 162c6-20 18-32 30-36-4 14-8 26-14 36H42Z"
        fill="#5fb3d9"
        opacity="0.7"
      />
      <path
        d="M278 162c-6-20-18-32-30-36 4 14 8 26 14 36h16Z"
        fill="#5fb3d9"
        opacity="0.7"
      />

      {/* Left Character (Pengurus Putri / Jamaah) */}
      <g>
        <path d="M84 166c2-24 14-36 30-36s26 12 28 36H84Z" fill="#00a65a" />
        <path d="M92 166c2-18 10-28 22-28s18 10 20 28H92Z" fill="#e0f2fe" opacity="0.35" />
        {/* Hijab / Hair */}
        <path d="M96 98c0-13 9-22 20-22s20 9 20 22v28H96V98Z" fill="#1e293b" />
        {/* Face */}
        <circle cx="116" cy="99" r="12" fill="#f8cbb2" />
        <circle cx="112" cy="98" r="1.4" fill="#1e293b" />
        <circle cx="120" cy="98" r="1.4" fill="#1e293b" />
        <path d="M113 104c2 2 5 2 7 0" stroke="#c2593f" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      </g>

      {/* Right Character (Pengurus Putra) */}
      <g>
        <path d="M174 166c2-25 14-38 31-38s28 13 30 38h-61Z" fill="#f39c12" />
        <path d="M196 128l9 14 9-14" fill="#ffffff" opacity="0.85" />
        {/* Peci & Hair */}
        <circle cx="203" cy="96" r="13" fill="#f8cbb2" />
        <path d="M190 92c0-9 6-14 13-14s13 5 13 14h-26Z" fill="#1e293b" />
        {/* Peci */}
        <rect x="192" y="75" width="22" height="10" rx="3" fill="#222d32" />
        <circle cx="199" cy="96" r="1.4" fill="#1e293b" />
        <circle cx="207" cy="96" r="1.4" fill="#1e293b" />
        <path d="M200 102c2 2 5 2 7 0" stroke="#c2593f" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      </g>

      {/* Center Smartphone with SISMA Brand */}
      <g transform="translate(132 104) rotate(-8)">
        <rect width="50" height="72" rx="9" fill="#1e293b" />
        <rect x="3" y="4" width="44" height="64" rx="6" fill="#ffffff" />
        <rect x="11" y="18" width="28" height="28" rx="7" fill="#2070a4" />
        <text
          x="25"
          y="31"
          textAnchor="middle"
          fill="#ffffff"
          fontSize="10"
          fontWeight="800"
          fontFamily="sans-serif"
        >
          SIS
        </text>
        <text
          x="25"
          y="41"
          textAnchor="middle"
          fill="#f97316"
          fontSize="9"
          fontWeight="800"
          fontFamily="sans-serif"
        >
          ma
        </text>
      </g>
    </svg>
  );

  return (
    <div className="min-h-screen bg-[#ecf0f5] text-[#222d32]">
      {!isLaptop ? (
        /* ================= MOBILE & TABLET LOGIN VIEW ================= */
        <div className="min-h-screen flex flex-col bg-white">
        {/* Top Blue Hero with Curved Bottom */}
        <div className="relative bg-gradient-to-b from-[#367fa9] via-[#3c8dbc] to-[#2e7bb0] text-white pt-safe-login pb-10 px-6 flex flex-col items-center overflow-hidden">
          <SismaLogo sizeClass="w-14 h-14" />
          <h1 className="mt-4 text-xl font-bold tracking-tight text-center">
            Hai, Selamat Datang!
          </h1>
          <p className="mt-1 text-xs text-white/90 text-center">
            {profile.organizationName}
          </p>

          <div className="mt-4 w-full">{renderWelcomeIllustration()}</div>

          {/* White Curved Divider */}
          <svg
            aria-hidden="true"
            viewBox="0 0 400 32"
            className="absolute bottom-0 left-0 right-0 w-full h-7 pointer-events-none"
            preserveAspectRatio="none"
          >
            <path d="M0,12 Q200,34 400,12 L400,32 L0,32 Z" fill="#ffffff" />
          </svg>
        </div>

        {/* Bottom White Section: Fast Menu + Login Actions */}
        <div className="flex-1 bg-white px-6 pt-3 pb-7 w-full max-w-md mx-auto flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-center gap-1.5">
              <h2 className="text-sm font-semibold text-[#367fa9]">Fast Menu</h2>
              <button
                type="button"
                onClick={() => setFastInfoOpen((prev) => !prev)}
                aria-label="Informasi Fast Menu"
                className="p-1 text-[#3c8dbc] hover:text-[#367fa9] rounded-full"
              >
                <Info className="w-4 h-4" />
              </button>
            </div>

            {fastInfoOpen && (
              <p className="mt-2 text-xs text-center text-slate-600 bg-sky-50 border border-sky-100 rounded-lg px-3 py-2">
                Akses cepat melihat jadwal majlis, jumlah anggota, putaran arisan, atau isi buku tamu tanpa perlu masuk terlebih dahulu.
              </p>
            )}

            <div className="mt-5 grid grid-cols-4 gap-2">
              {fastMenuItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setFastPreview(item.id)}
                    className="flex flex-col items-center gap-2 py-1.5 rounded-xl hover:bg-slate-50 active:scale-95 transition-all"
                  >
                    <span
                      className={`w-12 h-12 rounded-2xl ${item.tint} flex items-center justify-center shadow-2xs border border-black/5`}
                    >
                      <Icon className="w-5 h-5" />
                    </span>
                    <span className="text-[11px] font-medium text-slate-700 text-center leading-tight">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Primary Login CTA + Quick Biometric Button + Quick Admin & Member + Register */}
          <div className="mt-5 space-y-2">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setLoginError('');
                  setMobileLoginModalOpen(true);
                }}
                className="flex-1 h-12 rounded-xl bg-[#3c8dbc] hover:bg-[#367fa9] text-white text-sm font-semibold shadow-sm active:scale-[0.99] transition-all whitespace-nowrap"
              >
                Login
              </button>
              <button
                type="button"
                onClick={handleBiometricLogin}
                aria-label="Masuk Cepat Sidik Jari"
                className="w-12 h-12 rounded-xl bg-[#3c8dbc] hover:bg-[#367fa9] text-white flex items-center justify-center shadow-sm active:scale-95 transition-all shrink-0"
              >
                <Fingerprint className="w-6 h-6" />
              </button>
            </div>

              <button
                type="button"
                onClick={openRegisterModal}
              className="w-full h-11 rounded-xl border border-[#3c8dbc] bg-white hover:bg-sky-50 text-[#367fa9] text-sm font-semibold flex items-center justify-center gap-2 active:scale-[0.99] transition-all whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4 shrink-0" />
              <span>Register</span>
            </button>
          </div>
        </div>
      </div>
      ) : (
      /* ================= LAPTOP & DESKTOP LOGIN VIEW ================= */
      <div className="flex min-h-screen items-center justify-center p-6 xl:p-8 bg-[#ecf0f5]">
        <div className="w-full max-w-4xl xl:max-w-5xl bg-white rounded-2xl shadow-md border border-slate-200/90 overflow-hidden grid grid-cols-12">
          {/* Left Blue Welcome Column */}
          <div className="col-span-6 bg-gradient-to-b from-[#367fa9] via-[#3c8dbc] to-[#2e7bb0] text-white p-10 flex flex-col justify-between">
            <div className="flex items-center gap-3">
              <SismaLogo sizeClass="w-12 h-12" />
              <div>
                <p className="text-xs text-white/85 uppercase tracking-wider font-medium">
                  Sistem Informasi Majlis
                </p>
                <h2 className="text-base font-bold text-white leading-snug">
                  {profile.organizationName}
                </h2>
              </div>
            </div>

            <div className="my-6 text-center">
              <h1 className="text-2xl font-bold tracking-tight">
                Hai, Selamat Datang!
              </h1>
              <p className="mt-1.5 text-sm text-white/90">
                Kelola jadwal maulid & ta&apos;lim, data anggota, arisan, inventaris, dan buku tamu dalam satu sistem.
              </p>
              <div className="mt-6">{renderWelcomeIllustration()}</div>
            </div>

            <div className="pt-4 border-t border-white/15">
              <p className="text-xs font-semibold text-white/90 mb-3">
                Fast Menu Informasi Majlis
              </p>
              <div className="grid grid-cols-4 gap-2">
                {fastMenuItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setFastPreview(item.id)}
                      className="flex flex-col items-center gap-1.5 p-2 rounded-xl bg-white/10 hover:bg-white/20 transition-colors"
                    >
                      <Icon className="w-4 h-4 text-white" />
                      <span className="text-[11px] font-medium text-white">
                        {item.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right White Login Form Column */}
          <div className="col-span-6 p-10 flex flex-col justify-center">
            <div className="max-w-sm w-full mx-auto">
              <h2 className="text-xl font-bold text-[#222d32]">
                Masuk ke Dasbor SISMA
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Gunakan akun pengurus Majlis Hijratulfata untuk mengakses seluruh fitur manajemen.
              </p>

              <form onSubmit={handleLoginSubmit} className="mt-6 space-y-4">
                {loginError && (
                  <div className="p-3 text-xs text-[#dd4b39] bg-red-50 border border-red-200 rounded-lg">
                    {loginError}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Email Akun Anggota / Pengurus
                  </label>
                  <div className="flex items-center border border-slate-300 rounded-lg px-3 focus-within:border-[#3c8dbc]">
                    <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      type="email"
                      list="sisma-member-emails"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="nama@hijratulfata.org"
                      className="w-full py-2.5 px-2.5 text-sm text-slate-800 focus:outline-none"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Kata Sandi
                  </label>
                  <div className="flex items-center border border-slate-300 rounded-lg px-3 focus-within:border-[#3c8dbc]">
                    <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Masukkan kata sandi"
                      className="w-full py-2.5 px-2.5 text-sm text-slate-800 focus:outline-none"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                      className="p-1 text-slate-400 hover:text-slate-600"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="pt-2 space-y-2">
                  <div className="flex items-center gap-3">
                    <button
                      type="submit"
                      className="flex-1 h-11 rounded-lg bg-[#3c8dbc] hover:bg-[#367fa9] text-white text-sm font-semibold transition-colors whitespace-nowrap"
                    >
                      Login
                    </button>
                    <button
                      type="button"
                      onClick={handleBiometricLogin}
                      title="Masuk Cepat Admin"
                      aria-label="Masuk Cepat Admin"
                      className="w-11 h-11 rounded-lg bg-[#3c8dbc] hover:bg-[#367fa9] text-white flex items-center justify-center transition-colors shrink-0"
                    >
                      <Fingerprint className="w-5 h-5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={openRegisterModal}
                    className="w-full h-11 rounded-lg border border-[#3c8dbc] bg-white hover:bg-sky-50 text-[#367fa9] text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <UserPlus className="w-4 h-4 shrink-0" />
                    <span>Register</span>
                  </button>
                </div>
              </form>

              <p className="mt-5 text-[11px] text-slate-400 text-center">
                Periode Kepengurusan {profile.period} · {profile.name} ({profile.role})
              </p>
            </div>
          </div>
        </div>
      </div>
      )}

      {/* ================= MOBILE LOGIN FORM MODAL ================= */}
      <Modal
        isOpen={mobileLoginModalOpen}
        onClose={() => setMobileLoginModalOpen(false)}
        title="Login Anggota & Pengurus"
        maxWidthClass="max-w-sm"
      >
        <form onSubmit={handleLoginSubmit} className="space-y-4">
          {loginError && (
            <div className="p-2.5 text-xs text-[#dd4b39] bg-red-50 border border-red-200 rounded-sm">
              {loginError}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Email Akun Anggota / Pengurus
            </label>
            <input
              type="email"
              list="sisma-member-emails"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nama@hijratulfata.org"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#3c8dbc]"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Kata Sandi
            </label>
            <div className="flex items-center border border-slate-300 rounded-sm pr-2 focus-within:border-[#3c8dbc]">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm focus:outline-none"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="p-1 text-slate-400"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setMobileLoginModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-xs font-semibold text-white bg-[#3c8dbc] hover:bg-[#367fa9] rounded-sm"
            >
              Masuk
            </button>
          </div>
        </form>
      </Modal>

      {/* ================= BIOMETRIC / QUICK VERIFICATION MODAL ================= */}
      <Modal
        isOpen={biometricOpen}
        onClose={() => setBiometricOpen(false)}
        title="Verifikasi Masuk Cepat"
        maxWidthClass="max-w-xs"
      >
        <div className="py-5 text-center space-y-3">
          <div
            className={`w-16 h-16 mx-auto rounded-full flex items-center justify-center transition-colors ${
              biometricVerified
                ? 'bg-emerald-50 text-[#00a65a]'
                : 'bg-sky-50 text-[#3c8dbc]'
            }`}
          >
            {biometricVerified ? (
              <CheckCircle2 className="w-8 h-8" />
            ) : (
              <Fingerprint className="w-8 h-8 animate-pulse" />
            )}
          </div>
          <p className="text-sm font-semibold text-[#222d32]">
            {biometricVerified
              ? `Selamat datang, ${profile.name}`
              : 'Memverifikasi identitas pengurus...'}
          </p>
          <p className="text-xs text-slate-500">{profile.organizationName}</p>
        </div>
      </Modal>

      {/* ================= FAST MENU PREVIEW MODAL ================= */}
      <Modal
        isOpen={fastPreview !== null}
        onClose={() => {
          setFastPreview(null);
          setGuestSaved(false);
        }}
        title={
          fastPreview === 'jadwal'
            ? 'Fast Menu · Jadwal Kegiatan Majlis'
            : fastPreview === 'anggota'
            ? 'Fast Menu · Ringkasan Pengurus & Jamaah'
            : fastPreview === 'arisan'
            ? 'Fast Menu · Status Arisan Majlis'
            : 'Fast Menu · Isi Buku Tamu Cepat'
        }
      >
        {fastPreview === 'jadwal' && (
          <div className="space-y-3">
            {activities.slice(0, 4).map((act) => (
              <div
                key={act.id}
                className="p-3 bg-slate-50 border border-slate-200/80 rounded-sm"
              >
                <p className="text-sm font-semibold text-[#222d32]">{act.title}</p>
                <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                  {formatIndonesianDate(act.date)} · {act.division} · {act.status}
                </p>
              </div>
            ))}
          </div>
        )}

        {fastPreview === 'anggota' && (
          <div className="space-y-3">
            <div className="p-3 bg-sky-50 border border-sky-200/80 rounded-sm flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700">
                Total Pengurus & Anggota Terdaftar
              </span>
              <span className="text-lg font-bold text-[#367fa9] tabular-nums">
                {members.length} Orang
              </span>
            </div>
            <div className="divide-y divide-slate-100">
              {members.slice(0, 4).map((m) => (
                <div key={m.id} className="py-2 flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-800">{m.name}</span>
                  <span className="text-slate-500">
                    {m.position} · {m.division}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {fastPreview === 'arisan' && (
          <div className="space-y-3">
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-sm space-y-1.5">
              <p className="text-xs text-slate-500">
                Putaran Aktif #{arisan.currentRound} · {arisan.periodLabel}
              </p>
              <p className="text-lg font-bold text-[#222d32] font-mono tabular-nums">
                {formatRupiah(arisanPaidCount * arisan.contributionAmount)} terkumpul
              </p>
              <p className="text-xs text-slate-600 tabular-nums">
                {arisanPaidCount} dari {arisan.participants.length} peserta sudah menyetor.
              </p>
            </div>
          </div>
        )}

        {fastPreview === 'tamu' && (
          <form onSubmit={handleQuickGuestSubmit} className="space-y-3">
            {guestSaved && (
              <div className="p-2.5 text-xs text-[#008d4c] bg-emerald-50 border border-emerald-200 rounded-sm">
                Kehadiran tamu berhasil dicatat ke buku tamu majlis.
              </div>
            )}
            <p className="text-xs text-slate-500">
              Total tercatat: <strong className="tabular-nums">{visitors.length}</strong> tamu. Catat kehadiran cepat di bawah ini:
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nama Tamu / Jamaah
              </label>
              <input
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="Nama lengkap"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#3c8dbc]"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Asal / Majlis / Instansi
              </label>
              <input
                type="text"
                value={guestOrigin}
                onChange={(e) => setGuestOrigin(e.target.value)}
                placeholder="Contoh: Jamaah Sekitar"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#3c8dbc]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Keperluan
              </label>
              <input
                type="text"
                value={guestPurpose}
                onChange={(e) => setGuestPurpose(e.target.value)}
                placeholder="Silaturahmi / Menghadiri Ta'lim"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#3c8dbc]"
                required
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm"
              >
                Simpan Buku Tamu
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* ================= REGISTER NEW MEMBER MODAL ================= */}
      <Modal
        isOpen={registerModalOpen}
        onClose={() => setRegisterModalOpen(false)}
        title="Daftar Anggota Baru Majlis"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
          {registerError && (
            <div className="p-2.5 text-xs text-[#dd4b39] bg-red-50 border border-red-200 rounded-sm">
              {registerError}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nama Lengkap
            </label>
            <input
              type="text"
              value={regName}
              onChange={(e) => setRegName(e.target.value.toUpperCase())}
              autoCapitalize="characters"
              placeholder="Contoh: AHMAD SYAUQI"
              className="w-full px-3 py-2 text-sm uppercase placeholder:normal-case border border-slate-300 rounded-sm focus:outline-none focus:border-[#3c8dbc]"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Email
              </label>
              <input
                type="email"
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                placeholder="nama@hijratulfata.org"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#3c8dbc]"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                No. Telepon / WhatsApp
              </label>
              <input
                type="tel"
                value={regPhone}
                onChange={(e) => setRegPhone(e.target.value)}
                placeholder="08xxxxxxxxxx"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#3c8dbc] tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Divisi Majlis
            </label>
            {matchedMemberByName ? (
              <div className="space-y-1">
                <div className="w-full px-3 py-2 text-sm font-semibold text-[#1a5b88] bg-emerald-50/80 border border-emerald-200 rounded-sm flex items-center justify-between gap-2">
                  <span className="truncate">{matchedMemberByName.division}</span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#008d4c] shrink-0">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Otomatis</span>
                  </span>
                </div>
                <p className="text-[11px] text-[#008d4c]">
                  Nama cocok dengan data anggota majlis — divisi terisi otomatis tanpa perlu memilih lagi.
                </p>
              </div>
            ) : (
              <select
                value={regDivision}
                onChange={(e) => setRegDivision(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#3c8dbc]"
              >
                {ORGANIZATION_DIVISIONS.map((div) => (
                  <option key={div} value={div}>
                    {div}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Kata Sandi
              </label>
              <div className="flex items-center border border-slate-300 rounded-sm pr-2 focus-within:border-[#3c8dbc]">
                <input
                  type={showRegPassword ? 'text' : 'password'}
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="Minimal 4 karakter"
                  className="w-full px-3 py-2 text-sm focus:outline-none"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowRegPassword((prev) => !prev)}
                  aria-label={showRegPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                  className="p-1 text-slate-400 hover:text-slate-600"
                >
                  {showRegPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Konfirmasi Kata Sandi
              </label>
              <input
                type={showRegPassword ? 'text' : 'password'}
                value={regConfirmPassword}
                onChange={(e) => setRegConfirmPassword(e.target.value)}
                placeholder="Ulangi kata sandi"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#3c8dbc]"
                required
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setRegisterModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm whitespace-nowrap"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-xs font-semibold text-white bg-[#3c8dbc] hover:bg-[#367fa9] rounded-sm whitespace-nowrap"
            >
              Daftar &amp; Masuk
            </button>
          </div>
        </form>
      </Modal>

      <datalist id="sisma-member-emails">
        <option value="admin@hijratulfata.org" />
        {members
          .filter((m) => m.email && m.email.trim().length > 0)
          .map((m) => (
            <option key={m.id} value={m.email}>
              {m.name} ({m.division})
            </option>
          ))}
      </datalist>
    </div>
  );
};
