import React, { useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileCheck2,
  FilePlus2,
  FileText,
  Pencil,
  Search,
  Trash2,
} from 'lucide-react';
import {
  MemberRecord,
  SekretarisDocCategory,
  SekretarisDocStatus,
  SekretarisRecord,
} from '../types/sisma';
import { ConfirmModal, formatIndonesianDate, Modal } from './SharedUI';

interface SekretarisViewProps {
  documents: SekretarisRecord[];
  members: MemberRecord[];
  canEdit?: boolean;
  defaultPicName?: string;
  onAdd: (item: Omit<SekretarisRecord, 'id'>) => void;
  onUpdate: (updated: SekretarisRecord) => void;
  onDelete: (id: string) => void;
}

const CATEGORIES: readonly SekretarisDocCategory[] = [
  'Surat Masuk',
  'Surat Keluar',
  'Notulen Rapat',
  'Proposal & SK',
];

const STATUSES: readonly SekretarisDocStatus[] = [
  'Draft',
  'Diproses',
  'Disahkan',
  'Diarsipkan',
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

function buildSuggestedDocNumber(
  category: SekretarisDocCategory,
  count: number,
  isoDate: string
): string {
  const num = String(count + 1).padStart(3, '0');
  const parsedDate = isoDate ? new Date(`${isoDate}T00:00:00`) : new Date();
  const monthIdx = Number.isNaN(parsedDate.getTime())
    ? new Date().getMonth()
    : parsedDate.getMonth();
  const year = Number.isNaN(parsedDate.getTime())
    ? new Date().getFullYear()
    : parsedDate.getFullYear();
  const romanMonth = ROMAN_MONTHS[monthIdx] || 'I';

  const prefix =
    category === 'Surat Masuk'
      ? 'SM'
      : category === 'Surat Keluar'
        ? 'SEK-HF'
        : category === 'Notulen Rapat'
          ? 'NOT-HF'
          : 'SK-HF';

  return `${num}/${prefix}/${romanMonth}/${year}`;
}

const SekretarisStatusText: React.FC<{ status: SekretarisDocStatus }> = ({ status }) => {
  if (status === 'Disahkan') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#008d4c]">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>Disahkan</span>
      </span>
    );
  }
  if (status === 'Diproses') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#d97706]">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>Diproses</span>
      </span>
    );
  }
  if (status === 'Diarsipkan') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0f72c3]">
        <Archive className="w-3.5 h-3.5 shrink-0" />
        <span>Diarsipkan</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
      <FileText className="w-3.5 h-3.5 shrink-0" />
      <span>Draft</span>
    </span>
  );
};

export const SekretarisView: React.FC<SekretarisViewProps> = ({
  documents,
  members,
  canEdit = false,
  defaultPicName = 'Sekretaris Majlis',
  onAdd,
  onUpdate,
  onDelete,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<'Semua' | SekretarisDocCategory>('Semua');
  const [statusFilter, setStatusFilter] = useState<'Semua' | SekretarisDocStatus>('Semua');
  const [searchQuery, setSearchQuery] = useState('');

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<SekretarisRecord | null>(null);
  const [detailItem, setDetailItem] = useState<SekretarisRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SekretarisRecord | null>(null);
  const [formError, setFormError] = useState('');

  const todayIso = new Date().toISOString().slice(0, 10);
  const [formData, setFormData] = useState<Omit<SekretarisRecord, 'id'>>({
    docNumber: buildSuggestedDocNumber('Surat Keluar', documents.length, todayIso),
    title: '',
    category: 'Surat Keluar',
    date: todayIso,
    senderOrRecipient: '',
    picName: defaultPicName,
    status: 'Draft',
    summary: '',
    attachmentNote: '',
  });

  const stats = useMemo(() => {
    let suratMasuk = 0;
    let suratKeluar = 0;
    let notulen = 0;
    let proposalSk = 0;
    for (const doc of documents) {
      if (doc.category === 'Surat Masuk') suratMasuk += 1;
      else if (doc.category === 'Surat Keluar') suratKeluar += 1;
      else if (doc.category === 'Notulen Rapat') notulen += 1;
      else if (doc.category === 'Proposal & SK') proposalSk += 1;
    }
    return {
      total: documents.length,
      suratMasuk,
      suratKeluar,
      notulenAndSk: notulen + proposalSk,
    };
  }, [documents]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter((item) => {
      const matchCategory = categoryFilter === 'Semua' || item.category === categoryFilter;
      const matchStatus = statusFilter === 'Semua' || item.status === statusFilter;
      const matchQuery =
        !q ||
        item.docNumber.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.senderOrRecipient.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.picName.toLowerCase().includes(q);
      return matchCategory && matchStatus && matchQuery;
    });
  }, [documents, categoryFilter, statusFilter, searchQuery]);

  const openCreateModal = () => {
    if (!canEdit) return;
    const today = new Date().toISOString().slice(0, 10);
    const defaultCategory: SekretarisDocCategory =
      categoryFilter === 'Semua' ? 'Surat Keluar' : categoryFilter;
    const secretaryMember = members.find((m) =>
      m.position.trim().toLowerCase().includes('sekretaris')
    );
    setEditingItem(null);
    setFormData({
      docNumber: buildSuggestedDocNumber(defaultCategory, documents.length, today),
      title: '',
      category: defaultCategory,
      date: today,
      senderOrRecipient: '',
      picName: defaultPicName || secretaryMember?.name || 'Sekretaris Majlis',
      status: 'Draft',
      summary: '',
      attachmentNote: '',
    });
    setFormError('');
    setFormModalOpen(true);
  };

  const openEditModal = (item: SekretarisRecord) => {
    if (!canEdit) return;
    setEditingItem(item);
    setFormData({
      docNumber: item.docNumber,
      title: item.title,
      category: item.category,
      date: item.date,
      senderOrRecipient: item.senderOrRecipient,
      picName: item.picName,
      status: item.status,
      summary: item.summary,
      attachmentNote: item.attachmentNote || '',
    });
    setFormError('');
    setFormModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    if (!formData.docNumber.trim() || !formData.title.trim()) {
      setFormError('Nomor dokumen dan perihal/judul surat wajib diisi.');
      return;
    }
    const cleanPayload: Omit<SekretarisRecord, 'id'> = {
      docNumber: formData.docNumber.trim(),
      title: formData.title.trim(),
      category: formData.category,
      date: formData.date || todayIso,
      senderOrRecipient: formData.senderOrRecipient.trim() || '-',
      picName: formData.picName.trim() || defaultPicName || 'Sekretaris Majlis',
      status: formData.status,
      summary: formData.summary.trim(),
      attachmentNote: formData.attachmentNote?.trim() || undefined,
    };

    if (editingItem) {
      onUpdate({ ...cleanPayload, id: editingItem.id });
    } else {
      onAdd(cleanPayload);
    }
    setFormModalOpen(false);
  };

  const handleQuickStatusUpdate = (item: SekretarisRecord, nextStatus: SekretarisDocStatus) => {
    if (!canEdit) return;
    const updated = { ...item, status: nextStatus };
    onUpdate(updated);
    setDetailItem(updated);
  };

  const handleExportCsv = () => {
    const header = [
      'ID',
      'Nomor Dokumen',
      'Tanggal',
      'Kategori',
      'Perihal / Judul',
      'Asal / Tujuan',
      'Penanggung Jawab',
      'Status',
      'Ringkasan',
      'Lampiran',
    ];
    const escapeCell = (val: string) => `"${String(val || '').replace(/"/g, '""')}"`;
    const rows = filtered.map((doc) =>
      [
        doc.id,
        doc.docNumber,
        doc.date,
        doc.category,
        doc.title,
        doc.senderOrRecipient,
        doc.picName,
        doc.status,
        doc.summary,
        doc.attachmentNote || '',
      ]
        .map(escapeCell)
        .join(',')
    );
    const csvContent = [header.map(escapeCell).join(','), ...rows].join('\n');
    const blob = new Blob([`\uFEFF${csvContent}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `administrasi-sekretaris-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Compact Summary Strip (1px hairline grid, tabular figures) */}
      <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          <div className="px-4 py-3">
            <p className="text-xs text-slate-500">Total Arsip Surat &amp; Dokumen</p>
            <p className="mt-1 text-xl font-bold text-[#222d32] font-mono tabular-nums">
              {stats.total}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-xs text-slate-500">Surat Masuk</p>
            <p className="mt-1 text-xl font-bold text-[#0f72c3] font-mono tabular-nums">
              {stats.suratMasuk}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-xs text-slate-500">Surat Keluar</p>
            <p className="mt-1 text-xl font-bold text-[#008d4c] font-mono tabular-nums">
              {stats.suratKeluar}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-xs text-slate-500">Notulen Rapat &amp; SK</p>
            <p className="mt-1 text-xl font-bold text-[#d97706] font-mono tabular-nums">
              {stats.notulenAndSk}
            </p>
          </div>
        </div>
      </section>

      {/* Main Administration Table */}
      <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 px-4 py-3.5 border-b border-slate-200">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-sm">
            {(['Semua', ...CATEGORIES] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setCategoryFilter(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                  categoryFilter === tab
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
                setStatusFilter(e.target.value as 'Semua' | SekretarisDocStatus)
              }
              aria-label="Filter status dokumen"
              className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
            >
              <option value="Semua">Semua Status</option>
              {STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>

            <div className="flex items-center border border-slate-300 rounded-sm overflow-hidden bg-white focus-within:border-[#0f72c3]">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari no. surat atau perihal..."
                aria-label="Cari dokumen administrasi sekretaris"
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
                <FilePlus2 className="w-4 h-4" />
                <span>Tambah Dokumen</span>
              </button>
            )}
          </div>
        </div>

        {!canEdit ? (
          <div className="px-4 py-2.5 bg-sky-50 border-b border-sky-100 text-xs text-[#0c5da1]">
            Mode Lihat Saja · Hanya jabatan Sekretaris dan Administrator yang dapat menambah, mengedit, atau mengubah data Administrasi Sekretaris.
          </div>
        ) : (
          <div className="px-4 py-2.5 bg-emerald-50 border-b border-emerald-100 text-xs text-[#008d4c] flex items-center gap-2">
            <FileCheck2 className="w-4 h-4 shrink-0" />
            <span>
              Akses Edit Aktif (Sekretaris / Administrator) · Anda dapat mencatat surat masuk/keluar, notulen rapat, dan SK Majlis.
            </span>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-[#222d32]">
                <th className="py-2.5 px-4 whitespace-nowrap">Nomor Dokumen</th>
                <th className="py-2.5 px-4">Perihal &amp; Ringkasan</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Kategori</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Tanggal</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-4 text-center whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 px-4 text-center">
                    <p className="text-slate-600 font-medium">
                      Belum ada dokumen administrasi pada filter ini.
                    </p>
                    <p className="text-xs text-slate-400 mt-1">
                      {canEdit
                        ? 'Catat surat masuk, surat keluar, notulen rapat, atau SK majlis.'
                        : 'Belum ada dokumen yang dicatat oleh Sekretaris.'}
                    </p>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={openCreateModal}
                        className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-sm transition-colors"
                      >
                        <FilePlus2 className="w-4 h-4" />
                        <span>Catat Dokumen Pertama</span>
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/90 transition-colors">
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap align-top">
                      {item.docNumber}
                    </td>
                    <td className="py-2.5 px-4 min-w-[220px] align-top">
                      <p className="font-medium text-slate-800">{item.title}</p>
                      <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">
                        {item.senderOrRecipient}
                        {item.summary ? ` · ${item.summary}` : ''}
                      </p>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap align-top">
                      {item.category}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap align-top">
                      {formatIndonesianDate(item.date)}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap align-top">
                      <SekretarisStatusText status={item.status} />
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap align-top">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDetailItem(item)}
                          title="Lihat detail"
                          aria-label={`Detail ${item.title}`}
                          className="p-1.5 rounded-sm bg-[#0f72c3] hover:bg-[#0c5da1] text-white transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              title="Edit dokumen"
                              aria-label={`Edit ${item.title}`}
                              className="p-1.5 rounded-sm bg-[#f39c12] hover:bg-[#d9870a] text-white transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(item)}
                              title="Hapus dokumen"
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
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Detail Modal (Accessible to all users; edit controls shown only to Sekretaris) */}
      <Modal
        isOpen={Boolean(detailItem)}
        onClose={() => setDetailItem(null)}
        title="Rincian Administrasi Sekretaris"
      >
        {detailItem && (
          <div className="space-y-4">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className="font-mono tabular-nums">{detailItem.docNumber}</span>
                <span aria-hidden="true">·</span>
                <span>{detailItem.category}</span>
              </div>
              <h3 className="text-lg font-semibold text-[#222d32] mt-1">
                {detailItem.title}
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-3 border-y border-slate-100 text-sm">
              <div>
                <p className="text-xs text-slate-500">Tanggal Surat / Agenda</p>
                <p className="font-mono text-slate-800 tabular-nums mt-0.5">
                  {formatIndonesianDate(detailItem.date)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Status Dokumen</p>
                <div className="mt-1">
                  <SekretarisStatusText status={detailItem.status} />
                </div>
              </div>
              <div>
                <p className="text-xs text-slate-500">
                  {detailItem.category === 'Surat Masuk'
                    ? 'Pengirim / Asal Surat'
                    : detailItem.category === 'Notulen Rapat'
                      ? 'Peserta / Forum Rapat'
                      : 'Tujuan / Pihak Terkait'}
                </p>
                <p className="font-medium text-slate-800 mt-0.5">
                  {detailItem.senderOrRecipient || '-'}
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
              <p className="text-xs text-slate-500 mb-1">Isi Ringkas / Catatan Notulen</p>
              <p className="text-sm text-slate-700 leading-relaxed bg-slate-50 p-3 rounded-sm border border-slate-200/70">
                {detailItem.summary || 'Tidak ada ringkasan tambahan.'}
              </p>
            </div>

            {detailItem.attachmentNote && (
              <div>
                <p className="text-xs text-slate-500 mb-1">Keterangan Lampiran / Berkas</p>
                <p className="text-xs text-slate-700 bg-slate-50 p-2.5 rounded-sm border border-slate-200/70">
                  {detailItem.attachmentNote}
                </p>
              </div>
            )}

            {canEdit && (
              <div className="pt-2 border-t border-slate-100">
                <p className="text-xs font-medium text-slate-600 mb-2">
                  Ubah Status Administrasi
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {STATUSES.map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => handleQuickStatusUpdate(detailItem, st)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-sm border transition-colors whitespace-nowrap shrink-0 ${
                        detailItem.status === st
                          ? 'bg-[#0f72c3] text-white border-[#0f72c3]'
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
                  Edit Dokumen
                </button>
              )}
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                className="px-4 py-2 text-xs font-medium text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-sm transition-colors whitespace-nowrap"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Edit & Delete Modals strictly rendered ONLY for Sekretaris */}
      {canEdit && (
        <>
          <Modal
            isOpen={formModalOpen}
            onClose={() => setFormModalOpen(false)}
            title={editingItem ? 'Edit Dokumen Sekretaris' : 'Tambah Administrasi Sekretaris'}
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
                    Kategori Administrasi
                  </label>
                  <select
                    value={formData.category}
                    onChange={(e) => {
                      const nextCat = e.target.value as SekretarisDocCategory;
                      setFormData((prev) => ({
                        ...prev,
                        category: nextCat,
                        docNumber: editingItem
                          ? prev.docNumber
                          : buildSuggestedDocNumber(nextCat, documents.length, prev.date),
                      }));
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#0f72c3]"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Status Dokumen
                  </label>
                  <select
                    value={formData.status}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        status: e.target.value as SekretarisDocStatus,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#0f72c3]"
                  >
                    {STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nomor Surat / Dokumen
                  </label>
                  <input
                    type="text"
                    value={formData.docNumber}
                    onChange={(e) =>
                      setFormData({ ...formData, docNumber: e.target.value })
                    }
                    placeholder="Contoh: 015/SEK-HF/XII/2026"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tanggal Dokumen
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

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Perihal / Judul Surat atau Notulen
                </label>
                <input
                  type="text"
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  placeholder="Contoh: Undangan Rapat Koordinasi Maulid Akbar"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Asal / Tujuan / Forum Rapat
                  </label>
                  <input
                    type="text"
                    value={formData.senderOrRecipient}
                    onChange={(e) =>
                      setFormData({ ...formData, senderOrRecipient: e.target.value })
                    }
                    placeholder="Contoh: Seluruh Pengurus & Jamaah"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Penanggung Jawab (Sekretaris)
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
                  Ringkasan / Isi Notulen / Catatan Keputusan
                </label>
                <textarea
                  rows={3}
                  value={formData.summary}
                  onChange={(e) => setFormData({ ...formData, summary: e.target.value })}
                  placeholder="Pokok isi surat, poin keputusan rapat, atau keterangan arsip..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Keterangan Lampiran / Lokasi Arsip Fisik (Opsional)
                </label>
                <input
                  type="text"
                  value={formData.attachmentNote || ''}
                  onChange={(e) =>
                    setFormData({ ...formData, attachmentNote: e.target.value })
                  }
                  placeholder="Contoh: Map Sekretaris Rak B / File PDF resmi"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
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
                  className="px-4 py-2 text-xs font-medium text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-sm transition-colors"
                >
                  {editingItem ? 'Simpan Perubahan' : 'Simpan Dokumen'}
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
            title="Hapus Dokumen Sekretaris"
            message={`Apakah Anda yakin ingin menghapus dokumen "${deleteTarget?.docNumber} — ${deleteTarget?.title}"? Tindakan ini tidak dapat dibatalkan.`}
          />
        </>
      )}
    </div>
  );
};
