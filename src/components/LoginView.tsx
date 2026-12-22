import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CalendarCheck,
  CheckCircle2,
  Eye,
  EyeOff,
  Fingerprint,
  HelpCircle,
  Info,
  KeyRound,
  Landmark,
  Lock,
  Mail,
  ScrollText,
  Settings,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import { useBiometricAuth } from '../hooks/useBiometricAuth';
import { recordRegisteredAccountInFirestore } from '../utils/firestoreSync';
import {
  getClientPlatformHint,
  isNativeAndroidApp,
  openDeviceBiometricSettings,
  saveClientVisitToken,
} from '../utils/nativePushHelper';
import {
  ActivityRecord,
  AdminProfile,
  MemberRecord,
  PasswordResetRequest,
  SkKepengurusanRecord,
} from '../types/sisma';
import { AppUpdateModal } from './AppUpdateModal';
import { MajlisProfileView } from './MajlisProfileView';
import {
  formatIndonesianDate,
  Modal,
  SismaLogo,
  useIsLaptopLayout,
} from './SharedUI';
import { SkPengurusView } from './SkPengurusView';

interface LoginViewProps {
  profile: AdminProfile;
  activities: ActivityRecord[];
  members: MemberRecord[];
  skPengurus?: SkKepengurusanRecord | null;
  skLoading?: boolean;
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
    serverMemberName?: string,
    serverIsAdmin?: boolean
  ) => void;
  onRegisterMember: (data: {
    name: string;
    email: string;
    phone: string;
    memberId?: string;
    position?: string;
    division?: string;
    token?: string;
    createdMember?: MemberRecord;
    updatedMember?: MemberRecord;
  }) => void;
  onFirebaseGoogleLogin?: () => Promise<{ ok: boolean; error?: string }>;
  externalLoginError?: string;
  onDismissExternalLoginError?: () => void;
  sessionExpiredMessage?: string;
  onDismissSessionExpired?: () => void;
}

const DEVICE_REGISTERED_KEY = 'sisma_device_registered_v1';
const LAST_REGISTERED_USERNAME_KEY = 'sisma_last_registered_username_v1';
const LAST_REGISTERED_EMAIL_KEY = 'sisma_last_registered_email_v1';
const LAST_MEMBER_IDENTITY_KEY = 'sisma_last_member_identity_v1';
const CREDENTIAL_TOKENS_MAP_KEY = 'sisma_cred_tokens_v1';
const LAST_LOGIN_METHOD_KEY = 'sisma_last_login_method_v1';
const LAST_GOOGLE_EMAIL_KEY = 'sisma_last_google_email_v1';
const LAST_GOOGLE_NAME_KEY = 'sisma_last_google_name_v1';

interface StoredCredBackupEntry {
  email: string;
  name?: string;
  token: string;
  updatedAt: number;
}

const readStoredCredentialBackups = (): Record<string, StoredCredBackupEntry> => {
  try {
    const raw = localStorage.getItem(CREDENTIAL_TOKENS_MAP_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, StoredCredBackupEntry> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (
        v &&
        typeof v === 'object' &&
        typeof (v as StoredCredBackupEntry).email === 'string' &&
        typeof (v as StoredCredBackupEntry).token === 'string' &&
        (v as StoredCredBackupEntry).token.length > 10
      ) {
        result[k.toLowerCase()] = {
          email: (v as StoredCredBackupEntry).email.trim().toLowerCase(),
          name:
            typeof (v as StoredCredBackupEntry).name === 'string'
              ? (v as StoredCredBackupEntry).name!.trim()
              : undefined,
          token: (v as StoredCredBackupEntry).token.trim(),
          updatedAt:
            typeof (v as StoredCredBackupEntry).updatedAt === 'number'
              ? (v as StoredCredBackupEntry).updatedAt
              : Date.now(),
        };
      }
    }
    return result;
  } catch {
    return {};
  }
};

const persistCredentialBackup = (email: string, name: string | undefined, token: string) => {
  const cleanEmail = email.trim().toLowerCase();
  const cleanToken = token.trim();
  if (!cleanEmail || !cleanToken) return;
  try {
    const map = readStoredCredentialBackups();
    map[cleanEmail] = {
      email: cleanEmail,
      ...(name?.trim() ? { name: name.trim() } : map[cleanEmail]?.name ? { name: map[cleanEmail].name } : {}),
      token: cleanToken,
      updatedAt: Date.now(),
    };
    const entries = Object.entries(map)
      .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
      .slice(0, 12);
    localStorage.setItem(CREDENTIAL_TOKENS_MAP_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore storage errors
  }
};

const removeCredentialBackup = (identifier: string) => {
  const norm = identifier.trim().toLowerCase();
  if (!norm) return;
  try {
    const map = readStoredCredentialBackups();
    let changed = false;
    for (const [key, entry] of Object.entries(map)) {
      if (
        key === norm ||
        entry.email === norm ||
        (entry.name && entry.name.trim().toLowerCase() === norm)
      ) {
        delete map[key];
        changed = true;
      }
    }
    if (changed) {
      localStorage.setItem(CREDENTIAL_TOKENS_MAP_KEY, JSON.stringify(map));
    }
  } catch {
    // ignore storage errors
  }
};

const collectBackupTokensForInput = (targetInput: string): string[] => {
  const norm = targetInput.trim().toLowerCase();
  const entries = Object.values(readStoredCredentialBackups());
  if (entries.length === 0) return [];
  const scored = entries.map((entry) => {
    const nameMatch = entry.name ? entry.name.trim().toLowerCase() === norm : false;
    const emailMatch = entry.email === norm;
    const score = emailMatch || nameMatch ? 2 : 1;
    return { entry, score };
  });
  scored.sort((a, b) => b.score - a.score || b.entry.updatedAt - a.entry.updatedAt);
  const tokens: string[] = [];
  for (const item of scored) {
    if (!tokens.includes(item.entry.token)) {
      tokens.push(item.entry.token);
    }
    if (tokens.length >= 8) break;
  }
  return tokens;
};

const readLastMemberIdentity = (): { name?: string; email?: string } | null => {
  try {
    const raw = localStorage.getItem(LAST_MEMBER_IDENTITY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { name?: unknown; email?: unknown };
    return {
      name: typeof parsed?.name === 'string' ? parsed.name.trim() : undefined,
      email: typeof parsed?.email === 'string' ? parsed.email.trim().toLowerCase() : undefined,
    };
  } catch {
    return null;
  }
};

const resolveEmailFromSavedAccounts = (userInput: string): string | null => {
  const norm = userInput.trim().toLowerCase();
  if (!norm) return null;
  const backups = Object.values(readStoredCredentialBackups());
  const matchedBackup = backups.find(
    (b) => b.email === norm || (b.name && b.name.trim().toLowerCase() === norm)
  );
  if (matchedBackup?.email) return matchedBackup.email;

  const lastIdentity = readLastMemberIdentity();
  if (
    lastIdentity?.email &&
    (lastIdentity.email === norm ||
      (lastIdentity.name && lastIdentity.name.trim().toLowerCase() === norm))
  ) {
    return lastIdentity.email;
  }
  return null;
};

const readLastLoginMethod = (): string => {
  try {
    return localStorage.getItem(LAST_LOGIN_METHOD_KEY)?.trim().toLowerCase() || '';
  } catch {
    return '';
  }
};

const readLastGoogleInfo = (): { email: string; name: string } => {
  try {
    return {
      email: localStorage.getItem(LAST_GOOGLE_EMAIL_KEY)?.trim().toLowerCase() || '',
      name: localStorage.getItem(LAST_GOOGLE_NAME_KEY)?.trim() || '',
    };
  } catch {
    return { email: '', name: '' };
  }
};

const readSavedRegisteredUsername = (): string => {
  try {
    return localStorage.getItem(LAST_REGISTERED_USERNAME_KEY)?.trim() || '';
  } catch {
    return '';
  }
};

const readSavedRegisteredEmail = (): string => {
  try {
    return localStorage.getItem(LAST_REGISTERED_EMAIL_KEY)?.trim().toLowerCase() || '';
  } catch {
    return '';
  }
};

const persistRegisteredUsername = (username: string, email?: string) => {
  const clean = username.trim();
  if (!clean) return;
  try {
    localStorage.setItem(LAST_REGISTERED_USERNAME_KEY, clean);
    if (typeof email === 'string' && email.includes('@')) {
      localStorage.setItem(LAST_REGISTERED_EMAIL_KEY, email.trim().toLowerCase());
    }
  } catch {
    // ignore storage errors
  }
};

type FastPreviewType = 'sk_pengurus' | 'jadwal' | 'profil_majlis' | 'about' | null;

export const LoginView: React.FC<LoginViewProps> = ({
  profile,
  activities,
  members,
  skPengurus = null,
  skLoading = false,
  passwordResetRequests = [],
  onRequestPasswordReset,
  onLoginSuccess,
  onRegisterMember,
  onFirebaseGoogleLogin,
  externalLoginError,
  onDismissExternalLoginError,
  sessionExpiredMessage,
  onDismissSessionExpired,
}) => {
  const [email, setEmail] = useState<string>(() => readSavedRegisteredUsername() || 'Administrator');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [loginSubmitting, setLoginSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const isLaptop = useIsLaptopLayout();

  useEffect(() => {
    if (externalLoginError) {
      setLoginError(externalLoginError);
      onDismissExternalLoginError?.();
    }
  }, [externalLoginError, onDismissExternalLoginError]);

  const handleGoogleLoginClick = async () => {
    if (!onFirebaseGoogleLogin || googleSubmitting) return;
    if (!hasRegistered) {
      setLoginError(
        'Anda belum pernah Register. Silakan tekan Register dan isi Email Aktif Anda terlebih dahulu sebelum menggunakan Masuk dengan Google.'
      );
      return;
    }
    setGoogleSubmitting(true);
    setLoginError('');
    setLoginNeedsReregister(null);
    try {
      const result = await onFirebaseGoogleLogin();
      if (!result.ok && result.error) {
        setLoginError(result.error);
      } else if (result.ok) {
        setMobileLoginModalOpen(false);
      }
    } finally {
      setGoogleSubmitting(false);
    }
  };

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
  const [regEmail, setRegEmail] = useState('');
  const [regEmailTouched, setRegEmailTouched] = useState(false);
  const [regEmailDbStatus, setRegEmailDbStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [regEmailDbValue, setRegEmailDbValue] = useState('');
  const recordedRegEmailsRef = React.useRef<Set<string>>(new Set());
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
        Boolean(sessionExpiredMessage) ||
        Boolean(readSavedRegisteredUsername()) ||
        Boolean(readSavedRegisteredEmail()) ||
        Object.keys(readStoredCredentialBackups()).length > 0 ||
        Boolean(readLastMemberIdentity()?.email) ||
        Boolean(readLastLoginMethod())
      );
    } catch {
      return Boolean(sessionExpiredMessage);
    }
  });
  const [googleUnlockOpen, setGoogleUnlockOpen] = useState(false);
  const [googleUnlockEmail, setGoogleUnlockEmail] = useState('');
  const [googleUnlockLoading, setGoogleUnlockLoading] = useState(false);
  const [googleUnlockFeedback, setGoogleUnlockFeedback] = useState<{
    type: 'error' | 'reregister';
    text: string;
    email?: string;
  } | null>(null);

  const handleCheckGoogleEligibility = async () => {
    const raw = googleUnlockEmail.trim().toLowerCase();
    const resolved =
      raw === 'admin' || raw === 'administrator' ? 'admin@gmail.com' : raw;
    if (!resolved || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resolved)) {
      setGoogleUnlockFeedback({
        type: 'error',
        text: 'Masukkan alamat email aktif yang sudah pernah Anda daftarkan.',
      });
      return;
    }
    setGoogleUnlockLoading(true);
    setGoogleUnlockFeedback(null);
    try {
      const res = await fetch('/api/auth/check-google-eligible', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resolved }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        eligible?: boolean;
        mustReregister?: boolean;
        error?: string;
      };
      if (json.eligible) {
        try {
          localStorage.setItem(DEVICE_REGISTERED_KEY, 'true');
          if (
            resolved !== 'admin@gmail.com' &&
            resolved !== 'admin@hijratulfata.org'
          ) {
            localStorage.setItem(LAST_REGISTERED_EMAIL_KEY, resolved);
          }
        } catch {
          // ignore storage errors
        }
        setHasRegistered(true);
        setGoogleUnlockOpen(false);
        setGoogleUnlockFeedback(null);
        setLoginError('');
        setRegisterSuccessMsg(
          `Email (${resolved}) terverifikasi sudah terdaftar. Silakan tekan Masuk dengan Google.`
        );
        return;
      }
      if (json.mustReregister) {
        setGoogleUnlockFeedback({
          type: 'reregister',
          text: 'Akun ini telah direset Pengurus. Silakan Register ulang terlebih dahulu.',
          email: resolved,
        });
        return;
      }
      setGoogleUnlockFeedback({
        type: 'error',
        text:
          json.error ||
          `Email (${resolved}) belum terdaftar. Silakan tekan Register dan isi Email Aktif Anda terlebih dahulu.`,
      });
    } catch {
      setGoogleUnlockFeedback({
        type: 'error',
        text: 'Gagal memeriksa status pendaftaran. Periksa koneksi internet Anda.',
      });
    } finally {
      setGoogleUnlockLoading(false);
    }
  };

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
    if (inputTokens.length >= 2) {
      const exactTokenSetMatch = members.find((m) => {
        const mTokens = stripHonorifics(m.name).split(' ').filter((t) => t.length >= 2);
        return (
          mTokens.length === inputTokens.length &&
          inputTokens.every((tok) => mTokens.includes(tok))
        );
      });
      if (exactTokenSetMatch) return exactTokenSetMatch;
    }

    return null;
  }, [members, regName]);

  const matchedDivision = matchedMemberByName?.division || '';

  useEffect(() => {
    if (!registerModalOpen || regEmailTouched) return;
    const candidateEmail = matchedMemberByName?.email?.trim().toLowerCase() || '';
    if (
      candidateEmail &&
      candidateEmail.includes('@') &&
      !candidateEmail.endsWith('@hijratulfata.org')
    ) {
      setRegEmail(candidateEmail);
    }
  }, [registerModalOpen, regEmailTouched, matchedMemberByName]);

  const recordRegisterEmailToSismaDb = React.useCallback(
    async (rawEmail: string) => {
      const normalized = rawEmail.trim().toLowerCase();
      if (
        !normalized ||
        normalized.length > 160 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized) ||
        normalized === 'admin@gmail.com' ||
        normalized === 'admin@hijratulfata.org' ||
        normalized === 'shahrur234@gmail.com' ||
        normalized.endsWith('@hijratulfata.org')
      ) {
        return;
      }
      if (recordedRegEmailsRef.current.has(normalized)) {
        setRegEmailDbStatus('saved');
        setRegEmailDbValue(normalized);
        return;
      }
      recordedRegEmailsRef.current.add(normalized);
      setRegEmailDbStatus('saving');
      const fallbackName =
        matchedMemberByName?.name ||
        regName.trim().toUpperCase() ||
        normalized.split('@')[0];
      try {
        const res = await recordRegisteredAccountInFirestore({
          email: normalized,
          memberName: fallbackName,
          memberId: matchedMemberByName?.id,
          phone: regPhone.trim() || undefined,
          position: matchedMemberByName?.position || 'Anggota Majlis',
          division: matchedDivision || undefined,
          registeredBy: 'self_register',
        });
        if (res.ok) {
          setRegEmailDbStatus('saved');
          setRegEmailDbValue(normalized);
          try {
            localStorage.setItem(DEVICE_REGISTERED_KEY, 'true');
            localStorage.setItem(LAST_REGISTERED_EMAIL_KEY, normalized);
          } catch {
            // ignore storage errors
          }
          setHasRegistered(true);
        } else {
          recordedRegEmailsRef.current.delete(normalized);
          setRegEmailDbStatus('error');
        }
      } catch {
        recordedRegEmailsRef.current.delete(normalized);
        setRegEmailDbStatus('error');
      }
    },
    [matchedDivision, matchedMemberByName, regName, regPhone]
  );

  useEffect(() => {
    if (!registerModalOpen) return;
    const normalized = regEmail.trim().toLowerCase();
    if (
      !normalized ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized) ||
      normalized === 'admin@gmail.com' ||
      normalized === 'admin@hijratulfata.org' ||
      normalized === 'shahrur234@gmail.com' ||
      normalized.endsWith('@hijratulfata.org')
    ) {
      if (regEmailDbStatus !== 'idle') setRegEmailDbStatus('idle');
      return;
    }
    if (recordedRegEmailsRef.current.has(normalized)) {
      setRegEmailDbStatus('saved');
      setRegEmailDbValue(normalized);
      return;
    }
    const timer = window.setTimeout(() => {
      void recordRegisterEmailToSismaDb(normalized);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [registerModalOpen, regEmail, regEmailDbStatus, recordRegisterEmailToSismaDb]);

  const biometric = useBiometricAuth();
  const lastLoginMethod = readLastLoginMethod();
  const lastGoogleInfo = readLastGoogleInfo();
  const showGooglePreviousHint =
    lastLoginMethod === 'google' &&
    Boolean(lastGoogleInfo.email) &&
    !readStoredCredentialBackups()[lastGoogleInfo.email];
  const showLoginActions =
    hasRegistered ||
    Boolean(sessionExpiredMessage) ||
    Boolean(biometric.localInfo?.email) ||
    Boolean(lastRegisteredUsername) ||
    Boolean(lastLoginMethod);

  useEffect(() => {
    if (lastRegisteredUsername) return;
    // Jangan otomatis isi username form password memakai nama profil akun Google yang baru logout
    if (readLastLoginMethod() === 'google' && !biometric.localInfo?.email) {
      return;
    }
    const lastIdentity = readLastMemberIdentity();
    const candidate =
      biometric.localInfo?.displayName?.trim() ||
      biometric.localInfo?.email?.trim() ||
      lastIdentity?.name?.trim() ||
      (hasRegistered &&
      profile?.name &&
      profile.name.trim() !== 'Administrator' &&
      profile.name.trim() !== 'Admin Majlis'
        ? profile.name.trim()
        : '');
    if (!candidate) return;
    const candidateEmail =
      biometric.localInfo?.email?.trim() || lastIdentity?.email || undefined;
    persistRegisteredUsername(candidate, candidateEmail);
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
    const cleanPrefillEmail = prefill.email ? prefill.email.trim().toLowerCase() : '';
    const usablePrefillEmail =
      cleanPrefillEmail.includes('@') && !cleanPrefillEmail.endsWith('@hijratulfata.org')
        ? cleanPrefillEmail
        : '';
    setRegEmail(usablePrefillEmail);
    setRegEmailTouched(Boolean(usablePrefillEmail));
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
    targetPassword: string,
    rawUserInput?: string
  ): Promise<{
    ok: boolean;
    isAdmin?: boolean;
    email?: string;
    token?: string;
    credentialToken?: string;
    position?: string;
    memberName?: string;
    code?: string;
    error?: string;
  }> => {
    try {
      const credentialTokens = collectBackupTokensForInput(rawUserInput || targetEmail);
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: targetEmail,
          password: targetPassword,
          platform: getClientPlatformHint(),
          ...(credentialTokens.length > 0 ? { credentialTokens } : {}),
        }),
      });
      const contentType = res.headers.get('content-type') || '';
      const payload = contentType.includes('application/json')
        ? ((await res.json()) as {
            ok?: boolean;
            isAdmin?: boolean;
            email?: string;
            token?: string;
            visitToken?: string;
            credentialToken?: string;
            position?: string;
            memberName?: string;
            code?: string;
            error?: string;
          })
        : null;

      if (!res.ok || !payload?.ok) {
        if (payload?.code === 'PASSWORD_RESET_REQUIRED') {
          removeCredentialBackup(targetEmail);
          if (rawUserInput) removeCredentialBackup(rawUserInput);
        }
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

      const verifiedEmail = (payload.email || targetEmail).trim().toLowerCase();
      if (typeof payload.visitToken === 'string' && payload.visitToken) {
        saveClientVisitToken(payload.visitToken);
      }
      if (typeof payload.credentialToken === 'string' && payload.credentialToken) {
        persistCredentialBackup(
          verifiedEmail,
          typeof payload.memberName === 'string' ? payload.memberName : undefined,
          payload.credentialToken
        );
      }
      return {
        ok: true,
        isAdmin: typeof payload.isAdmin === 'boolean' ? payload.isAdmin : undefined,
        email: payload.email || targetEmail,
        token: typeof payload.token === 'string' ? payload.token : undefined,
        credentialToken:
          typeof payload.credentialToken === 'string' ? payload.credentialToken : undefined,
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
    const matchedByNameList = members.filter(
      (m) => m.name.trim().toLowerCase() === lower
    );
    const matchedByEmail = members.find(
      (m) => m.email.trim().toLowerCase() === lower
    );
    const savedRegName = readSavedRegisteredUsername().toLowerCase();
    const savedRegEmail = readSavedRegisteredEmail();
    const savedAccountEmail = !lower.includes('@')
      ? resolveEmailFromSavedAccounts(trimmedInput)
      : null;
    const preferSavedRegEmail =
      !lower.includes('@') &&
      Boolean(savedRegEmail) &&
      savedRegEmail !== 'admin@gmail.com' &&
      savedRegEmail !== 'admin@hijratulfata.org' &&
      savedRegName === lower;
    const singleMatchedByName =
      matchedByNameList.length === 1 ? matchedByNameList[0] : undefined;
    const matchedMember =
      matchedByEmail ||
      (preferSavedRegEmail
        ? members.find((m) => m.email.trim().toLowerCase() === savedRegEmail)
        : undefined) ||
      (savedAccountEmail
        ? members.find((m) => m.email.trim().toLowerCase() === savedAccountEmail)
        : undefined) ||
      singleMatchedByName ||
      matchedByNameList[0];
    const resolvedEmail =
      lower === 'admin' || lower === 'administrator'
        ? 'admin@gmail.com'
        : preferSavedRegEmail
          ? savedRegEmail
          : savedAccountEmail || singleMatchedByName?.email || trimmedInput;

    setLoginSubmitting(true);
    setLoginError('');
    setLoginNeedsReregister(null);
    const result = await verifyCredentialsWithServer(
      resolvedEmail,
      password.trim(),
      trimmedInput
    );
    setLoginSubmitting(false);

    if (!result.ok) {
      const matchedGoogleAccount =
        Boolean(lastGoogleInfo.email) &&
        (resolvedEmail.trim().toLowerCase() === lastGoogleInfo.email ||
          (Boolean(lastGoogleInfo.name) &&
            lastGoogleInfo.name.trim().toLowerCase() === lower));
      if (result.code === 'REGISTRATION_REQUIRED' && matchedGoogleAccount) {
        setLoginError(
          `Akun (${lastGoogleInfo.email}) sebelumnya masuk dengan Google dan belum memiliki kata sandi manual. Klik "Masuk dengan Google" di bawah, atau buat kata sandi lewat tombol di bawah ini.`
        );
      } else {
        setLoginError(result.error || 'Username atau kata sandi tidak sesuai.');
      }
      if (
        result.code === 'PASSWORD_RESET_REQUIRED' ||
        result.code === 'REGISTRATION_REQUIRED'
      ) {
        setLoginNeedsReregister({
          name: matchedMember?.name || (!trimmedInput.includes('@') ? trimmedInput : ''),
          email: resolvedEmail,
          phone: matchedMember?.phone && matchedMember.phone !== '-' ? matchedMember.phone : '',
        });
      }
      return;
    }

    const finalLoginEmail = result.email || matchedMember?.email || resolvedEmail;
    const savedName = result.memberName || matchedMember?.name || trimmedInput;
    try {
      localStorage.setItem(LAST_LOGIN_METHOD_KEY, 'password');
      localStorage.setItem(DEVICE_REGISTERED_KEY, 'true');
    } catch {
      // ignore
    }
    setHasRegistered(true);
    persistRegisteredUsername(savedName, finalLoginEmail);
    setLastRegisteredUsername(savedName);
    setMobileLoginModalOpen(false);
    onLoginSuccess(
      finalLoginEmail,
      result.token,
      result.position || matchedMember?.position,
      result.memberName || matchedMember?.name,
      result.isAdmin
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
    const matchedByNameList = members.filter(
      (m) => m.name.trim().toLowerCase() === lower
    );
    const matchedByEmail = members.find(
      (m) => m.email.trim().toLowerCase() === lower
    );
    const savedRegName = readSavedRegisteredUsername().toLowerCase();
    const savedRegEmail = readSavedRegisteredEmail();
    const savedAccountEmail = !lower.includes('@')
      ? resolveEmailFromSavedAccounts(trimmedUser)
      : null;
    const preferSavedRegEmail =
      !lower.includes('@') &&
      Boolean(savedRegEmail) &&
      savedRegEmail !== 'admin@gmail.com' &&
      savedRegEmail !== 'admin@hijratulfata.org' &&
      savedRegName === lower;
    const singleMatchedByName =
      matchedByNameList.length === 1 ? matchedByNameList[0] : undefined;
    const matchedMember =
      matchedByEmail ||
      (preferSavedRegEmail
        ? members.find((m) => m.email.trim().toLowerCase() === savedRegEmail)
        : undefined) ||
      (savedAccountEmail
        ? members.find((m) => m.email.trim().toLowerCase() === savedAccountEmail)
        : undefined) ||
      singleMatchedByName ||
      matchedByNameList[0];
    const resolvedEmail =
      lower === 'admin' || lower === 'administrator'
        ? 'admin@gmail.com'
        : preferSavedRegEmail
          ? savedRegEmail
          : savedAccountEmail || singleMatchedByName?.email || trimmedUser;

    setLoginSubmitting(true);
    setLoginError('');
    setLoginNeedsReregister(null);
    const result = await verifyCredentialsWithServer(
      resolvedEmail,
      mobilePassword.trim(),
      trimmedUser
    );
    setLoginSubmitting(false);

    if (!result.ok) {
      const matchedGoogleAccount =
        Boolean(lastGoogleInfo.email) &&
        (resolvedEmail.trim().toLowerCase() === lastGoogleInfo.email ||
          (Boolean(lastGoogleInfo.name) &&
            lastGoogleInfo.name.trim().toLowerCase() === lower));
      if (result.code === 'REGISTRATION_REQUIRED' && matchedGoogleAccount) {
        setLoginError(
          `Akun (${lastGoogleInfo.email}) sebelumnya masuk dengan Google dan belum memiliki kata sandi manual. Klik "Masuk dengan Google" di bawah, atau buat kata sandi lewat tombol di bawah ini.`
        );
      } else {
        setLoginError(result.error || 'Username/email atau password salah.');
      }
      if (
        result.code === 'PASSWORD_RESET_REQUIRED' ||
        result.code === 'REGISTRATION_REQUIRED'
      ) {
        setLoginNeedsReregister({
          name: matchedMember?.name || (!trimmedUser.includes('@') ? trimmedUser : ''),
          email: resolvedEmail,
          phone: matchedMember?.phone && matchedMember.phone !== '-' ? matchedMember.phone : '',
        });
      }
      return;
    }

    const finalLoginEmail = result.email || matchedMember?.email || resolvedEmail;
    const savedName = result.memberName || matchedMember?.name || trimmedUser;
    try {
      localStorage.setItem(LAST_LOGIN_METHOD_KEY, 'password');
      localStorage.setItem(DEVICE_REGISTERED_KEY, 'true');
    } catch {
      // ignore
    }
    setHasRegistered(true);
    persistRegisteredUsername(savedName, finalLoginEmail);
    setLastRegisteredUsername(savedName);
    setEmail(savedName);
    setPassword('');
    setForgotPasswordOpen(false);
    setMobileLoginModalOpen(false);
    onLoginSuccess(
      finalLoginEmail,
      result.token,
      result.position || matchedMember?.position,
      result.memberName || matchedMember?.name,
      result.isAdmin
    );
  };

  const openRegisterModal = () => {
    setMobileLoginModalOpen(false);
    setRegisterError('');
    setRegEmail('');
    setRegEmailTouched(false);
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
    const normalizedRegEmail = regEmail.trim().toLowerCase();
    if (
      !normalizedRegEmail ||
      normalizedRegEmail.length > 160 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedRegEmail)
    ) {
      setRegisterError('Masukkan alamat email aktif yang valid (contoh: nama@gmail.com).');
      return;
    }
    if (
      normalizedRegEmail === 'admin@gmail.com' ||
      normalizedRegEmail === 'admin@hijratulfata.org' ||
      normalizedRegEmail === 'shahrur234@gmail.com'
    ) {
      setRegisterError('Akun administrator tidak dapat digunakan untuk pendaftaran anggota.');
      return;
    }
    const cleanRegPassword = regPassword.trim();
    if (cleanRegPassword.length < 4) {
      setRegisterError('Kata sandi minimal 4 karakter.');
      return;
    }
    if (cleanRegPassword !== regConfirmPassword.trim()) {
      setRegisterError('Konfirmasi kata sandi tidak cocok.');
      return;
    }

    setRegSubmitting(true);
    setRegisterError('');
    let issuedToken: string | undefined;
    let issuedCredentialToken: string | undefined;
    let resolvedPosition = matchedMemberByName?.position || 'Anggota Majlis';
    let resolvedDivision = matchedDivision;
    let serverMatchedName = matchedMemberByName?.name;
    let resolvedEmail = normalizedRegEmail;
    let createdMemberFromServer: MemberRecord | undefined;
    let updatedMemberFromServer: MemberRecord | undefined;
    let serverFirestoreRegisteredOk = false;
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: normalizedRegEmail,
          name: matchedMemberByName?.name || regName.trim(),
          phone: regPhone.trim(),
          platform: getClientPlatformHint(),
          ...(matchedMemberByName?.id ? { matchedMemberId: matchedMemberByName.id } : {}),
          password: cleanRegPassword,
        }),
      });
      const contentType = res.headers.get('content-type') || '';
      const payload = contentType.includes('application/json')
        ? ((await res.json()) as {
            ok?: boolean;
            error?: string;
            token?: string;
            visitToken?: string;
            credentialToken?: string;
            email?: string;
            memberName?: string;
            position?: string;
            division?: string;
            member?: MemberRecord;
            updatedMember?: MemberRecord;
            firestoreRegisteredOk?: boolean;
          })
        : null;
      if (!res.ok || !payload?.ok) {
        if (
          res.status === 409 &&
          typeof payload?.error === 'string' &&
          payload.error.includes('sudah terdaftar') &&
          !payload.error.includes('anggota lain')
        ) {
          void recordRegisterEmailToSismaDb(normalizedRegEmail);
        }
        setRegisterError(
          payload?.error || 'Gagal menyimpan kata sandi baru di server. Coba lagi.'
        );
        return;
      }
      issuedToken = typeof payload.token === 'string' ? payload.token : undefined;
      if (typeof payload.visitToken === 'string' && payload.visitToken) {
        saveClientVisitToken(payload.visitToken);
      }
      issuedCredentialToken =
        typeof payload.credentialToken === 'string' ? payload.credentialToken : undefined;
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
      if (payload.member && typeof payload.member === 'object') {
        createdMemberFromServer = payload.member;
      }
      if (payload.updatedMember && typeof payload.updatedMember === 'object') {
        updatedMemberFromServer = payload.updatedMember;
      }
      if (payload.firestoreRegisteredOk === true) {
        serverFirestoreRegisteredOk = true;
      }
    } catch {
      setRegisterError('Tidak dapat terhubung ke server untuk menyimpan kata sandi.');
      return;
    }

    const finalMemberName = serverMatchedName || regName.trim().toUpperCase();

    let firestoreSynced = serverFirestoreRegisteredOk;
    try {
      const fsRes = await recordRegisteredAccountInFirestore({
        email: resolvedEmail,
        memberName: finalMemberName,
        memberId:
          matchedMemberByName?.id ||
          createdMemberFromServer?.id ||
          updatedMemberFromServer?.id,
        phone: regPhone.trim(),
        position: resolvedPosition,
        division: resolvedDivision || undefined,
        registeredBy: 'self_register',
      });
      firestoreSynced = serverFirestoreRegisteredOk || fsRes.ok;
    } catch {
      firestoreSynced = serverFirestoreRegisteredOk;
    } finally {
      setRegSubmitting(false);
    }

    try {
      localStorage.setItem(DEVICE_REGISTERED_KEY, 'true');
      localStorage.setItem(LAST_LOGIN_METHOD_KEY, 'password');
    } catch {
      // ignore storage errors
    }
    if (issuedCredentialToken) {
      persistCredentialBackup(resolvedEmail, finalMemberName, issuedCredentialToken);
    }
    persistRegisteredUsername(finalMemberName, resolvedEmail);
    setHasRegistered(true);
    setLastRegisteredUsername(finalMemberName);
    setEmail(finalMemberName);
    setMobileUsername(finalMemberName);
    setPassword('');
    setMobilePassword('');
    setLoginError('');
    setLoginNeedsReregister(null);
    setRegisterSuccessMsg(
      firestoreSynced
        ? `Pendaftaran berhasil (${resolvedEmail}). Silakan Login atau gunakan Masuk dengan Google.`
        : `Pendaftaran akun berhasil (${resolvedEmail}), namun sinkronisasi ke Firebase gagal. Anda sudah bisa Login; jika Masuk dengan Google terkendala, daftar ulang saat koneksi stabil.`
    );
    setRegisterModalOpen(false);
    onRegisterMember({
      name: finalMemberName,
      email: resolvedEmail,
      phone: regPhone.trim(),
      memberId:
        matchedMemberByName?.id ||
        createdMemberFromServer?.id ||
        updatedMemberFromServer?.id,
      position: resolvedPosition,
      division: resolvedDivision || undefined,
      token: issuedToken,
      createdMember: createdMemberFromServer,
      updatedMember: updatedMemberFromServer,
    });
  };

  const handleOpenPhoneSettings = async () => {
    const opened = await openDeviceBiometricSettings();
    if (!opened) {
      if (isNativeAndroidApp()) {
        setBiometricMessage(
          'Aplikasi Android (APK) Anda versi lama belum mendukung pintasan otomatis ke Pengaturan HP. Silakan perbarui/rebuild APK SISMA terbaru, atau buka Pengaturan > Keamanan / Biometrik > Sidik Jari secara manual di HP Anda.'
        );
      } else {
        setBiometricMessage(
          'Browser tidak dapat membuka pengaturan HP secara otomatis. Buka Pengaturan > Keamanan / Biometrik > Sidik Jari di HP Anda untuk mendaftarkan sidik jari terlebih dahulu.'
        );
      }
    }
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
        onLoginSuccess(
          result.email,
          result.token,
          result.position,
          result.displayName,
          result.isAdmin
        );
      }, 600);
      return;
    }

    if (result.code === 'PLUGIN_MISSING') {
      setBiometricStep('error');
      setBiometricMessage(
        result.message ||
          'Fitur sidik jari di aplikasi Android memerlukan pembaruan APK terbaru. Silakan install ulang / rebuild APK SISMA.'
      );
      return;
    }

    if (result.code === 'NONE_ENROLLED') {
      setBiometricEnrollEmail(biometric.localInfo?.email || email.trim() || profile.email);
      setBiometricEnrollPassword('');
      setBiometricStep('needs_enroll');
      const opened = await openDeviceBiometricSettings();
      setBiometricMessage(
        opened
          ? 'Sidik jari belum terdaftar di HP Anda. Mengarahkan ke Pengaturan HP untuk mendaftarkan sidik jari, lalu kembali ke sini untuk menautkan ke akun SISMA.'
          : result.message ||
              'Sidik jari belum terdaftar di HP Anda. Buka Pengaturan HP > Keamanan / Biometrik > Sidik Jari untuk mendaftarkannya.'
      );
      return;
    }

    if (result.code === 'NO_CREDENTIAL') {
      setBiometricEnrollEmail(biometric.localInfo?.email || email.trim() || profile.email);
      setBiometricEnrollPassword('');
      setBiometricStep('needs_enroll');
      setBiometricMessage(
        result.message ||
          (isNativeAndroidApp()
            ? 'Sidik jari belum ditautkan ke akun SISMA pada HP ini. Masukkan email dan kata sandi sekali untuk mengaktifkannya.'
            : 'Sidik jari belum terdaftar. Jika belum aktif di perangkat Anda, buka Pengaturan HP > Keamanan / Biometrik > Sidik Jari, lalu daftarkan akun di bawah ini.')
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
    if (isNativeAndroidApp() && biometric.isNativePluginMissing) {
      setBiometricStep('error');
      setBiometricMessage(
        'Fitur sidik jari di aplikasi Android memerlukan pembaruan APK terbaru. Silakan install ulang / rebuild APK SISMA agar sensor sidik jari HP dapat digunakan langsung.'
      );
      return;
    }
    if (!biometric.isSupported && !isNativeAndroidApp()) {
      setBiometricStep('error');
      setBiometricMessage(
        'Browser ini belum mendukung sensor sidik jari / Face ID (WebAuthn). Gunakan Chrome atau Safari versi terbaru dan pastikan sidik jari aktif di Pengaturan HP.'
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
      targetEmail === 'admin@gmail.com' ||
      targetEmail === 'admin@hijratulfata.org'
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

    const result = await biometric.registerBiometric(
      targetEmail,
      displayName,
      biometricEnrollPassword
    );
    if (result.ok && result.email) {
      setEmail(result.email);
      setBiometricStep('success');
      setBiometricSuccessName(result.displayName || result.email);
      setBiometricMessage('Sidik jari berhasil didaftarkan! Mengarahkan ke Beranda...');
      window.setTimeout(() => {
        setBiometricOpen(false);
        onLoginSuccess(
          result.email,
          result.token || credCheck.token,
          result.position || credCheck.position,
          result.displayName || credCheck.memberName,
          result.isAdmin ?? credCheck.isAdmin
        );
      }, 750);
      return;
    }

    if (result.code === 'NONE_ENROLLED') {
      setBiometricStep('needs_enroll');
      const opened = await openDeviceBiometricSettings();
      setBiometricMessage(
        opened
          ? 'Sidik jari belum terdaftar di HP Anda. Mengarahkan ke Pengaturan HP untuk mendaftarkan sidik jari terlebih dahulu.'
          : result.message || 'Sidik jari belum terdaftar di HP Anda. Buka Pengaturan HP terlebih dahulu.'
      );
      return;
    }

    setBiometricStep('error');
    setBiometricMessage(result.message || 'Gagal mendaftarkan sidik jari di perangkat ini.');
  };

  const fastMenuItems = [
    {
      id: 'sk_pengurus' as const,
      label: 'SK Pengurus',
      icon: ScrollText,
      tint: 'bg-violet-50 text-[#7c3aed]',
    },
    {
      id: 'jadwal' as const,
      label: 'Jadwal',
      icon: CalendarCheck,
      tint: 'bg-sky-50 text-[#0e6cb6]',
    },
    {
      id: 'profil_majlis' as const,
      label: 'Profil Majlis',
      icon: Landmark,
      tint: 'bg-pink-50 text-[#ec4899]',
    },
    {
      id: 'about' as const,
      label: 'About',
      icon: HelpCircle,
      tint: 'bg-indigo-50 text-[#4f46e5]',
    },
  ];

  const renderGoogleUnlockHelper = (compact = false) => {
    if (hasRegistered) return null;
    return (
      <div className="space-y-1.5 px-1">
        <p className="text-[11px] text-center text-amber-700 leading-snug">
          Silakan tekan <strong>Register</strong> dan isi <strong>Email Aktif</strong> terlebih dahulu untuk mengaktifkan Masuk dengan Google.
        </p>
        <div className="text-center">
          <button
            type="button"
            onClick={() => {
              setGoogleUnlockOpen((prev) => !prev);
              setGoogleUnlockFeedback(null);
            }}
            className="text-[11px] font-semibold text-[#0e6cb6] hover:underline cursor-pointer"
          >
            {googleUnlockOpen
              ? 'Tutup verifikasi perangkat lain'
              : 'Sudah daftar di perangkat lain? Verifikasi Email Google'}
          </button>
        </div>
        {googleUnlockOpen && (
          <div className="p-2.5 rounded-lg bg-sky-50/80 border border-sky-200 space-y-2 text-left">
            <div className="flex gap-1.5">
              <input
                type="text"
                value={googleUnlockEmail}
                onChange={(e) => {
                  setGoogleUnlockEmail(e.target.value);
                  if (googleUnlockFeedback) setGoogleUnlockFeedback(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleCheckGoogleEligibility();
                  }
                }}
                placeholder="Email Google terdaftar"
                aria-label="Email Google terdaftar"
                className={`flex-1 min-w-0 px-2.5 ${compact ? 'py-1.5' : 'py-2'} text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0f72c3]`}
              />
              <button
                type="button"
                disabled={googleUnlockLoading}
                onClick={() => void handleCheckGoogleEligibility()}
                className="px-3 py-1.5 rounded-md bg-[#0f72c3] hover:bg-[#0c5da1] disabled:opacity-60 text-white text-xs font-semibold shrink-0 cursor-pointer"
              >
                {googleUnlockLoading ? 'Cek...' : 'Aktifkan'}
              </button>
            </div>
            {googleUnlockFeedback && (
              <div className="text-[11px] text-[#dd4b39] space-y-1.5 leading-snug">
                <p>{googleUnlockFeedback.text}</p>
                {googleUnlockFeedback.type === 'reregister' && (
                  <button
                    type="button"
                    onClick={() =>
                      openReregisterWith({ email: googleUnlockFeedback.email || googleUnlockEmail })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded cursor-pointer"
                  >
                    <UserPlus className="w-3 h-3" />
                    <span>Register Ulang</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  // Shared Harlah banner image blended seamlessly into the login hero blue
  const renderWelcomeIllustration = (variant: 'mobile' | 'desktop' = 'mobile') => (
    <div
      className={
        variant === 'desktop'
          ? '-mx-10 w-[calc(100%+5rem)] select-none overflow-hidden'
          : 'w-full sm:max-w-[480px] sm:mx-auto select-none overflow-hidden'
      }
    >
      <img
        src="/assets/aistudio/Gemini_Generated_Image__8__0839378c.jpeg"
        alt="Selamat & Sukses Atas Terselenggaranya Harlah Ke-3 SISMA"
        className={
          variant === 'desktop'
            ? 'w-full h-auto block [mask-image:linear-gradient(to_bottom,transparent_0%,black_7%,black_90%,transparent_100%)]'
            : 'w-full h-auto block [mask-image:linear-gradient(to_bottom,transparent_0%,black_6%,black_90%,transparent_100%)] sm:[mask-image:radial-gradient(ellipse_96%_94%_at_50%_50%,black_78%,transparent_100%)]'
        }
        draggable={false}
      />
    </div>
  );

  return (
    <div className="min-h-screen bg-[#ecf0f5] text-[#222d32]">
      {!isLaptop ? (
        /* ================= MOBILE & TABLET LOGIN VIEW ================= */
        <div className="min-h-screen flex flex-col bg-white">
        {/* Top Blue Hero with Curved Bottom */}
        <div className="relative bg-gradient-to-b from-[#1379cd] via-[#1174c6] to-[#0f6ab9] text-white pt-safe-login pb-6 flex flex-col items-center overflow-hidden">
          {/* Label Versi Aplikasi di Pojok Kiri Atas */}
          <span className="absolute top-[calc(var(--safe-top)+0.5rem)] left-3.5 z-10 text-[11px] font-medium tracking-wide text-white/90 select-none pointer-events-none">
            Versi 2.0.0.26
          </span>

          <div className="px-6 flex flex-col items-center w-full">
            <SismaLogo sizeClass="w-14 h-14" />
            <h1 className="mt-4 text-xl font-bold tracking-tight text-center">
              Hai, Selamat Datang!
            </h1>
            <p className="mt-1 text-xs text-white/90 text-center">
              {profile.organizationName}
            </p>
          </div>

          <div className="mt-3 w-full">{renderWelcomeIllustration('mobile')}</div>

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

            {loginError && !mobileLoginModalOpen && (
              <div
                role="alert"
                className="mb-3.5 p-3 rounded-xl bg-red-50 text-[#dd4b39] border border-red-200 shadow-2xs flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#dd4b39]" />
                <p className="flex-1 text-xs font-medium leading-snug">{loginError}</p>
                <button
                  type="button"
                  onClick={() => setLoginError('')}
                  aria-label="Tutup pesan gagal masuk"
                  className="p-0.5 text-red-700/70 hover:text-red-900 rounded cursor-pointer shrink-0"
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
                Akses cepat melihat SK Pengurus, jadwal kegiatan majlis, profil majlis, dan informasi tentang aplikasi tanpa perlu masuk terlebih dahulu.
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

          {/* Primary & secondary CTAs: Login/Register on top, Masuk dengan Google at bottom */}
          <div className="mt-5 space-y-2">
            {showLoginActions ? (
              <div className="flex items-center gap-2">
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
                  className="flex-1 h-12 rounded-xl bg-[#0f72c3] hover:bg-[#0c5da1] text-white text-sm font-semibold shadow-sm active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer"
                >
                  Login
                </button>
                <button
                  type="button"
                  onClick={handleBiometricLogin}
                  disabled={biometric.loading}
                  aria-label="Login dengan Sidik Jari"
                  title="Login dengan Sidik Jari"
                  className="w-12 h-12 shrink-0 rounded-xl border border-[#0f72c3]/30 bg-sky-50 hover:bg-sky-100 text-[#0f72c3] flex items-center justify-center shadow-sm active:scale-[0.98] transition-all cursor-pointer disabled:opacity-60"
                >
                  <Fingerprint className="w-5 h-5" />
                </button>
              </div>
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

            {onFirebaseGoogleLogin && (
              <>
                <div className="flex items-center gap-2.5 pt-1">
                  <span className="h-px flex-1 bg-slate-200" />
                  <span className="text-[11px] font-medium text-slate-400">atau</span>
                  <span className="h-px flex-1 bg-slate-200" />
                </div>
                <button
                  type="button"
                  disabled={!hasRegistered || googleSubmitting}
                  onClick={() => void handleGoogleLoginClick()}
                  className={`w-full h-11 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-all whitespace-nowrap ${
                    hasRegistered
                      ? 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700 shadow-2xs active:scale-[0.99] cursor-pointer disabled:opacity-60'
                      : 'border-slate-200 bg-slate-100 text-slate-400 opacity-75 cursor-not-allowed'
                  }`}
                >
                  <svg className={`w-4 h-4 shrink-0 ${!hasRegistered ? 'grayscale opacity-60' : ''}`} viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z" />
                    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24z" />
                    <path fill="#FBBC05" d="M5.28 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.28a12 12 0 0 0 0 10.8l4-3.1z" />
                    <path fill="#EA4335" d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.94 1.19 15.23 0 12 0A12 12 0 0 0 1.28 6.6l4 3.1c.95-2.84 3.6-4.95 6.72-4.95z" />
                  </svg>
                  <span>
                    {googleSubmitting ? 'Menghubungkan...' : 'Masuk dengan Google'}
                  </span>
                </button>
                {renderGoogleUnlockHelper(true)}
              </>
            )}
          </div>
        </div>
      </div>
      ) : (
      /* ================= LAPTOP & DESKTOP LOGIN VIEW ================= */
      <div className="flex min-h-screen items-center justify-center p-6 xl:p-8 bg-[#ecf0f5]">
        <div className="w-full max-w-4xl xl:max-w-5xl bg-white rounded-2xl shadow-md border border-slate-200/90 overflow-hidden grid grid-cols-12">
          {/* Left Blue Welcome Column */}
          <div className="col-span-6 bg-gradient-to-b from-[#1379cd] via-[#1174c6] to-[#0f6ab9] text-white p-10 flex flex-col justify-between relative overflow-hidden">
            {/* Label Versi Aplikasi di Pojok Kiri Atas Desktop */}
            <span className="absolute top-4 left-5 text-[11px] font-medium tracking-wide text-white/80 select-none pointer-events-none">
              Versi 2.0.0.26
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

            <div className="my-5 text-center">
              <h1 className="text-2xl font-bold tracking-tight">
                Hai, Selamat Datang!
              </h1>
              <p className="mt-1.5 text-sm text-white/90">
                Kelola jadwal maulid &amp; ta&apos;lim, SK pengurus, data anggota, arisan, dan inventaris dalam satu sistem.
              </p>
              <div className="mt-5">{renderWelcomeIllustration('desktop')}</div>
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
                      <span className="text-[11px] font-medium text-white text-center leading-tight">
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

                {showGooglePreviousHint && !loginError && (
                  <div
                    role="status"
                    className="p-3 rounded-lg bg-sky-50 text-[#0c5da1] border border-sky-200 flex items-start gap-2.5"
                  >
                    <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#0f72c3]" />
                    <p className="flex-1 text-xs leading-snug">
                      Anda terakhir masuk memakai Google (<strong>{lastGoogleInfo.email}</strong>). Klik <strong>Masuk dengan Google</strong> di bawah untuk langsung masuk kembali.
                    </p>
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
                        if (loginNeedsReregister) setLoginNeedsReregister(null);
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
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (loginError) setLoginError('');
                        if (loginNeedsReregister) setLoginNeedsReregister(null);
                      }}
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
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={loginSubmitting}
                      className="flex-1 h-11 rounded-lg bg-[#0f72c3] hover:bg-[#0c5da1] disabled:opacity-60 text-white text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {loginSubmitting ? 'Memverifikasi...' : 'Login'}
                    </button>
                    <button
                      type="button"
                      onClick={handleBiometricLogin}
                      disabled={biometric.loading}
                      aria-label="Login dengan Sidik Jari"
                      title="Login dengan Sidik Jari"
                      className="w-11 h-11 shrink-0 rounded-lg border border-[#0f72c3]/30 bg-sky-50 hover:bg-sky-100 text-[#0f72c3] flex items-center justify-center transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <Fingerprint className="w-5 h-5" />
                    </button>
                  </div>

                  {!hasRegistered && (
                    <button
                      type="button"
                      onClick={openRegisterModal}
                      className="w-full h-11 rounded-lg border border-[#0f72c3] bg-white hover:bg-sky-50 text-[#0e6cb6] text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4 shrink-0" />
                      <span>Register</span>
                    </button>
                  )}

                  {onFirebaseGoogleLogin && (
                    <>
                      <div className="flex items-center gap-2.5 pt-1">
                        <span className="h-px flex-1 bg-slate-200" />
                        <span className="text-[11px] font-medium text-slate-400">atau</span>
                        <span className="h-px flex-1 bg-slate-200" />
                      </div>
                      <button
                        type="button"
                        disabled={!hasRegistered || googleSubmitting}
                        onClick={() => void handleGoogleLoginClick()}
                        className={`w-full h-11 rounded-lg border text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
                          hasRegistered
                            ? 'border-slate-300 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer disabled:opacity-60'
                            : 'border-slate-200 bg-slate-100 text-slate-400 opacity-75 cursor-not-allowed'
                        }`}
                      >
                        <svg className={`w-4 h-4 shrink-0 ${!hasRegistered ? 'grayscale opacity-60' : ''}`} viewBox="0 0 24 24" aria-hidden="true">
                          <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z" />
                          <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24z" />
                          <path fill="#FBBC05" d="M5.28 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.28a12 12 0 0 0 0 10.8l4-3.1z" />
                          <path fill="#EA4335" d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.94 1.19 15.23 0 12 0A12 12 0 0 0 1.28 6.6l4 3.1c.95-2.84 3.6-4.95 6.72-4.95z" />
                        </svg>
                        <span>
                          {googleSubmitting ? 'Menghubungkan...' : 'Masuk dengan Google'}
                        </span>
                      </button>
                      {renderGoogleUnlockHelper(false)}
                    </>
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
                    setLoginNeedsReregister(null);
                    setForgotPasswordOpen(false);
                    setMobileLoginModalOpen(false);
                  }}
                  aria-label="Kembali ke halaman awal"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-white/90 hover:bg-white/15 active:scale-95 transition-all cursor-pointer"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <span className="text-[10px] font-medium text-white/85 select-none tracking-wide">
                  Versi 2.0.0.26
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

            {showGooglePreviousHint && !loginError && (
              <div
                role="status"
                className="mb-3 p-3 rounded-xl bg-sky-50 text-[#0c5da1] border border-sky-200 flex items-start gap-2.5"
              >
                <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#0f72c3]" />
                <p className="flex-1 text-xs leading-snug">
                  Anda terakhir masuk memakai Google (<strong>{lastGoogleInfo.email}</strong>). Tekan <strong>Masuk dengan Google</strong> di bawah untuk langsung masuk kembali.
                </p>
              </div>
            )}

            {registerSuccessMsg && (
              <div
                role="status"
                className="mb-3 p-3 rounded-xl bg-emerald-50 text-[#007a42] border border-emerald-200 flex items-start gap-2.5"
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
                    if (loginNeedsReregister) setLoginNeedsReregister(null);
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
                    if (loginNeedsReregister) setLoginNeedsReregister(null);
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

            {/* Bottom Pinned Action Row: Login + Masuk dengan Google */}
            <div className="mt-3 pt-3 space-y-2">
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={loginSubmitting}
                  className={`flex-1 h-12 rounded-xl text-sm font-bold text-white transition-all active:scale-[0.99] cursor-pointer disabled:opacity-60 ${
                    mobileUsername.trim() && mobilePassword.trim().length >= 4
                      ? 'bg-[#0f72c3] hover:bg-[#0c5da1] shadow-sm'
                      : 'bg-[#b5d2e8] hover:bg-[#9ec4e2]'
                  }`}
                >
                  {loginSubmitting ? 'Memverifikasi...' : 'Login'}
                </button>
                <button
                  type="button"
                  onClick={handleBiometricLogin}
                  disabled={biometric.loading}
                  aria-label="Login dengan Sidik Jari"
                  title="Login dengan Sidik Jari"
                  className="w-12 h-12 shrink-0 rounded-xl border border-[#0f72c3]/30 bg-sky-50 hover:bg-sky-100 text-[#0f72c3] flex items-center justify-center shadow-sm active:scale-[0.98] transition-all cursor-pointer disabled:opacity-60"
                >
                  <Fingerprint className="w-5 h-5" />
                </button>
              </div>

              {onFirebaseGoogleLogin && (
                <>
                  <div className="flex items-center gap-2.5 pt-1">
                    <span className="h-px flex-1 bg-slate-200" />
                    <span className="text-[11px] font-medium text-slate-400">atau</span>
                    <span className="h-px flex-1 bg-slate-200" />
                  </div>
                  <button
                    type="button"
                    disabled={!hasRegistered || googleSubmitting}
                    onClick={() => void handleGoogleLoginClick()}
                    className={`w-full h-11 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
                      hasRegistered
                        ? 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700 active:scale-[0.99] cursor-pointer disabled:opacity-60'
                        : 'border-slate-200 bg-slate-100 text-slate-400 opacity-75 cursor-not-allowed'
                    }`}
                  >
                    <svg className={`w-4 h-4 shrink-0 ${!hasRegistered ? 'grayscale opacity-60' : ''}`} viewBox="0 0 24 24" aria-hidden="true">
                      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z" />
                      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24z" />
                      <path fill="#FBBC05" d="M5.28 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.28a12 12 0 0 0 0 10.8l4-3.1z" />
                      <path fill="#EA4335" d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.94 1.19 15.23 0 12 0A12 12 0 0 0 1.28 6.6l4 3.1c.95-2.84 3.6-4.95 6.72-4.95z" />
                    </svg>
                    <span>
                      {googleSubmitting ? 'Menghubungkan...' : 'Masuk dengan Google'}
                    </span>
                  </button>
                  {renderGoogleUnlockHelper(true)}
                </>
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

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => void handleOpenPhoneSettings()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>Pengaturan HP</span>
              </button>
              <div className="flex items-center gap-2 ml-auto">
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
                  <span>Daftarkan</span>
                </button>
              </div>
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
                  onClick={() => void handleOpenPhoneSettings()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm cursor-pointer"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span>Buka Pengaturan HP</span>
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
        onClose={() => setFastPreview(null)}
        maxWidthClass={
          fastPreview === 'sk_pengurus' || fastPreview === 'profil_majlis'
            ? 'max-w-2xl'
            : 'max-w-lg'
        }
        title={
          fastPreview === 'sk_pengurus'
            ? 'Fast Menu · SK Pengurus'
            : fastPreview === 'jadwal'
            ? 'Fast Menu · Jadwal Kegiatan Majlis'
            : fastPreview === 'profil_majlis'
            ? 'Fast Menu · Profil Majlis'
            : fastPreview === 'about'
            ? 'Fast Menu · Tentang Aplikasi'
            : 'Fast Menu · Informasi Majlis'
        }
      >
        {fastPreview === 'sk_pengurus' && (
          <SkPengurusView sk={skPengurus} loading={skLoading} />
        )}

        {fastPreview === 'jadwal' && (
          <div className="space-y-3">
            {activities.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-4">
                Belum ada jadwal kegiatan majlis yang tercatat.
              </p>
            ) : (
              activities.slice(0, 6).map((act) => (
                <div
                  key={act.id}
                  className="p-3 bg-slate-50 border border-slate-200/80 rounded-sm"
                >
                  <p className="text-sm font-semibold text-[#222d32]">{act.title}</p>
                  <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                    {formatIndonesianDate(act.date)} · {act.division} · {act.status}
                  </p>
                </div>
              ))
            )}
          </div>
        )}

        {fastPreview === 'profil_majlis' && (
          <MajlisProfileView profile={profile} membersCount={members.length} />
        )}

        {fastPreview === 'about' && (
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
              Aplikasi resmi Majlis Maulid Wat Ta&apos;lim Hijratulfata untuk mengelola data keanggotaan, jadwal kegiatan majlis, iuran kas &amp; arisan, inventaris aset, SK pengurus, serta verifikasi pembayaran QRIS otomatis.
            </p>

            <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>Periode Kepengurusan</span>
              <span className="font-semibold text-slate-700">{profile.period}</span>
            </div>
          </div>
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
              Email Aktif <span className="text-[#0e6cb6] font-normal">(untuk Masuk dengan Google)</span>
            </label>
            <input
              type="email"
              value={regEmail}
              onChange={(e) => {
                setRegEmailTouched(true);
                setRegEmail(e.target.value);
              }}
              onBlur={() => {
                void recordRegisterEmailToSismaDb(regEmail);
              }}
              placeholder="Contoh: ahmad@gmail.com"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
              autoComplete="email"
              required
            />
            {regEmailDbStatus === 'saving' ? (
              <p className="mt-1 text-[11px] text-[#0e6cb6] font-medium leading-snug">
                Merekam email aktif ke database SISMA...
              </p>
            ) : regEmailDbStatus === 'saved' &&
              regEmailDbValue === regEmail.trim().toLowerCase() ? (
              <p className="mt-1 text-[11px] text-emerald-700 font-medium leading-snug">
                Email aktif langsung terekam di database SISMA dan siap untuk{' '}
                <strong>Masuk dengan Google</strong>.
              </p>
            ) : (
              <p className="mt-1 text-[11px] text-slate-500 leading-snug">
                Email aktif ini langsung direkam ke database SISMA agar Anda dapat login memakai
                tombol <strong>Masuk dengan Google</strong>.
              </p>
            )}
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

      <AppUpdateModal />
    </div>
  );
};
