import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, FolderPlus, Pencil, Search, Trash2 } from 'lucide-react';
import { ORGANIZATION_DIVISIONS } from '../data/initialData';
import {
  AssetCategory,
  AssetCondition,
  AssetRecord,
  MemberRecord,
} from '../types/sisma';
import { AssetConditionText, ConfirmModal } from './SharedUI';

interface AssetsViewProps {
  assets: AssetRecord[];
  members: MemberRecord[];
  canEdit?: boolean;
  onSubPageTitleChange?: (title: string | null) => void;
  onAdd: (item: Omit<AssetRecord, 'id'>) => void;
  onUpdate: (updated: AssetRecord) => void;
  onDelete: (id: string) => void;
}

const EMPTY_FORM: Omit<AssetRecord, 'id'> = {
  code: '',
  name: '',
  category: 'Inventaris',
  division: ORGANIZATION_DIVISIONS[0],
  quantity: 1,
  condition: 'Baik',
  picName: '',
};

export const AssetsView: React.FC<AssetsViewProps> = ({
  assets,
  members,
  canEdit = true,
  onSubPageTitleChange,
  onAdd,
  onUpdate,
  onDelete,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'Semua' | AssetCategory>('Semua');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AssetRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AssetRecord | null>(null);
  const [formData, setFormData] = useState<Omit<AssetRecord, 'id'>>(EMPTY_FORM);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assets.filter((item) => {
      const matchesCat = categoryFilter === 'Semua' || item.category === categoryFilter;
      const matchesQuery =
        !q ||
        item.code.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.division.toLowerCase().includes(q) ||
        item.picName.toLowerCase().includes(q);
      return matchesCat && matchesQuery;
    });
  }, [assets, searchQuery, categoryFilter]);

  const openCreate = () => {
    setEditing(null);
    setFormData({
      ...EMPTY_FORM,
      code: `INV-${new Date().getFullYear()}-${String(assets.length + 1).padStart(2, '0')}`,
      picName: members[0]?.name || '',
    });
    setModalOpen(true);
  };

  const openEdit = (item: AssetRecord) => {
    setEditing(item);
    setFormData({
      code: item.code,
      name: item.name,
      category: item.category,
      division: item.division,
      quantity: item.quantity,
      condition: item.condition,
      picName: item.picName,
    });
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim() || !formData.code.trim()) return;
    if (editing) {
      onUpdate({ ...formData, id: editing.id });
    } else {
      onAdd(formData);
    }
    setModalOpen(false);
  };

  const formPageTitle = editing ? 'Edit Inventaris & Aset' : 'Tambah Inventaris & Aset Baru';

  useEffect(() => {
    if (!canEdit || !modalOpen) {
      onSubPageTitleChange?.(null);
      return;
    }
    onSubPageTitleChange?.(formPageTitle);
    const prevBackHandler = window.__sismaModuleBackPress;
    window.__sismaModuleBackPress = () => {
      setModalOpen(false);
      return true;
    };
    return () => {
      if (prevBackHandler) {
        window.__sismaModuleBackPress = prevBackHandler;
      } else {
        delete window.__sismaModuleBackPress;
      }
    };
  }, [canEdit, modalOpen, formPageTitle, onSubPageTitleChange]);

  useEffect(() => {
    if (canEdit && modalOpen) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [canEdit, modalOpen]);

  useEffect(() => {
    return () => {
      onSubPageTitleChange?.(null);
    };
  }, [onSubPageTitleChange]);

  if (canEdit && modalOpen) {
    return (
      <section data-sisma-subpage="true" className="max-w-3xl mx-auto space-y-4 animate-sisma-slide-in">
        {/* Top Bar */}
        <div className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali</span>
            </button>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-slate-500">Inventaris</p>
              <h2 className="text-sm sm:text-base font-bold text-[#222d32] truncate">
                {formPageTitle}
              </h2>
            </div>
          </div>
        </div>

        {/* Full-Page Form Card */}
        <form
          onSubmit={handleSubmit}
          className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] p-4 sm:p-6 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Kode Inventaris
              </label>
              <input
                type="text"
                value={formData.code}
                onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Kategori
              </label>
              <select
                value={formData.category}
                onChange={(e) =>
                  setFormData({ ...formData, category: e.target.value as AssetCategory })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#1277c9]"
              >
                <option value="Inventaris">Inventaris</option>
                <option value="Dokumen & Arsip">Dokumen & Arsip</option>
                <option value="Fasilitas">Fasilitas</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nama Aset / Dokumen / Fasilitas
            </label>
            <input
              type="text"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="Contoh: Printer Laserjet Sekretariat"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Kondisi
            </label>
            <select
              value={formData.condition}
              onChange={(e) =>
                setFormData({ ...formData, condition: e.target.value as AssetCondition })
              }
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#1277c9]"
            >
              <option value="Baik">Baik</option>
              <option value="Dipinjam">Dipinjam</option>
              <option value="Perlu Perawatan">Perlu Perawatan</option>
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Jumlah Unit
              </label>
              <input
                type="number"
                min={1}
                value={formData.quantity}
                onChange={(e) =>
                  setFormData({ ...formData, quantity: Number(e.target.value) || 1 })
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                required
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
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                required
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="min-h-[40px] px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="min-h-[40px] px-5 py-2 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm cursor-pointer"
            >
              {editing ? 'Simpan Perubahan' : 'Simpan Aset'}
            </button>
          </div>
        </form>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 px-4 py-3.5 border-b border-slate-200">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-sm">
            {(['Semua', 'Inventaris', 'Dokumen & Arsip', 'Fasilitas'] as const).map(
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
            <div className="flex items-center border border-slate-300 rounded-sm overflow-hidden bg-white focus-within:border-[#1277c9]">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari aset, kode, divisi..."
                aria-label="Cari aset atau arsip"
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
                <FolderPlus className="w-4 h-4" />
                <span>Tambah Aset</span>
              </button>
            )}
          </div>
        </div>

        {!canEdit && (
          <div className="px-4 py-2.5 bg-sky-50 border-b border-sky-100 text-xs text-[#0e62a8]">
            Mode Lihat Saja (Akun Anggota) — hanya Pengurus yang dapat menambah atau mengubah data aset.
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-[#222d32]">
                <th className="py-2.5 px-4 whitespace-nowrap">Kode</th>
                <th className="py-2.5 px-4">Nama Aset / Arsip</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Kategori</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Jumlah</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Penanggung Jawab</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Kondisi</th>
                {canEdit && (
                  <th className="py-2.5 px-4 text-center whitespace-nowrap">Aksi</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={canEdit ? 7 : 6} className="py-12 px-4 text-center">
                    <p className="text-slate-600 font-medium">
                      Data aset atau arsip tidak ditemukan.
                    </p>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={openCreate}
                        className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm"
                      >
                        <FolderPlus className="w-4 h-4" />
                        <span>Tambah Aset Baru</span>
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/90 transition-colors">
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {item.code}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-800 min-w-[200px]">
                      {item.name}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {item.category}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-right text-slate-800 tabular-nums whitespace-nowrap">
                      {item.quantity} unit
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                      {item.picName}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <AssetConditionText condition={item.condition} />
                    </td>
                    {canEdit && (
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(item)}
                            title="Edit"
                            aria-label={`Edit ${item.name}`}
                            className="p-1.5 rounded-sm bg-[#f39c12] hover:bg-[#d9870a] text-white transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(item)}
                            title="Hapus"
                            aria-label={`Hapus ${item.name}`}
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

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) onDelete(deleteTarget.id);
        }}
        title="Hapus Data Aset"
        message={`Apakah Anda yakin ingin menghapus "${deleteTarget?.name}" dari daftar aset organisasi?`}
      />
    </div>
  );
};
