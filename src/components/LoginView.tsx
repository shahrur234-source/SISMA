import React, { useEffect, useMemo, useState } from 'react';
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
  User,
  UserPlus,
  X,
} from 'lucide-react';
import kontakKamiIllustration from '../assets/images/kontak_kami_illustration_1798087005575.jpg';
import { useBiometricAuth } from '../hooks/useBiometricAuth';
import { recordRegisteredAccountInFirestore } from '../utils/firestoreSync';
import {
  applyNativeStatusBarColor,
  getClientPlatformHint,
  saveClientVisitToken,
} from '../utils/nativePushHelper';
import {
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
  const [closingForgot, setClosingForgot] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [closingContact, setClosingContact] = useState(false);
  const [forgotIdentity, setForgotIdentity] = useState('');
  const [forgotEmail, setForgotEmail] = useState('');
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
  const [fastInfoOpen, setFastInfoOpen] = useState(false);
  const [fastPreview, setFastPreview] = useState<FastPreviewType>(null);

  // Samakan warna status bar HP dengan warna bagian atas gambar login (#1D5484),
  // dan #08549d saat membuka halaman penuh Lupa Password / Kontak Kami di HP.
  useEffect(() => {
    const targetColor =
      !isLaptop &&
      ((forgotPasswordOpen && !closingForgot) || (contactOpen && !closingContact))
        ? '#08549d'
        : '#1D5484';
    const syncColor = () => applyNativeStatusBarColor(targetColor);
    syncColor();
    const rafId = window.requestAnimationFrame(syncColor);
    window.addEventListener('resize', syncColor);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncColor);
    };
  }, [forgotPasswordOpen, closingForgot, contactOpen, closingContact, isLaptop]);

  const closeForgotAnimated = () => {
    if (isLaptop) {
      setForgotPasswordOpen(false);
      setForgotStatus(null);
      return;
    }
    if (closingForgot) return;
    setClosingForgot(true);
    window.setTimeout(() => {
      setForgotPasswordOpen(false);
      setClosingForgot(false);
      setForgotStatus(null);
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
      if (contactOpen) {
        closeContactAnimated();
        return true;
      }
      if (forgotPasswordOpen) {
        closeForgotAnimated();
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
    contactOpen,
    closingContact,
    forgotPasswordOpen,
    closingForgot,
    isLaptop,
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
    setMobileLoginModalOpen(false);
    const seeded = (seedIdentity ?? '').trim();
    setForgotIdentity(seeded.includes('@') ? seeded : seeded.toUpperCase());
    setForgotEmail('');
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

  const fastMenuItems = [
    {
      id: 'qosidah' as const,
      label: 'Qosidah',
      icon: Music,
      tint: 'bg-emerald-50 text-[#008d4c]',
    },
    {
      id: 'jadwal' as const,
      label: 'Jadwal',
      icon: CalendarCheck,
      tint: 'bg-blue-50 text-[#074c90]',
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
            className="text-[11px] font-semibold text-[#074c90] hover:underline cursor-pointer"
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
                className={`flex-1 min-w-0 px-2.5 ${compact ? 'py-1.5' : 'py-2'} text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#08549d]`}
              />
              <button
                type="button"
                disabled={googleUnlockLoading}
                onClick={() => void handleCheckGoogleEligibility()}
                className="px-3 py-1.5 rounded-md bg-[#08549d] hover:bg-[#06407a] disabled:opacity-60 text-white text-xs font-semibold shrink-0 cursor-pointer"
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
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#08549d] hover:bg-[#06407a] rounded cursor-pointer"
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

  // Shared portrait 2026 SISMA welcome image displayed full-bleed edge-to-edge
  // Masks the oversized baked-in logo/text (y: 0%..53%) with a seamless blue gradient
  // and overlays crisp, smaller SISMA branding + greeting text above the sparkles.
  const renderWelcomeIllustration = (variant: 'mobile' | 'desktop' = 'mobile') => (
    <div className="relative w-full select-none overflow-hidden bg-[#1D5484]">
      <div
        className={
          variant === 'desktop'
            ? 'relative w-full -mt-[40%] -mb-[10%]'
            : 'relative w-full -mt-[42%] -mb-[10%]'
        }
      >
        <img
          src="/assets/aistudio/Gemini_Generated_Image__14__cbed1834.jpeg"
          alt="Ilustrasi sambutan SISMA 2026"
          className="w-full h-auto block"
          draggable={false}
        />
        {/* Seamless gradient covering baked-in top logo (0..17%) and oversized text (25..49.5%) */}
        <div
          aria-hidden="true"
          className="absolute top-0 inset-x-0 h-[53.2%] pointer-events-none bg-[linear-gradient(to_bottom,#1D5484_0%,#1D5484_44%,#1E5788_60%,#1F5B8C_78%,#22618F_95%,rgba(35,100,148,0)_100%)]"
        />
      </div>

      {/* Crisp compact SISMA logo + smaller greeting text centered in the clear blue sky above the sparkles */}
      <div
        className={`absolute top-0 inset-x-0 z-10 flex flex-col items-center justify-center text-center px-6 pointer-events-none ${
          variant === 'desktop' ? 'h-[43%] pt-7' : 'h-[42%] pt-5'
        }`}
      >
        <div className="flex flex-col items-center gap-0.5">
          <img
            src="/assets/aistudio/sisma-logo-transparent.png"
            alt="Logo SISMA"
            draggable={false}
            className={
              variant === 'desktop'
                ? 'h-10 w-auto object-contain drop-shadow-xs select-none'
                : 'h-9 w-auto object-contain drop-shadow-xs select-none'
            }
          />
          <span className="text-[9px] font-medium tracking-wider text-white/85">
            Mobile Application
          </span>
        </div>

        <h1
          className={`mt-2 font-bold text-white leading-tight drop-shadow-xs ${
            variant === 'desktop' ? 'text-[15px]' : 'text-[14px]'
          }`}
        >
          Halo !
        </h1>
        <p
          className={`mt-0.5 font-bold text-[#fff6e8] leading-snug max-w-[245px] drop-shadow-xs ${
            variant === 'desktop' ? 'text-[16px]' : 'text-[15px]'
          }`}
        >
          Apa nih kenangan terindahmu di tahun 2026?
        </p>
        <p
          className={`mt-1 font-medium text-white/90 ${
            variant === 'desktop' ? 'text-[11.5px]' : 'text-[11px]'
          }`}
        >
          sebelum 2027 datang
        </p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#ecf0f5] text-[#222d32] touch-pan-y">
      {!isLaptop ? (
        /* ================= MOBILE & TABLET LOGIN VIEW ================= */
        <div className="min-h-screen flex flex-col bg-white">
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
        {/* Top Hero Image full-bleed edge-to-edge */}
        <div className="relative bg-[#1D5484] text-white pt-[var(--safe-top)] flex flex-col items-center overflow-hidden">
          <div className="relative w-full">
            {/* Label Versi Aplikasi di Pojok Kiri Atas */}
            <span className="absolute top-2.5 left-3.5 z-20 text-[10px] font-medium tracking-wide text-white/85 select-none pointer-events-none">
              Versi 2.0.1.26
            </span>

            {/* Tombol Kontak Kami di Pojok Kanan Atas */}
            <button
              type="button"
              onClick={() => setContactOpen(true)}
              aria-label="Kontak Kami"
              className="absolute top-2 right-0 z-20 flex items-center gap-1.5 rounded-l-full bg-[#063f76]/85 hover:bg-[#053564] pl-3 pr-3.5 py-1.5 text-white shadow-sm backdrop-blur-[2px] active:scale-[0.97] transition-all cursor-pointer"
            >
              <Headphones className="w-[18px] h-[18px] text-white/95 stroke-[1.9] shrink-0" />
              <span className="text-[10px] font-semibold leading-[1.08] text-left tracking-tight">
                Kontak
                <br />
                Kami
              </span>
            </button>

            {renderWelcomeIllustration('mobile')}
          </div>
        </div>

        {/* Bottom White Section: Fast Menu + Login Actions */}
        <div className="relative z-10 -mt-1.5 flex-1 bg-white px-6 pt-0.5 pb-[calc(var(--safe-bottom)+1rem)] w-full max-w-md mx-auto flex flex-col justify-start">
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
              <h2 className="text-sm font-semibold text-[#074c90]">Fast Menu</h2>
              <button
                type="button"
                onClick={() => setFastInfoOpen((prev) => !prev)}
                aria-label="Informasi Fast Menu"
                className="p-1 text-[#08549d] hover:text-[#06407a] rounded-full"
              >
                <Info className="w-4 h-4" />
              </button>
            </div>

            {fastInfoOpen && (
              <p className="mt-2 text-xs text-center text-slate-600 bg-blue-50 border border-blue-100 rounded-lg px-3 py-2">
                Akses cepat membaca lirik qosidah, melihat jadwal kegiatan majlis, profil majlis, dan informasi tentang aplikasi tanpa perlu masuk terlebih dahulu.
              </p>
            )}

            <div className="mt-2.5 grid grid-cols-4 gap-2">
              {fastMenuItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setFastPreview(item.id)}
                    className="flex flex-col items-center gap-1.5 py-1 rounded-xl hover:bg-slate-50 active:scale-95 transition-all"
                  >
                    <span
                      className={`w-11 h-11 rounded-2xl ${item.tint} flex items-center justify-center shadow-2xs border border-black/5`}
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
          <div className="mt-3 space-y-2">
            {showLoginActions ? (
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
                className="w-full h-11 rounded-xl bg-[#08549d] hover:bg-[#06407a] text-white text-sm font-semibold shadow-sm active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer"
              >
                Login
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={openRegisterModal}
                  className="w-full h-11 rounded-xl bg-[#08549d] hover:bg-[#06407a] text-white text-sm font-semibold shadow-sm flex items-center justify-center gap-2 active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer"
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
                    className="h-10 rounded-xl border border-[#08549d]/35 bg-white hover:bg-blue-50 text-[#074c90] text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer"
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
                <div className="flex items-center gap-2.5 pt-0.5">
                  <span className="h-px flex-1 bg-slate-200" />
                  <span className="text-[11px] font-medium text-slate-400">atau</span>
                  <span className="h-px flex-1 bg-slate-200" />
                </div>
                <button
                  type="button"
                  disabled={!hasRegistered || googleSubmitting}
                  onClick={() => void handleGoogleLoginClick()}
                  className={`w-full h-10 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-all whitespace-nowrap ${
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
          {/* Left Welcome Column full-bleed with uploaded SISMA 2026 illustration */}
          <div className="col-span-6 bg-[#1D5484] text-white flex flex-col justify-between relative overflow-hidden">
            {/* Label Versi Aplikasi di Pojok Kiri Atas Desktop */}
            <span className="absolute top-3.5 left-4 z-20 text-[10.5px] font-medium tracking-wide text-white/85 select-none pointer-events-none">
              Versi 2.0.1.26
            </span>

            {/* Tombol Kontak Kami di Pojok Kanan Atas Desktop */}
            <button
              type="button"
              onClick={() => setContactOpen(true)}
              aria-label="Kontak Kami"
              className="absolute top-3 right-0 z-20 flex items-center gap-1.5 rounded-l-full bg-[#063f76]/85 hover:bg-[#053564] pl-3.5 pr-4 py-1.5 text-white shadow-sm backdrop-blur-[2px] active:scale-[0.97] transition-all cursor-pointer"
            >
              <Headphones className="w-[18px] h-[18px] text-white/95 stroke-[1.9] shrink-0" />
              <span className="text-[10.5px] font-semibold leading-[1.08] text-left tracking-tight">
                Kontak
                <br />
                Kami
              </span>
            </button>

            <div className="w-full flex-1 flex flex-col bg-white">
              {renderWelcomeIllustration('desktop')}
            </div>

            <div className="px-8 py-4 bg-gradient-to-b from-[#145182] to-[#104775] border-t border-white/15">
              <p className="text-[11px] text-white/80 mb-2.5 text-center">
                {profile.organizationName}
              </p>
              <p className="text-xs font-semibold text-white/95 mb-2.5">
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
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#08549d] hover:bg-[#06407a] rounded-md cursor-pointer"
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
                  <div className="flex items-center border border-slate-300 rounded-lg px-3 focus-within:border-[#08549d]">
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
                  <div className="flex items-center border border-slate-300 rounded-lg px-3 focus-within:border-[#08549d]">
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
                      className="text-xs font-semibold text-[#074c90] hover:underline cursor-pointer"
                    >
                      Lupa Password?
                    </button>
                  </div>
                </div>

                <div className="pt-1 space-y-2">
                  <button
                    type="submit"
                    disabled={loginSubmitting}
                    className="w-full h-11 rounded-lg bg-[#08549d] hover:bg-[#06407a] disabled:opacity-60 text-white text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {loginSubmitting ? 'Memverifikasi...' : 'Login'}
                  </button>

                  {!hasRegistered && (
                    <button
                      type="button"
                      onClick={openRegisterModal}
                      className="w-full h-11 rounded-lg border border-[#08549d] bg-white hover:bg-blue-50 text-[#074c90] text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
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
                  className="justify-self-start text-[13px] font-medium text-[#2c6cb0] hover:text-[#08549d] active:opacity-75 transition-colors cursor-pointer py-1"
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
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#08549d] hover:bg-[#06407a] rounded-lg cursor-pointer"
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
                <div className="flex items-center gap-3 px-3.5 h-12 rounded-xl border border-slate-200 bg-white focus-within:border-[#08549d] focus-within:ring-2 focus-within:ring-[#08549d]/15 transition-all">
                  <User className="w-[18px] h-[18px] text-slate-400 fill-slate-400/20 shrink-0" />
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
                    className="w-full text-base text-slate-800 placeholder:text-slate-300 bg-transparent focus:outline-none"
                    required
                  />
                </div>

                {/* Password Field */}
                <div className="flex items-center gap-3 px-3.5 h-12 rounded-xl border border-slate-200 bg-white focus-within:border-[#08549d] focus-within:ring-2 focus-within:ring-[#08549d]/15 transition-all">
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
                    ? 'bg-[#08549d] hover:bg-[#06407a] text-white shadow-sm active:scale-[0.99] cursor-pointer'
                    : 'bg-[#f1f2f4] text-[#b4b7be] cursor-not-allowed'
                }`}
              >
                {loginSubmitting ? 'Memverifikasi...' : 'Login'}
              </button>

              {/* Lupa Password? */}
              <div className="mt-4 text-center">
                <button
                  type="button"
                  onClick={() => openForgotModalWith(mobileUsername)}
                  className="text-[13px] font-medium text-[#2c6cb0] hover:text-[#08549d] underline underline-offset-2 transition-colors cursor-pointer"
                >
                  Lupa Password?
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* ================= FAST MENU PREVIEW MODAL ================= */}
      <Modal
        isOpen={fastPreview !== null}
        onClose={() => setFastPreview(null)}
        maxWidthClass={
          fastPreview === 'qosidah'
            ? 'max-w-3xl'
            : fastPreview === 'profil_majlis'
            ? 'max-w-2xl'
            : 'max-w-lg'
        }
        title={
          fastPreview === 'qosidah'
            ? 'Fast Menu · Qosidah'
            : fastPreview === 'jadwal'
            ? 'Fast Menu · Jadwal Kegiatan Majlis'
            : fastPreview === 'profil_majlis'
            ? 'Fast Menu · Profil Majlis'
            : fastPreview === 'about'
            ? 'Fast Menu · Tentang Aplikasi'
            : 'Fast Menu · Informasi Majlis'
        }
      >
        {fastPreview === 'qosidah' && (
          <QosidahView
            canUpload={false}
            uploaderName=""
            sharedQosidahItems={qosidahItems}
          />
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

      {/* ================= FORGOT PASSWORD FULL SCREEN (MOBILE) & MODAL (DESKTOP) ================= */}
      {forgotPasswordOpen && !isLaptop ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Halaman Lupa Password"
          className={`fixed inset-0 z-50 bg-white flex flex-col overflow-hidden ${
            closingForgot ? 'animate-sisma-slide-out-right pointer-events-none' : 'animate-sisma-slide-in'
          }`}
        >
          {/* Top Cobalt Blue App Bar */}
          <header className="bg-[#08549d] text-white pt-[var(--safe-top)] shrink-0 shadow-xs">
            <div className="h-14 px-3 grid grid-cols-5 items-center">
              <button
                type="button"
                onClick={closeForgotAnimated}
                aria-label="Kembali ke halaman login"
                className="justify-self-start w-9 h-9 rounded-full flex items-center justify-center text-white hover:bg-white/15 active:scale-95 transition-all cursor-pointer"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h1 className="col-span-3 text-center text-[16px] font-bold tracking-tight whitespace-nowrap">
                Lupa Password
              </h1>
              <span aria-hidden="true" />
            </div>
          </header>

          {/* Main Content Form */}
          <form
            onSubmit={handleForgotPasswordSubmit}
            className="flex-1 flex flex-col justify-between overflow-y-auto px-5 pt-6 pb-[calc(var(--safe-bottom)+1.25rem)] max-w-md w-full mx-auto"
          >
            <div>
              <h2 className="text-[15px] font-bold text-[#08549d]">Data Akun</h2>
              <p className="mt-1 text-[12.5px] text-slate-600 leading-relaxed">
                Pastikan data akun yang kamu isikan dibawah ini telah terdaftar di SISMA
              </p>

              {/* Fields */}
              <div className="mt-6 space-y-5">
                {/* Username Row */}
                <label className="flex items-center gap-3.5 pb-2.5 border-b border-slate-200 focus-within:border-[#08549d] transition-colors cursor-text">
                  <User className="w-7 h-7 text-[#08549d] stroke-[1.6] shrink-0" />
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
                      className="mt-0.5 w-full text-base font-semibold uppercase text-slate-800 placeholder:normal-case placeholder:text-slate-400 placeholder:font-medium bg-transparent focus:outline-none"
                      required
                    />
                  </div>
                </label>

                {/* Email Row */}
                <label className="flex items-center gap-3.5 pb-2.5 border-b border-slate-200 focus-within:border-[#08549d] transition-colors cursor-text">
                  <Mail className="w-7 h-7 text-[#08549d] stroke-[1.6] shrink-0" />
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
                      className="mt-0.5 w-full text-base font-semibold text-slate-800 placeholder:text-slate-400 placeholder:font-medium bg-transparent focus:outline-none"
                      required
                    />
                  </div>
                </label>
              </div>

              {/* Informasi Box */}
              <div className="mt-6 p-3.5 rounded-lg border border-[#08549d]/45 bg-[#eef5fc]">
                <div className="flex items-center gap-1.5 text-[#08549d]">
                  <Info className="w-4 h-4 shrink-0" />
                  <span className="text-[12.5px] font-bold">Informasi</span>
                </div>
                <p className="mt-1.5 text-[11.5px] text-slate-700 leading-relaxed">
                  Fitur lupa password digunakan untuk membuat password kembali dan mengajukan reset password akun SISMA.
                </p>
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
                        : 'bg-blue-50 border-blue-200 text-[#06407a]'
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
            </div>

            {/* Bottom Pinned Action Button */}
            <button
              type="submit"
              disabled={!forgotIdentity.trim() || !forgotEmail.trim()}
              className={`mt-6 w-full h-12 rounded-xl text-[15px] font-semibold text-white transition-all shrink-0 ${
                forgotIdentity.trim() && forgotEmail.trim()
                  ? 'bg-[#08549d] hover:bg-[#06407a] shadow-sm active:scale-[0.99] cursor-pointer'
                  : 'bg-[#b8d4ee] cursor-not-allowed'
              }`}
            >
              Ajukan
            </button>
          </form>
        </div>
      ) : (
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
                    : 'bg-blue-50 border-blue-200 text-[#06407a]'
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
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#08549d]"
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
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#08549d]"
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
              className="px-4 py-2 text-xs font-semibold text-white bg-[#08549d] hover:bg-[#06407a] rounded-sm cursor-pointer"
            >
              Kirim ke Pengurus
            </button>
          </div>
        </form>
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
          <header className="bg-[#08549d] text-white pt-[var(--safe-top)] shrink-0 shadow-xs">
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
                <span className="w-10 h-10 rounded-xl bg-[#08549d]/10 flex items-center justify-center shrink-0">
                  <Mail className="w-5 h-5 text-[#08549d] stroke-[2]" />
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
                <span className="w-9 h-9 rounded-lg bg-[#08549d]/10 flex items-center justify-center shrink-0">
                  <Mail className="w-[18px] h-[18px] text-[#08549d] stroke-[2]" />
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

      {/* ================= REGISTER NEW MEMBER MODAL ================= */}
      <Modal
        isOpen={registerModalOpen}
        onClose={() => setRegisterModalOpen(false)}
        title="Daftar / Perbarui Password Anggota"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={(e) => void handleRegisterSubmit(e)} className="space-y-3.5">
          {matchedMemberByName && (
            <div className="p-2.5 text-xs text-[#06407a] bg-blue-50 border border-blue-200 rounded-sm leading-relaxed">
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
              className="w-full px-3 py-2 text-sm uppercase placeholder:normal-case border border-slate-300 rounded-sm focus:outline-none focus:border-[#08549d]"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Email Aktif <span className="text-[#074c90] font-normal">(untuk Masuk dengan Google)</span>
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
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#08549d]"
              autoComplete="email"
              required
            />
            {regEmailDbStatus === 'saving' ? (
              <p className="mt-1 text-[11px] text-[#074c90] font-medium leading-snug">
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
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#08549d] tabular-nums"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Kata Sandi
              </label>
              <div className="flex items-center border border-slate-300 rounded-sm pr-2 focus-within:border-[#08549d]">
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
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#08549d]"
                required
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => openForgotModalWith(regName)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#074c90] hover:underline whitespace-nowrap cursor-pointer"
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
                className="px-5 py-2 text-xs font-semibold text-white bg-[#08549d] hover:bg-[#06407a] disabled:opacity-60 rounded-sm whitespace-nowrap cursor-pointer"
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
