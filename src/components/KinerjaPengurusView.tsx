import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
} from 'lucide-react';
import { auth } from '../firebase';
import {
  AccessLogRecord,
  ActivityRecord,
  ArisanState,
  AuditLogRecord,
  BendaharaKegiatanRecord,
  BendaharaUtamaRecord,
  LpjkDocumentRecord,
  MemberRecord,
  NavSection,
  PaymentSubmission,
  SekretarisRecord,
  SkKepengurusanRecord,
} from '../types/sisma';
import { fetchAccessLogsFromFirestore } from '../utils/firestoreSync';
import { SismaMenuIcon, SismaMenuIconId } from './SismaMenuIcons';

export type EKinerjaRoleId = 'bendahara_utama' | 'bendahara_kegiatan' | 'sekretaris';

export interface EKinerjaScopeResult {
  canAccess: boolean;
  allowedRoleIds: EKinerjaRoleId[];
  matchedMember: MemberRecord | null;
  sourceLabel: string;
}

const ALL_EKINERJA_ROLES: EKinerjaRoleId[] = [
  'bendahara_utama',
  'bendahara_kegiatan',
  'sekretaris',
];

function matchRolesFromText(rawText: string): EKinerjaRoleId[] {
  const t = rawText.trim().toLowerCase();
  if (!t) return [];
  // Leadership oversight roles (Kepala Majlis / Ketua Umum / Ketua Majlis) see all 3
  if (
    t.includes('kepala majlis') ||
    t.includes('ketua umum') ||
    t.includes('ketua majlis') ||
    (/\bketua\b/.test(t) && !t.includes('divisi') && !t.includes('panitia') && !t.includes('seksi'))
  ) {
    return [...ALL_EKINERJA_ROLES];
  }

  const roles: EKinerjaRoleId[] = [];
  const hasBendaharaUtama = /bendahara\s*utama/.test(t);
  const hasBendaharaKegiatan = /bendahara\s*kegiatan/.test(t);
  const hasPlainBendahara =
    t.includes('bendahara') && !hasBendaharaUtama && !hasBendaharaKegiatan;

  if (hasBendaharaUtama || hasPlainBendahara) {
    roles.push('bendahara_utama');
  }
  if (hasBendaharaKegiatan || hasPlainBendahara) {
    roles.push('bendahara_kegiatan');
  }
  if (t.includes('sekretaris')) {
    roles.push('sekretaris');
  }
  return Array.from(new Set(roles));
}

export function resolveEKinerjaAllowedRoles(params: {
  isAdmin: boolean;
  previewRole?: string | null;
  profile: { email?: string; name?: string; role?: string };
  members: MemberRecord[];
}): EKinerjaScopeResult {
  const { isAdmin, previewRole, profile, members } = params;

  if (isAdmin) {
    return {
      canAccess: true,
      allowedRoleIds: [...ALL_EKINERJA_ROLES],
      matchedMember: null,
      sourceLabel: 'Administrator',
    };
  }

  // Handle Admin preview role switcher
  if (previewRole && previewRole !== 'administrator') {
    if (previewRole === 'kepala_majlis') {
      return {
        canAccess: true,
        allowedRoleIds: [...ALL_EKINERJA_ROLES],
        matchedMember: null,
        sourceLabel: 'Kepala Majlis',
      };
    }
    if (previewRole === 'bendahara_utama') {
      return {
        canAccess: true,
        allowedRoleIds: ['bendahara_utama'],
        matchedMember: null,
        sourceLabel: 'Bendahara Utama',
      };
    }
    if (previewRole === 'bendahara_kegiatan') {
      return {
        canAccess: true,
        allowedRoleIds: ['bendahara_kegiatan'],
        matchedMember: null,
        sourceLabel: 'Bendahara Kegiatan',
      };
    }
    if (previewRole === 'sekretaris') {
      return {
        canAccess: true,
        allowedRoleIds: ['sekretaris'],
        matchedMember: null,
        sourceLabel: 'Sekretaris',
      };
    }
    return {
      canAccess: false,
      allowedRoleIds: [],
      matchedMember: null,
      sourceLabel: '',
    };
  }

  // Match logged-in pengurus strictly against Data Anggota (members)
  const emailLower = (profile.email || '').trim().toLowerCase();
  const nameLower = (profile.name || '').trim().toLowerCase();
  const matchedMember =
    (emailLower
      ? members.find((m) => (m.email || '').trim().toLowerCase() === emailLower)
      : undefined) ||
    (nameLower
      ? members.find((m) => (m.name || '').trim().toLowerCase() === nameLower)
      : undefined) ||
    null;

  if (matchedMember && matchedMember.status !== 'Alumni') {
    const memberRoleText = `${matchedMember.position || ''} ${matchedMember.division || ''}`.trim();
    const rolesFromMember = matchRolesFromText(memberRoleText);
    if (rolesFromMember.length > 0) {
      const displayPos = (matchedMember.position || matchedMember.division || '').trim();
      return {
        canAccess: true,
        allowedRoleIds: rolesFromMember,
        matchedMember,
        sourceLabel: displayPos ? `Data Anggota: ${displayPos}` : 'Data Anggota',
      };
    }
    // Member exists in Data Anggota but has a non-evaluated role (e.g. Anggota / Divisi lain)
    if (memberRoleText) {
      return {
        canAccess: false,
        allowedRoleIds: [],
        matchedMember,
        sourceLabel: '',
      };
    }
  }

  // Fallback only if user is not found in Data Anggota yet
  const fallbackRoles = matchRolesFromText(profile.role || '');
  if (fallbackRoles.length > 0) {
    return {
      canAccess: true,
      allowedRoleIds: fallbackRoles,
      matchedMember,
      sourceLabel: (profile.role || '').trim() || 'Pengurus',
    };
  }

  return {
    canAccess: false,
    allowedRoleIds: [],
    matchedMember,
    sourceLabel: '',
  };
}

interface KinerjaPengurusViewProps {
  bendaharaUtamaRecords: BendaharaUtamaRecord[];
  bendaharaKegiatanRecords: BendaharaKegiatanRecord[];
  sekretarisDocs: SekretarisRecord[];
  beritaAcaraItems?: SkKepengurusanRecord[];
  activities: ActivityRecord[];
  members: MemberRecord[];
  arisan: ArisanState;
  paymentSubmissions: PaymentSubmission[];
  auditLogs: AuditLogRecord[];
  adminSessionToken: string | null;
  firebaseIsAdmin?: boolean;
  isAdmin?: boolean;
  allowedRoleIds?: EKinerjaRoleId[];
  roleSourceLabel?: string;
  onNavigate: (section: NavSection) => void;
}

type PeriodFilter = 'this_month' | '30d' | '90d' | 'all';

interface PerformanceTargets {
  txUtamaPerMonth: number;
  txKegiatanPerMonth: number;
  lpjkPerMonth: number;
  dokSekretarisPerMonth: number;
}

const TARGETS_STORAGE_KEY = 'sisma_kinerja_targets_v1';
const RESET_STORAGE_KEY = 'sisma_kinerja_reset_v1';
const DEFAULT_EKINERJA_RESET_AT = '2027-01-02T05:15:39.000Z';
const DEFAULT_EKINERJA_RESET_DATE = '2027-01-02';

interface ResetBaseline {
  resetAt: string;
  resetDateKey: string;
  excludedIds: string[];
}

function loadResetBaseline(): ResetBaseline | null {
  try {
    const raw = localStorage.getItem(RESET_STORAGE_KEY);
    if (raw === 'none') return null;
    if (!raw) {
      return {
        resetAt: DEFAULT_EKINERJA_RESET_AT,
        resetDateKey: DEFAULT_EKINERJA_RESET_DATE,
        excludedIds: [],
      };
    }
    const parsed = JSON.parse(raw) as Partial<ResetBaseline>;
    if (!parsed || typeof parsed.resetAt !== 'string' || !parsed.resetAt) {
      return {
        resetAt: DEFAULT_EKINERJA_RESET_AT,
        resetDateKey: DEFAULT_EKINERJA_RESET_DATE,
        excludedIds: [],
      };
    }
    return {
      resetAt: parsed.resetAt,
      resetDateKey:
        typeof parsed.resetDateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.resetDateKey)
          ? parsed.resetDateKey
          : DEFAULT_EKINERJA_RESET_DATE,
      excludedIds: Array.isArray(parsed.excludedIds)
        ? parsed.excludedIds.filter((id): id is string => typeof id === 'string')
        : [],
    };
  } catch {
    return {
      resetAt: DEFAULT_EKINERJA_RESET_AT,
      resetDateKey: DEFAULT_EKINERJA_RESET_DATE,
      excludedIds: [],
    };
  }
}

function isRecordAfterReset(
  recordId: string | undefined,
  rawDate: string | undefined | null,
  baseline: ResetBaseline | null,
  excludedSet: Set<string>,
  resetMs: number
): boolean {
  if (!baseline) return true;
  if (recordId && excludedSet.has(recordId)) return false;
  if (!rawDate) return false;
  const trimmed = String(rawDate).trim();
  if (!trimmed) return false;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return baseline.excludedIds.length > 0
      ? trimmed >= baseline.resetDateKey
      : trimmed > baseline.resetDateKey;
  }
  const dt = new Date(trimmed);
  if (Number.isNaN(dt.getTime())) return false;
  return dt.getTime() > resetMs;
}

const DEFAULT_TARGETS: PerformanceTargets = {
  txUtamaPerMonth: 4,
  txKegiatanPerMonth: 4,
  lpjkPerMonth: 1,
  dokSekretarisPerMonth: 4,
};

function loadTargets(): PerformanceTargets {
  try {
    const raw = localStorage.getItem(TARGETS_STORAGE_KEY);
    if (!raw) return DEFAULT_TARGETS;
    const parsed = JSON.parse(raw) as Partial<PerformanceTargets>;
    const clamp = (val: unknown, fallback: number) => {
      const n = Number(val);
      return Number.isFinite(n) && n >= 1 && n <= 100 ? Math.round(n) : fallback;
    };
    return {
      txUtamaPerMonth: clamp(parsed.txUtamaPerMonth, DEFAULT_TARGETS.txUtamaPerMonth),
      txKegiatanPerMonth: clamp(parsed.txKegiatanPerMonth, DEFAULT_TARGETS.txKegiatanPerMonth),
      lpjkPerMonth: clamp(parsed.lpjkPerMonth, DEFAULT_TARGETS.lpjkPerMonth),
      dokSekretarisPerMonth: clamp(parsed.dokSekretarisPerMonth, DEFAULT_TARGETS.dokSekretarisPerMonth),
    };
  } catch {
    return DEFAULT_TARGETS;
  }
}

interface IndicatorMetric {
  id: string;
  label: string;
  weight: number; // nominal weight (sums to 100)
  score: number | null; // 0..100, or null when not applicable (redistributed)
  detail: string;
  notApplicableNote?: string;
}

interface RolePerformanceResult {
  id: 'bendahara_utama' | 'bendahara_kegiatan' | 'sekretaris';
  label: string;
  subtitle: string;
  iconId: SismaMenuIconId;
  targetSection: NavSection;
  accentHex: string;
  barClass: string;
  softBgClass: string;
  textClass: string;
  holderNames: string[];
  score: number;
  totalAllTime: number;
  periodCount: number;
  completedText: string;
  activeDays: number;
  logCount: number;
  lastActiveIso: string | null;
  indicators: IndicatorMetric[];
  monthlyCounts: Array<{ key: string; label: string; count: number }>;
}

function getRatingMeta(score: number, hasAnyData: boolean): {
  label: string;
  badgeClass: string;
  strokeColor: string;
} {
  if (!hasAnyData && score === 0) {
    return {
      label: 'Belum Ada Data',
      badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
      strokeColor: '#94a3b8',
    };
  }
  if (score >= 80) {
    return {
      label: 'Sangat Aktif',
      badgeClass: 'bg-emerald-50 text-[#007a42] border-emerald-200',
      strokeColor: '#10b981',
    };
  }
  if (score >= 60) {
    return {
      label: 'Aktif',
      badgeClass: 'bg-sky-50 text-[#0e62a8] border-sky-200',
      strokeColor: '#1277c9',
    };
  }
  if (score >= 40) {
    return {
      label: 'Cukup Aktif',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
      strokeColor: '#f59e0b',
    };
  }
  return {
    label: 'Perlu Evaluasi',
    badgeClass: 'bg-rose-50 text-[#c93b2b] border-rose-200',
    strokeColor: '#ef4444',
  };
}

function parseDateValue(raw?: string | null): Date | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  const dt = new Date(trimmed);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function toMonthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatDateId(raw?: string | null): string {
  const d = parseDateValue(raw);
  if (!d) return 'Belum ada aktivitas';
  const diffDays = Math.floor((Date.now() - d.getTime()) / (1000 * 60 * 60 * 24));
  const formatted = d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  if (diffDays <= 0) return `Hari ini (${formatted})`;
  if (diffDays === 1) return `Kemarin (${formatted})`;
  if (diffDays < 30) return `${diffDays} hari lalu (${formatted})`;
  return formatted;
}

function isInPeriod(rawDate: string | undefined | null, period: PeriodFilter, now: Date): boolean {
  if (period === 'all') return true;
  const d = parseDateValue(rawDate);
  if (!d) return false;
  if (period === 'this_month') {
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  }
  const days = period === '30d' ? 30 : 90;
  const cutoff = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  cutoff.setHours(0, 0, 0, 0);
  return d.getTime() >= cutoff.getTime();
}

function computeWeightedScore(indicators: IndicatorMetric[]): number {
  const active = indicators.filter((ind) => ind.score !== null);
  const weightSum = active.reduce((sum, ind) => sum + ind.weight, 0);
  if (weightSum <= 0) return 0;
  const weighted = active.reduce((sum, ind) => sum + (ind.score as number) * ind.weight, 0);
  return Math.max(0, Math.min(100, Math.round(weighted / weightSum)));
}

function findLatestIso(values: Array<string | undefined | null>): string | null {
  let latestMs = -Infinity;
  let latestStr: string | null = null;
  for (const val of values) {
    const d = parseDateValue(val);
    if (!d) continue;
    if (d.getTime() > latestMs) {
      latestMs = d.getTime();
      latestStr = val || null;
    }
  }
  return latestStr;
}

function buildLastSixMonths(now: Date): Array<{ key: string; label: string }> {
  const list: Array<{ key: string; label: string }> = [];
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    list.push({
      key: toMonthKey(d),
      label: d.toLocaleDateString('id-ID', { month: 'short' }),
    });
  }
  return list;
}

function findRoleHolders(
  members: MemberRecord[],
  matcher: (pos: string, div: string) => boolean,
  fallbackPics: Array<string | undefined>
): string[] {
  const matched = members
    .filter((m) => m.status !== 'Alumni')
    .filter((m) => matcher((m.position || '').toLowerCase(), (m.division || '').toLowerCase()))
    .map((m) => m.name.trim())
    .filter(Boolean);
  if (matched.length > 0) {
    return Array.from(new Set(matched)).slice(0, 3);
  }
  const picSet = new Set<string>();
  for (const p of fallbackPics) {
    const clean = (p || '').trim();
    if (clean && clean !== '-' && !/administrator/i.test(clean)) {
      picSet.add(clean);
    }
    if (picSet.size >= 2) break;
  }
  return Array.from(picSet);
}

function escapeCsvCell(value: string): string {
  const raw = String(value ?? '');
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

const CircularScoreRing: React.FC<{
  score: number;
  strokeColor: string;
  size?: number;
}> = ({ score, strokeColor, size = 78 }) => {
  const strokeWidth = 7;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#e2e8f0"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          className="transition-all duration-500 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="text-[17px] font-extrabold text-[#1e293b] tabular-nums">
          {clamped}%
        </span>
      </div>
    </div>
  );
};

export const KinerjaPengurusView: React.FC<KinerjaPengurusViewProps> = ({
  bendaharaUtamaRecords,
  bendaharaKegiatanRecords,
  sekretarisDocs,
  beritaAcaraItems = [],
  activities,
  members,
  arisan,
  paymentSubmissions,
  auditLogs,
  adminSessionToken,
  firebaseIsAdmin = false,
  isAdmin = false,
  allowedRoleIds,
  roleSourceLabel,
  onNavigate,
}) => {
  const effectiveAllowedRoleIds = useMemo<EKinerjaRoleId[]>(() => {
    if (allowedRoleIds && allowedRoleIds.length > 0) return allowedRoleIds;
    return isAdmin ? ALL_EKINERJA_ROLES : [];
  }, [allowedRoleIds, isAdmin]);
  const canSeeLpjk = effectiveAllowedRoleIds.includes('bendahara_kegiatan');
  const isSingleRoleView = effectiveAllowedRoleIds.length === 1;

  const [period, setPeriod] = useState<PeriodFilter>('this_month');
  const [targets, setTargets] = useState<PerformanceTargets>(loadTargets);
  const [showTargetConfig, setShowTargetConfig] = useState(false);
  const [resetBaseline, setResetBaseline] = useState<ResetBaseline | null>(loadResetBaseline);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const [lpjkDocs, setLpjkDocs] = useState<LpjkDocumentRecord[]>([]);
  const [accessLogs, setAccessLogs] = useState<AccessLogRecord[]>([]);
  const [loadingExtra, setLoadingExtra] = useState(false);
  const [extraNotice, setExtraNotice] = useState<string | null>(null);

  const targetSaveTimerRef = useRef<number | null>(null);

  const persistEKinerjaConfig = useCallback(
    async (patch: { resetBaseline?: ResetBaseline | null; targets?: PerformanceTargets }) => {
      if (!isAdmin) return;
      try {
        let bearer = adminSessionToken || '';
        if (!bearer && auth.currentUser) {
          bearer = await auth.currentUser.getIdToken().catch(() => '');
        }
        const res = await fetch('/api/ekinerja/config', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
          },
          body: JSON.stringify(patch),
        });
        if (!res.ok) {
          setExtraNotice(
            'Pengaturan E-Kinerja tersimpan di perangkat ini, tetapi belum tersinkron ke server.'
          );
        }
      } catch {
        setExtraNotice(
          'Pengaturan E-Kinerja tersimpan di perangkat ini, tetapi gagal tersinkron ke server.'
        );
      }
    },
    [adminSessionToken, isAdmin]
  );

  useEffect(() => {
    return () => {
      if (targetSaveTimerRef.current !== null) {
        window.clearTimeout(targetSaveTimerRef.current);
      }
    };
  }, []);

  const handleResetToZero = () => {
    const nowDt = new Date();
    const excludedIds = Array.from(
      new Set([
        ...bendaharaUtamaRecords.map((r) => r.id),
        ...bendaharaKegiatanRecords.map((r) => r.id),
        ...sekretarisDocs.map((r) => r.id),
        ...beritaAcaraItems.map((b) => b.id),
        ...lpjkDocs.map((d) => d.id),
        ...paymentSubmissions.map((p) => p.id),
        ...(arisan.expenses || []).map((e) => e.id),
        ...auditLogs.map((l) => l.id),
        ...accessLogs.map((l) => l.id),
      ].filter(Boolean))
    );
    const nextBaseline: ResetBaseline = {
      resetAt: nowDt.toISOString(),
      resetDateKey: toDateKey(nowDt),
      excludedIds,
    };
    setResetBaseline(nextBaseline);
    setConfirmResetOpen(false);
    try {
      localStorage.setItem(RESET_STORAGE_KEY, JSON.stringify(nextBaseline));
    } catch {
      // ignore storage quota errors
    }
    void persistEKinerjaConfig({ resetBaseline: nextBaseline });
  };

  const handleRestoreHistory = () => {
    setResetBaseline(null);
    setConfirmResetOpen(false);
    try {
      localStorage.setItem(RESET_STORAGE_KEY, 'none');
    } catch {
      // ignore storage quota errors
    }
    void persistEKinerjaConfig({ resetBaseline: null });
  };

  const updateTarget = (key: keyof PerformanceTargets, rawValue: string) => {
    const parsed = Math.max(1, Math.min(100, Math.round(Number(rawValue) || 1)));
    setTargets((prev) => {
      const next = { ...prev, [key]: parsed };
      try {
        localStorage.setItem(TARGETS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      if (targetSaveTimerRef.current !== null) {
        window.clearTimeout(targetSaveTimerRef.current);
      }
      targetSaveTimerRef.current = window.setTimeout(() => {
        targetSaveTimerRef.current = null;
        void persistEKinerjaConfig({ targets: next });
      }, 500);
      return next;
    });
  };

  const loadSupplementalData = useCallback(async () => {
    setLoadingExtra(true);
    setExtraNotice(null);
    const warnings: string[] = [];

    // 0. Sync shared E-Kinerja reset baseline & monthly targets from Google Sheets Config
    try {
      const cfgRes = await fetch('/api/ekinerja/config', { cache: 'no-store' });
      if (cfgRes.ok) {
        const cfgJson = (await cfgRes.json()) as {
          ok?: boolean;
          hasResetSetting?: boolean;
          resetBaseline?: Partial<ResetBaseline> | null;
          targets?: Partial<PerformanceTargets> | null;
        };
        if (cfgJson?.ok) {
          if (cfgJson.hasResetSetting) {
            if (cfgJson.resetBaseline === null) {
              setResetBaseline(null);
              try {
                localStorage.setItem(RESET_STORAGE_KEY, 'none');
              } catch {
                // ignore
              }
            } else if (
              cfgJson.resetBaseline &&
              typeof cfgJson.resetBaseline.resetAt === 'string' &&
              cfgJson.resetBaseline.resetAt.trim()
            ) {
              const nextRb: ResetBaseline = {
                resetAt: cfgJson.resetBaseline.resetAt.trim(),
                resetDateKey:
                  typeof cfgJson.resetBaseline.resetDateKey === 'string' &&
                  /^\d{4}-\d{2}-\d{2}$/.test(cfgJson.resetBaseline.resetDateKey)
                    ? cfgJson.resetBaseline.resetDateKey
                    : cfgJson.resetBaseline.resetAt.trim().slice(0, 10),
                excludedIds: Array.isArray(cfgJson.resetBaseline.excludedIds)
                  ? cfgJson.resetBaseline.excludedIds.filter(
                      (id): id is string => typeof id === 'string'
                    )
                  : [],
              };
              setResetBaseline(nextRb);
              try {
                localStorage.setItem(RESET_STORAGE_KEY, JSON.stringify(nextRb));
              } catch {
                // ignore
              }
            }
          }
          if (cfgJson.targets && typeof cfgJson.targets === 'object') {
            const clamp = (val: unknown, fallback: number) => {
              const n = Number(val);
              return Number.isFinite(n) && n >= 1 && n <= 100 ? Math.round(n) : fallback;
            };
            const syncedTargets: PerformanceTargets = {
              txUtamaPerMonth: clamp(cfgJson.targets.txUtamaPerMonth, DEFAULT_TARGETS.txUtamaPerMonth),
              txKegiatanPerMonth: clamp(cfgJson.targets.txKegiatanPerMonth, DEFAULT_TARGETS.txKegiatanPerMonth),
              lpjkPerMonth: clamp(cfgJson.targets.lpjkPerMonth, DEFAULT_TARGETS.lpjkPerMonth),
              dokSekretarisPerMonth: clamp(cfgJson.targets.dokSekretarisPerMonth, DEFAULT_TARGETS.dokSekretarisPerMonth),
            };
            setTargets(syncedTargets);
            try {
              localStorage.setItem(TARGETS_STORAGE_KEY, JSON.stringify(syncedTargets));
            } catch {
              // ignore
            }
          }
        }
      }
    } catch {
      // keep local cache if offline
    }

    // 1. Fetch LPJK documents metadata (only when Bendahara Kegiatan is visible)
    if (canSeeLpjk) {
      try {
        const res = await fetch('/api/lpjk', {
          cache: 'no-store',
          credentials: 'include',
          headers: {
            ...(adminSessionToken ? { Authorization: `Bearer ${adminSessionToken}` } : {}),
          },
        });
        if (res.ok) {
          const json = (await res.json()) as {
            ok?: boolean;
            items?: LpjkDocumentRecord[];
            documents?: LpjkDocumentRecord[];
          };
          const list = Array.isArray(json.items)
            ? json.items
            : Array.isArray(json.documents)
              ? json.documents
              : [];
          setLpjkDocs(list);
        }
      } catch {
        warnings.push('dokumen LPJK');
      }
    }

    // 2. Fetch Access Logs (only for Admins — prevents permission errors for non-admin pengurus)
    if (isAdmin) {
      try {
        let loadedLogs: AccessLogRecord[] = [];
        if (auth.currentUser?.emailVerified && firebaseIsAdmin) {
          loadedLogs = await fetchAccessLogsFromFirestore(250);
        }
        if (loadedLogs.length === 0) {
          const res = await fetch('/api/access-logs?limit=250', {
            cache: 'no-store',
            credentials: 'include',
            headers: {
              ...(adminSessionToken ? { Authorization: `Bearer ${adminSessionToken}` } : {}),
            },
          });
          if (res.ok) {
            const json = (await res.json()) as { ok?: boolean; logs?: AccessLogRecord[] };
            if (Array.isArray(json.logs)) {
              loadedLogs = json.logs;
            }
          }
        }
        setAccessLogs(loadedLogs);
      } catch {
        warnings.push('log aktivitas');
      }
    } else {
      setAccessLogs([]);
    }

    if (warnings.length > 0) {
      setExtraNotice(
        `Sebagian data pendukung (${warnings.join(' & ')}) belum dapat dimuat; perhitungan menggunakan data utama yang tersedia.`
      );
    }
    setLoadingExtra(false);
  }, [adminSessionToken, firebaseIsAdmin, isAdmin, canSeeLpjk]);

  useEffect(() => {
    void loadSupplementalData();
  }, [loadSupplementalData]);

  const now = useMemo(() => new Date(), []);
  const sixMonths = useMemo(() => buildLastSixMonths(now), [now]);

  // Multiplier for targets based on selected period
  const targetMultiplier = useMemo(() => {
    if (period === 'this_month' || period === '30d') return 1;
    if (period === '90d') return 3;
    // For 'all', derive month span across all relevant records (min 1, max 12 so targets stay readable)
    const dates = [
      ...bendaharaUtamaRecords.map((r) => r.date),
      ...bendaharaKegiatanRecords.map((r) => r.date),
      ...sekretarisDocs.map((r) => r.date),
    ]
      .map((d) => parseDateValue(d))
      .filter((d): d is Date => Boolean(d));
    if (dates.length === 0) return 1;
    const minTs = Math.min(...dates.map((d) => d.getTime()));
    const minDate = new Date(minTs);
    const monthsDiff =
      (now.getFullYear() - minDate.getFullYear()) * 12 +
      (now.getMonth() - minDate.getMonth()) +
      1;
    return Math.max(1, Math.min(12, monthsDiff));
  }, [period, bendaharaUtamaRecords, bendaharaKegiatanRecords, sekretarisDocs, now]);

  const rolesPerformance = useMemo<RolePerformanceResult[]>(() => {
    const activeDaysGoal = period === 'this_month' || period === '30d' ? 4 : period === '90d' ? 8 : 10;
    const excludedSet = new Set(resetBaseline?.excludedIds || []);
    const resetMs = resetBaseline ? Date.parse(resetBaseline.resetAt) || 0 : 0;

    // Filter all source records against the reset baseline (preserves real DB data)
    const buAllActive = bendaharaUtamaRecords.filter((r) =>
      isRecordAfterReset(r.id, r.date, resetBaseline, excludedSet, resetMs)
    );
    const bkAllActive = bendaharaKegiatanRecords.filter((r) =>
      isRecordAfterReset(r.id, r.date, resetBaseline, excludedSet, resetMs)
    );
    const sekAllActive = sekretarisDocs.filter((r) =>
      isRecordAfterReset(r.id, r.date, resetBaseline, excludedSet, resetMs)
    );
    const baAllActive = beritaAcaraItems.filter((b) =>
      isRecordAfterReset(b.id, b.uploadedAt, resetBaseline, excludedSet, resetMs)
    );
    const lpjkAllActive = lpjkDocs.filter((d) =>
      isRecordAfterReset(d.id, d.date || d.uploadedAt, resetBaseline, excludedSet, resetMs)
    );
    const qrisAllActive = paymentSubmissions.filter((p) =>
      isRecordAfterReset(p.id, p.submittedAt || p.reviewedAt, resetBaseline, excludedSet, resetMs)
    );
    const arisanExpensesAllActive = (arisan.expenses || []).filter((e) =>
      isRecordAfterReset(e.id, e.date, resetBaseline, excludedSet, resetMs)
    );
    const auditAllActive = auditLogs.filter((l) =>
      isRecordAfterReset(l.id, l.timestamp, resetBaseline, excludedSet, resetMs)
    );
    const accessAllActive = accessLogs.filter((l) =>
      isRecordAfterReset(l.id, l.timestamp, resetBaseline, excludedSet, resetMs)
    );

    // ---------------------------------------------------------
    // 1. BENDAHARA UTAMA
    // ---------------------------------------------------------
    const buInPeriod = buAllActive.filter((r) => isInPeriod(r.date, period, now));
    const buTargetTx = targets.txUtamaPerMonth * targetMultiplier;
    const buTxScore = Math.min(100, Math.round((buInPeriod.length / buTargetTx) * 100));

    const buCompleteCount = buInPeriod.filter(
      (r) =>
        Boolean((r.sourceOrRecipient || '').trim()) &&
        Boolean((r.paymentMethod || '').trim()) &&
        Boolean((r.notes || '').trim())
    ).length;
    const buCompletenessScore =
      buInPeriod.length > 0 ? Math.round((buCompleteCount / buInPeriod.length) * 100) : 0;

    const qrisInPeriod = qrisAllActive.filter((p) =>
      isInPeriod(p.submittedAt || p.reviewedAt, period, now)
    );
    const qrisHandled = qrisInPeriod.filter(
      (p) => p.status === 'Disetujui' || p.status === 'Ditolak'
    ).length;
    const qrisScore: number | null =
      qrisInPeriod.length > 0 ? Math.round((qrisHandled / qrisInPeriod.length) * 100) : null;

    const buAudit = auditAllActive.filter(
      (log) =>
        isInPeriod(log.timestamp, period, now) &&
        (log.module === 'Keuangan & Kas' ||
          log.module === 'Arisan' ||
          log.module === 'Pembayaran QRIS' ||
          /bendahara\s*utama/i.test(log.actorRole || ''))
    );
    const buAccess = accessAllActive.filter(
      (log) =>
        isInPeriod(log.timestamp, period, now) &&
        (/bendahara\s*utama/i.test(log.userRole || '') ||
          /bendahara\s*utama|kas\s*utama|arisan|qris/i.test(log.module || ''))
    );
    const buActiveDayKeys = new Set<string>();
    buInPeriod.forEach((r) => {
      const d = parseDateValue(r.date);
      if (d) buActiveDayKeys.add(toDateKey(d));
    });
    buAudit.forEach((l) => {
      const d = parseDateValue(l.timestamp);
      if (d) buActiveDayKeys.add(toDateKey(d));
    });
    buAccess.forEach((l) => {
      const d = parseDateValue(l.timestamp);
      if (d) buActiveDayKeys.add(toDateKey(d));
    });
    const buConsistencyScore = Math.min(
      100,
      Math.round((buActiveDayKeys.size / activeDaysGoal) * 100)
    );

    const arisanExpensesCount = arisanExpensesAllActive.filter((e) =>
      isInPeriod(e.date, period, now)
    ).length;

    const buIndicators: IndicatorMetric[] = [
      {
        id: 'bu-tx',
        label: 'Pencatatan Kas Utama',
        weight: 40,
        score: buTxScore,
        detail: `${buInPeriod.length} / ${buTargetTx} transaksi${arisanExpensesCount > 0 ? ` (+${arisanExpensesCount} kas arisan)` : ''}`,
      },
      {
        id: 'bu-completeness',
        label: 'Kelengkapan Detail Transaksi',
        weight: 25,
        score: buCompletenessScore,
        detail:
          buInPeriod.length > 0
            ? `${buCompleteCount} / ${buInPeriod.length} transaksi lengkap (sumber, metode & catatan)`
            : 'Belum ada transaksi pada periode ini',
      },
      {
        id: 'bu-qris',
        label: 'Verifikasi Pengajuan QRIS',
        weight: 20,
        score: qrisScore,
        detail:
          qrisInPeriod.length > 0
            ? `${qrisHandled} / ${qrisInPeriod.length} pengajuan diproses`
            : 'Tidak ada antrean pengajuan',
        notApplicableNote: qrisInPeriod.length === 0 ? 'Bobot dialihkan otomatis' : undefined,
      },
      {
        id: 'bu-consistency',
        label: 'Konsistensi Hari Aktif',
        weight: 15,
        score: buConsistencyScore,
        detail: `${buActiveDayKeys.size} / ${activeDaysGoal} hari aktif (${buAudit.length + buAccess.length} log)`,
      },
    ];

    const buScore = computeWeightedScore(buIndicators);
    const buMonthlyCounts = sixMonths.map((m) => ({
      ...m,
      count: buAllActive.filter((r) => {
        const d = parseDateValue(r.date);
        return d ? toMonthKey(d) === m.key : false;
      }).length,
    }));

    // ---------------------------------------------------------
    // 2. BENDAHARA KEGIATAN
    // ---------------------------------------------------------
    const bkInPeriod = bkAllActive.filter((r) => isInPeriod(r.date, period, now));
    const bkTargetTx = targets.txKegiatanPerMonth * targetMultiplier;
    const bkTxScore = Math.min(100, Math.round((bkInPeriod.length / bkTargetTx) * 100));

    const bkProgressPoints = bkInPeriod.reduce((sum, r) => {
      if (r.status === 'LPJ Disahkan') return sum + 1;
      if (r.status === 'Direalisasikan') return sum + 0.65;
      return sum + 0.2;
    }, 0);
    const bkLpjVerifiedCount = bkInPeriod.filter((r) => r.status === 'LPJ Disahkan').length;
    const bkRealizedCount = bkInPeriod.filter((r) => r.status === 'Direalisasikan').length;
    const bkProgressScore =
      bkInPeriod.length > 0 ? Math.round((bkProgressPoints / bkInPeriod.length) * 100) : 0;

    const lpjkInPeriod = lpjkAllActive.filter((doc) =>
      isInPeriod(doc.date || doc.uploadedAt, period, now)
    );
    const finishedActivities = activities.filter(
      (a) =>
        isRecordAfterReset(a.id, a.date, resetBaseline, excludedSet, resetMs) &&
        isInPeriod(a.date, period, now) &&
        (a.status === 'Selesai' || a.status === 'Berlangsung')
    );
    const lpjkTarget =
      finishedActivities.length > 0
        ? finishedActivities.length
        : targets.lpjkPerMonth * targetMultiplier;
    const bkLpjkScore = Math.min(100, Math.round((lpjkInPeriod.length / lpjkTarget) * 100));

    const bkAudit = auditAllActive.filter(
      (log) =>
        isInPeriod(log.timestamp, period, now) &&
        (/bendahara\s*kegiatan/i.test(log.actorRole || '') ||
          /kegiatan|lpj/i.test(log.summary || ''))
    );
    const bkAccess = accessAllActive.filter(
      (log) =>
        isInPeriod(log.timestamp, period, now) &&
        (/bendahara\s*kegiatan/i.test(log.userRole || '') ||
          /bendahara\s*kegiatan|lpj/i.test(log.module || ''))
    );
    const bkActiveDayKeys = new Set<string>();
    bkInPeriod.forEach((r) => {
      const d = parseDateValue(r.date);
      if (d) bkActiveDayKeys.add(toDateKey(d));
    });
    lpjkInPeriod.forEach((doc) => {
      const d = parseDateValue(doc.date || doc.uploadedAt);
      if (d) bkActiveDayKeys.add(toDateKey(d));
    });
    bkAudit.forEach((l) => {
      const d = parseDateValue(l.timestamp);
      if (d) bkActiveDayKeys.add(toDateKey(d));
    });
    bkAccess.forEach((l) => {
      const d = parseDateValue(l.timestamp);
      if (d) bkActiveDayKeys.add(toDateKey(d));
    });
    const bkConsistencyScore = Math.min(
      100,
      Math.round((bkActiveDayKeys.size / activeDaysGoal) * 100)
    );

    const bkIndicators: IndicatorMetric[] = [
      {
        id: 'bk-tx',
        label: 'Pencatatan Dana Kegiatan',
        weight: 30,
        score: bkTxScore,
        detail: `${bkInPeriod.length} / ${bkTargetTx} transaksi kegiatan`,
      },
      {
        id: 'bk-realization',
        label: 'Realisasi & Pengesahan LPJ',
        weight: 30,
        score: bkProgressScore,
        detail:
          bkInPeriod.length > 0
            ? `${bkLpjVerifiedCount} LPJ Disahkan, ${bkRealizedCount} Direalisasikan dari ${bkInPeriod.length}`
            : 'Belum ada transaksi kegiatan pada periode ini',
      },
      {
        id: 'bk-lpjk',
        label: 'Upload Dokumen LPJK',
        weight: 25,
        score: bkLpjkScore,
        detail: `${lpjkInPeriod.length} / ${lpjkTarget} dokumen LPJK${finishedActivities.length > 0 ? ' (vs kegiatan berjalan/selesai)' : ' (target periode)'}`,
      },
      {
        id: 'bk-consistency',
        label: 'Konsistensi Hari Aktif',
        weight: 15,
        score: bkConsistencyScore,
        detail: `${bkActiveDayKeys.size} / ${activeDaysGoal} hari aktif (${bkAudit.length + bkAccess.length} log)`,
      },
    ];

    const bkScore = computeWeightedScore(bkIndicators);
    const bkMonthlyCounts = sixMonths.map((m) => ({
      ...m,
      count:
        bkAllActive.filter((r) => {
          const d = parseDateValue(r.date);
          return d ? toMonthKey(d) === m.key : false;
        }).length +
        lpjkAllActive.filter((doc) => {
          const d = parseDateValue(doc.date || doc.uploadedAt);
          return d ? toMonthKey(d) === m.key : false;
        }).length,
    }));

    // ---------------------------------------------------------
    // 3. SEKRETARIS
    // ---------------------------------------------------------
    const sekInPeriod = sekAllActive.filter((r) => isInPeriod(r.date, period, now));
    const baInPeriod = baAllActive.filter((b) => isInPeriod(b.uploadedAt, period, now));
    const sekCombinedCount = sekInPeriod.length + baInPeriod.length;
    const sekTargetDok = targets.dokSekretarisPerMonth * targetMultiplier;
    const sekProdScore = Math.min(100, Math.round((sekCombinedCount / sekTargetDok) * 100));

    const sekStatusPoints = sekInPeriod.reduce((sum, r) => {
      if (r.status === 'Disahkan' || r.status === 'Diarsipkan') return sum + 1;
      if (r.status === 'Diproses') return sum + 0.5;
      return sum + 0.15;
    }, 0);
    const sekDoneCount = sekInPeriod.filter(
      (r) => r.status === 'Disahkan' || r.status === 'Diarsipkan'
    ).length;
    const sekStatusScore: number | null =
      sekInPeriod.length > 0
        ? Math.round((sekStatusPoints / sekInPeriod.length) * 100)
        : baInPeriod.length > 0
          ? 100
          : 0;

    const sekCompleteCount = sekInPeriod.filter(
      (r) =>
        Boolean((r.docNumber || '').trim()) &&
        Boolean((r.senderOrRecipient || '').trim()) &&
        Boolean((r.summary || '').trim())
    ).length;
    const sekCompletenessScore =
      sekInPeriod.length > 0
        ? Math.round((sekCompleteCount / sekInPeriod.length) * 100)
        : baInPeriod.length > 0
          ? 100
          : 0;

    const sekAudit = auditAllActive.filter(
      (log) =>
        isInPeriod(log.timestamp, period, now) &&
        (log.module === 'Sekretaris' || /sekretaris/i.test(log.actorRole || ''))
    );
    const sekAccess = accessAllActive.filter(
      (log) =>
        isInPeriod(log.timestamp, period, now) &&
        (/sekretaris/i.test(log.userRole || '') ||
          /sekretaris|surat|notulen/i.test(log.module || ''))
    );
    const sekActiveDayKeys = new Set<string>();
    sekInPeriod.forEach((r) => {
      const d = parseDateValue(r.date);
      if (d) sekActiveDayKeys.add(toDateKey(d));
    });
    baInPeriod.forEach((b) => {
      const d = parseDateValue(b.uploadedAt);
      if (d) sekActiveDayKeys.add(toDateKey(d));
    });
    sekAudit.forEach((l) => {
      const d = parseDateValue(l.timestamp);
      if (d) sekActiveDayKeys.add(toDateKey(d));
    });
    sekAccess.forEach((l) => {
      const d = parseDateValue(l.timestamp);
      if (d) sekActiveDayKeys.add(toDateKey(d));
    });
    const sekConsistencyScore = Math.min(
      100,
      Math.round((sekActiveDayKeys.size / activeDaysGoal) * 100)
    );

    const sekIndicators: IndicatorMetric[] = [
      {
        id: 'sek-prod',
        label: 'Produktivitas Surat & Arsip',
        weight: 35,
        score: sekProdScore,
        detail: `${sekCombinedCount} / ${sekTargetDok} dokumen (${sekInPeriod.length} surat/notulen${baInPeriod.length > 0 ? ` + ${baInPeriod.length} Berita Acara` : ''})`,
      },
      {
        id: 'sek-status',
        label: 'Penyelesaian & Pengesahan',
        weight: 30,
        score: sekStatusScore,
        detail:
          sekInPeriod.length > 0
            ? `${sekDoneCount} / ${sekInPeriod.length} dokumen Disahkan / Diarsipkan`
            : baInPeriod.length > 0
              ? `${baInPeriod.length} laporan Berita Acara terarsip`
              : 'Belum ada dokumen pada periode ini',
      },
      {
        id: 'sek-complete',
        label: 'Kelengkapan Nomor & Ringkasan',
        weight: 20,
        score: sekCompletenessScore,
        detail:
          sekInPeriod.length > 0
            ? `${sekCompleteCount} / ${sekInPeriod.length} arsip lengkap (nomor, pihak & isi)`
            : baInPeriod.length > 0
              ? 'Semua arsip Berita Acara memiliki file'
              : 'Belum ada dokumen pada periode ini',
      },
      {
        id: 'sek-consistency',
        label: 'Konsistensi Hari Aktif',
        weight: 15,
        score: sekConsistencyScore,
        detail: `${sekActiveDayKeys.size} / ${activeDaysGoal} hari aktif (${sekAudit.length + sekAccess.length} log)`,
      },
    ];

    const sekScore = computeWeightedScore(sekIndicators);
    const sekMonthlyCounts = sixMonths.map((m) => ({
      ...m,
      count:
        sekAllActive.filter((r) => {
          const d = parseDateValue(r.date);
          return d ? toMonthKey(d) === m.key : false;
        }).length +
        baAllActive.filter((b) => {
          const d = parseDateValue(b.uploadedAt);
          return d ? toMonthKey(d) === m.key : false;
        }).length,
    }));

    return [
      {
        id: 'bendahara_utama',
        label: 'Bendahara Utama',
        subtitle: 'Kas Utama Majlis, Arisan & Verifikasi QRIS',
        iconId: 'bendahara-utama',
        targetSection: NavSection.BENDAHARA_UTAMA,
        accentHex: '#16a34a',
        barClass: 'bg-emerald-500',
        softBgClass: 'bg-emerald-50',
        textClass: 'text-emerald-700',
        holderNames: findRoleHolders(
          members,
          (pos, div) =>
            /bendahara\s*utama/.test(pos) ||
            (pos.includes('bendahara') && !pos.includes('kegiatan')) ||
            /bendahara\s*utama/.test(div),
          bendaharaUtamaRecords.map((r) => r.picName)
        ),
        score: buScore,
        totalAllTime: buAllActive.length,
        periodCount: buInPeriod.length,
        completedText:
          qrisInPeriod.length > 0
            ? `${buCompleteCount} lengkap • ${qrisHandled}/${qrisInPeriod.length} QRIS`
            : `${buCompleteCount}/${buInPeriod.length} data lengkap`,
        activeDays: buActiveDayKeys.size,
        logCount: buAudit.length + buAccess.length,
        lastActiveIso: findLatestIso([
          ...buAllActive.map((r) => r.date),
          ...buAudit.map((l) => l.timestamp),
          ...buAccess.map((l) => l.timestamp),
        ]),
        indicators: buIndicators,
        monthlyCounts: buMonthlyCounts,
      },
      {
        id: 'bendahara_kegiatan',
        label: 'Bendahara Kegiatan',
        subtitle: 'Keuangan Acara, Realisasi & Dokumen LPJK',
        iconId: 'bendahara-kegiatan',
        targetSection: NavSection.BENDAHARA_KEGIATAN,
        accentHex: '#0d9488',
        barClass: 'bg-teal-500',
        softBgClass: 'bg-teal-50',
        textClass: 'text-teal-700',
        holderNames: findRoleHolders(
          members,
          (pos, div) => /bendahara\s*kegiatan/.test(pos) || /bendahara\s*kegiatan/.test(div),
          bendaharaKegiatanRecords.map((r) => r.picName)
        ),
        score: bkScore,
        totalAllTime: bkAllActive.length + lpjkAllActive.length,
        periodCount: bkInPeriod.length + lpjkInPeriod.length,
        completedText: `${bkLpjVerifiedCount} LPJ sah • ${lpjkInPeriod.length} file LPJK`,
        activeDays: bkActiveDayKeys.size,
        logCount: bkAudit.length + bkAccess.length,
        lastActiveIso: findLatestIso([
          ...bkAllActive.map((r) => r.date),
          ...lpjkAllActive.map((d) => d.date || d.uploadedAt),
          ...bkAudit.map((l) => l.timestamp),
          ...bkAccess.map((l) => l.timestamp),
        ]),
        indicators: bkIndicators,
        monthlyCounts: bkMonthlyCounts,
      },
      {
        id: 'sekretaris',
        label: 'Sekretaris',
        subtitle: 'Persuratan, Notulensi Rapat, Proposal & Berita Acara',
        iconId: 'sekretaris',
        targetSection: NavSection.SEKRETARIS,
        accentHex: '#1277c9',
        barClass: 'bg-[#1277c9]',
        softBgClass: 'bg-sky-50',
        textClass: 'text-[#0e62a8]',
        holderNames: findRoleHolders(
          members,
          (pos, div) => pos.includes('sekretaris') || div.includes('sekretaris'),
          sekretarisDocs.map((r) => r.picName)
        ),
        score: sekScore,
        totalAllTime: sekAllActive.length + baAllActive.length,
        periodCount: sekCombinedCount,
        completedText: `${sekDoneCount} disahkan/arsip • ${baInPeriod.length} BA`,
        activeDays: sekActiveDayKeys.size,
        logCount: sekAudit.length + sekAccess.length,
        lastActiveIso: findLatestIso([
          ...sekAllActive.map((r) => r.date),
          ...baAllActive.map((b) => b.uploadedAt),
          ...sekAudit.map((l) => l.timestamp),
          ...sekAccess.map((l) => l.timestamp),
        ]),
        indicators: sekIndicators,
        monthlyCounts: sekMonthlyCounts,
      },
    ];
  }, [
    bendaharaUtamaRecords,
    bendaharaKegiatanRecords,
    sekretarisDocs,
    beritaAcaraItems,
    lpjkDocs,
    activities,
    members,
    arisan.expenses,
    paymentSubmissions,
    auditLogs,
    accessLogs,
    period,
    targets,
    targetMultiplier,
    sixMonths,
    now,
    resetBaseline,
  ]);

  const visibleRoles = useMemo(
    () => rolesPerformance.filter((r) => effectiveAllowedRoleIds.includes(r.id)),
    [rolesPerformance, effectiveAllowedRoleIds]
  );

  const rankedRoles = useMemo(
    () => [...visibleRoles].sort((a, b) => b.score - a.score || b.periodCount - a.periodCount),
    [visibleRoles]
  );

  const overallScore = useMemo(() => {
    if (visibleRoles.length === 0) return 0;
    return Math.round(
      visibleRoles.reduce((sum, r) => sum + r.score, 0) / visibleRoles.length
    );
  }, [visibleRoles]);

  const totalPeriodRecords = useMemo(
    () => visibleRoles.reduce((sum, r) => sum + r.periodCount, 0),
    [visibleRoles]
  );

  const totalActiveLogs = useMemo(
    () => visibleRoles.reduce((sum, r) => sum + r.logCount, 0),
    [visibleRoles]
  );

  const maxMonthlyValue = useMemo(() => {
    let maxVal = 1;
    sixMonths.forEach((_, idx) => {
      visibleRoles.forEach((role) => {
        if (role.monthlyCounts[idx]?.count > maxVal) {
          maxVal = role.monthlyCounts[idx].count;
        }
      });
    });
    return maxVal;
  }, [sixMonths, visibleRoles]);

  const overallMeta = getRatingMeta(overallScore, totalPeriodRecords > 0 || totalActiveLogs > 0);
  const periodLabel =
    period === 'this_month'
      ? 'Bulan Ini'
      : period === '30d'
        ? '30 Hari Terakhir'
        : period === '90d'
          ? '90 Hari Terakhir'
          : 'Semua Waktu';

  const handleExportCsv = () => {
    const headers = [
      'Peringkat',
      'Bidang',
      'Penanggung Jawab',
      'Periode',
      'Presentase Kinerja (%)',
      'Status Keaktifan',
      'Total Data Periode',
      'Total Data Keseluruhan',
      'Hari Aktif',
      'Jumlah Log',
      'Pencapaian Utama',
      'Terakhir Aktif',
    ];
    const rows = rankedRoles.map((r, idx) => {
      const rating = getRatingMeta(r.score, r.periodCount > 0 || r.logCount > 0);
      return [
        String(idx + 1),
        r.label,
        r.holderNames.length > 0 ? r.holderNames.join('; ') : '-',
        periodLabel,
        String(r.score),
        rating.label,
        String(r.periodCount),
        String(r.totalAllTime),
        String(r.activeDays),
        String(r.logCount),
        r.completedText,
        formatDateId(r.lastActiveIso),
      ];
    });
    const csv = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kinerja-pengurus-${period}-${toDateKey(new Date())}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] overflow-hidden">
        <div className="px-5 py-4 bg-gradient-to-r from-[#0e62a8] to-[#1277c9] text-white flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-sm bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
              <BarChart3 className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-bold tracking-tight">
                  E-Kinerja
                </h1>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide bg-white/20 border border-white/25 rounded-sm">
                  <ShieldCheck className="w-3 h-3" />
                  {isAdmin ? 'Khusus Admin' : roleSourceLabel || 'Pengurus'}
                </span>
              </div>
              <p className="text-xs text-sky-100 mt-0.5">
                {visibleRoles.length === 3
                  ? 'Pantau keaktifan administrasi & keuangan Bendahara Utama, Bendahara Kegiatan, dan Sekretaris dari data asli sistem.'
                  : `Pantau presentase keaktifan administrasi & keuangan untuk bidang ${visibleRoles.map((r) => r.label).join(' & ')} sesuai peran pada Data Anggota.`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmResetOpen((prev) => !prev);
                    setShowTargetConfig(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white/15 hover:bg-rose-500/80 border border-white/25 rounded-sm transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset 0%</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowTargetConfig((prev) => !prev);
                    setConfirmResetOpen(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white/15 hover:bg-white/25 border border-white/25 rounded-sm transition-colors cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Target</span>
                </button>
              </>
            )}
            <button
              type="button"
              disabled={loadingExtra}
              onClick={() => void loadSupplementalData()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white/15 hover:bg-white/25 border border-white/25 rounded-sm disabled:opacity-60 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingExtra ? 'animate-spin' : ''}`} />
              <span>Segarkan</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white text-[#0e62a8] hover:bg-sky-50 rounded-sm shadow-xs transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Ekspor CSV</span>
            </button>
          </div>
        </div>

        {/* Admin Reset Confirmation Bar */}
        {isAdmin && confirmResetOpen && (
          <div className="px-4 sm:px-5 py-3 bg-rose-50 border-t border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <p className="text-xs text-rose-900">
              Reset seluruh presentase E-Kinerja ke <strong>0%</strong> mulai sekarang? Data transaksi keuangan &amp; arsip surat asli <strong>tidak akan dihapus</strong>.
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleResetToZero}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-[#dd4b39] hover:bg-[#c23b2b] rounded-sm cursor-pointer"
              >
                Ya, Reset ke 0%
              </button>
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-sm cursor-pointer"
              >
                Batal
              </button>
            </div>
          </div>
        )}

        {/* Active Reset Baseline Strip */}
        {resetBaseline && (
          <div className="px-4 sm:px-5 py-2 bg-sky-50/70 border-t border-sky-100 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-[11px] text-slate-600">
            <span>
              E-Kinerja dimulai dari <strong>0%</strong> (reset:{' '}
              <strong>{formatDateId(resetBaseline.resetAt)}</strong>) • Data keuangan &amp; arsip asli tetap aman.
            </span>
            {isAdmin && (
              <button
                type="button"
                onClick={handleRestoreHistory}
                className="text-[#0e62a8] hover:underline font-semibold shrink-0 cursor-pointer text-left sm:text-right"
              >
                Tampilkan riwayat sebelum reset
              </button>
            )}
          </div>
        )}

        {/* Period Filter Bar */}
        <div className="px-4 sm:px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'this_month', label: 'Bulan Ini' },
                { id: '30d', label: '30 Hari' },
                { id: '90d', label: '90 Hari' },
                { id: 'all', label: 'Semua Waktu' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-sm border transition-colors cursor-pointer ${
                  period === opt.id
                    ? 'bg-[#1277c9] text-white border-[#1277c9]'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-slate-500">
            Skala target: <strong className="text-slate-700">{targetMultiplier}x bulanan</strong> • Periode aktif: <strong className="text-slate-700">{periodLabel}</strong>
          </p>
        </div>

        {/* Configurable Targets Panel */}
        {isAdmin && showTargetConfig && (
          <div className="px-4 sm:px-5 py-3.5 bg-sky-50/60 border-t border-sky-100 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#0e62a8]">
                Atur Target Bulanan Standar (Khusus Admin)
              </p>
              <button
                type="button"
                onClick={() => {
                  setTargets(DEFAULT_TARGETS);
                  try {
                    localStorage.setItem(TARGETS_STORAGE_KEY, JSON.stringify(DEFAULT_TARGETS));
                  } catch {
                    // ignore
                  }
                  if (targetSaveTimerRef.current !== null) {
                    window.clearTimeout(targetSaveTimerRef.current);
                    targetSaveTimerRef.current = null;
                  }
                  void persistEKinerjaConfig({ targets: DEFAULT_TARGETS });
                }}
                className="text-[11px] font-semibold text-slate-600 hover:text-[#0e62a8] underline cursor-pointer"
              >
                Reset Standar
              </button>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-slate-600">
                  Transaksi Kas Utama / Bln
                </span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={targets.txUtamaPerMonth}
                  onChange={(e) => updateTarget('txUtamaPerMonth', e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-sm tabular-nums focus:outline-none focus:border-[#1277c9]"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-slate-600">
                  Transaksi Kegiatan / Bln
                </span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={targets.txKegiatanPerMonth}
                  onChange={(e) => updateTarget('txKegiatanPerMonth', e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-sm tabular-nums focus:outline-none focus:border-[#1277c9]"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-slate-600">
                  Dokumen LPJK / Bln
                </span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={targets.lpjkPerMonth}
                  onChange={(e) => updateTarget('lpjkPerMonth', e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-sm tabular-nums focus:outline-none focus:border-[#1277c9]"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-slate-600">
                  Surat &amp; Arsip Sekretaris / Bln
                </span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={targets.dokSekretarisPerMonth}
                  onChange={(e) => updateTarget('dokSekretarisPerMonth', e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-sm tabular-nums focus:outline-none focus:border-[#1277c9]"
                />
              </label>
            </div>
          </div>
        )}
      </section>

      {extraNotice && (
        <div className="px-3.5 py-2.5 text-xs rounded-sm bg-amber-50 text-amber-800 border border-amber-200">
          {extraNotice}
        </div>
      )}

      {/* Overall Summary KPI Strip */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200/90 rounded-sm p-4 shadow-[0_1px_1px_rgba(0,0,0,0.03)] flex items-center gap-4">
          <CircularScoreRing score={overallScore} strokeColor={overallMeta.strokeColor} size={74} />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              {isSingleRoleView
                ? `Skor ${visibleRoles[0]?.label || 'E-Kinerja'}`
                : `Rata-Rata Kinerja ${visibleRoles.length} Bidang`}
            </p>
            <div className="mt-1 flex items-center gap-2 flex-wrap">
              <span
                className={`px-2 py-0.5 text-[11px] font-bold border rounded-sm ${overallMeta.badgeClass}`}
              >
                {overallMeta.label}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              Periode: {periodLabel}
            </p>
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-sm p-4 shadow-[0_1px_1px_rgba(0,0,0,0.03)] flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-sm bg-emerald-50 border border-emerald-100 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Output Administrasi &amp; Keuangan
            </p>
            <p className="text-2xl font-extrabold text-[#1e293b] tabular-nums leading-tight mt-0.5">
              {totalPeriodRecords}
            </p>
            <p className="text-[11px] text-slate-500">
              Total catatan &amp; dokumen periode ini
            </p>
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-sm p-4 shadow-[0_1px_1px_rgba(0,0,0,0.03)] flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-sm bg-sky-50 border border-sky-100 flex items-center justify-center shrink-0">
            <Activity className="w-5 h-5 text-[#1277c9]" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              {isSingleRoleView ? 'Konsistensi Aktif' : 'Bidang Paling Aktif'}
            </p>
            <p className="text-base font-extrabold text-[#1e293b] truncate mt-0.5">
              {isSingleRoleView
                ? `${visibleRoles[0]?.activeDays || 0} hari aktif`
                : rankedRoles[0] && (rankedRoles[0].score > 0 || rankedRoles[0].periodCount > 0)
                  ? rankedRoles[0].label
                  : 'Belum Ada Aktivitas'}
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              {totalActiveLogs} log aktivitas terdeteksi
            </p>
          </div>
        </div>
      </section>

      {/* Role Performance Detail Cards */}
      <section
        className={`grid gap-4 ${
          visibleRoles.length === 1
            ? 'grid-cols-1 max-w-2xl'
            : visibleRoles.length === 2
              ? 'grid-cols-1 lg:grid-cols-2'
              : 'grid-cols-1 xl:grid-cols-3'
        }`}
      >
        {visibleRoles.map((role) => {
          const rating = getRatingMeta(role.score, role.periodCount > 0 || role.logCount > 0);
          return (
            <div
              key={role.id}
              className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.03)] flex flex-col overflow-hidden"
            >
              {/* Card Header */}
              <div className="p-4 border-b border-slate-100 flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-12 h-12 rounded-[14px] bg-[#EAF3FC] flex items-center justify-center shrink-0">
                    <SismaMenuIcon id={role.iconId} className="w-8 h-8" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold text-[#1e293b] leading-snug">
                      {role.label}
                    </h2>
                    <p className="text-[11px] text-slate-500 leading-snug mt-0.5">
                      {role.subtitle}
                    </p>
                    <p className="text-[11px] text-slate-600 mt-1 truncate">
                      Pengurus:{' '}
                      <strong className="text-[#1e293b]">
                        {role.holderNames.length > 0
                          ? role.holderNames.join(', ')
                          : 'Belum ditetapkan'}
                      </strong>
                    </p>
                  </div>
                </div>
                <CircularScoreRing score={role.score} strokeColor={rating.strokeColor} size={66} />
              </div>

              {/* Status & Quick Meta */}
              <div className="px-4 py-2.5 bg-slate-50/70 border-b border-slate-100 flex items-center justify-between gap-2 text-[11px]">
                <span className={`px-2 py-0.5 font-bold border rounded-sm ${rating.badgeClass}`}>
                  {rating.label}
                </span>
                <span className="inline-flex items-center gap-1 text-slate-500 truncate">
                  <Clock className="w-3 h-3 shrink-0" />
                  <span className="truncate">{formatDateId(role.lastActiveIso)}</span>
                </span>
              </div>

              {/* Sub-Indicators */}
              <div className="p-4 space-y-3 flex-1">
                {role.indicators.map((ind) => {
                  const isNa = ind.score === null;
                  const barPct = isNa ? 0 : Math.max(0, Math.min(100, ind.score as number));
                  return (
                    <div key={ind.id} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-700 truncate">
                          {ind.label}
                        </span>
                        <span className="text-[11px] font-bold tabular-nums shrink-0 text-slate-600">
                          {isNa ? 'N/A' : `${barPct}%`}{' '}
                          <span className="font-normal text-slate-400">({ind.weight}%)</span>
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                        {!isNa && (
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${role.barClass}`}
                            style={{ width: `${barPct}%` }}
                          />
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 leading-snug">
                        {ind.detail}
                        {ind.notApplicableNote ? ` • ${ind.notApplicableNote}` : ''}
                      </p>
                    </div>
                  );
                })}
              </div>

              {/* Card Footer */}
              <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between gap-2">
                <div className="text-[11px] text-slate-500 tabular-nums">
                  Total arsip: <strong className="text-slate-700">{role.totalAllTime}</strong> •{' '}
                  <strong className="text-slate-700">{role.activeDays}</strong> hari aktif
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate(role.targetSection)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#0e62a8] bg-white hover:bg-sky-50 border border-sky-200 rounded-sm transition-colors cursor-pointer shrink-0"
                >
                  <span>Buka Modul</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </section>

      {/* 6-Month Activity Trend Chart */}
      <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.03)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#1277c9]" />
            <div>
              <h2 className="text-sm font-bold text-[#1e293b]">
                Tren Aktivitas 6 Bulan Terakhir
              </h2>
              <p className="text-[11px] text-slate-500">
                Perbandingan jumlah transaksi/dokumen yang diinput setiap bulan per bidang.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
            {visibleRoles.map((role) => (
              <span key={role.id} className="inline-flex items-center gap-1.5">
                <span className={`w-2.5 h-2.5 rounded-xs ${role.barClass}`} />
                {role.label}
              </span>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-6 gap-2 sm:gap-4 items-end pt-4 pb-1 px-1 border-b border-slate-200 min-h-[175px]">
          {sixMonths.map((m, idx) => (
            <div key={m.key} className="flex flex-col items-center gap-2">
              <div className="w-full flex items-end justify-center gap-1 sm:gap-1.5 h-[130px]">
                {visibleRoles.map((role) => {
                  const cnt = role.monthlyCounts[idx]?.count || 0;
                  const heightPct = cnt > 0 ? Math.max(8, Math.round((cnt / maxMonthlyValue) * 100)) : 2;
                  return (
                    <div
                      key={role.id}
                      title={`${role.label} (${m.label}): ${cnt} item`}
                      className="flex flex-col items-center justify-end h-full flex-1 max-w-[20px]"
                    >
                      {cnt > 0 && (
                        <span className="text-[9px] font-bold text-slate-500 tabular-nums mb-0.5 leading-none">
                          {cnt}
                        </span>
                      )}
                      <div
                        className={`w-full rounded-t-xs transition-all duration-500 ${
                          cnt > 0 ? role.barClass : 'bg-slate-200/70'
                        }`}
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                  );
                })}
              </div>
              <span className="text-[11px] font-semibold text-slate-600">{m.label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Ranking & Comparison Table */}
      <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.03)] overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[#1e293b]">
            {isSingleRoleView
              ? `Rekap E-Kinerja ${visibleRoles[0]?.label || ''} (${periodLabel})`
              : `Tabel Rekap & Peringkat Kinerja (${periodLabel})`}
          </h2>
          <span className="text-[11px] text-slate-500">
            Data real-time dari modul SISMA
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[760px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-600">
                <th className="py-2.5 px-3 w-12 text-center">#</th>
                <th className="py-2.5 px-3">Bidang &amp; Pengurus</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Output Periode</th>
                <th className="py-2.5 px-3">Capaian Utama</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Hari Aktif</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Terakhir Aktif</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Kinerja</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Status</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {rankedRoles.map((role, idx) => {
                const rating = getRatingMeta(role.score, role.periodCount > 0 || role.logCount > 0);
                return (
                  <tr key={role.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-3 text-center font-mono font-bold text-slate-500 tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="py-3 px-3">
                      <p className="font-bold text-[#1e293b]">{role.label}</p>
                      <p className="text-[11px] text-slate-500">
                        {role.holderNames.length > 0
                          ? role.holderNames.join(', ')
                          : 'Belum ditetapkan di Data Anggota'}
                      </p>
                    </td>
                    <td className="py-3 px-3 text-center font-bold text-[#1e293b] tabular-nums">
                      {role.periodCount}{' '}
                      <span className="font-normal text-[11px] text-slate-400">
                        / {role.totalAllTime}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-slate-600">{role.completedText}</td>
                    <td className="py-3 px-3 text-center tabular-nums text-slate-700 font-semibold">
                      {role.activeDays} hr
                    </td>
                    <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                      {formatDateId(role.lastActiveIso)}
                    </td>
                    <td className="py-3 px-3 text-center">
                      <div className="inline-flex items-center gap-2 min-w-[96px]">
                        <div className="w-14 h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${role.barClass}`}
                            style={{ width: `${Math.max(0, Math.min(100, role.score))}%` }}
                          />
                        </div>
                        <span className="font-extrabold text-[#1e293b] tabular-nums">
                          {role.score}%
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 text-[11px] font-bold border rounded-sm ${rating.badgeClass}`}
                      >
                        {rating.label}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onNavigate(role.targetSection)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#0e62a8] bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-sm cursor-pointer"
                      >
                        <span>Lihat</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="px-4 sm:px-5 py-3 bg-slate-50/70 border-t border-slate-100 text-[11px] text-slate-500 leading-relaxed">
          <strong>Rumus penilaian otomatis:</strong>{' '}
          {visibleRoles
            .map((r) => {
              if (r.id === 'bendahara_utama')
                return 'Bendahara Utama (Transaksi Kas 40%, Kelengkapan 25%, Verifikasi QRIS 20%, Hari Aktif 15%)';
              if (r.id === 'bendahara_kegiatan')
                return 'Bendahara Kegiatan (Transaksi 30%, Realisasi & LPJ 30%, Upload LPJK 25%, Hari Aktif 15%)';
              return 'Sekretaris (Produktivitas Arsip 35%, Pengesahan 30%, Kelengkapan 20%, Hari Aktif 15%)';
            })
            .join(' • ')}
          . Jika suatu antrean kosong (misal tidak ada pengajuan QRIS), bobotnya otomatis dialihkan agar skor tetap adil. Peran pengurus diambil otomatis dari menu <strong>Data Anggota</strong>.
        </div>
      </section>
    </div>
  );
};
