import React, { useMemo, useState } from 'react';
import { CalendarPlus, Eye, Pencil, Search, Trash2 } from 'lucide-react';
import { ORGANIZATION_DIVISIONS } from '../data/initialData';
import {
  ActivityRecord,
  ActivityStatus,
  ActivityType,
  MemberRecord,
} from '../types/sisma';
import {
  ActivityStatusText,
  ConfirmModal,
  formatIndonesianDate,
  formatRupiah,
  Modal,
} from './SharedUI';

interface ActivitiesViewProps {
  activities: ActivityRecord[];
  members: MemberRecord[];
  canEdit?: boolean;
  onAdd: (item: Omit<ActivityRecord, 'id'>) => void;
  onUpdate: (updated: ActivityRecord) => void;
  onDelete: (id: string) => void;
}

const EMPTY_FORM: Omit<ActivityRecord, 'id'> = {
  memberName: '',
  title: '',
  division: ORGANIZATION_DIVISIONS[0],
  type: 'Program Kerja',
  date: new Date().toISOString().slice(0, 10),
  budget: 0,
  status: 'Terjadwal',
  notes: '',
};

export const ActivitiesView: React.FC<ActivitiesViewProps> = ({
  activities,
  members,
  canEdit = true,
  onAdd,
  onUpdate,
  onDelete,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Semua' | ActivityStatus>('Semua');
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ActivityRecord | null>(null);
  const [detailItem, setDetailItem] = useState<ActivityRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ActivityRecord | null>(null);
  const [formData, setFormData] = useState<Omit<ActivityRecord, 'id'>>(EMPTY_FORM);
  const [formError, setFormError] = useState('');

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activities.filter((item) => {
      const matchesStatus = statusFilter === 'Semua' || item.status === statusFilter;
      const matchesQuery =
        !q ||
        item.id.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.memberName.toLowerCase().includes(q) ||
        item.division.toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [activities, searchQuery, statusFilter]);

  const openCreateModal = () => {
    setEditingItem(null);
    setFormData({
      ...EMPTY_FORM,
      memberName: members[0]?.name || '',
    });
    setFormError('');
    setFormModalOpen(true);
  };

  const openEditModal = (item: ActivityRecord) => {
    setEditingItem(item);
    setFormData({
      memberName: item.memberName,
      title: item.title,
      division: item.division,
      type: item.type,
      date: item.date,
      budget: item.budget,
      status: item.status,
      notes: item.notes,
    });
    setFormError('');
    setFormModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title.trim() || !formData.memberName.trim()) {
      setFormError('Nama kegiatan dan penanggung jawab wajib diisi.');
      return;
    }
    if (editingItem) {
      onUpdate({ ...formData, id: editingItem.id });
    } else {
      onAdd(formData);
    }
    setFormModalOpen(false);
  };

  return (
    <div className="space-y-4">
      <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 px-4 py-3.5 border-b border-slate-200">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-sm">
            {(['Semua', 'Terjadwal', 'Berlangsung', 'Selesai'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === tab
                    ? 'bg-white text-[#222d32] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center border border-slate-300 rounded-sm overflow-hidden bg-white focus-within:border-[#3c8dbc]">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari kegiatan, ID, divisi..."
                aria-label="Cari kegiatan"
                className="w-48 sm:w-60 px-3 py-1.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
              />
              <span className="px-2.5 py-1.5 bg-slate-100 text-slate-500 border-l border-slate-300">
                <Search className="w-4 h-4" />
              </span>
            </div>

            {canEdit && (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm transition-colors whitespace-nowrap shrink-0"
              >
                <CalendarPlus className="w-4 h-4" />
                <span>Tambah Kegiatan</span>
              </button>
            )}
          </div>
        </div>

        {!canEdit && (
          <div className="px-4 py-2.5 bg-sky-50 border-b border-sky-100 text-xs text-[#367fa9]">
            Mode Lihat Saja (Akun Anggota) — hanya Pengurus yang dapat menambah atau mengubah data kegiatan.
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-[#222d32]">
                <th className="py-2.5 px-4 whitespace-nowrap">ID</th>
                <th className="py-2.5 px-4">Nama Kegiatan</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Penanggung Jawab</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Divisi & Jenis</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Tanggal</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Anggaran</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-4 text-center whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 px-4 text-center">
                    <p className="text-slate-600 font-medium">
                      Belum ada kegiatan pada filter ini.
                    </p>
                    <p className="text-xs text-slate-400 mt-1">
                      {canEdit
                        ? 'Tambahkan program kerja, rapat, atau peminjaman aset baru.'
                        : 'Belum ada agenda kegiatan yang tercatat.'}
                    </p>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={openCreateModal}
                        className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#3c8dbc] hover:bg-[#367fa9] rounded-sm transition-colors"
                      >
                        <CalendarPlus className="w-4 h-4" />
                        <span>Tambah Kegiatan Pertama</span>
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/90 transition-colors">
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {item.id}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-800 min-w-[220px]">
                      {item.title}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                      {item.memberName}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {item.division} · {item.type}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {formatIndonesianDate(item.date)}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-800 text-right tabular-nums whitespace-nowrap">
                      {formatRupiah(item.budget)}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <ActivityStatusText status={item.status} />
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDetailItem(item)}
                          title="Detail"
                          aria-label={`Detail ${item.title}`}
                          className="p-1.5 rounded-sm bg-[#00c0ef] hover:bg-[#00a7d0] text-white transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              title="Edit"
                              aria-label={`Edit ${item.title}`}
                              className="p-1.5 rounded-sm bg-[#f39c12] hover:bg-[#d9870a] text-white transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(item)}
                              title="Hapus"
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

      {/* Create / Edit Modal */}
      <Modal
        isOpen={formModalOpen}
        onClose={() => setFormModalOpen(false)}
        title={editingItem ? 'Edit Data Kegiatan' : 'Tambah Kegiatan & Program Baru'}
      >
        <form onSubmit={handleSubmit} className="space-y-3.5">
          {formError && (
            <div className="p-2.5 text-xs text-[#dd4b39] bg-red-50 border border-red-200 rounded-sm">
              {formError}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nama Kegiatan / Program Kerja
            </label>
            <input
              type="text"
              value={formData.title}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              placeholder="Contoh: Rutinan Maulid & Ta'lim Bulanan"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#3c8dbc]"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Penanggung Jawab
              </label>
              <input
                type="text"
                list="sisma-member-suggestions"
                value={formData.memberName}
                onChange={(e) => setFormData({ ...formData, memberName: e.target.value })}
                placeholder="Nama anggota"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#3c8dbc]"
                required
              />
              <datalist id="sisma-member-suggestions">
                {members.map((m) => (
                  <option key={m.id} value={m.name} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Divisi Pelaksana
              </label>
              <select
                value={formData.division}
                onChange={(e) => setFormData({ ...formData, division: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#3c8dbc]"
              >
                {ORGANIZATION_DIVISIONS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Jenis Agenda
              </label>
              <select
                value={formData.type}
                onChange={(e) =>
                  setFormData({ ...formData, type: e.target.value as ActivityType })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#3c8dbc]"
              >
                <option value="Program Kerja">Program Kerja</option>
                <option value="Rapat Kerja">Rapat Kerja</option>
                <option value="Peminjaman Aset">Peminjaman Aset</option>
                <option value="Dana Kegiatan">Dana Kegiatan</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Status
              </label>
              <select
                value={formData.status}
                onChange={(e) =>
                  setFormData({ ...formData, status: e.target.value as ActivityStatus })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#3c8dbc]"
              >
                <option value="Terjadwal">Terjadwal</option>
                <option value="Berlangsung">Berlangsung</option>
                <option value="Selesai">Selesai</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tanggal Pelaksanaan
              </label>
              <input
                type="date"
                value={formData.date}
                onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm font-mono focus:outline-none focus:border-[#3c8dbc]"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Anggaran (Rp)
              </label>
              <input
                type="number"
                min={0}
                step={50000}
                value={formData.budget}
                onChange={(e) =>
                  setFormData({ ...formData, budget: Number(e.target.value) || 0 })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm font-mono tabular-nums focus:outline-none focus:border-[#3c8dbc]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Catatan / Deskripsi Singkat
            </label>
            <textarea
              rows={3}
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              placeholder="Detail lokasi, perlengkapan, atau catatan rapat..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#3c8dbc]"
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
              className="px-4 py-2 text-xs font-medium text-white bg-[#3c8dbc] hover:bg-[#367fa9] rounded-sm transition-colors"
            >
              {editingItem ? 'Simpan Perubahan' : 'Simpan Kegiatan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Detail Modal */}
      <Modal
        isOpen={Boolean(detailItem)}
        onClose={() => setDetailItem(null)}
        title="Rincian Kegiatan"
      >
        {detailItem && (
          <div className="space-y-4">
            <div>
              <p className="text-xs text-slate-500">
                <span className="font-mono tabular-nums">ID {detailItem.id}</span> ·{' '}
                {detailItem.type} · {detailItem.division}
              </p>
              <h3 className="text-lg font-semibold text-[#222d32] mt-1">
                {detailItem.title}
              </h3>
            </div>
            <div className="grid grid-cols-2 gap-3 py-3 border-y border-slate-100 text-sm">
              <div>
                <p className="text-xs text-slate-500">Penanggung Jawab</p>
                <p className="font-medium text-slate-800">{detailItem.memberName}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Tanggal</p>
                <p className="font-mono text-slate-800 tabular-nums">
                  {formatIndonesianDate(detailItem.date)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Anggaran</p>
                <p className="font-mono text-slate-800 tabular-nums">
                  {formatRupiah(detailItem.budget)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Status</p>
                <div className="mt-0.5">
                  <ActivityStatusText status={detailItem.status} />
                </div>
              </div>
            </div>
            <p className="text-sm text-slate-700 leading-relaxed bg-slate-50 p-3 rounded-sm border border-slate-200/70">
              {detailItem.notes || 'Tidak ada catatan.'}
            </p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                className="px-4 py-2 text-xs font-medium text-white bg-[#3c8dbc] hover:bg-[#367fa9] rounded-sm"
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
        title="Hapus Data Kegiatan"
        message={`Apakah Anda yakin ingin menghapus kegiatan "${deleteTarget?.title}"? Tindakan ini tidak dapat dibatalkan.`}
      />
    </div>
  );
};
