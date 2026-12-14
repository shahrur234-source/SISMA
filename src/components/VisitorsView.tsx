import React, { useMemo, useState } from 'react';
import { ClipboardPlus, Pencil, Search, Trash2 } from 'lucide-react';
import { MemberRecord, VisitorCategory, VisitorRecord } from '../types/sisma';
import { ConfirmModal, formatIndonesianDate, Modal, toLocalIsoDate } from './SharedUI';

interface VisitorsViewProps {
  visitors: VisitorRecord[];
  members: MemberRecord[];
  canEdit?: boolean;
  onAdd: (item: Omit<VisitorRecord, 'id'>) => void;
  onUpdate: (updated: VisitorRecord) => void;
  onDelete: (id: string) => void;
}

const EMPTY_FORM: Omit<VisitorRecord, 'id'> = {
  visitorName: '',
  origin: '',
  purpose: '',
  hostName: '',
  visitDate: toLocalIsoDate(),
  checkInTime: '09:00',
  category: 'Tamu Eksternal',
};

export const VisitorsView: React.FC<VisitorsViewProps> = ({
  visitors,
  members,
  canEdit = true,
  onAdd,
  onUpdate,
  onDelete,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'Semua' | VisitorCategory>('Semua');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<VisitorRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VisitorRecord | null>(null);
  const [formData, setFormData] = useState<Omit<VisitorRecord, 'id'>>(EMPTY_FORM);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return visitors.filter((v) => {
      const matchesCat = categoryFilter === 'Semua' || v.category === categoryFilter;
      const matchesQuery =
        !q ||
        v.visitorName.toLowerCase().includes(q) ||
        v.origin.toLowerCase().includes(q) ||
        v.purpose.toLowerCase().includes(q) ||
        v.hostName.toLowerCase().includes(q);
      return matchesCat && matchesQuery;
    });
  }, [visitors, searchQuery, categoryFilter]);

  const openCreate = () => {
    setEditing(null);
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    setFormData({
      ...EMPTY_FORM,
      visitDate: toLocalIsoDate(),
      checkInTime: `${hh}:${mm}`,
      hostName: members[0]?.name || '',
    });
    setModalOpen(true);
  };

  const openEdit = (item: VisitorRecord) => {
    setEditing(item);
    setFormData({
      visitorName: item.visitorName,
      origin: item.origin,
      purpose: item.purpose,
      hostName: item.hostName,
      visitDate: item.visitDate,
      checkInTime: item.checkInTime,
      category: item.category,
    });
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.visitorName.trim() || !formData.purpose.trim()) return;
    if (editing) {
      onUpdate({ ...formData, id: editing.id });
    } else {
      onAdd(formData);
    }
    setModalOpen(false);
  };

  return (
    <div className="space-y-4">
      <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 px-4 py-3.5 border-b border-slate-200">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-sm">
            {(['Semua', 'Tamu Eksternal', 'Rapat Anggota', 'Studi Banding'] as const).map(
              (tab) => (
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
              )
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center border border-slate-300 rounded-sm overflow-hidden bg-white focus-within:border-[#0f72c3]">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari tamu, instansi, tujuan..."
                aria-label="Cari tamu atau kehadiran"
                className="w-48 sm:w-60 px-3 py-1.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
              />
              <span className="px-2.5 py-1.5 bg-slate-100 text-slate-500 border-l border-slate-300">
                <Search className="w-4 h-4" />
              </span>
            </div>

            {canEdit && (
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm transition-colors whitespace-nowrap shrink-0"
              >
                <ClipboardPlus className="w-4 h-4" />
                <span>Catat Kehadiran</span>
              </button>
            )}
          </div>
        </div>

        {!canEdit && (
          <div className="px-4 py-2.5 bg-sky-50 border-b border-sky-100 text-xs text-[#0c5da1]">
            Mode Lihat Saja (Akun Anggota) — hanya Pengurus yang dapat mencatat atau mengubah data tamu.
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-[#222d32]">
                <th className="py-2.5 px-4 whitespace-nowrap">ID</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Nama Tamu / Peserta</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Asal / Instansi</th>
                <th className="py-2.5 px-4">Keperluan / Agenda</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Menemui</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Tanggal & Jam</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Kategori</th>
                {canEdit && (
                  <th className="py-2.5 px-4 text-center whitespace-nowrap">Aksi</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={canEdit ? 8 : 7} className="py-12 px-4 text-center">
                    <p className="text-slate-600 font-medium">
                      Belum ada catatan kunjungan untuk kategori ini.
                    </p>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={openCreate}
                        className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-sm"
                      >
                        <ClipboardPlus className="w-4 h-4" />
                        <span>Catat Kunjungan Pertama</span>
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
                    <td className="py-2.5 px-4 font-medium text-slate-800 whitespace-nowrap">
                      {item.visitorName}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                      {item.origin}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 min-w-[200px]">
                      {item.purpose}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                      {item.hostName}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {formatIndonesianDate(item.visitDate)} · {item.checkInTime}
                    </td>
                    <td className="py-2.5 px-4 text-xs font-medium text-slate-600 whitespace-nowrap">
                      {item.category}
                    </td>
                    {canEdit && (
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(item)}
                            title="Edit"
                            aria-label={`Edit ${item.visitorName}`}
                            className="p-1.5 rounded-sm bg-[#f39c12] hover:bg-[#d9870a] text-white transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(item)}
                            title="Hapus"
                            aria-label={`Hapus ${item.visitorName}`}
                            className="p-1.5 rounded-sm bg-[#dd4b39] hover:bg-[#c63e2d] text-white transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    )}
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
        title={editing ? 'Edit Buku Tamu & Kehadiran' : 'Catat Tamu & Kehadiran Baru'}
      >
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nama Pengunjung / Peserta
              </label>
              <input
                type="text"
                value={formData.visitorName}
                onChange={(e) =>
                  setFormData({ ...formData, visitorName: e.target.value })
                }
                placeholder="Nama lengkap"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Kategori Kunjungan
              </label>
              <select
                value={formData.category}
                onChange={(e) =>
                  setFormData({ ...formData, category: e.target.value as VisitorCategory })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#0f72c3]"
              >
                <option value="Tamu Eksternal">Tamu Eksternal</option>
                <option value="Rapat Anggota">Rapat Anggota</option>
                <option value="Studi Banding">Studi Banding</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Asal Instansi / Divisi
              </label>
              <input
                type="text"
                value={formData.origin}
                onChange={(e) => setFormData({ ...formData, origin: e.target.value })}
                placeholder="Contoh: Majlis Ta'lim Al-Anwar"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Menemui Pengurus
              </label>
              <input
                type="text"
                value={formData.hostName}
                onChange={(e) => setFormData({ ...formData, hostName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Keperluan / Agenda
            </label>
            <input
              type="text"
              value={formData.purpose}
              onChange={(e) => setFormData({ ...formData, purpose: e.target.value })}
              placeholder="Tujuan kunjungan atau agenda rapat"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tanggal Kunjungan
              </label>
              <input
                type="date"
                value={formData.visitDate}
                onChange={(e) => setFormData({ ...formData, visitDate: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Jam Hadir
              </label>
              <input
                type="time"
                value={formData.checkInTime}
                onChange={(e) =>
                  setFormData({ ...formData, checkInTime: e.target.value })
                }
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                required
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
              className="px-4 py-2 text-xs font-medium text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-sm"
            >
              {editing ? 'Simpan Perubahan' : 'Simpan Catatan'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) onDelete(deleteTarget.id);
        }}
        title="Hapus Catatan Tamu"
        message={`Apakah Anda yakin ingin menghapus catatan kehadiran "${deleteTarget?.visitorName}"?`}
      />
    </div>
  );
};
