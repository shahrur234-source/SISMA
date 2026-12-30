import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpFromLine,
  ArrowUpRight,
  BookOpen,
  CalendarPlus,
  Coins,
  Eye,
  FileSpreadsheet,
  Receipt,
  Search,
  Users,
  Wallet,
} from 'lucide-react';
import { ORGANIZATION_DIVISIONS } from '../data/initialData';
import {
  ActivityRecord,
  ActivityStatus,
  ArisanParticipant,
  ArisanState,
  BendaharaUtamaRecord,
  MemberRecord,
  NavSection,
  PaymentSubmission,
} from '../types/sisma';
import {
  ActivityStatusText,
  ARISAN_START_MONTH_KEY,
  formatIndonesianDate,
  formatRupiah,
  getActiveArisanMonthKey,
  getArisanMonthFilledCount,
  getArisanParticipantTotalFilledCount,
  isManagerRole,
  Modal,
  normalizeArisanPeriodLabel,
} from './SharedUI';

interface DashboardViewProps {
  activities: ActivityRecord[];
  members: MemberRecord[];
  arisan: ArisanState;
  bendaharaUtamaRecords?: BendaharaUtamaRecord[];
  paymentSubmissions?: PaymentSubmission[];
  canEdit?: boolean;
  onNavigate: (section: NavSection) => void;
  onUpdateActivity: (updated: ActivityRecord) => void;
}

const INDONESIAN_MONTHS = [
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
] as const;

const ARISAN_AVAILABLE_YEARS = [2023, 2024, 2025, 2026, 2027, 2028, 2029, 2030];

export const DashboardView: React.FC<DashboardViewProps> = ({
  activities,
  members,
  arisan,
  bendaharaUtamaRecords = [],
  paymentSubmissions = [],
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

  const roleBreakdown = useMemo(() => {
    const total = members.length;
    let pengurusCount = 0;
    for (const m of members) {
      const pos = (m.position || '').trim().toLowerCase();
      const isPengurus =
        Boolean(pos) &&
        (isManagerRole(pos) ||
          (!/^anggota\b/.test(pos) &&
            (pos.includes('penasihat') ||
              pos.includes('sie ') ||
              pos.includes('seksi ') ||
              pos.includes('divisi') ||
              pos.includes('humas') ||
              pos.includes('dokumentasi') ||
              pos.includes('perlengkapan') ||
              pos.includes('konsumsi') ||
              pos.includes('keamanan') ||
              pos.includes('acara'))));
      if (isPengurus) {
        pengurusCount += 1;
      }
    }
    const anggotaCount = Math.max(0, total - pengurusCount);
    const denom = total || 1;
    return [
      {
        label: 'Pengurus',
        count: pengurusCount,
        pct: total > 0 ? Math.round((pengurusCount / denom) * 100) : 0,
        barColor: 'bg-[#1277c9]',
        textColor: 'text-[#0e62a8]',
      },
      {
        label: 'Anggota',
        count: anggotaCount,
        pct: total > 0 ? Math.round((anggotaCount / denom) * 100) : 0,
        barColor: 'bg-[#00a65a]',
        textColor: 'text-[#008d4c]',
      },
    ];
  }, [members]);

  const normalizedPeriodLabel = useMemo(
    () => normalizeArisanPeriodLabel(arisan.periodLabel),
    [arisan.periodLabel]
  );

  const activeArisanMonthKey = useMemo(
    () => getActiveArisanMonthKey(normalizedPeriodLabel),
    [normalizedPeriodLabel]
  );

  const [selectedArisanMonthKey, setSelectedArisanMonthKey] = useState<string>(
    activeArisanMonthKey
  );

  useEffect(() => {
    setSelectedArisanMonthKey(activeArisanMonthKey);
  }, [activeArisanMonthKey]);

  const { selectedMonthIdx, selectedYear, selectedMonthPeriodLabel } = useMemo(() => {
    const match = selectedArisanMonthKey.match(/^(\d{4})-(\d{2})$/);
    const now = new Date();
    const year = match ? parseInt(match[1], 10) : now.getFullYear();
    const monthNum = match ? parseInt(match[2], 10) : now.getMonth() + 1;
    const monthIdx = Math.min(11, Math.max(0, monthNum - 1));
    return {
      selectedMonthIdx: monthIdx,
      selectedYear: year,
      selectedMonthPeriodLabel: `${INDONESIAN_MONTHS[monthIdx]} ${year}`,
    };
  }, [selectedArisanMonthKey]);

  const getParticipantFilledForMonth = (
    participant: ArisanParticipant,
    monthKey: string
  ): number => {
    if (participant.monthlyChecks) {
      return getArisanMonthFilledCount(participant, monthKey);
    }
    return monthKey === activeArisanMonthKey && participant.paid ? 2 : 0;
  };

  const arisanPaidCount = useMemo(
    () =>
      arisan.participants.filter(
        (p) => getParticipantFilledForMonth(p, activeArisanMonthKey) === 2
      ).length,
    [arisan.participants, activeArisanMonthKey]
  );

  const financeSummary = useMemo(() => {
    const unit = arisan.contributionAmount || 20000;
    let arisanIncome = 0;
    for (const p of arisan.participants) {
      const totalFilled = getArisanParticipantTotalFilledCount(p, ARISAN_START_MONTH_KEY);
      arisanIncome += Math.round((totalFilled * unit) / 2);
    }
    const approvedQrisTotal = paymentSubmissions
      .filter((s) => s.status === 'Disetujui')
      .reduce((sum, s) => sum + (s.amount || 0), 0);
    const records = arisan.expenses || [];
    const manualIncome = records
      .filter((e) => e.type === 'income')
      .reduce((sum, e) => sum + (e.amount || 0), 0);
    const arisanExpense = records
      .filter((e) => e.type !== 'income')
      .reduce((sum, e) => sum + (e.amount || 0), 0);
    const bendaharaUtamaIncome = bendaharaUtamaRecords
      .filter((r) => r.type === 'Pemasukan')
      .reduce((sum, r) => sum + (r.amount || 0), 0);
    const bendaharaUtamaExpense = bendaharaUtamaRecords
      .filter((r) => r.type !== 'Pemasukan')
      .reduce((sum, r) => sum + (r.amount || 0), 0);
    const totalIncome =
      arisanIncome + approvedQrisTotal + manualIncome + bendaharaUtamaIncome;
    const totalExpense = arisanExpense + bendaharaUtamaExpense;
    return {
      totalIncome,
      totalExpense,
      netBalance: totalIncome - totalExpense,
    };
  }, [arisan, bendaharaUtamaRecords, paymentSubmissions]);

  const handleStatusChange = (nextStatus: ActivityStatus) => {
    if (!canEdit || !selectedActivity) return;
    const updated = { ...selectedActivity, status: nextStatus };
    onUpdateActivity(updated);
    setSelectedActivity(updated);
  };

  return (
    <div className="space-y-6">
      {!canEdit && (
        <div className="px-4 py-2.5 bg-sky-50 border border-sky-200 rounded-sm text-xs text-[#0e62a8]">
          Mode Lihat Saja (Akun Anggota) — Anda hanya dapat melihat informasi dasbor dan tidak dapat mengisi atau mengubah data.
        </div>
      )}

      {/* Desktop Saldo Keuangan Majlis Card */}
      <section className="rounded-sm bg-gradient-to-br from-[#0e62a8] to-[#083b6e] text-white border border-[#0b4f87] shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-sky-100/95">
              <Wallet className="w-4 h-4 shrink-0" />
              <span className="uppercase tracking-wide">Saldo Keuangan Majlis</span>
              <span className="text-sky-200/75" aria-hidden="true">·</span>
              <span className="font-normal text-sky-100/90">
                Periode Kas: {normalizedPeriodLabel}
              </span>
            </div>
            <p className="mt-2 text-3xl font-bold tracking-tight text-white tabular-nums">
              {formatRupiah(financeSummary.netBalance)}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-4 xl:gap-6">
            <div className="grid grid-cols-2 gap-4 sm:gap-6 sm:border-l sm:border-white/15 sm:pl-6">
              <div>
                <p className="inline-flex items-center gap-1 text-xs text-emerald-200">
                  <ArrowDownLeft className="w-3.5 h-3.5 shrink-0" />
                  <span>Total Pemasukan</span>
                </p>
                <p className="mt-0.5 text-base font-bold text-white tabular-nums">
                  {formatRupiah(financeSummary.totalIncome)}
                </p>
              </div>
              <div>
                <p className="inline-flex items-center gap-1 text-xs text-amber-200">
                  <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                  <span>Total Pengeluaran</span>
                </p>
                <p className="mt-0.5 text-base font-bold text-white tabular-nums">
                  {formatRupiah(financeSummary.totalExpense)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:border-l sm:border-white/15 sm:pl-6 shrink-0">
              {canEdit && (
                <button
                  type="button"
                  onClick={() => onNavigate(NavSection.BENDAHARA_UTAMA)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#083b6e] bg-white hover:bg-sky-50 rounded-sm transition-colors cursor-pointer"
                >
                  <Wallet className="w-3.5 h-3.5" />
                  <span>Bendahara Utama</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate(NavSection.KEUANGAN)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-white/15 hover:bg-white/25 border border-white/20 rounded-sm transition-colors cursor-pointer"
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>Mutasi &amp; Statement</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 4 Classic Info-Box KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="flex items-stretch bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] text-left overflow-hidden">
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
            <p className="mt-1 text-xs text-slate-500 truncate">
              {normalizedPeriodLabel} · {arisanPaidCount} setor
            </p>
          </div>
        </div>

        <div className="flex items-stretch bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] text-left overflow-hidden">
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
            <p className="mt-1 text-xs text-slate-500 truncate">
              Divisi &amp; rekap CSV
            </p>
          </div>
        </div>

        <div className="flex items-stretch bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] text-left overflow-hidden">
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
            <p className="mt-1 text-xs text-slate-500 truncate">
              Direktori pengurus
            </p>
          </div>
        </div>

        <div className="flex items-stretch bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] text-left overflow-hidden">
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
            <p className="mt-1 text-xs text-slate-500 truncate">
              Program & agenda
            </p>
          </div>
        </div>
      </div>

      {/* Main Recent Activities Table Box */}
      <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 py-3 border-b border-slate-200">
          <h2 className="text-base font-semibold text-[#222d32]">
            Kegiatan & Agenda Terbaru
          </h2>
          <div className="flex items-center gap-2">
            <div className="flex items-center border border-slate-300 rounded-sm overflow-hidden bg-white focus-within:border-[#1277c9]">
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm transition-colors whitespace-nowrap shrink-0"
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
                <th className="py-2.5 px-4 whitespace-nowrap">Tgl</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-4 text-center whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredActivities.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-4 text-center text-slate-500">
                    {searchQuery.trim()
                      ? `Tidak ada kegiatan yang sesuai dengan pencarian “${searchQuery}”.`
                      : 'Belum ada kegiatan atau agenda terdaftar.'}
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
                        className="inline-flex items-center justify-center w-8 h-7 rounded-sm bg-[#1379cc] hover:bg-[#00a7d0] text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1277c9]"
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
        <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
            <h2 className="text-base font-semibold text-[#222d32]">
              Komposisi Pengurus &amp; Anggota
            </h2>
            <button
              type="button"
              onClick={() => onNavigate(NavSection.ANGGOTA)}
              className="text-xs font-medium text-[#1277c9] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              {canEdit ? 'Kelola Anggota' : 'Lihat Anggota'}
            </button>
          </div>
          <div className="p-4 space-y-4 flex-1 flex flex-col justify-between">
            <div className="space-y-4">
              {roleBreakdown.map((row) => (
                <div key={row.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700">{row.label}</span>
                    <span className="font-mono text-slate-600 tabular-nums">
                      <strong className={row.textColor}>{row.count}</strong> orang ({row.pct}%)
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-slate-100 rounded-sm overflow-hidden">
                    <div
                      className={`h-full ${row.barColor} transition-all duration-300`}
                      style={{ width: `${row.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>Sumber: Data Anggota (Jabatan)</span>
              <span className="font-mono font-semibold text-[#222d32] tabular-nums">
                Total: {members.length} orang
              </span>
            </div>
          </div>
        </section>

        <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
          <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 border-b border-slate-200">
            <h2 className="text-base font-semibold text-[#222d32]">
              Status Setoran Arisan · {selectedMonthPeriodLabel}
            </h2>
            <div className="flex items-center gap-2 shrink-0">
              <div className="flex items-center gap-1.5">
                <select
                  value={selectedMonthIdx}
                  onChange={(e) => {
                    const nextMonth = Number(e.target.value) + 1;
                    setSelectedArisanMonthKey(
                      `${selectedYear}-${String(nextMonth).padStart(2, '0')}`
                    );
                  }}
                  aria-label="Pilih bulan status setoran arisan"
                  className="px-2 py-1 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9] cursor-pointer"
                >
                  {INDONESIAN_MONTHS.map((monthName, idx) => (
                    <option key={monthName} value={idx}>
                      {monthName}
                    </option>
                  ))}
                </select>
                <select
                  value={selectedYear}
                  onChange={(e) => {
                    const nextYear = Number(e.target.value);
                    setSelectedArisanMonthKey(
                      `${nextYear}-${String(selectedMonthIdx + 1).padStart(2, '0')}`
                    );
                  }}
                  aria-label="Pilih tahun status setoran arisan"
                  className="px-2 py-1 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9] tabular-nums cursor-pointer"
                >
                  {(ARISAN_AVAILABLE_YEARS.includes(selectedYear)
                    ? ARISAN_AVAILABLE_YEARS
                    : [...ARISAN_AVAILABLE_YEARS, selectedYear].sort((a, b) => a - b)
                  ).map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(NavSection.ARISAN)}
                className="text-xs font-medium text-[#1277c9] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Lihat Arisan
              </button>
            </div>
          </div>
          <div className="divide-y divide-slate-100">
            {arisan.participants.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                Belum ada peserta arisan terdaftar.
              </div>
            ) : (
              arisan.participants.slice(0, 4).map((p) => {
                const monthlyNominal = arisan.contributionAmount || 20000;
                const filled = getParticipantFilledForMonth(p, selectedArisanMonthKey);
                const isPaidFull = filled === 2;
                const isPartial = filled === 1;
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
                          isPaidFull
                            ? 'text-[#008d4c]'
                            : isPartial
                            ? 'text-[#1277c9]'
                            : 'text-[#d97706]'
                        }`}
                      >
                        {isPaidFull ? 'Sudah Setor' : isPartial ? 'Setor 1/2' : 'Belum Setor'}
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
                            ? 'bg-[#1277c9] text-white border-[#1277c9]'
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
                className="px-4 py-2 text-xs font-medium text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm transition-colors"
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
