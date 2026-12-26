import React, { useMemo, useState } from 'react';
import { Download, History, Search, ShieldCheck, UserCheck } from 'lucide-react';
import {
  AuditActionType,
  AuditLogRecord,
  AuditModuleType,
} from '../types/sisma';

interface AuditLogViewProps {
  logs: AuditLogRecord[];
}

const MODULE_OPTIONS: AuditModuleType[] = [
  'Anggota',
  'Kegiatan',
  'Keuangan & Kas',
  'Arisan',
  'Pembayaran QRIS',
  'Sekretaris',
  'Inventaris',
  'Tamu Hadir',
  'Reset Password',
  'Bantuan',
  'Sistem & Backup',
  'Profil',
];

const ACTION_OPTIONS: { value: AuditActionType; label: string }[] = [
  { value: 'CREATE', label: 'Tambah Data' },
  { value: 'UPDATE', label: 'Ubah Data' },
  { value: 'DELETE', label: 'Hapus Data' },
  { value: 'APPROVE', label: 'Setujui' },
  { value: 'REJECT', label: 'Tolak' },
  { value: 'BACKUP', label: 'Backup Data' },
  { value: 'RESTORE', label: 'Restore Data' },
  { value: 'AUTH', label: 'Autentikasi' },
];

function formatAuditTimestamp(iso: string): string {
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

function getActionDisplay(action: AuditActionType): {
  label: string;
  classes: string;
} {
  switch (action) {
    case 'CREATE':
      return {
        label: 'TAMBAH',
        classes: 'bg-emerald-50 text-[#008d4c] border-emerald-200',
      };
    case 'UPDATE':
      return {
        label: 'UBAH',
        classes: 'bg-sky-50 text-[#0e62a8] border-sky-200',
      };
    case 'DELETE':
      return {
        label: 'HAPUS',
        classes: 'bg-red-50 text-[#dd4b39] border-red-200',
      };
    case 'APPROVE':
      return {
        label: 'SETUJUI',
        classes: 'bg-emerald-50 text-[#008d4c] border-emerald-200',
      };
    case 'REJECT':
      return {
        label: 'TOLAK',
        classes: 'bg-amber-50 text-[#b45309] border-amber-200',
      };
    case 'BACKUP':
      return {
        label: 'BACKUP',
        classes: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      };
    case 'RESTORE':
      return {
        label: 'RESTORE',
        classes: 'bg-purple-50 text-purple-700 border-purple-200',
      };
    case 'AUTH':
    default:
      return {
        label: 'AKSES',
        classes: 'bg-slate-100 text-slate-700 border-slate-200',
      };
  }
}

function escapeCsvCell(value: string): string {
  const safe = String(value ?? '').replace(/"/g, '""');
  return `"${safe}"`;
}

export const AuditLogView: React.FC<AuditLogViewProps> = ({ logs }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [moduleFilter, setModuleFilter] = useState<'Semua' | AuditModuleType>('Semua');
  const [actionFilter, setActionFilter] = useState<'Semua' | AuditActionType>('Semua');
  const [showAll, setShowAll] = useState(false);

  const sortedLogs = useMemo(() => {
    return [...logs].sort((a, b) =>
      String(b.timestamp || '').localeCompare(String(a.timestamp || ''))
    );
  }, [logs]);

  const summary = useMemo(() => {
    const now = new Date();
    const todayPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
    let todayCount = 0;
    let criticalCount = 0;
    const actors = new Set<string>();

    for (const log of sortedLogs) {
      if (log.timestamp && log.timestamp.startsWith(todayPrefix)) {
        todayCount += 1;
      }
      if (
        log.action === 'DELETE' ||
        log.action === 'APPROVE' ||
        log.action === 'REJECT' ||
        log.action === 'RESTORE' ||
        log.action === 'BACKUP'
      ) {
        criticalCount += 1;
      }
      if (log.actorName?.trim()) {
        actors.add(log.actorName.trim().toLowerCase());
      }
    }

    return {
      total: sortedLogs.length,
      todayCount,
      distinctActors: actors.size,
      criticalCount,
    };
  }, [sortedLogs]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedLogs.filter((log) => {
      if (moduleFilter !== 'Semua' && log.module !== moduleFilter) return false;
      if (actionFilter !== 'Semua' && log.action !== actionFilter) return false;
      if (!q) return true;
      return (
        log.summary.toLowerCase().includes(q) ||
        log.actorName.toLowerCase().includes(q) ||
        log.actorRole.toLowerCase().includes(q) ||
        (log.targetName || '').toLowerCase().includes(q) ||
        log.module.toLowerCase().includes(q)
      );
    });
  }, [sortedLogs, searchQuery, moduleFilter, actionFilter]);

  const displayedLogs = useMemo(
    () => (showAll ? filteredLogs : filteredLogs.slice(0, 120)),
    [filteredLogs, showAll]
  );

  const handleExportCsv = () => {
    const headers = [
      'Waktu',
      'Nama Pengurus',
      'Jabatan / Peran',
      'Email',
      'Aksi',
      'Modul',
      'Target',
      'Keterangan',
    ];
    const rows = filteredLogs.map((log) =>
      [
        escapeCsvCell(formatAuditTimestamp(log.timestamp)),
        escapeCsvCell(log.actorName),
        escapeCsvCell(log.actorRole),
        escapeCsvCell(log.actorEmail || '-'),
        escapeCsvCell(log.action),
        escapeCsvCell(log.module),
        escapeCsvCell(log.targetName || '-'),
        escapeCsvCell(log.summary),
      ].join(',')
    );
    const csvContent = `\uFEFF${headers.map(escapeCsvCell).join(',')}\n${rows.join('\n')}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const now = new Date();
    const dateSlug = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
    link.href = url;
    link.download = `jejak-audit-sisma-${dateSlug}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Ringkasan KPI Audit Trail */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-slate-200/90 rounded-sm p-4 shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Total Log Tercatat</span>
            <History className="w-4 h-4 text-[#1277c9] shrink-0" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#222d32] font-mono tabular-nums">
            {summary.total}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Rekam aktivitas permanen</p>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-sm p-4 shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Aktivitas Hari Ini</span>
            <ShieldCheck className="w-4 h-4 text-[#00a65a] shrink-0" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#222d32] font-mono tabular-nums">
            {summary.todayCount}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Tercatat pada tanggal ini</p>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-sm p-4 shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Pengurus Tercatat</span>
            <UserCheck className="w-4 h-4 text-[#0e62a8] shrink-0" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#222d32] font-mono tabular-nums">
            {summary.distinctActors}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Aktor aktif melakukan aksi</p>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-sm p-4 shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Aksi Penting / Verifikasi</span>
            <ShieldCheck className="w-4 h-4 text-[#d97706] shrink-0" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#222d32] font-mono tabular-nums">
            {summary.criticalCount}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Hapus, Setujui, Tolak, Backup</p>
        </div>
      </div>

      {/* Panel Log Aktivitas */}
      <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
        <div className="px-4 py-3.5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#222d32]">
              Jejak Audit &amp; Log Aktivitas Pengurus
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Catatan otomatis seluruh perubahan data, persetujuan QRIS, reset password, serta backup &amp; restore sistem.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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

        <div className="px-4 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-col md:flex-row md:items-center gap-2.5">
          <div className="flex items-center border border-slate-300 rounded-sm overflow-hidden bg-white focus-within:border-[#1277c9] flex-1 min-w-[200px]">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama pengurus, modul, atau keterangan aksi..."
              aria-label="Cari log audit"
              className="w-full px-3 py-1.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
            />
            <span className="px-2.5 py-1.5 bg-slate-100 text-slate-500 border-l border-slate-300">
              <Search className="w-4 h-4" />
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={moduleFilter}
              onChange={(e) =>
                setModuleFilter(e.target.value as 'Semua' | AuditModuleType)
              }
              aria-label="Filter modul audit"
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
            >
              <option value="Semua">Semua Modul</option>
              {MODULE_OPTIONS.map((mod) => (
                <option key={mod} value={mod}>
                  {mod}
                </option>
              ))}
            </select>

            <select
              value={actionFilter}
              onChange={(e) =>
                setActionFilter(e.target.value as 'Semua' | AuditActionType)
              }
              aria-label="Filter jenis aksi"
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
            >
              <option value="Semua">Semua Aksi</option>
              {ACTION_OPTIONS.map((act) => (
                <option key={act.value} value={act.value}>
                  {act.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-[#222d32]">
                <th className="py-2.5 px-4 whitespace-nowrap">Waktu</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Pengurus / Aktor</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Aksi</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Modul</th>
                <th className="py-2.5 px-4">Keterangan &amp; Target</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {displayedLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 px-4 text-center">
                    <History className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm font-medium text-slate-600">
                      Belum ada catatan jejak audit yang sesuai filter.
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Setiap perubahan data oleh pengurus akan tercatat otomatis di halaman ini.
                    </p>
                  </td>
                </tr>
              ) : (
                displayedLogs.map((log) => {
                  const badge = getActionDisplay(log.action);
                  return (
                    <tr key={log.id} className="hover:bg-slate-50/80 transition-colors align-top">
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {formatAuditTimestamp(log.timestamp)}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <p className="text-xs font-semibold text-slate-800">
                          {log.actorName || 'Pengurus'}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {log.actorRole || '-'}
                        </p>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 text-[10px] font-bold tracking-wide border rounded-sm ${badge.classes}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-xs font-medium text-slate-700 whitespace-nowrap">
                        {log.module}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-700 min-w-[240px]">
                        <p className="leading-relaxed">{log.summary}</p>
                        {log.targetName && (
                          <p className="mt-0.5 text-[11px] text-slate-500 font-mono">
                            Objek: {log.targetName}
                          </p>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {filteredLogs.length > displayedLogs.length && (
          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/50 flex items-center justify-between gap-3">
            <p className="text-xs text-slate-500 tabular-nums">
              Menampilkan {displayedLogs.length} dari {filteredLogs.length} log aktivitas.
            </p>
            <button
              type="button"
              onClick={() => setShowAll(true)}
              className="px-3 py-1.5 text-xs font-medium text-[#0e62a8] bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-sm transition-colors cursor-pointer"
            >
              Tampilkan Semua ({filteredLogs.length})
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
