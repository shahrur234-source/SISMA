import React, { useMemo, useState } from 'react';
import { Calendar, Download, Printer, Trash2 } from 'lucide-react';
import {
  ActivityRecord,
  AdminProfile,
  ArisanState,
  AssetRecord,
  BendaharaKegiatanRecord,
  BendaharaUtamaRecord,
  MemberRecord,
  VisitorRecord,
} from '../types/sisma';
import {
  FULL_MONTHS_ID,
  OfficialLetterhead,
  OfficialSignatureBlock,
  resolveLetterLogoUrl,
} from './OfficialLetterhead';
import {
  ActivityStatusText,
  AssetConditionText,
  ConfirmModal,
  formatIndonesianDate,
  formatRupiah,
  MemberStatusText,
  toLocalIsoDate,
} from './SharedUI';
import {
  triggerDownloadBlob,
  triggerPrintDocument,
} from '../utils/exportHelper';

type ReportType = 'kegiatan' | 'keuangan' | 'arisan' | 'anggota' | 'aset' | 'tamu';
type CashSourceFilter = 'semua' | 'utama' | 'kegiatan';
type PeriodFilterMode = 'semua' | 'bulan' | 'rentang';

interface DeleteTarget {
  type: 'kegiatan' | 'anggota' | 'aset' | 'tamu';
  id: string;
  label: string;
}

interface UnifiedCashRow {
  id: string;
  txNumber: string;
  source: 'Kas Utama' | 'Kas Kegiatan';
  date: string;
  title: string;
  subtitle: string;
  category: string;
  type: 'Pemasukan' | 'Pengeluaran';
  amount: number;
  picName: string;
}

interface ReportsViewProps {
  profile: AdminProfile;
  activities: ActivityRecord[];
  members: MemberRecord[];
  assets: AssetRecord[];
  visitors: VisitorRecord[];
  bendaharaUtamaRecords?: BendaharaUtamaRecord[];
  bendaharaKegiatanRecords?: BendaharaKegiatanRecord[];
  arisan?: ArisanState;
  canEdit?: boolean;
  onDeleteActivity?: (id: string) => void;
  onDeleteMember?: (id: string) => void;
  onDeleteAsset?: (id: string) => void;
  onDeleteVisitor?: (id: string) => void;
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function getCurrentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function formatMonthLabel(monthKey: string): string {
  const parts = monthKey.split('-');
  if (parts.length !== 2) return monthKey;
  const year = parts[0];
  const monthIdx = parseInt(parts[1], 10) - 1;
  const name = FULL_MONTHS_ID[monthIdx] || parts[1];
  return `${name} ${year}`;
}

function matchesPeriodFilter(
  isoDate: string,
  mode: PeriodFilterMode,
  selectedMonth: string,
  rangeStart: string,
  rangeEnd: string
): boolean {
  if (mode === 'semua') return true;
  if (!isoDate) return false;
  if (mode === 'bulan') {
    return selectedMonth ? isoDate.startsWith(selectedMonth) : true;
  }
  if (rangeStart && isoDate < rangeStart) return false;
  if (rangeEnd && isoDate > rangeEnd) return false;
  return true;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  profile,
  activities,
  members,
  assets,
  visitors,
  bendaharaUtamaRecords = [],
  bendaharaKegiatanRecords = [],
  arisan,
  canEdit = false,
  onDeleteActivity,
  onDeleteMember,
  onDeleteAsset,
  onDeleteVisitor,
}) => {
  const currentMonthKey = useMemo(() => getCurrentMonthKey(), []);
  const todayIso = toLocalIsoDate();

  const [reportType, setReportType] = useState<ReportType>('kegiatan');
  const [cashFilter, setCashFilter] = useState<CashSourceFilter>('semua');
  const [periodMode, setPeriodMode] = useState<PeriodFilterMode>('semua');
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthKey);
  const [rangeStart, setRangeStart] = useState<string>(`${currentMonthKey}-01`);
  const [rangeEnd, setRangeEnd] = useState<string>(todayIso);
  const [arisanMonth, setArisanMonth] = useState<string>(currentMonthKey);
  const [arisanAllExpenses, setArisanAllExpenses] = useState<boolean>(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [exportFeedback, setExportFeedback] = useState<{
    type: 'ok' | 'err';
    message: string;
  } | null>(null);

  const letterLogoUrl = useMemo(
    () => resolveLetterLogoUrl(profile.letterLogoDataUrl),
    [profile.letterLogoDataUrl]
  );

  const headSignerName = useMemo(() => {
    const headMember = members.find((m) => {
      const pos = m.position.trim().toLowerCase();
      return pos.includes('kepala') || pos.includes('ketua');
    });
    return headMember?.name || profile.name || 'Kepala Majlis';
  }, [members, profile.name]);

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    if (deleteTarget.type === 'kegiatan') onDeleteActivity?.(deleteTarget.id);
    else if (deleteTarget.type === 'anggota') onDeleteMember?.(deleteTarget.id);
    else if (deleteTarget.type === 'aset') onDeleteAsset?.(deleteTarget.id);
    else if (deleteTarget.type === 'tamu') onDeleteVisitor?.(deleteTarget.id);
    setDeleteTarget(null);
  };

  const supportsPeriodFilter =
    reportType === 'kegiatan' || reportType === 'keuangan' || reportType === 'tamu';

  const activePeriodLabel = useMemo(() => {
    if (!supportsPeriodFilter || periodMode === 'semua') {
      return `Periode ${profile.period}`;
    }
    if (periodMode === 'bulan') {
      return `Bulan ${formatMonthLabel(selectedMonth)}`;
    }
    const startLabel = rangeStart ? formatIndonesianDate(rangeStart) : 'Awal';
    const endLabel = rangeEnd ? formatIndonesianDate(rangeEnd) : 'Sekarang';
    return `Rentang ${startLabel} s.d. ${endLabel}`;
  }, [supportsPeriodFilter, periodMode, profile.period, selectedMonth, rangeStart, rangeEnd]);

  const filteredActivities = useMemo(
    () =>
      activities.filter((a) =>
        matchesPeriodFilter(a.date, periodMode, selectedMonth, rangeStart, rangeEnd)
      ),
    [activities, periodMode, selectedMonth, rangeStart, rangeEnd]
  );

  const filteredVisitors = useMemo(
    () =>
      visitors.filter((v) =>
        matchesPeriodFilter(v.visitDate, periodMode, selectedMonth, rangeStart, rangeEnd)
      ),
    [visitors, periodMode, selectedMonth, rangeStart, rangeEnd]
  );

  const totalBudget = useMemo(
    () => filteredActivities.reduce((sum, item) => sum + (item.budget || 0), 0),
    [filteredActivities]
  );

  // Unified Cash Ledger (Bendahara Utama + Bendahara Kegiatan)
  const cashRows = useMemo<UnifiedCashRow[]>(() => {
    const combined: UnifiedCashRow[] = [];
    if (cashFilter === 'semua' || cashFilter === 'utama') {
      for (const rec of bendaharaUtamaRecords) {
        if (!matchesPeriodFilter(rec.date, periodMode, selectedMonth, rangeStart, rangeEnd)) {
          continue;
        }
        combined.push({
          id: `utama-${rec.id}`,
          txNumber: rec.txNumber,
          source: 'Kas Utama',
          date: rec.date,
          title: rec.title,
          subtitle: rec.sourceOrRecipient || rec.paymentMethod || '',
          category: rec.category,
          type: rec.type,
          amount: rec.amount || 0,
          picName: rec.picName,
        });
      }
    }
    if (cashFilter === 'semua' || cashFilter === 'kegiatan') {
      for (const rec of bendaharaKegiatanRecords) {
        if (!matchesPeriodFilter(rec.date, periodMode, selectedMonth, rangeStart, rangeEnd)) {
          continue;
        }
        combined.push({
          id: `kegiatan-${rec.id}`,
          txNumber: rec.txNumber,
          source: 'Kas Kegiatan',
          date: rec.date,
          title: rec.title,
          subtitle: rec.activityTitle ? `Kegiatan: ${rec.activityTitle}` : rec.status,
          category: rec.category,
          type: rec.type,
          amount: rec.amount || 0,
          picName: rec.picName,
        });
      }
    }
    return combined.sort((a, b) => b.date.localeCompare(a.date));
  }, [
    bendaharaUtamaRecords,
    bendaharaKegiatanRecords,
    cashFilter,
    periodMode,
    selectedMonth,
    rangeStart,
    rangeEnd,
  ]);

  const cashTotals = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const row of cashRows) {
      if (row.type === 'Pemasukan') income += row.amount;
      else expense += row.amount;
    }
    return {
      income,
      expense,
      balance: income - expense,
    };
  }, [cashRows]);

  // Available Arisan Months (all months in checks + expenses + current month)
  const arisanAvailableMonths = useMemo(() => {
    const months = new Set<string>([currentMonthKey]);
    for (const p of arisan?.participants || []) {
      if (p.monthlyChecks) {
        for (const key of Object.keys(p.monthlyChecks)) {
          if (/^\d{4}-\d{2}$/.test(key)) months.add(key);
        }
      }
    }
    for (const exp of arisan?.expenses || []) {
      if (exp.date && exp.date.length >= 7) {
        months.add(exp.date.slice(0, 7));
      }
    }
    return Array.from(months).sort((a, b) => b.localeCompare(a));
  }, [arisan, currentMonthKey]);

  // Arisan summary (selected month checklist + filtered or all mutasi)
  const arisanReport = useMemo(() => {
    const participants = arisan?.participants || [];
    const allExpenses = [...(arisan?.expenses || [])].sort((a, b) =>
      b.date.localeCompare(a.date)
    );
    const filteredExpenses = arisanAllExpenses
      ? allExpenses
      : allExpenses.filter((exp) => exp.date?.startsWith(arisanMonth));

    const amountPerCheck = arisan?.contributionAmount || 0;
    const perMemberTarget = amountPerCheck * 2;

    let monthCollected = 0;
    let fullPaidCount = 0;
    let allChecksCount = 0;

    const rows = participants.map((p, index) => {
      const checks = p.monthlyChecks?.[arisanMonth] || [null, null];
      const checkCount = (checks[0] ? 1 : 0) + (checks[1] ? 1 : 0);
      const paidThisMonth = checkCount * amountPerCheck;
      const remaining = Math.max(0, perMemberTarget - paidThisMonth);
      monthCollected += paidThisMonth;
      if (checkCount >= 2) fullPaidCount += 1;

      if (p.monthlyChecks) {
        for (const arr of Object.values(p.monthlyChecks)) {
          allChecksCount += (arr[0] ? 1 : 0) + (arr[1] ? 1 : 0);
        }
      } else if (p.paid) {
        allChecksCount += 1;
      }

      return {
        id: p.id,
        no: index + 1,
        memberName: p.memberName,
        memberNumber: p.memberNumber || '-',
        division: p.division,
        checkCount,
        paidThisMonth,
        remaining,
        status: checkCount >= 2 ? 'Lunas' : checkCount === 1 ? 'Sebagian' : 'Belum Bayar',
      };
    });

    let extraIncome = 0;
    let totalExpense = 0;
    for (const exp of allExpenses) {
      if (exp.type === 'income') extraIncome += exp.amount || 0;
      else totalExpense += exp.amount || 0;
    }

    const totalCollectedAllTime = allChecksCount * amountPerCheck + extraIncome;
    const netBalance = totalCollectedAllTime - totalExpense;

    return {
      periodLabel: arisan?.periodLabel || profile.period,
      monthLabel: formatMonthLabel(arisanMonth),
      amountPerCheck,
      perMemberTarget,
      rows,
      expenses: filteredExpenses,
      monthCollected,
      fullPaidCount,
      totalParticipants: participants.length,
      extraIncome,
      totalExpense,
      totalCollectedAllTime,
      netBalance,
    };
  }, [arisan, arisanMonth, arisanAllExpenses, profile.period]);

  const handleDownloadCsv = async () => {
    setExportFeedback(null);
    let headers: string[] = [];
    let rows: Array<Array<string | number>> = [];
    let filename = 'laporan_sisma.csv';

    const suffix =
      supportsPeriodFilter && periodMode === 'bulan'
        ? `_${selectedMonth}`
        : supportsPeriodFilter && periodMode === 'rentang'
          ? `_${rangeStart || 'awal'}_sd_${rangeEnd || 'akhir'}`
          : '';

    if (reportType === 'kegiatan') {
      headers = [
        'ID',
        'Nama Kegiatan',
        'Penanggung Jawab',
        'Divisi',
        'Jenis',
        'Tanggal',
        'Anggaran',
        'Status',
      ];
      rows = filteredActivities.map((a) => [
        a.id,
        a.title,
        a.memberName,
        a.division,
        a.type,
        formatIndonesianDate(a.date),
        a.budget,
        a.status,
      ]);
      filename = `sisma_laporan_kegiatan${suffix}.csv`;
    } else if (reportType === 'keuangan') {
      headers = [
        'No. Transaksi',
        'Tanggal',
        'Sumber Kas',
        'Uraian',
        'Keterangan',
        'Kategori',
        'Jenis',
        'Nominal',
        'PIC',
      ];
      rows = cashRows.map((r) => [
        r.txNumber,
        formatIndonesianDate(r.date),
        r.source,
        r.title,
        r.subtitle,
        r.category,
        r.type,
        r.amount,
        r.picName,
      ]);
      filename = `sisma_laporan_keuangan_${cashFilter}${suffix}.csv`;
    } else if (reportType === 'arisan') {
      headers = [
        'No',
        'Bulan',
        'Nama Peserta',
        'No. Anggota',
        'Progres',
        'Terbayar',
        'Sisa Tagihan',
        'Status',
      ];
      rows = arisanReport.rows.map((p) => [
        p.no,
        arisanMonth,
        p.memberName,
        p.memberNumber,
        `${p.checkCount}/2`,
        p.paidThisMonth,
        p.remaining,
        p.status,
      ]);
      filename = `sisma_laporan_arisan_${arisanMonth}.csv`;
    } else if (reportType === 'anggota') {
      headers = [
        'NIA',
        'Nama Lengkap',
        'Jabatan',
        'Divisi',
        'Telepon',
        'Email',
        'Tanggal Gabung',
        'Status',
      ];
      rows = members.map((m) => [
        m.nia,
        m.name,
        m.position,
        m.division,
        m.phone,
        m.email,
        formatIndonesianDate(m.joinedAt),
        m.status,
      ]);
      filename = 'sisma_laporan_anggota.csv';
    } else if (reportType === 'aset') {
      headers = [
        'Kode',
        'Nama Aset',
        'Kategori',
        'Divisi',
        'Jumlah',
        'Penanggung Jawab',
        'Kondisi',
      ];
      rows = assets.map((a) => [
        a.code,
        a.name,
        a.category,
        a.division,
        a.quantity,
        a.picName,
        a.condition,
      ]);
      filename = 'sisma_laporan_aset.csv';
    } else {
      headers = [
        'ID',
        'Nama Tamu',
        'Asal Instansi',
        'Keperluan',
        'Menemui',
        'Tanggal',
        'Jam',
        'Kategori',
      ];
      rows = filteredVisitors.map((v) => [
        v.id,
        v.visitorName,
        v.origin,
        v.purpose,
        v.hostName,
        formatIndonesianDate(v.visitDate),
        v.checkInTime,
        v.category,
      ]);
      filename = `sisma_laporan_tamu${suffix}.csv`;
    }

    const csvContent = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((r) => r.map(escapeCsvCell).join(',')),
    ].join('\n');
    const blob = new Blob([`\uFEFF${csvContent}`], { type: 'text/csv;charset=utf-8;' });
    const res = await triggerDownloadBlob(blob, filename);
    if (res.message) {
      setExportFeedback({ type: res.ok ? 'ok' : 'err', message: res.message });
    }
  };

  const handlePrintPdf = async () => {
    setExportFeedback(null);
    const jobName = `Laporan-${reportType}-${todayIso}`;
    const res = await triggerPrintDocument(jobName);
    if (!res.ok && res.message) {
      setExportFeedback({ type: 'err', message: res.message });
    }
  };

  const reportTitles: Record<ReportType, string> = {
    kegiatan: 'Laporan Kegiatan & Anggaran Organisasi',
    keuangan:
      cashFilter === 'utama'
        ? 'Laporan Keuangan Kas Utama Majlis'
        : cashFilter === 'kegiatan'
          ? 'Laporan Keuangan Kas Kegiatan Majlis'
          : 'Laporan Rekapitulasi Keuangan & Kas Majlis',
    arisan: 'Laporan Rekapitulasi & Mutasi Arisan Majlis',
    anggota: 'Laporan Direktori Anggota & Pengurus',
    aset: 'Laporan Inventaris, Fasilitas & Arsip',
    tamu: 'Laporan Buku Tamu & Daftar Hadir',
  };

  const reportSubtitle = useMemo(() => {
    if (reportType === 'keuangan') {
      const label =
        cashFilter === 'utama'
          ? 'Bendahara Utama'
          : cashFilter === 'kegiatan'
            ? 'Bendahara Kegiatan'
            : 'Bendahara Utama & Bendahara Kegiatan';
      return `${label} · ${activePeriodLabel}`;
    }
    if (reportType === 'arisan') {
      return `Bulan ${arisanReport.monthLabel} · Periode ${arisanReport.periodLabel} · Iuran ${formatRupiah(
        arisanReport.amountPerCheck
      )} / ceklis`;
    }
    return activePeriodLabel;
  }, [
    reportType,
    cashFilter,
    activePeriodLabel,
    arisanReport.monthLabel,
    arisanReport.periodLabel,
    arisanReport.amountPerCheck,
  ]);

  return (
    <div className="space-y-4">
      <div className="no-print bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-sm">
            {(
              [
                { id: 'kegiatan', label: 'Kegiatan & Anggaran' },
                { id: 'keuangan', label: 'Keuangan Kas' },
                { id: 'arisan', label: 'Mutasi Arisan' },
                { id: 'anggota', label: 'Data Anggota' },
                { id: 'aset', label: 'Divisi & Aset' },
                { id: 'tamu', label: 'Tamu & Kehadiran' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setReportType(tab.id);
                  setExportFeedback(null);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  reportType === tab.id
                    ? 'bg-white text-[#222d32] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleDownloadCsv()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Unduh CSV</span>
            </button>
            <button
              type="button"
              onClick={() => void handlePrintPdf()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak / Simpan PDF</span>
            </button>
          </div>
        </div>

        {/* Filter Controls */}
        <div className="flex flex-col gap-2.5 pt-2.5 border-t border-slate-100">
          {reportType === 'keuangan' && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-slate-500 mr-1">Sumber Kas:</span>
              {(
                [
                  { id: 'semua', label: 'Semua Kas' },
                  { id: 'utama', label: 'Kas Utama' },
                  { id: 'kegiatan', label: 'Kas Kegiatan' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCashFilter(opt.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-sm border transition-colors cursor-pointer ${
                    cashFilter === opt.id
                      ? 'bg-[#1277c9] text-white border-[#1277c9]'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {supportsPeriodFilter && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                <Calendar className="w-3.5 h-3.5" />
                <span>Filter Periode:</span>
              </span>
              {(
                [
                  { id: 'semua', label: 'Semua' },
                  { id: 'bulan', label: 'Per Bulan' },
                  { id: 'rentang', label: 'Rentang Tanggal' },
                ] as const
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setPeriodMode(mode.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-sm border transition-colors cursor-pointer ${
                    periodMode === mode.id
                      ? 'bg-[#222d32] text-white border-[#222d32]'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {mode.label}
                </button>
              ))}

              {periodMode === 'bulan' && (
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  aria-label="Pilih bulan laporan"
                  className="px-2.5 py-1 text-xs font-mono border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#1277c9]"
                />
              )}

              {periodMode === 'rentang' && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="date"
                    value={rangeStart}
                    onChange={(e) => setRangeStart(e.target.value)}
                    aria-label="Tanggal mulai"
                    className="px-2.5 py-1 text-xs font-mono border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#1277c9]"
                  />
                  <span className="text-xs text-slate-400">s.d.</span>
                  <input
                    type="date"
                    value={rangeEnd}
                    onChange={(e) => setRangeEnd(e.target.value)}
                    aria-label="Tanggal akhir"
                    className="px-2.5 py-1 text-xs font-mono border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#1277c9]"
                  />
                </div>
              )}
            </div>
          )}

          {reportType === 'arisan' && (
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                <Calendar className="w-3.5 h-3.5" />
                <span>Bulan Setoran:</span>
              </span>
              <select
                value={arisanMonth}
                onChange={(e) => setArisanMonth(e.target.value)}
                aria-label="Pilih bulan laporan arisan"
                className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
              >
                {arisanAvailableMonths.map((m) => (
                  <option key={m} value={m}>
                    {formatMonthLabel(m)}
                  </option>
                ))}
              </select>

              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={arisanAllExpenses}
                  onChange={(e) => setArisanAllExpenses(e.target.checked)}
                  className="rounded-xs border-slate-300 accent-[#1277c9]"
                />
                <span>Tampilkan seluruh riwayat mutasi kas arisan</span>
              </label>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-[11px] text-slate-400">
            <span>Format laporan resmi berkop surat Majlis Hijratulfata (A4).</span>
            <span>Pilih &ldquo;Simpan sebagai PDF&rdquo; pada dialog cetak untuk mengunduh PDF.</span>
          </div>

          {exportFeedback && (
            <div
              className={`p-2.5 text-xs rounded-sm border ${
                exportFeedback.type === 'ok'
                  ? 'text-[#008d4c] bg-emerald-50 border-emerald-200'
                  : 'text-[#dd4b39] bg-red-50 border-red-200'
              }`}
            >
              {exportFeedback.message}
            </div>
          )}
        </div>
      </div>

      {/* Printable Official Report Sheet with Patented Kop Surat */}
      <section className="print-container bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] p-4 sm:p-8 lg:p-10">
        <OfficialLetterhead logoDataUrl={letterLogoUrl} kopSurat={profile.kopSurat} compact />

        <header className="text-center mb-5 sm:mb-6">
          <h2 className="font-times text-base sm:text-xl font-bold uppercase tracking-wide text-slate-950 underline decoration-slate-900 underline-offset-4">
            {reportTitles[reportType]}
          </h2>
          <p className="text-xs text-slate-600 mt-1.5">{reportSubtitle}</p>
        </header>

        {/* Report Body */}
        <div className="overflow-x-auto">
          {reportType === 'kegiatan' && (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-y border-slate-800 bg-slate-50 text-xs font-semibold text-[#222d32]">
                  <th className="py-2 px-2.5">ID</th>
                  <th className="py-2 px-2.5">Kegiatan</th>
                  <th className="py-2 px-2.5">Penanggung Jawab</th>
                  <th className="py-2 px-2.5">Divisi</th>
                  <th className="py-2 px-2.5">Tanggal</th>
                  <th className="py-2 px-2.5 text-right">Anggaran</th>
                  <th className="py-2 px-2.5">Status</th>
                  {canEdit && onDeleteActivity && (
                    <th className="no-print py-2 px-2.5 text-center whitespace-nowrap">Aksi</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {filteredActivities.length === 0 ? (
                  <tr>
                    <td
                      colSpan={canEdit && onDeleteActivity ? 8 : 7}
                      className="py-8 text-center text-slate-400"
                    >
                      Belum ada data kegiatan pada periode ini.
                    </td>
                  </tr>
                ) : (
                  filteredActivities.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-2 px-2.5 font-mono tabular-nums">{a.id}</td>
                      <td className="py-2 px-2.5 font-medium text-slate-800">{a.title}</td>
                      <td className="py-2 px-2.5 text-slate-700">{a.memberName}</td>
                      <td className="py-2 px-2.5 text-slate-600">{a.division}</td>
                      <td className="py-2 px-2.5 tabular-nums whitespace-nowrap">
                        {formatIndonesianDate(a.date)}
                      </td>
                      <td className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap">
                        {formatRupiah(a.budget)}
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        <ActivityStatusText status={a.status} />
                      </td>
                      {canEdit && onDeleteActivity && (
                        <td className="no-print py-2 px-2.5 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                type: 'kegiatan',
                                id: a.id,
                                label: a.title,
                              })
                            }
                            title="Hapus"
                            aria-label={`Hapus ${a.title}`}
                            className="inline-flex items-center justify-center p-1.5 rounded-sm bg-[#dd4b39] hover:bg-[#c63e2d] text-white transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-800 bg-slate-50 font-semibold text-xs text-[#222d32]">
                  <td colSpan={5} className="py-2.5 px-2.5 text-right">
                    Total Anggaran Kegiatan ({filteredActivities.length} agenda)
                  </td>
                  <td className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap">
                    {formatRupiah(totalBudget)}
                  </td>
                  <td />
                  {canEdit && onDeleteActivity && <td className="no-print" />}
                </tr>
              </tfoot>
            </table>
          )}

          {reportType === 'keuangan' && (
            <div className="space-y-4">
              <div className="print-avoid-break grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
                <div className="border border-slate-300 bg-slate-50 p-3 rounded-xs">
                  <p className="text-[11px] text-slate-600">Total Pemasukan</p>
                  <p className="text-sm sm:text-base font-bold text-[#008d4c] tabular-nums mt-0.5">
                    {formatRupiah(cashTotals.income)}
                  </p>
                </div>
                <div className="border border-slate-300 bg-slate-50 p-3 rounded-xs">
                  <p className="text-[11px] text-slate-600">Total Pengeluaran</p>
                  <p className="text-sm sm:text-base font-bold text-[#dd4b39] tabular-nums mt-0.5">
                    {formatRupiah(cashTotals.expense)}
                  </p>
                </div>
                <div className="border border-slate-300 bg-slate-50 p-3 rounded-xs">
                  <p className="text-[11px] text-slate-600">Saldo Bersih</p>
                  <p className="text-sm sm:text-base font-bold text-[#222d32] tabular-nums mt-0.5">
                    {formatRupiah(cashTotals.balance)}
                  </p>
                </div>
                <div className="border border-slate-300 bg-slate-50 p-3 rounded-xs">
                  <p className="text-[11px] text-slate-600">Jumlah Transaksi</p>
                  <p className="text-sm sm:text-base font-bold text-[#1277c9] tabular-nums mt-0.5">
                    {cashRows.length}
                  </p>
                </div>
              </div>

              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-y border-slate-800 bg-slate-50 text-xs font-semibold text-[#222d32]">
                    <th className="py-2 px-2.5 whitespace-nowrap">No. Transaksi</th>
                    <th className="py-2 px-2.5 whitespace-nowrap">Tanggal</th>
                    <th className="py-2 px-2.5 whitespace-nowrap">Sumber</th>
                    <th className="py-2 px-2.5">Uraian &amp; Kategori</th>
                    <th className="py-2 px-2.5 text-right whitespace-nowrap">Pemasukan</th>
                    <th className="py-2 px-2.5 text-right whitespace-nowrap">Pengeluaran</th>
                    <th className="py-2 px-2.5 whitespace-nowrap">PIC</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {cashRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        Belum ada transaksi keuangan pada filter/periode ini.
                      </td>
                    </tr>
                  ) : (
                    cashRows.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-2 px-2.5 font-mono text-[11px] whitespace-nowrap">
                          {row.txNumber}
                        </td>
                        <td className="py-2 px-2.5 tabular-nums whitespace-nowrap">
                          {formatIndonesianDate(row.date)}
                        </td>
                        <td className="py-2 px-2.5 text-slate-600 whitespace-nowrap">
                          {row.source}
                        </td>
                        <td className="py-2 px-2.5 min-w-[180px]">
                          <p className="font-medium text-slate-800">{row.title}</p>
                          <p className="text-[11px] text-slate-500">
                            {row.category}
                            {row.subtitle ? ` · ${row.subtitle}` : ''}
                          </p>
                        </td>
                        <td className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap text-[#008d4c]">
                          {row.type === 'Pemasukan' ? formatRupiah(row.amount) : '-'}
                        </td>
                        <td className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap text-[#dd4b39]">
                          {row.type === 'Pengeluaran' ? formatRupiah(row.amount) : '-'}
                        </td>
                        <td className="py-2 px-2.5 text-slate-700 whitespace-nowrap">
                          {row.picName}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-800 bg-slate-50 font-semibold text-xs text-[#222d32]">
                    <td colSpan={4} className="py-2.5 px-2.5 text-right">
                      Total Mutasi Kas
                    </td>
                    <td className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap text-[#008d4c]">
                      {formatRupiah(cashTotals.income)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap text-[#dd4b39]">
                      {formatRupiah(cashTotals.expense)}
                    </td>
                    <td className="py-2.5 px-2.5 whitespace-nowrap">
                      Saldo: {formatRupiah(cashTotals.balance)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {reportType === 'arisan' && (
            <div className="space-y-5">
              <div className="print-avoid-break grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
                <div className="border border-slate-300 bg-slate-50 p-3 rounded-xs">
                  <p className="text-[11px] text-slate-600">Total Kas Masuk (Akumulasi)</p>
                  <p className="text-sm sm:text-base font-bold text-[#008d4c] tabular-nums mt-0.5">
                    {formatRupiah(arisanReport.totalCollectedAllTime)}
                  </p>
                </div>
                <div className="border border-slate-300 bg-slate-50 p-3 rounded-xs">
                  <p className="text-[11px] text-slate-600">Total Pengeluaran</p>
                  <p className="text-sm sm:text-base font-bold text-[#dd4b39] tabular-nums mt-0.5">
                    {formatRupiah(arisanReport.totalExpense)}
                  </p>
                </div>
                <div className="border border-slate-300 bg-slate-50 p-3 rounded-xs">
                  <p className="text-[11px] text-slate-600">Saldo Bersih Arisan</p>
                  <p className="text-sm sm:text-base font-bold text-[#222d32] tabular-nums mt-0.5">
                    {formatRupiah(arisanReport.netBalance)}
                  </p>
                </div>
                <div className="border border-slate-300 bg-slate-50 p-3 rounded-xs">
                  <p className="text-[11px] text-slate-600">
                    Lunas {arisanReport.monthLabel}
                  </p>
                  <p className="text-sm sm:text-base font-bold text-[#1277c9] tabular-nums mt-0.5">
                    {arisanReport.fullPaidCount} / {arisanReport.totalParticipants}
                  </p>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wide text-[#222d32] mb-2">
                  A. Rekap Setoran Peserta — {arisanReport.monthLabel}
                </h3>
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-y border-slate-800 bg-slate-50 text-xs font-semibold text-[#222d32]">
                      <th className="py-2 px-2.5 w-10">No</th>
                      <th className="py-2 px-2.5">Nama Peserta</th>
                      <th className="py-2 px-2.5 whitespace-nowrap">No. Anggota</th>
                      <th className="py-2 px-2.5 text-center whitespace-nowrap">Progres</th>
                      <th className="py-2 px-2.5 text-right whitespace-nowrap">Terbayar</th>
                      <th className="py-2 px-2.5 text-right whitespace-nowrap">Sisa</th>
                      <th className="py-2 px-2.5 whitespace-nowrap">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs">
                    {arisanReport.rows.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-6 text-center text-slate-400">
                          Belum ada peserta arisan.
                        </td>
                      </tr>
                    ) : (
                      arisanReport.rows.map((p) => (
                        <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-2 px-2.5 tabular-nums">{p.no}</td>
                          <td className="py-2 px-2.5 font-medium text-slate-800">
                            {p.memberName}
                          </td>
                          <td className="py-2 px-2.5 font-mono text-[11px] text-slate-600">
                            {p.memberNumber}
                          </td>
                          <td className="py-2 px-2.5 text-center tabular-nums">
                            {p.checkCount}/2
                          </td>
                          <td className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap text-[#008d4c]">
                            {formatRupiah(p.paidThisMonth)}
                          </td>
                          <td className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-700">
                            {formatRupiah(p.remaining)}
                          </td>
                          <td className="py-2 px-2.5 whitespace-nowrap">
                            <span
                              className={`text-xs font-medium ${
                                p.status === 'Lunas'
                                  ? 'text-[#008d4c]'
                                  : p.status === 'Sebagian'
                                    ? 'text-[#d97706]'
                                    : 'text-slate-500'
                              }`}
                            >
                              {p.status}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-800 bg-slate-50 font-semibold text-xs text-[#222d32]">
                      <td colSpan={4} className="py-2.5 px-2.5 text-right">
                        Total Iuran Terkumpul ({arisanReport.monthLabel})
                      </td>
                      <td className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap text-[#008d4c]">
                        {formatRupiah(arisanReport.monthCollected)}
                      </td>
                      <td colSpan={2} />
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wide text-[#222d32] mb-2">
                  B. Mutasi Pemasukan &amp; Pengeluaran Kas Arisan{' '}
                  {arisanAllExpenses ? '(Semua Periode)' : `(${arisanReport.monthLabel})`}
                </h3>
                {arisanReport.expenses.length === 0 ? (
                  <p className="text-xs text-slate-400 border border-slate-200 rounded-xs py-4 text-center">
                    Belum ada mutasi pemasukan/pengeluaran arisan pada periode ini.
                  </p>
                ) : (
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-y border-slate-800 bg-slate-50 text-xs font-semibold text-[#222d32]">
                        <th className="py-2 px-2.5 whitespace-nowrap">Tanggal</th>
                        <th className="py-2 px-2.5">Keterangan</th>
                        <th className="py-2 px-2.5 whitespace-nowrap">Kategori</th>
                        <th className="py-2 px-2.5 whitespace-nowrap">Jenis</th>
                        <th className="py-2 px-2.5 text-right whitespace-nowrap">Nominal</th>
                        <th className="py-2 px-2.5 whitespace-nowrap">PIC</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-xs">
                      {arisanReport.expenses.map((exp) => (
                        <tr key={exp.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-2 px-2.5 tabular-nums whitespace-nowrap">
                            {formatIndonesianDate(exp.date)}
                          </td>
                          <td className="py-2 px-2.5 font-medium text-slate-800">
                            {exp.title}
                            {exp.notes ? (
                              <span className="block text-[11px] font-normal text-slate-500">
                                {exp.notes}
                              </span>
                            ) : null}
                          </td>
                          <td className="py-2 px-2.5 text-slate-600 whitespace-nowrap">
                            {exp.category}
                          </td>
                          <td className="py-2 px-2.5 whitespace-nowrap">
                            {exp.type === 'income' ? (
                              <span className="text-[#008d4c] font-medium">Pemasukan</span>
                            ) : (
                              <span className="text-[#dd4b39] font-medium">Pengeluaran</span>
                            )}
                          </td>
                          <td
                            className={`py-2 px-2.5 text-right tabular-nums whitespace-nowrap ${
                              exp.type === 'income' ? 'text-[#008d4c]' : 'text-[#dd4b39]'
                            }`}
                          >
                            {formatRupiah(exp.amount)}
                          </td>
                          <td className="py-2 px-2.5 text-slate-700 whitespace-nowrap">
                            {exp.picName}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {reportType === 'anggota' && (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-y border-slate-800 bg-slate-50 text-xs font-semibold text-[#222d32]">
                  <th className="py-2 px-2.5">NIA</th>
                  <th className="py-2 px-2.5">Nama Lengkap</th>
                  <th className="py-2 px-2.5">Jabatan</th>
                  <th className="py-2 px-2.5">Divisi</th>
                  <th className="py-2 px-2.5">Kontak</th>
                  <th className="py-2 px-2.5">Tgl Gabung</th>
                  <th className="py-2 px-2.5">Status</th>
                  {canEdit && onDeleteMember && (
                    <th className="no-print py-2 px-2.5 text-center whitespace-nowrap">Aksi</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {members.length === 0 ? (
                  <tr>
                    <td
                      colSpan={canEdit && onDeleteMember ? 8 : 7}
                      className="py-8 text-center text-slate-400"
                    >
                      Belum ada data anggota.
                    </td>
                  </tr>
                ) : (
                  members.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-2 px-2.5 font-mono tabular-nums">{m.nia}</td>
                      <td className="py-2 px-2.5 font-medium text-slate-800">{m.name}</td>
                      <td className="py-2 px-2.5 text-slate-700">{m.position}</td>
                      <td className="py-2 px-2.5 text-slate-600">{m.division}</td>
                      <td className="py-2 px-2.5 tabular-nums whitespace-nowrap">{m.phone}</td>
                      <td className="py-2 px-2.5 tabular-nums whitespace-nowrap">
                        {formatIndonesianDate(m.joinedAt)}
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        <MemberStatusText status={m.status} />
                      </td>
                      {canEdit && onDeleteMember && (
                        <td className="no-print py-2 px-2.5 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                type: 'anggota',
                                id: m.id,
                                label: m.name,
                              })
                            }
                            title="Hapus"
                            aria-label={`Hapus ${m.name}`}
                            className="inline-flex items-center justify-center p-1.5 rounded-sm bg-[#dd4b39] hover:bg-[#c63e2d] text-white transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-800 bg-slate-50 font-semibold text-xs text-[#222d32]">
                  <td colSpan={canEdit && onDeleteMember ? 8 : 7} className="py-2.5 px-2.5">
                    Total Anggota &amp; Pengurus Terdaftar: {members.length} orang
                  </td>
                </tr>
              </tfoot>
            </table>
          )}

          {reportType === 'aset' && (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-y border-slate-800 bg-slate-50 text-xs font-semibold text-[#222d32]">
                  <th className="py-2 px-2.5">Kode</th>
                  <th className="py-2 px-2.5">Nama Aset / Arsip</th>
                  <th className="py-2 px-2.5">Kategori</th>
                  <th className="py-2 px-2.5">Divisi</th>
                  <th className="py-2 px-2.5 text-right">Jumlah</th>
                  <th className="py-2 px-2.5">Penanggung Jawab</th>
                  <th className="py-2 px-2.5">Kondisi</th>
                  {canEdit && onDeleteAsset && (
                    <th className="no-print py-2 px-2.5 text-center whitespace-nowrap">Aksi</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {assets.length === 0 ? (
                  <tr>
                    <td
                      colSpan={canEdit && onDeleteAsset ? 8 : 7}
                      className="py-8 text-center text-slate-400"
                    >
                      Belum ada data aset.
                    </td>
                  </tr>
                ) : (
                  assets.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-2 px-2.5 font-mono tabular-nums">{a.code}</td>
                      <td className="py-2 px-2.5 font-medium text-slate-800">{a.name}</td>
                      <td className="py-2 px-2.5 text-slate-600">{a.category}</td>
                      <td className="py-2 px-2.5 text-slate-600">{a.division}</td>
                      <td className="py-2 px-2.5 text-right tabular-nums">{a.quantity}</td>
                      <td className="py-2 px-2.5 text-slate-700">{a.picName}</td>
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        <AssetConditionText condition={a.condition} />
                      </td>
                      {canEdit && onDeleteAsset && (
                        <td className="no-print py-2 px-2.5 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                type: 'aset',
                                id: a.id,
                                label: a.name,
                              })
                            }
                            title="Hapus"
                            aria-label={`Hapus ${a.name}`}
                            className="inline-flex items-center justify-center p-1.5 rounded-sm bg-[#dd4b39] hover:bg-[#c63e2d] text-white transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-800 bg-slate-50 font-semibold text-xs text-[#222d32]">
                  <td colSpan={4} className="py-2.5 px-2.5 text-right">
                    Total Item Inventaris ({assets.length} jenis)
                  </td>
                  <td className="py-2.5 px-2.5 text-right tabular-nums">
                    {assets.reduce((sum, item) => sum + (item.quantity || 0), 0)}
                  </td>
                  <td colSpan={canEdit && onDeleteAsset ? 3 : 2} />
                </tr>
              </tfoot>
            </table>
          )}

          {reportType === 'tamu' && (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-y border-slate-800 bg-slate-50 text-xs font-semibold text-[#222d32]">
                  <th className="py-2 px-2.5">ID</th>
                  <th className="py-2 px-2.5">Nama Tamu</th>
                  <th className="py-2 px-2.5">Asal / Instansi</th>
                  <th className="py-2 px-2.5">Keperluan</th>
                  <th className="py-2 px-2.5">Menemui</th>
                  <th className="py-2 px-2.5">Tanggal &amp; Jam</th>
                  <th className="py-2 px-2.5">Kategori</th>
                  {canEdit && onDeleteVisitor && (
                    <th className="no-print py-2 px-2.5 text-center whitespace-nowrap">Aksi</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {filteredVisitors.length === 0 ? (
                  <tr>
                    <td
                      colSpan={canEdit && onDeleteVisitor ? 8 : 7}
                      className="py-8 text-center text-slate-400"
                    >
                      Belum ada data tamu pada periode ini.
                    </td>
                  </tr>
                ) : (
                  filteredVisitors.map((v) => (
                    <tr key={v.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-2 px-2.5 font-mono tabular-nums">{v.id}</td>
                      <td className="py-2 px-2.5 font-medium text-slate-800">{v.visitorName}</td>
                      <td className="py-2 px-2.5 text-slate-700">{v.origin}</td>
                      <td className="py-2 px-2.5 text-slate-700">{v.purpose}</td>
                      <td className="py-2 px-2.5 text-slate-700">{v.hostName}</td>
                      <td className="py-2 px-2.5 tabular-nums whitespace-nowrap">
                        {formatIndonesianDate(v.visitDate)} · {v.checkInTime}
                      </td>
                      <td className="py-2 px-2.5 text-slate-600 whitespace-nowrap">
                        {v.category}
                      </td>
                      {canEdit && onDeleteVisitor && (
                        <td className="no-print py-2 px-2.5 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                type: 'tamu',
                                id: v.id,
                                label: v.visitorName,
                              })
                            }
                            title="Hapus"
                            aria-label={`Hapus ${v.visitorName}`}
                            className="inline-flex items-center justify-center p-1.5 rounded-sm bg-[#dd4b39] hover:bg-[#c63e2d] text-white transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-800 bg-slate-50 font-semibold text-xs text-[#222d32]">
                  <td colSpan={canEdit && onDeleteVisitor ? 8 : 7} className="py-2.5 px-2.5">
                    Total Kunjungan / Kehadiran: {filteredVisitors.length} tamu
                  </td>
                </tr>
              </tfoot>
            </table>
          )}
        </div>

        {/* Official Signature & Footer */}
        <OfficialSignatureBlock
          date={todayIso}
          signerTitle="Kepala Majlis"
          signerName={headSignerName}
          footerLeftNote={`Dicetak oleh: ${profile.name} · ${formatIndonesianDate(todayIso)}`}
        />
      </section>

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="Hapus Data Laporan"
        message={`Apakah Anda yakin ingin menghapus "${deleteTarget?.label}" dari data organisasi? Tindakan ini tidak dapat dibatalkan.`}
      />
    </div>
  );
};
