import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  MonitorSmartphone,
  RefreshCw,
  Search,
  UserCheck,
  Users,
} from 'lucide-react';
import { auth } from '../firebase';
import { AccessLogAccountType, AccessLogRecord } from '../types/sisma';

interface LoggedInMembersCardProps {
  adminSessionToken?: string | null;
}

interface LoggedInMemberSummary {
  key: string;
  userName: string;
  userEmail: string;
  userRole: string;
  accountType: AccessLogAccountType;
  lastLoginAt: string;
  lastMethod: string;
  platform: string;
  deviceLabel: string;
  loginCount: number;
  visitCount: number;
}

function formatLoginTimestamp(iso: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

function formatRelativeLoginTime(iso: string): string {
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

export const LoggedInMembersCard: React.FC<LoggedInMembersCardProps> = ({
  adminSessionToken = null,
}) => {
  const [logs, setLogs] = useState<AccessLogRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [roleFilter, setRoleFilter] = useState<'all' | AccessLogAccountType>('all');
  const [showAll, setShowAll] = useState<boolean>(false);

  const loadLoginData = useCallback(async () => {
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

      const res = await fetch('/api/access-logs?limit=500', {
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

      if (!res.ok || !payload?.ok || !Array.isArray(payload.logs)) {
        setErrorMsg(
          payload?.error ||
            (res.status === 401
              ? 'Sesi pengurus belum terverifikasi di server. Silakan muat ulang halaman.'
              : 'Gagal memuat daftar anggota yang berhasil login.')
        );
        return;
      }

      setLogs(payload.logs);
    } catch {
      setErrorMsg('Tidak dapat terhubung ke server untuk memuat data login anggota.');
    } finally {
      setLoading(false);
    }
  }, [adminSessionToken]);

  useEffect(() => {
    void loadLoginData();
  }, [loadLoginData]);

  useEffect(() => {
    let lastFetchedAt = Date.now();
    const onRealtimeLog = (evt: Event) => {
      const custom = evt as CustomEvent<AccessLogRecord>;
      const entry = custom.detail;
      if (!entry?.id) return;
      if (entry.eventType !== 'MASUK' && entry.eventType !== 'KUNJUNGAN') return;
      setLogs((prev) => {
        if (prev.some((item) => item.id === entry.id)) return prev;
        return [entry, ...prev].slice(0, 600);
      });
    };
    const onReturn = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastFetchedAt < 15_000) return;
      lastFetchedAt = now;
      void loadLoginData();
    };
    window.addEventListener('sisma:access-log-created', onRealtimeLog);
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.removeEventListener('sisma:access-log-created', onRealtimeLog);
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [loadLoginData]);

  const memberSummaries = useMemo<LoggedInMemberSummary[]>(() => {
    const grouped = new Map<string, LoggedInMemberSummary & { hasExplicitLogin: boolean }>();
    const sorted = [...logs].sort(
      (a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0)
    );

    for (const item of sorted) {
      if (item.eventType !== 'MASUK' && item.eventType !== 'KUNJUNGAN') continue;
      const key = (item.userEmail || item.userName || item.id).trim().toLowerCase();
      if (!key) continue;

      const isLoginEvent = item.eventType === 'MASUK';
      const existing = grouped.get(key);
      if (!existing) {
        grouped.set(key, {
          key,
          userName: item.userName,
          userEmail: item.userEmail || '-',
          userRole: item.userRole,
          accountType: item.accountType,
          lastLoginAt: item.timestamp,
          lastMethod: item.method,
          platform: item.platform,
          deviceLabel: item.deviceLabel,
          loginCount: isLoginEvent ? 1 : 0,
          visitCount: isLoginEvent ? 0 : 1,
          hasExplicitLogin: isLoginEvent,
        });
        continue;
      }

      if (isLoginEvent) {
        existing.loginCount += 1;
        if (!existing.hasExplicitLogin) {
          existing.lastLoginAt = item.timestamp;
          existing.lastMethod = item.method;
          existing.hasExplicitLogin = true;
        }
      } else {
        existing.visitCount += 1;
      }
    }

    return Array.from(grouped.values())
      .map(({ hasExplicitLogin: _ignored, ...rest }) => rest)
      .sort((a, b) => (Date.parse(b.lastLoginAt) || 0) - (Date.parse(a.lastLoginAt) || 0));
  }, [logs]);

  const stats = useMemo(() => {
    const todayKey = getLocalDateKey(new Date());
    let anggotaCount = 0;
    let pengurusCount = 0;
    let todayCount = 0;

    for (const item of memberSummaries) {
      if (item.accountType === 'pengurus') pengurusCount += 1;
      else anggotaCount += 1;
      const dt = new Date(item.lastLoginAt);
      if (!Number.isNaN(dt.getTime()) && getLocalDateKey(dt) === todayKey) {
        todayCount += 1;
      }
    }

    return {
      total: memberSummaries.length,
      anggotaCount,
      pengurusCount,
      todayCount,
    };
  }, [memberSummaries]);

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return memberSummaries.filter((item) => {
      if (roleFilter !== 'all' && item.accountType !== roleFilter) return false;
      if (!q) return true;
      return (
        item.userName.toLowerCase().includes(q) ||
        item.userEmail.toLowerCase().includes(q) ||
        item.userRole.toLowerCase().includes(q) ||
        item.lastMethod.toLowerCase().includes(q) ||
        item.platform.toLowerCase().includes(q) ||
        item.deviceLabel.toLowerCase().includes(q)
      );
    });
  }, [memberSummaries, roleFilter, searchQuery]);

  const displayedMembers = useMemo(
    () => (showAll ? filteredMembers : filteredMembers.slice(0, 20)),
    [filteredMembers, showAll]
  );

  return (
    <section className="lg:col-span-3 bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-[#1277c9] shrink-0" />
            <h2 className="text-base font-semibold text-[#222d32]">
              Anggota yang Berhasil Login
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            Total {stats.total} akun ({stats.anggotaCount} Anggota · {stats.pengurusCount} Pengurus) · Aktif hari ini: {stats.todayCount}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadLoginData()}
          disabled={loading}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 border border-slate-300 rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Muat Ulang</span>
        </button>
      </div>

      <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-col md:flex-row md:items-center md:justify-between gap-2.5">
        <div className="flex items-center border border-slate-300 rounded-sm overflow-hidden bg-white focus-within:border-[#1277c9] flex-1 max-w-md">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama anggota, email, metode, atau perangkat..."
            aria-label="Cari anggota yang berhasil login"
            className="w-full px-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none"
          />
          <span className="px-2.5 py-1.5 bg-slate-100 text-slate-500 border-l border-slate-300">
            <Search className="w-3.5 h-3.5" />
          </span>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-sm self-start md:self-auto">
          <button
            type="button"
            onClick={() => setRoleFilter('all')}
            className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              roleFilter === 'all'
                ? 'bg-white text-[#222d32] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Semua ({stats.total})
          </button>
          <button
            type="button"
            onClick={() => setRoleFilter('anggota')}
            className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              roleFilter === 'anggota'
                ? 'bg-white text-[#222d32] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Anggota ({stats.anggotaCount})
          </button>
          <button
            type="button"
            onClick={() => setRoleFilter('pengurus')}
            className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              roleFilter === 'pengurus'
                ? 'bg-white text-[#222d32] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Pengurus ({stats.pengurusCount})
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="m-4 px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-sm flex items-center justify-between gap-2 text-xs text-[#dd4b39]">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadLoginData()}
            className="px-2.5 py-1 text-xs font-medium bg-white border border-red-200 rounded-sm hover:bg-red-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Coba Lagi
          </button>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-[#222d32]">
              <th className="py-2.5 px-4 whitespace-nowrap w-12">No</th>
              <th className="py-2.5 px-4 whitespace-nowrap">Nama &amp; Email</th>
              <th className="py-2.5 px-4 whitespace-nowrap">Jabatan / Peran</th>
              <th className="py-2.5 px-4 whitespace-nowrap">Login Terakhir</th>
              <th className="py-2.5 px-4 whitespace-nowrap">Metode &amp; Perangkat</th>
              <th className="py-2.5 px-4 whitespace-nowrap text-right">Masuk</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {loading && logs.length === 0 ? (
              Array.from({ length: 4 }).map((_, idx) => (
                <tr key={`skeleton-${idx}`} className="animate-pulse">
                  <td className="py-3 px-4">
                    <div className="h-3 w-5 bg-slate-200 rounded-sm" />
                  </td>
                  <td className="py-3 px-4 space-y-1.5">
                    <div className="h-3.5 w-36 bg-slate-200 rounded-sm" />
                    <div className="h-3 w-44 bg-slate-100 rounded-sm" />
                  </td>
                  <td className="py-3 px-4">
                    <div className="h-3.5 w-24 bg-slate-200 rounded-sm" />
                  </td>
                  <td className="py-3 px-4">
                    <div className="h-3.5 w-28 bg-slate-200 rounded-sm" />
                  </td>
                  <td className="py-3 px-4">
                    <div className="h-3.5 w-32 bg-slate-200 rounded-sm" />
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="h-3.5 w-8 bg-slate-200 rounded-sm ml-auto" />
                  </td>
                </tr>
              ))
            ) : displayedMembers.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 px-4 text-center">
                  <Users className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                  <p className="text-sm font-medium text-slate-600">
                    Belum ada anggota yang tercatat berhasil login
                  </p>
                  <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                    Akun anggota maupun pengurus yang masuk melalui email, Google Sign-In, atau sidik jari akan otomatis tampil di tabel ini.
                  </p>
                  <button
                    type="button"
                    onClick={() => void loadLoginData()}
                    className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0e62a8] bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-sm transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Muat Ulang Data</span>
                  </button>
                </td>
              </tr>
            ) : (
              displayedMembers.map((member, index) => {
                const relative = formatRelativeLoginTime(member.lastLoginAt);
                const totalEntries = member.loginCount > 0 ? member.loginCount : member.visitCount;
                return (
                  <tr
                    key={member.key}
                    className="hover:bg-slate-50/80 transition-colors align-middle"
                  >
                    <td className="py-2.5 px-4 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                      {index + 1}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <p className="font-semibold text-slate-800">{member.userName}</p>
                      <p className="text-[11px] font-mono text-slate-500">{member.userEmail}</p>
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <p className="font-medium text-slate-700">{member.userRole}</p>
                      <p className="text-[11px] text-slate-500">
                        {member.accountType === 'pengurus' ? 'Pengurus' : 'Anggota'}
                      </p>
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <p className="font-mono text-slate-700 tabular-nums">
                        {formatLoginTimestamp(member.lastLoginAt)}
                      </p>
                      {relative && <p className="text-[11px] text-slate-400">{relative}</p>}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <p className="font-medium text-slate-700">{member.lastMethod}</p>
                      <div className="inline-flex items-center gap-1 text-[11px] text-slate-500 mt-0.5">
                        <MonitorSmartphone className="w-3 h-3 text-slate-400 shrink-0" />
                        <span>
                          {member.platform} · {member.deviceLabel}
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono font-semibold text-[#008d4c] tabular-nums whitespace-nowrap">
                      {totalEntries}x
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {filteredMembers.length > displayedMembers.length && (
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/50 flex items-center justify-between gap-3">
          <p className="text-xs text-slate-500 tabular-nums">
            Menampilkan {displayedMembers.length} dari {filteredMembers.length} akun.
          </p>
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className="px-3 py-1.5 text-xs font-medium text-[#0e62a8] bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Tampilkan Semua ({filteredMembers.length})
          </button>
        </div>
      )}
    </section>
  );
};
