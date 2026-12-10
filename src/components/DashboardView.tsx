import React, { useMemo, useState } from 'react';
import {
  ArrowUpFromLine,
  BookOpen,
  CalendarPlus,
  Coins,
  Eye,
  FileSpreadsheet,
  Search,
  Users,
} from 'lucide-react';
import { ORGANIZATION_DIVISIONS } from '../data/initialData';
import {
  ActivityRecord,
  ActivityStatus,
  ArisanState,
  MemberRecord,
  NavSection,
} from '../types/sisma';
import {
  ActivityStatusText,
  formatIndonesianDate,
  formatRupiah,
  getActiveArisanMonthKey,
  getArisanMonthFilledCount,
  Modal,
} from './SharedUI';

interface DashboardViewProps {
  activities: ActivityRecord[];
  members: MemberRecord[];
  arisan: ArisanState;
  canEdit?: boolean;
  onNavigate: (section: NavSection) => void;
  onUpdateActivity: (updated: ActivityRecord) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  activities,
  members,
  arisan,
  canEdit = true,
  onNavigate,
  onUpdateActivity,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedActivity, setSelectedActivity] = useState<ActivityRecord | null>(null);

  const filteredActivities = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return activities;
    return activities.filter(
      (item) =>
        item.id.toLowerCase().includes(q) ||
        item.memberName.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.division.toLowerCase().includes(q)
    );
  }, [activities, searchQuery]);

  const divisionBreakdown = useMemo(() => {
    const total = members.length || 1;
    return ORGANIZATION_DIVISIONS.map((div) => {
      const count = members.filter((m) => m.division === div).length;
      const pct = Math.round((count / total) * 100);
      return { division: div, count, pct };
    });
  }, [members]);

  const activeArisanMonthKey = useMemo(
    () => getActiveArisanMonthKey(arisan.periodLabel),
    [arisan.periodLabel]
  );

  const arisanPaidCount = useMemo(
    () =>
      arisan.participants.filter(
        (p) => getArisanMonthFilledCount(p, activeArisanMonthKey) === 2
      ).length,
    [arisan.participants, activeArisanMonthKey]
  );

  const handleStatusChange = (nextStatus: ActivityStatus) => {
    if (!canEdit || !selectedActivity) return;
    const updated = { ...selectedActivity, status: nextStatus };
    onUpdateActivity(updated);
    setSelectedActivity(updated);
  };

  return (
    <div className="space-y-6">
      {!canEdit && (
        <div className="px-4 py-2.5 bg-sky-50 border border-sky-200 rounded-sm text-xs text-[#0c5da1]">
          Mode Lihat Saja (Akun Anggota) — Anda hanya dapat melihat informasi dasbor dan tidak dapat mengisi atau mengubah data.
        </div>
      )}

      {/* 4 Classic Info-Box KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate(NavSection.ARISAN)}
          className="group flex items-stretch bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] hover:border-[#1379cc] transition-colors text-left overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0f72c3]"
        >
          <div className="w-[68px] xl:w-[82px] bg-[#1379cc] flex items-center justify-center text-white shrink-0">
            <Coins className="w-8 h-8 xl:w-9 xl:h-9" />
          </div>
          <div className="flex-1 px-3 xl:px-4 py-3 min-w-0">
            <p className="text-xs font-medium text-slate-600 tracking-wide uppercase truncate">
              Arisan Majlis
            </p>
            <p className="mt-1 text-2xl font-bold text-[#222d32] tabular-nums">
              {arisan.participants.length}
            </p>
            <p className="mt-1 text-xs text-slate-500 truncate group-hover:text-[#0f72c3] transition-colors">
              Putaran #{arisan.currentRound} · {arisanPaidCount} setor
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate(NavSection.LAPORAN)}
          className="group flex items-stretch bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] hover:border-[#dd4b39] transition-colors text-left overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0f72c3]"
        >
          <div className="w-[68px] xl:w-[82px] bg-[#dd4b39] flex items-center justify-center text-white shrink-0">
            <FileSpreadsheet className="w-8 h-8 xl:w-9 xl:h-9" />
          </div>
          <div className="flex-1 px-3 xl:px-4 py-3 min-w-0">
            <p className="text-xs font-medium text-slate-600 tracking-wide uppercase truncate">
              Laporan
            </p>
            <p className="mt-1 text-2xl font-bold text-[#222d32] tabular-nums">
              {ORGANIZATION_DIVISIONS.length}
            </p>
            <p className="mt-1 text-xs text-slate-500 truncate group-hover:text-[#dd4b39] transition-colors">
              Divisi &amp; rekap CSV
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate(NavSection.ANGGOTA)}
          className="group flex items-stretch bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] hover:border-[#00a65a] transition-colors text-left overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0f72c3]"
        >
          <div className="w-[68px] xl:w-[82px] bg-[#00a65a] flex items-center justify-center text-white shrink-0">
            <Users className="w-8 h-8 xl:w-9 xl:h-9" />
          </div>
          <div className="flex-1 px-3 xl:px-4 py-3 min-w-0">
            <p className="text-xs font-medium text-slate-600 tracking-wide uppercase truncate">
              Anggota
            </p>
            <p className="mt-1 text-2xl font-bold text-[#222d32] tabular-nums">
              {members.length}
            </p>
            <p className="mt-1 text-xs text-slate-500 truncate group-hover:text-[#00a65a] transition-colors">
              Direktori pengurus
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate(NavSection.KEGIATAN)}
          className="group flex items-stretch bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] hover:border-[#f39c12] transition-colors text-left overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0f72c3]"
        >
          <div className="w-[68px] xl:w-[82px] bg-[#f39c12] flex items-center justify-center text-white shrink-0">
            <ArrowUpFromLine className="w-8 h-8 xl:w-9 xl:h-9" />
          </div>
          <div className="flex-1 px-3 xl:px-4 py-3 min-w-0">
            <p className="text-xs font-medium text-slate-600 tracking-wide uppercase truncate">
              Kegiatan
            </p>
            <p className="mt-1 text-2xl font-bold text-[#222d32] tabular-nums">
              {activities.length}
            </p>
            <p className="mt-1 text-xs text-slate-500 truncate group-hover:text-[#d97706] transition-colors">
              Program & agenda
            </p>
          </div>
        </button>
      </div>

      {/* Main Recent Activities Table Box */}
      <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 py-3 border-b border-slate-200">
          <h2 className="text-base font-semibold text-[#222d32]">
            Kegiatan & Agenda Terbaru
          </h2>
          <div className="flex items-center gap-2">
            <div className="flex items-center border border-slate-300 rounded-sm overflow-hidden bg-white focus-within:border-[#0f72c3]">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari..."
                aria-label="Cari kegiatan atau nama anggota"
                className="w-44 sm:w-56 px-3 py-1.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="button"
                aria-label="Cari"
                className="px-2.5 py-1.5 bg-slate-100 text-slate-600 border-l border-slate-300 hover:bg-slate-200 transition-colors"
              >
                <Search className="w-4 h-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => onNavigate(NavSection.KEGIATAN)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-sm transition-colors whitespace-nowrap shrink-0"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              <span>{canEdit ? 'Kelola' : 'Lihat'}</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-[#222d32]">
                <th className="py-2.5 px-4 whitespace-nowrap">ID</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Nama Anggota</th>
                <th className="py-2.5 px-4">Nama Kegiatan</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Divisi</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Tgl</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-4 text-center whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredActivities.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-4 text-center text-slate-500">
                    Tidak ada kegiatan yang sesuai dengan pencarian &ldquo;{searchQuery}&rdquo;.
                  </td>
                </tr>
              ) : (
                filteredActivities.slice(0, 6).map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-slate-50/90 transition-colors"
                  >
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {item.id}
                    </td>
                    <td className="py-2.5 px-4 text-slate-800 font-medium whitespace-nowrap">
                      {item.memberName}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 min-w-[240px]">
                      {item.title}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 text-xs whitespace-nowrap">
                      {item.division}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {formatIndonesianDate(item.date)}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <ActivityStatusText status={item.status} />
                    </td>
                    <td className="py-2.5 px-4 text-center whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedActivity(item)}
                        title="Lihat detail kegiatan"
                        aria-label={`Lihat detail ${item.title}`}
                        className="inline-flex items-center justify-center w-8 h-7 rounded-sm bg-[#1379cc] hover:bg-[#00a7d0] text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0f72c3]"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Secondary 2-Column Operational Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
            <h2 className="text-base font-semibold text-[#222d32]">
              Komposisi Anggota per Divisi
            </h2>
            <button
              type="button"
              onClick={() => onNavigate(NavSection.ANGGOTA)}
              className="text-xs font-medium text-[#0f72c3] hover:underline whitespace-nowrap shrink-0"
            >
              {canEdit ? 'Kelola Anggota' : 'Lihat Anggota'}
            </button>
          </div>
          <div className="p-4 space-y-3.5">
            {divisionBreakdown.map((row) => (
              <div key={row.division} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">{row.division}</span>
                  <span className="font-mono text-slate-600 tabular-nums">
                    {row.count} anggota ({row.pct}%)
                  </span>
                </div>
                <div className="w-full h-2 bg-slate-100 rounded-sm overflow-hidden">
                  <div
                    className="h-full bg-[#0f72c3] transition-all duration-300"
                    style={{ width: `${row.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
            <h2 className="text-base font-semibold text-[#222d32]">
              Status Setoran Arisan · Putaran #{arisan.currentRound}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate(NavSection.ARISAN)}
              className="text-xs font-medium text-[#0f72c3] hover:underline whitespace-nowrap shrink-0"
            >
              Lihat Arisan
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {arisan.participants.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                Belum ada peserta arisan terdaftar.
              </div>
            ) : (
              arisan.participants.slice(0, 4).map((p) => {
                const monthlyNominal = arisan.contributionAmount || 20000;
                const monthNames = [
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
                const now = new Date();
                const mIdx = monthNames.findIndex((m) =>
                  new RegExp(`\\b${m}\\b`, 'i').test(arisan.periodLabel)
                );
                const yMatch = arisan.periodLabel.match(/\b(20\d{2})\b/);
                const mKey = `${yMatch ? yMatch[1] : now.getFullYear()}-${String(
                  (mIdx >= 0 ? mIdx : now.getMonth()) + 1
                ).padStart(2, '0')}`;
                const checks = p.monthlyChecks?.[mKey];
                const filled = checks
                  ? checks.filter(Boolean).length
                  : !p.monthlyChecks && p.paid
                    ? 2
                    : 0;
                const isPaidFull = filled === 2;
                const displayNominal =
                  filled === 1 ? Math.round(monthlyNominal / 2) : monthlyNominal;

                return (
                  <div
                    key={p.id}
                    className="px-4 py-3 flex items-center justify-between gap-4 hover:bg-slate-50 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-800 truncate">
                        {p.memberName}
                      </p>
                      <p className="text-xs text-slate-500 truncate mt-0.5">
                        {p.division}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p
                        className={`text-xs font-semibold ${
                          isPaidFull ? 'text-[#008d4c]' : 'text-[#d97706]'
                        }`}
                      >
                        {isPaidFull ? 'Sudah Setor' : 'Belum Setor'}
                      </p>
                      <p className="font-mono text-xs text-slate-500 tabular-nums mt-0.5">
                        {formatRupiah(displayNominal)}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      {/* Detail Activity Modal */}
      <Modal
        isOpen={Boolean(selectedActivity)}
        onClose={() => setSelectedActivity(null)}
        title="Detail Kegiatan Organisasi"
      >
        {selectedActivity && (
          <div className="space-y-4">
            <div>
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="font-mono tabular-nums">ID {selectedActivity.id}</span>
                <span aria-hidden="true">·</span>
                <span>{selectedActivity.type}</span>
                <span aria-hidden="true">·</span>
                <span>{selectedActivity.division}</span>
              </div>
              <h3 className="mt-1 text-lg font-semibold text-[#222d32]">
                {selectedActivity.title}
              </h3>
            </div>

            <div className="grid grid-cols-2 gap-3 py-3 border-y border-slate-100 text-sm">
              <div>
                <p className="text-xs text-slate-500">Penanggung Jawab</p>
                <p className="font-medium text-slate-800 mt-0.5">
                  {selectedActivity.memberName}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Tanggal Pelaksanaan</p>
                <p className="font-mono text-slate-800 tabular-nums mt-0.5">
                  {formatIndonesianDate(selectedActivity.date)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Anggaran Terdaftar</p>
                <p className="font-mono font-medium text-slate-800 tabular-nums mt-0.5">
                  {formatRupiah(selectedActivity.budget)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Status Saat Ini</p>
                <div className="mt-1">
                  <ActivityStatusText status={selectedActivity.status} />
                </div>
              </div>
            </div>

            <div>
              <p className="text-xs text-slate-500 mb-1">Catatan Kegiatan</p>
              <p className="text-sm text-slate-700 leading-relaxed bg-slate-50 p-3 rounded-sm border border-slate-200/70">
                {selectedActivity.notes || 'Tidak ada catatan tambahan.'}
              </p>
            </div>

            {canEdit && (
              <div className="pt-2 border-t border-slate-100">
                <p className="text-xs font-medium text-slate-600 mb-2">
                  Ubah Status Kegiatan
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {(['Terjadwal', 'Berlangsung', 'Selesai'] as ActivityStatus[]).map(
                    (st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => handleStatusChange(st)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-sm border transition-colors whitespace-nowrap shrink-0 ${
                          selectedActivity.status === st
                            ? 'bg-[#0f72c3] text-white border-[#0f72c3]'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {st}
                      </button>
                    )
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedActivity(null);
                  onNavigate(NavSection.KEGIATAN);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Buka Modul Kegiatan</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedActivity(null)}
                className="px-4 py-2 text-xs font-medium text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-sm transition-colors"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
