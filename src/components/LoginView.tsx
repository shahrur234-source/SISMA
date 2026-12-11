import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CalendarCheck,
  CheckCircle2,
  Coins,
  Eye,
  EyeOff,
  Fingerprint,
  HelpCircle,
  Info,
  KeyRound,
  Lock,
  Mail,
  User,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useBiometricAuth } from '../hooks/useBiometricAuth';
import {
  ActivityRecord,
  AdminProfile,
  ArisanState,
  MemberRecord,
  PasswordResetRequest,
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
  passwordResetRequests?: PasswordResetRequest[];
  onRequestPasswordReset?: (payload: {
    memberId?: string;
    memberName: string;
    memberEmail: string;
    division?: string;
    note?: string;
  }) => void;
  onLoginSuccess: (
    loginEmail?: string,
    authToken?: string,
    serverRole?: string,
    serverMemberName?: string
  ) => void;
  onQuickMemberLogin?: () => void;
  onAddQuickVisitor: (item: Omit<VisitorRecord, 'id'>) => void;
  onRegisterMember: (data: {
    name: string;
    email: string;
    phone: string;
    memberId?: string;
    position?: string;
    division?: string;
    token?: string;
  }) => void;
  sessionExpiredMessage?: string;
  onDismissSessionExpired?: () => void;
}

const DEVICE_REGISTERED_KEY = 'sisma_device_registered_v1';
const LAST_REGISTERED_USERNAME_KEY = 'sisma_last_registered_username_v1';

const readSavedRegisteredUsername = (): string => {
  try {
    return localStorage.getItem(LAST_REGISTERED_USERNAME_KEY)?.trim() || '';
  } catch {
    return '';
  }
};

const persistRegisteredUsername = (username: string) => {
  const clean = username.trim();
  if (!clean) return;
  try {
    localStorage.setItem(LAST_REGISTERED_USERNAME_KEY, clean);
  } catch {
    // ignore storage errors
  }
};

type FastPreviewType = 'jadwal' | 'anggota' | 'arisan' | 'tentang' | 'tamu' | null;

export const LoginView: React.FC<LoginViewProps> = ({
  profile,
  activities,
  members,
  arisan,
  visitors,
  passwordResetRequests = [],
  onRequestPasswordReset,
  onLoginSuccess,
  onQuickMemberLogin,
  onAddQuickVisitor,
  onRegisterMember,
  sessionExpiredMessage,
  onDismissSessionExpired,
}) => {
  const [email, setEmail] = useState<string>(() => readSavedRegisteredUsername() || 'Administrator');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [loginSubmitting, setLoginSubmitting] = useState(false);
  const isLaptop = useIsLaptopLayout();

  const [mobileLoginModalOpen, setMobileLoginModalOpen] = useState(false);
  const [mobileUsername, setMobileUsername] = useState<string>(() => readSavedRegisteredUsername());
  const [mobilePassword, setMobilePassword] = useState('');
  const [forgotPasswordOpen, setForgotPasswordOpen] = useState(false);
  const [forgotIdentity, setForgotIdentity] = useState('');
  const [forgotNote, setForgotNote] = useState('');
  const [forgotStatus, setForgotStatus] = useState<{
    type: 'success' | 'error' | 'approved';
    text: string;
    prefillName?: string;
    prefillEmail?: string;
    prefillPhone?: string;
  } | null>(null);
  const [loginNeedsReregister, setLoginNeedsReregister] = useState<{
    name: string;
    email: string;
    phone: string;
  } | null>(null);
  const [registerModalOpen, setRegisterModalOpen] = useState(false);
  const [regSubmitting, setRegSubmitting] = useState(false);
  const [regName, setRegName] = useState('');
  const [regFallbackEmail, setRegFallbackEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [registerError, setRegisterError] = useState('');
  const [registerSuccessMsg, setRegisterSuccessMsg] = useState('');
  const [lastRegisteredUsername, setLastRegisteredUsername] = useState<string>(() =>
    readSavedRegisteredUsername()
  );
  const [hasRegistered, setHasRegistered] = useState<boolean>(() => {
    try {
      return (
        localStorage.getItem(DEVICE_REGISTERED_KEY) === 'true' ||
        Boolean(sessionExpiredMessage)
      );
    } catch {
      return Boolean(sessionExpiredMessage);
    }
  });

  const normalizeName = (value: string) =>
    value
      .trim()
      .replace(/[.,'"`()\-_/]+/g, ' ')
      .replace(/\s+/g, ' ')
      .toLowerCase();

  const stripHonorifics = (value: string) =>
    normalizeName(value).replace(
      /^(?:(?:kh|ustadz|ustadzah|ust|habib|hb|kyai|h|hj|bpk|bapak|ibu|sdr|sdri)\s+)+/i,
      ''
    );

  const matchedMemberByName = useMemo(() => {
    const normalized = normalizeName(regName);
    if (!normalized) return null;

    const exact = members.find((m) => normalizeName(m.name) === normalized);
    if (exact) return exact;

    const strippedInput = stripHonorifics(regName);
    if (strippedInput.length < 3) return null;

    const strippedExact = members.find(
      (m) => stripHonorifics(m.name) === strippedInput
    );
    if (strippedExact) return strippedExact;

    const inputTokens = strippedInput.split(' ').filter((t) => t.length >= 2);

    // Cocokkan jika semua kata yang diketik ada sebagai kata pada nama anggota
    if (inputTokens.length > 0) {
      const allWordsMatch = members.find((m) => {
        const mTokens = stripHonorifics(m.name).split(' ').filter(Boolean);
        return inputTokens.every((tok) => mTokens.includes(tok));
      });
      if (allWordsMatch) return allWordsMatch;
    }

    // Cocokkan jika ada satu kata/kalimat nama (min. 3 huruf) yang sesuai dengan data pengurus/admin
    const significantTokens = strippedInput.split(' ').filter((t) => t.length >= 3);
    if (significantTokens.length > 0) {
      let bestMember: (typeof members)[number] | null = null;
      let bestScore = 0;

      for (const m of members) {
        const mStripped = stripHonorifics(m.name);
        if (!mStripped) continue;
        const mTokens = mStripped.split(' ').filter(Boolean);

        let score = 0;
        for (const tok of significantTokens) {
          if (mTokens.includes(tok)) {
            score += 3;
          } else if (mTokens.some((mt) => mt.length >= 3 && (mt.startsWith(tok) || tok.startsWith(mt)))) {
            score += 1;
          }
        }
        if (mStripped.includes(strippedInput) || strippedInput.includes(mStripped)) {
          score += 2;
        }

        if (score > bestScore) {
          bestScore = score;
          bestMember = m;
        }
      }

      if (bestMember && bestScore >= 2) {
        return bestMember;
      }
    }

    // Fallback: cocokkan potongan frasa langsung
    const substringMatch = members.find((m) => {
      const mStripped = stripHonorifics(m.name);
      return (
        mStripped.length >= 3 &&
        (mStripped.includes(strippedInput) || strippedInput.includes(mStripped))
      );
    });
    return substringMatch ?? null;
  }, [members, regName]);

  const matchedDivision = matchedMemberByName?.division || '';

  const biometric = useBiometricAuth();
  const showLoginActions =
    hasRegistered ||
    Boolean(sessionExpiredMessage) ||
    Boolean(biometric.localInfo?.email);

  useEffect(() => {
    if (lastRegisteredUsername) return;
    const candidate =
      biometric.localInfo?.displayName?.trim() ||
      biometric.localInfo?.email?.trim() ||
      (hasRegistered &&
      profile?.name &&
      profile.name.trim() !== 'Administrator' &&
      profile.name.trim() !== 'Admin Majlis'
        ? profile.name.trim()
        : '');
    if (!candidate) return;
    persistRegisteredUsername(candidate);
    setLastRegisteredUsername(candidate);
    setMobileUsername((prev) => prev || candidate);
    setEmail((prev) => (!prev || prev === 'Administrator' ? candidate : prev));
  }, [lastRegisteredUsername, biometric.localInfo, hasRegistered, profile?.name]);
  const [biometricOpen, setBiometricOpen] = useState(false);
  const [biometricStep, setBiometricStep] = useState<
    'verifying' | 'needs_enroll' | 'enrolling' | 'success' | 'error'
  >('verifying');
  const [biometricMessage, setBiometricMessage] = useState('');
  const [biometricSuccessName, setBiometricSuccessName] = useState('');
  const [biometricEnrollEmail, setBiometricEnrollEmail] = useState(profile.email);
  const [biometricEnrollPassword, setBiometricEnrollPassword] = useState('');
  const [fastInfoOpen, setFastInfoOpen] = useState(false);
  const [fastPreview, setFastPreview] = useState<FastPreviewType>(null);

  useEffect(() => {
    window.__sismaLoginBackPress = () => {
      if (biometricOpen) {
        setBiometricOpen(false);
        return true;
      }
      if (forgotPasswordOpen) {
        setForgotPasswordOpen(false);
        return true;
      }
      if (registerModalOpen) {
        setRegisterModalOpen(false);
        return true;
      }
      if (fastPreview !== null) {
        setFastPreview(null);
        return true;
      }
      if (mobileLoginModalOpen) {
        setMobileLoginModalOpen(false);
        return true;
      }
      if (fastInfoOpen) {
        setFastInfoOpen(false);
        return true;
      }
      return false;
    };

    return () => {
      delete window.__sismaLoginBackPress;
    };
  }, [
    biometricOpen,
    forgotPasswordOpen,
    registerModalOpen,
    fastPreview,
    mobileLoginModalOpen,
    fastInfoOpen,
  ]);

  // Quick guestbook form inside Fast Menu
  const [guestName, setGuestName] = useState('');
  const [guestOrigin, setGuestOrigin] = useState('');
  const [guestPurpose, setGuestPurpose] = useState('');
  const [guestSaved, setGuestSaved] = useState(false);

  const findApprovedResetFor = (identifier: string) => {
    const norm = identifier.trim().toLowerCase();
    if (!norm) return null;
    return (
      passwordResetRequests.find(
        (r) =>
          r.status === 'Disetujui' &&
          (r.memberEmail.trim().toLowerCase() === norm ||
            r.memberName.trim().toLowerCase() === norm)
      ) ?? null
    );
  };

  const openReregisterWith = (prefill: { name?: string; email?: string; phone?: string }) => {
    setMobileLoginModalOpen(false);
    setForgotPasswordOpen(false);
    setLoginNeedsReregister(null);
    setLoginError('');
    setRegisterError('');
    if (prefill.name) setRegName(prefill.name.toUpperCase());
    setRegFallbackEmail(prefill.email ? prefill.email.trim().toLowerCase() : '');
    if (prefill.phone) setRegPhone(prefill.phone);
    setRegPassword('');
    setRegConfirmPassword('');
    setShowRegPassword(false);
    setRegisterModalOpen(true);
  };

  const openForgotModalWith = (seedIdentity?: string) => {
    setRegisterModalOpen(false);
    setForgotIdentity((seedIdentity ?? '').trim());
    setForgotNote('');
    setForgotStatus(null);
    setForgotPasswordOpen(true);
  };

  const handleForgotPasswordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = forgotIdentity.trim();
    if (!raw) {
      setForgotStatus({
        type: 'error',
        text: 'Masukkan nama lengkap atau email akun Anda terlebih dahulu.',
      });
      return;
    }

    const lower = raw.toLowerCase();
    if (lower === 'admin@gmail.com' || lower === 'admin' || lower === 'administrator') {
      setForgotStatus({
        type: 'error',
        text: 'Password akun administrator utama hanya dapat diubah melalui pengaturan Secrets server.',
      });
      return;
    }

    const matchedMember = members.find(
      (m) =>
        m.email.trim().toLowerCase() === lower ||
        normalizeName(m.name) === normalizeName(raw)
    );

    const targetEmail = matchedMember?.email || raw;
    const targetName = matchedMember?.name || raw;

    const alreadyApproved =
      findApprovedResetFor(targetEmail) || findApprovedResetFor(targetName);
    if (alreadyApproved) {
      setForgotStatus({
        type: 'approved',
        text: 'Reset password Anda sudah disetujui oleh Pengurus! Silakan klik tombol di bawah untuk Register ulang dengan password baru (data keanggotaan Anda tetap tersimpan).',
        prefillName: matchedMember?.name || alreadyApproved.memberName,
        prefillEmail: matchedMember?.email || alreadyApproved.memberEmail,
        prefillPhone: matchedMember?.phone && matchedMember.phone !== '-' ? matchedMember.phone : '',
      });
      return;
    }

    if (onRequestPasswordReset) {
      onRequestPasswordReset({
        memberId: matchedMember?.id,
        memberName: targetName,
        memberEmail: targetEmail,
        division: matchedMember?.division,
        note: forgotNote.trim() || undefined,
      });
    }

    setForgotStatus({
      type: 'success',
      text: `Permintaan reset password atas nama ${targetName} telah dikirim ke menu Pemberitahuan Administrator/Pengurus. Setelah disetujui, silakan Register ulang untuk membuat password baru (data Anda tetap tersimpan).`,
    });
    setForgotNote('');
  };

  const verifyCredentialsWithServer = async (
    targetEmail: string,
    targetPassword: string
  ): Promise<{
    ok: boolean;
    email?: string;
    token?: string;
    position?: string;
    memberName?: string;
    code?: string;
    error?: string;
  }> => {
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: targetEmail, password: targetPassword }),
      });
      const contentType = res.headers.get('content-type') || '';
      const payload = contentType.includes('application/json')
        ? ((await res.json()) as {
            ok?: boolean;
            email?: string;
            token?: string;
            position?: string;
            memberName?: string;
            code?: string;
            error?: string;
          })
        : null;

      if (!res.ok || !payload?.ok) {
        return {
          ok: false,
          code: payload?.code,
          error:
            payload?.error ||
            (res.status === 401
              ? 'Username atau kata sandi tidak sesuai.'
              : res.status >= 500
                ? `Server API bermasalah (HTTP ${res.status}). Cek Runtime Logs / Environment Variables di Vercel.`
                : 'Gagal memverifikasi login. Coba lagi sebentar.'),
        };
      }
      return {
        ok: true,
        email: payload.email || targetEmail,
        token: typeof payload.token === 'string' ? payload.token : undefined,
        position: typeof payload.position === 'string' ? payload.position : undefined,
        memberName: typeof payload.memberName === 'string' ? payload.memberName : undefined,
      };
    } catch {
      return {
        ok: false,
        error: 'Tidak dapat terhubung ke server untuk verifikasi login.',
      };
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedInput = email.trim();
    if (!trimmedInput || password.trim().length < 4) {
      setLoginError('Masukkan username dan kata sandi minimal 4 karakter.');
      return;
    }

    const lower = trimmedInput.toLowerCase();
    const matchedByName = members.find(
      (m) => m.name.trim().toLowerCase() === lower
    );
    const matchedByEmail = members.find(
      (m) => m.email.trim().toLowerCase() === lower
    );
    const matchedMember = matchedByName || matchedByEmail;
    const resolvedEmail =
      lower === 'admin' || lower === 'administrator'
        ? 'admin@hijratulfata.org'
        : matchedByName?.email || trimmedInput;

    const approvedReset =
      findApprovedResetFor(resolvedEmail) || findApprovedResetFor(trimmedInput);
    if (approvedReset) {
      setLoginError(
        'Password Anda telah direset oleh Pengurus. Silakan Register ulang untuk membuat password baru (data keanggotaan Anda tetap tersimpan).'
      );
      setLoginNeedsReregister({
        name: matchedMember?.name || approvedReset.memberName,
        email: matchedMember?.email || approvedReset.memberEmail,
        phone: matchedMember?.phone && matchedMember.phone !== '-' ? matchedMember.phone : '',
      });
      return;
    }

    setLoginSubmitting(true);
    setLoginError('');
    setLoginNeedsReregister(null);
    const result = await verifyCredentialsWithServer(resolvedEmail, password);
    setLoginSubmitting(false);

    if (!result.ok) {
      setLoginError(result.error || 'Username atau kata sandi tidak sesuai.');
      if (
        result.code === 'PASSWORD_RESET_REQUIRED' ||
        result.code === 'REGISTRATION_REQUIRED'
      ) {
        setLoginNeedsReregister({
          name: matchedMember?.name || '',
          email: resolvedEmail,
          phone: matchedMember?.phone && matchedMember.phone !== '-' ? matchedMember.phone : '',
        });
      }
      return;
    }

    const savedName = matchedMember?.name || result.memberName || trimmedInput;
    persistRegisteredUsername(savedName);
    setLastRegisteredUsername(savedName);
    setMobileLoginModalOpen(false);
    onLoginSuccess(
      matchedMember?.email || result.email || resolvedEmail,
      result.token,
      matchedMember?.position || result.position,
      matchedMember?.name || result.memberName
    );
  };

  const handleMobileScreenLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUser = mobileUsername.trim();
    if (!trimmedUser || mobilePassword.trim().length < 4) {
      setLoginError('Masukkan username/email dan password minimal 4 karakter.');
      return;
    }

    const lower = trimmedUser.toLowerCase();
    const matchedByName = members.find(
      (m) => m.name.trim().toLowerCase() === lower
    );
    const matchedByEmail = members.find(
      (m) => m.email.trim().toLowerCase() === lower
    );
    const matchedMember = matchedByEmail || matchedByName;
    const resolvedEmail =
      lower === 'admin' || lower === 'administrator'
        ? 'admin@gmail.com'
        : matchedByName?.email || trimmedUser;

    const approvedReset =
      findApprovedResetFor(resolvedEmail) || findApprovedResetFor(trimmedUser);
    if (approvedReset) {
      setLoginError(
        'Password Anda telah direset oleh Pengurus. Silakan Register ulang untuk membuat password baru (data keanggotaan Anda tetap tersimpan).'
      );
      setLoginNeedsReregister({
        name: matchedMember?.name || approvedReset.memberName,
        email: matchedMember?.email || approvedReset.memberEmail,
        phone: matchedMember?.phone && matchedMember.phone !== '-' ? matchedMember.phone : '',
      });
      return;
    }

    setLoginSubmitting(true);
    setLoginError('');
    setLoginNeedsReregister(null);
    const result = await verifyCredentialsWithServer(resolvedEmail, mobilePassword);
    setLoginSubmitting(false);

    if (!result.ok) {
      setLoginError(result.error || 'Username/email atau password salah.');
      if (
        result.code === 'PASSWORD_RESET_REQUIRED' ||
        result.code === 'REGISTRATION_REQUIRED'
      ) {
        setLoginNeedsReregister({
          name: matchedMember?.name || '',
          email: resolvedEmail,
          phone: matchedMember?.phone && matchedMember.phone !== '-' ? matchedMember.phone : '',
        });
      }
      return;
    }

    const savedName = matchedMember?.name || result.memberName || trimmedUser;
    persistRegisteredUsername(savedName);
    setLastRegisteredUsername(savedName);
    setEmail(savedName);
    setPassword('');
    setForgotPasswordOpen(false);
    setMobileLoginModalOpen(false);
    onLoginSuccess(
      result.email || resolvedEmail,
      result.token,
      matchedMember?.position || result.position,
      matchedMember?.name || result.memberName
    );
  };

  const openRegisterModal = () => {
    setRegisterError('');
    setRegFallbackEmail('');
    setRegPassword('');
    setRegConfirmPassword('');
    setShowRegPassword(false);
    setRegisterModalOpen(true);
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regName.trim()) {
      setRegisterError('Nama lengkap wajib diisi.');
      return;
    }
    const normName = regName.trim().toLowerCase();
    if (normName === 'admin' || normName === 'administrator' || normName === 'admin majlis') {
      setRegisterError('Nama administrator tidak dapat digunakan untuk pendaftaran anggota.');
      return;
    }
    const slug =
      normName
        .replace(/[^a-z0-9]+/g, '.')
        .replace(/^\.+|\.+$/g, '') || `anggota.${Date.now()}`;
    const matchedEmail =
      matchedMemberByName?.email && matchedMemberByName.email.includes('@')
        ? matchedMemberByName.email.trim().toLowerCase()
        : '';
    const fallbackEmail =
      regFallbackEmail && regFallbackEmail.includes('@')
        ? regFallbackEmail.trim().toLowerCase()
        : '';
    const normalizedRegEmail = matchedEmail || fallbackEmail || `${slug}@hijratulfata.org`;
    if (
      normalizedRegEmail === 'admin@gmail.com' ||
      normalizedRegEmail === 'admin@hijratulfata.org'
    ) {
      setRegisterError('Akun administrator tidak dapat digunakan untuk pendaftaran anggota.');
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

    setRegSubmitting(true);
    setRegisterError('');
    let issuedToken: string | undefined;
    let resolvedPosition = matchedMemberByName?.position || 'Anggota Majlis';
    let resolvedDivision = matchedDivision;
    let serverMatchedName = matchedMemberByName?.name;
    let resolvedEmail = normalizedRegEmail;
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: normalizedRegEmail,
          name: matchedMemberByName?.name || regName.trim(),
          ...(matchedMemberByName?.id ? { matchedMemberId: matchedMemberByName.id } : {}),
          password: regPassword,
        }),
      });
      const contentType = res.headers.get('content-type') || '';
      const payload = contentType.includes('application/json')
        ? ((await res.json()) as {
            ok?: boolean;
            error?: string;
            token?: string;
            email?: string;
            memberName?: string;
            position?: string;
            division?: string;
          })
        : null;
      if (!res.ok || !payload?.ok) {
        setRegisterError(
          payload?.error || 'Gagal menyimpan kata sandi baru di server. Coba lagi.'
        );
        return;
      }
      issuedToken = typeof payload.token === 'string' ? payload.token : undefined;
      if (typeof payload.position === 'string' && payload.position.trim()) {
        resolvedPosition = payload.position.trim();
      }
      if (typeof payload.division === 'string' && payload.division.trim()) {
        resolvedDivision = payload.division.trim();
      }
      if (typeof payload.memberName === 'string' && payload.memberName.trim()) {
        serverMatchedName = payload.memberName.trim();
      }
      if (typeof payload.email === 'string' && payload.email.trim()) {
        resolvedEmail = payload.email.trim().toLowerCase();
      }
    } catch {
      setRegisterError('Tidak dapat terhubung ke server untuk menyimpan kata sandi.');
      return;
    } finally {
      setRegSubmitting(false);
    }

    const finalMemberName = serverMatchedName || regName.trim().toUpperCase();

    try {
      localStorage.setItem(DEVICE_REGISTERED_KEY, 'true');
    } catch {
      // ignore storage errors
    }
    persistRegisteredUsername(finalMemberName);
    setHasRegistered(true);
    setLastRegisteredUsername(finalMemberName);
    setEmail(finalMemberName);
    setMobileUsername(finalMemberName);
    setPassword('');
    setMobilePassword('');
    setLoginError('');
    setLoginNeedsReregister(null);
    setRegisterSuccessMsg(
      'Pendaftaran berhasil. Silakan tekan tombol Login menggunakan username dan kata sandi Anda.'
    );
    setRegisterModalOpen(false);
    onRegisterMember({
      name: finalMemberName,
      email: resolvedEmail,
      phone: regPhone.trim(),
      memberId: matchedMemberByName?.id,
      position: resolvedPosition,
      division: resolvedDivision || undefined,
      token: issuedToken,
    });
  };

  const runBiometricVerify = async () => {
    setBiometricStep('verifying');
    setBiometricMessage('Tempelkan sidik jari atau gunakan Face ID / kunci layar perangkat Anda...');

    const result = await biometric.authenticateBiometric(email.trim() || profile.email);
    if (result.ok && result.email) {
      setBiometricStep('success');
      setBiometricSuccessName(result.displayName || result.email);
      setBiometricMessage('Sidik jari terverifikasi secara kriptografis.');
      window.setTimeout(() => {
        setBiometricOpen(false);
        onLoginSuccess(result.email, result.token);
      }, 600);
      return;
    }

    if (result.code === 'NO_CREDENTIAL') {
      setBiometricEnrollEmail(biometric.localInfo?.email || email.trim() || profile.email);
      setBiometricEnrollPassword('');
      setBiometricStep('needs_enroll');
      setBiometricMessage(
        result.message || 'Sidik jari belum terdaftar di perangkat ini.'
      );
      return;
    }

    setBiometricStep('error');
    setBiometricMessage(
      result.message || 'Verifikasi sidik jari gagal. Coba lagi atau masuk dengan email & kata sandi.'
    );
  };

  const handleBiometricLogin = () => {
    setBiometricOpen(true);
    if (!biometric.isSupported) {
      setBiometricStep('error');
      setBiometricMessage(
        'Browser ini belum mendukung sensor sidik jari / Face ID (WebAuthn). Gunakan Chrome atau Safari versi terbaru.'
      );
      return;
    }
    void runBiometricVerify();
  };

  const handleEnrollBiometricSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetEmail = biometricEnrollEmail.trim().toLowerCase();
    if (!targetEmail || biometricEnrollPassword.trim().length < 4) {
      setBiometricMessage('Masukkan email akun dan kata sandi (min. 4 karakter) untuk mendaftarkan sidik jari.');
      return;
    }

    const matchedMember = members.find(
      (m) => m.email.trim().toLowerCase() === targetEmail
    );
    const displayName =
      targetEmail === 'admin@gmail.com'
        ? 'Administrator'
        : matchedMember?.name ||
          (targetEmail === profile.email.trim().toLowerCase() ? profile.name : targetEmail);

    const credCheck = await verifyCredentialsWithServer(targetEmail, biometricEnrollPassword);
    if (!credCheck.ok) {
      setBiometricMessage(
        credCheck.error || 'Email atau kata sandi tidak sesuai. Sidik jari tidak dapat didaftarkan.'
      );
      return;
    }

    setBiometricStep('enrolling');
    setBiometricMessage('Ikuti petunjuk sensor sidik jari / Face ID pada perangkat Anda...');

    const result = await biometric.registerBiometric(targetEmail, displayName);
    if (result.ok && result.email) {
      setEmail(result.email);
      setBiometricStep('success');
      setBiometricSuccessName(result.displayName || result.email);
      setBiometricMessage('Sidik jari berhasil didaftarkan! Mengarahkan ke Beranda...');
      window.setTimeout(() => {
        setBiometricOpen(false);
        onLoginSuccess(result.email, credCheck.token);
      }, 750);
      return;
    }

    setBiometricStep('error');
    setBiometricMessage(result.message || 'Gagal mendaftarkan sidik jari di perangkat ini.');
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
      tint: 'bg-sky-50 text-[#0e6cb6]',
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
      id: 'tentang' as const,
      label: 'About',
      icon: HelpCircle,
      tint: 'bg-indigo-50 text-[#4f46e5]',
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
        <path d="M11 14h12M11 18h8" stroke="#0f72c3" strokeWidth="2" strokeLinecap="round" />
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
        <path d="M10 22c0-4 3.5-6 7-6s7 2 7 6" fill="#bfdbfe" />
        <circle cx="17" cy="12" r="3.5" fill="#0f72c3" />
      </g>

      {/* Stylized Foliage Left & Right */}
      <path
        d="M42 162c6-20 18-32 30-36-4 14-8 26-14 36H42Z"
        fill="#3b9ae8"
        opacity="0.65"
      />
      <path
        d="M278 162c-6-20-18-32-30-36 4 14 8 26 14 36h16Z"
        fill="#3b9ae8"
        opacity="0.65"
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
        <rect x="11" y="18" width="28" height="28" rx="7" fill="#0f72c3" />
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
        <div className="relative bg-gradient-to-b from-[#0f74c7] via-[#1379cc] to-[#0d6bb8] text-white pt-safe-login pb-10 px-6 flex flex-col items-center overflow-hidden">
          {/* Label Versi Aplikasi di Pojok Kiri Atas */}
          <span className="absolute top-[calc(var(--safe-top)+0.5rem)] left-3.5 z-10 text-[11px] font-medium tracking-wide text-white/90 select-none pointer-events-none">
            Versi 1.2.1.26
          </span>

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
            className="absolute -bottom-[2px] left-0 right-0 w-full h-8 block pointer-events-none"
            preserveAspectRatio="none"
          >
            <path d="M0,10 Q200,32 400,10 L400,34 L0,34 Z" fill="#ffffff" />
          </svg>
        </div>

        {/* Bottom White Section: Fast Menu + Login Actions */}
        <div className="relative z-10 -mt-[1px] flex-1 bg-white px-6 pt-3 pb-[calc(var(--safe-bottom)+1.75rem)] w-full max-w-md mx-auto flex flex-col justify-between">
          <div>
            {sessionExpiredMessage && (
              <div
                role="alert"
                className="mb-3.5 p-3 rounded-xl bg-[#dd4b39] text-white border border-red-700/30 shadow-sm flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-white" />
                <p className="flex-1 text-xs font-semibold leading-snug">
                  {sessionExpiredMessage}
                </p>
                {onDismissSessionExpired && (
                  <button
                    type="button"
                    onClick={onDismissSessionExpired}
                    aria-label="Tutup pemberitahuan sesi"
                    className="p-0.5 text-white/85 hover:text-white rounded cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}

            {registerSuccessMsg && (
              <div
                role="status"
                className="mb-3.5 p-3 rounded-xl bg-emerald-50 text-[#007a42] border border-emerald-200 shadow-2xs flex items-start gap-2.5"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#008d4c]" />
                <p className="flex-1 text-xs font-medium leading-snug">
                  {registerSuccessMsg}
                </p>
                <button
                  type="button"
                  onClick={() => setRegisterSuccessMsg('')}
                  aria-label="Tutup notifikasi pendaftaran"
                  className="p-0.5 text-emerald-700/70 hover:text-emerald-900 rounded cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="flex items-center justify-center gap-1.5">
              <h2 className="text-sm font-semibold text-[#0e6cb6]">Fast Menu</h2>
              <button
                type="button"
                onClick={() => setFastInfoOpen((prev) => !prev)}
                aria-label="Informasi Fast Menu"
                className="p-1 text-[#0f72c3] hover:text-[#0c5da1] rounded-full"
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

          {/* Primary & secondary CTAs: always keep both Login and Register reachable on mobile */}
          <div className="mt-5 space-y-2">
            {showLoginActions ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setLoginError('');
                    setForgotPasswordOpen(false);
                    setShowPassword(false);
                    setMobileUsername(lastRegisteredUsername || '');
                    setMobilePassword('');
                    setMobileLoginModalOpen(true);
                  }}
                  className="w-full h-12 rounded-xl bg-[#0f72c3] hover:bg-[#0c5da1] text-white text-sm font-semibold shadow-sm active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer"
                >
                  Login
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={openRegisterModal}
                    className="h-10 rounded-xl border border-[#0f72c3]/30 bg-white hover:bg-sky-50 text-[#0e6cb6] text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5 shrink-0" />
                    <span>Register Baru</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openForgotModalWith(lastRegisteredUsername || '')}
                    className="h-10 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5 shrink-0" />
                    <span>Lupa Password?</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={openRegisterModal}
                  className="w-full h-12 rounded-xl bg-[#0f72c3] hover:bg-[#0c5da1] text-white text-sm font-semibold shadow-sm flex items-center justify-center gap-2 active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer"
                >
                  <UserPlus className="w-4 h-4 shrink-0" />
                  <span>Register</span>
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setLoginError('');
                      setForgotPasswordOpen(false);
                      setShowPassword(false);
                      setMobileUsername(lastRegisteredUsername || '');
                      setMobilePassword('');
                      setMobileLoginModalOpen(true);
                    }}
                    className="h-10 rounded-xl border border-[#0f72c3]/30 bg-white hover:bg-sky-50 text-[#0e6cb6] text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer"
                  >
                    <span>Sudah Punya Akun</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openForgotModalWith(lastRegisteredUsername || '')}
                    className="h-10 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5 shrink-0" />
                    <span>Lupa Password?</span>
                  </button>
                </div>
              </>
            )}
            {onQuickMemberLogin && (
              <button
                type="button"
                onClick={onQuickMemberLogin}
                className="w-full h-11 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[#008d4c] text-xs font-semibold flex items-center justify-center gap-2 active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer"
              >
                <Users className="w-4 h-4 shrink-0" />
                <span>Masuk Cepat sebagai Anggota</span>
              </button>
            )}
          </div>
        </div>
      </div>
      ) : (
      /* ================= LAPTOP & DESKTOP LOGIN VIEW ================= */
      <div className="flex min-h-screen items-center justify-center p-6 xl:p-8 bg-[#ecf0f5]">
        <div className="w-full max-w-4xl xl:max-w-5xl bg-white rounded-2xl shadow-md border border-slate-200/90 overflow-hidden grid grid-cols-12">
          {/* Left Blue Welcome Column */}
          <div className="col-span-6 bg-gradient-to-b from-[#0f74c7] via-[#1379cc] to-[#0d6bb8] text-white p-10 flex flex-col justify-between relative">
            {/* Label Versi Aplikasi di Pojok Kiri Atas Desktop */}
            <span className="absolute top-4 left-5 text-[11px] font-medium tracking-wide text-white/80 select-none pointer-events-none">
              Versi 1.2.1.26
            </span>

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
                {sessionExpiredMessage && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-lg bg-[#dd4b39] text-white border border-red-700/30 shadow-sm flex items-start gap-2.5"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-white" />
                    <p className="flex-1 text-xs font-semibold leading-snug">
                      {sessionExpiredMessage}
                    </p>
                    {onDismissSessionExpired && (
                      <button
                        type="button"
                        onClick={onDismissSessionExpired}
                        aria-label="Tutup pemberitahuan sesi"
                        className="p-0.5 text-white/85 hover:text-white rounded cursor-pointer shrink-0"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                )}

                {registerSuccessMsg && (
                  <div
                    role="status"
                    className="p-3 rounded-lg bg-emerald-50 text-[#007a42] border border-emerald-200 flex items-start gap-2.5"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#008d4c]" />
                    <p className="flex-1 text-xs font-medium leading-snug">
                      {registerSuccessMsg}
                    </p>
                    <button
                      type="button"
                      onClick={() => setRegisterSuccessMsg('')}
                      aria-label="Tutup notifikasi pendaftaran"
                      className="p-0.5 text-emerald-700/70 hover:text-emerald-900 rounded cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {loginError && (
                  <div className="p-3 text-xs text-[#dd4b39] bg-red-50 border border-red-200 rounded-lg space-y-2">
                    <p>{loginError}</p>
                    {loginNeedsReregister && (
                      <button
                        type="button"
                        onClick={() => openReregisterWith(loginNeedsReregister)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-md cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>Register Ulang Sekarang</span>
                      </button>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Username
                  </label>
                  <div className="flex items-center border border-slate-300 rounded-lg px-3 focus-within:border-[#0f72c3]">
                    <User className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      type="text"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (loginError) setLoginError('');
                      }}
                      placeholder="Masukkan nama / username"
                      className="w-full py-2.5 px-2.5 text-sm text-slate-800 focus:outline-none"
                      autoComplete="username"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Kata Sandi
                  </label>
                  <div className="flex items-center border border-slate-300 rounded-lg px-3 focus-within:border-[#0f72c3]">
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
                  <div className="mt-1.5 flex justify-end">
                    <button
                      type="button"
                      onClick={() => openForgotModalWith(email)}
                      className="text-xs font-semibold text-[#0e6cb6] hover:underline cursor-pointer"
                    >
                      Lupa Password?
                    </button>
                  </div>
                </div>

                <div className="pt-1 space-y-2">
                  <button
                    type="submit"
                    disabled={loginSubmitting}
                    className="w-full h-11 rounded-lg bg-[#0f72c3] hover:bg-[#0c5da1] disabled:opacity-60 text-white text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {loginSubmitting ? 'Memverifikasi...' : 'Login'}
                  </button>

                  <button
                    type="button"
                    onClick={openRegisterModal}
                    className="w-full h-11 rounded-lg border border-[#0f72c3] bg-white hover:bg-sky-50 text-[#0e6cb6] text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <UserPlus className="w-4 h-4 shrink-0" />
                    <span>Register</span>
                  </button>

                  {onQuickMemberLogin && (
                    <button
                      type="button"
                      onClick={onQuickMemberLogin}
                      className="w-full h-11 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[#008d4c] text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Users className="w-4 h-4 shrink-0" />
                      <span>Masuk Cepat sebagai Anggota</span>
                    </button>
                  )}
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

      {/* ================= FULL-SCREEN MOBILE LOGIN VIEW (MATCHING REFERENCE) ================= */}
      {mobileLoginModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Halaman Login SISMA"
          className="fixed inset-0 z-50 bg-white flex flex-col overflow-y-auto"
        >
          {/* Top Vibrant Blue Curved Hero */}
          <div className="relative bg-gradient-to-b from-[#0f74c7] via-[#1379cc] to-[#0d6bb8] text-white pt-[calc(var(--safe-top)+0.5rem)] overflow-hidden shrink-0">

            {/* Top Brand Row: Back button + Version + Stacked SIS / ma logo */}
            <div className="relative z-10 flex items-center justify-center px-4 pt-2 pb-1.5">
              <div className="absolute left-3 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setLoginError('');
                    setForgotPasswordOpen(false);
                    setMobileLoginModalOpen(false);
                  }}
                  aria-label="Kembali ke halaman awal"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-white/90 hover:bg-white/15 active:scale-95 transition-all cursor-pointer"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <span className="text-[10px] font-medium text-white/85 select-none tracking-wide">
                  Versi 1.2.1.26
                </span>
              </div>

              <div className="flex flex-col items-center leading-none select-none">
                <span className="text-[17px] font-black tracking-wide text-white leading-none">
                  SIS
                </span>
                <span className="text-[15px] font-black tracking-tight text-[#f97316] leading-none -mt-0.5">
                  ma
                </span>
              </div>
            </div>

            {/* Title: Selamat Datang */}
            <div className="relative z-10 pt-1.5 pb-0.5 px-6 text-center">
              <h1 className="text-[19px] font-bold tracking-tight text-white">
                Selamat Datang
              </h1>
            </div>

            {/* White Curved Bottom Arc (positioned behind character shoes) */}
            <svg
              aria-hidden="true"
              viewBox="0 0 400 48"
              className="absolute -bottom-[2px] left-0 right-0 w-full h-10 block pointer-events-none"
              preserveAspectRatio="none"
            >
              <path d="M0,10 Q200,50 400,10 L400,50 L0,50 Z" fill="#ffffff" />
            </svg>

            {/* Centerpiece Padlock Authentication Illustration */}
            <div className="relative z-10 px-4 pt-2 pb-3 max-w-[330px] mx-auto">
              <svg
                viewBox="0 0 360 192"
                className="w-full h-auto select-none"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="sisma-auth-shield" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0a5496" />
                    <stop offset="100%" stopColor="#063766" />
                  </linearGradient>
                  <linearGradient id="sisma-auth-lock-body" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#ffffff" />
                    <stop offset="100%" stopColor="#e0f2fe" />
                  </linearGradient>
                  <linearGradient id="sisma-auth-shackle" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#ffffff" />
                    <stop offset="100%" stopColor="#93c5fd" />
                  </linearGradient>
                  <linearGradient id="sisma-auth-orange" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#fb923c" />
                    <stop offset="100%" stopColor="#ea580c" />
                  </linearGradient>
                  <filter id="sisma-auth-shadow" x="-20%" y="-20%" width="140%" height="140%">
                    <feDropShadow dx="0" dy="8" stdDeviation="7" floodColor="#042444" floodOpacity="0.24" />
                  </filter>
                </defs>

                {/* Subtle radar / authentication rings */}
                <circle cx="180" cy="96" r="76" fill="#ffffff" opacity="0.07" />
                <circle
                  cx="180"
                  cy="96"
                  r="60"
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth="1.4"
                  strokeDasharray="6 6"
                  opacity="0.35"
                />

                {/* Sparkle dots */}
                <circle cx="64" cy="40" r="3" fill="#ffffff" opacity="0.6" />
                <circle cx="298" cy="46" r="2.8" fill="#bae6fd" opacity="0.7" />
                <circle cx="88" cy="144" r="2.2" fill="#ffffff" opacity="0.45" />
                <path
                  d="M276 24l2 4.5 4.5 2-4.5 2-2 4.5-2-4.5-4.5-2 4.5-2 2-4.5Z"
                  fill="#fde047"
                />

                {/* Ground shadow overlapping the curved white arc */}
                <ellipse cx="180" cy="176" rx="64" ry="8" fill="#0f2942" opacity="0.14" />

                {/* Central Tilted Soft-Shadow Security Card */}
                <g transform="translate(88 56) rotate(-7)" opacity="0.92">
                  <rect width="184" height="106" rx="14" fill="#074a87" />
                  <path
                    d="M0,74 Q92,48 184,70 L184,92 Q184,106 170,106 L14,106 Q0,106 0,92 Z"
                    fill="#09589f"
                    opacity="0.6"
                  />
                  {/* Decorative security lines on left of card */}
                  <rect x="16" y="18" width="28" height="20" rx="4" fill="#ffffff" opacity="0.16" />
                  <rect x="16" y="70" width="50" height="5" rx="2.5" fill="#bae6fd" opacity="0.35" />
                  <rect x="16" y="81" width="34" height="5" rx="2.5" fill="#bae6fd" opacity="0.25" />
                </g>

                {/* Main Center Security Shield + Padlock */}
                <g filter="url(#sisma-auth-shadow)">
                  <path
                    d="M180 18 L242 40 V95 C242 134 214 159 180 171 C146 159 118 134 118 95 V40 L180 18 Z"
                    fill="url(#sisma-auth-shield)"
                    stroke="#bae6fd"
                    strokeOpacity="0.6"
                    strokeWidth="2.2"
                  />
                  <path
                    d="M180 28 L232 47 V94 C232 127 208 148 180 159 C152 148 128 127 128 94 V47 L180 28 Z"
                    fill="none"
                    stroke="#ffffff"
                    strokeOpacity="0.18"
                    strokeWidth="1.2"
                  />

                  {/* Padlock Shackle */}
                  <path
                    d="M156 80 V67 C156 53.5 166.7 43 180 43 C193.3 43 204 53.5 204 67 V80"
                    fill="none"
                    stroke="url(#sisma-auth-shackle)"
                    strokeWidth="11"
                    strokeLinecap="round"
                  />
                  <path
                    d="M156 80 V67 C156 53.5 166.7 43 180 43 C193.3 43 204 53.5 204 67 V80"
                    fill="none"
                    stroke="#ffffff"
                    strokeOpacity="0.7"
                    strokeWidth="3"
                    strokeLinecap="round"
                  />

                  {/* Padlock Body */}
                  <rect
                    x="141"
                    y="80"
                    width="78"
                    height="60"
                    rx="14"
                    fill="url(#sisma-auth-lock-body)"
                  />
                  {/* Bottom subtle bevel */}
                  <path
                    d="M141 124 H219 V126 C219 133.7 212.7 140 205 140 H155 C147.3 140 141 133.7 141 126 V124 Z"
                    fill="#bfdbfe"
                  />
                  {/* Top glossy highlight */}
                  <rect x="151" y="86" width="58" height="4" rx="2" fill="#ffffff" opacity="0.9" />

                  {/* Keyhole Ring + Accent */}
                  <circle cx="180" cy="105" r="11" fill="#0f74c7" opacity="0.14" />
                  <circle cx="180" cy="103" r="6" fill="url(#sisma-auth-orange)" />
                  <path
                    d="M177 107 H183 L184.8 122 H175.2 L177 107 Z"
                    fill="url(#sisma-auth-orange)"
                  />
                </g>

                {/* Floating Password Dots Pill (Left) */}
                <g transform="translate(42 96) rotate(-6)" filter="url(#sisma-auth-shadow)">
                  <rect width="84" height="32" rx="10" fill="#ffffff" />
                  <circle cx="17" cy="16" r="3.8" fill="#0e6cb6" />
                  <circle cx="31" cy="16" r="3.8" fill="#0e6cb6" />
                  <circle cx="45" cy="16" r="3.8" fill="#0e6cb6" />
                  <circle cx="59" cy="16" r="3.8" fill="#f97316" />
                  <rect x="70" y="10" width="2.5" height="12" rx="1.2" fill="#0e6cb6" opacity="0.45" />
                </g>

                {/* Floating Golden Key Chip (Top Left) */}
                <g transform="translate(76 34) rotate(-12)" filter="url(#sisma-auth-shadow)">
                  <rect width="38" height="38" rx="11" fill="#ffffff" />
                  <circle cx="14.5" cy="19" r="5" fill="none" stroke="#f97316" strokeWidth="2.5" />
                  <path
                    d="M19.5 19 H29 M25.5 19 V23 M29 19 V22"
                    stroke="#f97316"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                </g>

                {/* Floating Verified Checkmark Badge (Bottom Right) */}
                <g transform="translate(242 112) rotate(5)" filter="url(#sisma-auth-shadow)">
                  <rect width="52" height="52" rx="15" fill="#ffffff" />
                  <circle cx="26" cy="26" r="16" fill="#d1fae5" />
                  <path
                    d="M19 26.5 L23.8 31.3 L33.5 21"
                    stroke="#059669"
                    strokeWidth="3.4"
                    fill="none"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>

                {/* Floating Fingerprint Mini Badge (Top Right) */}
                <g transform="translate(256 44) rotate(10)" filter="url(#sisma-auth-shadow)">
                  <rect width="40" height="40" rx="11" fill="#ffffff" />
                  <path
                    d="M13 21 C13 16.5 16.2 13.5 20 13.5 C23.8 13.5 27 16.5 27 21 M16.2 24 C16.2 20.5 17.6 17 20 17 C22.4 17 23.8 20.5 23.8 24 M20 20.5 V26.5"
                    fill="none"
                    stroke="#0e6cb6"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                </g>
              </svg>
            </div>
          </div>

          {/* Bottom White Login Form Section */}
          <form
            onSubmit={handleMobileScreenLoginSubmit}
            className="relative z-10 -mt-[1px] flex-1 w-full max-w-md mx-auto px-5 pt-7 pb-[calc(var(--safe-bottom)+1.5rem)] flex flex-col bg-white"
          >
            <h2 className="text-[17px] font-bold text-[#0e6cb6] mb-3.5 px-1">
              Login
            </h2>

            {sessionExpiredMessage && (
              <div
                role="alert"
                className="mb-3 p-3 rounded-xl bg-[#dd4b39] text-white border border-red-700/30 shadow-sm flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-white" />
                <p className="flex-1 text-xs font-semibold leading-snug">
                  {sessionExpiredMessage}
                </p>
                {onDismissSessionExpired && (
                  <button
                    type="button"
                    onClick={onDismissSessionExpired}
                    aria-label="Tutup pemberitahuan sesi"
                    className="p-0.5 text-white/85 hover:text-white rounded cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}

            {loginError && (
              <div className="mb-3 p-3 text-xs text-[#dd4b39] bg-red-50 border border-red-200 rounded-xl space-y-2">
                <p>{loginError}</p>
                {loginNeedsReregister && (
                  <button
                    type="button"
                    onClick={() => openReregisterWith(loginNeedsReregister)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-lg cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Register Ulang Sekarang</span>
                  </button>
                )}
              </div>
            )}

            {/* Grouped Floating Card: Username & Password */}
            <div className="bg-white rounded-xl border border-slate-200/80 shadow-[0_3px_14px_rgba(15,41,66,0.08)] divide-y divide-slate-200/80 overflow-hidden">
              <div className="flex items-center gap-3 px-4 h-[54px]">
                <User className="w-5 h-5 text-[#0f72c3] stroke-[1.7] shrink-0" />
                <input
                  type="text"
                  value={mobileUsername}
                  onChange={(e) => {
                    setMobileUsername(e.target.value);
                    if (loginError) setLoginError('');
                  }}
                  placeholder="Username"
                  aria-label="Username atau email"
                  autoComplete="username"
                  className="w-full text-sm text-slate-800 placeholder:text-slate-400 bg-transparent focus:outline-none"
                  required
                />
              </div>

              <div className="flex items-center gap-3 px-4 h-[54px]">
                <Lock className="w-5 h-5 text-[#0f72c3] stroke-[1.7] shrink-0" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={mobilePassword}
                  onChange={(e) => {
                    setMobilePassword(e.target.value);
                    if (loginError) setLoginError('');
                  }}
                  placeholder="Password"
                  aria-label="Password"
                  autoComplete="current-password"
                  className="w-full text-sm text-slate-800 placeholder:text-slate-400 bg-transparent focus:outline-none"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                  className="p-1 text-[#0f72c3] hover:text-[#0d4d82] transition-colors shrink-0 cursor-pointer"
                >
                  {showPassword ? (
                    <Eye className="w-5 h-5 stroke-[1.7]" />
                  ) : (
                    <EyeOff className="w-5 h-5 stroke-[1.7]" />
                  )}
                </button>
              </div>
            </div>

            {/* Lupa Password? */}
            <div className="mt-3 flex justify-end px-1">
              <button
                type="button"
                onClick={() => openForgotModalWith(mobileUsername)}
                className="text-xs font-bold text-[#1e293b] hover:text-[#0e6cb6] transition-colors cursor-pointer"
              >
                Lupa Password?
              </button>
            </div>

            {/* Bottom Pinned Action Row: Login */}
            <div className="mt-3 pt-3 space-y-2">
              <button
                type="submit"
                disabled={loginSubmitting}
                className={`w-full h-12 rounded-xl text-sm font-bold text-white transition-all active:scale-[0.99] cursor-pointer disabled:opacity-60 ${
                  mobileUsername.trim() && mobilePassword.trim().length >= 4
                    ? 'bg-[#0f72c3] hover:bg-[#0c5da1] shadow-sm'
                    : 'bg-[#b5d2e8] hover:bg-[#9ec4e2]'
                }`}
              >
                {loginSubmitting ? 'Memverifikasi...' : 'Login'}
              </button>
              {onQuickMemberLogin && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileLoginModalOpen(false);
                    onQuickMemberLogin();
                  }}
                  className="w-full h-11 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[#008d4c] text-xs font-semibold flex items-center justify-center gap-2 active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer"
                >
                  <Users className="w-4 h-4 shrink-0" />
                  <span>Masuk Cepat sebagai Anggota</span>
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {/* ================= BIOMETRIC (WEBAUTHN FINGERPRINT) MODAL ================= */}
      <Modal
        isOpen={biometricOpen}
        onClose={() => {
          if (!biometric.loading) setBiometricOpen(false);
        }}
        title={
          biometricStep === 'needs_enroll' || biometricStep === 'enrolling'
            ? 'Aktifkan Login Sidik Jari'
            : 'Login Sidik Jari / Biometrik'
        }
        maxWidthClass="max-w-sm"
      >
        {biometricStep === 'needs_enroll' ? (
          <form onSubmit={(e) => void handleEnrollBiometricSubmit(e)} className="space-y-3.5">
            <div className="flex items-start gap-2.5 p-3 bg-sky-50 border border-sky-200 rounded-sm text-xs text-[#0e6cb6] leading-relaxed">
              <Fingerprint className="w-4 h-4 shrink-0 mt-0.5 text-[#0f72c3]" />
              <span>
                {biometricMessage ||
                  'Sidik jari belum terdaftar di perangkat ini. Masukkan akun Anda sekali untuk menautkan sensor sidik jari / Face ID HP.'}
              </span>
            </div>

            {biometric.isInIframe && (
              <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-sm text-[11px] text-amber-800 leading-relaxed">
                Catatan: Jika sensor sidik jari tidak muncul di pratinjau, buka aplikasi langsung di tab browser baru atau pasang ke Layar Utama (PWA).
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Email Akun
              </label>
              <input
                type="email"
                list="sisma-member-emails"
                value={biometricEnrollEmail}
                onChange={(e) => setBiometricEnrollEmail(e.target.value)}
                placeholder="nama@hijratulfata.org"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Konfirmasi Kata Sandi
              </label>
              <input
                type="password"
                value={biometricEnrollPassword}
                onChange={(e) => setBiometricEnrollPassword(e.target.value)}
                placeholder="Minimal 4 karakter"
                minLength={4}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                required
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setBiometricOpen(false)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={biometric.loading}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] disabled:opacity-50 rounded-sm cursor-pointer"
              >
                <Fingerprint className="w-4 h-4" />
                <span>Daftarkan Sidik Jari</span>
              </button>
            </div>
          </form>
        ) : (
          <div className="py-4 text-center space-y-3">
            <div
              className={`w-16 h-16 mx-auto rounded-full flex items-center justify-center transition-colors ${
                biometricStep === 'success'
                  ? 'bg-emerald-50 text-[#00a65a]'
                  : biometricStep === 'error'
                    ? 'bg-red-50 text-[#dd4b39]'
                    : 'bg-sky-50 text-[#0f72c3]'
              }`}
            >
              {biometricStep === 'success' ? (
                <CheckCircle2 className="w-8 h-8" />
              ) : biometricStep === 'error' ? (
                <AlertCircle className="w-8 h-8" />
              ) : (
                <Fingerprint className="w-8 h-8 animate-pulse" />
              )}
            </div>

            <p className="text-sm font-semibold text-[#222d32]">
              {biometricStep === 'success'
                ? `Selamat datang, ${biometricSuccessName}`
                : biometricStep === 'enrolling'
                  ? 'Mendaftarkan Sidik Jari...'
                  : biometricStep === 'error'
                    ? 'Verifikasi Belum Berhasil'
                    : 'Menunggu Sensor Sidik Jari...'}
            </p>

            <p className="text-xs text-slate-600 leading-relaxed px-2">
              {biometricMessage}
            </p>

            {biometricStep === 'error' && (
              <div className="pt-3 flex flex-wrap items-center justify-center gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => void runBiometricVerify()}
                  disabled={biometric.loading}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-sm cursor-pointer"
                >
                  <Fingerprint className="w-3.5 h-3.5" />
                  <span>Coba Lagi</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBiometricEnrollEmail(biometric.localInfo?.email || email.trim() || profile.email);
                    setBiometricEnrollPassword('');
                    setBiometricMessage('Daftarkan ulang sidik jari untuk akun pada perangkat ini.');
                    setBiometricStep('needs_enroll');
                  }}
                  className="px-3.5 py-2 text-xs font-medium text-[#0c5da1] bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-sm cursor-pointer"
                >
                  Daftarkan Ulang
                </button>
                <button
                  type="button"
                  onClick={() => setBiometricOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-sm cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            )}
          </div>
        )}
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
            : fastPreview === 'tentang'
            ? 'Fast Menu · Tentang Organisasi'
            : 'Fast Menu · Informasi Majlis'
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
              <span className="text-lg font-bold text-[#0c5da1] tabular-nums">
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

        {fastPreview === 'tentang' && (
          <div className="space-y-3.5 text-slate-700">
            <div className="flex items-center gap-3 p-3 rounded-xl bg-indigo-50 border border-indigo-100">
              <span className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                <HelpCircle className="w-5 h-5" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-[#222d32]">
                  {profile.organizationName}
                </h3>
                <p className="text-xs text-indigo-700 font-medium">
                  Sistem Informasi Manajemen Organisasi (SISMA)
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Aplikasi resmi Majlis Maulid Wat Ta&apos;lim Hijratulfata untuk mengelola data keanggotaan, jadwal kegiatan majlis, iuran kas &amp; arisan, inventaris aset, buku tamu, serta verifikasi pembayaran QRIS otomatis.
            </p>

            <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>Periode Kepengurusan</span>
              <span className="font-semibold text-slate-700">{profile.period}</span>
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
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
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
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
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
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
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

      {/* ================= FORGOT PASSWORD REQUEST MODAL ================= */}
      <Modal
        isOpen={forgotPasswordOpen}
        onClose={() => setForgotPasswordOpen(false)}
        title="Ajukan Reset Password"
        maxWidthClass="max-w-sm"
      >
        <form onSubmit={handleForgotPasswordSubmit} className="space-y-3.5">
          <p className="text-xs text-slate-600 leading-relaxed">
            Kirim pemberitahuan ke <strong>Administrator / Pengurus</strong> untuk mereset kata
            sandi Anda. Setelah disetujui, Anda dapat <strong>Register ulang</strong> dengan
            password baru tanpa kehilangan data keanggotaan.
          </p>

          {forgotStatus && (
            <div
              className={`p-3 rounded-lg border text-xs leading-relaxed space-y-2 ${
                forgotStatus.type === 'error'
                  ? 'bg-red-50 border-red-200 text-[#dd4b39]'
                  : forgotStatus.type === 'approved'
                    ? 'bg-emerald-50 border-emerald-200 text-[#008d4c]'
                    : 'bg-sky-50 border-sky-200 text-[#0c5da1]'
              }`}
            >
              <p>{forgotStatus.text}</p>
              {forgotStatus.type === 'approved' && (
                <button
                  type="button"
                  onClick={() =>
                    openReregisterWith({
                      name: forgotStatus.prefillName,
                      email: forgotStatus.prefillEmail,
                      phone: forgotStatus.prefillPhone,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Register Ulang Sekarang</span>
                </button>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nama Lengkap atau Email Akun
            </label>
            <input
              type="text"
              value={forgotIdentity}
              onChange={(e) => {
                setForgotIdentity(e.target.value);
                if (forgotStatus) setForgotStatus(null);
              }}
              placeholder="Contoh: AHMAD SYAUQI atau nama@email.com"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Catatan (Opsional)
            </label>
            <input
              type="text"
              value={forgotNote}
              onChange={(e) => setForgotNote(e.target.value)}
              maxLength={200}
              placeholder="Contoh: Lupa password setelah ganti HP"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setForgotPasswordOpen(false)}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm cursor-pointer"
            >
              Tutup
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-sm cursor-pointer"
            >
              Kirim ke Pengurus
            </button>
          </div>
        </form>
      </Modal>

      {/* ================= REGISTER NEW MEMBER MODAL ================= */}
      <Modal
        isOpen={registerModalOpen}
        onClose={() => setRegisterModalOpen(false)}
        title="Daftar / Perbarui Password Anggota"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={(e) => void handleRegisterSubmit(e)} className="space-y-3.5">
          {matchedMemberByName && (
            <div className="p-2.5 text-xs text-[#0c5da1] bg-sky-50 border border-sky-200 rounded-sm leading-relaxed">
              Data terbaca otomatis dari halaman Pengurus/Admin:{' '}
              <strong>{matchedMemberByName.name}</strong> · Jabatan:{' '}
              <strong>{matchedMemberByName.position || 'Anggota Majlis'}</strong>. Kata sandi
              akan diperbarui dan <strong>seluruh data keanggotaan tetap aman</strong>.
            </div>
          )}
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
              className="w-full px-3 py-2 text-sm uppercase placeholder:normal-case border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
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
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3] tabular-nums"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Kata Sandi
              </label>
              <div className="flex items-center border border-slate-300 rounded-sm pr-2 focus-within:border-[#0f72c3]">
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
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                required
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => openForgotModalWith(regName)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#0e6cb6] hover:underline whitespace-nowrap cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              <span>Lupa Password?</span>
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setRegisterModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm whitespace-nowrap cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={regSubmitting}
                className="px-5 py-2 text-xs font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] disabled:opacity-60 rounded-sm whitespace-nowrap cursor-pointer"
              >
                {regSubmitting ? 'Menyimpan...' : 'Daftar'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      <datalist id="sisma-member-usernames">
        <option value="Administrator">Administrator (admin@hijratulfata.org)</option>
        {members.map((m) => (
          <option key={m.id} value={m.name}>
            {m.name} ({m.position || m.division})
          </option>
        ))}
      </datalist>

      <datalist id="sisma-member-emails">
        <option value="admin@gmail.com">Administrator</option>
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
