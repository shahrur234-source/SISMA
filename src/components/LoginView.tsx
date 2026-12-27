import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CalendarCheck,
  CheckCircle2,
  ChevronRight,
  Eye,
  EyeOff,
  Headphones,
  HelpCircle,
  Info,
  KeyRound,
  Landmark,
  Lock,
  Mail,
  Music,
  Phone,
  ScrollText,
  ShieldCheck,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import kontakKamiIllustration from '../assets/images/kontak_kami_illustration_1798087005575.jpg';
import sumberLisensiIllustration from '../assets/images/sumber_lisensi_illustration_1798211906315.jpg';
import { useBiometricAuth } from '../hooks/useBiometricAuth';
import { recordRegisteredAccountInFirestore } from '../utils/firestoreSync';
import {
  applyNativeStatusBarColor,
  getClientPlatformHint,
  saveClientVisitToken,
} from '../utils/nativePushHelper';
import {
  AccessLogRecord,
  ActivityRecord,
  AdminProfile,
  MemberRecord,
  PasswordResetRequest,
  QosidahRecord,
} from '../types/sisma';
import { MajlisProfileView } from './MajlisProfileView';
import {
  formatIndonesianDate,
  Modal,
  useIsLaptopLayout,
} from './SharedUI';
import { QosidahView } from './QosidahView';
import { PWAInstallButton } from './PWAInstallButton';
import { NetworkIssueSheet } from './NetworkIssueSheet';
import { ComingSoonSheet } from './ComingSoonSheet';
import { SismaMenuIcon } from './SismaMenuIcons';
import { isSlowNetworkDetected, useOnlineStatus } from '../hooks/useOnlineStatus';

interface LoginViewProps {
  profile: AdminProfile;
  activities: ActivityRecord[];
  members: MemberRecord[];
  qosidahItems?: QosidahRecord[];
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
    serverIsAdmin?: boolean,
    loginMethod?: 'password' | 'google' | 'biometric',
    accessLogEntry?: AccessLogRecord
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

const maskUsernameExample = (raw: string): string => {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const base = trimmed.includes('@') ? trimmed.split('@')[0] : trimmed;
  const compact = base.replace(/\s+/g, '');
  if (!compact) return '';
  const isAllUpper =
    compact === compact.toUpperCase() && compact !== compact.toLowerCase();
  const normalized = isAllUpper
    ? compact.charAt(0).toUpperCase() + compact.slice(1).toLowerCase()
    : compact;
  if (normalized.length <= 2) {
    return `${normalized.charAt(0)}${'*'.repeat(Math.max(3, normalized.length - 1))}`;
  }
  if (normalized.length === 3) {
    return `${normalized.slice(0, 2)}*`;
  }
  const visiblePrefix = normalized.slice(0, 3);
  const maskedLength = Math.min(normalized.length - 3, 12);
  return `${visiblePrefix}${'*'.repeat(maskedLength)}`;
};

type FastPreviewType = 'qosidah' | 'jadwal' | 'profil_majlis' | 'about' | null;

export const LoginView: React.FC<LoginViewProps> = ({
  profile,
  activities,
  members,
  qosidahItems = [],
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
  const [email, setEmail] = useState<string>(() => readSavedRegisteredUsername());
  const [desktopUsernameMasked, setDesktopUsernameMasked] = useState<boolean>(() =>
    Boolean(readSavedRegisteredUsername())
  );
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [loginSubmitting, setLoginSubmitting] = useState(false);
  const [showLoginLoader, setShowLoginLoader] = useState(false);
  const loginLoaderTimerRef = useRef<number | null>(null);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const isLaptop = useIsLaptopLayout();

  useEffect(() => {
    return () => {
      if (loginLoaderTimerRef.current !== null) {
        window.clearTimeout(loginLoaderTimerRef.current);
        loginLoaderTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (externalLoginError) {
      setLoginError(externalLoginError);
      onDismissExternalLoginError?.();
    }
  }, [externalLoginError, onDismissExternalLoginError]);

  const handleGoogleLoginClick = async () => {
    if (!onFirebaseGoogleLogin || googleSubmitting) return;
    if (!isOnline || isSlowNetworkDetected()) {
      setNetworkIssueOpen(true);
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

  const renderGoogleLoginButton = (variant: 'mobile-landing' | 'sheet' | 'desktop') => {
    if (!onFirebaseGoogleLogin) return null;
    const heightClass =
      variant === 'sheet'
        ? 'h-12 text-[14px] rounded-xl'
        : variant === 'desktop'
          ? 'h-11 text-sm rounded-lg'
          : 'h-11 text-[13.5px] rounded-xl';
    return (
      <button
        type="button"
        onClick={() => void handleGoogleLoginClick()}
        disabled={googleSubmitting || loginSubmitting}
        className={`w-full ${heightClass} border border-slate-300 bg-white hover:bg-slate-50 active:scale-[0.99] disabled:opacity-60 text-slate-700 font-semibold shadow-2xs flex items-center justify-center gap-2.5 transition-all whitespace-nowrap cursor-pointer`}
      >
        {googleSubmitting ? (
          <span
            aria-hidden="true"
            className="w-4 h-4 rounded-full border-2 border-slate-300 border-t-[#1277c9] animate-spin shrink-0"
          />
        ) : (
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="w-[18px] h-[18px] shrink-0"
          >
            <path
              fill="#4285F4"
              d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
            />
            <path
              fill="#FBBC05"
              d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
            />
          </svg>
        )}
        <span>{googleSubmitting ? 'Membuka Google...' : 'Masuk dengan Google'}</span>
      </button>
    );
  };

  const [mobileLoginModalOpen, setMobileLoginModalOpen] = useState(false);
  const [mobileUsername, setMobileUsername] = useState<string>(() => readSavedRegisteredUsername());
  const [mobileUsernameMasked, setMobileUsernameMasked] = useState<boolean>(() =>
    Boolean(readSavedRegisteredUsername())
  );
  const [mobilePassword, setMobilePassword] = useState('');
  const [forgotPasswordOpen, setForgotPasswordOpen] = useState(false);
  const [closingForgot, setClosingForgot] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [closingContact, setClosingContact] = useState(false);
  const [licenseOpen, setLicenseOpen] = useState(false);
  const [closingLicense, setClosingLicense] = useState(false);
  const [licenseLang, setLicenseLang] = useState<'id' | 'en'>(() => {
    try {
      return localStorage.getItem('sisma_license_lang_v1') === 'en' ? 'en' : 'id';
    } catch {
      return 'id';
    }
  });
  const toggleLicenseLang = () => {
    setLicenseLang((prev) => {
      const next = prev === 'id' ? 'en' : 'id';
      try {
        localStorage.setItem('sisma_license_lang_v1', next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };
  const isOnline = useOnlineStatus();
  const [networkIssueOpen, setNetworkIssueOpen] = useState(false);
  const [qosidahComingSoonOpen, setQosidahComingSoonOpen] = useState(false);
  const dismissedOfflineRef = useRef(false);
  const dismissedSlowRef = useRef(false);
  const [forgotIdentity, setForgotIdentity] = useState('');
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotPhone, setForgotPhone] = useState('');
  const [forgotNote, setForgotNote] = useState('');
  const [forgotStep, setForgotStep] = useState<'otp' | 'new-password'>('otp');
  const [forgotOtpDigits, setForgotOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [forgotChallengeId, setForgotChallengeId] = useState('');
  const [forgotMaskedPhone, setForgotMaskedPhone] = useState('');
  const [forgotOtpCooldown, setForgotOtpCooldown] = useState(0);
  const [forgotPhoneLookupLoading, setForgotPhoneLookupLoading] = useState(false);
  const [forgotPhoneLookup, setForgotPhoneLookup] = useState<{
    found: boolean;
    hasPhone: boolean;
    maskedPhone?: string;
    source?: 'data_anggota' | 'akun';
    isAdminBlocked?: boolean;
    message?: string;
  } | null>(null);
  const [forgotOtpSending, setForgotOtpSending] = useState(false);
  const [forgotOtpVerifying, setForgotOtpVerifying] = useState(false);
  const [forgotResetToken, setForgotResetToken] = useState('');
  const [forgotResetEmail, setForgotResetEmail] = useState('');
  const [forgotResetMemberName, setForgotResetMemberName] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('');
  const [showForgotNewPassword, setShowForgotNewPassword] = useState(false);
  const [showForgotConfirmPassword, setShowForgotConfirmPassword] = useState(false);
  const [forgotResetSubmitting, setForgotResetSubmitting] = useState(false);
  const otpInputRefs = React.useRef<Array<HTMLInputElement | null>>([]);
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
      setNetworkIssueOpen(true);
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
    setEmail((prev) => prev || candidate);
    setMobileUsernameMasked(true);
    setDesktopUsernameMasked(true);
  }, [lastRegisteredUsername, biometric.localInfo, hasRegistered, profile?.name]);

  const usernameHintSource =
    lastRegisteredUsername ||
    biometric.localInfo?.displayName?.trim() ||
    readLastMemberIdentity()?.name?.trim() ||
    lastGoogleInfo.name?.trim() ||
    biometric.localInfo?.email?.trim() ||
    readLastMemberIdentity()?.email?.trim() ||
    lastGoogleInfo.email?.trim() ||
    (profile?.name &&
    profile.name.trim() !== 'Administrator' &&
    profile.name.trim() !== 'Admin Majlis'
      ? profile.name.trim()
      : '');
  const usernamePlaceholder =
    maskUsernameExample(usernameHintSource) || 'Sha*********';
  const [fastInfoOpen, setFastInfoOpen] = useState(false);
  const [fastPreview, setFastPreview] = useState<FastPreviewType>(null);
  const [closingFastPreview, setClosingFastPreview] = useState(false);

  // Samakan warna status bar HP dengan warna bagian atas gambar login (#1277C9),
  // #1277c9 saat membuka halaman penuh Lupa Password / Kontak Kami / Sumber Lisensi / Fast Menu di HP,
  // dan #0A416F saat sheet/modal gelap (seperti Form Login) menutupi layar di Android PWA.
  useEffect(() => {
    const isSubpageOpen =
      (forgotPasswordOpen && !closingForgot) ||
      (contactOpen && !closingContact) ||
      (licenseOpen && !closingLicense) ||
      (fastPreview !== null && !closingFastPreview);
    const isDimmedSheetOpen =
      mobileLoginModalOpen ||
      networkIssueOpen ||
      qosidahComingSoonOpen;
    const targetColor = !isLaptop
      ? isSubpageOpen
        ? '#1277c9'
        : isDimmedSheetOpen
          ? '#0A416F'
          : '#1277C9'
      : '#1277C9';
    const syncColor = () => applyNativeStatusBarColor(targetColor);
    syncColor();
    const rafId = window.requestAnimationFrame(syncColor);
    window.addEventListener('resize', syncColor);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncColor);
    };
  }, [
    forgotPasswordOpen,
    closingForgot,
    contactOpen,
    closingContact,
    licenseOpen,
    closingLicense,
    mobileLoginModalOpen,
    networkIssueOpen,
    qosidahComingSoonOpen,
    fastPreview,
    closingFastPreview,
    isLaptop,
  ]);

  // Reset tanda dismiss saat koneksi pulih; peringatan otomatis dikelola OfflineIndicator (allowDismiss)
  useEffect(() => {
    if (isOnline && !isSlowNetworkDetected()) {
      dismissedOfflineRef.current = false;
      dismissedSlowRef.current = false;
    }
  }, [isOnline]);

  useEffect(() => {
    if (forgotOtpCooldown <= 0) return;
    const timer = window.setTimeout(() => {
      setForgotOtpCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [forgotOtpCooldown]);

  // Ambil otomatis nomor WhatsApp (tersamar) yang terdaftar di menu Data Anggota
  useEffect(() => {
    if (!forgotPasswordOpen || forgotStep !== 'otp') return;
    const usernameVal = forgotIdentity.trim();
    const emailVal = forgotEmail.trim().toLowerCase();
    if (usernameVal.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal)) {
      setForgotPhoneLookup(null);
      setForgotPhoneLookupLoading(false);
      return;
    }

    let cancelled = false;
    setForgotPhoneLookupLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const credentialTokens = Array.from(
          new Set([
            ...collectBackupTokensForInput(usernameVal),
            ...collectBackupTokensForInput(emailVal),
          ])
        ).slice(0, 8);
        const res = await fetch('/api/auth/forgot-password/lookup-phone', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: usernameVal,
            email: emailVal,
            ...(credentialTokens.length > 0 ? { credentialTokens } : {}),
          }),
        });
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          found?: boolean;
          hasPhone?: boolean;
          maskedPhone?: string;
          source?: 'data_anggota' | 'akun';
          isAdminBlocked?: boolean;
          message?: string;
        } | null;
        if (cancelled) return;
        if (res.ok && json?.ok) {
          setForgotPhoneLookup({
            found: Boolean(json.found),
            hasPhone: Boolean(json.hasPhone),
            ...(json.maskedPhone ? { maskedPhone: json.maskedPhone } : {}),
            ...(json.source ? { source: json.source } : {}),
            ...(json.isAdminBlocked ? { isAdminBlocked: true, message: json.message } : {}),
          });
        } else {
          setForgotPhoneLookup(null);
        }
      } catch {
        if (!cancelled) setForgotPhoneLookup(null);
      } finally {
        if (!cancelled) setForgotPhoneLookupLoading(false);
      }
    }, 420);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [forgotPasswordOpen, forgotStep, forgotIdentity, forgotEmail]);

  const resetForgotFlowState = () => {
    setForgotStep('otp');
    setForgotOtpDigits(['', '', '', '', '', '']);
    setForgotChallengeId('');
    setForgotMaskedPhone('');
    setForgotOtpCooldown(0);
    setForgotPhoneLookupLoading(false);
    setForgotPhoneLookup(null);
    setForgotOtpSending(false);
    setForgotOtpVerifying(false);
    setForgotResetToken('');
    setForgotResetEmail('');
    setForgotResetMemberName('');
    setForgotNewPassword('');
    setForgotConfirmPassword('');
    setShowForgotNewPassword(false);
    setShowForgotConfirmPassword(false);
    setForgotResetSubmitting(false);
    setForgotStatus(null);
  };

  const closeForgotAnimated = () => {
    if (isLaptop) {
      setForgotPasswordOpen(false);
      resetForgotFlowState();
      return;
    }
    if (closingForgot) return;
    setClosingForgot(true);
    window.setTimeout(() => {
      setForgotPasswordOpen(false);
      setClosingForgot(false);
      resetForgotFlowState();
    }, 250);
  };

  const closeContactAnimated = () => {
    if (isLaptop) {
      setContactOpen(false);
      return;
    }
    if (closingContact) return;
    setClosingContact(true);
    window.setTimeout(() => {
      setContactOpen(false);
      setClosingContact(false);
    }, 250);
  };

  const closeLicenseAnimated = () => {
    if (isLaptop) {
      setLicenseOpen(false);
      return;
    }
    if (closingLicense) return;
    setClosingLicense(true);
    window.setTimeout(() => {
      setLicenseOpen(false);
      setClosingLicense(false);
    }, 250);
  };

  const closeFastPreviewAnimated = () => {
    if (closingFastPreview) return;
    setClosingFastPreview(true);
    window.setTimeout(() => {
      setFastPreview(null);
      setClosingFastPreview(false);
    }, 250);
  };

  // Kunci zoom hanya selama berada di halaman login (pulihkan kembali saat keluar)
  useEffect(() => {
    const viewportMeta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    const originalViewport = viewportMeta?.getAttribute('content') ?? null;
    if (viewportMeta) {
      viewportMeta.setAttribute(
        'content',
        'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover'
      );
    }

    const prevTouchAction = document.documentElement.style.touchAction;
    const prevBodyTouchAction = document.body.style.touchAction;
    document.documentElement.style.touchAction = 'pan-y';
    document.body.style.touchAction = 'pan-y';

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length > 1) e.preventDefault();
    };
    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 1) e.preventDefault();
    };
    const handleGesture = (e: Event) => {
      e.preventDefault();
    };
    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) e.preventDefault();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === '+' || e.key === '-' || e.key === '=' || e.key === '0')) {
        e.preventDefault();
      }
    };

    document.addEventListener('touchstart', handleTouchStart, { passive: false });
    document.addEventListener('touchmove', handleTouchMove, { passive: false });
    document.addEventListener('gesturestart', handleGesture, { passive: false });
    document.addEventListener('gesturechange', handleGesture, { passive: false });
    document.addEventListener('gestureend', handleGesture, { passive: false });
    window.addEventListener('wheel', handleWheel, { passive: false });
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      if (viewportMeta && originalViewport !== null) {
        viewportMeta.setAttribute('content', originalViewport);
      }
      document.documentElement.style.touchAction = prevTouchAction;
      document.body.style.touchAction = prevBodyTouchAction;
      document.removeEventListener('touchstart', handleTouchStart);
      document.removeEventListener('touchmove', handleTouchMove);
      document.removeEventListener('gesturestart', handleGesture);
      document.removeEventListener('gesturechange', handleGesture);
      document.removeEventListener('gestureend', handleGesture);
      window.removeEventListener('wheel', handleWheel);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  useEffect(() => {
    window.__sismaLoginBackPress = () => {
      if (networkIssueOpen) {
        return true;
      }
      if (qosidahComingSoonOpen) {
        setQosidahComingSoonOpen(false);
        return true;
      }
      if (licenseOpen) {
        closeLicenseAnimated();
        return true;
      }
      if (contactOpen) {
        closeContactAnimated();
        return true;
      }
      if (forgotPasswordOpen) {
        if (forgotStep === 'new-password') {
          setForgotStep('otp');
          setForgotResetToken('');
          setForgotNewPassword('');
          setForgotConfirmPassword('');
          setForgotStatus(null);
          return true;
        }
        closeForgotAnimated();
        return true;
      }
      if (registerModalOpen) {
        setRegisterModalOpen(false);
        return true;
      }
      if (fastPreview !== null) {
        closeFastPreviewAnimated();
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
    networkIssueOpen,
    qosidahComingSoonOpen,
    isOnline,
    licenseOpen,
    closingLicense,
    contactOpen,
    closingContact,
    forgotPasswordOpen,
    closingForgot,
    forgotStep,
    isLaptop,
    registerModalOpen,
    fastPreview,
    closingFastPreview,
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
    setMobileLoginModalOpen(false);
    const seeded = (seedIdentity ?? '').trim();
    setForgotIdentity(seeded.includes('@') ? seeded : seeded.toUpperCase());
    setForgotEmail('');
    setForgotPhone('');
    setForgotNote('');
    resetForgotFlowState();
    setForgotPasswordOpen(true);
  };

  const forgotOtpCode = forgotOtpDigits.join('');

  const handleOtpDigitChange = (index: number, rawValue: string) => {
    const digitsOnly = rawValue.replace(/\D+/g, '');
    if (forgotStatus?.type === 'error' && forgotChallengeId) setForgotStatus(null);
    if (!digitsOnly) {
      setForgotOtpDigits((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }
    if (digitsOnly.length > 1) {
      const sliced = digitsOnly.slice(0, 6).split('');
      setForgotOtpDigits((prev) => {
        const next = [...prev];
        for (let i = 0; i < 6; i += 1) {
          if (sliced[i] !== undefined) next[i] = sliced[i];
        }
        return next;
      });
      const focusIdx = Math.min(5, sliced.length - 1);
      window.requestAnimationFrame(() => otpInputRefs.current[focusIdx]?.focus());
      return;
    }
    setForgotOtpDigits((prev) => {
      const next = [...prev];
      next[index] = digitsOnly;
      return next;
    });
    if (index < 5) {
      window.requestAnimationFrame(() => otpInputRefs.current[index + 1]?.focus());
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !forgotOtpDigits[index] && index > 0) {
      e.preventDefault();
      setForgotOtpDigits((prev) => {
        const next = [...prev];
        next[index - 1] = '';
        return next;
      });
      otpInputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      otpInputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      e.preventDefault();
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D+/g, '').slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length; i += 1) {
      next[i] = pasted[i];
    }
    setForgotOtpDigits(next);
    if (forgotStatus?.type === 'error') setForgotStatus(null);
    const focusIdx = Math.min(5, pasted.length - 1);
    window.requestAnimationFrame(() => otpInputRefs.current[focusIdx]?.focus());
  };

  const handleRequestWhatsAppOtp = async () => {
    const usernameVal = forgotIdentity.trim();
    const emailVal = forgotEmail.trim().toLowerCase();
    const phoneVal = forgotPhone.trim();

    if (!usernameVal) {
      setForgotStatus({ type: 'error', text: 'Masukkan Username terlebih dahulu.' });
      return;
    }
    if (!emailVal || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal)) {
      setForgotStatus({ type: 'error', text: 'Masukkan alamat Email yang valid.' });
      return;
    }
    if (phoneVal) {
      const phoneDigits = phoneVal.replace(/\D+/g, '');
      if (phoneDigits.length < 9 || phoneDigits.length > 15) {
        setForgotStatus({
          type: 'error',
          text: 'Masukkan nomor WhatsApp yang valid (contoh: 081234567890) atau kosongkan agar diambil otomatis dari Data Anggota.',
        });
        return;
      }
    }

    setForgotOtpSending(true);
    setForgotStatus(null);
    try {
      const credentialTokens = Array.from(
        new Set([
          ...collectBackupTokensForInput(usernameVal),
          ...collectBackupTokensForInput(emailVal),
        ])
      ).slice(0, 8);
      const res = await fetch('/api/auth/forgot-password/request-otp', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: usernameVal,
          email: emailVal,
          ...(phoneVal ? { phone: phoneVal } : {}),
          ...(credentialTokens.length > 0 ? { credentialTokens } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        challengeId?: string;
        maskedPhone?: string;
        cooldownSec?: number;
        retryAfterSec?: number;
        gatewayNotConfigured?: boolean;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.challengeId) {
        if (typeof json.retryAfterSec === 'number' && json.retryAfterSec > 0) {
          setForgotOtpCooldown(json.retryAfterSec);
        }
        setForgotStatus({
          type: 'error',
          text: json.error || 'Gagal mengirim kode OTP ke WhatsApp.',
        });
        return;
      }

      setForgotChallengeId(json.challengeId);
      setForgotMaskedPhone(json.maskedPhone || phoneVal);
      setForgotOtpDigits(['', '', '', '', '', '']);
      setForgotOtpCooldown(json.cooldownSec || 60);
      setForgotStatus({
        type: 'success',
        text: `Kode OTP 6 digit telah dikirim ke WhatsApp ${json.maskedPhone || phoneVal}. Kode berlaku selama 5 menit.`,
      });
      window.setTimeout(() => otpInputRefs.current[0]?.focus(), 120);
    } catch {
      setNetworkIssueOpen(true);
      setForgotStatus({
        type: 'error',
        text: 'Gagal terhubung ke server. Periksa koneksi internet Anda lalu coba lagi.',
      });
    } finally {
      setForgotOtpSending(false);
    }
  };

  const handleVerifyWhatsAppOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgotChallengeId) {
      setForgotStatus({
        type: 'error',
        text: 'Silakan tekan tombol "Kirim OTP" terlebih dahulu untuk menerima kode 6 digit di WhatsApp.',
      });
      return;
    }
    if (!/^\d{6}$/.test(forgotOtpCode)) {
      setForgotStatus({
        type: 'error',
        text: 'Masukkan lengkap 6 digit kode OTP yang diterima di WhatsApp.',
      });
      return;
    }

    setForgotOtpVerifying(true);
    setForgotStatus(null);
    try {
      const res = await fetch('/api/auth/forgot-password/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: forgotChallengeId,
          otp: forgotOtpCode,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        resetToken?: string;
        email?: string;
        memberName?: string;
        remainingAttempts?: number;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.resetToken) {
        if (res.status === 410 || res.status === 429 || json.remainingAttempts === 0) {
          setForgotChallengeId('');
          setForgotMaskedPhone('');
          setForgotOtpDigits(['', '', '', '', '', '']);
          if (res.status === 410) {
            setForgotOtpCooldown(0);
          }
        }
        setForgotStatus({
          type: 'error',
          text: json.error || 'Kode OTP tidak valid.',
        });
        return;
      }

      setForgotResetToken(json.resetToken);
      setForgotResetEmail(json.email || forgotEmail.trim().toLowerCase());
      setForgotResetMemberName(json.memberName || forgotIdentity.trim().toUpperCase());
      setForgotNewPassword('');
      setForgotConfirmPassword('');
      setShowForgotNewPassword(false);
      setShowForgotConfirmPassword(false);
      setForgotStatus(null);
      setForgotStep('new-password');
    } catch {
      setNetworkIssueOpen(true);
      setForgotStatus({
        type: 'error',
        text: 'Gagal memverifikasi kode OTP. Periksa koneksi internet Anda.',
      });
    } finally {
      setForgotOtpVerifying(false);
    }
  };

  const handleSubmitNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgotResetToken) {
      setForgotStep('otp');
      setForgotStatus({
        type: 'error',
        text: 'Sesi verifikasi OTP sudah berakhir. Silakan ulangi kirim kode OTP.',
      });
      return;
    }
    const cleanNew = forgotNewPassword.trim();
    if (cleanNew.length < 4) {
      setForgotStatus({
        type: 'error',
        text: 'Kata sandi baru minimal 4 karakter.',
      });
      return;
    }
    if (forgotNewPassword !== forgotConfirmPassword) {
      setForgotStatus({
        type: 'error',
        text: 'Konfirmasi kata sandi tidak cocok dengan kata sandi baru.',
      });
      return;
    }

    setForgotResetSubmitting(true);
    setForgotStatus(null);
    try {
      const res = await fetch('/api/auth/forgot-password/reset-password', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resetToken: forgotResetToken,
          newPassword: forgotNewPassword,
          confirmPassword: forgotConfirmPassword,
          platform: getClientPlatformHint(),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        email?: string;
        memberName?: string;
        credentialToken?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        if (res.status === 401) {
          setForgotResetToken('');
          setForgotStep('otp');
        }
        setForgotStatus({
          type: 'error',
          text: json.error || 'Gagal menyimpan kata sandi baru.',
        });
        return;
      }

      const targetEmail = json.email || forgotResetEmail;
      const targetName = json.memberName || forgotResetMemberName;
      if (json.credentialToken && targetEmail) {
        persistCredentialBackup(targetEmail, targetName, json.credentialToken);
      }
      if (targetName || targetEmail) {
        const displayUser = targetName || targetEmail;
        setMobileUsername(displayUser);
        setMobileUsernameMasked(true);
        setEmail(displayUser);
        setDesktopUsernameMasked(true);
        setLastRegisteredUsername(displayUser);
        try {
          localStorage.setItem(DEVICE_REGISTERED_KEY, 'true');
          localStorage.setItem(LAST_REGISTERED_USERNAME_KEY, displayUser);
          if (targetEmail) {
            localStorage.setItem(LAST_REGISTERED_EMAIL_KEY, targetEmail);
          }
        } catch {
          // ignore storage errors
        }
        setHasRegistered(true);
      }

      setForgotPasswordOpen(false);
      setClosingForgot(false);
      resetForgotFlowState();
      setLoginError('');
      setRegisterSuccessMsg(
        'Kata sandi baru berhasil disimpan! Silakan Login menggunakan kata sandi baru Anda.'
      );
    } catch {
      setNetworkIssueOpen(true);
      setForgotStatus({
        type: 'error',
        text: 'Gagal terhubung ke server saat menyimpan kata sandi baru.',
      });
    } finally {
      setForgotResetSubmitting(false);
    }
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

    const rawEmail = forgotEmail.trim();
    const lowerEmail = rawEmail.toLowerCase();
    const lower = raw.toLowerCase();
    if (
      lower === 'admin@gmail.com' ||
      lower === 'admin' ||
      lower === 'administrator' ||
      lowerEmail === 'admin@gmail.com'
    ) {
      setForgotStatus({
        type: 'error',
        text: 'Password akun administrator utama hanya dapat diubah melalui pengaturan Secrets server.',
      });
      return;
    }

    const matchedMember = members.find(
      (m) =>
        (lowerEmail && m.email.trim().toLowerCase() === lowerEmail) ||
        m.email.trim().toLowerCase() === lower ||
        normalizeName(m.name) === normalizeName(raw)
    );

    const targetEmail = matchedMember?.email || rawEmail || raw;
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
    accessLogEntry?: AccessLogRecord;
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
            accessLogEntry?: AccessLogRecord;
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
        accessLogEntry: payload.accessLogEntry?.id ? payload.accessLogEntry : undefined,
      };
    } catch {
      setNetworkIssueOpen(true);
      return {
        ok: false,
        error: 'Tidak dapat terhubung ke server untuk verifikasi login.',
      };
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline || isSlowNetworkDetected()) {
      setNetworkIssueOpen(true);
      return;
    }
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

    const loaderStartedAt = Date.now();
    setShowLoginLoader(true);
    setLoginSubmitting(true);
    setLoginError('');
    setLoginNeedsReregister(null);
    const result = await verifyCredentialsWithServer(
      resolvedEmail,
      password.trim(),
      trimmedInput
    );

    if (!result.ok) {
      setLoginSubmitting(false);
      setShowLoginLoader(false);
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
    const elapsed = Date.now() - loaderStartedAt;
    const remainingMs = Math.max(0, 3200 - elapsed);
    const finishLogin = () => {
      setLoginSubmitting(false);
      setShowLoginLoader(false);
      setHasRegistered(true);
      persistRegisteredUsername(savedName, finalLoginEmail);
      setLastRegisteredUsername(savedName);
      setMobileLoginModalOpen(false);
      onLoginSuccess(
        finalLoginEmail,
        result.token,
        result.position || matchedMember?.position,
        result.memberName || matchedMember?.name,
        result.isAdmin,
        'password',
        result.accessLogEntry
      );
    };
    if (remainingMs > 0) {
      if (loginLoaderTimerRef.current !== null) {
        window.clearTimeout(loginLoaderTimerRef.current);
      }
      loginLoaderTimerRef.current = window.setTimeout(() => {
        loginLoaderTimerRef.current = null;
        finishLogin();
      }, remainingMs);
    } else {
      finishLogin();
    }
  };

  const handleMobileScreenLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline || isSlowNetworkDetected()) {
      setNetworkIssueOpen(true);
      return;
    }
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

    const loaderStartedAt = Date.now();
    setShowLoginLoader(true);
    setLoginSubmitting(true);
    setLoginError('');
    setLoginNeedsReregister(null);
    const result = await verifyCredentialsWithServer(
      resolvedEmail,
      mobilePassword.trim(),
      trimmedUser
    );

    if (!result.ok) {
      setLoginSubmitting(false);
      setShowLoginLoader(false);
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
    const elapsed = Date.now() - loaderStartedAt;
    const remainingMs = Math.max(0, 3200 - elapsed);
    const finishLogin = () => {
      setLoginSubmitting(false);
      setShowLoginLoader(false);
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
        result.isAdmin,
        'password',
        result.accessLogEntry
      );
    };
    if (remainingMs > 0) {
      if (loginLoaderTimerRef.current !== null) {
        window.clearTimeout(loginLoaderTimerRef.current);
      }
      loginLoaderTimerRef.current = window.setTimeout(() => {
        loginLoaderTimerRef.current = null;
        finishLogin();
      }, remainingMs);
    } else {
      finishLogin();
    }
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
    if (!isOnline || isSlowNetworkDetected()) {
      setNetworkIssueOpen(true);
      return;
    }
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
      setNetworkIssueOpen(true);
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
    setDesktopUsernameMasked(true);
    setMobileUsername(finalMemberName);
    setMobileUsernameMasked(true);
    setPassword('');
    setMobilePassword('');
    setLoginError('');
    setLoginNeedsReregister(null);
    setRegisterSuccessMsg(
      firestoreSynced
        ? `Pendaftaran berhasil (${resolvedEmail}). Silakan Login menggunakan Username dan Password Anda.`
        : `Pendaftaran akun berhasil (${resolvedEmail}). Anda sudah bisa Login menggunakan Username dan Password Anda.`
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

  const fastMenuItems = [
    {
      id: 'qosidah' as const,
      iconId: 'qosidah' as const,
      label: 'Qosidah',
    },
    {
      id: 'jadwal' as const,
      iconId: 'kegiatan' as const,
      label: 'Jadwal',
    },
    {
      id: 'profil_majlis' as const,
      iconId: 'profil-majlis' as const,
      label: 'Profil Majlis',
    },
    {
      id: 'about' as const,
      iconId: 'about' as const,
      label: 'About',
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
            className="text-[11px] font-semibold text-[#0e62a8] hover:underline cursor-pointer"
          >
            {googleUnlockOpen
              ? 'Tutup verifikasi perangkat lain'
              : 'Sudah daftar di perangkat lain? Verifikasi Email Google'}
          </button>
        </div>
        {googleUnlockOpen && (
          <div className="p-2.5 rounded-lg bg-blue-50/80 border border-blue-200 space-y-2 text-left">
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
                className={`flex-1 min-w-0 px-2.5 ${compact ? 'py-1.5' : 'py-2'} text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#1277c9]`}
              />
              <button
                type="button"
                disabled={googleUnlockLoading}
                onClick={() => void handleCheckGoogleEligibility()}
                className="px-3 py-1.5 rounded-md bg-[#1277c9] hover:bg-[#0b528c] disabled:opacity-60 text-white text-xs font-semibold shrink-0 cursor-pointer"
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
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#1277c9] hover:bg-[#0b528c] rounded cursor-pointer"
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

  // Uploaded portrait SISMA welcome wallpaper (1512x2688, exact 9:16).
  // Blends the top logo/curve (y: 0%..27.5%) and bottom illustration (y: 49.5%..94.8%)
  // seamlessly over a matching diagonal blue backdrop gradient with crisp HTML "Halo !"
  // centered between them — zero horizontal strip or color band across the sky.
  const renderWelcomeIllustration = (variant: 'mobile' | 'desktop' = 'mobile') => (
    <div
      className={`relative w-full select-none overflow-hidden ${
        variant === 'mobile'
          ? 'bg-transparent'
          : 'bg-[linear-gradient(to_bottom,#1277C9_0%,#1D7AC7_30%,#1F83D6_45%,#2085D9_60%,#2085D9_85%,#FFFFFF_92%,#FFFFFF_100%)]'
      }`}
    >
      {/* Subtle left-to-right blue luminosity overlay (desktop only; mobile renders it at the full hero level behind the status bar) */}
      {variant === 'desktop' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[58%] bg-[linear-gradient(to_right,rgba(25,115,187,0.28)_0%,rgba(29,122,199,0)_45%,rgba(34,135,220,0.22)_100%)]"
        />
      )}

      {/* Top hero section: subtle top-right decorative curve + compact all-white SISma wordmark */}
      <div className="relative z-10 w-full aspect-[1512/740] overflow-hidden flex items-start justify-center">
        {/* Top-right translucent wave & thin arc (desktop only; mobile renders it at full hero top-0 behind the status bar) */}
        {variant === 'desktop' && (
          <svg
            aria-hidden="true"
            viewBox="0 0 220 200"
            className="pointer-events-none absolute top-0 right-0 w-[34%] h-auto opacity-85"
            fill="none"
          >
            <path
              d="M118 0C106 38 122 86 156 122C178 145 198 156 220 164V0H118Z"
              fill="#FFFFFF"
              fillOpacity="0.065"
            />
            <path
              d="M66 0C58 46 80 86 130 100C168 110 198 106 220 96"
              stroke="#FFFFFF"
              strokeOpacity="0.22"
              strokeWidth="1.4"
            />
          </svg>
        )}

        {/* Pure-white PNG SISma Mobile Application logo (no orange, exact original shape) */}
        <div
          className="mt-[13.5%] flex items-center justify-center select-none pointer-events-none"
          aria-label="SISma Mobile Application"
        >
          <img
            src="/assets/aistudio/sisma-logo-white.png?v=1"
            alt="SISma Mobile Application"
            draggable={false}
            className={variant === 'desktop' ? 'w-[80px] h-auto block' : 'w-[68px] h-auto block'}
          />
        </div>
      </div>

      {/* Bottom slice (y: 49.5%..94.8%): floating icons, characters, smartphone & white curved arc */}
      <div className="relative z-10 -mt-[12%] w-full aspect-[1512/1218] overflow-hidden [mask-image:linear-gradient(to_bottom,transparent_0%,black_9.5%,black_100%)]">
        <img
          src="/assets/aistudio/Gemini_Generated_Image__17__9223e3c5.jpeg"
          alt="Ilustrasi sambutan SISMA"
          className="w-full h-auto block max-w-none -mt-[88%]"
          draggable={false}
        />
      </div>

      {/* Crisp "Halo !" greeting centered cleanly inside the seamless blue sky gap */}
      <div
        aria-hidden="false"
        className="pointer-events-none absolute inset-x-0 top-[31.5%] -translate-y-1/2 z-20 flex justify-center"
      >
        <h1
          className={`font-bold tracking-wide text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.08)] ${
            variant === 'desktop' ? 'text-[26px]' : 'text-[24px]'
          }`}
        >
          Halo !
        </h1>
      </div>
    </div>
  );

  return (
    <div
      className={`min-h-[100dvh] text-[#222d32] touch-pan-y ${
        isLaptop ? 'bg-[#ecf0f5]' : 'bg-[#1277C9]'
      }`}
    >
      {!isLaptop ? (
        /* ================= MOBILE & TABLET LOGIN VIEW ================= */
        <div className="min-h-[100dvh] flex flex-col bg-white">
          {sessionExpiredMessage && (
            <div
              role="alert"
              className="fixed top-[calc(var(--safe-top)+0.75rem)] left-3 right-3 z-50 pointer-events-none"
            >
              <div className="w-full max-w-md mx-auto p-3 px-3.5 rounded-xl bg-[#dd4b39]/95 text-white border border-white/15 shadow-xl backdrop-blur-xs flex items-center gap-2.5 pointer-events-auto animate-sisma-page-enter">
                <AlertCircle className="w-4 h-4 shrink-0 text-white" />
                <p className="flex-1 text-xs font-semibold leading-snug">
                  {sessionExpiredMessage}
                </p>
                {onDismissSessionExpired && (
                  <button
                    type="button"
                    onClick={onDismissSessionExpired}
                    aria-label="Tutup pemberitahuan sesi"
                    className="p-1 text-white/85 hover:text-white rounded-full hover:bg-white/15 transition-colors cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          )}
        {/* Top Hero Image full-bleed edge-to-edge extending straight into the mobile status bar */}
        <div className="relative bg-[linear-gradient(to_bottom,#1277C9_0%,#1277C9_10%,#1D7AC7_36%,#1F83D6_50%,#2085D9_64%,#2085D9_86%,#FFFFFF_93%,#FFFFFF_100%)] text-white pt-[var(--safe-top)] flex flex-col items-center overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[62%] bg-[linear-gradient(to_right,rgba(25,115,187,0.28)_0%,rgba(29,122,199,0)_45%,rgba(34,135,220,0.22)_100%)] [mask-image:linear-gradient(to_bottom,transparent_0%,black_48px,black_100%)]"
          />
          {/* Top-right translucent wave & thin arc extending continuously behind the status bar */}
          <svg
            aria-hidden="true"
            viewBox="0 0 220 200"
            className="pointer-events-none absolute top-0 right-0 z-[2] w-[34%] h-auto opacity-85 [mask-image:linear-gradient(to_bottom,transparent_0%,black_28px,black_100%)]"
            fill="none"
          >
            <path
              d="M118 0C106 38 122 86 156 122C178 145 198 156 220 164V0H118Z"
              fill="#FFFFFF"
              fillOpacity="0.065"
            />
            <path
              d="M66 0C58 46 80 86 130 100C168 110 198 106 220 96"
              stroke="#FFFFFF"
              strokeOpacity="0.22"
              strokeWidth="1.4"
            />
          </svg>
          <div className="relative z-10 w-full">
            {/* Label Versi Aplikasi di Atas Tombol Sumber Lisensi */}
            <span className="absolute top-2 left-3.5 z-20 text-[10px] font-medium tracking-wide text-white/85 select-none pointer-events-none whitespace-nowrap">
              Versi 2.19.1.26
            </span>

            {/* Tombol Sumber Lisensi di Sebelah Kiri (sejajar dengan Kontak Kami) */}
            <button
              type="button"
              onClick={() => setLicenseOpen(true)}
              aria-label="Sumber Lisensi"
              className="absolute top-7 left-0 z-20 flex items-center gap-2 rounded-r-full bg-[#0a4475]/85 hover:bg-[#083760] pl-4 pr-3.5 py-2 text-white shadow-sm backdrop-blur-[2px] active:scale-[0.97] transition-all cursor-pointer"
            >
              <span className="text-[11.5px] font-semibold leading-[1.12] text-right tracking-tight">
                Sumber
                <br />
                Lisensi
              </span>
              <ScrollText className="w-[21px] h-[21px] text-white/95 stroke-[1.9] shrink-0" />
            </button>

            {/* Tombol Kontak Kami di Sebelah Kanan (sejajar dengan Sumber Lisensi) */}
            <button
              type="button"
              onClick={() => setContactOpen(true)}
              aria-label="Kontak Kami"
              className="absolute top-7 right-0 z-20 flex items-center gap-2 rounded-l-full bg-[#0a4475]/85 hover:bg-[#083760] pl-3.5 pr-4 py-2 text-white shadow-sm backdrop-blur-[2px] active:scale-[0.97] transition-all cursor-pointer"
            >
              <Headphones className="w-[21px] h-[21px] text-white/95 stroke-[1.9] shrink-0" />
              <span className="text-[11.5px] font-semibold leading-[1.12] text-left tracking-tight">
                Kontak
                <br />
                Kami
              </span>
            </button>

            {renderWelcomeIllustration('mobile')}
          </div>
        </div>

        {/* Bottom White Section: Fast Menu + Login Actions */}
        <div className="relative z-10 flex-1 bg-white px-6 pt-6 pb-[calc(var(--safe-bottom)+1.25rem)] w-full max-w-md mx-auto flex flex-col justify-start">
          <div>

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
              <h2 className="text-sm font-semibold text-[#0e62a8]">Fast Menu</h2>
              <button
                type="button"
                onClick={() => setFastInfoOpen((prev) => !prev)}
                aria-label="Informasi Fast Menu"
                className="p-1 text-[#1277c9] hover:text-[#0b528c] rounded-full"
              >
                <Info className="w-4 h-4" />
              </button>
            </div>

            {fastInfoOpen && (
              <p className="mt-2 text-xs text-center text-slate-600 bg-blue-50 border border-blue-100 rounded-lg px-3 py-2">
                Akses cepat membaca lirik qosidah, melihat jadwal kegiatan majlis, profil majlis, dan informasi tentang aplikasi tanpa perlu masuk terlebih dahulu.
              </p>
            )}

            <div className="mt-3 grid grid-cols-4 gap-2">
              {fastMenuItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'qosidah') {
                      setQosidahComingSoonOpen(true);
                      return;
                    }
                    setClosingFastPreview(false);
                    setFastPreview(item.id);
                  }}
                  className="flex flex-col items-center gap-1.5 py-0.5 rounded-xl hover:bg-slate-50 active:scale-[0.96] transition-all cursor-pointer"
                >
                  <span className="relative w-[56px] h-[56px] rounded-[18px] bg-[#E5F1FC] flex items-center justify-center shadow-[0_1px_2px_rgba(18,119,201,0.06)]">
                    <SismaMenuIcon id={item.iconId} className="w-9 h-9" />
                  </span>
                  <span className="text-[10.5px] sm:text-[11px] font-medium text-[#1F2937] text-center leading-[1.25] w-full">
                    {item.label}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Primary & secondary CTAs */}
          <div className="mt-5 space-y-2">
            {showLoginActions ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setLoginError('');
                    setForgotPasswordOpen(false);
                    setShowPassword(false);
                    const savedUser = lastRegisteredUsername || readSavedRegisteredUsername();
                    setMobileUsername(savedUser || '');
                    setMobileUsernameMasked(Boolean(savedUser));
                    setMobilePassword('');
                    setMobileLoginModalOpen(true);
                  }}
                  className="w-full h-11 rounded-xl bg-[#1277c9] hover:bg-[#0b528c] text-white text-sm font-semibold shadow-sm active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer"
                >
                  Login
                </button>
                {onFirebaseGoogleLogin && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2.5 text-[11px] text-slate-400">
                      <span className="flex-1 h-px bg-slate-200" />
                      <span>atau</span>
                      <span className="flex-1 h-px bg-slate-200" />
                    </div>
                    {renderGoogleLoginButton('mobile-landing')}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setLoginError('');
                      setForgotPasswordOpen(false);
                      setShowPassword(false);
                      const savedUser = lastRegisteredUsername || readSavedRegisteredUsername();
                      setMobileUsername(savedUser || '');
                      setMobileUsernameMasked(Boolean(savedUser));
                      setMobilePassword('');
                      setMobileLoginModalOpen(true);
                    }}
                    className="h-11 px-2 rounded-xl border border-[#1277c9] bg-white hover:bg-blue-50 text-[#0e62a8] text-xs sm:text-[13px] font-semibold shadow-sm flex items-center justify-center active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer"
                  >
                    <span>Sudah Punya Akun</span>
                  </button>
                  <button
                    type="button"
                    onClick={openRegisterModal}
                    className="h-11 px-2 rounded-xl bg-[#1277c9] hover:bg-[#0b528c] text-white text-xs sm:text-[13px] font-semibold shadow-sm flex items-center justify-center gap-1.5 active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5 shrink-0" />
                    <span>Register Baru</span>
                  </button>
                </div>
                {onFirebaseGoogleLogin && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2.5 text-[11px] text-slate-400">
                      <span className="flex-1 h-px bg-slate-200" />
                      <span>atau</span>
                      <span className="flex-1 h-px bg-slate-200" />
                    </div>
                    {renderGoogleLoginButton('mobile-landing')}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => openForgotModalWith(lastRegisteredUsername || '')}
                  className="w-full py-1 text-xs font-medium text-slate-500 hover:text-[#1277c9] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5 shrink-0" />
                  <span>Lupa Password?</span>
                </button>
              </>
            )}

            <div className="pt-1 flex justify-center">
              <PWAInstallButton variant="login" />
            </div>
          </div>
        </div>
      </div>
      ) : (
      /* ================= LAPTOP & DESKTOP LOGIN VIEW ================= */
      <div className="flex min-h-screen items-center justify-center p-6 xl:p-8 bg-[#ecf0f5]">
        <div className="w-full max-w-4xl xl:max-w-5xl bg-white rounded-2xl shadow-md border border-slate-200/90 overflow-hidden grid grid-cols-12">
          {/* Left Welcome Column full-bleed with uploaded SISMA illustration */}
          <div className="col-span-6 bg-[#1277C9] text-white flex flex-col justify-between relative overflow-hidden">
            {/* Label Versi Aplikasi di Atas Tombol Sumber Lisensi Desktop */}
            <span className="absolute top-2.5 left-4 z-20 text-[10.5px] font-medium tracking-wide text-white/85 select-none pointer-events-none whitespace-nowrap">
              Versi 2.19.1.26
            </span>

            {/* Tombol Sumber Lisensi di Sebelah Kiri Desktop (sejajar dengan Kontak Kami) */}
            <button
              type="button"
              onClick={() => setLicenseOpen(true)}
              aria-label="Sumber Lisensi"
              className="absolute top-7 left-0 z-20 flex items-center gap-2 rounded-r-full bg-[#0a4475]/85 hover:bg-[#083760] pl-4 pr-4 py-2 text-white shadow-sm backdrop-blur-[2px] active:scale-[0.97] transition-all cursor-pointer"
            >
              <span className="text-[11.5px] font-semibold leading-[1.12] text-right tracking-tight">
                Sumber
                <br />
                Lisensi
              </span>
              <ScrollText className="w-[21px] h-[21px] text-white/95 stroke-[1.9] shrink-0" />
            </button>

            {/* Tombol Kontak Kami di Sebelah Kanan Desktop (sejajar dengan Sumber Lisensi) */}
            <button
              type="button"
              onClick={() => setContactOpen(true)}
              aria-label="Kontak Kami"
              className="absolute top-7 right-0 z-20 flex items-center gap-2 rounded-l-full bg-[#0a4475]/85 hover:bg-[#083760] pl-4 pr-4 py-2 text-white shadow-sm backdrop-blur-[2px] active:scale-[0.97] transition-all cursor-pointer"
            >
              <Headphones className="w-[21px] h-[21px] text-white/95 stroke-[1.9] shrink-0" />
              <span className="text-[11.5px] font-semibold leading-[1.12] text-left tracking-tight">
                Kontak
                <br />
                Kami
              </span>
            </button>

            <div className="w-full flex-1 flex flex-col bg-[#1277C9] justify-end">
              {renderWelcomeIllustration('desktop')}
            </div>

            <div className="px-8 py-4 bg-gradient-to-b from-[#0F6AB5] to-[#0B528C] border-t border-white/15">
              <p className="text-[11px] text-white/80 mb-2.5 text-center">
                {profile.organizationName}
              </p>
              <p className="text-xs font-semibold text-white/95 mb-2.5">
                Fast Menu Informasi Majlis
              </p>
              <div className="grid grid-cols-4 gap-2">
                {fastMenuItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (item.id === 'qosidah') {
                        setQosidahComingSoonOpen(true);
                        return;
                      }
                      setClosingFastPreview(false);
                      setFastPreview(item.id);
                    }}
                    className="flex flex-col items-center gap-1.5 p-2 rounded-xl bg-white/10 hover:bg-white/20 active:scale-[0.97] transition-all cursor-pointer"
                  >
                    <span className="w-11 h-11 rounded-[14px] bg-[#E5F1FC] flex items-center justify-center shadow-xs">
                      <SismaMenuIcon id={item.iconId} className="w-7 h-7" />
                    </span>
                    <span className="text-[11px] font-medium text-white text-center leading-tight">
                      {item.label}
                    </span>
                  </button>
                ))}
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
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0b528c] rounded-md cursor-pointer"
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
                  <div className="flex items-center border border-slate-300 rounded-lg px-3 focus-within:border-[#1277c9]">
                    <User className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      type="text"
                      value={
                        desktopUsernameMasked
                          ? maskUsernameExample(email)
                          : email
                      }
                      onChange={(e) => {
                        const rawVal = e.target.value;
                        if (desktopUsernameMasked) {
                          const maskedVal = maskUsernameExample(email);
                          setDesktopUsernameMasked(false);
                          if (rawVal.length > maskedVal.length && rawVal.startsWith(maskedVal)) {
                            setEmail(rawVal.slice(maskedVal.length));
                          } else {
                            setEmail('');
                          }
                        } else {
                          setEmail(rawVal);
                        }
                        if (loginError) setLoginError('');
                        if (loginNeedsReregister) setLoginNeedsReregister(null);
                      }}
                      placeholder={usernamePlaceholder}
                      className="w-full py-2.5 px-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
                      autoComplete="username"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      required
                    />
                    {email && (
                      <button
                        type="button"
                        onClick={() => {
                          setDesktopUsernameMasked(false);
                          setEmail('');
                          if (loginError) setLoginError('');
                          if (loginNeedsReregister) setLoginNeedsReregister(null);
                        }}
                        aria-label="Hapus atau ganti username"
                        className="p-1 text-slate-400 hover:text-slate-600 transition-colors shrink-0 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Kata Sandi
                  </label>
                  <div className="flex items-center border border-slate-300 rounded-lg px-3 focus-within:border-[#1277c9]">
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
                      className="text-xs font-semibold text-[#0e62a8] hover:underline cursor-pointer"
                    >
                      Lupa Password?
                    </button>
                  </div>
                </div>

                <div className="pt-1 space-y-2">
                  <button
                    type="submit"
                    disabled={loginSubmitting}
                    className="w-full h-11 rounded-lg bg-[#1277c9] hover:bg-[#0b528c] disabled:opacity-60 text-white text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {loginSubmitting ? 'Memverifikasi...' : 'Login'}
                  </button>

                  {!hasRegistered && (
                    <button
                      type="button"
                      onClick={openRegisterModal}
                      className="w-full h-11 rounded-lg border border-[#1277c9] bg-white hover:bg-blue-50 text-[#0e62a8] text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4 shrink-0" />
                      <span>Register Baru</span>
                    </button>
                  )}

                  {onFirebaseGoogleLogin && (
                    <div className="pt-1 space-y-2">
                      <div className="flex items-center gap-2.5 text-[11px] text-slate-400">
                        <span className="flex-1 h-px bg-slate-200" />
                        <span>atau</span>
                        <span className="flex-1 h-px bg-slate-200" />
                      </div>
                      {renderGoogleLoginButton('desktop')}
                    </div>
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

      {/* ================= BOTTOM-SHEET MOBILE LOGIN DRAWER ================= */}
      {mobileLoginModalOpen && (() => {
        const canSubmitMobileLogin =
          Boolean(mobileUsername.trim()) &&
          mobilePassword.trim().length >= 4 &&
          !loginSubmitting;

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Formulir Login SISMA"
            className="fixed inset-0 z-50 flex flex-col justify-end"
          >
            {/* Dark translucent backdrop */}
            <button
              type="button"
              aria-label="Tutup formulir login"
              onClick={() => {
                setLoginError('');
                setLoginNeedsReregister(null);
                setForgotPasswordOpen(false);
                setMobileLoginModalOpen(false);
              }}
              className="absolute inset-0 bg-black/45 animate-sisma-backdrop cursor-default"
            />

            {/* Sliding white bottom sheet */}
            <form
              onSubmit={handleMobileScreenLoginSubmit}
              className="relative z-10 w-full max-w-md mx-auto bg-white rounded-t-[24px] shadow-[0_-8px_30px_rgba(15,23,42,0.18)] px-5 pt-4 pb-[calc(var(--safe-bottom)+1.5rem)] animate-sisma-sheet-up max-h-[88svh] overflow-y-auto"
            >
              {/* Header: Batalkan | Login | spacer */}
              <div className="grid grid-cols-3 items-center mb-5">
                <button
                  type="button"
                  onClick={() => {
                    setLoginError('');
                    setLoginNeedsReregister(null);
                    setForgotPasswordOpen(false);
                    setMobileLoginModalOpen(false);
                  }}
                  className="justify-self-start text-[13px] font-medium text-[#1277c9] hover:text-[#1277c9] active:opacity-75 transition-colors cursor-pointer py-1"
                >
                  Batalkan
                </button>
                <h2 className="text-center text-[16px] font-bold text-[#333333]">
                  Login
                </h2>
                <span aria-hidden="true" />
              </div>

              {registerSuccessMsg && (
                <div
                  role="status"
                  className="mb-3 p-2.5 px-3 rounded-xl bg-emerald-50 text-[#007a42] border border-emerald-200 flex items-start gap-2"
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
                <div className="mb-3 p-2.5 px-3 text-xs text-[#dd4b39] bg-red-50 border border-red-200 rounded-xl space-y-2">
                  <p>{loginError}</p>
                  {loginNeedsReregister && (
                    <button
                      type="button"
                      onClick={() => openReregisterWith(loginNeedsReregister)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0b528c] rounded-lg cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Register Ulang Sekarang</span>
                    </button>
                  )}
                </div>
              )}

              {/* Form Fields */}
              <div className="space-y-3.5">
                {/* Username Field */}
                <div className="flex items-center gap-3 px-3.5 h-12 rounded-xl border border-slate-200 bg-white focus-within:border-[#1277c9] focus-within:ring-2 focus-within:ring-[#1277c9]/15 transition-all">
                  <User className="w-[18px] h-[18px] text-slate-400 fill-slate-400/20 shrink-0" />
                  <input
                    type="text"
                    value={
                      mobileUsernameMasked
                        ? maskUsernameExample(mobileUsername)
                        : mobileUsername
                    }
                    onChange={(e) => {
                      const rawVal = e.target.value;
                      if (mobileUsernameMasked) {
                        const maskedVal = maskUsernameExample(mobileUsername);
                        setMobileUsernameMasked(false);
                        if (rawVal.length > maskedVal.length && rawVal.startsWith(maskedVal)) {
                          setMobileUsername(rawVal.slice(maskedVal.length));
                        } else {
                          setMobileUsername('');
                        }
                      } else {
                        setMobileUsername(rawVal);
                      }
                      if (loginError) setLoginError('');
                      if (loginNeedsReregister) setLoginNeedsReregister(null);
                    }}
                    placeholder={usernamePlaceholder}
                    aria-label="Username atau email"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    className="w-full text-base text-slate-800 placeholder:text-slate-400 bg-transparent focus:outline-none"
                    required
                  />
                  {mobileUsername && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileUsernameMasked(false);
                        setMobileUsername('');
                        if (loginError) setLoginError('');
                        if (loginNeedsReregister) setLoginNeedsReregister(null);
                      }}
                      aria-label="Hapus atau ganti username"
                      className="p-1 text-slate-400 hover:text-slate-600 transition-colors shrink-0 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Password Field */}
                <div className="flex items-center gap-3 px-3.5 h-12 rounded-xl border border-slate-200 bg-white focus-within:border-[#1277c9] focus-within:ring-2 focus-within:ring-[#1277c9]/15 transition-all">
                  <Lock className="w-[18px] h-[18px] text-slate-400 fill-slate-400/20 shrink-0" />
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
                    className="w-full text-base text-slate-800 placeholder:text-slate-300 bg-transparent focus:outline-none"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                    className="p-1 text-slate-400 hover:text-slate-600 transition-colors shrink-0 cursor-pointer"
                  >
                    {showPassword ? (
                      <Eye className="w-5 h-5 stroke-[1.8]" />
                    ) : (
                      <EyeOff className="w-5 h-5 stroke-[1.8]" />
                    )}
                  </button>
                </div>
              </div>

              {/* Submit Button */}
              <button
                type="submit"
                disabled={!canSubmitMobileLogin}
                className={`mt-5 w-full h-12 rounded-xl text-[15px] font-semibold transition-all ${
                  canSubmitMobileLogin
                    ? 'bg-[#1277c9] hover:bg-[#0b528c] text-white shadow-sm active:scale-[0.99] cursor-pointer'
                    : 'bg-[#f1f2f4] text-[#b4b7be] cursor-not-allowed'
                }`}
              >
                {loginSubmitting ? 'Memverifikasi...' : 'Login'}
              </button>

              {onFirebaseGoogleLogin && (
                <div className="mt-3 space-y-2.5">
                  <div className="flex items-center gap-2.5 text-[11px] text-slate-400">
                    <span className="flex-1 h-px bg-slate-200" />
                    <span>atau</span>
                    <span className="flex-1 h-px bg-slate-200" />
                  </div>
                  {renderGoogleLoginButton('sheet')}
                </div>
              )}

              {/* Lupa Password? */}
              <div className="mt-4 text-center">
                <button
                  type="button"
                  onClick={() => openForgotModalWith(mobileUsername || lastRegisteredUsername || '')}
                  className="text-[13px] font-medium text-[#1277c9] hover:text-[#1277c9] underline underline-offset-2 transition-colors cursor-pointer"
                >
                  Lupa Password?
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* ================= FAST MENU FULL-SCREEN SUBPAGE (OUTSIDE AUTHENTICATED APP) ================= */}
      {fastPreview !== null && (() => {
        const fastPreviewTitle =
          fastPreview === 'qosidah'
            ? 'Qosidah'
            : fastPreview === 'jadwal'
              ? 'Jadwal Kegiatan Majlis'
              : fastPreview === 'profil_majlis'
                ? 'Profil Majlis'
                : fastPreview === 'about'
                  ? 'Tentang Aplikasi'
                  : 'Informasi Majlis';

        return (
          <div
            role="region"
            aria-label={`Halaman ${fastPreviewTitle}`}
            className={`fixed inset-0 z-50 bg-[#F2F6FA] flex flex-col overflow-hidden ${
              closingFastPreview
                ? 'animate-sisma-slide-out-right pointer-events-none'
                : 'animate-sisma-slide-in'
            }`}
          >
            {/* Top SISMA Blue App Bar */}
            <header className="bg-[#1277C9] text-white pt-[var(--safe-top)] shrink-0 shadow-xs">
              <div className="h-[54px] px-2 flex items-center justify-between max-w-2xl mx-auto">
                <button
                  type="button"
                  onClick={closeFastPreviewAnimated}
                  aria-label="Kembali ke halaman login"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-white/10 active:bg-white/20 transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <h1 className="text-[16px] font-bold tracking-tight truncate px-2">
                  {fastPreviewTitle}
                </h1>
                <span className="min-h-[44px] min-w-[44px]" aria-hidden="true" />
              </div>
            </header>

            {/* Full-screen Scrollable Body */}
            <div className="flex-1 overflow-y-auto pb-[calc(var(--safe-bottom)+2rem)]">
              <div className="max-w-2xl mx-auto px-4 py-5 space-y-4">
                {fastPreview === 'qosidah' && (
                  <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs">
                    <QosidahView
                      canUpload={false}
                      uploaderName=""
                      sharedQosidahItems={qosidahItems}
                    />
                  </div>
                )}

                {fastPreview === 'jadwal' && (
                  <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs">
                    <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-8 h-8 rounded-full bg-[#EEF6FD] text-[#1277C9] flex items-center justify-center shrink-0">
                          <CalendarCheck className="w-4 h-4" />
                        </span>
                        <h2 className="text-[14px] font-bold text-[#1F2937] truncate">
                          Agenda &amp; Jadwal Majlis
                        </h2>
                      </div>
                      <span className="text-[11px] font-semibold text-[#1277C9] bg-[#EEF6FD] px-2.5 py-0.5 rounded-full shrink-0">
                        {activities.length} Agenda
                      </span>
                    </div>

                    {activities.length === 0 ? (
                      <div className="px-4 py-10 text-center">
                        <span className="mx-auto w-12 h-12 rounded-full bg-[#EEF6FD] text-[#1277C9] flex items-center justify-center mb-3">
                          <CalendarCheck className="w-6 h-6" />
                        </span>
                        <p className="text-sm font-semibold text-[#1F2937]">
                          Belum Ada Jadwal
                        </p>
                        <p className="text-xs text-slate-500 mt-1">
                          Belum ada jadwal kegiatan majlis yang tercatat saat ini.
                        </p>
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {activities.map((act) => (
                          <div
                            key={act.id}
                            className="px-4 py-3.5 flex items-start justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-[13.5px] font-semibold text-[#1F2937] leading-snug">
                                {act.title}
                              </p>
                              <p className="text-[11.5px] text-slate-500 mt-1 font-mono tabular-nums">
                                {formatIndonesianDate(act.date)} · {act.division}
                              </p>
                            </div>
                            <span className="shrink-0 inline-block px-2.5 py-0.5 rounded-full bg-[#EEF6FD] text-[#0E5DA1] border border-[#CBE4FA] text-[10.5px] font-semibold">
                              {act.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {fastPreview === 'profil_majlis' && (
                  <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs">
                    <MajlisProfileView profile={profile} membersCount={members.length} />
                  </div>
                )}

                {fastPreview === 'about' && (
                  <div className="space-y-4 text-slate-700">
                    <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs">
                      <div className="p-5 bg-gradient-to-br from-[#1277C9] via-[#1580d6] to-[#0B528C] text-white flex items-center gap-3.5">
                        <span className="w-12 h-12 rounded-2xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
                          <HelpCircle className="w-6 h-6 text-white" />
                        </span>
                        <div className="min-w-0">
                          <h2 className="text-[15.5px] font-bold leading-snug">
                            {profile.organizationName}
                          </h2>
                          <p className="text-[12px] text-sky-100 font-medium mt-0.5">
                            Sistem Informasi Majlis (SISMA)
                          </p>
                        </div>
                      </div>
                      <div className="p-4 space-y-3">
                        <p className="text-[13px] text-slate-600 leading-relaxed">
                          Aplikasi resmi Majlis Maulid Wat Ta&apos;lim Hijratulfata untuk mengelola data keanggotaan, jadwal kegiatan majlis, iuran kas &amp; arisan, inventaris aset, SK pengurus, serta verifikasi pembayaran QRIS otomatis.
                        </p>
                        <div className="divide-y divide-slate-100 border-t border-slate-100 pt-1">
                          <div className="py-2.5 flex items-center justify-between text-[12.5px]">
                            <span className="text-slate-500">Periode Kepengurusan</span>
                            <span className="font-semibold text-[#1F2937]">{profile.period}</span>
                          </div>
                          <div className="py-2.5 flex items-center justify-between text-[12.5px]">
                            <span className="text-slate-500">Versi Aplikasi</span>
                            <span className="font-semibold text-[#1277C9] tabular-nums">2.19.1.26</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* ================= FORGOT PASSWORD FULL SCREEN (MOBILE) & MODAL (DESKTOP) ================= */}
      {forgotPasswordOpen && !isLaptop ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={forgotStep === 'new-password' ? 'Halaman Kata Sandi Baru' : 'Halaman Lupa Password'}
          className={`fixed inset-0 z-50 bg-white flex flex-col overflow-hidden ${
            closingForgot ? 'animate-sisma-slide-out-right pointer-events-none' : 'animate-sisma-slide-in'
          }`}
        >
          {/* Top Cobalt Blue App Bar */}
          <header className="bg-[#1277c9] text-white pt-[var(--safe-top)] shrink-0 shadow-xs">
            <div className="h-14 px-3 grid grid-cols-5 items-center">
              <button
                type="button"
                onClick={() => {
                  if (forgotStep === 'new-password') {
                    setForgotStep('otp');
                    setForgotResetToken('');
                    setForgotNewPassword('');
                    setForgotConfirmPassword('');
                    setForgotStatus(null);
                    return;
                  }
                  closeForgotAnimated();
                }}
                aria-label={forgotStep === 'new-password' ? 'Kembali ke verifikasi OTP' : 'Kembali ke halaman login'}
                className="justify-self-start w-9 h-9 rounded-full flex items-center justify-center text-white hover:bg-white/15 active:scale-95 transition-all cursor-pointer"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h1 className="col-span-3 text-center text-[16px] font-bold tracking-tight whitespace-nowrap">
                {forgotStep === 'new-password' ? 'Kata Sandi Baru' : 'Lupa Password'}
              </h1>
              <span aria-hidden="true" />
            </div>
          </header>

          {forgotStep === 'otp' ? (
            <form
              key="mobile-forgot-otp"
              onSubmit={handleVerifyWhatsAppOtp}
              className="flex-1 flex flex-col justify-between overflow-y-auto px-5 pt-5 pb-[calc(var(--safe-bottom)+1.25rem)] max-w-md w-full mx-auto animate-sisma-fade-in"
            >
              <div>
                <h2 className="text-[15px] font-bold text-[#1277c9]">Data Akun &amp; Verifikasi OTP</h2>
                <p className="mt-1 text-[12.5px] text-slate-600 leading-relaxed">
                  Pastikan data akun yang kamu isikan sesuai dengan yang terdaftar di SISMA untuk menerima kode OTP via WhatsApp.
                </p>

                {/* Fields */}
                <div className="mt-5 space-y-4">
                  {/* Username Row */}
                  <label className="flex items-center gap-3.5 pb-2 border-b border-slate-200 focus-within:border-[#1277c9] transition-colors cursor-text">
                    <User className="w-6 h-6 text-[#1277c9] stroke-[1.7] shrink-0" />
                    <div className="flex-1 min-w-0">
                      <span className="block text-[11px] font-medium text-slate-400">
                        Username
                      </span>
                      <input
                        type="text"
                        value={forgotIdentity}
                        onChange={(e) => {
                          setForgotIdentity(e.target.value.toUpperCase());
                          if (forgotStatus) setForgotStatus(null);
                        }}
                        placeholder="Masukkan Username"
                        aria-label="Username"
                        autoComplete="username"
                        autoCapitalize="characters"
                        className="mt-0.5 w-full text-[15px] font-semibold uppercase text-slate-800 placeholder:normal-case placeholder:text-slate-400 placeholder:font-medium bg-transparent focus:outline-none"
                        required
                      />
                    </div>
                  </label>

                  {/* Email Row */}
                  <label className="flex items-center gap-3.5 pb-2 border-b border-slate-200 focus-within:border-[#1277c9] transition-colors cursor-text">
                    <Mail className="w-6 h-6 text-[#1277c9] stroke-[1.7] shrink-0" />
                    <div className="flex-1 min-w-0">
                      <span className="block text-[11px] font-medium text-slate-400">
                        Email
                      </span>
                      <input
                        type="email"
                        value={forgotEmail}
                        onChange={(e) => {
                          setForgotEmail(e.target.value);
                          if (forgotStatus) setForgotStatus(null);
                        }}
                        placeholder="Masukkan Email"
                        aria-label="Email"
                        autoComplete="email"
                        className="mt-0.5 w-full text-[15px] font-semibold text-slate-800 placeholder:text-slate-400 placeholder:font-medium bg-transparent focus:outline-none"
                        required
                      />
                    </div>
                  </label>

                  {/* WhatsApp Number Row */}
                  <div>
                    <div className="flex items-center gap-3.5 pb-2 border-b border-slate-200 focus-within:border-[#1277c9] transition-colors">
                      <Phone className="w-6 h-6 text-[#1277c9] stroke-[1.7] shrink-0" />
                      <div className="flex-1 min-w-0">
                        <span className="block text-[11px] font-medium text-slate-400">
                          Nomor WhatsApp (Otomatis dari Data Anggota)
                        </span>
                        <input
                          type="tel"
                          inputMode="tel"
                          value={forgotPhone}
                          onChange={(e) => {
                            setForgotPhone(e.target.value.replace(/[^\d+\s-]/g, ''));
                            if (forgotStatus) setForgotStatus(null);
                          }}
                          placeholder={
                            forgotPhoneLookupLoading
                              ? 'Mencari di Data Anggota...'
                              : forgotPhoneLookup?.hasPhone && forgotPhoneLookup.maskedPhone
                                ? forgotPhoneLookup.maskedPhone
                                : 'Otomatis dari Data Anggota'
                          }
                          aria-label="Nomor WhatsApp"
                          autoComplete="tel"
                          className={`mt-0.5 w-full text-[15px] font-semibold bg-transparent focus:outline-none ${
                            forgotPhoneLookup?.hasPhone && !forgotPhone
                              ? 'placeholder:text-emerald-700 placeholder:font-semibold text-slate-800'
                              : 'placeholder:text-slate-400 placeholder:font-medium text-slate-800'
                          }`}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRequestWhatsAppOtp()}
                        disabled={
                          forgotOtpSending ||
                          forgotOtpCooldown > 0 ||
                          !forgotIdentity.trim() ||
                          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(forgotEmail.trim()) ||
                          Boolean(forgotPhoneLookup?.isAdminBlocked)
                        }
                        className={`shrink-0 px-3 py-1.5 rounded-lg text-[11.5px] font-semibold whitespace-nowrap transition-all ${
                          forgotOtpSending ||
                          forgotOtpCooldown > 0 ||
                          !forgotIdentity.trim() ||
                          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(forgotEmail.trim()) ||
                          Boolean(forgotPhoneLookup?.isAdminBlocked)
                            ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                            : 'bg-[#1277c9] hover:bg-[#0b528c] text-white shadow-2xs active:scale-95 cursor-pointer'
                        }`}
                      >
                        {forgotOtpSending
                          ? 'Mengirim...'
                          : forgotOtpCooldown > 0
                            ? `Ulang (${forgotOtpCooldown}d)`
                            : forgotChallengeId
                              ? 'Kirim Ulang'
                              : 'Kirim OTP'}
                      </button>
                    </div>
                    {!forgotPhoneLookupLoading && forgotPhoneLookup?.hasPhone && forgotPhoneLookup.maskedPhone && (
                      <p className="mt-1.5 text-[11px] font-medium text-emerald-700">
                        {forgotPhoneLookup.source === 'data_anggota'
                          ? `Terhubung dari Data Anggota: ${forgotPhoneLookup.maskedPhone} (langsung tekan "Kirim OTP").`
                          : `Nomor terdaftar ditemukan: ${forgotPhoneLookup.maskedPhone} (langsung tekan "Kirim OTP").`}
                      </p>
                    )}
                    {!forgotPhoneLookupLoading && forgotPhoneLookup?.isAdminBlocked && (
                      <p className="mt-1.5 text-[11px] font-medium text-[#dd4b39]">
                        {forgotPhoneLookup.message || 'Password administrator utama tidak dapat direset melalui OTP.'}
                      </p>
                    )}
                    {!forgotPhoneLookupLoading && forgotPhoneLookup?.found && !forgotPhoneLookup.hasPhone && (
                      <p className="mt-1.5 text-[11px] font-medium text-amber-700">
                        Nomor WhatsApp belum tercatat di menu Data Anggota untuk akun ini. Hubungi Pengurus / Tim IT.
                      </p>
                    )}
                  </div>
                </div>

                {/* OTP 6 Digit Section */}
                <div className="mt-6">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[13px] font-bold text-[#1277c9]">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>Kode OTP 6 Digit</span>
                    </span>
                    {forgotMaskedPhone && (
                      <span className="text-[11px] font-medium text-emerald-700">
                        Ke {forgotMaskedPhone}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[11.5px] text-slate-500">
                    {forgotChallengeId
                      ? 'Masukkan 6 digit kode OTP yang telah dikirim ke WhatsApp Anda.'
                      : 'Tekan "Kirim OTP" di atas, lalu masukkan 6 digit kode dari WhatsApp.'}
                  </p>
                  <div className="mt-3 grid grid-cols-6 gap-2" aria-label="Kolom kode OTP 6 digit">
                    {forgotOtpDigits.map((digit, idx) => (
                      <input
                        key={idx}
                        ref={(el) => {
                          otpInputRefs.current[idx] = el;
                        }}
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={1}
                        autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                        aria-label={`Digit OTP ${idx + 1}`}
                        value={digit}
                        onChange={(e) => handleOtpDigitChange(idx, e.target.value)}
                        onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                        onPaste={handleOtpPaste}
                        className="h-12 w-full rounded-xl border border-slate-300 bg-slate-50 text-center text-lg font-bold text-[#1277c9] focus:border-[#1277c9] focus:bg-white focus:ring-2 focus:ring-[#1277c9]/20 focus:outline-none transition-all"
                      />
                    ))}
                  </div>
                  {!forgotChallengeId && forgotOtpCode.length > 0 && (
                    <p className="mt-2 text-[11.5px] font-medium text-amber-700">
                      Sesi kode OTP belum aktif atau sudah berakhir. Silakan tekan tombol &quot;Kirim OTP&quot; terlebih dahulu.
                    </p>
                  )}
                </div>

                {/* Status Feedback */}
                {forgotStatus && (
                  <div
                    role={forgotStatus.type === 'error' ? 'alert' : 'status'}
                    className={`mt-4 p-3 rounded-lg border text-xs leading-relaxed space-y-2 ${
                      forgotStatus.type === 'error'
                        ? 'bg-red-50 border-red-200 text-[#dd4b39]'
                        : forgotStatus.type === 'approved'
                          ? 'bg-emerald-50 border-emerald-200 text-[#008d4c]'
                          : 'bg-emerald-50 border-emerald-200 text-[#007a42]'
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
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-lg cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>Register Ulang Sekarang</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Informasi Box */}
                <div className="mt-5 p-3.5 rounded-lg border border-[#1277c9]/40 bg-[#eef5fc]">
                  <div className="flex items-center gap-1.5 text-[#1277c9]">
                    <Info className="w-4 h-4 shrink-0" />
                    <span className="text-[12.5px] font-bold">Informasi</span>
                  </div>
                  <p className="mt-1 text-[11.5px] text-slate-700 leading-relaxed">
                    Jangan bagikan kode OTP kepada siapa pun. Setelah kode OTP berhasil diverifikasi, Anda akan diarahkan ke halaman pembuatan kata sandi baru.
                  </p>
                </div>
              </div>

              {/* Bottom Pinned Action Button */}
              <button
                type="submit"
                disabled={
                  forgotOtpVerifying ||
                  !forgotChallengeId ||
                  forgotOtpCode.length !== 6
                }
                className={`mt-6 w-full h-12 rounded-xl text-[15px] font-semibold text-white transition-all shrink-0 ${
                  !forgotOtpVerifying &&
                  forgotChallengeId &&
                  forgotOtpCode.length === 6
                    ? 'bg-[#1277c9] hover:bg-[#0b528c] shadow-sm active:scale-[0.99] cursor-pointer'
                    : 'bg-[#b8d4ee] cursor-not-allowed'
                }`}
              >
                {forgotOtpVerifying ? 'Memverifikasi OTP...' : 'Verifikasi Kode OTP'}
              </button>
            </form>
          ) : (
            <form
              key="mobile-forgot-new-password"
              onSubmit={(e) => void handleSubmitNewPassword(e)}
              className="flex-1 flex flex-col justify-between overflow-y-auto px-5 pt-6 pb-[calc(var(--safe-bottom)+1.25rem)] max-w-md w-full mx-auto animate-sisma-slide-in"
            >
              <div>
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-2.5">
                  <CheckCircle2 className="w-5 h-5 text-[#008d4c] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-[13px] font-bold text-[#007a42]">
                      Verifikasi OTP Berhasil
                    </p>
                    <p className="text-[11.5px] text-emerald-800/90 mt-0.5 break-all">
                      Silakan buat kata sandi baru untuk akun <strong>{forgotResetMemberName || forgotResetEmail}</strong>.
                    </p>
                  </div>
                </div>

                <div className="mt-6 space-y-5">
                  {/* Kata Sandi Baru */}
                  <label className="flex items-center gap-3.5 pb-2.5 border-b border-slate-200 focus-within:border-[#1277c9] transition-colors cursor-text">
                    <Lock className="w-6 h-6 text-[#1277c9] stroke-[1.7] shrink-0" />
                    <div className="flex-1 min-w-0">
                      <span className="block text-[11px] font-medium text-slate-400">
                        Kata Sandi Baru
                      </span>
                      <input
                        type={showForgotNewPassword ? 'text' : 'password'}
                        value={forgotNewPassword}
                        onChange={(e) => {
                          setForgotNewPassword(e.target.value);
                          if (forgotStatus) setForgotStatus(null);
                        }}
                        placeholder="Minimal 4 karakter"
                        aria-label="Kata Sandi Baru"
                        autoComplete="new-password"
                        className="mt-0.5 w-full text-[15px] font-semibold text-slate-800 placeholder:text-slate-400 placeholder:font-medium bg-transparent focus:outline-none"
                        required
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowForgotNewPassword((prev) => !prev)}
                      aria-label={showForgotNewPassword ? 'Sembunyikan kata sandi baru' : 'Tampilkan kata sandi baru'}
                      className="p-1.5 text-slate-400 hover:text-[#1277c9] cursor-pointer"
                    >
                      {showForgotNewPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </label>

                  {/* Konfirmasi Kata Sandi */}
                  <label className="flex items-center gap-3.5 pb-2.5 border-b border-slate-200 focus-within:border-[#1277c9] transition-colors cursor-text">
                    <KeyRound className="w-6 h-6 text-[#1277c9] stroke-[1.7] shrink-0" />
                    <div className="flex-1 min-w-0">
                      <span className="block text-[11px] font-medium text-slate-400">
                        Konfirmasi Kata Sandi
                      </span>
                      <input
                        type={showForgotConfirmPassword ? 'text' : 'password'}
                        value={forgotConfirmPassword}
                        onChange={(e) => {
                          setForgotConfirmPassword(e.target.value);
                          if (forgotStatus) setForgotStatus(null);
                        }}
                        placeholder="Ulangi kata sandi baru"
                        aria-label="Konfirmasi Kata Sandi"
                        autoComplete="new-password"
                        className="mt-0.5 w-full text-[15px] font-semibold text-slate-800 placeholder:text-slate-400 placeholder:font-medium bg-transparent focus:outline-none"
                        required
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowForgotConfirmPassword((prev) => !prev)}
                      aria-label={showForgotConfirmPassword ? 'Sembunyikan konfirmasi kata sandi' : 'Tampilkan konfirmasi kata sandi'}
                      className="p-1.5 text-slate-400 hover:text-[#1277c9] cursor-pointer"
                    >
                      {showForgotConfirmPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </label>

                  {forgotConfirmPassword && forgotNewPassword !== forgotConfirmPassword && (
                    <p className="text-xs font-medium text-[#dd4b39]">
                      Konfirmasi kata sandi belum cocok.
                    </p>
                  )}
                </div>

                {forgotStatus && (
                  <div
                    role="alert"
                    className="mt-4 p-3 rounded-lg border bg-red-50 border-red-200 text-[#dd4b39] text-xs leading-relaxed"
                  >
                    {forgotStatus.text}
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={
                  forgotResetSubmitting ||
                  forgotNewPassword.trim().length < 4 ||
                  forgotNewPassword !== forgotConfirmPassword
                }
                className={`mt-6 w-full h-12 rounded-xl text-[15px] font-semibold text-white transition-all shrink-0 ${
                  !forgotResetSubmitting &&
                  forgotNewPassword.trim().length >= 4 &&
                  forgotNewPassword === forgotConfirmPassword
                    ? 'bg-[#1277c9] hover:bg-[#0b528c] shadow-sm active:scale-[0.99] cursor-pointer'
                    : 'bg-[#b8d4ee] cursor-not-allowed'
                }`}
              >
                {forgotResetSubmitting ? 'Menyimpan...' : 'Simpan Kata Sandi'}
              </button>
            </form>
          )}
        </div>
      ) : (
        <Modal
          isOpen={forgotPasswordOpen}
          onClose={() => {
            setForgotPasswordOpen(false);
            resetForgotFlowState();
          }}
          title={forgotStep === 'new-password' ? 'Buat Kata Sandi Baru' : 'Lupa Password (OTP WhatsApp)'}
          maxWidthClass="max-w-sm"
        >
          {forgotStep === 'otp' ? (
            <form onSubmit={handleVerifyWhatsAppOtp} className="space-y-3.5">
              <p className="text-xs text-slate-600 leading-relaxed">
                Masukkan data akun Anda, lalu kirim kode <strong>OTP 6 digit</strong> ke nomor WhatsApp yang terdaftar di SISMA.
              </p>

              {forgotStatus && (
                <div
                  className={`p-3 rounded-lg border text-xs leading-relaxed space-y-2 ${
                    forgotStatus.type === 'error'
                      ? 'bg-red-50 border-red-200 text-[#dd4b39]'
                      : forgotStatus.type === 'approved'
                        ? 'bg-emerald-50 border-emerald-200 text-[#008d4c]'
                        : 'bg-emerald-50 border-emerald-200 text-[#007a42]'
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
                  Username
                </label>
                <input
                  type="text"
                  value={forgotIdentity}
                  onChange={(e) => {
                    setForgotIdentity(e.target.value.toUpperCase());
                    if (forgotStatus) setForgotStatus(null);
                  }}
                  placeholder="Contoh: AHMAD SYAUQI"
                  autoCapitalize="characters"
                  className="w-full px-3 py-2 text-sm uppercase placeholder:normal-case border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Email Akun
                </label>
                <input
                  type="email"
                  value={forgotEmail}
                  onChange={(e) => {
                    setForgotEmail(e.target.value);
                    if (forgotStatus) setForgotStatus(null);
                  }}
                  placeholder="nama@email.com"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nomor WhatsApp (Otomatis dari Data Anggota)
                </label>
                <div className="flex gap-2">
                  <input
                    type="tel"
                    inputMode="tel"
                    value={forgotPhone}
                    onChange={(e) => {
                      setForgotPhone(e.target.value.replace(/[^\d+\s-]/g, ''));
                      if (forgotStatus) setForgotStatus(null);
                    }}
                    placeholder={
                      forgotPhoneLookupLoading
                        ? 'Mencari di Data Anggota...'
                        : forgotPhoneLookup?.hasPhone && forgotPhoneLookup.maskedPhone
                          ? forgotPhoneLookup.maskedPhone
                          : 'Otomatis dari Data Anggota'
                    }
                    className={`flex-1 min-w-0 px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9] ${
                      forgotPhoneLookup?.hasPhone && !forgotPhone
                        ? 'placeholder:text-emerald-700 placeholder:font-semibold'
                        : ''
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => void handleRequestWhatsAppOtp()}
                    disabled={
                      forgotOtpSending ||
                      forgotOtpCooldown > 0 ||
                      !forgotIdentity.trim() ||
                      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(forgotEmail.trim()) ||
                      Boolean(forgotPhoneLookup?.isAdminBlocked)
                    }
                    className="shrink-0 px-3 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0b528c] disabled:bg-slate-200 disabled:text-slate-400 rounded-sm whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                  >
                    {forgotOtpSending
                      ? 'Mengirim...'
                      : forgotOtpCooldown > 0
                        ? `Ulang (${forgotOtpCooldown}d)`
                        : forgotChallengeId
                          ? 'Kirim Ulang'
                          : 'Kirim OTP'}
                  </button>
                </div>
                {!forgotPhoneLookupLoading && forgotPhoneLookup?.hasPhone && forgotPhoneLookup.maskedPhone && (
                  <p className="mt-1 text-[11px] font-medium text-emerald-700">
                    {forgotPhoneLookup.source === 'data_anggota'
                      ? `Terhubung dari Data Anggota: ${forgotPhoneLookup.maskedPhone}`
                      : `Nomor terdaftar ditemukan: ${forgotPhoneLookup.maskedPhone}`}
                  </p>
                )}
                {!forgotPhoneLookupLoading && forgotPhoneLookup?.isAdminBlocked && (
                  <p className="mt-1 text-[11px] font-medium text-[#dd4b39]">
                    {forgotPhoneLookup.message || 'Password administrator utama tidak dapat direset melalui OTP.'}
                  </p>
                )}
                {!forgotPhoneLookupLoading && forgotPhoneLookup?.found && !forgotPhoneLookup.hasPhone && (
                  <p className="mt-1 text-[11px] font-medium text-amber-700">
                    Nomor WhatsApp belum tercatat di menu Data Anggota untuk akun ini.
                  </p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    Kode OTP 6 Digit
                  </label>
                  {forgotMaskedPhone && (
                    <span className="text-[11px] font-medium text-emerald-700">
                      {forgotMaskedPhone}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-6 gap-1.5">
                  {forgotOtpDigits.map((digit, idx) => (
                    <input
                      key={idx}
                      ref={(el) => {
                        otpInputRefs.current[idx] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={1}
                      autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                      aria-label={`Digit OTP ${idx + 1}`}
                      value={digit}
                      onChange={(e) => handleOtpDigitChange(idx, e.target.value)}
                      onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                      onPaste={handleOtpPaste}
                      className="h-10 w-full rounded-sm border border-slate-300 bg-slate-50 text-center text-base font-bold text-[#1277c9] focus:border-[#1277c9] focus:bg-white focus:outline-none"
                    />
                  ))}
                </div>
                {!forgotChallengeId && forgotOtpCode.length > 0 && (
                  <p className="mt-1.5 text-[11px] font-medium text-amber-700">
                    Sesi kode OTP belum aktif atau sudah berakhir. Silakan tekan tombol &quot;Kirim OTP&quot; terlebih dahulu.
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setForgotPasswordOpen(false);
                    resetForgotFlowState();
                  }}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={
                    forgotOtpVerifying ||
                    !forgotChallengeId ||
                    forgotOtpCode.length !== 6
                  }
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0b528c] disabled:bg-[#b8d4ee] disabled:cursor-not-allowed rounded-sm cursor-pointer"
                >
                  {forgotOtpVerifying ? 'Memverifikasi...' : 'Verifikasi OTP'}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={(e) => void handleSubmitNewPassword(e)} className="space-y-3.5">
              <div className="p-2.5 rounded-sm bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                OTP terverifikasi untuk <strong>{forgotResetMemberName || forgotResetEmail}</strong>. Silakan buat kata sandi baru.
              </div>

              {forgotStatus && (
                <div className="p-2.5 rounded-sm border bg-red-50 border-red-200 text-xs text-[#dd4b39]">
                  {forgotStatus.text}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Kata Sandi Baru
                </label>
                <div className="relative">
                  <input
                    type={showForgotNewPassword ? 'text' : 'password'}
                    value={forgotNewPassword}
                    onChange={(e) => {
                      setForgotNewPassword(e.target.value);
                      if (forgotStatus) setForgotStatus(null);
                    }}
                    placeholder="Minimal 4 karakter"
                    autoComplete="new-password"
                    className="w-full px-3 py-2 pr-9 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowForgotNewPassword((prev) => !prev)}
                    aria-label={showForgotNewPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showForgotNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Konfirmasi Kata Sandi
                </label>
                <div className="relative">
                  <input
                    type={showForgotConfirmPassword ? 'text' : 'password'}
                    value={forgotConfirmPassword}
                    onChange={(e) => {
                      setForgotConfirmPassword(e.target.value);
                      if (forgotStatus) setForgotStatus(null);
                    }}
                    placeholder="Ulangi kata sandi baru"
                    autoComplete="new-password"
                    className="w-full px-3 py-2 pr-9 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowForgotConfirmPassword((prev) => !prev)}
                    aria-label={showForgotConfirmPassword ? 'Sembunyikan konfirmasi kata sandi' : 'Tampilkan konfirmasi kata sandi'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showForgotConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {forgotConfirmPassword && forgotNewPassword !== forgotConfirmPassword && (
                  <p className="mt-1 text-[11px] font-medium text-[#dd4b39]">
                    Konfirmasi kata sandi belum cocok.
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setForgotStep('otp');
                    setForgotResetToken('');
                    setForgotNewPassword('');
                    setForgotConfirmPassword('');
                    setForgotStatus(null);
                  }}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm cursor-pointer"
                >
                  Kembali
                </button>
                <button
                  type="submit"
                  disabled={
                    forgotResetSubmitting ||
                    forgotNewPassword.trim().length < 4 ||
                    forgotNewPassword !== forgotConfirmPassword
                  }
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0b528c] disabled:bg-[#b8d4ee] disabled:cursor-not-allowed rounded-sm cursor-pointer"
                >
                  {forgotResetSubmitting ? 'Menyimpan...' : 'Simpan Kata Sandi'}
                </button>
              </div>
            </form>
          )}
        </Modal>
      )}

      {/* ================= KONTAK KAMI FULL SCREEN (MOBILE) & MODAL (DESKTOP) ================= */}
      {contactOpen && !isLaptop ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Halaman Kontak Kami"
          className={`fixed inset-0 z-50 bg-white flex flex-col overflow-hidden ${
            closingContact ? 'animate-sisma-slide-out-right pointer-events-none' : 'animate-sisma-slide-in'
          }`}
        >
          {/* Top Cobalt Blue App Bar */}
          <header className="bg-[#1277c9] text-white pt-[var(--safe-top)] shrink-0 shadow-xs">
            <div className="h-[52px] px-2 flex items-center justify-between max-w-md mx-auto">
              <button
                type="button"
                onClick={closeContactAnimated}
                aria-label="Kembali ke halaman login"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-white/10 active:bg-white/20 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h1 className="text-[16px] font-bold tracking-tight">Kontak Kami</h1>
              <span className="min-h-[44px] min-w-[44px]" aria-hidden="true" />
            </div>
          </header>

          {/* Body Content */}
          <div className="flex-1 overflow-y-auto px-6 pt-6 pb-[calc(var(--safe-bottom)+1.5rem)] max-w-md w-full mx-auto">
            <div className="flex flex-col items-center text-center">
              <img
                src={kontakKamiIllustration}
                alt="Ilustrasi Kontak Kami"
                draggable={false}
                className="w-52 h-52 object-contain select-none"
              />
              <h2 className="mt-2 text-[19px] font-bold text-[#2f3b4c]">
                Hubungi Kami
              </h2>
              <p className="mt-1.5 text-[12.5px] text-slate-400 leading-relaxed max-w-[275px]">
                Kami siap membantu kapan pun dan dimana pun. Silakan hubungi kami kapan pun melalui:
              </p>
            </div>

            <div className="mt-8 divide-y divide-slate-100">
              {/* Email */}
              <a
                href="mailto:majlishijratulfata@gmail.com"
                className="flex items-center gap-4 py-4 px-1 hover:bg-slate-50 active:bg-slate-100 transition-colors rounded-lg"
              >
                <span className="w-10 h-10 rounded-xl bg-[#1277c9]/10 flex items-center justify-center shrink-0">
                  <Mail className="w-5 h-5 text-[#1277c9] stroke-[2]" />
                </span>
                <div className="flex-1 min-w-0">
                  <span className="block text-[11px] font-medium text-slate-400">
                    Email
                  </span>
                  <span className="block text-[14px] font-semibold text-slate-700 truncate">
                    majlishijratulfata@gmail.com
                  </span>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </a>

              {/* WhatsApp */}
              <a
                href="https://wa.me/6282230085818"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-4 py-4 px-1 hover:bg-slate-50 active:bg-slate-100 transition-colors rounded-lg"
              >
                <span className="w-10 h-10 rounded-xl bg-[#25D366]/12 flex items-center justify-center shrink-0">
                  <svg className="w-6 h-6" viewBox="0 0 32 32" aria-hidden="true">
                    <path
                      fill="#25D366"
                      d="M16.04 3C8.84 3 3 8.82 3 16c0 2.3.6 4.54 1.75 6.52L3 29l6.68-1.74A13.02 13.02 0 0 0 16.04 29C23.22 29 29 23.18 29 16S23.22 3 16.04 3z"
                    />
                    <path
                      fill="#FFFFFF"
                      d="M23.26 19.6c-.3-.15-1.78-.88-2.06-.98-.28-.1-.48-.15-.68.15-.2.3-.78.98-.95 1.18-.18.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.8-1.49-1.77-1.66-2.07-.18-.3-.02-.46.13-.6.14-.14.3-.35.45-.53.15-.18.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.68-1.63-.93-2.23-.24-.58-.49-.5-.68-.51h-.58c-.2 0-.52.08-.8.38-.27.3-1.05 1.02-1.05 2.49s1.08 2.89 1.23 3.09c.15.2 2.12 3.24 5.13 4.54.72.31 1.28.5 1.72.64.72.23 1.38.2 1.9.12.58-.09 1.78-.73 2.03-1.43.25-.7.25-1.3.18-1.43-.08-.13-.28-.2-.58-.35z"
                    />
                  </svg>
                </span>
                <div className="flex-1 min-w-0">
                  <span className="block text-[11px] font-medium text-slate-400">
                    WhatsApp
                  </span>
                  <span className="block text-[14px] font-semibold text-slate-700 truncate">
                    082230085818 - TIM IT
                  </span>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </a>

              {/* Instagram */}
              <a
                href="https://www.instagram.com/majlishijratulfata"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-4 py-4 px-1 hover:bg-slate-50 active:bg-slate-100 transition-colors rounded-lg"
              >
                <span className="w-10 h-10 rounded-xl bg-pink-50 flex items-center justify-center shrink-0">
                  <svg className="w-6 h-6" viewBox="0 0 32 32" aria-hidden="true">
                    <defs>
                      <radialGradient id="sismaIgGradMobile" cx="30%" cy="107%" r="150%">
                        <stop offset="0%" stopColor="#fdf497" />
                        <stop offset="5%" stopColor="#fdf497" />
                        <stop offset="45%" stopColor="#fd5949" />
                        <stop offset="60%" stopColor="#d6249f" />
                        <stop offset="90%" stopColor="#285AEB" />
                      </radialGradient>
                    </defs>
                    <rect
                      x="3"
                      y="3"
                      width="26"
                      height="26"
                      rx="7"
                      fill="url(#sismaIgGradMobile)"
                    />
                    <rect
                      x="8.2"
                      y="8.2"
                      width="15.6"
                      height="15.6"
                      rx="4.6"
                      fill="none"
                      stroke="#FFFFFF"
                      strokeWidth="2.1"
                    />
                    <circle
                      cx="16"
                      cy="16"
                      r="3.7"
                      fill="none"
                      stroke="#FFFFFF"
                      strokeWidth="2.1"
                    />
                    <circle cx="20.7" cy="11.3" r="1.2" fill="#FFFFFF" />
                  </svg>
                </span>
                <div className="flex-1 min-w-0">
                  <span className="block text-[11px] font-medium text-slate-400">
                    Instagram
                  </span>
                  <span className="block text-[14px] font-semibold text-slate-700 truncate">
                    @majlishijratulfata
                  </span>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </a>

              {/* TikTok */}
              <a
                href="https://www.tiktok.com/@hijratulfata"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-4 py-4 px-1 hover:bg-slate-50 active:bg-slate-100 transition-colors rounded-lg"
              >
                <span className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center shrink-0">
                  <svg className="w-6 h-6" viewBox="0 0 32 32" aria-hidden="true">
                    <rect x="3" y="3" width="26" height="26" rx="7" fill="#0f172a" />
                    <path
                      fill="#25F4EE"
                      d="M17.2 8.2h2.3c.2 1.8 1.2 3.1 2.9 3.5v2.3c-1.1 0-2.1-.3-2.9-.8v5.5a4.8 4.8 0 1 1-4.1-4.7v2.4a2.4 2.4 0 1 0 1.8 2.3V8.2z"
                      transform="translate(-0.8 -0.5)"
                    />
                    <path
                      fill="#FE2C55"
                      d="M17.2 8.2h2.3c.2 1.8 1.2 3.1 2.9 3.5v2.3c-1.1 0-2.1-.3-2.9-.8v5.5a4.8 4.8 0 1 1-4.1-4.7v2.4a2.4 2.4 0 1 0 1.8 2.3V8.2z"
                      transform="translate(0.6 0.4)"
                    />
                    <path
                      fill="#FFFFFF"
                      d="M17.2 8.2h2.3c.2 1.8 1.2 3.1 2.9 3.5v2.3c-1.1 0-2.1-.3-2.9-.8v5.5a4.8 4.8 0 1 1-4.1-4.7v2.4a2.4 2.4 0 1 0 1.8 2.3V8.2z"
                    />
                  </svg>
                </span>
                <div className="flex-1 min-w-0">
                  <span className="block text-[11px] font-medium text-slate-400">
                    TikTok
                  </span>
                  <span className="block text-[14px] font-semibold text-slate-700 truncate">
                    hijratulfata
                  </span>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </a>
            </div>
          </div>
        </div>
      ) : (
        <Modal
          isOpen={contactOpen}
          onClose={() => setContactOpen(false)}
          title="Kontak Kami"
          maxWidthClass="max-w-sm"
        >
          <div className="space-y-4">
            <div className="flex flex-col items-center text-center">
              <img
                src={kontakKamiIllustration}
                alt="Ilustrasi Kontak Kami"
                draggable={false}
                className="w-36 h-36 object-contain select-none"
              />
              <h3 className="mt-1 text-base font-bold text-[#2f3b4c]">
                Hubungi Kami
              </h3>
              <p className="mt-1 text-xs text-slate-500 leading-relaxed max-w-[260px]">
                Kami siap membantu kapan pun dan dimana pun. Silakan hubungi kami kapan pun melalui:
              </p>
            </div>

            <div className="divide-y divide-slate-100 border-t border-slate-100">
              <a
                href="mailto:majlishijratulfata@gmail.com"
                className="flex items-center gap-3 py-3 px-1 hover:bg-slate-50 transition-colors rounded-lg"
              >
                <span className="w-9 h-9 rounded-lg bg-[#1277c9]/10 flex items-center justify-center shrink-0">
                  <Mail className="w-[18px] h-[18px] text-[#1277c9] stroke-[2]" />
                </span>
                <div className="flex-1 min-w-0">
                  <span className="block text-[11px] font-medium text-slate-400">
                    Email
                  </span>
                  <span className="block text-sm font-semibold text-slate-700 truncate">
                    majlishijratulfata@gmail.com
                  </span>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </a>

              <a
                href="https://wa.me/6282230085818"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-3 py-3 px-1 hover:bg-slate-50 transition-colors rounded-lg"
              >
                <span className="w-9 h-9 rounded-lg bg-[#25D366]/12 flex items-center justify-center shrink-0">
                  <svg className="w-5 h-5" viewBox="0 0 32 32" aria-hidden="true">
                    <path
                      fill="#25D366"
                      d="M16.04 3C8.84 3 3 8.82 3 16c0 2.3.6 4.54 1.75 6.52L3 29l6.68-1.74A13.02 13.02 0 0 0 16.04 29C23.22 29 29 23.18 29 16S23.22 3 16.04 3z"
                    />
                    <path
                      fill="#FFFFFF"
                      d="M23.26 19.6c-.3-.15-1.78-.88-2.06-.98-.28-.1-.48-.15-.68.15-.2.3-.78.98-.95 1.18-.18.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.8-1.49-1.77-1.66-2.07-.18-.3-.02-.46.13-.6.14-.14.3-.35.45-.53.15-.18.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.68-1.63-.93-2.23-.24-.58-.49-.5-.68-.51h-.58c-.2 0-.52.08-.8.38-.27.3-1.05 1.02-1.05 2.49s1.08 2.89 1.23 3.09c.15.2 2.12 3.24 5.13 4.54.72.31 1.28.5 1.72.64.72.23 1.38.2 1.9.12.58-.09 1.78-.73 2.03-1.43.25-.7.25-1.3.18-1.43-.08-.13-.28-.2-.58-.35z"
                    />
                  </svg>
                </span>
                <div className="flex-1 min-w-0">
                  <span className="block text-[11px] font-medium text-slate-400">
                    WhatsApp
                  </span>
                  <span className="block text-sm font-semibold text-slate-700 truncate">
                    082230085818 - TIM IT
                  </span>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </a>

              <a
                href="https://www.instagram.com/majlishijratulfata"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-3 py-3 px-1 hover:bg-slate-50 transition-colors rounded-lg"
              >
                <span className="w-9 h-9 rounded-lg bg-pink-50 flex items-center justify-center shrink-0">
                  <svg className="w-5 h-5" viewBox="0 0 32 32" aria-hidden="true">
                    <defs>
                      <radialGradient id="sismaIgGradDesktop" cx="30%" cy="107%" r="150%">
                        <stop offset="0%" stopColor="#fdf497" />
                        <stop offset="5%" stopColor="#fdf497" />
                        <stop offset="45%" stopColor="#fd5949" />
                        <stop offset="60%" stopColor="#d6249f" />
                        <stop offset="90%" stopColor="#285AEB" />
                      </radialGradient>
                    </defs>
                    <rect
                      x="3"
                      y="3"
                      width="26"
                      height="26"
                      rx="7"
                      fill="url(#sismaIgGradDesktop)"
                    />
                    <rect
                      x="8.2"
                      y="8.2"
                      width="15.6"
                      height="15.6"
                      rx="4.6"
                      fill="none"
                      stroke="#FFFFFF"
                      strokeWidth="2.1"
                    />
                    <circle
                      cx="16"
                      cy="16"
                      r="3.7"
                      fill="none"
                      stroke="#FFFFFF"
                      strokeWidth="2.1"
                    />
                    <circle cx="20.7" cy="11.3" r="1.2" fill="#FFFFFF" />
                  </svg>
                </span>
                <div className="flex-1 min-w-0">
                  <span className="block text-[11px] font-medium text-slate-400">
                    Instagram
                  </span>
                  <span className="block text-sm font-semibold text-slate-700 truncate">
                    @majlishijratulfata
                  </span>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </a>

              <a
                href="https://www.tiktok.com/@hijratulfata"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-3 py-3 px-1 hover:bg-slate-50 transition-colors rounded-lg"
              >
                <span className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                  <svg className="w-5 h-5" viewBox="0 0 32 32" aria-hidden="true">
                    <rect x="3" y="3" width="26" height="26" rx="7" fill="#0f172a" />
                    <path
                      fill="#25F4EE"
                      d="M17.2 8.2h2.3c.2 1.8 1.2 3.1 2.9 3.5v2.3c-1.1 0-2.1-.3-2.9-.8v5.5a4.8 4.8 0 1 1-4.1-4.7v2.4a2.4 2.4 0 1 0 1.8 2.3V8.2z"
                      transform="translate(-0.8 -0.5)"
                    />
                    <path
                      fill="#FE2C55"
                      d="M17.2 8.2h2.3c.2 1.8 1.2 3.1 2.9 3.5v2.3c-1.1 0-2.1-.3-2.9-.8v5.5a4.8 4.8 0 1 1-4.1-4.7v2.4a2.4 2.4 0 1 0 1.8 2.3V8.2z"
                      transform="translate(0.6 0.4)"
                    />
                    <path
                      fill="#FFFFFF"
                      d="M17.2 8.2h2.3c.2 1.8 1.2 3.1 2.9 3.5v2.3c-1.1 0-2.1-.3-2.9-.8v5.5a4.8 4.8 0 1 1-4.1-4.7v2.4a2.4 2.4 0 1 0 1.8 2.3V8.2z"
                    />
                  </svg>
                </span>
                <div className="flex-1 min-w-0">
                  <span className="block text-[11px] font-medium text-slate-400">
                    TikTok
                  </span>
                  <span className="block text-sm font-semibold text-slate-700 truncate">
                    hijratulfata
                  </span>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </a>
            </div>
          </div>
        </Modal>
      )}

      {/* ================= SUMBER LISENSI FULL SCREEN (MOBILE) & MODAL (DESKTOP) ================= */}
      {(() => {
        const isEn = licenseLang === 'en';
        const licenseCopy = isEn
          ? {
              pageTitle: 'License Sources',
              pageAria: 'License Sources Page',
              backAria: 'Back to login page',
              switchAria: 'Switch language to Indonesian',
              imgAlt: 'License Sources Illustration',
              heading: 'Application License Information',
              version: 'Version 2.19.1.26',
              copyright:
                "Copyright © 2026 Majlis Maulid Wat Ta'lim Hijratulfata. All rights reserved.",
              intro:
                'This application is licensed, not sold, to you for internal use by official members to manage data, organizational activities, rotating savings (arisan) services, and digital payment transactions. All source code, interface designs, logos, and assets within it are the exclusive property of the developer and may not be copied, modified, redistributed, or reverse engineered without written permission.',
              thirdPartyTitle: 'Third-Party & Open-Source Software Licenses',
              thirdPartyIntro:
                'This application incorporates and integrates third-party services and libraries that are subject to the license terms of their respective providers:',
              firebaseDesc:
                'Authentication, Cloud Firestore / Realtime Database, and Data Storage services.',
              firebaseLicense:
                'Copyright © Google LLC. Licensed under the Google Cloud / Firebase Terms of Service and the Apache License 2.0 (for applicable SDKs).',
              fonnteDesc:
                'Automated notification and verification code (OTP) delivery services.',
              fonnteLicense:
                'Subject to the terms of service of the respective API provider.',
              qrisDesc: 'National digital payment standard services.',
              qrisLicense:
                'Subject to applicable payment system regulations and provider terms in Indonesia.',
              disclaimer:
                'This software is provided "as is," without warranty of any kind, express or implied. By continuing to use this application, you agree to the applicable license terms.',
            }
          : {
              pageTitle: 'Sumber Lisensi',
              pageAria: 'Halaman Sumber Lisensi',
              backAria: 'Kembali ke halaman login',
              switchAria: 'Ubah bahasa ke Bahasa Inggris',
              imgAlt: 'Ilustrasi Sumber Lisensi',
              heading: 'Informasi Lisensi Aplikasi',
              version: 'Versi 2.19.1.26',
              copyright:
                "Hak Cipta © 2026 Majlis Maulid Wat Ta'lim Hijratulfata. Seluruh hak cipta dilindungi.",
              intro:
                'Aplikasi ini dilisensikan, bukan dijual, kepada Anda untuk penggunaan internal anggota resmi dalam mengelola data, kegiatan organisasi, layanan arisan, serta transaksi pembayaran digital. Seluruh kode sumber, desain antarmuka, logo, dan aset di dalamnya merupakan milik eksklusif pengembang dan tidak boleh disalin, dimodifikasi, didistribusikan ulang, atau direkayasa balik tanpa izin tertulis.',
              thirdPartyTitle: 'Lisensi Perangkat Lunak Pihak Ketiga & Sumber Terbuka',
              thirdPartyIntro:
                'Aplikasi ini memanfaatkan dan mengintegrasikan layanan serta pustaka pihak ketiga yang tunduk pada ketentuan lisensi masing-masing penyedia:',
              firebaseDesc:
                'Layanan autentikasi, Cloud Firestore / Realtime Database, dan penyimpanan data.',
              firebaseLicense:
                'Hak Cipta © Google LLC. Dilisensikan berdasarkan Ketentuan Layanan Google Cloud / Firebase dan Apache License 2.0 (untuk SDK terkait).',
              fonnteDesc:
                'Layanan pengiriman notifikasi otomatis dan kode verifikasi (OTP).',
              fonnteLicense:
                'Tunduk pada ketentuan layanan penyedia API terkait.',
              qrisDesc: 'Layanan standar pembayaran digital nasional.',
              qrisLicense:
                'Tunduk pada regulasi sistem pembayaran dan ketentuan penyedia layanan yang berlaku di Indonesia.',
              disclaimer:
                'Perangkat lunak ini disediakan "sebagaimana adanya", tanpa jaminan dalam bentuk apa pun, baik tersurat maupun tersirat. Dengan terus menggunakan aplikasi ini, Anda menyetujui ketentuan lisensi yang berlaku.',
            };

        const renderLanguageToggle = (onBlueHeader: boolean) => (
          <button
            type="button"
            onClick={toggleLicenseLang}
            aria-label={licenseCopy.switchAria}
            title={isEn ? 'Switch to Bahasa Indonesia' : 'Switch to English'}
            className={`inline-flex items-center gap-1.5 rounded-full bg-white pl-[3px] pr-2.5 h-[30px] active:scale-95 transition-all cursor-pointer shrink-0 ${
              onBlueHeader
                ? 'shadow-sm hover:bg-slate-50'
                : 'border border-slate-200 shadow-2xs hover:bg-slate-50'
            }`}
          >
            {isEn ? (
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="w-[22px] h-[22px] rounded-full shrink-0 border border-slate-200/90"
              >
                <clipPath id="sisma-flag-uk-clip">
                  <circle cx="12" cy="12" r="12" />
                </clipPath>
                <g clipPath="url(#sisma-flag-uk-clip)">
                  <rect width="24" height="24" fill="#012169" />
                  <path d="M0 0L24 24M24 0L0 24" stroke="#FFFFFF" strokeWidth="4.6" />
                  <path d="M0 0L24 24M24 0L0 24" stroke="#C8102E" strokeWidth="2.2" />
                  <path d="M12 0V24M0 12H24" stroke="#FFFFFF" strokeWidth="6.4" />
                  <path d="M12 0V24M0 12H24" stroke="#C8102E" strokeWidth="3.6" />
                </g>
              </svg>
            ) : (
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="w-[22px] h-[22px] rounded-full shrink-0 border border-slate-200/90"
              >
                <clipPath id="sisma-flag-id-clip">
                  <circle cx="12" cy="12" r="12" />
                </clipPath>
                <g clipPath="url(#sisma-flag-id-clip)">
                  <rect width="24" height="12" fill="#E11D2E" />
                  <rect y="12" width="24" height="12" fill="#FFFFFF" />
                </g>
              </svg>
            )}
            <span className="text-[12px] font-bold tracking-tight text-slate-900 leading-none">
              {isEn ? 'EN' : 'ID'}
            </span>
          </button>
        );

        return licenseOpen && !isLaptop ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={licenseCopy.pageAria}
            className={`fixed inset-0 z-50 bg-white flex flex-col overflow-hidden ${
              closingLicense
                ? 'animate-sisma-slide-out-right pointer-events-none'
                : 'animate-sisma-slide-in'
            }`}
          >
            {/* Top Cobalt Blue App Bar */}
            <header className="bg-[#1277c9] text-white pt-[var(--safe-top)] shrink-0 shadow-xs">
              <div className="h-[52px] px-2 pr-3 grid grid-cols-[44px_1fr_auto] items-center max-w-md mx-auto">
                <button
                  type="button"
                  onClick={closeLicenseAnimated}
                  aria-label={licenseCopy.backAria}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-white/10 active:bg-white/20 transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <h1 className="text-[16px] font-bold tracking-tight text-center pl-4">
                  {licenseCopy.pageTitle}
                </h1>
                <div className="flex items-center justify-end">
                  {renderLanguageToggle(true)}
                </div>
              </div>
            </header>

            {/* Body Content */}
            <div className="flex-1 overflow-y-auto px-6 pt-6 pb-[calc(var(--safe-bottom)+1.5rem)] max-w-md w-full mx-auto space-y-5 text-slate-700">
              <div className="flex flex-col items-center text-center">
                <img
                  src={sumberLisensiIllustration}
                  alt={licenseCopy.imgAlt}
                  draggable={false}
                  className="w-52 h-52 object-contain select-none"
                />
                <h2 className="mt-2 text-[19px] font-bold text-[#2f3b4c]">
                  {licenseCopy.heading}
                </h2>
                <p className="mt-1 text-[15px] font-bold text-[#1277c9]">SISma Mobile</p>
                <p className="text-[12px] font-medium text-slate-500 font-mono">
                  {licenseCopy.version}
                </p>
                <p className="mt-2 text-[12px] font-medium text-slate-500 leading-relaxed max-w-[300px]">
                  {licenseCopy.copyright}
                </p>
              </div>

              <p className="text-[13px] leading-relaxed text-slate-600">{licenseCopy.intro}</p>

              <div className="border-t border-slate-200 pt-4 space-y-3">
                <h3 className="text-[14px] font-bold text-[#2f3b4c]">
                  {licenseCopy.thirdPartyTitle}
                </h3>
                <p className="text-[12.5px] leading-relaxed text-slate-600">
                  {licenseCopy.thirdPartyIntro}
                </p>

                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/90 bg-slate-50/50">
                  <div className="p-3.5 space-y-1">
                    <h4 className="text-[13px] font-bold text-[#2f3b4c]">
                      Firebase (Google LLC)
                    </h4>
                    <p className="text-[12px] text-slate-600 leading-relaxed">
                      {licenseCopy.firebaseDesc}
                    </p>
                    <p className="text-[11.5px] text-slate-500 leading-relaxed">
                      {licenseCopy.firebaseLicense}
                    </p>
                  </div>

                  <div className="p-3.5 space-y-1">
                    <h4 className="text-[13px] font-bold text-[#2f3b4c]">Fonnte WhatsApp API</h4>
                    <p className="text-[12px] text-slate-600 leading-relaxed">
                      {licenseCopy.fonnteDesc}
                    </p>
                    <p className="text-[11.5px] text-slate-500 leading-relaxed">
                      {licenseCopy.fonnteLicense}
                    </p>
                  </div>

                  <div className="p-3.5 space-y-1">
                    <h4 className="text-[13px] font-bold text-[#2f3b4c]">
                      QRIS Payment Interface
                    </h4>
                    <p className="text-[12px] text-slate-600 leading-relaxed">
                      {licenseCopy.qrisDesc}
                    </p>
                    <p className="text-[11.5px] text-slate-500 leading-relaxed">
                      {licenseCopy.qrisLicense}
                    </p>
                  </div>
                </div>
              </div>

              <div className="border-t border-slate-200 pt-4">
                <p className="text-[12px] leading-relaxed text-slate-500 italic">
                  {licenseCopy.disclaimer}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <Modal
            isOpen={licenseOpen}
            onClose={() => setLicenseOpen(false)}
            title={licenseCopy.pageTitle}
            maxWidthClass="max-w-lg"
          >
            <div className="space-y-4 text-slate-700 max-h-[72vh] overflow-y-auto pr-1">
              <div className="flex justify-end">{renderLanguageToggle(false)}</div>

              <div className="flex flex-col items-center text-center -mt-2">
                <img
                  src={sumberLisensiIllustration}
                  alt={licenseCopy.imgAlt}
                  draggable={false}
                  className="w-36 h-36 object-contain select-none"
                />
                <h3 className="mt-1 text-base font-bold text-[#2f3b4c]">
                  {licenseCopy.heading}
                </h3>
                <p className="mt-0.5 text-sm font-bold text-[#1277c9]">SISma Mobile</p>
                <p className="text-xs font-medium text-slate-500 font-mono">
                  {licenseCopy.version}
                </p>
                <p className="mt-1.5 text-xs font-medium text-slate-500 leading-relaxed max-w-[300px]">
                  {licenseCopy.copyright}
                </p>
              </div>

              <p className="text-[12.5px] leading-relaxed text-slate-600">{licenseCopy.intro}</p>

              <div className="border-t border-slate-200 pt-3.5 space-y-2.5">
                <h4 className="text-[13.5px] font-bold text-[#2f3b4c]">
                  {licenseCopy.thirdPartyTitle}
                </h4>
                <p className="text-xs leading-relaxed text-slate-600">
                  {licenseCopy.thirdPartyIntro}
                </p>

                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/90 bg-slate-50/50">
                  <div className="p-3 space-y-1">
                    <h5 className="text-[12.5px] font-bold text-[#2f3b4c]">
                      Firebase (Google LLC)
                    </h5>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {licenseCopy.firebaseDesc}
                    </p>
                    <p className="text-[11.5px] text-slate-500 leading-relaxed">
                      {licenseCopy.firebaseLicense}
                    </p>
                  </div>

                  <div className="p-3 space-y-1">
                    <h5 className="text-[12.5px] font-bold text-[#2f3b4c]">Fonnte WhatsApp API</h5>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {licenseCopy.fonnteDesc}
                    </p>
                    <p className="text-[11.5px] text-slate-500 leading-relaxed">
                      {licenseCopy.fonnteLicense}
                    </p>
                  </div>

                  <div className="p-3 space-y-1">
                    <h5 className="text-[12.5px] font-bold text-[#2f3b4c]">
                      QRIS Payment Interface
                    </h5>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {licenseCopy.qrisDesc}
                    </p>
                    <p className="text-[11.5px] text-slate-500 leading-relaxed">
                      {licenseCopy.qrisLicense}
                    </p>
                  </div>
                </div>
              </div>

              <div className="border-t border-slate-200 pt-3.5">
                <p className="text-[11.5px] leading-relaxed text-slate-500 italic">
                  {licenseCopy.disclaimer}
                </p>
              </div>
            </div>
          </Modal>
        );
      })()}

      {/* ================= REGISTER NEW MEMBER MODAL ================= */}
      <Modal
        isOpen={registerModalOpen}
        onClose={() => setRegisterModalOpen(false)}
        title="Daftar / Perbarui Password Anggota"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={(e) => void handleRegisterSubmit(e)} className="space-y-3.5">
          {matchedMemberByName && (
            <div className="p-2.5 text-xs text-[#0b528c] bg-blue-50 border border-blue-200 rounded-sm leading-relaxed">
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
              className="w-full px-3 py-2 text-sm uppercase placeholder:normal-case border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Email Aktif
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
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
              autoComplete="email"
              required
            />
            {regEmailDbStatus === 'saving' ? (
              <p className="mt-1 text-[11px] text-[#0e62a8] font-medium leading-snug">
                Merekam email aktif ke database SISMA...
              </p>
            ) : regEmailDbStatus === 'saved' &&
              regEmailDbValue === regEmail.trim().toLowerCase() ? (
              <p className="mt-1 text-[11px] text-emerald-700 font-medium leading-snug">
                Email aktif langsung terekam di database SISMA.
              </p>
            ) : (
              <p className="mt-1 text-[11px] text-slate-500 leading-snug">
                Email aktif digunakan untuk verifikasi akun dan pengajuan lupa password.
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
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9] tabular-nums"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Kata Sandi
              </label>
              <div className="flex items-center border border-slate-300 rounded-sm pr-2 focus-within:border-[#1277c9]">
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
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                required
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => openForgotModalWith(regName)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#0e62a8] hover:underline whitespace-nowrap cursor-pointer"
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
                className="px-5 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0b528c] disabled:opacity-60 rounded-sm whitespace-nowrap cursor-pointer"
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

      <NetworkIssueSheet
        open={networkIssueOpen}
        isLaptop={isLaptop}
        hint={
          !isOnline || isSlowNetworkDetected()
            ? 'Anda tetap bisa melihat halaman login. Pastikan internet aktif saat masuk.'
            : undefined
        }
        onClose={() => {
          dismissedOfflineRef.current = !isOnline;
          dismissedSlowRef.current = isSlowNetworkDetected();
          setNetworkIssueOpen(false);
        }}
      />

      <ComingSoonSheet
        open={qosidahComingSoonOpen}
        onClose={() => setQosidahComingSoonOpen(false)}
      />

      {showLoginLoader && (
        <div className="sisma-screen" role="status" aria-live="polite" aria-label="Loading">
          <div className="c-multi-wrap">
            <div className="c-arc c-arc-1" />
            <div className="c-arc c-arc-2" />
            <div className="c-arc c-arc-3" />
            <svg className="c-seq-svg" viewBox="0 0 24 24" aria-hidden="true">
              <g className="c-seq-lock-group">
                <path className="c-seq-shackle" d="M8 11V8a4 4 0 0 1 8 0v3" />
                <rect className="c-seq-body" x="5.5" y="11" width="13" height="9" rx="2.2" />
                <circle className="c-seq-keyhole" cx="12" cy="15.5" r="1.2" />
              </g>
              <g className="c-seq-key">
                <circle cx="17.5" cy="18" r="2.1" />
                <path d="M15.8 16.6L12 15.2m1.8.6l-.8 1.4" />
              </g>
              <path className="c-seq-check" d="M5 12.5l4.2 4.2L19 7" />
            </svg>
          </div>
          <p className="sisma-caption">Loading</p>
        </div>
      )}
    </div>
  );
};
