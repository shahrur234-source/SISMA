import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Eye,
  FileSpreadsheet,
  Pencil,
  QrCode,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { auth } from '../firebase';
import { ORGANIZATION_DIVISIONS } from '../data/initialData';
import {
  AccessLogRecord,
  MemberRecord,
  MemberStatus,
  PaymentSubmission,
} from '../types/sisma';
import {
  ConfirmModal,
  formatIndonesianDate,
  formatRupiah,
  getSavedUserAvatar,
  MemberStatusText,
  Modal,
  toLocalIsoDate,
} from './SharedUI';
import { DigitalKtaModal } from './DigitalKtaModal';

import {
  isPlaceholderMemberEmail,
  normalizeMemberMatchName,
  RegisteredAccountRecord,
} from '../utils/firestoreSync';

const ONLINE_HEARTBEAT_WINDOW_MS = 2 * 60 * 1000;
const ONLINE_LOG_FALLBACK_WINDOW_MS = 15 * 60 * 1000;

interface LivePresenceItem {
  email: string;
  name: string;
  status: 'online' | 'offline';
  lastSeenAt: number;
  platform?: string;
}

interface MemberPresenceEntry {
  latestAt: number;
  latestEventType: AccessLogRecord['eventType'];
  lastActiveAt: number;
}

interface MemberPresenceDisplay {
  state: 'online' | 'offline' | 'loading' | 'error';
  detail: string;
}

function formatPresenceRelative(ts: number, nowTs: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return 'Belum pernah aktif';
  const diffSec = Math.max(0, Math.floor((nowTs - ts) / 1000));
  if (diffSec < 60) return 'Baru saja';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} jam lalu`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) return `${diffDay} hari lalu`;
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return 'Lama';
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

interface MembersViewProps {
  members: MemberRecord[];
  registeredAccounts?: RegisteredAccountRecord[];
  canEdit?: boolean;
  adminSessionToken?: string | null;
  currentUserEmail?: string;
  currentUserName?: string;
  organizationName?: string;
  period?: string;
  paymentSubmissions?: PaymentSubmission[];
  reviewerName?: string;
  onAdd: (item: Omit<MemberRecord, 'id'>) => void;
  onAddBatch?: (items: Omit<MemberRecord, 'id'>[]) => void;
  onUpdate: (updated: MemberRecord) => void;
  onDelete: (id: string) => void;
  onDeduplicate?: () => void;
  onApprovePayment?: (submissionId: string, reviewerName: string) => void;
  onRejectPayment?: (submissionId: string, reviewerName: string) => void;
  onDeletePayment?: (submissionId: string) => void;
}

const EMPTY_FORM: Omit<MemberRecord, 'id'> = {
  nia: '',
  name: '',
  division: ORGANIZATION_DIVISIONS[0],
  position: 'Anggota Aktif',
  phone: '',
  email: '',
  joinedAt: toLocalIsoDate(),
  status: 'Aktif',
  arrearsAmount: 0,
  arrearsNote: '',
};

export const MembersView: React.FC<MembersViewProps> = ({
  members,
  registeredAccounts = [],
  canEdit = true,
  adminSessionToken = null,
  currentUserEmail = '',
  currentUserName = '',
  organizationName = 'Majlis Hijratulfata',
  period = '2026 - 2029',
  paymentSubmissions = [],
  reviewerName = 'Admin',
  onAdd,
  onAddBatch,
  onUpdate,
  onDelete,
  onDeduplicate,
  onApprovePayment,
  onRejectPayment,
  onDeletePayment,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [divisionFilter, setDivisionFilter] = useState('Semua');
  const [statusFilter, setStatusFilter] = useState<'Semua' | MemberStatus>('Semua');
  const [presenceFilter, setPresenceFilter] = useState<'Semua' | 'Online' | 'Offline'>('Semua');
  const [livePresenceEntries, setLivePresenceEntries] = useState<LivePresenceItem[]>([]);
  const [livePresenceAvailable, setLivePresenceAvailable] = useState(false);
  const [accessLogs, setAccessLogs] = useState<AccessLogRecord[]>([]);
  const [presenceLoading, setPresenceLoading] = useState(false);
  const [presenceLoadedOnce, setPresenceLoadedOnce] = useState(false);
  const [presenceError, setPresenceError] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [paymentTab, setPaymentTab] = useState<'Menunggu' | 'Semua'>('Menunggu');
  const [proofPreview, setProofPreview] = useState<PaymentSubmission | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [uploadResultNotice, setUploadResultNotice] = useState('');
  const [editing, setEditing] = useState<MemberRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MemberRecord | null>(null);
  const [deletePaymentTarget, setDeletePaymentTarget] = useState<PaymentSubmission | null>(null);
  const [dedupConfirmOpen, setDedupConfirmOpen] = useState(false);
  const [ktaTarget, setKtaTarget] = useState<MemberRecord | null>(null);
  const [formData, setFormData] = useState<Omit<MemberRecord, 'id'>>(EMPTY_FORM);

  const loadPresenceLogs = useCallback(async () => {
    if (!canEdit) return;
    setPresenceLoading(true);
    try {
      let authHeaderToken = adminSessionToken || '';
      if (!authHeaderToken && auth.currentUser) {
        try {
          authHeaderToken = await auth.currentUser.getIdToken();
        } catch {
          authHeaderToken = '';
        }
      }
      const headers: Record<string, string> = authHeaderToken
        ? { Authorization: `Bearer ${authHeaderToken}` }
        : {};

      const [presenceOutcome, logsOutcome] = await Promise.all([
        fetch('/api/presence/list', {
          cache: 'no-store',
          credentials: 'include',
          headers,
        })
          .then(async (r) => {
            const ct = r.headers.get('content-type') || '';
            const data = ct.includes('application/json')
              ? ((await r.json()) as { ok?: boolean; entries?: LivePresenceItem[] })
              : null;
            return r.ok && data?.ok && Array.isArray(data.entries)
              ? data.entries
              : null;
          })
          .catch(() => null),
        fetch('/api/access-logs?limit=500', {
          cache: 'no-store',
          credentials: 'include',
          headers,
        })
          .then(async (r) => {
            const ct = r.headers.get('content-type') || '';
            const data = ct.includes('application/json')
              ? ((await r.json()) as { ok?: boolean; logs?: AccessLogRecord[] })
              : null;
            return r.ok && data?.ok && Array.isArray(data.logs) ? data.logs : null;
          })
          .catch(() => null),
      ]);

      if (presenceOutcome !== null) {
        setLivePresenceEntries(presenceOutcome);
        setLivePresenceAvailable(true);
      } else {
        setLivePresenceAvailable(false);
      }

      if (logsOutcome !== null) {
        setAccessLogs(logsOutcome);
      }

      if (presenceOutcome === null && logsOutcome === null) {
        setPresenceError(true);
        return;
      }
      setPresenceError(false);
      setPresenceLoadedOnce(true);
      setNowTick(Date.now());
    } catch {
      setPresenceError(true);
    } finally {
      setPresenceLoading(false);
    }
  }, [canEdit, adminSessionToken]);

  useEffect(() => {
    if (!canEdit) {
      setLivePresenceEntries([]);
      setLivePresenceAvailable(false);
      setAccessLogs([]);
      setPresenceLoadedOnce(false);
      setPresenceError(false);
      setPresenceFilter('Semua');
      return;
    }
    void loadPresenceLogs();

    let lastFetchedAt = Date.now();
    const onRealtimeLog = (evt: Event) => {
      const custom = evt as CustomEvent<AccessLogRecord>;
      const entry = custom.detail;
      if (!entry?.id) return;
      if (entry.eventType === 'KEAMANAN') return;
      setAccessLogs((prev) => {
        if (prev.some((item) => item.id === entry.id)) return prev;
        return [entry, ...prev].slice(0, 600);
      });
      setNowTick(Date.now());
    };
    const onReturn = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      setNowTick(now);
      if (now - lastFetchedAt < 15_000) return;
      lastFetchedAt = now;
      void loadPresenceLogs();
    };
    const intervalId = window.setInterval(() => {
      const now = Date.now();
      setNowTick(now);
      if (document.visibilityState === 'visible' && now - lastFetchedAt >= 30_000) {
        lastFetchedAt = now;
        void loadPresenceLogs();
      }
    }, 30_000);

    window.addEventListener('sisma:access-log-created', onRealtimeLog);
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('sisma:access-log-created', onRealtimeLog);
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [canEdit, loadPresenceLogs]);

  const livePresenceMaps = useMemo(() => {
    const byEmail = new Map<string, LivePresenceItem>();
    const byName = new Map<string, LivePresenceItem>();
    if (!canEdit) return { byEmail, byName };
    for (const item of livePresenceEntries) {
      const emailNorm = (item.email || '').trim().toLowerCase();
      if (emailNorm && !isPlaceholderMemberEmail(emailNorm)) {
        const prev = byEmail.get(emailNorm);
        if (!prev || item.lastSeenAt >= prev.lastSeenAt) byEmail.set(emailNorm, item);
      }
      const nameNorm = normalizeMemberMatchName(item.name || '');
      if (nameNorm) {
        const prev = byName.get(nameNorm);
        if (!prev || item.lastSeenAt >= prev.lastSeenAt) byName.set(nameNorm, item);
      }
    }
    return { byEmail, byName };
  }, [livePresenceEntries, canEdit]);

  const presenceMaps = useMemo(() => {
    const byEmail = new Map<string, MemberPresenceEntry>();
    const byName = new Map<string, MemberPresenceEntry>();
    if (!canEdit) return { byEmail, byName };

    const updateEntry = (
      map: Map<string, MemberPresenceEntry>,
      key: string,
      ts: number,
      eventType: AccessLogRecord['eventType']
    ) => {
      if (!key) return;
      const existing = map.get(key);
      const isActivity = eventType !== 'KELUAR';
      if (!existing) {
        map.set(key, {
          latestAt: ts,
          latestEventType: eventType,
          lastActiveAt: isActivity ? ts : 0,
        });
        return;
      }
      if (ts >= existing.latestAt) {
        existing.latestAt = ts;
        existing.latestEventType = eventType;
      }
      if (isActivity && ts > existing.lastActiveAt) {
        existing.lastActiveAt = ts;
      }
    };

    for (const item of accessLogs) {
      if (
        item.eventType !== 'MASUK' &&
        item.eventType !== 'KELUAR' &&
        item.eventType !== 'KUNJUNGAN' &&
        item.eventType !== 'AKTIVITAS'
      ) {
        continue;
      }
      const ts = Date.parse(item.timestamp);
      if (!Number.isFinite(ts) || ts <= 0) continue;

      const emailNorm = (item.userEmail || '').trim().toLowerCase();
      if (emailNorm && !isPlaceholderMemberEmail(emailNorm)) {
        updateEntry(byEmail, emailNorm, ts, item.eventType);
      }
      const nameNorm = normalizeMemberMatchName(item.userName || '');
      if (nameNorm) {
        updateEntry(byName, nameNorm, ts, item.eventType);
      }
    }

    return { byEmail, byName };
  }, [accessLogs, canEdit]);

  const resolveRegisteredEmailForMember = useCallback(
    (m: MemberRecord): string => {
      const memberId = m.id.trim();
      const currEmail = (m.email || '').trim().toLowerCase();
      const normName = normalizeMemberMatchName(m.name);

      const matchedAccount =
        registeredAccounts.find((acc) => acc.memberId?.trim() === memberId) ??
        (!isPlaceholderMemberEmail(currEmail)
          ? registeredAccounts.find((acc) => acc.email.trim().toLowerCase() === currEmail)
          : undefined) ??
        (normName
          ? registeredAccounts.find(
              (acc) => normalizeMemberMatchName(acc.memberName) === normName
            )
          : undefined);

      if (matchedAccount?.email && !isPlaceholderMemberEmail(matchedAccount.email)) {
        return matchedAccount.email.trim().toLowerCase();
      }
      if (!isPlaceholderMemberEmail(currEmail)) {
        return currEmail;
      }
      return '';
    },
    [registeredAccounts]
  );

  const getMemberPresence = useCallback(
    (m: MemberRecord): MemberPresenceDisplay => {
      if (!canEdit) return { state: 'offline', detail: '' };

      const activeEmail = resolveRegisteredEmailForMember(m);
      const rawEmail = (m.email || '').trim().toLowerCase();
      const normName = normalizeMemberMatchName(m.name);
      const viewerEmail = currentUserEmail.trim().toLowerCase();
      const viewerName = normalizeMemberMatchName(currentUserName);

      if (
        (viewerEmail && !isPlaceholderMemberEmail(viewerEmail) && activeEmail === viewerEmail) ||
        (viewerEmail && !isPlaceholderMemberEmail(viewerEmail) && rawEmail === viewerEmail) ||
        (viewerName && normName && normName === viewerName)
      ) {
        return { state: 'online', detail: 'Sedang buka aplikasi' };
      }

      if (!presenceLoadedOnce && presenceLoading) {
        return { state: 'loading', detail: 'Memuat...' };
      }
      if (!presenceLoadedOnce && presenceError) {
        return { state: 'error', detail: 'Tidak tersedia' };
      }

      const emailEntry =
        (activeEmail ? presenceMaps.byEmail.get(activeEmail) : undefined) ??
        (!isPlaceholderMemberEmail(rawEmail) ? presenceMaps.byEmail.get(rawEmail) : undefined);
      const nameEntry = normName ? presenceMaps.byName.get(normName) : undefined;

      let chosenLog: MemberPresenceEntry | undefined;
      if (emailEntry && nameEntry) {
        chosenLog = emailEntry.latestAt >= nameEntry.latestAt ? emailEntry : nameEntry;
      } else {
        chosenLog = emailEntry || nameEntry;
      }

      if (livePresenceAvailable) {
        const liveEmail =
          (activeEmail ? livePresenceMaps.byEmail.get(activeEmail) : undefined) ??
          (!isPlaceholderMemberEmail(rawEmail) ? livePresenceMaps.byEmail.get(rawEmail) : undefined);
        const liveName = normName ? livePresenceMaps.byName.get(normName) : undefined;
        let chosenLive: LivePresenceItem | undefined;
        if (liveEmail && liveName) {
          chosenLive = liveEmail.lastSeenAt >= liveName.lastSeenAt ? liveEmail : liveName;
        } else {
          chosenLive = liveEmail || liveName;
        }

        if (chosenLive) {
          const logLogoutNewer =
            chosenLog &&
            chosenLog.latestEventType === 'KELUAR' &&
            chosenLog.latestAt > chosenLive.lastSeenAt;
          const isOnline =
            !logLogoutNewer &&
            chosenLive.status !== 'offline' &&
            nowTick - chosenLive.lastSeenAt <= ONLINE_HEARTBEAT_WINDOW_MS;
          if (isOnline) {
            return {
              state: 'online',
              detail:
                nowTick - chosenLive.lastSeenAt < 60_000
                  ? 'Sedang buka aplikasi'
                  : `Aktif ${formatPresenceRelative(chosenLive.lastSeenAt, nowTick)}`,
            };
          }
          const refTs =
            chosenLog && chosenLog.lastActiveAt > chosenLive.lastSeenAt
              ? chosenLog.lastActiveAt
              : chosenLive.lastSeenAt;
          const suffix =
            logLogoutNewer || chosenLive.status === 'offline' ? 'Keluar · ' : '';
          return {
            state: 'offline',
            detail: `${suffix}${formatPresenceRelative(refTs, nowTick)}`,
          };
        }

        if (!chosenLog) {
          return { state: 'offline', detail: 'Belum pernah aktif' };
        }
        const refTs = chosenLog.lastActiveAt > 0 ? chosenLog.lastActiveAt : chosenLog.latestAt;
        const suffix = chosenLog.latestEventType === 'KELUAR' ? 'Keluar · ' : '';
        return {
          state: 'offline',
          detail: `${suffix}${formatPresenceRelative(refTs, nowTick)}`,
        };
      }

      if (!chosenLog) {
        return { state: 'offline', detail: 'Belum pernah aktif' };
      }

      const isOnline =
        chosenLog.latestEventType !== 'KELUAR' &&
        nowTick - chosenLog.latestAt <= ONLINE_LOG_FALLBACK_WINDOW_MS;

      if (isOnline) {
        return {
          state: 'online',
          detail:
            nowTick - chosenLog.latestAt < 60_000
              ? 'Sedang buka aplikasi'
              : `Aktif ${formatPresenceRelative(chosenLog.latestAt, nowTick)}`,
        };
      }

      const refTs = chosenLog.lastActiveAt > 0 ? chosenLog.lastActiveAt : chosenLog.latestAt;
      const suffix = chosenLog.latestEventType === 'KELUAR' ? 'Keluar · ' : '';
      return {
        state: 'offline',
        detail: `${suffix}${formatPresenceRelative(refTs, nowTick)}`,
      };
    },
    [
      canEdit,
      currentUserEmail,
      currentUserName,
      livePresenceAvailable,
      livePresenceMaps,
      nowTick,
      presenceError,
      presenceLoadedOnce,
      presenceLoading,
      presenceMaps,
      resolveRegisteredEmailForMember,
    ]
  );

  const presenceCounts = useMemo(() => {
    let online = 0;
    let offline = 0;
    if (!canEdit) return { online, offline };
    for (const m of members) {
      const p = getMemberPresence(m);
      if (p.state === 'online') online += 1;
      else if (p.state === 'offline') offline += 1;
    }
    return { online, offline };
  }, [canEdit, members, getMemberPresence]);

  const duplicateCount = useMemo(() => {
    const seen = new Set<string>();
    let count = 0;
    for (const m of members) {
      const key = `${m.nia.trim().toLowerCase()}||${m.name.trim().replace(/\s+/g, ' ').replace(/[.,]/g, '').toLowerCase()}`;
      if (seen.has(key)) {
        count += 1;
      } else {
        seen.add(key);
      }
    }
    return count;
  }, [members]);

  const pendingPayments = useMemo(
    () => paymentSubmissions.filter((p) => p.status === 'Menunggu'),
    [paymentSubmissions]
  );

  const visiblePayments = useMemo(
    () =>
      paymentTab === 'Menunggu' ? pendingPayments : paymentSubmissions.slice(0, 30),
    [paymentTab, pendingPayments, paymentSubmissions]
  );

  const findLinkedMember = (sub: PaymentSubmission) => {
    const emailNorm = sub.memberEmail?.trim().toLowerCase() || '';
    const nameNorm = sub.memberName.trim().toLowerCase();
    return (
      members.find((m) => sub.memberId && m.id === sub.memberId) ||
      (emailNorm
        ? members.find((m) => m.email.trim().toLowerCase() === emailNorm)
        : undefined) ||
      members.find((m) => m.name.trim().toLowerCase() === nameNorm) ||
      null
    );
  };

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members.filter((m) => {
      const matchesDiv = divisionFilter === 'Semua' || m.division === divisionFilter;
      const matchesStatus = statusFilter === 'Semua' || m.status === statusFilter;
      const matchesPresence =
        !canEdit ||
        presenceFilter === 'Semua' ||
        (presenceFilter === 'Online' && getMemberPresence(m).state === 'online') ||
        (presenceFilter === 'Offline' && getMemberPresence(m).state === 'offline');
      const resolvedEmail = (m.email || '').trim().toLowerCase();
      const matchesQuery =
        !q ||
        m.name.toLowerCase().includes(q) ||
        m.nia.toLowerCase().includes(q) ||
        m.position.toLowerCase().includes(q) ||
        m.division.toLowerCase().includes(q) ||
        (canEdit && resolvedEmail && resolvedEmail.includes(q)) ||
        (canEdit &&
          registeredAccounts.some(
            (acc) =>
              acc.email.toLowerCase().includes(q) &&
              (acc.memberId?.trim() === m.id.trim() ||
                normalizeMemberMatchName(acc.memberName) === normalizeMemberMatchName(m.name))
          ));
      return matchesDiv && matchesStatus && matchesPresence && matchesQuery;
    });
  }, [
    members,
    searchQuery,
    divisionFilter,
    statusFilter,
    presenceFilter,
    canEdit,
    registeredAccounts,
    getMemberPresence,
  ]);

  const openCreate = () => {
    setEditing(null);
    setFormData({
      ...EMPTY_FORM,
      joinedAt: toLocalIsoDate(),
      nia: `2026.01.${String(members.length + 10).padStart(3, '0')}`,
    });
    setModalOpen(true);
  };

  const openEdit = (m: MemberRecord) => {
    setEditing(m);
    setFormData({
      nia: m.nia,
      name: m.name,
      division: m.division,
      position: m.position,
      phone: m.phone,
      email: resolveRegisteredEmailForMember(m),
      joinedAt: m.joinedAt,
      status: m.status,
      arrearsAmount: m.arrearsAmount ?? 0,
      arrearsNote: m.arrearsNote ?? '',
    });
    setModalOpen(true);
  };

  useEffect(() => {
    if (!modalOpen || !editing) return;
    const latestMember = members.find((m) => m.id === editing.id) ?? editing;
    const resolved = resolveRegisteredEmailForMember(latestMember);
    setFormData((prev) => (prev.email === resolved ? prev : { ...prev, email: resolved }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalOpen, editing, members, registeredAccounts]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim() || !formData.nia.trim()) return;
    const sanitizedEmail = isPlaceholderMemberEmail(formData.email)
      ? ''
      : formData.email.trim().toLowerCase();
    const payload = {
      ...formData,
      email: sanitizedEmail,
    };
    if (editing) {
      onUpdate({ ...payload, id: editing.id });
    } else {
      onAdd(payload);
    }
    setModalOpen(false);
  };

  const downloadTemplate = () => {
    const csvContent = 'Nama Lengkap,Jabatan,Kontak\nAhmad Zaini,Sekretaris Majlis,081234567890\nSiti Aminah,Anggota Majlis,085299887766';
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'template_upload_anggota.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExcelUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setUploadResultNotice('Ukuran file terlalu besar (maksimal 5 MB).');
      e.target.value = '';
      return;
    }

    const processRows = (rawRows: string[][]) => {
      const cleanRows = rawRows.filter((cols) => cols.some((c) => c.trim().length > 0));
      if (cleanRows.length < 2) {
        setUploadResultNotice('File kosong atau format tidak valid.');
        return;
      }

      const today = toLocalIsoDate();
      const year = today.slice(0, 4);
      const usedNias = new Set(members.map((m) => m.nia.trim().toLowerCase()));
      let seq = members.length + 1;
      const batchItems: Omit<MemberRecord, 'id'>[] = [];

      for (let i = 1; i < cleanRows.length; i++) {
        const cols = cleanRows[i];
        const name = (cols[0] || '').trim();
        const position = (cols[1] || '').trim() || 'Anggota Majlis';
        const phone = (cols[2] || '').trim() || '-';

        if (name) {
          let nia = `HF.${year}.${String(seq).padStart(3, '0')}`;
          while (usedNias.has(nia.toLowerCase())) {
            seq += 1;
            nia = `HF.${year}.${String(seq).padStart(3, '0')}`;
          }
          usedNias.add(nia.toLowerCase());
          seq += 1;

          batchItems.push({
            nia,
            name,
            division: 'Pengurus Inti',
            position,
            phone,
            email: '',
            joinedAt: today,
            status: 'Aktif',
            arrearsAmount: 0,
            arrearsNote: '',
          });
        }
      }

      if (batchItems.length === 0) {
        setUploadResultNotice('Tidak ada baris data anggota yang valid ditemukan.');
        return;
      }

      if (onAddBatch) {
        onAddBatch(batchItems);
      } else {
        for (const item of batchItems) {
          onAdd(item);
        }
      }

      setUploadResultNotice(`Berhasil mengimpor ${batchItems.length} data anggota baru.`);
      window.setTimeout(() => {
        setUploadResultNotice('');
        setUploadModalOpen(false);
      }, 1500);
    };

    const lowerName = file.name.toLowerCase();
    const isSpreadsheet = lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls');

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        if (isSpreadsheet) {
          const buffer = event.target?.result;
          if (!(buffer instanceof ArrayBuffer)) {
            setUploadResultNotice('Gagal membaca isi file Excel.');
            return;
          }
          const workbook = XLSX.read(buffer, { type: 'array' });
          const firstSheetName = workbook.SheetNames[0];
          const firstSheet = firstSheetName ? workbook.Sheets[firstSheetName] : undefined;
          if (!firstSheet) {
            setUploadResultNotice('Sheet Excel tidak ditemukan atau kosong.');
            return;
          }
          const matrix = XLSX.utils.sheet_to_json<unknown[]>(firstSheet, {
            header: 1,
            raw: false,
            defval: '',
          });
          const rows = matrix.map((row) =>
            Array.isArray(row) ? row.map((cell) => String(cell ?? '').trim()) : []
          );
          processRows(rows);
          return;
        }

        const text = typeof event.target?.result === 'string' ? event.target.result : '';
        if (!text) return;
        const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        if (lines.length < 2) {
          setUploadResultNotice('File kosong atau format tidak valid.');
          return;
        }
        const headerLine = lines[0];
        const detectDelimiter = (sample: string): ',' | ';' => {
          let inQuotes = false;
          let commas = 0;
          let semicolons = 0;
          for (let idx = 0; idx < sample.length; idx++) {
            const ch = sample[idx];
            if (ch === '"') {
              if (inQuotes && sample[idx + 1] === '"') {
                idx += 1;
              } else {
                inQuotes = !inQuotes;
              }
            } else if (!inQuotes) {
              if (ch === ',') commas += 1;
              else if (ch === ';') semicolons += 1;
            }
          }
          return semicolons > commas ? ';' : ',';
        };
        const delimiter = detectDelimiter(headerLine);
        const parseCsvLine = (line: string): string[] => {
          const result: string[] = [];
          let current = '';
          let inQuotes = false;
          for (let idx = 0; idx < line.length; idx++) {
            const ch = line[idx];
            if (ch === '"') {
              if (inQuotes && line[idx + 1] === '"') {
                current += '"';
                idx += 1;
              } else {
                inQuotes = !inQuotes;
              }
            } else if (ch === delimiter && !inQuotes) {
              result.push(current.trim());
              current = '';
            } else {
              current += ch;
            }
          }
          result.push(current.trim());
          return result;
        };
        processRows(lines.map(parseCsvLine));
      } catch {
        setUploadResultNotice('Format file tidak dapat dibaca. Pastikan file .csv, .xlsx, atau .xls valid.');
      }
    };

    if (isSpreadsheet) {
      reader.readAsArrayBuffer(file);
    } else {
      reader.readAsText(file);
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-4">
      {canEdit && paymentSubmissions.length > 0 && (
        <section className="no-print bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 bg-sky-50/50">
            <div className="flex items-center gap-2 min-w-0">
              <QrCode className="w-4 h-4 text-[#1277c9] shrink-0" />
              <h2 className="text-sm font-semibold text-[#222d32] truncate">
                Verifikasi Pembayaran QRIS
              </h2>
              {pendingPayments.length > 0 && (
                <span className="px-2 py-0.5 text-[11px] font-bold bg-[#1277c9] text-white rounded-sm tabular-nums">
                  {pendingPayments.length} Menunggu
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 p-0.5 bg-white border border-slate-200 rounded-sm">
              <button
                type="button"
                onClick={() => setPaymentTab('Menunggu')}
                className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors ${
                  paymentTab === 'Menunggu'
                    ? 'bg-[#1277c9] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Menunggu ({pendingPayments.length})
              </button>
              <button
                type="button"
                onClick={() => setPaymentTab('Semua')}
                className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors ${
                  paymentTab === 'Semua'
                    ? 'bg-[#1277c9] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Semua ({paymentSubmissions.length})
              </button>
            </div>
          </div>

          {visiblePayments.length === 0 ? (
            <p className="px-4 py-5 text-xs text-slate-500 text-center">
              Tidak ada konfirmasi pembayaran QRIS yang menunggu verifikasi.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {visiblePayments.map((sub) => {
                const linked = findLinkedMember(sub);
                const currentArrears = Math.max(0, linked?.arrearsAmount ?? 0);
                const nextArrears = Math.max(0, currentArrears - sub.amount);
                const submittedDate = new Date(sub.submittedAt);
                const submittedLabel = Number.isNaN(submittedDate.getTime())
                  ? '-'
                  : submittedDate.toLocaleString('id-ID', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    });

                return (
                  <div
                    key={sub.id}
                    className="px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-[#222d32]">
                          {sub.memberName}
                        </span>
                        <span className="text-sm font-bold text-[#1277c9] tabular-nums">
                          {formatRupiah(sub.amount)}
                        </span>
                        {sub.status === 'Menunggu' && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700">
                            <Clock className="w-3.5 h-3.5" />
                            Menunggu
                          </span>
                        )}
                        {sub.status === 'Disetujui' && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#008d4c]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Disetujui
                          </span>
                        )}
                        {sub.status === 'Ditolak' && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#dd4b39]">
                            <XCircle className="w-3.5 h-3.5" />
                            Ditolak
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                        <span>{submittedLabel}</span>
                        {sub.status === 'Menunggu' && linked && (
                          <span className="tabular-nums">
                            Tunggakan: <strong className="text-slate-700">{formatRupiah(currentArrears)}</strong>{' '}
                            &rarr; <strong className="text-[#008d4c]">{formatRupiah(nextArrears)}</strong>
                          </span>
                        )}
                        {sub.status === 'Menunggu' && !linked && (
                          <span className="text-amber-700">
                            Nama belum terhubung ke data anggota
                          </span>
                        )}
                        {sub.status === 'Disetujui' &&
                          typeof sub.remainingArrears === 'number' && (
                            <span className="text-[#008d4c] tabular-nums">
                              Sisa tunggakan: {formatRupiah(sub.remainingArrears)}
                            </span>
                          )}
                      </div>

                      {sub.note && (
                        <p className="mt-1 text-xs text-slate-600">{sub.note}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {sub.proofDataUrl && (
                        <button
                          type="button"
                          onClick={() => setProofPreview(sub)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Bukti</span>
                        </button>
                      )}

                      {sub.status === 'Menunggu' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => onApprovePayment?.(sub.id, reviewerName)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm transition-colors"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Setujui</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onRejectPayment?.(sub.id, reviewerName)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#dd4b39] bg-red-50 hover:bg-red-100 border border-red-200 rounded-sm transition-colors"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Tolak</span>
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setDeletePaymentTarget(sub)}
                          aria-label="Hapus riwayat pembayaran"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#dd4b39] bg-red-50 hover:bg-red-100 border border-red-200 rounded-sm transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Hapus</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 px-4 py-3.5 border-b border-slate-200">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-sm">
              {(['Semua', 'Aktif', 'Cuti', 'Alumni'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === st
                      ? 'bg-white text-[#222d32] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <select
              value={divisionFilter}
              onChange={(e) => setDivisionFilter(e.target.value)}
              aria-label="Filter divisi"
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
            >
              <option value="Semua">Semua Divisi</option>
              {ORGANIZATION_DIVISIONS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>

            {canEdit && (
              <div className="inline-flex items-center gap-1.5">
                <select
                  value={presenceFilter}
                  onChange={(e) =>
                    setPresenceFilter(e.target.value as 'Semua' | 'Online' | 'Offline')
                  }
                  aria-label="Filter status online atau offline aplikasi"
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                >
                  <option value="Semua">Semua Status App</option>
                  <option value="Online">Online ({presenceCounts.online})</option>
                  <option value="Offline">Offline ({presenceCounts.offline})</option>
                </select>
                <button
                  type="button"
                  onClick={() => void loadPresenceLogs()}
                  disabled={presenceLoading}
                  title="Perbarui status online/offline aplikasi"
                  aria-label="Perbarui status online/offline aplikasi"
                  className="p-1.5 text-slate-600 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 border border-slate-300 rounded-sm transition-colors cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${presenceLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center border border-slate-300 rounded-sm overflow-hidden bg-white focus-within:border-[#1277c9]">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama, NIA, jabatan..."
                aria-label="Cari anggota"
                className="w-48 sm:w-56 px-3 py-1.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
              />
              <span className="px-2.5 py-1.5 bg-slate-100 text-slate-500 border-l border-slate-300">
                <Search className="w-4 h-4" />
              </span>
            </div>

            {canEdit && (
              <div className="flex flex-wrap items-center gap-2">
                {duplicateCount > 0 && onDeduplicate && (
                  <button
                    type="button"
                    onClick={() => setDedupConfirmOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#dd4b39] hover:bg-[#c63e2d] rounded-sm transition-colors whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Hapus Duplikat ({duplicateCount})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setUploadResultNotice('');
                    setUploadModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm transition-colors whitespace-nowrap shrink-0"
                >
                  <Upload className="w-4 h-4" />
                  <span>Upload Anggota</span>
                </button>
                <button
                  type="button"
                  onClick={openCreate}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm transition-colors whitespace-nowrap shrink-0"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Tambah Anggota</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {!canEdit && (
          <div className="px-4 py-2.5 bg-sky-50 border-b border-sky-100 text-xs text-[#0e62a8]">
            Mode Lihat Saja (Akun Anggota) — hanya Pengurus yang dapat menambah atau mengubah data anggota.
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-[#222d32]">
                <th className="py-2.5 px-4 whitespace-nowrap">NIA</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Nama Lengkap</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Jabatan</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                {canEdit && (
                  <th className="py-2.5 px-4 whitespace-nowrap">Status Aplikasi</th>
                )}
                <th className="py-2.5 px-4 text-center whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={canEdit ? 6 : 5} className="py-12 px-4 text-center">
                    <p className="text-slate-600 font-medium">
                      Data anggota tidak ditemukan.
                    </p>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={openCreate}
                        className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm"
                      >
                        <UserPlus className="w-4 h-4" />
                        <span>Daftarkan Anggota Baru</span>
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filtered.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/90 transition-colors">
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {m.nia}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-800 whitespace-nowrap">
                      <div>{m.name}</div>
                      {canEdit && (() => {
                        const activeEmail = resolveRegisteredEmailForMember(m);
                        return activeEmail ? (
                          <div className="text-[11px] font-normal text-emerald-700 truncate max-w-[240px]">
                            {activeEmail}
                          </div>
                        ) : null;
                      })()}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                      {m.position}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <MemberStatusText status={m.status} />
                    </td>
                    {canEdit && (() => {
                      const presence = getMemberPresence(m);
                      return (
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          {presence.state === 'online' ? (
                            <div>
                              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                                <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                                <span>Online</span>
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {presence.detail}
                              </div>
                            </div>
                          ) : presence.state === 'loading' ? (
                            <span className="text-xs text-slate-400">Memuat...</span>
                          ) : presence.state === 'error' ? (
                            <span
                              className="text-xs text-slate-400"
                              title="Gagal memuat status online/offline aplikasi dari server"
                            >
                              Tidak tersedia
                            </span>
                          ) : (
                            <div>
                              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                                <span className="w-2 h-2 rounded-full bg-slate-300 shrink-0" />
                                <span>Offline</span>
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {presence.detail}
                              </div>
                            </div>
                          )}
                        </td>
                      );
                    })()}
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setKtaTarget(m)}
                          title="Lihat KTA Digital"
                          aria-label={`Lihat KTA Digital ${m.name}`}
                          className="p-1.5 rounded-sm bg-[#1277c9] hover:bg-[#0e62a8] text-white transition-colors cursor-pointer"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                        </button>
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEdit(m)}
                              title="Edit"
                              aria-label={`Edit ${m.name}`}
                              className="p-1.5 rounded-sm bg-[#f39c12] hover:bg-[#d9870a] text-white transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(m)}
                              title="Hapus"
                              aria-label={`Hapus ${m.name}`}
                              className="p-1.5 rounded-sm bg-[#dd4b39] hover:bg-[#c63e2d] text-white transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Data Anggota' : 'Tambah Anggota Organisasi'}
      >
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nomor Induk Anggota (NIA)
              </label>
              <input
                type="text"
                value={formData.nia}
                onChange={(e) => setFormData({ ...formData, nia: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Status Keanggotaan
              </label>
              <select
                value={formData.status}
                onChange={(e) =>
                  setFormData({ ...formData, status: e.target.value as MemberStatus })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#1277c9]"
              >
                <option value="Aktif">Aktif</option>
                <option value="Cuti">Cuti</option>
                <option value="Alumni">Alumni</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nama Lengkap
            </label>
            <input
              type="text"
              value={formData.name}
              onChange={(e) =>
                setFormData({ ...formData, name: e.target.value.toUpperCase() })
              }
              autoCapitalize="characters"
              placeholder="Nama lengkap anggota"
              className="w-full px-3 py-2 text-sm uppercase placeholder:normal-case border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Jabatan
            </label>
            <input
              type="text"
              value={formData.position}
              onChange={(e) => setFormData({ ...formData, position: e.target.value })}
              placeholder="Contoh: Anggota Majlis / Sekretaris"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                No. Telepon / WhatsApp
              </label>
              <input
                type="text"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                placeholder="0812-xxxx-xxxx"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tanggal Bergabung
              </label>
              <input
                type="date"
                value={formData.joinedAt}
                onChange={(e) => setFormData({ ...formData, joinedAt: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Alamat Email
            </label>
            <input
              type="email"
              value={formData.email}
              readOnly
              placeholder="Belum register (kosong)"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-sm bg-slate-50 text-slate-700 placeholder:text-slate-400 focus:outline-none cursor-default"
            />
            <p
              className={`mt-1 text-[11px] ${
                formData.email ? 'text-emerald-700' : 'text-slate-500'
              }`}
            >
              {formData.email
                ? 'Terisi otomatis dari email aktif saat anggota/pengurus melakukan register.'
                : 'Kolom alamat email kosong sampai anggota/pengurus melakukan register.'}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tunggakan Iuran (Rp)
              </label>
              <input
                type="number"
                min={0}
                step={5000}
                value={formData.arrearsAmount ?? 0}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    arrearsAmount: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Keterangan Tunggakan
              </label>
              <input
                type="text"
                value={formData.arrearsNote ?? ''}
                onChange={(e) =>
                  setFormData({ ...formData, arrearsNote: e.target.value })
                }
                placeholder="Contoh: Iuran Kas Des 2026"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm"
            >
              {editing ? 'Simpan Perubahan' : 'Simpan Anggota'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        title="Upload Anggota via Format Excel / CSV"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          {uploadResultNotice && (
            <div className="p-3 text-xs font-semibold text-[#008d4c] bg-emerald-50 border border-emerald-200 rounded-sm">
              {uploadResultNotice}
            </div>
          )}
          <div className="p-3 bg-sky-50 border border-sky-200 rounded-sm space-y-1.5 text-xs text-slate-700">
            <p className="font-semibold text-[#222d32]">Format Kolom Excel / CSV:</p>
            <p className="font-mono text-[11px] bg-white p-2 border border-sky-100 rounded">
              Nama Lengkap, Jabatan, Kontak
            </p>
            <p className="text-slate-500">
              * Divisi dan tanggal bergabung akan diatur secara otomatis oleh sistem. Anda dapat mengunduh templat di bawah ini.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-2.5">
            <button
              type="button"
              onClick={downloadTemplate}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0e62a8] hover:bg-[#1277c9] rounded-sm transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Unduh Templat Excel (.csv)</span>
            </button>
            <label className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm transition-colors cursor-pointer whitespace-nowrap">
              <Upload className="w-4 h-4" />
              <span>Pilih &amp; Unggah File</span>
              <input
                type="file"
                accept=".csv, .xlsx, .xls"
                onChange={handleExcelUpload}
                className="hidden"
              />
            </label>
          </div>

          <div className="flex justify-end pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setUploadModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm"
            >
              Tutup
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={Boolean(proofPreview)}
        onClose={() => setProofPreview(null)}
        title={`Bukti Transfer • ${proofPreview?.memberName ?? ''}`}
        maxWidthClass="max-w-md"
      >
        {proofPreview && (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>Nominal dikonfirmasi</span>
              <span className="text-sm font-bold text-[#1277c9] tabular-nums">
                {formatRupiah(proofPreview.amount)}
              </span>
            </div>
            {proofPreview.proofDataUrl && (
              <div className="rounded-sm border border-slate-200 bg-slate-50 p-2 flex justify-center">
                <img
                  src={proofPreview.proofDataUrl}
                  alt={`Bukti transfer ${proofPreview.memberName}`}
                  className="max-h-[60vh] w-auto object-contain rounded-sm"
                />
              </div>
            )}
            {proofPreview.note && (
              <p className="text-xs text-slate-600 bg-slate-50 p-2 rounded-sm border border-slate-100">
                Catatan: {proofPreview.note}
              </p>
            )}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              {proofPreview.status === 'Menunggu' && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onRejectPayment?.(proofPreview.id, reviewerName);
                      setProofPreview(null);
                    }}
                    className="px-3 py-2 text-xs font-medium text-[#dd4b39] bg-red-50 hover:bg-red-100 border border-red-200 rounded-sm"
                  >
                    Tolak
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onApprovePayment?.(proofPreview.id, reviewerName);
                      setProofPreview(null);
                    }}
                    className="px-3.5 py-2 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm"
                  >
                    Setujui &amp; Kurangi Tunggakan
                  </button>
                </>
              )}
              {proofPreview.status === 'Disetujui' && (
                <button
                  type="button"
                  onClick={() => {
                    const target = proofPreview;
                    setProofPreview(null);
                    setDeletePaymentTarget(target);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#dd4b39] bg-red-50 hover:bg-red-100 border border-red-200 rounded-sm cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus QRIS Disetujui</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setProofPreview(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) onDelete(deleteTarget.id);
        }}
        title="Hapus Data Anggota"
        message={`Apakah Anda yakin ingin menghapus anggota "${deleteTarget?.name}" (${deleteTarget?.nia})?`}
      />

      <ConfirmModal
        isOpen={dedupConfirmOpen}
        onClose={() => setDedupConfirmOpen(false)}
        onConfirm={() => {
          onDeduplicate?.();
        }}
        title="Hapus Data Anggota Duplikat"
        message={`Ditemukan ${duplicateCount} baris anggota ganda dengan NIA dan nama yang sama persis. Hapus duplikat dan sisakan 1 data untuk masing-masing anggota?`}
      />
      <ConfirmModal
        isOpen={Boolean(deletePaymentTarget)}
        onClose={() => setDeletePaymentTarget(null)}
        onConfirm={() => {
          if (deletePaymentTarget) {
            onDeletePayment?.(deletePaymentTarget.id);
          }
        }}
        title={
          deletePaymentTarget?.status === 'Disetujui'
            ? 'Hapus QRIS Disetujui'
            : 'Hapus Riwayat Pembayaran QRIS'
        }
        message={
          deletePaymentTarget?.status === 'Disetujui'
            ? `Hapus pembayaran QRIS dari "${deletePaymentTarget.memberName}" sebesar ${formatRupiah(
                deletePaymentTarget.amount
              )}? Nominal pemasukan kas dan tunggakan terkait akan otomatis disesuaikan.`
            : `Hapus riwayat pembayaran QRIS dari "${deletePaymentTarget?.memberName}" sebesar ${formatRupiah(
                deletePaymentTarget?.amount || 0
              )}?`
        }
        confirmLabel="Ya, Hapus"
      />

      <DigitalKtaModal
        isOpen={Boolean(ktaTarget)}
        onClose={() => setKtaTarget(null)}
        member={ktaTarget}
        organizationName={organizationName}
        period={period}
        avatarUrl={ktaTarget ? getSavedUserAvatar(ktaTarget.email) || '' : ''}
      />
    </div>
  );
};
