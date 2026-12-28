import React, { useCallback, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  Eye,
  FileSpreadsheet,
  Pencil,
  PlusCircle,
  Search,
  Trash2,
  Wallet,
} from 'lucide-react';
import {
  ActivityRecord,
  BendaharaKegiatanCategory,
  BendaharaKegiatanRecord,
  BendaharaKegiatanStatus,
  MemberRecord,
} from '../types/sisma';
import {
  ConfirmModal,
  formatIndonesianDate,
  formatRupiah,
  Modal,
  toLocalIsoDate,
} from './SharedUI';

import { LpjkDocumentsSection } from './LpjkDocumentsSection';

interface BendaharaKegiatanViewProps {
  records: BendaharaKegiatanRecord[];
  activities: ActivityRecord[];
  members: MemberRecord[];
  canEdit?: boolean;
  defaultPicName?: string;
  adminSessionToken?: string | null;
  onSubPageTitleChange?: (title: string | null) => void;
  onAdd: (item: Omit<BendaharaKegiatanRecord, 'id'>) => void;
  onUpdate: (updated: BendaharaKegiatanRecord) => void;
  onDelete: (id: string) => void;
}

const CATEGORIES: readonly BendaharaKegiatanCategory[] = [
  'Dana Kas / Anggaran',
  'Donasi & Infaq Acara',
  'Konsumsi & Akomodasi',
  'Perlengkapan & Sound',
  'Santunan & Honor',
  'Lain-lain',
];

const STATUSES: readonly BendaharaKegiatanStatus[] = [
  'Rencana / RAB',
  'Direalisasikan',
  'LPJ Disahkan',
];

const ROMAN_MONTHS = [
  'I',
  'II',
  'III',
  'IV',
  'V',
  'VI',
  'VII',
  'VIII',
  'IX',
  'X',
  'XI',
  'XII',
];

function buildSuggestedTxNumber(count: number, isoDate: string): string {
  const num = String(count + 1).padStart(3, '0');
  const parsedDate = isoDate ? new Date(`${isoDate}T00:00:00`) : new Date();
  const monthIdx = Number.isNaN(parsedDate.getTime())
    ? new Date().getMonth()
    : parsedDate.getMonth();
  const year = Number.isNaN(parsedDate.getTime())
    ? new Date().getFullYear()
    : parsedDate.getFullYear();
  const romanMonth = ROMAN_MONTHS[monthIdx] || 'I';
  return `${num}/BK-HF/${romanMonth}/${year}`;
}

const BendaharaStatusText: React.FC<{ status: BendaharaKegiatanStatus }> = ({ status }) => {
  if (status === 'LPJ Disahkan') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#008d4c]">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>LPJ Disahkan</span>
      </span>
    );
  }
  if (status === 'Direalisasikan') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1277c9]">
        <ClipboardCheck className="w-3.5 h-3.5 shrink-0" />
        <span>Direalisasikan</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#d97706]">
      <Clock className="w-3.5 h-3.5 shrink-0" />
      <span>Rencana / RAB</span>
    </span>
  );
};

export const BendaharaKegiatanView: React.FC<BendaharaKegiatanViewProps> = ({
  records,
  activities,
  members,
  canEdit = false,
  defaultPicName = 'Bendahara Kegiatan',
  adminSessionToken,
  onSubPageTitleChange,
  onAdd,
  onUpdate,
  onDelete,
}) => {
  const [typeFilter, setTypeFilter] = useState<'Semua' | 'Pemasukan' | 'Pengeluaran'>('Semua');
  const [statusFilter, setStatusFilter] = useState<'Semua' | BendaharaKegiatanStatus>('Semua');
  const [searchQuery, setSearchQuery] = useState('');
  const [lpjkReviewActive, setLpjkReviewActive] = useState(false);

  const handleLpjkReviewModeChange = useCallback(
    (reviewSubPageTitle: string | null) => {
      setLpjkReviewActive(Boolean(reviewSubPageTitle));
      onSubPageTitleChange?.(reviewSubPageTitle);
    },
    [onSubPageTitleChange]
  );

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<BendaharaKegiatanRecord | null>(null);
  const [detailItem, setDetailItem] = useState<BendaharaKegiatanRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BendaharaKegiatanRecord | null>(null);
  const [formError, setFormError] = useState('');

  const todayIso = toLocalIsoDate();
  const defaultActivityTitle = activities[0]?.title || 'Kegiatan Rutinan Majlis';
  const [formData, setFormData] = useState<{
    txNumber: string;
    activityTitle: string;
    title: string;
    type: 'Pemasukan' | 'Pengeluaran';
    category: BendaharaKegiatanCategory;
    amount: string;
    date: string;
    picName: string;
    status: BendaharaKegiatanStatus;
    notes: string;
  }>({
    txNumber: buildSuggestedTxNumber(records.length, todayIso),
    activityTitle: defaultActivityTitle,
    title: '',
    type: 'Pengeluaran',
    category: 'Konsumsi & Akomodasi',
    amount: '',
    date: todayIso,
    picName: defaultPicName,
    status: 'Direalisasikan',
    notes: '',
  });

  const stats = useMemo(() => {
    let totalIncome = 0;
    let totalExpense = 0;
    let lpjApproved = 0;
    for (const rec of records) {
      if (rec.type === 'Pemasukan') {
        totalIncome += rec.amount || 0;
      } else {
        totalExpense += rec.amount || 0;
      }
      if (rec.status === 'LPJ Disahkan') {
        lpjApproved += 1;
      }
    }
    return {
      totalIncome,
      totalExpense,
      balance: totalIncome - totalExpense,
      lpjApproved,
      totalCount: records.length,
    };
  }, [records]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((item) => {
      const matchType = typeFilter === 'Semua' || item.type === typeFilter;
      const matchStatus = statusFilter === 'Semua' || item.status === statusFilter;
      const matchQuery =
        !q ||
        item.txNumber.toLowerCase().includes(q) ||
        item.activityTitle.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.picName.toLowerCase().includes(q) ||
        (item.notes || '').toLowerCase().includes(q);
      return matchType && matchStatus && matchQuery;
    });
  }, [records, typeFilter, statusFilter, searchQuery]);

  const activityOptions = useMemo(() => {
    const unique = new Set<string>();
    for (const act of activities) {
      if (act.title.trim()) unique.add(act.title.trim());
    }
    for (const rec of records) {
      if (rec.activityTitle.trim()) unique.add(rec.activityTitle.trim());
    }
    return Array.from(unique);
  }, [activities, records]);

  const openCreateModal = () => {
    if (!canEdit) return;
    const today = toLocalIsoDate();
    const treasurerMember = members.find((m) =>
      m.position.trim().toLowerCase().includes('bendahara')
    );
    const defaultType = typeFilter === 'Pemasukan' ? 'Pemasukan' : 'Pengeluaran';
    setEditingItem(null);
    setFormData({
      txNumber: buildSuggestedTxNumber(records.length, today),
      activityTitle: activityOptions[0] || '',
      title: '',
      type: defaultType,
      category: defaultType === 'Pemasukan' ? 'Donasi & Infaq Acara' : 'Konsumsi & Akomodasi',
      amount: '',
      date: today,
      picName: defaultPicName || treasurerMember?.name || 'Bendahara Kegiatan',
      status: 'Direalisasikan',
      notes: '',
    });
    setFormError('');
    setFormModalOpen(true);
  };

  const openEditModal = (item: BendaharaKegiatanRecord) => {
    if (!canEdit) return;
    setEditingItem(item);
    setFormData({
      txNumber: item.txNumber,
      activityTitle: item.activityTitle,
      title: item.title,
      type: item.type,
      category: item.category,
      amount: String(item.amount || ''),
      date: item.date,
      picName: item.picName,
      status: item.status,
      notes: item.notes || '',
    });
    setFormError('');
    setFormModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const numericAmount = Number(formData.amount.replace(/[^\d]/g, ''));
    if (!formData.txNumber.trim() || !formData.activityTitle.trim() || !formData.title.trim()) {
      setFormError('Nomor bukti, nama kegiatan, dan uraian transaksi wajib diisi.');
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setFormError('Nominal dana kegiatan harus lebih dari Rp 0.');
      return;
    }

    const cleanPayload: Omit<BendaharaKegiatanRecord, 'id'> = {
      txNumber: formData.txNumber.trim(),
      activityTitle: formData.activityTitle.trim(),
      title: formData.title.trim(),
      type: formData.type,
      category: formData.category,
      amount: numericAmount,
      date: formData.date || todayIso,
      picName: formData.picName.trim() || defaultPicName || 'Bendahara Kegiatan',
      status: formData.status,
      notes: formData.notes.trim() || undefined,
    };

    if (editingItem) {
      onUpdate({ ...cleanPayload, id: editingItem.id });
    } else {
      onAdd(cleanPayload);
    }
    setFormModalOpen(false);
  };

  const handleQuickStatusUpdate = (
    item: BendaharaKegiatanRecord,
    nextStatus: BendaharaKegiatanStatus
  ) => {
    if (!canEdit) return;
    const updated = { ...item, status: nextStatus };
    onUpdate(updated);
    setDetailItem(updated);
  };

  const handleExportCsv = () => {
    const header = [
      'ID',
      'No. Bukti',
      'Tanggal',
      'Nama Kegiatan',
      'Uraian Transaksi',
      'Jenis',
      'Kategori',
      'Nominal (Rp)',
      'Penanggung Jawab',
      'Status LPJ',
      'Catatan',
    ];
    const escapeCell = (val: string | number) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = filtered.map((rec) =>
      [
        rec.id,
        rec.txNumber,
        rec.date,
        rec.activityTitle,
        rec.title,
        rec.type,
        rec.category,
        rec.amount,
        rec.picName,
        rec.status,
        rec.notes || '',
      ]
        .map(escapeCell)
        .join(',')
    );
    const csvContent = [header.map(escapeCell).join(','), ...rows].join('\n');
    const blob = new Blob([`\uFEFF${csvContent}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `bendahara-kegiatan-${toLocalIsoDate()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Compact Summary Strip */}
      {!lpjkReviewActive && (
        <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            <div className="px-4 py-3">
              <p className="text-xs text-slate-500">Dana Masuk Kegiatan</p>
              <p className="mt-1 text-lg sm:text-xl font-bold text-[#008d4c] font-mono tabular-nums">
                {formatRupiah(stats.totalIncome)}
              </p>
            </div>
            <div className="px-4 py-3">
              <p className="text-xs text-slate-500">Realisasi Pengeluaran</p>
              <p className="mt-1 text-lg sm:text-xl font-bold text-[#dd4b39] font-mono tabular-nums">
                {formatRupiah(stats.totalExpense)}
              </p>
            </div>
            <div className="px-4 py-3">
              <p className="text-xs text-slate-500">Saldo Dana Kegiatan</p>
              <p
                className={`mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums ${
                  stats.balance >= 0 ? 'text-[#1277c9]' : 'text-[#dd4b39]'
                }`}
              >
                {formatRupiah(stats.balance)}
              </p>
            </div>
            <div className="px-4 py-3">
              <p className="text-xs text-slate-500">LPJ Disahkan</p>
              <p className="mt-1 text-lg sm:text-xl font-bold text-[#222d32] font-mono tabular-nums">
                {stats.lpjApproved}{' '}
                <span className="text-xs font-normal text-slate-500">
                  / {stats.totalCount} pos
                </span>
              </p>
            </div>
          </div>
        </section>
      )}

      {/* LPJK PDF Documents Upload, Review & Download */}
      <LpjkDocumentsSection
        activityOptions={activityOptions}
        canEdit={canEdit}
        defaultPicName={defaultPicName}
        adminSessionToken={adminSessionToken}
        onReviewModeChange={handleLpjkReviewModeChange}
      />

      {/* Main Ledger Table */}
      {!lpjkReviewActive && (
        <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 px-4 py-3.5 border-b border-slate-200">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-sm">
            {(['Semua', 'Pemasukan', 'Pengeluaran'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setTypeFilter(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                  typeFilter === tab
                    ? 'bg-white text-[#222d32] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'Semua' | BendaharaKegiatanStatus)
              }
              aria-label="Filter status LPJ kegiatan"
              className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
            >
              <option value="Semua">Semua Status</option>
              {STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>

            <div className="flex items-center border border-slate-300 rounded-sm overflow-hidden bg-white focus-within:border-[#1277c9]">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari kegiatan atau uraian..."
                aria-label="Cari catatan bendahara kegiatan"
                className="w-44 sm:w-56 px-3 py-1.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
              />
              <span className="px-2.5 py-1.5 bg-slate-100 text-slate-500 border-l border-slate-300">
                <Search className="w-4 h-4" />
              </span>
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Ekspor CSV</span>
            </button>

            {canEdit && (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm transition-colors whitespace-nowrap shrink-0"
              >
                <PlusCircle className="w-4 h-4" />
                <span>Catat Dana Kegiatan</span>
              </button>
            )}
          </div>
        </div>

        {!canEdit ? (
          <div className="px-4 py-2.5 bg-sky-50 border-b border-sky-100 text-xs text-[#0e62a8]">
            Mode Lihat Saja · Hanya jabatan Bendahara Kegiatan dan Administrator yang dapat menambah, mengedit, atau mengesahkan LPJ Keuangan Kegiatan.
          </div>
        ) : (
          <div className="px-4 py-2.5 bg-emerald-50 border-b border-emerald-100 text-xs text-[#008d4c] flex items-center gap-2">
            <Wallet className="w-4 h-4 shrink-0" />
            <span>
              Akses Edit Aktif (Bendahara Kegiatan / Administrator) · Anda dapat mencatat pemasukan acara, realisasi anggaran, dan pengesahan LPJ kegiatan.
            </span>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-[#222d32]">
                <th className="py-2.5 px-4 whitespace-nowrap">No. Bukti</th>
                <th className="py-2.5 px-4">Kegiatan &amp; Uraian</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Jenis</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Nominal</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Tanggal</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Status LPJ</th>
                <th className="py-2.5 px-4 text-center whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 px-4 text-center">
                    <p className="text-slate-600 font-medium">
                      Belum ada catatan keuangan kegiatan pada filter ini.
                    </p>
                    <p className="text-xs text-slate-400 mt-1">
                      {canEdit
                        ? 'Catat anggaran masuk, pengeluaran operasional acara, atau laporan LPJ kegiatan.'
                        : 'Belum ada catatan keuangan yang diinput oleh Bendahara Kegiatan.'}
                    </p>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={openCreateModal}
                        className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm transition-colors"
                      >
                        <FileSpreadsheet className="w-4 h-4" />
                        <span>Catat Transaksi Pertama</span>
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filtered.map((item) => {
                  const isIncome = item.type === 'Pemasukan';
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/90 transition-colors">
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap align-top">
                        {item.txNumber}
                      </td>
                      <td className="py-2.5 px-4 min-w-[220px] align-top">
                        <p className="font-medium text-slate-800">{item.title}</p>
                        <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">
                          {item.activityTitle} · {item.category}
                        </p>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap align-top">
                        {isIncome ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#008d4c]">
                            <ArrowDownLeft className="w-3.5 h-3.5 shrink-0" />
                            <span>Pemasukan</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#dd4b39]">
                            <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                            <span>Pengeluaran</span>
                          </span>
                        )}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono text-xs font-semibold tabular-nums whitespace-nowrap align-top ${
                          isIncome ? 'text-[#008d4c]' : 'text-[#dd4b39]'
                        }`}
                      >
                        {isIncome ? '+' : '-'} {formatRupiah(item.amount)}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap align-top">
                        {formatIndonesianDate(item.date)}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap align-top">
                        <BendaharaStatusText status={item.status} />
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap align-top">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDetailItem(item)}
                            title="Lihat detail"
                            aria-label={`Detail ${item.title}`}
                            className="p-1.5 rounded-sm bg-[#1277c9] hover:bg-[#0e62a8] text-white transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(item)}
                                title="Edit catatan"
                                aria-label={`Edit ${item.title}`}
                                className="p-1.5 rounded-sm bg-[#f39c12] hover:bg-[#d9870a] text-white transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(item)}
                                title="Hapus catatan"
                                aria-label={`Hapus ${item.title}`}
                                className="p-1.5 rounded-sm bg-[#dd4b39] hover:bg-[#c63e2d] text-white transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        </section>
      )}

      {/* Detail Modal */}
      <Modal
        isOpen={Boolean(detailItem)}
        onClose={() => setDetailItem(null)}
        title="Rincian Keuangan Kegiatan"
      >
        {detailItem && (
          <div className="space-y-4">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className="font-mono tabular-nums">{detailItem.txNumber}</span>
                <span aria-hidden="true">·</span>
                <span>{detailItem.type}</span>
                <span aria-hidden="true">·</span>
                <span>{detailItem.category}</span>
              </div>
              <h3 className="text-lg font-semibold text-[#222d32] mt-1">
                {detailItem.title}
              </h3>
              <p className="text-xs text-[#1277c9] font-medium mt-0.5">
                Kegiatan: {detailItem.activityTitle}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-3 border-y border-slate-100 text-sm">
              <div>
                <p className="text-xs text-slate-500">Nominal Dana</p>
                <p
                  className={`font-mono font-bold tabular-nums mt-0.5 ${
                    detailItem.type === 'Pemasukan' ? 'text-[#008d4c]' : 'text-[#dd4b39]'
                  }`}
                >
                  {detailItem.type === 'Pemasukan' ? '+' : '-'}{' '}
                  {formatRupiah(detailItem.amount)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Status LPJ</p>
                <div className="mt-1">
                  <BendaharaStatusText status={detailItem.status} />
                </div>
              </div>
              <div>
                <p className="text-xs text-slate-500">Tanggal Transaksi</p>
                <p className="font-mono text-slate-800 tabular-nums mt-0.5">
                  {formatIndonesianDate(detailItem.date)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Penanggung Jawab</p>
                <p className="font-medium text-slate-800 mt-0.5">
                  {detailItem.picName}
                </p>
              </div>
            </div>

            <div>
              <p className="text-xs text-slate-500 mb-1">Catatan / Keterangan Bukti</p>
              <p className="text-sm text-slate-700 leading-relaxed bg-slate-50 p-3 rounded-sm border border-slate-200/70">
                {detailItem.notes || 'Tidak ada catatan tambahan.'}
              </p>
            </div>

            {canEdit && (
              <div className="pt-2 border-t border-slate-100">
                <p className="text-xs font-medium text-slate-600 mb-2">
                  Ubah Status Realisasi / LPJ
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {STATUSES.map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => handleQuickStatusUpdate(detailItem, st)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-sm border transition-colors whitespace-nowrap shrink-0 ${
                        detailItem.status === st
                          ? 'bg-[#1277c9] text-white border-[#1277c9]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    const target = detailItem;
                    setDetailItem(null);
                    openEditModal(target);
                  }}
                  className="px-4 py-2 text-xs font-medium text-white bg-[#f39c12] hover:bg-[#d9870a] rounded-sm transition-colors whitespace-nowrap"
                >
                  Edit Catatan
                </button>
              )}
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                className="px-4 py-2 text-xs font-medium text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm transition-colors whitespace-nowrap"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Edit & Delete Modals */}
      {canEdit && (
        <>
          <Modal
            isOpen={formModalOpen}
            onClose={() => setFormModalOpen(false)}
            title={editingItem ? 'Edit Catatan Bendahara Kegiatan' : 'Catat Keuangan Kegiatan'}
          >
            <form onSubmit={handleSubmit} className="space-y-3.5">
              {formError && (
                <div className="p-2.5 text-xs text-[#dd4b39] bg-red-50 border border-red-200 rounded-sm">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Jenis Transaksi
                  </label>
                  <select
                    value={formData.type}
                    onChange={(e) => {
                      const nextType = e.target.value as 'Pemasukan' | 'Pengeluaran';
                      setFormData((prev) => ({
                        ...prev,
                        type: nextType,
                        category:
                          nextType === 'Pemasukan'
                            ? 'Donasi & Infaq Acara'
                            : 'Konsumsi & Akomodasi',
                      }));
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#1277c9]"
                  >
                    <option value="Pemasukan">Pemasukan</option>
                    <option value="Pengeluaran">Pengeluaran</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Kategori Pos
                  </label>
                  <select
                    value={formData.category}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        category: e.target.value as BendaharaKegiatanCategory,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#1277c9]"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Kegiatan / Program
                </label>
                <input
                  type="text"
                  list="bendahara-kegiatan-activity-list"
                  value={formData.activityTitle}
                  onChange={(e) =>
                    setFormData({ ...formData, activityTitle: e.target.value })
                  }
                  placeholder="Contoh: Maulid Akbar / Rutinan Malam Jumat"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                  required
                />
                <datalist id="bendahara-kegiatan-activity-list">
                  {activityOptions.map((actTitle) => (
                    <option key={actTitle} value={actTitle} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Uraian / Keperluan Transaksi
                </label>
                <input
                  type="text"
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  placeholder="Contoh: Konsumsi jamaah, sewa sound system, atau donatur acara"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nominal (Rp)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={formData.amount}
                    onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
                    placeholder="Contoh: 500000"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tanggal
                  </label>
                  <input
                    type="date"
                    value={formData.date}
                    onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nomor Bukti / Kwitansi
                  </label>
                  <input
                    type="text"
                    value={formData.txNumber}
                    onChange={(e) => setFormData({ ...formData, txNumber: e.target.value })}
                    placeholder="004/BK-HF/XII/2026"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Status LPJ
                  </label>
                  <select
                    value={formData.status}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        status: e.target.value as BendaharaKegiatanStatus,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#1277c9]"
                  >
                    {STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Penanggung Jawab
                  </label>
                  <input
                    type="text"
                    value={formData.picName}
                    onChange={(e) => setFormData({ ...formData, picName: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Catatan / Rincian Nota (Opsional)
                </label>
                <textarea
                  rows={3}
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="Keterangan tambahan, nomor nota toko, atau catatan LPJ..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setFormModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm transition-colors"
                >
                  {editingItem ? 'Simpan Perubahan' : 'Simpan Catatan'}
                </button>
              </div>
            </form>
          </Modal>

          <ConfirmModal
            isOpen={Boolean(deleteTarget)}
            onClose={() => setDeleteTarget(null)}
            onConfirm={() => {
              if (deleteTarget && canEdit) onDelete(deleteTarget.id);
            }}
            title="Hapus Catatan Bendahara Kegiatan"
            message={`Apakah Anda yakin ingin menghapus catatan "${deleteTarget?.txNumber} — ${deleteTarget?.title}"? Tindakan ini tidak dapat dibatalkan.`}
          />
        </>
      )}
    </div>
  );
};
