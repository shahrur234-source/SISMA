import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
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
  BendaharaUtamaCategory,
  BendaharaUtamaRecord,
  MemberRecord,
} from '../types/sisma';
import { ConfirmModal, formatIndonesianDate, formatRupiah, Modal } from './SharedUI';

interface BendaharaUtamaViewProps {
  records: BendaharaUtamaRecord[];
  members: MemberRecord[];
  canEdit?: boolean;
  defaultPicName?: string;
  onAdd: (item: Omit<BendaharaUtamaRecord, 'id'>) => void;
  onUpdate: (updated: BendaharaUtamaRecord) => void;
  onDelete: (id: string) => void;
}

const INCOME_CATEGORIES: readonly BendaharaUtamaCategory[] = [
  'Infaq & Shodaqoh',
  'Donatur Tetap',
  'Iuran Kas Majlis',
  'Lain-lain',
];

const EXPENSE_CATEGORIES: readonly BendaharaUtamaCategory[] = [
  'Operasional & Listrik',
  'Konsumsi Majlis',
  'Perlengkapan & Aset',
  'Dana Sosial & Santunan',
  'Lain-lain',
];

const ALL_CATEGORIES: readonly BendaharaUtamaCategory[] = [
  'Infaq & Shodaqoh',
  'Donatur Tetap',
  'Iuran Kas Majlis',
  'Dana Sosial & Santunan',
  'Operasional & Listrik',
  'Perlengkapan & Aset',
  'Konsumsi Majlis',
  'Lain-lain',
];

const PAYMENT_METHODS = ['Tunai', 'Transfer Bank', 'QRIS'] as const;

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
  return `${num}/BU-HF/${romanMonth}/${year}`;
}

export const BendaharaUtamaView: React.FC<BendaharaUtamaViewProps> = ({
  records,
  members,
  canEdit = false,
  defaultPicName = 'Bendahara Utama',
  onAdd,
  onUpdate,
  onDelete,
}) => {
  const [typeFilter, setTypeFilter] = useState<'Semua' | 'Pemasukan' | 'Pengeluaran'>('Semua');
  const [categoryFilter, setCategoryFilter] = useState<'Semua' | BendaharaUtamaCategory>('Semua');
  const [searchQuery, setSearchQuery] = useState('');

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<BendaharaUtamaRecord | null>(null);
  const [detailItem, setDetailItem] = useState<BendaharaUtamaRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BendaharaUtamaRecord | null>(null);
  const [formError, setFormError] = useState('');

  const todayIso = new Date().toISOString().slice(0, 10);
  const [formData, setFormData] = useState<{
    txNumber: string;
    title: string;
    type: 'Pemasukan' | 'Pengeluaran';
    category: BendaharaUtamaCategory;
    amount: string;
    date: string;
    sourceOrRecipient: string;
    paymentMethod: 'Tunai' | 'Transfer Bank' | 'QRIS';
    picName: string;
    notes: string;
  }>({
    txNumber: buildSuggestedTxNumber(records.length, todayIso),
    title: '',
    type: 'Pemasukan',
    category: 'Infaq & Shodaqoh',
    amount: '',
    date: todayIso,
    sourceOrRecipient: '',
    paymentMethod: 'Tunai',
    picName: defaultPicName,
    notes: '',
  });

  const stats = useMemo(() => {
    let totalIncome = 0;
    let totalExpense = 0;
    let incomeCount = 0;
    let expenseCount = 0;
    for (const rec of records) {
      if (rec.type === 'Pemasukan') {
        totalIncome += rec.amount || 0;
        incomeCount += 1;
      } else {
        totalExpense += rec.amount || 0;
        expenseCount += 1;
      }
    }
    return {
      totalIncome,
      totalExpense,
      balance: totalIncome - totalExpense,
      incomeCount,
      expenseCount,
      totalCount: records.length,
    };
  }, [records]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records
      .filter((item) => {
        const matchType = typeFilter === 'Semua' || item.type === typeFilter;
        const matchCategory = categoryFilter === 'Semua' || item.category === categoryFilter;
        const matchQuery =
          !q ||
          item.txNumber.toLowerCase().includes(q) ||
          item.title.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          (item.sourceOrRecipient || '').toLowerCase().includes(q) ||
          item.picName.toLowerCase().includes(q) ||
          (item.notes || '').toLowerCase().includes(q);
        return matchType && matchCategory && matchQuery;
      })
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [records, typeFilter, categoryFilter, searchQuery]);

  const openCreateModal = (initialType?: 'Pemasukan' | 'Pengeluaran') => {
    if (!canEdit) return;
    const today = new Date().toISOString().slice(0, 10);
    const treasurerMember = members.find((m) =>
      m.position.trim().toLowerCase().includes('bendahara')
    );
    const chosenType =
      initialType || (typeFilter === 'Pengeluaran' ? 'Pengeluaran' : 'Pemasukan');
    setEditingItem(null);
    setFormData({
      txNumber: buildSuggestedTxNumber(records.length, today),
      title: '',
      type: chosenType,
      category: chosenType === 'Pemasukan' ? 'Infaq & Shodaqoh' : 'Operasional & Listrik',
      amount: '',
      date: today,
      sourceOrRecipient: '',
      paymentMethod: 'Tunai',
      picName: defaultPicName || treasurerMember?.name || 'Bendahara Utama',
      notes: '',
    });
    setFormError('');
    setFormModalOpen(true);
  };

  const openEditModal = (item: BendaharaUtamaRecord) => {
    if (!canEdit) return;
    setEditingItem(item);
    setFormData({
      txNumber: item.txNumber,
      title: item.title,
      type: item.type,
      category: item.category,
      amount: String(item.amount || ''),
      date: item.date,
      sourceOrRecipient: item.sourceOrRecipient || '',
      paymentMethod: item.paymentMethod || 'Tunai',
      picName: item.picName,
      notes: item.notes || '',
    });
    setFormError('');
    setFormModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const numericAmount = Number(formData.amount.replace(/[^\d]/g, ''));
    if (!formData.txNumber.trim() || !formData.title.trim()) {
      setFormError('Nomor bukti dan uraian transaksi wajib diisi.');
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setFormError('Nominal transaksi harus lebih dari Rp 0.');
      return;
    }

    const cleanPayload: Omit<BendaharaUtamaRecord, 'id'> = {
      txNumber: formData.txNumber.trim(),
      title: formData.title.trim(),
      type: formData.type,
      category: formData.category,
      amount: numericAmount,
      date: formData.date || todayIso,
      sourceOrRecipient: formData.sourceOrRecipient.trim() || undefined,
      paymentMethod: formData.paymentMethod,
      picName: formData.picName.trim() || defaultPicName || 'Bendahara Utama',
      notes: formData.notes.trim() || undefined,
    };

    if (editingItem) {
      onUpdate({ ...cleanPayload, id: editingItem.id });
    } else {
      onAdd(cleanPayload);
    }
    setFormModalOpen(false);
  };

  const handleExportCsv = () => {
    const header = [
      'ID',
      'No. Bukti',
      'Tanggal',
      'Jenis',
      'Kategori',
      'Uraian Transaksi',
      'Dari / Kepada',
      'Metode',
      'Nominal (Rp)',
      'Penanggung Jawab',
      'Catatan',
    ];
    const escapeCell = (val: string | number) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = filtered.map((rec) =>
      [
        rec.id,
        rec.txNumber,
        rec.date,
        rec.type,
        rec.category,
        rec.title,
        rec.sourceOrRecipient || '-',
        rec.paymentMethod || 'Tunai',
        rec.amount,
        rec.picName,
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
    link.download = `bendahara-utama-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const activeCategoryOptions =
    formData.type === 'Pemasukan' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;

  return (
    <div className="space-y-4">
      {/* Compact Summary Strip */}
      <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          <div className="px-4 py-3">
            <p className="text-xs text-slate-500">Total Pemasukan</p>
            <p className="mt-1 text-lg sm:text-xl font-bold text-[#008d4c] font-mono tabular-nums">
              {formatRupiah(stats.totalIncome)}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-xs text-slate-500">Total Pengeluaran</p>
            <p className="mt-1 text-lg sm:text-xl font-bold text-[#dd4b39] font-mono tabular-nums">
              {formatRupiah(stats.totalExpense)}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-xs text-slate-500">Saldo Kas Utama</p>
            <p
              className={`mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums ${
                stats.balance >= 0 ? 'text-[#0f72c3]' : 'text-[#dd4b39]'
              }`}
            >
              {formatRupiah(stats.balance)}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-xs text-slate-500">Catatan Transaksi</p>
            <p className="mt-1 text-lg sm:text-xl font-bold text-[#222d32] font-mono tabular-nums">
              {stats.totalCount}{' '}
              <span className="text-xs font-normal text-slate-500">
                ({stats.incomeCount} masuk · {stats.expenseCount} keluar)
              </span>
            </p>
          </div>
        </div>
      </section>

      {/* Main Ledger Card */}
      <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 px-4 py-3.5 border-b border-slate-200">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-sm">
            {(['Semua', 'Pemasukan', 'Pengeluaran'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setTypeFilter(tab)}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as 'Semua' | BendaharaUtamaCategory)
              }
              aria-label="Filter kategori kas utama"
              className="min-h-[38px] px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
            >
              <option value="Semua">Semua Kategori</option>
              {ALL_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <div className="flex items-center border border-slate-300 rounded-sm overflow-hidden bg-white focus-within:border-[#0f72c3]">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari uraian atau no. bukti..."
                aria-label="Cari catatan bendahara utama"
                className="w-44 sm:w-52 px-3 py-1.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
              />
              <span className="px-2.5 py-2 bg-slate-100 text-slate-500 border-l border-slate-300">
                <Search className="w-4 h-4" />
              </span>
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Ekspor CSV</span>
            </button>

            {canEdit && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openCreateModal('Pemasukan')}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <PlusCircle className="w-4 h-4" />
                  <span>Tulis Pemasukan</span>
                </button>
                <button
                  type="button"
                  onClick={() => openCreateModal('Pengeluaran')}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#dd4b39] hover:bg-[#c63e2d] rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <PlusCircle className="w-4 h-4" />
                  <span>Tulis Pengeluaran</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {!canEdit ? (
          <div className="px-4 py-2.5 bg-sky-50 border-b border-sky-100 text-xs text-[#0c5da1]">
            Mode Lihat Saja · Hanya jabatan Bendahara dan Administrator yang dapat menulis, mengedit, atau menghapus catatan Kas Bendahara Utama.
          </div>
        ) : (
          <div className="px-4 py-2.5 bg-emerald-50 border-b border-emerald-100 text-xs text-[#008d4c] flex items-center gap-2">
            <Wallet className="w-4 h-4 shrink-0" />
            <span>
              Akses Edit Aktif (Bendahara Utama / Administrator) · Catat seluruh pemasukan dan pengeluaran kas utama majlis di sini.
            </span>
          </div>
        )}

        {/* Mobile List View */}
        <div className="md:hidden divide-y divide-slate-100">
          {filtered.length === 0 ? (
            <div className="py-10 px-4 text-center space-y-3">
              <p className="text-sm font-medium text-slate-600">
                Belum ada catatan pemasukan atau pengeluaran pada filter ini.
              </p>
              {canEdit && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => openCreateModal('Pemasukan')}
                    className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm transition-colors cursor-pointer"
                  >
                    <PlusCircle className="w-4 h-4" />
                    <span>Tulis Pemasukan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openCreateModal('Pengeluaran')}
                    className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#dd4b39] hover:bg-[#c63e2d] rounded-sm transition-colors cursor-pointer"
                  >
                    <PlusCircle className="w-4 h-4" />
                    <span>Tulis Pengeluaran</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            filtered.map((item) => {
              const isIncome = item.type === 'Pemasukan';
              return (
                <div
                  key={item.id}
                  onClick={() => setDetailItem(item)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setDetailItem(item);
                    }
                  }}
                  className="px-4 py-3.5 hover:bg-slate-50/80 transition-colors cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[#222d32] leading-snug">
                        {item.title}
                      </p>
                      <p className="text-xs text-slate-500 mt-1 truncate">
                        {item.category} · {formatIndonesianDate(item.date)} ·{' '}
                        {item.paymentMethod || 'Tunai'}
                      </p>
                      {item.sourceOrRecipient && (
                        <p className="text-xs text-slate-500 mt-0.5 truncate">
                          {isIncome ? 'Dari: ' : 'Kepada: '}
                          {item.sourceOrRecipient}
                        </p>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <p
                        className={`text-sm font-bold font-mono tabular-nums ${
                          isIncome ? 'text-[#008d4c]' : 'text-[#dd4b39]'
                        }`}
                      >
                        {isIncome ? '+' : '-'} {formatRupiah(item.amount)}
                      </p>
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-medium mt-0.5 ${
                          isIncome ? 'text-[#008d4c]' : 'text-[#dd4b39]'
                        }`}
                      >
                        {isIncome ? (
                          <ArrowDownLeft className="w-3 h-3 shrink-0" />
                        ) : (
                          <ArrowUpRight className="w-3 h-3 shrink-0" />
                        )}
                        <span>{item.type}</span>
                      </span>
                    </div>
                  </div>
                  {canEdit && (
                    <div
                      className="flex items-center justify-end gap-2 mt-2.5 pt-2 border-t border-slate-100"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(item)}
                        className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1 text-xs font-medium text-[#dd4b39] bg-red-50 hover:bg-red-100 rounded-sm cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Hapus</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Ledger Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-[#222d32]">
                <th className="py-2.5 px-4 whitespace-nowrap">No. Bukti</th>
                <th className="py-2.5 px-4">Uraian &amp; Kategori</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Jenis</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Metode</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Nominal</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Tanggal</th>
                <th className="py-2.5 px-4 text-center whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 px-4 text-center">
                    <p className="text-slate-600 font-medium">
                      Belum ada catatan pemasukan atau pengeluaran pada filter ini.
                    </p>
                    <p className="text-xs text-slate-400 mt-1">
                      {canEdit
                        ? 'Catat pemasukan atau pengeluaran kas utama majlis menggunakan tombol di atas.'
                        : 'Belum ada transaksi yang dicatat oleh Bendahara Utama.'}
                    </p>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => openCreateModal('Pemasukan')}
                        className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-sm transition-colors cursor-pointer"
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
                          {item.category}
                          {item.sourceOrRecipient ? ` · ${item.sourceOrRecipient}` : ''}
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
                      <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap align-top">
                        {item.paymentMethod || 'Tunai'}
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
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDetailItem(item)}
                            title="Lihat detail"
                            aria-label={`Detail ${item.title}`}
                            className="p-1.5 rounded-sm bg-[#0f72c3] hover:bg-[#0c5da1] text-white transition-colors cursor-pointer"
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
                                className="p-1.5 rounded-sm bg-[#f39c12] hover:bg-[#d9870a] text-white transition-colors cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(item)}
                                title="Hapus catatan"
                                aria-label={`Hapus ${item.title}`}
                                className="p-1.5 rounded-sm bg-[#dd4b39] hover:bg-[#c63e2d] text-white transition-colors cursor-pointer"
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

      {/* Detail Modal */}
      <Modal
        isOpen={Boolean(detailItem)}
        onClose={() => setDetailItem(null)}
        title="Rincian Transaksi Bendahara Utama"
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
              {detailItem.sourceOrRecipient && (
                <p className="text-xs text-[#0f72c3] font-medium mt-0.5">
                  {detailItem.type === 'Pemasukan' ? 'Sumber Dana: ' : 'Penerima: '}
                  {detailItem.sourceOrRecipient}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-3 border-y border-slate-100 text-sm">
              <div>
                <p className="text-xs text-slate-500">Nominal Transaksi</p>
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
                <p className="text-xs text-slate-500">Metode Pembayaran</p>
                <p className="font-medium text-slate-800 mt-0.5">
                  {detailItem.paymentMethod || 'Tunai'}
                </p>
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
              <p className="text-xs text-slate-500 mb-1">Catatan Tambahan</p>
              <p className="text-sm text-slate-700 leading-relaxed bg-slate-50 p-3 rounded-sm border border-slate-200/70">
                {detailItem.notes || 'Tidak ada catatan tambahan.'}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    const target = detailItem;
                    setDetailItem(null);
                    openEditModal(target);
                  }}
                  className="px-4 py-2 text-xs font-medium text-white bg-[#f39c12] hover:bg-[#d9870a] rounded-sm transition-colors whitespace-nowrap cursor-pointer"
                >
                  Edit Catatan
                </button>
              )}
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                className="px-4 py-2 text-xs font-medium text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-sm transition-colors whitespace-nowrap cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Create / Edit & Delete Modals */}
      {canEdit && (
        <>
          <Modal
            isOpen={formModalOpen}
            onClose={() => setFormModalOpen(false)}
            title={
              editingItem
                ? 'Edit Catatan Bendahara Utama'
                : formData.type === 'Pemasukan'
                  ? 'Tulis Pemasukan Kas Utama'
                  : 'Tulis Pengeluaran Kas Utama'
            }
          >
            <form onSubmit={handleSubmit} className="space-y-3.5">
              {formError && (
                <div className="p-2.5 text-xs text-[#dd4b39] bg-red-50 border border-red-200 rounded-sm">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-sm">
                <button
                  type="button"
                  onClick={() =>
                    setFormData((prev) => ({
                      ...prev,
                      type: 'Pemasukan',
                      category: INCOME_CATEGORIES.includes(prev.category)
                        ? prev.category
                        : 'Infaq & Shodaqoh',
                    }))
                  }
                  className={`inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-sm transition-colors cursor-pointer ${
                    formData.type === 'Pemasukan'
                      ? 'bg-[#00a65a] text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ArrowDownLeft className="w-3.5 h-3.5" />
                  <span>Pemasukan</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setFormData((prev) => ({
                      ...prev,
                      type: 'Pengeluaran',
                      category: EXPENSE_CATEGORIES.includes(prev.category)
                        ? prev.category
                        : 'Operasional & Listrik',
                    }))
                  }
                  className={`inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-sm transition-colors cursor-pointer ${
                    formData.type === 'Pengeluaran'
                      ? 'bg-[#dd4b39] text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  <span>Pengeluaran</span>
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Uraian / Keterangan Transaksi
                </label>
                <input
                  type="text"
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  placeholder={
                    formData.type === 'Pemasukan'
                      ? 'Contoh: Infaq kotak amal rutinan atau donatur tetap'
                      : 'Contoh: Pembayaran listrik sekretariat atau santunan'
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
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
                    placeholder="Contoh: 250000"
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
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
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Kategori
                  </label>
                  <select
                    value={formData.category}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        category: e.target.value as BendaharaUtamaCategory,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#0f72c3]"
                  >
                    {activeCategoryOptions.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Metode Pembayaran
                  </label>
                  <select
                    value={formData.paymentMethod}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        paymentMethod: e.target.value as 'Tunai' | 'Transfer Bank' | 'QRIS',
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#0f72c3]"
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nomor Bukti
                  </label>
                  <input
                    type="text"
                    value={formData.txNumber}
                    onChange={(e) => setFormData({ ...formData, txNumber: e.target.value })}
                    placeholder="001/BU-HF/XII/2026"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {formData.type === 'Pemasukan' ? 'Sumber Dana' : 'Penerima / Toko'}
                  </label>
                  <input
                    type="text"
                    value={formData.sourceOrRecipient}
                    onChange={(e) =>
                      setFormData({ ...formData, sourceOrRecipient: e.target.value })
                    }
                    placeholder={
                      formData.type === 'Pemasukan' ? 'Contoh: Hamba Allah' : 'Contoh: PLN / Toko'
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Penanggung Jawab
                  </label>
                  <input
                    type="text"
                    value={formData.picName}
                    onChange={(e) => setFormData({ ...formData, picName: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Catatan Tambahan (Opsional)
                </label>
                <textarea
                  rows={2}
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="Keterangan tambahan atau nomor nota..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setFormModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className={`px-4 py-2 text-xs font-semibold text-white rounded-sm transition-colors cursor-pointer ${
                    formData.type === 'Pemasukan'
                      ? 'bg-[#00a65a] hover:bg-[#008d4c]'
                      : 'bg-[#dd4b39] hover:bg-[#c63e2d]'
                  }`}
                >
                  {editingItem
                    ? 'Simpan Perubahan'
                    : formData.type === 'Pemasukan'
                      ? 'Simpan Pemasukan'
                      : 'Simpan Pengeluaran'}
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
            title="Hapus Catatan Bendahara Utama"
            message={`Apakah Anda yakin ingin menghapus catatan "${deleteTarget?.txNumber} — ${deleteTarget?.title}"?`}
          />
        </>
      )}
    </div>
  );
};
