import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Download,
  Lock,
  LogIn,
  MonitorSmartphone,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { auth } from '../firebase';
import {
  AccessLogAccountType,
  AccessLogEventType,
  AccessLogRecord,
} from '../types/sisma';
import {
  fetchAccessLogsFromFirestore,
  fetchOlderAccessLogsFromFirestore,
  mirrorAccessLogsToFirestore,
  subscribeToAccessLogsInFirestore,
} from '../utils/firestoreSync';

interface AccessLogViewProps {
  adminSessionToken: string | null;
  firebaseIsAdmin?: boolean;
}

type TimeRangeFilter = 'all' | 'today' | '7d' | '30d';

function formatAccessTimestamp(iso: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Baru saja';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} jam lalu`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) return `${diffDay} hari lalu`;
  return '';
}

function getLocalDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function escapeCsvCell(value: string): string {
  const raw = String(value ?? '');
  const formulaSafe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

function mergeLogArrays(
  primary: AccessLogRecord[],
  secondary: AccessLogRecord[]
): AccessLogRecord[] {
  const byId = new Map<string, AccessLogRecord>();
  for (const item of secondary) {
    if (item && typeof item.id === 'string' && item.id) {
      byId.set(item.id, item);
    }
  }
  for (const item of primary) {
    if (item && typeof item.id === 'string' && item.id) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values()).sort(
    (a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0)
  );
}

function getEventBadge(eventType: AccessLogEventType): {
  label: string;
  classes: string;
} {
  switch (eventType) {
    case 'MASUK':
      return {
        label: 'MASUK',
        classes: 'bg-emerald-50 text-[#008d4c] border-emerald-200',
      };
    case 'KELUAR':
      return {
        label: 'KELUAR',
        classes: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    case 'AKTIVITAS':
      return {
        label: 'AKTIVITAS',
        classes: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      };
    case 'KEAMANAN':
      return {
        label: 'KEAMANAN',
        classes: 'bg-rose-50 text-rose-700 border-rose-200',
      };
    case 'KUNJUNGAN':
    default:
      return {
        label: 'KUNJUNGAN',
        classes: 'bg-sky-50 text-[#0e62a8] border-sky-200',
      };
  }
}

function getEventCsvLabel(eventType: AccessLogEventType): string {
  switch (eventType) {
    case 'MASUK':
      return 'Masuk';
    case 'KELUAR':
      return 'Keluar';
    case 'AKTIVITAS':
      return 'Aktivitas Data';
    case 'KEAMANAN':
      return 'Keamanan';
    case 'KUNJUNGAN':
    default:
      return 'Kunjungan';
  }
}

function getAccountTypeBadge(accountType: AccessLogAccountType): {
  label: string;
  classes: string;
} {
  if (accountType === 'pengurus') {
    return {
      label: 'PENGURUS',
      classes: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    };
  }
  return {
    label: 'ANGGOTA',
    classes: 'bg-slate-100 text-slate-700 border-slate-200',
  };
}

export const AccessLogView: React.FC<AccessLogViewProps> = ({
  adminSessionToken,
  firebaseIsAdmin = false,
}) => {
  const [logs, setLogs] = useState<AccessLogRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [eventFilter, setEventFilter] = useState<'Semua' | AccessLogEventType>('Semua');
  const [accountFilter, setAccountFilter] = useState<'Semua' | AccessLogAccountType>('Semua');
  const [timeRange, setTimeRange] = useState<TimeRangeFilter>('all');
  const [visibleCount, setVisibleCount] = useState<number>(120);
  const [showAll, setShowAll] = useState<boolean>(false);
  const [hasMoreArchive, setHasMoreArchive] = useState<boolean>(false);
  const [loadingOlder, setLoadingOlder] = useState<boolean>(false);
  const lastArchiveDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const mirroredFirestoreIdsRef = useRef<Set<string>>(new Set());

  const fetchAccessLogs = useCallback(async (forceFresh = false) => {
    setLoading(true);
    setErrorMsg('');
    try {
      let authHeaderToken = adminSessionToken || '';
      if (!authHeaderToken && auth.currentUser) {
        try {
          authHeaderToken = await auth.currentUser.getIdToken();
        } catch {
          authHeaderToken = '';
        }
      }

      const [serverOutcome, firestoreLogs] = await Promise.all([
        (async () => {
          try {
            const url = forceFresh
              ? '/api/access-logs?limit=all&fresh=1'
              : '/api/access-logs?limit=all';
            const res = await fetch(url, {
              cache: 'no-store',
              credentials: 'include',
              headers: authHeaderToken
                ? { Authorization: `Bearer ${authHeaderToken}` }
                : {},
            });
            const contentType = res.headers.get('content-type') || '';
            const payload = contentType.includes('application/json')
              ? ((await res.json()) as {
                  ok?: boolean;
                  logs?: AccessLogRecord[];
                  error?: string;
                })
              : null;
            return { res, payload };
          } catch {
            return null;
          }
        })(),
        firebaseIsAdmin && auth.currentUser
          ? fetchAccessLogsFromFirestore(1000)
          : Promise.resolve<AccessLogRecord[]>([]),
      ]);

      for (const fsItem of firestoreLogs) {
        if (fsItem.id) mirroredFirestoreIdsRef.current.add(fsItem.id);
      }

      const serverLogs =
        serverOutcome?.res.ok &&
        serverOutcome.payload?.ok &&
        Array.isArray(serverOutcome.payload.logs)
          ? serverOutcome.payload.logs
          : null;

      if (!serverLogs && firestoreLogs.length === 0) {
        const status = serverOutcome?.res?.status;
        setErrorMsg(
          serverOutcome?.payload?.error ||
            (status === 401
              ? 'Sesi pengurus belum terverifikasi di server. Silakan muat ulang atau login ulang.'
              : 'Gagal memuat log kunjungan & aktivitas dari server.')
        );
        return;
      }

      const merged = mergeLogArrays(serverLogs || [], firestoreLogs);
      setLogs((prev) => mergeLogArrays(merged, prev));

      if (firebaseIsAdmin && auth.currentUser && serverLogs && serverLogs.length > 0) {
        void mirrorAccessLogsToFirestore(
          serverLogs,
          auth.currentUser,
          mirroredFirestoreIdsRef.current
        );
      }
    } catch {
      setErrorMsg('Tidak dapat terhubung ke server untuk memuat log kunjungan.');
    } finally {
      setLoading(false);
    }
  }, [adminSessionToken, firebaseIsAdmin]);

  useEffect(() => {
    void fetchAccessLogs();
  }, [fetchAccessLogs]);

  // Realtime Firestore listener for immutable access_logs collection (admin/pengurus only)
  const currentUserUid = auth.currentUser?.uid || '';
  useEffect(() => {
    if (!firebaseIsAdmin || !currentUserUid) return;
    const unsubscribe = subscribeToAccessLogsInFirestore((page) => {
      for (const item of page.logs) {
        if (item.id) mirroredFirestoreIdsRef.current.add(item.id);
      }
      if (!lastArchiveDocRef.current && page.lastDoc) {
        lastArchiveDocRef.current = page.lastDoc;
      }
      setHasMoreArchive((prev) => prev || page.hasMore);
      if (page.logs.length > 0) {
        setLogs((prev) => mergeLogArrays(page.logs, prev));
        setLoading(false);
        setErrorMsg('');
      }
    }, 1000);
    return unsubscribe;
  }, [firebaseIsAdmin, currentUserUid]);

  const handleLoadOlderArchive = useCallback(async () => {
    if (!firebaseIsAdmin || !auth.currentUser || !lastArchiveDocRef.current || loadingOlder) {
      return;
    }
    setLoadingOlder(true);
    try {
      const older = await fetchOlderAccessLogsFromFirestore(lastArchiveDocRef.current, 1000);
      for (const item of older.logs) {
        if (item.id) mirroredFirestoreIdsRef.current.add(item.id);
      }
      if (older.lastDoc) {
        lastArchiveDocRef.current = older.lastDoc;
      }
      setHasMoreArchive(older.hasMore);
      if (older.logs.length > 0) {
        setLogs((prev) => mergeLogArrays(prev, older.logs));
        setVisibleCount((prev) => prev + older.logs.length);
      }
    } finally {
      setLoadingOlder(false);
    }
  }, [firebaseIsAdmin, loadingOlder]);

  const handleLoadAllArchive = useCallback(async () => {
    if (!firebaseIsAdmin || !auth.currentUser || !lastArchiveDocRef.current || loadingOlder) {
      return;
    }
    setLoadingOlder(true);
    try {
      let cursor: QueryDocumentSnapshot<DocumentData> | null = lastArchiveDocRef.current;
      let more = true;
      const batchCollected: AccessLogRecord[] = [];
      while (cursor && more) {
        const older = await fetchOlderAccessLogsFromFirestore(cursor, 1000);
        for (const item of older.logs) {
          if (item.id) mirroredFirestoreIdsRef.current.add(item.id);
          batchCollected.push(item);
        }
        cursor = older.lastDoc;
        more = older.hasMore && older.logs.length > 0;
        if (older.lastDoc) {
          lastArchiveDocRef.current = older.lastDoc;
        }
      }
      setHasMoreArchive(false);
      if (batchCollected.length > 0) {
        setLogs((prev) => mergeLogArrays(prev, batchCollected));
        setShowAll(true);
      }
    } finally {
      setLoadingOlder(false);
    }
  }, [firebaseIsAdmin, loadingOlder]);

  // Realtime updates pushed from WebSocket/SSE via window event
  useEffect(() => {
    const onRealtimeLog = (evt: Event) => {
      const custom = evt as CustomEvent<AccessLogRecord>;
      const entry = custom.detail;
      if (!entry?.id) return;
      setLogs((prev) => mergeLogArrays([entry], prev));
      if (firebaseIsAdmin && auth.currentUser) {
        void mirrorAccessLogsToFirestore(
          [entry],
          auth.currentUser,
          mirroredFirestoreIdsRef.current
        );
      }
    };

    let lastFetchedAt = Date.now();
    const onReturn = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastFetchedAt < 15_000) return;
      lastFetchedAt = now;
      void fetchAccessLogs();
    };

    const hasFirestoreRealtime = Boolean(firebaseIsAdmin && auth.currentUser);
    const pollTimer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (hasFirestoreRealtime) return;
      lastFetchedAt = Date.now();
      void fetchAccessLogs(false);
    }, 30_000);

    window.addEventListener('sisma:access-log-created', onRealtimeLog);
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.clearInterval(pollTimer);
      window.removeEventListener('sisma:access-log-created', onRealtimeLog);
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [fetchAccessLogs, firebaseIsAdmin]);

  const sortedLogs = useMemo(() => {
    return [...logs].sort(
      (a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0)
    );
  }, [logs]);

  const summary = useMemo(() => {
    const todayKey = getLocalDateKey(new Date());
    let todayCount = 0;
    let masukCount = 0;
    let keluarCount = 0;
    let kunjunganCount = 0;
    let aktivitasCount = 0;
    let keamananCount = 0;
    const uniqueUsers = new Set<string>();
    const uniqueAnggota = new Set<string>();
    const uniquePengurus = new Set<string>();

    for (const item of sortedLogs) {
      const dt = new Date(item.timestamp);
      if (!Number.isNaN(dt.getTime()) && getLocalDateKey(dt) === todayKey) {
        todayCount += 1;
      }
      switch (item.eventType) {
        case 'MASUK':
          masukCount += 1;
          break;
        case 'KELUAR':
          keluarCount += 1;
          break;
        case 'AKTIVITAS':
          aktivitasCount += 1;
          break;
        case 'KEAMANAN':
          keamananCount += 1;
          break;
        case 'KUNJUNGAN':
        default:
          kunjunganCount += 1;
          break;
      }
      const userKey = (item.userEmail || item.userName || '').trim().toLowerCase();
      if (userKey && item.eventType !== 'KEAMANAN') {
        uniqueUsers.add(userKey);
        if (item.accountType === 'pengurus') {
          uniquePengurus.add(userKey);
        } else {
          uniqueAnggota.add(userKey);
        }
      }
    }

    return {
      total: sortedLogs.length,
      todayCount,
      masukCount,
      keluarCount,
      kunjunganCount,
      aktivitasCount,
      keamananCount,
      uniqueUsers: uniqueUsers.size,
      uniqueAnggota: uniqueAnggota.size,
      uniquePengurus: uniquePengurus.size,
    };
  }, [sortedLogs]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const now = new Date();
    const todayKey = getLocalDateKey(now);
    const nowMs = now.getTime();
    const minMs =
      timeRange === '7d'
        ? nowMs - 7 * 24 * 60 * 60 * 1000
        : timeRange === '30d'
          ? nowMs - 30 * 24 * 60 * 60 * 1000
          : 0;

    return sortedLogs.filter((item) => {
      if (eventFilter !== 'Semua' && item.eventType !== eventFilter) return false;
      if (accountFilter !== 'Semua' && item.accountType !== accountFilter) return false;

      if (timeRange === 'today') {
        const dt = new Date(item.timestamp);
        if (Number.isNaN(dt.getTime()) || getLocalDateKey(dt) !== todayKey) {
          return false;
        }
      } else if (minMs > 0) {
        const ts = Date.parse(item.timestamp);
        if (!Number.isFinite(ts) || ts < minMs) return false;
      }

      if (!q) return true;
      return (
        item.userName.toLowerCase().includes(q) ||
        item.userEmail.toLowerCase().includes(q) ||
        item.userRole.toLowerCase().includes(q) ||
        item.method.toLowerCase().includes(q) ||
        (item.module || '').toLowerCase().includes(q) ||
        (item.summary || '').toLowerCase().includes(q) ||
        (item.targetName || '').toLowerCase().includes(q) ||
        item.platform.toLowerCase().includes(q) ||
        item.deviceLabel.toLowerCase().includes(q)
      );
    });
  }, [sortedLogs, searchQuery, eventFilter, accountFilter, timeRange]);

  const displayedLogs = useMemo(
    () => (showAll ? filteredLogs : filteredLogs.slice(0, visibleCount)),
    [filteredLogs, showAll, visibleCount]
  );

  const handleExportCsv = () => {
    const headers = [
      'Waktu',
      'Nama',
      'Email',
      'Kategori Akun',
      'Jabatan / Peran',
      'Jenis Aktivitas',
      'Metode / Aksi',
      'Menu / Modul',
      'Keterangan Aktivitas',
      'Objek / Target',
      'Platform',
      'Perangkat',
    ];
    const rows = filteredLogs.map((item) =>
      [
        escapeCsvCell(formatAccessTimestamp(item.timestamp)),
        escapeCsvCell(item.userName),
        escapeCsvCell(item.userEmail || '-'),
        escapeCsvCell(item.accountType === 'pengurus' ? 'Pengurus' : 'Anggota'),
        escapeCsvCell(item.userRole),
        escapeCsvCell(getEventCsvLabel(item.eventType)),
        escapeCsvCell(item.method),
        escapeCsvCell(item.module || '-'),
        escapeCsvCell(item.summary || '-'),
        escapeCsvCell(item.targetName || '-'),
        escapeCsvCell(item.platform),
        escapeCsvCell(item.deviceLabel),
      ].join(',')
    );
    const csvContent = `\uFEFF${headers.map(escapeCsvCell).join(',')}\n${rows.join('\n')}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateSlug = getLocalDateKey(new Date());
    link.href = url;
    link.download = `log-kunjungan-sisma-${dateSlug}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-slate-200/90 rounded-sm p-4 shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Total Log Permanen</span>
            <Activity className="w-4 h-4 text-[#1277c9] shrink-0" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#222d32] font-mono tabular-nums">
            {summary.total}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Tanpa batas &amp; tidak pernah dihapus
          </p>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-sm p-4 shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Aktivitas Hari Ini</span>
            <UserCheck className="w-4 h-4 text-[#00a65a] shrink-0" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#222d32] font-mono tabular-nums">
            {summary.todayCount}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Login, kunjungan &amp; aksi tanggal ini
          </p>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-sm p-4 shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Pengguna Terdata</span>
            <Users className="w-4 h-4 text-[#0e62a8] shrink-0" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#222d32] font-mono tabular-nums">
            {summary.uniqueUsers}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            {summary.uniqueAnggota} Anggota · {summary.uniquePengurus} Pengurus
          </p>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-sm p-4 shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Rincian Aktivitas</span>
            <LogIn className="w-4 h-4 text-[#d97706] shrink-0" />
          </div>
          <p className="mt-2 text-xl font-bold text-[#222d32] font-mono tabular-nums">
            {summary.masukCount} / {summary.aktivitasCount}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            Masuk · Aktivitas ({summary.kunjunganCount} kunjungan · {summary.keluarCount} keluar
            {summary.keamananCount > 0 ? ` · ${summary.keamananCount} keamanan` : ''})
          </p>
        </div>
      </div>

      {/* Main Panel */}
      <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
        <div className="px-4 py-3.5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-[#222d32] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#1277c9] shrink-0" />
                <span>Log Kunjungan &amp; Seluruh Aktivitas SISMA</span>
              </h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 rounded-sm">
                <Lock className="w-3 h-3 shrink-0" />
                <span>Arsip Permanen · Tidak Dapat Dihapus</span>
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Merekam seluruh aktivitas login, logout, pembukaan menu, perubahan data anggota &amp; pengurus, unggah dokumen, hingga peristiwa keamanan secara otomatis dan permanen.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchAccessLogs(true)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 border border-slate-300 rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Muat Ulang</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredLogs.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#00a65a] hover:bg-[#008d4c] disabled:opacity-50 rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Ekspor CSV ({filteredLogs.length})</span>
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="px-4 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-col md:flex-row md:items-center gap-2.5">
          <div className="flex items-center border border-slate-300 rounded-sm overflow-hidden bg-white focus-within:border-[#1277c9] flex-1 min-w-[200px]">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama, email, menu, keterangan aktivitas, atau perangkat..."
              aria-label="Cari log kunjungan dan aktivitas"
              className="w-full px-3 py-1.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
            />
            <span className="px-2.5 py-1.5 bg-slate-100 text-slate-500 border-l border-slate-300">
              <Search className="w-4 h-4" />
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={eventFilter}
              onChange={(e) => setEventFilter(e.target.value as 'Semua' | AccessLogEventType)}
              aria-label="Filter jenis aktivitas"
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
            >
              <option value="Semua">Semua Aktivitas</option>
              <option value="MASUK">Masuk (Login / Daftar)</option>
              <option value="KELUAR">Keluar (Logout / Sesi Habis)</option>
              <option value="KUNJUNGAN">Kunjungan &amp; Buka Menu</option>
              <option value="AKTIVITAS">Aktivitas Data &amp; Dokumen</option>
              <option value="KEAMANAN">Keamanan Akun</option>
            </select>

            <select
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value as 'Semua' | AccessLogAccountType)}
              aria-label="Filter kategori pengguna"
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
            >
              <option value="Semua">Semua Peran</option>
              <option value="anggota">Anggota</option>
              <option value="pengurus">Pengurus / Admin</option>
            </select>

            <select
              value={timeRange}
              onChange={(e) => setTimeRange(e.target.value as TimeRangeFilter)}
              aria-label="Filter rentang waktu"
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
            >
              <option value="all">Semua Waktu</option>
              <option value="today">Hari Ini</option>
              <option value="7d">7 Hari Terakhir</option>
              <option value="30d">30 Hari Terakhir</option>
            </select>
          </div>
        </div>

        {errorMsg && (
          <div className="m-4 px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-sm flex items-center gap-2 text-xs text-red-700">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-[#222d32]">
                <th className="py-2.5 px-4 whitespace-nowrap">Waktu</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Nama &amp; Akun</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Jabatan / Peran</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Jenis</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Aktivitas &amp; Keterangan</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Perangkat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading && logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 px-4 text-center">
                    <RefreshCw className="w-7 h-7 text-slate-300 mx-auto mb-2 animate-spin" />
                    <p className="text-sm font-medium text-slate-600">
                      Memuat catatan log kunjungan &amp; aktivitas...
                    </p>
                  </td>
                </tr>
              ) : displayedLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 px-4 text-center">
                    <UserCheck className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm font-medium text-slate-600">
                      Belum ada catatan aktivitas yang sesuai filter.
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Seluruh aktivitas login, logout, kunjungan menu, perubahan data, dan keamanan tercatat otomatis secara permanen.
                    </p>
                  </td>
                </tr>
              ) : (
                displayedLogs.map((item) => {
                  const eventBadge = getEventBadge(item.eventType);
                  const roleBadge = getAccountTypeBadge(item.accountType);
                  const relative = formatRelativeTime(item.timestamp);
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/80 transition-colors align-top">
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <p className="font-mono text-xs text-slate-700 tabular-nums">
                          {formatAccessTimestamp(item.timestamp)}
                        </p>
                        {relative && (
                          <p className="text-[11px] text-slate-400 mt-0.5">{relative}</p>
                        )}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <p className="text-xs font-semibold text-slate-800">{item.userName}</p>
                        <p className="text-[11px] text-slate-500 font-mono">
                          {item.userEmail || '-'}
                        </p>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <span
                            className={`inline-block px-1.5 py-0.5 text-[10px] font-bold tracking-wide border rounded-sm ${roleBadge.classes}`}
                          >
                            {roleBadge.label}
                          </span>
                          <span className="text-[11px] text-slate-600">{item.userRole}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 text-[10px] font-bold tracking-wide border rounded-sm ${eventBadge.classes}`}
                        >
                          {eventBadge.label}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 min-w-[240px] max-w-md">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-slate-800">
                            {item.method}
                          </span>
                          {item.module && (
                            <span className="inline-block px-1.5 py-0.5 text-[10px] font-medium bg-slate-100 text-slate-600 border border-slate-200 rounded-sm">
                              {item.module}
                            </span>
                          )}
                        </div>
                        {item.summary && (
                          <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                            {item.summary}
                          </p>
                        )}
                        {item.targetName && (
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Objek: <span className="font-medium text-slate-700">{item.targetName}</span>
                          </p>
                        )}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                          <MonitorSmartphone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{item.platform}</span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">{item.deviceLabel}</p>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {(filteredLogs.length > displayedLogs.length || (firebaseIsAdmin && hasMoreArchive)) && (
          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-500 tabular-nums">
              Menampilkan {displayedLogs.length} dari {filteredLogs.length} catatan permanen.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {filteredLogs.length > displayedLogs.length && (
                <>
                  <button
                    type="button"
                    onClick={() => setVisibleCount((prev) => prev + 200)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-sm transition-colors cursor-pointer"
                  >
                    Tampilkan +200 Lagi
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAll(true)}
                    className="px-3 py-1.5 text-xs font-medium text-[#0e62a8] bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-sm transition-colors cursor-pointer"
                  >
                    Tampilkan Semua ({filteredLogs.length})
                  </button>
                </>
              )}
              {firebaseIsAdmin && hasMoreArchive && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleLoadOlderArchive()}
                    disabled={loadingOlder}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 disabled:opacity-50 border border-slate-300 rounded-sm transition-colors cursor-pointer"
                  >
                    {loadingOlder && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                    <span>{loadingOlder ? 'Memuat Arsip...' : 'Muat Arsip Lebih Lama'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleLoadAllArchive()}
                    disabled={loadingOlder}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0e62a8] bg-sky-50 hover:bg-sky-100 disabled:opacity-50 border border-sky-200 rounded-sm transition-colors cursor-pointer"
                  >
                    <span>Muat Semua Arsip</span>
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
