import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  PlayCircle,
  User,
  Wrench,
  X,
} from 'lucide-react';
import { ActivityStatus, AssetCondition, MemberStatus } from '../types/sisma';

export function formatIndonesianDate(isoDate: string): string {
  if (!isoDate) return '-';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function toLocalIsoDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatRupiah(amount: number): string {
  if (!amount) return 'Rp 0';
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function isManagerRole(role: string): boolean {
  const r = role.trim().toLowerCase();
  if (!r) return false;
  return (
    r.includes('admin') ||
    r.includes('pengurus') ||
    r.includes('kepala') ||
    r.includes('ketua') ||
    r.includes('wakil') ||
    r.includes('sekretaris') ||
    r.includes('bendahara') ||
    r.includes('koordinator') ||
    r.includes('pembina') ||
    r.includes('penasehat')
  );
}

const ARISAN_MONTH_NAMES = [
  'januari',
  'februari',
  'maret',
  'april',
  'mei',
  'juni',
  'juli',
  'agustus',
  'september',
  'oktober',
  'november',
  'desember',
];

const ARISAN_MONTH_DISPLAY_NAMES = [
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

export function normalizeArisanPeriodLabel(raw?: string | null): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return ARISAN_DEFAULT_PERIOD_LABEL;

  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:/.test(trimmed)) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      const shifted = new Date(parsed.getTime() + 12 * 60 * 60 * 1000);
      return `${ARISAN_MONTH_DISPLAY_NAMES[shifted.getUTCMonth()]} ${shifted.getUTCFullYear()}`;
    }
  }

  const ymMatch = trimmed.match(/^(\d{4})-(\d{2})(?:-\d{2})?$/);
  if (ymMatch) {
    const year = parseInt(ymMatch[1], 10);
    const monthNum = parseInt(ymMatch[2], 10);
    if (monthNum >= 1 && monthNum <= 12) {
      return `${ARISAN_MONTH_DISPLAY_NAMES[monthNum - 1]} ${year}`;
    }
  }

  return trimmed;
}

export function getActiveArisanMonthKey(periodLabel: string): string {
  const lower = normalizeArisanPeriodLabel(periodLabel).toLowerCase();
  const now = new Date();
  let monthIdx = ARISAN_MONTH_NAMES.findIndex((m) =>
    new RegExp(`\\b${m}\\b`, 'i').test(lower)
  );
  if (monthIdx < 0) monthIdx = now.getMonth();
  const yearMatch = lower.match(/\b(20\d{2})\b/);
  const year = yearMatch ? parseInt(yearMatch[1], 10) : now.getFullYear();
  return `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
}

export function getCurrentLocalMonthKey(referenceDate: Date = new Date()): string {
  return `${referenceDate.getFullYear()}-${String(referenceDate.getMonth() + 1).padStart(2, '0')}`;
}

export function isArisanPeriodInFuture(
  periodLabel: string,
  referenceDate: Date = new Date()
): boolean {
  const normalized = normalizeArisanPeriodLabel(periodLabel);
  const lower = normalized.toLowerCase();
  const hasMonth = ARISAN_MONTH_NAMES.some((m) => new RegExp(`\\b${m}\\b`, 'i').test(lower));
  const hasYear = /\b20\d{2}\b/.test(lower);
  if (!hasMonth && !hasYear) return false;
  return getActiveArisanMonthKey(normalized) > getCurrentLocalMonthKey(referenceDate);
}

export function getArisanMonthFilledCount(
  participant: { paid?: boolean; monthlyChecks?: Record<string, (string | null)[]> },
  monthKey: string
): number {
  const checks = participant.monthlyChecks?.[monthKey];
  if (Array.isArray(checks)) {
    return checks.filter(Boolean).length;
  }
  return !participant.monthlyChecks && participant.paid ? 2 : 0;
}

export const ARISAN_START_MONTH_KEY = '2027-01';
export const ARISAN_DEFAULT_PERIOD_LABEL = 'Januari 2027';

export function getArisanParticipantTotalFilledCount(
  participant: {
    paid?: boolean;
    monthlyChecks?: Record<string, (string | null)[]>;
  },
  minMonthKey: string = ARISAN_START_MONTH_KEY
): number {
  if (participant.monthlyChecks && typeof participant.monthlyChecks === 'object') {
    let total = 0;
    for (const [monthKey, checks] of Object.entries(participant.monthlyChecks)) {
      if (minMonthKey && monthKey < minMonthKey) continue;
      if (Array.isArray(checks)) {
        total += checks.filter(Boolean).length;
      }
    }
    return total;
  }
  return participant.paid ? 2 : 0;
}

export function isArisanEditorRole(role: string): boolean {
  const r = role.trim().toLowerCase();
  if (!r) return false;
  return (
    r.includes('bendahara') ||
    r.includes('sekretaris') ||
    /(?:^|[\s_-])admin(?:istrator)?(?:$|[\s_0-9-])/.test(r)
  );
}

export function isSekretarisEditorRole(role: string): boolean {
  const r = role.trim().toLowerCase();
  if (!r) return false;
  return (
    r.includes('sekretaris') ||
    /(?:^|[\s_-])admin(?:istrator)?(?:$|[\s_0-9-])/.test(r)
  );
}

export function isBendaharaUtamaEditorRole(role: string): boolean {
  const r = role.trim().toLowerCase();
  if (!r) return false;
  return (
    /(?:^|[\s_-])admin(?:istrator)?(?:$|[\s_0-9-])/.test(r) ||
    (r.includes('bendahara') && !r.includes('kegiatan'))
  );
}

export function isBendaharaKegiatanEditorRole(role: string): boolean {
  const r = role.trim().toLowerCase();
  if (!r) return false;
  return (
    /(?:^|[\s_-])admin(?:istrator)?(?:$|[\s_0-9-])/.test(r) ||
    (r.includes('bendahara') && !r.includes('utama'))
  );
}

export function isBroadcastRole(role: string): boolean {
  const r = role.trim().toLowerCase();
  if (!r || r.includes('anggota')) return false;
  return (
    r.includes('admin') ||
    r.includes('pengurus') ||
    r.includes('kepala') ||
    r.includes('ketua') ||
    r.includes('wakil') ||
    r.includes('sekretaris') ||
    r.includes('bendahara')
  );
}

export function useIsLaptopLayout(): boolean {
  const checkIsLaptop = () => {
    if (typeof window === 'undefined') return true;
    const width = window.innerWidth;
    if (width >= 1280) return true;
    if (width >= 1024) {
      const isCoarseOnly =
        window.matchMedia('(pointer: coarse)').matches &&
        !window.matchMedia('(any-pointer: fine)').matches;
      return !isCoarseOnly;
    }
    return false;
  };

  const [isLaptop, setIsLaptop] = useState<boolean>(checkIsLaptop);

  useEffect(() => {
    const update = () => setIsLaptop(checkIsLaptop());
    update();
    window.addEventListener('resize', update);
    const coarseMq = window.matchMedia('(pointer: coarse)');
    coarseMq.addEventListener?.('change', update);
    return () => {
      window.removeEventListener('resize', update);
      coarseMq.removeEventListener?.('change', update);
    };
  }, []);

  return isLaptop;
}

const AVATAR_STORAGE_KEY = 'sisma_user_avatars_v1';
const ADMIN_ORG_META_KEY = 'sisma_admin_org_meta_v1';
const SESSION_KIND_KEY = 'sisma_session_kind_v1';

export interface SavedAdminProfileMeta {
  organizationName: string;
  period: string;
  adminName?: string;
  adminRole?: string;
  adminEmail?: string;
  adminAvatarUrl?: string;
  letterLogoDataUrl?: string;
  kopSurat?: {
    line1: string;
    line2: string;
    line3: string;
    line4: string;
    line5: string;
  };
}

export function isDefaultBundledAvatarUrl(url?: string | null): boolean {
  if (!url) return false;
  return (
    url.startsWith('/src/assets/images/avatar_admin_sisma_') ||
    url.startsWith('/assets/avatar_admin_sisma_')
  );
}

export function getAllSavedUserAvatars(): Record<string, string> {
  try {
    const raw = localStorage.getItem(AVATAR_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, string> = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      const normKey = key.trim().toLowerCase();
      if (normKey && typeof val === 'string') {
        result[normKey] = val;
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function getSavedUserAvatar(email: string): string | null {
  const key = email.trim().toLowerCase();
  if (!key) return null;
  try {
    const raw = localStorage.getItem(AVATAR_STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, string>;
    return typeof map[key] === 'string' ? map[key] : null;
  } catch {
    return null;
  }
}

export function saveUserAvatar(email: string, dataUrl: string): boolean {
  const key = email.trim().toLowerCase();
  if (!key) return false;
  try {
    const map = getAllSavedUserAvatars();
    map[key] = dataUrl;
    localStorage.setItem(AVATAR_STORAGE_KEY, JSON.stringify(map));
    return true;
  } catch {
    return false;
  }
}

export function removeSavedUserAvatar(email: string): void {
  const key = email.trim().toLowerCase();
  if (!key) return;
  try {
    const map = getAllSavedUserAvatars();
    map[key] = '';
    localStorage.setItem(AVATAR_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function mergeSavedUserAvatars(
  remote: Record<string, string>,
  normalizeFn?: (url: string) => string
): boolean {
  if (!remote || typeof remote !== 'object') return false;
  try {
    const current = getAllSavedUserAvatars();
    let changed = false;
    for (const [rawKey, rawVal] of Object.entries(remote)) {
      const key = rawKey.trim().toLowerCase();
      if (!key || typeof rawVal !== 'string') continue;
      const normalizedVal = normalizeFn ? normalizeFn(rawVal) : rawVal;
      if (current[key] !== normalizedVal) {
        current[key] = normalizedVal;
        changed = true;
      }
    }
    if (changed) {
      localStorage.setItem(AVATAR_STORAGE_KEY, JSON.stringify(current));
    }
    return changed;
  } catch {
    return false;
  }
}

export function getSavedAdminOrgMeta(): SavedAdminProfileMeta | null {
  try {
    const raw = localStorage.getItem(ADMIN_ORG_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedAdminProfileMeta> | null;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.organizationName !== 'string' ||
      typeof parsed.period !== 'string'
    ) {
      return null;
    }
    return {
      organizationName: parsed.organizationName,
      period: parsed.period,
      ...(typeof parsed.adminName === 'string' ? { adminName: parsed.adminName } : {}),
      ...(typeof parsed.adminRole === 'string' ? { adminRole: parsed.adminRole } : {}),
      ...(typeof parsed.adminEmail === 'string' ? { adminEmail: parsed.adminEmail } : {}),
      ...(typeof parsed.adminAvatarUrl === 'string'
        ? { adminAvatarUrl: parsed.adminAvatarUrl }
        : {}),
      ...(typeof parsed.letterLogoDataUrl === 'string'
        ? { letterLogoDataUrl: parsed.letterLogoDataUrl }
        : {}),
      ...(parsed.kopSurat && typeof parsed.kopSurat === 'object'
        ? {
            kopSurat: {
              line1: typeof parsed.kopSurat.line1 === 'string' ? parsed.kopSurat.line1 : '',
              line2: typeof parsed.kopSurat.line2 === 'string' ? parsed.kopSurat.line2 : '',
              line3: typeof parsed.kopSurat.line3 === 'string' ? parsed.kopSurat.line3 : '',
              line4: typeof parsed.kopSurat.line4 === 'string' ? parsed.kopSurat.line4 : '',
              line5: typeof parsed.kopSurat.line5 === 'string' ? parsed.kopSurat.line5 : '',
            },
          }
        : {}),
    };
  } catch {
    return null;
  }
}

export function saveAdminOrgMeta(meta: SavedAdminProfileMeta): void {
  try {
    localStorage.setItem(ADMIN_ORG_META_KEY, JSON.stringify(meta));
  } catch {
    // ignore storage errors
  }
}

export function getSavedSessionKind(): 'admin' | 'member' | null {
  try {
    const val = localStorage.getItem(SESSION_KIND_KEY);
    return val === 'admin' || val === 'member' ? val : null;
  } catch {
    return null;
  }
}

export function saveSessionKind(kind: 'admin' | 'member' | null): void {
  try {
    if (kind === null) {
      localStorage.removeItem(SESSION_KIND_KEY);
    } else {
      localStorage.setItem(SESSION_KIND_KEY, kind);
    }
  } catch {
    // ignore storage errors
  }
}

interface UserAvatarProps {
  src: string;
  name: string;
  sizeClass?: string;
  shape?: 'circle' | 'portrait3x4';
}

export const UserAvatar: React.FC<UserAvatarProps> = ({
  src,
  name,
  sizeClass = 'w-10 h-10',
  shape = 'circle',
}) => {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [src]);

  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');

  const shapeClass =
    shape === 'portrait3x4' ? 'aspect-[3/4] rounded-sm' : 'rounded-full';

  if (hasError || !src) {
    return (
      <div
        className={`${sizeClass} ${shapeClass} bg-[#1277c9] text-white flex items-center justify-center font-semibold text-xs shrink-0 select-none border border-white/25`}
        aria-label={name}
      >
        {initials || <User className="w-4 h-4" />}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={`Foto profil ${name}`}
      referrerPolicy="no-referrer"
      onError={() => setHasError(true)}
      className={`${sizeClass} ${shapeClass} object-cover object-top shrink-0 border border-white/25 bg-[#1277c9]`}
    />
  );
};

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidthClass?: string;
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  children,
  maxWidthClass = 'max-w-lg',
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 modal-safe-pad"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
    >
      <div
        className={`w-full ${maxWidthClass} bg-white rounded-sm border border-slate-200 shadow-lg overflow-hidden`}
      >
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#1277c9] text-white">
          <h2 id="modal-title" className="text-base font-semibold tracking-tight">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-white/15 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            aria-label="Tutup jendela"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 max-h-[78dvh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
};

interface ConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel?: string;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Hapus Data',
}) => {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title} maxWidthClass="max-w-md">
      <div className="space-y-4">
        <div className="flex items-start gap-3 text-slate-700">
          <AlertTriangle className="w-5 h-5 text-[#dd4b39] shrink-0 mt-0.5" />
          <p className="text-sm leading-relaxed">{message}</p>
        </div>
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors whitespace-nowrap shrink-0"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm();
              onClose();
            }}
            className="px-4 py-2 text-sm font-medium text-white bg-[#dd4b39] hover:bg-[#c63e2d] rounded-sm transition-colors whitespace-nowrap shrink-0"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
};

export const ActivityStatusText: React.FC<{ status: ActivityStatus }> = ({ status }) => {
  if (status === 'Selesai') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#008d4c]">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>Selesai</span>
      </span>
    );
  }
  if (status === 'Berlangsung') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#d97706]">
        <PlayCircle className="w-3.5 h-3.5 shrink-0" />
        <span>Berlangsung</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1277c9]">
      <Clock className="w-3.5 h-3.5 shrink-0" />
      <span>Terjadwal</span>
    </span>
  );
};

export const MemberStatusText: React.FC<{ status: MemberStatus }> = ({ status }) => {
  if (status === 'Aktif') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#008d4c]">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>Aktif</span>
      </span>
    );
  }
  if (status === 'Cuti') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#d97706]">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>Cuti</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
      <User className="w-3.5 h-3.5 shrink-0" />
      <span>Alumni</span>
    </span>
  );
};

export const AssetConditionText: React.FC<{ condition: AssetCondition }> = ({ condition }) => {
  if (condition === 'Baik') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#008d4c]">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>Baik</span>
      </span>
    );
  }
  if (condition === 'Perlu Perawatan') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#dd4b39]">
        <Wrench className="w-3.5 h-3.5 shrink-0" />
        <span>Perlu Perawatan</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#d97706]">
      <Clock className="w-3.5 h-3.5 shrink-0" />
      <span>Dipinjam</span>
    </span>
  );
};

export const SISMA_LOGO_PATH = '/assets/aistudio/sisma-logo.png?v=4';
export const SISMA_LOGO_TRANSPARENT_PATH = '/assets/aistudio/sisma-logo-transparent.png?v=2';
const SISMA_LOGO_FALLBACK_PATH = '/pwa-192x192.png?v=3';

export const SismaLogo: React.FC<{ sizeClass?: string }> = ({
  sizeClass = 'w-10 h-10',
}) => {
  const [logoSrc, setLogoSrc] = useState(SISMA_LOGO_TRANSPARENT_PATH);
  const [hasError, setHasError] = useState(false);

  if (hasError) {
    return (
      <span className="font-display text-lg font-bold italic tracking-tight text-white whitespace-nowrap shrink-0">
        SISMA
      </span>
    );
  }

  return (
    <span
      className={`${sizeClass} inline-flex items-center justify-center shrink-0`}
    >
      <img
        src={logoSrc}
        alt="Logo SISMA"
        referrerPolicy="no-referrer"
        onError={() => {
          if (logoSrc === SISMA_LOGO_TRANSPARENT_PATH) {
            setLogoSrc(SISMA_LOGO_PATH);
          } else if (logoSrc !== SISMA_LOGO_FALLBACK_PATH) {
            setLogoSrc(SISMA_LOGO_FALLBACK_PATH);
          } else {
            setHasError(true);
          }
        }}
        className="w-full h-full object-contain drop-shadow-xs"
      />
    </span>
  );
};

